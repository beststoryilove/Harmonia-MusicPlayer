# 灵动岛提层 + 设置内搜索 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 打开设置时灵动岛不再被设置遮罩的模糊背景盖住；并且当设置窗口打开时，在灵动岛内搜索会本地检索设置项，点击结果跳到对应设置分页并定位高亮——该能力带用户开关（默认开）。

**Architecture:** 层级修复用「专属 body class `settings-panel-open` + 在 `responsive.css` 末尾追加 `z-index:2103`」实现，绕开被播放器菜单/发现模态共用的 `settings-modal-open`。设置搜索新增零依赖纯函数库 `js/lib/settings-search.js`（拼音首字母表 + 打分/排序），`main.js` 内新增 `ss*` 区段做 DOM 实时索引、渲染与跳转，结果复用现有 `.island-result-item` 视觉与点击委托。

**Tech Stack:** 原生 HTML/CSS/JS（无构建、零运行时依赖）；`node:test` 单测；`prepare.mjs`（esbuild）构建客户端产物；headless Chrome（CDP）做视觉验收。

**设计文档:** `Harmonia/docs/superpowers/specs/2026-10-17-island-settings-search-design.md`

## Global Constraints

- **双源**：网页版源 `Harmonia/`、客户端源 `HarmoniaApp/网页源码/` 都要改。
  - `js/lib/settings-search.js`：两侧**逐字节一致**。
  - `js/main.js`：新增 `ss*` 区段两侧**逐字节一致**；接线处因行号不同需分别插入。
  - `css/settings.css`、`css/layout.css`：两侧当前字节一致，改完仍须一致。
  - `css/responsive.css`：**两侧已分叉**（web 37829 字符 / client 38586 字符），**禁止整体复制**，各自在文件末尾追加。
  - `main.html`：两侧已分叉，分别插入。
- **零运行时依赖**：不得新增 npm 依赖，不得引入构建步骤到网页版。
- **`main.js` 是全局单文件脚本**：新增函数一律 `ss` 前缀；已确认 `ss` 前缀无冲突（现有仅局部变量 `ssToken/ssUserId/ssDfid` 在函数内）。模块级状态命名为 `ssSettingsIndex`。
- **中文文案与注释**：所有新增注释、UI 文案用中文。
- **`main.html` CSP**：`<script>` 一律 `defer` 且带 `?v=N` 版本参数（`js/lib/*.js` 例外，见既有 `pure.js` 为非 defer 且带 `?v=3`；`settings-search.js` 跟随 `pure.js` 写法为非 defer + `?v=1`，因为 `main.js` 是 defer，非 defer 的库会先执行完）。
- **Font Awesome 图标只能用已确认存在于子集内的**：`fa-arrow-right`、`fa-sliders`、`fa-music`、`fa-arrow-up-right-from-square`、`fa-bolt`、`fa-chart-bar`、`fa-crown`、`fa-github`、`fa-qq`、`fa-redo`、`fa-scale-balanced`、`fa-spinner`、`fa-sync-alt`、`fa-cog`。**禁止** `fa-chevron-right`（不在子集内）。
- **测试基线**（改动前实测）：
  - `cd Harmonia && npm run test:js` → 231 tests / 230 pass / **1 fail**（`kugou-auth-grade.test.js:209`，既有失败，与本功能无关）。要求：**不新增失败**。
  - `cd HarmoniaApp/tests && npm test` → 54 node tests / **0 fail** / exit=0。要求：**保持 exit=0**。
  - `HarmoniaApp/tests/` 下 `dlp-connect-diagnosis.test.js`、`mini-pip-loop.test.js` **不在** `package.json` 列表内、单独跑会失败，属既有状态，不要修也不要加进列表。
- **新增守卫测试必须登记**到 `HarmoniaApp/tests/package.json` 的 `test` 脚本，否则 `npm test` 不会执行。
- **git**：只 `add` 本功能涉及的文件（仓库有 353 项在制品）。提交信息格式 `type(scope): 中文描述`。
- **命令工作目录**：`E:\DeepseekHarness\Harmonia`（网页版）与 `E:\DeepseekHarness\HarmoniaApp`（客户端）；git 根为 `E:\DeepseekHarness`。

---

## 文件结构

| 文件 | 职责 |
|---|---|
| `Harmonia/js/lib/settings-search.js`（新增） | **纯函数**：拼音首字母表、`normalizeQuery`、`toPinyinInitials`、`scoreEntry`、`searchIndex`、`ALIASES`、`DEFAULT_CHIPS`。无 DOM，无全局状态，双环境导出。 |
| `Harmonia/js/main.js`（改） | `ss*` 区段：DOM 索引、搜索分发、渲染、跳转、开关接线。 |
| `Harmonia/main.html`（改） | 引入 `settings-search.js`；视觉页新增开关 DOM。 |
| `Harmonia/css/settings.css`（改） | 首行：删掉 `.dynamic-island` 半边，保留 `.fab-menu`。 |
| `Harmonia/css/responsive.css`（改） | 末尾追加 `settings-panel-open` 提层规则。 |
| `Harmonia/css/layout.css`（改） | 追加徽标样式 + 定位高亮动画。 |
| `Harmonia/tests/js/settings-search.test.js`（新增） | 纯函数单测 + 拼音表完整性守卫。 |
| `HarmoniaApp/网页源码/{js/lib/settings-search.js, js/main.js, main.html, css/*}`（改/新增） | 双源同步。 |
| `HarmoniaApp/tests/settings-island-search.test.js`（新增） | 双源字节守卫 + 接线守卫 + 层级数值断言 + 产物守卫。 |
| `HarmoniaApp/网页源码/scripts/prepare.mjs`（改） | 双源 lib 一致性校验。 |
| `HarmoniaApp/tests/package.json`（改） | 登记新守卫测试。 |

**任务划分理由**：Task 1 纯函数库可完全独立测试（无 DOM）；Task 2 层级修复独立可验证；Task 3 接线（索引/搜索/跳转/开关）依赖 Task 1；Task 4 是双源收尾与产物（依赖 1–3）；Task 5 是真实浏览器验收（依赖 1–4）。

---

### Task 1: 纯函数库 `settings-search.js` + 单测

**Files:**
- Create: `Harmonia/js/lib/settings-search.js`
- Test: `Harmonia/tests/js/settings-search.test.js`

**Interfaces:**
- Consumes: 无（首个任务）。
- Produces: `window.HarmoniaSettingsSearch` / `module.exports`，含：
  - `PINYIN_INITIALS: Record<string,string>` —— 536 个汉字 → 首字母候选串（多音字给全部候选，如 `"重":"cz"`）
  - `normalizeQuery(q: string) => string`
  - `toPinyinInitials(text: string) => string[]` —— 返回所有候选首字母串（多音字笛卡尔积，上限 64 组）
  - `SCORE: { TITLE_EXACT:100, TITLE_PREFIX:80, TITLE_INCLUDE:60, PINYIN_PREFIX:55, PINYIN_INCLUDE:50, GROUP:40, ALIAS:35, TAB:30, DESC:20 }`
  - `scoreEntry(entry: {title,desc,group,tabLabel}, query: string) => number` —— 0 表示不匹配
  - `searchIndex(entries: Entry[], query: string) => Entry[]` —— `Entry = {key,tab,tabLabel,group,title,desc,anchor}`
  - `ALIASES: Array<{alias:string, term:string}>`
  - `DEFAULT_CHIPS: string[]`

- [ ] **Step 1: 写失败测试**

创建 `Harmonia/tests/js/settings-search.test.js`：

```js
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
```

- [ ] **Step 2: 运行测试确认失败**

```bash
cd Harmonia
node --test --experimental-test-isolation=none "tests/js/settings-search.test.js"
```

预期：`Cannot find module '.../js/lib/settings-search.js'`，exit 非 0。

- [ ] **Step 3: 写实现**

创建 `Harmonia/js/lib/settings-search.js`（**完整内容，含 536 字真实拼音表**）：

