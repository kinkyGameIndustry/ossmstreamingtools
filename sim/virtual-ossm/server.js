// Virtual OSSM: the firmware core (WebAssembly) behind the firmware's
// encrypted WebSocket protocol, plus a page that shows the machine and lets
// you act as the M5 remote or break things (WiFi drop, frozen network,
// motor fault, restart).
//
// Follows ossm/crates/web-telemetry (protocol 2): handshake + ChaCha20-Poly1305,
// hello/motion/state/status, control with a 6 digit code that is kept across
// restarts and can be changed by the controller (firmware 2.2.0), one controller, 2 s heartbeat that stops the machine, max 3 clients,
// and firmware updates over WiFi (an image is checked like the firmware does,
// then the machine "restarts into it" and reports its version).
//
//   node sim/virtual-ossm/server.js
//   env: PORT=8090 HOST=127.0.0.1 OSSM_KEY=<43 chars> OSSM_CODE=<6 digits, fixed (can not be changed)>
//        OSSM_FIRST_CODE=<6 digits the machine starts with, else random; kept across restarts>
//        OSSM_ENGINE=auto|js OSSM_FIRMWARE_VERSION=2.1.0 OSSM_VARIANT=virtual

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { decodeKey } from '../../src/ossm/secure.js';
import { imageInfo, compareVersions, MIN_OTA_VERSION } from '../../src/ossm/firmware.js';
import { acceptUpgrade } from '../lib/ws-server.js';
import { serverHello, verify } from '../lib/secure-server.js';
import { serveI18n } from '../lib/i18n-files.js';
import { t } from '../../public/i18n.js';

const PORT = Number(process.env.PORT ?? 8090);
const HOST = process.env.HOST ?? '127.0.0.1';
const KEY_TEXT = process.env.OSSM_KEY ?? randomBytes(32).toString('base64url');
const KEY = decodeKey(KEY_TEXT);
if (!KEY) throw new Error('OSSM_KEY must be 43 base64url characters (32 bytes)');
const FIXED_CODE = process.env.OSSM_CODE ?? null;
// The code the machine starts with (so the app can connect right away); kept across restarts
const firstCode = process.env.OSSM_FIRST_CODE ?? null;
const ENGINE = process.env.OSSM_ENGINE ?? 'auto';

const UPDATE_INTERVAL_MS = 10;
const LIMITS = { minPosition: 10, maxPosition: 190, maxVelocity: 600, maxAcceleration: 30000, maxJerk: 2800000 };
const MAX_CLIENTS = 3;
const HEARTBEAT_TIMEOUT_MS = 2000;
const MAX_CODE_FAILURES = 3;
const STATE_CHECK_MS = 100;
const STATE_RESEND_MS = 1000;
const BOOT_MS = 2500;
// Like the firmware's two app slots of 0x1F0000 bytes
const FIRMWARE_CAPACITY = 0x1f0000;
const UPDATE_TOKEN_MS = 60000;

const firmware = {
  version: process.env.OSSM_FIRMWARE_VERSION ?? '2.1.0',
  variant: process.env.OSSM_VARIANT ?? 'virtual',
  // Reported for one run, after an update that did not start (like ota.rs)
  rolledBack: false,
  rollBackAtBoot: false,
  // Admin: the next update "crashes" and the machine goes back
  failNext: false,
  pending: null, // { token, size, sha256, expires }
};

// ---- Machine (worker) ----------------------------------------------------

const machine = {
  worker: null,
  booted: false,
  engineKind: null,
  commit: null,
  patterns: [],
  latest: null,
  bootedAt: Date.now(),
  code: null,
};

function bootMachine() {
  firmware.rolledBack = firmware.rollBackAtBoot;
  firmware.rollBackAtBoot = false;
  machine.booted = false;
  machine.latest = null;
  // Like the firmware's nvs record: made once, kept across restarts
  machine.code = FIXED_CODE ?? machine.code ?? firstCode ?? String(randomInt(0, 1_000_000)).padStart(6, '0');
  machine.bootedAt = Date.now();
  const worker = new Worker(new URL('./machine-worker.js', import.meta.url), {
    workerData: { intervalMs: UPDATE_INTERVAL_MS, limits: LIMITS, engine: ENGINE },
  });
  machine.worker = worker;
  worker.on('message', (m) => {
    if (worker !== machine.worker) return;
    if (m.type === 'boot') {
      machine.booted = true;
      machine.engineKind = m.engine;
      machine.commit = m.commit;
      machine.patterns = m.patterns;
      machine.manual = m.manual === true;
      log('info', m.commit ? 'machine started ({engine}, firmware {commit}), control code {code}' : 'machine started ({engine}), control code {code}',
        { engine: m.engine, commit: m.commit?.slice(0, 8), code: machine.code });
    } else if (m.type === 'tick') {
      machine.latest = m;
      for (const s of m.samples) onSample(s);
    } else if (m.type === 'log') log(m.level, m.message, m.params);
  });
  worker.on('error', (e) => log('error', 'machine crashed: {error}', { error: e.message }));
}

