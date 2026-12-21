// The overview of a show: what the tips add up to. Shared by the app, the panel and the tests.
const TOP = 10;

/**
 * `tips`: { at, site, user, tokens, points, actions, goals, test }, the oldest first.
 * Someone is the same person only on the same site. Anonymous tips count, but are nobody.
 */
export function summarize(tips, { test = false, actions: maxActions = TOP } = {}) {
  const counted = tips.filter((tip) => test || !tip.test);
  const sites = new Map();
  const tippers = new Map();
  const actions = new Map();
  const add = (map, key, start, { tokens, points }) => {
    const total = map.get(key) ?? { ...start, tips: 0, tokens: 0, points: 0 };
    map.set(key, total);
    total.tips += 1;
    total.tokens += tokens;
    total.points += points;
  };
  let anonymous = 0;
  for (const tip of counted) {
    add(sites, tip.site, { site: tip.site }, tip);
    if (tip.user === 'anonymous') anonymous += 1;
    else add(tippers, JSON.stringify([tip.site, tip.user]), { site: tip.site, user: tip.user }, tip);
    for (const name of tip.actions) add(actions, name, { name }, tip);
  }
  const most = (map, key, then) => [...map.values()].sort((a, b) => b[key] - a[key] || b[then] - a[then]);
  return {
    tips: counted.length,
    tests: tips.filter((tip) => tip.test).length,
    points: counted.reduce((sum, tip) => sum + tip.points, 0),
    anonymous,
    people: tippers.size,
    first: counted[0]?.at ?? null,
    last: counted.at(-1)?.at ?? null,
    goals: counted.flatMap((tip) => tip.goals.map((name) => ({ name, at: tip.at }))),
    sites: most(sites, 'points', 'tips'),
    tippers: most(tippers, 'points', 'tips').slice(0, TOP),
    actions: most(actions, 'tips', 'points').slice(0, maxActions),
  };
}

/** Which actions did best in several shows: the points they brought in, how often, and in how many shows. */
export function bestActions(shows) {
  const totals = new Map();
  for (const { actions } of shows) {
    for (const { name, tips, points } of actions) {
      const total = totals.get(name) ?? { name, tips: 0, points: 0, shows: 0 };
      totals.set(name, { name, tips: total.tips + tips, points: total.points + points, shows: total.shows + 1 });
    }
  }
  return [...totals.values()].sort((a, b) => b.points - a.points || b.tips - a.tips).slice(0, TOP);
}

/** Every tip as a row. Names come from viewers: a spreadsheet must not run one as a formula. */
export function reportCsv(tips) {
  const words = (text) => `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
  const two = (n) => String(n).padStart(2, '0');
  const time = (at) => {
    const d = new Date(at);
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
  };
  const rows = tips.map((tip) => [time(tip.at), words(tip.site), words(tip.user), tip.tokens, Math.round(tip.points * 100) / 100,
    words(tip.actions.join(' + ')), words(tip.goals.join(' + ')), tip.test ? 'yes' : 'no']);
  // The mark at the start tells Excel that names can have any letter
  return `\ufeff${[['Time', 'Site', 'Tipper', 'Tokens', 'OST points', 'Actions', 'Goals reached', 'Test tip'], ...rows].map((row) => row.join(',')).join('\r\n')}\r\n`;
}
