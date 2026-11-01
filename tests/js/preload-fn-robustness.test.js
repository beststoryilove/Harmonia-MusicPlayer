/* preloadNextSongForGapless 健壮性回归测试（在 vm 中真实执行 main.js 的该函数）。
 *
 * 为什么需要它：pure.js 的闸门单测只覆盖「判据」，覆盖不到 main.js 里
 * 「状态怎么落地」这段代码。真实踩过的一次事故：
 *   `_ctrl` 在 try 内用 const 声明，而 finally 里引用它 —— 一旦 try 开头就抛错，
 *   finally 第一条语句抛 ReferenceError，导致其后「清空在途标记」的语句永不执行，
 *   gaplessPreloadPendingSongId 被永久卡住，此后**所有歌的预加载全部停摆**。
 *   现象是「改完限流后连请求都不发了」，且没有显式报错，极难定位。
 *
 * 本测试把该函数抽出来在沙箱里跑真实分支，锁定：
 *   ① 闸门拦截时不抛错、不设在途标记
 *   ② 无论成功/失败/异常，在途标记都必须被清空（关键防卡死断言）
 *   ③ 失败时写入按歌隔离的退避
 *
 * 运行：cd Harmonia && npm run test:js
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const MAIN = path.join(__dirname, '..', '..', 'js', 'main.js');
const PURE = path.join(__dirname, '..', '..', 'js', 'lib', 'pure.js');
const src = fs.readFileSync(MAIN, 'utf8');
const pure = require(PURE);

/* 按「下一个顶层 function 声明」切段，避免签名默认值 `options = {}` 干扰花括号配对 */
function extractFnRegion(name) {
  const marks = ['function ' + name + '(', 'function ' + name + ' ('];
  let start = -1;
  for (const m of marks) {
    const idx = src.indexOf(m);
    if (idx >= 0 && (start < 0 || idx < start)) start = idx;
  }
  if (start < 0) throw new Error('未找到 function ' + name);
  const rest = src.slice(start + 10);
  const m = rest.match(/\n(?:async )?function [A-Za-z_$]/);
  return src.slice(start, m ? start + 10 + m.index : src.length);
}

const FN_SRC = extractFnRegion('preloadNextSongForGapless');
assert.ok(/decideGaplessPreload/.test(FN_SRC), 'main.js 的预加载函数必须接入闸门');

/* 构建沙箱：把模块级自由变量与依赖全部桩掉 */
function makeSandbox(opts) {
  const o = opts || {};
  const sandbox = {
    console: { log() {}, warn() {}, info() {}, error() {} },
    Date: Date,
    AbortController: AbortController,
    HarmoniaLib: {
      decideGaplessPreload: o.gate || pure.decideGaplessPreload,
      recordPreloadFailure: o.recordFailure || pure.recordPreloadFailure,
      recordPreloadSuccess: o.recordSuccess || pure.recordPreloadSuccess
    },
    GAPLESS_PRELOAD_MIN_INTERVAL_MS: 1500,
    isCrossfadeEnabled: () => o.crossfade !== false,
    isSmartTransitionEnabled: () => o.smart !== false,
    getAudioUrl: o.getAudioUrl || (async () => 'https://cdn/x.mp3'),
    stApplySourceMediaAttrs: () => {},
    stSetBLevel: () => {},
    setCachedSong: () => {},
    audioPlayerB: { src: '', load() {} },
    // 模块级状态
    gaplessPreloadAbort: o.abort === undefined ? null : o.abort,
    gaplessPreloadUrl: null,
    gaplessPreloadedSongId: null,
    gaplessPreloadPendingSongId: o.pending === undefined ? null : o.pending,
    gaplessPreloadFailSongId: null,
    gaplessPreloadFailCount: 0,
    gaplessPreloadFailUntil: 0,
    gaplessPreloadLastAttemptAt: 0,
    gaplessPreloadLastAttemptSongId: null
  };
  vm.createContext(sandbox);
  const fn = vm.runInContext('(' + FN_SRC.replace(/^function/, 'async function') + ')', sandbox);
  return { sandbox, fn };
}

const SONG = { id: 'S1', source: 'netease', name: 'n', pic_id: 'P1' };

/* ── 1. 闸门拦截 ─────────────────────────────────────────────────── */

