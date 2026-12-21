// The editor of tip goals and the tip menu: steps with lines, and bubbles to add tools.
// A control link uses the same bubbles on one line: what the viewer gets, with maximums instead of values.
import { MAX_LINES, MAX_STEPS } from './goal-steps.js';
import { withInfo } from './info.js';
import { SCENE_SECONDS } from './obs-scenes.js';
import { modeList, SOUND, toyPatternList } from './viewer-options.js';

const percent = (value) => Math.round(value * 100) + '%';
const DEFAULT_TOY = { id: 'default', name: 'Default toy' };
const ADD = {
  move: ['Movement'],
  ossm: ['OSSM'],
  toy: ['Toy'],
  torque: ['Torque'],
  webcam: ['My webcam'],
  viewerCam: ['Viewers cam'],
  audio: ['Live sound'],
  chat: ['Live chat'],
  scene: ['OBS scene'],
  line: ['New line', 'Starts at the same time'],
};
const LIVE = ['webcam', 'viewerCam', 'audio', 'chat']; // parts of a control link that are no device
const hasLive = (line, kind) => (kind === 'audio' ? line.viewer.audio !== 'off' : line.viewer[kind]);

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  if (tag === 'button') node.type = 'button';
  const { label, ...rest } = props;
  Object.assign(node, rest);
  if (label) node.setAttribute('aria-label', label);
  node.append(...children);
  return node;
}

export const iconButton = (text, label, onclick, disabled = false) =>
  el('button', { className: 'link icon', textContent: text, label, title: label, onclick, disabled });

export const obsProblem = (obs) => (!obs?.connected ? 'OBS is not connected.'
  : !obs.canSwitch ? 'OBS does not let the overlay switch scenes yet: set Page permissions to Advanced access to OBS.' : '');

/** A list of the scenes of OBS, or a text field while OBS is not connected. */
export function sceneField(obs, value, set, label = 'Scene') {
  if (!obs?.scenes?.length) {
    return el('label', {}, label, el('input', { type: 'text', maxLength: 200, value, placeholder: 'Name as in OBS', oninput: (event) => set(event.target.value) }));
  }
  const select = el('select', { onchange: () => set(select.value) }, ...(value ? [] : [new Option('Choose a scene', '')]),
    ...(value && !obs.scenes.includes(value) ? [new Option(`${value} (not in OBS)`, value)] : []), ...obs.scenes.map((name) => new Option(name, name)));
  select.value = value;
  return el('label', {}, label, select);
}

/**
 * `settings()` is the draft, `render()` draws the page again, `list` holds its cards.
 * `onValue()` is called when a value changes without a new render.
 */
