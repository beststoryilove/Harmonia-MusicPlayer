/* ================================================================
   Harmonia · 统一窗口（模态）生命周期控制器
   ================================================================
   职责（纯状态机，不含任何 UI 样式）：
     - 打开/关闭已注册的模态窗口，维护「同组互斥」的窗口栈
     - 统一 body 滚动锁（body.dialog-open）、bodyClass 交接、aria-* 同步
     - 打开时把焦点送进面板、关闭时把焦点还给触发器
     - 提供 trapFocus(event) 供 main.js 的**唯一**全局键盘监听调用
     - 独立维护 --dialog-viewport-height（visualViewport 信号）

   键盘职责边界（重要，别改）：
     本控制器**不注册任何 document/window 的 keydown / keyup 监听**。
     Tab / Esc 由 main.js 的唯一全局键盘监听统一调度，再转发给
     trapFocus() / closeTopmost()。若控制器自己也监听 document，
     defer 顺序下它会先注册，一次按键会被两个监听同时处理 →
     典型症状是「按一次 Esc 关了两层」。

   焦点规则（重要，别改）：
     - 焦点永远不进「已关闭」的窗口内部（既不作为触发器，也不作为恢复落点）；
     - 焦点落在面板内但不在 Tab 序列里（例如 tabindex="-1" 的标题）时，
       焦点陷阱**不得失效**，必须继续把 Tab 留在对话框里；
     - hidden / disabled / 无布局盒 / tabIndex<0 的元素既不在 Tab 序列里，
       也不再是焦点落点。

   异常隔离（重要，别改）：
     onOpen / onClose / canTrapFocus / shouldHandleEscape / initialFocus /
     fallbackFocus 都是业务提供的回调，抛错一律隔离（console.error），
     绝不把异常抛给调用方（Task 3 的全局键盘调度器会被一次异常打断）。

   本文件不读取 main.js 的任何变量、不依赖任何业务模块 → 双源零漂移。
   双源：Harmonia/js/dialog-manager.js 与 网页源码/js/dialog-manager.js
   必须逐字节一致（行尾归一化后比较）。
   ================================================================ */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.HarmoniaDialogManager = api;
})(typeof window !== 'undefined' ? window : null, function (root) {
  'use strict';

  /* ── 常量 ── */
  /* 可聚焦白名单：与测试替身共用同一份字面量，避免出现两份「真相」。 */
  const FOCUSABLE_SELECTOR = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';
  const SCROLL_LOCK_CLASS = 'dialog-open';
  const ACTIVE_CLASS = 'active';
  const VIEWPORT_VAR = '--dialog-viewport-height';

  /* ── 状态 ── */
  const records = new Map();        /* id → record */
  const openStack = [];             /* 已打开窗口，栈顶是最后打开的 */
  const lockedGroups = new Set();   /* 当前持有滚动锁的分组（每组至多一个窗口） */

  /* ── 小工具 ── */
  function noop() {}
  function alwaysTrue() { return true; }

  function getDocument() {
    if (root && root.document) return root.document;
    if (typeof document !== 'undefined') return document;
    return null;
  }

  function getBody() {
    const doc = getDocument();
    return doc ? doc.body : null;
  }

  function reportError(err) {
    try {
      if (typeof console !== 'undefined' && console && typeof console.error === 'function') {
        console.error('[HarmoniaDialogManager]', err);
      }
    } catch (ignored) { /* 日志本身失败不能影响窗口状态 */ }
  }

  /** 业务回调隔离：回调抛错不能让窗口卡在中间状态。 */
  function invoke(fn, payload) {
    if (typeof fn !== 'function') return;
    try {
      fn(payload);
    } catch (err) {
      reportError(err);
    }
  }

  /**
   * 业务谓词隔离：canTrapFocus / shouldHandleEscape 抛错时，
   * 异常绝不能冒给调用方 —— Task 3 的全局键盘调度器会被一次异常打断，
   * 后面的按键就全丢了。异常时回落到控制器自己的默认值（true）并 console.error：
   *   - shouldHandleEscape → true：当前窗口仍然可以被 Esc 关掉；
   *   - canTrapFocus      → true：焦点陷阱仍然生效（模态框的焦点不能逃出去）。
   * 两者都等价于「业务没提供回调」时的内置默认值，语义不会突变。
   */
  function safePredicate(fn, fallback) {
    if (typeof fn !== 'function') return fallback;
    try {
      return !!fn();
    } catch (err) {
      reportError(err);
      return fallback;
    }
  }

  /** 元素或返回元素的函数 → 元素；取不到一律 null（绝不抛错）。 */
  function resolveElement(value) {
    if (!value) return null;
    if (typeof value === 'function') {
      try {
        return value() || null;
      } catch (err) {
        reportError(err);
        return null;
      }
    }
    return value;
  }

  function normalizeBodyClass(value) {
    if (!value) return [];
    if (Array.isArray(value)) {
      return value.filter((c) => typeof c === 'string' && c);
    }
    if (typeof value === 'string') {
      return value.split(/\s+/).filter(Boolean);
    }
    return [];
  }

  /** 目标是否「可聚焦且可见」：hidden / disabled / 没有布局盒的元素都跳过。 */
  function isVisibleTarget(el) {
    if (!el) return false;
    if (el.hidden) return false;
    if (el.disabled) return false;
    if (typeof el.getClientRects !== 'function') return false;
    return el.getClientRects().length > 0;
  }

  /** 面板内真正可 Tab 到的元素：跳过 hidden、disabled、tabIndex<0、无布局盒。 */
  function focusableElements(panel) {
    if (!panel || typeof panel.querySelectorAll !== 'function') return [];
    const list = panel.querySelectorAll(FOCUSABLE_SELECTOR) || [];
    return Array.prototype.filter.call(list, (el) =>
      !el.hidden && !el.disabled && el.tabIndex >= 0 &&
      typeof el.getClientRects === 'function' && el.getClientRects().length > 0);
  }

  /* ── 记录（record）── */
  function createRecord(id, options) {
    const opts = options || {};
    const overlayOption = opts.overlay || null;
    const panelOption = opts.panel || null;
    /* 压根没给 overlay / panel → 无法管理，直接放弃注册（返回 null，不抛错）。
       函数形式允许「延迟求值」（注册时元素还不存在），这里不判死。 */
    if (!overlayOption || !panelOption) return null;
    const record = {
      id: id,
      open: false,
      trigger: null,
      overlayOption: overlayOption,
      panelOption: panelOption,
      overlay: null,
      panel: null,
      group: (typeof opts.group === 'string' && opts.group) ? opts.group : 'main',
      bodyClass: normalizeBodyClass(opts.bodyClass),
      initialFocus: opts.initialFocus || null,
      fallbackFocus: opts.fallbackFocus || null,
      onOpen: typeof opts.onOpen === 'function' ? opts.onOpen : noop,
      onClose: typeof opts.onClose === 'function' ? opts.onClose : noop,
      canTrapFocus: typeof opts.canTrapFocus === 'function' ? opts.canTrapFocus : alwaysTrue,
      shouldHandleEscape: typeof opts.shouldHandleEscape === 'function' ? opts.shouldHandleEscape : alwaysTrue,
      unbind: noop
    };
    /* 立即解析一次：元素形式当场可用；函数形式此刻取不到就留到 open() 时再解析。 */
    resolveRecordElements(record);
    return record;
  }

  /**
   * 解析（并按需重新解析）overlay / panel。
   * 简报允许 overlay / panel 写成「返回元素的函数」：函数形式必须在**每次 open 时**
   * 重新求值，否则注册时元素还不存在就永远打不开（Task 1 修复轮次 Minor 8）。
   */
  function resolveRecordElements(record) {
    const overlay = resolveElement(record.overlayOption);
    const panel = resolveElement(record.panelOption);
    if (!overlay || !panel) return false;
    if (record.overlay !== overlay) {
      /* 遮罩换了 → 解绑旧的，把 click 监听挂到新的上面。 */
      if (typeof record.unbind === 'function') record.unbind();
      record.overlay = overlay;
      record.unbind = bindOverlay(record);
    }
    record.panel = panel;
    return true;
  }

  /* ── body class / 滚动锁 ── */
  function addBodyClasses(record) {
    const body = getBody();
    if (!body || !body.classList) return;
    for (const cls of record.bodyClass) body.classList.add(cls);
  }

  function removeBodyClasses(record) {
    const body = getBody();
    if (!body || !body.classList) return;
    for (const cls of record.bodyClass) {
      /* 另一个仍然打开的窗口也在用同一个类 → 不能摘（否则它的样式被误伤）。
         record 此时已从 openStack 摘掉，所以只需看剩下的窗口。 */
      let shared = false;
      for (const r of openStack) {
        if (r !== record && r.bodyClass.indexOf(cls) > -1) { shared = true; break; }
      }
      if (shared) continue;
      body.classList.remove(cls);
    }
  }

  /**
   * 获取滚动锁。
   * 同一分组同时只允许一个窗口持锁：互斥切换时旧窗口被「不释放锁」地关掉，
   * 锁直接移交给新窗口（分组数不变），否则 body.dialog-open 会在 0→1→0 之间抖动。
   */
  function acquireScrollLock(record) {
    if (lockedGroups.has(record.group)) return;   /* 同组锁移交，分组数不变 */
    lockedGroups.add(record.group);
    if (lockedGroups.size === 1) {
      const body = getBody();
      if (body && body.classList) body.classList.add(SCROLL_LOCK_CLASS);
    }
  }

  function releaseScrollLock(record) {
    if (!lockedGroups.has(record.group)) return;
    /* 同组仍有已打开窗口在（理论上互斥后不会，但注销与关闭可能交错）→ 锁不释放。 */
    for (const r of openStack) {
      if (r !== record && r.group === record.group) return;
    }
    lockedGroups.delete(record.group);
    if (lockedGroups.size === 0) {
      const body = getBody();
      if (body && body.classList) body.classList.remove(SCROLL_LOCK_CLASS);
    }
  }

  /* ── 焦点 ── */
  function applyInitialFocus(record) {
    const initial = resolveElement(record.initialFocus);
    if (initial && isVisibleTarget(initial)) {
      initial.focus();
      return;
    }
    const list = focusableElements(record.panel);
    if (list.length) {
      list[0].focus();
      return;
    }
    /* 面板本身 tabindex="-1" → 只能程序化聚焦，用于朗读标题。 */
    if (record.panel && typeof record.panel.focus === 'function' && isVisibleTarget(record.panel)) {
      record.panel.focus();
    }
  }

  /** node 是否在 parent 内部（含 parent 自身）。 */
  function containsNode(parent, node) {
    if (!parent || !node) return false;
    if (parent === node) return true;
    if (typeof parent.contains === 'function') return parent.contains(node);
    return false;
  }

  /**
   * 元素是否落在某个**已关闭**窗口（exceptRecord 除外）的面板内部。
   * 焦点绝不能被送进已关闭的面板：那等于把用户丢进死区。
   * exceptRecord = 正在关闭的那个窗口：它自己的面板（以及标题等内部元素）
   * 仍然可以是 fallbackFocus 的落点，否则「触发器不可用 → 回退标题」就废了。
   */
  function isInClosedPanel(el, exceptRecord) {
    if (!el) return false;
    for (const r of records.values()) {
      if (r === exceptRecord) continue;
      if (r.open) continue;
      if (!r.panel) continue;
      if (containsNode(r.panel, el)) return true;
    }
    return false;
  }

  /**
   * 关闭后恢复焦点：触发器 → fallbackFocus → body。
   * 绝不聚焦刚关闭的面板本身，也绝不聚焦**别的**已关闭窗口内部。
   *
   * 排除「正在关闭的这个窗口」时必须用 contains 而不是对象相等：
   * 面板关闭态在真实浏览器里是 visibility:hidden，其后代**仍有 client rects**，
   * 可见性判断挡不住它们；对象相等也只挡得住 panel 本身、挡不住它的后代。
   */
  function restoreFocus(record) {
    const doc = getDocument();
    if (!doc) return;
    const candidates = [record.trigger, resolveElement(record.fallbackFocus)];
    for (const el of candidates) {
      if (!el) continue;
      /* 正在关闭的这个窗口：面板 / 遮罩**内部**（含后代）一律跳过。 */
      if (containsNode(record.panel, el) || containsNode(record.overlay, el)) continue;
      if (isInClosedPanel(el, record)) continue;   /* 已关闭窗口内部 → 死区，不作为焦点落点 */
      if (isVisibleTarget(el)) {
        el.focus();
        return;
      }
    }
    if (doc.body && typeof doc.body.focus === 'function') doc.body.focus();
  }

  /** 焦点是否落在某个窗口内部（含其面板与遮罩）。 */
  function isFocusInside(record) {
    const doc = getDocument();
    const active = doc ? doc.activeElement : null;
    if (!active) return false;
    if (active === record.panel || active === record.overlay) return true;
    if (record.panel && typeof record.panel.contains === 'function') {
      return record.panel.contains(active);
    }
    return false;
  }

  /**
   * 焦点目标是否落在面板内部、并且本身是一个「可以被程序化聚焦」的可见元素。
   * 例如 tabindex="-1" 的标题：它不在 Tab 序列里，但仍是合法的焦点目标。
   * hidden / disabled / 无布局盒的元素不算。
   */
  function isFocusTargetInside(record, el) {
    if (!el) return false;
    if (el === record.overlay) return false;
    if (!record.panel || typeof record.panel.contains !== 'function') return false;
    if (!record.panel.contains(el)) return false;
    return isVisibleTarget(el);
  }

  /**
   * Tab 循环：只在栈顶窗口的面板内绕圈。
   * - 焦点在可 Tab 序列里 → 按方向推进（首尾相接）；
   * - 焦点在面板内但不在 Tab 序列里（例如 tabindex="-1" 的标题）→
   *   **不能放弃陷阱**（否则浏览器默认 Tab 会把焦点送出对话框），
   *   改成推进到列表首 / 尾（Shift+Tab 反向）；
   * - 焦点在白名单之外（例如外部搜索框）→ 不拉回，交还外部功能。
   */
  function cycleFocus(record, event) {
    const list = focusableElements(record.panel);
    if (!list.length) return false;
    const doc = getDocument();
    const active = doc ? doc.activeElement : null;
    const offset = event.shiftKey ? -1 : 1;
    let next = null;
    const idx = list.indexOf(active);
    if (idx > -1) {
      next = list[(idx + offset + list.length) % list.length];
    } else if (isFocusTargetInside(record, active)) {
      next = offset > 0 ? list[0] : list[list.length - 1];
    } else {
      return false;
    }
    if (!next) return false;
    next.focus();
    if (typeof event.preventDefault === 'function') event.preventDefault();
    return true;
  }

  /* ── 遮罩绑定 ── */
  /**
   * 只处理「点到遮罩本身」的点击（点面板内部不算）。
   * 键盘不在这里处理：Tab/Esc 统一交给 main.js 的全局监听。
   */
  function bindOverlay(record) {
    const overlay = record.overlay;
    if (!overlay || typeof overlay.addEventListener !== 'function') return noop;
    const onClick = function (event) {
      if (!event || event.target !== overlay) return;
      closeRecord(record, 'overlay', { restoreFocus: true, releaseScroll: true });
    };
    overlay.addEventListener('click', onClick);
    return function () {
      if (typeof overlay.removeEventListener === 'function') {
        overlay.removeEventListener('click', onClick);
      }
    };
  }

  /* ── 打开 / 关闭 ── */

  /** 触发器 aria-expanded 同步：<body> 不是合法的 aria-expanded 宿主，跳过。 */
  function setTriggerExpanded(trigger, value) {
    if (!trigger || typeof trigger.setAttribute !== 'function') return;
    const body = getBody();
    if (body && trigger === body) return;
    trigger.setAttribute('aria-expanded', value);
  }

  function activate(record, trigger) {
    const doc = getDocument();
    record.open = true;
    let resolvedTrigger = trigger || (doc ? doc.activeElement : null) || null;
    if (!trigger && resolvedTrigger && isInClosedPanel(resolvedTrigger, record)) {
      /* 焦点还留在某个**已关闭**窗口（例如刚被互斥关掉的 peer）的面板里
         → 不能拿它当触发器，否则关闭本窗口时焦点会被送回那个已经关掉的窗口。 */
      resolvedTrigger = null;
    }
    record.trigger = resolvedTrigger;
    openStack.push(record);

    if (record.overlay.classList) record.overlay.classList.add(ACTIVE_CLASS);
    if (typeof record.overlay.removeAttribute === 'function') {
      record.overlay.removeAttribute('aria-hidden');
    }
    addBodyClasses(record);
    setTriggerExpanded(record.trigger, 'true');
    acquireScrollLock(record);
    applyInitialFocus(record);
    invoke(record.onOpen, { id: record.id, reason: 'open' });
  }

  function closeRecord(record, reason, opts) {
    if (!record || !record.open) return false;
    const conf = opts || {};
    record.open = false;
    const idx = openStack.indexOf(record);
    if (idx > -1) openStack.splice(idx, 1);

    if (record.overlay.classList) record.overlay.classList.remove(ACTIVE_CLASS);
    if (typeof record.overlay.setAttribute === 'function') {
      record.overlay.setAttribute('aria-hidden', 'true');
    }
    removeBodyClasses(record);
    setTriggerExpanded(record.trigger, 'false');
    if (conf.releaseScroll) releaseScrollLock(record);
    if (conf.restoreFocus) {
      if (openStack.length === 0) {
        /* 最后一个窗口关闭 → 焦点还给触发器（不可见则回退 fallbackFocus / body）。 */
        restoreFocus(record);
      } else if (isFocusInside(record)) {
        /* 下面还有窗口：焦点不能留在刚关闭的窗口里（会落在隐藏元素上），
           改送回新的栈顶窗口。 */
        applyInitialFocus(openStack[openStack.length - 1]);
      }
    }
    invoke(record.onClose, { id: record.id, reason: reason });
    return true;
  }

  /** 同组互斥：关掉同组的其它已打开窗口，但不还焦点、不放滚动锁（避免抖动）。 */
  function closePeers(record) {
    const peers = openStack.filter((r) => r !== record && r.group === record.group);
    for (const peer of peers) {
      closeRecord(peer, 'exclusive', { restoreFocus: false, releaseScroll: false });
    }
  }

  /* ── 公共 API ── */
  function register(id, options) {
    const previous = records.get(id);
    if (previous) {
      /* 换配置前先把旧窗口正常关掉：否则滚动锁与窗口栈会漏。 */
      closeRecord(previous, 'replaced', { restoreFocus: true, releaseScroll: true });
      previous.unbind();
    }
    const record = createRecord(id, options);
    if (!record) {
      /* 配置无效（缺 overlay/panel）→ 该 id 视为未注册，
         否则旧记录会留在表里被 open() 捡起来打开一个已解绑的窗口。 */
      records.delete(id);
      return function () {};
    }
    records.set(id, record);
    return function () { unregister(id, record); };
  }

  function unregister(id, record) {
    if (records.get(id) !== record) return;
    closeRecord(record, 'unregister', { restoreFocus: true, releaseScroll: true });
    record.unbind();
    records.delete(id);
  }

  function open(id, trigger) {
    const record = records.get(id);
    if (!record) return false;
    /* overlay / panel 用函数形式时每次 open 重新求值：元素还没出现就打不开。 */
    if (!record.open && !resolveRecordElements(record)) return false;
    closePeers(record);
    if (record.open) return true;
    activate(record, trigger);
    return true;
  }

  function close(id, reason) {
    return closeRecord(records.get(id), reason || 'programmatic', {
      restoreFocus: true, releaseScroll: true
    });
  }

  function closeTopmost(reason) {
    const record = openStack[openStack.length - 1];
    if (!record) return false;
    if (!safePredicate(record.shouldHandleEscape, true)) return false;
    return closeRecord(record, reason || 'escape', {
      restoreFocus: true, releaseScroll: true
    });
  }

  function isOpen(id) {
    const r = records.get(id);
    return !!(r && r.open);
  }

  function trapFocus(event) {
    const record = openStack[openStack.length - 1];
    if (!record || !event || event.key !== 'Tab') return false;
    if (!safePredicate(record.canTrapFocus, true)) return false;
    return cycleFocus(record, event);
  }

  /* ── --dialog-viewport-height ──
     由控制器独立管理：双源 main.js 一侧可能缺少 visualViewport 同步函数，
     这里统一写一次，避免两边各算各的。 */
  function syncDialogViewportHeight() {
    if (!root) return;
    const doc = getDocument();
    if (!doc || !doc.documentElement || !doc.documentElement.style) return;
    const viewport = root.visualViewport;
    const inner = typeof root.innerHeight === 'number' ? root.innerHeight : 0;
    const visual = (viewport && typeof viewport.height === 'number') ? viewport.height : Infinity;
    const height = Math.min(inner, visual);
    if (!isFinite(height) || height <= 0) return;
    doc.documentElement.style.setProperty(VIEWPORT_VAR, Math.round(height) + 'px');
  }

  function initViewportSync() {
    if (!root) return;
    syncDialogViewportHeight();
    if (typeof root.addEventListener === 'function') {
      root.addEventListener('resize', syncDialogViewportHeight);
    }
    const viewport = root.visualViewport;
    if (viewport && typeof viewport.addEventListener === 'function') {
      viewport.addEventListener('resize', syncDialogViewportHeight);
      viewport.addEventListener('scroll', syncDialogViewportHeight);
    }
  }

  initViewportSync();

  return { register, open, close, closeTopmost, isOpen, trapFocus };
});
