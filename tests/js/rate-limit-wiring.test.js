/* 限流治理接线守卫（2026-10-17）
 *
 * 背景：预加载风暴的根因是 main.js 里「timeupdate → 预加载」这条热路径缺少闸门，
 * 以及 wrappedFetch 没走统一调度器。纯函数与调度器的行为已由
 * `preload-gate.test.js` / `net-scheduler.test.js` 覆盖；本文件只做**静态接线守卫**：
 * 防止未来重构时把接线删掉而单测仍然全绿（"实现正确但没接上"）。
 *
 * 断言的是"调用点存在且形态正确"，不重复验证行为语义。
 *
 * 运行：cd Harmonia && npm run test:js
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const MAIN_JS = path.join(ROOT, 'js', 'main.js');
const MAIN_HTML = path.join(ROOT, 'main.html');
const src = fs.readFileSync(MAIN_JS, 'utf8');
const html = fs.readFileSync(MAIN_HTML, 'utf8');

function extractFn(name) {
  const mark = 'function ' + name;
  const start = src.indexOf(mark);
  if (start < 0) return null;
  let i = start + mark.length;
  while (i < src.length && src[i] !== '{') i++;
  if (src[i] !== '{') return null;
  let depth = 0;
  let inStr = null;
  for (; i < src.length; i++) {
    const ch = src[i];
    if (inStr) {
      if (ch === '\\') { i++; continue; }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) break; }
  }
  return depth === 0 ? src.slice(start, i + 1) : null;
}

/* 上面前提是"函数体花括号配对"。当函数**签名默认值**里含 `{}`（如 `options = {}`）时，
   配对起点会落在参数默认值上，导致截断或跨函数。故这里按「函数名 + 到下一个顶层
   function/async function 声明之间」切段——对静态接线守卫足够精确，且不受签名影响。 */
function extractFnRegion(name) {
  const marks = ['function ' + name + '(', 'function ' + name + ' ('];
  let start = -1;
  for (const m of marks) {
    const idx = src.indexOf(m);
    if (idx >= 0 && (start < 0 || idx < start)) start = idx;
  }
  if (start < 0) return null;
  // 下一个顶层函数声明（行首 async function / function）作为结束边界
  const rest = src.slice(start + 10);
  const m = rest.match(/\n(?:async )?function [A-Za-z_$]/);
  const end = m ? start + 10 + m.index : src.length;
  return src.slice(start, end);
}

/* ── 1. 脚本加载顺序：调度器必须在 main.js 之前 ─────────────────────── */

// 注意：main.html 的注释里也出现 "js/main.js" 字样（如「逻辑见 js/main.js」），
// 因此必须按 **script 标签** 精确定位，不能用裸 indexOf。
// 另：标签带 `?v=N` 查询串，匹配须允许可选 query。
function scriptTagIndex(htmlText, srcPart) {
  const escaped = srcPart.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('<script[^>]*src="' + escaped + '(?:\\?[^"]*)?"');
  const m = htmlText.match(re);
  return m ? m.index : -1;
}

test('main.html 在 main.js 之前加载 net-scheduler.js', () => {
  const schedIdx = scriptTagIndex(html, 'js/lib/net-scheduler.js');
  assert.ok(schedIdx >= 0, 'main.html 缺少 js/lib/net-scheduler.js 的 script 标签');
  const mainIdx = scriptTagIndex(html, 'js/main.js');
  assert.ok(mainIdx >= 0, 'main.html 缺少 js/main.js 的 script 标签');
  assert.ok(schedIdx < mainIdx, 'net-scheduler.js 必须早于 main.js 加载');
});

test('main.html 在 main.js 之前加载 pure.js（闸门依赖它）', () => {
  const pureIdx = scriptTagIndex(html, 'js/lib/pure.js');
  assert.ok(pureIdx >= 0, 'main.html 缺少 js/lib/pure.js 的 script 标签');
  assert.ok(pureIdx < scriptTagIndex(html, 'js/main.js'));
});

/* ── 2. 调度器接入 wrappedFetch ─────────────────────────────────────── */

