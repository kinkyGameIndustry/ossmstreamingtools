import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApp } from '../src/app.js';
import { ButtplugLink } from '../src/toys/buttplug.js';

test('Buttplug v3 discovers vibration, selects the requested output and stops that device', async () => {
  const commands = [];
  class Socket {
    static OPEN = 1;
    readyState = 1;
    constructor() { queueMicrotask(() => this.onopen()); }
    close() { this.readyState = 3; }
    send(text) {
      const [type, message] = Object.entries(JSON.parse(text)[0])[0];
      commands.push([type, message]);
      const responses = {
        RequestServerInfo: { ServerInfo: { Id: message.Id, MessageVersion: 3, MaxPingTime: 0 } },
        RequestDeviceList: { DeviceList: { Id: message.Id, Devices: [{
          DeviceIndex: 7, DeviceName: 'Demo',
          DeviceMessages: { ScalarCmd: [{ ActuatorType: 'Inflate' }, { ActuatorType: 'Vibrate' }] },
        }] } },
      };
      queueMicrotask(() => this.onmessage({ data: JSON.stringify([responses[type] ?? { Ok: { Id: message.Id } }]) }));
    }
  }
  const link = new ButtplugLink(() => {}, Socket);
  await link.connect('ws://127.0.0.1:12345');
  await link.scan();
  assert.throws(() => link.select(7, 0), /available/);
  link.select(7, 1);
  await link.setLevel(link.selected, 0.1);
  await link.setLevel(link.selected, 0);
  assert.deepEqual(commands.map(([type]) => type), [
    'RequestServerInfo', 'RequestDeviceList', 'StartScanning', 'ScalarCmd', 'ScalarCmd',
  ]);
  assert.deepEqual(commands[3][1].Scalars, [{ Index: 1, ActuatorType: 'Vibrate', Scalar: 0.1 }]);
  assert.equal(commands[4][1].DeviceIndex, 7);
  assert.equal(commands[4][1].Scalars[0].Scalar, 0);
  link.receive({ DeviceRemoved: { Id: 0, DeviceIndex: 7 } });
  assert.equal(link.selected, null);
  link.close();
});

test('toy-only XToys tip runs without an OSSM, caps intensity, and stops on pause', async (t) => {
  const messages = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://webhook.xtoys.app/private-demo');
    messages.push(JSON.parse(options.body));
    return new Response(null, { status: 204 });
  });
  const config = JSON.parse(readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'));
  config.toys = { route: 'toys', provider: 'xtoys', webhook: 'private-demo', maxIntensity: 0.15 };
  const app = createApp({ config, saveConfig: () => {}, log: () => {} });
  t.after(() => app.stop());
  app.start();
  assert.equal(app.getSettings().settings.toys.webhook, '');
  assert.match(app.startPlayback('start'), /toy/);
  assert.equal(await app.toyCommand({ action: 'test' }), null);
  assert.equal(messages[0].intensity, 10);
  assert.equal(messages[0].seconds, 2);
  assert.equal(app.startPlayback('start'), null);
  app.addTip({ site: 'test', tokens: 25 });
  await new Promise((resolve) => setTimeout(resolve, 220));
  assert.equal(app.engine.current.item.name, 'Teasing');
  assert.equal(app.link.info.connected, false);
  assert.equal(messages.at(-1).intensity, 15);
  assert.ok(messages.at(-1).seconds <= 5);
  app.haltPlayback('pause');
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(messages.at(-1), { action: 'ost', intensity: 0, seconds: 0 });
});

test('two consecutive XToys actions at the same intensity each receive a fresh pulse', async (t) => {
  const { ToyOutput } = await import('../src/toys/output.js');
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    sent.push(JSON.parse(options.body));
    return new Response(null, { status: 204 });
  });
  const toys = new ToyOutput(() => {});
  toys.configure({ route: 'toys', provider: 'xtoys', webhook: 'private-demo', maxIntensity: 0.3 });
  await toys.command({ action: 'test' });
  toys.stop();
  toys.update(0.2, 1, { action: {} });
  await toys.pending;
  toys.update(0.2, 1, { action: {} });
  await toys.pending;
  assert.equal(sent.filter((event) => event.intensity === 20).length, 2);
  await toys.shutdown();
});

