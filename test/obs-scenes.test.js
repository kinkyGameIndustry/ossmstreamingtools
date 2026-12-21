import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApp } from '../src/app.js';
import { SceneSwitcher } from '../src/engine/scene-switcher.js';
import { createApi } from '../src/server/api.js';
import { editableSettings, validateSettings } from '../src/settings.js';
import { connectObs } from '../public/obs-scenes.js';

function setup({ level = 4, scene = 'Main' } = {}) {
  let time = 0;
  const sent = [];
  const logs = [];
  const switcher = new SceneSwitcher({ send: (name) => sent.push(name), log: (_, text) => logs.push(text), now: () => time });
  const on = (name) => switcher.report({ level, scene: name, scenes: ['Main', 'Close', 'Wide'] });
  on(scene);
  const wait = (seconds) => { for (let i = 0; i < seconds * 10; i++) { time += 100; if (time % 10_000 === 0) on(switcher.info.scene); switcher.tick(); } };
  return { switcher, sent, logs, on, wait };
}

test('a scene shows for its time, counted from when it is there, and goes back', () => {
  const { switcher, sent, on, wait } = setup();
  assert.equal(switcher.show({ name: 'Close', seconds: 5 }), null);
  on('Main'); // a transition is running
  wait(4);
  on('Close');
  wait(4.8);
  assert.deepEqual(sent, ['Close']);
  wait(0.4);
  assert.deepEqual(sent, ['Close', 'Main']);
  wait(60);
  assert.equal(sent.length, 2);
});

test('scenes after each other go back to where the first one started', () => {
  const { switcher, sent, on, wait } = setup();
  switcher.show({ name: 'Close', seconds: 5 });
  on('Close');
  wait(3);
  switcher.show({ name: 'Close', seconds: 5 }); // longer
  wait(3);
  switcher.show({ name: 'Wide', seconds: 5 });
  on('Close'); // late report of the scene it leaves
  on('Wide');
  wait(5.1);
  assert.deepEqual(sent, ['Close', 'Wide', 'Main']);
  switcher.show({ name: 'Close', seconds: 5 }); // before OBS reported being back
  on('Close');
  wait(5.1);
  assert.deepEqual(sent.slice(3), ['Close', 'Main']);
  switcher.show({ name: 'Main', seconds: 5 }); // already there
  assert.equal(sent.length, 5);
});

test('a scene the performer chooses stays', () => {
  for (const early of [true, false]) {
    const { switcher, sent, on, wait } = setup();
    switcher.show({ name: 'Close', seconds: 5 });
    if (!early) on('Close');
    on('Wide');
    wait(30);
    assert.deepEqual(sent, ['Close']);
  }
  const { switcher, sent, on, wait } = setup();
  switcher.show({ name: 'Close', seconds: 5 });
  on('Close');
  on('Main'); // back by hand: do not switch later either
  wait(30);
  assert.deepEqual(sent, ['Close']);
});

test('what can not be shown is reported, not sent', () => {
  const low = setup({ level: 2 });
  assert.match(low.switcher.show({ name: 'Close', seconds: 5 }), /Page permissions/);
  const { switcher, sent, logs } = setup();
  assert.match(switcher.show({ name: 'Gone', seconds: 5 }), /no scene/);
  switcher.seen = -Infinity;
  assert.match(switcher.show({ name: 'Close', seconds: 5 }), /not open/);
  assert.deepEqual([sent, low.sent], [[], []]);
  assert.equal(logs.length, 2);
});

