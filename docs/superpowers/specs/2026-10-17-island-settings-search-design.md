# 灵动岛层级修复 + 设置内搜索 — 设计

- 日期：2026-10-17
- 状态：已与用户逐段确认（三段设计全部 OK）
- 范围：`Harmonia/`（网页版源）与 `HarmoniaApp/网页源码/`（客户端源，双源同步）

## 1. 需求

用户原话：

> 现在的设计有一个问题：打开设置页面时，灵动岛会被设置的模糊背景挡住。
>
> 1. 将灵动岛层级提前，避免被遮挡。
> 2. 新增功能：用户展开灵动岛时，若当前处于设置窗口内，在灵动岛内搜索的内容，结果应为对应的设置功能；点击该功能后，跳转到设置页面内对应的子页面。（这个功能需要让用户可以自由开关）

### 1.1 已确认的决策

| # | 决策点 | 用户选择 |
|---|--------|----------|
| D1 | 设置模式下搜索结果范围 | **只搜设置项**，不混歌曲、不回退歌曲搜索 |
| D2 | 开关位置与默认值 | **设置 → 视觉页**，**默认开启**，localStorage 持久化 |
| D3 | 点击结果的行为 | **切分页 + 滚动定位 + 高亮 + 收起灵动岛** |
| D4 | 提层范围 | **收起态与展开态都提层**（方案 b），即"灵动岛层级提前"的字面语义 |
| D5 | 设置模式下结果是否分页 | **不分页**，全量可滚动 |
| D6 | 岛已展开（有歌曲结果）时打开设置 | **丢弃原歌曲结果**，重渲染为设置模式空态 |
| D7 | 别名表规模 | **最小集**（约 15 条），后续可按行追加 |

### 1.2 非目标

- 不改动播放器「更多」菜单（`#playerMoreOverlay` / `#playerContentOverlay`）的层级语义。
- 不改动 `body.mobile-lyrics-fullscreen` / `body.sidebar-open` 的「灵动岛让位」规则。
- 不把设置搜索做成全局搜索入口（非设置窗口内时行为完全不变）。
- 不手写静态设置目录（设置项以 DOM 为唯一事实源）。
- 不引入框架/构建步骤（项目为纯静态 HTML/CSS/JS，零运行时依赖）。

## 2. 现状根因（已核实）

### 2.1 层级被遮

`css/settings.css` 第 1 行（双源字节一致）：

```css
body.settings-modal-open .dynamic-island,body.settings-modal-open .fab-menu{z-index:1999 !important}
```

而设置遮罩 `.settings-modal-overlay` 在 `css/player.css`（约第 16246 字符处）：

```css
.settings-modal-overlay{position:fixed;...;backdrop-filter:blur(8px) !important;
  -webkit-backdrop-filter:blur(8px) !important;...;z-index:2001;...}
```

灵动岛基础层级为 `z-index:2102`（`css/base.css` 的 `.dynamic-island` 规则），被上述规则**主动降到 1999**，于是落到 2001 + `blur(8px)` 的遮罩之下——即用户看到的"被设置的模糊背景挡住"。

**关键约束**：`body.settings-modal-open` 并非设置专属。以下位置共用它：

- 播放器「更多」菜单：`openPlayerTabs()` / `openPlayerContent()`（`main.js` 约 9344–9384）；
- 酷狗「发现」模态：`openDiscoveryModal()` / `closeDiscoveryModal()`（`main.js` 约 15764–15775）。

因此**不能**改 `body.settings-modal-open` 的语义，也不能把整条规则直接删掉——其中的 `.fab-menu` 降层是播放器菜单/发现模态依赖的既有行为。修复只针对 `.dynamic-island` 这一半。

> 数值补充（避免实现者误解）：若只是把 `.dynamic-island` 从这条规则里摘掉，岛会回到 `base.css` 的 2102，本来就高于遮罩 2001。但那是**隐式**依赖一个别处的常量；本设计改用「专属 body class + 显式 2103」，好处是意图明确、且将来有人调整遮罩层级时不会静默失效。二者不等价于「必须提层」，而是「显式化 + 留安全余量」。

### 2.2 双源现状（决定同步策略）

| 文件 | `Harmonia/` | `HarmoniaApp/网页源码/` | 现状 |
|---|---|---|---|
| `settings.css` | 18089 B | 18089 B | **字节一致** |
| `layout.css` | 8743 B | 8743 B | **字节一致** |
| `responsive.css` | 39245 B | 40213 B | **已分叉**（文件长度差 757 字符，见下方说明） |
| `discovery.css` | 8465 B | 8465 B | **字节一致** |
| `js/lib/pure.js` | 72278 B | 72278 B | 字节一致（`prepare.mjs` 已守卫） |
| `js/main.js` | 760618 B | 853979 B | **已分叉**（客户端含约 1500 行平台代码） |
| `main.html` | 75655 B | 72876 B | 已分叉（设置项文案差 4 处） |

`main.js` 分叉是既有事实（见 `docs/S1-单源化分析.md`），本设计不解决它，只保证**新增区段**两侧一致并由测试守卫。

**`responsive.css` 已分叉的后果（重要，直接影响 4.2 的落点）**：两份内容不同（客户端版长 757 字符，多出 968 字节——差异来自换行/编码），因此**不能**"改一份再整体复制"。4.2 (2) 的提层规则必须在两侧**各自追加到文件末尾**，并用测试 B 断言「两侧都含该规则且 z-index 数值 > 遮罩的 2001」，而不是断言整文件字节一致。

（已验证：两份 `responsive.css` **都**包含 `mobile-lyrics-fullscreen .dynamic-island` 与 `sidebar-open .dynamic-island` 两条让位规则，故"追加在末尾以胜出"的前提在两侧都成立。）

