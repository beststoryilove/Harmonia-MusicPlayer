#!/usr/bin/env node
/**
 * 页面诊断：把控制台消息、未捕获异常、失败的请求、404 全部打出来。
 *
 * 用途：`tests/screenshot.mjs` 报「未进入 ready」时定位原因（模块 404、语法错误等）。
 * 运行：node tests/debug-page.mjs
 */

import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = 8796;
const DEBUG_PORT = 9452;

const CHROME = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].find((p) => fs.existsSync(p));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  if (!CHROME) throw new Error('未找到浏览器');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lgdbg-'));

  const server = spawn(process.execPath, ['serve.mjs', '--port', String(PORT)], { cwd: ROOT, stdio: 'ignore' });
  await sleep(700);
  const chrome = spawn(CHROME, [
    '--headless=new', '--no-first-run', `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${profile}`, '--window-size=1680,1180',
    '--force-device-scale-factor=1', 'about:blank',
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
    const logs = [];
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
      if (m.method === 'Runtime.consoleAPICalled') {
        logs.push(`[console.${m.params.type}] ${m.params.args.map((a) => a.description || a.value).join(' ')}`);
      }
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params?.exceptionDetails || {};
        const where = `${d.url || '?'}:${(d.lineNumber ?? -1) + 1}:${(d.columnNumber ?? -1) + 1}`;
        logs.push(`[exception] ${where} ${d.exception?.description || JSON.stringify(d)}`);
        if (d.stackTrace?.callFrames?.length) {
          for (const f of d.stackTrace.callFrames.slice(0, 4)) {
            logs.push(`    at ${f.functionName || '(anonymous)'} ${f.url}:${f.lineNumber + 1}:${f.columnNumber + 1}`);
          }
        }
      }
      if (m.method === 'Network.loadingFailed') {
        logs.push(`[loadingFailed] ${m.params.errorText} ${m.params.type} blocked=${m.params.blockedReason || ''}`);
      }
      if (m.method === 'Network.responseReceived') {
        const { status, url } = m.params.response;
        if (status >= 400) logs.push(`[http ${status}] ${url}`);
      }
    });
    const send = (method, params) => new Promise((res) => {
      const i = ++id; pending.set(i, res);
      ws.send(JSON.stringify({ id: i, method, params: params || {} }));
    });

    await send('Runtime.enable');
    await send('Page.enable');
    await send('Network.enable');
    await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/` });
    await sleep(5000);

    const evaluate = async (expr) => {
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      if (r.result?.exceptionDetails) return `ERR: ${r.result.exceptionDetails.exception?.description}`;
      return r.result?.result?.value;
    };

    console.log('=== 控制台 / 网络 ===');
    for (const l of logs) console.log(l);
    if (!logs.length) console.log('（无输出）');

    console.log('\n=== 页面探针 ===');
    console.log('__glassLab:', await evaluate('typeof window.__glassLab'));
    console.log('HarmoniaLiquidGlassV2:', await evaluate('typeof window.HarmoniaLiquidGlassV2'));
    console.log('module scripts:', await evaluate('document.querySelectorAll(\'script[type="module"]\').length'));
    console.log('wall children:', await evaluate('document.getElementById("wall") ? document.getElementById("wall").children.length : -1'));
    console.log('body classes:', await evaluate('document.body.className'));
    console.log('root data-gl:', await evaluate('document.documentElement.dataset.gl'));
    console.log('bgImage has bg:', await evaluate('(document.getElementById("bgImage")||{}).style ? !!document.getElementById("bgImage").style.backgroundImage : false'));
    console.log('glassCanvas size:', await evaluate('(()=>{const c=document.getElementById("glassCanvas");return c? c.width+"x"+c.height+" hidden="+c.hidden : "none";})()'));
    console.log('controls children:', await evaluate('document.getElementById("controls") ? document.getElementById("controls").children.length : -1'));
    console.log('col count:', await evaluate('document.querySelectorAll(".col").length'));
    console.log('panel count:', await evaluate('document.querySelectorAll("[data-glass-panel]").length'));
  } finally {
    try { ws?.close(); } catch (_) {}
    try { chrome.kill(); } catch (_) {}
    try { server.kill(); } catch (_) {}
    await sleep(300);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {}
  }
}

main().catch((e) => { console.error('诊断失败：', e.message); process.exitCode = 1; });
