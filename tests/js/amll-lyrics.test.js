/* AMLL 歌词解析测试
 *
 * 覆盖范围：官方 @applemusic-like-lyrics/lyric 1.1.0 parser 与工程适配层。
 * 依据 https://amll.dev/guides/lyric/formats 与 https://amll.dev/guides/lyric/ttml 。
 *
 * 依赖说明：本测试直接 import 浏览器产物 js/vendor/amll-lyric.bundle.mjs。
 *   - 该文件是自包含 ESM（esbuild --bundle 产物），Node 可直接加载；
 *   - TTML 解析按官方文档要求注入 DOMParser（@xmldom/xmldom），
 *     文档见 https://amll.dev/guides/lyric/quickstart 「TTML 包」一节。
 *   - 若 vendor 产物缺失，相关用例会跳过并给出提示，不影响其余用例。
 *
 * 运行：node tests/js/amll-lyrics.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { amllLinesToLegacyWordLines, adaptAmllTtmlLines, joinWordTexts } = require('../../js/lib/pure.js');

/* vendor 产物以 file:// URL 形式提供给动态 import：
   Windows 下 import('E:\\...') 会被判为未知协议（ERR_UNSUPPORTED_ESM_URL_SCHEME）。 */
const VENDOR_LYRIC_PATH = path.join(__dirname, '..', '..', 'js', 'vendor', 'amll-lyric.bundle.mjs');
const VENDOR_LYRIC = pathToFileURL(VENDOR_LYRIC_PATH).href;
const hasVendor = fs.existsSync(VENDOR_LYRIC_PATH);

// ── 适配层（无需 vendor，纯函数）─────────────────────────────

test('amllLinesToLegacyWordLines：AMLL 行 → 逐字行', () => {
  const out = amllLinesToLegacyWordLines([
    {
      words: [
        { startTime: 1000, endTime: 1500, word: 'Hel' },
        { startTime: 1500, endTime: 2000, word: 'lo' },
      ],
      translatedLyric: '你好',
      romanLyric: 'hei',
      isBG: false,
      isDuet: true,
      startTime: 1000,
      endTime: 2000,
    },
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].time, 1);
  assert.equal(out[0].end, 2);
  assert.deepStrictEqual(out[0].words, [
    { start: 1, end: 1.5, text: 'Hel' },
    { start: 1.5, end: 2, text: 'lo' },
  ]);
  assert.equal(out[0].translation, '你好');
  assert.equal(out[0].romanLyric, 'hei');
  assert.equal(out[0].isDuet, true);
});

test('amllLinesToLegacyWordLines：背景行标记透传（YRC/QRC 整行圆括号）', () => {
  const out = amllLinesToLegacyWordLines([
    { words: [{ startTime: 0, endTime: 1000, word: '背景' }], isBG: true, startTime: 0, endTime: 1000 },
  ]);
  assert.equal(out[0].isBG, true);
});

test('amllLinesToLegacyWordLines：空/非法输入安全', () => {
  assert.deepStrictEqual(amllLinesToLegacyWordLines(null), []);
  assert.deepStrictEqual(amllLinesToLegacyWordLines(undefined), []);
  assert.deepStrictEqual(amllLinesToLegacyWordLines([]), []);
  assert.deepStrictEqual(amllLinesToLegacyWordLines([{}]), [
    { time: 0, end: NaN, words: [], text: '', translation: '', romanLyric: '', isBG: false, isDuet: false },
  ]);
});

test('adaptAmllTtmlLines：endsWithSpace 还原为尾随空格', () => {
  const [line] = adaptAmllTtmlLines({
    lines: [
      {
        words: [
          { startTime: 0, endTime: 500, word: 'Hello', endsWithSpace: true },
          { startTime: 500, endTime: 1000, word: 'world', endsWithSpace: false },
        ],
        translatedLyric: '',
        romanLyric: '',
        isBG: false,
        isDuet: false,
        startTime: 0,
        endTime: 1000,
      },
    ],
  });
  assert.equal(line.words[0].word, 'Hello ');
  assert.equal(line.words[1].word, 'world');
  assert.equal(line._fromTtml, true);
  // 尾随空格得以保留 → 拉丁文不会连成一片
  assert.equal(joinWordTexts(line.words, true), 'Hello world');
});

