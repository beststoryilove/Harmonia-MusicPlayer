/* 设置内搜索纯函数库（js/lib/settings-search.js）的单元测试。
 * 设计文档：docs/superpowers/specs/2026-10-17-island-settings-search-design.md
 * 运行：cd Harmonia && npm run test:js
 * 零依赖：直接 require 库文件，不涉及 DOM。 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const LIB_PATH = path.join(__dirname, '..', '..', 'js', 'lib', 'settings-search.js');
const lib = require(LIB_PATH);

const entry = (over) => Object.assign(
  { key: 'k', tab: 'visual', tabLabel: '视觉', group: '', title: '', desc: '', anchor: null },
  over
);

/* ── 词表完整性：双源设置区出现的汉字必须都有拼音 ── */

test('拼音表覆盖双源 main.html 设置区全部汉字', () => {
  const files = [
    path.join(__dirname, '..', '..', 'main.html'),
    path.join(__dirname, '..', '..', '..', 'HarmoniaApp', '网页源码', 'main.html'),
  ];
  const missing = new Set();
  for (const f of files) {
    if (!fs.existsSync(f)) continue;
    const html = fs.readFileSync(f, 'utf8');
    const start = html.indexOf('<div class="settings-tab-content');
    assert.ok(start > -1, f + ' 找不到设置区起点');
    const ends = [html.indexOf('<!-- 侧拉抽屉 -->'), html.indexOf('<div class="sidebar-overlay"')]
      .filter((i) => i > start);
    const end = ends.length ? Math.min(...ends) : html.length;
    const block = html.slice(start, end);
    for (const ch of block) {
      if (!/[\u4e00-\u9fa5]/.test(ch)) continue;
      if (!lib.PINYIN_INITIALS[ch]) missing.add(ch);
    }
  }
  assert.equal(missing.size, 0,
    '拼音表缺少这些汉字，请重新生成 PINYIN_INITIALS：' + Array.from(missing).join(''));
});

test('拼音表每个值都是小写字母（多音字为多候选串）', () => {
  for (const [ch, v] of Object.entries(lib.PINYIN_INITIALS)) {
    assert.match(v, /^[a-z]+$/, ch + ' 的首字母非法：' + v);
  }
});

test('多音字给出全部候选', () => {
  assert.equal(lib.PINYIN_INITIALS['重'], 'cz');
  assert.equal(lib.PINYIN_INITIALS['乐'], 'ly');
  assert.equal(lib.PINYIN_INITIALS['长'], 'cz');
});

/* ── normalizeQuery ── */

test('normalizeQuery 去首尾空白并小写', () => {
  assert.equal(lib.normalizeQuery('  ABC  '), 'abc');
});

test('normalizeQuery 全角空格转半角后去除', () => {
  assert.equal(lib.normalizeQuery('\u3000动态\u3000'), '动态');
});

test('normalizeQuery 空输入返回空串', () => {
  assert.equal(lib.normalizeQuery(''), '');
  assert.equal(lib.normalizeQuery(null), '');
  assert.equal(lib.normalizeQuery(undefined), '');
});

/* 中文输入法全角状态下打出的「ＡＰＩ」「１２３」必须等同于半角，
   否则用户在全角输入时永远搜不到英文设置项。 */
test('normalizeQuery 全角 ASCII 归一为半角', () => {
  assert.equal(lib.normalizeQuery('ＡＰＩ'), 'api');
  assert.equal(lib.normalizeQuery('１２３'), '123');
  assert.equal(lib.normalizeQuery('ＥＱ'), 'eq');
});

test('全角查询能命中半角标题（端到端）', () => {
  const e = { title: 'API 令牌', desc: '', group: '', tabLabel: '' };
  /* 全角「ＡＰＩ」应命中标题前缀（80），而不是 0 */
  assert.equal(lib.scoreEntry(e, 'ＡＰＩ'), lib.SCORE.TITLE_PREFIX);
  assert.equal(lib.searchIndex([e], 'ＡＰＩ').length, 1);
});

