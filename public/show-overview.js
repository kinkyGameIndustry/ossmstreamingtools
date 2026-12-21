// Panel → This show: the totals, the best tippers and the most popular actions, also after the show.
import { setupEarlierShows } from './earlier-shows.js';
import { reportCsv } from './show-report.js';
import { el } from './step-editor.js';

const number = (value) => Math.round(value).toLocaleString('en-US');
const many = (count, word) => `${number(count)} ${word}${count === 1 ? '' : 's'}`;
const clock = (at) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
/** With the day when that is not today. */
const moment = (at) => (new Date(at).toDateString() === new Date().toDateString() ? '' : `${new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, `) + clock(at);
function lasted(ms) {
  const minutes = Math.round(ms / 60_000);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** Returns render(snapshot): asks for new numbers when there are new tips or a new show. */
export function setupShowOverview({ root, post, siteName, loadShows }) {
  const count = el('input', { type: 'checkbox', onchange: () => load() });
  const tests = el('label', { className: 'show-tests' }, count, 'Count test tips');
  const body = el('div');
  const message = el('p', { className: 'muted' });
  message.setAttribute('role', 'status');
  const save = el('button', { textContent: 'Download CSV', onclick: async () => {
    try {
      const { list } = await post('report', { test: count.checked, list: true });
      const url = URL.createObjectURL(new Blob([reportCsv(list)], { type: 'text/csv' }));
      el('a', { href: url, download: `ost-show-${new Date().toLocaleDateString('sv')}.csv` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      message.textContent = 'Saved with the names of your tippers. Keep the file private.';
    } catch (error) { message.textContent = error.message; }
  } });
  const fresh = el('button', { textContent: 'Start a new show', onclick: async () => {
    if (!confirm('End this show and start a new one? The totals stay under Earlier shows. Download the CSV first if you want to keep every tip. Test tips are not kept.\n\nGoal progress and the queue stay as they are.')) return;
    try {
      await post('report-reset');
      message.textContent = '';
      load();
    } catch (error) { message.textContent = error.message; }
  } });
  const earlier = el('section', { className: 'earlier-shows' });
  root.replaceChildren(body, el('div', { className: 'small-buttons' }, save, fresh, tests), message, earlier);

  const fact = (value, text) => el('div', {}, el('strong', { textContent: value }), el('span', { textContent: text }));
  function ranking(title, rows, empty) {
    const list = el('ol', {}, ...rows.map(([name, detail, value]) => el('li', {}, el('span', {}, name, ...(detail ? [el('small', { textContent: detail })] : [])), el('b', { textContent: value }))));
    return el('div', {}, el('h3', { textContent: title }), rows.length ? list : el('p', { className: 'muted', textContent: empty }));
  }
  function draw({ since, summary }) {
    const { tips } = summary;
    tests.hidden = !summary.tests;
    save.disabled = fresh.disabled = !tips && !summary.tests;
    if (!tips) {
      body.replaceChildren(el('p', { className: 'muted', textContent: summary.tests
        ? `No real tips since ${moment(since)}. ${many(summary.tests, 'test tip')} not counted.` : `No tips yet since ${moment(since)}.` }));
      return;
    }
    body.replaceChildren(...overview(summary));
  }
  /** The totals and lists of one show, this one or an earlier one. */
  function overview({ tips, points, people, anonymous, goals, sites, tippers, actions, first, last }) {
    return [
      el('div', { className: 'show-facts' }, fact(number(points), 'OST points'), fact(number(tips), tips === 1 ? 'tip' : 'tips'),
        fact(number(people), people === 1 ? 'tipper' : 'tippers'), fact(number(goals.length), goals.length === 1 ? 'goal reached' : 'goals reached')),
      el('p', { className: 'muted', textContent: [
        `${clock(first)}–${clock(last)} (${lasted(last - first)})`,
        ...sites.map(({ site, tokens }) => `${siteName(site)}: ${number(tokens)} tokens`),
        ...(anonymous ? [`${many(anonymous, 'anonymous tip')}`] : []),
      ].join(' · ') }),
      el('div', { className: 'show-lists' },
        ranking('Best tippers', tippers.map((t) => [t.user, `${sites.length > 1 ? `${siteName(t.site)} · ` : ''}${many(t.tips, 'tip')}`, `${number(t.points)} pts`]), 'Only anonymous tips so far.'),
        ranking('Most popular actions', actions.slice(0, 10).map((a) => [a.name, `${number(a.points)} points`, `${number(a.tips)}×`]), 'No tip hit an action yet.'),
        ...(goals.length ? [ranking('Goals reached', goals.map((goal) => [goal.name, '', clock(goal.at)]), '')] : [])),
    ];
  }
  const renderEarlier = setupEarlierShows({ root: earlier, load: loadShows, post, problem: (text) => { message.textContent = text; }, overview, ranking, number, many, lasted });

  let asked = 0;
  async function load() {
    const turn = ++asked;
    try {
      const report = await post('report', { test: count.checked });
      if (turn === asked) draw(report);
    } catch (error) {
      if (turn === asked) message.textContent = error.message;
      key = ''; // try again with the next update
    }
  }
  let key = '';
  return ({ showSince, recentTips, showsVersion }) => {
    renderEarlier(showsVersion);
    const next = `${showSince}:${recentTips?.[0]?.id ?? 0}`;
    if (next === key) return;
    key = next;
    load();
  };
}
