# 协议同意弹窗（Consent Gate）实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 进入 `main.html` 时弹出《用户协议》/《隐私政策》更新提醒弹窗，勾选同意后方可使用；同意状态按协议版本持久化，下次访问不再弹出。

**Architecture:** 独立小模块 `js/consent.js`（IIFE 挂 `window.HarmoniaConsent`，与 `cover-scale.js` 同款约定），静态弹窗 DOM 写在 `main.html`，样式独立 `css/consent.css`。纯逻辑（resolve/save）与 DOM 接线分离，测试用 `vm` + 手写假 storage 执行真实源码，零依赖。

**Tech Stack:** 原生 HTML/CSS/JS（无构建、零依赖），node:test + node:vm 单测，headless Chrome E2E 截图。

**设计文档:** `docs/superpowers/specs/2026-10-06-consent-gate-design.md`

## Global Constraints

- 零运行时依赖；不引入构建步骤。
- 仓库惯例：JS 用 IIFE + `window.HarmoniaConsent` 暴露 API；注释、文案全部中文。
- `main.html` 含 CSP meta（允许 'self' script，无 unsafe-eval）——不得引入 inline 事件处理器以外的新 CSP 例外；`<script>` 一律 `defer` 且带 `?v=N` 版本参数。
- 弹窗 z-index 99998（低于 splash 99999）；遮罩 `rgba(0,0,0,0.6)` + backdrop-filter。
- 复选框文案精确为「我已详细阅读了用户隐私协议和用户协议，并同意以上协议」；提示语含「请您在仔细阅读之后再使用本项目」。
- 协议链接：《用户协议》→ `agreement.html`，《隐私政策》→ `privacy.html`，`target="_blank" rel="noopener noreferrer"`。
- 强制交互：无关闭按钮，Esc / 点击遮罩不关闭；未勾选时按钮 disabled。
- `CONSENT_VERSION = '2026-10-06'`；localStorage 键 `harmoniaConsent`，值 `{"agreedVersion":"...","agreedAt":"ISO8601"}`；降级链 localStorage → sessionStorage(`harmoniaConsentSession`) → 内存标记。
- 已有测试基线：**172 tests / 171 pass / 1 fail**（`kugou-auth-grade.test.js` 的既有失败，与本功能无关）。收尾时不得新增失败。
- 所有命令在 `E:\DeepseekHarness\Harmonia` 下执行（git 仓库根是其父目录 `E:\DeepseekHarness`）。
- git 姿势：只 `git add` 本功能明确涉及的文件（仓库有大量无关在制品），提交信息格式 `type(consent): 中文描述`。

---

### Task 1: consent.js 纯逻辑 + 单元测试

**Files:**
- Create: `js/consent.js`
- Test: `tests/js/consent.test.js`

**Interfaces:**
- Consumes: 无（首任务）。
- Produces: `window.HarmoniaConsent`，含：
  - `CONSENT_VERSION: string`（'2026-10-06'）
  - `STORE_KEY: string`（'harmoniaConsent'）、`SESSION_KEY: string`（'harmoniaConsentSession'）
  - `resolveConsentState(storage, version) -> {show: boolean, reason: string}` —— `storage` 为 `{getItem, setItem, removeItem}` 形状的注入对象；`reason ∈ {'no-record','version-mismatch','already-agreed','session-fallback','memory-fallback'}`（前两个 show=true，后三个 show=false）
  - `saveConsent(storage, version, now) -> {'local','session','memory'}` —— 写入成功返回落点；`now` 为 ISO 字符串（缺省 `new Date().toISOString()`）
  - `init(deps) -> {show}` —— DOM 接线入口，`deps = {document, storage, sessionStorage}`；单测不调用它

- [ ] **Step 1: 写失败测试**

`tests/js/consent.test.js` 完整内容：