const command = (cmd, value) => machine.worker?.postMessage({ cmd, value });

async function restartMachine() {
  log('warn', 'machine restarts (new control code)');
  for (const s of [...sessions]) s.ws.kill();
  const old = machine.worker;
  machine.worker = null;
  machine.booted = false;
  await old?.terminate();
  setTimeout(bootMachine, BOOT_MS);
}

// ---- Network faults --------------------------------------------------------

const network = { downUntil: 0, frozenUntil: 0, latencyMs: 0 };
const networkDown = () => Date.now() < network.downUntil;
const networkFrozen = () => Date.now() < network.frozenUntil;

// A frozen network holds traffic (TCP keeps retrying) and delivers it afterwards
const held = [];
function later(fn) {
  if (networkFrozen()) held.push(fn);
  else if (network.latencyMs > 0) setTimeout(fn, network.latencyMs);
  else fn();
}
setInterval(() => {
  if (!networkFrozen() && held.length) for (const fn of held.splice(0)) fn();
}, 20);

// ---- WebSocket sessions -------------------------------------------------

const sessions = new Set();
let controller = null;
let nextId = 0;

function controlFor(session) {
  if (!controller) return 'free';
  return controller === session ? 'you' : 'other';
}

function send(session, message) {
  if (!session.crypto) return;
  const text = typeof message === 'string' ? message : JSON.stringify(message);
  // Encrypt now (counter order), deliver after the simulated latency
  const sealed = session.crypto.encrypt(text);
  later(() => session.ws.sendBinary(sealed));
}

// `why` is the log text, e.g. 'controlling client {id} disconnected, machine stopped'
function releaseControl(session, why) {
  if (controller !== session) return;
  controller = null;
  session.controlling = false;
  command('stop');
  log('warn', why, { id: session.id });
}

function onUpgrade(req, socket) {
  const path = new URL(req.url, 'http://x').pathname;
  if (path !== '/ws' || networkDown() || !machine.booted) {
    socket.destroy();
    return;
  }
  if (sessions.size >= MAX_CLIENTS) {
    socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    return;
  }
  const ws = acceptUpgrade(req, socket);
  if (!ws) return;

  const session = {
    id: nextId++, ws, crypto: null, failures: 0, controlling: false,
    lastMessage: Date.now(), lastState: null, lastStatus: null, stateAt: 0, statusAt: 0,
    address: req.socket.remoteAddress,
  };
  const hello = serverHello();
  ws.sendText(hello.message);
  const handshakeTimer = setTimeout(() => ws.close(1008), 10000);

  ws.on('text', async (text) => {
    if (session.crypto) return; // plain text is not accepted after the handshake
    clearTimeout(handshakeTimer);
    const crypto = verify(KEY, hello.salt, text);
    if (!crypto) {
      log('warn', 'client {id} does not know the access key', { id: session.id });
      await new Promise((r) => setTimeout(r, 1000));
      ws.sendText('{"type":"handshake","ok":false}');
      ws.close(4001);
      return;
    }
    session.crypto = crypto;
    sessions.add(session);
    send(session, helloMessage());
    log('info', 'client {id} connected ({address})', { id: session.id, address: session.address });
  });

  ws.on('binary', (bytes) => {
    if (!session.crypto) return;
    // Decrypt in order, handle after the simulated latency
    const text = session.crypto.decrypt(bytes);
    if (text === null) {
      ws.close(1008);
      return;
    }
    later(() => handleMessage(session, text));
  });

  ws.on('close', () => {
    clearTimeout(handshakeTimer);
    if (!sessions.delete(session)) return;
    releaseControl(session, 'controlling client {id} disconnected, machine stopped');
    log('info', 'client {id} disconnected', { id: session.id });
  });
}

