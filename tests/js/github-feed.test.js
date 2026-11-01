/* github-feed.js 单元测试。
 * 设计文档：docs/superpowers/specs/2026-10-17-changelog-retry-and-dev-progress-design.md
 * 实施计划：docs/superpowers/plans/2026-10-17-changelog-retry-and-dev-progress.md
 * 运行：cd Harmonia && node --test --experimental-test-isolation=none tests/js/github-feed.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const lib = require(path.join(__dirname, '..', '..', 'js', 'lib', 'github-feed.js'));

const mk = (over) => Object.assign({
  id: 1,
  body: 'hello',
  created_at: '2026-10-17T11:49:10Z',
  html_url: 'https://github.com/beststoryilove/Harmonia-MusicPlayer/issues/7#issuecomment-1',
  user: { login: 'beststoryilove' }
}, over);

/* ── pickLatestOwnComment ─────────────────────────────────────────── */

test('pickLatestOwnComment: 只选指定作者，取 created_at 最新', () => {
  const comments = [
    mk({ id: 1, created_at: '2026-01-01T00:00:00Z' }),
    mk({ id: 2, created_at: '2026-05-01T00:00:00Z' }),
    mk({ id: 3, created_at: '2026-06-01T00:00:00Z', user: { login: 'someone-else' } }),
    mk({ id: 4, created_at: '2026-03-01T00:00:00Z' })
  ];
  assert.equal(lib.pickLatestOwnComment(comments, 'beststoryilove').id, 2);
});

test('pickLatestOwnComment: 与数组顺序无关（desc/asc 都要正确）', () => {
  const asc = [mk({ id: 1, created_at: '2026-01-01T00:00:00Z' }), mk({ id: 2, created_at: '2026-05-01T00:00:00Z' })];
  const desc = asc.slice().reverse();
  assert.equal(lib.pickLatestOwnComment(asc, 'beststoryilove').id, 2);
  assert.equal(lib.pickLatestOwnComment(desc, 'beststoryilove').id, 2);
});

test('pickLatestOwnComment: 无匹配作者返回 null', () => {
  assert.equal(lib.pickLatestOwnComment([mk({ user: { login: 'other' } })], 'beststoryilove'), null);
});

test('pickLatestOwnComment: 非法输入不抛错', () => {
  for (const bad of [null, undefined, [], 'x', [null], [{}], [mk({ created_at: 'invalid' })]]) {
    assert.doesNotThrow(() => lib.pickLatestOwnComment(bad, 'beststoryilove'));
  }
  assert.equal(lib.pickLatestOwnComment(null, 'beststoryilove'), null);
  assert.equal(lib.pickLatestOwnComment([mk({})], ''), null);
});

test('pickLatestOwnComment: 忽略 created_at 非法的条目', () => {
  const comments = [
    mk({ id: 1, created_at: 'not-a-date' }),
    mk({ id: 2, created_at: '2026-01-01T00:00:00Z' })
  ];
  assert.equal(lib.pickLatestOwnComment(comments, 'beststoryilove').id, 2);
});

/* ── parseGithubRateLimit ─────────────────────────────────────────── */

const hdr = (map) => (name) => {
  const k = String(name).toLowerCase();
  for (const key of Object.keys(map)) if (key.toLowerCase() === k) return map[key];
  return null;
};