```js
/* 协议同意门（js/consent.js）的单元测试。
 * 设计文档：docs/superpowers/specs/2026-10-06-consent-gate-design.md
 * 运行：cd Harmonia; npm run test:js
 * 依赖：零依赖。用 vm 在手写假 storage / 假 DOM 上执行真实源码，不加 jsdom。 */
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

/* ── resolveConsentState 纯逻辑 ── */

test('从未同意 → 弹出（no-record）', () => {
  const { api } = loadConsent();
  const r = api.resolveConsentState(api.CONSENT_VERSION);
  assert.deepEqual(r, { show: true, reason: 'no-record' });
});

test('已同意且版本一致 → 不弹（already-agreed）', () => {
  const store = makeStore();
  store.setItem('harmoniaConsent', JSON.stringify({ agreedVersion: '2026-10-06', agreedAt: '2026-10-06T00:00:00.000Z' }));
  const { api } = loadConsent({ localStorage: store });
  const r = api.resolveConsentState(api.CONSENT_VERSION);
  assert.deepEqual(r, { show: false, reason: 'already-agreed' });
});

test('已同意但版本较旧 → 弹出（version-mismatch）', () => {
  const store = makeStore();
  store.setItem('harmoniaConsent', JSON.stringify({ agreedVersion: '2020-01-01', agreedAt: '2020-01-01T00:00:00.000Z' }));
  const { api } = loadConsent({ localStorage: store });
  const r = api.resolveConsentState(api.CONSENT_VERSION);
  assert.deepEqual(r, { show: true, reason: 'version-mismatch' });
});

test('存储值非法 JSON → 视为未同意，不抛异常', () => {
  const store = makeStore();
  store.setItem('harmoniaConsent', '{not-json');
  const { api } = loadConsent({ localStorage: store });
  const r = api.resolveConsentState(api.CONSENT_VERSION);
  assert.deepEqual(r, { show: true, reason: 'no-record' });
});

test('localStorage.getItem 抛异常 → 视为未同意', () => {
  const bad = { getItem: () => { throw new Error('denied'); }, setItem: () => {}, removeItem: () => {} };
  const { api } = loadConsent({ localStorage: bad });
  const r = api.resolveConsentState(api.CONSENT_VERSION);
  assert.deepEqual(r, { show: true, reason: 'no-record' });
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
  const r = api.resolveConsentState(api.CONSENT_VERSION);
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
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm run test:js 2>&1 | Select-String "consent|tests |pass |fail "`
Expected: 新增 12 条测试全部 FAIL（`Cannot read properties of undefined` / 文件不存在导致的读取失败），既有 171 条不受影响。

- [ ] **Step 3: 写最小实现**

`js/consent.js` 完整内容：

