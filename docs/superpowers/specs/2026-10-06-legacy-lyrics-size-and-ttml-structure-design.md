# Legacy 歌词大小接入 + TTML 结构回填（对唱/背景/重叠）设计

日期：2026-10-06
状态：已经用户确认的设计（问题 1 范围：主界面 + 移动全屏；问题 2 形态：嵌套背景行方案；实现路径：回填 demo 引擎；三动画模式共用新布局）

## 背景

Harmonia 主播放器（`Harmonia/`）歌词有两条渲染通路：AMLL 组件（默认）与
legacy（`body.lyrics-renderer-legacy`，设置里「原先默认歌词展示」）。
当前存在两个问题：

1. **歌词大小滑块（Aa，50%–150%）只对 AMLL 生效**：
   滑块写入根元素 CSS 变量 `--lyrics-size-scale`（`js/main.js` `setupLyricsSizeUI`），
   但该变量只在 `css/lyrics.css` 的 AMLL 字号规则里被引用；
   legacy 的字号全部是写死的像素值：
   - 主界面：`.lyrics>.item>p{font-size:40px}`、`.lyrics>.item .lyric-roman{font-size:28px}`
     （`css/player.css`）；翻译/音译行 28px/26px 是 `renderLegacyLyricLines`
     里的 JS 内联样式（`js/main.js` ≈L6230/L6237）。
   - 移动全屏：`css/responsive.css` 四档媒体查询写死
     `32/28/24/20px !important`（正文）与配套 translation 字号。
2. **legacy 通路丢失 TTML 的对唱/背景行/重叠时间轴结构**：
   - `renderLegacyLyricLines` 行映射丢掉 `isBG/isDuet/agent/isPriorityBg`；
   - `findActiveLyricIndex` 只返回单个活跃行，legacy 滚动是
     「单列前缀高度 + 单活跃行」模型，无法表达同一时刻多行活跃；
   - 该问题在 `Harmonia/demos/ttml-lyric-modes/README.md`（40–49 行）已有根因
     记录，并给出「回填建议（未实施）」。demo 中已有一套带 99 项测试的
     自研引擎（非 AMLL 代码移植，仅借鉴技术方向）。

## 目标

- legacy 通路下，歌词大小滑块与 AMLL 行为一致（主界面 + 移动全屏生效）；
- legacy 通路下，正确渲染 TTML 的对唱（左右/着色）、背景行（嵌套折叠展开）、
  重叠时间轴（同刻多行共存同屏）；
- 视觉优先 / 性能优先 / 预览三种动画模式共用新布局，仅动画参数不同；
- 桌面歌词、PiP、标题歌词、点击 seek 等既有行为不回归。

## 非目标

- 不改动 AMLL 通路的行为；
- 不改动 demo（`Harmonia/demos/ttml-lyric-modes/`）本身；
- 不引入第三方依赖、不改用 ES module（主项目是 classic script + `file://` Electron）。

## 设计

### 第 1 部分 · 歌词大小接入 legacy

CSS（`css/player.css`、`css/responsive.css`）：

- legacy 相关字号全部改为 `calc(<N>px * var(--lyrics-size-scale, 1))`：
  - 主界面 `.lyrics>.item>p`（40px）、`.lyrics>.item .lyric-roman`（28px）、
    `.word-lyric` 及 `body.mobile-lyrics-fullscreen .word-lyric`（28px）；
  - 移动全屏四档媒体查询中正文 `32/28/24/20px !important` 与配套
    `.lyric-translation` 字号（`!important` 与 `calc()` 可并存）。
- 保留现有视觉比例不变（100% 时与当前完全一致）。

JS（`js/main.js`）：

- `renderLegacyLyricLines`：删除音译 26px / 翻译 28px 内联样式，
  由 CSS 类（`.lyric-roman` / `.lyric-translation`）承担，并补上
  `.lyrics>.item .lyric-translation` 的字号规则（28px × scale）。
- `setupLyricsSizeUI.applySizeScale`：拖动实时预览与松手落盘后，
  触发一次防抖重测：
  - 旧 legacy 渲染：`rebuildLyricsMetrics(amLyricsData)` + 按当前
    `lastLyric` 重跑 `UpdateLyricsLayout`；
  - 新引擎激活时（见第 2 部分）：调 `engine.relayout()`（重测组高并强制重排）。

### 第 2 部分 · 回填 demo 引擎到 legacy 通路

新文件 `Harmonia/js/lib/lyric-engine.js`（classic IIFE，挂
`window.HarmoniaLyricEngine`；文件头注明「改编自 demos/ttml-lyric-modes，
该引擎为自研实现，仅借鉴 AMLL 技术方向」）：

| 来源（demo） | 内容 | 备注 |
|---|---|---|
| `js/model.js` | `normalizeLines` / `roleOf` / 活动行集合查询 | 纯函数 |
| `js/engine/optimize.js` | `optimizeLines`（空白折叠、行/词时间对齐、连续背景行折叠、主/背景行时间同步、非刻意重叠清洗、起唱提前）+ `buildGroups`（背景行挂入主行组） | 纯函数 |
| `js/engine/spring.js` | `Spring` 阻尼谐振子解析解 | 纯函数 |
| `js/engine/line.js` | `LineElement` / `LineGroup`（嵌套背景行、WAAPI 逐字、延迟构建、teardown） | DOM |
| `js/engine/layout.js` | `LyricLayoutEngine`（逐行弹簧滚动、像素 overscan 剔除、雾化模糊） | DOM |
| `js/dom.js` | `setStyle/toggleClass` 写入去重原语 | 内联进同文件 |

