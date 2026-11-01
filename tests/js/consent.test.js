/* 协议同意门（js/consent.js）的单元测试。
 * 设计文档：docs/superpowers/specs/2026-10-06-consent-gate-design.md
 * 运行：cd Harmonia; npm run test:js
 * 依赖：零依赖。用 vm 在手写假 storage / 假 DOM 上执行真实源码，不加 jsdom。
 * 注意：consent.js 在 vm 领域里创建返回对象，其原型与宿主不同，
 * 不能用 assert.deepEqual（deepStrictEqual 比较原型），必须字段级断言。 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..', '..');
const CONSENT_SRC = fs.readFileSync(path.join(ROOT, 'js', 'consent.js'), 'utf8');

/* 假 storage：可注入 setItem 抛异常，模拟隐私模式写入失败。 */
function makeStore(opts = {}) {
  const map = Object.create(null);
  return {
    map,
    getItem: (k) => (Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null),
    setItem: (k, v) => {
      if (opts.failSet) throw new Error('QuotaExceededError (simulated)');
      map[k] = String(v);
    },
    removeItem: (k) => { delete map[k]; },
  };
}

/* 在 vm 里执行真实 consent.js，注入假 window。 */
function loadConsent(winExtra = {}) {
  const win = Object.assign({ localStorage: makeStore(), sessionStorage: makeStore() }, winExtra);
  win.window = win;
  vm.createContext(win);
  vm.runInContext(CONSENT_SRC, win, { filename: 'consent.js' });
  return { api: win.HarmoniaConsent, win };
}

/* 字段级断言：跨 vm 对象不能 deepEqual（原型不同）。 */
function assertState(r, show, reason) {
  assert.equal(r.show, show, 'show 不符');
  assert.equal(r.reason, reason, 'reason 不符');
}

/* ── resolveConsentState 纯逻辑 ── */

test('从未同意 → 弹出（no-record）', () => {
  const { api, win } = loadConsent();
  const r = api.resolveConsentState(win.localStorage, api.CONSENT_VERSION);
  assertState(r, true, 'no-record');
});

test('已同意且版本一致 → 不弹（already-agreed）', () => {
  const store = makeStore();
  store.setItem('harmoniaConsent', JSON.stringify({ agreedVersion: '2026-10-06', agreedAt: '2026-10-06T00:00:00.000Z' }));
  const { api } = loadConsent({ localStorage: store });
  const r = api.resolveConsentState(store, api.CONSENT_VERSION);
  assertState(r, false, 'already-agreed');
});

test('已同意但版本较旧 → 弹出（version-mismatch）', () => {
  const store = makeStore();
  store.setItem('harmoniaConsent', JSON.stringify({ agreedVersion: '2020-01-01', agreedAt: '2020-01-01T00:00:00.000Z' }));
  const { api } = loadConsent({ localStorage: store });
  const r = api.resolveConsentState(store, api.CONSENT_VERSION);
  assertState(r, true, 'version-mismatch');
});

test('存储值非法 JSON → 视为未同意，不抛异常', () => {
  const store = makeStore();
  store.setItem('harmoniaConsent', '{not-json');
  const { api } = loadConsent({ localStorage: store });
  const r = api.resolveConsentState(store, api.CONSENT_VERSION);
  assertState(r, true, 'no-record');
});

test('localStorage.getItem 抛异常 → 视为未同意', () => {
  const bad = { getItem: () => { throw new Error('denied'); }, setItem: () => {}, removeItem: () => {} };
  const { api } = loadConsent({ localStorage: bad });
  const r = api.resolveConsentState(bad, api.CONSENT_VERSION);
  assertState(r, true, 'no-record');
});

/* ── saveConsent 降级链 ── */

test('saveConsent 正常写入 agreedVersion 与 agreedAt', () => {
  const { api, win } = loadConsent();
  const where = api.saveConsent(win.localStorage, api.CONSENT_VERSION, '2026-10-06T12:00:00.000Z');
  assert.equal(where, 'local');
  const saved = JSON.parse(win.localStorage.map['harmoniaConsent']);
  assert.equal(saved.agreedVersion, '2026-10-06');
  assert.equal(saved.agreedAt, '2026-10-06T12:00:00.000Z');
});