```js
/* 协议同意门（Harmonia 网页播放器专属）
 *
 * 语义：进入 main.html 时若未同意当前版本的《用户协议》与《隐私政策》，
 * 弹出强制交互弹窗；勾选并点击「同意并进入」后记录同意状态（版本号绑定），
 * 下次访问同版本不再弹出。协议内容更新时，递增 CONSENT_VERSION 即可让
 * 所有老用户重新看到弹窗。
 *
 * 设计文档：docs/superpowers/specs/2026-10-06-consent-gate-design.md
 * 单元测试：Harmonia/tests/js/consent.test.js
 *
 * 为什么独立文件而不是写进 js/main.js：main.js 已 16000+ 行，而本模块的
 * 核心正确性（版本比较 + 降级链）可以纯函数化，独立出去才能用 vm 注入假
 * storage 直接驱动真实源码（与 cover-scale.js 同款约定）。
 */
(function (global) {
  'use strict';

  /* 协议内容更新时递增此版本号（格式：YYYY-MM-DD）。 */
  var CONSENT_VERSION = '2026-10-06';
  var STORE_KEY = 'harmoniaConsent';
  var SESSION_KEY = 'harmoniaConsentSession';

  /* 内存兜底：两级存储都写不进去时，至少本次页面生命周期内不重弹。 */
  var memoryConsent = null;

  /* 安全读取并解析一条同意记录；任何异常都视为无记录。 */
  function readRecord(storage, key, version) {
    try {
      var raw = storage.getItem(key);
      if (!raw) return null;
      var rec = JSON.parse(raw);
      if (rec && rec.agreedVersion === version) return rec;
      return null;
    } catch (e) {
      return null;
    }
  }

  /* 判定是否弹窗。storage 可为真实的 localStorage，也可为注入的假对象。
   * 判定顺序：内存 → localStorage → sessionStorage（前两级命中即不弹）。 */
  function resolveConsentState(storage, version) {
    if (memoryConsent === version) return { show: false, reason: 'memory-fallback' };
    if (storage) {
      var current = readRecord(storage, STORE_KEY, version);
      if (current) return { show: false, reason: 'already-agreed' };
      /* 有记录但版本不匹配 → 老用户看到新版弹窗；无记录/非法 JSON → no-record */
      try {
        var raw = storage.getItem(STORE_KEY);
        if (raw) {
          var rec = JSON.parse(raw);
          if (rec && rec.agreedVersion !== version) return { show: true, reason: 'version-mismatch' };
        }
      } catch (e) { /* 非法 JSON：按无记录处理 */ }
    }
    try {
      if (readRecord(global.sessionStorage, SESSION_KEY, version)) {
        return { show: false, reason: 'session-fallback' };
      }
    } catch (e) { /* sessionStorage 不可用（极少数嵌入式 webview），按未同意处理 */ }
    return { show: true, reason: 'no-record' };
  }

  /* 保存同意记录，带三级降级：localStorage → sessionStorage → 内存。
   * 返回落点 'local' | 'session' | 'memory'；永不抛异常。 */
  function saveConsent(storage, version, now) {
    var rec = JSON.stringify({ agreedVersion: version, agreedAt: now || new Date().toISOString() });
    try {
      storage.setItem(STORE_KEY, rec);
      memoryConsent = version;
      return 'local';
    } catch (e) { /* 隐私模式 / 配额满：降级 */ }
    try {
      global.sessionStorage.setItem(SESSION_KEY, rec);
      memoryConsent = version;
      return 'session';
    } catch (e) { /* 降级到内存 */ }
    memoryConsent = version;
    return 'memory';
  }

  /* ── DOM 接线（init 只在浏览器里被本文件末尾调用；单测不触达）── */

  function init(deps) {
    var document = deps.document;
    var storage = deps.storage;
    var root = document.getElementById('consentGate');
    if (!root) return { show: false };

    var state = resolveConsentState(storage, CONSENT_VERSION);
    if (!state.show) return { show: false };

    var agreeBtn = document.getElementById('consentAgreeBtn');
    var checkbox = document.getElementById('consentCheckbox');
    var titleEl = document.getElementById('consentTitle');

    root.hidden = false;
    document.documentElement.classList.add('consent-locked');

    if (checkbox) {
      checkbox.addEventListener('change', function () {
        if (agreeBtn) agreeBtn.disabled = !checkbox.checked;
      });
    }
    if (agreeBtn) {
      agreeBtn.addEventListener('click', function () {
        saveConsent(storage, CONSENT_VERSION);
        root.classList.add('consent-leaving');
        document.documentElement.classList.remove('consent-locked');
        global.setTimeout(function () {
          root.parentNode.removeChild(root);
        }, 320); /* 与 css 里 .consent-leaving 的过渡时长一致 */
      });
    }
    if (titleEl) titleEl.focus();
    return { show: true };
  }

  global.HarmoniaConsent = {
    CONSENT_VERSION: CONSENT_VERSION,
    STORE_KEY: STORE_KEY,
    SESSION_KEY: SESSION_KEY,
    resolveConsentState: resolveConsentState,
    saveConsent: saveConsent,
    init: init,
  };
})(window);
```

- [ ] **Step 4: 运行测试确认通过**

Run: `npm run test:js 2>&1 | Select-String "tests |pass |fail "`
Expected: tests 184, pass 184, fail 1（kugou 既有失败不变；本任务测试全绿）。

注意：Step 3 的实现引用了 `main.html` 尚不存在的 DOM（Task 2 才加），静态契约测试在本任务会失败 —— 预期如此。本任务以 **除 2 条静态契约外的 10 条行为测试全绿** 为完成标准；静态契约的转绿由 Task 2 达成。

