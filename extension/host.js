// Makes the control room page (panel.html) the host of OST: it runs the engine
// in a worker (worker.js), stores the settings, passes tips from cam site tabs
// on and makes the network requests the worker needs. Only one control room
// hosts at a time; another one takes over when it closes.

const api = globalThis.browser ?? globalThis.chrome;
const DEFAULT_CONFIG_URL = new URL('./default-config.json', import.meta.url);
const OVERLAY_TOKEN = 'ost.overlayToken';

function overlayToken() {
  let token = localStorage.getItem(OVERLAY_TOKEN);
  if (!token) {
    const bytes = crypto.getRandomValues(new Uint8Array(18));
    token = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    localStorage.setItem(OVERLAY_TOKEN, token);
  }
  return token;
}

async function loadConfig() {
  const stored = (await api.storage.local.get('config')).config;
  if (stored) return stored;
  const config = await (await fetch(DEFAULT_CONFIG_URL)).json();
  await api.storage.local.set({ config });
  return config;
}

/**
 * Browsers only add content scripts to tabs opened after the extension was
 * (re)loaded. Add the tip reader to cam site tabs that are already open, so
 * they need no reload.
 */
async function injectOpenTabs() {
  if (!api.scripting?.executeScript) return;
  const script = api.runtime.getManifest().content_scripts?.[0];
  if (!script) return;
  let tabs = [];
  try {
    tabs = await api.tabs.query({ url: script.matches });
  } catch {
    return;
  }
  for (const tab of tabs) {
    api.scripting.executeScript({ target: { tabId: tab.id }, files: script.js }).catch(() => {
      // A tab that is still loading or is not a normal page: the manifest covers it
    });
  }
}

async function host() {
  const config = await loadConfig();
  const { shows } = await api.storage.local.get('shows');
  const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  const requests = new Map();
  let nextPage = 1;
  const pageAnswers = new Map();

  worker.onerror = (event) => console.error('OST worker failed', event.message);
  worker.onmessage = async ({ data: message }) => {
    const reply = (extra) => worker.postMessage({ type: 'reply', id: message.id, ...extra });
    switch (message.type) {
      case 'helper-port':
        localStorage.setItem('ost.helperPort', String(message.port));
        break;
      case 'save':
        await api.storage.local.set({ config: message.config });
        break;
      case 'save-shows':
        await api.storage.local.set({ shows: message.shows });
        break;
      case 'fetch': {
        const controller = new AbortController();
        requests.set(message.id, controller);
        try {
          const response = await fetch(message.url, { method: message.method, headers: message.headers, body: message.body, redirect: message.redirect, signal: controller.signal });
          const body = await response.arrayBuffer();
          reply({ result: { status: response.status, body } });
        } catch (error) {
          reply({ error: error.message });
        } finally {
          requests.delete(message.id);
        }
        break;
      }
      case 'abort':
        requests.get(message.id)?.abort();
        break;
      case 'upload': {
        // XHR for the upload progress; the OSSM answers with JSON
        const xhr = new XMLHttpRequest();
        xhr.open('POST', message.url);
        xhr.timeout = 10 * 60 * 1000;
        xhr.upload.onprogress = (e) => e.lengthComputable && reply({ progress: e.loaded / e.total });
        xhr.onload = () => reply({ result: { status: xhr.status, body: xhr.responseText } });
        xhr.onerror = () => reply({ error: 'The OSSM stopped receiving the firmware' });
        xhr.ontimeout = xhr.onerror;
        xhr.send(new Blob([message.body], { type: 'application/octet-stream' }));
        break;
      }
      case 'page-answer':
        pageAnswers.get(message.id)?.(message.answer);
        pageAnswers.delete(message.id);
        break;
    }
  };
  worker.postMessage({ type: 'init', config, shows, overlayToken: overlayToken() });

  // Tips and status from the cam site tabs (content/tips.js)
  api.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!sender.tab || !['ost-tip', 'ost-page'].includes(message?.type)) return false;
    const id = nextPage++;
    pageAnswers.set(id, sendResponse);
    worker.postMessage({ type: 'page', id, tab: sender.tab.id, tip: message.tip, report: message.report });
    return true;
  });
  api.tabs.onRemoved.addListener((tab) => worker.postMessage({ type: 'tab-gone', tab }));
  injectOpenTabs();

  // Other pages of the extension ask to come back here
  new BroadcastChannel('ost').addEventListener('message', async ({ data }) => {
    if (data?.kind !== 'focus-host') return;
    const tab = await api.tabs.getCurrent();
    if (!tab) return;
    api.tabs.update(tab.id, { active: true });
    api.windows.update(tab.windowId, { focused: true });
  });

  // Closing this page stops the machine (the firmware stops within 2 s). Ask first.
  addEventListener('beforeunload', (event) => event.preventDefault());
  addEventListener('pagehide', () => worker.postMessage({ type: 'shutdown' }));

  // Do not let the browser discard this tab to save memory
  api.tabs.getCurrent().then((tab) => tab && api.tabs.update(tab.id, { autoDiscardable: false })).catch(() => {});
  document.documentElement.dataset.host = 'true';
}

navigator.locks.request('ost-host', async () => {
  await host();
  await new Promise(() => {}); // hold the lock while this page is open
});