test('toHalfWidthAscii 保留非全角字符不变', () => {
  assert.equal(lib.toHalfWidthAscii('abc123中文'), 'abc123中文');
  assert.equal(lib.toHalfWidthAscii(''), '');
});

/* ── toPinyinInitials ── */

test('toPinyinInitials 单字', () => {
  assert.deepEqual(lib.toPinyinInitials('动'), ['d']);
});

test('toPinyinInitials 词组', () => {
  assert.deepEqual(lib.toPinyinInitials('动态背景'), ['dtbj', 'dtby']);
});

test('toPinyinInitials 多音字展开全部组合', () => {
  const got = lib.toPinyinInitials('重试');
  assert.ok(got.includes('zs'), '应含默认读音组合 zs，实际：' + got.join(','));
  assert.ok(got.includes('cs'), '应含替代读音组合 cs，实际：' + got.join(','));
});

test('toPinyinInitials 英文原样保留（小写）', () => {
  assert.deepEqual(lib.toPinyinInitials('API'), ['api']);
});

test('toPinyinInitials 中英混合', () => {
  assert.deepEqual(lib.toPinyinInitials('API 令牌'), ['apilp']);
});

test('toPinyinInitials 未知字符跳过并返回空数组', () => {
  assert.deepEqual(lib.toPinyinInitials('★☆'), []);
});

test('toPinyinInitials 组合数上限 64', () => {
  /* 5 个各具 3 读音的字理论 3^5=243 组，必须截断 */
  const got = lib.toPinyinInitials('单卡调乐长');
  assert.ok(got.length <= 64, '组合数应 ≤ 64，实际 ' + got.length);
});

/* ── scoreEntry ── */

test('scoreEntry 标题完全相等得 TITLE_EXACT', () => {
  assert.equal(lib.scoreEntry(entry({ title: '动态背景' }), '动态背景'), lib.SCORE.TITLE_EXACT);
});

test('scoreEntry 标题前缀得 TITLE_PREFIX', () => {
  assert.equal(lib.scoreEntry(entry({ title: '动态背景' }), '动态'), lib.SCORE.TITLE_PREFIX);
});

test('scoreEntry 标题包含得 TITLE_INCLUDE', () => {
  assert.equal(lib.scoreEntry(entry({ title: '动态背景' }), '背景'), lib.SCORE.TITLE_INCLUDE);
});

test('scoreEntry 拼音前缀得 PINYIN_PREFIX', () => {
  assert.equal(lib.scoreEntry(entry({ title: '动态背景' }), 'dtbj'), lib.SCORE.PINYIN_PREFIX);
});

test('scoreEntry 拼音包含得 PINYIN_INCLUDE', () => {
  assert.equal(lib.scoreEntry(entry({ title: '动态背景' }), 'tbj'), lib.SCORE.PINYIN_INCLUDE);
});

test('scoreEntry 分组名命中得 GROUP', () => {
  assert.equal(lib.scoreEntry(entry({ title: 'x', group: '播放器外观' }), '播放器外观'), lib.SCORE.GROUP);
});

test('scoreEntry 分页名命中得 TAB', () => {
  assert.equal(lib.scoreEntry(entry({ title: 'x', tabLabel: '视觉' }), '视觉'), lib.SCORE.TAB);
});

test('scoreEntry 说明命中得 DESC', () => {
  assert.equal(
    lib.scoreEntry(entry({ title: 'x', desc: '含逐字填充效果' }), '逐字填充'),
    lib.SCORE.DESC
  );
});

test('scoreEntry 别名命中得 ALIAS', () => {
  assert.equal(lib.scoreEntry(entry({ title: '动态背景' }), '模糊'), lib.SCORE.ALIAS);
});

test('scoreEntry 完全无关返回 0', () => {
  assert.equal(lib.scoreEntry(entry({ title: '动态背景', desc: '取色渲染' }), 'zzzz'), 0);
});

test('scoreEntry 空查询返回 0', () => {
  assert.equal(lib.scoreEntry(entry({ title: '动态背景' }), ''), 0);
});

