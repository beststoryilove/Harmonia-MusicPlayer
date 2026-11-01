/* 无歌词 / 纯音乐时播放卡片平滑居中（网页版 Harmonia/ 移植自 App 端
 * HarmoniaApp/网页源码/，同源分叉双份实现）。
 *
 * 设计文档：HarmoniaApp/docs/superpowers/specs/2026-09-30-no-lyrics-player-centering-design.md
 *
 * 运行：cd Harmonia && npm run test:js
 * 依赖：零依赖。用 vm 静态抽取 js/main.js 里的纯函数执行，不加载整个页面。
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const mainSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'main.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'css', 'player.css'), 'utf8');

/* ── 源码静态抽取工具（与 App 端测试同一套约定） ── */

/* 定位 `function NAME(...) { ... }`，按花括号配平取完整函数文本。
   形参列表可能含 `options = {}` 这类默认值，所以要跳过括号里的内容。 */
function extractFunction(source, name) {
  const mark = 'function ' + name; const start = source.indexOf(mark); if (start < 0) return null;
  let i = start + mark.length;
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

/* 定位顶层 `const NAME = ...;`（可能跨行，如 new Set([...])）。 */
function extractConst(source, name) {
  const mark = 'const ' + name + ' = '; const start = source.indexOf(mark); if (start < 0) return null;
  let i = start + mark.length; let depth = 0; let inStr = null;
  for (; i < source.length; i++) {
    const ch = source[i];
    if (inStr) { if (ch === '\\') { i++; continue; } if (ch === inStr) inStr = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; continue; }
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    else if (ch === ';' && depth === 0) break;
  }
  return depth === 0 ? source.slice(start, i + 1) : null;
}

/* 定位 `if (COND) { ... } else { ... }` 里 else 分支的函数体文本（花括号配平）。
   比 indexOf('} else {') 可靠：不受内层 else 干扰。 */
function extractIfElseBranch(body, condText) {
  const start = body.indexOf(condText); if (start < 0) return null;
  let i = body.indexOf('{', start); if (i < 0) return null;
  let depth = 0; let inStr = null;
  for (; i < body.length; i++) {
    const ch = body[i];
    if (inStr) { if (ch === '\\') { i++; continue; } if (ch === inStr) inStr = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) break; }
  }
  if (depth !== 0) return null;
  let j = i + 1;
  while (j < body.length && /\s/.test(body[j])) j++;
  if (!body.startsWith('else', j)) return null;
  while (j < body.length && body[j] !== '{') j++;
  if (body[j] !== '{') return null;
  const open = j;
  let d2 = 0; let s2 = null;
  for (; j < body.length; j++) {
    const ch = body[j];
    if (s2) { if (ch === '\\') { j++; continue; } if (ch === s2) s2 = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { s2 = ch; continue; }
    if (ch === '{') d2++;
    else if (ch === '}') { d2--; if (d2 === 0) break; }
  }
  return d2 === 0 ? body.slice(open + 1, j) : null;
}

/* ── 抽取被测纯函数（缺任何一个都视为 RED，直接让本文件失败） ── */
function requireSrc(src, label) {
  if (!src) throw new Error(`RED: js/main.js 中缺少 ${label}（居中功能尚未移植？）`);
  return src;
}

const lineTextSrc = requireSrc(extractFunction(mainSrc, 'lineTextFromAMLL'), 'lineTextFromAMLL');
const probeSrc = requireSrc(extractFunction(mainSrc, 'lyricProbeText'), 'lyricProbeText');
const hasEffSrc = requireSrc(extractFunction(mainSrc, 'hasEffectiveLyricLines'), 'hasEffectiveLyricLines');
const placeholderSrc = requireSrc(extractConst(mainSrc, 'LYRICS_PLACEHOLDER_TEXTS'), 'LYRICS_PLACEHOLDER_TEXTS');
const decideSrc = requireSrc(extractFunction(mainSrc, 'decideLyricsPanelState'), 'decideLyricsPanelState');

const lyricSandbox = { console };
vm.createContext(lyricSandbox);
vm.runInContext(lineTextSrc, lyricSandbox);
vm.runInContext(placeholderSrc, lyricSandbox);
vm.runInContext(probeSrc, lyricSandbox);
vm.runInContext(hasEffSrc, lyricSandbox);
const hasEffectiveLyricLines = lyricSandbox.hasEffectiveLyricLines;

const decideSandbox = { console };
vm.createContext(decideSandbox);
const decideLyricsPanelState = vm.runInContext(`(${decideSrc})`, decideSandbox);

/* 构造真实形状的 AMLL 行（words 非空、endTime > startTime，与 normalizeAMLLLines 输出一致） */
const mkLine = (text, start = 0, end = 5000) => ({
  words: [{ word: text, startTime: start, endTime: end }],
  startTime: start, endTime: end
});

/* ── 1. hasEffectiveLyricLines ── */
test('hasEffectiveLyricLines: 非数组 / 空输入 → false', () => {
  assert.equal(hasEffectiveLyricLines([]), false, '[]');
  assert.equal(hasEffectiveLyricLines(null), false, 'null');
  assert.equal(hasEffectiveLyricLines(undefined), false, 'undefined');
  assert.equal(hasEffectiveLyricLines('纯音乐'), false, 'string');
  assert.equal(hasEffectiveLyricLines({}), false, 'object');
  assert.equal(hasEffectiveLyricLines(0), false, '0');
});

test('hasEffectiveLyricLines: 全空白行 → false', () => {
  assert.equal(hasEffectiveLyricLines([mkLine('   ')]), false, 'spaces');
  assert.equal(hasEffectiveLyricLines([mkLine('\u3000\u3000')]), false, 'ideographic spaces');
  assert.equal(hasEffectiveLyricLines([mkLine('')]), false, 'empty word');
  assert.equal(hasEffectiveLyricLines([mkLine('   '), mkLine('\t')]), false, 'all blank lines');
});

test('hasEffectiveLyricLines: 纯占位文本 → false（含全/半角逗号与空格）', () => {
  const cases = [
    '纯音乐', '纯音乐，请欣赏', '纯音乐,请欣赏', '纯音乐 请欣赏', '纯音乐请欣赏',
    '请欣赏', '暂无歌词', '暂无逐字歌词', '无歌词', '没有歌词',
    '此歌曲为没有填词的纯音乐', '此歌曲为没有填词的纯音乐，请您欣赏',
    '此歌曲为没有填词的纯音乐,请您欣赏', '该歌曲为纯音乐', '本歌曲为纯音乐', '这首歌是纯音乐',
    'Instrumental', 'instrumental music', 'INSTRUMENTAL', '  纯音乐  '
  ];
  for (const c of cases) {
    assert.equal(hasEffectiveLyricLines([mkLine(c)]), false, JSON.stringify(c));
  }
});

test('hasEffectiveLyricLines: 占位 + 1 行真实歌词 → true', () => {
  assert.equal(hasEffectiveLyricLines([mkLine('纯音乐，请欣赏'), mkLine('让一切随风')]), true, 'placeholder then real');
  assert.equal(hasEffectiveLyricLines([mkLine('让一切随风'), mkLine('暂无歌词')]), true, 'real then placeholder');
});

test('hasEffectiveLyricLines: 仅 1 行真实歌词 → true（不做行数启发式）', () => {
  assert.equal(hasEffectiveLyricLines([mkLine('让一切随风')]), true, 'single real line');
  assert.equal(hasEffectiveLyricLines([mkLine('A')]), true, 'single char line');
});

test('hasEffectiveLyricLines: 正文包含「纯音乐」但整行不等于占位 → true（不做子串匹配）', () => {
  assert.equal(hasEffectiveLyricLines([mkLine('这是一首纯音乐风格的作品')]), true, 'contains 纯音乐');
  assert.equal(hasEffectiveLyricLines([mkLine('我最爱听纯音乐')]), true, 'suffix contains');
  /* 占位判定含 /^instrumental/i 前缀规则，所以「以 instrumental 开头」的行确实算占位；
     这里用「不以 instrumental 开头但包含它」的正文来验证没有做子串匹配 */
  assert.equal(hasEffectiveLyricLines([mkLine('这首歌是 instrumental 风格')]), true, 'instrumental as substring not prefix');
});

test('hasEffectiveLyricLines: 只有致谢行 → true（致谢行不由本判定负责）', () => {
  assert.equal(hasEffectiveLyricLines([mkLine('作词 : 某人')]), true, 'credit line');
  assert.equal(hasEffectiveLyricLines([mkLine('作曲：某某')]), true, 'composer line');
});

/* ── 2. decideLyricsPanelState：16 组真值表 ── */
test('decideLyricsPanelState: 16 组真值表', () => {
  let rows = 0;
  for (const supported of [false, true])
    for (const lyricsVisible of [false, true])
      for (const lyricsAvailable of [false, true])
        for (const emptyPanelRequested of [false, true]) {
          const r = decideLyricsPanelState({ supported, lyricsVisible, lyricsAvailable, emptyPanelRequested });
          const expectPanel = supported
            ? (lyricsVisible && (lyricsAvailable || emptyPanelRequested))
            : lyricsVisible;
          const expectCentered = supported && !expectPanel;
          const tag = `(${supported},${lyricsVisible},${lyricsAvailable},${emptyPanelRequested})`;
          assert.equal(r.panelVisible, expectPanel, 'panelVisible' + tag);
          assert.equal(r.centered, expectCentered, 'centered' + tag);
          /* 不变式：支持时 centered ⟺ !panelVisible；不支持时恒不居中 */
          assert.equal(r.centered, supported && !r.panelVisible, 'centered ⟺ supported && !panelVisible');
          if (!supported) {
            assert.equal(r.centered, false, 'unsupported never centers');
            assert.equal(r.panelVisible, lyricsVisible, 'unsupported follows lyricsVisible');
          }
          if (!lyricsVisible) assert.equal(r.centered, supported, 'not visible ⟹ centered (when supported)');
          rows++;
        }
  assert.equal(rows, 16, 'truth table row count');
});

test('decideLyricsPanelState: 关键边界（无歌词自动居中 / 手动点开则不居中）', () => {
  const a = decideLyricsPanelState({ supported: true, lyricsVisible: true, lyricsAvailable: false, emptyPanelRequested: false });
  assert.equal(a.panelVisible, false, 'no lyrics → panel hidden');
  assert.equal(a.centered, true, 'no lyrics → centered');
  const b = decideLyricsPanelState({ supported: true, lyricsVisible: true, lyricsAvailable: false, emptyPanelRequested: true });
  assert.equal(b.panelVisible, true, 'manually reopened → panel visible');
  assert.equal(b.centered, false, 'manually reopened → not centered');
  const c = decideLyricsPanelState({ supported: true, lyricsVisible: false, lyricsAvailable: true, emptyPanelRequested: false });
  assert.equal(c.panelVisible, false, 'user closed');
  assert.equal(c.centered, true, 'user closed → centered');
});

test('decideLyricsPanelState: 缺字段/undefined 输入不抛错且按 falsy 处理', () => {
  const r = decideLyricsPanelState({});
  assert.equal(r.panelVisible, false, 'empty input');
  assert.equal(r.centered, false, 'empty input not supported');
});

/* ── 3. 静态契约断言 ── */
test('css/player.css 含居中布局所需的全部契约', () => {
  for (const t of ['body.player-card-centered', '--card-center-shift', 'prefers-reduced-motion', 'player-center-no-transition']) {
    assert.ok(cssSrc.includes(t), `css/player.css 缺少 ${t}`);
  }
  const flat = cssSrc.replace(/\s+/g, ' ');
  assert.match(flat, /body\.player-card-centered \.leftcontent\{[^}]*translate3d\(var\(--card-center-shift/,
    '居中位移未使用 translate3d(var(--card-center-shift)) —— 不许改几何属性');
  assert.match(flat, /body\.player-card-centered \.rightcontent\{[^}]*opacity:0/,
    '.rightcontent 居中态未做 opacity 淡出');
});

test('css/player.css 的 .leftcontent 不再使用 transition:all', () => {
  const m = cssSrc.match(/\.leftcontent\{[^}]*\}/);
  assert.ok(m, '未找到 .leftcontent 规则');
  assert.doesNotMatch(m[0], /transition:\s*all/, '.leftcontent 仍在使用 transition:all');
  assert.match(m[0], /transition:transform/, '.leftcontent 未显式过渡 transform');
});

test('js/main.js: renderAMLLLines 函数体内出现 updateLyricsAvailability（且在 normalizedLines 定稿之后）', () => {
  const body = requireSrc(extractFunction(mainSrc, 'renderAMLLLines'), 'renderAMLLLines');
  assert.ok(body.includes('updateLyricsAvailability'), '歌词渲染漏斗未挂钩判定');
  const iNorm = body.indexOf('normalizeAMLLLines(lines)');
  const iHook = body.indexOf('updateLyricsAvailability');
  assert.ok(iNorm >= 0 && iHook > iNorm, '挂钩位置必须在 normalizedLines 定稿之后');
});

test('js/main.js: toggleLyrics 桌面分支改走 syncLyricsPanel 且收敛 hidden 操作', () => {
  const body = requireSrc(extractFunction(mainSrc, 'toggleLyrics'), 'toggleLyrics');
  assert.ok(body.includes('syncLyricsPanel'), 'toggleLyrics 未走 syncLyricsPanel');
  assert.ok(!body.includes('lyricsVisible = !lyricsVisible'), 'toggleLyrics 仍按用户意图变量翻转，应读 lyricsPanelVisible');
  /* 只审查桌面分支（移动端分支按设计保持原样，一个字都不改） */
  const desktop = extractIfElseBranch(body, 'if (isMobile())');
  assert.ok(desktop, 'toggleLyrics 未找到桌面 else 分支');
  assert.ok(!desktop.includes("rightcontent.classList.add('hidden')"),
    '桌面分支里仍有 rightcontent.classList.add(hidden)，应统一收敛到 syncLyricsPanel');
  assert.ok(!desktop.includes('rightcontent.classList'),
    '桌面分支仍在直接操作 rightcontent.classList，应统一收敛到 syncLyricsPanel');
  /* 移动端分支必须保持原样（含它自己的 hidden 操作） */
  const iElse = body.lastIndexOf('} else {', body.indexOf('syncLyricsPanel'));
  const mobile = body.slice(0, iElse);
  assert.ok(mobile.includes("rightcontent.classList.add('hidden')"),
    '移动端分支被误改：原有 hidden 操作应保持不变');
});

test('js/main.js: syncLyricsPanel 移动端直接 return 且不碰 class', () => {
  const body = requireSrc(extractFunction(mainSrc, 'syncLyricsPanel'), 'syncLyricsPanel');
  const iMobile = body.indexOf('if (isMobile())');
  assert.ok(iMobile >= 0, 'syncLyricsPanel 未处理移动端');
  assert.doesNotMatch(body.slice(0, iMobile), /classList\.(add|remove|toggle)/, '移动端 return 之前就碰了 classList');
  assert.match(body.replace(/\s+/g, ' '), /if \(isMobile\(\)\) \{ lyricsPanelVisible = !!lyricsVisible; return; \}/,
    '移动端未按设计直接 return');
});

test('js/main.js: 恢复可见时先摘 .hidden 再移除居中态', () => {
  const body = requireSrc(extractFunction(mainSrc, 'syncLyricsPanel'), 'syncLyricsPanel').replace(/\s+/g, ' ');
  const iRemove = body.indexOf("rightcontent.classList.remove('hidden')");
  const iReflow = body.indexOf('void rightcontent.offsetWidth');
  const iUncenter = body.indexOf("document.body.classList.remove('player-card-centered')");
  assert.ok(iRemove >= 0 && iReflow >= 0 && iUncenter >= 0, '缺少 恢复可见 的三个步骤');
  assert.ok(iRemove < iReflow && iReflow < iUncenter, '顺序必须是 摘 hidden → 强制重排 → 摘居中态');
});

test('js/main.js: playSong 缓存空歌词分支补了判定', () => {
  assert.ok(mainSrc.includes('    if (cachedSong.lyricLines && cachedSong.lyricLines.length) {'), '缓存分支结构被改动');
  const idx = mainSrc.indexOf('await renderAMLLLines(cachedSong.lyricLines, cachedSong.lyricOpts || {});');
  assert.ok(idx >= 0, '未找到缓存渲染调用');
  assert.ok(mainSrc.slice(idx, idx + 400).includes('updateLyricsAvailability([])'),
    '缓存命中且歌词为空时未单独同步判定');
});

test('js/main.js: init 首帧无动画初始化 + resize 重算', () => {
  assert.ok(mainSrc.includes('syncLyricsPanel({ immediate: true })'), 'init 未做免动画首帧同步');
  assert.ok(mainSrc.includes("document.body.classList.add('player-center-no-transition')"), '缺少免动画 class 入口');
  assert.ok(mainSrc.includes('if (!isPlayerCardCenterSupported()) {'), 'resize 未重估断点');
  assert.ok(mainSrc.includes('lyricsPanelVisible = !!lyricsVisible;'), 'resize 窄屏分支未复位 lyricsPanelVisible');
});

test('js/main.js: 新增状态变量齐备', () => {
  for (const v of ['let lyricsAvailable = true;', 'let emptyLyricsPanelRequestedFor = null;',
    'let lyricsPanelVisible = !isMobile();', 'const LYRICS_PANEL_HIDE_DELAY = 220;']) {
    assert.ok(mainSrc.includes(v), `缺少状态变量声明: ${v}`);
  }
});
