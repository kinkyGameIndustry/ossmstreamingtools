import { actionSteps, controlLine } from './goal-steps.js';
import { effectSelect } from './overlay-effects.js';
import { tokenRange } from './overlay-amounts.js';
import { createStepEditor, el, iconButton } from './step-editor.js';
import { ownOptions } from './viewer-options.js';

const MAX_ITEMS = 50;
const MODES = {
  queue: ['Queue', 'Waits for earlier actions to finish'],
  front: ['Front of queue', 'Runs next, after the current action and earlier tips with this setting'],
  replace: ['Replace', 'Takes over from the current regular action'],
  stack: ['Add time', 'Extends this action if it already runs, otherwise joins the queue'],
};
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

/** The effect on the overlay when this action or goal runs. */
export function ownEffect(item, markDirty) {
  const select = effectSelect('Effect on the overlay', item.effect ?? '', (value) => {
    if (value) item.effect = value;
    else delete item.effect;
    markDirty();
  }, { '': '✨ Standard' });
  select.title = 'The effect over your stream. Standard: as set in the Tip alert of the OBS overlay';
  return select;
}

/** The tip menu page. `settings()` is the settings draft. */
export function setupTipMenu({ settings, patterns, patternDetails, loadToys, loadObs, markDirty, viewerLinks }) {
  const $ = (id) => document.getElementById(id);
  const list = $('menu');
  const site = $('menu-site');
  const amount = $('menu-amount');
  let cards = new Map(); // item -> its card
  const editor = createStepEditor({ settings, patterns, patternDetails, loadToys, loadObs, markDirty, render, onValue: refresh, list });
  const { change } = editor;
  const isControl = (item) => item.type === 'control';

  function pointsInput(item, key, label) {
    const input = el('input', { type: 'number', min: 1, max: 1_000_000, step: 1, value: item[key], label });
    input.oninput = () => { item[key] = Number(input.value); markDirty(); refresh(); };
    return input;
  }

  function add(item) {
    const items = settings().tipMenu;
    if (items.length >= MAX_ITEMS) return null;
    const bounds = nextRange(items, item.max - item.min + 1);
    if (!bounds) { alert('The last action reaches 1,000,000 points. Lower its maximum to make room.'); return null; }
    items.push(Object.assign(item, bounds));
    return item;
  }

  function show(item) {
    const card = cards.get(item);
    card.scrollIntoView({ block: 'center' });
    card.querySelector('.goal-name').select();
  }

  function card(item, i) {
    const items = settings().tipMenu;
    const name = el('input', { type: 'text', className: 'goal-name', maxLength: 40, value: item.name, label: 'Action name' });
    name.oninput = () => { item.name = name.value; markDirty(); refresh(); };
    const mode = el('select', { label: 'With multiple tips', onchange: () => { item.mode = mode.value; markDirty(); refresh(); } });
    for (const [key, [text]] of Object.entries(MODES)) if (!isControl(item) || key !== 'stack') mode.add(new Option(text, key));
    mode.value = item.mode ?? 'queue';
    const reward = el('select', { label: 'Reward', onchange: () => {
      const { name: title, min, max, effect, scene } = item;
      const line = editor.newLine();
      const next = reward.value === 'control'
        ? { type: 'control', name: title, min, max, mode: 'queue', seconds: 180, toys: [] }
        : { type: 'action', name: title, min, max, mode: 'queue', steps: [[line]] };
      if (effect) next.effect = effect;
      if (scene) next.scene = scene;
      items[items.indexOf(item)] = next;
      editor.openMenu(reward.value === 'control' ? next : line);
    } }, new Option('Actions', 'action'), new Option('Control link', 'control'));
    reward.value = isControl(item) ? 'control' : 'action';
    reward.hidden = !viewerLinks();
    return el('div', { className: 'goal-card' },
      el('div', { className: 'goal-head' }, el('span', { className: 'goal-number', textContent: i + 1 }), name,
        el('div', { className: 'goal-points' }, pointsInput(item, 'min', 'From points'), '–', pointsInput(item, 'max', 'Up to points'),
          el('span', { className: 'goal-amount' })),
        reward, mode, ownEffect(item, markDirty),
        el('span', { className: 'goal-tools' },
          ...(isControl(item) ? [] : [editor.addStepButton(item)]),
          iconButton('⧉', 'Duplicate', () => {
            const copy = add({ ...structuredClone(item), name: item.name.slice(0, 33) + ' (copy)' });
            if (!copy) return;
            change({});
            show(copy);
          }, items.length >= MAX_ITEMS),
          iconButton('×', 'Remove', () => {
            if (!confirm(`Remove “${item.name}” from the tip menu?`)) return;
            items.splice(items.indexOf(item), 1);
            change({});
          }))),
      el('p', { className: 'goal-issue' }),
      ...editor.sceneRow(item),
      isControl(item) ? editor.controlRow(item) : editor.stepList(item));
  }

  /** Everything that depends on typed values, without rebuilding the inputs. */
  function refresh() {
    if (!settings()) return;
    const { tipMenu: items, sites } = settings();
    const factor = sites[site.value]?.tokenValue ?? Number(site.selectedOptions[0]?.dataset.factor ?? 1);
    const valid = amount.validity.valid && amount.value !== '';
    const { points, matches } = preview(items, Number(amount.value), factor);
    const result = matches.length > 1 ? 'Overlapping actions' : matches.length ? matches[0].name : 'No action';
    $('menu-match').textContent = valid ? (site.value ? points + ' pts → ' : '') + result : 'Enter a whole amount';
    $('menu-count').textContent = `${items.length} / ${MAX_ITEMS} actions`;
    $('add-item').disabled = items.length >= MAX_ITEMS;
    for (const item of items) {
      const node = cards.get(item);
      const issue = rangeIssue(items, item);
      const tokens = site.value && !issue ? tokenRange(item.min, item.max, factor) : null;
      node.dataset.invalid = Boolean(issue);
      node.dataset.match = valid && matches.includes(item);
      node.querySelector('.goal-issue').textContent = issue;
      node.querySelector('.goal-amount').textContent = 'pts' + (site.value && !issue ? ` · ${tokens ? range(tokens) + ' tokens' : 'unreachable'}` : '');
      node.querySelector('[aria-label="With multiple tips"]').title = (MODES[item.mode] ?? MODES.queue)[1];
    }
  }

  function validate() {
    const items = settings().tipMenu;
    for (const [i, item] of items.entries()) {
      const issue = rangeIssue(items, item);
      if (issue) return `Tip menu line ${i + 1} · ${issue}`;
    }
    return undefined;
  }

  function render() {
    const { tipMenu: items, toys, remoteControl } = settings();
    for (const item of items) {
      if (isControl(item)) {
        if (!Array.isArray(item.toys)) {
          Object.assign(item, controlLine(item, remoteControl.maxSpeed));
          for (const key of ['toyControl', 'torqueMode', 'torqueOutput']) delete item[key];
        }
        ownOptions(item, remoteControl);
      } else if (!item.steps) {
        item.steps = actionSteps(item, toys.route);
        for (const key of Object.keys(item)) if (!['type', 'name', 'min', 'max', 'mode', 'steps', 'effect', 'scene'].includes(key)) delete item[key];
      }
    }
    cards = new Map(items.map((item, i) => [item, card(item, i)]));
    list.replaceChildren(...cards.values());
    if (!items.length) list.innerHTML = '<p class="hint">No actions yet.</p>';
    refresh();
  }

  $('add-item').onclick = () => {
    const line = editor.newLine();
    const item = add({ type: 'action', name: 'New action', min: 1, max: 25, mode: 'queue', steps: [[line]] });
    if (!item) return;
    editor.openMenu(line);
    show(item);
  };
  $('menu-sort').onclick = () => {
    settings().tipMenu.sort((a, b) => a.min - b.min);
    change();
  };
  site.onchange = amount.oninput = refresh;
  return { render, refresh, validate };
}
