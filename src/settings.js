// The settings the streamer can change in the panel (settings.html), with
// validation. Everything is clamped to safe ranges here, whatever the page sends.
//
// Not configurable, on purpose (see README "Safety"): starting on hold,
// holding after a lost connection or a fault, and never resuming by itself
// after the performer's own pause or stop.

import { cleanElements, cleanMotor, cleanPictures, cleanPlacement, cleanStyles, FONTS, isColor, isEffect, THEMES } from '../public/overlay-layout.js';
import { MAX_SHOWS } from '../public/backup-file.js';
import { cleanLayouts } from '../public/panel-layout.js';
import { editableForwards } from './engine/tip-forwarder.js';
import { DEFAULT_REMOTE } from './engine/remote-control.js';
import { formatMessage } from '../public/messages.js';
import { controlLine, isRange, MAX_LINES, MAX_STEPS } from '../public/goal-steps.js';
import { TOY_PATTERNS } from '../public/toy-patterns.js';
import { cleanScene, cleanTipScene } from '../public/obs-scenes.js';

export { DEFAULT_REMOTE };

export const DEFAULT_BEHAVIOR = {
  /** Action once both the active tip and the queue are empty. */
  whenIdle: 'pause',
  idleParkDepth: 0.05,
  torqueMode: 'machine',
  torqueOutput: 50,
  /** Speed after (re)starting: 'zero' (build up from standstill) or 'half' (half the target speed) */
  resumeFrom: 'zero',
  /** Pause/stop on the machine or the M5 remote: 'hold' (START in the panel needed) or
   *  'follow' (resuming on the machine/remote also resumes tip control) */
  onRemotePause: 'hold',
  /** Tips while on hold: 'queue' (run them after resuming) or 'count-only' (goals only) */
  tipsDuringHold: 'queue',
};

export const DEFAULT_TOYS = {
  route: 'ossm',
  provider: 'buttplug',
  url: 'ws://127.0.0.1:12345',
  maxIntensity: 0.3,
};

export const DEFAULT_OVERLAY = {
  side: 'left', // 'left' | 'right'
  showMenu: false,
  amountMode: 'points',
  showTips: true,
  showNames: true, // tipper names in the overlay (else "someone")
  showStroke: true,
  scale: 1,
  theme: 'glass',
  font: 'standard',
  accent: '#ff4fa3',
  accent2: '#8b5cf6',
  /** What is shown and where (public/overlay-layout.js). null: a corner built from the values above. */
  elements: null,
};

const MODES = ['queue', 'front', 'replace', 'stack'];

/** Sites whose chat the browser extension can read tips from. */
export const PAGE_SITES = ['chaturbate', 'stripchat', 'bongacams', 'cam4', 'myfreecams'];

// Estimated viewer purchase prices in units of €0.10 per token. See README for the reference packs.
export const DEFAULT_SITE_TOKEN_VALUES = Object.freeze({
  chaturbate: 1.126,
  stripchat: 1.162,
  bongacams: 0.714,
  cam4: 1.999,
  myfreecams: 0.933,
});

export function defaultTokenValue(site) {
  return Object.hasOwn(DEFAULT_SITE_TOKEN_VALUES, site) ? DEFAULT_SITE_TOKEN_VALUES[site] : 1;
}