test('custom assignments start two outputs together, cap them individually, and stop only the removed channel', async () => {
  const { ToyOutput } = await import('../src/toys/output.js');
  const sent = [];
  const failures = [];
  const toys = new ToyOutput((message) => failures.push(message));
  toys.configure({ route: 'toys', provider: 'buttplug', maxIntensity: 0.4 });
  await toys.pending;
  toys.buttplug.ready = true;
  toys.buttplug.add({
    DeviceIndex: 2, DeviceName: 'Demo',
    DeviceMessages: { ScalarCmd: [{ ActuatorType: 'Vibrate' }, { ActuatorType: 'Vibrate' }] },
  });
  const [a, b] = toys.buttplug.outputs();
  toys.buttplug.setLevel = async (target, level) => sent.push([target.Index, level]);
  const action = (...toyOutputs) => ({ item: { toyOutputs } });
  toys.update(0.1, 10, { action: action({ id: a.id, intensity: 0.2 }, { id: b.id, intensity: 0.8 }) });
  await toys.pending;
  assert.deepEqual(sent, [[0, 0.2], [1, 0.4]]);
  toys.update(0.1, 10, { action: action({ id: b.id, intensity: 0.4 }) });
  await toys.pending;
  assert.deepEqual(sent.slice(2), [[0, 0]]);
  toys.update(0.1, 10, { action: action({ id: 'bp:missing', name: 'Missing toy', intensity: 0.2 }) });
  await toys.pending;
  assert.deepEqual(sent.slice(3), [[1, 0]]);
  assert.match(failures[0], /Missing toy/);
});

test('named XToys assignments use separate verified webhooks and stop together', async (t) => {
  const { ToyOutput } = await import('../src/toys/output.js');
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    sent.push([new URL(url).pathname, JSON.parse(options.body).intensity]);
    return new Response(null, { status: 204 });
  });
  const toys = new ToyOutput(() => {});
  toys.configure({ route: 'toys', provider: 'xtoys', maxIntensity: 1, webhooks: [
    { id: 'one', name: 'One', webhook: 'secret-one' }, { id: 'two', name: 'Two', webhook: 'secret-two' },
  ] });
  await toys.command({ action: 'test', target: 'xt:one' });
  await toys.command({ action: 'test', target: 'xt:two' });
  toys.stop();
  await toys.pending;
  sent.length = 0;
  toys.update(0, 10, { action: { item: { toyOutputs: [
    { id: 'xt:one', intensity: 0.25 }, { id: 'xt:two', intensity: 0.7 },
  ] } } });
  await toys.pending;
  assert.deepEqual(sent, [['/secret-one', 25], ['/secret-two', 70]]);
  await toys.shutdown();
  assert.deepEqual(sent.slice(2), [['/secret-one', 0], ['/secret-two', 0]]);
  assert.ok(!JSON.stringify(toys.status()).includes('secret-'));
});

