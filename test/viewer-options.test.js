import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { TipEngine } from '../src/engine/engine.js';
import { editableSettings, validateSettings } from '../src/settings.js';
import { controlLine } from '../public/goal-steps.js';
import { toyPatternLevel } from '../public/toy-patterns.js';
import { decodeVoice, encodeVoice } from '../public/live-media.js';

const PATTERNS = ['Simple Stroke', 'Deeper', 'Torque'];
const PICTURE = 'data:image/jpeg;base64,AAAA';

function setup(config) {
  let now = 1000;
  const sent = [];
  const info = {
    connected: true, inControl: true, hello: { patterns: PATTERNS.map((name) => ({ name })) },
    status: { homing: 'homed', motor: 'ready' }, state: { engine: 'ready', pattern: null },
  };
  const machine = Object.assign(new EventEmitter(), {
    info,
    patternIndex: (name) => (PATTERNS.includes(name) ? PATTERNS.indexOf(name) : null),
    patternName: (i) => PATTERNS[i],
    play(i) { info.state = { engine: 'playing', pattern: i }; return true; },
    pause() { info.state = { ...info.state, engine: 'paused' }; return true; },
    resume() { info.state = { ...info.state, engine: 'playing' }; return true; },
    stopMachine: () => true,
    set(values) { sent.push(values); return true; },
  });
  const engine = new TipEngine({
    limits: { maxSpeed: 1, minDepth: 0.1, maxDepth: 0.9, maxStroke: 0.9 }, toys: { route: 'both', maxIntensity: 0.8 }, ...config,
  }, machine, { now: () => now, resumeDelayMs: 0 });
  engine.hold = null;
  const run = (seconds) => { for (let i = 0; i < seconds * 10; i++) { now += 100; engine.tick(100); } };
  const start = (tokens = 10) => {
    engine.addTip({ tokens, user: 'amy' });
    const grant = [...engine.remote.grants.values()].at(-1);
    engine.remote.claim(grant);
    engine.remote.presence(grant, true);
    run(0.2);
    return grant;
  };
  return { engine, sent, run, start };
}
const control = (extra = {}) => ({ type: 'control', name: 'Link', min: 1, max: 99, seconds: 60,
  ossm: { maxSpeed: 0.5 }, toys: [{ id: 'bp:a', name: 'A', intensity: 0.5 }, { id: 'bp:b', name: 'B', intensity: 1 }], ...extra });

test('a tip menu action with steps runs them in order, and adding time repeats them', () => {
  const toy = (id) => [{ id, name: id, intensity: 0.4 }];
  const { engine, run } = setup({ tipMenu: [{ name: 'Two', min: 1, max: 99, mode: 'stack', steps: [
    [{ seconds: 2, toys: toy('bp:a') }], [{ seconds: 3, toys: toy('bp:b') }],
  ] }] });
  engine.addTip({ tokens: 10 });
  run(0.1);
  engine.addTip({ tokens: 10 });
  assert.equal(engine.queue.length, 0);
  const order = [];
  for (let i = 0; i < 120 && engine.current; i++) {
    const id = engine.current.item.toyOutputs[0].id;
    if (order.at(-1) !== id) order.push(id);
    run(0.1);
  }
  assert.deepEqual(order, ['bp:a', 'bp:b', 'bp:a', 'bp:b']);
  assert.equal(engine.snapshot().tipMenu[0].seconds, 5);
});