test('parseGithubRateLimit: 解析 X-RateLimit-Remaining 与 Reset（Unix 秒）', () => {
  const r = lib.parseGithubRateLimit(hdr({ 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': '1792288000' }), 1000);
  assert.equal(r.remaining, 0);
  assert.equal(r.resetAt, 1792288000000);
});

test('parseGithubRateLimit: Remaining > 0 时仍返回 resetAt', () => {
  const r = lib.parseGithubRateLimit(hdr({ 'X-RateLimit-Remaining': '42', 'X-RateLimit-Reset': '1792288000' }), 0);
  assert.equal(r.remaining, 42);
  assert.equal(r.resetAt, 1792288000000);
});

test('parseGithubRateLimit: Retry-After 秒数与 HTTP 日期两种格式', () => {
  assert.equal(lib.parseGithubRateLimit(hdr({ 'Retry-After': '30' }), 1000).retryAfterMs, 30000);
  const httpDate = new Date(1000 + 60000).toUTCString();
  assert.equal(lib.parseGithubRateLimit(hdr({ 'Retry-After': httpDate }), 1000).retryAfterMs, 60000);
});

test('parseGithubRateLimit: 缺失/非法头收敛为安全默认（不产生 NaN）', () => {
  for (const h of [hdr({}), hdr({ 'X-RateLimit-Remaining': 'abc' }), hdr({ 'X-RateLimit-Reset': '-5' }), hdr({ 'Retry-After': 'garbage' })]) {
    const r = lib.parseGithubRateLimit(h, 1000);
    assert.ok(Number.isFinite(r.remaining), 'remaining 必须有限');
    assert.ok(Number.isFinite(r.resetAt), 'resetAt 必须有限');
    assert.ok(Number.isFinite(r.retryAfterMs) && r.retryAfterMs >= 0, 'retryAfterMs 必须非负有限');
  }
});

test('parseGithubRateLimit: 头缺失时 remaining 为未知哨兵，且不等于 0（不得误判为配额耗尽）', () => {
  const r = lib.parseGithubRateLimit(hdr({}), 1000);
  assert.equal(r.remaining, lib.REMAINING_UNKNOWN);
  assert.notEqual(r.remaining, 0, '未知不得被当成"已耗尽"');
});

test('parseGithubRateLimit: getHeader 抛错时不向外传播', () => {
  const boom = () => { throw new Error('boom'); };
  assert.doesNotThrow(() => lib.parseGithubRateLimit(boom, 1000));
});

/* ── normalizeComment ─────────────────────────────────────────────── */

test('normalizeComment: 产出展示模型', () => {
  const m = lib.normalizeComment(mk({ id: 6233531492, body: '进度正文' }), 'beststoryilove');
  assert.equal(m.commentId, 6233531492);
  assert.equal(m.body, '进度正文');
  assert.equal(m.authorLogin, 'beststoryilove');
  assert.equal(m.createdAt, '2026-10-17T11:49:10Z');
  assert.ok(m.htmlUrl.startsWith('https://github.com/'));
});

test('normalizeComment: 非 github.com 的 html_url 被清空（防注入任意链接）', () => {
  for (const bad of ['javascript:alert(1)', 'https://evil.example.com/x', 'http://github.com/x', 'data:text/html,x']) {
    const m = lib.normalizeComment(mk({ html_url: bad }), 'beststoryilove');
    assert.equal(m.htmlUrl, '', '必须拒绝: ' + bad);
  }
});

test('normalizeComment: body 超长被截断（防御性上限）', () => {
  const m = lib.normalizeComment(mk({ body: 'x'.repeat(50000) }), 'beststoryilove');
  assert.ok(m.body.length <= 20000, '实际 ' + m.body.length);
});

test('normalizeComment: 非法输入返回 null', () => {
  for (const bad of [null, undefined, {}, { id: 'abc' }, { id: 1, user: {} }]) {
    assert.equal(lib.normalizeComment(bad, 'beststoryilove'), null, JSON.stringify(bad));
  }
});

test('normalizeComment: body 非字符串时收敛为空串而非崩溃', () => {
  const m = lib.normalizeComment(mk({ body: null }), 'beststoryilove');
  assert.equal(m.body, '');
});

/* ── buildCommentsUrl ─────────────────────────────────────────────── */

test('buildCommentsUrl: 不依赖 sort/direction（该端点实测忽略它们）', () => {
  // 2026-10-17 实测：GitHub 的 per-issue comments 端点**忽略** sort/direction，
  // 无论怎么传都返回 ASC（旧→新）。故端点只带 per_page 与 page，
  // 不制造"已按新→旧排序"的错觉（真正的兜底见 parseLastPageFromLink）。
  const u = lib.buildCommentsUrl('a/b', 7, 100);
  assert.ok(!u.includes('direction='), '不应携带实测无效的 direction 参数: ' + u);
  assert.ok(u.includes('per_page=100'));
  assert.ok(u.includes('/repos/a/b/issues/7/comments'));
});

test('buildCommentsUrl: 支持 page 参数（用于取最后一页拿最新评论）', () => {
  assert.ok(lib.buildCommentsUrl('a/b', 7, 100, 1).includes('page=1'));
  assert.ok(lib.buildCommentsUrl('a/b', 7, 100, 5).includes('page=5'));
});

test('buildCommentsUrl: 非法参数收敛为默认值', () => {
  const u = lib.buildCommentsUrl(null, 'x', -1);
  assert.ok(u.includes('/issues/7/comments'), '实际: ' + u);
  assert.ok(u.includes('per_page=100'));
  assert.ok(u.includes('page=1'));
});

/* ── parseLastPageFromLink ────────────────────────────────────────── */

const REAL_LINK = '<https://api.github.com/repositories/1010588523/issues/7/comments?per_page=3&page=2>; rel="next", '
  + '<https://api.github.com/repositories/1010588523/issues/7/comments?per_page=3&page=5>; rel="last"';

test('parseLastPageFromLink: 从真实 Link 头取出最后一页页码', () => {
  assert.equal(lib.parseLastPageFromLink(REAL_LINK), 5);
});

test('parseLastPageFromLink: 单页（无 Link）返回 0', () => {
  assert.equal(lib.parseLastPageFromLink(null), 0);
  assert.equal(lib.parseLastPageFromLink(''), 0);
  assert.equal(lib.parseLastPageFromLink(undefined), 0);
});

test('parseLastPageFromLink: 只有 next 没有 last 时返回 0（不猜）', () => {
  assert.equal(lib.parseLastPageFromLink('<https://api.github.com/x?page=2>; rel="next"'), 0);
});

test('parseLastPageFromLink: 元素顺序颠倒也能取到 last', () => {
  const reversed = '<https://api.github.com/x?per_page=3&page=5>; rel="last", <https://api.github.com/x?per_page=3&page=2>; rel="next"';
  assert.equal(lib.parseLastPageFromLink(reversed), 5);
});

test('parseLastPageFromLink: 非法输入不抛错且收敛为 0', () => {
  for (const bad of ['garbage', 'rel="last"', '<>; rel="last"', '<https://x?a=b>; rel="last"', 123, {}]) {
    assert.doesNotThrow(() => lib.parseLastPageFromLink(bad), String(bad));
    assert.equal(lib.parseLastPageFromLink(bad), 0, String(bad));
  }
});

/* ── createFeedStore ──────────────────────────────────────────────── */

function memStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    _dump: () => map
  };
}

const CACHE_SAMPLE = {
  commentId: 123,
  body: '进度',
  authorLogin: 'beststoryilove',
  createdAt: '2026-10-17T11:49:10Z',
  htmlUrl: 'https://github.com/beststoryilove/Harmonia-MusicPlayer/issues/7#issuecomment-123',
  fetchedAt: 1792288000000,
  rateLimitResetAt: 0
};

test('createFeedStore: 写入后能读回', () => {
  const store = lib.createFeedStore(memStorage());
  assert.equal(store.write(CACHE_SAMPLE), true);
  const got = store.read();
  assert.equal(got.commentId, 123);
  assert.equal(got.body, '进度');
  assert.equal(got.fetchedAt, 1792288000000);
});

test('createFeedStore: 空存储返回 null', () => {
  assert.equal(lib.createFeedStore(memStorage()).read(), null);
});

test('createFeedStore: JSON 损坏返回 null 而非抛错', () => {
  const s = memStorage();
  s.setItem('harmoniaDevProgressV1', '{ not json');
  assert.equal(lib.createFeedStore(s).read(), null);
});

test('createFeedStore: 字段非法整条丢弃', () => {
  const bad = [
    Object.assign({}, CACHE_SAMPLE, { commentId: 'abc' }),
    Object.assign({}, CACHE_SAMPLE, { commentId: -1 }),
    Object.assign({}, CACHE_SAMPLE, { body: 123 }),
    Object.assign({}, CACHE_SAMPLE, { createdAt: 'nope' })
  ];
  for (const item of bad) {
    const s = memStorage();
    s.setItem('harmoniaDevProgressV1', JSON.stringify(item));
    assert.equal(lib.createFeedStore(s).read(), null, JSON.stringify(item).slice(0, 80));
  }
});

test('createFeedStore: 时间字段非法只归零，不整条丢弃', () => {
  const s = memStorage();
  s.setItem('harmoniaDevProgressV1', JSON.stringify(Object.assign({}, CACHE_SAMPLE, { fetchedAt: 'x', rateLimitResetAt: -5 })));
  const got = lib.createFeedStore(s).read();
  assert.ok(got, '仍应读到缓存');
  assert.equal(got.fetchedAt, 0);
  assert.equal(got.rateLimitResetAt, 0);
});

test('createFeedStore: storage 为 null（隐私模式）时读写静默降级', () => {
  const store = lib.createFeedStore(null);
  assert.equal(store.read(), null);
  assert.doesNotThrow(() => store.write(CACHE_SAMPLE));
  assert.equal(store.write(CACHE_SAMPLE), false, '无 storage 时 write 返回 false');
});

test('createFeedStore: 无 storage 时降级为内存缓存（同一实例可读回）', () => {
  const store = lib.createFeedStore(null);
  store.write(CACHE_SAMPLE);
  const got = store.read();
  assert.ok(got, '降级后仍应能在内存中读回');
  assert.equal(got.commentId, 123);
});

test('createFeedStore: setItem 抛 QuotaExceededError 时不向外传播', () => {
  const s = memStorage();
  s.setItem = () => { throw new Error('QuotaExceededError'); };
  const store = lib.createFeedStore(s);
  assert.doesNotThrow(() => store.write(CACHE_SAMPLE));
  assert.equal(store.write(CACHE_SAMPLE), false);
});

test('createFeedStore: setItem 抛错后仍可从内存读回（不阻断渲染）', () => {
  const s = memStorage();
  s.setItem = () => { throw new Error('QuotaExceededError'); };
  const store = lib.createFeedStore(s);
  store.write(CACHE_SAMPLE);
  assert.ok(store.read(), '写失败后内存缓存应仍可用');
});

test('createFeedStore: isFresh 边界（29:59 新鲜 / 30:00 过期）', () => {
  const store = lib.createFeedStore(memStorage());
  const now = 1792288000000;
  const cache = Object.assign({}, CACHE_SAMPLE, { fetchedAt: now - (30 * 60 * 1000 - 1000) });
  assert.equal(store.isFresh(cache, now, 30 * 60 * 1000), true);
  assert.equal(store.isFresh(Object.assign({}, cache, { fetchedAt: now - 30 * 60 * 1000 }), now, 30 * 60 * 1000), false);
  assert.equal(store.isFresh(null, now, 30 * 60 * 1000), false);
});

test('createFeedStore: clear 清空缓存', () => {
  const s = memStorage();
  const store = lib.createFeedStore(s);
  store.write(CACHE_SAMPLE);
  store.clear();
  assert.equal(store.read(), null);
});

/* ── createGithubFeed ─────────────────────────────────────────────── */

function jsonResponse(body, status = 200, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (k) => {
        const kk = String(k).toLowerCase();
        for (const h of Object.keys(headers)) if (h.toLowerCase() === kk) return headers[h];
        return null;
      }
    },
    json: async () => body
  };
}

