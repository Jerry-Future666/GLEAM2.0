#!/usr/bin/env node
/*
 * GLEAM - local preview server (zero dependency).
 *
 * Why this file exists:
 *   - No npm install, no build step, no framework. Works on a bare Node runtime.
 *   - Supports HTTP Range requests, which iPhone Safari / desktop browsers
 *     REQUIRE in order to play, seek and scrub <video> and <audio>.
 *   - Binds to :: (dual stack) by default so BOTH http://localhost/ and
 *     http://127.0.0.1/ work, and an iPhone on the same Wi-Fi can open the
 *     site and test real touch behaviour.
 *
 *     Why dual stack matters: on Windows, `localhost` resolves to ::1 (IPv6)
 *     FIRST and only then to 127.0.0.1. A server bound to 0.0.0.0 listens on
 *     IPv4 only, so browsers that do not fall back to IPv4 see a connection
 *     failure at http://localhost:4173/ — even though 127.0.0.1 works.
 *
 * Usage:
 *   node tools/serve.mjs
 *   node tools/serve.mjs --port 5000
 *   node tools/serve.mjs --host 127.0.0.1      (local only, no LAN access)
 *   node tools/serve.mjs --root .              (default: project root)
 *
 * Options:
 *   --port <n>   TCP port (default 4173, or env PORT)
 *   --host <ip>  Bind address (default :: dual stack, or env HOST)
 *   --root <dir> Directory to serve (default: project root)
 *   --quiet      Do not log every request
 *   --allow-docs Serve project documents over the LAN too (see LAN guard)
 */

import { createServer } from 'node:http';
import { createReadStream, promises as fs } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const PROJECT_ROOT = resolve(HERE, '..');

/* ------------------------------------------------------------------ config */

const argv = process.argv.slice(2);

function argValue(flag, fallback) {
  const i = argv.indexOf(flag);
  return i !== -1 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback;
}

const PORT = Number(argValue('--port', process.env.PORT || 4173));

/* 默认绑双栈地址 :: —— 同时接受 IPv6 与 IPv4 连接。
   为什么不用 0.0.0.0：Windows 上 `localhost` **先解析到 ::1**，
   而 0.0.0.0 只监听 IPv4，于是浏览器打开 http://localhost:4173/ 会连不上
   （127.0.0.1 却正常）。双栈让两种写法都能通。
   万一本机关了 IPv6、绑不上 ::，boot() 会自动退回 IPv4 的 0.0.0.0。 */
const ANY_HOST = '::';
const ANY_HOST_V4 = '0.0.0.0';
const HOST = argValue('--host', process.env.HOST || ANY_HOST);
const ROOT = resolve(PROJECT_ROOT, argValue('--root', '.'));
const QUIET = argv.includes('--quiet');

/* 「监听所有网卡」的几种写法：都应当视为开放给局域网（并打印手机地址） */
function isAnyHost(host) {
  return host === ANY_HOST || host === ANY_HOST_V4 || host === '0:0:0:0:0:0:0:0';
}

if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  console.error(`[gleam] Invalid port: ${PORT}`);
  process.exit(1);
}

/* ------------------------------------------------------------------- mime  */

const MIME = {
  '.html': 'text/html',
  '.htm': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.xml': 'application/xml',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.vtt': 'text/vtt',
  '.pdf': 'application/pdf',
  '.zip': 'application/zip'
};

const TEXT_EXT = new Set([
  '.html', '.htm', '.css', '.js', '.mjs', '.json', '.webmanifest',
  '.xml', '.txt', '.md', '.svg', '.vtt'
]);

/* ------------------------------------------------------------------- guard  */
/*
 * LAN guard.
 *
 * The server's root is the whole project directory, which also holds
 * PROJECT_STATE.md, docs/, tools/ and draft Markdown. That is fine on
 * localhost, but the moment the port is opened on the LAN (so an iPhone can
 * test the site) anyone on the same network could read those files too —
 * including all internal project notes and pending-decision records.
 *
 * So: for any request that does NOT come from the loopback interface, the
 * project's own documents are answered with 404 (not 403 — a 404 does not
 * reveal that the file exists). Only the website itself is served.
 *
 * The site only ever needs .html, .css, .js, .json (search index), images,
 * fonts and media — none of which are blocked below.
 *
 * Deliberately disable with --allow-docs if you want to read the docs from
 * your phone.
 */

const ALLOW_DOCS = argv.includes('--allow-docs');

