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

test('findActiveLines：短行身后的更早长行不被早停剪掉', () => {
  /* 回归：回扫的早停判据必须是「前缀最大行尾」，而不是「已见最大行尾」。
   * 旧实现用「已见最大行尾」（初值 -Infinity，且只覆盖已访问行）等价于
   * 「前两行结束就停」，会漏掉更早开始的长行：下面的背景长行 [0,10000) 在
   * t=9700（三条短行都已结束）时就会被整个漏掉。 */
  const lines = E.normalizeLines([
    line(0, 10000, { isBG: true, text: 'bg' }),
    line(9000, 9200, { text: 's1' }),
    line(9500, 9600, { text: 's2' }),
    line(9800, 9900, { text: 's3' }),
  ]);
  assert.deepEqual(E.findActiveLines(lines, 9700).map((l) => l.index), [0],
    '更早开始的长背景行仍应处于活动状态');

  /* 同形状下 10ms 步长与暴力法逐点一致：覆盖长行全程、各短行区间与行尾边界。 */
  for (let t = 0; t <= 10000; t += 10) {
    const got = E.findActiveLines(lines, t).map((l) => l.index).join(',');
    const exp = lines.filter((l) => l.startMs <= t && t < l.endMs).map((l) => l.index).join(',');
    assert.equal(got, exp, `t=${t} 的活动集合应与暴力法一致`);
  }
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
     （移动全屏档位正是用它设基准值 32/24/20px），把合法写法误判成违规。 */
  const fontRules = [...css.matchAll(/(?<![\w-])font-size\s*:\s*([^;}]+)/g)].map((m) => m[1].trim());
  assert.ok(fontRules.length > 0, 'lyric-engine.css 未声明任何 font-size');

  /* 只接受唯一一种写法：显式乘 --lyrics-size-scale。
     这里**曾经**放行 em 相对值（`/em\b/`），而那是缺陷 1 的温床：
     `/em\b/` 连 rem 也放行，任何含 "em" 的字面量都能溜过去；更要命的是 em 相对的是
     **父元素**（.eng-group 从 body 继承 16px），不是主行的 40px —— 于是 0.62em
     恒为 12px、max(0.5em,10px) 恒落在 10px 地板上，滑块从 1.0 拉到 1.5 时这些行
     纹丝不动（实测 x1.00）。所以：em / rem / 写死的 px 一律判为违规。 */
  const hasScale = (v) => /var\(\s*--lyrics-size-scale\b/.test(v);
  const offenders = fontRules.filter((v) => !hasScale(v));
  assert.deepEqual(offenders, [],
    `以下 font-size 未接入 --lyrics-size-scale（em/rem/px 都不随滑块缩放，即缺陷 1 复发）：${offenders.join(' | ')}`);

  /* 反向断言：em/rem 字号已随缺陷 1 的修复全部消失。
     相对单位看着「能自适应」，给的却是父级字号而非主行基准，是最容易骗过肉眼
     和旧守卫的写法 —— 在 pin 住「必须接入 scale」之后再钉死它已绝迹。 */
  const relative = fontRules.filter((v) => /\d(?:\.\d+)?\s*r?em\b/i.test(v));
  assert.deepEqual(relative, [],
    `font-size 不得再用 em/rem（那是父级字号，不是主行基准）：${relative.join(' | ')}`);

  /* 光有 scale 还不够：基准必须走 --eng-font-size，否则移动全屏三档（32/24/20px）
     会被写死的数字旁路掉，滑块对了、档位却错了。 */
  const noBase = fontRules.filter((v) => !/var\(\s*--eng-font-size\b/.test(v));
  assert.deepEqual(noBase, [],
    `以下 font-size 未接 --eng-font-size 基准（移动档位会失效）：${noBase.join(' | ')}`);

  /* 守卫自检：确保上面三条判据不是恒真的空转。若判据失效，这里会立刻炸。 */
  assert.ok(!hasScale('font-size: 12px'), '守卫自检失败：裸 px 竟被 hasScale 放行');
  assert.ok(!hasScale('0.62em'), '守卫自检失败：em 竟被 hasScale 放行');
  assert.ok(hasScale('calc(var(--eng-font-size, 40px) * var(--lyrics-size-scale, 1) * 0.62)'),
    '守卫自检失败：项目实际用法竟未被 hasScale 接受');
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

/** 只接受唯一一种写法：calc(<N>px * var(--lyrics-size-scale,1)) 后可跟 !important。
 *  为什么不能只查「含 var(--lyrics-size-scale)」：calc(2px * var(--lyrics-size-scale,1))
 *  同样匹配 —— 滑块照样有效，字号却整体塌掉，故基准像素必须一并解析出来比对。 */
function parseScaleFontSize(value, where) {
  const m = /^calc\(\s*(\d+(?:\.\d+)?)px\s*\*\s*var\(--lyrics-size-scale\s*,\s*1\s*\)\s*\)(?:\s*!important)?$/
    .exec(value.trim());
  assert.ok(m, `${where} 的字号必须写成 calc(<N>px * var(--lyrics-size-scale,1))，实际「${value}」`);
  return Number(m[1]);
}

/** 断言某选择器的字号恰为 calc(<expectedPx>px * var(--lyrics-size-scale,1))。 */
function assertScaleFontSize(css, sel, expectedPx) {
  const v = fontSizeOf(css, sel);
  assert.ok(v, `${sel} 没有声明 font-size 的规则`);
  assert.equal(parseScaleFontSize(v, sel), expectedPx,
    `${sel} 的基准像素应恒为 ${expectedPx}px，实际声明「${v}」`);
}

/* player.css 三个 legacy 字号的基准像素：写死的契约值，不随滑块变化。 */
const PLAYER_FONT_BASES = {
  main: { sel: '.lyrics>.item>p', px: 40 },
  roman: { sel: '.lyrics>.item .lyric-roman', px: 28 },
  translation: { sel: '.lyrics>.item .lyric-translation', px: 28 },
};

test('player.css：legacy 主界面字号接入 scale，且主行/音译行基准像素不变', () => {
  const css = stripCss('player.css');
  for (const key of ['main', 'roman']) {
    const { sel, px } = PLAYER_FONT_BASES[key];
    assertScaleFontSize(css, sel, px);
  }
});

test('player.css：legacy 翻译行有字号规则且接入 scale', () => {
  const css = stripCss('player.css');
  const { sel, px } = PLAYER_FONT_BASES.translation;
  assert.ok(fontSizeOf(css, sel),
    '缺少 .lyrics>.item .lyric-translation 的字号规则（原本靠 JS 内联样式，已移除）');
  assertScaleFontSize(css, sel, px);
});

test('responsive.css：移动全屏四档字号全部接入 scale', () => {
  const css = stripCss('responsive.css');
  /* 选择器尾部 >p / .lyric-translation 必须是**可选**的：全局还有一条裸
     `body.mobile-lyrics-fullscreen .lyrics>.item{...font-size:calc(24px * …)}`，
     它同样被滑块缩放（是 .lyric-translation 与 .word-lyric 的默认基准）。
     旧正则要求选择器以 >p 或 .lyric-translation 结尾，那条裸规则一条都匹配不到 ——
     把它改回写死的 24px，整份测试仍然全绿（已用变异实测确认）。 */
  const decls = [...css.matchAll(/body\.mobile-lyrics-fullscreen \.lyrics>\.item(?:>p| \.lyric-translation)?\s*\{([^}]*)\}/g)];
  /* 实测共 14 条匹配，其中 **10 条声明了 font-size**（下面 deepEqual 逐条钉住），
     另 4 条只写 padding/transition：
     · 有字号的 10 条 = 全局 2 + 768 档 2 + 480 档 4（该档拆成两块）+ 360 档 2：
         - 全局 2：裸 .lyrics>.item 24px（基准）、它的 .lyric-translation 18px；
         - 768 2：正文 32px、翻译 22px；
         - 480 4：第一块正文 28px/翻译 20px，第二块正文 24px/翻译 18px；
         - 360 2：正文 20px、翻译 16px；
       4 档 × 正文/翻译 = 8 条档位字号，加上全局那 2 条，合计 10 —— 与上表条数一致。
     · 无字号的 4 条：768/480/360 各一条 padding（20px/15px/12px），
       外加 `.lyrics>.item,body.mobile-lyrics-fullscreen .lyrics>.item` 的 transition 合并规则。
     下界取实测的 14（而非宽松的 10）：旧断言 `>= 8` 对着 9 条匹配，删掉一条仍然通过 ——
     正是本次要找回来的守卫强度。下面的 deepEqual 把 10 条字号逐条钉住，删一条、改一条、
     或新增一条都会立刻变红（新增档位属于契约变更，本来就应该同步更新这张表）。 */
  assert.ok(decls.length >= 14,
    `移动全屏 .lyrics>.item 相关规则应至少 14 条（10 条带字号 + 3 条 padding + 1 条 transition），实际 ${decls.length}`);
  const got = [];
  for (const m of decls) {
    const v = /(?<![\w-])font-size\s*:\s*([^;}]+)/.exec(m[1]);
    if (!v) continue;
    const sel = m[0].slice(0, m[0].indexOf('{')).trim().replace(/\s+/g, ' ');
    got.push({ sel, px: parseScaleFontSize(v[1], sel) });
  }
  /* 基准像素表（按文档顺序）：既钉住「接了 scale」，也钉住「基准没被改小/改大」。
     只查 var(--lyrics-size-scale) 是不够的 —— calc(2px * var(…)) 一样能过。 */
  assert.deepEqual(got, [
    { sel: 'body.mobile-lyrics-fullscreen .lyrics>.item', px: 24 },                 /* 全局基准 */
    { sel: 'body.mobile-lyrics-fullscreen .lyrics>.item .lyric-translation', px: 18 },
    { sel: 'body.mobile-lyrics-fullscreen .lyrics>.item>p', px: 32 },               /* 768 */
    { sel: 'body.mobile-lyrics-fullscreen .lyrics>.item .lyric-translation', px: 22 },
    { sel: 'body.mobile-lyrics-fullscreen .lyrics>.item>p', px: 28 },               /* 480 第一块 */
    { sel: 'body.mobile-lyrics-fullscreen .lyrics>.item .lyric-translation', px: 20 },
    { sel: 'body.mobile-lyrics-fullscreen .lyrics>.item>p', px: 24 },               /* 480 第二块 */
    { sel: 'body.mobile-lyrics-fullscreen .lyrics>.item .lyric-translation', px: 18 },
    { sel: 'body.mobile-lyrics-fullscreen .lyrics>.item>p', px: 20 },               /* 360 */
    { sel: 'body.mobile-lyrics-fullscreen .lyrics>.item .lyric-translation', px: 16 },
  ], '移动全屏各档字号（选择器 + 基准像素）应与契约表逐条一致');
});

test('responsive.css：移动全屏逐字 span（回退通路）字号也接入 scale', () => {
  const css = stripCss('responsive.css');
  const m = /body\.mobile-lyrics-fullscreen \.word-lyric\s*\{([^}]*)\}/.exec(css);
  assert.ok(m, '缺少 body.mobile-lyrics-fullscreen .word-lyric 规则');
  const v = /(?<![\w-])font-size\s*:\s*([^;}]+)/.exec(m[1]);
  assert.ok(v, '.word-lyric 未声明 font-size');
  assert.equal(parseScaleFontSize(v[1], 'body.mobile-lyrics-fullscreen .word-lyric'), 28,
    `逐字 span 基准像素应恒为 28px（实际：${v[1].trim()}）`);
});

