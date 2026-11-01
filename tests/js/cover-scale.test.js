/* 专辑图随播放状态缩放的状态机（js/cover-scale.js）
 *
 * 设计文档：docs/superpowers/specs/2026-10-05-album-cover-playback-scale-design.md
 * 运行：cd Harmonia; npm run test:js
 * 依赖：零依赖。用 vm 在假 DOM / 假 media / 可拨动的假时钟上执行真实源码，不加载整个页面。
 *
 * 为什么不用 jsdom：本仓库有零依赖约定（参见 tests/js/player-card-centering.test.js），
 * 而 cover-scale.js 对 DOM 的依赖只有 classList.toggle 与 addEventListener 两处接口，
 * 手写替身比引入一个 DOM 实现更小、更可控。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..', '..');
const COVER_SCALE_SRC = fs.readFileSync(path.join(ROOT, 'js', 'cover-scale.js'), 'utf8');

/* ── 假 DOM / 假 media / 可拨动的假时钟 ── */

function makeCover() {
  const set = new Set();
  return {
    classList: {
      toggle(name, on) { if (on) set.add(name); else set.delete(name); },
      contains(name) { return set.has(name); },
    },
    isCompact() { return set.has('is-compact'); },
  };
}

function makeMedia(paused = true) {
  const handlers = Object.create(null);
  return {
    paused: paused,
    ended: false,
    /* 只派发事件，不自动改 paused/ended：调用方先摆好这两个属性再 fire，
       才能精确复现「换 src 时 pause 事件与 paused === true 同时成立」这类真实组合。 */
    fire(type) { (handlers[type] || []).forEach((fn) => fn()); },
    addEventListener(type, fn) { (handlers[type] = handlers[type] || []).push(fn); },
  };
}

function makeHarness(opts = {}) {
  const clock = { t: 1000000 };
  const store = Object.assign({}, opts.store);
  const win = {
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
    },
    __clock: clock,
  };
  win.window = win;
  vm.createContext(win);
  /* 假时钟：cover-scale.js 只用 Date.now() 读时间，覆盖这一个入口即可让
     「3s 续播窗口」「20s 闸门 TTL」的测试变成确定性的，不依赖真实等待。 */
  vm.runInContext('Date = { now: function () { return __clock.t; } };', win);
  vm.runInContext(COVER_SCALE_SRC, win, { filename: 'cover-scale.js' });
  const cover = makeCover();
  const players = opts.players || [makeMedia(), makeMedia()];
  win.HarmoniaCoverScale.init({ cover: cover, players: players });
  return { api: win.HarmoniaCoverScale, cover: cover, players: players, clock: clock, store: store };
}

/* ── 需求 1 / 2 / 4 / 5 ── */

test('空闲态初始为「大」：无 is-compact', () => {
  const h = makeHarness();
  assert.equal(h.cover.isCompact(), false);
  assert.equal(h.api.getState().expanded, true);
});

test('需求 1：未播放时发起播放请求 → 变小', () => {
  const h = makeHarness();
  h.api.notifyPlayRequest();
  assert.equal(h.cover.isCompact(), true);
  assert.equal(h.api.getState().expanded, false);
});

test('需求 2：媒体真的开始播放（play 事件）→ 变大', () => {
  const h = makeHarness();
  h.api.notifyPlayRequest();
  assert.equal(h.cover.isCompact(), true);
  h.players[0].paused = false;          /* play() 调用瞬间 paused 即为 false */
  h.players[0].fire('play');
  assert.equal(h.cover.isCompact(), false);
});

test('需求 4 / 5：用户暂停 → 变小；恢复播放 → 变大', () => {
  const h = makeHarness();
  const p = h.players[0];
  p.paused = false; p.fire('play');
  assert.equal(h.cover.isCompact(), false);

  p.paused = true; p.fire('pause');     /* 需求 4 */
  assert.equal(h.cover.isCompact(), true);

  p.paused = false; p.fire('play');     /* 需求 5 */
  assert.equal(h.cover.isCompact(), false);
});

