// Local web server: the OBS overlay, the performer panel, a live event stream
// (Server-Sent Events) and the control API.
//
// Every API call and the event stream need the access token (?token=... or the
// X-Token header). The pages themselves are static and carry no data.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { motionRange, orientDepth } from '../ossm/link.js';
import { t } from '../i18n.js';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};
const MOTION_INTERVAL_MS = 33; // ~30 fps for the overlay's stroke bar
const MAX_BODY = 64 * 1024;
// A firmware update image is about 1.6 MB; the machine's slots hold 1.9 MB
const MAX_FIRMWARE = 4 * 1024 * 1024;

export function startHttpServer({ tunnel, host, port, token, publicDir, engine, link, firmware, onTip, onCode, onLanguage, getSettings, saveSettings, machineCode, onChangeCode }) {
  const clients = new Set();
  let lastMotion = null;
  let lastMotionSent = 0;

  const broadcast = (event, data) => {
    const line = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of clients) res.write(line);
  };

  let pending = false;
  const sendSnapshot = () => {
    if (pending) return;
    pending = true;
    setTimeout(() => {
      pending = false;
      broadcast('snapshot', engine.snapshot());
    }, 100);
  };
  engine.on('change', sendSnapshot);
  link.on('change', sendSnapshot);
  engine.on('tip', (tip) => broadcast('tip', tip));
  let firmwarePending = false;
  firmware?.on('change', () => {
    if (firmwarePending) return;
    firmwarePending = true;
    setTimeout(() => {
      firmwarePending = false;
      broadcast('firmware', firmware.status());
    }, 100);
  });
  const log = (level, message) => broadcast('log', { level, message, at: Date.now() });
  engine.on('log', log);
  link.on('log', log);
  firmware?.on('log', log);

  link.on('motion', (m) => {
    lastMotion = m;
    const now = Date.now();
    if (now - lastMotionSent < MOTION_INTERVAL_MS) return;
    lastMotionSent = now;
    broadcast('motion', motionData(m, motionRange(link.info), engine.reverseDepth));
  });
  link.on('disconnected', () => { lastMotion = null; });
  // Keep-alive for proxies and to notice closed connections
  setInterval(() => broadcast('ping', Date.now()), 15000).unref();

  const authorized = (req, url) => {
    const given = url.searchParams.get('token') ?? req.headers['x-token'] ?? '';
    const a = Buffer.from(String(given));
    const b = Buffer.from(token);
    return a.length === b.length && timingSafeEqual(a, b);
  };

  const actions = {
    'tunnel-start': () => tunnel.start(),
    'tunnel-stop': () => tunnel.stop(),
    pause: () => engine.pause(),
    stop: () => engine.stop(),
    start: () => engine.start(),
    resume: () => engine.resume(),
    skip: () => engine.skipCurrent(),
    'clear-queue': () => engine.clearQueue(),
    'reset-goals': () => engine.resetGoals(),
    'depth-preview': (body) => engine.previewDepth(body ?? {}),
    tip: (body) => onTip(body),
    'control-approve': (body) => engine.remote.approve(body?.id),
    'control-refuse': (body) => engine.remote.refuse(body?.id),
    'control-revoke': (body) => engine.remote.revoke(body?.id),
    code: (body) => onCode(body?.code),
    language: (body) => onLanguage(body?.language),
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
        res.write(`event: snapshot\ndata: ${JSON.stringify(engine.snapshot())}\n\n`);
        if (lastMotion && link.info.status?.homing === 'homed') {
          res.write(`event: motion\ndata: ${JSON.stringify(motionData(lastMotion, motionRange(link.info), engine.reverseDepth))}\n\n`);
        }
        clients.add(res);
        req.on('close', () => clients.delete(res));
        return;
      }

      if (url.pathname === '/api/tunnel') {
        if (!authorized(req, url)) return send(res, 401, { error: 'token' });
        return send(res, 200, tunnel.status());
      }

      if (url.pathname === '/api/settings') {
        if (!authorized(req, url)) return send(res, 401, { error: 'token' });
        if (req.method === 'GET') return send(res, 200, getSettings());
        if (req.method !== 'POST') return send(res, 405, { error: 'GET or POST' });
        const result = await saveSettings(await readBody(req));
        return send(res, result.errors.length ? 422 : 200, result);
      }

      // GET: the code this app uses and whether it can change it; POST { code }: change it on the OSSM
      if (url.pathname === '/api/machine-code' && machineCode) {
        if (!authorized(req, url)) return send(res, 401, { error: 'token' });
        if (req.method === 'GET') return send(res, 200, machineCode());
        if (req.method !== 'POST') return send(res, 405, { error: 'GET or POST' });
        const error = await onChangeCode((await readBody(req))?.code);
        return send(res, error ? 409 : 200, error ? { error, ...machineCode() } : { ok: true, ...machineCode() });
      }

      if (url.pathname.startsWith('/api/firmware') && firmware) {
        if (!authorized(req, url)) return send(res, 401, { error: 'token' });
        return await firmwareApi(req, res, url.pathname.slice('/api/firmware'.length), firmware);
      }

      if (url.pathname.startsWith('/api/')) {
        if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
        if (!authorized(req, url)) return send(res, 401, { error: 'token' });
        const action = actions[url.pathname.slice(5)];
        if (!action) return send(res, 404, { error: 'unknown action' });
        const body = await readBody(req);
        const error = action(body);
        // Actions return English error texts: the panel gets them in the server language
        return send(res, error ? 409 : 200, error ? { error: t(error) } : { ok: true });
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
  return { server, lastMotion: () => lastMotion };
}

function motionData(motion, range, reversed) {
  const railPosition = range ? (motion.position - range.minPosition) / (range.maxPosition - range.minPosition) : 0;
  return {
    position: range ? orientDepth(railPosition, reversed) : 0,
    positionMm: motion.position,
    targetMm: motion.target,
    velocityMmS: motion.velocity,
    phase: motion.phase,
  };
}

/**
 * GET /api/firmware: what runs and the update's progress
 * POST /api/firmware/check: looks up the latest release
 * POST /api/firmware/install: installs the latest release (runs on, see GET)
 * POST /api/firmware/upload: installs the image in the body (application/octet-stream)
 */
async function firmwareApi(req, res, action, firmware) {
  if (action === '' && req.method === 'GET') return send(res, 200, firmware.status());
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
  // Errors are already translated (ossm/firmware.js)
  const started = (promise) => {
    promise.catch(() => {}); // reported in the status
    send(res, 202, firmware.status());
  };
  try {
    if (action === '/check') return send(res, 200, await firmware.check());
    if (action === '/install') return started(firmware.installLatest());
    if (action === '/upload') {
      const image = await readRaw(req, MAX_FIRMWARE);
      firmware.checkImage(image);
      return started(firmware.install(image));
    }
    return send(res, 404, { error: 'unknown action' });
  } catch (error) {
    return send(res, 409, { error: error.message, ...firmware.status() });
  }
}

async function readRaw(req, limit) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error(t('The file is too large'));
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Error('body too large');
    chunks.push(chunk);
  }
  if (!chunks.length) return null;
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return null;
  }
}
