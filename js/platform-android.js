/**
 * Android 悬浮歌词（桌面歌词）的主 WebView 侧适配层。
 *
 * 为什么单独成文件：`main.js` 已 934 KB，而历史上正是在 `main.js` 上发生过一次
 * 源码分叉事故，Android 专属的悬浮歌词实现整段丢失（原生插件仍在，但成了死代码，
 * 见 _perf3/FINAL-REPORT.md §2.3）。把 Android 代码隔离到这里后，
 * main.js 只需几行入口分派，分叉的爆炸半径也小得多。
 *
 * 架构：本文件只负责「把原始歌词与时钟推给悬浮窗」。
 * 选行、逐字填充、时钟插值全部在悬浮窗内本地完成（见 assets/floating-lyrics/）。
 * 因此稳态播放时跨桥只有 ≤1 次/秒的 setClock，与歌词密度无关。
 *
 * 本文件在网页端也加载，但所有入口都以 flIsCapacitorAndroid() 守卫，网页端无副作用。
 */
'use strict';

/* ── 平台判定 ──────────────────────────────────────────────────
 *
 * 用**私有**辅助函数，不碰 window.isCapacitorAndroid：
 *   - 客户端树的 main.js 已定义全局 isCapacitorAndroid()（MediaSession 用）；
 *   - 本文件在 main.js **之前**加载（defer 按文档顺序执行），此时该全局尚不存在，
 *     所以「已存在则复用」的写法在这里无效；
 *   - 而 main.js 稍后执行时又会定义同名全局，覆盖本文件写的任何版本。
 * 用私有名彻底避开这个顺序问题，两边语义一致但不互相干扰。
 */
function flIsCapacitorAndroid() {
  try {
    var cap = window.Capacitor;
    if (!cap) return false;
    if (typeof cap.getPlatform === 'function') return cap.getPlatform() === 'android';
    // Capacitor 8 WebView 运行时只注入低层桥（无 registerPlugin），用 nativePromise 存在性兜底
    if (typeof cap.nativePromise === 'function') return /Android/i.test(navigator.userAgent || '');
    return false;
  } catch (_) { return false; }
}

/* ── 插件获取 ────────────────────────────────────────────────── */

function getFloatingLyricsPlugin() {
  try {
    var cap = window.Capacitor;
    if (!cap) return null;
    if (typeof cap.registerPlugin === 'function') return cap.registerPlugin('FloatingLyrics');
    var native = function (method, opts) {
      return cap.nativePromise('FloatingLyrics', method, opts || {});
    };
    return {
      checkPermission: function () { return native('checkPermission'); },
      requestPermission: function () { return native('requestPermission'); },
      show: function (o) { return native('show', o); },
      hide: function () { return native('hide'); },
      destroy: function () { return native('destroy'); },
      takeCommands: function () { return native('takeCommands'); },
      setLyrics: function (o) { return native('setLyrics', o); },
      setClock: function (o) { return native('setClock', o); }
    };
  } catch (_) { return null; }
}

/* ── 歌词数据转换 ──────────────────────────────────────────────
 *
 * amLyricsData 有两条赋值路径，时间单位不同，必须显式区分：
 *   AMLL 路径（amLyricsData = renderLines）：毫秒 startTime/endTime，
 *          词字段 w.startTime/w.endTime（毫秒）+ w.word
 *   legacy 路径（amLyricsData = legacyLines）：秒 time/end，
 *          词字段 w.start/w.end（秒）+ w.text
 *
 * 不能用 `||` 混用两路：startTime = 0 是合法零值，会被误判为「字段不存在」。
 */

function androidLineStartSec(ln) {
  if (!ln) return 0;
  if (Number.isFinite(Number(ln.startTime))) return Number(ln.startTime) / 1000;
  if (Number.isFinite(Number(ln.time))) return Number(ln.time);
  return 0;
}

function androidLineEndSec(ln) {
  if (!ln) return 0;
  if (Number.isFinite(Number(ln.endTime))) return Number(ln.endTime) / 1000;
  if (Number.isFinite(Number(ln.end))) return Number(ln.end);
  return 0;
}

