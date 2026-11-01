#!/usr/bin/env node
/**
 * 复算 v2 的位移图生成算法（纯算术，无需浏览器），检查降采样后图里到底是什么。
 *
 * 动机：860×600 的大面板内部完全没有背景细线，340×220 的小面板内部却有。
 * 两者的位移图内部**都应该是 128 中性**（= 零位移）。若复算显示大图内部不是 128，
 * 就找到了根因；若是 128，则问题不在位移图，而在滤镜链的其它环节。
 *
 * 算法逐行照搬 Harmonia/js/liquid-glass-v2.js 的 makeMap / profileSlope / sd。
 *
 * 运行：node tests/seam/map-audit.mjs
 */

function profileSlope(x) {
  const u = 1 - x;
  const denom = Math.max(1 - Math.pow(u, 4), 1e-9);
  return Math.min(Math.pow(u, 3) * Math.pow(denom, -0.75), 2.4);
}

/**
 * 复刻 makeMap，返回 { W, H, s, data: Uint8ClampedArray(RGBA) }。
 */
function makeMap(w, h, radius, bezel) {
  const s = Math.min(1, Math.sqrt(180000 / (w * h)));
  const W = Math.max(4, Math.round(w * s));
  const H = Math.max(4, Math.round(h * s));
  const d = new Uint8ClampedArray(W * H * 4);
  const hw = w / 2;
  const hh = h / 2;
  const r = Math.min(radius, hw, hh);

  function sd(px, py) {
    const qx = Math.abs(px - hw) - (hw - r);
    const qy = Math.abs(py - hh) - (hh - r);
    const ax = Math.max(qx, 0);
    const ay = Math.max(qy, 0);
    return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - r;
  }

  let i = 0;
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1, i += 4) {
      const px = (x + 0.5) / s;
      const py = (y + 0.5) / s;
      const dIn = -sd(px, py);
      let R = 128;
      let G = 128;
      if (dIn < bezel) {
        const slope = profileSlope(Math.max(dIn, 0) / bezel);
        if (slope > 0.01) {
          const gx = sd(px + 0.8, py) - sd(px - 0.8, py);
          const gy = sd(px, py + 0.8) - sd(px, py - 0.8);
          const gl = Math.hypot(gx, gy) || 1;
          const m = slope / 2.4;
          R = Math.round(128 + (gx / gl) * m * 127);
          G = Math.round(128 + (gy / gl) * m * 127);
        }
      }
      d[i] = R; d[i + 1] = G; d[i + 2] = 128; d[i + 3] = 255;
    }
  }
  return { W, H, s, data: d };
}

function at(map, x, y) {
  const i = (y * map.W + x) * 4;
  return [map.data[i], map.data[i + 1], map.data[i + 2], map.data[i + 3]];
}

/** 统计中性像素（R=G=128）占比，以及"非中性且距中心 < 半径"的像素数 */
function audit(label, w, h, radius, bezel) {
  const map = makeMap(w, h, radius, bezel);
  let neutral = 0;
  let nonNeutral = 0;
  let minR = 255;
  let maxR = 0;
  for (let y = 0; y < map.H; y += 1) {
    for (let x = 0; x < map.W; x += 1) {
      const [R, G] = at(map, x, y);
      if (R === 128 && G === 128) neutral += 1;
      else {
        nonNeutral += 1;
        if (R < minR) minR = R;
        if (R > maxR) maxR = R;
      }
    }
  }
  const total = map.W * map.H;
  const cx = Math.floor(map.W / 2);
  const cy = Math.floor(map.H / 2);
  const center = at(map, cx, cy);

  console.log(`\n=== ${label} ===`);
  console.log(`盒子 ${w}×${h}，圆角 ${radius}，bezel ${bezel}`);
  console.log(`位移图 ${map.W}×${map.H}，缩放 s=${map.s.toFixed(4)}${map.s < 1 ? '（**发生降采样**）' : '（1:1，无降采样）'}`);
  console.log(`中性像素 ${neutral}/${total} = ${((neutral / total) * 100).toFixed(2)}%`);
  console.log(`非中性像素 ${nonNeutral}，R 范围 ${minR}..${maxR}`);
  console.log(`图中心像素 RGBA = [${center.join(', ')}]  ← 必须为 128,128 才是零位移`);

  /* 从图中心到边缘的一条水平扫描：看中性区到底覆盖到哪 */
  const yMid = cy;
  let firstNonNeutralX = -1;
  for (let x = 0; x < map.W; x += 1) {
    const [R, G] = at(map, x, yMid);
    if (R !== 128 || G !== 128) { firstNonNeutralX = x; break; }
  }
  const distPx = firstNonNeutralX < 0 ? null : firstNonNeutralX;
  const distCss = distPx === null ? null : distPx / map.s;
  console.log(`中线从左侧数，第一个非中性像素在图内 x=${distPx}（≈ 盒子坐标 ${distCss === null ? '-' : distCss.toFixed(1)}px）`);
  console.log(`→ 中性区在左侧覆盖约 ${distCss === null ? '-' : distCss.toFixed(1)}px，正好应等于 bezel=${bezel}`);

  return { map, neutral, nonNeutral, center };
}

/* 大面板：触发降采样；小面板：不降采样。参数取自引擎 TARGETS 表。 */
const large = audit('大面板 .settings-container（depth40 / bezel30 / blur26）', 860, 600, 32, 30);
const small = audit('小面板 .poster-modal-content（depth26 / bezel20 / blur16）', 340, 220, 32, 20);

/* ---- 结论 ---- */
console.log('\n=== 结论 ===');
const largeCenterOk = large.center[0] === 128 && large.center[1] === 128;
const smallCenterOk = small.center[0] === 128 && small.center[1] === 128;
console.log(`大图中心中性：${largeCenterOk ? '是' : '否'}；小图中心中性：${smallCenterOk ? '是' : '否'}`);
if (largeCenterOk && smallCenterOk) {
  console.log('两张位移图的内部都是零位移 → 大面板内部被糊掉**不是**位移图造成的，');
  console.log('根因在滤镜链的其它环节（模糊强度 / 背景纹理），需另查。');
} else {
  console.log('位移图内部不是零位移 → 根因在 makeMap，需修。');
}
