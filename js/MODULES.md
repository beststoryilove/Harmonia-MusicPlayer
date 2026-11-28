# Harmonia JS 模块结构

> 本文件说明 `js/main.js`（单体文件，约 1.3 万行）中各功能区的职责与关键函数。
> 代码已紧凑化，通过函数名前缀可快速定位：`init*` 初始化、`render*` 渲染、`fetch*` 网络请求、
> `handle*` 事件处理、`update*` 状态更新、`build*` 构造 HTML、`open/close*` 弹窗控制、`st*` 智能过渡。

## 顶层基础设施（文件首部）

| 符号 | 职责 |
|------|------|
| `el(id)` | document.getElementById 简写 |
| `qs(s)` / `qsa(s)` | document.querySelector / querySelectorAll 简写 |
| `safeCall(fn,...)` | 捕获异常的调用包装 |
| `safeJsonParse(v, fb)` | JSON.parse 的 try/catch 包装（顶层存储读取统一使用） |
| `escapeHtml(s)` | HTML 文本转义（含引号，可用于属性上下文） |
| `window.onerror / unhandledrejection` | 全局未捕获错误兜底（console） |

## 功能区概览

| 区段 | 关键函数 | 说明 |
|------|----------|------|
| DOM 缓存 | `dynamicIsland`, `searchInput`, `audioPlayer`... | 全局 DOM 引用（启动时一次性缓存） |
| 状态 | `isPlaying`, `currentSongInfo`, `playlist`, `favorites`, `history`, `playlists`, `harmoniaStats` | 应用状态（顶层 let，多处直接修改） |
| 网络 | `wrappedFetch`（25s 超时 + AbortController）、`withKugouRequestDedup`、本地网关（回环白名单 + 免令牌：`isLoopbackGatewayUrl` / `buildTransHeaders`） | 统一请求与去重 |
| 灵动岛 | `toggleDynamicIsland`, `expandDynamicIsland`, `showDynamicIslandToast` | 灵动岛展开/收起/提示 |
| FAB 竖向灵动岛 | `HarmoniaFabIsland.init`（`js/fab-island.js`） | 玻璃舱展开/收起、舱内轨道跟手拖拽与橡皮筋、松手吸附后按 `data-action` 激活；动作分发在 `main.js` 的 `initFabMenu` |
| 播放控制 | `playSong`, `playFromPlaylist`, `getNextSongId`, `preloadNextSongForGapless`, 无逢隙 `onGaplessEnded` | 播放/切歌/预加载（ended 自动切歌在 `onGaplessEnded`；预加载按音源设置 crossorigin，见 `stApplySourceMediaAttrs`） |
| 3D 丽音 | `ensureSpatial3dSegment`, `ensureSpatial3dAttach`, `applySpatial3dDelay`, `resolveSpatial3dMediaUrl`, `applySpatial3dMediaRoute`, `spatial3dCurrentOriginalUrl`, `stProbeSpatial3dProxyAvailable`, `stResolveNativeAudioUrl`, `getNativeAudioStreamBridge`, `activateSpatial3dForCurrentSong`, `spatial3dFallbackToOriginal`, `stPreloadCorsSafe`；决策纯函数在 `js/lib/spatial3d-audio.js` | Haas 展宽：A/B 混音公共末端把**右声道**经 DelayNode 延时 25ms，关闭旁路 0ms，`setTargetAtTime` 平滑常数 0.01s（算法与常量不得改动）。三端（桌面/网页/移动）均可用，仅按 `AudioContext` 能力禁用。**跨域通路必须在写 `<audio>.src` 与建媒体源节点之前决策**：同源/blob 直连、CORS 探测通过直连、无 CORS 音源（酷狗）走各自的跨源通路；`resolveSpatial3dRoute` 顺序为 本地/桌面 → 已知酷狗代理 → CORS → 代理。**挂图不可逆**：建过 `MediaElementAudioSourceNode` 的元素永久视为已挂图，即使关闭效果后续源仍须 CORS 安全，否则被 taint 永久静音。`dataset.spatial3dOriginalSrc` 恒存未代理原地址、`spatial3dProxied` 标代理通路、`spatial3dKind` 标通路类型（direct/proxy/native）；`stHandoff` 必须先搬这些字段再搬 src，否则代理地址会被当原地址二次编码。**跨源通路分端**：网页端用独立 Cloudflare Worker（`SPATIAL3D_PROXY_BASE`，源码在 `workers/spatial-audio-proxy/`，与旧 Vercel 歌词/图片代理分离）；Android 用应用内原生音频流（`stResolveNativeAudioUrl` → `SongCachePlugin.openStream` → `SongCacheStream`，`harmonia-audio.local` 专用地址，边下边播并落本地缓存，音频不经公网代理）；桌面端维持 Electron 直连。代理可用性用 `stProbeSpatial3dProxyAvailable`（真实音频地址 + `Range: bytes=0-0`，200–299 即通过，成功缓存 5min/失败 30s），**不要**复用 `stProbeProxyRangeSupport`——后者探测固定 jsDelivr 源，而该源自身忽略 Range，会恒判不可用并让本功能静默失效。代理/原生流失败或挂图失败一律回退原地址并保留进度，错误只提示一次、不递归。`applySpatial3dMediaRoute` 只定属性与 dataset、**不写 src**（由调用方写），B 通道必须显式传 `nextSong.source` |
| 智能过渡 | `stTimeUpdateHook`, `stTryStartTransition`, `stChooseEffect`, `stRunBassSwap`, `stPerformEchoOut`, `stRunVolumeMix`, `stEnsureMixer`, `stDetectBpm`, `stMeasureTail`, `stGetSongFeatures`, `stBuildPlan`, `stDetectKeyOf` | DJ 式混音引擎（非音量交叉淡化）：按结尾形态选效果——淡出结尾→bassSwap 低频交接（自建混音台，无需开 EQ，A/B 均可安全入图时）、骤然结尾→echoOut 回声收尾（尾部原料进 BPM 同步延迟反馈拖尾）、尾部静音→静音段浮现、分析失败→音量淡化+响度匹配；启动点吸附 4 拍小节边界，高置信鼓点歌轻对齐速度（±3%）；酷狗分析通路：桌面直连（跨域全放行），网页/手机经自建 cors 代理（Range 能力探测 7 天缓存，不支持则降级淡化）；负缓存分级 noCors 24h/networkFail 1h；分析缓存 localStorage（`stAnalysisCache5`，含 loudnessDb 与 ST6 的 key/energy），回声原料内存缓存 30 首；交接时响度匹配（matchGain 0.5-2）+4s 缓释；**ST6：调性 × 能量双维相容度**——`stBuildPlan` 用 A 尾 × B 头的 chroma/调性（Krumhansl-Schmuckler 24 调 + Camelot 轮相容度）与能量形态（满能量骤停 / 软起）产出**冻结 Plan**：调性冲突缩短同时发声时长（×0.45，下限 2s）、A 尾满能量骤停给足重叠（≥3s）、高相容旁路 B 侧低通、中性档 B 侧低通 700→20000 扫入、冲突档 700→12000（**由暗到亮**，方向恒为 to > from）、高相容 + 两侧 BPM 高置信且差距 ∈(3%,6%] 时变速放宽到 ±6%；调性不可信时一律沿用既有 0.65 + 旁路（零回归）；纯函数（效果选择/响度/匹配增益/代理URL/FFT/chroma/调性/相容度/能量形态/Plan）在 `js/lib/pure.js`。**调性可信度两重门槛**：① `computeHarmonyEvidence` **复音证据**——判定"所有显著谱峰能否被**单一拉伸谐波列**解释"（`f_h = h·f0·√(1+B·h²)`，B 粗到细扫描）：单一基频（含钢琴/钟的拉伸泛音）→ 证据 0；真实和声含多个独立基频 → 证据 ≥1。候选基频取**多个**（能量最强若干峰 + 最低峰）而非"最低峰即基频"——后者是错误假设，颤音素材的最低峰常是基频**下方**的弱边带，会导致真实基频被算错、谐波列整体"对不上"而凭空产生证据（实测颤音有害误报 19.0% → 6.5%）。单音（含 40 次谐波）证据恒为 0，此时 `detectKey` **fail-closed** 返回无效（不回退 bestR），因为一个音高不是"调性"（E 既属 C 大调也属 E 大调）；② 熵折扣 `minEntropy=0.85` + `ST_KEY_CONF_MIN=0.75`（两值与 pure.js 的 `keyConfMin` 缺省值均由单测守卫）。**已知残余**：低音区（82/110Hz）+快颤音（6.5Hz）的边带间距恰约为一个半音，与"两个相隔半音的真实音"在稳态频谱上不可区分（表示层局限） |
| 歌词 | `parseLyrics`（LRC 家族）、`parseWordLyrics`（YRC/QRC）、`parseKugouKrc`（KRC）、`parseTTMLContentToAMLLLines`（TTML）、`renderAMLLLines`, `updateAMLyricsHighlight`, `normalizeAMLLLine`, `amllSetLyricLinesNoBurst`, `applyAMLLProcessConfig`, IndexedDB 缓存 `getCachedLyrics`；**「歌词」面板**：`openLyricsPanel` / `closeLyricsPanel` / `renderLyricsPanel` / `searchNeteaseCandidates` / `probeTtmlForId` / `applyLyricSelection`（详见下节） | 歌词解析/渲染/高亮/缓存。解析优先走 AMLL 官方 parser（`parseLrcLike`/`parseYrc`/`parseQrc`/`parseTTML`），手写实现降级为兜底；高行数歌词由 core 0.6.0 内置的渲染范围门控按需构建（渲染器不降级、行不合并） |
| 搜索 | `searchMusic`, `displaySearchResults`, `updatePagination` | 搜索/结果/分页 |
| 歌曲翻译 | `classifyLyricLanguage` / `classifyKuGouLyricsLanguage`（判定，返回 `{total, foreignLines, verdict}`，verdict ∈ foreign/chinese/unknown）、`shouldTranslateLyricText` / `shouldTranslateKugouLyrics`（决策） | **判定与决策分离**：三档 `translationScope` —— `no-translation`（仅翻无现成译文的外语歌，与旧行为等价）/ `all-foreign`（除明显中文外全翻，`unknown` 含无时间轴歌词也翻）/ `all`（无条件全翻）。旧 `isForeignLyric` / `isKuGouLyricsForeign` 保留为 `classify(...).verdict === 'foreign'` 薄封装，阈值与统计口径未改；普通与酷狗两条通路共用同一套判定/决策 |
| 歌词多语言翻译 | `HarmoniaLyricTranslations`（`normalizeLangTag` / `chinesePriority` / `normalizeEntries` / `pickDefaultLang` / `pickText` / `listLanguages` / `buildPanelState`，`js/lib/lyric-translations.js`）；main.js 侧 `refreshLyricTrPanel` / `buildLyricLinesForRender` / `pickLineTranslation` / `syncLyricTrButton` / `isLyricTranslationVisible` | **社区 TTML 常在一行里带十几种 `x-translation`**，本项目面向中文用户，故：①行模型 `translations: [{lang,text}]` 保留全部语言，`translatedLyric` 仍取中文优先排序后的首条（桌面歌词 / LRC 序列化等旧下游零改动）；②主视图只展示**当前选语**一条，简中优先、其次繁中，**其余语言不进主视图**，只能在右下角翻译小窗里切换；③只有外文译文时翻译**默认关闭**（用户口径），有罗马音时按钮仍保留。**官方 parseTTML 会丢弃语言标签**（`translatedLyric = translations[0].text`，而 `translations[0]` 是文档序首条，12 语 TTML 里常是德语）→ `parseTTMLContentToAMLLLines` 用同一份 TTML 再跑一次手写解析器补回语言维度（`mergeTtmlTranslationLanguages`），官方结果仍是结构与逐字时序的唯一来源。**span 角色必须按显式 role 优先判定**（`spanRoleOf`）：`x-roman` 同样「有 xml:lang、无时序」，旧 `isTranslationSpan` 会把它误判成译文，导致只有罗马音的歌被当成「有译文」、按钮关不掉 |
| 歌单 | `createPlaylist`, `addTrackToPlaylist`, `syncKugouPlaylists`, `renderPlaylists`, `renderSessionBar`, `activateSidebarTab` | 歌单 CRUD（含酷狗同步）。详情头部与会话返回条常驻：滚动容器下移到列表，会话条渲染到 `.sidebar-content` 之外的 `#playlistSessionSlot`，不用 `position:sticky` |
| 酷狗 | `fetchKugouVipDetail`, `loginKugou`, `initKugouQrLogin`, `runKugouVipClaimAndUpgrade` | 酷狗 API 与 VIP。**自定义接口**（设置→实验性功能）经 `KUGOU_API_BASE` 单点覆盖：`normalizeKugouApiBaseInput` / `saveKugouApiBaseOverride` 只做格式校验，写入 `KUGOU_API_BASE_OVERRIDE` 后刷新生效；仅酷狗音源，仅支持 MakcRe/KuGouMusicApi 部署的接口（含本地 `http://127.0.0.1:3000`） |
| 均衡器 | `ensureEqAudioGraph`, `applyEqToGraph`, `persistAndRefreshEqUi` | Web Audio EQ（CORS 探测 + 自动关闭） |
| 分享 | `renderShareCard`, `buildShareEnv`, `ensureShareFontsReady`, `downloadPoster`, `copyPoster` | 分享卡片（三模板 canvas）。绘制在 `js/lib/share-cards.js`，main.js 只负责取数据/等字体/导出。**字体纪律**：绘制前必须 `await document.fonts.ready`，否则 canvas 字形会固化成后备字体 |
| MV | `fetchAndPlayMV`, `setMvPlaceholder` | MV 播放 |
| PiP | `openDesktopLyricsPip`, `openPipPlayer`, `closePipPlayer`, `syncPipLyrics`, `schedulePipLyricsSync`, `computeNextSyncDelayMs`, `adjustLyricsThemeColor` | 画中画（两窗口互斥，封面按 src 指纹更新；歌词同步按行密度自适应节奏；桌面歌词字体颜色随封面亮度自适应：白/黑字切换 + 中间调背景推向对比侧，经 CSS 变量由 updateTheme 换歌时刷新） |
| 主题 | `initTheme`, `toggleTheme` | 主题切换（body.light-theme） |
| 设置 | `saveAllSettings`, `loadTranslationSettings`, `loadVisualSettings`, `loadEqSettings` | 设置持久化 |
| 统计 | `accumulateStats`, `saveStatsThrottled`, `renderStats` | 播放统计（5s 节流落盘） |
| 初始化 | `init()` | 入口（文件主体唯一调用一次，勿重复调用） |

