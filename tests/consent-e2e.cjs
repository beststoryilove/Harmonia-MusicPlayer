'use strict';
/* 协议同意门 E2E：真实浏览器里验证 首访弹出 → 未勾选禁用 → 同意解锁 → 刷新不弹。
 *   node tests/consent-e2e.cjs [chrome.exe] [file-url-of-main.html]
 * 无 chrome 参数时自动探测常见安装路径。零 npm 依赖，走 CDP。 */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const CHROME_CANDIDATES = [
  process.argv[2],
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  process.env.LOCALAPPDATA + '/Google/Chrome/Application/chrome.exe',
].filter(Boolean);
const CHROME = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
const MAIN_URL = process.argv[3] ||
  'file:///' + path.resolve(__dirname, '..').replace(/\\/g, '/') + '/main.html';
const PORT = 9493;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const getJSON = (url) => new Promise((res, rej) => {
  http.get(url, (r) => { let d = ''; r.on('data', (c) => (d += c)); r.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } }); }).on('error', rej);
});
const pending = new Map();
let msgId = 0;
let ws = null;
const send = (method, params = {}) => new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error('CDP timeout: ' + method)), 15000);
  const id = ++msgId;
  pending.set(id, (m) => { clearTimeout(t); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); });
  ws.send(JSON.stringify({ id, method, params }));
});
const evalJS = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true })).result.value;
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(__dirname, 'shots', name), Buffer.from(r.data, 'base64'));
  console.log('shot:', name);
};

if (!CHROME) { console.error('chrome not found'); process.exit(1); }
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'consent-e2e-'));
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--no-proxy-server', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile,
  '--window-size=1280,800', '--force-device-scale-factor=1', 'about:blank'], { stdio: 'ignore' });

(async () => {
  for (let i = 0; i < 60; i++) { try { await getJSON('http://127.0.0.1:' + PORT + '/json/version'); break; } catch { await sleep(300); } }
  const targets = await getJSON('http://127.0.0.1:' + PORT + '/json/list');
  ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });

  const results = [];
  const check = (name, ok, detail) => { results.push({ name, ok }); console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : '')); };

  /* 等 splash 退场：main.js 初始化完成 + 最短展示 1.1s + 淡出 0.7s 后才移除
     #splashScreen；轮询它的消失再截图，避免截到开屏动画盖住弹窗的帧。 */
  const waitSplashGone = async () => {
    for (let i = 0; i < 60; i++) {
      if (!(await evalJS(`!!document.getElementById('splashScreen')`))) return true;
      await sleep(500);
    }
    return false;
  };

  /* 1. 首访：弹窗可见。先等 consent.js（defer）执行完 —— 它自举 init 并把
     hidden 摘掉；在老机器/冷启动上首次 evaluate 可能早于 defer 脚本。 */
  await send('Page.navigate', { url: MAIN_URL });
  let apiReady = false;
  for (let i = 0; i < 40; i++) {
    if (await evalJS(`!!window.HarmoniaConsent`)) { apiReady = true; break; }
    await sleep(250);
  }
  check('consent.js 已加载', apiReady);
  check('首访弹窗出现', await evalJS(`!!document.getElementById('consentGate') && !document.getElementById('consentGate').hidden`));
  check('背景滚动已锁', await evalJS(`document.documentElement.classList.contains('consent-locked')`));
  await waitSplashGone();
  await sleep(600); /* 淡入动画完成 */
  await shot('consent-gate-visible.png');

  /* 2. 未勾选：按钮禁用 */
  check('未勾选时按钮禁用', await evalJS(`document.getElementById('consentAgreeBtn').disabled === true`));

  /* 3. Esc 不关闭（强制交互：没有关闭按钮，也没有 Esc/遮罩关闭逻辑） */
  await evalJS(`document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}))`);
  await sleep(300);
  check('Esc 不关闭', await evalJS(`!!document.getElementById('consentGate')`));

  /* 4. 勾选 → 按钮启用 → 点击 → 弹窗移除 */
  await evalJS(`const cb=document.getElementById('consentCheckbox'); cb.click(); cb.dispatchEvent(new Event('change',{bubbles:true}))`);
  await sleep(200);
  check('勾选后按钮启用', await evalJS(`document.getElementById('consentAgreeBtn').disabled === false`));
  await evalJS(`document.getElementById('consentAgreeBtn').click()`);
  await sleep(800);
  check('同意后弹窗移除', await evalJS(`document.getElementById('consentGate') === null`));
  check('滚动解锁', await evalJS(`!document.documentElement.classList.contains('consent-locked')`));
  check('localStorage 已记录', await evalJS(`JSON.parse(localStorage.getItem('harmoniaConsent')).agreedVersion === '2026-10-06'`));
  await shot('consent-gate-dismissed.png');

  /* 5. 刷新：不再弹出。必须查真实可见性（隐藏 + 占位均为 0），只查 hidden
     属性拦不住"hidden=true 但 CSS display:flex 压过 UA 样式"的死弹窗。 */
  await send('Page.navigate', { url: MAIN_URL });
  for (let i = 0; i < 40; i++) {
    if (await evalJS(`!!window.HarmoniaConsent`)) break;
    await sleep(250);
  }
  check('刷新后不再弹出（真实不可见）', await evalJS(`(function(){const g=document.getElementById('consentGate'); if(!g) return true; if(g.hidden!==true) return false; const r=g.getBoundingClientRect(); return r.width===0&&r.height===0;})()`));

  const failed = results.filter((r) => !r.ok);
  console.log('---');
  console.log('E2E: ' + (results.length - failed.length) + '/' + results.length + ' passed');
  chrome.kill();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
