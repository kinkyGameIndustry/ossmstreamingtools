// Settings → Other programs: which programs get the tips, such as Streamer.bot for lights or chat messages.
import { token } from './client.js';
import { infoHtml, withInfo } from './info.js';
import { el } from './step-editor.js';

const MAX = 5;
const STREAMERBOT = `<p><strong>Once in Streamer.bot</strong></p><ol><li>Go to <strong>Servers/Clients → HTTP Server</strong> and start it. Choose <strong>Auto Start</strong> too.</li><li>Make an action, for example for your lights.</li><li>Here, choose <strong>Find actions</strong>, pick the action and choose <strong>Send a test</strong>.</li></ol>
  <p>The action gets these arguments: <code>user</code>, <code>site</code>, <code>tokens</code>, <code>points</code>, <code>message</code>, <code>action</code>, <code>goals</code> and <code>test</code>. Use them in a text as <code>%user%</code> or <code>%tokens%</code>.</p>`;
const WEBHOOK = `<p>OST sends a POST with JSON for every tip: <code>event</code>, <code>user</code>, <code>site</code>, <code>tokens</code>, <code>points</code>, <code>message</code>, <code>action</code>, <code>goals</code>, <code>test</code> and <code>time</code>.</p>
  <p>The browser extension reaches every <code>http://</code> address, but an <code>https://</code> address only when that service allows it.</p>`;

export function setupForwards({ root, settings, markDirty, post }) {
  const list = el('div', { className: 'rows' });
  const add = (type, text) => el('button', { className: 'add-show', textContent: text, onclick: () => {
    settings().forwards.push({ id: crypto.randomUUID().replaceAll('-', ''), type, enabled: true, from: 1, names: true, tests: false,
      ...(type === 'webhook' ? { name: 'Web address', url: '' } : { name: 'Streamer.bot', url: 'http://127.0.0.1:7474', action: '' }) });
    markDirty();
    render();
    list.lastChild?.querySelector('input[type=text], input[type=password]')?.focus();
  } });
  const adding = el('div', { className: 'forward-add' }, add('streamerbot', '+ Streamer.bot'), add('webhook', '+ Other web address'));
  root.append(list, adding);
  const actions = new Map(); // address -> names of the actions there
  let states = [];
  let rows = [];

  function card(target) {
    const bot = target.type === 'streamerbot';
    const set = (key, value) => { target[key] = value; markDirty(); };
    const feedback = el('p', { className: 'forward-state' });
    feedback.setAttribute('role', 'status');
    let told = false; // an answer to a button stays until the next one
    const say = (text, kind = '') => { feedback.textContent = text; feedback.dataset.kind = kind; told = true; };
    const field = (label, props) => el('label', {}, label, el('input', { type: 'text', spellcheck: false, autocomplete: 'off', ...props }));
    const check = (text, key, about, explained) => withInfo(el('label', { className: 'check' },
      el('input', { type: 'checkbox', checked: target[key], onchange: (event) => set(key, event.target.checked) }), el('span', { textContent: text })), about, explained);

    const address = field('Address', bot
      ? { value: target.url, placeholder: 'http://127.0.0.1:7474', oninput: (event) => set('url', event.target.value.trim()) }
      : { type: 'password', value: target.url, placeholder: target.urlSet ? 'Set · leave empty to keep it' : 'http://… or https://…', oninput: (event) => set('url', event.target.value.trim()) });
    const choices = el('datalist', { id: `actions-${target.id}` });
    const showActions = () => choices.replaceChildren(...(actions.get(target.url) ?? []).map((name) => new Option(name, name)));
    showActions();
    const action = bot && field('Action', { value: target.action, maxLength: 200, placeholder: 'Name as in Streamer.bot', oninput: (event) => set('action', event.target.value) });
    action && action.querySelector('input').setAttribute('list', choices.id);
    const busy = (text, work) => {
      const button = el('button', { textContent: text, onclick: async () => {
        button.disabled = true;
        say('One moment…');
        try { await work(); } catch (error) { say(error.message, 'err'); } finally { button.disabled = false; }
      } });
      return button;
    };
    const find = bot && busy('Find actions', async () => {
      const { actions: found } = await post('forward-actions', { url: target.url });
      actions.set(target.url, found);
      showActions();
      say(found.length ? `${found.length} action${found.length === 1 ? '' : 's'} found. Choose one in the Action field.` : 'Streamer.bot has no actions yet.', found.length ? 'ok' : '');
    });
    const test = busy('Send a test', async () => {
      await post('forward-test', target);
      say('Sent. Check that the other program did something.', 'ok');
    });
    rows.push(() => {
      if (told) return;
      const state = states.find(({ id }) => id === target.id);
      feedback.textContent = state?.error ? `Last tip not delivered: ${state.error}.` : state?.sent ? `${state.sent} tip${state.sent === 1 ? '' : 's'} sent since OST started.` : '';
      feedback.dataset.kind = state?.error ? 'err' : '';
    });
    const title = el('div', { className: 'forward-head' },
      el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: target.enabled, label: `Use ${target.name}`, onchange: (event) => set('enabled', event.target.checked) })),
      el('input', { type: 'text', maxLength: 40, value: target.name, label: 'Name of this program', oninput: (event) => set('name', event.target.value) }));
    title.insertAdjacentHTML('beforeend', bot ? infoHtml('Streamer.bot', STREAMERBOT) : infoHtml('a web address', WEBHOOK));
    title.append(el('button', { className: 'remove', textContent: 'Delete', label: `Delete ${target.name}`, onclick: () => {
      if (!confirm(`Stop sending tips to “${target.name}” and delete it?`)) return;
      settings().forwards = settings().forwards.filter((other) => other !== target);
      markDirty();
      render();
    } }));
    return el('div', { className: 'forward' }, title,
      el('div', { className: 'obs-fields' }, address, ...(bot ? [action, choices] : []),
        el('label', {}, 'From (OST points)', el('input', { type: 'number', min: 1, max: 1_000_000, step: 1, value: target.from, oninput: (event) => set('from', Number(event.target.value)) }))),
      check('Include the name and message of the tipper', 'names', 'names and messages', 'Without this, every tip is sent as anonymous and without its message.'),
      check('Also send test tips', 'tests'),
      el('div', { className: 'forward-add' }, ...(find ? [find] : []), test), feedback);
  }

  function render() {
    rows = [];
    list.replaceChildren(...settings().forwards.map(card));
    for (const button of adding.children) button.disabled = settings().forwards.length >= MAX;
    for (const update of rows) update();
  }
  async function refresh() {
    if (root.offsetParent && settings()?.forwards.length) {
      try {
        const response = await fetch('/api/forward', { headers: { 'x-token': token } });
        if (response.ok) ({ targets: states } = await response.json());
        for (const update of rows) update();
      } catch { /* the page already says when the app is gone */ }
    }
    setTimeout(refresh, 2000);
  }
  refresh();
  return render;
}