## AMLL 歌词引擎

引擎版本：`@applemusic-like-lyrics/core@0.6.0` + `@applemusic-like-lyrics/lyric@1.1.0`。

**交付方式**：本地 vendor bundle（`js/vendor/amll-core.bundle.mjs`、`js/vendor/amll-lyric.bundle.mjs`、
`css/vendor/amll-core.css`），由 `tools/amll-build/` 用 esbuild 构建（详见该目录 `build.mjs` 头部说明）。
运行时按 `本地 vendor → esm.sh → esm.sh 重试` 顺序加载，CDN 仅作兜底
（原备用源 jsdelivr 在部分网络下已不可达，故改为 esm.sh 重试）。

> ⚠️ **JS 与 CSS 必须同版本**。`main.html` 引用的 `css/vendor/amll-core.css` 要与
> `js/vendor/amll-core.bundle.mjs` 出自同一次构建。二者错配不会报错，但会静默破坏渲染：
> 曾出现引擎升 0.6.0、样式仍为 0.5.1 的事故——0.6.0 改用 mask-image 渐变做逐字高亮，
> 依赖 `--bright-mask-alpha` / `--dark-mask-alpha` 与 `.FmKaba_gradientMask`（0.5.1 样式均无），
> 变量缺失时 JS 兜底双双取 1，渐变两侧同色 → **所有歌词一律全白，失去逐字高亮**。
> 现在由 `tests/js/amll-lyrics.test.js` 的版本一致性用例守住（含类名交叉校验）。

