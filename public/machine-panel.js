// Tip Control → OSSM live: the machine as viewers and the overlay see it, moving along with the real one.
import { setupDepthMarks } from './depth-marks.js';
import { setupLimitSliders } from './limit-sliders.js';
import { createMachine } from './machine-view.js';
import { motorLook, shownAttachment } from './overlay-layout.js';
import { el } from './step-editor.js';

/** Returns { render(snapshot), motion(data), attachment(item) }. */
export function setupMachinePanel({ root, post }) {
  const machine = createMachine({ rail: 'ossm-rail.webp', housing: 'ossm-housing.webp' });
  const layer = el('div', { className: 'depth-layer' });
  const stage = el('div', { className: 'machine-stage' }, el('div', { className: 'machine-wrap' }, machine.element, layer));
  const note = el('p', { className: 'muted' });
  const confirm = el('div');
  root.replaceChildren(stage, confirm, note);
  const renderMarks = setupDepthMarks({ machine, layer, confirmRoot: confirm, post });
  const renderLimits = setupLimitSliders({ root, post });
  let known = false; // where the rod is
  return {
    render({ machine: { connected, homing, engine }, overlay, limits }) {
      known = connected && homing === 'homed';
      renderLimits(limits);
      renderMarks(limits);
      machine.setLook(motorLook(overlay));
      stage.classList.toggle('offline', !known);
      const text = !connected ? 'The OSSM is offline.' : homing === 'homing' || engine === 'homing' ? 'The OSSM is calibrating.' : known ? '' : 'Moves along after START, when the OSSM has calibrated.';
      if (note.textContent !== text) note.textContent = text;
    },
    motion({ position }) { if (known) machine.setPosition(position, 40); },
    // The scale can change with the attachment: the marks follow through their ResizeObserver
    attachment(item) { machine.setAttachment(shownAttachment(item)); },
  };
}
