/* 下一首预加载闸门（js/lib/pure.js 的四个纯函数）单元测试。
 *
 * 背景（docs/ 待补：速率限制分析）：
 *   `timeupdate` 约 4 次/秒触发预加载检查，而预加载要等 `await getAudioUrl()` 返回后
 *   才写「已预加载」状态 → 在途期间每次 tick 都会再发一个 `types=url` 请求；
 *   失败分支又立刻清空状态 → 上游 429 自我强化成 4 req/s 的风暴。
 *
 * 本组测试锁定闸门的四条规则：
 *   ① 在途去重（同一首不重复发；另一首在途时也不抢跑）
 *   ② 已完成去重
 *   ③ 失败指数退避（按歌曲隔离，30s 起、300s 封顶）
 *   ④ 最小尝试间隔（timeupdate 4Hz 不得放大成 4 req/s）
 *
 * 运行：cd Harmonia && npm run test:js
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const pure = require('../../js/lib/pure.js');
const {
  decideGaplessPreload,
  computePreloadBackoffMs,
  recordPreloadFailure,
  recordPreloadSuccess
} = pure;

/* ── 导出完整性：先给出可读的 RED 失败信息 ── */
test('pure.js 已导出预加载闸门四个函数', () => {
  for (const name of ['decideGaplessPreload', 'computePreloadBackoffMs', 'recordPreloadFailure', 'recordPreloadSuccess']) {
    assert.equal(typeof pure[name], 'function', 'pure.js 缺少导出: ' + name);
  }
});

/* ══════════════════════════════════════════════════════════════════════
   decideGaplessPreload：唯一的「现在该不该发 URL 请求」判据
   ══════════════════════════════════════════════════════════════════════ */

const BASE = {
  songId: 'S1',
  pendingSongId: null,   // 正在飞的歌（in-flight）
  preloadedSongId: null, // 已完整预加载的歌
  preloadedUrl: null,    // 已完整预加载的 URL
  failSongId: null,      // 上次失败的歌
  failCount: 0,          // 该歌连续失败次数
  failUntil: 0,          // 该歌冷却截止时间戳
  lastAttemptAt: 0,      // 任意歌的上次尝试时间戳
  now: 100000,
  minIntervalMs: 1500
};

const decide = (over) => decideGaplessPreload(Object.assign({}, BASE, over));

test('decideGaplessPreload: 全新状态 → 允许发起', () => {
  assert.equal(decide({}).action, 'start');
});

test('decideGaplessPreload: 同一首在途 → skip/in-flight（不重复发 URL 请求）', () => {
  const r = decide({ pendingSongId: 'S1' });
  assert.equal(r.action, 'skip');
  assert.equal(r.reason, 'in-flight');
});

test('decideGaplessPreload: 另一首在途 → skip/busy（不抢跑）', () => {
  const r = decide({ pendingSongId: 'S2' });
  assert.equal(r.action, 'skip');
  assert.equal(r.reason, 'busy');
});

test('decideGaplessPreload: 已预加载同一首且有 URL → skip/already-preloaded', () => {
  const r = decide({ preloadedSongId: 'S1', preloadedUrl: 'https://cdn/a.mp3' });
  assert.equal(r.action, 'skip');
  assert.equal(r.reason, 'already-preloaded');
});

test('decideGaplessPreload: 预加载 ID 在但 URL 为空 → 仍允许重试（缓存被清后不得永久卡死）', () => {
  assert.equal(decide({ preloadedSongId: 'S1', preloadedUrl: null }).action, 'start');
});

test('decideGaplessPreload: 该歌处于失败冷却期 → skip/backoff', () => {
  const r = decide({ failSongId: 'S1', failCount: 1, failUntil: 100500, now: 100000 });
  assert.equal(r.action, 'skip');
  assert.equal(r.reason, 'backoff');
});

test('decideGaplessPreload: 冷却期已过 → 允许重试', () => {
  assert.equal(decide({ failSongId: 'S1', failCount: 1, failUntil: 99000, now: 100000 }).action, 'start');
});

test('decideGaplessPreload: 冷却按歌曲隔离——别的歌失败不影响本歌', () => {
  assert.equal(decide({ failSongId: 'S9', failCount: 3, failUntil: 999999, now: 100000 }).action, 'start');
});

