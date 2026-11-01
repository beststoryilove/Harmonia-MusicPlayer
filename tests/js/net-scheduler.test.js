/* 统一请求调度器（js/lib/net-scheduler.js）单元测试。
 *
 * 背景（限流治理 B 阶段）：
 *   项目里出网路径有 ~15 个外域、单次点播可同时打出「URL + 封面 + 歌词 + 6 路搜索」，
 *   上游（music-api.gdstudio.xyz 等）会返回 429。调度器在 `wrappedFetch` 单一收口点
 *   提供：按 host 并发上限、按 host 最小间隔、GET 在途去重、429/503 冷却（读 Retry-After）、
 *   优先级、AbortSignal 透传、可观测统计。
 *
 * 本测试全部使用**注入的假时钟与假 fetch**，因此是确定性的、不依赖真实网络与真实时间。
 *
 * 运行：cd Harmonia && npm run test:js
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createScheduler } = require('../../js/lib/net-scheduler.js');

/* ── 测试脚手架：假时钟 + 假 fetch ─────────────────────────────────── */

function makeClock(start) {
  let t = start === undefined ? 1000000 : start;
  const timers = [];
  return {
    now: () => t,
    advance: (ms) => { t += ms; },
    // 调度器只要求「延迟后回调」，测试里用 advance 驱动
    setTimeout: (fn, ms) => { const id = { fn, at: t + ms, cancelled: false }; timers.push(id); return id; },
    clearTimeout: (id) => { if (id) id.cancelled = true; },
    runDue: () => {
      let ran = 0;
      for (const id of timers) {
        if (id.cancelled || id.at > t) continue;
        id.cancelled = true;
        id.fn();
        ran++;
      }
      return ran;
    },
    pending: () => timers.filter((x) => !x.cancelled && x.at > t).length
  };
}

/* 假 fetch：按 URL 记录调用，返回可控的 resolve 句柄，便于断言"在飞数量" */
function makeFetch(clock) {
  const calls = [];
  const fetchFn = (url, init) => {
    const rec = { url, init, startedAt: clock.now(), settled: false };
    calls.push(rec);
    let resolve, reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    rec.resolve = (body) => {
      rec.settled = true;
      resolve({ ok: true, status: 200, url: String(url), text: async () => JSON.stringify(body || {}), json: async () => (body || {}) });
    };
    rec.resolveStatus = (status, headers) => {
      rec.settled = true;
      resolve({
        ok: status >= 200 && status < 300,
        status,
        headers: { get: (k) => (headers || {})[String(k).toLowerCase()] || null },
        url: String(url),
        text: async () => '', json: async () => ({})
      });
    };
    // 直接以自定义 Response 形状结算（用于验证 body 一次性 / clone 语义）
    rec.resolveRaw = (response) => { rec.settled = true; resolve(response); };
    rec.reject = (err) => { rec.settled = true; reject(err || new Error('network fail')); };
    // AbortSignal 透传断言用
    rec.signal = init && init.signal;
    if (rec.signal) {
      if (rec.signal.aborted) { rec.settled = true; reject(Object.assign(new Error('aborted'), { name: 'AbortError' })); }
      else rec.signal.addEventListener('abort', () => {
        if (rec.settled) return;
        rec.settled = true;
        reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
      }, { once: true });
    }
    return promise;
  };
  return { fetchFn, calls };
}

const flush = () => new Promise((r) => setImmediate(r));

function setup(over) {
  const clock = makeClock();
  const { fetchFn, calls } = makeFetch(clock);
  const scheduler = createScheduler(Object.assign({
    fetch: fetchFn,
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    hosts: {
      // 限速专用 host：minIntervalMs 非 0，用于验证「间隔」维度
      'api.example.com': { maxConcurrent: 2, minIntervalMs: 300 },
      // 并发专用 host：minIntervalMs=0，避免间隔掩盖并发行为（两个维度必须分开验证）
      'fast.example.com': { maxConcurrent: 2, minIntervalMs: 0 },
      'other.example.com': { maxConcurrent: 1, minIntervalMs: 0 }
    },
    globalMaxConcurrent: 4,
    defaultHost: { maxConcurrent: 2, minIntervalMs: 0 }
  }, over || {}));
  return { clock, calls, scheduler };
}