**升级注意（0.5.1 → 0.6.0 的破坏性变更）**：

| 变更 | 影响 |
|------|------|
| `calcLayout(force, immediate)` → `calcLayout(reason)` | 传旧的两个布尔参数会让 `LayoutReasonStrategyMap[reason]` 取到 `undefined` 并在解引用时抛错；须改传 `LayoutReason` 值（取自 core 模块导出，勿硬编码字符串） |
| 渲染门控重构：`isInSight`/`applyAlphaToDom` → `isInRenderRange()` + 行组 `isUiDirty` | 原先「拦截 update + 等尺寸就绪 + 强制 calcLayout」的防构建风暴 hack 与 `renderStyles` 缓存补丁均已移除：0.6.0 只在行进入渲染范围时才 `rebuildElement()`，且用脏标记避免重复写样式 |
| 新增 `updateLyricProcessConfig` / `setEnableAutoSeekDetection` | `applyAMLLProcessConfig` 用前者批量下发优化项与掩码配置，避免多次重建视图 |

**生命周期**：`registerAMLLUnloadCleanup` 在 `pagehide` 时取消自建 rAF 并调用 `dispose()`
（文档「时序与生命周期 · 清理」检查清单）。切换渲染器路径同样会先 `deactivateAMLLRenderer` 再重建。