test('decideGaplessPreload: 距上次尝试不足最小间隔 → skip/throttle', () => {
  const r = decide({ lastAttemptSongId: 'S1', lastAttemptAt: 99900, now: 100000, minIntervalMs: 1500 });
  assert.equal(r.action, 'skip');
  assert.equal(r.reason, 'throttle');
});

test('decideGaplessPreload: 距上次尝试已超最小间隔 → 允许', () => {
  assert.equal(decide({ lastAttemptSongId: 'S1', lastAttemptAt: 98500, now: 100000, minIntervalMs: 1500 }).action, 'start');
});

test('decideGaplessPreload: 节流按歌隔离——刚尝试过别的歌，本歌仍应立即允许', () => {
  // 回归：早期用全局 lastAttemptAt，导致「前一首刚尝试过 → 换下一首也被挡」，
  // 用户切歌时会看到「切了歌却不请求」。
  const r = decide({ lastAttemptSongId: 'S0', lastAttemptAt: 99999, now: 100000, minIntervalMs: 1500 });
  assert.equal(r.action, 'start', '换歌不得被上一首的节流挡住');
});

test('decideGaplessPreload: 未记录 lastAttemptSongId 时不节流（兼容旧状态）', () => {
  assert.equal(decide({ lastAttemptAt: 99999, now: 100000, minIntervalMs: 1500 }).action, 'start');
});

test('decideGaplessPreload: 在途优先级高于 throttle（在途时不得因间隔而"重发"）', () => {
  const r = decide({ pendingSongId: 'S1', lastAttemptAt: 99999, now: 100000 });
  assert.equal(r.action, 'skip');
  assert.equal(r.reason, 'in-flight');
});

test('decideGaplessPreload: 缺少 songId → skip/no-song（fail-closed，绝不发空请求）', () => {
  assert.equal(decide({ songId: '' }).reason, 'no-song');
  assert.equal(decide({ songId: null }).reason, 'no-song');
});

test('decideGaplessPreload: 非法输入不抛错，且收敛为 skip（fail-closed）', () => {
  for (const bad of [null, undefined, {}, { songId: 'S1', now: NaN }]) {
    let r;
    assert.doesNotThrow(() => { r = decideGaplessPreload(bad); }, 'input=' + JSON.stringify(bad));
    assert.equal(r.action, 'skip', 'input=' + JSON.stringify(bad));
  }
});

/* ══════════════════════════════════════════════════════════════════════
   computePreloadBackoffMs：指数退避
   ══════════════════════════════════════════════════════════════════════ */

const OPTS = { baseMs: 30000, maxMs: 300000 };

test('computePreloadBackoffMs: 首次失败 → base', () => {
  assert.equal(computePreloadBackoffMs(1, OPTS), 30000);
});

test('computePreloadBackoffMs: 连续失败指数增长', () => {
  assert.equal(computePreloadBackoffMs(2, OPTS), 60000);
  assert.equal(computePreloadBackoffMs(3, OPTS), 120000);
  assert.equal(computePreloadBackoffMs(4, OPTS), 240000);
});

test('computePreloadBackoffMs: 封顶 maxMs', () => {
  assert.equal(computePreloadBackoffMs(5, OPTS), 300000);
  assert.equal(computePreloadBackoffMs(99, OPTS), 300000);
});

test('computePreloadBackoffMs: 非法 count 收敛为 base（不产生 0/NaN/Infinity）', () => {
  for (const c of [0, -1, NaN, undefined, null, 'x', Infinity]) {
    const v = computePreloadBackoffMs(c, OPTS);
    assert.equal(v, 30000, 'count=' + String(c));
  }
});

test('computePreloadBackoffMs: 省略 opts 使用默认值', () => {
  assert.equal(computePreloadBackoffMs(1), 30000);
  assert.equal(computePreloadBackoffMs(99), 300000);
});

test('computePreloadBackoffMs: 自定义 base/max 生效且恒为有限正数', () => {
  for (const n of [1, 2, 3, 4, 5, 10]) {
    const v = computePreloadBackoffMs(n, { baseMs: 1000, maxMs: 5000 });
    assert.ok(Number.isFinite(v) && v > 0 && v <= 5000, 'n=' + n + ' v=' + v);
  }
  assert.equal(computePreloadBackoffMs(1, { baseMs: 1000, maxMs: 5000 }), 1000);
  assert.equal(computePreloadBackoffMs(9, { baseMs: 1000, maxMs: 5000 }), 5000);
});

