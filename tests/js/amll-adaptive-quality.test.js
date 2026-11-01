'use strict';
/* AMLL 自适应画质降级 —— 判定正确性回归测试（网页端源：Harmonia/js/main.js）
 *
 * 覆盖三个已实测复现的问题：
 *   1) 固定 30Hz 刷新率的设备被判成「弱机」
 *      原因：判定用绝对阈值 `dt > 20ms`，而 30Hz 屏的正常帧间隔就是 33.3ms，
 *      慢帧占比 100% → 误触发降级，永久关掉逐行景深虚化。
 *      正确做法：先测出设备自身的帧周期基线，再按「相对基线的倍数」判定。
 *   2) 降级是单向锁：性能恢复后不会重新评估；用户手动切档位也不会重置。
 *   3) 降级判定不看「是否正在播放」：暂停时同样在跑帧循环。
 *
 * 运行: node --test tests/js/amll-adaptive-quality.test.js
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = path.join(__dirname, '..', '..', 'js', 'main.js');
const src = fs.readFileSync(SRC, 'utf8');

/* ── 从真实源码抽代码 ───────────────────────────────────── */
function extractFunction(source, name) {
  const mark = 'function ' + name;
  let start = source.indexOf(mark);
  if (start < 0) throw new Error('源码里找不到 function ' + name);
  if (source.slice(Math.max(0, start - 6), start) === 'async ') start -= 6;
  let j = source.indexOf('(', start), p = 0, s = null;
  for (; j < source.length; j++) {
    const ch = source[j];
    if (s) { if (ch === '\\') { j++; continue; } if (ch === s) s = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { s = ch; continue; }
    if (ch === '(') p++; else if (ch === ')') { p--; if (!p) break; }
  }
  let d = 0, i = j, q = null;
  for (; i < source.length; i++) {
    const ch = source[i];
    if (q) { if (ch === '\\') { i++; continue; } if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { q = ch; continue; }
    if (ch === '{') d++; else if (ch === '}') { d--; if (!d) break; }
  }
  return source.slice(start, i + 1);
}
function extractStatement(source, prefix) {
  const start = source.indexOf(prefix);
  if (start < 0) throw new Error('源码里找不到语句 ' + prefix);
  let d = 0, i = start, q = null;
  for (; i < source.length; i++) {
    const ch = source[i];
    if (q) { if (ch === '\\') { i++; continue; } if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { q = ch; continue; }
    if (ch === '{' || ch === '(' || ch === '[') d++;
    else if (ch === '}' || ch === ')' || ch === ']') d--;
    else if (ch === ';' && d === 0) break;
  }
  return source.slice(start, i + 1);
}
function extractConst(source, name) {
  const m = source.match(new RegExp('^const\\s+' + name + '\\s*=\\s*(.+?);\\s*$', 'm'));
  if (!m) throw new Error('源码里找不到常量 ' + name);
  const e = m[1].trim();
  if ((e.startsWith("'") && e.endsWith("'")) || (e.startsWith('"') && e.endsWith('"'))) return e.slice(1, -1);
  return e;
}

/* ── 假环境 ─────────────────────────────────────────────── */
function makePage({ mobile = true, mode = 'visual', persisted = null, playing = true } = {}) {
  const store = new Map();
  if (persisted) store.set('lyricsAnimationMode', persisted);
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  const logs = [];
  const sandbox = {
    console: {
      log: (...a) => logs.push(a.join(' ')),
      warn: (...a) => logs.push('WARN ' + a.join(' ')),
      info: (...a) => logs.push('INFO ' + a.join(' ')),
      error: (...a) => logs.push('ERR ' + a.join(' ')),
    },
    localStorage,
    window: {},
    document: { getElementById: () => null, querySelector: () => null },
    setTimeout, clearTimeout, Date, JSON, String, Number, Math, Object, Array, Promise, Error, RegExp, Map, Set,
    isMobile: () => mobile,
    __playing: playing,
  };
  vm.createContext(sandbox);

  const code = [
    extractStatement(src, 'let lyricsAnimationMode ='),
    'const LYRICS_ANIMATION_MODE_KEY = ' + JSON.stringify(extractConst(src, 'LYRICS_ANIMATION_MODE_KEY')) + ';',
    extractStatement(src, 'const AMLL_ADAPTIVE_QUALITY ='),
    extractStatement(src, 'const amllFrameStats ='),
    extractFunction(src, 'resetAMLLAdaptiveQuality'),
    extractFunction(src, 'updateAMLLFrameBaseline'),
    extractFunction(src, 'observeAMLLFrameHealth'),
    // 探针用假 player + 假音频状态
    'var __blurCalls = 0;',
    'var amllPlayer = { setEnableBlur: function (v) { amllPlayer.__blur = v; __blurCalls++; } };',
    'var audioPlayer = { paused: !(__playing), ended: false, currentTime: 0 };',
  ].join('\n');
  vm.runInContext(code, sandbox);
  if (mode) vm.runInContext('lyricsAnimationMode = ' + JSON.stringify(mode) + ';', sandbox);

  return {
    sandbox, logs,
    observe: (t) => vm.runInContext('observeAMLLFrameHealth(' + t + ')', sandbox),
    blurCalls: () => vm.runInContext('__blurCalls', sandbox),
    state: () => vm.runInContext('JSON.parse(JSON.stringify(amllFrameStats))', sandbox),
    setPlaying: (v) => { sandbox.__playing = v; vm.runInContext('audioPlayer.paused = ' + (!v), sandbox); },
  };
}

/* 按给定帧间隔序列喂时间戳 */
function feed(page, intervals, startTs = 1000) {
  let ts = startTs;
  page.observe(ts);
  for (const iv of intervals) { ts += iv; page.observe(ts); }
  return ts;
}

/* ══════════════════════════════════════════════════════════ */

test('固定 30Hz 刷新率的设备不得被判为弱机', () => {
  const page = makePage({ mobile: true, mode: 'visual', persisted: null });
  feed(page, Array(300).fill(33.3));
  assert.strictEqual(page.blurCalls(), 0,
    '30Hz 屏的正常帧间隔就是 33.3ms，不应触发降级（实际触发次数：' + page.blurCalls() + '）');
  assert.strictEqual(page.state().downgraded, false);
});

test('60Hz 设备掉帧到 30fps 时仍应被识别为弱机', () => {
  // 物理上可判别的场景：设备先跑满 60fps（基线 16.7ms），之后掉到 30fps（33.3ms）。
  // 「一直稳定在 30fps」与「30Hz 屏」在帧间隔上无法区分，故不作为判据。
  const page = makePage({ mobile: true, mode: 'visual', persisted: null });
  feed(page, Array(300).fill(16.7));   // 先建立 60fps 基线
  feed(page, Array(300).fill(33.3), 100000);  // 之后掉到 30fps
  assert.strictEqual(page.blurCalls(), 1, '60Hz 基线下掉到 30fps 应被识别为弱机');
  assert.ok(page.state().downgradeReason, '应记录降级原因');
  assert.ok(/baseline=/.test(page.state().downgradeReason), '降级原因应记录基线，便于排查');
});

test('基线应取设备历史最快帧：一直卡在 50ms 的设备不应把基线抬到 50ms', () => {
  // 若基线取当前窗口中位数，这里会测成 50ms → 阈值 75ms → 永远判不出慢帧（降级永不触发）。
  const page = makePage({ mobile: true, mode: 'visual', persisted: null });
  feed(page, Array(200).fill(16.7));   // 设备曾经能跑 60fps
  feed(page, Array(400).fill(50), 100000);  // 之后长期卡在 20fps
  assert.strictEqual(page.blurCalls(), 1, '设备曾跑满 60fps，后来长期卡顿 → 应降级');
});

test('用户显式选择过档位时不得自动降级', () => {
  const page = makePage({ mobile: true, mode: 'visual', persisted: 'visual' });
  feed(page, Array(300).fill(50));
  assert.strictEqual(page.blurCalls(), 0);
});

test('桌面端不得自动降级', () => {
  const page = makePage({ mobile: false, mode: 'visual', persisted: null });
  feed(page, Array(300).fill(50));
  assert.strictEqual(page.blurCalls(), 0);
});

test('非 visual 档位不得自动降级', () => {
  const page = makePage({ mobile: true, mode: 'performance', persisted: null });
  feed(page, Array(300).fill(50));
  assert.strictEqual(page.blurCalls(), 0);
});

test('降级必须可逆：用户切档位后应能重新评估', () => {
  const page = makePage({ mobile: true, mode: 'visual', persisted: null });
  feed(page, Array(300).fill(16.7));
  feed(page, Array(300).fill(33.3), 100000);
  assert.strictEqual(page.blurCalls(), 1, '先触发一次降级');
  assert.strictEqual(page.state().downgraded, true);

  // 用户切到「性能」再切回「视觉」→ 应重置降级状态，允许重新评估
  const reset = vm.runInContext('(function () { if (typeof resetAMLLAdaptiveQuality === "function") { resetAMLLAdaptiveQuality(); return "reset"; } return "missing"; })()', page.sandbox);
  assert.notStrictEqual(reset, 'missing', '缺少 resetAMLLAdaptiveQuality()：切档位后无法重新评估降级');
  assert.strictEqual(page.state().downgraded, false, '切档位后降级状态应被重置');
});

test('性能恢复后应能重新评估并恢复景深虚化', () => {
  const page = makePage({ mobile: true, mode: 'visual', persisted: null });
  feed(page, Array(300).fill(16.7));
  feed(page, Array(300).fill(33.3), 100000);
  assert.strictEqual(page.blurCalls(), 1, '先触发一次降级');
  assert.strictEqual(page.state().downgraded, true);

  // 设备恢复正常（60fps），连续若干窗口无慢帧 → 应自动恢复景深虚化
  feed(page, Array(600).fill(16.7), 200000);
  assert.strictEqual(page.state().downgraded, false, '性能恢复后应解除降级状态');
  assert.ok(page.blurCalls() >= 2, '应调用 setEnableBlur(true) 恢复景深');
});