```js
/* Harmonia 设置内搜索纯函数库（2026-10-17）
 *
 * 用途：在「设置窗口打开时」让灵动岛的搜索框检索设置项，而非歌曲。
 * 本文件只做纯计算（不碰 DOM、不读全局状态），因此可在 Node 下直接单测。
 *
 * 浏览器：<script src="js/lib/settings-search.js"></script> 后暴露 window.HarmoniaSettingsSearch
 * Node：  require('../../js/lib/settings-search.js')
 *
 * ⚠️ 与 js/main.js 的分工：DOM 扫描（建索引）、渲染、跳转都在 main.js 的 ss* 区段；
 *    这里只负责「给定索引与查询词，返回排好序的条目」。
 *
 * ⚠️ 双源同步：Harmonia/js/lib/settings-search.js 与
 *    HarmoniaApp/网页源码/js/lib/settings-search.js 必须逐字节一致
 *    （由 tests/settings-island-search.test.js 与 prepare.mjs 双重守卫）。
 *
 * ⚠️ PINYIN_INITIALS 的维护：它由双源 main.html 的设置区文案（item-label /
 *    item-desc / group-title / 导航项）生成，共 536 字、37 个多音字。
 *    设置页新增中文文案后，settings-search.test.js 会 FAIL 并打印缺失汉字，
 *    按提示把这几个字补进下表即可。
 *    多音字给**全部**候选（如 "重":"cz"），匹配时逐字展开组合——
 *    这样「重试」的 z 与「重要」的 z 都能命中，不会因单读音选择而漏检。
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.HarmoniaSettingsSearch = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* 汉字 → 拼音首字母候选串（多音字为多个候选，如 "长":"cz"）。
     覆盖范围：双源 main.html 设置区全部汉字（实测 536 字）。 */
  var PINYIN_INITIALS = {
    "一":"y", "三":"s", "上":"s", "下":"x", "不":"bf", "与":"y", "专":"z", "业":"y", "两":"l", "个":"g", "中":"z", "为":"w",
    "主":"z", "丽":"l", "久":"j", "义":"y", "乐":"ly", "也":"y", "习":"x", "事":"s", "二":"e", "于":"y", "云":"y", "些":"sx",
    "交":"j", "产":"c", "亮":"l", "人":"r", "仅":"j", "从":"cz", "仓":"c", "代":"d", "令":"l", "以":"y", "件":"j", "任":"r",
    "份":"bf", "优":"y", "会":"hk", "传":"cz", "但":"d", "低":"d", "体":"t", "何":"h", "余":"y", "作":"z", "你":"n", "使":"s",
    "供":"g", "依":"y", "侧":"cz", "保":"b", "信":"sx", "修":"x", "值":"z", "停":"t", "偿":"c", "像":"x", "允":"y", "元":"y",
    "充":"c", "先":"x", "光":"g", "免":"m", "入":"r", "全":"q", "关":"g", "其":"jq", "典":"d", "兼":"j", "内":"n", "再":"z",
    "决":"j", "准":"z", "出":"c", "击":"j", "分":"f", "切":"q", "列":"l", "判":"p", "利":"l", "到":"d", "制":"z", "刷":"s",
    "前":"q", "剩":"s", "功":"g", "加":"j", "务":"w", "动":"d", "勿":"w", "包":"b", "化":"h", "区":"oq", "千":"q", "升":"s",
    "单":"cds", "卡":"kq", "即":"j", "厅":"t", "原":"y", "参":"cs", "反":"f", "发":"f", "取":"q", "变":"b", "口":"k", "古":"g",
    "只":"z", "可":"k", "右":"y", "号":"h", "合":"gh", "同":"t", "名":"m", "后":"h", "向":"x", "听":"t", "启":"q", "和":"h",
    "哈":"h", "响":"x", "唱":"c", "商":"s", "器":"q", "囊":"n", "回":"h", "因":"y", "围":"w", "固":"g", "国":"g", "图":"t",
    "在":"z", "地":"d", "场":"c", "均":"j", "坦":"t", "型":"x", "域":"y", "堂":"t", "填":"tz", "境":"j", "增":"z", "士":"s",
    "声":"s", "备":"b", "复":"f", "外":"w", "多":"d", "大":"dt", "天":"t", "失":"s", "头":"t", "如":"r", "始":"s", "子":"z",
    "字":"z", "存":"c", "学":"x", "守":"s", "完":"w", "官":"g", "定":"d", "实":"s", "客":"k", "害":"h", "家":"j", "容":"r",
    "宽":"k", "密":"m", "对":"d", "导":"d", "封":"f", "射":"sy", "将":"j", "小":"x", "尝":"c", "就":"j", "局":"j", "展":"z",
    "巧":"q", "已":"y", "布":"b", "带":"d", "平":"p", "并":"b", "库":"k", "应":"y", "度":"d", "延":"y", "建":"j", "开":"k",
    "式":"s", "弱":"r", "强":"jq", "当":"d", "录":"l", "影":"y", "往":"w", "径":"j", "待":"d", "律":"l", "微":"w", "必":"b",
    "忆":"y", "志":"z", "快":"k", "念":"n", "态":"t", "思":"s", "性":"x", "总":"z", "恢":"h", "息":"x", "悬":"x", "意":"y",
    "感":"g", "慢":"m", "成":"c", "或":"h", "户":"h", "所":"s", "手":"s", "打":"d", "扫":"s", "扰":"r", "承":"c", "技":"j",
    "折":"sz", "担":"d", "拉":"l", "拒":"j", "拖":"t", "择":"z", "括":"gk", "持":"c", "指":"z", "按":"a", "损":"s", "换":"h",
    "据":"j", "捷":"j", "授":"s", "接":"j", "控":"k", "推":"t", "提":"dt", "搜":"s", "摇":"y", "播":"b", "支":"z", "收":"s",
    "改":"g", "放":"f", "效":"x", "数":"s", "整":"z", "文":"w", "断":"d", "斯":"s", "新":"x", "方":"f", "无":"w", "日":"r",
    "旧":"j", "时":"s", "明":"m", "易":"y", "是":"s", "显":"x", "晓":"x", "普":"p", "景":"jy", "晰":"x", "智":"z", "暂":"z",
    "暖":"n", "曲":"q", "更":"g", "最":"z", "有":"y", "服":"f", "期":"jq", "未":"w", "本":"b", "术":"sz", "机":"j", "权":"q",
    "条":"t", "来":"l", "析":"x", "果":"g", "染":"r", "查":"cz", "标":"b", "样":"y", "格":"g", "框":"k", "桌":"z", "概":"g",
    "模":"m", "次":"c", "款":"k", "歌":"g", "正":"z", "此":"c", "步":"b", "殊":"s", "段":"d", "每":"m", "氛":"f", "永":"y",
    "求":"q", "沉":"c", "没":"m", "法":"f", "活":"h", "流":"l", "测":"c", "济":"j", "浏":"l", "浮":"f", "液":"y", "淡":"d",
    "深":"s", "混":"h", "清":"q", "渡":"d", "温":"w", "渲":"x", "源":"y", "滚":"g", "滤":"l", "点":"d", "爵":"j", "片":"p",
    "版":"b", "牌":"p", "特":"t", "状":"z", "狗":"g", "环":"h", "现":"x", "玻":"b", "理":"l", "璃":"l", "生":"s", "用":"y",
    "由":"y", "电":"d", "画":"h", "留":"l", "登":"d", "的":"d", "益":"y", "盘":"p", "目":"m", "直":"z", "相":"x", "看":"k",
    "知":"z", "码":"m", "砂":"s", "研":"y", "确":"q", "磨":"m", "示":"s", "社":"s", "私":"s", "称":"c", "移":"y", "稳":"w",
    "究":"j", "空":"k", "窗":"c", "立":"l", "站":"z", "端":"d", "第":"d", "等":"d", "签":"q", "类":"l", "糊":"h", "系":"jx",
    "索":"s", "纠":"j", "约":"y", "级":"j", "纷":"f", "线":"x", "细":"x", "终":"z", "经":"j", "结":"j", "络":"l", "绝":"j",
    "统":"t", "绪":"x", "维":"w", "缓":"h", "编":"b", "缘":"y", "缩":"s", "网":"w", "置":"z", "群":"q", "翻":"f", "考":"k",
    "者":"z", "而":"e", "耐":"n", "耳":"e", "聆":"l", "聊":"l", "背":"b", "胶":"j", "能":"n", "自":"z", "舞":"w", "色":"s",
    "节":"j", "范":"f", "荐":"j", "获":"h", "菜":"c", "营":"y", "藏":"cz", "行":"hx", "衔":"x", "衡":"h", "表":"b", "要":"y",
    "观":"g", "规":"g", "视":"s", "览":"l", "觉":"j", "角":"j", "解":"jx", "言":"y", "计":"j", "认":"r", "议":"y", "记":"j",
    "许":"hx", "设":"s", "证":"z", "识":"sz", "词":"c", "译":"y", "试":"s", "话":"h", "语":"y", "请":"q", "调":"dtz", "谢":"x",
    "谱":"p", "负":"f", "责":"z", "败":"b", "账":"z", "质":"z", "费":"f", "赔":"p", "赖":"l", "起":"q", "跃":"y", "跨":"k",
    "路":"l", "跳":"t", "身":"s", "转":"z", "轴":"z", "载":"z", "较":"j", "辑":"j", "输":"s", "边":"b", "达":"d", "迁":"q",
    "过":"g", "运":"y", "返":"f", "这":"z", "进":"j", "连":"l", "迷":"m", "退":"t", "选":"x", "透":"t", "逐":"z", "通":"t",
    "速":"s", "道":"d", "遵":"z", "避":"b", "邀":"y", "部":"b", "配":"p", "酷":"k", "重":"cz", "量":"l", "钥":"y", "钮":"n",
    "链":"l", "键":"j", "镜":"j", "长":"cz", "闭":"b", "问":"w", "间":"j", "附":"f", "际":"j", "降":"jx", "限":"x", "除":"c",
    "险":"x", "随":"s", "隐":"y", "集":"j", "需":"x", "非":"f", "面":"m", "音":"y", "页":"y", "项":"x", "预":"y", "领":"l",
    "频":"bp", "题":"t", "风":"f", "馈":"k", "首":"s", "验":"y", "高":"g", "默":"m",
    "位":"w", "之":"z", "则":"z", "管":"g", "住":"z"
  };

  /* 分值表：数字越大越靠前。改这里必须同步改测试里的期望（测试引用 SCORE 常量，故改数值安全）。 */
  var SCORE = {
    TITLE_EXACT: 100,
    TITLE_PREFIX: 80,
    TITLE_INCLUDE: 60,
    PINYIN_PREFIX: 55,
    PINYIN_INCLUDE: 50,
    GROUP: 40,
    ALIAS: 35,
    TAB: 30,
    DESC: 20
  };

  /* 别名表（最小集）：用户常用说法 → 实际设置项标题片段。
     约束：term 必须能在**至少一端**的设置 DOM 里找到（测试守卫）。
     要加新的别名，在这里加一行即可。 */
  var ALIASES = [
    { alias: '模糊', term: '动态背景' },
    { alias: '音质', term: '酷狗音质' },
    { alias: '清晰', term: '逐字歌词' },
    { alias: '透明', term: '背景样式' },
    { alias: '大小', term: '歌词展示模式' },
    { alias: '键盘', term: '键盘快捷键' },
    { alias: '账号', term: '酷狗账号' },
    { alias: '登录', term: '酷狗账号' },
    { alias: '缓存', term: '歌词缓存' },
    { alias: '会员', term: '概念版 VIP' },
    { alias: '歌词字体', term: '歌词展示模式' },
    { alias: '主题', term: '液态玻璃样式' },
    { alias: '玻璃', term: '液态玻璃样式' },
    { alias: '音效', term: '3D 丽音' },
    { alias: '节奏', term: '歌曲过渡' }
  ];

  /* 空态快捷 chip。渲染前会按当前端实际存在的设置项过滤，
     因此客户端独有项（如「背景样式」）在网页版会被自动剔除，不会成为死链。 */
  var DEFAULT_CHIPS = ['动态背景', '音质', '均衡器', '桌面歌词', '翻译', '逐字歌词', '背景样式'];

  /* 多音字组合上限：防止病态输入（如 8 个三读音字 = 6561 组）拖慢匹配。 */
  var MAX_PINYIN_COMBOS = 64;

  function normalizeQuery(q) {
    if (typeof q !== 'string') return '';
    /* 全角空格 → 半角，再去首尾空白，最后小写 */
    return q.replace(/\u3000/g, ' ').trim().toLowerCase();
  }

  /* 文本 → 所有候选首字母串（多音字笛卡尔积，截断到 MAX_PINYIN_COMBOS）。 */
  function toPinyinInitials(text) {
    if (typeof text !== 'string' || !text) return [];
    var combos = [''];
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      var lower = ch.toLowerCase();
      var cands;
      if (/[a-z0-9]/.test(lower)) {
        cands = [lower];
      } else if (PINYIN_INITIALS[ch]) {
        cands = PINYIN_INITIALS[ch].split('');
      } else {
        /* 未知字符（标点/符号/罕见字）：跳过，不参与拼音串 */
        continue;
      }
      var next = [];
      for (var a = 0; a < combos.length; a++) {
        for (var b = 0; b < cands.length; b++) {
          next.push(combos[a] + cands[b]);
          if (next.length >= MAX_PINYIN_COMBOS) break;
        }
        if (next.length >= MAX_PINYIN_COMBOS) break;
      }
      combos = next;
      if (!combos.length) return [];
    }
    /* 去重并剔除空串 */
    var seen = Object.create(null);
    var out = [];
    for (var k = 0; k < combos.length; k++) {
      if (!combos[k] || seen[combos[k]]) continue;
      seen[combos[k]] = 1;
      out.push(combos[k]);
    }
    return out;
  }

  /* 单个字段的匹配分（0 = 不匹配）。level 用于区分标题类与辅助类。 */
  function scoreText(text, query) {
    if (!text) return 0;
    var hay = String(text).toLowerCase();
    if (hay === query) return SCORE.TITLE_EXACT;
    if (hay.indexOf(query) === 0) return SCORE.TITLE_PREFIX;
    if (hay.indexOf(query) > -1) return SCORE.TITLE_INCLUDE;
    return 0;
  }

  /* 拼音匹配：前缀优先于包含。 */
  function scorePinyin(text, query) {
    if (!text || !query) return 0;
    var combos = toPinyinInitials(text);
    var best = 0;
    for (var i = 0; i < combos.length; i++) {
      if (combos[i].indexOf(query) === 0) return SCORE.PINYIN_PREFIX;
      if (combos[i].indexOf(query) > -1) best = SCORE.PINYIN_INCLUDE;
    }
    return best;
  }

  /* 别名命中：query 是某条别名的前缀或全等 → 该 alias 指向的 term 视为命中。 */
  function scoreAlias(entryText, query) {
    for (var i = 0; i < ALIASES.length; i++) {
      var a = ALIASES[i];
      var al = a.alias.toLowerCase();
      if (al.indexOf(query) === 0 || query.indexOf(al) === 0) {
        /* 只有当该条目的文案确实含 term 时才给分，避免「模糊」命中了所有条目 */
        if (entryText && entryText.indexOf(a.term) > -1) return SCORE.ALIAS;
      }
    }
    return 0;
  }

  function scoreEntry(entry, query) {
    var q = normalizeQuery(query);
    if (!q || !entry) return 0;
    var title = entry.title || '';

    /* 1) 标题：完全相等 / 前缀 / 包含 */
    var s = scoreText(title, q);
    if (s === SCORE.TITLE_EXACT) return s;

    /* 2) 标题拼音 */
    var ps = scorePinyin(title, q);
    if (ps > s) s = ps;
    if (s) return s;

    /* 3) 分组名 */
    var gs = scoreText(entry.group, q) ? SCORE.GROUP : 0;
    if (gs) return gs;

    /* 4) 分页名 */
    var ts = scoreText(entry.tabLabel, q) ? SCORE.TAB : 0;
    if (ts) return ts;

    /* 5) 别名 */
    var as = scoreAlias([title, entry.group, entry.desc].join(' '), q);
    if (as) return as;

    /* 6) 说明 */
    var ds = scoreText(entry.desc, q) ? SCORE.DESC : 0;
    if (ds) return ds;

    return 0;
  }

  /* 过滤 + 稳定降序排序。同分保持入参顺序（显式记 _order，不依赖引擎稳定性）。 */
  function searchIndex(entries, query) {
    var q = normalizeQuery(query);
    if (!q || !Array.isArray(entries)) return [];
    var hits = [];
    for (var i = 0; i < entries.length; i++) {
      var sc = scoreEntry(entries[i], q);
      if (sc > 0) hits.push({ entry: entries[i], score: sc, order: i });
    }
    hits.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return a.order - b.order;
    });
    return hits.map(function (h) { return h.entry; });
  }

  return {
    PINYIN_INITIALS: PINYIN_INITIALS,
    SCORE: SCORE,
    ALIASES: ALIASES,
    DEFAULT_CHIPS: DEFAULT_CHIPS,
    MAX_PINYIN_COMBOS: MAX_PINYIN_COMBOS,
    normalizeQuery: normalizeQuery,
    toPinyinInitials: toPinyinInitials,
    scoreEntry: scoreEntry,
    searchIndex: searchIndex
  };
});
```

