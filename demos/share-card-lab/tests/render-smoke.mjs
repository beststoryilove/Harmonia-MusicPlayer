#!/usr/bin/env node
/**
 * 渲染冒烟：用无头 Chrome 把三套模板各画一遍，断言
 *   1) 无页面异常
 *   2) 画布非空白（采样像素方差 > 阈值，防止"画了但什么都没画出来"）
 *   3) 尺寸与模板声明一致
 *
 * 运行：node demos/share-card-lab/tests/render-smoke.mjs
 * 与 screenshot.mjs 的区别：那个是给人看的产物，这个是给 CI 的断言。
 *
 * 测的是真实模块 window.HarmoniaShareCards（由 index.html 以 <script> 引入），
 * 不是实验室里另写的副本 —— 否则测不到生产代码。
 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = 8798;
const DEBUG_PORT = 9457;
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

async function main() {
  const chromePath = findChrome();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-'));
  const server = spawn(process.execPath, ['serve.mjs', '--port', String(PORT)], {
    cwd: ROOT, stdio: 'ignore',
  });
  await sleep(800);
  const chrome = spawn(chromePath, [
    '--headless=new', '--no-first-run',
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${profile}`,
    '--window-size=1400,900', '--hide-scrollbars', 'about:blank',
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
        throw new Error(r.result.exceptionDetails.exception?.description || '求值异常');
      }
      return r.result?.result?.value;
    };

    await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/index.html` });
    let ready = false;
    for (let i = 0; i < 80; i += 1) {
      await sleep(250);
      try { ready = await evaluate('window.__labReady === true'); if (ready) break; } catch (_) {}
    }
    check(ready, '实验室页面就绪');
    if (!ready) throw new Error('页面未就绪');

    const results = await evaluate(`(async () => {
      /* 测的是真实模块（UMD 挂到 window.HarmoniaShareCards），不是实验室的副本 */
      const SC = window.HarmoniaShareCards;
      if (!SC) throw new Error('HarmoniaShareCards 未加载');
      const base = window.__labEnv;
      const out = [];
      for (const t of SC.TEMPLATES) {
        const c = document.createElement('canvas');
        c.width = t.width; c.height = t.height;
        const ctx = c.getContext('2d');
        /* env 的 width/height 必须按模板给，不能共用 —— 渲染器用它们做布局基准 */
        const env = Object.assign({}, base, { width: t.width, height: t.height });
        let err = null;
        try { t.render(ctx, env); } catch (e) { err = String(e && e.message || e); }
        // 采样网格统计亮度方差，判断是否真的画了东西
        const data = ctx.getImageData(0, 0, c.width, c.height).data;
        let n = 0, sum = 0, sumSq = 0;
        const step = Math.max(1, Math.floor(c.width / 64));
        for (let y = 0; y < c.height; y += step) {
          for (let x = 0; x < c.width; x += step) {
            const i = (y * c.width + x) * 4;
            const lum = 0.2126*data[i] + 0.7152*data[i+1] + 0.0722*data[i+2];
            sum += lum; sumSq += lum * lum; n++;
          }
        }
        const mean = sum / n;
        const variance = sumSq / n - mean * mean;
        out.push({ id: t.id, w: c.width, h: c.height, err, variance, mean });
      }
      return out;
    })()`);

    for (const r of results) {
      check(!r.err, `[${r.id}] 渲染无异常`, r.err || '');
      check(r.variance > 50, `[${r.id}] 画布非空白（方差 ${r.variance.toFixed(1)}）`,
        '方差过低，可能什么都没画');
    }
    check(results.length === 3, '三套模板都跑到', '实际 ' + results.length);
    check(pageErrors.length === 0, '无页面异常', pageErrors.slice(0, 3).join(' | '));

    /* 尺寸断言：渲染器可能改了 canvas 尺寸，必须与模板声明一致 */
    for (const r of results) {
      const tpl = results.find((x) => x.id === r.id);
      check(r.w === tpl.w && r.h === tpl.h, `[${r.id}] 尺寸自洽`);
    }

    /* ---------- 歌词签名模板的回归守卫 ----------
       曾出现两个渲染缺陷，这里防止改回去：
       1) 短文本（无歌词时的歌名兜底、"夜航"这类两字歌名）沿用 104px 只占左侧
          一小块，右侧大片留白，视觉严重失衡 → 现已按宽度自动放大字号
       2) 歌名兜底也套用「已唱/未唱」逐字填充 → 一半字莫名变暗，像渲染坏了
          → 现已仅在真歌词时启用填充 */
    const lyricGuards = await evaluate(`(async () => {
      const SC = window.HarmoniaShareCards;
      function render(opts) {
        const c = document.createElement('canvas');
        c.width = 1080; c.height = 1440;
        const ctx = c.getContext('2d');
        SC.renderLyricSignature(ctx, Object.assign({
          width: 1080, height: 1440,
          song: { name: '夜航', artist: '陈默', album: '' },
          cover: null, coverUsable: false,
          lyricProgress: 0.62, accent: [255, 45, 85],
          dateLabel: '2026年10月31日', plays: 0,
        }, opts));
        return c;
      }
      /* 量歌词块文字的实际范围。
         歌词块基线 blockTop ≈ H*0.44 - blockH/2 + lineH*0.78，
         字号最大 148px，所以扫描区间取 y ∈ [400, 1000] 足够覆盖，
         同时避开左上品牌（y≈128）与底部信息区（y > 1150）。 */
      function textExtent(c) {
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let minX = c.width, maxX = -1;
        for (let y = 400; y < 1000; y += 2) {
          for (let x = 0; x < c.width; x += 2) {
            const i = (y * c.width + x) * 4;
            if (d[i] > 200 && d[i + 1] > 200 && d[i + 2] > 200) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
            }
          }
        }
        return maxX < 0 ? null : { minX, maxX, span: maxX - minX };
      }
      /* 逐字填充判据：在**单行歌词**上比较左右两半的文字亮度。
         关键坑（逐个踩过）：
         1) 不能按整块比：两行歌词各自"左亮右暗"，整块取左右会互相抵消（假阴性）。
         2) 找行时用高阈值（>150）避免背景干扰；但**测量亮度时必须用低阈值**（>60）——
            暗的那一半亮度约 80，若沿用 >150 只统计到亮的一半，
            右半部分没有像素，差值会被算成 0（假阴性）。
         3) 扫描区间限定 y ∈ [400,1000]，避开左上品牌与底部信息区。 */
      function renderPixels(opts) {
        const c = document.createElement('canvas');
        c.width = 1080; c.height = 1440;
        SC.renderLyricSignature(c.getContext('2d'), Object.assign({
          width: 1080, height: 1440,
          song: { name: '夜航', artist: '陈默', album: '' },
          cover: null, coverUsable: false,
          lyricProgress: 0.62, accent: [255, 45, 85],
          dateLabel: '2026年10月31日', plays: 0,
        }, opts));
        return c.getContext('2d').getImageData(0, 0, 1080, 1440).data;
      }
      /* 只比歌词块区域（y 400~1000），排除底部信息区与颗粒噪点的干扰 */
      function diffInLyricArea(a, b) {
        let diff = 0, total = 0;
        for (let y = 400; y < 1000; y += 2) {
          for (let x = 0; x < 1080; x += 2) {
            const i = (y * 1080 + x) * 4;
            total++;
            if (Math.abs(a[i] - b[i]) > 24) diff++;
          }
        }
        return { diff, total, ratio: total ? diff / total : 0 };
      }

      const lyricLines = ['把所有的灯都关掉', '让星星替你指路'];
      const pEarly = renderPixels({ lyricLines, lyricProgress: 0.15 });
      const pLate = renderPixels({ lyricLines, lyricProgress: 0.85 });
      const fillDiff = diffInLyricArea(pEarly, pLate);

      /* 对照组：无歌词（歌名兜底），进度变化不应产生任何差异 */
      const fEarly = renderPixels({ lyricLines: [], lyricProgress: 0.15 });
      const fLate = renderPixels({ lyricLines: [], lyricProgress: 0.85 });
      const fallbackDiff = diffInLyricArea(fEarly, fLate);

      /* 短文本放大守卫：量两字与四字的文字跨度 */
      function textSpan(c) {
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let minX = c.width, maxX = -1;
        for (let y = 400; y < 1000; y += 2) {
          for (let x = 0; x < c.width; x += 2) {
            const i = (y * c.width + x) * 4;
            if (d[i] > 200 && d[i + 1] > 200 && d[i + 2] > 200) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
            }
          }
        }
        return maxX < 0 ? 0 : maxX - minX;
      }
      const shortC = document.createElement('canvas');
      shortC.width = 1080; shortC.height = 1440;
      SC.renderLyricSignature(shortC.getContext('2d'), {
        width: 1080, height: 1440,
        song: { name: '夜航', artist: '陈默', album: '' },
        cover: null, coverUsable: false, lyricLines: [],
        lyricProgress: 0.62, accent: [255, 45, 85],
        dateLabel: '2026年10月31日', plays: 0,
      });
      const shortSpan = textSpan(shortC);

      return {
        fillRatio: fillDiff.ratio,
        fillDiffPx: fillDiff.diff,
        fallbackDiffPx: fallbackDiff.diff,
        shortSpan,
      };
    })()`);

    /* 真歌词：不同进度必须产生明显不同的画面（否则说明填充没起作用） */
    check(lyricGuards.fillDiffPx >= 500,
      '真歌词逐字填充生效（进度 0.15 vs 0.85 差异 ' + lyricGuards.fillDiffPx + ' 像素）',
      '两图几乎相同，说明填充未生效');
    /* 歌名兜底：进度变化不应影响画面（填充应被禁用） */
    check(lyricGuards.fallbackDiffPx <= 60,
      '歌名兜底不受进度影响（差异 ' + lyricGuards.fallbackDiffPx + ' 像素，应接近 0）',
      '兜底仍在响应进度，说明填充未禁用');
    /* 两字歌名放大后跨度应明显大于未放大时的 208px */
    check(lyricGuards.shortSpan >= 250,
      '两字歌名已放大（跨度 ' + lyricGuards.shortSpan + 'px，未放大约 208px）',
      '看起来仍偏小，可能未走自动放大分支');
  } finally {
    try { ws?.close(); } catch (_) {}
    try { chrome.kill(); } catch (_) {}
    try { server.kill(); } catch (_) {}
    await sleep(400);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {}
  }
  if (failed) { console.log(`\n${failed} 项失败`); process.exitCode = 1; }
  else console.log('\n渲染冒烟全部通过');
}

main().catch((e) => { console.error('冒烟失败：', e.message); process.exitCode = 1; });