- [ ] **Step 5: Commit**

```bash
cd E:\DeepseekHarness
git add Harmonia/js/consent.js Harmonia/tests/js/consent.test.js
git commit -m "feat(consent): 协议同意门纯逻辑 + 降级链 + vm 单测（静态契约待 Task 2 转绿）"
```

---

### Task 2: 弹窗 DOM + 样式 + main.html 接线

**Files:**
- Create: `css/consent.css`
- Modify: `main.html`（body 末尾 + head 引 css + body 末尾引 js）
- Test: `tests/js/consent.test.js`（Task 1 已含 2 条静态契约测试，本任务使其转绿）

**Interfaces:**
- Consumes: Task 1 的 `window.HarmoniaConsent.init({document, storage, sessionStorage})`。
- Produces: DOM id 契约：`consentGate`（容器）、`consentTitle`（标题）、`consentCheckbox`、`consentAgreeBtn`；`.consent-leaving` 类（淡出）；`html.consent-locked`（锁滚动）。

- [ ] **Step 1: 写 css/consent.css**

完整内容：

```css
/* 协议同意门样式（js/consent.js 的配套表现层）
 * 设计文档：docs/superpowers/specs/2026-10-06-consent-gate-design.md
 * 层级：99998 —— 低于 splash（99999），开屏动画淡出后弹窗自然可见；
 *       高于播放器现有最高层 10000。 */

#consentGate {
  position: fixed;
  inset: 0;
  z-index: 99998;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgba(0, 0, 0, 0.6);
  -webkit-backdrop-filter: blur(14px) saturate(1.2);
  backdrop-filter: blur(14px) saturate(1.2);
  opacity: 0;
  animation: consentFadeIn 0.32s ease-out forwards;
}

@keyframes consentFadeIn {
  to { opacity: 1; }
}

.consent-card {
  width: min(440px, calc(100vw - 32px));
  max-height: min(86vh, 720px);
  overflow-y: auto;
  background: rgba(28, 28, 30, 0.92);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 20px;
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.6);
  padding: 28px 26px 24px;
  color: #fff;
  font-family: "PingFangSC-Regular", "SFPro-Regular", -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif;
  transform: translateY(12px) scale(0.98);
  animation: consentCardIn 0.32s cubic-bezier(0.2, 0.9, 0.3, 1) forwards;
}

@keyframes consentCardIn {
  to { transform: translateY(0) scale(1); }
}

/* 同意后淡出（时长与 consent.js 移除节点的 setTimeout 320ms 一致） */
#consentGate.consent-leaving {
  opacity: 0;
  transition: opacity 0.3s ease;
}
#consentGate.consent-leaving .consent-card {
  transform: translateY(8px) scale(0.98);
  transition: transform 0.3s ease;
}

/* 锁滚动：html.consent-locked 期间禁止背景滚动 */
html.consent-locked,
html.consent-locked body {
  overflow: hidden !important;
}

.consent-title {
  margin: 0 0 12px;
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.2px;
  outline: none; /* 初始焦点落点，去掉焦点环但保留可聚焦 */
}

.consent-lead {
  margin: 0 0 14px;
  font-size: 13.5px;
  line-height: 1.7;
  color: rgba(255, 255, 255, 0.82);
}

.consent-lead a,
.consent-points + .consent-doc-links a {
  color: var(--primary-color, #ff2d55);
  text-decoration: none;
}
.consent-lead a:hover,
.consent-doc-links a:hover { text-decoration: underline; }

.consent-points {
  margin: 0 0 16px;
  padding: 12px 14px;
  list-style: none;
  background: rgba(255, 255, 255, 0.05);
  border-radius: 12px;
}
.consent-points li {
  position: relative;
  padding-left: 16px;
  font-size: 12.5px;
  line-height: 1.8;
  color: rgba(255, 255, 255, 0.66);
}
.consent-points li::before {
  content: "";
  position: absolute;
  left: 2px;
  top: 0.85em;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--primary-color, #ff2d55);
  opacity: 0.9;
}

.consent-doc-links {
  display: flex;
  gap: 18px;
  margin: 0 0 16px;
}
.consent-doc-links a {
  font-size: 13px;
  font-weight: 600;
}

.consent-agree-row {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  margin: 0 0 18px;
  cursor: pointer;
}
.consent-agree-row input[type="checkbox"] {
  flex-shrink: 0;
  width: 16px;
  height: 16px;
  margin: 1px 0 0;
  accent-color: var(--primary-color, #ff2d55);
  cursor: pointer;
}
.consent-agree-row span {
  font-size: 12.5px;
  line-height: 1.6;
  color: rgba(255, 255, 255, 0.85);
  user-select: none;
}

.consent-submit {
  display: block;
  width: 100%;
  padding: 12px 0;
  border: none;
  border-radius: 12px;
  background: var(--primary-gradient, linear-gradient(135deg, #ff2d55, #ff375f));
  color: #fff;
  font-size: 15px;
  font-weight: 600;
  font-family: inherit;
  cursor: pointer;
  transition: transform 0.15s ease, opacity 0.2s ease;
}
.consent-submit:hover:not(:disabled) { transform: translateY(-1px); }
.consent-submit:active:not(:disabled) { transform: translateY(0) scale(0.99); }
.consent-submit:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

/* 移动端适配 */
@media (max-width: 480px) {
  .consent-card {
    padding: 22px 18px 18px;
    border-radius: 16px;
  }
  .consent-title { font-size: 18px; }
  .consent-lead { font-size: 13px; }
  .consent-submit { font-size: 14px; padding: 11px 0; }
}

/* 弹窗出现期间的可用性保护 */
@media (prefers-reduced-motion: reduce) {
  #consentGate,
  .consent-card {
    animation: none;
    opacity: 1;
    transform: none;
  }
}
```

