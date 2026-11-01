#!/usr/bin/env node
/**
 * 决定性实验：feImage 是否按 width/height 把位移图拉伸到元素盒子。
 *
 * 做法：背景只画锐利的白→黑竖直边缘，位移图恒为 R=255（+50px 水平位移）。
 * 截图后**数值扫描**两条盒子各行的亮度，找出白色区域的右边界，
 * 与三个可能位置比对，得出确定结论（不靠肉眼判断截图）。
 *
 * 判定：
 *   盒子 A（位移图 50×40，feImage 指定 400×300）
 *     - 边缘在局部 ~120 → 拉伸**未**生效（位移图只覆盖左上 50×40 的一小块）
 *     - 边缘在局部 ~170 → 拉伸生效（整盒被推 50px）
 *   盒子 B（位移图 400×300，1:1）为对照组
 *     - 边缘在局部 ~170 → 位移确实发生了 50px（证明实验本身有效）
 *
 * 运行：node tests/seam/feimage-probe.mjs
 */

import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { decodePng, pixelAt } from '../png.mjs';

const LAB = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const OUT = path.join(LAB, 'tests', 'seam', 'out');
const PORT = 8801;
const DEBUG_PORT = 9457;
const VIEW = { width: 900, height: 420 };

const CHROME = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  '/usr/bin/google-chrome',
].find((p) => fs.existsSync(p));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const getJson = (url) => new Promise((resolve, reject) => {
  http.get(url, (res) => {
    let d = '';
    res.on('data', (c) => { d += c; });
    res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } });
  }).on('error', reject);
});

/** 在给定行上扫描，返回最右侧亮像素的 x（亮度阈值 128）。 */
function rightmostBright(img, y, x0, x1) {
  let found = -1;
  for (let x = x0; x < x1; x += 1) {
    const [r, g, b] = pixelAt(img, x, y);
    if ((r + g + b) / 3 > 128) found = x;
  }
  return found;
}

async function main() {
  if (!CHROME) throw new Error('未找到 Chrome');
  fs.mkdirSync(OUT, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'feimg-'));

  const server = spawn(process.execPath, ['serve.mjs', '--port', String(PORT)], { cwd: LAB, stdio: 'ignore' });
  await sleep(700);
  const chrome = spawn(CHROME, [
    '--headless=new', '--no-first-run', `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${profile}`, `--window-size=${VIEW.width},${VIEW.height}`,
    '--force-device-scale-factor=1', '--hide-scrollbars', 'about:blank',
  ], { stdio: 'ignore' });

  let ws;
  try {
    for (let i = 0; i < 80; i += 1) {
      try { await getJson(`http://127.0.0.1:${DEBUG_PORT}/json/version`); break; } catch (_) { await sleep(250); }
    }
    const targets = await getJson(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
    const page = targets.find((t) => t.type === 'page');
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      ws.addEventListener('open', res, { once: true });
      ws.addEventListener('error', rej, { once: true });
    });

    let id = 0;
    const pending = new Map();
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    });
    const send = (method, params) => new Promise((res) => {
      const i = ++id; pending.set(i, res);
      ws.send(JSON.stringify({ id: i, method, params: params || {} }));
    });

    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', {
      width: VIEW.width, height: VIEW.height, deviceScaleFactor: 1, mobile: false,
    });
    await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/tests/seam/feimage.html` });
    await sleep(3000);

    const probeRaw = await send('Runtime.evaluate', {
      expression: 'JSON.stringify(window.__feImageProbe)',
      returnByValue: true,
    });
    const probe = JSON.parse(probeRaw.result.result.value);
    console.log('探针 =', JSON.stringify(probe, null, 2));

    const shot = await send('Page.captureScreenshot', { format: 'png' });
    const buf = Buffer.from(shot.result.data, 'base64');
    fs.writeFileSync(path.join(OUT, 'feimage.png'), buf);
    const img = decodePng(buf);

    /* 两个盒子：viewport 内 top=40, height=300；取样行取中部避开文字 */
    const boxA = { x: Math.round(probe.caseA.boxX), y: 40, w: 400, h: 300 };
    const boxB = { x: Math.round(probe.caseB.boxX), y: 40, w: 400, h: 300 };
    const sampleY = 150;

    const results = [];
    for (const [name, box] of [['A（位移图50×40）', boxA], ['B（位移图400×300）', boxB]]) {
      /* 从盒子左侧扫到右侧，找最右的亮像素；再换算成盒子局部坐标 */
      const edgeVp = rightmostBright(img, sampleY, box.x + 2, box.x + box.w - 2);
      const local = edgeVp < 0 ? null : edgeVp - box.x;
      results.push({ name, box, edgeVp, local });
      console.log(`${name}: 白色右边界 viewport x=${edgeVp} → 盒内局部 x=${local}`);
    }

    const a = results[0];
    const b = results[1];

    const verdicts = [];
    /* 对照组 B 必须先证明实验有效：位移真的发生 50px */
    const bShifted = b.local !== null && Math.abs(b.local - 170) <= 4;
    verdicts.push({
      name: '实验有效性：盒子 B（1:1 位移图）边缘被推动约 50px（到局部 ~170）',
      ok: bShifted,
      detail: `local=${b.local}（期望 ~170；未位移则 ~120）`,
    });

    /* 关键结论：A 的边缘位置 */
    const aStretched = a.local !== null && Math.abs(a.local - 170) <= 4;
    const aNoStretch = a.local !== null && Math.abs(a.local - 120) <= 4;
    verdicts.push({
      name: '盒子 A：位移图被拉伸覆盖整盒（local ~170）',
      ok: aStretched,
      detail: `local=${a.local}`,
    });
    verdicts.push({
      name: '盒子 A：位移图未被拉伸（local ~120，仅左上小块生效）',
      ok: aNoStretch,
      detail: `local=${a.local}`,
    });

    console.log('\n=== 判定 ===');
    for (const v of verdicts) console.log(`${v.ok ? '成立' : '不成立'}  ${v.name} — ${v.detail}`);

    console.log('\n=== 结论 ===');
    if (aStretched && bShifted) {
      console.log('feImage 的 width/height 会拉伸位移图。→ 接缝根因不是拉伸，需另找。');
    } else if (aNoStretch && bShifted) {
      console.log('feImage 的 width/height **不会**把位移图拉伸到盒子尺寸。');
      console.log('→ 这是接缝/覆盖不足的直接根因：位移图只覆盖左上 50×40，其余区域靠中性灰兜底，');
      console.log('   而 feDisplacementMap 的采样是逐像素读位移图，未覆盖处的边界会形成可见接缝。');
    } else {
      console.log('实验未能得出确定结论（对照组也未位移），请检查页面是否加载成功。');
      process.exitCode = 1;
    }
  } finally {
    try { ws?.close(); } catch (_) { /* ignore */ }
    try { chrome.kill(); } catch (_) { /* ignore */ }
    try { server.kill(); } catch (_) { /* ignore */ }
    await sleep(300);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) { /* ignore */ }
  }
}

main().catch((e) => { console.error('失败：', e.message); process.exitCode = 1; });