const COMMENTS = [
  { id: 1, body: '旧', created_at: '2026-01-01T00:00:00Z', html_url: 'https://github.com/a/b/issues/7#issuecomment-1', user: { login: 'beststoryilove' } },
  { id: 2, body: '新', created_at: '2026-10-17T11:49:10Z', html_url: 'https://github.com/a/b/issues/7#issuecomment-2', user: { login: 'beststoryilove' } }
];

function makeFeed(over) {
  const calls = [];
  const store = lib.createFeedStore(memStorage());
  let t = 1792288000000;
  const feed = lib.createGithubFeed(Object.assign({
    fetchImpl: async (url, init) => { calls.push({ url, init }); return jsonResponse(COMMENTS); },
    store: store,
    now: () => t,
    proxyBase: 'https://proxy.example.com/api/proxy?url=',
    logger: { warn() {} }
  }, over || {}));
  return { feed, calls, store, advance: (ms) => { t += ms; }, now: () => t };
}

test('refresh: 首次请求成功，写入缓存并返回模型', async () => {
  const { feed, calls, store } = makeFeed();
  const r = await feed.refresh();
  assert.equal(r.error, null);
  assert.equal(r.model.commentId, 2, '应取到最新一条');
  assert.equal(r.fromCache, false);
  assert.equal(calls.length, 1);
  assert.ok(store.read(), '必须写入缓存');
});