test('a viewer drives the OSSM and several toys, each within its own maximum', () => {
  const { engine, sent, run, start } = setup({ tipMenu: [control()],
    remoteControl: { approval: 'auto', maxSpeed: 0.8, toyPatterns: ['Pulse', 'Wave'], minDepth: 0.4, maxDepth: 0.7, maxStroke: 0.9, depth: 0.7, stroke: 0.9 } });
  const grant = start();
  const { remote } = engine;
  const view = remote.view(grant);
  assert.deepEqual(view.patterns, ['Simple Stroke', 'Deeper'], 'Torque is not a mode');
  assert.deepEqual(view.toys.map(({ name, pattern }) => [name, pattern]), [['A', 'Pulse'], ['B', 'Pulse']]);
  assert.ok(!JSON.stringify(view).includes('bp:'), 'no device ids for the viewer');
  assert.equal(remote.input(grant, { speed: 1, toys: { 0: { level: 1 }, 1: { level: 0.5, pattern: 'Steady' } } }), null);
  run(20);
  assert.equal(engine.commanded.speed, 0.5, 'the maximum of this link');
  for (const { depth, stroke } of sent) if (depth !== undefined) assert.ok(depth <= 0.7 && !(stroke > depth));
  assert.ok(Math.abs(engine.commanded.depth - engine.commanded.stroke - 0.4) < 1e-6, 'never back past the start of the range');
  assert.deepEqual(remote.toyOutputs(grant, 0).map(({ intensity }) => intensity), [0.5, 0.5]);
  assert.deepEqual(remote.toyOutputs(grant, 1).map(({ intensity }) => intensity), [0, 0], 'a rhythm that is off is refused');
  assert.equal(engine.runningAction, engine.current);
  remote.presence(grant, false);
  assert.ok(grant.toys.every(({ level }) => level === 0));
});

test('with the speed slider off the starting speed stays', () => {
  const { engine, run, start } = setup({ tipMenu: [control()], remoteControl: { approval: 'auto', speedSlider: false, speed: 0.2 } });
  const grant = start();
  engine.remote.input(grant, { speed: 1 });
  run(5);
  assert.equal(engine.commanded.speed, 0.2);
});

test('a goal gives its control link to whoever reaches it; devices that are off are left out', () => {
  const { engine } = setup({ goals: [{ name: 'Party', tokens: 100, control: control() }] });
  engine.addTip({ tokens: 60, user: 'amy' });
  assert.equal(engine.remote.grants.size, 0);
  engine.addTip({ tokens: 60, user: 'bob' });
  const [grant] = engine.remote.grants.values();
  assert.deepEqual([grant.user, grant.name, grant.status, grant.toys.length], ['bob', 'Party', 'pending', 2]);

  const ossmOnly = setup({ toys: { route: 'ossm' }, tipMenu: [control({ ossm: undefined })] });
  ossmOnly.engine.addTip({ tokens: 5 });
  assert.equal(ossmOnly.engine.remote.grants.size, 0);
  assert.equal(ossmOnly.engine.recentTips[0].item, null);
});

test('camera and sound only pass during the turn, in the directions that are on', () => {
  const { engine, start } = setup({ tipMenu: [control()], remoteControl: { approval: 'auto', webcam: true, audio: 'performer' } });
  const { remote } = engine;
  const pictures = [];
  engine.on('webcam', (image) => pictures.push(image));
  assert.equal(remote.performerMedia({ frame: PICTURE }).live, false);
  const grant = start();
  remote.performerMedia({ frame: PICTURE, audio: 'AAAA' });
  assert.deepEqual(pictures, [PICTURE, PICTURE]);
  const first = remote.viewerMedia(grant, { frame: PICTURE, audio: 'BBBB', since: 0 });
  assert.deepEqual([first.live, first.frame, first.audio], [true, PICTURE, ['AAAA']]);
  const next = remote.viewerMedia(grant, { since: first.seq });
  assert.deepEqual([next.frame, next.audio], [undefined, []], 'nothing twice');
  const mine = remote.performerMedia({ since: 0 });
  assert.deepEqual([mine.frame, mine.audio], [null, []], 'the viewers cam and the viewer’s voice are off');

  remote.configure({ webcam: true, viewerCam: true, audio: 'viewer' });
  remote.viewerMedia(grant, { frame: PICTURE, audio: 'BBBB' });
  assert.deepEqual([remote.performerMedia({ since: 0 }).frame, remote.performerMedia({ since: 0 }).audio], [PICTURE, ['BBBB']]);
  assert.equal(remote.viewerMedia(grant, { frame: 'data:text/html;base64,AAAA', since: 0 }).frame, PICTURE);
  engine.setHold('paused');
  assert.deepEqual([remote.viewerMedia(grant, { since: 0 }).frame, remote.performerMedia({}).frame], [null, null]);
  remote.performerMedia({ frame: null });
  assert.equal(pictures.at(-1), null);
});

