/* Apple Music 风格切歌过渡 —— 封面叠化浮现（dissolve）回归护栏
 *
 * 效果语义：正在播放时切到下一首，旧封面完全不动、静止铺底，
 *   新封面（下一首歌曲的专辑图）在原位置从全透明缓慢淡入 —— “慢慢浮现”，
 *   纯 opacity 动画（1.2s），无缩放、无位移、中间无空窗；
 *   ghost 由 JS 在新图完全浮现后（1280ms）移除。
 * 历史形态（均已被取代，断言不得回退）：旧图先淡到空 → 150ms 后换 src → 新图再淡入；
 *   以及两图互相同步缩放淡出/淡入的交叉叠化。
 *
 * 运行：cd Harmonia; npm run test:js
 * 依赖：零依赖（见 cover-scale.test.js 的约定说明）。静态断言覆盖双源
 * （网页版 Harmonia/ 与客户端 HarmoniaApp/网页源码/，独立检出缺客户端时跳过其断言）；
 * 行为断言用 vm + 手写假 DOM 在双源的真实 endTrackTransition 源码上执行。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..', '..');
const SOURCES = [
  { name: 'web-src', css: path.join(ROOT, 'css', 'player.css'), js: path.join(ROOT, 'js', 'main.js') },
  { name: 'client-src',
    css: path.join(ROOT, '..', 'HarmoniaApp', '网页源码', 'css', 'player.css'),
    js: path.join(ROOT, '..', 'HarmoniaApp', '网页源码', 'js', 'main.js') },
];
const available = SOURCES.filter((s) => fs.existsSync(s.css) && fs.existsSync(s.js));
if (!available.length) throw new Error('RED: 两个源的 player.css / main.js 都不存在？');

/* ── 源码静态抽取（与 kugou-auth-grade.test.js 同款实现） ── */
function extractFunction(source, name) {
  const mark = 'function ' + name + '(';
  const start = source.indexOf(mark);
  if (start < 0) return null;
  let i = start + mark.length - 1;
  let paren = 0; let inStr0 = null;
  for (; i < source.length; i++) {
    const ch = source[i];
    if (inStr0) { if (ch === '\\') { i++; continue; } if (ch === inStr0) inStr0 = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { inStr0 = ch; continue; }
    if (ch === '(') paren++;
    else if (ch === ')') { paren--; if (paren === 0) { i++; break; } }
  }
  while (i < source.length && source[i] !== '{') i++;
  if (source[i] !== '{') return null;
  let depth = 0; let inStr = null;
  for (; i < source.length; i++) {
    const ch = source[i];
    if (inStr) { if (ch === '\\') { i++; continue; } if (ch === inStr) inStr = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; continue; }
    if (ch === '{') depth++; else if (ch === '}') { depth--; if (depth === 0) break; }
  }
  return depth === 0 ? source.slice(start, i + 1) : null;
}

/* ── 1. CSS 静态契约 ── */
for (const src of available) {
  const css = fs.readFileSync(src.css, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  test(`${src.name} CSS：ghost 静止铺底，只有新图做纯 opacity 缓慢浮现`, () => {
    /* 容器必须是定位上下文，主 img 必须压在 ghost 之上 */
    assert.match(css, /\.album-cover\{[^}]*position:relative/, '缺少 .album-cover{position:relative}');
    assert.match(css, /\.album-cover>img:not\(\.am-cover-ghost\)\{[^}]*z-index:1/, '主 img 未垫高到 ghost 之上');
    const ghost = css.match(/\.album-cover \.am-cover-ghost\{([^}]*)\}/);
    assert.ok(ghost, '未找到 .am-cover-ghost 规则');
    assert.match(ghost[1], /position:absolute/, 'ghost 未绝对定位（无法与主图叠在同一区域）');
    assert.match(ghost[1], /z-index:0/, 'ghost 未垫底');
    assert.doesNotMatch(ghost[1], /animation/, '旧封面必须全程静止铺底，ghost 不应挂任何动画');
    const enter = css.match(/\.album-cover\.track-transition-in>img:not\(\.am-cover-ghost\)\{([^}]*)\}/);
    assert.ok(enter, '入场规则应为「容器类 + 排除 ghost 的 img」选择器');
    assert.match(enter[1], /animation:amTrackIn\s+1\.2s/, '新图应为 1.2s 缓慢浮现');
    const kfBody = css.slice(css.indexOf('@keyframes amTrackIn{'));
    assert.match(kfBody, /from\{opacity:0\}\s*to\{opacity:1\}/, 'amTrackIn 应是从 opacity 0 到 1 的纯淡入');
    assert.doesNotMatch(kfBody.slice(0, kfBody.indexOf('\n}') + 2), /transform/, '浮现过程不得有缩放/位移');
  });
  test(`${src.name} CSS：缩放叠化与顺序淡出形态均已移除`, () => {
    /* 用 (?![\w-]) 而非 \b：否则会把 .track-transition-in 误当旧类命中 */
    assert.doesNotMatch(css, /\.album-cover\.track-transition(?![\w-])/, '旧的 .track-transition 退场选择器应已删除');
    assert.doesNotMatch(css, /amTrackOut/, '旧形态的 ghost 淡出关键帧应整体移除（现在旧图不动）');
    assert.match(css, /\.song-title\.track-transition-in/, '标题入场规则不应被误删');
  });
}