const LOCAL_ONLY_PATH = [
  /(^|\/)\./,                    // dotfiles / dot-dirs: .git, .agents, .gitignore, .nojekyll
  /\.md$/i,                      // every Markdown file: PROJECT_STATE, docs, drafts
  /\.(cmd|ps1|py|mjs|map)$/i     // launcher and tooling scripts
];

const LOCAL_ONLY_PREFIX = ['/docs/', '/tools/', '/content/legal/'];

/* 专栏正文是**网站内容**，不是项目文档：手机通过局域网验收正文页时必须能读到
   content/columns/<slug>.md。因此单独放行这一种路径；模板（_TEMPLATE.md）、
   项目状态、docs/ 与法务 Markdown 仍然一律拦截。 */
const PUBLIC_COLUMN_MD = /^\/content\/columns\/[a-z0-9][a-z0-9-]*\.md$/i;

function isLocalRequest(req) {
  const address = req.socket.remoteAddress || '';
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

function isLocalOnlyPath(pathname) {
  if (PUBLIC_COLUMN_MD.test(pathname)) return false;
  if (LOCAL_ONLY_PREFIX.some((prefix) => pathname.startsWith(prefix))) return true;
  return LOCAL_ONLY_PATH.some((pattern) => pattern.test(pathname));
}

/* ------------------------------------------------------------------ helpers */

async function statOrNull(p) {
  try {
    return await fs.stat(p);
  } catch {
    return null;
  }
}

/**
 * Map a URL path onto a real file inside ROOT, refusing anything that escapes.
 * Returns null when the path is malformed or outside the project.
 */
function resolveInsideRoot(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;

  const relative = normalize(decoded).replace(/^[/\\]+/, '');
  const full = resolve(ROOT, relative);
  if (full !== ROOT && !full.startsWith(ROOT + sep)) return null;
  return full;
}

function sendPlain(res, status, message, extraHeaders = {}) {
  const body = Buffer.from(`${message}\n`, 'utf8');
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

/**
 * Send a file. Honours a single-range "Range: bytes=..." request, which is what
 * Safari needs before it will play or seek media.
 */
async function sendFile(req, res, filePath, statusCode = 200) {
  const stat = await statOrNull(filePath);
  if (!stat || !stat.isFile()) {
    sendPlain(res, 404, '404 Not Found');
    return;
  }

  const ext = extname(filePath).toLowerCase();
  const contentType = (MIME[ext] || 'application/octet-stream') + (TEXT_EXT.has(ext) ? '; charset=utf-8' : '');

  const headers = {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store, must-revalidate',
    'Last-Modified': stat.mtime.toUTCString()
  };

  const rangeHeader = req.headers.range;
  const rangeMatch = rangeHeader ? /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim()) : null;

  if (rangeMatch && (rangeMatch[1] || rangeMatch[2])) {
    let start;
    let end;

    if (rangeMatch[1]) {
      start = Number(rangeMatch[1]);
      end = rangeMatch[2] ? Number(rangeMatch[2]) : stat.size - 1;
    } else {
      const suffixLength = Number(rangeMatch[2]);
      start = Math.max(0, stat.size - suffixLength);
      end = stat.size - 1;
    }

    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= stat.size) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
      res.end();
      return;
    }

    end = Math.min(end, stat.size - 1);
    headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
    headers['Content-Length'] = end - start + 1;
    res.writeHead(206, headers);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  headers['Content-Length'] = stat.size;
  res.writeHead(statusCode, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(filePath).pipe(res);
}

/* ------------------------------------------------------------------- server */

const server = createServer(async (req, res) => {
  const startedAt = Date.now();

  res.on('finish', () => {
    if (!QUIET) {
      const ms = Date.now() - startedAt;
      console.log(`  ${String(res.statusCode).padEnd(3)} ${req.method.padEnd(4)} ${req.url}  ${ms}ms`);
    }
  });

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendPlain(res, 405, '405 Method Not Allowed', { Allow: 'GET, HEAD' });
    return;
  }

  let parsed;
  try {
    parsed = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch {
    sendPlain(res, 400, '400 Bad Request');
    return;
  }

  /* LAN guard: project documents are local-only (see the guard section above).
     Answered with 404 rather than 403 so the response does not reveal that the
     file exists. */
  if (!ALLOW_DOCS && !isLocalRequest(req) && isLocalOnlyPath(parsed.pathname)) {
    sendPlain(res, 404, '404 Not Found');
    return;
  }

  const target = resolveInsideRoot(parsed.pathname);
  if (!target) {
    sendPlain(res, 403, '403 Forbidden');
    return;
  }

  const stat = await statOrNull(target);

  // Directory: require a trailing slash so relative links resolve correctly.
  if (stat && stat.isDirectory()) {
    if (!parsed.pathname.endsWith('/')) {
      res.writeHead(301, { Location: `${parsed.pathname}/${parsed.search}`, 'Cache-Control': 'no-store' });
      res.end();
      return;
    }
    await sendFile(req, res, join(target, 'index.html'));
    return;
  }

  if (stat && stat.isFile()) {
    await sendFile(req, res, target);
    return;
  }

  // Clean URL: "/works" -> "/works/" (served from works/index.html).
  const asDirectoryIndex = await statOrNull(join(target, 'index.html'));
  if (asDirectoryIndex && asDirectoryIndex.isFile()) {
    res.writeHead(301, { Location: `${parsed.pathname}/${parsed.search}`, 'Cache-Control': 'no-store' });
    res.end();
    return;
  }

  // Custom 404 page, if the project provides one.
  const notFoundPage = join(ROOT, '404.html');
  const notFoundStat = await statOrNull(notFoundPage);
  if (notFoundStat && notFoundStat.isFile()) {
    await sendFile(req, res, notFoundPage, 404);
    return;
  }

  sendPlain(res, 404, '404 Not Found');
});

/* -------------------------------------------------------------------- boot  */

function lanAddresses() {
  const found = [];
  const interfaces = networkInterfaces();
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries || []) {
      if (entry.family === 'IPv4' && !entry.internal) found.push(entry.address);
    }
  }
  return found;
}