test('adaptAmllTtmlLines：ruby / obscene / emptyBeat 保留，isBG/isDuet/agent 归一', () => {
  const [line] = adaptAmllTtmlLines({
    lines: [
      {
        words: [
          { startTime: 0, endTime: 500, word: '所', ruby: [{ startTime: 0, endTime: 500, word: 'しょ' }] },
          { startTime: 500, endTime: 900, word: '○', obscene: true },
          { startTime: 900, endTime: 1000, word: '♪', emptyBeat: true },
        ],
        isBG: true,
        isDuet: 1,
        startTime: 0,
        endTime: 1000,
      },
    ],
  });
  assert.deepStrictEqual(line.words[0].ruby, [{ startTime: 0, endTime: 500, word: 'しょ' }]);
  assert.equal(line.words[1].obscene, true);
  assert.equal(line.words[2].emptyBeat, true);
  assert.equal(line.isBG, true);
  assert.equal(line.isDuet, true);
  assert.equal(line.agent, '');
  assert.equal(line._fromTtml, true);
});

test('adaptAmllTtmlLines：不修改传入对象（纯函数）', () => {
  const input = { lines: [{ words: [{ startTime: 0, endTime: 1, word: 'a', endsWithSpace: true }], isBG: false }] };
  const snapshot = JSON.stringify(input);
  adaptAmllTtmlLines(input);
  assert.equal(JSON.stringify(input), snapshot);
});

test('adaptAmllTtmlLines：空输入安全', () => {
  assert.deepStrictEqual(adaptAmllTtmlLines(null), []);
  assert.deepStrictEqual(adaptAmllTtmlLines({}), []);
  assert.deepStrictEqual(adaptAmllTtmlLines({ lines: [] }), []);
});

// ── 官方 parser 集成（需要 vendor 产物）──────────────────────

test('vendor bundle 存在且只导出工程实际使用的解析器', { skip: !hasVendor && 'js/vendor/amll-lyric.bundle.mjs 不存在，请先运行 tools/amll-build 构建' }, async () => {
  const L = await import(VENDOR_LYRIC);
  /* 2026-10-31 解析器瘦身：entry 只导出 Harmonia 实际使用的符号
     （parseTTML/parseQrc/parseYrc/parseLrcLike/parseLrc）。
     parseSPL/parseEslrc 等零引用解析器随 entry 收窄从产物消失，
     断言因此反转为「必须不存在」—— 这是裁剪真的生效的证据。
     见 docs/AMLL-许可证分析与低性能设备优化方案.md §4-A2。 */
  for (const name of ['parseLrcLike', 'parseYrc', 'parseQrc', 'parseTTML', 'parseLrc']) {
    assert.equal(typeof L[name], 'function', `应导出 ${name}`);
  }
  for (const name of ['parseSPL', 'parseEslrc']) {
    assert.equal(typeof L[name], 'undefined', `零引用解析器 ${name} 应已被裁剪`);
  }
});

test('parseYrc：整行圆括号识别为背景行并去括号', { skip: !hasVendor && '缺少 vendor 产物' }, async () => {
  const L = await import(VENDOR_LYRIC);
  const yrc = '[190871,1984](190871,361,0)For (191232,172,0)the (191404,376,0)first (191780,1075,0)time\n' +
    '[193459,4198](193459,412,0)(What\'s (193871,574,0)past (194445,506,0)is (194951,2706,0)past)';
  const lines = L.parseYrc(yrc);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].isBG, false);
  assert.equal(lines[0].words[0].word, 'For ');
  assert.equal(lines[0].words[0].startTime, 190871);
  // 第二行整行被圆括号包裹 → 背景行，且括号被去除
  assert.equal(lines[1].isBG, true);
  assert.ok(!lines[1].words.some((w) => /[()]/.test(w.word)), '背景行不应残留圆括号');
});