- [ ] **Step 4: 运行测试确认通过**

```bash
cd Harmonia
node --test --experimental-test-isolation=none "tests/js/settings-search.test.js"
```

预期：全部 PASS，exit 0。若「词表完整性」用例失败，按打印出的缺失汉字补进 `PINYIN_INITIALS`（多音字查 `pinyin` 包给全部候选）。

- [ ] **Step 5: 跑全套确认未新增失败**

```bash
cd Harmonia
npm run test:js
```

预期：`ℹ tests 231+28 / ℹ pass 230+28 / ℹ fail 1`（唯一失败仍是 `kugou-auth-grade.test.js:209`）。

- [ ] **Step 6: 提交**

```bash
cd E:/DeepseekHarness
git add Harmonia/js/lib/settings-search.js Harmonia/tests/js/settings-search.test.js
git -c core.safecrlf=false commit -m "feat(settings-search): 设置内搜索纯函数库（拼音首字母 + 打分排序）"
```

---

### Task 2: 灵动岛提层（需求 1）

**Files:**
- Modify: `Harmonia/css/settings.css:1`
- Modify: `Harmonia/css/responsive.css`（文件末尾追加）

**Interfaces:**
- Consumes: 无。
- Produces: body class **`settings-panel-open`** —— 后续 Task 3 的 `ssSyncOnSettingsOpen()` 与各打开设置入口要添加/移除它。CSS 规则 `body.settings-panel-open .dynamic-island{z-index:2103 !important}`。

- [ ] **Step 1: 改写 `Harmonia/css/settings.css` 第 1 行**

当前第 1 行开头是：

```
body.settings-modal-open .dynamic-island,body.settings-modal-open .fab-menu{z-index:1999 !important}
```

把这一整段（到 `.modal-title{` 之前）替换为：

```css
/* 2026-10-17：原本这里还有 `body.settings-modal-open .dynamic-island{z-index:1999}`，
   它把灵动岛压到设置遮罩（z-index:2001 + backdrop-filter:blur(8px)，见 css/player.css）之下，
   导致展开态被整块模糊背景吞掉。该规则已移除；提层改由 css/responsive.css 末尾的
   body.settings-panel-open 负责（用专属 class，因为 settings-modal-open 被播放器「更多」
   菜单与酷狗「发现」模态共用，直接改会连带改变那两处叠放关系）。
   此处仅保留 fab 菜单的原有降层，它不在本次需求范围内。 */
body.settings-modal-open .fab-menu{z-index:1999 !important}
```

- [ ] **Step 2: 在 `Harmonia/css/responsive.css` 文件末尾追加**

在文件最后一行（`}` 之后、文件结尾）追加：

```css

/* —— 设置弹窗内灵动岛提层（2026-10-17）——
   设置遮罩 `.settings-modal-overlay` 是 z-index:2001 + backdrop-filter:blur(8px)
   （见 css/player.css），灵动岛基础层 z-index:2102（css/base.css）。若不提层，
   设置一打开、岛展开就被整块模糊背景遮住（用户反馈的实际现象）。

   为什么用独立 body class：`settings-modal-open` 被播放器「更多」菜单
   （openPlayerTabs / openPlayerContent）与酷狗「发现」模态（openDiscoveryModal）共用，
   改它的层级会连带改变那两处叠放关系。

   为什么写在 responsive.css 末尾：本文件在 main.html 中最后加载；上文
   `body.mobile-lyrics-fullscreen .dynamic-island`（z-index:1001!important）与
   `body.sidebar-open .dynamic-island`（≤768px，z-index:1001）与本规则同量级，
   靠"同特异性 + 后加载"稳定胜出，无需堆 :not() 或叠 !important。 */
body.settings-panel-open .dynamic-island{z-index:2103 !important}
```

- [ ] **Step 3: 手动验证层级数值关系**

```bash
cd E:/DeepseekHarness/Harmonia
node -e "const fs=require('fs');const r=fs.readFileSync('css/responsive.css','utf8');const p=fs.readFileSync('css/player.css','utf8');const n=/body\.settings-panel-open \.dynamic-island\{z-index:(\d+)/.exec(r);const m=/\.settings-modal-overlay\{[^}]*z-index:(\d+)/.exec(p);if(!n||!m){console.error('规则未找到',!!n,!!m);process.exit(1);}console.log('island z='+n[1]+' overlay z='+m[1]+' 提层成立='+(+n[1]>+m[1]));if(!(+n[1]>+m[1]))process.exit(1);"
```

预期输出：`island z=2103 overlay z=2001 提层成立=true`，exit 0。

- [ ] **Step 4: 提交**

```bash
cd E:/DeepseekHarness
git add Harmonia/css/settings.css Harmonia/css/responsive.css
git -c core.safecrlf=false commit -m "fix(island): 设置打开时灵动岛提到模糊遮罩之上（z-index 2103）"
```

