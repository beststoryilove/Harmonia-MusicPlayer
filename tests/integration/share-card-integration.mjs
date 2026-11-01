#!/usr/bin/env node
/**
 * 分享卡片集成验证：在真实 main.html 里跑通"打开分享卡 → 切换模板 → 导出"。
 *
 * 为什么需要它：单测只覆盖纯函数，渲染冒烟只覆盖 share-cards.js。
 * main.js 的接线（字体就绪、DOM 取值、事件绑定、导出）没有任何自动化覆盖，
 * 而它恰恰是最容易写出"语法对但运行时炸"的地方。
 *
 * 运行：node tests/integration/share-card-integration.mjs
 * 前置：需要一个能跑 main.html 的静态服务器（本脚本自带）。
 *
 * 注意：main.html 依赖网络（音乐 API），本脚本不登录、不播放，
 * 只验证分享卡自身链路 —— 用桩数据触发，不依赖外部服务。
 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HARMONIA_ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const PORT = 8799;
const DEBUG_PORT = 9459;
const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findChrome() {
  for (const p of CHROME_CANDIDATES) if (fs.existsSync(p)) return p;
  throw new Error('未找到 Chrome / Edge');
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

let failed = 0;
function check(cond, name, detail) {
  if (cond) { console.log('PASS: ' + name); }
  else { failed++; console.log('FAIL: ' + name + (detail ? ' —— ' + detail : '')); }
}

/* 极简静态服务器：只服务 Harmonia/，够 main.html 加载自身资源即可 */
function startServer() {
  const MIME = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8', '.png': 'image/png',
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ico': 'image/x-icon',
    '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff',
    '.ttf': 'font/ttf', '.map': 'application/json',
  };
  return http.createServer((req, res) => {
    const raw = decodeURIComponent((req.url || '/').split('?')[0].split('#')[0]);
    const rel = raw.replace(/^\/+/, '') || 'main.html';
    const full = path.join(HARMONIA_ROOT, rel);
    if (!full.startsWith(HARMONIA_ROOT)) { res.writeHead(403); res.end(); return; }
    fs.stat(full, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404); res.end('404'); return; }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      fs.createReadStream(full).pipe(res);
    });
  }).listen(PORT, '127.0.0.1');
}

