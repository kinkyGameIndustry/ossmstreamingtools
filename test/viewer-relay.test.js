import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApp } from '../src/app.js';
import { viewerRelay } from '../src/engine/viewer-relay.js';

test('toy viewer has a private lease, limited intensity and no OSSM commands', async t => {
  const config = JSON.parse(readFileSync(new URL('../config.example.json', import.meta.url)));
  config.toys = { route: 'toys', provider: 'xtoys', webhook: 'demo', maxIntensity: 0.2 };
  config.tipMenu = [{ type:'control', toyControl:true, name:'Toy', min:1, max:20, seconds:30 }];
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (_, init) => {
    sent.push(JSON.parse(init.body).intensity);
    return new Response(null, { status: 204 });
  });
  const app = createApp({ config, log: () => {} });
  const relay = viewerRelay(app.engine, app.link);
  t.after(() => { relay.disconnect(); return app.stop(); });
  app.start();
  await app.toyCommand({ action: 'test' });
  assert.equal(app.startPlayback('start'), null);
  app.addTip({ tokens: 10, user: 'test' });
  const [grant] = app.engine.remote.grants.values();
  const call = (route, body) => relay.handle({ route, token: grant.token, body });
  assert.equal(call('claim', {}).status, 404);
  app.engine.remote.approve(grant.id);
  const { secret } = call('claim', {}).body;
  assert.equal(call('claim', {}).status, 409);
  assert.equal(call('input', { secret: 'wrong', speed: 1 }).status, 403);
  const view = call('poll', { secret }).body.view;
  assert.equal(view.toyControl, true);
  // Saved before toys had their own maximum: the viewer's speed limit still applies
  assert.equal(grant.toys[0].max, app.engine.remote.maxValues().speed);
  assert.deepEqual(view.toys, [{ name: 'Default toy', level: 0, pattern: 'Steady' }]);
  assert.deepEqual(view.patterns, []);
  assert.equal(call('input', { secret, mode: 'manual' }).status, 409);
  assert.equal(call('input', { secret, toys: { 0: { level: 1 } } }).status, 200);
  await new Promise(resolve => setTimeout(resolve, 320));
  assert.equal(sent.at(-1), 20);
  assert.equal(app.engine.current.grant, grant);
  relay.disconnect();
  assert.equal(grant.status, 'revoked');
  assert.equal(call('input', { secret, speed: 1 }).status, 409);
  await new Promise(resolve => setTimeout(resolve, 210));
  assert.equal(sent.at(-1), 0);
});
