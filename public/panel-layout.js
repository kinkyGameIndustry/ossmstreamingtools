// Where the panels of Tip Control are. The first part only calculates, so it can be tested;
// `setupPanels` below puts it on the page. Several layouts with a name: layout-switcher.js.
//
// A layout is the panels in the order in which they are placed: { id, x, w, h }, in columns of
// the grid, with `h` in pixels once someone changed the height. Every panel moves up as far as
// the ones before it allow. So nothing can overlap and no gaps stay behind.
export const COLUMNS = 12;
export const MIN_WIDTH = 3;
export const MIN_HEIGHT = 96;
const HEIGHT_STEP = 24;
const GAP = 16;

const limit = (value, low, high) => Math.min(high, Math.max(low, value));
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w;

/** The place of every panel: Map id → { x, w, y, height }. `heightOf(id)` gives pixels, or null for a hidden panel. */
export function pack(layout, heightOf, gap = GAP) {
  const columns = new Array(COLUMNS).fill(0);
  const places = new Map();
  for (const { id, x, w } of layout) {
    const height = heightOf(id);
    if (height === null) continue;
    const y = Math.max(...columns.slice(x, x + w));
    columns.fill(y + height + gap, x, x + w);
    places.set(id, { x, w, y, height });
  }
  return places;
}

/**
 * The layout with one panel put somewhere: `change` can hold x, w and h, `top` is where its
 * upper edge should come. It goes before the first panel in its columns that is mostly lower.
 */
export function place(layout, id, change, top, heightOf, gap = GAP) {
  const panel = fit({ ...layout.find((item) => item.id === id), ...change });
  const rest = layout.filter((item) => item.id !== id);
  const places = pack(rest, heightOf, gap);
  let key = 0;
  const sorted = rest.map((item) => ({ item, at: places.get(item.id), key: key = places.get(item.id)?.y ?? key }))
    .sort((a, b) => a.key - b.key); // stable: a hidden panel stays behind the one before it
  const before = sorted.findIndex(({ at }) => at && overlap(at, panel) && at.y + at.height / 2 > top);
  const result = sorted.map(({ item }) => item);
  result.splice(before < 0 ? result.length : before, 0, panel);
  return result;
}

/** A panel within the limits of the grid. */
export function fit({ id, x, w, h }) {
  const width = limit(Math.round(w), MIN_WIDTH, COLUMNS);
  return { id, x: limit(Math.round(x), 0, COLUMNS - width), w: width, ...(h ? { h: Math.max(MIN_HEIGHT, Math.round(h / HEIGHT_STEP) * HEIGHT_STEP) } : {}) };
}

/** What a browser remembered, completed with panels that are new since then. */
export function restore(saved, defaults, phoneOrder) {
  const known = new Map(defaults.map((item) => [item.id, item]));
  const unique = (list) => [...new Set(Array.isArray(list) ? list : [])].filter((id) => known.has(id));
  const items = new Map((Array.isArray(saved?.panels) ? saved.panels : [])
    .filter((item) => item && known.has(item.id) && Number.isFinite(item.x) && Number.isFinite(item.w))
    .map((item) => [item.id, fit({ ...item, h: Number.isFinite(item.h) ? item.h : undefined })]));
  const phone = unique(saved?.phone);
  return {
    panels: [...items.values(), ...defaults.filter(({ id }) => !items.has(id))],
    phone: [...phone, ...phoneOrder.filter((id) => !phone.includes(id))],
    small: unique(saved?.small),
    removed: unique(saved?.removed),
  };
}

export const MAX_LAYOUTS = 8;
const ids = (list) => [...new Set(Array.isArray(list) ? list : [])].filter((id) => typeof id === 'string' && /^[a-z]{1,20}$/.test(id)).slice(0, 40);
/** A layout with a name, from an arrangement of the panels. */
export const layoutOf = ({ id, name }, { panels, phone, small, removed = [] }) => ({ id, name, panels, phone, small, removed });

