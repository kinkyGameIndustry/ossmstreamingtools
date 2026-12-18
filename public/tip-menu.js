import { tokenRange } from './overlay-amounts.js';

const modes = {
  queue: ['Queue', 'Wait for earlier actions to finish.'],
  replace: ['Replace', 'Take over from the current regular action.'],
  stack: ['Add time', 'Extend this action if it is already running. Otherwise join the queue.'],
};
const percent = value => Math.round(value * 100) + '%';
const range = ({ min, max }) => min === max ? String(min) : min + '–' + max;

export function nextRange(items, width = 25) {
  const end = Math.max(0, ...items.map(item => item.max || item.min));
  const min = items.length ? end + 1 : 10;
  if (min > 1000000) return null;
  return { min, max: Math.min(1000000, min + Math.max(1, width) - 1) };
}

export function preview(items, amount, factor) {
  const points = Math.round(amount * factor);
  return { points, matches: items.filter(item => item.min <= points && points <= item.max) };
}

export function rangeIssue(items, item) {
  if (![item.min, item.max].every(n => Number.isInteger(n) && n >= 1 && n <= 1000000)) return 'Use whole points from 1 to 1,000,000.';
  if (item.min > item.max) return 'Maximum is below minimum.';
  const other = items.find(row => row !== item && row.min <= item.max && row.max >= item.min);
  return other ? 'Overlaps with ' + (other.name || range(other)) : '';
}

