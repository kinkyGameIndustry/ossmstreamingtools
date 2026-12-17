// Settings → OSSM firmware: what the machine runs, and updating it over WiFi
// (src/ossm/firmware.js does the work, /api/firmware reports its progress).

import { token, connect, escapeHtml } from './client.js';
import { formatMessage } from './messages.js';

const $ = (id) => document.getElementById(id);
const PHASES = {
  checking: 'Checking for updates…',
  downloading: 'Downloading the update…',
  stopping: 'Stopping the machine…',
  uploading: 'Sending the firmware to the OSSM: {percent}',
  restarting: 'The OSSM restarts with the new firmware…',
  done: 'Updated to {version}',
};
const BOARDS = {
  'ossm-alt': 'OSSM Alt Edition',
  waveshare: 'Waveshare ESP32-S3-RS485-CAN',
  'seeed-xiao': 'Seeed Studio XIAO ESP32-S3',
};
const GUIDE = 'https://github.com/kinkyGameIndustry/ossm/blob/feat/websocket-telemetry/docs/web-flashing.md';

async function call(method, path, body, type = 'application/json') {
  const response = await fetch(`/api/firmware${path}`, {
    method,
    headers: { 'content-type': type, 'x-token': token },
    body,
  });
  const result = await response.json().catch(() => ({}));
  if (response.status === 401) throw new Error('Token missing or incorrect: open the link the app shows');
  if (!response.ok) {
    const error = new Error(result.error ?? `HTTP ${response.status}`);
    error.status = result.job ? result : null;
    throw error;
  }
  return result;
}

export function setupFirmware() {
  let last = null;
  let message = null; // [text, kind] from the last button press

  function render(status = last) {
    last = status;
    if (!status) return;
    const { current, latest, job, busy } = status;

    const facts = [];
    if (current) {
      facts.push(['Firmware', current.version ? `v${current.version}` : formatMessage('older than {version}', { version: '2.1.0' })]);
      if (current.variant) facts.push(['Board', BOARDS[current.variant] ?? current.variant]);
      facts.push(['Updates over WiFi', current.updatable ? 'Yes' : 'No']);
    } else {
      facts.push(['Firmware', 'Machine not connected']);
    }
    $('fw-current').innerHTML = facts.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd>`).join('');

    const note = $('fw-note');
    note.dataset.kind = '';
    if (current?.rolledBack) {
      note.dataset.kind = 'err';
      note.textContent = 'The last update did not start properly, so the OSSM went back to this firmware.';
    } else if (current && !current.updatable) {
      note.innerHTML = formatMessage('This firmware can not update over WiFi yet. Flash v2.1.0 or newer once over USB, see the <a href="{url}" target="_blank" rel="noopener">flashing guide</a>; after that, updates work from here.', { url: GUIDE });
    } else {
      note.textContent = '';
    }

    const latestBox = $('fw-latest');
    latestBox.hidden = !latest;
    if (latest) {
      const link = `<a href="${escapeHtml(latest.url)}" target="_blank" rel="noopener">${escapeHtml(latest.name ?? `v${latest.version}`)}</a>`;
      latestBox.innerHTML = !latest.newer
        ? formatMessage('Latest release: {release}. This OSSM is up to date.', { release: link })
        : latest.hasImage
          ? formatMessage('Latest release: {release}, newer than this OSSM.', { release: link })
          : formatMessage('Latest release: {release}, but it has no update image for this board.', { release: link });
    }

    const canUpdate = Boolean(current?.updatable) && !busy;
    $('fw-check').disabled = busy || !current;
    const install = $('fw-install');
    install.hidden = !(latest?.newer && latest.hasImage && current?.updatable);
    install.textContent = formatMessage('Install v{version}', { version: latest?.version ?? '' });
    install.disabled = !canUpdate;
    $('fw-upload').disabled = !canUpdate || !$('fw-file').files.length;

    const progress = $('fw-progress');
    const shown = job.phase !== 'idle' || message;
    progress.hidden = !shown;
    progress.dataset.phase = job.phase;
    progress.querySelector('.fw-bar div').style.width = `${Math.round((job.phase === 'done' ? 1 : job.progress) * 100)}%`;
    const phase = $('fw-phase');
    if (message && !busy && job.phase !== 'failed' && job.phase !== 'done') {
      phase.textContent = message[0];
      phase.dataset.kind = message[1];
    } else if (job.phase === 'failed') {
      phase.textContent = job.error ?? 'The update failed';
      phase.dataset.kind = 'err';
    } else {
      phase.textContent = formatMessage(PHASES[job.phase] ?? '', { percent: `${Math.round(job.progress * 100)}%`, version: job.version ? `v${job.version}` : '' });
      phase.dataset.kind = job.phase === 'done' ? 'ok' : '';
    }
  }

  async function run(action) {
    message = null;
    try {
      render(await action());
    } catch (error) {
      message = [error.message, 'err'];
      render(error.status ?? last);
    }
  }

  $('fw-check').onclick = () => run(() => call('POST', '/check'));
  $('fw-install').onclick = () => {
    if (!confirm(formatMessage('Install v{version}? The machine stops and restarts.', { version: last?.latest?.version ?? '' }))) return;
    run(() => call('POST', '/install'));
  };
  $('fw-file').onchange = () => render();
  $('fw-upload').onclick = () => {
    const file = $('fw-file').files[0];
    if (!file || !confirm(formatMessage('Install {file}? The machine stops and restarts.', { file: file.name }))) return;
    run(async () => call('POST', '/upload', await file.arrayBuffer(), 'application/octet-stream'));
  };

  connect({ firmware: render });
  // The machine may connect later: refresh what it runs now and then
  const refresh = () => call('GET', '').then(render).catch(() => {});
  refresh();
  setInterval(() => { if (!last?.busy) refresh(); }, 5000);
}
