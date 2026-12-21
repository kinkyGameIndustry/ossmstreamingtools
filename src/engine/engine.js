// Tip engine: turns tips into machine actions, with the performer always in charge.
//
// Safety rules (see README "Safety"):
// - The engine starts on hold. Only the performer's explicit Start/Resume releases it.
// - Pause, Stop, a lost connection, a fault, or a pause/stop done on the machine
//   itself (e.g. the M5 remote) put the engine on hold. Nothing resumes by itself.
// - While on hold, tips still count and queue up, but timers do not run.
// - Every setting is clamped to the performer's comfort limits, and speed, depth
//   and stroke move toward their target gradually (ramping), starting from 0.

import { goalSegments, isRange, stepSeconds } from '../../public/goal-steps.js';
import { summarize } from '../../public/show-report.js';
import { EventEmitter } from '../lib/emitter.js';
import { defaultTokenValue, DEFAULT_BEHAVIOR, overlayOf, PAGE_SITES } from '../settings.js';
import { RemoteControl } from './remote-control.js';
import { motionRange, orientDepth } from '../ossm/link.js';
import { formatMessage } from '../../public/messages.js';

export const HOLD_REASONS = {
  'not-started': 'Not started yet',
  paused: 'Paused by the performer',
  stopped: 'Stopped by the performer',
  'link-lost': 'Connection to the machine lost',
  'no-control': 'No control over the machine',
  'paused-on-machine': 'Paused on the machine/remote',
  'stopped-on-machine': 'Stopped on the machine/remote',
  fault: 'Machine fault',
  'homing-failed': 'Homing was not confirmed',
  'depth-preview': 'Tip control paused for the depth test',
  'idle-park-failed': 'The OSSM did not reach its parking position',
  'firmware-update': 'Stopped for a firmware update',
};

const DEFAULT_LIMITS = {
  maxSpeed: 0.5,
  maxDepth: 0.8,
  minDepth: 0.1,
  maxStroke: 0.8,
  speedRampPerSecond: 0.15,
  depthRampPerSecond: 0.1,
  strokeRampPerSecond: 0.1,
  // Acceleration limit of mouse control and the depth preview, a fraction of
  // the machine maximum (firmware with "acceleration" in its hello)
  manualAcceleration: 0.1,
};

// A machine that has not reached the state we asked for after this long counts as a mismatch
const SETTLE_TIMEOUT_MS = 6000;
// Do not repeat a play command more often than this
const PLAY_RETRY_MS = 1500;
const SEND_EPSILON = 0.005;
// Manual control with the firmware's 'move': smallest change worth sending,
// how often at most, and how soon to repeat a move the machine has not taken.
const MOVE_EPSILON = 0.002;
const MOVE_MIN_INTERVAL_MS = 40;
const MOVE_RETRY_MS = 300;
// Between setting the start speed and resuming: the firmware's pattern engine
// forwards setting changes at most every 250 ms (slowing down is immediate in
// the fixed firmware), so the resume uses the new speed, not the old one.
const RESUME_DELAY_MS = 300;
const MAX_RECENT_TIPS = 30;
const MAX_SHOW_TIPS = 20_000;
const STARTUP_HOMING_TIMEOUT_MS = 45_000;
const PREVIEW_LEASE_MS = 1800;
const PREVIEW_START_TIMEOUT_MS = 20_000;
const PREVIEW_SPEED_MM_S = 10;
const PARK_TIMEOUT_MS = 45_000;

const isMotorOff = (info) => info.state?.engine === 'idle' && info.status?.motor === 'disabled';

export class TipEngine extends EventEmitter {
  /**
   * @param {object} config  { limits, idle, tipMenu, goals, sites, maxQueue }
   * @param {object} machine OssmLink-like: info, patternIndex(), patternName(), play(), pause(),
   *                         resume(), stopMachine(), set()
   */
  constructor(config, machine, { now = () => Date.now(), resumeDelayMs = RESUME_DELAY_MS, schedule = setTimeout.bind(globalThis) } = {}) {
    super();
    this.machine = machine;
    this.now = now;
    this.resumeDelayMs = resumeDelayMs;
    this.schedule = schedule;
    this.reverseDepth = config.ossm?.reverseDepth === true;
    this.remote = new RemoteControl(this);
    this.configure(config);

    this.hold = { reason: 'not-started', since: now() };
    this.current = null;
    this.queue = [];
    this.actionSequence = 0; // ids of the actions, to move or remove one in the queue
    this.recentTips = [];
    this.resetReport();
    this.tipSequence = 0;
    this.totalPoints = 0;
    this.seenTipIds = new Set();
    this.commanded = { speed: 0, depth: null, stroke: null, sensation: null };
    this.sent = {}; // what the machine was last told
    this.autoPaused = false; // we paused because there was nothing to do
    // What we last asked the machine for ('running' | 'paused' | 'stopped'), and
    // whether it got there. Only a change away from that, after it got there,
    // is someone else acting on the machine (e.g. the M5 remote).
    this.expect = null;
    this.settled = true;
    this.expectSince = 0;
    this.lastPlayAt = -Infinity;
    this.goalsReached = 0;
    this.depthPreview = null;
    this.startupHoming = null;
    this.parkedPattern = null;
    this.idlePark = null;
    this.runningAction = null; // the action whose time ran in the last tick
    this.sentTorque = null;
    this.viewerPauseDeadline = 0;
    this.resumeGeneration = 0;
    this.heldForPreview = false;
    this.stopPending = false;
    this.resumeAfterPauseBy = 0;
    this.sentMove = null; // last 'move' position sent (manual control)
    this.sentRange = null; // depth and stroke last set for manual control
    this.lastMoveAt = -Infinity;
  }

  configure(config) {
    this.toyOnly = config.toys?.route === 'toys';
    this.toysEnabled = ['both', 'toys'].includes(config.toys?.route);
    this.toyLimit = config.toys?.maxIntensity ?? 0.3;
    this.limits = { ...DEFAULT_LIMITS, ...(config.limits ?? {}) };
    this.idle = config.idle ?? null;
    this.tipMenu = (config.tipMenu ?? []).map((item, i) => ({
      id: item.id ?? `item${i}`,
      mode: 'queue',
      type: 'action',
      ...item,
      max: item.max ?? item.min,
    }));
    // Goals count the total of all tips; range goals answer a single tip of the right size
    this.goals = (config.goals ?? []).filter((goal) => !isRange(goal));
    this.rangeGoals = (config.goals ?? []).filter(isRange);
    this.sites = config.sites ?? {};
    this.maxQueue = config.maxQueue ?? 25;
    // Older configurations with an idle pattern but no behavior keep playing it
    this.behavior = {
      ...DEFAULT_BEHAVIOR,
      whenIdle: config.idle ? 'idle-pattern' : DEFAULT_BEHAVIOR.whenIdle,
      ...(config.behavior ?? {}),
    };
    this.overlay = overlayOf(config);
    this.overlayPictures = config.overlayPictures ?? [];
    this.attachments = config.attachments ?? [];
    this.attachmentsVersion = (this.attachmentsVersion ?? this.now()) + 1; // the panel asks for the pictures when this changes
    this.attachment = this.attachments.find(({ id }) => id === config.attachment) ?? null;
    this.tipScene = config.tipScene ?? null;
    this.remote.configure(config.remoteControl, [
      ...this.tipMenu.filter(({ type }) => type === 'control').map((item) => ({ source: 'menu', name: item.name, item })),
      ...(config.goals ?? []).filter(({ control }) => control).map(({ name, control }) => ({ source: 'goal', name, item: control })),
    ]);
  }

