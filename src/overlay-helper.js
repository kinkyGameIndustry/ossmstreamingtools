// Optional OBS and viewer-link helper for the browser extension.
//
// OBS can not open a page of a browser extension, so this small server on this
// computer serves the overlay at http://127.0.0.1:4747/overlay.html. The
// viewer listener relays only private link operations to the extension.
//
//   node src/overlay-helper.js        (npm run overlay)

import { startRemoteServer } from './remote/server.js';
import { createTunnel } from './remote/tunnel.js';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { acceptUpgrade } from './server/ws-server.js';
import { TYPES } from './server/http.js';
import { sameText } from './lib/bytes.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = join(ROOT, 'public');
// Only the files the overlay needs
const FONT = /^\/fonts\/[a-z0-9-]+\.woff2$/;
const FILES = new Set(['/overlay-fonts.css', '/overlay.html', '/client.js', '/messages.js', '/overlay-amounts.js', '/overlay-layout.js', '/overlay-effects.js', '/overlay-sounds.js', '/obs-scenes.js', '/machine-view.js', '/ossm-rail.webp', '/ossm-housing.webp']);
const HOST = process.env.HOST ?? '127.0.0.1';
let port = Number(process.env.PORT ?? 4747);

let token = null; // the token of the extension that pushes, also needed by OBS
let pusher = null;
// Kept for an overlay that connects later, and what only passes through
const KEPT = ['snapshot', 'motion', 'toys', 'attachment', 'pictures'];
const PASSING = ['tip', 'ping', 'webcam', 'obs-scene'];
const latest = new Map(); // event -> data
const clients = new Set();

// Viewer traffic has a separate loopback listener. Only that listener can be tunnelled.
const requests = new Map();
let sequence = 0;
const unavailable = { status: 503, body: { error: 'Control room unavailable' } };
function forward(data) {
  if (!pusher || requests.size >= 64) return unavailable;
  const id = ++sequence;
  return new Promise(resolve => {
    const timer = setTimeout(() => { requests.delete(id); resolve(unavailable); }, 4000);
    requests.set(id, result => { clearTimeout(timer); resolve(result); });
    pusher.sendText(JSON.stringify(['viewer', { id, ...data }]));
  });
}
let viewerPort = Number(process.env.VIEWER_PORT ?? 4849);
const viewer = startRemoteServer({
  host: '127.0.0.1', port: viewerPort, pagePath: join(ROOT, 'public-remote', 'control.html'), forward,
});
let viewerError = '';
viewer.on('error', error => {
  if (error.code === 'EADDRINUSE' && viewerPort === 4849 && !process.env.VIEWER_PORT) {
    viewerPort = 4850;
    viewer.listen(viewerPort, '127.0.0.1');
    return;
  }
  viewerError = `Viewer port ${viewerPort} unavailable. Close the other OST server and restart the helper.`;
  notifyTunnel();
});
viewer.on('listening', () => notifyTunnel());
function notifyTunnel(message) {
  const status = tunnel.status();
  pusher?.sendText(JSON.stringify(['tunnel', { ...status, viewerPort, message: message || viewerError || status.message }]));
}
// Grants and approval checks live in the worker. The helper owns only the child process.
const tunnel = createTunnel(viewer, {
  remote: { settings: { publicUrl: `http://127.0.0.1:${viewerPort}` }, grants: new Map() },
  emit: () => notifyTunnel(),
});
function disconnect() {
  tunnel.stop();
  for (const resolve of requests.values()) resolve(unavailable);
  requests.clear();
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { disconnect(); process.exit(0); });

const sse = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
function broadcast(event, data) {
  if (KEPT.includes(event)) latest.set(event, data);
  const line = sse(event, data);
  for (const res of clients) res.write(line);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/events') {
    if (!token || !sameText(url.searchParams.get('token') ?? '', token)) {
      res.writeHead(token ? 401 : 503, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: token ? 'token' : 'The OST control room is not connected' }));
    }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
    for (const [event, data] of latest) res.write(sse(event, data));
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  // The overlay in OBS reports its scenes: the only thing a page here may send
  if (url.pathname === '/api/obs' && req.method === 'POST') {
    let status = token && sameText(String(req.headers['x-token'] ?? ''), token) ? 200 : 401;
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 64 * 1024) throw new Error('too large');
        chunks.push(chunk);
      }
      if (status === 200) pusher?.sendText(JSON.stringify(['obs', JSON.parse(Buffer.concat(chunks).toString('utf8'))]));
    } catch { status = 400; }
    res.writeHead(status, { 'content-type': 'application/json' });
    return res.end('{}');
  }
  const path = url.pathname === '/' ? '/overlay.html' : url.pathname;
  if (!FILES.has(path) && !FONT.test(path)) {
    res.writeHead(404);
    return res.end();
  }
  const data = await readFile(normalize(join(PUBLIC, path))).catch(() => null);
  if (!data) {
    res.writeHead(404);
    return res.end();
  }
  res.writeHead(200, { 'content-type': TYPES[extname(path)], 'cache-control': 'no-cache' });
  res.end(data);
});

server.on('upgrade', (req, socket) => {
  const url = new URL(req.url, 'http://localhost');
  // Only the browser extension may push: never a web site
  const origin = String(req.headers.origin ?? '');
  const given = url.searchParams.get('token') ?? '';
  if (url.pathname !== '/push' || !/^(chrome|moz)-extension:\/\//.test(origin) || given.length < 16) {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    return;
  }
  const connection = acceptUpgrade(req, socket, 5 * 1024 * 1024); // the pictures of the overlay come in one message
  if (!connection) return;
  if (pusher) disconnect();
  pusher?.close();
  pusher = connection;
  notifyTunnel();
  if (token !== given) {
    // Another extension install: overlays with the old URL must reconnect
    for (const res of clients) res.end();
    clients.clear();
    latest.clear();
  }
  token = given;
  console.log('Control room connected. OBS Browser source (1920 × 1080):');
  console.log(`  http://${HOST}:${port}/overlay.html#token=${token}`);
  connection.on('text', (text) => {
    try {
      const [event, data] = JSON.parse(text);
      if (pusher !== connection) return;
      if (event === 'viewer-result') {
        requests.get(data.id)?.(data.result);
        requests.delete(data.id);
      } else if (event === 'tunnel-start') notifyTunnel(viewerError || tunnel.start());
      else if (event === 'tunnel-stop') tunnel.stop();
      else if (KEPT.includes(event) || PASSING.includes(event)) broadcast(event, data);
    } catch {
      // not ours
    }
  });
  connection.on('close', () => {
    if (pusher !== connection) return;
    pusher = null;
    disconnect();
    console.log('Control room disconnected: the overlay waits for it.');
  });
  socket.on('error', () => {});
});

// Keep-alive for OBS
setInterval(() => broadcast('ping', Date.now()), 15000).unref();

server.on('error', error => {
  if (error.code !== 'EADDRINUSE' || port !== 4747 || process.env.PORT) throw error;
  port = 4750;
  server.listen(port, HOST);
});
server.on('listening', () => {
  console.log(`OST overlay helper on http://${HOST}:${port}`);
  console.log('Waiting for the control room of the browser extension… Keep this window open.');
});
server.listen(port, HOST);
