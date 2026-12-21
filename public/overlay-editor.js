// Settings → OBS overlay: choose a style, then move, resize, add and remove elements on the preview itself.
import {
  ALIGN, cleanBox, cleanElements, cleanStyles, CLOCKS, DATES, DIRECTIONS, dragBox, EFFECTS, elementsOf, ENTRANCES, FITS, fontFamily, FONTS, HEIGHT, HOURS, LOOKS, MAX_ALL_PICTURES,
  MAX_ELEMENTS, MAX_PICTURES, MAX_STYLES, SHAPES, SOUNDS, STYLES, THEMES, TIMERS, TYPES, WIDTH, WORDING, cleanWording,
} from './overlay-layout.js';
import { infoButton, withInfo } from './info.js';
import { readPicture } from './overlay-pictures.js';
import { el } from './step-editor.js';

const MAX_UNDO = 50;
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const COLORS = ['accent', 'accent2'];

/** `root` holds the controls, `stage` is the preview. `settings()` is the draft of all settings. */
export function setupOverlayEditor({ root, stage, settings, markDirty }) {
  const styles = el('div', { className: 'overlay-styles' });
  const layer = el('div', { className: 'overlay-layer' });
  const lineX = el('div', { className: 'overlay-line x', hidden: true });
  const lineY = el('div', { className: 'overlay-line y', hidden: true });
  const undoButton = el('button', { textContent: 'Undo', onclick: () => undo() });
  const chips = el('div', { className: 'bubbles' });
  const panel = el('div');
  const general = el('div', { className: 'overlay-general' });
  stage.before(el('h3', { textContent: 'Style' }), styles, el('div', { className: 'overlay-head' },
    el('h3', {}, 'Preview ', infoButton('the preview', 'Drag an element to move it and its edges to resize it. Where nothing is live yet, you see an example.')), undoButton));
  const files = el('input', { type: 'file', accept: 'image/*', hidden: true });
  const message = el('p', { className: 'overlay-message' });
  message.setAttribute('role', 'status');
  stage.append(layer);
  layer.append(lineX, lineY);
  root.append(el('div', { className: 'goal-card overlay-elements' }, chips, message, panel), files, general);

  let overlay = null;
  let selected = null; // the id of an element
  let adding = false;
  let history = [];
  const boxes = new Map();

  const find = (id) => overlay.elements.find((element) => element.id === id);
  const state = () => JSON.stringify(overlay);
  function remember(before = state()) {
    if (history.at(-1) !== before) history.push(before);
    history = history.slice(-MAX_UNDO);
    undoButton.disabled = false;
  }
  function undo() {
    if (!history.length) return;
    Object.assign(overlay, JSON.parse(history.pop()));
    if (!find(selected)) selected = null;
    update();
  }
  /** After a change by the user: draw everything again and tell the page. */
  function update() {
    draw();
    markDirty();
  }
  function change(action) {
    remember();
    action();
    update();
  }
  function select(id) {
    message.textContent = '';
    selected = id;
    adding = false;
    draw();
  }

  // ---- The preview ----------------------------------------------------------

  const percent = (value, total) => `${100 * value / total}%`;
  function place(box, { x, y, w, h }) {
    Object.assign(box.style, { left: percent(x, WIDTH), top: percent(y, HEIGHT), width: percent(w, WIDTH), height: percent(h, HEIGHT) });
  }
  function guide({ x, y } = {}) {
    lineX.hidden = x === undefined;
    lineY.hidden = y === undefined;
    if (x !== undefined) lineX.style.left = percent(x, WIDTH);
    if (y !== undefined) lineY.style.top = percent(y, HEIGHT);
  }

  function drag(event, id, mode) {
    if (event.button) return;
    const box = boxes.get(id);
    if (selected !== id) select(id);
    box.focus({ preventScroll: true });
    const element = find(id);
    const start = { x: element.x, y: element.y, w: element.w, h: element.h };
    const before = state();
    const scale = WIDTH / layer.clientWidth;
    const others = overlay.elements.filter((other) => other !== element);
    let moved = false;
    let wanted = null;
    const apply = () => {
      if (!wanted) return;
      const { dx, dy, free, ratio } = wanted;
      wanted = null;
      const next = dragBox(start, mode, dx, dy, others, { reach: free ? 0 : 7 * scale, ratio });
      Object.assign(element, cleanBox(next.box, element.type));
      place(box, element);
      guide(next.lines);
      showNumbers(element);
      markDirty();
    };
    const onMove = (e) => {
      const dx = (e.clientX - event.clientX) * scale;
      const dy = (e.clientY - event.clientY) * scale;
      if (!moved && Math.hypot(dx, dy) < 3 * scale) return;
      if (!moved) { moved = true; remember(before); }
      if (!wanted) requestAnimationFrame(apply);
      wanted = { dx, dy, free: e.altKey, ratio: e.shiftKey };
    };
    const stop = () => {
      box.removeEventListener('pointermove', onMove);
      box.removeEventListener('pointerup', stop);
      box.removeEventListener('pointercancel', stop);
      apply();
      guide();
      if (moved) update();
    };
    box.setPointerCapture(event.pointerId);
    box.addEventListener('pointermove', onMove);
    box.addEventListener('pointerup', stop);
    box.addEventListener('pointercancel', stop);
  }

  const STEPS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  function key(event, id) {
    const element = find(id);
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') undo();
    else if (['Delete', 'Backspace'].includes(event.key)) removeElement(id);
    else if (event.key === 'Enter' || event.key === ' ') select(id);
    else if (STEPS[event.key]) {
      const [dx, dy] = STEPS[event.key].map((step) => step * 8);
      selected = id;
      change(() => Object.assign(element, cleanBox(event.shiftKey ? { ...element, w: element.w + dx, h: element.h + dy }
        : { ...element, x: element.x + dx, y: element.y + dy }, element.type)));
    } else return;
    event.preventDefault();
    (boxes.get(selected) ?? undoButton).focus({ preventScroll: true });
  }

  function drawBoxes() {
    for (const [id, box] of boxes) if (!find(id)) { box.remove(); boxes.delete(id); }
    overlay.elements.forEach((element, i) => {
      const { id, type } = element;
      let box = boxes.get(id);
      if (!box) {
        box = el('div', { className: 'overlay-box', tabIndex: 0, onkeydown: (e) => key(e, id), onpointerdown: (e) => drag(e, id, e.target.dataset.edge ?? 'move') },
          el('span', { className: 'overlay-name' }),
          ...HANDLES.map((edge) => { const handle = el('i'); handle.dataset.edge = edge; return handle; }));
        box.setAttribute('role', 'button');
        boxes.set(id, box);
        layer.append(box);
      }
      box.firstChild.textContent = TYPES[type].label;
      box.setAttribute('aria-label', `${TYPES[type].label}. Arrow keys move, Shift and arrow keys resize, Delete removes`);
      box.setAttribute('aria-pressed', id === selected);
      box.style.setProperty('--tool', TYPES[type].color);
      box.style.zIndex = id === selected ? MAX_ELEMENTS + 1 : i;
      place(box, element);
    });
  }

  // ---- Elements -------------------------------------------------------------

  function addElement(type) {
    if (overlay.elements.length >= MAX_ELEMENTS) return;
    const { w, h } = TYPES[type];
    // In the middle, and a bit further when something is there already
    let x = (WIDTH - w) / 2;
    let y = (HEIGHT - h) / 2;
    message.textContent = '';
    while (overlay.elements.some((other) => Math.abs(other.x - x) < 20 && Math.abs(other.y - y) < 20)) { x += 40; y += 40; }
    change(() => {
      overlay.elements = cleanElements([...overlay.elements, { type, x, y, w, h }]);
      selected = overlay.elements.at(-1).id;
      adding = false;
    });
    if (type === 'picture' && !settings().overlayPictures.length) files.click();
  }

  // ---- Pictures -------------------------------------------------------------

  /** Shows a picture in an element, with the box in the shape of the picture. */
  function usePicture(element, id, ratio) {
    const width = Math.min(element.w, element.h * ratio);
    Object.assign(element, { picture: id }, cleanBox({ ...element, w: width, h: width / ratio }, 'picture'));
  }
  async function addPicture(file, element) {
    const library = settings().overlayPictures;
    message.textContent = 'Adding the picture…';
    try {
      if (library.length >= MAX_PICTURES) throw new Error(`You can keep ${MAX_PICTURES} pictures. Delete one first.`);
      const { ratio, still, ...picture } = await readPicture(file);
      if (library.reduce((sum, { image }) => sum + image.length, picture.image.length) > MAX_ALL_PICTURES) {
        throw new Error('All pictures together are too large. Delete one first.');
      }
      // Saving or switching can have replaced the draft in the meantime
      settings().overlayPictures.push(picture);
      const target = element && find(element);
      change(() => { if (target) usePicture(target, picture.id, ratio); });
      message.textContent = still ? 'This animation is larger than 370 kB, so it stands still. A smaller GIF keeps moving.' : '';
    } catch (error) {
      message.textContent = error.message;
    }
  }
  files.onchange = () => {
    const [file] = files.files;
    files.value = '';
    if (file) addPicture(file, selected);
  };
  // A picture from the desktop can be dropped right on the preview
  stage.ondragover = (event) => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); };
  stage.ondrop = (event) => {
    const [file] = event.dataTransfer.files;
    if (!file) return;
    event.preventDefault();
    if (overlay.elements.length >= MAX_ELEMENTS) return;
    addElementAt('picture', event);
    addPicture(file, selected);
  };
  function addElementAt(type, event) {
    const box = layer.getBoundingClientRect();
    const { w, h } = TYPES[type];
    change(() => {
      overlay.elements = cleanElements([...overlay.elements, { type, w, h,
        x: (event.clientX - box.left) / box.width * WIDTH - w / 2, y: (event.clientY - box.top) / box.height * HEIGHT - h / 2 }]);
      selected = overlay.elements.at(-1).id;
      adding = false;
    });
  }

  function pictureList(element) {
    const library = settings().overlayPictures;
    return el('div', { className: 'wide overlay-pictures' }, ...library.map((picture) => {
      const image = el('img', { src: picture.image, alt: '' });
      const tile = el('button', { className: 'overlay-picture', label: picture.name, title: picture.name,
        onclick: () => change(() => usePicture(element, picture.id, image.naturalWidth / image.naturalHeight || 1)) }, image);
      tile.setAttribute('aria-pressed', element.picture === picture.id);
      return el('span', {}, tile, el('button', { className: 'overlay-delete', textContent: '×', label: `Delete ${picture.name}`, title: 'Delete this picture', onclick: () => {
        if (!confirm(`Delete “${picture.name}”? It also disappears from your own styles and shows.`)) return;
        settings().overlayPictures = settings().overlayPictures.filter((other) => other !== picture);
        update();
      } }));
    }), el('button', { className: 'attachment-add', textContent: '+ Add picture', disabled: library.length >= MAX_PICTURES, onclick: () => files.click() }));
  }
  function removeElement(id) {
    change(() => {
      overlay.elements = overlay.elements.filter((element) => element.id !== id);
      selected = null;
    });
  }

  function drawChips() {
    const plus = el('button', { className: 'plus', textContent: '+', label: 'Add element', title: 'Add element', disabled: overlay.elements.length >= MAX_ELEMENTS,
      onclick: () => { adding = !adding; selected = null; draw(); } });
    plus.setAttribute('aria-expanded', adding);
    chips.replaceChildren(...overlay.elements.map(({ id, type }) => {
      const chip = el('button', { className: 'bubble', onclick: () => select(selected === id ? null : id) }, el('span', { className: 'bubble-text', textContent: TYPES[type].label }));
      chip.setAttribute('aria-expanded', id === selected);
      chip.style.setProperty('--tool', TYPES[type].color);
      return chip;
    }), plus);
  }

  /** A value that changes while typing or sliding is one step to undo. */
  function live(input, set) {
    let before = null;
    input.onfocus = input.onpointerdown = () => { before ??= state(); };
    input.oninput = () => {
      const then = before ?? state();
      set(input.value);
      if (before !== '') remember(then);
      before = '';
      markDirty();
    };
    input.onchange = () => { before = null; };
    return input;
  }
  const choice = (text, options, value, set) => {
    const input = el('select', { onchange: () => change(() => set(input.value)) }, ...Object.entries(options).map(([id, name]) => new Option(name, id)));
    input.value = value;
    return el('label', {}, text, input);
  };
  const check = (text, value, set, hint) => withInfo(el('label', { className: 'check' },
    el('input', { type: 'checkbox', checked: value, onchange: (e) => change(() => set(e.target.checked)) }),
    el('span', { textContent: text })), text.toLowerCase(), hint);
  const range = (text, value, min, max, unit, set) => {
    const out = el('output', { textContent: value + unit });
    return el('label', { className: 'goal-slider' }, el('span', { textContent: text }),
      live(el('input', { type: 'range', min, max, value }), (next) => { out.textContent = next + unit; set(Number(next)); }), out);
  };
  const color = (text, value, set) => el('label', { className: 'overlay-color', title: text }, live(el('input', { type: 'color', value, label: text }), set));

  let fontsOpen = ''; // the list that is open: choosing a font draws it again
  /** Every font in its own letters. `standard`: the name of the first choice. */
  function fontPicker(text, value, standard, set) {
    const nameOf = (font) => (font === 'standard' ? standard : FONTS[font]);
    const list = el('div', { className: 'overlay-fonts' }, ...Object.keys(FONTS).map((font) => {
      const button = el('button', { textContent: nameOf(font), onclick: () => {
        change(() => set(font));
        document.querySelector('.overlay-font[open] [aria-pressed=true]')?.focus({ preventScroll: true });
      } });
      button.style.fontFamily = fontFamily(font);
      button.setAttribute('aria-pressed', font === value);
      return button;
    }));
    const now = el('b', { textContent: nameOf(value) });
    now.style.fontFamily = fontFamily(value);
    const box = el('details', { className: 'wide overlay-font', open: fontsOpen === standard }, el('summary', {}, `${text}: `, now), list);
    box.ontoggle = () => { if (box.isConnected) fontsOpen = box.open ? standard : fontsOpen === standard ? '' : fontsOpen; };
    return box;
  }

  const TITLES = { until: 'Show ends in', since: 'Live for' };
  /** What every element with words has. */
  const words = (element) => [
    fontPicker('Font', element.font, 'Same as all elements', (value) => { element.font = value; }),
    el('div', { className: 'overlay-own-color' }, check('Own text color', Boolean(element.color), (value) => { element.color = value ? overlay.accent : ''; }),
      ...(element.color ? [color('Text color', element.color, (value) => { element.color = value; })] : [])),
  ];
  const letters = (element) => [...words(element), choice('Align', ALIGN, element.align, (value) => { element.align = value; })];

  /** The motor itself: the same on the viewer page, so it does not belong to one element. */
  function motorFields() {
    const { motor } = overlay;
    motor.text = cleanWording(motor.text);
    const [min, max] = WORDING.size;
    return [
      el('div', { className: 'overlay-own-color' }, check('Own motor color', Boolean(motor.color), (value) => { motor.color = value ? overlay.accent : ''; }),
        ...(motor.color ? [color('Motor color', motor.color, (value) => { motor.color = value; })] : [])),
      check('Ventilation slots', motor.vents, (value) => { motor.vents = value; }),
      withInfo(el('label', {}, 'Text on the motor', live(el('textarea', { rows: 2, maxLength: 40, value: motor.label, placeholder: 'Your name, for example' }), (value) => { motor.label = value; })), 'the motor', 'Viewers with a control link see the same motor on their page. Drag, turn and stretch the text under Viewer links → Your motor.'),
      range('Size of the text', motor.text.size, min, max, '%', (value) => { motor.text.size = value; }),
      check('Vertical text', Boolean(motor.text.vertical), (value) => { motor.text.vertical = value ? 1 : 0; }),
      check('Mirror the text left/right', Boolean(motor.text.flipX), (value) => { motor.text.flipX = value ? 1 : 0; }),
      check('Mirror the text up/down', Boolean(motor.text.flipY), (value) => { motor.text.flipY = value ? 1 : 0; }),
      fontPicker('Font on the motor', motor.font, 'Same as the overlay', (value) => { motor.font = value; }),
      el('div', { className: 'overlay-own-color' }, check('Own text color on the motor', Boolean(motor.textColor), (value) => { motor.textColor = value ? overlay.accent2 : ''; }),
        ...(motor.textColor ? [color('Text color on the motor', motor.textColor, (value) => { motor.textColor = value; })] : [])),
    ];
  }

  let numbers = {};
  function showNumbers(element) {
    for (const [name, input] of Object.entries(numbers)) if (input !== document.activeElement) input.value = element[name];
  }

  function drawPanel() {
    numbers = {};
    if (adding) {
      panel.replaceChildren(el('div', { className: 'tool-menu' }, ...Object.entries(TYPES).map(([type, { label, hint, color: tool }]) => {
        const button = el('button', { onclick: () => addElement(type) }, el('span', { textContent: label }));
        button.title = hint;
        button.style.setProperty('--tool', tool);
        return button;
      })));
      return;
    }
    const element = find(selected);
    if (!element) { panel.replaceChildren(); return; }
    const { type, id } = element;
    const fields = [];
    if (type === 'text') {
      fields.push(el('label', { className: 'wide' }, 'Text', live(el('textarea', { rows: 2, maxLength: 300, value: element.text }), (value) => { element.text = value; })),
        ...letters(element), check('Scroll', element.scroll, (value) => { element.scroll = value; }, 'Runs from right to left, at the height of the box.'));
    }
    if (type === 'picture') {
      fields.push(pictureList(element), choice('Corners', SHAPES, element.shape, (value) => {
        element.shape = value;
        const side = Math.min(element.w, element.h);
        if (value === 'circle') Object.assign(element, cleanBox({ ...element, w: side, h: side }, type));
      }));
      // A circle is always filled
      if (element.shape !== 'circle') fields.push(choice('Size in the box', FITS, element.fit, (value) => { element.fit = value; }));
    }
    if (type === 'clock') {
      fields.push(choice('Show', CLOCKS, element.show, (value) => { element.show = value; }));
      if (element.show !== 'time') fields.push(choice('Date', DATES, element.dates, (value) => { element.dates = value; }));
      if (element.show !== 'date') {
        fields.push(choice('Hours', HOURS, element.hours, (value) => { element.hours = value; }),
          check('Show seconds', element.seconds, (value) => { element.seconds = value; }));
      }
      fields.push(...letters(element));
    }
    if (type === 'timer') {
      fields.push(choice('Counts', TIMERS, element.mode, (value) => {
        if (element.title === TITLES[element.mode]) element.title = TITLES[value];
        element.mode = value;
      }), el('label', {}, 'Time', live(el('input', { type: 'time', value: element.time }), (value) => { if (value) element.time = value; })),
      el('label', {}, 'Text above it', live(el('input', { type: 'text', maxLength: 60, value: element.title }), (value) => { element.title = value; })), ...letters(element));
    }
    if (type === 'alert') {
      const pick = (text, options, key) => choice(text, options, element[key], (value) => { element[key] = value; });
      const test = (text, play) => el('button', { textContent: text, onclick: () => stage.querySelector('iframe')?.contentWindow.postMessage({ play }, location.origin) });
      const tip = { user: 'example_viewer', tokens: 25, points: 25, item: 'Example action', status: 'queued', goals: [] };
      fields.push(
        el('div', { className: 'wide small-buttons' }, test('▶ Try a tip', tip), test('▶ Try a big tip', { ...tip, tokens: element.bigFrom, points: element.bigFrom }),
          test('▶ Try a goal', { goal: { name: 'Example goal' } })),
        pick('Entrance', ENTRANCES, 'entrance'), range('Stays', element.stay, 2, 15, ' s', (value) => { element.stay = value; }),
        check('Show the amount', element.amount, (value) => { element.amount = value; }),
        check('Show the action', element.action, (value) => { element.action = value; }),
        el('label', {}, 'Your words below it', live(el('input', { type: 'text', maxLength: 60, value: element.title }), (value) => { element.title = value; })),
        check('Also when a goal is reached', element.goals, (value) => { element.goals = value; }),
        pick('Effect for every tip', EFFECTS, 'effect'),
        el('label', {}, 'A big tip is from (OST points)', live(el('input', { type: 'number', min: 1, max: 1_000_000, value: element.bigFrom }), (value) => { if (Number(value) >= 1) element.bigFrom = Math.round(Number(value)); })),
        pick('Effect for a big tip', EFFECTS, 'bigEffect'), pick('Effect for a goal', EFFECTS, 'goalEffect'),
        pick('Sound for a tip', SOUNDS, 'sound'), pick('Sound for a goal', SOUNDS, 'goalSound'),
        withInfo(range('Volume', element.volume, 0, 100, '%', (value) => { element.volume = value; }), 'effects and sound',
          'An action in Tip menu and a goal in Tip goals can each have their own effect. In OBS, tick “Control audio via OBS” in the Browser source to set the sound there.'));
    }
    if (type === 'next') fields.push(range('Number of actions', element.count, 1, 10, '', (value) => { element.count = value; }));
    if (type === 'machine') {
      fields.push(choice('Points to', DIRECTIONS, element.direction, (value) => {
        // Turned a quarter: the box turns along
        const turned = ['up', 'down'].includes(value) !== ['up', 'down'].includes(element.direction);
        element.direction = value;
        if (turned) Object.assign(element, cleanBox({ ...element, w: element.h, h: element.w }, type));
      }), check('Show the attachment', element.attachment, (value) => { element.attachment = value; }, 'Everyone in your stream sees the picture from Viewer links.'),
      ...motorFields());
    }
    if (type === 'toys') {
      fields.push(choice('Shown as', LOOKS, element.look, (value) => { element.look = value; }),
        el('div', { className: 'overlay-colors' }, el('span', { textContent: 'Color per toy' }),
          el('div', {}, ...element.colors.map((value, i) => color(`Toy ${i + 1}`, value, (next) => { element.colors = element.colors.with(i, next); })))),
        check('Show toy names', element.names, (value) => { element.names = value; }),
        check('Include the OSSM', element.ossm, (value) => { element.ossm = value; }, 'Its position as an extra line.'));
    }
    if (type === 'tips') fields.push(range('Number of tips', element.count, 1, 10, '', (value) => { element.count = value; }));
    if ('font' in element && !('align' in element)) fields.push(...words(element));
    fields.push(check('Background', element.card, (value) => { element.card = value; }),
      range('Opacity', element.opacity, 20, 100, '%', (value) => { element.opacity = value; }));
    const number = (key, text) => {
      numbers[key] = live(el('input', { type: 'number', min: 0, max: ['x', 'w'].includes(key) ? WIDTH : HEIGHT, value: element[key] }), (value) => {
        if (value === '') return;
        Object.assign(element, cleanBox({ ...element, [key]: value }, type));
        drawBoxes();
      });
      numbers[key].addEventListener('blur', () => showNumbers(element));
      return el('label', {}, text, numbers[key]);
    };
    const editor = el('div', { className: 'goal-editor overlay-editor' }, ...fields,
      el('div', { className: 'wide overlay-numbers' }, number('x', 'Left'), number('y', 'Top'), number('w', 'Width'), number('h', 'Height')),
      el('div', { className: 'wide overlay-actions' },
        el('button', { className: 'link', textContent: 'Duplicate', disabled: overlay.elements.length >= MAX_ELEMENTS, onclick: () => change(() => {
          const { id: _, ...copy } = element;
          overlay.elements = cleanElements([...overlay.elements, { ...copy, x: element.x + 40, y: element.y + 40 }]);
          selected = overlay.elements.at(-1).id;
        }) }),
        el('button', { className: 'link', textContent: 'Bring to front', disabled: overlay.elements.at(-1) === element, onclick: () => change(() => {
          overlay.elements = [...overlay.elements.filter((other) => other !== element), element];
        }) }),
        el('button', { className: 'link remove-tool', textContent: `Remove ${TYPES[type].label}`, onclick: () => removeElement(id) })));
    editor.style.setProperty('--tool', TYPES[type].color);
    panel.replaceChildren(editor);
  }

  // ---- Styles and what applies to every element -------------------------------

  const lookOf = ({ theme, font = 'standard', accent, accent2, elements }) => JSON.stringify([theme, font, accent, accent2, elements.map(({ id, ...element }) => element)]);
  const copyOf = ({ theme, font = 'standard', accent, accent2, elements }) => ({ theme, font, accent, accent2, elements: structuredClone(elements) });

  function styleButton(style, ...text) {
    const thumb = el('span', { className: 'overlay-thumb' });
    thumb.dataset.theme = style.theme;
    thumb.style.setProperty('--one', style.accent);
    thumb.style.setProperty('--two', style.accent2);
    for (const element of style.elements) {
      const part = el('i', { className: `thumb-${element.type}` });
      place(part, element);
      const picture = element.type === 'picture' && settings().overlayPictures.find(({ id }) => id === element.picture);
      if (picture) part.style.backgroundImage = `url(${picture.image})`;
      thumb.append(part);
    }
    const button = el('button', { onclick: () => change(() => {
      Object.assign(overlay, copyOf(style));
      selected = null;
      adding = false;
    }) }, thumb, ...text);
    button.setAttribute('aria-pressed', lookOf(style) === lookOf(overlay));
    return button;
  }

  function drawStyles(nameOf = null) {
    const own = settings().overlayStyles;
    const changeOwn = (action, focus) => { action(); drawStyles(focus); markDirty(); };
    styles.replaceChildren(
      ...Object.values(STYLES).map((style) => styleButton(style, el('strong', { textContent: style.label }))),
      ...own.map((style) => {
        const button = styleButton(style);
        button.setAttribute('aria-label', `Use ${style.name}`);
        const name = el('input', { type: 'text', maxLength: 40, value: style.name, label: 'Name of this style' });
        name.oninput = () => { style.name = name.value; markDirty(); };
        const tile = el('div', { className: 'overlay-own' }, button, name, el('div', {},
          el('button', { className: 'link', textContent: 'Update', title: 'Replace this style with what is on the preview now', disabled: lookOf(style) === lookOf(overlay),
            onclick: () => changeOwn(() => Object.assign(style, copyOf(overlay))) }),
          el('button', { className: 'link remove-tool', textContent: 'Delete', label: `Delete ${style.name}`, onclick: () => {
            if (confirm(`Delete your style “${style.name}”?`)) changeOwn(() => { settings().overlayStyles = own.filter((other) => other !== style); });
          } })));
        if (style.id === nameOf) queueMicrotask(() => name.select());
        return tile;
      }),
      el('button', { className: 'overlay-save', disabled: own.length >= MAX_STYLES, onclick: () => {
        const id = crypto.randomUUID().replaceAll('-', '');
        changeOwn(() => own.push({ id, name: `My style ${own.length + 1}`, ...copyOf(overlay) }), id);
      } }, el('b', { textContent: '+' }), el('strong', { textContent: 'Save as my style' })));
  }

  function drawGeneral() {
    general.replaceChildren(el('h3', { textContent: 'For all elements' }), el('div', { className: 'overlay-options' },
      choice('Look', THEMES, overlay.theme, (value) => { overlay.theme = value; }),
      el('div', { className: 'overlay-colors' }, el('span', { textContent: 'Colors' }), el('div', {},
        ...COLORS.map((name, i) => color(i ? 'Second color' : 'Main color', overlay[name], (value) => { overlay[name] = value; })))),
      withInfo(choice('Amounts', { points: 'OST points', tokens: 'Tokens for the overlay site', hidden: 'Hide amounts' }, overlay.amountMode, (value) => { overlay.amountMode = value; }), 'amounts', 'For tokens, select a site below and copy its OBS URL. A shared overlay hides amounts when no site is selected.'),
      fontPicker('Font', overlay.font, 'Standard', (value) => { overlay.font = value; }),
      check('Show tipper names', overlay.showNames, (value) => { overlay.showNames = value; }, 'Otherwise the overlay says "someone".')));
  }

  function draw() {
    if (!find(selected)) selected = null;
    undoButton.disabled = !history.length;
    drawBoxes(); drawChips(); drawPanel(); drawStyles(); drawGeneral();
  }

  layer.addEventListener('pointerdown', (event) => { if (event.target === layer && selected) select(null); });

  /** The page has new settings: after loading, saving or discarding. */
  return () => {
    const next = settings().overlay;
    // Saved before an option existed: it gets its default
    next.elements = cleanElements(elementsOf(next));
    settings().overlayStyles = cleanStyles(settings().overlayStyles);
    if (next !== overlay) history = [];
    overlay = next;
    draw();
  };
}
