import { post, token } from './client.js';
import { t } from './i18n.js';
import './i18n/nl-panel.js';

const button = document.getElementById('share-toggle');
const state = document.getElementById('share-state');
let running = false;
let busy = false;
let last = null; // the latest tunnel status, redrawn when the language changes

function show({ running: active, url, message, local }) {
  button.textContent = active ? t('Stop tunnel') : t('Start test tunnel');
  button.classList.toggle('primary', !active);
  document.getElementById('sharing').dataset.active = Boolean(url);
  state.textContent = message || (url ? t('Temporarily sharing via {host}', { host: new URL(url).hostname })
    : active ? t('Cloudflare is creating an address…') : local ? t('Only on this computer') : t('Own address from Settings'));
}
async function refresh() {
  last = await post('tunnel');
  running = last.running;
  show(last);
  button.disabled = false;
}
async function update(toggle = false) {
  if (busy || !token) return;
  busy = true;
  try {
    if (toggle) {
      button.disabled = true;
      await post(running ? 'tunnel-stop' : 'tunnel-start');
    }
    await refresh();
  } catch (error) {
    state.textContent = error.message;
    button.disabled = !toggle;
  } finally {
    busy = false;
  }
}
button.onclick = () => {
  if (running ? confirm(t('Stop the tunnel and revoke all approved viewer links?'))
    : confirm(t('Make the viewer server temporarily public via Cloudflare? Anyone with a valid private link can be the first to open it.'))) update(true);
};
function showInitial() {
  if (last) return show(last);
  button.textContent = t('Start test tunnel');
  state.textContent = t('Fetching status…');
}
showInitial();
window.addEventListener('langchange', showInitial);
update();
setInterval(() => { if (!document.hidden) update(); }, 3000);
window.addEventListener('focus', () => update());
