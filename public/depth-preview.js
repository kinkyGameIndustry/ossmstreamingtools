import { connect, post, token } from './client.js';
import { t, getLang } from './i18n.js';

const RENEW_MS = 350;
const locale = () => getLang() === 'nl' ? 'nl-BE' : 'en';
const millimetres = { format: (n) => n.toLocaleString(locale(), { maximumFractionDigits: 1 }) };
const percent = { format: (n) => n.toLocaleString(locale(), { style: 'percent', maximumFractionDigits: 1 }) };
const clamp = (n) => Math.min(1, Math.max(0, n));

export function setupDepthPreview(onChange) {
  const $ = (id) => document.getElementById(id);
  const panel = $('depth-preview');
  const toggle = $('depth-switch');
  const minDepth = $('minDepth');
  const maxDepth = $('maxDepth');
  const endpoints = [
    { range: minDepth, button: $('depth-select-min'), name: 'Minimum' },
    { range: maxDepth, button: $('depth-select-max'), name: 'Maximum' },
  ];
  let selected = maxDepth;
  let loaded = false;
  let machine = null;
  let preview = null;
  let motion = null;
  let id = null;
  let busy = false;
  let renewal;
  let renewing = null;
  let error = '';

  const showLoading = () => {
    for (const { button, name } of endpoints) button.textContent = `${t(name)} —`;
    $('depth-target').textContent = t('Target —');
    $('depth-position').textContent = t('OSSM position —');
    $('depth-status').textContent = t('Loading machine data…');
  };
  showLoading();

  const selectedDepth = () => loaded ? selected.valueAsNumber : null;
  const canStart = () => machine?.connected && machine.inControl && !machine.fault
    && Boolean(machine.engine) && Number.isFinite(selectedDepth());

  function renderRange() {
    $('depth-band').style.left = `${minDepth.valueAsNumber * 100}%`;
    $('depth-band').style.right = `${(1 - maxDepth.valueAsNumber) * 100}%`;
    for (const { range, button, name } of endpoints) {
      const active = selected === range;
      const value = percent.format(range.valueAsNumber);
      range.dataset.selected = String(active);
      range.setAttribute('aria-valuetext', value);
      button.setAttribute('aria-pressed', String(active));
      button.textContent = `${t(name)} ${value}`;
    }
    render();
  }

  function render() {
    const depth = selectedDepth();
    const { minPosition: min, maxPosition: max } = machine ?? {};
    const hasRange = Number.isFinite(min) && Number.isFinite(max) && max > min;
    const inDepthDirection = (fraction) => machine?.reverseDepth ? 1 - fraction : fraction;
    const depthAt = (mm) => clamp(inDepthDirection((mm - min) / (max - min)));
    const position = motion?.positionMm;
    const positionIsKnown = hasRange && machine?.homing === 'homed' && Number.isFinite(position);
    const actual = $('depth-position-marker');
    actual.hidden = !positionIsKnown;
    const at = positionIsKnown ? depthAt(position) : null;
    if (at !== null) actual.style.left = `${at * 100}%`;

    const targetMm = hasRange && depth !== null ? min + inDepthDirection(depth) * (max - min) : null;
    $('depth-target').textContent = depth === null ? t('Target —')
      : `${t('Target')} ${percent.format(depth)}${targetMm === null ? '' : ` · ${millimetres.format(targetMm)} mm`}`;
    $('depth-position').textContent = at === null ? t('OSSM position —')
      : `${t('OSSM position')} ${percent.format(at)} · ${millimetres.format(position)} mm`;

    const firmwareTarget = $('depth-firmware-target');
    const firmwareTargetMm = motion?.targetMm;
    firmwareTarget.hidden = !id || preview?.stage !== 'moving' || !positionIsKnown
      || targetMm === null || !Number.isFinite(firmwareTargetMm) || Math.abs(targetMm - firmwareTargetMm) <= 0.5;
    if (!firmwareTarget.hidden) {
      firmwareTarget.textContent = `${t('Firmware target')} ${percent.format(depthAt(firmwareTargetMm))} · ${millimetres.format(firmwareTargetMm)} mm`;
    }

    const otherTab = preview && preview.id !== id;
    toggle.checked = Boolean(id);
    toggle.disabled = busy || (!id && (!canStart() || Boolean(otherTab)));
    panel.dataset.active = String(Boolean(id));
    const arrived = positionIsKnown && targetMm !== null && Math.abs(position - targetMm) <= 0.5
      && Math.abs(motion.velocityMmS ?? Infinity) < 0.5;
    const stage = {
      pausing: 'The OSSM slows down and holds its position.',
      prepared: 'The OSSM takes over the new target position.',
      starting: 'The OSSM uses its existing calibration.',
      homing: 'The OSSM is calibrating.',
      moving: arrived ? 'Target reached according to the OSSM telemetry.' : 'The OSSM is moving to the chosen point.',
    }[preview?.stage];
    const status = t(error || (id ? stage ?? 'Starting depth test…'
      : otherTab ? 'The depth test is on in another window.'
      : !loaded ? 'Loading settings…'
      : canStart() ? 'Depth test off.'
      : 'Connect the OSSM and take control to test.'));
    if ($('depth-status').textContent !== status) $('depth-status').textContent = status;
  }

  async function renew(session) {
    if (id !== session) return;
    const depth = selectedDepth();
    renewing = session;
    try {
      await post('depth-preview', { action: 'update', id: session, depth });
      if (id === session) renewal = setTimeout(() => renew(session), selectedDepth() === depth ? RENEW_MS : 0);
    } catch (problem) {
      if (id !== session) return;
      error = problem.message;
      await stop();
    } finally {
      if (renewing === session) renewing = null;
    }
  }

  function updateTarget() {
    if (!id || busy || renewing) return;
    clearTimeout(renewal);
    renew(id);
  }

  async function stop() {
    if (!id) return;
    const session = id;
    id = null;
    busy = true;
    clearTimeout(renewal);
    render();
    try {
      const response = await fetch('/api/depth-preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-token': token },
        body: JSON.stringify({ action: 'off', id: session }),
        keepalive: true,
        signal: AbortSignal.timeout(2000),
      });
      if (!response.ok) throw new Error('Switching off could not be confirmed.');
    } catch {
      error ||= 'No confirmation from the OSSM. The depth test expires by itself.';
    } finally {
      busy = false;
      render();
    }
  }

  toggle.onchange = async () => {
    error = '';
    if (!toggle.checked) return stop();
    const session = Array.from(crypto.getRandomValues(new Uint8Array(16)),
      (byte) => byte.toString(16).padStart(2, '0')).join('');
    id = session;
    busy = true;
    render();
    try {
      await post('depth-preview', { action: 'on', id: session, depth: selectedDepth() });
      if (id === session && !document.hidden) renew(session);
    } catch (problem) {
      if (id === session) {
        id = null;
        error = problem.message;
      }
    } finally {
      busy = false;
      render();
    }
  };

  for (const { range, button } of endpoints) {
    range.oninput = () => {
      if (range === minDepth) {
        range.value = Math.min(range.valueAsNumber, 0.9, maxDepth.valueAsNumber - 0.001).toFixed(3);
      } else {
        range.value = Math.max(range.valueAsNumber, 0.1, minDepth.valueAsNumber + 0.001).toFixed(3);
      }
      selected = range;
      onChange({ minDepth: minDepth.valueAsNumber, maxDepth: maxDepth.valueAsNumber });
      renderRange();
    };
    range.onchange = updateTarget;
    button.onclick = () => {
      selected = range;
      renderRange();
      updateTarget();
    };
  }
  addEventListener('pagehide', stop);
  addEventListener('langchange', () => (loaded ? renderRange() : machine ? render() : showLoading()));
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  connect({
    snapshot(snapshot) {
      machine = snapshot.machine;
      preview = snapshot.depthPreview;
      if (machine?.homing !== 'homed') motion = null;
      render();
    },
    motion(sample) {
      if (machine?.homing !== 'homed') return;
      motion = sample;
      render();
    },
    offline() {
      machine = preview = motion = null;
      stop();
      render();
    },
  });
  function setDepthLimits(minimum, maximum) {
    minDepth.value = minimum;
    maxDepth.value = maximum;
    for (const { range, button } of endpoints) {
      range.disabled = button.disabled = false;
    }
    loaded = true;
    renderRange();
  }
  return { setDepthLimits, stop };
}
