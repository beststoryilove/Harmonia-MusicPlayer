# Legacy 歌词大小接入 + TTML 结构回填 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让「歌词大小」滑块对非 AMLL（legacy）歌词生效，并让 legacy 通路正确渲染 TTML 的对唱 / 背景行 / 重叠时间轴。

**Architecture:** 把 `Harmonia/demos/ttml-lyric-modes/` 中已验证的自研引擎（纯函数清洗 + 嵌套背景行 + 逐行弹簧滚动）打包成单文件 `js/lib/lyric-engine.js`（classic IIFE，无 ES module，兼容 `file://`），由 `renderLegacyLyricLines` 调用；字号统一改为 `calc(Npx * var(--lyrics-size-scale,1))`。

**Tech Stack:** 原生 JS（无构建步骤、零 npm 运行时依赖）、Web Animations API、CSS 自定义属性、`node:test`。

**Spec:** `Harmonia/docs/superpowers/specs/2026-10-06-legacy-lyrics-size-and-ttml-structure-design.md`

## Global Constraints

- **双源同改**：`Harmonia/`（网页端）与 `HarmoniaApp/网页源码/`（App 端样板）是同源分叉，除 Task 8 明确列出的差异点外，**每个改动都要在两边各做一次**。
- **禁止触碰双源 main.js 的智能过渡（`st*`）区段**：以 `/* ================= 智能过渡（Smart Transition，st 前缀）=================` 为起点、`const _origPlaySong = playSong;` 为终点，共 1000+ 行。`HarmoniaApp/tests/dual-source-parity.test.js` 会逐字节比对两侧该区段，任何一侧单独改动都会 FAIL。
- **不改动 demo**：`Harmonia/demos/ttml-lyric-modes/` 全程只读（它是引擎的来源与对照）。
- **不引入第三方依赖**；`js/lib/lyric-engine.js` 必须是 classic script（不能出现 `import`/`export`/顶层 `await`），与 `js/lib/pure.js` 同款 UMD 包装。
- **不动 AMLL 通路行为**：`renderAMLLLines` 的 AMLL 分支（`isAMLLRendererMode()` 为真时）保持现状。
- **字号基准值不得改变**（100% 时视觉与现在完全一致）：主界面正文 40px / 音译 28px / 翻译 28px；移动全屏 768px 档 32px+22px、480px 档 28px+20px、360px 档 20px+16px。
- **测试运行方式**：`cd Harmonia && npm run test:js`（等价 `node --test --experimental-test-isolation=none "tests/js/*.test.js"`）。**零依赖约定**：测试不得 `require` 新 npm 包；需要 `@xmldom/xmldom` 时复用 `tools/amll-build/node_modules/@xmldom/xmldom`（已被 `tests/js/amll-lyrics.test.js` 验证可用）。
- **提交**：本机 DSH 文件策略为 `danger-full-access`，`git add/commit` 实测可用。
  每个 Task 照常提交；若某次提交真的失败（例如 `.git/index.lock: Permission denied`），
  记录 `git status --short` 后继续下一 Task —— 不得为此修改 ACL，也不得绕过。

---

## File Structure

| 文件 | 职责 | 动作 |
|---|---|---|
| `Harmonia/js/lib/lyric-engine.js` | 引擎单文件（规范化 / 清洗 / 分组 / 弹簧 / 行组 / 布局） | 新建（改编自 demo） |
| `Harmonia/css/lyric-engine.css` | 引擎 DOM 的样式（行组 / 嵌套背景行 / 对唱），字号乘 `--lyrics-size-scale` | 新建（改编自 demo） |
| `Harmonia/js/main.js` | 接线：legacy 渲染改走引擎、字号重测、动画模式预设、rAF 驱动 | 修改 |
| `Harmonia/css/player.css` | legacy 主界面字号接入 scale | 修改 |
| `Harmonia/css/responsive.css` | 移动全屏四档字号接入 scale | 修改 |
| `Harmonia/main.html` | 引入 `lyric-engine.css` + `js/lib/lyric-engine.js` | 修改 |
| `Harmonia/tests/js/lyric-engine.test.js` | 引擎纯函数 + CSS 守卫测试 | 新建 |
| `HarmoniaApp/网页源码/{js/lib/lyric-engine.js, css/lyric-engine.css, js/main.js, css/player.css, css/responsive.css, main.html}` | App 端同源同步 | 修改/新建 |
| `Harmonia/js/MODULES.md`、`Harmonia/README.md`、`Harmonia/demos/ttml-lyric-modes/README.md` | 文档更新 | 修改 |

---

## Task 1: 引擎单文件（纯函数层）+ 单测

先做**可单测的纯函数层**（规范化 / 清洗 / 分组），它承载「对唱 / 背景 / 重叠」的正确性，也是全部后续任务的地基。DOM 层在 Task 2。

**Files:**
- Create: `Harmonia/js/lib/lyric-engine.js`
- Test: `Harmonia/tests/js/lyric-engine.test.js`

**Interfaces:**
- Consumes: 无（本 Task 不依赖既有代码）
- Produces（`window.HarmoniaLyricEngine` 上暴露，后续 Task 依赖这些名字）：
  - `ROLE = { MAIN:'main', DUET:'duet', BG:'bg' }`
  - `FALLBACK_LINE_MS = 5000`
  - `roleOf(line) -> 'main'|'duet'|'bg'`（背景优先于对唱）
  - `lineText(line) -> string`
  - `normalizeLines(lines) -> NormLine[]`（NormLine 含 `startMs`/`endMs`/`index`/`role`/`text`/`words`，按起点升序）
  - `findActiveLines(lines, ms) -> NormLine[]`
  - `selectActiveSet(lines, ms, lastFg, {maxBg}) -> {fg, bgSlots, active}`
  - `summarize(lines) -> {total, main, duet, bg, overlapGroups, peakConcurrent, durationMs}`
  - `optimizeLines(lines, options?) -> {lines, attachTo: Map<number,number>, options}`
  - `buildGroups(lines, attachTo) -> Array<{main, bg, startMs, endMs}>`

- [ ] **Step 1: 写失败测试（纯函数契约）**

创建 `Harmonia/tests/js/lyric-engine.test.js`：