test('localStorage 写入失败 → 降级 sessionStorage', () => {
  const failLocal = makeStore({ failSet: true });
  const session = makeStore();
  const { api } = loadConsent({ localStorage: failLocal, sessionStorage: session });
  const where = api.saveConsent(failLocal, api.CONSENT_VERSION, '2026-10-06T12:00:00.000Z');
  assert.equal(where, 'session');
  const saved = JSON.parse(session.map['harmoniaConsentSession']);
  assert.equal(saved.agreedVersion, '2026-10-06');
});

test('两级写入都失败 → 返回 memory，不抛异常', () => {
  const bad = { getItem: () => null, setItem: () => { throw new Error('denied'); }, removeItem: () => {} };
  const { api } = loadConsent({ localStorage: bad, sessionStorage: bad });
  const where = api.saveConsent(bad, api.CONSENT_VERSION);
  assert.equal(where, 'memory');
});

test('内存兜底闭环：memory 落点后同页 resolve 不再弹', () => {
  const bad = { getItem: () => null, setItem: () => { throw new Error('denied'); }, removeItem: () => {} };
  const { api } = loadConsent({ localStorage: bad, sessionStorage: bad });
  api.saveConsent(bad, api.CONSENT_VERSION);
  const r = api.resolveConsentState(bad, api.CONSENT_VERSION);
  assert.equal(r.show, false);
});

test('降级链闭环：session 落点后 resolve 不再弹', () => {
  const failLocal = makeStore({ failSet: true });
  const session = makeStore();
  const { api } = loadConsent({ localStorage: failLocal, sessionStorage: session });
  api.saveConsent(failLocal, api.CONSENT_VERSION);
  const r = api.resolveConsentState(failLocal, api.CONSENT_VERSION);
  assert.equal(r.show, false);
});

/* ── 静态契约（防接线回退，与 cover-scale.test.js 同款手法）── */

test('静态契约：main.html 引入 consent.css/consent.js 且 DOM 带 consentGate', () => {
  const html = fs.readFileSync(path.join(ROOT, 'main.html'), 'utf8');
  assert.match(html, /id="consentGate"/, 'main.html 缺少弹窗容器');
  assert.match(html, /css\/consent\.css\?v=\d+/, 'main.html 未引入 consent.css');
  assert.match(html, /js\/consent\.js\?v=\d+/, 'main.html 未引入 consent.js');
  assert.match(html, /我已详细阅读了用户隐私协议和用户协议，并同意以上协议/, '复选框文案不精确');
});

test('静态契约：consent.js 版本常量与设计文档一致', () => {
  assert.ok(CONSENT_SRC.includes("CONSENT_VERSION = '2026-10-06'"), 'CONSENT_VERSION 应为 2026-10-06');
});

test('静态契约：consent.js 含浏览器自举（init 必须被自调，否则弹窗永远 hidden）', () => {
  /* 防回退：init 只定义不自调的话，单测与静态契约都发现不了 —— E2E 才能发现。
     这里用源码断言把这条教训固化：init 调用必须与 document 感知守卫同在。 */
  assert.match(CONSENT_SRC, /typeof\s+global\.document\s*!==\s*'undefined'/, '缺少 document 感知守卫（单测 vm 领域会炸）');
  assert.match(CONSENT_SRC, /HarmoniaConsent\.init\(\{/, 'init 未被自调，弹窗将永远 hidden');
});

test('静态契约：consent.css 必须有 #consentGate[hidden] 守卫（否则二次访问弹出死弹窗）', () => {
  /* 根因固化：#consentGate{display:flex} 是作者样式，会覆盖 UA 的 [hidden]{display:none}。
     二次访问时 init 早退、hidden 保持 true —— 若 CSS 无此守卫，弹窗以"死"状态可见。 */
  const css = fs.readFileSync(path.join(ROOT, 'css', 'consent.css'), 'utf8');
  assert.match(css, /#consentGate\[hidden\]\s*\{[^}]*display:\s*none/, '缺少 [hidden] 守卫：作者样式 display:flex 会压过 UA 的 [hidden]');
});