  /**
   * Other comfort limits while everything goes on. What is above a new limit comes down with the
   * next command, not with the ramp-up; a higher limit is reached gradually, as always.
   */
  setLimits(limits) {
    this.limits = { ...DEFAULT_LIMITS, ...limits };
    const { commanded } = this;
    commanded.speed = Math.min(commanded.speed, this.limits.maxSpeed);
    if (commanded.depth !== null) commanded.depth = Math.min(commanded.depth, this.limits.maxDepth);
    if (commanded.stroke !== null) commanded.stroke = Math.min(commanded.stroke, this.limits.maxStroke);
    this.emit('change');
  }

  /** The performer puts another attachment on the machine, or none. Returns an error text if it is not there. */
  chooseAttachment(id) {
    const next = this.attachments.find((item) => item.id === id) ?? null;
    if (id && !next) return 'This attachment no longer exists';
    this.attachment = next;
    this.emit('change');
    return null;
  }

  /**
   * Shows the scene of an action or goal in OBS now, or returns it when it waits for the start of
   * the action. What has nothing to start (`waits` false) shows it at once.
   */
  cueScene(scene, waits) {
    if (!scene?.name) return null;
    if (waits && scene.at !== 'tip') return scene;
    this.emit('cue', { scene });
    return null;
  }

  // ---- Tips -------------------------------------------------------------

  tokenValue(site) {
    return this.sites[site]?.tokenValue ?? defaultTokenValue(site);
  }

  /**
   * @param {{site: string, id?: string, user?: string, tokens: number, message?: string}} tip
   * @returns {{accepted: boolean, item?: object, points?: number}}
   */
  addTip(tip) {
    const tokens = Number(tip.tokens);
    if (!Number.isFinite(tokens) || tokens <= 0) return { accepted: false };
    const site = tip.site ?? 'unknown';
    if (tip.id) {
      const key = `${site}:${tip.id}`;
      if (this.seenTipIds.has(key)) return { accepted: false, duplicate: true };
      this.seenTipIds.add(key);
      if (this.seenTipIds.size > 5000) this.seenTipIds = new Set([...this.seenTipIds].slice(-2500));
    }

    const points = tokens * this.tokenValue(site);
    this.totalPoints += points;
    // Menu bounds are whole points. Round once so adjacent ranges have no fractional gap.
    const menuPoints = Math.round(points);
    const item = this.tipMenu.find((i) => menuPoints >= i.min && menuPoints <= i.max) ?? null;

    const entry = {
      id: ++this.tipSequence,
      site,
      user: tip.anonymous ? 'anonymous' : (tip.user || 'anonymous'),
      tokens,
      points,
      item: item?.name ?? null,
      at: this.now(),
      // How it came in: 'api' (Events API), 'page' (chat of the site), 'test' (panel)
      via: tip.via ?? null,
      message: String(tip.message ?? '').slice(0, 120),
      /** 'queued' (runs), 'paused' (counted, not run), 'none' (no tip menu action) */
      status: 'queued',
      /** What it sets off on the overlay: the effect of its action, and the points goals it reaches */
      effect: item?.effect ?? null,
      goals: [],
    };
    this.recentTips.unshift(entry);
    this.recentTips.length = Math.min(this.recentTips.length, MAX_RECENT_TIPS);

    // While on hold, tips can be set to only count toward the goals
    const runs = item && !(this.hold && this.behavior.tipsDuringHold === 'count-only');
    if (runs && item.type === 'control') {
      if (!this.remote.create(item, entry)) entry.item = null;
      else this.cueScene(item.scene, true);
    } else if (runs) {
      const [first, ...next] = item.steps
        ? goalSegments(item).map((segment) => ({ id: item.id, mode: item.mode, ...segment })) : [item];
      const scene = this.cueScene(item.scene, Boolean(first));
      if (first) this.enqueue(first, entry, next, scene);
    }
    else if (item) {
      entry.item = formatMessage('{item} (not run: paused)', { item: item.name });
      entry.status = 'paused';
    }
    const rangeGoal = this.rangeGoals.find((goal) => menuPoints >= goal.min && menuPoints <= goal.max);
    if (rangeGoal) {
      entry.effect ??= rangeGoal.effect ?? null;
      const held = this.hold && this.behavior.tipsDuringHold === 'count-only';
      const name = held ? formatMessage('{item} (not run: paused)', { item: rangeGoal.name }) : rangeGoal.name;
      entry.item = entry.item ? `${entry.item} + ${name}` : name;
      if (held) entry.status = 'paused';
      else this.reachGoal(rangeGoal, `range${this.rangeGoals.indexOf(rangeGoal)}`, entry);
    } else if (!item) entry.status = 'none';
    this.checkGoals(entry);
    // A scene of its own goes before the one for every big tip
    const ownScene = [runs && item, entry.status !== 'paused' && rangeGoal, ...entry.goals].some((from) => from && from.scene?.name);
    if (!ownScene && points >= (this.tipScene?.from ?? Infinity)) this.cueScene(this.tipScene, false);
    // For the overview of the show: in memory only, like the progress of the goals
    this.showTips.push({
      at: entry.at, site, user: entry.user, tokens, points,
      actions: [item, rangeGoal].filter(Boolean).map(({ name }) => name), goals: entry.goals.map(({ name }) => name), test: entry.via === 'test',
    });
    if (this.showTips.length > MAX_SHOW_TIPS) this.showTips.shift();
    this.emit('tip', entry);
    this.emit('change');
    return { accepted: true, item, points };
  }

  /** The performer starts a new show: the overview begins again. Goals and queue go on. */
  resetReport() {
    this.showTips = [];
    this.showSince = this.now();
    this.emit('change');
  }

  /** `test`: count test tips too. `list`: also give every tip. */
  report({ test = false, list = false } = {}) {
    return {
      since: this.showSince, summary: summarize(this.showTips, { test }),
      ...(list && { list: this.showTips.filter((tip) => test || !tip.test) }),
    };
  }

  /** `next`: items that follow `item` within the same action (the steps of a goal). `scene`: for OBS, when it starts. */
  enqueue(item, from, next = [], scene = null) {
    const totalMs = [item, ...next].reduce((sum, { seconds }) => sum + (seconds ?? 30) * 1000, 0);
    const action = { id: ++this.actionSequence, item, next, user: from.user, site: from.site, totalMs, remainingMs: totalMs, scene };
    if (item.mode === 'replace' && this.current) {
      this.current = action;
      return;
    }
    if (item.mode === 'stack' && this.current?.item.id === item.id) {
      (this.current.next ??= []).push(item, ...next);
      this.current.remainingMs += action.totalMs;
      this.current.totalMs += action.totalMs;
      if (scene) this.current.scene = scene;
      return;
    }
    if (this.queue.length >= this.maxQueue) {
      this.emit('log', 'warn', formatMessage('queue full, {item} from {user} not added', { item: item.name, user: from.user }));
      return;
    }
    this.addToQueue(action, item.mode);
  }

  /** 'front' goes before everything that waits, but behind earlier 'front' actions: those paid for it first. */
  addToQueue(action, mode) {
    action.front = mode === 'front';
    const after = this.queue.findIndex((waiting) => !waiting.front);
    this.queue.splice(action.front && after >= 0 ? after : this.queue.length, 0, action);
  }