test('refresh: 首跳请求 page=1 且不携带实测无效的 direction', async () => {
  const { feed, calls } = makeFeed();
  await feed.refresh();
  assert.ok(calls[0].url.includes('page=1'), '实际: ' + calls[0].url);
  assert.ok(calls[0].url.includes('per_page=100'));
  assert.ok(!calls[0].url.includes('direction='), '该端点忽略 direction，不应携带');
});

test('refresh: 响应带 Link rel="last" 时改取最后一页（ASC 端点下最新评论在末页）', async () => {
  const calls = [];
  const store = lib.createFeedStore(memStorage());
  const LAST_LINK = '<https://api.github.com/repositories/1/issues/7/comments?per_page=100&page=1>; rel="first", '
    + '<https://api.github.com/repositories/1/issues/7/comments?per_page=100&page=3>; rel="last"';
  const feed = lib.createGithubFeed({
    fetchImpl: async (url) => {
      calls.push(url);
      const headers = { 'Content-Type': 'application/json' };
      if (url.includes('page=1')) headers.Link = LAST_LINK;
      // 第 1 页只有旧评论；第 3 页才有最新评论
      const body = url.includes('page=3')
        ? [{ id: 99, body: '最新进度', created_at: '2026-10-17T11:49:10Z', html_url: 'https://github.com/a/b/issues/7#issuecomment-99', user: { login: 'beststoryilove' } }]
        : [{ id: 1, body: '很旧', created_at: '2026-01-01T00:00:00Z', html_url: 'https://github.com/a/b/issues/7#issuecomment-1', user: { login: 'beststoryilove' } }];
      return {
        ok: true, status: 200,
        headers: { get: (k) => { const kk = String(k).toLowerCase(); return kk === 'link' ? (headers.Link || null) : (kk === 'content-type' ? headers['Content-Type'] : null); } },
        json: async () => body
      };
    },
    store, now: () => 1792288000000, proxyBase: '', logger: { warn() {} }
  });
  const r = await feed.refresh();
  assert.equal(calls.length, 2, '应请求 page=1 后追加请求末页');
  assert.ok(calls[1].includes('page=3'), '第二跳应取末页，实际: ' + calls[1]);
  assert.equal(r.model.commentId, 99, '必须取到末页里的最新评论');
});