function failToStart(error) {
  if (error.code === 'EADDRINUSE') {
    console.error(`\n[gleam] Port ${PORT} is already in use.`);
    console.error(`[gleam] Try: node tools/serve.mjs --port ${PORT + 1}\n`);
  } else {
    console.error('\n[gleam] Server error:', error.message, '\n');
  }
  process.exit(1);
}

function report(host) {
  const lan = lanAddresses();
  console.log('');
  console.log('  GLEAM - local preview');
  console.log('  ------------------------------------------------');
  console.log(`  root      : ${ROOT}`);
  console.log(`  desktop   : http://localhost:${PORT}/`);
  /* 明确再给一条 IPv4 写法：某些浏览器 / 代理对 localhost 的处理不一致，
     两条都印出来，遇到打不开时可以直接换一条试。 */
  console.log(`              http://127.0.0.1:${PORT}/`);
  if (isAnyHost(host) && lan.length) {
    for (const ip of lan) console.log(`  iphone    : http://${ip}:${PORT}/   (same Wi-Fi)`);
  } else if (!isAnyHost(host)) {
    console.log('  iphone    : disabled (--host is not 0.0.0.0 / ::)');
  }
  console.log(`  lan guard : ${ALLOW_DOCS
    ? 'OFF  (--allow-docs) project docs are reachable over the LAN'
    : 'ON   project docs answer 404 over the LAN'}`);
  console.log('  stop      : Ctrl + C');
  console.log('');
}

/* 监听（带 IPv6 不可用时的退路）
   --------------------------------------------------------------------------
   先试双栈 ::；若本机没有 IPv6（EAFNOSUPPORT / EADDRNOTAVAIL），
   自动退回 IPv4 的 0.0.0.0 —— 此时 http://localhost/ 能否打开取决于浏览器
   是否会回退到 IPv4，因此启动信息里额外补了一条 127.0.0.1 的写法。 */
function boot(host, allowFallback) {
  const onStartupError = (error) => {
    server.removeListener('error', onStartupError);
    if (allowFallback && (error.code === 'EAFNOSUPPORT' || error.code === 'EADDRNOTAVAIL')) {
      console.log(`[gleam] 本机无法绑定 ${host}（${error.code}），改用 IPv4 ${ANY_HOST_V4}`);
      boot(ANY_HOST_V4, false);
      return;
    }
    failToStart(error);
  };

  server.once('error', onStartupError);
  server.listen(PORT, host, () => {
    server.removeListener('error', onStartupError);
    /* 启动完成后的错误（例如运行中连接异常）走原来的出口 */
    server.on('error', failToStart);
    report(host);
  });
}

boot(HOST, HOST === ANY_HOST);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log('\n[gleam] preview stopped.');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 500).unref();
  });
}
