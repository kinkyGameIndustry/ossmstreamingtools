// Panel → This show → Earlier shows: compare them, and see which actions do best.
import { infoButton } from './info.js';
import { bestActions } from './show-report.js';
import { el } from './step-editor.js';

const day = (at) => new Date(at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const FEW = 8;
const titleOf = (show) => show.name || day(show.first);

/** `overview(summary)` draws one show, `ranking` a list. Returns update(version). */
export function setupEarlierShows({ root, load, post, problem, overview, ranking, number, many, lasted }) {
  let shows = [];
  let open = null;
  let known = null;
  let all = false;
  const list = el('ul', { className: 'earlier' });
  const best = el('div', { className: 'show-lists' });
  const clear = el('button', { textContent: 'Delete all', onclick: () => {
    if (confirm(`Delete all ${many(shows.length, 'earlier show')}? This cannot be undone.`)) change({ clear: true });
  } });
  const more = el('button', { onclick: () => { all = !all; draw(); } });
  const heading = el('h3', {}, 'Earlier shows ', infoButton('earlier shows', 'OST keeps the totals of your last 60 shows on this computer, with the names of the best tippers. Test tips do not count. A show ends with “Start a new show”, or by itself after 8 hours without a tip.'));
  root.replaceChildren(heading, list, best, el('div', { className: 'small-buttons' }, more, clear));

  async function change(body) {
    try { shows = (await post('shows', body)).shows; draw(); } catch (error) { problem(error.message); }
  }
  function draw() {
    root.hidden = !shows.length;
    const most = Math.max(1, ...shows.map(({ points }) => points));
    more.hidden = shows.length <= FEW;
    more.textContent = all ? 'Show fewer' : `Show all ${shows.length}`;
    list.replaceChildren(...(all ? shows : shows.slice(0, FEW)).map((show) => {
      const isOpen = open === show.id;
      const row = el('button', { className: 'earlier-row', onclick: () => {
        open = isOpen ? null : show.id;
        draw();
        list.querySelector(`[data-show="${show.id}"]`)?.focus();
      } },
      el('span', {}, titleOf(show), el('small', { textContent: [show.name && day(show.first), lasted(show.last - show.first), many(show.tips, 'tip'), many(show.people, 'tipper')].filter(Boolean).join(' · ') })),
      el('b', { textContent: `${number(show.points)} pts` }), el('i'));
      row.dataset.show = show.id;
      row.setAttribute('aria-expanded', isOpen);
      row.lastChild.style.setProperty('--part', show.points / most);
      if (!isOpen) return el('li', {}, row);
      return el('li', {}, row, el('div', { className: 'earlier-show' }, ...overview(show), el('div', { className: 'small-buttons' },
        el('button', { textContent: 'Rename', onclick: () => {
          const name = prompt('Name of this show. Leave it empty to use the date.', show.name);
          if (name !== null) change({ id: show.id, name });
        } }),
        el('button', { textContent: 'Delete', label: `Delete ${titleOf(show)}`, onclick: () => { if (confirm(`Delete “${titleOf(show)}”? This cannot be undone.`)) change({ remove: show.id }); } }))));
    }));
    const actions = bestActions(shows);
    best.hidden = shows.length < 2 || !actions.length;
    best.replaceChildren(ranking(`Best actions in ${many(shows.length, 'earlier show')}`,
      actions.map((action) => [action.name, `${number(action.tips)}× · in ${many(action.shows, 'show')}`, `${number(action.points)} pts`]), ''));
  }
  draw();
  return async (version) => {
    if (version === known || version === undefined) return;
    known = version;
    try { ({ shows } = await load()); draw(); } catch { known = null; }
  };
}