同理，`settings.css` 首行虽是两侧一致，也应各自原地编辑、不整体覆盖（避免吞掉客户端侧未来对其它行的改动）。

### 2.3 相关既有实现（接线点）

| 位置 | 现状 | 行号（web / client） |
|---|---|---|
| 搜索按钮点击 | `searchMusic(searchInput.value.trim())` | 8874 / 10034 |
| 搜索框 Enter | `searchMusic(...)` | 8875–8877 / 10035–10037 |
| 热搜词 chip 点击 | `searchButton.click()` | 15587 / 16794 |
| 结果点击委托 | `ensureSearchResultsDelegation()` | 341151 字符处 / 9223 行 |
| 打开设置（4 处 + 1 处条件） | `classList.add('active')` + `body.classList.add('settings-modal-open')` | 1886、8765、12177、15406 / 2841、9925、13359、16613 |
| 关闭设置 | `closeSettingsModal()` | 8760 / 9920 |
| 请求开始强制收岛 | `startRequest()` 内 `if (dynamicIsland.classList.contains('expanded'))` | 约 3091–3099 / 3981–3989 |
| 设置导航切换 | `.nav-item` click 监听 | 10818–10836 / 约 12000 行 |
| 设置滚动容器 | `.settings-main{overflow-y:auto}`（`css/responsive.css`） | — |

## 3. 架构

### 3.1 文件改动总表

| 文件 | 类型 | 改动 | 双源 |
|---|---|---|---|
| `js/lib/settings-search.js` | **新增** | 拼音首字母表 + 匹配/排序纯函数 + 别名 + 默认 chip | 双份，**逐字节一致** |
| `tests/js/settings-search.test.js` | **新增** | 纯函数单测 + 拼音表完整性守卫 | 仅网页版 |
| `HarmoniaApp/tests/settings-island-search.test.js` | **新增** | 双源字节守卫 + 接线守卫 + 层级数值断言 + 产物守卫 | 仅客户端侧 |
| `js/main.js` | 修改 | 新增 `ss*` 区段约 180 行 + 9 处接线 | 双份，**区段一致** |
| `main.html` | 修改 | 引入 `settings-search.js`；视觉页新增开关 | 双份 |
| `css/settings.css` | 修改 | 首行规则：摘掉 `.dynamic-island` 半边，仅保留 `.fab-menu` | 双份，字节一致 |
| `css/responsive.css` | 修改 | **文件末尾**新增 `settings-panel-open` 提层规则 | 双份，字节一致 |
| `css/layout.css` | 修改 | 徽标 + 高亮动画 | 双份，字节一致 |
| `HarmoniaApp/网页源码/scripts/prepare.mjs` | 修改 | 扩展双源一致性校验覆盖新 lib | 单份 |
| `HarmoniaApp/tests/package.json` | 修改 | 把新守卫测试加入 `test` 脚本列表 | 单份 |
| `Harmonia/docs/superpowers/specs/…`（本文件） | 新增 | 设计文档 | — |
| `HarmoniaApp/docs/superpowers/plans/…` | 新增 | 实施计划 | — |

> 产物目录 `HarmoniaApp/源码/desktop/web`、`HarmoniaApp/源码/mobile/www` 被 `.gitignore` 忽略，但收尾必须跑 `node scripts/prepare.mjs` 重建，否则用户直接运行客户端时看不到改动。

### 3.2 数据流

```
用户展开灵动岛
   │
   ├─ 设置未打开 或 开关关闭 ──→ 现状行为（歌曲搜索 / 热搜词空态）
   │
   └─ 设置已打开 且 开关开启（ssIsActive()）
        │
        ├─ 输入框为空 ──→ ssRenderEmptyState()（常用设置 chip，不拉酷狗热搜）
        │
        └─ 输入/回车/点 chip ──→ ssRunSearch()
                                   │
                                   └─ ssSearch(query)
                                        ├─ HarmoniaSettingsSearch.searchIndex(index, query)  ← 纯函数
                                        └─ ssRenderResults(list)  → #searchResults
                                              │
                                              └─ 点击（既有委托前置分流）
                                                   └─ ssJumpTo(key)
                                                        ├─ .nav-item[data-tab] click → 切分页
                                                        ├─ scrollIntoView + flash 高亮
                                                        └─ toggleDynamicIsland() → 收起岛
```

### 3.3 索引数据结构

每次**打开设置**时扫描并重建（48 个 `setting-item`，耗时 < 1 ms；以 DOM 为唯一事实源，天然适配双源差异）：

```js
{
  key: 'visual|播放器外观|动态背景',   // 稳定去重键（tab|group|title）
  tab: 'visual',                      // .settings-tab-content[data-tab]
  tabLabel: '视觉',                    // 对应 .nav-item[data-tab] 的文本
  group: '动态背景',                   // 该设置项之前最近的 .group-title
  title: '动态背景',                   // .item-label 文本（剥离嵌套 <span>）
  desc: '由 AMLL 依据专辑封面取色渲染…', // .item-desc 文本（拼接多个）
  anchor: HTMLElement                 // .setting-item 元素引用（滚动/高亮用）
}
```

采集规则：

1. 遍历 `.settings-tab-content[data-tab]`，逐个子树找 `.setting-item`；
2. `title` 取首个 `.item-label` 的**直接文本**（`textContent` 会带上嵌套 span 如「流动速度 1.0×」，故取 `childNodes` 中文本节点拼接后 trim）；
3. `desc` 取该 item 内所有 `.item-desc` 的 `textContent` 拼接（部分项有多条说明）；
4. `group` 向上找最近的 `.settings-group`，取其 `.group-title` 文本；缺失则回退 `tabLabel`；
5. **无 `.item-label` 的 setting-item**（如时间预览条 `.time-preview-bar`、纯按钮行）：`title` 回退为分组名，仅靠 `desc`/`group` 参与匹配；
6. **无任何 setting-item 的分页**（`stats` / `changelog` / `about`）额外生成一条**分页级条目**（`title = tabLabel`，`anchor = 该 tab-content` 元素），保证搜「日志」能到更新日志。

