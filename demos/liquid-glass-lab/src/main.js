/**
 * Demo 主编排：装配对照墙、背景单源、WebGL 渲染与参数面板。
 *
 * 关键结构（见设计文档第 4.1 / 4.2 节）：
 *
 *   #bgImage   (DOM 背景层)   z-index 0  ← 同一张画布 →  WebGL 纹理
 *   #glassCanvas (WebGL)      z-index 1  ← 一次 draw call 画完所有优化版玻璃
 *   .app       (对照墙前景)   z-index 2  ← 文字/图标清晰、可交互
 *
 * 三列等宽由 CSS Grid 保证；背景水平周期取**实际列间距**，
 * 使三列看到逐像素相同的背景内容（并排对比的前提，见 scene.js 头部说明）。
 *
 * 坐标约定（容易错，写在这里）：
 * - `#glassCanvas` 是 position:fixed，它的坐标系是**视口坐标**，
 *   因此面板矩形一律直接用 `getBoundingClientRect()`，**不加 scrollX/scrollY**。
 * - 面板矩形缓存为 CSS 像素；进着色器前由 `rectToPanel(rect, dpr)` 换算成画布像素。
 */

import { SCENES, SCENE_IDS, DEFAULT_SCENE, BG_OVERSCAN, renderSceneCanvas } from './scene.js';
import { VARIANTS, renderColumn } from './samples.js';
import { clampParams, paramsToUniforms, rectToPanel, driftTransform } from './geometry.js';
import { createGlassRenderer } from './glass-renderer.js';
import { createControls } from './controls.js';

const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)');
const NARROW = window.matchMedia('(max-width: 768px)');

const state = {
  sceneId: DEFAULT_SCENE,
  params: clampParams({}),
  dpr: 1,
  panelRects: [],
  tileWidth: 360,
  bgW: 0,
  bgH: 0,
  bgDpr: 1,
  renderer: null,
  controls: null,
  raf: 0,
  startedAt: 0,
  driftEnabled: !REDUCED_MOTION.matches,
  rebuildTimer: 0,
};

/* ============================================================
   启动
   ============================================================ */

function boot() {
  const wall = document.getElementById('wall');
  if (!wall) return;

  /* 1) 建墙：三列 × 四样张 */
  wall.innerHTML = VARIANTS.map(renderColumn).join('');
  document.documentElement.style.setProperty('--overscan', String(BG_OVERSCAN));

  state.startedAt = performance.now();

  /* 2) 优化版渲染器 */
  const glass = document.getElementById('glassCanvas');
  state.renderer = createGlassRenderer(glass);
  document.documentElement.dataset.gl = state.renderer.supported ? 'on' : 'off';
  if (state.renderer.supported) {
    glass.hidden = false;
  } else {
    showFallback(document.getElementById('fallback'), state.renderer.reason);
  }

  /* 3) 参数面板 */
  state.controls = createControls({
    root: document.getElementById('controls'),
    initial: state.params,
    initialScene: state.sceneId,
    scenes: SCENE_IDS.map((id) => ({
      id,
      label: SCENES[id].label,
      description: SCENES[id].description,
    })),
    onChange: (params) => {
      state.params = params;
      updateReadout();
      scheduleRender();
    },
    onScene: (sceneId) => {
      state.sceneId = sceneId;
      rebuildBackground();
      scheduleRender();
    },
  });

  /* 4) 接入项目真实的 v2 引擎。
        折射列的样张沿用了引擎 TARGETS 的选择器原名，故 enable() 会自动注册它们，
        引擎一行都不用改——这是"基线忠实"的最强保证。 */
  enableLegacyEngine();
  NARROW.addEventListener?.('change', () => {
    /* 跨过 768px 断点时重估：拉宽补建折射，拉窄拆除省开销（与主项目一致） */
    window.HarmoniaLiquidGlassV2?.refresh?.();
    scheduleRender();
  });

  /* 5) 布局与首帧 */
  layout({ immediate: true });
  measurePanelRects();
  updateReadout();
  reveal();

  const ro = new ResizeObserver(() => layout({ immediate: false }));
  ro.observe(document.body);
  window.addEventListener('resize', () => layout({ immediate: false }));
  window.addEventListener('scroll', () => scheduleRender(), { passive: true });

  REDUCED_MOTION.addEventListener?.('change', (event) => {
    state.driftEnabled = !event.matches;
    scheduleRender();
  });

  scheduleRender();
  exposeTestApi();
}

/**
 * 启用项目真实的折射引擎（若可用）。
 * 引擎只在桌面 Chromium 且视口宽度 > 768px 时真正建立折射，其余情况保持 CSS 材质。
 */
function enableLegacyEngine() {
  const engine = window.HarmoniaLiquidGlassV2;
  if (!engine) {
    console.info('[液态玻璃 Demo] 未检测到 HarmoniaLiquidGlassV2，折射列将只显示 CSS 材质。');
    return;
  }
  try {
    engine.enable();
  } catch (error) {
    console.warn('[液态玻璃 Demo] 折射引擎启用失败：', error);
  }
}