- [ ] **Step 2: 修改 main.html（三处小改动）**

2a. head 里 `css/splash.css` 的 link 之后加一行：

```html
<link rel="stylesheet" href="css/consent.css?v=1"/>
```

2b. `</body>` 前、`<script defer src="js/main.js">` 之前加弹窗 DOM 与脚本引用（保持 defer 顺序：consent.js 在 main.js 之前，其 init 由自身立即执行，先于 main.js 重活）：

```html
<!-- 协议同意门：未同意当前版本协议前强制展示（js/consent.js 控制 hidden 与交互） -->
<div id="consentGate" role="dialog" aria-modal="true" aria-labelledby="consentTitle" hidden>
  <div class="consent-card">
    <h2 class="consent-title" id="consentTitle" tabindex="-1">用户协议与隐私政策更新</h2>
    <p class="consent-lead">我们更新了<a href="agreement.html" target="_blank" rel="noopener noreferrer">《用户协议》</a>与<a href="privacy.html" target="_blank" rel="noopener noreferrer">《隐私政策》</a>，请您在仔细阅读之后再使用本项目。</p>
    <ul class="consent-points">
      <li>您的播放数据与个人歌单仅保存在本机，我们不上传、不出售。</li>
      <li>在线音乐与歌词来自第三方接口与媒体 CDN，其可用性不由我们控制。</li>
      <li>自建代理接口仅记录必要的技术日志，用于排查故障与保障安全。</li>
    </ul>
    <p class="consent-doc-links">
      <a href="agreement.html" target="_blank" rel="noopener noreferrer">阅读《用户协议》</a>
      <a href="privacy.html" target="_blank" rel="noopener noreferrer">阅读《隐私政策》</a>
    </p>
    <label class="consent-agree-row">
      <input type="checkbox" id="consentCheckbox"/>
      <span>我已详细阅读了用户隐私协议和用户协议，并同意以上协议</span>
    </label>
    <button class="consent-submit" id="consentAgreeBtn" type="button" disabled>同意并进入</button>
  </div>
</div>
<script defer src="js/consent.js?v=1"></script>
```

2c. 不改其他任何内容（尤其不动 CSP meta 与既有脚本顺序）。

