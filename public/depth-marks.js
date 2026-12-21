// Tip Control → OSSM live: the minimum and maximum depth as two marks on the machine. Dragging one
// only proposes a depth; it changes after Apply, so a slip of the finger never moves the OSSM deeper.
import { el } from './step-editor.js';

const percent = (value) => `${Math.round(value * 100)}%`;
const NAMES = { minDepth: 'Minimum depth', maxDepth: 'Maximum depth' };

/** `machine` from createMachine, `layer`: the element over it. Returns render(limits). */
export function setupDepthMarks({ machine, layer, confirmRoot, post }) {
  let limits = null;
  let proposal = null; // { minDepth, maxDepth } while it waits for Apply
  const problem = el('span', { className: 'limit-problem' });
  problem.setAttribute('role', 'alert');
  const marks = Object.entries({ minDepth: 'Min', maxDepth: 'Max' }).map(([key, short]) => {
    const label = el('span');
    const mark = el('button', { className: `depth-mark ${key}`, title: `Drag to propose another ${NAMES[key].toLowerCase()}` }, el('i'), label);
    mark.dataset.key = key;
    const set = (value) => {
      const now = proposal ?? { minDepth: limits.minDepth, maxDepth: limits.maxDepth };
      const clean = Math.round(Math.min(1, Math.max(0, value)) * 100) / 100;
      // They never pass each other
      const next = key === 'minDepth' ? Math.min(clean, now.maxDepth - .01, .9) : Math.max(clean, now.minDepth + .01, .1);
      proposal = { ...now, [key]: next };
      draw();
    };
    mark.onpointerdown = (event) => {
      if (!limits || event.button) return;
      event.preventDefault();
      mark.setPointerCapture(event.pointerId);
      mark.focus({ preventScroll: true });
      const box = layer.getBoundingClientRect();
      mark.onpointermove = (move) => set(machine.depthAt(move.clientX - box.left));
      mark.onpointerup = mark.onpointercancel = () => { mark.onpointermove = null; };
    };
    mark.onkeydown = (event) => {
      const step = { ArrowLeft: -.01, ArrowRight: .01 }[event.key];
      if (!step || !limits) return;
      event.preventDefault();
      set((proposal ?? limits)[key] + step);
    };
    return { key, short, mark, label };
  });
  layer.append(...marks.map(({ mark }) => mark));

  const apply = el('button', { className: 'primary', textContent: 'Apply', onclick: async () => {
    const wanted = proposal;
    apply.disabled = true;
    try {
      ({ limits } = await post('limits', wanted));
      proposal = null;
      problem.textContent = '';
    } catch (error) { problem.textContent = `Not changed: ${error.message}`; } finally { apply.disabled = false; draw(); }
  } });
  const cancel = el('button', { textContent: 'Cancel', onclick: () => { proposal = null; problem.textContent = ''; draw(); } });
  const question = el('span');
  const bar = el('div', { className: 'depth-confirm' }, question, apply, cancel, problem);
  confirmRoot.append(bar);

  function draw() {
    bar.hidden = !proposal && !problem.textContent;
    if (!limits) return;
    const shown = proposal ?? limits;
    for (const { key, short, mark, label } of marks) {
      mark.style.left = `${machine.xAt(shown[key])}px`;
      label.textContent = `${short} ${percent(shown[key])}`;
      mark.classList.toggle('changed', Boolean(proposal) && proposal[key] !== limits[key]);
      mark.setAttribute('aria-label', `${NAMES[key]} ${percent(shown[key])}. Arrow keys propose another; it changes after Apply.`);
    }
    const changes = proposal ? marks.filter(({ key }) => proposal[key] !== limits[key]) : [];
    question.textContent = changes.map(({ key }) => `${NAMES[key]} ${percent(limits[key])} → ${percent(proposal[key])}`).join(' · ') || 'No change.';
    apply.disabled = !changes.length;
    // Deeper is the one to think twice about
    bar.classList.toggle('deeper', changes.some(({ key }) => proposal[key] > limits[key]));
  }
  new ResizeObserver(draw).observe(layer);
  return (next) => {
    if (!next) return;
    limits = next;
    if (proposal && proposal.minDepth === next.minDepth && proposal.maxDepth === next.maxDepth) proposal = null;
    draw();
  };
}