### 3.4 匹配与排序（纯函数，无 DOM）

新增 `js/lib/settings-search.js`，UMD 包装与 `js/lib/pure.js` 同款（浏览器挂 `window.HarmoniaSettingsSearch`，Node 走 `module.exports`）。

**导出**：

| 导出 | 签名 | 说明 |
|---|---|---|
| `PINYIN_INITIALS` | `{ [char]: string }` | 536 字首字母候选串；多音字给全部候选（如 `重: "zc"`） |
| `toPinyinInitials(text)` | `string → string[]` | 逐字展开候选组合（笛卡尔积，上限截断 64 组防爆炸） |
| `SCORE` | `{ TITLE_EXACT:100, … }` | 分值常量，供测试与调参 |
| `normalizeQuery(q)` | `string → string` | 去首尾空白、全角空格→半角、`toLowerCase()` |
| `scoreEntry(entry, query)` | `→ number` | 0 = 不匹配 |
| `searchIndex(entries, query)` | `→ entry[]` | 过滤 + 稳定排序（同分按原始 DOM 顺序）+ 去重 |
| `ALIASES` | `[{alias, term}]` | 约 15 条最小集 |
| `DEFAULT_CHIPS` | `string[]` | 空态快捷词 |

**分值表**（高 → 低）：

| 层级 | 分值 | 示例 |
|---|---|---|
| 标题完全相等 | 100 | 输入「动态背景」 |
| 标题前缀 | 80 | 输入「动态」 |
| 标题包含 | 60 | 输入「背景」 |
| 拼音首字母命中标题（前缀） | 55 | 输入 `dbtj` |
| 拼音首字母命中标题（包含） | 50 | 输入 `btj` |
| 分组名命中 | 40 | 输入「播放器外观」 |
| 别名命中 | 35 | 「模糊」→ 动态背景 |
| 分页名命中 | 30 | 输入「视觉」 |
| 说明命中 | 20 | 输入「逐字填充」 |

同分保持原始 DOM 顺序（`Array.prototype.sort` 在 V8 为稳定排序，但实现里仍显式用 `_order` 字段兜底，避免引擎差异）。

**别名表**（最小集，用户确认「或许吧」= 保留但只做小表）：

```js
[
  { alias: '模糊',   term: '动态背景' },   // 说明里有"模糊背景"
  { alias: '音质',   term: '酷狗音质' },
  { alias: '清晰',   term: '逐字歌词' },
  { alias: '透明',   term: '背景样式' },   // 客户端独有项，网页版自动无命中
  { alias: '大小',   term: '歌词展示模式' },
  { alias: '键盘',   term: '键盘快捷键' },
  { alias: '账号',   term: '酷狗账号' },
  { alias: '登录',   term: '酷狗账号' },
  { alias: '缓存',   term: '歌词缓存' },
  { alias: '会员',   term: '概念版 VIP' },
  { alias: '歌词字体', term: '歌词展示模式' },
  { alias: '主题',   term: '液态玻璃样式' },
  { alias: '玻璃',   term: '液态玻璃样式' },
  { alias: '音效',   term: '3D 丽音' },
  { alias: '节奏',   term: '歌曲过渡' },
]
```

> 守卫：测试校验每条 `alias.term` 必须能在**双源**设置 DOM 里找到（防止别名指向已删除项）。客户端独有项（如「背景样式」「导入配置文件」）在网页版无命中时**允许**，但两边都不存在则 FAIL。

**拼音表依据（实测，非估算）**：

- 扫描双源两份 `main.html` 的全部分页文案（标题 + 说明 + 分组 + 导航），共 **536 个不重复汉字**；
- 其中 **37 个多音字**（重/乐/长/藏/降/识/份/提/会/填/区/不/景/大/频/折/射/参/其/侧…）；
- 多音字取**全部候选读音**（如 重→`z/c`、乐→`l/y`、长→`c/z`），匹配时逐字展开候选组合；
- 词表 JSON 约 **5.4 KB**，直接内联进 `settings-search.js`（不新增网络请求、不影响首屏）；
- **维护方式**：测试扫描双源 `main.html`，任何词表缺失的汉字 → FAIL 并打印缺失字清单，重新生成即可。

## 4. 层级修复（需求 1）

### 4.1 新增专属 body class

新增 `settings-panel-open`，**只在真正打开设置弹窗时**添加、在 `closeSettingsModal()` 移除。与现有 `settings-modal-open` **并列添加**（不替换，避免影响共用该类的播放器菜单/发现模态）。

改动点（每处 1 行）：

| 文件 | 位置 | 改动 |
|---|---|---|
| `js/main.js`（web） | 1887 后 | `document.body.classList.add('settings-panel-open')` |
| 同上 | 8766 后 | 同上 |
| 同上 | 12178 后 | 同上 |
| 同上 | 15407 后（`showShortcutsHelp` 条件分支内） | 同上 |
| 同上 | `closeSettingsModal()` 8760–8762 | `document.body.classList.remove('settings-panel-open')` |
| `HarmoniaApp/网页源码/js/main.js` | 2842、9926、13360、16614 后 | 同上（4 处） |
| 同上 | `closeSettingsModal()` 9920–9922 | 同上 |

