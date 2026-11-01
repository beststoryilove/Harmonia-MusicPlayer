#!/usr/bin/env node
/**
 * 量化「面板内部还剩多少背景细节」。
 *
 * 用法：node tests/seam/modulation.mjs tests/seam/out/seam-full.png
 *
 * 做法：对给定矩形区域，逐列求均值，再用周期 11px（背景竖线间距）的
 * 离散傅里叶分量衡量调制幅度。幅度大 = 细节清晰；≈0 = 被完全糊掉。
 * 这样"大面板内部是不是真的没了细线"变成一个数，而不是肉眼判断。
 */

import fs from 'node:fs';
import { decodePng, pixelAt } from '../png.mjs';

const file = process.argv[2] || 'tests/seam/out/seam-full.png';
const img = decodePng(fs.readFileSync(file));

/* 与测试页一致的布局 */
const REGIONS = {
  '大面板内部（860×600，位移图降采样）': { x: 410, y: 300, w: 120, h: 120 },
  '小面板内部（340×220，位移图 1:1）': { x: 1070, y: 110, w: 120, h: 120 },
  '面板外背景（参照，应为最强）': { x: 1000, y: 420, w: 120, h: 120 },
};

const PERIOD = 11; /* 背景竖线间距 */

function columnMeans(r) {
  const means = [];
  for (let x = r.x; x < r.x + r.w; x += 1) {
    let sum = 0;
    for (let y = r.y; y < r.y + r.h; y += 1) {
      const [rr, gg, bb] = pixelAt(img, x, y);
      sum += (rr + gg + bb) / 3;
    }
    means.push(sum / r.h);
  }
  return means;
}

/** 周期 p 的傅里叶幅度（相对均值的百分比）。 */
function modulation(means, period) {
  const n = means.length;
  const mean = means.reduce((a, b) => a + b, 0) / n;
  let re = 0;
  let im = 0;
  for (let i = 0; i < n; i += 1) {
    const t = (2 * Math.PI * i) / period;
    re += (means[i] - mean) * Math.cos(t);
    im += (means[i] - mean) * Math.sin(t);
  }
  const amp = (2 * Math.hypot(re, im)) / n;
  return { mean, amp, ampRatio: mean > 0 ? amp / mean : 0 };
}

console.log(`图像 ${img.width}×${img.height}（${file}）\n`);
const rows = [];
for (const [label, r] of Object.entries(REGIONS)) {
  const m = modulation(columnMeans(r), PERIOD);
  rows.push({ label, ...m });
  console.log(`${label}`);
  console.log(`  区域 (${r.x},${r.y}) ${r.w}×${r.h}  平均亮度 ${m.mean.toFixed(1)}`);
  console.log(`  周期 ${PERIOD}px 调制幅度 = ${m.amp.toFixed(3)} 灰度级（相对 ${(m.ampRatio * 100).toFixed(2)}%）`);
}

/* 与"面板外背景"比：内部保留了参照的百分之几 */
const ref = rows[rows.length - 1];
console.log('\n=== 细节保留率（相对面板外背景） ===');
for (const r of rows.slice(0, -1)) {
  const keep = ref.amp > 0 ? (r.amp / ref.amp) * 100 : 0;
  console.log(`${r.label.split('（')[0]}：保留 ${keep.toFixed(1)}%`);
}
console.log(`\n参照（面板外背景）幅度 = ${ref.amp.toFixed(3)} 灰度级`);
