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
    'lyrics': '歌词',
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
       改用「实测」——量一个已知图标的**字形宽度**是否与 fallback 字体不同。
       ⚠️ 原实现只判 r.width > 0，但 <i> 是内联元素，FA 未加载时仍按正文
       字体渲染出非零宽度 → 永远误判为「正常」，.no-fa 永不生效（审查报告 E1）。
       正确判据：比较 FA 字体与 fallback 字体下的宽度差，
       并用 document.fonts.check 交叉验证。 */
    /* 退一步：样式表读不到（FA 来自跨域 CDN，cssRules 会抛 SecurityError）时的实测。
       ⚠️ 关键教训（实测踩过两次）：
       ① 不能拿 .fab-item i 当探针 —— FAB 切到「图标+标签」布局后，图标在
          no-fa / 窄屏下本就被 CSS 隐藏，宽度恒为 0，会自噬式误判成「FA 缺失」，
          进而给 <html> 加 .no-fa，把**全站图标**一起 display:none。
       ② 不能用「字体未就绪」推定缺失 —— 字体是异步下载的，
          detectFontAwesome 的前几次调用必然还在加载中。
       因此改为：优先用 canvas 直接比对字形宽度（同步、无布局依赖），
       并有任一项证据指向「可用」即判正常。宽进严出，宁可漏报不可误杀。 */
    if (!ok) {
      var distinctGlyphs = false;
      var canvasUnavailable = false;
      try {
        var cv = global.document.createElement('canvas');
        var ctx = cv.getContext && cv.getContext('2d');
        if (!ctx) {
          canvasUnavailable = true;
        } else {
          var glyph = '\uf04b'; /* fa-play：所有 FA 版本都存在该码点 */
          ctx.font = '32px "Font Awesome 6 Free", sans-serif';
          var wFa = ctx.measureText(glyph).width;
          ctx.font = '32px sans-serif';
          var wSans = ctx.measureText(glyph).width;
          /* 两套字体下宽度不同 → FA 字体确实生效 */
          distinctGlyphs = Math.abs(wFa - wSans) > 0.5;
        }
      } catch (_) { canvasUnavailable = true; }

      /* document.fonts.check 只作为正向证据（true 即正常），不用它的 false 否定 */
      var fontReady = false;
      try {
        if (global.document.fonts && typeof global.document.fonts.check === 'function') {
          fontReady = global.document.fonts.check('32px "Font Awesome 6 Free"') ||
                      global.document.fonts.check('32px "Font Awesome 6 Brands"');
        }
      } catch (_) { /* 忽略 */ }

      /* 判定（以 canvas 实测为**唯一**可信信号）：
         实测结论 —— document.fonts.check() 在「字体从未被请求」时返回 true
         （阻断 CDN 后仍为 true），**不可作为判据**，只能作调试参考。
         可靠信号只有 canvas：同一码点在 FA 字体与 sans-serif 下宽度是否不同。
         阻断 FA 时二者同为 32px（distinct=false）；正常加载时 FA 会给出不同宽度。
         因此：distinctGlyphs 为 true → 正常；为 false 且页面图标实测宽度为 0 → 缺失。
         （canvas 不可用的极端环境才回退到 fontReady，宁可漏报不误杀。） */
      if (distinctGlyphs) {
        ok = true;
      } else if (fontReady && canvasUnavailable) {
        ok = true;
      } else {
        /* canvas 说「无差异」：再看是否有任何非 FAB 的图标真的渲染出了宽度 */
        var otherProbe = null;
        try {
          var all = global.document.querySelectorAll('i.fas, i.far, i.fab');
          for (var k = 0; k < all.length; k++) {
            if (all[k].closest && all[k].closest('.fab-item')) continue;
            var rr = all[k].getBoundingClientRect();
            if (rr.width > 0 && rr.height > 0) { otherProbe = rr; break; }
          }
        } catch (_) { /* 忽略 */ }
        ok = !!otherProbe;
      }
    }    inst.fontAwesome = ok;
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
   * 镜片提起时把选中「让位」。
   *
   * ⚠️ 2026-11-14 修正：旧实现把选中元素存进 `suspendedEl`、松手后原样加回来，
   * 这条「借出—归还」的模型在**拖动改变选中项**时会留下残留高亮：
   *   resumeSelection() 归还的是**旧**的 suspendedEl，
   *   而 activate() 已经把 .fab-selected 给了**新**项
   *   → 两个项同时带 .fab-selected（真机复现：share 与 settings 同时高亮）。
   * 根因是「归还」这个动作本身就不该存在：选中态的唯一真相是 inst.selectedEl，
   * 镜片提起期间它已经是新项了，再回去加旧类的项就是错的。
   *
   * 现在的模型：
   *   · suspendSelection() = 只把**当前选中项**的类摘掉，并且**记住它**；
   *   · resumeSelection() = 用 inst.selectedEl（真相）重新挂，而不是用记下的旧元素。
   * 这样即使中间经历了任意次选中变更，收尾时也只会有一个高亮。
   */
  function suspendSelection() {
    if (inst.selectedEl) {
      inst.selectedEl.classList.remove('fab-selected');
      /* suspendedEl 仅用于「松手后要恢复到哪一项」的兜底，
         真正恢复时不看它，而是看 inst.selectedEl（见 resumeSelection）。 */
      inst.suspendedEl = inst.selectedEl;
    }
  }

  /**
   * 归还选中胶囊。
   *
   * ⚠️ 恢复目标必须是 `inst.selectedEl`（当前真相），**不是** `inst.suspendedEl`（旧元素）。
   * 用过 suspendedEl 就是上面记录的「两个高亮」bug。
   * 同时做一次全量清理：把任何还挂着 .fab-selected 的项都摘掉，
   * 保证「任何时刻页面上只有一个选中块」这条硬约束**不依赖**调用顺序就成立。
   */
  function resumeSelection() {
    /* 全量清理：宁可多摘，不可残留（残留就是用户看到的那个"假镜片"） */
    if (inst.track) {
      var all = inst.track.querySelectorAll('.fab-item');
      for (var i = 0; i < all.length; i++) {
        if (all[i] !== inst.selectedEl) all[i].classList.remove('fab-selected');
      }
    }
    inst.suspendedEl = null;
    if (inst.selectedEl) inst.selectedEl.classList.add('fab-selected');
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

  /**
   * 创建 / 复用镜片元素。
   *
   * 2026-11-14：镜片从「仅按下可见」改为**常驻**。
   * 它现在承载两件事：
   *   ① 静止态 = 常驻选中板（以选中项为位置，材质到 CSS 的 .fab-lens 里）；
   *   ② 按下态 = 溶胀成镜片（.fab-lens-on），并从板上"提起"一颗玻璃。
   *
   * 另外在镜片内挂一个「选中色图标副本」层（.fab-lens-clone），
   * 用来给 SVG 位移滤镜提供**可被弯折的内容**。
   * 为什么需要它：纯黑页面没有亮度梯度，位移型折射在常值场上是恒等变换
   * （实测：feDisplacementMap.scale 26→0，176,016 个像素逐像素差 0）。
   * 唯一能让折射可见的办法，是把栏内图标重绘一份进镜片里，让位移去弯它。
   */
  /**
   * 创建 / 复用镜片元素。
   *
   * 2026-12-12 第六次重做：镜片**不再常驻**，只在「按住」期间存在。
   * 静止态没有镜片 → 没有那块「压在图标上的深色圆盘」，
   * 也就没有用户反馈的「没有液态玻璃效果的常驻镜片」。
   *
   * DOM 结构（三层，比旧版多一层「玻璃层」）：
   *   .fab-lens              定位 + **整体缩放**（scale(--lens-sx/--lens-sy)）
   *     ├ .fab-lens-glass     镜片外观（底色/受光/投影）—— 跟着缩放
   *     └ .fab-lens-clone     SVG 滤镜 + 裁切（镜片形状）
   *        └ .fab-lens-clone-row  图标副本行 —— **反向缩放**抵消镜片的缩放
   *
   * 为什么副本行要反向缩放（关键几何修正）：
   *   镜片被压扁时，它盖住的图标也跟着被压扁 → 镜面里的图标与栏内图标
   *   纵向错位约 7px，且原件与副本叠成「重影」。
   *   物理上，玻璃被压扁时**背后的东西不会变形**，变形的是玻璃。
   *   所以副本行必须把镜片的缩放抵消掉（scale(1/S)），
   *   镜面里的图标才与栏内图标逐像素重合。
   *   见 layoutCloneRow() 的坐标契约。
   *
   * 另外在镜片内挂一个「选中色图标副本」层（.fab-lens-clone），
   * 用来给 SVG 位移滤镜提供**可被弯折的内容**。
   * 为什么需要它：纯黑页面没有亮度梯度，位移型折射在常值场上是恒等变换
   * （实测：feDisplacementMap.scale 26→0，176,016 个像素逐像素差 0）。
   * 唯一能让折射可见的办法，是把栏内图标重绘一份进镜片里，让位移去弯它。
   */
  function ensureLens() {
    if (inst.lensEl) return inst.lensEl;
    var el = global.document.createElement('div');
    el.className = 'fab-lens';
    el.setAttribute('aria-hidden', 'true');
    /* 挂在轨道里：它要跟着项的水平位置走 */
    inst.track.appendChild(el);
    inst.lensEl = el;

    /* 玻璃层：镜片的外观。独立成层是为了让它跟着镜片的缩放变形，
       而副本层必须**不**跟着变形（否则错位）。 */
    var glass = global.document.createElement('div');
    glass.className = 'fab-lens-glass';
    glass.setAttribute('aria-hidden', 'true');
    el.appendChild(glass);
    inst.glassEl = glass;

    /* 副本层：外层承载 SVG 滤镜（它是镜片尺寸，位移图与它对齐），
       内层由 layoutCloneRow() 定位与反向缩放。 */
    var clone = global.document.createElement('div');
    clone.className = 'fab-lens-clone';
    clone.setAttribute('aria-hidden', 'true');
    var row = global.document.createElement('div');
    row.className = 'fab-lens-clone-row';
    clone.appendChild(row);
    el.appendChild(clone);
    inst.cloneEl = clone;
    inst.cloneRow = row;

    applyLensGlass(el);
    /* 静止态镜片不可见，但元素必须存在（滤镜与几何要先备好） */
    applyCloneFilter(68, 56);
    return el;
  }

  /**
   * 给每一项补上文字标签的**副本**内容，并按**原件的实际几何**定位。
   *
   * 副本必须与栏上**同构**：同样的节点类型、同样的标签文字、同样的顺序。
   * 用 cloneNode(true) 而不是拼 innerHTML：Font Awesome 的
   * `<i class="fas fa-xxx">` 与播放列表的内联 SVG 是两类不同节点，
   * 克隆要保留原始类名，否则图标要么不渲染、要么丢 .no-fa 兜底。
   *
   * ⚠️ 2026-12-12 的关键修正：**副本按原件的实际位置与尺寸绝对定位**。
   *   旧实现让副本行「与轨道等宽 + 反向平移」，并把副本宽度写死 56/68px。
   *   两条在窄屏下都会错位（实测 dx 最大 -9.7px）：
   *     · 窄屏下播放列表按钮是 68px 宽、其余项是 56px —— 写死必错；
   *     · 副本行原本 `justify-content:center`，而轨道是左对齐，
   *       起点差 = (轨道宽 − 副本总宽)/2，桌面端实测 -8px。
   *   现在改为：每个副本取原件的**实际 rect**，写进内联 left/top/width/height。
   *   这样无论栏宽、项宽、可见项数怎么变，副本都与原件逐像素重合。
   */
  function syncCloneRow() {
    if (!inst || !inst.cloneRow) return;
    var row = inst.cloneRow;
    var src = pickCandidates();          /* [播放列表按钮] + 各可见功能项，与手势同一套顺序 */
    var key = src.map(function (el) {
      return el.getAttribute('data-action') || el.id || '?';
    }).join(',');
    if (inst.cloneSrcKey !== key) {
      inst.cloneSrcKey = key;
      while (row.firstChild) row.removeChild(row.firstChild);
      for (var i = 0; i < src.length; i++) {
        var c = src[i].cloneNode(true);
        /* 副本不参与交互，也不能重复 id（否则 #menuToggle 会出现两个） */
        c.removeAttribute('id');
        c.removeAttribute('tabindex');
        c.removeAttribute('role');
        c.removeAttribute('aria-label');
        c.setAttribute('aria-hidden', 'true');
        /* ⚠️ 副本顶层的类名**整体重建**，只留身份标记 .fab-lens-clone-item。
           原因：原件带 .fab-item / .menu-toggle，而 visibleItems() /
           pickCandidates() / itemAt() 都是 `track.querySelectorAll('.fab-item')`，
           副本同样在 track 子树内 —— 保留那几个类会让副本被当成真实项，
           项数翻倍（实测 6 → 11），命中判定全错，
           严重时 syncCloneRow 会克隆"克隆出来的项"形成自增殖。
           注意：`c.className = ...` 只影响**副本顶层**，
           内部 `<i class="fas fa-xxx">` 的 Font Awesome 类名不受影响
           （font-family 靠 .fas 提供，丢了图标就不可见）。 */
        c.className = 'fab-lens-clone-item';
        /* 标签类改名，避免与真实 .fab-label 混淆（否则 6 → 12） */
        var labs = c.querySelectorAll ? c.querySelectorAll('.fab-label') : [];
        for (var k = 0; k < labs.length; k++) {
          if (labs[k].classList) {
            labs[k].classList.remove('fab-label');
            labs[k].classList.add('fab-label-clone');
          }
        }
        row.appendChild(c);
      }
    }
    layoutCloneRow();
  }

  /**
   * 按原件的实际几何**逐项定位**副本，并让副本行反向缩放以抵消镜片的缩放。
   *
   * 坐标契约（三层变换，必须同时成立，缺一项就错位）：
   *
   *   ① .fab-lens-clone（镜片盒子，inset:0）吃 scale(--lens-sx, --lens-sy)
   *      —— 裁切窗口与被压扁的玻璃**同形**。
   *   ② .fab-lens-clone-row 位于 left:50% / top:50%
   *      ⇒ 行的原点 = 镜片的**中心**（与 ① 的缩放原点重合）。
   *      行吃 scale(1/S) 且 transform-origin: 0 0
   *      ⇒ 反向缩放绕行原点（= 镜片中心）发生，不甩偏。
   *   ③ 每个副本按「原件中心 − 镜片中心」的偏移绝对定位。
   *
   * 合成结果：副本在镜面里的落点 = 镜片中心 + (原件中心 − 镜片中心)
   *          = 原件中心。也就是**镜面里的图标与栏内图标逐像素重合**。
   *
   * ⚠️ 为什么必须反向缩放：玻璃被压扁时，**背后的东西不会变形**，
   *    变形的是玻璃。若不反向缩放，镜面里的图标就是「被压扁的图标」，
   *    与栏内图标纵向错位约 7px，且与原件叠成「重影」
   *    （用户实测反馈 ④-3「镜片内反射的图标与菜单底部的图标错位」）。
   */
  function layoutCloneRow() {
    if (!inst || !inst.cloneRow || !inst.lensEl) return;
    var row = inst.cloneRow;
    var lens = inst.lensEl;
    var tr = inst.track.getBoundingClientRect();

    /* 镜片中心（视口坐标）：style.left 是相对轨道左边缘的中心 x */
    var lensCx = inst.lensCenter === null || inst.lensCenter === undefined
      ? 0 : inst.lensCenter;
    var lensCenterAbsX = tr.left + lensCx;
    /* 镜片纵向居中于轨道（CSS: top:50% + translateY(-50%)） */
    var lensCenterAbsY = tr.top + tr.height / 2;

    /* ② 反向缩放：抵消镜片整体的 scale（1/S）。
       缩放量的真相在 inst.lensSx / inst.lensSy（由 applyLensGel 写入），
       不读回内联样式 —— 读回解析会引入浮点误差，
       且部分环境（测试桩）没有 style.getPropertyValue。 */
    var sx = inst.lensSx > 0 ? inst.lensSx : 1;
    var sy = inst.lensSy > 0 ? inst.lensSy : 1;
    row.style.setProperty('--lens-inv-sx', (1 / sx).toFixed(5));
    row.style.setProperty('--lens-inv-sy', (1 / sy).toFixed(5));

    /* ③ 逐个副本按「原件中心 − 镜片中心」的偏移绝对定位 */
    var kids = row.children;
    var src = pickCandidates();
    for (var i = 0; i < kids.length && i < src.length; i++) {
      var c = kids[i];
      var r = src[i].getBoundingClientRect();
      if (!r || !(r.width > 0)) continue;
      var dx = (r.left + r.width / 2) - lensCenterAbsX;
      var dy = (r.top + r.height / 2) - lensCenterAbsY;
      c.style.width = r.width + 'px';
      c.style.height = r.height + 'px';
      /* 副本盒子的左上角 = 它的中心 − 半宽/半高 */
      c.style.left = (dx - r.width / 2).toFixed(2) + 'px';
      c.style.top = (dy - r.height / 2).toFixed(2) + 'px';
    }
  }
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
     镜片的「真折射」——作用在镜片内的图标副本上
     ================================================================
     ⚠️ 2026-11-14 的关键修正：上面的 applyLensGlass 注册的是**镜片自身**，
        而镜片自身的 backdrop 是「栏体近不透明底色 + 页面背景」，纯黑页面上
        它是**常值场**，位移等于恒等变换（实测 scale 26→0 差 0 像素）。
        所以它不再承担"让折射可见"的职责，真正的折射由本函数作用在**副本**上完成。

     为什么不是 backdrop-filter：
       镜片的 backdrop 是页面背景（纯黑）+ 栏体 tint（常值），
       位移型折射在常值场上是数学恒等变换。实测：把 feDisplacementMap.scale
       从 26 改成 0，176,016 个像素逐像素差 0；同位置换成 blur(6px) 反而有
       mean 9.26 的差异 —— 也就是说「看起来像玻璃」其实是被糊出来的。

     为什么是副本 + filter：
       · 副本是**矢量内容**（图标字形 / 内联 SVG），有丰富梯度 → 位移可见；
       · `filter: url(#f)` 的 SourceGraphic 就是元素自身，不需要每帧拷贝页面背景，
         比 backdrop-filter 更便宜，且 **Safari / Firefox / Android WebView 也支持**
         （它们只拒绝 backdrop-filter: url()）；
       · 副本坐标与栏上原件逐像素对齐，位移图 (0,0,w,h) 直接对齐镜片盒子。

     实测（对照台 Harmonia/demos/liquid-lens-compare 的 tests/verify.cjs）：
       无副本方案   scale→0 差值 0 / 0
       副本 + 自滤镜 scale→0 差值 2.44 / 247.9
     ================================================================ */

  /* 镜片滤镜参数（与 css 的镜片尺寸保持一致）。
     scale 与 bezel 的配比决定观感，实测三档：
       · scale/bezel > 1.5 → 图标被撕成两半，像"坏掉了"；
       · scale/bezel ≈ 0.6 → 明显弯折但字形仍完整，最像玻璃；
       · scale/bezel < 0.2 → 几乎看不出（会误判成"折射无效"）。
     当前 5/16 ≈ 0.31：最大偏移 2.5px，在 20px 图标上是"四角内凹"那种柔和弯折。
     iOS 的弯折本来也是轻微的 —— 实测峰值位移 13~16dp 是在 48dp 控件上，
     换算到我们 80px 镜片约 3~4px。 */
  var LENS_FILTER = {
    scale: 5,        /* feDisplacementMap 的最大偏移 = scale/2 = 2.5px */
    bezel: 16,       /* 折射带宽度（px）：约短边的 1/5，只弯最外缘 */
    saturate: 1.15   /* 略微提饱和，让弯折更易读；不要开大，否则廉价 */
  };

  /**
   * 给副本层接 SVG 位移滤镜。
   *
   * 三条必须遵守的约束（都实际踩过）：
   *  1. **filter id 每次都要新建**。Chromium 会按 id 解析并缓存元素对 filter 的
   *     引用；若把旧 <filter> 从 <defs> 摘掉、再用同一个 id 插一个新的，
   *     已渲染元素仍指向那个被摘掉的节点 → 滤镜**静默失效**、画面逐像素不变。
   *     表现与"位移是恒等变换"完全一样，极易误判成物理限制。
   *  2. 滤镜**区域必须覆盖最大位移**：feDisplacementMap 的语义是 scale/2 的偏移，
   *     区域不够时边缘折射带会被截断（表现：只有中间一条有弯折）。
   *  3. 位移图尺寸必须与元素盒子一致（x=0,y=0,w=el.offsetWidth,h=el.offsetHeight），
   *     否则位移图被拉伸错位。
   */
  function applyCloneFilter(explicitW, explicitH) {
    if (!inst || !inst.cloneEl) return;
    var clone = inst.cloneEl;
    var engine = global.HarmoniaLiquidGlassV2;

    /* 环境不提供副本滤镜接口 → 不接。此时只剩 CSS 光学
       （受光亮线 + 描边 + 厚度阴影），仍然是「一块看得出边界的玻璃」，
       只是没有弯折。这是有意的降级，不是失败。 */
    if (!engine || typeof engine.cloneFilterId !== 'function') {
      clone.style.filter = '';
      return;
    }

    /* ⚠️ 必须显式传尺寸，不能读 offsetWidth：
       镜片在「板 76×64」与「镜片 84×80」之间是 110ms 的 CSS 过渡，
       过渡期间 offsetWidth 读到的是中间值 —— 用它建图会让位移图尺寸
       与实际盒子不符，边缘折射带错位。这里直接按目标态建图。 */
    var w = explicitW || (inst.lensEl ? inst.lensEl.offsetWidth : 0);
    var h = explicitH || (inst.lensEl ? inst.lensEl.offsetHeight : 0);
    if (!(w > 4) || !(h > 4)) return;   /* 尚未布局 */

    var fid = engine.cloneFilterId(w, h, LENS_FILTER);
    clone.style.filter = fid ? ('url(#' + fid + ')') : '';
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
  /* ================================================================
     镜片的两种形变：**按压**（press）与**速度**（gel）
     ================================================================
     iOS 的镜片不是一块刚性滑块：它在移动时**沿运动方向拉长、垂直方向压扁**，
     并保持**面积不变**；停下时回弹到原形。实测记录里称为 gel
     （「it flattens by about 5% at 300 dp a second and rounds back up when it stops」）。

     ⚠️ 2026-12-12 关键修正：用户要的是「**按着**就变扁」，
        而旧的 gel 是**速度驱动**的 —— 按住不动时速度为 0 → 形变归零，
        所以实际表现是「按住不变扁、拖动才变扁」，与用户诉求正好相反。
        现在拆成两层：
          · press：按压形变。**按下即生效**，与是否移动无关。
                   这才是用户要的「按着就变扁」。
          · gel  ：速度形变。拖动时的**附加**效果（叠乘在 press 之上）。
        合成：lens-sx = press-sx × gel-sx，lens-sy = press-sy × gel-sy。

     ⚠️ 为什么形变用 CSS 变量 + transform，不碰 width/height：
        改 width/height 会触发布局重排（layout thrashing），
        而 transform 走合成器，60fps 下更稳。
        形变范围刻意克制：iOS 的镜片是「轻微」形变，过度拉伸会显得廉价。
     ================================================================ */

  /* 按压形变常量：按住时镜片被「按扁」的比例 */
  var PRESS_SX = 1.06;       /* 按下时略微横向摊开（像手指压扁一颗玻璃珠） */
  var PRESS_SY = 0.86;       /* 纵向压扁到 86% —— 「按着就变扁」的观感 */

  /* 形变常量 */
  var GEL_MAX_STRETCH = 0.28;   /* 最大水平拉伸比例（1 + 0.28 = 1.28×） */
  var GEL_REF_SPEED = 1.6;      /* 达到最大拉伸所需的参考速度（px/ms） */
  var GEL_HALFLIFE = 55;        /* 停止后速度衰减的**半衰期**（ms） */
  var GEL_EPSILON = 0.0015;     /* 小于此值视为已静止，直接归零 */

  /**
   * 把「按压形变 × 速度形变」合成后写到镜片上。
   *
   * @param {number} speed  水平速度（px/ms，带符号）；0 表示没有速度形变
   * @param {boolean} live  true = 正在移动（用平滑衰减）；false = 直接归零
   *
   * 写出的变量：
   *   --lens-sx / --lens-sy     镜片**整体**的缩放（CSS 与副本行用它）
   *   --press-sx / --press-sy   按压形变分量（记录用，便于断言）
   *   --gel-sx / --gel-sy       速度形变分量（1/1 = 没有速度形变）
   *   副本行的 --lens-inv-sx/sy  反向缩放（抵消镜片的缩放，防止错位）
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
    var gelSx = 1, gelSy = 1;
    if (Math.abs(stretch) >= GEL_EPSILON) {
      gelSx = 1 + stretch;
      /* 等面积：压扁量 = 1 / 拉伸量，视觉上像被拉长的液体 */
      gelSy = 1 / gelSx;
      inst.lensEl.classList.add('fab-lens-gel');
    } else {
      inst.lensEl.classList.remove('fab-lens-gel');
    }

    /* ⚠️ press 是**恒定**的（按下就压扁），gel 是附加量，两者叠乘。
       副本行按最终的 --lens-* 反向缩放，镜面里的图标才不会被压扁。 */
    var lensSx = PRESS_SX * gelSx;
    var lensSy = PRESS_SY * gelSy;
    /* ⚠️ 缩放量**同时**记进 inst：它是「镜片当前缩放」的唯一真相。
       （不靠读回内联样式：getPropertyValue 在部分环境/测试桩上不可用，
        而且读回解析会引入浮点误差。） */
    inst.lensSx = lensSx;
    inst.lensSy = lensSy;
    inst.lensEl.style.setProperty('--gel-sx', gelSx.toFixed(4));
    inst.lensEl.style.setProperty('--gel-sy', gelSy.toFixed(4));
    inst.lensEl.style.setProperty('--press-sx', PRESS_SX.toFixed(4));
    inst.lensEl.style.setProperty('--press-sy', PRESS_SY.toFixed(4));
    inst.lensEl.style.setProperty('--lens-sx', lensSx.toFixed(4));
    inst.lensEl.style.setProperty('--lens-sy', lensSy.toFixed(4));
    /* 副本行反向缩放：抵消镜片整体的 scale，
       否则镜面里的图标跟着被压扁 → 与栏内图标错位（用户实测反馈 ④-3）。 */
    if (inst.cloneRow) {
      inst.cloneRow.style.setProperty('--lens-inv-sx', (1 / lensSx).toFixed(5));
      inst.cloneRow.style.setProperty('--lens-inv-sy', (1 / lensSy).toFixed(5));
    }
  }

  /**
   * 停止**速度**形变（保留按压压扁 —— 按住时镜片就该是扁的）。
   *
   * ⚠️ 旧实现在这里把 --gel-sx/--gel-sy 归零，同时也就把「按压」一起归零了。
   *    新实现里按压是**恒定**的（PRESS_SX / PRESS_SY），
   *    这里只把速度分量去掉 —— 松手前镜片仍然是扁的。
   */
  function resetLensGel() {
    if (inst) {
      inst.gelSpeed = 0;
      inst.gelRaf = null;
      /* rAF 可能在 destroy 后才跑到这一帧 → 用 inst 判空兜底 */
    }
    if (!inst || !inst.lensEl) return;
    applyLensGel(0, false);
    notifyLensResized();
  }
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
      /* 统一走 setLensCenter：它会同时把副本层按新位置反向平移。
         直接写 style.left 会让副本留在旧位置，拖动时副本与原件错位。 */
      setLensCenter(clampLensX(inst.pointerX));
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

  /**
   * 把镜片移到某个横向中心（相对轨道坐标），并夹紧在胶囊内部。
   *
   * 坐标语义（改之前必读）：
   *   · `lens.style.left` = 镜片的**中心 x**（相对轨道），不是左边缘。
   *     CSS 用 `transform: translate(-50%, -50%)` 把中心对到 left 上。
   *   · 镜片的**左边缘**（相对栏体 padding box）= 该中心 - 半宽，
   *     副本层按 -(这个左边缘) 反向平移即可与栏上原件重合。
   *
   * ⚠️ 为什么横向定位不用 margin：副本的反向平移量必须只由这一个数决定。
   * 早期镜片带 `margin-left: -38px`，反向量因此差 38px，副本整段错位
   * （实测位移信号掉到 1/5）。
   */
  /**
   * 把镜片移到某个横向中心（相对轨道坐标），并夹紧在候选项中心范围内。
   *
   * 坐标语义（改之前必读）：
   *   · `lens.style.left` = 镜片的**中心 x**（相对轨道），不是左边缘。
   *     CSS 用 `transform: translate(-50%, -50%)` 把中心对到 left 上。
   *   · 镜片的**左边缘**（相对轨道）= 该中心 − 半宽。
   *
   * ⚠️ 为什么横向定位不用 margin：副本的反向缩放原点必须只由
   *    「镜片中心」这一个数决定（见 layoutCloneRow 的坐标契约）。
   *    早期镜片带 `margin-left: -38px`，反向量因此差 38px，副本整段错位
   *    （实测位移信号掉到 1/5）。
   */
  function setLensCenter(centerX) {
    if (!inst || !inst.lensEl) return;
    var centerInTrack = centerX - inst.track.getBoundingClientRect().left;

    /* ① 镜片本体：left = 中心（CSS 用 translate(-50%,-50%) 居中） */
    inst.lensEl.style.left = centerInTrack + 'px';
    inst.lensCenter = centerInTrack;

    /* ② 副本层：重新按新几何定位（位置 + 反向缩放） */
    layoutCloneRow();
  }
  /**
   * 按下 → 镜片**在按下的那一点**升起，并立刻被「按扁」。
   *
   * ⚠️ 2026-12-12 关键修正（三处）：
   *   ① 镜片**不再吸附到项中心**，而是直接落在**按下的那一点**上
   *      （用户要求：「鼠标/手指按在哪里就在那里弹出镜片」）。
   *      代价是：按在两项之间的空隙，镜片就落在空隙上 ——
   *      这正是用户要的（镜片是「按下去的那颗玻璃」，不是「选中指示器」）。
   *   ② 镜片**不再常驻**：松手即消失，静止态没有镜片。
   *   ③ 压扁由**按压**驱动（PRESS_SY），与是否移动无关 ——
   *      旧实现是速度驱动，按住不动就不扁（与用户诉求相反）。
   *
   * 参数 pressX：按下的 clientX。镜片就落在这一点上。
   */
  function showLens(pressX) {
    ensureLens();
    /* 副本必须在移动之前同步：副本的定位依赖原件的实际几何，
       若副本还没建，第一次对齐会用一个空行。 */
    syncCloneRow();
    /* 镜片落在**按下的那一点**（不是项中心） */
    setLensCenter(clampLensX(pressX));
    /* 镜片尺寸与图标格一致（不再在按下时放大），位移图按该尺寸建即可。 */
    applyCloneFilter(inst.lensEl.offsetWidth || 68, inst.lensEl.offsetHeight || 56);
    /* 新按下 → 形变状态复位，避免沿用上一次拖动的残留速度 */
    inst.gelSpeed = 0;
    inst.gelLastTick = null;
    if (inst.gelRaf !== null) {
      global.cancelAnimationFrame(inst.gelRaf);
      inst.gelRaf = null;
    }
    /* ⚠️ 这里调 applyLensGel(0, false) 而不是「什么都不做」：
       它会把**按压压扁**写上去（--lens-sx/--lens-sy），
       也就是「按住就变扁」的那一刻。 */
    applyLensGel(0, false);
    /* 用**按下点**作为速度计算的基准采样点。
       若留空（null），第一次 pointermove 只能记基准、算不出速度 ——
       用户按下后立刻快速拖动时，头一格看不出形变，观感上像「形变延迟启动」。
       这里补上基准，第一次 move 就能算出真实速度。 */
    inst.gelLastX = pressX;
    inst.pointerX = pressX;
    inst.gelLastT = (global.performance && global.performance.now)
      ? global.performance.now() : Date.now();
    suspendSelection();            /* 只允许一个深色块：胶囊让位给镜片 */
    inst.menu.classList.add('fab-lens-on');
  }

  /**
   * 松手 → 镜片**完全消失**（不再有「常驻板」）。
   *
   * 2026-12-12：镜片不再常驻。去掉 .fab-lens-on 后，CSS 让它
   * opacity:0 + visibility:hidden —— 静止态栏上干干净净，
   * 只有一个被点亮（.fab-selected）的图标表示「上次打开的是哪个」。
   */
  function hideLens() {
    if (!inst.lensEl) return;
    if (inst.gelRaf !== null) {
      global.cancelAnimationFrame(inst.gelRaf);
      inst.gelRaf = null;
    }
    resetLensGel();
    inst.menu.classList.remove('fab-lens-on');
    resumeSelection();             /* 归还静止高亮 */
    /* 镜片不可见了，副本滤镜也一并摘掉：
       滤镜挂在 clone 上，镜片隐藏后它不再渲染，留着只是白占一个 <filter> 节点。 */
    if (inst.cloneEl) inst.cloneEl.style.filter = '';
  }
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
  /**
   * 把镜片的中心 x 限制在**候选项的中心范围**内。
   *
   * ⚠️ 2026-12-12 关键修正（用户反馈 ④-1「镜片无法居中覆盖某一个图标」）：
   *   旧实现用「胶囊内容区 ± 半个镜片宽」算边界。
   *   镜片比图标格宽（按压时 sx=1.06 → 68×1.06=72px），
   *   而首/末项的中心离边界只有半个项宽（34px < 36px）——
   *   于是**首项和末项的中心根本够不着**，镜片永远差那么 2~3px
   *   盖不到图标正中（实测最大偏差 3.13px）。
   *
   *   现在改成：边界 = **第一个候选项的中心** ~ **最后一个候选项的中心**。
   *   这样每一个项的中心都能被镜片精确覆盖（偏差 0），
   *   而镜片又不会飘到栏外的空白处（首尾项之外没有别的内容）。
   *
   *   镜片边缘会略微探出轨道 2px（= 0.06 × 半个项宽），
   *   但栏体左右各有 6~8px 的 padding，仍稳稳落在胶囊内 ——
   *   旧反馈「镜片可以被拖出胶囊」不会复现。
   */
  function clampLensX(centerX) {
    if (!inst.lensEl) return centerX;

    var cands = pickCandidates();
    if (!cands.length) return centerX;

    var first = cands[0].getBoundingClientRect();
    var last = cands[cands.length - 1].getBoundingClientRect();
    if (!first || !last || !(first.width > 0) || !(last.width > 0)) return centerX;

    var minX = first.left + first.width / 2;      /* 第一个候选项的中心 */
    var maxX = last.left + last.width / 2;        /* 最后一个候选项的中心 */

    if (maxX < minX) return (minX + maxX) / 2;   /* 兜底：只有一项时取其中心 */
    return Math.min(Math.max(centerX, minX), maxX);
  }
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
    /* ⚠️ 按下即升起镜片：镜片落在**按下的那一点**上（用户要求：
       「鼠标/手指按在哪里就在哪里弹出镜片」），而不是吸附到项中心。
       按下即压扁（press 形变），与是否移动无关。 */
    showLens(e.clientX);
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
      inst.pointerX = e.clientX;                 /* 记原始指针位置供 rAF 重夹用 */
      var desiredCenter = clampLensX(e.clientX);
      /* 统一走 setLensCenter：同时更新副本层的几何与反向缩放 */
      setLensCenter(desiredCenter);
      /* 把「夹紧后的实际中心」喂给形变计算：
         镜片已经贴住边界时，指针再往外拖，镜片并不移动 ——
         此时若仍按指针速度算形变，就会「位置不动、形变却在抖」的原地抽搐
         （用户实测报「拖到尽头继续拖会鬼畜」）。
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
    setPreview(null);

    if (!target) { hideLens(); return; }
    /* 顺序：先 activate 把选中态落到**新的**项，再 hideLens 收尾。
       hideLens 里的 resumeSelection 现在以 inst.selectedEl 为唯一真相
       并做全量清理，所以这个顺序不会再产生"两个高亮"；
       反过来（先 hideLens 再 activate）会短暂回到旧项、视觉上跳一下。 */
    activate(target);
    hideLens();
  }

  /**
   * pointercancel → 浏览器抢走了手势。
   *
   * ⚠️ 2026-12-12 关键修正（用户反馈 ④-2「无法直接点击图标」）：
   *   移动端手指按下后只要有一点点晃动，浏览器就判定为「开始滚动」，
   *   于是发 pointercancel 而不是 pointerup —— 轻点被吃掉，
   *   onActivate 永远不执行，用户就只能靠「拖」来触发。
   *   实测（CDP 真触摸）：栏体没有声明 touch-action，
   *   body 是 touch-action:pan-y —— 竖向手势被页面滚动抢走。
   *
   *   现在的处理：
   *   ① CSS 给栏体加 `touch-action: none`（手势全权归 JS，
   *      浏览器不再抢）—— 这是**根治**；
   *   ② 这里再兜一层：若仍收到 pointercancel 且**位移小于阈值**，
   *      就当作「轻点」处理（激活按下的那一项）。
   *      这样即便浏览器还是抢走了手势，用户至少仍能打开界面。
   */
  function onPointerCancel(e) {
    if (inst.pointerId !== null && e.pointerId !== inst.pointerId) return;
    var moved = inst.moved;
    var pressed = inst.pressTarget;
    var lastX = inst.pointerX === null ? inst.startX : inst.pointerX;

    inst.pointerId = null;
    inst.moved = false;
    inst.pressTarget = null;
    inst.menu.classList.remove('fab-pressing');
    setPreview(null);

    /* 兜底：没怎么移动 → 当作轻点，激活按下的那一项。
       （浏览器抢走手势时，用户至少仍能点开界面。） */
    if (!moved && pressed && Math.abs(lastX - inst.startX) <= TAP_THRESHOLD) {
      activate(pressed);
    }
    hideLens();
  }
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
      /* 镜片副本（.fab-lens-clone / -row）与其内容缓存。
         副本的**位置与尺寸**由 layoutCloneRow() 按原件的实际 rect 写进内联样式，
         不再需要旧版的 cloneLeft（那是「反向平移」方案的遗留）。 */
      cloneEl: null, cloneRow: null, cloneSrcKey: null,
      /* 玻璃层：镜片的外观，独立于副本层（它跟着缩放，副本层反向缩放） */
      glassEl: null,
      lensCenter: null,
      /* 镜片当前的缩放量（--lens-sx / --lens-sy 的真相）。
         由 applyLensGel 写入；副本行的反向缩放读它。 */
      lensSx: 1, lensSy: 1,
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

    /* ⚠️ 镜片元素在 init 里就建好，但**静止态完全不可见**。
       2026-12-12：用户要求「取消镜片常驻」—— 旧实现静止态也画一块
       68×56 的玻璃板当「选中指示器」，压在图标上像一块没有液态玻璃效果的
       深色圆盘（用户反馈 ④-1「没有常驻的镜片就是这个圆盘」）。
       现在镜片只在「按住」期间出现（CSS: opacity:0 + visibility:hidden），
       静止态由 .fab-selected 的**高亮文字**表示「上次打开的是哪个」。
       元素仍然预建：滤镜与几何要先备好，避免首次按下时多一次重排。 */
    ensureLens();
    /* 副本也在这里就建好：它是镜片按下时的折射对象，
       预建一次可以避免「首次按下时突然多出一层内容」的观感跳变。 */
    syncCloneRow();

    /* 用户可能在设置里切换「经典 / 折射」玻璃样式。
       镜片的材质需要跟着变（见 applyLensGlass 的说明）：
       切到折射 → 尝试动态注册真折射；切回经典 → 拆掉、回退 CSS 光学。
       用 MutationObserver 监听 <html data-glass-style>，比在 main.js 里
       埋钩子更解耦（main.js 是双源分叉文件，能不动就不动）。 */
    inst.glassObserver = null;
    if (global.MutationObserver) {
      inst.glassObserver = new global.MutationObserver(function () {
        if (inst && inst.lensEl) {
          applyLensGlass(inst.lensEl);
          /* 真折射开关会改变副本滤镜的接法，重接一次 */
          applyCloneFilter();
        }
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
    /* 补充时点：CDN 慢/被墙时 fonts.ready 会在「没有待下载字体」的情况下立刻
       resolve，上述回调等于空跑。这里再加两个延迟探测，覆盖：
         - preload 的 onload 晚于 FAB 初始化
         - FA CSS 已到、但字体文件仍在传输
       若中途恢复正常，会通过 classList.toggle('no-fa', false) 自动摘除兜底态。
       注意：测试环境注入的假 global 可能没有 setTimeout，必须防御式取用。 */
    var scheduleRetry = (typeof global.setTimeout === 'function')
      ? function (fn, ms) { global.setTimeout(fn, ms); }
      : (typeof setTimeout === 'function' ? function (fn, ms) { setTimeout(fn, ms); } : null);
    if (scheduleRetry) {
      scheduleRetry(function () { if (inst) detectFontAwesome(); }, 1500);
      scheduleRetry(function () { if (inst) detectFontAwesome(); }, 4000);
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
    /* 副本上的 filter 引用也要摘掉（元素即将被移除，但先清更干净） */
    if (inst.cloneEl) {
      inst.cloneEl.style.filter = '';
      inst.cloneEl = null;
    }
    inst.cloneRow = null;
    inst.cloneSrcKey = null;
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