// Tip Control → Edit dashboard: the panels only move while you edit. With several arrangements of the panels, such as one to prepare and one for live.
// "Standard" belongs to this browser. Layouts with a name are kept by the app, so every browser has them.
import { infoButton } from './info.js';
import { layoutOf, MAX_LAYOUTS, PRESETS, setupPanels } from './panel-layout.js';
import { el } from './step-editor.js';

const OWN = 'ost.panelLayout';
const ACTIVE = 'ost.activeLayout'; // { id, state }: what was open last, so it is there before the app answers

/** Returns { status, sync(version) }: the text of a minimised panel, and asks for the layouts when they changed. */
export function setupLayouts({ root, bar, adding, button, load, post, problem }) {
  const read = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
  const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* a private window: it lasts until the page closes */ } };
  let layouts = [];
  let active = read(ACTIVE)?.id ?? '';
  let editing = false;
  let known = null; // the version of the layouts here
  let sending = 0;
  let queue = Promise.resolve();

  const panels = setupPanels({
    root, saved: active ? read(ACTIVE).state : read(OWN),
    changed(state) {
      drawAdding();
      if (!active) return write(OWN, state);
      write(ACTIVE, { id: active, state });
      const layout = layouts.find(({ id }) => id === active);
      if (layout) send({ layout: layoutOf(layout, state) });
    },
  });

  /** One at a time, so an older arrangement never arrives last. */
  function send(body) {
    sending += 1;
    queue = queue.then(async () => {
      try {
        const answer = await post('layouts', body);
        sending -= 1;
        if (!sending) take(answer);
      } catch (error) {
        sending -= 1;
        known = null; // take over what the app has
        problem(`Panel layout not saved: ${error.message}`);
      }
    });
    return queue;
  }
  function take(answer) {
    known = answer.version;
    layouts = answer.layouts;
    const layout = layouts.find(({ id }) => id === active);
    if (active && !layout) use('');
    else if (layout) {
      write(ACTIVE, { id: active, state: layout });
      panels.use(layout);
    }
    draw();
  }
  function use(id) {
    active = id;
    const layout = layouts.find((item) => item.id === id);
    if (layout) write(ACTIVE, { id, state: layout });
    else localStorage.removeItem(ACTIVE);
    panels.use(layout ?? read(OWN));
    draw();
  }
  function add(name, state) {
    const layout = layoutOf({ id: crypto.randomUUID().replaceAll('-', ''), name }, state);
    layouts = [...layouts, layout];
    use(layout.id);
    send({ layout });
  }

  let choosing = false;
  /** The element with the + at the bottom. */
  function drawAdding() {
    adding.hidden = !editing;
    const focused = adding.contains(document.activeElement);
    const plus = el('button', { className: 'add-panel', textContent: choosing ? '×' : '+', label: choosing ? 'Close' : 'Add an element', title: choosing ? 'Close' : 'Add an element', onclick: () => { choosing = !choosing; drawAdding(); } });
    plus.setAttribute('aria-expanded', choosing);
    const removed = panels.removed();
    const choices = !choosing ? [] : removed.length
      ? [el('div', { className: 'add-choices' }, ...removed.map(({ id, name, idle }) => el('button', { onclick: () => { choosing = false; panels.add(id); } }, `+ ${name}`,
        ...(idle ? [el('small', { textContent: 'Shows up when it is in use' })] : []))))]
      : [el('p', { className: 'muted', textContent: 'Every element is on the dashboard. Remove one with × in its title to make room.' })];
    adding.replaceChildren(plus, ...choices);
    if (focused) plus.focus();
  }

  function draw() {
    drawAdding();
    bar.hidden = !layouts.length && !editing;
    const focus = bar.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    const item = (text, key, onclick, props = {}) => {
      const node = el('button', { textContent: text, onclick, ...props });
      node.dataset.key = key;
      return node;
    };
    const chips = [{ id: '', name: 'Standard' }, ...layouts].map(({ id, name }) => {
      const chip = item(name, `use${id}`, () => use(id));
      chip.setAttribute('aria-pressed', id === active);
      if (!editing || !id) return chip;
      return el('span', { className: 'layout-item' }, chip,
        item('✎', `name${id}`, () => {
          const next = prompt('Name of this layout', name)?.trim().slice(0, 30);
          const layout = layouts.find((other) => other.id === id);
          if (next && layout) send({ layout: { ...layout, name: next } });
        }, { label: `Rename ${name}`, title: 'Rename' }),
        item('×', `remove${id}`, () => { if (confirm(`Delete the layout “${name}”? It disappears in every browser.`)) send({ remove: id }); }, { label: `Delete ${name}`, title: 'Delete' }));
    });
    const full = layouts.length >= MAX_LAYOUTS;
    const tools = !editing ? [] : [
      ...PRESETS.filter(({ name }) => !layouts.some((layout) => layout.name === name)).map(({ name, title, state }) => item(`+ ${name}`, `add${name}`, () => add(name, state), { disabled: full, title })),
      item('+ Save as new', 'add', () => {
        const name = prompt('Name of the new layout', `Layout ${layouts.length + 1}`)?.trim().slice(0, 30);
        if (name) add(name, panels.state());
      }, { disabled: full, title: 'A copy of what you see now' }),
      item('Reset this layout', 'reset', () => {
        if (confirm('Put all panels of this layout back in their original place and size?')) panels.reset();
      }),
      infoButton('layouts', 'Drag a panel by its title, and resize it at an edge. × removes it, + at the bottom brings it back. Arrange the panels differently for each moment. What you move is kept in the layout that is open. Standard belongs to this browser; the others are the same in every browser and can go into a backup.'),
    ];
    bar.replaceChildren(...chips, ...tools);
    if (focus !== null) [...bar.querySelectorAll('[data-key]')].find(({ dataset }) => dataset.key === focus)?.focus();
  }

  /** Outside editing everything stays in place, so nothing moves by accident during a show. */
  function edit(on) {
    editing = on;
    choosing = false;
    panels.lock(!on);
    button.textContent = on ? 'Done' : 'Edit dashboard';
    button.setAttribute('aria-pressed', on);
    draw();
  }
  button.onclick = () => edit(!editing);
  addEventListener('storage', ({ key }) => { if (!active && (key === OWN || key === null)) panels.use(read(OWN)); });
  edit(false);

  let asking = false;
  return {
    status: panels.status,
    async sync(version) {
      if (version === known || asking || sending || panels.moving()) return;
      asking = true;
      try {
        const answer = await load();
        if (!sending && !panels.moving()) take(answer);
      } catch { /* the next update tries again */ } finally { asking = false; }
    },
  };
}