test('main.js：renderLegacyLyricLines 不再写死内联字号', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'main.js'), 'utf8');
  const start = src.indexOf('function renderLegacyLyricLines');
  assert.ok(start > 0, '未找到 renderLegacyLyricLines');
  const body = src.slice(start, start + 12000);
  assert.doesNotMatch(body, /font-size:\s*26px/, '音译行仍有内联 26px（滑块对它无效）');
  assert.doesNotMatch(body, /font-size:\s*28px/, '翻译行仍有内联 28px（滑块对它无效）');
});

/* ── 问题 2：legacy 渲染接线 ──────────────────────────────────────────── */

const MAIN_JS = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'main.js'), 'utf8');
const MAIN_HTML = fs.readFileSync(path.join(__dirname, '..', '..', 'main.html'), 'utf8');

/* 去掉整行 `//` 注释后的源码，供「接线存在性」断言使用。
 *
 * 为什么需要：源码文本断言对**注释**是盲的 —— 把被断言的那行注释掉（而不是删掉）时，
 * `MAIN_JS.includes(...)` 依旧为真，守卫会静默失效。这里统一按「行首可选空白 + //」剥离，
 * 让守卫看的是可执行代码。刻意不做完整的注释/字符串解析：这些断言关心的是
 * 「这一行绑定/调用是否作为代码存在」，整行注释已是唯一现实的规避写法。 */