test('refresh: 单页（无 Link 头）时只请求一次', async () => {
  const { feed, calls } = makeFeed();
  await feed.refresh();
  assert.equal(calls.length, 1);
});

test('buildEndpoints: 可按页构造，且代理跳对整条 URL 编码', async () => {
  const { feed } = makeFeed();
  const eps = feed.buildEndpoints(1);
  assert.equal(eps.length, 2);
  assert.ok(eps[0].startsWith('https://api.github.com/'));
  assert.ok(eps[0].includes('page=1'));
  assert.ok(eps[1].startsWith('https://proxy.example.com/api/proxy?url='));
  assert.equal(eps[1], 'https://proxy.example.com/api/proxy?url=' + encodeURIComponent(eps[0]));
});

test('refresh: 通过 _priority=2 标注后台档（绝不能用 priority）', async () => {
  const { feed, calls } = makeFeed();
  await feed.refresh();
  assert.equal(calls[0].init._priority, 2);
  assert.equal(calls[0].init.priority, undefined,
    'priority 是标准化 RequestInit 枚举字段，传数字会让请求静默失败');
});

test('refresh: 缓存新鲜时不发网', async () => {
  const { feed, calls, advance } = makeFeed();
  await feed.refresh();
  advance(29 * 60 * 1000);
  const r = await feed.refresh();
  assert.equal(r.fromCache, true);
  assert.equal(r.model.commentId, 2);
  assert.equal(calls.length, 1, '30 分钟内不得再发请求');
});