/* ══════════════════════════════════════════════════════════════════════
   0a. 私有字段剥离（真实事故回归）
   ══════════════════════════════════════════════════════════════════════
   事故：调度器曾用 `init.priority`（0/1/2）表达优先级，但 `priority` 是**标准化的
   RequestInit 字段**（枚举 'high'|'low'|'auto'）。Chrome 在**发出任何网络请求
   之前**就抛 TypeError，导致全部请求静默发不出去、F12 网络面板一片空白，
   而 wrappedFetch 把该 TypeError 归类为「网络失败」，真实原因被完全掩盖。

   为什么原有测试测不出：所有测试都用自定义 JS 桩替换 fetch，而 JS 桩不校验枚举。
   下面用**会校验枚举的严格桩**（模拟真实浏览器）锁死这个问题。 */

function strictBrowserFetch(calls) {
  return (url, init) => {
    calls.push({ url, init });
    if (init && init.priority !== undefined) {
      const v = init.priority;
      if (v !== 'high' && v !== 'low' && v !== 'auto') {
        return Promise.reject(new TypeError(
          "Failed to execute 'fetch' on 'Window': Failed to read the 'priority' property from " +
          "'RequestInit': The provided value '" + v + "' is not a valid enum value of type FetchPriority."
        ));
      }
    }
    return Promise.resolve({ ok: true, status: 200, url, headers: { get: () => null } });
  };
}

test('回归：底层 fetch 的 init 不得含 priority（标准化枚举字段会令请求静默失败）', async () => {
  const calls = [];
  const sched = createScheduler({
    fetch: strictBrowserFetch(calls),
    hosts: { 'fast.example.com': { maxConcurrent: 2, minIntervalMs: 0 } },
    defaultHost: { maxConcurrent: 2, minIntervalMs: 0 }
  });
  const res = await sched.fetch('https://fast.example.com/a', { _priority: 0 });
  assert.equal(res.status, 200, '请求必须成功（priority 泄漏会被枚举校验拒绝）');
  assert.equal(calls[0].init.priority, undefined,
    'init 绝不能含 priority —— 这是「F12 里看不到任何请求」的根因');
  assert.equal(calls[0].init._priority, undefined, '_priority 是调度器私有字段，也必须剥离');
});

test('回归：调用方误传 priority 时，调度器也必须剥离而不下发', async () => {
  const calls = [];
  const sched = createScheduler({
    fetch: strictBrowserFetch(calls),
    hosts: { 'fast.example.com': { maxConcurrent: 2, minIntervalMs: 0 } },
    defaultHost: { maxConcurrent: 2, minIntervalMs: 0 }
  });
  const res = await sched.fetch('https://fast.example.com/b', { priority: 1 });
  assert.equal(res.status, 200, '调度器必须剥离 priority，不能让枚举校验拒绝请求');
  assert.equal(calls[0].init.priority, undefined);
});

test('回归：剥离私有字段时保留其余 init（method/headers/signal/cache）', async () => {
  const calls = [];
  const sched = createScheduler({
    fetch: strictBrowserFetch(calls),
    hosts: { 'fast.example.com': { maxConcurrent: 2, minIntervalMs: 0 } },
    defaultHost: { maxConcurrent: 2, minIntervalMs: 0 }
  });
  const ac = new AbortController();
  await sched.fetch('https://fast.example.com/c', {
    method: 'POST',
    headers: { 'X-Test': '1' },
    signal: ac.signal,
    cache: 'no-store',
    _priority: 2
  });
  const got = calls[0].init;
  assert.equal(got.method, 'POST');
  assert.deepEqual(got.headers, { 'X-Test': '1' });
  assert.equal(got.signal, ac.signal);
  assert.equal(got.cache, 'no-store');
  assert.equal(got._priority, undefined);
  assert.equal(got.priority, undefined);
});

test('回归：无私有字段时原样传递（不下发副本）', async () => {
  const calls = [];
  const sched = createScheduler({
    fetch: strictBrowserFetch(calls),
    hosts: { 'fast.example.com': { maxConcurrent: 2, minIntervalMs: 0 } },
    defaultHost: { maxConcurrent: 2, minIntervalMs: 0 }
  });
  const init = { method: 'GET' };
  await sched.fetch('https://fast.example.com/d', init);
  assert.equal(calls[0].init, init, '无私有字段时应原样传递');
});

