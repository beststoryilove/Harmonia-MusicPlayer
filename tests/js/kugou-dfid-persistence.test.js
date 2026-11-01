'use strict';
// 酷狗 dfid 生命周期回归测试（网页端源：Harmonia/js/main.js）
//
// 覆盖四个已实测复现的缺陷：
//   1) dfid 只写 sessionStorage、冷启动也只读 sessionStorage
//      → 新标签页 / 重开浏览器后必然重新 /register/dev（用户反馈「每次刷新都请求一次 dev」）
//   2) ensureKugouDfid 无单飞：N 个并发播放会打 N 次 /register/dev
//   3) 条件里用了未声明的 MAX_DDFID_RETRIES（声明是 MAX_DFID_RETRIES）
//      → dfid 真失效时「刷新 dfid 并重试」整条链路直接抛 ReferenceError，永远不生效
//   4) kugouCredentialStore.write 用空 dfid 覆盖 sessionStorage
//      → 一次 token 续期/VIP 更新就把本会话 dfid 抹掉，下次刷新又注册设备
//
// 运行: node --test tests/js/kugou-dfid-persistence.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const SRC_PATH = path.join(__dirname, '..', '..', 'js', 'main.js');
const src = fs.readFileSync(SRC_PATH, 'utf8');

/* ── 从真实源码里抽代码（不是复制粘贴，改漏了测试会失败）────────────── */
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

