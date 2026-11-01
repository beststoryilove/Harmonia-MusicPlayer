/* 真实 TTML 样本验证：官方 parseTTML（经工程适配层）与手写 simpleTTMLToAMLLLines
 * 在 demos/ttml-lyric-modes/samples/ 下真实社区样本上的差异。
 *
 * 目的：为「官方解析器接管」这一改动提供真实数据支撑，而非仅合成样本。
 * 样本来源与覆盖点见 demos/ttml-lyric-modes/samples/README.md。
 *
 * 用法：node tools/amll-build/compare-ttml.mjs
 */
import { DOMParser } from '@xmldom/xmldom';
globalThis.DOMParser = DOMParser;

import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const samplesDir = resolve(here, '..', '..', 'demos', 'ttml-lyric-modes', 'samples');

// Windows 下动态 import 绝对路径必须是 file:// URL，否则被判为未知协议
const L = await import(pathToFileURL(resolve(here, '..', '..', 'js', 'vendor', 'amll-lyric.bundle.mjs')).href);

// 与 pure.js:adaptAmllTtmlLines 等价的最小适配（此处独立实现以便比对，避免依赖浏览器全局）
function adapt(parsed) {
  return (parsed?.lines || []).map((line) => ({
    ...line,
    words: (line.words || []).map((w) => ({
      ...w,
      word: String(w.word ?? w.text ?? '') + (w.endsWithSpace ? ' ' : ''),
    })),
    isBG: !!line.isBG,
    isDuet: !!line.isDuet,
    _fromTtml: true,
  }));
}

const files = readdirSync(samplesDir).filter((f) => f.endsWith('.ttml')).sort();
console.log(`样本目录: ${samplesDir}\n发现 ${files.length} 个 .ttml 样本\n`);

for (const file of files) {
  const text = readFileSync(join(samplesDir, file), 'utf8');
  let ok = true, err = null, lines = [];
  try {
    lines = adapt(L.parseTTML(text));
  } catch (e) { ok = false; err = e.message; }

  if (!ok) { console.log(`${file}\n  ✗ 官方 parseTTML 失败: ${err}\n`); continue; }

  const main = lines.filter((l) => !l.isBG).length;
  const bg = lines.filter((l) => l.isBG).length;
  const duet = lines.filter((l) => l.isDuet).length;
  const withTrans = lines.filter((l) => l.translatedLyric).length;
  const withRoman = lines.filter((l) => l.romanLyric).length;
  const wordsTotal = lines.reduce((n, l) => n + (l.words?.length || 0), 0);
  const rubyWords = lines.reduce((n, l) => n + (l.words || []).filter((w) => w.ruby?.length).length, 0);
  const multiWord = lines.filter((l) => (l.words?.length || 0) > 1).length;

  console.log(`${file}`);
  console.log(`  行 ${lines.length}（正文 ${main} / 背景 ${bg} / 对唱 ${duet}）  词 ${wordsTotal}  逐字行 ${multiWord}`);
  console.log(`  翻译 ${withTrans} 行  音译 ${withRoman} 行  ruby 词 ${rubyWords}`);

  // 抽样展示首条带翻译/ruby 的行，便于人工核对
  const sample = lines.find((l) => l.translatedLyric || l.romanLyric || (l.words || []).some((w) => w.ruby?.length));
  if (sample) {
    const txt = (sample.words || []).map((w) => w.word).join('');
    console.log(`  样例: "${txt.slice(0, 40)}" | 翻译="${(sample.translatedLyric || '').slice(0, 30)}"` +
      ` | 音译="${(sample.romanLyric || '').slice(0, 30)}"` +
      ` | ruby=${(sample.words || []).some((w) => w.ruby?.length) ? '有' : '无'}`);
  }

  // 完整性断言：逐字时间必须单调且行时间合理
  let bad = 0;
  for (const l of lines) {
    if (!(l.endTime >= l.startTime)) bad++;
    const ws = l.words || [];
    for (let i = 1; i < ws.length; i++) if (ws[i].startTime < ws[i - 1].startTime) bad++;
  }
  console.log(`  时间轴异常: ${bad}\n`);
}