test('回归：剥离后 _priority 仍决定出队顺序（功能未被削弱）', async () => {
  const calls = [];
  const blockers = [];
  const sched = createScheduler({
    fetch: (url, init) => {
      calls.push({ url, init });
      // 第一个请求挂住不结算，用于占满全局额度
      if (url.endsWith('/block')) return new Promise((res) => blockers.push(res));
      return Promise.resolve({ ok: true, status: 200, url, headers: { get: () => null } });
    },
    globalMaxConcurrent: 1,
    hosts: { 'fast.example.com': { maxConcurrent: 1, minIntervalMs: 0 } },
    defaultHost: { maxConcurrent: 1, minIntervalMs: 0 }
  });
  const pBlock = sched.fetch('https://fast.example.com/block', { _priority: 0 });
  await flush();
  assert.equal(calls.length, 1);
  const pLow = sched.fetch('https://fast.example.com/low', { _priority: 2 });
  const pHigh = sched.fetch('https://fast.example.com/high', { _priority: 0 });
  await flush();
  assert.equal(calls.length, 1, '额度满时后续请求必须排队');
  blockers[0]({ ok: true, status: 200, url: 'block', headers: { get: () => null } });
  await flush();
  assert.ok(String(calls[1].url).includes('/high'), '高优先级应先出队，实际: ' + calls[1].url);
  await Promise.all([pBlock, pLow, pHigh]);
});

/* ══════════════════════════════════════════════════════════════════════
   0. 导出与基础契约
   ══════════════════════════════════════════════════════════════════════ */

test('导出 createScheduler 且返回完整 API', () => {
  assert.equal(typeof createScheduler, 'function');
  const { scheduler } = setup();
  for (const k of ['fetch', 'stats', 'reset', 'setHostPolicy']) {
    assert.equal(typeof scheduler[k], 'function', '缺少 API: ' + k);
  }
});

test('非 GET 请求也能通过调度器（走 fetch 并返回响应）', async () => {
  const { scheduler, calls } = setup();
  const p = scheduler.fetch('https://api.example.com/x', { method: 'POST' });
  await flush();
  assert.equal(calls.length, 1);
  calls[0].resolve({ ok: true });
  const res = await p;
  assert.equal(res.status, 200);
});

/* ══════════════════════════════════════════════════════════════════════
   1. 按 host 并发上限
   ══════════════════════════════════════════════════════════════════════ */

test('按 host 并发上限：同 host 第 3 个请求排队，不立即发出', async () => {
  const { scheduler, calls } = setup();
  const ps = [1, 2, 3].map((i) => scheduler.fetch('https://fast.example.com/song/' + i));
  await flush();
  assert.equal(calls.length, 2, 'maxConcurrent=2，第 3 个必须排队');
  calls[0].resolve({});
  await flush();
  assert.equal(calls.length, 3, '第一个结算后第 3 个才放行');
  calls[1].resolve({}); calls[2].resolve({});
  await Promise.all(ps);
});

test('按 host 并发上限：不同 host 互不阻塞（并行额度独立）', async () => {
  const { scheduler, calls } = setup();
  scheduler.fetch('https://fast.example.com/a');
  scheduler.fetch('https://fast.example.com/b');
  scheduler.fetch('https://other.example.com/c');
  await flush();
  assert.equal(calls.length, 3, '两个 host 的额度应独立计算');
});

test('全局并发上限：跨 host 总数超限时排队', async () => {
  const { scheduler, calls } = setup({ globalMaxConcurrent: 2 });
  scheduler.fetch('https://fast.example.com/a');
  scheduler.fetch('https://other.example.com/b');
  scheduler.fetch('https://fast.example.com/c');
  await flush();
  assert.equal(calls.length, 2, 'globalMaxConcurrent=2');
});

test('未知 host 使用 defaultHost 策略', async () => {
  const { scheduler, calls } = setup();
  const ps = [1, 2, 3].map((i) => scheduler.fetch('https://unknown.example.org/' + i));
  await flush();
  assert.equal(calls.length, 2, 'defaultHost.maxConcurrent=2');
  calls[0].resolve({}); calls[1].resolve({});
  await flush();
  calls[2] && calls[2].resolve({});
  await Promise.all(ps);
});

/* ══════════════════════════════════════════════════════════════════════
   2. 按 host 最小间隔
   ══════════════════════════════════════════════════════════════════════ */