test('交叉淡变：audioPlayer 已暂停但 audioPlayerB 在响 → 仍算「正在播放」', () => {
  const h = makeHarness();
  const [a, b] = h.players;
  b.paused = false; b.ended = false; b.fire('play');
  assert.equal(h.cover.isCompact(), false);

  a.paused = false; a.fire('play');
  a.paused = true; a.ended = false;     /* A 淡出暂停，B 仍在响 */
  b.paused = false; b.ended = false;
  a.fire('pause');
  assert.equal(h.cover.isCompact(), false);
});

test('已暂停时发起播放请求 → 保持小（切歌不改变大小的一半语义）', () => {
  const h = makeHarness();
  const p = h.players[0];
  p.paused = true; p.fire('pause');
  assert.equal(h.cover.isCompact(), true);
  h.api.notifyPlayRequest();
  assert.equal(h.cover.isCompact(), true);
});

/* ── 设置开关 ── */

test('开关关闭 → 恒为 scale(1)（无 is-compact）；重新开启按当前状态恢复', () => {
  const h = makeHarness();
  h.api.notifyPlayRequest();
  assert.equal(h.cover.isCompact(), true);

  h.api.setEnabled(false);
  assert.equal(h.cover.isCompact(), false, '关闭后即使处于小档状态也不得加类');
  assert.equal(h.store.coverScaleEnabled, 'false', '关闭必须持久化');

  h.api.setEnabled(true);
  assert.equal(h.cover.isCompact(), true, '重新开启后应恢复到当前应有状态');
});

test('存储值为 false 时 init 之后即为关闭态', () => {
  const h = makeHarness({ store: { coverScaleEnabled: 'false' } });
  assert.equal(h.api.isEnabled(), false);
  h.api.notifyPlayRequest();
  assert.equal(h.cover.isCompact(), false);
});

test('开关只闸渲染不闸跟踪：关闭期间媒体起播，重新开启后应为大档', () => {
  const h = makeHarness();
  const p = h.players[0];
  h.api.setEnabled(false);
  assert.equal(h.cover.isCompact(), false);

  p.paused = false; p.fire('play');   /* 关闭期间媒体真的开始播放 */
  assert.equal(h.api.getState().expanded, true, '关闭期间 expanded 仍须跟着媒体状态走');

  h.api.setEnabled(true);
  assert.equal(h.cover.isCompact(), false, '开启后应是大档，不得残留小档');
});

/* ── 需求 3：切换闸门 + ended 续播标记 ── */

test('需求 3：播放中切歌（换 src 引起的那次 pause）→ 尺寸不变', () => {
  const h = makeHarness();
  const p = h.players[0];
  p.paused = false; p.fire('play');                 /* 正在播放 → 大 */
  assert.equal(h.cover.isCompact(), false);

  h.api.notifyPlayRequest();                        /* playSong 同步前缀：闸门置位 */
  assert.equal(h.cover.isCompact(), false);

  p.paused = true; p.ended = false; p.fire('pause'); /* 换 src 引起的那次 pause */
  assert.equal(h.cover.isCompact(), false, '闸门生效期间不得缩');

  p.paused = false; p.fire('play');                  /* 新歌起播 */
  assert.equal(h.cover.isCompact(), false);
  assert.equal(h.api.getState().guardActive, false, '起播后闸门必须解除');
});

test('需求 3：已暂停时切歌 → 保持小（闸门不把它放大）', () => {
  const h = makeHarness();
  const p = h.players[0];
  p.paused = true; p.fire('pause');
  assert.equal(h.cover.isCompact(), true);

  h.api.notifyPlayRequest();
  p.paused = true; p.ended = false; p.fire('pause');
  assert.equal(h.cover.isCompact(), true, '闸门只「保持不变」，不主动放大');

  p.paused = false; p.fire('play');
  assert.equal(h.cover.isCompact(), false);
});

test('需求 3：自然播完（ended）→ 不缩小', () => {
  const h = makeHarness();
  const p = h.players[0];
  p.paused = false; p.fire('play');
  p.paused = true; p.ended = true; p.fire('ended');
  assert.equal(h.cover.isCompact(), false, '播完停住时「大」本来就是空闲态，不该缩');
});

