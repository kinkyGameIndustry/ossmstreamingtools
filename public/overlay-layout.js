// What is on the OBS overlay and where: elements on a canvas of 1920 x 1080, and the ready-made styles.
// Shared by the settings page, the overlay itself and the settings check of the app.
export const WIDTH = 1920;
export const HEIGHT = 1080;
export const MAX_ELEMENTS = 20;
export const MIN_SIZE = 16;
const MARGIN = 32;

export const TOY_COLORS = ['#ff4fa3', '#38bdf8', '#fbbf24', '#34d399', '#a78bfa', '#fb923c'];

export const THEMES = {
  glass: 'Glass',
  neon: 'Neon',
  solid: 'Solid',
  light: 'Light',
  clear: 'No background',
};
export const DIRECTIONS = { right: 'Right', left: 'Left', up: 'Up', down: 'Down' };
export const LOOKS = { wave: 'Waves', line: 'Lines', bars: 'Bars' };
/** `standard` is the font of the computer; the others come with the app (overlay-fonts.css). */
export const FONTS = {
  standard: 'Standard',
  montserrat: 'Montserrat', poppins: 'Poppins', rounded: 'Nunito', fredoka: 'Fredoka', oswald: 'Oswald',
  bebas: 'Bebas Neue', poster: 'Anton', serif: 'Playfair Display', abril: 'Abril Fatface', cinzel: 'Cinzel',
  pacifico: 'Pacifico', lobster: 'Lobster', dancing: 'Dancing Script', hand: 'Caveat', marker: 'Permanent Marker',
  bangers: 'Bangers', neon: 'Tilt Neon', monoton: 'Monoton', orbitron: 'Orbitron', audiowide: 'Audiowide',
  mono: 'Space Mono', pixel: 'Press Start 2P', creepster: 'Creepster',
};
export const fontFamily = (font) => (!font || font === 'standard' ? '' : `ost-${font}, system-ui, sans-serif`);
export const ALIGN = { left: 'Left', center: 'Center', right: 'Right' };
export const CLOCKS = { time: 'Time', date: 'Date', both: 'Time and date' };
export const HOURS = { h24: '24 hours', h12: '12 hours (AM/PM)' };
export const DATES = { long: 'Sunday 20 December', full: '20 December 2026', short: 'Sun 20 Dec', dmy: '20/12/2026', mdy: '12/20/2026', iso: '2026-12-20' };
export const TIMERS = { until: 'Count down to', since: 'Count up since' };
export const FITS = { contain: 'Show all of it', cover: 'Fill the box' };
export const SHAPES = { none: 'Straight', round: 'Rounded', circle: 'Circle' };
/** Over the whole picture (overlay-effects.js). An action or goal without its own follows the Tip alert. */
export const EFFECTS = {
  none: 'No effect', confetti: 'Confetti', fireworks: 'Fireworks', hearts: 'Hearts', stars: 'Stars', coins: 'Coins',
  balloons: 'Balloons', bubbles: 'Bubbles', petals: 'Rose petals', snow: 'Snow', surprise: 'Surprise me',
};
export const isEffect = (value) => Object.hasOwn(EFFECTS, value);
export const ENTRANCES = { pop: 'Pop', slide: 'Slide in', drop: 'Drop', flip: 'Flip', fade: 'Fade' };
export const SOUNDS = { none: 'No sound', chime: 'Chime', bell: 'Bell', coin: 'Coin', sparkle: 'Sparkle', pop: 'Pop', fanfare: 'Fanfare' };
/** Options with a fixed set of values. */
const CHOICES = { entrance: ENTRANCES, sound: SOUNDS, goalSound: SOUNDS, effect: EFFECTS, bigEffect: EFFECTS, goalEffect: EFFECTS,  direction: DIRECTIONS, look: LOOKS, font: FONTS, align: ALIGN, show: CLOCKS, hours: HOURS, dates: DATES, mode: TIMERS, fit: FITS, shape: SHAPES };