> 为何不在 `closeSettingsModal()` 之外移除：设置只有这一个关闭出口（关闭按钮、遮罩点击、Esc 全部走它），故移除点唯一。

### 4.2 CSS 改动（最终定稿）

改动分两处，**各司其职**，不要合并：

**(1) `css/settings.css` 首行** —— 删掉岛那半边，只保留 fab 菜单：

```css
/* 2026-10-17：原本这里还有 `body.settings-modal-open .dynamic-island{z-index:1999}`，
   它把灵动岛压到设置遮罩（z-index:2001 + blur(8px)，见 css/player.css）之下，导致展开态
   被整块模糊背景吞掉。该规则已移除；提层改为下方 responsive.css 的 settings-panel-open。
   保留 fab 菜单的降层：它是既有视觉意图，且不在本次需求范围内。 */
body.settings-modal-open .fab-menu{z-index:1999 !important}
```

**(2) `css/responsive.css` 文件末尾** —— 新增提层规则：

```css
/* —— 设置弹窗内灵动岛提层（2026-10-17）——
   设置遮罩 `.settings-modal-overlay` 是 z-index:2001 + backdrop-filter:blur(8px)
   （见 css/player.css），灵动岛基础层 z-index:2102（css/base.css）；若不提层，
   展开态会被整块模糊背景遮住（用户反馈的实际现象）。
   为什么用独立 body class 而不是 settings-modal-open：后者被播放器「更多」菜单
   （openPlayerTabs/openPlayerContent）与酷狗「发现」模态（openDiscoveryModal）共用，
   改它的层级会连带改变那两处叠放关系。
   为什么必须写在 responsive.css 末尾：本文件在 main.html 中最后加载；上文
   `body.mobile-lyrics-fullscreen .dynamic-island`（z-index:1001!important）与
   `body.sidebar-open .dynamic-island`（≤768px，z-index:1001）同为两类 + 一元素量级，
   特异性不低；只有"后加载"能让设置态稳定胜出，无需堆 :not() 或 !important 军备竞赛。 */
body.settings-panel-open .dynamic-island{z-index:2103 !important}
```

**2103 的取值依据**：> 遮罩 2001（浮于模糊背景之上）；> 岛自身基础值 2102（"提前"的语义，且留出 1 层余量）；< 标题栏 10001 / consent 99998 / splash 99999（不越界）。

**为什么不是"只要把 settings.css 那半条删掉就够了"**：删掉后岛会回落到 `base.css` 的 2102，确实已经高于 2001——但那是**隐式**依赖别处的常量，将来有人调整遮罩层级或岛基础层就会静默失效。显式 2103 把意图写在设置相关代码里，并由测试 B 的数值断言（N > M）守住。

### 4.3 与既有让位规则的关系

| 既有规则 | 位置 | 处理 |
|---|---|---|
| `body.mobile-lyrics-fullscreen .dynamic-island{z-index:1001!important}` | `css/responsive.css` | **保留**。移动端全屏歌词是"沉浸模式"，岛让位语义不变。 |
| `body.sidebar-open .dynamic-island{z-index:1001;pointer-events:none}` | `css/responsive.css`（≤768px） | **保留**。侧边栏让位语义不变。 |

这两条与新增规则的**位置关系**是本节唯一需要小心的地方：

- 三条规则特异性同量级（都是 `body.<class> .dynamic-island`）；
- `main.html` 的加载顺序是 `settings.css`(第 41 行) → `layout.css` → `player.css` → `responsive.css`(第 47 行)；
- 因此**新增规则必须放在 `responsive.css`，且必须在该文件末尾**（即位于两条让位规则之后），靠"同特异性 + 后加载"稳定胜出。

语义上的取舍（明确记录，避免实现者自行发挥）：**设置弹窗打开时，即使同时处于移动端全屏歌词或侧边栏打开状态，灵动岛也浮到最上层**。理由是设置是模态交互、优先级最高；且此时用户若在岛内搜索设置项，岛被别的层压住会直接导致功能不可用。该优先级由上面的加载顺序保证，不需要额外 `:not()`。

## 5. 设置内搜索（需求 2）

### 5.1 开关

**位置**：设置 → 视觉 → 「播放器外观」组内，紧跟在「歌曲过渡动画」之后（DOM 顺序）。

**标记**（双源各一份）：

```html
<div class="setting-item">
  <div class="item-info">
    <div class="item-label">灵动岛内搜索设置项</div>
    <div class="item-desc">在设置窗口内展开灵动岛搜索时，搜索设置功能而非歌曲；点击结果直达对应设置项。</div>
  </div>
  <label class="switch"><input type="checkbox" id="islandSettingsSearchToggle" aria-label="灵动岛内搜索设置项"><span class="slider"></span></label>
</div>
```

**持久化**：`const ISLAND_SETTINGS_SEARCH_KEY = 'islandSettingsSearchEnabled';`

- 读取：`localStorage.getItem(KEY) !== 'false'`（**默认开**；只把明确写入的 `'false'` 当关闭）；
- 写入：`change` 时 `localStorage.setItem(KEY, checked ? 'true' : 'false')` + `showDynamicIslandToast(...)`；
- 回填：`loadVisualSettings()` 内（与 `trackTransitionToggle` 同一处）；
- 落点：`js/main.js` 顶部常量区（`~511` 行附近，与 `MV_FEATURE_KEY` 等并列）。

### 5.2 模式判定

```js
function ssIsEnabled() {
  try { return localStorage.getItem(ISLAND_SETTINGS_SEARCH_KEY) !== 'false'; } catch (_) { return true; }
}
function ssIsActive() {
  return ssIsEnabled() && !!(settingsModalOverlay && settingsModalOverlay.classList.contains('active'));
}
```