test('需求 3：自然播完 + 自动接歌（含换 src）全程保持大', () => {
  const h = makeHarness();
  const p = h.players[0];
  p.paused = false; p.fire('play');
  p.paused = true; p.ended = true; p.fire('ended');   /* 播完 */
  assert.equal(h.cover.isCompact(), false);

  h.api.notifyPlayRequest();                          /* 自动接歌 */
  assert.equal(h.cover.isCompact(), false);

  p.ended = false; p.paused = true; p.fire('pause');  /* 换 src */
  assert.equal(h.cover.isCompact(), false);

  p.paused = false; p.fire('play');
  assert.equal(h.cover.isCompact(), false);
});

test('续播窗口一次性：消费之后再点歌必须变小（需求 1 不被 ended 永久吞掉）', () => {
  const h = makeHarness();
  const p = h.players[0];
  p.paused = false; p.fire('play');
  p.paused = true; p.ended = true; p.fire('ended');

  h.api.notifyPlayRequest();                          /* 消费续播窗口 */
  assert.equal(h.cover.isCompact(), false);
  h.api.notifyPlayRequest();                          /* 窗口已被消费 */
  assert.equal(h.cover.isCompact(), true);
});

test('续播窗口过期后点歌仍然变小（3s 窄缝的另一侧）', () => {
  const h = makeHarness();
  const p = h.players[0];
  p.paused = false; p.fire('play');
  p.paused = true; p.ended = true; p.fire('ended');
  assert.equal(h.api.getState().continuationActive, true);

  h.clock.t += 3001;                                  /* 越过 CONTINUATION_MS */
  assert.equal(h.api.getState().continuationActive, false);
  h.api.notifyPlayRequest();
  assert.equal(h.cover.isCompact(), true);
});

/* ── 票据结算：取地址失败后闸门必须解除 ── */

test('结算路径：请求失败（无 play）→ 闸门解除并收回小档', () => {
  const h = makeHarness();
  const p = h.players[0];
  p.paused = false; p.fire('play');
  const ticket = h.api.notifyPlayRequest();
  assert.ok(ticket > 0, 'notifyPlayRequest 必须返回正数票据');

  p.paused = true; p.fire('pause');                   /* 闸门内 → 保持大 */
  assert.equal(h.cover.isCompact(), false);
  assert.equal(h.api.getState().guardActive, true);

  h.api.notifyPlayRequestSettled(ticket);             /* 结算：无人播放 */
  assert.equal(h.cover.isCompact(), true, '失败后必须收回小档，否则暂停与加载态分不清');
  assert.equal(h.api.getState().pendingTicket, 0);
  assert.equal(h.api.getState().guardActive, false, '闸门必须解除，否则用户暂停时封面不缩');
});

test('结算路径：起播后再结算 → 不改变「大」', () => {
  const h = makeHarness();
  const p = h.players[0];
  p.paused = false; p.fire('play');
  const ticket = h.api.notifyPlayRequest();
  p.paused = false; p.fire('play');                   /* 新歌起播 */
  h.api.notifyPlayRequestSettled(ticket);
  assert.equal(h.cover.isCompact(), false);
});

test('过期票据被忽略：被 guardSongSwitch 挡掉的重复点击不得改动闸门归属', () => {
  const h = makeHarness();
  const p = h.players[0];
  p.paused = false; p.fire('play');
  const t1 = h.api.notifyPlayRequest();
  const t2 = h.api.notifyPlayRequest();
  assert.notEqual(t1, t2, '每次请求都必须拿到不同票据');

  h.api.notifyPlayRequestSettled(t1);                 /* 过期票据 */
  assert.equal(h.api.getState().pendingTicket, t2, '在途票据不得被过期票据清掉');
  assert.equal(h.api.getState().guardActive, true, '闸门不得被过期票据解除');

  h.api.notifyPlayRequestSettled(0);                  /* 未参与的调用方传 0 */
  assert.equal(h.api.getState().pendingTicket, t2);
});

