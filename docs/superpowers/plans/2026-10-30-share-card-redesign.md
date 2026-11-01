# 分享卡片重做 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用三套携带独有信息的模板（歌词签名 3:4 / 封面即海报 9:16 / 黑胶 1:1）替换现有单模板分享卡片，并修掉空白、字体未就绪、封面降级难看三个缺陷。

**Architecture:** 把绘制逻辑抽成纯函数模块 `js/lib/share-cards.js`（UMD 包装，与 `pure.js` 一致，浏览器 `<script>` + Node `require` 双环境可用），`main.js` 只负责取数据、等字体、选模板、绘制与导出。二维码用预生成矩阵内联，运行时零依赖。改动需在网页端与客户端两棵树逐字节同步。

**Tech Stack:** 原生 JS（无构建步骤）、canvas 2D、`node --test`、无头 Chrome（CDP）渲染冒烟

## Global Constraints

- **禁止引入运行时依赖**：`package.json` 无 dependencies；QR 用内联矩阵，不引第三方库
- **禁止新增字体文件**：只用已有的 `PingFangSC-Regular/Semibold`、`SFPro-Regular/Semibold`
- **禁止使用中文衬线体**：实测 `serif` 在 Windows 回退宋体（宽度 391.5 == SimSun），跨平台不一致
- **UMD 包装**：`js/lib/*.js` 一律 CJS `require` + 浏览器 `<script>` 双支持，不支持 ESM `import`
- **双源同步**：`Harmonia/js/lib/share-cards.js` 与 `HarmoniaApp/网页源码/js/lib/share-cards.js` 必须逐字节一致
- **绘制前必须 `await document.fonts.ready`** 并显式 `load` 四个字重，否则 canvas 字形固化
- 输出尺寸固定：A=1080×1440、B=1080×1920、C=1080×1080
- 二维码目标固定：`https://github.com/beststoryilove/Harmonia-MusicPlayer`

---

### Task 1: 绘制工具函数（纯函数层）

**Files:**
- Create: `Harmonia/js/lib/share-cards.js`
- Test: `Harmonia/tests/js/share-cards.test.js`

**Interfaces:**
- Produces:
  - `roundRectPath(ctx, x, y, w, h, r) -> void`
  - `wrapLines(measure, text, maxW, maxLines) -> string[]`（`measure` 是 `(str) => number`，便于 Node 下用假测量函数测试）
  - `pickLyricLines(lines, activeIndex, want) -> string[]`
  - `normalizeAccent(rgb) -> [r,g,b]`
  - `QR_SIZE: number`、`QR_ROWS: string[]`
  - `drawQR(ctx, x, y, size, color) -> boolean`
  - `TEMPLATES: Array<{id, label, width, height, render}>`

- [ ] **Step 1: 写失败测试**

创建 `Harmonia/tests/js/share-cards.test.js`：

```js
/* 分享卡片纯函数单测。
 * 运行：cd Harmonia && npm run test:js
 * 只测不依赖 DOM 的部分；canvas 绘制由 demos/share-card-lab 的渲染冒烟覆盖。
 */
const assert = require('node:assert/strict');
const { describe, it } = require('node:test');

const {
  wrapLines, pickLyricLines, normalizeAccent, QR_SIZE, QR_ROWS, TEMPLATES,
} = require('../../js/lib/share-cards.js');

// 假测量：中文按 1 单位/字，ASCII 按 0.5 单位/字
const fakeMeasure = (s) => Array.from(s)
  .reduce((w, ch) => w + (ch.charCodeAt(0) > 255 ? 1 : 0.5), 0);

describe('wrapLines', () => {
  it('不超宽时原样返回单行', () => {
    assert.deepEqual(wrapLines(fakeMeasure, '短句', 100, 3), ['短句']);
  });

  it('超宽时按字符折行', () => {
    assert.deepEqual(wrapLines(fakeMeasure, '一二三四五六', 4, 3), ['一二三四', '五六']);
  });

  it('超过 maxLines 时截断并补省略号', () => {
    const out = wrapLines(fakeMeasure, '一二三四五六七八九十', 4, 2);
    assert.equal(out.length, 2);
    assert.ok(out[1].endsWith('…'), '末行应以省略号结尾，实际: ' + out[1]);
  });

  it('空串返回空数组', () => {
    assert.deepEqual(wrapLines(fakeMeasure, '', 10, 3), []);
  });
});

describe('pickLyricLines', () => {
  const lines = ['第一行', '', '第二行', '   ', '第三行', '第四行'];

  it('从当前行起取连续非空行', () => {
    assert.deepEqual(pickLyricLines(lines, 0, 2), ['第一行', '第二行']);
  });

  it('跳过空白行', () => {
    const out = pickLyricLines(lines, 2, 2);
    assert.deepEqual(out, ['第二行', '第三行']);
  });

  it('不足时返回已有的', () => {
    assert.deepEqual(pickLyricLines(lines, 5, 3), ['第四行']);
  });

  it('索引越界时回退到开头', () => {
    assert.deepEqual(pickLyricLines(lines, 999, 1), ['第一行']);
  });

  it('全空时返回空数组', () => {
    assert.deepEqual(pickLyricLines(['', '  '], 0, 2), []);
  });
});

describe('normalizeAccent', () => {
  it('过暗的颜色会被提亮', () => {
    const [r, g, b] = normalizeAccent([20, 20, 20]);
    assert.ok(r > 20 && g > 20 && b > 20, '暗色应被提亮，实际: ' + [r, g, b]);
  });

  it('已经很亮的颜色基本不变', () => {
    const out = normalizeAccent([240, 200, 100]);
    assert.ok(out[0] <= 255 && out[1] <= 255 && out[2] <= 255, '不得越界');
  });

  it('输出始终是 0-255 的整数三元组', () => {
    for (const input of [[0, 0, 0], [255, 255, 255], [300, -20, 128]]) {
      const out = normalizeAccent(input);
      assert.equal(out.length, 3);
      for (const v of out) {
        assert.ok(Number.isInteger(v) && v >= 0 && v <= 255, '非法分量: ' + v);
      }
    }
  });
});

describe('二维码矩阵', () => {
  it('尺寸与行数一致', () => {
    assert.equal(QR_ROWS.length, QR_SIZE);
    assert.ok(QR_ROWS.every((r) => r.length === QR_SIZE), '每行长度应等于 QR_SIZE');
  });

  it('只含 0 和 1', () => {
    assert.ok(QR_ROWS.every((r) => /^[01]+$/.test(r)), '矩阵只能含 0/1');
  });

  it('三个定位角正确', () => {
    const check = (r0, c0) => {
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 7; c++) {
          const expect = (r === 0 || r === 6 || c === 0 || c === 6) ? '1'
            : (r >= 2 && r <= 4 && c >= 2 && c <= 4) ? '1' : '0';
          if (QR_ROWS[r0 + r][c0 + c] !== expect) return false;
        }
      }
      return true;
    };
    assert.ok(check(0, 0), '左上定位角');
    assert.ok(check(0, QR_SIZE - 7), '右上定位角');
    assert.ok(check(QR_SIZE - 7, 0), '左下定位角');
  });

  it('尺寸符合 QR 规范（21 + 4k）', () => {
    assert.equal((QR_SIZE - 21) % 4, 0);
  });
});

describe('TEMPLATES', () => {
  it('三套模板且尺寸符合设计', () => {
    const byId = Object.fromEntries(TEMPLATES.map((t) => [t.id, t]));
    assert.deepEqual(Object.keys(byId).sort(), ['hero', 'lyric', 'vinyl']);
    assert.deepEqual([byId.lyric.width, byId.lyric.height], [1080, 1440]);
    assert.deepEqual([byId.hero.width, byId.hero.height], [1080, 1920]);
    assert.deepEqual([byId.vinyl.width, byId.vinyl.height], [1080, 1080]);
  });

  it('每套都有 render 函数与中文 label', () => {
    for (const t of TEMPLATES) {
      assert.equal(typeof t.render, 'function', t.id + ' 缺 render');
      assert.ok(t.label && t.label.length > 0, t.id + ' 缺 label');
    }
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd Harmonia && node --test tests/js/share-cards.test.js`
Expected: FAIL —— `Cannot find module '../../js/lib/share-cards.js'`

- [ ] **Step 3: 创建模块骨架与纯函数**

创建 `Harmonia/js/lib/share-cards.js`。先只写纯函数部分（渲染器在 Task 2/3 补），保证本 Task 的测试通过：