function androidWordStartSec(w, fallback) {
  if (!w) return fallback;
  if (Number.isFinite(Number(w.startTime))) return Number(w.startTime) / 1000;
  if (Number.isFinite(Number(w.start))) return Number(w.start);
  return fallback;
}

function androidWordEndSec(w, fallback) {
  if (!w) return fallback;
  if (Number.isFinite(Number(w.endTime))) return Number(w.endTime) / 1000;
  if (Number.isFinite(Number(w.end))) return Number(w.end);
  return fallback;
}

/** 把 amLyricsData 转成悬浮窗格式（统一用秒）。 */
function buildAndroidLyricLines() {
  var out = [];
  var src = (typeof amLyricsData !== 'undefined' && amLyricsData) ? amLyricsData : [];
  for (var i = 0; i < src.length; i++) {
    var ln = src[i];
    if (!ln) continue;
    var t = androidLineStartSec(ln);
    var e = androidLineEndSec(ln);
    var rawWords = ln.words || [];
    var words = [];
    for (var k = 0; k < rawWords.length; k++) {
      var w = rawWords[k];
      words.push({
        s: androidWordStartSec(w, t),
        e: androidWordEndSec(w, e || t + 5),
        x: w.text || w.word || ''
      });
    }
    out.push({
      t: t,
      e: e,
      x: (typeof lineTextFromAMLL === 'function' ? lineTextFromAMLL(ln) : '') || ln.text || '',
      tr: ln.translation || ln.translatedLyric || '',
      a: ln.agent || '',
      bg: ln.isBG ? 1 : 0,
      /* AMLL 路径的 normalizeAMLLLine 不透传 isPriorityBg（只有 isBG/isDuet/agent），
         legacy 路径有。沿用网页端副行判定语义：!isBG && (isPriorityBg || isDuet)。 */
      du: (ln.isDuet || ln.isPriorityBg) ? 1 : 0,
      w: words
    });
  }
  return out;
}

/* ── 推送 ────────────────────────────────────────────────────── */

var androidFloatingLyricsActive = false;
var androidFloatingLyricsPlugin = null;
var androidFloatingLyricsShown = false;
var androidClockTimer = null;
var androidLastClockTs = 0;
var androidLastLyricsSig = '';

/* 移动端 CSS 默认隐藏 #pipDesktopLyricsBtn（responsive.css:19）。
   Android 上这是悬浮歌词的主要入口之一，必须显式恢复。
   用内联样式而非改 CSS —— responsive.css 两棵树本来就不一致且无护栏，
   在本任务里动它会引入无关的漂移。 */
function androidApplyEntryVisibility(visible) {
  if (typeof pipDesktopLyricsBtn === 'undefined' || !pipDesktopLyricsBtn) return;
  pipDesktopLyricsBtn.style.setProperty('display', visible ? 'flex' : 'none', 'important');
}

/** 推一次歌词（换歌 / 歌词变更时调用）。 */
function pushAndroidFloatingLyrics(force) {
  if (!androidFloatingLyricsActive || !androidFloatingLyricsShown) return;
  var plugin = androidFloatingLyricsPlugin;
  if (!plugin || !plugin.setLyrics) return;
  var lines = buildAndroidLyricLines();
  var sig = String(lines.length) + ':' + (typeof currentPlayingId !== 'undefined' ? currentPlayingId : '');
  if (!force && sig === androidLastLyricsSig) return;
  androidLastLyricsSig = sig;
  var meta = {
    title: (currentSongInfo && currentSongInfo.name) || 'Harmonia',
    artist: (currentSongInfo && currentSongInfo.artist) || ''
  };
  try {
    var p = plugin.setLyrics({ lines: JSON.stringify(lines), meta: JSON.stringify(meta) });
    if (p && typeof p.catch === 'function') p.catch(function () {});
  } catch (_) { }
}

/** 推一次时钟心跳。 */
function pushAndroidClock(seek) {
  if (!androidFloatingLyricsActive || !androidFloatingLyricsShown) return;
  var plugin = androidFloatingLyricsPlugin;
  if (!plugin || !plugin.setClock) return;
  var now = Date.now();
  if (!seek && now - androidLastClockTs < 900) return;
  androidLastClockTs = now;
  try {
    var p = plugin.setClock({
      ct: (typeof audioPlayer !== 'undefined' && audioPlayer.currentTime) || 0,
      playing: !!(typeof isPlaying !== 'undefined' && isPlaying),
      rate: (typeof audioPlayer !== 'undefined' && audioPlayer.playbackRate) || 1,
      seek: !!seek
    });
    if (p && typeof p.catch === 'function') p.catch(function () {});
  } catch (_) { }
}