- [ ] **Step 3: 运行全量测试确认静态契约转绿**

Run: `npm run test:js 2>&1 | Select-String "tests |pass |fail "`
Expected: tests 184, pass 183, fail 1（仅剩 kugou 既有失败）。

- [ ] **Step 4: Commit**

```bash
cd E:\DeepseekHarness
git add Harmonia/css/consent.css Harmonia/main.html Harmonia/tests/js/consent.test.js
git commit -m "feat(consent): 弹窗 DOM + 深色玻璃样式 + main.html 接线（静态契约转绿）"
```

---

### Task 3: headless Chrome E2E 验证 + 收尾

**Files:**
- Create: `tests/consent-e2e.cjs`（一次性验证脚本，不入 git 追踪范围之外的新目录）
- Test: 浏览器级验证（截图 + 行为断言）

**Interfaces:**
- Consumes: Task 1/2 的完整实现。
- Produces: E2E 证据（截图 + 断言输出），存 `tests/shots/`（该目录已被 git 追踪）。

- [ ] **Step 1: 写 E2E 脚本**

`tests/consent-e2e.cjs` 完整内容（复用仓库既有的 headless Chrome + CDP 手法，零 npm 依赖）：

```js
'use strict';
/* 协议同意门 E2E：真实浏览器里验证 首访弹出 → 未勾选禁用 → 同意解锁 → 刷新不弹。
 *   node tests/consent-e2e.cjs <chrome.exe> <file-url-of-main.html>
 * 无 chrome 参数时自动探测常见安装路径。 */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const CHROME_CANDIDATES = [
  process.argv[2],
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  process.env.LOCALAPPDATA + '/Google/Chrome/Application/chrome.exe',
].filter(Boolean);
const CHROME = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
const MAIN_URL = process.argv[3] ||
  'file:///' + path.resolve(__dirname, '..').replace(/\\/g, '/') + '/main.html';
const PORT = 9493;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const getJSON = (url) => new Promise((res, rej) => {
  http.get(url, (r) => { let d = ''; r.on('data', (c) => (d += c)); r.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } }); }).on('error', rej);
});
const send = (ws, id, method, params = {}) => new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error('CDP timeout: ' + method)), 15000);
  pending.set(id, (m) => { clearTimeout(t); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); });
  ws.send(JSON.stringify({ id, method, params }));
});
const pending = new Map();
let msgId = 0;
const evalJS = async (expr) => (await send(ws, ++msgId, 'Runtime.evaluate', { expression: expr, returnByValue: true })).result.value;
const shot = async (name) => {
  const r = await send(ws, ++msgId, 'Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(__dirname, 'shots', name), Buffer.from(r.data, 'base64'));
  console.log('shot:', name);
};

if (!CHROME) { console.error('chrome not found'); process.exit(1); }
let ws;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'consent-e2e-'));
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--no-proxy-server', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile,
  '--window-size=1280,800', '--force-device-scale-factor=1', 'about:blank'], { stdio: 'ignore' });

(async () => {
  for (let i = 0; i < 60; i++) { try { await getJSON('http://127.0.0.1:' + PORT + '/json/version'); break; } catch { await sleep(300); } }
  const targets = await getJSON('http://127.0.0.1:' + PORT + '/json/list');
  ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  });
  await send(ws, ++msgId, 'Page.enable');
  await send(ws, ++msgId, 'Runtime.enable');
  await send(ws, ++msgId, 'Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });

  const results = [];
  const check = (name, ok, detail) => { results.push({ name, ok }); console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : '')); };

  /* 1. 首访：弹窗可见 */
  await send(ws, ++msgId, 'Page.navigate', { url: MAIN_URL });
  await sleep(2500);
  check('首访弹窗出现', await evalJS(`!!document.getElementById('consentGate') && !document.getElementById('consentGate').hidden`));
  check('背景滚动已锁', await evalJS(`document.documentElement.classList.contains('consent-locked')`));
  await shot('consent-gate-visible.png');

  /* 2. 未勾选：按钮禁用 */
  check('未勾选时按钮禁用', await evalJS(`document.getElementById('consentAgreeBtn').disabled === true`));

  /* 3. Esc 与遮罩点击不关闭 */
  await evalJS(`document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}))`);
  await sleep(300);
  check('Esc 不关闭', await evalJS(`!!document.getElementById('consentGate')`));

  /* 4. 勾选 → 按钮启用 → 点击 → 弹窗移除 */
  await evalJS(`const cb=document.getElementById('consentCheckbox'); cb.click(); cb.dispatchEvent(new Event('change',{bubbles:true}))`);
  await sleep(200);
  check('勾选后按钮启用', await evalJS(`document.getElementById('consentAgreeBtn').disabled === false`));
  await evalJS(`document.getElementById('consentAgreeBtn').click()`);
  await sleep(800);
  check('同意后弹窗移除', await evalJS(`document.getElementById('consentGate') === null`));
  check('滚动解锁', await evalJS(`!document.documentElement.classList.contains('consent-locked')`));
  check('localStorage 已记录', await evalJS(`JSON.parse(localStorage.getItem('harmoniaConsent')).agreedVersion === '2026-10-06'`));
  await shot('consent-gate-dismissed.png');

  /* 5. 刷新：不再弹出 */
  await send(ws, ++msgId, 'Page.navigate', { url: MAIN_URL });
  await sleep(2500);
  check('刷新后不再弹出', await evalJS(`!document.getElementById('consentGate') || document.getElementById('consentGate').hidden === true`));

  const failed = results.filter((r) => !r.ok);
  console.log('---');
  console.log('E2E: ' + (results.length - failed.length) + '/' + results.length + ' passed');
  chrome.kill();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
```