export function createStepEditor({ settings, patterns, patternDetails, loadToys, loadObs, markDirty, render, onValue = () => {}, list }) {
  let open = {}; // { line, menu: true } or { line, tool: the toy entry or the name of a tool }
  let targets = [];
  let obs = null; // what OBS said last
  const controls = new WeakSet(); // lines of a control link

  async function refreshTargets() {
    const before = JSON.stringify(targets);
    try { targets = await loadToys(); } catch { return; /* Saved toys stay editable offline. */ }
    // A needless new render could replace a button while it is being pressed
    if (JSON.stringify(targets) === before) return;
    if (open.menu || (open.tool && typeof open.tool === 'object')) render();
  }

  async function refreshObs() {
    const before = JSON.stringify(obs);
    try { obs = await loadObs(); } catch { return; }
    if (JSON.stringify(obs) !== before && open.tool === 'scene' && !list.querySelector('.scene-line :focus')) render();
  }

  const change = (next = open) => { open = next; markDirty(); render(); };
  const routeHas = (tool) => LIVE.includes(tool) || settings().toys.route !== (tool === 'toy' ? 'ossm' : 'toys');
  const toyChoices = (step, own) => {
    const used = new Set(step.flatMap((line) => line.toys).filter((toy) => toy !== own).map(({ id }) => id));
    return [DEFAULT_TOY, ...targets.filter(({ id }) => id !== 'xt:default'), ...(own ? [own] : [])]
      .filter(({ id }, i, all) => !used.has(id) && all.findIndex((other) => other.id === id) === i);
  };
  const comfortSpeed = () => settings().limits.maxSpeed ?? 1;
  const time = (line) => (controls.has(line) ? `${Math.round(line.seconds / 6) / 10} min` : `${line.seconds} s`);

  function tools(line) {
    const { move, ossm, toys } = line;
    const max = controls.has(line) ? 'max ' : '';
    const torque = (move ?? ossm)?.torqueMode;
    return [
      ...(move ? [['move', 'move', `${move.pattern} · ${percent(move.speed)}`]] : []),
      ...(ossm ? [['ossm', 'ossm', `OSSM · max ${percent(Math.min(line.viewer.maxSpeed, comfortSpeed()))}`]] : []),
      ...(torque ? [['torque', 'torque', torque === 'on' ? `Torque ${(move ?? ossm).torqueOutput}%` : 'Torque off']] : []),
      ...toys.map((toy) => ['toy', toy, `${toy.name} · ${max}${percent(toy.intensity)}`]),
      ...(controls.has(line) ? LIVE.filter((kind) => hasLive(line, kind))
        .map((kind) => [kind, kind, kind === 'audio' ? `Sound · ${SOUND[line.viewer.audio].toLowerCase().replace(/\bi\b/, 'I')}` : ADD[kind][0]]) : []),
      ['time', 'time', time(line)],
    ];
  }

  function bubble(line, [kind, tool, text]) {
    const expanded = open.line === line && open.tool === tool;
    const off = !['time', 'scene'].includes(kind) && !routeHas(kind);
    const node = el('button', { className: `bubble tool-${kind}`, title: off ? 'Not enabled in OSSM & Toys: skipped' : '',
      onclick: () => { open = expanded ? {} : { line, tool }; render(); if (kind === 'toy' && !expanded) refreshTargets(); if (kind === 'scene' && !expanded) refreshObs(); } },
    el('span', { className: 'bubble-text', textContent: text }));
    node.setAttribute('aria-expanded', expanded);
    node.dataset.off = off;
    return node;
  }

  function slider(text, value, { min = 0, max = 100, limit = max, unit = '%', step = 1, info }, set) {
    const props = { min, step, value, label: text };
    const range = el('input', { type: 'range', ...props, max });
    const box = el('input', { type: 'number', ...props, max: limit });
    // Set the limits before the value: a range clamps its value to them
    range.value = box.value = value;
    const apply = (from, to) => () => {
      const next = Math.min(limit, Math.max(min, Math.round((Number(from.value) || 0) / step) * step));
      to.value = next;
      set(next);
      const at = [...from.closest('.goal-line').querySelectorAll('.bubble')].find((b) => b.getAttribute('aria-expanded') === 'true');
      at.querySelector('.bubble-text').textContent = open.tool === 'scene' ? sceneText(open.line) : tools(open.line).find(([, tool]) => tool === open.tool)[2];
      markDirty();
      onValue();
    };
    range.oninput = apply(range, box);
    box.oninput = apply(box, range);
    return el('div', { className: 'goal-slider' }, withInfo(el('span', { textContent: text }), text.toLowerCase(), info), range, el('span', {}, box, ` ${unit}`));
  }

  function choice(text, options, value, set) {
    const select = el('select', { onchange: () => set(select.value) });
    for (const [key, name] of options) select.add(new Option(name, key));
    select.value = value;
    return el('label', {}, text, select);
  }

  const check = (text, hint, checked, set) => withInfo(el('label', { className: 'check' },
    el('input', { type: 'checkbox', checked, onchange: (event) => { set(event.target.checked); change(); } }),
    el('span', { textContent: text })), text.toLowerCase(), hint);
  const part = (title, ...children) => el('div', { className: 'editor-part' }, el('strong', { textContent: title }), ...children);

  /** What the viewer may do with the OSSM. */
  function ossmOptions({ viewer }) {
    const set = (key) => (value) => { viewer[key] = value / 100; };
    const value = (key) => Math.round(viewer[key] * 100);
    const sliders = viewer.allow === 'patterns-sliders';
    const modes = patterns().filter((name) => name !== 'None');
    // The starting speed follows the maximum down
    const start = slider(viewer.speedSlider ? 'Starting speed' : 'Speed', Math.min(value('speed'), value('maxSpeed')), {},
      (speed) => { viewer.speed = Math.min(speed / 100, viewer.maxSpeed); });
    const showStart = () => { for (const input of start.querySelectorAll('input')) input.value = value('speed'); };
    start.addEventListener('change', showStart);
    return [
      part('Speed',
        slider('Maximum speed', value('maxSpeed'), { min: 5 }, (max) => {
          viewer.maxSpeed = max / 100;
          viewer.speed = Math.min(viewer.speed, viewer.maxSpeed);
          showStart();
        }),
        start,
        check('Viewer sets the speed', `Never above ${percent(comfortSpeed())}, your comfort limit.`, viewer.speedSlider, (on) => { viewer.speedSlider = on; })),
      part('Range',
        slider('Start of the range', value('minDepth'), { max: 95 }, set('minDepth')),
        slider('End of the range', value('maxDepth'), { min: 10 }, set('maxDepth')),
        check('Mouse control', 'The viewer drags the OSSM within this range.', viewer.manual, (on) => { viewer.manual = on; })),
      part(sliders ? 'Depth and stroke at the start' : 'Depth and stroke',
        slider('Depth', value('depth'), {}, set('depth')),
        slider('Stroke length', value('stroke'), {}, set('stroke')),
        ...(sliders ? [slider('Maximum stroke length', value('maxStroke'), { min: 5 }, set('maxStroke'))] : []),
        check('Viewer sets depth and stroke', 'Always within the range above.', sliders, (on) => { viewer.allow = on ? 'patterns-sliders' : 'patterns'; })),
      el('div', { className: 'editor-part wide' }, el('strong', { textContent: 'Modes the viewer can choose' }),
        modes.length ? modeList(modes, patternDetails(), viewer.patterns, (names) => { viewer.patterns = names; markDirty(); })
          : el('p', { className: 'hint', textContent: 'The modes appear here as soon as the OSSM is connected.' })),
    ];
  }

  function liveOptions(kind, { viewer }) {
    const hint = (text) => el('p', { className: 'hint', textContent: text });
    if (kind === 'audio') {
      return [choice('Who is heard', Object.entries(SOUND), viewer.audio, (who) => { viewer.audio = who; change(); }),
        hint('If OBS records the sound of this computer, your stream hears the viewer too.')];
    }
    return [...(kind === 'webcam' ? [] : [hint({
      viewerCam: 'You see the viewer in the control panel, never in OBS.',
      chat: 'You answer in the control panel.',
    }[kind])]), ...(kind === 'webcam' ? [el('button', { className: 'link to-camera', textContent: 'Choose my camera',
      onclick: () => document.querySelector('#categories [aria-controls=page-links]').click() })] : [])];
  }

  function editor(step, line) {
    const { tool } = open;
    const kind = typeof tool === 'object' ? 'toy' : tool;
    const control = controls.has(line);
    const { move, ossm } = line;
    const body = el('div', { className: `goal-editor tool-${kind}` });
    if (kind === 'move') {
      const names = [...new Set([...patterns(), move.pattern])];
      body.append(choice('Pattern', names.map((name) => [name, name]), move.pattern, (name) => { move.pattern = name; change(); }));
      for (const [key, text] of [['speed', 'Speed'], ['depth', 'Depth'], ['stroke', 'Stroke'], ['sensation', 'Sensation']]) {
        body.append(slider(text, Math.round((move[key] ?? 0) * 100), { min: key === 'sensation' ? -100 : 0 }, (value) => { move[key] = value / 100; }));
      }
    } else if (kind === 'ossm') {
      body.append(...ossmOptions(line));
    } else if (LIVE.includes(kind)) {
      body.append(...liveOptions(kind, line));
    } else if (kind === 'torque') {
      const target = move ?? ossm;
      body.append(choice('Torque', [['on', 'On'], ['off', 'Off']], target.torqueMode, (mode) => { target.torqueMode = mode; change(); }));
      if (target.torqueMode === 'on') body.append(slider('Force', target.torqueOutput, { min: 5 }, (value) => { target.torqueOutput = value; }));
    } else if (kind === 'toy') {
      body.append(choice('Toy', toyChoices(step, tool).map(({ id, name }) => [id, name]), tool.id, (id) => {
        const { name } = toyChoices(step, tool).find((toy) => toy.id === id);
        Object.assign(tool, { id, name });
        change();
      }), slider(control ? 'Maximum intensity' : 'Intensity', Math.round(tool.intensity * 100),
        { info: `Limited to ${percent(settings().toys.maxIntensity)} by the maximum toy intensity in OSSM & Toys.` }, (value) => { tool.intensity = value / 100; }));
      if (control) {
        body.append(el('div', { className: 'editor-part wide' },
          el('strong', { textContent: line.toys.length > 1 ? 'Patterns the viewer can choose · all toys of this link' : 'Patterns the viewer can choose' }),
          toyPatternList(line.viewer.toyPatterns, (names) => { line.viewer.toyPatterns = names; markDirty(); })));
      }
    } else if (control) {
      body.append(slider('Duration', line.seconds / 60, { min: 0.5, max: 30, limit: 60, unit: 'min', step: 0.5 }, (value) => { line.seconds = value * 60; }));
    } else {
      body.append(slider('Duration', line.seconds, { min: 1, max: 300, limit: 3600, unit: 's' }, (value) => { line.seconds = value; }));
    }
    if (kind !== 'time') {
      body.append(el('button', { className: 'link remove-tool', textContent: `Remove ${ADD[kind][0]}`, onclick: () => {
        if (kind === 'move' || kind === 'ossm') delete line[kind];
        else if (LIVE.includes(kind)) line.viewer[kind] = kind === 'audio' ? 'off' : false;
        else if (kind === 'torque') { delete (move ?? ossm).torqueMode; delete (move ?? ossm).torqueOutput; }
        else line.toys.splice(line.toys.indexOf(tool), 1);
        change({});
      } }));
    }
    return body;
  }

  // ---- The scene in OBS: of the whole action or goal, not of a line
  const sceneText = (scene) => `OBS scene · ${scene.name || 'choose'} · ${scene.seconds} s`;
  /** The scene of an action or goal as a row of its own, above its steps. */
  function sceneRow(owner) {
    const { scene } = owner;
    if (!scene) return [];
    const row = el('div', { className: 'goal-line scene-line' }, el('div', { className: 'bubbles' }, bubble(scene, ['scene', 'scene', sceneText(scene)])));
    if (open.line === scene) {
      const problem = obsProblem(obs);
      row.append(el('div', { className: 'goal-editor tool-scene' },
        sceneField(obs, scene.name, (name) => { scene.name = name; row.querySelector('.bubble-text').textContent = sceneText(scene); markDirty(); }),
        slider('Duration', scene.seconds, { min: SCENE_SECONDS[0], max: 120, limit: SCENE_SECONDS[1], unit: 's', info: 'After this, OBS goes back to the scene you had. If you switch scene yourself in the meantime, it stays there.' },
          (value) => { scene.seconds = value; }),
        choice('Switch when', [['start', 'It starts'], ['tip', 'The tip comes in']], scene.at, (at) => { scene.at = at; change(); }),
        ...(obs && problem ? [el('p', { className: 'hint wide' }, `${problem} `, el('button', { className: 'link to-camera', textContent: 'Set up scenes',
          onclick: () => { document.querySelector('#categories [aria-controls=page-overlay]').click(); document.getElementById('obs-scenes').scrollIntoView(); } }))] : []),
        el('button', { className: 'link remove-tool', textContent: 'Remove OBS scene', onclick: () => { delete owner.scene; change({}); } })));
    }
    return [row];
  }

  const newLine = () => ({ seconds: 60, toys: [] });

  function add(step, line, kind, owner) {
    if (kind === 'scene') {
      owner.scene = { name: obs?.scenes?.find((name) => name !== obs.scene) ?? '', seconds: 20, at: 'start' };
      // An action can be only a scene: the empty step it was added from is not needed
      if (owner.steps?.length === 1 && step.length === 1 && !line.move && !line.toys.length && !controls.has(line)) owner.steps = [];
      change({ line: owner.scene, tool: 'scene' });
      list.querySelector('.scene-line .goal-editor :is(select, input)')?.focus();
      refreshObs();
      return undefined;
    }
    if (kind === 'line') {
      const next = newLine();
      step.push(next);
      return openMenu(next);
    }
    let tool = kind;
    if (kind === 'move') line.move = { pattern: patterns()[0] ?? 'Simple Stroke', speed: 0.3, depth: 0.6, stroke: 0.5, sensation: 0 };
    else if (kind === 'ossm') line.ossm = {};
    else if (LIVE.includes(kind)) line.viewer[kind] = kind === 'audio' ? 'both' : true;
    else if (kind === 'torque') Object.assign(line.move ?? line.ossm, { torqueMode: 'on', torqueOutput: settings().behavior.torqueOutput });
    else {
      const { id, name } = toyChoices(step)[0];
      tool = { id, name, intensity: controls.has(line) ? settings().toys.maxIntensity : 0.3 };
      line.toys.push(tool);
    }
    change({ line, tool });
    list.querySelector('.goal-editor :is(select, input)')?.focus();
    return undefined;
  }

  function menu(step, line, owner) {
    const ossmOff = !routeHas('move') ? 'Enable the OSSM in OSSM & Toys' : '';
    const blocked = {
      move: ossmOff || (step.some((other) => other.move) ? 'This step already has a movement' : ''),
      ossm: ossmOff || (line.ossm ? 'Already added' : ''),
      toy: !routeHas('toy') ? 'Enable toys in OSSM & Toys' : toyChoices(step).length ? '' : 'All toys are used here',
      torque: !(line.move ?? line.ossm) ? 'Add the OSSM first' : (line.move ?? line.ossm).torqueMode ? 'Already added' : '',
      scene: owner.scene ? 'Already added' : '',
      line: step.length >= MAX_LINES ? `At most ${MAX_LINES} lines` : '',
    };
    if (controls.has(line)) for (const kind of LIVE) blocked[kind] = hasLive(line, kind) ? 'Already added' : '';
    const kinds = controls.has(line) ? ['ossm', 'toy', ...LIVE, 'torque', 'scene'] : ['move', 'toy', 'torque', 'scene', 'line'];
    return el('div', { className: 'tool-menu' }, ...kinds.map((kind) => el('button', {
      className: `tool-${kind}`, disabled: Boolean(blocked[kind]), onclick: () => add(step, line, kind, owner),
    }, el('span', {}, ADD[kind][0], el('small', { textContent: blocked[kind] || ADD[kind][1] || '' })))));
  }

  function openMenu(line) {
    change({ line, menu: true });
    refreshTargets();
    refreshObs();
  }

  function lineRow(step, line, owner, remove) {
    const adding = open.line === line && open.menu;
    const plus = el('button', { className: 'plus', textContent: '+', label: 'Add to this line', title: 'Add to this line', onclick: () => {
      open = adding ? {} : { line, menu: true };
      render();
      if (!adding) { refreshTargets(); refreshObs(); }
    } });
    plus.setAttribute('aria-expanded', Boolean(adding));
    const bubbles = el('div', { className: 'bubbles' }, ...tools(line).map((tool) => bubble(line, tool)), plus);
    if (remove) bubbles.append(remove);
    const row = el('div', { className: 'goal-line' }, bubbles);
    if (adding) row.append(menu(step, line, owner));
    else if (open.line === line && open.tool) row.append(editor(step, line));
    return row;
  }

  /** The steps of a goal or action. */
  function stepList(owner) {
    return el('ol', { className: 'goal-steps' }, ...owner.steps.map((step, i) => el('li', {}, el('div', {}, ...step.map((line) => {
      const last = step.length === 1;
      const remove = iconButton('×', last ? `Remove step ${i + 1}` : 'Remove this line', () => {
        if (last) owner.steps.splice(i, 1);
        else step.splice(step.indexOf(line), 1);
        change({});
      });
      return lineRow(step, line, owner, remove);
    })))));
  }

  const addStepButton = (owner) => el('button', { className: 'link add-step', textContent: '+ Step', disabled: owner.steps.length >= MAX_STEPS,
    title: 'Runs after the steps above', onclick: () => {
      const line = newLine();
      owner.steps.push([line]);
      openMenu(line);
    } });

  /** The one line of a control link. */
  function controlRow(line, owner = line) {
    controls.add(line);
    return el('div', { className: 'goal-control' }, lineRow([line], line, owner));
  }

  return { sceneRow, stepList, addStepButton, controlRow, openMenu, newLine, change };
}
