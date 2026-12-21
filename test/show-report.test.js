import test from 'node:test';
import assert from 'node:assert/strict';
import { reportCsv, summarize } from '../public/show-report.js';

const tip = (user, points, extra = {}) => ({ at: 1000, site: 'chaturbate', user, tokens: points, points, actions: [], goals: [], test: false, ...extra });

test('a show adds up: totals, best tippers and most popular actions', () => {
  const tips = [
    tip('ann', 50, { actions: ['Slow'] }), tip('bob', 120, { at: 2000, actions: ['Fast', 'Surprise'], goals: ['First goal'] }),
    tip('ann', 100, { at: 3000, actions: ['Slow'] }), tip('ann', 10, { at: 4000, site: 'cam4' }),
    tip('anonymous', 500, { at: 5000 }), tip('test', 999, { at: 6000, test: true, actions: ['Fast'] }),
  ];
  const report = summarize(tips);
  assert.deepEqual([report.tips, report.points, report.people, report.anonymous, report.tests, report.first, report.last], [5, 780, 3, 1, 1, 1000, 5000]);
  assert.deepEqual(report.tippers.map(({ user, site, tips: n, points }) => [user, site, n, points]), [['ann', 'chaturbate', 2, 150], ['bob', 'chaturbate', 1, 120], ['ann', 'cam4', 1, 10]]);
  assert.deepEqual(report.actions.map(({ name, tips: n }) => [name, n]), [['Slow', 2], ['Fast', 1], ['Surprise', 1]]);
  assert.deepEqual(report.goals, [{ name: 'First goal', at: 2000 }]);
  assert.deepEqual(report.sites.map(({ site, tokens }) => [site, tokens]), [['chaturbate', 770], ['cam4', 10]]);
  const all = summarize(tips, { test: true });
  assert.deepEqual([all.tips, all.points, all.actions[0].name], [6, 1779, 'Fast']);
  assert.equal(summarize([]).first, null);
});

test('names in the CSV cannot become a formula or break a row', () => {
  const [head, row, last] = reportCsv([tip('=HYPERLINK("x")', 1.005, { actions: ['A, b', 'C'], test: true })]).split('\r\n');
  assert.equal(head, '\ufeffTime,Site,Tipper,Tokens,OST points,Actions,Goals reached,Test tip');
  assert.match(row, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d,"chaturbate","'=HYPERLINK\(""x""\)",1\.005,1(\.01)?,"A, b \+ C","",yes$/);
  assert.equal(last, '');
});

test('the app keeps the show until a new one starts', async (t) => {
  const { createApp } = await import('../src/app.js');
  const { createApi } = await import('../src/server/api.js');
  const steps = [[{ seconds: 5, toys: [], move: { pattern: 'Deeper' } }]];
  const app = createApp({
    config: { ossm: { url: 'ws://127.0.0.1:9/ws' }, sites: { cam4: { tokenValue: 2 } }, tipMenu: [{ name: 'Slow', min: 1, max: 100, steps }],
      goals: [{ name: 'Warm up', tokens: 50, steps }, { name: 'Lucky', min: 60, max: 60, steps }] },
    saveConfig: async () => {}, log: () => {},
  });
  t.after(() => app.stop?.());
  const api = createApi({ app });
  const report = async (body) => (await api({ method: 'POST', path: '/report', body })).body;
  app.engine.addTip({ site: 'cam4', user: 'ann', tokens: 30 });
  await api({ method: 'POST', path: '/tip', body: { tokens: 5 } });
  const { summary, list, since } = await report({ list: true });
  assert.ok(since > 0);
  assert.deepEqual([summary.tips, summary.tests, summary.points], [1, 1, 60]);
  assert.deepEqual([list.length, list[0].actions, list[0].goals], [1, ['Slow', 'Lucky'], ['Warm up']]);
  assert.equal((await report({ test: true })).summary.tips, 2);
  assert.equal((await report()).list, undefined, 'names only when asked for');
  const { progress } = app.engine.currentGoal() ?? {};
  await api({ method: 'POST', path: '/report-reset' });
  assert.deepEqual([(await report({ test: true })).summary.tips, app.engine.currentGoal()?.progress, app.engine.recentTips.length], [0, progress, 2]);
});
