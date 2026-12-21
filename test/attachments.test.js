import test from 'node:test';
import assert from 'node:assert/strict';
import { once, EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { validateSettings } from '../src/settings.js';
import { TipEngine } from '../src/engine/engine.js';
import { viewerRelay } from '../src/engine/viewer-relay.js';
import { startRemoteServer } from '../src/remote/server.js';
import { clearBackground, visibleBox } from '../public/attachments.js';
import { readTrace } from '../public/machine-view.js';

const IMAGE = 'data:image/webp;base64,UklGRg==';
const item = (extra) => ({ id: 'abcdef123456', name: 'One', lengthCm: 15, rotation: 0, x: 0, y: 0, flipX: 0, flipY: 0, image: IMAGE, ...extra });
const config = JSON.parse(readFileSync(new URL('../config.example.json', import.meta.url)));

test('attachments are validated and an unknown choice shows none', () => {
  const check = (attachments, attachment) => validateSettings({ ...config, attachments, attachment });
  const good = check([item({ lengthCm: 99 })], 'abcdef123456');
  assert.deepEqual(good.errors, []);
  assert.deepEqual(good.settings.attachments, [item({ lengthCm: 40 })]);
  assert.equal(good.settings.attachment, 'abcdef123456');
  const placed = check([item({ rotation: -33.26, x: 99, y: -1.26 })]).settings.attachments[0];
  assert.deepEqual([placed.rotation, placed.x, placed.y], [-33.5, 15, -1.3]);
  const { rotation, x, y, flipX, flipY, ...old } = item();
  assert.deepEqual(check([old]).settings.attachments, [item()], 'saved before it could be placed');
  assert.equal(check([item()], 'other').settings.attachment, '');
  for (const image of ['data:image/svg+xml;base64,AAAA', 'https://example.com/a.png', `${IMAGE}" onerror="x`, undefined, `data:image/png;base64,${'A'.repeat(56_000)}`]) {
    assert.match(check([item({ image })]).errors.join(), /Attachment 1: this picture/);
  }
  assert.match(check([item(), item()]).errors.join(), /twice/);
});

test('only the device that claimed the link gets the chosen picture, directly and through the helper', async (t) => {
  const machine = Object.assign(new EventEmitter(), { info: {}, canMove: () => false });
  const engine = new TipEngine({ ...config, attachments: [item()], attachment: 'abcdef123456' }, machine);
  const grant = engine.remote.create({ name: 'Control' }, { user: 'a' });
  engine.remote.approve(grant.id);
  const { secret } = engine.remote.claim(grant);
  assert.equal(engine.remote.view(grant).attachment, 'abcdef123456:15:0:0:0:0:0');
  assert.ok(!JSON.stringify(engine.remote.view(grant)).includes(IMAGE));
  const relay = viewerRelay(engine, machine);
  const server = startRemoteServer({ host: '127.0.0.1', port: 0, engine, link: machine });
  t.after(() => server.close());
  await once(server, 'listening');
  const direct = async (body) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/c/${grant.token}/attachment`, { method: 'POST', body: JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  for (const call of [direct, (body) => relay.handle({ token: grant.token, route: 'attachment', body })]) {
    assert.equal((await call({ secret: 'wrong' })).status, 403);
    assert.deepEqual(await call({ secret }), { status: 200, body: { attachment: { image: IMAGE, lengthCm: 15, rotation: 0, x: 0, y: 0, flipX: 0, flipY: 0 } } });
  }
  engine.configure({ ...config, attachments: [item({ rotation: 5, y: .4, flipX: 1 })], attachment: 'abcdef123456' });
  assert.equal(engine.remote.view(grant).attachment, 'abcdef123456:15:5:0:0.4:1:0', 'an open page gets the new position');
  engine.configure({ ...config, attachments: [item()], attachment: '' });
  assert.equal(engine.remote.view(grant).attachment, null);
  assert.deepEqual((await direct({ secret })).body, { attachment: null });
});

test('the scripts of the viewer page fit together', async (t) => {
  // They are put in one script, so a name that is used twice stops the whole page
  const { Script } = await import('node:vm');
  const server = startRemoteServer({ host: '127.0.0.1', port: 0, pagePath: new URL('../public-remote/control.html', import.meta.url), forward: async () => ({ status: 200, body: {} }) });
  t.after(() => server.close());
  await once(server, 'listening');
  const html = await (await fetch(`http://127.0.0.1:${server.address().port}/c/${'a'.repeat(24)}`)).text();
  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(([, source]) => source);
  assert.ok(scripts.join().includes('function createMachine'));
  for (const source of scripts) new Script(source);
});

test('a plain background is cleared around the object, not inside it', () => {
  const [W, R] = [[255, 255, 255, 255], [200, 0, 0, 255]];
  const rows = [[W, W, W, W, W], [W, R, R, R, W], [W, R, W, R, W], [W, R, R, R, W], [W, W, W, W, W], [W, W, W, W, W]];
  const image = { data: new Uint8ClampedArray(rows.flat(2)), width: 5, height: 6 };
  clearBackground(image);
  const alpha = (x, y) => image.data[(y * 5 + x) * 4 + 3];
  assert.deepEqual([alpha(0, 0), alpha(1, 1), alpha(2, 2), alpha(4, 5)], [0, 255, 255, 0]);
  assert.deepEqual(visibleBox(image), { left: 1, top: 1, width: 3, height: 3 });
});

test('a trace reads as depth and repeats after five seconds', () => {
  const depthAt = readTrace('0,36 60,0');
  assert.deepEqual([depthAt(0), depthAt(1.25), depthAt(2.5), depthAt(5)], [0, .5, 1, 0]);
});

test('dragging a frame moves, turns and resizes what is in it', async () => {
  const { placed, snapAngle } = await import('../public/place-frame.js');
  const start = { x: 1, y: 2, rotation: 10, size: 100, width: 100, height: 50, lengthCm: 10 };
  const frame = { cm: .1, angle: 0 };
  const round = (values) => Object.fromEntries(Object.entries(values).map(([key, value]) => [key, Math.round(value * 100) / 100]));
  assert.deepEqual(round(placed('move', start, [0, 0], [20, 10], frame)), { x: 3, y: 1 });
  assert.deepEqual(round(placed('turn', start, [10, 0], [0, 10], frame)), { rotation: 100 });
  assert.deepEqual(round(placed('e', start, [50, 0], [75, 9], frame, 'size')), { width: 150 });
  assert.deepEqual(round(placed('n', start, [0, -20], [5, -10], frame, 'size')), { height: 25 });
  assert.deepEqual(round(placed('se', start, [30, 40], [60, 80], frame, 'lengthCm')), { lengthCm: 20 });
  assert.deepEqual(round(placed('e', start, [0, 50], [0, 100], { cm: .1, angle: Math.PI / 2 }, 'size')), { width: 200 }, 'along its own side when turned');
  assert.deepEqual([snapAngle(88), snapAngle(-2), snapAngle(40), snapAngle(190), snapAngle(179)], [90, 0, 40, -170, 180]);
});
