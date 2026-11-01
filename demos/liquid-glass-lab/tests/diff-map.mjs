#!/usr/bin/env node
/**
 * 空间差异分析：两张同尺寸截图差在哪里。
 *
 * 用途：像素断言失败时定位原因（差异集中在边缘、四角、还是整片均匀）。
 *
 * 用法：
 *   node tests/diff-map.mjs <a.png> <b.png> [网格列数]
 *
 * 输出：ASCII 热力图（. 无差异，1-9 依次增大）+ 行列汇总。
 */

import fs from 'node:fs';
import { decodePng } from './png.mjs';

const [, , aPath, bPath, colsArg] = process.argv;
if (!aPath || !bPath) {
  console.error('用法：node tests/diff-map.mjs <a.png> <b.png> [网格列数]');
  process.exit(1);
}

const a = decodePng(fs.readFileSync(aPath));
const b = decodePng(fs.readFileSync(bPath));

if (a.width !== b.width || a.height !== b.height) {
  console.error(`尺寸不同：${a.width}x${a.height} vs ${b.width}x${b.height}`);
  process.exit(1);
}

const COLS = Number(colsArg) || 38;
const ROWS = Math.max(6, Math.round((COLS * a.height) / a.width / 2));

const cells = [];
let max = 0;
let total = 0;
let count = 0;

for (let ry = 0; ry < ROWS; ry += 1) {
  const row = [];
  for (let rx = 0; rx < COLS; rx += 1) {
    const x0 = Math.floor((rx * a.width) / COLS);
    const x1 = Math.floor(((rx + 1) * a.width) / COLS);
    const y0 = Math.floor((ry * a.height) / ROWS);
    const y1 = Math.floor(((ry + 1) * a.height) / ROWS);
    let sum = 0;
    let n = 0;
    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) {
        const i = (y * a.width + x) * 4;
        const d = (Math.abs(a.data[i] - b.data[i]) +
                   Math.abs(a.data[i + 1] - b.data[i + 1]) +
                   Math.abs(a.data[i + 2] - b.data[i + 2])) / 3;
        sum += d;
        n += 1;
      }
    }
    const v = n ? sum / n : 0;
    total += sum;
    count += n;
    max = Math.max(max, v);
    row.push(v);
  }
  cells.push(row);
}

const glyphs = ' .:-=+*#%@';
console.log(`图像 ${a.width}x${a.height}，整体平均差 ${(total / count).toFixed(3)}，分块峰值 ${max.toFixed(2)}\n`);
console.log(`网格 ${COLS}x${ROWS}，每格取平均绝对差（0-255）：\n`);
for (const row of cells) {
  console.log(row.map((v) => {
    const t = max > 0 ? Math.min(1, v / max) : 0;
    return glyphs[Math.min(glyphs.length - 1, Math.round(t * (glyphs.length - 1)))];
  }).join(''));
}
console.log(`\n图例：' '=0  .  :  -  =  +  *  #  %  @=峰值`);
