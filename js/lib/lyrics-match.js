/* ================================================================
   Harmonia · 「歌词」面板纯函数库
   ================================================================
   为什么单独成库：候选标注、TTML 判定、过滤规则解析、来源→格式映射
   都是"错了不报错、只静默显示错"的纯数据变换。放进 main.js（1.8 万行）
   只能靠静态字符串断言守卫；放这里可以 node --test 用真实响应做真值表。

   纪律：
     1) 不引用 main.js 的任何全局。归一化规则（normalizeNeteaseSearchText /
        splitArtistCandidates）是**复制**过来的，两侧一致由测试守卫。
     2) describeNeteaseCandidates **不重排**。Harmonia /search 已按网易云相关度
        排序，重排会让"和普通播歌自动链选到同一首"这件事失去保证
        （自动链 resolveNeteaseSongId 取的正是首条）。
     3) 本文件是 classic script + UMD：Node 走 module.exports，浏览器挂
        root.HarmoniaLyricsMatch。不能用 ESM（file:// 下会被 CORS 拦截）。

   双源：Harmonia/js/lib/lyrics-match.js 与 网页源码/js/lib/lyrics-match.js
   必须逐字节一致（prepare.mjs 的 verifyLyricsMatchSourceSync 守卫）。
   ================================================================ */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.HarmoniaLyricsMatch = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* 与 js/main.js 的 AMLL_TTML_DB_MIRROR / AMLL_TTML_DB_GITHUB 同值。
     ⚠️ 镜像站在浏览器里带 Origin 会被 403（实测），故两源永远并发竞速，
        偏好只决定顺序，不是硬约束。 */
  var AMLL_TTML_DB_MIRROR = 'https://amlldb.bikonoo.com/ncm-lyrics/';
  var AMLL_TTML_DB_GITHUB = 'https://raw.githubusercontent.com/amll-dev/amll-ttml-db/main/ncm-lyrics/';

  /* ── 归一化（复制自 js/main.js，两侧一致由测试守卫） ── */

  function normalizeNeteaseSearchText(value) {
    return String(value || '')
      .replace(/[（(].*?[）)]/g, ' ')
      .replace(/\b(?:feat\.?|ft\.?|with|version|ver\.?|remaster(?:ed)?|live|伴奏|纯享|完整版|原声带|ost|theme song)\b/ig, ' ')
      .replace(/[\[\]【】《》<>『』「」]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function splitArtistCandidates(artist) {
    var text = Array.isArray(artist) ? artist.filter(Boolean).join(' ') : String(artist || '');
    var parts = text.split(/[、,，/&+;；\s]+/);
    var seen = {};
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var n = normalizeNeteaseSearchText(parts[i]);
      if (!n || seen[n]) continue;
      seen[n] = 1;
      out.push(n);
    }
    return out;
  }

  function candidateIdOf(item) {
    return String(item && (item.id || item.songId || item.lyric_id || item.lyricId) || '').trim();
  }

  function candidateArtistText(item) {
    var artists = item && (item.artists || item.ar || item.artist || item.singers);
    if (Array.isArray(artists)) {
      var names = [];
      for (var i = 0; i < artists.length; i++) {
        var a = artists[i];
        var n = typeof a === 'string' ? a : (a && (a.name || (a.alias && a.alias[0]))) || '';
        if (n) names.push(String(n));
      }
      return names.join('、');
    }
    return String(artists || '');
  }

  function candidateAlbumText(item) {
    var album = item && (item.album || item.al);
    if (album && typeof album === 'object') return String(album.name || '');
    return String(album || '');
  }

  function matchLevelOf(candidateName, candidateArtist, targetName, targetArtists) {
    if (!targetName) return 'weak';
    if (candidateName.toLowerCase() !== targetName.toLowerCase()) return 'weak';
    var artistLower = String(candidateArtist || '').toLowerCase();
    for (var i = 0; i < targetArtists.length; i++) {
      if (artistLower.indexOf(targetArtists[i].toLowerCase()) !== -1) return 'exact';
    }
    return 'name';
  }

  /* 网易云搜索结果 → 候选视图模型。
     纯映射：不重排、不裁剪（除无 id 的脏条目）。 */
  function describeNeteaseCandidates(items, song) {
    if (!Array.isArray(items)) return [];
    var targetName = normalizeNeteaseSearchText(song && (song.name || song.songName || song.title));
    var targetArtists = splitArtistCandidates(song && (song.artist || song.artists || song.singer));
    var out = [];
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item || typeof item !== 'object') continue;
      var id = candidateIdOf(item);
      if (!id) continue;
      var title = String(item.name || item.songName || item.title || '').trim();
      var artists = candidateArtistText(item);
      var durationMs = Number(item.duration || item.dt || 0);
      out.push({
        id: id,
        title: title,
        artists: artists,
        album: candidateAlbumText(item),
        durationMs: isFinite(durationMs) && durationMs > 0 ? Math.round(durationMs) : 0,
        matchLevel: matchLevelOf(normalizeNeteaseSearchText(title), artists, targetName, targetArtists)
      });
    }
    return out;
  }

  /* 探测/取稿 URL。偏好只决定顺序——两源永远都要试，因为
     镜像站在浏览器里带 Origin 会 403，单源策略必然失效。 */
  function buildTtmlProbeUrls(neteaseId, preferredSource) {
    var id = String(neteaseId == null ? '' : neteaseId).trim();
    if (!id) return [];
    var enc = encodeURIComponent(id);
    var mirror = AMLL_TTML_DB_MIRROR + enc + '.ttml';
    var github = AMLL_TTML_DB_GITHUB + enc + '.ttml';
    return preferredSource === 'github' ? [github, mirror] : [mirror, github];
  }

  /* 是否 TTML 文档。刻意宽松（不解析 XML）：探测只读前 2KB，
     此时 <tt 与命名空间声明必定已出现。返回 HTML 404 页时两者都不命中。 */
  function isTtmlDocument(text) {
    if (typeof text !== 'string' || !text) return false;
    if (/<tt[\s>]/i.test(text)) return true;
    return /http:\/\/www\.w3\.org\/ns\/ttml/i.test(text);
  }

  /* 自定义过滤规则解析。每行一条：
       #   开头  → 注释
       空行     → 忽略
       /p/f     → 正则（首尾 / 包裹，flags 仅 imsugy）
       其余     → 关键词（子串、忽略大小写）
     返回 { rules:[…], invalid:[{line,text,error}] }；单条写坏不影响其余。 */
  var RULE_FLAG_RE = /^[imsugy]*$/;

  function parseFilterRules(text) {
    var src = String(text == null ? '' : text);
    var lines = src.split(/\r?\n/);
    var rules = [];
    var invalid = [];
    for (var i = 0; i < lines.length; i++) {
      var line = String(lines[i] == null ? '' : lines[i]).trim();
      if (!line || line.charAt(0) === '#') continue;
      if (line.charAt(0) === '/' && line.length >= 2) {
        var lastSlash = line.lastIndexOf('/');
        if (lastSlash > 0) {
          var pattern = line.slice(1, lastSlash);
          var flags = line.slice(lastSlash + 1);
          if (pattern && RULE_FLAG_RE.test(flags)) {
            try {
              rules.push({
                type: 'regex', source: pattern, flags: flags,
                re: new RegExp(pattern, flags), text: line
              });
              continue;
            } catch (e) {
              invalid.push({
                line: i + 1, text: line,
                error: '正则无效：' + ((e && e.message) || '未知错误')
              });
              continue;
            }
          }
        }
        invalid.push({ line: i + 1, text: line, error: '格式错误：正则需写成 /正则/flags' });
        continue;
      }
      rules.push({ type: 'keyword', value: line.toLowerCase(), text: line });
    }
    return { rules: rules, invalid: invalid };
  }

  /* 任一规则命中即真。正则每次匹配前复位 lastIndex——
     g/y 标志会让 test() 带状态，反复调用会时真时假。 */
  function matchesFilterRules(lineText, parsed) {
    if (!parsed || !Array.isArray(parsed.rules) || !parsed.rules.length) return false;
    var text = String(lineText == null ? '' : lineText);
    if (!text) return false;
    for (var i = 0; i < parsed.rules.length; i++) {
      var r = parsed.rules[i];
      if (r.type === 'regex') {
        try {
          r.re.lastIndex = 0;
          if (r.re.test(text)) return true;
        } catch (e) { /* 单条规则异常不阻断其余规则 */ }
      } else if (r.type === 'keyword' && text.toLowerCase().indexOf(r.value) !== -1) {
        return true;
      }
    }
    return false;
  }

  /* 来源标识 → 可读格式与来源。这三对字符串是界面上唯一允许出现
     歌词格式的地方（旧实现把「AMLL TTML → 网易云 QRC」写死在文案里，
     而真实链路是 TTML → KRC → 网易云官方，文案本身就是错的）。 */
  var SOURCE_TABLE = {
    'amll-ttml-db': { format: 'ttml', formatLabel: 'TTML', sourceLabel: 'AMLL 社区库' },
    'kugou-krc':    { format: 'krc',  formatLabel: 'KRC',  sourceLabel: '酷狗逐字' },
    'netease-yrc':  { format: 'yrc',  formatLabel: 'YRC',  sourceLabel: '网易云逐字' },
    'netease-qrc':  { format: 'qrc',  formatLabel: 'QRC',  sourceLabel: '网易云逐字' },
    'netease-lrc':  { format: 'lrc',  formatLabel: 'LRC',  sourceLabel: '网易云' }
  };
  var SOURCE_FALLBACK = { format: 'lrc', formatLabel: 'LRC', sourceLabel: '未知来源' };

  function describeLyricSource(sourceKey) {
    var key = String(sourceKey == null ? '' : sourceKey).trim().toLowerCase();
    var hit = SOURCE_TABLE[key];
    if (!hit) {
      return {
        format: SOURCE_FALLBACK.format,
        formatLabel: SOURCE_FALLBACK.formatLabel,
        sourceLabel: SOURCE_FALLBACK.sourceLabel
      };
    }
    /* 返回新对象：调用方改了不能污染表 */
    return { format: hit.format, formatLabel: hit.formatLabel, sourceLabel: hit.sourceLabel };
  }

  return {
    AMLL_TTML_DB_MIRROR: AMLL_TTML_DB_MIRROR,
    AMLL_TTML_DB_GITHUB: AMLL_TTML_DB_GITHUB,
    normalizeNeteaseSearchText: normalizeNeteaseSearchText,
    splitArtistCandidates: splitArtistCandidates,
    describeNeteaseCandidates: describeNeteaseCandidates,
    buildTtmlProbeUrls: buildTtmlProbeUrls,
    isTtmlDocument: isTtmlDocument,
    parseFilterRules: parseFilterRules,
    matchesFilterRules: matchesFilterRules,
    describeLyricSource: describeLyricSource
  };
});