test('闸门 TTL 兜底：超过 20s 后闸门失效，pause 能缩', () => {
  const h = makeHarness();
  const p = h.players[0];
  p.paused = false; p.fire('play');
  h.api.notifyPlayRequest();
  assert.equal(h.api.getState().guardActive, true);

  h.clock.t += 20001;
  assert.equal(h.api.getState().guardActive, false);
  p.paused = true; p.ended = false; p.fire('pause');
  assert.equal(h.cover.isCompact(), true, '闸门过期后不得继续吞掉 pause');
});

/* ── 自然播完的真实事件序（实测：pause 先于 ended，且 pause 时 ended 已为 true） ──
   这三条是 Task 2 实施期用 headless Chrome 探针实测后补的：原先的实现只考虑 ended 事件，
   会在「歌曲播完自动接下一首」这条最常见的路径上先缩再涨，违反需求 3。 */

test('自然播完时浏览器先发的那个 pause（ended 已为 true）→ 不得缩小', () => {
  const h = makeHarness();
  const p = h.players[0];
  p.paused = false; p.fire('play');
  assert.equal(h.cover.isCompact(), false);

  p.paused = true; p.ended = true; p.fire('pause');   /* 实测事件序的第一个事件 */
  assert.equal(h.cover.isCompact(), false, '播完引起的 pause 不得缩，否则自动接歌会先缩再涨');
});

test('完整自然播完事件序（pause→ended→自动接歌→换 src→起播）每一步都保持大', () => {
  const h = makeHarness();
  const p = h.players[0];
  p.paused = false; p.fire('play');

  p.paused = true; p.ended = true; p.fire('pause');
  assert.equal(h.cover.isCompact(), false, '步骤1：浏览器先发的 pause');

  p.fire('ended');
  assert.equal(h.cover.isCompact(), false, '步骤2：ended');

  h.api.notifyPlayRequest();                          /* 自动接歌 */
  assert.equal(h.cover.isCompact(), false, '步骤3：自动接歌请求');

  p.ended = false; p.paused = true; p.fire('pause');  /* 换 src */
  assert.equal(h.cover.isCompact(), false, '步骤4：换 src 的 pause');

  p.paused = false; p.fire('play');
  assert.equal(h.cover.isCompact(), false, '步骤5：新歌起播');
});

test('修不得过头：媒体未 ended 的真实暂停必须仍然缩小', () => {
  const h = makeHarness();
  const p = h.players[0];
  p.paused = false; p.fire('play');
  p.paused = true; p.ended = false; p.fire('pause');
  assert.equal(h.cover.isCompact(), true, 'ended 为 false 的 pause 就是用户暂停（需求 4）');
});

test('暂停判定只看事件来源元素：兄弟元素残留 ended=true 不得吞掉本元素的真实暂停', () => {
  const h = makeHarness();
  const [a, b] = h.players;
  a.paused = false; a.fire('play');
  b.ended = true; b.paused = true;           /* B 残留「已播完」状态 */
  a.paused = true; a.ended = false; a.fire('pause');   /* A 上的真实用户暂停 */
  assert.equal(h.cover.isCompact(), true, 'A 自己的 ended 为 false，就是用户暂停（需求 4）');
});

/* ── CSS 契约 ── */

test('CSS：.album-cover 收敛为显式 transform 过渡，且小档/reduced-motion 规则齐备', () => {
  const css = fs.readFileSync(path.join(ROOT, 'css', 'player.css'), 'utf8');
  const flat = css.replace(/\s+/g, ' ');

  /* 1. 基态：不能再是 transition:all —— 它会把缩小方向也按 0.48s/放大缓动播完，
        覆盖掉 .is-compact 上为缩小单独设的 0.26s。 */
  const base = flat.match(/\.album-cover\{([^}]*)\}/);
  assert.ok(base, '未找到 .album-cover 规则');
  assert.doesNotMatch(base[1], /transition:\s*all/, '.album-cover 仍在用 transition:all');
  assert.match(base[1], /transition:\s*transform\s+0\.48s/, '.album-cover 基态未显式过渡 transform 0.48s');

  /* 2. 小档：以首次出现 .album-cover.is-compact 为界，其后即本次追加的整节。 */
  const tail = flat.slice(flat.indexOf('.album-cover.is-compact'));
  assert.ok(tail.length > 0, '未找到 .album-cover.is-compact 规则');
  assert.match(tail, /transform:\s*scale\(0\.8\)/, '小档尺寸不对（应为 0.8）');
  assert.match(tail, /transition:\s*transform\s+0\.26s cubic-bezier\(0\.33, 1, 0\.68, 1\)/,
    '缩小方向未显式过渡 0.26s cubic-bezier(0.33, 1, 0.68, 1)（实测定下的曲线，改它需重跑 A/B）');

  /* 3. reduced-motion：本项目既有写法是把它压到 0.01ms（见 player.css 顶部 .leftcontent 那段）。 */
  assert.match(tail, /@media \(prefers-reduced-motion: reduce\)/, '追加节里缺少 reduced-motion 分支');
  assert.match(tail, /transition-duration:\s*0\.01ms/, 'reduced-motion 未降为 0.01ms');
});

