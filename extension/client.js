// The browser extension's version of public/client.js: the same functions, but
// the control room (host.js + worker.js) answers instead of a web server. The
// pages of the extension talk to it over a BroadcastChannel. Calls of fetch()
// to /api/... are answered the same way, so the pages need no changes.

const params = new URLSearchParams(location.hash.slice(1));
const ext = globalThis.browser ?? globalThis.chrome;
export const token = 'extension';
export const options = params;

const channel = new BroadcastChannel('ost');
const pageId = crypto.randomUUID();
const OVERLAY_TOKEN = 'ost.overlayToken';
const TIMEOUT_MS = 60000;

/** The address OBS loads the overlay from: the helper on this computer (npm run overlay). */
export function overlayUrl(site) {
  const port = localStorage.getItem('ost.helperPort') === '4750' ? 4750 : 4747;
  const url = new URL(`http://127.0.0.1:${port}/overlay.html`);
  const token = localStorage.getItem(OVERLAY_TOKEN) ?? '';
  url.hash = new URLSearchParams(site ? { token, site } : { token });
  return url.href;
}

export function overlayWindowUrl(site) {
  const url = new URL('overlay.html', location.href);
  if (site) url.hash = new URLSearchParams({ site });
  return url.href;
}

// ---- Requests --------------------------------------------------------------
let nextId = 1;
const pending = new Map();
channel.addEventListener('message', ({ data }) => {
  if (data?.kind !== 'response' || data.to !== pageId) return;
  const request = pending.get(data.id);
  if (!request) return;
  pending.delete(data.id);
  clearTimeout(request.timer);
  request.resolve({ status: data.status, body: data.body });
});

function request(method, path, body) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('The OST control room does not answer: open it with the extension button'));
    }, TIMEOUT_MS);
    pending.set(id, { resolve, timer });
    channel.postMessage({ kind: 'request', id, from: pageId, method, path, body });
  });
}

const realFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url, location.href);
  if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return realFetch(input, init);
  let body = init.body;
  if (body instanceof Blob) body = new Uint8Array(await body.arrayBuffer());
  else if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = null; }
  }
  const result = await request(init.method ?? 'GET', url.pathname.slice(4), body ?? null);
  return new Response(JSON.stringify(result.body ?? {}), { status: result.status, headers: { 'content-type': 'application/json' } });
};

export async function post(action, body) {
  const result = await request('POST', `/${action}`, body ?? null);
  if (result.status >= 400) throw new Error(result.body?.error ?? `HTTP ${result.status}`);
  return result.body;
}

// ---- Live events -------------------------------------------------------------
let hostSeen = 0;
export function connect(handlers) {
  let online = false;
  channel.addEventListener('message', ({ data }) => {
    if (data?.kind === 'alive') {
      hostSeen = Date.now();
      if (!online) {
        online = true;
        channel.postMessage({ kind: 'hello', from: pageId });
      }
      return;
    }
    if (data?.kind !== 'event' || (data.to && data.to !== pageId)) return;
    handlers[data.event]?.(data.data);
  });
  setInterval(() => {
    if (online && Date.now() - hostSeen > 3500) {
      online = false;
      handlers.offline?.();
    }
  }, 1000);
  channel.postMessage({ kind: 'hello', from: pageId });
}

export function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// ---- Differences of the extension's pages --------------------------------------
const isControlRoom = location.pathname.endsWith('/panel.html');
const isOverlay = location.pathname.endsWith('/overlay.html');

function adjustPage() {
  // Settings open next to the control room, which must stay open
  if (isControlRoom) {
    document.addEventListener('click', (event) => {
      const link = event.target.closest?.('a[href^="settings.html"]');
      if (link) link.target = '_blank';
    }, true);
  }
  const back = document.getElementById('back');
  if (back) {
    back.textContent = '← Control room';
    back.onclick = (event) => {
      event.preventDefault();
      channel.postMessage({ kind: 'focus-host' });
      window.close();
    };
  }
  // The overlay window is captured in OBS: a green background for its Chroma Key filter
  if (isOverlay && !params.has('preview')) document.documentElement.style.background = document.body.style.background = '#00ff00';
  if (!isControlRoom && !isOverlay) watchHost();
}

/** Pages other than the control room say so when it is closed. */
function watchHost() {
  const banner = document.createElement('div');
  banner.setAttribute('role', 'alert');
  banner.style.cssText = 'position:fixed;inset:0 0 auto 0;z-index:9999;padding:10px 16px;background:#7f1d1d;color:#fff;font:600 15px system-ui;display:none;gap:12px;align-items:center;justify-content:center';
  banner.innerHTML = '<span>The OST control room is closed. Settings and the overlay need it.</span><button type="button">Open control room</button>';
  banner.querySelector('button').onclick = () => ext.tabs.create({ url: ext.runtime.getURL('public/panel.html') });
  document.body.append(banner);
  const started = Date.now();
  setInterval(() => {
    const gone = Date.now() - Math.max(hostSeen, started) > 3500;
    banner.style.display = gone ? 'flex' : 'none';
  }, 1000);
  channel.addEventListener('message', ({ data }) => { if (data?.kind === 'alive') hostSeen = Date.now(); });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', adjustPage);
else adjustPage();
