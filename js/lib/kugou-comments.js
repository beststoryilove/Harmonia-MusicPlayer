/* ================================================================
   Harmonia · 酷狗「歌曲评论」纯函数库
   ================================================================
   为什么单独成库：评论区的「引用解析 / 回复对象判定 / 字段归一 / HTML 片段渲染」
   全是不依赖 DOM 与全局状态的纯数据变换。原先塞在 js/main.js（1.9 万行）里，
   单测只能靠正则从源码"抠函数"，既脆弱又测不到引用解析这类真逻辑。
   放这里可由 node 直接 require 做真值表测试。

   约定（与 pure.js / lyrics-match.js / lyric-translations.js 同款）：
     - classic script + UMD：浏览器挂 window.HarmoniaKugouComments，
       Node 侧 module.exports 得到同名对象。不支持 ESM import
       （file:// 下会被 CORS 拦截）。
     - **不引用 main.js 的任何全局**（escapeHtml / normalizeKugouImageUrl /
       KUGOU_API_BASE 等一律不用），需要的工具函数本库自带等价实现。
     - 所有函数对 null / undefined / 非预期类型返回安全默认值，绝不抛错。

   双源：Harmonia/js/lib/kugou-comments.js 与
        HarmoniaApp/网页源码/js/lib/kugou-comments.js
   必须逐字节一致（归一化行尾），由 Task 4 的 prepare.mjs 闸门与测试守卫。
   ================================================================ */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.HarmoniaKugouComments = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- 基础工具 ---------- */

  /* 与 HarmoniaLib.escapeHtml 等价：& < > " ' 全量转义，无 DOM 依赖。 */
  function escapeHtml(s) {
    return toStr(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* 总函数式字符串化：Object.create(null) / JSON.parse('{"toString":"oops"}')
     这类「无法转原始值」的输入会让 String(v) 抛 TypeError，必须兜住。 */
  function toStr(v) {
    if (typeof v === 'string') return v;
    if (v == null) return '';
    try { return String(v); } catch (_) { return ''; }
  }

  /* ---------- 引用解析 ---------- */

  /* 酷狗楼中楼回复的正文尾部会拼上被回复的原评论，形态为
       自己的话//@用户名:被回复正文//@更早的用户名:更早的正文
     实测（2026-12-06）：/comment/floor 的 puser_name / pcontent 字段恒为空，
     引用对象只以这段文本形式存在，故必须解析它。
     返回 { text, quotes }：text 为自己的话（纯转发时为 ''），
     quotes[0] 为**直接回复对象**，越靠后越久远。 */
  function parseReplyQuote(content) {
    const raw = toStr(content);
    const idx = raw.indexOf('//@');
    if (idx === -1) return { text: raw.trim(), quotes: [] };

    const head = raw.slice(0, idx).trim();
    const tail = raw.slice(idx);

    /* 按 //@ 切出各级引用（首段是空串，跳过） */
    const segments = tail.split('//@').slice(1);
    const quotes = [];
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      /* 取第一个冒号（半角或全角）作为 name/text 分界 */
      let cut = -1;
      for (let j = 0; j < seg.length; j++) {
        if (seg[j] === ':' || seg[j] === '：') { cut = j; break; }
      }
      if (cut === -1) {
        /* 缺冒号 → 不是引用形态。整段不剥除，原文保留，避免误伤正常内容
           （例如「他说//@这个格式不对」）。 */
        return { text: raw.trim(), quotes: [] };
      }
      const name = seg.slice(0, cut).trim();
      const text = seg.slice(cut + 1).trim();
      if (!name) {
        /* 用户名为空同样视为非引用形态 */
        return { text: raw.trim(), quotes: [] };
      }
      quotes.push({ name: name, text: text });
    }

    if (!quotes.length) return { text: raw.trim(), quotes: [] };
    return { text: head, quotes: quotes };
  }

  /* ---------- 回复对象判定 ---------- */

  /* 判定一条楼中楼回复「回复了谁」。
     实测事实（2026-12-06）：
       F1  /comment/floor 返回扁平列表，pid 指向被回复的那条回复；pid=0 表示直接回复主评论。
       F2  puser_name / pcontent 恒为空，引用对象只存在于正文尾部 //@用户名:正文。
       F3  引用文本里的用户名是「回复发生那一刻」的名字，可能与真实作者不同（用户改名）。
     策略：pid 命中 → 以真实作者名为准（同时保留文本名供「原名」副标题）；
           pid=0 → 主评论；pid 未命中（跨页/被删）→ 回退文本引用；都没有 → null。 */
  function resolveReplyTarget(reply, byId, rootComment) {
    if (!reply || typeof reply !== 'object') return null;
    const parsed = parseReplyQuote(toStr(reply.content));
    const textQuote = parsed.quotes.length ? parsed.quotes[0] : null;

    const pidRaw = reply.pid;
    const pid = (pidRaw == null || pidRaw === '' || pidRaw === 0 || pidRaw === '0') ? '' : toStr(pidRaw);

    /* pid 命中本页回复。
       只认**自有属性**：pid 若为 '__proto__'/'constructor' 等原型链键，
       byId[pid] 会取到 Object.prototype 而被误判为命中。 */
    if (pid && byId && typeof byId === 'object' && Object.prototype.hasOwnProperty.call(byId, pid)) {
      const target = byId[pid];
      if (target && typeof target === 'object') {
        const targetOwn = parseReplyQuote(toStr(target.content));
        const realName = toStr(target.user_name).trim();
        const textName = textQuote ? textQuote.name : '';
        /* 真实作者名为空时回落到引用文本名；textName 必须与**最终展示名**比较，
           否则同一个名字会同时出现在 name 与「原名」副标题里。 */
        const name = realName || textName;
        return {
          name: name,
          text: targetOwn.text,
          textName: (textName && textName !== name) ? textName : '',
          targetId: pid,
          isRoot: false
        };
      }
    }

    /* pid = 0 → 直接回复主评论 */
    if (!pid && rootComment && typeof rootComment === 'object') {
      const rootName = toStr(rootComment.user_name).trim();
      const rootOwn = parseReplyQuote(toStr(rootComment.content));
      const textName = textQuote ? textQuote.name : '';
      const name = rootName || textName;
      return {
        name: name,
        text: rootOwn.text,
        textName: (textName && textName !== name) ? textName : '',
        targetId: toStr(rootComment.id),
        isRoot: true
      };
    }

    /* pid 未命中 → 回退文本引用链第一级 */
    if (textQuote) {
      return {
        name: textQuote.name,
        text: textQuote.text,
        textName: '',
        targetId: '',
        isRoot: false
      };
    }

    return null;
  }

  /* ---------- 字段归一 ---------- */

  /* 地区：实测 location 字段大多为空，真实地区在 extdata（JSON 字符串）的 city 里。 */
  function pickLocation(comment) {
    if (!comment || typeof comment !== 'object') return '';
    const loc = toStr(comment.location).trim();
    if (loc) return loc;
    const ext = toStr(comment.extdata).trim();
    if (!ext) return '';
    try {
      const obj = JSON.parse(ext);
      if (obj && typeof obj === 'object') return toStr(obj.city).trim();
    } catch (_) { /* 非法 JSON：按无地区处理 */ }
    return '';
  }

  /* 配图：实测有 url 与 urlDynamic（GIF）两种字段；上游形态可能是数组 / JSON 字符串 /
     空串 / "0"，一律容错。 */
  function normalizeImages(raw) {
    let arr = raw;
    if (typeof arr === 'string') {
      const s = arr.trim();
      if (!s || s === '0') return [];
      try { arr = JSON.parse(s); } catch (_) { return []; }
    }
    if (!Array.isArray(arr)) return [];
    const out = [];
    for (let i = 0; i < arr.length; i++) {
      const im = arr[i];
      if (!im || typeof im !== 'object') continue;
      const url = toStr(im.url).trim() || toStr(im.urlDynamic).trim();
      if (url) out.push({ url: url });
    }
    return out;
  }

  /* 时间：上游为 "2020-05-07 07:37:15"，展示只取日期。 */
  function formatCommentTime(raw) {
    const s = toStr(raw).trim();
    if (!s) return '';
    const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : '';
  }

  /* 计数：0 不渲染；千位用 k、万位用万（中文语境更自然）。 */
  function formatCount(n) {
    const num = typeof n === 'number' ? n : Number(toStr(n).trim());
    if (!isFinite(num) || num <= 0) return '';
    if (num < 1000) return String(Math.floor(num));
    if (num < 10000) return (num / 1000).toFixed(1) + 'k';
    return (num / 10000).toFixed(1) + '万';
  }

  /* 头像：{size} 是酷狗模板占位符；imge.kugou.com 的 http/https 内容一致（实测
     200 / image/jpeg / ACAO:*），统一升级 https 以避免混合内容拦截。
     与 main.js 的 normalizeKugouImageUrl 等价，但本库不引用 main.js。 */
  function normalizeAvatarUrl(raw) {
    const s = toStr(raw).trim();
    if (!s) return '';
    const sized = s.replace('{size}', '500');
    if (sized.indexOf('http://') === 0) return 'https://' + sized.slice(7);
    return sized;
  }

  /* ---------- HTML 片段渲染 ---------- */

  /* 安全数字转换：Number(badObject) 会抛 TypeError（如 {"toString":"oops"}），
     故先经 toStr 拿字符串再转数字；非法值一律按 0 处理，绝不抛错。 */
  function toNum(v) {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    const s = toStr(v).trim();
    if (!s) return 0;
    const n = Number(s);
    return isFinite(n) ? n : 0;
  }

  function nl2br(escaped) {
    return escaped.replace(/\r?\n/g, '<br/>');
  }

  /* 配图行：role=button + tabindex=0 保证键盘可达（Enter/Space 由 main.js 委托处理）；
     aria-label 带序号让读屏能听出「第 2 张，共 5 张」。
     opts.startIndex：本批之前已渲染的张数（图集分批渲染时让序号连续），默认 0。 */
  function renderImagesHtml(images, opts) {
    const list = Array.isArray(images) ? images : [];
    const options = (opts && typeof opts === 'object') ? opts : {};
    const start = Math.max(0, Math.floor(toNum(options.startIndex)));
    const urls = [];
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (!item || typeof item !== 'object') continue;
      const url = toStr(item.url).trim();
      /* 空 URL 不渲染：src="" 会被浏览器当成当前文档地址再请求一次 */
      if (!url) continue;
      urls.push(url);
    }
    if (!urls.length) return '';
    const total = start + urls.length;
    let html = '<div class="cmt-images">';
    for (let i = 0; i < urls.length; i++) {
      const url = escapeHtml(urls[i]);
      const label = total > 1 ? '查看第 ' + (start + i + 1) + ' 张配图（共 ' + total + ' 张）' : '查看配图大图';
      html += '<img class="cmt-image" src="' + url + '" alt="评论配图" loading="lazy"'
        + ' referrerpolicy="no-referrer" role="button" tabindex="0"'
        + ' aria-label="' + escapeHtml(label) + '" title="点击查看大图"/>';
    }
    return html + '</div>';
  }

  /* 引用卡片：左竖线 + 浅底块。首行「回复 @昵称」，次行为被引用正文摘要。
     targetId 非空时昵称渲染为可跳转按钮（跳到本页那条回复并高亮）。
     **无展示名时只压制名字段，保留被引用正文**（约束 6「绝不丢正文」）：
     resolveReplyTarget 在「目标作者名为空且回复正文无 //@ 引用」时会返回
     { name:'', text:'...' }。整块压掉会让被引用的那句话凭空消失；照原样渲染又
     会得到「回复 @（空）」的空壳气泡。故此时改成中性的「回复（作者已注销）」，
     不渲染名字、不渲染跳转按钮，但**正文照常渲染**。
     名与正文都为空 → 整块不渲染。 */
  function renderQuoteCard(target, opts) {
    if (!target || typeof target !== 'object') return '';
    const options = (opts && typeof opts === 'object') ? opts : {};
    const depth = Math.floor(toNum(options.depth)) || 1;
    const name = toStr(target.name).trim();
    const text = toStr(target.text);
    const textName = toStr(target.textName).trim();
    const targetId = toStr(target.targetId).trim();
    if (!name && !text) return '';

    let head = '<span class="cmt-quote-label"><i class="fas fa-reply"></i> 回复 </span>';
    if (name) {
      if (targetId) {
        head += '<button type="button" class="cmt-quote-jump" data-target-id="' + escapeHtml(targetId) + '"'
          + ' aria-label="跳转到 ' + escapeHtml(name) + ' 的评论">' + escapeHtml(name) + '</button>';
      } else {
        head += '<span class="cmt-quote-name">' + escapeHtml(name) + '</span>';
      }
      if (textName) {
        head += '<span class="cmt-quote-oldname">（原名：' + escapeHtml(textName) + '）</span>';
      }
    } else {
      /* 目标没有展示名（多为帐号已注销）：只补一个中性说明，不出现空昵称 */
      head += '<span class="cmt-quote-name">（作者已注销）</span>';
    }

    const body = text
      ? '<div class="cmt-quote-text" title="' + escapeHtml(text) + '">' + nl2br(escapeHtml(text)) + '</div>'
      : '<div class="cmt-quote-text cmt-quote-empty">（该评论内容已不可见）</div>';

    const more = depth > 1
      ? '<div class="cmt-quote-more">…共 ' + escapeHtml(String(depth)) + ' 层引用</div>'
      : '';

    return '<blockquote class="cmt-quote">' + head + body + more + '</blockquote>';
  }

  function renderAvatar(rawUrl) {
    const url = normalizeAvatarUrl(rawUrl);
    return url
      ? '<img class="cmt-avatar" src="' + escapeHtml(url) + '" alt="" loading="lazy" referrerpolicy="no-referrer"/>'
      : '<div class="cmt-avatar cmt-avatar-fallback"><i class="fas fa-user-circle"></i></div>';
  }

  function renderMeta(location, time) {
    const bits = [location, time].filter(Boolean);
    return bits.length ? '<span class="cmt-meta">' + escapeHtml(bits.join(' · ')) + '</span>' : '';
  }

  function renderLike(like) {
    const count = (like && typeof like === 'object') ? toNum(like.count) : toNum(like);
    const label = formatCount(count);
    return label ? '<span class="cmt-like"><i class="fas fa-heart"></i> ' + escapeHtml(label) + '</span>' : '';
  }

  /* 主评论行。末尾带一个**空的** .cmt-thread 容器（默认隐藏），供内联展开回复。
     data-thread-for 恒等于 row.id：Task 7 用回复按钮的 data-tid 同时做
     /comment/floor 的 tid API 参数与线程容器查找键，两者必须是同一个 id，
     故这里不提供任何可覆盖线程 id 的入参（避免两处失步）。 */
  function renderCommentRow(c) {
    const row = c && typeof c === 'object' ? c : {};
    const tid = toStr(row.id).trim();
    const scid = toStr(row.special_child_id).trim();
    const replies = toNum(row.reply_num);
    const location = pickLocation(row);
    const time = formatCommentTime(row.addtime);

    /* 楼中楼：special_child_id 是 /comment/floor 的 special_id 必选参数，缺失时回复数不可点 */
    let repliesHtml = '';
    if (replies && scid) {
      repliesHtml = '<button class="cmt-replies-btn" type="button" data-tid="' + escapeHtml(tid) + '"'
        + ' data-scid="' + escapeHtml(scid) + '" data-rcount="' + escapeHtml(String(replies)) + '"'
        + ' aria-expanded="false"><i class="fas fa-comment-dots"></i> ' + escapeHtml(String(replies)) + ' 条回复'
        + '<i class="fas fa-chevron-down cmt-replies-caret"></i></button>';
    } else if (replies) {
      repliesHtml = '<span class="cmt-replies-static"><i class="fas fa-comment-dots"></i> '
        + escapeHtml(String(replies)) + '</span>';
    }

    const foot = renderLike(row.like) + repliesHtml;

    return '<div class="cmt-item" data-comment-id="' + escapeHtml(tid) + '">'
      + renderAvatar(row.user_pic)
      + '<div class="cmt-main">'
      + '<div class="cmt-head"><span class="cmt-user">' + escapeHtml(toStr(row.user_name).trim() || '酷狗网友') + '</span>'
      + renderMeta(location, time) + '</div>'
      + '<div class="cmt-content">' + nl2br(escapeHtml(toStr(row.content))) + '</div>'
      + renderImagesHtml(normalizeImages(row.images))
      + (foot ? '<div class="cmt-foot">' + foot + '</div>' : '')
      + '</div></div>'
      + '<div class="cmt-thread" data-thread-for="' + escapeHtml(tid) + '" hidden></div>';
  }

  /* 楼中楼回复行。ctx = { byId, rootComment, depth }。
     纯转发（自己的话为空）时不渲染空气泡，改为「转发了 @昵称 的评论」+ 引用卡片。 */
  function renderReplyRow(r, ctx) {
    const row = r && typeof r === 'object' ? r : {};
    const context = ctx && typeof ctx === 'object' ? ctx : {};
    const byId = context.byId && typeof context.byId === 'object' ? context.byId : {};
    const rootComment = context.rootComment && typeof context.rootComment === 'object' ? context.rootComment : null;
    const depth = toNum(context.depth) || 1;

    const parsed = parseReplyQuote(toStr(row.content));
    const target = resolveReplyTarget(row, byId, rootComment);
    const location = pickLocation(row);
    const time = formatCommentTime(row.addtime);
    const like = renderLike(row.like);

    let bodyHtml;
    if (parsed.text) {
      bodyHtml = '<div class="cmt-content">' + nl2br(escapeHtml(parsed.text)) + '</div>';
    } else if (target) {
      /* 纯转发：自己的话为空。与 renderQuoteCard 同一条规则 —— 目标无展示名时用中性
         说明「（作者已注销）」，绝不渲染「转发了  的评论」这种空名壳。 */
      const tName = toStr(target.name).trim() || '（作者已注销）';
      bodyHtml = '<div class="cmt-content cmt-forward">转发了 '
        + '<span class="cmt-forward-name">' + escapeHtml(tName) + '</span> 的评论</div>';
    } else {
      bodyHtml = '<div class="cmt-content cmt-forward">转发了一条评论</div>';
    }

    return '<div class="cmt-item cmt-reply-item" data-reply-id="' + escapeHtml(toStr(row.id).trim()) + '">'
      + renderAvatar(row.user_pic)
      + '<div class="cmt-main">'
      + '<div class="cmt-head"><span class="cmt-user">' + escapeHtml(toStr(row.user_name).trim() || '酷狗网友') + '</span>'
      + renderMeta(location, time) + '</div>'
      + bodyHtml
      + renderQuoteCard(target, { depth: depth })
      + renderImagesHtml(normalizeImages(row.images))
      + (like ? '<div class="cmt-foot">' + like + '</div>' : '')
      + '</div></div>';
  }

  /* 骨架屏：n 行「头像圆 + 两行灰条 + 一行短灰条」。aria-hidden 对读屏隐藏。
     n 显式传 0 → 返回空串（调用方要求不渲染骨架）；n 为 null/undefined/空串/非法值 → 默认 6 行。
     toStr 对「无法转原始值」的对象返回空串，此类同样按非法值处理（默认 6 行），绝不抛错。 */
  function renderSkeleton(n) {
    const raw = (n === null || n === undefined) ? '' : toStr(n).trim();
    const hasN = (n !== null && n !== undefined && raw !== '' && isFinite(Number(raw)));
    const rows = hasN ? Math.floor(Number(raw)) : 6;
    if (rows <= 0) return '';
    const capped = Math.min(20, rows);
    let html = '<div class="cmt-skeleton" aria-hidden="true">';
    for (let i = 0; i < capped; i++) {
      html += '<div class="cmt-skeleton-row">'
        + '<div class="cmt-skeleton-avatar"></div>'
        + '<div class="cmt-skeleton-lines">'
        + '<div class="cmt-skeleton-bar cmt-skeleton-bar-name"></div>'
        + '<div class="cmt-skeleton-bar cmt-skeleton-bar-text"></div>'
        + '<div class="cmt-skeleton-bar cmt-skeleton-bar-short"></div>'
        + '</div></div>';
    }
    return html + '</div>';
  }

  return {
    escapeHtml: escapeHtml,
    parseReplyQuote: parseReplyQuote,
    resolveReplyTarget: resolveReplyTarget,
    pickLocation: pickLocation,
    normalizeImages: normalizeImages,
    formatCommentTime: formatCommentTime,
    formatCount: formatCount,
    normalizeAvatarUrl: normalizeAvatarUrl,
    renderImagesHtml: renderImagesHtml,
    renderQuoteCard: renderQuoteCard,
    renderCommentRow: renderCommentRow,
    renderReplyRow: renderReplyRow,
    renderSkeleton: renderSkeleton
  };
});
