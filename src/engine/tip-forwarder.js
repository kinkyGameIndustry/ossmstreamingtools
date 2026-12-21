// Passes tips on to other programs: an action in Streamer.bot (its HTTP server) or any address that
// takes JSON. What happens there never holds up the tips or the machine: every program has its own
// short queue, and a tip that does not arrive is reported but not sent again.

export const MAX_FORWARDS = 5;
const MAX_WAITING = 20;
const TIMEOUT_MS = 5000;

const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

function cleanUrl(value, type) {
  const given = text(value, 500);
  if (!given) return '';
  const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(given) ? given : `http://${given}`);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error();
  return type === 'streamerbot' ? url.origin : url.href;
}

/** One program from the settings. `previous`: what is stored, for an address that is not sent to the page. */
export function cleanForward(input, previous, errors, number = 1) {
  const type = input?.type === 'webhook' ? 'webhook' : 'streamerbot';
  const label = type === 'webhook' ? 'Web address' : 'Streamer.bot';
  const out = {
    id: /^[a-z0-9]{6,40}$/.test(text(input?.id, 50)) ? input.id : `forward${number}`, type,
    name: text(input?.name, 40) || label, enabled: input?.enabled !== false, url: '',
    ...(type === 'streamerbot' && { action: text(input?.action, 200) }),
    from: Math.min(1_000_000, Math.max(1, Math.round(Number(input?.from)) || 1)),
    names: input?.names !== false, tests: input?.tests === true,
  };
  const kept = previous?.find((item) => item.id === out.id && item.type === type)?.url ?? '';
  try {
    out.url = cleanUrl(input?.url, type) || (type === 'webhook' ? kept : '');
  } catch { errors.push(`Other programs: the address of “${out.name}” is not valid`); return out; }
  if (out.enabled && !out.url) errors.push(`Other programs: fill in the address of “${out.name}”`);
  if (out.enabled && type === 'streamerbot' && !out.action) errors.push(`Other programs: choose the action of “${out.name}”`);
  return out;
}

export function validateForwards(input, previous, errors) {
  const ids = new Set();
  return (Array.isArray(input) ? input : []).slice(0, MAX_FORWARDS).map((item, i) => {
    const out = cleanForward(item, previous, errors, i + 1);
    while (ids.has(out.id)) out.id += 'x';
    ids.add(out.id);
    return out;
  });
}

/** For the settings page. A web address often is a secret, such as that of a chat webhook: it never goes back. */
export const editableForwards = (forwards) => (forwards ?? []).map((item) => (item.type === 'webhook' ? { ...item, url: '', urlSet: Boolean(item.url) } : item));

/** What is sent for a tip from the engine. */
export function forwardRequest(target, tip) {
  const data = {
    user: target.names ? tip.user : 'anonymous', site: tip.site, tokens: tip.tokens, points: Math.round(tip.points * 100) / 100,
    message: target.names ? tip.message : '', action: tip.item ?? '', goals: tip.goals.map(({ name }) => name), test: tip.via === 'test',
  };
  return target.type === 'streamerbot'
    ? { url: `${target.url}/DoAction`, body: { action: { name: target.action }, args: { ...data, goals: data.goals.join(', ') } } }
    : { url: target.url, body: { event: 'tip', ...data, time: new Date(tip.at).toISOString() } };
}

async function request(url, init = {}) {
  let response;
  try {
    response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS), ...init });
  } catch (error) {
    throw new Error(error.name === 'TimeoutError' || error.name === 'AbortError' ? 'no answer' : 'not reachable');
  }
  if (!response.ok) throw new Error(`it answered with error ${response.status}`);
  return response;
}

async function deliver(target, tip) {
  const { url, body } = forwardRequest(target, tip);
  const response = await request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  await response.arrayBuffer().catch(() => {});
}

export class TipForwarder {
  constructor({ log = () => {} } = {}) {
    this.log = log;
    this.targets = [];
    this.states = new Map(); // id -> { sent, at, error, waiting, last }
  }

  configure(targets) {
    this.targets = targets ?? [];
    for (const id of this.states.keys()) if (!this.targets.some((target) => target.id === id)) this.states.delete(id);
  }

  status() {
    return this.targets.map(({ id }) => {
      const { sent = 0, at = null, error = '' } = this.states.get(id) ?? {};
      return { id, sent, at, error };
    });
  }

  tip(tip) {
    for (const { id, enabled, from, tests } of this.targets) {
      if (!enabled || tip.points < from || (tip.via === 'test' && !tests)) continue;
      if (!this.states.has(id)) this.states.set(id, { sent: 0, at: null, error: '', waiting: 0, last: Promise.resolve() });
      const state = this.states.get(id);
      if (state.waiting >= MAX_WAITING) {
        this.report(id, state, 'too slow, a tip was skipped');
        continue;
      }
      state.waiting += 1;
      state.last = state.last.then(async () => {
        // It can have changed or be gone in the meantime
        const target = this.targets.find((item) => item.id === id && item.enabled);
        try {
          if (!target) return;
          await deliver(target, tip);
          state.sent += 1;
          this.report(id, state, '');
        } catch (error) { this.report(id, state, error.message); } finally { state.waiting -= 1; }
      });
    }
  }

  /** Only says it when it starts to go wrong and when it works again. */
  report(id, state, error) {
    const name = this.targets.find((target) => target.id === id)?.name ?? '';
    if (error && state.error !== error) this.log('warn', `Tips to “${name}”: ${error}`);
    else if (!error && state.error) this.log('info', `Tips to “${name}” arrive again`);
    state.error = error;
    state.at = Date.now();
  }

  /** Sends an example. Returns an error text. */
  async test(target) {
    const example = { user: 'test', site: 'test', tokens: 25, points: 25, message: 'Test from OST', item: 'Test', goals: [], via: 'test', at: Date.now() };
    try { await deliver(target, example); return null; } catch (error) { return `Not delivered: ${error.message}`; }
  }

  /** The names of the actions in Streamer.bot. */
  async actions(url) {
    const { actions } = await (await request(`${cleanUrl(url, 'streamerbot')}/GetActions`)).json();
    return (Array.isArray(actions) ? actions : []).map(({ name }) => name).filter((name) => typeof name === 'string').slice(0, 500);
  }
}