/** Layouts with a name as they are stored. Panels this version does not know stay in: restore() leaves them out. */
export function cleanLayouts(input) {
  const used = new Set();
  return (Array.isArray(input) ? input : []).slice(0, MAX_LAYOUTS).flatMap((layout, i) => {
    if (typeof layout?.id !== 'string' || !/^[a-z0-9]{6,40}$/.test(layout.id) || used.has(layout.id)) return [];
    used.add(layout.id);
    const panels = new Map((Array.isArray(layout.panels) ? layout.panels : []).slice(0, 40)
      .filter((item) => ids([item?.id]).length && Number.isFinite(item.x) && Number.isFinite(item.w))
      .map((item) => [item.id, fit({ ...item, h: Number.isFinite(item.h) ? Math.min(4000, item.h) : undefined })]));
    const name = typeof layout.name === 'string' ? layout.name.trim().slice(0, 30) : '';
    return [{ id: layout.id, name: name || `Layout ${i + 1}`, panels: [...panels.values()], phone: ids(layout.phone), small: ids(layout.small), removed: ids(layout.removed) }];
  });
}

const grid = (list) => list.map(([id, x, w]) => ({ id, x, w }));
const DEFAULTS = grid([
  ['toys', 0, 12], ['now', 0, 4], ['ossm', 4, 4], ['goal', 8, 4], ['queue', 0, 4], ['test', 8, 4], ['machine', 0, 4], ['scenes', 4, 4],
  ['sharing', 0, 6], ['live', 6, 6], ['tips', 0, 6], ['sites', 6, 6], ['show', 0, 12], ['log', 0, 12],
]);
const PHONE = ['toys', 'now', 'queue', 'machine', 'sharing', 'live', 'tips', 'goal', 'scenes', 'test', 'ossm', 'sites', 'show', 'log'];

/** To start from: what you need while setting up, and what you watch during a show. */
export const PRESETS = [
  { name: 'Prepare', title: 'The OSSM, test tips, scenes and sites on top', state: {
    panels: grid([['toys', 0, 12], ['ossm', 0, 4], ['test', 4, 4], ['scenes', 8, 4], ['machine', 8, 4], ['sites', 4, 4], ['sharing', 0, 6], ['log', 6, 6],
      ['now', 0, 4], ['queue', 4, 4], ['goal', 8, 4], ['tips', 0, 6], ['show', 6, 6], ['live', 0, 12]]),
    phone: ['toys', 'ossm', 'machine', 'test', 'sites', 'scenes', 'sharing', 'log', 'now', 'queue', 'goal', 'tips', 'live', 'show'],
    small: ['now', 'queue', 'goal', 'tips', 'show'],
  } },
  { name: 'Live', title: 'The queue, tips, goal and scenes on top', state: {
    panels: grid([['toys', 0, 12], ['now', 0, 4], ['goal', 4, 4], ['scenes', 8, 4], ['queue', 0, 4], ['tips', 4, 8], ['machine', 0, 4], ['sharing', 0, 6], ['live', 6, 6], ['show', 0, 12],
      ['ossm', 0, 4], ['test', 4, 4], ['sites', 8, 4], ['log', 0, 12]]),
    phone: ['toys', 'now', 'queue', 'machine', 'live', 'tips', 'goal', 'scenes', 'sharing', 'show', 'ossm', 'test', 'sites', 'log'],
    small: ['ossm', 'test', 'sites', 'log'],
  } },
];

/**
 * Makes every `.panel` of `root` movable, starting from `saved`. `changed(state)` is called after every change.
 * Returns status(id, text, warn): what a minimised panel shows next to its title, use(saved): another layout,
 * state(), reset(), removed(): the panels that can be added again, add(id), moving(): whether the pointer holds a panel, and lock(on): nothing can be moved or resized.
 */
