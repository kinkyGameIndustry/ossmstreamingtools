import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApp } from '../src/app.js';

function makeApp(pages, extra = {}) {
  const config = JSON.parse(readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'));
  config.sources = { chaturbate: { enabled: false, url: '' }, pages, ...extra };
  const saved = [];
  const app = createApp({ config, saveConfig: async () => saved.push(JSON.parse(JSON.stringify(config))), log: () => {}, features: { viewerLinks: false, pageTips: true } });
  return { app, config, saved };
}

test('page tips only count from the own room, in one tab per site', () => {
  const { app } = makeApp({ stripchat: { enabled: true, room: 'Anna' }, cam4: { enabled: false, room: 'anna' } });
  const tip = (extra) => app.addPageTip({ site: 'stripchat', room: 'anna', tokens: 30, user: 'bob', id: String(Math.random()), ...extra }, 1);

  assert.equal(app.addPageTip({ site: 'stripchat', room: 'someone-else', tokens: 30, user: 'bob' }, 1).reason, 'room');
  assert.equal(tip().accepted, true);
  assert.equal(app.addPageTip({ site: 'stripchat', room: 'anna', tokens: 30, user: 'bob' }, 2).reason, 'other-tab');
  assert.equal(tip({ tokens: 2.5 }).reason, 'tokens');
  assert.equal(tip({ tokens: -1 }).reason, 'tokens');
  assert.equal(app.addPageTip({ site: 'cam4', room: 'anna', tokens: 30 }, 3).reason, 'off');
  assert.equal(app.addPageTip({ site: 'evil', room: 'anna', tokens: 30 }, 3).reason, 'site');
  // The same tip id twice counts once
  assert.equal(tip({ id: 'x1' }).accepted, true);
  assert.equal(tip({ id: 'x1' }).accepted, false);

  // When the tab closes, another tab may take over
  app.pageGone(1);
  assert.equal(app.addPageTip({ site: 'stripchat', room: 'anna', tokens: 30, user: 'bob' }, 2).accepted, true);
  const [status] = app.sourcesStatus();
  assert.deepEqual({ ...status, lastAt: undefined }, { site: 'stripchat', kind: 'page', room: 'anna', connected: true, state: 'reading', tips: 3, tokens: 90, lastAt: undefined, seenRoom: null, seenPath: null });
  assert.equal(app.engine.recentTips[0].via, 'page');
  assert.equal(app.engine.recentTips[0].status, 'queued');
});

test("the site's broadcaster page counts as the own room", () => {
  const { app } = makeApp({ cam4: { enabled: true, room: 'anna' } });
  assert.equal(app.pageSeen(5, { site: 'cam4', room: '', broadcast: true, chat: true }).reading, true);
  assert.equal(app.pageSeen(6, { site: 'cam4', room: 'bob', broadcast: false, chat: true }).reason, 'room');
});

test('with the Events API on, Chaturbate tips are not read from the page as well', async () => {
  const { app } = makeApp({ chaturbate: { enabled: true, room: 'anna' } }, { chaturbate: { enabled: true, url: 'https://eventsapi.chaturbate.com/events/anna/x/' } });
  const original = globalThis.fetch;
  globalThis.fetch = () => new Promise(() => {});
  try {
    app.start();
    assert.equal(app.addPageTip({ site: 'chaturbate', room: 'anna', tokens: 30 }, 1).reason, 'api');
  } finally {
    app.stop();
    globalThis.fetch = original;
  }
});

test('connection settings: secrets stay, are never sent back, and control rows are refused without viewer links', async () => {
  const { app, config } = makeApp({});
  config.ossm.key = 'k'.repeat(43);
  const page = app.getSettings();
  assert.equal(page.settings.connection.keySet, true);
  assert.equal(JSON.stringify(page).includes('k'.repeat(43)), false);
  assert.equal(page.features.viewerLinks, false);
  assert.equal(page.settings.tipMenu.some((i) => i.type === 'control'), false);

  const body = structuredClone(page.settings);
  body.connection.pages.bongacams = { enabled: true, room: 'anna' };
  body.connection.url = 'ws://192.168.1.42/ws';
  const result = await app.saveSettings(body);
  assert.deepEqual(result.errors, []);
  assert.equal(config.ossm.key, 'k'.repeat(43));
  assert.equal(config.ossm.url, 'ws://192.168.1.42/ws');
  assert.deepEqual(config.sources.pages.bongacams, { enabled: true, room: 'anna' });
  app.link.stop();

  body.connection.pages.cam4 = { enabled: true, room: '' };
  body.tipMenu.push({ type: 'control', name: 'Control', min: 5000, max: 6000, seconds: 60 });
  body.connection.key = 'too short';
  const refused = await app.saveSettings(body);
  assert.ok(refused.errors.some((e) => /room name on cam4/.test(e)));
  assert.ok(refused.errors.some((e) => /access key/.test(e)));
  assert.ok(refused.errors.some((e) => /Control by tipper/.test(e)));
});

test('the control room lists every switched-on source, also without an open tab, and how each tip ran', () => {
  const { app } = makeApp({ bongacams: { enabled: true, room: 'anna' }, cam4: { enabled: false, room: 'anna' } });
  assert.deepEqual(app.sourcesStatus().map((s) => [s.site, s.state, s.tips]), [['bongacams', 'no-tab', 0]]);
  app.pageSeen(4, { site: 'bongacams', room: 'anna', chat: false });
  assert.equal(app.sourcesStatus()[0].state, 'no-chat');
  assert.equal(app.onTip({ tokens: 1 }), null);
  assert.equal(app.engine.recentTips[0].via, 'test');
  assert.equal(app.engine.recentTips[0].status, 'none'); // below the tip menu
});

test('an Events API that can not be reached shows its error', async () => {
  const { app } = makeApp({}, { chaturbate: { enabled: true, url: 'https://eventsapi.chaturbate.com/events/anna/x/' } });
  const original = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 401 });
  try {
    app.start();
    await new Promise((r) => setTimeout(r, 20));
    const [api] = app.sourcesStatus();
    assert.equal(api.kind, 'api');
    assert.equal(api.state, 'error');
    assert.equal(api.error, 'HTTP 401');
  } finally {
    app.stop();
    globalThis.fetch = original;
  }
});

test('an open tab on another room says which room it shows, until the right one reads', () => {
  const { app } = makeApp({ cam4: { enabled: true, room: 'anna' } });
  assert.equal(app.pageSeen(7, { site: 'cam4', room: 'Anna_Live', path: '/Anna_Live', chat: true }).reason, 'room');
  let [status] = app.sourcesStatus();
  assert.equal(status.state, 'wrong-room');
  assert.equal(status.seenRoom, 'Anna_Live');
  // The broadcaster page counts whatever its address
  assert.equal(app.pageSeen(7, { site: 'cam4', room: '', broadcast: true, chat: true }).reading, true);
  [status] = app.sourcesStatus();
  assert.equal(status.state, 'reading');
  // The same tab goes to another room: right away no longer read
  app.pageSeen(7, { site: 'cam4', room: 'bob', path: '/bob', chat: true });
  assert.equal(app.sourcesStatus()[0].state, 'wrong-room');
  assert.equal(app.addPageTip({ site: 'cam4', room: 'bob', tokens: 30 }, 7).accepted, false);
  app.pageGone(7);
  assert.equal(app.sourcesStatus()[0].state, 'no-tab');
});