单一事实源：所有分支（搜索分发、空态、请求收岛白名单、打开设置时的同步）都调 `ssIsActive()`，不各自判断。

### 5.3 搜索分发

现有三处调用改为走统一分发（每处 1 行改动）：

```js
/* 统一搜索分发：设置窗口内且开关开启 → 本地设置搜索；否则 → 原歌曲搜索 */
function ssRunSearch() {
  const q = (searchInput.value || '').trim();
  if (!q) return;
  if (ssIsActive()) return ssSearch(q);
  return searchMusic(q, 1);
}
```

| 位置 | 原代码 | 改为 |
|---|---|---|
| 8874 / 10034（搜索按钮） | `searchMusic(searchInput.value.trim())` | `ssRunSearch()` |
| 8875–8877 / 10035–10037（Enter 键） | `searchMusic(searchInput.value.trim())` | `ssRunSearch()` |
| 15587 / 16794（热搜词 chip） | `searchButton.click()`（内部即走上表第一行） | **不变** |

> 热搜词 chip 一行不改：它本来就是模拟点击搜索按钮，只要按钮的回调换成 `ssRunSearch()` 就自动跟随。同时设置模式下 `renderIslandHotWords()` 不应被调用（空态由 `ssRenderEmptyState()` 接管），见 5.8。

**空输入语义**：`ssRunSearch()` 对空输入直接 `return`（不发请求、不改结果区）。这与现状一致——现状 `searchMusic` 对空输入会 `showError('请输入搜索内容')` 并收起岛；设置模式下走空态而不是报错，因为「清空输入框」是正常操作而非错误。**这是有意的不对称**：歌曲模式保持原行为不变。

### 5.4 本地搜索实现

```js
function ssSearch(query) {
  const q = query.trim();
  if (!q) { ssRenderEmptyState(); return; }
  const list = window.HarmoniaSettingsSearch.searchIndex(ssSettingsIndex, q);
  ssRenderResults(list);
}
```

**关键约束**：

- **不调用** `startRequest()` / `endRequest()`——本地搜索无网络请求，不该触发「正在请求中」文案或收岛；
- **不调用** `showError()`——该函数会 `toggleDynamicIsland()` 收起岛（`main.js` 的 `showError` 实现即如此），无结果必须走内联空态；
- 无结果渲染：

```html
<div class="island-empty">
  <i class="fas fa-sliders"></i>
  <div class="island-empty-text">没有匹配的设置项<br>试试「动态背景」「音质」「歌词」</div>
</div>
```

（`fa-sliders` 已确认在 Font Awesome 子集内。）

### 5.5 结果渲染

复用现有 `#searchResults` 与全部 `.island-result-*` 样式，条目加 `island-setting-item` 标记：

```html
<div class="island-result-item island-setting-item" data-setting-key="{key}">
  <div class="island-result-info">
    <div class="island-result-title-row">
      <div class="island-result-title">{title}</div>
      <span class="island-setting-badge">{tabLabel}</span>
    </div>
    <div class="island-result-artist">{desc 截断至约 60 字}</div>
  </div>
  <div class="island-result-actions">
    <i class="fas fa-arrow-right"></i>
  </div>
</div>
```

- 分页徽标用 `.island-setting-badge`；若条目是**分页级**（如"更新日志"），再加 `.group` 变体以示区别；
- 结果**不分页**：`pagination.style.display = 'none'`；
- `fa-arrow-right` **已确认在子集内**（`fa-chevron-right` 不在，禁止使用）；
- 文本全部经 `escapeHtml`（项目既有约定）。

### 5.6 点击分流

在 `ensureSearchResultsDelegation()` 的点击回调**最前面**加分流（早于 `currentSearchResults[idx]` 取值，杜绝误触发 `playTrack`）：

```js
searchResults.addEventListener('click', (e) => {
  const settingItem = e.target.closest('.island-setting-item');
  if (settingItem && searchResults.contains(settingItem)) {
    e.stopPropagation();
    ssJumpTo(settingItem.dataset.settingKey);
    return;
  }
  /* ↓ 以下为原有歌曲结果逻辑，一字不改 */
  const actionBtn = e.target.closest('.island-result-action');
  ...
});
```

### 5.7 跳转

```js
function ssJumpTo(key) {
  const entry = ssFindEntry(key);
  if (!entry) return;
  /* 1) 切分页：复用既有 .nav-item click 监听（它会维护 active 类与 aria-selected） */
  const nav = document.querySelector('.settings-nav .nav-item[data-tab="' + entry.tab + '"]');
  if (nav) nav.click();
  /* 2) 双 rAF 等分页切换 + 布局稳定后再滚动（display:none→block 的子树此时才有尺寸） */
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (!entry.anchor || !entry.anchor.isConnected) return;
    entry.anchor.scrollIntoView({ block: 'center', behavior: 'smooth' });
    entry.anchor.classList.add('setting-item-flash');
    setTimeout(() => entry.anchor && entry.anchor.classList.remove('setting-item-flash'), 1700);
  }));
  /* 3) 收起岛，腾出视野看设置页 */
  if (isDynamicIslandExpanded) toggleDynamicIsland();
}
```

**滚动容器**：`.settings-main{overflow-y:auto}`（`css/responsive.css`）。`scrollIntoView` 会自动滚动最近的滚动祖先，无需手算 `scrollTop`。

### 5.8 空态：常用设置 chip

设置模式下展开且输入为空时**不拉酷狗热搜**（热搜词是歌曲维度，语义不符），改为渲染固定 chip：