export function setupPanels({ root, saved, changed }) {
  const narrow = matchMedia('(max-width: 900px)');
  const panels = new Map([...root.querySelectorAll(':scope > .panel')].map((panel) => [panel.dataset.panel, panel]));
  let state = restore(saved, DEFAULTS, PHONE);
  let locked = false;
  let moving = null; // { id, left, top, layout, width?, height? } while the pointer holds a panel
  const marker = document.createElement('div');
  marker.className = 'panel-marker';

  const urgent = new Set(); // removed, but there while it needs an answer
  const isGone = (id) => state.removed.includes(id) && !urgent.has(id);
  const isSmall = (id) => state.small.includes(id);
  const layoutNow = () => (narrow.matches ? state.phone.map((id) => ({ id, x: 0, w: COLUMNS })) : state.panels);
  const heightOf = (id) => {
    const panel = panels.get(id);
    return !panel || panel.hidden || isGone(id) ? null : panel.offsetHeight;
  };

  function keep(layout) {
    if (narrow.matches) state.phone = layout.map(({ id }) => id);
    else state.panels = layout;
    draw();
    changed(state);
  }

  function draw() {
    const layout = moving?.layout ?? layoutNow();
    const unit = (root.clientWidth + GAP) / COLUMNS;
    for (const { id, w, h } of layout) {
      const panel = panels.get(id);
      const small = isSmall(id);
      const fixed = !narrow.matches && !small && h;
      panel.classList.toggle('small', small);
      panel.classList.toggle('gone', isGone(id));
      panel.classList.toggle('fixed', Boolean(fixed));
      const button = panel.querySelector('.panel-size');
      button.setAttribute('aria-expanded', !small);
      button.title = small ? 'Show' : 'Minimise';
      panel.style.width = `${(moving?.id === id && moving.width) || w * unit - GAP}px`;
      panel.style.height = moving?.id === id && moving.height ? `${moving.height}px` : fixed ? `${h}px` : '';
    }
    // Read the heights after all widths are set
    const places = pack(layout, heightOf);
    let bottom = 0;
    for (const [id, at] of places) {
      const { style } = panels.get(id);
      const held = moving?.id === id;
      style.transform = `translate(${held ? moving.left : at.x * unit}px, ${held ? moving.top : at.y}px)`;
      bottom = Math.max(bottom, at.y + at.height);
      if (held) Object.assign(marker.style, { transform: `translate(${at.x * unit}px, ${at.y}px)`, width: `${at.w * unit - GAP}px`, height: `${at.height}px` });
    }
    root.style.height = `${bottom}px`;
    root.classList.add('ready');
    if (!moving) order(layout);
  }
  /** Tab follows the order on the screen, where a browser can move an element without reloading it. */
  function order(layout) {
    if (!root.moveBefore) return;
    layout.forEach(({ id }, i) => { if (root.children[i] !== panels.get(id)) root.moveBefore(panels.get(id), root.children[i] ?? null); });
  }

  /** Follows the pointer until it lets go. `move(dx, dy)` gets how far it went, scrolling included. */
  function hold(event, id, move) {
    const panel = panels.get(id);
    const start = { x: event.clientX, y: event.clientY, scroll: scrollY };
    let pointer = start;
    let frame;
    const step = () => {
      const top = document.getElementById('top')?.getBoundingClientRect().bottom ?? 0;
      const speed = pointer.y < top + 30 ? pointer.y - top - 30 : pointer.y > innerHeight - 50 ? pointer.y - innerHeight + 50 : 0;
      if (speed && moving) scrollBy(0, limit(speed / 3, -18, 18));
      const [dx, dy] = [pointer.x - start.x, pointer.y - start.y + scrollY - start.scroll];
      if (moving || Math.hypot(dx, dy) > 4) {
        panel.classList.add('held');
        root.classList.add('moving');
        root.append(marker);
        move(dx, dy);
        draw();
      }
      frame = requestAnimationFrame(step);
    };
    const follow = (e) => { pointer = { x: e.clientX, y: e.clientY }; };
    const stop = (e) => {
      if (e.type === 'keydown' && e.key !== 'Escape') return;
      if (e.type === 'blur' && e.target !== window) return; // only when the window itself loses it
      cancelAnimationFrame(frame);
      for (const [name, listener] of listeners) removeEventListener(name, listener, true);
      const layout = moving?.layout;
      moving = null;
      panel.classList.remove('held');
      root.classList.remove('moving');
      marker.remove();
      if (layout && e.type === 'pointerup') keep(layout);
      else draw();
    };
    const listeners = [['pointermove', follow], ['pointerup', stop], ['pointercancel', stop], ['blur', stop], ['keydown', stop]];
    for (const [name, listener] of listeners) addEventListener(name, listener, true);
    event.preventDefault(); // no text selection
    frame = requestAnimationFrame(step);
  }

  function startMove(event, id) {
    if (locked) return;
    const from = pack(layoutNow(), heightOf).get(id);
    const unit = (root.clientWidth + GAP) / COLUMNS;
    hold(event, id, (dx, dy) => {
      const left = from.x * unit + (narrow.matches ? 0 : dx);
      const top = from.y + dy;
      moving = { id, left, top, layout: place(layoutNow(), id, { x: left / unit }, top, heightOf) };
    });
  }
  function startResize(event, id, edges) {
    if (locked) return;
    const from = pack(layoutNow(), heightOf).get(id);
    const unit = (root.clientWidth + GAP) / COLUMNS;
    hold(event, id, (dx, dy) => {
      const change = {};
      let left = from.x * unit;
      let width = from.w * unit - GAP;
      if (edges.includes('e')) {
        width = limit(width + dx, MIN_WIDTH * unit - GAP, (COLUMNS - from.x) * unit - GAP);
        change.w = (width + GAP) / unit;
      }
      if (edges.includes('w')) {
        const moved = limit(dx, -left, (from.w - MIN_WIDTH) * unit);
        left += moved;
        width -= moved;
        change.x = Math.round(left / unit);
        change.w = from.x + from.w - change.x;
      }
      const height = edges.includes('s') ? Math.max(MIN_HEIGHT, from.height + dy) : null;
      if (height) change.h = height;
      moving = { id, left, top: from.y, width, height, layout: place(layoutNow(), id, change, from.y, heightOf) };
    });
  }

  function keyboard(event, id) {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step || locked || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const [dx, dy] = step;
    const layout = layoutNow();
    const here = pack(layout, heightOf).get(id);
    if (narrow.matches && (dx || event.shiftKey)) return;
    if (event.shiftKey) {
      if (dy && isSmall(id)) return;
      keep(place(layout, id, dx ? { w: here.w + dx } : { h: here.height + dy * HEIGHT_STEP }, here.y, heightOf));
    } else if (dx) keep(place(layout, id, { x: here.x + dx }, here.y, heightOf));
    else {
      const others = [...pack(layout.filter((item) => item.id !== id), heightOf).values()].filter((at) => overlap(at, here));
      const other = dy < 0 ? others.filter((at) => at.y + at.height / 2 <= here.y).at(-1) : others.find((at) => at.y + at.height / 2 > here.y);
      if (other) keep(place(layout, id, {}, dy < 0 ? other.y : other.y + other.height / 2, heightOf));
    }
    panels.get(id).querySelector('.panel-grip').focus();
    panels.get(id).scrollIntoView({ block: 'nearest' });
  }

  const element = (tag, props) => Object.assign(document.createElement(tag), props);
  for (const [id, panel] of panels) {
    const head = panel.querySelector('.panel-head');
    const name = head.querySelector('h2').textContent;
    const grip = element('button', { type: 'button', className: 'panel-grip', textContent: '⠿', title: 'Drag to move. With the keyboard: arrows move, Shift and arrows resize' });
    grip.setAttribute('aria-label', `Move ${name}`);
    grip.onkeydown = (event) => keyboard(event, id);
    const size = element('button', { type: 'button', className: 'panel-size', onclick: () => {
      state.small = isSmall(id) ? state.small.filter((other) => other !== id) : [...state.small, id];
      draw();
      changed(state);
    } });
    size.setAttribute('aria-label', `Show ${name}`);
    head.prepend(grip);
    head.querySelector('h2').after(element('span', { className: 'panel-status' }));
    const remove = element('button', { type: 'button', className: 'panel-remove', textContent: '×', title: 'Remove from the dashboard', onclick: () => {
      state.removed = [...state.removed.filter((other) => other !== id), id];
      draw();
      changed(state);
    } });
    remove.setAttribute('aria-label', `Remove ${name}`);
    head.append(size, remove);
    head.addEventListener('pointerdown', (event) => {
      if (event.button || event.target.closest('button:not(.panel-grip), a, input, select, label, #info-tip')) return;
      // With a finger only the grip drags: the rest of the title scrolls the page
      if (event.pointerType !== 'mouse' && event.target !== grip) return;
      if (locked) return;
      startMove(event, id);
      grip.focus({ preventScroll: true });
    });
    for (const edges of ['w', 'e', 's', 'se']) {
      const edge = element('div', { className: `panel-edge ${edges}`, title: edges === 's' ? 'Drag to resize, double-click for automatic height' : 'Drag to resize' });
      edge.onpointerdown = (event) => { if (!event.button) startResize(event, id, edges); };
      if (edges.includes('s')) {
        edge.ondblclick = () => {
          if (locked) return;
          const at = pack(layoutNow(), heightOf).get(id);
          keep(place(layoutNow(), id, { h: undefined }, at.y, heightOf));
        };
      }
      panel.append(edge);
    }
  }

  function use(layout) {
    const next = restore(layout, DEFAULTS, PHONE);
    if (JSON.stringify(next) === JSON.stringify(state)) return;
    state = next;
    draw();
  }
  // Content that grows and a panel that appears
  const observer = new ResizeObserver(() => { if (!moving) draw(); });
  observer.observe(root);
  for (const panel of panels.values()) observer.observe(panel);
  narrow.addEventListener('change', draw);
  draw();
  // Only now: the first time the panels must not fly into place
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('animated')));

  /** Puts a removed panel back, below the others. */
  function add(id) {
    state.removed = state.removed.filter((other) => other !== id);
    state.small = state.small.filter((other) => other !== id);
    const last = (list, idOf) => [...list.filter((item) => idOf(item) !== id), ...list.filter((item) => idOf(item) === id)];
    state.panels = last(state.panels, (item) => item.id);
    state.phone = last(state.phone, (item) => item);
    draw();
    changed(state);
    const panel = panels.get(id);
    panel.querySelector('.panel-grip').focus({ preventScroll: true });
    panel.scrollIntoView({ block: 'center' });
  }
  /** `needed`: there is something to answer, so it shows even when it was removed. */
  function status(id, text, warn = false, needed = false) {
    if (needed !== urgent.has(id)) {
      if (needed) urgent.add(id); else urgent.delete(id);
      draw();
    }
    const field = panels.get(id).querySelector('.panel-status');
    if (field.textContent !== text) field.textContent = text;
    field.classList.toggle('warn', warn);
  }
  return {
    status, use, add,
    removed: () => [...panels].filter(([id]) => state.removed.includes(id)).map(([id, panel]) => ({ id, name: panel.querySelector('.panel-head h2').textContent, idle: panel.hidden })),
    state: () => state, moving: () => Boolean(moving),
    lock(on) { locked = on; root.classList.toggle('locked', on); },
    reset() { use(null); changed(state); },
  };
}