/* ── main.js 静态接线契约 ── */

/* 定位 `function NAME(...) { ... }`，按花括号配平取完整函数文本。
   与 tests/js/player-card-centering.test.js 同一套约定。 */
function extractFunction(source, name) {
  const mark = 'function ' + name;
  const start = source.indexOf(mark);
  if (start < 0) return null;
  let i = start + mark.length;
  let paren = 0; let inStr = null;
  for (; i < source.length; i++) {
    const ch = source[i];
    if (inStr) { if (ch === '\\') { i++; continue; } if (ch === inStr) inStr = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; continue; }
    if (ch === '(') paren++;
    else if (ch === ')') { paren--; if (paren === 0) { i++; break; } }
  }
  while (i < source.length && source[i] !== '{') i++;
  if (source[i] !== '{') return null;
  let depth = 0; inStr = null;
  for (; i < source.length; i++) {
    const ch = source[i];
    if (inStr) { if (ch === '\\') { i++; continue; } if (ch === inStr) inStr = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; continue; }
    if (ch === '{') depth++; else if (ch === '}') { depth--; if (depth === 0) break; }
  }
  return depth === 0 ? source.slice(start, i + 1) : null;
}

test('接线：playSong 在第一个 await 之前置位闸门，并在 finally 里结算', () => {
  const mainSrc = fs.readFileSync(path.join(ROOT, 'js', 'main.js'), 'utf8');

  /* playSong 在 js/main.js 里有两处出现：7860 的原始函数定义，和 13885 的
     `playSong = async function(...)` 包装。indexOf('function playSong') 只会命中前者
     —— 那正是 _origPlaySong 捕获并实际执行的函数，挂钩点必须在那里。 */
  assert.ok(mainSrc.includes('const _origPlaySong = playSong;'),
    'playSong 的包装约定已变：请确认挂钩仍在被 _origPlaySong 捕获的那个函数里');

  const body = extractFunction(mainSrc, 'playSong');
  assert.ok(body, '未找到 playSong 函数');
  assert.ok(body.includes('startTrackTransition'), '抽到的不是原始 playSong（缺少它的标志语句）');

  /* 实机发现：置位处的说明性注释里也含「await」字样（② 必须在任何 await 之前），
     裸 body.indexOf('await ') 会命中注释而不是语句。先剥掉块注释再比较。 */
  const code = body.replace(/\/\*[\s\S]*?\*\//g, '');
  const iArm = code.indexOf('notifyPlayRequest()');
  const iAwait = code.indexOf('await ');
  assert.ok(iArm >= 0, 'playSong 未置位闸门（缺 notifyPlayRequest()）');
  assert.ok(iAwait >= 0, 'playSong 里已无 await？结构变了，请更新本断言');
  assert.ok(iArm < iAwait, '置位必须在第一个 await 之前，否则换 src 引起的 pause 会被漏判');

  /* 置位必须晚于 guardSongSwitch 的提前 return（与 iArm 用同一份剥注释文本比较）。
     这条是 load-bearing 的：若置位早于它，被挡掉的重复点击会 arm 一个票据并在自己的
     finally 里把它结算掉，等于清掉在途请求的闸门 → 一次重复点击变成一次「先缩再涨」。 */
  const iGuard = code.indexOf('guardSongSwitch(song?.id)) return;');
  assert.ok(iGuard >= 0, '未找到 guardSongSwitch 的提前 return —— playSong 结构已变，请更新本断言');
  assert.ok(iGuard < iArm, '置位必须晚于 guardSongSwitch：否则被挡掉的重复点击会清掉在途请求的闸门');

  /* 结算必须在 finally 块内。只查「finally 存在」+「结算文本存在」是恒真的：
     把结算挪到 try 尾部再留一个空 finally {} 也能通过 —— 而那样「取地址失败」
     路径不会结算，闸门会挂 20s 不解除（违反需求 4）。 */
  assert.match(body, /finally\s*\{[\s\S]*notifyPlayRequestSettled\(/, '结算必须写在 finally 里（否则取地址失败后闸门常闭）');
});

test('接线：main.html 先加载 cover-scale.js，main.js 调用 init', () => {
  const html = fs.readFileSync(path.join(ROOT, 'main.html'), 'utf8');
  /* 实机发现：main.html 的 1059 行注释里也提到过 js/main.js，裸字符串 indexOf 会命中
     那条注释而误判加载顺序。改用 script 标签的 src 属性精确匹配。 */
  const iScale = html.indexOf('src="js/cover-scale.js');
  const iMain = html.indexOf('src="js/main.js"');
  assert.ok(iScale >= 0, 'main.html 未加载 js/cover-scale.js');
  assert.ok(iMain >= 0, 'main.html 未加载 js/main.js');
  assert.ok(iScale < iMain, 'cover-scale.js 必须先于 main.js 加载（defer 保序）');

  const mainSrc = fs.readFileSync(path.join(ROOT, 'js', 'main.js'), 'utf8');
  assert.ok(mainSrc.includes('HarmoniaCoverScale?.init('), 'main.js 未调用 HarmoniaCoverScale.init');
  /* 锚定 init 调用体内部：裸字符串 includes("document.querySelector('.album-cover')")
     是恒真的 —— main.js 别处（~9295 行）早就有同一字符串，把 init 里的 cover 交接
     整行删掉也照样通过。 */
  assert.match(mainSrc, /HarmoniaCoverScale\?\.init\(\{[\s\S]{0,200}?cover:\s*document\.querySelector\('\.album-cover'\)/,
    'main.js 未把封面元素交给状态机（init 调用体里缺少 cover 交接）');

  /* 反向守卫：不得改动 syncBodyPlayingClass 的接线（_perf-verify/mirror-parity.cjs 依赖其原文）。 */
  assert.ok(mainSrc.includes("audioPlayerB.addEventListener('play', syncBodyPlayingClass)"),
    'syncBodyPlayingClass 的接线被改动了，这会把两端差异从 1 处放大');
});

/* ── 设置开关静态契约 ── */

test('开关：main.html 有 coverScaleToggle 设置项，main.js 同步初始 checked 并接到 setEnabled', () => {
  const html = fs.readFileSync(path.join(ROOT, 'main.html'), 'utf8');
  assert.match(html, /id="coverScaleToggle"/, '设置面板缺少 coverScaleToggle');
  assert.match(html, /专辑图随播放状态缩放/, '设置项文案缺失');

  const mainSrc = fs.readFileSync(path.join(ROOT, 'js', 'main.js'), 'utf8');
  assert.ok(mainSrc.includes("document.getElementById('coverScaleToggle')"), 'main.js 未取到开关元素');
  /* 初始 checked 必须显式同步：本接线块自身不回填初始 checked
     （trackTransitionToggle 的回填在 loadVisualSettings() 里），新开关在这里显式回填，
     保证刷新后 UI 与存储值一致。 */
  assert.match(mainSrc, /coverScaleToggle\.checked\s*=\s*window\.HarmoniaCoverScale\.isEnabled\(\)/,
    '开关未同步初始 checked');
  assert.ok(mainSrc.includes('window.HarmoniaCoverScale.setEnabled('), '开关未接到 setEnabled');
});