```js
function ssRenderEmptyState() {
  const chips = window.HarmoniaSettingsSearch.DEFAULT_CHIPS
    .filter(word => ssHasEntryFor(word));   // 按当前端实际存在的设置项过滤（客户端独有项自动适配）
  searchResults.innerHTML =
    '<div class="island-empty">' +
      '<i class="fas fa-sliders"></i>' +
      '<div class="island-empty-text">搜索设置项</div>' +
      '<div class="island-hot">' + chips.map(w =>
        '<button class="island-hot-chip" type="button" data-ss-chip="' + escapeHtml(w) + '">' + escapeHtml(w) + '</button>'
      ).join('') + '</div>' +
    '</div>';
  /* chip 点击：填入 + 立即搜（用事件委托绑一次即可） */
  searchResults.querySelectorAll('[data-ss-chip]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      searchInput.value = btn.dataset.ssChip;
      ssSearch(btn.dataset.ssChip);
    });
  });
}
```

`DEFAULT_CHIPS = ['动态背景', '音质', '均衡器', '桌面歌词', '翻译', '逐字歌词', '背景样式']`
（`背景样式` 仅客户端存在 → 网页版自动被 `ssHasEntryFor` 过滤掉；`逐字歌词` 两端都有。
注：`歌词大小` 属于主界面浮层而非设置项，不能作为 chip。）

**为什么 chips 要按索引过滤**：双源设置项确实不同（实测客户端有「背景样式」「导入配置文件」，网页版有「专辑图随播放状态缩放」「导出配置文件」），写死列表会在某一端出现「点了没结果」的死 chip。

### 5.9 打开设置时的同步

在 4 处打开设置的位置，`settings-modal-open` 之后调用：

```js
function ssSyncOnSettingsOpen() {
  ssBuildIndex();                                  // 重建索引（DOM 可能已变化）
  if (ssIsActive() && isDynamicIslandExpanded) {
    /* D6：丢弃已展示的歌曲结果，切成设置模式空态 */
    searchInput.value = '';
    ssRenderEmptyState();
    pagination.style.display = 'none';
  }
}
```

**执行时序**：必须在 `settingsModalOverlay.classList.add('active')` **之后**调用（`ssIsActive()` 依赖该 class）。

### 5.10 请求开始不再收岛（白名单）

`startRequest()` 在 `activeRequests === 0` 时会**强制收起已展开的岛**（历史 bug 修复，见 3091–3099 注释）。设置模式下的本地搜索不该被后台请求打断：

```js
/* 设置内搜索模式：用户正在岛内输入，后台请求不得强行收岛（本地搜索无请求，
   但页面其他后台请求仍可能触发此处） */
if (dynamicIsland.classList.contains('expanded') && !ssIsActive()) {
  dynamicIsland.classList.remove('expanded');
  isDynamicIslandExpanded = false;
  ...
}
```

范围最小：仅「设置真打开 + 开关开」时放宽。

### 5.11 边界情形

| 情形 | 行为 |
|---|---|
| 设置已打开时才展开岛 | `ssIsActive()` 实时为真 → 直接进设置模式 |
| 岛已展开（歌曲结果）时打开设置 | `ssSyncOnSettingsOpen()` 丢弃原结果 → 空态 chip |
| 设置中关闭开关 | 见下方「开关关闭的即时行为」 |
| 关闭设置 | `ssIsActive()` 自动为假，无需清理索引 |
| 切分页后索引失效 | 索引跨分页全局有效（扫描的是整个设置 DOM，不是当前分页） |
| 移动端键盘弹起 | 沿用 `--island-avail-h` 自适应，不新增规则 |
| 双源项不同 | 索引/DOM 扫描天然适配；chips 按索引过滤 |
| localStorage 不可用 | `ssIsEnabled()` try/catch 回退 `true`（默认开） |
| 搜索包含 HTML | `escapeHtml` 全量转义 |

**开关关闭的即时行为**（避免歧义，明确到实现）：

```js
/* change 监听（在 ss 区段内绑定，loadVisualSettings 只负责回填 checked） */
toggle.addEventListener('change', function () {
  localStorage.setItem(ISLAND_SETTINGS_SEARCH_KEY, this.checked ? 'true' : 'false');
  showDynamicIslandToast(this.checked ? '已开启：灵动岛内搜索设置项' : '已关闭：灵动岛内搜索设置项', 2000);
  if (!this.checked && ssIsActive()) {
    /* 立即失效：把设置模式的残留结果换成中性空态，下次搜索走歌曲通路。
       不还原成歌曲热搜词（会触发网络请求，且用户此刻在设置里）。 */
    searchResults.innerHTML = '<div class="island-empty">' +
      '<i class="fas fa-music"></i>' +
      '<div class="island-empty-text">搜索你喜欢的音乐</div></div>';
    pagination.style.display = 'none';
  }
});
```

- toast 期间岛可能处于展开态：`showDynamicIslandToast` 只改收起态文案，不影响展开区，无需额外处理；
- 关闭后用户**再次输入** → `ssIsActive()` 为假 → 走 `searchMusic`（歌曲搜索，可能伴随网络请求与收岛，属预期）。

### 5.12 `ss*` 函数一览（实现清单，防遗漏）

