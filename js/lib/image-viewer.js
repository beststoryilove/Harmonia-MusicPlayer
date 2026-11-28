/* ================================================================
   Harmonia · 站内图片查看器（灯箱 / Image Viewer）
   ================================================================
   背景：酷狗「歌曲评论」的配图原先点击后交给 `window.open(src,'_blank')`，
   在桌面客户端里会被主进程转交给系统浏览器 —— 用户视角就是「点一下跳新页」。
   本模块把「看图」收回站内：全屏适配、同组多图切换、缩放平移、移动端手势、
   加载失败兜底。

   职责边界（重要）：
     - 本模块**只管看图**，不认识评论业务、不读 main.js 的任何变量；
     - 调用方（main.js 评论区）只做一件事：把图集与起始下标传进来；
     - 模块缺失或 open() 返回 false 时，调用方自行回退旧行为（新窗口打开）。

   挂载位置（重要，别改）：
     灯箱节点必须 append 到 `<body>`。评论面板 `.player-content-modal` 带
     `overflow:hidden` **且带 backdrop-filter** —— 后者会让它成为 position:fixed
     后代的**包含块**，挂进去的 fixed 遮罩会被裁剪到 360px 的面板里。

   层级（重要，别改）：
     .player-content-overlay 是 2101、设置态灵动岛 2103、分享卡 3000。
     本模块取 2200：稳压评论区与灵动岛，又不盖住分享卡这类「全屏成品预览」。

   键盘（重要，别改）：
     灯箱打开期间在 document 的 **capture 阶段**监听 keydown 并 stopPropagation。
     main.js 有唯一一个全局键盘监听（bubble 阶段，开头 `if (e.defaultPrevented) return;`），
     capture 先跑 → 顺手 preventDefault，Esc 就不会连带把评论面板一起关掉。

   双源：Harmonia/js/lib/image-viewer.js 与
        HarmoniaApp/网页源码/js/lib/image-viewer.js
   必须逐字节一致（归一化行尾），由 scripts/prepare.mjs 与测试守卫。
   ================================================================ */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.HarmoniaImageViewer = api;
})(typeof window !== 'undefined' ? window : null, function (root) {
  'use strict';

  /* ---------- 常量 ---------- */
  const API_NAME = 'HarmoniaImageViewer';
  const ROOT_CLASS = 'iv-root';
  const OPEN_CLASS = 'is-open';
  const HINT_CLASS = 'is-hint';
  const READY_CLASS = 'is-loaded';
  const HIDDEN_CLASS = 'is-hidden';
  const DRAGGING_CLASS = 'is-dragging';
  const ERROR_CLASS = 'is-error';
  const BODY_LOCK_CLASS = 'iv-open';

  const MIN_SCALE = 1;
  const MAX_SCALE = 4;
  const DOUBLE_TAP_SCALE = 2;
  const DOUBLE_TAP_MS = 300;      /* 两次点击间隔上限 */
  const DOUBLE_TAP_PX = 24;       /* 两次点击位移上限 */
  const DRAG_TOLERANCE = 6;       /* 超过此位移才算拖动（否则是点击） */
  const SWIPE_SWITCH_RATIO = 0.18;/* 横滑翻页阈值：视口宽的 18% … */
  const SWIPE_SWITCH_MIN = 72;    /* …但不超过 72px */
  const SWIPE_CLOSE_RATIO = 0.2;  /* 上滑关闭阈值：视口高的 20% … */
  const SWIPE_CLOSE_MIN = 120;    /* …但不超过 120px */
  const HINT_VISIBLE_MS = 2600;
  const WHEEL_ZOOM_FACTOR = 0.0015;
  const KEY_ZOOM_STEP = 1.5;
  const TRANSITION = 'transform .2s cubic-bezier(.22,1,.36,1)';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const PATH_CLOSE = 'M6 6l12 12M18 6L6 18';
  const PATH_PREV = 'M15 5l-7 7 7 7';
  const PATH_NEXT = 'M9 5l7 7-7 7';
  const HINT_TEXT = '双击或滚轮缩放 · 左右滑动切换 · Esc 关闭';

  /* ---------- 状态 ---------- */
  let dom = null;                 /* 灯箱根节点（惰性创建，关闭后复用） */
  let refs = null;                /* 内部元素引用 */
  let bindings = [];              /* [target, type, handler, options]：destroy 时统一摘除 */
  let hintTimer = null;
  let bodyLocked = false;

  const state = {
    open: false,
    images: [],                   /* [{ url, label }] */
    index: 0,
    scale: MIN_SCALE,
    tx: 0,
    ty: 0,
    baseW: 0,                     /* 适配尺寸（缩放=1 时图片的实际像素尺寸） */
    baseH: 0,
    origin: null,                 /* 关闭后焦点回落目标 */
    fallbackFocus: null,          /* 打开前的 activeElement（origin 不可用时兜底） */
    onClose: null,
    drag: null,
    pinch: null,
    pointers: new Map(),
    lastTap: null,
    errorUrl: ''
  };

  /* ---------- 基础工具 ---------- */
  function noop() {}

  function report(err) {
    try {
      if (typeof console !== 'undefined' && console && typeof console.error === 'function') {
        console.error('[' + API_NAME + ']', err);
      }
    } catch (ignored) { /* 日志失败不能影响看图 */ }
  }

  function getDoc() {
    if (root && root.document) return root.document;
    if (typeof document !== 'undefined') return document;
    return null;
  }

  function clamp(value, min, max) {
    const n = Number(value);
    if (!isFinite(n)) return min;
    if (n < min) return min;
    if (n > max) return max;
    return n;
  }

  function round(n) {
    return Math.round(Number(n) * 1000) / 1000;
  }

  function prefersReducedMotion() {
    try {
      if (!root || typeof root.matchMedia !== 'function') return false;
      const mm = root.matchMedia('(prefers-reduced-motion: reduce)');
      return !!(mm && mm.matches);
    } catch (err) {
      return false;
    }
  }

  function raf(fn) {
    if (root && typeof root.requestAnimationFrame === 'function') return root.requestAnimationFrame(fn);
    if (root && typeof root.setTimeout === 'function') return root.setTimeout(fn, 0);
    return null;
  }

  function later(fn, ms) {
    if (root && typeof root.setTimeout === 'function') return root.setTimeout(fn, ms);
    return null;
  }

  function cancelTimer(timer) {
    if (timer === null || timer === undefined) return;
    if (root && typeof root.clearTimeout === 'function') root.clearTimeout(timer);
  }

  /* 只允许 http(s) / data:image / blob：URL。
     图集来自酷狗接口（外部不可信），而失败兜底会把 url 直接写进 <a href>，
     放过 javascript: 就等于给自己开一个 XSS 入口。 */
  function isSafeUrl(url) {
    const text = String(url || '').trim();
    if (!text) return false;
    return /^https?:\/\//i.test(text) || /^data:image\//i.test(text) || /^blob:/i.test(text);
  }

  function isElement(value) {
    return !!(value && typeof value === 'object' && typeof value.focus === 'function');
  }

  function isVisible(el) {
    if (!el) return false;
    if (el.hidden) return false;
    if (typeof el.getClientRects !== 'function') return true;
    try {
      return el.getClientRects().length > 0;
    } catch (err) {
      return true;
    }
  }

  /* ---------- 图集归一 ---------- */
  function normalizeImages(raw) {
    if (!raw) return [];
    const list = Array.isArray(raw) ? raw : [raw];
    const out = [];
    for (const entry of list) {
      if (typeof entry === 'string') {
        const url = entry.trim();
        if (isSafeUrl(url)) out.push({ url: url, label: '' });
        continue;
      }
      if (!entry || typeof entry !== 'object') continue;
      const url = String(entry.url || entry.src || '').trim();
      if (!isSafeUrl(url)) continue;
      out.push({ url: url, label: String(entry.label || entry.alt || '') });
    }
    return out;
  }

  function clampIndex(value) {
    const total = state.images.length;
    if (!total) return 0;
    const n = Number(value);
    if (!isFinite(n)) return 0;
    return Math.min(total - 1, Math.max(0, Math.floor(n)));
  }

  function currentImage() {
    return state.images[state.index] || null;
  }

  /* ---------- DOM 构建 ---------- */
  function makeElement(tag, className) {
    const doc = getDoc();
    if (!doc || typeof doc.createElement !== 'function') return null;
    const node = doc.createElement(tag);
    if (className) node.className = className;
    return node;
  }

  function svgIcon(pathData) {
    const doc = getDoc();
    if (!doc) return null;
    const create = typeof doc.createElementNS === 'function'
      ? function (tag) { return doc.createElementNS(SVG_NS, tag); }
      : function (tag) { return doc.createElement(tag); };
    const svg = create('svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '22');
    svg.setAttribute('height', '22');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const path = create('path');
    path.setAttribute('d', pathData);
    svg.appendChild(path);
    return svg;
  }

  function makeButton(className, label, pathData) {
    const btn = makeElement('button', className);
    if (!btn) return null;
    btn.setAttribute('type', 'button');
    btn.setAttribute('aria-label', label);
    const icon = svgIcon(pathData);
    if (icon) btn.appendChild(icon);
    return btn;
  }

  function bind(target, type, handler, options) {
    if (!target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(type, handler, options);
    bindings.push([target, type, handler, options]);
  }

  function unbindAll() {
    for (const entry of bindings) {
      const target = entry[0];
      if (target && typeof target.removeEventListener === 'function') {
        try {
          target.removeEventListener(entry[1], entry[2], entry[3]);
        } catch (err) {
          report(err);
        }
      }
    }
    bindings = [];
  }

  function ensureDom() {
    if (dom) return dom;
    const doc = getDoc();
    if (!doc || !doc.body || typeof doc.body.appendChild !== 'function') return null;

    const node = makeElement('div', ROOT_CLASS);
    if (!node) return null;
    node.setAttribute('role', 'dialog');
    node.setAttribute('aria-modal', 'true');
    node.setAttribute('aria-label', '图片查看器');
    node.setAttribute('aria-hidden', 'true');
    node.setAttribute('tabindex', '-1');

    const backdrop = makeElement('div', 'iv-backdrop');
    const stage = makeElement('div', 'iv-stage');
    const img = makeElement('img', 'iv-img');
    img.setAttribute('alt', '');
    img.setAttribute('draggable', 'false');
    img.setAttribute('referrerpolicy', 'no-referrer');

    const error = makeElement('div', 'iv-error');
    error.hidden = true;
    const errorText = makeElement('span', 'iv-error-text');
    errorText.textContent = '图片加载失败';
    const errorLink = makeElement('a', 'iv-error-link');
    errorLink.setAttribute('target', '_blank');
    errorLink.setAttribute('rel', 'noopener noreferrer');
    errorLink.textContent = '在新窗口打开原图';
    error.appendChild(errorText);
    error.appendChild(errorLink);

    const prevBtn = makeButton('iv-btn iv-prev', '上一张', PATH_PREV);
    const nextBtn = makeButton('iv-btn iv-next', '下一张', PATH_NEXT);
    const closeBtn = makeButton('iv-btn iv-close', '关闭', PATH_CLOSE);
    const count = makeElement('div', 'iv-count');
    count.setAttribute('aria-live', 'polite');
    const hint = makeElement('div', 'iv-hint');
    hint.textContent = HINT_TEXT;

    stage.appendChild(img);
    stage.appendChild(error);
    node.appendChild(backdrop);
    node.appendChild(stage);
    if (prevBtn) node.appendChild(prevBtn);
    if (nextBtn) node.appendChild(nextBtn);
    if (closeBtn) node.appendChild(closeBtn);
    node.appendChild(count);
    node.appendChild(hint);
    doc.body.appendChild(node);

    dom = node;
    refs = {
      backdrop: backdrop,
      stage: stage,
      img: img,
      error: error,
      errorLink: errorLink,
      prev: prevBtn,
      next: nextBtn,
      close: closeBtn,
      count: count,
      hint: hint
    };

    /* —— 事件接线（一次性，关闭后仍保留） —— */
    bind(backdrop, 'click', function (event) {
      if (event && event.target !== backdrop) return;
      close('backdrop');
    });
    bind(closeBtn, 'click', function () { close('button'); });
    bind(prevBtn, 'click', function () { step(-1); });
    bind(nextBtn, 'click', function () { step(1); });
    bind(img, 'load', function () {
      img.classList.add(READY_CLASS);
      showError(false);
      measureBase();
    });
    bind(img, 'error', function () {
      showError(true, state.errorUrl);
    });
    bind(img, 'pointerdown', onPointerDown);
    bind(img, 'pointermove', onPointerMove);
    bind(img, 'pointerup', onPointerUp);
    bind(img, 'pointercancel', onPointerUp);
    bind(img, 'wheel', onWheel, { passive: false });
    bind(img, 'dragstart', function (event) {
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
    });
    /* document 捕获阶段：见文件头「键盘」说明 */
    bind(getDoc(), 'keydown', onKeyDown, true);

    return dom;
  }

  /* ---------- 渲染 ---------- */
  /* 适配尺寸 = 缩放 1× 时的布局尺寸。
     ⚠️ 不能用 getBoundingClientRect：它包含 transform，放大后再量会把基准也跟着放大，
        平移边界就会指数级漂移。offsetWidth/Height 是布局尺寸，不受 transform 影响。 */
  function measureBase() {
    if (!refs || !refs.img) return;
    const img = refs.img;
    const w = Number(img.offsetWidth) || 0;
    const h = Number(img.offsetHeight) || 0;
    if (w && h) {
      state.baseW = w;
      state.baseH = h;
      return;
    }
    /* WebView 下未挂载时 offsetWidth 可能为 0：退回原生尺寸（缩放下限是 1×，不会失真） */
    state.baseW = Number(img.naturalWidth) || 0;
    state.baseH = Number(img.naturalHeight) || 0;
  }

  function showError(on, url) {
    if (!refs) return;
    if (refs.error) refs.error.hidden = !on;
    if (refs.img) refs.img.style.visibility = on ? 'hidden' : '';
    /* 失败态必须给灯箱根节点打标：
       ① 窄屏下 .iv-prev/.iv-next 是 display:none（靠横滑切换），
          而失败时 .iv-img 被 visibility:hidden 不接收指针 → 没有任何切图路径。
          CSS 用 .is-error 把箭头放回来，失败态因此仍然可翻页。
       ② 也用于把「点空白关闭」的命中判定与正常态区分开。 */
    if (dom && dom.classList) dom.classList.toggle(ERROR_CLASS, !!on);
    if (!refs.errorLink) return;
    const href = on && isSafeUrl(url) ? String(url) : '';
    refs.errorLink.setAttribute('href', href);
    refs.errorLink.hidden = !href;
  }

  function render() {
    if (!refs) return;
    const item = currentImage();
    const total = state.images.length;
    if (!item) return;

    showError(false);
    state.errorUrl = item.url;
    if (refs.img) {
      const img = refs.img;
      /* 同一 URL 重新赋值不保证再派发 load（缓存命中且浏览器判定 src 未变）——
         那样 is-loaded 被摘掉就再也不会加回来，图片停在 opacity:0 =「点了没反应」。
         故：换了 URL 才摘 is-loaded；赋值后若已经 complete 就当场补上。 */
      const changed = img.getAttribute('src') !== item.url;
      if (changed) img.classList.remove(READY_CLASS);
      img.style.opacity = '';
      img.setAttribute('src', item.url);
      img.setAttribute('alt', item.label || ('配图 ' + (state.index + 1)));
      if (img.complete && Number(img.naturalWidth) > 0) {
        img.classList.add(READY_CLASS);
        measureBase();
      }
    }
    if (refs.count) {
      refs.count.textContent = total > 1 ? (state.index + 1) + ' / ' + total : '';
      refs.count.hidden = total <= 1;
    }
    if (refs.prev && refs.next) {
      const multi = total > 1;
      refs.prev.classList.toggle(HIDDEN_CLASS, !multi);
      refs.next.classList.toggle(HIDDEN_CLASS, !multi);
      refs.prev.disabled = !multi || state.index <= 0;
      refs.next.disabled = !multi || state.index >= total - 1;
    }
    preloadNeighbours();
  }

  function preloadNeighbours() {
    if (!root || typeof root.Image !== 'function') return;
    const total = state.images.length;
    if (total < 2) return;
    for (const delta of [-1, 1]) {
      const item = state.images[state.index + delta];
      if (!item) continue;
      try {
        const pre = new root.Image();
        pre.src = item.url;
      } catch (err) {
        /* 预加载失败无害 */
      }
    }
  }

  /* ---------- 变换 ---------- */
  function viewportSize() {
    let w = 0, h = 0;
    if (refs && refs.stage) {
      try {
        const rect = typeof refs.stage.getBoundingClientRect === 'function'
          ? refs.stage.getBoundingClientRect() : null;
        if (rect && rect.width) { w = rect.width; h = rect.height; }
      } catch (err) {
        /* 退化到窗口尺寸 */
      }
    }
    if (!w) w = Number(root && root.innerWidth) || 0;
    if (!h) h = Number(root && root.innerHeight) || 0;
    return { w: w, h: h };
  }

  function panBounds() {
    /* baseW/baseH 只在 load 事件里量过 —— 但 `img.complete` 变 true 早于 load
       事件派发，用户完全可能在这个窗口里就开始拖动（实测 100ms 量级）。
       量不到就直接量一次：否则边界塌成 0，放大后怎么拖都不动。 */
    if (!state.baseW || !state.baseH) measureBase();
    const size = viewportSize();
    return {
      x: Math.max(0, (state.baseW * state.scale - size.w) / 2),
      y: Math.max(0, (state.baseH * state.scale - size.h) / 2)
    };
  }

  function clampPan() {
    const bounds = panBounds();
    state.tx = clamp(state.tx, -bounds.x, bounds.x);
    state.ty = clamp(state.ty, -bounds.y, bounds.y);
  }

  function applyTransform(animate) {
    if (!refs || !refs.img) return;
    const reduced = prefersReducedMotion();
    refs.img.style.transition = (animate && !reduced) ? TRANSITION : 'none';
    refs.img.style.transform = 'translate3d(' + round(state.tx) + 'px,' + round(state.ty) + 'px,0) scale(' + round(state.scale) + ')';
    refs.img.style.cursor = state.scale > MIN_SCALE ? 'grab' : 'zoom-in';
  }

  function resetZoom(animate) {
    state.scale = MIN_SCALE;
    state.tx = 0;
    state.ty = 0;
    state.baseW = 0;
    state.baseH = 0;
    state.errorUrl = '';
    applyTransform(animate);
  }

  function anchorRelative(clientX, clientY) {
    const size = viewportSize();
    const cx = size.w / 2;
    const cy = size.h / 2;
    return {
      x: (Number(clientX) || 0) - cx,
      y: (Number(clientY) || 0) - cy
    };
  }

  function setScale(nextScale, anchor, animate) {
    const target = clamp(nextScale, MIN_SCALE, MAX_SCALE);
    if (target <= MIN_SCALE + 0.001) {
      resetZoom(animate);
      return;
    }
    const prev = state.scale;
    if (Math.abs(target - prev) < 0.001) {
      clampPan();
      applyTransform(animate);
      return;
    }
    const ax = anchor ? anchor.x : 0;
    const ay = anchor ? anchor.y : 0;
    /* 以锚点为不动点：p = 图内点 * s + t  ⇒  t' = p − (p − t) * s'/s */
    state.tx = ax - (ax - state.tx) * (target / prev);
    state.ty = ay - (ay - state.ty) * (target / prev);
    state.scale = target;
    clampPan();
    applyTransform(animate);
  }

  function step(delta) {
    const total = state.images.length;
    const next = state.index + delta;
    if (next < 0 || next >= total) return false;
    state.index = next;
    resetZoom(false);
    render();
    return true;
  }

  function toggleZoomAt(clientX, clientY) {
    if (state.scale > MIN_SCALE + 0.01) {
      resetZoom(true);
    } else {
      setScale(DOUBLE_TAP_SCALE, anchorRelative(clientX, clientY), true);
    }
  }

  /* ---------- 手势 ---------- */
  function distance(a, b) {
    const dx = (a.x || 0) - (b.x || 0);
    const dy = (a.y || 0) - (b.y || 0);
    return Math.sqrt(dx * dx + dy * dy);
  }

  function capturePointer(pointerId) {
    if (!refs || !refs.img) return;
    if (typeof refs.img.setPointerCapture !== 'function') return;
    try {
      refs.img.setPointerCapture(pointerId);
    } catch (err) { /* 不支持指针捕获时退化 */ }
  }

  function releasePointer(pointerId) {
    if (!refs || !refs.img) return;
    if (typeof refs.img.releasePointerCapture !== 'function') return;
    try {
      refs.img.releasePointerCapture(pointerId);
    } catch (err) { /* 已释放 */ }
  }

  function onPointerDown(event) {
    if (!state.open || !event) return;
    if (event.pointerType === 'mouse' && event.button !== undefined && event.button !== 0) return;
    const id = event.pointerId === undefined ? 'default' : event.pointerId;
    const x = Number(event.clientX) || 0;
    const y = Number(event.clientY) || 0;
    state.pointers.set(id, { x: x, y: y });
    if (state.pointers.size === 1) {
      state.drag = {
        id: id,
        x0: x,
        y0: y,
        x: x,
        y: y,
        moved: false,
        mode: state.scale > MIN_SCALE + 0.001 ? 'pan' : 'swipe',
        tx0: state.tx,
        ty0: state.ty
      };
      capturePointer(id);
      if (dom && dom.classList) dom.classList.add(DRAGGING_CLASS);
      if (typeof event.preventDefault === 'function' && event.cancelable) event.preventDefault();
    } else if (state.pointers.size === 2) {
      const points = [];
      state.pointers.forEach(function (point) { points.push(point); });
      state.pinch = {
        dist: distance(points[0], points[1]),
        scale: state.scale,
        x: ((points[0].x || 0) + (points[1].x || 0)) / 2,
        y: ((points[0].y || 0) + (points[1].y || 0)) / 2
      };
      state.drag = null;
    }
  }

  function onPointerMove(event) {
    if (!state.open || !event) return;
    const id = event.pointerId === undefined ? 'default' : event.pointerId;
    if (!state.pointers.has(id)) return;
    const x = Number(event.clientX) || 0;
    const y = Number(event.clientY) || 0;
    state.pointers.set(id, { x: x, y: y });

    if (state.pinch && state.pointers.size >= 2) {
      const points = [];
      state.pointers.forEach(function (point) { points.push(point); });
      const dist = distance(points[0], points[1]);
      if (state.pinch.dist > 0) {
        const mid = {
          x: ((points[0].x || 0) + (points[1].x || 0)) / 2,
          y: ((points[0].y || 0) + (points[1].y || 0)) / 2
        };
        state.pinch.x = mid.x;
        state.pinch.y = mid.y;
        setScale(state.pinch.scale * (dist / state.pinch.dist), anchorRelative(mid.x, mid.y), false);
      }
      return;
    }

    const drag = state.drag;
    if (!drag || drag.id !== id) return;
    const dx = x - drag.x0;
    const dy = y - drag.y0;
    drag.x = x;
    drag.y = y;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) > DRAG_TOLERANCE) drag.moved = true;
    if (!drag.moved) return;

    if (drag.mode === 'pan') {
      state.tx = drag.tx0 + dx;
      state.ty = drag.ty0 + dy;
      clampPan();
      applyTransform(false);
      return;
    }

    /* 缩放=1：拖动是「翻页 / 上滑关闭」的预览，跟手但带阻尼 */
    state.tx = dx * 0.6;
    state.ty = dy < 0 ? dy * 0.6 : dy * 0.2;
    applyTransform(false);
    if (refs && refs.img) {
      const size = viewportSize();
      const ratio = Math.max(
        Math.abs(dx) / Math.max(1, size.w),
        Math.abs(dy) / Math.max(1, size.h)
      );
      refs.img.style.opacity = String(1 - Math.min(0.55, ratio * 1.6));
    }
  }

  /* 结束一次拖动/捏合的视觉副产物：is-dragging 类与跟手用的 opacity。
     单指抬指、捏合收尾、close() 三处都必须走到这里 —— 任何一处漏掉，
     用户看到的就是「控件点不动 / 图片半透明」的残留态。 */
  function endDragVisuals() {
    state.drag = null;
    if (dom && dom.classList) dom.classList.remove(DRAGGING_CLASS);
    if (refs && refs.img) refs.img.style.opacity = '';
  }

  function onPointerUp(event) {
    if (!state.open || !event) return;
    const id = event.pointerId === undefined ? 'default' : event.pointerId;
    state.pointers.delete(id);
    releasePointer(id);

    if (state.pinch) {
      if (state.pointers.size < 2) {
        state.pinch = null;
        /* 捏合收尾必须把「单指拖动期」的视觉状态一并复位。
           漏这一步的后果：is-dragging 残留 → `.iv-root.is-dragging .iv-btn{pointer-events:none}`
           让所有控件永久点不动；opacity 残留 → 图片永久半透明。
           实测（真实 Chromium）：单指拖出预览后再落第二指捏合，抬起后
           root 仍是 is-dragging、图停在 opacity:0.873。 */
        endDragVisuals();
        if (state.scale <= MIN_SCALE + 0.001) {
          resetZoom(true);
        } else {
          clampPan();
          applyTransform(true);
        }
      }
      return;
    }

    const drag = state.drag;
    if (!drag || drag.id !== id) return;
    endDragVisuals();

    if (!drag.moved) {
      handleTap(drag.x0, drag.y0);
      return;
    }

    if (drag.mode === 'pan') {
      clampPan();
      applyTransform(true);
      return;
    }

    const dx = (Number(event.clientX) || drag.x) - drag.x0;
    const dy = (Number(event.clientY) || drag.y) - drag.y0;
    const size = viewportSize();
    const switchPx = Math.min(SWIPE_SWITCH_MIN, size.w * SWIPE_SWITCH_RATIO);
    const closePx = Math.min(SWIPE_CLOSE_MIN, size.h * SWIPE_CLOSE_RATIO);

    if (dy < -closePx && Math.abs(dy) > Math.abs(dx)) {
      close('swipe-up');
      return;
    }
    state.tx = 0;
    state.ty = 0;
    applyTransform(true);
    if (Math.abs(dx) > switchPx && Math.abs(dx) >= Math.abs(dy)) {
      step(dx < 0 ? 1 : -1);
    }
  }

  function handleTap(clientX, clientY) {
    const now = Date.now();
    const last = state.lastTap;
    const isDouble = !!(last
      && now - last.t < DOUBLE_TAP_MS
      && Math.abs(clientX - last.x) < DOUBLE_TAP_PX
      && Math.abs(clientY - last.y) < DOUBLE_TAP_PX);
    if (isDouble) {
      state.lastTap = null;
      toggleZoomAt(clientX, clientY);
      return;
    }
    state.lastTap = { t: now, x: clientX, y: clientY };
  }

  function onWheel(event) {
    if (!state.open || !event) return;
    if (typeof event.preventDefault === 'function') event.preventDefault();
    const delta = Number(event.deltaY) || 0;
    if (!delta) return;
    const factor = Math.exp(-delta * WHEEL_ZOOM_FACTOR);
    if (!isFinite(factor) || factor <= 0) return;
    setScale(state.scale * factor, anchorRelative(event.clientX, event.clientY), false);
  }

  /* ---------- 焦点 / 键盘 ---------- */
  function focusables() {
    if (!dom) return [];
    const list = [];
    for (const el of [refs && refs.close, refs && refs.prev, refs && refs.next, refs && refs.errorLink]) {
      if (!el) continue;
      if (el.hidden) continue;
      if (el.disabled) continue;
      if (el.classList && el.classList.contains(HIDDEN_CLASS)) continue;
      /* 窄屏下 .iv-prev/.iv-next 由 CSS display:none（靠横滑切换）；
         这类元素不能进 Tab 序列，否则焦点会落到一个看不见的按钮上。 */
      if (typeof el.getClientRects === 'function') {
        try {
          if (!el.getClientRects().length) continue;
        } catch (err) { /* 取不到布局信息时按可见处理 */ }
      }
      list.push(el);
    }
    return list;
  }

  function trapTab(event) {
    const list = focusables();
    const doc = getDoc();
    const active = doc ? doc.activeElement : null;
    if (!list.length) {
      if (dom && typeof dom.focus === 'function') dom.focus();
      return;
    }
    const idx = list.indexOf(active);
    let next;
    if (idx > -1) {
      const offset = event.shiftKey ? -1 : 1;
      next = list[(idx + offset + list.length) % list.length];
    } else {
      next = event.shiftKey ? list[list.length - 1] : list[0];
    }
    if (next && typeof next.focus === 'function') next.focus();
  }

  function onKeyDown(event) {
    if (!state.open || !event) return;
    /* 看图期间屏蔽全局快捷键（空格播放/暂停、方向键切歌等） */
    if (typeof event.stopPropagation === 'function') event.stopPropagation();
    const key = event.key;
    let handled = true;
    switch (key) {
      case 'Escape':
      case 'Esc':
        close('escape');
        break;
      case 'ArrowLeft':
        step(-1);
        break;
      case 'ArrowRight':
        step(1);
        break;
      case '+':
      case '=':
        setScale(state.scale * KEY_ZOOM_STEP, null, true);
        break;
      case '-':
      case '_':
        setScale(state.scale / KEY_ZOOM_STEP, null, true);
        break;
      case '0':
        resetZoom(true);
        break;
      case 'Tab':
        trapTab(event);
        break;
      default:
        handled = false;
    }
    if (!handled) return;
    if (typeof event.preventDefault === 'function') event.preventDefault();
  }

  function focusRoot() {
    if (!dom) return;
    try {
      if (typeof dom.focus === 'function') dom.focus({ preventScroll: true });
    } catch (err) {
      try {
        if (typeof dom.focus === 'function') dom.focus();
      } catch (ignored) { /* 焦点失败不影响看图 */ }
    }
  }

  function focusAfterClose(origin) {
    const doc = getDoc();
    const candidates = [origin, state.fallbackFocus];
    state.fallbackFocus = null;
    for (const el of candidates) {
      if (!isElement(el)) continue;
      if (!isVisible(el)) continue;
      try {
        el.focus({ preventScroll: true });
        return;
      } catch (err) {
        try {
          el.focus();
          return;
        } catch (ignored) { /* 换下一个候选 */ }
      }
    }
    if (doc && doc.body && typeof doc.body.focus === 'function') {
      try { doc.body.focus(); } catch (err) { /* 忽略 */ }
    }
  }

  /* ---------- 提示条 ---------- */
  function showHint() {
    if (!dom || !dom.classList) return;
    cancelTimer(hintTimer);
    dom.classList.add(HINT_CLASS);
    hintTimer = later(function () {
      hintTimer = null;
      if (dom && dom.classList) dom.classList.remove(HINT_CLASS);
    }, HINT_VISIBLE_MS);
  }

  function hideHint() {
    cancelTimer(hintTimer);
    hintTimer = null;
    if (dom && dom.classList) dom.classList.remove(HINT_CLASS);
  }

  /* ---------- 滚动锁 ---------- */
  function addBodyLock(on) {
    const doc = getDoc();
    if (!doc || !doc.body || !doc.body.classList) return;
    if (on) {
      if (bodyLocked) return;
      bodyLocked = true;
      doc.body.classList.add(BODY_LOCK_CLASS);
      return;
    }
    if (!bodyLocked) return;
    bodyLocked = false;
    doc.body.classList.remove(BODY_LOCK_CLASS);
  }

  /* ---------- 公共 API ---------- */
  function open(options) {
    const opts = options || {};
    const images = normalizeImages(opts.images);
    if (!images.length) return false;
    if (!ensureDom()) return false;

    const doc = getDoc();
    if (!state.open) {
      state.fallbackFocus = doc ? doc.activeElement : null;
    }
    state.images = images;
    state.index = clampIndex(opts.index);
    state.origin = isElement(opts.origin) ? opts.origin : null;
    state.onClose = typeof opts.onClose === 'function' ? opts.onClose : null;
    state.open = true;
    state.lastTap = null;
    state.pointers.clear();
    state.drag = null;
    state.pinch = null;
    state.errorUrl = '';

    resetZoom(false);
    render();
    dom.classList.add(OPEN_CLASS);
    dom.setAttribute('aria-hidden', 'false');
    addBodyLock(true);
    showHint();
    focusRoot();
    return true;
  }

  function close(reason) {
    if (!state.open) return false;
    state.open = false;
    state.pointers.clear();
    state.pinch = null;
    state.lastTap = null;
    endDragVisuals();
    /* 失败态也要在关闭时收口：否则下次 open 前 errorUrl 残留，
       并且 `.iv-root.is-error` 会把窄屏的箭头一直放回来。 */
    state.errorUrl = '';
    if (refs && refs.error) refs.error.hidden = true;

    if (dom) {
      if (dom.classList) {
        dom.classList.remove(OPEN_CLASS);
        dom.classList.remove(ERROR_CLASS);
      }
      dom.setAttribute('aria-hidden', 'true');
    }
    hideHint();
    addBodyLock(false);
    resetZoom(false);

    const origin = state.origin;
    const callback = state.onClose;
    state.origin = null;
    state.onClose = null;
    /* 先主动 blur 灯箱根节点：它马上要变成 aria-hidden + 不可见，
       焦点若留在上面就是一个「在已隐藏元素内的焦点」。origin/fallback 都不可用时
       document.body.focus() 不保证生效，activeElement 会继续停在灯箱上
       （真实 Chromium 实测如此）。 */
    if (dom && typeof dom.blur === 'function') {
      try { dom.blur(); } catch (err) { /* 忽略 */ }
    }
    focusAfterClose(origin);
    if (callback) {
      try {
        callback(reason || 'close');
      } catch (err) {
        report(err);
      }
    }
    return true;
  }

  function isOpen() {
    return !!state.open;
  }

  function destroy() {
    if (state.open) close('destroy');
    unbindAll();
    if (dom && dom.parentNode && typeof dom.parentNode.removeChild === 'function') {
      dom.parentNode.removeChild(dom);
    }
    dom = null;
    refs = null;
    state.images = [];
    state.index = 0;
    cancelTimer(hintTimer);
    hintTimer = null;
  }

  return {
    open: open,
    close: close,
    isOpen: isOpen,
    destroy: destroy,
    /* 供测试与调用方断言用（只读常量） */
    MIN_SCALE: MIN_SCALE,
    MAX_SCALE: MAX_SCALE
  };
});