function makeApp(extra) {
  const config = JSON.parse(readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'));
  Object.assign(config, { tipMenu: [], goals: [], sites: { test: { tokenValue: 1 } } }, extra);
  const saved = [];
  const app = createApp({ config, saveConfig: async () => saved.push(structuredClone(config)), log: () => {} });
  const scenes = [];
  app.engine.on('cue', ({ scene }) => scenes.push(scene.name));
  let n = 0;
  return { app, config, saved, scenes, tip: (tokens) => app.addTip({ site: 'test', id: `t${++n}`, user: 'a', tokens }) };
}
const steps = [[{ seconds: 10, toys: [{ id: 'default', name: 'Toy', intensity: 0.3 }] }]];

test('an action shows its scene when it starts, a goal without a reward at once, and a big tip only without one of its own', () => {
  const scene = (name, at) => ({ name, seconds: 10, at });
  const { app, scenes, tip } = makeApp({
    toys: { route: 'toys' },
    tipMenu: [
      { type: 'action', name: 'Start', min: 10, max: 19, mode: 'queue', steps, scene: scene('Close') },
      { type: 'action', name: 'Tip', min: 20, max: 29, mode: 'queue', steps, scene: scene('Wide', 'tip') },
      { type: 'action', name: 'Only', min: 30, max: 39, mode: 'queue', steps: [], scene: scene('Alone') },
      { type: 'action', name: 'Control', type: 'control', min: 40, max: 49, mode: 'queue', seconds: 60, toys: steps[0][0].toys, scene: scene('Turn') },
    ],
    goals: [{ name: 'Goal', tokens: 1000, steps: [], scene: scene('Party') }],
    tipScene: { name: 'Big', from: 100, seconds: 5 },
  });
  const { engine } = app;
  tip(10);
  assert.deepEqual(scenes, []); // on hold
  tip(20);
  tip(30);
  assert.deepEqual(scenes.splice(0), ['Wide', 'Alone']);
  engine.resume();
  for (let i = 0; i < 5; i++) engine.tick(100);
  assert.deepEqual(scenes.splice(0), ['Close']); // once
  tip(40);
  engine.remote.approve([...engine.remote.grants.keys()][0]);
  engine.clearQueue();
  tip(99);
  assert.deepEqual(scenes.splice(0), []);
  tip(100);
  assert.deepEqual(scenes.splice(0), ['Big']);
  tip(900);
  assert.deepEqual(scenes.splice(0), ['Party']);
});

test('scenes survive saving and are checked', () => {
  const base = { ...editableSettings({}), limits: {} };
  const item = { type: 'action', name: 'A', min: 1, max: 2, steps: [], scene: { name: 'Close', seconds: 99999, extra: 1 } };
  const good = validateSettings({ ...base, tipMenu: [item], goals: [{ name: 'G', tokens: 5, scene: { name: 'X', at: 'tip', seconds: 1 } }], tipScene: { name: 'Big', from: 50, seconds: 8 } });
  assert.deepEqual(good.errors, []);
  assert.deepEqual(good.settings.tipMenu[0].scene, { name: 'Close', seconds: 3600, at: 'start' });
  assert.deepEqual(good.settings.goals[0].scene, { name: 'X', seconds: 3, at: 'tip' });
  assert.deepEqual(good.settings.tipScene, { name: 'Big', seconds: 8, from: 50 });
  const bad = validateSettings({ ...base, tipMenu: [{ ...item, scene: { name: '' } }], tipScene: {} });
  assert.equal(bad.errors.length, 3);
  assert.equal(validateSettings(base).settings.tipScene, null);
});

test('the overlay reports OBS through the API and gets the scene to show', async () => {
  const { app } = makeApp({});
  const handle = createApi({ app });
  const sent = [];
  app.engine.on('obs-scene', ({ name }) => sent.push(name));
  assert.equal((await handle({ method: 'GET', path: '/obs' })).body.connected, false);
  await handle({ method: 'POST', path: '/obs', body: { level: 4, scene: 'Main', scenes: ['Main', 'Close', 7] } });
  const { body } = await handle({ method: 'GET', path: '/obs' });
  assert.deepEqual([body.connected, body.canSwitch, body.scenes], [true, true, ['Main', 'Close']]);
  assert.equal((await handle({ method: 'POST', path: '/obs-test', body: { name: 'Close' } })).status, 200);
  assert.equal((await handle({ method: 'POST', path: '/obs-test', body: { name: 'No' } })).status, 409);
  assert.deepEqual(sent, ['Close']);
});

test('the overlay asks OBS only what it may, and does nothing in a browser', async () => {
  assert.equal(connectObs({ obs: undefined, report: assert.fail })({ name: 'x' }), undefined);
  const switched = [];
  const listeners = {};
  let level = 1;
  const obs = {
    getControlLevel: (answer) => answer(level), getCurrentScene: (answer) => answer({ name: 'Main' }),
    getScenes: (answer) => answer(['Main']), setCurrentScene: (name) => switched.push(name),
  };
  const reports = [];
  const original = globalThis.setInterval;
  globalThis.setInterval = () => 0;
  const show = connectObs({ obs, target: { addEventListener: (name, listener) => { listeners[name] = listener; } }, report: async (state) => reports.push(state) });
  globalThis.setInterval = original;
  await new Promise(setImmediate);
  level = 4;
  listeners.obsSceneChanged();
  await new Promise(setImmediate);
  assert.deepEqual(reports, [{ level: 1, scene: '', scenes: [] }, { level: 4, scene: 'Main', scenes: ['Main'] }]);
  show({ name: 'Close' });
  assert.deepEqual(switched, ['Close']);
});

test('the attachment chosen in the panel is saved and not undone by an open settings page', async () => {
  const item = (id) => ({ id, name: id, image: 'data:image/png;base64,AAAA' });
  const { app, config, saved } = makeApp({ attachments: [item('abcdef1'), item('abcdef2')], attachment: 'abcdef1' });
  const handle = createApi({ app });
  const post = (id) => handle({ method: 'POST', path: '/attachments', body: { id } });
  const before = app.engine.snapshot().attachments;
  assert.equal((await post('abcdef2')).status, 200);
  assert.equal(saved.at(-1).attachment, 'abcdef2');
  assert.deepEqual(app.engine.snapshot().attachments, { ...before, selected: 'abcdef2' });
  const { attachment, ...page } = editableSettings(config);
  assert.equal((await app.saveSettings(page)).settings.attachment, 'abcdef2');
  assert.notEqual(app.engine.snapshot().attachments.version, before.version);
  assert.equal((await post('nope')).status, 409);
  assert.equal((await post('')).status, 200);
  assert.equal(app.engine.attachment, null);
  assert.equal((await app.saveSettings({ ...page, attachment: 'abcdef1' })).settings.attachment, 'abcdef1');
  assert.deepEqual((await handle({ method: 'GET', path: '/attachments' })).body.items.length, 2);
});

test('a scene button switches at once and stays there', async () => {
  const { switcher, sent, on, wait } = setup();
  switcher.show({ name: 'Close', seconds: 5 });
  on('Close');
  assert.equal(switcher.go('Wide'), null);
  on('Wide');
  wait(30);
  assert.deepEqual(sent, ['Close', 'Wide']); // not back to Main
  switcher.show({ name: 'Close', seconds: 5 });
  on('Close');
  switcher.go('Close'); // the scene of a tip, now for good
  wait(30);
  assert.deepEqual(sent.slice(2), ['Close', 'Close']);
  assert.match(switcher.go('Gone'), /no scene/);
  assert.match(setup({ level: 2 }).switcher.go('Wide'), /Page permissions/);
  let told = 0;
  switcher.changed = () => { told += 1; };
  switcher.seen = -Infinity;
  switcher.tick();
  switcher.tick();
  assert.equal(told, 1); // the panel hears once that OBS is gone
});
