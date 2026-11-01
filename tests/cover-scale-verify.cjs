'use strict';
/* 专辑图随播放状态缩放 —— 真实媒体事件端到端验证
 *
 * 为什么不用合成事件：本功能的全部风险都在「真实媒体事件与取地址空档的时序」上，
 * 合成事件恰好绕过那一层。这里用页面同源、内存生成的 WAV + 真实 play()/pause()/ended()
 * 驱动（形态沿用本仓库已被验证可行的 .playback-check.cjs；注意必须在 HTTP 下，
 * file:// 下 headless Chrome 报 "no supported sources"）。
 *
 * 用法：cd Harmonia; node tests/cover-scale-verify.cjs "<chrome.exe>" [cdpPort]
 *
 * 与 brief 的差异（仅此两处，均不改变其它检查的语义）：
 *  1) 新增 C1b / C1c / A7 三条额外检查（C1b 钉死「自然播完先 pause 后 ended 且 pause 时
 *     ended 已为 true」，C1c 钉死「播完窗口内封面一次都没缩」，A7 只记录 audioPlayerB 状态）。
 *  2) B2b 由断言改为记录性输出：实测 HeadlessChrome 154 在「重设 src + load()」时
 *     **不派发 pause**（只派发 emptied/loadstart），与 brief 的假设相反。这是 brief 排查表
 *     与用户指令明确授权的唯一放宽点；理由与诊断证据见 task-6-report.md。
 */
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CHROME = process.argv[2];
const PORT = Number(process.argv[3] || 9841);
const SRV_PORT = PORT + 100;
const ROOT = path.join(__dirname, '..');
const SHOTS = path.join(__dirname, 'shots');
const PAGE = 'http://127.0.0.1:' + SRV_PORT + '/main.html';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!CHROME) {
  console.error('用法：node tests/cover-scale-verify.cjs "<chrome.exe>" [cdpPort]');
  process.exit(2);
}

/* ── 内存生成 WAV（8-bit 无符号 PCM 单声道静音），避免往仓库里塞二进制样本 ── */
function makeWav(seconds, sampleRate = 8000) {
  const samples = Math.max(1, Math.round(seconds * sampleRate));
  const buf = Buffer.alloc(44 + samples, 128);   /* 8-bit 静音中值 = 128 */
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + samples, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24); buf.writeUInt32LE(sampleRate, 28);
  buf.writeUInt16LE(1, 32); buf.writeUInt16LE(8, 34);
  buf.write('data', 36); buf.writeUInt32LE(samples, 40);
  return buf;
}
const TONE_SHORT = makeWav(0.15);   /* 快速自然播完，用于 ended 路径 */
const TONE_LONG = makeWav(8);       /* 够长，不会在测试中途自己播完 */

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };

function startServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const u = decodeURIComponent(req.url.split('?')[0]);
      if (u === '/tone-short.wav' || u === '/tone-long.wav') {
        const body = u === '/tone-short.wav' ? TONE_SHORT : TONE_LONG;
        res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': body.length, 'Cache-Control': 'no-store' });
        res.end(body);
        return;
      }
      const p = u === '/' ? '/main.html' : u;
      const full = path.join(ROOT, path.normalize(p).replace(/^[\\/]+/, ''));
      if (!full.startsWith(ROOT) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.writeHead(404); res.end('nf'); return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream' });
      fs.createReadStream(full).pipe(res);
    });
    srv.listen(SRV_PORT, '127.0.0.1', () => resolve(srv));
  });
}

const getJSON = (url) => new Promise((res, rej) => {
  http.get(url, (r) => { let d = ''; r.on('data', (c) => (d += c)); r.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } }); }).on('error', rej);
});