**解析分工**（官方优先、手写兜底，两条路径都保留以应对社区格式变体）：

| 格式 | 官方 parser | 兜底实现 | 备注 |
|------|------------|---------|------|
| LRC / LRC A2 / SPL / ESLyric | `parseLrcLike` | `pure.js:parseLyrics` | 官方支持 SPL 规范时间戳（毫秒不足 3 位后位补 0）、显式行结尾、行内逐字标记 |
| 网易云 YRC / QQ 音乐 QRC | `parseYrc` / `parseQrc` | `parseWordLyricsLegacy` | 官方额外做「整行圆括号 → 背景行并去括号」等规范化 |
| 酷狗 KRC | —（私有格式） | `parseKugouKrc` | 官方无对应实现 |
| TTML | `parseTTML` | `simpleTTMLToAMLLLines` | 官方支持 Apple 风格 Head Sidecar（`iTunesMetadata` 翻译/音译）、`tts:ruby` 注音、`amll:obscene`、`amll:empty-beat`、`x-bg` 嵌套 |

适配层 `adaptAmllTtmlLines` / `amllLinesToLegacyWordLines` 位于 `js/lib/pure.js`（纯函数，
`node --test` 直接覆盖），`main.js` 中为委托封装。

**注意**：`normalizeAMLLWord` 必须透传 `ruby` / `obscene` / `emptyBeat` / `romanWord`。
这些字段曾在归一化时被重建丢弃，导致解析层解析正确却渲染不出注音与掩码。
其中 `emptyBeat` 是**数值**节拍数（`amll:empty-beat="2"`，官方用 `parseInt` 解析，
写成 `"true"` 会得到 NaN 被丢弃），`obscene` 为布尔。

