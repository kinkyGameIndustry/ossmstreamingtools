// Tip Control → OBS scenes: one click switches, and it stays there.
import { el, obsProblem } from './step-editor.js';

export function setupSceneButtons({ root, post, problem }) {
  const note = el('p', { className: 'muted' });
  const buttons = el('div', { className: 'scene-buttons' });
  buttons.setAttribute('role', 'group');
  buttons.setAttribute('aria-label', 'Scenes of OBS');
  root.replaceChildren(buttons, note);
  let names = null;
  return (obs) => {
    const trouble = obsProblem(obs);
    const text = trouble ? `${trouble}${obs?.connected ? '' : ' Open OBS with the overlay in it.'}`
      : obs.active ? 'Goes back by itself. Choose a scene to stay there.' : '';
    if (note.textContent !== text) note.textContent = text;
    note.hidden = !text;
    const scenes = trouble ? [] : obs.scenes;
    if (names !== JSON.stringify(scenes)) {
      names = JSON.stringify(scenes);
      buttons.replaceChildren(...scenes.map((name) => el('button', { textContent: name, onclick: async () => {
        try { await post('obs-scene', { name }); } catch (error) { problem(`OBS scene “${name}”: ${error.message}`); }
      } })));
    }
    for (const button of buttons.children) button.setAttribute('aria-pressed', button.textContent === obs.scene);
  };
}