/* ══════════════════════════════════════════════════════════════════════
   recordPreloadFailure / recordPreloadSuccess：失败状态机
   ══════════════════════════════════════════════════════════════════════ */

const EMPTY = { failSongId: null, failCount: 0, failUntil: 0 };

test('recordPreloadFailure: 首次失败 → 记歌曲 + count=1 + until=now+base', () => {
  const s = recordPreloadFailure(EMPTY, 'S1', 100000);
  assert.equal(s.failSongId, 'S1');
  assert.equal(s.failCount, 1);
  assert.equal(s.failUntil, 130000);
});

test('recordPreloadFailure: 同一首再次失败 → count 累加、退避翻倍', () => {
  let s = recordPreloadFailure(EMPTY, 'S1', 100000);
  s = recordPreloadFailure(s, 'S1', 140000);
  assert.equal(s.failSongId, 'S1');
  assert.equal(s.failCount, 2);
  assert.equal(s.failUntil, 140000 + 60000);
});

test('recordPreloadFailure: 换一首失败 → 计数重置为 1', () => {
  let s = recordPreloadFailure(EMPTY, 'S1', 100000);
  s = recordPreloadFailure(s, 'S2', 200000);
  assert.equal(s.failSongId, 'S2');
  assert.equal(s.failCount, 1);
  assert.equal(s.failUntil, 230000);
});

test('recordPreloadFailure: 上一状态为 null/非法 → 视作全新失败', () => {
  for (const prev of [null, undefined, {}, { failCount: NaN }]) {
    const s = recordPreloadFailure(prev, 'S1', 100000);
    assert.equal(s.failCount, 1, 'prev=' + JSON.stringify(prev));
    assert.equal(s.failUntil, 130000);
  }
});

test('recordPreloadFailure: 非法 now 不产生 NaN 时间戳', () => {
  const s = recordPreloadFailure(EMPTY, 'S1', NaN);
  assert.ok(Number.isFinite(s.failUntil), 'failUntil 必须有限');
  assert.equal(s.failUntil, 30000);
});

test('recordPreloadSuccess: 清空失败状态', () => {
  const s = recordPreloadSuccess();
  assert.equal(s.failSongId, null);
  assert.equal(s.failCount, 0);
  assert.equal(s.failUntil, 0);
});

/* ══════════════════════════════════════════════════════════════════════
   端到端语义：模拟 timeupdate 4Hz 打 30 次，失败后不得刷出 30 个请求
   ══════════════════════════════════════════════════════════════════════ */

test('回归：失败后 30 次 4Hz tick 最多只发 1 次请求（原实现会发 30 次）', () => {
  let state = {
    pendingSongId: null,
    preloadedSongId: null,
    preloadedUrl: null,
    failSongId: null,
    failCount: 0,
    failUntil: 0,
    lastAttemptAt: 0
  };
  let requests = 0;
  const start = 100000;
  for (let tick = 0; tick < 30; tick++) {
    const now = start + tick * 250; // timeupdate ≈ 4Hz
    const d = decideGaplessPreload(Object.assign({ songId: 'S1', now, minIntervalMs: 1500 }, state));
    if (d.action !== 'start') continue;
    requests++;
    state.lastAttemptAt = now;
    state.pendingSongId = 'S1';
    // 模拟请求失败结算
    state.pendingSongId = null;
    const f = recordPreloadFailure(state, 'S1', now);
    state.failSongId = f.failSongId;
    state.failCount = f.failCount;
    state.failUntil = f.failUntil;
  }
  assert.equal(requests, 1, '30 次 tick 只允许 1 次真实请求，实际 ' + requests);
});

test('回归：请求成功结算后 30 次 tick 不再重发', () => {
  let state = {
    pendingSongId: null,
    preloadedSongId: null,
    preloadedUrl: null,
    failSongId: null,
    failCount: 0,
    failUntil: 0,
    lastAttemptAt: 0
  };
  let requests = 0;
  const start = 100000;
  for (let tick = 0; tick < 30; tick++) {
    const now = start + tick * 250;
    const d = decideGaplessPreload(Object.assign({ songId: 'S1', now, minIntervalMs: 1500 }, state));
    if (d.action !== 'start') continue;
    requests++;
    state.lastAttemptAt = now;
    // 模拟请求成功结算
    state.preloadedSongId = 'S1';
    state.preloadedUrl = 'https://cdn/a.mp3';
  }
  assert.equal(requests, 1, '成功后不得重发，实际 ' + requests);
});