## 「歌词」面板（`js/lib/lyrics-match.js`）

FAB 的「歌词」入口（`data-action="lyrics"`）→ 三步向导：搜索网易云候选 → 逐候选匹配 AMLLDB TTML → 应用。

| 导出 | 职责 |
|------|------|
| `describeNeteaseCandidates` | 搜索响应 → 候选视图模型（id/title/artists/album/durationMs/matchLevel）。**不重排**——Harmonia `/search` 已按网易云相关度排序，重排会让「弹窗里选的」与「普通播歌自动选的」不一致 |
| `buildTtmlProbeUrls` | 探测/取稿 URL。偏好只决定顺序 |
| `isTtmlDocument` | TTML 文档判定（探测只读前 2KB，靠 `<tt` / ttml 命名空间） |
| `parseFilterRules` / `matchesFilterRules` | 自定义过滤规则（关键词 / `/正则/flags`） |
| `describeLyricSource` | 来源标识 → `{format, formatLabel, sourceLabel}` |

**三条纪律（都有守卫）**：

1. **不重排候选**。理由见上表。守卫：`tests/js/lyrics-match.test.js`。
2. **TTML 必须两源并发竞速**。实测 `amlldb.bikonoo.com` 在浏览器里带 `Origin` 恒 403
   （curl 不带 Origin 才是 200），所以「镜像站优先」在网页端必然失败；单源策略等于
   「总是拿不到 TTML」。`fetchAMLLTTMLByNeteaseId` 与 `probeTtmlForId` 都走两源。
