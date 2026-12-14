// Settings → Control code: the code this app uses for the OSSM, and changing
// it on the machine (firmware 2.2.0 and later keeps it across restarts).

import { token, escapeHtml } from './client.js';
import { t } from './i18n.js';

const $ = (id) => document.getElementById(id);

async function call(method, body) {
  const response = await fetch('/api/machine-code', {
    method,
    headers: { 'content-type': 'application/json', 'x-token': token },
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json().catch(() => ({}));
  if (response.status === 401) throw new Error(t('Token missing or incorrect: open the link the app shows'));
  if (!response.ok) throw Object.assign(new Error(result.error ?? `HTTP ${response.status}`), { state: result });
  return result;
}

const randomCode = () => {
  const value = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
  return String(value).padStart(6, '0');
};

export function setupMachineCode() {
  let state = null;
  let message = null; // [English text or translated error, kind]

  function render(next = state) {
    state = next;
    if (!state) return;
    const facts = [
      [t('Code this app uses'), state.code ?? t('none yet')],
      [t('Machine'), !state.connected ? t('Machine not connected') : state.inControl ? t('in control') : t('connected, not in control')],
      [t('Change the code from here'), state.canChange ? t('Yes') : t('No (firmware 2.2.0 or newer)')],
    ];
    $('code-facts').innerHTML = facts.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd>`).join('');
    const ready = state.canChange && state.inControl;
    $('code-change').disabled = !ready || !/^\d{6}$/.test($('code-new').value);
    $('code-status').textContent = message ? message[0] : '';
    $('code-status').dataset.kind = message ? message[1] : '';
  }

  const refresh = () => call('GET').then((s) => render(s)).catch(() => {});
  $('code-new').oninput = () => {
    $('code-new').value = $('code-new').value.replace(/\D/g, '').slice(0, 6);
    render();
  };
  $('code-random').onclick = () => { $('code-new').value = randomCode(); render(); };
  $('code-change').onclick = async () => {
    const code = $('code-new').value;
    if (!confirm(t('Change the OSSM control code to {code}? Viewers and other apps need the new code too.', { code }))) return;
    message = [t('Changing…'), ''];
    render();
    try {
      const result = await call('POST', { code });
      message = [t('Changed: the OSSM and this app now use {code}', { code }), 'ok'];
      $('code-new').value = '';
      render(result);
    } catch (error) {
      message = [error.message, 'err'];
      render(error.state?.code !== undefined ? error.state : state);
    }
  };
  addEventListener('langchange', () => render());
  refresh();
  setInterval(refresh, 5000);
}