function stripLineComments(src) {
  return src.replace(/^[ \t]*\/\/.*$/gm, '');
}
const MAIN_JS_CODE = stripLineComments(MAIN_JS);

/* 再去掉块注释与行尾注释，供**新增**的接线断言使用。
 *
 * 为什么比 MAIN_JS_CODE 更进一步：`body.includes('destroyLyricEngine')` 会被
 * 注释里的同名文本满足 —— 本任务里 renderLegacyNoLyrics 的说明注释正好写了
 * 「destroy 后再写占位 DOM」与「innerHTML」，于是：
 *   · 相对顺序断言（destroy 必须在写占位之前）被注释里的 innerHTML 提前命中而恒假；
 *   · 反过来，把真正的 `destroyLyricEngine();` 调用删掉、只在注释里留个词，
 *     纯文本断言依旧全绿 —— 与上文「注释掉即绕过」是同一个盲区。
 * 因此新断言一律看可执行代码。不做完整词法分析：这里只关心「这一行调用/绑定是否
 * 作为代码存在」，剥离 `/* … *​/` 与行尾 `// …` 已足够，且刻意保留换行以避免拼接
 * 出新 token（如 `return` 与下一行粘成 `returnx`）。 */
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"\\])\/\/.*$/gm, '$1');
}
const MAIN_JS_EXEC = stripComments(MAIN_JS_CODE);

