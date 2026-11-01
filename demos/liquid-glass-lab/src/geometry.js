/**
 * 液态玻璃几何与参数纯函数。
 *
 * 这一层是着色器的 **数学单一事实源**：`src/shaders.js` 里的 GLSL 与这里的 JS
 * 必须使用同一套约定，`tests/geometry.test.js` 对 JS 侧做数值锁定，
 * `tests/screenshot.mjs` 用像素断言反向验证 GLSL 与之一致。
 *
 * 约定（改动前先读 `docs/superpowers/specs/2026-10-17-liquid-glass-lab-design.md` 第 5 节）：
 * - 坐标一律为 **framebuffer/画布像素**，y 轴向下，原点在画布左上角。
 * - 圆角矩形由中心 `(cx, cy)`、半尺寸 `(hx, hy)`、圆角半径 `r` 定义。
 * - SDF：形状内部为 **负**，边界为 0，外部为正。
 * - 法线：由形状内部指向外部的单位向量。
 * - bevel 权重：外轮廓处 1，向内 `bevelWidth` 内平滑降到 0，更内侧恒为 0。
 *
 * 无 DOM 依赖，可在 Node 下直接测试。
 */

/* ============================================================
   参数定义与钳制
   ============================================================ */

/**
 * 参数表。`unit` 决定该参数在换算到 framebuffer 时如何处理：
 * - `'cssPx'`：CSS 像素，进着色器前乘 dpr
 * - `'fbPx'`：framebuffer 像素，直接使用（视觉幅度由调用方按 dpr 折算）
 * - `'ratio'`：无量纲比例，原样传入
 *
 * 范围取自设计文档第 6 节；越界输入一律收敛到端点（不抛错、不产生 NaN）。
 */
export const PARAM_SPECS = Object.freeze({
  bevelWidth: { min: 0, max: 30, unit: 'cssPx', def: 15 },
  bevelDepth: { min: 0, max: 1.5, unit: 'ratio', def: 1.0 },
  refractionStrength: { min: 0, max: 24, unit: 'fbPx', def: 12 },
  magnification: { min: 0, max: 0.015, unit: 'ratio', def: 0.008 },
  aberration: { min: 0, max: 2, unit: 'fbPx', def: 0.8 },
  specularStrength: { min: 0, max: 1.5, unit: 'ratio', def: 0.75 },
  tintOpacity: { min: 0, max: 0.3, unit: 'ratio', def: 0.13 },
  /* 磨砂强度：表现为「中心区约 2^(blurLevel-1) CSS 像素」的模糊半径。
     进着色器前会按背景纹理的实际倍率做归一化（见 main.js），因此换设备 dpr 观感一致。
     边缘区会自动降到 1/4（见 shaders.js），保证折射仍然清晰。 */
  blurLevel: { min: 0, max: 6, unit: 'ratio', def: 4.0 },
  shadowStrength: { min: 0, max: 0.6, unit: 'ratio', def: 0.22 },
});

export const PARAM_NAMES = Object.freeze(Object.keys(PARAM_SPECS));

/** 默认参数（即 `Apple 近似` 预设）。 */
export const DEFAULT_PARAMS = Object.freeze(
  PARAM_NAMES.reduce((acc, name) => {
    acc[name] = PARAM_SPECS[name].def;
    return acc;
  }, {})
);

/** 预设。默认套 `apple`。 */
export const PRESETS = Object.freeze({
  apple: {
    label: 'Apple 近似',
    params: {
      bevelWidth: 15,
      bevelDepth: 1.0,
      refractionStrength: 12,
      magnification: 0.008,
      aberration: 0.8,
      specularStrength: 0.75,
      tintOpacity: 0.13,
      blurLevel: 4.0,
      shadowStrength: 0.22,
    },
  },
  strong: {
    label: '强化折射',
    params: {
      bevelWidth: 22,
      bevelDepth: 1.4,
      refractionStrength: 20,
      magnification: 0.012,
      aberration: 1.6,
      specularStrength: 1.1,
      tintOpacity: 0.15,
      blurLevel: 4.0,
      shadowStrength: 0.32,
    },
  },
  minimal: {
    label: '极简',
    params: {
      bevelWidth: 10,
      bevelDepth: 0.6,
      refractionStrength: 6,
      magnification: 0.004,
      aberration: 0.2,
      specularStrength: 0.35,
      tintOpacity: 0.08,
      blurLevel: 5.2,
      shadowStrength: 0.12,
    },
  },
});

export const DEFAULT_PRESET = 'apple';

