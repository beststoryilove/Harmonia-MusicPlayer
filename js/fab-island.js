/* ================================================================
   Harmonia · 底部菜单栏 —— 交互引擎（iOS 27 Tab Bar 风格）
   ================================================================
   职责：
     - 生成每项的「图标 + 文字标签」（DOM 零改动，标签在这里补）
     - **选中胶囊常驻**在「上次打开的那项」上
     - **拖动选择**：按住栏内任意一项 → 升起「镜片」并跟手移动 →
       松手选中指针所在那一项（= 打开对应窗口）
     - 点击兼容：位移小于阈值 → 直接激活按下的项
     - 键盘可达：←→ 在项间移动焦点、Enter/Space 激活
     - 对外只暴露 window.HarmoniaFabIsland = { init, destroy }

   动作分发（data-action → 真实按钮点击）留在 main.js，通过 onActivate 回调注入，
   这样本模块不依赖任何业务 DOM，平台无关 → 双源逐字节一致。

   ─────────────────────────────────────────────────────────────
   2026-11-07 第四次重做：竖向舱体 → 底部常驻横向菜单栏（用户确认）
   ─────────────────────────────────────────────────────────────
   前三次都被用户否决，记录在此以免改回去：
     [一] 「竖列内滑动列表 + 吸附」：视口=轨道高导致没有滚动余量 → 「完全拖不了」。
     [二] 「把功能格拖出舱体」：不是用户要的交互模型。
     [三] 「竖向舱体 + 拖拽拾取 + 淡化 ×」：形态不是用户要的。
   最终形态：底部常驻横向玻璃胶囊，图标+文字，选中胶囊常驻，拖动镜片跟手。
   ⋮ 触发器与 × 首格在 DOM 中保留但隐藏（main.html 零改动）。

   ── 为什么不再有「展开/收起」──
   常驻栏没有可展开/收起的容器。点击 ⋮ 的语义消失，因此：
     · .fab-main 与 .fab-handle 由 CSS 隐藏，本模块也不再绑定它们的指针事件；
     · 但 onExpand 回调保留签名（main.js 可能传入），恒以 true 通知一次，不破坏调用方。
   ================================================================ */
