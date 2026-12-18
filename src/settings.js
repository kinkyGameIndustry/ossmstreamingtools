// The settings the streamer can change in the panel (settings.html), with
// validation. Everything is clamped to safe ranges here, whatever the page sends.
//
// Not configurable, on purpose (see README "Safety"): starting on hold,
// holding after a lost connection or a fault, and never resuming by itself
// after the performer's own pause or stop.

import { DEFAULT_REMOTE } from './engine/remote-control.js';
import { formatMessage } from '../public/messages.js';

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
};

const MODES = ['queue', 'replace', 'stack'];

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

/** The part of the configuration shown in the settings page. */
export function editableSettings(config) {
  return {
    limits: config.limits ?? {},
    behavior: { ...DEFAULT_BEHAVIOR, ...(config.behavior ?? {}) },
    idle: config.idle ?? null,
    tipMenu: config.tipMenu ?? [],
    goals: config.goals ?? [],
    sites: config.sites ?? {},
    maxQueue: config.maxQueue ?? 25,
    overlay: { ...DEFAULT_OVERLAY, ...(config.overlay ?? {}) },
    remoteControl: { ...DEFAULT_REMOTE, ...(config.remoteControl ?? {}) },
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

function controlItem(input, errors, where) {
  const out = {
    type: 'control',
    ...(input.toyControl === true ? { toyControl: true } : {}),
    name: text(input?.name, 40),
    min: Math.round(clamp(input?.min, 1, 1_000_000, 0)),
    max: Math.round(clamp(input?.max ?? input?.min, 1, 1_000_000, 0)),
    seconds: Math.round(clamp(input?.seconds, 10, 3600, 180)),
    mode: oneOf(input?.mode, ['queue', 'replace'], 'queue'),
  };
  if (!out.toyControl) applyActionTorque(out, input);
  if (!out.name) errors.push(formatMessage('{where}: name missing', { where }));
  if (!out.min) errors.push(formatMessage('{where}: minimum missing', { where }));
  if (out.max < out.min) errors.push(formatMessage('{where}: maximum is less than minimum', { where }));
  return out;
}

function action(input, errors, where, { needsAmounts }) {
  const out = {
    name: text(input?.name, 40),
    pattern: text(input?.pattern, 40),
    speed: round3(clamp(input?.speed, 0, 1, 0.2)),
    depth: round3(clamp(input?.depth, 0, 1, 0.5)),
    stroke: round3(clamp(input?.stroke, 0, 1, 0.4)),
    sensation: round3(clamp(input?.sensation, -1, 1, 0)),
    seconds: Math.round(clamp(input?.seconds, 1, 3600, 30)),
  };
  applyActionTorque(out, input);
  if (input?.ossmEnabled === false) out.ossmEnabled = false;
  if (Number.isFinite(input?.toyIntensity)) out.toyIntensity = round3(clamp(input.toyIntensity, 0, 1, 0));
  if (Array.isArray(input?.toyOutputs)) {
    const outputs = new Map();
    for (const target of input.toyOutputs.slice(0, 24)) {
      const id = text(target?.id, 512);
      if (!/^(bp|xt):.+/.test(id)) continue;
      outputs.set(id, { id, name: text(target.name, 160, id), intensity: round3(clamp(target.intensity, 0, 1, 0)) });
    }
    out.toyOutputs = [...outputs.values()];
  }
  if (!out.name) errors.push(formatMessage('{where}: name missing', { where }));
  if (!out.pattern) errors.push(formatMessage('{where}: pattern missing', { where }));
  if (needsAmounts) {
    out.min = Math.round(clamp(input?.min, 1, 1_000_000, 0));
    out.max = Math.round(clamp(input?.max ?? input?.min, 1, 1_000_000, out.min));
    out.mode = oneOf(input?.mode, MODES, 'queue');
    if (!out.min) errors.push(formatMessage('{where}: minimum missing', { where }));
    if (out.max < out.min) errors.push(formatMessage('{where}: maximum is less than minimum', { where }));
  }
  return out;
}

/** Validate settings from the page. Returns { settings, errors }. */
export function validateSettings(input) {
  const errors = [];
  const l = input?.limits ?? {};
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

  const tipMenu = (Array.isArray(input?.tipMenu) ? input.tipMenu : []).slice(0, 50)
    .map((item, i) => (item?.type === 'control'
      ? controlItem(item, errors, formatMessage('Tip menu line {n}', { n: i + 1 }))
      : { type: 'action', ...action(item, errors, formatMessage('Tip menu line {n}', { n: i + 1 }), { needsAmounts: true }) }));
  const sorted = [...tipMenu].sort((a, b) => a.min - b.min);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].min <= sorted[i - 1].max) errors.push(formatMessage('Tip menu: "{a}" and "{b}" overlap', { a: sorted[i - 1].name, b: sorted[i].name }));
  }

  const goals = (Array.isArray(input?.goals) ? input.goals : []).slice(0, 20).map((goal, i) => {
    const out = { name: text(goal?.name, 60), tokens: Math.round(clamp(goal?.tokens, 1, 10_000_000, 0)) };
    const where = formatMessage('Goal {n}', { n: i + 1 });
    if (!out.name) errors.push(formatMessage('{where}: name missing', { where }));
    if (!out.tokens) errors.push(formatMessage('{where}: tokens missing', { where }));
    if (goal?.action?.pattern) out.action = action({ name: goal.action.name || `Goal: ${out.name}`, ...goal.action }, errors, formatMessage('Goal {n} reward', { n: i + 1 }), { needsAmounts: false });
    return out;
  });

  const sites = {};
  for (const [site, value] of Object.entries(input?.sites ?? {})) {
    if (/^[a-z0-9_-]{1,30}$/.test(site)) sites[site] = { tokenValue: round3(clamp(value?.tokenValue, 0.01, 100, defaultTokenValue(site))) };
  }

  const o = input?.overlay ?? {};
  const overlay = {
    side: oneOf(o.side, ['left', 'right'], DEFAULT_OVERLAY.side),
    showMenu: Boolean(o.showMenu),
    amountMode: oneOf(o.amountMode, ['points', 'tokens', 'hidden'], DEFAULT_OVERLAY.amountMode),
    showTips: o.showTips !== false,
    showNames: o.showNames !== false,
    showStroke: o.showStroke !== false,
    scale: round3(clamp(o.scale, 0.5, 2.5, 1)),
  };

  const r = input?.remoteControl ?? {};
  const remoteControl = {
    approval: oneOf(r.approval, ['manual', 'auto'], DEFAULT_REMOTE.approval),
    allow: oneOf(r.allow, ['patterns', 'patterns-sliders'], DEFAULT_REMOTE.allow),
    manual: r.manual === true,
    patterns: (Array.isArray(r.patterns) ? r.patterns : []).map((p) => text(p, 40)).filter(Boolean).slice(0, 30),
    maxSpeed: round3(clamp(r.maxSpeed, 0.05, 1, DEFAULT_REMOTE.maxSpeed)),
    maxDepth: round3(clamp(r.maxDepth, 0.1, 1, DEFAULT_REMOTE.maxDepth)),
    maxStroke: round3(clamp(r.maxStroke, 0.05, 1, DEFAULT_REMOTE.maxStroke)),
    speed: round3(clamp(r.speed, 0, 1, DEFAULT_REMOTE.speed)),
    depth: round3(clamp(r.depth, 0, 1, DEFAULT_REMOTE.depth)),
    stroke: round3(clamp(r.stroke, 0, 1, DEFAULT_REMOTE.stroke)),
    linkValidMinutes: Math.round(clamp(r.linkValidMinutes, 1, 240, DEFAULT_REMOTE.linkValidMinutes)),
    waitSeconds: Math.round(clamp(r.waitSeconds, 10, 600, DEFAULT_REMOTE.waitSeconds)),
    publicUrl: /^https?:\/\/[^\s"'<>]+$/.test(text(r.publicUrl, 200)) ? text(r.publicUrl, 200) : DEFAULT_REMOTE.publicUrl,
  };
  // The fixed values for 'patterns only' stay within the viewer's maximum
  remoteControl.speed = Math.min(remoteControl.speed, remoteControl.maxSpeed);
  remoteControl.depth = Math.min(remoteControl.depth, remoteControl.maxDepth);
  remoteControl.stroke = Math.min(remoteControl.stroke, remoteControl.maxStroke);
  if (tipMenu.some((i) => i.type === 'control') && remoteControl.maxSpeed > limits.maxSpeed) {
    // Not an error: the comfort limits always win, but say so
    remoteControl.maxSpeed = limits.maxSpeed;
  }

  const connection = validateConnection(input?.connection, errors);

  return {
    errors,
    connection,
    settings: { limits, behavior, idle, tipMenu, goals, sites, maxQueue: Math.round(clamp(input?.maxQueue, 1, 200, 25)), overlay, remoteControl },
  };
}
