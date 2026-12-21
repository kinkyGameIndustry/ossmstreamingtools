// The queue in the control panel: drag a waiting action to another place, or remove it.
import { el } from './step-editor.js';

const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** Returns render(queue). `post` sends an action to the app, `problem` shows what went wrong. */
export function setupQueue({ root, post, problem }) {
  let latest = [];
  let busy = false; // being dragged, or waiting for the app: the rows stay as they are
  const rows = () => [...root.querySelectorAll('li[data-id]')];

  async function change(name, body) {
    busy = true;
    try {
      await post(name, body);
      busy = false; // the app sends the new order right after this
    } catch (error) {
      busy = false;
      problem(error.message);
      render(latest);
    }
  }
  /** Tells the app where this row is now. */
  const place = (row) => change('queue-move', { id: Number(row.dataset.id), before: Number(row.nextElementSibling?.dataset.id) || null });

  function row(action) {
    const button = (className, text, label, onclick) => el('button', { className, textContent: text, label: `${label}: ${action.name} (${action.user})`, title: label, onclick });
    const item = el('li', {},
      button('grip', '⠿', 'Drag to move, or use the arrow keys'),
      el('span', { className: 'what' }, `${action.control ? '🎮 ' : ''}${action.name} `, el('small', { textContent: `${clock(action.seconds)} · ${action.user} · ${action.site}` })),
      el('small', { className: 'when' }),
      button('first', '⤒', 'Move to the front', () => {
        if (busy || item === rows()[0]) return;
        root.prepend(item);
        place(item);
      }),
      button('remove', '×', 'Remove from the queue', () => {
        if (busy || !confirm(`Remove “${action.name}” of ${action.user} from the queue?${action.control ? ' Their control link stops working.' : ''}`)) return;
        change('queue-remove', { id: action.id });
      }));
    item.dataset.id = action.id;
    item.querySelector('.grip').onkeydown = (event) => {
      const up = event.key === 'ArrowUp';
      const other = up ? item.previousElementSibling : event.key === 'ArrowDown' ? item.nextElementSibling : null;
      if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      if (busy || !other) return;
      if (up) other.before(item);
      else other.after(item);
      event.target.focus();
      place(item);
    };
    return item;
  }

  root.addEventListener('pointerdown', (event) => {
    const item = event.target.closest('li[data-id]');
    const grip = event.target.closest('.grip');
    // With a finger only the grip drags: the rest of the row scrolls the page
    if (!item || busy || event.button || (!grip && (event.target.closest('button') || event.pointerType !== 'mouse'))) return;
    event.preventDefault();
    grip?.focus();
    const before = rows().indexOf(item);
    busy = true;
    item.classList.add('dragging');
    root.setPointerCapture(event.pointerId);
    const move = ({ clientY }) => {
      const middle = (other) => { const box = other.getBoundingClientRect(); return box.top + box.height / 2; };
      // The others move around it: this row stays in the page, so it keeps the focus
      while (item.previousElementSibling && clientY < middle(item.previousElementSibling)) item.after(item.previousElementSibling);
      while (item.nextElementSibling && clientY > middle(item.nextElementSibling)) item.before(item.nextElementSibling);
    };
    const end = ({ type }) => {
      root.removeEventListener('pointermove', move);
      for (const name of ['pointerup', 'pointercancel']) root.removeEventListener(name, end);
      item.classList.remove('dragging');
      if (type === 'pointerup' && rows().indexOf(item) !== before) return place(item);
      busy = false;
      return render(latest);
    };
    root.addEventListener('pointermove', move);
    for (const name of ['pointerup', 'pointercancel']) root.addEventListener(name, end);
  });

  function render(queue) {
    latest = queue;
    if (busy) return;
    // Rows that stay are left alone, so a click or the focus on one is not lost when another changes
    const old = new Map(rows().map((item) => [item.dataset.key, item]));
    const next = queue.map((action) => {
      const key = JSON.stringify([action.id, action.name, action.seconds, action.user]);
      const item = old.get(key) ?? row(action);
      item.dataset.key = key;
      return item;
    });
    if (!next.length) next.push(root.querySelector('.muted') ?? el('li', { className: 'muted', textContent: 'Empty' }));
    for (const item of [...root.children]) if (!next.includes(item)) item.remove();
    next.forEach((item, i) => { if (root.children[i] !== item) root.insertBefore(item, root.children[i] ?? null); });
    rows().forEach((item, i) => { item.querySelector('.when').textContent = queue[i].startsIn ? `in ~${clock(queue[i].startsIn)}` : 'next'; });
  }
  return render;
}
