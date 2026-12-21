import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { SHOW_GAP_MS } from '../src/engine/show-history.js';
import { createApi } from '../src/server/api.js';
import { bestActions } from '../public/show-report.js';

const tipMenu = [{ name: 'Slow', min: 1, max: 50, steps: [[{ seconds: 5, toys: [], move: { pattern: 'Deeper' } }]] }];
function start(shows) {
  const saved = [];
  const app = createApp({
    config: { ossm: { url: 'ws://127.0.0.1:9/ws' }, sites: { cam4: { tokenValue: 1 } }, tipMenu },
    saveConfig: async () => {}, log: () => {}, shows, saveShows: async (data) => saved.push(structuredClone(data)),
  });
  const api = createApi({ app });
  return { app, saved, post: async (path, body) => (await api({ method: 'POST', path, body })), tip: (tokens, via) => app.addTip({ site: 'cam4', user: 'ann', tokens, via }) };
}

test('the show goes on after a restart', async () => {
  const first = start();
  first.tip(20);
  first.tip(30);
  await first.app.stop();
  assert.equal(first.saved.length, 1); // two tips, written once
  const { post, app } = start(first.saved[0]);
  const { summary, since } = (await post('/report', {})).body;
  assert.deepEqual([summary.tips, summary.points, since], [2, 50, first.saved[0].current.since]);
  assert.equal((await post('/shows', { id: 'x' })).status, 409);
  await app.stop();
  for (const broken of [{}, { shows: 'x', current: 3 }, { shows: [null, { id: 1 }], current: { tips: [null, { at: 'x' }] } }]) assert.deepEqual(start(broken).app.earlierShows(), []);
});

test('a finished show keeps its totals, without test tips, and can be renamed and deleted', async () => {
  const { app, post, tip, saved } = start();
  const version = app.showsVersion();
  await post('/report-reset');
  tip(10, 'test');
  await post('/report-reset');
  assert.deepEqual(app.earlierShows(), []); // nothing real to keep
  tip(10, 'test');
  tip(40);
  await post('/report-reset');
  tip(50);
  await post('/report-reset');
  const { shows } = (await post('/shows', { id: app.earlierShows()[1].id, name: ' Friday ' })).body;
  assert.deepEqual(shows.map(({ name, points, tips, actions }) => [name, points, tips, actions.length]), [['', 50, 1, 1], ['Friday', 40, 1, 1]]);
  assert.notEqual(shows[0].id, shows[1].id);
  assert.ok(app.showsVersion() > version);
  assert.equal((await post('/report', {})).body.summary.tips, 0);
  assert.equal((await post('/shows', { remove: shows[0].id })).body.shows.length, 1);
  assert.deepEqual((await post('/shows', { clear: true })).body.shows, []);
  await app.stop();
  assert.deepEqual(saved.at(-1).shows, []);
});

test('after a long time without tips the next one starts a new show', () => {
  const { app, tip } = start();
  tip(10);
  tip(10);
  assert.equal(app.earlierShows().length, 0);
  for (const item of app.engine.showTips) item.at -= SHOW_GAP_MS + 1000;
  tip(30);
  assert.deepEqual([app.earlierShows()[0].points, app.engine.report().summary.points], [20, 30]);
});

test('the best actions add up over shows', () => {
  const show = (...actions) => ({ actions: actions.map(([name, tips, points]) => ({ name, tips, points })) });
  assert.deepEqual(bestActions([show(['Slow', 5, 50], ['Fast', 1, 80]), show(['Slow', 2, 40])]),
    [{ name: 'Slow', tips: 7, points: 90, shows: 2 }, { name: 'Fast', tips: 1, points: 80, shows: 1 }]);
});