function helloMessage() {
  return {
    type: 'hello', protocol: 2, rateHz: Math.round(1000 / UPDATE_INTERVAL_MS),
    minPosition: Number(process.env.OSSM_ADVERTISED_MIN_POSITION ?? LIMITS.minPosition),
    maxPosition: Number(process.env.OSSM_ADVERTISED_MAX_POSITION ?? LIMITS.maxPosition),
    maxVelocity: LIMITS.maxVelocity, maxAcceleration: LIMITS.maxAcceleration,
    control: true, ...(machine.manual ? { manual: true } : {}), ...(FIXED_CODE ? {} : { codeChange: true }), patterns: machine.patterns,
    firmware: { version: firmware.version, variant: firmware.variant, update: true, capacity: FIRMWARE_CAPACITY, rolledBack: firmware.rolledBack },
  };
}

async function handleMessage(session, text) {
  if (!sessions.has(session)) return;
  session.lastMessage = Date.now();
  let m;
  try {
    m = JSON.parse(text);
  } catch {
    return send(session, { type: 'error', message: 'unknown message' });
  }
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  switch (m.type) {
    case 'ping':
      return;
    case 'auth': {
      if (String(m.code) === machine.code) {
        if (!controller || controller === session) {
          controller = session;
          session.controlling = true;
          log('info', 'client {id} controls the machine', { id: session.id });
          return send(session, { type: 'auth', ok: true });
        }
        return send(session, { type: 'auth', ok: false, reason: 'busy' });
      }
      session.failures += 1;
      log('warn', 'wrong control code from client {id}', { id: session.id });
      await new Promise((r) => setTimeout(r, 1000));
      send(session, { type: 'auth', ok: false, reason: 'code' });
      if (session.failures >= MAX_CODE_FAILURES) session.ws.close(1008);
      return;
    }
    default:
      break;
  }
  if (!session.controlling) return send(session, { type: 'error', message: 'not in control' });
  switch (m.type) {
    case 'play':
      if (Number.isInteger(m.pattern) && m.pattern >= 0 && m.pattern < machine.patterns.length) command('play', m.pattern);
      else send(session, { type: 'error', message: 'unknown pattern' });
      return;
    case 'pause': return command('pause');
    case 'resume': return command('resume');
    case 'stop': return command('stop');
    case 'move':
      if (!machine.manual || num(m.position) === undefined) return send(session, { type: 'error', message: 'unknown message' });
      return command('move', m.position);
    case 'set':
      for (const key of ['speed', 'depth', 'stroke', 'sensation']) {
        if (num(m[key]) !== undefined) command(key, m[key]);
      }
      return;
    case 'code': {
      const reply = (ok, reason) => send(session, ok ? { type: 'code', ok: true } : { type: 'code', ok: false, reason });
      if (!/^\d{6}$/.test(String(m.code ?? ''))) return reply(false, 'invalid');
      if (['moving', 'stopping'].includes(machine.latest?.motor)) return reply(false, 'moving');
      if (FIXED_CODE) return reply(false, 'fixed');
      machine.code = String(m.code);
      log('info', 'control code changed by client {id}', { id: session.id });
      return reply(true);
    }
    case 'update': {
      const size = num(m.size);
      if (!Number.isInteger(size) || size < 1 || !/^[0-9a-f]{64}$/i.test(String(m.sha256))) {
        return send(session, { type: 'error', message: 'unknown message' });
      }
      if (size > FIRMWARE_CAPACITY) return send(session, { type: 'update', ok: false, reason: 'too_large' });
      if (machine.latest?.motor !== 'disabled') return send(session, { type: 'update', ok: false, reason: 'motor_on' });
      const token = randomBytes(16).toString('hex');
      firmware.pending = { token, size, sha256: m.sha256.toLowerCase(), expires: Date.now() + UPDATE_TOKEN_MS };
      log('info', 'firmware update of {size} bytes announced by client {id}', { size, id: session.id });
      return send(session, { type: 'update', ok: true, token });
    }
    default:
      return send(session, { type: 'error', message: 'unknown message' });
  }
}

function onSample(s) {
  const torque = machine.latest?.torque ?? 1;
  const message = JSON.stringify({
    type: 'motion', t: Math.round(s.t), phase: s.phase,
    position: round(s.position, 2), velocity: round(s.velocity, 1), acceleration: Math.round(s.acceleration),
    target: round(s.target, 2), torque: round(torque, 2),
  });
  for (const session of sessions) send(session, message);
  adminSample(s);
}