---

### Task 3: main.js 的 `ss*` 区段（索引 / 搜索 / 跳转 / 开关）

**Files:**
- Modify: `Harmonia/js/main.js`（新增区段 + 9 处接线）
- Modify: `Harmonia/main.html`（引入库 + 开关 DOM）
- Modify: `Harmonia/css/layout.css`（徽标 + 高亮动画）

**Interfaces:**
- Consumes: `window.HarmoniaSettingsSearch`（Task 1 的 `searchIndex` / `DEFAULT_CHIPS` / `ALIASES`）；body class `settings-panel-open`（Task 2）。
- Produces（供 Task 4 的双源守卫断言）：
  - 区段起止标记：`/* ================= 设置内搜索（Settings Search，ss 前缀） =================` 与 `/* ================= 设置内搜索结束 =================`（两者都必须是**整行且行首无缩进**）
  - 函数：`ssIsEnabled`、`ssIsActive`、`ssBuildIndex`、`ssDirectText`、`ssFindEntry`、`ssHasEntryFor`、`ssRenderEmptyState`、`ssSearch`、`ssRenderResults`、`ssJumpTo`、`ssRunSearch`、`ssSyncOnSettingsOpen`
  - 常量：`ISLAND_SETTINGS_SEARCH_KEY = 'islandSettingsSearchEnabled'`
  - 模块级：`let ssSettingsIndex = [];`
  - DOM id：`islandSettingsSearchToggle`
  - CSS 类：`.island-setting-item`、`.island-setting-badge`、`.setting-item-flash`

- [ ] **Step 1: `Harmonia/main.html` 引入纯函数库**

在第 1257 行 `<script src="js/lib/pure.js?v=3"></script>` **之后**插入一行：

```html
<!-- 设置内搜索纯函数库（非 defer：main.js 是 defer，本文件须先执行完；与 pure.js 同理） -->
<script src="js/lib/settings-search.js?v=1"></script>
```

- [ ] **Step 2: `Harmonia/main.html` 新增开关 DOM**

在视觉页「歌曲过渡动画」那个 `setting-item` 结束的 `</div>`（当前第 325 行）之后、`<div class="setting-item">`（专辑图缩放，第 326 行）之前插入：

```html
          <div class="setting-item">
            <div class="item-info">
              <div class="item-label">灵动岛内搜索设置项</div>
              <div class="item-desc">在设置窗口内展开灵动岛搜索时，搜索设置功能而非歌曲；点击结果直达对应设置项。</div>
            </div>
            <label class="switch"><input type="checkbox" id="islandSettingsSearchToggle" aria-label="灵动岛内搜索设置项"><span class="slider"></span></label>
          </div>
```

- [ ] **Step 3: 在 `Harmonia/css/layout.css` 末尾追加样式**

```css

/* 设置内搜索结果的分页徽标（结果条目复用 .island-result-item 全部视觉，只补标签） */
.island-setting-badge{display:inline-flex;align-items:center;padding:1px 7px;border-radius:999px;
  font-size:10px;font-weight:600;letter-spacing:.1px;line-height:1.5;white-space:nowrap;flex-shrink:0;
  color:#7bb8ff;background:rgba(0,122,255,.12);border:1px solid rgba(82,169,255,.2)}
.island-setting-badge.group{color:#b9a6ff;background:rgba(120,90,255,.12);border-color:rgba(150,120,255,.22)}

/* 跳转后的定位高亮：描边 + 底色脉冲，1.6s 内自然消退（纯视觉提示，不改变布局） */
@keyframes settingItemFlash{
  0%{box-shadow:inset 0 0 0 1px rgba(255,45,85,0),0 0 0 0 rgba(255,45,85,0);background-color:rgba(255,45,85,0)}
  18%{box-shadow:inset 0 0 0 1px rgba(255,45,85,.55),0 0 0 3px rgba(255,45,85,.12);background-color:rgba(255,45,85,.10)}
  100%{box-shadow:inset 0 0 0 1px rgba(255,45,85,0),0 0 0 0 rgba(255,45,85,0);background-color:rgba(255,45,85,0)}
}
.setting-item.setting-item-flash{animation:settingItemFlash 1.6s cubic-bezier(.32,.72,0,1) 1}
@media (prefers-reduced-motion:reduce){
  .setting-item.setting-item-flash{animation:none;box-shadow:inset 0 0 0 1px rgba(255,45,85,.6)}
}
```

- [ ] **Step 4: 在 `Harmonia/js/main.js` 的常量区新增 key**

在 `const TRACK_TRANSITION_KEY = 'trackTransitionEnabled';`（当前第 512 行）之后插入：

```js
/* 设置内搜索开关：默认开启（只有明确写入 'false' 才算关闭） */
const ISLAND_SETTINGS_SEARCH_KEY = 'islandSettingsSearchEnabled';
```

- [ ] **Step 5: 在 `Harmonia/js/main.js` 文件末尾追加 `ss*` 区段**

在文件最后一行 `bootstrapSpatial3dPersistence();` **之后**追加（整整两行标记必须是行首无缩进）：

