// The OST engine inside the browser: runs in a dedicated worker of the control
// room page (host.js), so its timers keep their pace when the tab is in the
// background. The same app as the Node version (src/app.js), with:
//   - the pages of the extension as clients, over a BroadcastChannel
//   - network requests through the control room page (extension permissions)
//   - tips from the cam site tabs, passed on by the control room page
//   - optionally the OBS overlay helper on this computer (npm run overlay)

import { viewerRelay } from '../src/engine/viewer-relay.js';
import { createApp } from '../src/app.js';
import { createApi, createEventHub } from '../src/server/api.js';

const channel = new BroadcastChannel('ost');
let helperPort = 4747;

// ---- Requests through the control room page -------------------------------
let nextId = 1;
const waiting = new Map();
function ask(message, transfer = []) {
  const id = nextId++;
  return {
    id,
    promise: new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject, onProgress: message.onProgress });
      delete message.onProgress;
      postMessage({ ...message, id }, transfer);
    }),
  };
}

globalThis.fetch = (input, init = {}) => {
  const { id, promise } = ask({ type: 'fetch', url: String(input), method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body, redirect: init.redirect });
  init.signal?.addEventListener('abort', () => {
    postMessage({ type: 'abort', id });
    const pending = waiting.get(id);
    waiting.delete(id);
    pending?.reject(new DOMException('aborted', 'AbortError'));
  });
  return promise.then(({ status, body }) => new Response(status === 204 ? null : body, { status }));
};

function upload(url, image, onProgress) {
  const copy = image.slice().buffer;
  return ask({ type: 'upload', url, body: copy, onProgress }, [copy]).promise;
}

// ---- The app ----------------------------------------------------------------
let app;
let api;
let hub;
let overlay = { socket: null, delay: 5000, token: '' };

let viewers;
let tunnelState;
const tunnel = {
  status: () => tunnelState ?? { running: false, local: true, message: 'Start OST Overlay.command (npm run overlay) for viewer links.' },
  start() {
    if (!tunnelState || overlay.socket?.readyState !== WebSocket.OPEN) return 'Start the OST overlay helper first.';
    if ([...app.engine.remote.grants.values()].some(g => g.secret && ['ready', 'active'].includes(g.status))) return 'End the open viewer turn first.';
    overlay.socket.send(JSON.stringify(['tunnel-start']));
  },
  stop() {
    viewers.disconnect();
    if (overlay.socket?.readyState === WebSocket.OPEN) overlay.socket.send(JSON.stringify(['tunnel-stop']));
  },
};
function sendOverlay(socket, event, data) {
  if (event === 'snapshot') data = { ...data, controls: [] };
  socket.send(JSON.stringify([event, data]));
}

function broadcast(event, data, to) {
  channel.postMessage({ kind: 'event', event, data, to });
  // The helper serves the OBS link: it only gets the camera when that is switched on
  if (event === 'webcam' && !app.engine.remote.settings.webcamObs) return;
  if (overlay.socket?.readyState === WebSocket.OPEN && event !== 'log') sendOverlay(overlay.socket, event, data);
}

function connectOverlay() {
  let socket;
  try {
    socket = new WebSocket(`ws://127.0.0.1:${helperPort}/push?token=${encodeURIComponent(overlay.token)}`);
  } catch {
    setTimeout(connectOverlay, overlay.delay);
    return;
  }
  overlay.socket = socket;
  socket.onopen = () => {
    postMessage({ type: 'helper-port', port: helperPort });
    overlay.delay = 5000;
    for (const [event, data] of hub.initial()) sendOverlay(socket, event, data);
    hub.log('info', 'OBS overlay helper connected');
  };
  socket.onmessage = ({ data }) => {
    if (socket !== overlay.socket) return;
    const [event, request] = JSON.parse(data);
    if (event === 'viewer') {
      const result = viewers.handle(request);
      socket.send(JSON.stringify(['viewer-result', { id: request.id, result }]));
    } else if (event === 'obs') app.obsReport(request);
    else if (event === 'tunnel') {
      if (tunnelState?.url && !request.url) viewers.disconnect();
      tunnelState = request;
      app.engine.remote.helperPort = request.viewerPort === 4850 ? 4850 : 4849;
      app.engine.remote.tunnelUrl = request.url || null;
      app.engine.emit('change');
    }
  };
  socket.onclose = () => {
    if (tunnelState) viewers.disconnect();
    tunnelState = null;
    if (overlay.socket === socket) overlay.socket = null;
    helperPort = helperPort === 4747 ? 4750 : 4747;
    setTimeout(connectOverlay, helperPort === 4750 ? 250 : overlay.delay);
  };
}

function start({ config, shows, overlayToken }) {
  const log = (level, message) => (level === 'error' ? console.error : console.log)(`[${level}] ${message}`);
  app = createApp({
    config,
    saveConfig: async () => postMessage({ type: 'save', config: JSON.parse(JSON.stringify(config)) }),
    shows,
    saveShows: async (data) => postMessage({ type: 'save-shows', shows: data }),
    log,
    upload,
    features: { viewerLinks: true, pageTips: true },
  });
  viewers = viewerRelay(app.engine, app.link);
  api = createApi({ app, tunnel });
  hub = createEventHub(app, broadcast);
  app.start();
  overlay.token = overlayToken;
  connectOverlay();
  setInterval(() => channel.postMessage({ kind: 'alive' }), 1000);
  channel.postMessage({ kind: 'alive' });
}

channel.onmessage = async ({ data: message }) => {
  if (!app) return;
  if (message?.kind === 'hello') {
    for (const [event, data] of hub.initial()) broadcast(event, data, message.from);
    return;
  }
  if (message?.kind !== 'request') return;
  let result;
  try {
    result = await api({ method: message.method, path: message.path, body: message.body });
  } catch (error) {
    result = { status: 500, body: { error: error.message } };
  }
  channel.postMessage({ kind: 'response', id: message.id, to: message.from, ...result });
};

onmessage = ({ data: message }) => {
  switch (message?.type) {
    case 'init':
      start(message);
      break;
    case 'reply': {
      const pending = waiting.get(message.id);
      if (!pending) return;
      if (message.progress !== undefined) return pending.onProgress?.(message.progress);
      waiting.delete(message.id);
      if (message.error) pending.reject(new Error(message.error));
      else pending.resolve(message.result);
      break;
    }
    case 'page': {
      const answer = message.tip ? app?.addPageTip(message.tip, message.tab) : app?.pageSeen(message.tab, message.report);
      postMessage({ type: 'page-answer', id: message.id, answer: answer ?? { reading: false, reason: 'starting' } });
      break;
    }
    case 'tab-gone':
      app?.pageGone(message.tab);
      break;
    case 'shutdown':
      app?.stop();
      break;
  }
};