test('最小间隔：并发额度空闲时，第 2 个请求仍要等满 minIntervalMs', async () => {
  const { scheduler, calls, clock } = setup();
  scheduler.fetch('https://api.example.com/a');
  await flush();
  assert.equal(calls.length, 1);
  calls[0].resolve({});
  await flush();
  // 额度已释放，但间隔未满 300ms → 第二个仍不得发出
  scheduler.fetch('https://api.example.com/b');
  await flush();
  assert.equal(calls.length, 1, 'minIntervalMs=300 内不得发第二个');
  clock.advance(300);
  clock.runDue();
  await flush();
  assert.equal(calls.length, 2);
  calls[1].resolve({});
});

test('最小间隔：不同 host 的间隔独立计算', async () => {
  const { scheduler, calls, clock } = setup();
  scheduler.fetch('https://api.example.com/a');
  await flush();
  calls[0].resolve({});
  await flush();
  scheduler.fetch('https://other.example.com/b'); // minIntervalMs=0
  await flush();
  assert.equal(calls.length, 2, 'other host 不受 api host 的间隔约束');
  calls[1].resolve({});
  void clock;
});

/* ══════════════════════════════════════════════════════════════════════
   3. GET 在途去重（限流场景的关键：并发相同 URL 只打一次上游）
   ══════════════════════════════════════════════════════════════════════ */

test('GET 在途去重：同一 URL 并发 3 次 → 上游只收到 1 次', async () => {
  const { scheduler, calls } = setup();
  const url = 'https://api.example.com/api.php?types=url&id=123&br=320';
  const ps = [scheduler.fetch(url), scheduler.fetch(url), scheduler.fetch(url)];
  await flush();
  assert.equal(calls.length, 1, '在途去重失败：上游收到 ' + calls.length + ' 次');
  calls[0].resolve({ data: 'x' });
  const results = await Promise.all(ps);
  assert.equal(results.length, 3);
  for (const r of results) assert.equal(r.status, 200, '所有等待者应拿到同一响应');
});

test('GET 在途去重：每个等待者拿到可独立消费的 Response（body 只能读一次）', async () => {
  const { scheduler, calls } = setup();
  const url = 'https://fast.example.com/api.php?types=url&id=9';
  const p1 = scheduler.fetch(url);
  const p2 = scheduler.fetch(url);
  await flush();
  assert.equal(calls.length, 1, '上游只应被打一次');

  // 用带「一次性 body」语义的响应结算，模拟真实 Response：
  // 若两个等待者共享同一对象，第二个 .json() 会抛 body stream already read。
  let reads = 0;
  function makeResponse() {
    let used = false;
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      async text() {
        if (used) throw new TypeError('body stream already read');
        used = true;
        reads++;
        return JSON.stringify({ url: 'https://cdn/x.mp3' });
      },
      async json() { return JSON.parse(await this.text()); },
      clone() { return makeResponse(); }
    };
  }
  calls[0].resolveRaw(makeResponse());

  const r1 = await p1;
  const r2 = await p2;
  const j1 = await r1.json();
  const j2 = await r2.json();
  assert.equal(j1.url, 'https://cdn/x.mp3');
  assert.equal(j2.url, 'https://cdn/x.mp3');
  assert.equal(reads, 2, '两个等待者必须各自读到 body');
});

test('GET 在途去重：宿主 Response 不支持 clone 时退化为共享（不抛错）', async () => {
  const { scheduler, calls } = setup();
  const url = 'https://fast.example.com/no-clone';
  const p1 = scheduler.fetch(url);
  const p2 = scheduler.fetch(url);
  await flush();
  const res = { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ v: 1 }) };
  calls[0].resolveRaw(res);
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1, r2, '无 clone 能力时退回共享同一对象');
  assert.deepEqual(await r1.json(), { v: 1 });
});

test('GET 在途去重：结算后再次请求会重新发（不是永久缓存）', async () => {  const { scheduler, calls } = setup();
  const url = 'https://fast.example.com/same';
  const p1 = scheduler.fetch(url);
  await flush();
  calls[0].resolve({});
  await p1;
  await flush();
  const p2 = scheduler.fetch(url);
  await flush();
  assert.equal(calls.length, 2, '去重只作用于在途，不是缓存');
  calls[1].resolve({});
  await p2;
});

