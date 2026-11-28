/* Harmonia 歌词多语言翻译选择库
 *
 * 背景：社区 TTML（amll-ttml-db 等）常在一句歌词里塞进十几种语言的
 * `<span ttm:role="x-translation" xml:lang="…">`。默认面向中文用户，因此：
 *   1) 歌词主视图默认只展示简中，其次繁中；
 *   2) 其余语言的翻译不进主视图，只在「歌词翻译小窗」里按需切换。
 *
 * 本文件只做纯计算（无 DOM、无全局状态），浏览器与 Node 双环境可用：
 *   浏览器：<script src="js/lib/lyric-translations.js"></script> → window.HarmoniaLyricTranslations
 *   Node：  require('../../js/lib/lyric-translations.js')
 *
 * 行模型约定：一行的全部译文为 `translations: [{ lang, text }, …]`，
 * 全部音译为 `romanizations: [{ lang, text }, …]`；`translatedLyric` /
 * `romanLyric` 仍是「当前选中那条」的扁平字段，供桌面歌词与 LRC 序列化复用。
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.HarmoniaLyricTranslations = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ── 语言标签归一 ─────────────────────────────────────────────────────────
   * 统一小写、下划线换连字符、去掉排序无关的空白。
   * 不裁剪主/次标签：`zh-hans-cn` 这类三段式必须保留，判定「简体」看的是主标签+次标签。 */
  function normalizeLangTag(lang) {
    return String(lang == null ? '' : lang)
      .trim()
      .replace(/_/g, '-')
      .toLowerCase();
  }

  /* 汉字判定（含扩展 A 与兼容区）：用于「没写 xml:lang 但文本是中文」的显式声明。 */
  function hasHanText(text) {
    return /[\u3400-\u9FFF\uF900-\uFAFF]/.test(String(text == null ? '' : text));
  }

  /* 韩文判定：한국어 译文既不是汉字也不是拉丁字母，没标签时也不能当外文默认展示。 */
  function hasHangulText(text) {
    return /[\uAC00-\uD7AF\u1100-\u11FF]/.test(String(text == null ? '' : text));
  }

  /* 译文纯度判定：一行译文里拉丁字母占比是否压倒性居多。
   * 用途：给「x-translation 有 xml:lang 但标签写错/写成 zh 却塞英文」这种脏数据兜底——
   * 没写标签时我们只认可汉文本，写了标签则尊重标签。此处不参与排序，只供上层提示。 */
  function looksLikeLatinText(text) {
    var s = String(text == null ? '' : text);
    var latin = (s.match(/[A-Za-z\u00C0-\u024F]/g) || []).length;
    var cjk = (s.match(/[\u3400-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/g) || []).length;
    return latin > 0 && cjk === 0;
  }

  /* 中文优先级阶梯（数值越小越优先）：
   *   0 = 简体（zh-CN / zh-Hans / zh-SG / zh-MY）
   *   1 = 裸 zh（有汉字文本时视为简中，理由同上）
   *   2 = 繁体（zh-TW / zh-HK / zh-MO / zh-Hant）
   *   3 = 无语言标签但正文是汉字
   *   99 = 非中文
   * 与历史实现（main.js 的 chineseTranslationPriority）口径一致，
   * 仅补了「裸 zh 有汉字 → 简中」这一条：社区 TTML 里 `xml:lang="zh"`
   * 几乎都是简中译文，按中文位列在繁中之前更符合用户「简中优先」的要求。 */
  function chinesePriority(lang, text) {
    var tag = normalizeLangTag(lang);
    if (!tag) return hasHanText(text) ? 3 : 99;
    if (/^zh-(cn|hans|sg|my)(?:-|$)/.test(tag)) return 0;
    if (tag === 'zh') return 1;
    if (/^zh-(tw|hk|mo|hant)(?:-|$)/.test(tag)) return 2;
    return 99;
  }

  /* 排序键：简中 → 裸中文 → 繁中 → 无标签中文 → 其余（文档序）。
   * 返回数值直接当比较键用，所以 0..3 原样保留、99 收敛成 50（外文统一排在最后，
   * 彼此之间不能再有优先级差别）。罗马音不参与中文优先级，恒为 50。 */
  function translationSortKey(entry) {
    var e = entry || {};
    var p = chinesePriority(e.lang, e.text);
    /* 无标签但正文是汉字 → 与裸 zh 同档（1）：它确定是中文，只是作者漏写标签，
       排在繁体之前符合「简中优先、其次繁中」，也能让 12 语混杂时中文都在顶部。 */
    if (p === 3) return 1;
    return p === 99 ? 50 : p;
  }

  /* 归一 + 去重 + 排序。
   * 输入容忍三种形状：`{lang,text}`、AMLL 官方 `{language,text}`、裸字符串。
   * 去重键为「语言标签 + 正文」，保留首次出现者以稳定文档序。
   * 空文本条目直接丢弃——TTML 里常见 `<span xml:lang="…"></span>` 这类占位。 */
  function normalizeEntries(list) {
    var out = [];
    var seen = Object.create(null);
    var arr = Array.isArray(list) ? list : [];
    for (var i = 0; i < arr.length; i++) {
      var raw = arr[i];
      var obj = (raw && typeof raw === 'object') ? raw : { text: raw };
      var text = String(obj.text == null ? '' : obj.text).replace(/\s+/g, ' ').trim();
      if (!text) continue;
      var lang = normalizeLangTag(obj.lang != null ? obj.lang : obj.language);
      var key = lang + '\u0000' + text;
      if (seen[key]) continue;
      seen[key] = 1;
      out.push({ lang: lang, text: text, index: i });
    }
    out.sort(function (a, b) {
      return (translationSortKey(a) - translationSortKey(b)) || (a.index - b.index);
    });
    return out.map(function (e) { return { lang: e.lang, text: e.text }; });
  }

  /* 语言显示名。只覆盖社区 TTML 里实际出现过的语言（amll-ttml-db 官方支持集），
   * 其余走「首字母大写的主标签」兜底，保证列表永远有可读标签。 */
  var LANG_LABELS = {
    'zh': '中文',
    'zh-cn': '简体中文',
    'zh-hans': '简体中文',
    'zh-sg': '简体中文（新加坡）',
    'zh-my': '简体中文（马来西亚）',
    'zh-tw': '繁體中文',
    'zh-hk': '繁體中文（香港）',
    'zh-mo': '繁體中文（澳門）',
    'zh-hant': '繁體中文',
    'ja': '日本語',
    'ko': '한국어',
    'en': 'English',
    'de': 'Deutsch',
    'es': 'Español',
    'fr': 'Français',
    'it': 'Italiano',
    'pt': 'Português',
    'pt-br': 'Português (Brasil)',
    'pt-pt': 'Português (Portugal)',
    'ru': 'Русский',
    'uk': 'Українська',
    'pl': 'Polski',
    'nl': 'Nederlands',
    'sv': 'Svenska',
    'da': 'Dansk',
    'no': 'Norsk',
    'fi': 'Suomi',
    'cs': 'Čeština',
    'sk': 'Slovenčina',
    'hu': 'Magyar',
    'ro': 'Română',
    'tr': 'Türkçe',
    'el': 'Ελληνικά',
    'ar': 'العربية',
    'he': 'עברית',
    'fa': 'فارسی',
    'hi': 'हिन्दी',
    'th': 'ไทย',
    'vi': 'Tiếng Việt',
    'id': 'Bahasa Indonesia',
    'ms': 'Bahasa Melayu',
    'tl': 'Tagalog',
    'fil': 'Filipino'
  };

  /* 语言名：先精确匹配归一后的标签，再退到主标签（`de-de` → de）。
   * 精确项只用于「同一语言需要区分地区」的少数场景（简体/繁体、葡葡/巴葡），
   * 其余带地区后缀的标签一律显示主语言名——`日本語 JA` 这种叠词没有信息量。 */
  function languageLabel(lang) {
    var tag = normalizeLangTag(lang);
    if (!tag) return '未标注';
    if (LANG_LABELS[tag]) return LANG_LABELS[tag];
    var primary = tag.split('-')[0];
    if (primary && LANG_LABELS[primary]) return LANG_LABELS[primary];
    if (!primary) return '未标注';
    return tag.toUpperCase();
  }

  /* 可用语言列表：排序后的首次出现顺序去重，供小窗渲染单选项。
   * 每项 `{ lang, label, count }`；`count` 是带该语言的歌词行数（当前 UI 未直接展示，
   * 但「某语言覆盖不全」的灰显/提示将来要用，且测试用它验证汇总口径）。 */
  function listLanguages(entries) {
    var arr = Array.isArray(entries) ? entries : [];
    var buckets = [];
    var byLang = Object.create(null);
    for (var i = 0; i < arr.length; i++) {
      var tag = normalizeLangTag(arr[i] && arr[i].lang);
      var key = tag || '';
      if (!byLang[key]) {
        byLang[key] = {
          lang: tag,
          label: languageLabel(tag),
          count: 0,
          priority: translationSortKey(arr[i])
        };
        buckets.push(byLang[key]);
      }
      byLang[key].count++;
    }
    /* 与 normalizeEntries 同一口径排序：简体 → 裸中文 → 繁体 → 无标签中文 → 外文（文档序）。
       不排序会让小窗列表按「首次出现的语言」排列，12 语 TTML 里简中可能掉到第 11 位。 */
    buckets.sort(function (a, b) {
      if (a.priority !== b.priority) return a.priority - b.priority;
      return 0;
    });
    return buckets.map(function (item) {
      return { lang: item.lang, label: item.label, count: item.count };
    });
  }

  /* 从一组条目里按偏好取文本：偏好为空 = 取排序后的第一条（即简中优先的默认选语）。 */
  function pickText(entries, preferredLang) {
    var arr = Array.isArray(entries) ? entries : [];
    if (!arr.length) return '';
    var want = normalizeLangTag(preferredLang);
    if (want) {
      for (var i = 0; i < arr.length; i++) {
        if (normalizeLangTag(arr[i] && arr[i].lang) === want) {
          return String(arr[i].text == null ? '' : arr[i].text);
        }
      }
    }
    var first = arr[0];
    return String(first && first.text != null ? first.text : '');
  }

  /* 「这首歌有没有可默认展示的中文译文」——决定翻译开关的初始状态。
   * 三态（用户已确认的口径）：
   *   - 有简中/繁体中文译文 → 默认开启；
   *   - 只有外文译文 → 默认关闭（译文不进主视图，用户在小窗里手动打开）；
   *   - 没有任何译文 → 翻译侧不可用。 */
  function hasChineseTranslation(entries) {
    var arr = Array.isArray(entries) ? entries : [];
    for (var i = 0; i < arr.length; i++) {
      if (chinesePriority(arr[i] && arr[i].lang, arr[i] && arr[i].text) < 99) return true;
    }
    return false;
  }

  function hasLatinTranslation(entries) {
    var arr = Array.isArray(entries) ? entries : [];
    for (var i = 0; i < arr.length; i++) {
      if (looksLikeLatinText(arr[i] && arr[i].text)) return true;
    }
    return false;
  }

  /* 默认选语：简体 → 裸中文 → 繁体 → 无标签中文 → 空串。
   * 空串表示「没有任何中文译文」，调用方据此把翻译开关置为关闭。
   * 注意不能返回「第一条外文」：那会让「默认关闭翻译」失去依据。 */
  function pickDefaultLang(entries) {
    var arr = Array.isArray(entries) ? entries : [];
    for (var p = 0; p <= 3; p++) {
      for (var i = 0; i < arr.length; i++) {
        if (chinesePriority(arr[i] && arr[i].lang, arr[i] && arr[i].text) === p) {
          return normalizeLangTag(arr[i] && arr[i].lang);
        }
      }
    }
    return '';
  }

  /* 由「每行译文集合」汇总出整首歌的面板状态：
   *   { hasTranslation, hasRoman, langs: [{lang,label,count}], defaultLang, defaultTranslationOn }
   * 行集合接受 { translations, romanizations } 数组；缺字段按空处理。 */
  function buildPanelState(lines) {
    var arr = Array.isArray(lines) ? lines : [];
    var allTrans = [];
    var allRoman = [];
    for (var i = 0; i < arr.length; i++) {
      var line = arr[i] || {};
      var ts = Array.isArray(line.translations) ? line.translations : [];
      for (var j = 0; j < ts.length; j++) {
        // buildPanelState 需要的是「语言集合」，正文只用来判定中文/拉丁，保留原文
        allTrans.push({ lang: normalizeLangTag(ts[j] && ts[j].lang), text: ts[j] && ts[j].text });
      }
      var rs = Array.isArray(line.romanizations) ? line.romanizations : [];
      for (var k = 0; k < rs.length; k++) {
        allRoman.push({ lang: normalizeLangTag(rs[k] && rs[k].lang), text: rs[k] && rs[k].text });
      }
    }
    var langs = listLanguages(allTrans);
    var defaultLang = pickDefaultLang(allTrans);
    return {
      hasTranslation: allTrans.length > 0,
      hasRoman: allRoman.length > 0,
      romanLangs: listLanguages(allRoman),
      langs: langs,
      defaultLang: defaultLang,
      // 只有中文译文才默认开启；纯外文译文默认关闭（用户口径）
      defaultTranslationOn: hasChineseTranslation(allTrans),
      // 供调用方做「外文/中文混杂」提示，暂不参与 UI 决策
      hasLatinOnly: !hasChineseTranslation(allTrans) && hasLatinTranslation(allTrans)
    };
  }

  return {
    normalizeLangTag: normalizeLangTag,
    hasHanText: hasHanText,
    hasHangulText: hasHangulText,
    looksLikeLatinText: looksLikeLatinText,
    chinesePriority: chinesePriority,
    normalizeEntries: normalizeEntries,
    languageLabel: languageLabel,
    listLanguages: listLanguages,
    pickText: pickText,
    pickDefaultLang: pickDefaultLang,
    hasChineseTranslation: hasChineseTranslation,
    buildPanelState: buildPanelState
  };
});
