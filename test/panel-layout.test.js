import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { createApi } from '../src/server/api.js';
import { editableSettings } from '../src/settings.js';
import { cleanLayouts, COLUMNS, fit, pack, place, PRESETS, restore } from '../public/panel-layout.js';

const heights = { a: 100, b: 200, c: 60, wide: 80, hidden: null };
const heightOf = (id) => heights[id];
const start = [{ id: 'a', x: 0, w: 4 }, { id: 'b', x: 4, w: 8 }, { id: 'hidden', x: 0, w: 12 }, { id: 'c', x: 0, w: 4 }, { id: 'wide', x: 0, w: 12 }];
const tops = (layout) => Object.fromEntries([...pack(layout, heightOf, 10)].map(([id, { y }]) => [id, y]));

function separate(layout) {
  const places = [...pack(layout, heightOf, 10).values()];
  for (const a of places) {
    assert.ok(a.x >= 0 && a.x + a.w <= COLUMNS);
    for (const b of places) if (a !== b) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.height + 10 <= b.y || b.y + b.height + 10 <= a.y);
  }
}

test('panels move up as far as they can', () => {
  assert.deepEqual(tops(start), { a: 0, b: 0, c: 110, wide: 210 });
});

test('a panel goes where it is put, and the others make room', () => {
  const ids = (layout) => layout.map(({ id }) => id);
  assert.deepEqual(tops(place(start, 'wide', {}, 0, heightOf, 10)), { wide: 0, a: 90, b: 90, c: 200 });
  assert.deepEqual(tops(place(start, 'a', {}, 45, heightOf, 10)), { c: 0, a: 70, b: 0, wide: 210 });
  assert.deepEqual(tops(place(start, 'c', { x: 6 }, 150, heightOf, 10)), { a: 0, b: 0, c: 210, wide: 280 });
  assert.deepEqual(ids(place(start, 'b', {}, 9999, heightOf, 10)).at(-1), 'b');
  // Wider: what was next to it goes below, it stays where it is
  assert.equal(tops(place(start, 'a', { w: 12 }, 0, heightOf, 10)).a, 0);
  assert.ok(ids(place(start, 'a', {}, 45, heightOf, 10)).includes('hidden'));
});

test('whatever is moved, nothing overlaps or gets lost', () => {
  let layout = start;
  let seed = 7;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 2000; i++) {
    const { id } = layout[random(layout.length)];
    layout = place(layout, id, { x: random(16) - 2, w: random(15), h: random(2) ? random(500) : undefined }, random(600) - 50, heightOf, 10);
    separate(layout);
    assert.equal(new Set(layout.map((item) => item.id)).size, start.length);
  }
});

test('a remembered layout survives new and broken panels', () => {
  const state = restore({ panels: [{ id: 'b', x: 99, w: 1, h: 5 }, { id: 'old', x: 0, w: 4 }, { id: 'a' }, null], small: ['b', 'old', 'b'], phone: ['c', 'c', 'nope'] }, start, ['a', 'b', 'c', 'wide', 'hidden']);
  assert.deepEqual(state.panels[0], { id: 'b', x: 9, w: 3, h: 96 });
  assert.deepEqual(state.panels.map(({ id }) => id).sort(), ['a', 'b', 'c', 'hidden', 'wide']);
  assert.deepEqual(state.small, ['b']);
  assert.deepEqual(state.removed, []); // an older layout shows everything
  assert.deepEqual(restore({ removed: ['c', 'old'] }, start, ['a']).removed, ['c']);
  assert.deepEqual(state.phone, ['c', 'a', 'b', 'wide', 'hidden']);
  for (const broken of [null, 'x', { panels: 'x', small: 3, phone: {} }]) assert.deepEqual(restore(broken, start, ['a']).panels, start);
  assert.deepEqual(fit({ id: 'a', x: 2.6, w: 4.4, h: undefined }), { id: 'a', x: 3, w: 4 });
});

test('layouts with a name are shared by every browser and not undone by an open settings page', async () => {
  const config = { ossm: {} };
  const app = createApp({ config, saveConfig: async () => {}, log: () => {} });
  const api = createApi({ app });
  const page = editableSettings(config);
  const post = async (body) => api({ method: 'POST', path: '/layouts', body });
  const layout = { id: 'abcdef1', name: ' Live ', ...PRESETS[1].state, extra: 1 };
  const before = app.layouts().version;
  const { layouts, version } = (await post({ layout })).body;
  assert.deepEqual(layouts, [{ id: 'abcdef1', name: 'Live', ...PRESETS[1].state, removed: [] }]);
  assert.ok(version > before);
  await post({ layout: { ...layout, name: 'On air', small: [], removed: ['log', 'log', 3] } });
  assert.deepEqual(app.layouts().layouts[0].removed, ['log']);
  assert.deepEqual(app.layouts().layouts.map(({ name, small }) => [name, small]), [['On air', []]]);
  await app.saveSettings({ ...page, panelLayouts: undefined });
  assert.equal(app.layouts().layouts.length, 1);
  assert.equal((await post({ layout: { name: 'no id' } })).status, 409);
  for (let i = 0; i < 9; i++) await post({ layout: { ...layout, id: `another${i}` } });
  assert.equal(app.layouts().layouts.length, 8);
  await post({ remove: 'abcdef1' });
  assert.equal(app.layouts().layouts.length, 7);
  await app.saveSettings({ ...page, panelLayouts: [layout] }); // from a backup
  assert.deepEqual(app.layouts().layouts.map(({ name }) => name), ['Live']);
  assert.deepEqual(cleanLayouts([{ id: 'abcdef1', panels: [{ id: 'now', x: 99, w: 1 }, { id: '<b>', x: 0, w: 4 }, null], phone: 'x' }]),
    [{ id: 'abcdef1', name: 'Layout 1', panels: [{ id: 'now', x: 9, w: 3 }], phone: [], small: [], removed: [] }]);
});

test('the layouts to start from know every panel of the page', async () => {
  const { readFile } = await import('node:fs/promises');
  const html = await readFile(new URL('../public/panel.html', import.meta.url), 'utf8');
  const all = [...html.matchAll(/data-panel="(\w+)"/g)].map(([, id]) => id).sort();
  for (const { state } of PRESETS) {
    assert.deepEqual(state.panels.map(({ id }) => id).sort(), all);
    assert.deepEqual([...state.phone].sort(), all);
  }
});