```js

/* ================= 设置内搜索（Settings Search，ss 前缀） ================= */
/* 需求：设置窗口打开时，灵动岛内搜索检索「设置项」而不是歌曲；点击结果跳到对应设置分页
   并定位高亮。开关：设置→视觉→「灵动岛内搜索设置项」，默认开。

   设计要点（详见 docs/superpowers/specs/2026-10-17-island-settings-search-design.md）：
   1. 索引从 DOM 实时生成，不手写目录 —— 双源（网页版/客户端）设置项本就有差异，
      手写目录必然漂移。
   2. 本地搜索不调用 startRequest/endRequest（无网络请求），也不调用 showError
      （它会收起灵动岛）。
   3. 点击分流放在 ensureSearchResultsDelegation 的最前面，早于歌曲索引取值，
      杜绝误触发 playTrack。

   ⚠️ 本区段在双源之间必须逐字节一致（由 HarmoniaApp/tests/settings-island-search.test.js 守卫）。
*/
let ssSettingsIndex = [];

function ssIsEnabled() {
  try { return localStorage.getItem(ISLAND_SETTINGS_SEARCH_KEY) !== 'false'; } catch (_) { return true; }
}

/* 模式判定唯一入口：开关开 + 设置真的打开。所有分支都调它，不各自判断。 */
function ssIsActive() {
  return ssIsEnabled() && !!(settingsModalOverlay && settingsModalOverlay.classList.contains('active'));
}

/* 取元素自身的直接文本（剥离嵌套 span，如「流动速度 <span>1.0×</span>」只取「流动速度」） */
function ssDirectText(el) {
  if (!el) return '';
  let out = '';
  for (let i = 0; i < el.childNodes.length; i++) {
    const n = el.childNodes[i];
    if (n.nodeType === 3) out += n.nodeValue;
  }
  return out.replace(/\s+/g, ' ').trim();
}

/* 扫描设置 DOM 建索引。每次打开设置时重建（48 个 setting-item，< 1ms）。 */
function ssBuildIndex() {
  const list = [];
  const seen = Object.create(null);
  const panels = document.querySelectorAll('.settings-tab-content[data-tab]');
  panels.forEach((panel) => {
    const tab = panel.dataset.tab;
    const nav = document.querySelector('.settings-nav .nav-item[data-tab="' + tab + '"]');
    const tabLabel = nav ? (nav.textContent || '').replace(/\s+/g, ' ').trim() : tab;
    let itemCount = 0;
    panel.querySelectorAll('.setting-item').forEach((item) => {
      const labelEl = item.querySelector('.item-label');
      const groupEl = (() => {
        let p = item.parentElement;
        while (p && p !== panel) {
          if (p.classList && p.classList.contains('settings-group')) return p.querySelector('.group-title');
          p = p.parentElement;
        }
        return null;
      })();
      const group = groupEl ? (groupEl.textContent || '').replace(/\s+/g, ' ').trim() : tabLabel;
      const descParts = [];
      item.querySelectorAll('.item-desc').forEach((d) => {
        const t = (d.textContent || '').replace(/\s+/g, ' ').trim();
        if (t) descParts.push(t);
      });
      const title = labelEl ? ssDirectText(labelEl) : group;
      const key = tab + '|' + group + '|' + title + '|' + list.length;
      if (seen[key]) return;
      seen[key] = 1;
      itemCount++;
      list.push({ key: key, tab: tab, tabLabel: tabLabel, group: group, title: title, desc: descParts.join(' '), anchor: item });
    });
    /* 没有任何 setting-item 的分页（统计/更新日志/关于）：补一条分页级条目，
       保证搜「日志」「统计」也能跳过去。 */
    if (itemCount === 0) {
      list.push({
        key: tab + '|' + tabLabel + '||page',
        tab: tab, tabLabel: tabLabel, group: tabLabel,
        title: tabLabel, desc: '', anchor: panel
      });
    }
  });
  ssSettingsIndex = list;
}

function ssFindEntry(key) {
  for (let i = 0; i < ssSettingsIndex.length; i++) {
    if (ssSettingsIndex[i].key === key) return ssSettingsIndex[i];
  }
  return null;
}

/* chip 过滤：该词能否命中至少一条设置项（双源设置项不同，避免死链） */
function ssHasEntryFor(word) {
  if (!window.HarmoniaSettingsSearch) return false;
  return window.HarmoniaSettingsSearch.searchIndex(ssSettingsIndex, word).length > 0;
}

/* 设置模式空态：常用设置 chip（不拉酷狗热搜，那是歌曲维度） */
function ssRenderEmptyState() {
  if (!window.HarmoniaSettingsSearch) return;
  const chips = window.HarmoniaSettingsSearch.DEFAULT_CHIPS.filter((w) => ssHasEntryFor(w));
  let html = '<div class="island-empty">' +
    '<i class="fas fa-sliders"></i>' +
    '<div class="island-empty-text">搜索设置项</div>';
  if (chips.length) {
    html += '<div class="island-hot">' + chips.map((w) =>
      '<button class="island-hot-chip" type="button" data-ss-chip="' + escapeHtml(w) + '">' + escapeHtml(w) + '</button>'
    ).join('') + '</div>';
  }
  html += '</div>';
  searchResults.innerHTML = html;
  pagination.style.display = 'none';
  searchResults.querySelectorAll('[data-ss-chip]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const word = btn.getAttribute('data-ss-chip') || '';
      if (searchInput) searchInput.value = word;
      ssSearch(word);
    });
  });
}

function ssRenderResults(list) {
  if (!list.length) {
    searchResults.innerHTML = '<div class="island-empty">' +
      '<i class="fas fa-sliders"></i>' +
      '<div class="island-empty-text">没有匹配的设置项<br>试试「动态背景」「音质」「歌词」</div>' +
      '</div>';
    pagination.style.display = 'none';
    return;
  }
  const frag = document.createDocumentFragment();
  list.forEach((entry) => {
    const item = document.createElement('div');
    item.className = 'island-result-item island-setting-item';
    item.dataset.settingKey = entry.key;
    const badgeClass = entry.anchor && entry.anchor.classList && entry.anchor.classList.contains('settings-tab-content')
      ? 'island-setting-badge group' : 'island-setting-badge';
    const desc = (entry.desc || entry.group || '').slice(0, 60);
    item.innerHTML =
      '<div class="island-result-info">' +
        '<div class="island-result-title-row">' +
          '<div class="island-result-title">' + escapeHtml(entry.title) + '</div>' +
          '<span class="' + badgeClass + '">' + escapeHtml(entry.tabLabel) + '</span>' +
        '</div>' +
        '<div class="island-result-artist">' + escapeHtml(desc) + '</div>' +
      '</div>' +
      '<div class="island-result-actions"><i class="fas fa-arrow-right"></i></div>';
    frag.appendChild(item);
  });
  searchResults.innerHTML = '';
  searchResults.appendChild(frag);
  pagination.style.display = 'none';
}

/* 本地搜索：不触发请求状态、不收起岛、不用 showError */
function ssSearch(query) {
  const q = (query || '').trim();
  if (!q) { ssRenderEmptyState(); return; }
  if (!window.HarmoniaSettingsSearch) {
    /* 库未加载（文件缺失/404）时给出可诊断的空态，而不是抛错 */
    searchResults.innerHTML = '<div class="island-empty">' +
      '<i class="fas fa-sliders"></i>' +
      '<div class="island-empty-text">设置搜索不可用（settings-search.js 未加载）</div></div>';
    return;
  }
  ssRenderResults(window.HarmoniaSettingsSearch.searchIndex(ssSettingsIndex, q));
}

/* 跳转：切分页 → 双 rAF 等布局 → 滚动 + 高亮 → 收起岛 */
function ssJumpTo(key) {
  const entry = ssFindEntry(key);
  if (!entry) return;
  const nav = document.querySelector('.settings-nav .nav-item[data-tab="' + entry.tab + '"]');
  if (nav) nav.click();
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const anchor = entry.anchor;
    if (!anchor || !anchor.isConnected) return;
    try { anchor.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) { anchor.scrollIntoView(); }
    anchor.classList.add('setting-item-flash');
    setTimeout(() => { try { anchor.classList.remove('setting-item-flash'); } catch (_) {} }, 1700);
  }));
  if (isDynamicIslandExpanded) toggleDynamicIsland();
}

/* 统一搜索分发：设置模式走本地检索，否则维持原有歌曲搜索 */
function ssRunSearch() {
  const q = (searchInput && searchInput.value ? searchInput.value : '').trim();
  if (!q) return;
  if (ssIsActive()) { ssSearch(q); return; }
  searchMusic(q, 1);
}

/* 打开设置时的同步：建索引；若岛已展开则丢弃歌曲结果、切成设置模式空态 */
function ssSyncOnSettingsOpen() {
  ssBuildIndex();
  if (ssIsActive() && isDynamicIslandExpanded) {
    if (searchInput) searchInput.value = '';
    ssRenderEmptyState();
    pagination.style.display = 'none';
  }
}

/* 开关接线（loadVisualSettings 只负责回填 checked） */
(function initIslandSettingsSearchToggle() {
  const el = document.getElementById('islandSettingsSearchToggle');
  if (!el) return;
  el.checked = ssIsEnabled();
  el.addEventListener('change', function () {
    try {
      localStorage.setItem(ISLAND_SETTINGS_SEARCH_KEY, this.checked ? 'true' : 'false');
    } catch (_) {}
    showDynamicIslandToast(this.checked ? '已开启：灵动岛内搜索设置项' : '已关闭：灵动岛内搜索设置项', 2000);
    if (!this.checked && ssIsActive()) {
      /* 立即失效：残留的设置结果换成中性空态（不还原热搜，避免无谓网络请求） */
      searchResults.innerHTML = '<div class="island-empty">' +
        '<i class="fas fa-music"></i>' +
        '<div class="island-empty-text">搜索你喜欢的音乐</div></div>';
      pagination.style.display = 'none';
    }
  });
})();

/* init() 里预热一次索引：避免「第一次打开设置后立刻搜索」时索引还是空的。 */
ssBuildIndex();
/* ================= 设置内搜索结束 ================= */
```

- [ ] **Step 6: 接线 1 —— 搜索分发（2 处）**

把（当前第 8874 行）：

```js
searchButton.addEventListener('click', () => searchMusic(searchInput.value.trim()));
```

改为：

```js
searchButton.addEventListener('click', () => ssRunSearch());
```

把（当前第 8876 行）：

```js
if (e.key === 'Enter' && !e.isComposing) searchMusic(searchInput.value.trim());
```

改为：

```js
if (e.key === 'Enter' && !e.isComposing) ssRunSearch();
```

- [ ] **Step 7: 接线 2 —— 结果点击分流**

在 `ensureSearchResultsDelegation()`（当前第 8039 行起）里，把：

```js
searchResults.addEventListener('click', (e) => {
const actionBtn = e.target.closest('.island-result-action');
```

改为：

```js
searchResults.addEventListener('click', (e) => {
/* 设置内搜索结果：走跳转，绝不进入歌曲索引取值（否则会误触发 playTrack） */
const ssItem = e.target.closest('.island-setting-item');
if (ssItem && searchResults.contains(ssItem)) {
e.stopPropagation();
ssJumpTo(ssItem.dataset.settingKey);
return;
}
const actionBtn = e.target.closest('.island-result-action');
```

- [ ] **Step 8: 接线 3 —— `startRequest()` 不再强行收岛**

在 `startRequest()`（当前第 3005 行）把：

```js
if (dynamicIsland.classList.contains('expanded')) {
```

改为：

```js
/* 设置内搜索模式：用户正在岛内输入，后台请求不得强行收岛（本地搜索无请求，
   但页面其他后台请求仍可能触发此处）。 */
if (dynamicIsland.classList.contains('expanded') && !ssIsActive()) {
```

- [ ] **Step 9: 接线 4 —— 打开设置的 4 处 + 关闭 1 处**

对以下 4 处，在 `document.body.classList.add('settings-modal-open');` **之后**各插入一行 `document.body.classList.add('settings-panel-open');`，并再插入一行 `ssSyncOnSettingsOpen();`：

| 行号 | 所在函数 |
|---|---|
| 8766 | `settingsToggle` 点击回调 |
| 1887 | `promptKugouRelogin()` |
| 12178 | `triggerKugouReLogin` 路径（`kugouToken=''` 之后那段） |
| 15407 | `showShortcutsHelp()` 条件分支内 |

即每处形如：

```js
document.body.classList.add('settings-modal-open');
document.body.classList.add('settings-panel-open');
ssSyncOnSettingsOpen();
```

在 `closeSettingsModal()`（当前第 8759–8763 行）：

```js
function closeSettingsModal() {
settingsModalOverlay.classList.remove('active');
document.body.classList.remove('settings-modal-open');
stopKugouQrPolling();
}
```

改为：

```js
function closeSettingsModal() {
settingsModalOverlay.classList.remove('active');
document.body.classList.remove('settings-modal-open');
document.body.classList.remove('settings-panel-open');
stopKugouQrPolling();
}
```

> 注意：`ssSyncOnSettingsOpen()` 必须在 `classList.add('active')` **和** `settings-panel-open` 都加完之后调用（`ssIsActive()` 依赖前者）。

- [ ] **Step 10: 语法与行为自检**

```bash
cd E:/DeepseekHarness/Harmonia
node --check js/lib/settings-search.js
node --check js/main.js
node -e "const fs=require('fs');const s=fs.readFileSync('js/main.js','utf8');const i=s.indexOf('/* ================= 设置内搜索（Settings Search，ss 前缀） =================');const j=s.indexOf('/* ================= 设置内搜索结束 =================');if(i<0||j<0||j<i){console.error('区段标记缺失',i,j);process.exit(1);}console.log('区段字符数='+(j-i));for(const f of ['ssRunSearch','ssIsActive','ssBuildIndex','ssFindEntry','ssHasEntryFor','ssRenderEmptyState','ssSearch','ssRenderResults','ssJumpTo','ssSyncOnSettingsOpen','ISLAND_SETTINGS_SEARCH_KEY']){const n=(s.split(f).length-1);console.log(f+' => '+n);if(!n)process.exit(1);}"
```

预期：`node --check` 两个文件都 exit 0；区段字符数 > 6000；每个符号出现次数 ≥ 1。

- [ ] **Step 11: 跑网页版测试确认未回归**

```bash
cd E:/DeepseekHarness/Harmonia
npm run test:js
```

预期：`ℹ fail 1`（仍是 `kugou-auth-grade.test.js:209`），无新增失败。

- [ ] **Step 12: 提交**

```bash
cd E:/DeepseekHarness
git add Harmonia/js/main.js Harmonia/main.html Harmonia/css/layout.css
git -c core.safecrlf=false commit -m "feat(island): 设置窗口内灵动岛搜索设置项并跳转定位"
```

---

### Task 4: 双源同步 + 守卫测试 + 产物重建