test('chat works both ways, limits a flood and ends with the link', () => {
  const { engine, start } = setup({ tipMenu: [control()], remoteControl: { approval: 'auto', chat: true } });
  const { remote } = engine;
  const grant = start();
  assert.equal(remote.handle(grant, 'chat', { text: ' hi ' }).status, 200);
  assert.equal(remote.say(grant, 'performer', 'hello'), null);
  assert.deepEqual(remote.handle(grant, 'chat', {}).body.messages.map(({ from, text }) => [from, text]), [['viewer', 'hi'], ['performer', 'hello']]);
  assert.equal(remote.view(grant).chat, 2);
  for (let i = 0; i < 5; i++) remote.say(grant, 'viewer', 'x');
  assert.equal(remote.handle(grant, 'chat', { text: 'x' }).status, 409);
  remote.revoke(grant.id);
  assert.match(remote.say(grant, 'performer', 'x'), /ended/);
});

test('every control link has its own viewer settings, separate from the shared ones', () => {
  const viewer = (extra) => ({ allow: 'patterns', manual: false, speedSlider: true, patterns: [], toyPatterns: [], maxSpeed: 0.3, minDepth: 0, maxDepth: 0.5,
    maxStroke: 0.5, speed: 0.2, depth: 0.4, stroke: 0.3, webcam: false, viewerCam: false, audio: 'off', chat: false, ...extra });
  const small = control({ name: 'Small', min: 1, max: 9, ossm: {}, viewer: viewer({ patterns: ['Deeper'], toyPatterns: ['Wave'], maxSpeed: 0.1, speed: 0.1 }) });
  const big = control({ name: 'Big', min: 10, max: 99, ossm: {}, viewer: viewer({ manual: true, maxSpeed: 0.8, minDepth: 0.3, maxDepth: 0.8, webcam: true, viewerCam: true, audio: 'both', chat: true }) });
  const config = { tipMenu: [small, big], remoteControl: { approval: 'auto', maxSpeed: 0.35 } };
  const { engine, start, run } = setup(config);
  const { remote } = engine;
  assert.deepEqual([remote.features().webcam, remote.features().audio, remote.features().chat], [true, 'both', true], 'what at least one link offers');

  const first = start(5);
  const view = remote.view(first);
  assert.deepEqual([view.patterns, view.toyPatterns, view.manual, view.chat, view.media.webcam], [['Deeper'], ['Wave'], null, null, false]);
  remote.performerMedia({ frame: PICTURE, audio: 'AAAA' });
  const media = remote.viewerMedia(first, { frame: PICTURE, audio: 'BBBB', since: 0 });
  assert.deepEqual([media.frame, media.audio], [null, []], 'nothing of the camera or microphone reaches a link without them');
  assert.deepEqual([remote.performerMedia({ since: 0 }).frame, remote.performerMedia({ since: 0 }).audio], [null, []]);
  assert.equal(remote.handle(first, 'chat', { text: 'hi' }).status, 409);
  assert.match(remote.input(first, { mode: 'manual' }), /not available/);
  remote.input(first, { speed: 1 });
  run(5);
  assert.equal(engine.commanded.speed, 0.1);
  assert.equal(remote.list()[0].offers.webcam, false);
  remote.revoke(first.id);

  const second = start(20);
  assert.deepEqual([remote.view(second).patterns.length, Number(remote.view(second).manual.from.toFixed(6)), remote.view(second).max.speed], [2, 0.3, 0.8]);
  assert.equal(remote.viewerMedia(second, { since: 0 }).frame, null, 'nothing is left over from before this turn');
  remote.performerMedia({ frame: PICTURE });
  assert.equal(remote.viewerMedia(second, { since: 0 }).frame, PICTURE);
  assert.equal(remote.handle(second, 'chat', { text: 'hi' }).status, 200);
  remote.input(second, { speed: 1 });
  // Lowering the limit of this link reaches the viewer who has it now
  engine.configure({ ...config, toys: { route: 'both' }, tipMenu: [small, { ...big, viewer: { ...big.viewer, maxSpeed: 0.2, webcam: false } }] });
  run(1);
  assert.ok(engine.commanded.speed <= 0.2);
  assert.equal(remote.viewerMedia(second, { since: 0 }).frame, null);

  const { settings, errors } = validateSettings({ ...editableSettings({}), tipMenu: [small, { ...big, viewer: { ...big.viewer, audio: 'loud', maxSpeed: 9, minDepth: 0.9 } }] });
  assert.deepEqual(settings.tipMenu[0].viewer, small.viewer);
  assert.deepEqual([settings.tipMenu[1].viewer.audio, settings.tipMenu[1].viewer.maxSpeed], ['off', 1]);
  assert.match(errors.join(), /Tip menu line 2: the start of the range/);
});

