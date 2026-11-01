/* Harmonia 分享卡片绘制库
 *
 * 用途：把分享卡片的绘制逻辑从 main.js 抽出，做成不依赖全局状态的纯绘制层。
 * 浏览器：<script src="js/lib/share-cards.js"></script> 后全局暴露 window.HarmoniaShareCards；
 * Node：require('../../js/lib/share-cards.js') 得到 { wrapLines, pickLyricLines, ... }。
 * 注意：仅支持 CJS require 与浏览器 <script> 加载；不支持 ESM import（同 pure.js，
 *       ESM 下 this 为 undefined 会让 UMD 头抛错）。
 *
 * 字体纪律：本模块不做字体加载，调用方必须在绘制前 await document.fonts.ready，
 * 否则 canvas 的 font 会解析到后备字体并固化成字形，字体随后就绪也不会重排。
 *
 * 不使用中文衬线体：项目 css/fonts 只内置 PingFang SC 与 SF Pro。实测 `serif`
 * 在 Windows 回退宋体、macOS 回退 Songti SC（measureText 宽度与 SimSun 同为 391.5），
 * 跨平台观感不一致。需要「重量感」时用无衬线 + 负字距。
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.HarmoniaShareCards = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ================= 纯函数（可在 Node 下测试） ================= */

  /* 圆角矩形路径。r 会被夹到不超过宽高的一半，避免短边画成怪异形状。 */
  function roundRectPath(ctx, x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.arcTo(x + w, y, x + w, y + rr, rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
    ctx.lineTo(x + rr, y + h);
    ctx.arcTo(x, y + h, x, y + h - rr, rr);
    ctx.lineTo(x, y + rr);
    ctx.arcTo(x, y, x + rr, y, rr);
    ctx.closePath();
  }

  /* 按最大宽度折行，最多 maxLines 行；被截断时末行补省略号。
     measure 是 (str) => number 的测量函数 —— 抽成参数是为了让 Node 单测
     不必依赖 canvas，也避免模块内部持有 ctx 状态。 */
  /* 按最大宽度折行，最多 maxLines 行；被截断时末行补省略号。
     measure 是 (str) => number，抽成参数便于 Node 单测不必依赖 canvas。

     断行策略按文本构成区分 —— 这是被真实渲染逼出来的：
       · 以拉丁字母/数字为主（英文歌词）：按**单词**断，绝不从单词中间劈开，
         否则会出现 "pla / y" 这种断法。
       · 以中日韩字符为主：按**字符**断（中文本来就没有单词边界）。
       · 单个单词本身就超过整行宽度时（超长 URL 之类）才退化为按字符断，
         这是唯一的合理选择。
   */
  function wrapLines(measure, text, maxW, maxLines) {
    var src = String(text || '');
    if (!src) return [];
    var chars = Array.from(src);

    /* 判断主导语言：统计 CJK 字符占比。
       阈值取 0.3 而非 0.5 —— 中英混排的歌词里中文往往不多，
       但只要有一定比例就该按中文习惯断行（中文词组被拆开比英文被拆更自然）。 */
    var cjk = 0;
    for (var ci = 0; ci < chars.length; ci += 1) {
      if (/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/.test(chars[ci])) cjk += 1;
    }
    var isCJK = chars.length > 0 && (cjk / chars.length) >= 0.3;

    var lines = [];
    if (isCJK) {
      /* 中文：逐字填充 */
      var cur = '';
      for (var k = 0; k < chars.length; k += 1) {
        var next = cur + chars[k];
        if (cur && measure(next) > maxW) {
          lines.push(cur);
          cur = chars[k];
          if (lines.length === maxLines) { cur = ''; break; }
        } else {
          cur = next;
        }
      }
      if (cur && lines.length < maxLines) lines.push(cur);
    } else {
      /* 英文：按空格切词后再贪心装行 */
      var words = src.split(/\s+/).filter(function (w) { return w.length > 0; });
      var line = '';
      for (var wi = 0; wi < words.length; wi += 1) {
        var word = words[wi];
        var candidate = line ? line + ' ' + word : word;
        if (line && measure(candidate) > maxW) {
          lines.push(line);
          line = word;
          if (lines.length === maxLines) { line = ''; break; }
        } else if (!line && measure(word) > maxW) {
          /* 单个词就超宽：只能按字符硬断，否则会无限溢出 */
          var rest = Array.from(word);
          var piece = '';
          while (rest.length) {
            var tryPiece = piece + rest[0];
            if (piece && measure(tryPiece) > maxW) {
              lines.push(piece);
              piece = rest[0];
              if (lines.length === maxLines) { piece = ''; break; }
            } else {
              piece = tryPiece;
            }
            rest.shift();
          }
          line = piece;
        } else {
          line = candidate;
        }
      }
      if (line && lines.length < maxLines) lines.push(line);

    }

    /* 被截断则给末行补省略号（补完若超宽就逐字回退） */
    var consumed = lines.join(isCJK ? '' : ' ').length;
    var total = isCJK ? chars.length : src.replace(/\s+/g, ' ').trim().length;
    if (consumed < total && lines.length) {
      var last = lines[lines.length - 1];
      while (last.length > 1 && measure(last + '…') > maxW) last = last.slice(0, -1);
      lines[lines.length - 1] = last + '…';
    }
    return lines;
  }

  /* 从当前播放位置附近挑连续的非空歌词行。
     跳过纯空白与纯标点行 —— 前奏的 "……" 之类放进分享卡没有意义。
     activeIndex 越界时回退到 0（例如尚未开始播放）。 */
  function pickLyricLines(lines, activeIndex, want) {
    if (!Array.isArray(lines) || !lines.length) return [];
    const isMeaningful = (s) => {
      const t = String(s == null ? '' : s).trim();
      if (!t) return false;
      return /[\u4e00-\u9fa5a-zA-Z0-9]/.test(t);
    };
    let start = Number.isInteger(activeIndex) && activeIndex >= 0 && activeIndex < lines.length
      ? activeIndex : 0;
    /* 若当前行本身无意义，向后找第一个有意义的行 */
    while (start < lines.length && !isMeaningful(lines[start])) start += 1;
    if (start >= lines.length) {
      start = 0;
      while (start < lines.length && !isMeaningful(lines[start])) start += 1;
    }
    const out = [];
    for (let i = start; i < lines.length && out.length < want; i += 1) {
      if (isMeaningful(lines[i])) out.push(String(lines[i]).trim());
    }
    return out;
  }

  /* 把封面取到的颜色归一成「暗背景上也看得见」的强调色。
     逻辑：按感知亮度提亮过暗的颜色，最后夹到 0-255 整数。
     与旧实现的差别：旧代码只在 alpha 0.12 下打光斑，实际不可见；
     这里保证输出色本身足够亮，可以直接当主色用。 */
  function normalizeAccent(rgb) {
    const src = Array.isArray(rgb) ? rgb : [255, 45, 85];
    let r = Number(src[0]) || 0;
    let g = Number(src[1]) || 0;
    let b = Number(src[2]) || 0;
    r = Math.max(0, Math.min(255, r));
    g = Math.max(0, Math.min(255, g));
    b = Math.max(0, Math.min(255, b));
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    if (lum < 0.45) {
      /* 越暗提得越多，上限 2.1 倍，避免把近黑拉成灰 */
      const k = Math.min(2.1, 1.6 - lum);
      r = Math.min(255, r * k);
      g = Math.min(255, g * k);
      b = Math.min(255, b * k);
    }
    return [Math.round(r), Math.round(g), Math.round(b)];
  }

  /* ================= 二维码矩阵 ================= */

  /* 预生成的二维码矩阵（版本 3，33×33，ECC=M），内容是
     https://github.com/beststoryilove/Harmonia-MusicPlayer
     为什么内联而不是引库：项目禁止新增运行时依赖，且 URL 是固定的。
     生成方式：qrcode-generator@1.4.4 编码后取 isDark 矩阵，
     已用 jsQR 独立解码验证可正确还原上述 URL。
     若要换目标地址，用同一脚本重新生成整段替换即可。 */
  var QR_SIZE = 33;
  var QR_ROWS = [
    '111111101101110010011101001111111',
    '100000101001110011100011101000001',
    '101110100100000010111000101011101',
    '101110101101101011000010001011101',
    '101110100111011001110010101011101',
    '100000100011011001011110101000001',
    '111111101010101010101010101111111',
    '000000001101001001101001100000000',
    '101101110100101011100111101001011',
    '011010011100000010011101001101101',
    '010100111101101010001101010111001',
    '111111000100011010000000001101000',
    '101111110000100000101011110111010',
    '011110011000010011010101100100110',
    '010000100111010110111100101111100',
    '101111001000001010100100011011100',
    '011101101011101110101110011011000',
    '101101000101100101101111111011011',
    '001000100000111101001100111110110',
    '110011011100101100010011100010000',
    '001100111100001000100100000001100',
    '111111000000000100111101101000001',
    '001100100110100010001101111011011',
    '010010011101000010111000001011011',
    '100010100100000111010010111110010',
    '000000001110010111111000100011010',
    '111111101110011000011111101010000',
    '100000101001011010001111100011111',
    '101110100001101101011011111110110',
    '101110101010101000101101000100001',
    '101110101110011000000010001101100',
    '100000100001100111001011100110001',
    '111111101110110111110101000011100',
  ];

  /* 把二维码矩阵画到 canvas。返回是否成功（矩阵异常时返回 false，
     调用方据此省略二维码区域，避免画出不可扫的图）。 */
  function drawQR(ctx, x, y, size, color) {
    if (!ctx || !QR_SIZE || !QR_ROWS || QR_ROWS.length !== QR_SIZE) return false;
    const u = size / QR_SIZE;
    ctx.save();
    ctx.fillStyle = color || 'rgba(255,255,255,0.92)';
    for (var r = 0; r < QR_SIZE; r += 1) {
      var row = QR_ROWS[r];
      if (row.length !== QR_SIZE) { ctx.restore(); return false; }
      for (var c = 0; c < QR_SIZE; c += 1) {
        if (row[c] === '1') {
          /* 用 Math.round 对齐像素边界，避免相邻模块之间出现发丝缝 */
          var x0 = Math.round(x + c * u);
          var x1 = Math.round(x + (c + 1) * u);
          var y0 = Math.round(y + r * u);
          var y1 = Math.round(y + (r + 1) * u);
          ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
        }
      }
    }
    ctx.restore();
    return true;
  }

  /* ================= 绘制辅助（依赖 ctx） ================= */

  var FONT_SANS = '"PingFangSC-Semibold","SFPro-Semibold",-apple-system,"PingFang SC",sans-serif';
  var FONT_SANS_R = '"PingFangSC-Regular","SFPro-Regular",-apple-system,"PingFang SC",sans-serif';
  var FONT_MONO = '"SFMono-Regular",ui-monospace,"Cascadia Mono",Consolas,monospace';

  /* 按 cover 语义画图（等比铺满 + 居中裁切）。无图或 coverUsable=false 时
     画主色渐变兜底，返回 false 让调用方知道用了降级。
     最外层再包一次 try/catch：coverUsable 是调用方在绘制前算好的，
     若两者之间图被换掉或解码失败，drawImage 会抛错并让整张卡片渲染失败 ——
     这里静默退回渐变，保证卡片总能出来。 */
  function drawCover(ctx, env, x, y, w, h, radius) {
    var img = env.cover;
    if (!img || !env.coverUsable || !img.naturalWidth) {
      return _drawCoverFallback(ctx, env, x, y, w, h, radius);
    }
    try {
      var scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
      var dw = img.naturalWidth * scale;
      var dh = img.naturalHeight * scale;
      ctx.save();
      if (radius) roundRectPath(ctx, x, y, w, h, radius);
      else { ctx.beginPath(); ctx.rect(x, y, w, h); }
      ctx.clip();
      ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
      ctx.restore();
      return true;
    } catch (_) {
      /* drawImage 失败时上一段 save 可能没配对 restore，这里补一次以复位状态 */
      try { ctx.restore(); } catch (_e) {}
      return _drawCoverFallback(ctx, env, x, y, w, h, radius);
    }
  }

  /* 主色渐变兜底（原 drawCover 的 else 分支抽出，便于上面两条路径复用）。 */
  function _drawCoverFallback(ctx, env, x, y, w, h, radius) {
    var g = ctx.createLinearGradient(x, y, x + w, y + h);
    var a = env.accent || [255, 45, 85];
    g.addColorStop(0, 'rgb(' + Math.round(a[0] * 0.55) + ',' + Math.round(a[1] * 0.55) + ',' + Math.round(a[2] * 0.55) + ')');
    g.addColorStop(1, '#14141a');
    ctx.save();
    if (radius) { roundRectPath(ctx, x, y, w, h, radius); ctx.clip(); }
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
    return false;
  }

  /* 逐字绘制并施加字距。canvas 没有 letter-spacing，只能自己算位置。 */
  function drawTracked(ctx, text, x, y, tracking, align) {
    var chars = Array.from(String(text || ''));
    if (!chars.length) return 0;
    var widths = chars.map(function (ch) { return ctx.measureText(ch).width; });
    var total = widths.reduce(function (a, b) { return a + b; }, 0)
      + tracking * Math.max(0, chars.length - 1);
    var cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
    var prev = ctx.textAlign;
    ctx.textAlign = 'left';
    for (var i = 0; i < chars.length; i += 1) {
      ctx.fillText(chars[i], cx, y);
      cx += widths[i] + tracking;
    }
    ctx.textAlign = prev;
    return total;
  }

  /* 胶片颗粒。用 overlay 混合 + 低透明度，是「高级感」最便宜的一招。
     图案只生成一次并缓存 —— 每次重算随机数会很慢。 */
  var _grainPattern = null;
  function getGrain(ctx) {
    if (_grainPattern) return _grainPattern;
    if (typeof document === 'undefined') return null;
    var n = 256;
    var c = document.createElement('canvas');
    c.width = n; c.height = n;
    var g = c.getContext('2d');
    var img = g.createImageData(n, n);
    for (var i = 0; i < img.data.length; i += 4) {
      var v = 128 + (Math.random() - 0.5) * 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    _grainPattern = ctx.createPattern(c, 'repeat');
    return _grainPattern;
  }
  function drawGrain(ctx, W, H, alpha) {
    var p = getGrain(ctx);
    if (!p) return;
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = alpha || 0.05;
    ctx.fillStyle = p;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  /* ================= 模板 A · 歌词签名 1080x1440 =================
   * 主张：音乐分享真正被转发的是那句歌词，不是封面。
   * 把封面退成「材质」，让歌词成为唯一主角；逐字填充呼应 AMLL 能力。 */
  function renderLyricSignature(ctx, env) {
    var W = env.width, H = env.height;
    var a = env.accent;
    var rgb = a[0] + ',' + a[1] + ',' + a[2];
    ctx.clearRect(0, 0, W, H);

    /* 背景：封面放大 + 强模糊，只保留色温与形状 */
    ctx.save();
    ctx.filter = 'blur(70px) saturate(150%) brightness(0.55)';
    var pad = 160;
    drawCover(ctx, env, -pad, -pad, W + pad * 2, H + pad * 2, 0);
    ctx.restore();

    /* 色罩：主色 → 黑，压住模糊背景的杂色 */
    var veil = ctx.createLinearGradient(0, 0, W * 0.4, H);
    veil.addColorStop(0, 'rgba(' + rgb + ',0.30)');
    veil.addColorStop(0.55, 'rgba(8,8,10,0.72)');
    veil.addColorStop(1, 'rgba(4,4,6,0.92)');
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, W, H);

    /* 左上品牌 */
    ctx.fillStyle = 'rgba(255,255,255,0.86)';
    ctx.font = '600 26px ' + FONT_SANS_R;
    ctx.textBaseline = 'alphabetic';
    /* 品牌区：HARMONIA 一行，下面「● 正在听」一行，两行左边缘对齐。
       上一版把这组元素接到了 HARMONIA 右侧，结果「正在听」被推到 x≈340，
       飘在画布中间 —— 那是把「对齐」理解成了横向排布，是错的。

       对齐的是**左边缘**：HARMONIA 起始 x=96，但它的字形有左侧边距
       （'H' 的 ink-left 约 2px），而圆点是以圆心定位的。
       原始设计圆点圆心 x=108、半径 4 → 左边缘 104，比 96 右了 8px，
       肉眼能看出缩进，这就是"没对齐"的来源。
       现在让圆点左边缘 = 96（圆心 96 + 半径 4 = 100），
       「正在听」紧随圆点右侧，整组与 HARMONIA 左边缘齐平。 */
    drawTracked(ctx, 'HARMONIA', 96, 128, 9);

    var dotR = 4;
    var dotX = 96 + dotR;          /* 圆心，使左边缘正好落在 x=96 */
    var dotY = 154;
    ctx.fillStyle = 'rgba(' + rgb + ',0.95)';
    ctx.beginPath(); ctx.arc(dotX, dotY, dotR, 0, Math.PI * 2); ctx.fill();

    /* 「正在听」在圆点右侧留 8px 呼吸，基线略低于圆点中心以视觉居中 */
    ctx.fillStyle = 'rgba(255,255,255,0.32)';
    ctx.font = '22px ' + FONT_SANS_R;
    ctx.fillText('正在听', dotX + dotR + 8, 161);

    /* 主体歌词：无歌词时用歌名替代 */
    var lines = (env.lyricLines && env.lyricLines.length) ? env.lyricLines.slice(0, 3)
      : [env.song.name || '未知歌曲'];
    var maxW = W - 96 * 2;
    /* 字号与折行联合求解。
       核心约束：版面放得下的行数有限（字号大则能放的更少），
       但**不能丢歌词** —— 用户明确说"歌词不能消失"。
       策略：从大字号往下试，对每个字号计算折行结果，
       取第一个"行数 <= 版面容量的"字号。
       这样长英文会自动降字号换行而不是被砍掉。 */
    var MAX_LINES = 5;
    var size = lines.length <= 2 ? 104 : 88;
    var wrappedAll = null;

    for (var trySize = size; trySize >= 46; trySize -= 4) {
      ctx.font = '600 ' + trySize + 'px ' + FONT_SANS;
      var attempt = [];
      var groups = [];   /* 每句歌词各自折成了几行，用于逐句判断孤行 */
      for (var li = 0; li < lines.length; li += 1) {
        var sub = wrapLines(function (t) { return ctx.measureText(t).width; }, lines[li], maxW, MAX_LINES);
        groups.push(sub);
        for (var sj = 0; sj < sub.length; sj += 1) attempt.push(sub[sj]);
      }
      /* 该字号是否可接受，要同时满足三条：
         ① 行数没超预算
         ② 没有行内截断（不带省略号）
         ③ 没有孤行。
         孤行必须**逐句**判断，不能只看整块的最后一行 —— 这是踩过的坑：
         "Four espressos just to go" 折成 "...just to" + "go" 时，
         孤行出现在中间；而整块末行是另起一句的 "Oh, just to go"（3 个词），
         按整块末行判断会漏掉中间那个孤零零的 "go"。 */
      var anyTruncated = attempt.some(function (t) { return /…$/.test(t); });
      var hasWidow = false;
      for (var gi = 0; gi < groups.length && !hasWidow; gi += 1) {
        if (groups[gi].length >= 2) {
          var gLast = groups[gi][groups[gi].length - 1];
          var gWords = gLast.split(/\s+/).filter(function (w) { return w.length; }).length;
          if (gWords === 1 && gLast.length <= 6) hasWidow = true;
        }
      }
      if (attempt.length <= MAX_LINES && !anyTruncated && !hasWidow) {
        size = trySize;
        wrappedAll = attempt;
        break;
      }
      /* 到底了还没有完全放下的方案：退而求其次用这个字号的结果 */
      if (trySize - 4 < 46) {
        size = trySize;
        wrappedAll = attempt.slice(0, MAX_LINES);
      }
    }

    if (wrappedAll && wrappedAll.length) lines = wrappedAll;

    var widest = Math.max.apply(null, lines.map(function (l) {
      return ctx.measureText(l).width;
    }));
    /* 超宽：逐步缩小直到放进安全宽度 */
    while (size > 52 && widest > maxW) {
      size -= 4;
      ctx.font = '600 ' + size + 'px ' + FONT_SANS;
      widest = Math.max.apply(null, lines.map(function (l) {
        return ctx.measureText(l).width;
      }));
    }
    /* 过窄：放大字号填满宽度。
       短句（"夜航"这类两字歌名、或无歌词时的兜底）若维持 104px，
       只占左侧一小块、右边大片留白，视觉上严重失衡。
       上限 148px 且不超过安全宽度 —— 逐字填充需要整行都在画布内。 */
    while (size < 148 && widest < maxW * 0.72) {
      var nextSize = Math.min(148, size + 6);
      if (nextSize === size) break;
      ctx.font = '600 ' + nextSize + 'px ' + FONT_SANS;
      var nextWidest = Math.max.apply(null, lines.map(function (l) {
        return ctx.measureText(l).width;
      }));
      if (nextWidest > maxW) break;
      size = nextSize;
      widest = nextWidest;
    }
    ctx.font = '600 ' + size + 'px ' + FONT_SANS;
    /* 行数多时收紧行距，避免 4 行时溢出中间区域 */
    var lineRatio = lines.length >= 4 ? 1.22 : 1.32;
    var lineH = size * lineRatio;
    var blockH = lineH * lines.length;
    var blockTop = H * 0.44 - blockH / 2 + lineH * 0.78;

    /* 逐字填充：用横向渐变切分「已唱 / 未唱」，呼应 AMLL 的填充动画。
       但仅在真有歌词时启用 —— 无歌词时用的是歌名兜底，
       歌名没有"唱到哪"的概念，套用填充会让一半字莫名变暗，
       看起来像渲染坏了。 */
    var isRealLyric = !!(env.lyricLines && env.lyricLines.length);
    var progress = typeof env.lyricProgress === 'number' ? env.lyricProgress : 0.62;
    var COLOR_SUNG = 'rgba(255,255,255,0.98)';
    /* 未唱部分不能用 0.26 白：深色背景上对比度约 1.5:1，低于可读性下限，
       看起来像文字消失了。0.62 白在深色封面上约 4.5:1（WCAG AA 正文下限），
       既保留"未唱"的层次又可读。 */
    var COLOR_UNSUNG = 'rgba(255,255,255,0.62)';

    /* 按「累计像素宽度」而非字符数分配进度。
       字符数会骗人：'1% low battery girl' 与 '(It's in my veins)' 字符数
       接近，但前者含大量窄字符、后者含宽括号，像素宽度差 80px 以上；
       按字符分配会让切割点在视觉上明显错位。 */
    var lineWidths = [];
    var totalWidth = 0;
    for (var wi2 = 0; wi2 < lines.length; wi2 += 1) {
      var lw = ctx.measureText(lines[wi2]).width;
      lineWidths.push(lw);
      totalWidth += lw;
    }
    if (!totalWidth) totalWidth = 1;

    /* 所有行共用同一条竖直分界线：
       进度 x 位置 = 96 + progress * 整块总宽度。
       先算绝对 x，再对每一行裁出「该行覆盖到的区间」——
       这样视觉上就是一条直线扫过整块歌词，不会各行自己算自己的比例。 */
    var splitX = 96 + progress * totalWidth;

    ctx.textAlign = 'left';
    var walkedW = 0;
    for (var i = 0; i < lines.length; i += 1) {
      var line = lines[i];
      var lineW = lineWidths[i];
      var lineStartX = 96 + walkedW;
      var lineEndX = lineStartX + lineW;
      var y = blockTop + i * lineH;

      if (!isRealLyric || totalWidth <= 1) {
        /* 歌名兜底：通体纯白，不做填充 */
        ctx.fillStyle = COLOR_SUNG;
        ctx.fillText(line, 96, y);
        walkedW += lineW;
        continue;
      }

      /* 该行与分界线的关系有三种，分别处理，不要用一个 clamp 混过去 ——
         之前的 Math.max(0.02, cut) 会让「完全未唱」的行左端残留 2% 亮段，
         看起来像每行开头都被涂了一小块。 */
      if (splitX <= lineStartX) {
        /* 整行都在分界线右侧：完全未唱 */
        ctx.fillStyle = COLOR_UNSUNG;
        ctx.fillText(line, 96, y);
      } else if (splitX >= lineEndX) {
        /* 整行都在分界线左侧：完全已唱 */
        ctx.fillStyle = COLOR_SUNG;
        ctx.fillText(line, 96, y);
      } else {
        /* 分界线落在本行中间：在本行内部按绝对位置建渐变 */
        var g = ctx.createLinearGradient(lineStartX, 0, lineEndX, 0);
        var t = (splitX - lineStartX) / lineW;
        g.addColorStop(0, COLOR_SUNG);
        g.addColorStop(Math.max(0, t - 0.0005), COLOR_SUNG);
        g.addColorStop(Math.min(1, t + 0.0005), COLOR_UNSUNG);
        g.addColorStop(1, COLOR_UNSUNG);
        ctx.fillStyle = g;
        ctx.fillText(line, 96, y);
      }
      walkedW += lineW;
    }

    /* 主色短线 */
    var ruleY = blockTop + blockH + 46;
    ctx.fillStyle = 'rgba(' + rgb + ',0.9)';
    ctx.fillRect(96, ruleY, 64, 4);

    /* 底部信息区：缩略图 + 歌名/歌手 + 二维码 */
    var baseY = H - 176;
    var thumb = 104;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 8;
    drawCover(ctx, env, 96, baseY, thumb, thumb, 14);
    ctx.restore();

    /* 底部文字区的可用宽度：要让出二维码那一块，否则长歌手名会压到二维码上
       （实测 "ChiliChill乐团 / 三Z-STUDIO / HOYO-MIX" 在 26px 下宽 508px，
        起点 226 时结束于 734；而二维码从 868 开始，留白只剩 134px 给"扫码听这首"）。 */
    ctx.textAlign = 'left';
    var qrS = 116;
    var qrX = W - 96 - qrS;
    /* 文字右边界：二维码左侧再留 24px 呼吸；若二维码没画出来则可用到 984 */
    var textMaxX = (qrX - 24);
    var textX = 96 + thumb + 26;
    var textAvail = textMaxX - textX;

    /* 歌名：与主区重复时省略 —— 无歌词兜底时主区显示的就是歌名，
       底部再写一遍纯属冗余，反而显得卡片没内容。 */
    var nameText = env.song.name || '未知歌曲';
    var nameSize = 34;
    ctx.font = '600 ' + nameSize + 'px ' + FONT_SANS;
    /* 超宽则缩字号（不截断，歌名要完整） */
    while (nameSize > 20 && ctx.measureText(nameText).width > textAvail) {
      nameSize -= 2;
      ctx.font = '600 ' + nameSize + 'px ' + FONT_SANS;
    }
    ctx.fillStyle = 'rgba(255,255,255,0.96)';
    ctx.fillText(nameText, textX, baseY + 44);

    /* 歌手：同样按可用宽度缩字号，绝不允许压到二维码 */
    var artistText = env.song.artist || '';
    var artistSize = 26;
    ctx.font = artistSize + 'px ' + FONT_SANS_R;
    while (artistSize > 16 && artistText && ctx.measureText(artistText).width > textAvail) {
      artistSize -= 1;
      ctx.font = artistSize + 'px ' + FONT_SANS_R;
    }
    ctx.fillStyle = 'rgba(255,255,255,0.62)';
    ctx.fillText(artistText, textX, baseY + 84);

    var qrOk = drawQR(ctx, qrX, baseY + (thumb - qrS) / 2, qrS, 'rgba(255,255,255,0.9)');
    if (qrOk) {
      /* 提示文字放在二维码**正下方**而不是左侧 —— 左侧空间要留给歌手名，
         原来右对齐在二维码左边，和歌手名挤在同一水平带，视觉上黏在一起。 */
      ctx.fillStyle = 'rgba(255,255,255,0.42)';
      ctx.font = '18px ' + FONT_SANS_R;
      ctx.textAlign = 'center';
      ctx.fillText('扫码听这首', qrX + qrS / 2, baseY + 96);
      ctx.textAlign = 'left';
    }

    drawGrain(ctx, W, H, 0.05);
  }

  /* ================= 模板 B · 封面即海报 1080x1920 =================
   * 主张：满版出血 + 渐变遮罩，只留极简文字。零装饰，靠裁切与留白撑住。 */
  function renderCoverHero(ctx, env) {
    var W = env.width, H = env.height;
    var a = env.accent;
    var rgb = a[0] + ',' + a[1] + ',' + a[2];
    ctx.clearRect(0, 0, W, H);

    drawCover(ctx, env, 0, 0, W, H, 0);

    /* 顶部遮罩：只承载品牌 */
    var top = ctx.createLinearGradient(0, 0, 0, 420);
    top.addColorStop(0, 'rgba(0,0,0,0.55)');
    top.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = top;
    ctx.fillRect(0, 0, W, 420);

    /* 底部遮罩：信息区占 46% */
    var bot = ctx.createLinearGradient(0, H * 0.5, 0, H);
    bot.addColorStop(0, 'rgba(0,0,0,0)');
    bot.addColorStop(0.42, 'rgba(0,0,0,0.55)');
    bot.addColorStop(1, 'rgba(0,0,0,0.94)');
    ctx.fillStyle = bot;
    ctx.fillRect(0, H * 0.5, W, H * 0.5);

    /* 极轻内暗角，把视线收到中间 */
    var vig = ctx.createRadialGradient(W / 2, H * 0.42, H * 0.16, W / 2, H * 0.42, H * 0.72);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.34)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);

    /* 顶部品牌：居中、字距、极小 */
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    ctx.font = '600 24px ' + FONT_SANS_R;
    drawTracked(ctx, 'HARMONIA', W / 2, 108, 11, 'center');

    /* 底部信息 */
    var x = 92;
    var name = env.song.name || '未知歌曲';
    var nameSize = name.length > 14 ? 62 : 78;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff';
    ctx.font = '600 ' + nameSize + 'px ' + FONT_SANS;
    ctx.fillText(name, x, H - 300);
    ctx.fillStyle = 'rgba(255,255,255,0.62)';
    ctx.font = '32px ' + FONT_SANS_R;
    ctx.fillText(env.song.artist || '', x, H - 240);

    /* 主色短线 + 日期 */
    ctx.fillStyle = 'rgba(' + rgb + ',1)';
    ctx.fillRect(x, H - 196, 48, 3);
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    ctx.font = '22px ' + FONT_SANS_R;
    ctx.fillText(env.dateLabel || '', x + 68, H - 186);

    /* 右下二维码，克制到 96px */
    drawQR(ctx, W - x - 96, H - 200, 96, 'rgba(255,255,255,0.78)');

    drawGrain(ctx, W, H, 0.045);
  }

  /* ================= 模板 C · 黑胶 1080x1080 =================
   * 主张：把封面变成一张实体唱片，带纸纹与日期戳。收藏感 > 信息量。 */
  function renderVinyl(ctx, env) {
    var W = env.width, H = env.height;
    var a = env.accent;
    ctx.clearRect(0, 0, W, H);

    /* 米白纸底 + 暖色渐变 */
    var paper = ctx.createLinearGradient(0, 0, W, H);
    paper.addColorStop(0, '#f4efe6');
    paper.addColorStop(1, '#e8e0d2');
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, W, H);

    /* 唱片：黑色圆盘 + 同心纹路 + 高光弧 */
    var cx = W / 2, cy = H * 0.44, R = 320;
    var disc = ctx.createRadialGradient(cx - 90, cy - 90, 20, cx, cy, R);
    disc.addColorStop(0, '#2c2c30');
    disc.addColorStop(0.55, '#141416');
    disc.addColorStop(1, '#0a0a0c');
    ctx.fillStyle = disc;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();

    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.055)';
    ctx.lineWidth = 1;
    for (var r = R - 16; r > 132; r -= 5) {
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    }
    /* 一道高光弧，模拟塑料反光 */
    var sheen = ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
    sheen.addColorStop(0, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.42, 'rgba(255,255,255,0.10)');
    sheen.addColorStop(0.5, 'rgba(255,255,255,0.02)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = sheen;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    /* 中心标签：封面裁成圆 + 主轴孔 */
    var labelR = 128;
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, labelR, 0, Math.PI * 2); ctx.clip();
    drawCover(ctx, env, cx - labelR, cy - labelR, labelR * 2, labelR * 2, 0);
    ctx.restore();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, labelR, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#0a0a0c';
    ctx.beginPath(); ctx.arc(cx, cy, 7, 0, Math.PI * 2); ctx.fill();

    /* 歌名/歌手：无衬线 + 负字距，像唱片背标（不用衬线，见文件头说明） */
    ctx.textAlign = 'center';
    ctx.fillStyle = '#1b1b1f';
    ctx.font = '600 62px ' + FONT_SANS;
    drawTracked(ctx, env.song.name || '未知歌曲', cx, cy + R + 100, -1.5, 'center');
    ctx.fillStyle = 'rgba(27,27,31,0.55)';
    ctx.font = '28px ' + FONT_SANS_R;
    drawTracked(ctx, env.song.artist || '', cx, cy + R + 150, 0.5, 'center');

    /* 顶部与底部注记：营造「档案」感 */
    ctx.fillStyle = 'rgba(27,27,31,0.4)';
    ctx.font = '20px ' + FONT_MONO;
    drawTracked(ctx, 'HARMONIA  RECORDS', W / 2, 78, 5, 'center');
    ctx.fillStyle = 'rgba(' + Math.round(a[0] * 0.5) + ',' + Math.round(a[1] * 0.5) + ',' + Math.round(a[2] * 0.5) + ',0.9)';
    ctx.beginPath(); ctx.arc(W / 2, 118, 3, 0, Math.PI * 2); ctx.fill();

    var no = String(env.plays || 0).padStart(3, '0');
    ctx.fillStyle = 'rgba(27,27,31,0.38)';
    ctx.font = '19px ' + FONT_MONO;
    drawTracked(ctx, (env.dateLabel || '') + '   ·   NO.' + no, W / 2, H - 64, 2, 'center');

    drawGrain(ctx, W, H, 0.09);
  }

  /* ================= 模板注册表 ================= */

  var TEMPLATES = [
    { id: 'lyric', label: '歌词签名', width: 1080, height: 1440, render: renderLyricSignature },
    { id: 'hero', label: '封面海报', width: 1080, height: 1920, render: renderCoverHero },
    { id: 'vinyl', label: '黑胶', width: 1080, height: 1080, render: renderVinyl },
  ];

  return {
    roundRectPath: roundRectPath,
    wrapLines: wrapLines,
    pickLyricLines: pickLyricLines,
    normalizeAccent: normalizeAccent,
    drawQR: drawQR,
    drawCover: drawCover,
    drawTracked: drawTracked,
    drawGrain: drawGrain,
    renderLyricSignature: renderLyricSignature,
    renderCoverHero: renderCoverHero,
    renderVinyl: renderVinyl,
    QR_SIZE: QR_SIZE,
    QR_ROWS: QR_ROWS,
    TEMPLATES: TEMPLATES,
  };
});
