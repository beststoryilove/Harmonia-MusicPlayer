/**
 * 液态玻璃几何与参数纯函数单测。
 *
 * 运行：node --test tests/geometry.test.js
 *
 * 锁定的是 `src/geometry.js` 的数值行为；其中「解析法线连续」「中心平面」
 * 「边缘折射带」三条是着色器的数学契约，一旦被改坏，浏览器像素断言才会发现，
 * 故在此先做单元级锁定。
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  PARAM_SPECS,
  PARAM_NAMES,
  DEFAULT_PARAMS,
  PRESETS,
  clampNumber,
  clampParam,
  clampParams,
  paramsToUniforms,
  roundedRectSDF,
  roundedRectNormal,
  smoothstep,
  bevelWeight,
  isInsidePanel,
  rectToPanel,
  driftTransform,
} from '../src/geometry.js';

/* 一个通用面板：340x220，圆角 32，居中于 (170, 110) */
const P = { cx: 170, cy: 110, hx: 170, hy: 110, r: 32 };

/* ============================================================
   SDF
   ============================================================ */

test('SDF：中心为负且等于到最近边的内距', () => {
  const d = roundedRectSDF(170, 110, P.cx, P.cy, P.hx, P.hy, P.r);
  assert.ok(d < 0, `中心应在内部，实际 ${d}`);
  /* 中心到最近边（上下边）距离 = hy = 110 */
  assert.equal(Math.round(d), -110);
});

test('SDF：直边内侧 10px 处约等于 -10', () => {
  /* 面板上边缘在 y = cy - hy = 0，故 y = 10 处的内距正是 10。 */
  const d = roundedRectSDF(170, 10, P.cx, P.cy, P.hx, P.hy, P.r);
  assert.ok(Math.abs(d + 10) < 0.001, `应为 -10，实际 ${Math.round(d * 1000) / 1000}`);
});

test('SDF：边界处为 0', () => {
  for (const [x, y] of [
    [170, 0],
    [170, 220],
    [0, 110],
    [340, 110],
  ]) {
    const d = roundedRectSDF(x, y, P.cx, P.cy, P.hx, P.hy, P.r);
    assert.ok(Math.abs(d) < 1e-9, `边界点 (${x},${y}) 应为 0，实际 ${d}`);
  }
});

test('SDF：外部为正，且距边界 20px 处约等于 20', () => {
  const d = roundedRectSDF(170, -20, P.cx, P.cy, P.hx, P.hy, P.r);
  assert.ok(Math.abs(d - 20) < 0.001, `应为 20，实际 ${d}`);
  assert.ok(d > 0);
});

test('SDF：角外沿对角方向的距离符合圆角几何', () => {
  /* 左上圆角圆心在 (cx - hx + r, cy - hy + r) = (32, 32)。
     沿对角向外，到圆心的距离等于 r 时恰在边界上；等于 r + 10 时 SDF 应为 10。
     注意别把「到圆心的距离」当成「到边界的距离」——两者差一个 r。 */
  const cornerX = P.cx - P.hx + P.r; /* 32 */
  const cornerY = P.cy - P.hy + P.r; /* 32 */

  const onBoundary = P.r / Math.SQRT2;
  const d0 = roundedRectSDF(cornerX - onBoundary, cornerY - onBoundary, P.cx, P.cy, P.hx, P.hy, P.r);
  assert.ok(Math.abs(d0) < 1e-9, `角上边界点应为 0，实际 ${d0}`);

  const k = (P.r + 10) / Math.SQRT2;
  const d = roundedRectSDF(cornerX - k, cornerY - k, P.cx, P.cy, P.hx, P.hy, P.r);
  assert.ok(Math.abs(d - 10) < 1e-6, `应为 10，实际 ${d}`);
});

test('SDF：半径超过半尺寸时被钳制，不产生 NaN', () => {
  const d = roundedRectSDF(10, 10, 10, 10, 10, 10, 999);
  assert.ok(Number.isFinite(d));
  assert.ok(d <= 0);
});

/* ============================================================
   解析法线
   ============================================================ */

test('法线：直边区为轴向单位向量', () => {
  /* 上直边 */
  const top = roundedRectNormal(170, 10, P.cx, P.cy, P.hx, P.hy, P.r);
  assert.ok(Math.abs(top.x) < 1e-12);
  assert.ok(Math.abs(top.y + 1) < 1e-12, `上边法线应指向 -y，实际 y=${top.y}`);
  /* 右直边 */
  const right = roundedRectNormal(330, 110, P.cx, P.cy, P.hx, P.hy, P.r);
  assert.ok(Math.abs(right.x - 1) < 1e-12, `右边法线应指向 +x，实际 x=${right.x}`);
  assert.ok(Math.abs(right.y) < 1e-12);
});

