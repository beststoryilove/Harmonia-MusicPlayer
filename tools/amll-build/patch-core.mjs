/* AMLL Core 性能补丁（作用于 node_modules 里 0.6.0 的 dist 产物，随后由 esbuild 打进 bundle）
 *
 * 为什么补丁打在这里而不是手改 bundle：
 *   1. bundle 是构建产物，手改会在下次 `npm run build` 时被静默丢弃；
 *   2. dist/amll-core.mjs 是未压缩的可读产物（~7500 行），补丁可审计；
 *   3. 本脚本对每个补丁做「前置存在性断言 + 幂等标记」，上游版本变化时**立刻报错**，
 *      不会静默失效。这正是 _perf-verify 里反复踩到的「改了但没生效」陷阱的解药。
 *
 * 用法：
 *   node patch-core.mjs            # 应用补丁（幂等）
 *   node patch-core.mjs --check    # 只校验补丁是否已应用
 *   node patch-core.mjs --revert   # 还原（从 node_modules 重新安装前状态恢复靠 npm i）
 */
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const here = dirname(fileURLToPath(import.meta.url));
const CORE_DIR = resolve(here, 'node_modules', '@applemusic-like-lyrics', 'core', 'dist');
const CORE_JS = resolve(CORE_DIR, 'amll-core.mjs');

/* ── 补丁定义 ────────────────────────────────────────────────────────────────
 * 每项：
 *   id       稳定标识（写进产物校验标记）
 *   file     目标文件
 *   find     必须**恰好出现一次**的原文
 *   replace  替换文本
 *   marker   替换后必然出现的标记（用于幂等与产物校验）
 *   why      为什么做、为什么视觉不变
 */
export const PATCHES = [
  {
    id: 'P1a',
    file: CORE_JS,
    why: `每次 commitChanges 都会调用 isInRenderRange()，它用 currentLyricGroups.indexOf(this)
      取行号 —— 这是 O(n)。而 commitChanges 本身对**每一行**都跑一次，于是每帧 O(n²)
      （77 行歌词 = 约 3000 次比较/帧，200 行 = 20000 次/帧，纯浪费在主线程上）。
      播放器内部已有 lyricGroupIndexMap: WeakMap<group, index>（rebuildLyricView 里填充，
      且 ResizeObserver 回调原文就在用它），改为查表即 O(1)。
      视觉：行号是同一时刻同一含义的值，行为完全不变。`,
    find: `\tisInRenderRange(includeOverscan = true) {
\t\tconst top = this.posY.getCurrentPosition();
\t\tconst index = this.lyricPlayer.currentLyricGroups.indexOf(this);`,
    replace: `\tisInRenderRange(includeOverscan = true) {
\t\tconst top = this.posY.getCurrentPosition();
\t\tconst index = this.lyricPlayer.lyricGroupIndexMap?.get(this) ?? -1;`,
    marker: `this.lyricPlayer.lyricGroupIndexMap?.get(this) ?? -1;`,
  },
  {
    id: 'P1b',
    file: CORE_JS,
    why: `同上：show() 里的 groups.indexOf(this) 也是 O(n)，而 show() 在每帧的
      commitChanges 里对每个在渲染范围内的行都会走到。`,
    find: `\t\t\tconst groups = this.lyricPlayer.currentLyricGroups;
\t\t\tconst myIndex = groups.indexOf(this);`,
    replace: `\t\t\tconst groups = this.lyricPlayer.currentLyricGroups;
\t\t\tconst myIndex = this.lyricPlayer.lyricGroupIndexMap?.get(this) ?? -1;`,
    marker: `const myIndex = this.lyricPlayer.lyricGroupIndexMap?.get(this) ?? -1;`,
  },
  {
    id: 'P2a',
    file: CORE_JS,
    why: `落在 overscan 缓冲带内的歌词行（容器外、最多 300px）会被 .amll-lyric-player 的
      overflow:hidden 完全裁掉 —— 屏幕上一个像素都看不到 —— 但它们仍被施加
      filter: blur(...)，而且因为离焦点最远，拿到的正是**最大半径 5px** 的那一档。
      每个这样的行都会让 Chromium 额外分配一张模糊渲染面（面积 ≈ 播放器宽 × 行高，
      移动端 @3x 就是每行 ~0.4 M 设备像素）。
      在 calcLayout 里加一个「严格与容器矩形相交」的判定，只对真正可见的行下发模糊。
      视觉：被判为不可见的行被父级 overflow:hidden 裁掉，模糊与否不可见；可见行的
      模糊值完全按原公式计算，逐位不变。`,
    find: `\t\t\tconst isInViewport = instruction.isInViewport;
\t\t\tconst isActive = this.resolveIsActive(i, snapshot);
\t\t\tgroup.setTransform(curPos, strategy.snapPosY, delay, isActive, this.resolveOpacity(i, isInViewport, snapshot), this.resolveBlurLevel(i, isActive, isInViewport, snapshot));`,
    replace: `\t\t\tconst isInViewport = instruction.isInViewport;
\t\t\tconst isActive = this.resolveIsActive(i, snapshot);
\t\t\tconst isTrulyVisible = curPos < this.size[1] && curPos + instruction.height > 0;
\t\t\tgroup.setTransform(curPos, strategy.snapPosY, delay, isActive, this.resolveOpacity(i, isInViewport, snapshot), this.resolveBlurLevel(i, isActive, isTrulyVisible, snapshot));`,
    marker: `const isTrulyVisible = curPos < this.size[1] && curPos + instruction.height > 0;`,
  },
  {
    id: 'P2b',
    file: CORE_JS,
    why: `配套 P2a：不可见行不再下发模糊。原实现在「视口外」直接给 5px（最大半径，最贵）。
      该分支原本几乎只对底栏生效（歌词行的 isInViewport 边界已含 overscan+motionBuffer），
      现在 P2a 会把「被裁剪的行」也送进这个分支，所以这里必须返回 0 而不是 5，
      否则反而给不可见行强加了最贵的模糊。
      视觉：命中该分支的元素同样在容器外被裁剪，肉眼不可见。`,
    find: `\tresolveBlurLevel(index, isFocused, isInViewport, snapshot) {
\t\tif (!this.enableBlur) return 0;
\t\tif (!isInViewport) return 5;`,
    replace: `\tresolveBlurLevel(index, isFocused, isInViewport, snapshot) {
\t\tif (!this.enableBlur) return 0;
\t\tif (!isInViewport) return 0;`,
    // 标记必须唯一：`if (!isInViewport) return 0;` 单独出现会与 resolveOpacity 里的同名行撞车，
    // 因此标记连带上方的 enableBlur 行（这正是本项目踩过的「标记不唯一 → 补丁被判为已应用」的坑）
    marker: `\tresolveBlurLevel(index, isFocused, isInViewport, snapshot) {
\t\tif (!this.enableBlur) return 0;
\t\tif (!isInViewport) return 0;`,
  },
];