**Files:**
- Create: `HarmoniaApp/网页源码/js/lib/settings-search.js`（从网页版复制，逐字节一致）
- Modify: `HarmoniaApp/网页源码/js/main.js`、`HarmoniaApp/网页源码/main.html`、`HarmoniaApp/网页源码/css/settings.css`、`HarmoniaApp/网页源码/css/responsive.css`、`HarmoniaApp/网页源码/css/layout.css`
- Create: `HarmoniaApp/tests/settings-island-search.test.js`
- Modify: `HarmoniaApp/网页源码/scripts/prepare.mjs`
- Modify: `HarmoniaApp/tests/package.json`

**Interfaces:**
- Consumes: Task 1/2/3 的全部产出。
- Produces: 双源一致 + 构建产物最新。

- [ ] **Step 1: 复制纯函数库（逐字节）**

```bash
cd E:/DeepseekHarness
cp Harmonia/js/lib/settings-search.js HarmoniaApp/网页源码/js/lib/settings-search.js
node -e "const fs=require('fs'),c=require('crypto');const h=f=>c.createHash('sha256').update(fs.readFileSync(f)).digest('hex');const a=h('Harmonia/js/lib/settings-search.js'),b=h('HarmoniaApp/网页源码/js/lib/settings-search.js');console.log(a===b?'一致 '+a.slice(0,12):'不一致');process.exit(a===b?0:1);"
```

- [ ] **Step 2: 客户端 `main.js` 常量区新增 key**

在 `HarmoniaApp/网页源码/js/main.js` 的 `const TRACK_TRANSITION_KEY = 'trackTransitionEnabled';`（当前第 522 行）之后插入：

```js
/* 设置内搜索开关：默认开启（只有明确写入 'false' 才算关闭） */
const ISLAND_SETTINGS_SEARCH_KEY = 'islandSettingsSearchEnabled';
```

- [ ] **Step 3: 客户端 `main.js` 追加 `ss*` 区段**

把 Task 3 Step 5 中 `/* ================= 设置内搜索（Settings Search，ss 前缀） ================= */` 到 `/* ================= 设置内搜索结束 ================= */` 的**整段**（含两行标记）原样追加到客户端 `main.js` 文件末尾 `bootstrapSpatial3dPersistence();` 之后。

用脚本复制以保证逐字节一致：

```bash
cd E:/DeepseekHarness
node -e "
const fs=require('fs');
const START='/* ================= 设置内搜索（Settings Search，ss 前缀） =================';
const END='/* ================= 设置内搜索结束 ================= */';
const web=fs.readFileSync('Harmonia/js/main.js','utf8');
const i=web.indexOf(START), j=web.indexOf(END);
if(i<0||j<0) throw new Error('web 区段标记缺失');
const block=web.slice(i, j+END.length);
const cliPath='HarmoniaApp/网页源码/js/main.js';
let cli=fs.readFileSync(cliPath,'utf8');
if(cli.indexOf(START)>-1) throw new Error('客户端已存在区段，勿重复追加');
if(!cli.endsWith('\n')) cli+='\n';
cli+='\n'+block+'\n';
fs.writeFileSync(cliPath, cli, 'utf8');
console.log('已追加区段', block.length, '字符');
"
```

- [ ] **Step 4: 客户端 `main.js` 的 6 处接线**

与 Task 3 Step 6–9 完全对应，但行号不同：

| 改动 | 客户端当前行 |
|---|---|
| `searchButton` 回调 → `ssRunSearch()` | 10034 |
| Enter 分支 → `ssRunSearch()` | 10036 |
| `ensureSearchResultsDelegation` 加分流 | 9225（`searchResults.addEventListener('click', (e) => {` 之后） |
| `startRequest()` 收岛加 `&& !ssIsActive()` | 3981 |
| 打开设置 4 处各加 2 行 | 2842、9926、13360、16614 |
| `closeSettingsModal()` 加移除 | 9920–9922 |

代码文本与 Task 3 完全相同。

- [ ] **Step 5: 客户端 `main.html` 引入库 + 开关 DOM**

在 `HarmoniaApp/网页源码/main.html` 第 1249 行 `<script src="js/lib/pure.js?v=3"></script>` **之后**插入：

```html
<!-- 设置内搜索纯函数库（非 defer：main.js 是 defer，本文件须先执行完；与 pure.js 同理） -->
<script src="js/lib/settings-search.js?v=1"></script>
```

开关 DOM 插在视觉页「歌曲过渡动画」`setting-item` 的 `</div>`（当前第 312 行）之后：

```html
          <div class="setting-item">
            <div class="item-info">
              <div class="item-label">灵动岛内搜索设置项</div>
              <div class="item-desc">在设置窗口内展开灵动岛搜索时，搜索设置功能而非歌曲；点击结果直达对应设置项。</div>
            </div>
            <label class="switch"><input type="checkbox" id="islandSettingsSearchToggle" aria-label="灵动岛内搜索设置项"><span class="slider"></span></label>
          </div>
```

- [ ] **Step 6: 客户端 CSS 三处**

- `HarmoniaApp/网页源码/css/settings.css`：与 Task 2 Step 1 **完全相同**（两侧此文件当前字节一致）。
- `HarmoniaApp/网页源码/css/layout.css`：与 Task 3 Step 3 **完全相同**（追加同样文本）。
- `HarmoniaApp/网页源码/css/responsive.css`：**不要复制文件**，只在文件末尾追加 Task 2 Step 2 的那段（含注释）。

- [ ] **Step 7: 写守卫测试**

创建 `HarmoniaApp/tests/settings-island-search.test.js`：

