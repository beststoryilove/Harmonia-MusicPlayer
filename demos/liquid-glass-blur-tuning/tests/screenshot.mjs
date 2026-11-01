#!/usr/bin/env node
/**
 * 无头 Chrome 截图：把对照墙四个档位行逐个截成 PNG，供用户直接查看定夺。
 *
 * 运行：node tests/screenshot.mjs（先自行起 serve.mjs，也可只起一次手动跑）
 * 产物：tests/out/<preset>-refraction.png / <preset>-fallback.png / custom-*.png
 *
 * 做法：CDDP（Chrome DevTools Protocol）驱动 headless Chrome 打开
 * sample.html?preset=N&mode=... 单样张页（比整页对照墙逐行截更省事、
 * 分辨率也更稳），等 lg-sample-ready 回执后再截。
 */

import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const OUT = path.join(ROOT, 'tests', 'out');
const PORT = 8796;
const DEBUG_PORT = 9452;
const WINDOW = { width: 1280, height: 720 };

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
      res.on('end', () => {
        try { resolve(JSON.parse(d)); } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

const PRESETS = [
  { v: 15, title: '现状' },
  { v: 20, title: '轻度' },
  { v: 25, title: '中度' },
  { v: 30, title: '重度' },
];

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const chromePath = findChrome();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lgbt-'));

  const server = spawn(process.execPath, ['serve.mjs', '--port', String(PORT)], {
    cwd: ROOT,
    stdio: 'ignore',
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
  const consoleErrors = [];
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
        consoleErrors.push(m.params?.exceptionDetails?.exception?.description || '未捕获异常');
      }
    });
    const send = (method, params) => new Promise((res) => {
      const id = ++msgId;
      pending.set(id, res);
      ws.send(JSON.stringify({ id, method, params: params || {} }));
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

    for (const p of PRESETS) {
      for (const mode of ['refraction', 'fallback']) {
        const url = `http://127.0.0.1:${PORT}/sample.html?preset=${p.v}&mode=${mode}&label=${encodeURIComponent(p.title)}`;
        await send('Page.navigate', { url });
        let ready = false;
        for (let i = 0; i < 40; i += 1) {
          await sleep(250);
          try {
            ready = await evaluate('window.__lgSampleReady === true');
            if (ready) break;
          } catch (_) { /* 导航中 */ }
        }
        if (!ready) throw new Error(`样张未就绪：preset=${p.v} mode=${mode}`);
        await sleep(800); /* 等位移图重建与首帧合成 */
        const r = await send('Page.captureScreenshot', { format: 'png' });
        const file = path.join(OUT, `${p.v}-${mode}.png`);
        fs.writeFileSync(file, Buffer.from(r.result.data, 'base64'));
        console.log(`已截 ${file}`);
      }
    }

    if (consoleErrors.length) {
      console.log('\n页面异常：');
      for (const e of consoleErrors.slice(0, 5)) console.log('  - ' + e.split('\n')[0]);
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
