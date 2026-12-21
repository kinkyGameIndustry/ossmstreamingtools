import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classicElements, cleanElements, cleanMotor, motorLook, clockLines, dragBox, elementsOf, FONTS, HEIGHT, MAX_ELEMENTS, STYLES, THEMES, timerText, TYPES, WIDTH } from '../public/overlay-layout.js';
import { editableSettings, validateSettings } from '../src/settings.js';
import { createEventHub } from '../src/server/api.js';
import { createApp } from '../src/app.js';
import { readFileSync } from 'node:fs';

const inside = ({ x, y, w, h }) => x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= WIDTH && y + h <= HEIGHT;

test('every ready-made style fits on the canvas, without elements on top of each other, and survives saving', () => {
  for (const [name, { theme, accent, accent2, elements }] of Object.entries(STYLES)) {
    assert.ok(Object.hasOwn(THEMES, theme));
    assert.ok(elements.every(inside), name);
    for (const a of elements) {
      for (const b of elements) {
        assert.ok(a === b || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${name}: ${a.type} and ${b.type}`);
      }
    }
    const { settings, errors } = validateSettings({ ...editableSettings({}), overlay: { theme, accent, accent2, elements } });
    assert.deepEqual(errors, []);
    assert.deepEqual(settings.overlay.elements, elements);
    assert.deepEqual([settings.overlay.theme, settings.overlay.accent], [theme, accent]);
  }
});

test('an overlay from before keeps its corner, size and parts until it is edited', () => {
  const { settings } = validateSettings({ ...editableSettings({}), overlay: { side: 'right', scale: 2, showMenu: true, showTips: false, showStroke: false } });
  assert.equal(settings.overlay.elements, null);
  const elements = elementsOf(settings.overlay);
  assert.deepEqual(elements.map(({ type }) => type), ['status', 'goal', 'menu']);
  assert.ok(elements.every((element) => inside(element) && element.x + element.w === WIDTH - 32 && element.w === 840));
  assert.ok(classicElements({ scale: 2.5, showMenu: true }).every(inside));
  assert.deepEqual(elementsOf({ elements: [] }), [], 'an empty overlay stays empty');
});

test('elements from outside are limited to known kinds, options and the canvas', () => {
  const [machine, text, toys, ...rest] = cleanElements([
    { type: 'machine', id: 'a', x: 5000, y: -5, w: 99999, h: 'x', direction: 'constructor', attachment: 'yes', extra: 1 },
    { type: 'text', id: 'a', x: 1, y: 2, w: 3, h: 4, text: 'x'.repeat(500), opacity: 0 },
    { type: 'toys', id: '"><', x: 0, y: 0, colors: ['red', '#ABCDEF'] },
    { type: '__proto__' }, null, 7,
  ]);
  assert.equal(rest.length, 0);
  assert.ok([machine, text, toys].every(inside));
  assert.deepEqual([machine.direction, machine.attachment, machine.extra], ['right', false, undefined]);
  assert.deepEqual([text.text.length, text.opacity], [300, 20]);
  assert.equal(new Set([machine.id, text.id, toys.id]).size, 3);
  assert.match(toys.id, /^[a-z0-9]+$/);
  assert.deepEqual([toys.colors[0], toys.colors[1], toys.colors.length], ['#ff4fa3', '#abcdef', 6]);
  assert.equal(cleanElements(new Array(60).fill({ type: 'text' })).length, MAX_ELEMENTS);
  const { settings } = validateSettings({ ...editableSettings({}), overlay: { accent: 'url(x)', theme: 'toString' } });
  assert.deepEqual([settings.overlay.accent, settings.overlay.theme], ['#ff4fa3', 'glass']);
});

test('dragging moves and resizes within the canvas, snaps, and keeps proportions on request', () => {
  const box = { x: 100, y: 100, w: 200, h: 100 };
  assert.deepEqual(dragBox(box, 'move', 50, 20).box, { x: 150, y: 120, w: 200, h: 100 });
  assert.deepEqual(dragBox(box, 'move', -900, 9000).box, { x: 0, y: 980, w: 200, h: 100 });
  const snapped = dragBox(box, 'move', -64, 3, [], { reach: 10 });
  assert.deepEqual([snapped.box.x, snapped.lines.x, snapped.lines.y], [32, 32, undefined]);
  assert.equal(dragBox(box, 'move', 0, 196, [{ x: 900, y: 300, w: 50, h: 50 }], { reach: 10 }).box.y, 300, 'lines up with another element');
  assert.deepEqual(dragBox(box, 'e', 60, 60).box, { x: 100, y: 100, w: 260, h: 100 });
  assert.deepEqual(dragBox(box, 'nw', 500, 500).box, { x: 284, y: 184, w: 16, h: 16 }, 'never inside out');
  assert.deepEqual(dragBox(box, 'se', 200, 0, [], { ratio: true }).box, { x: 100, y: 100, w: 400, h: 200 });
  assert.ok(inside(dragBox(box, 'nw', -900, -900, [], { ratio: true }).box));
});

test('the overlay gets the level of every toy, and the attachment only when an element shows it', () => {
  const config = JSON.parse(readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'));
  config.toys = { route: 'both', provider: 'buttplug', maxIntensity: 0.5 };
  config.attachments = [{ id: 'abcdef', name: 'One', lengthCm: 12, image: 'data:image/png;base64,AAAA' }];
  config.attachment = 'abcdef';
  const app = createApp({ config, saveConfig: () => {}, log: () => {} });
  const events = [];
  const hub = createEventHub(app, (event, data) => events.push([event, data]));
  app.toyLevels = () => [{ id: 'a', name: 'Lush', level: 0.4 }];
  assert.equal(Object.fromEntries(hub.initial()).attachment, null);
  app.engine.emit('toy-levels');
  app.engine.emit('toy-levels');
  assert.deepEqual(events, [['toys', [{ id: 'a', name: 'Lush', level: 0.4 }]]], 'sent once per change');
  app.engine.overlay = { elements: cleanElements([{ type: 'machine', attachment: true }]) };
  app.engine.emit('change');
  assert.deepEqual(events.at(-1), ['attachment', { image: 'data:image/png;base64,AAAA', lengthCm: 12, rotation: 0, x: 0, y: 0, flipX: 0, flipY: 0 }]);
  return app.stop();
});

test('own styles and pictures are saved, and unusable ones are refused', () => {
  const image = 'data:image/gif;base64,AAAA';
  const all = cleanElements(Object.keys(TYPES).map((type) => ({ type, picture: 'picture1' })));
  const style = { id: 'style1', name: 'Friday', theme: 'neon', font: 'lobster', accent: '#112233', accent2: '#445566', elements: all };
  const save = (extra) => validateSettings({ ...editableSettings({}), ...extra });
  const { settings, errors } = save({ overlayStyles: [style, style, { id: 'x' }], overlayPictures: [{ id: 'picture1', name: 'Logo', image }] });
  assert.deepEqual(errors, []);
  assert.deepEqual(settings.overlayStyles, [style]);
  assert.deepEqual(settings.overlayPictures, [{ id: 'picture1', name: 'Logo', image }]);
  assert.deepEqual(editableSettings(settings).overlayStyles, [style]);
  for (const bad of ['data:image/svg+xml;base64,AAAA', 'https://example.com/a.png', `data:image/png;base64,${'A'.repeat(500_000)}`]) {
    assert.match(save({ overlayPictures: [{ id: 'picture1', name: 'Logo', image: bad }] }).errors.join(), /picture "Logo" cannot be used/);
  }
  const large = Array.from({ length: 8 }, (_, i) => ({ id: `picture${i}`, name: 'Big', image: `data:image/png;base64,${'A'.repeat(480_000)}` }));
  assert.equal(save({ overlayPictures: large }).errors.length, 2, 'all together have a limit too');
  const [clock, timer, text] = cleanElements([{ type: 'clock', show: 'x', color: 'red' }, { type: 'timer', time: '25:00' }, { type: 'text', color: '#ABCDEF', font: 'toString' }]);
  assert.deepEqual([clock.show, clock.color, timer.time, text.color, text.font], ['both', '', '22:00', '#abcdef', 'standard']);
});

test('every element with words has its own font and text color', () => {
  const given = { font: 'lobster', color: '#ABCDEF' };
  for (const type of Object.keys(TYPES)) {
    const [element] = cleanElements([{ type, ...given }]);
    const [old] = cleanElements([{ type }]);
    if (['picture', 'stroke', 'machine'].includes(type)) assert.equal(element.font, undefined, type);
    else assert.deepEqual([element.font, element.color, old.font, old.color], ['lobster', '#abcdef', 'standard', ''], type);
  }
});

test('the motor has one look, for the overlay and the viewer page', () => {
  const text = { size: 100, width: 100, height: 100, x: 0, y: 0, rotation: 0, flipX: 0, flipY: 0, vertical: 0 };
  const plain = { color: '', label: '', font: 'standard', textColor: '', vents: true, text };
  assert.deepEqual(cleanMotor({ text: { size: 999, width: 'x', height: 60, x: -1.26, rotation: 45, flipX: true, vertical: true } }).text, { ...text, size: 200, height: 60, x: -1.3, rotation: 45, flipX: 1, vertical: 1 });
  assert.deepEqual(cleanMotor(), plain);
  assert.deepEqual(cleanMotor({ color: 'red', label: ' My\r\nshow ', font: 'toString', textColor: '#ABCDEF' }), { ...plain, label: 'My\nshow', textColor: '#abcdef' });
  assert.equal(cleanMotor({ label: 'x'.repeat(99) }).label.length, 40);
  // Saved when the words were still part of the OSSM element
  const elements = [{ type: 'machine', label: 'Hi', font: 'lobster', color: '#112233' }];
  const moved = { color: '', label: 'Hi', font: 'lobster', textColor: '#112233', vents: true, text };
  assert.equal(cleanMotor({ vents: false }).vents, false);
  assert.deepEqual(cleanMotor(undefined, elements), moved);
  assert.deepEqual(cleanMotor(plain, elements), plain, 'emptied later stays empty');
  assert.deepEqual(editableSettings({ overlay: { elements } }).overlay.motor, moved);
  const { settings } = validateSettings({ ...editableSettings({}), overlay: { elements } });
  assert.deepEqual([settings.overlay.motor, settings.overlay.elements[0].label], [moved, undefined]);
  assert.match(motorLook({ motor: moved, font: 'anton' }).fontFamily, /^ost-lobster,/);
  assert.match(motorLook({ motor: plain, font: 'bebas' }).fontFamily, /^ost-bebas,/);
  assert.deepEqual(motorLook({}), { color: '', label: '', textColor: '', vents: true, text, fontFamily: '' });
});

test('tip alerts and effects are limited to what exists', () => {
  const [alert] = cleanElements([{ type: 'alert', effect: 'toString', goalEffect: 'hearts', sound: 'x', entrance: 'drop', stay: 99, volume: -5, bigFrom: 0, amount: false, title: ' Hi ' }]);
  assert.deepEqual([alert.effect, alert.goalEffect, alert.sound, alert.entrance, alert.stay, alert.volume, alert.bigFrom, alert.amount, alert.title],
    ['none', 'hearts', 'none', 'drop', 15, 0, 1, false, 'Hi']);
  const steps = [[{ seconds: 5, toys: [], move: { pattern: 'Deeper' } }]];
  const { settings, errors } = validateSettings({ ...editableSettings({}),
    tipMenu: [{ name: 'A', min: 1, max: 5, steps, effect: 'confetti' }, { name: 'B', min: 6, max: 9, steps, effect: 'constructor' }, { type: 'control', name: 'C', min: 10, max: 20, ossm: {}, toys: [], effect: 'none' }],
    goals: [{ name: 'G', tokens: 5, effect: 'fireworks' }, { name: 'H', tokens: 5 }] });
  assert.deepEqual(errors, []);
  assert.deepEqual(settings.tipMenu.map(({ effect }) => effect), ['confetti', undefined, 'none']);
  assert.deepEqual(settings.goals.map(({ effect }) => effect), ['fireworks', undefined]);
});

test('clock and timer texts', () => {
  const now = new Date(2026, 11, 6, 0, 5, 9);
  const lines = (options) => clockLines(now, { show: 'both', hours: 'h24', seconds: false, dates: 'long', ...options });
  assert.deepEqual(lines(), ['00:05', 'Sunday 6 December']);
  assert.deepEqual(lines({ hours: 'h12', seconds: true, dates: 'dmy' }), ['12:05:09 AM', '06/12/2026']);
  assert.deepEqual([lines({ show: 'time' }), lines({ show: 'date', dates: 'iso' }), lines({ show: 'date', dates: 'short' })], [['00:05'], ['2026-12-06'], ['Sun 6 Dec']]);
  const timer = (mode, time, h, m, s = 0) => timerText(new Date(2026, 11, 6, h, m, s), { mode, time });
  assert.equal(timer('until', '22:00', 20, 30, 15), '1:29:45');
  assert.equal(timer('until', '22:00', 21, 59, 55), '0:05');
  assert.deepEqual([timer('until', '22:00', 22, 0), timer('until', '22:00', 23, 10)], ['0:00', '0:00'], 'stays at zero');
  assert.equal(timer('until', '01:00', 23, 0), '2:00:00', 'past midnight');
  assert.equal(timer('since', '23:30', 0, 15, 3), '45:03');
});

test('the overlay gets only the pictures it shows, once', () => {
  const config = JSON.parse(readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'));
  config.overlayPictures = [{ id: 'picture1', name: 'One', image: 'one' }, { id: 'picture2', name: 'Two', image: 'two' }];
  config.overlay = { elements: cleanElements([{ type: 'picture', picture: 'picture2' }]) };
  const app = createApp({ config, saveConfig: () => {}, log: () => {} });
  const events = [];
  const hub = createEventHub(app, (event, data) => { if (event === 'pictures') events.push(data); });
  assert.deepEqual(Object.fromEntries(hub.initial()).pictures, { picture2: 'two' });
  app.engine.emit('change');
  app.engine.emit('change');
  assert.deepEqual(events, [{ picture2: 'two' }]);
  assert.equal(JSON.stringify(app.engine.snapshot()).includes('"two"'), false, 'never in the snapshot');
  return app.stop();
});

test('every font to choose comes with the app, with its license', () => {
  const read = (file) => readFileSync(new URL(`../public/${file}`, import.meta.url));
  const css = String(read('overlay-fonts.css'));
  const licenses = String(read('fonts/LICENSES.txt'));
  const files = Object.fromEntries([...css.matchAll(/font-family:ost-([a-z]+); src:url\(fonts\/([a-z0-9-]+\.woff2)\)/g)].map(([, id, file]) => [id, file]));
  assert.deepEqual(Object.keys(files).sort(), Object.keys(FONTS).filter((id) => id !== 'standard').sort());
  for (const file of Object.values(files)) {
    assert.equal(String(read(`fonts/${file}`).subarray(0, 4)), 'wOF2');
    assert.ok(licenses.includes(`\n${file}\n`), file);
  }
  const save = (font) => validateSettings({ ...editableSettings({}), overlay: { font } }).settings.overlay.font;
  assert.deepEqual([save('pixel'), save('toString'), save()], ['pixel', 'standard', 'standard']);
});