test('GET 在途去重：cache-buster 参数不影响去重判定', async () => {
  const { scheduler, calls } = setup();
  const base = 'https://api.example.com/api.php?types=url&id=123';
  const p1 = scheduler.fetch(base + '&_=111');
  const p2 = scheduler.fetch(base + '&_=222');
  const p3 = scheduler.fetch(base + '&timestamp=333');
  await flush();
  assert.equal(calls.length, 1, '剥离 cache-buster 后应视为同一请求，实际 ' + calls.length);
  calls[0].resolve({});
  await Promise.all([p1, p2, p3]);
});

test('POST 不做在途去重（有副作用的方法不得合并）', async () => {
  const { scheduler, calls } = setup();
  const url = 'https://fast.example.com/translate';
  const p1 = scheduler.fetch(url, { method: 'POST' });
  const p2 = scheduler.fetch(url, { method: 'POST' });
  await flush();
  assert.equal(calls.length, 2);
  calls[0].resolve({}); calls[1].resolve({});
  await Promise.all([p1, p2]);
});

test('在途去重：不同 URL 不合并', async () => {
  const { scheduler, calls } = setup();
  scheduler.fetch('https://fast.example.com/a');
  scheduler.fetch('https://fast.example.com/b');
  await flush();
  assert.equal(calls.length, 2);
  calls[0].resolve({}); calls[1].resolve({});
});

/* ══════════════════════════════════════════════════════════════════════
   4. 429 / 503 冷却（读 Retry-After）
   ══════════════════════════════════════════════════════════════════════ */

test('429：读取 Retry-After 秒数并让该 host 冷却', async () => {
  const { scheduler, calls, clock } = setup();
  const p = scheduler.fetch('https://api.example.com/a');
  await flush();
  calls[0].resolveStatus(429, { 'retry-after': '5' });
  const res = await p;
  assert.equal(res.status, 429, '429 响应应原样返回给调用方');
  const st = scheduler.stats();
  const host = st.hosts['api.example.com'];
  assert.equal(host.cooldownUntil, clock.now() + 5000, '应进入 5s 冷却');

  // 冷却期内：新请求不得发到上游
  scheduler.fetch('https://api.example.com/b');
  await flush();
  assert.equal(calls.length, 1, '冷却期内不得发请求');
  clock.advance(5000);
  clock.runDue();
  await flush();
  assert.equal(calls.length, 2, '冷却结束后放行');
  calls[1].resolve({});
});

test('429：Retry-After 缺失时使用指数退避（5s 起）', async () => {
  const { scheduler, calls, clock } = setup();
  const p = scheduler.fetch('https://api.example.com/a');
  await flush();
  calls[0].resolveStatus(429, {});
  await p;
  assert.equal(scheduler.stats().hosts['api.example.com'].cooldownUntil, clock.now() + 5000);
});

test('429：连续触发时退避翻倍且封顶', async () => {
  const { scheduler, calls, clock } = setup();
  let t = clock.now();
  for (const expectMs of [5000, 10000, 20000]) {
    const p = scheduler.fetch('https://api.example.com/x' + expectMs);
    await flush();
    const rec = calls[calls.length - 1];
    rec.resolveStatus(429, {});
    await p;
    assert.equal(scheduler.stats().hosts['api.example.com'].cooldownUntil, clock.now() + expectMs,
      '第 ' + (expectMs / 5000) + ' 次 429 退避应为 ' + expectMs + 'ms');
    clock.advance(expectMs);
    clock.runDue();
    await flush();
    void t;
  }
});

test('503 同样进入冷却（上游过载与限流同源处理）', async () => {
  const { scheduler, calls, clock } = setup();
  const p = scheduler.fetch('https://api.example.com/a');
  await flush();
  calls[0].resolveStatus(503, { 'retry-after': '2' });
  await p;
  assert.equal(scheduler.stats().hosts['api.example.com'].cooldownUntil, clock.now() + 2000);
});

test('200 成功会重置该 host 的 429 退避计数', async () => {
  const { scheduler, calls, clock } = setup();
  const p1 = scheduler.fetch('https://api.example.com/a');
  await flush();
  calls[0].resolveStatus(429, {});
  await p1;
  clock.advance(5000);
  clock.runDue();
  await flush();
  const p2 = scheduler.fetch('https://api.example.com/b');
  await flush();
  calls[1].resolve({});
  await p2;
  assert.equal(scheduler.stats().hosts['api.example.com'].rateLimitHits, 0, '成功后应清零 429 计数');
});