test('法线：角区指向圆角外侧（左上角 → 负 x 负 y）', () => {
  const n = roundedRectNormal(10, 10, P.cx, P.cy, P.hx, P.hy, P.r);
  assert.ok(n.x < 0, `左上角法线 x 应为负，实际 ${n.x}`);
  assert.ok(n.y < 0, `左上角法线 y 应为负，实际 ${n.y}`);
  assert.ok(Math.abs(Math.hypot(n.x, n.y) - 1) < 1e-12, '应为单位向量');
});

test('法线：全周采样均为单位向量且有限', () => {
  /* 沿矩形周长扫一圈（含四个角），不得出现 NaN 或长度漂移 */
  for (let i = 0; i < 400; i += 1) {
    const t = (i / 400) * Math.PI * 2;
    const x = P.cx + Math.cos(t) * P.hx;
    const y = P.cy + Math.sin(t) * P.hy;
    const n = roundedRectNormal(x, y, P.cx, P.cy, P.hx, P.hy, P.r);
    assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y), `(${x},${y}) 产生非有限值`);
    const len = Math.hypot(n.x, n.y);
    assert.ok(Math.abs(len - 1) < 1e-9, `(${x},${y}) 长度为 ${len}`);
  }
});

test('法线：圆角与直边交界处方向连续（相邻采样夹角很小）', () => {
  /* 上边与左上圆角的切点在 x = cx - hx + r = 32。跨该点细密采样，
     相邻法线夹角必须小于 5°（解析式应无抖动，这是不用有限差分的核心理由）。 */
  let prev = null;
  let maxAngle = 0;
  for (let x = 24; x <= 40; x += 0.25) {
    const n = roundedRectNormal(x, 10, P.cx, P.cy, P.hx, P.hy, P.r);
    if (prev) {
      const dot = Math.min(1, Math.max(-1, prev.x * n.x + prev.y * n.y));
      maxAngle = Math.max(maxAngle, (Math.acos(dot) * 180) / Math.PI);
    }
    prev = n;
  }
  assert.ok(maxAngle < 5, `交界处最大夹角 ${maxAngle.toFixed(2)}° 超过 5°`);
});

test('法线：圆心退化情形回退为有限单位向量', () => {
  const n = roundedRectNormal(P.cx, P.cy, P.cx, P.cy, P.hx, P.hy, P.r);
  assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y));
  assert.ok(Math.abs(Math.hypot(n.x, n.y) - 1) < 1e-9);
});

test('法线：圆形面板（r = 半尺寸）处处为径向', () => {
  const c = { cx: 100, cy: 100, hx: 60, hy: 60, r: 60 };
  for (let i = 0; i < 32; i += 1) {
    const t = (i / 32) * Math.PI * 2;
    const x = c.cx + Math.cos(t) * 60;
    const y = c.cy + Math.sin(t) * 60;
    const n = roundedRectNormal(x, y, c.cx, c.cy, c.hx, c.hy, c.r);
    const dot = Math.min(1, Math.max(-1, n.x * Math.cos(t) + n.y * Math.sin(t)));
    assert.ok(dot > 0.999, `角度 ${(t * 180) / Math.PI}° 处非径向，dot=${dot}`);
  }
});

/* ============================================================
   bevel 权重
   ============================================================ */

test('smoothstep：端点与中点符合定义', () => {
  assert.equal(smoothstep(0, 1, 0), 0);
  assert.equal(smoothstep(0, 1, 1), 1);
  assert.equal(smoothstep(0, 1, 0.5), 0.5);
  assert.equal(smoothstep(0, 1, -5), 0);
  assert.equal(smoothstep(0, 1, 5), 1);
});

test('bevelWeight：边缘为 1，向内单调递减到 0', () => {
  const bw = 15;
  assert.equal(bevelWeight(0, bw), 1);
  let prev = 1;
  for (let d = 0.5; d < bw; d += 0.5) {
    const w = bevelWeight(d, bw);
    assert.ok(w <= prev + 1e-12, `d=${d} 处权重上升：${prev} → ${w}`);
    prev = w;
  }
  assert.equal(bevelWeight(bw, bw), 0);
  assert.equal(bevelWeight(bw + 10, bw), 0);
});

test('bevelWeight：bevelWidth 为 0 时恒为 0，不产生 NaN', () => {
  assert.equal(bevelWeight(0, 0), 0);
  assert.equal(bevelWeight(5, 0), 0);
  assert.ok(!Number.isNaN(bevelWeight(0, 0)));
});