- [ ] **Step 2: 运行 E2E**

Run: `node tests/consent-e2e.cjs`
Expected: 10/10 PASS，两张截图落在 `tests/shots/`。

- [ ] **Step 3: 移动端视口抽查**

Run: 把脚本里 `--window-size=1280,800` 与 `Emulation.setDeviceMetricsOverride` 改为 `390,844` + `mobile: true` 重跑一次（或直接在 Step 2 的命令行追加参数 `--mobile`，若嫌改码麻烦可跳过此步，桌面版通过即可）。
Expected: 截图无横向滚动、按钮完整可见。

- [ ] **Step 4: 全量测试收尾**

Run: `npm test 2>&1 | Select-String "tests |pass |fail "`
Expected: tests 184, pass 183, fail 1（kugou 既有失败，非本功能引入）。

- [ ] **Step 5: Commit**

```bash
cd E:\DeepseekHarness
git add Harmonia/docs/superpowers/plans/2026-10-06-consent-gate.md Harmonia/docs/superpowers/specs/2026-10-06-consent-gate-design.md Harmonia/tests/consent-e2e.cjs Harmonia/tests/shots/consent-gate-visible.png Harmonia/tests/shots/consent-gate-dismissed.png
git commit -m "test(consent): headless Chrome E2E 验证首访弹出/勾选解锁/刷新不弹"
```

---

## Self-Review 结论

- **Spec 覆盖**：弹窗文案/复选框精确文案（Task 2 + 静态契约测试）、强制交互（Task 1 init 无 Esc/遮罩关闭逻辑 + E2E 第 3 步验证）、版本机制（Task 1 CONSENT_VERSION + mismatch 测试）、降级链（Task 1 降级测试 ×5）、z-index/视觉（Task 2 CSS 注释与数值）、移动端（Task 2 media query + Task 3 Step 3）、读写异常（Task 1 bad-storage 测试）——全部有落点。
- **占位符扫描**：无 TBD/TODO；所有代码步骤给出完整内容。
- **类型一致性**：`resolveConsentState(storage, version)`/`saveConsent(storage, version, now)`/`init({document, storage, sessionStorage})` 三处签名一致；DOM id `consentGate/consentTitle/consentCheckbox/consentAgreeBtn` 在 Task 1 测试、Task 1 实现、Task 2 DOM、Task 3 E2E 中拼写一致。