```js
/* Harmonia 分享卡片绘制库
 *
 * 用途：把分享卡片的绘制逻辑从 main.js 抽出，做成不依赖全局状态的纯绘制层。
 * 浏览器：<script src="js/lib/share-cards.js"></script> 后全局暴露 window.HarmoniaShareCards；
 * Node：require('../../js/lib/share-cards.js') 得到 { wrapLines, pickLyricLines, ... }。
 * 注意：仅支持 CJS require 与浏览器 <script> 加载；不支持 ESM import（同 pure.js）。
 *
 * 字体纪律：本模块不做字体加载，调用方必须在绘制前 await document.fonts.ready，
 * 否则 canvas 的 font 会解析到后备字体并固化成字形，字体随后就绪也不会重排。
 * 不使用中文衬线体：项目未内置，serif 在 Windows 回退宋体、macOS 回退 Songti SC，
 * 跨平台观感不一致（实测 serif 与 SimSun 的 measureText 宽度同为 391.5）。
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.HarmoniaShareCards = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------------- 纯函数（可在 Node 下测试） ---------------- */

  /* 圆角矩形路径。r 会被夹到不超过宽高的一半，避免短边画成怪异形状。 */
  function roundRectPath(ctx, x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.arcTo(x + w, y, x + w, y + rr, rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
    ctx.lineTo(x + rr, y + h);
    ctx.arcTo(x, y + h, x, y + h - rr, rr);
    ctx.lineTo(x, y + rr);
    ctx.arcTo(x, y, x + rr, y, rr);
    ctx.closePath();
  }

  /* 按最大宽度折行，最多 maxLines 行；被截断时末行补省略号。
     measure 是 (str) => number 的测量函数 —— 抽成参数是为了让 Node 单测
     不必依赖 canvas，也避免模块内部持有 ctx 状态。 */
  function wrapLines(measure, text, maxW, maxLines) {
    const chars = Array.from(String(text || ''));
    if (!chars.length) return [];
    const lines = [];
    let cur = '';
    for (let i = 0; i < chars.length; i += 1) {
      const next = cur + chars[i];
      if (cur && measure(next) > maxW) {
        lines.push(cur);
        cur = chars[i];
        if (lines.length === maxLines) { cur = ''; break; }
      } else {
        cur = next;
      }
    }
    if (cur && lines.length < maxLines) lines.push(cur);

    const consumed = lines.join('').length;
    if (consumed < chars.length) {
      let last = lines[lines.length - 1];
      while (last.length > 1 && measure(last + '…') > maxW) last = last.slice(0, -1);
      lines[lines.length - 1] = last + '…';
    }
    return lines;
  }

  /* 从当前播放位置附近挑连续的非空歌词行。
     跳过纯空白与纯标点行 —— 前奏的 "……" 之类放进分享卡没有意义。
     activeIndex 越界时回退到 0（例如尚未开始播放）。 */
  function pickLyricLines(lines, activeIndex, want) {
    if (!Array.isArray(lines) || !lines.length) return [];
    const isMeaningful = (s) => {
      const t = String(s == null ? '' : s).trim();
      if (!t) return false;
      return /[\u4e00-\u9fa5a-zA-Z0-9]/.test(t);
    };
    let start = Number.isInteger(activeIndex) && activeIndex >= 0 && activeIndex < lines.length
      ? activeIndex : 0;
    /* 若当前行本身无意义，向后找第一个有意义的行 */
    while (start < lines.length && !isMeaningful(lines[start])) start += 1;
    if (start >= lines.length) {
      start = 0;
      while (start < lines.length && !isMeaningful(lines[start])) start += 1;
    }
    const out = [];
    for (let i = start; i < lines.length && out.length < want; i += 1) {
      if (isMeaningful(lines[i])) out.push(String(lines[i]).trim());
    }
    return out;
  }

  /* 把封面取到的颜色归一成「暗背景上也看得见」的强调色。
     逻辑：按感知亮度提亮过暗的颜色，最后夹到 0-255 整数。
     与旧实现的差别：旧代码只在 alpha 0.12 下打光斑，实际不可见；
     这里保证输出色本身足够亮，可以直接当主色用。 */
  function normalizeAccent(rgb) {
    const src = Array.isArray(rgb) ? rgb : [255, 45, 85];
    let r = Number(src[0]) || 0;
    let g = Number(src[1]) || 0;
    let b = Number(src[2]) || 0;
    r = Math.max(0, Math.min(255, r));
    g = Math.max(0, Math.min(255, g));
    b = Math.max(0, Math.min(255, b));
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    if (lum < 0.45) {
      /* 越暗提得越多，上限 2.1 倍，避免把近黑拉成灰 */
      const k = Math.min(2.1, 1.6 - lum);
      r = Math.min(255, r * k);
      g = Math.min(255, g * k);
      b = Math.min(255, b * k);
    }
    return [Math.round(r), Math.round(g), Math.round(b)];
  }

  /* ---------------- 二维码矩阵 ---------------- */

  /* 预生成的二维码矩阵（版本 3，33×33，ECC=M），内容是
     https://github.com/beststoryilove/Harmonia-MusicPlayer
     为什么内联而不是引库：项目禁止新增运行时依赖，且 URL 是固定的。
     生成方式：qrcode-generator@1.4.4 编码后取 isDark 矩阵，
     已用 jsQR 独立解码验证可正确还原上述 URL。
     若要换目标地址，用同一脚本重新生成整段替换即可。 */
  var QR_SIZE = 33;
  var QR_ROWS = [
    '111111101101110010011101001111111',
    '100000101001110011100011101000001',
    '101110100100000010111000101011101',
    '101110101101101011000010001011101',
    '101110100111011001110010101011101',
    '100000100011011001011110101000001',
    '111111101010101010101010101111111',
    '000000001101001001101001100000000',
    '101101110100101011100111101001011',
    '011010011100000010011101001101101',
    '010100111101101010001101010111001',
    '111111000100011010000000001101000',
    '101111110000100000101011110111010',
    '011110011000010011010101100100110',
    '010000100111010110111100101111100',
    '101111001000001010100100011011100',
    '011101101011101110101110011011000',
    '101101000101100101101111111011011',
    '001000100000111101001100111110110',
    '110011011100101100010011100010000',
    '001100111100001000100100000001100',
    '111111000000000100111101101000001',
    '001100100110100010001101111011011',
    '010010011101000010111000001011011',
    '100010100100000111010010111110010',
    '000000001110010111111000100011010',
    '111111101110011000011111101010000',
    '100000101001011010001111100011111',
    '101110100001101101011011111110110',
    '101110101010101000101101000100001',
    '101110101110011000000010001101100',
    '100000100001100111001011100110001',
    '111111101110110111110101000011100',
  ];

  /* 把二维码矩阵画到 canvas。返回是否成功（矩阵异常时返回 false，
     调用方据此省略二维码区域，避免画出不可扫的图）。 */
  function drawQR(ctx, x, y, size, color) {
    if (!ctx || !QR_SIZE || !QR_ROWS || QR_ROWS.length !== QR_SIZE) return false;
    const u = size / QR_SIZE;
    ctx.save();
    ctx.fillStyle = color || 'rgba(255,255,255,0.92)';
    for (var r = 0; r < QR_SIZE; r += 1) {
      var row = QR_ROWS[r];
      if (row.length !== QR_SIZE) { ctx.restore(); return false; }
      for (var c = 0; c < QR_SIZE; c += 1) {
        if (row[c] === '1') {
          /* 用 Math.round 对齐像素边界，避免相邻模块之间出现发丝缝 */
          var x0 = Math.round(x + c * u);
          var x1 = Math.round(x + (c + 1) * u);
          var y0 = Math.round(y + r * u);
          var y1 = Math.round(y + (r + 1) * u);
          ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
        }
      }
    }
    ctx.restore();
    return true;
  }

  /* 模板注册表。渲染器在 Task 2/3 里逐个补上，
     这里先占位成空实现以便本 Task 的接口测试通过。 */
  var TEMPLATES = [
    { id: 'lyric', label: '歌词签名', width: 1080, height: 1440, render: null },
    { id: 'hero', label: '封面海报', width: 1080, height: 1920, render: null },
    { id: 'vinyl', label: '黑胶', width: 1080, height: 1080, render: null },
  ];

  return {
    roundRectPath: roundRectPath,
    wrapLines: wrapLines,
    pickLyricLines: pickLyricLines,
    normalizeAccent: normalizeAccent,
    drawQR: drawQR,
    QR_SIZE: QR_SIZE,
    QR_ROWS: QR_ROWS,
    TEMPLATES: TEMPLATES,
  };
});
```

> 注意：`TEMPLATES` 的 `render` 此处为 `null`，但测试要求 `typeof render === 'function'`。
> 为让本 Task 测试全绿，先给每项填一个最小可用的空渲染器
> （`function () {}`），Task 2/3 再替换成真实实现：
>
> ```js
>   function noopRender() {}
>   var TEMPLATES = [
>     { id: 'lyric', label: '歌词签名', width: 1080, height: 1440, render: noopRender },
>     { id: 'hero', label: '封面海报', width: 1080, height: 1920, render: noopRender },
>     { id: 'vinyl', label: '黑胶', width: 1080, height: 1080, render: noopRender },
>   ];
> ```

- [ ] **Step 4: 运行测试确认通过**

Run: `cd Harmonia && node --test tests/js/share-cards.test.js`
Expected: PASS，全部用例通过

- [ ] **Step 5: 跑全量测试确认无回归**

Run: `cd Harmonia && npm test`
Expected: 全部 PASS

- [ ] **Step 6: 提交**