function extractObjectConst(source, name) {
  const start = source.indexOf('const ' + name + ' = {');
  if (start < 0) throw new Error('源码里找不到 const ' + name);
  let d = 0, i = source.indexOf('{', start), q = null;
  for (; i < source.length; i++) {
    const ch = source[i];
    if (q) { if (ch === '\\') { i++; continue; } if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { q = ch; continue; }
    if (ch === '{') d++; else if (ch === '}') { d--; if (!d) break; }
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

/* ── 假 storage ──────────────────────────────────────────────── */
function fakeStorage(init) {
  const m = new Map(Object.entries(init || {}));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    clear: () => m.clear(),
    _map: m,
    _dump: () => Object.fromEntries(m),
  };
}

const LOGGED_IN = { kugouToken: 'SEED_TOKEN', kugouUserId: '2385660761' };

/* 建一个「页面实例」：localStorage 跨会话共享，sessionStorage 每实例一份 */
function makePage(sharedLocalStorage, sessionInit) {
  const localStorage = sharedLocalStorage;
  const sessionStorage = fakeStorage(sessionInit);
  const sandbox = {
    console: { log() {}, warn() {}, info() {}, error() {} },
    localStorage, sessionStorage,
    window: {},
    document: { getElementById: () => null, querySelector: () => null },
    setTimeout, clearTimeout, Date, JSON, String, Number, Math, Object, Array, Promise, Error, RegExp, Map, Set,
  };
  vm.createContext(sandbox);
  vm.runInContext('var __s = { dev: 0, songUrl: 0 };', sandbox);

  const prelude = [
    'const KUGOU_CREDENTIAL_KEY = ' + JSON.stringify(extractConst(src, 'KUGOU_CREDENTIAL_KEY')) + ';',
    'const KUGOU_TOKEN_CACHE_KEY = ' + JSON.stringify(extractConst(src, 'KUGOU_TOKEN_CACHE_KEY')) + ';',
    'const KUGOU_USER_INFO_CACHE_KEY = ' + JSON.stringify(extractConst(src, 'KUGOU_USER_INFO_CACHE_KEY')) + ';',
    'const KUGOU_VIP_LAST_STATUS_KEY = ' + JSON.stringify(extractConst(src, 'KUGOU_VIP_LAST_STATUS_KEY')) + ';',
    extractFunction(src, 'kugouCredentialNormalize'),
    extractFunction(src, 'kugouCredentialMerge'),
    extractFunction(src, 'kugouCredentialMigrate'),
    extractObjectConst(src, 'kugouCredentialStore') + ';',
    /* 启动初始化：token / userId / dfid 三行原样取自源码 */
    extractStatement(src, 'let kugouToken ='),
    extractStatement(src, 'let kugouUserId ='),
    extractStatement(src, 'let kugouDfid ='),
    extractStatement(src, 'let kugouDfidRegistrationInFlight ='),
  ].join('\n');

  const helpers = [
    'const KUGOU_API_BASE = "https://api-kugou.invalid";',
    'function getKugouAudioQuality(){return "128";}',
    'function normalizeKugouQuality(q){return q;}',
    'function getKugouQualityName(){return "HQ";}',
    'function showDynamicIslandToast(){}',
    'function classifyKugouAuthError(){return "unknown";}',
    extractFunction(src, 'ensureKugouDfid'),
    extractFunction(src, 'pickKugouPlayableUrl'),
    extractFunction(src, 'isKugouNeedRefreshDfid'),
    extractFunction(src, 'fetchKugouSongUrlByHash'),
    extractFunction(src, 'getKugouAudioUrlByHash'),
  ].join('\n');

  const stubs = [
    'wrappedFetch = async function (input) {\n' +
    '  __s.songUrl++;\n' +
    '  const mode = globalThis.__songMode || "ok";\n' +
    '  if (mode === "need_verify" && __s.songUrl === 1) return { ok: true, json: async () => ({ status: 1, error_code: 20010, error_msg: "\u672c\u6b21\u8bf7\u6c42\u9700\u8981\u9a8c\u8bc1" }) };\n' +
    '  return { ok: true, json: async () => ({ status: 1, url: "https://cdn.invalid/x.mp3" }) };\n' +
    '};',
    'wrappedFetchWithRetry = async function (input, init2) {\n' +
    '  const u = String(input && input.url ? input.url : input);\n' +
    '  if (u.indexOf("/register/dev") >= 0) {\n' +
    '    __s.dev++;\n' +
    '    if (globalThis.__devDelay) await new Promise(r => setTimeout(r, globalThis.__devDelay));\n' +
    '    return { ok: true, json: async () => ({ status: 1, data: { dfid: "DFID_" + __s.dev } }) };\n' +
    '  }\n' +
    '  return wrappedFetch(input, init2);\n' +
    '};',
  ].join('\n');

  vm.runInContext(prelude + '\n' + helpers, sandbox);
  vm.runInContext(stubs, sandbox);

  return {
    sandbox,
    setVar: (k, v) => { sandbox[k] = v; },
    dfidMem: () => vm.runInContext('String(kugouDfid || "")', sandbox),
    ensure: () => vm.runInContext('ensureKugouDfid(false)', sandbox),
    play: (h) => vm.runInContext('getKugouAudioUrlByHash(' + JSON.stringify(h || 'H1') + ')', sandbox),
    write: (p) => vm.runInContext('kugouCredentialStore.write(' + JSON.stringify(p) + ')', sandbox),
    stats: () => vm.runInContext('JSON.parse(JSON.stringify(__s))', sandbox),
    ss: () => sessionStorage._dump(),
    ls: () => localStorage._dump(),
  };
}

/* ══════════════════════════════════════════════════════════════ */

test('冷启动：localStorage 已有 dfid 时不得再请求 /register/dev', async () => {
  const ls = fakeStorage(Object.assign({}, LOGGED_IN, {
    kugouCredential: JSON.stringify({ v: 1, token: 'SEED_TOKEN', userId: '2385660761', dfid: 'DFID_PERSISTED' }),
    kugouDfid: 'DFID_PERSISTED',
  }));
  const page = makePage(ls, {});          // 新标签页/重开浏览器：sessionStorage 为空
  const dfid = await page.ensure();
  assert.strictEqual(dfid, 'DFID_PERSISTED', '应复用已持久化的 dfid');
  assert.strictEqual(page.stats().dev, 0, '已有持久化 dfid 时不应再注册设备');
});

test('dfid 注册成功后必须落盘到 localStorage（跨会话可复用）', async () => {
  const ls = fakeStorage(Object.assign({}, LOGGED_IN));
  const page = makePage(ls, {});
  const dfid = await page.ensure();
  assert.strictEqual(page.stats().dev, 1, '首次应注册一次');
  assert.strictEqual(ls.getItem('kugouDfid'), dfid, 'dfid 必须镜像到 legacy 键（localStorage）');
  const cred = JSON.parse(ls.getItem('kugouCredential') || '{}');
  assert.strictEqual(cred.dfid, dfid, 'dfid 必须写入统一凭证记录（localStorage）');
});

test('并发调用 ensureKugouDfid 只注册一次设备（单飞）', async () => {
  const ls = fakeStorage(Object.assign({}, LOGGED_IN));
  const page = makePage(ls, {});
  page.setVar('__devDelay', 250);         // 让三次调用真正重叠
  const got = await Promise.all([page.ensure(), page.ensure(), page.ensure()]);
  assert.strictEqual(page.stats().dev, 1, '三次并发只应有一次 /register/dev');
  assert.deepStrictEqual(got, ['DFID_1', 'DFID_1', 'DFID_1'], '并发调用应共享同一结果');
});

test('dfid 失效（song/url 提示需要验证）时必须刷新 dfid 并重试，不得抛 ReferenceError', async () => {
  const ls = fakeStorage(Object.assign({}, LOGGED_IN, {
    kugouCredential: JSON.stringify({ v: 1, token: 'SEED_TOKEN', userId: '2385660761', dfid: 'DFID_STALE' }),
    kugouDfid: 'DFID_STALE',
  }));
  const page = makePage(ls, { kugouDfid: 'DFID_STALE' });
  page.setVar('__songMode', 'need_verify');
  let url = '', err = null;
  try { url = await page.play('H1'); } catch (e) { err = e; }
  assert.strictEqual(err, null, '不应抛错（原实现抛 ReferenceError: MAX_DDFID_RETRIES is not defined）');
  assert.ok(url, '刷新 dfid 后应拿到可播放地址');
  assert.strictEqual(page.stats().dev, 1, '应刷新一次 dfid');
  assert.strictEqual(page.stats().songUrl, 2, '应重试一次 song/url');
});

test('凭证写入（token 续期 / VIP 更新）不得清空会话里已有的 dfid', async () => {
  const ls = fakeStorage(Object.assign({}, LOGGED_IN, {
    kugouCredential: JSON.stringify({ v: 1, token: 'SEED_TOKEN', userId: '2385660761' }),   // 记录里暂无 dfid
  }));
  const page = makePage(ls, { kugouDfid: 'DFID_IN_SESSION' });
  const before = page.ss().kugouDfid;
  assert.strictEqual(before, 'DFID_IN_SESSION');
  page.write({ token: 'SEED_TOKEN', userId: '2385660761', lastRefreshAt: Date.now() });
  assert.strictEqual(page.ss().kugouDfid, 'DFID_IN_SESSION', '空 dfid 不得覆盖 sessionStorage 里已有的值');
});

test('源码不得引用未声明的 MAX_DDFID_RETRIES（拼写回归）', () => {
  const declared = new Set([...src.matchAll(/(?:const|let|var)\s+([A-Z_]*FID_RETRIES)\s*=/g)].map((m) => m[1]));
  const referenced = new Set([...src.matchAll(/\b([A-Z_]*FID_RETRIES)\b/g)].map((m) => m[1]));
  const undeclared = [...referenced].filter((n) => !declared.has(n));
  assert.deepStrictEqual(undeclared, [], '存在未声明的重试常量：' + undeclared.join(', '));
});