// Heartbeat, state and status, like the firmware's write loop
setInterval(() => {
  const l = machine.latest;
  for (const session of sessions) {
    // Also while the network is frozen: the machine keeps checking (the message waits)
    if (session.controlling && Date.now() - session.lastMessage > HEARTBEAT_TIMEOUT_MS) {
      releaseControl(session, 'controlling client {id} went quiet, machine stopped');
      send(session, { type: 'control', state: 'lost' });
    }
    if (!l) continue;
    const state = {
      type: 'state', engine: l.engine, pattern: l.pattern,
      depth: round(l.depth, 3), stroke: round(l.stroke, 3), speed: round(l.speed, 3), sensation: round(l.sensation, 3),
    };
    const stateKey = JSON.stringify(state);
    if (stateKey !== session.lastState || Date.now() - session.stateAt >= STATE_RESEND_MS) {
      send(session, stateKey);
      session.lastState = stateKey;
      session.stateAt = Date.now();
    }
    const status = {
      type: 'status', motor: l.motor, homing: l.homing, homingCount: l.homingCount, homingMs: l.homingMs,
      fault: l.fault, torque: round(l.torque, 2), uptime: Math.floor((Date.now() - machine.bootedAt) / 1000),
      clients: sessions.size, control: controlFor(session),
    };
    if (l.homing === 'homed') {
      // The range homing measured, as the firmware reports it (older builds: the configured one)
      status.minPosition = l.range?.[0] ?? LIMITS.minPosition;
      status.maxPosition = l.range?.[1] ?? LIMITS.maxPosition;
    }
    const statusKey = JSON.stringify({ ...status, uptime: 0, torque: 0 });
    if (statusKey !== session.lastStatus || Date.now() - session.statusAt >= STATE_RESEND_MS) {
      send(session, status);
      session.lastStatus = statusKey;
      session.statusAt = Date.now();
    }
  }
}, STATE_CHECK_MS);

// ---- Machine page (admin) ---------------------------------------------------

const admins = new Set();
let lastAdminSample = 0;
const logLines = [];

// Log lines keep their English template and values, so the machine page can
// show them in its own language: t(text, params).
function log(level, text, params) {
  const message = t(text, params, 'en');
  const entry = { level, message, text, params, at: Date.now() };
  logLines.unshift(entry);
  logLines.length = Math.min(logLines.length, 100);
  console.log(`[virtual-ossm] ${level}: ${message}`);
  broadcastAdmin('log', entry);
}

function broadcastAdmin(event, data) {
  const line = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of admins) res.write(line);
}

function adminSample(s) {
  const now = Date.now();
  if (now - lastAdminSample < 33) return;
  lastAdminSample = now;
  broadcastAdmin('sample', { t: s.t, position: s.position, velocity: s.velocity, acceleration: s.acceleration, target: s.target, phase: s.phase });
}

function adminSnapshot() {
  const l = machine.latest;
  return {
    booted: machine.booted, engineKind: machine.engineKind, commit: machine.commit, manual: machine.manual === true,
    key: KEY_TEXT, code: machine.code, url: `ws://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}/ws`,
    limits: LIMITS, patterns: machine.patterns,
    machine: l && { engine: l.engine, pattern: l.pattern, depth: l.depth, stroke: l.stroke, speed: l.speed, sensation: l.sensation,
      motor: l.motor, homing: l.homing, homingCount: l.homingCount, fault: l.fault },
    clients: [...sessions].map((s) => ({ id: s.id, address: s.address, controlling: s.controlling })),
    network: { down: networkDown(), frozen: networkFrozen(), latencyMs: network.latencyMs,
      downLeft: Math.max(0, Math.ceil((network.downUntil - Date.now()) / 1000)),
      frozenLeft: Math.max(0, Math.ceil((network.frozenUntil - Date.now()) / 1000)) },
    uptime: Math.floor((Date.now() - machine.bootedAt) / 1000),
  };
}
setInterval(() => broadcastAdmin('snapshot', adminSnapshot()), 250);

