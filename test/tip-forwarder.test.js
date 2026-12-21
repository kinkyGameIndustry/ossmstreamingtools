import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createApp } from '../src/app.js';
import { createApi } from '../src/server/api.js';
import { PARTS, writeBackup } from '../public/backup-file.js';
import { editableSettings } from '../src/settings.js';

/** A stand-in for Streamer.bot: notes what comes in. */
async function receiver(t) {
  const got = [];
  const state = { status: 204 };
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => { body += chunk; });
    request.on('end', () => {
      got.push({ path: request.url, method: request.method, body: body && JSON.parse(body) });
      if (request.url === '/GetActions') return response.end(JSON.stringify({ actions: [{ id: '1', name: 'Lights' }, { id: '2' }] }));
      response.statusCode = state.status;
      response.end();
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  return { got, state, url: `http://127.0.0.1:${server.address().port}` };
}
function start(forwards) {
  const logs = [];
  const config = { ossm: { url: 'ws://127.0.0.1:9/ws' }, sites: { cam4: { tokenValue: 1 } }, tipMenu: [], goals: [{ name: 'First', tokens: 30, steps: [] }], forwards };
  const app = createApp({ config, saveConfig: async () => {}, log: () => {} });
  app.engine.on('log', (level, text) => { if (/^Tips to/.test(text)) logs.push(`${level} ${text}`); });
  const idle = async () => { for (const { last } of app.forwardState().values()) await last; };
  return { app, config, logs, idle, api: createApi({ app }), tip: (tokens, extra) => app.addTip({ site: 'cam4', user: 'ann', message: 'hi', tokens, ...extra }) };
}
const bot = (url, extra) => ({ id: 'abcdef1', type: 'streamerbot', name: 'Bot', enabled: true, url, action: 'Lights', from: 10, names: true, tests: false, ...extra });
const hook = (url, extra) => ({ id: 'abcdef2', type: 'webhook', name: 'Hook', enabled: true, url: `${url}/secret`, from: 1, names: false, tests: true, ...extra });

test('tips reach Streamer.bot and a web address in order, each with its own choices', async (t) => {
  const { got, url } = await receiver(t);
  const { app, tip, idle } = start([bot(url), hook(url)]);
  tip(5);
  tip(40, { id: 'x' });
  tip(40, { id: 'x' }); // the same tip again
  tip(20, { via: 'test' });
  await idle();
  const [bots, hooks] = ['/DoAction', '/secret'].map((path) => got.filter((item) => item.path === path).map(({ body }) => body));
  assert.deepEqual(bots, [{ action: { name: 'Lights' }, args: { user: 'ann', site: 'cam4', tokens: 40, points: 40, message: 'hi', action: '', goals: 'First', test: false } }]);
  assert.deepEqual(hooks.map(({ user, message, tokens, goals, test: tried }) => [user, message, tokens, goals.length, tried]), [['anonymous', '', 5, 0, false], ['anonymous', '', 40, 1, false], ['anonymous', '', 20, 0, true]]);
  assert.deepEqual(app.forwardStatus().map(({ sent, error }) => [sent, error]), [[1, ''], [3, '']]);
});

test('a program that does not answer is reported once, and tips just go on', async (t) => {
  const { state, url } = await receiver(t);
  const { app, tip, idle, logs } = start([bot(url)]);
  state.status = 500;
  assert.equal(tip(20).accepted, true);
  tip(20);
  await idle();
  assert.match(app.forwardStatus()[0].error, /500/);
  state.status = 204;
  tip(20);
  await idle();
  assert.deepEqual(logs, ['warn Tips to “Bot”: it answered with error 500', 'info Tips to “Bot” arrive again']);
  const gone = start([bot('http://127.0.0.1:9')]);
  gone.tip(20);
  await gone.idle();
  assert.equal(gone.app.forwardStatus()[0].error, 'not reachable');
  for (let i = 0; i < 25; i++) gone.tip(20);
  assert.match(gone.app.forwardStatus()[0].error, /too slow/);
  await gone.idle();
});

test('programs are checked, and a web address stays secret', async (t) => {
  const { got, url } = await receiver(t);
  const { app, config, api } = start([hook(url)]);
  const page = editableSettings(config);
  assert.doesNotMatch(JSON.stringify(page), /secret/);
  assert.doesNotMatch(writeBackup({ ...page, forwards: config.forwards }, Object.keys(PARTS)), /secret|forwards/);
  const save = (forwards) => app.saveSettings({ ...page, forwards });
  assert.deepEqual((await save([...page.forwards, bot('127.0.0.1:7474/x')])).errors, []);
  assert.deepEqual(config.forwards.map((item) => item.url), [`${url}/secret`, 'http://127.0.0.1:7474']);
  const { forwards, ...rest } = page;
  await app.saveSettings(rest); // a page that does not know them
  assert.equal(config.forwards.length, 2);
  for (const bad of [bot('ftp://x'), bot('http://a:b@x'), bot('', {}), bot(url, { action: '' }), hook('', { id: 'other12', url: '' })]) assert.match((await save([bad])).errors[0], /^Other programs/);
  assert.equal((await save([bot('', { enabled: false, action: '' })])).errors.length, 0);
  await save(forwards); // gone from the stored list: the secret does not come back
  const post = (path, body) => api({ method: 'POST', path, body });
  assert.deepEqual((await post('/forward-actions', { url })).body, { actions: ['Lights'] });
  assert.equal((await post('/forward-actions', { url: 'http://127.0.0.1:9' })).status, 409);
  assert.equal((await post('/forward-test', bot(url))).status, 200);
  assert.deepEqual([got.at(-1).path, got.at(-1).body.args.test], ['/DoAction', true]);
  assert.equal((await post('/forward-test', bot(url, { action: '' }))).status, 409);
});