```js
/* Legacy 歌词引擎（js/lib/lyric-engine.js）纯函数契约测试
 *
 * 覆盖两个用户可见缺陷的结构性根因：
 *   1) legacy 行映射丢掉 isBG/isDuet → 对唱与背景行塌陷成普通行；
 *   2) legacy 调度只取单个 active 行 → 重叠时间轴下的并行行被吞掉。
 * 因此这里的断言全部围绕「角色判定」「活动行集合」「背景行归属」。
 *
 * 运行：cd Harmonia && npm run test:js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ENGINE_PATH = path.join(__dirname, '..', '..', 'js', 'lib', 'lyric-engine.js');
const SAMPLE_DIR = path.join(__dirname, '..', '..', 'demos', 'ttml-lyric-modes', 'samples');

/* 引擎是 classic script：在 Node 下用 require 取得同一份导出（UMD 包装）。 */
const E = require(ENGINE_PATH);

/* ── 真实样本的生产解析通路 ──────────────────────────────────────────────
 * AMLL 官方 parseTTML 在 Node 下需要注入 DOMParser。取值路径沿用
 * tests/js/amll-lyrics.test.js 的既有约定：先看全局，再从构建工程的
 * node_modules 取 —— 不新增 npm 依赖（本目录的测试约定是零依赖）。
 * 为什么用生产解析链而不是写一个测试专用 TTML 解析器：用户真实播放时走的
 * 就是这条链，测它才对「结构信息有没有真的活到渲染层」有证明力。 */
function loadXmldom() {
  const candidates = [
    '@xmldom/xmldom',
    path.join(__dirname, '..', '..', 'tools', 'amll-build', 'node_modules', '@xmldom', 'xmldom'),
  ];
  for (const id of candidates) {
    try {
      const mod = require(id);
      if (mod && (mod.DOMParser || (mod.default && mod.default.DOMParser))) {
        return mod.DOMParser || mod.default.DOMParser;
      }
    } catch (_) { /* 试下一个候选 */ }
  }
  return null;
}
const DomParserImpl = loadXmldom();
if (DomParserImpl) globalThis.DOMParser = DomParserImpl;

const VENDOR_LYRIC_PATH = path.join(__dirname, '..', '..', 'js', 'vendor', 'amll-lyric.bundle.mjs');
const hasVendor = fs.existsSync(VENDOR_LYRIC_PATH) && !!DomParserImpl;
/** 真实样本 → AMLL 行（生产解析链：官方 parseTTML + pure.js 适配层）。 */
async function parseSampleViaAmll(file) {
  const { adaptAmllTtmlLines } = require(path.join(__dirname, '..', '..', 'js', 'lib', 'pure.js'));
  const L = await import(pathToFileURL(VENDOR_LYRIC_PATH).href);
  const text = fs.readFileSync(path.join(SAMPLE_DIR, file), 'utf8');
  return adaptAmllTtmlLines(L.parseTTML(text));
}

const line = (startTime, endTime, extra = {}) => ({ startTime, endTime, words: [], ...extra });

/* ── 角色判定 ─────────────────────────────────────────────────────────── */

test('roleOf：背景优先于对唱', () => {
  assert.equal(E.roleOf({ isBG: true, isDuet: true }), E.ROLE.BG);
  assert.equal(E.roleOf({ isDuet: true }), E.ROLE.DUET);
  assert.equal(E.roleOf({ isPriorityBg: true }), E.ROLE.DUET);
  assert.equal(E.roleOf({}), E.ROLE.MAIN);
});

test('lineText：text 缺失时从 words 拼接', () => {
  assert.equal(E.lineText({ text: '你好' }), '你好');
  assert.equal(E.lineText({ words: [{ word: 'a' }, { word: 'b' }] }), 'ab');
  assert.equal(E.lineText(null), '');
});

/* ── 规范化 ───────────────────────────────────────────────────────────── */

test('normalizeLines：按起点排序并写入派生字段', () => {
  const lines = E.normalizeLines([line(5000, 9000), line(1000, 3000), line(3000, 5000)]);
  assert.deepEqual(lines.map((l) => l.startMs), [1000, 3000, 5000]);
  assert.deepEqual(lines.map((l) => l.index), [0, 1, 2]);
  assert.ok(lines.every((l) => l.endMs > l.startMs));
});

test('normalizeLines：缺失 endTime 时用下一个起点推断；末行用兜底时长', () => {
  const lines = E.normalizeLines([line(1000, NaN), line(4000, 6000), line(9000, undefined)]);
  assert.equal(lines[0].endMs, 4000);
  assert.equal(lines[2].endMs, 9000 + E.FALLBACK_LINE_MS);
});

test('normalizeLines：丢弃无法定时的行', () => {
  assert.equal(E.normalizeLines([line(NaN, 5000), line(1000, 2000), null, {}]).length, 1);
});

/* ── 活动行集合：重叠时间轴的核心 ─────────────────────────────────────── */

test('findActiveLines：区间重叠时返回全部活动行', () => {
  const lines = E.normalizeLines([line(5000, 9000), line(7500, 11000)]);
  assert.deepEqual(E.findActiveLines(lines, 8000).map((l) => l.index), [0, 1]);
});

test('findActiveLines：半开区间（起点含、终点不含）', () => {
  const lines = E.normalizeLines([line(1000, 3000), line(3000, 5000)]);
  assert.deepEqual(E.findActiveLines(lines, 3000).map((l) => l.index), [1]);
  assert.deepEqual(E.findActiveLines(lines, 2999).map((l) => l.index), [0]);
  assert.deepEqual(E.findActiveLines(lines, 999), []);
});

test('findActiveLines：峰值 4 行同时活跃', () => {
  const lines = E.normalizeLines([
    line(1000, 5000), line(2000, 6000), line(3000, 7000), line(4000, 8000),
  ]);
  assert.equal(E.findActiveLines(lines, 4500).length, 4);
});

test('findActiveLines：空输入与越界时刻不抛错', () => {
  assert.deepEqual(E.findActiveLines([], 1000), []);
  assert.deepEqual(E.findActiveLines(E.normalizeLines([line(1000, 2000)]), 0), []);
});

/* ── 主 / 副行选择 ────────────────────────────────────────────────────── */

test('selectActiveSet：副行池跳过与主行同文本的行、对唱优先于背景', () => {
  const lines = E.normalizeLines([
    { startTime: 1000, endTime: 9000, text: '相同', words: [] },
    { startTime: 1000, endTime: 9000, text: '相同', isBG: true, words: [] },
    { startTime: 1000, endTime: 9000, text: 'bg', isBG: true, words: [] },
    { startTime: 1000, endTime: 9000, text: 'duet', isDuet: true, words: [] },
  ]);
  const { bgSlots } = E.selectActiveSet(lines, 2000, null, { maxBg: 2 });
  assert.deepEqual(bgSlots.map(E.lineText), ['duet', 'bg']);
});

/* ── 清洗：背景行归属与重叠保留 ───────────────────────────────────────── */

test('optimizeLines：主行与紧随的背景行时间同步，并记录归属', () => {
  const lines = E.normalizeLines([line(1000, 4000, { text: 'main' }), line(3000, 6000, { isBG: true, text: 'bg' })]);
  const { attachTo } = E.optimizeLines(lines);
  const main = lines.find((l) => l.role === E.ROLE.MAIN);
  const bg = lines.find((l) => l.role === E.ROLE.BG);
  assert.equal(main.startMs, bg.startMs, '主行与背景行起点应一致');
  assert.equal(main.endMs, bg.endMs, '主行与背景行终点应一致');
  assert.ok(main.endMs >= 6000, `终点应覆盖背景行的 6000，实际 ${main.endMs}`);
  assert.equal(attachTo.get(bg.index), main.index, '应记录归属关系');
});

test('optimizeLines：刻意重叠被保留（>100ms 且 >下一行 10%）', () => {
  const lines = E.normalizeLines([line(0, 5000, { text: 'a' }), line(3000, 9000, { text: 'b' })]);
  E.optimizeLines(lines);
  assert.equal(lines[0].endMs, 5000, '刻意重叠必须保留 —— 这正是重叠时间轴的表达');
});

test('optimizeLines：连续背景行只保留第一条为背景（避免刷屏）', () => {
  const lines = E.normalizeLines([
    line(0, 1000, { isBG: true, text: 'bg1' }),
    line(0, 1000, { isBG: true, text: 'bg2' }),
    line(1000, 2000, { text: 'main' }),
  ]);
  E.optimizeLines(lines);
  assert.equal(lines[0].role, E.ROLE.BG);
  assert.equal(lines[1].role, E.ROLE.MAIN);
});

test('optimizeLines：空输入不抛错', () => {
  const { lines, attachTo } = E.optimizeLines([]);
  assert.deepEqual(lines, []);
  assert.equal(attachTo.size, 0);
});

/* ── 分组：嵌套背景行 ─────────────────────────────────────────────────── */

test('buildGroups：背景行被并进主行的 group（核心结构）', () => {
  const lines = E.normalizeLines([line(1000, 4000, { text: 'main' }), line(3000, 6000, { isBG: true, text: 'bg' })]);
  const { attachTo } = E.optimizeLines(lines);
  const groups = E.buildGroups(lines, attachTo);
  assert.equal(groups.length, 1, '应只有 1 个 group');
  assert.equal(groups[0].main.text, 'main');
  assert.ok(groups[0].bg, 'group 应携带背景行');
  assert.equal(groups[0].endMs, 6000, 'group 终点取两者较晚者');
});

test('buildGroups：未被关联的背景行不会被丢弃', () => {
  const lines = E.normalizeLines([line(0, 1000, { isBG: true, text: 'lonely-bg' }), line(2000, 3000, { text: 'main' })]);
  const { attachTo } = E.optimizeLines(lines);
  const texts = E.buildGroups(lines, attachTo).map((g) => g.main.text);
  assert.ok(texts.includes('lonely-bg'), `孤立背景行应作为主行保留，实际 ${texts.join(',')}`);
});

/* ── 真实样本回归（生产解析链：AMLL parseTTML + pure.js 适配层）────────── */

test('真实样本：对唱 / 背景 / 重叠三类结构都存活到分组结果',
  { skip: !hasVendor ? '缺少 vendor 产物或 @xmldom/xmldom（见文件顶部说明）' : false }, async () => {
  const lines = E.normalizeLines(await parseSampleViaAmll('real-3402223603.ttml'));
  const stats = E.summarize(lines);
  assert.ok(stats.total > 50, `应有大量行，实际 ${stats.total}`);
  assert.ok(stats.bg > 0, '应含背景行');
  assert.ok(stats.duet > 0, '应含对唱行');
  assert.ok(stats.overlapGroups > 0, '应含重叠簇');
  assert.ok(stats.peakConcurrent >= 3, `峰值并发应 ≥3，实际 ${stats.peakConcurrent}`);

  const cloned = lines.map((l) => ({ ...l, words: (l.words || []).map((w) => ({ ...w })) }));
  const { attachTo } = E.optimizeLines(cloned);
  const groups = E.buildGroups(cloned, attachTo);
  assert.ok(groups.length < lines.length, `组数 ${groups.length} 应少于行数 ${lines.length}（背景行被吸收）`);
  assert.ok(groups.filter((g) => g.bg).length > 0, '应存在携带背景行的组');
  for (const g of groups) assert.ok(g.endMs > g.startMs, `组 ${g.main.index} 时间倒挂`);
});
```

> 该通路已实测：`real-3402223603.ttml` → 77 行 / 背景 19 / 对唱 7 /
> 重叠簇 11 / 峰值并发 5；`optimizeLines`+`buildGroups` → 60 组 / 17 组带背景行，
> 上述全部断言通过。

- [ ] **Step 2: 运行测试，确认失败**

Run: `cd Harmonia && node --test --experimental-test-isolation=none tests/js/lyric-engine.test.js`
Expected: FAIL —— `Cannot find module '.../js/lib/lyric-engine.js'`

- [ ] **Step 3: 创建引擎单文件（纯函数部分）**

新建 `Harmonia/js/lib/lyric-engine.js`。包装与 `js/lib/pure.js` 完全一致（UMD：Node 下 `module.exports`，浏览器挂 `root.HarmoniaLyricEngine`；**不支持 ESM import**）。

文件头写清来源与许可：

```js
/* Harmonia Legacy 歌词引擎
 *
 * 来源：**改编自** Harmonia/demos/ttml-lyric-modes/js/{model.js, engine/*.js}。
 * 那套引擎是自研实现，只在技术方向上借鉴 applemusic-like-lyrics（AGPL-3.0-only），
 * 未复制其任何源码；本文件同样不含其代码。
 *
 * 与 demo 的关系是「分叉」而非「重复」，理由与差异如下（评审时请先读这段）：
 *   1) demo 不是发行产物的一部分（不进客户端构建），运行时不能依赖 demos/ 目录存在，
 *      因此必须把代码搬进 js/lib/；demo 保持只读，作为对照与测试素材。
 *   2) 搬迁时叠加了五项项目专属改动（见下），所以二者**不是**逐字相同的副本，
 *      不能用「保持同步」的方式维护 —— 它们是各自演进的。
 *   3) 为防止两边共享契约漂移，tests/js/lyric-engine.test.js 引用 demo 的样本作为
 *      素材；optimize/model 的逐点对照断言将在 Task 2 加入（当前测试文件里还没有）。
 *
 * 与 demo 的五处差异（a–d 为新增能力，其余函数体逐字相同；e 修改了函数体）：
 *   a. LineGroup 构造时额外写 dataset.time（主行起点秒），供主项目点击跳转；
 *   b. LyricLayoutEngine 新增 relayout()：字号/尺寸变化后重测行高并强制重排；
 *   c. LyricLayoutEngine.update() 增加「宿主无尺寸则跳过」守卫（移动端面板隐藏时
 *      clientHeight 为 0，测量全为 0 会让所有组叠在一处），并新增 ensureSized()；
 *   d. 增加 mountLyrics() 装配层与 PRESETS（三种动画模式的参数预设）；
 *   e. findActiveLines 的向后回扫改用「前缀最大行尾」剪枝。demo 用「已见最大行尾」
 *      判断早停，该值初值为 -Infinity 且只覆盖已访问行，等价于「前两行结束就停」，
 *      会漏掉更早开始的长行（真实样本 5055 个采样点中 2 个漏行、并会漏掉跨多行的
 *      背景长行）。行数与判据一致，成本为一次 O(n) 前缀扫描。
 *
 * 为什么单文件 + UMD：主项目是 classic script 且以 file:// 加载（Electron），
 *   ES module 在 file:// 下会被 CORS 拦截；沿用 pure.js 的包装是既有先例。
 *
 * 浏览器：<script src="js/lib/lyric-engine.js"></script> → window.HarmoniaLyricEngine
 * Node：require('.../js/lib/lyric-engine.js')（供 node --test 直接驱动）
 */
```

内部顺序与来源文件逐段对应（**函数体逐字复制，只做机械改动**：删掉 `import`/`export` 关键字、把 `export function X` 改成 `function X`、把 `export const X` 改成 `const X`）：

| 顺序 | 来源（demo 路径） | 机械改动 |
|---|---|---|
| 1 | `js/dom.js` 的 `counters` / `setStyle` / `setStyles` / `setVar` / `toggleClass` / `measure` / `measureHeight` / `createEl` / `clearChildren` | 删 `export`；`resetCounters()` 的顶层调用改为 `resetCounters();`（保留） |
| 2 | `js/model.js` 全部 | 删 `export` |
| 3 | `js/engine/spring.js` 全部 | 删 `export` |
| 4 | `js/engine/word-anim.js` 全部 | 删 `export` |
| 5 | `js/engine/line.js` 全部 | 删 `export`；**加一处**：`LineGroup` 构造函数里 `this.el.dataset.groupStart = ...` 之后追加 `this.el.dataset.time = String((group.main.startMs || 0) / 1000);`（保留主项目「点歌词跳转」所需的 `data-time`，单位秒） |
| 6 | `js/engine/layout.js` 全部 | 删 `export`；**加三处**，见下 |
| 7 | `js/engine/optimize.js` 全部 | 删 `export` |

第 6 步的三处新增（它们让引擎适配主项目的生命周期，逻辑与 demo 一致，只是把 demo 由外部驱动的事收进引擎）：

