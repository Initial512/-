const http = require('node:http');
const { spawn } = require('node:child_process');

const projectRoot = process.cwd();
const expoPort = Number(process.env.EXPO_WEB_PORT || 8081);
const previewPort = Number(process.env.WEB_PREVIEW_PORT || 8082);
const expoCli = require.resolve('expo/bin/cli', { paths: [projectRoot] });
// 每次预览使用独立的 *.localhost 源：expo-sqlite 的 Web VFS 会独占同源 OPFS，
// 独立源能让旧标签页或并行预览不再互相锁死。
const sessionHost = () => `p${Math.random().toString(36).slice(2, 10)}.localhost`;
const previewHtml = () => `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>轻食记 · 手机预览</title>
  <style>
    * { box-sizing: border-box; }
    html, body { margin: 0; min-height: 100%; }
    body {
      min-height: 100dvh;
      display: grid;
      place-items: center;
      padding: 24px;
      background: #e9edf0;
    }
    .phone {
      width: min(390px, calc(100vw - 48px));
      height: min(844px, calc(100dvh - 48px));
      overflow: hidden;
      outline: 1px solid rgba(0, 0, 0, 0.12);
      border-radius: 28px;
      background: #fff;
      box-shadow: 0 20px 60px rgba(31, 41, 55, 0.18);
    }
    iframe { display: block; width: 100%; height: 100%; border: 0; background: #fff; }
    @media (max-width: 480px) {
      body { padding: 0; }
      .phone {
        width: min(390px, 100vw);
        height: min(844px, 100dvh);
        outline: 0;
        border-radius: 0;
        box-shadow: none;
      }
    }
  </style>
</head>
<body>
  <main class="phone" aria-label="轻食记手机预览">
    <iframe src="http://${sessionHost()}:${previewPort}/?app=1" title="轻食记" allow="camera"></iframe>
  </main>
</body>
</html>`;
const expo = spawn(process.execPath, [expoCli, 'start', '--web', '--port', String(expoPort), '--localhost'], {
  cwd: projectRoot,
  env: { ...process.env, EXPO_OFFLINE: '1' },
  stdio: 'inherit',
});

let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  preview.close();
  expo.kill('SIGINT');
  process.exitCode = code;
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
expo.on('exit', (code) => stop(code ?? 1));

function fromLocalPreview(req) {
  const host = req.headers.host?.toLowerCase();
  if (!host || !host.endsWith(`:${previewPort}`)) return false;
  const hostname = host.slice(0, host.lastIndexOf(':'));
  if (!/^(?:localhost|127\.0\.0\.1|p[a-z0-9]{1,8}\.localhost)$/.test(hostname)) return false;
  return !req.headers.origin || req.headers.origin === `http://${host}`;
}

const preview = http.createServer((req, res) => {
  if (!fromLocalPreview(req)) { res.writeHead(403); res.end(); return; }
  const url = new URL(req.url || '/', 'http://localhost');
  const host = req.headers.host || '';
  // 直接打开 /?app=1 时切到本次预览专属源，避免与旧标签页共用 OPFS。
  if (url.pathname === '/' && url.searchParams.get('app') === '1' && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) {
    res.writeHead(302, { Location: `http://${sessionHost()}:${previewPort}/?app=1` });
    res.end();
    return;
  }
  if (url.pathname === '/' && url.searchParams.get('app') !== '1') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(previewHtml());
    return;
  }
  const upstream = http.request({
    hostname: '127.0.0.1',
    port: expoPort,
    method: req.method,
    path: url.searchParams.get('app') === '1' ? '/' : req.url,
    headers: {
      ...req.headers,
      host: `localhost:${expoPort}`,
      // 独立预览源的 Origin 会被 Expo 的 CORS 检查拒绝；代理统一改写为开发服务器自身源。
      ...(req.headers.origin ? { origin: `http://localhost:${expoPort}` } : null),
    },
  }, (upstreamRes) => {
    res.writeHead(upstreamRes.statusCode || 502, upstreamRes.statusMessage, {
      ...upstreamRes.headers,
      'cross-origin-embedder-policy': 'credentialless',
      'cross-origin-opener-policy': 'same-origin',
    });
    upstreamRes.pipe(res);
  });
  upstream.on('error', (error) => {
    if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain' });
    res.end(`Expo preview upstream unavailable: ${error.message}`);
  });
  req.on('error', () => undefined);
  res.on('error', () => undefined);
  req.pipe(upstream);
});

preview.on('upgrade', (req, clientSocket, head) => {
  if (!fromLocalPreview(req)) { clientSocket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
  const upstream = http.request({
    hostname: '127.0.0.1',
    port: expoPort,
    method: req.method,
    path: req.url,
    headers: {
      ...req.headers,
      host: `localhost:${expoPort}`,
      ...(req.headers.origin ? { origin: `http://localhost:${expoPort}` } : null),
    },
  });
  clientSocket.on('error', () => upstream.destroy());
  upstream.on('upgrade', (res, upstreamSocket, upstreamHead) => {
    upstreamSocket.on('error', () => clientSocket.destroy());
    const rawHeaders = res.rawHeaders;
    let response = `HTTP/${res.httpVersion} ${res.statusCode} ${res.statusMessage}\r\n`;
    for (let i = 0; i < rawHeaders.length; i += 2) response += `${rawHeaders[i]}: ${rawHeaders[i + 1]}\r\n`;
    clientSocket.write(`${response}\r\n`);
    if (upstreamHead.length) clientSocket.write(upstreamHead);
    if (head.length) upstreamSocket.write(head);
    upstreamSocket.pipe(clientSocket);
    clientSocket.pipe(upstreamSocket);
  });
  upstream.on('error', () => clientSocket.destroy());
  upstream.end();
});
preview.on('clientError', (_error, socket) => {
  if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
});

preview.listen(previewPort, '127.0.0.1', () => {
  process.stdout.write(`Web preview: http://localhost:${previewPort}\n`);
});