3. **界面上的歌词格式名只能来自 `describeLyricSource`**。`currentLyricSourceKey`
   由 `renderAMLLLines` 统一写入，空歌词路径清空。旧实现把「AMLL TTML → 网易云 QRC」
   写死在弹窗文案里，而真实链路是 TTML → KRC → 网易云官方，文案本身就是错的。

**探测三态**：`hit` / `miss` / `unknown`。**403 归 unknown 而不是 miss**——
那是「我们被挡了」，不是「这首歌没有歌词」。判成 miss 会让用户永远不去选那个
其实有 TTML 的 ID。

**手动指定**存 `localStorage['harmonia.lyrics.manualId']`，键为歌曲指纹
`音源:歌曲ID|歌名`（同 ID 不同源必须分开）。命中时弹窗跳第 2 步并常驻「恢复自动」。

**自定义过滤规则**在**歌词面板底部的折叠区**（`#lyricsPanelFilter`，`setupLyricsPanelFilterUI()`
由 `openLyricsPanel` 懒初始化）——用户是在「歌词不对」的现场发现元数据没过滤干净，就该在那里补规则。
存 `localStorage['harmonia.lyrics.filterRules']`（原始文本）。
**不受**「过滤歌词制作者信息」开关约束——开关只管内置 `isCreditLine` 规则；
用户亲手写的规则却在开关关着时不生效，是解释不通的行为。两者皆空时
`buildCreditFilter()` 仍返回 `null`（保住 `renderAMLLLines` 的零开销路径）。

## Legacy 歌词引擎（`js/lib/lyric-engine.js`）

「经典布局」（`lyricsRendererMode === 'legacy'`）的渲染器。**改编自**
`demos/ttml-lyric-modes/js/`（自研实现，仅借鉴 AMLL 技术方向，未复制其源码），
搬迁为单文件 classic script（UMD，同 `js/lib/pure.js` 的包装；`file://` 下 ESM 会被
CORS 拦截，故不能直接 import demo）。样式在同名 `css/lyric-engine.css`。

**为什么需要**：旧的 legacy 通路用「单列前缀高度 + 单活跃行」模型，
同一时刻只有一行能高亮，且行映射丢掉了 `isBG`/`isDuet`/`agent` —— TTML 的
对唱、背景人声、重叠时间轴三类结构在渲染层被抹平。引擎用「行组 + 嵌套背景行 +
每行独立弹簧」表达它们。

**它是 demo 的「分叉」而非副本**（不能按「保持同步」维护）。与 demo 的 5 处差异
（文件头有同一份清单）：

| # | 差异 | 原因 |
|---|---|---|
| a | `LineGroup` 额外写 `dataset.time` | 主项目点击歌词跳转按 `data-time` 取时间 |
| b | 新增 `relayout()` | 字号/尺寸变化后必须重测组高前缀和 |
| c | `update()` 增加「宿主无尺寸则跳过」守卫 + `ensureSized()` | 移动端面板隐藏时 `clientHeight` 为 0，测量全为 0 会让所有组叠在一处 |
| d | 新增 `mountLyrics()` / `PRESETS` | 装配层与三种动画模式的参数预设 |
| e | `findActiveLines` 改用「前缀最大行尾」剪枝 | demo 用「已见最大行尾」判断早停，等价于「前两行结束就停」，会漏掉更早开始的长行（真实样本 5055 个采样点中 2 个漏行） |

**接线要点**（都在 `main.js`）：`renderLegacyLyricLines` 优先 `setupLyricEngine(list)`，
失败则回退 `renderLegacyLyricLinesFallback`；引擎激活时 `updateAMLyricsHighlight` 与
`UpdateLyricsLayout` 短路（否则两套布局互相覆盖位置）；**窗口标题歌词改由引擎的 rAF
循环更新**（它原本在 `updateAMLyricsHighlight` 里）；循环与播放态成对接线
（`play` 启动 / `pause`·`ended` 停止）—— 只做一侧会分别导致「暂停时空转」或
「暂停态渲染后歌词整首冻结」；跳转走 `controller.seek()` 强制跳位（不跑弹簧）。