test('main.js 创建了 netScheduler 实例并暴露 __netStats()', () => {
  assert.ok(/const netScheduler = \(function \(\) \{/.test(src), '缺少 netScheduler 实例创建');
  assert.ok(/window\.__netStats\s*=/.test(src), '缺少 window.__netStats() 观测入口');
});

test('main.js 声明了 gdstudio 的 host 限流策略', () => {
  assert.ok(/music-api\.gdstudio\.xyz['"]?\s*:\s*\{/.test(src),
    '缺少 music-api.gdstudio.xyz 的 host 策略（并发/间隔）');
});

test('wrappedFetch 走调度器（而非直接 fetch）', () => {
  const body = extractFnRegion('wrappedFetch');
  assert.ok(body, '未找到 wrappedFetch');
  assert.ok(/netScheduler\s*\?\s*netScheduler\.fetch\s*:\s*fetch/.test(body),
    'wrappedFetch 必须优先走 netScheduler.fetch，缺失时退化为 fetch');
  assert.ok(/await doFetch\(input, finalInit\)/.test(body),
    'wrappedFetch 必须通过 doFetch 发起请求');
});

test('wrappedFetch 不再直接调用裸 fetch（防止绕过调度器）', () => {
  const body = extractFnRegion('wrappedFetch');
  // 只排除真正的调用形态 `await fetch(`；`netScheduler ? netScheduler.fetch : fetch`
  // 里的 fetch 是作为值引用的回退分支，不构成绕过。
  const direct = body.match(/await\s+fetch\s*\(/g) || [];
  assert.equal(direct.length, 0, 'wrappedFetch 内不得直接 await fetch(...)（会绕过限流）');
});

test('wrappedFetch 透传 _priority 给调度器（必须用私有名）', () => {
  const body = extractFnRegion('wrappedFetch');
  assert.ok(/finalInit\._priority/.test(body), 'wrappedFetch 必须设置 init._priority');
  // 事故回归：`priority` 是标准化的 RequestInit 枚举字段（'high'|'low'|'auto'），
  // 传数字会让浏览器在**发出任何网络请求之前**抛 TypeError，
  // 表现为「F12 里看不到任何 API 请求」。故绝不能写 init.priority。
  assert.ok(!/finalInit\.priority\s*=/.test(body),
    '绝不能写 init.priority —— 会让所有请求在发出网络前就被枚举校验拒绝');
});

/* ── 3. 预加载闸门接线 ─────────────────────────────────────────────── */

test('preloadNextSongForGapless 使用 decideGaplessPreload 闸门', () => {
  const body = extractFnRegion('preloadNextSongForGapless');
  assert.ok(body, '未找到 preloadNextSongForGapless');
  assert.ok(/decideGaplessPreload/.test(body), '缺少 decideGaplessPreload 闸门调用');
  assert.ok(/action !== 'start'/.test(body), '缺少 action 判定（skip 时必须提前返回）');
});

test('preloadNextSongForGapless 失败时记录退避（不再立刻无限重试）', () => {
  const body = extractFnRegion('preloadNextSongForGapless');
  assert.ok(/recordPreloadFailure/.test(body), '失败分支必须调用 recordPreloadFailure');
});

test('preloadNextSongForGapless 成功时清空失败状态', () => {
  const body = extractFnRegion('preloadNextSongForGapless');
  assert.ok(/recordPreloadSuccess/.test(body), '成功分支必须调用 recordPreloadSuccess');
});

test('preloadNextSongForGapless 维护在途标记（在途去重的前提）', () => {
  const body = extractFnRegion('preloadNextSongForGapless');
  assert.ok(/gaplessPreloadPendingSongId\s*=\s*nextSong\.id/.test(body),
    '必须在发请求前设置 gaplessPreloadPendingSongId');
  assert.ok(/gaplessPreloadPendingSongId\s*=\s*null/.test(body),
    '必须在 finally 中清空 gaplessPreloadPendingSongId');
});

test('预加载把 signal 真正传进 getAudioUrl（旧实现的 abort 是空转）', () => {
  const body = extractFnRegion('preloadNextSongForGapless');
  assert.ok(/getAudioUrl\([^)]*signal/.test(body),
    'getAudioUrl 调用必须传入 signal');
});

test('getAudioUrl 接受并透传 options.signal', () => {
  const body = extractFnRegion('getAudioUrl');
  assert.ok(body, '未找到 getAudioUrl');
  assert.ok(/options\s*=\s*\{\}/.test(body), 'getAudioUrl 必须有第 4 个 options 参数');
  assert.ok(/init\.signal\s*=\s*options\.signal/.test(body), '必须把 options.signal 写进 init');
});

test('getAudioUrl 透传 priority 到 init 时必须改名为 _priority', () => {
  const body = extractFnRegion('getAudioUrl');
  assert.ok(/init\._priority\s*=\s*options\.priority/.test(body),
    'options.priority（调用方接口）应落到 init._priority（下发字段）');
  assert.ok(!/init\.priority\s*=/.test(body), 'init.priority 会让请求被枚举校验拒绝');
});

/* ── 4. 优先级标注：交互请求必须高于预取 ───────────────────────────── */

test('playSong 的 URL/封面请求标注为交互优先级 0', () => {
  assert.ok(/getAudioUrl\(song\.id, song\.source, song, \{ priority: 0 \}\)/.test(src),
    'playSong 的 getAudioUrl 必须标注 priority: 0');
  assert.ok(/getAlbumArtUrl\(song\.pic_id, song\.source, \{ priority: 0 \}\)/.test(src),
    'playSong 的 getAlbumArtUrl 必须标注 priority: 0');
});

test('用户搜索标注为交互优先级 0（下发字段必须是 _priority）', () => {
  // searchMusic 把优先级**直接**写进 wrappedFetch 的 init，所以必须用私有名。
  // （对比：getAudioUrl/getAlbumArtUrl 的 `{ priority: 0 }` 是 options 参数，
  //   由函数内部转成 init._priority，属合法用法，不在本条断言范围内。）
  assert.ok(/count=20&pages=\$\{page\}`\s*,\s*\{\s*_priority:\s*0\s*\}/.test(src),
    'searchMusic 的搜索请求必须标注 _priority: 0');
});

test('歌词 ID 匹配的单次搜索标注为预取优先级 1（下发字段必须是 _priority）', () => {
  const resolver = src.slice(src.indexOf('async function resolveNeteaseSongId('), src.indexOf('async function fetchAMLLTTMLByNeteaseId('));
  assert.ok(/wrappedFetch\(url\.toString\(\), \{ _priority: 1 \}\)/.test(resolver),
    'resolveNeteaseSongId 的单次搜索必须标注 _priority: 1');
  assert.ok(!/wrappedFetch\([^)]*\{ priority: 1 \}\)/.test(resolver),
    '不得再出现裸 priority: 1 传给 wrappedFetch');
});

test('全局守卫：main.js 中不存在会被下发的裸 priority init 字段', () => {
  // 事故回归总闸：任何 `{ priority: <数字> }` 直接传给 wrappedFetch/fetch 都会
  // 让浏览器抛枚举 TypeError，请求静默消失。这里扫描全文件兜底。
  const bad = src.match(/wrappedFetch\([^)]*\{\s*priority:\s*\d/g) || [];
  assert.equal(bad.length, 0, '存在裸 priority init 字段：' + JSON.stringify(bad));
  const badInit = src.match(/\b(?:finalInit|_init|init)\.priority\s*=/g) || [];
  assert.equal(badInit.length, 0, '存在 init.priority 赋值：' + JSON.stringify(badInit));
});

/* ── 5. 预加载闸门状态必须与 pure.js 规则配套 ─────────────────────── */

test('main.js 声明了闸门所需的全部状态变量', () => {
  for (const name of [
    'gaplessPreloadPendingSongId',
    'gaplessPreloadFailSongId',
    'gaplessPreloadFailCount',
    'gaplessPreloadFailUntil',
    'gaplessPreloadLastAttemptAt'
  ]) {
    assert.ok(new RegExp('let ' + name + '\\s*=').test(src), '缺少状态变量: ' + name);
  }
});

test('main.js 声明了最小尝试间隔常量', () => {
  assert.ok(/GAPLESS_PRELOAD_MIN_INTERVAL_MS\s*=\s*\d+/.test(src),
    '缺少 GAPLESS_PRELOAD_MIN_INTERVAL_MS 常量');
});

/* ── 6. 更新日志重试接线（2026-10-17）──────────────────────────────── */

/* 为什么不用 extractFnRegion：
   新代码位于 initChangelog IIFE 内部，其后紧跟的 IIFE 以 `(function ` 开头，
   不匹配 `\nfunction ` 边界 → 区域会一路延伸到文件末尾，把后面无关的
   `await fetch(`（灵动岛/评论等）一起扫进来，导致「不得使用裸 fetch」**误报**。
   故这里用**显式锚点**切片，范围确定。 */
function sliceBetween(startMark, endMark) {
  const i = src.indexOf(startMark);
  if (i < 0) return null;
  const j = src.indexOf(endMark, i);
  return src.slice(i, j < 0 ? i + 4000 : j);
}
const CHANGELOG_BODY = () => sliceBetween('async function loadChangelog', 'changelogTab.addEventListener');

test('loadChangelog: 只在成功后置 changelogLoaded（否则重试按钮永远无效）', () => {
  const body = CHANGELOG_BODY();
  assert.ok(body, '未找到 loadChangelog');
  // 事故模式：loaded = true 写在请求之前 → 失败后 loaded 仍为 true → 无法重试
  const idxLoadedTrue = body.indexOf('changelogLoaded = true');
  const idxTry = body.indexOf('try {');
  assert.ok(idxLoadedTrue > 0, '必须存在 changelogLoaded = true');
  assert.ok(idxTry > 0, '必须存在 try 块');
  assert.ok(idxLoadedTrue > idxTry,
    'changelogLoaded = true 必须出现在 try 块之后（成功路径），不能在请求前');
});

test('loadChangelog: 支持 force 重试参数', () => {
  const body = CHANGELOG_BODY();
  assert.ok(/function loadChangelog\(opts\)/.test(body), 'loadChangelog 必须接受 opts');
  assert.ok(/force/.test(body), '必须支持 force 选项');
});

test('loadChangelog: 错误态渲染重试按钮并绑定点击', () => {
  const region = sliceBetween('function renderChangelogError', 'async function loadChangelog');
  assert.ok(region && /changelogRetryBtn/.test(region), '错误态必须包含重试按钮 id');
  const body = CHANGELOG_BODY();
  assert.ok(/changelogRetryBtn/.test(body), 'loadChangelog 必须为按钮绑定点击事件');
});

test('loadChangelog: 走 wrappedFetch 而非裸 fetch（不绕过限流收口）', () => {
  const body = CHANGELOG_BODY();
  assert.ok(/wrappedFetch\(/.test(body), '更新日志请求必须走 wrappedFetch');
  assert.ok(!/await fetch\(/.test(body), '不得使用裸 fetch');
});

test('loadChangelog: 请求标注后台优先级 _priority', () => {
  // _priority 落在 CHANGELOG_FETCH_INIT 常量里（在 loadChangelog 之前定义），
  // 故切片起点取该常量，终点仍是 tab 事件绑定。
  const region = sliceBetween('const CHANGELOG_FETCH_INIT', 'changelogTab.addEventListener');
  assert.ok(region, '未找到 CHANGELOG_FETCH_INIT 区块');
  assert.ok(/_priority:\s*2/.test(region), '更新日志属后台档，应标注 _priority: 2');
  assert.ok(!/[^_]\bpriority:\s*2/.test(region), '不得使用裸 priority 字段');
  const body = CHANGELOG_BODY();
  assert.ok(/CHANGELOG_FETCH_INIT/.test(body), 'loadChangelog 必须使用该 init 常量');
});

test('更新日志: online 时若处于失败态则自动重试一次', () => {
  const region = sliceBetween('async function loadChangelog', '(function initDevProgress');
  assert.ok(region && /addEventListener\('online'/.test(region), '缺少 online 自动重试');
  assert.ok(region && /changelogError/.test(region), '自动重试必须以 changelogError 为条件');
});

test('main.js 提供 describeHttpError 供错误文案分级复用', () => {
  assert.ok(/function describeHttpError\(/.test(src), '缺少 describeHttpError');
  const body = sliceBetween('function describeHttpError', 'function initChangelog');
  assert.ok(body && /网络不可用/.test(body), '应区分网络层失败');
  assert.ok(body && /AbortError/.test(body), '应区分超时');
});

/* ── 7. 最新开发进度接线（2026-10-17）──────────────────────────────── */

/* 同样用显式锚点切片（理由见第 6 节的 sliceBetween 注释）：
   initDevProgress 之后紧跟 `document.querySelectorAll('.settings-tab')`，以此为右边界。 */
const DEV_PROGRESS_BODY = () => sliceBetween('(function initDevProgress', "document.querySelectorAll('.settings-tab')");

test('main.js 定义 initDevProgress 并读取三个 DOM 节点', () => {
  const body = DEV_PROGRESS_BODY();
  assert.ok(body, '缺少 initDevProgress');
  for (const id of ['devProgressContent', 'devProgressTime', 'devProgressRefresh']) {
    assert.ok(body.includes(id), '缺少 DOM 节点引用: ' + id);
  }
});

test('开发进度使用 github-feed 库且注入 wrappedFetch', () => {
  const body = DEV_PROGRESS_BODY();
  assert.ok(/HarmoniaGithubFeed/.test(body), '必须使用 window.HarmoniaGithubFeed');
  assert.ok(/createGithubFeed/.test(body), '必须调用 createGithubFeed');
  assert.ok(/createFeedStore/.test(body), '必须创建缓存 store');
  assert.ok(/fetchImpl/.test(body), '必须注入 fetchImpl');
  assert.ok(/wrappedFetch/.test(body), 'fetchImpl 必须走 wrappedFetch');
});

test('开发进度在空闲时静默预取一次', () => {
  const body = DEV_PROGRESS_BODY();
  assert.ok(/requestIdleCallback/.test(body), '应在 requestIdleCallback 中预取');
});

test('开发进度渲染前对正文做 escapeHtml（外部不可信数据）', () => {
  const body = DEV_PROGRESS_BODY();
  assert.ok(/escapeHtml\(model\.body\)/.test(body), '评论正文必须 escapeHtml');
  assert.ok(/pre-wrap/.test(body), '正文应保留换行（white-space: pre-wrap）');
});

test('开发进度不解析 markdown（不把原文直出 innerHTML）', () => {
  const body = DEV_PROGRESS_BODY();
  assert.ok(!/innerHTML\s*=\s*model\.body/.test(body), '不得把原文直接塞进 innerHTML');
  assert.ok(!/parseChangelog\(\s*model\.body/.test(body), '不得复用 markdown 解析器');
});

test('开发进度处理配额冷却与网络失败文案', () => {
  const body = DEV_PROGRESS_BODY();
  assert.ok(/rateLimited/.test(body), '必须处理配额冷却提示');
  assert.ok(/配额已用完/.test(body), '必须有配额耗尽的专用文案');
  assert.ok(/describeHttpError/.test(body), '网络错误应复用 describeHttpError');
});

test('开发进度把链接渲染为可点击的「查看该评论」', () => {
  const body = DEV_PROGRESS_BODY();
  assert.ok(/htmlUrl/.test(body), '必须使用模型里的 htmlUrl');
  assert.ok(/rel="noopener noreferrer"/.test(body), '外链必须带 rel=noopener noreferrer');
});

test('调度器声明了 api.github.com 的 host 策略', () => {
  assert.ok(/['"]api\.github\.com['"]\s*:\s*\{/.test(src),
    '缺少 api.github.com 的限流策略');
});