const clamp = (value, min, max, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const text = (value, max, fallback = '') => (typeof value === 'string' ? value.trim().slice(0, max) : fallback);
const oneOf = (value, options, fallback) => (options.includes(value) ? value : fallback);
const round3 = (n) => Math.round(n * 1000) / 1000;

/** With every option, also those from after it was saved. */
export const overlayOf = ({ overlay }) => ({ ...DEFAULT_OVERLAY, ...overlay, motor: cleanMotor(overlay?.motor, overlay?.elements) });

/** The part of the configuration shown in the settings page. */
export function editableSettings(config) {
  return {
    limits: config.limits ?? {},
    behavior: { ...DEFAULT_BEHAVIOR, ...(config.behavior ?? {}) },
    idle: config.idle ?? null,
    tipMenu: config.tipMenu ?? [],
    goals: config.goals ?? [],
    goalSort: config.goalSort ?? 'manual',
    shows: config.shows ?? [],
    sites: config.sites ?? {},
    maxQueue: config.maxQueue ?? 25,
    overlay: overlayOf(config),
    remoteControl: { ...DEFAULT_REMOTE, ...(config.remoteControl ?? {}) },
    overlayStyles: config.overlayStyles ?? [],
    overlayPictures: config.overlayPictures ?? [],
    attachments: config.attachments ?? [],
    attachment: config.attachment ?? '',
    tipScene: config.tipScene ?? null,
    panelLayouts: config.panelLayouts ?? [],
    forwards: editableForwards(config.forwards),
    connection: editableConnection(config),
    toys: {
      ...DEFAULT_TOYS, ...config.toys, webhook: '', webhookSet: Boolean(config.toys?.webhook),
      webhooks: (config.toys?.webhooks ?? []).map(({ id, name, webhook }) => ({ id, name, webhookSet: Boolean(webhook) })),
    },
  };
}

/** Where the machine and the tips come from. Secrets are never sent back, only whether they are set. */
function editableConnection(config) {
  const pages = {};
  for (const site of PAGE_SITES) {
    const page = config.sources?.pages?.[site] ?? {};
    pages[site] = { enabled: page.enabled === true, room: page.room ?? '' };
  }
  const chaturbate = config.sources?.chaturbate ?? {};
  return {
    url: config.ossm?.url ?? 'ws://ossm.local/ws',
    keySet: Boolean(config.ossm?.key),
    reverseDepth: config.ossm?.reverseDepth === true,
    chaturbateApi: {
      enabled: chaturbate.enabled === true,
      urlSet: /^https:\/\/eventsapi\.chaturbate\.com\//.test(chaturbate.url ?? ''),
    },
    pages,
  };
}

/**
 * Validates the connection part of the settings page. `key` and the Events API
 * `url` are only replaced when the page sends a new value.
 */
function validateConnection(input, errors) {
  if (!input || typeof input !== 'object') return null;
  const out = { pages: {} };
  const url = text(input.url, 200);
  if (/^wss?:\/\/[^\s"'<>/]+(\/[^\s"'<>]*)?$/i.test(url)) out.url = url;
  else errors.push('Connection: the OSSM address starts with ws:// (for example ws://ossm.local/ws)');
  const key = text(input.key, 100);
  if (key) {
    if (/^[A-Za-z0-9_-]{43}$/.test(key)) out.key = key;
    else errors.push('Connection: the access key is 43 characters (from the QR link, between #key= and &code=)');
  }
  out.reverseDepth = input.reverseDepth === true;
  const api = input.chaturbateApi ?? {};
  out.chaturbateApi = { enabled: api.enabled === true };
  const apiUrl = text(api.url, 300);
  if (apiUrl) {
    if (/^https:\/\/eventsapi\.chaturbate\.com\/events\/[^\s"'<>]+$/.test(apiUrl)) out.chaturbateApi.url = apiUrl;
    else errors.push('Connection: the Events API URL starts with https://eventsapi.chaturbate.com/events/');
  }
  for (const site of PAGE_SITES) {
    const page = input.pages?.[site] ?? {};
    const room = text(page.room, 60).replace(/^@/, '');
    if (room && !/^[A-Za-z0-9_.-]{1,60}$/.test(room)) errors.push(formatMessage('Connection: "{room}" is not a valid room name', { room }));
    out.pages[site] = { enabled: page.enabled === true, room };
    if (out.pages[site].enabled && !room) errors.push(formatMessage('Connection: fill in your room name on {site}', { site }));
  }
  return out;
}

/**
 * Puts a validated connection into the configuration. Returns what changed:
 * { machine } when the link must reconnect, { sources } when tip sources restart.
 */
export function applyConnection(config, connection) {
  if (!connection) return { machine: false, sources: false, reverseDepth: false };
  const before = JSON.stringify([config.ossm?.url, config.ossm?.key]);
  const reverseBefore = config.ossm?.reverseDepth === true;
  const sourcesBefore = JSON.stringify(config.sources ?? {});
  config.ossm = {
    ...config.ossm,
    url: connection.url,
    ...(connection.key ? { key: connection.key } : {}),
    reverseDepth: connection.reverseDepth,
  };
  config.sources = {
    ...config.sources,
    chaturbate: {
      ...config.sources?.chaturbate,
      enabled: connection.chaturbateApi.enabled,
      ...(connection.chaturbateApi.url ? { url: connection.chaturbateApi.url } : {}),
    },
    pages: connection.pages,
  };
  return {
    machine: before !== JSON.stringify([config.ossm.url, config.ossm.key]),
    reverseDepth: reverseBefore !== config.ossm.reverseDepth,
    sources: sourcesBefore !== JSON.stringify(config.sources),
  };
}

function applyActionTorque(out, input) {
  if (['on', 'off'].includes(input?.torqueMode)) {
    out.torqueMode = input.torqueMode;
    out.torqueOutput = Math.round(clamp(input.torqueOutput, 5, 100, 5));
  }
}

/** What a viewer with a control link may do and see. The comfort limits always apply on top. */
function viewerOptions(r, errors, where) {
  const out = {
    allow: oneOf(r.allow, ['patterns', 'patterns-sliders'], DEFAULT_REMOTE.allow),
    manual: r.manual === true,
    speedSlider: r.speedSlider !== false,
    patterns: (Array.isArray(r.patterns) ? r.patterns : []).map((p) => text(p, 40)).filter(Boolean).slice(0, 30),
    toyPatterns: Object.keys(TOY_PATTERNS).filter((name) => Array.isArray(r.toyPatterns) && r.toyPatterns.includes(name)),
    webcam: r.webcam === true,
    viewerCam: r.viewerCam === true,
    audio: oneOf(r.audio, ['off', 'performer', 'viewer', 'both'], DEFAULT_REMOTE.audio),
    chat: r.chat === true,
    maxSpeed: round3(clamp(r.maxSpeed, 0.05, 1, DEFAULT_REMOTE.maxSpeed)),
    minDepth: round3(clamp(r.minDepth, 0, 0.95, DEFAULT_REMOTE.minDepth)),
    maxDepth: round3(clamp(r.maxDepth, 0.1, 1, DEFAULT_REMOTE.maxDepth)),
    maxStroke: round3(clamp(r.maxStroke, 0.05, 1, DEFAULT_REMOTE.maxStroke)),
    speed: round3(clamp(r.speed, 0, 1, DEFAULT_REMOTE.speed)),
    depth: round3(clamp(r.depth, 0, 1, DEFAULT_REMOTE.depth)),
    stroke: round3(clamp(r.stroke, 0, 1, DEFAULT_REMOTE.stroke)),
  };
  // The fixed values stay within the viewer's maximum
  out.speed = Math.min(out.speed, out.maxSpeed);
  out.depth = Math.min(out.depth, out.maxDepth);
  out.stroke = Math.min(out.stroke, out.maxStroke);
  if (out.minDepth >= out.maxDepth) errors.push(formatMessage('{where}: the start of the range must be less than its end', { where }));
  return out;
}

/** What a viewer may control (see controlLine): for a tip menu item and for a goal. */
function controlDevices(input, errors, where) {
  const seconds = Math.round(clamp(input?.seconds, 10, 3600, 180));
  if (!Array.isArray(input?.toys)) {
    // Saved before a link could control several devices
    const out = { seconds, ...(input?.toyControl === true ? { toyControl: true } : {}) };
    if (!out.toyControl) applyActionTorque(out, input);
    return out;
  }
  const line = controlLine(input);
  const out = { seconds, toys: toyTargets(line.toys, TOY_ID) };
  if (line.ossm) {
    out.ossm = line.ossm.maxSpeed === undefined ? {} : { maxSpeed: round3(clamp(line.ossm.maxSpeed, 0.05, 1, 0.35)) };
    applyActionTorque(out.ossm, line.ossm);
  }
  if (input.viewer && typeof input.viewer === 'object') out.viewer = viewerOptions(input.viewer, errors, where);
  if (!out.ossm && !out.toys.length) errors.push(formatMessage('{where}: choose what the viewer may control', { where }));
  return out;
}

function controlItem(input, errors, where) {
  const out = {
    type: 'control',
    ...controlDevices(input, errors, where),
    name: text(input?.name, 40),
    min: Math.round(clamp(input?.min, 1, 1_000_000, 0)),
    max: Math.round(clamp(input?.max ?? input?.min, 1, 1_000_000, 0)),
    mode: oneOf(input?.mode, ['queue', 'front', 'replace'], 'queue'),
  };
  if (!out.name) errors.push(formatMessage('{where}: name missing', { where }));
  if (!out.min) errors.push(formatMessage('{where}: minimum missing', { where }));
  if (out.max < out.min) errors.push(formatMessage('{where}: maximum is less than minimum', { where }));
  return out;
}

const TOY_ID = /^(default$|(bp|xt):.+)/;

function toyTargets(input, allowed) {
  const outputs = new Map();
  for (const target of input.slice(0, 24)) {
    const id = text(target?.id, 512);
    if (!allowed.test(id)) continue;
    outputs.set(id, { id, name: text(target.name, 160, id), intensity: round3(clamp(target.intensity, 0, 1, 0)) });
  }
  return [...outputs.values()];
}

const motion = (input) => ({
  pattern: text(input?.pattern, 40),
  speed: round3(clamp(input?.speed, 0, 1, 0.2)),
  depth: round3(clamp(input?.depth, 0, 1, 0.5)),
  stroke: round3(clamp(input?.stroke, 0, 1, 0.4)),
  sensation: round3(clamp(input?.sensation, -1, 1, 0)),
});

/** The steps of a goal reward or tip menu action (see public/goal-steps.js). Lines and steps without a tool are left out. */
function goalReward(input, errors, goalWhere) {
  if (input.length > MAX_STEPS) errors.push(formatMessage('{where}: at most {n} steps', { where: goalWhere, n: MAX_STEPS }));
  return input.slice(0, MAX_STEPS).map((step, i) => {
    const where = formatMessage('{where}, step {n}', { where: goalWhere, n: i + 1 });
    if (!Array.isArray(step)) return [];
    if (step.length > MAX_LINES) errors.push(formatMessage('{where}: at most {n} lines', { where, n: MAX_LINES }));
    const lines = step.slice(0, MAX_LINES).map((line) => {
      const out = {
        seconds: Math.round(clamp(line?.seconds, 1, 3600, 30)),
        toys: toyTargets(Array.isArray(line?.toys) ? line.toys : [], TOY_ID),
      };
      if (line?.move) {
        out.move = motion(line.move);
        applyActionTorque(out.move, line.move);
        if (!out.move.pattern) errors.push(formatMessage('{where}: pattern missing', { where }));
      }
      return out;
    }).filter((line) => line.move || line.toys.length);
    if (lines.filter((line) => line.move).length > 1) errors.push(formatMessage('{where}: only one movement at a time', { where }));
    const ids = lines.flatMap((line) => line.toys.map(({ id }) => id));
    if (new Set(ids).size < ids.length) errors.push(formatMessage('{where}: the same toy is used twice', { where }));
    return lines;
  }).filter((step) => step.length);
}

function amounts(input, errors, where) {
  const out = {
    min: Math.round(clamp(input?.min, 1, 1_000_000, 0)),
    mode: oneOf(input?.mode, MODES, 'queue'),
  };
  out.max = Math.round(clamp(input?.max ?? input?.min, 1, 1_000_000, out.min));
  if (!out.min) errors.push(formatMessage('{where}: minimum missing', { where }));
  if (out.max < out.min) errors.push(formatMessage('{where}: maximum is less than minimum', { where }));
  return out;
}

/** A tip menu action built from steps. */
function stepsItem(input, errors, where) {
  const out = { type: 'action', name: text(input.name, 40), ...amounts(input, errors, where), steps: goalReward(input.steps, errors, where) };
  if (!out.name) errors.push(formatMessage('{where}: name missing', { where }));
  if (!out.steps.length && !input.scene?.name) errors.push(formatMessage('{where}: add a movement, a toy or an OBS scene', { where }));
  return out;
}

function action(input, errors, where, { needsAmounts }) {
  const out = {
    name: text(input?.name, 40),
    ...motion(input),
    seconds: Math.round(clamp(input?.seconds, 1, 3600, 30)),
  };
  applyActionTorque(out, input);
  if (input?.ossmEnabled === false) out.ossmEnabled = false;
  if (Number.isFinite(input?.toyIntensity)) out.toyIntensity = round3(clamp(input.toyIntensity, 0, 1, 0));
  if (Array.isArray(input?.toyOutputs)) out.toyOutputs = toyTargets(input.toyOutputs, /^(bp|xt):.+/);
  if (!out.name) errors.push(formatMessage('{where}: name missing', { where }));
  if (!out.pattern) errors.push(formatMessage('{where}: pattern missing', { where }));
  if (needsAmounts) Object.assign(out, amounts(input, errors, where));
  return out;
}

/** Pictures of what is on the machine, for the viewer's page. Only bitmaps made small by the settings page. */
function attachmentList(input, errors) {
  const items = (Array.isArray(input) ? input : []).slice(0, 12).map((item, i) => {
    const out = { id: text(item?.id, 40), name: text(item?.name, 40), ...cleanPlacement(item), image: item?.image };
    const where = formatMessage('Attachment {n}', { n: i + 1 });
    if (!out.name) errors.push(formatMessage('{where}: name missing', { where }));
    if (!/^[a-z0-9]{6,40}$/.test(out.id) || typeof out.image !== 'string' || out.image.length > 56_000
      || !/^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(out.image)) {
      errors.push(formatMessage('{where}: this picture cannot be used', { where }));
    }
    return out;
  });
  if (new Set(items.map(({ id }) => id)).size < items.length) errors.push('Attachments: the same picture is listed twice');
  return items;
}

function tipMenuOf(input, errors) {
  const tipMenu = (Array.isArray(input) ? input : []).slice(0, 50)
    .map((item, i) => (item?.type === 'control'
      ? controlItem(item, errors, formatMessage('Tip menu line {n}', { n: i + 1 }))
      : Array.isArray(item?.steps) ? stepsItem(item, errors, formatMessage('Tip menu line {n}', { n: i + 1 }))
      : { type: 'action', ...action(item, errors, formatMessage('Tip menu line {n}', { n: i + 1 }), { needsAmounts: true }) }))
    .map((item, i) => withExtras(item, input[i], errors, formatMessage('Tip menu line {n}', { n: i + 1 })));
  const sorted = [...tipMenu].sort((a, b) => a.min - b.min);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].min <= sorted[i - 1].max) errors.push(formatMessage('Tip menu: "{a}" and "{b}" overlap', { a: sorted[i - 1].name, b: sorted[i].name }));
  }
  return tipMenu;
}

function goalsOf(input, errors) {
  const goals = (Array.isArray(input) ? input : []).slice(0, 20).map((goal, i) => {
    const out = { name: text(goal?.name, 60) };
    const where = formatMessage('Goal {n}', { n: i + 1 });
    if (!out.name) errors.push(formatMessage('{where}: name missing', { where }));
    if (goal && isRange(goal)) {
      out.min = Math.round(clamp(goal.min, 1, 1_000_000, 0));
      out.max = Math.round(clamp(goal.max, 1, 1_000_000, 0));
      if (!out.min || !out.max) errors.push(formatMessage('{where}: points missing', { where }));
      else if (out.max < out.min) errors.push(formatMessage('{where}: maximum is less than minimum', { where }));
    } else {
      out.tokens = Math.round(clamp(goal?.tokens, 1, 10_000_000, 0));
      if (!out.tokens) errors.push(formatMessage('{where}: tokens missing', { where }));
    }
    if (goal?.control) out.control = controlDevices(goal.control, errors, where);
    else if (Array.isArray(goal?.steps)) {
      const steps = goalReward(goal.steps, errors, where);
      if (steps.length) out.steps = steps;
    } else if (goal?.action?.pattern) out.action = action({ name: goal.action.name || `Goal: ${out.name}`, ...goal.action }, errors, formatMessage('Goal {n} reward', { n: i + 1 }), { needsAmounts: false });
    return withExtras(out, goal, errors, where);
  });
  goals.forEach((goal, i) => {
    const other = isRange(goal) && goals.slice(0, i).find((o) => isRange(o) && o.min <= goal.max && goal.min <= o.max);
    if (other) errors.push(formatMessage('Goal {n}: the range overlaps with "{name}"', { n: i + 1, name: other.name }));
  });
  return goals;
}

/** What an action or goal sets off in the stream: its effect on the overlay (not there: what the Tip alert has) and its scene in OBS. */
function withExtras(out, input, errors, where) {
  if (isEffect(input?.effect)) out.effect = input.effect;
  const scene = cleanScene(input?.scene);
  if (scene) {
    out.scene = scene;
    if (!scene.name) errors.push(formatMessage('{where}: choose an OBS scene', { where }));
  }
  return out;
}

const goalSortOf = (value) => oneOf(value, ['manual', 'points', 'name'], 'manual');

/** Saved shows: each a tip menu with its goals, to switch between. What else a show switches is only there when it was chosen. */
function showList(input, errors, attachments) {
  const ids = new Set();
  return (Array.isArray(input) ? input : []).slice(0, MAX_SHOWS).map((show, i) => {
    const problems = [];
    const id = typeof show?.id === 'string' && /^[a-z0-9]{6,40}$/.test(show.id) && !ids.has(show.id) ? show.id : `show000${i}`;
    ids.add(id);
    const out = {
      id, name: text(show?.name, 40) || `My show ${i + 1}`,
      tipMenu: tipMenuOf(show?.tipMenu, problems), goals: goalsOf(show?.goals, problems), goalSort: goalSortOf(show?.goalSort),
    };
    if (show?.overlay && typeof show.overlay === 'object') out.overlay = overlayFrom(show.overlay);
    if (show?.tipScene !== undefined) {
      out.tipScene = cleanTipScene(show.tipScene);
      if (out.tipScene && !out.tipScene.name) problems.push('choose a scene for big tips');
    }
    // A deleted attachment: the show no longer changes it
    if (show?.attachment === '' || attachments.some((item) => item.id === show?.attachment)) out.attachment = show.attachment;
    if (problems.length) errors.push(formatMessage('Show "{name}": {problem}', { name: out.name, problem: problems[0] }));
    return out;
  });
}

function overlayFrom(input) {
  const o = input ?? {};
  return {
    side: oneOf(o.side, ['left', 'right'], DEFAULT_OVERLAY.side),
    showMenu: Boolean(o.showMenu),
    amountMode: oneOf(o.amountMode, ['points', 'tokens', 'hidden'], DEFAULT_OVERLAY.amountMode),
    showTips: o.showTips !== false,
    showNames: o.showNames !== false,
    showStroke: o.showStroke !== false,
    scale: round3(clamp(o.scale, 0.5, 2.5, 1)),
    theme: oneOf(o.theme, Object.keys(THEMES), DEFAULT_OVERLAY.theme),
    font: oneOf(o.font, Object.keys(FONTS), DEFAULT_OVERLAY.font),
    accent: isColor(o.accent) ? o.accent.toLowerCase() : DEFAULT_OVERLAY.accent,
    accent2: isColor(o.accent2) ? o.accent2.toLowerCase() : DEFAULT_OVERLAY.accent2,
    elements: Array.isArray(o.elements) ? cleanElements(o.elements) : null,
    motor: cleanMotor(o.motor, o.elements),
  };
}

/** The comfort limits, each within what is possible. */
export function limitsFrom(input, errors) {
  const l = input ?? {};
  const limits = {
    maxSpeed: round3(clamp(l.maxSpeed, 0.05, 1, 0.5)),
    maxDepth: round3(clamp(l.maxDepth, 0.1, 1, 0.8)),
    minDepth: round3(clamp(l.minDepth, 0, 0.9, 0.1)),
    maxStroke: round3(clamp(l.maxStroke, 0.05, 1, 0.8)),
    speedRampPerSecond: round3(clamp(l.speedRampPerSecond, 0.02, 1, 0.15)),
    depthRampPerSecond: round3(clamp(l.depthRampPerSecond, 0.02, 1, 0.1)),
    strokeRampPerSecond: round3(clamp(l.strokeRampPerSecond, 0.02, 1, 0.1)),
    manualAcceleration: round3(clamp(l.manualAcceleration, 0.01, 1, 0.1)),
  };
  if (limits.minDepth >= limits.maxDepth) errors.push('Comfort: minimum depth must be less than maximum depth');
  return limits;
}

/** Validate settings from the page. Returns { settings, errors }. */
export function validateSettings(input) {
  const errors = [];
  const limits = limitsFrom(input?.limits, errors);

  const b = input?.behavior ?? {};
  const behavior = {
    whenIdle: oneOf(b.whenIdle, ['pause', 'park-near', 'park-out', 'idle-pattern'], DEFAULT_BEHAVIOR.whenIdle),
    idleParkDepth: round3(clamp(b.idleParkDepth, 0, 1, DEFAULT_BEHAVIOR.idleParkDepth)),
    torqueMode: oneOf(b.torqueMode, ['machine', 'on', 'off'], DEFAULT_BEHAVIOR.torqueMode),
    torqueOutput: Math.round(clamp(b.torqueOutput, 5, 100, DEFAULT_BEHAVIOR.torqueOutput)),
    resumeFrom: oneOf(b.resumeFrom, ['zero', 'half'], DEFAULT_BEHAVIOR.resumeFrom),
    onRemotePause: oneOf(b.onRemotePause, ['hold', 'follow'], DEFAULT_BEHAVIOR.onRemotePause),
    tipsDuringHold: oneOf(b.tipsDuringHold, ['queue', 'count-only'], DEFAULT_BEHAVIOR.tipsDuringHold),
  };

  const idle = input?.idle ? action({ name: 'Idle pattern', ...input.idle }, errors, 'Idle pattern', { needsAmounts: false }) : null;
  if (behavior.whenIdle === 'idle-pattern' && !idle) errors.push('Idle pattern chosen, but not set up');

  const tipMenu = tipMenuOf(input?.tipMenu, errors);
  const goals = goalsOf(input?.goals, errors);

  const sites = {};
  for (const [site, value] of Object.entries(input?.sites ?? {})) {
    if (/^[a-z0-9_-]{1,30}$/.test(site)) sites[site] = { tokenValue: round3(clamp(value?.tokenValue, 0.01, 100, defaultTokenValue(site))) };
  }

  const overlay = overlayFrom(input?.overlay);

  const r = input?.remoteControl ?? {};
  const remoteControl = {
    approval: oneOf(r.approval, ['manual', 'auto'], DEFAULT_REMOTE.approval),
    ...viewerOptions(r, errors, 'Viewer links'),
    webcamPreview: r.webcamPreview !== false,
    webcamObs: r.webcamObs === true,
    linkValidMinutes: Math.round(clamp(r.linkValidMinutes, 1, 240, DEFAULT_REMOTE.linkValidMinutes)),
    waitSeconds: Math.round(clamp(r.waitSeconds, 10, 600, DEFAULT_REMOTE.waitSeconds)),
    publicUrl: /^https?:\/\/[^\s"'<>]+$/.test(text(r.publicUrl, 200)) ? text(r.publicUrl, 200) : DEFAULT_REMOTE.publicUrl,
  };
  if ([...tipMenu, ...goals].some((i) => i.type === 'control' || i.control) && remoteControl.maxSpeed > limits.maxSpeed) {
    // Not an error: the comfort limits always win, but say so
    remoteControl.maxSpeed = limits.maxSpeed;
  }

  const overlayStyles = cleanStyles(input?.overlayStyles);
  const overlayPictures = cleanPictures(input?.overlayPictures, (name) => errors.push(formatMessage('OBS overlay: the picture "{name}" cannot be used', { name })));
  const attachments = attachmentList(input?.attachments, errors);
  const attachment = attachments.some(({ id }) => id === input?.attachment) ? input.attachment : '';

  const tipScene = cleanTipScene(input?.tipScene);
  if (tipScene && !tipScene.name) errors.push('OBS overlay: choose a scene for big tips');

  const connection = validateConnection(input?.connection, errors);

  return {
    errors,
    connection,
    settings: { limits, behavior, idle, tipMenu, goals, goalSort: goalSortOf(input?.goalSort), shows: showList(input?.shows, errors, attachments), sites, maxQueue: Math.round(clamp(input?.maxQueue, 1, 200, 25)), overlay, overlayStyles, overlayPictures, remoteControl, attachments, attachment, tipScene, panelLayouts: cleanLayouts(input?.panelLayouts) },
  };
}
