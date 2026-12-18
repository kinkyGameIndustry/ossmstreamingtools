// The toolbar button: opens the control room (which must stay open while
// streaming) or brings it to the front.

const api = globalThis.browser ?? globalThis.chrome;
const PANEL = api.runtime.getURL('public/panel.html');
const state = document.getElementById('state');
const channel = new BroadcastChannel('ost');
let alive = false;
channel.onmessage = ({ data }) => {
  if (data?.kind !== 'alive' || alive) return;
  alive = true;
  state.textContent = 'The control room is open. Keep it open while you stream.';
};
setTimeout(() => {
  if (!alive) state.textContent = 'The control room is closed. Open it to connect to your OSSM and read tips.';
}, 1500);

async function openPanel() {
  if (alive) {
    channel.postMessage({ kind: 'focus-host' });
  } else {
    // Its own window, so it stays open and visible next to the cam site
    await api.windows.create({ url: PANEL, type: 'normal', width: 1100, height: 900 });
  }
  window.close();
}

document.getElementById('open').onclick = openPanel;
document.getElementById('settings').onclick = async () => {
  await api.tabs.create({ url: api.runtime.getURL('public/settings.html') });
  window.close();
};
