// Tip Control → OSSM live → Comfort limits: the same limits as in the settings, to change during a show.
import { infoButton } from './info.js';
import { el } from './step-editor.js';

const OPEN = 'ost.limitsOpen';
const FIELDS = [
  ['minDepth', 'Minimum depth', 0, .9], ['maxDepth', 'Maximum depth', .1, 1], ['maxStroke', 'Stroke length', .05, 1], ['maxSpeed', 'Speed', .05, 1],
  ['speedRampPerSecond', 'Speed ramp-up', .02, .5], ['depthRampPerSecond', 'Depth ramp-up', .02, .5], ['strokeRampPerSecond', 'Stroke ramp-up', .02, .5],
];
const percent = (value) => `${Math.round(value * 100)}%`;

/** Returns render(limits). A change is sent when the slider is let go. */
export function setupLimitSliders({ root, post }) {
  const summary = el('span', { className: 'muted' });
  const problem = el('p', { className: 'limit-problem' });
  problem.setAttribute('role', 'alert');
  const sliders = new Map();
  let limits = null;
  let sending = 0;
  let queue = Promise.resolve();
  let held = null; // the slider that is being moved

  function show(key, value) {
    const { input, output } = sliders.get(key);
    input.value = Math.round(value * 100);
    output.textContent = percent(value) + (key.endsWith('PerSecond') ? '/s' : '');
  }
  function draw() {
    for (const [key] of FIELDS) if (key !== held) show(key, limits[key]);
    summary.textContent = `depth ${percent(limits.minDepth)}–${percent(limits.maxDepth)} · stroke ${percent(limits.maxStroke)} · speed ${percent(limits.maxSpeed)}`;
  }
  function send(key, value) {
    limits = { ...limits, [key]: value };
    sending += 1;
    draw();
    queue = queue.then(async () => {
      try {
        const answer = await post('limits', { [key]: value });
        sending -= 1;
        problem.textContent = '';
        if (!sending) limits = answer.limits;
      } catch (error) {
        sending -= 1;
        problem.textContent = `Not changed: ${error.message}`;
        limits = null; // the next snapshot tells what it is
      }
      if (limits) draw();
    });
  }
  const rows = FIELDS.map(([key, label, min, max]) => {
    const input = el('input', { type: 'range', min: Math.round(min * 100), max: Math.round(max * 100), step: 1, label });
    const output = el('output');
    /** Minimum and maximum depth never pass each other. */
    const value = () => {
      const given = Number(input.value) / 100;
      return key === 'minDepth' ? Math.min(given, limits.maxDepth - .01) : key === 'maxDepth' ? Math.max(given, limits.minDepth + .01) : given;
    };
    input.oninput = () => { if (limits) { held = key; show(key, value()); } };
    input.onchange = () => {
      held = null;
      if (limits) send(key, Math.round(value() * 100) / 100);
    };
    // So Space and Esc work as PAUSE and STOP again
    input.onpointerup = () => setTimeout(() => input.blur());
    input.onpointercancel = input.onblur = () => { if (held === key) { held = null; if (limits) draw(); } };
    sliders.set(key, { input, output });
    return el('label', { className: 'limit' }, el('span', { textContent: label }), input, output);
  });
  const details = el('details', { className: 'limits', open: localStorage.getItem(OPEN) === 'true', ontoggle: () => localStorage.setItem(OPEN, details.open) },
    el('summary', {}, 'Comfort limits ', summary), el('p', { className: 'note' }, 'Changes apply right away, also while the OSSM moves. ',
      infoButton('the comfort limits', 'The same limits as in Settings → Comfort limits. No tip or viewer goes past them. A lower limit works at once; towards a higher one the OSSM builds up with the ramp-up.')),
    ...rows, problem);
  root.append(details);
  return (next) => {
    if (sending || !next) return;
    const before = JSON.stringify(limits);
    limits = next;
    if (JSON.stringify(next) !== before) draw();
  };
}