```js
/* ① 在 LyricLayoutEngine 里新增 relayout()：字号/尺寸变化后重测并强制重排。
      为什么必须重测：滚动数学依赖 offsetHeight 前缀和；字号一变，行高全变，
      不重测就会压叠或拉出巨缝（demo README「CSS 度量守卫」记录了同类事故）。 */
relayout() {
  this.measureSize();
  this.measure();
  const now = this._lastMs ?? 0;
  this.update(now, this._lastPlaying ?? false, true);
}

/* ② update() 首行加上「宿主无尺寸则跳过」守卫，返回 false 表示未布局：
      移动端面板隐藏时宿主 clientHeight 恒为 0，此时测量得到的高度全是 0，
      会把所有组叠在一处；等面板打开（宿主有尺寸）后由 relayout() 补上。 */
update(ms, isPlaying, force = false) {
  this._lastMs = ms;
  this._lastPlaying = isPlaying;
  if (!this.measured || !this.groups.length) return false;
  if (!this.size[1]) { this.measureSize(); if (!this.size[1]) return false; }
  /* …原实现… */
  return true;
}

/* ③ mount() 里的 resize 监听已有；补一个「宿主尺寸从 0 变为非 0 时自动 relayout」
      的一次性检查（setGroups 后调用），避免移动端首次打开面板时空白。 */
ensureSized() {
  if (this.size[1]) return true;
  this.measureSize();
  if (!this.size[1]) return false;
  this.relayout();
  return true;
}
```

文件末尾的公开 API（**注意：不提供任何 TTML 解析入口** —— 解析是调用方的职责，
主项目已用 AMLL 官方 `parseTTML` 解析好并把行喂进来；测试需要真实样本时走
Step 1 说明的 AMLL 通路）：

```js
  /* ── 公开 API ──────────────────────────────────────────────────────── */
  return {
    ROLE, FALLBACK_LINE_MS,
    roleOf, lineText, normalizeLines, findActiveLines, selectActiveSet, summarize,
    optimizeLines, buildGroups, THRESHOLDS, DEFAULT_OPTIONS,
    Spring, solveSpring, velocityOf, DEFAULT_SPRING,
    LineElement, LineGroup, LyricLayoutEngine, LAYOUT_DEFAULTS,
    WordAnimator, createRevealAnimation, createFloatAnimation, createEmphasizeAnimations,
    counters, setStyle, toggleClass,
    mountLyrics,               /* Task 2 提供；本 Task 先留最小实现返回 null */
  };
```

- [ ] **Step 4: 运行测试，确认通过**

Run: `cd Harmonia && node --test --experimental-test-isolation=none tests/js/lyric-engine.test.js`
Expected: PASS（全部用例，含真实样本用例；缺 vendor/xmldom 时该用例 skip 而非 fail）

- [ ] **Step 5: 提交**

```bash
cd E:/DeepseekHarness
git add Harmonia/js/lib/lyric-engine.js Harmonia/tests/js/lyric-engine.test.js
git commit -m "feat(lyrics): 新增 legacy 歌词引擎纯函数层（对唱/背景/重叠结构）"
```

> 注：本机的 DSH 文件策略已确认为 **danger-full-access**，`git add/commit` 实测可用
> （早期出现的 `.git/index.lock: Permission denied` 是更严格策略下的产物，现已不复现）。
> 若提交仍失败，记录 `git status --short` 后继续，不要为此修改 ACL。

---

## Task 2: 引擎 DOM 层与装配接口

**Files:**
- Modify: `Harmonia/js/lib/lyric-engine.js`（`mountLyrics` 实现）
- Test: `Harmonia/tests/js/lyric-engine.test.js`（追加静态契约用例）

**Interfaces:**
- Consumes: Task 1 的 `normalizeLines` / `optimizeLines` / `buildGroups` / `LyricLayoutEngine`
- Produces: `mountLyrics(host, lines, options) -> controller`
  - `controller.setLines(lines)` —— 重建全部行组（歌曲切换 / 重新渲染）
  - `controller.setPreset(preset)` —— `'visual' | 'performance' | 'preview'`
  - `controller.update(ms, isPlaying, deltaSec)` —— 每帧
  - `controller.seek(ms, isPlaying)` —— 跳转后强制跳位（不跑弹簧）
  - `controller.relayout()` —— 字号 / 尺寸变化后重测
  - `controller.destroy()`
  - `controller.stats() -> {groups, offscreen, visible, withBg, totalHeight}`
  - `controller.groups` —— 组数组（测试用）

> **逐字动画开关的既有语义（勿引入行为变更）**：`lyricsSettings.wordLyricsEnabled`
> 在本项目中**只做 UI 同步、不参与渲染**（`js/main.js` 全文仅 3 处引用：默认值 2456、
> 读回勾选 3614、保存勾选 3705）。因此引擎**不**接受 `dynamic` 外部覆盖参数，
> 逐字能力只跟随动画模式预设（性能优先 `dynamic:false`），与现状一致。

预设参数（三动画模式共用同一布局，只有动画参数不同）：

```js
const PRESETS = {
  visual:      { spring: { mass: 1, damping: 11, stiffness: 92 },  alignPosition: 0.35, baseDelay: 0.055, delayDecay: 1.05, overscanPx: 320, enableBlur: true,  blurScale: 1,   enableSpring: true, dynamic: true  },
  performance: { spring: { mass: 1, damping: 22, stiffness: 200 }, alignPosition: 0.35, baseDelay: 0,     delayDecay: 1,    overscanPx: 180, enableBlur: false, blurScale: 0,   enableSpring: true, dynamic: false },
  preview:     { spring: { mass: 1.2, damping: 12, stiffness: 90 }, alignPosition: 0.38, baseDelay: 0.06, delayDecay: 1.06, overscanPx: 400, enableBlur: true,  blurScale: 0.8, enableSpring: true, dynamic: true  },
};
```

- [ ] **Step 1: 追加失败测试（静态契约 + 装配形状）**

在 `Harmonia/tests/js/lyric-engine.test.js` 末尾追加：

```js
/* ── 装配接口与预设 ──────────────────────────────────────────────────── */

test('引擎是 classic script：无 import/export/顶层 await', () => {
  const src = fs.readFileSync(ENGINE_PATH, 'utf8');
  assert.doesNotMatch(src, /^\s*import\s/m, '出现 import：file:// 下会被 CORS 拦截');
  assert.doesNotMatch(src, /^\s*export\s/m, '出现 export：同上');
});

test('公开 API 齐备（mountLyrics 与预设）', () => {
  for (const k of ['mountLyrics', 'PRESETS', 'LyricLayoutEngine', 'buildGroups', 'optimizeLines']) {
    assert.ok(E[k] !== undefined, `缺少导出 ${k}`);
  }
  assert.deepEqual(Object.keys(E.PRESETS).sort(), ['performance', 'preview', 'visual']);
  assert.equal(E.PRESETS.performance.dynamic, false, '性能优先应关闭 WAAPI 逐字');
  assert.equal(E.PRESETS.performance.enableBlur, false, '性能优先应关闭 blur');
  assert.equal(E.PRESETS.visual.enableBlur, true);
  /* 预览模式的既有语汇含「轻景深」，因此保留 blur 但降强度 */
  assert.equal(E.PRESETS.preview.enableBlur, true);
  assert.ok(E.PRESETS.preview.blurScale > 0 && E.PRESETS.preview.blurScale < 1, '预览模式应为轻量模糊');
});

test('引擎字号声明必须乘 --lyrics-size-scale（CSS 守卫）', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', '..', 'css', 'lyric-engine.css'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  /* (?<![\w-]) 是必要的：否则会匹配到 --eng-font-size 这个**自定义属性**
     （移动全屏档位正是用它设基准值 32/28/20px），把合法写法误判成违规。 */
  const fontRules = [...css.matchAll(/(?<![\w-])font-size\s*:\s*([^;}]+)/g)].map((m) => m[1].trim());
  assert.ok(fontRules.length > 0, 'lyric-engine.css 未声明任何 font-size');
  /* 允许两种写法：
     ① 显式接入 scale：calc(... * var(--lyrics-size-scale,1))；
     ② em 相对值（如 0.62em、max(0.5em,10px)）——随父级字号自动缩放，与 ① 等效。
     除此之外的任何绝对 px 字号都是缺陷 1 的复发。 */
  const isRelativeEm = (v) => /em\b/.test(v);
  const offenders = fontRules.filter((v) => !/var\(--lyrics-size-scale/.test(v) && !isRelativeEm(v));
  assert.deepEqual(offenders, [], `以下字号既未接入 --lyrics-size-scale 也非 em 相对值：${offenders.join(' | ')}`);
});

test('CSS 守卫：参与测量的元素不得使用 size containment 或常开的 content-visibility', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', '..', 'css', 'lyric-engine.css'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of css.matchAll(/contain\s*:\s*([^;}]+)/g)) {
    const v = m[1].trim().toLowerCase();
    assert.ok(!/\bstrict\b/.test(v) && !/\bsize\b/.test(v),
      `size containment 会让 offsetHeight 忽略子元素尺寸，破坏滚动数学：contain: ${v}`);
  }
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*content-visibility\s*:\s*auto[^{}]*)\}/g)) {
    assert.match(m[1], /data-offscreen/, 'content-visibility:auto 必须限定在离屏元素上');
  }
});
```

> **分叉契约守卫（回应「大段重复代码」的评审意见）**：引擎与 demo 的
> `optimize.js` / `model.js` 是分叉关系，必须共享同一套分组语义。把这条
> 契约钉住 —— 用**同一个真实样本**分别跑 demo 的 `optimizeLines`+`buildGroups`
> 与引擎的对应导出，断言关键结构一致：