  /** The performer moves a waiting action: in front of the action with id `before`, or to the end. */
  moveInQueue({ id, before = null } = {}) {
    const action = this.queue.find((waiting) => waiting.id === id);
    if (!action) return 'This action is no longer in the queue';
    const rest = this.queue.filter((waiting) => waiting !== action);
    const to = before === null ? rest.length : rest.findIndex((waiting) => waiting.id === before);
    if (to < 0) return 'The queue just changed. Try again.';
    rest.splice(to, 0, action);
    this.queue = rest;
    // What the performer puts first stays first when someone tips for 'front' after this
    action.front = to === 0 || Boolean(rest[to + 1]?.front) || Boolean(action.front && rest[to - 1].front);
    this.emit('change');
    return null;
  }

  removeFromQueue({ id } = {}) {
    const action = this.queue.find((waiting) => waiting.id === id);
    if (!action) return 'This action is no longer in the queue';
    this.queue = this.queue.filter((waiting) => waiting !== action);
    if (action.grant) this.remote.finish(action.grant, 'revoked');
    this.emit('log', 'info', formatMessage('{item} of {user} removed from the queue', { item: action.item.name, user: action.user }));
    this.emit('change');
    return null;
  }

  /** Seconds of play time before the action at this place in the queue starts. */
  startsIn(place) {
    const before = [...(this.current ? [this.current] : []), ...this.queue.slice(0, place)];
    return Math.ceil(before.reduce((sum, { remainingMs }) => sum + Math.max(0, remainingMs), 0) / 1000);
  }

  /** An approved control grant joins the queue like an action. */
  enqueueControl(grant) {
    const action = {
      id: ++this.actionSequence,
      item: { id: `control-${grant.id}`, name: grant.name, type: 'control', ossmEnabled: !grant.toyControl,
        torqueMode: grant.torqueMode, torqueOutput: grant.torqueOutput },
      grant,
      scene: grant.scene,
      user: grant.user,
      site: grant.site,
      totalMs: grant.seconds * 1000,
      remainingMs: grant.seconds * 1000,
    };
    // 'replace' may take over a normal action, never someone else's control time
    if (grant.mode === 'replace' && this.current && !this.current.grant) {
      this.current = action;
      return;
    }
    if (this.queue.length >= this.maxQueue) {
      this.emit('log', 'warn', formatMessage('queue full, control for {user} not added', { user: grant.user }));
      this.remote.finish(grant, 'revoked');
      return;
    }
    this.addToQueue(action, grant.mode);
  }

  removeControl(grant) {
    this.queue = this.queue.filter((a) => a.grant !== grant);
    if (this.current?.grant === grant) this.current = null;
  }

  /** `tip`: the tip that was just counted. Whoever reaches a goal with a control link gets it. */
  checkGoals(tip) {
    let threshold = 0;
    for (let i = 0; i < this.goals.length; i++) {
      threshold += this.goals[i].tokens;
      if (i >= this.goalsReached && this.totalPoints >= threshold) {
        this.goalsReached = i + 1;
        tip.goals.push({ name: this.goals[i].name, effect: this.goals[i].effect ?? null, ...(this.goals[i].scene ? { scene: this.goals[i].scene } : {}) });
        this.reachGoal(this.goals[i], `goal${i}`, this.goals[i].control ? tip : { user: 'goal', site: 'goal' });
      }
    }
  }

  /** Queue the reward of a goal: its steps as one action, or a single action from an older configuration. */
  reachGoal(goal, id, from) {
    this.emit('log', 'info', formatMessage('goal reached: {goal}', { goal: goal.name }));
    if (goal.control) {
      if (this.remote.create({ ...goal.control, name: goal.name, scene: goal.scene }, from, 'goal')) this.cueScene(goal.scene, true);
      return;
    }
    const segments = goalSegments(goal).map((segment) => ({ id, mode: 'queue', ...segment }));
    const single = !segments.length && goal.action && !goal.steps;
    const scene = this.cueScene(goal.scene, Boolean(segments.length || single));
    if (segments.length) this.enqueue(segments[0], from, segments.slice(1), scene);
    else if (single) this.enqueue({ id, mode: 'queue', ...goal.action, name: goal.action.name ?? goal.name }, from, [], scene);
  }

  // ---- Performer controls ----------------------------------------------

  pause() {
    if (this.toyOnly) return this.setHold('paused');
    if (this.machine.info.state?.engine === 'homing' || this.idlePark?.stage === 'moving') return this.stop('paused');
    this.depthPreview = null;
    this.setHold('paused');
    this.ownCommand('paused');
    this.machine.pause();
  }

  stop(reason = 'stopped') {
    this.depthPreview = null;
    this.parkedPattern = null;
    this.setHold(reason);
    if (this.toyOnly) return;
    this.ownCommand('stopped');
    this.stopPending = Boolean(this.machine.stopMachine());
    this.heldForPreview = false;
    this.viewerPauseDeadline = 0;
    this.commanded.speed = 0;
  }

  controlError() {
    if (this.firmwareUpdate) return 'A firmware update is running';
    if (this.stopPending) {
      if (!isMotorOff(this.machine.info)) return 'Wait until the motor is switched off';
      this.stopPending = false;
    }
    if (this.depthPreview) return 'Turn off the depth test first';
    if (this.startupHoming) return 'The OSSM is already homing';
    const info = this.machine.info;
    if (!info.connected) return 'No connection to the machine';
    if (!info.inControl) return 'No control over the machine (control code?)';
    if (info.status?.fault) return formatMessage('Machine fault: {fault}', { fault: info.status.fault });
    return null;
  }

  /** Confirmed by the performer. On this firmware, playing None homes without a stroke. */
  start() {
    if (this.toyOnly) return this.resume();
    const error = this.controlError();
    if (error) return error;
    if (!this.hold) return 'The OSSM has already started';
    const info = this.machine.info;
    if (!info.state || !info.status) return 'Waiting for the status of the OSSM';
    if (info.status.homing === 'failed') return 'The OSSM reports a homing error';
    if (info.status.homing === 'homed' && info.status.motor !== 'disabled' && info.state.engine !== 'idle') {
      return this.resume();
    }
    const pattern = this.machine.patternIndex('None');
    if (pattern === null) return 'This OSSM cannot home separately from the panel';

    if (!isMotorOff(info) && !this.machine.stopMachine()) return 'The OSSM could not be stopped';
    this.parkedPattern = null;
    this.startupHoming = { pattern, sent: false, deadline: this.now() + STARTUP_HOMING_TIMEOUT_MS };
    this.emit('change');
    return null;
  }

  tickStartupHoming() {
    const startup = this.startupHoming;
    const info = this.machine.info;
    if (this.now() >= startup.deadline) return this.stop('homing-failed');
    if (!startup.sent) {
      if (!isMotorOff(info)) return;
      if (!this.machine.set({ speed: 0 }) || !this.machine.play(startup.pattern)) return this.stop('homing-failed');
      startup.sent = true;
      return;
    }

    if (info.state?.engine === 'paused') return this.stop('homing-failed');
    if (info.status?.homing !== 'homed' || info.status.motor !== 'ready') return;
    const playingNone = info.state?.engine === 'playing' && info.state.pattern === startup.pattern;
    if (!playingNone && info.state?.engine !== 'ready') return;
    this.startupHoming = null;
    this.parkedPattern = playingNone ? startup.pattern : null;
    this.resume();
  }