test('steps, control devices and viewer options survive saving; older control rows are understood', () => {
  const base = editableSettings({});
  const { settings, errors } = validateSettings({ ...base,
    tipMenu: [control({ min: 1, max: 9 }), { name: 'S', min: 10, max: 19, steps: [[{ seconds: 5, toys: [{ id: 'default', name: 'D', intensity: 2 }] }]] }],
    goals: [{ name: 'G', tokens: 5, control: control() }],
    remoteControl: { webcam: true, audio: 'loud', chat: true, toyPatterns: ['Wave', 'x'], minDepth: 0.2, maxDepth: 0.6 } });
  assert.deepEqual(errors, []);
  assert.deepEqual(settings.tipMenu[0].ossm, { maxSpeed: 0.5 });
  assert.equal(settings.tipMenu[0].toys.length, 2);
  assert.equal(settings.tipMenu[1].steps[0][0].toys[0].intensity, 1);
  assert.equal(settings.goals[0].control.seconds, 60);
  const { webcam, webcamPreview, webcamObs, audio, toyPatterns } = settings.remoteControl;
  assert.deepEqual([webcam, webcamPreview, webcamObs, audio, toyPatterns], [true, true, false, 'off', ['Wave']]);
  const wrong = validateSettings({ ...base, remoteControl: { minDepth: 0.7, maxDepth: 0.5 },
    tipMenu: [{ name: 'E', min: 1, max: 2, steps: [] }, { type: 'control', name: 'C', min: 3, max: 4, toys: [] }] }).errors;
  assert.equal(wrong.length, 3);
  assert.deepEqual(controlLine({ toyControl: true, seconds: 30 }, 0.3), { seconds: 30, toys: [{ id: 'default', name: 'Default toy', intensity: 0.3 }] });
  assert.deepEqual(controlLine({ seconds: 30 }), { seconds: 30, ossm: {}, toys: [] });
});

test('rhythms stay between off and full, and speech survives the trip', () => {
  for (const name of ['Steady', 'Pulse', 'Wave', 'Climb', 'Tease', 'unknown']) {
    for (let t = 0; t < 20; t += 0.25) assert.ok(toyPatternLevel(name, t) >= 0 && toyPatternLevel(name, t) <= 1);
  }
  const samples = [0, 0.01, -0.01, 0.5, -0.5, 1, -1];
  decodeVoice(encodeVoice(samples)).forEach((value, i) => assert.ok(Math.abs(value - samples[i]) < 0.03, `${value} ${samples[i]}`));
});

