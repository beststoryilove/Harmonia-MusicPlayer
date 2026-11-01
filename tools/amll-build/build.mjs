/* Harmonia 网页版 AMLL bundle 构建脚本
 *
 * 产物（均由本脚本一次性生成，勿手工编辑）：
 *   Harmonia/js/vendor/amll-core.bundle.mjs    ← @applemusic-like-lyrics/core@0.6.0
 *   Harmonia/js/vendor/amll-lyric.bundle.mjs   ← @applemusic-like-lyrics/lyric@1.1.0
 *   Harmonia/css/vendor/amll-core.css          ← @applemusic-like-lyrics/core/style.css
 *
 * 设计要点：
 *  - --bundle 把 gl-matrix / @pixi/* / bezier-easing / pako 等全部内联，
 *    产物自包含，浏览器端无裸模块说明符，可直接被 <script type="module"> 或动态 import 加载。
 *  - 两个入口分别打包：歌词解析库（~90KB）远小于核心组件库（~460KB），分开可让只用解析能力的场景少下载。
 *  - --minify 控制体积；sourcemap 不随产物发布（体积翻倍且线上无用），需要时传 --sourcemap。
 *  - 直接调用 esbuild 可执行文件而非其 JS API：本仓库的沙箱环境禁止以管道 stdio 派生子进程，
 *    esbuild 的 JS API 正是通过管道与二进制通信，会以 spawn EPERM 失败；CLI 方式继承 stdio，可正常工作。
 *    （这也是 package.json 中 build 脚本直接调用 node build.mjs 需要该约束的原因。）
 *
 * 用法：
 *   cd Harmonia/tools/amll-build
 *   npm install --ignore-scripts --registry=https://registry.npmmirror.com
 *   npm run build
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { mkdir, copyFile, readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { applyPatches, assertBundlePatched, PATCHES } from './patch-core.mjs';

const here = dirname(fileURLToPath(import.meta.url));
// tools/amll-build → Harmonia/
const projectRoot = resolve(here, '..', '..');
const jsVendorDir = resolve(projectRoot, 'js', 'vendor');
const cssVendorDir = resolve(projectRoot, 'css', 'vendor');

const withSourcemap = process.argv.includes('--sourcemap');

const ESBUILD_BIN = resolve(here, 'node_modules', '@esbuild', 'win32-x64', 'esbuild.exe');

const targets = [
  {
    entry: 'amll-core-entry.mjs',
    outfile: resolve(jsVendorDir, 'amll-core.bundle.mjs'),
    expect: [
      'LyricPlayer', 'DomLyricPlayer', 'BackgroundRender', 'MeshGradientRenderer', 'PixiRenderer',
      'LayoutReason', 'LyricLineRenderMode', 'MaskObsceneWordsMode', 'LyricLineMouseEvent',
    ],
  },
  {
    entry: 'amll-lyric-entry.mjs',
    outfile: resolve(jsVendorDir, 'amll-lyric.bundle.mjs'),
    expect: [
      'parseTTML', 'stringifyTTML', 'parseLrc', 'parseLrcLike', 'stringifyLrcLike',
      'parseSPL', 'parseYrc', 'parseQrc', 'parseEslrc', 'parseLys', 'parseLyl', 'parseLqe',
      'decryptQrcHex', 'encryptQrcHex',
    ],
  },
];

function runEsbuild(args) {
  const r = spawnSync(ESBUILD_BIN, args, { stdio: 'inherit', cwd: here });
  if (r.error) throw new Error(`无法启动 esbuild: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`esbuild 退出码 ${r.status}`);
}

/** 校验产物确实自包含：任何裸模块说明符都意味着浏览器会去解析它，从而加载失败。 */
async function assertSelfContained(outfile) {
  const text = await readFile(outfile, 'utf8');
  const statik = [...text.matchAll(/(?:^|[\s;{(])(?:import|export)[^'"\n]*?from\s*["']([^"'.][^"']*)["']/g)].map((m) => m[1]);
  const dynamic = [...text.matchAll(/import\s*\(\s*["']([^"'.][^"']*)["']\s*\)/g)].map((m) => m[1]);
  const offenders = [...new Set([...statik, ...dynamic])];
  if (offenders.length) {
    throw new Error(`产物不自包含，仍含裸模块说明符: ${offenders.join(', ')}`);
  }
}

/** 打印产物对外导出的符号，供上游按需核对 API 是否齐全。 */
async function reportExports(outfile, expect) {
  const text = await readFile(outfile, 'utf8');
  const missing = expect.filter((name) => !new RegExp(`\\b${name}\\b`).test(text));
  const size = (await stat(outfile)).size;
  console.log(`  ✓ ${outfile.split(/[\\/]/).pop().padEnd(24)} ${(size / 1024).toFixed(1)} KB  导出齐全 (${expect.length} 项)`);
  if (missing.length) throw new Error(`缺少预期导出: ${missing.join(', ')}`);
}

async function main() {
  if (!existsSync(ESBUILD_BIN)) {
    throw new Error(`未找到 esbuild 二进制 ${ESBUILD_BIN}；请先执行 npm install --ignore-scripts`);
  }
  await mkdir(jsVendorDir, { recursive: true });
  await mkdir(cssVendorDir, { recursive: true });

  /* ★ 先打性能补丁再打包：补丁作用于 node_modules 里的 dist 源码（可读、可审计），
     并由 patch-core.mjs 做「前置原文唯一性」断言 —— 上游产物一变就报错，不会静默失效。
     打包后再做压缩产物判别式校验，杜绝「补丁没进 bundle」的假成功。
     补丁内容与客户端树（HarmoniaApp/tools/amll-build/patch-core.mjs）逐字节相同。 */
  console.log('应用 AMLL Core 性能补丁…');
  await applyPatches();

  console.log('构建 AMLL bundles…');
  for (const { entry, outfile } of targets) {
    runEsbuild([
      entry,
      '--bundle',
      '--format=esm',
      '--platform=browser',
      '--target=es2020',
      '--minify',
      '--legal-comments=inline',
      ...(withSourcemap ? ['--sourcemap'] : []),
      `--outfile=${outfile}`,
    ]);
    await assertSelfContained(outfile);
  }

  const coreCss = resolve(here, 'node_modules', '@applemusic-like-lyrics', 'core', 'dist', 'style.css');
  await copyFile(coreCss, resolve(cssVendorDir, 'amll-core.css'));

  console.log('产物校验…');
  for (const { outfile, expect } of targets) {
    await reportExports(outfile, expect);
  }
  console.log('  ✓ css/vendor/amll-core.css');
  const patchCheck = await assertBundlePatched(resolve(jsVendorDir, 'amll-core.bundle.mjs'));
  console.log(`  ✓ 性能补丁已进入 bundle（${PATCHES.length} 项；判别式 ${JSON.stringify(patchCheck.counts)}）`);
  console.log('完成。');
}

main().catch((err) => {
  console.error('构建失败:', err.message);
  process.exit(1);
});
