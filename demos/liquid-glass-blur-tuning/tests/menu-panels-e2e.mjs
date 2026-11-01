#!/usr/bin/env node
/* 端到端验证：三点菜单两级面板 + 歌词大小弹层接入 v2 新液态玻璃。
   场景 A（refraction）：打开三个面板逐个截图，断言材质层/引擎注册/滤镜实例；
   场景 B（classic）：不设 localStorage，回归确认三面板不受影响。 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = 'E:\\DeepseekHarness\\Harmonia';
const OUT = 'E:\\DeepseekHarness\\Harmonia\\demos\\liquid-glass-blur-tuning\\tests\\out';
const PORT = 8799;
const DEBUG_PORT = 9455;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CHROME = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].find((p) => fs.existsSync(p));

function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let d = '';
      res.on('data', (c) => (d += c));
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}

const server = spawn(process.execPath, ['-e', `
  const http = require('http'), fs = require('fs'), path = require('path');
  const ROOT = ${JSON.stringify(ROOT)};
  const MIME = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.woff2':'font/woff2','.json':'application/json','.svg':'image/svg+xml','.ico':'image/x-icon'};
  http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/') p = '/main.html';
    const full = path.join(ROOT, p);
    if (!full.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
    fs.readFile(full, (err, data) => {
      if (err) { res.writeHead(404); res.end('404'); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(data);
    });
  }).listen(${PORT}, '127.0.0.1');
`], { stdio: 'ignore' });
await sleep(900);

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'harm-menu-e2e-'));
const chrome = spawn(CHROME, [
  '--headless=new', '--no-first-run', `--remote-debugging-port=${DEBUG_PORT}`,
  `--user-data-dir=${profile}`, '--window-size=1440,900', '--hide-scrollbars', 'about:blank',
], { stdio: 'ignore' });

let ws;
const errors = [];
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
}
try {
  for (let i = 0; i < 80; i += 1) {
    try { await getJson(`http://127.0.0.1:${DEBUG_PORT}/json/version`); break; } catch (_) { await sleep(250); }
  }
  const targets = await getJson(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
  const page = targets.find((t) => t.type === 'page');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
  let msgId = 0;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params?.exceptionDetails?.exception?.description || '异常');
  });
  const send = (method, params) => new Promise((res) => { const id = ++msgId; pending.set(id, res); ws.send(JSON.stringify({ id, method, params: params || {} })); });
  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || '求值异常');
    return r.result?.result?.value;
  };
  const screenshot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    const file = path.join(OUT, name);
    fs.writeFileSync(file, Buffer.from(r.result.data, 'base64'));
    console.log(`已截 ${file}`);
  };

  async function loadApp(withRefraction) {
    await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/main.html` });
    await sleep(2000);
    await evaluate(withRefraction
      ? `localStorage.clear();
         localStorage.setItem('liquidGlassStyle', 'refraction');
         localStorage.setItem('harmoniaConsent', JSON.stringify({ agreedVersion: '2026-10-06', agreedAt: '2026-10-25T00:00:00.000Z' }));
         true`
      : `localStorage.clear();
         localStorage.setItem('harmoniaConsent', JSON.stringify({ agreedVersion: '2026-10-06', agreedAt: '2026-10-25T00:00:00.000Z' }));
         true`);
    await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/main.html` });
    await sleep(3500);
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(400);
  }

  /* ── 场景 A：refraction ── */
  await loadApp(true);
  const st = await evaluate(`JSON.stringify({
    style: document.documentElement.getAttribute('data-glass-style'),
    engineActive: !!(window.HarmoniaLiquidGlassV2 && window.HarmoniaLiquidGlassV2.active),
    filterCount: document.querySelectorAll('filter[id^="lgv2f"]').length,
    targetsRegistered: (function(){
      const sels = ['.player-more-tabs', '.player-content-modal', '.lyrics-size-popover'];
      return sels.map(s => {
        const el = document.querySelector(s);
        return s + '=' + (el ? (el.__lgv2 ? 'registered' : 'present-not-registered') : 'absent');
      }).join(' | ');
    })()
  })`);
  console.log('A 场景状态：', st);
  const a = JSON.parse(st);
  check('A: data-glass-style=refraction 且引擎激活', a.style === 'refraction' && a.engineActive === true);
  check('A: 三面板均被 v2 引擎注册', (a.targetsRegistered.match(/registered/g) || []).length === 3, a.targetsRegistered);
  check('A: 滤镜实例 ≥ 8（含新面板）', a.filterCount >= 8, `filterCount=${a.filterCount}`);

  /* 打开三点菜单一级（SVG 元素无 .click()，派发真实 PointerEvent 走 addEventListener） */
  await evaluate(`document.getElementById('playerMoreBtn').dispatchEvent(new PointerEvent('click', { bubbles: true })); true`);
  await sleep(900);
  const tabsBg = await evaluate(`(function(){
    const el = document.querySelector('.player-more-tabs');
    const cs = getComputedStyle(el);
    return JSON.stringify({ bg: cs.backgroundImage.slice(0, 60), bdf: cs.backdropFilter.slice(0, 60), hasBefore: !!getComputedStyle(el, '::before').backgroundImage && getComputedStyle(el, '::before').backgroundImage !== 'none' });
  })()`);
  console.log('一级菜单材质：', tabsBg);
  await screenshot('menu-e2e-tabs.png');
  const tabState = JSON.parse(tabsBg);
  const lgv2Ref = (s) => /url\(["']?#lgv2f\d+["']?\)/.test(s || '');
  check('A: 一级菜单背景为 lgv2 渐变高光层（radial）', tabState.bg.includes('radial'), tabState.bg);
  check('A: 一级菜单 backdrop-filter 为 url(#lgv2fN)（折射）', lgv2Ref(tabState.bdf), tabState.bdf);
  check('A: 一级菜单描边环 ::before 已接管', tabState.hasBefore === true);

  /* 打开二级内容面板 */
  await evaluate(`document.querySelector('.pm-tab[data-tab="timer"]').click(); true`);
  await sleep(900);
  const modalBdf = await evaluate(`getComputedStyle(document.querySelector('.player-content-modal')).backdropFilter.slice(0, 60)`);
  check('A: 二级面板 backdrop-filter 为 url(#lgv2fN)（折射）', lgv2Ref(modalBdf), modalBdf);
  await screenshot('menu-e2e-content.png');

  /* 关闭菜单 → 打开歌词大小弹层 */
  await evaluate(`document.getElementById('playerMoreClose').click(); true`);
  await sleep(600);
  await evaluate(`document.getElementById('lyricsSizeTrigger').click(); true`);
  await sleep(900);
  const popState = JSON.parse(await evaluate(`(function(){
    const el = document.querySelector('.lyrics-size-popover');
    const cs = getComputedStyle(el);
    return JSON.stringify({ open: el.classList.contains('open'), bdf: cs.backdropFilter.slice(0, 60), bg: cs.backgroundImage.slice(0, 40) });
  })()`));
  check('A: 歌词弹层已打开且折射生效', popState.open && lgv2Ref(popState.bdf), popState.bdf);
  await screenshot('menu-e2e-lyricssize.png');

  /* ── 场景 B：classic 回归 ── */
  await loadApp(false);
  const b = JSON.parse(await evaluate(`JSON.stringify({
    style: document.documentElement.getAttribute('data-glass-style') || '(none)',
    engineOff: !(window.HarmoniaLiquidGlassV2 && window.HarmoniaLiquidGlassV2.active),
    tabsBgVar: getComputedStyle(document.querySelector('.player-more-tabs')).background.slice(0, 80)
  })`));
  console.log('B 场景状态：', b);
  check('B: classic 模式引擎不激活、三面板不受影响', b.engineOff && (b.style === '(none)' || b.style === 'classic') && b.tabsBgVar.includes('rgba(255, 255, 255, 0.08'), b.tabsBgVar);

  check('A/B: 控制台零异常', errors.length === 0, errors.slice(0, 3).map((e) => e.split('\n')[0]).join(' | '));

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} 项通过`);
  if (failed.length) process.exitCode = 1;
} finally {
  try { ws?.close(); } catch (_) {}
  try { chrome.kill(); } catch (_) {}
  try { server.kill(); } catch (_) {}
  await sleep(300);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {}
}