test('front of queue runs next, behind earlier front tips, for actions and control links', () => {
  const action = (name, min, mode) => ({ name, min, max: min, pattern: 'Simple Stroke', speed: 0.2, depth: 0.5, stroke: 0.3, seconds: 5, mode });
  const tipMenu = [action('Normal', 1, 'queue'), action('First', 2, 'front'), control({ name: 'Link', min: 3, max: 3, mode: 'front' })];
  const { engine, run } = setup({ tipMenu, remoteControl: { approval: 'auto' } });
  const tip = (tokens) => engine.addTip({ site: 'test', tokens, user: 'u' });
  const names = () => engine.snapshot().queue.map(({ name }) => name);
  tip(1);
  run(1);
  assert.equal(engine.current.item.name, 'Normal');
  for (const tokens of [1, 2, 3, 2]) tip(tokens);
  assert.equal(engine.current.item.name, 'Normal', 'the current action keeps running');
  assert.deepEqual(names(), ['First', 'Link', 'First', 'Normal']);
  // A skipped viewer turn goes to the end, also one that came in at the front
  engine.skipCurrent();
  run(0.3);
  engine.skipCurrent();
  run(0.3);
  assert.equal(engine.current.item.name, 'Link');
  engine.skipCurrent();
  assert.deepEqual(names(), ['First', 'Normal', 'Link']);

  const { settings, errors } = validateSettings({ ...editableSettings({}), tipMenu });
  assert.deepEqual(errors, []);
  assert.deepEqual(settings.tipMenu.map(({ mode }) => mode), ['queue', 'front', 'front']);
});

test('the performer moves and removes waiting actions', () => {
  const { engine, run } = setup({
    tipMenu: [
      { id: 'a', name: 'Move', min: 1, max: 5, pattern: 'Simple Stroke', seconds: 10 },
      { id: 'f', name: 'First', min: 6, max: 9, pattern: 'Simple Stroke', seconds: 10, mode: 'front' },
      { name: 'Control', min: 10, max: 20, type: 'control', seconds: 60 },
    ],
    remoteControl: { approval: 'auto' },
  });
  const tip = (user, tokens = 1) => engine.addTip({ tokens, user });
  const users = () => engine.queue.map(({ user }) => user).join();
  const id = (user) => engine.queue.find((action) => action.user === user).id;
  tip('now'); run(0.2);
  for (const user of ['ann', 'bob', 'cas']) tip(user);
  tip('dee', 10);
  assert.equal(users(), 'ann,bob,cas,dee');
  assert.equal(engine.moveInQueue({ id: id('cas'), before: id('ann') }), null);
  assert.equal(engine.moveInQueue({ id: id('ann'), before: null }), null);
  assert.equal(users(), 'cas,bob,dee,ann');
  tip('fay', 6); // paid to go first, behind what the performer put there
  assert.equal(users(), 'cas,fay,bob,dee,ann');
  const grant = engine.queue.find((action) => action.grant).grant;
  const { ahead, startsIn } = engine.remote.view(grant);
  assert.equal(ahead, 4);
  assert.ok(startsIn > 35 && startsIn <= 40);
  assert.equal(engine.snapshot().queue[3].startsIn, startsIn);
  assert.equal(engine.removeFromQueue({ id: id('dee') }), null);
  assert.equal(grant.status, 'revoked');
  assert.equal(users(), 'cas,fay,bob,ann');
  assert.match(engine.removeFromQueue({ id: 999 }), /no longer/);
  assert.match(engine.moveInQueue({ id: id('bob'), before: 999 }), /changed/);
  assert.match(engine.moveInQueue({}), /no longer/);
  assert.equal(engine.current.user, 'now');
});

test('a tip tells the overlay its effect and the goals it reaches', () => {
  const { engine } = setup({
    tipMenu: [{ name: 'Move', min: 1, max: 5, pattern: 'Simple Stroke', seconds: 10, effect: 'hearts' }],
    goals: [{ name: 'One', tokens: 10, effect: 'fireworks' }, { name: 'Two', tokens: 10 }, { name: 'Between', min: 40, max: 50, effect: 'coins' }],
  });
  const tips = [];
  engine.on('tip', ({ effect, goals }) => tips.push([effect, goals]));
  for (const tokens of [5, 45]) engine.addTip({ tokens, user: 'ann' });
  assert.deepEqual(tips, [['hearts', []], ['coins', [{ name: 'One', effect: 'fireworks' }, { name: 'Two', effect: null }]]]);
});