export const MAX_STYLES = 12;
export const MAX_PICTURES = 12;
export const MAX_PICTURE = 500_000; // characters of one picture
export const MAX_ALL_PICTURES = 3_000_000;
/** `color` empty: the color of the look. `font` standard: the font of the whole overlay. */
const WORDS = { font: 'standard', color: '' };
const LETTERS = { font: 'standard', align: 'center', color: '' };

/** Options that are a number: the least and the most. */
const NUMBERS = { count: [1, 10], stay: [2, 15], volume: [0, 100], bigFrom: [1, 1_000_000] };

/** Each kind of element: its size when added, and its own options with their defaults. */
export const TYPES = {
  status: { label: 'Now playing', hint: 'What runs, for whom and what is next', color: '#7c66e8', w: 420, h: 124, options: { card: true, ...WORDS } },
  alert: {
    label: 'Tip alert', hint: 'An animation for every tip, with effects', color: '#e11d62', w: 600, h: 200,
    options: {
      card: true, amount: true, action: true, title: 'Thank you!', entrance: 'pop', stay: 5, goals: true,
      effect: 'none', bigFrom: 200, bigEffect: 'confetti', goalEffect: 'fireworks', sound: 'none', goalSound: 'none', volume: 60, ...WORDS,
    },
  },
  goal: { label: 'Goal', hint: 'Progress of the tip goal', color: '#1d9a7c', w: 420, h: 104, options: { card: true, ...WORDS } },
  tips: { label: 'Latest tips', hint: 'Who tipped last', color: '#d9558f', w: 420, h: 136, options: { card: true, count: 3, ...WORDS } },
  menu: { label: 'Tip menu', hint: 'Your actions and their amounts', color: '#c98110', w: 420, h: 230, options: { card: true, ...WORDS } },
  machine: { label: 'OSSM', hint: 'The machine, moving live', color: '#7c3aed', w: 640, h: 200, options: { card: false, direction: 'right', attachment: false } },
  toys: { label: 'Toys', hint: 'A line per toy, each in its own color', color: '#2f86d6', w: 900, h: 170, options: { card: false, look: 'wave', names: true, ossm: false, colors: TOY_COLORS, ...WORDS } },
  stroke: { label: 'Stroke bar', hint: 'The live position as a simple bar', color: '#e0439a', w: 26, h: 420, options: { card: true } },
  text: { label: 'Text', hint: 'Your own words', color: '#6b7280', w: 560, h: 70, options: { card: false, text: 'Tip to take control', scroll: false, ...LETTERS } },
  picture: { label: 'Picture', hint: 'A logo, photo or animated GIF', color: '#0d9488', w: 400, h: 300, options: { card: false, picture: '', fit: 'contain', shape: 'none' } },
  clock: { label: 'Clock', hint: 'Time, date or both', color: '#4f6bdc', w: 300, h: 110, options: { card: true, show: 'both', hours: 'h24', seconds: false, dates: 'long', ...LETTERS } },
  timer: { label: 'Timer', hint: 'Count down to a time, or up since one', color: '#b45309', w: 300, h: 110, options: { card: true, mode: 'until', time: '22:00', title: 'Show ends in', ...LETTERS } },
  next: { label: 'Up next', hint: 'The tips that wait their turn', color: '#be3f8b', w: 420, h: 136, options: { card: true, count: 3, ...WORDS } },
};

const at = (type, x, y, w, h, options = {}) => ({ type, x, y, w, h, ...options });

