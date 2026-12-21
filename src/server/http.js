// Local web server: the OBS overlay, the performer panel, a live event stream
// (Server-Sent Events) and the control API (src/server/api.js).
//
// Every API call and the event stream need the access token (?token=... or the
// X-Token header). The pages themselves are static and carry no data.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { createApi, createEventHub, MAX_FIRMWARE } from './api.js';

export const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};
const MAX_BODY = 64 * 1024;
const MAX_MEDIA = 128 * 1024; // a camera picture and some sound
const MAX_SETTINGS = 5 * 1024 * 1024; // the settings hold the pictures of attachments and the overlay

export function startHttpServer({ app, tunnel, host, port, token, publicDir }) {
  const clients = new Set();
  const sse = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  const hub = createEventHub(app, (event, data) => {
    const line = sse(event, data);
    for (const res of clients) {
      // A page that falls behind skips camera pictures
      if (event !== 'webcam' || res.writableLength < 200_000) res.write(line);
    }
  });
  const handle = createApi({ app, tunnel });

  const authorized = (req, url) => {
    const given = url.searchParams.get('token') ?? req.headers['x-token'] ?? '';
    const a = Buffer.from(String(given));
    const b = Buffer.from(token);
    return a.length === b.length && timingSafeEqual(a, b);
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname === '/events') {
        if (!authorized(req, url)) return send(res, 401, { error: 'token' });
        res.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache',
          connection: 'keep-alive',
        });
        for (const [event, data] of hub.initial()) res.write(sse(event, data));
        clients.add(res);
        req.on('close', () => clients.delete(res));
        return;
      }

      if (url.pathname.startsWith('/api/')) {
        if (!authorized(req, url)) return send(res, 401, { error: 'token' });
        const path = url.pathname.slice(4);
        const body = path === '/firmware/upload' && req.method === 'POST'
          ? await readRaw(req, MAX_FIRMWARE)
          : await readBody(req, path.startsWith('/settings') ? MAX_SETTINGS : path === '/media' ? MAX_MEDIA : MAX_BODY);
        const result = await handle({ method: req.method, path, body });
        return send(res, result.status, result.body);
      }

      // Static files
      const path = url.pathname === '/' ? '/panel.html' : url.pathname;
      const file = normalize(join(publicDir, path));
      if (!file.startsWith(publicDir)) return send(res, 403, { error: 'forbidden' });
      const data = await readFile(file).catch(() => null);
      if (!data) return send(res, 404, { error: 'not found' });
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
      res.end(data);
    } catch (error) {
      send(res, 500, { error: error.message });
    }
  });

  server.listen(port, host);
  return { server };
}

async function readRaw(req, limit) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error('The file is too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readBody(req, limit) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error('body too large');
    chunks.push(chunk);
  }
  if (!chunks.length) return null;
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return null;
  }
}