  /** Resume tip control. Returns an error text if that is not possible now. */
  resume() {
    if (this.toyOnly) {
      this.hold = null;
      this.emit('change');
      return null;
    }
    const error = this.controlError();
    if (error) return error;
    const info = this.machine.info;
    const waitingForPause = (this.resumeAfterPauseBy || (this.expect === 'paused' && !this.settled))
      && (info.state?.engine === 'playing' || info.state?.engine === 'homing');

    // Start low and ramp up. Forget what the machine was told before: it may
    // have restarted since.
    const toysNext = this.toysWithoutMachine(this.current ?? this.queue[0]);
    const start = toysNext ? 0 : this.startSpeed();
    this.commanded = { speed: start, depth: null, stroke: null, sensation: null };
    this.machine.set({ speed: start });
    this.sent = { speed: start };
    this.hold = null;
    this.autoPaused = Boolean(this.current?.grant?.manualMode || this.heldForPreview || (toysNext && info.state?.engine === 'paused'));
    // Nothing asked of the machine yet; the next play/resume sets what we expect
    this.expect = null;
    this.settled = true;
    this.resumeAfterPauseBy = waitingForPause ? this.now() + SETTLE_TIMEOUT_MS : 0;
    if (info.state?.engine === 'paused' && !this.autoPaused) {
      if (this.target() && !this.syncTorque()) { this.setHold('paused'); return 'Could not apply torque'; }
      this.resumeMachine();
    }
    this.heldForPreview = false;
    this.emit('log', 'info', 'started by the performer');
    this.emit('change');
    return null;
  }