const ADMIN_ACTIONS = {
  // The M5 remote talks to the pattern engine directly (ESP-NOW), not through the WebSocket
  'remote-play': (b) => command('play', Number(b?.pattern ?? 0)),
  'remote-pause': () => command('pause'),
  'remote-resume': () => command('resume'),
  'remote-stop': () => command('stop'),
  'remote-set': (b) => { for (const k of ['speed', 'depth', 'stroke', 'sensation']) if (typeof b?.[k] === 'number') command(k, b[k]); },
  'wifi-drop': (b) => {
    network.downUntil = Date.now() + 1000 * Number(b?.seconds ?? 10);
    for (const s of [...sessions]) s.ws.kill();
    log('warn', 'WiFi down for {seconds}s', { seconds: b?.seconds ?? 10 });
  },
  freeze: (b) => {
    network.frozenUntil = Date.now() + 1000 * Number(b?.seconds ?? 5);
    log('warn', 'network frozen for {seconds}s (connections stay open, nothing gets through)', { seconds: b?.seconds ?? 5 });
  },
  latency: (b) => { network.latencyMs = Math.max(0, Math.min(2000, Number(b?.ms ?? 0))); log('info', 'latency {ms} ms', { ms: network.latencyMs }); },
  fault: (b) => { command('fault', Number(b?.code ?? 1)); log('error', 'motor fault injected'); },
  'update-fails': (b) => {
    firmware.failNext = b?.on !== false;
    log('warn', firmware.failNext ? 'the next firmware update will not start (the machine goes back)' : 'firmware updates work again');
  },
  restart: () => { restartMachine(); },
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const cors = { 'access-control-allow-origin': '*' };
  try {
    if (url.pathname === '/' || url.pathname === '/machine.html') {
      const html = await readFile(new URL('./machine.html', import.meta.url));
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
      return res.end(html);
    }
    if (await serveI18n(url.pathname, res)) return;
    if (url.pathname === '/update' && req.method === 'POST') return receiveUpdate(req, res, url);
    if (url.pathname === '/admin/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', ...cors });
      res.write(`event: snapshot\ndata: ${JSON.stringify(adminSnapshot())}\n\n`);
      for (const entry of [...logLines].reverse()) res.write(`event: log\ndata: ${JSON.stringify(entry)}\n\n`);
      admins.add(res);
      req.on('close', () => admins.delete(res));
      return;
    }
    if (url.pathname.startsWith('/admin/') && req.method === 'POST') {
      const action = ADMIN_ACTIONS[url.pathname.slice(7)];
      if (!action) { res.writeHead(404, cors); return res.end(); }
      let body = '';
      for await (const chunk of req) body += chunk;
      action(body ? JSON.parse(body) : null);
      res.writeHead(200, { 'content-type': 'application/json', ...cors });
      return res.end('{"ok":true}');
    }
    res.writeHead(404);
    res.end();
  } catch (error) {
    res.writeHead(500);
    res.end(String(error.message));
  }
});
server.on('upgrade', onUpgrade);
server.listen(PORT, HOST, () => {
  console.log(`[virtual-ossm] machine page http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}/  stream ws://…:${PORT}/ws`);
  console.log(`[virtual-ossm] access key ${KEY_TEXT}`);
});
bootMachine();

/** POST /update?token=...: like web-telemetry's receive_update and ota.rs. */
async function receiveUpdate(req, res, url) {
  const answer = (status, body) => {
    res.writeHead(status, { 'content-type': 'application/json', connection: 'close' });
    res.end(JSON.stringify(body));
  };
  const pending = firmware.pending;
  if (!pending || pending.token !== url.searchParams.get('token') || Date.now() > pending.expires) {
    firmware.pending = null;
    return answer(403, { ok: false, reason: 'token' });
  }
  firmware.pending = null;
  if (Number(req.headers['content-length']) !== pending.size) return answer(400, { ok: false, reason: 'size' });
  if (machine.latest?.motor !== 'disabled') return answer(409, { ok: false, reason: 'motor_on' });
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > pending.size) return answer(400, { ok: false, reason: 'size' });
    chunks.push(chunk);
  }
  const image = Buffer.concat(chunks);
  const info = imageInfo(image);
  if (!info) return answer(422, { ok: false, reason: 'not_firmware' });
  if (info.chip !== 9) return answer(422, { ok: false, reason: 'wrong_chip' });
  if (info.variant !== firmware.variant) return answer(422, { ok: false, reason: 'wrong_board' });
  if (compareVersions(info.version, MIN_OTA_VERSION) < 0) return answer(422, { ok: false, reason: 'too_old' });
  if (createHash('sha256').update(image).digest('hex') !== pending.sha256) return answer(400, { ok: false, reason: 'checksum' });
  answer(200, { ok: true });
  if (firmware.failNext) {
    firmware.failNext = false;
    firmware.rollBackAtBoot = true;
    log('error', 'firmware {version} did not start: going back to {previous}', { version: info.version, previous: firmware.version });
  } else {
    log('info', 'firmware updated to {version}, restarting', { version: info.version });
    firmware.version = info.version;
  }
  setTimeout(restartMachine, 300);
}

function round(v, digits) {
  const f = 10 ** digits;
  return Math.round(Number(v) * f) / f;
}
