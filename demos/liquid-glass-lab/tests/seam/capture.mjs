#!/usr/bin/env node
/**
 * v2 折射「接缝」复现与取证。
 *
 * 目的：在改动产品代码之前，先确定伪影的**根因**，而不是照猜测改。
 * 复现页 tests/seam/index.html 同时放了大面板（860×600，触发位移图降采样）
 * 与小面板（340×220，不降采样），并在盒子上边界/左边界画了青色准线。
 *
 * 用法：node tests/seam/capture.mjs [输出目录]
 * 产物：盒内全图 + 四角/四边/中心的放大裁切，便于肉眼判断
 *       "位移图覆盖是否与盒子对齐""伪影出现在哪一侧"。
 */

import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LAB = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const OUT = process.argv[2] || path.join(LAB, 'tests', 'seam', 'out');
const PORT = 8797;
const DEBUG_PORT = 9453;
const PAGE = '/tests/seam/index.html';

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

async function main() {
  if (!CHROME) throw new Error('未找到 Chrome');
  fs.mkdirSync(OUT, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'seam-'));

  const server = spawn(process.execPath, ['serve.mjs', '--port', String(PORT)], { cwd: LAB, stdio: 'ignore' });
  await sleep(700);
  const chrome = spawn(CHROME, [
    '--headless=new', '--no-first-run', `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${profile}`, '--window-size=1400,760',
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
    const errors = [];
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
      if (m.method === 'Runtime.exceptionThrown') {
        errors.push(m.params?.exceptionDetails?.exception?.description || '异常');
      }
    });
    const send = (method, params) => new Promise((res) => {
      const i = ++id; pending.set(i, res);
      ws.send(JSON.stringify({ id: i, method, params: params || {} }));
    });

    await send('Runtime.enable');
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 760, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: `http://127.0.0.1:${PORT}${PAGE}` });
    await sleep(3500);

    const evaluate = async (expr) => {
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description);
      return r.result?.result?.value;
    };

    const ready = await evaluate('!!window.__seamReady');
    const info = await evaluate(`JSON.stringify(['large','small'].map(id => { const e=document.getElementById(id); const r=e.getBoundingClientRect(); return {id, x:Math.round(r.x), y:Math.round(r.y), w:Math.round(r.width), h:Math.round(r.height), bf:getComputedStyle(e).backdropFilter}; }))`);
    console.log('ready =', ready);
    console.log('面板 =', info);
    if (errors.length) console.log('异常 =', errors.join(' | '));

    const shot = async (name, clip) => {
      const r = await send('Page.captureScreenshot', {
        format: 'png', captureBeyondViewport: false,
        ...(clip ? { clip: { ...clip, scale: clip.scale || 1 } } : {}),
      });
      if (!r.result?.data) throw new Error(`截图失败 ${name}`);
      fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(r.result.data, 'base64'));
      console.log('saved', `${name}.png`);
    };

    await shot('seam-full');

    const boxes = JSON.parse(info);
    for (const b of boxes) {
      /* 大面板太大，只取四角 + 上边/左边中点；小面板整块 */
      const corners = [
        ['tl', b.x - 24, b.y - 24],
        ['tr', b.x + b.w - 40, b.y - 24],
        ['bl', b.x - 24, b.y + b.h - 40],
        ['br', b.x + b.w - 40, b.y + b.h - 40],
      ];
      for (const [tag, cx, cy] of corners) {
        await shot(`seam-${b.id}-${tag}`, { x: Math.max(0, cx), y: Math.max(0, cy), width: 64, height: 64, scale: 6 });
      }
      /* 上边中点、左边中点：位移图覆盖不全通常沿整条边暴露 */
      await shot(`seam-${b.id}-topmid`, { x: b.x + b.w / 2 - 32, y: b.y - 24, width: 64, height: 64, scale: 6 });
      await shot(`seam-${b.id}-leftmid`, { x: b.x - 24, y: b.y + b.h / 2 - 32, width: 64, height: 64, scale: 6 });
      /* 盒内中心 */
      await shot(`seam-${b.id}-center`, { x: b.x + b.w / 2 - 60, y: b.y + b.h / 2 - 60, width: 120, height: 120, scale: 2 });
    }
    console.log('\nDONE →', OUT);
  } finally {
    try { ws?.close(); } catch (_) { /* ignore */ }
    try { chrome.kill(); } catch (_) { /* ignore */ }
    try { server.kill(); } catch (_) { /* ignore */ }
    await sleep(300);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) { /* ignore */ }
  }
}

main().catch((e) => { console.error('失败：', e.message); process.exitCode = 1; });