/* ============================================================
   布局
   ============================================================ */

/**
 * 量算布局：背景周期、画布尺寸、面板矩形。
 *
 * @param {{immediate: boolean}} opts
 *        `immediate` 为 false 时把背景重建防抖到 160ms ——
 *        否则拖动窗口会每帧重绘并 PNG 编码一张整屏画布。
 */
function layout(opts = { immediate: true }) {
  const dpr = window.devicePixelRatio || 1;
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;

  const sizeChanged =
    state.dpr !== dpr ||
    state.bgW !== Math.ceil(vw * BG_OVERSCAN) ||
    state.bgH !== Math.ceil(vh * BG_OVERSCAN) ||
    state.bgDpr !== Math.min(dpr, 2);

  state.dpr = dpr;

  /* 背景横向周期 = 列间距。三列等宽时，这样能让每列看到同一段画面。 */
  const cols = [...document.querySelectorAll('.col')];
  if (cols.length >= 2) {
    const a = cols[0].getBoundingClientRect();
    const b = cols[1].getBoundingClientRect();
    const pitch = Math.abs(b.left - a.left);
    const sameRow = Math.abs(b.top - a.top) < 8;
    /* 横排用列间距；竖排（窄屏堆叠）时三列同处一条竖线，用列宽即可 */
    const candidate = sameRow ? pitch : a.width;
    if (candidate > 80) state.tileWidth = candidate;
  }

  if (state.renderer?.supported) state.renderer.resize(vw, vh, dpr);

  measurePanelRects();

  if (sizeChanged) {
    if (opts.immediate) {
      rebuildBackground();
    } else {
      clearTimeout(state.rebuildTimer);
      state.rebuildTimer = setTimeout(() => rebuildBackground(), 160);
    }
  }
}

/**
 * 量取所有玻璃面板的视口矩形并缓存。
 *
 * `state.panelRects` 只保留优化版（WebGL 只画这些）；
 * `state.allRects` 保留三列全部面板，供 `tests/screenshot.mjs` 做像素断言时定位。
 * 两者共用同一次 `getBoundingClientRect()` 读取，避免重复触发布局查询。
 *
 * 每帧只在 `tick()` 里做**只读**操作，写操作（背景 transform、WebGL 绘制）统一在后，
 * 避免"读-写-读"交替触发强制同步布局。
 */
function measurePanelRects() {
  const optimized = [];
  const all = [];

  for (const col of document.querySelectorAll('.col')) {
    const variant = col.dataset.variant;
    for (const el of col.querySelectorAll('[data-glass-panel]')) {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      const radius = parseFloat(el.style.getPropertyValue('--r'));
      const box = {
        variant,
        sampleId: el.dataset.sampleId,
        x: r.left,
        y: r.top,
        w: r.width,
        h: r.height,
        radius: Number.isFinite(radius) ? radius : Math.min(r.width, r.height) / 2,
      };
      all.push(box);
      if (variant === 'optimized') optimized.push(box);
    }
  }

  state.panelRects = optimized;
  state.allRects = all;
}

/* ============================================================
   背景：同一张画布 → DOM 背景层 + WebGL 纹理
   ============================================================ */

function rebuildBackground() {
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  const bgW = Math.ceil(vw * BG_OVERSCAN);
  const bgH = Math.ceil(vh * BG_OVERSCAN);
  /* 背景纹理 2x 足够：省显存、省上传时间；UV 映射与分辨率无关，故不影响对齐 */
  const bgDpr = Math.min(state.dpr, 2);

  state.bgW = bgW;
  state.bgH = bgH;
  state.bgDpr = bgDpr;

  /* 直接画到页面上的那个 canvas 元素里：它显示给用户，同一张像素又上传成 WebGL 纹理。
     不经过 toDataURL / background-image，省掉每次重建 30~60ms 的 PNG 编码。 */
  const bgEl = document.getElementById('bgImage');
  if (!bgEl || typeof bgEl.getContext !== 'function') {
    console.warn('[液态玻璃 Demo] 背景 canvas 缺失，跳过背景重建');
    return;
  }

  try {
    renderSceneCanvas({
      canvas: bgEl,
      width: bgW,
      height: bgH,
      tile: state.tileWidth,
      dpr: bgDpr,
      sceneId: state.sceneId,
    });
  } catch (error) {
    console.warn('[液态玻璃 Demo] 背景绘制失败：', error);
    return;
  }

  /* 同一份像素 → WebGL 纹理 */
  if (state.renderer?.supported && !state.renderer.setScene(bgEl)) {
    console.warn('[液态玻璃 Demo] 背景纹理上传失败：', state.renderer.error?.());
  }

  scheduleRender();
}

/* ============================================================
   渲染循环
   ============================================================ */

function scheduleRender() {
  if (state.raf) return;
  state.raf = requestAnimationFrame(tick);
}

