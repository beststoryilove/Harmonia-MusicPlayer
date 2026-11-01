#!/usr/bin/env node
/**
 * 无头浏览器验收：真实渲染 + 像素断言 + 可视截图。
 *
 * 为什么必须做像素断言：这个 Demo 的全部价值在于"边缘真的弯曲了背景"，
 * 而这句话无法由单元测试或 DOM 断言证明 —— 必须看真实像素。
 *
 * 运行：node tests/screenshot.mjs
 * 产物：tests/out/*.png（我会实际看过这些图再交付）、tests/out/report.json
 *
 * 断言清单：
 *   A 三列确实互不相同（并排对比有意义）
 *   B 优化版：折射开关对**边缘**的影响远大于对**中心**的影响（边缘折射、中心平面）
 *   C 优化版：中心区域在折射开关前后几乎不变（中心是平面，不抖动）
 *   D WebGL2 可用、draw call 数等于面板数
 *   E 控制台零错误
 */

import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { decodePng, regionDiff } from './png.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const OUT = path.join(ROOT, 'tests', 'out');
const PORT = 8795;
const DEBUG_PORT = 9451;
const WINDOW = { width: 1680, height: 1180 };

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findChrome() {
  for (const p of CHROME_CANDIDATES) if (fs.existsSync(p)) return p;
  throw new Error('未找到 Chrome / Edge，无法做像素验收');
}