**CSS 度量纪律**：滚动数学依赖 `offsetHeight` 准确，因此参与测量的元素**不得**使用
size containment（`contain: strict`/`size`）或常开的 `content-visibility: auto`
（实测会让 130px 的行读成 40px）。字号必须写成
`calc(<N>px * var(--lyrics-size-scale,1))`（背景行等用相对主行的比例），
否则「歌词大小」滑块对它无效。以上两条由 `tests/js/lyric-engine.test.js` 静态守卫。

## 分享卡片（`js/lib/share-cards.js`）

三套模板：`lyric` 歌词签名 1080×1440、`hero` 封面海报 1080×1920、`vinyl` 黑胶 1080×1080。
渲染器签名统一为 `render(ctx, env)`，`env` 由 `main.js` 的 `buildShareEnv()` 组装
（字段：`width/height/song/cover/coverUsable/lyricLines/lyricProgress/accent/dateLabel/plays`）。

**三条纪律**：

1. **绘制前必须等字体**。canvas 的 `font` 一旦解析到后备字体就会固化字形，
   字体随后加载完成也不会重排 —— 这会导致同一张卡片在不同网络条件下观感不一致。
   `ensureShareFontsReady()` 用模块级 Promise 保证只等一次。
2. **不使用中文衬线体**。项目 `css/fonts/` 只内置 PingFang SC 与 SF Pro；
   实测 `serif` 在 Windows 回退宋体、macOS 回退 Songti SC（`measureText` 宽度
   与 SimSun 同为 391.5），跨平台不一致。需要「重量感」时用无衬线 + 负字距。
3. **二维码矩阵是预生成内联的**（版本 3，33×33，ECC=M，内容是项目 GitHub 地址）。
   不引第三方库是为守住「零运行时依赖」。换目标地址需用 qrcode-generator
   重新生成整段矩阵，并重新做一次解码验证。

**两个易踩的坑**（都有回归守卫）：

- **短文本要放大**：无歌词时的歌名兜底、"夜航"这类两字歌名若沿用 104px，
  只占左侧一小块、右边大片留白。渲染器会按宽度自动放大（上限 148px 且不超安全宽度）。
- **歌名兜底不能套用逐字填充**：歌名没有"唱到哪"的概念，
  套用「已唱/未唱」渐变会让一半字莫名变暗，看起来像渲染坏了。
  仅在 `env.lyricLines` 非空时启用填充。

**双源**：本文件在网页端与客户端必须逐字节一致，由
`HarmoniaApp/tests/share-cards-parity.test.js` 守卫（漂移时给出首个差异行号）。

**可视化实验室**：`demos/share-card-lab/`（`node demos/share-card-lab/serve.mjs` 交互浏览，
`tests/screenshot.mjs` 导出 PNG，`tests/render-smoke.mjs` 是渲染冒烟与回归守卫）。

## 站内图片查看器（`js/lib/image-viewer.js`）

酷狗「歌曲评论」的配图点击**不再跳新页**：`main.js` 的评论区把图集交给本模块，
由它在当前页弹出全屏灯箱（原先走 `window.open(src,'_blank')`，客户端里会拉起系统浏览器）。

接口：`window.HarmoniaImageViewer.open({ images, index, origin, onClose })` / `close()` / `isOpen()` / `destroy()`。
`images` 接受 `[{url,label}]` 或 `string[]`；`origin` 是被点的那张缩略图 —— 关闭后焦点回到它。

**四条纪律**（都有守卫）：

1. **节点必须挂 `<body>`**。评论面板 `.player-content-modal` 带 `backdrop-filter`，
   会变成 `position:fixed` 后代的**包含块**，挂进去的遮罩会被裁剪到 360px 面板内。
2. **层级取 2200**：评论区面板 2101、设置态灵动岛 2103、分享卡 3000 —— 稳压评论区又不盖分享卡。
3. **keydown 必须在 capture 阶段**并 `preventDefault()`。`main.js` 的全局键盘监听在 bubble 阶段
   且开头是 `if (e.defaultPrevented) return;` —— capture 先跑才能让 Esc 只关灯箱，不连带关评论面板。
4. **失败兜底里的 `href` 必须过 URL 白名单**（只放行 http(s)/data:image/blob:）。
   图集来自酷狗接口（外部不可信），直接写进 `<a href>` 就等于开一个 `javascript:` 注入面。

