#!/usr/bin/env node
/**
 * 位移图优化的**等价性 + 性能**验证。
 *
 * 为什么需要这个文件：
 *   `makeMap` 是纯算术，但它决定了玻璃的最终观感。任何"优化"都必须先证明
 *   **输出逐字节不变**，否则就不是优化而是改效果。这里用三条锁：
 *
 *   1) 金标准等价：把**原始实现**照抄为本文件的 `makeMapGolden`，
 *      与**实际发货的那份**（从 Harmonia/js/liquid-glass-v2.js 提取源码来跑）
 *      比对每个像素的 RGBA。发货代码一改，这里立刻能发现观感漂移。
 *   2) 边界几何覆盖：bezel 为 0、圆角为 0、极小元素、极端长宽比、非整数尺寸、
 *      恰好跨过降采样阈值等容易写出漏算/越界的情形都要跑到。
 *   3) 性能：同一组几何下计时，给出实际加速比，避免"以为快了"。
 *
 * 实现要点：从引擎源码里**提取函数源码文本**，用 `new Function` 在主 realm 编译。
 * 不能用 vm 沙箱 —— 沙箱里每次 Math.* 都要穿过全局代理，实测把同一段算术放慢
 * 20 倍以上，计时完全不可比。提取的是源码文本，所以测的仍是发货代码。
 *
 * 运行：node tests/perf/map-equiv.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LAB = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
/* LAB = <repo>/Harmonia/demos/liquid-glass-lab → 上两级就是 Harmonia/ */
const HARMONIA = path.resolve(LAB, '..', '..');
const ENGINE = path.join(HARMONIA, 'js', 'liquid-glass-v2.js');

/* ============================================================
   金标准：原始实现（逐行照抄改动前的发货代码，勿改）
   ============================================================ */

function profileSlopeGolden(x) {
  const u = 1 - x;
  const denom = Math.max(1 - Math.pow(u, 4), 1e-9);
  return Math.min(Math.pow(u, 3) * Math.pow(denom, -0.75), 2.4);
}