test('429 冷却不影响其它 host', async () => {
  const { scheduler, calls } = setup();
  const p = scheduler.fetch('https://api.example.com/a');
  await flush();
  calls[0].resolveStatus(429, { 'retry-after': '60' });
  await p;
  scheduler.fetch('https://other.example.com/b');
  await flush();
  assert.equal(calls.length, 2, 'other host 不得被牵连');
  calls[1].resolve({});
});

/* ══════════════════════════════════════════════════════════════════════
   5. 优先级：交互请求插队到预取之前
   ══════════════════════════════════════════════════════════════════════ */

test('优先级：排队中的 high 先于 low 发出', async () => {
  const { scheduler, calls } = setup({ globalMaxConcurrent: 1 });
  const p0 = scheduler.fetch('https://fast.example.com/busy'); // 占满全局额度
  await flush();
  assert.equal(calls.length, 1);
  // 入队：先 low 后 high
  // 注意必须用调度器私有字段 _priority：`priority` 会被剥离（它是标准化 RequestInit
  // 枚举字段，传数字会让浏览器在发请求前抛 TypeError）。
  const pLow = scheduler.fetch('https://fast.example.com/low', { _priority: 2 });
  const pHigh = scheduler.fetch('https://fast.example.com/high', { _priority: 0 });
  await flush();
  assert.equal(calls.length, 1);
  calls[0].resolve({});
  await flush();
  assert.equal(calls.length, 2);
  assert.ok(String(calls[1].url).includes('/high'), 'high 应先出队，实际: ' + calls[1].url);
  calls[1].resolve({});
  await flush();
  assert.ok(String(calls[2].url).includes('/low'));
  calls[2].resolve({});
  await Promise.all([p0, pLow, pHigh]);
});

/* ══════════════════════════════════════════════════════════════════════
   6. AbortSignal 透传与取消
   ══════════════════════════════════════════════════════════════════════ */

test('AbortSignal 透传：底层 fetch 收到调用方的 signal', async () => {
  const { scheduler, calls } = setup();
  const ac = new AbortController();
  const p = scheduler.fetch('https://api.example.com/a', { signal: ac.signal });
  await flush();
  assert.equal(calls.length, 1);
  assert.ok(calls[0].signal, '底层 fetch 必须收到 signal');
  calls[0].resolve({});
  await p;
});

test('AbortSignal 取消：排队中的请求被 abort 后不得发出', async () => {
  const { scheduler, calls } = setup({ globalMaxConcurrent: 1 });
  const p0 = scheduler.fetch('https://api.example.com/busy');
  await flush();
  const ac = new AbortController();
  const p1 = scheduler.fetch('https://api.example.com/queued', { signal: ac.signal });
  await flush();
  assert.equal(calls.length, 1);
  ac.abort();
  await assert.rejects(p1, /abort/i);
  calls[0].resolve({});
  await flush();
  assert.equal(calls.length, 1, '已取消的排队请求不得发出');
  await p0;
});

test('AbortSignal 取消：在途请求 abort 后从并发计数中释放', async () => {
  const { scheduler, calls } = setup({ globalMaxConcurrent: 1 });
  const ac = new AbortController();
  const p1 = scheduler.fetch('https://fast.example.com/a', { signal: ac.signal });
  await flush();
  ac.abort();
  await assert.rejects(p1, /abort/i);
  await flush();
  // 额度应已释放，下一个能立刻发
  const p2 = scheduler.fetch('https://fast.example.com/b');
  await flush();
  assert.equal(calls.length, 2, '取消后必须释放并发额度');
  calls[1].resolve({});
  await p2;
});

/* ══════════════════════════════════════════════════════════════════════
   7. 失败与错误传播
   ══════════════════════════════════════════════════════════════════════ */

test('网络失败：错误原样抛给调用方，且释放并发额度', async () => {
  const { scheduler, calls } = setup({ globalMaxConcurrent: 1 });
  const p1 = scheduler.fetch('https://fast.example.com/a');
  await flush();
  calls[0].reject(new Error('boom'));
  await assert.rejects(p1, /boom/);
  await flush();
  const p2 = scheduler.fetch('https://fast.example.com/b');
  await flush();
  assert.equal(calls.length, 2);
  calls[1].resolve({});
  await p2;
});