/** The overlay from before elements could be moved: a stack in a corner. Likely empty parts are on top. */
export function classicElements({ side = 'left', scale = 1, showMenu = false, showTips = true, showStroke = true } = {}) {
  const size = scale > 0 ? scale : 1;
  const elements = [];
  let y = HEIGHT - MARGIN;
  const left = showStroke ? 34 : 0;
  const place = (offset, w) => (side === 'right' ? WIDTH - MARGIN - (offset + w) * size : MARGIN + offset * size);
  for (const [type, shown] of [['status', true], ['goal', true], ['tips', showTips], ['menu', showMenu]]) {
    if (!shown) continue;
    const h = TYPES[type].h * size;
    const w = 420 - left;
    y -= h;
    elements.push(at(type, place(left, w), y, w * size, h));
    y -= 10 * size;
  }
  if (showStroke) elements.push(at('stroke', place(0, 22), y + 10 * size, 22 * size, HEIGHT - MARGIN - y - 10 * size));
  return cleanElements(elements);
}

const CARD = { card: true };
export const STYLES = {
  classic: { label: 'Classic', hint: 'Everything in one corner', theme: 'glass', accent: '#ff4fa3', accent2: '#8b5cf6', elements: [...classicElements(), at('alert', 660, 60, 600, 200)] },
  stage: {
    label: 'Stage', hint: 'OSSM on the left, toys along the bottom', theme: 'glass', accent: '#ff4fa3', accent2: '#8b5cf6',
    elements: [
      at('toys', 32, 890, 1856, 158, { ossm: true }),
      at('machine', 32, 200, 210, 660, { direction: 'up' }),
      at('status', 32, 32, 440, 130),
      at('goal', 1448, 32, 440, 109),
      at('tips', 1448, 158, 440, 142),
      at('alert', 660, 60, 600, 200),
    ],
  },
  bar: {
    label: 'Bottom bar', hint: 'One clean strip, the picture stays free', theme: 'solid', accent: '#38bdf8', accent2: '#6366f1',
    elements: [
      at('status', 0, 950, 500, 130),
      at('goal', 500, 950, 460, 130),
      at('toys', 960, 950, 520, 130, { ...CARD, ossm: true }),
      at('machine', 1480, 950, 440, 130, CARD),
      at('alert', 660, 60, 600, 200),
    ],
  },
  side: {
    label: 'Side panel', hint: 'All details in a column on the right', theme: 'glass', accent: '#f97316', accent2: '#ec4899',
    elements: [
      at('machine', 1468, 32, 420, 140, { ...CARD, direction: 'left' }),
      at('status', 1468, 184, 420, 124),
      at('goal', 1468, 320, 420, 104),
      at('menu', 1468, 436, 420, 210),
      at('toys', 1468, 658, 420, 230, { ...CARD, look: 'bars' }),
      at('tips', 1468, 900, 420, 148),
      at('alert', 434, 60, 600, 200),
    ],
  },
  neon: {
    label: 'Neon', hint: 'Glowing lines around your picture', theme: 'neon', accent: '#22d3ee', accent2: '#e879f9',
    elements: [
      at('goal', 600, 32, 720, 120),
      at('machine', 32, 860, 620, 188),
      at('toys', 680, 860, 780, 188, { ossm: true }),
      at('status', 1488, 918, 400, 130),
      at('tips', 1488, 764, 400, 138),
      at('alert', 660, 190, 600, 200),
    ],
  },
  minimal: {
    label: 'Minimal', hint: 'Just a thin line and a few words', theme: 'clear', accent: '#ffffff', accent2: '#a78bfa',
    elements: [
      at('toys', 480, 968, 960, 88, { look: 'line', ossm: true, names: false }),
      at('status', 32, 936, 400, 112),
      at('tips', 1488, 950, 400, 98, { count: 2 }),
      at('alert', 660, 60, 600, 180, { card: false }),
    ],
  },
};
for (const style of Object.values(STYLES)) style.elements = cleanElements(style.elements);

function limit(value, min, max, fallback) {
  if (value === null || value === '' || !Number.isFinite(Number(value))) return fallback;
  return Math.min(max, Math.max(min, Math.round(Number(value))));
}
export function isColor(value) { return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value); }