| 函数 | 职责 | 调用方 |
|---|---|---|
| `ssIsEnabled()` | 读开关（默认开，try/catch 兜底） | `ssIsActive`、开关回填 |
| `ssIsActive()` | 开关开 **且** 设置真打开 | `ssRunSearch`、`startRequest`、`ssSyncOnSettingsOpen`、开关 change |
| `ssBuildIndex()` | 扫描设置 DOM 重建 `ssSettingsIndex` | `ssSyncOnSettingsOpen`、`init()` 预热 |
| `ssDirectText(el)` | 取元素自身直接文本（剥离嵌套 span，如「流动速度 1.0×」只取「流动速度」） | `ssBuildIndex` |
| `ssFindEntry(key)` | 按 `data-setting-key` 查索引条目 | `ssJumpTo` |
| `ssHasEntryFor(word)` | chip 过滤：该词能否命中 ≥1 条 | `ssRenderEmptyState` |
| `ssRenderEmptyState()` | 渲染设置模式空态 chip | `ssSearch`、`ssSyncOnSettingsOpen`、开关 change |
| `ssSearch(query)` | 调纯函数库 + 渲染 | `ssRunSearch`、chip 点击 |
| `ssRenderResults(list)` | 渲染 `.island-setting-item` 列表（含空结果分支） | `ssSearch` |
| `ssJumpTo(key)` | 切分页 + 滚动 + 高亮 + 收岛 | 结果点击分流 |
| `ssRunSearch()` | 统一搜索分发（设置/歌曲） | 搜索按钮、Enter |
| `ssSyncOnSettingsOpen()` | 打开设置时建索引 + 丢弃旧结果 | 4 处打开设置 |

模块级状态：`let ssSettingsIndex = [];`（仅内存，不持久化）。

## 6. 样式

全部双源，且 `settings.css` / `layout.css` / `responsive.css` / `discovery.css` 四份当前在双源间**字节一致**（实测），改完须保持。

### 6.1 `css/layout.css`（追加到灵动岛区段末尾）