export function setupTipMenu({ settings, actionRow, controlRow, toyActionEditor, viewerLinks, firstPattern, markDirty }) {
  const $ = id => document.getElementById(id);
  const menu = $('menu');
  const site = $('menu-site');
  const amount = $('menu-amount');
  const newAction = () => ({ name: 'New action', pattern: firstPattern(), speed: 0.3, depth: 0.6,
    stroke: 0.5, sensation: 0, seconds: 30, mode: 'queue' });

  function describeOutputs(item) {
    if (!item) return 'No reward';
    if (item.type === 'control') return item.toyControl ? 'Viewer · default toy' : 'Viewer · OSSM';
    const { toys, limits } = settings();
    const limited = (value, limit) => value > limit ? percent(value) + ' (limited to ' + percent(limit) + ')' : percent(value);
    const outputs = [];
    if (toys.route !== 'toys') outputs.push(item.ossmEnabled === false ? 'OSSM off'
      : item.pattern + ' · ' + limited(item.speed, limits.maxSpeed) + ' speed');
    if (toys.route !== 'ossm') outputs.push(item.toyOutputs === undefined
      ? 'Default toy · ' + limited(item.toyIntensity ?? item.speed, toys.maxIntensity)
      : item.toyOutputs.map(o => o.name + ' ' + limited(o.intensity, toys.maxIntensity)).join(', ') || 'No toys');
    if (item.ossmEnabled !== false && toys.route !== 'toys' && item.torqueMode) {
      outputs.push(item.torqueMode === 'on' ? 'Torque ' + item.torqueOutput + '%' : 'Torque off');
    }
    return outputs.join('  /  ');
  }

  function torqueFields(item) {
    const torque = document.createElement('div');
    torque.className = 'row torque-fields';
    torque.innerHTML = `<label>Torque<select data-k="torqueMode"><option value="">Use global setting</option>
      <option value="on">On</option><option value="off">Off</option></select></label>
      <label>Force %<input type="number" data-k="torqueOutput" min="5" max="100" step="1"></label>`;
    const mode = torque.querySelector('select');
    const force = torque.querySelector('input');
    mode.value = item.torqueMode ?? '';
    force.value = item.torqueOutput ?? settings().behavior.torqueOutput;
    force.parentElement.hidden = mode.value !== 'on';
    mode.onchange = () => {
      item.torqueMode = mode.value;
      force.parentElement.hidden = mode.value !== 'on';
      item.torqueOutput = Number(force.value);
      markDirty();
    };
    force.oninput = () => {
      item.torqueOutput = Math.max(5, Math.min(100, Number(force.value)));
      markDirty();
    };
    return torque;
  }

  function deviceFields(body, row, item) {
    const { toys } = settings();
    const motion = document.createElement('fieldset');
    motion.className = 'motion-fields';
    motion.innerHTML = '<legend>OSSM movement</legend><div class="row"></div>';
    for (const key of ['pattern', 'speed', 'depth', 'stroke', 'sensation']) {
      motion.lastChild.append(row.querySelector('[data-k=' + key + ']').parentElement);
    }
    for (const box of motion.querySelectorAll('input[type=number]')) {
      const slider = document.createElement('input');
      slider.type = 'range';
      for (const key of ['min', 'max', 'step', 'value']) slider[key] = box[key];
      slider.setAttribute('aria-label', box.parentElement.textContent);
      slider.oninput = () => { box.value = slider.value; box.oninput(); };
      box.addEventListener('input', () => { slider.value = box.value; });
      box.before(slider);
    }
    motion.append(torqueFields(item));
    const switcher = document.createElement('label');
    switcher.className = 'check';
    switcher.innerHTML = '<input type="checkbox" data-k="ossmEnabled"> Run OSSM for this action';
    const check = switcher.firstChild;
    check.checked = item.ossmEnabled !== false;
    const editor = toys.route !== 'ossm' ? toyActionEditor(item) : null;
    function sync() {
      motion.hidden = toys.route === 'toys' || !check.checked;
      if (editor) editor.syncSpeed(motion.hidden);
    }
    check.onchange = () => {
      item.ossmEnabled = check.checked;
      if (!check.checked && item.toyIntensity === undefined) item.toyIntensity = item.speed;
      sync();
      markDirty();
    };
    if (toys.route !== 'toys') {
      if (toys.route === 'both' || !check.checked) body.append(switcher);
      body.append(motion);
    }
    if (editor) {
      body.append(editor);
      body.closest('details').ontoggle = event => {
        if (event.currentTarget.open) editor.open = true;
      };
    }
    sync();
  }

  function refresh() {
    if (!settings()) return;
    const { tipMenu: items, sites } = settings();
    const factor = sites[site.value]?.tokenValue ?? Number(site.selectedOptions[0]?.dataset.factor ?? 1);
    const valid = amount.validity.valid && amount.value !== '';
    const { points, matches } = preview(items, Number(amount.value), factor);
    const result = matches.length > 1 ? 'Overlapping actions' : matches.length ? matches[0].name : 'No action';
    $('menu-match').textContent = valid ? (site.value ? points + ' pts → ' : '') + result : 'Enter a whole amount';
    $('menu-count').textContent = items.length + ' / 50 actions';
    $('add-item').disabled = items.length >= 50;
    for (const [i, item] of items.entries()) {
      const card = menu.children[i];
      const set = (key, value) => { card.querySelector('.' + key).textContent = value; };
      const mode = modes[item.mode] ?? modes.queue;
      const issue = rangeIssue(items, item);
      const tokens = site.value && !issue ? tokenRange(item.min, item.max, factor) : null;
      card.dataset.invalid = Boolean(issue);
      card.dataset.match = valid && matches.includes(item);
      set('menu-points', range(item) + ' pts');
      set('menu-tokens', site.value && !issue ? (tokens ? range(tokens) + ' tokens' : 'Unreachable') : '');
      set('menu-name', item.name || 'Name missing');
      set('menu-output', describeOutputs(item));
      set('menu-time', item.seconds + ' s');
      set('menu-mode', mode[0]);
      set('menu-warning', issue);
      set('mode-help', mode[1]);
      card.querySelector('.duplicate').disabled = items.length >= 50;
    }
  }

  function validate() {
    const items = settings().tipMenu;
    for (const [i, item] of items.entries()) {
      const issue = rangeIssue(items, item);
      if (item.type === 'control' && (item.toyControl ? settings().toys.route === 'ossm' : settings().toys.route === 'toys')) {
        return 'Tip menu line ' + (i + 1) + ' · Choose a viewer device enabled in OSSM & Toys.';
      }
      if (issue) return 'Tip menu line ' + (i + 1) + ' · ' + issue;
    }
  }

  function add(source) {
    const items = settings().tipMenu;
    if (items.length >= 50) return;
    const bounds = nextRange(items, source ? source.max - source.min + 1 : 25);
    if (!bounds) return alert('The last action reaches 1,000,000 points. Lower its maximum to make room.');
    const item = source ? structuredClone(source) : newAction();
    if (source) item.name = source.name.slice(0, 33) + ' (copy)';
    items.push(Object.assign(item, bounds));
    markDirty();
    render(items.length - 1);
    const name = menu.lastElementChild.querySelector('[data-k=name]');
    name.select();
    name.scrollIntoView({ block: 'center' });
  }

  function render(expand = -1) {
    const { tipMenu: items, toys } = settings();
    menu.replaceChildren();
    for (const [i, item] of items.entries()) {
      const card = document.createElement('details');
      card.open = expand === i;
      card.innerHTML = `<summary><span class="menu-line">
        <span><b class="menu-points"></b><small class="menu-tokens"></small></span>
        <span><b class="menu-name"></b><small class="menu-output"></small></span>
        <span><b class="menu-time"></b><small class="menu-mode"></small></span>
        <strong class="menu-warning"></strong></span></summary>
        <div class="action-body"><div class="menu-tools">
          <label>Type <select><option value="action">Pattern</option><option value="control">Control by tipper</option></select></label>
          <button type="button" class="duplicate">Duplicate</button>
        </div></div>`;
      const body = card.querySelector('.action-body');
      const control = item.type === 'control';
      const type = body.querySelector('select');
      type.parentElement.hidden = !viewerLinks();
      if (toys.route !== 'ossm' || item.toyControl) type.add(new Option('Control by tipper · toy', 'toy'));
      type.options[1].textContent = 'Control by tipper · OSSM';
      type.options[1].disabled = toys.route === 'toys';
      type.value = control ? (item.toyControl ? 'toy' : 'control') : 'action';
      type.onchange = () => {
        items[i] = { ...(type.value === 'action' ? newAction() : {
          type: 'control', toyControl: type.value === 'toy', seconds: control ? item.seconds : 180, mode: 'queue' }),
          name: item.name, min: item.min, max: item.max };
        markDirty();
        render(i);
      };
      const remove = () => {
        if (!confirm('Remove “' + item.name + '” from the tip menu?')) return;
        items.splice(i, 1);
        markDirty();
        render();
      };
      const row = control ? controlRow(item, remove) : actionRow(item, { amounts: true, remove: true, onRemove: remove });
      const tools = body.querySelector('.menu-tools');
      tools.append(row.querySelector('.remove'));
      tools.querySelector('.remove').onclick = remove;
      tools.querySelector('.duplicate').onclick = () => add(item);
      const group = (title, keys) => {
        const section = document.createElement('fieldset');
        section.innerHTML = '<legend></legend><div class="row"></div>';
        section.querySelector('legend').textContent = title;
        for (const key of keys) section.lastChild.append(row.querySelector('[data-k=' + key + ']').parentElement);
        body.append(section);
        return section;
      };
      group('Tip amount', ['name', 'min', 'max']);
      const timing = group('Timing', [control ? 'minutes' : 'seconds', 'mode']);
      timing.insertAdjacentHTML('beforeend', '<p class="hint mode-help"></p>');
      if (!control) deviceFields(body, row, item);
      if (control && !item.toyControl) body.append(torqueFields(item));
      if (item.toyControl) {
        const note = document.createElement('p');
        note.className = 'hint';
        note.textContent = 'The viewer adjusts the default toy from zero up to the lower of your viewer speed and toy intensity limits. The OSSM stays still.';
        body.append(note);
      }
      menu.append(card);
    }
    if (!items.length) menu.innerHTML = '<p class="hint">No actions yet. Tips still count towards goals.</p>';
    refresh();
  }
  $('add-item').onclick = () => add();
  $('menu-sort').onclick = () => {
    settings().tipMenu.sort((a, b) => a.min - b.min);
    markDirty();
    render();
  };
  menu.oninput = menu.onchange = site.onchange = amount.oninput = refresh;
  return { render, refresh, validate, deviceFields, describeOutputs };
}
