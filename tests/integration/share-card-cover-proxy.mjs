#!/usr/bin/env node
/**
 * 分享卡片「封面跨域」链路验证。
 *
 * 要证明的事：
 *   1) 跨域封面直连时会污染画布（导出 SecurityError）—— 这是问题的前提
 *   2) 经自建代理 + crossOrigin='anonymous' 取图后画布不被污染，可以正常导出
 *   3) main.js 里 loadCoverViaProxy 在真实页面环境下确实能取回可用封面
 *   4) 取回后画出的卡片是「有封面」的，而不是配色兜底
 *
 * 运行：node tests/integration/share-card-cover-proxy.mjs
 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HARMONIA_ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const PORT = 8836;
const DEBUG_PORT = 9496;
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

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.ttf': 'font/ttf', '.map': 'application/json',
};

function startServer() {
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

/* 一张真实的网易云封面（服务端不返回 ACAO，是典型的污染画布来源） */
const REAL_COVER = 'https://p1.music.126.net/ZGffiDQZrGj5s_hnR1CNbg==/109951165566379710.jpg';

async function main() {
  const chromePath = findChrome();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'scproxy-'));
  const server = startServer();
  await sleep(300);
  const chrome = spawn(chromePath, [
    '--headless=new', '--no-first-run',
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${profile}`,
    '--window-size=1400,900', '--hide-scrollbars',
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
        pageErrors.push((d?.exception?.description || d?.text || '').split('\n')[0]);
      }
    });
    const send = (method, params) => new Promise((res) => {
      const id = ++msgId;
      pending.set(id, res);
      ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
    const evaluate = async (expr) => {
      const r = await send('Runtime.evaluate', {
        expression: expr, returnByValue: true, awaitPromise: true, userGesture: true,
      });
      if (r.result?.exceptionDetails) {
        throw new Error(r.result.exceptionDetails.exception?.description || '求值异常');
      }
      return r.result?.result?.value;
    };

    await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/main.html` });
    let booted = false;
    for (let i = 0; i < 120; i += 1) {
      await sleep(250);
      try {
        booted = await evaluate('typeof renderShareCard === "function" && typeof loadCoverViaProxy === "function"');
        if (booted) break;
      } catch (_) {}
    }
    check(booted, 'main.js 加载且 loadCoverViaProxy 已定义');
    if (!booted) throw new Error('页面未完成初始化');

    /* ---- 前提验证：直连封面会污染画布 ---- */
    const directTest = await evaluate(`(async () => {
      const img = new Image();
      const p = new Promise(r => { img.onload=()=>r('ok'); img.onerror=()=>r('err'); setTimeout(()=>r('timeout'),15000); });
      img.src = ${JSON.stringify(REAL_COVER)};
      const load = await p;
      if (load !== 'ok') return { load };
      try {
        const c = document.createElement('canvas'); c.width=8; c.height=8;
        c.getContext('2d').drawImage(img,0,0,8,8);
        c.toDataURL('image/png');
        return { load, exportable: true };
      } catch (e) {
        return { load, exportable: false, err: String(e.name) };
      }
    })()`);
    check(directTest.load === 'ok', '直连封面能加载（前提成立）', JSON.stringify(directTest));
    check(directTest.exportable === false && directTest.err === 'SecurityError',
      '直连封面确实污染画布 → 导出 SecurityError', JSON.stringify(directTest));

    /* ---- 核心验证：loadCoverViaProxy 取回可用封面 ---- */
    const proxyTest = await evaluate(`(async () => {
      const t0 = performance.now();
      const img = await loadCoverViaProxy(${JSON.stringify(REAL_COVER)});
      const ms = Math.round(performance.now() - t0);
      if (!img) return { ok: false, ms };
      const out = { ok: true, ms, w: img.naturalWidth, h: img.naturalHeight };
      /* 关键：把它画进 1080 画布并导出，验证不污染 */
      try {
        const c = document.createElement('canvas'); c.width=1080; c.height=1080;
        const ctx = c.getContext('2d');
        ctx.drawImage(img,0,0,1080,1080);
        const d = ctx.getImageData(0,0,1080,1080).data;
        /* 采样几个点，确认真是图像内容不是空白 */
        const px=(x,y)=>{const i=(y*1080+x)*4;return [d[i],d[i+1],d[i+2]]};
        out.samples = [px(540,540), px(100,100), px(980,980)];
        const uniq = new Set();
        for (let i=0;i<d.length;i+=4*499) uniq.add(d[i]+','+d[i+1]+','+d[i+2]);
        out.uniqueColors = uniq.size;
        const url = c.toDataURL('image/png');
        out.exported = url.startsWith('data:image/png');
        out.exportLen = url.length;
      } catch (e) {
        out.drawErr = String(e.name);
        out.exported = false;
      }
      return out;
    })()`);
    check(proxyTest.ok === true, 'loadCoverViaProxy 成功取回封面', JSON.stringify(proxyTest));
    check(proxyTest.w > 0 && proxyTest.h > 0,
      `代理封面尺寸有效（${proxyTest.w}x${proxyTest.h}）`);
    check(proxyTest.exported === true, '代理封面绘制后画布可正常导出（未被污染）',
      JSON.stringify(proxyTest));
    check(proxyTest.uniqueColors > 50,
      `画布上是真实图像内容（${proxyTest.uniqueColors} 种颜色）`,
      '颜色过少，可能是空白或错误页');
    check(!proxyTest.drawErr, '绘制过程无异常', proxyTest.drawErr || '');

    /* ---- 集成：真实渲染一张带封面的卡片 ---- */
    const cardTest = await evaluate(`(async () => {
      const SC = window.HarmoniaShareCards;
      const img = await loadCoverViaProxy(${JSON.stringify(REAL_COVER)});
      if (!img) return { err: '取图失败' };
      const c = document.createElement('canvas');
      c.width = 1080; c.height = 1440;
      const env = {
        width: 1080, height: 1440,
        song: { name: '夜航', artist: '陈默', album: '《深夜飞行日志》' },
        cover: img, coverUsable: true,
        lyricLines: ['把所有的灯都关掉', '让星星替你指路'],
        lyricProgress: 0.4,
        accent: [201, 75, 107],
        dateLabel: '2026年10月31日', plays: 12,
      };
      SC.renderLyricSignature(c.getContext('2d'), env);
      const url = c.toDataURL('image/png');
      return { exported: url.startsWith('data:image/png'), len: url.length };
    })()`);
    check(cardTest.exported === true,
      '整张分享卡（含真实封面）可导出 PNG',
      JSON.stringify(cardTest));

    check(pageErrors.length === 0, '无未捕获异常', pageErrors.slice(0, 3).join(' | '));
  } finally {
    try { ws?.close(); } catch (_) {}
    try { chrome.kill(); } catch (_) {}
    try { server.close(); } catch (_) {}
    await sleep(400);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {}
  }
  if (failed) { console.log(`\n${failed} 项失败`); process.exitCode = 1; }
  else console.log('\n封面跨域链路验证全部通过');
}

main().catch((e) => { console.error('验证失败：', e.message); process.exitCode = 1; });