/**
 * 把任意输入钳制为合法有限数。
 *
 * @param {unknown} value
 * @param {number} min
 * @param {number} max
 * @returns {number} 落在 [min, max] 的有限数；非数值回退到 min
 */
export function clampNumber(value, min, max) {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

/**
 * 按参数表钳制单个参数。
 *
 * @param {string} name
 * @param {unknown} value
 * @returns {number}
 */
export function clampParam(name, value) {
  const spec = PARAM_SPECS[name];
  if (!spec) throw new Error(`未知参数：${name}`);
  return clampNumber(value, spec.min, spec.max);
}

/**
 * 按参数表钳制整组参数，缺失项回退默认值，忽略未知键。
 *
 * @param {Record<string, unknown>} [raw]
 * @param {Record<string, number>} [base] 作为缺失项的回退基准
 * @returns {Record<string, number>}
 */
export function clampParams(raw = {}, base = DEFAULT_PARAMS) {
  const out = {};
  for (const name of PARAM_NAMES) {
    const value = raw && Object.prototype.hasOwnProperty.call(raw, name) ? raw[name] : base[name];
    out[name] = clampParam(name, value);
  }
  return out;
}

/**
 * 把参数换算成着色器 uniform 需要的值。
 *
 * `cssPx` 乘 dpr；`fbPx` 保持数值（其视觉幅度已按 framebuffer 定义）；
 * `ratio` 原样。所有输出都经过钳制，保证着色器不会收到 NaN。
 *
 * @param {Record<string, number>} params 已经过 `clampParams`
 * @param {number} dpr devicePixelRatio，非法值按 1 处理
 * @returns {Record<string, number>}
 */
export function paramsToUniforms(params, dpr) {
  const ratio = clampNumber(dpr, 1, 4);
  const clamped = clampParams(params);
  const out = {};
  for (const name of PARAM_NAMES) {
    const spec = PARAM_SPECS[name];
    const value = clamped[name];
    out[name] = spec.unit === 'cssPx' ? value * ratio : value;
  }
  return out;
}

/* ============================================================
   圆角矩形 SDF 与解析法线
   ============================================================ */

/**
 * 圆角矩形 SDF。内部为负、边界为 0、外部为正。
 *
 * @param {number} px
 * @param {number} py
 * @param {number} cx 中心 x
 * @param {number} cy 中心 y
 * @param {number} hx 半宽
 * @param {number} hy 半高
 * @param {number} r 圆角半径（内部会被钳制到不超过 min(hx,hy)）
 * @returns {number}
 */
export function roundedRectSDF(px, py, cx, cy, hx, hy, r) {
  const radius = Math.min(Math.max(r, 0), Math.min(hx, hy));
  const qx = Math.abs(px - cx) - (hx - radius);
  const qy = Math.abs(py - cy) - (hy - radius);
  const ax = Math.max(qx, 0);
  const ay = Math.max(qy, 0);
  return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - radius;
}

/**
 * 圆角矩形的**解析**法线（由内部指向外部，单位向量）。
 *
 * 明确不用有限差分：差分在圆角与直边交界处会产生方向抖动，
 * 而解析式在该处天然连续（圆角圆心到切点方向恰为轴向）。
 *
 * 退化情形（圆心处、hx 或 hy 为 0）回退为 `(0, -1)`，保证不返回 NaN。
 *
 * @param {number} px
 * @param {number} py
 * @param {number} cx
 * @param {number} cy
 * @param {number} hx
 * @param {number} hy
 * @param {number} r
 * @returns {{x: number, y: number}}
 */
export function roundedRectNormal(px, py, cx, cy, hx, hy, r) {
  const radius = Math.min(Math.max(r, 0), Math.min(hx, hy));
  const dx = px - cx;
  const dy = py - cy;

  /* 圆心到片元的偏移，按「到直边」的相对量计算：只有在角区才非零。 */
  const ox = Math.abs(dx) - (hx - radius);
  const oy = Math.abs(dy) - (hy - radius);

  let nx;
  let ny;
  if (ox > 0 && oy > 0) {
    /* 角区：由圆角圆心指向片元 */
    nx = ox;
    ny = oy;
  } else if (ox > oy) {
    nx = 1;
    ny = 0;
  } else {
    nx = 0;
    ny = 1;
  }

  const len = Math.hypot(nx, ny);
  if (!Number.isFinite(len) || len < 1e-9) return { x: 0, y: -1 };

  /* 还原符号：dx/dy 为负时方向取反 */
  const signX = dx < 0 ? -1 : 1;
  const signY = dy < 0 ? -1 : 1;
  return {
    x: (nx / len) * (nx === 0 ? 1 : signX),
    y: (ny / len) * (ny === 0 ? 1 : signY),
  };
}

/* ============================================================
   bevel 权重
   ============================================================ */

/**
 * 标准 smoothstep。
 *
 * @param {number} edge0
 * @param {number} edge1
 * @param {number} x
 * @returns {number} [0,1]
 */
export function smoothstep(edge0, edge1, x) {
  if (edge1 === edge0) return x < edge0 ? 0 : 1;
  const t = clampNumber((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * bevel 权重：外轮廓处为 1，向内 `bevelWidth` 内平滑降到 0，更内侧恒 0。
 *
 * `distanceInside` 为到边界的**内距**（边界处 0，向内增大）。
 * `bevelWidth` 为 0 时恒返回 0 —— 表示没有 bevel 区，绝不产生 NaN。
 *
 * @param {number} distanceInside
 * @param {number} bevelWidth
 * @param {number} [depth=1] 曲线深度乘数（0~1.5），只改曲线不改几何
 * @returns {number} [0,1]
 */
export function bevelWeight(distanceInside, bevelWidth, depth = 1) {
  if (!(bevelWidth > 0)) return 0;
  const d = Math.max(distanceInside, 0);
  if (d >= bevelWidth) return 0;
  /* 归一化：0 在内侧（靠内），1 在边缘。
     注意方向 —— 内距 0 是边缘，权重应为 1，故用 1 - d/bevelWidth。 */
  const t = 1 - d / bevelWidth;
  const shaped = Math.pow(clampNumber(t, 0, 1), Math.max(depth, 0));
  return smoothstep(0, 1, shaped);
}

/* ============================================================
   面板命中与坐标换算
   ============================================================ */

/**
 * 判断 framebuffer 像素是否落在面板内（含 1px 容差用于抗锯齿）。
 *
 * @param {number} px
 * @param {number} py
 * @param {{cx:number, cy:number, hx:number, hy:number, r:number}} panel
 * @returns {boolean}
 */
export function isInsidePanel(px, py, panel) {
  return roundedRectSDF(px, py, panel.cx, panel.cy, panel.hx, panel.hy, panel.r) <= 1;
}

/**
 * 把 CSS 像素的矩形描述换算成 framebuffer 像素的面板。
 *
 * @param {{x:number, y:number, w:number, h:number, radius?:number}} rect CSS 像素，x/y 为左上角
 * @param {number} dpr
 * @returns {{cx:number, cy:number, hx:number, hy:number, r:number, w:number, h:number}}
 */
export function rectToPanel(rect, dpr) {
  const ratio = clampNumber(dpr, 1, 4);
  const w = Math.max(rect.w, 1) * ratio;
  const h = Math.max(rect.h, 1) * ratio;
  /* 圆角的默认值与传入值都是 **CSS 像素**，必须先乘 dpr 再钳制，
     否则 dpr=2 时圆角只有应有的一半（视觉上变成方角）。 */
  const radiusCss = rect.radius ?? Math.min(rect.w, rect.h) / 2;
  const r = clampNumber(radiusCss * ratio, 0, Math.min(w, h) / 2);
  return {
    cx: (rect.x + rect.w / 2) * ratio,
    cy: (rect.y + rect.h / 2) * ratio,
    hx: w / 2,
    hy: h / 2,
    r,
    w,
    h,
  };
}

/**
 * 背景漂移矩阵（CSS 侧用），返回 2D 仿射参数。
 * 着色器采样时使用其逆矩阵，因此纹理只需上传一次。
 *
 * @param {number} timeMs
 * @param {{amplitudeX?:number, amplitudeY?:number, periodMs?:number, scaleAmplitude?:number}} [opts]
 * @returns {{tx:number, ty:number, scale:number}}
 */
export function driftTransform(timeMs, opts = {}) {
  const ampX = opts.amplitudeX ?? 18;
  const ampY = opts.amplitudeY ?? 12;
  const period = Math.max(opts.periodMs ?? 24000, 1);
  const scaleAmp = opts.scaleAmplitude ?? 0.012;
  const phase = (Number.isFinite(timeMs) ? timeMs : 0) / period * Math.PI * 2;
  return {
    tx: Math.sin(phase) * ampX,
    ty: Math.cos(phase * 0.7) * ampY,
    scale: 1 + Math.sin(phase * 0.5) * scaleAmp,
  };
}
