import { controlLine, goalSteps, isRange, sortGoals } from './goal-steps.js';
import { createStepEditor, el, iconButton } from './step-editor.js';
import { ownOptions } from './viewer-options.js';
import { ownEffect, rangeIssue } from './tip-menu.js';

const MAX_GOALS = 20;

/** The tip goals page. `settings()` is the settings draft. */
export function setupGoals({ settings, patterns, patternDetails, tokenValue, loadToys, loadObs, markDirty, viewerLinks }) {
  const $ = (id) => document.getElementById(id);
  const list = $('goals');
  let cards = new Map(); // goal -> its card
  let pressed = false;
  addEventListener('pointerdown', () => { pressed = true; }, true);
  for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => { pressed = false; }, true);

  const editor = createStepEditor({ settings, patterns, patternDetails, loadToys, loadObs, markDirty, render, onValue: summarize, list });
  const { change } = editor;

  /** Once a name or amount is entered: sort, then move the cards without rebuilding them. */
  function resort() {
    const { goals, goalSort } = settings();
    sortGoals(goals, goalSort);
    summarize();
    // Not while a button is being pressed: moving it would lose the click
    if (pressed) addEventListener('click', () => setTimeout(moveCards), { once: true });
    else setTimeout(moveCards);
  }

  function moveCards() {
    const sorted = settings().goals.map((goal) => cards.get(goal));
    if (sorted.every((card, i) => card === list.children[i])) return;
    const focused = document.activeElement;
    list.replaceChildren(...sorted);
    sorted.forEach((card, i) => { card.querySelector('.goal-number').textContent = i + 1; });
    if (list.contains(focused)) focused.focus();
  }

  function pointsInput(goal, key, label, max) {
    const input = el('input', { type: 'number', min: 1, max, step: 1, value: goal[key], label });
    input.oninput = () => { goal[key] = Number(input.value); markDirty(); summarize(); };
    input.onchange = resort;
    return input;
  }

  function goalCard(goal, i) {
    const { goals } = settings();
    const name = el('input', { type: 'text', className: 'goal-name', maxLength: 60, value: goal.name, label: 'Goal name' });
    name.oninput = () => { goal.name = name.value; markDirty(); summarize(); };
    name.onchange = resort;
    const trigger = el('select', { label: 'When to run this goal', onchange: () => {
      if (trigger.value === 'range') {
        const min = Math.min(goal.tokens || 1, 1_000_000);
        Object.assign(goal, { min, max: Math.min(1_000_000, min + 24) });
        delete goal.tokens;
      } else {
        goal.tokens = goal.min || 500;
        delete goal.min;
        delete goal.max;
      }
      change();
    } }, new Option('Points goal', 'total'), new Option('Tip between', 'range'));
    trigger.value = isRange(goal) ? 'range' : 'total';
    const points = el('div', { className: 'goal-points' }, trigger, ...(isRange(goal)
      ? [pointsInput(goal, 'min', 'From points', 1_000_000), '–', pointsInput(goal, 'max', 'Up to points', 1_000_000)]
      : [pointsInput(goal, 'tokens', 'Points', 10_000_000)]), el('span', { className: 'goal-amount' }));
    const reward = el('select', { label: 'Reward', onchange: () => {
      if (reward.value === 'control') {
        goal.control = { seconds: 180, toys: [] };
        goal.steps = [];
        editor.openMenu(goal.control);
      } else {
        delete goal.control;
        change({});
      }
    } }, new Option('Actions', 'steps'), new Option('Control link', 'control'));
    reward.value = goal.control ? 'control' : 'steps';
    reward.title = 'A control link goes to the viewer whose tip reaches the goal';
    reward.hidden = !viewerLinks();
    return el('div', { className: 'goal-card' },
      el('div', { className: 'goal-head' }, el('span', { className: 'goal-number', textContent: i + 1 }), name, points, reward, ownEffect(goal, markDirty),
        el('span', { className: 'goal-tools' },
          ...(goal.control ? [] : [editor.addStepButton(goal)]),
          iconButton('⧉', 'Duplicate', () => {
            const next = structuredClone(goal);
            next.name = next.name.slice(0, 53) + ' (copy)';
            goals.splice(goals.indexOf(goal) + 1, 0, next);
            change({});
          }, goals.length >= MAX_GOALS),
          iconButton('×', 'Remove', () => {
            if (!confirm(`Remove “${goal.name}”?`)) return;
            goals.splice(goals.indexOf(goal), 1);
            change({});
          }))),
      el('p', { className: 'goal-issue' }),
      ...editor.sceneRow(goal),
      goal.control ? editor.controlRow(goal.control, goal) : editor.stepList(goal));
  }

  /** Everything that depends on typed values, without rebuilding the inputs. */
  function summarize() {
    const { goals } = settings();
    const site = $('goal-site').value;
    const factor = site ? tokenValue(site) : 1;
    const amount = $('goal-amount');
    const points = amount.value && amount.validity.valid ? Number(amount.value) * factor : -1;
    const ranges = goals.filter(isRange);
    const matches = [];
    let total = 0;
    for (const goal of goals) {
      const card = cards.get(goal);
      let match;
      let issue = '';
      let text = 'pts';
      if (isRange(goal)) {
        match = goal.min <= Math.round(points) && Math.round(points) <= goal.max;
        issue = rangeIssue(ranges, goal);
      } else {
        total += goal.tokens;
        match = points >= total;
        // Points goals follow each other: show at which total this one is reached
        if (site) text = `pts · at ${Math.ceil(total / factor)} tokens`;
        else if (total !== goal.tokens) text = `pts · at ${total}`;
      }
      if (match) matches.push(goal.name);
      card.dataset.match = match;
      card.dataset.invalid = Boolean(issue);
      card.querySelector('.goal-issue').textContent = issue;
      card.querySelector('.goal-amount').textContent = text;
    }
    $('goal-match').textContent = points < 0 ? 'Enter an amount' : matches.join(', ') || 'None';
  }

  function render() {
    const { goals, toys, remoteControl } = settings();
    for (const goal of goals) {
      if (goal.control) {
        goal.control = normalControl(goal.control, remoteControl.maxSpeed);
        ownOptions(goal.control, remoteControl);
      }
      goal.steps = goal.control ? [] : goalSteps(goal, toys.route);
      delete goal.action;
    }
    sortGoals(goals, settings().goalSort);
    $('goal-sort').value = settings().goalSort;
    $('goal-count').textContent = `${goals.length} / ${MAX_GOALS} goals`;
    $('add-goal').disabled = goals.length >= MAX_GOALS;
    cards = new Map(goals.map((goal, i) => [goal, goalCard(goal, i)]));
    list.replaceChildren(...cards.values());
    summarize();
    if (!goals.length) list.innerHTML = '<p class="hint">No goals yet.</p>';
  }

  $('add-goal').onclick = () => {
    const { goals } = settings();
    const line = editor.newLine();
    const goal = { name: `Goal ${goals.length + 1}`, tokens: 500, steps: [[line]] };
    goals.push(goal);
    editor.openMenu(line);
    const card = cards.get(goal);
    card.scrollIntoView({ block: 'center' });
    card.querySelector('.goal-name').select();
  };
  $('goal-sort').onchange = (event) => { settings().goalSort = event.target.value; change(); };
  $('goal-site').onchange = $('goal-amount').oninput = summarize;
  return { render, summarize };
}

/** Keeps the same object when it already is a line, so an open bubble stays open. */
function normalControl(control, toyLimit) {
  return Array.isArray(control.toys) ? control : controlLine(control, toyLimit);
}
