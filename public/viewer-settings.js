// Settings → Viewer links: what is the same for every link. What a viewer may do is set per link, in step-editor.js.
import { escapeHtml } from './client.js';
import { infoHtml } from './info.js';
import { deviceProblem, fillDevices, isAutomatic, openDevice, setAutomatic, setDevice } from './live-devices.js';

export function setupViewerSettings({ settings, slider, markDirty }) {
  const box = document.getElementById('remote');
  let testing = null; // the camera picture in these settings
  const stop = (stream) => stream?.getTracks().forEach((track) => track.stop());
  function stopTest() {
    stop(testing);
    testing = null;
    const view = document.getElementById('rc-camera-view');
    if (!view) return;
    view.srcObject = null;
    view.hidden = true;
    document.getElementById('rc-camera-test').textContent = 'Test camera';
  }

  return function render() {
    stopTest();
    const r = settings().remoteControl;
    const radios = (name, legend, explained, options) => `<fieldset><legend>${legend} ${infoHtml(legend.toLowerCase(), explained)}</legend><div class="choices">${options.map(([value, title]) => `
      <label class="choice"><input type="radio" name="rc-${name}" value="${value}" ${r[name] === value ? 'checked' : ''}>
        <span>${title}</span></label>`).join('')}</div></fieldset>`;
    const check = (key, text, help) => `<div class="with-info"><label class="check"><input type="checkbox" data-r="${key}" id="rc-${key}" ${r[key] ? 'checked' : ''}><span>${text}</span></label>${infoHtml(text.toLowerCase(), help)}</div>`;
    const opened = [...box.querySelectorAll('details')].map((section) => section.open);
    box.innerHTML = `
      <details open><summary>My camera and microphone</summary>
        <fieldset id="rc-devices"><legend>Camera and microphone in this browser ${infoHtml('camera and microphone', '<p>Applies at once, only in this browser, for every link with your webcam or sound. What starts by itself goes off again after the turn. Keep the control panel open.</p><p>If the browser asks, allow it on every visit. If OBS already uses your camera, start the OBS Virtual Camera and choose that one.</p>')}</legend>
          <label class="check"><input type="checkbox" data-auto="camera"><span>Turn my camera on at every viewer turn</span></label>
          <label class="check"><input type="checkbox" data-auto="microphone"><span>Turn my microphone on at every viewer turn</span></label>
          <label class="check"><input type="checkbox" data-auto="sound"><span>Play the viewer’s voice at every viewer turn</span></label>
          <div class="device-choice">
            <label>Camera <select data-device="camera"></select></label>
            <label>Microphone <select data-device="microphone"></select></label>
            <button type="button" id="rc-camera-test">Test camera</button>
          </div>
          <video id="rc-camera-view" muted playsinline hidden></video>
          <p id="rc-device-status" class="hint" role="status"></p>
        </fieldset>
        <fieldset><legend>My camera in OBS</legend>
          ${check('webcamPreview', 'Show it in the OBS preview', 'The preview under OBS overlay in these settings.')}
          ${check('webcamObs', 'Show it in the OBS link', 'Puts the picture that viewers see behind the overlay in your stream.')}
        </fieldset>
      </details>
      <details><summary>Approval and link</summary>
        ${radios('approval', 'Approval', 'The link appears in the panel after you press Approve there, or right away with Automatically.', [
          ['manual', 'I approve every control link myself'],
          ['auto', 'Automatically'],
        ])}
        <fieldset><legend>Times</legend><div id="rc-times"></div></fieldset>
        <fieldset><legend>Link address ${infoHtml('the link address', 'Keep 127.0.0.1 for local tests. Start a free test tunnel in the panel to share temporarily over the internet; it replaces this address while it is active.')}</legend>
          <input type="text" id="rc-url" value="${escapeHtml(r.publicUrl ?? '')}" spellcheck="false" aria-label="Link address"></fieldset>
      </details>`;
    const $ = (id) => document.getElementById(id);
    // Saving draws this page again: keep open what was open
    box.querySelectorAll('details').forEach((section, i) => { section.open = opened[i] ?? section.open; });

    for (const input of box.querySelectorAll('[data-r]')) {
      input.onchange = () => { r[input.dataset.r] = input.checked; markDirty(); };
    }
    for (const input of box.querySelectorAll('input[type=radio]')) {
      input.onchange = () => { r[input.name.slice(3)] = input.value; markDirty(); };
    }
    const status = $('rc-device-status');
    const selects = box.querySelectorAll('[data-device]');
    const list = () => Promise.all([...selects].map((select) => fillDevices(select.dataset.device, select)));
    /** Asks the browser for access if needed; false when that failed. */
    async function allow(name, use = stop) {
      status.textContent = '';
      try {
        use(await openDevice(name));
        status.textContent = `The ${name} is allowed in this browser.`;
        list();
        return true;
      } catch (error) {
        status.textContent = deviceProblem(name, error);
        return false;
      }
    }
    async function testCamera() {
      stopTest();
      await allow('camera', (stream) => {
        const view = $('rc-camera-view');
        if (!view.isConnected || !box.offsetParent) { stop(stream); return; }
        testing = stream;
        view.srcObject = stream;
        view.hidden = false;
        view.play().catch(() => {});
        $('rc-camera-test').textContent = 'Stop test';
      });
    }
    $('rc-camera-test').onclick = () => (testing ? stopTest() : testCamera());
    // Not on while nobody looks at it: another settings page, or closed
    new ResizeObserver(([{ target }]) => { if (testing && !target.hidden && !target.offsetParent) stopTest(); }).observe($('rc-camera-view'));
    for (const select of selects) {
      select.onchange = () => {
        setDevice(select.dataset.device, select.value);
        if (testing && select.dataset.device === 'camera') testCamera();
        else allow(select.dataset.device);
      };
    }
    for (const input of box.querySelectorAll('[data-auto]')) {
      const name = input.dataset.auto;
      input.checked = isAutomatic(name);
      input.onchange = async () => {
        const on = input.checked;
        // Ask now, so the browser does not ask in the middle of a turn
        if (on && name !== 'sound' && !(await allow(name))) input.checked = false;
        setAutomatic(name, on && input.checked);
      };
    }
    list();
    $('rc-url').oninput = (event) => { r.publicUrl = event.target.value.trim(); markDirty(); };

    slider($('rc-times'), { id: 'rc-link', label: 'Link valid (open within)', min: 1, max: 60, step: 1, get: () => r.linkValidMinutes, set: (v) => { r.linkValidMinutes = v; }, format: (v) => `${v} min` });
    slider($('rc-times'), { id: 'rc-wait', label: 'Waiting for the viewer', min: 10, max: 300, step: 5, get: () => r.waitSeconds, set: (v) => { r.waitSeconds = v; }, format: (v) => `${v} s` });
  };
}
