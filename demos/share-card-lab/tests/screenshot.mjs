#!/usr/bin/env node
/**
 * 无头 Chrome 截图：把方案实验室里每张卡片单独导出成 PNG，方便逐张查看定夺。
 *
 * 运行：node tests/screenshot.mjs
 * 产物：tests/out/<card>.png（原始分辨率，不缩放）
 *
 * 做法照搬 demos/liquid-glass-blur-tuning/tests/screenshot.mjs：CDDP 驱动 headless Chrome。
 * 单独导出而不是截整页，是因为整页截图会把 300px 宽的缩略图截出来，看不清字体细节。
 */

import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const OUT = path.join(ROOT, 'tests', 'out');
const PORT = 8797;
const DEBUG_PORT = 9453;
const WINDOW = { width: 1400, height: 900 };

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findChrome() {
  for (const p of CHROME_CANDIDATES) if (fs.existsSync(p)) return p;
  throw new Error('未找到 Chrome / Edge，无法截图');
}

function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let d = '';
      res.on('data', (c) => { d += c; });
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const chromePath = findChrome();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'scl-'));

  const server = spawn(process.execPath, ['serve.mjs', '--port', String(PORT)], {
    cwd: ROOT, stdio: 'ignore',
  });
  await sleep(700);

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
  const pageErrors = [];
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
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
      if (m.method === 'Runtime.exceptionThrown') {
        pageErrors.push(m.params?.exceptionDetails?.exception?.description || '未捕获异常');
      }
    });
    const send = (method, params) => new Promise((res) => {
      const id = ++msgId;
      pending.set(id, res);
      ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const evaluate = async (expr) => {
      const r = await send('Runtime.evaluate', {
        expression: expr, returnByValue: true, awaitPromise: true,
      });
      if (r.result?.exceptionDetails) {
        throw new Error(r.result.exceptionDetails.exception?.description || '页面求值异常');
      }
      return r.result?.result?.value;
    };

    await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/index.html` });
    let ready = false;
    for (let i = 0; i < 60; i += 1) {
      await sleep(250);
      try { ready = await evaluate('window.__labReady === true'); if (ready) break; } catch (_) { /* 导航中 */ }
    }
    if (!ready) throw new Error('实验室页面未就绪');
    await sleep(500);

    const ids = await evaluate('Array.from(document.querySelectorAll("canvas[data-card]")).map(c => c.dataset.card)');
    for (const id of ids) {
      const dataUrl = await evaluate(
        `document.querySelector('canvas[data-card="${id}"]').toDataURL('image/png')`,
      );
      const b64 = String(dataUrl).split(',')[1];
      const file = path.join(OUT, `${id}.png`);
      fs.writeFileSync(file, Buffer.from(b64, 'base64'));
      console.log(`已导出 ${file}`);
    }

    /* 另外截一张整页总览，方便一眼对比比例差异 */
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1400, height: 2400, deviceScaleFactor: 1, mobile: false,
    });
    await sleep(400);
    const full = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    fs.writeFileSync(path.join(OUT, 'overview.png'), Buffer.from(full.result.data, 'base64'));
    console.log(`已导出 ${path.join(OUT, 'overview.png')}`);

    if (pageErrors.length) {
      console.log('\n页面异常：');
      for (const e of pageErrors.slice(0, 5)) console.log('  - ' + e.split('\n')[0]);
      process.exitCode = 1;
    } else {
      console.log('\n全部截图完成，无页面异常。');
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
  console.error('截图失败：', error.message);
  process.exitCode = 1;
});