test('scoreEntry 标题命中优先于说明命中（取最高分）', () => {
  const e = entry({ title: '动态背景', desc: '动态背景说明' });
  assert.equal(lib.scoreEntry(e, '动态背景'), lib.SCORE.TITLE_EXACT);
});

/* ── searchIndex ── */

test('searchIndex 按分值降序', () => {
  const entries = [
    entry({ key: 'a', title: 'x', desc: '动态背景' }),   // DESC
    entry({ key: 'b', title: '动态背景' }),              // EXACT
    entry({ key: 'c', title: '动态背景设置' }),           // PREFIX
  ];
  const got = lib.searchIndex(entries, '动态背景');
  assert.deepEqual(got.map((e) => e.key), ['b', 'c', 'a']);
});

test('searchIndex 同分保持原有顺序（稳定排序）', () => {
  const entries = [
    entry({ key: 'a', title: '动态背景甲' }),
    entry({ key: 'b', title: '动态背景乙' }),
    entry({ key: 'c', title: '动态背景丙' }),
  ];
  const got = lib.searchIndex(entries, '动态背景');
  assert.deepEqual(got.map((e) => e.key), ['a', 'b', 'c']);
});

test('searchIndex 空查询返回空数组', () => {
  assert.deepEqual(lib.searchIndex([entry({ title: '动态背景' })], ''), []);
});

test('searchIndex 无匹配返回空数组', () => {
  assert.deepEqual(lib.searchIndex([entry({ title: '动态背景' })], 'zzzz'), []);
});

test('searchIndex 大小写不敏感', () => {
  const entries = [entry({ key: 'a', title: 'API 令牌' })];
  assert.equal(lib.searchIndex(entries, 'api').length, 1);
  assert.equal(lib.searchIndex(entries, 'API').length, 1);
});

test('searchIndex 不修改入参数组', () => {
  const entries = [entry({ key: 'a', title: '动态背景' }), entry({ key: 'b', title: '动态背景' })];
  const copy = entries.slice();
  lib.searchIndex(entries, '动态背景');
  assert.deepEqual(entries.map((e) => e.key), copy.map((e) => e.key));
});

/* ── 常量表 ── */

test('ALIASES 每条都有非空 alias 与 term', () => {
  assert.ok(lib.ALIASES.length >= 10, '别名至少 10 条，实际 ' + lib.ALIASES.length);
  for (const a of lib.ALIASES) {
    assert.ok(a.alias && a.term, '别名项不完整：' + JSON.stringify(a));
  }
});

/* 双源设置区标题收集：chip 只要在**至少一端**能命中即可（双源设置项本就不同，
   如「背景样式」仅客户端有；渲染时 ssHasEntryFor 会按当前端实际索引过滤掉死链）。 */
function collectTitles(file) {
  if (!fs.existsSync(file)) return [];
  const html = fs.readFileSync(file, 'utf8');
  const start = html.indexOf('<div class="settings-tab-content');
  if (start < 0) return [];
  const ends = [html.indexOf('<!-- 侧拉抽屉 -->'), html.indexOf('<div class="sidebar-overlay"')]
    .filter((i) => i > start);
  const block = html.slice(start, ends.length ? Math.min(...ends) : html.length);
  const titles = [];
  for (const m of block.matchAll(/<div class="item-label[^"]*"[^>]*>([^<]*)</g)) titles.push(m[1].trim());
  for (const m of block.matchAll(/<div class="group-title">([^<]*)</g)) titles.push(m[1].trim());
  return titles;
}

test('DEFAULT_CHIPS 每条至少能在某一端命中真实设置项', () => {
  const webTitles = collectTitles(path.join(__dirname, '..', '..', 'main.html'));
  const cliTitles = collectTitles(path.join(__dirname, '..', '..', '..', 'HarmoniaApp', '网页源码', 'main.html'));
  const both = webTitles.concat(cliTitles).map((t, i) => entry({ key: 'k' + i, title: t }));
  for (const chip of lib.DEFAULT_CHIPS) {
    assert.ok(lib.searchIndex(both, chip).length > 0, 'chip 在双端都无法命中任何设置项：' + chip);
  }
});