function tick() {
  state.raf = 0;
  measurePanelRects();   /* 先读 */
  renderNow();           /* 后写 */
  if (state.driftEnabled) scheduleRender();
}

function renderNow() {
  if (!state.renderer?.supported) return;

  const dpr = state.dpr;
  const drift = state.driftEnabled
    ? driftTransform(performance.now() - state.startedAt)
    : { tx: 0, ty: 0, scale: 1 };

  /* 漂移：DOM 背景层用 CSS transform 实打实位移，着色器用它的逆变换采样。
     两者共用同一个数，纹理因此无需每帧重传，玻璃内外永远同步。 */
  const bgEl = document.getElementById('bgImage');
  if (bgEl) {
    bgEl.style.transform =
      `translate3d(${drift.tx.toFixed(2)}px, ${drift.ty.toFixed(2)}px, 0) scale(${drift.scale.toFixed(4)})`;
  }

  const uniforms = paramsToUniforms(state.params, dpr);

  /* 磨砂归一化：`blurLevel` 的语义是「屏幕上的模糊半径」（约 2^(L-1) CSS 像素），
     而着色器用的是纹理 mip 层级，两者差一个背景纹理倍率。
     不做这步换算的话，同一组参数在 dpr=1 与 dpr=2 的设备上磨砂强度会差一倍。 */
  uniforms.blurLevel = Math.max(0, uniforms.blurLevel + Math.log2(state.bgDpr || 1) - 1);

  const panels = state.panelRects.map((rect) => rectToPanel(rect, dpr));
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;

  state.renderer.render({
    panels,
    params: uniforms,
    viewport: { w: Math.round(vw * dpr), h: Math.round(vh * dpr) },
    /* 漂移量换算到画布像素，与着色器坐标系一致 */
    drift: { tx: drift.tx * dpr, ty: drift.ty * dpr, scale: drift.scale },
    overscan: BG_OVERSCAN,
  });
}

/* ============================================================
   UI 状态
   ============================================================ */

function updateReadout() {
  const el = document.getElementById('readout');
  if (!el) return;
  const p = state.params;
  el.textContent = [
    `bevel ${p.bevelWidth.toFixed(1)}px`,
    `折射 ${p.refractionStrength.toFixed(1)}`,
    `色散 ${p.aberration.toFixed(2)}`,
    `高光 ${p.specularStrength.toFixed(2)}`,
    `磨砂 LOD ${p.blurLevel.toFixed(1)}`,
  ].join(' · ');
}

function showFallback(el, reason) {
  if (!el) return;
  el.hidden = false;
  el.innerHTML = `
    <strong>优化版已停用</strong>
    <span>${reason || 'WebGL2 不可用'}</span>
    <span class="fallback__hint">左侧两列基线不受影响，仍可对比。</span>`;
}

function reveal() {
  document.body.classList.add('is-ready');
}

/**
 * 供自动化测试与调试使用的稳定钩子。
 * 命名与语义是给 `tests/screenshot.mjs` 用的，改动需同步该文件。
 */
function exposeTestApi() {
  window.__glassLab = {
    ready: true,
    state: () => ({
      sceneId: state.sceneId,
      params: { ...state.params },
      dpr: state.dpr,
      tileWidth: state.tileWidth,
      panelCount: state.panelRects.length,
      webgl2: !!state.renderer?.supported,
      rendererReason: state.renderer?.reason || '',
      drawCalls: state.renderer?.stats?.().drawCalls ?? 0,
      legacyEnabled: !!window.HarmoniaLiquidGlassV2?.active,
      legacySupported: !!window.HarmoniaLiquidGlassV2?.supported,
    }),
    setParam: (name, value) => state.controls?.setParam(name, value),
    setPreset: (key) => state.controls?.setPreset(key),
    setScene: (id) => {
      state.sceneId = id;
      rebuildBackground();
    },
    setDrift: (enabled) => {
      state.driftEnabled = !!enabled;
      scheduleRender();
    },
    /** 同步渲染一帧（测试要在截图前确保画面已更新） */
    renderNow: () => {
      measurePanelRects();
      renderNow();
    },
    /** 优化版面板的设备像素矩形，供像素断言定位 */
    panelBoxes: () => state.panelRects.map((r) => ({
      ...r,
      device: { x: r.x * state.dpr, y: r.y * state.dpr, w: r.w * state.dpr, h: r.h * state.dpr },
    })),
    /** 三列全部面板的设备像素矩形 */
    allPanelBoxes: () => (state.allRects || []).map((r) => ({
      ...r,
      device: { x: r.x * state.dpr, y: r.y * state.dpr, w: r.w * state.dpr, h: r.h * state.dpr },
    })),
    /** 当前使用的设备像素比，测试据此把 CSS 矩形换算成截图坐标 */
    dpr: () => state.dpr,
  };
  window.dispatchEvent(new CustomEvent('glasslab:ready'));
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
