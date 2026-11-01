#!/usr/bin/env node
/**
 * 零依赖静态服务器（复制自 demos/liquid-glass-blur-tuning/serve.mjs，默认端口改为 8797）。
 *
 * 为什么需要它：index.html 用 type="module" 加载 cards.js，`file://` 协议下
 * ES module 会被 CORS 拦截，必须经 http 打开。
 *
 * 用法：
 *   node serve.mjs                 默认 http://127.0.0.1:8797
 *   node serve.mjs --port 9000
 *   node serve.mjs --open          启动后自动打开浏览器
 *
 * 只监听 127.0.0.1，只服务本目录。
 */

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)));
/* 允许访问的主项目目录：真实字体（css/fonts/*.woff2）的出处。
   index.html 里写的是 ../../css/fonts/...，浏览器会折叠掉 ..、实际请求 /css/fonts/...，
   不回落到主项目目录就会 403，字体加载失败 → canvas 落到系统回退字体。 */
const SHARED = resolve(ROOT, '..', '..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.md': 'text/markdown; charset=utf-8',
};

function parseArgs(argv) {
  const out = { port: 8797, open: false, host: '127.0.0.1' };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--open') out.open = true;
    else if (arg === '--port') out.port = Number(argv[++i]) || out.port;
    else if (arg === '--host') out.host = argv[++i] || out.host;
    else if (/^\d+$/.test(arg)) out.port = Number(arg);
  }
  return out;
}

/** 把 URL 路径解析为目录内的磁盘路径，并确认没有逃出 ROOT。 */
function safeResolve(urlPath) {
  const decoded = decodeURIComponent(urlPath.split('?')[0].split('#')[0]);
  const rel = normalize(decoded).replace(/^([/\\])+/, '');
  const full = join(ROOT, rel);
  if (full === ROOT || full.startsWith(ROOT + sep)) return full;
  return null;
}

/** Demo 目录找不到、但属于主项目 `css/` 或 `js/` 的资源（字体与生产模块）。 */
function resolveShared(urlPath) {
  const decoded = decodeURIComponent(urlPath.split('?')[0].split('#')[0]);
  const rel = normalize(decoded).replace(/^([/\\])+/, '');
  if (!/^(css|js)[/\\]/.test(rel)) return null;
  const full = join(SHARED, rel);
  if (!full.startsWith(SHARED + sep)) return null;
  return full;
}

const server = createServer(async (req, res) => {
  const raw = req.url || '/';
  let target = safeResolve(raw);
  if (!target) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('403 路径越界');
    return;
  }

  try {
    let info = await stat(target).catch(() => null);
    if (info?.isDirectory()) {
      target = join(target, 'index.html');
      info = await stat(target).catch(() => null);
    }
    /* 本目录未命中时回落到主项目的 css/ */
    if (!info?.isFile()) {
      const shared = resolveShared(raw);
      if (shared) {
        const sharedInfo = await stat(shared).catch(() => null);
        if (sharedInfo?.isFile()) {
          target = shared;
          info = sharedInfo;
        }
      }
    }
    if (!info?.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`404 未找到：${raw}`);
      console.log(`404 ${raw}`);
      return;
    }
    const body = await readFile(target);
    res.writeHead(200, {
      'Content-Type': MIME[extname(target).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
      'Content-Length': body.length,
    });
    res.end(body);
  } catch (error) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`500 ${error.message}`);
    console.error(`500 ${raw}`, error);
  }
});

const args = parseArgs(process.argv.slice(2));
server.listen(args.port, args.host, () => {
  const url = `http://${args.host}:${args.port}/`;
  console.log(`分享卡片方案实验室：${url}`);
  console.log('按 Ctrl+C 停止。');
  if (args.open) {
    const cmd = process.platform === 'win32' ? 'cmd' : (process.platform === 'darwin' ? 'open' : 'xdg-open');
    const cmdArgs = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
    try {
      spawn(cmd, cmdArgs, { detached: true, stdio: 'ignore' }).unref();
    } catch (error) {
      console.warn('自动打开浏览器失败，请手动访问上面的地址。', error.message);
    }
  }
});

process.on('SIGINT', () => {
  console.log('\n已停止。');
  server.close(() => process.exit(0));
});