```css
/* 设置内搜索结果的分页徽标（结果条目复用 .island-result-item 全部视觉，只补标签） */
.island-setting-badge{display:inline-flex;align-items:center;padding:1px 7px;border-radius:999px;
  font-size:10px;font-weight:600;letter-spacing:.1px;line-height:1.5;white-space:nowrap;flex-shrink:0;
  color:#7bb8ff;background:rgba(0,122,255,.12);border:1px solid rgba(82,169,255,.2)}
.island-setting-badge.group{color:#b9a6ff;background:rgba(120,90,255,.12);border-color:rgba(150,120,255,.22)}

/* 跳转后的定位高亮：描边 + 底色脉冲，1.6s 内自然消退（不改变布局，纯视觉提示） */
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

### 6.2 `css/settings.css` / `css/responsive.css`

分别见 4.2 的 (1)(2) 两块代码，此处不重复。

### 6.3 无需新增样式

| 元素 | 复用 |
|---|---|
| 开关 | `.setting-item` + `.switch` + `.slider`（`css/settings.css`） |
| 空态 chip | `.island-hot` + `.island-hot-chip`（`css/discovery.css`，含 ≤768px 紧凑规则） |
| 结果条目 | `.island-result-item` 全套（`css/layout.css` + `css/responsive.css` 移动端紧凑块） |
| 空态容器 | `.island-empty`（`css/layout.css`） |

## 7. 测试

### 7.1 基线（2026-10-17 实测）

| 套件 | 结果 | 既有失败（与本功能无关） |
|---|---|---|
| `Harmonia`（`npm run test:js`，exit=1） | 231 tests / 230 pass / **1 fail** | `kugou-auth-grade.test.js:209`「启动路径仍在用旧的 silent 刷新」 |
| `HarmoniaApp/tests`（`npm test`，exit=0） | 1412 条断言 / 54 个 node 测试 / **0 fail** | 无 |

> 客户端侧为**全绿基线**，因此本功能落地的硬要求是「客户端 `npm test` 继续 exit=0」。网页版则要求「不新增失败」（仅保留那 1 条既有失败）。
> 注意：`HarmoniaApp/tests/` 下有两个**不在** `package.json` 测试列表中的文件（`dlp-connect-diagnosis.test.js`、`mini-pip-loop.test.js`），单独跑会失败；它们不属于基线，本功能也不碰。新增的守卫测试**必须**加入 `package.json` 的列表，否则 `npm test` 不会执行它。

**收尾要求：不得新增失败。**

### 7.2 新增测试 A：`Harmonia/tests/js/settings-search.test.js`

零依赖，直接 `require('../../js/lib/settings-search.js')`。

| 用例组 | 断言 |
|---|---|
| 词表完整性 | 扫描双源两份 `main.html` 设置区文案，所有汉字必须存在于 `PINYIN_INITIALS`；缺失时 FAIL 并打印缺失字清单与重新生成提示 |
| `normalizeQuery` | 去空白、全角空格、大小写、空串、超长 |
| `toPinyinInitials` | 单字、词组（`动态背景 → dbtj`）、多音字候选（重/乐/长/藏/降）、非中文透传、组合数上限截断 |
| `scoreEntry` | 9 个匹配层级各自命中且分值精确；不匹配返回 0；空查询返回 0 |
| `searchIndex` | 排序正确性、同分稳定（DOM 顺序）、去重、空结果、大小写不敏感 |
| `ALIASES` | 每条 `term` 在**至少一端**设置 DOM 中存在；两边都不存在 → FAIL |
| `DEFAULT_CHIPS` | 每个 chip 至少能命中 ≥1 条设置项（防止死 chip） |

### 7.3 新增测试 B：`HarmoniaApp/tests/settings-island-search.test.js`

风格对齐 `dual-source-parity.test.js`（纯 `fs` 读取 + `ok()` 计数 + 末尾 throw）。

| 用例组 | 断言 |
|---|---|
| 双源 lib | `settings-search.js` 两侧逐字节一致；且两侧都导出 `searchIndex` / `PINYIN_INITIALS` / `DEFAULT_CHIPS` |
| 双源 main.js 区段 | 按起止标记 `/* ================= 设置内搜索（Settings Search，ss 前缀） =================` … `/* ================= 设置内搜索结束 =================` 切出，逐字节一致（归一化行尾） |
| 接线存在性 | 两侧：`ssRunSearch` 定义 1 次 + 调用 ≥3 次；`ssIsActive` 定义 1 次 + 调用 ≥3 次；`settings-panel-open` 添加 4 处、移除 1 处；`island-setting-item` 分流存在；`startRequest` 内含 `!ssIsActive()` |
| 双源 CSS（一致类） | `settings.css`（首行已改为仅含 fab 菜单）、`layout.css`（新增徽标/动画）、`discovery.css`（本次不改，防回归）两侧**逐字节一致** |
| 双源 CSS（分叉类） | `responsive.css` **已分叉、不可字节比较**；改为断言**两侧都含** `body.settings-panel-open .dynamic-island` 规则，且其 `z-index` 数值一致 |
| **层级数值回归** | 从 `responsive.css` 解析 `body.settings-panel-open .dynamic-island{z-index:N}` 的 N，从 `player.css` 解析 `.settings-modal-overlay{…z-index:M}` 的 M，断言 **N > M**（不写死字符串，改数值也能守住） |
| 产物守卫 | `源码/desktop/web`、`源码/mobile/www` 若存在，则含 `settings-search.js` 与 `settings-panel-open` 规则（不存在 = 未构建，跳过而非误报，与 `artist-marquee.test.js` 同策略） |

### 7.4 验收（真实浏览器证据）

用项目既有 headless Chrome 手法（参照 `.island-visual.cjs`）：一次性脚本（不提交）验证：

1. **层级**：打开设置 → `document.elementFromPoint(岛中心)` 必须返回岛或其子元素（而非遮罩）→ 自动证明修复；
2. **设置搜索**：展开岛 → 输入「动态背景」→ 断言存在 `.island-setting-item` 且文本含「动态背景」；
3. **跳转**：点击结果 → 断言 `.nav-item[data-tab="visual"]` 有 `active`、目标 `.setting-item` 有 `setting-item-flash`、岛无 `expanded`；
4. **空态**：清空输入 → 断言存在 `[data-ss-chip]`；
5. **开关关闭**：关掉开关 → 搜索走歌曲通路（可注入假响应或断言未渲染 `.island-setting-item`）；
6. 截图：360×800 与 1440×900 两档，改前/改后对比。

## 8. 双源同步与收尾

### 8.1 同步纪律

| 文件 | 要求 |
|---|---|
| `js/lib/settings-search.js` | 两份**逐字节一致**（先写网页版，再整体复制） |
| `js/main.js` | 新增 `ss*` 区段**逐字节一致**；接线处改动因两份行号不同，需分别定位插入 |
| `css/settings.css` | 两份**原地编辑**同一行（当前字节一致，改完须仍一致） |
| `css/layout.css` | 两份**逐字节一致**（当前一致，可整体复制） |
| `css/responsive.css` | **已分叉，禁止整体复制**；两侧各自在文件末尾追加同一条规则 |
| `main.html` | 两份分别改（DOM 已分叉，不能整体覆盖） |

### 8.2 `prepare.mjs` 扩展

在现有 `verifyPureSourceSync()` 之后追加同款校验：

```js
(function verifySettingsSearchSourceSync() {
  const webLib = path.join(root, '..', 'Harmonia', 'js', 'lib', 'settings-search.js');
  const srcLib = path.join(root, '网页源码', 'js', 'lib', 'settings-search.js');
  if (!existsSync(webLib) || !existsSync(srcLib)) {
    throw new Error('[prepare] 缺少 settings-search.js（' + webLib + ' 或 ' + srcLib + '），请先同步');
  }
  if (readFileSync(webLib, 'utf8') !== readFileSync(srcLib, 'utf8')) {
    throw new Error('[prepare] Harmonia/js/lib/settings-search.js 与 网页源码/js/lib/settings-search.js 不一致，请先同步');
  }
  console.log('[prepare] settings-search.js 双源一致 ✓');
})();
```

### 8.3 收尾步骤

1. 双源文件全部改完并逐字节校验；
2. 跑 `Harmonia`: `npm run test:js` → 不得新增失败；
3. 跑 `HarmoniaApp/tests` 逐文件 → 不得新增失败；
4. 跑 `node scripts/prepare.mjs`（esbuild 在 `源码/mobile/node_modules` 可用）重建两产物，并确认产物一致性护栏通过；
5. headless Chrome 验收（7.4）+ 截图；
6. 只 `git add` 本功能涉及文件，提交信息 `feat(island): 设置内灵动岛搜索 + 层级修复`；
7. 提交范围**不含**工作区既有在制品（仓库当前有 353 项变更）。

## 9. 风险与回退

| 风险 | 级别 | 缓解 |
|---|---|---|
| 提层后岛遮挡设置标题栏 | 低 | 桌面设置 600px 高居中、岛 top:20px/高 40px 实测不重叠；移动端设置 85vh 居中同理。截图验收覆盖 |
| `responsive.css` 末尾新增规则被后续维护覆盖 | 中 | 测试 B 解析数值断言 N > M；注释说明为何必须在文件末尾 |
| 拼音词表未覆盖新增文案 | 中 | 测试 A 强制 FAIL 并打印缺失字 |
| 双源漏改 | 高 | 测试 B 四条字节级守卫 + `prepare.mjs` 构建期护栏 |
| `startRequest` 白名单放宽过界 | 中 | 仅 `ssIsActive()` 为真时放宽；测试 B 断言条件包含 `!ssIsActive()` |
| 设置 DOM 结构变化导致索引漏项 | 低 | 索引从 DOM 实时生成，天然跟随；测试 A 的 chip/alias 校验会暴露失效项 |
| 用户不想要该功能 | — | 开关一键关闭，行为完全回退到现状（层级修复不回退，它是 bug 修复） |