test('闸门返回 skip 时不抛错、不设在途标记、不发起请求', async () => {
  let calls = 0;
  const { sandbox, fn } = makeSandbox({
    gate: () => ({ action: 'skip', reason: 'in-flight' }),
    getAudioUrl: async () => { calls++; return 'u'; }
  });
  await assert.doesNotReject(fn(SONG));
  assert.equal(calls, 0, 'skip 时不得发请求');
  assert.equal(sandbox.gaplessPreloadPendingSongId, null, 'skip 时不得设在途标记');
});

test('开关全关时直接返回（既不发请求也不设在途标记）', async () => {
  let calls = 0;
  const { sandbox, fn } = makeSandbox({
    crossfade: false, smart: false,
    getAudioUrl: async () => { calls++; return 'u'; }
  });
  await assert.doesNotReject(fn(SONG));
  assert.equal(calls, 0);
  assert.equal(sandbox.gaplessPreloadPendingSongId, null);
});

/* ── 2. 关键防卡死：任何异常路径都必须清在途标记 ─────────────────── */

test('回归：try 开头抛错（abort() 抛异常）时，在途标记仍必须被清空', async () => {
  const { sandbox, fn } = makeSandbox({
    abort: { abort() { throw new Error('abort boom'); } }
  });
  await assert.doesNotReject(fn(SONG), '预加载不得把异常抛给调用方（timeupdate 回调）');
  assert.equal(sandbox.gaplessPreloadPendingSongId, null,
    '在途标记必须被清空，否则后续所有歌的预加载永久停摆');
});

test('回归：getAudioUrl 同步抛错时，在途标记仍必须被清空', async () => {
  const { sandbox, fn } = makeSandbox({
    getAudioUrl: () => { throw new Error('sync boom'); }
  });
  await assert.doesNotReject(fn(SONG));
  assert.equal(sandbox.gaplessPreloadPendingSongId, null);
  assert.ok(sandbox.gaplessPreloadFailUntil > 0, '失败应写入退避截止');
});

test('回归：getAudioUrl 返回 rejected Promise 时，在途标记仍必须被清空', async () => {
  const { sandbox, fn } = makeSandbox({
    getAudioUrl: async () => { throw new Error('429 boom'); }
  });
  await assert.doesNotReject(fn(SONG));
  assert.equal(sandbox.gaplessPreloadPendingSongId, null);
  assert.equal(sandbox.gaplessPreloadFailSongId, 'S1');
  assert.equal(sandbox.gaplessPreloadFailCount, 1);
});

/* ── 3. 正常路径 ─────────────────────────────────────────────────── */

test('成功路径：清空在途标记并写入已预加载状态', async () => {
  const { sandbox, fn } = makeSandbox({ getAudioUrl: async () => 'https://cdn/ok.mp3' });
  await assert.doesNotReject(fn(SONG));
  assert.equal(sandbox.gaplessPreloadPendingSongId, null, '成功后在途标记必须清空');
  assert.equal(sandbox.gaplessPreloadedSongId, 'S1');
  assert.equal(sandbox.gaplessPreloadUrl, 'https://cdn/ok.mp3');
  assert.equal(sandbox.gaplessPreloadFailCount, 0);
});

/* ── 4. 连续调用：不得因残留状态卡死 ─────────────────────────────── */

test('连续 20 次调用（每次失败）后，在途标记不得残留', async () => {
  const { sandbox, fn } = makeSandbox({
    getAudioUrl: async () => { throw new Error('always fail'); }
  });
  for (let i = 0; i < 20; i++) {
    await assert.doesNotReject(fn(SONG));
    assert.equal(sandbox.gaplessPreloadPendingSongId, null, '第 ' + (i + 1) + ' 次后在途标记残留');
  }
});

test('前一首失败后换一首新歌，仍能发起请求（退避按歌隔离）', async () => {
  let calls = [];
  const { sandbox, fn } = makeSandbox({
    getAudioUrl: async (id) => { calls.push(id); throw new Error('fail'); }
  });
  await fn({ id: 'A', source: 'netease', name: 'a', pic_id: 'P' });
  assert.equal(sandbox.gaplessPreloadPendingSongId, null);
  // A 处于退避；换 B 应能发
  await fn({ id: 'B', source: 'netease', name: 'b', pic_id: 'P' });
  assert.equal(sandbox.gaplessPreloadPendingSongId, null);
  assert.deepEqual(calls, ['A', 'B'], '换歌后必须仍能发起请求，实际: ' + JSON.stringify(calls));
});