/** Keeps an element on the canvas. */
export function cleanBox({ x, y, w, h }, type) {
  const width = limit(w, MIN_SIZE, WIDTH, TYPES[type].w);
  const height = limit(h, MIN_SIZE, HEIGHT, TYPES[type].h);
  return { x: limit(x, 0, WIDTH - width, 0), y: limit(y, 0, HEIGHT - height, 0), w: width, h: height };
}

/** Only known kinds and options, each within its limits. Every element gets its own id. */
export function cleanElements(input) {
  const ids = new Set();
  return (Array.isArray(input) ? input : []).filter((element) => Object.hasOwn(TYPES, element?.type)).slice(0, MAX_ELEMENTS).map((element) => {
    const { type } = element;
    const defaults = TYPES[type].options;
    let id = /^[a-z0-9]{1,12}$/.test(element.id) ? element.id : '';
    for (let n = 1; !id || ids.has(id); n++) id = `${type}${n}`;
    ids.add(id);
    const out = { id, type, ...cleanBox(element, type), opacity: limit(element.opacity, 20, 100, 100) };
    for (const [key, value] of Object.entries(defaults)) {
      const given = element[key];
      if (typeof value === 'boolean') out[key] = typeof given === 'boolean' ? given : value;
      else if (NUMBERS[key]) out[key] = limit(given, ...NUMBERS[key], value);
      else if (key === 'text') out[key] = String(given ?? value).replace(/\r/g, '').trim().slice(0, 300);
      else if (key === 'title') out[key] = String(given ?? value).trim().slice(0, 60);
      else if (key === 'time') out[key] = /^([01]\d|2[0-3]):[0-5]\d$/.test(given) ? given : value;
      else if (key === 'color') out[key] = isColor(given) ? given.toLowerCase() : value;
      else if (key === 'picture') out[key] = isId(given) ? given : value;
      else if (key === 'colors') out[key] = value.map((color, i) => (isColor(given?.[i]) ? given[i].toLowerCase() : color));
      else out[key] = Object.hasOwn(CHOICES[key], given) ? given : value;
    }
    return out;
  });
}

/** How an attachment sits on the machine: the least, the most, the step and the default. In cm and degrees; flip: 1 is mirrored. */
export const PLACEMENT = { lengthCm: [2, 40, .1, 15], rotation: [-180, 180, .5, 0], x: [-15, 15, .1, 0], y: [-15, 15, .1, 0], flipX: [0, 1, 1, 0], flipY: [0, 1, 1, 0] };
/** How the words sit on the motor, next to filling it: sizes in percent; vertical: 1 has the letters below each other. */
export const WORDING = { size: [20, 200, 1, 100], width: [25, 300, 1, 100], height: [25, 300, 1, 100], x: [-5, 5, .1, 0], y: [-7, 7, .1, 0], rotation: [-180, 180, 1, 0], flipX: [0, 1, 1, 0], flipY: [0, 1, 1, 0], vertical: [0, 1, 1, 0] };
const PLACED = Object.keys(PLACEMENT);

/** Each value within its limits and on its step. */
function within(ranges, input) {
  return Object.fromEntries(Object.entries(ranges).map(([key, [min, max, step, fallback]]) => {
    const given = input?.[key];
    const value = given === null || given === '' || !Number.isFinite(Number(given)) ? fallback : Number(given);
    const steps = Math.round(1 / step);
    return [key, Math.round(Math.min(max, Math.max(min, value)) * steps) / steps || 0];
  }));
}
export const cleanPlacement = (input) => within(PLACEMENT, input);
export const cleanWording = (input) => within(WORDING, input);

/**
 * How the motor looks, wherever it is drawn: the overlay and the viewer page. '' is the original.
 * `elements`: settings from before have the words on the OSSM element of the overlay.
 */