test('refresh: 超过 30 分钟后重新请求', async () => {
  const { feed, calls, advance } = makeFeed();
  await feed.refresh();
  advance(30 * 60 * 1000);
  await feed.refresh();
  assert.equal(calls.length, 2);
});

test('refresh({force:true}): 绕过 30 分钟 TTL', async () => {
  const { feed, calls, advance } = makeFeed();
  await feed.refresh();
  advance(60 * 1000);
  await feed.refresh({ force: true });
  assert.equal(calls.length, 2);
});

test('refresh({force:true}): force 最小间隔内重复点击不再发请求（防连点耗配额）', async () => {
  const { feed, calls, advance } = makeFeed();
  await feed.refresh({ force: true });
  advance(5 * 1000);
  const r = await feed.refresh({ force: true });
  assert.equal(calls.length, 1, '30s 内连点不得重复发请求');
  assert.equal(r.throttled, true);
});

test('refresh({force:true}): 超过 force 最小间隔后可再发', async () => {
  const { feed, calls, advance } = makeFeed();
  await feed.refresh({ force: true });
  advance(31 * 1000);
  await feed.refresh({ force: true });
  assert.equal(calls.length, 2);
});

test('refresh: 403 且剩余配额为 0 → 进入冷却，冷却期内不发请求', async () => {
  let t = 1792288000000;
  const calls = [];
  const store = lib.createFeedStore(memStorage());
  const feed = lib.createGithubFeed({
    fetchImpl: async (url) => {
      calls.push(url);
      return jsonResponse({}, 403, { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': String((t + 600000) / 1000) });
    },
    store, now: () => t, proxyBase: '', logger: { warn() {} }
  });
  const r1 = await feed.refresh();
  assert.equal(r1.rateLimited, true);
  assert.ok(r1.retryAfterMs > 0, '应给出剩余等待时间');
  t += 60 * 1000;
  const r2 = await feed.refresh({ force: true });
  assert.equal(calls.length, 1, '配额冷却优先级高于 force，不得再发请求');
  assert.equal(r2.rateLimited, true);
  // 冷却过期后可再试
  t += 600000;
  await feed.refresh({ force: true });
  assert.equal(calls.length, 2);
});

test('refresh: 403 配额耗尽不回退代理（换代理只会再撞一次）', async () => {
  const calls = [];
  const store = lib.createFeedStore(memStorage());
  const feed = lib.createGithubFeed({
    fetchImpl: async (url) => { calls.push(url); return jsonResponse({}, 403, { 'X-RateLimit-Remaining': '0' }); },
    store, now: () => 1792288000000, proxyBase: 'https://proxy.example.com/api/proxy?url=', logger: { warn() {} }
  });
  await feed.refresh();
  assert.equal(calls.length, 1, '403 不得触发第二跳');
});

test('refresh: 网络层失败回退代理，并解析代理响应', async () => {
  const calls = [];
  const store = lib.createFeedStore(memStorage());
  const feed = lib.createGithubFeed({
    fetchImpl: async (url) => {
      calls.push(url);
      if (!url.startsWith('https://proxy.example.com')) throw new TypeError('Failed to fetch');
      return jsonResponse(COMMENTS);
    },
    store, now: () => 1792288000000, proxyBase: 'https://proxy.example.com/api/proxy?url=', logger: { warn() {} }
  });
  const r = await feed.refresh();
  assert.equal(calls.length, 2, '应尝试两跳');
  assert.ok(calls[1].startsWith('https://proxy.example.com'), '第二跳应是代理');
  assert.equal(r.error, null);
  assert.equal(r.model.commentId, 2);
});

test('refresh: 5xx 也回退代理', async () => {
  const calls = [];
  const store = lib.createFeedStore(memStorage());
  const feed = lib.createGithubFeed({
    fetchImpl: async (url) => {
      calls.push(url);
      if (!url.startsWith('https://proxy.example.com')) return jsonResponse({}, 502, {});
      return jsonResponse(COMMENTS);
    },
    store, now: () => 1792288000000, proxyBase: 'https://proxy.example.com/api/proxy?url=', logger: { warn() {} }
  });
  const r = await feed.refresh();
  assert.equal(calls.length, 2);
  assert.equal(r.error, null);
});

test('refresh: 4xx 语义错误（如 404）不回退代理', async () => {
  const calls = [];
  const store = lib.createFeedStore(memStorage());
  const feed = lib.createGithubFeed({
    fetchImpl: async (url) => { calls.push(url); return jsonResponse({}, 404, {}); },
    store, now: () => 1792288000000, proxyBase: 'https://proxy.example.com/api/proxy?url=', logger: { warn() {} }
  });
  const r = await feed.refresh();
  assert.equal(calls.length, 1, '404 换代理也一样');
  assert.equal(r.error, 'http-404');
});

test('refresh: 两跳都失败时保留旧缓存（stale-ok）并报错', async () => {
  const calls = [];
  const store = lib.createFeedStore(memStorage());
  let fail = false;
  let t = 1792288000000;
  const feed = lib.createGithubFeed({
    fetchImpl: async (url) => {
      calls.push(url);
      if (fail) throw new TypeError('Failed to fetch');
      return jsonResponse(COMMENTS);
    },
    store, now: () => t, proxyBase: 'https://proxy.example.com/api/proxy?url=', logger: { warn() {} }
  });
  await feed.refresh();
  fail = true;
  t += 31 * 60 * 1000;
  const r = await feed.refresh();
  assert.equal(r.error, 'network');
  assert.ok(r.model, '必须回退到旧缓存');
  assert.equal(r.model.commentId, 2);
  assert.equal(r.fromCache, true);
});

test('refresh: 并发调用共享同一个 in-flight Promise', async () => {
  let calls = 0;
  let release;
  const gate = new Promise((res) => { release = res; });
  const store = lib.createFeedStore(memStorage());
  const feed = lib.createGithubFeed({
    fetchImpl: async () => { calls++; await gate; return jsonResponse(COMMENTS); },
    store, now: () => 1792288000000, proxyBase: '', logger: { warn() {} }
  });
  const p1 = feed.refresh();
  const p2 = feed.refresh();
  release();
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(calls, 1, '并发去重失败');
  assert.equal(r1.model.commentId, 2);
  assert.equal(r2.model.commentId, 2);
});

test('refresh: 无匹配作者时返回 error=no-comment', async () => {
  const store = lib.createFeedStore(memStorage());
  const feed = lib.createGithubFeed({
    fetchImpl: async () => jsonResponse([{ id: 9, body: 'x', created_at: '2026-01-01T00:00:00Z', user: { login: 'other' } }]),
    store, now: () => 1792288000000, proxyBase: '', logger: { warn() {} }
  });
  const r = await feed.refresh();
  assert.equal(r.error, 'no-comment');
  assert.equal(r.model, null);
});

test('refresh: 响应体非 JSON 时收敛为 bad-json 而非抛错', async () => {
  const store = lib.createFeedStore(memStorage());
  const feed = lib.createGithubFeed({
    fetchImpl: async () => ({
      ok: true, status: 200,
      headers: { get: () => null },
      json: async () => { throw new SyntaxError('Unexpected token'); }
    }),
    store, now: () => 1792288000000, proxyBase: '', logger: { warn() {} }
  });
  const r = await feed.refresh();
  assert.equal(r.error, 'bad-json');
  assert.equal(r.model, null);
});

test('refresh: 无 proxyBase 时只尝试一跳', async () => {
  const calls = [];
  const store = lib.createFeedStore(memStorage());
  const feed = lib.createGithubFeed({
    fetchImpl: async (url) => { calls.push(url); throw new TypeError('Failed to fetch'); },
    store, now: () => 1792288000000, proxyBase: '', logger: { warn() {} }
  });
  const r = await feed.refresh();
  assert.equal(calls.length, 1);
  assert.equal(r.error, 'network');
});

test('buildEndpoints: 代理跳必须对整条目标 URL 做 encodeURIComponent', async () => {
  const { feed } = makeFeed();
  const eps = feed.buildEndpoints();
  assert.equal(eps.length, 2);
  assert.ok(eps[0].startsWith('https://api.github.com/'));
  assert.ok(eps[1].startsWith('https://proxy.example.com/api/proxy?url='));
  assert.equal(eps[1], 'https://proxy.example.com/api/proxy?url=' + encodeURIComponent(eps[0]));
});test('getCached: 返回缓存模型，无缓存返回 null', async () => {
  const { feed } = makeFeed();
  assert.equal(feed.getCached(), null);
  await feed.refresh();
  assert.equal(feed.getCached().commentId, 2);
});

test('createGithubFeed: 缺少 fetchImpl 或 store 时立即抛错（早失败优于静默失效）', () => {
  assert.throws(() => lib.createGithubFeed({ store: lib.createFeedStore(memStorage()) }), /fetchImpl/);
  assert.throws(() => lib.createGithubFeed({ fetchImpl: async () => jsonResponse([]) }), /store/);
});

/* ── 导出契约（Task 1 + Task 2 + Task 3 范围）──────────────────────── */

test('导出函数：createGithubFeed 已可用', () => {
  assert.equal(typeof lib.createGithubFeed, 'function');
});

/* ── 导出契约（Task 1 + Task 2 范围）───────────────────────────────── */

test('导出函数：createFeedStore 已可用', () => {
  assert.equal(typeof lib.createFeedStore, 'function');
});

/* ── 导出契约（Task 1 范围）───────────────────────────────────────── */

test('导出常量与函数齐全（Task 1 范围）', () => {
  assert.equal(lib.DEV_PROGRESS_AUTHOR, 'beststoryilove');
  for (const k of ['pickLatestOwnComment', 'parseGithubRateLimit', 'normalizeComment', 'buildCommentsUrl']) {
    assert.equal(typeof lib[k], 'function', '缺少导出: ' + k);
  }
  assert.equal(typeof lib.DEFAULT_MIN_INTERVAL_MS, 'number');
  assert.equal(lib.DEFAULT_MIN_INTERVAL_MS, 30 * 60 * 1000);
  assert.equal(lib.DEFAULT_FORCE_MIN_INTERVAL_MS, 30 * 1000);
});