- 数据流：`renderAMLLLines` 产出的 `normalizedLines`（已含
  `isBG/isDuet/agent/isPriorityBg`，毫秒时间轴）→ `renderLegacyLyricLines`
  改为调用 `HarmoniaLyricEngine.mountLyrics(host, lines, { preset })`：
  规范化 → `optimizeLines` → `buildGroups` → `mount/setGroups`。
- `renderLegacyLyricLines` 的行映射**补上 `isBG/isDuet/isPriorityBg/agent`**
  （同时惠及引擎不可用时的旧 fallback 渲染——根因之一即此处丢字段）。
- 动画模式映射（三模式共用同一布局与数据流）：
  - 视觉优先 = 引擎默认参数（弹簧 + blur + 级联 + 逐字）；
  - 性能优先 = `{enableBlur:false, dynamic:false, baseDelay:0}`（≈ demo P3，最低开销）；
  - 预览 = 更慢的弹簧参数 + 现有预览观感（弹簧收敛更缓、保留轻景深）。
- 兼容层：
  - `amLyricsData` 形状保持不变（标题歌词合成、桌面歌词推送、PiP、
    署名过滤、`updateLyricsAvailability` 均不感知引擎）；
  - 组元素挂 `dataset.time`（主行 startTime 秒），保留 `amLyrics` 上的
    click → seek 委托；对唱/背景行可被点中（data.time 取所属组主行时间）。
  - 引擎初始化/更新抛错时 try/catch 回退到现有旧渲染路径（代码保留）。

### 第 3 部分 · 调度接入、CSS 与测试

调度（`js/main.js`）：

- 引擎激活时，现有 rAF 驱动点（时间推进 / `updateAMLyricsHighlight`
  所在循环 / 逐字进度循环）改为调 `engine.step(delta, ms, isPlaying)`；
  WAAPI 逐字动画由引擎管理，旧 `span.word-lyric` 进度循环停用；
  **标题歌词跟随**：旧通路的标题更新发生在 `updateAMLyricsHighlight` 内，
  该函数被短路后，必须由引擎帧循环接管 `composeTitleLyricText`，
  否则 legacy 模式下窗口标题不再逐句更新；
- seek / 歌曲切换 / 渲染模式切换：`engine` 重建，或 `engine.seek()` 强制跳位
  （不跑弹簧——否则拖动进度条后歌词会从旧位置缓慢爬过来）；
- 点击歌词跳转：`amLyrics` 的 click 委托原本只认 `.item`，需扩展为
  `.item, .eng-group`（引擎的行组带 `dataset.time`，语义与旧通路一致）；
- 窗口 resize：引擎自带 `mount` 时的 resize 监听，另需在移动全屏
  进入/退出时强制 relayout。

CSS：

- 新文件 `Harmonia/css/lyric-engine.css`（取自 demo `css/engine.css`，
  类名统一加前缀避免与 demo 冲突；`main.html` 增加一个 `<link>`）：
  - 字号全部 `calc(Npx * var(--lyrics-size-scale,1))`；
  - 补移动全屏下引擎字号档位（沿用 responsive.css 的四档断点体系）；
  - 对唱：`data-role="duet"` 右对齐 + 声部色；背景行嵌套展开动画；
- 静态守卫：测试断言参与 `offsetHeight` 测量的元素类不得使用
  `content-visibility:auto`（常开）或 size containment（demo `css-guards` 教训）。

测试（`node --test`，零依赖）：

- 新增 `Harmonia/tests/js/lyric-engine.test.js`：
  - 纯函数：规范化、`optimizeLines`（背景行时间同步、连续背景折叠、
    非刻意重叠清洗）、`buildGroups`（背景行未关联时不丢弃）；
  - 真实样本：`demos/ttml-lyric-modes/samples/real-3402223603.ttml`
    （或 `samples/` 内等价样本）断言对唱/背景/重叠计数与 demo README 口径一致；
  - 大小缩放守卫：CSS 文本断言 legacy 字号规则均含 `--lyrics-size-scale`。
- 更新 `Harmonia/README.md`「已知限制」：删除/改写「LRC 无法显示多声部」
  相关注释中涉及 legacy 通路的部分（保持事实准确）。

## 风险与权衡

- `main.js` 已 1.6 万行：引擎独立成 `js/lib/lyric-engine.js`，
  `main.js` 只加 ~150 行胶水，避免继续膨胀；
- WAAPI 逐字：引擎的 `dynamic` 参数由动画模式预设决定（性能优先关闭）；
  经核实 `lyricsSettings.wordLyricsEnabled` 在本项目中**只做 UI 同步、不参与渲染**
  （`js/main.js` 全文仅 3 处引用），因此不把它接进引擎 —— 避免引入行为变更；
- `calc()` 与 `!important` 组合在目标浏览器（Chromium）无兼容问题；
- 弹簧动画与三种既有动画模式的过渡参数不同源：新模式下 CSS transition
  不再承担行位移（引擎接管），`getLyricsItemTransition` 仅作用于旧 fallback。

## 验收标准

1. legacy 模式拖动 Aa 滑块：主界面与移动全屏字号实时变化，位置正确无压叠；
2. 用带对唱/背景/重叠的 TTML（如 real-3402223603.ttml）在 legacy 模式播放：
   背景行嵌在主行内折叠/展开、对唱行着色分区、重叠区间多行同屏；
3. 三种动画模式在 legacy 下均能正确渲染上述结构（仅动画手感不同）；
4. AMLL 模式行为不变；桌面歌词 / PiP / 标题歌词 / 点击 seek 不回归；
5. `node --test`（新增 + 既有）全部通过。