**双源**：本模块与 `css/image-viewer.css` 在两份源里必须逐字节一致
（`HarmoniaApp/网页源码/scripts/prepare.mjs` 构建期守卫 + `HarmoniaApp/tests/comments.test.js`）。




- 网络请求统一走 `wrappedFetch`（25s 超时 + AbortController）
- UI 错误通过 `showError(msg, ms)` 显示在灵动岛
- 关键操作（init、login、search、play）外层 try/catch 兜底
- 全局 `window.onerror` / `unhandledrejection` 兜底（console.error）

## 交接模型（智能过渡，2026-10-02 收敛）

智能过渡的**交接**与**状态复位**各由单一函数承载，替代原先 4 份逐字复制的 `finish` 尾段：

| 函数 | 职责 |
|---|---|
| `stHandoff(opts)` | **唯一交接实现**。`opts.nextSong` / `opts.matchGain` / `opts.targetVol` / `opts.onBeforeA`（各 runner 专属的包络复位回调，在 A 侧交接前执行）。B 出错时自行调 `stCleanup` 并返回 `false` —— **返回值仅供诊断，调用点不消费它** |
| `stResetTransitionState(nextSong, matchGain)` | 交接后的公共状态复位：过渡标志、预载句柄、特征交接（下一首→当前）、响度缓释 |

**止血点：交接不再清空 B 的已缓冲数据。** 旧写法是 `audioPlayer.src = audioPlayerB.src`
之后 `audioPlayerB.src = ''` —— 只搬 URL 字符串却丢掉 B 已就绪的缓冲，迫使 A 重新发起请求并
重新缓冲，**这是换歌瞬间卡顿的机制性根因**。现改为：B 仍被 `pause` 且音量归零（不会串音），
但**保留 `src`**，供同 URL 复用。该不变量由
`HarmoniaApp/tests/smart-transition-handoff.test.js` 守卫（`node --test`，逐文件运行）。

⚠️ **两条调用方须知**（评审结论，勿踩）：
1. `stHandoff` 返回 `false` 时降级**已在函数内部完成**，调用点不得依赖返回值决定流程。
2. "不清空 B"是**有条件的**：B 出错分支会先调 `stCleanup` 再提前 return，而 `stCleanup`
   自己的清理带 `if (!audioPlayerB.error)` 守卫 —— 亦即该路径上 `B.src` **不会被清**，
   出错时 B 保留的是失效/过期的 `src`。**交接后不得假设 `B.src` 有有效值**，
   一切"B 是否可用"的判断必须继续走 `gaplessPreloadUrl` / `preloadedOk` 守卫。

**为何不做「角色指针交换」**：曾计划引入 `stActiveRole`，让两个 `<audio>` 交替担任在播角色、
交接只切指针不碰 `src`。**该设计不可行**：音频图按元素建立且不可迁移
（`createMediaElementSource` 每元素仅可建一次），且 A/B 两通道职责不对等 ——
`stMixAGain` 是可听通道（增益=主音量）、`stMixBGain` 是淡化通道（增益=0）且**多一个
`stMixBLP` 低通**。只翻转角色指针而不重绑图通道，会让接手元素挂在增益 0 的链上 → **静音**。
若将来要做，需先解耦"逻辑角色"与"物理图通道"、在交接时交换节点绑定，并补充
**运行时音频证据**（守卫测试无法证明没有静音）。详见实施计划 Task 5 开头。

## 注意事项

- `main.js` 为全局作用域单体脚本，无模块化/构建步骤；新增函数注意命名冲突
- `js/` 目录部署 `main.js`、`stFlacRepair.js`（FLAC/WAV 无损音源尾部修复）、
  `lib/`（`pure.js` 纯函数库、`lyric-engine.js` legacy 歌词引擎、`image-viewer.js` 站内图片查看器）与 `MODULES.md`
- 顶层 localStorage 读取必须走 `safeJsonParse`，避免存储损坏导致整站白屏
- `init()` 只在文件主体执行一次（`<script defer>` 加载），勿在 DOMContentLoaded 中再次调用
- 动态 import 的相对说明符须以 `./` 开头并以 `document.baseURI` 归一：`main.js` 位于 `/js/` 下，
  直接用 `'js/vendor/x.mjs'` 会被当成裸模块说明符而解析失败