```js
test('分叉契约：引擎与 demo 的分组语义一致（同一真实样本）',
  { skip: !hasVendor ? '缺少 vendor 产物或 @xmldom/xmldom' : false }, async () => {
  const demoModel = await import(pathToFileURL(path.join(
    __dirname, '..', '..', 'demos', 'ttml-lyric-modes', 'js', 'model.js')).href);
  const demoOpt = await import(pathToFileURL(path.join(
    __dirname, '..', '..', 'demos', 'ttml-lyric-modes', 'js', 'engine', 'optimize.js')).href);
  const raw = await parseSampleViaAmll('real-3402223603.ttml');
  const clone = (src) => src.map((l) => ({ ...l, words: (l.words || []).map((w) => ({ ...w })) }));

  /* ⚠️ 必须各自先 normalize：optimizeLines 依赖 normalize 产物上的
     role / startMs / endMs / index。直接喂原始 AMLL 行会让 role 全为 undefined，
     背景行不再被识别 —— 实测得 77 组 / 0 组带背景行（正确值是 60 / 17），
     而断言仍然「通过」，是一条只会假绿的测试。 */
  const demoLines = demoModel.normalizeLines(clone(raw));
  const demoGroups = demoOpt.buildGroups(demoLines, demoOpt.optimizeLines(demoLines).attachTo);

  const engLines = E.normalizeLines(clone(raw));
  const engGroups = E.buildGroups(engLines, E.optimizeLines(engLines).attachTo);

  /* 先钉住「正确形状」，否则上面的假绿会伪装成一致性通过 */
  assert.equal(engGroups.length, 60, `真实样本应得 60 组，实际 ${engGroups.length}`);
  assert.equal(engGroups.filter((g) => g.bg).length, 17,
    `真实样本应有 17 组带背景行，实际 ${engGroups.filter((g) => g.bg).length}`);

  assert.equal(engGroups.length, demoGroups.length, '组数应与 demo 一致');
  assert.equal(engGroups.filter((g) => g.bg).length, demoGroups.filter((g) => g.bg).length,
    '带背景行的组数应与 demo 一致');
  assert.deepEqual(
    engGroups.map((g) => g.main.index),
    demoGroups.map((g) => g.main.index),
    '组内主行的下标序列应与 demo 一致',
  );
});
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `cd Harmonia && node --test --experimental-test-isolation=none tests/js/lyric-engine.test.js`
Expected: FAIL —— 至少 `公开 API 齐备（mountLyrics 与预设）` 失败（`mountLyrics`/`PRESETS` 未定义），CSS 守卫因文件不存在失败。

- [ ] **Step 3: 实现 `PRESETS` 与 `mountLyrics`**

在引擎内追加（并把它从「留空返回 null」改为真实实现）：

```js
  /* ── 渲染装配：主项目唯一入口 ───────────────────────────────────────── */

  function mountLyrics(host, lines, options = {}) {
    if (!host) return null;
    const preset = PRESETS[options.preset] ? options.preset : 'visual';
    const opts = { ...PRESETS[preset], ...(options.engineOptions || {}) };

    const engine = new LyricLayoutEngine(opts);
    host.classList.add('lyric-engine-host');
    engine.mount(host);

    const controller = {
      engine,
      preset,
      groups: [],
      setLines(nextLines) {
        /* 必须克隆：optimizeLines 会原地改行与词（提前起唱、折叠背景行、裁重叠），
           直接改调用方的数组会让「切回 AMLL 再切回来」读到已被清洗过的数据。 */
        const cloned = (nextLines || []).map((l) => ({
          ...l, words: (l.words || []).map((w) => ({ ...w })),
        }));
        const normalized = normalizeLines(cloned);
        const { attachTo } = optimizeLines(normalized);
        const groups = buildGroups(normalized, attachTo);
        engine.setGroups(groups);
        controller.groups = engine.groups;
        engine.ensureSized();
        return groups.length;
      },
      setPreset(next) {
        if (!PRESETS[next] || next === controller.preset) return false;
        controller.preset = next;
        Object.assign(engine.opts, PRESETS[next]);
        /* 用新参数重建：行内容与动画由 build() 决定，必须重建才生效。
           descriptors 从 LineGroup.group 取回（setGroups 会先 dispose 旧的）。 */
        const descriptors = engine.groups.map((g) => g.group);
        engine.setGroups(descriptors);
        controller.groups = engine.groups;
        engine.relayout();
        return true;
      },
      update(ms, isPlaying, deltaSec) {
        const laid = engine.update(ms, isPlaying, false);
        if (!laid) return false;
        engine.step(deltaSec || 1 / 60, ms, isPlaying);
        return true;
      },
      /* 跳转（seek / 切歌 / 循环回卷）：必须**强制跳位**，否则弹簧会从旧位置
         缓慢爬过去 —— 表现为「拖动进度条后歌词要滚好几秒才到位」。 */
      seek(ms, isPlaying) {
        engine.measureSize();
        engine.measure();
        const laid = engine.update(ms, isPlaying, true);
        if (laid) engine.step(0, ms, isPlaying);
        return laid;
      },
      relayout() { engine.relayout(); },
      destroy() {
        engine.destroy();
        host.classList.remove('lyric-engine-host');
        controller.groups = [];
      },
      stats() { return engine.stats(); },
    };
    if (lines && lines.length) controller.setLines(lines);
    return controller;
  }
```

同时在公开 API 里补 `PRESETS: PRESETS,`。

- [ ] **Step 4: 创建 `Harmonia/css/lyric-engine.css`**

以 `Harmonia/demos/ttml-lyric-modes/css/engine.css` 为蓝本，逐条搬过来并把选择器加上 `.lyric-engine-host` 前缀（避免与 demo 或既有样式撞名），字号接 scale：

```css
/* Legacy 歌词引擎样式 —— 改编自 demos/ttml-lyric-modes/css/engine.css
 *
 * 结构（由 js/lib/lyric-engine.js 的 line.js 生成）：
 *   .eng-group            滚动位移由此元素承担（一条 Y 弹簧）
 *     .eng-bg-wrap        背景行包裹（bgFirst 时插在主行之前）
 *       .eng-line.eng-bg
 *     .eng-line.eng-main  主行（内含 .eng-word）
 *
 * 字号纪律：所有 font-size 必须乘 --lyrics-size-scale（由 Aa 滑块写入根元素），
 *   背景行用 em 相对主行 —— 否则「歌词大小」对 legacy 无效（本次修复的缺陷 1）。
 * 度量纪律：不得使用 size containment / 常开的 content-visibility —— 滚动数学依赖
 *   offsetHeight 准确（demo README「CSS 度量守卫」记录了实测踩坑）。
 * 由 tests/js/lyric-engine.test.js 静态守卫上述两条。
 */

.lyric-engine-host { position: relative; width: 100%; height: 100%; overflow: hidden; }

.lyric-engine-host .eng-group {
  position: absolute; top: 0; left: 0; width: 100%; box-sizing: border-box;
  padding: 0.4em var(--eng-padding-x, 1em); border-radius: 0.25em;
  display: flex; flex-direction: column; align-items: flex-start; gap: 0.3em;
  will-change: transform;
  transition: opacity 0.4s ease, filter 0.4s ease, background-color 0.25s ease;
}
.lyric-engine-host .eng-group[data-offscreen='1'] { visibility: hidden; pointer-events: none; }
.lyric-engine-host .eng-group[data-offscreen='1'] .eng-line {
  content-visibility: auto; contain-intrinsic-size: auto 40px;
}

.lyric-engine-host .eng-line {
  position: relative; box-sizing: border-box; width: 100%; height: fit-content;
  padding: 0.2em; margin: -0.2em; transform-origin: left;
  contain: layout style paint; backface-visibility: hidden;
}

.lyric-engine-host .eng-main {
  font-size: calc(var(--eng-font-size, 40px) * var(--lyrics-size-scale, 1));
  line-height: 1.24; font-weight: 700; letter-spacing: 0.4px;
  color: rgba(255, 255, 255, 0.97); word-wrap: break-word; white-space: pre-wrap;
}
.lyric-engine-host .eng-sub { opacity: 0.3; font-size: max(0.5em, 10px); line-height: 1.5em; font-weight: 500; transition: opacity 0.2s 0.25s; }
.lyric-engine-host .eng-trans { opacity: 0.34; }

.lyric-engine-host .eng-word { display: inline-block; margin: -1em; padding: 1em; white-space: pre-wrap; vertical-align: bottom; contain: layout style; backface-visibility: hidden; }
.lyric-engine-host .eng-word.eng-emphasize { will-change: transform, text-shadow; }
.lyric-engine-host .eng-line:not(.is-active) .eng-word { filter: brightness(0.72); }
.lyric-engine-host .eng-line.is-active .eng-word { filter: none; }

/* 嵌套背景行：未演唱时折叠收在一旁，起唱展开（与主行共享组位置 → 天然同屏） */
.lyric-engine-host .eng-bg-wrap {
  position: absolute; top: 100%; left: var(--eng-padding-x, 1em); z-index: -1;
  width: calc(100% - var(--eng-padding-x, 1em) * 2);
  display: flex; flex-direction: column; opacity: 0;
  transform-origin: left top; transition: opacity 0.3s ease; pointer-events: none;
}
.lyric-engine-host .eng-bg-wrap-top { position: relative; top: auto; left: 0; width: 100%; margin-top: -999px; transform-origin: left bottom; }
.lyric-engine-host .eng-bg-wrap.is-shown { position: relative; top: auto; left: 0; width: 100%; opacity: 1; }
.lyric-engine-host .eng-line.eng-bg .eng-main { font-size: 0.62em; font-weight: 600; color: rgba(111, 195, 255, 0.92); opacity: 0.78; }
.lyric-engine-host .eng-line.eng-bg .eng-sub { font-size: max(0.4em, 10px); opacity: 0.5; }