/* ── 2. JS 静态契约 ── */
for (const src of available) {
  const mainSrc = fs.readFileSync(src.js, 'utf8');
  test(`${src.name} JS：换图路径接入叠化通道`, () => {
    assert.ok(extractFunction(mainSrc, 'endTrackTransition'), 'RED: 缺少 endTrackTransition');
    assert.doesNotMatch(mainSrc, /classList\.add\('track-transition'\)/, '旧的顺序淡出类不应再被添加');
    /* playSong 预加载前不得抢跑写 albumArt.src（否则旧图快照拿到的是新图） */
    const seg = mainSrc.match(/if \(albumArtUrl\) \{[\s\S]{0,120}?applyAlbumArtWithPreload\(/);
    assert.ok(seg, '未找到 playSong 非缓存分支的 applyAlbumArtWithPreload 接线');
    assert.doesNotMatch(seg[0], /albumArt\.src\s*=/, '预加载前抢跑写入了 albumArt.src');
    /* 智能过渡/无缝路径的 loadAlbumArt 也必须走 endTrackTransition 叠化通道 */
    const la = extractFunction(mainSrc, 'loadAlbumArt');
    assert.ok(la && /img\.onload[\s\S]*?endTrackTransition\(/.test(la), 'loadAlbumArt 换图未走交叉淡化通道');
    /* ghost 清理定时器必须不早于 1.2s 动画结束（CSS 与 JS 的时长契约） */
    const et = extractFunction(mainSrc, 'endTrackTransition');
    assert.match(et, /\},\s*1280\);/, 'endTrackTransition 清理时长应为 1280ms（≥CSS 1.2s 浮现动画）');
    /* 无缝 crossfade 的元数据分支需触发标题/歌手入场（与相邻路径对齐） */
    assert.equal((mainSrc.match(/startTrackTransition\(\);/g) || []).length, 4,
      'startTrackTransition() 调用点应为 4 处（playSong/stSwitchSongMeta/gapless×2）');
  });
}

/* ── 3. 行为断言：在假 DOM 上执行双源真实 endTrackTransition ── */
function makeEl(tag) {
  const set = new Set();
  const el = {
    tagName: tag,
    children: [],
    parentNode: null,
    attrs: {},
    classList: {
      add: (c) => set.add(c),
      remove: (c) => set.delete(c),
      contains: (c) => set.has(c),
    },
    _classes: set,
    appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
    getAttribute(n) { return Object.prototype.hasOwnProperty.call(this.attrs, n) ? this.attrs[n] : null; },
    setAttribute(n, v) { this.attrs[n] = v; },
    remove() {
      if (!this.parentNode) return;
      const i = this.parentNode.children.indexOf(this);
      if (i >= 0) this.parentNode.children.splice(i, 1);
      this.parentNode = null;
    },
    querySelector(sel) {
      if (sel === 'img:not(.am-cover-ghost)') {
        return this.children.find((c) => c.tagName === 'img' && !c.classList.contains('am-cover-ghost')) || null;
      }
      return null;
    },
    querySelectorAll(sel) {
      if (sel === '.am-cover-ghost') return this.children.filter((c) => c.classList.contains('am-cover-ghost')).slice();
      return [];
    },
    get offsetWidth() { return 220; },
  };
  /* 真实 DOM 中 className 赋值与 classList 是同一份状态；被测代码用
     ghost.className = 'am-cover-ghost' 打标，替身必须保持两者同步 */
  Object.defineProperty(el, 'className', {
    get() { return [...set].join(' '); },
    set(v) { set.clear(); String(v).split(/\s+/).filter(Boolean).forEach((c) => set.add(c)); },
    configurable: true,
    enumerable: true,
  });
  /* 真实 DOM 中 img.src = url 会同步反映到属性；被测代码用 getAttribute('src')
     取旧图，测试里 applySrc 用的是 .src 属性赋值 —— 必须保持双通道一致 */
  Object.defineProperty(el, 'src', {
    get() { return this.attrs.src; },
    set(v) { this.attrs.src = v; },
    configurable: true,
    enumerable: true,
  });
  return el;
}

function buildSandbox({ jsFile, coverImgSrc, enabled }) {
  const mainSrc = fs.readFileSync(jsFile, 'utf8');
  const timers = [];
  let tid = 0;
  const cover = makeEl('div');
  const mainImg = makeEl('img');
  mainImg.attrs.src = coverImgSrc;
  cover.appendChild(mainImg);
  const sandbox = {
    console,
    document: {
      querySelector: (sel) => (sel === '.album-cover' ? cover : null),
      createElement: (tag) => makeEl(tag),
    },
    localStorage: { getItem: () => (enabled ? 'true' : 'false') },
    setTimeout: (fn, ms) => { timers.push({ id: ++tid, fn, ms }); return tid; },
    clearTimeout: (id) => { const i = timers.findIndex((t) => t.id === id); if (i >= 0) timers.splice(i, 1); },
    flushTimers() { const snap = timers.splice(0, timers.length); snap.forEach((t) => t.fn()); },
    cover, mainImg,
  };
  vm.createContext(sandbox);
  vm.runInContext(
    'const TRACK_TRANSITION_KEY = "trackTransitionEnabled";\n' +
    'let _trackTransitionTimer = null;\nlet _trackCleanupTimer = null;\n' +
    extractFunction(mainSrc, 'isTrackTransitionEnabled') + '\n' +
    extractFunction(mainSrc, 'endTrackTransition'),
    sandbox,
  );
  return sandbox;
}

for (const src of available) {
  test(`${src.name} 行为：切歌时旧图 ghost 与新图同场叠化，动画结束 ghost 移除`, () => {
    const sb = buildSandbox({ jsFile: src.js, coverImgSrc: 'https://cdn/old.jpg', enabled: true });
    let applied = 0;
    sb.endTrackTransition(() => { applied++; sb.mainImg.src = 'https://cdn/new.jpg'; });
    assert.equal(applied, 1, 'applySrc 必须同帧执行（不再有 150ms 空窗等待）');
    const ghosts = sb.cover.querySelectorAll('.am-cover-ghost');
    assert.equal(ghosts.length, 1, '应存在旧图 ghost 层');
    assert.equal(ghosts[0].src, 'https://cdn/old.jpg', 'ghost 必须快照旧封面 URL');
    assert.equal(ghosts[0].getAttribute('aria-hidden'), 'true', 'ghost 需对读屏隐藏');
    assert.ok(sb.cover.classList.contains('track-transition-in'), '容器应挂入场类');
    sb.flushTimers();
    assert.equal(sb.cover.querySelectorAll('.am-cover-ghost').length, 0, '动画结束后 ghost 应被移除');
    assert.ok(!sb.cover.classList.contains('track-transition-in'), '动画结束后入场类应被移除');
  });

  test(`${src.name} 行为：首播 data: 占位图不建 ghost，仅新图淡入`, () => {
    const sb = buildSandbox({ jsFile: src.js, coverImgSrc: 'data:image/gif;base64,R0lGOD', enabled: true });
    let applied = 0;
    sb.endTrackTransition(() => { applied++; });
    assert.equal(applied, 1, 'applySrc 应执行');
    assert.equal(sb.cover.querySelectorAll('.am-cover-ghost').length, 0, '占位图不应作为旧图叠化');
    assert.ok(sb.cover.classList.contains('track-transition-in'), '新图入场淡入照常');
    sb.flushTimers();
  });

  test(`${src.name} 行为：动画被打断时旧 ghost 先清理，再按当前图重建`, () => {
    const sb = buildSandbox({ jsFile: src.js, coverImgSrc: 'https://cdn/old.jpg', enabled: true });
    sb.endTrackTransition(() => { sb.mainImg.src = 'https://cdn/mid.jpg'; });
    /* 不等 flush，直接触发第二轮切歌 */
    sb.endTrackTransition(() => { sb.mainImg.src = 'https://cdn/new.jpg'; });
    const ghosts = sb.cover.querySelectorAll('.am-cover-ghost');
    assert.equal(ghosts.length, 1, '同一时刻至多一张 ghost');
    assert.equal(ghosts[0].src, 'https://cdn/mid.jpg', '新一轮 ghost 应取打断时刻的当前图');
    sb.flushTimers();
    assert.equal(sb.cover.querySelectorAll('.am-cover-ghost').length, 0);
  });

  test(`${src.name} 行为：设置开关关闭时直换 src，无 ghost 无动画类`, () => {
    const sb = buildSandbox({ jsFile: src.js, coverImgSrc: 'https://cdn/old.jpg', enabled: false });
    let applied = 0;
    sb.endTrackTransition(() => { applied++; });
    assert.equal(applied, 1, 'applySrc 应执行');
    assert.equal(sb.cover.querySelectorAll('.am-cover-ghost').length, 0);
    assert.ok(!sb.cover.classList.contains('track-transition-in'), '关闭开关不得挂动画类');
  });
}