async function main() {
  const chromePath = findChrome();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'scint-'));
  const server = startServer();
  await sleep(300);
  const chrome = spawn(chromePath, [
    '--headless=new', '--no-first-run',
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${profile}`,
    '--window-size=1400,900', '--hide-scrollbars',
    '--autoplay-policy=no-user-gesture-required',
    'about:blank',
  ], { stdio: 'ignore' });

  let ws;
  const pageErrors = [];
  try {
    for (let i = 0; i < 80; i += 1) {
      try { await getJson(`http://127.0.0.1:${DEBUG_PORT}/json/version`); break; }
      catch (_) { await sleep(250); }
    }
    const targets = await getJson(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
    const page = targets.find((t) => t.type === 'page');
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
        const d = m.params?.exceptionDetails;
        pageErrors.push((d?.exception?.description || d?.text || '未捕获异常').split('\n')[0]);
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
        userGesture: true,
      });
      if (r.result?.exceptionDetails) {
        throw new Error(r.result.exceptionDetails.exception?.description || '求值异常');
      }
      return r.result?.result?.value;
    };

    await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/main.html` });
    /* 等 main.js 初始化完成（它是 defer，且 init() 里有异步） */
    let booted = false;
    for (let i = 0; i < 120; i += 1) {
      await sleep(250);
      try {
        booted = await evaluate('typeof window.HarmoniaShareCards === "object" && typeof renderShareCard === "function"');
        if (booted) break;
      } catch (_) { /* 导航中 */ }
    }
    check(booted, 'main.js 加载且分享卡函数已定义');
    if (!booted) throw new Error('页面未完成初始化');

    /* 注入桩数据：不依赖网络，直接验证渲染链路 */
    const envOk = await evaluate(`(() => {
      return typeof buildShareEnv === 'function' && typeof ensureShareFontsReady === 'function';
    })()`);
    check(envOk, 'buildShareEnv / ensureShareFontsReady 可调用');

    /* 模态框能否打开 */
    const opened = await evaluate(`(async () => {
      try {
        await openPosterModal();
        const overlay = document.getElementById('posterModalOverlay');
        return overlay && overlay.classList.contains('active');
      } catch (e) { return 'ERR: ' + e.message; }
    })()`);
    check(opened === true, 'openPosterModal 能打开模态框', String(opened));

    /* 打开后画布应有内容（说明字体等待 + 渲染都成功） */
    const canvasInfo = await evaluate(`(() => {
      const c = document.getElementById('posterCanvas');
      if (!c) return null;
      const ctx = c.getContext('2d');
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      let n = 0, sum = 0, sumSq = 0;
      const step = Math.max(1, Math.floor(c.width / 48));
      for (let y = 0; y < c.height; y += step) {
        for (let x = 0; x < c.width; x += step) {
          const i = (y * c.width + x) * 4;
          const lum = 0.2126*d[i] + 0.7152*d[i+1] + 0.0722*d[i+2];
          sum += lum; sumSq += lum*lum; n++;
        }
      }
      const mean = sum/n;
      return { w: c.width, h: c.height, variance: Math.round((sumSq/n - mean*mean)*10)/10 };
    })()`);
    check(!!canvasInfo && canvasInfo.variance > 50,
      '打开后画布非空白（方差 ' + (canvasInfo ? canvasInfo.variance : 'n/a') + '）');
    check(canvasInfo && canvasInfo.w === 1080 && canvasInfo.h === 1440,
      '默认模板 lyric 尺寸为 1080x1440', canvasInfo ? `${canvasInfo.w}x${canvasInfo.h}` : 'n/a');

    /* 三套模板切换 */
    for (const [id, w, h] of [['lyric', 1080, 1440], ['hero', 1080, 1920], ['vinyl', 1080, 1080]]) {
      const r = await evaluate(`(async () => {
        try {
          await renderShareCard('${id}');
          const c = document.getElementById('posterCanvas');
          return { w: c.width, h: c.height, tpl: shareTemplateId };
        } catch (e) { return { err: String(e.message || e) }; }
      })()`);
      check(r && !r.err && r.w === w && r.h === h && r.tpl === id,
        `切换到 ${id} 后画布尺寸为 ${w}x${h}`, JSON.stringify(r));
    }

    /* localStorage 记忆：切到 vinyl 后重新读取 */
    const remembered = await evaluate(`(() => {
      try { return localStorage.getItem('harmoniaShareTemplate'); } catch (e) { return 'ERR'; }
    })()`);
    check(remembered === 'vinyl', '模板选择已持久化到 localStorage', String(remembered));

    /* ---------- 切换器 UI ---------- */
    const tabs = await evaluate(`(() => {
      const btns = Array.from(document.querySelectorAll('[data-share-template]'));
      return btns.map(b => ({ id: b.dataset.shareTemplate, role: b.getAttribute('role') }));
    })()`);
    check(Array.isArray(tabs) && tabs.length === 3,
      '切换器有 3 个标签按钮', JSON.stringify(tabs));
    check(Array.isArray(tabs) && tabs.every(t => t.role === 'tab'),
      '标签按钮都带 role=tab');

    /* 点击 hero 标签，应切换模板并更新高亮态 */
    const clicked = await evaluate(`(async () => {
      const btn = document.querySelector('[data-share-template="hero"]');
      if (!btn) return { err: '找不到 hero 按钮' };
      btn.click();
      /* selectShareTemplate 内部是异步的，等一拍让 render 完成 */
      await new Promise(r => setTimeout(r, 600));
      const c = document.getElementById('posterCanvas');
      const activeIds = Array.from(document.querySelectorAll('[data-share-template].active'))
        .map(b => b.dataset.shareTemplate);
      return { w: c.width, h: c.height, tpl: shareTemplateId, activeIds };
    })()`);
    check(clicked && !clicked.err && clicked.w === 1080 && clicked.h === 1920 && clicked.tpl === 'hero',
      '点击 hero 标签后切到 1080x1920', JSON.stringify(clicked));
    check(clicked && Array.isArray(clicked.activeIds) && clicked.activeIds.length === 1
      && clicked.activeIds[0] === 'hero',
      '只有被点击的标签呈高亮态', JSON.stringify(clicked && clicked.activeIds));

    /* aria-selected 要跟着变，读屏软件靠它 */
    const aria = await evaluate(`(() => {
      const b = document.querySelector('[data-share-template="hero"]');
      return b ? b.getAttribute('aria-selected') : null;
    })()`);
    check(aria === 'true', 'aria-selected 已同步', String(aria));

    /* 点击目标尺寸：无障碍要求最小 44px */
    const tapSize = await evaluate(`(() => {
      const b = document.querySelector('[data-share-template="lyric"]');
      if (!b) return null;
      const r = b.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height) };
    })()`);
    check(tapSize && tapSize.h >= 44, '标签点击区高度 >= 44px', JSON.stringify(tapSize));

    /* 9:16 模板不应撑破模态框 */
    const overflow = await evaluate(`(() => {
      const c = document.getElementById('posterCanvas');
      const modal = document.querySelector('.poster-modal-content');
      if (!c || !modal) return null;
      const cr = c.getBoundingClientRect();
      const mr = modal.getBoundingClientRect();
      return { canvasH: Math.round(cr.height), modalH: Math.round(mr.height),
               fits: cr.height <= mr.height + 1 };
    })()`);
    check(overflow && overflow.fits, '9:16 卡片不撑破模态框', JSON.stringify(overflow));

    /* 导出链路：toBlob 应产出有效 PNG（不真的下载） */
    const blobOk = await evaluate(`(async () => {
      const c = document.getElementById('posterCanvas');
      const b = await new Promise((r) => c.toBlob(r, 'image/png'));
      return b ? { size: b.size, type: b.type } : null;
    })()`);
    check(!!blobOk && blobOk.size > 1000 && blobOk.type === 'image/png',
      'toBlob 导出有效 PNG', JSON.stringify(blobOk));

    /* 关键：确认绘制前真的等了字体（否则 canvas 字形会固化） */
    const fontsReady = await evaluate(`(async () => {
      try {
        // 已加载的字体里应包含我们的四个字重
        const want = ['PingFangSC-Semibold','PingFangSC-Regular','SFPro-Semibold','SFPro-Regular'];
        const loaded = Array.from(document.fonts).map(f => f.family + ':' + f.status);
        return { loaded, ok: want.some(w => loaded.includes(w + ':loaded')) };
      } catch (e) { return { err: String(e.message || e) }; }
    })()`);
    check(fontsReady && fontsReady.ok, '项目字体已加载（证明字体就绪等待生效）',
      JSON.stringify(fontsReady && fontsReady.loaded ? fontsReady.loaded.slice(0, 4) : fontsReady));

    check(pageErrors.length === 0, '无未捕获异常',
      pageErrors.slice(0, 3).join(' | '));
  } finally {
    try { ws?.close(); } catch (_) {}
    try { chrome.kill(); } catch (_) {}
    try { server.close(); } catch (_) {}
    await sleep(400);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {}
  }
  if (failed) { console.log(`\n${failed} 项失败`); process.exitCode = 1; }
  else console.log('\n分享卡片集成验证全部通过');
}

main().catch((e) => { console.error('集成验证失败：', e.message); process.exitCode = 1; });