/* 对唱：右对齐 + 声部色，主行让出右侧 15% —— 形成左右对话 */
.lyric-engine-host .eng-line.eng-duet { text-align: right; transform-origin: right; }
.lyric-engine-host .eng-line.eng-duet .eng-main { color: var(--eng-duet-color, #ff8fa6); }
.lyric-engine-host .eng-group-duet .eng-line:not(.eng-duet) { padding-right: 15%; }
.lyric-engine-host .eng-group-duet .eng-line.eng-duet { padding-left: 15%; }
.lyric-engine-host .eng-group-duet { align-items: flex-end; }
.lyric-engine-host .eng-group-duet .eng-bg-wrap { transform-origin: right top; }
.lyric-engine-host .eng-group-duet .eng-bg-wrap-top { transform-origin: right bottom; }

/* 三种动画模式的差异只落在动画，不落在结构 */
.lyric-engine-host.lyric-engine-performance .eng-group { transition: none; text-shadow: none; filter: none; mix-blend-mode: normal; }
.lyric-engine-host.lyric-engine-performance .eng-main { text-shadow: none; }
.lyric-engine-host.lyric-engine-preview .eng-main { font-weight: 800; letter-spacing: -0.6px; white-space: normal; overflow-wrap: anywhere; }
.lyric-engine-host.lyric-engine-preview .eng-group { transition: opacity 0.8s cubic-bezier(0.15, 0, 0.15, 1), filter 0.42s ease; }

/* 移动全屏四档：与 css/responsive.css 的 legacy 档位保持一致（32/28/24/20px 基准） */
@media (max-width: 768px) {
  body.mobile-lyrics-fullscreen .lyric-engine-host .eng-main { --eng-font-size: 32px; }
}
@media (max-width: 480px) {
  body.mobile-lyrics-fullscreen .lyric-engine-host .eng-main { --eng-font-size: 28px; }
}
@media (max-width: 360px) {
  body.mobile-lyrics-fullscreen .lyric-engine-host .eng-main { --eng-font-size: 20px; }
}
```

> 注意：`.eng-bg-wrap` 的两个状态（基态绝对定位、`.is-shown` 回到文档流）是引擎测量数学的前提，**不要合并或改写**。主项目现成的 `.lyricscontainer` 已提供上下渐隐遮罩，这里不再重复加 mask。

- [ ] **Step 5: 运行测试，确认通过**

Run: `cd Harmonia && node --test --experimental-test-isolation=none tests/js/lyric-engine.test.js`
Expected: PASS

- [ ] **Step 6: 提交**

```bash
git add Harmonia/js/lib/lyric-engine.js Harmonia/css/lyric-engine.css Harmonia/tests/js/lyric-engine.test.js
git commit -m "feat(lyrics): 引擎装配接口 mountLyrics/PRESETS + 字号接入 scale 的样式"
```

---

## Task 3: 问题 1 —— legacy 字号接入 `--lyrics-size-scale`

**Files:**
- Modify: `Harmonia/css/player.css`（`.lyrics>.item>p`、`.lyrics>.item .lyric-roman`）
- Modify: `Harmonia/css/responsive.css`（移动全屏四档）
- Modify: `Harmonia/js/main.js:6230,6237`（删内联字号）
- Test: `Harmonia/tests/js/lyric-engine.test.js`（追加静态守卫）

**Interfaces:**
- Consumes: 既有 `--lyrics-size-scale`（`js/main.js` 的 `setupLyricsSizeUI` 写入根元素）
- Produces: 无新接口（纯 CSS + 内联样式移除）

- [ ] **Step 1: 写失败测试（字号接入守卫）**

追加到 `Harmonia/tests/js/lyric-engine.test.js`：

```js
/* ── 问题 1：legacy 字号必须接入 --lyrics-size-scale ───────────────────── */

const CSS_DIR = path.join(__dirname, '..', '..', 'css');
const stripCss = (f) => fs.readFileSync(path.join(CSS_DIR, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** 取选择器对应规则里**声明了 font-size 的那一条**。
 *  为什么不能只取第一条：同一选择器会出现多次 —— 例如 .lyrics>.item .lyric-roman
 *  先出现在 text-shadow 规则里（`.lyrics>.item .lyric-translation,.lyrics>.item .lyric-roman{text-shadow:...}`），
 *  取第一条会拿到没有 font-size 的规则，守卫永远失败。 */
function fontSizeOf(css, selector) {
  const re = new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\{([^}]*)\\}', 'g');
  for (const m of css.matchAll(re)) {
    const v = /(?<![\w-])font-size\s*:\s*([^;}]+)/.exec(m[1]);
    if (v) return v[1].trim();
  }
  return null;
}

test('player.css：legacy 主界面字号接入 scale', () => {
  const css = stripCss('player.css');
  for (const sel of ['.lyrics>.item .lyric-roman', '.lyrics>.item>p']) {
    const v = fontSizeOf(css, sel);
    assert.ok(v, `${sel} 没有声明 font-size 的规则`);
    assert.match(v, /var\(--lyrics-size-scale/,
      `${sel} 的字号未乘 --lyrics-size-scale，滑块对它无效（实际：${v}）`);
  }
});

test('player.css：legacy 翻译行有字号规则且接入 scale', () => {
  const css = stripCss('player.css');
  const v = fontSizeOf(css, '.lyrics>.item .lyric-translation');
  assert.ok(v, '缺少 .lyrics>.item .lyric-translation 的字号规则（原本靠 JS 内联样式，已移除）');
  assert.match(v, /var\(--lyrics-size-scale/, `翻译行字号未接入 scale（实际：${v}）`);
});

test('responsive.css：移动全屏四档字号全部接入 scale', () => {
  const css = stripCss('responsive.css');
  const decls = [...css.matchAll(/body\.mobile-lyrics-fullscreen \.lyrics>\.item(?:>p| \.lyric-translation)\s*\{([^}]*)\}/g)];
  /* 实测当前共 9 条（全局 3 条 + 768/480(×2)/360 各档），要求至少 8 条以防档位被删。 */
  assert.ok(decls.length >= 8, `移动全屏字号档位应有至少 8 条（4 档 × 正文/翻译），实际 ${decls.length}`);
  const offenders = [];
  for (const m of decls) {
    const v = /(?<![\w-])font-size\s*:\s*([^;}]+)/.exec(m[1]);
    if (!v) continue;
    if (!/var\(--lyrics-size-scale/.test(v[1])) offenders.push(v[1].trim());
  }
  assert.deepEqual(offenders, [], `以下移动端字号未接入 scale：${offenders.join(' | ')}`);
});

test('responsive.css：移动全屏逐字 span（回退通路）字号也接入 scale', () => {
  const css = stripCss('responsive.css');
  const m = /body\.mobile-lyrics-fullscreen \.word-lyric\s*\{([^}]*)\}/.exec(css);
  assert.ok(m, '缺少 body.mobile-lyrics-fullscreen .word-lyric 规则');
  const v = /(?<![\w-])font-size\s*:\s*([^;}]+)/.exec(m[1]);
  assert.ok(v, '.word-lyric 未声明 font-size');
  assert.match(v[1], /var\(--lyrics-size-scale/, `逐字 span 字号未接入 scale（实际：${v[1].trim()}）`);
});

test('main.js：renderLegacyLyricLines 不再写死内联字号', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'main.js'), 'utf8');
  const start = src.indexOf('function renderLegacyLyricLines');
  assert.ok(start > 0, '未找到 renderLegacyLyricLines');
  const body = src.slice(start, start + 12000);
  assert.doesNotMatch(body, /font-size:\s*26px/, '音译行仍有内联 26px（滑块对它无效）');
  assert.doesNotMatch(body, /font-size:\s*28px/, '翻译行仍有内联 28px（滑块对它无效）');
});
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `cd Harmonia && node --test --experimental-test-isolation=none tests/js/lyric-engine.test.js`
Expected: FAIL —— 4 条新用例全部失败（字号未接 scale、内联字号仍在）

- [ ] **Step 3: 改 `css/player.css`**

把这两条规则改成（其余不动）：

```css
.lyrics>.item .lyric-roman{font-size:calc(28px * var(--lyrics-size-scale,1));margin-top:8px;opacity:.72;font-weight:400;letter-spacing:.2px}
.lyrics>.item>p{font-size:calc(40px * var(--lyrics-size-scale,1));margin:0;font-weight:700;word-wrap:break-word;white-space:pre-wrap;letter-spacing:0.6px}
```

并**新增**翻译行规则（原先字号来自 JS 内联样式，现在收到 CSS 里）：

```css
.lyrics>.item .lyric-translation{font-size:calc(28px * var(--lyrics-size-scale,1));margin-top:8px;opacity:.7;font-weight:400}
```

> `player.css` 是压缩过的单行 CSS，用精确字符串替换，不要整体重排。

- [ ] **Step 4: 改 `css/responsive.css` 的四档**

四处 `body.mobile-lyrics-fullscreen .lyrics>.item>p{font-size:NNpx !important;line-height:...}` 与配套 `.lyric-translation{font-size:MMpx !important;...}`，把 `font-size` 值包成 `calc(NNpx * var(--lyrics-size-scale,1))`：

| 档位 | 正文 | 翻译 |
|---|---|---|
| `@media (max-width:768px)` | `calc(32px * var(--lyrics-size-scale,1))` | `calc(22px * var(--lyrics-size-scale,1))` |
| `@media (max-width:480px)` 第一组 | `calc(28px * var(--lyrics-size-scale,1))` | `calc(20px * var(--lyrics-size-scale,1))` |
| `@media (max-width:480px)` 第二组 | `calc(24px * var(--lyrics-size-scale,1))` | `calc(18px * var(--lyrics-size-scale,1))` |
| `@media (max-width:360px)` | `calc(20px * var(--lyrics-size-scale,1))` | `calc(16px * var(--lyrics-size-scale,1))` |

同时把全局的这两条也接上（它们管移动端 item 的字号基线）：

```css
body.mobile-lyrics-fullscreen .lyrics>.item{padding:15px;font-size:calc(24px * var(--lyrics-size-scale,1));line-height:36px;/* 其余保持不变 */}
body.mobile-lyrics-fullscreen .lyrics>.item .lyric-translation{font-size:calc(18px * var(--lyrics-size-scale,1));margin-top:5px;opacity:0.8}
body.mobile-lyrics-fullscreen .word-lyric{font-size:calc(28px * var(--lyrics-size-scale,1))}
```

> `!important` 与 `calc()` 可共存，无需去掉 `!important`。`.lyrics-toggle-btn` / `.lyrics-rerequest-btn` 的 font-size 是按钮图标，**不要改**。

- [ ] **Step 5: 改 `js/main.js` 的 `renderLegacyLyricLines`**

把两处内联字号删掉（保留其余内联声明，避免行为变化）：

```js
    roman.style.cssText = 'margin-top:8px;opacity:.72;font-weight:400;letter-spacing:.2px;';
```
```js
    trans.style.cssText = 'margin-top:8px;opacity:.7;font-weight:400;';
```

- [ ] **Step 6: 运行测试，确认通过**

Run: `cd Harmonia && node --test --experimental-test-isolation=none tests/js/lyric-engine.test.js`
Expected: PASS（4 条新用例转绿）

- [ ] **Step 7: 跑既有测试，确认无回归**

Run: `cd Harmonia && npm run test:js`
Expected: PASS（既有 `player-card-centering` / `track-crossfade` 等静态契约用例不受影响）

- [ ] **Step 8: 提交**

```bash
git add Harmonia/css/player.css Harmonia/css/responsive.css Harmonia/js/main.js Harmonia/tests/js/lyric-engine.test.js
git commit -m "fix(lyrics): 歌词大小滑块对 legacy 歌词生效（主界面 + 移动全屏）"
```

---

## Task 4: 问题 2 —— legacy 渲染改走引擎（接线）

**Files:**
- Modify: `Harmonia/js/main.js`（`renderLegacyLyricLines`、`renderAMLLLines` 的 legacy 分支、`resetLegacyLyricsRuntime`、新增 `lyricEngineController` 与帧循环）
- Modify: `Harmonia/main.html`（引入 css + js）
- Test: `Harmonia/tests/js/lyric-engine.test.js`（追加接线契约）

**Interfaces:**
- Consumes: `window.HarmoniaLyricEngine.mountLyrics(host, lines, {preset, dynamic})`（Task 2）
- Produces（供 Task 5/6 使用）：
  - `let lyricEngineController = null;`
  - `function isLyricEngineActive() -> boolean`
  - `function startLyricEngineLoop() / stopLyricEngineLoop()`
  - `function applyLyricEnginePreset(mode)`
  - `renderLegacyLyricLines(lines, emptyText)` 内部优先走引擎

- [ ] **Step 1: 写失败测试（接线契约）**

追加：