test('settings preserve separate toy intensities, explicit no-toy actions and legacy defaults', async () => {
  const { validateSettings } = await import('../src/settings.js');
  const config = JSON.parse(readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'));
  config.tipMenu[0].toyOutputs = [
    { id: 'xt:one', name: 'One', intensity: 0.18 },
    { id: 'bp:["Other",0,"Vibrate"]', name: 'Other', intensity: 0.58 },
  ];
  config.tipMenu[1].toyOutputs = [];
  const { settings, errors } = validateSettings(config);
  assert.deepEqual(errors, []);
  assert.deepEqual(settings.tipMenu[0].toyOutputs, config.tipMenu[0].toyOutputs);
  assert.deepEqual(settings.tipMenu[1].toyOutputs, []);
  assert.equal(settings.tipMenu[2].toyOutputs, undefined);
});

test('Intiface assignments survive session index changes and reject ambiguous device names', () => {
  const link = new ButtplugLink(() => {});
  const device = (index, alias) => ({
    DeviceIndex: index, DeviceName: 'Demo', DeviceDisplayName: alias,
    DeviceMessages: { ScalarCmd: [{ ActuatorType: 'Vibrate' }] },
  });
  link.add(device(1, 'Left'));
  const [first] = link.outputs();
  link.receive({ DeviceRemoved: { Id: 0, DeviceIndex: 1 } });
  link.add(device(12, 'Left'));
  assert.equal(link.outputs()[0].id, first.id);
  link.add(device(13, 'Left'));
  assert.deepEqual(link.outputs(), []);
  link.add(device(13, 'Right'));
  assert.deepEqual(link.outputs().map(({ index }) => index), [12, 13]);
});

import { ToyOutput } from '../src/toys/output.js';

async function pair(route) {
  const failures = [];
  const sent = [];
  const toys = new ToyOutput(message => failures.push(message));
  toys.configure({ route, provider: 'buttplug', maxIntensity: 0.6 });
  await toys.pending;
  const link = toys.buttplug;
  link.ready = true;
  link.setLevel = async (target, level) => sent.push([target.index, level]);
  const add = (DeviceIndex, DeviceName) => link.receive({ DeviceAdded: {
    DeviceIndex, DeviceName, DeviceMessages: { ScalarCmd: [{ ActuatorType: 'Vibrate' }] },
  } });
  const remove = DeviceIndex => link.receive({ DeviceRemoved: { DeviceIndex } });
  add(1, 'Left');
  add(2, 'Right');
  const action = { item: { toyOutputs: link.outputs().map(o => ({ ...o, intensity: 0.3 })) } };
  const play = async () => { toys.update(0.3, 10, { action }); await toys.pending; };
  return { toys, link, failures, sent, play, add, remove };
}

test('removal stops the set, skipping preserves other assignments and excludes a returning toy', async () => {
  const { toys, failures, sent, play, add, remove } = await pair('toys');
  await play();
  remove(1);
  await toys.pending;
  assert.equal(toys.canPlay(), false);
  assert.match(failures[0], /Left/);
  assert.deepEqual(sent.at(-1), [2, 0]);
  await toys.command({ action: 'skip-missing' });
  assert.equal(toys.canPlay(), true);
  add(5, 'Left');
  await play();
  assert.deepEqual(toys.status().active.map(a => a.index), [2]);
  assert.equal(toys.status().devices.find(d => d.index === 5).outputs[0].skipped, true);
  await toys.command({ action: 'restore' });
  await play();
  assert.deepEqual(toys.status().active.map(a => a.index), [5, 2]);
});

test('waiting for the default requires explicit selection and never starts a toy', async () => {
  const { toys, link, sent, add, remove } = await pair('both');
  link.select(1, 0);
  remove(1);
  add(9, 'Left');
  assert.equal(toys.canPlay(), false);
  assert.equal(toys.status().recovery.needsDefault, true);
  await toys.command({ action: 'select', device: 9, output: 0 });
  assert.equal(toys.canPlay(), true);
  assert.deepEqual(sent, []);
});

test('server loss allows OSSM alone but cannot bypass a toy-only hold', async () => {
  for (const route of ['both', 'toys']) {
    const { toys, link, sent, play } = await pair(route);
    link.fail('Buttplug disconnected');
    assert.equal(toys.canPlay(), false);
    if (route === 'toys') {
      await assert.rejects(toys.command({ action: 'skip-missing' }), /No remaining/);
    } else {
      await toys.command({ action: 'skip-missing' });
      assert.equal(toys.canPlay(), true);
      await play();
      assert.deepEqual(sent, []);
      await toys.command({ action: 'restore' });
      assert.equal(toys.canPlay(), false);
    }
  }
});

test('the default toy can be assigned next to another toy, and the strongest wins when both are the same', async () => {
  const { ToyOutput } = await import('../src/toys/output.js');
  const toys = new ToyOutput(() => {});
  toys.configure({ route: 'toys', provider: 'buttplug', maxIntensity: 0.5 });
  await toys.pending;
  toys.buttplug.ready = true;
  toys.buttplug.add({
    DeviceIndex: 2, DeviceName: 'Demo',
    DeviceMessages: { ScalarCmd: [{ ActuatorType: 'Vibrate' }, { ActuatorType: 'Vibrate' }] },
  });
  toys.buttplug.setLevel = async () => {};
  const [a, b] = toys.buttplug.outputs();
  toys.buttplug.select(2, 0);
  const levels = (...toyOutputs) => {
    toys.update(0, 10, { action: { item: { toyOutputs } } });
    return toys.status().active.map(({ id, level }) => [id, level]);
  };
  assert.deepEqual(levels({ id: 'default', intensity: 0.2 }, { id: b.id, intensity: 0.3 }), [[a.id, 0.2], [b.id, 0.3]]);
  assert.deepEqual(levels({ id: 'default', intensity: 0.4 }, { id: a.id, intensity: 0.1 }), [[a.id, 0.4]]);
});