test('网络失败：不计入 429 冷却（网络故障与限流是两件事）', async () => {
  const { scheduler, calls } = setup();
  const p = scheduler.fetch('https://api.example.com/a');
  await flush();
  calls[0].reject(new Error('ECONNRESET'));
  await assert.rejects(p);
  assert.equal(scheduler.stats().hosts['api.example.com'].cooldownUntil, 0);
});

test('5xx（非 503）不触发限流冷却', async () => {
  const { scheduler, calls } = setup();
  const p = scheduler.fetch('https://api.example.com/a');
  await flush();
  calls[0].resolveStatus(500, {});
  await p;
  assert.equal(scheduler.stats().hosts['api.example.com'].cooldownUntil, 0);
});

/* ══════════════════════════════════════════════════════════════════════
   8. 可观测统计（现场排查限流的唯一手段）
   ══════════════════════════════════════════════════════════════════════ */

test('stats()：反映在飞/排队/累计/429 计数', async () => {
  const { scheduler, calls, clock } = setup({ globalMaxConcurrent: 2 });
  scheduler.fetch('https://fast.example.com/a');
  scheduler.fetch('https://fast.example.com/b');
  scheduler.fetch('https://fast.example.com/c'); // 排队
  await flush();
  let st = scheduler.stats();
  assert.equal(st.inFlight, 2);
  assert.equal(st.queued, 1);
  assert.equal(st.hosts['fast.example.com'].inFlight, 2);
  assert.equal(st.hosts['fast.example.com'].queued, 1);

  calls[0].resolveStatus(429, { 'retry-after': '1' });
  await flush();
  st = scheduler.stats();
  assert.equal(st.hosts['fast.example.com'].rateLimitHits, 1);
  assert.equal(st.hosts['fast.example.com'].cooldownUntil, clock.now() + 1000, '429 后进入 1s 冷却');

  // 429 冷却期间：排队的第 3 个请求不得发出
  calls[1].resolve({});
  await flush();
  assert.equal(calls.length, 2, '冷却期内排队请求不得放行');
  assert.equal(scheduler.stats().queued, 1);

  // 冷却结束后放行
  clock.advance(1000);
  clock.runDue();
  await flush();
  assert.equal(calls.length, 3);
  calls[2].resolve({});
  await flush();
  st = scheduler.stats();
  assert.equal(st.inFlight, 0);
});

test('stats()：totalRequests 累计真实发出的请求数（不含去重合并）', async () => {
  const { scheduler, calls } = setup();
  const u = 'https://api.example.com/same';
  scheduler.fetch(u); scheduler.fetch(u);
  await flush();
  assert.equal(calls.length, 1);
  assert.equal(scheduler.stats().totalRequests, 1, '去重合并不得计入');
  calls[0].resolve({});
  await flush();
});

test('reset()：清空所有 host 状态与计数', async () => {
  const { scheduler, calls } = setup();
  const p = scheduler.fetch('https://api.example.com/a');
  await flush();
  calls[0].resolveStatus(429, {});
  await p;
  scheduler.reset();
  const st = scheduler.stats();
  assert.equal(st.inFlight, 0);
  assert.equal(st.queued, 0);
  assert.equal(st.totalRequests, 0);
  assert.equal(st.hosts['api.example.com'], undefined);
});

/* ══════════════════════════════════════════════════════════════════════
   9. 回归：限流场景下请求总数必须收敛
   ══════════════════════════════════════════════════════════════════════ */

test('回归：429 后 20 次同 URL 请求最多只打 1 次上游（冷却生效）', async () => {
  const { scheduler, calls, clock } = setup();
  const url = 'https://api.example.com/api.php?types=url&id=1';
  const first = scheduler.fetch(url);
  await flush();
  calls[0].resolveStatus(429, { 'retry-after': '60' });
  await first;
  const before = calls.length;
  const rest = [];
  for (let i = 0; i < 20; i++) {
    const p = scheduler.fetch(url);
    rest.push(p.catch(() => null));
    await flush();
  }
  assert.equal(calls.length, before, '冷却期内 20 次请求全部不得打到上游，实际新增 ' + (calls.length - before));
  clock.advance(60000);
  clock.runDue();
  await flush();
  for (const r of calls) if (!r.settled) r.resolve({});
  await Promise.all(rest);
});