(function (global) {
  'use strict';

  /* ---------- 常量（与 css/fab-island.css 必须一致） ---------- */
  var TAP_THRESHOLD = 6;       /* 位移小于此值视为点击 */

  /* 每项的短文字标签。data-action → 标签。
     ⚠️ 不能直接用 title 属性：那些是长句（如「发现音乐（排行榜/私人FM/每日推荐）」），
        在 10px 的标签位里会溢出。这里是**短标签表**，与 title 各司其职：
        title 给悬停提示，label 给常驻显示。 */
  var LABELS = {
    'mv': 'MV',
    'share': '分享',
    'pip': '迷你播放器',
    'lyrics-rerequest': '重新请求',
    'discover': '发现',
    'settings': '设置'
  };

  /* 选中项持久化：刷新后仍记得上次打开的是哪一项 */
  var LS_KEY = 'harmonia.fab.selected';

  var inst = null;

  function isVisible(el) {
    if (!el) return false;
    if (el.offsetParent === null) return false;
    var r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    var cs = global.getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden';
  }

  function visibleItems() {
    var out = [];
    var all = inst.track.querySelectorAll('.fab-item');
    for (var i = 0; i < all.length; i++) {
      if (isVisible(all[i])) out.push(all[i]);
    }
    return out;
  }

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  /* ---------- 标签 / 选中态 ---------- */

  /**
   * 检测 Font Awesome 是否真的可用，并在缺失时给 <html> 加 .no-fa 类。
   *
   * 为什么需要：本项目所有图标都是 Font Awesome 的 <i class="fas fa-xxx">，
   * 而 FA 的样式表是**从 CDN 异步加载**的（main.html 用 preload + onload）。
   * 加载失败（离线、内网、CDN 被墙）时，.fas 的 font-family 不生效，
   * <i> 变成 0×0 的空盒子 —— 视觉上就是「图标不见了」。
   *
   * 对底部菜单栏的具体影响：播放列表按钮内是「图标 + 标签」纵向堆叠，
   * 图标塌成 0×0 后仍作为 flex 子项占一个槽位 + 吃一个 gap，
   * 把标签往下挤出按钮外（实测：按钮高 56，标签落到 offsetTop 35、溢出底边）。
   * 加 .no-fa 后由 CSS 把空图标移出布局，标签单独居中。
   *
   * 判定方式：不查 document.fonts（字体可能是懒加载、未触发下载），
   * 而是查**样式表规则**里有没有 .fas 的 font-family —— 这才是「图标能否渲染」的
   * 真正前提。跨域样式表读 cssRules 会抛异常，所以只看能读的（同源/内联）。
   */
  function detectFontAwesome() {
    if (!inst) return;
    var ok = false;
    var sheets = global.document.styleSheets;
    for (var i = 0; sheets && i < sheets.length && !ok; i++) {
      var rules;
      try { rules = sheets[i].cssRules; } catch (_) { continue; }  /* 跨域：读不到就跳过 */
      if (!rules) continue;
      for (var j = 0; j < rules.length; j++) {
        var sel = rules[j].selectorText;
        if (sel && (sel === '.fas' || sel === '.fa-solid' ||
                    sel.indexOf('.fas,') === 0 || sel.indexOf('.fas') === 0)) {
          var ff = rules[j].style && rules[j].style.getPropertyValue('font-family');
          if (ff && /Awesome/i.test(ff)) { ok = true; break; }
        }
      }
    }
    /* 退一步：如果规则读不到（FA 是跨域 CDN，cssRules 会抛），
       改用「实测」——量一个已知图标的宽度。宽度 > 0 说明字体生效。 */
    if (!ok) {
      var probe = global.document.querySelector
        ? global.document.querySelector('.fab-item i, .menu-toggle i')
        : null;
      if (probe) {
        var r = probe.getBoundingClientRect();
        ok = r.width > 0 && r.height > 0;
      } else {
        ok = true;   /* 没有可测元素：保守起见当作正常，避免误伤 */
      }
    }
    inst.fontAwesome = ok;
    var docEl = global.document.documentElement;
    if (docEl && docEl.classList) docEl.classList.toggle('no-fa', !ok);
  }

  /**
   * 给每一项补一个文字标签。
   *
   * 为什么在 JS 里做而不是改 main.html：
   * 本仓有「双源 + 部分暂存」的约束（交接文档 §8），能不动 main.html 就不动。
   * 这里按 data-action 幂等地插入一个 span.fab-label，重复调用不会重复插入。
   *
   * 额外：播放列表按钮 #menuToggle 已并入栏内（见 css/fab-island.css），
   * 它不是 .fab-item（没有 data-action，且是 #fabMenu 的兄弟节点），
   * 所以它的标签单独补。
   */
  function ensureLabels() {
    var items = inst.track.querySelectorAll('.fab-item');
    for (var i = 0; i < items.length; i++) {
      var el = items[i];
      if (el.querySelector('.fab-label')) continue;
      var action = el.getAttribute('data-action');
      var text = LABELS[action];
      if (!text) continue;                 /* 未知动作 → 不造标签，保持原样 */
      var span = global.document.createElement('span');
      span.className = 'fab-label';
      span.textContent = text;
      el.appendChild(span);
    }
    /* 播放列表按钮的标签 */
    var playlist = global.document.getElementById('menuToggle');
    if (playlist && !playlist.querySelector('.fab-label')) {
      var s2 = global.document.createElement('span');
      s2.className = 'fab-label';
      s2.textContent = '播放列表';
      playlist.appendChild(s2);
      /* aria-label 本来是「打开播放列表菜单」，并入栏后保持它即可，
         标签只是视觉补充，不重复设 aria */
    }
  }

  /**
   * 把播放列表按钮（三横线 #menuToggle）塞进胶囊内部。
   *
   * 用户要求「把播放列表也塞进胶囊里」。它原本是 #fabMenu 的**兄弟节点**
   * （左上角的独立玻璃圆钮，player.css 里 position:fixed 定位），
   * 这里在运行时把它移到 #fabTrack 的**最前面**，成为栏内第 1 项。
   *
   * 为什么用运行时移动 DOM，而不是改 main.html：
   *   - main.html 处于「部分暂存」状态（有其它工作线的未提交改动），不能碰；
   *   - main.js 里 `menuToggle.addEventListener('click', openSidebar)` 的监听
   *     **绑在元素上**，元素被移动到别处后依然有效 → main.js 零改动。
   *
   * 为什么可以放心移进 #fabTrack：
   *   手势引擎里凡是会「激活/拖拽」的选择器都只匹配 `.fab-item`
   *   （visibleItems / itemAt / onPointerDown 的 closest('.fab-item')），
   *   而播放列表按钮是 `.menu-toggle`，**不会**被当成功能项误激活。
   *
   * ⚠️ 幂等：重复 init（热重载 / destroy 后重建）时不能重复移动或插错位置。
   */
  function adoptPlaylistToggle() {
    var btn = global.document.getElementById('menuToggle');
    if (!btn || !inst || !inst.track) return;
    inst.playlistBtn = btn;
    /* 已经是最前面的子元素 → 无需再动 */
    if (inst.track.firstChild === btn) return;
    /* 插到轨道最前面：播放列表是「导航」，功能项排在它右边 */
    inst.track.insertBefore(btn, inst.track.firstChild);
  }

  /**


  /** 读出上次选中的动作（失败则回退到第一项） */
  function readStoredSelection() {
    try {
      return global.localStorage.getItem(LS_KEY);
    } catch (_) {
      return null;                          /* 隐私模式 / localStorage 被禁用 */
    }
  }

  function writeStoredSelection(action) {
    try {
      if (action) global.localStorage.setItem(LS_KEY, action);
    } catch (_) { /* 静默：存不下不影响使用 */ }
  }

  /** 把选中胶囊挪到某一项上 */
  function setSelected(el, persist) {
    if (inst.selectedEl === el) return;
    if (inst.selectedEl) inst.selectedEl.classList.remove('fab-selected');
    inst.selectedEl = el || null;
    if (inst.selectedEl) inst.selectedEl.classList.add('fab-selected');
    if (persist && inst.selectedEl) {
      writeStoredSelection(inst.selectedEl.getAttribute('data-action'));
    }
  }

  /**
   * 镜片出现时把选中胶囊「让位」，松手后再归还。
   *
   * 为什么用 JS 移除类而不是纯 CSS 覆盖：
   * 选中项的可见性由 main.js 的内联 `display:none` 控制（MV 开关），
   * 而内联样式优先级高于任何选择器。更关键的是，真机上实测发现
   * `.fab-lens-on .fab-item.fab-selected{background:transparent !important}`
   * 在某些层叠情境下不可靠。直接在 DOM 上摘掉类最确定：
   * 任何时刻页面上只存在**一个**深色块（要么是胶囊，要么是镜片）。
   */
  function suspendSelection() {
    if (inst.selectedEl) {
      inst.selectedEl.classList.remove('fab-selected');
      inst.suspendedEl = inst.selectedEl;
    }
  }

  function resumeSelection() {
    if (inst.suspendedEl) {
      inst.suspendedEl.classList.add('fab-selected');
      inst.suspendedEl = null;
    }
  }

  /** 按记住的 action 恢复选中态；没有记录就选第一项 */
  function restoreSelection() {
    var items = visibleItems();
    if (!items.length) return;
    var want = readStoredSelection();
    var match = null;
    for (var i = 0; i < items.length && want; i++) {
      if (items[i].getAttribute('data-action') === want) match = items[i];
    }
    setSelected(match || items[0], false);
  }

  /* ---------- 镜片 ---------- */

  function ensureLens() {
    if (inst.lensEl) return inst.lensEl;
    var el = global.document.createElement('div');
    el.className = 'fab-lens';
    el.setAttribute('aria-hidden', 'true');
    /* 挂在轨道里：它要跟着项的水平位置走 */
    inst.track.appendChild(el);
    inst.lensEl = el;
    applyLensGlass(el);
    return el;
  }

  /**
   * 给镜片接「液态玻璃」。
   *
   * 两套材质，按用户当前选用的玻璃样式自动决定（用户确认「A + B 都做」）：
   *
   *  A) **CSS 光学模拟（默认，见 css/fab-island.css 的 .fab-lens）**
   *     iOS 的镜片不是一块纯色 —— 它有一圈受光的亮边、顶部的内高光、
   *     以及落在栏体上的柔和投影。这些都能用多层 inset/外阴影做出来，
   *     且不产生嵌套 backdrop-filter（栏体已是唯一滤镜承载者）。
   *
   *  B) **真折射**：当引擎处于启用态（用户在设置里选了「折射」玻璃样式）
   *     且当前环境支持时，把镜片动态注册进液态玻璃引擎，
   *     让它拥有自己的位移图 + feDisplacementMap。
   *     注册成功后给镜片加 .lg-refract 类，让 CSS 的模拟光学让位 ——
   *     否则「模拟高光」会和「真折射带」叠一起，边缘发脏。
   *
   * 为什么默认走 A：真折射需要背景有可折射的内容，而本页背景是纯黑
   * （--bg-dark:#000），折射黑背景等于没有效果（实测确认：
   * 加了真折射后渲染结果与纯色几乎无差别，只多一圈淡鬼影）。
   * 所以 A 是「在深色背景上真的看得出玻璃感」的那一套，
   * B 则留给确实开启了折射样式的用户。
   */
  function applyLensGlass(el) {
    if (!el) return;
    var engine = global.HarmoniaLiquidGlassV2;
    var ok = false;
    if (engine && typeof engine.registerElement === 'function') {
      try { ok = engine.registerElement(el) === true; } catch (_) { ok = false; }
    }
    if (ok) el.classList.add('lg-refract');
    else el.classList.remove('lg-refract');
    inst.lensGlass = ok;
  }

  /* ================================================================
     镜片形变（gel）—— iOS 的「跨项拉伸/挤压」
     ================================================================
     iOS 的镜片不是一块刚性滑块：它在移动时**沿运动方向拉长、垂直方向压扁**，
     并保持**面积不变**；停下时回弹到原形。实测记录里称为 gel
     （「it flattens by about 5% at 300 dp a second and rounds back up when it stops」）。

     这里用同一套规则，但因为镜片是**纵向**胶囊里的元素、
     运动方向是**水平**的，所以：
       · 水平方向拉长（scaleX > 1）
       · 垂直方向压扁（scaleY < 1）
       · scaleX × scaleY ≈ 1（等面积），视觉上「被拉成橡皮泥」而不是「变大」

     ⚠️ 为什么必须用「速度」而不是「位移」：
       用位移做形变，镜片停在两个项之间时会保持变形，看起来像卡住了；
       iOS 的形变是**速度驱动**的 —— 动得越快越扁，停下来立刻回弹。
       这也是「gel」与「缩放动画」的本质区别。

     ⚠️ 形变用 CSS 变量 + transform，不碰 width/height：
       改 width/height 会触发布局重排（layout thrashing），
       而 transform 走合成器，60fps 下更稳。
     形变范围刻意克制（最大约 1.28 / 0.78）：iOS 的镜片是「轻微」形变，
     过度拉伸会显得廉价、像果冻而不是玻璃。
     ================================================================ */

  /* 形变常量 */
  var GEL_MAX_STRETCH = 0.28;   /* 最大水平拉伸比例（1 + 0.28 = 1.28×） */
  var GEL_REF_SPEED = 1.6;      /* 达到最大拉伸所需的参考速度（px/ms） */
  var GEL_HALFLIFE = 55;        /* 停止后速度衰减的**半衰期**（ms） */
  var GEL_EPSILON = 0.0015;     /* 小于此值视为已静止，直接归零 */

  /**
   * 计算当前速度对应的形变量，并把变换写到镜片上。
   *
   * @param {number} speed  水平速度（px/ms，带符号）
   * @param {boolean} live  true = 正在移动（用平滑衰减）；false = 直接归零
   */
  function applyLensGel(speed, live) {
    if (!inst || !inst.lensEl) return;
    var stretch = 0;
    if (live && speed) {
      /* 速度 → 拉伸量：归一化后开方，让低速时也有可感知的形变，
         高速时收敛到上限（不开方的话低速几乎看不出形变）。 */
      var norm = Math.min(Math.abs(speed) / GEL_REF_SPEED, 1);
      stretch = Math.sqrt(norm) * GEL_MAX_STRETCH;
    }
    if (Math.abs(stretch) < GEL_EPSILON) {
      inst.lensEl.style.setProperty('--gel-sx', '1');
      inst.lensEl.style.setProperty('--gel-sy', '1');
      inst.lensEl.classList.remove('fab-lens-gel');
      return;
    }
    var sx = 1 + stretch;
    /* 等面积：压扁量 = 1 / 拉伸量，视觉上像被拉长的液体 */
    var sy = 1 / sx;
    inst.lensEl.style.setProperty('--gel-sx', sx.toFixed(4));
    inst.lensEl.style.setProperty('--gel-sy', sy.toFixed(4));
    inst.lensEl.classList.add('fab-lens-gel');
  }

  /** 停止形变并归零 */
  function resetLensGel() {
    if (inst) {
      inst.gelSpeed = 0;
      inst.gelRaf = null;
      /* rAF 可能在 destroy 后才跑到这一帧 → 用 inst 判空兜底 */
    }
    if (!inst || !inst.lensEl) return;
    inst.lensEl.style.setProperty('--gel-sx', '1');
    inst.lensEl.style.setProperty('--gel-sy', '1');
    inst.lensEl.classList.remove('fab-lens-gel');
    notifyLensResized();
  }

  /**
   * 通知液态玻璃引擎：镜片宽度变了，位移图需要重建。
   *
   * 只在真折射（.lg-refract）生效时才有意义。
   * 走引擎的尾随防抖（140ms），不会每帧重算 —— 形变期间一直变宽变窄，
   * 每帧重算位移图会直接掉帧。
   */
  function notifyLensResized() {
    if (!inst || !inst.lensEl || !inst.lensGlass) return;
    var engine = global.HarmoniaLiquidGlassV2;
    if (engine && typeof engine.refreshElement === 'function') {
      try { engine.refreshElement(inst.lensEl); } catch (_) { /* 忽略 */ }
    }
  }

  /**
   * 每帧衰减速度并重新应用形变。
   *
   * 为什么用 rAF 而不是 CSS transition：
   形变需要**连续跟随速度变化**（快速拖 vs 慢速拖观感不同），
   CSS transition 只能做「从 A 到 B」的插值，做不出这种速度响应。
   
   ⚠️ 衰减必须按**真实经过时间**算（半衰期），不能按帧数算：
      早期写法 `speed *= 0.82` 是「每帧」衰减，在 60fps 下约 10 帧（160ms）
      回弹完 —— 但 rAF 的帧率并不稳定（无头浏览器里会被节流到 30fps 甚至更低，
      低电量/后台标签页同样如此），按帧衰减会变成「几十毫秒」或「好几秒」，
      观感完全不可控。实测：按帧衰减时停下 400ms 后仍停在 sx=1.05。
   */
  function tickLensGel() {
    if (!inst || inst.gelRaf === null) return;

    var now = (global.performance && global.performance.now)
      ? global.performance.now() : Date.now();
    var dt = inst.gelLastTick === null ? 16 : (now - inst.gelLastTick);
    inst.gelLastTick = now;
    /* 防御：标签页切回来时 dt 可能是好几秒，夹到 100ms 避免一帧归零的跳变 */
    if (dt > 100) dt = 100;
    if (dt < 1) dt = 1;

    /* 半衰期衰减：经过 GEL_HALFLIFE 毫秒后速度减半 */
    var decay = Math.pow(0.5, dt / GEL_HALFLIFE);
    inst.gelSpeed *= decay;

    if (Math.abs(inst.gelSpeed) < GEL_EPSILON) {
      inst.gelRaf = null;
      resetLensGel();
      return;
    }
    applyLensGel(inst.gelSpeed, true);
    /* 形变缩小后，原先被夹紧的位置需要「松开」一点。
       例：快速拖到右端时镜片被夹在边界内（宽度按 1.28× 算），
       停下后形变衰减到 1.0，宽度变窄 —— 此时 left 可以更靠右了。
       不重夹的话镜片会「卡」在偏左的位置，回弹后看起来没贴到手指处。

       ⚠️ 这里必须用**原始指针位置** inst.pointerX 重新夹，
          不能用 gelLastX —— 后者已经是「夹紧后的中心」，
          拿它再夹一次会形成反馈循环：夹紧→形变→再夹紧→… 导致抖动。 */
    if (inst.moved && inst.lensEl && inst.pointerX !== null) {
      var tr2 = inst.track.getBoundingClientRect();
      inst.lensEl.style.left = (clampLensX(inst.pointerX) - tr2.left) + 'px';
    }
    inst.gelRaf = global.requestAnimationFrame(tickLensGel);
  }

  /** 记录一次移动的速度，并驱动形变。
   *
   * @param {number} actualCenter  镜片**实际所在**的中心 x（已夹紧后的值）
   *
   * ⚠️ 这里传入的必须是「夹紧后的实际位置」，不能是原始指针 x。
   *    原因：镜片拖到胶囊两端后会被夹住不再移动，但指针仍在往外走 ——
   *    若按指针速度算形变，就会出现「位置不动、形变却在抖」的原地抽搐
   *    （用户实测报「拖到两边尽头继续拖会鬼畜」）。
   *    用实际位置算：贴边后位移为 0 → 速度为 0 → 形变自然回到 1/1。
   */
  function updateLensGel(actualCenter) {
    if (!inst || !inst.lensEl) return;
    var now = (global.performance && global.performance.now)
      ? global.performance.now() : Date.now();
    if (inst.gelLastT !== null) {
      var dt = now - inst.gelLastT;
      /* dt 的正常范围很宽：
         · dt 极小（同一帧内的多个 move）→ 跳过，避免速度爆表
         · dt 很大（掉帧、后台标签页、主线程卡顿）→ **仍然计算**，
           因为那确实是「镜片走了这么远、花了这么久」，速度低就该形变小。
           早期写法用 `dt < 200` 一刀切，导致慢速拖动（>200ms/次）
           完全测不到形变 —— 而慢速拖动恰恰是需要「轻微形变」的场景。 */
      if (dt > 0 && dt <= 1000) {
        var v = (actualCenter - inst.gelLastX) / dt;
        inst.gelSpeed = v;
        applyLensGel(v, true);
        if (inst.gelRaf === null) {
          inst.gelRaf = global.requestAnimationFrame(tickLensGel);
        }
      }
    }
    inst.gelLastX = actualCenter;
    inst.gelLastT = now;
  }

  /** 把镜片移到某一项的中心（相对轨道坐标），并夹紧在胶囊内部 */
  function moveLensToItem(item) {
    if (!item || !inst.lensEl) return;
    var tr = inst.track.getBoundingClientRect();
    var r = item.getBoundingClientRect();
    var centerX = r.left + r.width / 2;
    inst.lensEl.style.left = (clampLensX(centerX) - tr.left) + 'px';
  }

  function showLens(item) {
    ensureLens();
    moveLensToItem(item);
    /* 新按下 → 形变状态复位，避免沿用上一次拖动的残留速度 */
    inst.gelSpeed = 0;
    inst.gelLastTick = null;
    if (inst.gelRaf !== null) {
      global.cancelAnimationFrame(inst.gelRaf);
      inst.gelRaf = null;
    }
    resetLensGel();
    /* 用**按下点**作为速度计算的基准采样点。
       若留空（null），第一次 pointermove 只能记基准、算不出速度 ——
       用户按下后立刻快速拖动时，头一格看不出形变，观感上像「形变延迟启动」。
       这里补上基准，第一次 move 就能算出真实速度。 */
    inst.gelLastX = inst.startX;
    inst.pointerX = inst.startX;
    inst.gelLastT = (global.performance && global.performance.now)
      ? global.performance.now() : Date.now();
    suspendSelection();            /* 只允许一个深色块：胶囊让位给镜片 */
    inst.menu.classList.add('fab-lens-on');
  }

  function hideLens() {
    if (!inst.lensEl) return;
    if (inst.gelRaf !== null) {
      global.cancelAnimationFrame(inst.gelRaf);
      inst.gelRaf = null;
    }
    resetLensGel();
    inst.menu.classList.remove('fab-lens-on');
    resumeSelection();             /* 归还静止胶囊 */
  }

  /* ---------- 拖动预览（松手会选它） ---------- */

  function setPreview(el) {
    if (inst.previewEl === el) return;
    if (inst.previewEl) inst.previewEl.classList.remove('fab-preview');
    inst.previewEl = el || null;
    if (inst.previewEl) inst.previewEl.classList.add('fab-preview');
  }

  /**
   * 拖动选择的**候选元素**，按视觉顺序从左到右：
   *   [播放列表按钮] + 各可见功能项
   *
   * 为什么要把播放列表按钮也算进来：
   * 它是栏内的第 1 项（用户要求塞进胶囊），若只拿 `.fab-item` 当候选，
   * 指针拖到最左侧时「最近的 .fab-item」永远是第一个功能项（分享），
   * 于是松手会打开分享 —— 用户实测报「拖到最左边松手，打开的却是分享页面」。
   *
   * 播放列表按钮是 `.menu-toggle`（不是 .fab-item），所以单独补进来。
   */
  function pickCandidates() {
    var out = [];
    if (inst.playlistBtn && isVisible(inst.playlistBtn)) out.push(inst.playlistBtn);
    var items = visibleItems();
    for (var i = 0; i < items.length; i++) out.push(items[i]);
    return out;
  }

  /**
   * 指针水平位置最近的项。
   *
   * 只比水平距离：菜单栏是横向的，纵向位移不参与选择
   * （手指按住上下抖不该换项）。隐藏项已被过滤。
   */
  function itemAt(clientX) {
    var items = pickCandidates();
    var best = null;
    var bestD = Infinity;
    for (var i = 0; i < items.length; i++) {
      var r = items[i].getBoundingClientRect();
      var d = Math.abs(clientX - (r.left + r.width / 2));
      if (d < bestD) { bestD = d; best = items[i]; }
    }
    return best;
  }

  /* ---------- 激活 ---------- */
  function activate(el) {
    if (!el) return;
    if (!isVisible(el)) return;            /* 隐藏格不可激活（MV 关闭 / 移动端 pip） */

    /* 播放列表按钮：它不是功能项（没有 data-action），
       它的行为由 main.js 绑定的 click 监听（openSidebar）负责 ——
       这里直接「点它一下」即可，不绕开原有逻辑、也不重复实现。
       注意不能调 setSelected()：它不是 .fab-item，不参与选中胶囊。 */
    if (el === inst.playlistBtn) {
      el.click();
      return;
    }

    var action = el.getAttribute('data-action');
    if (!action) return;
    /* 先记选中，再分发动作：即使动作会打开模态、抛错，选中态也已经落地 */
    setSelected(el, true);
    if (inst.opts.onActivate) inst.opts.onActivate(action, el);
  }

  /* ---------- 键盘 ---------- */
  function focusItem(item) {
    if (!item) return;
    item.focus({ preventScroll: true });
  }

  function onKeyDown(e) {
    var key = e.key;
    if (key !== 'ArrowLeft' && key !== 'ArrowRight' &&
        key !== 'Enter' && key !== ' ') return;

    var items = pickCandidates();   /* 播放列表按钮 + 各可见功能项，与拖动选择同一套候选 */
    if (!items.length) return;

    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      var cur = items.indexOf(global.document.activeElement);
      if (cur < 0) return;                 /* 焦点不在栏内 → 交还给页面 */
      e.preventDefault();
      var next = clamp(cur + (key === 'ArrowRight' ? 1 : -1), 0, items.length - 1);
      focusItem(items[next]);
      return;
    }

    var el = e.target;
    if (el && el.classList &&
        (el.classList.contains('fab-item') || el === inst.playlistBtn)) {
      e.preventDefault();
      activate(el);
    }
  }

  /**
   * 把镜片的中心 x 限制在**胶囊内部**。
   *
   * 为什么要夹紧：镜片是「选中指示器」，它必须始终落在胶囊内部 ——
   * iOS 的镜片永远在栏体里滑动，**不会跑到栏外**。
   * 早期实现直接把指针的原始 x 交给镜片，指针拖出胶囊后镜片就跟着飘到栏外，
   * 看起来像一个可以拖走的独立浮块（用户实测报「你的镜片可以被拖出胶囊」）。
   *
   * ⚠️ 边界基准是**胶囊体 `#fabMenu`**，不是 `#fabTrack`：
   * 胶囊有 `padding: 0 8px`，轨道比胶囊窄 16px。若按轨道夹，
   * 镜片边缘仍会探出胶囊圆角约 8~9px（实测确认）。
   *
   * 注：这里**不需要补偿缩放**。栏体早期在按下时用过 transform: scale(1.05)，
   * 那时必须按缩放比换算 getBoundingClientRect（否则按下瞬间镜片溢出 19px）；
   * 但用户明确要求「不要让底部的胶囊缩放」，缩放已移除，
   * 栏体 transform 恒为 translateX(-50%)，clientWidth 就是布局宽度。
   */
  function clampLensX(centerX) {
    if (!inst.lensEl) return centerX;

    /* ⚠️ 边界必须用**内容区**（content box）算，而且左右要用同一套坐标。
       踩过的坑（用户实测报「左边有距离、右边贴边」）：
       getBoundingClientRect() 返回的是**边框外框**（box-sizing:border-box
       下含 1px border），而 paddingLeft/Right 是**相对内容盒**的 ——
       两个坐标系混用会让左右各差 1px(border) + 8px(padding) 的量算得不一样，
       左侧留 18px、右侧只剩 0px（实测确认）。

       正确做法：直接用 clientLeft / clientWidth —— 它们给出「边框内侧」的
       内容区起止，天然排除了 border，且左右对称。
       镜片是 position:absolute 定位于 track（track 在胶囊内容区内），
       所以这里是同构坐标。 */
    var barContentW = inst.menu.clientWidth;                  /* 内容区宽（不含 border） */
    var barContentLeft = inst.menu.getBoundingClientRect().left + inst.menu.clientLeft;

    /* ⚠️ 必须用**形变后**的宽度：gel 把镜片横向拉长（最大 1.28×）时，
       若仍按静态宽度 76 算半宽，拉长的部分会探出胶囊边界
       （实测：快速拖到右端时溢出 2px）。offsetWidth 不含 transform，
       所以这里乘上当前的 --gel-sx。 */
    var baseW = inst.lensEl.offsetWidth || 76;
    var gelSx = 1;
    try {
      var sxVar = global.getComputedStyle(inst.lensEl).getPropertyValue('--gel-sx');
      var parsedSx = parseFloat(sxVar);
      if (parsedSx > 0) gelSx = parsedSx;
    } catch (_) { /* 取不到按 1 */ }
    var lensW = baseW * gelSx;

    var halfLens = lensW / 2;
    var cxCenter = barContentLeft + barContentW / 2;
    var minX = cxCenter - barContentW / 2 + halfLens;
    var maxX = cxCenter + barContentW / 2 - halfLens;

    if (maxX < minX) return cxCenter;     /* 极窄屏兜底：居中 */
    return Math.min(Math.max(centerX, minX), maxX);
  }

  /* ---------- 指针手势 ---------- */
  function onPointerDown(e) {
    if (e.button !== undefined && e.button !== 0) return;
    var t = e.target;
    var item = t && t.closest && t.closest('.fab-item');
    /* 播放列表按钮同样要能被「按下 — 拖动 — 松手」：
       它是栏内第 1 项，但类名是 .menu-toggle（不是 .fab-item），
       所以必须单独识别 —— 否则点它（无位移）时这里直接 return，
       既不会升起镜片、也不会在 pointerup 里 activate，
       而原生 click 又被下面的 preventDefault 挡掉 → 按钮彻底失灵。 */
    var isPlaylist = !item && inst.playlistBtn &&
                     t && t.closest && t.closest('.menu-toggle') === inst.playlistBtn;
    if (!item && !isPlaylist) return;
    if (item && !isVisible(item)) return;  /* 隐藏项不响应 */

    inst.pointerId = e.pointerId;
    inst.startX = e.clientX;
    inst.startY = e.clientY;
    inst.pressTarget = item || inst.playlistBtn;
    inst.moved = false;

    /* 按下即升起镜片：落到按下的那一项上（iOS 的 touch-down 行为） */
    showLens(inst.pressTarget);
    setPreview(inst.pressTarget);

    try { t.setPointerCapture(e.pointerId); } catch (_) {}
    e.preventDefault();
  }

  function onPointerMove(e) {
    if (inst.pointerId === null || e.pointerId !== inst.pointerId) return;
    var dx = e.clientX - inst.startX;
    var dy = e.clientY - inst.startY;

    if (!inst.moved && Math.max(Math.abs(dx), Math.abs(dy)) > TAP_THRESHOLD) {
      inst.moved = true;
      inst.menu.classList.add('fab-pressing');
    }

    if (inst.moved) {
      /* 顺序很重要：**先算形变、再夹紧**（形变会改变镜片宽度，见下方注释）。
         但这里有一个更关键的判断：形变必须按**镜片的实际位移**算，
         而不是指针位移 —— 见 updateLensGel 的说明。 */
      var tr = inst.track.getBoundingClientRect();
      inst.pointerX = e.clientX;                 /* 记原始指针位置供 rAF 重夹用 */
      var desiredCenter = clampLensX(e.clientX);
      if (inst.lensEl) {
        inst.lensEl.style.left = (desiredCenter - tr.left) + 'px';
      }
      /* 把「夹紧后的实际中心」喂给形变计算：
         镜片已经贴住边界时，指针再往外拖，镜片并不移动 ——
         此时若仍按指针速度算形变，就会「位置不动、形变来回抖」，
         视觉上就是原地抽搐（用户实测报「拖到尽头继续拖会鬼畜」）。
         用实际位置算，贴边后速度为 0，形变自然衰减归零。 */
      updateLensGel(desiredCenter);
      setPreview(itemAt(e.clientX));
    }
    e.preventDefault();
  }

  function onPointerUp(e) {
    if (inst.pointerId === null || e.pointerId !== inst.pointerId) return;
    var moved = inst.moved;
    var pressed = inst.pressTarget;
    /* 松手位置是最终裁决：真实鼠标往往在同位置补一个 move，
       但触摸抬起/快速拖放时松手点可能比最后一次 move 更远。 */
    var target = moved ? (itemAt(e.clientX) || pressed) : pressed;

    inst.pointerId = null;
    inst.moved = false;
    inst.pressTarget = null;
    inst.menu.classList.remove('fab-pressing');
    hideLens();
    setPreview(null);

    if (!target) return;
    activate(target);
  }

  function onPointerCancel(e) {
    if (inst.pointerId !== null && e.pointerId !== inst.pointerId) return;
    inst.pointerId = null;
    inst.moved = false;
    inst.pressTarget = null;
    inst.menu.classList.remove('fab-pressing');
    hideLens();
    setPreview(null);
  }

  /* ---------- 生命周期 ---------- */
  function init(options) {
    if (inst) destroy();
    var menu = global.document.getElementById('fabMenu');
    var viewport = global.document.getElementById('fabViewport');
    var track = global.document.getElementById('fabTrack');
    if (!menu || !viewport || !track) return;

    inst = {
      menu: menu, viewport: viewport, track: track,
      opts: options || {},
      pointerId: null, startX: 0, startY: 0,
      pressTarget: null, moved: false,
      previewEl: null, lensEl: null, selectedEl: null, suspendedEl: null,
      /* 形变（gel）状态：上次采样的时间/位置、当前速度、rAF 句柄、上次 tick 时间 */
      gelLastX: null, gelLastT: null, gelSpeed: 0, gelRaf: null, gelLastTick: null,
      /* 原始指针 x（未夹紧）：形变衰减时重算位置要用它，
         用夹紧后的值会形成反馈循环导致抖动 */
      pointerX: null,
      /* 镜片是否已接上真折射（.lg-refract）。false 时走 CSS 光学模拟。 */
      lensGlass: false,
      glassObserver: null
    };

    /* 具名函数存进 inst —— destroy() 靠这些引用真正解绑。
       （若用匿名函数，removeEventListener 拿不到同一引用，解绑会静默失败。） */
    inst.onMenuPointerDown = onPointerDown;
    inst.onMenuPointerMove = onPointerMove;
    inst.onMenuPointerUp = onPointerUp;
    inst.onMenuPointerCancel = onPointerCancel;
    inst.onKeyDown = onKeyDown;
    /* MV 开关切换会改变可见项数 → 选中项可能被隐藏，需要重新落位 */
    inst.onItemsMutate = function () {
      if (inst.selectedEl && !isVisible(inst.selectedEl)) restoreSelection();
    };

    /* 先把播放列表按钮移进轨道（成为栏内第 1 项），再补标签 ——
       顺序不能反：ensureLabels 会给它补 .fab-label，
       若此时它还在栏外，标签虽然也会补上，但布局上下文不同，白排一次。 */
    adoptPlaylistToggle();
    ensureLabels();
    restoreSelection();

    /* 用户可能在设置里切换「经典 / 折射」玻璃样式。
       镜片的材质需要跟着变（见 applyLensGlass 的说明）：
       切到折射 → 尝试动态注册真折射；切回经典 → 拆掉、回退 CSS 光学。
       用 MutationObserver 监听 <html data-glass-style>，比在 main.js 里
       埋钩子更解耦（main.js 是双源分叉文件，能不动就不动）。 */
    inst.glassObserver = null;
    if (global.MutationObserver) {
      inst.glassObserver = new global.MutationObserver(function () {
        if (inst && inst.lensEl) applyLensGlass(inst.lensEl);
      });
      inst.glassObserver.observe(global.document.documentElement, {
        attributes: true,
        attributeFilter: ['data-glass-style']
      });
    }

    global.document.addEventListener('keydown', inst.onKeyDown);
    /* 监听器挂在**栏体**上：图标与标签都是它的后代 */
    menu.addEventListener('pointerdown', inst.onMenuPointerDown);
    menu.addEventListener('pointermove', inst.onMenuPointerMove);
    menu.addEventListener('pointerup', inst.onMenuPointerUp);
    menu.addEventListener('pointercancel', inst.onMenuPointerCancel);

    /* 窗口尺寸变化 → 栏宽会变。播放列表按钮已在栏内（flex 布局），
       不需要重新定位；但 Font Awesome 可能在这个时机才加载完成，重新检测一次。 */
    inst.onWinResize = function () { detectFontAwesome(); };
    global.addEventListener('resize', inst.onWinResize);

    /* 常驻可见 → 所有项都可聚焦（先于 MutationObserver 处理，避免依赖其内部作用域）。
       播放列表按钮在 main.html 里原本就带 tabindex="0"（它以前是独立圆钮），
       这里统一再设一次，保证它与功能项的焦点顺序一致。 */
    var all = track.querySelectorAll('.fab-item');
    for (var j = 0; j < all.length; j++) all[j].setAttribute('tabindex', '0');
    if (inst.playlistBtn) inst.playlistBtn.setAttribute('tabindex', '0');

    if (global.MutationObserver) {
      inst.mo = new global.MutationObserver(inst.onItemsMutate);
      for (var i = 0; i < all.length; i++) {
        inst.mo.observe(all[i], { attributes: true, attributeFilter: ['style'] });
      }
    }

    /* 兼容：调用方可能依赖「展开」回调；常驻栏恒为展开态，通知一次 true */
    if (inst.opts.onExpand) inst.opts.onExpand(true);

    /* Font Awesome 是从 CDN 异步加载的 → 必须检测它到底有没有生效。
       检测放在首帧之后（等 preload 的 onload 完成），
       并在 document.fonts.ready 后再补一次（字体文件下载比 CSS 更晚）。 */
    detectFontAwesome();
    if (global.requestAnimationFrame) {
      global.requestAnimationFrame(function () {
        if (!inst) return;
        detectFontAwesome();
      });
    }
    if (global.document.fonts && global.document.fonts.ready &&
        typeof global.document.fonts.ready.then === 'function') {
      global.document.fonts.ready.then(function () {
        if (!inst) return;
        detectFontAwesome();
      });
    }
  }

  function destroy() {
    if (!inst) return;
    global.document.removeEventListener('keydown', inst.onKeyDown);
    inst.menu.removeEventListener('pointerdown', inst.onMenuPointerDown);
    inst.menu.removeEventListener('pointermove', inst.onMenuPointerMove);
    inst.menu.removeEventListener('pointerup', inst.onMenuPointerUp);
    inst.menu.removeEventListener('pointercancel', inst.onMenuPointerCancel);
    if (inst.mo) { inst.mo.disconnect(); inst.mo = null; }
    if (inst.glassObserver) { inst.glassObserver.disconnect(); inst.glassObserver = null; }
    /* 播放列表按钮是**原本就存在**于 main.html 的元素，我们只是把它挪进了
       #fabTrack。销毁时把它移回原来的位置（#fabMenu 之前），
       否则 destroy 后它会留在栏里、而栏体样式已撤，布局会错乱。 */
    if (inst.playlistBtn && inst.menu && inst.menu.parentNode) {
      var pbtn = inst.playlistBtn;
      if (pbtn.parentNode === inst.track) {
        inst.menu.parentNode.insertBefore(pbtn, inst.menu);
      }
      /* 清掉我们补的标签，恢复它原本的「只有图标」形态 */
      var lbl = pbtn.querySelector('.fab-label');
      if (lbl && lbl.parentNode) lbl.parentNode.removeChild(lbl);
      inst.playlistBtn = null;
    }
    if (inst.onWinResize) { global.removeEventListener('resize', inst.onWinResize); inst.onWinResize = null; }
    /* 形变的 rAF 必须取消，否则销毁后仍在跑、并读已置空的 inst */
    if (inst.gelRaf !== null) {
      global.cancelAnimationFrame(inst.gelRaf);
      inst.gelRaf = null;
    }
    /* 镜片若注册进液态玻璃引擎，必须注销，否则 filter 与 ResizeObserver 会泄漏 */
    if (inst.lensEl && inst.lensGlass) {
      var engine = global.HarmoniaLiquidGlassV2;
      if (engine && typeof engine.unregisterElement === 'function') {
        try { engine.unregisterElement(inst.lensEl); } catch (_) { /* 忽略 */ }
      }
    }
    if (inst.lensEl && inst.lensEl.parentNode) {
      inst.lensEl.parentNode.removeChild(inst.lensEl);
    }
    if (inst.selectedEl) inst.selectedEl.classList.remove('fab-selected');
    if (inst.previewEl) inst.previewEl.classList.remove('fab-preview');
    if (inst.menu) inst.menu.classList.remove('fab-pressing', 'fab-lens-on');
    /* 清掉检测时给 <html> 加的类，避免污染页面其它部分 */
    if (global.document.documentElement) {
      global.document.documentElement.classList.remove('no-fa');
      var rootStyle = global.document.documentElement.style;
      rootStyle.removeProperty('--fab-bar-left');
      rootStyle.removeProperty('--fab-bar-h');
      rootStyle.removeProperty('--fab-bar-bottom');
    }
    inst = null;
  }

  global.HarmoniaFabIsland = { init: init, destroy: destroy };
})(window);