```js
'use strict';
// 设置内搜索 + 灵动岛提层的双源/接线守卫。
//
// 背景：本项目有两份源（Harmonia/ 网页版、网页源码/ 客户端），main.js 已整体分叉，
// 但本功能新增的 ss* 区段必须两侧逐字节一致；CSS 层级修复也必须在两侧都落地。
// 另外锁死「提层数值 > 遮罩数值」这一行为契约，防止有人改数值把 bug 放回来。
//
// 运行: node --test tests/settings-island-search.test.js
const fs = require('fs');
const path = require('path');

const appRoot = path.join(__dirname, '..');
const repoRoot = path.join(appRoot, '..');
const webDir = path.join(repoRoot, 'Harmonia');
const cliDir = path.join(appRoot, '网页源码');

let passed = 0, failed = 0;
function ok(cond, name, detail) {
  if (cond) { passed++; console.log('PASS: ' + name); }
  else { failed++; console.log('FAIL: ' + name + (detail ? ' —— ' + detail : '')); }
}
function read(p) { return fs.readFileSync(p, 'utf8'); }

const START = '/* ================= 设置内搜索（Settings Search，ss 前缀） =================';
const END = '/* ================= 设置内搜索结束 ================= */';

function regionOf(label, file) {
  const lines = read(file).split(/\r?\n/);
  const s = [], e = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith(START)) s.push(i);
    if (lines[i] === END) e.push(i);
  }
  ok(s.length === 1, '[' + label + '] 区段起点标记唯一', '命中 ' + s.length);
  ok(e.length === 1, '[' + label + '] 区段终点标记唯一', '命中 ' + e.length);
  if (s.length !== 1 || e.length !== 1) return null;
  ok(e[0] > s[0] && e[0] - s[0] > 100, '[' + label + '] 区段长度合理', (e[0] - s[0]) + ' 行');
  return lines.slice(s[0], e[0] + 1);
}

/* 1) 双源纯函数库逐字节一致 + 导出符号 */
{
  const a = read(path.join(webDir, 'js', 'lib', 'settings-search.js'));
  const b = read(path.join(cliDir, 'js', 'lib', 'settings-search.js'));
  ok(a === b, '双源 settings-search.js 逐字节一致', a === b ? '' : '请先同步两侧');
  const lib = require(path.join(webDir, 'js', 'lib', 'settings-search.js'));
  ['searchIndex', 'toPinyinInitials', 'scoreEntry', 'normalizeQuery', 'PINYIN_INITIALS', 'DEFAULT_CHIPS', 'ALIASES', 'SCORE']
    .forEach((sym) => ok(lib[sym] !== undefined, 'settings-search.js 导出 ' + sym));
  ok(typeof lib.searchIndex === 'function', 'searchIndex 是函数');
  ok(lib.searchIndex([{ title: '动态背景', tab: 'visual', tabLabel: '视觉', group: '', desc: '' }], '动态背景').length === 1,
    'searchIndex 行为抽查（动态背景可命中）');
}

/* 2) 双源 main.js 的 ss* 区段逐字节一致 + 接线存在 */
{
  const web = regionOf('web-src', path.join(webDir, 'js', 'main.js'));
  const cli = regionOf('client-src', path.join(cliDir, 'js', 'main.js'));
  if (web && cli) {
    const a = web.join('\n'), b = cli.join('\n');
    ok(web.length === cli.length, '双源 ss* 区段行数一致', web.length + ' vs ' + cli.length);
    ok(a === b, '双源 ss* 区段逐字节一致', a === b ? '' : 'diff 后同步两侧');
  }
  const webSrc = read(path.join(webDir, 'js', 'main.js'));
  const cliSrc = read(path.join(cliDir, 'js', 'main.js'));
  [[webSrc, 'web-src'], [cliSrc, 'client-src']].forEach(([src, label]) => {
    ok(/function ssRunSearch\s*\(/.test(src), '[' + label + '] 定义 ssRunSearch');
    ok(/function ssIsActive\s*\(/.test(src), '[' + label + '] 定义 ssIsActive');
    ok((src.match(/ssRunSearch\(\)/g) || []).length >= 2, '[' + label + '] ssRunSearch 接入搜索入口（≥2）',
      String((src.match(/ssRunSearch\(\)/g) || []).length));
    ok(src.indexOf('island-setting-item') > -1, '[' + label + '] 结果点击分流存在');
    ok(src.indexOf('!ssIsActive()') > -1, '[' + label + '] startRequest 收岛已加设置模式白名单');
    ok((src.match(/settings-panel-open/g) || []).length >= 5,
      '[' + label + '] settings-panel-open 添加 4 处 + 移除 1 处',
      String((src.match(/settings-panel-open/g) || []).length));
    ok((src.match(/ssSyncOnSettingsOpen\(\)/g) || []).length >= 4,
      '[' + label + '] 打开设置同步接入 4 处',
      String((src.match(/ssSyncOnSettingsOpen\(\)/g) || []).length));
    ok(src.indexOf("ISLAND_SETTINGS_SEARCH_KEY = 'islandSettingsSearchEnabled'") > -1,
      '[' + label + '] 开关 key 已定义');
  });
}

/* 3) 双源 main.html：库引用 + 开关 DOM */
{
  [[path.join(webDir, 'main.html'), 'web-src'], [path.join(cliDir, 'main.html'), 'client-src']].forEach(([f, label]) => {
    const h = read(f);
    ok(h.indexOf('js/lib/settings-search.js') > -1, '[' + label + '] 引入 settings-search.js');
    ok(h.indexOf('id="islandSettingsSearchToggle"') > -1, '[' + label + '] 存在开关 input');
    ok(h.indexOf('灵动岛内搜索设置项') > -1, '[' + label + '] 开关文案存在');
  });
}

/* 4) 双源 CSS：一致类文件逐字节比对 */
{
  ['css/settings.css', 'css/layout.css', 'css/discovery.css'].forEach((rel) => {
    const a = read(path.join(webDir, rel)), b = read(path.join(cliDir, rel));
    ok(a === b, '双源 ' + rel + ' 逐字节一致', a === b ? '' : '请同步两侧');
  });
}

/* 5) 层级契约：settings-panel-open 的 z-index 必须 > 设置遮罩的 z-index（两侧都要满足） */
{
  [[path.join(webDir, 'css'), 'web-src'], [path.join(cliDir, 'css'), 'client-src']].forEach(([cssDir, label]) => {
    const resp = read(path.join(cssDir, 'responsive.css'));
    const play = read(path.join(cssDir, 'player.css'));
    const set = read(path.join(cssDir, 'settings.css'));
    const n = /body\.settings-panel-open \.dynamic-island\{z-index:(\d+)/.exec(resp);
    const m = /\.settings-modal-overlay\{[^}]*?z-index:(\d+)/.exec(play);
    ok(!!n, '[' + label + '] responsive.css 含 settings-panel-open 提层规则');
    ok(!!m, '[' + label + '] player.css 含 settings-modal-overlay 的 z-index');
    if (n && m) {
      ok(Number(n[1]) > Number(m[1]),
        '[' + label + '] 提层数值 > 遮罩数值',
        'island=' + n[1] + ' overlay=' + m[1]);
      ok(Number(n[1]) === 2103, '[' + label + '] 提层值为 2103', n[1]);
    }
    ok(!/body\.settings-modal-open \.dynamic-island\{z-index:1999/.test(set),
      '[' + label + '] settings.css 不再把灵动岛压到 1999（旧 bug 根因）');
    ok(/body\.settings-modal-open \.fab-menu\{z-index:1999/.test(set),
      '[' + label + '] settings.css 保留 fab 菜单降层（不动无关行为）');
  });
}

/* 6) 高亮动画与徽标样式两侧都有 */
{
  [[path.join(webDir, 'css', 'layout.css'), 'web-src'], [path.join(cliDir, 'css', 'layout.css'), 'client-src']].forEach(([f, label]) => {
    const css = read(f);
    ok(css.indexOf('.island-setting-badge') > -1, '[' + label + '] layout.css 含徽标样式');
    ok(css.indexOf('settingItemFlash') > -1, '[' + label + '] layout.css 含高亮动画');
    ok(css.indexOf('prefers-reduced-motion') > -1, '[' + label + '] 高亮尊重 prefers-reduced-motion');
  });
}

/* 7) 产物守卫（未构建则跳过，不误报） */
{
  const artifacts = [
    ['desktop/web', path.join(appRoot, '源码', 'desktop', 'web')],
    ['mobile/www', path.join(appRoot, '源码', 'mobile', 'www')]
  ];
  for (const [label, dir] of artifacts) {
    if (!fs.existsSync(dir)) { console.log('SKIP: [' + label + '] 未构建'); continue; }
    ok(fs.existsSync(path.join(dir, 'js', 'lib', 'settings-search.js')), '[' + label + '] 产物含 settings-search.js');
    const mj = read(path.join(dir, 'js', 'main.js'));
    ok(mj.indexOf('ssRunSearch') > -1, '[' + label + '] 产物 main.js 含 ss* 区段');
    const resp = read(path.join(dir, 'css', 'responsive.css'));
    ok(resp.indexOf('settings-panel-open') > -1, '[' + label + '] 产物 responsive.css 含提层规则');
  }
}

console.log('\n合计: ' + passed + ' 通过, ' + failed + ' 失败');
if (failed) throw new Error('settings-island-search: ' + failed + ' 项断言失败');
```

- [ ] **Step 8: 登记测试到 `package.json`**

把 `HarmoniaApp/tests/package.json` 的 `test` 脚本末尾追加 ` settings-island-search.test.js`（放在 `translation-hardening.test.js` 之后）。

- [ ] **Step 9: 扩展 `prepare.mjs` 双源校验**

在 `HarmoniaApp/网页源码/scripts/prepare.mjs` 的 `verifyPureSourceSync()` 函数之后、`verifyFontSubset()` 之前插入：

```js
// S1 扩展：设置内搜索纯函数库同 pure.js 一样要求双源逐字节一致。
// 该文件包含 536 字拼音表，任何一侧单独改动都会造成匹配行为不一致（且不报错），
// 必须在构建期显式失败。
(function verifySettingsSearchSourceSync() {
  const webLib = path.join(root, '..', 'Harmonia', 'js', 'lib', 'settings-search.js');
  const srcLib = path.join(root, '网页源码', 'js', 'lib', 'settings-search.js');
  if (!existsSync(webLib) || !existsSync(srcLib)) {
    throw new Error('[prepare] 缺少 settings-search.js（' + webLib + ' 或 ' + srcLib + '），请先同步');
  }
  if (readFileSync(webLib, 'utf8') !== readFileSync(srcLib, 'utf8')) {
    throw new Error('[prepare] Harmonia/js/lib/settings-search.js 与 网页源码/js/lib/settings-search.js 不一致，请先同步（diff 后统一修改）');
  }
  console.log('[prepare] settings-search.js 双源一致 ✓');
})();
```

- [ ] **Step 10: 跑守卫测试**

```bash
cd E:/DeepseekHarness/HarmoniaApp/tests
node --test --experimental-test-isolation=none settings-island-search.test.js
```

预期：全部 PASS，`合计: N 通过, 0 失败`。

- [ ] **Step 11: 重建产物**

```bash
cd E:/DeepseekHarness/HarmoniaApp/网页源码
node scripts/prepare.mjs
```

预期：输出含 `settings-search.js 双源一致 ✓`、`pure.js 双源一致 ✓`、`字体面积护栏 ✓`、两产物 main.js 一致；无 throw。

- [ ] **Step 12: 跑两侧全套测试**

```bash
cd E:/DeepseekHarness/Harmonia && npm run test:js
cd E:/DeepseekHarness/HarmoniaApp/tests && npm test
```

预期：网页版 `fail 1`（既有 `kugou-auth-grade`）；客户端 `exit=0`、含新增守卫测试且 0 失败。

- [ ] **Step 13: 提交**

```bash
cd E:/DeepseekHarness
git add HarmoniaApp/网页源码/js/lib/settings-search.js \
        HarmoniaApp/网页源码/js/main.js \
        HarmoniaApp/网页源码/main.html \
        HarmoniaApp/网页源码/css/settings.css \
        HarmoniaApp/网页源码/css/responsive.css \
        HarmoniaApp/网页源码/css/layout.css \
        HarmoniaApp/网页源码/scripts/prepare.mjs \
        HarmoniaApp/tests/settings-island-search.test.js \
        HarmoniaApp/tests/package.json
git -c core.safecrlf=false commit -m "feat(island): 双源同步设置内搜索 + 提层守卫测试 + 产物重建"
```

---

### Task 5: 真实浏览器验收（层级 / 搜索 / 跳转 / 空态 / 开关）

**Files:**
- Create: `E:/DeepseekHarness/.verify-island-settings.cjs`（**临时验收脚本，不入库**；验收完成后删除）

**Interfaces:**
- Consumes: Task 1–4 的全部产出 + 已构建产物。
- Produces: 可归档的验证输出与截图（证明需求 1、2 真的成立）。

- [ ] **Step 1: 写验收脚本**

创建 `E:/DeepseekHarness/.verify-island-settings.cjs`：