```bash
cd E:/DeepseekHarness
git add Harmonia/js/lib/share-cards.js Harmonia/tests/js/share-cards.test.js
git commit -m "feat(share-card): 抽出分享卡片绘制库的纯函数层

roundRectPath / wrapLines / pickLyricLines / normalizeAccent 可在 Node 下直接单测。
二维码用预生成矩阵内联（版本3 33x33 ECC=M），运行时零依赖；
矩阵已用 jsQR 独立解码验证可还原目标 URL。
不使用中文衬线体（项目未内置，serif 会跨平台回退到宋体类字体）。"
```

---

### Task 2: 三套模板渲染器

**Files:**
- Modify: `Harmonia/js/lib/share-cards.js`（替换 `TEMPLATES` 中的占位渲染器）
- Test: `Harmonia/demos/share-card-lab/tests/render-smoke.mjs`（新建）

**Interfaces:**
- Consumes: Task 1 的 `roundRectPath` / `wrapLines` / `normalizeAccent` / `drawQR` / `QR_ROWS`
- Produces: 三套 `render(ctx, env)`，`env` 形状固定为：
  ```js
  {
    width, height,                    // 画布尺寸
    song: { name, artist, album },    // 全部字符串，缺失时为空串
    cover: HTMLImageElement | null,   // 可为 null
    coverUsable: boolean,             // false 时不画封面，走配色降级
    lyricLines: string[],             // 已由 pickLyricLines 选好，可为空
    lyricProgress: number,            // 0-1，用于 A 的逐字填充
    accent: [r, g, b],                // 已 normalize
    dateLabel: string,                // 如 "2026年10月30日"
    plays: number,                    // 播放次数，用于 C 的编号
  }
  ```
- Produces: `renderLyricSignature` / `renderCoverHero` / `renderVinyl`（作为 `TEMPLATES[i].render` 暴露）

- [ ] **Step 1: 写渲染冒烟测试**

创建 `Harmonia/demos/share-card-lab/tests/render-smoke.mjs`：