test('bevelWeight：输出严格落在 [0,1]', () => {
  for (const bw of [0, 1, 8, 15, 30]) {
    for (const depth of [0, 0.6, 1, 1.5]) {
      for (let d = 0; d <= 40; d += 0.37) {
        const w = bevelWeight(d, bw, depth);
        assert.ok(w >= 0 && w <= 1, `bw=${bw} depth=${depth} d=${d} → ${w}`);
        assert.ok(!Number.isNaN(w));
      }
    }
  }
});

test('bevelWeight：depth 越大，同一内距处权重越低（折射更集中于边缘）', () => {
  const light = bevelWeight(7.5, 15, 0.6);
  const heavy = bevelWeight(7.5, 15, 1.4);
  assert.ok(heavy < light, `depth 增大后权重应下降：${light} → ${heavy}`);
});

/* ============================================================
   中心平面约束（Demo 最核心的观感契约）
   ============================================================ */

test('中心 60% 区域内 bevelWeight 严格为 0（中心必须是平面）', () => {
  const bw = 15;
  /* 内距阈值：中心区域要求内距 >= 面板最短边的 20%。
     bevelWidth 15 远小于该值，故中心区权重应为 0。 */
  const minEdge = Math.min(P.hx, P.hy); /* 110 */
  const centerThreshold = minEdge * 0.6;
  assert.ok(bw < centerThreshold, 'bevelWidth 应远小于中心阈值');

  const samples = [
    [170, 110],
    [170, 110 - centerThreshold / 2],
    [170, 110 + centerThreshold / 2],
    [170 - P.hx * 0.6, 110],
    [170 + P.hx * 0.6, 110],
  ];
  for (const [x, y] of samples) {
    const sdf = roundedRectSDF(x, y, P.cx, P.cy, P.hx, P.hy, P.r);
    const dIn = -sdf;
    assert.ok(dIn > bw, `采样点 (${x},${y}) 内距 ${dIn} 应超出 bevel 区`);
    assert.equal(bevelWeight(dIn, bw), 0, `中心区 (${x},${y}) 权重大于 0`);
  }
});

/* ============================================================
   面板命中与坐标换算
   ============================================================ */

test('isInsidePanel：内部命中、外部不命中', () => {
  assert.equal(isInsidePanel(170, 110, P), true);
  assert.equal(isInsidePanel(170, 5, P), true);
  assert.equal(isInsidePanel(170, -20, P), false);
  assert.equal(isInsidePanel(-20, 110, P), false);
});

test('rectToPanel：CSS 像素矩形在 dpr=2 下尺寸翻倍且中心不变', () => {
  const rect = { x: 100, y: 50, w: 300, h: 200, radius: 24 };
  const p1 = rectToPanel(rect, 1);
  const p2 = rectToPanel(rect, 2);
  assert.equal(p1.cx, 250);
  assert.equal(p1.cy, 150);
  assert.equal(p1.r, 24);
  assert.equal(p2.cx, 500);
  assert.equal(p2.cy, 300);
  assert.equal(p2.w, 600);
  assert.equal(p2.h, 400);
  assert.equal(p2.r, 48, '圆角半径也应随 dpr 缩放');
});

test('rectToPanel：非法 dpr 被钳制，不产生 NaN', () => {
  for (const dpr of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 100]) {
    const p = rectToPanel({ x: 0, y: 0, w: 10, h: 10, radius: 4 }, dpr);
    for (const k of ['cx', 'cy', 'hx', 'hy', 'r', 'w', 'h']) {
      assert.ok(Number.isFinite(p[k]), `dpr=${dpr} 的 ${k} 非有限：${p[k]}`);
    }
  }
});

test('rectToPanel：半径被钳制到不超过半尺寸', () => {
  const p = rectToPanel({ x: 0, y: 0, w: 40, h: 20, radius: 999 }, 1);
  assert.equal(p.r, 10);
});

/* ============================================================
   参数钳制
   ============================================================ */

test('clampNumber：非数值回退到 min', () => {
  for (const v of [undefined, null, 'abc', Number.NaN, {}, Number.POSITIVE_INFINITY]) {
    assert.equal(clampNumber(v, 2, 10), 2);
  }
  assert.equal(clampNumber('7.5', 2, 10), 7.5, '数值字符串应被接受');
  assert.equal(clampNumber(-100, 2, 10), 2);
  assert.equal(clampNumber(100, 2, 10), 10);
});