export function cleanMotor(input, elements) {
  const old = input ? null : (Array.isArray(elements) ? elements : []).find((element) => element?.type === 'machine' && element.label);
  const { color, label, font, textColor, vents, text } = input ?? (old ? { label: old.label, font: old.font, textColor: old.color } : {});
  return {
    color: isColor(color) ? color.toLowerCase() : '',
    label: String(label ?? '').replace(/\r/g, '').trim().slice(0, 40),
    font: Object.hasOwn(FONTS, font) ? font : 'standard',
    textColor: isColor(textColor) ? textColor.toLowerCase() : '',
    vents: vents !== false,
    text: cleanWording(text),
  };
}

/** What a page needs to draw an attachment. */
export const shownAttachment = (item) => (item?.image ? { image: item.image, ...cleanPlacement(item) } : null);
export const sameAttachment = (a, b) => ['image', ...PLACED].every((key) => a?.[key] === b?.[key]);
/** Changes when a page must ask for the attachment again. */
export const attachmentKey = (item) => (item ? [item.id, ...Object.values(cleanPlacement(item))].join(':') : null);

/** For setLook() of machine-view.js. Without its own font the motor has that of the overlay. */
export function motorLook({ motor, font } = {}) {
  const { color = '', label = '', textColor = '', vents = true, text, font: own = 'standard' } = motor ?? {};
  return { color, label, textColor, vents, text: cleanWording(text), fontFamily: fontFamily(own === 'standard' ? font : own) };
}

function isId(value) { return typeof value === 'string' && /^[a-z0-9]{6,40}$/.test(value); }

/** The performer's own styles: a name, a look and a layout. */
export function cleanStyles(input) {
  const ids = new Set();
  return (Array.isArray(input) ? input : []).slice(0, MAX_STYLES).flatMap((style, i) => {
    if (!isId(style?.id) || ids.has(style.id)) return [];
    ids.add(style.id);
    return [{
      id: style.id, name: String(style.name ?? '').trim().slice(0, 40) || `My style ${i + 1}`,
      theme: Object.hasOwn(THEMES, style.theme) ? style.theme : 'glass',
      font: Object.hasOwn(FONTS, style.font) ? style.font : 'standard',
      accent: isColor(style.accent) ? style.accent.toLowerCase() : '#ff4fa3',
      accent2: isColor(style.accent2) ? style.accent2.toLowerCase() : '#8b5cf6',
      elements: cleanElements(style.elements),
    }];
  });
}