test('parseQrc：逐字时间与行时间正确', { skip: !hasVendor && '缺少 vendor 产物' }, async () => {
  const L = await import(VENDOR_LYRIC);
  const lines = L.parseQrc('[190871,1984]For (190871,361)the (191232,172)first (191404,376)time(191780,1075)');
  assert.equal(lines.length, 1);
  assert.equal(lines[0].startTime, 190871);
  assert.equal(lines[0].endTime, 190871 + 1984);
  assert.equal(lines[0].words[0].word, 'For ');
  assert.equal(lines[0].words[0].endTime, 190871 + 361);
});

test('parseLrcLike：返回元数据 + 行，且支持 LRC 家族时间戳', { skip: !hasVendor && '缺少 vendor 产物' }, async () => {
  const L = await import(VENDOR_LYRIC);
  const r = L.parseLrcLike('[ti:Test]\n[ar:Artist]\n[00:01.00]hello\n[00:03.00]world');
  assert.ok(Array.isArray(r.lines) && r.lines.length === 2);
  assert.equal(r.lines[0].startTime, 1000);
  /* 元数据形状为 AmllMetadata[]，即 [键, 值数组] 的数组（非对象字面量）：
     type AmllMetadata = [string, string[]] —— 见 ttml 包类型声明。 */
  assert.ok(Array.isArray(r.metadata), 'metadata 应为数组');
  const meta = new Map(r.metadata);
  assert.deepStrictEqual(meta.get('ti'), ['Test']);
  assert.deepStrictEqual(meta.get('ar'), ['Artist']);
});

test('parseLrcLike：SPL 规范时间戳（毫秒不足 3 位按后位补 0）', { skip: !hasVendor && '缺少 vendor 产物' }, async () => {
  const L = await import(VENDOR_LYRIC);
  // 文档：`[3:12.5]` 表示 3 分 12 秒 500 毫秒，而非 5 毫秒
  const r = L.parseLrcLike('[3:12.5]你好椒盐音乐');
  assert.equal(r.lines.length, 1);
  assert.equal(r.lines[0].startTime, (3 * 60 + 12) * 1000 + 500);
});

test('parseTTML：行内翻译音译 + 背景人声 + 对唱', { skip: !hasVendor ? '缺少 vendor 产物' : (!hasDomParser() && '缺少 @xmldom/xmldom（见文件末尾说明）') }, async () => {
  installDomParser();
  const L = await import(VENDOR_LYRIC);
  const ttml = `<?xml version="1.0" encoding="UTF-8"?>
<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata"
    xmlns:itunes="http://music.apple.com/lyric-ttml-internal" xml:lang="ja" itunes:timing="Word">
  <head><metadata>
    <ttm:agent type="person" xml:id="v1"/><ttm:agent type="person" xml:id="v2"/>
  </metadata></head>
  <body><div>
    <p begin="10.000" end="12.000" itunes:key="L1" ttm:agent="v1">
      <span begin="10.000" end="10.500">こ</span><span begin="10.500" end="12.000">れ</span>
      <span ttm:role="x-translation" xml:lang="zh-Hans">这是</span>
      <span ttm:role="x-roman" xml:lang="ja-Latn">kore</span>
      <span ttm:role="x-bg" begin="10.200" end="11.500"><span begin="10.200" end="11.500">背景</span></span>
    </p>
  </div></body>
</tt>`;
  const adapted = adaptAmllTtmlLines(L.parseTTML(ttml));
  const main = adapted.find((l) => !l.isBG);
  const bg = adapted.find((l) => l.isBG);
  assert.ok(main, '应有正文行');
  assert.equal(main.translatedLyric, '这是');
  assert.equal(main.romanLyric, 'kore');
  assert.equal(main.startTime, 10000);
  assert.deepStrictEqual(main.words.map((w) => w.word), ['こ', 'れ']);
  assert.ok(bg, '应有背景人声行');
  assert.equal(bg.words.map((w) => w.word).join(''), '背景');
});