/* ── 已评估但**未采纳**的补丁（保留结论，避免后人重复尝试）────────────────────
 *
 * P3「离屏且已收敛的行跳过 group.update()」
 *   曾实现为：
 *     if (!group.element.parentElement && group.posY.arrived() && group.bgSlideY.arrived()
 *         && group.mainLine.lineTransforms.scale.arrived()
 *         && (!group.bgLine || group.bgLine.lineTransforms.scale.arrived())) continue;
 *   实测（300 行长歌，基线 vs 补丁，5 次交错重复）：
 *     scriptPF 基线 1.23ms/帧 → 补丁 1.28ms/帧；jsMean 1.01 → 1.05；fps 66.9 → 66.2
 *   ⇒ **没有收益，略偏负**。原因：arrived() 每次要调 getV/getV2 三个闭包，而
 *     Spring.update() 在 arrived 状态下本身已是「常量 solver + 无队列」的极廉价路径，
 *     所以「判定是否该跳过」的开销 ≈ 「直接执行」的开销。真正吃时间的弹簧是
 *     **正在运动**的那些（可见行），它们不能被跳过。故回退，不保留。
 *
 * 结论：AMLL 引擎每帧的 JS 成本（~1.2ms/帧，其中弹簧占 ~0.5ms）不是移动端的瓶颈；
 *       瓶颈在主线程的 Paint/层化/样式重算（见 _scratch/amll-perf/out 下的 trace 归因）。
 */

async function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function fail(msg) { throw new Error(msg); }