  /** The settings tab owns a short lease. Renewals can move an existing test, never start one. */
  previewDepth({ action, id, depth } = {}) {
    if (this.toyOnly) return 'Depth testing requires the OSSM output';
    if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id)) return 'Invalid depth test';
    const preview = this.depthPreview;
    if (action === 'off') {
      if (preview?.id === id) this.endDepthPreview();
      return null;
    }
    if ((action !== 'on' && action !== 'update') || !Number.isFinite(depth) || depth < 0 || depth > 1) {
      return 'Depth must be between 0 and 100%';
    }
    if (preview && this.now() >= preview.expires) {
      this.endDepthPreview();
      return 'The depth test has expired';
    }
    if (action === 'update') {
      if (preview?.id !== id) return 'The depth test has stopped';
      preview.depth = depth;
      preview.expires = this.now() + PREVIEW_LEASE_MS;
      preview.confirmed = true;
      return null;
    }
    if (preview) return 'A depth test is already running';
    const unavailable = this.controlError();
    if (unavailable) return unavailable;
    if (this.startupHoming) return 'Wait until the OSSM has finished homing';

    const info = this.machine.info;
    const { connected, inControl, state, status, hello } = info;
    if (!connected || !inControl || !state || !status) return 'The OSSM is not ready for control yet';
    if (status.fault || status.homing === 'failed') return 'Machine fault';
    const pattern = this.machine.patternIndex('Simple Stroke');
    if (pattern === null || !Number.isFinite(hello?.maxVelocity) || hello.maxVelocity <= 0 || !motionRange(info)) {
      return 'This OSSM does not provide the data for the depth test';
    }

    // With the firmware's manual mode a calibrated machine just moves there
    const native = this.nativeManual() && status.homing === 'homed';
    const needsPause = !native && !isMotorOff(info) && !this.canReusePreviewHoming(info);
    if (needsPause && !['paused', 'playing'].includes(state.engine)) {
      return 'Wait until the machine is ready for the depth test';
    }
    if (needsPause && !this.machine.pause()) return 'The OSSM could not pause';
    this.heldForPreview = true;
    this.hold = { reason: 'depth-preview', since: this.now() };
    this.setHold('depth-preview');
    this.depthPreview = {
      id, depth, pattern, stage: needsPause ? 'pausing' : 'armed', confirmed: false, sentDepth: null,
      expires: this.now() + PREVIEW_LEASE_MS,
      startBy: this.now() + PREVIEW_START_TIMEOUT_MS,
    };
    this.emit('change');
    return null;
  }

  endDepthPreview() {
    if (!this.depthPreview) return;
    this.pause();
    this.emit('change');
  }

  canReusePreviewHoming(info) {
    // Only take over a passive, calibrated motor. A paused or active pattern
    // can still have an old stroke stored in the firmware.
    if (info.status?.homing !== 'homed' || info.status.motor !== 'ready') return false;
    return info.state?.engine === 'ready'
      || (info.state?.engine === 'playing' && this.machine.patternName(info.state.pattern) === 'None');
  }

  tickDepthPreview() {
    const p = this.depthPreview;
    const info = this.machine.info;
    if (this.now() >= p.expires || !info.connected || !info.inControl
        || info.status?.fault || info.status?.homing === 'failed') return this.endDepthPreview();
    if (!p.confirmed) return;

    if (p.stage !== 'moving' && this.now() >= p.startBy) return this.endDepthPreview();
    // Calibrated, with the firmware's manual mode: 'move' there, also to
    // change the depth while moving. (Otherwise the Simple Stroke route below,
    // which also homes first when needed.)
    if (this.nativeManual() && info.status?.homing === 'homed' && ['armed', 'moving'].includes(p.stage)
        && ['ready', 'playing', 'paused', 'manual'].includes(info.state?.engine)) {
      return this.tickNativePreview(p, info);
    }
    const reuseHoming = p.stage === 'armed' && this.canReusePreviewHoming(info);
    if (p.stage === 'armed' && !reuseHoming && !isMotorOff(info)) {
      p.stage = 'pausing';
      if (!this.machine.pause()) return this.endDepthPreview();
    }
    if (p.stage === 'pausing') {
      if (info.status.motor !== 'paused') return;
      if (!this.sendPreviewDepth(p) || !this.machine.play(p.pattern)) return this.endDepthPreview();
      p.stage = 'prepared';
      p.resumeAt = this.now() + RESUME_DELAY_MS;
      return;
    }
    if (p.stage === 'prepared') {
      if (this.now() < p.resumeAt) return;
      if (p.sentDepth !== p.depth) {
        if (!this.sendPreviewDepth(p)) return this.endDepthPreview();
        p.resumeAt = this.now() + RESUME_DELAY_MS;
        return;
      }
      // Acknowledge the zero-stroke target before releasing the brake.
      if (info.state.pattern !== p.pattern || info.state.stroke !== 0
          || Math.abs(info.state.depth - orientDepth(p.depth, this.reverseDepth)) > 0.001) return;
      if (!this.machine.resume()) return this.endDepthPreview();
      p.stage = 'starting';
      return;
    }
    if (p.stage === 'armed') {
      if (!this.sendPreviewDepth(p) || !this.machine.play(p.pattern)) return this.endDepthPreview();
      p.stage = reuseHoming ? 'starting' : 'homing';
      this.emit('change');
      return;
    }
    if (info.state?.engine === 'playing' && info.state.pattern === p.pattern) {
      if (p.stage !== 'moving') {
        p.stage = 'moving';
        this.emit('change');
      }
    } else if (p.stage === 'moving') return this.endDepthPreview();
    if (p.depth === p.sentDepth) return;

    // Firmware can ignore a retarget during the last second of a move.
    // Brake before replacing an outbound target the firmware could otherwise finish.
    const { motion } = info;
    const range = motionRange(info);
    if (!range) return this.endDepthPreview();
    const targetMm = range.minPosition + orientDepth(p.depth, this.reverseDepth) * (range.maxPosition - range.minPosition);
    const direction = this.reverseDepth ? -1 : 1;
    if (p.depth < p.sentDepth && motion?.phase === 'moving'
        && direction * (motion.target - targetMm) > 0
        && direction * (motion.target - motion.position) > 0.1) {
      if (!this.machine.pause()) return this.endDepthPreview();
      p.stage = 'pausing';
      p.startBy = this.now() + PREVIEW_START_TIMEOUT_MS;
      this.emit('change');
      return;
    }

    if (!this.sendPreviewDepth(p)) this.endDepthPreview();
  }

  tickNativePreview(p, info) {
    const speed = round3(Math.min(this.limits.maxSpeed, PREVIEW_SPEED_MM_S / info.hello.maxVelocity));
    if (p.nativeSpeed !== speed) {
      if (!this.machine.set({ speed })) return this.endDepthPreview();
      p.nativeSpeed = speed;
    }
    if (info.state.engine === 'manual' && p.stage !== 'moving') {
      p.stage = 'moving';
      this.emit('change');
    }
    const position = round3(orientDepth(p.depth, this.reverseDepth));
    const now = this.now();
    if (p.sentMove !== position || (info.state.engine !== 'manual' && now - (p.moveAt ?? -Infinity) >= MOVE_RETRY_MS)) {
      // The firmware keeps manual moves within depth and stroke: open them up
      // to the previewed position
      if (p.sentRange !== position) {
        if (!this.machine.set({ depth: position, stroke: position })) return this.endDepthPreview();
        p.sentRange = position;
        this.sentRange = null;
      }
      if (!this.machine.move(position)) return this.endDepthPreview();
      p.sentMove = position;
      p.moveAt = now;
      p.sentDepth = p.depth;
    }
    return undefined;
  }

  sendPreviewDepth(preview) {
    const speed = Math.min(this.limits.maxSpeed, PREVIEW_SPEED_MM_S / this.machine.info.hello.maxVelocity);
    const depth = orientDepth(preview.depth, this.reverseDepth);
    if (!this.machine.set({ depth, speed, stroke: 0, sensation: 0 })) return false;
    preview.sentDepth = preview.depth;
    return true;
  }

  pauseViewerMotion() {
    if (!isMotorOff(this.machine.info) && !this.viewerPauseDeadline) {
      this.ownCommand('paused');
      this.machine.pause();
      this.resumeGeneration++;
      this.autoPaused = true;
      this.viewerPauseDeadline = this.now() + SETTLE_TIMEOUT_MS;
    }
    this.commanded.speed = 0;
    this.sent = {};
    this.lastPlayAt = -Infinity;
  }

  /** Speed to (re)start from, per the 'resumeFrom' setting. */
  startSpeed() {
    if (this.behavior.resumeFrom !== 'half') return 0;
    const target = this.target();
    return target ? round3(this.clamp(target).speed / 2) : 0;
  }

  /** Resume a paused machine, after the lower start speed has reached it. */
  resumeMachine() {
    this.ownCommand('running');
    const generation = this.resumeGeneration;
    const go = () => {
      if (generation !== this.resumeGeneration || this.hold || this.viewerPauseDeadline || this.toysWithoutMachine(this.current ?? this.queue[0])) return;
      const info = this.machine.info;
      if (info.state?.engine !== 'paused' && info.status?.motor !== 'paused') return;
      this.machine.resume();
    };
    if (this.resumeDelayMs > 0) this.schedule(go, this.resumeDelayMs);
    else go();
  }

  skipCurrent() {
    const action = this.current;
    if (!action) return;
    this.current = null;
    if (action.grant) {
      const { grant } = action;
      grant.drag = null;
      grant.waitedMs = 0;
      grant.status = 'ready';
      // An automatic pattern can transition directly to the next queued action.
      // Manual dragging still needs its separate stop/lease handling.
      // (With the firmware's own manual mode the machine just holds its position.)
      if (!this.depthPreview && grant.manualMode && !this.nativeManual()) this.pauseViewerMotion();
      // This action already has a place. Keep it even if the queue is full.
      this.addToQueue(action);
    }
    this.emit('change');
  }

  clearQueue() {
    for (const action of this.queue) if (action.grant) this.remote.finish(action.grant, 'revoked');
    this.queue = [];
    this.emit('change');
  }

  resetGoals() {
    this.totalPoints = 0;
    this.goalsReached = 0;
    this.emit('change');
  }

  // ---- Machine events --------------------------------------------------

  /**
   * Only a change away from playing that we did not ask for counts as the
   * performer acting on the machine (e.g. the M5 remote).
   */
  onMachineState(state) {
    if (this.toyOnly) return;
    if (this.depthPreview || this.startupHoming) return;
    const actual = { playing: 'running', homing: 'running', manual: 'running', paused: 'paused' }[state.engine] ?? 'stopped';
    // 'follow': resuming on the machine/remote after pausing or stopping there
    // also resumes tip control (the performer is at the machine)
    if (actual === 'running' && this.behavior.onRemotePause === 'follow'
        && (this.hold?.reason === 'paused-on-machine' || this.hold?.reason === 'stopped-on-machine')) {
      this.hold = null;
      this.expect = 'running';
      this.settled = true;
      this.autoPaused = false;
      this.commanded.speed = state.speed ?? 0;
      this.sent.speed = state.speed ?? 0;
      this.emit('log', 'info', 'resumed on the machine/remote: tip control follows');
      this.emit('change');
      return;
    }
    if (!this.expect) return;
    if (actual === this.expect) {
      this.settled = true;
      return;
    }
    // Still on its way to what we asked for
    if (!this.settled && this.now() - this.expectSince < SETTLE_TIMEOUT_MS) return;
    if (this.hold) return;
    if (actual === 'paused') this.setHold('paused-on-machine');
    else if (actual === 'stopped') this.setHold('stopped-on-machine');
  }

  onMachineStatus(status) {
    if (this.toyOnly) return;
    if (status.fault || status.homing === 'failed') {
      this.endDepthPreview();
      this.setHold('fault');
    }
  }

  onControl(inControl) {
    if (this.toyOnly) return;
    if (!inControl) {
      this.endDepthPreview();
      this.setHold('no-control');
    }
  }

  onDisconnected() {
    if (this.toyOnly) return;
    this.endDepthPreview();
    this.setHold('link-lost');
  }

  setHold(reason) {
    this.resumeGeneration++;
    // A hold keeps its first reason (the performer resumes once, whatever happened
    // since), except that a fault always shows
    if (!this.hold || (reason === 'fault' && this.hold.reason !== 'fault') || reason === 'homing-failed') {
      this.hold = { reason, since: this.now() };
      this.emit('log', 'warn', `hold: ${HOLD_REASONS[reason] ?? reason}`);
    }
    this.commanded.speed = 0;
    this.startupHoming = null;
    if (this.current?.grant) this.current.grant.drag = null;
    this.resumeAfterPauseBy = 0;
    this.autoPaused = false;
    this.idlePark = null;
    this.sentTorque = null;
    this.emit('change');
  }

  ownCommand(expect) {
    this.expect = expect;
    this.settled = false;
    this.expectSince = this.now();
  }

  tickViewer(grant, dtMs) {
    // Control by a viewer: wait for them when it is their turn
    if (grant) {
      grant.status = 'active';
      if (this.remote.connected(grant)) grant.waitedMs = 0;
      else {
        grant.waitedMs += dtMs;
        if (grant.waitedMs > this.remote.settings.waitSeconds * 1000) {
          this.remote.finish(grant, grant.secret ? 'done' : 'missed');
        }
      }
    }
  }

  toysWithoutMachine(action = this.current) {
    return action?.item.ossmEnabled === false;
  }

  machineStill() {
    return ['paused', 'idle', 'ready'].includes(this.machine.info.state?.engine);
  }

  // ---- The loop --------------------------------------------------------

  /** Advance by dtMs. Call about 10 times per second. */
  tick(dtMs) {
    this.remote.tick();
    if (this.toyOnly) {
      if (!this.hold) {
        const grant = this.current?.grant;
        this.tickViewer(grant, dtMs);
        const running = !grant || this.remote.connected(grant);
        this.runningAction = running ? this.current : null;
        this.advanceQueue(running ? dtMs : 0);
      }
      return;
    }
    this.syncManualAcceleration();
    if (this.depthPreview) return this.tickDepthPreview();
    if (this.startupHoming) return this.tickStartupHoming();
    if (this.hold) return;
    const info = this.machine.info;
    if (!info.connected) return this.setHold('link-lost');
    if (!info.inControl) return this.setHold('no-control');
    if (this.viewerPauseDeadline) {
      if (isMotorOff(info) || info.status?.motor === 'paused' || info.state?.engine === 'ready') this.viewerPauseDeadline = 0;
      else if (this.now() >= this.viewerPauseDeadline) {
        this.viewerPauseDeadline = 0;
        return this.stop();
      } else return;
    }

    const engine = info.state?.engine;
    if (this.resumeAfterPauseBy) {
      // The performer can press RESUME while the pause acknowledgement is
      // still in flight. Keep speed low until we know what the firmware did.
      if (engine === 'paused') {
        this.resumeAfterPauseBy = 0;
        if (this.toysWithoutMachine(this.current ?? this.queue[0])) this.autoPaused = true;
        else if (!this.autoPaused) this.resumeMachine();
        return;
      }
      if (this.now() >= this.resumeAfterPauseBy) return this.setHold('paused');
      if (engine !== 'idle' && engine !== 'ready') return;
      this.resumeAfterPauseBy = 0;
    }
    if (this.idlePark && this.idlePark.stage !== 'done') return this.finishIdlePark(info);
    const parked = engine === 'playing' && this.parkedPattern !== null && info.state.pattern === this.parkedPattern;
    const playing = engine === 'playing' && !parked;
    // Manual control in the firmware's own mode: the time runs while dragging
    const dragging = engine === 'manual' && Boolean(this.current?.grant?.drag);

    const grant = this.current?.grant;
    this.tickViewer(grant, dtMs);

    // Timers only run while the machine really plays (and the viewer is there)
    // A viewer's toys use up time too, also while nobody drags the machine
    const toysRun = Boolean(grant) && engine !== 'homing' && engine !== 'idle' && this.remote.toysActive(grant);
    const running = this.toysWithoutMachine() ? this.machineStill() && (!grant || this.remote.connected(grant))
      : (playing || dragging || toysRun) && (!grant || this.remote.connected(grant));
    this.runningAction = running ? this.current : null;
    this.advanceQueue(running ? dtMs : 0);

    // Keep an active toy action distinct from an empty queue (no parking or idle pattern).
    if (this.toysWithoutMachine()) {
      this.resumeGeneration++;
      this.commanded.speed = 0;
      this.sent = {};
      this.parkedPattern = null;
      if (this.machineStill()) {
        this.autoPaused = engine === 'paused';
        this.expect = this.autoPaused ? 'paused' : 'stopped';
        this.settled = true;
        return;
      }
      if (this.expect === 'paused' && !this.settled) {
        if (this.now() - this.expectSince >= SETTLE_TIMEOUT_MS) this.stop('paused');
        return;
      }
      this.ownCommand('paused');
      if (!this.machine.pause()) this.stop('paused');
      return;
    }

    const target = this.target();
    const dt = dtMs / 1000;

    if (!target) {
      const mode = this.behavior.whenIdle;
      if ((mode === 'park-near' || mode === 'park-out') && this.startIdlePark(info, mode)) return;
      // The firmware's manual mode with nobody dragging: stop following.
      // The machine keeps its position, motor and calibration ('ready').
      if (engine === 'manual') {
        if (this.now() - this.lastMoveAt >= MOVE_RETRY_MS) {
          this.ownCommand('stopped');
          this.machine.pause();
          this.lastMoveAt = this.now();
          this.sentMove = null;
          this.sentRange = null;
        }
        return;
      }
      if (parked) return;
      // Nothing to do: slow down and pause, preserving calibration.
      // (not a hold: the next tip continues)
      if (this.rampSpeed(0, dt)) this.machine.set({ speed: round3(this.commanded.speed) });
      if (this.commanded.speed === 0 && playing && !this.autoPaused) {
        this.autoPaused = true;
        this.ownCommand('paused');
        this.machine.pause();
      }
      return;
    }

    // Playing the right pattern?
    const idx = this.machine.patternIndex(target.pattern);
    if (idx === null) {
      this.emit('log', 'error', formatMessage('unknown pattern: {pattern}', { pattern: target.pattern }));
      this.current = null;
      return;
    }
    this.parkedPattern = null;
    this.idlePark = null;
    if (!this.syncTorque()) return;
    const t = this.clamp(target);
    if (grant) {
      // Entering a viewer's turn or lowering a limit must clamp the *next*
      // command immediately, even when the previous action allowed more.
      const max = this.remote.maxValues(grant);
      this.commanded.speed = Math.min(this.commanded.speed, max.speed);
      if (this.sent.speed > max.speed) delete this.sent.speed;
      if (this.commanded.depth !== null) {
        this.commanded.depth = clamp(this.commanded.depth, this.limits.minDepth, max.depth);
      }
      if (this.sent.depth > max.depth || this.sent.depth < this.limits.minDepth) delete this.sent.depth;
      const maxStroke = Math.min(max.stroke, Math.max(0, (this.commanded.depth ?? t.depth) - max.from));
      if (this.commanded.stroke !== null) {
        this.commanded.stroke = Math.min(this.commanded.stroke, maxStroke);
      }
      if (this.sent.stroke > maxStroke) delete this.sent.stroke;
    }
    if (target.manual && this.nativeManual()) return this.sendManualMove(t, target.range);
    let play = false;
    if (engine === 'paused' && this.autoPaused) {
      this.autoPaused = false;
      const start = this.startSpeed();
      this.commanded = { ...t, speed: start };
      this.sent = { ...this.commanded };
      if (!this.setPattern(this.commanded) || (info.state.pattern !== idx && !this.machine.play(idx))) return this.stop();
      this.resumeMachine();
    } else if (engine !== 'homing' && engine !== 'paused'
        && (info.state?.pattern !== idx || engine === 'idle' || engine === 'ready' || engine === 'manual')) {
      // Never 'play' over a pause we did not make: that would unpause the machine
      if (this.now() - this.lastPlayAt > PLAY_RETRY_MS) {
        this.lastPlayAt = this.now();
        this.autoPaused = false;
        this.ownCommand('running');
        // Load the new stroke before leaving a calibrated stationary position or manual mode.
        if (target.manual || parked || engine === 'manual' || engine === 'ready') {
          this.commanded = { ...t, speed: 0 };
          this.sent = { ...this.commanded };
          if (!this.setPattern(this.commanded)) return;
        }
        if (grant || this.reverseDepth) play = true;
        else this.machine.play(idx);
      }
    }

    // Ramp toward the clamped target
    const update = {};
    // Speed only ramps up once the machine plays (not while homing or resuming)
    if (this.rampSpeed(playing ? t.speed : Math.min(this.commanded.speed, t.speed), dt)) update.speed = this.commanded.speed;
    // Mouse control is a live position: follow it directly. The machine's
    // speed limit still bounds how fast it gets there.
    const depthStep = target.manual ? Infinity : this.limits.depthRampPerSecond * dt;
    if (this.ramp('depth', t.depth, depthStep)) update.depth = this.commanded.depth;
    // A viewer's strokes never pull back past the start of their range
    const floor = grant ? this.remote.maxValues(grant).from : 0;
    if (this.ramp('stroke', Math.min(t.stroke, Math.max(0, (this.commanded.depth ?? t.depth) - floor)), this.limits.strokeRampPerSecond * dt)) {
      update.stroke = this.commanded.stroke;
    }
    if (this.sent.sensation === undefined || Math.abs(this.sent.sensation - t.sensation) >= SEND_EPSILON) {
      this.commanded.sensation = t.sensation;
      this.sent.sensation = t.sensation;
      update.sensation = t.sensation;
    }
    if (Object.keys(update).length && !this.setPattern(update) && play) return;
    if (play) this.machine.play(idx);
  }

  advanceQueue(dtMs) {
    if (this.current && dtMs > 0) {
      if (this.current.scene) {
        // The action really runs now: not while homing, paused or waiting for the viewer
        this.emit('cue', { scene: this.current.scene });
        this.current.scene = null;
      }
      this.current.remainingMs -= dtMs;
      if (this.current.remainingMs <= 0) {
        if (this.current.grant) this.remote.finish(this.current.grant, 'done');
        this.current = null;
        this.emit('change');
      } else this.advanceSteps(this.current);
    }
    if (this.toyOnly) {
      while (this.queue[0]?.grant && !this.queue[0].grant.toyControl) this.remote.finish(this.queue.shift().grant, 'revoked');
    }
    if (!this.current && this.queue.length) {
      this.current = this.queue.shift();
      this.emit('log', 'info', `start ${this.current.item.name} (${this.current.user})`);
      this.emit('change');
    }
  }

  /** On to the next item of this action once only the time of the items after it remains. */
  advanceSteps(action) {
    while (action.next?.length
        && action.remainingMs <= action.next.reduce((sum, { seconds }) => sum + seconds * 1000, 0)) {
      action.item = action.next.shift();
    }
  }

  startIdlePark(info, mode) {
    const engine = info.state?.engine;
    const range = motionRange(info);
    if (!this.nativeManual() || !range || info.status?.homing !== 'homed'
        || !['playing', 'manual', 'ready', 'paused'].includes(engine)
        || (engine === 'paused' && !this.autoPaused)) return false;

    // Parking may go shallower than the minimum depth for patterns.
    const depth = mode === 'park-out' ? 0 : Math.min(this.behavior.idleParkDepth, this.limits.maxDepth);
    const position = round3(orientDepth(depth, this.reverseDepth));
    if (this.idlePark?.position === position) return engine === 'ready';

    const speed = round3(Math.min(this.limits.maxSpeed, PREVIEW_SPEED_MM_S / info.hello?.maxVelocity));
    if (!Number.isFinite(speed) || speed <= 0) return false;
    if (!this.machine.set({ depth: position, stroke: 0, speed }) || !this.machine.move(position)) {
      this.stop('idle-park-failed');
      return true;
    }

    this.idlePark = {
      position, stage: 'moving', beforeMove: info.motion,
      targetMm: range.minPosition + position * (range.maxPosition - range.minPosition),
      deadline: this.now() + PARK_TIMEOUT_MS,
    };
    this.ownCommand('running');
    this.parkedPattern = null;
    this.autoPaused = false;
    this.commanded.speed = 0;
    this.sent = {};
    this.sentMove = null;
    this.sentRange = null;
    this.lastPlayAt = -Infinity;
    return true;
  }

  finishIdlePark(info) {
    const park = this.idlePark;
    if (park.stage === 'pausing' && info.state?.engine === 'ready') {
      park.stage = 'done';
      return;
    }
    if (this.now() >= park.deadline) return this.stop('idle-park-failed');
    const motion = info.motion;
    if (park.stage !== 'moving' || info.state?.engine !== 'manual' || !Number.isFinite(motion?.position)
        || motion === park.beforeMove || motion.phase !== 'ready'
        || Math.abs(motion.position - park.targetMm) > 0.5) return;
    this.ownCommand('stopped');
    if (!this.machine.pause()) return this.stop('idle-park-failed');
    park.stage = 'pausing';
  }

  syncTorque() {
    const item = this.current?.item;
    const source = this.torqueOverride ?? (item?.torqueMode ? item : this.behavior);
    let { torqueMode, torqueOutput } = source;
    const info = this.machine.info;
    if (this.torqueBaseline?.hello !== info.hello) this.torqueBaseline = null;
    if (torqueMode === 'machine' && this.torqueBaseline) {
      torqueMode = this.torqueBaseline.on ? 'on' : 'off';
      torqueOutput = this.torqueBaseline.output;
    }
    if (torqueMode === 'machine' || this.machine.canSetTorque?.() !== true) {
      this.sentTorque = null;
      return true;
    }
    const hello = this.machine.info.hello;
    this.torqueBaseline ??= { hello, ...info.state.tracking };
    const on = torqueMode === 'on';
    const output = on ? torqueOutput : null;
    if (this.sentTorque && this.sentTorque.hello === hello && this.sentTorque.on === on && this.sentTorque.output === output) return true;
    // Set the force before enabling Torque, so a saved firmware value cannot take effect first.
    if (on && (this.machine.info.state.tracking.output !== output || (this.sentTorque && this.sentTorque.output !== output)) && !this.machine.setTorqueOutput(output)) return false;
    if ((this.machine.info.state.tracking.on !== on || (this.sentTorque && this.sentTorque.on !== on)) && !this.machine.setTorque(on)) return false;
    this.sentTorque = { hello, on, output };
    if (source.torqueMode === 'machine') this.torqueBaseline = null;
    return true;
  }

  /**
   * Passes the acceleration limit of manual moves to the machine: once per
   * connection and whenever the setting changes.
   */
  syncManualAcceleration() {
    const info = this.machine.info;
    if (!info.connected || !info.inControl || info.hello?.acceleration !== true) return;
    const value = this.limits.manualAcceleration;
    if (this.sentAcceleration?.hello === info.hello && this.sentAcceleration.value === value) return;
    if (this.machine.set({ acceleration: value })) this.sentAcceleration = { hello: info.hello, value };
  }

  /** Whether manual control uses the firmware's own manual mode ('move'). */
  nativeManual() {
    return this.machine.canMove?.() === true;
  }

  /**
   * Manual control with the firmware's 'move': the viewer's position goes to
   * the machine as it is, at the viewer's (capped) speed. The firmware plans
   * the motion and takes a new position even while still moving.
   */
  sendManualMove(t, range) {
    const info = this.machine.info;
    const engine = info.state?.engine;
    // 'move' would home an uncalibrated machine: only after START
    if (info.status?.homing !== 'homed') return;
    if (!['playing', 'paused', 'ready', 'manual'].includes(engine)) return;
    // Never take over a pause somebody else made
    if (engine === 'paused' && !this.autoPaused) return;
    const now = this.now();
    if (now - this.lastMoveAt < MOVE_MIN_INTERVAL_MS) return;
    // The firmware keeps manual moves within its depth and stroke: make those
    // the viewer's range (on the machine's axis, which may be reversed)
    if (range) {
      const ends = [orientDepth(range.from, this.reverseDepth), orientDepth(range.to, this.reverseDepth)];
      const depth = round3(Math.max(...ends));
      const stroke = round3(depth - Math.min(...ends));
      if (this.sentRange?.depth !== depth || this.sentRange?.stroke !== stroke) {
        if (!this.machine.set({ depth, stroke })) return;
        this.sentRange = { depth, stroke };
        this.sent.depth = depth;
        this.sent.stroke = stroke;
      }
    }
    if (this.sent.speed === undefined || Math.abs(this.sent.speed - t.speed) >= SEND_EPSILON) {
      if (!this.machine.set({ speed: round3(t.speed) })) return;
      this.sent.speed = t.speed;
    }
    this.commanded.speed = t.speed;
    const position = round3(orientDepth(t.depth, this.reverseDepth));
    const changed = this.sentMove === null || Math.abs(position - this.sentMove) >= MOVE_EPSILON;
    if (!changed && (engine === 'manual' || now - this.lastMoveAt < MOVE_RETRY_MS)) return;
    if (!this.machine.move(position)) return;
    if (this.expect !== 'running') this.ownCommand('running');
    this.autoPaused = false;
    this.parkedPattern = null;
    this.sentMove = position;
    this.lastMoveAt = now;
  }

  /** A viewer moved: pass it on right away instead of at the next tick. */
  manualMoved(grant) {
    if (this.current?.grant !== grant || !this.nativeManual() || this.hold || this.viewerPauseDeadline
        || this.depthPreview || this.startupHoming) return;
    const info = this.machine.info;
    if (!info.connected || !info.inControl) return;
    const target = this.target();
    if (target?.manual) this.sendManualMove(this.clamp(target), target.range);
  }

  setPattern(update) {
    if (this.reverseDepth && (update.depth !== undefined || update.stroke !== undefined)) {
      // Firmware strokes cover [depth - stroke, depth] on the rail axis.
      // Reflect both endpoints, then send its upper endpoint and the stroke together.
      const depth = this.sent.depth;
      const stroke = Math.min(this.sent.stroke, depth);
      return this.machine.set(round({ ...update, depth: 1 - depth + stroke, stroke }));
    }
    return this.machine.set(round(update));
  }

  target() {
    if (this.toysWithoutMachine()) return null;
    if (this.current?.grant) return this.remote.target(this.current.grant);
    if (this.current) return this.current.item;
    return this.behavior.whenIdle === 'idle-pattern' ? this.idle : null;
  }

  clamp(item) {
    const l = this.limits;
    const depth = clamp(item.depth ?? 0.5, l.minDepth, l.maxDepth);
    return {
      speed: clamp(item.speed ?? 0, 0, l.maxSpeed),
      depth,
      stroke: clamp(item.stroke ?? 0.5, 0, Math.min(l.maxStroke, depth)),
      sensation: clamp(item.sensation ?? 0, -1, 1),
    };
  }

  /** Speed always starts from 0 after a hold, then ramps. Returns true when it changed. */
  rampSpeed(target, dt) {
    return this.ramp('speed', target, this.limits.speedRampPerSecond * dt, 0);
  }

  /** Move commanded[key] one step toward target. Returns true when the new value should be sent. */
  ramp(key, target, step, start = target) {
    const from = this.commanded[key] ?? start;
    const next = from < target ? Math.min(target, from + step) : Math.max(target, from - step);
    this.commanded[key] = next;
    const sent = this.sent[key];
    if (sent === undefined || Math.abs(next - sent) >= SEND_EPSILON || (next === target && sent !== next)) {
      this.sent[key] = next;
      return true;
    }
    return false;
  }

  // ---- For the panel and overlay ---------------------------------------

  snapshot() {
    const info = this.machine.info;
    const goal = this.currentGoal();
    const range = info.connected ? motionRange(info) : null;
    const depth = info.state?.depth ?? null;
    const stroke = info.state?.stroke ?? null;
    const deepest = this.reverseDepth && depth !== null ? 1 - depth + Math.min(stroke ?? 0, depth) : depth;
    const parked = info.state?.engine === 'playing' && info.state.pattern === this.parkedPattern && this.parkedPattern !== null;
    return {
      hold: this.hold && { reason: this.hold.reason, text: HOLD_REASONS[this.hold.reason] ?? this.hold.reason },
      startupHoming: Boolean(this.startupHoming),
      firmwareUpdate: Boolean(this.firmwareUpdate),
      depthPreview: this.depthPreview && { id: this.depthPreview.id, stage: this.depthPreview.stage },
      torque: { override: this.torqueOverride ?? null, tracking: info.state?.tracking ?? null, defaultOutput: this.behavior.torqueOutput },
      machine: {
        connected: info.connected,
        inControl: info.inControl,
        authError: info.authError,
        engine: parked ? 'ready' : info.state?.engine ?? null,
        pattern: info.state ? this.machine.patternName(info.state.pattern) : null,
        homing: info.status?.homing ?? null,
        motor: info.status?.motor ?? null,
        fault: info.status?.fault ?? null,
        minPosition: range?.minPosition ?? null,
        maxPosition: range?.maxPosition ?? null,
        speed: info.state?.speed ?? null,
        depth: deepest,
        stroke,
        reverseDepth: this.reverseDepth,
      },
      current: this.current && {
        control: Boolean(this.current.grant),
        connected: this.current.grant ? this.remote.connected(this.current.grant) : null,
        name: this.current.item.name,
        user: this.current.user,
        site: this.current.site,
        remaining: Math.max(0, Math.ceil(this.current.remainingMs / 1000)),
        total: Math.round(this.current.totalMs / 1000),
      },
      queue: this.queue.map((a, i) => ({ id: a.id, startsIn: this.startsIn(i), name: a.item.name, control: Boolean(a.grant), user: a.user, site: a.site, seconds: Math.ceil(a.remainingMs / 1000) })),
      controls: this.remote.list(),
      viewer: this.remote.features(),
      goal,
      totalPoints: this.totalPoints,
      recentTips: this.recentTips,
      showSince: this.showSince,
      attachments: { version: this.attachmentsVersion, selected: this.attachment?.id ?? '' },
      tipMenu: this.tipMenu.map((i) => ({ name: i.name, min: i.min, max: i.max, seconds: i.steps ? i.steps.reduce((sum, step) => sum + stepSeconds(step), 0) : i.seconds })),
      limits: this.limits,
      behavior: this.behavior,
      overlay: this.overlay,
      overlayTokenValues: Object.fromEntries(PAGE_SITES.map((site) => [site, this.tokenValue(site)])),
    };
  }

  currentGoal() {
    let before = 0;
    for (let i = 0; i < this.goals.length; i++) {
      const goal = this.goals[i];
      if (this.totalPoints < before + goal.tokens) {
        return { name: goal.name, index: i, count: this.goals.length, progress: this.totalPoints - before, target: goal.tokens };
      }
      before += goal.tokens;
    }
    return this.goals.length
      ? { name: 'All goals reached', index: this.goals.length, count: this.goals.length, progress: 1, target: 1, done: true }
      : null;
  }
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, Number(value)));
}

function round3(v) {
  return Math.round(v * 1000) / 1000;
}

function round(values) {
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Math.round(v * 1000) / 1000]));
}