test('parseTTML：Apple Music Head Sidecar 翻译音译（手写解析器不支持）', { skip: !hasVendor ? '缺少 vendor 产物' : (!hasDomParser() && '缺少 @xmldom/xmldom（见文件末尾说明）') }, async () => {
  installDomParser();
  const L = await import(VENDOR_LYRIC);
  const ttml = `<?xml version="1.0" encoding="UTF-8"?>
<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata"
    xmlns:itunes="http://music.apple.com/lyric-ttml-internal" xml:lang="ja" itunes:timing="Word">
  <head>
    <metadata><ttm:agent type="person" xml:id="v1"/></metadata>
    <iTunesMetadata xmlns="http://music.apple.com/lyric-ttml-internal">
      <translations><translation xml:lang="zh-Hans-CN"><text for="L1">第一行翻译</text></translation></translations>
      <transliterations><transliteration xml:lang="ja-Latn"><text for="L1">dai ichi</text></transliteration></transliterations>
    </iTunesMetadata>
  </head>
  <body><div>
    <p begin="10.000" end="12.000" itunes:key="L1" ttm:agent="v1">
      <span begin="10.000" end="11.000">だい</span><span begin="11.000" end="12.000">いち</span>
    </p>
  </div></body>
</tt>`;
  const [line] = adaptAmllTtmlLines(L.parseTTML(ttml));
  assert.equal(line.translatedLyric, '第一行翻译', 'Head Sidecar 翻译应并入 translatedLyric');
  assert.equal(line.romanLyric, 'dai ichi', 'Head Sidecar 音译应并入 romanLyric');
});

test('parseTTML：tts:ruby 注音与 amll:obscene 保留到 word', { skip: !hasVendor ? '缺少 vendor 产物' : (!hasDomParser() && '缺少 @xmldom/xmldom（见文件末尾说明）') }, async () => {
  installDomParser();
  const L = await import(VENDOR_LYRIC);
  const ttml = `<?xml version="1.0" encoding="UTF-8"?>
<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata"
    xmlns:itunes="http://music.apple.com/lyric-ttml-internal" xmlns:amll="http://www.example.com/ns/amll"
    xmlns:tts="http://www.w3.org/ns/ttml#styling" itunes:timing="Word">
  <head><metadata><ttm:agent type="person" xml:id="v1"/></metadata></head>
  <body><div>
    <p begin="20.000" end="22.000" itunes:key="L1" ttm:agent="v1">
      <span tts:ruby="container" begin="20.000" end="21.000">
        <span tts:ruby="base">所</span>
        <span tts:ruby="textContainer"><span tts:ruby="text" begin="20.000" end="20.500">しょ</span></span>
      </span>
      <span begin="21.000" end="22.000" amll:obscene="true">○</span>
    </p>
  </div></body>
</tt>`;
  const [line] = adaptAmllTtmlLines(L.parseTTML(ttml));
  const rubyWord = line.words.find((w) => Array.isArray(w.ruby));
  assert.ok(rubyWord, '应保留 ruby 注音');
  assert.equal(rubyWord.ruby[0].word, 'しょ');
  const obsceneWord = line.words.find((w) => w.obscene);
  assert.ok(obsceneWord, '应保留 amll:obscene 标记');
});

/* 回归防护：normalizeAMLLWord 曾把词重建为只剩 {startTime,endTime,word} 三个字段，
 * 导致解析层正确解析出的 ruby / obscene / emptyBeat / romanWord 在归一化时被抹平，
 * 上层「已支持注音与掩码」实际不生效。此用例断言适配层确实透传了这些字段；
 * 浏览器侧的归一化透传由 .amll-ttml-compare.cjs 实测覆盖（官方 ruby=1 vs 手写=0）。
 *
 * 字段语义（实测 ttml 1.0.1）：
 *  - obscene 来自 amll:obscene="true" → 布尔；
 *  - emptyBeat 来自 amll:empty-beat，官方用 parseInt 解析 → **数值**节拍数，
 *    故 "true" 会得到 NaN 并被官方丢弃，必须写成数字才会出现在输出中。 */