/** 心跳循环：稳态 ≤1 次/秒。 */
function startAndroidClockLoop() {
  stopAndroidClockLoop();
  androidLastClockTs = 0;
  androidClockTimer = setInterval(function () {
    pushAndroidClock(false);
  }, 1000);
}

function stopAndroidClockLoop() {
  if (androidClockTimer) { clearInterval(androidClockTimer); androidClockTimer = null; }
}

/* ── 开关 ────────────────────────────────────────────────────── */

function setAndroidFloatingLyricsOff() {
  androidFloatingLyricsActive = false;
  stopAndroidClockLoop();
  if (typeof desktopLyricsToggle !== 'undefined' && desktopLyricsToggle) desktopLyricsToggle.checked = false;
  try { localStorage.setItem('desktopLyricsPipEnabled', 'false'); } catch (_) { }
  if (typeof pipDesktopLyricsBtn !== 'undefined' && pipDesktopLyricsBtn) pipDesktopLyricsBtn.style.display = 'none';
  androidApplyEntryVisibility(false);
}

function openAndroidFloatingLyrics() {
  if (!flIsCapacitorAndroid()) return;
  var plugin = getFloatingLyricsPlugin();
  if (!plugin) {
    if (typeof showError === 'function') showError('悬浮歌词组件不可用', 2500);
    return;
  }
  androidFloatingLyricsPlugin = plugin;
  androidFloatingLyricsActive = true;
  if (typeof desktopLyricsToggle !== 'undefined' && desktopLyricsToggle) desktopLyricsToggle.checked = true;
  try { localStorage.setItem('desktopLyricsPipEnabled', 'true'); } catch (_) { }
  androidApplyEntryVisibility(true);

  plugin.checkPermission().then(function (r) {
    if (r && r.granted) {
      showAndroidFloatingLyricsWindow();
    } else {
      if (typeof showError === 'function') showError('需要悬浮窗权限', 2500);
      plugin.requestPermission().catch(function () { });
    }
  }).catch(function (e) {
    if (typeof showError === 'function') {
      showError('悬浮窗权限检查失败：' + ((e && e.message) || '未知错误'), 2500);
    }
    setAndroidFloatingLyricsOff();
  });
}

function showAndroidFloatingLyricsWindow() {
  var plugin = androidFloatingLyricsPlugin;
  if (!plugin) return;
  plugin.show({}).then(function () {
    androidFloatingLyricsShown = true;
    androidLastLyricsSig = '';
    pushAndroidFloatingLyrics(true);
    pushAndroidClock(true);
    startAndroidClockLoop();
  }).catch(function (e) {
    if (typeof showError === 'function') {
      showError('悬浮窗创建失败' + ((e && e.message) ? '：' + e.message : ''), 3500);
    }
    setAndroidFloatingLyricsOff();
  });
}

function closeAndroidFloatingLyrics() {
  androidFloatingLyricsActive = false;
  stopAndroidClockLoop();
  var plugin = androidFloatingLyricsPlugin;
  if (plugin && androidFloatingLyricsShown) {
    try { var p = plugin.hide(); if (p && typeof p.catch === 'function') p.catch(function () { }); } catch (_) { }
  }
  androidFloatingLyricsShown = false;
  androidLastLyricsSig = '';
  setAndroidFloatingLyricsOff();
}

/* ── 与主应用的联动钩子（由 main.js 调用）───────────────────── */

function androidFloatingLyricsOnLyricsChanged() {
  if (!androidFloatingLyricsActive) return;
  pushAndroidFloatingLyrics(true);
}

function androidFloatingLyricsOnPlaybackChanged() {
  if (!androidFloatingLyricsActive) return;
  pushAndroidClock(true);
}

/* Android 平台类：供 CSS/内联样式选择器使用 */
if (flIsCapacitorAndroid() && document.body) {
  document.body.classList.add('android-platform');
}
