// Settings → OBS overlay → Scenes: whether OBS lets the overlay switch scenes, and the scene for big tips.
import { token } from './client.js';
import { infoHtml } from './info.js';
import { SCENE_SECONDS } from './obs-scenes.js';
import { el, obsProblem, sceneField } from './step-editor.js';

const SETUP = `<p><strong>Once in OBS</strong></p><ol>
  <li>Open the properties of the Browser source with your OBS URL.</li>
  <li>Set <strong>Page permissions</strong> to <strong>Advanced access to OBS</strong>.</li>
  <li>Switch <strong>Shutdown source when not visible</strong> off.</li>
  <li>Add this same source to every scene: choose <strong>Add Existing</strong>, do not make a second one.</li></ol>
  <p>If you switch scene yourself in the meantime, OST leaves it there.</p>`;

/** What OBS said last. Shared with the OBS scene bubbles. */
export async function loadObs() {
  const response = await fetch('/api/obs', { headers: { 'x-token': token } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

export function setupObsScenes({ root, settings, markDirty, post }) {
  root.innerHTML = `<h3>Scenes ${infoHtml('switching scenes', SETUP)}</h3><p class="obs-state" role="status"></p><div class="obs-rule"></div>`;
  const state = root.querySelector('.obs-state');
  const rule = root.querySelector('.obs-rule');
  let obs = null;
  let last = { name: '', from: 100, seconds: 20 }; // kept while the rule is off

  function showState() {
    const text = obsProblem(obs) || `Ready. Now showing: ${obs.scene || 'unknown'}.`;
    if (state.textContent !== text) state.textContent = text;
    state.dataset.kind = !obs?.connected ? '' : obs.canSwitch ? 'ok' : 'err';
  }
  function drawRule() {
    const { tipScene } = settings();
    const number = (key, min, max, label) => el('input', { type: 'number', min, max, step: 1, value: tipScene[key], label,
      oninput: (event) => { tipScene[key] = Number(event.target.value); markDirty(); } });
    const tryIt = el('button', { textContent: 'Try it', disabled: !obs?.canSwitch, title: 'Shows the scene for 5 seconds', onclick: async () => {
      try { await post('obs-test', { name: settings().tipScene.name }); } catch (error) { state.textContent = error.message; state.dataset.kind = 'err'; }
    } });
    rule.replaceChildren(
      el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: Boolean(tipScene), onchange: (event) => {
        if (!event.target.checked) last = settings().tipScene;
        settings().tipScene = event.target.checked ? { ...last } : null;
        markDirty();
        drawRule();
        rule.querySelector('input[type=checkbox]').focus();
      } }), el('span', { textContent: 'Show a scene for every big tip' })),
      ...(tipScene ? [el('div', { className: 'obs-fields' },
        el('label', {}, 'From (OST points)', number('from', 1, 1_000_000, 'From OST points')),
        sceneField(obs, tipScene.name, (name) => { settings().tipScene.name = name; markDirty(); }),
        el('label', {}, 'Seconds', number('seconds', ...SCENE_SECONDS, 'Seconds')), tryIt)] : []));
  }
  async function refresh() {
    if (root.offsetParent) {
      const before = JSON.stringify([obs?.scenes, obs?.canSwitch]);
      try { obs = await loadObs(); } catch { obs = null; }
      showState();
      // A new list, but not while someone is in a field of it
      if (settings() && JSON.stringify([obs?.scenes, obs?.canSwitch]) !== before && !rule.contains(document.activeElement)) drawRule();
    }
    setTimeout(refresh, 2000);
  }
  showState();
  refresh();
  return drawRule;
}