test('回归：适配层不得丢弃 word 上的 ruby/obscene/emptyBeat/romanWord', { skip: !hasVendor && '缺少 vendor 产物' }, async () => {
  installDomParser();
  const L = await import(VENDOR_LYRIC);
  const ttml = `<?xml version="1.0" encoding="UTF-8"?>
<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata"
    xmlns:itunes="http://music.apple.com/lyric-ttml-internal" xmlns:amll="http://www.example.com/ns/amll"
    xmlns:tts="http://www.w3.org/ns/ttml#styling" itunes:timing="Word">
  <head><metadata><ttm:agent type="person" xml:id="v1"/></metadata></head>
  <body><div>
    <p begin="20.000" end="23.000" itunes:key="L1" ttm:agent="v1">
      <span begin="20.000" end="21.000">所詮</span>
      <span tts:ruby="container" begin="21.000" end="22.000">
        <span tts:ruby="base">夢</span>
        <span tts:ruby="textContainer"><span tts:ruby="text" begin="21.000" end="21.500">ゆめ</span></span>
      </span>
      <span begin="22.000" end="22.400" amll:obscene="true">○</span>
      <span begin="22.400" end="22.800" amll:empty-beat="2">♪</span>
    </p>
  </div></body>
</tt>`;
  const [line] = adaptAmllTtmlLines(L.parseTTML(ttml));
  const all = line.words;
  const rubyWord = all.find((w) => Array.isArray(w.ruby) && w.ruby.length);
  assert.ok(rubyWord, 'ruby 应存在于某个词上');
  assert.equal(rubyWord.ruby[0].word, 'ゆめ');
  assert.ok(all.some((w) => w.obscene === true), 'obscene 应为布尔 true');
  const beatWord = all.find((w) => w.emptyBeat !== undefined);
  assert.ok(beatWord, 'emptyBeat 应存在于某个词上');
  assert.strictEqual(beatWord.emptyBeat, 2, 'emptyBeat 应保持数值语义（不得布尔化）');
  // 文本完整性：注音不得吞掉基准文本
  assert.ok(all.map((w) => w.word).join('').includes('所詮'), '基文本不得丢失');
  assert.ok(all.map((w) => w.word).join('').includes('夢'), '注音基准文本不得丢失');
});

// ── AMLL 样式与引擎版本一致性（回归防护）────────────────────

/* 背景：AMLL 核心样式随版本变化，且 JS 与 CSS 的 CSS-module 类名、自定义属性必须配套。
 * 曾经发生过的事故：引擎升到 core 0.6.0，但 main.html 仍引用 0.5.1 的 CDN 样式。
 * 0.6.0 改用 mask-image 渐变实现逐字高亮，依赖 --bright-mask-alpha / --dark-mask-alpha
 * 与 .FmKaba_gradientMask 类，这些在 0.5.1 样式里都不存在；变量缺失时 JS 兜底取 1，
 * 渐变两侧同色 → 已唱与未唱无差别，表现为「所有歌词一律全白」。
 *
 * 这类问题不会让任何单元测试失败，也不会抛错，只能靠版本一致性断言拦住。
 * 浏览器侧的实际渲染由 .amll-highlight.cjs 实测覆盖（11 项断言）。 */

const MAIN_HTML_PATH = path.join(__dirname, '..', '..', 'main.html');
const VENDOR_CSS_PATH = path.join(__dirname, '..', '..', 'css', 'vendor', 'amll-core.css');