```js
/* ── 问题 2：legacy 渲染接线 ──────────────────────────────────────────── */

const MAIN_JS = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'main.js'), 'utf8');
const MAIN_HTML = fs.readFileSync(path.join(__dirname, '..', '..', 'main.html'), 'utf8');

test('main.html：引入引擎脚本与样式，且脚本在 main.js 之前', () => {
  assert.match(MAIN_HTML, /href="css\/lyric-engine\.css/, '未引入 lyric-engine.css');
  assert.match(MAIN_HTML, /src="js\/lib\/lyric-engine\.js/, '未引入 js/lib/lyric-engine.js');
  assert.ok(MAIN_HTML.indexOf('js/lib/lyric-engine.js') < MAIN_HTML.indexOf('js/main.js'),
    '引擎脚本必须在 main.js 之前加载');
});

test('main.js：renderLegacyLyricLines 的行映射保留 isBG/isDuet/agent', () => {
  const start = MAIN_JS.indexOf('function renderLegacyLyricLines');
  const body = MAIN_JS.slice(start, start + 16000);
  for (const field of ['isBG', 'isDuet', 'isPriorityBg', 'agent']) {
    assert.ok(body.includes(field + ':'), `行映射未保留 ${field}（缺陷 2 的直接根因）`);
  }
});

test('main.js：legacy 渲染走引擎，且保留旧实现作为回退', () => {
  const start = MAIN_JS.indexOf('function renderLegacyLyricLines');
  const body = MAIN_JS.slice(start, start + 16000);
  assert.ok(body.includes('HarmoniaLyricEngine'), 'legacy 渲染未接入引擎');
  assert.ok(/try\s*\{[\s\S]*HarmoniaLyricEngine[\s\S]*\}\s*catch/.test(body),
    '引擎装配必须包在 try/catch 内，失败时回退旧渲染');
  assert.ok(body.includes('renderLegacyLyricLinesFallback'), '缺少旧渲染回退函数');
});

test('main.js：引擎激活时旧布局通路被短路', () => {
  for (const fn of ['updateAMLyricsHighlight', 'UpdateLyricsLayout']) {
    const start = MAIN_JS.indexOf('function ' + fn);
    const body = MAIN_JS.slice(start, start + 600);
    assert.ok(body.includes('isLyricEngineActive'),
      `${fn} 未在引擎激活时短路 —— 两套布局会互相覆盖位置`);
  }
});
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `cd Harmonia && node --test --experimental-test-isolation=none tests/js/lyric-engine.test.js`
Expected: FAIL —— 4 条全部失败

- [ ] **Step 3: `main.html` 引入资源**

在 `<link rel="stylesheet" href="css/lyrics.css?v=2"/>` 之后插入：

```html
<link rel="stylesheet" href="css/lyric-engine.css?v=1"/>
```

在 `<script src="js/lib/pure.js?v=3"></script>` 之后插入：

```html
<script src="js/lib/lyric-engine.js?v=1"></script>
```

- [ ] **Step 4: 把当前 `renderLegacyLyricLines` 整体改名为 `renderLegacyLyricLinesFallback`**

保留其全部实现（含 Task 3 已删内联字号后的版本），并补上行映射的字段透传（**这一步本身就是缺陷 2 的根因修复之一，回退路径也受益**）：

```js
function renderLegacyLyricLinesFallback(lines, emptyText = '暂无歌词') {
  deactivateAMLLRenderer({ clearLines: true });
  amLyrics.classList.add('amll-player-host');
  const legacyLines = (lines || []).map(line => ({
    time: (line.startTime || 0) / 1000,
    end: (line.endTime || (line.startTime || 0) + 5000) / 1000,
    text: lineTextFromAMLL(line),
    translation: line.translatedLyric || '',
    romanLyric: line.romanLyric || '',
    /* 结构字段必须透传：对唱 / 背景行 / 优先级背景行的区分全靠它们。
       旧实现只搬文本，导致 legacy 通路把三类行渲染成一模一样的普通行。 */
    isBG: !!line.isBG,
    isDuet: !!line.isDuet,
    isPriorityBg: !!line.isPriorityBg,
    agent: line.agent || '',
    words: (line.words || []).map(word => ({
      start: (word.startTime || line.startTime || 0) / 1000,
      end: (word.endTime || line.endTime || 0) / 1000,
      text: word.word || ''
    })),
    _fromTtml: line._fromTtml
  }));
  /* …以下与改动前逐字一致（构建 DOM、metrics、高亮、逐字循环）… */
}
```

- [ ] **Step 5: 新增引擎接线 + 新的 `renderLegacyLyricLines`**

在 `renderLegacyLyricLinesFallback` 之前插入：

```js
/* ── Legacy 歌词引擎（对唱 / 背景行 / 重叠时间轴的唯一正确渲染路径）────────
   为什么要有它：旧的 legacy 通路用「单列前缀高度 + 单活跃行」模型，
   同一时刻只有一行能被高亮，背景行与对唱行都被降级成普通行 —— TTML 的
   三类结构信息在渲染层被抹平。引擎（js/lib/lyric-engine.js）用「行组 +
   嵌套背景行 + 每行独立弹簧」表达它们，且逐行按像素 overscan 剔除。
   引擎不可用时整体回退到旧实现（renderLegacyLyricLinesFallback），不白屏。 */