const fails = [];
function check(name, ok, detail) {
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail === undefined ? '' : '  ' + JSON.stringify(detail)));
  if (!ok) fails.push(name);
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const srv = await startServer();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'coverscale-'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--no-first-run', '--no-default-browser-check', '--mute-audio',
    '--autoplay-policy=no-user-gesture-required', '--hide-scrollbars',
    '--window-size=1440,900', '--force-device-scale-factor=1',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, 'about:blank',
  ], { stdio: 'ignore' });

  let ws = null;
  try {
    for (let i = 0; i < 100; i++) { try { await getJSON('http://127.0.0.1:' + PORT + '/json/version'); break; } catch (_) { await sleep(250); } }
    const targets = await getJSON('http://127.0.0.1:' + PORT + '/json/list');
    ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });

    let id = 0; const pending = new Map();
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    });
    const send = (method, params) => new Promise((res) => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method, params: params || {} })); });
    const evalJs = async (expr) => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      const ex = r.result && r.result.exceptionDetails;
      if (ex) throw new Error('页面内异常: ' + String((ex.exception || {}).description || ex.text || '').slice(0, 400));
      return r.result.result.value;
    };
    const shot = async (file) => {
      const r = await send('Page.captureScreenshot', { format: 'png' });
      if (r.result && r.result.data) fs.writeFileSync(path.join(SHOTS, file), Buffer.from(r.result.data, 'base64'));
    };
    await send('Runtime.enable');
    await send('Page.enable');

    const cover = () => evalJs(`(() => {
      const c = document.querySelector('.album-cover');
      const t = getComputedStyle(c).transform;
      let scale = 1;
      if (t && t !== 'none') scale = Math.round(new DOMMatrixReadOnly(t).a * 1000) / 1000;
      return { compact: c.classList.contains('is-compact'), scale: scale };
    })()`);

    /* 每组检查前重新载入页面：把模块级状态（闸门 / 续播窗口 / 票据）一律清空。
       依赖「上一组留下的状态」会让检查相互耦合，一个失败连坐一片。
       localStorage 在同一浏览器会话里不会清，所以会把写 localStorage 的开关组放最后。 */
    const freshPage = async (tag) => {
      await send('Page.navigate', { url: PAGE });
      await sleep(7000);   /* 与本仓库既有脚本一致的首屏等待（含 splash） */
      const ok = await evalJs(`(() => {
        const c = document.querySelector('.album-cover');
        return { hasApi: !!(window.HarmoniaCoverScale && typeof window.HarmoniaCoverScale.init === 'function'),
                 hasCover: !!c,
                 compact: !!(c && c.classList.contains('is-compact')) };
      })()`);
      /* 把应用的自动接歌链路清空，避免它在检查中途自己调用 playSong 干扰观察。
         只动这几个可写变量，不碰任何函数。 */
      const neutral = await evalJs(`(() => {
        const out = {};
        try { currentPlayingId = null; out.id = 'ok'; } catch (e) { out.id = String(e.message); }
        try { if (Array.isArray(playlist)) { playlist.length = 0; out.playlist = 'ok'; } else { out.playlist = 'n/a'; } } catch (e) { out.playlist = String(e.message); }
        try { currentPlayMode = 'list'; out.mode = 'ok'; } catch (e) { out.mode = String(e.message); }
        return out;
      })()`);
      check(tag + ' 页面装配就绪（状态机已加载、封面存在、初始为大）',
        ok.hasApi && ok.hasCover && ok.compact === false, ok);
      check(tag + ' 应用侧不会自行接歌（自动接歌链路已置空）', neutral.id === 'ok', neutral);
    };

    const loadTone = (name, url) => evalJs(`(async () => {
      const el = ${name};
      el.src = ${JSON.stringify(url)};
      el.load();
      await new Promise((r) => { if (el.readyState >= 3) return r(); el.addEventListener('canplaythrough', r, { once: true }); setTimeout(r, 8000); });
      return el.readyState;
    })()`);
    const playEl = (name) => evalJs(`(async () => { await ${name}.play(); return { paused: ${name}.paused }; })()`);
    const pauseEl = (name) => evalJs(`(() => { ${name}.pause(); return { paused: ${name}.paused }; })()`);

    const startCollect = () => evalJs(`(() => {
      window.__tsEv = [];
      const c = document.querySelector('.album-cover');
      const rec = (e) => { if (e.propertyName === 'transform') window.__tsEv.push(e.type); };
      ['transitionrun', 'transitionstart', 'transitionend', 'transitioncancel'].forEach((t) => c.addEventListener(t, rec));
      return true;
    })()`);
    const readCollect = () => evalJs('window.__tsEv.slice()');

    /* ─────────── A 组：需求 1 / 2 / 4 / 5 + 渐变证据 + 交叉淡变 ─────────── */
    console.log('\n── A 组：需求 1 / 2 / 4 / 5 ──');
    await freshPage('A0');
    let s = await cover();
    check('A1 初始：大档，computed transform 为单位矩阵', s.compact === false && s.scale === 1, s);

    await evalJs('HarmoniaCoverScale.notifyPlayRequest()');
    await startCollect();
    await sleep(800);
    s = await cover();
    check('A2 需求 1：未播放时发起播放请求 → 缩到 0.8', s.compact === true && s.scale === 0.8, s);
    await shot('cover-compact.png');

    await loadTone('audioPlayer', '/tone-long.wav');
    await startCollect();
    await playEl('audioPlayer');
    await sleep(800);
    s = await cover();
    check('A3 需求 2：音频真的开始播放 → 回到 1.0', s.compact === false && s.scale === 1, s);
    const tsBig = await readCollect();
    check('A3b 放大是渐变而非瞬移（transform 的 run/start/end 都到齐）',
      tsBig.includes('transitionrun') && tsBig.includes('transitionstart')
      && (tsBig.includes('transitionend') || tsBig.includes('transitioncancel')), tsBig);
    await shot('cover-expanded.png');

    await startCollect();
    await pauseEl('audioPlayer');
    await sleep(800);
    s = await cover();
    check('A4 需求 4：用户暂停 → 缩到 0.8', s.compact === true && s.scale === 0.8, s);
    const tsSmall = await readCollect();
    check('A4b 缩小同样是渐变',
      tsSmall.includes('transitionrun') && (tsSmall.includes('transitionend') || tsSmall.includes('transitioncancel')), tsSmall);

    await playEl('audioPlayer');
    await sleep(800);
    s = await cover();
    check('A5 需求 5：恢复播放 → 回到 1.0', s.compact === false && s.scale === 1, s);

    await loadTone('audioPlayerB', '/tone-long.wav');
    await playEl('audioPlayerB');
    await pauseEl('audioPlayer');
    await sleep(500);
    s = await cover();
    check('A6 交叉淡变（B 在响、A 已暂停）→ 不缩小', s.compact === false, s);
    /* A7 可达性探针（只记录不断言）：交叉淡变结束后 audioPlayerB 会不会被留在
       ended === true。若会，cover-scale.js 的 anyEnded() 会跨元素聚合出「有元素已播完」，
       可能把 audioPlayer 上真实用户暂停误判成「自然播完」而吞掉（违反需求 4）。
       放在 pauseEl('audioPlayerB') 之前，观察的就是交叉淡变本身留下的状态。 */
    const bState = await evalJs('({ bPaused: audioPlayerB.paused, bEnded: audioPlayerB.ended, bSrc: !!audioPlayerB.src })');
    console.log('A7 可达性探针（只记录不断言）：audioPlayerB 淡变后状态 = ' + JSON.stringify(bState));
    await pauseEl('audioPlayerB');

    /* ─────────── B 组：需求 3（播放中切歌跨过换 src 空档） ─────────── */
    console.log('\n── B 组：需求 3 · 播放中切歌 ──');
    await freshPage('B0');
    await loadTone('audioPlayer', '/tone-long.wav');
    await playEl('audioPlayer');
    await sleep(500);
    s = await cover();
    check('B1 播放中：大档', s.compact === false, s);

    await evalJs(`(() => {
      window.__pauseFired = 0;
      window.__resetLog = [];
      ['pause', 'emptied', 'loadstart', 'playing', 'ended'].forEach((t) => audioPlayer.addEventListener(t,
        () => window.__resetLog.push(t + '(paused=' + audioPlayer.paused + ',ended=' + audioPlayer.ended + ')')));
      audioPlayer.addEventListener('pause', () => { window.__pauseFired++; });
      return true;
    })()`);
    await evalJs('HarmoniaCoverScale.notifyPlayRequest()');      /* playSong 同步前缀做的事 */
    await sleep(200);
    await evalJs('audioPlayer.src = "/tone-long.wav"; audioPlayer.load();');   /* 即 playSong 里那一步 */
    await sleep(500);
    s = await cover();
    const pauseFired = await evalJs('window.__pauseFired');
    check('B2 播放中切歌（真实重设 src）→ 尺寸不变，仍为大', s.compact === false, s);
    /* B2b —— brief 排查表与用户指令授权的**唯一**放宽点，改成记录性输出而不是断言。
       实测结论（HeadlessChrome 154，见 task-6-report.md 的诊断证据）：在
       「重设 src + load()」时浏览器**不派发 pause**，而是派发 emptied / loadstart 并把
       paused 静默置为 true；同一个 URL 与不同 URL 都一样。阳性对照（显式 pause()）
       证明监听器抓得到 pause，所以这不是假阴性。
       这不是产品缺陷：B2 已证明这条真实路径上封面全程保持大档（需求 3 成立）。
       闸门对「确实派发 pause 的路径」依然必要 —— main.js:13005 的 stHandoffToA 就是
       显式 audioPlayer.pause() 之后再换 src；自然播完的 pause→ended 见 C1b。 */
    const resetLog = await evalJs('window.__resetLog.slice()');
    console.log('B2b 记录性输出（不断言）：重设 src 实测 pause 派发次数 = ' + pauseFired
      + '，观察到的媒体事件 = ' + JSON.stringify(resetLog));

    await playEl('audioPlayer');
    await sleep(700);
    s = await cover();
    check('B3 新歌起播 → 仍为大（全程无「先缩再涨」）', s.compact === false, s);

    /* ─────────── C 组：需求 3（自然播完自动接歌）+ 续播窗口一次性 ─────────── */
    console.log('\n── C 组：需求 3 · 自然播完 ──');
    await freshPage('C0');
    await loadTone('audioPlayer', '/tone-short.wav');
    /* C 组记录器：把「自然播完窗口内封面到底有没有被加上 is-compact」以及
       「pause / ended 的真实派发顺序与那一刻的 ended 标志」钉成常驻事实。
       背景：实测发现浏览器自然播完时**先派发 pause 再派发 ended**，且派发 pause 时
       ended 已为 true —— 修复前「播完自动接下一首」这条最常见路径会先缩再涨。 */
    await evalJs(`(() => {
      window.__clsChanges = [];
      window.__order = [];
      const c = document.querySelector('.album-cover');
      window.__obs = new MutationObserver(() => {
        window.__clsChanges.push(c.classList.contains('is-compact') ? 'compact' : 'large');
      });
      window.__obs.observe(c, { attributes: true, attributeFilter: ['class'] });
      ['pause', 'ended'].forEach((t) => audioPlayer.addEventListener(t, () => window.__order.push(t + ':ended=' + audioPlayer.ended)));
      return true;
    })()`);
    await playEl('audioPlayer');
    await evalJs(`new Promise((r) => { if (audioPlayer.ended) return r(); audioPlayer.addEventListener('ended', r, { once: true }); setTimeout(r, 5000); })`);
    await sleep(300);
    const endInfo = await evalJs(`(() => { if (window.__obs) window.__obs.disconnect(); return { order: window.__order.slice(), cls: window.__clsChanges.slice() }; })()`);
    s = await cover();
    check('C1 自然播完（ended）→ 不缩小', s.compact === false, s);
    check('C1b 实测记录：自然播完时确实先派发 pause，且派发 pause 时 ended 已为 true',
      endInfo.order.length > 0 && endInfo.order[0] === 'pause:ended=true', endInfo.order);
    check('C1c 自然播完窗口内封面一次都没有被加上 is-compact（需求 3 在最常见路径上成立）',
      endInfo.cls.every((v) => v !== 'compact'), endInfo.cls);

    await evalJs('HarmoniaCoverScale.notifyPlayRequest()');      /* 自动接歌 */
    await sleep(200);
    s = await cover();
    check('C2 播完后自动接歌 → 保持大', s.compact === false, s);

    await evalJs('HarmoniaCoverScale.notifyPlayRequest()');      /* 续播窗口已被上一条消费 */
    await sleep(800);
    s = await cover();
    check('C3 续播窗口一次性：再次点歌 → 缩到 0.8（需求 1 未被 ended 永久吞掉）',
      s.compact === true && s.scale === 0.8, s);

    /* ─────────── D 组：取地址失败后的结算路径 ─────────── */
    console.log('\n── D 组：取地址失败结算 ──');
    await freshPage('D0');
    await loadTone('audioPlayer', '/tone-long.wav');
    await playEl('audioPlayer');
    await sleep(400);

    const ticket = await evalJs('HarmoniaCoverScale.notifyPlayRequest()');
    await evalJs('audioPlayer.pause()');                          /* 闸门内的 pause */
    await sleep(300);
    const during = await cover();
    const duringState = await evalJs('HarmoniaCoverScale.getState()');
    check('D1 闸门内的 pause（切歌换 src）→ 保持大', during.compact === false, during);
    check('D1b 闸门确实生效且在途票据存在', duringState.guardActive === true && duringState.pendingTicket === ticket, duringState);

    await evalJs(`HarmoniaCoverScale.notifyPlayRequestSettled(${ticket})`);   /* 取地址失败 → 结算 */
    await sleep(800);
    const after = await cover();
    const afterState = await evalJs('HarmoniaCoverScale.getState()');
    check('D2 结算且无人播放 → 收回小档', after.compact === true && after.scale === 0.8, after);
    check('D3 结算后票据清零、闸门解除（否则用户暂停时封面不缩）',
      afterState.pendingTicket === 0 && afterState.guardActive === false, afterState);

    /* ─────────── E 组：playSong 的真实接线（spy） ─────────── */
    console.log('\n── E 组：playSong 接线真实性 ──');
    await freshPage('E0');
    const e = await evalJs(`(() => {
      const calls = [];
      const orig = HarmoniaCoverScale.notifyPlayRequest;
      HarmoniaCoverScale.notifyPlayRequest = function () { calls.push('arm'); return orig.apply(this, arguments); };
      let threw = null;
      try {
        /* 不 await：只要同步前缀跑完就够。网络必然失败，后续异常与本检查无关。
           注意 playSong 在 main.js:13885 被包装过，但包装函数在第一个 await 之前
           同步调用原函数，所以这里仍然是同步可见的。
           promise 存到 window.__e2ePlaySongDone 供 E2 观察它最终进 finally 结算。 */
        window.__e2ePlaySongDone = Promise.resolve(
          playSong({ id: 'cover-e2e-' + Date.now(), name: 'e2e', artist: 'e2e', source: 'kugou' })
        ).catch(() => {});
      } catch (err) { threw = String(err && err.message); }
      HarmoniaCoverScale.notifyPlayRequest = orig;
      return { syncCalls: calls.length, threw: threw };
    })()`);
    check('E1 真实 playSong 同步调用了 notifyPlayRequest（接线不是摆设）',
      e.syncCalls === 1 && e.threw === null, e);

    /* E2 结算观测：D 组的「结算解除闸门」是手工调用 notifyPlayRequestSettled 验证的，
       真实浏览器里从未观测到 playSong 自己结算。若这条红，说明取地址失败后闸门会挂满
       20s，用户暂停封面不缩（违反需求 4）——不要放宽本检查。 */
    const settled = await evalJs(`(async () => {
      const t0 = performance.now();
      while (performance.now() - t0 < 35000) {
        const st = HarmoniaCoverScale.getState();
        if (st.pendingTicket === 0 && st.guardActive === false) return { ok: true, ms: Math.round(performance.now() - t0) };
        await new Promise((r) => setTimeout(r, 500));
      }
      const st = HarmoniaCoverScale.getState();
      return { ok: false, ms: Math.round(performance.now() - t0), pending: st.pendingTicket, guard: st.guardActive };
    })()`);
    check('E2 真实 playSong 失败后闸门被 finally 结算（票据清零 + 闸门解除）',
      settled.ok === true, settled);

    /* ─────────── F 组：设置开关（放最后：它会写 localStorage） ─────────── */
    console.log('\n── F 组：设置开关 ──');
    await freshPage('F0');
    const f = await evalJs(`(async () => {
      const c = document.querySelector('.album-cover');
      const toggle = document.getElementById('coverScaleToggle');
      const out = { toggleExists: !!toggle, initialChecked: toggle ? toggle.checked : null };
      HarmoniaCoverScale.notifyPlayRequest();
      out.onSmall = c.classList.contains('is-compact');
      HarmoniaCoverScale.setEnabled(false);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      out.offClass = c.classList.contains('is-compact');
      out.storedOff = localStorage.getItem('coverScaleEnabled');
      HarmoniaCoverScale.setEnabled(true);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      out.backSmall = c.classList.contains('is-compact');
      out.storedOn = localStorage.getItem('coverScaleEnabled');
      return out;
    })()`);
    check('F1 开关设置项存在且默认勾选', f.toggleExists === true && f.initialChecked === true, f);
    check('F2 关闭开关 → 恒为 scale(1)（无 is-compact）且已持久化',
      f.onSmall === true && f.offClass === false && f.storedOff === 'false', f);
    check('F3 重新开启 → 按当前状态恢复小档', f.backSmall === true && f.storedOn === 'true', f);

    console.log('\n图例：' + path.join(SHOTS, 'cover-compact.png') + ' / ' + path.join(SHOTS, 'cover-expanded.png'));
    console.log(fails.length ? '\nRESULT: FAIL → ' + fails.join(' | ') : '\nRESULT: ALL PASS');
  } catch (err) {
    console.error('ERROR: ' + (err && err.stack ? err.stack : err));
    fails.push('script-error');
  } finally {
    try { if (ws) ws.close(); } catch (_) {}
    try { chrome.kill(); } catch (_) {}
    try { srv.close(); } catch (_) {}
  }
  process.exit(fails.length ? 1 : 0);
})();