test('main.html 引用本地 AMLL 样式，且不残留其它版本的 CDN 样式', () => {
  const html = fs.readFileSync(MAIN_HTML_PATH, 'utf8');
  assert.ok(/href="css\/vendor\/amll-core\.css"/.test(html), 'main.html 应引用 css/vendor/amll-core.css');
  // 任何 applemusic-like-lyrics 的 CDN 样式引用都意味着可能与本地引擎版本不一致
  const cdnStyle = html.match(/href="https:\/\/[^"]*applemusic-like-lyrics[^"]*\.css[^"]*"/g) || [];
  assert.deepStrictEqual(cdnStyle, [], '不应再引用 CDN 上的 AMLL 样式（版本会与本地引擎脱节）');
});

test('AMLL 样式定义了逐字高亮所需的类与自定义属性', { skip: !fs.existsSync(VENDOR_CSS_PATH) && '缺少 css/vendor/amll-core.css' }, () => {
  const css = fs.readFileSync(VENDOR_CSS_PATH, 'utf8');
  // 逐字高亮的两个关键变量：缺失时 JS 兜底双双取 1，渐变失效 → 全白
  assert.ok(css.includes('--bright-mask-alpha'), '样式应定义 --bright-mask-alpha');
  assert.ok(css.includes('--dark-mask-alpha'), '样式应定义 --dark-mask-alpha');
  assert.ok(css.includes('gradientMask'), '样式应包含 gradientMask 规则（高亮行标记）');
});

test('AMLL JS 使用的 CSS-module 类名在样式中均有定义', { skip: !hasVendor && '缺少 vendor 产物' }, () => {
  const js = fs.readFileSync(VENDOR_LYRIC_PATH.replace(/amll-lyric/, 'amll-core'), 'utf8');
  const css = fs.readFileSync(VENDOR_CSS_PATH, 'utf8');
  const jsNames = [...new Set([...js.matchAll(/"(FmKaba_[A-Za-z0-9_-]+)"/g)].map((m) => m[1]))];
  assert.ok(jsNames.length > 0, '应从 core bundle 中提取到 CSS-module 类名');
  const missing = jsNames.filter((n) => !css.includes('.' + n));
  assert.deepStrictEqual(missing, [], '以下类名 JS 在用但样式未定义（版本不一致）: ' + missing.join(', '));
});

// ── 辅助 ────────────────────────────────────────────────────
/* 按官方文档要求为 Node 环境注入 DOMParser：
 * 「TTML 包默认在浏览器环境下工作……若要在 Node 环境使用，需要在构造时传入这几个工具的实现」
 * https://amll.dev/guides/lyric/quickstart
 * 这里注入到全局，因为 parseTTML 便捷函数内部自行 new TTMLParser()。
 *
 * 关于 @xmldom/xmldom 的取值路径：本仓库的 tests/ 约定为「零依赖、无需 npm install」，
 * 故不从 Harmonia 自身的 package.json 引入该依赖，而是复用构建工程
 * tools/amll-build/node_modules（它作为 devDependency 已安装 xmldom）。
 * 两者都不存在时返回 false，由调用方跳过 TTML 用例而非判定失败。 */
function hasDomParser() {
  if (typeof globalThis.DOMParser === 'function') return true;
  return !!loadXmldom();
}

function loadXmldom() {
  const candidates = [
    '@xmldom/xmldom',
    path.join(__dirname, '..', '..', 'tools', 'amll-build', 'node_modules', '@xmldom', 'xmldom'),
  ];
  for (const id of candidates) {
    try {
      const mod = require(id);
      if (mod && (mod.DOMParser || (mod.default && mod.default.DOMParser))) {
        return mod.DOMParser || mod.default.DOMParser;
      }
    } catch (_) { /* 继续尝试下一个候选 */ }
  }
  return null;
}

function installDomParser() {
  if (typeof globalThis.DOMParser === 'function') return;
  const Impl = loadXmldom();
  if (!Impl) {
    throw new Error(
      '缺少 @xmldom/xmldom（Node 下解析 TTML 所需）：请在 Harmonia/tools/amll-build 执行 ' +
      'npm install --ignore-scripts --registry=https://registry.npmmirror.com'
    );
  }
  globalThis.DOMParser = Impl;
}