```js
/* 灵动岛提层 + 设置内搜索 的真实验收（headless Chrome / CDP）。
   用法: node .verify-island-settings.cjs <chrome.exe> [--desktop]
   只读：不修改任何项目文件。 */
const { spawn } = require('child_process');
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');

const PORT = 9711;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'hiss-'));
const PAGE = 'file:///E:/DeepseekHarness/Harmonia/main.html';
const desktop = process.argv.includes('--desktop');
const W = desktop ? 1440 : 412, H = desktop ? 900 : 915;
const TAG = desktop ? 'desktop' : 'mobile';

const getJSON = (u) => new Promise((res, rej) => {
  http.get(u, (r) => { let d = ''; r.on('data', (c) => d += c); r.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } }); }).on('error', rej);
});

const OPEN_SETTINGS = `(() => {
  ['splashScreen','splash','splash-screen'].forEach(id => { const e = document.getElementById(id); if (e) e.remove(); });
  document.querySelectorAll('.splash-screen,.splash').forEach(e => e.remove());
  document.body.classList.remove('splash-active','is-splashing','idle-state');
  document.getElementById('settingsToggle').click();   // 走真实入口（会加 settings-panel-open）
  return document.body.classList.contains('settings-panel-open');
})()`;

/* 1) 层级：岛中心点必须命中岛（而不是设置遮罩） */
const LAYER_CHECK = `(() => {
  const isl = document.getElementById('dynamicIsland');
  if (!isl.classList.contains('expanded')) isl.classList.add('expanded');
  void isl.offsetHeight;
  const r = isl.getBoundingClientRect();
  const cx = Math.round(r.left + r.width / 2), cy = Math.round(r.top + r.height / 2);
  const hit = document.elementFromPoint(cx, cy);
  const overlay = document.getElementById('settingsModalOverlay');
  return {
    islandZ: getComputedStyle(isl).zIndex,
    overlayZ: getComputedStyle(overlay).zIndex,
    hitTag: hit ? hit.tagName : null,
    hitInIsland: !!(hit && (hit === isl || isl.contains(hit))),
    hitClass: hit ? String(hit.className || '') : null
  };
})()`;

/* 2) 设置搜索：输入「动态背景」，断言出现 .island-setting-item */
const SEARCH_CHECK = `(async () => {
  const isl = document.getElementById('dynamicIsland');
  if (!isl.classList.contains('expanded')) document.getElementById('dynamicIslandClose').click();
  const input = document.getElementById('searchInput');
  input.value = '动态背景';
  document.getElementById('searchButton').click();
  await new Promise(r => setTimeout(r, 250));
  const items = [...document.querySelectorAll('.island-setting-item')];
  return {
    count: items.length,
    title: items[0] ? items[0].querySelector('.island-result-title').textContent : null,
    hasBadge: items[0] ? !!items[0].querySelector('.island-setting-badge') : false,
    paginationHidden: document.getElementById('pagination').style.display === 'none'
  };
})()`;

/* 3) 跳转：点第一条结果 → 分页切到 visual、目标项高亮、岛收起 */
const JUMP_CHECK = `(async () => {
  const first = document.querySelector('.island-setting-item');
  if (!first) return { __err: 'no island-setting-item' };
  const key = first.dataset.settingKey;
  first.click();
  await new Promise(r => setTimeout(r, 420));
  const nav = document.querySelector('.settings-nav .nav-item[data-tab="visual"]');
  const flashed = document.querySelectorAll('.setting-item-flash');
  const isl = document.getElementById('dynamicIsland');
  return {
    key: key,
    visualTabActive: !!(nav && nav.classList.contains('active')),
    flashCount: flashed.length,
    islandCollapsed: !isl.classList.contains('expanded')
  };
})()`;

/* 4) 空态：清空输入 → 出现 data-ss-chip */
const EMPTY_CHECK = `(async () => {
  const isl = document.getElementById('dynamicIsland');
  if (!isl.classList.contains('expanded')) isl.classList.add('expanded');
  const input = document.getElementById('searchInput');
  input.value = '';
  window.ssSearch('');
  await new Promise(r => setTimeout(r, 120));
  const chips = [...document.querySelectorAll('[data-ss-chip]')];
  return { chipCount: chips.length, firstChip: chips[0] ? chips[0].textContent : null };
})()`;

/* 5) 开关关闭：搜索结果不再出现 .island-setting-item；重新打开后恢复 */
const TOGGLE_CHECK = `(async () => {
  const t = document.getElementById('islandSettingsSearchToggle');
  t.checked = false; t.dispatchEvent(new Event('change'));
  const input = document.getElementById('searchInput');
  input.value = '动态背景';
  window.ssSearch('动态背景');            // 直接调用以隔离网络因素
  await new Promise(r => setTimeout(r, 120));
  const offCount = document.querySelectorAll('.island-setting-item').length;
  t.checked = true; t.dispatchEvent(new Event('change'));
  window.ssSearch('动态背景');
  await new Promise(r => setTimeout(r, 120));
  const onCount = document.querySelectorAll('.island-setting-item').length;
  return { offCount, onCount, stored: localStorage.getItem('islandSettingsSearchEnabled') };
})()`;

(async () => {
  const ch = spawn(process.argv[2], ['--headless=new', '--no-first-run', '--disable-gpu',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + prof,
    '--allow-file-access-from-files', '--window-size=' + W + ',' + H, 'about:blank'], { stdio: 'ignore' });
  let ws;
  let failed = 0;
  const check = (cond, name, detail) => {
    console.log((cond ? 'PASS: ' : 'FAIL: ') + name + (cond || !detail ? '' : ' —— ' + JSON.stringify(detail)));
    if (!cond) failed++;
  };
  try {
    for (let i = 0; i < 80; i++) { try { await getJSON('http://127.0.0.1:' + PORT + '/json/version'); break; } catch (_) { await sleep(250); } }
    const t = await getJSON('http://127.0.0.1:' + PORT + '/json/list');
    ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.addEventListener('open', r, { once: true }); ws.addEventListener('error', j, { once: true }); });
    let id = 0; const pend = new Map();
    ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
    const send = (me, p) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: me, params: p || {} })); });
    const ev = async (x) => {
      const r = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true });
      if (r.result && r.result.exceptionDetails) return { __err: String(JSON.stringify(r.result.exceptionDetails)).slice(0, 300) };
      return r.result && r.result.result ? r.result.result.value : null;
    };
    await send('Runtime.enable'); await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: !desktop });
    await send('Page.navigate', { url: PAGE });
    for (let i = 0; i < 60; i++) { await sleep(250); if (await ev('document.readyState') === 'complete') break; }
    await sleep(3000);

    /* A. 打开设置（真实入口） */
    const opened = await ev(OPEN_SETTINGS);
    check(opened === true, '[' + TAG + '] 打开设置后 body 有 settings-panel-open', opened);
    await sleep(500);

    /* B. 层级 */
    const layer = await ev(LAYER_CHECK);
    check(layer && layer.hitInIsland === true, '[' + TAG + '] 岛中心命中灵动岛而非设置遮罩', layer);
    check(layer && Number(layer.islandZ) > Number(layer.overlayZ), '[' + TAG + '] 岛 z-index > 遮罩 z-index',
      layer && { islandZ: layer.islandZ, overlayZ: layer.overlayZ });

    /* C. 设置搜索 */
    const s = await ev(SEARCH_CHECK);
    check(s && s.count > 0, '[' + TAG + '] 搜「动态背景」出设置结果', s);
    check(s && s.hasBadge === true, '[' + TAG + '] 结果带分页徽标', s);
    check(s && s.paginationHidden === true, '[' + TAG + '] 设置模式隐藏分页', s);

    /* D. 跳转 */
    const j = await ev(JUMP_CHECK);
    check(j && j.visualTabActive === true, '[' + TAG + '] 点击结果切到「视觉」分页', j);
    check(j && j.flashCount > 0, '[' + TAG + '] 目标设置项高亮', j);
    check(j && j.islandCollapsed === true, '[' + TAG + '] 跳转后灵动岛收起', j);

    /* E. 空态 */
    const e = await ev(EMPTY_CHECK);
    check(e && e.chipCount > 0, '[' + TAG + '] 空态出现常用设置 chip', e);

    /* F. 开关 */
    const tg = await ev(TOGGLE_CHECK);
    check(tg && tg.offCount === 0, '[' + TAG + '] 关闭开关后不出设置结果', tg);
    check(tg && tg.onCount > 0, '[' + TAG + '] 重新开启后恢复设置结果', tg);

    /* 截图 */
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    if (shot.result && shot.result.data) {
      const f = 'E:/DeepseekHarness/.verify-island-settings-' + TAG + '.png';
      fs.writeFileSync(f, Buffer.from(shot.result.data, 'base64'));
      console.log('shot ->', f);
    }
  } catch (err) {
    console.error('ERR', (err && err.stack) || err);
    failed++;
  } finally {
    try { ws && ws.close(); } catch (_) {}
    try { ch.kill(); } catch (_) {}
  }
  console.log('\n' + TAG + ' 合计失败: ' + failed);
  process.exit(failed ? 1 : 0);
})();
```

- [ ] **Step 2: 跑移动端验收**

```bash
cd E:/DeepseekHarness
node .verify-island-settings.cjs "C:/Program Files/Google/Chrome/Application/chrome.exe"
```

预期：所有 `PASS:`，末尾 `mobile 合计失败: 0`，exit 0，生成 `.verify-island-settings-mobile.png`。

- [ ] **Step 3: 跑桌面端验收**

```bash
cd E:/DeepseekHarness
node .verify-island-settings.cjs "C:/Program Files/Google/Chrome/Application/chrome.exe" --desktop
```

预期：所有 `PASS:`，`desktop 合计失败: 0`，exit 0，生成 `.verify-island-settings-desktop.png`。

- [ ] **Step 4: 若失败则回到根因**

按 `superpowers:systematic-debugging` 处理，不要靠改测试绕过。常见分支：

- 「岛中心命中遮罩」→ 检查 `settings-panel-open` 是否真的加到了 body（Step A 已覆盖）；检查 `responsive.css` 里规则是否被后加载覆盖。
- 「搜不到设置项」→ 在页面控制台执行 `ssBuildIndex(); ssSettingsIndex.length` 看索引条数（应为 40+）；检查 `window.HarmoniaSettingsSearch` 是否存在。
- 「chips 为空」→ `ssHasEntryFor('动态背景')` 是否为 true。

- [ ] **Step 5: 查看截图确认视觉**

用 read_image 查看 `.verify-island-settings-mobile.png` 与 `.verify-island-settings-desktop.png`，确认：
- 灵动岛完整可见、浮在设置模糊背景之上；
- 展开态内显示设置结果（带蓝色徽标）；
- 无溢出/遮挡/错位。

- [ ] **Step 6: 清理临时文件**

```bash
cd E:/DeepseekHarness
rm -f .verify-island-settings.cjs .tmp-pinyin-table.txt
```

（截图可保留供汇报，也可一并删除；不入库。）

---

## 完成标准

全部满足才算完成：

1. `cd Harmonia && npm run test:js` → 仅 1 个既有失败（`kugou-auth-grade`），无新增。
2. `cd HarmoniaApp/tests && npm test` → exit 0，且包含 `settings-island-search.test.js`。
3. `cd HarmoniaApp/网页源码 && node scripts/prepare.mjs` → 无 throw，输出含两条双源一致性 ✓。
4. `node .verify-island-settings.cjs <chrome>`（移动 + `--desktop`）→ 全部 PASS。
5. 截图人工确认层级与布局正常。
6. 双源文件按 Global Constraints 的同步纪律落地。