function makeMapGolden(w, h, radius, bezel) {
  const s = Math.min(1, Math.sqrt(180000 / (w * h)));
  const W = Math.max(4, Math.round(w * s));
  const H = Math.max(4, Math.round(h * s));
  const d = new Uint8ClampedArray(W * H * 4);
  const hw = w / 2;
  const hh = h / 2;
  const r = Math.min(radius, hw, hh);
  const sd = (px, py) => {
    const qx = Math.abs(px - hw) - (hw - r);
    const qy = Math.abs(py - hh) - (hh - r);
    const ax = Math.max(qx, 0);
    const ay = Math.max(qy, 0);
    return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - r;
  };
  let i = 0;
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1, i += 4) {
      const px = (x + 0.5) / s;
      const py = (y + 0.5) / s;
      const dIn = -sd(px, py);
      let R = 128;
      let G = 128;
      if (dIn < bezel) {
        const slope = profileSlopeGolden(Math.max(dIn, 0) / bezel);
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

/* ============================================================
   取出「实际发货」的 makeMap
   ============================================================ */

const captured = { canvas: null, pixels: null };

function makeCanvasStub() {
  const canvas = {
    width: 0,
    height: 0,
    getContext() {
      return {
        createImageData(w, h) {
          captured.pixels = { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
          return captured.pixels;
        },
        putImageData(im) { captured.pixels = im; },
      };
    },
    toDataURL() {
      captured.canvas = canvas;
      return 'data:image/png;base64,STUB';
    },
  };
  return canvas;
}

/**
 * 从源码中截取一个具名函数的完整文本（含花括号配对）。
 * 会跳过注释与字符串，避免其中的花括号干扰计数。
 *
 * @param {string} src
 * @param {string} name
 * @returns {string}
 */
function extractFunction(src, name) {
  const start = src.indexOf(`function ${name}(`);
  if (start < 0) throw new Error(`未在引擎源码中找到函数 ${name}`);

  let i = src.indexOf('{', start);
  let depth = 0;
  let inBlock = false;
  let inLine = false;
  let quote = null;

  for (; i < src.length; i += 1) {
    const c = src[i];
    const n = src[i + 1];
    if (inBlock) { if (c === '*' && n === '/') { inBlock = false; i += 1; } continue; }
    if (inLine) { if (c === '\n') inLine = false; continue; }
    if (quote) { if (c === '\\') { i += 1; continue; } if (c === quote) quote = null; continue; }
    if (c === '/' && n === '*') { inBlock = true; i += 1; continue; }
    if (c === '/' && n === '/') { inLine = true; i += 1; continue; }
    if (c === "'" || c === '"' || c === '`') { quote = c; continue; }
    if (c === '{') depth += 1;
    else if (c === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error(`函数 ${name} 的花括号不配对`);
}

function loadShippedMakeMap() {
  const src = fs.readFileSync(ENGINE, 'utf8');
  const slopeSrc = extractFunction(src, 'profileSlope');
  const mapSrc = extractFunction(src, 'makeMap');

  const documentStub = {
    createElement: (name) => (name === 'canvas' ? makeCanvasStub() : {}),
  };

  /* eslint-disable-next-line no-new-func */
  const factory = new Function('document', `${slopeSrc}\n${mapSrc}\nreturn makeMap;`);
  const fn = factory(documentStub);
  if (typeof fn !== 'function') throw new Error('未能编译发货 makeMap');

  return {
    /** 调用发货实现并取回像素 */
    run(w, h, radius, bezel) {
      captured.canvas = null;
      captured.pixels = null;
      fn(w, h, radius, bezel);
      if (!captured.canvas || !captured.pixels) throw new Error('发货实现没有写入 ImageData');
      return { W: captured.canvas.width, H: captured.canvas.height, data: captured.pixels.data };
    },
  };
}

/* ============================================================
   用例
   ============================================================ */

/** 覆盖真实目标尺寸、边界几何与容易写出越界的情形 */
const CASES = [
  ['设置卡（大面板，触发降采样）', 860, 600, 32, 30],
  ['发现弹窗', 608, 327, 28, 30],
  ['侧边栏（窄高）', 320, 805, 0, 30],
  ['分享海报', 420, 520, 20, 20],
  ['灵动岛收起态', 180, 40, 50, 22],
  ['灵动岛展开态', 540, 480, 52, 22],
  ['播放控制条（宽扁）', 1440, 120, 24, 22],
  ['圆形按钮（正圆）', 56, 56, 28, 18],
  ['搜索结果行（小元素）', 300, 44, 12, 13],
  ['bezel 为 0（只有角外区域非中性）', 200, 120, 20, 0],
  ['圆角为 0（直角）', 240, 160, 0, 16],
  ['极小元素', 4, 4, 2, 8],
  ['长宽比极端', 1000, 24, 12, 20],
  ['非整数尺寸', 337, 191.4, 15.7, 13.3],
  ['尺寸恰好让 s=1', 424, 424, 24, 24],
  ['尺寸恰好让 s<1', 425, 425, 24, 24],
];

let failures = 0;
function ok(cond, name, detail) {
  if (cond) console.log(`PASS  ${name}`);
  else { failures += 1; console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`); }
}

function firstDiff(a, b) {
  if (a.W !== b.W || a.H !== b.H) return `尺寸不同 ${a.W}x${a.H} vs ${b.W}x${b.H}`;
  for (let i = 0; i < a.data.length; i += 1) {
    if (a.data[i] !== b.data[i]) {
      const p = Math.floor(i / 4);
      return `第 ${i} 字节（像素 ${p % a.W},${Math.floor(p / a.W)} 通道${i % 4}）${a.data[i]} vs ${b.data[i]}`;
    }
  }
  return '';
}

function countNeutral(map) {
  let n = 0;
  for (let i = 0; i < map.data.length; i += 4) {
    if (map.data[i] === 128 && map.data[i + 1] === 128) n += 1;
  }
  return n;
}

/* ============================================================
   主流程
   ============================================================ */

const shipped = loadShippedMakeMap();

console.log('=== 1) 逐字节等价（发货实现 vs 金标准原始实现） ===');
let mismatches = 0;
for (const [label, w, h, radius, bezel] of CASES) {
  const gold = makeMapGolden(w, h, radius, bezel);
  const got = shipped.run(w, h, radius, bezel);
  const diff = firstDiff(gold, got);
  if (diff) {
    mismatches += 1;
    ok(false, `${label} ${w}×${h} r${radius} b${bezel}`, diff);
  } else {
    const neutral = countNeutral(gold);
    console.log(`PASS  ${label} ${w}×${h} r${radius} b${bezel} — 图 ${gold.W}×${gold.H}，中性 ${((neutral / (gold.W * gold.H)) * 100).toFixed(1)}%`);
  }
}
ok(mismatches === 0, `全部 ${CASES.length} 个几何逐字节一致`, mismatches ? `${mismatches} 个不一致` : '');

/* ============================================================
   性能
   ============================================================ */

function timeIt(fn, rounds = 7) {
  const runs = [];
  for (let k = 0; k < rounds; k += 1) {
    const t0 = process.hrtime.bigint();
    for (const [, w, h, radius, bezel] of CASES) fn(w, h, radius, bezel);
    const t1 = process.hrtime.bigint();
    runs.push(Number(t1 - t0) / 1e6);
  }
  runs.sort((a, b) => a - b);
  return runs[Math.floor(runs.length / 2)];
}

/* 预热，避免 JIT 冷启动污染中位数 */
for (const [, w, h, radius, bezel] of CASES) {
  makeMapGolden(w, h, radius, bezel);
  shipped.run(w, h, radius, bezel);
}

const goldMs = timeIt(makeMapGolden);
const shippedMs = timeIt((w, h, r, b) => shipped.run(w, h, r, b));
const speedup = goldMs / shippedMs;

console.log('\n=== 2) 性能（同一组几何，重复 7 轮取中位数） ===');
console.log(`原始实现：${goldMs.toFixed(2)} ms / ${CASES.length} 个几何`);
console.log(`发货实现：${shippedMs.toFixed(2)} ms / ${CASES.length} 个几何`);
console.log(`加速比：${speedup.toFixed(2)}×`);

console.log('\n单项（真实项目里最贵的几块）：');
for (const [label, w, h, r, b] of [
  ['设置卡 860×600', 860, 600, 32, 30],
  ['侧边栏 320×805', 320, 805, 0, 30],
  ['灵动岛展开态 540×480', 540, 480, 52, 22],
]) {
  const rep = 30;
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < rep; i += 1) makeMapGolden(w, h, r, b);
  const t1 = process.hrtime.bigint();
  const t2 = process.hrtime.bigint();
  for (let i = 0; i < rep; i += 1) shipped.run(w, h, r, b);
  const t3 = process.hrtime.bigint();
  const a = Number(t1 - t0) / 1e6 / rep;
  const c = Number(t3 - t2) / 1e6 / rep;
  console.log(`  ${label}：原始 ${a.toFixed(2)} ms → 发货 ${c.toFixed(2)} ms（${(a / c).toFixed(2)}×）`);
}

console.log('\n=== 结论 ===');
if (failures === 0) {
  console.log(`逐字节等价通过（${CASES.length} 个几何），整体加速 ${speedup.toFixed(2)}×。`);
} else {
  console.log(`有 ${failures} 项失败 —— 输出不等价，不得作为"纯性能优化"合并。`);
  process.exitCode = 1;
}
