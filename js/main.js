const el=id=>document.getElementById(id);
const qs=s=>document.querySelector(s);
const qsa=s=>document.querySelectorAll(s);
function safeCall(fn,...args){try{return fn(...args);}catch(e){console.error("[Error]",fn.name||"?",e.message);return null;}}
/* H7 守卫：HarmoniaLib 若未加载（js/lib/pure.js 缺失/404/CSP），注入最小兜底避免后续委托抛 ReferenceError */
if (typeof HarmoniaLib === 'undefined' || typeof HarmoniaLib.escapeHtml !== 'function') {
  console.error('[H][fatal] HarmoniaLib 未加载（js/lib/pure.js 缺失或加载失败），已注入最小兜底');
  var _fallbackEscape = function(s){return String(s||'').replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});};
  var _fallbackNormSrc = function(s){return s==='kugou'?'kugou':'netease';};
  HarmoniaLib = {
    escapeHtml: _fallbackEscape,
    formatTime: function(sec){var n=Number(sec);if(!isFinite(n)||n<0)n=0;var m=Math.floor(n/60),s=Math.floor(n%60);return m+':'+(s<10?'0':'')+s;},
    normalizeMusicSource: _fallbackNormSrc,
    normalizeTrack: function(t,f){t=(t&&typeof t==='object')?t:{};return Object.assign({},t,{source:_fallbackNormSrc(t.source||f||'netease')});},
    parseLyrics: function(){return [];}
  };
}
/* 多语言歌词翻译库守卫：js/lib/lyric-translations.js 未加载时（404/CSP/同步遗漏）
   注入「单条译文 + 无中文优先级」的退化实现——此时行为回到改造前，
   不能让整首歌词因为一个小窗依赖挂掉。 */
if (typeof HarmoniaLyricTranslations === 'undefined' || typeof HarmoniaLyricTranslations.normalizeEntries !== 'function') {
  console.error('[H][fatal] HarmoniaLyricTranslations 未加载（js/lib/lyric-translations.js 缺失或加载失败），已注入最小兜底');
  var _ltTag = function(v){ return String(v == null ? '' : v).trim().replace(/_/g,'-').toLowerCase(); };
  var _ltEntries = function(list){
    var arr = Array.isArray(list) ? list : [];
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      var o = (arr[i] && typeof arr[i] === 'object') ? arr[i] : { text: arr[i] };
      var t = String(o.text == null ? '' : o.text).replace(/\s+/g,' ').trim();
      if (t) out.push({ lang: _ltTag(o.lang != null ? o.lang : o.language), text: t });
    }
    return out;
  };
  HarmoniaLyricTranslations = {
    normalizeLangTag: _ltTag,
    normalizeEntries: _ltEntries,
    languageLabel: function(l){ var t = _ltTag(l); return t || '未标注'; },
    listLanguages: function(list){ return _ltEntries(list).map(function(e){ return { lang: e.lang, label: e.lang || '未标注', count: 1 }; }); },
    pickText: function(list, lang){ var arr = _ltEntries(list); for (var i=0;i<arr.length;i++) if (arr[i].lang === _ltTag(lang)) return arr[i].text; return arr.length ? arr[0].text : ''; },
    pickDefaultLang: function(list){ var arr = _ltEntries(list); return arr.length ? arr[0].lang : ''; },
    hasChineseTranslation: function(list){ return _ltEntries(list).some(function(e){ return /^zh(?:-|$)/.test(e.lang); }); },
    buildPanelState: function(lines){
      var trans = [], roman = [];
      (Array.isArray(lines) ? lines : []).forEach(function(ln){
        (Array.isArray(ln && ln.translations) ? ln.translations : []).forEach(function(e){ trans.push(e); });
        (Array.isArray(ln && ln.romanizations) ? ln.romanizations : []).forEach(function(e){ roman.push(e); });
      });
      return {
        hasTranslation: trans.length > 0,
        hasRoman: roman.length > 0,
        romanLangs: [],
        langs: HarmoniaLyricTranslations.listLanguages(trans),
        defaultLang: _ltEntries(trans).length ? _ltEntries(trans)[0].lang : '',
        defaultTranslationOn: HarmoniaLyricTranslations.hasChineseTranslation(trans),
        hasLatinOnly: false
      };
    }
  };
}
/* 「歌词」面板纯函数库守卫：js/lib/lyrics-match.js 未加载时（404/CSP/同步遗漏）
   注入退化实现——候选全部标 weak、TTML 判定恒假、过滤规则恒不命中。
   降级后向导仍能用（用户照样能看到候选列表并点选），只是没有 TTML 徽标，
   不能让一个小库缺失把整首歌的歌词链路打挂。 */
if (typeof HarmoniaLyricsMatch === 'undefined' || typeof HarmoniaLyricsMatch.describeNeteaseCandidates !== 'function') {
  console.error('[H][fatal] HarmoniaLyricsMatch 未加载（js/lib/lyrics-match.js 缺失或加载失败），已注入最小兜底');
  HarmoniaLyricsMatch = {
    AMLL_TTML_DB_MIRROR: 'https://amlldb.bikonoo.com/ncm-lyrics/',
    AMLL_TTML_DB_GITHUB: 'https://raw.githubusercontent.com/amll-dev/amll-ttml-db/main/ncm-lyrics/',
    normalizeNeteaseSearchText: function (v) { return String(v || '').replace(/\s+/g, ' ').trim(); },
    splitArtistCandidates: function (a) { return String(a || '').split(/[、,，/&+;；\s]+/).filter(Boolean); },
    describeNeteaseCandidates: function (items) {
      if (!Array.isArray(items)) return [];
      var out = [];
      for (var i = 0; i < items.length; i++) {
        var it = items[i] || {};
        var id = String(it.id || it.songId || '').trim();
        if (!id) continue;
        out.push({
          id: id, title: String(it.name || ''), artists: '', album: '',
          durationMs: Number(it.duration) || 0, matchLevel: 'weak'
        });
      }
      return out;
    },
    buildTtmlProbeUrls: function (id, preferred) {
      var enc = encodeURIComponent(String(id || '').trim());
      if (!enc) return [];
      var m = 'https://amlldb.bikonoo.com/ncm-lyrics/' + enc + '.ttml';
      var g = 'https://raw.githubusercontent.com/amll-dev/amll-ttml-db/main/ncm-lyrics/' + enc + '.ttml';
      return preferred === 'github' ? [g, m] : [m, g];
    },
    isTtmlDocument: function () { return false; },
    parseFilterRules: function () { return { rules: [], invalid: [] }; },
    matchesFilterRules: function () { return false; },
    describeLyricSource: function () { return { format: 'lrc', formatLabel: 'LRC', sourceLabel: '未知来源' }; }
  };
}
/* 全局未捕获错误兜底：避免静默失败 */
window.addEventListener('error', e => console.error('[H][uncaught]', e.message || e.error));
window.addEventListener('unhandledrejection', e => console.error('[H][unhandledrejection]', e.reason));/* 时间显示预览条（顶部定义，确保设置弹窗打开入口可见） */
/* 预览条动画 */
let tpPreviewTimer = null;
function updateTimeDisplayPreview(){
  const currentEl = document.getElementById('tpCurrent');
  const durationEl = document.getElementById('tpDuration');
  const bar = document.querySelector('.time-preview-bar');
  if (!currentEl || !durationEl || !bar) return;
  /* 清除旧动画 */
  if (tpPreviewTimer){ clearInterval(tpPreviewTimer); tpPreviewTimer = null; }
  bar.classList.add('animating');
  let sec = 0;
  const total = 180; /* 3 分钟 */
  function tick(){
    /* 设置弹窗已关闭则停止预览，避免常驻定时器 */
    if (!settingsModalOverlay.classList.contains('active')) {
      clearInterval(tpPreviewTimer);
      tpPreviewTimer = null;
      return;
    }
    if (timeDisplayMode === 'remaining'){
      durationEl.textContent = '-' + formatTime(Math.max(0, total - sec));
    } else {
      durationEl.textContent = formatTime(total);
    }
    currentEl.textContent = formatTime(sec);
    sec++;
    if (sec > total) sec = 0;
  }
  tick();
  tpPreviewTimer = setInterval(tick, 1000);
}
function updatePlaylistMenuBtns(){
  const addBtn=document.getElementById('pmAddToPlaylist');
  const removeBtn=document.getElementById('pmRemoveFromPlaylist');
  if(!addBtn||!removeBtn)return;
  const inAnyPlaylist=currentSongData&&currentSongData.id&&
    Object.values(playlists).some(pl=>pl.tracks.some(t=>t.id===currentSongData.id&&getSongSource(t)===getSongSource(currentSongData)));
  addBtn.style.display=inAnyPlaylist?'none':'';
  removeBtn.style.display=inAnyPlaylist?'':'none';
}
const dynamicIsland = document.getElementById('dynamicIsland');
const dynamicIslandClose = document.getElementById('dynamicIslandClose');
const playlistsGrid = document.getElementById('playlistsGrid'); // 显式声明，避免隐式全局（named access）
const searchInput = document.getElementById('searchInput');
const searchButton = document.getElementById('searchButton');
const searchResults = document.getElementById('searchResults');
const albumArt = document.getElementById('albumArt');
const albumArtContainer = document.getElementById('albumArtContainer');
const nowPlayingTitle = document.getElementById('nowPlayingTitle');
const nowPlayingArtist = document.getElementById('nowPlayingArtist');
const progressBar = document.getElementById('progressBar');
const progress = document.getElementById('progress');
const currentTimeDisplay = document.getElementById('currentTime');
const durationDisplay = document.getElementById('duration');
const playButton = document.getElementById('playButton');
const prevButton = document.getElementById('prevButton');
const nextButton = document.getElementById('nextButton');
/* let 而非 const：已挂图的元素只能加载 CORS-clean 内容（MediaElementAudioSourceNode 一旦挂上，
   喂无 CORS 地址会 taint 整个图 → 静音但进度照走）。要播放这类源只能换一个从未挂图的元素，
   见 spatial3dReplaceMediaElement()。
   注意：Web Audio 节点与元素永久绑定，换元素后旧元素不可复用。 */
let audioPlayer = document.getElementById('audioPlayer');
const loadingIndicator = document.getElementById('loadingIndicator');
const errorMessage = document.getElementById('errorMessage');
const pagination = document.getElementById('pagination');
const volumeSlider = document.getElementById('volumeSlider');
const volumeTrackContainer = document.getElementById('volumeTrackContainer');
const progressTrackContainer = document.getElementById('progressTrackContainer');
const repeatBtn = document.getElementById('repeatBtn');
const playModeBtn = document.getElementById('playModeBtn');
const playlistItems = document.getElementById('playlistItems');
const clearPlaylist = document.getElementById('clearPlaylist');
const saveWallpaperBtn = document.getElementById('saveWallpaperBtn');
const shareMusicBtn = document.getElementById('shareMusicBtn');
const desktopLyricsBtn = document.getElementById('desktopLyricsBtn');
const pipDesktopLyricsBtn = document.getElementById('pipDesktopLyricsBtn');
const settingsToggle = document.getElementById('settingsToggle');
const settingsModalOverlay = document.getElementById('settingsModalOverlay');
const settingsModalClose = document.getElementById('settingsModalClose');
const enableTranslation = document.getElementById('enableTranslation');
const translationScopeRadios = document.querySelectorAll('input[name="translationScope"]');
const apiTokenInput = document.getElementById('apiTokenInput');
const transEndpointSelect = document.getElementById('transEndpointSelect');
const transBaseUrlInput = document.getElementById('transBaseUrlInput');
const transModelInput = document.getElementById('transModelInput');
const autoRetryToggle = document.getElementById('autoRetryToggle');
const thinkingModeToggle = document.getElementById('thinkingModeToggle');
const testApiBtn = document.getElementById('testApiBtn');
const saveSettingsBtn = document.getElementById('saveSettingsBtn');
const transPromptInput = document.getElementById('transPromptInput');
const transPromptPreviewBtn = document.getElementById('transPromptPreviewBtn');
const transPromptResetBtn = document.getElementById('transPromptResetBtn');
const transPromptPreview = document.getElementById('transPromptPreview');
const transPromptFixed = document.getElementById('transPromptFixed');
const transPromptPresetSelect = document.getElementById('transPromptPresetSelect');
const eqEnabledToggle = document.getElementById('eqEnabledToggle');
const eqPresetSelect = document.getElementById('eqPresetSelect');
const eqPreampSlider = document.getElementById('eqPreampSlider');
const eqPreampValue = document.getElementById('eqPreampValue');
const eqResetBtn = document.getElementById('eqResetBtn');
const eqStatusChip = document.getElementById('eqStatusChip');
const eqStatusText = document.getElementById('eqStatusText');
let eqBandSliders = document.querySelectorAll('.eq-band-slider[data-band-index]');
let eqBandValueEls = document.querySelectorAll('.eq-band-value[data-band-value]');
function refreshEqSliderRefs() {
eqBandSliders = document.querySelectorAll('.eq-band-slider[data-band-index]');
eqBandValueEls = document.querySelectorAll('.eq-band-value[data-band-value]');
}
const menuToggle = document.getElementById('menuToggle');
const sidebar = document.getElementById('sidebar');
const sidebarOverlay = document.getElementById('sidebarOverlay');
const sidebarClose = document.getElementById('sidebarClose');
const sidebarTabs = document.querySelectorAll('.sidebar-tab');
const amBackground = document.querySelector('.am-background');
const amLyrics = document.getElementById('amLyrics');
const amllStatus = document.getElementById('amllStatus');
const lyricsRendererModeRadios = document.querySelectorAll('input[name="lyricsRendererMode"]');
/* AMLL 引擎：优先使用仓库内 vendor bundle（tools/amll-build 构建，自包含、无外部依赖）。
   CDN 仅作兜底——实测 jsdelivr 在部分网络下不可达，故兜底列表以 esm.sh 为主。
   版本必须与 tools/amll-build/package.json 保持一致：core 0.6.0 / lyric 1.1.0。
   ★ 路径必须以 ./ 开头：动态 import 的说明符若不以 ./ / ../ / 协议开头，
     会被当作裸模块说明符交给模块解析器（浏览器无 import map 时直接抛
     "Failed to resolve module specifier"，从而静默落入 CDN 兜底）。
   ★ core 0.5.1 → 0.6.0 为破坏性升级：calcLayout 由 (force, immediate) 两个布尔参数
     改为单个 LayoutReason 值。相关调用点见 amllSetLyricLinesNoBurst / attemptLoad。 */
const AMLL_VENDOR_CORE_URL = './js/vendor/amll-core.bundle.mjs';
const AMLL_VENDOR_LYRIC_URL = './js/vendor/amll-lyric.bundle.mjs';
/* 动态背景按需模块（BackgroundRender/MeshGradientRenderer + @pixi/*，约 363KB）。
   2026-10-31 引擎拆分后歌词 core 不再导出背景渲染器，故动态背景必须单独加载本文件；
   默认关 ⇒ 默认会话不下载/解析它。见 js/vendor/THIRD-PARTY-NOTICES.txt。 */
const AMLL_VENDOR_BG_URL = './js/vendor/amll-bg.bundle.mjs';
const AMLL_CORE_ESM_URL = 'https://esm.sh/@applemusic-like-lyrics/core@0.6.0?bundle';
const AMLL_LYRIC_ESM_URL = 'https://esm.sh/@applemusic-like-lyrics/lyric@1.1.0?bundle';
const AMLL_TTML_DB_MIRROR = 'https://amlldb.bikonoo.com/ncm-lyrics/';
const AMLL_TTML_DB_GITHUB = 'https://raw.githubusercontent.com/amll-dev/amll-ttml-db/main/ncm-lyrics/';
const AMLL_TTML_SOURCE_KEY = 'amllTtmlSource';
let AMLL_TTML_DB_BASE = localStorage.getItem(AMLL_TTML_SOURCE_KEY) === 'github' ? AMLL_TTML_DB_GITHUB : AMLL_TTML_DB_MIRROR;
const rightcontent = document.getElementById('rightcontent');
const lyricsToggleBtn = document.getElementById('lyricsToggleBtn');
const trToggleBtn = document.getElementById('trToggleBtn');
/* 翻译小窗：锚定在 trToggleBtn 正上方的玻璃浮层（结构见 main.html）。
   放这里与按钮同批取，避免初始化顺序变化时拿到 null。 */
const trPanel = document.getElementById('lyricsTrPanel');
const originalTitle = "Harmonia - 音乐播放器";
const enableWordLyrics = document.getElementById('enableWordLyrics');
const enableWordLyricJump = document.getElementById('enableWordLyricJump');
const neteaseProxyInput = document.getElementById('neteaseProxyInput');
const musicSourceRadios = document.querySelectorAll('input[name="musicSource"]');
const kugouQualityRadios = document.querySelectorAll('input[name="kugouAudioQuality"]');
const kugouVipStatusText = document.getElementById('kugouVipStatusText');
const kugouVipStatusPill = document.getElementById('kugouVipStatusPill');
const kugouVipDetailText = document.getElementById('kugouVipDetailText');
const kugouVipProgressText = document.getElementById('kugouVipProgressText');
const kugouVipRefreshBtn = document.getElementById('kugouVipRefreshBtn');
const kugouVipAutoBtn = document.getElementById('kugouVipAutoBtn');
const kugouVipAutoToggle = document.getElementById('kugouVipAutoToggle');
const krcRemoveCreditsToggle = document.getElementById('krcRemoveCreditsToggle');
const desktopLyricsToggle = document.getElementById('desktopLyricsToggle');
const crossfadeToggle = document.getElementById('crossfadeToggle'); // 已并入歌曲过渡，元素不存在时为 null
const smartTransitionToggle = document.getElementById('smartTransitionToggle'); // 已并入歌曲过渡，元素不存在时为 null
const stMixDurationSlider = document.getElementById('stMixDurationSlider'); // 设置项已移除，元素不存在时为 null
const stMixDurationValue = document.getElementById('stMixDurationValue');
const songTransitionToggle = document.getElementById('songTransitionToggle');
const miniPlayerLyricsPillToggle = document.getElementById('miniPlayerLyricsPillToggle');
const spatial3dToggle = document.getElementById('spatial3dToggle'); // 3D 丽音开关；元素不存在时为 null

/* ============ 媒体事件接线的可重放登记表（audioPlayer 可能被整体替换） ============
   为什么需要：spatial3dReplaceMediaElement() 会用一个从未挂图的新 <audio> 换掉
   audioPlayer（MediaElementAudioSourceNode 与元素永久绑定，旧元素不可复用）。
   而下面所有对 audioPlayer 的事件接线，原本都是在脚本求值时一次性绑死在
   **当时那个元素**上——换元素后它们全部留在已被替换的旧元素，新元素能出声，
   但进度/时长不刷新、逐字歌词与 AMLL 帧循环不启动（真实故障：0:00 / 0:00 + 逐字不渲染）。

   所以接线一律经 onAudioPlayerMediaEvent() 登记：调用点位置不动（注册时机与原来逐字一致），
   额外把 [type, handler] 记进 audioPlayerMediaWiring；换元素后由
   wireAudioPlayerMediaElement(新元素) 把整张表重放一遍。
   登记表用 var 而非 const/let：§185 以下的换元素函数与脚本末尾的初始化都可能先于它求值，
   函数声明 + var 的组合可避免 TDZ（同 spatial3d 引导块的历史事故类型）。 */
var audioPlayerMediaWiring = [];
function onAudioPlayerMediaEvent(type, handler) {
/* 登记 + 立即绑到「当前」audioPlayer。两件事都必须做：
   只登记不绑 → 本次会话的现有元素没有反应；只绑不登记 → 换元素后无从重放。 */
try { audioPlayerMediaWiring.push([type, handler]); } catch (_) {}
try { audioPlayer.addEventListener(type, handler); } catch (e) {
  console.warn('[MediaWiring] 绑定 ' + type + ' 失败:', e && e.message);
}
}
function wireAudioPlayerMediaElement(el) {
/* 在一个元素上重放整张接线表。幂等边界：只用于「全新元素」（旧元素已被替换掉），
   因此不需要去重——重复调用同一个元素才会重复绑定，而调用方只在换元素时调它。 */
if (!el || !audioPlayerMediaWiring.length) return false;
let bound = 0;
for (const pair of audioPlayerMediaWiring) {
try { el.addEventListener(pair[0], pair[1]); bound++; } catch (e) {
  console.warn('[MediaWiring] 重放 ' + pair[0] + ' 失败:', e && e.message);
}
}
console.info('[MediaWiring] 已把 ' + bound + ' 处接线重放到新元素');
return bound > 0;
}

/* ================= 3D 丽音（Haas 展宽，spatial3d） =================
   右声道延时约 25ms 产生双耳时间差 → 声场展宽（哈斯技巧）；delayTime=0 时完全透明。
   段为 A/B 混音公共末端：stMixAHP / stMixBHP 均汇入段输入，过渡期间两通道效果连续。
   跨平台：网页/移动端在写 src 前先选 CORS 安全地址（必要时经自带代理），只对安全源建段；
   无 CORS 源挂图会被 taint 永久静音，与自建混音台同一约束。 */
const SPATIAL3D_KEY = 'spatial3dEnabled';
const SPATIAL3D_RAMP_SECONDS = 0.01; // delayTime 平滑时长，避免切换爆音
let spatial3dIn = null;   // 段输入节点；null = 段未建（图未就绪/建段失败）
let spatial3dDelay = null; // DelayNode；开关只拨动 delayTime，链路常驻
function spatial3dEnabled() {
/* 注意：catch 必须留痕。2026-09-25 事故中，本函数因 TDZ 抛 ReferenceError 却被
   静默吞成 false，导致上层「开关已开」判定失败、整块引导被跳过且无任何日志。 */
try { return localStorage.getItem(SPATIAL3D_KEY) === 'true'; }
catch (e) { console.warn('[Spatial3d] 读取开关失败:', e && e.message); return false; }
}
function ensureSpatial3dSegment() {
/* 幂等建段：In → 上混(显式2声道) → Splitter → (L直通, R→Delay) → Merger → destination。
   上混增益解决单声道源：Splitter 为 discrete 显式 2 声道，mono 直入会让右声道静音。 */
if (!stMixCtx || spatial3dIn) return spatial3dIn;
try {
const input = stMixCtx.createGain();
const upmix = stMixCtx.createGain();
upmix.channelCount = 2;
upmix.channelCountMode = 'explicit';
upmix.channelInterpretation = 'speakers';
const splitter = stMixCtx.createChannelSplitter(2);
const merger = stMixCtx.createChannelMerger(2);
const delay = stMixCtx.createDelay(0.2);
delay.delayTime.value = 0;
input.connect(upmix);
upmix.connect(splitter);
splitter.connect(merger, 0, 0);
splitter.connect(delay, 1);
delay.connect(merger, 0, 1);
merger.connect(stMixCtx.destination);
spatial3dIn = input;
spatial3dDelay = delay;
} catch (_) {
spatial3dIn = null;
spatial3dDelay = null;
}
return spatial3dIn;
}
async function ensureSpatial3dAttach() {
/* 3D 丽音全局挂图：把 audioPlayer 永久接入空间段，使普通播放（不开 EQ/过渡）也过段。
   挂图不可逆，故先 async 探测当前源 CORS——桌面 Electron 注入 CORS 探测必过；
   探测失败（真无 CORS 的非桌面等）则不挂，避免永久 taint 静音。 */
try {
if (!stMixCtx) { if (!ensureSharedAudioCtx()) return false; }
if (stMixCtx.state === 'suspended') stMixCtx.resume().catch(() => {});
const url = audioPlayer.currentSrc || audioPlayer.src || '';
if (url && isCrossOriginUrl(url)) {
/* 跨域源：路由已在写 src 前保证地址 CORS 安全，故先查探测记忆（stKnownCorsOk），
   未命中再探一次并写入 stCorsCache（stEnsureMixer 的 _stSelfAttachSafe 靠它判定）；
   两者皆假才跳过挂图——挂上无 CORS 的源会被永久 taint 静音。 */
const knownOk = stKnownCorsOk(url) || await stProbeCorsCapability(url);
if (!knownOk) {
console.warn('[Spatial3d] 当前源 CORS 不可用，跳过挂图（避免 taint 静音）');
return false;
}
}
/* 只建 A 通道：EQ 优先走 eqOutputNode→stMixAGain→段；否则 srcA→stMixAGain→stMixAHP→段。
   不调 stEnsureMixer()——它建完整混音台连带把 audioPlayerB 永久挂图，会拦下过渡。 */
try { ensureSpatial3dASide(); } catch (_) {}
applySpatial3dDelay();
return true;
} catch (_) { return false; }
}
function ensureSpatial3dASide() {
/* 只建 3D 的 A 通道链（不建 B）：避免把 audioPlayerB 永久挂图。
   挂 B 会让 stRunVolumeMix 的守卫 if(stMixBSource && !stKnownCorsOk(B url)) 拦下过渡，
   导致过渡失败回退 echoOut（歌播完回音再切下一首）。3D 只需 A 经 stMixAGain→段。 */
if (!stMixCtx) { if (!ensureSharedAudioCtx()) return false; }
if (stMixCtx.state === 'suspended') stMixCtx.resume().catch(() => {});
try {
if (eqGraphInitialized && eqOutputNode) {
if (!stMixAGain) {
stMixAGain = stMixCtx.createGain();
stMixAHP = stMixCtx.createBiquadFilter();
stMixAHP.type = 'highpass'; stMixAHP.frequency.value = 10; stMixAHP.Q.value = 0.7;
stMixAGain.connect(stMixAHP); stMixAHP.connect(ensureSpatial3dSegment() || stMixCtx.destination);
stMixAGain.gain.value = applyMasterVolumeValue();
try { eqOutputNode.disconnect(); } catch (_) {}
eqOutputNode.connect(stMixAGain);
}
} else if (!stMixAGain) {
const srcA = acquireElementSource(audioPlayer, stMixCtx);
if (srcA) {
stMixAGain = stMixCtx.createGain();
stMixAHP = stMixCtx.createBiquadFilter();
stMixAHP.type = 'highpass'; stMixAHP.frequency.value = 10; stMixAHP.Q.value = 0.7;
try { srcA.disconnect(); } catch (_) {}
srcA.connect(stMixAGain); stMixAGain.connect(stMixAHP); stMixAHP.connect(ensureSpatial3dSegment() || stMixCtx.destination);
stMixAGain.gain.value = applyMasterVolumeValue();
}
}
return !!stMixAGain;
} catch (_) { return false; }
}
function applySpatial3dDelay() {
/* 开关应用：0 ↔ 25ms 平滑过渡；段未建时静默跳过（图就绪后由 stEnsureMixer 再次应用） */
if (!spatial3dDelay || !stMixCtx) return;
const seconds = HarmoniaLib.spatial3dDelaySeconds(spatial3dEnabled());
try { spatial3dDelay.delayTime.setTargetAtTime(seconds, stMixCtx.currentTime, SPATIAL3D_RAMP_SECONDS); } catch (_) {}
}
/* ── 3D 丽音跨平台适配：路由 / 挂图 / 代理探测（Task 2）────────────────────
   所有跨域媒体地址的决策必须早于写 <audio>.src 与 createMediaElementSource：
   一旦把无 CORS 的跨域源接进音频图，元素会被永久 taint 静音且无法拆除。 */
const SPATIAL3D_PROXY_BASE = 'https://harmonia-spatial-audio-proxy.3570522422.workers.dev/api/proxy?url='; // 独立 Cloudflare 音频通路；旧 ST_PROXY_BASE 继续服务歌词/图片
/* 混合内容专用代理：HTTPS 页面上的 http:// 音频必须经它取回。
   酷狗 /song/url 恒返回 http://fs.youthandroid2.kugou.com/...（实测），而 HTTPS 页面
   会按「混合内容」策略**直接拦截**该请求（浏览器不发起请求 → <audio> 报 code 4，
   歌曲完全播不出来）。升级协议也不行：实测同一路径走 https:// 返回 403（nginx）。
   故必须由服务器代取并以 HTTPS 交回。实测该代理：206 + ACAO:* + Accept-Ranges，
   完整 10MB 音频流式取回正常，首字节为 ID3 头（49443303）。 */
const MIXED_CONTENT_PROXY_BASE = 'https://cors.harmoniamusicplayer.dpdns.org/api/proxy?url=';
const stMixedContentProxyCache = new Map(); // host -> { ok, ts, ttl }
const ST_MIXED_CONTENT_PROXY_TTL_OK = 5 * 60 * 1000;
const ST_MIXED_CONTENT_PROXY_TTL_FAIL = 30 * 1000;
const ST_MIXED_CONTENT_PROXY_TIMEOUT = 10000;
function currentPageProtocol() {
/* 页面协议：https 页面会拦截 http:// 媒体（混合内容）；http 页面（如本地调试/局域网）
   加载 http 媒体本就不受限制。取不到时按 https 处理（宁可多走一次代理，也不要静音）。 */
try { return location.protocol || 'https:'; } catch (_) { return 'https:'; }
}
async function stProbeMixedContentProxyAvailable(url) {
/* 混合内容代理可用性探测：用真实音频地址经代理取 1 字节。
   成功几分钟、失败几十秒——一次网络抖动不得让后续所有歌长期无法播放
   （失败缓存过长 = 酷狗音源整体报废，比误判更严重）。 */
let host = '';
try { host = new URL(url).host; } catch (_) { return false; }
const cached = stMixedContentProxyCache.get(host);
if (cached && Date.now() - cached.ts < cached.ttl) return cached.ok;
let ok = false;
const ctrl = new AbortController();
const timer = setTimeout(() => ctrl.abort(), ST_MIXED_CONTENT_PROXY_TIMEOUT);
try {
const res = await fetch(MIXED_CONTENT_PROXY_BASE + encodeURIComponent(url), {
method: 'GET', mode: 'cors', cache: 'no-store', credentials: 'omit',
headers: { Range: 'bytes=0-0' }, signal: ctrl.signal
});
ok = !!(res && res.ok);
try { if (res && res.body) res.body.cancel(); } catch (_) {}
} catch (_) { ok = false; } finally { clearTimeout(timer); }
try {
if (stMixedContentProxyCache.size >= 50 && !stMixedContentProxyCache.has(host)) {
const oldest = stMixedContentProxyCache.keys().next().value;
if (oldest) stMixedContentProxyCache.delete(oldest);
}
stMixedContentProxyCache.set(host, { ok, ts: Date.now(), ttl: ok ? ST_MIXED_CONTENT_PROXY_TTL_OK : ST_MIXED_CONTENT_PROXY_TTL_FAIL });
} catch (_) {}
console.info('[MixedContent] 代理可用性探测', host, ok ? '可用' : '不可用');
return ok;
}
const stSpatial3dProxyCache = new Map(); // host -> { ok, ts, ttl }；成功几分钟、失败几十秒
const ST_SPATIAL3D_PROXY_TTL_OK = 5 * 60 * 1000;
const ST_SPATIAL3D_PROXY_TTL_FAIL = 30 * 1000;
const ST_SPATIAL3D_PROXY_TIMEOUT = 8000;
async function stProbeSpatial3dProxyAvailable(url) {
/* 代理可用性探测：用「当前真实音频地址」经代理取极小片段，验证代理可达且目标可取。
   不能复用 stProbeProxyRangeSupport：它探测固定 jsDelivr 源，而 jsDelivr 自身忽略 Range
   （直连与经代理都返回 200 + 整包），在支持 Range 的代理上也会恒判「不可用」，进而让
   网页/移动端 3D 丽音静默失效，还把结果写进 localStorage.stProxyRangeOk 缓存 7 天。
   两套探测各自独立、互不影响。判定 res.ok（200–299）即可用：有些源忽略 Range 返回整包，
   但照样能播——播放不依赖 Range。 */
let host = '';
try { host = new URL(url).host; } catch (_) { return false; }
const cached = stSpatial3dProxyCache.get(host);
if (cached && Date.now() - cached.ts < cached.ttl) return cached.ok;
let ok = false;
const ctrl = new AbortController();
const timer = setTimeout(() => ctrl.abort(), ST_SPATIAL3D_PROXY_TIMEOUT);
try {
const res = await fetch(HarmoniaLib.buildStFetchUrl(url, { viaProxy: true, proxyBase: SPATIAL3D_PROXY_BASE }), {
method: 'GET', mode: 'cors', cache: 'no-store', credentials: 'omit',
headers: { Range: 'bytes=0-0' }, signal: ctrl.signal
});
ok = !!(res && res.ok);
try { if (res && res.body) res.body.cancel(); } catch (_) {}
} catch (_) { ok = false; } finally { clearTimeout(timer); }
/* 失败只缓存极短时间：一次网络抖动不得让后续所有歌长期降级（stProxyRangeOk 7 天缓存的前车之鉴） */
try {
if (stSpatial3dProxyCache.size >= 50 && !stSpatial3dProxyCache.has(host)) {
const oldest = stSpatial3dProxyCache.keys().next().value;
if (oldest) stSpatial3dProxyCache.delete(oldest);
}
stSpatial3dProxyCache.set(host, { ok, ts: Date.now(), ttl: ok ? ST_SPATIAL3D_PROXY_TTL_OK : ST_SPATIAL3D_PROXY_TTL_FAIL });
} catch (_) {}
console.info('[Spatial3d] 代理可用性探测', host, ok ? '可用' : '不可用');
return ok;
}
/* 应用内音频流桥（Android 专用）：把 <audio> 指向应用自己取流的专用地址，音频不经公网代理。
   网页端没有该原生插件，返回 null，3D 丽音走 Cloudflare 代理。
   保留同名函数是为了两份 main.js 文本一致（双源逐字节校验）。 */
function getNativeAudioStreamBridge() {
  try {
    const cap = window.Capacitor;
    if (!cap) return null;
    if (typeof cap.registerPlugin === 'function') {
      const plugin = cap.registerPlugin('SongCache');
      if (plugin && typeof plugin.openStream === 'function') return plugin;
    }
    if (typeof cap.nativePromise === 'function') {
      const native = (method, opts) => cap.nativePromise('SongCache', method, opts || {});
      return {
        openStream: (opts) => native('openStream', opts),
        closeStream: (songId) => native('closeStream', { songId: songId })
      };
    }
  } catch (_) { }
  return null;
}
async function stResolveNativeAudioUrl(url, song) {
/* 移动端优先走应用内音频流：原生自己取流并边下边播，音频不经公网代理。
   只有「原生桥可用 + 本次确实需要 CORS 安全音频（效果开启或元素已挂图）」才走这条路；
   否则维持普通网络播放，避免为了 3D 丽音而改变日常播放路径。
   失败时返回 null，由调用方回落到 Cloudflare 代理。 */
try {
const cap = window.Capacitor;
if (!cap || !cap.isNativePlatform || !cap.isNativePlatform()) return null;
const bridge = getNativeAudioStreamBridge();
if (!bridge || typeof bridge.openStream !== 'function') return null;
const songId = (song && (song.id || song.hash)) || (currentSongData && (currentSongData.id || currentSongData.hash)) || '';
if (!songId) return null;
const opened = await bridge.openStream({
url: url,
songId: String(songId),
quality: (song && song.quality) || 'unknown',
ext: (song && song.ext) || 'mp3'
});
if (!opened || !opened.url) return null;
console.info('[Spatial3d] 使用应用内音频流', songId);
return opened.url;
} catch (e) {
console.warn('[Spatial3d] 应用内音频流不可用，回落代理:', e && e.message);
return null;
}
}
async function resolveSpatial3dMediaUrl(audioEl, url, source, song) {
/* 薄适配：把运行时状态喂给共享库，返回 { url, originalUrl, viaProxy, corsSafe, shouldAttach, reason } */
try {
const enabled = spatial3dEnabled();
const attached = stElementSources.has(audioEl);
/* 移动端：需要 CORS 安全音频时先用应用内流（不经公网代理）。 */
if (!isDesktopEnv() && (enabled || attached) && isCrossOriginUrl(url)) {
const nativeUrl = await stResolveNativeAudioUrl(url, song);
if (nativeUrl) {
return {
url: nativeUrl, originalUrl: url, viaProxy: false, corsSafe: true,
shouldAttach: !!(enabled || attached), kind: 'native', reason: 'native-local-stream'
};
}
}
const route = await HarmoniaSpatial3d.resolveSpatial3dRoute({
url, source,
enabled: spatial3dEnabled(),
attached: stElementSources.has(audioEl),
desktop: isDesktopEnv(),
crossOrigin: isCrossOriginUrl(url),
probeCors: stProbeCorsCapability,
probeProxy: () => stProbeSpatial3dProxyAvailable(url),
proxyBase: SPATIAL3D_PROXY_BASE,
/* 混合内容（https 页面 + http 媒体）专用：走能取 http:// 酷狗音频的自建代理，
   且**不受 3D 丽音开关影响**——没开效果时同样必须走，否则歌曲根本播不出来。 */
pageProtocol: currentPageProtocol(),
mixedContentProxyBase: MIXED_CONTENT_PROXY_BASE,
probeMixedContentProxy: () => stProbeMixedContentProxyAvailable(url)
});
return Object.assign({ kind: route.viaProxy ? 'proxy' : 'direct' }, route);
} catch (e) {
/* 共享库缺失/异常绝不能阻断播放：回落到原地址（按既有属性逻辑，等同未启用效果） */
console.warn('[Spatial3d] 选路失败，按原地址播放:', e && e.message);
return { url: url, originalUrl: url, viaProxy: false, corsSafe: false, shouldAttach: false, kind: 'direct', reason: 'resolve-error' };
}
}
function applySpatial3dMediaRoute(audioEl, route, source) {
/* 在写 src 之前定好 crossOrigin（属性必须早于 src，否则加载策略已定）：
   corsSafe 才设 anonymous；不安全则回落既有 stApplySourceMediaAttrs（酷狗在网页/移动端要移除）。
   dataset 永远存未代理原地址，供后续重载与交接回查——代理地址一旦被当成原地址会双重编码。
   source 必须显式传入：B 通道是「下一首」，currentSongData 仍是当前歌；
   若 B 回落 currentSongData（A=netease / B=kugou）会被设 anonymous → 酷狗无 CORS 头 → B 加载失败。 */
if (!audioEl || !route || !route.url) return false;
audioEl.dataset.spatial3dOriginalSrc = route.originalUrl;
audioEl.dataset.spatial3dProxied = String(!!route.viaProxy);
audioEl.dataset.spatial3dKind = route.kind || (route.viaProxy ? 'proxy' : 'direct');
/* 已挂图的元素只能加载 CORS-clean 内容：给它无 CORS 头的地址，浏览器会把它标记为 tainted，
   整条 Web Audio 图输出静音（currentTime 仍在推进 → 「进度在走却没声音」）。挂图不可逆，
   因此已挂图时即便当前路由不安全，也必须保留 anonymous，宁可这次不放声也不能整条图哑掉。
   未挂图的元素仍按原逻辑回落：没有 CORS 头时若保留 anonymous 反而根本加载不了。 */
const alreadyAttached = stElementSources.has(audioEl);
if (route.corsSafe) audioEl.crossOrigin = 'anonymous';
else if (alreadyAttached) audioEl.crossOrigin = 'anonymous';
else stApplySourceMediaAttrs(audioEl, source || currentSongData?.source);
return !!route.corsSafe;
}
function spatial3dReplaceMediaElement() {
/* 换掉已挂图的媒体元素，用一个全新的（从未挂图）元素接管播放。
   触发场景：代理取不到源、路由判定为非 CORS-safe，但该源又确实能正常播放（无 CORS 头时
   浏览器可以加载，只是不能入图）。
   迁移音量/倍速/进度/播放状态，保证听感连续；旧元素从 stElementSources 移除，
   因为 MediaElementAudioSourceNode 与元素永久绑定，不能再复用。
   返回新元素；失败返回 null（调用方须回落到不换元素的路径）。 */
try {
  const old = audioPlayer;
  const fresh = document.createElement('audio');
  fresh.id = old.id;
  fresh.preload = old.preload || 'auto';
  fresh.referrerPolicy = old.referrerPolicy || 'no-referrer';
  fresh.setAttribute('referrerpolicy', 'no-referrer');
  try { fresh.volume = old.volume; } catch (_) {}
  try { fresh.playbackRate = old.playbackRate; } catch (_) {}
  const wasPlaying = !old.paused;
  const resumeAt = Number(old.currentTime) || 0;
  old.pause();
  try { old.removeAttribute("src"); old.load(); } catch (_) {}
  try { stElementSources.delete ? stElementSources.delete(old) : stElementSources[old] = undefined; } catch (_) {}
  old.replaceWith(fresh);
  audioPlayer = fresh;
  /* ★ 必须紧接在 audioPlayer 指向新元素之后重放接线：
     上面所有 timeupdate/play/pause/seeked 等监听都还留在被替换掉的 old 上，
     不重放就会「声音正常但进度恒 0:00、逐字歌词不动」（真实用户故障）。
     顺序不能反——重放的必须是新元素，写到 old 上等于没做。 */
  wireAudioPlayerMediaElement(fresh);
  /* 专辑图缩放（js/cover-scale.js）：旧元素的 play/pause 监听随旧元素一起被丢弃，
     新元素必须重绑，否则专辑图会卡在替换前的状态、之后播放/暂停都不再变化。
     这与 wireAudioPlayerMediaElement 是同一类问题（换元素后重放整张接线表）。 */
  try { window.HarmoniaCoverScale?.rebindPlayers([fresh, audioPlayerB]); } catch (e) {}
  try { fresh.currentTime = resumeAt; } catch (_) {}
  if (wasPlaying) { try { fresh.play().catch(() => {}); } catch (_) {} }
  console.info('[Spatial3d] 已更换媒体元素（原元素已挂图，无法加载无 CORS 音源）');
  return fresh;
} catch (e) {
  console.warn('[Spatial3d] 更换媒体元素失败:', e && e.message);
  return null;
}
}
function spatial3dCurrentOriginalUrl(audioEl) {
/* 当前地址对应的未代理原地址：已代理时回查 dataset，否则取元素当前地址。
   native（应用内流）也必须回查：它的 src 是原生专用地址，不回查会把专用地址当成原地址，
   之后回退就会把专用地址写回去而不是真正的 CDN 地址。 */
if (!audioEl) return '';
if (audioEl.dataset && audioEl.dataset.spatial3dOriginalSrc) {
const proxied = audioEl.dataset.spatial3dProxied === 'true';
if (proxied || audioEl.dataset.spatial3dKind === 'native') {
return audioEl.dataset.spatial3dOriginalSrc;
}
}
return audioEl.currentSrc || audioEl.src || '';
}
let spatial3dActivateNoticeShown = false;
let spatial3dFallbackNoticeShown = false;
let spatial3dOperationId = 0; // 本模块自增票号：每次开启/回退都让此前未完成的 await 失效
async function spatial3dFallbackToOriginal(reason, snapshot) {
/* 代理源失败回退：把当前这首歌切回「未代理原地址」并保持进度与播放状态。
   绝不递归回到「开启」流程——那会再次写 src，形成重载循环。
   snapshot 可选：有则按快照恢复进度与播放状态；无则只从当前状态恢复播放（不 seek）。
   ⚠ 混合内容例外：https 页面上的 http:// 媒体**回退回去也必然播不出来**
   （浏览器直接拦截）。此时保持代理地址不动，只提示用户，避免「回退 = 彻底没声」。 */
try {
spatial3dOperationId++; // 本次回退立即作废进行中的旧开启操作
console.warn('[Spatial3d] 回退原地址:', reason || '未知原因');
/* 先取原地址再改 src：已代理时原地址只存在 dataset 里，先写 src 会把它冲掉。 */
const originalUrl = spatial3dCurrentOriginalUrl(audioPlayer);
const mixedBlocked = HarmoniaSpatial3d.isMixedContentBlocked(originalUrl, currentPageProtocol());
if (mixedBlocked) {
console.warn('[Spatial3d] 原地址受混合内容拦截，保留代理地址不退回');
if (!spatial3dFallbackNoticeShown) {
spatial3dFallbackNoticeShown = true;
showError('当前音源需要经代理播放，代理暂时不可用：' + (reason || '未知错误'), 4000);
}
return true;
}
try { localStorage.setItem(SPATIAL3D_KEY, 'false'); } catch (_) {}
if (spatial3dToggle) spatial3dToggle.checked = false;
applySpatial3dDelay(); // 段仍在图上：延时平滑回 0ms 旁路，避免残留展宽
stApplySourceMediaAttrs(audioPlayer, currentSongData?.source);
if (originalUrl) audioPlayer.src = originalUrl;
delete audioPlayer.dataset.spatial3dOriginalSrc;
delete audioPlayer.dataset.spatial3dProxied;
if (snapshot) {
await HarmoniaSpatial3d.restoreMediaPlayback(audioPlayer, snapshot, () => audioPlayer.play());
} else {
try { await audioPlayer.play(); } catch (_) {}
}
/* 错误只提示一次：连续回退（例如用户反复点开关）不该刷屏，之后仅 console.warn。 */
if (!spatial3dFallbackNoticeShown) {
spatial3dFallbackNoticeShown = true;
showError('3D 丽音已自动关闭：' + (reason || '音源不可用'), 4000);
}
return true;
} catch (e) {
console.warn('[Spatial3d] 回退原地址异常:', e && e.message);
return true;
}
}
async function activateSpatial3dForCurrentSong() {
/* 完整版：为当前歌曲开启 3D 丽音，并保留进度与播放状态。顺序即语义：
   ① 无 Web Audio：不挂图、不改 src、不阻断播放，只提示一次，返回 false；
   ② 无歌曲：只保存偏好，不改 src；
   ③ 有歌曲：先取原地址与快照 → 选路（必须早于写 src 与建媒体源节点）→ 两次守卫
      （票号 + token）→ 已安全则不重载只挂图；需代理重载则自己写 src、挂图、按快照恢复；
   ④ 任一步失败都回退原地址，绝不假装成功。 */
const operationId = ++spatial3dOperationId;
try {
if (!ensureSharedAudioCtx()) {
if (!spatial3dActivateNoticeShown) {
spatial3dActivateNoticeShown = true;
showError('当前浏览器不支持 Web Audio，无法开启 3D 丽音', 3200);
}
return false;
}
const originalUrl = spatial3dCurrentOriginalUrl(audioPlayer);
if (!currentSongData || !originalUrl || originalUrl === window.location.href) return spatial3dEnabled();
const snapshot = HarmoniaSpatial3d.snapshotMediaPlayback(audioPlayer);
const token = currentPlayToken; // 与票号并存：token 管「换了歌」，票号管「本模块重入」
const knownSafe = stElementSources.has(audioPlayer) || !isCrossOriginUrl(originalUrl) || stKnownCorsOk(originalUrl);
const route = await resolveSpatial3dMediaUrl(audioPlayer, originalUrl, currentSongData?.source, currentSongData);
if (operationId !== spatial3dOperationId) return false;
if (token !== currentPlayToken) return false;
if (originalUrl !== spatial3dCurrentOriginalUrl(audioPlayer)) return false;
if (route.url === originalUrl) {
/* 当前地址无需重载：只可能是「本就安全」或「代理不可用」。后者（既不在 CORS 记忆里、
   选路也没拿到安全地址）绝不能挂图——无 CORS 的源入图会被永久 taint 静音。 */
const directSafe = knownSafe || route.corsSafe;
if (!directSafe) {
showError('当前音源需要经代理重载才能开启 3D 丽音，本次未开启', 3600);
return false;
}
/* 未挂图才写属性：crossOrigin 必须在首次加载前定好，而给「已挂图且已在播」的元素
   重写 crossOrigin 可能让浏览器重跑加载算法（打断当前播放），故已挂图只补 dataset。 */
if (stElementSources.has(audioPlayer)) {
audioPlayer.dataset.spatial3dOriginalSrc = originalUrl;
audioPlayer.dataset.spatial3dProxied = 'false';
} else {
applySpatial3dMediaRoute(audioPlayer, {
url: originalUrl, originalUrl: originalUrl,
viaProxy: false, corsSafe: directSafe, shouldAttach: true, reason: route.reason
});
}
const attachedDirect = await ensureSpatial3dAttach();
if (operationId !== spatial3dOperationId) return false;
if (token !== currentPlayToken) return false;
if (!attachedDirect) {
showError('音频处理链建立失败，3D 丽音未开启', 3200);
return false;
}
applyMasterVolume();
applySpatial3dDelay();
if (directSafe && stMixAGain) showDynamicIslandToast('3D 丽音已开启：右声道延时展宽声场（建议耳机）', 2200);
return true;
}
/* 需要经代理重载：crossOrigin 必须早于 src；applySpatial3dMediaRoute 刻意不写 src。 */
applySpatial3dMediaRoute(audioPlayer, route);
audioPlayer.src = route.url;
const attached = await ensureSpatial3dAttach();
if (operationId !== spatial3dOperationId) return false;
if (token !== currentPlayToken) return false;
if (!attached) return spatial3dFallbackToOriginal('当前浏览器无法创建音频处理链', snapshot);
const restored = await HarmoniaSpatial3d.restoreMediaPlayback(audioPlayer, snapshot, () => audioPlayer.play());
if (operationId !== spatial3dOperationId) return false;
if (!restored) return spatial3dFallbackToOriginal('代理音源播放失败，已回到原音源', snapshot);
applyMasterVolume();
applySpatial3dDelay();
if (route.corsSafe && stMixAGain) showDynamicIslandToast('3D 丽音已开启：右声道延时展宽声场（建议耳机）', 2200);
return true;
} catch (e) {
console.warn('[Spatial3d] 开启失败:', e && e.message);
return false;
}
}
const KUGOU_QUALITY_KEY = 'kugouAudioQuality';
/* 每日自动领取开关。历史遗留：af92804 误删了 UI 与接线，本键实际未被读取；
   本次恢复按钮时重新接入 scheduleKugouVipAutoRun 的两个门控。 */
const KUGOU_VIP_AUTO_KEY = 'kugouVipAutoEnabled';
const KUGOU_VIP_LAST_AUTO_DATE_KEY = 'kugouVipLastAutoDate';
const KUGOU_VIP_LAST_STATUS_KEY = 'kugouVipLastStatus';
const KUGOU_VIP_STATUS_CACHE_VERSION = 2;
const KUGOU_VIP_DAILY_ATTEMPTED_KEY = 'kugouVipDailyAttempted';
const KUGOU_API_NO_CACHE_PARAM = '_t';
const KUGOU_USER_INFO_CACHE_KEY = 'kugouUserInfoCache';
const KUGOU_USER_INFO_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const KUGOU_TOKEN_CACHE_KEY = 'kugouTokenIssuedAt';
const KUGOU_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const KRC_REMOVE_CREDITS_KEY = 'krcRemoveCredits';
/* 自定义歌词过滤规则的存储键。与 KRC_REMOVE_CREDITS_KEY 放在一起，符合「存储键集中」的既有习惯。
   注意：规则 UI 在歌词面板里（setupLyricsPanelFilterUI），由 openLyricsPanel 懒初始化；
   buildCreditFilter 在每次渲染歌词时读取它，所以常量必须在文件头部声明。 */
const LYRICS_FILTER_RULES_KEY = 'harmonia.lyrics.filterRules';
/* 手动指定歌词 ID 的持久化键（键内再按歌曲指纹细分）。 */
const LYRICS_MANUAL_ID_KEY = 'harmonia.lyrics.manualId';
const KUGOU_AUTH_KIND_TEMP = 'temp';
const KUGOU_AUTH_KIND_EXPIRED = 'expired';
const KUGOU_AUTH_KIND_DFID_MISMATCH = 'dfid_mismatch';
const KUGOU_AUTH_KIND_NETWORK = 'network';
const KUGOU_AUTH_KIND_UNKNOWN = 'unknown';
const KUGOU_CREDENTIAL_KEY = 'kugouCredential';
function kugouCredentialNormalize(raw) {
let obj = null;
if (raw && typeof raw === 'string') { try { obj = JSON.parse(raw); } catch (e) { obj = null; } }
else if (raw && typeof raw === 'object') { obj = raw; }
if (!obj || typeof obj !== 'object') return null;
const out = { v: 1, token: '', userId: '', dfid: '', nickname: '', pic: '' };
for (const key of ['token', 'userId', 'dfid', 'nickname', 'pic']) {
const val = obj[key];
/* 酷狗 JSON 里 userid/dfid 可能是数字（实测 data.userid=2385660761）。必须强制成字符串，
   否则会被合并过滤器丢弃 → VIP 识别与 token 续期全部失效（实机复现：20010 request params invalid） */
out[key] = (typeof val === 'string' && val !== 'undefined' && val !== 'null')
? val
: (typeof val === 'number' && Number.isFinite(val) ? String(val) : '');
}
if (typeof obj.issuedAt === 'number' && Number.isFinite(obj.issuedAt)) out.issuedAt = obj.issuedAt;
if (typeof obj.lastValidAt === 'number' && Number.isFinite(obj.lastValidAt)) out.lastValidAt = obj.lastValidAt;
if (typeof obj.tExpireTime === 'number' && Number.isFinite(obj.tExpireTime)) out.tExpireTime = obj.tExpireTime;
if (typeof obj.lastRefreshAt === 'number' && Number.isFinite(obj.lastRefreshAt)) out.lastRefreshAt = obj.lastRefreshAt;
return out;
}
function kugouCredentialMerge(prev, patch) {
const base = kugouCredentialNormalize(prev) || kugouCredentialNormalize({});
// 拒绝 'undefined'/'null' 等脏值写入；保持既有字段不变
const cleanPatch = {};
const p = patch || {};
for (const key of ['token', 'userId', 'dfid', 'nickname', 'pic']) {
const v = p[key];
if (typeof v === 'string' && v !== 'undefined' && v !== 'null') cleanPatch[key] = v;
else if (typeof v === 'number' && Number.isFinite(v)) cleanPatch[key] = String(v); // 数字型 userid（酷狗原样返回）
}
if (typeof p.issuedAt === 'number' && Number.isFinite(p.issuedAt)) cleanPatch.issuedAt = p.issuedAt;
if (typeof p.lastValidAt === 'number' && Number.isFinite(p.lastValidAt)) cleanPatch.lastValidAt = p.lastValidAt;
if (typeof p.tExpireTime === 'number' && Number.isFinite(p.tExpireTime)) cleanPatch.tExpireTime = p.tExpireTime;
if (typeof p.lastRefreshAt === 'number' && Number.isFinite(p.lastRefreshAt)) cleanPatch.lastRefreshAt = p.lastRefreshAt;
const next = Object.assign({}, base, cleanPatch);
return kugouCredentialNormalize(next) || next;
}
function kugouCredentialMigrate(legacyGet, sessionGet, prev) {
const read = (getter, key) => {
try { const v = getter(key); return (typeof v === 'string' && v !== 'undefined' && v !== 'null') ? v : ''; } catch (e) { return ''; }
};
const out = kugouCredentialNormalize(prev) || kugouCredentialNormalize({});
const lsToken = read(legacyGet, 'kugouToken');
const lsUserId = read(legacyGet, 'kugouUserId');
const lsDfid = read(legacyGet, 'kugouDfid');
const ssToken = read(sessionGet, 'kugouToken');
const ssUserId = read(sessionGet, 'kugouUserId');
const ssDfid = read(sessionGet, 'kugouDfid');
const lsIssuedAt = Number(read(legacyGet, KUGOU_TOKEN_CACHE_KEY) || 0);
const lsLastValid = Number(read(legacyGet, 'kugouTokenLastValidAt') || 0);
// 先定 userId 基线，再判断 session 是否同账号回退
out.userId = out.userId || lsUserId;
const sameUser = !ssUserId || !out.userId || String(ssUserId) === String(out.userId);
if (!out.token) {
if (lsToken) { out.token = lsToken; out.userId = out.userId || lsUserId; out.dfid = out.dfid || lsDfid; }
else if (ssToken && sameUser) { out.token = ssToken; out.userId = out.userId || ssUserId; out.dfid = out.dfid || ssDfid; }
}
out.userId = out.userId || (sameUser ? ssUserId : '');
out.dfid = out.dfid || lsDfid || (sameUser ? ssDfid : '');
out.nickname = out.nickname || read(legacyGet, 'kugouNickname') || read(sessionGet, 'kugouNickname');
out.pic = out.pic || read(legacyGet, 'kugouPic') || read(sessionGet, 'kugouPic');
if (!out.issuedAt && lsIssuedAt) out.issuedAt = lsIssuedAt;
if (!out.lastValidAt && lsLastValid) out.lastValidAt = lsLastValid;
return kugouCredentialNormalize(out) || out;
}
// 合并多来源酷狗凭证（启动时）：localStorage、旧键、平台备份，优先较新的 token，同时补齐缺失字段。
function mergeKugouCredentialSources(sources) {
  const SRC_KEYS = ['platform', 'legacy', 'local'];
  const normalized = {};
  for (const key of SRC_KEYS) {
    const raw = sources && sources[key];
    if (!raw) continue;
    normalized[key] = (typeof kugouCredentialNormalize === 'function')
      ? kugouCredentialNormalize(raw) || {}
      : raw;
  }
  // 选出 token 最新（issuedAt 最大）的来源
  let best = null;
  for (const key of SRC_KEYS) {
    const c = normalized[key];
    if (!c || !c.token) continue;
    if (!best || (c.issuedAt || 0) > (best.issuedAt || 0)) { best = c; }
  }
  const out = { v: 1, token: '', userId: '', dfid: '', nickname: '', pic: '' };
  if (!best) return out;
  out.token = best.token;
  if (best.userId) out.userId = best.userId;
  if (best.dfid) out.dfid = best.dfid;
  if (best.nickname) out.nickname = best.nickname;
  if (best.pic) out.pic = best.pic;
  if (best.issuedAt) out.issuedAt = best.issuedAt;
  // 补齐缺失字段：按 issuedAt 新→旧，用其它来源补充
  const order = SRC_KEYS.slice().sort((a, b) =>
    (normalized[b] && normalized[b].issuedAt || 0) - (normalized[a] && normalized[a].issuedAt || 0));
  for (const key of order) {
    const c = normalized[key];
    if (!c) continue;
    if (!out.userId && c.userId) out.userId = c.userId;
    if (!out.dfid && c.dfid) out.dfid = c.dfid;
    if (!out.nickname && c.nickname) out.nickname = c.nickname;
    if (!out.pic && c.pic) out.pic = c.pic;
  }
  return out;
}
const kugouCredentialStore = {
read() {
try {
const parsed = kugouCredentialNormalize(localStorage.getItem(KUGOU_CREDENTIAL_KEY));
if (parsed && (parsed.token || parsed.userId || parsed.dfid)) {
/* 旧记录可能缺 userId/dfid（历史登录只写了旧键，或用户 id 是数字被丢弃）：从旧键补齐并回写 */
if (!parsed.userId || !parsed.dfid) {
const repaired = kugouCredentialMigrate(
(key) => { try { return localStorage.getItem(key); } catch (e) { return null; } },
(key) => { try { return sessionStorage.getItem(key); } catch (e) { return null; } },
parsed
);
if (repaired && (repaired.userId !== parsed.userId || repaired.dfid !== parsed.dfid)) {
try { this.write(repaired); } catch (e) { }
return kugouCredentialNormalize(repaired) || repaired;
}
}
return parsed;
}
} catch (e) { }
const migrated = kugouCredentialMigrate(
(key) => { try { return localStorage.getItem(key); } catch (e) { return null; } },
(key) => { try { return sessionStorage.getItem(key); } catch (e) { return null; } },
null
);
if (migrated && (migrated.token || migrated.userId || migrated.dfid)) {
try { this.write(migrated); } catch (e) { }
return migrated;
}
return { v: 1, token: '', userId: '', dfid: '', nickname: '', pic: '' };
},
readQuiet() {
try { return kugouCredentialNormalize(localStorage.getItem(KUGOU_CREDENTIAL_KEY)) || { v: 1 }; } catch (e) { return { v: 1 }; }
},
write(patch) {
const prev = this.readQuiet();
const next = kugouCredentialNormalize(kugouCredentialMerge(prev, patch)) || prev;
try {
localStorage.setItem(KUGOU_CREDENTIAL_KEY, JSON.stringify(next));
const legacyMap = {
'kugouToken': next.token || '',
'kugouUserId': next.userId || '',
'kugouDfid': next.dfid || '',
'kugouNickname': next.nickname || '',
'kugouPic': next.pic || '',
};
for (const [k, v] of Object.entries(legacyMap)) {
/* 空值不覆盖旧键：历史上 write() 曾用 '' 覆盖 kugouUserId，导致重启后 userid 丢失（VIP/续期全废） */
if (!v && localStorage.getItem(k)) continue;
try { localStorage.setItem(k, v); } catch (e) { }
}
if (next.issuedAt) { try { localStorage.setItem(KUGOU_TOKEN_CACHE_KEY, String(next.issuedAt)); } catch (e) { } }
if (next.lastValidAt) { try { localStorage.setItem('kugouTokenLastValidAt', String(next.lastValidAt)); } catch (e) { } }
/* sessionStorage 镜像同样「空值不覆盖已有值」：写入点极多（续期/VIP/昵称更新都是
   store.write({token,…}) 且不带 dfid），用 '' 覆盖会把本会话已注册的 dfid 抹掉，
   下次刷新就又要 /register/dev —— 这正是「刷新后又请求一次 dev」的一个放大器。 */
for (const [mirrorKey, mirrorVal] of Object.entries({
'kugouToken': next.token || '',
'kugouUserId': next.userId || '',
'kugouDfid': next.dfid || '',
})) {
try {
if (!mirrorVal && sessionStorage.getItem(mirrorKey)) continue;
sessionStorage.setItem(mirrorKey, mirrorVal);
} catch (e) { }
}
} catch (e) {
console.warn('[kugou-auth] credential write failed', e && e.message);
}
// 平台兜底存储：Electron 写 userData 文件，Android 写 SharedPreferences（均为尽力而为）
try {
if (window.harmoniaDesktop && typeof window.harmoniaDesktop.persistKugouCredential === 'function') {
window.harmoniaDesktop.persistKugouCredential(next).catch(function () {});
}
} catch (e) { }
try {
const CS = getCredentialStorePlugin();
if (CS && typeof CS.set === 'function') CS.set(JSON.stringify(next)).catch(function () {});
} catch (e) { }
return next;
},
clear() {
const keys = [KUGOU_CREDENTIAL_KEY, 'kugouToken', 'kugouUserId', 'kugouDfid', 'kugouNickname', 'kugouPic', KUGOU_TOKEN_CACHE_KEY, KUGOU_USER_INFO_CACHE_KEY, KUGOU_VIP_LAST_STATUS_KEY];
for (const k of keys) {
try { localStorage.removeItem(k); } catch (e) { }
try { sessionStorage.removeItem(k); } catch (e) { }
}
// 同步清理平台兜底备份
try { if (window.harmoniaDesktop && typeof window.harmoniaDesktop.removeKugouCredential === 'function') window.harmoniaDesktop.removeKugouCredential(); } catch (e) { }
try { const CS = getCredentialStorePlugin(); if (CS && typeof CS.remove === 'function') CS.remove(); } catch (e) { }
}
};
function getCredentialStorePlugin() {
  try {
    const cap = window.Capacitor;
    if (!cap) return null;
    if (typeof cap.registerPlugin === 'function') {
      return cap.registerPlugin('CredentialStore');
    }
    const native = (method, opts) => cap.nativePromise('CredentialStore', method, opts || {});
    return {
      set: (json) => native('set', { json: json }),
      get: () => native('get', {}),
      remove: () => native('remove', {})
    };
  } catch (_) { return null; }
}
let kugouApiNoCacheCounter = 0;
const kugouPendingRequests = new Map(); // request dedup key -> promise
let kugouVipRefreshPromise = null;
let isSyncingKugouPlaylists = false;  // 提前声明，避免 updateKugouAccountUI 在 init 阶段触发 TDZ
const BUILTIN_NETEASE_PROXIES = ['https://cors.harmoniamusicplayer.dpdns.org/api/proxy?url='];
const collapsedTextSpan = document.querySelector('.collapsed-text'); // 灵动岛折叠文字
const MUSIC_SOURCE_KEY = 'musicSource';
const ALBUM_KEY = 'albumEffectEnabled';
const LYRICS_RENDERER_MODE_KEY = 'lyricsRendererMode';
const LYRICS_ANIMATION_MODE_KEY = 'lyricsAnimationMode';
const MV_FEATURE_KEY = 'mvFeatureEnabled';
const TRACK_TRANSITION_KEY = 'trackTransitionEnabled';
/* 设置内搜索开关：默认开启（只有明确写入 'false' 才算关闭） */
const ISLAND_SETTINGS_SEARCH_KEY = 'islandSettingsSearchEnabled';
const CROSSFADE_ENABLED_KEY = 'crossfadeEnabled';
const SMART_TRANSITION_KEY = 'smartTransitionEnabled';
const SMART_TRANSITION_MIX_KEY = 'stMixDuration';
/* AMLL 动态背景（视觉设置）：开关 + 流动速度（0.2×–3.0×）。
   实际渲染由 js/dynamic-bg.js 承担，本文件只负责持久化与事件桥接。 */
const DYNAMIC_BG_ENABLED_KEY = 'dynamicBgEnabled';
const DYNAMIC_BG_SPEED_KEY = 'dynamicBgSpeed';
const DYNAMIC_BG_SPEED_MIN = 0.2;
const DYNAMIC_BG_SPEED_MAX = 3;
const DYNAMIC_BG_SPEED_DEFAULT = 1;
/* 智能过渡参数常量：声明于顶部，避免文件后部的 st 模块 const 在设置加载阶段处于 TDZ */
const ST_MIX_MIN = 1;             // overlap 时长下限（秒，同 Apple Music）
const ST_MIX_MAX = 12;            // overlap 时长上限
const ST_MIX_DEFAULT = 8;         // overlap 默认时长
const lyricsPanelBtn = document.getElementById('lyricsPanelBtn');
const lyricsPanelOverlay = document.getElementById('lyricsPanelOverlay');
const lyricsPanelSong = document.getElementById('lyricsPanelSong');
const lyricsPanelStatus = document.getElementById('lyricsPanelStatus');
const lyricsPanelSteps = document.getElementById('lyricsPanelSteps');
const lyricsPanelBody = document.getElementById('lyricsPanelBody');
const lyricsPanelActions = document.getElementById('lyricsPanelActions');
const lyricsPanelCloseBtn = document.getElementById('lyricsPanelCloseBtn');
const LIFT_AMOUNT_PX = 2;
const LIFT_CURVE_POWER = 10;
const audioPlayerB = document.getElementById('audioPlayerB');
const shareBtn = document.getElementById('shareBtn');
const posterModalOverlay = document.getElementById('posterModalOverlay');
const posterModalClose = document.getElementById('posterModalClose');
const posterCanvas = document.getElementById('posterCanvas');
const posterCopyBtn = document.getElementById('posterCopyBtn');
const posterDownloadBtn = document.getElementById('posterDownloadBtn');
const pipBtn = document.getElementById('pipBtn');
let pipWindow = null;
let pipUpdateInterval = null;
let pipLyricsSyncTimer = null;   // 自适应歌词同步定时器（高频段按行边界提前同步）
let pipLastProgressPercent = -1;
let pipLyricsLastFg = null;   // 上次推送的 fg 行对象（间隙保持用）
let pipLyricsLastSig = '';    // 歌词数据指纹（长度 + 歌曲 id），变化时重置 lastFg
let pipLastThemeColorKey = ''; // 主题色变化检测
function getPlaybackProgressPercent() {
const duration = audioPlayer.duration || 0;
if (!duration || isNaN(duration)) return 0;
const currentTime = audioPlayer.currentTime || 0;
return Math.min(100, Math.max(0, Math.round((currentTime / duration) * 1000) / 10));
}
function updatePipProgress(percent = getPlaybackProgressPercent(), force = false) {
if (!pipWindow || pipWindow.closed) return;
if (!force && percent === pipLastProgressPercent) return;
pipLastProgressPercent = percent;
try {
pipWindow.updatePipProgress?.(percent);
} catch (_) {}
}
function syncPipLyrics() {
	if (!pipWindow || pipWindow.closed) return;
	if (localStorage.getItem('miniPlayerLyricsPillEnabled') === 'false') return;
	const sig = String(amLyricsData.length) + ':' + (currentPlayingId || '');
if (sig !== pipLyricsLastSig) { pipLyricsLastSig = sig; pipLyricsLastFg = null; }
const ct = audioPlayer.currentTime || 0;
const layers = computePipLyricLine(amLyricsData, ct, pipLyricsLastFg, lineTextFromAMLL);
pipLyricsLastFg = layers.fg;
const hasWords = (ln) => ln && ln.words && ln.words.length > 0;
	const ser = (ln) => ln ? {
	text: lineTextFromAMLL(ln) || ln.text || '',
	words: (ln.words || []).map(w => ({ s: w.start || w.startTime / 1000 || 0, e: w.end || w.endTime / 1000 || 0, t: w.text || w.word || '' })),
	translation: ln.translation || ln.translatedLyric || '',
	time: ln.time || 0
	} : null;
pipWindow.updatePipLyrics?.({
fg: hasWords(layers.fg) ? ser(layers.fg) : null,       // 无逐字数据 → 隐藏胶囊
append: hasWords(layers.append) ? ser(layers.append) : null,
ct,
playing: isPlaying
});
const tc = getCachedAlbumThemeColor();
const tk = tc.r + ',' + tc.g + ',' + tc.b + ':' + (tc.dark ? 'd' : 'l');
if (tk !== pipLastThemeColorKey) {
pipLastThemeColorKey = tk;
pipWindow.updatePipTheme?.(tc.r, tc.g, tc.b, tc.dark);
}
}
// 自适应歌词推送：高频段（行间隔 < 500ms）按下一行边界提前同步，常规段保持 500ms 兜底节奏
function schedulePipLyricsSync() {
clearTimeout(pipLyricsSyncTimer);
pipLyricsSyncTimer = setTimeout(() => {
pipLyricsSyncTimer = null;
if (!pipWindow || pipWindow.closed) return;
syncPipLyrics();
schedulePipLyricsSync();
}, computeNextSyncDelayMs(amLyricsData, audioPlayer.currentTime || 0, 500));
}
function stopPipLyricsSync() {
clearTimeout(pipLyricsSyncTimer);
pipLyricsSyncTimer = null;
}
let desktopLyricsPipWindow = null;
let desktopLyricsPipInterval = null;
let desktopLyricsLastThemeColor = '';
let _themeColorCache = {src:'',w:0,h:0,color:{r:30,g:30,b:40}};
function getCachedAlbumThemeColor() {
const img = albumArt;
if (!img || !img.src || img.src.includes('data:image/gif') || !img.naturalWidth) return {r:30,g:30,b:40,dark:true};
if (_themeColorCache.src === img.src && _themeColorCache.w === img.width && _themeColorCache.h === img.height) return _themeColorCache.color;
const c = extractAlbumThemeColor();
_themeColorCache = {src:img.src,w:img.width,h:img.height,color:c};
return c;
}
function extractAlbumThemeColor() {
const img = albumArt;
if (!img || !img.src || img.src.includes('data:image/gif') || !img.naturalWidth) {
return { r: 30, g: 30, b: 40, dark: true };
}
try {
const c = document.createElement('canvas');
const size = 32;
c.width = size; c.height = size;
const ctx = c.getContext('2d');
ctx.drawImage(img, 0, 0, size, size);
const data = ctx.getImageData(0, 0, size, size).data;
let tr = 0, tg = 0, tb = 0, count = 0;
for (let i = 0; i < data.length; i += 16) {
tr += data[i]; tg += data[i+1]; tb += data[i+2]; count++;
}
if (!count) return { r: 30, g: 30, b: 40, dark: true };
let r = Math.round(tr / count), g = Math.round(tg / count), b = Math.round(tb / count);
// Clamp to dark-ish range so text stays readable; report luminance for fg selection
const lum = (0.299 * r + 0.587 * g + 0.114 * b);
if (lum > 160) {
const scale = 160 /lum;
r = Math.round(r * scale); g = Math.round(g * scale); b = Math.round(b * scale);
}
return { r, g, b, dark: (0.299 * r + 0.587 * g + 0.114 * b) < 140 };
} catch (_) {
return { r: 30, g: 30, b: 40, dark: true };
}
}
function adjustLyricsThemeColor(r, g, b) {
/* 纯函数：歌词主题自适应——按背景亮度定白/黑字，并把中间调背景推向对应侧保证对比度（保色调、缩放亮度） */
const L = 0.299 * r + 0.587 * g + 0.114 * b;
const useLightFg = L < 128;
const target = useLightFg ? 100 : 175;
let er = r, eg = g, eb = b;
if ((useLightFg && L > target) || (!useLightFg && L < target)) {
const k = L > 0 ? target / L : 1;
er = Math.max(0, Math.min(255, Math.round(r * k)));
eg = Math.max(0, Math.min(255, Math.round(g * k)));
eb = Math.max(0, Math.min(255, Math.round(b * k)));
}
return { r: er, g: eg, b: eb, useLightFg };
}
function buildDesktopLyricsPipContent() {
		      const c0 = extractAlbumThemeColor();
		      /* 字体颜色自适应：按亮度定 fg，中间调背景推向对应侧保证对比度 */
		      const adj = adjustLyricsThemeColor(c0.r, c0.g, c0.b);
		      const bg = `${adj.r},${adj.g},${adj.b}`;
		      const fg = adj.useLightFg ? '#fff' : '#111';
		      const fgRgb = adj.useLightFg ? '255,255,255' : '17,17,17';
		      const lyricShadow = adj.useLightFg ? '0 1px 2px rgba(0,0,0,.45)' : '0 1px 2px rgba(255,255,255,.35)';
			      return `<!DOCTYPE html><html><head><meta charset="UTF-8"><link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css" crossorigin="anonymous"><style>
			        :root{--fg:${fg};--fg-rgb:${fgRgb};--lyric-shadow:${lyricShadow}} *{margin:0;padding:0;box-sizing:border-box}
			        body{
			          font-family:-apple-system,BlinkMacSystemFont,'Microsoft YaHei','PingFang SC',sans-serif;
			          background:linear-gradient(135deg,rgba(${bg},0.92) 0%,rgba(${Math.max(0,adj.r-40)},${Math.max(0,adj.g-40)},${Math.max(0,adj.b-40)},0.96) 100%);
			          color:var(--fg);overflow:hidden;height:100vh;display:flex;flex-direction:column;
			          user-select:none;-webkit-user-select:none;
			          position:relative;
			        }
			        .dlp-album-bg{position:absolute;inset:-50px;z-index:-1;background-size:cover;background-position:center;filter:blur(70px) brightness(0.55) saturate(1.15);-webkit-filter:blur(70px) brightness(0.55) saturate(1.15);will-change:background-image,opacity;transition:background-image 0.8s ease,opacity 0.8s ease;opacity:0}
/* 问题#5：封面底图上的固定暗纱层。取色只反映封面均值，亮封面配黑字时
   文字实际压在暗部（或 vice versa）就完全不可读；用一层常驻暗纱把背景亮度
   下限钉住，配合下面的兜底描边，任何封面下都能读清歌词。 */
.dlp-album-bg::after{content:'';position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,0.28) 0%,rgba(0,0,0,0.42) 55%,rgba(0,0,0,0.28) 100%);pointer-events:none}
			        .dlp-header{flex-shrink:0;padding:10px 14px 4px;font-size:11px;opacity:.55;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dlp-bg{flex-shrink:0;padding:2px 14px 0;font-size:12px;font-weight:600;opacity:0;max-height:0;box-sizing:border-box;text-align:center;color:var(--fg);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:none;border-bottom:1px solid rgba(var(--fg-rgb),0.12);pointer-events:none;transition:opacity .35s ease,max-height .35s ease,padding .35s ease}
.dlp-bg.is-on{opacity:.85;max-height:40px;padding:2px 14px 1px;pointer-events:auto}
.dlp-bg-words{display:block;white-space:nowrap;font-size:12px;font-weight:600;text-shadow:var(--lyric-shadow)}
.dlp-bg-trans{display:block;font-size:9px;font-weight:400;opacity:.5;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dlp-bg2{flex-shrink:0;padding:1px 14px 0;font-size:11px;font-weight:600;opacity:0;max-height:0;box-sizing:border-box;text-align:center;color:var(--fg);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:none;border-bottom:1px solid rgba(var(--fg-rgb),0.12);pointer-events:none;transition:opacity .35s ease,max-height .35s ease,padding .35s ease}
.dlp-bg2.is-on{opacity:.7;max-height:40px;padding:1px 14px 1px;pointer-events:auto}
.dlp-bg2-words{display:inline-block;white-space:nowrap;font-size:11px;font-weight:600;text-shadow:var(--lyric-shadow)}
.dlp-bg2-trans{display:block;font-size:9px;font-weight:400;opacity:.5;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
			        .dlp-lyrics{flex:1;overflow:hidden;position:relative}
			        .dlp-prev,.dlp-current-wrap,.dlp-translation,.dlp-next{position:absolute;left:0;right:0}
			        .dlp-prev{font-size:13px;opacity:.35;text-align:center;padding:4px 14px;line-height:1.4}
			        .dlp-current-wrap{overflow:visible;white-space:nowrap;text-align:center;padding:4px 14px}
			        .dlp-current-inner{display:inline-block;white-space:nowrap;transition:transform .35s cubic-bezier(.25,.8,.25,1);font-size:20px;font-weight:700;text-shadow:var(--lyric-shadow);will-change:transform}
				        .dlp-word{position:relative;display:inline-block;white-space:pre;color:rgba(var(--fg-rgb),0.45);transform:translateZ(0);will-change:transform}
				        .dlp-word::after{content:attr(data-t);position:absolute;left:0;top:0;width:var(--p,0%);overflow:hidden;white-space:pre;color:var(--fg);pointer-events:none}
				        .dlp-current-wrap.isBG .dlp-current-inner{opacity:.5;font-size:15px}
			        .dlp-translation{font-size:12px;opacity:.5;text-shadow:var(--lyric-shadow);text-align:center;padding:2px 14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
		        .dlp-translation>span{display:inline-block;white-space:nowrap;transition:transform .35s ease;will-change:transform}
	        .dlp-translation>span:empty{display:none}
			        .dlp-next{font-size:13px;opacity:.35;text-align:center;padding:4px 14px;line-height:1.4}
			        .dlp-footer{flex-shrink:0;display:flex;align-items:center;justify-content:space-between;padding:6px 14px 10px;gap:10px}
			        .dlp-footer .dlp-title{font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1}
			        .dlp-footer .dlp-artist{font-size:10px;opacity:.5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1;text-align:right}
			        .dlp-play-wrap{position:relative;width:36px;height:36px;display:flex;align-items:center;justify-content:center;flex-shrink:0}
				        .dlp-play-btn{position:relative;z-index:2;width:30px;height:30px;border-radius:50%;border:1px solid rgba(var(--fg-rgb),0.25);background:rgba(var(--fg-rgb),0.10);color:var(--fg);cursor:pointer;display:flex;align-items:center;justify-content:center;font-size:12px}
				        .dlp-progress-ring{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;transform:rotate(-90deg)}
				        .dlp-progress-track{fill:none;stroke:rgba(var(--fg-rgb),0.18);stroke-width:2}
				        .dlp-progress-fill{fill:none;stroke:var(--fg);stroke-width:2;stroke-dasharray:100.53;stroke-dashoffset:100.53;stroke-linecap:round;transition:stroke-dashoffset 0.25s linear}
/* ===== 歌词增强效果 ===== */
.lyric-line.active{
text-shadow:0 0 30px rgba(255,45,85,0.2);
}
/* ===== 侧边栏遮罩层动画增强 ===== */
.sidebar-overlay{
transition:opacity 0.3s ease,visibility 0.3s ease;
}
</style></head><body>
        <div class="dlp-album-bg" id="dlpAlbumBg"></div>
			        <div class="dlp-header" id="dlpHeader"></div>
			        <div class="dlp-bg" id="dlpBg"><span class="dlp-bg-words" id="dlpBgWords"></span><span class="dlp-bg-trans" id="dlpBgTrans"></span></div>
			        <div class="dlp-bg2" id="dlpBg2"><span class="dlp-bg2-words" id="dlpBg2Words"></span><span class="dlp-bg2-trans" id="dlpBg2Trans"></span></div>
			        <div class="dlp-lyrics" id="dlpLyrics">
			            <div class="dlp-prev" id="dlpLinePrev"></div><div class="dlp-prev" id="dlpLinePrev2"></div>
			            <div class="dlp-current-wrap" id="dlpCurrentWrap"><span class="dlp-current-inner" id="dlpLineCurrent"></span></div>
			            <div class="dlp-translation" id="dlpTranslation"><span id="dlpTransInner"></span></div>
			            <div class="dlp-next" id="dlpLineNext"></div><div class="dlp-next" id="dlpLineNext2"></div>
			        </div>
			        <div class="dlp-footer">
			          <div class="dlp-title" id="dlpTitle">Harmonia</div>
			          <div class="dlp-play-wrap"><svg class="dlp-progress-ring" viewBox="0 0 36 36" aria-hidden="true"><circle class="dlp-progress-track" cx="18" cy="18" r="16" /><circle class="dlp-progress-fill" id="dlpProgressFill" cx="18" cy="18" r="16" /></svg><button class="dlp-play-btn" id="dlpPlayBtn" aria-label="播放/暂停"><i class="fas fa-pause"></i></button></div>
			          <div class="dlp-artist" id="dlpArtist">—</div>
			        </div>
			        <script>
                // single-line desktop lyric state
        var _words=[],_baseTime=0,_currText="",_wordWidths=[],_totalWidth=0,_wrapW=0,_isPlaying=false,_prevLineText="",_ct=0,_lastFrameTs=0,_frameMax=0,_perfLast=Date.now(),_bgSlots=[null,null],_bgBaseTime=0;
        var dlp=function(id){return document.getElementById(id);};
        document.getElementById("dlpPlayBtn").onclick=function(){if(window.opener&&window.opener.playButton)window.opener.playButton.click();};
        function layoutLines(noTransition){
          var parent=dlp("dlpLyrics");
          var pH=parent.offsetHeight||250;
          var els=["dlpLinePrev","dlpCurrentWrap","dlpTranslation","dlpLineNext"];
          var heights=els.map(function(id){var el=dlp(id);return el?el.offsetHeight||0:0;});
          var blockH=heights[1]+heights[2];
          // ★ 修复翻译被挤出：空间不足时优先保证「正文行 + 翻译」可见，允许 prev/next 被裁。
          var currentY=Math.max(0,(pH-blockH)/2);
          var transBottom=currentY+heights[1]+heights[2];
          if(transBottom>pH){
            currentY=Math.max(0,pH-(heights[1]+heights[2]));
          }
          var prevY=currentY-heights[0],transY=currentY+heights[1],nextY=transY+heights[2];
          if(noTransition){els.forEach(function(id){dlp(id).style.transition="none";});}
          setPos("dlpLinePrev",prevY);
          setPos("dlpCurrentWrap",currentY);
          setPos("dlpTranslation",transY);
          setPos("dlpLineNext",nextY);
          if(noTransition){void parent.offsetHeight;els.forEach(function(id){dlp(id).style.transition="";});}
        }
        function setPos(id,y){var el=dlp(id);if(el)el.style.transform="translateY("+y+"px)";}
        function renderWords(words, currentTime, fullText) {
          var c = dlp("dlpLineCurrent");
          var sig = words ? words.map(function(w){return w.t}).join(' ') : '';
          var isNewLine = (sig && sig !== _prevLineText) || !_words.length;
          if (!words || !words.length) {
            if (isNewLine) { c.textContent = fullText||" "; c.style.transform=""; c.parentElement.style.textAlign="center"; _prevLineText=""; _words=[]; _wordWidths=[]; _totalWidth=0; (renderWords)._maxScroll=null; layoutLines(); }
            return;
          }
          if (isNewLine) {
            c.style.transition="none";
            // 复用已有 span 节点：高频行切换(密集段 100ms 一行)反复创建/销毁节点会累积垃圾触发 GC 长暂停
            if (c.children.length === words.length) {
              for (var k=0;k<words.length;k++){ var _sp=c.children[k]; var _wt=words[k].t; if(_sp.textContent!==_wt){_sp.textContent=_wt;_sp.setAttribute("data-t",_wt);} _sp.style.setProperty("--p","0%"); }
            } else {
              c.innerHTML="";
              words.forEach(function(w){ var s=document.createElement('span'); s.className="dlp-word"; s.textContent=w.t; s.setAttribute("data-t",w.t); c.appendChild(s); });
            }
            _prevLineText=sig; _words=words;
            _wordWidths=Array.from(c.children).map(function(sp){return sp.offsetWidth||0;});
            _totalWidth=_wordWidths.reduce(function(a,b){return a+b;},0);
            var _ps=getComputedStyle(c.parentElement); var _padL=parseFloat(_ps.paddingLeft)||0; var _padR=parseFloat(_ps.paddingRight)||0;
            _wrapW=c.parentElement.getBoundingClientRect().width-_padL-_padR;
            (renderWords)._maxScroll=null; (renderWords)._maxScrollAtWrapW=_wrapW; layoutLines();
            c.style.transform=_totalWidth>_wrapW?"translateX(0)":"";
            void c.offsetHeight;
            c.style.transition="";
          }
          _updateWordProgress(words, currentTime);
        }
        function _updateWordProgress(words, currentTime) {
          var c=dlp("dlpLineCurrent");
          // 每帧重新测量容器宽（岛展开/resize 时需要），变化时失效滚动缓存
          var _ps2=getComputedStyle(c.parentElement); var _pl2=parseFloat(_ps2.paddingLeft)||0; var _pr2=parseFloat(_ps2.paddingRight)||0;
          var _w=c.parentElement.getBoundingClientRect().width-_pl2-_pr2;
          if(Math.abs(_w-_wrapW)>0.5&&(renderWords)._maxScroll!=null){(renderWords)._maxScroll=null;}
          if(_w>0){_wrapW=_w;}
          if(_totalWidth>_wrapW&&_wrapW>0){
            var lastIdx=words.length-1;
            if((renderWords)._maxScroll==null){(renderWords)._maxScroll=c.children[lastIdx].getBoundingClientRect().right-c.children[0].getBoundingClientRect().left-_wrapW;}
            var trueMaxScroll=Math.max(0,(renderWords)._maxScroll);
            var activeIdx=-1;
            for(var k=0;k<words.length;k++){if(currentTime>=words[k].s&&currentTime<words[k].e){activeIdx=k;break;}}
            if(activeIdx<0){
              if(currentTime<words[0].s)activeIdx=0;
              else if(currentTime>=words[lastIdx].e)activeIdx=lastIdx;
              else{activeIdx=0;for(var k=0;k<words.length;k++){if(words[k].s<=currentTime)activeIdx=k;else break;}}
            }
            var cum=0; for(var k=0;k<activeIdx;k++)cum+=_wordWidths[k]||0;
            var w=words[activeIdx]; var dur=Math.max(w.e-w.s,0.001);
            var fill=currentTime<=w.s?0:(currentTime>=w.e?1:(currentTime-w.s)/dur);
            cum+=(_wordWidths[activeIdx]||0)*fill;
            var targetOffset=cum-_wrapW/2; if(activeIdx===lastIdx)targetOffset=trueMaxScroll;
            targetOffset=Math.max(0,Math.min(targetOffset,trueMaxScroll));
            c.style.transform="translateX("+(-targetOffset)+"px)"; c.parentElement.style.textAlign="left";
          } else if(words.length){ c.style.transform=""; c.parentElement.style.textAlign="center"; }
          for(var k=0;k<words.length;k++){ var w=words[k]; var dur=Math.max(w.e-w.s,0.001); var p=currentTime<=w.s?0:(currentTime>=w.e?100:((currentTime-w.s)/dur)*100); if(c.children[k])c.children[k].style.setProperty("--p",p+"%"); }
        }

        window.updateLyrics=function(arg){
          // 每次同步刷新时间戳，让 rAF 循环的 elapsed 只插值两次同步之间的间隔（≤300ms），
          // 避免 elapsed 从 PiP 打开时刻累计导致填充时间漂移翻倍、瞬间全部高亮。
          window.__lastSyncTs = Date.now(); window.__lastSyncPerf = performance.now();
          var data;
          if (arg && typeof arg === "object" && arg.lines !== undefined) {
            data = arg;
          } else {
            data = {prev:arguments[0]||"",prev2:"",lines:[],next:arguments[2]||"",next2:"",ct:arguments[4]||0,title:arguments[5]||"",artist:arguments[6]||"",playing:arguments[7]||false,translation:arguments[8]||"",isBG:arguments[9]||false};
            var words = arguments[3];
            var curr = arguments[1] || "";
            if (words && words.length) data.lines = [{text: curr, words: words, isBG: data.isBG, agent: "", translation: data.translation, time: 0}];
          }
          var dlpPrev=dlp("dlpLinePrev");
          var dlpPrev2=dlp("dlpLinePrev2");
          var dlpNext=dlp("dlpLineNext");
          var dlpNext2=dlp("dlpLineNext2");
          dlpPrev.textContent=data.prev||"";
          if(dlpPrev2)dlpPrev2.textContent=data.prev2||"";
          dlpNext.textContent=data.next||"";
          if(dlpNext2)dlpNext2.textContent=data.next2||"";
          // 顶部区域：渲染背景句（稳定 _bgSlots，防鬼畜 + 防闪白）
          var _bgData = data.bgData || [];
          var _dlpBgEls=[dlp("dlpBg"),dlp("dlpBg2")];
          var _dlpWordsEls=[dlp("dlpBgWords"),dlp("dlpBg2Words")];
          var _dlpTransEls=[dlp("dlpBgTrans"),dlp("dlpBg2Trans")];
          for(var bi=0;bi<2;bi++){
            var bgData = _bgData[bi] || null;
            var slot=_bgSlots[bi];
            if(!slot){ slot={bg:null,sig:null}; _bgSlots[bi]=slot; }
            slot.el=_dlpWordsEls[bi]; slot.parent=_dlpBgEls[bi]; slot.transEl=_dlpTransEls[bi];
            if(bgData&&bgData.words&&bgData.words.length){
              var sig=bgData.words.map(function(w){return w.t}).join(' ');
              if(slot._pending && slot._pending.sig===sig){
                // ★ 上一轮已触发淡出且目标未变 → 本轮执行替换 + 淡入
                var p=slot._pending;
                slot._pending=null;
                slot.sig=p.sig;
                slot.bg={words:p.bgData.words,text:p.bgData.text,translation:p.bgData.translation,endSec:p.bgData.words[p.bgData.words.length-1].e};
                if(slot.el){
                  slot.el.innerHTML="";
                  p.bgData.words.forEach(function(w){
                    var s=document.createElement('span');
                    s.className="dlp-word";
                    s.textContent=w.t; s.setAttribute("data-t",w.t);
                    slot.el.appendChild(s);
                  });
                  slot.el.style.transform=""; // 重置可能存在的滚动偏移
                }
                if(slot.transEl) slot.transEl.textContent=p.bgData.translation||"";
                if(slot.parent) slot.parent.classList.add("is-on");
              } else if(slot._pending){
                // 淡出中但目标已变更 → 更新 pending 为最新数据，淡出继续
                slot._pending={sig:sig,bgData:bgData};
              } else if(slot.sig!==sig){
                // sig 变化且无 pending
                if(slot.bg && slot.parent && slot.parent.classList.contains("is-on")){
                  // 当前可见 → 触发淡出，下一轮替换（跨 ~300ms 一次 sync，匹配 CSS transition 350ms）
                  slot._pending={sig:sig,bgData:bgData};
                  if(slot.el){ for(var ck=0;ck<slot.el.children.length;ck++){ if(slot.el.children[ck]) slot.el.children[ck].style.setProperty("--p","0%"); } }
                  if(slot.parent) slot.parent.classList.remove("is-on");
                } else {
                  // 当前不可见 → 立即替换 + 淡入
                  slot.sig=sig;
                  slot.bg={words:bgData.words,text:bgData.text,translation:bgData.translation,endSec:bgData.words[bgData.words.length-1].e};
                  if(slot.el){
                    slot.el.innerHTML="";
                    bgData.words.forEach(function(w){
                      var s=document.createElement('span');
                      s.className="dlp-word";
                      s.textContent=w.t; s.setAttribute("data-t",w.t);
                      slot.el.appendChild(s);
                    });
                    slot.el.style.transform=""; // 重置可能存在的滚动偏移
                  }
                  if(slot.transEl) slot.transEl.textContent=bgData.translation||"";
                  if(slot.parent) slot.parent.classList.add("is-on");
                }
              } else {
                // sig 未变，确保可见
                if(slot.parent) slot.parent.classList.add("is-on");
              }
            } else if(slot && slot.bg){
              // 槽位不再被数据覆盖 → 淡出 + 清空
              slot._pending=null;
              if(slot.el && slot.parent){
                for(var ck=0; ck<slot.el.children.length; ck++){
                  if(slot.el.children[ck]) slot.el.children[ck].style.setProperty("--p","0%");
                }
                slot.parent.classList.remove("is-on");
              }
              slot.bg=null; slot.sig=null; slot._hiding=null;
            }
          }
          dlp("dlpHeader").textContent=data.title||"";
          dlp("dlpTitle").textContent=data.title||"Harmonia";
          dlp("dlpArtist").textContent=data.artist||"—";
          dlp("dlpPlayBtn").innerHTML=data.playing?'<i class="fas fa-pause"></i>':'<i class="fas fa-play"></i>';
          var _ab=dlp("dlpAlbumBg");
          if(_ab){ var _u=data.albumUrl||''; if(_u){ _ab.style.backgroundImage="url("+_u+")"; _ab.style.opacity="1"; } else { _ab.style.opacity="0"; } }
          /* 问题#5：updateTheme 只在取到封面主色时运行，未取色/取色失败的窗口里
             --fg 仍是 CSS 默认值（深色主题下为近黑），压在暗化封面上就是「看不见」。
             无显式取色结果时强制白字 + 深描边，有则尊重自适应配色。 */
          if(_ab && _ab.style.opacity==="1" && !window.__dlpThemeApplied){
            var _rs=document.documentElement.style;
            _rs.setProperty('--fg','#fff'); _rs.setProperty('--fg-rgb','255,255,255');
            _rs.setProperty('--lyric-shadow','0 1px 2px rgba(0,0,0,.65)');
          }
          var tr=dlp("dlpTranslation");
          if(tr){
            // 翻译写入内层 span(外层 transform 被 layoutLines 占用做垂直定位,滚动用内层)
            var tri=dlp("dlpTransInner")||tr;
            var _newTrans=data.translation||"";
            if(tri.textContent!==_newTrans){
              tri.textContent=_newTrans;
              (updateLyrics)._transMax=null;   // 换翻译 → 重置滚动缓存
              if(tri.style.transform){         // 有旧偏移 → 禁用过渡再复位,避免从左滑回中央(transition 残留)
                tri.style.transition="none";
                tri.style.transform="";
                void tri.offsetHeight;
                tri.style.transition="";
              }
              if(tr.style.textAlign!=="center")tr.style.textAlign="center";   // 新翻译默认居中,超宽由 animLoop 接管为 left
            }
          }
          var cw=dlp("dlpCurrentWrap");
          var _lines = data.lines || [];
          var primary = _lines[0] || null;
          var words = primary ? (primary.words || []) : [];
          var text = primary ? (primary.text || "") : "";
          _ct = data.ct || 0;
          _isPlaying = !!data.playing;
          // ★ 无论前景是否有行，都刷新背景时钟基准，避免前景空白时背景行逐字冻结
          _bgBaseTime = _ct;
          if (!primary) {
            cw.innerHTML = "";
            var _fc = dlp("dlpLineCurrent");
            if (_fc) { _fc.textContent = text || " "; _fc.style.transform = ""; _fc.parentElement.style.textAlign = "center"; }
            _words = []; _baseTime = _ct; _currText = text; _prevLineText = "";
            return;
          }
          if (!dlp("dlpLineCurrent")) {
            cw.innerHTML = '<span class="dlp-current-inner" id="dlpLineCurrent"></span>';
          }
          _words = words; _baseTime = _ct; _currText = text;
          renderWords(words, _ct, text);
          // ★ 翻译滚动行时间轴:行开始 = primary.time,行结束 = 末词 e(无则兜底 time+5)
          var _tpw = primary && primary.words && primary.words.length ? primary.words : [];
          (updateLyrics)._transTime = primary ? (primary.time || 0) : 0;
          (updateLyrics)._transEnd = _tpw.length ? (_tpw[_tpw.length - 1].e || 0) : 0;
          if ((updateLyrics)._transEnd <= (updateLyrics)._transTime) (updateLyrics)._transEnd = (updateLyrics)._transTime + 5;
          // bg 数据由下方 bg 渲染段处理（稳定 _bgSlots）
          _bgBaseTime = _ct;
        };window.updateTheme=function(r,g,b){
          /* 字体颜色自适应：按亮度定白/黑字，中间调背景推向对应侧保证对比度（与主窗 adjustLyricsThemeColor 同算法） */
          var L=0.299*r+0.587*g+0.114*b;
          var lightFg=L<128;
          var target=lightFg?70:175;
          var er=r,eg=g,eb=b;
          if((lightFg&&L>target)||(!lightFg&&L<target)){
            var k=L>0?target/L:1;
            er=Math.max(0,Math.min(255,Math.round(r*k)));
            eg=Math.max(0,Math.min(255,Math.round(g*k)));
            eb=Math.max(0,Math.min(255,Math.round(b*k)));
          }
          var bg="linear-gradient(135deg,rgba("+er+","+eg+","+eb+",0.92) 0%,rgba("+Math.max(0,er-40)+","+Math.max(0,eg-40)+","+Math.max(0,eb-40)+",0.96) 100%)";
          document.documentElement.style.setProperty('--album-bg', bg);
          document.body.style.background='var(--album-bg)';
          var rs=document.documentElement.style;
          window.__dlpThemeApplied=true;
          rs.setProperty('--fg', lightFg?'#fff':'#111');
          rs.setProperty('--fg-rgb', lightFg?'255,255,255':'17,17,17');
          rs.setProperty('--lyric-shadow', lightFg?'0 1px 2px rgba(0,0,0,.45)':'0 1px 2px rgba(255,255,255,.35)');
        };
        setTimeout(function(){layoutLines(true);},10);
        // ★ 背景条展开/收起、窗口 resize 时联动重算主区布局
        // (背景条是 flex 子项,占位变化会挤压歌词容器;transform 不影响尺寸,不会循环触发)
        try{new ResizeObserver(function(){layoutLines();}).observe(dlp("dlpLyrics"));}catch(e){}
        // 逐字填充 ~30fps 足矣，减半可节省大量重复 repaint
        (function animLoop(){
          if(_isPlaying){
            var now=Date.now();
            var interval=(_frameMax>20)?45:33;
            if(!_lastFrameTs||now-_lastFrameTs>=interval){
              var t0=performance.now();
              _lastFrameTs=now;
              var elapsed=(performance.now()-window.__lastSyncPerf)/1000;
              var songTime=_baseTime+elapsed;
              if(songTime<0) songTime=0;
              if(_words.length) renderWords(_words,songTime,_currText);
              // ★ 翻译行过长时进度滚动：当前播放位置居中于容器（开头靠左、中段居中、结尾靠右，与歌词行滚动一致）
              var _tr3=dlp("dlpTranslation"),_tri3=dlp("dlpTransInner");
              if(_tr3&&_tri3){
                var _trW3=_tri3.scrollWidth||0;
                if((updateLyrics)._transPad==null){
                  var _ps3=getComputedStyle(_tr3);
                  (updateLyrics)._transPad=(parseFloat(_ps3.paddingLeft)||0)+(parseFloat(_ps3.paddingRight)||0);
                }
                var _trBox3=_tr3.getBoundingClientRect().width-(updateLyrics)._transPad;
                var _trWrap0=(updateLyrics)._transWrap||0;
                if(Math.abs(_trBox3-_trWrap0)>0.5){(updateLyrics)._transWrap=_trBox3;(updateLyrics)._transMax=null;}
                var _trMax3=Math.max(0,_trW3-_trBox3);
                if(_trMax3>0){
                  if((updateLyrics)._transMax==null){(updateLyrics)._transMax=_trMax3;}
                  var _tt3=(updateLyrics)._transTime||0,_te3=(updateLyrics)._transEnd||(_tt3+5);
                  var _pr3=Math.max(0,Math.min(1,(songTime-_tt3)/Math.max(0.001,_te3-_tt3)));
                  var _pos3=_pr3*_trW3-_trBox3/2;   // 当前播放的文字位置尽量居中
                  _pos3=Math.max(0,Math.min(_pos3,_trMax3));
                  _tri3.style.transform="translateX("+(-_pos3.toFixed(2))+"px)";
                  _tr3.style.textAlign="left";
                } else if(_tri3.style.transform || _tr3.style.textAlign!=="center"){ _tri3.style.transform=""; _tr3.style.textAlign="center"; }
              }
              // ★ 背景行逐字填充（稳定持有 _bgSlots，结束时先清 0% 再隐藏防闪白）
              var bgSongTime=_bgBaseTime+elapsed;
              if(bgSongTime<0) bgSongTime=0;
              for(var bi=0;bi<2;bi++){
                var slot=_bgSlots[bi];
                if(!slot||!slot.el) continue;
                var bg=slot.bg;
                if(bg&&bg.words&&bg.words.length&&bgSongTime<=bg.endSec && !slot._pending){
                  slot._hiding=null;
                  var ws=bg.words;
                  for(var k=0;k<ws.length;k++){
                    var w=ws[k]; var dur=Math.max(w.e-w.s,0.001);
                    var p=bgSongTime<=w.s?0:(bgSongTime>=w.e?100:((bgSongTime-w.s)/dur)*100);
                    if(slot.el.children[k]) slot.el.children[k].style.setProperty("--p",p+"%");
                  }
                  var _bgPar=slot.el.parentElement;var _bgWW=_bgPar.getBoundingClientRect().width-28;
                  if(!slot._bgW||slot._bgW.n!==ws.length){slot._bgW={n:ws.length,w:Array.from(slot.el.children).map(function(sp){return sp.offsetWidth||0;}),total:0,wrap:0,max:null};slot._bgW.total=slot._bgW.w.reduce(function(a,b){return a+b;},0);}
                  if(_bgWW>0)slot._bgW.wrap=_bgWW;
                  if(slot._bgW.total>slot._bgW.wrap&&slot._bgW.wrap>0){
                    if(slot._bgW.max==null||Math.abs(_bgWW-slot._bgW.wrap)>0.5)slot._bgW.max=Math.max(0,slot._bgW.total-slot._bgW.wrap);
                    var bai=-1;for(var k=0;k<ws.length;k++){if(bgSongTime>=ws[k].s&&bgSongTime<ws[k].e){bai=k;break;}}
                    if(bai<0){if(bgSongTime<ws[0].s)bai=0;else if(bgSongTime>=ws[ws.length-1].e)bai=ws.length-1;else{bai=0;for(var k=0;k<ws.length;k++){if(ws[k].s<=bgSongTime)bai=k;else break;}}}
                    var bcum=0;for(var k=0;k<bai;k++)bcum+=slot._bgW.w[k]||0;
                    var bw=ws[bai];var bdur=Math.max(bw.e-bw.s,0.001);var bfill=bgSongTime<=bw.s?0:(bgSongTime>=bw.e?1:(bgSongTime-bw.s)/bdur);
                    bcum+=(slot._bgW.w[bai]||0)*bfill;
                    var bto=bcum-slot._bgW.wrap/2;if(bai===ws.length-1)bto=slot._bgW.max;
                    bto=Math.max(0,Math.min(bto,slot._bgW.max));
                    slot.el.style.transform="translateX("+(-bto)+"px)";
                  } else { slot.el.style.transform=""; }
                } else if(slot&&slot.el&&slot.el.parentElement.classList.contains("is-on")){
                  if(!slot._hiding){ slot._hiding=true; var _bw=slot.bg?slot.bg.words:[]; for(var k=0;k<_bw.length;k++) if(slot.el.children[k]) slot.el.children[k].style.setProperty("--p","0%"); }
                  else { slot.el.parentElement.classList.remove("is-on"); slot.bg=null; slot.sig=null; slot._hiding=null; }
                }
                // 背景行翻译过长时 marquee 滚动（ping-pong）
                if(slot&&slot.transEl){
                  var _trEl=slot.transEl;
                  var _trText=_trEl.textContent;
                  if(_trText!==slot._lastTransText){slot._lastTransText=_trText;slot._transScroll=null;}
                  var _trW=_trEl.scrollWidth;var _trOw=_trEl.offsetWidth;
                  if(_trW>_trOw+1&&_trOw>0){
                    if(!slot._transScroll)slot._transScroll={pos:0,dir:1,pause:0};
                    var _ts=slot._transScroll;var _trMax=_trW-_trOw;
                    if(_ts.pause>0){_ts.pause--;}
                    else{_ts.pos+=_ts.dir*1.5;if(_ts.pos>=_trMax){_ts.pos=_trMax;_ts.dir=-1;_ts.pause=30;}if(_ts.pos<=0){_ts.pos=0;_ts.dir=1;_ts.pause=30;}}
                    _trEl.style.overflow="visible";_trEl.style.textOverflow="clip";
                    _trEl.style.transform="translateX("+(-Math.round(_ts.pos))+"px)";
                  }else if(slot._transScroll){_trEl.style.overflow="";_trEl.style.textOverflow="";_trEl.style.transform="";slot._transScroll=null;}
                }
              }
              var dt=performance.now()-t0;
              /* _frameMax 仅服务下一帧的节流决策（见上方 interval=(_frameMax>20)?45:33），
                 故必须保留其「1s 窗口内取最大值」的语义：删掉重置会让一次卡顿永久锁死 45ms 节流。
                 原先同窗口内的 _frameAccum/_frameCount 与跨窗口 postMessage({type:'__pipFrameStats'})
                 只用于喂给一个全仓库无消费者的诊断通道（已 grep 确认无 message 监听方），一并删除。 */
              _frameMax=Math.max(_frameMax,dt);
              var tnow=Date.now();
              if(tnow-_perfLast>=1000){
                _frameMax=0;_perfLast=tnow;
              }
            }
          }
          requestAnimationFrame(animLoop);
        })();
        window.__updateSyncTs=function(){window.__lastSyncTs=Date.now();};
        window.updateDlpProgress=function(percent){
          var fill=dlp("dlpProgressFill");
          if(!fill) return;
          var pct=Math.min(100,Math.max(0,Number(percent)||0));
          fill.style.strokeDashoffset=(100.53*(1-pct/100)).toFixed(2);
        };
        window.__updateSyncTs();
        <\/script><\/body><\/html>`;
    }
function openDesktopLyricsPip() {
	      if (isMobile()) { showError('桌面歌词仅支持桌面端', 2500); return; }
	      if (!documentPictureInPicture) { showError('当前浏览器不支持 PiP', 2500); return; }
	      // 关闭已有的 PiP 窗口（包括 mini player）
	      if (pipWindow && !pipWindow.closed) { pipWindow.close(); pipWindow = null; }
	      if (desktopLyricsPipWindow && !desktopLyricsPipWindow.closed) {
	        desktopLyricsPipWindow.focus();
	        return;
	      }
		      documentPictureInPicture.requestWindow({ width: 360, height: 280 }).then(win => {
		        desktopLyricsPipWindow = win;
		        win.document.write(buildDesktopLyricsPipContent());
		        win.document.close();
		        if (pipDesktopLyricsBtn) pipDesktopLyricsBtn.style.display = '';
		        if (desktopLyricsToggle) desktopLyricsToggle.checked = true;
		        localStorage.setItem('desktopLyricsPipEnabled', 'true');

			        win.addEventListener('pagehide', () => {
			          desktopLyricsPipWindow = null;
			          /* 停止 rAF 同步链：此前只把窗口置 null，_pipSyncTick 仍以 60Hz 空转，
			             且每次关闭→重开都会再叠一条（闭包重入）→ 泄漏。置停止位 + 取消句柄。 */
			          _pipSyncStopped = true;
			          if (_pipRaf) { cancelAnimationFrame(_pipRaf); _pipRaf = 0; }
			          if (desktopLyricsPipInterval) {
			            clearInterval(desktopLyricsPipInterval);
			            desktopLyricsPipInterval = null;
			          }
		          });

	        // 立即同步一次
	        // rAF 驱动同步（避免 setInterval 跨文档节流漂移）
        syncDesktopLyricsPip();
        let _pipNextSync = 0;
        let _pipSyncStopped = false;
        let _pipRaf = 0;   /* rAF 句柄：关闭时必须取消，否则整条链永远空转（60Hz） */
        function _pipSyncTick(){
          try {
            if (desktopLyricsPipWindow && !desktopLyricsPipWindow.closed && !_pipSyncStopped) {
              var _sn = performance.now();
              if (_sn >= _pipNextSync) {
                // 自适应间隔：高频段按下一行边界提前同步，常规段保持 300ms
                _pipNextSync = _sn + computeNextSyncDelayMs(amLyricsData, audioPlayer.currentTime || 0, 300);
                window.__pipLastTick = Date.now();
                syncDesktopLyricsPip();
              }
            }
          } catch(_e) { /* tick swallowed */ }
          // 窗口已关闭/已置停止位则不再续帧：否则关闭后仍 60Hz 空转并逐次叠加。
          if (_pipSyncStopped || !desktopLyricsPipWindow || desktopLyricsPipWindow.closed) { _pipRaf = 0; return; }
          _pipRaf = requestAnimationFrame(_pipSyncTick);
        }
        window.__pipLastTick = Date.now();
        _pipRaf = requestAnimationFrame(_pipSyncTick);

        // 后备：若哨兵卡死，用 setInterval 兜底（仅在哨兵 2s 未触发时介入）
        var _pipFallback = setInterval(function(){
          if (!desktopLyricsPipWindow || desktopLyricsPipWindow.closed) { clearInterval(_pipFallback); return; }
          if (Date.now() - (window.__pipLastTick||0) > 2000) { syncDesktopLyricsPip(); }
        }, 1000);
      }).catch(() => {});
	    }
function syncDesktopLyricsPip() {
	      const win = desktopLyricsPipWindow;
	      if (!win || win.closed) {
	        if (desktopLyricsPipInterval) {
	          clearInterval(desktopLyricsPipInterval);
	          desktopLyricsPipInterval = null;
	        }
		        if (desktopLyricsToggle) desktopLyricsToggle.checked = false;
		        localStorage.setItem('desktopLyricsPipEnabled', 'false');
		        return;
	      }
	      try {
	        // 主题色
	        const c = getCachedAlbumThemeColor();
	        const colorKey = c.r+','+c.g+','+c.b;
	        if (colorKey !== desktopLyricsLastThemeColor) {
	          win.updateTheme?.(c.r, c.g, c.b);
	          desktopLyricsLastThemeColor = colorKey;
	        }
	        // 歌词 + 逐字数据（行选择复用迷你播放器胶囊语义：fg 主行 + bgSlots 副行，活跃即展示）
        const _S = syncDesktopLyricsPip;
        if (_S._lyricsRef !== amLyricsData) { _S._lyricsRef = amLyricsData; _S._lastFg = null; }
        const __ltCache=_S._ltCache||(_S._ltCache=new Map());
        if(__ltCache._lastLen !== amLyricsData.length){ __ltCache.clear(); __ltCache._lastLen = amLyricsData.length; }
        const ct = audioPlayer.currentTime || 0;
        // 行选择：普通行最早 → 间隙保持 lastFg → 对唱行 → 背景行；副行活跃即展示、对唱优先、组内最早、跳过同文本、最多 2 条
        const layers = computeDesktopLyricLines(amLyricsData, ct, _S._lastFg || null, 2, lineTextFromAMLL);
        _S._lastFg = layers.fg;                          // 更新间隙保持状态（含 null 清空）
        const fg = layers.fg ? { line: layers.fg, idx: amLyricsData.indexOf(layers.fg) } : null;   // 最终前景行 {line, idx}
        let bgSlots = layers.bgSlots.map(line => ({ line }));   // 最终背景行 [{line}]（最多 2 行显示）
        // ── 原 _stickyBg/_lfgEnd 锁/0.5s 重叠阈值/三层分池机制已于 2026-08-02 迁移时移除 ──

        // ── 5. 行数据序列化（前景 + 背景） ─────────────────
        const currLines = fg ? (() => {
          const rawWords = fg.line.words;
          const words = (rawWords && rawWords.length) ? rawWords.map(w => ({
            s: w.start || w.startTime / 1000 || 0,
            e: w.end || w.endTime / 1000 || 0,
            t: w.text || w.word || '',
            eb: w.emptyBeat || 0
          })) : [];
          return [{ text: lineTextFromAMLL(fg.line) || fg.line.text || '', words, isBG: false, agent: fg.line.agent || '', translation: fg.line.translation || fg.line.translatedLyric || '', time: fg.line.time }];
        })() : [];
        const transText = currLines[0] ? currLines[0].translation : '';
        const firstIdx = fg ? fg.idx : -1;
        // prev/next 跳过 isBG / isDuet 行，避免背景句/对唱句出现在主区上下句里
        const ltMain=(i,dir)=>{i+=dir;while(i>=0&&i<amLyricsData.length&&(amLyricsData[i].isBG||amLyricsData[i].isDuet))i+=dir;if(i<0||i>=amLyricsData.length)return '';if(__ltCache.has(i))return __ltCache.get(i);const v=lineTextFromAMLL(amLyricsData[i])||'';__ltCache.set(i,v);return v;};
        const prevText = firstIdx > 0 ? ltMain(firstIdx, -1) : '';
        const nextText = firstIdx >= 0 ? ltMain(firstIdx, +1) : '';
        // 顶部背景区：来自胶囊语义的 bgSlots（活跃即展示、对唱优先、已去重、已限制 2 条）
        const bgData = bgSlots.map(({line}) => {
          const rawWords = line.words;
          const words = (rawWords && rawWords.length) ? rawWords.map(w => ({
            s: w.start || w.startTime / 1000 || 0,
            e: w.end || w.endTime / 1000 || 0,
            t: w.text || w.word || '',
            eb: w.emptyBeat || 0
          })) : [];
          return {
            text: lineTextFromAMLL(line) || line.text || '',
            words,
            translation: line.translation || line.translatedLyric || ''
          };
        });
        const sn = currentSongInfo?.name || 'Harmonia';
        const ra = currentSongInfo?.artist || '—';
        try {
          const _albumForPip = (albumArt && albumArt.src && !albumArt.src.includes('data:image/gif') && !albumArt.src.includes('picsum.photos')) ? albumArt.src : '';
          win.updateLyrics && win.updateLyrics({prev: prevText, lines: currLines, next: nextText, bgData, ct, title: sn, artist: ra, playing: isPlaying, translation: transText, albumUrl: _albumForPip});
          win.updateDlpProgress && win.updateDlpProgress(getPlaybackProgressPercent());
        } catch(_e) {}
      } catch (_) {}
	    }
const CROSSFADE_DURATION = 3;
let gaplessPreloadAbort = null;
let gaplessPreloadUrl = null;
let gaplessPreloadedSongId = null;  // 已预加载的下一首 ID，crossfade 时复用，避免 shuffle 两次随机不一致
/* ── 下一首预加载闸门状态（2026-10-17 限流治理）─────────────────────────
   背景：`audioPlayer.timeupdate` 约 4 次/秒调用 stEnsureNextPreloaded()，而预加载要等
   `await getAudioUrl()` 返回后才写 gaplessPreloadedSongId。原实现只有「已完整预加载」
   一个守卫 → 在途期间每个 tick 都会再发一次 `types=url`；失败分支又立刻清空状态，
   于是上游 429 被自我强化成 4 req/s 的请求风暴。
   现在把判据交给 pure.js 的纯函数（可单测），这里只保存状态与结算。 */
let gaplessPreloadPendingSongId = null;   // 正在飞的歌（在途去重）
let gaplessPreloadFailSongId = null;      // 上次失败的歌
let gaplessPreloadFailCount = 0;          // 该歌连续失败次数
let gaplessPreloadFailUntil = 0;          // 该歌失败冷却截止（ms）
let gaplessPreloadLastAttemptAt = 0;      // 上次尝试时间（最小间隔节流）
let gaplessPreloadLastAttemptSongId = null; // 上次尝试的歌（节流按歌隔离，避免换歌被挡）
const GAPLESS_PRELOAD_MIN_INTERVAL_MS = 1500;
let isCrossfading = false;
// crossfadeTriggered 提升到模块级，因为 performCrossfadeToNext 需要在 fade 完成后重置它。
// BUG 根因：fade 完成后 audioPlayer.currentTime ≈ 3（来自 audioPlayerB 的播放位置），
// 导致 timeupdate 中的 `currentTime < 1` 重置条件永远不满足，下一首 crossfade 永远不触发。
// 这个标志防止同一首歌在播放期间重复触发 crossfade —— 它必须在每首歌的 fade 完成后重置。
let crossfadeTriggered = false;
let currentPlayToken = 0;  // 播放请求令牌，用于防止竞态条件（后发先至的请求覆盖最新请求）
function normalizeMusicSource(source){ return HarmoniaLib.normalizeMusicSource(source); }
function getMusicSourceName(source) {
return normalizeMusicSource(source) === 'kugou' ? '酷狗' : '网易云';
}
function isKugouSongLike(song) {
if (!song || typeof song !== 'object') return false;
if (normalizeMusicSource(song.source) === 'kugou') return true;
const hash = String(song.hash || song.FileHash || song.Hash || '').trim();
const id = String(song.id || song.lyric_id || '').trim();
const pic = String(song.pic_id || song.Image || '').trim();
return /^[a-f0-9]{32}$/i.test(hash)
|| /^[a-f0-9]{32}$/i.test(id)
|| /kugou|kgimg|kugoucdn|\{size\}/i.test(pic);
}
function getSongSource(song) {
if (song?.source) return normalizeMusicSource(song.source);
if (isKugouSongLike(song)) return 'kugou';
return normalizeMusicSource(currentSettings?.source || 'netease');
}
/* 把不安全的 http:// 资源升级为 https://。
 *
 * 为什么必须做：网页版部署在 https（如 harmoniamusicplayer.dpdns.org）时，
 * 浏览器会按「混合内容」策略**直接拦截** http:// 子资源，fetch 抛
 * "Failed to fetch"、<img> 也加载不出来。而酷狗接口返回的封面恒为
 * `http://imge.kugou.com/...` —— 于是动态背景 setAlbum 取不到颜色、
 * 背景不显示（2026-11-01 用户实测报障的根因）。
 *
 * 实测：imge.kugou.com 的 https 与 http 内容一致（200 / image/jpeg / ACAO:*），
 * 故升级协议不会带来 404 或跨域退化。
 * 仅在 https 页面上升级：http 页面加载 https 图片本就允许，无需改动既有行为。
 * 与文件内既有的开屏背景 upgradeUrl（见 fetchStartupBackground）同一口径。 */
function upgradeInsecureUrl(url) {
try {
if (typeof url === 'string' && location.protocol === 'https:' && url.startsWith('http://')) {
return 'https://' + url.slice(7);
}
} catch (_) { /* location 不可用时原样返回 */ }
return url;
}
function normalizeKugouImageUrl(url) {
if (typeof url !== 'string' || !url.trim()) return '';
/* {size} 是酷狗封面模板占位符，先替换成实际尺寸再升级协议 */
return upgradeInsecureUrl(url.replace('{size}', '500'));
}
function extractNameFromKugouFileName(fileName, fallbackArtist = '') {
if (typeof fileName !== 'string') return '';
const splitMark = ' - ';
const idx = fileName.indexOf(splitMark);
if (idx > 0) {
const artistPart = fileName.slice(0, idx).trim();
const titlePart = fileName.slice(idx + splitMark.length).trim();
if (titlePart) return titlePart;
if (!fallbackArtist && artistPart) return artistPart;
}
return fileName.trim();
}
function toArtistText(artist) {
return Array.isArray(artist) ? artist.join('、') : (artist || '未知歌手');
}
function normalizeTrack(track = {}, fallbackSource = 'netease'){ return HarmoniaLib.normalizeTrack(track, fallbackSource); }
function normalizeStoredTrackList(list) {
if (!Array.isArray(list)) return [];
return list
.filter(item => item && typeof item === 'object')
.map(item => normalizeTrack(item, 'netease'));
}
function normalizeKugouSearchResult(item = {}) {
const hash = (item.FileHash || item.Hash || item.SQ?.Hash || '').trim();
if (!hash) return null;
const artist = item.SingerName || (Array.isArray(item.Singers) ? item.Singers.map(x => x?.name).filter(Boolean).join('、') : '');
/* 歌名来源优先级：OriSongName（酷狗给出的原始歌名，最可信）优先于从 FileName 解析。
 *
 * 为什么必须这个顺序：FileName 是「歌手 - 歌名」的拼接串，当**歌手名本身含连字符**
 * 时（如 "Carolina Gaitán - La Gaita"），按首个 " - " 切分会把歌手名截断，
 * 截出的片段被当成歌名 —— 后续拿去网易云匹配必然落空。
 * OriSongName 是独立字段，不受拼接格式影响，故先取它；缺该字段时才回落解析 FileName
 * （老接口/部分曲目可能不返回 OriSongName）。 */
let name = '';
if (item.OriSongName) {
name = item.OriSongName;
if (item.Suffix && !name.includes(item.Suffix)) {
name += item.Suffix;
}
}
if (!name && item.FileName) {
name = extractNameFromKugouFileName(item.FileName, artist);
}
name = name || '未知歌曲';
return {
id: hash,
hash,
source: 'kugou',
name,
artist: artist || '未知歌手',
album: item.AlbumName || '',
pic_id: normalizeKugouImageUrl(item.Image || ''),
lyric_id: hash,
duration: Number(item.Duration) || 0
};
}
function getSourceBadgeHtml(song) {
const source = getSongSource(song);
return `<span class="source-badge ${source}">${getMusicSourceName(source)}</span>`;
}
function applyMusicSource(source, { persist = true, toast = false } = {}) {
const normalized = normalizeMusicSource(source);
currentSettings.source = normalized;
musicSourceRadios.forEach(radio => {
radio.checked = radio.value === normalized;
});
if (persist) {
localStorage.setItem(MUSIC_SOURCE_KEY, normalized);
}
if (toast) {
showDynamicIslandToast(`已切换音源：${getMusicSourceName(normalized)}`, 1800);
}
}
function normalizeKugouQuality(value) {
const allowed = ['128', '320', 'flac', 'high'];
return allowed.includes(String(value)) ? String(value) : '320';
}
function getKugouQualityName(value = getKugouAudioQuality()) {
const normalized = normalizeKugouQuality(value);
const names = {
'128': '128 MP3',
'320': '320 MP3',
flac: '无损',
high: '高解析无损'
};
return names[normalized] || '320 MP3';
}
function getKugouAudioQuality() {
return normalizeKugouQuality(localStorage.getItem(KUGOU_QUALITY_KEY) || currentSettings.kugouQuality || '320');
}
function applyKugouAudioQuality(value, { persist = true, toast = false } = {}) {
const normalized = normalizeKugouQuality(value);
currentSettings.kugouQuality = normalized;
kugouQualityRadios.forEach(radio => {
radio.checked = radio.value === normalized;
});
if (persist) {
localStorage.setItem(KUGOU_QUALITY_KEY, normalized);
}
if (toast) {
showDynamicIslandToast(`酷狗音质已切换：${getKugouQualityName(normalized)}`, 1800);
}
return normalized;
}
function safeJsonParse(value, fallback = null) {
try {
return value ? JSON.parse(value) : fallback;
} catch (error) {
return fallback;
}
}
function getKugouVipCacheRecord() {
const raw = safeJsonParse(localStorage.getItem(KUGOU_VIP_LAST_STATUS_KEY));
if (!raw) return null;
if (raw.version === KUGOU_VIP_STATUS_CACHE_VERSION && raw.detail) {
return raw;
}
if (raw.status !== undefined && raw.data) {
return {
version: 1,
		userId: String(raw?.data?.userid || getKugouStoredUserId() || ''),
checkedAt: 0,
detail: raw
};
}
return null;
}
function isKugouVipCacheForCurrentAccount(record) {
	if (!record || !record.detail) return false;
	const savedUserId = getKugouStoredUserId();
	const recordUserId = String(record.userId || record?.detail?.data?.userid || '').trim();
	if (!savedUserId || !recordUserId) return !!kugouToken;
	return savedUserId === recordUserId;
}
function getKugouStoredUserId() {
	return String(sessionStorage.getItem('kugouUserId') || localStorage.getItem('kugouUserId') || kugouUserId || '').trim();
}
function saveKugouVipCache(detail) {
	if (!detail || typeof detail !== 'object') return;
	const record = {
	version: KUGOU_VIP_STATUS_CACHE_VERSION,
	userId: String(detail?.data?.userid || sessionStorage.getItem('kugouUserId') || localStorage.getItem('kugouUserId') || kugouUserId || ''),
	checkedAt: Date.now(),
	checkedDate: getLocalDateKey(),
	detail
	};
	localStorage.setItem(KUGOU_VIP_LAST_STATUS_KEY, JSON.stringify(record));
}
function getKugouVipCacheCheckedText(record) {
if (!record?.checkedAt) return '已显示上次识别结果。';
return `已显示上次识别结果：${new Date(record.checkedAt).toLocaleString()}。`;
}
function restoreKugouVipStatusFromCache(progress = '') {
if (!kugouToken) {
setKugouVipStatusUI(null, progress || '请先登录酷狗账号。');
return null;
}
const record = getKugouVipCacheRecord();
if (!isKugouVipCacheForCurrentAccount(record)) {
setKugouVipStatusUI(null, progress || '登录状态已读取，可识别 VIP 身份。');
return null;
}
const analysis = analyzeKugouVipDetail(record.detail);
setKugouVipStatusUI(analysis, progress || getKugouVipCacheCheckedText(record));
return analysis;
}
function getLocalDateKey(date = new Date()) {
const y = date.getFullYear();
const m = String(date.getMonth() + 1).padStart(2, '0');
const d = String(date.getDate()).padStart(2, '0');
return `${y}-${m}-${d}`;
}
function delay(ms) {
return new Promise(resolve => setTimeout(resolve, ms));
}
function isKugouTokenExpired() {
const issuedAt = Number(localStorage.getItem(KUGOU_TOKEN_CACHE_KEY) || 0);
if (!issuedAt) return false;
return Date.now() - issuedAt > KUGOU_TOKEN_TTL_MS;
}
function markKugouTokenIssued() {
try { localStorage.setItem(KUGOU_TOKEN_CACHE_KEY, String(Date.now())); } catch (e) { console.warn('[storage] setItem failed:', e?.message); }
}
/* ── 酷狗鉴权错误分级（网页版移植自客户端 HarmoniaApp/网页源码/js/main.js，双源同步）──
   背景：旧实现把任何 status/code=152 或 msg 含「未登录」都当成「凭证失效」，
   直接调用 triggerKugouReLogin() 删除 token —— 服务端瞬时异常/设备标识不匹配都会误清登录态。
   现在只做分类并抛出携带 kind/payload 的错误，本地凭证一律不动；
   重登仅由用户主动触发，或由 ensureKugouAuthOnBoot() 在确证失效且非「会话未恢复」时提示。 */
function classifyKugouAuthError(payload) {
const p = payload && typeof payload === 'object' ? payload : {};
const status = Number(p.status ?? p.code ?? p.error_code ?? 0);
const text = String(p.error_msg || p.msg || p.message || '').toLowerCase();
const is152 = status === 152 || text.includes('152') || text.includes('未登录') || text.includes('未获服务端认可');
const looksDfid = status === 1902 || text.includes('dfid') || text.includes('设备') || text.includes('device');
const looksExpired = status === 1901 || status === 401 || status === 403 || text.includes('失效') || text.includes('过期') || text.includes('expired') || text.includes('invalid') || text.includes('unauthorized');
// dfid 提示优先：设备/会话绑定错误与“过期”文案并存时按设备问题处理（如 'device changed, dfid invalid'）
if (looksDfid) return KUGOU_AUTH_KIND_DFID_MISMATCH;
if (looksExpired) return KUGOU_AUTH_KIND_EXPIRED;
if (is152) return KUGOU_AUTH_KIND_TEMP;
return KUGOU_AUTH_KIND_UNKNOWN;
}
function classifyKugouRequestError(error, payload) {
if (error && error.isKugouAuthError && error.kind) return error.kind;
if (isNetworkError(error)) return KUGOU_AUTH_KIND_NETWORK;
return classifyKugouAuthError(payload);
}
function kugouAuthErrorMessage(kind) {
switch (kind) {
case KUGOU_AUTH_KIND_TEMP: return '酷狗凭证未获服务端认可（可能为服务端临时异常，已保留本地登录状态）';
case KUGOU_AUTH_KIND_EXPIRED: return '酷狗凭证已失效，请重新登录';
case KUGOU_AUTH_KIND_DFID_MISMATCH: return '酷狗登录设备标识（dfid）不匹配，正在重新校验';
case KUGOU_AUTH_KIND_NETWORK: return '网络请求失败（网络或服务端无响应），请检查网络后重试';
default: return '酷狗服务异常，请稍后重试';
}
}
function makeKugouAuthError(kind, message, payload) {
const err = new Error(message || kugouAuthErrorMessage(kind));
err.kind = kind;
err.isKugouAuthError = true;
if (payload) err.payload = payload;
return err;
}
/* 当日自动领取额度是否该被「烧掉」：只有确证「今天已领/次数用完」才算，
   瞬时鉴权/网络/服务端异常一律不记，留给补偿重试（见 runKugouVipClaimAndUpgrade 的 catch）。 */
function shouldMarkKugouVipDayAttempted(error, payload) {
if (!error) return true;
if (error && error.isKugouAuthError) return error.kind === KUGOU_AUTH_KIND_UNKNOWN;
const kind = classifyKugouRequestError(error, payload);
if (kind !== KUGOU_AUTH_KIND_UNKNOWN) return false;
const text = String((payload && (payload.error_msg || payload.msg)) || error.message || '').toLowerCase();
if ((text.includes('次数') || text.includes('领完')) && (text.includes('用完') || text.includes('已领') || text.includes('明天') || text.includes('领完'))) return true;
return false;
}
async function wrappedFetchWithRetry(input, init, retries = 2) {
let lastError;
for (let i = 0; i <= retries; i++) {
try {
return await wrappedFetch(input, init);
} catch (error) {
lastError = error;
const msg = String(error.message || '');
if (msg.includes('酷狗凭证已失效') || msg.includes('152') || msg.includes('未登录')) {
throw error; // don't retry auth errors
}
if (isNetworkError(error) || msg.includes('网络请求失败')) {
throw error;
}
if (i < retries) {
await delay(Math.min(1000 * 2 ** i, 8000));
}
}
}
throw lastError;
}
function parseKugouDateTime(value) {
if (!value || typeof value !== 'string') return null;
const normalized = value.replace(/-/g, '/');
const date = new Date(normalized);
return Number.isNaN(date.getTime()) ? null : date;
}
function formatKugouDateTime(value) {
const date = parseKugouDateTime(value);
if (!date) return value || '未知';
const y = date.getFullYear();
const m = String(date.getMonth() + 1).padStart(2, '0');
const d = String(date.getDate()).padStart(2, '0');
const hh = String(date.getHours()).padStart(2, '0');
const mm = String(date.getMinutes()).padStart(2, '0');
return `${y}-${m}-${d} ${hh}:${mm}`;
}
function isKugouVipEntryActive(entry) {
if (!entry || Number(entry.is_vip) !== 1) return false;
const endTimeStr = entry.vip_end_time || entry.su_vip_end_time || entry.m_end_time;
if (!endTimeStr || typeof endTimeStr !== 'string') return false;
const normalized = endTimeStr.replace(/-/g, '/').replace(/\.\d+/, '');
const endDate = new Date(normalized);
if (isNaN(endDate.getTime())) return false; // 无效日期视为异常
const now = new Date();
return endDate.getTime() > now.getTime();
}
function getKugouConceptEntries(detail) {
const list = detail?.data?.busi_vip;
if (!Array.isArray(list)) return [];
return list.filter(item => item && item.busi_type === 'concept');
}
function analyzeKugouVipDetail(detail) {
const conceptEntries = getKugouConceptEntries(detail);
const activeEntries = conceptEntries.filter(isKugouVipEntryActive);
let activeSvip = null;
let activeTvip = null;
for (const entry of activeEntries) {
if (entry.product_type === 'svip') {
activeSvip = entry;
break; // SVIP 优先级最高，找到即停
}
}
if (!activeSvip) {
for (const entry of activeEntries) {
if (entry.product_type === 'tvip') {
activeTvip = entry;
break;
}
}
}
const anyActive = activeSvip || activeTvip || activeEntries[0] || null;
const rootIsVip = Number(detail?.data?.is_vip) === 1;
let state = 'none';
let label = '未开通';
let pill = '未识别';
let pillType = 'error';
let detailText = '未识别到概念版 VIP；可点击下方按钮按流程领取并升级。';
if (activeSvip) {
state = 'svip';
label = '概念版 VIP 已生效';
pill = 'SVIP';
pillType = 'success';
detailText = `概念版 SVIP 有效期至：${formatKugouDateTime(activeSvip.vip_end_time)}。`;
} else if (activeTvip) {
state = 'tvip';
label = '已开通 TVIP';
pill = 'TVIP';
pillType = 'warning';
detailText = `检测到 TVIP 有效期至：${formatKugouDateTime(activeTvip.vip_end_time)}；可继续执行升级为概念版 SVIP。`;
} else if (activeEntries.length) {
state = 'other';
label = '存在其他概念版权益';
pill = '需确认';
pillType = 'warning';
detailText = `检测到 ${activeEntries[0].product_type || '未知'} 权益，有效期至：${formatKugouDateTime(activeEntries[0].vip_end_time)}。`;
} else if (rootIsVip) {
state = 'root_vip';
label = '账号已有普通 VIP';
pill = '非概念版';
pillType = 'warning';
detailText = '账号存在普通 VIP 标记，但未识别到 concept/SVIP 记录。';
}
return {
state,
label,
pill,
pillType,
detailText,
activeSvip,
activeTvip,
anyActive,
conceptEntries,
raw: detail
};
}
function setKugouVipStatusUI(analysis = null, progress = '') {
if (!kugouVipStatusText || !kugouVipStatusPill || !kugouVipDetailText) return;
if (!analysis) {
kugouVipStatusText.textContent = kugouToken ? 'VIP 身份：待检测' : 'VIP 身份：未登录';
kugouVipStatusPill.textContent = kugouToken ? '待检测' : '未登录';
kugouVipStatusPill.className = `vip-pill ${kugouToken ? '' : 'error'}`;
kugouVipDetailText.textContent = kugouToken ? '点下方“识别 VIP 身份”看看当前状态。' : '请先登录酷狗，才能查看和领取 VIP 权益。';
} else {
kugouVipStatusText.textContent = `VIP 身份：${analysis.label}`;
kugouVipStatusPill.textContent = analysis.pill;
kugouVipStatusPill.className = `vip-pill ${analysis.pillType || ''}`;
kugouVipDetailText.textContent = analysis.detailText;
}
if (kugouVipProgressText && typeof progress === 'string') {
kugouVipProgressText.textContent = progress;
}
}
function setKugouVipControlsLoading(loading) {
[kugouVipRefreshBtn, kugouVipAutoBtn].forEach(btn => {
if (!btn) return;
btn.disabled = !!loading;
});
if (kugouVipRefreshBtn) kugouVipRefreshBtn.innerHTML = loading ? '<i class="fas fa-spinner fa-spin"></i> 处理中...' : '<i class="fas fa-sync-alt"></i> 刷新状态';
if (kugouVipAutoBtn) kugouVipAutoBtn.innerHTML = loading ? '<i class="fas fa-spinner fa-spin"></i> 正在处理...' : '<i class="fas fa-bolt"></i> 领取并升级';
}
/* 自定义酷狗接口（设置 → 实验性功能 → 自定义接口）。
   仅替换酷狗音源；仅支持由 MakcRe/KuGouMusicApi 项目部署的接口。
   持久化键沿用开发期临时开关 KUGOU_API_BASE_OVERRIDE，已覆盖过的开发机无感迁移。 */
const KUGOU_API_BASE_DEFAULT = 'https://api-kugou.harmoniamusicplayer.dpdns.org';
const KUGOU_API_BASE_OVERRIDE_KEY = 'KUGOU_API_BASE_OVERRIDE';

/* 无协议时按主机决定补哪个协议：本机默认 http（本地开发服务多为 http），其余默认 https。 */
function kugouApiBaseLooksLocal(raw) {
  const head = String(raw || '').trim().split('/')[0].toLowerCase();
  return /^(\[::1\]|localhost|127(?:\.\d{1,3}){3}|0\.0\.0\.0)(?::\d+)?$/.test(head);
}

/* 归一化用户输入。ok 且 base 为空串表示「使用默认接口」。 */
function normalizeKugouApiBaseInput(raw) {
  if (typeof raw !== 'string') return { ok: false, error: '接口地址格式不正确（只支持 http/https）' };
  const text = raw.trim();
  if (!text) return { ok: true, base: '' };
  if (/\s/.test(text)) return { ok: false, error: '接口地址不能包含空格' };
  if (/[^\x00-\x7F]/.test(text)) return { ok: false, error: '接口地址包含非法字符（只接受 ASCII）' };
  if (text.startsWith('//')) return { ok: false, error: '接口地址需要以 http:// 或 https:// 开头' };
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text);
  const withScheme = hasScheme ? text : (kugouApiBaseLooksLocal(text) ? 'http://' : 'https://') + text;
  let url;
  try { url = new URL(withScheme); } catch (e) { return { ok: false, error: '接口地址无法解析' }; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, error: '接口地址格式不正确（只支持 http/https）' };
  if (!url.hostname) return { ok: false, error: '接口地址缺少主机名' };
  if (url.username || url.password) return { ok: false, error: '接口地址不能包含账号密码' };
  if (url.search || url.hash) return { ok: false, error: '接口地址不能包含查询参数或锚点' };
  return { ok: true, base: (url.origin + url.pathname).replace(/\/+$/, '') };
}

/* 启动时读取覆盖值：非法 / 空 / 读取异常一律回退默认，避免把酷狗链路锁死在坏地址上。 */
function readKugouApiBaseOverride(store) {
  try {
    const raw = store && typeof store.getItem === 'function' ? store.getItem(KUGOU_API_BASE_OVERRIDE_KEY) : null;
    if (!raw) return '';
    const normalized = normalizeKugouApiBaseInput(raw);
    return normalized.ok ? normalized.base : '';
  } catch (e) { return ''; }
}

/* HTTPS 页面访问 http:// 地址会被浏览器按混合内容拦截，保存前就要挡住。 */
function kugouApiBaseMixedContentBlocked(base, pageProtocol) {
  return String(pageProtocol || '') === 'https:' && /^http:\/\//i.test(String(base || ''));
}

function saveKugouApiBaseOverride(store, rawValue, pageProtocol) {
  const normalized = normalizeKugouApiBaseInput(rawValue);
  if (!normalized.ok) return normalized;
  const base = normalized.base;
  if (base && kugouApiBaseMixedContentBlocked(base, pageProtocol)) {
    return { ok: false, error: '当前页面是 HTTPS，浏览器会拦截 http:// 接口地址；请改用 HTTPS 代理，或在本地 http / 桌面端环境调试' };
  }
  try {
    if (!base || base === KUGOU_API_BASE_DEFAULT) store.removeItem(KUGOU_API_BASE_OVERRIDE_KEY);
    else store.setItem(KUGOU_API_BASE_OVERRIDE_KEY, base);
  } catch (e) {
    return { ok: false, error: '保存失败，请检查浏览器存储权限' };
  }
  return { ok: true, base: base, isDefault: !base || base === KUGOU_API_BASE_DEFAULT };
}

function clearKugouApiBaseOverride(store) {
  try { store.removeItem(KUGOU_API_BASE_OVERRIDE_KEY); return true; }
  catch (e) { return false; }
}

/* 桌面端内置接口（2026-11-22）：主进程用 vendor/kugou-api 在本机回环起了一套
   KuGouMusicApi，基址经 preload 注入到 window.harmoniaDesktop.kugouApiBase。
   意义：每台机器一份持久且唯一的设备标识（GUID/MID/DEV），避免共享服务端
   重启换 GUID 导致的 1902「设备不匹配」/152 会话异常。
   空串 = 网页端 / 安卓端 / 内置启动失败 → 走默认远程接口。
   优先级：用户自定义 > 内置 > 默认远程（自定义是实验性开关，显式设置就该生效）。 */
function readEmbeddedKugouApiBase() {
try {
const bridge = typeof window !== 'undefined' ? window.harmoniaDesktop : null;
const raw = bridge && typeof bridge.kugouApiBase === 'string' ? bridge.kugouApiBase.trim() : '';
if (!raw) return '';
const normalized = normalizeKugouApiBaseInput(raw);
if (!normalized.ok) return '';
// 与 preload 的校验保持一致：只认回环 http（桥接值不该能指到任意域名）
return /^http:\/\/(?:127\.0\.0\.1|\[::1\]|localhost):\d{1,5}$/i.test(normalized.base) ? normalized.base : '';
} catch (e) { return ''; }
}
const KUGOU_API_EMBEDDED_BASE = readEmbeddedKugouApiBase();

const KUGOU_API_BASE = readKugouApiBaseOverride(localStorage) || KUGOU_API_EMBEDDED_BASE || KUGOU_API_BASE_DEFAULT;

/* 启动时打印当前生效接口：排查「接口异常/被限流」时第一眼要看的信息。
   内置接口带标注——它和自定义接口在设置页里的归因完全不同。 */
try {
  console.info('[kugou-api] 生效接口: ' + KUGOU_API_BASE + (KUGOU_API_EMBEDDED_BASE ? '（内置）' : ''));
} catch (e) { }

function initKugouApiEndpointSettings() {
  const input = document.getElementById('kugouApiBaseInput');
  const saveBtn = document.getElementById('kugouApiBaseSaveBtn');
  const resetBtn = document.getElementById('kugouApiBaseResetBtn');
  const status = document.getElementById('kugouApiBaseStatus');
  if (!input || !saveBtn || !resetBtn || !status) return;
  const isDefault = KUGOU_API_BASE === KUGOU_API_BASE_DEFAULT;
  // 内置接口是「随应用自带的默认实现」，不是用户自定义：输入框保持空、文案单独说明，
  // 否则每次启动都会显示一个随机的 127.0.0.1:<port>，看起来像用户填错了。
  const isEmbedded = !!KUGOU_API_EMBEDDED_BASE && KUGOU_API_BASE === KUGOU_API_EMBEDDED_BASE;
  input.value = (isDefault || isEmbedded) ? '' : KUGOU_API_BASE;
  status.style.color = '';
  status.textContent = isEmbedded
    ? '当前生效：应用内置接口（' + KUGOU_API_EMBEDDED_BASE + '）'
    : (isDefault
      ? '当前生效：默认接口（' + KUGOU_API_BASE_DEFAULT + '）'
      : '当前生效：自定义接口（' + KUGOU_API_BASE + '）');
  function showError(message) {
    status.style.color = 'var(--error-color)';
    status.textContent = message;
    input.focus();
  }
  function apply() {
    const result = saveKugouApiBaseOverride(localStorage, input.value, location.protocol);
    if (!result.ok) { showError(result.error); return; }
    location.reload();
  }
  saveBtn.addEventListener('click', apply);
  input.addEventListener('keydown', function (event) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    apply();
  });
  resetBtn.addEventListener('click', function () {
    if (!clearKugouApiBaseOverride(localStorage)) { showError('恢复默认失败，请检查浏览器存储权限'); return; }
    location.reload();
  });
}
initKugouApiEndpointSettings();

/* 是否为本项目的酷狗 API 请求：线上域名含 api-kugou；本地调试把 base 覆盖成 127.0.0.1 时，
   需按 base 前缀判断，否则 Authorization 注入 / 鉴权分类 / 滑动续期都会被整段跳过（实测表现为 20017）。 */
function isKugouApiUrl(url) {
const u = String(url || '');
if (!u) return false;
if (u.includes('api-kugou')) return true;
return !!(typeof KUGOU_API_BASE === 'string' && KUGOU_API_BASE && u.startsWith(KUGOU_API_BASE));
}
function buildKugouApiUrl(path, params = {}, includeToken = true, skipTimestamp = true) {
const url = new URL(`${KUGOU_API_BASE}${path}`);
Object.entries(params).forEach(([key, value]) => {
if (value !== undefined && value !== null && value !== '') {
url.searchParams.set(key, String(value));
}
});
if (includeToken && kugouToken && !url.searchParams.has('token')) {
/* H5：token 已迁到 Authorization 头（见 wrappedFetch api-kugou 分支），不再写入 URL。 */
}
if (!skipTimestamp && !url.searchParams.has(KUGOU_API_NO_CACHE_PARAM)) {
kugouApiNoCacheCounter += 1;
url.searchParams.set(KUGOU_API_NO_CACHE_PARAM, `${Date.now()}_${kugouApiNoCacheCounter}`);
}
return url.toString();
}
async function withKugouRequestDedup(key, fetcher, ttlMs = 30000) {
const existing = kugouPendingRequests.get(key);
if (existing) {
try { return await existing; } catch (e) { throw e; }
}
let resolve, reject;
const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
const timer = setTimeout(() => kugouPendingRequests.delete(key), ttlMs);
kugouPendingRequests.set(key, promise);
(async () => {
try { const result = await fetcher(); resolve(result); return result; }
catch (e) { reject(e); throw e; }
finally { clearTimeout(timer); kugouPendingRequests.delete(key); }
})();
return promise;
}
async function fetchKugouVipDetail() {
if (!kugouToken) throw new Error('请先登录酷狗账号');
const res = await wrappedFetchWithRetry(buildKugouApiUrl('/user/vip/detail', {}, true, false), { credentials: 'include' });
if (!res.ok) throw new Error('VIP 身份识别请求失败');
const data = await res.json();
if (data.status !== 1) throw new Error(data.error_msg || data.msg || 'VIP 身份识别失败');
try {
const userInfo = data?.data || {};
if (userInfo.nickname) localStorage.setItem('kugouNickname', userInfo.nickname);
if (userInfo.pic) localStorage.setItem('kugouPic', userInfo.pic);
localStorage.setItem(KUGOU_USER_INFO_CACHE_KEY, JSON.stringify({
nickname: userInfo.nickname || localStorage.getItem('kugouNickname'),
pic: userInfo.pic || localStorage.getItem('kugouPic'),
ts: Date.now()
}));
} catch (e) {  }
kugouVipLastDetail = data;
saveKugouVipCache(data);
return data;
}
async function fetchKugouUserInfo() {
if (!kugouToken) return null;
try {
const cached = JSON.parse(localStorage.getItem(KUGOU_USER_INFO_CACHE_KEY) || 'null');
if (cached && Date.now() - (cached.ts || 0) < KUGOU_USER_INFO_CACHE_TTL_MS) {
return cached;
}
} catch (e) {  }
try {
const detail = await fetchKugouVipDetail();
const userInfo = detail?.data || {};
const nickname = userInfo.nickname || localStorage.getItem('kugouNickname');
const pic = userInfo.pic || localStorage.getItem('kugouPic');
const record = { nickname, pic, ts: Date.now() };
try { localStorage.setItem(KUGOU_USER_INFO_CACHE_KEY, JSON.stringify(record)); } catch (e) { console.warn('[storage] setItem failed:', e?.message); }
return record;
} catch (e) {
return null;
}
}
async function refreshKugouVipStatus({ silent = false } = {}) {
if (!kugouToken) {
setKugouVipStatusUI(null, '请先登录酷狗账号。');
if (!silent) showError('请先登录酷狗账号', 2200);
return null;
}
if (!silent) setKugouVipControlsLoading(true);
try {
const analysis = await withKugouRequestDedup('kugou-vip-refresh', async () => {
const detail = await fetchKugouVipDetail();
const result = analyzeKugouVipDetail(detail);
setKugouVipStatusUI(result, `上次识别：${new Date().toLocaleString()}。`);
return result;
});
return analysis;
} catch (error) {
const cached = restoreKugouVipStatusFromCache(`实时识别失败：${error.message}。已保留上次识别结果，稍后可再次刷新。`);
if (!cached) {
setKugouVipStatusUI(null, `识别失败：${error.message}`);
}
if (!silent) showError(`识别失败：${error.message}`, 3000);
return cached;
} finally {
if (!silent) setKugouVipControlsLoading(false);
}
}
async function claimKugouYouthVipUntilComplete({ onProgress } = {}) {
return withKugouRequestDedup('kugou-vip-claim', async () => {
const maxCalls = 8;
let lastPayload = null;
for (let i = 0; i < maxCalls; i++) {
const res = await wrappedFetch(buildKugouApiUrl('/youth/vip', {}, true, false), { credentials: 'include' });
if (!res.ok) throw new Error('领取 VIP 请求失败');
const payload = await res.json();
if (payload.status !== 1) throw new Error(payload.error_msg || payload.msg || '领取 VIP 失败');
lastPayload = payload;
const data = payload.data || {};
const total = Number(data.total) || maxCalls;
const done = Number(data.done) || 0;
const remain = Number(data.remain);
const remainVipHour = Number(data.remain_vip_hour);
const award = Number(data.award_vip_hour) || 3;
onProgress?.(`领取进度：${Math.min(done, total)}/${total}，本次增加 ${award} 小时，剩余待领取 ${Number.isFinite(remainVipHour) ? remainVipHour : Math.max(total - done, 0) * award} 小时。`);
if (remainVipHour <= 0 || remain <= 0 || done >= total) break;
await delay(650);
}
return lastPayload;
});
}
async function upgradeKugouYouthVip({ onProgress } = {}) {
return withKugouRequestDedup('kugou-vip-upgrade', async () => {
onProgress?.('正在升级为概念版 VIP...');
const res = await wrappedFetch(buildKugouApiUrl('/youth/day/vip/upgrade', {}, true, false), { credentials: 'include' });
if (!res.ok) throw new Error('升级概念版 VIP 请求失败');
const payload = await res.json();
if (payload.status !== 1) throw new Error(payload.error_msg || payload.msg || '升级概念版 VIP 失败');
const hours = payload?.data?.recharge_hours;
onProgress?.(`升级请求成功${hours ? `，已处理 ${hours} 小时权益` : ''}，正在复查身份...`);
return payload;
});
}
let kugouVipAutoLoopTimer = null;
let kugouVipAutoLoopActive = false;
/* VIP 当日领取的补偿重试计数：每轮 start 清零，上限 3 次（见 runKugouVipClaimAndUpgrade 的 catch） */
let kugouVipTempRetryCount = 0;
async function runKugouVipClaimAndUpgrade({ manual = false, isAutoLoop = false } = {}) {
if (kugouVipOperationInProgress) {
if (manual) showError('VIP 流程正在执行，请勿重复点击', 2200);
return null;
}
if (!kugouToken) {
setKugouVipStatusUI(null, '请先登录酷狗账号。');
if (manual) triggerKugouReLogin();
return null;
}
kugouVipOperationInProgress = true;
setKugouVipControlsLoading(true);
const progressLines = [];
const pushProgress = (line) => {
progressLines.push(line);
const latest = progressLines.slice(-4).join('\n');
if (kugouVipProgressText) kugouVipProgressText.textContent = latest;
};
try {
pushProgress('正在查看你的 VIP 状态...');
let detail = await fetchKugouVipDetail();
let analysis = analyzeKugouVipDetail(detail);
setKugouVipStatusUI(analysis, progressLines.join('\n'));
if (analysis.state === 'svip') {
pushProgress('你已经是概念版 SVIP 了，不需要再领。');
localStorage.setItem(KUGOU_VIP_LAST_AUTO_DATE_KEY, getLocalDateKey());
return analysis;
}
pushProgress('准备领取今日 VIP...');
const { payload, remain, done, total } = await claimKugouYouthVipOnce({ onProgress: pushProgress });
if (remain > 0) {
pushProgress(`今天还能领 ${remain} 次，稍后自动继续。`);
if (kugouVipAutoLoopTimer) clearTimeout(kugouVipAutoLoopTimer);
kugouVipAutoLoopTimer = setTimeout(() => {
/* 先清句柄再入队：否则「已触发但未清空」的定时器会让 finally 的
   闩锁推断误判为仍有后续循环，等同于旧缺陷（永久早退）。 */
kugouVipAutoLoopTimer = null;
runKugouVipClaimAndUpgrade({ manual: false, isAutoLoop: true });
}, 2 * 60 * 1000);
kugouVipAutoLoopActive = true;
return null;
} else {
pushProgress('今天领的次数用完了，试试升级概念版 VIP...');
await upgradeKugouYouthVip({ onProgress: pushProgress });
await delay(700);
detail = await fetchKugouVipDetail();
analysis = analyzeKugouVipDetail(detail);
setKugouVipStatusUI(analysis, progressLines.concat(`升级后状态：${analysis.label}`).slice(-5).join('\n'));
localStorage.setItem(KUGOU_VIP_LAST_AUTO_DATE_KEY, getLocalDateKey());
if (analysis.state === 'svip') {
showDynamicIslandToast('概念版 VIP 已生效', 2600);
} else if (manual) {
showError('已完成操作，但暂未看到 SVIP 生效，过一会儿再点“刷新状态”看看', 3800);
}
return analysis;
}
} catch (error) {
/* 只有确证「今天已领/次数用完」才烧掉当天额度；瞬时鉴权/网络/服务端异常保留额度并补偿重试 */
const _markDay = shouldMarkKugouVipDayAttempted(error, error && error.payload);
if (_markDay) {
localStorage.setItem(KUGOU_VIP_LAST_AUTO_DATE_KEY, getLocalDateKey());
}
pushProgress(`出错了：${error.message}`);
if (manual) showError(`VIP 操作失败：${error.message}`, 4200);
/* 认证/网络/服务端临时失败不烧当天额度；后台失败安排一次 30s 补偿重试（上限 3 次） */
if (!_markDay && !manual && kugouVipTempRetryCount < 3) {
kugouVipTempRetryCount += 1;
if (kugouVipAutoLoopTimer) clearTimeout(kugouVipAutoLoopTimer);
kugouVipAutoLoopTimer = setTimeout(() => {
kugouVipAutoLoopTimer = null;
runKugouVipClaimAndUpgrade({ manual: false, isAutoLoop: true });
}, 30 * 1000);
}
return null;
} finally {
kugouVipOperationInProgress = false;
setKugouVipControlsLoading(false);
/* 闩锁回收：kugouVipAutoLoopActive 表示「自动链还有后续迭代待跑」。
   旧实现只在 clearKugouVipLoopTimer() 里复位，而该函数唯一调用点是重新登录，
   于是走过一次 remain>0 分支后闩锁永久为 true，scheduleKugouVipAutoRun 的
   早退会让本次会话余下时间全部失效（自动领取静默停摆）。
   此处按「是否还有挂起的后续定时器」判定：没有则说明链条已结束，释放闩锁。 */
if (!kugouVipAutoLoopTimer) kugouVipAutoLoopActive = false;
}
}
/* 非破坏性重登提示：只弹提示并切到设置-账户页，绝不删除本地凭证。
   旧实现走 triggerKugouReLogin()（会清 token/userId/昵称/头像），这是「误清登录态」的主因。 */
function promptKugouRelogin(message) {
const _msg = message || '请先在设置-账户中登录酷狗账号';
showError(_msg, 3200);
try {
openSettingsModal(settingsToggle);
} catch (_) { }
const accountTab = document.querySelector('.settings-tab[data-tab="account"]') || document.querySelector('.nav-item[data-tab="account"]');
if (accountTab) accountTab.click();
try { updateTimeDisplayPreview(); } catch (_) { }
updateKugouAccountUI();
}
/* 启动静默校验：有 token 时探一次服务端，按分类决定「保留并重试」还是「提示重登」。
   关键规则（与客户端一致）：
   1) 校验失败一律不清凭证；
   2) 判定为「失效」但凭证最近 24h 内签发/校验过 → 视为服务端会话未恢复，降级为保留 + 30s 重试，
      不提示重登（服务端未下发持久 Cookie 时，重开浏览器后「失效」是常态而非真失效）；
   3) 其余失败（网络/服务端异常/临时 152/设备不匹配）同样保留 + 30s 重试。 */
/* ── 酷狗 token 续期（滑动 30 天）──────────────────────────────────────
   实测依据（.tmp-kugou-refresh-spike.md）：
   - GET {KUGOU_API_BASE}/login/token + 头 Authorization: token=…;userid=… → 200 / status:1；
   - 不需要客户端保存登录时的 t1（服务端设备标识固定，t1 自造）；
   - 返回的 token 与输入**完全相同**，酷狗只把 t_expire_time 重算为「当下 + 30 天」；
   - userid 硬性必填，缺失时酷狗返回 error_code 20018。
   本函数只负责「发请求 + 校验 + 写回」；何时调用由调用点决定（见 maybeRefreshKugouToken）。 */
const KUGOU_REFRESH_MIN_INTERVAL_MS = 6 * 60 * 60 * 1000;        // 6h 防抖
const KUGOU_REFRESH_EXPIRE_MARGIN_MS = 10 * 24 * 60 * 60 * 1000;  // 剩余 <10 天就续
const KUGOU_REFRESH_LEGACY_AGE_MS = 20 * 24 * 60 * 60 * 1000;     // 无权威到期时间时的回退阈值
let kugouRefreshInFlight = null;
let kugouRefreshLastAttemptAt = 0;
let kugouRefreshBackoffMs = KUGOU_REFRESH_MIN_INTERVAL_MS;

/* 纯函数：是否值得续期。cred.tExpireTime 单位为秒（酷狗原样返回） */
function kugouRefreshNeededFrom(cred, now) {
const c = cred || {};
if (!c.token || !c.userId) return false;            // 缺 userid 必然 20018，不发请求
if (typeof c.tExpireTime === 'number' && c.tExpireTime > 0) {
return c.tExpireTime * 1000 - now < KUGOU_REFRESH_EXPIRE_MARGIN_MS;
}
const anchor = Number(c.lastRefreshAt || c.issuedAt || 0);   // 旧记录没有权威到期时间
return anchor > 0 && now - anchor > KUGOU_REFRESH_LEGACY_AGE_MS;
}

function kugouRefreshNeeded() {
return kugouRefreshNeededFrom(kugouCredentialStore.read(), Date.now());
}

async function refreshKugouToken() {
if (kugouRefreshInFlight) return kugouRefreshInFlight;          // 单飞
const cred = kugouCredentialStore.read();
if (!cred.token || !cred.userId) return { ok: false, kind: 'no_credential' };
const now = Date.now();
if (now - kugouRefreshLastAttemptAt < kugouRefreshBackoffMs) return { ok: false, kind: 'throttled' };
kugouRefreshLastAttemptAt = now;
kugouRefreshInFlight = (async () => {
try {
/* _kugouRefreshRetried 必须带：防止 wrappedFetch 鉴权分支对续期请求本身再次触发续期 */
const res = await wrappedFetch(`${KUGOU_API_BASE}/login/token?_t=${Date.now()}`, {
skipIslandStatus: true,
_kugouRefreshRetried: true,
});
const payload = await res.json().catch(() => null);
if (!payload || Number(payload.status) !== 1) {
const kind = classifyKugouAuthError(payload);
kugouRefreshBackoffMs = Math.min(kugouRefreshBackoffMs * 2, 24 * 60 * 60 * 1000);
try { console.warn('[kugou-refresh] failed:', kind, payload && payload.error_code); } catch (_) { }
return { ok: false, kind, payload };
}
const data = payload.data || {};
const nextToken = typeof data.token === 'string' && data.token ? data.token : cred.token;
const nextUserId = String(data.userid || cred.userId);
const nextExpire = Number(data.t_expire_time || 0);
kugouCredentialStore.write(Object.assign(
{ token: nextToken, userId: nextUserId, lastRefreshAt: Date.now() },
nextExpire > 0 ? { tExpireTime: nextExpire } : {}
));
kugouToken = nextToken;                       // 同步内存态（wrappedFetch 用它拼 Authorization）
kugouUserId = nextUserId;
kugouRefreshBackoffMs = KUGOU_REFRESH_MIN_INTERVAL_MS;
try { console.info('[kugou-refresh] ok:', JSON.stringify({ exp: nextExpire, days: nextExpire ? (nextExpire * 1000 - Date.now()) / 86400000 : null })); } catch (_) { }
try { if (typeof refreshKugouVipStatus === 'function') refreshKugouVipStatus({ silent: true }); } catch (_) { }
return { ok: true, tExpireTime: nextExpire };
} catch (error) {
const kind = classifyKugouRequestError(error, error && error.payload);
kugouRefreshBackoffMs = Math.min(kugouRefreshBackoffMs * 2, 24 * 60 * 60 * 1000);
try { console.warn('[kugou-refresh] error:', kind, error && error.message); } catch (_) { }
return { ok: false, kind, error };
} finally {
kugouRefreshInFlight = null;
}
})();
return kugouRefreshInFlight;
}

/* 续期的唯一调用入口：先判断值不值得续，再发请求；任何失败都不抛异常、不动凭证 */
async function maybeRefreshKugouToken(reason) {
try {
if (!kugouRefreshNeeded()) return false;
const r = await refreshKugouToken();
if (r && r.ok) { try { console.info('[kugou-refresh] triggered by', reason); } catch (_) { } }
return !!(r && r.ok);
} catch (_) {
return false;
}
}

async function ensureKugouAuthOnBoot() {
if (!kugouToken) return false;
/* 启动时先看要不要续期：临近到期（<10 天）就静默续一次，再走既有 VIP 校验 */
await maybeRefreshKugouToken('boot');
try {
try { console.info('[kugou-auth] boot:', JSON.stringify({ t: !!kugouToken, d: !!kugouDfid, u: !!kugouUserId, sessT: !!sessionStorage.getItem('kugouToken'), lsT: !!localStorage.getItem('kugouToken'), lastValidAt: Number(localStorage.getItem('kugouTokenLastValidAt') || 0) })); } catch (_) { }
try {
const detail = await fetchKugouVipDetail();
const analysis = analyzeKugouVipDetail(detail);
setKugouVipStatusUI(analysis, 'VIP 状态已同步：' + new Date().toLocaleString() + '。');
if (kugouAuthBootRetryTimer) { clearTimeout(kugouAuthBootRetryTimer); kugouAuthBootRetryTimer = null; }
scheduleKugouVipAutoRun(false);
kugouAuthLastValidAt = Date.now();
try { localStorage.setItem('kugouTokenLastValidAt', String(kugouAuthLastValidAt)); } catch (_) { }
return true;
} catch (error) {
const kind = classifyKugouRequestError(error, error && error.payload);
const cached = restoreKugouVipStatusFromCache('实时校验失败：' + error.message + '。已保留上次识别结果。');
if (kind === KUGOU_AUTH_KIND_EXPIRED) {
let lastGood = Number(kugouAuthLastValidAt || 0);
const issuedAt = Number(localStorage.getItem(KUGOU_TOKEN_CACHE_KEY) || 0);
if (issuedAt > lastGood) lastGood = issuedAt;
const freshSessionArtifact = lastGood > 0 && (Date.now() - lastGood) < 24 * 60 * 60 * 1000;
if (freshSessionArtifact) {
setKugouVipStatusUI(cached, '服务端会话未恢复（可能因重启丢失登录会话），已保留登录状态，稍后自动重试。');
if (!kugouAuthBootRetryTimer) {
kugouAuthBootRetryTimer = setTimeout(() => {
kugouAuthBootRetryTimer = null;
ensureKugouAuthOnBoot();
}, 30 * 1000);
}
} else {
setKugouVipStatusUI(cached, '酷狗凭证已失效，请在设置-账户重新登录。');
promptKugouRelogin('酷狗凭证已失效，请重新登录');
}
} else {
setKugouVipStatusUI(cached, '服务端暂不可用：' + error.message + '。已保留登录状态，稍后自动重试。');
if (!kugouAuthBootRetryTimer) {
kugouAuthBootRetryTimer = setTimeout(() => {
kugouAuthBootRetryTimer = null;
ensureKugouAuthOnBoot();
}, 30 * 1000);
}
}
return false;
}
} catch (e) {
/* 启动路径不 await 调用，这里兜底避免未处理的 Promise 拒绝 */
console.warn('[kugou-auth] boot check failed:', e && e.message);
return false;
}
}
function initKugouQualityAndVipSettings() {
applyKugouAudioQuality(localStorage.getItem(KUGOU_QUALITY_KEY) || currentSettings.kugouQuality || '320', { persist: false, toast: false });
kugouQualityRadios.forEach(radio => {
radio.addEventListener('change', (e) => {
if (!e.target.checked) return;
applyKugouAudioQuality(e.target.value, { persist: true, toast: true });
});
});
if (kugouVipAutoToggle) {
kugouVipAutoToggle.checked = localStorage.getItem(KUGOU_VIP_AUTO_KEY) === 'true';
kugouVipAutoToggle.addEventListener('change', (e) => {
localStorage.setItem(KUGOU_VIP_AUTO_KEY, e.target.checked ? 'true' : 'false');
if (e.target.checked) {
showDynamicIslandToast('已开启每日自动领取（每2分钟一次）', 2200);
scheduleKugouVipAutoRun(true);
} else {
showDynamicIslandToast('已关闭 VIP 自动领取', 2200);
clearKugouVipLoopTimer();
}
});
}
if (kugouVipRefreshBtn) {
kugouVipRefreshBtn.addEventListener('click', () => refreshKugouVipStatus());
}
if (kugouVipAutoBtn) {
kugouVipAutoBtn.addEventListener('click', () => runKugouVipClaimAndUpgrade({ manual: true }));
}
if (kugouToken) {
restoreKugouVipStatusFromCache('已读取本地 VIP 识别结果，正在同步最新状态...');
/* 走分级校验：失败不清凭证，临时失败/会话未恢复会自动 30s 重试 */
ensureKugouAuthOnBoot();
} else {
setKugouVipStatusUI(null, '请先登录酷狗账号。');
}
scheduleKugouVipAutoRun(false);
}
function scheduleKugouVipAutoRun(force = false) {
/* 自动链路是显式 opt-in：开关关闭时连手动 force（登录成功）也不触发，
   与恢复前的原设计一致，避免在用户未同意时替其消耗每日领取次数。 */
if (localStorage.getItem(KUGOU_VIP_AUTO_KEY) !== 'true') return;
if (!kugouToken) return;
const today = getLocalDateKey();
const lastDate = localStorage.getItem(KUGOU_VIP_LAST_AUTO_DATE_KEY);
if (!force && lastDate === today) return;
if (kugouVipAutoLoopActive) return;
window.setTimeout(() => {
if (localStorage.getItem(KUGOU_VIP_AUTO_KEY) !== 'true') return;
if (!kugouToken) return;
const latestDate = localStorage.getItem(KUGOU_VIP_LAST_AUTO_DATE_KEY);
if (!force && latestDate === today) return;
runKugouVipClaimAndUpgrade({ manual: false, isAutoLoop: true });
}, force ? 200 : 1200);
}
function clearKugouVipLoopTimer() {
if (kugouVipAutoLoopTimer) {
clearTimeout(kugouVipAutoLoopTimer);
kugouVipAutoLoopTimer = null;
}
kugouVipAutoLoopActive = false;
kugouVipTempRetryCount = 0;
}
let currentPage = 1;
let currentSearchResults = [];
let searchRequestToken = 0; /* M10: 搜索请求序列令牌，防止旧响应覆盖新结果 */
let currentTrackIndex = -1;
let playlist = normalizeStoredTrackList(safeJsonParse(localStorage.getItem('musicPlaylist'), []));
let favorites = normalizeStoredTrackList(safeJsonParse(localStorage.getItem('musicFavorites'), []));
let currentPlaybackRate=1;
let history = normalizeStoredTrackList(safeJsonParse(localStorage.getItem('musicHistory'), []));
let currentPlaylistIdx = -1;
let currentActivePlaylist = playlist;
let currentWallpaperUrl = '';
let amLyricsData = [];
let rawLyricText = '';
let rawTlyricText = '';
/* 原始 TTML 文本（桌面歌词直通用）。仅在当前歌词来源确为 TTML 时非空，
   其余格式一律清空——否则上一次的 TTML 会被误当成当前歌词推给桌面端。
   桌面端拿到原文可本地解析出多声部（ttm:agent）、背景人声（x-bg）与重叠时间轴；
   若只发序列化后的 LRC，这些信息在序列化时就已丢失，无法还原。 */
let rawTTMLText = '';
let isPlaying = false;
let currentPlayMode = 'normal';
let currentTab = 'playlist';
let isDynamicIslandExpanded = false;
let lyricsVisible = !isMobile();
let currentSongInfo = {name: '',artist: '',album: '',source: ''};
let currentSongData = null;
let sidebarSearchQuery = '';
let sidebarSortMode = 'none'; // 'none', 'az', 'za', 'custom'
let sidebarSourceFilter = null; // null, 'netease', 'kugou'
let isDragging = false;
let dragSourceIndex = -1;
let customOrder = {}; // 存储每个列表的自定义顺序
let currentPlayingId = null;  // 当前播放的歌曲ID
let playlistOrder = [];       // 播放列表的当前顺序（ID数组）
let playlistSelected = new Set(); // 播放列表中勾选的歌曲ID集合
let isPlaylistDeleteMode = false; // 是否处于播放列表批量删除模式
let isMobileLyricsFullscreen = false;
/* ── 无歌词/纯音乐时播放卡片平滑居中（设计：docs/superpowers/specs/2026-09-30-no-lyrics-player-centering-design.md）── */
let lyricsAvailable = true;                 // 当前歌曲是否有有效歌词行（由 renderAMLLLines 漏斗写入）
let emptyLyricsPanelRequestedFor = null;    // 在哪首「无歌词」歌曲上手动点开过面板；存歌曲 id，换歌自动失效
let lyricsPanelVisible = !isMobile();       // 面板「逻辑上」是否可见，由 syncLyricsPanel 唯一写入
let _lyricsPanelHideTimer = 0;
const LYRICS_PANEL_HIDE_DELAY = 220;        // 与 css/player.css 的 .rightcontent 淡出时长对齐
const PLAYLISTS_KEY = 'harmoniaPlaylists';
let playlists = loadPlaylists();
let activePlaylistId = null;            // 当前打开的歌单 ID
let sidebarItemMenuTarget = null;       // "加入歌单"菜单指向的歌曲
let activeSession = null;  // { name, source, tracks } | null
const TIME_DISPLAY_MODE_KEY = 'timeDisplayMode';
let timeDisplayMode = localStorage.getItem(TIME_DISPLAY_MODE_KEY) || 'remaining';
/* 液态玻璃样式：classic = 原有 --liquid-* 变量驱动的旧玻璃（默认，升级后视觉不变）；
   refraction = 新液态玻璃（SVG 边缘折射 + 新材质，参数固化 160/15/60）。 */
const LIQUID_GLASS_STYLE_KEY = 'liquidGlassStyle';
let liquidGlassStyle = localStorage.getItem(LIQUID_GLASS_STYLE_KEY) === 'refraction' ? 'refraction' : 'classic';
/* 会话返回条渲染到 #playlistSessionSlot（位于 .sidebar-content 之外的常驻槽位）。
   放在容器外是本次改造的核心：槽位不参与滚动，因此「返回原列表」在任何滚动位置都可见。
   每次调用都先清空——槽位常驻 DOM，不清空会让「返回原列表」残留在我的收藏/播放历史上方。 */
function renderSessionBar() {
const slot = document.getElementById('playlistSessionSlot');
if (!slot) return;
if (!activeSession || currentTab !== 'playlist') {
slot.innerHTML = '';
return;
}
slot.innerHTML = `
<div class="playlist-session-header">
<div class="psh-row">
<span class="psh-title"><i class="fas fa-layer-group"></i> ${escapeHtml(activeSession.name)}</span>
<span class="psh-count">${activeSession.tracks.length} 首</span>
</div>
<button class="psh-close" title="返回原播放列表"><i class="fas fa-reply"></i> 返回原列表</button>
</div>`;
const closeBtn = slot.querySelector('.psh-close');
if (closeBtn) {
closeBtn.addEventListener('click', (e) => {
e.stopPropagation();
closeSessionPlaylist();
});
}
}
function playPlaylistAsSession(sessionName, sessionTracks, source, startIndex) {
if (!sessionTracks || sessionTracks.length === 0) return;
const normSource = (source === 'kugou') ? 'kugou' : 'netease';
const normalized = sessionTracks.map(t => normalizeTrack(t, normSource)).filter(Boolean);
activeSession = { name: sessionName, source: normSource, tracks: normalized };
currentActivePlaylist = normalized;
currentPlaylistIdx = (startIndex >= 0 && startIndex < normalized.length) ? startIndex : 0;
/* 会话队列即播放队列：立即刷新 playlistOrder/预载校验，否则自动下一首仍走旧顺序 */
updatePlaylistOrder();
const first = normalized[currentPlaylistIdx];
if (first) playSong(first, false).catch(e => console.error('[playPlaylistAsSession]', e));
/* 起会话后自动切到「播放列表」页签：返回原列表的会话条在那里。
   旧实现只在已经处于该页签时才重绘，于是从「我的歌单详情」点播放全部后
   仍停在详情页，用户看不到任何返回入口。
   注意此处只调 activateSidebarTab，不再额外调 renderPlaylist ——
   它内部已经重绘，再调一次会连续渲染两次并重建已绑定事件的列表节点。 */
activateSidebarTab('playlist');
showDynamicIslandToast(`正在播放：${sessionName}`, 1800);
}
function closeSessionPlaylist() {
activeSession = null;
currentActivePlaylist = playlist;
updatePlaylistOrder();
if (currentTab === 'playlist') renderPlaylist();
showDynamicIslandToast('已返回原播放列表', 1500);
}
function loadPlaylists() {
try {
const raw = localStorage.getItem(PLAYLISTS_KEY);
if (!raw) return seedDefaultPlaylist();
const parsed = JSON.parse(raw);
return (parsed && typeof parsed === 'object') ? parsed : seedDefaultPlaylist();
} catch (e) {
return seedDefaultPlaylist();
}
}
function seedDefaultPlaylist() {
const initial = {
favorite: {
id: 'favorite',
name: '我喜欢的音乐',
source: 'local',
cover: [],
description: '默认歌单 · 从我的收藏同步创建',
tracks: [],
createdAt: Date.now ? Date.now() : 0,
updatedAt: Date.now ? Date.now() : 0
}
};
try { localStorage.setItem(PLAYLISTS_KEY, JSON.stringify(initial)); } catch (e) { console.warn('[storage] setItem failed:', e?.message); }
return initial;
}
function savePlaylists() {
try { localStorage.setItem(PLAYLISTS_KEY, JSON.stringify(playlists)); } catch (e) { console.warn('[storage] setItem failed:', e?.message); }
}
function genPlaylistId() {
return 'pl_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
}
function normalizePlaylist(pl) {
return {
id: pl.id,
name: pl.name || '未命名歌单',
source: pl.source === 'kugou' ? 'kugou' : 'local',
kugouInfo: pl.kugouInfo || null,
cover: Array.isArray(pl.cover) ? pl.cover.slice(0, 4) : [],
description: pl.description || '',
tracks: Array.isArray(pl.tracks) ? pl.tracks.map(t => normalizeTrack(t, 'netease')).filter(Boolean) : [],
createdAt: pl.createdAt || (Date.now ? Date.now() : 0),
updatedAt: pl.updatedAt || (Date.now ? Date.now() : 0)
};
}
function createPlaylist(name, description) {
const id = genPlaylistId();
const ts = Date.now ? Date.now() : 0;
const pl = { id, name: (name || '').trim() || '未命名歌单', source: 'local', cover: [], description: (description || '').trim(), tracks: [], createdAt: ts, updatedAt: ts };
playlists[id] = pl;
savePlaylists();
return pl;
}
function deletePlaylist(id) {
if (!playlists[id]) return;
delete playlists[id];
savePlaylists();
if (activePlaylistId === id) activePlaylistId = null;
}
function addTrackToPlaylist(playlistId, track) {
const pl = playlists[playlistId];
if (!pl) return false;
const normalized = normalizeTrack(track, track && track.source || 'netease');
if (!normalized) return false;
const src = getSongSource(normalized);
const dup = pl.tracks.some(t => t.id === normalized.id && getSongSource(t) === src);
if (dup) return false;
pl.tracks.push(normalized);
updatePlaylistCover(pl);
pl.updatedAt = Date.now ? Date.now() : 0;
savePlaylists();
return true;
}
function removeTrackFromPlaylist(playlistId, index) {
const pl = playlists[playlistId];
if (!pl || index < 0 || index >= pl.tracks.length) return;
pl.tracks.splice(index, 1);
updatePlaylistCover(pl);
pl.updatedAt = Date.now ? Date.now() : 0;
savePlaylists();
}

// ========== 酷狗歌单远程操作 ==========

/**
 * 添加歌曲到酷狗歌单（服务端）
 * @param {number|string} listid - 酷狗歌单 listid
 * @param {string} data - 歌曲数据，格式: "歌曲名称|歌曲hash|专辑id|(mixsongid)"，多个用逗号分隔
 * @returns {Promise<object>} 接口返回的 JSON
 */
async function addTracksToKugouPlaylist(listid, data) {
if (!kugouToken) throw new Error('请先在设置-账户中登录酷狗账号');
if (!listid || !data) throw new Error('缺少 listid 或歌曲数据');
const url = buildKugouApiUrl('/playlist/tracks/add', { listid, data });
const res = await wrappedFetchWithRetry(url, { credentials: 'include' });
if (!res.ok) throw new Error('添加歌曲请求失败');
const json = await res.json();
if (json.status !== 1 && json.error_code !== 0) {
throw new Error(json.error_msg || json.msg || '添加歌曲失败');
}
return json;
}

/**
 * 从酷狗歌单删除歌曲（服务端）
 * @param {number|string} listid - 酷狗歌单 listid
 * @param {string} fileids - 歌曲 fileid，多个用逗号分隔
 * @returns {Promise<object>} 接口返回的 JSON
 */
async function removeTracksFromKugouPlaylist(listid, fileids) {
if (!kugouToken) throw new Error('请先在设置-账户中登录酷狗账号');
if (!listid || !fileids) throw new Error('缺少 listid 或 fileids');
const url = buildKugouApiUrl('/playlist/tracks/del', { listid, fileids });
const res = await wrappedFetchWithRetry(url, { credentials: 'include' });
if (!res.ok) throw new Error('删除歌曲请求失败');
const json = await res.json();
if (json.status !== 1 && json.error_code !== 0) {
throw new Error(json.error_msg || json.msg || '删除歌曲失败');
}
return json;
}

function updatePlaylistCover(pl) {
const cover = pl.tracks.length > 0 ? [pl.tracks[0].cover || pl.tracks[0].pic_id].filter(Boolean) : [];
pl.cover = cover;
}
let activeRequests = 0;                 // 当前正在进行的请求数
let hasAnyRequestFailed = false;        // 当前请求组中是否有失败
let requestStatusTimeout = null;        // 用于3秒后恢复文字的定时器
let hasShownFirstRequestFailure = false;// 首次请求失败提示是否已弹出
let dynamicIslandToastTimer = null;
let dynamicIslandToastMeasurer = null;
let albumMouseMoveHandler = null;
let albumMouseLeaveHandler = null;
let lyricsAnimationMode = 'visual';
let playerControlsLayout = 'classic';
/* token 双存储：sessionStorage 优先，localStorage 兜底——避免刷新/WebView 场景下 sessionStorage 丢失导致强制重新登录 */
let kugouToken = sessionStorage.getItem('kugouToken') || localStorage.getItem('kugouToken') || '';
let kugouUserId = sessionStorage.getItem('kugouUserId') || localStorage.getItem('kugouUserId') || '';
let kugouDfid = sessionStorage.getItem('kugouDfid') || localStorage.getItem('kugouDfid') || '';
/* ── 酷狗登录态分级（双源同步：HarmoniaApp/网页源码/js/main.js）──
   滑动续期时间戳：鉴权请求成功即刷新（10 分钟节流），代替旧的「30 天硬 TTL 直接判死并清凭证」。
   kugouAuthBootRetryTimer：启动静默校验失败后的 30s 重试句柄。 */
let kugouAuthLastValidAt = Number(localStorage.getItem('kugouTokenLastValidAt') || 0);
let kugouAuthBootRetryTimer = null;
let collapsedTextAnimationQueue = Promise.resolve();
let currentCollapsedTextAnimationTimer = null;
let sidebarIndexCache = { playlist: new Map(), favorites: new Map(), history: new Map() };
let searchResultsClickBound = false;
let paginationClickBound = false;
let playlistItemsClickBound = false;
let albumTiltRAF = 0;
let pendingAlbumTilt = null;
let lastDesktopLyricsSentAt = 0;
let lastRenderedProgressPercent = -1;
let lastRenderedCurrentSecond = -1;
let lastRenderedDurationSecond = -1;
let lyricsPanelApplying = false;   /* 仅在「应用歌词」阶段为真，用于切歌锁 */
let lyricsPanelState = null;       /* 向导状态，见 renderLyricsPanel */
let lyricsPanelAbort = null;       /* 关窗即 abort 在途请求 */
let kugouVipOperationInProgress = false;
let kugouVipLastDetail = null;
let amllCoreModule = null;
let amllLyricModule = null;
/* 动态背景专用模块（BackgroundRender/MeshGradientRenderer + @pixi/*）。
   与 amllCoreModule 分离：歌词 core 自 2026-10-31 起是歌词-only，不含背景渲染器。
   仅当动态背景开关打开时才由 HarmoniaDynamicBgHost.ensureEngine() 按需加载。 */
let amllBgModule = null;
let amllBgReadyPromise = null;
let amllPlayer = null;
let amllPlayerReadyPromise = null;
let lastAmlLError = null;
let amllFrameRAF = 0;
let amllLastFrameTime = -1;
let amllActive = false;
/* 歌词翻译/罗马音状态已迁移到上方「歌词翻译 / 罗马音」块（lyricTrEnabled 等），
   原来的 trState 四态循环已在 2026-11-28 的下拉小窗改造中删除。 */
let originalLyricLines = [];
let lyricsRendererMode = 'amll';
let currentLyricRenderLines = [];
let currentLyricRenderOptions = { emptyText: '暂无歌词', hasRendered: false };
const LRC = 'lrc', YRC = 'yrc', QRC = 'qrc', KRC = 'krc', TTML = 'ttml';
let currentLyricFormat = LRC;
/* 当前歌词来源标识（options.source 原值）。与 currentLyricFormat 的分工：
   currentLyricFormat 是「推给桌面歌词的格式枚举」，currentLyricSourceKey 是
   「给用户看的来源原文」——界面显示一律走 HarmoniaLyricsMatch.describeLyricSource
   查表，绝不在调用点各自硬编码格式名（旧实现把「AMLL TTML → 网易云 QRC」
   写死在弹窗文案里，而真实链路是 TTML → KRC → 网易云官方，文案本身就是错的）。 */
let currentLyricSourceKey = '';
const neteaseIdResolveCache = new Map();
const LINE_HEIGHT = 20;
let LYRICS_OFFSET = window.innerHeight / 3.5;
let harmoniaStats = safeJsonParse(localStorage.getItem('harmoniaStats'), { totalSeconds: 0, playCount: {}, songInfo: {}, dailySeconds: {} });
let _statsLastAccum = 0, _statsSaveTimer = null;
function saveStats(){
  /* M11: 防止播放统计无限增长导致 localStorage 超限 */
  const pc = harmoniaStats.playCount;
  if (pc && Object.keys(pc).length > 500) {
    const entries = Object.entries(pc).sort((a, b) => a[1] - b[1]);
    const toRemove = entries.slice(0, Math.floor(entries.length / 2));
    for (const [id] of toRemove) {
      delete pc[id];
      delete harmoniaStats.songInfo?.[id];
    }
  }
  try { localStorage.setItem('harmoniaStats',JSON.stringify(harmoniaStats)); } catch (e) { console.warn('[storage] setItem failed:', e?.message); }
}
function saveStatsThrottled(){if(_statsSaveTimer)return;_statsSaveTimer=setTimeout(()=>{_statsSaveTimer=null;saveStats();},10000);}
let lastLyric = -1;
let lastTitleLyricIndex = -1;
let lastTitleLyricText = '';
/* 行尾（秒）：amLyricsData 经 normalizeAMLLLines 归一（行 endTime 毫秒、time 秒）；无行尾兜底 +5s */
function titleLyricLineEndSec(line) {
const end = Number(line && line.endTime);
if (Number.isFinite(end) && end > 0) return end / 1000;
return (Number(line && line.time) || 0) + 5;
}
/* 标题歌词合成：正文进行中遇活跃背景行 → 「正文 | 背景」；仅背景 → 背景；其余 → 正文 */
function composeTitleLyricText(ct, idx) {
if (idx < 0 || idx >= amLyricsData.length) return '';
const cur = amLyricsData[idx];
const curText = (lineTextFromAMLL(cur) || cur.text || '').trim();
/* 正文上下文：当前行是背景行时，取数组中最近的前一个非背景行 */
let fgIdx = idx;
if (cur.isBG) {
fgIdx = -1;
for (let j = idx - 1, guard = 0; j >= 0 && guard < 6; j--, guard++) {
if (!amLyricsData[j].isBG) { fgIdx = j; break; }
}
if (fgIdx < 0) return curText; /* 背景行前无正文行（歌曲以背景开场）：单独展示 */
}
const fg = amLyricsData[fgIdx];
const fgText = (lineTextFromAMLL(fg) || fg.text || '').trim();
if (!fgText) return curText;
/* 背景拼接：已起唱且（仍在演唱 或 是当前行）的背景行按起唱顺序全部拼上。
   - 仍在演唱即可跨句拼接（上一句正文的长回声与当前正文/背景同屏，如 3402223603.ttml
     196s 处 Whoa-oh-oh-oh 与 Silence 重叠 → 「正文 | Whoa-oh-oh-oh | Silence」）；
   - 背景行到自身时间轴结尾不立即消失（用户决策 2026-09-05）：只要仍是当前行
     （下一行未接管），继续依附正文展示；回溯窗口 30s/12 行防长尾扫描。 */
const bgParts = [];
for (let j = idx, guard = 0; j >= 0 && guard < 12; j--, guard++) {
const ln = amLyricsData[j];
if (ct - (ln.time || 0) > 30) break;
if (!ln.isBG) continue;
if ((ln.time || 0) > ct) continue;
const singing = ct < titleLyricLineEndSec(ln);
if (!singing && j !== idx) continue;
const bgText = (lineTextFromAMLL(ln) || ln.text || '').trim();
if (bgText) bgParts.push(bgText);
}
bgParts.reverse();
if (bgParts.length > 4) bgParts.splice(0, bgParts.length - 4);
return [fgText].concat(bgParts).join(' | ');
}
let lastWordLyricTime = -1;
let lastWordLyricLineIndex = -1;
let lyricsHeightsPrefix = [0];
let lyricsLayoutRAF = 0;
let pendingLyricsLayout = null;
function rebuildLyricsMetrics(data = amLyricsData) {
if (!Array.isArray(data) || data.length === 0) {
lyricsHeightsPrefix = [0];
return;
}
const prefix = new Array(data.length + 1);
prefix[0] = 0;
for (let i = 0; i < data.length; i++) {
const el = data[i]?.ele;
const h = el ? el.offsetHeight : 0;
prefix[i + 1] = prefix[i] + h + LINE_HEIGHT;
}
lyricsHeightsPrefix = prefix;
}
let desktopLyricsWs = null;
let isDesktopLyricsConnected = false;
let desktopLyricsRetryCount = 0;
const MAX_RETRY_COUNT = 3;
let currentSettings = {
source: 'netease',
quality: '999',
kugouQuality: '320',
};
let translationSettings = {
enabled: false,
scope: 'no-translation', // 'no-translation'（仅翻译无译版）| 'all-foreign'（除明显中文外全翻）| 'all'（无条件全翻）
apiToken: '',
thinkingMode: 'low', // 'high' 或 'low'
endpoint: 2, // index into TRANS_ENDPOINTS
baseUrl: '',
model: '',
autoRetry: true,
translationPrompt: ''
};
let lyricsSettings = {
wordLyricsEnabled: false,
wordLyricsJumpEnabled: false,
neteaseProxy: ''
};
audioPlayer.volume = parseFloat(localStorage.getItem('musicPlayerVolume') || '0.7');
volumeSlider.value = audioPlayer.volume;
/* 同步可视化音量条初始宽度 */
const _initVolFill = document.getElementById('volumeFill');
if (_initVolFill) setBarScale(_initVolFill, audioPlayer.volume * 100);
if (lyricsPanelState) renderLyricsPanel();
const EQ_STORAGE_KEY = 'musicPlayerEqSettings';
const EQ_BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const EQ_PRESETS = {
flat: { label: '平坦 / 默认', preamp: 0, bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
warm: { label: '温暖耐听', preamp: -1, bands: [1.5, 1.2, 0.8, 0.3, -0.2, 0.4, 0.9, 1.2, 1.0, 0.5] },
bass: { label: '低音增强', preamp: -2, bands: [4.5, 4, 3, 1.5, 0, -1, -1, 0, 0.8, 1.2] },
deepbass: { label: '深沉低频', preamp: -3, bands: [6, 5, 3.5, 2, 0, -1.5, -2, -1, 0.5, 1] },
vocal: { label: '人声增强', preamp: -2, bands: [-2, -1.5, -0.5, 1, 2.5, 4, 3.5, 2, -0.5, -1] },
podcast: { label: '播客 / 语音', preamp: -3, bands: [-4, -3, -1, 1, 2.5, 3.5, 3.5, 2, -1, -2] },
bright: { label: '明亮清晰', preamp: -1, bands: [-1, -1, 0, 0.5, 1, 2, 3, 4, 4.5, 4] },
electronic: { label: '电子动感', preamp: -2, bands: [4, 3, 1, 0, -1, 0, 1.5, 3, 4, 3] },
rock: { label: '摇滚能量', preamp: -2, bands: [3, 2, 1, -0.5, -1, 1.5, 2.5, 3, 2, 1] },
classical: { label: '古典厅堂', preamp: -1, bands: [1.5, 1, 0.5, 0, -0.5, 0.5, 1.5, 2.5, 3, 2.5] },
jazz: { label: '爵士平衡', preamp: -1.5, bands: [2, 1.5, 1, 0.5, 0, 0.5, 1.5, 2, 1.5, 1] },
acoustic: { label: '原声细节', preamp: -1, bands: [1, 0.8, 0.5, 0, 0, 0.8, 1.8, 2.2, 1.8, 1.2] },
dance: { label: '舞曲氛围', preamp: -2.5, bands: [5, 4, 2, 0, -1, 0.5, 2, 3.5, 4, 3] },
};
let eqSettings = {
enabled: false,
preset: 'flat',
preamp: 0,
bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
};
let eqAudioContext = null;
let eqSourceNode = null;
let eqPreampNode = null;
let eqOutputNode = null;
let eqFilterNodes = [];
let eqGraphInitialized = false;
let compressorNode = null;
let eqSupportNoticeShown = false;
const eqCorsProbeCache = new Map();
const EQ_CORS_PROBE_CACHE_MAX = 50;
function isCrossOriginUrl(url) {
try {
const parsed = new URL(url, window.location.href);
return parsed.origin !== window.location.origin;
} catch (error) {
return false;
}
}
async function probeEqUrlSupport(url) {
if (!url) {
return { ok: false, reason: '当前还没有可检测的音频地址' };
}
if (!isCrossOriginUrl(url)) {
return { ok: true, reason: '' };
}
if (eqCorsProbeCache.has(url)) {
return eqCorsProbeCache.get(url);
}
let result;
try {
const response = await fetch(url, {
method: 'HEAD',
mode: 'cors',
cache: 'no-store',
credentials: 'omit'
});
result = { ok: true, reason: '', status: response.status };
} catch (headError) {
try {
const response = await fetch(url, {
method: 'GET',
mode: 'cors',
cache: 'no-store',
credentials: 'omit',
headers: { Range: 'bytes=0-0' }
});
result = { ok: true, reason: '', status: response.status };
} catch (getError) {
result = {
ok: false,
reason: '当前音源未开放浏览器可用的跨域音频处理权限，启用均衡器后会被浏览器静音。'
};
	}
	}
	if (eqCorsProbeCache.size >= EQ_CORS_PROBE_CACHE_MAX) {
		const oldestKey = eqCorsProbeCache.keys().next().value;
		if (oldestKey) eqCorsProbeCache.delete(oldestKey);
	}
	eqCorsProbeCache.set(url, result);
return result;
}
async function canEnableEqForCurrentSource() {
const sourceUrl = audioPlayer.currentSrc || audioPlayer.src || '';
if (!sourceUrl) {
return { ok: true, pending: true, reason: '' };
}
return probeEqUrlSupport(sourceUrl);
}
function clamp(value, min, max) {
return Math.min(max, Math.max(min, value));
}
function dbToGain(db) {
return Math.pow(10, db / 20);
}
function formatDbLabel(value) {
const numeric = Number(value) || 0;
const fixed = Math.abs(numeric % 1) < 1e-6 ? numeric.toFixed(0) : numeric.toFixed(1);
return `${numeric > 0 ? '+' : ''}${fixed} dB`;
}
function normalizeEqSettings(raw = {}) {
const preset = typeof raw.preset === 'string' ? raw.preset : 'flat';
const bands = Array.isArray(raw.bands) ? raw.bands.slice(0, EQ_BANDS.length) : [];
while (bands.length < EQ_BANDS.length) bands.push(0);
return {
enabled: !!raw.enabled,
preset,
preamp: clamp(Number.isFinite(Number(raw.preamp)) ? Number(raw.preamp) : 0, -12, 12),
bands: bands.map(v => clamp(Number.isFinite(Number(v)) ? Number(v) : 0, -12, 12))
};
}
async function ensureEqAudioGraph() {
const AudioContextClass = window.AudioContext || window.webkitAudioContext;
const source = normalizeMusicSource(currentSongData?.source || currentSettings.source);
stApplySourceMediaAttrs(audioPlayer, source);
if (!AudioContextClass) {
throw new Error('当前浏览器不支持 Web Audio API');
}
if (!eqAudioContext) {
eqAudioContext = ensureSharedAudioCtx();
}
if (!eqGraphInitialized) {
eqSourceNode = acquireElementSource(audioPlayer, eqAudioContext);
if (!eqSourceNode) throw new Error('媒体元素音频源获取失败');
eqPreampNode = eqAudioContext.createGain();
eqOutputNode = eqAudioContext.createGain();
eqFilterNodes = EQ_BANDS.map((frequency, index) => {
const filter = eqAudioContext.createBiquadFilter();
filter.frequency.value = frequency;
filter.gain.value = 0;
if (index === 0) {
filter.type = 'lowshelf';
filter.Q.value = 0.8;
} else if (index === EQ_BANDS.length - 1) {
filter.type = 'highshelf';
filter.Q.value = 0.8;
} else {
filter.type = 'peaking';
filter.Q.value = 1.0;
}
return filter;
});
let chain = eqSourceNode;
chain.connect(eqPreampNode);
chain = eqPreampNode;
eqFilterNodes.forEach(filter => {
chain.connect(filter);
chain = filter;
});
compressorNode = eqAudioContext.createDynamicsCompressor();
chain.connect(compressorNode);
compressorNode.connect(eqOutputNode);
if (stMixAGain && stMixCtx === eqAudioContext) {
/* 智能过渡混音台已接管 A 输出：EQ 链插入元素源与 stMixAGain 之间 */
try { eqSourceNode.disconnect(stMixAGain); } catch (_) {}
eqOutputNode.connect(stMixAGain);
} else {
eqOutputNode.connect(eqAudioContext.destination);
}
eqGraphInitialized = true;
}
if (eqAudioContext.state === 'suspended') {
await eqAudioContext.resume();
}
}
const EQ_BAND_FREQ_LABELS = ['31 Hz', '62 Hz', '125 Hz', '250 Hz', '500 Hz', '1 kHz', '2 kHz', '4 kHz', '8 kHz', '16 kHz'];
function generateEqSliders() {
const container = document.getElementById('eqSliders');
if (!container) return;
container.innerHTML = '';
EQ_BAND_FREQ_LABELS.forEach((label, index) => {
const row = document.createElement('div');
row.className = 'eq-band-row';
row.style.cssText = 'display: flex; align-items: center; gap: 10px;';
row.innerHTML = `
<span style="width: 45px; font-size: 12px; color: var(--text-muted-dark);">${label}</span>
<input type="range" class="eq-band-slider" data-band-index="${index}" min="-12" max="12" step="0.5" value="0" style="flex: 1;">
<span class="eq-band-value" data-band-value="${index}" style="width: 45px; text-align: right; font-size: 12px; color: var(--text-muted-dark);">0 dB</span>
`;
container.appendChild(row);
});
refreshEqSliderRefs();
}
function saveEqSettings() {
localStorage.setItem(EQ_STORAGE_KEY, JSON.stringify(eqSettings));
}
function updateEqStatusUi() {
if (!eqStatusChip || !eqStatusText) return;
eqStatusChip.classList.toggle('active', !!eqSettings.enabled);
eqStatusText.textContent = eqSettings.enabled
? `已启用：${(EQ_PRESETS[eqSettings.preset]?.label) || '自定义'}`
: '当前未启用';
}
function updateEqUi() {
if (eqEnabledToggle) eqEnabledToggle.checked = !!eqSettings.enabled;
if (eqPresetSelect) eqPresetSelect.value = eqSettings.preset;
if (eqPreampSlider) eqPreampSlider.value = String(eqSettings.preamp);
if (eqPreampValue) eqPreampValue.textContent = formatDbLabel(eqSettings.preamp);
eqBandSliders.forEach((slider, index) => {
slider.value = String(eqSettings.bands[index] ?? 0);
});
eqBandValueEls.forEach((el, index) => {
el.textContent = formatDbLabel(eqSettings.bands[index] ?? 0);
});
updateEqStatusUi();
}
function applyEqToGraph() {
if (!eqGraphInitialized || !eqPreampNode) return;
const currentTime = eqAudioContext?.currentTime || 0;
eqPreampNode.gain.setTargetAtTime(dbToGain(eqSettings.enabled ? eqSettings.preamp : 0), currentTime, 0.015);
eqFilterNodes.forEach((filter, index) => {
filter.gain.setTargetAtTime(eqSettings.enabled ? (eqSettings.bands[index] ?? 0) : 0, currentTime, 0.015);
});
}
function persistAndRefreshEqUi() {
eqSettings = normalizeEqSettings(eqSettings);
saveEqSettings();
updateEqUi();
applyEqToGraph();
}
async function setEqEnabled(enabled, announce = true) {
eqSettings.enabled = !!enabled;
if (eqSettings.enabled) {
const support = await canEnableEqForCurrentSource();
if (!support.ok) {
eqSettings.enabled = false;
persistAndRefreshEqUi();
showError(`当前音源不支持浏览器均衡器：${support.reason}`, 4200);
return;
}
if (!support.pending) {
try {
await ensureEqAudioGraph();
} catch (error) {
console.error('初始化均衡器失败:', error);
eqSettings.enabled = false;
updateEqUi();
showError(`均衡器不可用：${error.message}`, 3200);
return;
}
}
}
persistAndRefreshEqUi();
if (announce) {
showDynamicIslandToast(eqSettings.enabled ? '均衡器已启用' : '均衡器已关闭', 2000);
}
}
function applyEqPreset(presetKey, announce = true) {
if (presetKey === 'custom') {
eqSettings.preset = 'custom';
persistAndRefreshEqUi();
return;
}
const preset = EQ_PRESETS[presetKey] || EQ_PRESETS.flat;
eqSettings.preset = presetKey in EQ_PRESETS ? presetKey : 'flat';
eqSettings.preamp = preset.preamp;
eqSettings.bands = [...preset.bands];
persistAndRefreshEqUi();
if (announce) {
showDynamicIslandToast(`均衡器预设：${preset.label}`, 2200);
}
}
function markEqAsCustom() {
eqSettings.preset = 'custom';
persistAndRefreshEqUi();
}
function loadEqSettings() {
const saved = localStorage.getItem(EQ_STORAGE_KEY);
if (saved) {
try {
eqSettings = normalizeEqSettings(JSON.parse(saved));
} catch (error) {
console.warn('均衡器配置读取失败，已回退默认值', error);
eqSettings = normalizeEqSettings();
}
} else {
eqSettings = normalizeEqSettings();
}
updateEqUi();
}
function clearError() {
if (errorMessage) {
errorMessage.classList.remove('active');
errorMessage.textContent = '';
}
}
function showError(msg, duration = 3000) {
showDynamicIslandToast(msg, duration);
if (isDynamicIslandExpanded) {
toggleDynamicIsland();
}
}
function isMobile() {
return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
}
function updatePageTitle() {
/* 歌名走 getNowPlayingTitleText()：跑马灯轨道含两段文本，直读 textContent 会得到重复串 */
const _title = getNowPlayingTitleText();
if (isPlaying && _title && _title !== '歌曲标题') {
document.title = `正在为您播放：《${_title}》`;
} else {
document.title = originalTitle;
}
}
function formatTime(sec){ return HarmoniaLib.formatTime(sec); }
function debounce(func, delay) {
let timeout;
return function(...args) {
const context = this;
clearTimeout(timeout);
timeout = setTimeout(() => func.apply(context, args), delay);
};
}
function isPerformanceLyricsMode() {
return lyricsAnimationMode === 'performance';
}
function isPreviewLyricsMode() {
return lyricsAnimationMode === 'preview';
}
function normalizeLyricsRendererMode(mode) {
return mode === 'legacy' ? 'legacy' : 'amll';
}
function isAMLLRendererMode() {
return lyricsRendererMode !== 'legacy';
}
async function applyLyricsRendererMode(mode = 'amll', options = {}) {
const { persist = true, toast = false, rerender = false } = options;
const nextMode = normalizeLyricsRendererMode(mode);
const changed = lyricsRendererMode !== nextMode;
lyricsRendererMode = nextMode;
document.body.classList.toggle('lyrics-renderer-amll', lyricsRendererMode === 'amll');
document.body.classList.toggle('lyrics-renderer-legacy', lyricsRendererMode === 'legacy');
lyricsRendererModeRadios.forEach(radio => {
radio.checked = radio.value === lyricsRendererMode;
});
if (persist) {
localStorage.setItem(LYRICS_RENDERER_MODE_KEY, lyricsRendererMode);
}
if (rerender && changed) {
try {
if (currentLyricRenderOptions?.hasRendered) {
await renderAMLLLines(currentLyricRenderLines, {
...currentLyricRenderOptions,
skipCache: true
});
} else if (currentSongData) {
await requestLyricsOnlyForSong(currentSongData);
}
resizeAMLLPlayer();
} catch (error) {
console.warn('[歌词显示模式] 重新渲染失败:', error);
}
}
if (toast && changed) {
showDynamicIslandToast(
lyricsRendererMode === 'amll' ? '已切换为 AMLL 歌词展示' : '已切换为原先默认歌词展示',
2200
);
}
}
function getLyricsItemTransition() {
if (isPerformanceLyricsMode()) {
return 'transform 0.18s ease-out, opacity 0.18s linear, color 0.18s linear';
}
if (isPreviewLyricsMode()) {
return 'transform 0.8s cubic-bezier(0.15, 0, 0.15, 1), opacity 0.42s ease, color 0.42s ease, filter 0.42s ease';
}
return isMobile()
? 'transform 0.28s cubic-bezier(.2,.7,0,1), color 0.18s linear'
: 'transform 0.7s cubic-bezier(.19,.11,0,1), color 0.5s ease-in-out, filter 0.5s ease-in-out';
}
function applyLyricsItemTransitions() {
const items = amLyrics ? amLyrics.querySelectorAll('.item') : [];
items.forEach(item => {
item.style.transition = getLyricsItemTransition();
});
}
function refreshCurrentLyricsAnimation() {
if (!amLyricsData.length) return;
const currentTime = audioPlayer.currentTime || 0;
const previousLyric = lastLyric;
lastLyric = -1;
lastTitleLyricIndex = -1;
updateAMLyricsHighlight(currentTime);
if (lastLyric === -1) {
const fallbackIndex = previousLyric >= 0 ? previousLyric : 0;
lastLyric = previousLyric;
UpdateLyricsLayout(fallbackIndex, [fallbackIndex], amLyricsData, 0);
}
}
function applyLyricsAnimationMode(mode = 'visual', persist = true) {
lyricsAnimationMode = mode === 'performance' ? 'performance' : (mode === 'preview' ? 'preview' : 'visual');
document.body.classList.toggle('lyrics-performance-mode', lyricsAnimationMode === 'performance');
document.body.classList.toggle('lyrics-preview-mode', lyricsAnimationMode === 'preview');
document.body.classList.toggle('lyrics-visual-mode', lyricsAnimationMode === 'visual');
document.querySelectorAll('input[name="lyricsAnimationMode"]').forEach(radio => {
radio.checked = radio.value === lyricsAnimationMode;
});
if (persist) {
localStorage.setItem(LYRICS_ANIMATION_MODE_KEY, lyricsAnimationMode);
}
/* 三种模式共用同一套布局与数据流：视觉=弹簧+景深；性能=无 blur；
   预览=更慢的弹簧。差异由 .item 的 transition（applyLyricsItemTransitions）
   与 UpdateLyricsLayout 的距离景深表达。 */
applyLyricsItemTransitions();
/* AMLL 是默认渲染器：档位必须同时下发到它，否则"性能"档对正在跑的引擎是空转 */
applyAMLLQualityOptions();
/* 用户主动切档位 = 明确改变了画质意图 → 重置自适应降级状态，允许重新评估。
   否则一次误判造成的降级会让「切回视觉」也回不去。 */
resetAMLLAdaptiveQuality();
requestAnimationFrame(() => {
if (amLyricsData.length) {
rebuildLyricsMetrics(amLyricsData);
}
refreshCurrentLyricsAnimation();
});
}
/* 液态玻璃样式切换：classic ↔ refraction
   - 通过 <html data-glass-style> 让 css/liquid-glass-v2.css 生效（材质层）；
   - 折射层由 js/liquid-glass-v2.js 的引擎按需注册/拆除；
   - 引擎缺失（脚本未加载）时仅切换材质，不报错。 */
function applyLiquidGlassStyle(style = 'classic', persist = true) {
liquidGlassStyle = style === 'refraction' ? 'refraction' : 'classic';
const engine = window.HarmoniaLiquidGlassV2;
if (liquidGlassStyle === 'refraction') {
document.documentElement.setAttribute('data-glass-style', 'refraction');
if (engine) engine.enable();
} else {
document.documentElement.removeAttribute('data-glass-style');
if (engine) engine.disable();
}
document.querySelectorAll('input[name="liquidGlassStyle"]').forEach(radio => {
radio.checked = radio.value === liquidGlassStyle;
});
if (persist) {
localStorage.setItem(LIQUID_GLASS_STYLE_KEY, liquidGlassStyle);
}
/* 设置面板本身是玻璃元素且切换时正显示：等一帧让其尺寸稳定后补建位移图 */
if (liquidGlassStyle === 'refraction' && engine) {
requestAnimationFrame(() => engine.flush());
}
}
function getCollapsedIslandBaseWidth() {
return window.innerWidth <= 768 ? 160 : 180;
}
function ensureDynamicIslandToastMeasurer() {
if (dynamicIslandToastMeasurer) return dynamicIslandToastMeasurer;
dynamicIslandToastMeasurer = document.createElement('span');
dynamicIslandToastMeasurer.className = 'collapsed-text measure';
document.body.appendChild(dynamicIslandToastMeasurer);
return dynamicIslandToastMeasurer;
}
function setDynamicIslandCollapsedWidth(width) {
if (!dynamicIsland || dynamicIsland.classList.contains('expanded')) return;
const baseWidth = getCollapsedIslandBaseWidth();
const maxWidth = Math.min(window.innerWidth - 24, 720);
const finalWidth = Math.max(baseWidth, Math.min(Math.ceil(width), maxWidth));
dynamicIsland.style.setProperty('--dynamic-island-collapsed-width', `${finalWidth}px`);
}
function measureDynamicIslandCollapsedWidth(message) {
const measurer = ensureDynamicIslandToastMeasurer();
measurer.textContent = message || '';
return measurer.offsetWidth + 56;
}
function resetDynamicIslandCollapsedWidth(force = false) {
if (!dynamicIsland) return;
if (!force && dynamicIsland.classList.contains('expanded')) return;
dynamicIsland.style.setProperty('--dynamic-island-collapsed-width', `${getCollapsedIslandBaseWidth()}px`);
}
function refreshDynamicIslandToastLayout() {
if (!collapsedTextSpan || !collapsedTextSpan.dataset.toastActive) {
resetDynamicIslandCollapsedWidth();
return;
}
setDynamicIslandCollapsedWidth(measureDynamicIslandCollapsedWidth(collapsedTextSpan.textContent));
}
function hideDynamicIslandToast() {
if (dynamicIslandToastTimer) {
clearTimeout(dynamicIslandToastTimer);
dynamicIslandToastTimer = null;
}
if (collapsedTextSpan) {
delete collapsedTextSpan.dataset.toastActive;
delete collapsedTextSpan.dataset.toastMessage;
}
if (currentPlayingId) {
setCollapsedTextAnimated('正在播放', false, true);
} else {
setCollapsedTextAnimated('Harmonia', false, true);
}
resetDynamicIslandCollapsedWidth();
}
function showDynamicIslandToast(message, duration = 3000) {
if (!collapsedTextSpan || !message) return;
if (dynamicIslandToastTimer) {
clearTimeout(dynamicIslandToastTimer);
dynamicIslandToastTimer = null;
}
const originalText = collapsedTextSpan.textContent;
const safeDuration = Math.max(Number(duration) || 0, 700);
collapsedTextSpan.dataset.toastActive = 'true';
collapsedTextSpan.dataset.toastMessage = message;
setCollapsedTextAnimated(message, false, true).then(() => {
setDynamicIslandCollapsedWidth(measureDynamicIslandCollapsedWidth(message));
});
dynamicIslandToastTimer = setTimeout(() => {
let restoreText = originalText;
if (currentPlayingId && (!restoreText || restoreText === message)) {
restoreText = '正在播放';
} else if (!currentPlayingId && (!restoreText || restoreText === message)) {
restoreText = 'Harmonia';
}
setCollapsedTextAnimated(restoreText, false, true).then(() => {
if (collapsedTextSpan.dataset.toastMessage === message) {
delete collapsedTextSpan.dataset.toastActive;
delete collapsedTextSpan.dataset.toastMessage;
}
resetDynamicIslandCollapsedWidth();
updateCollapsedTextByPlayingState();
});
dynamicIslandToastTimer = null;
}, safeDuration);
}
function updateCollapsedText(text, skipAnimation = false) {
setCollapsedTextAnimated(text, skipAnimation);
}
function updateCollapsedTextByPlayingState() {
if (collapsedTextSpan?.dataset.toastActive) return;
if (currentPlayingId) {
setCollapsedTextAnimated('正在播放');
} else {
setCollapsedTextAnimated('Harmonia');
}
}
function startRequest() {
if (activeRequests === 0) {
if (requestStatusTimeout) {
clearTimeout(requestStatusTimeout);
requestStatusTimeout = null;
}
/* 设置内搜索模式：用户正在岛内输入，后台请求不得强行收岛（本地搜索无请求，
   但页面其他后台请求仍可能触发此处）。 */
if (dynamicIsland.classList.contains('expanded') && !ssIsActive()) {
dynamicIsland.classList.remove('expanded');
isDynamicIslandExpanded = false;
if (collapsedTextSpan) {
collapsedTextSpan.classList.remove('island-expand');
collapsedTextSpan.classList.add('island-collapse');
setTimeout(() => collapsedTextSpan.classList.remove('island-collapse'), 550);
}
}
if (!collapsedTextSpan?.dataset.toastActive) {
setCollapsedTextAnimated('正在请求中');
}
}
activeRequests++;
}
function endRequest(success) {
activeRequests--;
if (!success) {
hasAnyRequestFailed = true;
if (!hasShownFirstRequestFailure) {
showFirstRequestFailureModal();
}
}
if (activeRequests === 0) {
const finalStatus = hasAnyRequestFailed ? '请求失败' : '请求成功';
if (!collapsedTextSpan?.dataset.toastActive) {
setCollapsedTextAnimated(finalStatus);
if (requestStatusTimeout) clearTimeout(requestStatusTimeout);
requestStatusTimeout = setTimeout(() => {
updateCollapsedTextByPlayingState();
requestStatusTimeout = null;
}, 3000);
}
hasAnyRequestFailed = false;
}
}
function showFirstRequestFailureModal() {
if (hasShownFirstRequestFailure) return;
const modalOverlay = document.createElement('div');
modalOverlay.className = 'first-request-failure-overlay';
const modalBox = document.createElement('div');
modalBox.className = 'first-request-failure-modal';
modalBox.innerHTML = `
<h3 style="color:var(--primary-color); margin-top:0; margin-bottom:16px;">⚠️ 我们遇到了一些问题。</h3>
<p style="margin:0 0 20px; font-size:15px;">
Harmonia发现您的网络请求失败。您可以前往
<a href="https://harmoniamusicplayer.dpdns.org/Q&A.html" style="color:var(--primary-color); text-decoration:underline;" target="_blank">Harmonia音乐播放器常见问题及处理方法</a>
寻找解决方案。
</p>
<div style="text-align:right;">
<button id="closeFailureModal" style="
background:var(--primary-color); color:white; border:none;
padding:10px 24px; border-radius:999px; font-weight:600;
cursor:pointer;
">知道了</button>
</div>
`;
modalOverlay.appendChild(modalBox);
document.body.appendChild(modalOverlay);
requestAnimationFrame(() => modalOverlay.classList.add('active'));
document.getElementById('closeFailureModal').addEventListener('click', () => {
modalOverlay.classList.remove('active');
setTimeout(() => modalOverlay.remove(), 300);
});
modalOverlay.addEventListener('click', (e) => {
if (e.target === modalOverlay) {
modalOverlay.classList.remove('active');
setTimeout(() => modalOverlay.remove(), 300);
}
});
hasShownFirstRequestFailure = true;
}
function urlOf(input) {
if (typeof input === 'string') return input;
if (input instanceof URL) return input.toString();
if (input && typeof input.url === 'string') return input.url;
return String(input || '');
}
function isNetworkError(error) {
if (!error) return false;
const msg = String(error.message || error.name || '');
return error.name === 'TypeError'
|| error.name === 'AbortError'
|| /Failed to fetch|NetworkError|network error|ECONNREFUSED|ERR_|TypeError: Failed/i.test(msg);
}
/* ── 统一请求调度器（2026-10-17 限流治理）───────────────────────────────
   为什么需要：出网路径有 ~15 个外域、40 处 wrappedFetch 调用。单次点播可同时打出
   「音频 URL + 封面 + 歌词 + 6 路网易云搜索」，上游（music-api.gdstudio.xyz 等）
   会返回 429；原实现既无并发上限、也无 429 处理（`Retry-After` 全文件 0 次出现）。
   调度器在这里提供：按 host 限并发/限速、GET 在途去重、429/503 读 Retry-After 冷却、
   优先级、AbortSignal 透传、可观测统计（控制台 `window.__netStats()`）。

   刻意**不重试**：重试策略是业务决策（wrappedFetchWithRetry 另有职责），
   调度器只负责「把请求按配额发出去」，失败原样抛回，调用方既有错误处理不变。
   lib 缺失（脚本未加载/被 CSP 拦截）时自动退化为直连 fetch，功能不受影响。 */
const netScheduler = (function () {
try {
const factory = window.HarmoniaNetScheduler;
if (!factory || typeof factory.createScheduler !== 'function') return null;
return factory.createScheduler({
fetch: (url, init) => fetch(url, init),
hosts: {
/* 第三方聚合接口：免费额度有限，保守给 2 并发 / 300ms 间隔（≈3.3 req/s）。
   音频 URL / 搜索 / 歌词 / 封面全部走这个 host，是全站最热的一条。 */
'music-api.gdstudio.xyz': { maxConcurrent: 2, minIntervalMs: 300 },
/* 自建酷狗代理：同一后端，放宽到 3 并发 / 150ms。 */
'api-kugou.harmoniamusicplayer.dpdns.org': { maxConcurrent: 3, minIntervalMs: 150 },
/* 自建 CORS 代理：转发网易云歌词 + Range 分析，与酷狗共后端，同样收紧。 */
'cors.harmoniamusicplayer.dpdns.org': { maxConcurrent: 2, minIntervalMs: 150 },
/* GitHub API：未认证仅 60 次/小时（配额耗尽返回 403 而非 429），
   且本功能有 30 分钟缓存兜底，故给最保守额度。 */
'api.github.com': { maxConcurrent: 2, minIntervalMs: 300 },
/* 网易云自有 API 代理（MV 搜索）。 */
'api.harmoniamusicplayer.dpdns.org': { maxConcurrent: 2, minIntervalMs: 150 },
/* AMLL TTML 社区库：静态文件，可略宽。 */
'amlldb.bikonoo.com': { maxConcurrent: 2, minIntervalMs: 100 },
'raw.githubusercontent.com': { maxConcurrent: 2, minIntervalMs: 100 }
},
globalMaxConcurrent: 8,
defaultHost: { maxConcurrent: 3, minIntervalMs: 100 }
});
} catch (e) {
console.warn('[net-scheduler] 初始化失败，退化为直连 fetch:', e && e.message);
return null;
}
})();
/* 现场排查限流用：控制台执行 __netStats() 看每 host 在飞/排队/429 冷却 */
try { window.__netStats = () => (netScheduler ? netScheduler.stats() : null); } catch (_) {}
async function wrappedFetch(input, init) {
/* skipIslandStatus：后台型请求（热搜词/发现/评论等）不驱动灵动岛请求状态。
   startRequest 在请求开始时会强制收起已展开的岛——首例 bug：首次点击展开灵动岛
   即拉取热搜词，请求一发出岛就被收回（文字淡出、看似未展开），第二次点击因
   热搜词已缓存不再发请求才正常。后台请求跳过计数，UI 型请求（搜索/播放）保持原状。 */
const skipIsland = !!(init && init.skipIslandStatus);
const islandStart = skipIsland ? function () {} : startRequest;
const islandEnd = skipIsland ? function () {} : endRequest;
islandStart();  // 全局请求计数器（用于灵动岛状态显示）
const urlStr = urlOf(input);
let finalInit = init || {};
const timeoutMs = finalInit.timeout || 25000;
delete finalInit.timeout;
const controller = new AbortController();
const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
finalInit.signal = finalInit.signal
? combineSignals(finalInit.signal, controller.signal)
: controller.signal;
if (isKugouApiUrl(urlStr)) {
finalInit.credentials = 'include';
finalInit.mode = 'cors';
finalInit.cache = 'no-store';
finalInit.headers = {
...(finalInit.headers || {}),
'Accept': 'application/json',
/* H5：kugou token 不再放 URL 查询串，改走 Authorization 头（用户已确认上游支持，
   格式 token=xxx;userid=yyy）。登录前 kugouToken 为空时不注入。 */
...(kugouToken ? {
'Authorization': 'token=' + kugouToken + (kugouUserId ? ';userid=' + kugouUserId : '')
} : {})
};
/* 不再用 30 天硬 TTL 判死：本地时间戳无法证明服务端已失效，且服务端不下发持久 Cookie 时
   「重启后失效」多为会话未恢复。真伪交给下一次 api-kugou 请求回答（见下方分类 + 滑动续期）。 */
}
let response;
/* 优先级：0=交互（点播/搜索/当前歌歌词）1=预取（下一首/分析）2=后台（更新日志等）。
   ⚠ 字段名必须用私有前缀 `_priority`，**不能**用 `priority`：
   `priority` 是标准化的 RequestInit 字段（枚举 'high'|'low'|'auto'），
   传数字会让浏览器在发出任何网络请求之前就抛 TypeError，
   导致「所有请求都发不出去、F12 里看不到任何 API 请求」。
   曾真实踩此坑（详见 js/lib/net-scheduler.js 的 stripPrivateKeys 注释）。 */
if (typeof finalInit._priority !== 'number') finalInit._priority = 1;
const doFetch = netScheduler ? netScheduler.fetch : fetch;
try {
response = await doFetch(input, finalInit);
clearTimeout(timeoutId);
} catch (error) {
clearTimeout(timeoutId);
islandEnd(false);
if (isNetworkError(error)) {
const reason = error.name === 'AbortError' ? '请求超时' : '网络或服务端无响应';
throw new Error(`网络请求失败（${reason}），请检查网络后重试`);
}
throw error;
}
if (isKugouApiUrl(urlStr)) {
// 读取小响应体做鉴权错误分类；大响应（搜索/歌词等）不整体解析，避免双解析开销
const _klen = parseInt(response.headers.get('content-length') || '0', 10);
if (!_klen || _klen < 64 * 1024) {
const cloned = response.clone();
const data = await cloned.json().catch(() => null);
if (data) {
const kind = classifyKugouAuthError(data);
if (kind === KUGOU_AUTH_KIND_TEMP || kind === KUGOU_AUTH_KIND_EXPIRED || kind === KUGOU_AUTH_KIND_DFID_MISMATCH) {
/* 分类后只抛携带 kind/payload 的鉴权错误，一律不清本地凭证（重登仅由用户主动触发） */
islandEnd(false);
/* 反应式续期：凭证报错先试续一次，成功就用（同值的）新 token 重放原请求一次。
   _kugouRefreshRetried 保证每请求只重放一次，且续期请求自身不会再触发续期。
   islandStart/islandEnd 已在本层配平，重放走内层 wrappedFetch 自行计数。 */
if ((kind === KUGOU_AUTH_KIND_TEMP || kind === KUGOU_AUTH_KIND_EXPIRED) && !(init && init._kugouRefreshRetried)) {
const refreshResult = await refreshKugouToken().catch(() => null);
if (refreshResult && refreshResult.ok) {
return wrappedFetch(input, Object.assign({}, init, { _kugouRefreshRetried: true }));
}
}
try { console.warn('[kugou-auth] classify:', kind, String(urlStr).slice(0, 80)); } catch (_) { }
throw makeKugouAuthError(kind, kugouAuthErrorMessage(kind), data);
}
}
}
}
if (!response.ok) {
islandEnd(false);
} else {
islandEnd(true);
// 滑动续期：鉴权请求成功即记住最近有效时间（10 分钟节流），不再用 30 天硬 TTL 判死
if (isKugouApiUrl(urlStr) && kugouToken) {
const _now = Date.now();
if (_now - (kugouAuthLastValidAt || 0) > 10 * 60 * 1000) {
kugouAuthLastValidAt = _now;
try { localStorage.setItem('kugouTokenLastValidAt', String(_now)); } catch (e) { console.warn('[storage] setItem failed:', e?.message); }
}
}
}
return response;
}
function combineSignals(s1, s2) {
if (s1.aborted || s2.aborted) return AbortSignal.abort();
const c = new AbortController();
s1.addEventListener('abort', () => c.abort(s1.reason), { once: true });
s2.addEventListener('abort', () => c.abort(s2.reason), { once: true });
return c.signal;
}
/* ── 无歌词/纯音乐时播放卡片平滑居中 ────────────────────────────────
   设计：docs/superpowers/specs/2026-09-30-no-lyrics-player-centering-design.md
   规则：歌词面板不可见 ⟺ 播放卡片居中（仅宽屏非移动端）。
   动画只动 transform + opacity（见 css/player.css），不动几何属性。 */

/* 居中布局是否生效：与 responsive.css 的 768px 断点、isMobile() 的 UA 判定同时对齐 */
function isPlayerCardCenterSupported() {
return !isMobile() && window.innerWidth > 768;
}
function prefersReducedMotion() {
try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; }
}
/* 占位文本（去空白后整行完全相等；逗号全半角统一） */
const LYRICS_PLACEHOLDER_TEXTS = new Set([
'纯音乐', '纯音乐,请欣赏', '纯音乐请欣赏', '请欣赏',
'暂无歌词', '暂无逐字歌词', '无歌词', '没有歌词',
'此歌曲为没有填词的纯音乐', '此歌曲为没有填词的纯音乐,请您欣赏',
'该歌曲为纯音乐', '本歌曲为纯音乐', '这首歌是纯音乐'
]);
/* 取一行的探测文本：去所有空白（含全角空格）并把全角逗号归一为半角 */
function lyricProbeText(line) {
let text = '';
try { text = lineTextFromAMLL(line) || ''; } catch (_) { text = ''; }
return String(text).replace(/[\s\u3000]+/g, '').replace(/，/g, ',');
}
/* 是否存在「有效歌词行」：空数组 / 全空白 / 纯占位文本 → 无歌词。
   刻意不做「行数阈值」启发式——单行歌词是合法作品。
   刻意不用「包含子串」匹配——正文里出现「纯音乐」三个字不应被判为占位。 */
function hasEffectiveLyricLines(lines) {
if (!Array.isArray(lines) || lines.length === 0) return false;
for (let i = 0; i < lines.length; i++) {
const t = lyricProbeText(lines[i]);
if (!t) continue;
if (/^instrumental/i.test(t)) continue;
if (LYRICS_PLACEHOLDER_TEXTS.has(t)) continue;
return true;
}
return false;
}
/* 状态派生（纯函数，零 DOM，供测试直接覆盖） */
function decideLyricsPanelState(input) {
const supported = !!input.supported;
/* 窄桌面窗口（!supported）保持既有行为：面板显隐只看用户意图，
   仍会显示「暂无歌词」，避免在非居中布局下引入无谓的面板自动隐藏 */
const panelVisible = supported
? (!!input.lyricsVisible && (!!input.lyricsAvailable || !!input.emptyPanelRequested))
: !!input.lyricsVisible;
return { panelVisible, centered: supported && !panelVisible };
}
/* 实测位移量并写入 CSS 变量。
   注意：transform 不影响 offsetLeft/offsetWidth，因此动画任何时刻测量都稳定。
   + clientLeft 把边框宽度算进中线（≥769px 下 .main-player 的 padding 为 0）。 */
function measureCardCenterShift() {
const mainPlayer = qs('.main-player');
if (!mainPlayer) return 0;
const card = mainPlayer.querySelector('.player-card');
if (!card) return 0;
const shift = Math.round(
mainPlayer.clientLeft + mainPlayer.clientWidth / 2 - (card.offsetLeft + card.offsetWidth / 2)
);
mainPlayer.style.setProperty('--card-center-shift', shift + 'px');
return shift;
}
/* 面板显隐 + 居中态的唯一出口。
   options.immediate: 跳过过渡（首帧/初始化用） */
function syncLyricsPanel(options = {}) {
if (!rightcontent) return;
const { immediate = false } = options;
/* 移动端：完全维持既有行为，一个 class 都不碰 */
if (isMobile()) { lyricsPanelVisible = !!lyricsVisible; return; }

const supported = isPlayerCardCenterSupported();
const emptyPanelRequested = emptyLyricsPanelRequestedFor !== null
&& emptyLyricsPanelRequestedFor === currentPlayingId;
const { panelVisible, centered } = decideLyricsPanelState({
supported, lyricsVisible, lyricsAvailable, emptyPanelRequested
});
const wasPanelVisible = lyricsPanelVisible;
lyricsPanelVisible = panelVisible;

const mainPlayer = qs('.main-player');
clearTimeout(_lyricsPanelHideTimer);

if (panelVisible) {
const wasHidden = rightcontent.classList.contains('hidden');
rightcontent.classList.remove('hidden');
/* 先摘 .hidden，再强制一次重排，最后才摘居中态 —— 否则没有可过渡的起点 */
if (wasHidden) void rightcontent.offsetWidth;
document.body.classList.remove('player-card-centered');
if (mainPlayer) mainPlayer.style.setProperty('--card-center-shift', '0px');
if (!wasPanelVisible) {
setLyricsBtnIcon(true);
LYRICS_OFFSET = calculateLyricsOffset();
resizeAMLLPlayer();
}
return;
}

/* 面板不可见 */
if (centered && mainPlayer) {
measureCardCenterShift();
document.body.classList.add('player-card-centered');
} else {
document.body.classList.remove('player-card-centered');
if (mainPlayer) mainPlayer.style.setProperty('--card-center-shift', '0px');
}
if (wasPanelVisible) {
setLyricsBtnIcon(false);
lyricsToggleBtn.style.background = '';
lyricsToggleBtn.style.color = '';
}
const delay = (immediate || prefersReducedMotion()) ? 0 : LYRICS_PANEL_HIDE_DELAY;
if (delay === 0) rightcontent.classList.add('hidden');
else _lyricsPanelHideTimer = setTimeout(() => rightcontent.classList.add('hidden'), delay);
}
/* 歌词渲染漏斗的统一挂钩 */
function updateLyricsAvailability(lines) {
lyricsAvailable = hasEffectiveLyricLines(lines);
syncLyricsPanel();
}
function toggleLyrics() {
if (isMobile()) {
if (!lyricsVisible || isMobileLyricsFullscreen) {
toggleMobileLyricsFullscreen();
} else {
lyricsVisible = false;
rightcontent.classList.add('hidden');
toggleMobileLyricsFullscreen();
}
} else {
/* 判定依据必须是「面板实际是否可见」（lyricsPanelVisible），
   不能读 lyricsVisible —— 无歌词时面板自动隐藏但 lyricsVisible 仍为 true，会翻转错 */
if (lyricsPanelVisible) {
lyricsVisible = false;
emptyLyricsPanelRequestedFor = null;
} else {
lyricsVisible = true;
/* 无歌词时手动点开：面板带「暂无歌词」占位出来，按钮不会变成死 UI */
emptyLyricsPanelRequestedFor = lyricsAvailable ? null : currentPlayingId;
}
syncLyricsPanel();
}
}
function toggleMobileLyricsFullscreen() {
isMobileLyricsFullscreen = !isMobileLyricsFullscreen;
lyricsVisible = isMobileLyricsFullscreen;
if (isMobileLyricsFullscreen) {
document.body.classList.add('mobile-lyrics-fullscreen');
rightcontent.classList.remove('hidden');
setLyricsBtnIcon(false);
if (dynamicIsland) dynamicIsland.style.zIndex = '1001';
} else {
document.body.classList.remove('mobile-lyrics-fullscreen');
rightcontent.classList.add('hidden');
setLyricsBtnIcon(true);
}
const syncLyricsAfterPaint = () => {
LYRICS_OFFSET = calculateLyricsOffset();
if (isAMLLRendererMode() && amllPlayer && amllActive) {
resizeAMLLPlayer();
return;
}
if (amLyricsData.length > 0) {
rebuildLyricsMetrics(amLyricsData);
if (lastLyric >= 0) {
UpdateLyricsLayout(lastLyric, [lastLyric], amLyricsData, 0);
}
}
resizeAMLLPlayer();
};
requestAnimationFrame(() => setTimeout(syncLyricsAfterPaint, 0));
}
/* ============================================================
   浏览器端 API 令牌本地加密持久化（AES-GCM / XOR 兜底）
   D2 扩展：纯网页不再仅存会话级 sessionStorage（关闭标签页即丢），
   改为加密后落 localStorage，下次打开自动解密恢复，无需每次重填。
   加密强度说明：网页端无 OS 密钥环可用，采用「随机密钥 + 对称加密」的
   静态加密（至少避免令牌以明文形式直接可读）。密钥与密文同存于
   localStorage，这是纯客户端网页在无密码/无后端下的可行上限；如需更强
   保护，请使用桌面端（harmoniaDesktop 走 OS 密钥环）。
   storage keys:
     translationApiTokenEnc  — JSON {v, alg, data}，alg: aes-gcm | xor
     translationApiTokenKey  — 随机 32 字节密钥（base64）
   ============================================================ */
const API_TOKEN_ENC_KEY = 'translationApiTokenEnc';
const API_TOKEN_CRYPTO_KEY = 'translationApiTokenKey';

function _bytesToBase64(bytes) {
	let bin = '';
	const chunk = 0x8000;
	for (let i = 0; i < bytes.length; i += chunk) {
		bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
	}
	return btoa(bin);
}
function _base64ToBytes(b64) {
	const bin = atob(b64);
	const bytes = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
	return bytes;
}
function _canUseSubtleCrypto() {
	try { return !!(typeof crypto !== 'undefined' && crypto.subtle && crypto.getRandomValues); }
	catch (_) { return false; }
}
/* AES-GCM：仅在 secure context（https / localhost / file）下可用 */
async function _getApiTokenCryptoKey() {
	const existing = localStorage.getItem(API_TOKEN_CRYPTO_KEY);
	if (existing) {
		try {
			return await crypto.subtle.importKey('raw', _base64ToBytes(existing), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
		} catch (_) {}
	}
	const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
	const raw = new Uint8Array(await crypto.subtle.exportKey('raw', key));
	try { localStorage.setItem(API_TOKEN_CRYPTO_KEY, _bytesToBase64(raw)); } catch (_) {}
	return key;
}
async function _encryptTokenWithAes(plain) {
	const key = await _getApiTokenCryptoKey();
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const data = new TextEncoder().encode(plain);
	const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data));
	const combined = new Uint8Array(iv.length + cipher.length);
	combined.set(iv, 0);
	combined.set(cipher, iv.length);
	return { alg: 'aes-gcm', data: _bytesToBase64(combined) };
}
async function _decryptTokenWithAes(record) {
	const combined = _base64ToBytes(record.data);
	const iv = combined.slice(0, 12);
	const cipher = combined.slice(12);
	const key = await _getApiTokenCryptoKey();
	const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher);
	return new TextDecoder().decode(plain);
}
/* XOR 兜底：非 secure context（http:// 局域网等）下 crypto.subtle 不可用 */
function _getXorKeyBytes() {
	let keyBytes = null;
	const existing = localStorage.getItem(API_TOKEN_CRYPTO_KEY);
	if (existing) {
		try { keyBytes = _base64ToBytes(existing); } catch (_) {}
	}
	if (!keyBytes || keyBytes.length < 16) {
		keyBytes = crypto.getRandomValues(new Uint8Array(32));
		try { localStorage.setItem(API_TOKEN_CRYPTO_KEY, _bytesToBase64(keyBytes)); } catch (_) {}
	}
	return keyBytes;
}
function _encryptTokenWithXor(plain) {
	const keyBytes = _getXorKeyBytes();
	const data = new TextEncoder().encode(plain);
	const out = new Uint8Array(data.length);
	for (let i = 0; i < data.length; i++) out[i] = data[i] ^ keyBytes[i % keyBytes.length];
	return { alg: 'xor', data: _bytesToBase64(out) };
}
function _decryptTokenWithXor(record) {
	const keyBytes = _getXorKeyBytes();
	const data = _base64ToBytes(record.data);
	const out = new Uint8Array(data.length);
	for (let i = 0; i < data.length; i++) out[i] = data[i] ^ keyBytes[i % keyBytes.length];
	return new TextDecoder().decode(out);
}
async function encryptApiToken(plain) {
	if (!plain) return null;
	try {
		return JSON.stringify(_canUseSubtleCrypto() ? await _encryptTokenWithAes(plain) : _encryptTokenWithXor(plain));
	} catch (e) {
		console.warn('[settings] API 令牌 AES 加密失败，降级 XOR 兜底:', e && e.message);
		try { return JSON.stringify(_encryptTokenWithXor(plain)); } catch (_2) { return null; }
	}
}
async function decryptApiToken(stored) {
	if (!stored) return '';
	try {
		const record = JSON.parse(stored);
		if (!record || !record.alg || !record.data) return '';
		if (record.alg === 'aes-gcm' && _canUseSubtleCrypto()) return await _decryptTokenWithAes(record);
		if (record.alg === 'xor') return _decryptTokenWithXor(record);
		return '';
	} catch (e) { console.warn('[settings] API 令牌解密失败:', e && e.message); return ''; }
}
/* P1-1 世代守卫：加密为异步操作，期间用户可能清空令牌或再次保存。
   取号 → await → 校验世代，晚到的旧结果直接作废，杜绝「清空后密文复活」竞态。 */
let apiTokenEncOpSeq = 0;
async function persistApiTokenEncrypted(plain) {
	const seq = ++apiTokenEncOpSeq;
	const enc = await encryptApiToken(plain);
	if (seq !== apiTokenEncOpSeq) return;
	if (enc) {
		try { localStorage.setItem(API_TOKEN_ENC_KEY, enc); } catch (e) { console.warn('[settings] 加密令牌落盘失败:', e && e.message); }
	}
}
function clearApiTokenEncrypted() {
	apiTokenEncOpSeq++; // 作废所有在途持久化，防止清空后被晚到的加密结果覆盖
	try { localStorage.removeItem(API_TOKEN_ENC_KEY); } catch (_) {}
}

function loadTranslationSettings() {
	const savedTrans = localStorage.getItem('translationSettings');
	// P1-2: 记录进入时输入框初值；异步解密完成回填前校验用户是否已手动编辑
	const tokenInputAtLoad = apiTokenInput ? apiTokenInput.value : '';
	if (savedTrans) {
		try {
		const parsed = JSON.parse(savedTrans);
		translationSettings = { ...parsed, apiToken: '' }; // token 过后再从 sessionStorage/sealed 填入
		enableTranslation.checked = !!translationSettings.enabled;
		// H4: token 读取顺序 sessionStorage → 本地加密副本（AES-GCM / XOR）→ 旧 btoa 迁移。
		// 本地加密副本使纯网页关闭标签页/重启后仍能恢复令牌，无需每次重填。
		let rawToken = '';
		try { rawToken = sessionStorage.getItem('translationApiToken') || ''; } catch (e) {}
		// 本地加密副本（浏览器端 AES-GCM / XOR 加密持久化，关闭标签页不丢）
		if (!rawToken) {
			const encStored = (() => { try { return localStorage.getItem(API_TOKEN_ENC_KEY) || ''; } catch (_) { return ''; } })();
			if (encStored) {
			decryptApiToken(encStored).then((dec) => {
				if (dec) {
					try { sessionStorage.setItem('translationApiToken', dec); } catch (_) {}
					// P1-2: 用户在解密期间已编辑输入框时不回填，避免旧令牌覆盖用户输入
					if (apiTokenInput && apiTokenInput.value !== tokenInputAtLoad) {
						translationSettings.apiToken = (apiTokenInput.value || '').trim();
						return;
					}
					translationSettings.apiToken = dec;
					apiTokenInput.value = dec;
				} else if (_canUseSubtleCrypto()) {
					// 可解密上下文下仍失败（密钥丢失/数据损坏）：清掉坏副本，避免每次启动都重复失败
					clearApiTokenEncrypted();
				} else {
					// P1-3: 非安全上下文（http）无法解密 aes-gcm 副本——保留副本，回到 https 后仍可恢复
					console.warn('[settings] 当前非安全上下文无法解密本地加密令牌，副本保留（回到 https 后可恢复）');
				}
			}).catch(() => { if (_canUseSubtleCrypto()) clearApiTokenEncrypted(); });
			}
		}
		if (!rawToken && parsed.apiToken) {
			try {
				rawToken = decodeURIComponent(escape(atob(parsed.apiToken)));
			} catch (_) {
				try { rawToken = atob(parsed.apiToken); } catch (_2) { rawToken = ''; }
			}
			if (rawToken) {
				try { sessionStorage.setItem('translationApiToken', rawToken); } catch (e) {}
				// P1-4: 旧数据迁移补写本地加密副本，保证升级用户重启后令牌不丢（受世代守卫保护）
				persistApiTokenEncrypted(rawToken);
				// 迁移后回写 localStorage 剔除旧 token 字段
				const { apiToken: _omit, ...rest } = parsed;
				localStorage.setItem('translationSettings', JSON.stringify(rest));
			}
		}
		// P1-2: 若加载期间用户已编辑输入框，放弃回填以免晚到的旧令牌覆盖用户输入
		if (apiTokenInput && apiTokenInput.value !== tokenInputAtLoad) {
			translationSettings.apiToken = (apiTokenInput.value || '').trim();
		} else {
			translationSettings.apiToken = rawToken;
			if (apiTokenInput) apiTokenInput.value = rawToken;
		}
const scopeRadio = document.querySelector(
`input[name="translationScope"][value="${translationSettings.scope}"]`
);
if (scopeRadio) scopeRadio.checked = true;
if (thinkingModeToggle) thinkingModeToggle.checked = translationSettings.thinkingMode === 'high';
const endpointIdx = parseInt(translationSettings.endpoint, 10);
if (transEndpointSelect && !isNaN(endpointIdx)) transEndpointSelect.value = String(endpointIdx);
if (transBaseUrlInput){transBaseUrlInput.value=translationSettings.baseUrl||'';if(!isNaN(endpointIdx)&&isTransEndpointUrlEditable(endpointIdx)){transBaseUrlInput.readOnly=false;transBaseUrlInput.style.opacity='1';}else{transBaseUrlInput.readOnly=true;transBaseUrlInput.style.opacity='0.6';}}
if (transModelInput) transModelInput.value = translationSettings.model || '';
if (!isNaN(endpointIdx)) updateTransModelPlaceholder(endpointIdx);
if (autoRetryToggle) autoRetryToggle.checked = translationSettings.autoRetry !== false;
if (transPromptInput) transPromptInput.value = translationSettings.translationPrompt || '';
} catch {}
}
if (enableTranslation) enableTranslation.addEventListener('change', saveTranslationSettings);
if (apiTokenInput) apiTokenInput.addEventListener('change', saveTranslationSettings);
if (thinkingModeToggle) thinkingModeToggle.addEventListener('change', saveTranslationSettings);
if (transEndpointSelect) transEndpointSelect.addEventListener('change', () => {
const idx=parseInt(transEndpointSelect.value,10);
const ep=TRANS_ENDPOINTS[idx];
if(transBaseUrlInput&&ep){
if(isTransEndpointUrlEditable(idx)){transBaseUrlInput.readOnly=false;transBaseUrlInput.style.opacity='1';}
else{transBaseUrlInput.value=ep.url;transBaseUrlInput.readOnly=true;transBaseUrlInput.style.opacity='0.6';}
}
if(transModelInput){transModelInput.value='';updateTransModelPlaceholder(idx);}
saveTranslationSettings();
});
if (transBaseUrlInput) transBaseUrlInput.addEventListener('change', saveTranslationSettings);
if (transModelInput) transModelInput.addEventListener('change', saveTranslationSettings);
if (autoRetryToggle) autoRetryToggle.addEventListener('change', saveTranslationSettings);
function updateTransPromptPreview() {
  if (!transPromptPreview) return;
  const req = composeTranslationRequirements(transPromptInput ? transPromptInput.value.trim() : '');
  const hasArtist = !!(currentSongInfo && currentSongInfo.artist);
  transPromptPreview.textContent = `请将以下歌词翻译为中文（简体）。这是一首名为《{songName}》${hasArtist ? '的由 {artist} 演唱的' : '的'}歌曲。

要求：
${req}

歌词内容：
{歌词内容}

（说明：{songName}/{artist} 将替换为当前歌曲信息，{歌词内容} 将替换为实际歌词。）`;
  transPromptPreview.style.display = 'block';
}
function toggleTransPromptPreview() {
  if (!transPromptPreview) return;
  if (transPromptPreview.style.display === 'none') {
    updateTransPromptPreview();
  } else {
    transPromptPreview.style.display = 'none';
  }
}
if (transPromptPreviewBtn) transPromptPreviewBtn.addEventListener('click', toggleTransPromptPreview);
if (transPromptResetBtn) transPromptResetBtn.addEventListener('click', () => {
  if (transPromptInput) transPromptInput.value = '';
  updateTransPromptPreview();
  saveTranslationSettings();
});
if (transPromptInput) transPromptInput.addEventListener('input', updateTransPromptPreview);
document.querySelectorAll('input[name="translationScope"]').forEach(r => r.addEventListener('change', saveTranslationSettings));
const savedLyrics = localStorage.getItem('lyricsSettings');
if (savedLyrics) {
try {
lyricsSettings = { ...lyricsSettings, ...JSON.parse(savedLyrics) };
} catch {}
}
if (typeof lyricsSettings.wordLyricsJumpEnabled !== 'boolean') {
lyricsSettings.wordLyricsJumpEnabled = false;
}
applyLyricsRendererMode(localStorage.getItem(LYRICS_RENDERER_MODE_KEY) || 'amll', {
persist: false,
toast: false,
rerender: false
});
if (isMobile()) {
lyricsVisible = false;
rightcontent.classList.add('hidden');
setLyricsBtnIcon(true);
}
enableWordLyrics.checked = !!lyricsSettings.wordLyricsEnabled;
if (enableWordLyricJump) {
enableWordLyricJump.checked = lyricsSettings.wordLyricsJumpEnabled !== false;
}
applyWordLyricJumpSetting(lyricsSettings.wordLyricsJumpEnabled !== false, { persist: false, toast: false });
neteaseProxyInput.value = lyricsSettings.neteaseProxy || '';
const savedSource = localStorage.getItem('wordLyricsSource') || 'netease';
const radios = document.querySelectorAll('input[name="wordLyricsSource"]');
radios.forEach(radio => {
if (radio.value === savedSource) {
radio.checked = true;
}
});
const savedMusicSource = localStorage.getItem(MUSIC_SOURCE_KEY) || currentSettings.source || 'netease';
applyMusicSource(savedMusicSource, { persist: false, toast: false });
applyKugouAudioQuality(localStorage.getItem(KUGOU_QUALITY_KEY) || currentSettings.kugouQuality || '320', { persist: false, toast: false });
if (krcRemoveCreditsToggle) {
krcRemoveCreditsToggle.checked = localStorage.getItem(KRC_REMOVE_CREDITS_KEY) === 'true';
}
if (desktopLyricsToggle) {
desktopLyricsToggle.checked = localStorage.getItem('desktopLyricsPipEnabled') === 'true';
const rememberProgressToggle = document.getElementById('rememberProgressToggle');
if (rememberProgressToggle) { rememberProgressToggle.checked = localStorage.getItem('rememberProgressEnabled') === 'true'; }
if (pipDesktopLyricsBtn) pipDesktopLyricsBtn.style.display = desktopLyricsToggle.checked ? '' : 'none';
if (desktopLyricsToggle.checked) {
/* 移动端不支持桌面歌词：自动恢复时静默跳过，不打扰用户 */
if (!isMobile()) {
setTimeout(openDesktopLyricsPip, 500);
}
}
}
	if (songTransitionToggle) {
	/* 合并迁移：旧「交叉淡化/智能过渡」任一开启即视为开启；旧交叉淡化键退休，避免双路径生效 */
	const smartOn = localStorage.getItem(SMART_TRANSITION_KEY) === 'true';
	const legacyCrossfade = localStorage.getItem(CROSSFADE_ENABLED_KEY) === 'true';
	const merged = smartOn || (localStorage.getItem(SMART_TRANSITION_KEY) === null && legacyCrossfade);
	songTransitionToggle.checked = merged;
	localStorage.setItem(SMART_TRANSITION_KEY, merged);
	if (legacyCrossfade) localStorage.setItem(CROSSFADE_ENABLED_KEY, 'false');
	}
	if (spatial3dToggle) {
	/* 3D 丽音：Web Audio 可用即开放（网页/移动端经自带代理保证跨域安全后才挂图）；
	   开启走 activateSpatial3dForCurrentSong，关闭只把延时平滑回 0ms，不重载音源 */
	spatial3dToggle.checked = localStorage.getItem(SPATIAL3D_KEY) === 'true';
	if (!(window.AudioContext || window.webkitAudioContext)) {
	spatial3dToggle.disabled = true;
	spatial3dToggle.checked = false;
	const _spatial3dHint = document.getElementById('spatial3dHint');
	if (_spatial3dHint) _spatial3dHint.textContent = ' 当前浏览器不支持 Web Audio。';
	}
	spatial3dToggle.addEventListener('change', async function() {
	localStorage.setItem(SPATIAL3D_KEY, String(this.checked));
	if (this.checked) await activateSpatial3dForCurrentSong();
	else applySpatial3dDelay();
	});
	}
	if (miniPlayerLyricsPillToggle) {
	miniPlayerLyricsPillToggle.checked = localStorage.getItem('miniPlayerLyricsPillEnabled') !== 'false';
	}
}
function saveTranslationSettings() {
	translationSettings.enabled = enableTranslation.checked;
	const plainToken = (apiTokenInput.value || '').trim();
	// H4: token 加密后落 localStorage（关闭标签页/重启不丢），同时保留会话级 sessionStorage
	// 快速路径。旧实现用 btoa 混淆存 localStorage——编码只是混淆层，本机程序仍可读，故改为
	// 真实对称加密（AES-GCM，非 secure context 自动降级 XOR）再落盘。
	// 清空 token 时移除明文会话副本与加密落盘副本，避免残留歧义。
	try {
		if (plainToken) {
			sessionStorage.setItem('translationApiToken', plainToken);
			persistApiTokenEncrypted(plainToken);
		} else {
			sessionStorage.removeItem('translationApiToken');
			clearApiTokenEncrypted();
		}
	} catch (e) { console.warn('[storage] 保存 API token 失败:', e && e.message); }
	translationSettings.apiToken = plainToken;
	translationSettings.scope =
	document.querySelector('input[name="translationScope"]:checked')?.value ||
	'no-translation';
	translationSettings.thinkingMode = thinkingModeToggle?.checked ? 'high' : 'low';
	translationSettings.endpoint = transEndpointSelect ? parseInt(transEndpointSelect.value, 10) : 2;
	translationSettings.baseUrl = transBaseUrlInput ? transBaseUrlInput.value.trim() : '';
	translationSettings.model = transModelInput ? transModelInput.value.trim() : '';
	translationSettings.autoRetry = autoRetryToggle ? autoRetryToggle.checked : true;
	translationSettings.translationPrompt = transPromptInput ? transPromptInput.value.trim() : '';
	// 剔除 token 后持久化其余设置到 localStorage
	const { apiToken: _omit, ...rest } = translationSettings;
	try { localStorage.setItem('translationSettings', JSON.stringify(rest)); } catch (e) { console.warn('[storage] 保存翻译设置失败:', e && e.message); }
}
function saveLyricsSettings() {
lyricsSettings.wordLyricsEnabled = !!enableWordLyrics.checked;
lyricsSettings.wordLyricsJumpEnabled = enableWordLyricJump ? !!enableWordLyricJump.checked : true;
lyricsSettings.neteaseProxy = neteaseProxyInput.value.trim();
localStorage.setItem('lyricsSettings', JSON.stringify(lyricsSettings));
const selectedLyricsRenderer = document.querySelector('input[name="lyricsRendererMode"]:checked')?.value || lyricsRendererMode;
applyLyricsRendererMode(selectedLyricsRenderer, { persist: true, toast: false, rerender: false });
}
function saveSourceSettings() {
const selectedMusicSource = document.querySelector('input[name="musicSource"]:checked')?.value || currentSettings.source;
applyMusicSource(selectedMusicSource, { persist: true, toast: false });
}
function saveAllSettings() {
saveTranslationSettings();
saveLyricsSettings();
saveSourceSettings();
showDynamicIslandToast('设置已保存', 2500);
}
function connectDesktopLyrics() {
if (isDesktopLyricsConnected && desktopLyricsWs?.readyState === WebSocket.OPEN) {
disconnectDesktopLyrics();
return;
}
try {
/* L1 已知限制：桌面歌词 WebSocket 连接本机服务（ws://localhost:8765）无鉴权，
   本机任意页面可尝试连接接收播放信息/推送假歌词。服务端不在本仓库，无法在此加固；
   建议桌面歌词服务端校验 Origin 或加一次性 token。 */
/* L1 缓解：附带一次性随机 token（服务端可据此校验来源，忽略 query 的旧服务端不受影响）。
   注：真正的 Origin 校验须在桌面歌词服务端实现，本仓库不包含该服务端。 */
const _wsNonce = Math.random().toString(36).slice(2) + Date.now().toString(36);
desktopLyricsWs = new WebSocket('ws://localhost:8765?token=' + _wsNonce);
desktopLyricsWs.onopen = () => {
isDesktopLyricsConnected = true;
desktopLyricsRetryCount = 0;
desktopLyricsBtn.innerHTML = '<i class="fas fa-desktop"></i> 断开连接';
desktopLyricsBtn.style.background = 'var(--success-color)';
showError('桌面歌词连接成功', 2000);
sendCurrentSongToDesktop();
sendCurrentLyricsToDesktop();
};
desktopLyricsWs.onclose = () => {
isDesktopLyricsConnected = false;
desktopLyricsBtn.innerHTML = '<i class="fas fa-desktop"></i> 桌面歌词';
desktopLyricsBtn.style.background = '';
if (desktopLyricsRetryCount < MAX_RETRY_COUNT && desktopLyricsRetryCount >= 0) {
desktopLyricsRetryCount++;
setTimeout(() => {
showError(`桌面歌词断开，正在重连 (${desktopLyricsRetryCount}/${MAX_RETRY_COUNT})`, 2000);
connectDesktopLyrics();
}, 2000);
}
};
desktopLyricsWs.onerror = (error) => {
console.error('桌面歌词连接错误:', error);
showError('桌面歌词连接失败，请确保桌面歌词程序已启动', 3000);
};
} catch (error) {
console.error('创建WebSocket连接失败:', error);
showError('无法创建桌面歌词连接', 3000);
}
}
function disconnectDesktopLyrics() {
desktopLyricsRetryCount = -1;
if (desktopLyricsWs) {
try {
desktopLyricsWs.close();
} catch (e) {
console.error('关闭WebSocket连接失败:', e);
}
desktopLyricsWs = null;
}
isDesktopLyricsConnected = false;
desktopLyricsBtn.innerHTML = '<i class="fas fa-desktop"></i> 桌面歌词';
desktopLyricsBtn.style.background = '';
showError('已断开桌面歌词连接', 2000);
setTimeout(() => {
desktopLyricsRetryCount = 0;
}, 500);
}
function sendCurrentSongToDesktop() {
if (!isDesktopLyricsConnected || !desktopLyricsWs) return;
const songData = {
type: 'song',
song: currentSongInfo.name,        // 使用保存的歌曲名
artist: currentSongInfo.artist,    // 使用保存的歌手名
album: currentSongInfo.album       // 使用保存的专辑名
};
try {
desktopLyricsWs.send(JSON.stringify(songData));
} catch (error) {
console.error('发送歌曲信息失败:', error);
}
}
function sendCurrentLyricsToDesktop() {
if (!isDesktopLyricsConnected || !desktopLyricsWs || desktopLyricsWs.readyState !== WebSocket.OPEN) {
return;
}
const sortedLines = (currentLyricRenderLines || []).slice().sort((a, b) => a.startTime - b.startTime);
const wordLines = sortedLines.map(line => ({
startTime: line.startTime,
endTime: line.endTime,
text: lineTextFromAMLL(line),
translatedLyric: line.translatedLyric || '',
romanLyric: line.romanLyric || '',
isBG: !!line.isBG || !!line.isBackground,
isDuet: !!line.isDuet,
/* 桌面歌词（新增，向后兼容）：声部标识用于多声部左右分区与配色，
   isPriorityBg 区分"对唱次要声部"与"背景人声"两类副行。 */
agent: line.agent || '',
isPriorityBg: !!line.isPriorityBg,
words: (line.words || []).map(w => ({
startTime: w.startTime,
endTime: w.endTime,
word: w.word || '',
agent: w.agent || ''
}))
}));
const lyricData = {
type: 'full_lyric',
format: currentLyricFormat,
lyric: rawLyricText || '',      // 原文 LRC（向后兼容）
tlyric: rawTlyricText || '',     // 翻译 LRC（向后兼容）
/* 桌面歌词（新增，向后兼容）：原始 TTML 原文。桌面端会优先用它本地解析，
   从而拿到 LRC 无法表达的多声部 / 背景人声 / 重叠时间轴。
   非 TTML 来源时为空串，旧服务端会忽略该字段。 */
ttml: rawTTMLText || '',
lines: wordLines                 // 结构化词级数据
};
try {
desktopLyricsWs.send(JSON.stringify(lyricData));
} catch (error) {
console.error('发送歌词数据失败:', error);
}
}
function sendCurrentTimeToDesktop(currentTime) {
if (!isDesktopLyricsConnected || !desktopLyricsWs || desktopLyricsWs.readyState !== WebSocket.OPEN) return;
const now = performance.now();
if (now - lastDesktopLyricsSentAt < 120) return;
lastDesktopLyricsSentAt = now;
const timeData = {
type: 'time',
currentTime: currentTime
};
try {
desktopLyricsWs.send(JSON.stringify(timeData));
} catch (error) {
console.error('发送时间信息失败:', error);
}
}
/* 桌面歌词：播放状态同步。
   桌面端有自己的本机时钟外推（补偿 timeupdate 的 ~250ms 节流），
   因此**必须**显式告知暂停/继续 —— 否则暂停后时钟会继续推进，
   歌词照常滚动（用户反馈的「暂停了歌词还在动」）。

   注意：`timeupdate` 在暂停后不再派发，但**拖动进度条**会触发 seek →
   timeupdate，仍会发出 time 消息。所以桌面端必须让显式 status 优先于
   「收到 time 即视作播放中」的兜底，否则暂停状态会被一条 time 复活。 */
function sendPlaybackStatusToDesktop(playing, currentTime) {
if (!isDesktopLyricsConnected || !desktopLyricsWs || desktopLyricsWs.readyState !== WebSocket.OPEN) return;
const position = Number.isFinite(currentTime)
? currentTime
: (audioPlayer && Number.isFinite(audioPlayer.currentTime) ? audioPlayer.currentTime : 0);
const duration = audioPlayer && Number.isFinite(audioPlayer.duration) ? audioPlayer.duration : null;
const statusData = {
type: 'status',
playing: !!playing,
position: position,
duration: duration
};
try {
desktopLyricsWs.send(JSON.stringify(statusData));
} catch (error) {
console.error('发送播放状态失败:', error);
}
}
function toggleDynamicIsland() {
	if (isDynamicIslandExpanded) {
		dynamicIsland.classList.remove('expanded');
		isDynamicIslandExpanded = false;
		if (collapsedTextSpan) {
			collapsedTextSpan.classList.remove('island-expand');
			collapsedTextSpan.classList.add('island-collapse');
			setTimeout(() => collapsedTextSpan.classList.remove('island-collapse'), 550);
		}
		if (searchInput) {
			searchInput.classList.remove('island-suppress-focus');
			if (document.activeElement === searchInput) {
				searchInput.blur();
			}
		}
		if (collapsedTextSpan?.dataset.toastActive) {
			refreshDynamicIslandToastLayout();
		} else {
			resetDynamicIslandCollapsedWidth();
		}
	} else {
		resetDynamicIslandCollapsedWidth(true);
		dynamicIsland.classList.add('expanded');
		isDynamicIslandExpanded = true;
		if (collapsedTextSpan) {
			collapsedTextSpan.classList.remove('island-collapse');
			collapsedTextSpan.classList.add('island-expand');
			setTimeout(() => collapsedTextSpan.classList.remove('island-expand'), 550);
		}
		if (searchInput) {
			searchInput.classList.add('island-suppress-focus');
			searchInput.focus();
		}
		/* 展开且未输入时：加载热搜词（空态展示，点击即搜） */
		if (searchInput && !searchInput.value.trim()) {
			renderIslandHotWords();
		}
		/* 歌名跑马灯按「展开后的实际可用宽度」测量：收起态宽度不同，必须等展开布局生效后再量。
		   用两帧（布局 + 过渡起始）确保 clientWidth 已是展开后的值。 */
		requestAnimationFrame(() => requestAnimationFrame(() => applyIslandTitleMarquee()));
	}
}
function handleDynamicIslandClick(e) {
if (e.target.closest('#dynamicIslandClose') ||
e.target.closest('#searchButton') ||
e.target.closest('.island-search-input') ||
e.target.closest('.island-result-item') ||
e.target.closest('.island-result-action') ||
e.target.closest('.island-page-btn')) {
return;
}
toggleDynamicIsland();
}
function expandDynamicIsland() {
	if (!dynamicIsland.classList.contains('expanded')) {
		resetDynamicIslandCollapsedWidth(true);
		dynamicIsland.classList.add('expanded');
		isDynamicIslandExpanded = true;
		if (collapsedTextSpan) {
			collapsedTextSpan.classList.remove('island-expand');
			collapsedTextSpan.classList.add('island-collapse');
			setTimeout(() => collapsedTextSpan.classList.remove('island-collapse'), 550);
		}
		if (searchInput) {
			searchInput.classList.add('island-suppress-focus');
			searchInput.focus();
		}
		/* 展开且未输入时：加载热搜词（空态展示，点击即搜） */
		if (searchInput && !searchInput.value.trim()) {
			renderIslandHotWords();
		}
		/* 同 toggleDynamicIsland：等展开布局生效后再按新宽度重算跑马灯 */
		requestAnimationFrame(() => requestAnimationFrame(() => applyIslandTitleMarquee()));
	}
}
/* ══════════════════════════════════════════════════════════════
   统一窗口（模态）接线 —— 设置窗口 + 四页签播放列表窗口
   ══════════════════════════════════════════════════════════════
   窗口生命周期由 js/dialog-manager.js 承担（打开/关闭、互斥、滚动锁、焦点）。
   本区段只负责：
     1) 声明两个窗口的业务记录（遮罩/面板/回调）；
     2) 提供降级工厂（公共脚本加载失败时仍能开关窗口）；
     3) 把设置与播放列表的入口收敛成统一函数；
     4) 判定外部例外（旧弹窗、加入歌单菜单、灵动岛搜索），
        供全局键盘监听决定 Tab 陷阱与 Esc 该由谁处理。

   ⚠️ 键盘职责边界：控制器**不注册任何 keydown 监听**。
      Tab / Esc 全部由 main.js 唯一的全局监听调度后转发给它，
      否则一次按键会被两个监听同时处理（典型症状：按一次 Esc 关两层）。 */

/* dialogFallbackStart */
/**
 * 降级适配器工厂：公共脚本（js/dialog-manager.js）加载失败时使用。
 * 只处理「遮罩 + bodyClass + 业务回调」这一最小集合：
 * 不做焦点陷阱、不做滚动锁（body.dialog-open 由控制器负责）、
 * 不写 body.style.overflow。
 *
 * 纯记录表工厂：不含任何 DOM 查询，便于在 Node 测试里注入替身。
 */
function createDialogFallback(records) {
const state = { openStack: [] };
function isOpen(id) { return state.openStack.indexOf(id) > -1; }
function closeRecord(id, reason) {
const record = records[id];
if (!record || !isOpen(id)) return false;
record.overlay.classList.remove('active');
record.overlay.setAttribute('aria-hidden', 'true');
for (const c of record.bodyClass) document.body.classList.remove(c);
state.openStack.splice(state.openStack.indexOf(id), 1);
try { record.onClose({ id: id, reason: reason || 'fallback-close' }); } catch (e) { console.error('[dialogFallback]', e); }
return true;
}
function open(id) {
/* 互斥：同组只留一个窗口（降级路径没有分组概念，两个窗口就是互斥的一组） */
for (const other of Object.keys(records)) {
if (other !== id) closeRecord(other, 'exclusive');
}
const record = records[id];
if (!record || isOpen(id)) return false;
record.overlay.classList.add('active');
record.overlay.removeAttribute('aria-hidden');
for (const c of record.bodyClass) document.body.classList.add(c);
state.openStack.push(id);
try { record.onOpen({ id: id, reason: 'fallback-open' }); } catch (e) { console.error('[dialogFallback]', e); }
return true;
}
function close(id) { return closeRecord(id, 'programmatic'); }
function closeTopmost(reason) {
const id = state.openStack[state.openStack.length - 1];
return id ? closeRecord(id, reason || 'escape') : false;
}
/* 降级路径不劫持 Tab：保持浏览器默认行为 */
function trapFocus() { return false; }
return { open: open, close: close, closeTopmost: closeTopmost, isOpen: isOpen, trapFocus: trapFocus };
}
/* dialogFallbackEnd */

/** 降级适配器实例；公共脚本可用时保持为空壳（业务入口优先用控制器）。 */
let dialogFallback = createDialogFallback({});

/** 两个窗口的业务记录：遮罩、面板、bodyClass 与业务回调。 */
function dialogWindowRecords() {
return {
settings: {
overlay: settingsModalOverlay,
panel: settingsModalOverlay.querySelector('.settings-container'),
bodyClass: ['settings-modal-open', 'settings-panel-open'],
onOpen: () => { ssSyncOnSettingsOpen(); updateTimeDisplayPreview(); },
onClose: () => stopKugouQrPolling()
},
playlist: {
overlay: sidebarOverlay,
panel: sidebar,
bodyClass: ['sidebar-open'],
onOpen: () => {
/* 打开时刷新当前页签，避免首次打开时列表为空 */
if (currentTab === 'myplaylists') {
renderPlaylists();
} else {
currentActivePlaylist = getActivePlaylistArray();
renderPlaylist();
}
},
onClose: () => closeSidebarItemMenu()
}
};
}

/** 注册两个窗口到公共控制器；控制器缺席时退化为本地适配器。只调用一次。 */
function initDialogWiring() {
const manager = window.HarmoniaDialogManager;
const records = dialogWindowRecords();
if (manager) {
manager.register('settings', {
overlay: records.settings.overlay,
panel: records.settings.panel,
initialFocus: () => document.getElementById('settingsTitle'),
fallbackFocus: () => settingsToggle,
bodyClass: records.settings.bodyClass,
canTrapFocus: dialogCanTrapFocus,
shouldHandleEscape: dialogShouldHandleEscape,
onOpen: records.settings.onOpen,
onClose: records.settings.onClose
});
manager.register('playlist', {
overlay: records.playlist.overlay,
panel: records.playlist.panel,
initialFocus: () => document.getElementById('playlistTitle'),
fallbackFocus: () => menuToggle,
bodyClass: records.playlist.bodyClass,
canTrapFocus: dialogCanTrapFocus,
shouldHandleEscape: dialogShouldHandleEscape,
onOpen: records.playlist.onOpen,
onClose: records.playlist.onClose
});
} else {
dialogFallback = createDialogFallback(records);
}
}

/** 当前生效的窗口 API：优先公共控制器，其次降级适配器。 */
function dialogApi() { return window.HarmoniaDialogManager || dialogFallback; }

/** 是否处于「已回退的 Legacy 歌词引擎」之外的旧弹窗 / 加入歌单菜单打开状态。 */
function dialogLegacyOrMenuOpen() {
return !!document.querySelector(LEGACY_ACTIVE_SELECTOR) ||
!!(document.getElementById('sidebarItemMenu') && document.getElementById('sidebarItemMenu').classList.contains('show'));
}

/** Esc 是否应由公共窗口控制器处理（旧弹窗/二级菜单优先）。 */
function dialogShouldHandleEscape() {
return !dialogLegacyOrMenuOpen();
}

/** 是否应由窗口做焦点陷阱（灵动岛搜索框与旧弹窗打开时让位）。 */
function dialogCanTrapFocus() {
const active = document.activeElement;
const islandSearchOpen = settingsModalOverlay.classList.contains('active') &&
dynamicIsland.classList.contains('expanded') && dynamicIsland.contains(active);
return !islandSearchOpen && !dialogLegacyOrMenuOpen();
}

/* 旧弹窗（未纳入公共窗口框架）打开时的选择器：它们用 .active 表示打开 */
const LEGACY_ACTIVE_SELECTOR = [
'#posterModalOverlay.active', '#mvModalOverlay.active',
'#lyricsPanelOverlay.active', '#discoveryOverlay.active',
'#playerMoreOverlay.active', '#playerContentOverlay.active'
].join(',');

function openSidebar(trigger) {
return dialogApi().open('playlist', trigger || menuToggle);
}
function closeSidebar(reason) {
return dialogApi().close('playlist', reason || 'programmatic');
}
function openSettingsModal(trigger) {
return dialogApi().open('settings', trigger || settingsToggle);
}
function closeSettingsModal(reason) {
return dialogApi().close('settings', reason || 'programmatic');
}

function initPlaylist() {
currentActivePlaylist = getActivePlaylistArray();
renderPlaylist();
updatePlaylistOrder();
}
function getActivePlaylistArray() {
if (currentTab === 'playlist') {
if (activeSession) return activeSession.tracks;
return playlist;
}
if (currentTab === 'favorites') return favorites;
if (currentTab === 'history') return history;
if (currentTab === 'myplaylists' && activePlaylistId && playlists[activePlaylistId]) {
return playlists[activePlaylistId].tracks;
}
return [];
}
function updateSidebarIndexCache() {
sidebarIndexCache.playlist = new Map(playlist.map((item, index) => [item.id, index]));
sidebarIndexCache.favorites = new Map(favorites.map((item, index) => [item.id, index]));
sidebarIndexCache.history = new Map(history.map((item, index) => [item.id, index]));
}
function getSidebarSourceListByTab(tab = currentTab) {
if (tab === 'favorites') return favorites;
if (tab === 'history') return history;
return playlist;
}
function getSidebarIndexMapByTab(tab = currentTab) {
const sourceList = getSidebarSourceListByTab(tab);
const cache = sidebarIndexCache[tab];
if (!cache || cache.size !== sourceList.length) {
updateSidebarIndexCache();
}
return sidebarIndexCache[tab] || new Map();
}
function syncPlaylistSelectionUi() {
const visibleItems = Array.from(playlistItems.querySelectorAll('.sidebar-item'));
const checkedCount = visibleItems.reduce((count, item) => {
const id = item.dataset.id;
const checkbox = item.querySelector('.playlist-checkbox');
const checked = !!id && playlistSelected.has(id);
item.classList.toggle('selected-for-remove', checked);
if (checkbox) checkbox.checked = checked;
return count + (checked ? 1 : 0);
}, 0);
const selectAllCheckbox = playlistItems.querySelector('#selectAllPlaylistCheckbox');
if (selectAllCheckbox) {
selectAllCheckbox.checked = visibleItems.length > 0 && checkedCount === visibleItems.length;
selectAllCheckbox.indeterminate = checkedCount > 0 && checkedCount < visibleItems.length;
}
const selectedHint = playlistItems.querySelector('#selectedCountHint');
if (selectedHint) {
selectedHint.textContent = playlistSelected.size > 0 ? `已选 ${playlistSelected.size} 首` : '点击歌曲进行选择';
}
}
function togglePlaylistSelection(id, checked = null) {
if (!id) return;
const shouldSelect = checked === null ? !playlistSelected.has(id) : checked;
if (shouldSelect) {
playlistSelected.add(id);
} else {
playlistSelected.delete(id);
}
syncPlaylistSelectionUi();
updateBatchRemoveButton();
}
function ensurePlaylistItemsDelegation() {
if (playlistItemsClickBound) return;
playlistItems.addEventListener('click', (e) => {
if (e.target.id === 'selectAllPlaylistCheckbox') {
e.stopPropagation();
if (!isPlaylistDeleteMode || currentTab !== 'playlist') return;
const isChecked = e.target.checked;
playlistItems.querySelectorAll('.sidebar-item').forEach(item => {
const id = item.dataset.id;
if (!id) return;
if (isChecked) {
playlistSelected.add(id);
} else {
playlistSelected.delete(id);
}
});
syncPlaylistSelectionUi();
updateBatchRemoveButton();
return;
}
const sidebarItem = e.target.closest('.sidebar-item');
if (!sidebarItem || !playlistItems.contains(sidebarItem)) return;
if (e.target.closest('.drag-handle')) return;
const actualIndex = parseInt(sidebarItem.dataset.index, 10);
const id = sidebarItem.dataset.id;
if (currentTab === 'playlist' && isPlaylistDeleteMode) {
e.stopPropagation();
togglePlaylistSelection(id);
return;
}
if (e.target.closest('.remove-from-playlist')) {
e.stopPropagation();
if (actualIndex !== -1) {
if (currentTab === 'playlist') {
removeFromPlaylist(actualIndex);
} else if (currentTab === 'favorites') {
removeFromFavorites(actualIndex);
} else if (currentTab === 'history') {
removeFromHistory(actualIndex);
}
}
return;
}
if (currentTab === 'playlist') {
if (actualIndex !== -1) {
playFromPlaylist(actualIndex);
return;
}
const sourceItem = getSidebarSourceListByTab('playlist').find(track => track.id === id);
if (sourceItem) {
addToPlaylist(sourceItem);
const newIndex = playlist.findIndex(track => track.id === id);
if (newIndex !== -1) playFromPlaylist(newIndex);
}
return;
}
const sourceList = getSidebarSourceListByTab(currentTab);
const sourceItem = (actualIndex >= 0 && actualIndex < sourceList.length)
? sourceList[actualIndex]
: sourceList.find(track => track.id === id);
if (sourceItem) {
playTrackFromItem(sourceItem);
}
});
playlistItemsClickBound = true;
}
/* 筛选按钮显隐：当前列表为单一音源（如酷狗歌单会话）时筛选无意义，隐藏；混合/空列表时显示 */
function updateSourceFilterVisibility() {
const filterRow = document.querySelector('.sidebar-source-filter-controls');
if (!filterRow) return;
/* 我的歌单视图由 tab 切换逻辑统一隐藏 */
if (currentTab === 'myplaylists') {
filterRow.style.display = 'none';
return;
}
const items = getActivePlaylistArray();
let show = true;
if (Array.isArray(items) && items.length > 0) {
const sources = new Set();
items.forEach(t => sources.add(getSongSource(t)));
show = sources.size > 1;
}
filterRow.style.display = show ? '' : 'none';
}
function renderPlaylist() {
ensurePlaylistItemsDelegation();
updateSidebarIndexCache();
/* 会话返回条不在这里渲染：它已移到 #playlistSessionSlot（滚动容器之外），
   由 renderSessionBar() 负责。此处只重绘列表。 */
renderSessionBar();
playlistItems.innerHTML = '';
_cachedSidebarFill = null;
let items = getActivePlaylistArray().slice(); /* 副本排序：旧实现原地 sort 会永久改写底层队列顺序 */
updateSourceFilterVisibility();
const sourceIndexMap = getSidebarIndexMapByTab(currentTab);
if (sidebarSearchQuery) {
items = items.filter(item => {
const name = (item.name || '').toLowerCase();
const artist = Array.isArray(item.artist)
? item.artist.join(' ').toLowerCase()
: (item.artist || '').toLowerCase();
return name.includes(sidebarSearchQuery) || artist.includes(sidebarSearchQuery);
});
}
if (sidebarSourceFilter) {
items = items.filter(item => getSongSource(item) === sidebarSourceFilter);
}
if (sidebarSortMode === 'az') {
items.sort((a, b) => (a.name || '').toLowerCase().localeCompare((b.name || '').toLowerCase()));
if (currentTab === 'playlist' && !sidebarSearchQuery && !sidebarSourceFilter) {
playlistOrder = items.map(item => item.id);
}
} else if (sidebarSortMode === 'za') {
items.sort((a, b) => (b.name || '').toLowerCase().localeCompare((a.name || '').toLowerCase()));
if (currentTab === 'playlist' && !sidebarSearchQuery && !sidebarSourceFilter) {
playlistOrder = items.map(item => item.id);
}
} else if (sidebarSortMode === 'custom') {
const listKey = currentTab;
/* 歌单会话视图：队列顺序即会话顺序，不按 customOrder 重排展示 */
if (!(activeSession && listKey === 'playlist') && Array.isArray(customOrder[listKey]) && customOrder[listKey].length) {
const orderMap = new Map(customOrder[listKey].map((id, index) => [String(id), index]));
items.sort((a, b) => (orderMap.get(String(a.id)) ?? Number.MAX_SAFE_INTEGER) - (orderMap.get(String(b.id)) ?? Number.MAX_SAFE_INTEGER));
}
if (currentTab === 'playlist' && !sidebarSearchQuery && !sidebarSourceFilter) {
playlistOrder = items.map(item => item.id);
}
}
if (items.length === 0) {
const emptyMsg = document.createElement('div');
emptyMsg.style.cssText = 'padding:15px;color:var(--text-muted-dark);text-align:center;font-style:italic;';
emptyMsg.textContent = sidebarSearchQuery
? '未找到相关歌曲'
: (currentTab === 'favorites' ? '收藏列表为空' : currentTab === 'history' ? '暂无播放历史' : '播放列表为空');
playlistItems.appendChild(emptyMsg);
if (currentTab === 'playlist') {
playlistSelected.clear();
updateBatchRemoveButton();
}
return;
}
const fragment = document.createDocumentFragment();
const isPlaylistTab = currentTab === 'playlist';
/* 会话返回条不在这里渲染：它已移到 #playlistSessionSlot（滚动容器之外），
   由 renderSessionBar() 负责。此处只重绘列表。 */
if (isPlaylistTab && isPlaylistDeleteMode) {
const selectAllRow = document.createElement('div');
selectAllRow.style.cssText = 'display:flex;align-items:center;gap:8px;padding:6px 12px 8px;margin-bottom:2px;';
const selectAllLabel = document.createElement('label');
selectAllLabel.style.cssText = 'display:flex;align-items:center;gap:6px;cursor:pointer;font-size:12px;color:rgba(255,255,255,0.4);';
const selectAllCheckbox = document.createElement('input');
selectAllCheckbox.type = 'checkbox';
selectAllCheckbox.className = 'playlist-checkbox';
selectAllCheckbox.id = 'selectAllPlaylistCheckbox';
selectAllLabel.appendChild(selectAllCheckbox);
selectAllLabel.appendChild(document.createTextNode('全选'));
selectAllRow.appendChild(selectAllLabel);
const selectedHint = document.createElement('span');
selectedHint.style.cssText = 'margin-left:auto;font-size:11px;color:rgba(255,255,255,0.3);';
selectedHint.id = 'selectedCountHint';
selectedHint.textContent = playlistSelected.size > 0 ? `已选 ${playlistSelected.size} 首` : '点击歌曲进行选择';
selectAllRow.appendChild(selectedHint);
fragment.appendChild(selectAllRow);
}
const _isSessionView = !!(activeSession && isPlaylistTab);
items.forEach((item, displayIndex) => {
const actualIndex = _isSessionView ? displayIndex : (sourceIndexMap.get(item.id) ?? -1);
const d = document.createElement('div');
d.className = 'sidebar-item';
if (sidebarSortMode === 'custom') {
d.classList.add('draggable-item');
d.draggable = true;
}
d.dataset.index = actualIndex;
d.dataset.id = item.id;
d.dataset.displayIndex = displayIndex;
if (currentPlayingId && item.id === currentPlayingId && isPlaylistTab) {
d.classList.add('active');
}
const artists = toArtistText(item.artist);
const sourceBadge = getSourceBadgeHtml(item);
const extra = currentTab === 'history'
? `<div class="sidebar-item-time" style="font-size:11px;color:rgba(255,255,255,0.25);margin-top:3px;">${formatDate(item.timestamp)}</div>`
: '';
const dragHandle = sidebarSortMode === 'custom'
? '<div class="drag-handle"><i class="fas fa-grip-vertical"></i></div>'
: '';
const isActive = currentPlayingId && item.id === currentPlayingId && isPlaylistTab;
const playingIndicator = isActive
? '<div class="playing-indicator"><div class="eq-bar"></div><div class="eq-bar"></div><div class="eq-bar"></div><div class="eq-bar"></div></div>'
: '<div class="playing-indicator"><div class="eq-bar"></div><div class="eq-bar"></div><div class="eq-bar"></div><div class="eq-bar"></div></div>';
const progressBar = isActive
? '<div class="sidebar-item-progress"><div class="sidebar-item-progress-fill" id="sidebarItemProgressFill" style="width:0%"></div></div>'
: '';
const checkboxHtml = isPlaylistTab && isPlaylistDeleteMode
? `<input type="checkbox" class="playlist-checkbox" ${playlistSelected.has(item.id) ? 'checked' : ''} tabindex="-1" />`
: '';
d.innerHTML = `
${dragHandle}
${checkboxHtml}
${playingIndicator}
<div class="sidebar-item-info">
<div class="sidebar-item-title-row">
<div class="sidebar-item-title">${escapeHtml(item.name || '未知歌曲')}</div>
${sourceBadge}
</div>
<div class="sidebar-item-artist">${escapeHtml(artists)}</div>
${progressBar}
${extra}
</div>
<button class="remove-from-playlist" data-id="${escapeHtml(String(item.id))}">×</button>
`;
fragment.appendChild(d);
});
playlistItems.appendChild(fragment);
_cachedSidebarFill = playlistItems.querySelector('#sidebarItemProgressFill');
syncPlaylistSelectionUi();
updateBatchRemoveButton();
}
/* 同步 customOrder 与当前列表：移除已删除歌曲、追加新增歌曲（保持原相对顺序） */
function syncCustomOrderWithList(listKey, currentList) {
if (!Array.isArray(currentList)) currentList = [];
const currentIds = currentList.map(item => String(item.id));
if (!Array.isArray(customOrder[listKey]) || !customOrder[listKey].length) {
customOrder[listKey] = currentIds;
return;
}
/* 统一 String id 比较：数字/字符串 id 混用时旧实现会把已保存顺序整体滤空 */
const idSet = new Set(currentIds);
const synced = customOrder[listKey].map(id => String(id)).filter(id => idSet.has(id));
const inOrder = new Set(synced);
currentIds.forEach(id => { if (!inOrder.has(id)) synced.push(id); });
customOrder[listKey] = synced;
}
function initDragAndDrop() {
let draggedItem = null;
let draggedIndex = -1;
let dragStartY = 0;
let isTouchDragging = false;
let touchDraggedItem = null;
let activeDraggableItems = [];
/* 触摸拖拽几何缓存：touchmove 里先写 transform 再 getBoundingClientRect()，会让浏览器
   在每次事件中强制同步布局；随后对每个列表项再读一次 rect → 单个 touchmove N+1 次强制回流。
   改为在 touchstart 一次性量好所有项的位置/高度（此后只做纯算术），并把上一轮写入的
   ±5px 视觉提示位移记在 __dragHint 上，使命中判定与改动前逐项等价（测量时机变了，输入值不变）。
   __dragRect/__dragHint 只在拖拽期间存在，结束时清空。 */
let touchDragItems = [];
let touchLastDeltaY = 0;   // 最近一次 touchmove 的位移，供 touchend 复用（免去再读布局）
const cacheTouchDragRects = (items) => {
touchDragItems = items;
items.forEach(item => {
const r = item.getBoundingClientRect();
/* 减去当前已施加的拖拽位移，使缓存 top 恒为「未施加拖拽 transform 的静态布局顶边」。 */
item.__dragRect = { top: r.top - (item.__dragHint || 0), height: r.height };
item.__dragHint = item.__dragHint || 0;
});
};
const ensureTouchDragRects = () => {
/* 仅在缓存失效（未量过，或列表已被重渲染导致节点脱离文档）时补量，避免每帧重复测量 */
if (!touchDragItems.length || !touchDragItems[0].isConnected) {
const fresh = getDraggableItems();
if (fresh.length) activeDraggableItems = fresh;
cacheTouchDragRects(activeDraggableItems.length ? activeDraggableItems : fresh);
}
return touchDragItems;
};
const getDraggableItems = () => Array.from(playlistItems.querySelectorAll('.draggable-item'));
const clearDragState = (items = activeDraggableItems) => {
items.forEach(item => {
item.classList.remove('drag-over', 'dragging');
item.style.transform = '';
delete item.__dragRect;
item.__dragHint = 0;
});
touchDragItems = [];
};
playlistItems.addEventListener('dragstart', handleDragStart);
playlistItems.addEventListener('dragover', handleDragOver);
playlistItems.addEventListener('drop', handleDrop);
playlistItems.addEventListener('dragend', handleDragEnd);
playlistItems.addEventListener('dragenter', handleDragEnter);
playlistItems.addEventListener('dragleave', handleDragLeave);
playlistItems.addEventListener('touchstart', handleTouchStart, { passive: false });
playlistItems.addEventListener('touchmove', handleTouchMove, { passive: false }); /* 旧实现漏注册：移动端触摸拖拽只触发 touchstart，列表不会跟手 */
playlistItems.addEventListener('touchend', handleTouchEnd);
playlistItems.addEventListener('touchcancel', handleTouchEnd);
function resolveTrackFromSidebarItem(sidebarItem) {
if (!sidebarItem) return null;
const id = sidebarItem.dataset.id;
const actualIndex = parseInt(sidebarItem.dataset.index, 10);
const sourceList = getSidebarSourceListByTab(currentTab);
if (actualIndex >= 0 && actualIndex < sourceList.length) return sourceList[actualIndex];
return sourceList.find(t => t.id === id) || null;
}
// 移除右键/长按"加入歌单"菜单，改用按钮触发
function handleDragStart(e) {
if (sidebarSortMode !== 'custom') return;
const item = e.target.closest('.draggable-item');
if (!item) return;
activeDraggableItems = getDraggableItems();
draggedItem = item;
draggedIndex = parseInt(item.dataset.displayIndex, 10);
e.dataTransfer.effectAllowed = 'move';
e.dataTransfer.setData('text/plain', String(draggedIndex));
requestAnimationFrame(() => {
item.classList.add('dragging');
});
}
function handleDragOver(e) {
if (sidebarSortMode !== 'custom' || !draggedItem) return;
e.preventDefault();
e.dataTransfer.dropEffect = 'move';
const targetItem = e.target.closest('.draggable-item');
if (!targetItem || targetItem === draggedItem) return false;
const targetIndex = parseInt(targetItem.dataset.displayIndex, 10);
targetItem.style.transform = draggedIndex < targetIndex ? 'translateY(-5px)' : 'translateY(5px)';
targetItem.classList.add('drag-over');
return false;
}
function handleDrop(e) {
if (sidebarSortMode !== 'custom' || !draggedItem) return;
e.preventDefault();
e.stopPropagation();
const dropTarget = e.target.closest('.draggable-item');
if (!dropTarget || dropTarget === draggedItem) return false;
const dropIndex = parseInt(dropTarget.dataset.displayIndex, 10);
updateCustomOrder(draggedIndex, dropIndex);
clearDragState();
return false;
}
function handleDragEnd() {
if (sidebarSortMode !== 'custom') return;
clearDragState();
draggedItem = null;
draggedIndex = -1;
activeDraggableItems = [];
}
function handleDragEnter(e) {
if (sidebarSortMode !== 'custom' || !draggedItem) return;
const targetItem = e.target.closest('.draggable-item');
if (targetItem && targetItem !== draggedItem) {
targetItem.classList.add('drag-over');
}
}
function handleDragLeave(e) {
if (sidebarSortMode !== 'custom') return;
const targetItem = e.target.closest('.draggable-item');
if (targetItem && targetItem !== draggedItem) {
targetItem.classList.remove('drag-over');
targetItem.style.transform = '';
}
}
function handleTouchStart(e) {
if (sidebarSortMode !== 'custom') return;
const handle = e.target.closest('.drag-handle');
if (!handle) return; // 必须触碰拖拽手柄才能拖动，防止影响正常滑动列表
const item = e.target.closest('.draggable-item');
if (!item) return;
activeDraggableItems = getDraggableItems();
const touch = e.touches[0];
e.preventDefault();
touchDraggedItem = item;
dragStartY = touch.clientY;
touchLastDeltaY = 0;
draggedIndex = parseInt(item.dataset.displayIndex, 10);
isTouchDragging = true;
/* 一次性量好全部项的几何（此时未写入任何 transform，测量值即静态布局真值） */
cacheTouchDragRects(activeDraggableItems);
touchDraggedItem.classList.add('dragging');
touchDraggedItem.style.transform = 'translateY(0)';
}
function handleTouchMove(e) {
if (!isTouchDragging || !touchDraggedItem) return;
e.preventDefault();
const touch = e.touches[0];
const deltaY = touch.clientY - dragStartY;
touchLastDeltaY = deltaY;
touchDraggedItem.style.transform = `translateY(${deltaY}px)`;
const items = ensureTouchDragRects();
const dragRect = touchDraggedItem.__dragRect;
if (!dragRect) return;
/* 全程零布局读取：被拖项中心 = 缓存 top + 当前位移 + 高度/2（translateY 只平移不改高度）。 */
const currentCenterY = dragRect.top + deltaY + dragRect.height / 2;
items.forEach(item => {
if (item === touchDraggedItem) return;
const itemRect = item.__dragRect;
if (!itemRect) return;
/* 目标项中心需叠加上一轮写入的 ±5px 提示位移（原实现写提示后才测量下一项）。 */
const itemCenterY = itemRect.top + (item.__dragHint || 0) + itemRect.height / 2;
if (Math.abs(currentCenterY - itemCenterY) < itemRect.height / 2) {
const targetIndex = parseInt(item.dataset.displayIndex, 10);
item.classList.add('drag-over');
const hint = draggedIndex < targetIndex ? -5 : 5;
item.style.transform = `translateY(${hint}px)`;
item.__dragHint = hint;
} else {
item.classList.remove('drag-over');
item.style.transform = '';
item.__dragHint = 0;
}
});
}
function handleTouchEnd(e) {
if (!isTouchDragging || !touchDraggedItem) return;
e.preventDefault();
const items = ensureTouchDragRects();
const dragRect = touchDraggedItem.__dragRect;
let dropIndex = draggedIndex;
if (dragRect) {
const currentCenterY = dragRect.top + touchLastDeltaY + dragRect.height / 2;
for (const item of items) {
if (item === touchDraggedItem) continue;
const itemRect = item.__dragRect;
if (!itemRect) continue;
const itemCenterY = itemRect.top + (item.__dragHint || 0) + itemRect.height / 2;
if (Math.abs(currentCenterY - itemCenterY) < itemRect.height / 2) {
dropIndex = parseInt(item.dataset.displayIndex, 10);
break;
}
}
}
if (dropIndex !== draggedIndex) {
updateCustomOrder(draggedIndex, dropIndex);
}
clearDragState(items);
isTouchDragging = false;
touchDraggedItem = null;
draggedIndex = -1;
activeDraggableItems = [];
}
function updateCustomOrder(fromIndex, toIndex) {
const listKey = currentTab;
const currentList = getActivePlaylistArray();
/* 歌单会话：只重排会话队列，不污染用户播放列表与 customOrder */
if (activeSession && listKey === 'playlist') {
if (fromIndex < 0 || toIndex < 0 || fromIndex >= activeSession.tracks.length || toIndex >= activeSession.tracks.length) {
return;
}
const moved = activeSession.tracks[fromIndex];
activeSession.tracks.splice(fromIndex, 1);
activeSession.tracks.splice(toIndex, 0, moved);
updatePlaylistOrder();
renderPlaylist();
showError('顺序已更新', 1000);
return;
}
/* 拖动前同步 customOrder 与当前列表，保证 displayIndex 与 customOrder 索引一致 */
syncCustomOrderWithList(listKey, currentList);
const order = customOrder[listKey];
if (fromIndex < 0 || fromIndex >= order.length || toIndex < 0 || toIndex >= order.length) {
return;
}
const movedId = order[fromIndex];
order.splice(fromIndex, 1);
order.splice(toIndex, 0, movedId);
localStorage.setItem('musicPlayerCustomOrder', JSON.stringify(customOrder));
reorderActualList(listKey, order);
if (currentPlayingId && currentTab === 'playlist') {
const newIndex = playlist.findIndex(item => item.id === currentPlayingId);
if (newIndex !== -1) {
currentPlaylistIdx = newIndex;
}
}
updatePlaylistOrder();
renderPlaylist();
showError('顺序已更新', 1000);
}
function reorderActualList(listKey, newOrder) {
const orderMap = new Map(newOrder.map((id, index) => [String(id), index]));
const sortByOrder = (a, b) => {
const oa = orderMap.get(String(a.id));
const ob = orderMap.get(String(b.id));
if (oa === undefined && ob === undefined) return 0;
if (oa === undefined) return 1; // customOrder 中缺失的歌曲排到后面，保持原相对顺序
if (ob === undefined) return -1;
return oa - ob;
};
if (listKey === 'playlist') {
playlist.sort(sortByOrder);
savePlaylist();
updatePlaylistOrder();
} else if (listKey === 'favorites') {
favorites.sort(sortByOrder);
saveFavorites();
} else if (listKey === 'history') {
history.sort(sortByOrder);
saveHistory();
}
}
}
function formatDate(ts) {
const d = new Date(ts);
return `${d.toLocaleDateString()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function savePlaylist() {
localStorage.setItem('musicPlaylist', JSON.stringify(playlist));
updatePlaylistOrder();
}
function saveFavorites() {
localStorage.setItem('musicFavorites', JSON.stringify(favorites));
}
function saveHistory() {
localStorage.setItem('musicHistory', JSON.stringify(history));
}
function addToPlaylist(track) {
const normalizedTrack = normalizeTrack(track, currentSettings.source);
const exists = playlist.some(x => x.id === normalizedTrack.id && getSongSource(x) === getSongSource(normalizedTrack));
if (!exists) {
playlist.push(normalizedTrack);
savePlaylist();
if (currentTab === 'playlist') renderPlaylist();
showError('已添加到播放列表', 1500);
} else {
showError('歌曲已在播放列表中', 1500);
}
}
function addToFavorites(track) {
const normalizedTrack = normalizeTrack(track, currentSettings.source);
const exists = favorites.some(x => x.id === normalizedTrack.id && getSongSource(x) === getSongSource(normalizedTrack));
if (!exists) {
favorites.push(normalizedTrack);
saveFavorites();
if (currentTab === 'favorites') renderPlaylist();
showError('已添加到收藏', 1500);
return true;
} else {
showError('歌曲已在收藏列表中', 1500);
return false;
}
}
function addToHistory(track) {
const normalizedTrack = normalizeTrack(track, currentSettings.source);
const existingIdx = history.findIndex(x => x.id === normalizedTrack.id && getSongSource(x) === getSongSource(normalizedTrack));
if (existingIdx !== -1) {
history.splice(existingIdx, 1);
}
history.unshift({
...normalizedTrack,
timestamp: Date.now()
});
if (history.length > 50) history.pop();
saveHistory();
if (currentTab === 'history') renderPlaylist();
}
function removeFromFavorites(index) {
favorites.splice(index, 1);
saveFavorites();
renderPlaylist();
}
function removeFromHistory(index) {
history.splice(index, 1);
saveHistory();
renderPlaylist();
}
function removeFromPlaylist(index) {
const songToRemove = playlist[index];
if (songToRemove?.id) {
playlistSelected.delete(songToRemove.id);
}
if (currentPlaylistIdx === index) {
audioPlayer.pause();
currentPlaylistIdx = -1;
isPlaying = false;
updatePageTitle();
} else if (currentPlaylistIdx > index) {
currentPlaylistIdx--;
}
playlist.splice(index, 1);
savePlaylist();
renderPlaylist();
}
function updateBatchRemoveButton() {
if (!clearPlaylist) return;
const count = playlistSelected.size;
if (currentTab !== 'playlist') {
clearPlaylist.innerHTML = '<i class="fas fa-trash"></i> 清空列表';
clearPlaylist.disabled = false;
clearPlaylist.classList.remove('has-selection');
return;
}
if (!isPlaylistDeleteMode) {
clearPlaylist.innerHTML = '<i class="fas fa-trash"></i> 移除歌曲';
clearPlaylist.disabled = playlist.length === 0;
clearPlaylist.classList.remove('has-selection');
return;
}
if (count > 0) {
clearPlaylist.innerHTML = `<i class="fas fa-trash"></i> 移除选中 (${count})`;
clearPlaylist.disabled = false;
clearPlaylist.classList.add('has-selection');
} else {
clearPlaylist.innerHTML = '<i class="fas fa-times"></i> 退出移除';
clearPlaylist.disabled = false;
clearPlaylist.classList.remove('has-selection');
}
}
function enterPlaylistDeleteMode() {
if (currentTab !== 'playlist' || playlist.length === 0) return;
isPlaylistDeleteMode = true;
playlistSelected.clear();
renderPlaylist();
showError('已进入移除模式，点击歌曲即可选择', 1800);
}
function exitPlaylistDeleteMode() {
isPlaylistDeleteMode = false;
playlistSelected.clear();
renderPlaylist();
}
const playlistsEmpty = document.getElementById('playlistsEmpty');
const playlistsTitle = document.getElementById('playlistsTitle');
function formatRelative(ts) {
if (!ts) return '';
const diff = Date.now() - ts;
if (diff < 60_000) return '刚刚';
if (diff < 3600_000) return Math.floor(diff / 60_000) + ' 分钟前';
if (diff < 86400_000) return Math.floor(diff / 3600_000) + ' 小时前';
return Math.floor(diff / 86400_000) + ' 天前';
}
function renderPlaylists() {
if (!playlistsGrid) return;
/* 歌单视图内搜索：按歌单名称过滤 */
const sq = (sidebarSearchQuery || '').toLowerCase();
const ids = Object.keys(playlists).filter(id => !sq || String(playlists[id]?.name || '').toLowerCase().includes(sq));
if (playlistsTitle) playlistsTitle.textContent = `我的歌单 · ${ids.length}`;
const lastSyncEl = document.getElementById('playlistsLastSync');
if (lastSyncEl) {
const lastSyncTs = Number(localStorage.getItem('kugouPlaylistsLastSync') || 0);
lastSyncEl.textContent = lastSyncTs ? '上次同步 ' + formatRelative(lastSyncTs) : '';
}
const emptySyncBtn = document.getElementById('emptySyncBtn');
if (ids.length === 0) {
playlistsGrid.style.display = 'none';
if (playlistsEmpty) {
/* 区分搜索无结果与真实无歌单 */
const emptyText = document.getElementById('playlistsEmptyText');
if (emptyText) {
emptyText.innerHTML = sq
? '未找到匹配「' + escapeHtml(sidebarSearchQuery) + '」的歌单'
: '还没有任何歌单<br/>登录酷狗账号同步你的歌单，或导入歌单文件';
}
if (emptySyncBtn) emptySyncBtn.style.display = (kugouToken && !sq) ? 'inline-flex' : 'none';
playlistsEmpty.style.display = 'flex';
}
return;
}
playlistsGrid.style.display = 'grid';
if (emptySyncBtn) emptySyncBtn.style.display = 'none';
if (playlistsEmpty) playlistsEmpty.style.display = 'none';
const sorted = ids
.map(id => playlists[id])
.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
let html = '';
sorted.forEach(pl => {
const count = pl.tracks.length;
const countText = count === 0 ? '暂无歌曲' : count + ' 首';
const gridClass = pl.cover.length > 0 ? 'playlist-card-cover-grid-1' : '';
const covers = pl.cover.length > 0
? `<img src="${escapeHtml(pl.cover[0])}" alt="" loading="lazy" onerror="this.style.visibility='hidden'" style="min-height:1px">`
: '<div class="playlist-card-cover-placeholder"><i class="fas fa-music"></i></div>';
const isKugou = pl.source === 'kugou';
html += `
<div class="playlist-card${isKugou ? ' is-kugou' : ''}" data-pl-id="${escapeHtml(pl.id)}">
<button class="playlist-card-remove" data-pl-id="${escapeHtml(pl.id)}" title="${isKugou ? '从列表移除（不删除酷狗端歌单）' : '删除歌单'}"><i class="fas fa-times"></i></button>
<div class="playlist-card-cover ${gridClass}">${covers}</div>
<div class="playlist-card-name" title="${escapeHtml(pl.name)}">${escapeHtml(pl.name)}</div>
<div class="playlist-card-count">${countText}</div>
</div>`;
});
playlistsGrid.innerHTML = html;
playlistsGrid.querySelectorAll('.playlist-card').forEach(card => {
card.addEventListener('click', (e) => {
if (e.target.closest('.playlist-card-remove')) return;
const id = card.dataset.plId;
openPlaylistDetail(id);
});
});
playlistsGrid.querySelectorAll('.playlist-card-remove').forEach(btn => {
btn.addEventListener('click', (e) => {
e.stopPropagation();
const id = btn.dataset.plId;
const pl = playlists[id];
const name = pl ? pl.name : '该歌单';
const isKugou = pl && pl.source === 'kugou';
const msg = isKugou
? `确定从本地列表移除「${name}」吗？\n\n这不会删除酷狗端的歌单，下次同步会重新出现。`
: `确定删除歌单「${name}」吗？此操作不可撤销。`;
if (confirm(msg)) {
deletePlaylist(id);
if (activePlaylistId === id) {
activePlaylistId = null;
sidebarContent.classList.remove('playlist-detail-mode');
sidebarContent.classList.add('playlists-mode');
}
renderPlaylists();
showError(isKugou ? '已从本地列表移除' : '歌单已删除', 1500);
}
});
});
}
function openPlaylistDetail(id) {
const pl = playlists[id];
if (!pl) return;
activePlaylistId = id;
sidebarContent.classList.remove('playlists-mode');
sidebarContent.classList.add('playlist-detail-mode');
/* 从已滚动的「我的歌单」网格进入详情时，.sidebar-content 的 scrollTop 会被原样带过去，
   实测 500 → 详情头部 top = −285px，一进去就已滚出视野。显式归零。 */
sidebarContent.scrollTop = 0;
renderPlaylistDetail();
}
function renderPlaylistDetail() {
const pl = playlists[activePlaylistId];
if (!pl) return;
const isKugou = pl.source === 'kugou';
const nameEl = document.getElementById('playlistDetailName');
const countEl = document.getElementById('playlistDetailCount');
const list = document.getElementById('playlistTrackList');
const empty = document.getElementById('playlistTrackEmpty');
if (nameEl) nameEl.textContent = pl.name;
if (nameEl) nameEl.title = pl.description ? pl.name + ' — ' + pl.description : pl.name;
if (countEl) countEl.textContent = pl.tracks.length === 0 ? '暂无歌曲' : pl.tracks.length + ' 首';
const playAllBtn = document.getElementById('playPlaylistBtn');
if (playAllBtn) {
playAllBtn.style.display = '';
playAllBtn.innerHTML = '<i class="fas fa-play"></i> 播放全部';
}
if (pl.tracks.length === 0) {
list.innerHTML = '';
if (empty) empty.style.display = 'flex';
return;
}
if (empty) empty.style.display = 'none';
let html = '';
pl.tracks.forEach((t, i) => {
const isActive = currentPlayingId && t.id === currentPlayingId;
const artists = Array.isArray(t.artist) ? t.artist.join(' / ') : (t.artist || '未知歌手');
const fileId = t.fileId || t.fileid || '';
// 酷狗歌单：只有拿到有效的 fileid 才显示移除按钮
const canRemove = !isKugou || fileId;
const actionHtml = canRemove ? `<div class="playlist-track-action">
<button class="pt-action-btn remove" title="${isKugou ? '从酷狗歌单移除' : '从歌单移除'}" data-fileid="${escapeHtml(fileId)}"><i class="fas fa-times"></i></button>
</div>` : '';
html += `
<div class="playlist-track${isActive ? ' playing' : ''}" data-track-index="${i}">
<img class="playlist-track-cover" src="${escapeHtml(t.pic_id || t.cover || '')}" alt="" loading="lazy"
onerror="this.style.visibility='hidden'" onload="this.style.visibility='visible'">
<div class="playlist-track-info">
<div class="playlist-track-name">${escapeHtml(t.name || '未知歌曲')}</div>
<div class="playlist-track-artist">${escapeHtml(artists)}</div>
</div>
${actionHtml}
</div>`;
});
list.innerHTML = html;
list.querySelectorAll('.playlist-track').forEach(row => {
row.addEventListener('click', (e) => {
if (e.target.closest('.pt-action-btn')) return;
const idx = parseInt(row.dataset.trackIndex, 10);
if (isNaN(idx)) return;
playPlaylistAsSession(pl.name, pl.tracks, pl.source || 'netease', idx);
});
});
// 移除按钮：本地歌单直接操作，酷狗歌单调 API
list.querySelectorAll('.pt-action-btn.remove').forEach(btn => {
btn.addEventListener('click', async (e) => {
e.stopPropagation();
const row = btn.closest('.playlist-track');
const idx = parseInt(row.dataset.trackIndex, 10);
if (isNaN(idx)) return;
if (isKugou) {
// 酷狗歌单：调用远程 API 删除
const fileid = btn.dataset.fileid;
const listid = pl.kugouInfo?.listid;
if (!listid || !fileid) {
showError('缺少歌单 ID 或歌曲 fileid（请尝试重新同步歌单）', 2500);
return;
}
btn.disabled = true;
btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
try {
await removeTracksFromKugouPlaylist(listid, fileid);
// 从本地缓存也移除
pl.tracks.splice(idx, 1);
updatePlaylistCover(pl);
pl.updatedAt = Date.now ? Date.now() : 0;
savePlaylists();
renderPlaylistDetail();
renderPlaylists(); // 同步更新我的歌单列表
showDynamicIslandToast('已从酷狗歌单移除', 1500);
} catch (err) {
console.error('[removeFromKugouPlaylist]', err);
btn.disabled = false;
btn.innerHTML = '<i class="fas fa-times"></i>';
showError('移除失败：' + (err.message || '未知错误'), 2500);
}
} else {
// 本地歌单：直接操作
removeTrackFromPlaylist(pl.id, idx);
renderPlaylistDetail();
renderPlaylists(); // 同步更新我的歌单列表
showError('已从歌单移除', 1200);
}
}); // end addEventListener
}); // end forEach
} // end renderPlaylistDetail
function promptCreatePlaylist() {
const name = prompt('请输入歌单名称：', '我的歌单');
if (name === null) return;
const trimmed = name.trim();
if (!trimmed) {
showError('歌单名称不能为空', 1500);
return;
}
const pl = createPlaylist(trimmed);
renderPlaylists();
openPlaylistDetail(pl.id);
showError(`已创建「${pl.name}」`, 1500);
}
function showAddToPlaylistMenu(track, anchorEl) {
sidebarItemMenuTarget = track;
const menu = document.getElementById('sidebarItemMenu');
const backdrop = document.getElementById('simBackdrop');
if (!menu || !backdrop) return;
const ids = Object.keys(playlists);
let rows = '';
ids.forEach(id => {
const pl = playlists[id];
const hasDup = pl.tracks.some(t => t.id === track.id && getSongSource(t) === getSongSource(track));
rows += `<div class="sim-row${hasDup ? ' disabled' : ''}" data-pl-id="${escapeHtml(id)}">
<i class="fas fa-list"></i> ${escapeHtml(pl.name)}${hasDup ? ' · 已存在' : ''}
</div>`;
});
menu.innerHTML = `
<div class="sim-row-header">加入歌单</div>
${rows}
`;
const rect = anchorEl ? anchorEl.getBoundingClientRect() : null;
menu.style.visibility = 'hidden';
menu.style.display = 'block';
const menuRect = menu.getBoundingClientRect();
let top, left;
if (rect) {
top = Math.min(window.innerHeight - menuRect.height - 8, rect.bottom + 6);
left = Math.min(window.innerWidth - menuRect.width - 8, Math.max(8, rect.left));
} else {
top = (window.innerHeight - menuRect.height) / 2;
left = (window.innerWidth - menuRect.width) / 2;
}
menu.style.top = top + 'px';
menu.style.left = left + 'px';
menu.style.visibility = 'visible';
menu.classList.add('show');
backdrop.classList.add('show');
menu.querySelectorAll('.sim-row[data-pl-id]').forEach(row => {
row.addEventListener('click', async () => {
if (row.classList.contains('disabled')) return;
const id = row.dataset.plId;
const pl = playlists[id];
const track = sidebarItemMenuTarget;

// 酷狗歌单：调用远程 API
if (pl.source === 'kugou') {
const listid = pl.kugouInfo?.listid;
const hash = track.hash || track.id;
const data = `${track.name || '未知歌曲'}|${hash}`;
row.classList.add('loading');
row.innerHTML = '<i class="fas fa-spinner fa-spin"></i> ' + escapeHtml(pl.name);
try {
await addTracksToKugouPlaylist(listid, data);
// 同步更新本地缓存
addTrackToPlaylist(id, track);
// 重置 loading 状态
row.classList.remove('loading');
row.innerHTML = '<i class="fas fa-list"></i> ' + escapeHtml(pl.name);
closeSidebarItemMenu();
showDynamicIslandToast(`已加入「${pl.name}」`, 1500);
// 同步更新我的歌单界面
renderPlaylists();
if (activePlaylistId === id) renderPlaylistDetail();
updatePlaylistMenuBtns();
} catch (err) {
console.error('[addToKugouPlaylist]', err);
row.classList.remove('loading');
row.innerHTML = '<i class="fas fa-list"></i> ' + escapeHtml(pl.name);
showError('添加失败：' + (err.message || '未知错误'), 2500);
}
} else {
// 本地歌单
const added = addTrackToPlaylist(id, track);
// 重置 loading 状态（如有）
row.classList.remove('loading');
row.innerHTML = '<i class="fas fa-list"></i> ' + escapeHtml(pl.name);
closeSidebarItemMenu();
if (added) {
showDynamicIslandToast(`已加入「${pl.name}」`, 1500);
// 同步更新我的歌单界面
renderPlaylists();
if (activePlaylistId === id) renderPlaylistDetail();
updatePlaylistMenuBtns();
} else {
showError('歌曲已在该歌单中', 1500);
}
}
});
});
}
function closeSidebarItemMenu() {
const menu = document.getElementById('sidebarItemMenu');
const backdrop = document.getElementById('simBackdrop');
if (menu) { menu.classList.remove('show'); menu.style.display = ''; menu.style.visibility = ''; }
if (backdrop) backdrop.classList.remove('show');
sidebarItemMenuTarget = null;
}
document.getElementById('simBackdrop').addEventListener('click', closeSidebarItemMenu);
const syncKugouBtn = document.getElementById('syncKugouPlaylistsBtn');
if (syncKugouBtn) syncKugouBtn.addEventListener('click', () => syncKugouPlaylists(true));
const emptySyncBtn = document.getElementById('emptySyncBtn');
if (emptySyncBtn) emptySyncBtn.addEventListener('click', () => syncKugouPlaylists(true));
document.getElementById('backToPlaylists').addEventListener('click', () => {
activePlaylistId = null;
sidebarContent.classList.remove('playlist-detail-mode');
sidebarContent.classList.add('playlists-mode');
renderPlaylists();
});
document.getElementById('playPlaylistBtn').addEventListener('click', () => {
const pl = playlists[activePlaylistId];
if (!pl || pl.tracks.length === 0) {
showError('歌单为空', 1500);
return;
}
playPlaylistAsSession(pl.name, pl.tracks, pl.source || 'netease', 0);
});
function batchRemoveSelectedSongs() {
if (currentTab !== 'playlist' || playlistSelected.size === 0) return;
const count = playlistSelected.size;
const idsToRemove = new Set(playlistSelected);
const overlay = document.createElement('div');
overlay.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.7);display:flex;align-items:center;justify-content:center;z-index:2000;';
const dialog = document.createElement('div');
dialog.style.cssText = 'background:var(--card-bg-dark);border:1px solid var(--border-dark);border-radius:20px;padding:28px 24px 20px;max-width:380px;width:90%;text-align:center;display:flex;flex-direction:column;gap:16px;';
dialog.innerHTML = `
<div style="font-size:40px;color:var(--primary-color);margin-bottom:4px;"><i class="fas fa-exclamation-triangle"></i></div>
<div style="font-size:17px;font-weight:600;color:var(--text-dark);">确认移除</div>
<div style="font-size:14px;color:var(--text-muted-dark);line-height:1.6;">确定要移除选中的 <strong style="color:var(--primary-color);">${count}</strong> 首歌曲吗？<br><span style="font-size:12px;">此操作不可撤销</span></div>
<div style="display:flex;gap:10px;margin-top:4px;">
<button class="confirm-cancel-btn" style="flex:1;padding:12px;border-radius:12px;border:none;cursor:pointer;font-size:14px;font-weight:500;background:rgba(255,255,255,0.08);color:var(--text-dark);transition:all 0.15s;">取消</button>
<button class="confirm-ok-btn" style="flex:1;padding:12px;border-radius:12px;border:none;cursor:pointer;font-size:14px;font-weight:600;background:var(--primary-gradient);color:white;transition:all 0.15s;">确定移除</button>
</div>
`;
overlay.appendChild(dialog);
document.body.appendChild(overlay);
const closeDialog = () => {
overlay.style.opacity = '0';
overlay.style.transition = 'opacity 0.2s';
setTimeout(() => overlay.remove(), 200);
};
overlay.addEventListener('click', (e) => {
if (e.target === overlay) closeDialog();
});
dialog.querySelector('.confirm-cancel-btn').addEventListener('click', closeDialog);
dialog.querySelector('.confirm-ok-btn').addEventListener('click', () => {
closeDialog();
const toRemove = [];
let removedCurrent = false;
for (let i = playlist.length - 1; i >= 0; i--) {
if (idsToRemove.has(playlist[i].id)) {
const isCurrent = currentPlayingId === playlist[i].id;
if (isCurrent) removedCurrent = true;
toRemove.push({ index: i, isCurrent });
playlist.splice(i, 1);
if (currentPlaylistIdx > i) {
currentPlaylistIdx--;
} else if (currentPlaylistIdx === i) {
currentPlaylistIdx = -1;
}
}
}
if (customOrder.playlist) {
customOrder.playlist = customOrder.playlist.filter(id => !idsToRemove.has(id));
}
localStorage.setItem('musicPlayerCustomOrder', JSON.stringify(customOrder));
savePlaylist();
updatePlaylistOrder();
playlistSelected.clear();
isPlaylistDeleteMode = false;
updateBatchRemoveButton();
if (removedCurrent) {
audioPlayer.pause();
currentPlayingId = null;
currentSongData = null;
isPlaying = false;
if (lyricsPanelState) renderLyricsPanel();
playButton.innerHTML = '<i class="fas fa-play"></i>';
updatePageTitle();
updatePlayButtonState();
updateCollapsedTextByPlayingState();
if (playlist.length > 0) {
const nextSong = playlist[0];
if (nextSong) {
setTimeout(() => playSong(nextSong, true), 300);
}
}
}
renderPlaylist();
});
}
function clearCurrentTabItems() {
if (currentTab === 'playlist') {
if (!isPlaylistDeleteMode) {
enterPlaylistDeleteMode();
return;
}
if (playlistSelected.size > 0) {
batchRemoveSelectedSongs();
return;
}
exitPlaylistDeleteMode();
return;
} else if (currentTab === 'favorites') {
favorites = [];
saveFavorites();
delete customOrder.favorites;
} else {
history = [];
saveHistory();
delete customOrder.history;
}
localStorage.setItem('musicPlayerCustomOrder', JSON.stringify(customOrder));
renderPlaylist();
}
function getCurrentPlayingSongName() {
/* 歌名走 getNowPlayingTitleText()：跑马灯轨道含两段文本，直读 textContent 会得到重复串 */
return currentSongInfo?.name || getNowPlayingTitleText() || '未知歌曲';
}
function setLyricsBtnIcon(visible) {
const icon = lyricsToggleBtn.querySelector('i');
if (icon) {
icon.className = visible ? 'fas fa-align-left' : 'fas fa-times';
}
}
/* ── 歌词翻译 / 罗马音：开关 + 选语 ─────────────────────────────────────────
   重构要点（2026-11-28）：
   1) 旧实现 `trState` 0→1→2→3 循环切换，点击按钮只能盲切四态，用户无法指定
      要看哪种语言的译文；本实现改为「翻译开关 + 罗马音开关 + 语言单选」三件套。
   2) 译文来源可能是 12 种语言（社区 TTML 常见）——主视图只展示选中的那一条，
      其余不进 DOM/渲染管线，避免多语言同时上屏。
   3) 默认选语与开关初值由纯函数库 HarmoniaLyricTranslations 计算：
      有中文译文默认开启（简中优先、其次繁中）；只有外文译文默认关闭。 */
let lyricTrEnabled = null;   /* null = 跟随默认（有中文译文则开）；true/false = 用户显式选择 */
let lyricRomanEnabled = null;
let lyricTrLang = '';        /* 当前选中的译文语言标签（小写连字符），空 = 自动 */
let lyricTrPanel = { hasTranslation: false, hasRoman: false, langs: [], romanLangs: [], defaultLang: '', defaultTranslationOn: false };
const LYRIC_TR_SETTINGS_KEY = 'lyricTranslationPrefs';
/* 选中语言持久化：跨歌曲保留「用户偏好哪种语言」，但**不**跨歌曲保留开关状态——
   每首歌的翻译可用性不同，用上一首的开关覆盖下一首会让人以为歌词没翻译。
   roman 字段同样只在用户显式拨动过开关后才有意义（null 表示跟随默认=显示）。 */
function loadLyricTrPrefs() {
  try {
    const raw = localStorage.getItem(LYRIC_TR_SETTINGS_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (typeof parsed.lang === 'string') {
      lyricTrLang = HarmoniaLyricTranslations.normalizeLangTag(parsed.lang);
    }
    if (typeof parsed.roman === 'boolean') lyricRomanEnabled = parsed.roman;
  } catch (_) {}
}
function saveLyricTrPrefs() {
  try {
    localStorage.setItem(LYRIC_TR_SETTINGS_KEY, JSON.stringify({
      lang: lyricTrLang,
      roman: lyricRomanEnabled === null ? undefined : lyricRomanEnabled
    }));
  } catch (_) {}
}
/* 当前是否应该把译文放进歌词主视图。 */
function isLyricTranslationVisible() {
  if (!lyricTrPanel.hasTranslation) return false;
  return lyricTrEnabled === null ? !!lyricTrPanel.defaultTranslationOn : !!lyricTrEnabled;
}
function isLyricRomanVisible() {
  if (!lyricTrPanel.hasRoman) return false;
  /* 历史行为是「罗马音默认显示」（旧四态的初始态 = 翻译+罗马音），保持不倒退。 */
  return lyricRomanEnabled === null ? true : !!lyricRomanEnabled;
}
/* 按当前选语从一行的 translations 里取译文；没有匹配项时退回该行首条
   （首条已按中文优先排序，等于把「无中文可选」的退化情形交给外文首条兜底）。 */
function pickLineTranslation(line) {
  const list = Array.isArray(line?.translations) ? line.translations : [];
  if (!list.length) return '';
  return HarmoniaLyricTranslations.pickText(list, lyricTrLang);
}
/* 汇总当前歌词的多语言可用性，并补齐默认选语。每次渲染歌词后调用。 */
function refreshLyricTrPanel(lines) {
  const source = Array.isArray(lines) && lines.length ? lines : (originalLyricLines || []);
  lyricTrPanel = HarmoniaLyricTranslations.buildPanelState(source);
  const langs = Array.isArray(lyricTrPanel.langs) ? lyricTrPanel.langs : [];
  const available = langs.map(item => item.lang);
  /* 选语失效（上一首选的语言这首没有）→ 回到默认；默认也没有 → 取列表第一条。 */
  if (lyricTrLang && !available.includes(lyricTrLang)) {
    lyricTrLang = lyricTrPanel.defaultLang || (available.length ? available[0] : '');
  }
  if (!lyricTrLang) lyricTrLang = lyricTrPanel.defaultLang || (available.length ? available[0] : '');
  /* 开关归位：换歌后未显式选择的开关跟随新歌的默认值 */
  if (lyricTrEnabled !== null && !lyricTrPanel.hasTranslation) lyricTrEnabled = null;
  if (lyricRomanEnabled !== null && !lyricTrPanel.hasRoman) lyricRomanEnabled = null;
  /* body 上的两个隐藏类必须在这里同步一次：
     legacy 渲染器的 .lyric-translation / .lyric-roman 靠它们隐藏，
     而换歌后「这首歌有没有译文」刚变，类还停在上一次的状态。 */
  document.body.classList.toggle('tr-hide-translation', !isLyricTranslationVisible());
  document.body.classList.toggle('tr-hide-romanji', !isLyricRomanVisible());
  syncLyricTrButton();
  renderLyricTrPanel();
}
function syncLyricTrButton() {
  if (!trToggleBtn) return;
  const usable = lyricTrPanel.hasTranslation || lyricTrPanel.hasRoman;
  /* 无翻译也无比音 → 按钮整体隐藏（用户要求：无翻译就隐藏）。
     用 hidden 属性而不是 display:none 内联样式：既能被 CSS 的 .is-hidden 兜住
     （fab-island 等处有 !important 覆盖），也保留语义（读屏不报）。 */
  trToggleBtn.classList.toggle('is-hidden', !usable);
  trToggleBtn.hidden = !usable;
  if (!usable) closeLyricTrPanel();
  const panelOpen = usable && isLyricTrPanelOpen();
  trToggleBtn.setAttribute('aria-expanded', String(panelOpen));
  trToggleBtn.classList.toggle('is-active', panelOpen);
  const tooltip = trToggleBtn.querySelector('.tooltip');
  if (tooltip) {
    const n = Array.isArray(lyricTrPanel.langs) ? lyricTrPanel.langs.length : 0;
    tooltip.textContent = n > 1 ? '翻译 / 罗马音（' + n + ' 种语言）' : '翻译 / 罗马音';
  }
}
function isLyricTrPanelOpen() {
  return !!trPanel && trPanel.classList.contains('open');
}
function closeLyricTrPanel() {
  if (!trPanel) return;
  trPanel.classList.remove('open');
  trToggleBtn?.setAttribute('aria-expanded', 'false');
  trToggleBtn?.classList.remove('is-active');
}
function openLyricTrPanel() {
  if (!trPanel || !(lyricTrPanel.hasTranslation || lyricTrPanel.hasRoman)) return;
  renderLyricTrPanel();
  trPanel.classList.add('open');
  trToggleBtn?.setAttribute('aria-expanded', 'true');
  trToggleBtn?.classList.add('is-active');
}
function toggleLyricTrPanel() {
  if (isLyricTrPanelOpen()) closeLyricTrPanel();
  else openLyricTrPanel();
}
/* 小窗内容渲染：两个开关 + 语言单选（≥2 种语言才出现）。 */
function renderLyricTrPanel() {
  if (!trPanel) return;
  const langs = Array.isArray(lyricTrPanel.langs) ? lyricTrPanel.langs : [];
  const trRow = trPanel.querySelector('[data-tr-row="translation"]');
  const romanRow = trPanel.querySelector('[data-tr-row="roman"]');
  const langBox = trPanel.querySelector('[data-tr-langs]');
  const emptyBox = trPanel.querySelector('[data-tr-empty]');
  if (trRow) {
    trRow.hidden = !lyricTrPanel.hasTranslation;
    const input = trRow.querySelector('input');
    if (input) input.checked = isLyricTranslationVisible();
  }
  if (romanRow) {
    romanRow.hidden = !lyricTrPanel.hasRoman;
    const input = romanRow.querySelector('input');
    if (input) input.checked = isLyricRomanVisible();
  }
  if (langBox) {
    /* 只有一种译文语言时不需要选语：所有行都是它，多一个单选项只是噪音。
       需要满足「界面内可以选择开关翻译以及展示的翻译（有多种时）」。 */
    const showLangs = lyricTrPanel.hasTranslation && langs.length > 1;
    langBox.hidden = !showLangs;
    if (showLangs) {
      const current = lyricTrLang || lyricTrPanel.defaultLang;
      langBox.innerHTML = langs.map(item => {
        const checked = item.lang === current ? ' checked' : '';
        const label = HarmoniaLib.escapeHtml(item.label || item.lang || '未标注');
        return '<label class="lyrics-tr-lang"><input type="radio" name="lyricTrLang" value="' +
          HarmoniaLib.escapeHtml(item.lang) + '"' + checked + '><span>' + label + '</span></label>';
      }).join('');
    }
  }
  if (emptyBox) emptyBox.hidden = lyricTrPanel.hasTranslation || lyricTrPanel.hasRoman;
}
/* 把多语言行模型压成「当前选语」的扁平行——渲染管线只认 translatedLyric / romanLyric，
   所以选语只在这一处生效，下游（AMLL / legacy / 桌面歌词 / LRC）无需感知多语言。 */
function buildLyricLinesForRender(lines) {
  const romanVisible = isLyricRomanVisible();
  return (Array.isArray(lines) ? lines : []).map(line => {
    const copy = { ...line };
    copy.translatedLyric = pickLineTranslation(line);
    copy.romanLyric = romanVisible ? (line.romanLyric || '') : '';
    return copy;
  });
}
function applyTranslationRomanState() {
  const trOn = isLyricTranslationVisible();
  const romanOn = isLyricRomanVisible();
  const filtered = buildLyricLinesForRender(originalLyricLines).map(line => {
    const copy = { ...line };
    if (!trOn) copy.translatedLyric = '';
    if (!romanOn) copy.romanLyric = '';
    return copy;
  });
  if (isAMLLRendererMode() && amllPlayer && originalLyricLines.length) {
    try {
      const currentMs = Math.round((audioPlayer.currentTime || 0) * 1000);
      amllPlayer.setLyricLines(filtered, currentMs);
      amllPlayer.setCurrentTime(currentMs, true);
      amllPlayer.update(0);
    } catch(e) {
      console.warn('[TR] AMLL 重渲染失败:', e);
    }
  }
  document.body.classList.toggle('tr-hide-translation', !trOn);
  document.body.classList.toggle('tr-hide-romanji', !romanOn);
  syncLyricTrButton();
  renderLyricTrPanel();
  if (!isAMLLRendererMode() && filtered.length) {
    /* legacy 渲染器的译文是 DOM 文本，选语/开关变化必须整块重渲染。
       renderLegacyLyricLines 内部已负责 amLyricsData 赋值、行高度度量与
       rAF 内的首帧布局，这里不要再重复量一次（会多一次强制同步布局）。 */
    renderLegacyLyricLines(filtered, currentLyricRenderOptions.emptyText || '暂无歌词');
  }
}
function setAMLLStatus(message = '', type = 'hidden') {
if (!amllStatus) return;
if (type === 'loading') {
  /* 加载态：展示 Windows 风格转圈动画，不显示文字 */
  amllStatus.classList.remove('hidden');
  amllStatus.classList.remove('error');
  amllStatus.innerHTML = '<span class="win-spinner" role="status" aria-label="加载中"></span>';
  return;
}
amllStatus.textContent = message || '';
amllStatus.classList.toggle('hidden', !message || type === 'hidden');
amllStatus.classList.toggle('error', type === 'error');
}
function resetLegacyLyricsRuntime() {
amLyricsData = [];
lastLyric = -1;
lastTitleLyricIndex = -1;
lastWordLyricTime = -1;
lastWordLyricLineIndex = -1;
pendingLyricsLayout = null;
if (lyricsLayoutRAF) {
cancelAnimationFrame(lyricsLayoutRAF);
lyricsLayoutRAF = 0;
}
if (amllFrameRAF) {
cancelAnimationFrame(amllFrameRAF);
amllFrameRAF = 0;
}
amllLastFrameTime = -1;
stopWordLyricLoop?.();
}
function startAMLLFrameLoop() {
if (amllFrameRAF) return;
amllLastFrameTime = -1;
amllFrameStats.lastTs = -1;
amllFrameStats.slow = 0;
amllFrameStats.total = 0;
amllFrameStats.windowStart = 0;
const tick = (frameTime) => {
if (!amllPlayer || !amllActive) {
amllFrameRAF = 0;
amllLastFrameTime = -1;
return;
}
if (rightcontent.classList.contains('hidden') && !document.body.classList.contains('mobile-lyrics-fullscreen')) {
amllFrameRAF = 0;
setTimeout(() => { if (amllPlayer && amllActive && !amllFrameRAF) amllFrameRAF = requestAnimationFrame(tick); }, 500);
return;
}
const delta = amllLastFrameTime === -1 ? 0 : Math.min(100, frameTime - amllLastFrameTime);
amllLastFrameTime = frameTime;
if (!audioPlayer.paused && !audioPlayer.ended) {
amllPlayer.setCurrentTime(Math.round((audioPlayer.currentTime || 0) * 1000));
}
amllPlayer.update(delta);
observeAMLLFrameHealth(frameTime);
if (isPlaying && Array.isArray(amLyricsData) && amLyricsData.length > 0) {
const currentTime = audioPlayer.currentTime || 0;
const activeIndex = findActiveLyricIndex(currentTime);
const lyricText = composeTitleLyricText(currentTime, activeIndex);
if (activeIndex !== lastTitleLyricIndex || lyricText !== lastTitleLyricText) {
lastTitleLyricIndex = activeIndex;
lastTitleLyricText = lyricText;
if (lyricText && lyricText.trim() !== '') {
document.title = lyricText;
} else {
updatePageTitle();
}
}
}
amllFrameRAF = requestAnimationFrame(tick);
};
amllFrameRAF = requestAnimationFrame(tick);
}
/* ── 移动端自适应画质降级（与客户端树同名同逻辑）─────────────────────────────
   触发条件（全部满足才降级）：
     1) 移动端（isMobile()）：桌面/Windows 端画质优先，不做任何自动降级；
     2) 用户没有显式选择过档位（localStorage 无 lyricsAnimationMode 记录）；
     3) 当前档位是 visual（performance/preview 已各自定义过画质）；
     4) 观察到足够多的「慢帧」：以 2 秒滚动窗口统计，慢帧占比 ≥ 45% 且样本 ≥ 60 帧。
   降级动作：setEnableBlur(false) 一次；不动其它任何选项（不动弹簧/缩放/逐字），
   所以歌词的位移、缩放、逐字高亮节奏完全不变，只少了邻行的景深虚化。

   ★ 慢帧判定必须用「相对设备基线的倍率」，不能用绝对阈值。
     原因：帧间隔的下限由**屏幕刷新率**决定，不是由设备性能决定——
       60Hz 屏的正常帧间隔是 16.7ms、30Hz 屏就是 33.3ms。
     早期版本用绝对阈值 `dt > 20ms`，结果一台稳定跑 30fps 的 30Hz 设备
     慢帧占比恒为 100% → 被误判成弱机 → 永久关掉景深虚化（实测复现）。
     改为：先测出**本机自己的帧周期基线**，再把「慢帧」定义为超过基线一定倍数的帧。
     这样 30Hz 设备基线 33.3ms → 阈值 50ms，只有真掉到 30fps 以下才算慢帧；
     60Hz 设备基线 16.7ms → 阈值 25ms，掉帧仍能识别。

   ★ 基线取「设备历史最快的一帧」，不是当前窗口的中位数。
     原因：若基线取当前窗口中位数，一台一直卡在 50ms 的设备会把基线测成 50ms，
     阈值随之变成 75ms，于是永远判不出慢帧（降级永不触发）。
     取最快帧等于记录「这台设备**能**跑多快」——只要它偶尔跑出过 60fps，
     就说明 30fps 的那些帧是掉帧而不是屏幕上限。
     另加一道绝对下限（absoluteFloorMs）：再快的帧也不低于 25ms 才算慢帧，
     避免个别异常快帧把基线拉到噪声值。

   ★ 降级是可逆的，不是单向锁。
     早期版本 `downgraded` 一旦置 true 就再无复位路径，导致一次误判后
     用户切档位也回不去。现在：
       - 提供 resetAMLLAdaptiveQuality()，切档位时调用（用户主动改变画质意图时应重新评估）；
       - 降级后若连续多个窗口不再出现慢帧，自动恢复景深虚化并复位统计。

   ★ 样本数阈值必须与帧率解耦。
     窗口固定 2 秒，但一个窗口里的帧数 = 2000 / 帧间隔：
       60fps → 120 帧；30fps → 60 帧；20fps → 40 帧。
     早期版本要求「样本 ≥ 60」，于是**越卡的设备样本越少、越达不到阈值**——
     一个真正卡在 20fps 的设备永远不满足 minSamples，降级永不触发（与「弱机要降级」
     的目标正好相反）。所以 minSamples 放宽到 20：任何 ≥10fps 的设备每个窗口都够样本，
     同时 20 帧仍足以让「慢帧占比」的统计有意义。 */
const AMLL_ADAPTIVE_QUALITY = {
enabled: true,
windowMs: 2000,
minSamples: 20,         // 窗口内至少要有这么多帧才作判定（必须与帧率解耦，见上方说明）
absoluteFloorMs: 25,     // 慢帧的绝对下限：再慢也要 >25ms 才算（120Hz/90Hz 屏的正常间隔远小于此）
slowFactor: 1.5,         // 慢帧阈值 = max(absoluteFloorMs, 基线 × 1.5)
slowRatio: 0.45,
recoveryWindows: 2,      // 连续多少个窗口无慢帧才恢复景深
recoveryGuardWindows: 4, // 恢复后多少个窗口内不再次降级（防抖）
};
const amllFrameStats = {
lastTs: -1,
windowStart: 0,
total: 0,
downgraded: false,
downgradeReason: '',
baselineMs: 0,          // 本机最快帧间隔（0 = 尚未测出）
baselineReady: false,
recoverStreak: 0,       // 连续「无慢帧」窗口数
postRecoveryGuard: 0,   // 恢复后的防抖计数
__samples: [],
};
/* 重置自适应降级状态：用户主动切档位时调用。
   复位后需要重新测基线（baselineMs/baselineReady 一并清掉）。 */
function resetAMLLAdaptiveQuality() {
amllFrameStats.downgraded = false;
amllFrameStats.downgradeReason = '';
amllFrameStats.baselineMs = 0;
amllFrameStats.baselineReady = false;
amllFrameStats.recoverStreak = 0;
amllFrameStats.postRecoveryGuard = 0;
amllFrameStats.total = 0;
amllFrameStats.__samples = [];
}
/* 用本窗口的帧间隔样本更新基线：基线 = 设备**历史最快**的一帧。
   只会变快不会变慢（避免偶发卡顿抬高阈值导致失灵）。 */
function updateAMLLFrameBaseline(samples) {
if (!samples.length) return false;
let fastest = Infinity;
for (const d of samples) { if (d > 0 && d < fastest) fastest = d; }
if (!Number.isFinite(fastest)) return false;
if (!amllFrameStats.baselineReady || fastest < amllFrameStats.baselineMs) {
amllFrameStats.baselineMs = fastest;
amllFrameStats.baselineReady = true;
return true;
}
return false;
}
function observeAMLLFrameHealth(frameTime) {
if (!AMLL_ADAPTIVE_QUALITY.enabled) return;
if (lyricsAnimationMode !== 'visual') return;
if (localStorage.getItem(LYRICS_ANIMATION_MODE_KEY) !== null) return;
if (!isMobile()) return;
const dt = amllFrameStats.lastTs === -1 ? 0 : frameTime - amllFrameStats.lastTs;
amllFrameStats.lastTs = frameTime;
if (!amllFrameStats.windowStart) amllFrameStats.windowStart = frameTime;
if (dt <= 0) return;
amllFrameStats.total++;
amllFrameStats.__samples.push(dt);
if (frameTime - amllFrameStats.windowStart < AMLL_ADAPTIVE_QUALITY.windowMs) return;
const total = amllFrameStats.total;
const samples = amllFrameStats.__samples || [];
amllFrameStats.windowStart = frameTime;
amllFrameStats.total = 0;
amllFrameStats.__samples = [];
if (!total) return;
updateAMLLFrameBaseline(samples);
/* 基线未测出前不判定慢帧：宁可晚一点降级，也不能把 30Hz 设备误判成弱机。 */
if (!amllFrameStats.baselineReady) return;
const slowThreshold = Math.max(
AMLL_ADAPTIVE_QUALITY.absoluteFloorMs,
amllFrameStats.baselineMs * AMLL_ADAPTIVE_QUALITY.slowFactor
);
const slow = samples.filter((d) => d > slowThreshold).length;
const ratio = total ? slow / total : 0;
/* 已降级：观察是否恢复（连续若干窗口都不慢 → 恢复景深虚化）。 */
if (amllFrameStats.downgraded) {
if (slow === 0) {
amllFrameStats.recoverStreak++;
if (amllFrameStats.recoverStreak >= AMLL_ADAPTIVE_QUALITY.recoveryWindows) {
const reason = amllFrameStats.downgradeReason;
amllFrameStats.downgraded = false;
amllFrameStats.downgradeReason = '';
amllFrameStats.recoverStreak = 0;
amllFrameStats.postRecoveryGuard = AMLL_ADAPTIVE_QUALITY.recoveryGuardWindows;
try {
amllPlayer?.setEnableBlur?.(true);
console.info('[AMLL] 帧率已恢复到基线附近，重新开启逐行景深模糊：', reason);
} catch (error) {
console.warn('[AMLL] 恢复景深模糊失败:', error);
}
}
} else {
amllFrameStats.recoverStreak = 0;
}
return;
}
if (amllFrameStats.postRecoveryGuard > 0) {
amllFrameStats.postRecoveryGuard--;
return;
}
if (total >= AMLL_ADAPTIVE_QUALITY.minSamples && ratio >= AMLL_ADAPTIVE_QUALITY.slowRatio) {
amllFrameStats.downgraded = true;
amllFrameStats.recoverStreak = 0;
amllFrameStats.downgradeReason = `slowRatio=${ratio.toFixed(2)} samples=${total} baseline=${amllFrameStats.baselineMs.toFixed(1)}ms threshold=${slowThreshold.toFixed(1)}ms`;
try {
amllPlayer?.setEnableBlur?.(false);
console.info('[AMLL] 检测到持续慢帧，已自动关闭逐行景深模糊（仅本机本次会话）：', amllFrameStats.downgradeReason);
} catch (error) {
console.warn('[AMLL] 自适应降级失败:', error);
}
}
}
function syncAMLLCurrentTime(isSeeking = false) {
if (!amllPlayer || !amllActive) return;
const currentMs = Math.round((audioPlayer.currentTime || 0) * 1000);
try {
amllPlayer.setCurrentTime(currentMs, !!isSeeking);
amllPlayer.update(0);
} catch (error) {
console.warn('[AMLL] 同步进度失败:', error);
}
}
function resumeAMLLPlayer() {
if (!amllPlayer) return;
try {
amllPlayer.resume();
startAMLLFrameLoop();
} catch (error) {
console.warn('[AMLL] resume 失败:', error);
}
}
function pauseAMLLPlayer() {
if (!amllPlayer) return;
try {
amllPlayer.pause();
} catch (error) {
console.warn('[AMLL] pause 失败:', error);
}
}
function resizeAMLLPlayer() {
if (!amllPlayer || !amllActive) return;
requestAnimationFrame(() => syncAMLLCurrentTime(true));
}
function getAMLLPlayerElement(player = amllPlayer) {
if (!player) return null;
if (typeof player.getElement === 'function') return player.getElement();
return player.element || player.el || null;
}
function deactivateAMLLRenderer(options = {}) {
const { clearLines = false } = options;
amllActive = false;
if (amllFrameRAF) {
cancelAnimationFrame(amllFrameRAF);
amllFrameRAF = 0;
}
amllLastFrameTime = -1;
if (!amllPlayer) return;
try {
amllPlayer.pause?.();
if (clearLines && typeof amllPlayer.setLyricLines === 'function') {
amllPlayer.setLyricLines([]);
amllPlayer.update?.(0);
}
} catch (error) {
console.warn('[AMLL] 停用播放器失败:', error);
}
}
/* 页面卸载时的 AMLL 资源清理。
 * 文档「时序与生命周期 · 清理」检查清单要求：不再需要歌词组件时，
 * 取消自己创建的 requestAnimationFrame 并释放组件（dispose 会移除元素与内部监听）。
 * 只在首次创建播放器时注册，避免重复叠加监听。 */
let amllUnloadCleanupRegistered = false;
function registerAMLLUnloadCleanup() {
if (amllUnloadCleanupRegistered) return;
amllUnloadCleanupRegistered = true;
window.addEventListener('pagehide', (event) => {
amllActive = false;
if (amllFrameRAF) {
cancelAnimationFrame(amllFrameRAF);
amllFrameRAF = 0;
}
try { amllPlayer?.dispose?.(); } catch (error) { console.warn('[AMLL] 卸载清理失败:', error); }
amllPlayer = null;
/* 文档「清理」检查清单：宿主自行创建的资源也要在此释放（动态背景渲染器）。
   走 onPageHide 而非 dispose：它会把 bfcache 冻结（persisted=true）与真正卸载区分开，
   否则用户后退返回页面时背景会永久消失。 */
try { window.HarmoniaDynamicBg?.onPageHide?.(event); } catch (error) { console.warn('[DynamicBg] 卸载清理失败:', error); }
}, { once: true });
}
/* 模块加载：本地 vendor 优先，CDN 兜底。
 *
 * 两处易错点，均以实测复现后修正：
 *  1) 相对说明符必须显式解析成绝对 URL。动态 import 的相对说明符是相对于
 *     「发起 import 的模块」而非页面解析的——main.js 位于 /js/ 下，
 *     直接 import('./js/vendor/x.mjs') 会被解析成 /js/js/vendor/x.mjs。
 *     这里统一用 document.baseURI 归一。
 *  2) file:// 页面下 Chromium 的模块 CORS 规则会拒绝动态 import 本地 ESM，
 *     故该协议下改走 fetch → Blob URL → import（vendor 产物自包含，无内部相对依赖）。
 *
 * ★ 必须是**顶层函数**：调用方不只有 ensureAMLLPlayer，还有顶层注册的
 *   window.HarmoniaDynamicBgHost.ensureEngine（动态背景按需加载背景模块）。
 *   历史缺陷（2026-11-01 修复）：本函数曾被写在 ensureAMLLPlayer 内部，宿主桥接
 *   在顶层调用它 → ReferenceError: importAmllModule is not defined，被 dynamic-bg.js
 *   的 catch 吞成「启用失败」，动态背景整体不可用。
 *   回归守卫见 HarmoniaApp/tests/dynamic-bg-settings.test.js。 */
async function importAmllModule(url) {
const isAbsolute = /^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(url) || /^(?:data|blob):/i.test(url);
const resolved = isAbsolute ? url : new URL(url, document.baseURI).href;
if (!resolved.startsWith('file:')) return import(resolved);
const res = await fetch(resolved);
if (!res.ok) throw new Error('AMLL 本地模块加载失败: HTTP ' + res.status);
const text = await res.text();
return import(URL.createObjectURL(new Blob([text], { type: 'text/javascript' })));
}
async function ensureAMLLPlayer() {
if (amllPlayer) {
const existingElement = getAMLLPlayerElement(amllPlayer);
/* 元素被外部清空（如 amLyrics.innerHTML = ''）后重新挂载。
   行元素是播放器元素的子节点，随父节点一起摘除／恢复，内部状态不受影响，无需重建视图。 */
if (existingElement && !amLyrics.contains(existingElement)) {
amLyrics.innerHTML = '';
amLyrics.classList.add('amll-player-host');
amLyrics.appendChild(existingElement);
}
return amllPlayer;
}
if (amllPlayerReadyPromise) return amllPlayerReadyPromise;
/* 候选来源按优先级排列：本地 vendor → esm.sh → esm.sh 重试。
   原实现第三个候选是 jsdelivr，但实测该 CDN 在部分网络下已不可达，改用 esm.sh 重试。 */
const AMLL_MODULE_CANDIDATES = [
{ core: AMLL_VENDOR_CORE_URL, lyric: AMLL_VENDOR_LYRIC_URL, label: '本地 vendor' },
{ core: AMLL_CORE_ESM_URL, lyric: AMLL_LYRIC_ESM_URL, label: 'esm.sh' },
{ core: AMLL_CORE_ESM_URL, lyric: AMLL_LYRIC_ESM_URL, label: 'esm.sh 重试' },
];
const attemptLoad = async (source) => {
setAMLLStatus('正在加载 AMLL 歌词引擎…', 'loading');
const [coreModule, lyricModule] = await Promise.all([
importAmllModule(source.core),
importAmllModule(source.lyric)
]);
amllCoreModule = coreModule;
amllLyricModule = lyricModule;
if (window.HarmoniaDynamicBg) {
  /* 引擎刚就绪：若动态背景开关已开启且此前启用失败（模块加载竞态），补一次启用 */
  try { window.HarmoniaDynamicBg.bootstrap(); } catch (_) {}
}
const LyricPlayerCtor = coreModule.LyricPlayer || coreModule.DomLyricPlayer;
if (!LyricPlayerCtor) throw new Error('AMLL Core 未导出 LyricPlayer');
amLyrics.innerHTML = '';
amLyrics.classList.add('amll-player-host');
const player = new LyricPlayerCtor();
/* 文档「时序与生命周期 · 初始化」推荐：优先用 updateLyricProcessConfig 批量下发，
   避免 setOptimizeOptions / 掩码设置各自触发一次视图重建（构建期无歌词，此调用不重建）。 */
applyAMLLProcessConfig(player);
/* 画质档位必须在此下发：此刻 amllPlayer 还没赋值，故显式传 player */
applyAMLLQualityOptions(player);
const playerElement = player.getElement();
playerElement.classList.add('harmonia-amll-player');
amLyrics.appendChild(playerElement);
if (typeof player.addEventListener === 'function') {
player.addEventListener('line-click', (event) => {
const lineObject = event?.line?.getLine?.() || event?.detail?.line?.getLine?.();
if (!lineObject || typeof lineObject.startTime !== 'number') return;
audioPlayer.currentTime = Math.max(0, lineObject.startTime / 1000);
player.setCurrentTime(lineObject.startTime, true);
});
}
amllPlayer = player;
/* 文档「时序与生命周期 · 清理」要求宿主自行清理自己创建的资源；
   core 0.6.0 的 dispose() 会 abort 内部 AbortController、移除元素并释放全部行组。 */
registerAMLLUnloadCleanup();
if (audioPlayer.paused || audioPlayer.ended) {
pauseAMLLPlayer();
} else {
resumeAMLLPlayer();
}
startAMLLFrameLoop();
setAMLLStatus('', 'hidden');
return player;
};
let lastErr = null;
for (let i = 0; i < AMLL_MODULE_CANDIDATES.length; i++) {
try {
if (i > 0) await new Promise(r => setTimeout(r, i * 1000));
const source = AMLL_MODULE_CANDIDATES[i];
amllPlayerReadyPromise = attemptLoad(source);
const player = await amllPlayerReadyPromise;
amllPlayerReadyPromise = null;
return player;
} catch (err) {
lastErr = err;
amllPlayerReadyPromise = null;
console.warn(`[AMLL] 加载失败 (第${i+1}次 · ${AMLL_MODULE_CANDIDATES[i].label}):`, err);
}
}
setAMLLStatus('AMLL 歌词引擎加载失败，已使用兼容渲染。', 'error');
showDynamicIslandToast('AMLL 歌词引擎加载失败，已切换为默认渲染', 3000);
throw lastErr || new Error('AMLL 歌词引擎加载失败');
}
function msFromSeconds(value, fallback = 0) {
const num = Number(value);
if (!Number.isFinite(num)) return fallback;
return Math.max(0, Math.round(num * 1000));
}
/* 速度读取：非法值/越界一律钳制到 [0.2, 3]，避免历史脏数据把背景冻住或抖成噪声 */
function clampDynamicBgSpeed(value) {
const num = parseFloat(value);
if (!Number.isFinite(num)) return DYNAMIC_BG_SPEED_DEFAULT;
return Math.min(DYNAMIC_BG_SPEED_MAX, Math.max(DYNAMIC_BG_SPEED_MIN, num));
}
function readDynamicBgSpeed() {
const raw = localStorage.getItem(DYNAMIC_BG_SPEED_KEY);
if (raw === null) return DYNAMIC_BG_SPEED_DEFAULT;
return clampDynamicBgSpeed(raw);
}
/* ── AMLL 动态背景宿主桥接（js/dynamic-bg.js 通过它反向取用主程序状态）──────────
   注意：注册语句必须晚于其全部依赖的初始化位置——依赖 amllBgModule/amllBgReadyPromise
   /amllCoreModule/amllPlayer（let，见文件前段）与 isMobile()（函数声明，上方已定义）。
   历史上 spatial3d 引导块因早于依赖声明而触发 TDZ 并被 try/catch 静默吞掉（见
   HarmoniaApp/tests/spatial3d-bootstrap.test.js），此处沿用同一防线的约束。
   ★ 同理，ensureEngine 调用的 importAmllModule 也必须是**顶层**函数（见其注释）：
     它曾嵌在 ensureAMLLPlayer 内部，导致桥接在顶层调用时报
     ReferenceError 并被 dynamic-bg.js 吞成「启用失败」。
   动态背景模块只依赖本契约，不直接读 localStorage、不自行判定运行平台。 */
window.HarmoniaDynamicBgHost = {
isEnabled() {
return localStorage.getItem(DYNAMIC_BG_ENABLED_KEY) === 'true';
},
getSpeed() {
return readDynamicBgSpeed();
},
clampSpeed(value) {
return clampDynamicBgSpeed(value);
},
getCoreModule() {
/* 必须返回**含背景渲染器**的模块。2026-10-31 引擎拆分后 amllCoreModule 是
   「歌词-only」core（只有 LyricPlayer 等 5 个导出），交给 dynamic-bg.js 会让它
   抛「AMLL Core 未导出 BackgroundRender / MeshGradientRenderer」。
   故这里只在背景模块已就绪时交出它，歌词模块即使已加载也不能顶替。 */
return amllBgModule || null;
},
/* 惰性取引擎：加载**动态背景专用**模块（BackgroundRender + MeshGradientRenderer
    + @pixi/*，约 363KB），不创建歌词播放器。
   本地端走 js/vendor/amll-bg.bundle.mjs；网页端（CDN 部署）没有该产物，
   走 esm.sh 全量 core（其自带背景渲染器），两者都对 dynamic-bg.js 呈现同一契约。
   刻意不调用 ensureAMLLPlayer()——那会实例化 LyricPlayer 并挂进 #amLyrics，
   在「经典布局」模式下属于可见副作用。 */
async ensureEngine() {
if (amllBgModule) return amllBgModule;
if (amllBgReadyPromise) return amllBgReadyPromise;
amllBgReadyPromise = (async () => {
const candidates = [AMLL_VENDOR_BG_URL, AMLL_CORE_ESM_URL, AMLL_CORE_ESM_URL];
let lastErr = null;
for (let i = 0; i < candidates.length; i++) {
try {
if (i > 0) await new Promise(r => setTimeout(r, i * 1000));
const mod = await importAmllModule(candidates[i]);
if (!mod || !mod.BackgroundRender || !mod.MeshGradientRenderer) {
throw new Error('AMLL 背景模块缺少 BackgroundRender / MeshGradientRenderer 导出');
}
amllBgModule = mod;
return mod;
} catch (err) {
lastErr = err;
console.warn(`[DynamicBg] 背景引擎加载失败 (第${i + 1}次):`, err);
}
}
throw lastErr || new Error('AMLL 背景引擎加载失败');
})();
try {
return await amllBgReadyPromise;
} catch (err) {
amllBgReadyPromise = null;   /* 失败不缓存，开关重开/自动重试可再来一次 */
throw err;
}
},
isMobile,
isPlaying() {
return !!(audioPlayer && !audioPlayer.paused && !audioPlayer.ended);
},
/* 是否已有曲目被加载（用于区分「用户还没放歌」与「用户暂停了」）。
   没有曲目时不应把背景冻住——否则用户刚打开开关只看到一片静止，
   会以为功能坏了（同类体验事故见 spatial3d「开了没反应」）。 */
hasTrack() {
return !!currentPlayingId;
},
/* 开关切换时由模块回调：负责互斥显隐与播放状态对齐（真正的创建/释放在模块内）。
   注意**开启时不得在这里加 dynamic-bg-on**：该 class 会把旧的专辑图模糊背景藏掉，
   而此刻渲染器还没有任何内容 —— 一旦取色失败就只剩 body 的纯黑底板（用户看到「纯黑」）。
   可见性统一由 js/dynamic-bg.js 的 syncVisibility() 按「渲染器是否真有内容」决定。 */
onEnabledChange(enabled) {
if (!enabled) document.body.classList.remove('dynamic-bg-on');
if (enabled && window.HarmoniaDynamicBg) {
window.HarmoniaDynamicBg.syncPlaying(this.isPlaying());
}
},
/* 渲染器起来了但始终取不到封面（如画布被跨域数据污染）→ 背景无法显示。
   此时模块会保留旧的模糊背景当底板，这里只负责明确告知用户，不留一块纯黑让人以为界面坏了。 */
onRenderUnavailable() {
showDynamicIslandToast('动态背景暂时无法渲染，已保留专辑图背景', 3200);
}
};
/* ── AMLL 歌词处理配置（core 0.6.0）──────────────────────────────────────────
   文档「时序与生命周期 · 初始化」推荐在 setLyricLines 之前用 updateLyricProcessConfig
   一次性下发全部处理配置，避免 setOptimizeOptions 与掩码设置各自触发一次视图重建。
   优化项语义见 https://amll.dev/reference/core/interfaceoptimizelyricoptions ：
     - resetLineTimestamps：把行级时间戳对齐到字级，逐字遮罩与行高亮才不会互相错位；
     - cleanUnintentionalOverlaps：清洗非刻意的短重叠（<500ms），避免相邻行同时高亮；
     - syncMainAndBackgroundLines：主唱与背景人声时间同步；
     - tryAdvanceStartTime：让歌词最多提前 600ms 进入，减少"慢半拍"观感。
   这些均为库默认值，此处显式声明是为了让配置可被本工程单点调整与审计。 */
const AMLL_OPTIMIZE_OPTIONS = {
resetLineTimestamps: true,
cleanUnintentionalOverlaps: true,
normalizeSpaces: true,
syncMainAndBackgroundLines: true,
tryAdvanceStartTime: true,
};
/* 不雅用语掩码模式：MaskObsceneWordsMode 由 core 导出；取不到时退回库默认（不掩码），
   不硬编码枚举值，避免枚举名变化导致静默失效。 */
function getAMLLMaskMode() {
const modes = amllCoreModule?.MaskObsceneWordsMode;
if (!modes) return undefined;
return modes.Disabled ?? modes.None ?? undefined;
}
/* 对已存在的播放器也适用：设置变更后调用会重建视图（库内部行为）。 */
function applyAMLLProcessConfig(player = amllPlayer) {
if (!player || typeof player.updateLyricProcessConfig !== 'function') return;
try {
const maskMode = getAMLLMaskMode();
player.updateLyricProcessConfig({
optimizeOptions: AMLL_OPTIMIZE_OPTIONS,
...(maskMode === undefined ? {} : { maskMode }),
});
} catch (error) {
console.warn('[AMLL] 下发歌词处理配置失败:', error);
}
}
/* ── AMLL 播放器画质档位（与「歌词动画模式」联动）────────────────────────────
   为什么需要它：`lyricsAnimationMode` 此前只下行到 legacy 引擎（js/lib/lyric-engine.js），
   而 AMLL 才是**默认**渲染器（lyricsRendererMode 默认 'amll'）。也就是说：用户把歌词动画
   切成「性能」时，真正在跑的 AMLL 引擎一行参数都没变，只有 CSS 关掉了 text-shadow/混合
   —— 那个档位对 AMLL 基本是空转。这里把画质真正下发到 AMLL。

   档位取值全部来自实测（见 _scratch/amll-perf/out 的对比矩阵），不凭感觉：
     visual（默认）：库默认 —— 逐行景深模糊 enableBlur=true。
     performance   ：enableBlur=false。逐行 filter: blur() 会为每一行分配一张模糊渲染面
                     （移动端 @3x 每行 ≈ 0.4M 设备像素），实测关闭后 fps 中位数 +21%、
                     主线程每帧耗时 −21%；代价是相邻行不再虚化——这正是"性能"档该有的取舍，
                     且由用户显式选择。
   默认档位原样保留，因此**不改变出厂观感**。 */
const AMLL_QUALITY_PRESETS = {
visual: { enableBlur: true },
performance: { enableBlur: false },
preview: { enableBlur: true },
};
/* ── AMLL overscan（视图外缓冲渲染距离）—— 移动端第一性能杠杆 ──────────────
 *
 * 是什么：AMLL 会把焦点行上下各 `overscanPx` 像素范围内的**额外歌词行**也建成 DOM
 * 并维持动画，用于滚动/跳转时的不露白。库默认 300px，本工程此前从未设置过（即 300）。
 *
 * 为什么它值钱（本轮确定性实测，见 _scratch/amll-perf/out/workcount/）：
 *   同一份 77 行歌词、同样固定步进驱动，只改 overscan：
 *     overscan=300 → 每帧 WAAPI 动画 232 个、mask-position 动画 69 个、进 DOM 行 11
 *     overscan=  0 → 每帧 WAAPI 动画 132 个、mask-position 动画 42 个、进 DOM 行  8
 *   即 **动画数 −43.1%、mask-position 动画 −39.1%、每帧 style 写入 −20.9%、
 *   每帧强制布局读取 −8.8%**。
 *   mask-position 是**不可合成属性**（Chrome 官方硬件加速属性清单只有
 *   opacity/filter/transform），而 AMLL 对每个词每帧都会 scrub 一次
 *   `animation.currentTime`，所以这些多出来的动画不是"闲置"，是**每帧都在主线程
 *   触发重绘**。移动端主线程正是瓶颈（整页实测 Paint/Raster/Layerize 占满主线程），
 *   因此这是移动端性价比最高的一项。
 *
 * 为什么缩小它不改变观感（逐像素验证过，不是推断）：
 *   `_scratch/amll-perf/vg-overscan-sweep.cjs` 在 390×844@3x 移动视口、8 个媒体时间点
 *   上逐像素比对 overscan=300 vs 80/40/20/0：**全部 WITHIN_SELFCHECK_FLOOR
 *   （0.072%，等于量具自身的噪声地板）**；结构指纹显示每个采样点的可见行数、
 *   可见带内行数、可见行的 filter/opacity **完全一致（差异行 0/8）**。
 *   机制原因：可见带由 `.amll-lyrics-shell` 的渐隐遮罩决定，真正上屏的行始终只有
 *   焦点行附近约 8 行；overscan 多出来的行**全部落在容器外、被 overflow:hidden 裁掉**。
 *   （与本轮补丁 P2a「被裁剪行不施加最大模糊」同一依据。）
 *
 * 取值：0 是"恰好够"的下界；取 40 是为了给极快的手动拖动 / seek 留一点前瞻余量
 *   （避免拖动瞬间一行都没建好造成闪白）。桌面端保持库默认（GPU 合成能力强、
 *   窗口大、行数多，且不以极限省电为目标）。
 */
const AMLL_OVERSCAN_PX_MOBILE = 40;
function applyAMLLOverscan(player = amllPlayer) {
if (!player || typeof player.setOverscanPx !== 'function') return;
try {
player.setOverscanPx(isMobile() ? AMLL_OVERSCAN_PX_MOBILE : 300);
} catch (error) {
console.warn('[AMLL] 下发 overscan 失败:', error);
}
}
function applyAMLLQualityOptions(player = amllPlayer) {
if (!player) return;
const preset = AMLL_QUALITY_PRESETS[lyricsAnimationMode] || AMLL_QUALITY_PRESETS.visual;
try {
if (typeof player.setEnableBlur === 'function') player.setEnableBlur(preset.enableBlur);
} catch (error) {
console.warn('[AMLL] 下发画质档位失败:', error);
}
applyAMLLOverscan(player);
}
/* ── 歌词行载入（core 0.6.0）────────────────────────────────────────────────
   0.5.1 时代这里有两层绕过：一是拦截 update 跳过首次全量构建，二是给每个行组打
   renderStyles 缓存补丁。两者都以当时的实现为前提，升级后均已不成立：

   1) 0.6.0 的 setLyricLines → rebuildLyricView 内部改用逐步渲染——只在
      commitChanges() 的 isInRenderRange() 为真时才 rebuildElement()，
      并新增行组 isUiDirty 脏标记避免重复写样式。全量构建风暴这一前提消失，
      原有的"拦截 update + 等尺寸就绪 + calcLayout 强制布局"三步 hack 不再需要。
   2) 旧 renderStyles 缓存键（posY/opacity/blur/bgSlideY/isActive/isBgFirst）未覆盖
      scale，而 0.6.0 的行组 renderStyles 还要负责 scale 与背景变换，
      沿用旧键会跳过合法写入、导致被动缩放的行动画卡住，故一并移除。

   保留的只有尺寸守卫：容器隐藏（display:none，size=[0,0]）时不必强行布局，
   等面板可见后由 resizeAMLLPlayer 按真实尺寸触发一次布局即可。 */
async function amllSetLyricLinesNoBurst(player, lines, initialTime) {
player.setLyricLines(lines, initialTime);
const el = (player.getElement && player.getElement()) || player.element;
if (el) {
for (let i = 0; i < 10 && (!player.size || !player.size[1]); i++) {
await new Promise(r => requestAnimationFrame(r));
void el.getBoundingClientRect();
}
}
if (player.size && player.size[1] > 0) {
/* 容器尺寸已就绪：按重建原因强制布局一次，让行落到正确位置。
   0.6.0 的 calcLayout 接受 LayoutReason 值（不再是两个布尔参数），
   传入无效值会在取 LayoutReasonStrategyMap[reason] 后解引用 undefined 抛错。 */
const layoutReason = amllCoreModule?.LayoutReason;
if (layoutReason && typeof player.calcLayout === 'function') {
await player.calcLayout(layoutReason.RebuildView);
}
player.update(0);
}
}
/* 词归一。
 * ★ 这里此前只保留 {startTime, endTime, word} 三个字段，会把 TTML 解析出的
 *   ruby（tts:ruby 注音）、obscene（amll:obscene 不雅用语掩码）、emptyBeat
 *   （amll:empty-beat 空拍）以及 romanWord（逐词音译）全部丢弃——
 *   即上层解析器解析正确、到这里却被抹平，AMLL 核心因此无法渲染注音与掩码。
 *   core 0.6.0 的 LyricWord 支持这些字段，故按存在性透传。
 *   字段语义（实测 ttml 1.0.1）：obscene 为布尔；emptyBeat 为**数值**节拍数
 *   （amll:empty-beat="2"，官方用 parseInt 解析，故 "true" 会得到 NaN 被丢弃，
 *   此处同样按数值透传，不做布尔化以免丢失节拍数）。 */
function normalizeAMLLWord(word, fallbackStart, fallbackEnd) {
const startTime = Number.isFinite(Number(word?.startTime))
? Math.round(Number(word.startTime))
: (Number.isFinite(Number(word?.start)) ? msFromSeconds(word.start, fallbackStart) : fallbackStart);
const endTime = Number.isFinite(Number(word?.endTime))
? Math.round(Number(word.endTime))
: (Number.isFinite(Number(word?.end)) ? msFromSeconds(word.end, fallbackEnd) : fallbackEnd);
const normalized = {
startTime: Math.max(0, startTime),
endTime: Math.max(Math.max(0, startTime) + 1, endTime),
word: String(word?.word ?? word?.text ?? '')
};
if (word?.romanWord) normalized.romanWord = String(word.romanWord);
if (Array.isArray(word?.ruby) && word.ruby.length) {
normalized.ruby = word.ruby
.map(r => ({
startTime: Math.round(Number(r?.startTime) || 0),
endTime: Math.round(Number(r?.endTime) || 0),
word: String(r?.word ?? r?.text ?? '')
}))
.filter(r => r.word && r.endTime > r.startTime);
if (!normalized.ruby.length) delete normalized.ruby;
}
if (word?.obscene !== undefined) normalized.obscene = !!word.obscene;
if (word?.emptyBeat !== undefined) normalized.emptyBeat = word.emptyBeat;
return normalized;
}
function getLyricWordText(word) {
return String(word?.word ?? word?.text ?? '');
}
function joinLyricWordsPreservingSpaces(words) {
return (Array.isArray(words) ? words : [])
.map(getLyricWordText)
.join('');
}
function wordsContainExplicitWhitespace(words) {
return (Array.isArray(words) ? words : [])
.some(word => /\s/.test(getLyricWordText(word)));
}
function shouldAddFallbackLatinSpaces(words) {
if (!Array.isArray(words) || words.length <= 1) return false;
if (wordsContainExplicitWhitespace(words)) return false;
const fullText = joinLyricWordsPreservingSpaces(words);
const hasLatin = /[a-zA-Z\u00C0-\u024F]/.test(fullText);
const hasCJK = /[\u4e00-\u9FFF\u3040-\u309F\u30A0-\u30FF\uAC00-\uD7AF]/.test(fullText);
return hasLatin && !hasCJK;
}
function addFallbackLatinSpaces(words) {
return words.map((word, index) => {
if (index === words.length - 1) return word;
return { ...word, word: getLyricWordText(word) + ' ' };
});
}
function normalizeAMLLLine(line, index = 0, allLines = []) {
const startTime = Number.isFinite(Number(line?.startTime))
? Math.round(Number(line.startTime))
: msFromSeconds(line?.time, 0);
let endTime = Number.isFinite(Number(line?.endTime))
? Math.round(Number(line.endTime))
: (Number.isFinite(Number(line?.end)) ? msFromSeconds(line.end, startTime + 3000) : 0);
if (!endTime || endTime <= startTime) {
// 兜底：向后找第一个时间严格更大的行作为结束时间。
// 不能取"紧邻下一行"（重复时间戳行会命中同时间行）或固定 +5s——
// 否则该行会在窗口内活跃 5 秒，DLP/胶囊的 fg 行选择会被锁死在同一行（高频段"卡死"现象）
let nextStart = 0;
for (let k = index + 1; k < allLines.length; k++) {
const cand = allLines[k];
const candTime = Number.isFinite(Number(cand?.startTime))
? Math.round(Number(cand.startTime))
: (Number.isFinite(Number(cand?.time)) ? msFromSeconds(cand.time, 0) : 0);
if (candTime > startTime) { nextStart = candTime; break; }
}
endTime = nextStart > startTime ? nextStart : startTime + 5000;
}
let words = (Array.isArray(line?.words) ? line.words : [])
.map(word => normalizeAMLLWord(word, startTime, endTime))
.filter(word => word.word && word.endTime > word.startTime);
if (!words.length) {
const fallbackText = String(line?.text || line?.lyric || '').trim() || '♪';
words = [{ startTime, endTime, word: fallbackText }];
}
if (!line._fromTtml && shouldAddFallbackLatinSpaces(words)) {
words = addFallbackLatinSpaces(words);
}
/* 多语言译文列表：官方 parseTTML 产出 [{text, language}]，手写解析器产出 [{lang, text}]，
 * 统一由纯函数库归一（去空、去重、简体优先排序）。列表为空的旧数据退化为单条
 * translatedLyric，保证「只有一条译文」的通路（LRC 翻译、AI 翻译）行为完全不变。 */
const translations = HarmoniaLyricTranslations.normalizeEntries(
Array.isArray(line?.translations) && line.translations.length
? line.translations
: (line?.translatedLyric ? [{ lang: '', text: line.translatedLyric }] : [])
);
const romanizations = HarmoniaLyricTranslations.normalizeEntries(
Array.isArray(line?.romanizations) && line.romanizations.length ? line.romanizations : []
);
return {
words,
translations,
romanizations,
translatedLyric: translations.length
? translations[0].text
: String(line?.translatedLyric ?? line?.translation ?? ''),
romanLyric: String(line?.romanLyric ?? ''),
startTime,
endTime: Math.max(endTime, words[words.length - 1]?.endTime || endTime),
time: startTime / 1000,
isBG: !!line?.isBG,
isDuet: !!line?.isDuet,
agent: String(line?.agent ?? ''),
_fromTtml: line._fromTtml,
text: lineTextFromAMLL({ words, _fromTtml: line._fromTtml })
};
}
function normalizeAMLLLines(lines) {
if (!Array.isArray(lines)) return [];
return lines
.map((line, index) => normalizeAMLLLine(line, index, lines))
.filter(line => line.words.length && line.endTime > line.startTime)
.sort((a, b) => a.startTime - b.startTime);
}
function lineTextFromAMLL(line) {
if (!line || !line.words || line.words.length === 0) return '';
if (line._fromTtml) {
return line.words.map(w => w.word || '').join('');
}
const words = line.words.map(w => w.word || '');
if (words.length === 1) return words[0];
const fullText = words.join('');
const hasCJK = /[\u4e00-\u9FFF\u3040-\u309F\u30A0-\u30FF\uAC00-\uD7AF]/.test(fullText);
if (hasCJK) {
return words.join('');
} else {
return words.join(' ');
}
}
// 行选择共享核心（纯函数，自包含，便于 node 测试）：
// 胶囊歌词与 PiP 桌面歌词共用同一套重叠时间轴处理逻辑（2026-08-02 迁移）。
// fg 主行：普通行最早 → 保持 lastFg（间隙保持）→ 对唱行最早 → 背景行最早
// bgSlots 副行：仅对唱行（isPriorityBg/isDuet）/背景行（isBG），当前活跃（inWindow）即展示
// （快速交替对唱无需与 fg 重叠）；对唱优先、跳过同文本、最多 maxBg 条。
// 多槽（DLP maxBg=2）按开始时间升序（chronological）；
// 单槽（胶囊 maxBg=1）取最新开始者——保证"当前正在唱"的副行接管唯一槽位，
// 避免早行占用槽位导致新行（如对唱连句 B→C）被饿死直到主行切换才显示（2026-08-05 修复）
function computeDesktopLyricLines(amLyricsData, ct, lastFg, maxBg, textOf) {
const txt = textOf || ((line) => line.text || (line.words || []).map(w => w.word || w.text || '').join(''));
const endSec = (ln) => ln.end || (ln.endTime / 1000) || (ln.words && ln.words.length ? (ln.words[ln.words.length - 1].end || ln.words[ln.words.length - 1].endTime / 1000) : 0) || ln.time + 5;
const isBg = (ln) => !!ln.isBG;
const isDuet = (ln) => !ln.isBG && (!!ln.isPriorityBg || !!ln.isDuet);
const inWindow = (amLyricsData || []).filter(ln => ln.time <= ct && ct < endSec(ln));
// 1) 主行：普通行最早 → 保持 lastFg → 对唱行最早 → 背景行最早
let fg = null;
const normals = inWindow.filter(ln => !isBg(ln) && !isDuet(ln));
if (normals.length) fg = normals[0];
else if (lastFg) fg = lastFg;
else {
const duets = inWindow.filter(ln => isDuet(ln));
const bgs = inWindow.filter(ln => isBg(ln));
if (duets.length) fg = duets[0];
else if (bgs.length) fg = bgs[0];
}
	// 2) 副行：仅对唱/背景行，当前活跃（inWindow）即展示；对唱优先、跳过同文本、最多 maxBg 条
	let bgSlots = [];
	if (fg) {
	const fgText = txt(fg);
	const candidates = inWindow.filter(ln => ln !== fg && (isDuet(ln) || isBg(ln)));
	const pool = candidates.filter(ln => txt(ln) !== fgText);
	if (maxBg === 1) {
	// 胶囊单槽：最新开始者优先（当前正在唱的副行），避免早行饿死新行
	pool.sort((a, b) => (isDuet(a) === isDuet(b)) ? (b.time - a.time) : (isDuet(a) ? -1 : 1));
	} else {
	pool.sort((a, b) => (isDuet(a) === isDuet(b)) ? (a.time - b.time) : (isDuet(a) ? -1 : 1));
	}
	bgSlots = pool.slice(0, maxBg);
	}
return { fg, bgSlots };
}
// 迷你播放器歌词胶囊：主行 fg + 追加行 append 选择（胶囊只用 1 条副行）
function computePipLyricLine(amLyricsData, ct, lastFg, textOf) {
const r = computeDesktopLyricLines(amLyricsData, ct, lastFg, 1, textOf);
return { fg: r.fg, append: r.bgSlots[0] || null };
}
// 二分查找第一个开始时间 > ct 的行索引（无则 -1）
function findNextLyricStartIndex(amLyricsData, ct) {
if (!Array.isArray(amLyricsData) || !amLyricsData.length) return -1;
let lo = 0, hi = amLyricsData.length - 1, ans = -1;
while (lo <= hi) {
const mid = (lo + hi) >> 1;
if (amLyricsData[mid].time > ct) { ans = mid; hi = mid - 1; }
else { lo = mid + 1; }
}
return ans;
}
// 自适应同步间隔（纯函数，DLP 与胶囊共用）：
// 常规段保持 baseIntervalMs；高频段（下一行间隔 < base）提前到行边界同步，
// 避免固定 300/500ms 节奏追不上 100~170ms 一行的密集行（否则胶囊看起来"卡死"、DLP 滞后数行）
function computeNextSyncDelayMs(amLyricsData, ct, baseIntervalMs, minIntervalMs = 50) {
const idx = findNextLyricStartIndex(amLyricsData, ct);
if (idx === -1) return baseIntervalMs;
const gapMs = Math.round((amLyricsData[idx].time - ct) * 1000);
if (gapMs < baseIntervalMs) return Math.max(minIntervalMs, gapMs + 30);
return baseIntervalMs;
}
function formatLrcTime(ms) {
const total = Math.max(0, Number(ms) || 0) / 1000;
const minutes = Math.floor(total / 60);
const seconds = Math.floor(total % 60);
const centiseconds = Math.floor((total - Math.floor(total)) * 100);
return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(centiseconds).padStart(2, '0')}`;
}
function serializeAMLLLinesToLrc(lines, field = 'main') {
return (lines || [])
.map(line => {
const text = field === 'translated'
? (line.translatedLyric || '')
: lineTextFromAMLL(line);
return text ? `[${formatLrcTime(line.startTime)}]${text}` : '';
})
.filter(Boolean)
.join('\n');
}
function legacyWordLinesToAMLLLines(wordLines) {
return normalizeAMLLLines((wordLines || []).map((line, index, arr) => {
const next = arr[index + 1];
const startTime = msFromSeconds(line.time, 0);
const endTime = Number.isFinite(Number(line.end))
? msFromSeconds(line.end, startTime + 3000)
: (next ? msFromSeconds(next.time, startTime + 3000) : startTime + 5000);
let words = Array.isArray(line.words) && line.words.length
? line.words.map(word => ({
startTime: msFromSeconds(word.start, startTime),
endTime: msFromSeconds(word.end, endTime),
word: word.text || word.word || ''
}))
: [{ startTime, endTime, word: line.text || '' }];
if (shouldAddFallbackLatinSpaces(words)) {
words = addFallbackLatinSpaces(words);
}
return {
startTime,
endTime,
words,
translatedLyric: line.translation || '',
romanLyric: line.romanLyric || '',
isBG: !!line.isBG || !!line.isBackground,
isDuet: !!line.isDuet
};
}));
}
function lrcResponseToAMLLLines(lyricResponse) {
if (!lyricResponse || !lyricResponse.lyric) return [];
const lyrics = parseLyrics(lyricResponse.lyric);
const translations = parseLyrics(lyricResponse.tlyric || '');
const lyricTimes = lyrics.map(line => line.time);
const transTimes = translations.map(line => line.time);
const mapping = alignMonotonicByTime(lyricTimes, transTimes, 0.6);
return normalizeAMLLLines(lyrics.map((line, index) => {
const startTime = msFromSeconds(line.time, 0);
const next = lyrics[index + 1];
const endTime = next ? msFromSeconds(next.time, startTime + 5000) : startTime + 5000;
const translatedLyric = mapping[index] !== -1 ? (translations[mapping[index]]?.text || '') : '';
/* 逐字时间：parseLyrics 走官方 parseLrcLike 时，LRC A2 / SPL 的行内逐字标记
   （尖括号或方括号形式）会一并解析出 words[]。有逐字信息就保留，
   否则退回「整行一个词」——这也是普通 LRC 的必然结果。 */
const timedWords = (Array.isArray(line.words) ? line.words : [])
.filter(w => Number.isFinite(w.start) && Number.isFinite(w.end) && w.end > w.start)
.map(w => ({
startTime: msFromSeconds(w.start, startTime),
endTime: msFromSeconds(w.end, endTime),
word: w.text,
}));
const words = timedWords.length > 1
? timedWords
: [{ startTime, endTime, word: timedWords[0]?.word ?? line.text }];
return {
startTime,
endTime: Math.max(endTime, words[words.length - 1].endTime),
words,
translatedLyric
};
}));
}
function parseTTMLTimeToMs(value) {
if (!value) return NaN;
const str = String(value).trim();
const plainSeconds = str.match(/^\d+(?:\.\d+)?$/);
if (plainSeconds) return Math.round(parseFloat(str) * 1000);
const clock = str.match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:\.(\d+))?$/);
if (clock) {
const h = parseInt(clock[1] || '0', 10);
const m = parseInt(clock[2] || '0', 10);
const sec = parseInt(clock[3] || '0', 10);
const frac = clock[4] ? parseFloat('0.' + clock[4]) : 0;
return Math.round((h * 3600 + m * 60 + sec + frac) * 1000);
}
const unit = str.match(/^([\d.]+)\s*(ms|s|m|h)$/i);
if (unit) {
const n = parseFloat(unit[1]);
const u = unit[2].toLowerCase();
if (u === 'ms') return Math.round(n);
if (u === 's') return Math.round(n * 1000);
if (u === 'm') return Math.round(n * 60000);
if (u === 'h') return Math.round(n * 3600000);
}
return NaN;
}
function simpleTTMLToAMLLLines(ttmlContent) {
const doc = new DOMParser().parseFromString(ttmlContent, 'application/xml');
if (doc.querySelector('parsererror')) return [];
const TTML_METADATA_NS = 'http://www.w3.org/ns/ttml#metadata';
const XML_NS = 'http://www.w3.org/XML/1998/namespace';
const getAttr = (el, name) => {
if (!el?.getAttribute) return '';
return el.getAttribute(name) || el.getAttribute(name.replace(/^.*:/, '')) || '';
};
const getRole = (el) => String(
getAttr(el, 'ttm:role') ||
el?.getAttributeNS?.(TTML_METADATA_NS, 'role') ||
getAttr(el, 'role') ||
''
).toLowerCase();
const getLang = (el) => String(
getAttr(el, 'xml:lang') ||
el?.getAttributeNS?.(XML_NS, 'lang') ||
getAttr(el, 'lang') ||
''
);
const localNameOf = (node) => String(node?.localName || node?.nodeName || '')
.toLowerCase()
.replace(/^.*:/, '');
const isElementNamed = (node, name) => node?.nodeType === 1 && localNameOf(node) === name;
const getAgentId = (el) => String(
getAttr(el, 'ttm:agent') ||
el?.getAttributeNS?.(TTML_METADATA_NS, 'agent') ||
getAttr(el, 'agent') ||
''
);
let agentElements = [];
if (doc.getElementsByTagNameNS) {
agentElements = Array.from(doc.getElementsByTagNameNS('*', 'agent'));
}
if (!agentElements.length) {
agentElements = [
...Array.from(doc.getElementsByTagName('ttm:agent')),
...Array.from(doc.getElementsByTagName('agent'))
];
}
const agentMeta = new Map();
for (const agentEl of agentElements) {
const id = getAttr(agentEl, 'xml:id') || agentEl?.getAttributeNS?.(XML_NS, 'id') || getAttr(agentEl, 'id');
if (!id) continue;
agentMeta.set(id, {
type: String(getAttr(agentEl, 'type') || '').toLowerCase(),
role: getRole(agentEl)
});
}
const primaryAgentId = Array.from(agentMeta.entries())
.find(([, meta]) => meta.type !== 'other' && !meta.role.includes('other') && !meta.role.includes('background'))?.[0]
|| Array.from(agentMeta.keys())[0]
|| '';
const isSecondaryAgent = (agentId) => {
if (!agentId) return false;
const meta = agentMeta.get(agentId) || {};
return agentId !== primaryAgentId || meta.type === 'other' || meta.role.includes('other') || meta.role.includes('duet');
};
const normalizeLangTag = (lang) => String(lang || '')
.trim()
.replace(/_/g, '-')
.toLowerCase();
const hasHanText = (text) => /[\u3400-\u9FFF\uF900-\uFAFF]/.test(String(text || ''));
/* 中文优先级阶梯与 js/lib/lyric-translations.js 的 chinesePriority 必须逐值一致：
 *   0=简体 / 1=裸 zh / 2=繁体 / 3=无标签但正文是汉字 / 99=非中文。
 * 该库同时被两侧解析通路与翻译小窗消费，改动时需同步（tests/js/lyric-translations.test.js 守护）。 */
const chineseTranslationPriority = (lang, text) => {
const normalized = normalizeLangTag(lang);
if (!normalized) return hasHanText(text) ? 3 : 99;
if (/^zh-(cn|hans|sg|my)(?:-|$)/.test(normalized)) return 0;
if (normalized === 'zh') return 1;
if (/^zh-(tw|hk|mo|hant)(?:-|$)/.test(normalized)) return 2;
return 99;
};
const cleanTranslationText = (text) => String(text || '')
.replace(/\s+/g, ' ')
.trim();
/* span 角色判定。注意判定顺序：先认**显式 role**，再退回「有语言标签但无时序」的隐式约定。
 * 旧实现在 isTranslationSpan 里直接吃「有 lang 无时序」，导致 `ttm:role="x-roman"` 的
 * 音译 span 同时被当成译文（两者都有 xml:lang、都没有时序），
 * 于是一首只有罗马音的歌在面板里变成「有 ja-latn 译文」——译文字段里混进了音译文本。 */
const spanRoleOf = (span) => {
const role = getRole(span);
if (role.includes('translation')) return 'translation';
if (role.includes('roman') || role.includes('romaji') || role.includes('pronunciation') || role.includes('transliteration')) return 'roman';
if (role.includes('x-bg') || role === 'bg' || role.includes('background')) return 'bg';
/* 无显式 role：有语言标签且没有自身时序 → 按社区约定视为译文 */
if (getLang(span) && !getAttr(span, 'begin') && !getAttr(span, 'end')) return 'translation';
return 'word';
};
const isTranslationSpan = (span) => spanRoleOf(span) === 'translation';
const isRomanSpan = (span) => spanRoleOf(span) === 'roman';
const isBackgroundSpan = (span) => spanRoleOf(span) === 'bg';
const appendBoundarySpace = (words, rawText) => {
if (!words.length || !/\s/.test(rawText || '')) return;
const last = words[words.length - 1];
if (last && !/\s$/.test(last.word || '')) last.word += ' ';
};
const directTextOf = (el) => Array.from(el?.childNodes || [])
.filter(node => node.nodeType === 3)
.map(node => node.nodeValue || '')
.join('')
.replace(/\s+/g, ' ')
.trim();
const directTimedTextOf = (el) => Array.from(el?.childNodes || [])
.filter(node => node.nodeType === 3)
.map(node => node.nodeValue || '')
.join('');
const normalizeTTMLTimedWordText = (text) => String(text || '')
.replace(/[\r\n\t]+/g, ' ')
.replace(/ {2,}/g, ' ')
.replace(/^\s+/, '');
/* 收集一行内的**全部**译文（不再只挑一条）。
 * 语义修正：旧实现 `.filter(item => item.priority < 99)` 只保留中文译文，
 * 于是「这首歌只有外文译文」被静默当成「没有译文」——用户无法在小窗里切到它。
 * 现在全部保留，由 selectTranslationText() 按「当前选语」在渲染期决定展示哪条。 */
const collectDirectTranslations = (container) => {
const candidates = Array.from(container?.childNodes || [])
.filter(node => isElementNamed(node, 'span') && isTranslationSpan(node))
.map((node, index) => {
const text = cleanTranslationText(node.textContent || '');
const lang = getLang(node);
return { lang: normalizeLangTag(lang), text, index };
})
.filter(item => item.text);
if (!candidates.length) return [];
candidates.sort((a, b) => chineseTranslationPriority(a.lang, a.text) - chineseTranslationPriority(b.lang, b.text) || a.index - b.index);
return candidates.map(item => ({ lang: item.lang, text: item.text }));
};
/* 音译（罗马音）同样保留语言标签，供翻译小窗判断「这首歌有没有罗马音」。
 * 旧实现只 join 成一个字符串，于是「只有罗马音」的歌在面板里被当成「什么也没有」，
 * 右下角按钮被误隐藏——罗马音也就再也关不掉了。 */
const collectDirectRomanizationEntries = (container) => {
const out = [];
for (const node of Array.from(container?.childNodes || [])) {
if (!isElementNamed(node, 'span') || !isRomanSpan(node)) continue;
const text = cleanTranslationText(node.textContent || '');
if (!text) continue;
out.push({ lang: normalizeLangTag(getLang(node)), text });
}
return out;
};
/* 扁平字段：下游（桌面歌词 / LRC 序列化 / AMLL 的 romanLyric）只认一个字符串，
 * 多段音译仍按历史行为用 ' / ' 拼接。 */
const joinRomanizations = (entries) => entries.map(e => e.text).join(' / ');
const collectFallbackText = (container) => Array.from(container?.childNodes || [])
.map(node => {
if (node.nodeType === 3) return node.nodeValue || '';
if (!isElementNamed(node, 'span')) return '';
if (isTranslationSpan(node) || isRomanSpan(node) || isBackgroundSpan(node)) return '';
return directTextOf(node) || cleanTranslationText(node.textContent || '');
})
.join('')
.replace(/\s+/g, ' ')
.trim();
const collectTimedWords = (container, fallbackStart, fallbackEnd) => {
const words = [];
for (const node of Array.from(container?.childNodes || [])) {
if (node.nodeType === 3) {
appendBoundarySpace(words, node.nodeValue || '');
continue;
}
if (!isElementNamed(node, 'span')) continue;
if (isTranslationSpan(node) || isRomanSpan(node) || isBackgroundSpan(node)) continue;
const wStart = parseTTMLTimeToMs(getAttr(node, 'begin'));
const wEnd = parseTTMLTimeToMs(getAttr(node, 'end'));
const rawTimedText = directTimedTextOf(node) || (node.textContent || '');
const wordText = normalizeTTMLTimedWordText(rawTimedText);
if (!wordText || !wordText.trim()) continue;
const start = Number.isFinite(wStart) ? wStart : fallbackStart;
const end = Number.isFinite(wEnd)
? wEnd
: (Number.isFinite(fallbackEnd) && fallbackEnd > start ? fallbackEnd : start + 3000);
words.push({
startTime: start,
endTime: Math.max(start + 1, end),
word: wordText
});
}
return words;
};
const makeLine = (container, parentStart, parentEnd, options = {}) => {
const begin = getAttr(container, 'begin') || getAttr(container, 'data-begin');
const end = getAttr(container, 'end') || getAttr(container, 'data-end');
const parsedStart = parseTTMLTimeToMs(begin);
const parsedEnd = parseTTMLTimeToMs(end);
const startTime = Number.isFinite(parsedStart) ? parsedStart : parentStart;
let endTime = Number.isFinite(parsedEnd) ? parsedEnd : parentEnd;
if (!Number.isFinite(startTime)) return null;
const words = collectTimedWords(container, startTime, endTime);
if (!Number.isFinite(endTime) || endTime <= startTime) {
endTime = words.length ? Math.max(...words.map(w => w.endTime)) : startTime + 5000;
}
const fallbackText = collectFallbackText(container);
/* 多语言译文：translations 保留全部语言（小窗按需切换），
   translatedLyric 保留「首条」扁平字段——桌面歌词 / LRC 序列化 / 旧下游只认它，
   首条即中文优先排序后的结果，因此这些通路行为不变。 */
const translations = collectDirectTranslations(container);
const romanizations = collectDirectRomanizationEntries(container);
return {
startTime,
endTime,
words: words.length ? words : [{ startTime, endTime, word: fallbackText || '♪' }],
translations,
translatedLyric: translations.length ? translations[0].text : '',
romanizations,
romanLyric: joinRomanizations(romanizations),
isBG: !!options.isBG,
isDuet: !!options.isDuet,
agent: options.agent || getAgentId(container) || '',
_fromTtml: true
};
};
let paragraphs = [];
if (doc.getElementsByTagNameNS) {
paragraphs = Array.from(doc.getElementsByTagNameNS('*', 'p'));
}
if (!paragraphs.length) paragraphs = Array.from(doc.getElementsByTagName('p'));
const lines = [];
for (const p of paragraphs) {
const agentId = getAgentId(p);
const songPart = getAttr(p, 'itunes:song-part') || getAttr(p, 'song-part') || '';
const isSecondary = isSecondaryAgent(agentId);
const isDuet = /duet|right/i.test(songPart) || isSecondary;
const mainLine = makeLine(p, NaN, NaN, { isDuet, isBG: false, agent: agentId });
if (mainLine) { mainLine.isPriorityBg = isSecondary; lines.push(mainLine); }
for (const bgSpan of Array.from(p.childNodes || []).filter(node => isElementNamed(node, 'span') && isBackgroundSpan(node))) {
const bgLine = makeLine(bgSpan, mainLine?.startTime ?? NaN, mainLine?.endTime ?? NaN, { isBG: true, isDuet, agent: agentId });
if (bgLine) lines.push(bgLine);
}
}
return normalizeAMLLLines(lines);
}
/* 官方 parseTTML 输出 → 工程内部行模型 的适配器。
 * 实现与测试均在 js/lib/pure.js（纯函数，node --test 直接覆盖）；
 * 此处为委托封装——main.js 的全局同名包装保证既有调用点不变。
 * 形状差异说明见 pure.js:adaptAmllTtmlLines。 */
function adaptAmllTtmlLines(parsed) {
return HarmoniaLib.adaptAmllTtmlLines(parsed);
}
/* TTML 解析入口。
 * 与旧实现的顺序相反：官方 parseTTML 优先，手写 simpleTTMLToAMLLLines 降级为兜底。
 * 旧实现先跑手写解析、非空即 return，导致官方解析器从未被调用，
 * 于是 TTML 文档中列出的能力全部缺失——最典型的是 Apple Music 风格 Head Sidecar
 * （<iTunesMetadata><translations>/<transliterations>），amll-ttml-db 与社区 TTML
 * 大量使用该写法；此外还有 tts:ruby 注音、amll:obscene、amll:empty-beat。
 * 手写解析器保留为兜底：社区 TTML 格式变体繁多，双路径比单路径更稳。
 *
 * ★ 语言维度必须自己补（2026-11-28）：
 *   官方 toAmllLyrics 把一行的 N 条译文压成 `translatedLyric: (translations[0]).text`，
 *   **语言标签在转换时被丢弃**，且 translations[0] 是文档序第一条——社区 12 语 TTML
 *   里第一条通常是 de-DE，于是主视图直接显示德文（用户抱怨的正是这一点）。
 *   因此这里用同一份 TTML 再跑一次手写解析器，只为拿回「每行的 languages 维度」，
 *   按行时间/词序列做对齐后合并进官方结果；官方结果仍是结构与逐字时序的唯一来源。
 */
function mergeTtmlTranslationLanguages(officialLines, langLines) {
const byStart = new Map();
for (const l of langLines) {
  const key = l.startTime + '|' + l.isBG;
  if (!byStart.has(key)) byStart.set(key, []);
  byStart.get(key).push(l);
}
return officialLines.map(line => {
  const bucket = byStart.get(line.startTime + '|' + line.isBG);
  if (!bucket || !bucket.length) return line;
  /* 同时间点可能有多行（对唱/背景重叠）；取第一行未占用者，避免把不同声部的译文串到一起。 */
  const src = bucket.shift();
  const hasTrans = Array.isArray(src.translations) && src.translations.length;
  const hasRoman = Array.isArray(src.romanizations) && src.romanizations.length;
  if (!hasTrans && !hasRoman) return line;
  const out = { ...line };
  if (hasTrans) {
    out.translations = src.translations;
    out.translatedLyric = pickLineTranslation({ translations: src.translations }) || src.translatedLyric;
  }
  if (hasRoman) {
    out.romanizations = src.romanizations;
    if (!out.romanLyric) out.romanLyric = src.romanLyric;
  }
  return out;
});
}
function parseTTMLContentToAMLLLines(ttmlContent) {
if (amllLyricModule?.parseTTML) {
try {
const adapted = adaptAmllTtmlLines(amllLyricModule.parseTTML(ttmlContent));
const normalized = normalizeAMLLLines(adapted);
if (normalized.length) {
  /* 官方通路缺语言维度 → 用手写解析器补（见上方注释）。手写解析失败不影响主结果。 */
  try {
    const langLines = simpleTTMLToAMLLLines(ttmlContent);
    if (langLines.length) return mergeTtmlTranslationLanguages(normalized, langLines);
  } catch (error) {
    console.warn('[AMLL] 译文语言维度补全失败（不影响歌词显示）:', error);
  }
  return normalized;
}
console.warn('[AMLL] 官方 parseTTML 未解析出歌词行，回退手写解析器');
} catch (error) {
console.warn('[AMLL] parseTTML 失败，回退手写解析器:', error);
}
}
return simpleTTMLToAMLLLines(ttmlContent);
}
async function renderAMLLLines(lines, options = {}) {
lines = filterAMLLCredits(lines);   /* 署名过滤：覆盖全部渲染入口（含非逐字路径） */
lines = ensureWordSpacingForForeignLyrics(lines);
const normalizedLines = normalizeAMLLLines(lines);
updateLyricsAvailability(normalizedLines);   /* 布局判定：无有效歌词 ⟺ 播放卡片居中 */
originalLyricLines = normalizedLines.map(l => ({ ...l }));
rawLyricText = options.rawLyricText ?? serializeAMLLLinesToLrc(normalizedLines, 'main');
rawTlyricText = options.rawTlyricText ?? serializeAMLLLinesToLrc(normalizedLines, 'translated');
const src = options.source || '';
currentLyricSourceKey = src;   /* 界面显示的来源原文，空歌词路径下会被清空 */
if (/ttml/i.test(src))            currentLyricFormat = TTML;
else if (/yrc/i.test(src))        currentLyricFormat = YRC;
else if (/qrc/i.test(src))        currentLyricFormat = QRC;
else if (/krc/i.test(src))        currentLyricFormat = KRC;
else                              currentLyricFormat = LRC;
/* 桌面歌词：仅 TTML 来源保留原文，其他格式清空（防串台）。
   options.rawTTMLText 由 TTML 通路显式传入。 */
rawTTMLText = currentLyricFormat === TTML ? (options.rawTTMLText || rawTTMLText || '') : '';
/* 空歌词时不能残留上一首的来源标识，否则面板会显示「TTML · AMLL 社区库」
   而界面其实写着「暂无歌词」。 */
if (!normalizedLines.length) currentLyricSourceKey = '';
if (!options.skipCache) {
currentLyricRenderLines = normalizedLines;
currentLyricRenderOptions = {
...options,
rawLyricText,
rawTlyricText,
emptyText: options.emptyText || '暂无歌词',
hasRendered: true
};
}
/* 多语言译文面板：必须在渲染前刷新——它决定「默认选语」与「翻译开关初值」，
   渲染管线随后只拿到压平后的 translatedLyric（见 buildLyricLinesForRender）。
   options.skipCache 的原地重渲染（切语言/切开关）不能重算面板，否则会用
   当前已压平的 originalLyricLines 反推语言集合，把多语言信息抹掉。 */
if (!options.skipCache) refreshLyricTrPanel(normalizedLines);
const renderLines = buildLyricLinesForRender(normalizedLines);
resetLegacyLyricsRuntime();
if (!isAMLLRendererMode()) {
	deactivateAMLLRenderer({ clearLines: true });
	setAMLLStatus('', 'hidden');
	if (!renderLines.length) {
	renderLegacyNoLyrics(options.emptyText || '暂无歌词');
	return false;
	}
	renderLegacyLyricLines(renderLines, options.emptyText || '暂无歌词');
	updatePageTitle();
	return true;
	}
	if (!renderLines.length) {
amllActive = false;
setAMLLStatus(options.emptyText || '暂无歌词', 'empty');
try {
const player = await ensureAMLLPlayer();
player.setLyricLines([]);
player.update(0);
} catch (error) {
renderLegacyNoLyrics(options.emptyText || '暂无歌词');
}
return false;
}
try {
	const player = await ensureAMLLPlayer();
	const currentMs = Math.round((audioPlayer.currentTime || 0) * 1000);
	await amllSetLyricLinesNoBurst(player, renderLines, currentMs);
	player.setCurrentTime(currentMs, true);
player.update(0);
if (audioPlayer.paused || audioPlayer.ended) { pauseAMLLPlayer(); } else { resumeAMLLPlayer(); }
startAMLLFrameLoop();
amllActive = true;
setAMLLStatus('', 'hidden');
amLyricsData = renderLines;
updatePageTitle();
return true;
} catch (error) {
console.error('[AMLL] 渲染失败，使用兼容渲染:', error);
lastAmlLError = error;
renderLegacyLyricLines(renderLines, options.emptyText || '暂无歌词');
return false;
}
}
function renderLegacyNoLyrics(text = '暂无歌词') {
deactivateAMLLRenderer({ clearLines: true });
amLyrics.classList.add('amll-player-host');
amLyrics.innerHTML = '';
const div = document.createElement('div');
div.className = 'item highlight';
div.style.transform = 'translateZ(0)';
const p = document.createElement('p');
p.textContent = text;
div.appendChild(p);
amLyrics.appendChild(div);
amLyricsData = [];
setAMLLStatus('', 'hidden');
}
/* ── Legacy 歌词渲染（.item + .word-lyric + --p 单通路）────────────────────
   渲染对唱 / 背景行 / 重叠时间轴的结构字段在数据层保留（isBG / isDuet /
   isPriorityBg / agent），供桌面歌词与 PiP 复用；DOM 层统一走旧实现。 */
/* 字号 / 尺寸变化后的统一重测入口（旧通路重算 lyricsHeightsPrefix）。
   防抖 80ms：滑块拖动时 input 高频触发，逐次重测会强制同步布局（掉帧）。
   安全前提：启动时 applySizeScale 就会调一次（此时还没渲染歌词），因此这里必须
   在无歌词数据时静默返回，不能假定已经渲染过。 */
let _lyricsRelayoutTimer = 0;
function scheduleLyricsRelayout() {
clearTimeout(_lyricsRelayoutTimer);
_lyricsRelayoutTimer = setTimeout(() => {
_lyricsRelayoutTimer = 0;
if (amLyricsData.length) {
LYRICS_OFFSET = calculateLyricsOffset();
rebuildLyricsMetrics(amLyricsData);
const idx = lastLyric >= 0 ? lastLyric : 0;
UpdateLyricsLayout(idx, [idx], amLyricsData, 0);
}
}, 80);
}
function renderLegacyLyricLines(lines, emptyText = '暂无歌词') {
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
if (!legacyLines.length) {
renderLegacyNoLyrics(emptyText);
return;
}
amLyrics.innerHTML = '';
amLyricsData = legacyLines;
const fragment = document.createDocumentFragment();
legacyLines.forEach(line => {
const div = document.createElement('div');
div.className = 'item';
div.dataset.time = line.time;
div.style.transform = 'translateZ(0)';
const p = document.createElement('p');
if (line.words && line.words.length > 0) {
const newSpans = [];
line.words.forEach((w, idx) => {
const wordText = w.text;
const isChinese = /^[\u4e00-\u9fff]+$/.test(wordText);
{
const span = document.createElement('span');
span.className = 'word-lyric';
span.textContent = wordText;
span.dataset.t = wordText;
span.dataset.wstart = w.start;
span.dataset.wend = w.end;
span.style.setProperty('--p', '0%');
p.appendChild(span);
newSpans.push(span);
}
let needSpace = false;
if (line._fromTtml) {
needSpace = false;
} else if (isChinese) {
if (idx < line.words.length - 1) {
const nextWord = line.words[idx + 1].text;
const isNextChinese = /^[\u4e00-\u9fff]+$/.test(nextWord);
if (!isNextChinese) needSpace = true;
}
} else {
if (idx !== line.words.length - 1) needSpace = true;
}
if (needSpace) {
p.appendChild(document.createTextNode(' '));
}
});
line.wordSpans = newSpans;
newSpans.forEach(span => {
span.__lastWordProgress = 0;
span.__wordWasActive = false;
});
} else {
p.textContent = line.text;
line.wordSpans = [];
}
div.appendChild(p);
if (line.romanLyric) {
const roman = document.createElement('p');
roman.className = 'lyric-roman';
roman.textContent = line.romanLyric;
roman.style.cssText = 'margin-top:8px;opacity:.72;font-weight:400;letter-spacing:.2px;';
div.appendChild(roman);
}
if (line.translation) {
const trans = document.createElement('p');
trans.className = 'lyric-translation';
trans.textContent = line.translation;
trans.style.cssText = 'margin-top:8px;opacity:.7;font-weight:400;';
div.appendChild(trans);
}
line.ele = div;
fragment.appendChild(div);
});
amLyrics.appendChild(fragment);
const freshItems = amLyrics.querySelectorAll('.item');
freshItems.forEach(item => { item.style.transition = 'none'; });
requestAnimationFrame(() => {
LYRICS_OFFSET = calculateLyricsOffset();
rebuildLyricsMetrics(amLyricsData);
const currentTime = audioPlayer.currentTime || 0;
lastLyric = -1;
lastTitleLyricIndex = -1;
updateAMLyricsHighlight(currentTime);
if (lastLyric >= 0) {
UpdateLyricsLayout(lastLyric, [lastLyric], amLyricsData, 0);
} else {
UpdateLyricsLayout(0, [0], amLyricsData, 0);
}
requestAnimationFrame(() => {
freshItems.forEach(item => { item.style.transition = ''; });
applyLyricsItemTransitions();
if (!audioPlayer.paused && !audioPlayer.ended) {
startWordLyricLoop();
}
});
});
setAMLLStatus('', 'hidden');
}
function normalizeNeteaseSearchText(value) {
return String(value || '')
.replace(/[（(].*?[）)]/g, ' ')
.replace(/\b(?:feat\.?|ft\.?|with|version|ver\.?|remaster(?:ed)?|live|伴奏|纯享|完整版|原声带|ost|theme song)\b/ig, ' ')
.replace(/[\[\]【】《》<>『』「」]/g, ' ')
.replace(/\s+/g, ' ')
.trim();
}
function splitArtistCandidates(artist) {
const text = Array.isArray(artist) ? artist.filter(Boolean).join(' ') : String(artist || '');
return [...new Set(text
.split(/[、,，/&+;；\s]+/)
.map(x => normalizeNeteaseSearchText(x))
.filter(Boolean))];
}
function getNeteaseSearchResultItems(data) {
if (Array.isArray(data)) return data;
if (Array.isArray(data?.result?.songs)) return data.result.songs;
if (Array.isArray(data?.data)) return data.data;
if (Array.isArray(data?.songs)) return data.songs;
return [];
}
function getNeteaseCandidateId(item) {
return String(item?.id || item?.songId || item?.lyric_id || item?.lyricId || '').trim();
}
function getNeteaseCandidateArtistText(item) {
const artists = item?.artists || item?.ar || item?.artist || item?.singers || item?.SingerName;
if (Array.isArray(artists)) {
return artists.map(a => typeof a === 'string' ? a : (a?.name || a?.alias?.[0] || '')).filter(Boolean).join(' ');
}
return String(artists || '');
}
function scoreNeteaseCandidate(item, cleanName, artistCandidates) {
const candidateName = normalizeNeteaseSearchText(item?.name || item?.songName || item?.title || '');
const candidateArtist = normalizeNeteaseSearchText(getNeteaseCandidateArtistText(item));
const targetName = cleanName.toLowerCase();
const itemName = candidateName.toLowerCase();
let score = 0;
if (targetName && itemName === targetName) score += 1000;
else if (targetName && (itemName.includes(targetName) || targetName.includes(itemName))) score += 45;
for (const artist of artistCandidates) {
const a = artist.toLowerCase();
if (!a) continue;
if (candidateArtist.toLowerCase().includes(a)) score += 18;
}
if (getNeteaseCandidateId(item)) score += 5;
return score;
}
function buildNeteaseSearchQueriesForSong(song) {
const rawName = String(song?.name || song?.songName || song?.title || '').trim();
const cleanName = normalizeNeteaseSearchText(rawName) || rawName;
const artistCandidates = splitArtistCandidates(song?.artist || song?.artists || song?.singer);
const primaryArtist = artistCandidates[0] || '';
const album = normalizeNeteaseSearchText(song?.album || song?.albumName || '');
const candidates = [
`${cleanName} ${artistCandidates.join(' ')}`.trim(),
`${cleanName} ${primaryArtist}`.trim(),
`${rawName} ${primaryArtist}`.trim(),
album ? `${cleanName} ${album}`.trim() : '',
cleanName,
rawName
];
return [...new Set(candidates.map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean))];
}
async function resolveNeteaseSongId(song, options = {}) {
if (!song) return '';
const { forceSearch = false, bypassCache = false, count = 5 } = options || {};
const source = getSongSource(song);
if (!forceSearch && source === 'netease') {
return String(song.songId || song.id || song.lyric_id || '').trim();
}
const queries = buildNeteaseSearchQueriesForSong(song);
if (!queries.length) return '';
// v3: 精确匹配护栏版本，破坏旧缓存（含加权错误数据）
const cacheKey = `v4::${forceSearch ? 'force' : 'auto'}::${queries.join(' | ')}`;
if (!bypassCache && neteaseIdResolveCache.has(cacheKey)) return neteaseIdResolveCache.get(cacheKey);
const cleanName = normalizeNeteaseSearchText(song?.name || song?.songName || song?.title || '');
let lastError = null;
/* 统一走 Harmonia 自有搜索服务：只发一次请求，只取候选关键词中的首个查询。
 *
 * 为什么不再扇出 6 路并发：那 6 路此前直连第三方聚合站的搜索接口，
 * 既打满预取额度，又把歌词链路的可用性绑在一个外部服务上。歌词复搜只需要
 * 「拿到一个够用的网易云 ID」，多查询兜底并非必要。
 *
 * 参数对齐 Harmonia API 的 /search 契约：
 *   keywords = 首个候选查询、limit = count、type = 1（网易云单曲）。
 * 响应沿用 getNeteaseSearchResultItems 的多形态兼容（data / result.songs / songs）。
 *
 * _priority: 1 —— 这是「为拿歌词 ID 而做的辅助搜索」，属预取档，
 * 不该抢占用户点播/搜索的额度；调度器按 host 并发上限自动排队。 */
const query = queries[0];
const url = new URL('https://api.harmoniamusicplayer.dpdns.org/search');
url.searchParams.set('keywords', query);
url.searchParams.set('limit', String(count));
url.searchParams.set('type', '1');
let items = [];
try {
const response = await wrappedFetch(url.toString(), { _priority: 1 });
if (!response.ok) throw new Error(`HTTP ${response.status}`);
const data = await response.json();
items = getNeteaseSearchResultItems(data).filter(item => getNeteaseCandidateId(item));
} catch (error) {
lastError = error;
}
if (items.length) {
/* 直接取首条：Harmonia /search 已按网易云相关度排序，首条即最优候选。
   不做歌名/歌手二次筛选 —— 歌名经 normalizeNeteaseSearchText 归一后常与平台方
   标题（含 (From "…") / Soundtrack Version 等后缀）不字面相等，严格匹配反而
   会把正确答案筛掉。 */
const firstId = getNeteaseCandidateId(items[0]);
if (firstId) {
neteaseIdResolveCache.set(cacheKey, firstId);
console.log('[AMLL] Harmonia 搜索命中:', query, '=>', firstId, 'name=' + (items[0]?.name || ''));
return firstId;
}
}
console.log('[AMLL] Harmonia 搜索未返回可用结果:', query, '(目标:', cleanName, ')');
if (lastError) {
console.warn('[AMLL] 网易云 ID 匹配失败:', query, lastError);
} else {
console.warn('[AMLL] 网易云 ID 匹配失败，未返回可用结果:', query);
}
neteaseIdResolveCache.set(cacheKey, '');
return '';
}
/* TTML 取稿：两源并发竞速。
 *
 * 为什么不再用 AMLL_TTML_DB_BASE 单源：实测 amlldb.bikonoo.com 在浏览器里
 * 只要请求带 Origin 就直接返回 403（curl 不带 Origin 才是 200 → 302 → 200）。
 * 也就是说「镜像站优先」这个设置在网页端恒失败，单源策略必然退化成
 * 「总是拿不到 TTML」。故两个源永远并发，任一成功即用；设置里的单选
 * 只决定顺序（首选的源先发起，让正常网络下仍走用户偏好的那个）。
 *
 * 失败语义：两源都失败才抛。任一成功即返回 { content, url, source }。 */
async function fetchAMLLTTMLByNeteaseId(neteaseId, options = {}) {
if (!neteaseId) throw new Error('缺少网易云歌曲 ID');
const urls = HarmoniaLyricsMatch.buildTtmlProbeUrls(
  neteaseId,
  localStorage.getItem(AMLL_TTML_SOURCE_KEY) === 'github' ? 'github' : 'mirror'
);
if (!urls.length) throw new Error('缺少网易云歌曲 ID');
const results = await Promise.allSettled(urls.map(async (url) => {
  const ctrl = new AbortController();
  /* 性能优化：TTML 社区库命中与否通常 <1s 可知，3s 超时让 fallback 快速进入官方接口 */
  const to = setTimeout(() => ctrl.abort(), 3000);
  try {
    const response = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
    if (!response.ok) throw new Error(`${describeTtmlUrlSource(url)} 请求失败 HTTP ${response.status}`);
    const content = await response.text();
    if (!content || !HarmoniaLyricsMatch.isTtmlDocument(content)) throw new Error(`${describeTtmlUrlSource(url)} 内容不是 TTML`);
    return { content, url, source: describeTtmlUrlSource(url) };
  } finally { clearTimeout(to); }
}));
for (const r of results) {
  if (r.status === 'fulfilled') return r.value;
}
const reasons = results.map(r => r.reason && r.reason.message).filter(Boolean).join('；');
throw new Error('TTML 两源均不可用' + (reasons ? '：' + reasons : ''));
}
/* URL → 人话来源名。日志与错误提示里直接写域名会让用户看不懂。 */
function describeTtmlUrlSource(url) {
return /githubusercontent\.com/i.test(String(url || '')) ? 'GitHub 社区库' : '镜像站';
}
/* 官方歌词主分支的 AI 翻译回填。
   背景：processLyricTranslation 只被下方 gdstudio 兜底分支调用，而官方接口对绝大多数歌曲都能
   返回 LRC/逐字歌词 → 主分支命中后直接 return，用户选的「翻译所有外语歌 / 翻译所有歌曲」在这条
   通路上完全不生效。此处让两条主分支也接入同一个决策函数。
   为什么不用 processLyricTranslation 的回填：它产出的 tlyric 是「原文 => 译文」文本，没有时间轴，
   下游 lrcResponseToAMLLLines 靠 alignMonotonicByTime 按时间对齐 → 对不上，译文中会整段丢失。
   故统一走 translateKugouLyrics：它按行索引返回 {index, text, trans}，与 wordLines 一一对应。

   ⚠️ rawLyricText 必须传**含时间轴**的原文：classifyLyricLanguage 只对 ^[mm:ss.xx] 行计数，
   传剥掉时间轴的纯文本会恒得 total=0 → verdict='unknown' → 默认档（仅翻译无译版）在官方通路上
   退化成「从不翻译」的死代码。 */
async function applyOfficialAiTranslation(wordLines, rawLyricText) {
	if (!translationSettings.enabled || !Array.isArray(wordLines) || !wordLines.length) return wordLines;
	// 官方自带译文占比达 30% 时视作「已有译文」，默认档不重复翻译
	const filled = wordLines.filter(l => l.translation && String(l.translation).trim()).length;
	const hasBuiltinTrans = filled > wordLines.length * 0.3;
	/* 判定只做一次：结论以 skipScopeGate 传给 translateKugouLyrics。
	   若让内层再判一次，两处判据不同（此处按整篇原文、内层按逐行 CJK 比例）会分叉——
	   例如纯中文歌词 + all-foreign：外层放行、内层否决，用户看到「正在翻译」却什么都拿不到。 */
	if (!shouldTranslateLyricText(String(rawLyricText || ''), hasBuiltinTrans, translationSettings.scope)) return wordLines;
	try {
		showError('正在翻译歌词...', 3000);
		const translations = await translateKugouLyrics(wordLines, { skipScopeGate: true, pathKey: 'netease-official' });
		if (Array.isArray(translations) && translations.length) {
			for (const t of translations) {
				if (wordLines[t.index] && t.trans) wordLines[t.index].translation = t.trans;
			}
		}
	} catch (error) {
		/* 翻译是增强而非阻塞：失败只告警，绝不让歌词因此显示不出来 */
		console.warn('[翻译] 官方歌词翻译失败，继续使用原文:', error);
	}
	return wordLines;
}
async function fetchOfficialNeteaseLyricLines(neteaseId) {
if (!neteaseId) return { lines: [], rawLyricText: '', rawTlyricText: '' };
try {
const lyricJson = await fetchNeteaseLyricAll(neteaseId);
const yrcText = lyricJson?.yrc?.lyric || '';
const qrcText = lyricJson?.qrc?.lyric || '';
const lrcText = lyricJson?.lrc?.lyric || '';
const tlyricText = lyricJson?.tlyric?.lyric || '';
const wordLyricText = yrcText || qrcText;
const wordSource = yrcText ? YRC : (qrcText ? QRC : null);
if (wordLyricText && wordLyricText.trim()) {
const wordLines = filterLyricCredits(parseWordLyrics(wordLyricText, wordSource));
const lrcLines = parseLyrics(lrcText || '');
const tLines = parseLyrics(tlyricText || '');
const lrcToT = alignMonotonicByTime(lrcLines.map(x => x.time), tLines.map(x => x.time), 1.2);
const lrcTranslations = lrcLines.map((_, i) => {
const ti = lrcToT[i];
return ti !== -1 ? (tLines[ti]?.text || '') : '';
});
const offset = estimateOffset(wordLines.map(x => x.time), lrcLines.map(x => x.time));
const wrdToLrc = alignMonotonicByTime(wordLines.map(x => x.time + offset), lrcLines.map(x => x.time), 1.5);
wordLines.forEach((line, i) => {
const li = wrdToLrc[i];
if (li !== -1 && lrcTranslations[li]) line.translation = lrcTranslations[li];
});
// 主分支接入用户选择的 AI 翻译（官方自带译文已在上方映射进 line.translation）
// 传入含时间轴的原文：classifyLyricLanguage 只对 ^[mm:ss.xx] 行计数，传纯文本会恒判 unknown。
// lrcText 缺失时用 wordLines 现合成一份 LRC（判定口径与「实际要翻的内容」一致）。
await applyOfficialAiTranslation(wordLines,
lrcText || serializeAMLLLinesToLrc(legacyWordLinesToAMLLLines(wordLines), 'main'));
return {
lines: legacyWordLinesToAMLLLines(wordLines),
rawLyricText: lrcText || yrcText || qrcText,
rawTlyricText: tlyricText,
source: `netease-${wordSource}`
};
}
if (lrcText && lrcText.trim()) {
/* 未启用翻译时逐字节走原路径（零回归）；启用时才解析成 wordLines 做按行回填。
   注释链路：lrcResponseToAMLLLines(=parseLyrics + alignMonotonicByTime) 与下方回填同源，
   故启用翻译时两者对原文行的产出一致，差别仅在 translation 字段。 */
if (!translationSettings.enabled) {
return {
lines: lrcResponseToAMLLLines({ lyric: lrcText, tlyric: tlyricText }),
rawLyricText: lrcText,
rawTlyricText: tlyricText
};
}
const lrcWordLines = parseLyrics(lrcText).map(l => ({ ...l, text: l.text || '' }));
if (tlyricText && tlyricText.trim()) {
const lrcT = parseLyrics(tlyricText);
/* 容差必须是 0.6：与 disabled 路径的 lrcResponseToAMLLLines 内部口径一致。
   若这里用 1.2，用户只要打开翻译开关（哪怕 scope 决定一行都不翻）就会改变官方译文的
   对齐结果 → 同一首歌渲染不同，零回归不成立。 */
const tmap = alignMonotonicByTime(lrcWordLines.map(x => x.time), lrcT.map(x => x.time), 0.6);
lrcWordLines.forEach((line, i) => {
const ti = tmap[i];
if (ti !== -1 && lrcT[ti]?.text) line.translation = lrcT[ti].text;
});
}
await applyOfficialAiTranslation(lrcWordLines, lrcText);
const aiLines = legacyWordLinesToAMLLLines(lrcWordLines);
/* rawTlyricText 语义保持：优先沿用平台自带译文文本；仅当本次真的产生了 AI 译文
   （原本无译文）时才用它替换，避免破坏「字段原本为空」的既有语义。 */
const hasAiTranslation = lrcWordLines.some(l => l.translation && String(l.translation).trim());
return {
lines: aiLines.length ? aiLines : lrcResponseToAMLLLines({ lyric: lrcText, tlyric: tlyricText }),
rawLyricText: lrcText,
rawTlyricText: (tlyricText && tlyricText.trim()) ? tlyricText
: (hasAiTranslation ? serializeAMLLLinesToLrc(aiLines, 'translated') : tlyricText)
};
}
} catch (error) {
console.warn('[AMLL] 网易云官方接口获取失败，尝试通用歌词接口:', error);
}
const fallbackLyric = await fetchLyrics(neteaseId, 'netease');
if (!fallbackLyric) return { lines: [], rawLyricText: '', rawTlyricText: '' };
const processed = await processLyricTranslation(fallbackLyric);
return {
lines: lrcResponseToAMLLLines(processed),
rawLyricText: processed?.lyric || '',
rawTlyricText: processed?.tlyric || ''
};
}
async function requestLyricsOnlyForSong(song) {
const songSource = getSongSource(song);
const songName = song?.name || '未知歌曲';
const artist = Array.isArray(song?.artist) ? song.artist.filter(Boolean).join(' ') : (song?.artist || '');
setAMLLStatus('正在请求歌词…', 'loading');
const shouldForceNeteaseTtmlLookup = getSongSource(song) === 'kugou' || isKugouSongLike(song);
let neteaseId = '';
try {
if (shouldForceNeteaseTtmlLookup) {
setAMLLStatus('正在通过网易云模糊搜索匹配 TTML…', 'loading');
console.log('[AMLL] 酷狗源强制执行网易云模糊搜索，并优先尝试社区 TTML。');
}
neteaseId = await resolveNeteaseSongId(song, {
forceSearch: shouldForceNeteaseTtmlLookup,
bypassCache: shouldForceNeteaseTtmlLookup,
count: shouldForceNeteaseTtmlLookup ? 8 : 5
});
} catch (error) {
console.warn('[AMLL] 网易云 ID 解析异常:', error);
}
if (neteaseId) {
try {
if (isAMLLRendererMode()) {
await ensureAMLLPlayer();
}
/* 性能优化：TTML 优先，但 fallback（酷狗 KRC / 网易云官方）并行预取——
   等待 TTML 的 3s 窗口内 fallback 已就绪，TTML 失败/超时后立即使用，无需二次等待。 */
const officialNeteaseIdFallback = neteaseId || (songSource === 'netease' ? (song?.lyric_id || song?.songId || song?.id) : '');
const ttmlPromise = fetchAMLLTTMLByNeteaseId(neteaseId).catch(() => null);
const fallbackPromise = (async () => {
  try {
    if (songSource === 'kugou') {
      return await fetchKugouWordLyricsWithNeteaseTranslation(songName, artist, song?.hash);
    }
    if (officialNeteaseIdFallback) {
      return await fetchOfficialNeteaseLyricLines(officialNeteaseIdFallback);
    }
    return null;
  } catch (_) { return null; }
})();
const ttmlResult = await Promise.race([
  ttmlPromise,
  new Promise(res => setTimeout(() => res('__ttml_timeout__'), 3000))
]);
if (ttmlResult && ttmlResult !== '__ttml_timeout__') {
  const lines = parseTTMLContentToAMLLLines(ttmlResult.content);
  if (lines.length) {
    await renderAMLLLines(lines, {
      source: 'amll-ttml-db',
      rawLyricText: serializeAMLLLinesToLrc(lines, 'main'),
      rawTlyricText: serializeAMLLLinesToLrc(lines, 'translated'),
      /* 桌面歌词：直传原始 TTML，保留多声部/背景人声/重叠时间轴 */
      rawTTMLText: ttmlResult.content
    });
    console.log('[AMLL] 已使用社区 TTML 歌词:', ttmlResult.url);
    sendCurrentLyricsToDesktop();
    return;
  }
  console.warn('[AMLL] TTML 未解析出有效歌词行，使用已就绪的 fallback');
} else {
  console.warn('[AMLL] TTML 超时或不可用，使用已就绪的 fallback');
}
const fb = await fallbackPromise;
if (fb && songSource === 'kugou' && Array.isArray(fb) && fb.length) {
  await displayKugouWordLyrics(fb);
  console.log('[AMLL] 已使用酷狗 KRC 逐字歌词（并行 fallback）');
  sendCurrentLyricsToDesktop();
  return;
}
if (fb && fb.lines && fb.lines.length) {
  await renderAMLLLines(fb.lines, {
    source: fb.source || 'netease-official',
    rawLyricText: fb.rawLyricText || serializeAMLLLinesToLrc(fb.lines, 'main'),
    rawTlyricText: fb.rawTlyricText || serializeAMLLLinesToLrc(fb.lines, 'translated')
  });
  console.log('[AMLL] 已使用网易云官方歌词（并行 fallback）');
  sendCurrentLyricsToDesktop();
  return;
}
console.warn('[AMLL] 并行 fallback 均不可用，进入旧兜底链');
} catch (error) {
console.warn('[AMLL] 社区 TTML 异常，进入下一优先级:', error);
}
} else {
console.warn('[AMLL] 无法解析网易云 ID，跳过社区 TTML');
}
if (songSource === 'kugou') {
try {
const finalLines = await fetchKugouWordLyricsWithNeteaseTranslation(songName, artist, song?.hash);
if (finalLines && finalLines.length) {
await displayKugouWordLyrics(finalLines);
console.log('[AMLL] 已使用酷狗 KRC 逐字歌词');
sendCurrentLyricsToDesktop();
return;
} else {
throw new Error('酷狗 KRC 歌词为空');
}
} catch (error) {
console.warn('[AMLL] 酷狗 KRC 歌词失败，进入网易云官方兜底:', error);
}
}
const officialNeteaseId = neteaseId || (songSource === 'netease' ? (song?.lyric_id || song?.songId || song?.id) : '');
if (officialNeteaseId) {
try {
const official = await fetchOfficialNeteaseLyricLines(officialNeteaseId);
if (official.lines.length) {
await renderAMLLLines(official.lines, {
source: official.source || 'netease-official',
rawLyricText: official.rawLyricText || serializeAMLLLinesToLrc(official.lines, 'main'),
rawTlyricText: official.rawTlyricText || serializeAMLLLinesToLrc(official.lines, 'translated')
});
console.log('[AMLL] 已使用网易云官方歌词');
sendCurrentLyricsToDesktop();
return;
}
} catch (error) {
console.warn('[AMLL] 网易云官方歌词兜底失败:', error);
}
}
await renderAMLLLines([], { emptyText: '暂无歌词' });
sendCurrentLyricsToDesktop();
}
async function fetchLyrics(lyricId, source = currentSettings.source) {
try {
const r = await wrappedFetch(`https://music-api.gdstudio.xyz/api.php?types=lyric&source=${source}&id=${lyricId}`);
if (!r.ok) throw new Error('无法获取歌词');
return await r.json();
} catch (e) {
console.error('Error fetching lyrics:', e);
return null;
}
}
/* 官方 AMLL 行 → 工程既有「逐字歌词行」形状。
 * 工程内部有两条数据形态：逐字行（time/end/words[].{start,end,text}，来自各平台接口）
 * 与 AMLL 行（startTime/endTime/words[].word）。此处把前者所需要的字段从官方输出映射回来，
 * 以免下游 filterLyricCredits / legacyWordLinesToAMLLLines / 翻译对齐全部改写。
 * 实现与测试在 js/lib/pure.js。 */
function amllLinesToLegacyWordLines(lines) {
return HarmoniaLib.amllLinesToLegacyWordLines(lines);
}
/* 网易云逐字（YRC）/ QQ 音乐逐字（QRC）解析。
 * 官方 parser 优先：相比原手写正则，官方实现额外完成文档
 * （https://amll.dev/guides/lyric/formats#网易云逐字与-qq-音乐逐字）明确描述的行为：
 *   - 整行被圆括号包裹 → 识别为背景人声行并去除括号；
 *   - 不含时间戳的圆括号按歌词正文处理（QRC），而非被正则吞掉；
 *   - 词尾空白按格式规范合并到前一个词，不做跨词合并。
 * 手写实现降级为兜底：应对格式变体与官方 parser 抛错的场景。
 * 注意 KRC 是酷狗私有格式，走独立的 parseKugouKrc，不在此列。 */
function parseWordLyrics(wordLyricText, format = 'yrc') {
if (!wordLyricText || typeof wordLyricText !== 'string') return [];
const isQrc = format === QRC || /qrc/i.test(String(format));
const officialParser = isQrc ? amllLyricModule?.parseQrc : amllLyricModule?.parseYrc;
if (typeof officialParser === 'function') {
try {
const parsed = amllLinesToLegacyWordLines(officialParser(wordLyricText));
if (parsed.length) return parsed;
console.warn('[AMLL] 官方 ' + (isQrc ? 'parseQrc' : 'parseYrc') + ' 未解析出歌词行，回退手写解析器');
} catch (error) {
console.warn('[AMLL] 官方 ' + (isQrc ? 'parseQrc' : 'parseYrc') + ' 失败，回退手写解析器:', error);
}
}
return parseWordLyricsLegacy(wordLyricText);
}
function parseWordLyricsLegacy(yrcText, format = 'yrc') {
if (!yrcText || typeof yrcText !== 'string') return [];
const lines = yrcText.split('\n').filter(x => x.trim());
const result = [];
for (const line of lines) {
const lineMatch = line.match(/^\[(\d+),(\d+)\]/);
if (!lineMatch) continue;
const lineStart = parseInt(lineMatch[1], 10);
const lineDur = parseInt(lineMatch[2], 10);
const rest = line.replace(/^\[\d+,\d+\]/, '');
const hasKrcTags = /<(\d+),\d+,\d+>/.test(rest);
const wordRe = hasKrcTags
? /<(\d+),(\d+),\d+>([^<]*)/g
: /\((\d+),(\d+),(\d+)\)([^()]+)/g;
const words = [];
let m;
while ((m = wordRe.exec(rest)) !== null) {
const wStart = parseInt(m[1], 10);
const wDur = parseInt(m[2], 10);
const text = (m[4] || '').replace(/\\n/g, '');
if (text.length === 0) continue;
if (hasKrcTags) {
words.push({
start: (lineStart + wStart) / 1000,
end: (lineStart + wStart + wDur) / 1000,
text
});
} else {
words.push({
start: wStart / 1000,
end: (wStart + wDur) / 1000,
text
});
}
}
if (words.length === 0) {
const fallbackText = rest
.replace(/\(\d+,\d+,\d+\)/g, '')
.replace(/<(\d+),\d+,\d+>/g, '')
.replace(/\\n/g, '');
if (fallbackText.trim()) {
result.push({
time: lineStart / 1000,
end: (lineStart + lineDur) / 1000,
words: [],
text: fallbackText.trim(),
translation: ''
});
}
continue;
}
result.push({
time: lineStart / 1000,
end: (lineStart + lineDur) / 1000,
words,
text: joinLyricWordsPreservingSpaces(words),
translation: ''
});
}
return result.sort((a, b) => a.time - b.time);
}
async function fetchNeteaseLyricAll(songId, { bypassCache = false } = {}) {
const baseUrl =
`https://music.163.com/api/song/lyric` +
`?id=${encodeURIComponent(songId)}&lv=1&tv=1&yv=1&qv=1`;
const proxies = [];
if (lyricsSettings.neteaseProxy) {
proxies.push(lyricsSettings.neteaseProxy);
}
proxies.push(...BUILTIN_NETEASE_PROXIES);
	// 并行发起所有代理请求，取最先成功的
	/* 优先级 1（预取档）：逐字歌词是增强而非阻塞，不该与用户点播抢额度。 */
	const results = await Promise.allSettled(proxies.map(async (proxy) => {
		try {
			const url = proxy.includes('?')
			? `${proxy}${encodeURIComponent(baseUrl)}`
			: `${proxy}${baseUrl}`;
			const r = await wrappedFetch(url, {
				method: 'GET',
				headers: {
					'Accept': 'application/json'
				},
				_priority: 1,
				...(bypassCache ? { cache: 'no-store', timeout: 30000 } : { timeout: 30000 })
			});
			if (!r.ok) throw new Error(`HTTP ${r.status}`);
			const data = await r.json();
			if (data && (data.lrc || data.yrc || data.qrc)) {
				console.log('[逐字歌词] 使用代理成功:', proxy);
				return data;
			}
			throw new Error('代理返回无歌词数据');
		} catch (e) {
			console.warn('[逐字歌词] 代理失败:', proxy, e);
			throw e;
		}
	}));
	for (const result of results) {
		if (result.status === 'fulfilled') return result.value;
	}
	throw new Error('所有代理均不可用');
}
async function displayAMWordLyrics(neteaseLyricJson) {
const yrcText = neteaseLyricJson?.yrc?.lyric || '';
const qrcText = neteaseLyricJson?.qrc?.lyric || '';
const lrcText = neteaseLyricJson?.lrc?.lyric || '';
const tlyricText = neteaseLyricJson?.tlyric?.lyric || '';
const wordLyricText = yrcText || qrcText;
const wordSource = qrcText ? QRC : YRC;
const wordLines = filterLyricCredits(parseWordLyrics(wordLyricText, wordSource));
if (!wordLines.length) {
return await displayAMLyrics({ lyric: lrcText || '', tlyric: tlyricText || '' });
}
const lrcLines = parseLyrics(lrcText || '');
const tLines = parseLyrics(tlyricText || '');
const lrcToT = alignMonotonicByTime(lrcLines.map(x => x.time), tLines.map(x => x.time), 1.2);
const lrcTranslations = lrcLines.map((_, i) => {
const ti = lrcToT[i];
return ti !== -1 ? (tLines[ti]?.text || '') : '';
});
const wrdTimes = wordLines.map(x => x.time);
const lrcTimes = lrcLines.map(x => x.time);
const offset = estimateOffset(wrdTimes, lrcTimes);
const wrdToLrc = alignMonotonicByTime(wrdTimes.map(t => t + offset), lrcTimes, 1.5);
wordLines.forEach((line, i) => {
const li = wrdToLrc[i];
if (li !== -1 && lrcTranslations[li]) line.translation = lrcTranslations[li];
});
const amllLines = legacyWordLinesToAMLLLines(wordLines);
return await renderAMLLLines(amllLines, {
source: `netease-${wordSource}`,
rawLyricText: lrcText || yrcText || serializeAMLLLinesToLrc(amllLines, 'main'),
rawTlyricText: tlyricText || serializeAMLLLinesToLrc(amllLines, 'translated')
});
}
function rebuildCurrentLineWordSpans(currentLine) {
if (!currentLine || !currentLine.ele || !currentLine.words || currentLine.words.length === 0) return false;
const p = currentLine.ele.querySelector('p');
if (!p) return false;
const oldSpans = p.querySelectorAll('.word-lyric');
oldSpans.forEach(span => span.remove());
const newSpans = [];
currentLine.words.forEach((w, idx) => {
const wordText = w.text;
const isChinese = /^[\u4e00-\u9fff]+$/.test(wordText);
{
const span = document.createElement('span');
span.className = 'word-lyric';
span.textContent = wordText;
span.dataset.t = wordText;
span.dataset.wstart = w.start;
span.dataset.wend = w.end;
span.style.setProperty('--p', '0%');
p.appendChild(span);
newSpans.push(span);
}
let needSpace = false;
if (isChinese) {
if (idx < currentLine.words.length - 1) {
const nextWord = currentLine.words[idx + 1].text;
const isNextChinese = /^[\u4e00-\u9fff]+$/.test(nextWord);
if (!isNextChinese) needSpace = true;
}
} else {
if (idx !== currentLine.words.length - 1) needSpace = true;
}
if (needSpace) {
p.appendChild(document.createTextNode(' '));
}
});
currentLine.wordSpans = newSpans;
newSpans.forEach(span => {
span.__lastWordProgress = 0;
span.__wordWasActive = false;
});
return true;
}
function resetAllWordsProgress(targetLineIndex = -1) {
if (!amLyricsData.length) return;
const resetLine = (index) => {
if (index < 0 || index >= amLyricsData.length) return;
const line = amLyricsData[index];
if (!line || !line.wordSpans || line.wordSpans.length === 0) return;
line.wordSpans.forEach(span => {
span.style.transition = 'none';
span.style.setProperty('--p', '0%');
span.__lastWordProgress = 0;
span.__wordWasActive = false;
span.classList.remove('active-word', 'word-jump');
});
};
if (targetLineIndex >= 0) {
resetLine(targetLineIndex - 1);
resetLine(targetLineIndex);
resetLine(targetLineIndex + 1);
} else {
for (const line of amLyricsData) {
if (line.wordSpans) {
resetLine(amLyricsData.indexOf(line));
}
}
}
requestAnimationFrame(() => {
});
}
function resetLineWordReplayState(line) {
if (!line?.ele) return;
const spans = line.wordSpans || (line.wordSpans = Array.from(line.ele.querySelectorAll('span.word-lyric[data-wstart][data-wend]')));
spans.forEach(sp => {
sp.classList.remove('active-word', 'word-jump');
sp.style.transform = '';
sp.style.setProperty('--p', '0%');
sp.__lastProgress = 0;
sp.__wordWasActive = false;
sp.style.transitionProperty = '';
sp.style.transitionDuration = '';
sp.style.transitionTimingFunction = '';
});
}
function isWordLyricJumpEnabled() {
return lyricsSettings.wordLyricsJumpEnabled !== false;
}
function clearWordLyricJumpState() {
document.querySelectorAll('.word-lyric').forEach(span => {
span.classList.remove('active-word', 'word-jump', 'no-transition');
span.style.transform = 'translateY(0)';
span.style.setProperty('--p', '0%');
span.__wordWasActive = false;
span.__lastProgress = 0;
});
lastWordLyricTime = -1;
lastWordLyricLineIndex = -1;
}
function applyWordLyricJumpSetting(enabled, options = {}) {
const { persist = true, toast = true } = options;
lyricsSettings.wordLyricsJumpEnabled = !!enabled;
document.body.classList.toggle('word-lyric-jump-disabled', !lyricsSettings.wordLyricsJumpEnabled);
if (enableWordLyricJump) {
enableWordLyricJump.checked = lyricsSettings.wordLyricsJumpEnabled;
}
if (!lyricsSettings.wordLyricsJumpEnabled) {
document.querySelectorAll('.word-lyric').forEach(span => {
span.style.transform = 'translateY(0)';
span.classList.remove('active-word', 'word-jump');
span.__wordWasActive = false;
});
} else {
const t = audioPlayer.currentTime || 0;
if (lastLyric >= 0 && amLyricsData.length) {
updateWordFillInActiveLine(t, true);
}
}
if (persist) {
localStorage.setItem('lyricsSettings', JSON.stringify(lyricsSettings));
}
if (toast) {
showDynamicIslandToast(
lyricsSettings.wordLyricsJumpEnabled ? '已开启逐字渐进上升' : '已关闭逐字上升',
2200
);
}
}
function updateWordFillInActiveLine(currentTime, force = false) {
if (!amLyricsData?.length || lastLyric < 0) return;
const line = amLyricsData[lastLyric];
if (!line?.ele) return;
const spans = line.wordSpans || (line.wordSpans = Array.from(line.ele.querySelectorAll('span.word-lyric[data-wstart][data-wend]')));
if (!spans.length) return;
spans.forEach(sp => {
const ws = parseFloat(sp.dataset.wstart);
const we = parseFloat(sp.dataset.wend);
const dur = Math.max(we - ws, 0.001);
let p = 0;
const isNowActive = currentTime > ws;
if (currentTime <= ws) {
p = 0;
} else if (currentTime >= we) {
p = 100;
} else {
p = ((currentTime - ws) / dur) * 100;
}
const currentPStr = p.toFixed(1);
if (sp.__lastProgress !== currentPStr) {
sp.style.setProperty('--p', `${currentPStr}%`);
sp.__lastProgress = currentPStr;
}
let lift = 0;
const wordJumpEnabled = lyricsSettings.wordLyricsJumpEnabled !== false;
if (wordJumpEnabled && isNowActive && p > 0) {
const linear = p / 100;
lift = linear * LIFT_AMOUNT_PX;
}
const targetTransform = `translateY(-${lift.toFixed(2)}px)`;
if (sp.__lastTransform !== targetTransform) {
sp.style.transform = targetTransform;
sp.__lastTransform = targetTransform;
}
if (isNowActive && !sp.__wordWasActive) {
sp.classList.add('active-word');
sp.__wordWasActive = true;
} else if (!isNowActive && sp.__wordWasActive) {
sp.classList.remove('active-word');
sp.__wordWasActive = false;
}
});
lastWordLyricTime = currentTime;
lastWordLyricLineIndex = lastLyric;
}
// 语言判定（只回答「这是什么语言」，不做翻不翻的决策）——判定与决策分离后，
// 决策权交还用户的 scope，启发式不得再一票否决。阈值与统计口径与旧 isForeignLyric 完全一致。
function classifyLyricLanguage(lyricText) {
if (!lyricText || typeof lyricText !== 'string') {
return { total: 0, foreignLines: 0, verdict: 'unknown' };
}
const lines = lyricText.split('\n');
let totalContentLines = 0;
let foreignContentLines = 0;
const metadataKeywords = [
	'作词', '作曲', '编曲', '制作', '演唱', '原唱', '翻译', '歌词',
	'专辑', '歌曲', '编配', '混音', '母带', '录音', '和声', '出品',
	'吉他', '钢琴', '鼓', '贝斯', '小提琴', '大提琴', '长笛', '萨克斯',
	'小号', '键盘', '弦乐', '管乐', '打击乐', '指挥', '演奏', '配器',
	'录音室', '厂牌', '音效', '采样', '歌名', '歌手', '艺人', '编曲者',
	'长号', '圆号', '大号', '单簧管', '双簧管', '巴松管', '短笛', '口琴',
	'手风琴', '风琴', '竖琴', '中提琴', '低音提琴', '木管', '铜管',
	'古筝', '琵琶', '二胡', '竹笛', '笛子', '箫', '埙', '唢呐', '扬琴',
	'笙', '马头琴', '中阮', '柳琴', '箜篌', '古琴', '尤克里里', '曼陀林',
	'班卓琴', '架子鼓', '军鼓', '镲', '钹', '木琴', '三角铁', '电子琴',
	'合成器', '电吉他', '木吉他', '打碟', '搓碟',
	'配唱', '伴唱', '说唱', '合唱', '编舞', '舞者', '音乐总监', '艺术总监',
	'统筹', '企划', '策划', '文案', '封面', '设计', '摄影', '宣传',
	'词曲', '词曲作者', '出品人', '总策划', '导演', '监唱', '监制人', '乐器',
	'Lyric', 'Composer', 'Composed', 'Arranger', 'Producer', 'Singer', 'Artist',
	'Album', 'Song', 'Mixed', 'Mastered', 'Recorded', 'Vocal', 'Chorus',
	'Production', 'Copyright', 'Published', 'Release', 'Distributed',
	'Guitar', 'Piano', 'Drum', 'Bass', 'Violin', 'Cello', 'Flute', 'Saxophone',
	'Trumpet', 'Keyboard', 'Strings', 'Brass', 'Percussion', 'Conductor',
	'Performer', 'Studio', 'Label', 'Sampling', 'Sound Design', 'Mixed By',
	'Mastered By', 'Recorded By', 'Executive Producer', 'Arranged By',
	'Trombone', 'Horn', 'Tuba', 'Clarinet', 'Oboe', 'Bassoon', 'Piccolo',
	'Harmonica', 'Accordion', 'Organ', 'Harp', 'Viola', 'Double Bass', 'Contrabass',
	'Woodwinds', 'Ukulele', 'Mandolin', 'Banjo', 'Synthesizer', 'Synth', 'Snare',
	'Cymbal', 'Xylophone', 'Triangle', 'Backing Vocal', 'Rap', 'Choreographer',
	'Choreography', 'Music Director', 'Art Director', 'Coordinator', 'Photography',
	'Photographer', 'Artwork', 'Cover Design', 'Lyrics By', 'Music By',
	'Produced By', 'Performed By', 'Engineered By'
];
const songInfoPatterns = [
/^\[(?:ti|ar|al|by|offset|re|ve|au|co|la):/i,  // LRC标签
/^原唱[:：]/,
/^演唱[:：]/,
/^作曲[:：]/,
/^作词[:：]/,
/^编曲[:：]/,
/^制作[:：]/,
/^词[:：]/,
/^曲[:：]/,
/^监制[:：]/,
/^出品[:：]/,
/^混音[:：]/,
/^录音[:：]/,
/^母带[:：]/,
/^和声[:：]/,
/^制作人[:：]/,
/^编曲人[:：]/,
/^演唱者[:：]/,
/^词曲[:：]/,
/^音乐总监[:：]/,
/^乐器[:：]/,
/^文案[:：]/,
/^封面[:：]/,
/^摄影[:：]/,
/^企划[:：]/,
/^统筹[:：]/,
/^策划[:：]/,
/^出品人[:：]/,
/^配唱[:：]/,
/^伴唱[:：]/,
/^说唱[:：]/,
/^宣传[:：]/,
/^OP[:：]/,
/^SP[:：]/,
/^MV[:：]/,
/^\s*[-–—]\s*(?:Lyrics?|Music|Composed|Produced|Arranged|Mixed|Mastered|Recorded|Performed|Written)\s*[:：]/i,
/^\s*\(.*\)\s*$/,  // 纯括号内容
/^\s*\[.*\]\s*$/   // 纯方括号内容（无时间轴）
];
for (const line of lines) {
const trimmedLine = line.trim();
if (!trimmedLine) continue;
const timeMatch = trimmedLine.match(/^\[(\d{2}):(\d{2})[\.:](\d{2,3})\]/);
if (!timeMatch) {
const isMetadata = metadataKeywords.some(keyword =>
trimmedLine.includes(keyword) ||
trimmedLine.toLowerCase().includes(keyword.toLowerCase())
) || songInfoPatterns.some(pattern => pattern.test(trimmedLine));
if (isMetadata) continue; // 跳过元数据行
else continue; // 非时间轴非元数据行也跳过（可能是空行格式）
}
const textContent = trimmedLine.slice(timeMatch[0].length).trim();
if (!textContent) continue; // 空歌词行
const hasMetadataInContent = metadataKeywords.some(keyword =>
textContent.includes(keyword)
);
if (hasMetadataInContent) continue;
totalContentLines++;
const chineseChars = (textContent.match(/[\u4e00-\u9fff]/g) || []);
const nonChineseChars = textContent.replace(/[\u4e00-\u9fff]/g, '').replace(/\s/g, '').length;
const totalRelevantChars = chineseChars.length + nonChineseChars;
if (totalRelevantChars === 0) {
totalContentLines--; // 没有有效字符，不计入统计
continue;
}
const chineseRatio = chineseChars.length / totalRelevantChars;
if (chineseRatio < 0.2) {
foreignContentLines++;
}
}
console.log(`歌词检测: 总有效行=${totalContentLines}, 外语行=${foreignContentLines}, 比例=${totalContentLines > 0 ? (foreignContentLines/totalContentLines).toFixed(2) : 0}`);
// 无有效行（含无 [mm:ss] 时间轴）→ unknown：旧实现此处直接判「非外语」，
// 正是英文歌被漏判的机制性原因；现在交给 scope 决定
if (totalContentLines === 0) return { total: 0, foreignLines: 0, verdict: 'unknown' };
const foreignRatio = foreignContentLines / totalContentLines;
const verdict = foreignRatio > 0.4 ? 'foreign' : (foreignRatio < 0.2 ? 'chinese' : 'unknown');
console.log(`是否为外语歌词: ${verdict === 'foreign'}`);
return { total: totalContentLines, foreignLines: foreignContentLines, verdict };
}
// 旧接口保留为薄封装，不破坏其它调用点
function isForeignLyric(lyricText) {
return classifyLyricLanguage(lyricText).verdict === 'foreign';
}
// 决策：由用户的 scope 决定翻不翻，语言判定只用于「明显中文」的排除
function shouldTranslateLyricText(lyricText, hasExistingTranslation, scope) {
if (scope === 'all') return true;
const verdict = classifyLyricLanguage(lyricText).verdict;
if (scope === 'all-foreign') return verdict !== 'chinese';
return verdict === 'foreign' && !hasExistingTranslation;
}
const TRANS_ENDPOINTS=[
{name:'OpenAI',url:'https://api.openai.com/v1/chat/completions',model:'gpt-4o-mini'},
{name:'DeepSeek',url:'https://api.deepseek.com/v1/chat/completions',model:'deepseek-chat'},
{name:'智谱 AI',url:'https://open.bigmodel.cn/api/paas/v4/chat/completions',model:'GLM-4.7-Flash'},
{name:'通义千问',url:'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',model:'qwen-turbo'},
{name:'Moonshot',url:'https://api.moonshot.cn/v1/chat/completions',model:'moonshot-v1-8k'},
{name:'Anthropic',url:'https://api.anthropic.com/v1/messages',model:'claude-3-5-sonnet-20241022'},
{name:'LongCat',url:'https://api.longcat.chat/openai/v1/chat/completions',model:'LongCat-2.0'},
{name:'自定义',url:'',model:'GLM-4.7-Flash'},
{name:'本地网关',url:'http://127.0.0.1:11434/v1',model:'',isLocal:true}
];
const TRANS_CUSTOM_ENDPOINT_INDEX = 7;
const TRANS_LOCAL_GATEWAY_INDEX = 8;
// Base URL 是否可编辑：仅「自定义」与「本地网关」可改（本地网关端口/路径由用户环境决定：
// Ollama 11434、LM Studio 1234、llama.cpp 8080 等）。非法索引保持只读，由调用方另行守卫。
function isTransEndpointUrlEditable(idx) {
	return idx === TRANS_CUSTOM_ENDPOINT_INDEX || idx === TRANS_LOCAL_GATEWAY_INDEX;
}
// 模型输入框 placeholder 的单一产出点（load 与 change 两处共用，避免分叉）：
// 本地网关 model 为空串表示「无默认模型」，故提示 local-model（设计 §4.1）
function updateTransModelPlaceholder(idx) {
	if (!transModelInput) return;
	const ep = TRANS_ENDPOINTS[idx];
	transModelInput.placeholder = ep ? (ep.model || (ep.isLocal ? 'local-model' : '')) : '';
}
// 本地网关（index 8）的回环判定：必须 http:、无 userinfo，主机属 127/8、localhost、*.localhost、[::1]
// 非法 URL / https / 其他主机一律 fail-closed 返回 false（不抛错），避免"填个公网地址就免令牌外发"
function isLoopbackGatewayUrl(rawUrl) {
	try {
		const u = new URL(String(rawUrl || '').trim());
		if (u.protocol !== 'http:') return false;
		if (u.username || u.password) return false;
		const host = u.hostname.toLowerCase();
		if (host === 'localhost' || host.endsWith('.localhost')) return true;
		if (host === '[::1]' || host === '::1') return true;
		return /^127(?:\.\d{1,3}){3}$/.test(host);
	} catch (e) {
		return false;
	}
}
// 授权头唯一产出点：有令牌才注入 Authorization（本地网关令牌可留空 → 只发 Content-Type）
function buildTransHeaders(cfg, token) {
	const headers = { 'Content-Type': 'application/json' };
	if (token) headers['Authorization'] = `Bearer ${token}`;
	return headers;
}
let _transThrottleTimer = null;
let _transAbortController = null;
const TRANS_THROTTLE_MS = 5000;
function cancelPendingTranslation() {
	if (_transAbortController) {
		try { _transAbortController.abort(); } catch {}
		_transAbortController = null;
	}
}
async function waitForTranslationThrottle() {
	if (_transThrottleTimer) {
		await new Promise(resolve => { const t = setTimeout(resolve, 100); });
	}
	const now = Date.now();
	const remaining = TRANS_THROTTLE_MS - (now - (_transThrottleTimer?._ts || 0));
	if (remaining > 0) {
		await new Promise(resolve => setTimeout(resolve, remaining));
	}
}
function markTranslationSent() {
	cancelPendingTranslation();
	_transAbortController = new AbortController();
	_transThrottleTimer = { _ts: Date.now() };
}
function getTransApiConfig(){
const idx=transEndpointSelect?parseInt(transEndpointSelect.value,10):2;
const ep=TRANS_ENDPOINTS[idx]||TRANS_ENDPOINTS[2];
const customUrl=transBaseUrlInput&&transBaseUrlInput.value.trim()?transBaseUrlInput.value.trim():'';
let url=customUrl||ep.url;
if(!url.endsWith('/chat/completions')&&!url.endsWith('/messages'))url+='/chat/completions';
const customModel=transModelInput&&transModelInput.value.trim()?transModelInput.value.trim():'';
// isLocal 只看预设索引（index 8 为本地网关，与 TRANS_LOCAL_GATEWAY_INDEX 同值）——URL 不能
// 单方面为自己授权，故「自定义」里手填回环地址仍需令牌；反之本地网关预设填了非回环地址直接 fail-closed。
// 注：此处用字面量 8 而非常量，因为守卫测试把本函数单独提取进沙箱求值（沙箱只注入 TRANS_ENDPOINTS
// 与两个纯函数），引用沙箱外的常量会 ReferenceError。改动索引时两处需同步。
const isLocal=idx===8;
if(isLocal&&!isLoopbackGatewayUrl(url))throw new Error('本地网关只允许回环地址（127.0.0.1 / localhost / ::1），其他地址请在「自定义」端点中填写');
return {url,model:customModel||ep.model||(isLocal?'local-model':''),isAnthropic:idx===5,isLocal};
}
function parseTranslationOutput(text) {
if (!text) return '';
const lines = text.split('\n').filter(l => l.trim() && l.includes('=>'));
const result = [];
for (const line of lines) {
const trimmed = line.trim();
let m = trimmed.match(/^\[([^\]]+)\]\s*=>\s*\[([^\]]+)\]$/);
if (!m) m = trimmed.match(/^Line\s*\d+[:：]\s*(.+?)\s*=>\s*(.+)$/);
if (!m) {
const parts = trimmed.split(/\s*=>\s*/);
if (parts.length >= 2 && parts[0].trim() && parts[1].trim()) {
result.push({ orig: parts[0].trim(), trans: parts.slice(1).join('=>').trim() });
continue;
}
}
if (m) result.push({ orig: m[1].trim(), trans: m[2].trim() });
}
return result;
}

// 固定要求（用户不可修改）：输出格式与时间轴保留是 parseTranslationOutput 解析歌词的硬性依赖，
// 用户改写会导致翻译结果无法按行回填，故 UI 只读展示且组装提示词时强制使用此处文案
const PROTECTED_TRANSLATION_PROMPT_REQUIREMENTS = `- 使用以下格式，每行一条：原文 => 译文（不要加方括号）
- 保留时间轴标记，格式如 [00:01.23] => [翻译]（无时间轴的歌词此条自然忽略）`;
// 可编辑部分的默认要求（用户留空时使用）
const DEFAULT_TRANSLATION_PROMPT_REQUIREMENTS = `- 翻译要富有文采，符合中文歌词的韵律
- 不要添加任何额外的说明或注释
- 严格按照输入的行数输出，不要遗漏或添加
- 已经是中文的部分（如中文歌词、中文标注、元数据）保持原样，不要翻译，直接输出原文即可`;
// 用户文本若重申（含旧版默认文案变体）固定要求的行，一律剥离后由固定常量兜底，避免重复/被改写
const TRANSLATION_PROMPT_PROTECTED_LINE_PREFIXES = ['使用以下格式，每行一条', '保留时间轴标记'];
function stripProtectedTranslationRequirements(text) {
  return String(text || '').split('\n').filter(line => {
    const t = line.trim().replace(/^[-•*]\s*/, '');
    return !TRANSLATION_PROMPT_PROTECTED_LINE_PREFIXES.some(prefix => t.startsWith(prefix));
  }).join('\n').trim();
}
function composeTranslationRequirements(requirements) {
  const userReq = stripProtectedTranslationRequirements(requirements);
  return PROTECTED_TRANSLATION_PROMPT_REQUIREMENTS + '\n' + (userReq || DEFAULT_TRANSLATION_PROMPT_REQUIREMENTS);
}
function buildTranslationPrompt(requirements, content, songName, artist) {
  const req = composeTranslationRequirements(requirements);
  return `请将以下歌词翻译为中文（简体）。这是一首名为《${songName}》${artist ? '的由 ' + artist + ' 演唱的' : '的'}歌曲。

要求：
${req}

歌词内容：
${content}`;
}
if (transPromptFixed) transPromptFixed.textContent = PROTECTED_TRANSLATION_PROMPT_REQUIREMENTS;
// 提示词预设：一键填入「可编辑要求」部分；固定两条始终由上方常量强制，预设文案不得重申（否则会被剥离）
const TRANSLATION_PROMPT_PRESETS = [
  { id: 'yue', label: '翻译成粤语', text: `- 将歌词翻译成粤语口语，使用粤语惯用汉字书写（如：嘅、咗、唔、喺、冇、啲、乜嘢）
- 译文要符合粤语的表达习惯与韵律
- 不要添加任何额外的说明或注释
- 严格按照输入的行数输出，不要遗漏或添加
- 已经是中文的部分（如中文歌词、中文标注、元数据）保持原样，不要翻译，直接输出原文即可` },
  { id: 'wenyan', label: '翻译成文言文', text: `- 将歌词翻译成文言文，用词典雅凝练，可运用文言句式与虚词（如：之、乎、者、也、矣）
- 译文要符合文言文的行文气质与音韵之美
- 不要添加任何额外的说明或注释
- 严格按照输入的行数输出，不要遗漏或添加
- 已经是文言文或中文的部分（如中文歌词、中文标注、元数据）保持原样，不要翻译，直接输出原文即可` },
  { id: 'dongbei', label: '翻译成东北话', text: `- 将歌词翻译成东北话，口语化、接地气，可使用东北方言词（如：咋整、嘎哈、贼、老鼻子、埋汰、得劲）
- 译文要符合东北话的表达习惯，风趣自然，兼顾韵律
- 不要添加任何额外的说明或注释
- 严格按照输入的行数输出，不要遗漏或添加
- 已经是东北话或中文的部分（如中文歌词、中文标注、元数据）保持原样，不要翻译，直接输出原文即可` },
  { id: 'sichuan', label: '翻译成四川话', text: `- 将歌词翻译成四川话，口语化，可使用四川方言词（如：啥子、巴适、要得、莫得、安逸、摆龙门阵）
- 译文要符合四川话的表达习惯，兼顾韵律
- 不要添加任何额外的说明或注释
- 严格按照输入的行数输出，不要遗漏或添加
- 已经是四川话或中文的部分（如中文歌词、中文标注、元数据）保持原样，不要翻译，直接输出原文即可` },
  { id: 'changsha', label: '翻译成长沙话', text: `- 将歌词翻译成长沙话，口语化，可使用长沙方言词（如：么子、恰饭、霸得蛮、宝里宝气、满哥、妹坨）
- 译文要符合长沙话的表达习惯，兼顾韵律
- 不要添加任何额外的说明或注释
- 严格按照输入的行数输出，不要遗漏或添加
- 已经是长沙话或中文的部分（如中文歌词、中文标注、元数据）保持原样，不要翻译，直接输出原文即可` },
];
if (transPromptPresetSelect) {
  for (const preset of TRANSLATION_PROMPT_PRESETS) {
    const opt = document.createElement('option');
    opt.value = preset.id;
    opt.textContent = preset.label;
    transPromptPresetSelect.appendChild(opt);
  }
  // 预设是一次性填入动作而非状态项：应用后复位为占位项，避免与后续手动编辑脱节
  transPromptPresetSelect.addEventListener('change', () => {
    const preset = TRANSLATION_PROMPT_PRESETS.find(p => p.id === transPromptPresetSelect.value);
    transPromptPresetSelect.value = '';
    if (!preset || !transPromptInput) return;
    transPromptInput.value = preset.text;
    updateTransPromptPreview();
    saveTranslationSettings();
  });
}
async function translateLyrics(lyricText) {
	const cfg=getTransApiConfig();
	if (!translationSettings.apiToken && !cfg.isLocal) {
		throw new Error('请先设置API令牌');
	}
	cancelPendingTranslation();
	await waitForTranslationThrottle();
	const songName = currentSongInfo?.name || '';
	const artist = currentSongInfo?.artist || '';
	const prompt = buildTranslationPrompt(translationSettings.translationPrompt || '', lyricText, songName, artist);
	try {
	markTranslationSent();
	const response = await wrappedFetch(cfg.url, {
method: 'POST',
headers: buildTransHeaders(cfg, translationSettings.apiToken),
timeout: 120000,
/* 本地网关：禁止重定向。privacy 承诺「歌词仅发送至本机回环地址」，
   而 fetch 默认 follow 会把带歌词的 POST 带到 30x 指向的任意主机（含公网），
   使该承诺失效。云端端点保持默认行为不变（最小改动）。 */
...(cfg.isLocal ? { redirect: 'error' } : {}),
body: JSON.stringify({
model: cfg.model,
messages: [{ role: 'user', content: prompt }],
stream: false,
temperature: 0.3,
max_tokens: 32768,
thinking: { mode: translationSettings.thinkingMode === 'high' ? 'high' : 'low' }
})
});
if (!response.ok) {
const errText = await response.text();
const msg = response.status === 401 ? (cfg.isLocal&&!translationSettings.apiToken?'网关要求鉴权，请填写 API 令牌':'API 令牌无效，请检查设置。') :
response.status === 429 ? '请求过于频繁，请稍后再试。' :
response.status >= 500 ? '翻译服务暂时不可用，请稍后重试。' :
`翻译服务异常（HTTP ${response.status}）`;
throw new Error(msg);
}
const data = await response.json();
const raw = data?.choices?.[0]?.message?.content?.trim() ||
data?.choices?.[0]?.text?.trim() ||
data?.content?.[0]?.text?.trim();
if (!raw) throw new Error('翻译服务返回了空内容');
const pairs = parseTranslationOutput(raw);
return pairs.length > 0 ? pairs.map(p => `${p.orig} => ${p.trans}`).join('\n') : raw;
} catch (error) {
if (/TIMEOUT|ETIMEDOUT|NETWORK/i.test(error.message)) {
throw new Error('网络超时，请检查网络连接后重试。');
}
console.error('翻译失败:', error);
throw error;
}
}
async function processLyricTranslation(lyricResponse) {
if (!translationSettings.enabled || !lyricResponse || !lyricResponse.lyric) {
return lyricResponse;
}
const originalLyric = lyricResponse.lyric || '';
const existingTranslation = lyricResponse.tlyric || '';
// 翻不翻由用户的 scope 决定：语言判定只用于排除「明显中文」，不再一票否决（旧硬门禁已删）
const hasExistingTranslation = existingTranslation.trim().length > 0;
const needTranslate = shouldTranslateLyricText(originalLyric, hasExistingTranslation, translationSettings.scope);
console.log(`翻译决策: scope=${translationSettings.scope}, 已有翻译=${hasExistingTranslation}, 需要翻译=${needTranslate}`);
if (!needTranslate) {
return lyricResponse;
}
try {
showError('正在翻译歌词...', 3000);
const translatedLyric = await translateLyrics(originalLyric);
return {
...lyricResponse,
lyric: originalLyric,      // 保持原文不变
tlyric: translatedLyric    // 翻译结果作为翻译歌词
};
} catch (error) {
console.error('歌词翻译失败:', error);
showError(`翻译失败: ${error.message}`, 3000);
return lyricResponse;
}
}
const TRANS_CACHE_PREFIX = 'trans_v2_';
function getTransCacheKey(songName, artist, model, pathKey, lineFingerprint) {
// 直接用完整字符串拼接作为缓存 key，避免简单哈希（2^31 取模）的碰撞风险；localStorage 容量足够
// 提示词（要求部分）参与 key：用户修改提示词后缓存自然失效（旧条目按 30 天 TTL 回收）
// pathKey/lineFingerprint：通路标识 + 行指纹。缺少二者时跨通路（酷狗 KRC ↔ 网易云官方 LRC）
// 会按 index 回放错位——两条通路的行数组形状不同（元数据行、署名过滤差异）。
// 两者为可选参数：旧调用点不传即退化为原 key，不破坏既有缓存。
const promptText = (translationSettings.translationPrompt || '').trim() || DEFAULT_TRANSLATION_PROMPT_REQUIREMENTS;
let key = TRANS_CACHE_PREFIX + `${songName}||${artist}||${model}||prompt:${promptText}`;
if (pathKey) key += `||path:${pathKey}`;
if (lineFingerprint) key += `||lines:${lineFingerprint}`;
return key;
}
function getCachedTranslation(songName, artist, model, pathKey, lineFingerprint) {
try {
const key = getTransCacheKey(songName, artist, model, pathKey, lineFingerprint);
const raw = localStorage.getItem(key);
if (!raw) return null;
const data = JSON.parse(raw);
if (Date.now() - data.ts > 30 * 86400 * 1000) {
localStorage.removeItem(key);
return null;
}
return data.entries;
} catch { return null; }
}
function setCachedTranslation(songName, artist, model, entries, pathKey, lineFingerprint) {
try {
const key = getTransCacheKey(songName, artist, model, pathKey, lineFingerprint);
localStorage.setItem(key, JSON.stringify({ ts: Date.now(), entries }));
} catch (e) { console.warn('[TR] 缓存写入失败:', e); }
}
function getTransCacheStats() {
let count = 0, size = 0;
for (let i = 0; i < localStorage.length; i++) {
const k = localStorage.key(i);
if (k && k.startsWith(TRANS_CACHE_PREFIX)) {
count++;
size += (localStorage.getItem(k) || '').length;
}
}
return { count, size: (size / 1024).toFixed(1) };
}
function clearAllTransCache() {
const keys = [];
for (let i = 0; i < localStorage.length; i++) {
const k = localStorage.key(i);
if (k && (k.startsWith(TRANS_CACHE_PREFIX) || k.startsWith('trans_v2_'))) keys.push(k);
}
keys.forEach(k => localStorage.removeItem(k));
}
function refreshAiTransCacheStats() {
const stats = getTransCacheStats();
const el = document.getElementById('aiTransCacheStats');
if (el) el.textContent = `已缓存 ${stats.count} 首 / ${stats.size} KB`;
}
(function setupAiTransCacheUI(){
refreshAiTransCacheStats();
const clearBtn = document.getElementById('clearAiTransCacheBtn');
if (clearBtn) clearBtn.addEventListener('click', () => {
clearAllTransCache();
refreshAiTransCacheStats();
showDynamicIslandToast('翻译缓存已清空', 1500);
});
})();
function extractPlainTextFromWordLines(wordLines) {
return (wordLines || []).map(l => {
const text = l.text || (l.words || []).map(w => w.word).join('');
return text.trim();
}).filter(Boolean);
}
// 酷狗通路同构：语言判定（阈值与统计口径与旧 isKuGouLyricsForeign 完全一致）
function classifyKuGouLyricsLanguage(wordLines) {
const lines = extractPlainTextFromWordLines(wordLines);
if (lines.length === 0) return { total: 0, foreignLines: 0, verdict: 'unknown' };
let foreign = 0;
for (const line of lines) {
const cjk = (line.match(/[一-鿿]/g) || []).length;
const total = line.replace(/\s/g, '').length;
if (total > 0 && cjk / total < 0.4) foreign++;
}
const foreignRatio = foreign / lines.length;
const verdict = foreignRatio > 0.4 ? 'foreign' : (foreignRatio < 0.2 ? 'chinese' : 'unknown');
return { total: lines.length, foreignLines: foreign, verdict };
}
function isKuGouLyricsForeign(wordLines) {
return classifyKuGouLyricsLanguage(wordLines).verdict === 'foreign';
}
// 酷狗通路的决策：入参 hasBuiltinTranslation 沿用调用方的 30% 内置译文判定
function shouldTranslateKugouLyrics(wordLines, hasBuiltinTranslation, scope) {
if (scope === 'all') return true;
const verdict = classifyKuGouLyricsLanguage(wordLines).verdict;
if (scope === 'all-foreign') return verdict !== 'chinese';
return verdict === 'foreign' && !hasBuiltinTranslation;
}
function parseTranslationPairs(text) {
if (!text) return [];
const result = [];
for (const line of text.split('\n')) {
const trimmed = line.trim();
if (!trimmed) continue;
let m = trimmed.match(/^\[([^\]]+)\]\s*=>\s*\[([^\]]+)\]$/);
if (!m) m = trimmed.match(/^Line\s*\d+[:：]\s*(.+?)\s*=>\s*(.+)$/);
if (!m) {
const parts = trimmed.split(/\s*=>\s*/);
if (parts.length >= 2 && parts[0].trim() && parts[1].trim()) {
result.push({ orig: parts[0].trim(), trans: parts.slice(1).join('=>').trim() });
continue;
}
}
if (m) result.push({ orig: m[1].trim(), trans: m[2].trim() });
}
return result;
}
function buildTranslationIndex(wordLines) {
const idx = [];
wordLines.forEach((line, i) => {
const text = line.text || (line.words || []).map(w => w.word).join('');
if (text.trim() && !/^(?:作词|作曲|编曲|制作|演唱|专辑|歌曲|编配|混音|母带|录音|和声|出品|Lyric|Composer|Arranger|Producer|Singer|Album|Song|Mixed|Mastered|Recorded|Vocal|Chorus|Production|Copyright|Published|Release|Distributed)/i.test(text.trim())) {
idx.push({ index: i, text: text.trim() });
}
});
return idx;
}
async function translateKugouLyrics(wordLines, options = {}) {
	cancelPendingTranslation();
	await waitForTranslationThrottle();
	const songName = currentSongInfo?.name || '';
	const artist = currentSongInfo?.artist || '';
	// cfg 必须先于缓存查询算出：缓存键用真实模型名（原硬编码 'GLM-4.7-Flash' 会让本地网关的缓存被其他端点误命中）
	const cfg=getTransApiConfig();
	const model = cfg.model;
	const maxRetries = translationSettings.autoRetry !== false ? (options.maxRetries ?? 2) : 0;
	/* 决策先于缓存查询。原顺序是先查缓存、后判 scope，于是「默认档跑出的空译文」会以 30 天 TTL
	   命中给「all」档使用：用户切到 all 后日志显示缓存命中、0 次请求、译文仍为空。
	   options.skipScopeGate：调用方（官方主分支）已用同一决策函数判过一次，避免两套判据分叉。 */
	if (!options.skipScopeGate && !shouldTranslateKugouLyrics(wordLines, false, translationSettings.scope)) {
		console.log('[TR] 按当前 scope 跳过翻译');
		return [];
	}
	const idx = buildTranslationIndex(wordLines);
	const lines = idx.map(e => e.text);
	/* 缓存键带上通路标识与行指纹：两条通路的行数组形状不同（酷狗含「作词/作曲」元数据行、
	   官方 LRC 已过滤署名），只按 index 回放会把 A 通路的译文错位贴到 B 通路的行上。 */
	const pathKey = options.pathKey || 'kugou-krc';
	const lineFingerprint = lines.join('\u0001');
	const cached = getCachedTranslation(songName, artist, model, pathKey, lineFingerprint);
	if (cached && !options.force) {
		console.log('[TR] 缓存命中，跳过 API 请求');
		return cached;
	}
	// 令牌校验置于缓存查询之后（与原顺序一致）：本地网关免令牌，其他端点仍必须填
	if (!translationSettings.apiToken && !cfg.isLocal) throw new Error('请先设置 API 令牌');
	const prompt = buildTranslationPrompt(translationSettings.translationPrompt || '', lines.join('\n'), songName, artist);
let lastError = null;
for (let attempt = 0; attempt <= maxRetries; attempt++) {
	try {
	markTranslationSent();
	const response = await wrappedFetch(cfg.url, {
method: 'POST',
headers: buildTransHeaders(cfg, translationSettings.apiToken),
timeout: 120000,
/* 同 translateLyrics：本地网关禁止重定向，兜住「歌词只发往本机回环」的隐私承诺 */
...(cfg.isLocal ? { redirect: 'error' } : {}),
body: JSON.stringify({
model: cfg.model, messages: [{ role: 'user', content: prompt }],
stream: false, temperature: 0.3, max_tokens: 32768,
thinking: { mode: translationSettings.thinkingMode === 'high' ? 'high' : 'low' }
})
});
if (!response.ok) {
const msg = response.status === 401 ? (cfg.isLocal&&!translationSettings.apiToken?'网关要求鉴权，请填写 API 令牌':'API 令牌无效。') : response.status === 429 ? '请求过于频繁。' : `服务异常（HTTP ${response.status}）`;
throw new Error(msg);
}
const data = await response.json();
const raw = data?.choices?.[0]?.message?.content?.trim() || data?.choices?.[0]?.text?.trim() || data?.content?.[0]?.text?.trim();
if (!raw) throw new Error('返回内容为空');
const pairs = parseTranslationPairs(raw);
if (pairs.length < idx.length * 0.5 && attempt < maxRetries) {
console.warn(`[TR] 翻译不完整 (${pairs.length}/${idx.length})，重试 ${attempt + 1}/${maxRetries}`);
lastError = new Error('翻译不完整');
continue;
}
const result = idx.map((e, i) => ({ ...e, trans: pairs[i]?.trans || '' }));
/* 负缓存防护：一行都没解析出译文时不落盘。
   否则「网关返回非 => 格式文本」这类失败会被当成成功结果缓存 30 天，用户之后切到 all 档
   也会一直命中这份全空缓存（0 次请求、译文永远为空）。此时改走重试/继续分支。 */
const anyTranslated = result.some(e => e.trans && String(e.trans).trim());
if (!anyTranslated) {
console.warn(`[TR] 未解析出任何译文（${pairs.length}/${idx.length} 行），不写缓存`);
lastError = new Error('未解析出任何译文');
if (attempt < maxRetries) continue;
break;
}
setCachedTranslation(songName, artist, model, result, pathKey, lineFingerprint);
return result;
} catch (error) {
lastError = error;
if (/TIMEOUT|ETIMEDOUT|NETWORK/i.test(error.message)) {
throw new Error('网络超时，请检查网络连接后重试。');
}
if (attempt >= maxRetries) break;
await delay(1000 * (attempt + 1));
}
}
throw lastError || new Error('翻译失败');
}
const albumArtUrlCache = new Map();
const ALBUM_ART_CACHE_TTL = 24 * 60 * 60 * 1000; // 24小时
async function getAlbumArtUrl(picId, source = currentSettings.source, options = {}) {
const cacheKey = `${picId}:${source}`;
if (albumArtUrlCache.has(cacheKey)) {
/* 缓存里可能是升级前存入的 http 地址（页面协议/部署环境切换后），取出时再升一次，
   避免旧缓存让混合内容拦截复现。 */
return upgradeInsecureUrl(albumArtUrlCache.get(cacheKey));
}
try {
const normalizedSource = normalizeMusicSource(source);
if (normalizedSource === 'kugou') {
const directUrl = normalizeKugouImageUrl(picId);
if (/^https?:\/\//i.test(directUrl)) {
albumArtUrlCache.set(cacheKey, directUrl);
setTimeout(() => albumArtUrlCache.delete(cacheKey), ALBUM_ART_CACHE_TTL);
return directUrl;
}
}
const _init = {};
/* 同上：必须用私有名 _priority，不能用标准化的 priority 字段 */
if (options && typeof options.priority === 'number') _init._priority = options.priority;
const r = await wrappedFetch(`https://music-api.gdstudio.xyz/api.php?types=pic&source=${normalizedSource}&id=${encodeURIComponent(picId)}&size=500`, _init);
if (!r.ok) throw new Error('无法获取专辑图片');
const data = await r.json();
if (!data.url) throw new Error('无效的专辑图片URL');
/* 第三方接口可能返回 http 资源，同样在出口统一升级（见 upgradeInsecureUrl 注释） */
const url = upgradeInsecureUrl(data.url.replace(/\\/g, ''));
albumArtUrlCache.set(cacheKey, url);
setTimeout(() => albumArtUrlCache.delete(cacheKey), ALBUM_ART_CACHE_TTL);
return url;
} catch (e) {
console.error('Error fetching album art:', e);
return null;
}
}
async function loadAlbumArt(picId, source) {
console.log('[loadAlbumArt] 开始加载专辑封面, picId:', picId, 'source:', source);
albumArt.classList.remove('loaded');
const bgDiv = document.querySelector('.am-background');
if (!bgDiv) {
console.error('[loadAlbumArt] 错误: 未找到 .am-background 元素！');
return;
}
if (!picId) {
console.warn('[loadAlbumArt] picId 为空，使用默认背景');
albumArt.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
albumArt.classList.add('loaded');
bgDiv.style.backgroundImage = 'none';
bgDiv.style.backgroundColor = 'var(--bg-dark)';
return;
}
try {
const url = await getAlbumArtUrl(picId, source);
console.log('[loadAlbumArt] 获取到图片 URL:', url);
if (!url) {
throw new Error('专辑封面 URL 为空');
}
const img = new Image();
img.crossOrigin = 'anonymous'; // 尝试跨域，但不强制依赖它
img.onload = () => {
console.log('[loadAlbumArt] 图片加载成功，开始应用封面和背景');
/* 图片已就绪：与切歌过渡共用叠化通道（旧图静止铺底 + 新图原位缓慢浮现），
   智能过渡/无缝换歌等走本函数的路径也是同一效果 */
endTrackTransition(() => {
albumArt.src = url;
sendCoverToPip(url);
albumArt.classList.add('loaded');
/* albumArtContainer 在新卡片布局中已移除，跳过封面背景设置 */
if (albumArtContainer) albumArtContainer.style.backgroundImage = `url(${url})`;
bgDiv.style.setProperty('background-image', `url(${url})`, 'important');
bgDiv.style.setProperty('background-size', 'cover', 'important');
bgDiv.style.setProperty('background-position', 'center', 'important');
bgDiv.style.setProperty('background-repeat', 'no-repeat', 'important');
bgDiv.style.setProperty('filter', 'blur(30px) brightness(0.6)', 'important');
bgDiv.style.setProperty('transform', 'scale(1.2)', 'important');
bgDiv.style.backgroundColor = 'transparent';
console.log('[loadAlbumArt] 模糊背景设置成功');
/* 动态背景：img 已带 crossOrigin='anonymous'，直接传元素可省一次网络加载 */
window.HarmoniaDynamicBg?.notifyCover(url, img);
});
};
img.onerror = (err) => {
console.error('[loadAlbumArt] 图片加载失败:', err, 'URL:', url);
albumArt.src = `https://picsum.photos/seed/${Date.now()}/500`;
albumArt.classList.add('loaded');
bgDiv.style.backgroundImage = 'none';
bgDiv.style.backgroundColor = 'var(--bg-dark)';
bgDiv.style.filter = ''; // 清除模糊，避免纯色模糊奇怪
bgDiv.style.transform = '';
};
img.src = url;
} catch (error) {
console.error('[loadAlbumArt] 获取专辑封面 URL 失败:', error);
albumArt.src = `https://picsum.photos/seed/${Date.now()}/500`;
albumArt.classList.add('loaded');
if (bgDiv) {
bgDiv.style.backgroundImage = 'none';
bgDiv.style.backgroundColor = 'var(--bg-dark)';
bgDiv.style.filter = '';
bgDiv.style.transform = '';
}
}
}
const bgModeSelect = document.getElementById('bg-mode-select');
const fluidBg = document.getElementById('fluid-bg-container');
const staticBg = document.getElementById('bg-blur');
/* MV 播放功能（实验性）：开关开启时才在 FAB 中显示 MV 按钮 */
function applyMvFeatureVisibility() {
const enabled = localStorage.getItem(MV_FEATURE_KEY) === 'true';
const mvFab = document.querySelector('.fab-item[data-action="mv"]');
if (mvFab) mvFab.style.display = enabled ? '' : 'none';
return enabled;
}
document.addEventListener('DOMContentLoaded', () => {
const savedMode = localStorage.getItem('settings-bg-mode') || 'static';
if (bgModeSelect) bgModeSelect.value = savedMode;
updateKugouAccountUI();
window.addEventListener('offline', () => {
showDynamicIslandToast('⚠️ 网络已断开，部分功能不可用', 4000);
});
window.addEventListener('online', () => {
showDynamicIslandToast('✅ 网络已恢复', 2000);
});
if (!navigator.onLine) {
showDynamicIslandToast('⚠️ 当前处于离线状态', 4000);
}
const savedRenderer = localStorage.getItem(LYRICS_RENDERER_MODE_KEY) || 'amll';
if (savedRenderer === 'amll') {
const delayMs = isMobile() ? 800 : 200;
setTimeout(() => {
ensureAMLLPlayer().catch(() => {
console.warn('[AMLL] 预加载失败，将在首次播放时重试');
});
}, delayMs);
}
});
(function fetchStartupBackground() {
/* 开屏背景图加固（2026-09 修复）：旧实现失败也写 startupBgFetched → 本次会话不再重试，
   且图片 URL 未经预检直接上屏，CDN 偶发慢/断连时就永久白屏。现改为：
   最多 2 次尝试 + 指数退避；用 Image() 预检真正加载成功才应用并写标记。 */
if (sessionStorage.getItem('startupBgFetched')) return;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const upgradeUrl = u => {
try {
if (location.protocol === 'https:' && typeof u === 'string' && u.startsWith('http://')) return 'https://' + u.slice(7);
} catch (_) {}
return u;
};
const tryFetchStartupBackground = async () => {
const deviceType = isMobile() ? 'wap' : 'pc';
const apiUrl = `https://v2.xxapi.cn/api/randomAcgPic?type=${deviceType}`;
const res = await fetch(apiUrl, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
if (!res.ok) throw new Error('API HTTP ' + res.status);
const json = await res.json();
if (!(json?.code === 200 && json?.data)) throw new Error('API 数据异常');
const picUrl = upgradeUrl(String(json.data));
await new Promise((resolve, reject) => {
const img = new Image();
img.crossOrigin = 'anonymous';
img.onload = () => resolve();
img.onerror = () => reject(new Error('图片加载失败'));
img.decoding = 'async';
img.src = picUrl;
if (img.complete && img.naturalWidth > 0) resolve();
});
const bgDiv = document.querySelector('.am-background');
if (!bgDiv) throw new Error('背景节点缺失');
bgDiv.style.backgroundImage = `url("${picUrl}")`;
bgDiv.style.backgroundSize = 'cover';
bgDiv.style.backgroundPosition = 'center';
bgDiv.style.backgroundRepeat = 'no-repeat';
bgDiv.classList.add('has-art');
sessionStorage.setItem('startupBgFetched', '1');
};
const run = async () => {
for (let attempt = 0; attempt < 2; attempt++) {
try { await tryFetchStartupBackground(); return; }
catch (err) {
console.warn('[StartupBg] 第' + (attempt + 1) + '次获取失败:', err);
if (attempt === 0) await sleep(2000);
}
}
};
const schedule = () => { run().catch(() => {}); };
if (window.requestIdleCallback) {
requestIdleCallback(() => schedule(), { timeout: 3000 });
} else {
setTimeout(schedule, 1500);
}
})();
async function getAudioUrl(id, source = currentSettings.source, song = null, options = {}) {
try {
const normalizedSource = normalizeMusicSource(source);
if (normalizedSource === 'kugou') {
const hash = String(song?.hash || song?.id || id || '').trim();
if (!hash) throw new Error('缺少酷狗歌曲 hash');
return await getKugouAudioUrlByHash(hash, options);
}
const playableId = song?.songId || id;
/* options.signal：调用方（预加载/切歌）可用它真正取消在途请求。
   options.priority：0=交互（用户点了播放）1=预取（下一首预加载）—— 交给调度器排序。
   ⚠ 落到 init 上必须改名 `_priority`：`priority` 是标准化 RequestInit 枚举字段，
   传数字会让 fetch 在发请求前抛 TypeError（曾导致所有请求静默发不出去）。 */
const init = {};
if (options && options.signal) init.signal = options.signal;
if (options && typeof options.priority === 'number') init._priority = options.priority;
const r = await wrappedFetch(`https://music-api.gdstudio.xyz/api.php?types=url&source=${normalizedSource}&id=${encodeURIComponent(playableId)}&br=${currentSettings.quality}`, init);
const data = await r.json();
if (!data.url) throw new Error('无法获取音频链接');
return data.url.replace(/\\/g, '');
} catch (e) {
console.error('Error fetching audio URL:', e);
throw e;
}
}
async function searchKugouTracks(query, page = 1, pageSize = 20) {
if (!kugouToken) {
throw new Error('请先在设置-账户中登录酷狗账号');
}
const timestamp = Date.now();
const url = `${KUGOU_API_BASE}/search?keywords=${encodeURIComponent(query)}&page=${page}&pagesize=${pageSize}&timestamp=${timestamp}`;
const res = await wrappedFetchWithRetry(url, { credentials: 'include' });
if (!res.ok) throw new Error('酷狗搜索失败');
const payload = await res.json();
const lists = payload?.data?.lists;
if (payload?.status !== 1 || !Array.isArray(lists)) {
throw new Error(payload?.error_msg || payload?.msg || '酷狗搜索结果异常');
}
return lists.map(normalizeKugouSearchResult).filter(Boolean);
}
async function searchMusic(query, page = 1) {
if (!query.trim()) {
showError('请输入搜索内容');
return;
}
/* M10: 搜索序列令牌——快速翻页/连续搜索时，慢的旧响应不得覆盖新结果 */
const thisSearchToken = ++searchRequestToken;
startRequest(); // 开始请求，收缩岛并显示”正在请求中”
try {
clearError();
const source = normalizeMusicSource(currentSettings.source);
let data = [];
if (source === 'kugou') {
data = await searchKugouTracks(query, page, 20);
} else {
const r = await wrappedFetch(`https://music-api.gdstudio.xyz/api.php?types=search&source=${source}&name=${encodeURIComponent(query)}&count=20&pages=${page}`, { _priority: 0 });
if (!r.ok) throw new Error('搜索失败');
const raw = await r.json();
data = Array.isArray(raw)
? raw.map(item => normalizeTrack({ ...item, source, songId: item?.songId || item?.id }, source))
: [];
}
if (thisSearchToken !== searchRequestToken) return; // 已有更新的搜索请求，丢弃本次结果
if (!data || data.length === 0) throw new Error('未找到相关歌曲');
currentSearchResults = data;
displaySearchResults(data);
updatePagination(page);
currentPage = page;
endRequest(true);
expandDynamicIsland();
} catch (e) {
if (thisSearchToken !== searchRequestToken) return; // 旧请求的错误不覆盖新请求状态
endRequest(false);
showError(e.message);
searchResults.innerHTML = '';
pagination.style.display = 'none';
}
}
function ensureSearchResultsDelegation() {
if (!searchResultsClickBound) {
searchResults.addEventListener('click', (e) => {
/* 设置内搜索结果：走跳转，绝不进入歌曲索引取值（否则会误触发 playTrack） */
const ssItem = e.target.closest('.island-setting-item');
if (ssItem && searchResults.contains(ssItem)) {
e.stopPropagation();
ssJumpTo(ssItem.dataset.settingKey);
return;
}
const actionBtn = e.target.closest('.island-result-action');
const resultItem = e.target.closest('.island-result-item');
if (!resultItem || !searchResults.contains(resultItem)) return;
const idx = parseInt(resultItem.dataset.index, 10);
const song = currentSearchResults[idx];
if (!song) return;
if (actionBtn) {
e.stopPropagation();
if (actionBtn.classList.contains('favorite')) {
const added = addToFavorites(song);
if (added) {
actionBtn.innerHTML = '<i class="fas fa-check"></i>';
actionBtn.classList.add('active');
setTimeout(() => {
actionBtn.innerHTML = '<i class="fas fa-heart"></i>';
actionBtn.classList.remove('active');
}, 1000);
}
} else if (actionBtn.classList.contains('playlist')) {
showAddToPlaylistMenu(song, resultItem);
} else {
addToPlaylist(song);
}
return;
}
playTrack(idx);
});
searchResultsClickBound = true;
}
if (!paginationClickBound) {
pagination.addEventListener('click', (e) => {
const btn = e.target.closest('.island-page-btn[data-page-action]');
if (!btn || btn.disabled) return;
const action = btn.dataset.pageAction;
if (action === 'prev' && currentPage > 1) {
searchMusic(searchInput.value.trim(), currentPage - 1);
} else if (action === 'next') {
searchMusic(searchInput.value.trim(), currentPage + 1);
}
});
paginationClickBound = true;
}
}
function displaySearchResults(results) {
ensureSearchResultsDelegation();
searchResults.innerHTML = '';
if (results.length === 0) {
searchResults.innerHTML = `<div class="island-empty">
<i class="fas fa-search"></i>
<div class="island-empty-text">未找到相关歌曲</div>
</div>`;
pagination.style.display = 'none';
return;
}
const fragment = document.createDocumentFragment();
results.forEach((song, idx) => {
const item = document.createElement('div');
item.className = 'island-result-item';
item.dataset.index = idx;
const artists = toArtistText(song.artist);
const sourceBadge = getSourceBadgeHtml(song);
item.innerHTML = `
<div class="island-result-info">
<div class="island-result-title-row">
<div class="island-result-title">${escapeHtml(song.name || '未知歌曲')}</div>
${sourceBadge}
</div>
<div class="island-result-artist">${escapeHtml(artists)}</div>
</div>
<div class="island-result-actions">
<button class="island-result-action" data-index="${idx}" title="添加到播放列表">
<i class="fas fa-plus"></i>
</button>
<button class="island-result-action playlist" data-index="${idx}" title="加入歌单">
<i class="fas fa-list-ul"></i>
</button>
<button class="island-result-action favorite" data-index="${idx}" title="添加到收藏">
<i class="fas fa-heart"></i>
</button>
</div>`;
fragment.appendChild(item);
});
searchResults.appendChild(fragment);
applyIslandTitleMarquee();
pagination.style.display = 'flex';
}
/* 灵动岛搜索结果的歌名跑马灯（复用既有歌手行的同一套口径）。
 *
 * 需求：歌名**必须只占一行**，超长时以跑马灯滚动展示；「是否超长」按每条自身的
 * 可用宽度实时测量，因此天然随设备尺寸/字号自适应（不写死任何长度阈值）。
 *
 * 与 setNowPlayingArtist 的差异：
 *   - 这里是对已渲染的**多条**条目批量处理，故遍历 .island-result-title；
 *   - 关键帧按「条目序号」动态生成：每条的歌名长度不同 → 位移距离与停顿占比都不同，
 *     无法共用一个 @keyframes。故每条一个唯一 id，并只重写自己那个 <style> 节点。
 *   - 结果列表会被整体重建，所以旧的关键帧 <style> 需要按前缀回收，避免节点堆积。
 *
 * 降级：HarmoniaLib 缺失或用户偏好减少动效时保持纯文本 + CSS 省略号（仍是单行）。 */
var ISLAND_TITLE_MARQUEE_CFG = { speedPxPerSec: 30, holdMs: 3000, gapPx: 48 };
var ISLAND_TITLE_MARQUEE_PREFIX = 'harmonia-island-title-kf-';
/* 灵动岛宽度过渡时长（见 css/base.css 的 .dynamic-island transition: width 0.55s）+ 余量。
   量宽必须在这之后进行，原因见 applyIslandTitleMarquee 的说明。 */
var ISLAND_WIDTH_TRANSITION_MS = 600;
var ISLAND_MARQUEE_MAX_DEFER = 3;   // 病态情况下防止无限推迟
var islandMarqueeDeferTimer = null;
var islandMarqueeDeferCount = 0;

/* 取标题的纯文本：若已是跑马灯轨道，从第一段还原。
   直接读 textContent 会拿到「两段拼接」的重复文案，绝不能当原文用。 */
function islandTitlePlainText(el) {
  var seg = el.querySelector('.island-title-marquee-seg');
  return seg ? seg.textContent : el.textContent;
}

/* 把标题复位成纯文本并清掉滚动态（有轨道时一并移除）。 */
function resetIslandTitleText(el) {
  if (!el) return;
  var seg = el.querySelector('.island-title-marquee-seg');
  if (seg) el.textContent = seg.textContent;
  el.classList.remove('is-scrolling');
}

/* 灵动岛的宽度过渡是否仍在进行。
   过渡中（以及收起态）量到的是「非展开宽度」：实测收起态 180px 下标题可用宽只有
   14px，而「动态背景」文本宽 60px —— 任何标题都会被判为需要滚动。必须等过渡结束再量。 */
function isIslandWidthAnimating() {
  if (!dynamicIsland || typeof dynamicIsland.getAnimations !== 'function') return false;
  try {
    return dynamicIsland.getAnimations().some(function (a) {
      return a && a.transitionProperty === 'width';
    });
  } catch (_) { return false; }
}

function applyIslandTitleMarquee() {
  if (!searchResults) return;
  var titles = searchResults.querySelectorAll('.island-result-title');
  /* 先回收上一轮为结果行生成的关键帧，避免节点堆积 */
  document.querySelectorAll('style[id^="' + ISLAND_TITLE_MARQUEE_PREFIX + '"]').forEach(function (n) {
    n.parentNode && n.parentNode.removeChild(n);
  });
  if (!titles.length) return;

  /* 先无条件把标题复位成纯文本，再决定是否滚动。
     旧实现只在「需要滚动」的分支里重建轨道，而「不需要滚动」的分支直接 return，
     于是任何一次误判（例如在收起态量宽）留下的轨道就永久驻留 DOM：
     文案两段重复 + 内联 animation 无限循环，之后宽度够了也无人清理。
     这正是「搜索一次后收起再展开，短名字也开始滚动」的直接原因。 */
  titles.forEach(resetIslandTitleText);

  /* 收起态量宽必然出错，直接返回；展开时（toggleDynamicIsland /
     expandDynamicIsland 的展开分支）会再调一次本函数。 */
  if (dynamicIsland && !dynamicIsland.classList.contains('expanded')) {
    islandMarqueeDeferCount = 0;
    return;
  }
  /* 展开过渡中量宽同样出错（宽度仍是收起态附近的值）：等过渡结束再量。 */
  if (isIslandWidthAnimating() && islandMarqueeDeferCount < ISLAND_MARQUEE_MAX_DEFER) {
    islandMarqueeDeferCount++;
    if (islandMarqueeDeferTimer) clearTimeout(islandMarqueeDeferTimer);
    islandMarqueeDeferTimer = setTimeout(function () {
      islandMarqueeDeferTimer = null;
      applyIslandTitleMarquee();
    }, ISLAND_WIDTH_TRANSITION_MS);
    return;
  }
  islandMarqueeDeferCount = 0;

  var lib = (typeof HarmoniaLib !== 'undefined' && HarmoniaLib
    && typeof HarmoniaLib.computeArtistMarquee === 'function') ? HarmoniaLib : null;
  if (!lib || prefersReducedMotion()) return;

  titles.forEach(function (el, i) {
    var text = islandTitlePlainText(el);
    if (!text) return;
    /* 此时已是纯文本：CSS 的 white-space:nowrap 让 scrollWidth 即完整文本宽，
       clientWidth 即限长后的可用宽（与歌手行同一手法，无需离屏克隆元素）。 */
    var r = lib.computeArtistMarquee(el.scrollWidth, el.clientWidth, ISLAND_TITLE_MARQUEE_CFG);
    if (!r.scrolling) return;
    var st = document.createElement('style');
    st.id = ISLAND_TITLE_MARQUEE_PREFIX + i;
    st.textContent = '@keyframes islandTitleScroll' + i + '{0%{transform:translateX(0)}'
      + r.keyframePct + '%{transform:translateX(-' + r.distance + 'px)}'
      + '100%{transform:translateX(-' + r.distance + 'px)}}';
    document.head.appendChild(st);
    /* 两段轨道，第二段对读屏隐藏（避免同一歌名被念两遍） */
    el.textContent = '';
    var track = document.createElement('span');
    track.className = 'island-title-marquee';
    for (var k = 0; k < 2; k++) {
      var seg = document.createElement('span');
      seg.className = 'island-title-marquee-seg';
      seg.textContent = text;
      if (k) seg.setAttribute('aria-hidden', 'true');
      track.appendChild(seg);
    }
    el.appendChild(track);
    el.classList.add('is-scrolling');
    track.style.animation = 'islandTitleScroll' + i + ' ' + r.totalMs + 'ms linear infinite';
  });
}
function updatePagination(curPage) {
ensureSearchResultsDelegation();
pagination.innerHTML = `
<button class="island-page-btn" data-page-action="prev" ${curPage <= 1 ? 'disabled' : ''}>上一页</button>
<button class="island-page-btn active" style="cursor:default;" disabled>第 ${curPage} 页</button>
<button class="island-page-btn" data-page-action="next">下一页</button>
`;
}
/* 歌曲级缓存（2分钟TTL，酷狗API缓存机制） */
const SONG_CACHE_TTL = 2 * 60 * 1000;
const songCache = new Map();
function getSongCacheKey(song){ return (song?.id || song?.hash || '') + ':' + normalizeMusicSource(song?.source); }
function getCachedSong(song) {
    const key = getSongCacheKey(song);
    const entry = songCache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.ts > SONG_CACHE_TTL) { songCache.delete(key); return null; }
    console.log('[SongCache] 缓存命中:', key);
    return entry;
}
function setCachedSong(song, data) {
    songCache.set(getSongCacheKey(song), { ...data, ts: Date.now() });
    for (const [k, v] of songCache) { if (Date.now() - v.ts > SONG_CACHE_TTL) songCache.delete(k); }
}
async function playSong(song, isFromPlaylist = false) {
const thisToken = ++currentPlayToken;  // 每个播放请求获得唯一令牌
/* 专辑图缩放：本次播放请求的票据（0 = 本次未参与，例如被 guardSongSwitch 挡掉）。
   必须在 try 之外声明，finally 才看得见。 */
let coverRequestTicket = 0;
if (gaplessPreloadAbort) { gaplessPreloadAbort.abort(); gaplessPreloadAbort = null; }  // 取消过时的预加载
gaplessPreloadUrl = null;
gaplessPreloadedSongId = null;
try {
if (guardSongSwitch(song?.id)) return;
clearError();
if (currentMvVideoUrl && mvVideoPlayer.src && !mvVideoPlayer.paused) {
stopCurrentMv();
}
startTrackTransition();
/* 专辑图缩放：置位「切换闸门」。位置有两个硬约束：
   ① 必须在 guardSongSwitch 之后 —— 被挡掉的重复点击不得改动闸门归属；
   ② 必须在任何 await 之前 —— 换 src 引起的那次 pause 就在下面的 await 之后，
      晚于它的置位等于没有闸门，切歌会先缩再涨。 */
if (window.HarmoniaCoverScale) coverRequestTicket = window.HarmoniaCoverScale.notifyPlayRequest();
setNowPlayingTitle(song.name || '未知歌曲');
const songSourceName = getMusicSourceName(song?.source);
const artistText = toArtistText(song.artist);
if (nowPlayingArtist) {
setNowPlayingArtist(`${songSourceName} · ${artistText}`);
}
currentSongInfo = {
name: song.name || '未知歌曲',
artist: `${songSourceName} · ${artistText}`,
album: song.album || '',
source: songSourceName
};
window.__lastSongInfo = currentSongInfo;
currentSongData = song;
updatePlayButtonState();
if (typeof updatePlayerStar === 'function') updatePlayerStar();
if (song.id) {
harmoniaStats.playCount = harmoniaStats.playCount || {};
harmoniaStats.playCount[song.id] = (harmoniaStats.playCount[song.id] || 0) + 1;
harmoniaStats.songInfo = harmoniaStats.songInfo || {};
harmoniaStats.songInfo[song.id] = { name: song.name || '未知歌曲', artist: artistText };
saveStatsThrottled();
}
if (lyricsPanelState) renderLyricsPanel();
updatePageTitle();
currentPlayingId = song.id;
if (isFromPlaylist) {
currentPlaylistIdx = getPlaylistIndexById(song.id);
}
sendCurrentSongToDesktop();
/* 检查歌曲级缓存（2分钟内复用） */
const cachedSong = getCachedSong(song);
let audioUrl;
if (cachedSong && cachedSong.audioUrl) {
    audioUrl = cachedSong.audioUrl;
    /* 应用缓存的封面 */
    if (cachedSong.albumArtUrl) {
        applyAlbumArtWithPreload(cachedSong.albumArtUrl, (preImg) => {
        albumArt.src = cachedSong.albumArtUrl;
        lastAppliedCoverUrl = cachedSong.albumArtUrl;
        sendCoverToPip(cachedSong.albumArtUrl);
        albumArt.classList.add('loaded');
        if (albumArtContainer) albumArtContainer.style.backgroundImage = `url(${cachedSong.albumArtUrl})`;
        const bgDiv = document.querySelector('.am-background');
        if (bgDiv) {
            bgDiv.style.setProperty('background-image', `url(${cachedSong.albumArtUrl})`, 'important');
            bgDiv.style.setProperty('background-size', 'cover', 'important');
            bgDiv.style.setProperty('background-position', 'center', 'important');
            bgDiv.style.setProperty('filter', 'blur(30px) brightness(0.6)', 'important');
            bgDiv.style.backgroundColor = 'transparent';
        }
        /* 动态背景：复用同一份已就绪封面，不额外发起图片请求 */
        window.HarmoniaDynamicBg?.notifyCover(cachedSong.albumArtUrl, preImg);
        });
    }
    /* 应用缓存的歌词 */
    if (cachedSong.lyricLines && cachedSong.lyricLines.length) {
        await renderAMLLLines(cachedSong.lyricLines, cachedSong.lyricOpts || {});
    } else {
        /* 缓存命中但歌词为空：renderAMLLLines 不会被调用，需单独同步一次判定 */
        updateLyricsAvailability([]);
    }
    console.log('[SongCache] 跳过所有API请求，直接使用缓存');
} else {
    /* 并行获取封面URL、歌词、音频URL */
    /* 优先级：这是用户主动点播，全部走交互档（0），优先于下一首预取。 */
    const albumArtUrlPromise = getAlbumArtUrl(song.pic_id, song.source, { priority: 0 });
    const lyricsPromise = requestLyricsOnlyForSong(song);
    const audioUrlPromise = getAudioUrl(song.id, song.source, song, { priority: 0 }).catch(err => { console.warn('[Play] 音频URL获取失败:', err); throw err; });
    const [artUrl, _lyricsResult, audUrl] = await Promise.all([albumArtUrlPromise, lyricsPromise, audioUrlPromise]);
    audioUrl = audUrl;
    const albumArtUrl = artUrl;
    /* 封面由 getAlbumArtUrl 返回 URL，手动应用到DOM（此时 lyrics 已渲染完毕） */
    /* 注意：不可在预加载前直接写 albumArt.src —— 那会让叠化浮现的旧图快照拿到新图 */
    if (albumArtUrl) {
        applyAlbumArtWithPreload(albumArtUrl, (preImg) => {
        albumArt.src = albumArtUrl;
        lastAppliedCoverUrl = albumArtUrl;
        sendCoverToPip(albumArtUrl);
        albumArt.classList.add('loaded');
        if (albumArtContainer) albumArtContainer.style.backgroundImage = `url(${albumArtUrl})`;
        const bgDiv = document.querySelector('.am-background');
        if (bgDiv) {
            bgDiv.style.setProperty('background-image', `url(${albumArtUrl})`, 'important');
            bgDiv.style.setProperty('background-size', 'cover', 'important');
            bgDiv.style.setProperty('background-position', 'center', 'important');
            bgDiv.style.setProperty('filter', 'blur(30px) brightness(0.6)', 'important');
            bgDiv.style.backgroundColor = 'transparent';
        }
        /* 动态背景：复用同一份已就绪封面，不额外发起图片请求 */
        window.HarmoniaDynamicBg?.notifyCover(albumArtUrl, preImg);
        });
    }
    /* 写入缓存（使用全局变量获取已渲染的歌词数据和选项） */
    setCachedSong(song, { audioUrl, albumArtUrl, lyricLines: amLyricsData, lyricOpts: { ...currentLyricRenderOptions } });
}
if (thisToken !== currentPlayToken) return;  // 请求返回后检查，确保仍是最新请求
/* 3D 丽音：选路必须早于写 src 与建媒体源节点（crossOrigin 也只能先定），
   await 之后要再复核 token——慢探测期间可能已经切歌。 */
const spatialRoute = await resolveSpatial3dMediaUrl(audioPlayer, audioUrl, song.source, song);
if (thisToken !== currentPlayToken) return;  // 选路返回后再次检查，确保仍是最新请求
/* 均衡器能力探测必须用**实际要播的地址**（spatialRoute.url）：
   原始 audioUrl 在 HTTPS 页面上是 http://（酷狗），浏览器按混合内容直接拦截，
   探测必然失败 → 均衡器被误判为「不支持」而自动关闭。代理地址是 HTTPS 且带 ACAO:*，
   探测才能反映真实可播性。 */
const eqProbeUrl = spatialRoute.url || audioUrl;
if (eqSettings.enabled && !eqGraphInitialized) {
const eqSupport = await probeEqUrlSupport(eqProbeUrl);
if (!eqSupport.ok) {
eqSettings.enabled = false;
persistAndRefreshEqUi();
showError(`当前歌曲音源不支持浏览器均衡器，已自动关闭：${eqSupport.reason}`, 4800);
}
} else if (eqSettings.enabled && eqGraphInitialized) {
const eqSupport = await probeEqUrlSupport(eqProbeUrl);
if (!eqSupport.ok && !eqSupportNoticeShown) {
eqSupportNoticeShown = true;
showError('这个音源不支持浏览器均衡器。为避免静音，请刷新页面后保持均衡器关闭，或切换到支持跨域音频处理的音源。', 6000);
}
}
/* 元素已挂图时，非 CORS-safe 的地址绝不能喂给它：那会让元素 tainted → 整条图静音，
   而 currentTime 照常推进（用户看到的正是「进度在走却没声音」）。
   此时换一个从未挂图的新元素来播：声音保住，这首歌暂时没有 3D 效果。 */
if (!spatialRoute.corsSafe && stElementSources.has(audioPlayer)) {
spatial3dReplaceMediaElement();
}
applySpatial3dMediaRoute(audioPlayer, spatialRoute);
audioPlayer.src = spatialRoute.url;
/* 挂图不可逆、首次还会联网探测，故只在路由要求且开关仍在时才做。
   失败（含无 AudioContext）一律不 return：普通播放照常继续，只是没有 3D 效果。 */
if (spatialRoute.shouldAttach && spatial3dEnabled()) {
try {
if (await ensureSpatial3dAttach()) applyMasterVolume();
} catch (e) { console.warn('[Spatial3d] 播放链挂图失败:', e && e.message); }
}
/* 挂图首次会联网探测，期间可能已经切歌；过期请求不得继续 seek/play。 */
if (thisToken !== currentPlayToken) return;
if(typeof currentPlaybackRate!=='undefined'&&currentPlaybackRate!==1){try{audioPlayer.playbackRate=currentPlaybackRate;}catch(e){}}
if (audioPlayer._restoreId === song.id && audioPlayer._restoreTime > 0) {
audioPlayer.currentTime = audioPlayer._restoreTime;
delete audioPlayer._restoreTime;
delete audioPlayer._restoreId;
}
await audioPlayer.play()
.then(() => {
playButton.innerHTML = '<i class="fas fa-pause"></i>';
isPlaying = true;
updatePageTitle();
addToHistory(song);
if (isFromPlaylist) {
currentActivePlaylist = playlist;
} else {
currentTrackIndex = -1;
}
if (currentTab === 'playlist') {
renderPlaylist();
}
})
.catch(e => {
playButton.innerHTML = '<i class="fas fa-play"></i>';
isPlaying = false;
updatePageTitle();
/* 代理音源播放失败：先回退原地址（保留进度），否则用户会卡在永远播不出的代理地址上。
   只在「本次请求仍是最新」时回退，避免过期请求把新歌拨回旧地址。 */
if (audioPlayer.dataset.spatial3dProxied === 'true' && thisToken === currentPlayToken) {
spatial3dFallbackToOriginal('代理音源播放失败：' + (e && e.message));
return;
}
if (e.name === "NotAllowedError" || e.name === "AbortError") {
showError('播放被阻止：请点击播放按钮。');
} else {
showError('播放失败: ' + e.message);
}
});
} catch (e) {
showError(e.message);
playButton.innerHTML = '<i class="fas fa-play"></i>';
isPlaying = false;
updatePageTitle();
} finally {
/* 专辑图缩放：请求结算（成功或失败）解除切换闸门。
   缺了这条，取地址失败（无版权 / 20028）后闸门会一直挂着，
   用户接下来按暂停将不缩小封面 —— 直接违反需求 4。
   成功路径上闸门已由 play 事件提前解除，这里的重复解除是幂等的。 */
if (coverRequestTicket && window.HarmoniaCoverScale) {
window.HarmoniaCoverScale.notifyPlayRequestSettled(coverRequestTicket);
}
}
}
async function playFromPlaylist(index) {
const arr = getActivePlaylistArray();
if (index < 0 || index >= arr.length) return;
const song = arr[index];
currentActivePlaylist = arr;
currentPlaylistIdx = index;
await playSong(song, false);
if (currentTab === 'playlist') renderPlaylist();
}
async function playTrackFromItem(item) {
currentActivePlaylist = [];
currentPlaylistIdx = -1;
await playSong(item, false);
}
async function playTrack(index) {
if (index < 0 || index >= currentSearchResults.length) return;
currentActivePlaylist = currentSearchResults;
await playSong(currentSearchResults[index], false);
currentPlaylistIdx = -1;
}
/* LRC 家族解析：官方 parseLrcLike 优先，pure.js 手写实现兜底。
 *
 * 官方入口按文档（https://amll.dev/guides/lyric/quickstart）覆盖整个 LRC 家族——
 * 普通 LRC / LRC A2 / SPL / ESLyric 同属一个语法家族，解析规则以 SPL 标准为准。
 * 手写实现只识别 [mm:ss.xx] 与 [mm:ss:xx]，且把「多时间戳行」折叠为最早的一个；
 * 官方实现额外支持：
 *   - SPL 规范时间戳（分 1~3 位、秒 1~2 位、毫秒 1~6 位，不足 3 位视为后位补 0）；
 *   - 显式行结尾（行末再写一个时间戳）；
 *   - 行内逐字标记（尖括号形式，LRC A2 / SPL）；
 *   - `#` 与 `//` 开头的注释行。
 * 手写实现保留为兜底，并继续作为 pure.js 的可测试契约（tests/js/pure.test.js 覆盖）。
 *
 * 注意返回形状：本函数保持既有契约 [{ time(秒), text, translation }]，不返回官方
 * LyricParseResult 的元数据（本工程各处均按行数组消费；元数据在本工程另有来源）。 */
function parseLyrics(lyricText) {
if (!lyricText) return [];
if (amllLyricModule?.parseLrcLike) {
try {
const lines = amllLinesToLegacyWordLines(amllLyricModule.parseLrcLike(String(lyricText)).lines);
if (lines.length) return lines;
} catch (error) {
console.warn('[AMLL] parseLrcLike 失败，回退手写 LRC 解析:', error);
}
}
return HarmoniaLib.parseLyrics(lyricText);
}
async function displayAMLyrics(lyricResponse) {
if (!lyricResponse || !lyricResponse.lyric) {
return await renderAMLLLines([], { emptyText: '暂无歌词' });
}
rawLyricText = lyricResponse.lyric || '';
rawTlyricText = lyricResponse.tlyric || '';
rawTTMLText = '';   // 非 TTML 通路：清空，避免上一次的 TTML 被当作当前歌词
const lines = lrcResponseToAMLLLines(lyricResponse);
return await renderAMLLLines(lines, {
source: 'netease-lrc',
rawLyricText,
rawTlyricText,
emptyText: '暂无歌词'
});
}
function median(arr) {
if (!arr.length) return 0;
const a = [...arr].sort((x, y) => x - y);
const mid = Math.floor(a.length / 2);
return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
}
function alignMonotonicByTime(sourceTimes, targetTimes, maxDiff = 0.9) {
const mapping = new Array(sourceTimes.length).fill(-1);
let j = 0;
for (let i = 0; i < sourceTimes.length; i++) {
const t = sourceTimes[i];
while (j + 1 < targetTimes.length && targetTimes[j + 1] <= t) j++;
const cands = [j, j + 1].filter(x => x >= 0 && x < targetTimes.length);
let best = -1;
let bestDiff = Infinity;
for (const k of cands) {
const d = Math.abs(targetTimes[k] - t);
if (d < bestDiff) {
bestDiff = d;
best = k;
}
}
if (best !== -1 && bestDiff <= maxDiff) {
mapping[i] = best;
j = Math.max(j, best);
}
}
return mapping;
}
function estimateOffset(yrcTimes, lrcTimes) {
if (!yrcTimes.length || !lrcTimes.length) return 0;
const diffs = [];
let j = 0;
for (let i = 0; i < yrcTimes.length; i++) {
const yt = yrcTimes[i];
while (j + 1 < lrcTimes.length && lrcTimes[j + 1] <= yt) j++;
const cands = [j, j + 1].filter(x => x >= 0 && x < lrcTimes.length);
let best = -1;
let bestDiff = Infinity;
for (const k of cands) {
const d = Math.abs(lrcTimes[k] - yt);
if (d < bestDiff) {
bestDiff = d;
best = k;
}
}
if (best !== -1) {
diffs.push(lrcTimes[best] - yt);
}
}
return median(diffs);
}
function GetLyricsLayout(now, to, data) {
if (!Array.isArray(data) || data.length === 0) return LYRICS_OFFSET;
const maxIndex = data.length - 1;
now = Math.max(0, Math.min(now, maxIndex));
to = Math.max(0, Math.min(to, maxIndex));
if (lyricsHeightsPrefix.length !== data.length + 1) {
rebuildLyricsMetrics(data);
}
let res = 0;
if (to > now) {
res = lyricsHeightsPrefix[to] - lyricsHeightsPrefix[now];
} else if (to < now) {
res = -(lyricsHeightsPrefix[now] - lyricsHeightsPrefix[to]);
}
return res + LYRICS_OFFSET;
}
function findActiveLyricIndex(currentTime) {
if (!Array.isArray(amLyricsData) || amLyricsData.length === 0) return -1;
let idx = lastLyric;
if (idx >= 0 && idx < amLyricsData.length) {
if (currentTime < amLyricsData[idx].time) {
while (idx > 0 && amLyricsData[idx].time > currentTime) {
idx--;
}
if (amLyricsData[idx].time > currentTime) {
return -1;
}
while (idx + 1 < amLyricsData.length && amLyricsData[idx + 1].time <= currentTime) {
idx++;
}
return idx;
}
while (idx + 1 < amLyricsData.length && amLyricsData[idx + 1].time <= currentTime) {
idx++;
}
return idx;
}
let left = 0;
let right = amLyricsData.length - 1;
let answer = -1;
while (left <= right) {
const mid = (left + right) >> 1;
if (amLyricsData[mid].time <= currentTime) {
answer = mid;
left = mid + 1;
} else {
right = mid - 1;
}
}
return answer;
}
function UpdateLyricsLayout(mainIndex, highlightIndices, data, init = 1) {
if (!Array.isArray(data) || data.length === 0) return;
pendingLyricsLayout = {
mainIndex,
highlightIndices: Array.isArray(highlightIndices) && highlightIndices.length ? highlightIndices : [mainIndex],
data,
init
};
if (lyricsLayoutRAF) {
cancelAnimationFrame(lyricsLayoutRAF);
}
lyricsLayoutRAF = requestAnimationFrame(() => {
lyricsLayoutRAF = 0;
const task = pendingLyricsLayout;
pendingLyricsLayout = null;
if (!task || !Array.isArray(task.data) || task.data.length === 0) return;
const { mainIndex, data, init } = task;
const performanceMode = isPerformanceLyricsMode();
const previewMode = isPreviewLyricsMode();
const highlightSet = new Set(task.highlightIndices);
if (lyricsHeightsPrefix.length !== data.length + 1) {
rebuildLyricsMetrics(data);
}
for (let i = 0; i < data.length; i++) {
if (!data[i] || !data[i].ele) continue;
const ele = data[i].ele;
const isHighlight = highlightSet.has(i);
const distance = Math.abs(i - mainIndex);
const cOff = '255,255,255';
let targetColor = `rgba(${cOff},0.2)`;
let targetOpacity = '1';
let targetFilter = `blur(${distance}px)`;
let targetScale = 1;
if (performanceMode) {
targetColor = isHighlight ? `rgba(${cOff},1)` : `rgba(${cOff},0.32)`;
targetOpacity = String(Math.max(isHighlight ? 1 : 0.24, 0.92 - distance * 0.14));
targetFilter = 'none';
} else if (previewMode) {
const fadeOpacity = Math.max(0.18, 0.72 - distance * 0.12);
targetColor = isHighlight ? `rgba(${cOff},1)` : `rgba(${cOff},0.34)`;
targetOpacity = isHighlight ? '1' : String(fadeOpacity);
targetFilter = `blur(${isHighlight ? 0 : Math.min(3.2, 1.2 + distance * 0.6)}px)`;
targetScale = isHighlight ? 1.03 : Math.max(0.935, 0.985 - distance * 0.016);
} else {
const maxBlur = 6;
const hideBeyond = 12;
if (distance > hideBeyond) {
targetOpacity = '0';
targetFilter = 'none';
} else {
targetOpacity = (1 - distance / (hideBeyond + 2)).toFixed(2);
const blurPx = Math.min(distance * 0.8, maxBlur);
targetFilter = `blur(${blurPx}px)`;
}
targetColor = isHighlight ? `rgba(${cOff},1)` : `rgba(${cOff},0.2)`;
}
const targetTransform = previewMode
? `translate3d(0, ${GetLyricsLayout(mainIndex, i, data)}px, 0) scale(${targetScale})`
: `translateY(${GetLyricsLayout(mainIndex, i, data)}px)`;
if (ele.__lyricsHighlight !== isHighlight) {
ele.classList.toggle('highlight', isHighlight);
ele.__lyricsHighlight = isHighlight;
}
if (ele.__lyricsColor !== targetColor) {
ele.style.color = targetColor;
ele.__lyricsColor = targetColor;
}
if (ele.__lyricsOpacity !== targetOpacity) {
ele.style.opacity = targetOpacity;
ele.__lyricsOpacity = targetOpacity;
}
if (ele.__lyricsFilter !== targetFilter) {
ele.style.filter = targetFilter;
ele.__lyricsFilter = targetFilter;
}
if (ele.__lyricsTransform !== targetTransform) {
if (ele.__lyricsTransformTimer) {
clearTimeout(ele.__lyricsTransformTimer);
ele.__lyricsTransformTimer = 0;
}
let n = (i - mainIndex) + 1;
if (n > 10) n = 0;
const baseDelay = init && !performanceMode ? (isMobile() ? 20 : 60) : 0;
const delay = Math.max(0, n * baseDelay);
if (delay > 0) {
ele.__lyricsTransformTimer = setTimeout(() => {
if (data[i] && data[i].ele === ele) {
ele.style.transform = targetTransform;
ele.__lyricsTransform = targetTransform;
}
ele.__lyricsTransformTimer = 0;
}, delay);
} else {
ele.style.transform = targetTransform;
ele.__lyricsTransform = targetTransform;
}
}
}
});
}
function updateAMLyricsHighlight(currentTime) {
if (!amLyricsData.length) return;
const activeIndex = findActiveLyricIndex(currentTime);
if (activeIndex === -1 || lastLyric === activeIndex) return;
if (lastLyric >= 0 && lastLyric < amLyricsData.length && lastLyric !== activeIndex) {
const prevLine = amLyricsData[lastLyric];
if (prevLine?.ele) {
const prevSpans = prevLine.wordSpans || (prevLine.wordSpans = Array.from(prevLine.ele.querySelectorAll('span.word-lyric[data-wstart][data-wend]')));
prevSpans.forEach(span => {
span.classList.remove('active-word');
span.__wordWasActive = false;
span.style.setProperty('--p', '0%');
span.__lastProgress = 0;
span.style.transform = 'translateY(0)';
span.style.transition = '';
delete span.__currentLift;
});
}
}
const THRESHOLD = 0.4;
let minIdx = activeIndex;
let maxIdx = activeIndex;
while (maxIdx + 1 < amLyricsData.length) {
const diff = amLyricsData[maxIdx + 1].time - amLyricsData[maxIdx].time;
if (diff < THRESHOLD) {
maxIdx++;
} else {
break;
}
}
while (minIdx - 1 >= 0) {
const diff = amLyricsData[minIdx].time - amLyricsData[minIdx - 1].time;
if (diff < THRESHOLD) {
minIdx--;
} else {
break;
}
}
const highlightIndices = [];
for (let i = minIdx; i <= maxIdx; i++) {
highlightIndices.push(i);
}
const scrollBaseIndex = maxIdx;
let useDelay = true;
if (lastLyric >= 0 && lastLyric < amLyricsData.length) {
const prevLine = amLyricsData[lastLyric];
if (prevLine?.ele) {
const prevSpans = prevLine.wordSpans || (prevLine.wordSpans = Array.from(prevLine.ele.querySelectorAll('span.word-lyric[data-wstart][data-wend]')));
prevSpans.forEach(span => {
if (span.__lastWordProgress !== 0) {
span.style.setProperty('--p', '0%');
span.__lastWordProgress = 0;
}
span.__wordWasActive = false;
span.classList.remove('active-word', 'word-jump');
span.style.transition = '';
if (span.__lastLiftTransform !== 'translateY(0)') {
span.style.transform = '';
span.__lastLiftTransform = 'translateY(0)';
}
});
}
}
UpdateLyricsLayout(scrollBaseIndex, highlightIndices, amLyricsData, useDelay ? 1 : 0);
lastLyric = activeIndex;
const lyricText = composeTitleLyricText(audioPlayer.currentTime || 0, activeIndex);
if (lyricText && lyricText.trim() !== '') {
document.title = lyricText;
} else {
updatePageTitle();
}
}
amLyrics.addEventListener('click', e => {
if (isMobile()) {
e.preventDefault();
e.stopPropagation();
return;
}
/* 歌词行点击跳转：主行起点写在 dataset.time（秒）。 */
const target = e.target.closest('.item');
if (!target) return;
const t = parseFloat(target.dataset.time);
if (isNaN(t) || t < 0) return;
try {
audioPlayer.currentTime = t;
if (audioPlayer.paused) {
audioPlayer.play().then(() => {
playButton.innerHTML = '<i class="fas fa-pause"></i>';
isPlaying = true;
updatePageTitle();
}).catch(() => {});
}
} catch (err) {
console.error("Error setting currentTime:", err);
}
});
dynamicIsland.addEventListener('click', handleDynamicIslandClick);
dynamicIslandClose.addEventListener('click', (e) => {
e.stopPropagation();
toggleDynamicIsland();
});
desktopLyricsBtn.addEventListener('click', () => {
connectDesktopLyrics();
});
function closeSettingsModal(reason) {
return dialogApi().close('settings', reason || 'programmatic');
}
settingsToggle.addEventListener('click', () => {
openSettingsModal(settingsToggle);
});
settingsModalClose.addEventListener('click', () => closeSettingsModal('button'));
const legalToggleBtn = document.getElementById('legalToggleBtn');
const legalFullText = document.getElementById('legalFullText');
if (legalToggleBtn && legalFullText) {
	legalToggleBtn.addEventListener('click', () => {
		const isHidden = legalFullText.style.display === 'none';
		legalFullText.style.display = isHidden ? 'block' : 'none';
		legalToggleBtn.innerHTML = isHidden
			? '<i class="fas fa-scale-balanced"></i> 收起法律声明'
			: '<i class="fas fa-scale-balanced"></i> 查看完整法律声明';
	});
}
/* 遮罩点击关闭由公共窗口控制器统一处理（它只在 event.target === 遮罩时才关），
此处不再重复绑定，避免一次点击触发两次关闭回调。 */
saveSettingsBtn.addEventListener('click', saveAllSettings);
if (eqEnabledToggle) {
eqEnabledToggle.addEventListener('change', async (e) => {
await setEqEnabled(e.target.checked);
});
}
if (eqPresetSelect) {
eqPresetSelect.addEventListener('change', (e) => {
applyEqPreset(e.target.value);
});
}
if (eqPreampSlider) {
eqPreampSlider.addEventListener('input', (e) => {
eqSettings.preamp = clamp(parseFloat(e.target.value), -12, 12);
eqPreampValue.textContent = formatDbLabel(eqSettings.preamp);
eqSettings.preset = 'custom';
persistAndRefreshEqUi();
});
}
const eqSlidersContainer = document.getElementById('eqSliders');
if (eqSlidersContainer) {
eqSlidersContainer.addEventListener('input', (e) => {
const slider = e.target.closest('.eq-band-slider[data-band-index]');
if (!slider) return;
const index = Number(slider.dataset.bandIndex);
if (!Number.isInteger(index)) return;
eqSettings.bands[index] = clamp(parseFloat(slider.value), -12, 12);
const valueEl = document.querySelector(`.eq-band-value[data-band-value="${index}"]`);
if (valueEl) valueEl.textContent = formatDbLabel(eqSettings.bands[index]);
eqSettings.preset = 'custom';
persistAndRefreshEqUi();
});
}
if (eqResetBtn) {
eqResetBtn.addEventListener('click', () => {
applyEqPreset('flat');
});
}
onAudioPlayerMediaEvent('play', async () => {
if (!eqSettings.enabled) return;
try {
const support = await canEnableEqForCurrentSource();
if (!support.ok) {
eqSettings.enabled = false;
persistAndRefreshEqUi();
showError(`当前音源不支持浏览器均衡器，已自动关闭：${support.reason}`, 4800);
return;
}
await ensureEqAudioGraph();
applyEqToGraph();
} catch (error) {
console.warn('播放时恢复均衡器失败:', error);
}
});
testApiBtn.addEventListener('click', async () => {
const token = apiTokenInput.value.trim();
try {
const cfg=getTransApiConfig();
// 只有本地网关预设允许空令牌；其余端点（含「自定义」）保持原提示
if (!token && !cfg.isLocal) {
showError('请输入API令牌', 2000);
return;
}
showError('测试API连接中...', 2000);
const response = await wrappedFetch(cfg.url, {
method: 'POST',
headers: buildTransHeaders(cfg, token),
timeout: 120000,
/* 同 translateLyrics：本地网关禁止重定向（连通性探测也不应把请求带出回环） */
...(cfg.isLocal ? { redirect: 'error' } : {}),
body: JSON.stringify({
model: cfg.model,
messages: [{ role: 'user', content: '你好' }],
stream: false,
max_tokens: 10
})
});
if (response.ok) {
showError('API连接成功', 2000);
} else if (response.status === 401 && cfg.isLocal && !token) {
showError('网关要求鉴权，请填写 API 令牌', 3000);
} else {
throw new Error(`HTTP ${response.status}`);
}
} catch (error) {
showError(`API连接失败: ${error.message}`, 3000);
}
});
searchButton.addEventListener('click', () => ssRunSearch());
searchInput.addEventListener('keydown', e => {
if (e.key === 'Enter' && !e.isComposing) ssRunSearch();
});
lyricsToggleBtn.addEventListener('click', toggleLyrics);
/* 右下角「翻译 / 罗马音」按钮（不是歌词开关）：
   旧行为 = 点击在四态间循环切换；新行为 = 原地展开一个小窗（内含翻译开关、
   罗马音开关、以及有多种译文时的语言单选）。按钮本身在「既无译文也无罗马音」时隐藏，
   由 syncLyricTrButton() 控制。 */
if (trToggleBtn) {
trToggleBtn.addEventListener('click', (event) => {
event.stopPropagation();
toggleLyricTrPanel();
});
trToggleBtn.setAttribute('aria-haspopup', 'true');
trToggleBtn.setAttribute('aria-controls', 'lyricsTrPanel');
trToggleBtn.setAttribute('aria-expanded', 'false');
}
if (trPanel) {
/* 小窗内部交互：两个开关 + 语言单选。事件委托一次，避免重渲染后监听丢失。 */
trPanel.addEventListener('click', (event) => event.stopPropagation());
trPanel.addEventListener('change', (event) => {
const target = event.target;
if (!target) return;
if (target.matches('input[data-tr-toggle="translation"]')) {
lyricTrEnabled = !!target.checked;
applyTranslationRomanState();
return;
}
if (target.matches('input[data-tr-toggle="roman"]')) {
lyricRomanEnabled = !!target.checked;
saveLyricTrPrefs();
applyTranslationRomanState();
return;
}
if (target.matches('input[name="lyricTrLang"]')) {
lyricTrLang = HarmoniaLyricTranslations.normalizeLangTag(target.value);
saveLyricTrPrefs();
applyTranslationRomanState();
}
});
/* 抽屉式关闭：点小窗外部或按 Esc。捕获阶段监听，避免被歌词容器上的
   click-to-seek 处理器抢先消费（歌词区整片可点，冒泡阶段常已被 seek 拦下）。 */
document.addEventListener('click', (event) => {
if (!isLyricTrPanelOpen()) return;
if (trPanel.contains(event.target) || trToggleBtn?.contains(event.target)) return;
closeLyricTrPanel();
}, true);
document.addEventListener('keydown', (event) => {
if (event.key !== 'Escape' || !isLyricTrPanelOpen()) return;
closeLyricTrPanel();
if (trToggleBtn && typeof trToggleBtn.focus === 'function') {
try { trToggleBtn.focus({ preventScroll: true }); } catch (_) { trToggleBtn.focus(); }
}
});
}
if (pipDesktopLyricsBtn) {
pipDesktopLyricsBtn.addEventListener('click', () => {
if (desktopLyricsPipWindow && !desktopLyricsPipWindow.closed) {
desktopLyricsPipWindow.close();
desktopLyricsPipWindow = null;
} else {
openDesktopLyricsPip();
}
});
}
if (lyricsPanelBtn) lyricsPanelBtn.addEventListener('click', openLyricsPanel);
if (lyricsPanelCloseBtn) lyricsPanelCloseBtn.addEventListener('click', closeLyricsPanel);
if (lyricsPanelOverlay) lyricsPanelOverlay.addEventListener('click', (e) => {
if (e.target === lyricsPanelOverlay) closeLyricsPanel();
});
playButton.addEventListener('click', () => {
clearError();
if (audioPlayer.paused) {
audioPlayer.play().then(() => {
playButton.innerHTML = '<i class="fas fa-pause"></i>';
isPlaying = true;
updatePageTitle();
}).catch(e => {
showError('播放失败: ' + e.message);
});
} else {
audioPlayer.pause();
playButton.innerHTML = '<i class="fas fa-play"></i>';
isPlaying = false;
updatePageTitle();
}
});
prevButton.addEventListener('click', async () => {
if (guardSongSwitch()) return;
if (!currentPlayingId || playlist.length === 0) {
showError('播放列表为空，无法切换歌曲');
return;
}
const prevSongId = getPrevSongId(currentPlayingId);
if (!prevSongId) {
showError('无法获取上一首歌曲');
return;
}
const prevSong = getSongById(prevSongId);
if (prevSong) {
await playSong(prevSong, true);
} else {
showError('无法找到上一首歌曲');
}
});
nextButton.addEventListener('click', async () => {
if (guardSongSwitch()) return;
if (!currentPlayingId || getActivePlayQueue().length === 0) {
showError('播放列表为空，无法切换歌曲');
return;
}
const nextSongId = getNextSongId(currentPlayingId, true);
if (!nextSongId) {
showError('无法获取下一首歌曲');
return;
}
const nextSong = getSongById(nextSongId);
if (nextSong) {
await playSong(nextSong, true);
} else {
showError('无法找到下一首歌曲');
}
});
/* 进度条：拖动时只更新视觉位置，松手后才跳转音频。
   ★ 问题6「拖动不跟手」：旧实现用 mousedown/mousemove —— 触屏上 pointerdown 后浏览器
   不会派发等价的 mousemove 序列，拖动完全不动。改用 Pointer Events 统一鼠标/触摸/笔：
   setPointerCapture 后 move 事件始终送达本元素，任何输入方式都逐帧跟随。 */
let isProgressDragging = false;
let dragProgressPercent = 0;
let lastRenderedRemainingSecond = -1;
/* T8（性能）: 进度/音量条改走 transform:scaleX（合成器路径）。
   配套 CSS：#progress/#volumeFill/.sidebar-item-progress-fill 已改为 width:100% + transform-origin:left。
   旧写法（width%过渡）每帧布局+重绘整条轨道；实测 21 次更新重算 149→28、布局 128→8、主线程 329.5→59.1ms。
   ⚠ 必须与 CSS 同步：CSS 若已是 transform:scaleX(0)，JS 继续写 style.width 会把白条永久压成 0 宽。 */
function setBarScale(el, percent){
  if (!el) return;
  const t = 'scaleX(' + (Math.max(0, Math.min(100, percent)) / 100) + ')';
  if (el.__lastBarScale !== t) { el.style.transform = t; el.__lastBarScale = t; }
}
function updateProgressVisual(percent){
  dragProgressPercent = percent;
  setBarScale(progress, percent);
}
function progressPercentFromEvent(e){
  const rect = progressTrackContainer.getBoundingClientRect();
  const x = Math.max(0, Math.min(e.clientX - rect.left, rect.width));
  return rect.width > 0 ? (x / rect.width) * 100 : 0;
}
progressTrackContainer.addEventListener('pointerdown', e => {
  if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
  isProgressDragging = true;
  progressTrackContainer.classList.add('dragging');
  try { progressTrackContainer.setPointerCapture(e.pointerId); } catch (_) {}
  updateProgressVisual(progressPercentFromEvent(e));
  e.preventDefault();
});
progressTrackContainer.addEventListener('pointermove', e => {
  if (!isProgressDragging) return;
  e.preventDefault();
  updateProgressVisual(progressPercentFromEvent(e));
});
function endProgressDrag(e){
  if (!isProgressDragging) return;
  isProgressDragging = false;
  try { progressTrackContainer.releasePointerCapture(e.pointerId); } catch (_) {}
  progressTrackContainer.classList.remove('dragging');
  /* 松手时才真正跳转音频 */
  const dur = audioPlayer.duration;
  if (dur && !isNaN(dur)){
    audioPlayer.currentTime = (dragProgressPercent / 100) * dur;
  }
}
progressTrackContainer.addEventListener('pointerup', endProgressDrag);
progressTrackContainer.addEventListener('pointercancel', endProgressDrag);
let lastLyricUpdate = 0;
let _cachedSidebarFill = null;
function throttledUpdateAMLyricsHighlight(currentTime) {
updateAMLyricsHighlight(currentTime);
}
onAudioPlayerMediaEvent('timeupdate', () => {
const currentTime = audioPlayer.currentTime || 0;
const duration = audioPlayer.duration || 0;
if (duration && !isNaN(duration)) {
const progressPercent = Math.min(100, Math.max(0, Math.round((currentTime / duration) * 1000) / 10));
/* 拖动过程中不更新视觉位置，避免与拖拽冲突 */
if (!isProgressDragging && progressPercent !== lastRenderedProgressPercent) {
setBarScale(progress, progressPercent);
lastRenderedProgressPercent = progressPercent;
}
if (_cachedSidebarFill) {
setBarScale(_cachedSidebarFill, progressPercent);
}
updatePipProgress(progressPercent);
/* 根据时间显示模式更新 */
currentTimeDisplay.textContent = formatTime(currentTime);
if (timeDisplayMode === 'total'){
  durationDisplay.textContent = formatTime(duration);
} else {
  durationDisplay.textContent = '-' + formatTime(Math.max(0, duration - currentTime));
}
throttledUpdateAMLyricsHighlight(currentTime);
if (!wordLyricRAF) {
updateWordFillInActiveLine(currentTime, true);
}
sendCurrentTimeToDesktop(currentTime);
}
});
onAudioPlayerMediaEvent('seeked', () => {
const currentTime = audioPlayer.currentTime || 0;
lastWordLyricTime = -1;
lastWordLyricLineIndex = -1;
// ★ 跳转时清空持久化降级表，避免旧背景行在进度回溯后仍然残留
if (syncDesktopLyricsPip._demoted) syncDesktopLyricsPip._demoted.clear();
// ★ 修复单曲循环/回卷后第一句不显示：seek/loop 回退时清空间隙保持状态，
//   否则 computeDesktopLyricLines 在行间隙会沿用上一段的最后一行。
if (syncDesktopLyricsPip._lastFg) syncDesktopLyricsPip._lastFg = null;
if (syncDesktopLyricsPip._lyricsRef) { syncDesktopLyricsPip._lyricsRef = null; }
try { if (typeof syncDesktopLyricsPip === 'function') syncDesktopLyricsPip(); } catch (_) {}
let targetIdx = findActiveLyricIndex(currentTime);
if (targetIdx === -1 && amLyricsData.length > 0) targetIdx = 0;
resetAllWordsProgress(targetIdx);
if (amLyricsData.length) {
rebuildLyricsMetrics(amLyricsData);
}
let newActiveIndex = findActiveLyricIndex(currentTime);
if (newActiveIndex === -1 && amLyricsData.length > 0) {
newActiveIndex = 0;
}
if (newActiveIndex !== -1 && amLyricsData.length) {
UpdateLyricsLayout(newActiveIndex, [newActiveIndex], amLyricsData, 0);
lastLyric = newActiveIndex;
}
throttledUpdateAMLyricsHighlight(currentTime);
updateWordFillInActiveLine(currentTime, false);
const duration = audioPlayer.duration || 0;
if (duration && !isNaN(duration)) {
const percent = (currentTime / duration) * 100;
setBarScale(progress, percent);
lastRenderedProgressPercent = percent;
}
currentTimeDisplay.textContent = formatTime(currentTime);
const dur = audioPlayer.duration || 0;
if (timeDisplayMode === 'total'){
  durationDisplay.textContent = formatTime(dur);
} else {
  durationDisplay.textContent = '-' + formatTime(Math.max(0, dur - currentTime));
}
});
onAudioPlayerMediaEvent('ended', async () => {
playButton.innerHTML = '<i class="fas fa-play"></i>';
isPlaying = false;
updatePageTitle();
updateCollapsedText('Harmonia');
if (!currentPlayingId) {
currentPlayingId = null;
currentSongData = null;
return;
}
if (currentPlayMode === 'repeat') {
try {
audioPlayer.currentTime = 0;
await audioPlayer.play();
playButton.innerHTML = '<i class="fas fa-pause"></i>';
isPlaying = true;
updatePageTitle();
if (collapsedTextSpan) {
if (dynamicIslandToastTimer) {
clearTimeout(dynamicIslandToastTimer);
dynamicIslandToastTimer = null;
}
delete collapsedTextSpan.dataset.toastActive;
collapsedTextSpan.textContent = '正在播放';
resetDynamicIslandCollapsedWidth();
}
} catch (e) {
console.error('单曲循环自动播放失败:', e);
currentPlayingId = null;
playButton.innerHTML = '<i class="fas fa-play"></i>';
isPlaying = false;
updatePageTitle();
if (collapsedTextSpan && !collapsedTextSpan.dataset.toastActive) {
collapsedTextSpan.textContent = 'Harmonia';
resetDynamicIslandCollapsedWidth();
}
}
}
});
onAudioPlayerMediaEvent('loadedmetadata', () => {
const currentTime = audioPlayer.currentTime || 0;
const duration = audioPlayer.duration || 0;
currentTimeDisplay.textContent = formatTime(currentTime);
if (timeDisplayMode === 'total'){
  durationDisplay.textContent = formatTime(duration);
} else {
  durationDisplay.textContent = '-' + formatTime(Math.max(0, duration - currentTime));
}
lastRenderedProgressPercent = duration && !isNaN(duration)
? Math.min(100, Math.max(0, Math.round((currentTime / duration) * 1000) / 10))
: -1;
updateQualityText();
});
onAudioPlayerMediaEvent('play', () => {
isPlaying = true;
playButton.innerHTML = '<i class="fas fa-pause"></i>';
updatePageTitle();
if (collapsedTextSpan?.dataset.toastActive) {
delete collapsedTextSpan.dataset.toastActive;
if (dynamicIslandToastTimer) {
clearTimeout(dynamicIslandToastTimer);
dynamicIslandToastTimer = null;
}
}
if (!collapsedTextSpan?.dataset.toastActive) {
setCollapsedTextAnimated('正在播放');
} else {
collapsedTextSpan.textContent = '正在播放';
resetDynamicIslandCollapsedWidth();
}
/* 桌面歌词：通知恢复播放 */
sendPlaybackStatusToDesktop(true, audioPlayer.currentTime);
});
onAudioPlayerMediaEvent('pause', () => {
isPlaying = false;
playButton.innerHTML = '<i class="fas fa-play"></i>';
updatePageTitle();
if (!collapsedTextSpan?.dataset.toastActive) {
setCollapsedTextAnimated('Harmonia');
}
/* 桌面歌词：通知暂停，让对面冻结歌词滚动 */
sendPlaybackStatusToDesktop(false, audioPlayer.currentTime);
});
/* 音量条：点击/拖动轨道同步到透明 range 输入。
   ★ 问题6：与进度条同因 —— mousedown/mousemove 在触屏上不产生移动序列；
   改 Pointer Events + setPointerCapture。input 分支去掉 debounce(50ms)（拖动音量断续滞后的来源）。 */
function seekVolumeFromEvent(e, persist = true){
const rect = volumeTrackContainer.getBoundingClientRect();
const x = Math.max(0, Math.min(e.clientX - rect.left, rect.width));
const vol = rect.width > 0 ? x / rect.width : 0;
volumeSlider.value = vol;
applyMasterVolume(vol); /* 3D 丽音挂图后必须双写混音台增益，否则音量条拖动无效 */
if (persist) localStorage.setItem('musicPlayerVolume', vol);
const fill = document.getElementById('volumeFill');
if (fill) setBarScale(fill, vol * 100);
}
let isVolumeDragging = false;
let lastDragVolume = null;
volumeTrackContainer.addEventListener('pointerdown', e => {
  if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
  isVolumeDragging = true;
  volumeTrackContainer.classList.add('dragging');
  try { volumeTrackContainer.setPointerCapture(e.pointerId); } catch (_) {}
  seekVolumeFromEvent(e);
  lastDragVolume = volumeSlider.value;
  e.preventDefault();
});
volumeTrackContainer.addEventListener('pointermove', e => {
  if (!isVolumeDragging) return;
  e.preventDefault();
  /* 拖动过程不落盘，仅更新 UI 与音量 */
  seekVolumeFromEvent(e, false);
  lastDragVolume = volumeSlider.value;
});
function endVolumeDrag(e){
  if (!isVolumeDragging) return;
  isVolumeDragging = false;
  try { volumeTrackContainer.releasePointerCapture(e.pointerId); } catch (_) {}
  volumeTrackContainer.classList.remove('dragging');
  /* 松手时统一写入一次 */
  if (lastDragVolume !== null) {
    localStorage.setItem('musicPlayerVolume', parseFloat(lastDragVolume));
    lastDragVolume = null;
  }
}
volumeTrackContainer.addEventListener('pointerup', endVolumeDrag);
volumeTrackContainer.addEventListener('pointercancel', endVolumeDrag);
volumeSlider.addEventListener('input', (e) => {
  stAbortLoudnessRelease();
  const vol = parseFloat(e.target.value);
  applyMasterVolume(vol);
  /* F5（性能）: 拖动期间不再逐事件写 localStorage（同步序列化+写盘，~60Hz）。
     落盘统一挪到 change（松手）事件——与 pointer 拖拽路径（pointerup 才持久化）语义一致。 */
  const fill = document.getElementById('volumeFill');
  if (fill) setBarScale(fill, vol * 100);
});
volumeSlider.addEventListener('change', (e) => {
  const vol = parseFloat(e.target.value);
  if (isFinite(vol)) localStorage.setItem('musicPlayerVolume', vol);
});
menuToggle.addEventListener('click', openSidebar);
sidebarClose.addEventListener('click', () => closeSidebar('button'));
/* 遮罩点击关闭由公共窗口控制器统一处理（它只在 event.target === 遮罩时才关），
   此处不再重复绑定，避免一次点击触发两次关闭回调。 */
const sidebarContent = document.querySelector('.sidebar-content');
/* 页签切换的统一入口。
   抽出来是因为「播放歌单后自动切到播放列表」需要复用同一套切换语义
   （含排序/筛选按钮显隐、搜索与排序重置、首次进我的歌单时触发酷狗同步）。
   若在 playPlaylistAsSession 里另写一半，两处会各自漂移。
   本函数定义在 const sidebarContent 之后，不依赖变量提升顺序。 */
function activateSidebarTab(tabKey) {
const key = tabKey || 'playlist';
const tabs = document.querySelectorAll('.sidebar-tab');
tabs.forEach(t => t.classList.toggle('active', t.dataset.tab === key));
currentTab = key;
closeSidebarItemMenu();
sidebarContent.classList.remove('playlists-mode', 'playlist-detail-mode');
/* 排序/筛选按钮：仅在歌曲列表视图显示（我的歌单视图隐藏，保留搜索框） */
const sortCtrls = document.querySelector('.sidebar-sort-controls');
const filterCtrls = document.querySelector('.sidebar-source-filter-controls');
if (currentTab === 'myplaylists') {
sidebarContent.classList.add('playlists-mode');
activePlaylistId = null;
if (sortCtrls) sortCtrls.style.display = 'none';
if (filterCtrls) filterCtrls.style.display = 'none';
renderPlaylists();
if (kugouToken && !localStorage.getItem('kugouPlaylistsLastSync') && !isSyncingKugouPlaylists) {
syncKugouPlaylists(false);
}
} else {
if (sortCtrls) sortCtrls.style.display = '';
if (filterCtrls) filterCtrls.style.display = '';
currentActivePlaylist = getActivePlaylistArray();
isPlaylistDeleteMode = false;
playlistSelected.clear();
sidebarSearchQuery = '';
sidebarSortMode = 'none';
sidebarSourceFilter = null;
const searchInput = document.getElementById('sidebarSearchInput');
if (searchInput) {
searchInput.value = '';
}
updateSortButtons();
updateBatchRemoveButton();
if (currentTab === 'playlist') {
updatePlaylistOrder();
}
renderPlaylist();
}
/* 切页签不一定经过 renderPlaylist（例如切到我的歌单只调 renderPlaylists），
   但槽位必须同步刷新，否则「返回原列表」会残留到别的页签。 */
renderSessionBar();
}
sidebarTabs.forEach(tab => {
tab.addEventListener('click', () => activateSidebarTab(tab.dataset.tab));
});
clearPlaylist.addEventListener('click', clearCurrentTabItems);
/* ---- 播放模式：点击即切换（非循环） ---- */
/* 随机播放按钮：toggle shuffle 开/关 */
playModeBtn.addEventListener('click', () => {
  if (currentPlayMode === 'shuffle') {
    currentPlayMode = 'normal';           // 已开启则关闭，回到列表循环
    showDynamicIslandToast('已关闭随机播放', 1500);
  } else {
    currentPlayMode = 'shuffle';          // 开启随机（互斥：关闭单曲）
    showDynamicIslandToast('随机播放已开启', 1500);
  }
  updatePlayModeUI();
});
/* 单曲循环按钮：toggle repeat 开/关 */
repeatBtn.addEventListener('click', () => {
  if (currentPlayMode === 'repeat') {
    currentPlayMode = 'normal';
    showDynamicIslandToast('已关闭单曲循环', 1500);
  } else {
    currentPlayMode = 'repeat';
    showDynamicIslandToast('单曲循环已开启', 1500);
  }
  updatePlayModeUI();
});
/* ══════════════════════════════════════════════════════════════
   播放器更多菜单：两级液态玻璃菜单
   一级：标签选择器 / 二级：内容面板
   ══════════════════════════════════════════════════════════════ */
(function setupPlayerMoreMenu(){
let sleepTimerId=null,sleepTimerEndsAt=0,sleepTimerInterval=null;
const SLEEP_TMR_KEY='harmoniaSleepTimer';
function getSleepTimerRemaining(){return sleepTimerEndsAt>Date.now()?Math.ceil((sleepTimerEndsAt-Date.now())/1000):0;}
function startSleepTimer(minutes){stopSleepTimer();sleepTimerEndsAt=Date.now()+minutes*60000;localStorage.setItem(SLEEP_TMR_KEY,String(sleepTimerEndsAt));updateSleepTimerDisplay();showDynamicIslandToast('将在 '+minutes+' 分钟后停止播放',2000);sleepTimerId=setTimeout(()=>{if(!audioPlayer.paused)audioPlayer.pause();stopSleepTimer();showDynamicIslandToast('睡眠定时：已停止播放',2500);},minutes*60000);sleepTimerInterval=setInterval(updateSleepTimerDisplay,1000);}
function stopSleepTimer(){if(sleepTimerId){clearTimeout(sleepTimerId);sleepTimerId=null;}if(sleepTimerInterval){clearInterval(sleepTimerInterval);sleepTimerInterval=null;}sleepTimerEndsAt=0;localStorage.removeItem(SLEEP_TMR_KEY);updateSleepTimerDisplay();}
function updateSleepTimerDisplay(){const el=document.getElementById('sleepTimerDisplay');const cancelBtn=document.getElementById('sleepTimerCancel');const remaining=getSleepTimerRemaining();if(remaining>0){const m=Math.floor(remaining/60),s=remaining%60;el.textContent='剩余 '+m+'分'+String(s).padStart(2,'0')+'秒';if(cancelBtn)cancelBtn.style.display='';}else{el.textContent='未设置';if(cancelBtn)cancelBtn.style.display='none';}}
function setPlaybackRate(rate){
  currentPlaybackRate=rate;
  try{audioPlayer.playbackRate=rate;}catch(e){}
  localStorage.setItem('playbackRate',String(rate));
  /* 更新滑块 UI */
  const slider=document.getElementById('pmSpeedSlider');
  const fill=document.getElementById('pmSpeedFill');
  const valEl=document.getElementById('pmSpeedValue');
  if(slider)slider.value=rate;
  if(fill){
    const pct=((rate-0.5)/(2-0.5))*100;
    fill.style.width=pct+'%';
  }
  if(valEl)valEl.textContent=rate.toFixed(2)+'x';
}

/* 标签标题映射 */
const TAB_TITLES={timer:'睡眠定时',speed:'倍速播放',playlist:'歌单操作',comments:'歌曲评论'};

/* 一级菜单 */
let playerMoreOverlayEl=null;
/* 二级菜单 */
let playerContentOverlayEl=null;

/* 定位一级菜单到三点按钮旁边 */
function positionPlayerTabs(){
  const tabs=playerMoreOverlayEl.querySelector('.player-more-tabs');
  const btn=document.getElementById('playerMoreBtn');
  if(!tabs||!btn)return;
  const rect=btn.getBoundingClientRect();
  const tabsW=180;
  const gap=8;
  /* 计算位置：优先显示在按钮右侧，空间不足则显示在下方 */
  let left=rect.right+gap;
  let top=rect.top;
  /* 如果右侧超出视口，显示在左侧 */
  if(left+tabsW>window.innerWidth-16){
    left=rect.left-tabsW-gap;
  }
  /* 如果左侧也超出，贴左边界 */
  if(left<16)left=16;
  /* 确保底部不超出视口 */
  const maxH=180;
  if(top+maxH>window.innerHeight-16){
    top=window.innerHeight-16-maxH;
  }
  if(top<16)top=16;
  tabs.style.left=left+'px';
  tabs.style.top=top+'px';
}

/* 打开一级菜单 */
function openPlayerTabs(){
  if(!playerMoreOverlayEl)return;
  /* 如果二级菜单打开，先关闭 */
  if(playerContentOverlayEl && playerContentOverlayEl.classList.contains('active')){
    return;
  }
  positionPlayerTabs();
  playerMoreOverlayEl.classList.add('active');
  document.body.classList.add('settings-modal-open');
}
/* 关闭一级菜单 */
function closePlayerTabs(){
  if(playerMoreOverlayEl)playerMoreOverlayEl.classList.remove('active');
}

/* 打开二级菜单 */
function openPlayerContent(tabName){
  if(!playerContentOverlayEl)return;
  /* 隐藏一级 */
  closePlayerTabs();
  /* 隐藏所有 section，只显示对应的 */
  playerContentOverlayEl.querySelectorAll('.pm-section').forEach(s=>{
    s.style.display = s.dataset.section === tabName ? 'flex' : 'none';
  });
  /* 更新标题 */
  const titleEl=document.getElementById('pmContentTitle');
  if(titleEl)titleEl.textContent=TAB_TITLES[tabName]||tabName;
  playerContentOverlayEl.classList.add('active');
  document.body.classList.add('settings-modal-open');
  /* 歌单操作 tab：智能判断当前歌曲是否在歌单内，只显示对应按钮 */
  if(tabName==='playlist') updatePlaylistMenuBtns();
  /* 歌曲评论：打开面板即拉取当前歌曲的评论 */
  if(tabName==='comments') openKugouComments();
}
/* 关闭二级菜单 */
function closePlayerContent(){
  if(playerContentOverlayEl){
    playerContentOverlayEl.classList.remove('active');
  }
  document.body.classList.remove('settings-modal-open');
}
/* 返回一级菜单 */
function backToTabs(){
  closePlayerContent();
  openPlayerTabs();
}

/* 初始化元素引用 */
playerMoreOverlayEl=document.getElementById('playerMoreOverlay');
playerContentOverlayEl=document.getElementById('playerContentOverlay');

/* 三点按钮：打开一级菜单 */
const _pmBtn=document.getElementById('playerMoreBtn');
if(_pmBtn){
  _pmBtn.addEventListener('click',e=>{e.stopPropagation();openPlayerTabs();});
  _pmBtn.addEventListener('touchend',e=>{if(e.cancelable)e.preventDefault();e.stopPropagation();openPlayerTabs();});
}

/* 一级菜单标签点击：打开对应的二级菜单 */
if(playerMoreOverlayEl){
  playerMoreOverlayEl.addEventListener('click',e=>{
    const tabBtn=e.target.closest('.pm-tab');
    if(tabBtn){
      e.stopPropagation();
      /* 听相似：直接基于当前歌曲执行，不进二级面板 */
      if (tabBtn.dataset.tab === 'similar') {
        closePlayerTabs();
        playKugouRadio('similar');
        return;
      }
      /* 歌曲评论：仅酷狗音源可看，避免打开面板后才知道不可用 */
      if (tabBtn.dataset.tab === 'comments') {
        const cur = currentSongData;
        if (!cur || getSongSource(cur) !== 'kugou') {
          showError('当前歌曲不是酷狗音源，无法查看评论', 2200);
          return;
        }
        closePlayerTabs();
        openPlayerContent('comments');
        return;
      }
      openPlayerContent(tabBtn.dataset.tab);
    }else if(e.target===playerMoreOverlayEl){
      closePlayerTabs();
      document.body.classList.remove('settings-modal-open');
    }
  });
}

/* 二级菜单：返回按钮、关闭按钮、遮罩点击 */
const _pmContentBack=document.getElementById('pmContentBack');
if(_pmContentBack)_pmContentBack.addEventListener('click',backToTabs);

const _pmCloseBtn=document.getElementById('playerMoreClose');
if(_pmCloseBtn)_pmCloseBtn.addEventListener('click',closePlayerContent);

if(playerContentOverlayEl){
  playerContentOverlayEl.addEventListener('click',e=>{
    if(e.target===playerContentOverlayEl){
      closePlayerContent();
    }
  });
}

/* 睡眠定时按钮 */
document.querySelectorAll('.pm-timer-btn').forEach(btn=>{btn.addEventListener('click',()=>{document.querySelectorAll('.pm-timer-btn').forEach(b=>b.classList.remove('active'));btn.classList.add('active');startSleepTimer(parseInt(btn.dataset.minutes,10));});});
const _pmCancelSleep=document.getElementById('sleepTimerCancel');
if(_pmCancelSleep)_pmCancelSleep.addEventListener('click',()=>{stopSleepTimer();document.querySelectorAll('.pm-timer-btn').forEach(b=>b.classList.remove('active'));});

/* 自定义时间滚轮选择器 */
const PICKER_ITEM_H=40;
function initTimerPicker(){
  const hoursCol=document.getElementById('pmTimerPickerHours');
  const minsCol=document.getElementById('pmTimerPickerMinutes');
  if(!hoursCol||!minsCol)return;
  /* 填充小时 0-23 */
  for(let h=0;h<24;h++){
    const opt=document.createElement('div');
    opt.className='pm-timer-picker-option';
    opt.dataset.value=h;
    opt.textContent=String(h).padStart(2,'0');
    hoursCol.appendChild(opt);
  }
  /* 填充分钟 0-59 */
  for(let m=0;m<60;m++){
    const opt=document.createElement('div');
    opt.className='pm-timer-picker-option';
    opt.dataset.value=m;
    opt.textContent=String(m).padStart(2,'0');
    minsCol.appendChild(opt);
  }
  /* 选中默认值 1小时0分 */
  let selectedH=1,selectedM=0;
  function updateSelection(){
    const hIdx=Math.round(hoursCol.scrollTop/PICKER_ITEM_H);
    const mIdx=Math.round(minsCol.scrollTop/PICKER_ITEM_H);
    selectedH=Math.max(0,Math.min(23,hIdx));
    selectedM=Math.max(0,Math.min(59,mIdx));
    /* 更新视觉 */
    hoursCol.querySelectorAll('.pm-timer-picker-option').forEach((o,i)=>{o.classList.toggle('selected',i===selectedH)});
    minsCol.querySelectorAll('.pm-timer-picker-option').forEach((o,i)=>{o.classList.toggle('selected',i===selectedM)});
    /* 验证并更新确认按钮 */
    const totalMin=selectedH*60+selectedM;
    const valid=totalMin>0&&totalMin<24*60;
    const confirmBtn=document.getElementById('pmTimerConfirm');
    if(confirmBtn)confirmBtn.disabled=!valid;
  }
  /* snap 滚动后更新 */
  let hTimeout,mTimeout;
  hoursCol.addEventListener('scroll',()=>{
    clearTimeout(hTimeout);
    hTimeout=setTimeout(()=>{
      const idx=Math.round(hoursCol.scrollTop/PICKER_ITEM_H);
      const targetTop=idx*PICKER_ITEM_H;
      if(Math.abs(hoursCol.scrollTop-targetTop)>1)hoursCol.scrollTo({top:targetTop,behavior:'auto'});
      updateSelection();
    },100);
  });
  minsCol.addEventListener('scroll',()=>{
    clearTimeout(mTimeout);
    mTimeout=setTimeout(()=>{
      const idx=Math.round(minsCol.scrollTop/PICKER_ITEM_H);
      const targetTop=idx*PICKER_ITEM_H;
      if(Math.abs(minsCol.scrollTop-targetTop)>1)minsCol.scrollTo({top:targetTop,behavior:'auto'});
      updateSelection();
    },100);
  });
  /* 初始化位置 */
  hoursCol.scrollTop=PICKER_ITEM_H;
  minsCol.scrollTop=0;
  updateSelection();
  /* 确认按钮 */
  const _pmTimerConfirm=document.getElementById('pmTimerConfirm');
  if(_pmTimerConfirm){
    _pmTimerConfirm.addEventListener('click',()=>{
      const totalMin=selectedH*60+selectedM;
      if(totalMin<=0||totalMin>=24*60)return;
      /* 清除预设按钮 active */
      document.querySelectorAll('.pm-timer-btn').forEach(b=>b.classList.remove('active'));
      startSleepTimer(totalMin);
    });
  }
}
/* 延迟初始化（确保 DOM 已渲染） */
requestAnimationFrame(()=>initTimerPicker());

/* 倍速播放滑块 */
const _pmSpeedSlider=document.getElementById('pmSpeedSlider');
if(_pmSpeedSlider){
  _pmSpeedSlider.addEventListener('input',()=>{
    const rate=parseFloat(_pmSpeedSlider.value);
    setPlaybackRate(rate);
  });
}

/* 恢复保存的倍速 */
const _savedRate=localStorage.getItem('playbackRate');if(_savedRate){const r=parseFloat(_savedRate);if(!isNaN(r)&&r>=0.1&&r<=4)setPlaybackRate(r);}

/* 恢复保存的睡眠定时 */
const _savedSleep=localStorage.getItem(SLEEP_TMR_KEY);if(_savedSleep){const endsAt=parseInt(_savedSleep,10);if(!isNaN(endsAt)&&endsAt>Date.now()){sleepTimerEndsAt=endsAt;updateSleepTimerDisplay();const totalMs=endsAt-(Date.now()-(getSleepTimerRemaining()*1000));const totalMin=Math.round(totalMs/60000);document.querySelectorAll('.pm-timer-btn').forEach(b=>{if(parseInt(b.dataset.minutes,10)===totalMin)b.classList.add('active');});const remaining=Math.ceil((endsAt-Date.now())/1000);sleepTimerId=setTimeout(()=>{if(audioPlayer&&!audioPlayer.paused)audioPlayer.pause();stopSleepTimer();showDynamicIslandToast('睡眠定时：已停止播放',2500);},remaining*1000);sleepTimerInterval=setInterval(updateSleepTimerDisplay,1000);}}
/* 导出给快捷键/全局逻辑使用（IIFE 内部函数默认不可见） */
window.backToTabs = backToTabs;
window.closePlayerTabs = closePlayerTabs;
window.closePlayerContent = closePlayerContent;
window.openPlayerTabs = openPlayerTabs;
window.startSleepTimer = startSleepTimer;
window.stopSleepTimer = stopSleepTimer;
})();
/* 更新两个模式按钮的高亮状态和 title */
function updatePlayModeUI(){
  const isShuffle = currentPlayMode === 'shuffle';
  const isRepeat  = currentPlayMode === 'repeat';
  if (playModeBtn) playModeBtn.classList.toggle('mode-active', isShuffle);
  if (repeatBtn)  repeatBtn .classList.toggle('mode-active', isRepeat);
  if (playModeBtn) playModeBtn.title = isShuffle ? '关闭随机播放' : '随机播放';
  if (repeatBtn)  repeatBtn .title = isRepeat  ? '关闭单曲循环' : '单曲循环';
}
/* 无歌曲时禁用播放/暂停按钮（进入页面初始状态） */
function updatePlayButtonState() {
  const hasSong = !!(currentSongData && currentSongData.id);
  if (playButton) {
    playButton.disabled = !hasSong;
    playButton.classList.toggle('btn-disabled', !hasSong);
    playButton.setAttribute('aria-disabled', hasSong ? 'false' : 'true');
  }
}
/* ===== Apple Music 风格歌曲过渡动画 =====
 * 切歌时：新封面就绪后铺在不动的旧封面之上、原位缓慢浮现（纯淡入，无缩放位移）；
 * 标题/歌手新文本下滑淡入 */
let _trackTransitionTimer = null;
let _trackCleanupTimer = null;
/* 歌曲信息区两行（歌名 / 歌手·制作组）共用的跑马灯。
 * 设计见 docs/superpowers/specs/2026-09-19-artist-marquee-design.md
 *
 * 为什么收口为单一漏斗：两行元素的文本写入点分散（歌手行 5 处、歌名行 4 处，
 * 覆盖 playSong / 智能过渡 / 无缝预加载 / 另一条切歌路径），分散改写必然漏改。
 *
 * 为什么由 JS 注入关键帧：静态 @keyframes 的百分比是定值，无法同时满足
 * 「速度恒定 30px/s」与「每轮停顿恒为 3s」—— 停顿占比必须随文字长度变化。
 *
 * 2026-10-31 同步节奏需求：
 *   ① 每行滚完一轮后停 holdMs 再进入下一轮（原有行为）；
 *   ② 两行都在滚动时，先滚完的行停在终点等慢行滚完，然后**共同**停 holdMs，
 *      再**同时**开始下一轮。
 * 实现要点：
 *   - 时序由 pure.js 的 computeSyncedMarqueePair 联合计算：两行共用同一周期
 *     T = max(滚动时长) + holdMs；快行滚动段占比提前到点、余下时间静止等待。
 *   - 两行**必须同一帧启动、同一时长** → 合成器时钟保证永远同相位，零 JS 定时器。
 *     因此 `refreshSongInfoMarquees` 是唯一允许触发两行动画启动的入口；
 *     setNowPlayingArtist / setNowPlayingTitle 只登记文本并请求一次联合重建。
 *   - 每行关键帧名唯一（titleScroll/artistScroll）：CSS 关键帧作用域是整个文档，
 *     同名 @keyframes 会被后写入的定义整体覆盖，两行位移会互相污染。
 *   - 遮罩「停下不被遮、动了才被遮」：mask 由独立 mask 动画驱动（相位：
 *     起步无遮罩 → 滚动中两侧渐隐 → 到点前消失 → 停顿全程无遮罩），
 *     且挂在独立遮罩层 .artist-marquee-mask 上（见 player.css 结构注释：
 *     track 在合成层上 mask 动画会被 Chromium 丢弃；el 上有入场动画互斥）。
 *
 * 常量可调：改此处即改速/停顿/段间距（段间距须与 CSS .artist-marquee-seg 的
 * margin-right 保持一致，否则每轮衔接处会跳变）。 */
var ARTIST_MARQUEE_CFG = { speedPxPerSec: 30, holdMs: 3000, gapPx: 48 };
var ARTIST_MARQUEE_KF_ID = 'harmonia-artist-marquee-kf';
var TITLE_MARQUEE_KF_ID = 'harmonia-title-marquee-kf';
var _artistMarqueeLastText = '';
var _titleMarqueeLastText = '';
var _songInfoMarqueeFrame = 0;   // 联合重建的去重句柄（rAF id 或 timeout id）
function prefersReducedMotion() {
  try {
    return typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch (_) { return false; }
}
/* 建轨道并应用关键帧。r 由 computeSyncedMarqueePair 给出本行时序；
   kfName 必须每行唯一（见上方「同名覆盖」说明）。
   cycleMs 为共用周期：两行动画时长一致是「同相位」的前提。
   遮罩相位（独立 mask 动画，挂 wrap 层）：
     0%      起步：无遮罩（行首完整显示）
     4%      起步约 1s 内：两侧渐隐就位（滚动中柔化边缘）
     pct-4%  即将到点：两侧渐隐仍在
     pct%    到点：无遮罩（停顿期行首文字完整可读）
     100%    停顿结束：无遮罩（与下一轮 0% 同态，循环零跳变）
   transform 与 mask-image 必须拆成两条独立动画且 mask 挂独立层：
   同一条 keyframes / 同一元素上，Chromium 合成层会丢弃 mask 分支（实测）。 */
function buildRowMarqueeTrack(el, text, kfId, kfName, r, cycleMs) {
  /* 3) 关键帧：transform 与 mask 各一个 <style> 节点，按固定 id 复用并覆盖内容 */
  var stT = document.getElementById(kfId);
  if (!stT) {
    stT = document.createElement('style');
    stT.id = kfId;
    document.head.appendChild(stT);
  }
  var kfMaskId = kfId + '-mask';
  var stM = document.getElementById(kfMaskId);
  if (!stM) {
    stM = document.createElement('style');
    stM.id = kfMaskId;
    document.head.appendChild(stM);
  }
  var MASK_ON = '-webkit-mask-image:linear-gradient(90deg,transparent 0,#000 24px,#000 calc(100% - 24px),transparent 100%);mask-image:linear-gradient(90deg,transparent 0,#000 24px,#000 calc(100% - 24px),transparent 100%);-webkit-mask-repeat:no-repeat;mask-repeat:no-repeat';
  var MASK_OFF = '-webkit-mask-image:none;mask-image:none';
  /* transform 关键帧：滚动段 0% → pct%；pct% → 100% 保持终点位移 */
  stT.textContent = '@keyframes ' + kfName + '{0%{transform:translateX(0)}'
    + r.pct + '%{transform:translateX(-' + r.distance + 'px)}'
    + '100%{transform:translateX(-' + r.distance + 'px)}}';
  /* mask 关键帧：mask-image 在关键帧间 none↔gradient 属离散插值（50% 处切换），
     淡入/淡出窗口各占周期 4%，切换发生在文字离边缘较远处，不突兀。 */
  var fadeIn = Math.min(4, r.pct / 2);
  var fadeOut = Math.max(r.pct - 4, r.pct / 2);
  stM.textContent = '@keyframes ' + kfName + 'Mask{0%{' + MASK_OFF + '}'
    + fadeIn + '%{' + MASK_ON + '}'
    + fadeOut + '%{' + MASK_ON + '}'
    + r.pct + '%{' + MASK_OFF + '}'
    + '100%{' + MASK_OFF + '}}';
  /* 4) 三层结构：el（限宽裁剪）> wrap（mask 动画层）> track（transform 滚动层）。
     两段轨道，第二段对读屏隐藏（避免同一份名单被念两遍）。
     停顿相位（transform=-distance）时 seg2 恰好回到 x=0 —— 与滚动起点 seg1 的
     位置完全一致，视觉上就是「文字停在行首」。 */
  el.textContent = '';
  var wrap = document.createElement('span');
  wrap.className = 'artist-marquee-mask';
  var track = document.createElement('span');
  track.className = 'artist-marquee';
  for (var i = 0; i < 2; i++) {
    var seg = document.createElement('span');
    seg.className = 'artist-marquee-seg';
    seg.textContent = text;
    if (i) seg.setAttribute('aria-hidden', 'true');
    track.appendChild(seg);
  }
  wrap.appendChild(track);
  el.appendChild(wrap);
  el.classList.add('is-scrolling');
  /* 两条动画分挂两层（wrap / track），同 duration 同起点，相位由 cycleMs 对应 */
  track.style.animation = kfName + ' ' + cycleMs + 'ms linear infinite';
  wrap.style.animation = kfName + 'Mask ' + cycleMs + 'ms linear infinite';
}
/* 把两行元素还原为纯文本态（不滚动）。
 * 返回各行 { el, text } 供量宽；文本为空的行跳过（无内容可量）。 */
function collectMarqueeRows() {
  var rows = [];
  var tEl = document.getElementById('nowPlayingTitle');
  if (tEl && _titleMarqueeLastText) {
    tEl.classList.remove('is-scrolling');
    tEl.textContent = _titleMarqueeLastText;
    rows.push({ el: tEl, text: _titleMarqueeLastText });
  } else if (tEl) {
    tEl.classList.remove('is-scrolling');
  }
  var aEl = document.getElementById('nowPlayingArtist');
  if (aEl && _artistMarqueeLastText) {
    aEl.classList.remove('is-scrolling');
    aEl.textContent = _artistMarqueeLastText;
    rows.push({ el: aEl, text: _artistMarqueeLastText });
  } else if (aEl) {
    aEl.classList.remove('is-scrolling');
  }
  return rows;
}
/* 两行跑马灯联合重建的唯一入口：量宽 → 联合时序 → 同帧启动。
 * 单行需要滚动时行为与旧版完全一致（该行滚动段占满整周期 = 滚完停 holdMs）；
 * 两行都需要滚动时共用周期，快行提前到点等待（需求 ②）。
 * HarmoniaLib 缺失或用户偏好减少动效时整体降级为纯文本。 */
function refreshSongInfoMarquees() {
  var rows = collectMarqueeRows();
  var lib = (typeof HarmoniaLib !== 'undefined' && HarmoniaLib
    && typeof HarmoniaLib.computeSyncedMarqueePair === 'function') ? HarmoniaLib : null;
  if (!rows.length || !lib || prefersReducedMotion()) return;

  /* 量宽：white-space:nowrap 下 scrollWidth 即完整文本宽，clientWidth 即限长后的可用宽 */
  var r = lib.computeSyncedMarqueePair(rows.map(function (row) {
    return { textW: row.el.scrollWidth, viewportW: row.el.clientWidth };
  }), ARTIST_MARQUEE_CFG);
  if (!r.scrolling) return;

  /* 关键帧名每行唯一；kfId 与行序对应（rows[0]=歌名、rows[1]=歌手，见 collectMarqueeRows）。
     r.rows 只含需要滚动的行且可能已剔除部分行（如「短歌名 + 长歌手」时只余歌手），
     必须按 r.rows[i].index（原始传入下标）对齐元素——按数组序取会把歌手的时序
     挂到歌名元素上（移动端「短歌名也滚动、长歌手不滚」的根因）。 */
  var kfNames = ['titleScroll', 'artistScroll'];
  var kfIds = [TITLE_MARQUEE_KF_ID, ARTIST_MARQUEE_KF_ID];
  for (var i = 0; i < r.rows.length; i++) {
    var rr = r.rows[i];
    var row = rows[rr.index];
    if (!row) continue;
    buildRowMarqueeTrack(row.el, row.text, kfIds[rr.index], kfNames[rr.index], rr, r.cycleMs);
  }
}
/* setNowPlayingArtist / setNowPlayingTitle 只登记文本 + 请求一次联合重建。
 * rAF 合并同一帧内的多次请求（切歌路径常连续写两行）；
 * rAF 不可用时退化为 0ms timeout。量宽必须在布局生效后进行，故不同步执行。 */
function requestSongInfoMarqueeRefresh() {
  if (_songInfoMarqueeFrame) return;
  if (typeof requestAnimationFrame === 'function') {
    _songInfoMarqueeFrame = requestAnimationFrame(function () {
      _songInfoMarqueeFrame = 0;
      refreshSongInfoMarquees();
    });
  } else {
    _songInfoMarqueeFrame = setTimeout(function () {
      _songInfoMarqueeFrame = 0;
      refreshSongInfoMarquees();
    }, 0);
  }
}
function setNowPlayingArtist(text) {
  var el = document.getElementById('nowPlayingArtist');
  if (!el) return;
  _artistMarqueeLastText = text;
  requestSongInfoMarqueeRefresh();
}
/* 歌名行漏斗：与歌手行同款「限长 + 超长无缝滚动」。
 * 写入点全部走这里（playSong / 智能过渡 / 无缝预加载 / 另一条切歌路径），
 * 读取纯文本一律走 getNowPlayingTitleText()（轨道含两段文本，直读 textContent 会得到重复串）。 */
function setNowPlayingTitle(text) {
  var el = document.getElementById('nowPlayingTitle');
  if (!el) return;
  _titleMarqueeLastText = text;
  requestSongInfoMarqueeRefresh();
}
function getNowPlayingTitleText() {
  /* 跑马灯轨道含两段相同文本，直接读 el.textContent 会得到「歌名歌名」，
     故滚动中必须经轨道结构取第一段还原纯文本。 */
  var el = document.getElementById('nowPlayingTitle');
  if (!el) return '';
  var seg = el.querySelector('.artist-marquee-seg');
  if (seg) return seg.textContent;
  return el.textContent;
}
/* 歌曲过渡动画开关：默认开启 */
function isTrackTransitionEnabled() {
return localStorage.getItem(TRACK_TRANSITION_KEY) !== 'false';
}
function startTrackTransition() {
  if (!isTrackTransitionEnabled()) return;
  const title = document.getElementById('nowPlayingTitle');
  const artist = document.getElementById('nowPlayingArtist');
  clearTimeout(_trackTransitionTimer);
  clearTimeout(_trackCleanupTimer);
  /* 封面退场不再提前触发：旧图保持显示，直到新图就绪由 endTrackTransition 统一过渡 */
  /* 标题/歌手入场：新文本下滑淡入 */
  if (title) {
    title.classList.remove('track-transition-in');
    void title.offsetWidth;
    title.classList.add('track-transition-in');
  }
  if (artist) {
    artist.classList.remove('track-transition-in');
    void artist.offsetWidth;
    artist.classList.add('track-transition-in');
  }
  _trackCleanupTimer = setTimeout(() => {
    if (title) title.classList.remove('track-transition-in');
    if (artist) artist.classList.remove('track-transition-in');
  }, 520);
}
/* 新封面就绪后调用：旧图 ghost 静止铺底 + 主 img 换新 src 后原位缓慢淡入（叠化浮现）。
   旧封面全程不动、不缩放，视觉上新歌专辑图就是在原位置慢慢浮现出来 */
function endTrackTransition(applySrc) {
  const cover = document.querySelector('.album-cover');
  if (!isTrackTransitionEnabled() || !cover) {
    if (typeof applySrc === 'function') applySrc();
    return;
  }
  clearTimeout(_trackTransitionTimer);
  clearTimeout(_trackCleanupTimer);
  /* 动画被打断时先清掉上一轮残留的 ghost，再快照当前旧图 */
  cover.querySelectorAll('.am-cover-ghost').forEach(g => g.remove());
  const mainImg = cover.querySelector('img:not(.am-cover-ghost)');
  const oldSrc = mainImg && mainImg.getAttribute('src');
  /* 首播时主 img 还是 data: 占位图：没有旧图可淡出，跳过 ghost 层 */
  if (oldSrc && !oldSrc.startsWith('data:')) {
    const ghost = document.createElement('img');
    ghost.className = 'am-cover-ghost';
    ghost.alt = '';
    ghost.setAttribute('aria-hidden', 'true');
    ghost.src = oldSrc; /* 旧图已解码，不产生额外网络请求 */
    cover.appendChild(ghost);
  }
  /* 同一帧换新 src 并播入场动画：amTrackIn 用 both 回填首帧 opacity 0，
     且 add class 与改 src 之间不会发生绘制，新图不会以全亮状态闪一帧 */
  if (typeof applySrc === 'function') applySrc();
  cover.classList.remove('track-transition-in');
  void cover.offsetWidth;
  cover.classList.add('track-transition-in');
  /* 清理时长必须 ≥ CSS amTrackIn 的 1.2s，否则新图未淡满就被摘类会跳变 */
  _trackTransitionTimer = setTimeout(() => {
    cover.classList.remove('track-transition-in');
    cover.querySelectorAll('.am-cover-ghost').forEach(g => g.remove());
  }, 1280);
}
/* 预加载图片，加载完成后再执行封面过渡（避免切换瞬间空白/闪烁） */
function applyAlbumArtWithPreload(url, applySrc) {
  if (!isTrackTransitionEnabled() || !url || !albumArt) {
    if (typeof applySrc === 'function') applySrc();
    return;
  }
  const preImg = new Image();
  /* 【必须设 crossOrigin】本元素会被传给 AMLL 动态背景（notifyCover 的封面参数）。
     AMLL 收到 HTMLImageElement 时会直接 drawImage 进它**实例级共享**的 32×32 取样画布
     再 getImageData 取色。若本图是「跨域且未声明 crossOrigin」的，drawImage 会**永久**
     污染那张共享画布（clearRect 无法解除），此后每次 setAlbum 都在 getImageData 抛
     SecurityError → meshStates 永远为空 → 背景 canvas 全透明 → 露出 body 纯黑。
     桌面 Electron 因 webSecurity:false 不执行同源策略，故此前只在安卓端暴露；
     网页版在窄屏/移动浏览器上同样会中招。声明 crossOrigin 后：图源返回 ACAO 即可安全
     取色；未返回 ACAO 时本图加载失败走 onerror，不会污染画布。 */
  preImg.crossOrigin = 'anonymous';
  const done = () => endTrackTransition(applySrc);
  preImg.onload = done;
  preImg.onerror = done;
  preImg.src = url;
}
/* 封面就绪后主动推送给迷你播放器（不依赖 interval 轮询，避免延迟/漏推） */
let lastAppliedCoverUrl = null; // 当前歌曲已实际应用的封面 URL（区分旧图残留/占位图）
function sendCoverToPip(url) {
  if (!pipWindow || pipWindow.closed || !pipWindow.updatePipCover) return;
  if (!url || url.includes('data:image/gif')) return; // 跳过 1x1 占位，保持 PiP 音符占位
  pipWindow.updatePipCover(url);
}
/* 兼容旧代码：如果仍有逻辑直接修改 currentPlayMode，调用此函数同步 UI */
const _origSetPlayMode = (val) => { currentPlayMode = val; updatePlayModeUI(); };
/* ========== 收藏功能（切换：已收藏则移除，未收藏则添加） ========== */
const playerStarBtn = document.getElementById('playerStarBtn');
if (playerStarBtn){
  playerStarBtn.addEventListener('click', () => {
    if (!currentSongData || !currentSongData.id) return;
    const favIdx = favorites.findIndex(x => x.id === currentSongData.id && getSongSource(x) === getSongSource(currentSongData));
    if (favIdx !== -1){
      removeFromFavorites(favIdx);
      showDynamicIslandToast('已从收藏中移除', 1500);
    } else {
      addToFavorites(currentSongData);
    }
    updatePlayerStar();
  });
}
/* 三点菜单内"加入歌单"选项：使用内容面板作为锚点 */
document.getElementById('pmAddToPlaylist')?.addEventListener('click', () => {
  if (!currentSongData || !currentSongData.id) {
    showError('当前没有播放歌曲', 1500);
    return;
  }
  const modalEl = document.querySelector('.player-content-modal');
  showAddToPlaylistMenu(currentSongData, modalEl);
});
/* 三点菜单内"从歌单移除"选项：使用三点按钮作为锚点 */
document.getElementById('pmRemoveFromPlaylist')?.addEventListener('click', () => {
  if (!currentSongData || !currentSongData.id) {
    showError('当前没有播放歌曲', 1500);
    return;
  }
  const containing = Object.values(playlists).filter(pl =>
    pl.tracks.some(t => t.id === currentSongData.id && getSongSource(t) === getSongSource(currentSongData))
  );
  if (containing.length === 0) {
    showError('当前歌曲不在任何歌单中', 1500);
    return;
  }
  // 显示歌单选择菜单
  showRemoveFromPlaylistMenu(currentSongData, containing, document.getElementById('playerMoreBtn'));
});

/* 显示"从歌单移除"选择菜单 */
function showRemoveFromPlaylistMenu(track, playlistsList, anchorEl){
  sidebarItemMenuTarget = track;
  const menu = document.getElementById('sidebarItemMenu');
  const backdrop = document.getElementById('simBackdrop');
  if (!menu || !backdrop) return;
  let rows = '';
  playlistsList.forEach(pl => {
    const trackIdx = pl.tracks.findIndex(t => t.id === track.id && getSongSource(t) === getSongSource(track));
    const isKugou = pl.source === 'kugou';
    rows += `<div class="sim-row sim-remove-row" data-pl-id="${escapeHtml(pl.id)}" data-track-idx="${trackIdx}">
      <i class="fas fa-list"></i> ${escapeHtml(pl.name)}<span class="sim-row-hint">${isKugou ? '酷狗' : '本地'}</span>
    </div>`;
  });
  menu.innerHTML = `
  <div class="sim-row-header">从歌单移除</div>
  ${rows}
  `;
  const rect = anchorEl ? anchorEl.getBoundingClientRect() : null;
  menu.style.visibility = 'hidden';
  menu.style.display = 'block';
  const menuRect = menu.getBoundingClientRect();
  let top, left;
  if (rect) {
    top = Math.min(window.innerHeight - menuRect.height - 8, rect.bottom + 6);
    left = Math.min(window.innerWidth - menuRect.width - 8, Math.max(8, rect.left));
  } else {
    top = (window.innerHeight - menuRect.height) / 2;
    left = (window.innerWidth - menuRect.width) / 2;
  }
  menu.style.top = top + 'px';
  menu.style.left = left + 'px';
  menu.style.visibility = 'visible';
  menu.classList.add('show');
  backdrop.classList.add('show');
  menu.querySelectorAll('.sim-remove-row').forEach(row => {
    row.addEventListener('click', async () => {
      const plId = row.dataset.plId;
      const trackIdx = parseInt(row.dataset.trackIdx, 10);
      const pl = playlists[plId];
      if (!pl || trackIdx < 0) { closeSidebarItemMenu(); return; }
      const track = pl.tracks[trackIdx];
      if (pl.source === 'kugou') {
        // 酷狗歌单：调用远程 API
        const listid = pl.kugouInfo?.listid;
        const fileid = track.fileId || track.fileid || '';
        if (!listid || !fileid) {
          showError('缺少歌单 ID 或歌曲 fileid', 2000);
          closeSidebarItemMenu();
          return;
        }
        row.classList.add('loading');
        row.innerHTML = '<i class="fas fa-spinner fa-spin"></i> ' + escapeHtml(pl.name);
        try {
          await removeTracksFromKugouPlaylist(listid, fileid);
          pl.tracks.splice(trackIdx, 1);
          updatePlaylistCover(pl);
          pl.updatedAt = Date.now ? Date.now() : 0;
          savePlaylists();
          // 重置 loading 状态
          row.classList.remove('loading');
          row.innerHTML = '<i class="fas fa-list"></i> ' + escapeHtml(pl.name);
          closeSidebarItemMenu();
          showDynamicIslandToast(`已从「${pl.name}」移除`, 1500);
          // 同步更新我的歌单界面
          renderPlaylists();
          if (activePlaylistId === plId) renderPlaylistDetail();
          updatePlaylistMenuBtns();
        } catch (err) {
          console.error('[removeFromKugouPlaylist]', err);
          row.classList.remove('loading');
          row.innerHTML = '<i class="fas fa-list"></i> ' + escapeHtml(pl.name);
          showError('移除失败：' + (err.message || '未知错误'), 2500);
        }
      } else {
        // 本地歌单：直接操作
        removeTrackFromPlaylist(plId, trackIdx);
        // 重置 loading 状态（如有）
        row.classList.remove('loading');
        row.innerHTML = '<i class="fas fa-list"></i> ' + escapeHtml(pl.name);
        closeSidebarItemMenu();
        showDynamicIslandToast(`已从「${pl.name}」移除`, 1500);
        // 同步更新我的歌单界面
        renderPlaylists();
        if (activePlaylistId === plId) renderPlaylistDetail();
        updatePlaylistMenuBtns();
      }
    });
  });
}
/* 更新星星外观：已收藏则填充金色，未收藏则空心 */
function updatePlayerStar(){
  if (!playerStarBtn || !currentSongData || !currentSongData.id) return;
  const isFav = favorites.some(x => x.id === currentSongData.id && getSongSource(x) === getSongSource(currentSongData));
  if (isFav){
    playerStarBtn.setAttribute('fill','#FFD700');
    playerStarBtn.setAttribute('stroke','#FFD700');
    playerStarBtn.title = '取消收藏';
  } else {
    playerStarBtn.setAttribute('fill','none');
    playerStarBtn.setAttribute('stroke','currentColor');
    playerStarBtn.title = '添加到收藏';
  }
}
/* 根据当前音源和音质设置更新音质标签文本 */
function updateQualityText(){
  const qualityText = document.getElementById('qualityText');
  if (!qualityText) return;
  if (currentSettings.source === 'kugou'){
    qualityText.textContent = getKugouQualityName();
  } else {
    /* 网易云音源固定为 高解析无损 */
    qualityText.textContent = '高解析无损';
  }
}
saveWallpaperBtn.addEventListener('click', async () => {
if (albumArt.src && albumArt.src !== 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7') {
try {
/* <a download> 对跨域资源无效（会退化为导航），改为 fetch + blob + ObjectURL 下载 */
const resp = await fetch(albumArt.src, { mode: 'cors' });
if (!resp.ok) throw new Error('HTTP ' + resp.status);
const blob = await resp.blob();
const url = URL.createObjectURL(blob);
const a = document.createElement('a');
a.href = url;
a.download = `Harmonia_AlbumArt_${new Date().getTime()}.jpg`;
document.body.appendChild(a);
a.click();
document.body.removeChild(a);
URL.revokeObjectURL(url);
showError('专辑封面已保存！', 1500);
} catch (e) {
console.warn('[Wallpaper] 跨域图无法直接下载:', e?.message || e);
showError('跨域图无法直接下载', 2000);
}
} else {
showError('暂无专辑封面可保存', 1500);
}
});
shareMusicBtn.addEventListener('click', () => {
if (playlist.length === 0) {
showError('播放列表为空，无法分享');
return;
}
createShareModal();
});
let shareModalOverlay = null;
function createShareModal() {
/* L14 注意：下方大量内联 style.cssText 为历史遗留（分享弹窗的样式未抽到 share.css），
   后续重构时建议统一迁移到 css/share.css 以利维护。 */
if (!shareModalOverlay) {
shareModalOverlay = document.createElement('div');
shareModalOverlay.className = 'modal-overlay';
shareModalOverlay.id = 'shareModalOverlay';
shareModalOverlay.style.cssText = `
position: fixed;
top: 0;
left: 0;
width: 100%;
height: 100%;
background: rgba(0, 0, 0, 0.45);
backdrop-filter: blur(8px) saturate(120%);
-webkit-backdrop-filter: blur(8px) saturate(120%);
display: flex;
align-items: center;
justify-content: center;
z-index: 2000;
opacity: 0;
visibility: hidden;
transition: all 0.3s ease;
overflow: hidden;
`;
/* 专辑图模糊背景层 */
const shareBg = document.createElement('div');
shareBg.className = 'share-modal-bg';
shareBg.style.cssText = `
position: absolute;
inset: 0;
background-size: cover;
background-position: center;
background-repeat: no-repeat;
filter: blur(40px) brightness(0.5) saturate(130%);
transition: background-image 0.5s ease;
pointer-events: none;
`;
/* 同步当前专辑封面到背景 */
const albumImg = document.getElementById('albumArt');
if (albumImg && albumImg.src && !albumImg.src.includes('data:image/gif')) {
  shareBg.style.backgroundImage = `url(${albumImg.src})`;
}
shareModalOverlay.appendChild(shareBg);
const box = document.createElement('div');
box.className = 'modal-content share-modal-glass';
box.style.cssText = `
position: relative;
background: rgba(255,255,255,0.085);
backdrop-filter: blur(42px) saturate(140%);
-webkit-backdrop-filter: blur(42px) saturate(140%);
border: 1px solid rgba(255,255,255,0.22);
box-shadow: 0 28px 70px rgba(0,0,0,0.65), inset 0 1.5px 0 rgba(255,255,255,0.38), inset 0 -1px 0 rgba(0,0,0,0.25);
border-radius: 28px;
padding: 30px;
max-width: 500px;
width: 90%;
max-height: 80vh;
overflow: hidden;
display: flex;
flex-direction: column;
transform: translateY(20px);
transition: transform 0.3s ease;
`;
const title = document.createElement('h2');
title.textContent = '分享歌曲';
title.style.cssText = `
color: #fff;
margin: 0 0 20px 0;
font-size: 24px;
font-weight: 700;
text-shadow: 0 2px 8px rgba(0,0,0,0.4);
`;
const tip = document.createElement('p');
tip.textContent = '选择要分享的歌曲（可多选），然后点击"导出分享文件"按钮';
tip.style.cssText = `
margin: 0 0 20px 0;
color: rgba(255,255,255,0.7);
font-size: 14px;
line-height: 1.5;
`;
const selectAllWrapper = document.createElement('div');
selectAllWrapper.style.cssText = `
display: flex;
align-items: center;
justify-content: space-between;
padding: 10px 12px;
margin-bottom: 10px;
background: rgba(255,255,255,0.06);
border: 1px solid rgba(255,255,255,0.1);
border-radius: 12px;
backdrop-filter: blur(12px);
`;
const selectAllLabel = document.createElement('label');
selectAllLabel.style.cssText = `
display: flex;
align-items: center;
gap: 10px;
cursor: pointer;
font-size: 14px;
color: rgba(255,255,255,0.85);
`;
const selectAllCheckbox = document.createElement('input');
selectAllCheckbox.type = 'checkbox';
selectAllCheckbox.id = 'shareSelectAll';
selectAllCheckbox.style.cssText = `
width: 18px;
height: 18px;
accent-color: var(--primary-color);
cursor: pointer;
`;
const selectAllText = document.createElement('span');
selectAllText.textContent = '全选';
selectAllLabel.appendChild(selectAllCheckbox);
selectAllLabel.appendChild(selectAllText);
selectAllWrapper.appendChild(selectAllLabel);
const selectedCountSpan = document.createElement('span');
selectedCountSpan.style.cssText = `
font-size: 12px;
color: #ff6b8a;
font-weight: 600;
`;
selectedCountSpan.textContent = '0 首已选';
selectAllWrapper.appendChild(selectedCountSpan);
const list = document.createElement('div');
list.className = 'modal-song-list';
list.id = 'shareSongList';
list.style.cssText = `
flex: 1;
overflow-y: auto;
margin-bottom: 20px;
max-height: 300px;
padding: 2px;
`;
const btnsContainer = document.createElement('div');
btnsContainer.className = 'modal-buttons';
btnsContainer.style.cssText = `
display: flex;
gap: 12px;
margin-top: 20px;
`;
const btnExport = document.createElement('button');
btnExport.textContent = '导出分享文件';
btnExport.style.cssText = `
flex: 1;
padding: 14px;
background: linear-gradient(135deg, rgba(255,45,85,0.85), rgba(255,55,95,0.75));
color: white;
border: 1px solid rgba(255,255,255,0.15);
border-radius: 12px;
cursor: pointer;
font-weight: 600;
font-size: 15px;
transition: all 0.2s ease;
box-shadow: 0 8px 25px rgba(255,45,85,0.25);
`;
btnExport.addEventListener('mouseenter', () => { btnExport.style.boxShadow = '0 12px 35px rgba(255,45,85,0.4)'; btnExport.style.transform = 'translateY(-1px)'; });
btnExport.addEventListener('mouseleave', () => { btnExport.style.boxShadow = '0 8px 25px rgba(255,45,85,0.25)'; btnExport.style.transform = 'none'; });
btnExport.addEventListener('click', () => {
const selected = [...shareModalOverlay.querySelectorAll('.modal-song-row input[type="checkbox"]:checked')].map(cb => playlist[parseInt(cb.dataset.index)]);
if (selected.length === 0) {
showError('请至少选择一首歌曲');
return;
}
exportSongs(selected);
hideShareModal();
});
const btnImport = document.createElement('button');
btnImport.textContent = '导入分享文件';
btnImport.style.cssText = `
flex: 1;
padding: 14px;
background: linear-gradient(135deg, rgba(88,86,214,0.7), rgba(90,200,250,0.6));
color: white;
border: 1px solid rgba(255,255,255,0.15);
border-radius: 12px;
cursor: pointer;
font-weight: 600;
font-size: 15px;
transition: all 0.2s ease;
box-shadow: 0 8px 25px rgba(88,86,214,0.2);
`;
btnImport.addEventListener('mouseenter', () => { btnImport.style.boxShadow = '0 12px 35px rgba(88,86,214,0.35)'; btnImport.style.transform = 'translateY(-1px)'; });
btnImport.addEventListener('mouseleave', () => { btnImport.style.boxShadow = '0 8px 25px rgba(88,86,214,0.2)'; btnImport.style.transform = 'none'; });
btnImport.addEventListener('click', () => {
const input = document.createElement('input');
input.type = 'file';
input.accept = '.json,.txt';
input.addEventListener('change', e => {
const file = e.target.files[0];
if (!file) return;
const reader = new FileReader();
reader.onload = ev => {
try {
const imported = normalizeStoredTrackList(JSON.parse(ev.target.result));
if (Array.isArray(imported)) {
const add = imported.filter(x => !playlist.some(y => y.id === x.id));
if (add.length > 0) {
playlist = [...playlist, ...add];
savePlaylist();
if (currentTab === 'playlist') renderPlaylist();
showError(`成功导入 ${add.length} 首歌曲`);
} else {
showError('没有新歌曲可以导入');
}
} else {
showError('无效的分享文件');
}
} catch {
showError('无法解析分享文件');
}
};
reader.readAsText(file);
});
input.click();
hideShareModal();
});
const btnClose = document.createElement('button');
btnClose.textContent = '取消';
btnClose.style.cssText = `
flex: 1;
padding: 14px;
background: rgba(255, 255, 255, 0.08);
border: 1px solid rgba(255, 255, 255, 0.12);
color: rgba(255,255,255,0.85);
border-radius: 12px;
cursor: pointer;
font-weight: 600;
font-size: 15px;
transition: all 0.2s ease;
backdrop-filter: blur(8px);
`;
btnClose.addEventListener('mouseenter', () => { btnClose.style.background = 'rgba(255,255,255,0.15)'; });
btnClose.addEventListener('mouseleave', () => { btnClose.style.background = 'rgba(255,255,255,0.08)'; });
btnClose.addEventListener('click', hideShareModal);
btnsContainer.appendChild(btnExport);
btnsContainer.appendChild(btnImport);
btnsContainer.appendChild(btnClose);
box.appendChild(title);
box.appendChild(tip);
box.appendChild(selectAllWrapper);
box.appendChild(list);
box.appendChild(btnsContainer);
shareModalOverlay.appendChild(box);
shareModalOverlay.style.display = 'none';
document.body.appendChild(shareModalOverlay);
shareModalOverlay.addEventListener('click', e => {
if (e.target === shareModalOverlay) {
hideShareModal();
}
});
shareModalOverlay._selectAllCheckbox = selectAllCheckbox;
shareModalOverlay._selectedCountSpan = selectedCountSpan;
shareModalOverlay._list = list;
}
const list = shareModalOverlay._list;
const selectAllCheckbox = shareModalOverlay._selectAllCheckbox;
const selectedCountSpan = shareModalOverlay._selectedCountSpan;
list.innerHTML = '';
const fragment = document.createDocumentFragment();
playlist.forEach((song, idx) => {
const row = document.createElement('div');
row.className = 'modal-song-row';
row.style.cssText = `
display: flex;
align-items: center;
gap: 12px;
padding: 12px;
border-radius: 12px;
margin-bottom: 8px;
background: rgba(255, 255, 255, 0.06);
border: 1px solid rgba(255, 255, 255, 0.08);
cursor: pointer;
transition: all 0.2s ease;
backdrop-filter: blur(8px);
`;
row.addEventListener('mouseenter', () => {
  row.style.background = 'rgba(255, 255, 255, 0.12)';
  row.style.borderColor = 'rgba(255, 255, 255, 0.15)';
});
row.addEventListener('mouseleave', () => {
  row.style.background = 'rgba(255, 255, 255, 0.06)';
  row.style.borderColor = 'rgba(255, 255, 255, 0.08)';
});
const cb = document.createElement('input');
cb.type = 'checkbox';
cb.dataset.index = idx;
cb.style.cssText = `
width: 18px;
height: 18px;
accent-color: var(--primary-color);
cursor: pointer;
`;
const info = document.createElement('div');
info.style.cssText = 'flex: 1;';
const st = document.createElement('div');
st.textContent = song.name || '未知歌曲';
st.style.cssText = `
font-weight: 600;
font-size: 15px;
margin-bottom: 4px;
color: rgba(255,255,255,0.95);
`;
const sa = document.createElement('div');
sa.textContent = Array.isArray(song.artist) ? song.artist.join('、') : (song.artist || '未知歌手');
sa.style.cssText = `
font-size: 13px;
color: rgba(255,255,255,0.55);
`;
info.appendChild(st);
info.appendChild(sa);
row.appendChild(cb);
row.appendChild(info);
row.addEventListener('click', e => {
if (e.target !== cb) cb.checked = !cb.checked;
cb.dispatchEvent(new Event('change'));
});
fragment.appendChild(row);
});
list.appendChild(fragment);
const songCheckboxes = Array.from(list.querySelectorAll('input[type="checkbox"]'));
function updateSelectAllAndCount() {
const allChecked = songCheckboxes.length > 0 && songCheckboxes.every(cb => cb.checked);
selectAllCheckbox.checked = allChecked;
const checkedCount = songCheckboxes.filter(cb => cb.checked).length;
selectedCountSpan.textContent = `${checkedCount} 首已选`;
}
const oldHandler = selectAllCheckbox._handler;
if (oldHandler) selectAllCheckbox.removeEventListener('change', oldHandler);
const newHandler = () => {
const isChecked = selectAllCheckbox.checked;
songCheckboxes.forEach(cb => cb.checked = isChecked);
updateSelectAllAndCount();
};
selectAllCheckbox._handler = newHandler;
selectAllCheckbox.addEventListener('change', newHandler);
songCheckboxes.forEach(cb => {
const oldCbHandler = cb._handler;
if (oldCbHandler) cb.removeEventListener('change', oldCbHandler);
const cbHandler = updateSelectAllAndCount;
cb._handler = cbHandler;
cb.addEventListener('change', cbHandler);
});
updateSelectAllAndCount();
shareModalOverlay.style.display = 'flex';
setTimeout(() => {
shareModalOverlay.style.opacity = '1';
shareModalOverlay.style.visibility = 'visible';
shareModalOverlay.querySelector('.modal-content').style.transform = 'translateY(0)';
}, 10);
}
function hideShareModal() {
if (shareModalOverlay) {
shareModalOverlay.style.opacity = '0';
shareModalOverlay.style.visibility = 'hidden';
shareModalOverlay.querySelector('.modal-content').style.transform = 'translateY(20px)';
setTimeout(() => {
if (shareModalOverlay.style.opacity === '0') {
shareModalOverlay.style.display = 'none';
}
}, 300);
}
}
function exportSongs(songs) {
const data = JSON.stringify(songs, null, 2);
const blob = new Blob([data], { type: 'application/json' });
const url = URL.createObjectURL(blob);
const a = document.createElement('a');
a.href = url;
a.download = `Harmonia音乐分享_${new Date().toLocaleDateString()}.json`;
document.body.appendChild(a);
a.click();
setTimeout(() => {
document.body.removeChild(a);
URL.revokeObjectURL(url);
}, 100);
showError(`已导出 ${songs.length} 首歌曲！`, 2000);
}
function calculateLyricsOffset() {
const lyricsContainer = document.querySelector('.lyricscontainer');
let containerHeight = lyricsContainer ? lyricsContainer.offsetHeight : 0;
if (containerHeight === 0) {
containerHeight = window.innerHeight;
}
return containerHeight / 3.5;
}
let wordLyricRAF = 0;
function startWordLyricLoop() {
if (wordLyricRAF) return;
const tick = () => {
if (!audioPlayer.paused && !audioPlayer.ended) {
const t = audioPlayer.currentTime || 0;
updateWordFillInActiveLine(t);
wordLyricRAF = requestAnimationFrame(tick);
} else {
stopWordLyricLoop();
}
};
wordLyricRAF = requestAnimationFrame(tick);
}
function stopWordLyricLoop() {
if (wordLyricRAF) {
cancelAnimationFrame(wordLyricRAF);
wordLyricRAF = 0;
}
}
onAudioPlayerMediaEvent('play', startWordLyricLoop);
onAudioPlayerMediaEvent('pause', stopWordLyricLoop);
onAudioPlayerMediaEvent('ended', stopWordLyricLoop);
onAudioPlayerMediaEvent('play', resumeAMLLPlayer);
onAudioPlayerMediaEvent('pause', pauseAMLLPlayer);
onAudioPlayerMediaEvent('ended', pauseAMLLPlayer);
/* 动态背景动画与歌词动画独立（文档「同步播放状态」允许只控制背景），
   但用户预期是「暂停即静止」，故与歌词共用同一组事件 */
onAudioPlayerMediaEvent('play', () => { window.HarmoniaDynamicBg?.syncPlaying(true); });
onAudioPlayerMediaEvent('pause', () => { window.HarmoniaDynamicBg?.syncPlaying(false); });
onAudioPlayerMediaEvent('ended', () => { window.HarmoniaDynamicBg?.syncPlaying(false); });
/* 正在播放状态 → body.playing。
   为什么需要：CSS 侧以 body:not(.playing) .collapsed-indicator{animation:none} 关掉
   「正在播放」红点的无限 pulse 动画（实测该动画约占空闲主线程工作 97%），
   空闲时红点必须彻底静止、播放时才呼吸。因此 body.playing 是那条 CSS 门的唯一依据，
   必须真实反映媒体状态，且绝不能只盯 audioPlayer。
   为什么同时看两个元素：无缝交叉淡变期间 audioPlayer 已暂停而 audioPlayerB 正在发声，
   只看 audioPlayer 会在淡变中途熄灭红点（可见回归）。
   为什么用媒体事件而非 isPlaying 变量：isPlaying 在多处被赋值、不是单一可信源；
   play/pause/ended 是媒体元素的客观事实（缓冲/卡顿只触发 waiting，不会误闪）。
   注意：本文件与 HarmoniaApp/网页源码/js/main.js 必须同时保留该接线——
   Harmonia/css/layout.css 与 网页源码/css/layout.css 都带这条 CSS 门，
   缺了 JS 侧会让红点永久冻结（不再呼吸）。 */
function syncBodyPlayingClass() {
  const anyPlaying = !!(audioPlayer && !audioPlayer.paused && !audioPlayer.ended)
    || !!(audioPlayerB && !audioPlayerB.paused && !audioPlayerB.ended);
  document.body.classList.toggle('playing', anyPlaying);
}
onAudioPlayerMediaEvent('play', syncBodyPlayingClass);
onAudioPlayerMediaEvent('pause', syncBodyPlayingClass);
onAudioPlayerMediaEvent('ended', syncBodyPlayingClass);
audioPlayerB.addEventListener('play', syncBodyPlayingClass);
audioPlayerB.addEventListener('pause', syncBodyPlayingClass);
audioPlayerB.addEventListener('ended', syncBodyPlayingClass);
syncBodyPlayingClass();   /* 首屏/会话恢复：按真实媒体状态初始化一次（无布局读取，幂等） */
/* 专辑图随播放状态缩放（js/cover-scale.js）：算法的单一实现在那个文件里，
   此处只把真实的封面元素与两个 media 元素交给它。
   位置：audioPlayer(79 行) 与 audioPlayerB(534 行) 都已声明，不撞 TDZ。
   注意：上面的 syncBodyPlayingClass 及其 6 行接线保持原样 ——
   _perf-verify/mirror-parity.cjs 依赖其原文，改动会把两端差异从 1 处放大。 */
window.HarmoniaCoverScale?.init({
  cover: document.querySelector('.album-cover'),
  players: [audioPlayer, audioPlayerB],
});
(function setupRememberProgress(){
const enabled = () => localStorage.getItem('rememberProgressEnabled') === 'true';
let _lastProgressSave = 0;
const saveNow = () => {
if (!enabled() || !currentPlayingId || audioPlayer.currentTime <= 0) return;
localStorage.setItem('lastPlayPosition', JSON.stringify({
id: currentPlayingId,
time: audioPlayer.currentTime,
ts: Date.now()
}));
_lastProgressSave = Date.now();
};
onAudioPlayerMediaEvent('timeupdate', () => {
if (!currentPlayingId || audioPlayer.currentTime <= 0 || audioPlayer.paused) return;
if (Date.now() - _lastProgressSave < 5000) return;
saveNow();
});
onAudioPlayerMediaEvent('pause', saveNow);
onAudioPlayerMediaEvent('seeked', saveNow);
onAudioPlayerMediaEvent('ended', saveNow);
if (enabled()) {
try {
const saved = JSON.parse(localStorage.getItem('lastPlayPosition'));
if (saved && saved.id && saved.time > 0 && Date.now() - saved.ts < 86400000) {
audioPlayer._restoreTime = saved.time;
audioPlayer._restoreId = saved.id;
}
} catch(e) {}
}
})();
onAudioPlayerMediaEvent('seeked', () => syncAMLLCurrentTime(true));
window.addEventListener('resize', debounce(resizeAMLLPlayer, 120));
/* 居中位移依赖实测宽度；窗口尺寸变化（含跨 768px 断点）后重算/复位 */
window.addEventListener('resize', debounce(() => {
if (!isPlayerCardCenterSupported()) {
document.body.classList.remove('player-card-centered');
const _mp = qs('.main-player');
if (_mp) _mp.style.setProperty('--card-center-shift', '0px');
lyricsPanelVisible = !!lyricsVisible;
return;
}
syncLyricsPanel();
}, 120));
function updatePlaylistOrder() {
playlistOrder = getActivePlayQueue().map(item => item.id);
syncGaplessPreloadAfterQueueChange(); /* 队列/顺序变化后校验预载指向，防止拖动后过渡仍落到旧「下一首」 */
}
function getActivePlayQueue() {
if (activeSession) return activeSession.tracks;
return playlist;
}
function clearGaplessPreload() {
  if (typeof gaplessPreloadAbort !== 'undefined' && gaplessPreloadAbort) {
    try { gaplessPreloadAbort.abort(); } catch (_e) {}
    gaplessPreloadAbort = null;
  }
  gaplessPreloadUrl = null;
  gaplessPreloadedSongId = null;
  try {
    if (typeof audioPlayerB !== 'undefined' && audioPlayerB) {
      audioPlayerB.pause();
      if (audioPlayerB.src) { audioPlayerB.removeAttribute('src'); audioPlayerB.load(); }
    }
  } catch (_e) {}
}
function syncGaplessPreloadAfterQueueChange() {
  try {
    if (typeof gaplessPreloadedSongId === 'undefined' || !gaplessPreloadedSongId) return;
    if (!currentPlayingId) { clearGaplessPreload(); return; }
    const freshNext = getNextSongId(currentPlayingId);
    if (freshNext && gaplessPreloadedSongId === freshNext) return;   // 预加载仍对应当前队列的下一首，无需处理
    clearGaplessPreload();
    if (freshNext) {
      const ns = getSongById(freshNext);
      if (ns && typeof preloadNextSongForGapless === 'function') preloadNextSongForGapless(ns);
    }
  } catch (_e) {}
}
function resolveGaplessNext() {
  if (!currentPlayingId) return null;
  let id;
  if (currentPlayMode === 'shuffle') {
    id = gaplessPreloadedSongId || getNextSongId(currentPlayingId);
  } else {
    id = getNextSongId(currentPlayingId);
  }
  if (!id) return null;
  const preloadedOk = !!(gaplessPreloadedSongId && gaplessPreloadedSongId === id
    && gaplessPreloadUrl && audioPlayerB && audioPlayerB.src && audioPlayerB.src !== window.location.href);
  return { id, preloadedOk };
}
function getNextSongId(currentId, forceNext = false) {
const queue = getActivePlayQueue();
if (queue.length === 0) return null;
if (!currentId) return null;
if (playlistOrder.length !== queue.length) {
updatePlaylistOrder();
}
if (playlistOrder.length === 0) return null;
const currentIndex = playlistOrder.indexOf(currentId);
if (currentIndex === -1) {
const fallbackIdx = queue.findIndex(t => t.id === currentId);
if (fallbackIdx === -1) return null;
if (!forceNext && currentPlayMode === 'repeat') return currentId;
if (currentPlayMode === 'shuffle') return queue[Math.floor(Math.random() * queue.length)].id;
const nextIdx = fallbackIdx + 1;
return queue[nextIdx >= queue.length ? 0 : nextIdx].id;
}
if (!forceNext && currentPlayMode === 'repeat') {
return currentId;
} else if (currentPlayMode === 'shuffle') {
const randomIndex = Math.floor(Math.random() * playlistOrder.length);
return playlistOrder[randomIndex];
} else {
let nextIndex = currentIndex + 1;
if (nextIndex >= playlistOrder.length) nextIndex = 0;
return playlistOrder[nextIndex];
}
}
function getPrevSongId(currentId) {
const queue = getActivePlayQueue();
if (!currentId || queue.length === 0) return null;
/* 与 getNextSongId 对称：队列变化后同步 playlistOrder，避免索引错位 */
if (playlistOrder.length !== queue.length) {
updatePlaylistOrder();
}
if (playlistOrder.length === 0) return null;
const currentIndex = playlistOrder.indexOf(currentId);
if (currentIndex === -1) {
/* fallback：按队列实际顺序定位，防止自定义排序/拖动后 playlistOrder 与队列错位 */
const fallbackIdx = queue.findIndex(t => t.id === currentId);
if (fallbackIdx === -1) return null;
if (currentPlayMode === 'shuffle') {
const randomIndex = Math.floor(Math.random() * queue.length);
return queue[randomIndex].id;
}
let prevIndex = fallbackIdx - 1;
if (prevIndex < 0) {
prevIndex = queue.length - 1; // 循环到最后一首
}
return queue[prevIndex].id;
}
if (currentPlayMode === 'shuffle') {
const randomIndex = Math.floor(Math.random() * playlistOrder.length);
return playlistOrder[randomIndex];
} else {
let prevIndex = currentIndex - 1;
if (prevIndex < 0) {
prevIndex = playlistOrder.length - 1; // 循环到最后一首
}
return playlistOrder[prevIndex];
}
}
function getSongById(id) {
const queue = getActivePlayQueue();
return queue.find(item => item.id === id)
|| currentSearchResults.find(item => item.id === id)
|| favorites.find(item => item.id === id)
|| history.find(item => item.id === id);
}
function getPlaylistIndexById(id) {
return getActivePlayQueue().findIndex(item => item.id === id);
}
/* 速度滑块旁的倍率徽标与禁用态：开关关闭时点亮禁用样式，让「当前不可调」可预期 */
function syncDynamicBgSpeedUI() {
const slider = document.getElementById('dynamicBgSpeedSlider');
const item = document.getElementById('dynamicBgSpeedItem');
const label = document.getElementById('dynamicBgSpeedValue');
const enabled = window.HarmoniaDynamicBgHost.isEnabled();
if (slider) slider.disabled = !enabled;
if (item) item.classList.toggle('disabled', !enabled);
if (label) label.textContent = readDynamicBgSpeed().toFixed(1) + '×';
}
function loadVisualSettings() {
const saved = localStorage.getItem(ALBUM_KEY);
const isEnabled = saved === 'true';
const toggle = document.getElementById('albumEffectToggle');
if (toggle) {
toggle.checked = isEnabled;
}
const savedLyricsAnimationMode = localStorage.getItem(LYRICS_ANIMATION_MODE_KEY) || 'visual';
applyLyricsAnimationMode(savedLyricsAnimationMode, false);
const trackTransitionToggle = document.getElementById('trackTransitionToggle');
if (trackTransitionToggle) {
trackTransitionToggle.checked = isTrackTransitionEnabled();
}
/* 动态背景：回填开关与速度滑块初值（此处只同步 UI，不启动引擎——
   真正启用由文件尾 init() 之后的 bootstrap() 统一处理） */
const dynamicBgToggle = document.getElementById('dynamicBgToggle');
if (dynamicBgToggle) {
dynamicBgToggle.checked = window.HarmoniaDynamicBgHost.isEnabled();
}
const dynamicBgSpeedSlider = document.getElementById('dynamicBgSpeedSlider');
if (dynamicBgSpeedSlider) {
dynamicBgSpeedSlider.value = String(readDynamicBgSpeed());
}
syncDynamicBgSpeedUI();
}
function saveVisualSettings() {
const selectedMode = document.querySelector('input[name="lyricsAnimationMode"]:checked')?.value || 'visual';
applyLyricsAnimationMode(selectedMode);
showDynamicIslandToast('视觉设置已保存', 2000);
}
function init() {
localStorage.removeItem('lyricTimeOffset');
localStorage.removeItem('audioGainValue');
loadTranslationSettings();
initPlaylist();
updatePlaylistOrder();
currentPlayingId = null;
updatePlayButtonState();
if (nowPlayingArtist) {
setNowPlayingArtist(currentSongInfo.artist || '未知歌手');
}
loadVisualSettings();
generateEqSliders();
loadEqSettings();
/* 启动即恢复「上次选过的译文语言 + 罗马音偏好」，并隐藏按钮直到歌词带来可用译文
   或罗马音（refreshLyricTrPanel 在每次渲染歌词后接管显隐）。 */
loadLyricTrPrefs();
refreshLyricTrPanel([]);
applyTranslationRomanState();
const initCollapsedText = () => {
if (currentPlayingId) {
collapsedTextSpan.textContent = '正在播放';
} else {
collapsedTextSpan.textContent = 'Harmonia';
}
};
initCollapsedText();
/* MV 功能开关（实验性）：控制 FAB 中 MV 按钮的显示 */
applyMvFeatureVisibility();
const mvFeatureToggle = document.getElementById('mvFeatureToggle');
if (mvFeatureToggle) {
mvFeatureToggle.checked = localStorage.getItem(MV_FEATURE_KEY) === 'true';
mvFeatureToggle.addEventListener('change', function() {
localStorage.setItem(MV_FEATURE_KEY, this.checked ? 'true' : 'false');
applyMvFeatureVisibility();
showDynamicIslandToast(this.checked ? '已开启 MV 播放功能' : '已关闭 MV 播放功能', 2000);
});
}
/* 歌曲过渡动画开关（视觉）：默认开启 */
const trackTransitionToggle = document.getElementById('trackTransitionToggle');
if (trackTransitionToggle) {
trackTransitionToggle.addEventListener('change', function() {
localStorage.setItem(TRACK_TRANSITION_KEY, this.checked ? 'true' : 'false');
showDynamicIslandToast(this.checked ? '已开启歌曲过渡动画' : '已关闭歌曲过渡动画', 2000);
});
}
/* 专辑图随播放状态缩放开关（视觉）：默认开启，持久化由 cover-scale.js 负责。
   本接线块自身不回填初始 checked（trackTransitionToggle 的回填在 loadVisualSettings() 里）；
   新开关在这里显式回填，保证刷新后 UI 与存储值一致。 */
const coverScaleToggle = document.getElementById('coverScaleToggle');
if (coverScaleToggle && window.HarmoniaCoverScale) {
coverScaleToggle.checked = window.HarmoniaCoverScale.isEnabled();
coverScaleToggle.addEventListener('change', function() {
window.HarmoniaCoverScale.setEnabled(this.checked);
showDynamicIslandToast(this.checked ? '已开启专辑图缩放' : '已关闭专辑图缩放', 2000);
});
}
/* 动态背景开关（视觉）：持久化后由 js/dynamic-bg.js 负责创建/释放渲染器 */
const _dynamicBgToggleEl = document.getElementById('dynamicBgToggle');
if (_dynamicBgToggleEl) {
_dynamicBgToggleEl.addEventListener('change', function() {
localStorage.setItem(DYNAMIC_BG_ENABLED_KEY, this.checked ? 'true' : 'false');
syncDynamicBgSpeedUI();
if (window.HarmoniaDynamicBg) window.HarmoniaDynamicBg.setEnabled(this.checked);
showDynamicIslandToast(this.checked ? '已开启动态背景' : '已关闭动态背景', 2000);
});
}
/* 动态背景流动速度（视觉）：拖动即时生效，无需确认 */
const _dynamicBgSpeedEl = document.getElementById('dynamicBgSpeedSlider');
if (_dynamicBgSpeedEl) {
const onSpeedInput = () => {
const speed = clampDynamicBgSpeed(_dynamicBgSpeedEl.value);
localStorage.setItem(DYNAMIC_BG_SPEED_KEY, String(speed));
const label = document.getElementById('dynamicBgSpeedValue');
if (label) label.textContent = speed.toFixed(1) + '×';
if (window.HarmoniaDynamicBg) window.HarmoniaDynamicBg.applyCurrentSettings();
};
_dynamicBgSpeedEl.addEventListener('input', onSpeedInput);
_dynamicBgSpeedEl.addEventListener('change', onSpeedInput);
}
if (enableWordLyricJump) {
enableWordLyricJump.addEventListener('change', function() {
applyWordLyricJumpSetting(this.checked, { persist: true, toast: true });
});
}
if (krcRemoveCreditsToggle) {
krcRemoveCreditsToggle.addEventListener('change', function() {
localStorage.setItem(KRC_REMOVE_CREDITS_KEY, this.checked);
if (currentSongData && currentSettings.source === 'kugou') {
requestLyricsOnlyForSong(currentSongData);
}
});
}

if (desktopLyricsToggle) {
desktopLyricsToggle.addEventListener('change', function() {
localStorage.setItem('desktopLyricsPipEnabled', this.checked);
if (pipDesktopLyricsBtn) pipDesktopLyricsBtn.style.display = this.checked ? '' : 'none';
if (this.checked) {
openDesktopLyricsPip();
} else {
if (desktopLyricsPipWindow && !desktopLyricsPipWindow.closed) {
desktopLyricsPipWindow.close();
}
desktopLyricsPipWindow = null;
}
});
}
const _rememberProgressToggle = document.getElementById('rememberProgressToggle');
if (_rememberProgressToggle) {
_rememberProgressToggle.addEventListener('change', function() {
localStorage.setItem('rememberProgressEnabled', this.checked);
});
}
if (songTransitionToggle) {
songTransitionToggle.addEventListener('change', function() {
localStorage.setItem(SMART_TRANSITION_KEY, this.checked);
if (this.checked) {
showDynamicIslandToast('歌曲过渡已开启：切歌自动混音衔接', 2400);
} else {
stCleanup();
showDynamicIslandToast('歌曲过渡已关闭', 1800);
}
});
}
if (miniPlayerLyricsPillToggle) {
miniPlayerLyricsPillToggle.addEventListener('change', function() {
localStorage.setItem('miniPlayerLyricsPillEnabled', this.checked);
});
}
lyricsRendererModeRadios.forEach(radio => {
radio.addEventListener('change', async (e) => {
if (!e.target.checked) return;
await applyLyricsRendererMode(e.target.value, {
persist: true,
toast: true,
rerender: true
});
});
});
const amllTtmlSourceRadios = document.querySelectorAll('input[name="amllTtmlSource"]');
const savedTtmlSource = localStorage.getItem(AMLL_TTML_SOURCE_KEY) || 'mirror';
amllTtmlSourceRadios.forEach(radio => {
if (radio.value === savedTtmlSource) radio.checked = true;
radio.addEventListener('change', (e) => {
if (!e.target.checked) return;
const value = e.target.value;
localStorage.setItem(AMLL_TTML_SOURCE_KEY, value);
AMLL_TTML_DB_BASE = value === 'github' ? AMLL_TTML_DB_GITHUB : AMLL_TTML_DB_MIRROR;
showDynamicIslandToast(
value === 'github' ? 'TTML 来源已切换为 GitHub 社区库' : 'TTML 来源已切换为镜像站 (Bikonoo)',
2200
);
});
});
document.querySelectorAll('input[name="lyricsAnimationMode"]').forEach(radio => {
radio.addEventListener('change', (e) => {
if (!e.target.checked) return;
applyLyricsAnimationMode(e.target.value);
const toastText = e.target.value === 'performance'
? '已切换为性能优先歌词动画'
: (e.target.value === 'preview' ? '已切换为预览版本歌词动画' : '已切换为视觉优先歌词动画');
showDynamicIslandToast(toastText, 2200);
});
});
/* ========== 液态玻璃样式（旧 / 新） ========== */
document.querySelectorAll('input[name="liquidGlassStyle"]').forEach(radio => {
radio.addEventListener('change', (e) => {
if (!e.target.checked) return;
applyLiquidGlassStyle(e.target.value);
showDynamicIslandToast(
e.target.value === 'refraction' ? '已切换为新液态玻璃' : '已切换为旧液态玻璃',
2200
);
});
});
/* 启动时恢复上次选择（默认 classic，不设置 data 属性即保持旧玻璃） */
applyLiquidGlassStyle(liquidGlassStyle, false);
/* 跨过 768px 断点时重估折射是否可用（与 responsive.css 的降级断点一致） */
window.addEventListener('resize', () => {
const engine = window.HarmoniaLiquidGlassV2;
if (engine && liquidGlassStyle === 'refraction') engine.refresh();
});
if (isMobile()) {
desktopLyricsBtn.style.display = 'none';
if (!lyricsVisible) {
rightcontent.classList.add('hidden');
setLyricsBtnIcon(true);
}
const toggle = document.getElementById('albumEffectToggle');
if (toggle) {
toggle.disabled = true;
toggle.parentElement.parentElement.style.opacity = '0.6';
}
} else {
/* 首帧：免动画同步一次面板显隐与居中态，避免开场出现「卡片从左侧滑到中点」的入场动画 */
document.body.classList.add('player-center-no-transition');
syncLyricsPanel({ immediate: true });
requestAnimationFrame(() => document.body.classList.remove('player-center-no-transition'));
}
LYRICS_OFFSET = calculateLyricsOffset();
/* 注册设置窗口与播放列表窗口到公共窗口控制器（只调用一次） */
initDialogWiring();
initSidebarControls();
initDragAndDrop();
/* 软键盘感知布局：注册时机必须在 body 与 CSS 变量就绪之后（此处即在 init() 尾部）。
   移动端专属，桌面端直接 return，不产生任何监听开销。 */
initKeyboardAwareLayout();
/* 初始化播放模式按钮 UI（高亮当前模式、设置图标） */
if (typeof updatePlayModeUI === 'function') updatePlayModeUI();
musicSourceRadios.forEach(radio => {
radio.addEventListener('change', (e) => {
if (!e.target.checked) return;
applyMusicSource(e.target.value, { persist: true, toast: true });
});
});
initKugouQualityAndVipSettings();
function initWordLyricsSource() {
const savedSource = localStorage.getItem('wordLyricsSource') || 'netease';
const radios = document.querySelectorAll('input[name="wordLyricsSource"]');
radios.forEach(radio => {
if (radio.value === savedSource) {
radio.checked = true;
}
radio.addEventListener('change', (e) => {
if (e.target.checked) {
localStorage.setItem('wordLyricsSource', e.target.value);
console.log('逐字歌词来源已保存:', e.target.value);
}
});
});
}
initWordLyricsSource();
/* 初始化音质标签文本 */
if (typeof updateQualityText === 'function') updateQualityText();
/* 酷狗音质切换时同步更新标签 */
document.querySelectorAll('input[name="kugouAudioQuality"]').forEach(radio => {
  radio.addEventListener('change', () => {
    if (typeof updateQualityText === 'function') updateQualityText();
  });
});
/* ========== 进度条时间显示模式 ========== */
/* 初始化 radio 按钮状态 */
document.querySelectorAll('input[name="timeDisplayMode"]').forEach(radio => {
  if (radio.value === timeDisplayMode) radio.checked = true;
  radio.addEventListener('change', () => {
    timeDisplayMode = radio.value;
    localStorage.setItem(TIME_DISPLAY_MODE_KEY, timeDisplayMode);
    updateTimeDisplayPreview();
    applyTimeDisplayMode();
  });
});
/* 更新主播放器时间显示 */
function applyTimeDisplayMode(){
  const ev = new Event('timeupdate');
  audioPlayer.dispatchEvent(ev);
}
/* 预览条仅在设置弹窗打开时启动（打开入口处调用） */
document.querySelectorAll('.nav-item').forEach(item => {
item.addEventListener('click', function() {
document.querySelectorAll('.nav-item').forEach(i => {
i.classList.remove('active');
i.setAttribute('aria-selected', 'false');
});
document.querySelectorAll('.settings-tab-content').forEach(c => {
c.classList.remove('active');
});
this.classList.add('active');
this.setAttribute('aria-selected', 'true');
const tab = this.dataset.tab;
const targetPanel = document.querySelector(`.settings-tab-content[data-tab="${tab}"]`);
if (targetPanel) {
targetPanel.classList.add('active');
}
if (tab === 'stats') renderStats();
});
});
(function initShortcutsList() {
const listEl = document.getElementById('shortcutsList');
if (!listEl) return;
const shortcutsTab = document.querySelector('[data-tab="shortcuts"]');
if (!shortcutsTab) return;
const fillList = () => {
if (listEl.children.length > 0) return; // 已填充则跳过
if (typeof SHORTCUTS === 'undefined') return;
const list = SHORTCUTS.map(s => {
const key = s.key === ' ' ? 'Space' : s.key;
return `<div style="display:flex;align-items:baseline;gap:10px;padding:4px 0;border-bottom:1px solid rgba(255,255,255,0.04);">
<span style="display:inline-block;min-width:75px;font-weight:700;color:var(--primary-color);font-size:13px;">${escapeHtml(key)}</span>
<span style="color:rgba(255,255,255,0.7);">${escapeHtml(s.desc)}</span>
</div>`;
}).join('');
listEl.innerHTML = list;
};
shortcutsTab.addEventListener('click', fillList);
})();
/* 网络错误 → 用户可读文案（更新日志与最新开发进度共用）。
   区分「网络不可用」与「超时」，避免把超时笼统说成网络故障。 */
function describeHttpError(e) {
const msg = String((e && e.message) || e || '未知错误');
if (e && e.name === 'AbortError') return '请求超时，请重试';
if ((e && e.name === 'TypeError') || /Failed to fetch|NetworkError|network error|ECONNREFUSED|网络请求失败/i.test(msg)) {
return '网络不可用，请检查网络后重试';
}
return msg;
}
(function initChangelog() {
const container = document.getElementById('changelogContent');
if (!container) return;
const changelogTab = document.querySelector('[data-tab="changelog"]');
if (!changelogTab) return;
let changelogLoaded = false;
let changelogLoading = false;
let changelogError = null;
const GITHUB_RELEASES_API = 'https://api.github.com/repos/beststoryilove/Harmonia-MusicPlayer/releases?per_page=10';
function parseChangelog(body) {
const sections = [];
const lines = body.split('\n');
let currentSection = null;
let currentItems = [];
let inCodeBlock = false;
for (const line of lines) {
if (line.startsWith('```')) { inCodeBlock = !inCodeBlock; continue; }
if (inCodeBlock) continue;
const h3 = line.match(/^###\s+(.+)/);
const h2 = line.match(/^##\s+(.+)/);
const li = line.match(/^\d+\.\s+(.+)/) || line.match(/^[-*]\s+(.+)/);
const imgMatch = line.match(/!\[([^\]]*)\]\(([^)]+)\)/);
const htmlImgMatch = line.match(/<img[^>]*\bsrc\s*=\s*"([^"]*)"[^>]*\balt\s*=\s*"([^"]*)"[^>]*\/?>/i)
|| line.match(/<img[^>]*\balt\s*=\s*"([^"]*)"[^>]*\bsrc\s*=\s*"([^"]*)"[^>]*\/?>/i);
if (h2 || h3) {
if (currentSection) {
sections.push({ title: currentSection, items: currentItems });
}
currentSection = (h2 || h3)[1];
currentItems = [];
} else if (imgMatch || htmlImgMatch) {
const m = imgMatch || htmlImgMatch;
let alt, url;
if (imgMatch) { alt = m[1]; url = m[2]; }
else if (htmlImgMatch) {
if (/^https?:\/\//i.test(m[1])) { url = m[1]; alt = m[2]; }
else { alt = m[1]; url = m[2]; }
}
alt = alt || '查看图片';
url = url || '';
const proxyUrl = url.includes('github.com/user-attachments')
? `https://cors.harmoniamusicplayer.dpdns.org/api/proxy?url=${encodeURIComponent(url)}`
: url;
currentItems.push(`<img src="${proxyUrl.replace(/"/g,'&quot;')}" alt="${escapeHtml(alt)}" style="max-width:100%;border-radius:8px;margin:8px 0;" loading="lazy" referrerpolicy="no-referrer" />`);
} else if (li) {
currentItems.push(escapeHtml(li[1]));
} else if (line.trim() && currentSection) {
const trimmed = line.trim();
if (trimmed && !trimmed.startsWith('#')) {
currentItems.push(escapeHtml(trimmed));
}
}
}
if (currentSection) {
sections.push({ title: currentSection, items: currentItems });
}
return sections;
}
function renderRelease(release) {
const date = new Date(release.published_at).toLocaleDateString('zh-CN', { year:'numeric', month:'2-digit', day:'2-digit' });
const isPrerelease = release.prerelease;
const badge = isPrerelease ? ' <span style="background:rgba(255,159,10,0.15);color:#ff9f0a;padding:1px 6px;border-radius:4px;font-size:10px;">预发布</span>' : '';
const sections = parseChangelog(release.body || '');
let html = `<div style="margin-bottom:24px;padding-bottom:20px;border-bottom:1px solid rgba(255,255,255,0.06);">`;
html += `<div style="display:flex;align-items:baseline;gap:8px;margin-bottom:10px;">`;
html += `<span style="font-weight:700;font-size:15px;color:var(--primary-color);">${escapeHtml(release.tag_name)}</span>`;
html += badge;
html += `<span style="font-size:11px;color:rgba(255,255,255,0.35);margin-left:auto;">${date}</span>`;
html += `</div>`;
if (sections.length === 0) {
const safeBody = escapeHtml((release.body || '').slice(0, 500));
html += `<div style="color:rgba(255,255,255,0.5);white-space:pre-wrap;">${safeBody}</div>`;
} else {
for (const sec of sections) {
html += `<div style="margin-bottom:12px;">`;
html += `<div style="font-weight:650;font-size:13px;color:rgba(255,255,255,0.8);margin-bottom:6px;">${escapeHtml(sec.title)}</div>`;
if (sec.items.length) {
html += `<ul style="margin:0;padding-left:18px;">`;
for (const item of sec.items) {
const rendered = item.startsWith('<img') ? item : escapeHtml(item);
html += `<li style="margin-bottom:3px;font-size:12px;color:rgba(255,255,255,0.55);">${rendered}</li>`;
}
html += `</ul>`;
}
html += `</div>`;
}
}
html += `</div>`;
return html;
}
/* 优先级 2（后台档）：更新日志不该与点播/搜索抢额度。
   ⚠ 必须用私有名 _priority，不能用 priority —— 后者是标准化 RequestInit 枚举字段
   （'high'|'low'|'auto'），传数字会让浏览器在发出任何网络请求前抛 TypeError。 */
const CHANGELOG_FETCH_INIT = { _priority: 2, timeout: 10000 };
function renderChangelogError(e) {
const msg = describeHttpError(e);
return `<div style="text-align:center;padding:30px;color:rgba(255,255,255,0.35);">
<i class="fas fa-exclamation-circle"></i> 加载失败：${escapeHtml(msg)}<br>
<button id="changelogRetryBtn" type="button" style="margin-top:12px;padding:5px 14px;font-size:12px;border-radius:6px;border:1px solid rgba(255,255,255,0.15);background:rgba(255,255,255,0.06);color:rgba(255,255,255,0.8);cursor:pointer;">
<i class="fas fa-rotate-right"></i> 重试
</button>
<a href="https://github.com/beststoryilove/Harmonia-MusicPlayer/releases" target="_blank" rel="noopener noreferrer" style="color:var(--primary-color);margin-left:12px;">在 GitHub 查看</a>
</div>`;
}
async function loadChangelog(opts) {
const force = !!(opts && opts.force);
if (changelogLoading) return;
if (changelogLoaded && !force) return;
changelogLoading = true;
if (!changelogLoaded) {
container.innerHTML = `<div style="text-align:center;padding:30px;color:rgba(255,255,255,0.35);"><i class="fas fa-spinner fa-spin"></i> 正在加载更新日志…</div>`;
}
try {
const res = await wrappedFetch(GITHUB_RELEASES_API, CHANGELOG_FETCH_INIT);
if (!res.ok) throw new Error(`HTTP ${res.status}`);
const releases = await res.json();
if (!Array.isArray(releases) || releases.length === 0) throw new Error('无发布记录');
container.innerHTML = releases.map(renderRelease).join('');
/* ⚠ changelogLoaded 只允许在**成功之后**置位。
   若写在请求之前，失败态会永久锁死 —— 重试按钮点了没反应。
   这是本项目修过的真实缺陷，勿再前移。 */
changelogLoaded = true;
changelogError = null;
} catch (e) {
changelogError = e;
container.innerHTML = renderChangelogError(e);
const retryBtn = container.querySelector('#changelogRetryBtn');
if (retryBtn) retryBtn.addEventListener('click', () => { loadChangelog({ force: true }); });
} finally {
changelogLoading = false;
}
}
changelogTab.addEventListener('click', loadChangelog);
/* 网络恢复时若仍处于失败态，自动重试一次（失败不提示，避免打扰） */
window.addEventListener('online', () => {
if (changelogError && !changelogLoaded) loadChangelog({ force: true });
});
})();
(function initDevProgress() {
const contentEl = document.getElementById('devProgressContent');
const timeEl = document.getElementById('devProgressTime');
const refreshBtn = document.getElementById('devProgressRefresh');
if (!contentEl || !refreshBtn) return;
const lib = window.HarmoniaGithubFeed;
if (!lib) {
contentEl.innerHTML = '<div style="text-align:center;padding:16px;color:rgba(255,255,255,0.35);">组件未加载</div>';
return;
}
/* 全部网络经 wrappedFetch（后台档 _priority 由库内部标注），
   享受调度器的并发/限流/429 冷却，不绕过统一收口。 */
const store = lib.createFeedStore(window.localStorage, () => Date.now());
const feed = lib.createGithubFeed({
fetchImpl: (url, init) => wrappedFetch(url, init),
store: store,
now: () => Date.now(),
author: lib.DEV_PROGRESS_AUTHOR,
proxyBase: 'https://cors.harmoniamusicplayer.dpdns.org/api/proxy?url=',
logger: console
});
function fmtTime(iso) {
const d = new Date(iso);
if (!isFinite(d.getTime())) return '';
const p = (n) => String(n).padStart(2, '0');
return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function renderModel(model, meta) {
/* ⚠ 评论正文是**外部不可信数据**（GitHub 侧可被任意编辑）：
   必须 escapeHtml + pre-wrap 纯文本展示，**不解析 markdown** ——
   否则评论内容可注入 HTML/脚本。 */
const safeBody = escapeHtml(model.body);
const when = fmtTime(model.createdAt);
timeEl.textContent = when
? `发布于 ${when}${meta && meta.fromCache ? ' · 缓存' : ''}`
: (meta && meta.fromCache ? '来自缓存' : '');
const link = model.htmlUrl
? `<a href="${escapeHtml(model.htmlUrl)}" target="_blank" rel="noopener noreferrer" style="color:var(--primary-color);font-size:12px;">查看该评论</a>`
: '';
contentEl.innerHTML = `<div style="white-space:pre-wrap;word-break:break-word;">${safeBody}</div>`
+ (link ? `<div style="margin-top:8px;">${link}</div>` : '');
}
function renderError(msg) {
contentEl.innerHTML = `<div style="text-align:center;padding:16px;color:rgba(255,255,255,0.35);">
<i class="fas fa-exclamation-circle"></i> ${escapeHtml(msg)}
</div>`;
}
function describeFeedError(r) {
if (!r) return '获取失败，请稍后重试';
if (r.rateLimited) {
const mins = Math.max(1, Math.ceil((r.retryAfterMs || 0) / 60000));
return `GitHub 接口配额已用完，约 ${mins} 分钟后可重试`;
}
if (r.error === 'network') return '网络不可用，请检查网络后重试';
if (r.error === 'no-comment') return '该作者暂未发布开发进度';
if (r.error === 'bad-json' || r.error === 'bad-comment') return '返回数据格式异常';
if (typeof r.error === 'string' && r.error.indexOf('http-') === 0) return `获取失败（${r.error.slice(5)}）`;
return '获取失败，请稍后重试';
}
let busy = false;
async function refresh(force) {
if (busy) return;
busy = true;
if (refreshBtn) refreshBtn.disabled = true;
try {
const r = await feed.refresh({ force: !!force });
if (r.model) {
renderModel(r.model, r);
/* 有可用数据时，限流/失败只做低调提示，不覆盖正文 */
if (r.rateLimited) timeEl.textContent += ` · ${describeFeedError(r)}`;
} else {
renderError(describeFeedError(r));
}
} catch (e) {
renderError(describeHttpError(e));
} finally {
busy = false;
if (refreshBtn) refreshBtn.disabled = false;
}
}
refreshBtn.addEventListener('click', () => { refresh(true); });
/* 静默预取：空闲时请求一次。库内部有 30 分钟 TTL 与配额冷却，
   因此"每次访问都调"不会造成配额压力；失败不打扰用户（logger 已降级为 warn）。 */
const schedule = () => { refresh(false); };
if (window.requestIdleCallback) {
requestIdleCallback(() => schedule(), { timeout: 3000 });
} else {
setTimeout(schedule, 1500);
}
window.addEventListener('online', () => { refresh(false); });
})();
document.querySelectorAll('.settings-tab').forEach(tab => {
tab.addEventListener('click', function(e) {
e.stopPropagation();
document.querySelectorAll('.settings-tab').forEach(t => t.classList.remove('active'));
this.classList.add('active');
const target = this.dataset.tab;
document.querySelectorAll('.settings-tab-content').forEach(content => content.classList.remove('active'));
const activeContent = document.querySelector(`.settings-tab-content[data-tab="${target}"]`);
if (activeContent) activeContent.classList.add('active');
});
});
window.addEventListener('resize', debounce(() => {
/* 歌名/歌手跑马灯按容器宽联合重算：设备旋转/窗口缩放后可用宽度变化，
   原先「不滚动」的可能需要滚动、原先滚动的位移距离与两行同步周期也要跟着变。
   两个 set* 只登记文本，实际量宽与建轨统一走 refreshSongInfoMarquees。 */
if (_artistMarqueeLastText) setNowPlayingArtist(_artistMarqueeLastText);
if (_titleMarqueeLastText) setNowPlayingTitle(_titleMarqueeLastText);
applyIslandTitleMarquee();
LYRICS_OFFSET = calculateLyricsOffset();
if (amLyricsData.length > 0 && lastLyric >= 0) {
UpdateLyricsLayout(lastLyric, [lastLyric], amLyricsData, 0);
}
if (!isMobile() && isMobileLyricsFullscreen) {
document.body.classList.remove('mobile-lyrics-fullscreen');
isMobileLyricsFullscreen = false;
}
refreshDynamicIslandToastLayout();
}, 200));
updateCollapsedText('Harmonia');
updateKugouAccountUI();
}

/* ── 面板内「过滤规则」折叠区：输入即存，预览基于当前已渲染歌词 ──
   为什么放在面板而不是设置页：用户是在「歌词不对」的现场发现元数据没过滤干净的，
   就该在这里补规则，而不是让他跳到设置里翻。
   预览读 originalLyricLines（未经 filterAMLLCredits 的原文），
   否则会「用过滤后的结果算过滤数」，恒得 0。 */
let lyricsPanelFilterBound = false;
function setupLyricsPanelFilterUI() {
const filterRoot = document.getElementById('lyricsPanelFilter');
const toggle = document.getElementById('lyricsPanelFilterToggle');
const filterBody = document.getElementById('lyricsPanelFilterBody');
const input = document.getElementById('lyricsFilterRulesInput');
const preview = document.getElementById('lyricsFilterPreview');
const hint = document.getElementById('lyricsPanelFilterHint');
const lineList = document.getElementById('lyricsPanelFilterLines');
if (!filterRoot) return;
input.value = localStorage.getItem(LYRICS_FILTER_RULES_KEY) || '';

/* ── 点击删除视图模型 ────────────────────────────────────────────────
   每条：{ text, removed, count }。count>1 表示同一文本出现多次（副歌重复），
   点一次会一起删掉——这正是用户想要的（「这句是署名」通常不是只删一遍）。
   removed 由「该行是否命中当前规则集」决定，所以手打规则也会反映在这份列表上，
   两种输入方式共用同一个真相。 */
function collectFilterLines() {
const parsed = HarmoniaLyricsMatch.parseFilterRules(input.value || '');
const lines = Array.isArray(originalLyricLines) ? originalLyricLines : [];
const map = new Map();
for (const line of lines) {
const text = lineTextFromAMLL(line).trim();
if (!text) continue;
const hit = HarmoniaLyricsMatch.matchesFilterRules(text, parsed);
const prev = map.get(text);
if (prev) { prev.count++; prev.removed = prev.removed && hit; }
else map.set(text, { text, removed: hit, count: 1 });
}
return { parsed, items: Array.from(map.values()) };
}

function renderFilterPreview() {
const parsed = HarmoniaLyricsMatch.parseFilterRules(input.value || '');
const lines = Array.isArray(originalLyricLines) ? originalLyricLines : [];
const hitTexts = [];
for (const line of lines) {
const text = lineTextFromAMLL(line);
if (text && HarmoniaLyricsMatch.matchesFilterRules(text, parsed)) hitTexts.push(text);
}
/* 行列表：可点击切换删除 */
if (lineList) {
const { items } = collectFilterLines();
if (!items.length) {
lineList.innerHTML = '<div class="lyrics-panel-filter-empty">当前没有可过滤的歌词行</div>';
} else {
lineList.innerHTML = items.map((it) => {
const cls = it.removed ? 'lyrics-panel-filter-line removed' : 'lyrics-panel-filter-line';
const badge = it.count > 1 ? `<span class="lyrics-panel-filter-count">×${it.count}</span>` : '';
return `<button type="button" class="${cls}" data-filter-line="${escapeHtml(it.text)}" title="${it.removed ? '点击恢复这行' : '点击删除这行'}">`
+ `<i class="${it.removed ? 'fas fa-circle-check' : 'far fa-circle'}"></i>`
+ `<span class="lyrics-panel-filter-text">${escapeHtml(it.text)}</span>`
+ badge
+ `</button>`;
}).join('');
}
}
const parts = [];
parts.push(hitTexts.length
? `已隐藏 ${hitTexts.length} 行`
: (parsed.rules.length ? '当前没有命中的行' : '点击下面的歌词行即可隐藏'));
if (parsed.invalid.length) {
parts.push(`第 ${parsed.invalid.map(x => x.line).join('、')} 行规则无效：${parsed.invalid[0].error}`);
}
if (preview) {
preview.textContent = parts.join('　·　');
preview.classList.toggle('has-hit', hitTexts.length > 0);
preview.classList.toggle('has-error', parsed.invalid.length > 0);
}
if (hint) {
hint.textContent = parsed.invalid.length
? '有 ' + parsed.invalid.length + ' 行规则无效'
: hitTexts.length
? '已隐藏 ' + hitTexts.length + ' 行'
: (parsed.rules.length ? '未命中' : '');
}
}

/* 把一条「整行文本」规则加入/移出规则集。
   用 /^...$/ 形式表达，而不是裸关键词：裸关键词是子串匹配，会把
   「作词」（署名行）与正文里含「作词」二字的句子一起删掉。
   转义后作为正则写入，同时在文本框中以 /^\Q...\E/ 不够直观——
   故这里用「带 ^$ 锚点的正则行」，用户展开文本框时也能看懂并手改。 */
function toggleLineRule(text) {
const parsed = HarmoniaLyricsMatch.parseFilterRules(input.value || '');
const target = String(text || '').trim();
if (!target) return;
const esc = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pattern = '^' + esc + '$';
/* 找现有规则里是否有「等价于该整行」的一条，有就删掉（取消隐藏） */
const existing = parsed.rules.findIndex((r) => r.type === 'regex'
&& r.flags === '' && r.source === pattern);
const rawLines = (input.value || '').split(/\r?\n/);
/* 同时尝试简单形式：用户可能就是手写了一模一样的一行 */
const plainIdx = rawLines.findIndex((l) => l.trim() === target);
if (existing >= 0) {
let seen = -1;
const out = [];
for (const l of rawLines) {
const t = l.trim();
if (t.charAt(0) === '/' && t.lastIndexOf('/') > 0) {
seen++;
if (seen === existing) continue;
}
out.push(l);
}
input.value = out.join('\n');
} else if (plainIdx >= 0) {
rawLines.splice(plainIdx, 1);
input.value = rawLines.join('\n');
} else {
const trimmed = (input.value || '').replace(/\s+$/, '');
input.value = (trimmed ? trimmed + '\n' : '') + '/' + pattern + '/';
}
persistFilterRules();
}

let filterRuleTimer = 0;
function persistFilterRules() {
try { localStorage.setItem(LYRICS_FILTER_RULES_KEY, input.value); }
catch (e) { console.warn('[storage] setItem failed:', e?.message); }
renderFilterPreview();
/* 规则变了要重渲染当前歌词，否则用户看着列表说「已隐藏 3 行」但界面没动 */
if (typeof currentLyricRenderOptions !== 'undefined'
&& currentLyricRenderOptions?.hasRendered
&& currentLyricRenderLines.length) {
renderAMLLLines(currentLyricRenderLines, { ...currentLyricRenderOptions, skipCache: true })
.catch(e => console.warn('[歌词过滤] 重渲染失败:', e));
}
}

if (!lyricsPanelFilterBound) {
lyricsPanelFilterBound = true;
if (toggle && filterBody && filterRoot) {
toggle.addEventListener('click', function () {
const open = filterRoot.classList.toggle('open');
filterBody.hidden = !open;
toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
if (open) {
renderFilterPreview();
setTimeout(function () { try { input.focus({ preventScroll: true }); } catch (_) { input.focus(); } }, 60);
}
});
}
/* 点歌词行 = 切换隐藏/恢复 */
if (lineList) {
lineList.addEventListener('click', function (event) {
const row = event.target.closest && event.target.closest('[data-filter-line]');
if (!row) return;
toggleLineRule(row.getAttribute('data-filter-line'));
});
}
input.addEventListener('input', function () {
clearTimeout(filterRuleTimer);
filterRuleTimer = setTimeout(persistFilterRules, 300);
});
}
renderFilterPreview();
}

/* ── 软键盘感知（修复「展开灵动岛 → 点输入框 → 键盘弹起 → 界面被压缩」）─────────
 *
 * 根因（2026-10-04）：Android 客户端 AndroidManifest 原为
 * windowSoftInputMode="adjustPan"。该模式由 Android 在**原生层**把整个 WebView 平移，
 * 网页引擎完全不知情 —— 实测 window.innerHeight / visualViewport.height /
 * visualViewport.offsetTop 在键盘弹起前后**全都不变**，因此任何 CSS/JS 都写不出
 * 针对键盘的自适应。客户端已改为 adjustResize：WebView 真的收缩，JS 才能读到变矮的
 * 可视高度。网页版在移动浏览器上本就是 adjustResize 语义，故本段同样生效。
 *
 * 本函数的职责：把「当前可用高度」与「键盘是否弹起」两个事实下发给 CSS
 * （--island-avail-h / body.kbd-open），由 CSS 决定灵动岛高度与让位行为。
 * 刻意不在 JS 里算像素高度——布局归 CSS，JS 只提供事实。
 *
 * 键盘判定：以「视口高度比历史峰值矮了超过阈值」为准。
 * 为什么不用 focus 判定：输入框聚焦与键盘真正弹起之间有 ~200~400ms 的系统动画延迟，
 * 用 focus 会让布局在键盘还没出现时就先让位（视觉上闪一下）；而可用高度是键盘的
 * **直接结果**，时序上天然正确。阈值取 120px 以避开浏览器地址栏折叠等小幅变化。 */
var KBD_MIN_INSET = 120;
var _islandAvailH = 0;          // 最近一次下发的可用高度（实际像素，非 CSS 值）
var _kbdOpen = false;
function syncIslandAvailableHeight() {
  var vv = window.visualViewport;
  /* 可用高度取 innerHeight 与 visualViewport.height 的较小值：
     adjustResize 下两者一致；若某些 ROM 只缩 visualViewport，这里也能覆盖。 */
  var avail = Math.round(Math.min(window.innerHeight || 0, vv ? vv.height : Infinity));
  if (!avail || avail < 0) return;
  if (avail > _islandAvailH) _islandAvailH = avail;   // 记录峰值，仅在下降时判键盘
  var open = (_islandAvailH - avail) > KBD_MIN_INSET;
  if (open !== _kbdOpen) {
    _kbdOpen = open;
    document.body.classList.toggle('kbd-open', open);
  }
  /* 下发给 CSS 的是「灵动岛自身可用高度」——必须再扣掉岛自己的 top 偏移。
     踩坑记录：第一版只减了底部安全区，结果小屏（可用 340px）下 `top:10px` 没被计入，
     岛高算出 340px、下沿落在 350px，仍然溢出屏幕 10px。
     这里读取布局实测的 top 而非写死 10px：竖屏是 10px、横屏是 20px（responsive.css 里
     两处规则不同），实测值天然覆盖两种形态；岛不可见时 rect.top 为 0，回退不影响。 */
  var islandEl = document.getElementById('dynamicIsland');
  var islandTop = 0;
  if (islandEl) {
    var r = islandEl.getBoundingClientRect();
    if (r && r.height > 0) islandTop = Math.max(0, Math.round(r.top));
  }
  var forIsland = Math.max(0, avail - islandTop);
  document.documentElement.style.setProperty('--island-avail-h', forIsland + 'px');
}
/* 首次调用放在 init() 之后：此时 body/CSS 变量已就绪；同时注册三类事件源。
   visualViewport 的 resize 是移动端键盘最可靠的信号，window.resize 作为兜底。 */
function initKeyboardAwareLayout() {
  if (!isMobile()) return;                 // 桌面端无软键盘，不做无谓监听
  syncIslandAvailableHeight();
  window.addEventListener('resize', syncIslandAvailableHeight);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncIslandAvailableHeight);
    window.visualViewport.addEventListener('scroll', syncIslandAvailableHeight);
  }
  /* 旋转屏幕后峰值会变化（横屏更矮），需重设峰值再重算，否则会误判成键盘弹起 */
  window.addEventListener('orientationchange', function () {
    _islandAvailH = 0;
    setTimeout(syncIslandAvailableHeight, 260);
  });
}
function initSidebarControls() {
const sidebarSearchInput = document.getElementById('sidebarSearchInput');
const sidebarSearchClear = document.getElementById('sidebarSearchClear');
const sortAZBtn = document.getElementById('sortAZBtn');
const sortZABtn = document.getElementById('sortZABtn');
const customOrderBtn = document.getElementById('customOrderBtn');
const filterNeteaseBtn = document.getElementById('filterNeteaseBtn');
const filterKugouBtn = document.getElementById('filterKugouBtn');
const sidebar = document.getElementById('sidebar');
if (!sortAZBtn || !sortZABtn || !customOrderBtn) {
console.warn('排序按钮元素未找到，跳过初始化');
return;
}
if (sidebarSearchInput) {
sidebarSearchInput.oninput = debounce((e) => {
sidebarSearchQuery = e.target.value.trim().toLowerCase();
if (sidebarSearchQuery && sidebarSortMode === 'custom') {
sidebarSortMode = 'none';
updateSortButtons();
}
if (currentTab === 'myplaylists') {
renderPlaylists();
} else {
renderPlaylist();
}
}, 300);
}
if (sidebarSearchClear) {
sidebarSearchClear.onclick = () => {
if (sidebarSearchInput) {
sidebarSearchInput.value = '';
sidebarSearchQuery = '';
}
if (currentTab === 'myplaylists') {
renderPlaylists();
} else {
renderPlaylist();
}
};
}
sortAZBtn.onclick = () => {
sidebarSortMode = sidebarSortMode === 'az' ? 'none' : 'az';
updateSortButtons();
if (currentTab === 'playlist') {
updatePlaylistOrderFromDisplay();
}
renderPlaylist();
};
sortZABtn.onclick = () => {
sidebarSortMode = sidebarSortMode === 'za' ? 'none' : 'za';
updateSortButtons();
if (currentTab === 'playlist') {
updatePlaylistOrderFromDisplay();
}
renderPlaylist();
};
/* 同步 customOrder 与当前列表：移除已删除歌曲、追加新增歌曲（保持原相对顺序） */
customOrderBtn.onclick = () => {
if (sidebarSearchQuery) {
showError('搜索过滤时无法进行自定义排序', 1500);
return;
}
if (sidebarSortMode === 'custom') {
sidebarSortMode = 'none';
showError('自定义排序已保存', 1500);
} else {
sidebarSortMode = 'custom';
/* 歌单会话视图不写 customOrder（会话队列自身有序）；普通列表每次进入都同步一次，
   避免旧顺序数据与当前列表错位导致无法拖动 */
if (!(activeSession && currentTab === 'playlist')) {
syncCustomOrderWithList(currentTab, getActivePlaylistArray());
localStorage.setItem('musicPlayerCustomOrder', JSON.stringify(customOrder));
}
}
updateSortButtons();
if (currentTab === 'playlist') {
updatePlaylistOrderFromDisplay();
}
renderPlaylist();
};
if (filterNeteaseBtn) {
filterNeteaseBtn.onclick = () => {
sidebarSourceFilter = sidebarSourceFilter === 'netease' ? null : 'netease';
/* 筛选会改变展示列表：退出自定义模式，避免拖动索引与 customOrder 错位 */
if (sidebarSortMode === 'custom') {
sidebarSortMode = 'none';
}
updateSortButtons();
renderPlaylist();
};
}
if (filterKugouBtn) {
filterKugouBtn.onclick = () => {
sidebarSourceFilter = sidebarSourceFilter === 'kugou' ? null : 'kugou';
if (sidebarSortMode === 'custom') {
sidebarSortMode = 'none';
}
updateSortButtons();
renderPlaylist();
};
}
}
function updatePlaylistOrderFromDisplay() {
if (currentTab !== 'playlist') return;
/* 歌单会话中不调整用户播放列表顺序（session 有自己的队列） */
if (activeSession) return;
/* 复制数组再排序，避免原地修改 playlist 本身 */
let displayedItems = playlist.slice();
if (sidebarSearchQuery) {
displayedItems = displayedItems.filter(item => {
const name = (item.name || '').toLowerCase();
const artist = Array.isArray(item.artist) ?
item.artist.join(' ').toLowerCase() :
(item.artist || '').toLowerCase();
return name.includes(sidebarSearchQuery) ||
artist.includes(sidebarSearchQuery);
});
}
if (sidebarSortMode === 'az') {
displayedItems.sort((a, b) => {
const nameA = (a.name || '').toLowerCase();
const nameB = (b.name || '').toLowerCase();
return nameA.localeCompare(nameB);
});
} else if (sidebarSortMode === 'za') {
displayedItems.sort((a, b) => {
const nameA = (a.name || '').toLowerCase();
const nameB = (b.name || '').toLowerCase();
return nameB.localeCompare(nameA);
});
} else if (sidebarSortMode === 'custom' && customOrder.playlist) {
const orderMap = {};
customOrder.playlist.forEach((id, index) => {
orderMap[id] = index;
});
displayedItems.sort((a, b) => {
const orderA = orderMap[a.id] !== undefined ? orderMap[a.id] : Infinity;
const orderB = orderMap[b.id] !== undefined ? orderMap[b.id] : Infinity;
return orderA - orderB;
});
}
playlistOrder = displayedItems.map(item => item.id);
console.log('播放列表顺序已更新:', playlistOrder);
}
function updateSortButtons() {
const sortAZBtn = document.getElementById('sortAZBtn');
const sortZABtn = document.getElementById('sortZABtn');
const customOrderBtn = document.getElementById('customOrderBtn');
const filterNeteaseBtn = document.getElementById('filterNeteaseBtn');
const filterKugouBtn = document.getElementById('filterKugouBtn');
const sidebar = document.getElementById('sidebar');
if (!sortAZBtn || !sortZABtn || !customOrderBtn) {
console.warn('排序按钮元素未找到，无法更新按钮状态');
return;
}
sortAZBtn.classList.remove('active');
sortZABtn.classList.remove('active');
customOrderBtn.classList.remove('active');
sidebar.classList.remove('sidebar-sort-mode-custom');
customOrderBtn.innerHTML = '<i class="fas fa-sliders-h"></i> 自定义';
if (sidebarSortMode === 'az') {
sortAZBtn.classList.add('active');
} else if (sidebarSortMode === 'za') {
sortZABtn.classList.add('active');
} else if (sidebarSortMode === 'custom') {
customOrderBtn.classList.add('active');
sidebar.classList.add('sidebar-sort-mode-custom');
customOrderBtn.innerHTML = '<i class="fas fa-check"></i> 完成';
}
if (filterNeteaseBtn) {
filterNeteaseBtn.classList.toggle('active', sidebarSourceFilter === 'netease');
}
if (filterKugouBtn) {
filterKugouBtn.classList.toggle('active', sidebarSourceFilter === 'kugou');
}
}
try {
init();
} catch (err) {
console.error('[init] 初始化失败:', err);
}
/* 动态背景启动：必须晚于 init()（loadVisualSettings 会回填开关状态）。
   开关未开启时此处不做任何事，禁用态不创建 WebGL 上下文、不占用 GPU。
   本调用位于文件尾，全部依赖（DYNAMIC_BG_* 常量、isMobile、amllCoreModule、
   audioPlayer、HarmoniaDynamicBgHost）均已初始化，不存在 TDZ 风险。 */
try {
if (window.HarmoniaDynamicBg) window.HarmoniaDynamicBg.bootstrap();
} catch (err) {
console.warn('[DynamicBg] 启动失败:', err);
}
/* 开屏动画：主界面初始化结束（无论成败都要露出主界面）后通知 splash 淡出；
   最短展示时长与超时兜底由 js/splash.js 保证，此处只发信号 */
if (window.__harmoniaSplash && typeof window.__harmoniaSplash.ready === 'function') {
window.__harmoniaSplash.ready();
}
try { updateKugouAccountUI(); } catch (e) {  }
let isLoadingMv = false;
let currentMvVideoUrl = null;      // 当前加载的 MV 地址
let isMvPlaying = false;            // 是否正在播放 MV（用于状态追踪）
const mvButton = document.getElementById('mvButton');
const mvModalOverlay = document.getElementById('mvModalOverlay');
const mvModalClose = document.getElementById('mvModalClose');
const mvFetchBtn = document.getElementById('mvFetchBtn');
const mvModalTitle = document.getElementById('mvModalTitle');
const mvVideoPlayer = document.getElementById('mvVideoPlayer');
const mvPlaceholder = document.getElementById('mvPlaceholder');
function setMvPlaceholder(message, isError = false) {
mvPlaceholder.style.display = 'flex';
mvVideoPlayer.style.display = 'none';
mvPlaceholder.innerHTML = `
<i class="fas ${isError ? 'fa-exclamation-triangle' : 'fa-film'}"></i>
<p>${escapeHtml(message)}</p>
${!isError ? '<small>点击“解析当前歌曲MV”按钮开始加载</small>' : ''}
`;
if (isError) {
mvPlaceholder.querySelector('i').style.color = 'var(--error-color)';
} else {
mvPlaceholder.querySelector('i').style.color = '';
}
}
function showMvVideo(url) {
currentMvVideoUrl = url;
mvPlaceholder.style.display = 'none';
mvVideoPlayer.style.display = 'block';
mvVideoPlayer.src = url;
mvVideoPlayer.load();
mvVideoPlayer.play()
.then(() => { isMvPlaying = true; })
.catch(e => {
console.warn('自动播放失败，可能需要用户交互', e);
isMvPlaying = false;
});
}
function stopCurrentMv() {
if (mvVideoPlayer) {
mvVideoPlayer.pause();
mvVideoPlayer.src = '';
currentMvVideoUrl = null;
isMvPlaying = false;
}
}
async function fetchAndPlayMV(songName, artistName) {
if (isLoadingMv) {
setMvPlaceholder('正在加载中，请稍后…', false);
return;
}
isLoadingMv = true;
if (audioPlayer && !audioPlayer.paused) {
audioPlayer.pause();
playButton.innerHTML = '<i class="fas fa-play"></i>';
isPlaying = false;
updatePageTitle();
}
setMvPlaceholder(`正在搜索《${songName}》的 MV…`);
try {
let firstArtist = artistName;
if (firstArtist.includes('、') || firstArtist.includes(',') || firstArtist.includes('，')) {
firstArtist = firstArtist.split(/[、,，]/)[0].trim();
}
const keyword = `${songName} ${firstArtist}`;
const searchUrl = `https://api.harmoniamusicplayer.dpdns.org/cloudsearch?keywords=${encodeURIComponent(keyword)}&limit=1&type=1004&randomCNIP=true`;
const searchRes = await wrappedFetch(searchUrl);
if (!searchRes.ok) throw new Error(`搜索 MV 失败 (${searchRes.status})`);
const searchData = await searchRes.json();
const mvs = searchData?.result?.mvs;
if (!mvs || mvs.length === 0) {
throw new Error('未找到相关 MV');
}
const mvId = mvs[0].id;
console.log('获取到 MV ID:', mvId);
setMvPlaceholder('正在获取 MV 播放地址…');
const mvUrlApi = `https://api.harmoniamusicplayer.dpdns.org/mv/url?id=${mvId}`;
const urlRes = await wrappedFetch(mvUrlApi);
if (!urlRes.ok) throw new Error(`获取 MV 地址失败 (${urlRes.status})`);
const urlData = await urlRes.json();
const mvUrl = urlData?.data?.url;
if (!mvUrl) {
throw new Error('MV 地址为空，可能该 MV 已失效');
}
console.log('MV 地址获取成功:', mvUrl);
showMvVideo(mvUrl);
} catch (error) {
console.error('MV 播放失败:', error);
setMvPlaceholder(`加载失败：${error.message}`, true);
} finally {
isLoadingMv = false;
}
}
function openMvModal() {
/* 歌名走 getNowPlayingTitleText()：跑马灯轨道含两段文本，直读 textContent 会得到重复串 */
const songName = getNowPlayingTitleText() !== '歌曲标题'
? getNowPlayingTitleText()
: '未播放歌曲';
const artist = currentSongInfo.artist || '';
mvModalTitle.textContent = `${songName} 的 MV`;
if (currentMvVideoUrl && mvVideoPlayer.src && !mvVideoPlayer.paused) {
mvPlaceholder.style.display = 'none';
mvVideoPlayer.style.display = 'block';
} else if (currentMvVideoUrl && mvVideoPlayer.src) {
mvPlaceholder.style.display = 'none';
mvVideoPlayer.style.display = 'block';
} else {
setMvPlaceholder(`当前暂无 MV，点击“解析当前歌曲 MV”按钮加载。`, false);
}
mvModalOverlay.classList.add('active');
}
function closeMvModal() {
mvModalOverlay.classList.remove('active');
}
function handleFetchMv() {
/* 歌名走 getNowPlayingTitleText()：跑马灯轨道含两段文本，直读 textContent 会得到重复串 */
const songName = getNowPlayingTitleText() !== '歌曲标题'
? getNowPlayingTitleText()
: '未播放歌曲';
const artist = currentSongInfo.artist || '';
if (songName === '未播放歌曲' || !artist) {
setMvPlaceholder('暂无正在播放的歌曲，请先播放一首歌。', true);
if (!mvModalOverlay.classList.contains('active')) {
openMvModal();
}
return;
}
if (currentMvVideoUrl) {
if (confirm('当前已有 MV 在播放，是否替换为新歌曲的 MV？')) {
stopCurrentMv();
fetchAndPlayMV(songName, artist);
}
} else {
fetchAndPlayMV(songName, artist);
}
}
if (mvButton) {
mvButton.addEventListener('click', openMvModal);
}
if (mvModalClose) {
mvModalClose.addEventListener('click', closeMvModal);
}
if (mvFetchBtn) {
mvFetchBtn.addEventListener('click', handleFetchMv);
}
if (mvModalOverlay) {
mvModalOverlay.addEventListener('click', (e) => {
if (e.target === mvModalOverlay) closeMvModal();
});
}
async function sendKugouCaptcha(mobile) {
const timestamp = Date.now();
const url = `${KUGOU_API_BASE}/captcha/sent?mobile=${encodeURIComponent(mobile)}&timestamp=${timestamp}`;
const res = await wrappedFetchWithRetry(url);
if (!res.ok) throw new Error('发送验证码失败');
const data = await res.json();
if (data.status !== 1) throw new Error(data.msg || '发送失败');
return data;
}
async function loginKugou(mobile, code) {
const timestamp = Date.now();
const url = `${KUGOU_API_BASE}/login/cellphone?mobile=${encodeURIComponent(mobile)}&code=${encodeURIComponent(code)}&timestamp=${timestamp}`;
const res = await wrappedFetchWithRetry(url);
if (!res.ok) throw new Error('登录请求失败');
const data = await res.json();
if (data.status !== 1) throw new Error(data.msg || '登录失败');
const token = data.data.token;
const userid = data.data.userid;
/* 手机号登录响应可能不含昵称/头像：仅在有值时写入，避免存储 "undefined" 字符串；
   缺失时由 updateKugouAccountUI -> fetchKugouUserInfo 走与扫码登录相同的补获取逻辑 */
const nickname = data.data.nickname;
const pic = data.data.pic;
if (nickname) localStorage.setItem('kugouNickname', nickname);
if (pic) localStorage.setItem('kugouPic', pic);
	sessionStorage.setItem('kugouToken', token);
	localStorage.setItem('kugouToken', token);
	sessionStorage.setItem('kugouUserId', userid);
	localStorage.setItem('kugouUserId', userid);
	markKugouTokenIssued();
	kugouToken = token;
	kugouUserId = userid;
	return data;
}
let kugouDfidRegistrationInFlight = null;
async function ensureKugouDfid(forceRefresh = false) {
if (!forceRefresh && kugouDfid) {
return kugouDfid;
}
/* 并发注册单飞：播放、预加载可能同时进入这里；设备标识应整页共享同一次注册。
   强制刷新也复用同一 Promise，避免失效重试期间反复打 /register/dev。 */
if (kugouDfidRegistrationInFlight) return kugouDfidRegistrationInFlight;
kugouDfidRegistrationInFlight = (async () => {
try {
const res = await wrappedFetchWithRetry(`${KUGOU_API_BASE}/register/dev`, { credentials: 'include' });
if (!res.ok) throw new Error('获取酷狗 dfid 失败');
const data = await res.json();
const dfid = data?.data?.dfid;
if (!dfid) throw new Error('未获取到有效的 dfid');
kugouDfid = String(dfid);
kugouCredentialStore.write({ dfid: kugouDfid });
return kugouDfid;
} finally {
kugouDfidRegistrationInFlight = null;
}
})();
return kugouDfidRegistrationInFlight;
}
async function fetchKugouUserPlaylists(page = 1, pageSize = 30) {
if (!kugouToken) throw new Error('请先在设置-账户中登录酷狗账号');
const url = `${KUGOU_API_BASE}/user/playlist?page=${page}&pagesize=${pageSize}&timestamp=${Date.now()}`;
const res = await wrappedFetchWithRetry(url, { credentials: 'include' });
const payload = await res.json();
if (payload?.status !== 1) throw new Error(payload?.errmsg || '获取歌单失败');
return payload?.data?.info || [];
}
async function fetchKugouPlaylistTracks(globalCollectionId, pageSize = 100) {
if (!kugouToken) throw new Error('请先在设置-账户中登录酷狗账号');
const tracks = [];
let page = 1;
let total = Infinity;
while ((page - 1) * pageSize < total) {
const url = `${KUGOU_API_BASE}/playlist/track/all?id=${encodeURIComponent(globalCollectionId)}&page=${page}&pagesize=${pageSize}&timestamp=${Date.now()}`;
const res = await wrappedFetchWithRetry(url, { credentials: 'include' });
const payload = await res.json();
if (payload?.error_code !== 0) throw new Error(payload?.errmsg || '获取歌单歌曲失败');
const data = payload?.data || {};
total = data.count || 0;
const songs = data.songs || [];
if (songs.length === 0) break;
tracks.push(...songs);
page++;
if ((page - 1) * pageSize < total) await new Promise(r => setTimeout(r, 200));
}
return tracks;
}
function normalizeKugouPlaylistSong(item = {}) {
const hash = (item.hash || item.Hash || item.FileHash || '').trim();
if (!hash) return null;
const artist = Array.isArray(item.singerinfo)
? item.singerinfo.map(s => s?.name).filter(Boolean).join(' / ')
: (item.SingerName || '未知歌手');
const rawName = item.name || '未知歌曲';
const splitIdx = rawName.indexOf(' - ');
const cleanName = splitIdx > 0 ? rawName.slice(splitIdx + 3).trim() : rawName;
// fileid: 酷狗歌单中歌曲的唯一 ID，用于 /playlist/tracks/del 接口
// API 返回字段名为 file_id（下划线），注意与 hash 不同
const fileId = String(item.file_id || item.fileId || item.fileid || item.FileID || '');
return {
id: hash, hash, source: 'kugou', fileId,
name: cleanName || rawName,
artist: artist || '未知歌手',
album: item.albuminfo?.name || item.AlbumName || '',
pic_id: normalizeKugouImageUrl(item.cover || item.albuminfo?.cover || ''),
lyric_id: hash,
duration: Number(item.timelen) || Number(item.Duration) || 0
};
}
async function syncKugouPlaylists(showSuccessToast = true) {
if (!kugouToken) {
showError('请先在设置-账户中登录酷狗账号', 2500);
return false;
}
if (isSyncingKugouPlaylists) return false;
isSyncingKugouPlaylists = true;
const btn = document.getElementById('syncKugouPlaylistsBtn');
const originalText = btn ? btn.innerHTML : '';
if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 同步中'; }
try {
const infoList = await fetchKugouUserPlaylists(1, 30);
if (!infoList.length) {
if (showSuccessToast) showError('你的酷狗账号下暂无歌单', 2000);
return false;
}
await Promise.all(infoList.map(async (info) => {
const gid = info.global_collection_id;
if (!gid) return;
/* 防御：外部 id 不得是对象原型键，避免原型污染 */
if (gid === '__proto__' || gid === 'constructor' || gid === 'prototype') return;
const existing = playlists[gid];
if (existing && existing.source !== 'kugou') return;
let songs = [];
try { songs = await fetchKugouPlaylistTracks(gid); }
catch (err) { console.error('[kugou playlist tracks]', gid, err); return; }
const tracks = songs.map(normalizeKugouPlaylistSong).filter(Boolean);
const cover = tracks.slice(0, 4).map(t => t.pic_id).filter(Boolean);
playlists[gid] = {
id: gid,
name: info.name || '未命名歌单',
cover, description: info.intro || '',
tracks, source: 'kugou',
kugouInfo: { listid: info.listid, count: info.count, isDef: info.is_def, isMine: info.is_mine },
createdAt: existing?.createdAt || (Date.now ? Date.now() : 0),
updatedAt: Date.now ? Date.now() : 0
};
}));
savePlaylists();
try { localStorage.setItem('kugouPlaylistsLastSync', String(Date.now())); } catch (e) { console.warn('[storage] setItem failed:', e?.message); }
renderPlaylists();
if (showSuccessToast) showDynamicIslandToast(`已同步 ${infoList.length} 个酷狗歌单`, 2000);
return true;
} catch (err) {
console.error('[syncKugouPlaylists]', err);
showError('同步失败：' + (err.message || '未知错误'), 2500);
return false;
} finally {
isSyncingKugouPlaylists = false;
if (btn) { btn.disabled = false; btn.innerHTML = originalText; }
}
}
function pickKugouPlayableUrl(payload) {
if (!payload || typeof payload !== 'object') return '';
if (typeof payload.url === 'string' && payload.url.trim()) return payload.url.trim();
if (Array.isArray(payload.url) && payload.url.length > 0 && payload.url[0]) return String(payload.url[0]).trim();
if (Array.isArray(payload.backupUrl) && payload.backupUrl.length > 0 && payload.backupUrl[0]) return String(payload.backupUrl[0]).trim();
return '';
}
function isKugouNeedRefreshDfid(payload) {
const msg = `${payload?.error_msg || ''} ${payload?.msg || ''}`.toLowerCase();
return msg.includes('验证') || msg.includes('dfid') || msg.includes('verify');
}
async function fetchKugouSongUrlByHash(hash, dfid, quality = getKugouAudioQuality()) {
const normalizedQuality = normalizeKugouQuality(quality);
const timestamp = Date.now();
const url = `${KUGOU_API_BASE}/song/url?hash=${encodeURIComponent(hash)}&dfid=${encodeURIComponent(dfid)}&quality=${encodeURIComponent(normalizedQuality)}&timestamp=${timestamp}`;
const res = await wrappedFetchWithRetry(url, { credentials: 'include' });
if (!res.ok) throw new Error('酷狗 URL 请求失败');
return await res.json();
}
async function getKugouAudioUrlByHash(hash, options = {}) {
if (!kugouToken) throw new Error('请先在设置-账户中登录酷狗账号');
if (!hash) throw new Error('缺少酷狗歌曲 hash');
const requestedQuality = getKugouAudioQuality();
const MAX_DFID_RETRIES = 3;
let retryCount = 0;
let lastPayload = null;
let lastError = null;

// 首次获取 dfid（若已有缓存则复用）
let dfid = await ensureKugouDfid(false);

while (retryCount <= MAX_DFID_RETRIES) {
try {
let payload = await fetchKugouSongUrlByHash(hash, dfid, requestedQuality);
lastPayload = payload;
let finalUrl = pickKugouPlayableUrl(payload);

if (finalUrl) {
return `${finalUrl}${finalUrl.includes('?') ? '&' : '?'}_=${Date.now()}`;
}

// 无有效 URL，检查是否因 dfid 失效导致
if (isKugouNeedRefreshDfid(payload) && retryCount < MAX_DFID_RETRIES) {
console.warn(`[酷狗] dfid 可能已失效，正在刷新并重试 (第 ${retryCount + 1} 次)`);
dfid = await ensureKugouDfid(true);
retryCount++;
continue;
}

// 非 dfid 问题，尝试音质回退
if (!finalUrl && ['flac', 'high'].includes(requestedQuality)) {
console.warn(`[酷狗] ${getKugouQualityName(requestedQuality)} 未返回可播放链接，回退到 320 MP3`);
payload = await fetchKugouSongUrlByHash(hash, dfid, '320');
finalUrl = pickKugouPlayableUrl(payload);
if (finalUrl) {
showDynamicIslandToast('当前歌曲高音质不可用，已回退 320 MP3', 2600);
return `${finalUrl}${finalUrl.includes('?') ? '&' : '?'}_=${Date.now()}`;
}
}

// 无法恢复，跳出循环
lastError = new Error(payload?.error_msg || payload?.msg || '酷狗未返回可播放链接');
break;
} catch (err) {
lastError = err;
// 如果请求过程中抛出异常且可能是 dfid 问题，尝试刷新 dfid
const msg = String(err.message || '');
if ((msg.includes('dfid') || msg.includes('验证') || msg.includes('verify') || msg.includes('获取酷狗 dfid 失败')) && retryCount < MAX_DFID_RETRIES) {
console.warn(`[酷狗] dfid 请求异常，正在刷新并重试 (第 ${retryCount + 1} 次): ${msg}`);
try {
dfid = await ensureKugouDfid(true);
retryCount++;
continue;
} catch (dfidErr) {
console.error('[酷狗] 刷新 dfid 失败:', dfidErr);
}
}
break;
}
}

// 最终回退：尝试 320 MP3（如果之前没试过）
if (lastPayload && !pickKugouPlayableUrl(lastPayload) && ['flac', 'high'].includes(requestedQuality)) {
try {
const fallbackPayload = await fetchKugouSongUrlByHash(hash, dfid, '320');
const fallbackUrl = pickKugouPlayableUrl(fallbackPayload);
if (fallbackUrl) {
showDynamicIslandToast('当前歌曲高音质不可用，已回退 320 MP3', 2600);
return `${fallbackUrl}${fallbackUrl.includes('?') ? '&' : '?'}_=${Date.now()}`;
}
} catch (e) {
console.warn('[酷狗] 最终回退失败:', e);
}
}

if (lastError) throw lastError;
throw new Error(lastPayload?.error_msg || lastPayload?.msg || '酷狗未返回可播放链接');
}
async function searchKugouSong(keyword) {
if (!kugouToken) throw new Error('请先登录酷狗账号');
const timestamp = Date.now();
const url = `${KUGOU_API_BASE}/search?keywords=${encodeURIComponent(keyword)}&page=1&pagesize=1&timestamp=${timestamp}`;
const res = await wrappedFetchWithRetry(url, { credentials: 'include' });
if (!res.ok) throw new Error('搜索失败');
const data = await res.json();
if (data.status !== 1 || !data.data.lists.length) throw new Error('未找到歌曲');
const song = data.data.lists[0];
return song.FileHash;
}
async function getKugouLyricInfo(hash) {
if (!kugouToken) throw new Error('请先登录酷狗账号');
const timestamp = Date.now();
const url = `${KUGOU_API_BASE}/search/lyric?hash=${hash}&timestamp=${timestamp}`;
const res = await wrappedFetchWithRetry(url, { credentials: 'include' });
if (!res.ok) throw new Error('获取歌词信息失败');
const data = await res.json();
if (data.status !== 200 || !data.candidates.length) throw new Error('未找到官方歌词');
const official = data.candidates.find(c => c.product_from === '官方推荐歌词') || data.candidates[0];
return { id: official.id, accesskey: official.accesskey };
}
async function fetchKugouLyricContent(id, accesskey) {
if (!kugouToken) throw new Error('请先登录酷狗账号');
const timestamp = Date.now();
const url = `${KUGOU_API_BASE}/lyric?id=${id}&accesskey=${accesskey}&decode=true&timestamp=${timestamp}`;
const res = await wrappedFetchWithRetry(url, { credentials: 'include' });
if (!res.ok) throw new Error('获取歌词内容失败');
const data = await res.json();
if (data.status !== 200 || !data.decodeContent) throw new Error(data.info || '获取失败');
return data;
}
function parseKugouKrc(krcText) {
if (!krcText || typeof krcText !== 'string') return [];
const lines = krcText.split('\n').filter(l => l.trim());
const result = [];
for (const line of lines) {
const lineMatch = line.match(/^\[(\d+),(\d+)\]/);
if (!lineMatch) continue;
const lineStartMs = parseInt(lineMatch[1], 10);
const lineDurMs = parseInt(lineMatch[2], 10);
const rest = line.replace(/^\[\d+,\d+\]/, '');
const wordRe = /<(\d+),(\d+),\d+>([^<]*)/g;
const words = [];
let m;
while ((m = wordRe.exec(rest)) !== null) {
const wStartMs = parseInt(m[1], 10);
const wDurMs = parseInt(m[2], 10);
		const text = (m[3] || '').replace(/\\n/g, '').replace(/\r/g, '');
if (text.length === 0) continue;
words.push({
start: (lineStartMs + wStartMs) / 1000,
end: (lineStartMs + wStartMs + wDurMs) / 1000,
text
});
}
if (words.length === 0) {
		const plainText = rest.replace(/<[^>]+>/g, '').replace(/\\n/g, '').replace(/\r/g, '').trim();
if (plainText.trim()) {
result.push({
time: lineStartMs / 1000,
end: (lineStartMs + lineDurMs) / 1000,
words: [],
text: plainText.trim(),
translation: ''
});
}
continue;
}
result.push({
time: lineStartMs / 1000,
end: (lineStartMs + lineDurMs) / 1000,
words,
text: joinLyricWordsPreservingSpaces(words),
translation: ''
});
}
return result.sort((a, b) => a.time - b.time);
}
/* 署名过滤的共享判定上下文：把「开关读取 + 艺人名单 + 歌名-艺人整行 + 自定义规则」
   的准备逻辑收敛到一处，供两种数据形态复用——逐字歌词（line.text）与 AMLL 行（line.words[]）。
   返回 null 表示「什么规则都没有」（调用方直接原样放行）。

   ⚠️ 两条硬约束（改之前必读）：
     1) **两者皆空必须返回 null**。renderAMLLLines 每次渲染都会调它，
        空配置下多编译一次正则是纯白费。
     2) **自定义规则不受「过滤歌词制作者信息」开关约束**。开关只管内置规则；
        用户亲手写了规则却因为开关关着而不生效，是解释不通的行为。 */
function readLyricsFilterRules() {
const raw = localStorage.getItem(LYRICS_FILTER_RULES_KEY) || '';
return HarmoniaLyricsMatch.parseFilterRules(raw);
}
function buildCreditFilter() {
const krcRemove = localStorage.getItem(KRC_REMOVE_CREDITS_KEY);
const builtinOff = krcRemove !== 'true';
const custom = readLyricsFilterRules();
/* 两者皆空 = 不过滤（返回 null，走零开销路径） */
if (builtinOff && !custom.rules.length) return null;
/* 判定核心在 pure.js（HarmoniaLib.isCreditLine / isArtistCreditLine）：
   行首锚定 + 分隔符结构判定，替代旧「任意子串命中」，正文歌词不再被误伤；
   取消旧 CREDIT_CUTOFF=60s 时间窗，尾部元数据与头部同样过滤。 */
const artistNames = [];
if (currentSongData?.artist) {
const artists = Array.isArray(currentSongData.artist)
? currentSongData.artist
: [currentSongData.artist];
artists.forEach(name => {
if (name && typeof name === 'string') {
artistNames.push(name.toLowerCase().trim());
}
});
}
const lib = (!builtinOff && typeof HarmoniaLib !== 'undefined' && HarmoniaLib.isCreditLine) ? HarmoniaLib : null;
const songName = currentSongInfo?.name || '';
const rawArtist = (currentSongInfo?.artist || '').replace(/^[^·]*·\s*/, '');
let songArtistRe = null;
let artistSongRe = null;
if (songName && rawArtist) {
const escapedName = songName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const artistNorm = rawArtist.replace(/\s*[/／、，,]\s*/g, '、');
const escapedArtistNorm = artistNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const sepPattern = '[-/／、，, ]';
songArtistRe = new RegExp(`^${escapedName}\\s*${sepPattern}\\s*${escapedArtistNorm}$`, 'i');
artistSongRe = new RegExp(`^${escapedArtistNorm}\\s*${sepPattern}\\s*${escapedName}$`, 'i');
}
return function shouldRemoveCredit(text) {
const raw = text || '';
if (!raw) return false;
/* 自定义规则优先判：用户显式写的意图最明确 */
if (custom.rules.length && HarmoniaLyricsMatch.matchesFilterRules(raw, custom)) return true;
if (builtinOff) return false;   /* 内置规则受开关约束 */
if (lib && lib.isCreditLine(raw)) return true;
const normalizedText = raw.toLowerCase().replace(/[/／、，,]/g, '、');
if (songArtistRe && songArtistRe.test(normalizedText)) return true;
if (artistSongRe && artistSongRe.test(normalizedText)) return true;
if (lib && lib.isArtistCreditLine(raw, artistNames)) return true;
/* 纯库不可用（异常环境）时的保守兜底：仅处理最典型的「OP/SP：」形 */
if (!lib && /\b(?:OP|SP)\s*[：:]\s*\S/.test(raw)) return true;
return false;
};
}
function filterLyricCredits(wordLines) {
if (!Array.isArray(wordLines)) return wordLines;
const shouldRemove = buildCreditFilter();
if (!shouldRemove) return wordLines;
return wordLines.filter(line => !shouldRemove(line.text || ''));
}
/* AMLL 行形态的署名过滤：line.words[] 拼回文本后判定。
   此前只有逐字歌词路径接了过滤，普通 LRC（网易云等无逐字歌词的歌）走 AMLL 渲染时
   署名行会原样显示——开关文案承诺的「移除网易云来源元数据」实际未生效。 */
function filterAMLLCredits(amllLines) {
if (!Array.isArray(amllLines)) return amllLines;
const shouldRemove = buildCreditFilter();
if (!shouldRemove) return amllLines;
return amllLines.filter(line => !shouldRemove(lineTextFromAMLL(line)));
}
async function displayKugouWordLyrics(wordLines) {
if (!Array.isArray(wordLines) || !wordLines.length) {
return await renderAMLLLines([], { emptyText: '暂无逐字歌词' });
}
const hasBuiltinTrans = wordLines.filter(l => l.translation && l.translation.trim()).length > wordLines.length * 0.3;
if (translationSettings.enabled && shouldTranslateKugouLyrics(wordLines, hasBuiltinTrans, translationSettings.scope)) {
try {
showError('正在翻译歌词...', 3000);
const translations = await translateKugouLyrics(wordLines);
if (translations && translations.length) {
for (const t of translations) {
if (wordLines[t.index]) wordLines[t.index].translation = t.trans;
}
}
} catch (error) {
console.warn('[翻译] 酷狗歌词翻译失败:', error);
showError(`翻译失败: ${error.message}`, 3000);
}
}
const amllLines = legacyWordLinesToAMLLLines(filterLyricCredits(wordLines));
return await renderAMLLLines(amllLines, {
source: 'kugou-krc',
rawLyricText: serializeAMLLLinesToLrc(amllLines, 'main'),
rawTlyricText: serializeAMLLLinesToLrc(amllLines, 'translated'),
emptyText: '暂无逐字歌词'
});
}
async function fetchNeteaseTranslation(songName, artistName) {
console.log(`[翻译] fetchNeteaseTranslation 被调用，歌曲: ${songName}, 歌手: ${artistName}`);
try {
const searchUrl = `https://music-api.gdstudio.xyz/api.php?types=search&source=netease&name=${encodeURIComponent(songName + ' ' + artistName)}&count=1&pages=1`;
console.log(`[翻译] 请求搜索: ${searchUrl}`);
const res = await wrappedFetch(searchUrl);
if (!res.ok) throw new Error(`搜索失败 HTTP ${res.status}`);
const data = await res.json();
if (!data || data.length === 0) throw new Error('未找到歌曲');
const song = data[0];
const lyricId = song.lyric_id;
console.log(`[翻译] 找到网易云歌曲，lyric_id=${lyricId}`);
const lyricData = await fetchLyrics(lyricId, 'netease');
if (!lyricData || !lyricData.tlyric) {
console.log(`[翻译] 没有翻译歌词`);
return [];
}
const parsed = parseLyrics(lyricData.tlyric);
console.log(`[翻译] 解析到 ${parsed.length} 行翻译`);
return parsed;
} catch (e) {
console.error(`[翻译] 异常:`, e);
return [];
}
}
async function fetchKugouWordLyricsWithNeteaseTranslation(songName, artistName, hash = null) {
console.log(`[酷狗] 开始处理歌曲: ${songName} - ${artistName}`, hash ? `(使用直连 hash: ${hash})` : '(使用搜索模式)');
try {
const wordLines = await fetchKugouLyricsOnly(songName, artistName, hash);
if (!wordLines || wordLines.length === 0) {
throw new Error('未解析到逐字歌词');
}
return wordLines;
} catch (error) {
console.error('[酷狗] 逐字歌词获取失败:', error);
throw new Error(`酷狗歌词失败: ${error?.message || '未知错误'}`);
}
}
function mergeTranslationToWordLines(wordLines, transLines) {
if (!transLines.length) return wordLines;
const transTimes = transLines.map(t => t.time);
const wordTimes = wordLines.map(w => w.time);
const mapping = alignMonotonicByTime(wordTimes, transTimes, 1.5);
for (let i = 0; i < wordLines.length; i++) {
const ti = mapping[i];
if (ti !== -1 && transLines[ti] && transLines[ti].text) {
wordLines[i].translation = transLines[ti].text;
}
}
return wordLines;
}
const getCaptchaBtn = document.getElementById('kugouGetCaptchaBtn');
const loginBtn = document.getElementById('kugouLoginBtn');
const kugouMobileInput = document.getElementById('kugouMobile');
const kugouCaptchaInput = document.getElementById('kugouCaptcha');
const KUGOU_CAPTCHA_COOLDOWN_SECONDS = 120;
const KUGOU_CAPTCHA_COOLDOWN_KEY = 'kugouCaptchaCooldownUntil';
let kugouCaptchaCountdownTimer = null;
function clearKugouCaptchaCountdown() {
if (kugouCaptchaCountdownTimer) {
clearInterval(kugouCaptchaCountdownTimer);
kugouCaptchaCountdownTimer = null;
}
}
function resetKugouCaptchaButton() {
clearKugouCaptchaCountdown();
localStorage.removeItem(KUGOU_CAPTCHA_COOLDOWN_KEY);
if (getCaptchaBtn) {
getCaptchaBtn.disabled = false;
getCaptchaBtn.textContent = '获取验证码';
}
}
function startKugouCaptchaCooldown(seconds = KUGOU_CAPTCHA_COOLDOWN_SECONDS) {
if (!getCaptchaBtn) return;
const endTime = Date.now() + seconds * 1000;
localStorage.setItem(KUGOU_CAPTCHA_COOLDOWN_KEY, String(endTime));
clearKugouCaptchaCountdown();
const updateCountdown = () => {
const remainingMs = endTime - Date.now();
const remainingSeconds = Math.ceil(remainingMs / 1000);
if (remainingSeconds <= 0) {
resetKugouCaptchaButton();
return;
}
getCaptchaBtn.disabled = true;
getCaptchaBtn.textContent = `${remainingSeconds}s后可重新获取`;
};
updateCountdown();
kugouCaptchaCountdownTimer = setInterval(updateCountdown, 1000);
}
function restoreKugouCaptchaCooldown() {
const storedEndTime = parseInt(localStorage.getItem(KUGOU_CAPTCHA_COOLDOWN_KEY) || '', 10);
if (!storedEndTime || Number.isNaN(storedEndTime)) return;
const remainingSeconds = Math.ceil((storedEndTime - Date.now()) / 1000);
if (remainingSeconds > 0) {
startKugouCaptchaCooldown(remainingSeconds);
} else {
resetKugouCaptchaButton();
}
}
restoreKugouCaptchaCooldown();
if (getCaptchaBtn) {
getCaptchaBtn.addEventListener('click', async () => {
const mobile = kugouMobileInput.value.trim();
if (!/^1[3-9]\d{9}$/.test(mobile)) {
showError('请输入有效手机号', 2000);
return;
}
const storedEndTime = parseInt(localStorage.getItem(KUGOU_CAPTCHA_COOLDOWN_KEY) || '', 10);
if (storedEndTime && storedEndTime > Date.now()) {
const remainingSeconds = Math.ceil((storedEndTime - Date.now()) / 1000);
showError(`请在 ${remainingSeconds}s 后再试`, 2000);
startKugouCaptchaCooldown(remainingSeconds);
return;
}
try {
getCaptchaBtn.disabled = true;
getCaptchaBtn.textContent = '发送中...';
await sendKugouCaptcha(mobile);
showError('验证码已发送', 2000);
startKugouCaptchaCooldown();
} catch (err) {
resetKugouCaptchaButton();
showError(`发送失败: ${err.message}`, 3000);
}
});
}
if (loginBtn) {
loginBtn.addEventListener('click', async () => {
const mobile = kugouMobileInput.value.trim();
const code = kugouCaptchaInput.value.trim();
if (!mobile || !code) {
showError('请填写手机号和验证码', 2000);
return;
}
try {
loginBtn.disabled = true;
loginBtn.textContent = '登录中...';
await loginKugou(mobile, code);
updateKugouAccountUI?.();
refreshKugouVipStatus?.({ silent: true });
scheduleKugouVipAutoRun?.(true);
if (!localStorage.getItem('kugouPlaylistsLastSync') && !isSyncingKugouPlaylists) {
syncKugouPlaylists(false);
}
showDynamicIslandToast('登陆成功，可开始使用酷狗音乐逐字歌词。', 3000);
} catch (err) {
showError(`登录失败: ${err.message}`, 3000);
} finally {
loginBtn.disabled = false;
loginBtn.textContent = '登录';
}
});
}
async function fetchKugouLyricsOnly(songName, artistName, hash = null) {
if (!kugouToken) {
triggerKugouReLogin();
throw new Error('请先登录酷狗账号');
}
let songHash = hash;
if (!songHash) {
const keyword = `${songName} ${artistName}`;
songHash = await searchKugouSong(keyword);
if (!songHash) throw new Error('未找到歌曲 hash');
}
const { id, accesskey } = await getKugouLyricInfo(songHash);
const fullData = await fetchKugouLyricContent(id, accesskey);
const decodeContent = fullData.decodeContent;
const wordLines = parseKugouKrc(decodeContent);
if (!wordLines.length) throw new Error('未解析到逐字歌词');
const kugouTranslations = parseKugouTranslationFromDecode(decodeContent);
if (kugouTranslations.length) {
const minLen = Math.min(wordLines.length, kugouTranslations.length);
for (let i = 0; i < minLen; i++) {
if (kugouTranslations[i] && kugouTranslations[i].trim()) {
wordLines[i].translation = kugouTranslations[i].trim();
}
}
console.log(`[酷狗] 已合并 ${minLen} 行内置翻译`);
} else {
console.log('[酷狗] 未找到酷狗内置翻译，将仅显示原文');
}
return wordLines;
}
function setCollapsedTextAnimated(newText, skipAnimation = false, force = false) {
const collapsedSpan = document.querySelector('.collapsed-text');
if (!collapsedSpan) return Promise.resolve();
if (!force && collapsedSpan.dataset.toastActive === 'true') {
return Promise.resolve();
}
if (collapsedSpan.textContent === newText && !skipAnimation) {
return Promise.resolve();
}
collapsedTextAnimationQueue = collapsedTextAnimationQueue.then(() => {
return new Promise((resolve) => {
if (currentCollapsedTextAnimationTimer) {
clearTimeout(currentCollapsedTextAnimationTimer);
currentCollapsedTextAnimationTimer = null;
}
if (skipAnimation) {
collapsedSpan.textContent = newText;
refreshDynamicIslandToastLayout();
resolve();
return;
}
	/* 柔和呼吸: 旧字放大淡出 → 新字缩小淡入 */
	collapsedSpan.classList.add('text-breath-out');
	setTimeout(() => {
	collapsedSpan.textContent = newText;
	void collapsedSpan.offsetHeight;
	collapsedSpan.classList.remove('text-breath-out');
	collapsedSpan.classList.add('text-breath-in');
	setTimeout(() => {
	collapsedSpan.classList.remove('text-breath-in');
	refreshDynamicIslandToastLayout();
	resolve();
	}, 150);
	}, 120);
});
});
return collapsedTextAnimationQueue;
}
let kugouQrCheckInterval = null;
const kugouQrImg = document.getElementById('kugouQrImg');
const kugouQrPlaceholder = document.getElementById('kugouQrPlaceholder');
const kugouQrStatus = document.getElementById('kugouQrStatus');
const kugouRefreshQrBtn = document.getElementById('kugouRefreshQrBtn');
const kugouQrOverlay = document.getElementById('kugouQrOverlay');
function stopKugouQrPolling() {
if (kugouQrCheckInterval) {
clearInterval(kugouQrCheckInterval);
kugouQrCheckInterval = null;
}
}
if (kugouRefreshQrBtn) {
kugouRefreshQrBtn.addEventListener('click', initKugouQrLogin);
}
if (kugouQrOverlay) {
kugouQrOverlay.addEventListener('click', initKugouQrLogin);
}
const kugouTestTokenBtn = document.getElementById('kugouTestTokenBtn');
if (kugouTestTokenBtn) {
kugouTestTokenBtn.addEventListener('click', async () => {
kugouTestTokenBtn.textContent = '测试中...';
kugouTestTokenBtn.disabled = true;
try {
const hash = await searchKugouSong('周杰伦 晴天');
await getKugouLyricInfo(hash);
showDynamicIslandToast('凭证有效！(Token 测试通过)', 2500);
} catch (err) {
console.error("Token test failed:", err);
const msg = String(err?.message || '');
/* 按分类处理，不再靠消息子串匹配就清凭证：只有确证「已失效」才提示重登（仍不删凭证） */
const _kind = classifyKugouRequestError(err, err && err.payload);
if (_kind === KUGOU_AUTH_KIND_EXPIRED) {
showError('酷狗凭证已失效，请在设置-账户重新登录', 4000);
promptKugouRelogin('酷狗凭证已失效，请重新登录');
} else if (_kind === KUGOU_AUTH_KIND_TEMP && msg.includes('未获服务端认可')) {
showError('酷狗服务端当前不可用，已保留登录状态，请稍后再试', 4000);
} else if (msg.includes('网络请求失败') || msg.includes('Failed to fetch') || _kind === KUGOU_AUTH_KIND_NETWORK) {
showError('网络或服务端暂时不可用，请稍后再试', 3500);
} else {
showError(`凭证测试失败：${msg}`, 4000);
}
} finally {
kugouTestTokenBtn.textContent = '测试有效性';
kugouTestTokenBtn.disabled = false;
}
});
}
const kugouLogoutBtn = document.getElementById('kugouLogoutBtn');
if (kugouLogoutBtn) {
kugouLogoutBtn.addEventListener('click', () => {
triggerKugouReLogin();
showDynamicIslandToast('已退出酷狗账号', 2000);
});
}
function updateKugouAccountUI() {
const accInfo = document.getElementById('kugouAccountInfo');
const avatar = document.getElementById('kugouAvatar');
const nickLabel = document.getElementById('kugouNicknameLabel');
	const savedToken = sessionStorage.getItem('kugouToken') || localStorage.getItem('kugouToken');
	/* 防御历史残留的 "undefined"/"null" 字符串（早期手机号登录空值直存导致） */
	const savedNickRaw = localStorage.getItem('kugouNickname');
	const savedPicRaw = localStorage.getItem('kugouPic');
	const savedNick = savedNickRaw && savedNickRaw !== 'undefined' && savedNickRaw !== 'null' ? savedNickRaw : '';
	const savedPic = savedPicRaw && savedPicRaw !== 'undefined' && savedPicRaw !== 'null' ? savedPicRaw : '';
const fallbackPic = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI2NSIgaGVpZ2h0PSI2NSIgdmlld0JveD0iMCAwIDY1IDY1Ij48cmVjdCB3aWR0aD0iNjUiIGhlaWdodD0iNjUiIGZpbGw9IiNmZmYiLz48dGV4dCB4PSI1MCUiIHk9IjUwJSIgZG9taW5hbnQtYmFzZWxpbmU9Im1pZGRsZSIgdGV4dC1hbmNob3I9Im1pZGRsZSIgZm9udC1mYW1pbHk9InNhbnMtc2VyaWYiIGZvbnQtc2l6ZT0iMTQiIGZpbGw9IiNjY2MiPumAmeaLkTwvdGV4dD48L3N2Zz4=';
console.log('[updateKugouAccountUI] token:', savedToken ? '***' : 'null', 'nick:', savedNick, 'pic:', savedPic ? '***' : 'null');
const hasCachedIdentity = savedNick || savedPic;
if (savedToken || hasCachedIdentity) {
if(accInfo) accInfo.style.display = 'flex';
if(nickLabel) nickLabel.textContent = `当前账号：${savedNick || '未知'}`;
if(avatar) {
avatar.classList.add('loading');
avatar.src = savedPic || fallbackPic;
/* 成功加载也必须摘掉 .loading：该 class 驱动 #kugouAvatar.loading 的无限扫光动画
   （background-position 不可合成 → 每帧主线程重绘，且元素位于 backdrop-filter:blur(42px)
   的玻璃容器内）。原先只有 onerror 会移除，成功加载后动画会一直空转烧 CPU
   （虽然被图片本身盖住看不见）。onload/onerror 两条路径都移除，动画窗口即被限定为
   「真正加载中」这一段。 */
avatar.onload = function() {
this.classList.remove('loading');
this.onload = null;
};
avatar.onerror = function() {
this.classList.remove('loading');
this.src = fallbackPic;
this.onerror = null;
};
}
if (!savedNick || !savedPic) {
fetchKugouUserInfo().then(info => {
if (!info) return;
if (info.nickname && nickLabel) {
nickLabel.textContent = `当前账号：${info.nickname}`;
localStorage.setItem('kugouNickname', info.nickname);
}
if (info.pic && avatar) {
avatar.classList.add('loading');
avatar.src = info.pic;
/* 同上一处：成功加载也摘掉 .loading，避免扫光动画无限空转 */
avatar.onload = function() {
this.classList.remove('loading');
this.onload = null;
};
avatar.onerror = function() {
this.classList.remove('loading');
this.src = fallbackPic;
this.onerror = null;
};
localStorage.setItem('kugouPic', info.pic);
}
}).catch(() => {
if (avatar) avatar.classList.remove('loading');
});
} else if (avatar && savedPic) {
avatar.classList.remove('loading');
}
} else {
if(accInfo) accInfo.style.display = 'none';
}
if (savedToken) {
restoreKugouVipStatusFromCache?.('已读取本地 VIP 识别结果，可点击”识别 VIP 身份”同步最新状态。');
if (!localStorage.getItem('kugouPlaylistsLastSync') && !isSyncingKugouPlaylists) {
syncKugouPlaylists(false);
}
} else if (hasCachedIdentity) {
setKugouVipStatusUI?.(null, '凭证已失效，请重新登录。');
} else {
setKugouVipStatusUI?.(null, '请先登录酷狗账号。');
}
}
function triggerKugouReLogin() {
	sessionStorage.removeItem('kugouToken');
	sessionStorage.removeItem('kugouUserId');
	localStorage.removeItem('kugouToken');
	localStorage.removeItem('kugouUserId');
	localStorage.removeItem(KUGOU_VIP_LAST_STATUS_KEY);
	/* 退出后清除用户身份缓存，避免头像/名称残留显示 */
	localStorage.removeItem('kugouNickname');
	localStorage.removeItem('kugouPic');
	localStorage.removeItem(KUGOU_USER_INFO_CACHE_KEY);
	kugouToken = '';
	kugouUserId = '';
	showError('酷狗凭证已失效/退出，请重新登录', 4000);
openSettingsModal(settingsToggle);
const accountTab = document.querySelector('.settings-tab[data-tab="account"]') || document.querySelector('.nav-item[data-tab="account"]');
if (accountTab) accountTab.click();
updateKugouAccountUI();
const statusEl = document.getElementById('kugouQrStatus');
const qrImg = document.getElementById('kugouQrImg');
const placeholder = document.getElementById('kugouQrPlaceholder');
if(statusEl) statusEl.textContent = '请重新获取二维码';
if(qrImg) qrImg.style.display = 'none';
if(placeholder) placeholder.style.display = 'flex';
clearKugouVipLoopTimer();
}
async function initKugouQrLogin() {
const statusEl = document.getElementById('kugouQrStatus');
const qrImg = document.getElementById('kugouQrImg');
const placeholder = document.getElementById('kugouQrPlaceholder');
const overlay = document.getElementById('kugouQrOverlay');
const refreshBtn = document.getElementById('kugouRefreshQrBtn');
try {
stopKugouQrPolling();
if(refreshBtn) refreshBtn.disabled = true;
if(statusEl) {
statusEl.textContent = '获取中...';
statusEl.style.color = 'var(--text-dark)';
}
if(overlay) overlay.style.display = 'none';
const timestamp = Date.now();
const keyRes = await wrappedFetchWithRetry(`${KUGOU_API_BASE}/login/qr/key?timestamp=${timestamp}`);
const keyData = await keyRes.json();
if (!keyData.data || !keyData.data.qrcode) throw new Error('获取失败');
const qrKey = keyData.data.qrcode;
const imgRes = await wrappedFetchWithRetry(`${KUGOU_API_BASE}/login/qr/create?key=${qrKey}&qrimg=true&timestamp=${timestamp}`);
const imgData = await imgRes.json();
if (qrImg && placeholder) {
qrImg.src = imgData.data.base64;
qrImg.style.display = 'block';
placeholder.style.display = 'none';
}
if(statusEl) statusEl.textContent = '请使用酷狗音乐 APP 扫码';
kugouQrCheckInterval = setInterval(async () => {
try {
const checkRes = await wrappedFetchWithRetry(`${KUGOU_API_BASE}/login/qr/check?key=${qrKey}&timestamp=${Date.now()}`);
const checkData = await checkRes.json();
const dataObj = checkData.data || {};
const actualStatus = dataObj.status !== undefined ? dataObj.status : checkData.status;
const statusNum = Number(actualStatus);
const token = dataObj.token;
const userid = dataObj.userid;
const nickname = dataObj.nickname;
const pic = dataObj.pic;
if (statusNum === 0) {
stopKugouQrPolling();
if(statusEl) { statusEl.textContent = '已过期'; statusEl.style.color = 'var(--error-color)'; }
if(overlay) overlay.style.display = 'flex';
} else if (statusNum === 2) {
if(statusEl) { statusEl.textContent = '请在手机确认'; statusEl.style.color = 'var(--primary-color)'; }
} else if (statusNum === 4 || token) {
stopKugouQrPolling();
if(statusEl) { statusEl.textContent = '登录成功！'; statusEl.style.color = 'var(--success-color)'; }
if(overlay) overlay.style.display = 'none';
if (token) {
	sessionStorage.setItem('kugouToken', token);
	localStorage.setItem('kugouToken', token);
	kugouToken = token;
	if (userid) { sessionStorage.setItem('kugouUserId', userid); localStorage.setItem('kugouUserId', userid); kugouUserId = userid; }
	if (nickname) localStorage.setItem('kugouNickname', nickname);
	if (pic) localStorage.setItem('kugouPic', pic);
	markKugouTokenIssued();
updateKugouAccountUI();
refreshKugouVipStatus?.({ silent: true });
scheduleKugouVipAutoRun?.(true);
if (!localStorage.getItem('kugouPlaylistsLastSync') && !isSyncingKugouPlaylists) {
syncKugouPlaylists(false);
}
showDynamicIslandToast(`欢迎，${nickname || '用户'}`, 3000);
}
}
} catch (err) {
console.error("二维码轮询报错:", err);
}
}, 2500);
} catch (e) {
if(statusEl) { statusEl.textContent = '获取失败'; statusEl.style.color = 'var(--error-color)'; }
if(overlay) overlay.style.display = 'flex';
} finally {
if(refreshBtn) refreshBtn.disabled = false;
}
}
function isSongSwitchLocked() {
return lyricsPanelApplying;
}
function guardSongSwitch(targetSongId = null) {
if (!isSongSwitchLocked()) return false;
if (targetSongId && currentPlayingId && String(targetSongId) === String(currentPlayingId)) return false;
showError('正在应用歌词，请稍候', 2200);
return true;
}
/* ── 手动指定歌词 ID 的持久化 ─────────────────────────────────────
   键 = 歌曲指纹，值 = { neteaseId, at }。
   指纹用「音源:歌曲ID|歌名」——同 ID 不同源（如酷狗 hash 与网易云 id）必须分开，
   否则换源播同一首歌会命中另一源的错误 ID。 */
function getLyricsPanelSongKey(song) {
if (!song) return '';
const id = String(song.id || song.songId || song.hash || '').trim();
const name = String(song.name || song.songName || '').trim();
return `${getSongSource(song)}:${id}|${name}`;
}
function readManualLyricMap() {
const raw = safeJsonParse(localStorage.getItem(LYRICS_MANUAL_ID_KEY), {});
return (raw && typeof raw === 'object') ? raw : {};
}
function getManualLyricId(song) {
const key = getLyricsPanelSongKey(song);
if (!key) return '';
const entry = readManualLyricMap()[key];
return entry && entry.neteaseId ? String(entry.neteaseId) : '';
}
function setManualLyricId(song, neteaseId) {
const key = getLyricsPanelSongKey(song);
if (!key || !neteaseId) return;
const map = readManualLyricMap();
map[key] = { neteaseId: String(neteaseId), at: Date.now() };
try { localStorage.setItem(LYRICS_MANUAL_ID_KEY, JSON.stringify(map)); }
catch (e) { console.warn('[storage] setItem failed:', e?.message); }
}
function clearManualLyricId(song) {
const key = getLyricsPanelSongKey(song);
if (!key) return;
const map = readManualLyricMap();
if (!map[key]) return;
delete map[key];
try { localStorage.setItem(LYRICS_MANUAL_ID_KEY, JSON.stringify(map)); }
catch (e) { console.warn('[storage] setItem failed:', e?.message); }
}
/* ── ① 网易云模糊搜索 ──────────────────────────────────────────────
   关键词取 buildNeteaseSearchQueriesForSong(song)[0]，与普通播歌的自动链
   **同一个查询**——两处必须搜到同一批，否则「弹窗里选的和自动选的不一致」
   会让用户没法判断哪个是对的。
   limit=8：够用户挑（实测首条常常不是目标歌手），又不至于把探测量放大。
   _priority: 1 —— 这是「为拿歌词而做的辅助搜索」，属预取档，不抢点播额度。 */
async function searchNeteaseCandidates(song) {
if (!song) return [];
const queries = buildNeteaseSearchQueriesForSong(song);
if (!queries.length) return [];
const query = queries[0];
const url = new URL('https://api.harmoniamusicplayer.dpdns.org/search');
url.searchParams.set('keywords', query);
url.searchParams.set('limit', '8');
url.searchParams.set('type', '1');
const response = await wrappedFetch(url.toString(), { _priority: 1 });
if (!response.ok) throw new Error(`搜索接口 HTTP ${response.status}`);
const data = await response.json();
const items = getNeteaseSearchResultItems(data);
const candidates = HarmoniaLyricsMatch.describeNeteaseCandidates(items, song);
if (lyricsPanelState) lyricsPanelState.query = query;
console.log('[歌词] 搜索', query, '=>', candidates.length, '个候选');
return candidates;
}
/* ── ② 单候选 TTML 探测 ────────────────────────────────────────────
   三态返回，**403 必须归 unknown**：镜像站在浏览器里带 Origin 恒 403，
   那是「我们被挡了」，不是「这首歌没有 TTML」。若判成 miss，界面会告诉
   用户「没有」，用户就永远不会去选那个其实有歌词的 ID。
   Range 只读前 2KB：GitHub raw 支持 206（实测），省掉整份 TTML 的流量；
   服务器忽略 Range（返回 200）时退化为读全文判定，逻辑不变。 */
async function probeTtmlForId(neteaseId) {
const id = String(neteaseId || '').trim();
if (!id) return 'unknown';
const urls = HarmoniaLyricsMatch.buildTtmlProbeUrls(
id,
localStorage.getItem(AMLL_TTML_SOURCE_KEY) === 'github' ? 'github' : 'mirror'
);
if (!urls.length) return 'unknown';
const controller = new AbortController();
const timer = setTimeout(() => controller.abort(), 4000);
try {
const results = await Promise.allSettled(urls.map(async (url) => {
const res = await fetch(url, {
cache: 'no-store',
signal: controller.signal,
headers: { 'Range': 'bytes=0-2047' }
});
/* 只有明确的 404 才算「没有」 */
if (res.status === 404) return 'miss';
if (!res.ok) return 'unknown';
const text = await res.text();
return HarmoniaLyricsMatch.isTtmlDocument(text) ? 'hit' : 'unknown';
}));
for (const r of results) {
if (r.status === 'fulfilled' && r.value === 'hit') return 'hit';
}
const allMiss = results.every(r => r.status === 'fulfilled' && r.value === 'miss');
return allMiss ? 'miss' : 'unknown';
} catch (_) {
return 'unknown';
} finally {
clearTimeout(timer);
}
}
/* ── ③ 应用选定候选（最佳可用） ────────────────────────────────────
   顺序：TTML → 该 ID 的官方逐字 → 该 ID 的官方 LRC。
   不复用 requestLyricsOnlyForSong：它内建「酷狗源强制换网易云 ID」与
   三级回退，语义与「用户已显式选定某个 ID」冲突。 */
async function applyLyricSelection(candidate) {
if (!candidate || !candidate.id) throw new Error('缺少候选 ID');
const neteaseId = String(candidate.id);
const song = currentSongData;
if (!song) throw new Error('当前没有正在播放的歌曲');
const wantKey = getLyricsPanelSongKey(song);
lyricsPanelApplying = true;
renderLyricsPanel();
try {
/* 1) TTML */
try {
const ttml = await fetchAMLLTTMLByNeteaseId(neteaseId, { bypassCache: true });
if (ttml && ttml.content) {
const lines = parseTTMLContentToAMLLLines(ttml.content);
if (lines.length) {
if (getLyricsPanelSongKey(currentSongData) !== wantKey) return 'aborted';
await renderAMLLLines(lines, {
source: 'amll-ttml-db',
rawLyricText: serializeAMLLLinesToLrc(lines, 'main'),
rawTlyricText: serializeAMLLLinesToLrc(lines, 'translated'),
rawTTMLText: ttml.content
});
return finishLyricSelection(song, neteaseId, candidate);
}
}
} catch (error) {
console.warn('[歌词] TTML 不可用，回退官方歌词:', error);
}
/* 2) + 3) 官方逐字 / LRC（同一函数内的两条分支） */
const official = await fetchOfficialNeteaseLyricLines(neteaseId);
if (getLyricsPanelSongKey(currentSongData) !== wantKey) return 'aborted';
if (official && Array.isArray(official.lines) && official.lines.length) {
await renderAMLLLines(official.lines, {
source: official.source || 'netease-lrc',
rawLyricText: official.rawLyricText || serializeAMLLLinesToLrc(official.lines, 'main'),
rawTlyricText: official.rawTlyricText || serializeAMLLLinesToLrc(official.lines, 'translated')
});
return finishLyricSelection(song, neteaseId, candidate);
}
throw new Error('该 ID 没有可用歌词');
} finally {
lyricsPanelApplying = false;
}
}
/* 应用成功后的统一收尾：记手动 ID、写歌曲级缓存、推桌面歌词、进第 3 步。 */
function finishLyricSelection(song, neteaseId, candidate) {
setManualLyricId(song, neteaseId);
/* 与【改变前的重请求弹窗】同一套缓存写入，保证刷新页面后用的是最新歌词 */
setCachedSong(song, {
audioUrl: audioPlayer.src || '',
albumArtUrl: albumArt.src || '',
lyricLines: [...amLyricsData],
lyricOpts: { ...currentLyricRenderOptions }
});
sendCurrentLyricsToDesktop();
if (lyricsPanelState) {
lyricsPanelState.step = 3;
lyricsPanelState.selectedId = neteaseId;
lyricsPanelState.manualId = neteaseId;
lyricsPanelState.applied = HarmoniaLyricsMatch.describeLyricSource(currentLyricSourceKey);
lyricsPanelState.status = { text: '', tone: 'idle' };
lyricsPanelState.candidates = lyricsPanelState.candidates.length
? lyricsPanelState.candidates
: [candidate];
}
renderLyricsPanel();
showDynamicIslandToast('歌词已更新', 2000);
return 'ok';
}
function openLyricsPanel() {
if (!currentSongData) {
showError('当前没有正在播放的歌曲', 2200);
return;
}
try { lyricsPanelAbort?.abort(); } catch (_) { }
lyricsPanelAbort = new AbortController();
const manualId = getManualLyricId(currentSongData);
lyricsPanelState = {
step: 1,
status: { text: '', tone: 'idle' },
manualId: manualId || '',
candidates: [],
probes: {},
selectedId: '',
applied: null,
query: ''
};
lyricsPanelOverlay.classList.add('active');
renderLyricsPanel();
setupLyricsPanelFilterUI();
if (manualId) {
/* 已手动指定：跳过搜索，直接匹配这一个 ID。
   候选行用占位标题——我们只知道 ID，不知道歌名（不去多打一次接口）。 */
lyricsPanelState.step = 2;
lyricsPanelState.candidates = [{
id: manualId, title: '手动指定的歌词 ID', artists: '',
album: '', durationMs: 0, matchLevel: 'weak'
}];
runLyricsPanelProbe(lyricsPanelState.candidates);
} else {
runLyricsPanelSearch();
}
}
function closeLyricsPanel() {
if (lyricsPanelApplying) return;   /* 应用中途不许关，避免半落地 */
try { lyricsPanelAbort?.abort(); } catch (_) { }
lyricsPanelAbort = null;
lyricsPanelOverlay.classList.remove('active');
}
async function runLyricsPanelSearch() {
const song = currentSongData;
const key = getLyricsPanelSongKey(song);
lyricsPanelState.step = 1;
lyricsPanelState.candidates = [];
lyricsPanelState.probes = {};
lyricsPanelState.status = { text: '正在搜索网易云…', tone: 'busy' };
renderLyricsPanel();
try {
const candidates = await searchNeteaseCandidates(song);
if (getLyricsPanelSongKey(currentSongData) !== key) return;
if (!candidates.length) {
lyricsPanelState.status = { text: '没有搜到候选，试试切换音源或稍后重试', tone: 'error' };
renderLyricsPanel();
return;
}
lyricsPanelState.candidates = candidates;
lyricsPanelState.status = { text: `找到 ${candidates.length} 个候选，正在匹配 TTML…`, tone: 'ok' };
renderLyricsPanel();
runLyricsPanelProbe(candidates);
} catch (error) {
if (getLyricsPanelSongKey(currentSongData) !== key) return;
lyricsPanelState.status = { text: '搜索失败：' + (error?.message || '未知错误'), tone: 'error' };
renderLyricsPanel();
}
}
/* 逐候选探测：每个候选各自跑、各自回填徽标，所以状态里的 N/M 是真实进度。
   allSettled 全部落定后再收尾，保证「全部超时」的判定是完整的。 */
async function runLyricsPanelProbe(candidates) {
const key = getLyricsPanelSongKey(currentSongData);
const total = candidates.length;
let done = 0;
let hit = 0;
lyricsPanelState.step = 2;
candidates.forEach(c => { lyricsPanelState.probes[c.id] = 'pending'; });
const syncStatus = () => {
if (lyricsPanelState.step !== 2) return;
if (done < total) {
lyricsPanelState.status = { text: `正在匹配 TTML… ${done}/${total}`, tone: 'busy' };
} else if (hit > 0) {
lyricsPanelState.status = { text: `${hit} 个候选有 TTML 歌词，点击即可应用`, tone: 'ok' };
} else {
const anyUnknown = candidates.some(c => lyricsPanelState.probes[c.id] === 'unknown');
lyricsPanelState.status = {
text: anyUnknown ? '部分候选未能探测，可继续选择' : '没有候选收录 TTML，可继续选择',
tone: 'error'
};
}
};
syncStatus();
renderLyricsPanel();
await Promise.all(candidates.map(async (c) => {
const result = await probeTtmlForId(c.id);
if (getLyricsPanelSongKey(currentSongData) !== key) return;
lyricsPanelState.probes[c.id] = result;
done += 1;
if (result === 'hit') hit += 1;
syncStatus();
renderLyricsPanel();
}));
}
async function restoreAutoLyricId() {
if (!currentSongData) return;
clearManualLyricId(currentSongData);
lyricsPanelState.manualId = '';
lyricsPanelState.selectedId = '';
lyricsPanelState.applied = null;
lyricsPanelState.probes = {};
await runLyricsPanelSearch();
}
/* 面板渲染：**纯读状态**，不发请求、不改业务数据。
   歌词格式名一律来自 describeLyricSource(currentLyricSourceKey)，
   这里禁止出现字面量格式名（旧 bug 的回归守卫已断言这一点）。 */
function renderLyricsPanel() {
if (!lyricsPanelState) return;
const state = lyricsPanelState;
const song = currentSongData;
const panelSongName = song ? String(song.name || song.songName || '未知歌曲') : '';
const panelSongArtist = song
? (Array.isArray(song.artist) ? song.artist.filter(Boolean).join(' ') : String(song.artist || ''))
: '';
if (lyricsPanelSong) {
lyricsPanelSong.textContent = panelSongName + (panelSongArtist ? ' — ' + panelSongArtist : '');
}
if (lyricsPanelSteps) {
const stepNodes = lyricsPanelSteps.querySelectorAll('.lyrics-panel-step');
stepNodes.forEach(node => {
const n = Number(node.getAttribute('data-step'));
node.classList.toggle('active', n === state.step);
node.classList.toggle('done', n < state.step);
});
}
if (lyricsPanelStatus) {
lyricsPanelStatus.textContent = state.status.text || '';
lyricsPanelStatus.classList.toggle('busy', state.status.tone === 'busy');
lyricsPanelStatus.classList.toggle('ok', state.status.tone === 'ok');
lyricsPanelStatus.classList.toggle('error', state.status.tone === 'error');
}
if (lyricsPanelBody) {
if (state.step === 3) {
const applied = state.applied || HarmoniaLyricsMatch.describeLyricSource(currentLyricSourceKey);
lyricsPanelBody.innerHTML =
`<div class="lyrics-panel-candidate selected">`
+ `<div class="lyrics-panel-cand-main">`
+ `<div class="lyrics-panel-cand-title">当前歌词：${escapeHtml(applied.formatLabel)} · ${escapeHtml(applied.sourceLabel)}</div>`
+ `<div class="lyrics-panel-cand-meta">已记住这首歌的手动指定，下次打开会直接沿用</div>`
+ `</div></div>`;
} else if (!state.candidates.length) {
lyricsPanelBody.innerHTML = state.step === 1 && state.status.tone !== 'error'
? '<div class="lyrics-panel-empty">正在搜索…</div>'
: '<div class="lyrics-panel-empty">暂无候选</div>';
} else {
const rows = state.candidates.map(c => {
const probe = state.probes[c.id] || 'pending';
const badgeText = probe === 'hit' ? '有 TTML'
: probe === 'miss' ? '无'
: probe === 'pending' ? '探测中…'
: '未知';
const tagText = c.matchLevel === 'exact' ? '精准'
: c.matchLevel === 'name' ? '同名' : '';
const selected = state.selectedId && state.selectedId === c.id ? ' selected' : '';
const pending = probe === 'pending' ? ' pending' : '';
const dur = c.durationMs ? formatTime(c.durationMs / 1000) : '';
const meta = [c.artists, c.album, dur].filter(Boolean).join(' · ');
return `<button type="button" class="lyrics-panel-candidate${selected}${pending}"`
+ ` data-lyrics-id="${escapeHtml(c.id)}" aria-label="${escapeHtml(c.title)}">`
+ (tagText ? `<span class="lyrics-panel-tag">${tagText}</span>` : '')
+ `<span class="lyrics-panel-cand-main">`
+ `<span class="lyrics-panel-cand-title">${escapeHtml(c.title || c.id)}</span>`
+ (meta ? `<span class="lyrics-panel-cand-meta">${escapeHtml(meta)}</span>` : '')
+ `</span>`
+ `<span class="lyrics-panel-badge ${probe}">${badgeText}</span>`
+ `</button>`;
}).join('');
lyricsPanelBody.innerHTML = rows;
}
}
if (lyricsPanelActions) {
const buttons = [];
if (state.step === 3) {
buttons.push('<button class="ios-btn primary" type="button" data-act="close">完成</button>');
buttons.push('<button class="ios-btn secondary" type="button" data-act="restore">恢复自动</button>');
} else {
if (state.manualId) {
buttons.push('<button class="ios-btn secondary" type="button" data-act="restore">恢复自动</button>');
}
if (state.step === 2) {
buttons.push('<button class="ios-btn secondary" type="button" data-act="research">重新搜索</button>');
} else {
buttons.push('<button class="ios-btn secondary" type="button" data-act="retry">重试</button>');
}
buttons.push('<button class="ios-btn secondary" type="button" data-act="close">取消</button>');
}
lyricsPanelActions.innerHTML = buttons.join('');
}
}
/* 面板内的两个委托监听：候选点击 + 底部按钮。
   用委托而非逐元素绑定，因为 renderLyricsPanel 每次都重建 innerHTML。 */
(function initLyricsPanelDelegation() {
if (!lyricsPanelBody) return;
lyricsPanelBody.addEventListener('click', async (event) => {
const row = event.target.closest && event.target.closest('[data-lyrics-id]');
if (!row || !lyricsPanelState) return;
const id = row.getAttribute('data-lyrics-id');
const candidate = lyricsPanelState.candidates.find(c => c.id === id);
if (!candidate || lyricsPanelApplying) return;
lyricsPanelState.selectedId = id;
lyricsPanelState.status = { text: '正在应用歌词…', tone: 'busy' };
renderLyricsPanel();
try {
const result = await applyLyricSelection(candidate);
if (result === 'aborted') {
lyricsPanelState.status = { text: '歌曲已切换，已取消本次应用', tone: 'error' };
renderLyricsPanel();
}
} catch (error) {
lyricsPanelState.status = { text: '应用失败：' + (error?.message || '未知错误'), tone: 'error' };
renderLyricsPanel();
}
});
if (lyricsPanelActions) {
lyricsPanelActions.addEventListener('click', (event) => {
const btn = event.target.closest && event.target.closest('[data-act]');
if (!btn || !lyricsPanelState) return;
const act = btn.getAttribute('data-act');
if (act === 'close') closeLyricsPanel();
else if (act === 'restore') restoreAutoLyricId();
else if (act === 'research') runLyricsPanelSearch();
else if (act === 'retry') {
if (lyricsPanelState.manualId) runLyricsPanelProbe(lyricsPanelState.candidates);
else runLyricsPanelSearch();
}
});
}
})();
function parseKugouTranslationFromDecode(decodeContent) {
if (!decodeContent || typeof decodeContent !== 'string') return [];
const langMatch = decodeContent.match(/\[language:([A-Za-z0-9+/=]+)\]/);
if (!langMatch) return [];
try {
const base64Str = langMatch[1];
/* atob 返回的是逐字节 Latin-1 串，中文（UTF-8 多字节）会变成乱码；
   先转字节数组再用 TextDecoder 按 UTF-8 解码 */
const krcLangBytes = Uint8Array.from(atob(base64Str), (c) => c.charCodeAt(0));
const decoded = new TextDecoder('utf-8').decode(krcLangBytes);
const langData = JSON.parse(decoded);
if (langData.content && Array.isArray(langData.content)) {
for (const item of langData.content) {
if (item.language === 0 && item.type === 1 && Array.isArray(item.lyricContent)) {
const translations = [];
for (const lyricPart of item.lyricContent) {
let transText = '';
if (Array.isArray(lyricPart) && lyricPart.length > 0) {
transText = lyricPart.find(t => t && t.trim()) || '';
} else if (typeof lyricPart === 'string') {
transText = lyricPart;
}
translations.push(transText);
}
return translations;
}
}
}
} catch (e) {
console.warn('解析酷狗翻译失败:', e);
}
return [];
}
async function claimKugouYouthVipOnce({ onProgress } = {}) {
	return withKugouRequestDedup('kugou-vip-claim-once', async () => {
	const todayKey = getLocalDateKey();

	// 第一步：先调领一天的接口
	onProgress?.(`正在领取今日 VIP（receive_day=${todayKey}）...`);
	let dailyOk = false;
	try {
	const dailyRes = await wrappedFetch(buildKugouApiUrl('/youth/vip', { receive_day: todayKey }, true, false), { credentials: 'include' });
	if (dailyRes.ok) {
		const dailyPayload = await dailyRes.json();
		if (dailyPayload.status === 1) {
		dailyOk = true;
		const dailyData = dailyPayload.data || {};
		onProgress?.(`领一天接口成功：${dailyPayload.error_msg || '已处理当日权益'}。`);
		}
	}
	} catch (dailyErr) {
	console.warn('[VIP] 领一天接口失败:', dailyErr.message);
	}
	if (!dailyOk) {
	onProgress?.('领一天接口未成功，继续尝试领取 3 小时权益。');
	}

	// 第二步：再调领3h的接口
	let res;
	try {
	res = await wrappedFetch(buildKugouApiUrl('/youth/vip', {}, true, false), { credentials: 'include' });
	} catch (err) {
	if (dailyOk) {
		// 领一天已算成功，3h 失败不抛异常，返回一天的结果
		const fallbackData = { remain: 0, done: 0, total: 0, award_vip_hour: 24 };
		onProgress?.(`领 3 小时接口失败：${err.message}；领一天已成功。`);
		return { payload: { status: 1, data: fallbackData }, remain: 0, done: 0, total: 0 };
	}
	throw new Error('领取 VIP 请求失败（领一天/领3h 均不可用）');
	}
	if (!res.ok) {
	if (dailyOk) {
		const fallbackData = { remain: 0, done: 0, total: 0, award_vip_hour: 24 };
		return { payload: { status: 1, data: fallbackData }, remain: 0, done: 0, total: 0 };
	}
	throw new Error('领取 VIP 请求失败');
	}
	const payload = await res.json();
	if (payload.status !== 1) {
	if (dailyOk) {
		const fallbackData = { remain: 0, done: 0, total: 0, award_vip_hour: 24 };
		return { payload: { status: 1, data: fallbackData }, remain: 0, done: 0, total: 0 };
	}
	throw new Error(payload.error_msg || payload.msg || '领取 VIP 失败');
	}
	const data = payload.data || {};
	const remain = Number(data.remain) ?? -1;
	const done = Number(data.done) ?? 0;
	const total = Number(data.total) ?? 8;
	const award = Number(data.award_vip_hour) ?? 3;
	onProgress?.(`领一天接口${dailyOk ? '成功' : '未成功'}，领 3 小时接口 +${award} 小时 (${done}/${total})，剩余 ${remain} 次可领。`);
	return { payload, remain, done, total };
	});
}
function ensureWordSpacingForForeignLyrics(lines) {
if (!Array.isArray(lines)) return lines;
const latinRegex = /[a-zA-Z\u00C0-\u00FF]/; // 基础拉丁字母 + 带重音字母
const cjkRegex = /[\u4e00-\u9FFF\u3040-\u309F\u30A0-\u30FF\uAC00-\uD7AF]/; // 中日韩字符
for (const line of lines) {
if (line._fromTtml) continue;
if (!line.words || line.words.length !== 1) continue;
const wordObj = line.words[0];
const rawText = wordObj.word;
if (!rawText || rawText.trim().length === 0) continue;
const hasLatin = latinRegex.test(rawText);
const hasCJK = cjkRegex.test(rawText);
if (hasCJK) continue;
if (!hasLatin) continue;
const parts = rawText.match(/\S+\s*/g) || [];
if (parts.length <= 1) continue;
const startTime = Number(wordObj.startTime);
const endTime = Number(wordObj.endTime);
if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || endTime <= startTime) continue;
const totalDuration = endTime - startTime;
const weights = parts.map(part => {
const visible = part.trim().replace(/[\s.,!?;:'"()\[\]{}<>，。！？；：“”‘’（）【】《》、]/g, '');
return Math.max(1, visible.length || part.trim().length || 1);
});
const totalWeight = weights.reduce((sum, weight) => sum + weight, 0) || parts.length;
const newWords = [];
let cursor = startTime;
parts.forEach((part, index) => {
const nextTime = index === parts.length - 1
? endTime
: Math.min(endTime, cursor + (totalDuration * weights[index] / totalWeight));
newWords.push({
startTime: Math.round(cursor),
endTime: Math.max(Math.round(cursor) + 1, Math.round(nextTime)),
word: part
});
cursor = nextTime;
});
line.words = newWords;
}
return lines;
}
/* ================= 智能过渡（Smart Transition，st 前缀） =================
   混音引擎：双通道 Web Audio 图上的 DJ 式过渡（非音量交叉淡化）——
   淡出结尾 → bassSwap 低频交接（抽走当前歌低频，下一首低频扫入接棒）；
   骤然结尾 → 短等功率淡化（echoOut 回声已于 ST5 停用，见 pure.js chooseTransitionEffect）；
   尾部静音 → 静音段浮现；分析失败/无 CORS（酷狗等）→ 音量淡化降级。
   启动点吸附到小节边界（BPM+相位）；高置信鼓点歌之间轻对齐速度（±3%）。 */
/* v4：条目新增 edges.tailSilenceDb（尾部留白实测电平）——判定留白能否整段跳过；
   v3 条目缺该字段会让长留白的歌退化为保守跳过，故升版强制重新分析。 */
const ST_ANALYSIS_CACHE_KEY = 'stAnalysisCache5';
try { localStorage.removeItem('stAnalysisCache4'); } catch (_) {} /* 清掉旧版缓存，避免无用占用 */
const ST_ANALYSIS_CACHE_MAX = 200;
const ST_NEGATIVE_CACHE_MS = 24 * 60 * 60 * 1000; // 分析失败负缓存 24h
const ST_FADE_DURATION_DEFAULT = 6; // 降级淡化时长（无分析结果时）
const ST_ABRUPT_MIX_MAX = 3;      // 骤然结尾的混音窗口上限（回声拖尾另计）
const ST_MIX_HP_HZ = 130;         // bassSwap：当前歌低切频率（抽走鼓与贝斯）
const ST_MIX_HP_FROM = 10;        // bassSwap：当前歌低切起点（近全通）
const ST_MIX_LP_START = 700;      // ST6 转活：B 侧低通扫入起点（原为死符号，见 09-26 审查 P2-1）
const ST_ECHO_BEAT_DIV = 3;       // echoOut：延迟 = 3/8 拍（BPM 同步）
const ST_ECHO_FEEDBACK = 0.45;    // echoOut：反馈量（拖尾浓度）
const ST_ECHO_LEAD = 0.4;         // echoOut：提前于结尾启动的秒数
const ST_ECHO_TAIL = 1.4;         // echoOut：结尾后保留的拖尾秒数
const ST_TAIL_BUFFER_KEY = 'stTailBufCache'; // 结尾音频缓冲缓存（echoOut 原料）
const ST_TAIL_BUFFER_MAX = 30;
const ST_INTRO_BYTES = 640 * 1024; // 头/尾片段首拉量（128k MP3 约 30s；无损音源仅 5-8s，见下方自适应扩拉）
const ST_INTRO_BYTES_MAX = 4 * 1024 * 1024; // 头片段自适应扩拉上限（约等于 30s 无损）
const ST_BPM_HEAD_MIN_SEC = 12;     // 解码后有效音频低于此秒数则触发扩拉（节拍自相关需要足够窗口）
const ST_BPM_HEAD_TARGET_SEC = 30;  // 扩拉目标时长
const ST_RATE_ADJ_MIN = 0.97;     // 轻节拍对齐下限
const ST_RATE_ADJ_MAX = 1.03;     // 轻节拍对齐上限
const ST_BPM_ALIGN_CONF = 0.6;    // 轻对齐/拍点启动要求的高置信阈值
const ST_BPM_CONF_MIN = 0.45;     // BPM 结果入库的最低置信
const ST_TAIL_SILENCE_CUT = 0.8;  // 尾部静音 ≥ 此值 → cut
const ST_BEAT_SNAP_WINDOW = 0.8;  // 距拍点在此窗口内则等到拍点启动
/* —— 智能过渡增强（ST3）：内容/节拍对齐 —— */
const ST_TRIGGER_MARGIN = 0.6;    // 触发提前量的调度余量（吸收 timeupdate 粒度约 250ms 与分析迟到）
const ST_BAR_QUANT_MIN = 4;       // 混音窗口 ≥ 此秒数才做整小节量化（保护 abruptMix 的短窗口）
const ST_BEATS_PER_BAR = 4;       // 小节拍数（4/4）
const ST_START_OFFSET_MAX = 3;    // 下一首起播点上限：防异常相位把开头切掉过多
const ST_SILENCE_QUIET_DB = -50;  // 尾部留白实测电平 ≤ 此值才整段跳过（dBFS；数字静音记 -120）
/* —— 智能过渡增强（ST6）：调性 × 能量双维相容度 ——
   新增两类音乐语义：① 重叠期同时发声的两段（A 尾 × B 头）的调性是否相容；
   ② A 尾是否满能量骤停 / B 头是否软起。据此精修重叠时长与滤波整形。
   阈值集中于此，全部写进 [ST计划] 日志，便于用真实曲库回看标定。 */
const ST_KEY_CONF_MIN = 0.75;           // 调性置信门槛（实测标定值；该值与 pure.js 的 keyConfMin 缺省值均由单测守卫，见设计文档 §4.2.15）
const ST_HARMONIC_GOOD_MIN = 0.85;      // 相容度 ≥ 此值视为相容（不缩短、旁路 B 低通）
const ST_HARMONIC_CONFLICT_MAX = 0.55;  // 相容度 < 此值视为冲突（缩短 + 强频谱分离）
const ST_HARMONIC_MIN_OVERLAP = 2;      // 冲突时重叠时长下限（秒）
const ST_ABRUPT_MIN_OVERLAP = 3;        // A 尾满能量骤停时的重叠下限（秒）
const ST_ABRUPT_FULL_ENERGY_DB = -3;    // endFullness ≥ 此值判为"在满能量处停止"
const ST_SOFT_HEAD_DB = -12;            // startFullness ≤ 此值判为"软起/前奏轻"
const ST_MIX_LP_OPEN = 20000;           // B 侧低通"全开"频率（也用作复位值=等效旁路）
const ST_MIX_LP_MID = 12000;            // 冲突档低通终点（比中性档收得更紧，仍未全开）
const ST_RATE_ADJ_MIN_WIDE = 0.94;      // 变速放宽下限（仅高相容 + 高置信 + 差距 ≤6%）
const ST_RATE_ADJ_MAX_WIDE = 1.06;      // 变速放宽上限
const ST_HP_DUR_RATIO_GOOD = 0.65;      // 高相容：A 侧低切用时占比（与既有行为一致）
const ST_HP_DUR_RATIO_NEUTRAL = 0.50;   // 中性档：中速让路
const ST_HP_DUR_RATIO_CONFLICT = 0.35;  // 冲突档：快速让路
const ST_PROXY_BASE = 'https://cors.harmoniamusicplayer.dpdns.org/api/proxy?url='; // 自建 cors 代理（歌词代理同域）
const ST_RANGE_PROBE_URL = 'https://cdn.jsdelivr.net/npm/left-pad@1.3.0/package.json'; // Range 探测源（约 600B，jsDelivr 支持 Range，域已在 CSP 白名单）
const ST_PROXY_RANGE_KEY = 'stProxyRangeOk';   // {ok, ts}，7 天有效
const ST_PROXY_RANGE_TTL = 7 * 24 * 60 * 60 * 1000;
const ST_NEG_TTL_NOCORS = 24 * 60 * 60 * 1000; // 无 CORS/代理不可用：长负缓存
const ST_NEG_TTL_NETWORK = 60 * 60 * 1000;     // 网络临时故障：短负缓存，下首歌重试
const ST_FETCH_TIMEOUT_PROXY = 12000;          // 代理路径超时放宽
const ST_FETCH_TIMEOUT_DIRECT = 8000;
let stActive = false;           // 智能过渡淡化进行中
let stFadeTimer = null;         // 过渡淡入淡出的定时器（后台可用，替代会被挂起的 rAF）
function stFadeStart(fn) { if (!stFadeTimer) stFadeTimer = setInterval(fn, 33); } // 幂等：仅建一个
function stFadeStop() { if (stFadeTimer) { clearInterval(stFadeTimer); stFadeTimer = null; } }
let stBeatTimer = null;         // 拍点对齐延迟启动定时器
let stTriggered = false;        // 本首歌已触发过过渡（防重复）
let stAutoAdvancing = false;    // 防止 stCleanup 自动接歌与 onGaplessEnded 重复触发 playSong
let stEdgesCurrent = null;      // {leadSilenceSec, tailSilenceSec, tailFading}
let stEdgesCurrentId = null;
let stEdgesNext = null;
let stEdgesNextId = null;
let stEdgesCurrentPending = false;
let stEdgesNextPending = false;
let stBpmCurrent = null;        // {bpm, confidence, phaseSec}
let stBpmCurrentId = null;
let stBpmNext = null;
let stBpmNextId = null;
let stBpmCurrentPending = false;
let stBpmNextPending = false;
let stStrategy = null;          // 'overlap' | 'silenceMix' | 'abruptMix' | 'fade'，按歌缓存防抖动
let stStrategySongId = null;
/* ST6：调性 + 能量形态（与 edges/bpm 同源，来自同一次 stGetSongFeatures） */
let stHarmCurrent = null;       // { keyHead, keyTail, energyHead, energyTail }
let stHarmCurrentId = null;
let stHarmNext = null;
let stHarmNextId = null;
let stRateApplied = 1;          // 本次过渡对待播元素应用的速率
/* 混音台（Web Audio）：A/B 双通道，各自 gain + 低切；无 CORS 音源不接入（降级音量淡化） */
let stMixCtx = null;
let stMixASource = null, stMixAGain = null, stMixAHP = null;
let stMixBSource = null, stMixBGain = null, stMixBHP = null;
let stMixBLP = null;            // ST6：B 侧低通（由暗到亮扫入）；plan.eq.bLp === null 时保持全开
let stMixMode = 'none';         // 'none' | 'fade' | 'echo'（ended/清理路径据此分流）
let stEchoTimer = null;         // echoOut 启动定时器
let stEchoDelay = null, stEchoFB = null, stEchoHP = null; // 回声网络（用完即拆）
let stEchoCtx = null;             // 回声专用 AudioContext（随网络一起销毁）
let stEchoSrcNode = null;         // 回声缓冲源节点（cleanup 需 stop）
let stEchoTeardown = null;        // 回声自毁定时器
/* —— 后台标签页过渡兜底 ——
   BUG：智能过渡/交叉淡化均靠 rAF（或 setInterval）逐帧推进淡入淡出；页面处于后台时
   requestAnimationFrame 会被浏览器完全挂起（setInterval 也被节流到 1s/次），导致
   淡入中的新歌 audioPlayerB 长期停留在 volume≈0（静音），直到用户切回前台才恢复。
   解决方案：登记当前进行中过渡的可提前完成回调，一旦页面进入后台立即完成交接
   （切到新歌满音量继续播），避免音频被卡在静音。 */
let activeTransitionFinish = null;
function completeActiveTransitionNow() {
  if (!activeTransitionFinish) return;
  /* 智能过渡的淡入淡出已改用 setInterval 驱动（后台仍推进，不会卡静音），无需强切；
     仅交叉淡化等仍靠 rAF 的路径在后台时强制完成交接。 */
  if (stMixMode !== 'none') return;
  const f = activeTransitionFinish;
  activeTransitionFinish = null;
  try { f(); } catch (_) {}
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { completeActiveTransitionNow(); return; }
  /* 回前台：长时间挂后台再回来是最容易撞上「token 已过期」的时刻，先补一次续期判断 */
  maybeRefreshKugouToken('visible');
});
/* —— 过渡决策可观测性（P2-2）——
   把每次过渡的「计划 / 降级原因 / 相位对齐结果」写入环形缓冲，补上"只有散落 [ST诊断] 日志、
   无法回答这次为什么这样决策"的缺口。读取：控制台执行 window.__stDiag()。 */
const ST_DIAG_MAX = 20;
const stDiagRing = [];
function stDiag(entry) {
try {
stDiagRing.push(Object.assign({ at: new Date().toISOString() }, entry));
if (stDiagRing.length > ST_DIAG_MAX) stDiagRing.shift();
} catch (_) {}
}
try { window.__stDiag = function () { return stDiagRing.slice(); }; } catch (_) {}

function isSmartTransitionEnabled() {
return localStorage.getItem(SMART_TRANSITION_KEY) === 'true';
}
function stGetMixDuration() {
/* 用户可调的 overlap 时长（1-12s，localStorage 持久化） */
const v = parseInt(localStorage.getItem(SMART_TRANSITION_MIX_KEY) || '', 10);
return Number.isFinite(v) ? Math.max(ST_MIX_MIN, Math.min(ST_MIX_MAX, v)) : ST_MIX_DEFAULT;
}
function isDesktopEnv() {
/* 桌面 Electron 判定：preload 桥存在即桌面（桌面主进程已会话级注入宽松 CORS 头并关闭 webSecurity） */
try { return !!(window.harmoniaDesktop && typeof window.harmoniaDesktop === 'object'); } catch (_) { return false; }
}
function stApplySourceMediaAttrs(audioEl, source) {
/* 跨域适配：酷狗 CDN 无 CORS 头。桌面端主进程已注入宽松 CORS 头，保留 anonymous 可加载且媒体
   能安全接入 Web Audio 混音台；网页/手机带 crossorigin 会直接加载失败，必须移除。 */
if (!audioEl) return;
if (normalizeMusicSource(source) !== 'kugou') { audioEl.crossOrigin = 'anonymous'; return; }
if (isDesktopEnv()) audioEl.crossOrigin = 'anonymous';
else audioEl.removeAttribute('crossorigin');
}
const stCorsCache = new Map(); // host -> {ok}，LRU 上限 50
async function stProbeCorsCapability(url) {
try {
const host = new URL(url).host;
const cached = stCorsCache.get(host);
if (cached) {
stCorsCache.delete(host); stCorsCache.set(host, cached); // LRU touch
return cached.ok;
}
let ok = false;
try {
await fetch(url, { method: 'HEAD', mode: 'cors', cache: 'no-store', credentials: 'omit' });
ok = true;
} catch (headError) {
try {
await fetch(url, { method: 'GET', mode: 'cors', cache: 'no-store', credentials: 'omit', headers: { Range: 'bytes=0-0' } });
ok = true;
} catch (getError) { ok = false; }
}
if (stCorsCache.size >= 50) {
const oldest = stCorsCache.keys().next().value;
if (oldest) stCorsCache.delete(oldest);
}
console.info('[ST诊断] CORS探测', host, ok ? '通过' : '失败(HEAD与GET均被拒)');
stCorsCache.set(host, { ok });
return ok;
} catch (_) { return false; }
}
async function stFetchRangeBuffer(url, range, viaProxy) {
/* 按 Range 拉取片段；仅接受 206（服务器忽略 Range 返回整首时避免解码整个文件）。
   viaProxy：酷狗在网页/手机端无 CORS 头，片段经自建代理拉取（代理需转发 Range，未就绪时
   上层已先探测并降级），超时放宽到 12s 容忍代理链路。 */
const ctrl = new AbortController();
const timer = setTimeout(() => ctrl.abort(), viaProxy ? ST_FETCH_TIMEOUT_PROXY : ST_FETCH_TIMEOUT_DIRECT);
try {
const fetchUrl = HarmoniaLib.buildStFetchUrl(url, { viaProxy: !!viaProxy, proxyBase: ST_PROXY_BASE });
const res = await fetch(fetchUrl, { mode: 'cors', cache: 'no-store', credentials: 'omit', headers: { Range: range }, signal: ctrl.signal });
if (res.status !== 206) { console.warn('[ST诊断] Range响应非206(实际=' + res.status + '，服务器忽略Range或被代理剥离) → 按失败处理', viaProxy ? '(代理)' : '(直连)', range); try { if (res.body) res.body.cancel(); } catch (_) {} return null; }
const buf = await res.arrayBuffer();
return (buf && buf.byteLength > 8192) ? buf : null;
} catch (e) { console.warn('[ST诊断] Range拉取异常(超时abort或网络失败)', viaProxy ? '(代理)' : '(直连)', range, e?.name || ''); return null; } finally { clearTimeout(timer); }
}
function stMeasureLeadSilence(samples, sampleRate) {
/* 纯函数：单声道 PCM -> 开头静音时长（秒）。帧 RMS 与（峰值×2%、绝对底线）比较。 */
if (!samples || !sampleRate || sampleRate <= 0 || samples.length < sampleRate / 4) return 0;
const win = 2048, hop = 1024;
const frames = Math.floor((samples.length - win) / hop);
if (frames < 2) return 0;
const rms = new Float32Array(frames);
let peak = 0;
for (let f = 0; f < frames; f++) {
let sum = 0, pk = 0;
const off = f * hop;
for (let i = 0; i < win; i += 2) { const s = samples[off + i]; const a = Math.abs(s); sum += s * s; if (a > pk) pk = a; }
rms[f] = Math.sqrt(sum / (win / 2));
if (pk > peak) peak = pk;
}
if (peak <= 1e-4) return samples.length / sampleRate; // 整段静音
const thr = Math.max(peak * 0.02, 0.001);
let silentFrames = 0;
for (let f = 0; f < frames; f++) {
if (rms[f] < thr) silentFrames++;
else break;
}
return silentFrames * hop / sampleRate;
}
function stMeasureTail(samples, sampleRate) {
/* 纯函数：单声道 PCM -> {silenceSec, fading, silenceDb}。
   从尾部倒扫静音帧得 silenceSec；fading = 尾部内容段（去静音后）后半能量 < 前半 70% 且末帧低于峰值 30%；
   silenceDb = 留白段实测电平（dBFS，数字静音记 -120）——供「留白能否整段跳过」判定，
   因为「峰值 2%」的相对阈值会把很轻的真实尾奏也算成静音。 */
const result = { silenceSec: 0, fading: false, silenceDb: null };
if (!samples || !sampleRate || sampleRate <= 0 || samples.length < sampleRate / 4) return result;
const win = 2048, hop = 1024;
const frames = Math.floor((samples.length - win) / hop);
if (frames < 2) return result;
const rms = new Float32Array(frames);
let peak = 0;
for (let f = 0; f < frames; f++) {
let sum = 0, pk = 0;
const off = f * hop;
for (let i = 0; i < win; i += 2) { const s = samples[off + i]; const a = Math.abs(s); sum += s * s; if (a > pk) pk = a; }
rms[f] = Math.sqrt(sum / (win / 2));
if (pk > peak) peak = pk;
}
if (peak <= 1e-4) { result.silenceSec = samples.length / sampleRate; result.silenceDb = -120; return result; } // 整段静音
const thr = Math.max(peak * 0.02, 0.001);
let silentTail = 0;
for (let f = frames - 1; f >= 0; f--) {
if (rms[f] < thr) silentTail++;
else break;
}
result.silenceSec = silentTail * hop / sampleRate;
/* 留白段实测电平：留白帧的 RMS 均方根 → dBFS（全 0 记 -120，即数字静音） */
if (silentTail > 0) {
let eSum = 0;
for (let f = frames - silentTail; f < frames; f++) eSum += rms[f] * rms[f];
const eRms = Math.sqrt(eSum / silentTail);
result.silenceDb = eRms > 1e-6 ? Math.round(20 * Math.log10(eRms) * 10) / 10 : -120;
}
/* 淡出判定：尾部静音前的最后 3s 内容，后半均值显著低于前半且末帧已很轻 */
const lastContent = frames - 1 - silentTail;
const secFrames = Math.round(sampleRate / hop);
const windowFrames = Math.min(3 * secFrames, lastContent + 1);
if (windowFrames >= 4) {
const start = lastContent - windowFrames + 1;
const half = Math.floor(windowFrames / 2);
let firstHalf = 0, secondHalf = 0;
for (let f = start; f < start + half; f++) firstHalf += rms[f];
for (let f = start + half; f <= lastContent; f++) secondHalf += rms[f];
firstHalf /= half;
secondHalf /= (windowFrames - half);
result.fading = secondHalf < firstHalf * 0.7 && rms[lastContent] < peak * 0.3;
}
return result;
}
function stDetectBpm(samples, sampleRate) {
/* 纯函数：单声道 PCM -> {bpm, confidence(0-1), phaseSec}。
   能量包络 → 正向能量通量（onset 强度）→ 自相关找周期（抛物线亚帧细化）
   → 取最短强周期防倍频误判 → 归一到 60-180 → 峰值位置估拍点相位。 */
const result = { bpm: 0, confidence: 0, phaseSec: 0 };
if (!samples || !sampleRate || sampleRate <= 0) return result;
if (samples.length < sampleRate * 4) return result; // 不足 4s 不分析
/* 降采样：高采样率整数倍抽取加速（分析无需全带宽） */
let sig = samples, sr = sampleRate;
const dec = Math.max(1, Math.floor(sampleRate / 11025));
if (dec > 1) {
const n = Math.floor(samples.length / dec);
sig = new Float32Array(n);
for (let i = 0; i < n; i++) sig[i] = samples[i * dec];
sr = sampleRate / dec;
}
const win = 1024, hop = 512;
const frames = Math.floor((sig.length - win) / hop);
if (frames < 16) return result;
const env = new Float32Array(frames);
for (let f = 0; f < frames; f++) {
let sum = 0;
const off = f * hop;
for (let i = 0; i < win; i += 4) { const s = sig[off + i]; sum += s * s; }
env[f] = Math.sqrt(sum / (win / 4));
}
/* onset 强度：正向能量通量 */
const flux = new Float32Array(frames);
let fluxMax = 0;
for (let f = 1; f < frames; f++) {
const d = env[f] - env[f - 1];
flux[f] = d > 0 ? d : 0;
if (flux[f] > fluxMax) fluxMax = flux[f];
}
if (fluxMax <= 1e-4) return result; // 静音/无动态
let fm = 0;
for (let f = 0; f < frames; f++) fm += flux[f];
fm /= frames;
let fv = 0;
for (let f = 0; f < frames; f++) { const d = flux[f] - fm; fv += d * d; }
const fstd = Math.sqrt(fv / frames);
/* 自相关找周期：lag 范围对应 BPM 60-180 */
const hopSec = hop / sr;
const minLag = Math.max(4, Math.floor(60 / 180 / hopSec));
const maxLag = Math.min(frames - 4, Math.ceil(60 / 60 / hopSec));
if (maxLag <= minLag) return result;
const scores = new Float32Array(maxLag + 1);
let bestLag = -1, bestScore = 0;
for (let lag = minLag; lag <= maxLag; lag++) {
let s = 0;
for (let f = 0; f + lag < frames; f++) s += (flux[f] - fm) * (flux[f + lag] - fm);
scores[lag] = s;
if (s > bestScore) { bestScore = s; bestLag = lag; }
}
if (bestLag < 0 || bestScore <= 0) return result;
/* 置信度：归一化自相关峰 */
let s0 = 0;
for (let f = 0; f < frames; f++) { const d = flux[f] - fm; s0 += d * d; }
result.confidence = s0 > 0 ? Math.max(0, Math.min(1, bestScore / s0)) : 0;
/* onset 峰（局部极大 + 最小间隔）：阈值宜低，保证弱拍也入选（漏拍会把间隔翻倍）；
   杂峰/漏峰由后续间隔中位数 + 自相关主峰对齐兑底 */
const thr = Math.max(fluxMax * 0.25, fm + fstd * 0.5);
const minGap = Math.max(2, Math.floor(minLag * 0.6));
const peaks = [];
for (let f = 2; f < frames - 2; f++) {
if (flux[f] < thr || flux[f] < flux[f - 1] || flux[f] < flux[f + 1]) continue;
if (peaks.length && f - peaks[peaks.length - 1].f < minGap) continue;
let wsum = 0, wpos = 0;
for (let k = -2; k <= 2; k++) {
const fk = f + k;
if (fk < 0 || fk >= frames || flux[fk] <= 0) continue;
wsum += flux[fk]; wpos += flux[fk] * fk;
}
peaks.push({ f, pos: wsum > 0 ? wpos / wsum : f });
}
/* 峰位采样级精化：onset 尖峰仅 1 帧宽且粗峰受包络窗延迟；
   在粗峰前 2 帧~后 1 帧内扫短窗能量，取最大窗能位置回找首次越过其 25% 的点即 onset */
const fineWin = Math.min(512, Math.max(64, Math.floor(sr * 0.03)));
const fineStep = Math.max(8, Math.floor(hop / 32));
for (const p of peaks) {
const center = p.f * hop;
const sLo = Math.max(0, center - 2 * hop - fineWin);
const sHi = Math.min(sig.length - fineWin, center + hop);
if (sHi <= sLo) continue;
let bestS = sLo, maxE = -1;
for (let s = sLo; s <= sHi; s += fineStep) {
let e = 0;
for (let k = 0; k < fineWin; k += 2) { const a = sig[s + k]; e += a * a; }
if (e > maxE) { maxE = e; bestS = s; }
}
if (maxE <= 0) continue;
/* 从最大位置向前回找首次低于 25% 峰值处，其下一步即能量起始（偏置固定，不影响间隔/网格一致性） */
const eThr = maxE * 0.25;
let onsetS = bestS;
for (let s = bestS - fineStep; s >= sLo; s -= fineStep) {
let e = 0;
for (let k = 0; k < fineWin; k += 2) { const a = sig[s + k]; e += a * a; }
if (e < eThr) break;
onsetS = s;
}
p.pos = onsetS / hop; // 保持帧单位（pos*hopSec = 秒）
}
/* 周期：相邻峰间隔中位数（比自相关 lag 量化精度高一个量级，且系统性延迟在差值中抵消） */
const lagFrames = bestLag;
let periodFrames = lagFrames;
let periodSec = lagFrames * hopSec;
if (peaks.length >= 4) {
const ivs = [];
for (let p = 1; p < peaks.length; p++) {
const d = peaks[p].pos - peaks[p - 1].pos;
if (d >= minGap && d <= frames) ivs.push(d);
}
if (ivs.length >= 3) {
ivs.sort((a, b) => a - b);
const med = ivs[Math.floor(ivs.length / 2)];
/* 间隔序列可能整体呈倍频（漏峰）或半频（杂峰），对齐到自相关主峰附近 */
let m = med;
while (m < lagFrames * 0.6) m *= 2;
while (m > lagFrames * 1.66) m /= 2;
periodFrames = m;
periodSec = m * hopSec;
}
}
let bpm = 60 / periodSec;
while (bpm < 60) bpm *= 2;
while (bpm > 180) bpm /= 2;
result.bpm = Math.round(bpm * 10) / 10;
/* 拍点相位：采样级峰位模周期取中位数（能量上升点即 onset，无包络窗延迟） */
const phases = peaks.map(p => (p.pos * hopSec) % periodSec);
if (phases.length >= 2) {
phases.sort((x, y) => x - y);
result.phaseSec = phases[Math.floor(phases.length / 2)];
}
return result;
}
function stTrimAnalysisCache(cache) {
const keys = Object.keys(cache);
if (keys.length <= ST_ANALYSIS_CACHE_MAX) return;
keys.sort((a, b) => (cache[a].ts || 0) - (cache[b].ts || 0));
for (let i = 0; i < keys.length - ST_ANALYSIS_CACHE_MAX; i++) delete cache[keys[i]];
}
function stLoadAnalysisCache() {
try {
const raw = JSON.parse(localStorage.getItem(ST_ANALYSIS_CACHE_KEY) || '{}');
return (raw && typeof raw === 'object') ? raw : {};
} catch (_) { return {}; }
}
function stSaveAnalysisCache(cache) {
try { localStorage.setItem(ST_ANALYSIS_CACHE_KEY, JSON.stringify(cache)); } catch (_) {}
}
const stAnalysisInflight = new Map(); // 歌曲 key -> Promise，同一首歌的并发分析去重
const stNegLogged = new Set();        // 已告警过"负缓存生效"的歌 key，防止每次 timeupdate 刷屏
const stTailBuffers = new Map(); // 歌曲 key -> {mono, sampleRate}，echoOut 结尾原料（内存缓存）
function stCacheTailBuffer(key, tb) {
if (!tb || !tb.mono || !tb.mono.length) return;
stTailBuffers.set(key, tb);
if (stTailBuffers.size > ST_TAIL_BUFFER_MAX) {
const oldest = stTailBuffers.keys().next().value;
if (oldest) stTailBuffers.delete(oldest);
}
}
function stGetTailBufferForSong(song) {
if (!song || !song.id) return null;
return stTailBuffers.get((song.source || '') + ':' + song.id) || null;
}
function stKnownCorsOk(url) {
/* 同步查询域名 CORS 探测记忆（未探测过返回 false） */
try { const c = stCorsCache.get(new URL(url).host); return !!(c && c.ok); } catch (_) { return false; }
}
function stPreloadCorsSafe() {
/* B 已入图时的安全判定：无 CORS 的 B 源在图内必然静音，故需判定安全后才混音。
   代理通路（音频经自有 CORS 代理，带 ACAO:*）等同安全——但 stKnownCorsOk 是按【原始 host】
   的记忆，酷狗在代理前探测必为 false，只看它会把预加载成功的代理通路误判为不安全而取消过渡。
   gaplessPreloadUrl 始终存原始地址，所以代理信号只能取自 B 的 dataset，不要对它再探测。 */
if (audioPlayerB.dataset.spatial3dProxied === 'true') return true;
return stKnownCorsOk(gaplessPreloadUrl);
}
async function stProbeProxyRangeSupport() {
/* 代理 Range 转发能力探测（7 天缓存）：206+100B 判定支持；200+全量/网络失败 → 不支持。
   不支持时酷狗分析优雅降级为音量淡化，不影响播放本身。 */
let cached = null;
try { cached = safeJsonParse(localStorage.getItem(ST_PROXY_RANGE_KEY) || 'null', null); } catch (_) {}
if (cached && typeof cached.ok === 'boolean' && cached.ts && Date.now() - cached.ts < ST_PROXY_RANGE_TTL) return cached.ok;
let ok = false;
try {
const res = await fetch(HarmoniaLib.buildStFetchUrl(ST_RANGE_PROBE_URL, { viaProxy: true, proxyBase: ST_PROXY_BASE }), { headers: { Range: 'bytes=0-99' }, cache: 'no-store', credentials: 'omit' });
const buf = await res.arrayBuffer();
ok = HarmoniaLib.isProxyRangeProbeOk(res.status, buf.byteLength);
} catch (_) { ok = false; }
try { localStorage.setItem(ST_PROXY_RANGE_KEY, JSON.stringify({ ok, ts: Date.now() })); } catch (_) {}
console.info('[ST诊断] 代理Range能力探测:', ok ? '支持(206转发)' : '不支持(全量回源/不可用) → 酷狗分析降级音量淡化');
return ok;
}
function stSetBLevel(v) {
/* B 通道响度：元素 volume 与混音台 gain 双写（图接入后 volume 被旁路，gain 生效） */
try { audioPlayerB.volume = v; } catch (_) {}
if (stMixBGain && stMixCtx) { try { stMixBGain.gain.setTargetAtTime(v, stMixCtx.currentTime, 0.02); } catch (_) {} }
}
function stSetALevel(v) {
/* A 通道响度：元素 volume 与混音台 gain 双写。3D 丽音/EQ attach 后 audioPlayer 被
   stMixAGain 接管（元素 volume 旁路），单写 volume 无效 → 过渡 A 侧淡化必须走此双写 */
try { audioPlayer.volume = v; } catch (_) {}
if (stMixAGain && stMixCtx) { try { stMixAGain.gain.setTargetAtTime(v, stMixCtx.currentTime, 0.02); } catch (_) {} }
}
const stElementSources = new WeakMap(); // HTMLMediaElement -> MediaElementAudioSourceNode；全应用每元素仅允许建一次
function ensureSharedAudioCtx() {
/* EQ 与智能过渡共用唯一 AudioContext：eqAudioContext 已存在则复用，否则建入 stMixCtx */
try {
const AC = window.AudioContext || window.webkitAudioContext;
if (!AC) return null;
if (eqAudioContext) return eqAudioContext;
if (!stMixCtx) stMixCtx = new AC();
return stMixCtx;
} catch (_) { return null; }
}
function acquireElementSource(el, ctx) {
/* 每元素 MediaElementSource 单实例：谁先需要谁建，后续方复用（二次 create 会抛错） */
if (!el || !ctx) return null;
let src = stElementSources.get(el);
if (!src) { try { src = ctx.createMediaElementSource(el); } catch (_) { return null; } stElementSources.set(el, src); }
return src;
}
function applyMasterVolumeValue() { return volumeSlider ? parseFloat(volumeSlider.value) : 0.7; }
function applyMasterVolume(v) {
/* 音量统一入口：A 入图后元素 volume 被旁路，必须双写元素与混音台增益 */
const vol = (typeof v === 'number' && isFinite(v)) ? v : applyMasterVolumeValue();
try { audioPlayer.volume = vol; } catch (_) {}
try { if (stMixAGain && stMixCtx) stMixAGain.gain.setTargetAtTime(vol, stMixCtx.currentTime, 0.02); } catch (_) {}
}
function stMixerGraphOk() {
/* A 通道可入图判定：混音台自建 A 链或 EQ 图任一就绪（不再强制要求开 EQ） */
return !!(stMixAGain && stMixAHP) || !!(eqGraphInitialized && eqOutputNode);
}
function _stSelfAttachSafe(url, el = audioPlayer) {
/* 自建链入图安全判定：桌面放行；非桌面只在「已启用 3D 丽音」或「该元素已挂图」且地址 CORS 安全时放行。
   必须按元素判定（el 默认 audioPlayer）：B 通道元素是 audioPlayerB，若也查 has(audioPlayer)，
   A 一旦挂图就会让无 CORS 的 B 源被误判为安全 → 挂图后永久 taint 静音。 */
const target = el || audioPlayer;
const allowed = isDesktopEnv() || spatial3dEnabled() || stElementSources.has(target);
return allowed && (!url || !isCrossOriginUrl(url) || stKnownCorsOk(url));
}
function stEnsureMixer() {
/* 建混音台：A/B 双通道各自 gain + 低切。
   A 通道：EQ 图存在则从 eqOutputNode 接入（EQ 优先路径）；否则仅桌面经 _stSelfAttachSafe
   判定通过时自建 srcA→stMixAGain→stMixAHP→destination（网页/手机回落等功率音量淡化）。
   B 通道：同样仅桌面安全时创建。EQ 路径维持现状（用户主动开启+probe 自动关闭）。 */
try {
if (!ensureSharedAudioCtx()) return { aRouted: false, bReady: false };
if (stMixCtx.state === 'suspended') stMixCtx.resume().catch(() => {});
let aRouted = false;
if (eqGraphInitialized && eqOutputNode) {
if (!stMixAGain) {
stMixAGain = stMixCtx.createGain();
stMixAHP = stMixCtx.createBiquadFilter();
stMixAHP.type = 'highpass'; stMixAHP.frequency.value = 10; stMixAHP.Q.value = 0.7;
stMixAGain.connect(stMixAHP); stMixAHP.connect(ensureSpatial3dSegment() || stMixCtx.destination);
stMixAGain.gain.value = applyMasterVolumeValue();
try { eqOutputNode.disconnect(); } catch (_) {}
eqOutputNode.connect(stMixAGain);
}
aRouted = true;
} else {
const url = audioPlayer.currentSrc || audioPlayer.src || '';
const aSafe = _stSelfAttachSafe(url, audioPlayer);
if (aSafe && !stMixAGain) {
const srcA = acquireElementSource(audioPlayer, stMixCtx);
if (srcA) {
stMixAGain = stMixCtx.createGain();
stMixAHP = stMixCtx.createBiquadFilter();
stMixAHP.type = 'highpass'; stMixAHP.frequency.value = 10; stMixAHP.Q.value = 0.7;
try { srcA.disconnect(); } catch (_) {}
srcA.connect(stMixAGain); stMixAGain.connect(stMixAHP); stMixAHP.connect(ensureSpatial3dSegment() || stMixCtx.destination);
stMixAGain.gain.value = applyMasterVolumeValue();
}
}
aRouted = !!stMixAGain;
}
let bReady = false;
const bUrl = gaplessPreloadUrl || audioPlayerB.currentSrc || audioPlayerB.src || '';
const bSafe = _stSelfAttachSafe(bUrl, audioPlayerB);
if (bSafe && !stMixBGain) {
try {
stMixBSource = acquireElementSource(audioPlayerB, stMixCtx);
if (stMixBSource) {
stMixBGain = stMixCtx.createGain();
stMixBHP = stMixCtx.createBiquadFilter();
stMixBHP.type = 'highpass'; stMixBHP.frequency.value = 15; stMixBHP.Q.value = 0.7;
/* ST6：B 侧低通与 HP 串联，默认全开（等效旁路）。⚠️ 低通"打开"是频率由低到高
   （700 → 20000）；写成 → 15 会把 B 逐渐闷死至静音，是错误方向。 */
stMixBLP = stMixCtx.createBiquadFilter();
stMixBLP.type = 'lowpass'; stMixBLP.frequency.value = ST_MIX_LP_OPEN; stMixBLP.Q.value = 0.7;
stMixBSource.connect(stMixBGain);
stMixBGain.connect(stMixBHP); stMixBHP.connect(stMixBLP); stMixBLP.connect(ensureSpatial3dSegment() || stMixCtx.destination);
stMixBGain.gain.value = 0;
bReady = true;
} else { stMixBGain = null; stMixBHP = null; stMixBLP = null; }
} catch (_) { stMixBSource = null; stMixBGain = null; stMixBHP = null; stMixBLP = null; bReady = false; }
} else { bReady = !!stMixBSource; }
applySpatial3dDelay();
return { aRouted, bReady };
} catch (_) { return { aRouted: false, bReady: false }; }
}
let stEchoOut = null;
function stDismantleEcho() {
/* 拆除回声网络（不停混音台本身） */
if (stEchoTeardown) { clearTimeout(stEchoTeardown); stEchoTeardown = null; }
stFadeStop();
try { if (stEchoSrcNode) stEchoSrcNode.stop(); } catch (_) {}
try { if (stEchoOut) stEchoOut.disconnect(); } catch (_) {}
try { if (stEchoDelay) stEchoDelay.disconnect(); } catch (_) {}
try { if (stEchoFB) stEchoFB.disconnect(); } catch (_) {}
try { if (stEchoHP) stEchoHP.disconnect(); } catch (_) {}
stEchoSrcNode = null; stEchoDelay = null; stEchoFB = null; stEchoHP = null; stEchoOut = null;
}
function stChooseEffect(edges, graphOk) {
/* 纯函数主体抽至 HarmoniaLib.chooseTransitionEffect（Node 可测，见 smart-transition-pure.test.js） */
return HarmoniaLib.chooseTransitionEffect(edges, graphOk, ST_TAIL_SILENCE_CUT);
}
function stDetectKeyOf(mono, sampleRate) {
/* ST6：chroma → 调性。任一步失败返回 null（调用方据此走中性分支，不缩短重叠）。
   纯计算，无网络请求；只消费已解码的 PCM。

   护栏有两层（见设计文档 §4.2.15）：
   ① **复音证据**（主力）：以最低显著谱峰为参照，统计偏离整数倍的谱峰数——
      单一基频（含 40 次谐波的单音）恒为 0，真实和声 ≥1。无证据时 fail-closed 返回无效。
      为什么必需：单音与调性剖面能相关到 0.79~0.83（谐波恰好符合某调音级分布），
      且其聚合熵不低（C2 40 谐波实测 entropy 0.967），故熵折扣单独无法拒绝它。
      且一个音高不是"调性"——E 既属 C 大调（三音，协和）也属 E 大调，
      用 Camelot 轮按"调"比较单音必然给出错误相容度（实测 E pedal vs C 大调被判冲突）。
   ② **熵折扣**（辅助，minEntropy 0.85）：压低音级分布异常集中的素材。 */
try {
const ch = HarmoniaLib.computeChroma(mono, sampleRate, {});
if (!ch || !ch.ok || !ch.chroma) return null;
const evidence = (typeof HarmoniaLib.computeHarmonyEvidence === 'function')
? HarmoniaLib.computeHarmonyEvidence(mono, sampleRate, {})
: null;
const k = HarmoniaLib.detectKey(ch.chroma, { harmonyEvidence: evidence });
return (k && k.tonic !== null && k.tonic !== undefined) ? k : null;
} catch (_) { return null; }
}
async function stDecodeToMono(buf) {
/* ArrayBuffer -> {mono: Float32Array, sampleRate}，失败返回 null */
try {
const AudioContextClass = window.AudioContext || window.webkitAudioContext;
if (!AudioContextClass) return null;
const ctx = new AudioContextClass();
let audioBuf = null;
try { audioBuf = await ctx.decodeAudioData(buf); } finally { try { ctx.close(); } catch (_) {} }
if (!audioBuf) return null;
const ch0 = audioBuf.getChannelData(0);
let mono = ch0;
if (audioBuf.numberOfChannels > 1) {
mono = new Float32Array(ch0.length);
const ch1 = audioBuf.getChannelData(1);
for (let i = 0; i < mono.length; i++) mono[i] = (ch0[i] + ch1[i]) * 0.5;
}
return { mono, sampleRate: audioBuf.sampleRate };
} catch (_) { return null; }
}
async function stGetSongFeatures(song, url) {
/* 分析一首歌的首尾特征 + BPM + 响度（同一缓存条目，一次拉取两类片段）。
   通路选择：桌面直连（跨域已放行）；网页/手机 + 酷狗 → 代理；其余直连。
   负缓存分级：noCors（直连探测失败/代理不可用，24h）与 networkFail（拉取/解码失败，1h）。 */
if (!song || !song.id || !url) return null;
const viaProxy = !isDesktopEnv() && normalizeMusicSource(song.source) === 'kugou';
const key = (song.source || '') + ':' + song.id;
const cache = stLoadAnalysisCache();
const hit = cache[key];
const hitUseful = !!hit && (((hit.edges && hit.edges.tailOk) || hit.tailBuf || typeof hit.loudnessDb === 'number') || !!(hit.bpm && hit.bpm.bpm > 0) || !!(hit.keyHead && hit.keyHead.tonic !== null) || !!(hit.energyTail && hit.energyTail.ok));
if (hitUseful) { console.info('[ST诊断] 命中分析正缓存', key, viaProxy ? '(proxy)' : '(direct)'); return hit; }
if (hit && hit.neg && hit.ts && Date.now() - hit.ts < (hit.neg === 'noCors' ? ST_NEG_TTL_NOCORS : ST_NEG_TTL_NETWORK)) { if (!stNegLogged.has(key)) { stNegLogged.add(key); console.warn('[ST诊断] 负缓存生效(' + hit.neg + ')，跳过重复分析 — 清除 localStorage 的 ' + ST_ANALYSIS_CACHE_KEY + ' 可强制重试', key); } return null; }
const pending = stAnalysisInflight.get(key);
if (pending) return pending; // 并发去重：edges/bpm 多个调用方共享同一首歌的拉取与解码
const task = stRunSongAnalysis(url, viaProxy);
stAnalysisInflight.set(key, task);
let entry;
try { entry = await task; } finally { stAnalysisInflight.delete(key); }
const fresh = stLoadAnalysisCache();
if (entry.negReason) fresh[key] = { neg: entry.negReason, ts: Date.now() };
else fresh[key] = { edges: entry.edges, bpm: entry.bpm, loudnessDb: entry.loudnessDb, fetchVia: entry.fetchVia, ts: Date.now(), keyHead: entry.keyHead || null, keyTail: entry.keyTail || null, energyHead: entry.energyHead || null, energyTail: entry.energyTail || null };
stTrimAnalysisCache(fresh);
stSaveAnalysisCache(fresh);
if (entry.tailBuf) stCacheTailBuffer(key, entry.tailBuf); // AudioBuffer 不进 localStorage
const _stOkEntry = !!((entry.bpm && entry.bpm.bpm > 0) || entry.tailBuf || (entry.edges && entry.edges.tailOk) || typeof entry.loudnessDb === 'number' || (entry.keyHead && entry.keyHead.tonic !== null) || (entry.energyTail && entry.energyTail.ok));
if (!_stOkEntry && !entry.negReason) console.warn('[ST诊断] 分析结果全部落空且无失败归因 → 不写正缓存', key);
return _stOkEntry ? fresh[key] : null;
}
async function stRunSongAnalysis(url, viaProxy) {
/* 实际拉取头尾片段并分析；全部失败返回空结果（由调用方写负缓存）。
   尾部解码结果以 AudioBuffer 形式留存（tailBuf），供 echoOut 回声收尾使用。 */
if (viaProxy) {
const proxyOk = await stProbeProxyRangeSupport();
if (!proxyOk) return { edges: null, bpm: null, tailBuf: null, loudnessDb: null, negReason: 'noCors', fetchVia: 'proxy-unavailable' };
} else {
const corsOk = await stProbeCorsCapability(url);
if (!corsOk) { console.warn('[ST诊断] CORS探测未通过 → 不分析并写noCors负缓存', (() => { try { return new URL(url).host; } catch (_) { return url.slice(0, 60); } })()); return { edges: null, bpm: null, tailBuf: null, loudnessDb: null, negReason: 'noCors', fetchVia: 'direct' }; }
}
try {
let headBuf = await stFetchRangeBuffer(url, 'bytes=0-' + (ST_INTRO_BYTES - 1), viaProxy);
const _headBytes = headBuf ? headBuf.byteLength : 0; // decodeAudioData 会 detach 缓冲：码率换算必须用解码前的字节数
let _headPrefix = headBuf ? new Uint8Array(headBuf.slice(0, 128)) : null; // 解码前拷贝嗅探前缀（detach 规避）
if (_headPrefix && typeof stSniffContainer === 'function') console.info('[ST诊断] 容器识别: ' + stSniffContainer(_headPrefix));
let _headRaw = headBuf ? headBuf.slice(0) : null; // 整头原始字节副本：FLAC 连续流修复用（detach 规避）
let head = headBuf ? await stDecodeToMono(headBuf) : null;
/* 自适应扩拉：无损(flac/m4a)码率高，640KB 仅解出数秒，低于节拍检测窗口；
   按首次解码实测码率换算出 30s 所需字节，再以 Range 补拉一次（MP3 场景不触发） */
if (head && headBuf) {
const headSec = head.mono.length / head.sampleRate;
if (headSec < ST_BPM_HEAD_MIN_SEC && _headBytes > 0 && ST_INTRO_BYTES_MAX > _headBytes) {
const bytesPerSec = _headBytes / Math.max(headSec, 1);
const need = Math.min(ST_INTRO_BYTES_MAX, Math.max(ST_INTRO_BYTES, Math.ceil(bytesPerSec * ST_BPM_HEAD_TARGET_SEC)));
console.info('[ST诊断] 头片段仅 ' + (Math.round(headSec * 10) / 10) + 's(<' + ST_BPM_HEAD_MIN_SEC + ')，按实测码率扩拉至 ' + Math.round(need / 1024) + 'KB');
const bigBuf = await stFetchRangeBuffer(url, 'bytes=0-' + (need - 1), viaProxy);
if (bigBuf) {
_headRaw = bigBuf.slice(0); // 保留最完整头部字节副本（decode 会 detach 原件）
const bigHead = await stDecodeToMono(bigBuf);
if (bigHead && bigHead.mono.length > head.mono.length) { headBuf = bigBuf; head = bigHead; }
}
}
}
const tailBytes = Math.round(ST_INTRO_BYTES * 1.5); // 略放大：结尾缓冲需覆盖倍速播放下的回声原料
const tailBufRaw = await stFetchRangeBuffer(url, 'bytes=-' + tailBytes, viaProxy);
const _tailBytes = tailBufRaw ? tailBufRaw.byteLength : 0; // decodeAudioData 会 detach 缓冲，须提前取字节数
const _tailCopy = tailBufRaw ? tailBufRaw.slice(0) : null; // 修复用副本：decode 会 detach 原始缓冲，不拷贝则修复拿到的是空缓冲
let tail = tailBufRaw ? await stDecodeToMono(tailBufRaw) : null;
if (tailBufRaw && !tail && typeof stTryRepairTail === 'function' && (_headRaw || _headPrefix)) {
const repairedBuf = stTryRepairTail(_tailCopy, _headRaw, _headPrefix);
if (repairedBuf) {
const repaired = await stDecodeToMono(repairedBuf);
if (repaired && repaired.mono.length / repaired.sampleRate > 1) {
tail = repaired;
console.info('[ST诊断] 尾段连续流修复成功，解出 ' + (Math.round(repaired.mono.length / repaired.sampleRate * 10) / 10) + 's');
} else console.info('[ST诊断] 尾段连续流二次解码仍未产出有效音频 → 维持降级');
} else console.info('[ST诊断] 未识别到可修复容器(FLAC 头缺失或空缓冲)，跳过尾段修复');
}
if (tailBufRaw && !tail) console.warn('[ST诊断] 尾部片段解码失败(' + _tailBytes + '字节已正常拉取；FLAC/M4A 容器音源修复未成功，维持淡化降级)');
if (!head && !tail) { console.warn('[ST诊断] 头尾片段均拉取/解码失败 → 写networkFail负缓存(1h)'); return { edges: null, bpm: null, tailBuf: null, loudnessDb: null, negReason: 'networkFail', fetchVia: viaProxy ? 'proxy' : 'direct' }; }
const loudnessDb = head ? HarmoniaLib.measureLoudnessDbfs(head.mono, head.sampleRate) : null;
const tailMeasure = tail ? stMeasureTail(tail.mono, tail.sampleRate) : null;
const edges = {
leadSilenceSec: head ? stMeasureLeadSilence(head.mono, head.sampleRate) : 0,
tailSilenceSec: tailMeasure ? tailMeasure.silenceSec : 0,
tailSilenceDb: (tailMeasure && typeof tailMeasure.silenceDb === 'number') ? tailMeasure.silenceDb : null,
tailFading: tailMeasure ? tailMeasure.fading : false,
tailOk: !!tailMeasure // 尾部片段是否分析成功（部分 CDN 不支持后缀 Range，失败时不可误判骤然结尾）
};
let bpm = null;
if (head) {
const r = stDetectBpm(head.mono, head.sampleRate);
console.info('[ST诊断] stDetectBpm输出 bpm=' + r.bpm + ' 置信=' + (Math.round(r.confidence * 1000) / 1000));
if (r.bpm && r.confidence >= ST_BPM_CONF_MIN) bpm = r;
}
/* ST6：调性 × 能量双维相容度所需的音乐语义特征——全部复用上面已解码的 PCM，
   不新增任何网络请求（分析预算仍为头/尾各 ≈30s）。任一项失败为 null，调用方走中性分支。 */
const keyHead = head ? stDetectKeyOf(head.mono, head.sampleRate) : null;
const keyTail = tail ? stDetectKeyOf(tail.mono, tail.sampleRate) : null;
const energyHead = head ? HarmoniaLib.computeEnergyShape(head.mono, head.sampleRate, {}) : null;
const energyTail = tail ? HarmoniaLib.computeEnergyShape(tail.mono, tail.sampleRate, {}) : null;
if (keyTail) console.info('[ST诊断] 调性(A尾) tonic=' + keyTail.tonic + ' mode=' + keyTail.mode + ' 置信=' + keyTail.confidence);
if (keyHead) console.info('[ST诊断] 调性(B头) tonic=' + keyHead.tonic + ' mode=' + keyHead.mode + ' 置信=' + keyHead.confidence);
if (energyTail && energyTail.ok) console.info('[ST诊断] 能量(A尾) trend=' + energyTail.trend + ' endFullness=' + energyTail.endFullness);
return { edges, bpm, tailBuf: tail ? stSliceTailForEcho(tail.mono, tail.sampleRate) : null, loudnessDb, fetchVia: viaProxy ? 'proxy' : 'direct', keyHead, keyTail, energyHead, energyTail };
} catch (e) {
console.warn('[SmartTransition] 歌曲分析失败:', e?.message || e);
return { edges: null, bpm: null, tailBuf: null, loudnessDb: null, negReason: 'networkFail', fetchVia: viaProxy ? 'proxy' : 'direct' };
}
}
function stSliceTailForEcho(mono, sampleRate) {
/* 只保留尾部最后 2.5s（回声原料），避免整段尾部 PCM 占用内存 */
const keep = Math.min(mono.length, Math.ceil(sampleRate * 2.5));
return { mono: new Float32Array(mono.subarray(mono.length - keep)), sampleRate };
}
function stEnsureCurrentEdges() {
if (stEdgesCurrentPending) return;
if (stEdgesCurrentId === currentPlayingId) return; // 只按 id 判断：结果可能为 null（无 BPM/无 CORS），也需去重
const url = audioPlayer.currentSrc || audioPlayer.src;
if (!url || url === window.location.href) return;
const song = currentSongData;
if (!song || song.id !== currentPlayingId) return;
stEdgesCurrentPending = true;
stGetSongFeatures(song, url).then(r => {
stEdgesCurrentPending = false;
if (currentPlayingId !== song.id) return;
if (r && r.edges) {
stEdgesCurrent = r.edges; stEdgesCurrentId = song.id;
console.log('[SmartTransition] 当前歌尾部:', r.edges.tailOk ? ('静音 ' + r.edges.tailSilenceSec.toFixed(2) + 's ' + (r.edges.tailFading ? '淡出结尾' : '非淡出')) : '未解析(容器音源尾段不可独立解码，混音降级为淡化)');
if (r.bpm) { stBpmCurrent = r.bpm; stBpmCurrentId = song.id; }
} else { stEdgesCurrent = null; stEdgesCurrentId = song.id; } // 无 CORS 也记 id，避免重复探测
/* ST6：调性/能量与 edges/bpm 同源（同一次 stGetSongFeatures），一并交接 */
stHarmCurrent = (r && (r.keyHead || r.keyTail || (r.energyHead && r.energyHead.ok) || (r.energyTail && r.energyTail.ok)))
? { keyHead: r.keyHead || null, keyTail: r.keyTail || null, energyHead: r.energyHead || null, energyTail: r.energyTail || null }
: null;
stHarmCurrentId = song.id;
}).catch(() => { stEdgesCurrentPending = false; });
}
function stEnsureNextEdges() {
if (stEdgesNextPending) return;
if (!gaplessPreloadUrl || !gaplessPreloadedSongId) return;
if (stEdgesNextId === gaplessPreloadedSongId) return;
const song = getSongById(gaplessPreloadedSongId);
if (!song) return;
stEdgesNextPending = true;
stGetSongFeatures(song, gaplessPreloadUrl).then(r => {
stEdgesNextPending = false;
if (gaplessPreloadedSongId !== song.id) return;
stEdgesNext = (r && r.edges) ? r.edges : null;
stEdgesNextId = song.id;
if (r && r.edges) console.log('[SmartTransition] 下一首开头静音:', r.edges.leadSilenceSec.toFixed(2) + 's');
if (r && r.bpm) { stBpmNext = r.bpm; stBpmNextId = song.id; }
/* ST6：调性/能量与 edges/bpm 同源，一并交接 */
stHarmNext = (r && (r.keyHead || r.keyTail || (r.energyHead && r.energyHead.ok) || (r.energyTail && r.energyTail.ok)))
? { keyHead: r.keyHead || null, keyTail: r.keyTail || null, energyHead: r.energyHead || null, energyTail: r.energyTail || null }
: null;
stHarmNextId = song.id;
}).catch(() => { stEdgesNextPending = false; });
}
function stEnsureCurrentBpm() {
if (stBpmCurrentPending) return;
if (stBpmCurrentId === currentPlayingId) return; // 只按 id 判断：BPM 为 null（低置信）也要去重，否则每次 timeupdate 重查刷屏
const url = audioPlayer.currentSrc || audioPlayer.src;
if (!url || url === window.location.href) return;
const song = currentSongData;
if (!song || song.id !== currentPlayingId) return;
stBpmCurrentPending = true;
stGetSongFeatures(song, url).then(r => {
stBpmCurrentPending = false;
if (currentPlayingId !== song.id) return;
if (r && r.bpm) {
stBpmCurrent = r.bpm; stBpmCurrentId = song.id;
console.log('[SmartTransition] 当前歌 BPM:', r.bpm.bpm, '置信:', r.bpm.confidence.toFixed(2));
} else { stBpmCurrent = null; stBpmCurrentId = song.id; } // 无 CORS 也记 id，避免重复探测
}).catch(() => { stBpmCurrentPending = false; });
}
function stEnsureNextBpm() {
if (stBpmNextPending) return;
if (!gaplessPreloadUrl || !gaplessPreloadedSongId) return;
if (stBpmNextId === gaplessPreloadedSongId) return;
const song = getSongById(gaplessPreloadedSongId);
if (!song) return;
stBpmNextPending = true;
stGetSongFeatures(song, gaplessPreloadUrl).then(r => {
stBpmNextPending = false;
if (gaplessPreloadedSongId !== song.id) return;
stBpmNext = (r && r.bpm) ? r.bpm : null;
stBpmNextId = song.id;
if (r && r.bpm) console.log('[SmartTransition] 下一首 BPM:', r.bpm.bpm, '置信:', r.bpm.confidence.toFixed(2));
}).catch(() => { stBpmNextPending = false; });
}
function stEnsureNextPreloaded() {
try {
if (currentPlayMode === 'repeat') return;
/* 队列/顺序变化后预载可能已过期：与 crossfade 触发共用 resolveGaplessNext
   （含随机排除/自定义顺序/会话一致性），并用 preloadedOk 确保缓冲仍然指向该歌 */
const _r1 = resolveGaplessNext();
const upcomingId = _r1 ? _r1.id : null;
if (!upcomingId) return;
if (_r1 && _r1.preloadedOk && gaplessPreloadedSongId === upcomingId && gaplessPreloadUrl && audioPlayerB.src) return;
const upcomingSong = getSongById(upcomingId);
if (upcomingSong) preloadNextSongForGapless(upcomingSong);
} catch (_) {}
}
function stCleanup(options = {}) {
/* 中止过渡：停 rAF/拍点延迟/回声网络、恢复增益与滤波、清空 B 播放器与标志 */
stFadeStop();
stAbortLoudnessRelease();
if (stBeatTimer) { clearTimeout(stBeatTimer); stBeatTimer = null; }
try {
if (eqGraphInitialized && eqOutputNode && eqAudioContext) {
const now = eqAudioContext.currentTime;
eqOutputNode.gain.cancelScheduledValues(now);
eqOutputNode.gain.setValueAtTime(1, now);
}
} catch (_) {}
stDismantleEcho();
try {
if (stMixCtx && stMixCtx.state === 'running') {
const nowM = stMixCtx.currentTime;
if (stMixAGain) { stMixAGain.gain.cancelScheduledValues(nowM); stMixAGain.gain.setValueAtTime(applyMasterVolumeValue(), nowM); }
if (stMixAHP) { stMixAHP.frequency.cancelScheduledValues(nowM); stMixAHP.frequency.setValueAtTime(ST_MIX_HP_FROM, nowM); }
if (stMixBGain) { stMixBGain.gain.cancelScheduledValues(nowM); stMixBGain.gain.setValueAtTime(0, nowM); }
if (stMixBHP) { stMixBHP.frequency.cancelScheduledValues(nowM); stMixBHP.frequency.setValueAtTime(15, nowM); }
if (stMixBLP) { stMixBLP.frequency.cancelScheduledValues(nowM); stMixBLP.frequency.setValueAtTime(ST_MIX_LP_OPEN, nowM); }
}
} catch (_) {}
stMixMode = 'none';
try { audioPlayerB.pause(); } catch (_) {}
if (!audioPlayerB.error) { audioPlayerB.src = ''; }
stSetBLevel(0);
audioPlayerB.playbackRate = 1;
try { audioPlayer.playbackRate = (typeof currentPlaybackRate !== 'undefined' && currentPlaybackRate) || 1; } catch (_) {}
try { applyMasterVolume(); } catch (_) {} // 混音中途停止时恢复音量
stActive = false;
stTriggered = false;
isCrossfading = false;
if (options.autoAdvance && audioPlayer.duration > 0 && audioPlayer.currentTime >= audioPlayer.duration - 1.5) {
const nextId = getNextSongId(currentPlayingId);
if (nextId) {
const nextSong = getSongById(nextId);
if (nextSong && !stAutoAdvancing) {
stAutoAdvancing = true;
setTimeout(() => { playSong(nextSong, true).catch(() => {}); stAutoAdvancing = false; }, 0);
}
}
}
}
function stResetTransitionState(nextSong, matchGain) {
/* 交接后的公共状态复位（原散落在 3 份 finish 中，逐字重复；
   performCrossfadeToNext.complete 无此尾段，不在收敛范围）：
   复位过渡标志、清预载句柄、把"下一首"的特征交接为"当前"、恢复响度缓释。
   不含 A/B 增益与滤波复位（那是包络职责，由各 runner 自己决定时机）。 */
stActive = false;
stTriggered = false;
isCrossfading = false;
stMixMode = 'none';
gaplessPreloadUrl = null;
gaplessPreloadedSongId = null;
/* 特征交接：下一首变当前，再下一首等待重新分析 */
stBpmCurrent = (stBpmNextId === nextSong.id) ? stBpmNext : null;
stBpmCurrentId = nextSong.id;
stBpmNext = null;
stBpmNextId = null;
stEdgesCurrent = (stEdgesNextId === nextSong.id) ? stEdgesNext : null;
stEdgesCurrentId = nextSong.id;
stEdgesNext = null;
stEdgesNextId = null;
stStrategy = null;
stStrategySongId = null;
stRateApplied = 1;
stStartLoudnessRelease(matchGain);
}
function stHandoff(opts) {
/* 唯一交接实现（替代原先 4 份复制的 finish 公共段）。
   与既有行为等价的差异只有一处【本方案的止血点】：
   交接后不再清空 audioPlayerB.src —— 保留 B 已缓冲的数据，供同 URL 复用，
   避免 A 重新发起请求并重新缓冲（这正是换歌瞬间卡顿的机制性根因）。
   B 仍会被 pause 且音量归零，不会串音。

   ⚠️ 两个调用方须知（Task 3 评审结论）：
   ① 返回值仅作**诊断信息**，四个调用点都不消费它——降级动作已在内部完成
      （B 出错时本函数自己调 stCleanup 并提前 return）。**不要在调用点依赖它决定流程。**
   ② "不清空 B" 是**有条件的**：B 出错分支会先调 stCleanup 再提前 return，而 stCleanup
      自己的清理带 `if (!audioPlayerB.error)` 守卫 —— 即在**这条路径上 B.src 不会被清**，
      出错时 B 保留的是失效/过期的 src。无论哪种情况，**交接后都不得假设 B.src 有有效值**，
      一切对 B 是否可用的判断都必须继续走 gaplessPreloadUrl / preloadedOk 守卫。
   返回 true = 已交接；false = B 已出错，已转为 stCleanup 降级（仅供诊断）。 */
const o = opts || {};
const nextSong = o.nextSong;
if (!nextSong) return false;
const matchGain = (typeof o.matchGain === 'number' && isFinite(o.matchGain)) ? o.matchGain : 1;
const targetVol = (typeof o.targetVol === 'number' && isFinite(o.targetVol)) ? o.targetVol : applyMasterVolumeValue();
if (audioPlayerB.error) { stCleanup({ autoAdvance: true }); return false; }
/* 包络差异留给各 runner：四份 finish 各自的包络复位在 A 侧交接前执行 */
try { if (typeof o.onBeforeA === 'function') o.onBeforeA(); } catch (e) { console.warn('[SmartTransition] 交接前置回调异常:', e?.message || e); }
try {
audioPlayer.pause();
/* 跨域适配：交接前按新音源重置 crossorigin（酷狗移除，其余 anonymous） */
stApplySourceMediaAttrs(audioPlayer, nextSong.source);
/* 3D 丽音：必须把 B 的通路元数据搬给 A，再搬 src。
   不搬的话 A 会把代理地址当成原地址，下次开关时再包一层代理 → 双重编码必然失败。
   B 未走代理时要清掉 A 的残留，否则 A 会沿用上一首的原地址。 */
if (audioPlayerB.dataset.spatial3dOriginalSrc) {
audioPlayer.dataset.spatial3dOriginalSrc = audioPlayerB.dataset.spatial3dOriginalSrc;
audioPlayer.dataset.spatial3dProxied = audioPlayerB.dataset.spatial3dProxied || 'false';
} else {
delete audioPlayer.dataset.spatial3dOriginalSrc;
delete audioPlayer.dataset.spatial3dProxied;
}
audioPlayer.src = audioPlayerB.src;
audioPlayer.currentTime = Math.max(0, audioPlayerB.currentTime || 0);
audioPlayer.playbackRate = (typeof currentPlaybackRate !== 'undefined' && currentPlaybackRate) || 1;
/* 交接后 A 由 stMixAGain 接管（3D/EQ attach 时元素 volume 旁路）：必须双写恢复增益，
否则过渡时被 stSetALevel 淡到 0 的 stMixAGain.gain 不会复位，下一首声音极小 */
stSetALevel(Math.min(1, targetVol * matchGain));
audioPlayer.play().catch(() => {});
} catch (e) {
console.warn('[SmartTransition] 交接异常:', e?.message || e);
}
/* B 侧：暂停并把音量归零，但【保留 src】——已缓冲数据是下一次交接的资源 */
try { audioPlayerB.pause(); } catch (_) {}
stSetBLevel(0);
audioPlayerB.playbackRate = 1;
stResetTransitionState(nextSong, matchGain);
return true;
}
function stSwitchSongMeta(nextSong) {
/* 元数据与 UI 切换（合并 performCrossfadeToNext + timeupdate 后置两段重复逻辑） */
try {
const srcName = getMusicSourceName(nextSong?.source);
const at = toArtistText(nextSong.artist);
currentPlayingId = nextSong.id;
currentSongData = nextSong;
currentSongInfo = { name: nextSong.name || '未知歌曲', artist: srcName + ' · ' + at, album: nextSong.album || '', source: srcName };
window.__lastSongInfo = currentSongInfo;
currentPlaylistIdx = getPlaylistIndexById(nextSong.id);
if (nowPlayingTitle) setNowPlayingTitle(nextSong.name || '未知歌曲');
if (nowPlayingArtist) setNowPlayingArtist(currentSongInfo.artist);
startTrackTransition();
updatePlayButtonState();
updatePageTitle();
updateCollapsedText('正在播放');
sendCurrentSongToDesktop();
if (typeof updatePlayerStar === 'function') updatePlayerStar();
if (nextSong.id) {
harmoniaStats.playCount = harmoniaStats.playCount || {};
harmoniaStats.playCount[nextSong.id] = (harmoniaStats.playCount[nextSong.id] || 0) + 1;
harmoniaStats.songInfo = harmoniaStats.songInfo || {};
harmoniaStats.songInfo[nextSong.id] = { name: nextSong.name || '未知歌曲', artist: at };
saveStatsThrottled();
}
if (lyricsPanelState) renderLyricsPanel();
requestLyricsOnlyForSong(nextSong).catch(() => {});
loadAlbumArt(nextSong.pic_id, nextSong.source).catch(() => {});
addToHistory(nextSong);
if (currentTab === 'playlist') renderPlaylist();
} catch (e) { console.warn('[SmartTransition] 元数据切换异常:', e?.message || e); }
}
function stComputeAlignRate(bpmCurrent, bpmNext) {
/* 纯函数：轻节拍对齐速率 = clamp(bpmCurrent/bpmNext, ±3%)；无效输入返回 1。
   仅两侧高置信时由调用方启用；当前歌不变速，只微调待播元素。 */
if (!(bpmCurrent > 0) || !(bpmNext > 0)) return 1;
return Math.max(ST_RATE_ADJ_MIN, Math.min(ST_RATE_ADJ_MAX, bpmCurrent / bpmNext));
}
function stComputeMatchGainFor(curSong, nextSong) {
/* 响度匹配增益：把下一首拉到当前歌响度；任一侧无分析数据 → 1（零影响） */
try {
const cache = stLoadAnalysisCache();
const cur = cache[(curSong?.source || '') + ':' + (curSong?.id || '')];
const nxt = cache[(nextSong?.source || '') + ':' + (nextSong?.id || '')];
return HarmoniaLib.computeMatchGain(
(typeof cur?.loudnessDb === 'number') ? cur.loudnessDb : null,
(typeof nxt?.loudnessDb === 'number') ? nxt.loudnessDb : null);
} catch (_) { return 1; }
}
function stComputeBStartOffset(nextSong) {
/* 下一首起播点：跳过开头静音，并在两侧高置信时把它的重拍对齐到混音起点。
   纯函数主体在 pure.js computeTransitionStartOffset（Node 可测，见 smart-transition-align.test.js）。 */
try {
const nb = (stBpmNext && stBpmNextId === nextSong.id) ? stBpmNext : null;
const e = (stEdgesNext && stEdgesNextId === nextSong.id) ? stEdgesNext : null;
return HarmoniaLib.computeTransitionStartOffset(nb, (e && e.leadSilenceSec) || 0, {
maxStartSec: ST_START_OFFSET_MAX,
confidenceMin: ST_BPM_ALIGN_CONF
});
} catch (_) { return { startAtSec: 0, aligned: false, beatSec: 0 }; }
}

let stLoudnessReleaseTimer = null;
function stAbortLoudnessRelease() {
if (stLoudnessReleaseTimer) { clearInterval(stLoudnessReleaseTimer); stLoudnessReleaseTimer = null; }
}
function stStartLoudnessRelease(matchGain) {
/* 交接后把响度补偿在 ~4s 内缓释回用户音量；期间用户动音量条（applyMasterVolume 入口）立即终止 */
stAbortLoudnessRelease();
if (!(typeof matchGain === 'number' && isFinite(matchGain) && matchGain > 0 && matchGain !== 1)) return;
const master = applyMasterVolumeValue();
const inGraph = !!(stMixAGain && stMixCtx);
const from = master * matchGain;
const t0 = performance.now();
stLoudnessReleaseTimer = setInterval(() => {
const x = Math.min(1, (performance.now() - t0) / 4000);
const v = from + (master - from) * x;
try { if (inGraph && stMixAGain) stMixAGain.gain.value = v; else audioPlayer.volume = Math.max(0, Math.min(1, v)); } catch (_) {}
if (x >= 1) stAbortLoudnessRelease();
}, 50);
}
function stRunVolumeMix(nextSong, fadeDur, plan) {
/* 音量淡化（降级路径）：无分析结果/静音段浮现/图不可用时的等功率交叉淡化 */
console.info('[ST诊断] 走音量淡化 fadeDur=' + fadeDur + ' graphOk=' + stMixerGraphOk());
if (stActive) return false;
if (!isSmartTransitionEnabled()) { stTriggered = false; return false; }
if (!gaplessPreloadUrl || !audioPlayerB.src || audioPlayerB.src === window.location.href) { stTriggered = false; return false; }
if (nextSong.id !== gaplessPreloadedSongId) { stTriggered = false; return false; }
/* B 已接入混音图时，无 CORS 的 B 源在图内必然静音 → 不混音，回退普通切歌 */
if (stMixBSource && !stPreloadCorsSafe()) { stTriggered = false; return false; }
/* 淡化路径要求当前歌在播；直接切（cut）从 ended 进入时 paused 为真，不拦截 */
if (fadeDur > 0.5 && audioPlayer.paused) { stTriggered = false; return false; }
/* 轻节拍对齐：仅两侧均高置信时微调待播元素速率（±3%），当前歌不变速 */
let rate = 1;
try {
/* ST6：Plan 已含（可能放宽的）对齐速率；无 Plan 时回退既有路径，行为不变 */
if (plan && typeof plan.alignRate === 'number' && isFinite(plan.alignRate)) {
rate = plan.alignRate;
} else {
const cb = (stBpmCurrent && stBpmCurrentId === currentPlayingId) ? stBpmCurrent : null;
const nb = (stBpmNext && stBpmNextId === nextSong.id) ? stBpmNext : null;
if (cb && nb && cb.confidence >= ST_BPM_ALIGN_CONF && nb.confidence >= ST_BPM_ALIGN_CONF) {
rate = stComputeAlignRate(cb.bpm, nb.bpm);
}
}
} catch (_) { rate = 1; }
stRateApplied = rate;
stActive = true;
stMixMode = 'fade';
stSwitchSongMeta(nextSong);
/* EQ 图激活时 audio.volume 被 MediaElementSource 旁路，A 侧淡化改走 eqOutputNode.gain */
let useEqPath = false;
try { useEqPath = !!(eqGraphInitialized && eqOutputNode && eqAudioContext && eqAudioContext.state === 'running'); } catch (_) {}
const startVolA = audioPlayer.volume;
const targetVol = volumeSlider ? parseFloat(volumeSlider.value) : 0.7;
const matchGain = (plan && typeof plan.matchGain === 'number') ? plan.matchGain : stComputeMatchGainFor(currentSongData, nextSong);
/* 起播点：跳过下一首开头静音 + 重拍相位对齐（见 stComputeBStartOffset） */
const bStart = stComputeBStartOffset(nextSong);
stSetBLevel(0);
try {
/* 起播点通常就是下一首第一个拍点附近，>0.05s 才值得 seek；异常由 catch 回退 */
audioPlayerB.currentTime = bStart.startAtSec > 0.05 ? bStart.startAtSec : 0;
/* 用户设置了播放速度时叠加轻对齐速率，避免交接后速率突变 */
audioPlayerB.playbackRate = ((typeof currentPlaybackRate !== 'undefined' && currentPlaybackRate) || 1) * stRateApplied;
if ('preservesPitch' in audioPlayerB) audioPlayerB.preservesPitch = true; // 变速不变音高
} catch (_) {}
audioPlayerB.play().catch(() => {});
if (useEqPath) {
try {
const now = eqAudioContext.currentTime;
eqOutputNode.gain.cancelScheduledValues(now);
eqOutputNode.gain.setValueAtTime(eqOutputNode.gain.value || 1, now);
eqOutputNode.gain.linearRampToValueAtTime(0.0001, now + fadeDur);
} catch (_) { useEqPath = false; }
}
const t0 = performance.now();
let finished = false;
function finish() {
if (finished) return;
finished = true;
stFadeStop();
activeTransitionFinish = null;
/* 包络差异：EQ 图激活时 A 侧淡化走 eqOutputNode.gain，交接前必须归一 */
stHandoff({
nextSong: nextSong,
matchGain: matchGain,
targetVol: targetVol,
onBeforeA: function () {
if (useEqPath) {
try {
const now2 = eqAudioContext.currentTime;
eqOutputNode.gain.cancelScheduledValues(now2);
eqOutputNode.gain.setValueAtTime(1, now2);
} catch (_) {}
}
}
});
}
function tick() {
const t = (performance.now() - t0) / 1000;
if (t >= fadeDur || !isSmartTransitionEnabled() || audioPlayerB.error) { finish(); return; }
const x = t / fadeDur;
/* 等功率曲线：cos/sin，避免线性淡化的中点音量凹陷 */
if (!useEqPath) stSetALevel(Math.max(0, startVolA * Math.cos(x * Math.PI / 2)));
stSetBLevel(Math.min(1, targetVol * matchGain * Math.sin(x * Math.PI / 2)));
stFadeStart(tick);
}
activeTransitionFinish = finish;
stFadeStart(tick);
return true;
}
function stDecideStrategy(edges) {
/* 纯函数：按尾部分析结果选策略；尾部未分析成功（无 CORS/Range 失败）一律 fade，不得误判 cut */
if (!edges || !edges.tailOk) return 'fade';
if ((edges.tailSilenceSec || 0) >= ST_TAIL_SILENCE_CUT) return 'silenceMix'; // 尾部静音：在静音段引入下一首
if (edges.tailFading) return 'overlap';                                        // 淡出结尾：重叠融合
return 'abruptMix';                                                            // 骤然结尾：短交叉淡化
}
function stMixWindow(strat) {
/* 各策略的混音窗口：overlap 用用户设定时长，其余按形态收紧 */
if (strat === 'overlap') return stGetMixDuration();
if (strat === 'abruptMix') return Math.min(stGetMixDuration(), ST_ABRUPT_MIX_MAX);
return Math.min(stGetMixDuration(), ST_FADE_DURATION_DEFAULT);
}
function stEffectiveWindow() {
/* 当前策略实际生效的混音窗口（silenceMix 按尾部静音长度收紧）：
   触发判断与实际混音时长必须用同一值，否则会提前启动、截断当前歌尾部 */
const strat = stCurrentStrategy();
let win = stMixWindow(strat);
if (strat === 'silenceMix') {
const e = (stEdgesCurrent && stEdgesCurrentId === currentPlayingId) ? stEdgesCurrent : null;
win = Math.min(win, Math.max(2, ((e && e.tailSilenceSec) || 0) + 1));
}
/* 整小节量化（ST3）：当前歌高置信时把窗口对齐到 4 拍小节，使交接点落在强拍上。
   执行层用 min(窗口, 剩余) 夹取时长，故量化只改变淡化长度、不会让交接越过内容末端。 */
if (win >= ST_BAR_QUANT_MIN) {
try {
const cb = (stBpmCurrent && stBpmCurrentId === currentPlayingId) ? stBpmCurrent : null;
win = HarmoniaLib.quantizeMixToBar(win, cb, ST_MIX_MIN, ST_MIX_MAX, {
confidenceMin: ST_BPM_ALIGN_CONF,
beatsPerBar: ST_BEATS_PER_BAR
});
} catch (_) {}
}
return win;
}
function stSkippableTailSilence(e) {
/* 当前歌尾部留白里可安全整段跳过的秒数（留白 = 内容已经结束的那一段）。
   判定见 pure.js computeSkippableTailSilence：相对阈值（峰值 2%）只能说明"很轻"，
   必须实测电平也足够低（≤ ST_SILENCE_QUIET_DB）才整段跳过，否则只跳固定一小段。 */
if (!e) return 0;
try {
return HarmoniaLib.computeSkippableTailSilence(e.tailSilenceSec || 0,
(typeof e.tailSilenceDb === 'number') ? e.tailSilenceDb : null, {
silenceCutSec: ST_TAIL_SILENCE_CUT,
quietDbMax: ST_SILENCE_QUIET_DB
});
} catch (_) { return 0; }
}
function stTransitionTriggerLead() {
/* 触发提前量（ST3/ST4）：= 窗口 + 可跳过的尾部留白 + 余量。
   交接时刻因此落在当前歌的**内容末端**：尾部长留白被整段跳过，用户不会先干等十几秒；
   取代原先「窗口 + 固定 1.5s」的猜测余量。纯函数主体在 pure.js computeTransitionTriggerLead。 */
try {
const e = (stEdgesCurrent && stEdgesCurrentId === currentPlayingId) ? stEdgesCurrent : null;
return HarmoniaLib.computeTransitionTriggerLead(stEffectiveWindow(), stSkippableTailSilence(e), {
marginSec: ST_TRIGGER_MARGIN
});
} catch (_) { return stEffectiveWindow() + 1.5; }
}
function stCurrentStrategy() {
/* 按当前歌结尾形态选策略，按歌缓存防抖动。
   ⚠️ 仅当 edges 已就绪(e 非空)才允许命中缓存：否则首次调用（分析未完成）会缓存成 fade，
   导致 edges 到达后策略永不更新，过渡恒显示 (fade)。 */
const e = (stEdgesCurrent && stEdgesCurrentId === currentPlayingId) ? stEdgesCurrent : null;
if (stStrategy && stStrategySongId === currentPlayingId && e) return stStrategy;
stStrategy = stDecideStrategy(e);
stStrategySongId = e ? currentPlayingId : null; // edges 未就绪时不缓存：避免早期算出的 'fade' 在 edges 到达后被误命中
return stStrategy;
}
function stRunBassSwap(nextSong, mixDur, plan) {
/* 低频交接（需 EQ 图）：A 通道低切上行抽走鼓与贝斯，B 通道低切下行扫入接棒低频，等功率增益曲线；
   图不可用时自动回退音量淡化 */
if (stActive) return false;
if (!isSmartTransitionEnabled()) { stTriggered = false; return false; }
if (!gaplessPreloadUrl || !audioPlayerB.src || audioPlayerB.src === window.location.href) { stTriggered = false; return false; }
if (nextSong.id !== gaplessPreloadedSongId) { stTriggered = false; return false; }
if (audioPlayer.paused) { stTriggered = false; return false; }
const mix = stEnsureMixer();
console.info('[ST诊断] 走bassSwap aRouted=' + mix.aRouted + ' bReady=' + mix.bReady + ' 3D=' + (spatial3dEnabled() ? '开' : '关'));
if (!mix.aRouted || !mix.bReady) return stRunVolumeMix(nextSong, mixDur, plan);
let rate = 1;
try {
/* ST6：Plan 已含（可能放宽的）对齐速率；无 Plan 时回退既有路径，行为不变 */
if (plan && typeof plan.alignRate === 'number' && isFinite(plan.alignRate)) {
rate = plan.alignRate;
} else {
const cb = (stBpmCurrent && stBpmCurrentId === currentPlayingId) ? stBpmCurrent : null;
const nb = (stBpmNext && stBpmNextId === nextSong.id) ? stBpmNext : null;
if (cb && nb && cb.confidence >= ST_BPM_ALIGN_CONF && nb.confidence >= ST_BPM_ALIGN_CONF) rate = stComputeAlignRate(cb.bpm, nb.bpm);
}
} catch (_) { rate = 1; }
stRateApplied = rate;
const targetVol = volumeSlider ? parseFloat(volumeSlider.value) : 0.7;
const matchGain = (plan && typeof plan.matchGain === 'number') ? plan.matchGain : stComputeMatchGainFor(currentSongData, nextSong);
/* 起播点：跳过下一首开头静音 + 重拍相位对齐（见 stComputeBStartOffset） */
const bStart = stComputeBStartOffset(nextSong);
const startA = Math.max(0.0001, stMixAGain.gain.value);
try {
const now = stMixCtx.currentTime;
stMixAGain.gain.cancelScheduledValues(now);
stMixAGain.gain.setValueAtTime(startA, now);
const eqPlan = (plan && plan.eq) ? plan.eq : null;
/* ST6：冲突时缩短 A 侧低切用时（更快让路）；高相容时与既有 0.65 一致 */
const aHpRatio = (eqPlan && typeof eqPlan.aHpDurRatio === 'number') ? eqPlan.aHpDurRatio : ST_HP_DUR_RATIO_GOOD;
stMixAHP.frequency.cancelScheduledValues(now);
stMixAHP.frequency.setValueAtTime(Math.max(ST_MIX_HP_FROM, stMixAHP.frequency.value || ST_MIX_HP_FROM), now);
stMixAHP.frequency.linearRampToValueAtTime((eqPlan && eqPlan.aHpTo) || ST_MIX_HP_HZ, now + mixDur * aHpRatio); /* 抽走低频 */
stMixBGain.gain.cancelScheduledValues(now);
stMixBGain.gain.setValueAtTime(0.0001, now);
stMixBHP.frequency.cancelScheduledValues(now);
stMixBHP.frequency.setValueAtTime(300, now);
stMixBHP.frequency.exponentialRampToValueAtTime(15, now + mixDur * 0.8); /* 低频接棒 */
/* ST6：B 侧低通扫入（由暗到亮）。plan.eq.bLp === null → 复位为全开（等效旁路）。
   ⚠️ 方向：from(700) → to(20000/12000) 是"打开"；写成 to=15 会把 B 闷死至静音。
   bypass 用 null 而非 0：低通频率 0 就是全静音，是危险哨兵值。 */
if (stMixBLP) {
stMixBLP.frequency.cancelScheduledValues(now);
if (eqPlan && eqPlan.bLp && eqPlan.bLp.to > eqPlan.bLp.from) {
stMixBLP.frequency.setValueAtTime(eqPlan.bLp.from, now);
stMixBLP.frequency.exponentialRampToValueAtTime(eqPlan.bLp.to, now + mixDur * 0.8);
} else {
stMixBLP.frequency.setValueAtTime(ST_MIX_LP_OPEN, now);
}
}
} catch (e) {
console.warn('[SmartTransition] bassSwap 调度失败，回退音量淡化:', e?.message || e);
return stRunVolumeMix(nextSong, mixDur, plan);
}
stActive = true;
stMixMode = 'fade';
stSwitchSongMeta(nextSong);
try {
audioPlayerB.currentTime = bStart.startAtSec > 0.05 ? bStart.startAtSec : 0;
audioPlayerB.playbackRate = ((typeof currentPlaybackRate !== 'undefined' && currentPlaybackRate) || 1) * stRateApplied;
if ('preservesPitch' in audioPlayerB) audioPlayerB.preservesPitch = true;
} catch (_) {}
audioPlayerB.play().catch(() => {});
const t0 = performance.now();
let finished = false;
function finish() {
if (finished) return;
finished = true;
stFadeStop();
activeTransitionFinish = null;
/* 包络差异：bassSwap 的 HP/LP 扫频必须在交接前复位，否则残留滤波会让后续普通播放发闷 */
stHandoff({
nextSong: nextSong,
matchGain: matchGain,
targetVol: targetVol,
onBeforeA: function () {
try {
const now2 = stMixCtx.currentTime;
stMixAGain.gain.cancelScheduledValues(now2);
stMixAGain.gain.setValueAtTime(Math.min(1, targetVol * matchGain), now2);
stMixAHP.frequency.cancelScheduledValues(now2);
stMixAHP.frequency.setValueAtTime(ST_MIX_HP_FROM, now2);
stMixBGain.gain.cancelScheduledValues(now2);
stMixBGain.gain.setValueAtTime(0, now2);
stMixBHP.frequency.cancelScheduledValues(now2);
stMixBHP.frequency.setValueAtTime(15, now2);
/* ST6：B 侧低通复位为全开，避免残留滤波让后续普通播放发闷 */
if (stMixBLP) { stMixBLP.frequency.cancelScheduledValues(now2); stMixBLP.frequency.setValueAtTime(ST_MIX_LP_OPEN, now2); }
} catch (_) {}
}
});
}
function tick() {
const t = (performance.now() - t0) / 1000;
if (t >= mixDur || !isSmartTransitionEnabled() || audioPlayerB.error) { finish(); return; }
const x = t / mixDur;
/* 等功率曲线：cos/sin，避免线性淡化的中点音量凹陷 */
try {
stMixAGain.gain.value = startA * Math.cos(x * Math.PI / 2);
stMixBGain.gain.value = Math.min(1, targetVol * matchGain * Math.sin(x * Math.PI / 2));
} catch (_) {}
stFadeStart(tick);
}
activeTransitionFinish = finish;
stFadeStart(tick);
return true;
}
function stPerformEchoOut(nextSong) {
/* 回声收尾：干声已停，把尾部原料的最后一小片送进 BPM 同步的延迟反馈网络拖出回声，
   同时下一首淡入；回声尾在交接后继续衰减。
   ⚠️ 当前**不在自动选择路径上**（2026-09-30 ST5）：chooseTransitionEffect 已不再产出 echoOut，
   ended 分支也已移除。原因：拖尾会盖到下一首开头上，而"骤然结尾"判据覆盖绝大多数正常结尾，
   实测几乎每首歌都触发。实现保留，待做成可选设置（开关 + 强度）后再启用。 */
if (stActive || stMixMode !== 'none') return false;
if (!isSmartTransitionEnabled()) return false;
if (!gaplessPreloadUrl || !audioPlayerB.src || audioPlayerB.src === window.location.href) return false;
if (nextSong.id !== gaplessPreloadedSongId) return false;
const prevSong = currentSongData;
const tail = stGetTailBufferForSong(prevSong);
if (!tail || !tail.mono || tail.mono.length < (tail.sampleRate || 0) / 4) return false;
try {
const AC = window.AudioContext || window.webkitAudioContext;
if (!AC) return false;
if (!stMixCtx) stMixCtx = (eqGraphInitialized && eqAudioContext) ? eqAudioContext : new AC();
if (stMixCtx.state === 'suspended') stMixCtx.resume().catch(() => {});
} catch (_) { return false; }
const ctx = stMixCtx;
const targetVol = volumeSlider ? parseFloat(volumeSlider.value) : 0.7;
const matchGain = stComputeMatchGainFor(currentSongData, nextSong);
/* 起播点：跳过下一首开头静音 + 重拍相位对齐（见 stComputeBStartOffset） */
const bStart = stComputeBStartOffset(nextSong);
const bpmInfo = (stBpmCurrent && prevSong && stBpmCurrentId === prevSong.id) ? stBpmCurrent : null;
const beat = (bpmInfo && bpmInfo.bpm > 0) ? 60 / bpmInfo.bpm : 0.5;
let rate = 1;
try {
const nb = (stBpmNext && stBpmNextId === nextSong.id) ? stBpmNext : null;
if (bpmInfo && nb && bpmInfo.confidence >= ST_BPM_ALIGN_CONF && nb.confidence >= ST_BPM_ALIGN_CONF) rate = stComputeAlignRate(bpmInfo.bpm, nb.bpm);
} catch (_) { rate = 1; }
/* 先建回声网络再切元数据：失败时状态干净，ended 流程可继续回退普通切歌 */
try {
const ab = ctx.createBuffer(1, tail.mono.length, tail.sampleRate);
ab.copyToChannel(tail.mono, 0);
const src = ctx.createBufferSource();
src.buffer = ab;
const delay = ctx.createDelay(2);
delay.delayTime.value = Math.max(0.12, Math.min(0.9, beat * 0.375)); /* 3/8 拍 */
const fb = ctx.createGain();
fb.gain.value = ST_ECHO_FEEDBACK;
const hp = ctx.createBiquadFilter();
hp.type = 'highpass'; hp.frequency.value = 350; /* 回声保留中高频，避免低频混浊 */
const out = ctx.createGain();
src.connect(delay);
delay.connect(fb); fb.connect(delay);
delay.connect(hp); hp.connect(out);
/* 回声尾并入空间段（3D 丽音）：与歌本体同一声像——直连 destination 会让回声
   居中无延时，与延时展宽的歌尾形成声像跳变，听感为突兀回响 */
out.connect(ensureSpatial3dSegment() || ctx.destination);
applySpatial3dDelay();
const slice = Math.min(0.5, beat); /* 只把最后一小片送进延迟，不重放整段尾部 */
src.start(0, Math.max(0, ab.duration - slice), slice);
stEchoSrcNode = src; stEchoDelay = delay; stEchoFB = fb; stEchoHP = hp; stEchoOut = out;
const nowT = ctx.currentTime;
out.gain.setValueAtTime(targetVol, nowT);
out.gain.setTargetAtTime(0.0001, nowT + ST_ABRUPT_MIX_MAX * 0.5, ST_ECHO_TAIL / 3); /* 拖尾衰减 */
stEchoTeardown = setTimeout(() => { stDismantleEcho(); }, Math.ceil((ST_ABRUPT_MIX_MAX + ST_ECHO_TAIL + 1) * 1000));
} catch (e) {
console.warn('[SmartTransition] 回声网络构建失败:', e?.message || e);
stDismantleEcho();
return false;
}
stRateApplied = rate;
/* 决策可观测：echoOut 走 ended 路径，不经过 stPerformTransition，单独记一条计划 */
try {
const _echoPlan = {
kind: 'echoOut',
from: prevSong && prevSong.id,
to: nextSong.id,
startAtSec: bStart.startAtSec,
phaseAligned: !!bStart.aligned,
rate: Math.round(rate * 10000) / 10000,
beatSec: Math.round(beat * 1000) / 1000,
tailBufSec: Math.round((tail.mono.length / (tail.sampleRate || 1)) * 100) / 100,
matchGain: matchGain
};
stDiag(_echoPlan);
console.info('[ST计划] ' + JSON.stringify(_echoPlan));
} catch (_) {}
stActive = true;
stMixMode = 'echo';
console.info('[SmartTransition] 回声收尾启动（骤然结尾），3D丽音=' + (spatial3dEnabled() ? '开' : '关'));
stSwitchSongMeta(nextSong);
try {
audioPlayerB.currentTime = bStart.startAtSec > 0.05 ? bStart.startAtSec : 0;
audioPlayerB.playbackRate = ((typeof currentPlaybackRate !== 'undefined' && currentPlaybackRate) || 1) * stRateApplied;
if ('preservesPitch' in audioPlayerB) audioPlayerB.preservesPitch = true;
} catch (_) {}
stSetBLevel(0);
audioPlayerB.play().catch(() => {});
const et0 = performance.now();
function finishEcho() {
stFadeStop();
activeTransitionFinish = null;
/* 包络差异：最小——无 A/B 增益与滤波复位，故无 onBeforeA */
stHandoff({ nextSong: nextSong, matchGain: matchGain, targetVol: targetVol });
}
function tickEcho() {
const t = (performance.now() - et0) / 1000;
if (t >= ST_ABRUPT_MIX_MAX || !isSmartTransitionEnabled() || audioPlayerB.error) { finishEcho(); return; }
stSetBLevel(Math.min(1, targetVol * matchGain * Math.sin((t / ST_ABRUPT_MIX_MAX) * Math.PI / 2)));
stFadeStart(tickEcho);
}
activeTransitionFinish = finishEcho;
stFadeStart(tickEcho);
return true;
}
function stPerformCut(nextSong) {
/* 兼容兑底：分析判定静音结尾但混音触发已错过时，从 ended 近零窗口交接。
   近零窗口无需精修 → 显式传 null Plan（走既有行为） */
if (stActive) return false;
return stRunVolumeMix(nextSong, 0.08, null);
}
function stBuildPlan(nextSong, edgesNow) {
/* ST6：把「音乐语义」两维（调性相容度 / 能量形态）交纯函数产出冻结 Plan。
   数据全部来自既有分析缓存与内存态（stHarmCurrent/stHarmNext），缺数据时 Plan 与既有取值逐项相等。
   注意：Plan 不含起播点——起播相位仍由 stComputeBStartOffset（ST3）单点负责。 */
const harmCur = (stHarmCurrentId === currentPlayingId) ? stHarmCurrent : null;
const harmNext = (stHarmNextId === nextSong.id) ? stHarmNext : null;
const cache = stLoadAnalysisCache();
const curKey = ((currentSongData && currentSongData.source) || '') + ':' + ((currentSongData && currentSongData.id) || '');
const nextKey = (nextSong.source || '') + ':' + nextSong.id;
const curEntry = cache[curKey] || null;
const nextEntry = cache[nextKey] || null;
return HarmoniaLib.buildTransitionShape(
{
edges: edgesNow,
bpm: (stBpmCurrent && stBpmCurrentId === currentPlayingId) ? stBpmCurrent : null,
loudnessDb: (curEntry && typeof curEntry.loudnessDb === 'number') ? curEntry.loudnessDb : null,
keyHead: harmCur ? harmCur.keyHead : (curEntry ? curEntry.keyHead : null),
keyTail: harmCur ? harmCur.keyTail : (curEntry ? curEntry.keyTail : null),
energyHead: harmCur ? harmCur.energyHead : (curEntry ? curEntry.energyHead : null),
energyTail: harmCur ? harmCur.energyTail : (curEntry ? curEntry.energyTail : null)
},
{
edges: (stEdgesNext && stEdgesNextId === nextSong.id) ? stEdgesNext : null,
bpm: (stBpmNext && stBpmNextId === nextSong.id) ? stBpmNext : null,
loudnessDb: (nextEntry && typeof nextEntry.loudnessDb === 'number') ? nextEntry.loudnessDb : null,
keyHead: harmNext ? harmNext.keyHead : (nextEntry ? nextEntry.keyHead : null),
keyTail: harmNext ? harmNext.keyTail : (nextEntry ? nextEntry.keyTail : null),
energyHead: harmNext ? harmNext.energyHead : (nextEntry ? nextEntry.energyHead : null),
energyTail: harmNext ? harmNext.energyTail : (nextEntry ? nextEntry.energyTail : null)
},
{
windowSec: stEffectiveWindow(),
maxExtendSec: ST_MIX_MAX,
rateBounds: [ST_RATE_ADJ_MIN, ST_RATE_ADJ_MAX],
wideRateBounds: [ST_RATE_ADJ_MIN_WIDE, ST_RATE_ADJ_MAX_WIDE],
keyConfMin: ST_KEY_CONF_MIN,
harmonicGoodMin: ST_HARMONIC_GOOD_MIN,
harmonicConflictMax: ST_HARMONIC_CONFLICT_MAX,
harmonicMinOverlap: ST_HARMONIC_MIN_OVERLAP,
abruptMinOverlap: ST_ABRUPT_MIN_OVERLAP,
abruptFullEnergyDb: ST_ABRUPT_FULL_ENERGY_DB,
softHeadDb: ST_SOFT_HEAD_DB,
mixMin: ST_MIX_MIN,
mixMax: ST_MIX_MAX,
bpmAlignConf: ST_BPM_ALIGN_CONF,
lpStartHz: ST_MIX_LP_START,
lpOpenHz: ST_MIX_LP_OPEN,
lpMidHz: ST_MIX_LP_MID,
hpFromHz: ST_MIX_HP_FROM,
hpToHz: ST_MIX_HP_HZ,
hpDurRatioGood: ST_HP_DUR_RATIO_GOOD,
hpDurRatioNeutral: ST_HP_DUR_RATIO_NEUTRAL,
hpDurRatioConflict: ST_HP_DUR_RATIO_CONFLICT
},
{
baseKind: stCurrentStrategy(),
graphOk: stMixerGraphOk(),
playbackRate: (typeof currentPlaybackRate !== 'undefined' && currentPlaybackRate) || 1
}
);
}
function stPerformTransition(nextSong, remaining) {
if (!isSmartTransitionEnabled()) return false;
/* 效果分发：淡出结尾+EQ 图 → 低频交接；其余/图不可用 → 音量淡化（回声收尾在 ended 处理） */
const e = (stEdgesCurrent && stEdgesCurrentId === currentPlayingId) ? stEdgesCurrent : null;
try { stEnsureMixer(); } catch (_) {}
/* ST6：调性 × 能量双维精修 → 冻结 Plan（缺新数据时与既有取值逐项相等） */
let plan = null;
try { plan = stBuildPlan(nextSong, e); } catch (planErr) { plan = null; console.warn('[SmartTransition] Plan 构建失败，回退既有决策:', planErr?.message || planErr); }
/* 窗口与触发侧同源（stEffectiveWindow），避免提前启动截断当前歌；不超出现在歌剩余。
   Plan 只精修"期望重叠"，与剩余时长的夹取仍在执行层（与既有形态一致）。 */
const mixDur = Math.max(2, Math.min(plan ? plan.overlapSec : stEffectiveWindow(), remaining));
let effect = stChooseEffect(e, stMixerGraphOk());
/* ST6：冲突时 Plan 要求频谱分离（B 侧低通非 null），而 bassSwap 是唯一拥有 HP/LP 所有权
   与复位逻辑的 runner → 图可用时优先走它，让滤波整形真正生效。 */
if (plan && plan.eq.bLp !== null && stMixerGraphOk()) effect = 'bassSwap';
/* 决策可观测：一条结构性记录说明这次为什么这样过渡（含相位对齐结果与响度补偿） */
try {
const _cb = (stBpmCurrent && stBpmCurrentId === currentPlayingId) ? stBpmCurrent : null;
const _nb = (stBpmNext && stBpmNextId === nextSong.id) ? stBpmNext : null;
const _bStart = stComputeBStartOffset(nextSong);
const _ne = (stEdgesNext && stEdgesNextId === nextSong.id) ? stEdgesNext : null;
const _plan = {
kind: effect,
from: currentPlayingId,
to: nextSong.id,
windowSec: Math.round(mixDur * 1000) / 1000,
triggerLeadSec: stTransitionTriggerLead(),
startAtSec: _bStart.startAtSec,
phaseAligned: !!_bStart.aligned,
rate: Math.round(((_cb && _nb && _cb.confidence >= ST_BPM_ALIGN_CONF && _nb.confidence >= ST_BPM_ALIGN_CONF) ? stComputeAlignRate(_cb.bpm, _nb.bpm) : 1) * 10000) / 10000,
bpmA: _cb ? _cb.bpm : null,
bpmB: _nb ? _nb.bpm : null,
tailOk: !!(e && e.tailOk),
tailSilenceSec: (e && e.tailSilenceSec) || 0,
tailSilenceDb: (e && typeof e.tailSilenceDb === 'number') ? e.tailSilenceDb : null,
skippableSilenceSec: stSkippableTailSilence(e),
tailFading: !!(e && e.tailFading),
leadSilenceSec: _ne ? (_ne.leadSilenceSec || 0) : null,
matchGain: stComputeMatchGainFor(currentSongData, nextSong),
st6: plan
};
stDiag(_plan);
console.info('[ST计划] ' + JSON.stringify(_plan));
} catch (_) {}
if (effect === 'bassSwap') {
if (stRunBassSwap(nextSong, mixDur, plan)) return true;
/* 降级归因：bassSwap 需要混音图，图不可用时落回音量淡化 */
stDiag({ stage: 'fallback', from: 'bassSwap', to: 'volumeMix', reason: 'mixer-graph-or-b-mix-unavailable' });
}
return stRunVolumeMix(nextSong, mixDur, plan);
}
function stTryStartTransition(remaining) {
const _stR = resolveGaplessNext();
const nextSongId = _stR ? _stR.id : null;
if (!nextSongId) return;
const nextSong = getSongById(nextSongId);
if (!nextSong) return;
if (!_stR || !_stR.preloadedOk || !(gaplessPreloadUrl && audioPlayerB.src && audioPlayerB.readyState >= 2)) return;
stTriggered = true;
const start = () => {
stBeatTimer = null;
if (stActive || !isSmartTransitionEnabled()) return;
console.info('[ST诊断] 过渡回调触发 strat=' + stCurrentStrategy() + ' graphOk=' + stMixerGraphOk() + ' bReady=' + stMixBGain + ' bUrl=' + !!gaplessPreloadUrl + ' bReadyState=' + audioPlayerB.readyState);
try {
/* 先抓当前歌的策略/edges 再过渡：stRunVolumeMix 会切走 currentPlayingId，切后再取会误判成"无 edges/fade" */
const _strat = stCurrentStrategy();
const _edgeNow = (stEdgesCurrent && stEdgesCurrentId === currentPlayingId) ? stEdgesCurrent : null;
if (!stPerformTransition(nextSong, (audioPlayer.duration || 0) - (audioPlayer.currentTime || 0))) { stTriggered = false; return; }
console.log('[SmartTransition] 过渡启动 (' + _strat + '):', (stBpmCurrent?.bpm || '?') + ' → ' + (stBpmNext?.bpm || '?') + ' BPM, 速率=' + stRateApplied.toFixed(3), '| 当前edges=', _edgeNow ? ('tailOk=' + _edgeNow.tailOk + ' 静音' + (_edgeNow.tailSilenceSec || 0).toFixed(2) + 's ' + (_edgeNow.tailFading ? '淡出' : '非淡出')) : '无');
} catch (e) {
stTriggered = false;
console.warn('[SmartTransition] 过渡启动异常，回退普通交叉淡化:', e?.message || e);
try { performCrossfadeToNext(); } catch (_) {}
}
};
/* 小节对齐启动：仅高置信时生效，把混音启动点吸附到 4 拍小节边界（下一首重拍落在强拍上） */
const cb = (stBpmCurrent && stBpmCurrentId === currentPlayingId) ? stBpmCurrent : null;
if (cb && cb.bpm > 0 && cb.confidence >= ST_BPM_ALIGN_CONF) {
const bar = (60 / cb.bpm) * 4;
const ct = audioPlayer.currentTime || 0;
const barAt = cb.phaseSec + Math.ceil((ct - cb.phaseSec) / bar) * bar;
const waitSec = barAt - ct;
if (waitSec > 0.03 && waitSec <= ST_BEAT_SNAP_WINDOW * 2 && waitSec < remaining - 2) {
stBeatTimer = setTimeout(start, waitSec * 1000);
return;
}
}
start();
}
function stTimeUpdateHook() {
/* 智能过渡开启时接管 audioPlayer 的 timeupdate（替代旧 crossfade 触发路径） */
if (stActive) return;
const duration = audioPlayer.duration || 0;
const currentTime = audioPlayer.currentTime || 0;
if (duration <= 0 || isNaN(duration)) return;
if (currentPlayMode === 'repeat') { stTriggered = false; return; }
stEnsureNextPreloaded();
const remaining = duration - currentTime;
/* 首尾+BPM 分析提前启动（拉取+解码需数秒），保证进入过渡窗口前就绪 */
if (currentTime >= 3) { stEnsureCurrentEdges(); stEnsureNextEdges(); stEnsureCurrentBpm(); stEnsureNextBpm(); }
/* ST5：回声收尾已下线，骤然结尾由下面的常规触发做短交叉淡化（不再提前 return 等 ended） */
if (remaining <= stTransitionTriggerLead() && remaining > 0 && !stTriggered) {
stTryStartTransition(remaining);
}
if (currentPlayingId && currentTime < 1) stTriggered = false;
}
function isCrossfadeEnabled() {
return localStorage.getItem(CROSSFADE_ENABLED_KEY) === 'true';
}
async function preloadNextSongForGapless(nextSong) {
if (!nextSong || !nextSong.id) return;
if (!isCrossfadeEnabled() && !isSmartTransitionEnabled()) return;
/* ── 闸门（2026-10-17 限流治理）───────────────────────────────────────
   timeupdate 约 4Hz 调到这里。原实现只有「已完整预加载」一个守卫，于是在途期间
   每个 tick 都会再发一次 `types=url`；失败后又立刻清空状态 → 4 req/s 风暴。
   现在判据收敛到 pure.js 的 decideGaplessPreload（纯函数、有单测），规则：
     ① 同一首在途 → 直接复用（不重复发）
     ② 已完整预加载且有 URL → 跳过
     ③ 该歌失败冷却期内 → 跳过（指数退避 30s→300s，按歌隔离）
     ④ 距上次尝试 < 1.5s → 跳过（timeupdate 4Hz 不得放大成 4 req/s）
   返回 action='skip' 时直接返回，**不改变任何既有状态**。 */
const _gate = (typeof HarmoniaLib !== 'undefined' && HarmoniaLib.decideGaplessPreload)
? HarmoniaLib.decideGaplessPreload({
songId: nextSong.id,
pendingSongId: gaplessPreloadPendingSongId,
preloadedSongId: gaplessPreloadedSongId,
preloadedUrl: gaplessPreloadUrl,
failSongId: gaplessPreloadFailSongId,
failCount: gaplessPreloadFailCount,
failUntil: gaplessPreloadFailUntil,
lastAttemptAt: gaplessPreloadLastAttemptAt,
lastAttemptSongId: gaplessPreloadLastAttemptSongId,
minIntervalMs: GAPLESS_PRELOAD_MIN_INTERVAL_MS,
now: Date.now()
})
: { action: 'start', reason: 'no-lib' };
if (_gate.action !== 'start') {
if (_gate.reason === 'backoff') console.info('[Gapless] 预加载冷却中，跳过（' + nextSong.name + '）');
return;
}
const _attemptAt = Date.now();
gaplessPreloadLastAttemptAt = _attemptAt;
/* 节流按歌隔离：记录「这次是哪首歌在尝试」，否则前一首刚尝试过会把换歌也挡掉 */
gaplessPreloadLastAttemptSongId = nextSong.id;
gaplessPreloadPendingSongId = nextSong.id;
/* _ctrl 必须声明在 try **之外**：finally 要拿它做配对判断，若声明在 try 内，
   一旦 try 开头就抛错（例如 gaplessPreloadAbort.abort() 抛异常），finally 里
   引用 _ctrl 会抛 ReferenceError，导致其后「清空在途标记」的语句永不执行 →
   gaplessPreloadPendingSongId 永久残留 → 之后所有歌的预加载都被「在途」判据挡掉，
   表现为「限流改完之后连请求都不发了」。曾真实踩此坑，勿再移回 try 内。 */
let _ctrl = null;
try {
if (gaplessPreloadAbort) { gaplessPreloadAbort.abort(); }
_ctrl = new AbortController();
gaplessPreloadAbort = _ctrl;
/* signal 真正透传进 fetch：此前 abort 只 abort 了 controller 变量，请求照样跑完
   （getAudioUrl 旧签名没有 signal 参数），既浪费配额也让「取消」形同虚设。 */
const audioUrl = await getAudioUrl(nextSong.id, nextSong.source, nextSong, { signal: _ctrl.signal });
if (_ctrl.signal.aborted) return;
gaplessPreloadUrl = audioUrl;
gaplessPreloadedSongId = nextSong.id;
/* 成功结算：清空失败状态（下一次失败重新从 30s 起算） */
if (typeof HarmoniaLib !== 'undefined' && HarmoniaLib.recordPreloadSuccess) {
const _ok = HarmoniaLib.recordPreloadSuccess();
gaplessPreloadFailSongId = _ok.failSongId;
gaplessPreloadFailCount = _ok.failCount;
gaplessPreloadFailUntil = _ok.failUntil;
}
/* 3D 丽音：B 预加载必须与主播放链走同一条选路，否则无 CORS 的 B 源入图会永久 taint 静音。
   选路是异步的，await 之后要复核取消与归属，避免过期预加载覆盖新歌。
   gaplessPreloadUrl / 歌曲缓存仍存原始地址：过渡判据与 playSong 复用都依赖它。 */
const bRoute = await resolveSpatial3dMediaUrl(audioPlayerB, audioUrl, nextSong.source, nextSong);
if (_ctrl.signal.aborted) return;
if (gaplessPreloadPendingSongId !== nextSong.id) return;
applySpatial3dMediaRoute(audioPlayerB, bRoute, nextSong.source);
audioPlayerB.src = bRoute.url;
audioPlayerB.preload = 'auto';
stSetBLevel(0); /* 预加载通道静音起步，走混音台增益 */
audioPlayerB.load();
console.log('[Gapless] 已预加载下一首:', nextSong.name);
// 缓存音频URL：过渡失败回退到普通切歌时，playSong 可直接使用缓存，避免二次请求造成的卡顿
setCachedSong(nextSong, { audioUrl });
	} catch (e) {
		console.warn('[Gapless] 预加载失败:', e?.message || e);
		gaplessPreloadUrl = null;
		gaplessPreloadedSongId = null;  // 同步清理，避免 ID 悬空导致后续 crossfade 误判
		/* 失败结算：按歌记录连续失败次数并进入指数退避冷却（30s→60s→120s→240s→300s 封顶）。
		   这是「失败 → 立刻重试 → 更严重限流」正反馈的断点：冷却期内该歌不再发请求。 */
		if (typeof HarmoniaLib !== 'undefined' && HarmoniaLib.recordPreloadFailure) {
		const _f = HarmoniaLib.recordPreloadFailure({
		failSongId: gaplessPreloadFailSongId,
		failCount: gaplessPreloadFailCount,
		failUntil: gaplessPreloadFailUntil
		}, nextSong.id, Date.now());
		gaplessPreloadFailSongId = _f.failSongId;
		gaplessPreloadFailCount = _f.failCount;
		gaplessPreloadFailUntil = _f.failUntil;
		console.info('[Gapless] 预加载进入冷却 ' + Math.round((_f.failUntil - Date.now()) / 1000) + 's（第 ' + _f.failCount + ' 次失败）');
		}
	} finally {
		if (gaplessPreloadAbort === _ctrl) gaplessPreloadAbort = null;
		if (gaplessPreloadPendingSongId === nextSong.id) gaplessPreloadPendingSongId = null;
	}
}
function performCrossfadeToNext() {
if (!isCrossfadeEnabled()) return false;
if (!gaplessPreloadUrl || !audioPlayerB.src || audioPlayerB.src === window.location.href) return false;
/* 队列在预加载后发生过变化 → 预加载已过期：放弃混音，走常规切歌（避免元数据/音频错配） */
const _xfR = resolveGaplessNext();
if (!_xfR || !_xfR.preloadedOk) return false;
/* B 已接入混音图：仅允许 CORS 干净源混音（污染源在图内必然静音） */
if (stMixBSource && !stPreloadCorsSafe()) return false;
isCrossfading = true;
/* crossfade 开始时立即切换元数据并触发 Apple Music 风格过渡动画，
   避免 3 秒淡入期间界面仍显示上一首歌信息 */
const upcomingId = _xfR.id;
const upcomingSong = upcomingId ? getSongById(upcomingId) : null;
if (upcomingSong) {
currentPlayingId = upcomingId;
currentSongData = upcomingSong;
const xfSourceName = getMusicSourceName(upcomingSong?.source);
currentSongInfo = {
name: upcomingSong.name || '未知歌曲',
artist: `${xfSourceName} · ${toArtistText(upcomingSong.artist)}`,
album: upcomingSong.album || '',
source: xfSourceName
};
window.__lastSongInfo = currentSongInfo;
currentPlaylistIdx = getPlaylistIndexById(upcomingId);
if (nowPlayingTitle) setNowPlayingTitle(upcomingSong.name || '未知歌曲');
if (nowPlayingArtist) setNowPlayingArtist(currentSongInfo.artist);
startTrackTransition();
/* 新封面就绪后统一过渡（预加载完成 → 旧图淡出 → 新图淡入） */
getAlbumArtUrl(upcomingSong.pic_id, upcomingSong.source).then(url => {
if (url && albumArt) {
applyAlbumArtWithPreload(url, () => {
albumArt.src = url;
lastAppliedCoverUrl = url;
sendCoverToPip(url);
albumArt.classList.add('loaded');
/* 智能过渡路径：这里只有 URL（预加载的 preImg 未透传），传 URL 由 AMLL 自行加载 */
window.HarmoniaDynamicBg?.notifyCover(url);
const bgDiv = document.querySelector('.am-background');
if (bgDiv) {
bgDiv.style.setProperty('background-image', `url(${url})`, 'important');
bgDiv.style.setProperty('background-size', 'cover', 'important');
bgDiv.style.setProperty('background-position', 'center', 'important');
bgDiv.style.setProperty('filter', 'blur(30px) brightness(0.6)', 'important');
bgDiv.style.backgroundColor = 'transparent';
}
});
}
}).catch(() => {});
updatePlayButtonState();
updatePageTitle();
updateCollapsedText('正在播放');
sendCurrentSongToDesktop();
}
const startVolA = audioPlayer.volume;
const targetVol = volumeSlider ? parseFloat(volumeSlider.value) : 0.7;
const steps = 30;
const interval = (CROSSFADE_DURATION * 1000) / steps;
let step = 0;
let crossfadeCompleted = false;  // fade 是否真正跑完所有步，用于控制是否需要预加载再下一首
stSetBLevel(0);
audioPlayerB.currentTime = 0;
audioPlayerB.play().catch(() => {});
let fadeInterval = null;
let fadeCompleted = false;
function complete() {
  if (fadeCompleted) return;
  fadeCompleted = true;
  activeTransitionFinish = null;
  if (fadeInterval) clearInterval(fadeInterval);
  /* 包络差异：本路径无 matchGain（原 complete 只调 stSetALevel(targetVol)），传 1 保持等价 */
  stHandoff({ nextSong: nextSong, matchGain: 1, targetVol: targetVol });
  crossfadeCompleted = true;
  /* fade 跑完后必须重置，让下一首歌能正常触发其 own crossfade。
     不做这个重置的话，下一首的 timeupdate 中 `currentTime < 1` 永远为 false
     （因为 audioPlayer.currentTime 从 audioPlayerB.currentTime≈3 开始），
     导致下一首 crossfade 永远不触发，表现为交替失败。 */
  crossfadeTriggered = false;
}
activeTransitionFinish = complete;
/* 后台标签页 setInterval 被节流 → 立即完成交接，避免新歌卡在静音/长时间卡顿 */
if (document.hidden) { complete(); return true; }
fadeInterval = setInterval(() => {
step++;
const ratio = step / steps;
if (audioPlayerB.error) { complete(); return; }
stSetALevel(Math.max(0, startVolA * (1 - ratio))); /* 挂图后元素 volume 被旁路，走双写 */
stSetBLevel(Math.min(targetVol * ratio, targetVol));
  if (step >= steps) complete();
}, interval);
return true;
}
(function patchAudioForGapless() {

// audioPlayerB 错误监听：预加载缓冲出错时清理状态，避免静默失败导致后续 crossfade 卡死
audioPlayerB.addEventListener('error', function onGaplessBufferError() {
  console.warn('[Gapless] 预加载音频错误:', audioPlayerB.error?.code, audioPlayerB.src);
  /* 若过渡正在进行中，B 已不可用，立即中止过渡并恢复当前歌播放，避免听感卡顿 */
  if (stActive || isCrossfading) { stCleanup({ autoAdvance: true }); }
  gaplessPreloadUrl = null;
  gaplessPreloadedSongId = null;
});

// timeupdate 主动预加载：每次 timeupdate 都检查"再下一首"是否需要预加载。
// 这比仅在 fade 完成后预加载更鲁棒——无论歌曲长短，都有充裕时间在播放期间就绪下一首。
function ensureNextSongPreloaded() {
  try {
    if (currentPlayMode === 'repeat') return;
    if (!isCrossfadeEnabled()) return;
    // 取当前歌的下一首：与 crossfade 触发共用 resolveGaplessNext（含随机排除/自定义顺序/会话一致性）
    const _rE = resolveGaplessNext();
    const upcomingId = _rE ? _rE.id : (gaplessPreloadedSongId || getNextSongId(currentPlayingId));
    if (!upcomingId) return;
    // 已经预加载正确的歌曲则跳过，避免重复请求
    if (gaplessPreloadedSongId === upcomingId && gaplessPreloadUrl && audioPlayerB.src) return;
    const upcomingSong = getSongById(upcomingId);
    if (upcomingSong) preloadNextSongForGapless(upcomingSong);
  } catch (e) { /* 预加载异常不影响主播放 */ }
}

onAudioPlayerMediaEvent('timeupdate', function onGaplessTimeUpdate() {
if (isCrossfading) return;
/* 智能过渡开启时接管，不走旧 crossfade 触发路径 */
if (isSmartTransitionEnabled()) { stTimeUpdateHook(); return; }
if (!isCrossfadeEnabled()) return;
// 每次都尝试补预加载，保证下一首在 crossfade 窗口到达前已就绪
ensureNextSongPreloaded();
const duration = audioPlayer.duration || 0;
const currentTime = audioPlayer.currentTime || 0;
if (duration <= 0 || isNaN(duration)) return;
if (currentPlayMode === 'repeat') {
crossfadeTriggered = false;
return;
}
const remaining = duration - currentTime;
	if (remaining <= CROSSFADE_DURATION && remaining > 0 && !crossfadeTriggered) {
	const _tuR = resolveGaplessNext();
	let nextSongId = _tuR ? _tuR.id : null;
	if (!nextSongId) return;
	const nextSong = getSongById(nextSongId);
	if (!nextSong) return;
	if (!_tuR || !_tuR.preloadedOk || !(gaplessPreloadUrl && audioPlayerB.src && audioPlayerB.readyState >= 2)) return;
	// 所有校验通过后才置位，避免失败路径下标志卡死导致后续无法触发
	crossfadeTriggered = true;
	try {
	// 先执行 crossfade，成功后再更新元数据，避免失败时 currentPlayingId 被污染导致 ended 跳歌
	if (!performCrossfadeToNext()) {
	  crossfadeTriggered = false;
	  return;
	}
	requestLyricsOnlyForSong(nextSong).catch(() => {});
	setNowPlayingTitle(nextSong.name || '未知歌曲');
const sn = getMusicSourceName(nextSong?.source);
const at = toArtistText(nextSong.artist);
if (nowPlayingArtist) setNowPlayingArtist(sn + ' · ' + at);
/* 与相邻 gapless 路径对齐：新文本就位后触发标题/歌手入场动画（封面浮现由 loadAlbumArt 走叠化通道） */
startTrackTransition();
currentSongInfo = { name: nextSong.name || '未知歌曲', artist: sn + ' · ' + at, album: nextSong.album || '', source: sn };
window.__lastSongInfo = currentSongInfo;
currentSongData = nextSong;
currentPlayingId = nextSong.id;
if (typeof updatePlayerStar === 'function') updatePlayerStar();
if (nextSong.id) {
harmoniaStats.playCount = harmoniaStats.playCount || {};
harmoniaStats.playCount[nextSong.id] = (harmoniaStats.playCount[nextSong.id] || 0) + 1;
harmoniaStats.songInfo = harmoniaStats.songInfo || {};
harmoniaStats.songInfo[nextSong.id] = { name: nextSong.name || '未知歌曲', artist: at };
saveStatsThrottled();
}
currentPlaylistIdx = getPlaylistIndexById(nextSong.id);
if (lyricsPanelState) renderLyricsPanel();
sendCurrentSongToDesktop();
loadAlbumArt(nextSong.pic_id, nextSong.source).catch(() => {});
addToHistory(nextSong);
	if (currentTab === 'playlist') renderPlaylist();
	updatePageTitle();
	} catch (e) {
	  crossfadeTriggered = false;
	  console.warn('[Gapless] crossfade 失败:', e?.message || e);
	}
	}
	if (currentPlayingId && currentTime < 1) crossfadeTriggered = false;
});
onAudioPlayerMediaEvent('ended', async function onGaplessEnded() {
if (isCrossfading) return;
if (stActive) return; // 智能过渡淡化进行中，交接由 finish() 完成
if (stAutoAdvancing) return; // stCleanup 已自动接歌，避免重复触发 playSong
if (currentPlayMode === 'repeat'){
  /* 单曲循环：重启当前歌曲并记录播放次数 */
  if (currentSongData && currentSongData.id){
    audioPlayer.currentTime = 0;
    audioPlayer.play().catch(()=>{
      playButton.innerHTML = '<i class="fas fa-play"></i>';
      isPlaying = false;
    });
    harmoniaStats.playCount = harmoniaStats.playCount || {};
    harmoniaStats.playCount[currentSongData.id] = (harmoniaStats.playCount[currentSongData.id] || 0) + 1;
    saveStatsThrottled();
  }
  return;
}
/* ST5：abruptMix 的 echoOut 分支已移除（回声拖尾会盖到下一首；见 pure.js chooseTransitionEffect 注释） */
if (isSmartTransitionEnabled() && stCurrentStrategy() === 'silenceMix') {
/* 兑底：静音结尾但混音触发已错过（分析完成太晚），ended 时近零窗口交接 */
const _cR = resolveGaplessNext();
const cutNid = _cR ? _cR.id : null;
const cutNs = cutNid ? getSongById(cutNid) : null;
if (_cR && _cR.preloadedOk && cutNs && gaplessPreloadUrl && audioPlayerB.readyState >= 2) {
try { if (stPerformCut(cutNs)) return; }
catch (e) { console.warn('[SmartTransition] 直接切换异常，回退普通切歌:', e?.message || e); }
}
}
if (!isCrossfadeEnabled() && !isSmartTransitionEnabled()) {
  /* 无逢隙模式：直接正常切下一首 */
  const nid0 = getNextSongId(currentPlayingId);
  if (!nid0) return;
  const ns0 = getSongById(nid0);
  if (!ns0) return;
  try { await playSong(ns0, true); } catch (e) { console.warn('[AutoNext]', e?.message || e); }
  return;
}
const _gR = resolveGaplessNext();
let nid = _gR ? _gR.id : null;
if (!nid) return;
const ns = getSongById(nid);
if (!ns) {
nid = getNextSongId(currentPlayingId);
if (!nid) return;
const fallback = getSongById(nid);
if (!fallback) return;
try { await playSong(fallback, true); } catch (e) { console.warn('[Gapless] fallback:', e?.message || e); }
return;
}
try { await playSong(ns, true); } catch (e) { console.warn('[Gapless] fallback:', e?.message || e); }
});
})();
const _origPlaySong = playSong;
playSong = async function(song, isFromPlaylist) {
if (isCrossfading || stActive) {
stCleanup();
audioPlayerB.pause(); audioPlayerB.src = '';
gaplessPreloadUrl = null; gaplessPreloadedSongId = null; isCrossfading = false;
}
const result = await _origPlaySong(song, isFromPlaylist);
gaplessPreloadedSongId = null;
gaplessPreloadUrl = null;
/* 手动切歌：重置智能过渡的分析状态与触发标志 */
stBpmCurrent = null; stBpmCurrentId = null;
stBpmNext = null; stBpmNextId = null;
stEdgesCurrent = null; stEdgesCurrentId = null;
stEdgesNext = null; stEdgesNextId = null;
stStrategy = null; stStrategySongId = null;
stTriggered = false;
if (currentPlayMode !== 'repeat' && (isFromPlaylist || currentActivePlaylist.length > 0)) {
const nid = getNextSongId(song.id);
if (nid) { const ns = getSongById(nid); if (ns) preloadNextSongForGapless(ns); }
}
return result;
};
const LYRICS_CACHE_DB = 'HarmoniaLyricsCache';
/* VER 2：v1 时代 KRC 包装缓存写入的是「已过滤」结果——被误删的正文行在缓存里永久缺失，
   而读取侧只能再过滤、无法回补（且规则升级也救不回来），故提升版本号触发一次 KRC 条目清理。 */
const LYRICS_CACHE_VER = 2;
const LYRICS_CACHE_STORE = 'lyrics';
const LYRICS_CACHE_TTL_KEY = 'lyricsCacheTTL';
const LYRICS_CACHE_TTL_DEFAULT = '7';
function openLyricsDB() {
if (openLyricsDB._cached && !openLyricsDB._cached._closed) {
return Promise.resolve(openLyricsDB._cached);
}
return new Promise((resolve, reject) => {
const req = indexedDB.open(LYRICS_CACHE_DB, LYRICS_CACHE_VER);
req.onupgradeneeded = e => {
const db = e.target.result;
if (!db.objectStoreNames.contains(LYRICS_CACHE_STORE)) {
db.createObjectStore(LYRICS_CACHE_STORE, { keyPath: 'cacheKey' });
} else {
/* v1 → v2 升级：只清 key 形如 '<source>:<songId>:krc' 的条目（署名过滤只作用于 KRC），
   其余歌词缓存（LRC/YRC/TTML）未受污染，保留以免全量重取。 */
const store = e.target.transaction.objectStore(LYRICS_CACHE_STORE);
store.openCursor().onsuccess = ev => {
const cur = ev.target.result;
if (!cur) return;
if (typeof cur.key === 'string' && cur.key.slice(-4) === ':krc') cur.delete();
cur.continue();
};
}
};
req.onsuccess = e => { openLyricsDB._cached = e.target.result; resolve(e.target.result); };
req.onerror = e => reject(e.target.error);
});
}
function lyricsCacheKey(songId, source, type) { return normalizeMusicSource(source) + ':' + songId + ':' + type; }
async function getCachedLyrics(songId, source, type) {
try { const db = await openLyricsDB(); const ck = lyricsCacheKey(songId, source, type); return new Promise((resolve, reject) => { const tx = db.transaction(LYRICS_CACHE_STORE, 'readonly'); const req = tx.objectStore(LYRICS_CACHE_STORE).get(ck); req.onsuccess = () => {
const entry = req.result; if (!entry) return resolve(null);
/* TTL 检查 */
const ttlDays = parseInt(localStorage.getItem(LYRICS_CACHE_TTL_KEY) || LYRICS_CACHE_TTL_DEFAULT);
if (ttlDays > 0) {
const age = Date.now() - entry.timestamp;
if (age > ttlDays * 86400000) {
/* 过期，异步删除 */
const delTx = db.transaction(LYRICS_CACHE_STORE, 'readwrite'); delTx.objectStore(LYRICS_CACHE_STORE).delete(ck);
return resolve(null);
}
}
resolve(entry.data);
}; req.onerror = () => reject(req.error); }); } catch (e) { return null; }
}
async function setCachedLyrics(songId, source, type, data) {
try { const db = await openLyricsDB(); const ck = lyricsCacheKey(songId, source, type); return new Promise((resolve, reject) => { const tx = db.transaction(LYRICS_CACHE_STORE, 'readwrite'); tx.objectStore(LYRICS_CACHE_STORE).put({ cacheKey: ck, data, timestamp: Date.now() }); tx.oncomplete = () => { resolve(); }; tx.onerror = () => reject(tx.error); }); } catch (e) {}
}
const _origFetchLyrics = fetchLyrics;
fetchLyrics = async function(lyricId, source) {
const sid = lyricId || (currentSongData?.id); const src = source || currentSongData?.source || 'netease';
if (sid) { const c = await getCachedLyrics(sid, src, 'lyric'); if (c) { console.log('[LyricsCache] LRC 缓存命中:', sid, src); return c; } }
const r = await _origFetchLyrics(lyricId, source);
if (r && sid) { await setCachedLyrics(sid, src, 'lyric', r); console.log('[LyricsCache] LRC 已缓存:', sid, src); }
return r;
};
if (typeof fetchNeteaseLyricAll === 'function') {
const _origFetchNeteaseLyricAll = fetchNeteaseLyricAll;
fetchNeteaseLyricAll = async function(songId, options = {}) {
const bypassCache = !!options?.bypassCache;
if (songId && !bypassCache) { const c = await getCachedLyrics(songId, 'netease', 'yrc'); if (c) { console.log('[LyricsCache] YRC 缓存命中:', songId); return c; } }
const r = await _origFetchNeteaseLyricAll(songId, options);
if (r && songId) { await setCachedLyrics(songId, 'netease', 'yrc', r); console.log('[LyricsCache] YRC 已缓存:', songId); }
return r;
};
}
/* 歌词缓存统计 */
async function getLyricsCacheStats() {
try {
const db = await openLyricsDB();
return new Promise((resolve) => {
const tx = db.transaction(LYRICS_CACHE_STORE, 'readonly');
const req = tx.objectStore(LYRICS_CACHE_STORE).getAll();
req.onsuccess = () => {
const entries = req.result || [];
const songSet = new Set(); let totalBytes = 0;
entries.forEach(e => { if (e.data) { songSet.add(e.cacheKey.split(':')[1]); totalBytes += JSON.stringify(e.data).length + (e.cacheKey?.length || 0); } });
resolve({ songCount: songSet.size, entryCount: entries.length, sizeKB: (totalBytes / 1024).toFixed(1) });
};
req.onerror = () => resolve({ songCount: 0, entryCount: 0, sizeKB: '0.0' });
});
} catch (e) { return { songCount: 0, entryCount: 0, sizeKB: '0.0' }; }
}
/* 清空歌词缓存 */
async function clearAllLyricsCache() {
try {
const db = await openLyricsDB();
return new Promise((resolve, reject) => {
const tx = db.transaction(LYRICS_CACHE_STORE, 'readwrite');
tx.objectStore(LYRICS_CACHE_STORE).clear();
tx.oncomplete = () => resolve(true);
tx.onerror = () => reject(tx.error);
});
} catch (e) { return false; }
}
/* 包装 TTML 请求加入缓存 */
if (typeof fetchAMLLTTMLByNeteaseId === 'function') {
const _origFetchAMLLTTML = fetchAMLLTTMLByNeteaseId;
fetchAMLLTTMLByNeteaseId = async function(neteaseId, options = {}) {
const bypassCache = !!options?.bypassCache;
if (neteaseId && !bypassCache) { const c = await getCachedLyrics(neteaseId, 'amll', 'ttml'); if (c) { console.log('[LyricsCache] TTML 缓存命中:', neteaseId); return c; } }
const r = await _origFetchAMLLTTML(neteaseId, options);
if (r && neteaseId) { await setCachedLyrics(neteaseId, 'amll', 'ttml', r); console.log('[LyricsCache] TTML 已缓存:', neteaseId); }
return r;
};
}
/* 包装酷狗 KRC 请求加入缓存 */
if (typeof fetchKugouLyricsOnly === 'function') {
const _origFetchKugouLyrics = fetchKugouLyricsOnly;
fetchKugouLyricsOnly = async function(songName, artistName, hash) {
const k = hash || '';
	if (k) { const c = await getCachedLyrics(k, 'kugou', 'krc'); if (c) { console.log('[LyricsCache] KRC 缓存命中:', k); const parsed = typeof c === 'string' ? parseKugouKrc(c) : c; return filterLyricCredits(parsed); } }
	const r = await _origFetchKugouLyrics(songName, artistName, hash);
	/* 缓存未过滤数据、读取时过滤：开关切换与规则升级都不会被过滤态缓存永久污染（旧实现缓存的是过滤结果） */
	if (r && k) { await setCachedLyrics(k, 'kugou', 'krc', r); }
	return filterLyricCredits(r);
};
}
/* 歌词缓存 UI 交互 */
async function refreshLyricsCacheStats() {
const stats = await getLyricsCacheStats();
const el = document.getElementById('lyricsCacheStats');
if (el) el.textContent = `已缓存 ${stats.songCount} 首 / ${stats.sizeKB} KB`;
console.log('[LyricsCache] 统计:', JSON.stringify(stats));
}
(function setupLyricsCacheUI(){
/* 加载已保存的 TTL 设置 */
const savedTTL = localStorage.getItem(LYRICS_CACHE_TTL_KEY) || LYRICS_CACHE_TTL_DEFAULT;
const radios = document.querySelectorAll('input[name="lyricsCacheTTL"]');
radios.forEach(r => { r.checked = (r.value === savedTTL); });
radios.forEach(r => r.addEventListener('change', () => {
localStorage.setItem(LYRICS_CACHE_TTL_KEY, r.value);
const label = r.closest('label')?.querySelector('span')?.textContent || '';
showDynamicIslandToast(`歌词缓存有效期已设为 ${label}`, 1500);
}));
/* 刷新统计 */
refreshLyricsCacheStats();
/* 清空按钮 */
const clearBtn = document.getElementById('clearLyricsCacheBtn');
if (clearBtn) clearBtn.addEventListener('click', async () => {
if (!confirm('确定要清空所有歌词缓存吗？')) return;
await clearAllLyricsCache();
refreshLyricsCacheStats();
showDynamicIslandToast('歌词缓存已清空', 1500);
});
})();
/* ── 歌词大小快捷调节：歌词界面右上角 Aa 按钮 → 连续滑块（50%–150%，步进 5%）──
   通过 --lyrics-size-scale 乘数缩放主歌词界面与移动全屏字号（100% = 默认），
   localStorage 按设备记忆（lyricsSizeScale）；拖动实时预览，松手落盘。 */
(function setupLyricsSizeUI(){
  const LYRICS_SIZE_KEY = 'lyricsSizeScale';
  const SIZE_MIN = 50, SIZE_MAX = 150, SIZE_STEP = 5, SIZE_DEFAULT = 100;
  const rootEl = document.documentElement;
  const ui = document.getElementById('lyricsSizeUi');
  if (!ui) return;
  const trigger = document.getElementById('lyricsSizeTrigger');
  const popover = document.getElementById('lyricsSizePopover');
  const slider = document.getElementById('lyricsSizeSlider');
  const valueEl = document.getElementById('lyricsSizeValue');
  const resetBtn = document.getElementById('lyricsSizeReset');
  function clampPercent(pct) {
    const n = Math.round(Number(pct) / SIZE_STEP) * SIZE_STEP;
    return Math.min(SIZE_MAX, Math.max(SIZE_MIN, isFinite(n) ? n : SIZE_DEFAULT));
  }
  function applySizeScale(pct, persist) {
    const p = clampPercent(pct);
    rootEl.style.setProperty('--lyrics-size-scale', String(p / 100));
    if (slider) slider.value = String(p);
    if (valueEl) valueEl.textContent = p + '%';
    if (persist) { try { localStorage.setItem(LYRICS_SIZE_KEY, String(p)); } catch (_) {} }
    /* 字号变了 → 行高变了 → 必须重测，否则引擎的前缀和与旧通路的 metrics 都会失准
       （表现为「字号调大后行压叠」）。防抖在 scheduleLyricsRelayout 内部。 */
    scheduleLyricsRelayout();
    return p;
  }
  /* 启动即应用已保存比例（无保存/非法值回落 100%），避免首帧字号跳变 */
  applySizeScale(parseInt(localStorage.getItem(LYRICS_SIZE_KEY), 10), false);
  if (!trigger || !popover || !slider) return;
  let hideTimer = null;
  const showPopover = () => { clearTimeout(hideTimer); popover.classList.add('open'); trigger.classList.add('active'); };
  const hidePopover = () => { popover.classList.remove('open'); trigger.classList.remove('active'); };
  trigger.addEventListener('click', (e) => {
    e.stopPropagation();
    if (popover.classList.contains('open')) hidePopover(); else showPopover();
  });
  slider.addEventListener('input', () => applySizeScale(slider.value, false));
  /* 松手才写入 localStorage（input 高频触发不落盘） */
  slider.addEventListener('change', () => applySizeScale(slider.value, true));
  if (resetBtn) resetBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    applySizeScale(SIZE_DEFAULT, true);
    showDynamicIslandToast('歌词大小已恢复默认', 1200);
  });
  document.addEventListener('click', (e) => { if (!ui.contains(e.target)) hidePopover(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hidePopover(); });
  /* 桌面悬停场景：移出歌词区延迟收起，避免弹层闪消 */
  ui.addEventListener('mouseleave', () => { hideTimer = setTimeout(hidePopover, 600); });
  ui.addEventListener('mouseenter', () => clearTimeout(hideTimer));
})();

/* ================= 分享卡片（三模板）=================
 * 与旧实现的差别：
 * 1) 绘制前 await 字体就绪 —— canvas 的 font 一旦解析到后备字体就会固化字形，
 *    字体随后加载完成也不会重排（旧实现完全没有这一步，导致同一张卡片在
 *    不同网络条件下观感不一致）。
 * 2) 封面跨域时不再画"渐变色块 + Font Awesome 音符字符"，改为经自建 CORS 代理
 *    重新取图（实测可返回 ACAO，画布不被污染），代理也失败时才降级为配色版。
 * 3) 三套模板各自固定尺寸，不再强行 9:16。
 * 绘制逻辑在 js/lib/share-cards.js，本文件只负责取数据、等字体、导出。
 */
const SHARE_TEMPLATE_KEY = 'harmoniaShareTemplate';
const SHARE_FONTS = [
  '600 64px "PingFangSC-Semibold"',
  '400 64px "PingFangSC-Regular"',
  '600 64px "SFPro-Semibold"',
  '400 64px "SFPro-Regular"',
];
let _shareFontsPromise = null;
/* 当前选中的模板 id，从 localStorage 恢复。
   必须包 try：隐私模式/存储被禁时顶层 localStorage 访问会抛异常，
   而这是顶层代码，未捕获会让整个 main.js 停止执行（整站白屏）。 */
let shareTemplateId = (() => {
  try { return localStorage.getItem(SHARE_TEMPLATE_KEY) || 'lyric'; } catch (_) { return 'lyric'; }
})();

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
  const fallback = SC ? SC.normalizeAccent([255, 45, 85]) : [255, 45, 85];
  if (!SC || !img || !img.naturalWidth) return fallback;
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
    return fallback;
  }
}

/* 探测封面能否安全导出：先在 1x1 画布上画一下再读回，
   抛 SecurityError 说明该图会污染画布（此后 toBlob/toDataURL 全部失败）。
   这是浏览器的 canvas 安全策略，与版权无关。 */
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

/* 把跨域封面经自建 CORS 代理取成「可安全绘入 canvas」的图片。
 *
 * 为什么需要它：封面托管在网易云/酷狗 CDN 上，若响应没有
 * Access-Control-Allow-Origin，直接 new Image() 加载的图一旦 drawImage
 * 进 canvas 就会污染画布，toBlob/toDataURL 抛 SecurityError。
 * 项目已有自建代理（与歌词/智能过渡用的是同一个），实测它给图片响应
 * 返回 Access-Control-Allow-Origin: *，因此配上 crossOrigin='anonymous'
 * 加载后画布不会被污染，封面可以正常画进分享卡。
 *
 * 实测（1080x1080 封面，headless Chrome）：
 *   直连            -> 加载成功但导出 SecurityError
 *   代理+crossOrigin -> 加载 1.9MB / 导出 2.9MB PNG / 约 100ms
 *
 * 注意必须「先绑事件再赋 src」：先设 src 再绑 onload 会因图片在
 * 微任务里就已命中缓存而错过事件，导致误判为超时。
 *
 * 返回 Promise<HTMLImageElement|null>，失败返回 null 由调用方降级。 */
/* 把封面取成「可安全绘入 canvas」的图片。
 *
 * 为什么需要它：主 <img id="albumArt"> 元素没有 crossorigin 属性，
 * 以 no-cors 模式加载，一旦 drawImage 进 canvas 就会污染画布，
 * toBlob/toDataURL 抛 SecurityError。
 * （注意：这不是版权问题，是浏览器的 canvas 同源安全策略。）
 *
 * 做法：fetch 拿到字节 -> Blob -> objectURL。blob: URL 是同源的，
 * 从原理上不可能污染画布，比给 <img> 加 crossorigin 更可靠 ——
 * 后者依赖源站返回的 ACAO，且加载失败时难区分是网络问题还是 CORS 问题。
 *
 * 两条路径（实测均可行，2026-10-31）：
 *   直连：网易云 p*.music.126.net / 酷狗 imge.kugou.com 原生返回 ACAO:*
 *   代理：https://cors.harmoniamusicplayer.dpdns.org/api/proxy?url= 是项目自建，
 *         与歌词/智能过渡用的是同一个，实测对图片也返回 ACAO:*
 * 直连优先（少一跳、更快），失败再走代理。
 *
 * 返回 Promise<HTMLImageElement|null>，失败返回 null 由调用方降级。 */
const SHARE_COVER_PROXY = 'https://cors.harmoniamusicplayer.dpdns.org/api/proxy?url=';
const SHARE_COVER_FETCH_TIMEOUT = 8000;

function fetchCoverAsImage(url, timeoutMs) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = setTimeout(() => { try { controller?.abort(); } catch (_) {} }, timeoutMs);
  return fetch(url, {
    mode: 'cors',
    credentials: 'omit',
    cache: 'force-cache',
    signal: controller ? controller.signal : undefined,
  })
    .then((res) => (res.ok ? res.blob() : null))
    .then((blob) => {
      /* 代理可能把错误页当 200 返回 HTML，用 MIME 过滤 */
      if (!blob || !/^image\//.test(blob.type || '')) return null;
      const objUrl = URL.createObjectURL(blob);
      const img = new Image();
      return new Promise((resolve) => {
        img.onload = () => {
          /* 不在 onload 里 revoke：图片可能还被绘制流程引用，
             交给 GC 或下一次替换时回收（量很小，不值得为它加复杂度） */
          resolve(img.naturalWidth > 0 ? img : null);
        };
        img.onerror = () => { URL.revokeObjectURL(objUrl); resolve(null); };
        img.src = objUrl;
      });
    })
    .catch(() => null)
    .finally(() => clearTimeout(timer));
}

async function loadCoverViaProxy(url) {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  /* ① 直连（封面 CDN 实测原生带 ACAO） */
  const direct = await fetchCoverAsImage(url, SHARE_COVER_FETCH_TIMEOUT);
  if (direct) return direct;
  /* ② 自建代理兜底 */
  const proxied = await fetchCoverAsImage(
    SHARE_COVER_PROXY + encodeURIComponent(url),
    SHARE_COVER_FETCH_TIMEOUT,
  );
  return proxied || null;
}

/* 组装渲染环境。所有字段缺失时都给出安全的兜底值，渲染器不必再判空。 */
function buildShareEnv(templateId) {
  const SC = window.HarmoniaShareCards;
  const tpl = (SC?.TEMPLATES || []).find((t) => t.id === templateId) || SC?.TEMPLATES?.[0];
  const cover = (albumArt && albumArt.src && !albumArt.src.includes('data:image/gif')) ? albumArt : null;
  const now = new Date();

  /* 歌词：取当前播放位置附近的连续行 */
  let lyricLines = [];
  let lyricProgress = 0.62;
  try {
    const now0 = audioPlayer?.currentTime || 0;
    const idx = findActiveLyricIndex(now0);
    const texts = (amLyricsData || []).map((l) => l?.text || '');
    lyricLines = SC.pickLyricLines(texts, idx, 3);

    /* 逐字填充的进度必须按「这几行歌词自己的时间区间」算，不能拿整首歌的
       currentTime/duration —— 后者在歌曲开头会把前 8% 的字点亮、其余全暗，
       视觉上像是"歌词被吃掉一半"。取选中行的首行起点到末行结束，
       并把当前播放时刻映射到该区间内。 */
    if (lyricLines.length && Array.isArray(amLyricsData) && amLyricsData.length) {
      /* 找到这几行在原始数组中的位置（pickLyricLines 会跳过空行，需按文本重定位） */
      const firstText = lyricLines[0];
      let startIdx = -1;
      for (let k = Math.max(0, idx - 2); k < Math.min(amLyricsData.length, idx + 6); k += 1) {
        if ((amLyricsData[k]?.text || '').trim() === firstText) { startIdx = k; break; }
      }
      if (startIdx >= 0) {
        const startSec = Number(amLyricsData[startIdx]?.time);
        /* 末行结束 = 第 (startIdx + lyricLines.length) 行的时间，找不到则用 duration */
        const endLineIdx = Math.min(amLyricsData.length - 1, startIdx + lyricLines.length);
        let endSec = Number(amLyricsData[endLineIdx]?.time);
        if (!isFinite(endSec) || endSec <= startSec) {
          endSec = isFinite(audioPlayer?.duration) && audioPlayer.duration > 0
            ? audioPlayer.duration : startSec + 10;
        }
        if (isFinite(startSec) && endSec > startSec) {
          lyricProgress = Math.max(0, Math.min(1, (now0 - startSec) / (endSec - startSec)));
        }
      }
    }
  } catch (_) { lyricLines = []; }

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

/* 按模板尺寸重建画布并绘制。async 因为要等字体、可能要等代理取图。 */
async function renderShareCard(templateId) {
  const SC = window.HarmoniaShareCards;
  if (!SC || !posterCanvas) return;
  const tpl = SC.TEMPLATES.find((t) => t.id === templateId) || SC.TEMPLATES[0];
  shareTemplateId = tpl.id;
  try { localStorage.setItem(SHARE_TEMPLATE_KEY, tpl.id); } catch (_) {}

  /* 画布尺寸必须与模板一致，否则预览比例和导出的图都会错 */
  if (posterCanvas.width !== tpl.width || posterCanvas.height !== tpl.height) {
    posterCanvas.width = tpl.width;
    posterCanvas.height = tpl.height;
  }
  posterCanvas.style.aspectRatio = tpl.width + ' / ' + tpl.height;

  await ensureShareFontsReady();

  const ctx = posterCanvas.getContext('2d');
  const env = buildShareEnv(tpl.id);

  /* 封面处理（三级）：
     1 当前封面本来就能导出 -> 直接用，零额外网络
     2 不能导出 -> 经自建 CORS 代理重取一份可绘制的图（实测可行）
     3 代理也失败 -> 渲染器内部走配色渐变兜底，并如实告知原因
     第 2 步是修掉旧实现的关键：以前探测到污染就立刻降级，
     实际上项目早就有能返回 ACAO 的代理，封面完全取得回来。 */
  if (env.cover && !env.coverUsable) {
    const proxied = await loadCoverViaProxy(env.cover.src);
    if (proxied) {
      env.cover = proxied;
      env.coverUsable = true;
      /* 主色也要按代理图重算：原图取色同样受污染限制 */
      env.accent = extractCoverAccent(proxied);
    }
  }

  try {
    tpl.render(ctx, env);
    /* 走到这里仍不可用，说明代理也没成功。
       文案必须说清是「跨域限制」而不是「版权」—— 后者会让人以为图片有法律问题。 */
    if (env.cover && !env.coverUsable) {
      showDynamicIslandToast('封面跨域受限，已用配色版替代', 2600);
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
  if (id === shareTemplateId && posterCanvas?.width) return;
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
  const c = posterCanvas; if (!c) return;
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

if (shareBtn) shareBtn.addEventListener('click', openPosterModal);
if (posterModalClose) posterModalClose.addEventListener('click', closePosterModal);
if (posterModalOverlay) posterModalOverlay.addEventListener('click', e => { if (e.target === posterModalOverlay) closePosterModal(); });
if (posterDownloadBtn) posterDownloadBtn.addEventListener('click', downloadPoster);
if (posterCopyBtn) posterCopyBtn.addEventListener('click', copyPoster);
/* 模板切换：事件委托，避免模板增减时改多处 */
document.querySelectorAll('[data-share-template]').forEach((btn) => {
  btn.addEventListener('click', () => selectShareTemplate(btn.dataset.shareTemplate));
});
syncShareTemplateButtons();
window.pipGetPlaylist = function() { return JSON.parse(JSON.stringify(getActivePlaylistArray())); };
window.pipGetCurrentPlayingId = function() { return currentPlayingId; };
window.pipGetPlayMode = function() { return currentPlayMode; };
window.pipCyclePlayMode = function() {
  /* 迷你播放器：顺序切换 列表循环 → 随机播放 → 单曲循环 → 列表循环 */
  cyclePlayMode();
};
function cyclePlayMode() {
  if (currentPlayMode === 'normal') {
    currentPlayMode = 'shuffle';
    showDynamicIslandToast('随机播放已开启', 1500);
  } else if (currentPlayMode === 'shuffle') {
    currentPlayMode = 'repeat';
    showDynamicIslandToast('单曲循环已开启', 1500);
  } else {
    currentPlayMode = 'normal';
    showDynamicIslandToast('列表循环', 1500);
  }
  updatePlayModeUI();
}
window.pipRemoveFromPlaylist = function(index) { removeFromPlaylist(index); };
window.pipPlayFromPlaylist = function(index) { playFromPlaylist(index); };
window.pipIsPlaying = function() { return isPlaying; };
window.pipGetCurrentSongInfo = function() { return currentSongInfo ? { name: currentSongInfo.name, artist: currentSongInfo.artist } : null; };
const PIP_SUPPORTED = typeof documentPictureInPicture !== 'undefined';
function buildPipContent() {
const songName = currentSongInfo?.name || 'Harmonia';
const rawArtist = (currentSongInfo?.artist || '').replace(/^[^·]*·\s*/, '');
const isPlayingNow = isPlaying;
return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title></title>
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css" />
<style>
*{margin:0;padding:0;box-sizing:border-box;}
body{font-family:-apple-system,'Segoe UI','Microsoft YaHei',sans-serif;background:#0a0a0a;color:#fff;height:100vh;overflow:hidden;user-select:none;-webkit-user-select:none;}
.pip-wrapper{display:flex;flex-direction:column;height:100vh;position:relative;}
.pip-artwork{position:relative;flex:1;overflow:hidden;min-height:0;background:#111;display:flex;flex-direction:column;}
.pip-artwork-stage{position:relative;flex:1;overflow:hidden;min-height:0;}
.pip-artwork-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;}
.pip-artwork-placeholder{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:72px;color:rgba(255,255,255,0.08);}
.pip-artwork-controls{position:absolute;bottom:0;left:0;right:0;z-index:4;display:flex;justify-content:center;align-items:center;gap:20px;padding:20px 16px;background:linear-gradient(transparent,rgba(0,0,0,0.7));}
.pip-ctrl-btn{width:42px;height:42px;border-radius:50%;background:rgba(255,255,255,0.085);border:1px solid rgba(255,255,255,0.22);color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;font-size:16px;backdrop-filter:blur(42px) saturate(140%) contrast(105%);-webkit-backdrop-filter:blur(42px) saturate(140%) contrast(105%);box-shadow:inset 0 1.5px 0 rgba(255,255,255,0.38),inset 0 -1px 0 rgba(0,0,0,0.25);}
.pip-ctrl-play{position:absolute;top:6px;left:6px;width:52px;height:52px;font-size:22px;background:rgba(255,255,255,0.085);border-color:rgba(255,255,255,0.22);backdrop-filter:blur(42px) saturate(140%) contrast(105%);-webkit-backdrop-filter:blur(42px) saturate(140%) contrast(105%);z-index:1;}
.pip-play-wrap{position:relative;width:64px;height:64px;display:flex;align-items:center;justify-content:center;flex-shrink:0;}
.pip-progress-ring{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;transform:rotate(-90deg);}
.pip-progress-track{fill:none;stroke:rgba(255,255,255,0.18);stroke-width:3;}
.pip-progress-fill{fill:none;stroke:#1DB954;stroke-width:3;stroke-dasharray:163.36;stroke-dashoffset:163.36;stroke-linecap:round;transition:stroke-dashoffset 0.3s linear;}
.pip-play-wrap{position:relative;width:64px;height:64px;display:flex;align-items:center;justify-content:center;flex-shrink:0;}
.pip-info-bar{display:flex;align-items:center;gap:10px;padding:10px 14px;background:rgba(0,0,0,0.5);border-top:1px solid rgba(255,255,255,0.04);flex-shrink:0;}
.pip-info-text{flex:1;min-width:0;overflow:hidden;}
.pip-info-title{font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#fff;}
.pip-info-artist{font-size:11px;color:rgba(255,255,255,0.45);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:1px;}
.pip-info-actions{display:flex;align-items:center;gap:6px;flex-shrink:0;}
.pip-info-btn{width:32px;height:32px;border-radius:50%;background:rgba(255,255,255,0.08);border:none;color:rgba(255,255,255,0.55);cursor:pointer;display:flex;align-items:center;justify-content:center;font-size:13px;transition:all 0.15s;}
.pip-info-btn:hover{background:rgba(255,255,255,0.15);color:#fff;}
.pip-info-btn.active{background:rgba(29,185,84,0.15);color:#1DB954;}
/* ===== 歌词胶囊（顶部液态玻璃） ===== */
.pip-lyrics-pill{position:absolute;top:12px;left:50%;transform:translateX(-50%);z-index:5;display:flex;flex-direction:column;align-items:center;gap:2px;max-width:calc(100% - 96px);padding:7px 16px;border-radius:20px;background:var(--pip-glass-bg,rgba(24,24,28,0.5));backdrop-filter:blur(42px) saturate(140%) contrast(105%);-webkit-backdrop-filter:blur(42px) saturate(140%) contrast(105%);border:1px solid var(--pip-glass-border,rgba(255,255,255,0.22));box-shadow:0 12px 35px rgba(0,0,0,0.45),inset 0 1.5px 0 rgba(255,255,255,0.18),inset 0 -1px 0 rgba(0,0,0,0.25);text-shadow:0 1px 3px rgba(0,0,0,0.6);transition:opacity .35s ease,transform .35s ease;pointer-events:none;color:var(--pip-fg,#fff);}
.pip-lyrics-pill.hidden{opacity:0;transform:translateX(-50%) translateY(-8px);}
.pip-lyric-block{display:flex;flex-direction:column;align-items:stretch;max-width:100%;}
.pip-lyric-main{font-size:13px;font-weight:700;white-space:nowrap;max-width:100%;overflow:hidden;text-align:center;}
.pip-lyric-inner{display:inline-block;white-space:nowrap;transition:transform .35s cubic-bezier(.25,.8,.25,1);will-change:transform;}
.pip-lyric-trans{font-size:9px;font-weight:400;opacity:.5;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis;text-align:center;margin-top:1px;}
.pip-lyric-trans>span{display:inline-block;white-space:nowrap;transition:transform .35s ease;will-change:transform}
.pip-lyric-trans>span:empty{display:none}
.pip-lyric-append{display:grid;grid-template-rows:0fr;font-size:11px;font-weight:600;max-width:100%;opacity:0;transform:translateY(-4px);transition:grid-template-rows .35s cubic-bezier(.23,1,.32,1),opacity .35s ease,transform .35s ease;}
.pip-lyric-append.is-on{grid-template-rows:1fr;opacity:.55;transform:translateY(0);}
.pip-lyric-append-body{overflow:hidden;min-height:0;text-align:center;}
.pip-lyric-append-inner{display:inline-block;white-space:nowrap;transition:transform .35s cubic-bezier(.25,.8,.25,1);}
.pip-lyric-append-trans{display:block;font-size:9px;font-weight:400;opacity:.5;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis;text-align:center;margin-top:1px;}
.pip-word{position:relative;display:inline-block;white-space:pre;color:var(--pip-fg-dim,rgba(255,255,255,0.35));}
.pip-word::after{content:attr(data-t);position:absolute;left:0;top:0;width:var(--p,0%);overflow:hidden;white-space:pre;color:var(--pip-fg,#fff);pointer-events:none;}
.pip-mode-btn{position:relative;font-size:14px;}
.pip-playlist-panel{position:absolute;top:0;right:-100%;width:100%;height:100%;background:#0f0f0f;z-index:10;transition:right 0.3s cubic-bezier(0.4,0,0.2,1);display:flex;flex-direction:column;}
.pip-playlist-panel.open{right:0;}
.pip-playlist-header{display:flex;gap:6px;padding:10px 12px;border-bottom:1px solid rgba(255,255,255,0.04);flex-shrink:0;}
.pip-playlist-search{flex:1;padding:7px 10px;border-radius:6px;border:none;background:rgba(255,255,255,0.06);color:#fff;font-size:12px;outline:none;}
.pip-playlist-search::placeholder{color:rgba(255,255,255,0.25);}
.pip-playlist-search:focus{background:rgba(255,255,255,0.1);}
.pip-playlist-close-btn{padding:6px 10px;border-radius:6px;border:none;background:rgba(255,255,255,0.06);color:rgba(255,255,255,0.5);cursor:pointer;font-size:11px;transition:all 0.15s;}
.pip-playlist-close-btn:hover{background:rgba(255,255,255,0.12);color:#fff;}
.pip-playlist-list{flex:1;overflow-y:auto;padding:4px 0;}
.pip-playlist-item{display:flex;align-items:center;gap:8px;padding:8px 12px;cursor:pointer;transition:background 0.1s;border-left:3px solid transparent;}
.pip-playlist-item:hover{background:rgba(255,255,255,0.04);}
.pip-playlist-item.playing{background:rgba(29,185,84,0.06);border-left-color:#1DB954;}
.pip-playlist-item .pip-pl-num{width:20px;text-align:center;font-size:11px;color:rgba(255,255,255,0.25);flex-shrink:0;}
.pip-playlist-item.playing .pip-pl-num{color:#1DB954;}
.pip-playlist-item .pip-pl-info{flex:1;min-width:0;}
.pip-playlist-item .pip-pl-name{font-size:12px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:rgba(255,255,255,0.85);}
.pip-playlist-item.playing .pip-pl-name{color:#1DB954;}
.pip-playlist-item .pip-pl-artist{font-size:10px;color:rgba(255,255,255,0.35);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.pip-playlist-item .pip-pl-remove{width:24px;height:24px;border:none;background:none;color:rgba(255,255,255,0.2);cursor:pointer;font-size:14px;border-radius:50%;display:flex;align-items:center;justify-content:center;flex-shrink:0;transition:all 0.15s;}
.pip-playlist-item .pip-pl-remove:hover{color:#ff4d4d;background:rgba(255,77,77,0.1);}
.pip-playlist-empty{padding:30px 0;text-align:center;color:rgba(255,255,255,0.2);font-size:12px;}
.player-song-info{
text-align:left !important;
margin:6px 0 14px !important;
width:420px !important;
max-width:420px !important;
}
.player-song-info .now-playing-title{
font-size:17px !important;
font-weight:700 !important;
color:rgba(255,255,255,0.88) !important;
white-space:nowrap !important;
overflow:hidden !important;
text-overflow:ellipsis !important;
max-width:420px !important;
text-align:left !important;
-webkit-user-select:text !important;
user-select:text !important;
margin:0 !important;
}
.player-song-info .now-playing-artist{
font-size:13px !important;
font-weight:500 !important;
color:rgba(255,255,255,0.45) !important;
white-space:nowrap !important;
overflow:hidden !important;
text-overflow:ellipsis !important;
max-width:420px !important;
text-align:left !important;
margin-top:2px !important;
-webkit-user-select:text !important;
user-select:text !important;
display:block !important;
}
.progress-section{
width:420px !important;
margin:0 auto !important;
}
.progress-container{
width:100% !important;
margin-bottom:2px !important;
position:relative !important;
}
.progress-bar{
width:100% !important;
height:4px !important;
background:rgba(255,255,255,0.2) !important;
border-radius:10px !important;
overflow:visible !important;
cursor:pointer !important;
}
.progress-container:hover .progress-bar{height:6px !important;}
.progress-meta{
display:flex !important;
align-items:center !important;
justify-content:space-between !important;
width:100% !important;
margin-top:6px !important;
}
.progress-meta .time-current,
.progress-meta .time-duration{
color:rgba(255,255,255,0.4) !important;
font-size:11px !important;
font-weight:500 !important;
letter-spacing:0.2px !important;
}
.quality-badge{
font-size:10px !important;
font-weight:600 !important;
color:rgba(255,255,255,0.4) !important;
text-align:center !important;
margin-top:8px !important;
letter-spacing:0.3px !important;
cursor:default !important;
user-select:none !important;
background:rgba(255,255,255,0.06) !important;
display:block !important;
padding:2px 8px !important;
border-radius:10px !important;
border:1px solid rgba(255,255,255,0.08) !important;
width:fit-content !important;
margin-left:auto !important;
margin-right:auto !important;
}
.controls{
display:flex !important;
justify-content:center !important;
align-items:center !important;
gap:20px !important;
margin:16px auto 0 !important;
width:100% !important;
}
.control-button{
background:rgba(255,255,255,0.085) !important;backdrop-filter:blur(42px) saturate(140%) contrast(105%) !important;-webkit-backdrop-filter:blur(42px) saturate(140%) contrast(105%) !important;border:1px solid rgba(255,255,255,0.22) !important;
color:var(--text-dark) !important;
font-size:24px !important;
cursor:pointer !important;
width:50px !important;
height:50px !important;
display:flex !important;
align-items:center !important;
justify-content:center !important;
border-radius:var(--border-radius-full) !important;
transition:var(--transition-liquid) !important;
box-shadow:0 12px 35px rgba(0,0,0,0.45),var(--glass-inner-glow) !important;
}
.control-button:hover{
background:rgba(255,255,255,0.10) !important;
transform:scale(1.06) !important;
box-shadow:0 18px 45px rgba(0,0,0,0.5),inset 0 1px 0 rgba(255,255,255,0.45) !important;
}
.play-button{
width:70px !important;
height:70px !important;
font-size:30px !important;
border-radius:var(--border-radius-full) !important;
box-shadow:0 6px 20px rgba(255,45,85,0.4) !important;
background:linear-gradient(135deg,rgba(255,45,85,0.8),rgba(255,55,95,0.7)) !important;
color:#fff !important;
}
.play-button:hover{
background:linear-gradient(135deg,#ff375f,#ff2d55) !important;
transform:scale(1.08) !important;
}
.play-mode-btn{
background:rgba(255,255,255,0.085) !important;backdrop-filter:blur(42px) saturate(140%) contrast(105%) !important;-webkit-backdrop-filter:blur(42px) saturate(140%) contrast(105%) !important;border:1px solid rgba(255,255,255,0.22) !important;
color:var(--text-muted-dark) !important;
font-size:20px !important;
cursor:pointer !important;
width:50px !important;
height:50px !important;
display:flex !important;
align-items:center !important;
justify-content:center !important;
border-radius:var(--border-radius-full) !important;
transition:var(--transition-liquid) !important;
box-shadow:0 12px 35px rgba(0,0,0,0.45),var(--glass-inner-glow) !important;
}
.play-mode-btn:hover{
background:rgba(255,255,255,0.15) !important;
color:var(--primary-color) !important;
transform:scale(1.06) !important;
}
.shuffle-btn{
width:40px !important;
height:40px !important;
font-size:16px !important;
}
.share-btn{
width:40px !important;
height:40px !important;
font-size:16px !important;
}
.volume-bar{
display:flex !important;
align-items:center !important;
gap:8px !important;
margin:10px auto 0 !important;
width:420px !important;
}
.volume-bar i{
color:rgba(255,255,255,0.4) !important;
font-size:12px !important;
}
.volume-bar .volume-slider{
flex:1 !important;
-webkit-appearance:none !important;
height:4px !important;
background:rgba(255,255,255,0.18) !important;
border-radius:999px !important;
outline:none !important;
cursor:pointer !important;
}
.volume-bar .volume-slider::-webkit-slider-thumb{
-webkit-appearance:none !important;
appearance:none !important;
width:14px !important;
height:14px !important;
border-radius:50% !important;
background:rgba(255,255,255,0.9) !important;
cursor:grab !important;
box-shadow:0 4px 12px rgba(0,0,0,0.4) !important;
transition:all 0.2s !important;
}
/* ========== 新卡片式播放控件布局（完全复刻附件） ========== */
</style></head><body>
<div class="pip-wrapper">
<!-- 专辑图 -->
<div class="pip-artwork" id="pipArtwork">
<!-- 歌词胶囊 -->
<div class="pip-lyrics-pill ${localStorage.getItem('miniPlayerLyricsPillEnabled') === 'false' ? 'hidden' : ''}" id="pipLyricsPill">
<div class="pip-lyric-block">
<div class="pip-lyric-main"><span class="pip-lyric-inner" id="pipLyricMainInner"></span></div>
<div class="pip-lyric-trans" id="pipLyricMainTrans"><span id="pipLyricMainTransInner"></span></div>
</div>
<div class="pip-lyric-append" id="pipLyricAppend"><div class="pip-lyric-append-body"><span class="pip-lyric-append-inner" id="pipLyricAppendInner"></span><span class="pip-lyric-append-trans" id="pipLyricAppendTrans"></span></div></div>
</div>
<div class="pip-artwork-stage">
<div class="pip-artwork-placeholder" id="pipArtPlaceholder"><i class="fas fa-music"></i></div>
</div>
<div class="pip-artwork-controls">
<button class="pip-ctrl-btn" id="pipPrev" title="上一首" aria-label="上一首"><i class="fas fa-backward"></i></button>
<div class="pip-play-wrap">
<svg class="pip-progress-ring" viewBox="0 0 60 60" aria-hidden="true"><circle class="pip-progress-track" cx="30" cy="30" r="26" /><circle class="pip-progress-fill" id="pipProgressFill" cx="30" cy="30" r="26" /></svg>
<button class="pip-ctrl-btn pip-ctrl-play" id="pipPlay" aria-label="播放/暂停">${isPlayingNow ? '<i class="fas fa-pause"></i>' : '<i class="fas fa-play"></i>'}</button>
</div>
<button class="pip-ctrl-btn" id="pipNext" title="下一首" aria-label="下一首"><i class="fas fa-forward"></i></button>
</div>
</div>
<!-- 信息栏 -->
<div class="pip-info-bar">
<div class="pip-info-text">
<div class="pip-info-title" id="pipTitle">${escapeHtml(songName)}</div>
<div class="pip-info-artist" id="pipArtist">${escapeHtml(rawArtist)}</div>
</div>
<div class="pip-info-actions">
<button class="pip-info-btn pip-mode-btn" id="pipModeBtn" title="播放模式" aria-label="切换播放模式"><i class="fas fa-repeat"></i></button>
<button class="pip-info-btn" id="pipListBtn" title="播放列表" aria-label="打开播放列表">☰</button>
</div>
</div>
<!-- 播放列表面板 -->
<div class="pip-playlist-panel" id="pipPlaylistPanel">
<div class="pip-playlist-header">
<input type="text" class="pip-playlist-search" id="pipSearchInput" placeholder="搜索播放列表..." />
<button class="pip-playlist-close-btn" id="pipPlaylistClose">✕</button>
</div>
<div class="pip-playlist-list" id="pipPlaylistList"></div>
</div>
</div>
<script>
const $=id=>document.getElementById(id);
let pipData={playlist:[],currentId:null,isPlaying:false,searchQuery:''};
let pipLastProgressPercent=-1;
/* P3-3: 本地 escapeHtml 已删除——文件尾部保留唯一委托版 escapeHtml → HarmoniaLib.escapeHtml
   （H7 兜底保证 pure.js 缺失时 HarmoniaLib 仍有最小实现；重复定义属死代码且易漂移） */
let coverLoaded=false;
function updateCover(){
if(window.__pipCoverUrl && !coverLoaded){
const img=new Image();
img.onload=()=>{
const ph=$('pipArtPlaceholder');ph.style.display='none';
/* 移除旧封面节点，防止窗口内无限累积 */
const oldImg=$('pipArtImg');if(oldImg)oldImg.remove();
const el=document.createElement('img');el.src=window.__pipCoverUrl;el.className='pip-artwork-img';el.id='pipArtImg';
const stage=$('pipArtwork').querySelector('.pip-artwork-stage')||$('pipArtwork');stage.insertBefore(el,ph);
coverLoaded=true;
};
img.src=window.__pipCoverUrl;
}
}
updateCover();
window.updatePipCover=function(url){window.__pipCoverUrl=url;coverLoaded=false;updateCover();};
// ===== 歌词胶囊（迷你播放器顶部） =====
var _pillWords=[],_pillAppendWords=[],_pillBaseTime=0,_pillPlaying=false;
var pipEl=function(id){return document.getElementById(id);};
window.updatePipTheme=function(r,g,b,dark){
/* 玻璃底色钳制（问题#5）：浅色封面下"封面主色玻璃+文字"对比不足会不可读。
   文字固定白色，玻璃按亮度等比压暗（亮度>82 时压到 82），配描边+文字阴影兜底。 */
var pill=pipEl('pipLyricsPill'); if(!pill)return;
r=+r||0;g=+g||0;b=+b||0;
var L=0.299*r+0.587*g+0.114*b;
var k=L>82?(82/(L||1)):1;
pill.style.setProperty('--pip-fg','#fff');
pill.style.setProperty('--pip-fg-dim','rgba(255,255,255,0.58)');
pill.style.setProperty('--pip-glass-bg','rgba('+Math.round(r*k)+','+Math.round(g*k)+','+Math.round(b*k)+',0.45)');
pill.style.setProperty('--pip-glass-border','rgba(255,255,255,0.22)');
};
function pipFillWords(el,words,ct){
for(var k=0;k<words.length;k++){
var w=words[k];var dur=Math.max(w.e-w.s,0.001);
var p=ct<=w.s?0:(ct>=w.e?100:((ct-w.s)/dur)*100);
if(el.children[k])el.children[k].style.setProperty('--p',p+'%');
}
}
function pipScrollFollow(el,words,ct){
// 滚动缓存按行独立挂载（主行/追加行互不干扰）
var ps=getComputedStyle(el.parentElement);
var wrapW=el.parentElement.getBoundingClientRect().width-(parseFloat(ps.paddingLeft)||0)-(parseFloat(ps.paddingRight)||0);
if(Math.abs(wrapW-(el.__wrapW||0))>0.5&&el.__maxScroll!=null)el.__maxScroll=null;
if(wrapW>0)el.__wrapW=wrapW;
var total=0;for(var k=0;k<words.length;k++)total+=(el.children[k]?el.children[k].offsetWidth||0:0);
if(total>el.__wrapW&&el.__wrapW>0&&el.children.length){
var lastIdx=words.length-1;
if(el.__maxScroll==null)el.__maxScroll=el.children[lastIdx].getBoundingClientRect().right-el.children[0].getBoundingClientRect().left-el.__wrapW;
var trueMax=Math.max(0,el.__maxScroll);
var activeIdx=-1;
for(var k=0;k<words.length;k++){if(ct>=words[k].s&&ct<words[k].e){activeIdx=k;break;}}
if(activeIdx<0){
// DLP 三分支兜底：词间空隙时保持最后一个 s<=ct 的词，不跳行尾
if(ct<words[0].s)activeIdx=0;
else if(ct>=words[lastIdx].e)activeIdx=lastIdx;
else{activeIdx=0;for(var k=0;k<words.length;k++){if(words[k].s<=ct)activeIdx=k;else break;}}
}
var cum=0;for(var k=0;k<activeIdx;k++)cum+=(el.children[k]?el.children[k].offsetWidth||0:0);
var w=words[activeIdx];var dur=Math.max(w.e-w.s,0.001);
cum+=(el.children[activeIdx]?el.children[activeIdx].offsetWidth||0:0)*(ct<=w.s?0:(ct>=w.e?1:(ct-w.s)/dur));
	var target=cum-el.__wrapW/2;if(activeIdx===lastIdx)target=trueMax;
	target=Math.max(0,Math.min(target,trueMax));
	el.style.transform='translateX('+(-target)+'px)';
	el.parentElement.style.textAlign='left'; // 滚动时正文贴左，与 DLP 同款
	}else{el.style.transform='';el.parentElement.style.textAlign='center';} // 适配宽度时正文居中
	}
function pipRenderLine(el,words,ct,scroll){
var sig=words?words.map(function(w){return w.t;}).join(' '):'';
if(!words||!words.length){el.innerHTML='';el.__sig='';return;}
	if(sig!==el.__sig){
	el.style.transition='none';
	// 复用已有 span 节点：高频行切换时反复创建/销毁节点会累积垃圾触发 GC 长暂停
	if(el.children.length===words.length){
	for(var k=0;k<words.length;k++){var _sp=el.children[k];var _wt=words[k].t;if(_sp.textContent!==_wt){_sp.textContent=_wt;_sp.setAttribute('data-t',_wt);} _sp.style.setProperty('--p','0%');}
	}else{
	el.innerHTML='';
	words.forEach(function(w){
	var s=document.createElement('span');
	s.className='pip-word';s.textContent=w.t;s.setAttribute('data-t',w.t);
	el.appendChild(s);
	});
	}
	el.__sig=sig;
el.__maxScroll=null; // 换行后滚动上限必须失效（上一行的 trueMax 不适用新行）
el.style.transform=''; // 重置旧偏移，避免新行从左平移进入（DLP 同款）
void el.offsetHeight;
el.style.transition='';
}
pipFillWords(el,words,ct);
if(scroll)pipScrollFollow(el,words,ct);
}
window.updatePipLyrics=function(data){
window.__pipLastSyncPerf=performance.now();
var pill=pipEl('pipLyricsPill');if(!pill)return;
var fg=data&&data.fg||null;
var append=data&&data.append||null;
_pillBaseTime=data.ct||0;_pillPlaying=!!data.playing;
var mainEl=pipEl('pipLyricMainInner'),appEl=pipEl('pipLyricAppendInner');
if(!fg){
pill.classList.add('hidden');
mainEl.innerHTML='';mainEl.__sig='';
appEl.innerHTML='';appEl.__sig='';
// 只清内层 span 文本(:empty 自动隐藏)——不能清 div.textContent,否则会删除滚动载体 span,后续翻译渲染退化到 div 上导致滚动 transform 带着 div 平移出胶囊
var _ptiClr=pipEl('pipLyricMainTransInner');if(_ptiClr)_ptiClr.textContent='';
pipEl('pipLyricAppendTrans').textContent='';
pipEl('pipLyricAppend').classList.remove('is-on');
_pillWords=[];_pillAppendWords=[];
return;
}
pill.classList.remove('hidden');
	_pillWords=fg.words||[];
	pipRenderLine(mainEl,_pillWords,_pillBaseTime,true);
	// 主行翻译:写入内层 span(滚动用),缓存行时间轴(与 DLP 翻译滚动同款)
	var _pt=pipEl('pipLyricMainTrans'),_pti=pipEl('pipLyricMainTransInner')||_pt;
	var _nt=fg.translation||'';
	if(_pti.textContent!==_nt){
	_pti.textContent=_nt;
	(updatePipLyrics)._transMax=null;
	if(_pti.style.transform){ _pti.style.transition='none'; _pti.style.transform=''; void _pti.offsetHeight; _pti.style.transition=''; }
	if(_pt.style.textAlign!=="center")_pt.style.textAlign="center";
	}
	_pt.style.display=_nt?'':'none';
	(updatePipLyrics)._transTime=fg.time||0;
	(updatePipLyrics)._transEnd=_pillWords.length?(_pillWords[_pillWords.length-1].e||0):0;
	if((updatePipLyrics)._transEnd<=(updatePipLyrics)._transTime)(updatePipLyrics)._transEnd=(updatePipLyrics)._transTime+5;
if(append&&append.words&&append.words.length){
_pillAppendWords=append.words;
pipRenderLine(appEl,_pillAppendWords,_pillBaseTime,false); // 追加行正文不滚动:居中(超宽居中截断,与 DLP 次要行同款),避免正文贴左与翻译首字对齐
	// 追加行翻译:居中显示(超宽时 ellipsis 截断,与 DLP 次要行同款;不滚动,避免贴左不居中)
	var _pat=pipEl('pipLyricAppendTrans');
	var _ant=append.translation||'';
	if(_pat.textContent!==_ant){
	_pat.textContent=_ant;
	if(_pat.style.transform){ _pat.style.transition='none'; _pat.style.transform=''; void _pat.offsetHeight; _pat.style.transition=''; }
	if(_pat.style.textAlign!=="center")_pat.style.textAlign="center";
	}
	_pat.style.display=_ant?'':'none';
	pipEl('pipLyricAppend').classList.add('is-on');
}else{
_pillAppendWords=[];
appEl.innerHTML='';appEl.__sig='';
pipEl('pipLyricAppendTrans').textContent='';
pipEl('pipLyricAppend').classList.remove('is-on');
}
};
(function pipPillAnimLoop(){
var _last=0;
var _raf=0;
/* F5（性能）: 守卫前置——不播放/无歌词时彻底停帧（原实现无条件自续 rAF，
   PiP 空闲也保持 60fps 活跃帧管线，与主窗口同进程同主线程，白白占电）。
   恢复播放/新歌词到达时由 updatePipLyrics 调 window.__pipPillWake() 重新点火。 */
function tick(ts){
if(!_pillPlaying||!_pillWords.length){_raf=0;return;}
if(ts-_last<33){_raf=requestAnimationFrame(tick);return;}
_last=ts;
var elapsed=(performance.now()-window.__pipLastSyncPerf)/1000;
var songTime=_pillBaseTime+elapsed;if(songTime<0)songTime=0;
	pipRenderLine(pipEl('pipLyricMainInner'),_pillWords,songTime,true);
		if(_pillAppendWords.length)pipRenderLine(pipEl('pipLyricAppendInner'),_pillAppendWords,songTime,false); // 追加行正文不滚动(居中),2026-08-05 修复首字贴左
		// 主行翻译过长时进度滚动:当前播放位置居中于容器(开头靠左、中段居中、结尾靠右,与歌词行滚动一致)
		var _pt3=pipEl('pipLyricMainTrans'),_pti3=pipEl('pipLyricMainTransInner')||_pt3;
		if(_pt3&&_pti3){
		var _ptW3=_pti3.scrollWidth||0;
		if((updatePipLyrics)._transPad==null){ var _ps3=getComputedStyle(_pt3); (updatePipLyrics)._transPad=(parseFloat(_ps3.paddingLeft)||0)+(parseFloat(_ps3.paddingRight)||0); }
		var _ptBox3=_pt3.getBoundingClientRect().width-(updatePipLyrics)._transPad;
		var _ptWrap0=(updatePipLyrics)._transWrap||0;
		if(Math.abs(_ptBox3-_ptWrap0)>0.5){(updatePipLyrics)._transWrap=_ptBox3;(updatePipLyrics)._transMax=null;}
		var _ptMax3=Math.max(0,_ptW3-_ptBox3);
		if(_ptMax3>0){
		if((updatePipLyrics)._transMax==null){(updatePipLyrics)._transMax=_ptMax3;}
		var _tt3=(updatePipLyrics)._transTime||0,_te3=(updatePipLyrics)._transEnd||(_tt3+5);
		var _pr3=Math.max(0,Math.min(1,(songTime-_tt3)/Math.max(0.001,_te3-_tt3)));
		var _pos3=_pr3*_ptW3-_ptBox3/2;   // 当前播放的文字位置尽量居中
		_pos3=Math.max(0,Math.min(_pos3,_ptMax3));
		_pti3.style.transform='translateX('+(-_pos3.toFixed(2))+'px)';
		_pt3.style.textAlign='left';
		} else if(_pti3.style.transform||_pt3.style.textAlign!=="center"){ _pti3.style.transform=''; _pt3.style.textAlign='center'; }
		}
		// 追加行翻译不滚动：居中 + ellipsis 截断（与 DLP 次要行同款，2026-08-05 修复贴左不居中）
		
_raf=requestAnimationFrame(tick);
}
window.__pipPillWake=function(){ if(!_raf && _pillPlaying && _pillWords.length) _raf=requestAnimationFrame(tick); };
__pipPillWake();
})();
$('pipPrev').onclick=function(){window.opener&&window.opener.prevButton&&window.opener.prevButton.click();};
$('pipNext').onclick=function(){window.opener&&window.opener.nextButton&&window.opener.nextButton.click();};
$('pipPlay').onclick=function(){window.opener&&window.opener.playButton&&window.opener.playButton.click();};
function updateModeBtn(mode){
const btn=$('pipModeBtn');
const icons={normal:'<i class="fas fa-repeat"></i>',shuffle:'<i class="fas fa-shuffle"></i>',repeat:'<i class="fas fa-repeat"></i><span style="position:absolute;font-size:8px;font-weight:700;bottom:2px;">1</span>'};
btn.innerHTML=icons[mode]||icons.normal;
btn.title={normal:'列表循环',shuffle:'随机播放',repeat:'单曲循环'}[mode]||'播放模式';
if(mode!=='normal') btn.classList.add('active');
else btn.classList.remove('active');
}
$('pipModeBtn').onclick=function(){window.opener&&window.opener.pipCyclePlayMode&&window.opener.pipCyclePlayMode();};
let panelOpen=false;
$('pipListBtn').onclick=function(){panelOpen=!panelOpen;$('pipPlaylistPanel').classList.toggle('open',panelOpen);if(panelOpen)refreshPlaylist();};
$('pipPlaylistClose').onclick=function(){panelOpen=false;$('pipPlaylistPanel').classList.remove('open');};
$('pipSearchInput').oninput=function(){
pipData.searchQuery=this.value.trim().toLowerCase();
renderPipPlaylist();
};
function refreshPlaylist(){
if(window.opener&&window.opener.pipGetPlaylist){
pipData.playlist=window.opener.pipGetPlaylist();
pipData.currentId=window.opener.pipGetCurrentPlayingId();
pipData.isPlaying=window.opener.pipIsPlaying();
}
renderPipPlaylist();
}
function renderPipPlaylist(){
const list=$('pipPlaylistList');
let items=pipData.playlist.slice();
let origIndexMap=new Map();
items.forEach(function(item,idx){origIndexMap.set(item.id,idx);});
if(pipData.searchQuery){
items=items.filter(function(item){
const name=(item.name||'').toLowerCase();
const artist=Array.isArray(item.artist)?item.artist.join(' ').toLowerCase():(item.artist||'').toLowerCase();
return name.includes(pipData.searchQuery)||artist.includes(pipData.searchQuery);
});
}
if(items.length===0){
list.innerHTML='<div class="pip-playlist-empty">'+(pipData.searchQuery?'未找到歌曲':'播放列表为空')+'</div>';
return;
}
let html='';
items.forEach(function(item,di){
const idx=origIndexMap.get(item.id);
const artists=Array.isArray(item.artist)?item.artist.join(' / '):(item.artist||'');
const isPlaying=pipData.currentId&&item.id===pipData.currentId;
html+='<div class="pip-playlist-item'+(isPlaying?' playing':'')+'" data-index="'+idx+'">'+
'<div class="pip-pl-num">'+(isPlaying?'▶':(di+1))+'</div>'+
'<div class="pip-pl-info">'+
'<div class="pip-pl-name">'+escapeHtml(item.name||'未知歌曲')+'</div>'+
'<div class="pip-pl-artist">'+escapeHtml(artists)+'</div>'+
'</div>'+
'<button class="pip-pl-remove" data-index="'+idx+'">×</button>'+
'</div>';
});
list.innerHTML=html;
list.querySelectorAll('.pip-playlist-item').forEach(function(row){
row.onclick=function(e){
if(e.target.closest('.pip-pl-remove'))return;
const i=parseInt(row.dataset.index,10);
if(!isNaN(i)&&window.opener&&window.opener.pipPlayFromPlaylist){
window.opener.pipPlayFromPlaylist(i);
pipData.currentId=itemIdFromIndex(i);
renderPipPlaylist();
}
};
});
list.querySelectorAll('.pip-pl-remove').forEach(function(btn){
btn.onclick=function(e){
e.stopPropagation();
const i=parseInt(btn.dataset.index,10);
if(!isNaN(i)&&window.opener&&window.opener.pipRemoveFromPlaylist){
window.opener.pipRemoveFromPlaylist(i);
setTimeout(refreshPlaylist,200);
}
};
});
}
function itemIdFromIndex(idx){
const pl=pipData.playlist;
return (pl&&idx>=0&&idx<pl.length)?pl[idx].id:null;
}
function setPipProgress(percent){
const fill=$('pipProgressFill');
const safePercent=Math.min(100,Math.max(0,Number(percent)||0));
if(!fill) return;
if(safePercent===pipLastProgressPercent) return;
fill.style.strokeDashoffset = (163.36 * (1 - safePercent/100)).toFixed(2);
pipLastProgressPercent=safePercent;
}
window.updatePipProgress=setPipProgress;
window.updatePipState=function(playing,title,artist,currentId){
$('pipPlay').innerHTML=playing?'<i class="fas fa-pause"></i>':'<i class="fas fa-play"></i>';
$('pipTitle').textContent=title||'Harmonia';
$('pipArtist').textContent=artist||'';
if(currentId!==undefined){
pipData.currentId=currentId;
pipData.isPlaying=playing;
if(panelOpen)renderPipPlaylist();
}
if(window.opener&&window.opener.pipGetPlayMode){
updateModeBtn(window.opener.pipGetPlayMode());
}
};
if(window.opener&&window.opener.pipGetPlayMode){
updateModeBtn(window.opener.pipGetPlayMode());
}
<\/script></body></html>`;
}
function escapeHtml(s){ return HarmoniaLib.escapeHtml(s); }
async function openPipPlayer() {
if (isMobile()) {
showError('迷你播放器仅支持桌面端', 2500);
return;
}
if (!PIP_SUPPORTED) {
showError('当前浏览器不支持画中画功能（需要 Chrome 116+）', 3500);
return;
}
/* 与桌面歌词窗口互斥：打开迷你播放器时关闭桌面歌词 */
if (desktopLyricsPipWindow && !desktopLyricsPipWindow.closed) {
desktopLyricsPipWindow.close();
desktopLyricsPipWindow = null;
}
if (pipWindow) {
pipWindow.focus();
return;
}
try {
pipWindow = await documentPictureInPicture.requestWindow({
width: 340,
height: 450
});
pipWindow.document.write(buildPipContent());
pipWindow.document.close();
let lastPipCoverSrc = '';
/* 仅在 albumArt.src 是当前歌曲已应用的封面时直接推送；否则（旧图残留/预加载中）主动获取当前歌曲封面。
   注意：仅在推送真正成功（updatePipCover 已就绪）后才记录 lastPipCoverSrc，
   否则 interval 会认为已推送而永不补推，导致首次打开无图 */
const pipCoverReady = () => !!(pipWindow && !pipWindow.closed && typeof pipWindow.updatePipCover === 'function');
const currentCover = (albumArt && albumArt.src && lastAppliedCoverUrl && albumArt.src === lastAppliedCoverUrl && !albumArt.src.includes('data:image/gif'))
? albumArt.src : null;
if (currentCover) {
if (pipCoverReady()) {
lastPipCoverSrc = currentCover;
pipWindow.updatePipCover(currentCover);
}
} else if (currentSongData && currentSongData.id) {
getAlbumArtUrl(currentSongData.pic_id, currentSongData.source).then(url => {
if (url && pipCoverReady() && !url.includes('data:image/gif')) {
lastPipCoverSrc = url;
pipWindow.updatePipCover(url);
}
}).catch(() => {});
}
updatePipProgress(getPlaybackProgressPercent(), true);
syncPipLyrics();
schedulePipLyricsSync();
pipBtn.classList.add('pip-active');
pipWindow.addEventListener('pagehide', () => {
pipWindow = null;
pipBtn.classList.remove('pip-active');
stopPipLyricsSync();
if (pipUpdateInterval) { clearInterval(pipUpdateInterval); pipUpdateInterval = null; }
});
pipUpdateInterval = setInterval(() => {
if (!pipWindow || pipWindow.closed) {
clearInterval(pipUpdateInterval);
pipUpdateInterval = null;
pipWindow = null;
pipBtn.classList.remove('pip-active');
return;
}
try {
const sn = currentSongInfo?.name || 'Harmonia';
const ra = (currentSongInfo?.artist || '').replace(/^[^·]*·\s*/, '');
pipWindow.updatePipState?.(isPlaying, sn, ra, currentPlayingId);
/* 封面指纹判断：仅推送"当前歌曲已应用的封面"（lastAppliedCoverUrl 匹配），
   避免旧图残留/预加载图覆盖 PiP；同时跳过 1x1 占位图。
   推送成功后才更新 lastPipCoverSrc，避免误标导致永不补推 */
if (albumArt && albumArt.src && lastAppliedCoverUrl && albumArt.src === lastAppliedCoverUrl && albumArt.src !== lastPipCoverSrc) {
if (typeof pipWindow.updatePipCover === 'function') {
lastPipCoverSrc = albumArt.src;
pipWindow.updatePipCover(albumArt.src);
}
}
updatePipProgress(getPlaybackProgressPercent());
syncPipLyrics();
} catch (_) {}
}, 500);
} catch (e) {
console.warn('[PiP] 打开失败:', e?.message || e);
showError('打开迷你播放器失败', 2500);
}
}
function closePipPlayer() {
if (pipWindow && !pipWindow.closed) {
pipWindow.close();
}
pipWindow = null;
pipLyricsLastFg = null;
pipLyricsLastSig = '';
pipLastThemeColorKey = '';
stopPipLyricsSync();
if (pipUpdateInterval) { clearInterval(pipUpdateInterval); pipUpdateInterval = null; }
if (pipBtn) pipBtn.classList.remove('pip-active');
}
if (pipBtn) {
pipBtn.addEventListener('click', () => {
if (pipWindow && !pipWindow.closed) {
closePipPlayer();
} else {
openPipPlayer();
}
});
}
if (isMobile()) {
if (pipBtn) pipBtn.style.display = 'none';
}
const SHORTCUTS = [
{ key: ' ', desc: '播放 / 暂停', action() { if (/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '')) return; playButton.click(); } },
{ key: 'ArrowLeft', desc: '上一曲', action() { if (/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '')) return; prevButton.click(); } },
{ key: 'ArrowRight', desc: '下一曲', action() { if (/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '')) return; nextButton.click(); } },
{ key: 'ArrowUp', desc: '音量 +5%', action() { if (/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '')) return; const v = Math.min(1, parseFloat(volumeSlider.value || 0.7) + 0.05); volumeSlider.value = v; applyMasterVolume(v); stSetBLevel(Math.min(v, audioPlayerB.volume || 0)); const fill = document.getElementById('volumeFill'); if (fill) setBarScale(fill, v * 100); } },
{ key: 'ArrowDown', desc: '音量 -5%', action() { if (/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '')) return; const v = Math.max(0, parseFloat(volumeSlider.value || 0.7) - 0.05); volumeSlider.value = v; applyMasterVolume(v); stSetBLevel(Math.min(v, audioPlayerB.volume || 0)); const fill = document.getElementById('volumeFill'); if (fill) setBarScale(fill, v * 100); } },
{ key: 'l', desc: '切换歌词', action() { if (/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '')) return; toggleLyrics(); } },
{ key: 's', desc: '聚焦搜索', action() { if (isDynamicIslandExpanded && searchInput) { searchInput.focus(); searchInput.select(); } else if (!isDynamicIslandExpanded) { toggleDynamicIsland(); setTimeout(() => { if (searchInput) { searchInput.focus(); searchInput.select(); } }, 450); } } },
{ key: 'm', desc: '播放列表', action() { if (/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '')) return; dialogApi().isOpen('playlist') ? closeSidebar('shortcut') : openSidebar(menuToggle); } },
{ key: 'r', desc: '播放模式', action() { if (/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '')) return; cyclePlayMode(); } },
{ key: 'p', desc: '分享卡片', action() { if (/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '')) return; openPosterModal(); } },
{ key: 'd', desc: '迷你播放器', action() { if (/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '')) return; if (pipWindow && !pipWindow.closed) { closePipPlayer(); } else { openPipPlayer(); } } },
{ key: '/', desc: '快捷键列表', action() { showShortcutsHelp(); } },
];
function showShortcutsHelp() {
if (!dialogApi().isOpen('settings')) {
openSettingsModal(settingsToggle);
}
const shortcutsTab = document.querySelector('.nav-item[data-tab="shortcuts"]');
if (shortcutsTab) shortcutsTab.click();
}
/* 唯一全局键盘监听：Tab / Esc 由这里统一调度。
   - Tab：窗口打开时交给窗口控制器做焦点陷阱；否则维持旧行为（切换灵动岛）。
   - Esc：优先关最上层的已注册窗口；旧弹窗与灵动岛沿用原逻辑。
   ⚠️ 控制器自身不监听 keydown —— 若两边都监听，一次按键会被处理两次
      （典型症状：按一次 Esc 关了两层）。 */
document.addEventListener('keydown', function(e) {
if (e.defaultPrevented) return;
const manager = window.HarmoniaDialogManager;
const dialogActive = manager
? (manager.isOpen('settings') || manager.isOpen('playlist'))
: (dialogFallback.isOpen('settings') || dialogFallback.isOpen('playlist'));
if (e.key === 'Tab' && dialogActive) {
if (manager && manager.trapFocus(e)) return;
/* 降级路径不劫持 Tab：保持浏览器默认行为 */
return;
}
if (e.key === 'Escape' && dialogActive && dialogShouldHandleEscape()) {
const closed = manager
? manager.closeTopmost('escape')
: dialogFallback.closeTopmost('escape');
if (closed) { e.preventDefault(); return; }
}
if (e.key === 'Tab') {
e.preventDefault();
toggleDynamicIsland();
return;
}
if (e.key === 'Escape') {
/* 旧弹窗与灵动岛：沿用原 Escape 行为 */
if (posterModalOverlay?.classList.contains('active')) closePosterModal();
if (mvModalOverlay?.classList.contains('active')) closeMvModal();
if (lyricsPanelOverlay?.classList.contains('active')) closeLyricsPanel();
const _pmo = document.getElementById('playerMoreOverlay');
const _pco = document.getElementById('playerContentOverlay');
if (_pco && _pco.classList.contains('active')) { backToTabs(); return; }
if (_pmo && _pmo.classList.contains('active')) { closePlayerTabs(); document.body.classList.remove('settings-modal-open'); return; }
if (isDynamicIslandExpanded) toggleDynamicIsland();
return;
}
if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) return;
let key = e.key;
if (key === '?') key = '/';
/* 问题7：开启大写锁定（或 Shift+字母）时 e.key 变成大写（'A'/'L'...），
   直接按表匹配会全部落空。字母键统一折叠到小写后再匹配（非字母键不受影响）。 */
if (key.length === 1) key = key.toLowerCase();
const sc = SHORTCUTS.find(s => s.key === key);
if (sc) { e.preventDefault(); sc.action(); }
});
/* ==================== 酷狗「发现」（排行榜 / 私人FM / 每日推荐 / 听相似 / 热搜词） ====================
   端点均为只读匿名接口（端点速查见 docs/酷狗API能力地图-2026-08-30.md）；
   播放强依赖酷狗登录态（getKugouAudioUrlByHash），入口统一做 kugouToken 守卫。
   上游可能间歇 502/152：所有失败仅 toast + 保持原状，绝不阻塞主界面。 */
const KUGOU_DISCOVERY_TTL = 10 * 60 * 1000;
const kugouDiscoveryCache = new Map();

async function kugouDiscoveryFetch(path, ttlMs) {
	const ttl = typeof ttlMs === 'number' ? ttlMs : KUGOU_DISCOVERY_TTL;
	const cached = kugouDiscoveryCache.get(path);
	if (cached && (ttl <= 0 || Date.now() - cached.t < ttl)) return cached.data;
	const res = await wrappedFetchWithRetry(`${KUGOU_API_BASE}${path}`, { credentials: 'include', skipIslandStatus: true });
	if (!res.ok) throw new Error('HTTP ' + res.status);
	const payload = await res.json();
	if (payload && (payload.status === 0 || (typeof payload.error_code === 'number' && payload.error_code !== 0))) {
		throw new Error(payload.errmsg || payload.error_msg || ('错误码 ' + (payload.error_code ?? payload.errcode)));
	}
	if (!payload || !payload.data) throw new Error('响应无数据');
	if (ttl > 0) kugouDiscoveryCache.set(path, { t: Date.now(), data: payload.data });
	return payload.data;
}

/* 电台/榜单歌曲结构归一（FM/每日推荐/AI 相似：hash+songname+singerinfo；
   排行榜：无顶层 hash（取 audio_info.hash_128）+authors+album_info） */
function normalizeKugouRadioSong(item = {}) {
	const audioInfo = (item.audio_info && typeof item.audio_info === 'object') ? item.audio_info : {};
	const albumInfo = (item.album_info && typeof item.album_info === 'object') ? item.album_info : {};
	const hash = String(item.hash || audioInfo.hash_128 || '').trim();
	if (!hash) return null;
	let artist = '';
	if (Array.isArray(item.singerinfo) && item.singerinfo.length) {
		artist = item.singerinfo.map(s => s && s.name).filter(Boolean).join(' / ');
	} else if (Array.isArray(item.authors) && item.authors.length) {
		artist = item.authors.map(a => a && (a.author_name || a.name)).filter(Boolean).join(' / ');
	} else if (item.author_name) {
		artist = String(item.author_name);
	}
	let cleanName = String(item.songname || item.ori_audio_name || item.name || '').trim();
	if (!cleanName) {
		/* 仅当无 songname 类字段时（filename 形如「歌名 - 歌手」）按「 - 」裁剪 */
		const fn = String(item.filename || '');
		const idx = fn.indexOf(' - ');
		cleanName = idx > 0 ? fn.slice(idx + 3).trim() : fn.trim();
	}
	if (!cleanName) cleanName = '未知歌曲';
	const duration = Number(item.time_length) || Number(audioInfo.duration_128) || Number(item.duration) || 0;
	const cover = item.cover || item.img || item.sizable_cover || albumInfo.sizable_cover || '';
	const track = {
		id: hash, hash, source: 'kugou',
		name: cleanName,
		artist: artist || '未知歌手',
		album: String(albumInfo.album_name || ''),
		pic_id: normalizeKugouImageUrl(cover),
		lyric_id: hash,
		duration
	};
	const aid = String(item.album_audio_id || item.mixsongid || '').trim();
	if (aid) track.mixsongid = aid;
	return track;
}

function kugouRadioTracksFromList(list) {
	return (Array.isArray(list) ? list : []).map(normalizeKugouRadioSong).filter(Boolean);
}

async function fetchKugouRankLists() {
	const data = await kugouDiscoveryFetch('/rank/list', 30 * 60 * 1000);
	return (data.info || []).filter(x => x && x.rankid);
}

async function fetchKugouRankSongs(rankid, page, pagesize) {
	const data = await kugouDiscoveryFetch(`/rank/audio?rankid=${encodeURIComponent(rankid)}&page=${page}&pagesize=${pagesize}`, 60 * 1000);
	return { songs: kugouRadioTracksFromList(data.songlist), total: Number(data.total) || 0 };
}

/* 当前歌曲可用于「听相似」的酷狗 id（电台/榜单加入的曲目自带 mixsongid） */
function currentKugouAudioId() {
	const cur = currentSongData;
	if (!cur || getSongSource(cur) !== 'kugou') return '';
	return String(cur.mixsongid || cur.album_audio_id || '').trim();
}

async function fetchKugouRadioTracks(kind) {
	if (kind === 'fm') {
		const data = await kugouDiscoveryFetch('/personal/fm', 0);
		return kugouRadioTracksFromList(data.song_list);
	}
	if (kind === 'everyday') {
		const data = await kugouDiscoveryFetch('/everyday/recommend', 0);
		return kugouRadioTracksFromList(data.song_list);
	}
	if (kind === 'similar') {
		const aid = currentKugouAudioId();
		const data = await kugouDiscoveryFetch(`/ai/recommend?album_audio_id=${encodeURIComponent(aid)}`, 0);
		return kugouRadioTracksFromList(data.song_list).filter(t => t.hash !== (currentSongData && currentSongData.id));
	}
	throw new Error('未知电台类型');
}

/* 批量加入播放列表（跳过已存在），返回新增数量与首首新曲 */
function addKugouTracksToPlaylist(tracks) {
	let firstNew = null, added = 0;
	for (const t of (tracks || [])) {
		const norm = normalizeTrack(t, 'kugou');
		if (!norm || !norm.hash) continue;
		const exists = playlist.some(x => x.id === norm.id && getSongSource(x) === getSongSource(norm));
		if (exists) continue;
		playlist.push(norm);
		if (!firstNew) firstNew = norm;
		added++;
	}
	if (added) {
		savePlaylist();
		if (currentTab === 'playlist') renderPlaylist();
	}
	return { added, firstNew };
}

async function playKugouRadio(kind) {
	if (!kugouToken) {
		showError('请先在设置-账户中登录酷狗账号', 2500);
		return;
	}
	const label = kind === 'fm' ? '私人 FM' : (kind === 'everyday' ? '每日推荐' : '听相似');
	try {
		showDynamicIslandToast(`${label} 加载中…`, 1800);
		const tracks = await fetchKugouRadioTracks(kind);
		if (!tracks.length) {
			showError(`${label} 暂无可用歌曲，请稍后再试`, 2500);
			return;
		}
		/* 不追加主播放列表：电台批次作为独立会话队列播放（同酷狗歌单「播放全部」）。
		   侧栏「播放列表」顶部出现会话头，可随时「返回原列表」；再次生成会整体替换批次。 */
		playPlaylistAsSession(label, tracks, 'kugou', 0);
	} catch (e) {
		console.warn(`[发现] ${label} 加载失败:`, e && e.message);
		showError(`${label} 加载失败：${(e && e.message) || '网络异常'}`, 2600);
	}
}

/* 灵动岛搜索空态热搜词（/search/hot，首个榜单为「热搜榜」） */
async function fetchKugouHotWords() {
	const data = await kugouDiscoveryFetch('/search/hot');
	const lists = Array.isArray(data.list) ? data.list : [];
	const first = lists.find(l => Array.isArray(l.keywords) && l.keywords.length) || lists[0] || {};
	return (first.keywords || []).map(k => (k && k.keyword) || '').filter(Boolean).slice(0, 10);
}

function renderIslandHotWords() {
	const host = document.getElementById('islandHotWords');
	if (!host || host.dataset.hotLoaded) return;
	host.dataset.hotLoaded = '1';
	fetchKugouHotWords().then(words => {
		if (!words.length || !host.isConnected) return;
		host.innerHTML = words.map(w => `<button class="island-hot-chip" type="button" title="${escapeHtml(w)}">${escapeHtml(w)}</button>`).join('');
		const chips = host.querySelectorAll('.island-hot-chip');
		chips.forEach((btn, i) => {
			btn.addEventListener('click', (e) => {
				e.stopPropagation();
				if (!words[i]) return;
				if (searchInput) searchInput.value = words[i];
				if (searchButton) searchButton.click();
			});
		});
	}).catch(() => {
		/* 拉取失败恢复未加载标记，下次展开重试 */
		try { delete host.dataset.hotLoaded; } catch (_) {}
	});
}

/* ── 发现模态（排行榜浏览 / 电台入口） ── */
const discoveryOverlayEl = document.getElementById('discoveryOverlay');
let activeDiscoveryTab = 'charts';
let discoveryRankState = null; /* { rankid, name, page, total } */

function discoverySetLoading(text) {
	if (!discoveryOverlayEl) return;
	const body = discoveryOverlayEl.querySelector('#discoveryBody');
	if (body) body.innerHTML = `<div class="discovery-loading">${escapeHtml(text || '加载中…')}</div>`;
}

function discoverySetError(text) {
	if (!discoveryOverlayEl) return;
	const body = discoveryOverlayEl.querySelector('#discoveryBody');
	if (body) body.innerHTML = `<div class="discovery-error">${escapeHtml(text)}</div>`;
}

function renderDiscoveryTabs() {
	if (!discoveryOverlayEl) return;
	discoveryOverlayEl.querySelectorAll('.discovery-tab').forEach(t => {
		t.classList.toggle('active', t.dataset.dtab === activeDiscoveryTab);
	});
}

function renderRankListsView() {
	discoverySetLoading('榜单加载中…');
	fetchKugouRankLists().then(lists => {
		if (!discoveryOverlayEl || activeDiscoveryTab !== 'charts') return;
		const body = discoveryOverlayEl.querySelector('#discoveryBody');
		if (!body) return;
		if (!lists.length) {
			body.innerHTML = '<div class="discovery-empty">暂无榜单数据</div>';
			return;
		}
		body.innerHTML = `<div class="discovery-grid">` + lists.map((r, i) => {
			const cycle = Number(r.new_cycle) > 0 ? (r.new_cycle >= 86400 ? `每 ${Math.round(r.new_cycle / 86400)} 天` : `每 ${Math.max(1, Math.round(r.new_cycle / 3600))} 小时`) : '';
			return `<div class="discovery-rank-card" data-ri="${i}" role="button" tabindex="0">
				<div class="discovery-rank-name">${escapeHtml(r.rankname || '未命名榜单')}</div>
				${cycle ? `<div class="discovery-rank-cycle">${escapeHtml(cycle)}</div>` : ''}
			</div>`;
		}).join('') + `</div>`;
		const cards = body.querySelectorAll('.discovery-rank-card');
		cards.forEach((card, i) => {
			const open = () => {
				const r = lists[i];
				discoveryRankState = { rankid: r.rankid, name: r.rankname || '榜单', page: 1, total: 0 };
				renderRankSongsView();
			};
			card.addEventListener('click', open);
			card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
		});
	}).catch(e => {
		console.warn('[发现] 榜单加载失败:', e && e.message);
		discoverySetError(`榜单加载失败：${(e && e.message) || '网络异常'}`);
	});
}

function renderRankSongsView() {
	if (!discoveryRankState) { renderRankListsView(); return; }
	const st = discoveryRankState;
	discoverySetLoading('歌曲加载中…');
	fetchKugouRankSongs(st.rankid, st.page, 30).then(({ songs, total }) => {
		if (!discoveryOverlayEl || activeDiscoveryTab !== 'charts') return;
		const body = discoveryOverlayEl.querySelector('#discoveryBody');
		if (!body) return;
		st.total = total || songs.length * Math.max(1, st.page);
		const totalPages = Math.max(1, Math.ceil(st.total / 30));
		if (!songs.length) {
			body.innerHTML = '<div class="discovery-empty">该榜单暂无歌曲</div>';
			return;
		}
		const rows = songs.map((t, i) => `<div class="discovery-song" data-si="${i}" role="button" tabindex="0">
			<div class="discovery-song-idx">${escapeHtml(String((st.page - 1) * 30 + i + 1))}</div>
			<div class="discovery-song-info">
				<div class="discovery-song-name">${escapeHtml(t.name)}</div>
				<div class="discovery-song-artist">${escapeHtml(t.artist)}</div>
			</div>
			<i class="fas fa-play discovery-song-play"></i>
		</div>`).join('');
		body.innerHTML = `<div class="discovery-songs-head">
				<button class="discovery-back" id="discoveryBack" type="button"><i class="fas fa-chevron-left"></i> 榜单</button>
				<div class="discovery-songs-title">${escapeHtml(st.name)}</div>
				<button class="discovery-addall" id="discoveryAddAll" type="button"><i class="fas fa-plus"></i> 全部加入</button>
			</div>
			<div class="discovery-songs">${rows}</div>
			${totalPages > 1 ? `<div class="discovery-pager">
				<button class="discovery-page-btn" id="discoveryPrev" type="button" ${st.page <= 1 ? 'disabled' : ''}>上一页</button>
				<span>${st.page} / ${totalPages}</span>
				<button class="discovery-page-btn" id="discoveryNext" type="button" ${st.page >= totalPages ? 'disabled' : ''}>下一页</button>
			</div>` : ''}`;
		const back = body.querySelector('#discoveryBack');
		if (back) back.addEventListener('click', () => { discoveryRankState = null; renderRankListsView(); });
		const addAll = body.querySelector('#discoveryAddAll');
		if (addAll) addAll.addEventListener('click', async () => {
			if (!kugouToken) { showError('请先在设置-账户中登录酷狗账号', 2500); return; }
			addAll.disabled = true;
			try {
				/* 上限 100 首（2 页 × 50），防止大榜单刷爆上游 */
				const pages = [];
				const maxPage = Math.min(2, Math.ceil(st.total / 50) || 1);
				for (let p = 1; p <= maxPage; p++) {
					const r = await fetchKugouRankSongs(st.rankid, p, 50);
					pages.push(...r.songs);
				}
				const { added } = addKugouTracksToPlaylist(pages);
				showDynamicIslandToast(added ? `已加入 ${added} 首到播放列表` : '歌曲都已在播放列表中', 2400);
			} catch (e) {
				console.warn('[发现] 全部加入失败:', e && e.message);
				showError(`全部加入失败：${(e && e.message) || '网络异常'}`, 2600);
			} finally {
				addAll.disabled = false;
			}
		});
		const prev = body.querySelector('#discoveryPrev');
		if (prev) prev.addEventListener('click', () => { if (st.page > 1) { st.page--; renderRankSongsView(); } });
		const next = body.querySelector('#discoveryNext');
		if (next) next.addEventListener('click', () => { st.page++; renderRankSongsView(); });
		body.querySelectorAll('.discovery-song').forEach((row, i) => {
			const play = async () => {
				const t = songs[i];
				if (!t) return;
				if (!kugouToken) { showError('请先在设置-账户中登录酷狗账号', 2500); return; }
				const { added, firstNew } = addKugouTracksToPlaylist([t]);
				const target = firstNew || t;
				if (added) showDynamicIslandToast('已加入播放列表', 1500);
				try { await playSong(target); } catch (e) { console.warn('[发现] 播放失败:', e && e.message); }
			};
			row.addEventListener('click', play);
			row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); play(); } });
		});
	}).catch(e => {
		console.warn('[发现] 榜单歌曲加载失败:', e && e.message);
		discoverySetError(`歌曲加载失败：${(e && e.message) || '网络异常'}`);
	});
}

function renderRadioPanel(kind) {
	if (!discoveryOverlayEl) return;
	const body = discoveryOverlayEl.querySelector('#discoveryBody');
	if (!body) return;
	const isFm = kind === 'fm';
	const title = isFm ? '私人 FM' : '每日推荐';
	const desc = isFm
		? '按你的口味生成电台歌单，加入播放列表并自动开始播放；支持「换一批」。'
		: '每天为你生成的 30 首推荐歌单，加入播放列表并自动开始播放。';
	body.innerHTML = `<div class="discovery-radio">
			<div class="discovery-radio-title">${title}</div>
			<div class="discovery-radio-desc">${desc}</div>
			<div class="discovery-radio-actions">
				<button class="discovery-primary" id="discoveryRadioPlay" type="button"><i class="fas fa-play"></i> 开始播放</button>
				${isFm ? '<button class="discovery-secondary" id="discoveryRadioMore" type="button"><i class="fas fa-rotate-right"></i> 换一批</button>' : ''}
			</div>
			<div class="discovery-radio-note">需要登录酷狗账号；歌曲将作为独立会话队列播放，不改动你的播放列表（可在侧栏返回原列表）。</div>
		</div>`;
	const playBtn = body.querySelector('#discoveryRadioPlay');
	if (playBtn) playBtn.addEventListener('click', () => playKugouRadio(kind));
	const moreBtn = body.querySelector('#discoveryRadioMore');
	if (moreBtn) moreBtn.addEventListener('click', () => playKugouRadio(kind));
}

function renderDiscoveryTab(tab) {
	activeDiscoveryTab = tab;
	renderDiscoveryTabs();
	discoveryRankState = null;
	if (tab === 'charts') renderRankListsView();
	else renderRadioPanel(tab);
}

function openDiscoveryModal() {
	if (!discoveryOverlayEl) return;
	discoveryOverlayEl.classList.add('active');
	document.body.classList.add('settings-modal-open');
	renderDiscoveryTab(activeDiscoveryTab);
}

function closeDiscoveryModal() {
	if (!discoveryOverlayEl) return;
	discoveryOverlayEl.classList.remove('active');
	document.body.classList.remove('settings-modal-open');
}

(function initDiscoveryModal() {
	if (!discoveryOverlayEl) return;
	const closeBtn = document.getElementById('discoveryClose');
	if (closeBtn) closeBtn.addEventListener('click', closeDiscoveryModal);
	discoveryOverlayEl.addEventListener('click', (e) => {
		if (e.target === discoveryOverlayEl) closeDiscoveryModal();
	});
	discoveryOverlayEl.querySelectorAll('.discovery-tab').forEach(t => {
		t.addEventListener('click', () => renderDiscoveryTab(t.dataset.dtab));
	});
	const trigger = document.getElementById('discoveryBtn');
	if (trigger) trigger.addEventListener('click', openDiscoveryModal);
})();

/* ==================== 酷狗「发现」结束 ==================== */

/* ==================== 酷狗「歌曲评论」（/comment/music，匿名只读） ====================
   部署实例仅 mixsongid 入参可用（hash/default/floor 变体未部署或上游故障）。
   mixsongid 来源：发现队列加入的曲目自带；搜索/歌单来源的曲目用搜索接口解析（多候选字段容错）。 */
const KUGOU_CMT_PAGESIZE = 20;
const KUGOU_CMT_REPLY_PAGESIZE = 10;
let kugouCmtState = null; /* { target: {mixsongid,hash,title,artist}, page, total, maxPage, replyState: Map<tid, {items,page,total,loading,done,toggleBtn,scid}> } */

function kugouCommentTarget() {
	const cur = currentSongData;
	if (!cur || getSongSource(cur) !== 'kugou') return null;
	const hash = String(cur.hash || cur.id || '').trim();
	if (!hash) return null;
	return {
		mixsongid: String(cur.mixsongid || cur.album_audio_id || '').trim(),
		hash,
		title: cur.name || '未知歌曲',
		artist: toArtistText(cur.artist)
	};
}

/* 搜索解析 mixsongid：字段名多候选容错（上游响应字段随版本漂移） */
async function resolveKugouMixsongidBySearch(target) {
	const query = (`${target.title} ${target.artist && target.artist !== '未知歌手' ? target.artist : ''}`).trim();
	if (!query) return '';
	const timestamp = Date.now();
	const url = `${KUGOU_API_BASE}/search?keywords=${encodeURIComponent(query)}&page=1&pagesize=1&timestamp=${timestamp}`;
	const res = await wrappedFetchWithRetry(url, { credentials: 'include', skipIslandStatus: true });
	if (!res.ok) throw new Error('HTTP ' + res.status);
	const payload = await res.json();
	const first = payload && payload.data && Array.isArray(payload.data.lists) ? payload.data.lists[0] : null;
	if (!first) return '';
	return String(
		first.MixSongID || first.MixSongId || first.mixsongid ||
		first.AlbumAudioID || first.album_audio_id || first.audio_id || ''
	).trim();
}

async function kugouCmtFetch(path) {
	const res = await wrappedFetchWithRetry(`${KUGOU_API_BASE}${path}`, { credentials: 'include', skipIslandStatus: true });
	if (!res.ok) throw new Error('HTTP ' + res.status);
	const payload = await res.json();
	if (payload && (payload.status === 0 || (typeof payload.err_code === 'number' && payload.err_code !== 0))) {
		throw new Error(payload.msg || payload.message || ('错误码 ' + payload.err_code));
	}
	return payload;
}

async function fetchKugouCommentsPage(target, page) {
	const payload = await kugouCmtFetch(`/comment/music?mixsongid=${encodeURIComponent(target.mixsongid)}&page=${page}&pagesize=${KUGOU_CMT_PAGESIZE}`);
	return {
		list: Array.isArray(payload.list) ? payload.list : [],
		count: Number(payload.count) || 0,
		maxPage: Number(payload.maxPage) || 1
	};
}

/* 评论配图：images 字段容错解析——实测为数组 [{url,width,height,mark,label}]，
   亦可能为空串/"0"/JSON 字符串（上游形态漂移防御） */
function kugouCommentImages(raw) {
	let arr = raw;
	if (typeof arr === 'string') {
		const s = arr.trim();
		if (!s || s === '0') return [];
		try { arr = JSON.parse(s); } catch (_) { return []; }
	}
	if (!Array.isArray(arr)) return [];
	return arr
		.map(im => (im && typeof im === 'object') ? String(im.url || '').trim() : '')
		.filter(Boolean)
		.map(url => ({ url }));
}

function kugouCommentImagesHtml(raw) {
	const imgs = kugouCommentImages(raw);
	if (!imgs.length) return '';
	const total = imgs.length;
	/* role/tabindex：配图是「打开大图」的触发器，必须键盘可达（Enter/Space），
	   否则看图只能靠鼠标。aria-label 带序号，读屏能听出「第 2 张，共 5 张」。 */
	return `<div class="cmt-images">` + imgs.map((im, i) =>
		`<img class="cmt-image" src="${escapeHtml(im.url)}" alt="评论配图" loading="lazy" referrerpolicy="no-referrer" role="button" tabindex="0" aria-label="${escapeHtml(total > 1 ? `查看第 ${i + 1} 张配图（共 ${total} 张）` : '查看配图大图')}" title="点击查看大图"/>`
	).join('') + `</div>`;
}

/* ── 评论配图灯箱：把「点开看图」收回站内（原先是 window.open 跳新页） ──
   图集 = 同一行 .cmt-images 里的全部配图（主评论与楼中楼共用本逻辑）；
   灯箱模块（js/lib/image-viewer.js）缺失或拒绝时回退旧行为，
   保证「脚本没加载」这种异常下点击仍有反应，而不是点了没动静。 */
function kugouCommentImageRow(img) {
	if (!img) return [];
	const row = img.closest('.cmt-images');
	const nodes = row ? Array.from(row.querySelectorAll('.cmt-image')) : [img];
	return nodes
		.map(node => ({
			url: String(node.getAttribute('src') || node.src || '').trim(),
			label: String(node.getAttribute('alt') || '')
		}))
		.filter(item => item.url);
}

function openKugouCommentImage(img) {
	if (!img) return false;
	const url = String(img.getAttribute('src') || img.src || '').trim();
	if (!url) return false;
	const images = kugouCommentImageRow(img);
	const index = Math.max(0, images.findIndex(item => item.url === url));
	const viewer = window.HarmoniaImageViewer;
	if (viewer && typeof viewer.open === 'function') {
		try {
			if (viewer.open({ images, index, origin: img })) return true;
		} catch (err) {
			console.warn('[评论] 图片查看器打开失败，回退新窗口:', err && err.message);
		}
	}
	try { window.open(url, '_blank'); } catch (_) {}
	return false;
}

function kugouCommentRowHtml(c) {
	const like = (c.like && typeof c.like === 'object') ? (Number(c.like.count) || 0) : (Number(c.like) || 0);
	const replies = Number(c.reply_num) || 0;
	const loc = String(c.location || '').trim();
	const time = String(c.addtime || '').trim().slice(0, 10);
	const metaBits = [loc, time].filter(Boolean).join(' · ');
	const avatar = normalizeKugouImageUrl(String(c.user_pic || ''));
	const tid = String(c.id || '').trim();
	/* 楼中楼：special_child_id 为 /comment/floor 的 special_id 必选参数，缺失时回复数不可点 */
	const scid = String(c.special_child_id || '').trim();
	const repliesBtn = (replies && scid)
		? `<button class="cmt-replies-btn" type="button" data-tid="${escapeHtml(tid)}" data-scid="${escapeHtml(scid)}" data-rcount="${replies}"><i class="fas fa-comment-dots"></i> ${replies} 条回复<i class="fas fa-chevron-down cmt-replies-caret"></i></button>`
		: (replies ? `<span class="cmt-replies-static"><i class="fas fa-comment-dots"></i> ${replies}</span>` : '');
	return `<div class="cmt-item">
		${avatar
			? `<img class="cmt-avatar" src="${escapeHtml(avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer"/>`
			: '<div class="cmt-avatar cmt-avatar-fallback"><i class="fas fa-user-circle"></i></div>'}
		<div class="cmt-main">
			<div class="cmt-head">
				<span class="cmt-user">${escapeHtml(String(c.user_name || '酷狗网友'))}</span>
				${metaBits ? `<span class="cmt-meta">${escapeHtml(metaBits)}</span>` : ''}
			</div>
				<div class="cmt-content">${escapeHtml(String(c.content || '')).replace(/\r?\n/g, '<br/>')}</div>
				${kugouCommentImagesHtml(c.images)}
				<div class="cmt-foot">
					${like ? `<span><i class="fas fa-heart"></i> ${like}</span>` : ''}
					${repliesBtn}
				</div>
		</div>
	</div>`;
}

/* ── 楼中楼：/comment/floor（tid=评论id，special_id=评论的 special_child_id，均无需登录） ── */
/* 回复的 content 尾部会拼上被回复的原评论（//@用户名：原内容，可多级引用链），
   原评论越长回复越长——展示时从第一个 //@ 起整段剥除；
   剥除后为空（纯转发）时以占位文案呈现，避免空气泡。 */
function stripKugouReplyQuote(content) {
	const raw = String(content || '');
	const idx = raw.indexOf('//@');
	if (idx === -1) return raw.trim();
	return raw.slice(0, idx).trim() || '转发评论';
}

function kugouReplyRowHtml(r) {
	const like = (r.like && typeof r.like === 'object') ? (Number(r.like.count) || 0) : (Number(r.like) || 0);
	const loc = String(r.location || '').trim();
	const time = String(r.addtime || '').trim().slice(0, 10);
	const metaBits = [loc, time].filter(Boolean).join(' · ');
	const avatar = normalizeKugouImageUrl(String(r.user_pic || ''));
	const cleaned = stripKugouReplyQuote(String(r.content || ''));
	return `<div class="cmt-item cmt-reply-item">
		${avatar
			? `<img class="cmt-avatar" src="${escapeHtml(avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer"/>`
			: '<div class="cmt-avatar cmt-avatar-fallback"><i class="fas fa-user-circle"></i></div>'}
		<div class="cmt-main">
			<div class="cmt-head">
				<span class="cmt-user">${escapeHtml(String(r.user_name || '酷狗网友'))}</span>
				${metaBits ? `<span class="cmt-meta">${escapeHtml(metaBits)}</span>` : ''}
			</div>
			<div class="cmt-content">${escapeHtml(cleaned).replace(/\r?\n/g, '<br/>')}</div>
			${kugouCommentImagesHtml(r.images)}
			${like ? `<div class="cmt-foot"><span><i class="fas fa-heart"></i> ${like}</span></div>` : ''}
		</div>
	</div>`;
}

async function fetchKugouCommentReplies(target, tid, scid, page) {
	const payload = await kugouCmtFetch(`/comment/floor?special_id=${encodeURIComponent(scid)}&mixsongid=${encodeURIComponent(target.mixsongid)}&tid=${encodeURIComponent(tid)}&page=${page}&pagesize=${KUGOU_CMT_REPLY_PAGESIZE}`);
	return {
		list: Array.isArray(payload.list) ? payload.list : [],
		total: Number(payload.comments_num) || 0
	};
}

/* ── 楼中楼子视图：/comment/floor（tid=评论id，special_id=评论的 special_child_id，均无需登录）。
   独立界面而非行内展开：避免主评论列表被长回复线程拉得看不到头。 ── */
function kugouCmtShowView(which) {
	const mainView = document.getElementById('cmtViewMain');
	const repView = document.getElementById('cmtViewReplies');
	if (!mainView || !repView) return;
	mainView.style.display = which === 'main' ? '' : 'none';
	repView.style.display = which === 'replies' ? '' : 'none';
}

async function openKugouRepliesView(btn) {
	const tid = String(btn.dataset.tid || '').trim();
	const scid = String(btn.dataset.scid || '').trim();
	if (!tid || !scid) return;
	const st = kugouCmtState;
	if (!st || !st.target) return;
	const parent = (st.currentList || []).find(c => String(c.id || '').trim() === tid);
	st.replyView = { tid, scid, page: 1, total: Number(btn.dataset.rcount) || 0, maxPage: 1 };
	const parentHost = document.getElementById('cmtParentComment');
	if (parentHost) parentHost.innerHTML = parent ? kugouCommentRowHtml(parent) : '';
	const titleEl = document.getElementById('cmtRepliesTitle');
	if (titleEl) titleEl.textContent = st.replyView.total ? `共 ${st.replyView.total} 条回复` : '回复';
	const listHost = document.getElementById('cmtRepliesList');
	if (listHost) listHost.scrollTop = 0;
	kugouCmtShowView('replies');
	renderKugouRepliesPage();
}

function closeKugouRepliesView() {
	const st = kugouCmtState;
	if (st) st.replyView = null;
	kugouCmtShowView('main');
}

function updateKugouRepPager() {
	const rv = kugouCmtState && kugouCmtState.replyView;
	const prev = document.getElementById('cmtRepPrev');
	const next = document.getElementById('cmtRepNext');
	const info = document.getElementById('cmtRepPageInfo');
	if (!prev || !next) return;
	prev.disabled = !rv || rv.page <= 1;
	next.disabled = !rv || rv.page >= rv.maxPage;
	if (info) info.textContent = rv ? `${rv.page} / ${rv.maxPage}` : '1 / 1';
}

async function renderKugouRepliesPage() {
	const st = kugouCmtState;
	const rv = st && st.replyView;
	const host = document.getElementById('cmtRepliesList');
	if (!rv || !host) return;
	host.innerHTML = '<div class="cmt-empty">回复加载中…</div>';
	updateKugouRepPager();
	try {
		const { list, total } = await fetchKugouCommentReplies(st.target, rv.tid, rv.scid, rv.page);
		if (total) rv.total = total;
		rv.maxPage = Math.max(1, Math.ceil(rv.total / KUGOU_CMT_REPLY_PAGESIZE));
		if (!list.length) {
			host.innerHTML = '<div class="cmt-empty">还没有回复</div>';
		} else {
			host.innerHTML = list.map(kugouReplyRowHtml).join('');
		}
	} catch (e) {
		console.warn('[评论] 回复加载失败:', e && e.message);
		host.innerHTML = `<div class="cmt-empty">回复加载失败：${escapeHtml((e && e.message) || '网络异常')}</div>`;
	}
	updateKugouRepPager();
}

function updateKugouCmtPager() {
	const st = kugouCmtState;
	const prev = document.getElementById('cmtPrev');
	const next = document.getElementById('cmtNext');
	const info = document.getElementById('cmtPageInfo');
	if (!prev || !next) return;
	prev.disabled = !st || st.page <= 1;
	next.disabled = !st || st.page >= st.maxPage;
	if (info) info.textContent = st ? `${st.page} / ${st.maxPage}` : '1 / 1';
}

async function renderKugouCommentsPage() {
	const st = kugouCmtState;
	const host = document.getElementById('cmtList');
	if (!st || !host) return;
	kugouCmtShowView('main'); /* 翻页/重开时回到主列表视图 */
	host.innerHTML = '<div class="cmt-empty">评论加载中…</div>';
	updateKugouCmtPager();
	try {
		if (!st.target.mixsongid) {
			st.target.mixsongid = await resolveKugouMixsongidBySearch(st.target);
		}
		if (!st.target.mixsongid) {
			host.innerHTML = '<div class="cmt-empty">未能获取该歌曲的评论标识（上游暂不可用），稍后再试</div>';
			return;
		}
		const { list, count, maxPage } = await fetchKugouCommentsPage(st.target, st.page);
		st.total = count;
		/* 上游 maxPage 可能大得离谱（实测 5000），截断防呆 */
		st.maxPage = Math.max(1, Math.min(maxPage, 500));
		const countEl = document.getElementById('cmtCount');
		if (countEl) countEl.textContent = count ? `${count} 条评论` : '';
		if (!list.length) {
			host.innerHTML = '<div class="cmt-empty">还没有评论，来抢沙发</div>';
			return;
		}
		st.currentList = list;
		host.innerHTML = list.map(kugouCommentRowHtml).join('');
	} catch (e) {
		console.warn('[评论] 加载失败:', e && e.message);
		host.innerHTML = `<div class="cmt-empty">评论加载失败：${escapeHtml((e && e.message) || '网络异常')}</div>`;
	}
	updateKugouCmtPager();
}

function openKugouComments() {
	const host = document.getElementById('cmtList');
	if (!host) return;
	const target = kugouCommentTarget();
	const titleEl = document.getElementById('cmtSongTitle');
	if (!target) {
		if (titleEl) titleEl.textContent = '—';
		const countEl = document.getElementById('cmtCount');
		if (countEl) countEl.textContent = '';
		host.innerHTML = '<div class="cmt-empty">当前没有正在播放的酷狗歌曲</div>';
		kugouCmtState = null;
		updateKugouCmtPager();
		return;
	}
	kugouCmtState = { target, page: 1, total: 0, maxPage: 1 };
	if (titleEl) titleEl.textContent = target.title;
	const countEl = document.getElementById('cmtCount');
	if (countEl) countEl.textContent = '';
	renderKugouCommentsPage();
}

(function initKugouComments() {
	const prev = document.getElementById('cmtPrev');
	const next = document.getElementById('cmtNext');
	if (prev) prev.addEventListener('click', () => {
		if (kugouCmtState && kugouCmtState.page > 1) { kugouCmtState.page--; renderKugouCommentsPage(); }
	});
	if (next) next.addEventListener('click', () => {
		if (kugouCmtState && kugouCmtState.page < kugouCmtState.maxPage) { kugouCmtState.page++; renderKugouCommentsPage(); }
	});
	/* 楼中楼子视图：委托 + 返回 + 独立分页（innerHTML 重渲染不丢事件） */
	const host = document.getElementById('cmtList');
	if (host) host.addEventListener('click', (e) => {
		const img = e.target.closest('.cmt-image');
		if (img) {
			e.stopPropagation();
			openKugouCommentImage(img);
			return;
		}
		const repliesBtn = e.target.closest('.cmt-replies-btn');
		if (repliesBtn) {
			e.stopPropagation();
			openKugouRepliesView(repliesBtn);
		}
	});
	/* 配图键盘可达：Enter/Space 与点击等价（role=button + tabindex=0 见 kugouCommentImagesHtml） */
	const cmtImageKeydown = (e) => {
		if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
		const img = e.target.closest && e.target.closest('.cmt-image');
		if (!img) return;
		e.preventDefault();
		e.stopPropagation();
		openKugouCommentImage(img);
	};
	if (host) host.addEventListener('keydown', cmtImageKeydown);
	const repHost = document.getElementById('cmtRepliesList');
	if (repHost) repHost.addEventListener('click', (e) => {
		const img = e.target.closest('.cmt-image');
		if (img) {
			e.stopPropagation();
			openKugouCommentImage(img);
		}
	});
	if (repHost) repHost.addEventListener('keydown', cmtImageKeydown);
	/* 楼中楼顶部的「父评论上下文框」也由 kugouCommentRowHtml 渲染（同样含配图），
	   漏挂委托的话那块配图点击后毫无反应 —— 又回到用户最初报的症状。 */
	const cmtParentHost = document.getElementById('cmtParentComment');
	if (cmtParentHost) cmtParentHost.addEventListener('click', (e) => {
		const img = e.target.closest('.cmt-image');
		if (img) {
			e.stopPropagation();
			openKugouCommentImage(img);
		}
	});
	if (cmtParentHost) cmtParentHost.addEventListener('keydown', cmtImageKeydown);
	const back = document.getElementById('cmtBackToComments');
	if (back) back.addEventListener('click', closeKugouRepliesView);
	const repPrev = document.getElementById('cmtRepPrev');
	if (repPrev) repPrev.addEventListener('click', () => {
		const rv = kugouCmtState && kugouCmtState.replyView;
		if (rv && rv.page > 1) { rv.page--; renderKugouRepliesPage(); }
	});
	const repNext = document.getElementById('cmtRepNext');
	if (repNext) repNext.addEventListener('click', () => {
		const rv = kugouCmtState && kugouCmtState.replyView;
		if (rv && rv.page < rv.maxPage) { rv.page++; renderKugouRepliesPage(); }
	});
})();

/* ==================== 酷狗「歌曲评论」结束 ==================== */

/* ==================== FAB 竖向灵动岛 ====================
   玻璃舱的展开/收起/拖拽/吸附全部由 js/fab-island.js 负责（平台无关，双源逐字节一致）。
   这里只负责「动作分发」：把 data-action 映射到对应的真实按钮点击。
   移动端隐藏的 pip 格、MV 开关关闭的 mv 格由 fab-island.js 的可见性过滤排除。 */
(function initFabMenu() {
const menu = document.getElementById('fabMenu');
const main = document.getElementById('fabMain');
if (!menu || !main) return;

function activateAction(action) {
  switch (action) {
  case 'mv':
    document.getElementById('mvButton').click();
    break;
  case 'share':
    document.getElementById('shareBtn').click();
    break;
  case 'pip':
    document.getElementById('pipBtn').click();
    break;
  case 'lyrics':
    document.getElementById('lyricsPanelBtn').click();
    break;
  case 'lyrics-toggle':
    document.getElementById('lyricsToggleBtn').click();
    break;
  case 'settings':
    document.getElementById('settingsToggle').click();
    break;
  case 'discover':
    document.getElementById('discoveryBtn').click();
    break;
  }
}

/* 玻璃舱手势引擎（js/fab-island.js）。若脚本缺失则降级为「点开即用」的旧式展开。 */
if (window.HarmoniaFabIsland && typeof window.HarmoniaFabIsland.init === 'function') {
  window.HarmoniaFabIsland.init({
    onActivate: function (action) { activateAction(action); }
  });
} else {
  main.addEventListener('click', function (e) {
    e.stopPropagation();
    menu.classList.toggle('expanded');
  });
  main.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); main.click(); }
  });
  document.addEventListener('click', function (e) {
    if (!menu.contains(e.target)) menu.classList.remove('expanded');
  });
  menu.querySelectorAll('.fab-item').forEach(function (item) {
    item.addEventListener('click', function (e) {
      e.stopPropagation();
      activateAction(item.getAttribute('data-action'));
      menu.classList.remove('expanded');
    });
    item.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); item.click(); }
    });
  });
}

/* PiP 激活态染色（沿用改造前逻辑：pip 按钮带 pip-active 类时给 FAB 格上色） */
const pipItem = document.querySelector('.fab-item[data-action="pip"]');
if (pipItem) {
  const syncPipState = () => {
    if (pipBtn && pipBtn.classList && pipBtn.classList.contains('pip-active')) {
      pipItem.style.background = 'var(--primary-gradient) !important';
      pipItem.style.color = '#fff';
      pipItem.style.borderColor = 'rgba(255,45,85,0.4)';
    } else {
      pipItem.style.background = '';
      pipItem.style.color = '';
      pipItem.style.borderColor = '';
    }
  };
  syncPipState();
  if (pipBtn) new MutationObserver(syncPipState).observe(pipBtn, {attributes:true,attributeFilter:['class']});
}
})();
onAudioPlayerMediaEvent('timeupdate', () => {
if (audioPlayer.paused || !currentPlayingId) return;
const now = Date.now();
if (now - _statsLastAccum < 5000) return;
_statsLastAccum = now;
harmoniaStats.totalSeconds = (harmoniaStats.totalSeconds || 0) + 5;
const _today = new Date().toISOString().slice(0, 10);
harmoniaStats.dailySeconds = harmoniaStats.dailySeconds || {};
harmoniaStats.dailySeconds[_today] = (harmoniaStats.dailySeconds[_today] || 0) + 5;
saveStatsThrottled();
});
function renderStats(){
const c=document.getElementById('statsContent');if(!c)return;
const total=harmoniaStats.totalSeconds||0;
const hrs=Math.floor(total/3600),mins=Math.floor((total%3600)/60);
const today=new Date().toISOString().slice(0,10);
const todaySec=(harmoniaStats.dailySeconds||{})[today]||0;
const todayMin=Math.floor(todaySec/60);
const pc=harmoniaStats.playCount||{},si=harmoniaStats.songInfo||{};
const top=Object.entries(pc).sort((a,b)=>b[1]-a[1]).slice(0,10);
const maxC=top.length>0?top[0][1]:1;
const totalPlays=Object.values(pc).reduce((a,b)=>a+b,0);
let h='<div class="stats-cards">';
h+='<div class="stat-card"><div class="stat-value"><span class="anim-num" data-target="'+hrs+'" data-suffix="h">0</span> <span class="anim-num" data-target="'+mins+'" data-suffix="m">0</span></div><div class="stat-label">总播放时长</div></div>';
h+='<div class="stat-card"><div class="stat-value"><span class="anim-num" data-target="'+todayMin+'" data-suffix="m">0</span></div><div class="stat-label">今日播放</div></div>';
h+='<div class="stat-card"><div class="stat-value"><span class="anim-num" data-target="'+Object.keys(pc).length+'" data-suffix="">0</span></div><div class="stat-label">播放歌曲数</div></div>';
h+='</div>';
if(totalPlays>0&&top.length>0){
h+='<div class="stats-chart-toggle"><button class="chart-toggle-btn active" data-view="bar">条形图</button><button class="chart-toggle-btn" data-view="pie">饼状图</button></div>';
h+='<div class="stats-chart-view" id="statsBarView">';
h+='<div style="font-size:14px;font-weight:600;margin-bottom:12px;color:rgba(255,255,255,0.85);">最常听 Top '+top.length+'</div>';
top.forEach(([id,count],i)=>{const info=si[id]||{};const pct=Math.round(count/maxC*100);h+='<div class="stat-rank-row"><span class="stat-rank-num">'+(i+1)+'</span><div class="stat-rank-info"><div class="stat-rank-name">'+escapeHtml(info.name||'未知歌曲')+'</div><div class="stat-rank-artist">'+escapeHtml(info.artist||'')+'</div><div class="stat-bar-track"><div class="stat-bar-fill" style="transition-delay:'+(i*55)+'ms" data-width="'+pct+'%"></div></div></div><span class="stat-count">'+count+' 次</span></div>';});
h+='</div>';
h+='<div class="stats-chart-view" id="statsPieView" style="display:none;">'+buildPieChart(top,si,totalPlays)+'</div>';
}
if(top.length===0){h+='<div style="text-align:center;padding:20px;color:rgba(255,255,255,0.35);">还没有播放记录，去听几首歌吧</div>';}
h+='<div style="margin-top:20px;text-align:center;"><button class="ios-btn secondary" id="resetStatsBtn" style="font-size:12px;color:var(--error-color);">重置统计</button></div>';
c.innerHTML=h;
requestAnimationFrame(()=>{c.querySelectorAll('.anim-num').forEach(el=>animateNum(el));c.querySelectorAll('.stat-bar-fill').forEach(el=>{const w=el.dataset.width;if(w)el.style.width=w;});});
setupPieTooltip(c);
c.querySelectorAll('.chart-toggle-btn').forEach(btn=>{
btn.addEventListener('click',()=>{
c.querySelectorAll('.chart-toggle-btn').forEach(b=>b.classList.remove('active'));
btn.classList.add('active');
const view=btn.dataset.view;
const barView=document.getElementById('statsBarView');
const pieView=document.getElementById('statsPieView');
if(barView&&pieView){if(view==='pie'){barView.style.display='none';pieView.style.display='';}else{barView.style.display='';pieView.style.display='none';}}
});
});
const rb=document.getElementById('resetStatsBtn');
if(rb)rb.addEventListener('click',()=>{harmoniaStats={totalSeconds:0,playCount:{},songInfo:{},dailySeconds:{}};saveStats();renderStats();showDynamicIslandToast('统计已重置',1500);});
}
function setupPieTooltip(container){
const tooltip=document.getElementById('pieTooltip');if(!tooltip)return;
const pie=container.querySelector('.stats-pie');if(!pie)return;
pie.addEventListener('mousemove',e=>{
const slice=e.target.closest('.pie-slice');if(!slice)return;
const name=slice.dataset.name||'';const artist=slice.dataset.artist||'';const count=slice.dataset.count||'0';const pct=slice.dataset.pct||'0';
tooltip.innerHTML='<b>'+escapeHtml(name)+'</b>'+(artist?'<br><span style="opacity:.7">'+escapeHtml(artist)+'</span>':'')+'<br>'+count+' ('+pct+'%)';
tooltip.style.display='block';
const rect=container.getBoundingClientRect();
const x=Math.min(e.clientX-rect.left+12,rect.width-tooltip.offsetWidth-8);
const y=Math.min(e.clientY-rect.top+12,rect.height-tooltip.offsetHeight-8);
tooltip.style.left=x+'px';tooltip.style.top=y+'px';
slice.style.filter='brightness(1.25)';
});
pie.addEventListener('mouseleave',()=>{tooltip.style.display='none';pie.querySelectorAll('.pie-slice').forEach(s=>s.style.filter='');});
}
function animateNum(el){
const target=parseInt(el.dataset.target,10)||0;const suffix=el.dataset.suffix||'';const dur=800;const startT=performance.now();const startV=0;
function tick(now){
const t=Math.min((now-startT)/dur,1);const ease=1-Math.pow(1-t,3);const cur=Math.round(startV+(target-startV)*ease);
el.textContent=cur+suffix;
if(t<1)requestAnimationFrame(tick);
else el.textContent=target+suffix;
}
requestAnimationFrame(tick);
}
function buildPieChart(top,si,totalPlays){
const colors=['#ff2d55','#ff6b8a','#ff9bb3','#ffc2d1','#5ac8fa','#5856d6','#af52de','#ff9500','#ffcc00','#30d158'];
const size=180;const cx=size/2;const cy=size/2;const r=Math.min(cx,cy)-4;
const slices=top.slice(0,8);
const sliceTotal=slices.reduce((s,[_,c])=>s+c,0);
const startAngle=-Math.PI/2;
let svg='<svg viewBox="0 0 '+size+' '+size+'" class="stats-pie">';
svg+='<circle cx="'+cx+'" cy="'+cy+'" r="'+r+'" fill="rgba(255,255,255,0.04)"/>';
let accAngle=startAngle;
const paths=[];
slices.forEach(([id,count],i)=>{
const frac=count/sliceTotal;
let endAngle=accAngle+frac*2*Math.PI;
if(i===slices.length-1){endAngle=startAngle+2*Math.PI;}
const x1=cx+r*Math.cos(accAngle);const y1=cy+r*Math.sin(accAngle);
const x2=cx+r*Math.cos(endAngle);const y2=cy+r*Math.sin(endAngle);
const angle=endAngle-accAngle;const large=angle>Math.PI?1:0;
const d='M '+cx+' '+cy+' L '+x1+' '+y1+' A '+r+' '+r+' 0 '+large+' 1 '+x2+' '+y2+' Z';
const info=si[id]||{};const pct=Math.round(frac*100);
const name=info.name||'未知歌曲';
paths.push({d,color:colors[i%colors.length],name,artist:info.artist||'',count,pct});
svg+='<path class="pie-slice" fill="'+colors[i%colors.length]+'" data-name="'+escapeHtml(name)+'" data-artist="'+escapeHtml(info.artist||'')+'" data-count="'+count+'" data-pct="'+pct+'" d="'+d+'" style="opacity:0;animation:pieSliceIn 0.4s ease '+(i*0.08)+'s forwards"/>';
accAngle=endAngle;
});
svg+='</svg>';
let legend='<div class="stats-pie-legend">';
paths.forEach((p,i)=>{legend+='<div class="pie-leg-item" style="opacity:0;animation:pieSliceIn 0.3s ease '+(i*0.08+0.2)+'s forwards"><span class="pie-leg-dot" style="background:'+p.color+'"></span><span class="pie-leg-name">'+escapeHtml(p.name)+'</span><span class="pie-leg-count">'+p.pct+'%</span></div>';});
legend+='</div>';
const tt='<div class="stats-pie-tooltip" id="pieTooltip" style="display:none;"></div>';
return '<div class="stats-pie-container">'+svg+tt+legend+'</div>';
}
/* init 已在文件主体执行（见 :8462），defer 脚本执行时 readyState 已非 loading，此处不再重复调用 */
/* 空闲预取：**必须预取本地 vendor，不能预取 esm.sh**。
   原实现写的是 `import(AMLL_CORE_ESM_URL)`，而 AMLL_CORE_ESM_URL 指向
   https://esm.sh/...（见 :145）；但真正加载引擎的是 AMLL_MODULE_CANDIDATES[0]
   的 AMLL_VENDOR_CORE_URL（./js/vendor/...，见 :143/:5281）。
   ESM 模块缓存是**按 URL 键**的，两者 URL 不同 → 预取的 CDN 副本对主路径毫无帮助，
   等于每次冷启动白拉约 565 KB（473 KB core + 92 KB lyric）并额外付一次跨域往返，
   拉完即弃。实测（_perf-verify/net-probe-web.cjs）：主路径用 vendor ✓ 但预取仍打 esm.sh。
   现改为预取 vendor 自身：命中的话是零成本（同一 URL，主路径直接复用缓存），
   不命中也只是把本来就要下的文件提前到空闲期。 */
if(window.requestIdleCallback)requestIdleCallback(()=>{import(AMLL_VENDOR_CORE_URL).catch(()=>{});import(AMLL_VENDOR_LYRIC_URL).catch(()=>{});},{timeout:8000});

/* ═══════════ 配置迁移：导出（网页端） ═══════════
   将播放列表 / 功能设置 / API 密钥导出为 JSON 文件，
   供桌面/移动应用（实验性功能 → 导入配置文件）恢复。
   白名单与导入端保持一致（HARMONIA_MIGRATION_GROUPS）。 */
const HARMONIA_MIGRATION_VERSION = 1;
const HARMONIA_MIGRATION_GROUPS = {
  playlists: ['musicPlaylist', 'harmoniaPlaylists', 'musicFavorites', 'musicHistory', 'musicPlayerCustomOrder'],
  settings: ['musicPlayerVolume', 'playbackRate', 'rememberProgressEnabled', 'spatial3dEnabled', 'desktopLyricsPipEnabled', 'miniPlayerLyricsPillEnabled', 'lyricsSettings', 'wordLyricsSource', 'lyricsRendererMode', 'lyricsAnimationMode', 'timeDisplayMode', 'liquidGlassStyle', 'amllTtmlSource', 'musicSource', 'crossfadeEnabled', 'smartTransitionEnabled', 'stAnalysisCache5', 'stMixDuration', 'krcRemoveCredits', 'kugouAudioQuality', 'kugouVipAutoEnabled', 'mvFeatureEnabled', 'albumEffectEnabled', 'trackTransitionEnabled', 'dynamicBgEnabled', 'dynamicBgSpeed', 'musicPlayerEqSettings', 'settings-bg-mode', 'startupBgFetched', 'lastPlayPosition', 'harmoniaSleepTimer'],
  api: ['translationSettings', 'kugouToken', 'kugouUserId', 'kugouDfid', 'kugouNickname', 'kugouPic']
};
function collectHarmoniaMigrationData() {
  const data = {};
  Object.keys(HARMONIA_MIGRATION_GROUPS).forEach(function (group) {
    HARMONIA_MIGRATION_GROUPS[group].forEach(function (key) {
      if (data[key] !== undefined) return;
      try {
        const v = localStorage.getItem(key);
        if (v !== null) data[key] = v;
      } catch (_) {}
    });
  });
  return data;
}
function exportHarmoniaConfig() {
  const payload = {
    app: 'Harmonia',
    type: 'harmonia-config',
    version: HARMONIA_MIGRATION_VERSION,
    exportedAt: new Date().toISOString(),
    data: collectHarmoniaMigrationData()
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const d = new Date();
  const stamp = '' + d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
  a.href = url;
  a.download = 'Harmonia配置备份-' + stamp + '.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 3000);
  if (typeof showDynamicIslandToast === 'function') showDynamicIslandToast('配置文件已导出', 2000);
}
(function initMigrationExport() {
  const btn = document.getElementById('exportConfigBtn');
  if (btn) btn.addEventListener('click', exportHarmoniaConfig);
})();
/* 3D 丽音持久化引导。
 *
 * 为什么必须放在文件末尾
 * ──────────────────────
 * 本块依赖三个「脚本求值到声明处才初始化」的绑定：
 *   - const SPATIAL3D_KEY     （spatial3dEnabled 读取）
 *   - let stMixCtx            （ensureSpatial3dAttach 首行读取）
 *   - let eqGraphInitialized  （ensureSpatial3dASide 读取）
 * 若把它放在文件头部，访问这些绑定会抛 TDZ ReferenceError；而这些异常又被
 * 各自的 try/catch 吞掉，表现为「整块静默跳过」——用户看到的就是
 * 「上次开了 3D 丽音，这次启动不生效，必须去设置里关一次再开」。
 * 放在末尾可保证所有绑定已初始化完毕。
 *
 * 三路覆盖：启动即试一次；首次真实手势兜底（AudioContext 自动播放策略）；
 * play 事件覆盖自动续播路径。 */
function bootstrapSpatial3dPersistence() {
if (!spatial3dEnabled()) return;
try { ensureSpatial3dAttach().catch(() => {}); } catch (e) { console.warn('[Spatial3d] 启动挂图失败:', e && e.message); }
const _spatial3dGesture = () => {
try { ensureSpatial3dAttach().catch(() => {}); } catch (e) { console.warn('[Spatial3d] 手势挂图失败:', e && e.message); }
document.removeEventListener('pointerdown', _spatial3dGesture);
document.removeEventListener('keydown', _spatial3dGesture);
};
document.addEventListener('pointerdown', _spatial3dGesture);
document.addEventListener('keydown', _spatial3dGesture);
try {
onAudioPlayerMediaEvent('play', () => {
if (spatial3dEnabled() && !stMixAGain) ensureSpatial3dAttach().catch(() => {});
});
} catch (e) { console.warn('[Spatial3d] 注册 play 监听失败:', e && e.message); }
}
bootstrapSpatial3dPersistence();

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
      /* key 末尾带 list.length，保证同一分页下同名设置项（极少见）不会互相覆盖 */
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
  /* 必须先绑定点击委托：委托只在 ensureSearchResultsDelegation() 里挂一次，
     而它原本只在歌曲通路（displaySearchResults）被调用。设置结果走这里渲染时
     若不主动调用，结果条目点了没有任何反应 —— 实测踩过。 */
  ensureSearchResultsDelegation();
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
    /* 分页级条目（统计/更新日志/关于）用 .group 变体徽标以示区别 */
    const isPage = entry.anchor && entry.anchor.classList && entry.anchor.classList.contains('settings-tab-content');
    const badgeClass = isPage ? 'island-setting-badge group' : 'island-setting-badge';
    const desc = (entry.desc || entry.group || '').slice(0, 60);
    item.innerHTML =
      '<div class="island-result-info">' +
        '<div class="island-result-title-row">' +
          '<div class="island-result-title">' + escapeHtml(entry.title) + '</div>' +
          '<span class="' + badgeClass + '">' + escapeHtml(entry.tabLabel) + '</span>' +
        '</div>' +
        '<div class="island-result-artist">' + escapeHtml(desc) + '</div>' +
      '</div>' +
      '<div class="island-result-actions"><i class="fas fa-reply"></i></div>';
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
    pagination.style.display = 'none';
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