test('clampParam：所有参数越界输入收敛到端点', () => {
  for (const name of PARAM_NAMES) {
    const spec = PARAM_SPECS[name];
    assert.equal(clampParam(name, -1e9), spec.min);
    assert.equal(clampParam(name, 1e9), spec.max);
    assert.ok(Number.isFinite(clampParam(name, Number.NaN)));
  }
});

test('clampParam：未知参数抛出明确错误', () => {
  assert.throws(() => clampParam('notAParam', 1), /未知参数/);
});

test('clampParams：缺失项回退默认值，未知键被忽略，全部有限', () => {
  const out = clampParams({ refractionStrength: 999, bogus: 1 });
  assert.equal(out.refractionStrength, PARAM_SPECS.refractionStrength.max);
  assert.equal(out.bevelWidth, DEFAULT_PARAMS.bevelWidth);
  assert.equal(out.bogus, undefined);
  for (const name of PARAM_NAMES) {
    assert.ok(Number.isFinite(out[name]), `${name} 非有限`);
  }
});

test('clampParams：非法整组输入不抛错且全部有限', () => {
  for (const raw of [undefined, null, {}, { bevelWidth: 'x' }, { bevelWidth: Number.NaN }]) {
    const out = clampParams(raw);
    for (const name of PARAM_NAMES) {
      assert.ok(Number.isFinite(out[name]), `${name} 非有限（raw=${JSON.stringify(raw)}）`);
    }
  }
});

/* ============================================================
   uniform 换算
   ============================================================ */

test('paramsToUniforms：cssPx 参数乘 dpr，fbPx 与 ratio 保持', () => {
  const params = clampParams({ bevelWidth: 15, refractionStrength: 12, magnification: 0.008 });
  const u1 = paramsToUniforms(params, 1);
  const u2 = paramsToUniforms(params, 2);
  assert.equal(u1.bevelWidth, 15);
  assert.equal(u2.bevelWidth, 30, 'CSS 像素参数应乘 dpr');
  assert.equal(u1.refractionStrength, 12);
  assert.equal(u2.refractionStrength, 12, 'framebuffer 像素参数不随 dpr 缩放');
  assert.equal(u2.magnification, 0.008, '比例参数不随 dpr 缩放');
});

test('paramsToUniforms：非法 dpr 不产生 NaN', () => {
  const params = clampParams({});
  for (const dpr of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    const u = paramsToUniforms(params, dpr);
    for (const name of PARAM_NAMES) {
      assert.ok(Number.isFinite(u[name]), `dpr=${dpr} 的 ${name} 非有限`);
    }
  }
});

/* ============================================================
   预设与漂移
   ============================================================ */

test('预设：全部预设都包含全部参数且均在范围内', () => {
  for (const [key, preset] of Object.entries(PRESETS)) {
    assert.ok(preset.label, `${key} 缺少 label`);
    for (const name of PARAM_NAMES) {
      const value = preset.params[name];
      assert.ok(Number.isFinite(value), `预设 ${key} 的 ${name} 非有限`);
      const spec = PARAM_SPECS[name];
      assert.ok(value >= spec.min && value <= spec.max, `预设 ${key} 的 ${name}=${value} 越界`);
    }
  }
});

test('预设：clampParams 对预设是恒等变换（预设本身合法）', () => {
  for (const [key, preset] of Object.entries(PRESETS)) {
    const clamped = clampParams(preset.params);
    for (const name of PARAM_NAMES) {
      assert.ok(
        Math.abs(clamped[name] - preset.params[name]) < 1e-12,
        `预设 ${key} 的 ${name} 被钳制改动了`
      );
    }
  }
});

test('driftTransform：输出有限，幅度受控，周期性', () => {
  for (let t = 0; t < 100000; t += 777) {
    const d = driftTransform(t);
    assert.ok(Number.isFinite(d.tx) && Number.isFinite(d.ty) && Number.isFinite(d.scale));
    assert.ok(Math.abs(d.tx) <= 18 + 1e-9, `tx 超幅：${d.tx}`);
    assert.ok(Math.abs(d.ty) <= 12 + 1e-9, `ty 超幅：${d.ty}`);
    assert.ok(Math.abs(d.scale - 1) <= 0.012 + 1e-9, `scale 超幅：${d.scale}`);
  }
  const a = driftTransform(0, { periodMs: 1000 });
  const b = driftTransform(1000, { periodMs: 1000 });
  assert.ok(Math.abs(a.tx - b.tx) < 1e-9, '一个周期后 tx 应回归');
});

test('driftTransform：非法时间不产生 NaN', () => {
  for (const t of [Number.NaN, Number.POSITIVE_INFINITY, undefined]) {
    const d = driftTransform(t);
    assert.ok(Number.isFinite(d.tx) && Number.isFinite(d.ty));
  }
});