function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let d = '';
      res.on('data', (c) => { d += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(d)); } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const chromePath = findChrome();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lglab-'));

  /* ---- 1. 起静态服务器 ---- */
  const server = spawn(process.execPath, ['serve.mjs', '--port', String(PORT)], {
    cwd: ROOT,
    stdio: 'ignore',
  });
  await sleep(700);

  /* ---- 2. 起 Chrome ---- */
  const chrome = spawn(chromePath, [
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${profile}`,
    `--window-size=${WINDOW.width},${WINDOW.height}`,
    '--force-device-scale-factor=1',
    '--hide-scrollbars',
    'about:blank',
  ], { stdio: 'ignore' });

  let ws;
  try {
    for (let i = 0; i < 80; i += 1) {
      try { await getJson(`http://127.0.0.1:${DEBUG_PORT}/json/version`); break; } catch (_) { await sleep(250); }
    }
    const targets = await getJson(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
    const page = targets.find((t) => t.type === 'page');
    if (!page) throw new Error('未找到可调试的页面');

    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      ws.addEventListener('open', res, { once: true });
      ws.addEventListener('error', rej, { once: true });
    });

    let msgId = 0;
    const pending = new Map();
    const consoleErrors = [];
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
      if (m.method === 'Runtime.consoleAPICalled' && m.params?.type === 'error') {
        consoleErrors.push(m.params.args.map((a) => a.description || a.value).join(' '));
      }
      if (m.method === 'Runtime.exceptionThrown') {
        consoleErrors.push(m.params?.exceptionDetails?.exception?.description || '未捕获异常');
      }
    });
    const send = (method, params) => new Promise((res) => {
      const id = ++msgId;
      pending.set(id, res);
      ws.send(JSON.stringify({ id, method, params: params || {} }));
    });

    await send('Runtime.enable');
    await send('Page.enable');
    await send('Network.enable');
    await send('Emulation.setDeviceMetricsOverride', {
      width: WINDOW.width,
      height: WINDOW.height,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const evaluate = async (expr) => {
      const r = await send('Runtime.evaluate', {
        expression: expr,
        returnByValue: true,
        awaitPromise: true,
      });
      if (r.result?.exceptionDetails) {
        throw new Error(r.result.exceptionDetails.exception?.description || '页面求值异常');
      }
      return r.result?.result?.value;
    };

    const screenshot = async (name, clip) => {
      const params = { format: 'png', captureBeyondViewport: false };
      if (clip) params.clip = { ...clip, scale: clip.scale || 1 };
      const r = await send('Page.captureScreenshot', params);
      if (!r.result?.data) throw new Error(`截图失败：${name}`);
      const buf = Buffer.from(r.result.data, 'base64');
      const file = path.join(OUT, `${name}.png`);
      fs.writeFileSync(file, buf);
      return { buf, img: decodePng(buf), file };
    };

    /* ---- 3. 打开页面 ---- */
    await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/` });

    let ready = false;
    for (let i = 0; i < 60; i += 1) {
      await sleep(300);
      try {
        ready = await evaluate('!!(window.__glassLab && window.__glassLab.ready)');
        if (ready) break;
      } catch (_) { /* 导航中 */ }
    }
    if (!ready) throw new Error('页面未进入 ready 状态（window.__glassLab 缺失）');
    await sleep(900); /* 等真实 v2 引擎建完位移图与首帧 */

    const st = await evaluate('JSON.stringify(window.__glassLab.state())');
    const state = JSON.parse(st);
    console.log('\n页面状态：', JSON.stringify(state, null, 2), '\n');

    /* ---- 4. 固定漂移，保证截图可比 ---- */
    await evaluate('window.__glassLab.setDrift(false); window.__glassLab.renderNow(); true;');
    await sleep(300);

    /* ============================================================
       断言 D：渲染能力
       ============================================================ */
    check('WebGL2 优化版可用', state.webgl2 === true, state.rendererReason || '');
    check('优化版面板数 > 0', state.panelCount > 0, `panelCount=${state.panelCount}`);
    check(
      'draw call 数等于面板数（单画布、每面板一次）',
      state.drawCalls === state.panelCount,
      `drawCalls=${state.drawCalls}, panels=${state.panelCount}`
    );

    /* ---- 5. 全页与分列截图 ---- */
    const boxes = await evaluate('JSON.stringify(window.__glassLab.allPanelBoxes())').then(JSON.parse);
    const byKey = new Map(boxes.map((b) => [`${b.variant}:${b.sampleId}`, b]));
    const variants = ['classic', 'refraction', 'optimized'];

    await screenshot('00-wall');

    /* 每列设置卡外扩 30px 的裁剪，便于肉眼比对 */
    for (const v of variants) {
      const b = byKey.get(`${v}:settings`);
      if (!b) continue;
      const pad = 30;
      await screenshot(`10-${v}-settings`, {
        x: Math.max(0, b.x - pad),
        y: Math.max(0, b.y - pad),
        width: b.w + pad * 2,
        height: b.h + pad * 2,
        scale: 1,
      });
      /* 左上角放大 6 倍：边缘折射与描边质量在这里最能看清 */
      await screenshot(`20-${v}-corner`, {
        x: Math.max(0, b.x - 6),
        y: Math.max(0, b.y - 6),
        width: 64,
        height: 64,
        scale: 6,
      });
    }

    /* ============================================================
       断言 B / C：折射只作用在边缘，中心是平面
       ============================================================ */
    const target = byKey.get('optimized:settings');
    if (!target) throw new Error('未找到优化版设置卡面板，无法做边缘/中心断言');

    /* 读一次全部面板矩形，用于布局稳定性比较 */
    const readBoxes = async () => JSON.parse(
      await evaluate('JSON.stringify(window.__glassLab.allPanelBoxes())')
    );
    const layoutKey = (b) => `${b.variant}:${b.sampleId}`;
    const maxDelta = (boxesA, boxesB) => {
      const mapB = new Map(boxesB.map((b) => [layoutKey(b), b]));
      let worst = 0;
      let where = '';
      for (const a of boxesA) {
        const b = mapB.get(layoutKey(a));
        if (!b) continue;
        for (const k of ['x', 'y', 'w', 'h']) {
          const d = Math.abs(a[k] - b[k]);
          if (d > worst) { worst = d; where = `${layoutKey(a)}.${k}`; }
        }
      }
      return { worst, where };
    };

    const layoutBefore = await readBoxes();

    await evaluate('window.__glassLab.setParam("refractionStrength", 0); window.__glassLab.renderNow(); true;');
    await sleep(260);
    const layoutOff = await readBoxes();
    const offShot = await screenshot('30-optimized-refraction-off', {
      x: target.x, y: target.y, width: target.w, height: target.h,
    });

    await evaluate('window.__glassLab.setParam("refractionStrength", 12); window.__glassLab.renderNow(); true;');
    await sleep(260);
    const layoutOn = await readBoxes();
    const onShot = await screenshot('31-optimized-refraction-on', {
      x: target.x, y: target.y, width: target.w, height: target.h,
    });

    /* 断言 F：调参不得改变布局。
       背景是 position:fixed，一旦面板相对背景位移，整幅画面就会相干平移，
       边缘/中心的差异就不再反映折射。没有这条守卫，上面的像素断言可能是假象。 */
    const d1 = maxDelta(layoutBefore, layoutOff);
    const d2 = maxDelta(layoutBefore, layoutOn);
    const worstDelta = Math.max(d1.worst, d2.worst);
    check(
      '断言 F：调参不改变布局（面板相对 fixed 背景不位移）',
      worstDelta < 0.5,
      `最大位移 ${worstDelta.toFixed(3)}px${worstDelta >= 0.5 ? ` @ ${d1.worst} / ${d2.worst}` : ''}`
    );

    /* 边缘带：外轮廓向内 3~13px（bevel 宽 15px，取内一段避开抗锯齿）
       中心区：几何中心 40% 见方 */
    const edgeBand = 10;
    const edgeRegions = [
      { x: 3, y: edgeBand, w: target.w - 6, h: edgeBand },                          /* 上 */
      { x: 3, y: target.h - edgeBand - 3, w: target.w - 6, h: edgeBand },          /* 下 */
      { x: edgeBand, y: 3, w: edgeBand, h: target.h - 6 },                          /* 左 */
      { x: target.w - edgeBand - 3, y: 3, w: edgeBand, h: target.h - 6 },          /* 右 */
    ];
    const cw = Math.round(target.w * 0.4);
    const ch = Math.round(target.h * 0.4);
    const centerRegion = {
      x: Math.round((target.w - cw) / 2),
      y: Math.round((target.h - ch) / 2),
      w: cw,
      h: ch,
    };

    let edgeMean = 0;
    let edgeSamples = 0;
    for (const r of edgeRegions) {
      const d = regionDiff(offShot.img, onShot.img, r);
      edgeMean = (edgeMean * edgeSamples + d.meanDiff * d.samples) / (edgeSamples + d.samples);
      edgeSamples += d.samples;
    }
    const centerDiff = regionDiff(offShot.img, onShot.img, centerRegion);

    console.log(`\n边缘平均差 ${edgeMean.toFixed(2)}（${edgeSamples} px）  ` +
                `中心平均差 ${centerDiff.meanDiff.toFixed(2)}（${centerDiff.samples} px）\n`);

    check(
      '断言 B：边缘受折射影响（平均差 > 1.5）',
      edgeMean > 1.5,
      `edgeMeanDiff=${edgeMean.toFixed(2)}`
    );
    check(
      '断言 B：边缘差异显著大于中心（≥ 5 倍）',
      edgeMean > centerDiff.meanDiff * 5,
      `edge=${edgeMean.toFixed(2)} vs center=${centerDiff.meanDiff.toFixed(2)}`
    );
    check(
      '断言 C：中心为平面（折射开关前后平均差 < 1.0）',
      centerDiff.meanDiff < 1.0,
      `centerMeanDiff=${centerDiff.meanDiff.toFixed(2)}`
    );

    /* ============================================================
       断言 A：三列确实互不相同
       ============================================================ */
    const shots = {};
    for (const v of variants) {
      const b = byKey.get(`${v}:settings`);
      if (!b) continue;
      /* eslint-disable no-await-in-loop */
      shots[v] = (await screenshot(`40-${v}-panel`, {
        x: b.x, y: b.y, width: b.w, height: b.h,
      })).img;
    }

    /* 三列面板尺寸相同（同一份内容），逐像素比较 */
    const pairs = [['classic', 'refraction'], ['classic', 'optimized'], ['refraction', 'optimized']];
    for (const [a, b] of pairs) {
      if (!shots[a] || !shots[b]) continue;
      const d = regionDiff(shots[a], shots[b], { x: 0, y: 0, w: Math.min(shots[a].width, shots[b].width), h: Math.min(shots[a].height, shots[b].height) });
      check(
        `断言 A：${a} 与 ${b} 观感不同（差异像素占比 > 3%）`,
        d.changedRatio > 0.03,
        `changedRatio=${(d.changedRatio * 100).toFixed(1)}%, meanDiff=${d.meanDiff.toFixed(2)}`
      );
    }

    /* ============================================================
       断言 E：控制台零错误
       ============================================================ */
    check('断言 E：控制台零错误', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));

    /* ---- 报告 ---- */
    const report = {
      generatedAt: new Date().toISOString(),
      pageState: state,
      metrics: {
        edgeMeanDiff: edgeMean,
        edgeSamples,
        centerMeanDiff: centerDiff.meanDiff,
        centerSamples: centerDiff.samples,
      },
      results,
      consoleErrors,
    };
    fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));

    const failed = results.filter((r) => !r.ok);
    console.log(`\n${results.length - failed.length}/${results.length} 项通过`);
    if (failed.length) {
      console.log('未通过：');
      for (const f of failed) console.log(`  - ${f.name}（${f.detail}）`);
      process.exitCode = 1;
    }
  } finally {
    try { ws?.close(); } catch (_) { /* ignore */ }
    try { chrome.kill(); } catch (_) { /* ignore */ }
    try { server.kill(); } catch (_) { /* ignore */ }
    await sleep(400);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) { /* ignore */ }
  }
}

main().catch((error) => {
  console.error('验收失败：', error.message);
  process.exitCode = 1;
});