let lyricEngineController = null;
let lyricEngineRAF = 0;
let lyricEngineLastFrame = -1;
function isLyricEngineActive() {
  return !!lyricEngineController;
}
function stopLyricEngineLoop() {
  if (lyricEngineRAF) { cancelAnimationFrame(lyricEngineRAF); lyricEngineRAF = 0; }
  lyricEngineLastFrame = -1;
}
function startLyricEngineLoop() {
  if (lyricEngineRAF) return;
  const tick = (frameTime) => {
    if (!lyricEngineController) { lyricEngineRAF = 0; return; }
    const delta = lyricEngineLastFrame === -1 ? 0 : Math.min(0.1, (frameTime - lyricEngineLastFrame) / 1000);
    lyricEngineLastFrame = frameTime;
    const currentTime = audioPlayer.currentTime || 0;
    const ms = Math.round(currentTime * 1000);
    const playing = !audioPlayer.paused && !audioPlayer.ended;
    try {
      lyricEngineController.update(ms, playing, delta);
    } catch (error) {
      console.warn('[LyricsEngine] 帧更新失败，停止引擎:', error);
      destroyLyricEngine();
      lyricEngineRAF = 0;
      return;
    }
    /* 标题歌词跟随：旧通路由 updateAMLyricsHighlight 负责，而它已被短路，
       因此改由本循环承担，否则 legacy 模式下窗口标题不再逐句更新（回归）。 */
    if (playing) {
      const activeIndex = findActiveLyricIndex(currentTime);
      const lyricText = composeTitleLyricText(currentTime, activeIndex);
      if (activeIndex !== lastTitleLyricIndex || lyricText !== lastTitleLyricText) {
        lastTitleLyricIndex = activeIndex;
        lastTitleLyricText = lyricText;
        if (lyricText && lyricText.trim() !== '') document.title = lyricText;
        else updatePageTitle();
      }
    }
    lyricEngineRAF = requestAnimationFrame(tick);
  };
  lyricEngineRAF = requestAnimationFrame(tick);
}
function destroyLyricEngine() {
  stopLyricEngineLoop();
  if (lyricEngineController) {
    try { lyricEngineController.destroy(); } catch (_) { /* 已销毁 */ }
    lyricEngineController = null;
  }
}
/* 引擎装配：失败返回 false，由调用方回退旧渲染 */
function setupLyricEngine(lines) {
  const engineApi = window.HarmoniaLyricEngine;
  if (!engineApi || typeof engineApi.mountLyrics !== 'function' || !amLyrics) return false;
  destroyLyricEngine();
  try {
    /* 保留 amll-player-host：它承载 legacy 的字体与基础布局契约
       （css/lyrics.css 的 body.lyrics-renderer-legacy .amll-player-host{font-family:...}），
       去掉会让引擎通路换字体（视觉回归）。 */
    amLyrics.classList.remove('lyric-engine-host');
    amLyrics.innerHTML = '';
    lyricEngineController = engineApi.mountLyrics(amLyrics, lines, {
      preset: lyricsAnimationMode,
    });
    applyLyricEnginePresetClass();
    return !!lyricEngineController;
  } catch (error) {
    console.warn('[LyricsEngine] 装配失败，回退旧渲染:', error);
    lyricEngineController = null;
    amLyrics.classList.add('amll-player-host');
    return false;
  }
}
function applyLyricEnginePresetClass() {
  if (!amLyrics) return;
  amLyrics.classList.toggle('lyric-engine-performance', lyricsAnimationMode === 'performance');
  amLyrics.classList.toggle('lyric-engine-preview', lyricsAnimationMode === 'preview');
}
function applyLyricEnginePreset(mode) {
  applyLyricEnginePresetClass();
  if (lyricEngineController) lyricEngineController.setPreset(mode === 'performance' ? 'performance' : (mode === 'preview' ? 'preview' : 'visual'));
}
/* 已经渲染过的歌词重新布局（字号 / 面板尺寸变化后必须重测行高）*/
function relayoutLyricEngine() {
  if (!lyricEngineController) return;
  try { lyricEngineController.relayout(); } catch (error) { console.warn('[LyricsEngine] relayout 失败:', error); }
}
```

再把 `renderLegacyLyricLines` 换成新实现（旧实现即 Step 4 的 `renderLegacyLyricLinesFallback`）：

```js
function renderLegacyLyricLines(lines, emptyText = '暂无歌词') {
  deactivateAMLLRenderer({ clearLines: true });
  setAMLLStatus('', 'hidden');
  const list = lines || [];
  if (!list.length) { renderLegacyNoLyrics(emptyText); return; }
  if (setupLyricEngine(list)) {
    /* amLyricsData 保持「AMLL 行」形态（毫秒 + isBG/isDuet），供标题歌词、
       桌面歌词推送、PiP 与无歌词判定复用；但**不挂 ele**——DOM 由引擎持有，
       旧的 wordSpans 逐字通路对它无效（引擎用 WAAPI）。 */
    amLyricsData = list.map(line => ({
      ...line,
      time: (line.startTime || 0) / 1000,
      ele: undefined,
      wordSpans: undefined,
    }));
    lastLyric = -1;
    const ms = Math.round((audioPlayer.currentTime || 0) * 1000);
    lyricEngineController.update(ms, !audioPlayer.paused && !audioPlayer.ended, 0);
    if (!audioPlayer.paused && !audioPlayer.ended) startLyricEngineLoop();
    updatePageTitle();
    return;
  }
  renderLegacyLyricLinesFallback(list, emptyText);
}
```

- [ ] **Step 6: 点击歌词跳转必须继续可用（引擎 DOM 与旧 DOM 结构不同）**

现有 `amLyrics` 的 click 委托按 `.item` + `dataset.time` 找目标（`js/main.js:8384`）。引擎的行组是 `.eng-group`，不是 `.item`——**必须扩展选择器，否则点击跳转静默失效**。

把该监听改为（只用最小改动，不重写：

```js
amLyrics.addEventListener('click', e => {
if (isMobile()) { e.preventDefault(); e.stopPropagation(); return; }
/* 两条渲染通路的目标元素不同：引擎是 .eng-group（含嵌套背景行），旧通路是 .item。
   引擎已把主行起点写进 dataset.time（秒），语义与旧通路一致。 */
const target = e.target.closest('.item, .eng-group');
if (!target) return;
const t = parseFloat(target.dataset.time);
if (isNaN(t) || t < 0) return;
/* …其余不变… */
```

> `dataset.time` 由引擎在 `LineGroup` 构造时写入（Task 1 Step 3 第 5 项），单位秒、取所属组主行起点——与旧通路 `.item` 的 `dataset.time` 语义一致。

- [ ] **Step 7: 在旧的布局通路上加短路（避免两套布局互相覆盖）**

`updateAMLyricsHighlight` 首行插入：

```js
function updateAMLyricsHighlight(currentTime) {
/* 引擎接管布局与高亮。注意：它同时是旧通路里「标题歌词跟随」的调用点，
   短路后该职责已移交 startLyricEngineLoop（见 Step 5），因此这里不会丢失标题更新。 */
if (isLyricEngineActive()) return;
if (!amLyricsData.length) return;
```

`UpdateLyricsLayout` 首行插入：

```js
function UpdateLyricsLayout(mainIndex, highlightIndices, data, init = 1) {
if (isLyricEngineActive()) return;
if (!Array.isArray(data) || data.length === 0) return;
```

`resetLegacyLyricsRuntime` 里补上引擎清理（保持既有清理语义）：

```js
function resetLegacyLyricsRuntime() {
destroyLyricEngine();
amLyricsData = [];
/* …其余不变… */
```

- [ ] **Step 8: seek / 换歌时强制跳位**

`audioPlayer` 的 `seeked` 监听里（`js/main.js:8679` 起）目前先算 `targetIdx` 再 `resetAllWordsProgress` + `UpdateLyricsLayout`。在它**最前面**插入引擎分支（引擎接管后旧分支自然被 Step 7 的短路跳过，但强制跳位必须显式做）：

```js
audioPlayer.addEventListener('seeked', () => {
const currentTime = audioPlayer.currentTime || 0;
if (isLyricEngineActive()) {
  /* 跳转必须强制跳位（不跑弹簧），否则歌词会从旧位置缓慢爬过来 */
  lyricEngineController.seek(Math.round(currentTime * 1000), !audioPlayer.paused && !audioPlayer.ended);
  lastWordLyricTime = -1;
  lastWordLyricLineIndex = -1;
  if (syncDesktopLyricsPip._demoted) syncDesktopLyricsPip._demoted.clear();
  if (syncDesktopLyricsPip._lastFg) syncDesktopLyricsPip._lastFg = null;
  if (syncDesktopLyricsPip._lyricsRef) { syncDesktopLyricsPip._lyricsRef = null; }
  try { if (typeof syncDesktopLyricsPip === 'function') syncDesktopLyricsPip(); } catch (_) {}
  return;
}
lastWordLyricTime = -1;
/* …原有逻辑不变… */
```

- [ ] **Step 9: 运行测试，确认通过**

Run: `cd Harmonia && node --test --experimental-test-isolation=none tests/js/lyric-engine.test.js`
Expected: PASS

- [ ] **Step 10: 真实浏览器验证（结构真的画出来了）**

启动本地静态服务并在 headless Chrome 里断言 DOM（沿用本仓库既有 CDP 手法，如 `tests/consent-e2e.cjs`）：`node` 起一个静态服务器指向 `Harmonia/`，用 CDP 打开 `main.html`，然后：

```js
/* 在页面里注入：切到 legacy + visual，喂入真实样本解析出的行，断言引擎结构 */
const lines = [...];                       // 由页面内 parseTTMLContentToAMLLLines(sample) 取得
localStorage.setItem('lyricsRendererMode', 'legacy');
document.body.classList.add('lyrics-renderer-legacy');
await renderAMLLLines(lines, { source: 'amll-ttml-db' });
const host = document.getElementById('amLyrics');
return {
  groups: host.querySelectorAll('.eng-group').length,
  withBg: host.querySelectorAll('.eng-bg-wrap').length,
  duet: host.querySelectorAll('.eng-line.eng-duet').length,
  bgLines: host.querySelectorAll('.eng-line.eng-bg').length,
  items: host.querySelectorAll('.item').length,   // 必须为 0：旧通路已让位
};
```

Expected：`groups > 0`、`withBg > 0`、`duet > 0`、`bgLines > 0`、`items === 0`。
若样本无 TTML 数据，改用 `Harmonia/demos/ttml-lyric-modes/samples/real-3402223603.ttml` 的文本直接调 `parseTTMLContentToAMLLLines`。

- [ ] **Step 11: 提交**

```bash
git add Harmonia/js/main.js Harmonia/main.html Harmonia/tests/js/lyric-engine.test.js
git commit -m "feat(lyrics): legacy 通路改走歌词引擎，正确渲染对唱/背景行/重叠时间轴"
```

---

## Task 5: 字号与尺寸变化后的重测（问题 1 的布局闭环）

字号一变，行高全变；引擎的滚动数学依赖 `offsetHeight` 前缀和。不重测就会出现「字号变大后行压叠」。旧通路的 `rebuildLyricsMetrics` 同理。

**Files:**
- Modify: `Harmonia/js/main.js`（`setupLyricsSizeUI` 的 `applySizeScale`、`applyTranslationRomanState`、`toggleMobileLyricsFullscreen`、resize 监听）
- Test: `Harmonia/tests/js/lyric-engine.test.js`

**Interfaces:**
- Consumes: `relayoutLyricEngine()`（Task 4）
- Produces: `function scheduleLyricsRelayout()`（防抖 80ms，两条渲染通路共用）

- [ ] **Step 1: 写失败测试**

```js
test('main.js：字号变化后触发重测（两条通路都要）', () => {
  const start = MAIN_JS.indexOf('function setupLyricsSizeUI');
  assert.ok(start > 0, '未找到 setupLyricsSizeUI');
  const body = MAIN_JS.slice(start, start + 3000);
  assert.ok(body.includes('scheduleLyricsRelayout'),
    'applySizeScale 未触发重测 —— 字号变化后行高失准，legacy 位置会错');
});

test('main.js：scheduleLyricsRelayout 同时覆盖引擎与旧通路', () => {
  const start = MAIN_JS.indexOf('function scheduleLyricsRelayout');
  assert.ok(start > 0, '缺少 scheduleLyricsRelayout');
  const body = MAIN_JS.slice(start, start + 900);
  assert.ok(body.includes('relayoutLyricEngine'), '未覆盖引擎通路');
  assert.ok(body.includes('rebuildLyricsMetrics'), '未覆盖旧通路（回退时仍需正确）');
});
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `cd Harmonia && node --test --experimental-test-isolation=none tests/js/lyric-engine.test.js`
Expected: FAIL —— `scheduleLyricsRelayout` 不存在

- [ ] **Step 3: 实现 `scheduleLyricsRelayout` 并接线**

放在 `relayoutLyricEngine` 之后：

```js
/* 字号 / 尺寸变化后的统一重测入口。
   两条通路都要覆盖：引擎重测自己的组高前缀和；旧通路重算 lyricsHeightsPrefix。
   防抖 80ms：滑块拖动时 input 高频触发，逐次重测会强制同步布局（掉帧）。 */
let _lyricsRelayoutTimer = 0;
function scheduleLyricsRelayout() {
  clearTimeout(_lyricsRelayoutTimer);
  _lyricsRelayoutTimer = setTimeout(() => {
    _lyricsRelayoutTimer = 0;
    if (isLyricEngineActive()) { relayoutLyricEngine(); return; }
    if (amLyricsData.length) {
      LYRICS_OFFSET = calculateLyricsOffset();
      rebuildLyricsMetrics(amLyricsData);
      const idx = lastLyric >= 0 ? lastLyric : 0;
      UpdateLyricsLayout(idx, [idx], amLyricsData, 0);
    }
  }, 80);
}
```

在 `applySizeScale` 内、写完 `--lyrics-size-scale` 之后调用：

```js
  function applySizeScale(pct, persist) {
    const p = clampPercent(pct);
    rootEl.style.setProperty('--lyrics-size-scale', String(p / 100));
    if (slider) slider.value = String(p);
    if (valueEl) valueEl.textContent = p + '%';
    if (persist) { try { localStorage.setItem(LYRICS_SIZE_KEY, String(p)); } catch (_) {} }
    /* 字号变了 → 行高变了 → 必须重测，否则引擎的前缀和与旧通路的 metrics 都会失准 */
    scheduleLyricsRelayout();
    return p;
  }
```

`toggleMobileLyricsFullscreen` 的 `syncLyricsAfterPaint` 中，AMLL 分支之前插入引擎分支：

```js
  const syncLyricsAfterPaint = () => {
    LYRICS_OFFSET = calculateLyricsOffset();
    if (isLyricEngineActive()) { relayoutLyricEngine(); return; }
    if (isAMLLRendererMode() && amllPlayer && amllActive) { resizeAMLLPlayer(); return; }
    /* …其余不变… */
```

- [ ] **Step 4: 运行测试，确认通过**

Run: `cd Harmonia && node --test --experimental-test-isolation=none tests/js/lyric-engine.test.js`
Expected: PASS

- [ ] **Step 5: 回归**

Run: `cd Harmonia && npm run test:js`
Expected: PASS

- [ ] **Step 6: 提交**

```bash
git add Harmonia/js/main.js Harmonia/tests/js/lyric-engine.test.js
git commit -m "fix(lyrics): 字号变化后统一重测布局（引擎前缀和 + 旧通路 metrics）"
```

---

## Task 6: 三种动画模式共用新布局 + 设置切换即时生效

**Files:**
- Modify: `Harmonia/js/main.js`（`applyLyricsAnimationMode`）
- Test: `Harmonia/tests/js/lyric-engine.test.js`

**Interfaces:**
- Consumes: `applyLyricEnginePreset(mode)`（Task 4）
- Produces: 无新接口

- [ ] **Step 1: 写失败测试**

```js
test('main.js：动画模式切换会下发到引擎，且不改结构', () => {
  const start = MAIN_JS.indexOf('function applyLyricsAnimationMode');
  const body = MAIN_JS.slice(start, start + 1400);
  assert.ok(body.includes('applyLyricEnginePreset'),
    'applyLyricsAnimationMode 未把模式下发到引擎 —— 三模式会看不到新结构（只调旧参数）');
});
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `cd Harmonia && node --test --experimental-test-isolation=none tests/js/lyric-engine.test.js`
Expected: FAIL

- [ ] **Step 3: 在 `applyLyricsAnimationMode` 里下发布局预设**

在 `applyLyricsItemTransitions();` 之前插入：

```js
  /* 三种模式共用同一套布局与数据流，差异只在引擎的动画参数
     （视觉=弹簧+景深；性能=无 blur + 无 WAAPI 逐字；预览=更慢的弹簧）。
     旧参数（getLyricsItemTransition 等）仍保留给回退通路。 */
  applyLyricEnginePreset(lyricsAnimationMode);
```

- [ ] **Step 4: 运行测试，确认通过**

Run: `cd Harmonia && node --test --experimental-test-isolation=none tests/js/lyric-engine.test.js`
Expected: PASS

- [ ] **Step 5: 三种模式各做一次浏览器实测（结构必须在，观感可不同）**

对 `visual` / `performance` / `preview` 各跑一遍 Task 4 Step 8 的 DOM 断言脚本；三者的 `groups` / `withBg` / `duet` / `bgLines` 计数**必须一致**（只有动画参数不同）：
Expected：三次计数相同，`items === 0`

- [ ] **Step 6: 提交**

```bash
git add Harmonia/js/main.js Harmonia/tests/js/lyric-engine.test.js
git commit -m "feat(lyrics): 三种动画模式共用引擎布局，模式切换即时下发预设"
```

---

## Task 7: 其余入口的引擎一致性（翻译开关 / 桌面歌词 / PiP / 无歌词）

这些入口在旧通路上依赖 `.item` / `wordSpans`，引擎接管后必须仍然正确。

**Files:**
- Modify: `Harmonia/js/main.js`（`applyTranslationRomanState`、`applyTranslationRomanState` 的引擎分支、`renderLegacyNoLyrics`）
- Test: `Harmonia/tests/js/lyric-engine.test.js`

**Interfaces:**
- Consumes: `lyricEngineController`、`isLyricEngineActive()`（Task 4）
- Produces: 无新接口

- [ ] **Step 1: 写失败测试**

```js
test('main.js：翻译/罗马音开关在引擎激活时重建行组', () => {
  const start = MAIN_JS.indexOf('function applyTranslationRomanState');
  const body = MAIN_JS.slice(start, start + 1800);
  assert.ok(body.includes('isLyricEngineActive'),
    '翻译开关未处理引擎通路 —— 开关切换后引擎仍显示旧内容');
  assert.ok(body.includes('.setLines('), '翻译开关未重建引擎行组');
});

test('main.js：无歌词占位走旧渲染（引擎不参与）', () => {
  const start = MAIN_JS.indexOf('function renderLegacyNoLyrics');
  const body = MAIN_JS.slice(start, start + 900);
  assert.ok(body.includes('destroyLyricEngine'),
    'renderLegacyNoLyrics 未销毁引擎 —— 占位与引擎 DOM 会叠在一起');
});

test('main.js：桌面歌词/PiP 的数据源仍是 amLyricsData（引擎不改其形状）', () => {
  const start = MAIN_JS.indexOf('function sendCurrentLyricsToDesktop');
  const body = MAIN_JS.slice(start, start + 1600);
  assert.ok(body.includes('currentLyricRenderLines'), '桌面歌词推送源被改动');
});
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `cd Harmonia && node --test --experimental-test-isolation=none tests/js/lyric-engine.test.js`
Expected: FAIL（前两条）

- [ ] **Step 3: 修 `applyTranslationRomanState`**

在函数开头（`if (isAMLLRendererMode() && amllPlayer && originalLyricLines.length) {` 之前）插入引擎分支：

```js
function applyTranslationRomanState() {
/* 引擎通路：翻译/罗马音内容来自行对象本身，必须重建行组才生效
   （引擎在 build() 时把 translatedLyric / romanLyric 写进 .eng-sub）。 */
if (isLyricEngineActive() && originalLyricLines.length) {
  const filtered = originalLyricLines.map(line => {
    const copy = { ...line, words: (line.words || []).map(w => ({ ...w })) };
    if (trState === 1 || trState === 3) copy.translatedLyric = '';
    if (trState === 2 || trState === 3) copy.romanLyric = '';
    return copy;
  });
  try {
    lyricEngineController.setLines(filtered);
    relayoutLyricEngine();
  } catch (error) {
    console.warn('[LyricsEngine] 翻译开关重建失败:', error);
  }
}
if (isAMLLRendererMode() && amllPlayer && originalLyricLines.length) {
  /* …原有 AMLL 分支不变… */
```

- [ ] **Step 4: 修 `renderLegacyNoLyrics`**

首行插入销毁引擎（避免占位 `.item` 与引擎组同时存在）：

```js
function renderLegacyNoLyrics(text = '暂无歌词') {
destroyLyricEngine();
deactivateAMLLRenderer({ clearLines: true });
amLyrics.classList.add('amll-player-host');
/* …其余不变… */
```

- [ ] **Step 5: 运行测试，确认通过**

Run: `cd Harmonia && node --test --experimental-test-isolation=none tests/js/lyric-engine.test.js`
Expected: PASS

- [ ] **Step 6: 端到端检查既有联动不回归**

在浏览器里依次验证并记录结果：
1. legacy + 引擎渲染中，切翻译开关三态（翻译+罗马音 / 仅罗马音 / 仅翻译 / 隐藏）内容随之变化；
2. 连接桌面歌词（或直接调 `sendCurrentLyricsToDesktop`）后，推送的 `lines[]` 仍含 `isBG` / `isDuet` / `agent`；
3. PiP 歌词胶囊仍随播放更新（`computePipLyricLine` 读 `amLyricsData`）；
4. 切到无歌词的歌曲：显示「暂无歌词」，且**没有**残留的 `.eng-group`。

- [ ] **Step 7: 提交**

```bash
git add Harmonia/js/main.js Harmonia/tests/js/lyric-engine.test.js
git commit -m "fix(lyrics): 翻译开关/无歌词占位在引擎通路下的正确性"
```

---

## Task 8: 双源同步（App 端 `网页源码/`）+ 文档

**Files:**
- Create: `HarmoniaApp/网页源码/js/lib/lyric-engine.js`（与网页端**字节一致**）
- Create: `HarmoniaApp/网页源码/css/lyric-engine.css`（与网页端**字节一致**）
- Modify: `HarmoniaApp/网页源码/js/main.js`、`main.html`、`css/player.css`、`css/responsive.css`
- Modify: `Harmonia/js/MODULES.md`、`Harmonia/README.md`、`Harmonia/demos/ttml-lyric-modes/README.md`
- Test: `Harmonia/tests/js/lyric-engine.test.js`（追加双源守卫）

**Interfaces:**
- Consumes: Task 1–7 的全部产物
- Produces: 无

- [ ] **Step 1: 写失败测试（双源一致守卫）**

```js
/* ── 双源同改守卫 ─────────────────────────────────────────────────────── */

const MIRROR = path.join(__dirname, '..', '..', '..', 'HarmoniaApp', '网页源码');
const hasMirror = fs.existsSync(MIRROR);

test('双源：lyric-engine.js / lyric-engine.css 字节一致',
  { skip: !hasMirror ? '缺少 App 端源' : false }, () => {
    for (const rel of [['js', 'lib', 'lyric-engine.js'], ['css', 'lyric-engine.css']]) {
      const a = fs.readFileSync(path.join(__dirname, '..', '..', ...rel), 'utf8');
      const b = fs.readFileSync(path.join(MIRROR, ...rel), 'utf8');
      assert.equal(a, b, `${rel.join('/')} 双源不一致，请 diff 后同步`);
    }
  });

test('双源：main.html 都引入了引擎资源',
  { skip: !hasMirror ? '缺少 App 端源' : false }, () => {
    for (const root of [path.join(__dirname, '..', '..'), MIRROR]) {
      const html = fs.readFileSync(path.join(root, 'main.html'), 'utf8');
      assert.match(html, /css\/lyric-engine\.css/, `${root} 未引入引擎样式`);
      assert.match(html, /js\/lib\/lyric-engine\.js/, `${root} 未引入引擎脚本`);
    }
  });

test('双源：main.js 都有引擎接线与 legacy 字段透传',
  { skip: !hasMirror ? '缺少 App 端源' : false }, () => {
    for (const root of [path.join(__dirname, '..', '..'), MIRROR]) {
      const src = fs.readFileSync(path.join(root, 'js', 'main.js'), 'utf8');
      for (const needle of ['HarmoniaLyricEngine', 'isLyricEngineActive', 'renderLegacyLyricLinesFallback',
                            'scheduleLyricsRelayout', 'applyLyricEnginePreset']) {
        assert.ok(src.includes(needle), `${root}/js/main.js 缺少 ${needle}`);
      }
    }
  });

test('双源：legacy 字号接入 scale',
  { skip: !hasMirror ? '缺少 App 端源' : false }, () => {
    for (const root of [path.join(__dirname, '..', '..'), MIRROR]) {
      const css = fs.readFileSync(path.join(root, 'css', 'player.css'), 'utf8');
      assert.match(css, /\.lyrics>\.item>p\{font-size:calc\(40px \* var\(--lyrics-size-scale/,
        `${root}/css/player.css 主行字号未接入 scale`);
    }
  });
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `cd Harmonia && node --test --experimental-test-isolation=none tests/js/lyric-engine.test.js`
Expected: FAIL —— 双源用例失败（App 端尚未同步）

- [ ] **Step 3: 同步引擎与样式（字节一致）**

```bash
cp Harmonia/js/lib/lyric-engine.js "HarmoniaApp/网页源码/js/lib/lyric-engine.js"
cp Harmonia/css/lyric-engine.css "HarmoniaApp/网页源码/css/lyric-engine.css"
```
（Windows 下用 `Copy-Item -LiteralPath`。二者必须字节一致，由 Step 1 的守卫保证。）

- [ ] **Step 4: 同步 `main.html` / CSS**

- `HarmoniaApp/网页源码/main.html`：在 `css/lyrics.css?v=2` 之后加 `<link rel="stylesheet" href="css/lyric-engine.css?v=1"/>`；在 `js/lib/pure.js?v=3` 之后加 `<script src="js/lib/lyric-engine.js?v=1"></script>`。
- `HarmoniaApp/网页源码/css/player.css`：与 Task 3 Step 3 同样的三处替换。
- `HarmoniaApp/网页源码/css/responsive.css`：与 Task 3 Step 4 同样的四档替换。

- [ ] **Step 5: 同步 `main.js`**

把 Task 3–7 对 `Harmonia/js/main.js` 的全部改动，**逐处**搬到 `HarmoniaApp/网页源码/js/main.js`。已知两侧差异（**不要抹平**）：

| 差异点 | 网页端 | App 端 |
|---|---|---|
| 标题歌词状态变量 | `lastTitleLyricIndex` | `titleLyricActiveIndex` |
| `renderAMLLLines` 的 AMLL 分支 | 无尺寸守卫 | 多一段 `if (player.size && player.size[1] > 0)` 守卫 |
| `composeTitleLyricText` 调用点 | 在 `updateAMLyricsHighlight` 内 | 在独立的标题歌词 rAF 循环里（另有 `ensureTitleLyricLoop`） |

因此 App 端的 `renderLegacyLyricLines` 里重置的变量是 `titleLyricActiveIndex = -1;`，其余逻辑与网页端一致。**`st*` 智能过渡区段一个字都不许动。**

- [ ] **Step 6: 跑双源守卫与两侧测试**

```bash
cd E:/DeepseekHarness/Harmonia && npm run test:js
cd E:/DeepseekHarness/HarmoniaApp/tests && node --test dual-source-parity.test.js
```
Expected: 前者 PASS（含双源用例）；后者 PASS（`st*` 区段仍逐字节一致）

- [ ] **Step 7: 更新文档**

- `Harmonia/js/MODULES.md`：在「AMLL 歌词引擎」一节后新增小节，说明 `js/lib/lyric-engine.js` 的来源（改编自 demo）、职责、以及「legacy 通路已支持对唱/背景行/重叠时间轴」。
- `Harmonia/README.md`「已知限制」：删掉「LRC 无法显示多声部」中关于 legacy 的过时表述，改为「LRC 格式本身不表达声部，此限制与渲染器无关；TTML 来源在两条通路下都能显示多声部/背景行/重叠时间轴」。
- `Harmonia/demos/ttml-lyric-modes/README.md`：「回填建议（未实施）」一节改为「已回填（2026-10-06）」，注明回填到 `Harmonia/js/lib/lyric-engine.js`，并保留 demo 作为对照与测试素材。

- [ ] **Step 8: 提交**

```bash
git add HarmoniaApp/网页源码 Harmonia/js/MODULES.md Harmonia/README.md Harmonia/demos/ttml-lyric-modes/README.md Harmonia/tests/js/lyric-engine.test.js
git commit -m "chore(lyrics): 引擎双源同步 + 文档更新"
```

---

## 最终验收（全部 Task 完成后由 Lead 执行）

- [ ] `cd Harmonia && npm run test:js` 全绿。
- [ ] `cd HarmoniaApp/tests && node --test dual-source-parity.test.js` 全绿。
- [ ] 浏览器实测（legacy 模式，真实 TTML 样本）：
  - 拖动「Aa」滑块：主界面与移动全屏字号实时变化，行不压叠、不拉缝；
  - 背景行嵌在主行内折叠/展开；对唱行右对齐着色；重叠区间多行同屏；
  - 三种动画模式都能看到上述结构（仅动画手感不同）；
  - 切到 AMLL 模式：行为与改动前一致；
  - 桌面歌词 / PiP / 标题歌词 / 点击歌词跳转 均正常。
- [ ] 汇总 `git diff --stat`（若提交受 ACL 限制，用变更文件清单代替）确认改动面仅限本计划列出的文件。