/** Pictures for the elements. Returns only usable ones; `problem(name)` is called for every other one. */
export function cleanPictures(input, problem) {
  let total = 0;
  const ids = new Set();
  return (Array.isArray(input) ? input : []).slice(0, MAX_PICTURES).filter((picture) => {
    const { id, image } = picture ?? {};
    total += image?.length ?? 0;
    const usable = isId(id) && !ids.has(id) && typeof image === 'string' && image.length <= MAX_PICTURE && total <= MAX_ALL_PICTURES
      && /^data:image\/(webp|png|jpeg|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(image);
    ids.add(id);
    if (!usable) problem(String(picture?.name ?? ''));
    return usable;
  }).map(({ id, name, image }) => ({ id, name: String(name ?? '').trim().slice(0, 40) || 'Picture', image }));
}

const two = (n) => String(n).padStart(2, '0');

/** The lines of a clock, the time first. */
export function clockLines(now, { show, hours, seconds, dates }) {
  const h = now.getHours();
  const time = `${hours === 'h12' ? h % 12 || 12 : two(h)}:${two(now.getMinutes())}${seconds ? `:${two(now.getSeconds())}` : ''}${hours === 'h12' ? (h < 12 ? ' AM' : ' PM') : ''}`;
  const name = (options) => now.toLocaleDateString('en-US', options);
  const [day, month, year] = [now.getDate(), two(now.getMonth() + 1), now.getFullYear()];
  const date = {
    long: () => `${name({ weekday: 'long' })} ${day} ${name({ month: 'long' })}`,
    full: () => `${day} ${name({ month: 'long' })} ${year}`,
    short: () => `${name({ weekday: 'short' })} ${day} ${name({ month: 'short' })}`,
    dmy: () => `${two(day)}/${month}/${year}`,
    mdy: () => `${month}/${two(day)}/${year}`,
    iso: () => `${year}-${month}-${two(day)}`,
  }[dates]();
  return show === 'time' ? [time] : show === 'date' ? [date] : [time, date];
}

/** Time until or since a time of the day. A countdown stays at zero for the rest of the show. */
export function timerText(now, { mode, time }) {
  const DAY = 86_400;
  const [h, m] = time.split(':').map(Number);
  const passed = (now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds() - h * 3600 - m * 60 + DAY) % DAY;
  const left = mode === 'since' ? passed : passed && passed < DAY / 2 ? 0 : (DAY - passed) % DAY;
  const minutes = Math.floor(left / 60) % 60;
  return left >= 3600 ? `${Math.floor(left / 3600)}:${two(minutes)}:${two(left % 60)}` : `${minutes}:${two(left % 60)}`;
}

/** The elements to show: the saved ones, or the classic corner for settings from before. */
export const elementsOf = (overlay) => overlay.elements ?? classicElements(overlay);

/** Which edges of a box move: 'move', or any of n, e, s, w for a resize. */
const EDGES = (mode, axis) => (mode === 'move' ? ['start', 'middle', 'end'] : [mode.includes(axis === 'x' ? 'w' : 'n') && 'start', mode.includes(axis === 'x' ? 'e' : 's') && 'end'].filter(Boolean));

/**
 * A box after dragging by dx, dy. Snaps to the margins, the middle and the other boxes
 * within `reach`; `lines` says where. `ratio` keeps the proportions at a corner.
 */
export function dragBox(box, mode, dx, dy, others = [], { reach = 0, ratio = false } = {}) {
  const sides = {};
  const lines = {};
  for (const [axis, size, total, delta] of [['x', 'w', WIDTH, dx], ['y', 'h', HEIGHT, dy]]) {
    let start = box[axis];
    let end = start + box[size];
    const edges = EDGES(mode, axis);
    const targets = [0, MARGIN, total / 2, total - MARGIN, total, ...others.flatMap((other) => [other[axis], other[axis] + other[size] / 2, other[axis] + other[size]])];
    let shift = delta;
    let best = reach;
    for (const edge of edges) {
      const from = edge === 'start' ? start : edge === 'end' ? end : (start + end) / 2;
      for (const target of targets) {
        const away = Math.abs(from + delta - target);
        if (away <= best && reach && (away < best || lines[axis] === undefined)) {
          best = away;
          shift = target - from;
          lines[axis] = target;
        }
      }
    }
    if (mode === 'move') {
      shift = Math.min(total - end, Math.max(-start, shift));
      start += shift;
      end += shift;
    } else {
      if (edges.includes('start')) start = Math.min(end - MIN_SIZE, Math.max(0, start + shift));
      if (edges.includes('end')) end = Math.max(start + MIN_SIZE, Math.min(total, end + shift));
    }
    sides[axis] = [start, end];
  }
  const out = { x: sides.x[0], y: sides.y[0], w: sides.x[1] - sides.x[0], h: sides.y[1] - sides.y[0] };
  if (ratio && mode.length === 2) {
    const room = Math.min((mode.includes('w') ? box.x + box.w : WIDTH - box.x) / box.w, (mode.includes('n') ? box.y + box.h : HEIGHT - box.y) / box.h);
    const scale = Math.min(room, Math.max(out.w / box.w, out.h / box.h, MIN_SIZE / Math.min(box.w, box.h)));
    out.w = box.w * scale;
    out.h = box.h * scale;
    if (mode.includes('w')) out.x = box.x + box.w - out.w;
    if (mode.includes('n')) out.y = box.y + box.h - out.h;
    return { box: out, lines: {} };
  }
  return { box: out, lines };
}