/* 按函数名取**顶层函数体**（花括号配平，跳过注释 / 字符串 / 模板串）。
 *
 * 为什么需要它：原来用 `MAIN_JS.slice(start, start + 16000)` 只是「从函数起点往后
 * 切 16KB」。窗口从 `renderLegacyLyricLines` 起会**越过该函数**，把紧随其后的整个
 * 引擎接线块（`setupLyricEngine` / `destroyLyricEngine` / `relayoutLyricEngine`）一起
 * 圈进来，于是：
 *   · `body.includes('HarmoniaLyricEngine')` 被 `setupLyricEngine` 里的
 *     `window.HarmoniaLyricEngine` 满足；
 *   · `/try\s*\{[\s\S]*\}\s*catch/` 被 `destroyLyricEngine` / `relayoutLyricEngine`
 *     的无关 try/catch 满足；
 * 两处断言在「真正的装配调用被删掉」时**照旧全绿** —— 是空转断言。
 * 按函数体取窗口后，断言只能被该函数自己的代码满足。 */
function functionBodyFrom(src, start, sig, name) {
  let i = src.indexOf('{', start + sig.length);
  assert.ok(i > -1, `${name} 缺少函数体`);
  let depth = 0;
  for (; i < src.length; i++) {
    const ch = src[i];
    if (ch === '/' && src[i + 1] === '/') { i = src.indexOf('\n', i); if (i < 0) break; continue; }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      assert.ok(end > -1, '源码里有未闭合的块注释');
      i = end + 1; continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      for (i++; i < src.length; i++) {
        if (src[i] === '\\') { i++; continue; }
        if (src[i] === ch) break;
      }
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  return assert.fail(`${name} 的函数体未配平`);
}

function topLevelFunctionBody(src, name) {
  const sig = 'function ' + name + '(';
  const start = src.indexOf(sig);
  assert.ok(start > -1, `未找到函数 ${name}`);
  assert.ok(start === 0 || src[start - 1] === '\n', `${name} 的声明不在行首（可能命中了内嵌函数）`);
  return functionBodyFrom(src, start, sig, name);
}

/* 与 topLevelFunctionBody 同款，但允许声明前有缩进 —— 用于 IIFE 内部的嵌套函数
 * （如 setupLyricsSizeUI 里的 applySizeScale）。
 *
 * 为什么需要它：原计划里「从 setupLyricsSizeUI 起切 3000 字符」的窗口断言会被
 * IIFE 内**任何一处**提及该名字满足 —— 把重测挂在触发器的 click 上、或只写在一个
 * 永不进入的分支里，断言依旧全绿，而滑块拖动依旧不重测。锚定 applySizeScale
 * 自己的函数体后，断言只能被「滑块真的重测」满足。 */
function nestedFunctionBody(src, name) {
  const sig = 'function ' + name + '(';
  const start = src.indexOf(sig);
  assert.ok(start > -1, `未找到函数 ${name}`);
  assert.ok(start === 0 || /[ \t]/.test(src[start - 1]),
    `${name} 既不在行首也不在缩进位置（定位失败）`);
  return functionBodyFrom(src, start, sig, name);
}

/* ══ 回退后（v3.4.1 形态）的 legacy 渲染接线守卫 ═══════════════════════════
 *
 * 背景：legacy（经典布局）通路曾短暂改走 js/lib/lyric-engine.js，随后**整体回退**
 * 到 v3.4.1 的 .item + .word-lyric + --p 实现。回退理由：引擎版把逐字揭字
 * （buildRevealAnimations）的接线漏掉了 —— 该函数在全仓库没有任何调用方，
 * 于是卡拉OK 逐字填充消失、只剩整行亮度切换；同时 body.lyrics-preview-mode 的
 * 卡片式布局 CSS 全部命中 .lyrics>.item，而引擎产出的是 .eng-*，导致预览模式
 * 与视觉优先几乎无差别。这两处都是用户可见的动画退化。
 *
 * 因此本段守卫的是「旧渲染通路必须是唯一通路」：
 *   · main.js 不得再出现引擎标识符（否则接线残留会让两套 DOM 打架）；
 *   · main.html 不得再引入引擎脚本/样式；
 *   · 旧通路的逐字填充链路必须完整（.word-lyric + --p + rAF 循环）。
 *
 * 若将来要重新引入引擎，必须先把上面两处动画缺陷补上，再整体改写本段。 */

test('main.html：不再引入歌词引擎脚本与样式（已回退到 v3.4.1 旧渲染）', () => {
  assert.doesNotMatch(MAIN_HTML, /href="css\/lyric-engine\.css/, '仍在引入 lyric-engine.css');
  assert.doesNotMatch(MAIN_HTML, /src="js\/lib\/lyric-engine\.js/, '仍在引入 js/lib/lyric-engine.js');
  /* 旧通路依赖的样式与脚本必须仍在：回退不能把 .item 体系一起删掉。 */
  assert.match(MAIN_HTML, /href="css\/lyrics\.css/, '缺少 lyrics.css（.item 体系的基础样式）');
  assert.match(MAIN_HTML, /src="js\/main\.js"/, '缺少 main.js');
});

test('main.js：不再引用歌词引擎（引擎接线已整体移除）', () => {
  for (const needle of [
    'HarmoniaLyricEngine', 'isLyricEngineActive', 'setupLyricEngine', 'destroyLyricEngine',
    'relayoutLyricEngine', 'applyLyricEnginePreset', 'lyricEngineController',
    'renderLegacyLyricLinesFallback', 'startLyricEngineLoop', 'stopLyricEngineLoop',
    'lyric-engine-host', '.eng-group', '.eng-line',
  ]) {
    assert.ok(!MAIN_JS_CODE.includes(needle),
      `main.js 仍残留引擎标识符 ${needle} —— 回退不彻底，两套 DOM 会互相覆盖`);
  }
});

test('main.js：legacy 渲染回到 .item + word-lyric 单通路', () => {
  const body = topLevelFunctionBody(MAIN_JS_CODE, 'renderLegacyLyricLines');
  /* ① 必须真的在构建 .item 与逐字 span（回退后的唯一渲染形态）。 */
  assert.ok(body.includes("div.className = 'item'"), '未构建 .item 行容器');
  assert.ok(body.includes("span.className = 'word-lyric'"), '未构建 .word-lyric 逐字 span');
  assert.ok(body.includes("setProperty('--p', '0%')"), '逐字 span 未初始化 --p 进度');
  assert.ok(body.includes('line.wordSpans = newSpans'), '未登记 wordSpans（逐字循环会取不到 span）');
  /* ② 结构字段必须继续透传：对唱 / 背景行的数据层语义不能因回退而丢失
        （渲染层目前仍按普通行呈现，但数据留给桌面歌词与后续实现）。 */
  for (const field of ['isBG', 'isDuet', 'isPriorityBg', 'agent']) {
    assert.ok(body.includes(field + ':'), `行映射未保留 ${field}`);
  }
  /* ③ 回退后不得再有引擎装配守卫。 */
  assert.ok(!body.includes('setupLyricEngine'), 'renderLegacyLyricLines 仍在尝试装配引擎');
});

test('main.js：逐字填充链路完整（rAF 循环 → --p 写入）', () => {
  /* 用户可见的「卡拉OK 逐字点亮」由这条链路承担，回退必须保证它没被一起删掉。
     断言分三段，缺任一段都会让逐字填充失效：
       ① 每帧写入 --p；
       ② 循环按播放态成对绑定；
       ③ 渲染完成后真的会启动循环（否则暂停态渲染后点播放不再点亮）。 */
  const fill = topLevelFunctionBody(MAIN_JS_CODE, 'updateWordFillInActiveLine');
  assert.ok(fill.includes("setProperty('--p'"), '逐字填充未写入 --p —— 字不会点亮');
  assert.ok(fill.includes('dataset.wstart') && fill.includes('dataset.wend'),
    '逐字填充未读词的起止时间');

  assert.ok(MAIN_JS_CODE.includes("addEventListener('play', startWordLyricLoop)"),
    '缺少 play → startWordLyricLoop 绑定（播放时逐字不会推进）');
  assert.ok(MAIN_JS_CODE.includes("addEventListener('pause', stopWordLyricLoop)"),
    '缺少 pause → stopWordLyricLoop 绑定（暂停后循环空转）');

  const render = topLevelFunctionBody(MAIN_JS_CODE, 'renderLegacyLyricLines');
  assert.ok(render.includes('startWordLyricLoop'), '渲染完成后未启动逐字循环');
});

test('main.js：三种动画模式仍下发到旧通路', () => {
  /* 回退后模式差异靠 .item 的 transition + UpdateLyricsLayout 的距离景深表达，
     两条都必须保留，否则三档会退化成完全一致。 */
  const apply = topLevelFunctionBody(MAIN_JS_CODE, 'applyLyricsAnimationMode');
  assert.ok(apply.includes('applyLyricsItemTransitions'), '未下发 .item 过渡（三档无差异）');
  assert.ok(apply.includes('refreshCurrentLyricsAnimation'), '未刷新当前高亮（切档后停在旧状态）');
  assert.ok(apply.includes('lyrics-performance-mode') && apply.includes('lyrics-preview-mode'),
    '未切换模式类（CSS 侧的档位样式不会生效）');

  const layout = topLevelFunctionBody(MAIN_JS_CODE, 'UpdateLyricsLayout');
  for (const marker of ['performanceMode', 'previewMode', 'targetFilter', 'targetScale']) {
    assert.ok(layout.includes(marker), `UpdateLyricsLayout 缺少 ${marker}（三档景深/缩放会一致）`);
  }
});

test('main.js：scheduleLyricsRelayout 仍覆盖字号变化后的重测', () => {
  const body = topLevelFunctionBody(MAIN_JS_CODE, 'scheduleLyricsRelayout');
  assert.ok(body.includes('rebuildLyricsMetrics'), '字号变化后未重测 metrics（行会压叠）');
  assert.ok(/setTimeout/.test(body), '未防抖：滑块拖动会逐次强制同步布局');
  assert.ok(/clearTimeout/.test(body), '缺少 clearTimeout —— 拖动会排出多次重测');
  /* 引擎分支已随回退移除，但「无歌词数据时静默返回」的守卫必须还在。 */
  assert.ok(/amLyricsData\.length/.test(body), '未判定有无歌词数据 —— 空数据下会白跑');

  /* 触发点：applySizeScale 写完 scale 之后必须调用它。 */
  const applySize = nestedFunctionBody(MAIN_JS_EXEC, 'applySizeScale');
  const setIdx = applySize.indexOf("setProperty('--lyrics-size-scale'");
  const scheduleIdx = applySize.indexOf('scheduleLyricsRelayout');
  assert.ok(setIdx > -1, 'applySizeScale 未写 --lyrics-size-scale');
  assert.ok(scheduleIdx > setIdx, '重测调用在写 scale 之前 —— 量到的是旧字号的行高');
});

test('main.js：无歌词占位走旧渲染', () => {
  const body = topLevelFunctionBody(MAIN_JS_EXEC, 'renderLegacyNoLyrics');
  assert.ok(body.includes("div.className = 'item highlight'"), '占位未用 .item 形态');
  assert.ok(body.includes("amLyricsData = []"), '占位未清空歌词数据（标题/桌面歌词会取到旧数据）');
  assert.ok(!body.includes('destroyLyricEngine'), '占位仍引用引擎销毁（引擎已移除）');
});

test('main.js：桌面歌词/PiP 的数据源仍是 amLyricsData', () => {
  const body = topLevelFunctionBody(MAIN_JS_EXEC, 'sendCurrentLyricsToDesktop');
  assert.ok(body.includes('currentLyricRenderLines'), '桌面歌词推送源被改动');
  for (const field of ['isBG', 'isDuet', 'agent']) {
    assert.ok(body.includes(field + ':'), `桌面歌词推送丢掉了 ${field}（多声部/背景行会塌陷）`);
  }
  const render = topLevelFunctionBody(MAIN_JS_EXEC, 'renderLegacyLyricLines');
  assert.ok(/amLyricsData\s*=/.test(render), 'legacy 渲染未维护 amLyricsData（PiP/桌面歌词会取空）');
  assert.doesNotMatch(render, /amLyricsData\s*=\s*\[\s*\]/,
    'legacy 渲染清空了 amLyricsData —— PiP/桌面歌词/标题歌词会同时失据');
});

/* ── 双源一致：App 端样板（HarmoniaApp/网页源码/）必须同步回退 ────────────
 *
 * 两侧是**同源分叉**：任何一侧单独改动都会让客户端与网页端行为不同。
 * 回退必须两端一起做，否则客户端仍跑引擎、网页端跑旧通路。 */
const MIRROR_DIR = path.join(__dirname, '..', '..', '..', 'HarmoniaApp', '网页源码');
const hasMirror = fs.existsSync(MIRROR_DIR);
const mirrorSkip = hasMirror ? false : '缺少 App 端样板（HarmoniaApp/网页源码/）';

test('双源：两侧都不再引用歌词引擎', { skip: mirrorSkip }, () => {
  for (const root of [path.join(__dirname, '..', '..'), MIRROR_DIR]) {
    const code = stripLineComments(fs.readFileSync(path.join(root, 'js', 'main.js'), 'utf8'));
    for (const needle of ['HarmoniaLyricEngine', 'setupLyricEngine', 'isLyricEngineActive']) {
      assert.ok(!code.includes(needle), `${root}/js/main.js 仍残留 ${needle}`);
    }
    const html = fs.readFileSync(path.join(root, 'main.html'), 'utf8');
    assert.doesNotMatch(html, /src="js\/lib\/lyric-engine\.js/, `${root}/main.html 仍引入引擎脚本`);
  }
});

test('双源：两侧 legacy 字号都接入 --lyrics-size-scale', { skip: mirrorSkip }, () => {
  for (const root of [path.join(__dirname, '..', '..'), MIRROR_DIR]) {
    const css = stripLineComments(fs.readFileSync(path.join(root, 'css', 'player.css'), 'utf8'));
    assert.match(css, /\.lyrics>\.item>p\{font-size:calc\(40px \* var\(--lyrics-size-scale/,
      `${root}/css/player.css 主行字号未接入 scale`);
    const resp = fs.readFileSync(path.join(root, 'css', 'responsive.css'), 'utf8');
    const wired = (resp.match(/calc\(\d+px \* var\(--lyrics-size-scale,1\)/g) || []).length;
    assert.ok(wired >= 11, `${root}/css/responsive.css 移动端档位接入不足（${wired} < 11）`);
  }
});