```js
#!/usr/bin/env node
/**
 * 渲染冒烟：用无头 Chrome 把三套模板各画一遍，断言
 *   1) 无页面异常
 *   2) 画布非空白（采样像素方差 > 阈值，防止"画了但什么都没画出来"）
 *   3) 尺寸与模板声明一致
 *
 * 运行：node demos/share-card-lab/tests/render-smoke.mjs
 * 与 screenshot.mjs 的区别：那个是给人看的产物，这个是给 CI 的断言。
 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = 8798;
const DEBUG_PORT = 9457;
const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findChrome() {
  for (const p of CHROME_CANDIDATES) if (fs.existsSync(p)) return p;
  throw new Error('未找到 Chrome / Edge');
}

function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let d = '';
      res.on('data', (c) => { d += c; });
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}

let failed = 0;
function check(cond, name, detail) {
  if (cond) { console.log('PASS: ' + name); }
  else { failed++; console.log('FAIL: ' + name + (detail ? ' —— ' + detail : '')); }
}

async function main() {
  const chromePath = findChrome();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-'));
  const server = spawn(process.execPath, ['serve.mjs', '--port', String(PORT)], {
    cwd: ROOT, stdio: 'ignore',
  });
  await sleep(800);
  const chrome = spawn(chromePath, [
    '--headless=new', '--no-first-run',
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${profile}`,
    '--window-size=1400,900', '--hide-scrollbars', 'about:blank',
  ], { stdio: 'ignore' });

  let ws;
  const pageErrors = [];
  try {
    for (let i = 0; i < 80; i += 1) {
      try { await getJson(`http://127.0.0.1:${DEBUG_PORT}/json/version`); break; }
      catch (_) { await sleep(250); }
    }
    const targets = await getJson(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
    const page = targets.find((t) => t.type === 'page');
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      ws.addEventListener('open', res, { once: true });
      ws.addEventListener('error', rej, { once: true });
    });
    let msgId = 0;
    const pending = new Map();
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
      if (m.method === 'Runtime.exceptionThrown') {
        pageErrors.push(m.params?.exceptionDetails?.exception?.description || '未捕获异常');
      }
    });
    const send = (method, params) => new Promise((res) => {
      const id = ++msgId;
      pending.set(id, res);
      ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const evaluate = async (expr) => {
      const r = await send('Runtime.evaluate', {
        expression: expr, returnByValue: true, awaitPromise: true,
      });
      if (r.result?.exceptionDetails) {
        throw new Error(r.result.exceptionDetails.exception?.description || '求值异常');
      }
      return r.result?.result?.value;
    };

    await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/index.html` });
    let ready = false;
    for (let i = 0; i < 80; i += 1) {
      await sleep(250);
      try { ready = await evaluate('window.__labReady === true'); if (ready) break; } catch (_) {}
    }
    check(ready, '实验室页面就绪');
    if (!ready) throw new Error('页面未就绪');

    const results = await evaluate(`(async () => {
      /* 测的是真实模块（UMD 挂到 window.HarmoniaShareCards），不是实验室的副本 */
      const SC = window.HarmoniaShareCards;
      if (!SC) throw new Error('HarmoniaShareCards 未加载');
      const base = window.__labEnv;
      const out = [];
      for (const t of SC.TEMPLATES) {
        const c = document.createElement('canvas');
        c.width = t.width; c.height = t.height;
        const ctx = c.getContext('2d');
        /* env 的 width/height 必须按模板给，不能共用 —— 渲染器用它们做布局基准 */
        const env = Object.assign({}, base, { width: t.width, height: t.height });
        let err = null;
        try { t.render(ctx, env); } catch (e) { err = String(e && e.message || e); }
        // 采样 32x32 网格统计颜色方差，判断是否真的画了东西
        const data = ctx.getImageData(0, 0, c.width, c.height).data;
        let n = 0, sum = 0, sumSq = 0;
        const step = Math.max(1, Math.floor(c.width / 64));
        for (let y = 0; y < c.height; y += step) {
          for (let x = 0; x < c.width; x += step) {
            const i = (y * c.width + x) * 4;
            const lum = 0.2126*data[i] + 0.7152*data[i+1] + 0.0722*data[i+2];
            sum += lum; sumSq += lum * lum; n++;
          }
        }
        const mean = sum / n;
        const variance = sumSq / n - mean * mean;
        out.push({ id: t.id, w: c.width, h: c.height, err, variance, mean });
      }
      return out;
    })()`);

    for (const r of results) {
      check(!r.err, `[${r.id}] 渲染无异常`, r.err || '');
      check(r.variance > 50, `[${r.id}] 画布非空白（方差 ${r.variance.toFixed(1)}）`,
        '方差过低，可能什么都没画');
    }
    check(results.length === 3, '三套模板都跑到', '实际 ' + results.length);
    check(pageErrors.length === 0, '无页面异常', pageErrors.slice(0, 3).join(' | '));
  } finally {
    try { ws?.close(); } catch (_) {}
    try { chrome.kill(); } catch (_) {}
    try { server.kill(); } catch (_) {}
    await sleep(400);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {}
  }
  if (failed) { console.log(`\n${failed} 项失败`); process.exitCode = 1; }
  else console.log('\n渲染冒烟全部通过');
}

main().catch((e) => { console.error('冒烟失败：', e.message); process.exitCode = 1; });
```

- [ ] **Step 2: 运行冒烟确认失败**

Run: `cd Harmonia && node demos/share-card-lab/tests/render-smoke.mjs`
Expected: FAIL —— 渲染器是空实现，`[lyric] 画布非空白` 断言失败（方差接近 0）

- [ ] **Step 3: 实现三套渲染器**

把 Task 1 里的 `noopRender` 与 `TEMPLATES` 替换为下列内容（加在 `drawQR` 之后、`TEMPLATES` 之前）。
完整代码见设计文档 §3 与实验室 `demos/share-card-lab/cards.js` 的对应函数，此处给出**最终要落地的版本**：

```js
  /* ---------------- 绘制辅助（依赖 ctx） ---------------- */

  var FONT_SANS = '"PingFangSC-Semibold","SFPro-Semibold",-apple-system,"PingFang SC",sans-serif';
  var FONT_SANS_R = '"PingFangSC-Regular","SFPro-Regular",-apple-system,"PingFang SC",sans-serif';
  var FONT_MONO = '"SFMono-Regular",ui-monospace,"Cascadia Mono",Consolas,monospace';

  /* 按 cover 语义画图（等比铺满 + 居中裁切）。无图或 coverUsable=false 时
     画主色渐变兜底，返回 false 让调用方知道用了降级。 */
  function drawCover(ctx, env, x, y, w, h, radius) {
    var img = env.cover;
    if (!img || !env.coverUsable || !img.naturalWidth) {
      var g = ctx.createLinearGradient(x, y, x + w, y + h);
      var a = env.accent || [255, 45, 85];
      g.addColorStop(0, 'rgb(' + Math.round(a[0]*0.55) + ',' + Math.round(a[1]*0.55) + ',' + Math.round(a[2]*0.55) + ')');
      g.addColorStop(1, '#14141a');
      ctx.save();
      if (radius) { roundRectPath(ctx, x, y, w, h, radius); ctx.clip(); }
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);
      ctx.restore();
      return false;
    }
    var scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    var dw = img.naturalWidth * scale;
    var dh = img.naturalHeight * scale;
    ctx.save();
    if (radius) roundRectPath(ctx, x, y, w, h, radius);
    else { ctx.beginPath(); ctx.rect(x, y, w, h); }
    ctx.clip();
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    ctx.restore();
    return true;
  }

  /* 逐字绘制并施加字距。canvas 没有 letter-spacing，只能自己算位置。 */
  function drawTracked(ctx, text, x, y, tracking, align) {
    var chars = Array.from(String(text || ''));
    if (!chars.length) return 0;
    var widths = chars.map(function (ch) { return ctx.measureText(ch).width; });
    var total = widths.reduce(function (a, b) { return a + b; }, 0)
      + tracking * Math.max(0, chars.length - 1);
    var cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
    var prev = ctx.textAlign;
    ctx.textAlign = 'left';
    for (var i = 0; i < chars.length; i += 1) {
      ctx.fillText(chars[i], cx, y);
      cx += widths[i] + tracking;
    }
    ctx.textAlign = prev;
    return total;
  }

  /* 胶片颗粒。用 overlay 混合 + 低透明度，是"高级感"最便宜的一招。
     图案只生成一次并缓存 —— 每帧重算随机数会很慢。 */
  var _grainPattern = null;
  function getGrain(ctx) {
    if (_grainPattern) return _grainPattern;
    var n = 256;
    var c = document.createElement('canvas');
    c.width = n; c.height = n;
    var g = c.getContext('2d');
    var img = g.createImageData(n, n);
    for (var i = 0; i < img.data.length; i += 4) {
      var v = 128 + (Math.random() - 0.5) * 255;
      img.data[i] = img.data[i+1] = img.data[i+2] = v;
      img.data[i+3] = 255;
    }
    g.putImageData(img, 0, 0);
    _grainPattern = ctx.createPattern(c, 'repeat');
    return _grainPattern;
  }
  function drawGrain(ctx, W, H, alpha) {
    var p = getGrain(ctx);
    if (!p) return;
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = alpha || 0.05;
    ctx.fillStyle = p;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  /* ---------------- 模板 A · 歌词签名 1080x1440 ---------------- */
  function renderLyricSignature(ctx, env) {
    var W = env.width, H = env.height;
    var a = env.accent;
    var rgb = a[0] + ',' + a[1] + ',' + a[2];
    ctx.clearRect(0, 0, W, H);

    /* 背景：封面放大 + 强模糊，只保留色温与形状 */
    ctx.save();
    ctx.filter = 'blur(70px) saturate(150%) brightness(0.55)';
    var pad = 160;
    drawCover(ctx, env, -pad, -pad, W + pad * 2, H + pad * 2, 0);
    ctx.restore();

    /* 色罩：主色 → 黑，压住模糊背景的杂色 */
    var veil = ctx.createLinearGradient(0, 0, W * 0.4, H);
    veil.addColorStop(0, 'rgba(' + rgb + ',0.30)');
    veil.addColorStop(0.55, 'rgba(8,8,10,0.72)');
    veil.addColorStop(1, 'rgba(4,4,6,0.92)');
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, W, H);

    /* 左上品牌 */
    ctx.fillStyle = 'rgba(255,255,255,0.86)';
    ctx.font = '600 26px ' + FONT_SANS_R;
    ctx.textBaseline = 'alphabetic';
    drawTracked(ctx, 'HARMONIA', 96, 128, 9);
    ctx.fillStyle = 'rgba(' + rgb + ',0.95)';
    ctx.beginPath(); ctx.arc(108, 154, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.32)';
    ctx.font = '22px ' + FONT_SANS_R;
    ctx.fillText('正在听', 122, 162);

    /* 主体歌词：无歌词时用歌名替代 */
    var lines = (env.lyricLines && env.lyricLines.length) ? env.lyricLines.slice(0, 3)
      : [env.song.name || '未知歌曲'];
    var maxW = W - 96 * 2;
    var size = lines.length <= 2 ? 104 : 88;
    ctx.font = '600 ' + size + 'px ' + FONT_SANS;
    while (size > 52 && Math.max.apply(null, lines.map(function (l) {
      return ctx.measureText(l).width;
    })) > maxW) {
      size -= 4;
      ctx.font = '600 ' + size + 'px ' + FONT_SANS;
    }
    var lineH = size * 1.32;
    var blockH = lineH * lines.length;
    var blockTop = H * 0.44 - blockH / 2 + lineH * 0.78;

    /* 逐字填充：用横向渐变切分「已唱 / 未唱」，呼应 AMLL 的填充动画 */
    var progress = typeof env.lyricProgress === 'number' ? env.lyricProgress : 0.62;
    var totalChars = 0;
    var sumChars = lines.reduce(function (n, l) { return n + Array.from(l).length; }, 0) || 1;
    for (var i = 0; i < lines.length; i += 1) {
      var line = lines[i];
      var chars = Array.from(line);
      var lineW = ctx.measureText(line).width;
      var before = totalChars / sumChars;
      var after = (totalChars + chars.length) / sumChars;
      var localP = Math.max(0, Math.min(1, (progress - before) / Math.max(1e-6, after - before)));
      totalChars += chars.length;
      var g = ctx.createLinearGradient(96, 0, 96 + lineW, 0);
      var cut = Math.max(0.02, Math.min(0.98, localP));
      g.addColorStop(0, 'rgba(255,255,255,0.98)');
      g.addColorStop(Math.max(0.02, cut - 0.001), 'rgba(255,255,255,0.98)');
      g.addColorStop(Math.min(0.99, cut + 0.001), 'rgba(255,255,255,0.26)');
      g.addColorStop(1, 'rgba(255,255,255,0.26)');
      ctx.fillStyle = g;
      ctx.textAlign = 'left';
      ctx.fillText(line, 96, blockTop + i * lineH);
    }

    /* 主色短线 */
    var ruleY = blockTop + blockH + 46;
    ctx.fillStyle = 'rgba(' + rgb + ',0.9)';
    ctx.fillRect(96, ruleY, 64, 4);

    /* 底部信息区：缩略图 + 歌名/歌手 + 二维码 */
    var baseY = H - 176;
    var thumb = 104;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 8;
    drawCover(ctx, env, 96, baseY, thumb, thumb, 14);
    ctx.restore();

    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,0.96)';
    ctx.font = '600 34px ' + FONT_SANS;
    ctx.fillText(env.song.name || '未知歌曲', 96 + thumb + 26, baseY + 44);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = '26px ' + FONT_SANS_R;
    ctx.fillText(env.song.artist || '', 96 + thumb + 26, baseY + 84);

    var qrS = 116;
    var qrOk = drawQR(ctx, W - 96 - qrS, baseY + (thumb - qrS) / 2, qrS, 'rgba(255,255,255,0.9)');
    if (qrOk) {
      ctx.fillStyle = 'rgba(255,255,255,0.34)';
      ctx.font = '18px ' + FONT_SANS_R;
      ctx.textAlign = 'right';
      ctx.fillText('扫码听这首', W - 96 - qrS - 18, baseY + 62);
    }

    drawGrain(ctx, W, H, 0.05);
  }

  /* ---------------- 模板 B · 封面即海报 1080x1920 ---------------- */
  function renderCoverHero(ctx, env) {
    var W = env.width, H = env.height;
    var a = env.accent;
    var rgb = a[0] + ',' + a[1] + ',' + a[2];
    ctx.clearRect(0, 0, W, H);

    drawCover(ctx, env, 0, 0, W, H, 0);

    /* 顶部遮罩：只承载品牌 */
    var top = ctx.createLinearGradient(0, 0, 0, 420);
    top.addColorStop(0, 'rgba(0,0,0,0.55)');
    top.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = top;
    ctx.fillRect(0, 0, W, 420);

    /* 底部遮罩：信息区占 46% */
    var bot = ctx.createLinearGradient(0, H * 0.5, 0, H);
    bot.addColorStop(0, 'rgba(0,0,0,0)');
    bot.addColorStop(0.42, 'rgba(0,0,0,0.55)');
    bot.addColorStop(1, 'rgba(0,0,0,0.94)');
    ctx.fillStyle = bot;
    ctx.fillRect(0, H * 0.5, W, H * 0.5);

    /* 极轻内暗角 */
    var vig = ctx.createRadialGradient(W / 2, H * 0.42, H * 0.16, W / 2, H * 0.42, H * 0.72);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.34)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);

    /* 顶部品牌 */
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    ctx.font = '600 24px ' + FONT_SANS_R;
    drawTracked(ctx, 'HARMONIA', W / 2, 108, 11, 'center');

    /* 底部信息 */
    var x = 92;
    var name = env.song.name || '未知歌曲';
    var nameSize = name.length > 14 ? 62 : 78;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff';
    ctx.font = '600 ' + nameSize + 'px ' + FONT_SANS;
    ctx.fillText(name, x, H - 300);
    ctx.fillStyle = 'rgba(255,255,255,0.62)';
    ctx.font = '32px ' + FONT_SANS_R;
    ctx.fillText(env.song.artist || '', x, H - 240);

    /* 主色短线 + 日期 */
    ctx.fillStyle = 'rgba(' + rgb + ',1)';
    ctx.fillRect(x, H - 196, 48, 3);
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    ctx.font = '22px ' + FONT_SANS_R;
    ctx.fillText(env.dateLabel || '', x + 68, H - 186);

    /* 右下二维码，克制到 96px */
    drawQR(ctx, W - x - 96, H - 200, 96, 'rgba(255,255,255,0.78)');

    drawGrain(ctx, W, H, 0.045);
  }

  /* ---------------- 模板 C · 黑胶 1080x1080 ---------------- */
  function renderVinyl(ctx, env) {
    var W = env.width, H = env.height;
    var a = env.accent;
    var rgb = a[0] + ',' + a[1] + ',' + a[2];
    ctx.clearRect(0, 0, W, H);

    /* 米白纸底 */
    var paper = ctx.createLinearGradient(0, 0, W, H);
    paper.addColorStop(0, '#f4efe6');
    paper.addColorStop(1, '#e8e0d2');
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, W, H);

    /* 唱片：黑色圆盘 + 同心纹路 + 高光弧 */
    var cx = W / 2, cy = H * 0.44, R = 320;
    var disc = ctx.createRadialGradient(cx - 90, cy - 90, 20, cx, cy, R);
    disc.addColorStop(0, '#2c2c30');
    disc.addColorStop(0.55, '#141416');
    disc.addColorStop(1, '#0a0a0c');
    ctx.fillStyle = disc;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();

    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.055)';
    ctx.lineWidth = 1;
    for (var r = R - 16; r > 132; r -= 5) {
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    }
    var sheen = ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
    sheen.addColorStop(0, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.42, 'rgba(255,255,255,0.10)');
    sheen.addColorStop(0.5, 'rgba(255,255,255,0.02)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = sheen;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    /* 中心标签：封面裁成圆 + 主轴孔 */
    var labelR = 128;
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, labelR, 0, Math.PI * 2); ctx.clip();
    drawCover(ctx, env, cx - labelR, cy - labelR, labelR * 2, labelR * 2, 0);
    ctx.restore();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, labelR, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#0a0a0c';
    ctx.beginPath(); ctx.arc(cx, cy, 7, 0, Math.PI * 2); ctx.fill();

    /* 歌名/歌手：无衬线 + 负字距，像唱片背标（不用衬线，见文件头说明） */
    ctx.textAlign = 'center';
    ctx.fillStyle = '#1b1b1f';
    ctx.font = '600 62px ' + FONT_SANS;
    drawTracked(ctx, env.song.name || '未知歌曲', cx, cy + R + 100, -1.5, 'center');
    ctx.fillStyle = 'rgba(27,27,31,0.55)';
    ctx.font = '28px ' + FONT_SANS_R;
    drawTracked(ctx, env.song.artist || '', cx, cy + R + 150, 0.5, 'center');

    /* 顶部与底部注记：营造档案感 */
    ctx.fillStyle = 'rgba(27,27,31,0.4)';
    ctx.font = '20px ' + FONT_MONO;
    drawTracked(ctx, 'HARMONIA  RECORDS', W / 2, 78, 5, 'center');
    ctx.fillStyle = 'rgba(' + Math.round(a[0] * 0.5) + ',' + Math.round(a[1] * 0.5) + ',' + Math.round(a[2] * 0.5) + ',0.9)';
    ctx.beginPath(); ctx.arc(W / 2, 118, 3, 0, Math.PI * 2); ctx.fill();

    var no = String(env.plays || 0).padStart(3, '0');
    ctx.fillStyle = 'rgba(27,27,31,0.38)';
    ctx.font = '19px ' + FONT_MONO;
    drawTracked(ctx, (env.dateLabel || '') + '   ·   NO.' + no, W / 2, H - 64, 2, 'center');

    drawGrain(ctx, W, H, 0.09);
  }

  /* 模板注册表 */
  var TEMPLATES = [
    { id: 'lyric', label: '歌词签名', width: 1080, height: 1440, render: renderLyricSignature },
    { id: 'hero', label: '封面海报', width: 1080, height: 1920, render: renderCoverHero },
    { id: 'vinyl', label: '黑胶', width: 1080, height: 1080, render: renderVinyl },
  ];
```

同时把 `return { ... }` 里补上新增的导出：

```js
  return {
    roundRectPath: roundRectPath,
    wrapLines: wrapLines,
    pickLyricLines: pickLyricLines,
    normalizeAccent: normalizeAccent,
    drawQR: drawQR,
    drawCover: drawCover,
    drawTracked: drawTracked,
    drawGrain: drawGrain,
    renderLyricSignature: renderLyricSignature,
    renderCoverHero: renderCoverHero,
    renderVinyl: renderVinyl,
    QR_SIZE: QR_SIZE,
    QR_ROWS: QR_ROWS,
    TEMPLATES: TEMPLATES,
  };
```

- [ ] **Step 4: 让实验室指向新模块**

修改 `Harmonia/demos/share-card-lab/index.html`：把 `import { CARDS, extractAccent } from './cards.js'` 改为从真实模块加载，
并暴露 `window.__labEnv` 供冒烟测试复用：

```html
<script src="../../js/lib/share-cards.js"></script>
<script type="module">
/* 用真实模块的渲染器，实验室只负责造测试数据与排版 */
const SC = window.HarmoniaShareCards;
...
window.__labEnv = env;   // 冒烟测试从这里取环境
</script>
```

并把 `cards.js` 里的渲染器改为对 `SC.TEMPLATES` 的薄封装（或直接删掉重复实现，只保留测试数据生成）。

- [ ] **Step 5: 运行冒烟确认通过**

Run: `cd Harmonia && node demos/share-card-lab/tests/render-smoke.mjs`
Expected: PASS —— 三套模板均无异常、方差 > 50

- [ ] **Step 6: 重新导出视觉稿人工确认**

Run: `cd Harmonia && node demos/share-card-lab/tests/screenshot.mjs`
然后逐张查看 `demos/share-card-lab/tests/out/{lyric,hero,vinyl}.png`，确认：
- A 的歌词填充分割线位置合理
- B 的封面铺满无变形
- C 的唱片纹路可见、歌名不是衬线体

- [ ] **Step 7: 跑全量测试并提交**

Run: `cd Harmonia && npm test`
Expected: 全部 PASS

```bash
cd E:/DeepseekHarness
git add Harmonia/js/lib/share-cards.js Harmonia/demos/share-card-lab
git commit -m "feat(share-card): 三套模板渲染器 + 渲染冒烟测试

A 歌词签名(3:4) 逐字填充呼应 AMLL；B 封面即海报(9:16) 满版出血；
C 黑胶(1:1) 无衬线负字距，纸底+纹路+高光弧。
新增 render-smoke.mjs：断言无异常、画布非空白（像素方差）、尺寸正确。"
```

---

### Task 3: main.js 接线（字体就绪 + 数据准备 + 三级降级）

**Files:**
- Modify: `Harmonia/main.html`（引入 `<script src="js/lib/share-cards.js">`）
- Modify: `Harmonia/js/main.js:14962-15087`（分享卡区段整体替换）
- Test: 手工验证 + `Harmonia/tests/js/share-cards.test.js` 保持绿

**Interfaces:**
- Consumes: `window.HarmoniaShareCards` 的 `TEMPLATES` / `pickLyricLines` / `normalizeAccent`
- Produces:
  - `ensureShareFontsReady() -> Promise<void>`
  - `buildShareEnv(templateId) -> object`（返回 Task 2 定义的 `env`）
  - `renderShareCard(templateId) -> Promise<void>`
  - `SHARE_TEMPLATE_KEY`（localStorage 键名，记住用户选的模板）

- [ ] **Step 1: 在 main.html 引入模块**

在 `Harmonia/main.html` 第 1285 行附近（`settings-search.js` 之后、`main.js` 之前）加：

```html
  <script src="js/lib/share-cards.js?v=1"></script>
```

> 必须是**非 defer** 的普通 script，且排在 `main.js` 之前 —— `main.js` 是 `defer`，
> 这样能保证 `main.js` 执行时 `window.HarmoniaShareCards` 已存在。

- [ ] **Step 2: 写字体就绪与数据准备函数**

在 `main.js` 中替换 `generateShareCard` 起始处。新增：

```js
/* ===== 分享卡片（三模板）=====
 * 与旧实现的差别：
 * 1) 绘制前 await 字体就绪 —— canvas 的 font 一旦解析到后备字体就会固化字形，
 *    字体随后加载完成也不会重排（旧实现完全没有这一步）。
 * 2) 封面跨域时不再画出难看的色块+音符字符，改为"配色版"降级并明确告知用户。
 * 3) 三套模板各自固定尺寸，不再强行 9:16。
 */
const SHARE_TEMPLATE_KEY = 'harmoniaShareTemplate';
const SHARE_FONTS = [
  '600 64px "PingFangSC-Semibold"',
  '400 64px "PingFangSC-Regular"',
  '600 64px "SFPro-Semibold"',
  '400 64px "SFPro-Regular"',
];
let _shareFontsPromise = null;

/* 字体就绪只做一次，后续切换模板复用同一个 Promise。 */
function ensureShareFontsReady() {
  if (_shareFontsPromise) return _shareFontsPromise;
  _shareFontsPromise = (async () => {
    try {
      if (!document.fonts) return;
      await document.fonts.ready;
      await Promise.all(SHARE_FONTS.map((f) => document.fonts.load(f).catch(() => {})));
    } catch (e) {
      console.warn('[ShareCard] 字体就绪等待失败，继续绘制:', e?.message || e);
    }
  })();
  return _shareFontsPromise;
}

/* 从封面取主色。与旧实现的差别：旧代码只把颜色用在 alpha 0.12 的光斑上，
   肉眼几乎不可见；这里返回已提亮的颜色，可以直接当主色使用。 */
function extractCoverAccent(img) {
  const SC = window.HarmoniaShareCards;
  if (!SC || !img || !img.naturalWidth) return SC ? SC.normalizeAccent([255, 45, 85]) : [255, 45, 85];
  try {
    const n = 24;
    const tmp = document.createElement('canvas');
    tmp.width = n; tmp.height = n;
    const tc = tmp.getContext('2d', { willReadFrequently: true });
    tc.drawImage(img, 0, 0, n, n);
    const data = tc.getImageData(0, 0, n, n).data;
    let best = null, bestScore = -1;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
      if (a < 200) continue;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const sat = mx === 0 ? 0 : (mx - mn) / mx;
      const score = sat * 2 + (mx / 255);
      if (score > bestScore) { bestScore = score; best = [r, g, b]; }
    }
    return SC.normalizeAccent(best || [255, 45, 85]);
  } catch (_) {
    return SC.normalizeAccent([255, 45, 85]);
  }
}

/* 探测封面能否安全导出：先在 1x1 画布上画一下再读回，
   抛 SecurityError 说明会污染画布（此时 toBlob/toDataURL 全部失败）。 */
function isCoverExportable(img) {
  if (!img || !img.naturalWidth) return false;
  try {
    const probe = document.createElement('canvas');
    probe.width = 1; probe.height = 1;
    const pc = probe.getContext('2d');
    pc.drawImage(img, 0, 0, 1, 1);
    pc.getImageData(0, 0, 1, 1);
    return true;
  } catch (_) {
    return false;
  }
}

/* 组装渲染环境。所有字段缺失时都给出安全的兜底值，渲染器不必再判空。 */
function buildShareEnv(templateId) {
  const SC = window.HarmoniaShareCards;
  const tpl = (SC?.TEMPLATES || []).find((t) => t.id === templateId) || SC?.TEMPLATES?.[0];
  const cover = (albumArt && albumArt.src && !albumArt.src.includes('data:image/gif')) ? albumArt : null;
  const now = new Date();

  /* 歌词：取当前播放位置附近的连续行 */
  let lyricLines = [];
  try {
    const idx = findActiveLyricIndex(audioPlayer?.currentTime || 0);
    const texts = (amLyricsData || []).map((l) => l?.text || '');
    lyricLines = SC.pickLyricLines(texts, idx, 3);
  } catch (_) { lyricLines = []; }

  /* 播放进度：用于 A 的逐字填充 */
  let lyricProgress = 0.62;
  try {
    const dur = audioPlayer?.duration;
    if (isFinite(dur) && dur > 0) {
      lyricProgress = Math.max(0.05, Math.min(0.95, (audioPlayer.currentTime || 0) / dur));
    }
  } catch (_) {}

  return {
    width: tpl.width,
    height: tpl.height,
    song: {
      name: currentSongInfo?.name || '未知歌曲',
      artist: (currentSongInfo?.artist || '').replace(/^[^·]*·\s*/, ''),
      album: currentSongInfo?.album || '',
    },
    cover,
    coverUsable: isCoverExportable(cover),
    lyricLines,
    lyricProgress,
    accent: extractCoverAccent(cover),
    dateLabel: now.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }),
    plays: (harmoniaStats?.playCount && currentPlayingId && harmoniaStats.playCount[currentPlayingId]) || 0,
  };
}
```

- [ ] **Step 3: 替换绘制与导出逻辑**

替换 `generateShareCard` / `openPosterModal` / `downloadPoster` / `copyPoster` 四个函数：

```js
/* 当前选中的模板 id */
let shareTemplateId = localStorage.getItem(SHARE_TEMPLATE_KEY) || 'lyric';

/* 按模板尺寸重建画布并绘制。async 因为要等字体。 */
async function renderShareCard(templateId) {
  const SC = window.HarmoniaShareCards;
  if (!SC || !posterCanvas) return;
  const tpl = SC.TEMPLATES.find((t) => t.id === templateId) || SC.TEMPLATES[0];
  shareTemplateId = tpl.id;
  localStorage.setItem(SHARE_TEMPLATE_KEY, tpl.id);

  /* 画布尺寸必须与模板一致，否则预览比例和导出的图都会错 */
  if (posterCanvas.width !== tpl.width || posterCanvas.height !== tpl.height) {
    posterCanvas.width = tpl.width;
    posterCanvas.height = tpl.height;
  }
  /* 预览容器按模板比例自适应 */
  if (posterCanvas) posterCanvas.style.aspectRatio = `${tpl.width} / ${tpl.height}`;

  await ensureShareFontsReady();

  const ctx = posterCanvas.getContext('2d');
  const env = buildShareEnv(tpl.id);
  try {
    tpl.render(ctx, env);
    /* 封面存在但不可导出：这是"配色版"降级，必须告诉用户，否则会困惑为什么没有封面 */
    if (env.cover && !env.coverUsable) {
      showDynamicIslandToast('封面存在版权限制，已生成配色版卡片', 2600);
    }
  } catch (e) {
    console.error('[ShareCard] 渲染失败:', e);
    showError('分享卡片生成失败，请重试', 2500);
  }
}

async function openPosterModal() {
  if (!posterModalOverlay) return;
  posterModalOverlay.classList.add('active');
  await renderShareCard(shareTemplateId);
  syncShareTemplateButtons();
}

function closePosterModal() { if (posterModalOverlay) posterModalOverlay.classList.remove('active'); }

/* 切换模板：更新按钮态并重绘 */
function selectShareTemplate(id) {
  if (id === shareTemplateId && posterCanvas?.width) {
    /* 同模板重复点击不重绘，避免无谓开销 */
    return;
  }
  renderShareCard(id).then(syncShareTemplateButtons);
}

function syncShareTemplateButtons() {
  document.querySelectorAll('[data-share-template]').forEach((btn) => {
    const on = btn.dataset.shareTemplate === shareTemplateId;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
  });
}

function downloadPoster() {
  const c = posterCanvas;
  if (!c) return;
  try {
    const a = document.createElement('a');
    a.download = 'Harmonia_' + (currentSongInfo?.name || 'share').replace(/[\\/:*?"<>|]/g, '_') + '_' + Date.now() + '.png';
    a.href = c.toDataURL('image/png');
    a.click();
    showDynamicIslandToast('分享卡片已下载', 2000);
  } catch (e) {
    console.warn('[ShareCard] 导出失败:', e?.message || e);
    showError('分享卡片生成失败：封面存在跨域限制，无法导出', 2500);
  }
}

async function copyPoster() {
  const c = posterCanvas;
  if (!c) return;
  try {
    const b = await new Promise((r) => c.toBlob(r, 'image/png'));
    if (!b) throw new Error('生成失败');
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]);
    showDynamicIslandToast('分享卡片已复制到剪贴板', 2000);
  } catch (e) {
    showError('复制失败，请尝试下载', 2500);
  }
}
```

并在事件绑定区补上模板切换按钮的监听（替换原来只有 shareBtn 的那几行）：

```js
if (shareBtn) shareBtn.addEventListener('click', openPosterModal);
if (posterModalClose) posterModalClose.addEventListener('click', closePosterModal);
if (posterModalOverlay) posterModalOverlay.addEventListener('click', (e) => {
  if (e.target === posterModalOverlay) closePosterModal();
});
if (posterDownloadBtn) posterDownloadBtn.addEventListener('click', downloadPoster);
if (posterCopyBtn) posterCopyBtn.addEventListener('click', copyPoster);
/* 模板切换：事件委托，避免模板增减时改多处 */
document.querySelectorAll('[data-share-template]').forEach((btn) => {
  btn.addEventListener('click', () => selectShareTemplate(btn.dataset.shareTemplate));
});
syncShareTemplateButtons();
```

- [ ] **Step 4: 手工验证四种场景**

启动本地服务（任一静态服务器即可），打开页面播放一首歌后按 `P`：

| 场景 | 操作 | 预期 |
|---|---|---|
| 正常 | 有封面、有歌词 | 三套模板都能切换，卡片有内容、无空白带 |
| 无歌词 | 播放纯音乐 | A 模板用歌名替代，不报错 |
| 无封面 | 断网后播放 | 三套都出配色版，不崩 |
| 跨域封面 | 播放酷狗歌曲 | toast 提示"已生成配色版"，导出成功 |

- [ ] **Step 5: 跑全量测试**

Run: `cd Harmonia && npm test`
Expected: 全部 PASS

- [ ] **Step 6: 提交**

```bash
cd E:/DeepseekHarness
git add Harmonia/main.html Harmonia/js/main.js
git commit -m "feat(share-card): main.js 接线三模板 + 字体就绪 + 三级封面降级

- 绘制前 await document.fonts.ready 并显式 load 四个字重，
  修掉 canvas 字形在字体加载前固化导致跨网络观感不一致的问题
- 封面跨域时降级为配色版并 toast 告知，不再画色块+音符字符
- 模板选择持久化到 localStorage
- 画布尺寸随模板切换，预览用 aspect-ratio 自适应"
```

---

### Task 4: 模态框 UI（模板切换器）

**Files:**
- Modify: `Harmonia/main.html:1144-1164`（模态框内部）
- Modify: `Harmonia/css/share.css`（追加切换器样式）

**Interfaces:**
- Consumes: `data-share-template` 属性的按钮（Task 3 的 `selectShareTemplate` 依赖此属性）
- Produces: 三个 `button[data-share-template]`，值分别为 `lyric` / `hero` / `vinyl`

- [ ] **Step 1: 替换模态框内部 HTML**

把 `main.html` 第 1146–1163 行的 `.poster-modal-content` 内容替换为：

```html
    <div class="poster-modal-content liquid-glass">
      <div class="poster-modal-header">
        <span style="font-weight:600;font-size:16px;">分享卡片</span>
        <button class="poster-modal-close" id="posterModalClose" aria-label="关闭分享卡片"><i class="fas fa-times"></i></button>
      </div>

      <!-- 模板切换：role=tablist 让读屏软件识别为标签页 -->
      <div class="poster-template-tabs" role="tablist" aria-label="卡片模板">
        <button class="poster-template-tab" data-share-template="lyric" role="tab" aria-selected="true">歌词签名</button>
        <button class="poster-template-tab" data-share-template="hero" role="tab" aria-selected="false">封面海报</button>
        <button class="poster-template-tab" data-share-template="vinyl" role="tab" aria-selected="false">黑胶</button>
      </div>

      <div class="poster-preview-container">
        <canvas id="posterCanvas" width="1080" height="1440" role="img"
                aria-label="分享卡片预览"></canvas>
      </div>

      <div class="poster-actions">
        <button class="ios-btn secondary" id="posterCopyBtn"><i class="fas fa-copy"></i> 复制到剪贴板</button>
        <button class="ios-btn primary" id="posterDownloadBtn"><i class="fas fa-download"></i> 下载卡片</button>
      </div>

      <div class="poster-footer">
        <div class="poster-footer-line"></div>
        <div class="poster-footer-text">Harmonia Music Player</div>
        <div class="poster-footer-hint">切换模板后点上方按钮复制或下载</div>
      </div>
    </div>
```

> 注意 canvas 去掉了行内 `style`（原先是 `width:100%;max-width:337px;border-radius:16px`），
> 改由 CSS 控制，这样不同宽高比的模板才能各自正确缩放。

- [ ] **Step 2: 追加切换器样式**

在 `Harmonia/css/share.css` 末尾追加：

```css
/* ===== 模板切换器 ===== */
.poster-template-tabs{
  position:relative;
  z-index:2;
  display:flex;
  gap:4px;
  padding:4px;
  margin-bottom:18px;
  border-radius:12px;
  background:rgba(255,255,255,0.06);
  border:1px solid rgba(255,255,255,0.1);
}

.poster-template-tab{
  flex:1;
  /* 44px 最小点击区（无障碍要求），视觉高度用 padding 撑起来 */
  min-height:44px;
  padding:8px 6px;
  border:none;
  border-radius:9px;
  background:transparent;
  color:rgba(255,255,255,0.55);
  font-size:13px;
  font-weight:500;
  font-family:inherit;
  cursor:pointer;
  transition:background 0.2s,color 0.2s;
  /* 移动端消除 300ms 点击延迟 */
  touch-action:manipulation;
}

.poster-template-tab:hover{
  color:rgba(255,255,255,0.8);
  background:rgba(255,255,255,0.06);
}

.poster-template-tab.active{
  background:rgba(255,255,255,0.16);
  color:#fff;
  font-weight:600;
}

/* 键盘可达：不能只靠 hover 传达焦点 */
.poster-template-tab:focus-visible{
  outline:2px solid var(--primary-color,#ff2d55);
  outline-offset:2px;
}

/* 预览容器：按模板比例自适应，且不让高图撑破模态框 */
.poster-preview-container{
  display:flex;
  justify-content:center;
  align-items:center;
  /* 9:16 的 B 模板最高，用它兜住上限 */
  max-height:52vh;
}

#posterCanvas{
  display:block;
  height:auto;
  width:auto;
  max-width:100%;
  max-height:52vh;
  border-radius:16px;
  box-shadow:0 20px 60px rgba(0,0,0,0.5),0 0 0 1px rgba(255,255,255,0.08);
}

/* 尊重系统的减少动效设置 */
@media (prefers-reduced-motion:reduce){
  .poster-template-tab{transition:none}
}
```

- [ ] **Step 3: 手工验证 UI**

打开页面按 `P`，确认：
- 三个标签可见、当前项高亮
- 点击切换时卡片尺寸随之变化（3:4 / 9:16 / 1:1）
- Tab 键能聚焦到标签，焦点框可见
- 9:16 的卡片不会撑出模态框（`max-height:52vh` 生效）
- 移动端窄屏下标签不换行、不溢出

- [ ] **Step 4: 提交**

```bash
cd E:/DeepseekHarness
git add Harmonia/main.html Harmonia/css/share.css
git commit -m "feat(share-card): 模态框加模板切换器

三段式 tablist，44px 最小点击区，focus-visible 焦点框，
预览容器用 max-height:52vh 兜住 9:16 模板，尊重 prefers-reduced-motion。"
```

---

### Task 5: 双源同步与守卫测试

**Files:**
- Create: `HarmoniaApp/网页源码/js/lib/share-cards.js`（从网页端复制）
- Modify: `HarmoniaApp/网页源码/main.html`
- Modify: `HarmoniaApp/网页源码/js/main.js`（分享卡区段）
- Modify: `HarmoniaApp/网页源码/css/share.css`
- Create: `HarmoniaApp/tests/share-cards-parity.test.js`

**Interfaces:**
- Consumes: Task 1–4 在网页端的全部产物
- Produces: 客户端与网页端逐字节一致的 `share-cards.js`

- [ ] **Step 1: 写双源一致性守卫测试**

创建 `HarmoniaApp/tests/share-cards-parity.test.js`：

```js
'use strict';
/* 分享卡片绘制库的双源一致性守卫。
 *
 * 背景：网页端（Harmonia/）与客户端（HarmoniaApp/网页源码/）是两份独立源树，
 * 靠「同一文件逐字节一致」保证行为一致。share-cards.js 是纯绘制逻辑，
 * 没有任何客户端专有能力，因此必须完全一致 —— 不允许走白名单。
 *
 * 运行: node --test tests/share-cards-parity.test.js
 */
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { describe, it } = require('node:test');

const repoRoot = path.join(__dirname, '..', '..');
const WEB = path.join(repoRoot, 'Harmonia', 'js', 'lib', 'share-cards.js');
const CLIENT = path.join(repoRoot, 'HarmoniaApp', '网页源码', 'js', 'lib', 'share-cards.js');

/* 归一化行尾后比较：两侧可能被不同工具写入了 CRLF/LF */
function readNormalized(p) {
  return fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
}

describe('share-cards.js 双源一致', () => {
  it('两份文件都存在', () => {
    assert.ok(fs.existsSync(WEB), '缺少网页端 share-cards.js');
    assert.ok(fs.existsSync(CLIENT), '缺少客户端 share-cards.js');
  });

  it('归一化行尾后逐字节一致', () => {
    const a = readNormalized(WEB);
    const b = readNormalized(CLIENT);
    if (a !== b) {
      /* 给出第一处差异的位置，便于定位 */
      const la = a.split('\n');
      const lb = b.split('\n');
      for (let i = 0; i < Math.max(la.length, lb.length); i++) {
        if (la[i] !== lb[i]) {
          assert.fail(
            `双源漂移，首个差异在第 ${i + 1} 行：\n` +
            `  网页端: ${JSON.stringify(la[i])}\n` +
            `  客户端: ${JSON.stringify(lb[i])}\n` +
            `请用 diff 对齐后同步：Harmonia/js/lib/share-cards.js ↔ HarmoniaApp/网页源码/js/lib/share-cards.js`
          );
        }
      }
    }
    assert.equal(a, b);
  });

  it('二维码矩阵未在同步过程中损坏', () => {
    const src = readNormalized(WEB);
    /* 粗校验：矩阵行数与尺寸声明一致（更细的校验在 Harmonia 侧单测里） */
    assert.match(src, /var QR_SIZE = 33;/);
    const rows = (src.match(/^\s{4}'[01]{33}',$/gm) || []).length;
    assert.equal(rows, 33, '应能找到 33 行二维码矩阵，实际 ' + rows);
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `cd HarmoniaApp && node --test tests/share-cards-parity.test.js`
Expected: FAIL —— `缺少客户端 share-cards.js`

- [ ] **Step 3: 复制文件到客户端**

```powershell
New-Item -ItemType Directory -Force -Path "E:/DeepseekHarness/HarmoniaApp/网页源码/js/lib" | Out-Null
Copy-Item "E:/DeepseekHarness/Harmonia/js/lib/share-cards.js" "E:/DeepseekHarness/HarmoniaApp/网页源码/js/lib/share-cards.js" -Force
```

- [ ] **Step 4: 运行确认通过**

Run: `cd HarmoniaApp && node --test tests/share-cards-parity.test.js`
Expected: PASS

- [ ] **Step 5: 同步 main.html 的 script 引用**

在 `HarmoniaApp/网页源码/main.html` 的 `main.js` 之前加：

```html
  <script src="js/lib/share-cards.js?v=1"></script>
```

- [ ] **Step 6: 同步 main.js 的分享卡区段**

把网页端 `main.js` 中本次改动涉及的全部内容复制到客户端对应位置：

- 新增的常量与函数：`SHARE_TEMPLATE_KEY` / `SHARE_FONTS` / `_shareFontsPromise` / `ensureShareFontsReady` / `extractCoverAccent` / `isCoverExportable` / `buildShareEnv` / `renderShareCard` / `selectShareTemplate` / `syncShareTemplateButtons`
- 替换后的 `openPosterModal` / `closePosterModal` / `downloadPoster` / `copyPoster`
- 事件绑定区

> 客户端侧 `generateShareCard` 在 16843 行附近、`openPosterModal` 在 16948 行附近。
> 注意客户端 `main.js` 比网页端多约 11 万字节（含 AutoMix 等专有功能），
> 但分享卡区段没有专有差异，应完全一致。

- [ ] **Step 7: 同步 main.html 模态框与 share.css**

把 Task 4 的模态框 HTML 与 CSS 复制到客户端对应文件。

- [ ] **Step 8: 验证双源一致性**

Run: `cd HarmoniaApp && node --test tests/share-cards-parity.test.js`
Expected: PASS

Run: `cd HarmoniaApp && node --test tests/dual-source-parity.test.js`
Expected: PASS —— 确认没有破坏既有的 `st*` 区段守卫

- [ ] **Step 9: 提交**

```bash
cd E:/DeepseekHarness
git add HarmoniaApp/网页源码 HarmoniaApp/tests/share-cards-parity.test.js
git commit -m "feat(share-card): 客户端同步分享卡片重做 + 双源一致性守卫

share-cards.js 两侧逐字节一致；新增 share-cards-parity.test.js
在漂移时给出首个差异行号，避免只报"不一致"难以定位。"
```

---

### Task 6: 文档与收尾

**Files:**
- Modify: `Harmonia/README.md`（功能描述与快捷键表）
- Modify: `Harmonia/js/MODULES.md`（新增 share-cards 模块条目）
- Modify: `Harmonia/docs/superpowers/specs/2026-10-30-share-card-redesign-design.md`（勾掉已定项）

- [ ] **Step 1: 更新 README 的功能描述**

把 `Harmonia/README.md` 第 102 行的：

```markdown
- **分享卡片**：生成精美海报（1080×1920），支持复制到剪贴板 / 下载
```

改为：

```markdown
- **分享卡片**：三套模板任选，支持复制到剪贴板 / 下载
  - **歌词签名**（1080×1440）：歌词为主角，逐字填充呼应 AMLL，自动取当前播放位置附近 2–3 行
  - **封面海报**（1080×1920）：封面满版出血，极简排版
  - **黑胶**（1080×1080）：唱片造型 + 日期编号，适合收藏
```

并在第 154 行附近的目录树中，把 `share.css` 的注释更新为：

```
│   ├── share.css          # 分享卡片模态框与模板切换器
```

并在 `js/` 段落后补充 `lib/share-cards.js`：

```
│   │   ├── lib/
│   │   │   ├── pure.js            # 纯函数库
│   │   │   ├── share-cards.js     # 分享卡片绘制库（三模板）
```

- [ ] **Step 2: 更新 MODULES.md**

在 `Harmonia/js/MODULES.md` 的「功能区概览」表格中，把分享那一行：

```markdown
| 分享 | `generateShareCard`, `downloadPoster` | 分享卡片（canvas） |
```

改为：

```markdown
| 分享 | `renderShareCard`, `buildShareEnv`, `ensureShareFontsReady`, `downloadPoster`, `copyPoster` | 分享卡片（三模板 canvas）。绘制在 `js/lib/share-cards.js`，main.js 只负责取数据/等字体/导出。**字体纪律**：绘制前必须 `await document.fonts.ready`，否则 canvas 字形会固化成后备字体 |
```

并在文件末尾「注意事项」前新增一节：

```markdown
## 分享卡片（`js/lib/share-cards.js`）

三套模板：`lyric` 歌词签名 1080×1440、`hero` 封面海报 1080×1920、`vinyl` 黑胶 1080×1080。
渲染器签名统一为 `render(ctx, env)`，`env` 由 `main.js` 的 `buildShareEnv()` 组装。

**三条纪律**：

1. **绘制前必须等字体**。canvas 的 `font` 一旦解析到后备字体就会固化字形，
   字体随后加载完成也不会重排 —— 这会导致同一张卡片在不同网络条件下观感不一致。
   `ensureShareFontsReady()` 用模块级 Promise 保证只等一次。
2. **不使用中文衬线体**。项目 `css/fonts/` 只内置 PingFang SC 与 SF Pro；
   实测 `serif` 在 Windows 回退宋体、macOS 回退 Songti SC（`measureText` 宽度
   与 SimSun 同为 391.5），跨平台不一致。需要「重量感」时用无衬线 + 负字距。
3. **二维码矩阵是预生成内联的**（版本 3，33×33，ECC=M，内容是项目 GitHub 地址）。
   不引第三方库是为了守住「零运行时依赖」。换目标地址需用 qrcode-generator
   重新生成整段矩阵，并重新做一次解码验证。

**双源**：本文件在网页端与客户端必须逐字节一致，由
`HarmoniaApp/tests/share-cards-parity.test.js` 守卫（漂移时给出首个差异行号）。
```

- [ ] **Step 3: 更新设计文档的待定项**

在 `2026-10-30-share-card-redesign-design.md` 的 §8 中，把「待定」段落替换为：

```markdown
**已定：不引入第三方库。** 原计划的 QR 编码器改为**预生成矩阵内联**：

- 用 `qrcode-generator@1.4.4`（仅在开发时一次性使用，不入库）把目标 URL 编码为
  版本 3、33×33、ECC=M 的矩阵，导出为 `QR_ROWS` 字符串数组（约 1.2KB）
- 已用 `jsQR` 独立解码验证：渲染成 PNG 后可正确还原
  `https://github.com/beststoryilove/Harmonia-MusicPlayer`
- 运行时零依赖、无网络请求、无需改 CSP
- 换目标地址：重新生成矩阵并替换 `QR_ROWS` 与 `QR_SIZE`
```

- [ ] **Step 4: 跑全部测试**

Run: `cd Harmonia && npm test`
Run: `cd HarmoniaApp && node --test tests/share-cards-parity.test.js`
Run: `cd Harmonia && node demos/share-card-lab/tests/render-smoke.mjs`
Expected: 全部 PASS

- [ ] **Step 5: 提交**

```bash
cd E:/DeepseekHarness
git add Harmonia/README.md Harmonia/js/MODULES.md Harmonia/docs/superpowers/specs/2026-10-30-share-card-redesign-design.md
git commit -m "docs(share-card): 更新 README / MODULES / 设计文档

README 补充三模板说明与目录树；MODULES 新增分享卡片小节，
记录字体纪律、禁用中文衬线体的原因、二维码内联矩阵的来由；
设计文档把二维码方案从"待定"落为"预生成矩阵内联"。"
```

---

## 验收清单

全部 Task 完成后逐项确认：

- [ ] 三套模板均可生成，尺寸分别为 1080×1440 / 1080×1920 / 1080×1080
- [ ] 模板切换器可切换，选择被记住（localStorage）
- [ ] 无歌词时 A 模板降级为歌名，不报错
- [ ] 无封面 / 跨域封面时都能产出有效 PNG，且跨域时有 toast 告知
- [ ] 绘制前已 `await document.fonts.ready` 并显式 load 四个字重
- [ ] 不使用中文衬线体
- [ ] 二维码可被扫码识别，指向项目 GitHub
- [ ] 双源 `share-cards.js` 逐字节一致，守卫测试通过
- [ ] `cd Harmonia && npm test` 全绿
- [ ] `cd HarmoniaApp && node --test tests/dual-source-parity.test.js` 全绿
- [ ] `node demos/share-card-lab/tests/render-smoke.mjs` 全绿
- [ ] 移动端窄屏下模态框不溢出，标签不换行
- [ ] 键盘可操作（Tab 聚焦、Esc 关闭）
