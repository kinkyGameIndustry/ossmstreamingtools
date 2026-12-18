import { post, token } from './client.js';
import { formatMessage } from './messages.js';

const button = document.getElementById('share-toggle');
const state = document.getElementById('share-state');
let running = false;
let busy = false;

function show({ running: active, url, message, local }) {
  button.textContent = active ? 'Stop tunnel' : 'Start test tunnel';
  button.classList.toggle('primary', !active);
  document.getElementById('sharing').dataset.active = Boolean(url);
  state.textContent = message || (url ? formatMessage('Temporarily sharing via {host}', { host: new URL(url).hostname })
    : active ? 'Cloudflare is creating an address…' : local ? 'Only on this computer' : 'Own address from Settings');
}
async function refresh() {
  const last = await post('tunnel');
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
  if (running ? confirm('Stop the tunnel and revoke all approved viewer links?')
    : confirm('Make the viewer server temporarily public via Cloudflare? Anyone with a valid private link can be the first to open it.')) update(true);
};
button.textContent = 'Start test tunnel';
// The extension worker starts after this module. Wait for its first snapshot.
if (token === 'extension') {
  button.disabled = true;
  window.addEventListener('ost-ready', () => update(), { once: true });
} else update();
setInterval(() => { if (!document.hidden) update(); }, 3000);
window.addEventListener('focus', () => update());