export async function applyPatches({ check = false, quiet = false } = {}) {
  if (!existsSync(CORE_JS)) {
    fail(`未找到 ${CORE_JS}；请先 npm install --ignore-scripts`);
  }
  const log = quiet ? () => {} : (...a) => console.log(...a);
  const report = { applied: [], already: [], file: CORE_JS, sha256Before: null, sha256After: null };

  // 按文件分组，逐个文件读改写（避免同一文件多次读写）
  const byFile = new Map();
  for (const p of PATCHES) {
    if (!byFile.has(p.file)) byFile.set(p.file, []);
    byFile.get(p.file).push(p);
  }

  for (const [file, list] of byFile) {
    if (!existsSync(file)) fail(`补丁目标不存在: ${file}`);
    let text = await readFile(file, 'utf8');
    if (file === CORE_JS) report.sha256Before = await sha256(text);

    for (const p of list) {
      const hasMarker = text.includes(p.marker);
      const occurrences = text.split(p.find).length - 1;
      if (hasMarker && occurrences === 0) {
        report.already.push(p.id);
        log(`  = ${p.id} 已应用`);
        continue;
      }
      if (hasMarker && occurrences > 0) {
        // 标记与原文同时存在 ⇒ 标记不唯一（撞到了别的代码）或补丁只应用了一半。
        // 这两种情况都必须立刻停下：静默跳过会让「补丁没生效」伪装成「已验证」。
        fail(`补丁 ${p.id} 的 marker 与 find 同时命中（marker 不唯一或半应用状态）。` +
          `请把 marker 改得更长以确保唯一。marker 片段:\n${p.marker.slice(0, 200)}`);
      }
      if (occurrences !== 1) {
        fail(`补丁 ${p.id} 的前置原文在 ${file} 中出现 ${occurrences} 次（期望恰好 1 次）。` +
          `上游产物可能已变化，请复核补丁。find 片段:\n${p.find.slice(0, 200)}`);
      }
      if (check) fail(`补丁 ${p.id} 尚未应用（--check 模式）`);
      text = text.replace(p.find, p.replace);
      report.applied.push(p.id);
      log(`  + ${p.id} 已应用`);
    }

    if (file === CORE_JS) report.sha256After = await sha256(text);
    await writeFile(file, text, 'utf8');
  }

  // 产物级校验：确认 dist 里每个补丁的标记都在
  const finalText = await readFile(CORE_JS, 'utf8');
  const missing = PATCHES.filter((p) => p.file === CORE_JS && !finalText.includes(p.marker)).map((p) => p.id);
  if (missing.length) fail(`补丁校验失败，缺少标记: ${missing.join(', ')}`);
  if (check) log(`  ✓ 全部 ${PATCHES.length} 个补丁已就位`);
  return report;
}

/* 产物级（压缩后）校验签名。
 * ★ 为什么不能直接用上面的 marker：esbuild 会把局部变量改名（P2a 的 isTrulyVisible 在
 *   bundle 里变成了单字母），并把相邻的分支条件合并（P2b 三条 return 0 被合成一条
 *   `if(!this.enableBlur||!r||...)return 0`），所以文本级 marker 在压缩产物里必然失配。
 *   这里改用**压缩稳定**的判别式（属性访问、结构形状、基线计数差），全部经过基线/补丁
 *   两次实测确认其取值互斥（见注释中的 base → patched 计数）。 */
export const BUNDLE_CHECKS = [
  { id: 'P1a/P1b', absent: ['currentLyricGroups.indexOf(this)'], present: [] },
  // indexOf(this) 在基线里出现 2 次（isInRenderRange 与 show），补丁后必须为 0
  { id: 'P1a/P1b-2', present: ['lyricGroupIndexMap'], minCount: { lyricGroupIndexMap: 5 } },
  // 基线 3 次（声明 + ResizeObserver 读取 + rebuildLyricView 写入），补丁后 5 次
  { id: 'P2b', absent: ['return 5'], present: ['this.enableBlur||!'] },
  // 基线 `return 5` 恰 1 次（resolveBlurLevel 的视口外分支）；补丁后 0 次。
  // 同时出现合并后的守卫 `this.enableBlur||!`（基线 0 次）。
  // 注意：P3 已评估并回退（无收益），其签名校验一并移除 —— 保留会误判为"补丁丢失"。
];

/** 构建后校验：确认补丁真的进了压缩产物（防止「补丁只在源码里、没进 bundle」） */
export async function assertBundlePatched(bundlePath) {
  const text = await readFile(bundlePath, 'utf8');
  const problems = [];
  const counts = {};
  for (const c of BUNDLE_CHECKS) {
    for (const s of c.absent || []) {
      const n = text.split(s).length - 1;
      counts[s] = n;
      if (n !== 0) problems.push(`[${c.id}] 不应存在但出现 ${n} 次: ${JSON.stringify(s)}`);
    }
    for (const s of c.present || []) {
      const n = text.split(s).length - 1;
      counts[s] = n;
      if (n === 0) problems.push(`[${c.id}] 应存在但缺失: ${JSON.stringify(s)}`);
    }
    for (const [s, min] of Object.entries(c.minCount || {})) {
      const n = text.split(s).length - 1;
      counts[s] = n;
      if (n < min) problems.push(`[${c.id}] ${JSON.stringify(s)} 出现 ${n} 次，少于要求的 ${min} 次`);
    }
  }
  if (problems.length) {
    throw new Error('bundle 未反映性能补丁：\n  - ' + problems.join('\n  - ') +
      '\n实际计数: ' + JSON.stringify(counts));
  }
  return { checks: BUNDLE_CHECKS.length, counts };
}

if (process.argv[1] && process.argv[1].endsWith('patch-core.mjs')) {
  const check = process.argv.includes('--check');
  console.log(`AMLL Core 补丁${check ? '（校验）' : ''}…`);
  applyPatches({ check })
    .then((r) => {
      console.log(`完成：新应用 ${r.applied.length} 项，已存在 ${r.already.length} 项`);
      console.log(`  sha256 ${r.sha256Before?.slice(0, 16)} → ${r.sha256After?.slice(0, 16)}`);
    })
    .catch((e) => { console.error('补丁失败:', e.message); process.exit(1); });
}
