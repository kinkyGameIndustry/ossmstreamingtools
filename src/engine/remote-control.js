// Control by a tipper: a tip menu item of type 'control' buys time during
// which one viewer drives the machine from a one-time link.
//
// The viewer never talks to the machine. Their choices are the target of a
// normal queue action, so everything the tip engine enforces still applies:
// comfort limits (and the stricter remote limits here), ramping, the
// performer's pause/stop, the machine's heartbeat.
//
// Lifecycle of a grant:
//   pending  (waiting for the performer's approval, if approval is manual)
//   ready    (approved: in the queue, the link works)
//   active   (its turn and the viewer is connected)
//   done | refused | revoked | expired (link not opened in time) | missed (viewer not there when it was their turn)

import { randomBytes, sameText, toBase64Url } from '../lib/bytes.js';
import { describePatterns } from './pattern-previews.js';
import { formatMessage } from '../../public/messages.js';
import { controlLine } from '../../public/goal-steps.js';
import { attachmentKey, motorLook, shownAttachment } from '../../public/overlay-layout.js';
import { TOY_PATTERNS, toyPatternLevel } from '../../public/toy-patterns.js';

export const DEFAULT_REMOTE = {
  /** 'manual': the performer approves each control tip; 'auto': links are made right away */
  approval: 'manual',
  /** Speed is always adjustable. 'patterns-sliders' also enables depth and stroke. */
  allow: 'patterns',
  manual: false,
  /** Off: the OSSM keeps the starting speed below */
  speedSlider: true,
  /** Patterns the viewer can pick (names); empty = all */
  patterns: [],
  /** Rhythms the viewer can pick for toys; empty = all */
  toyPatterns: [],
  /** Stricter than (and always within) the comfort limits */
  maxSpeed: 0.35,
  /** The whole movement stays between these two */
  minDepth: 0,
  maxDepth: 0.7,
  maxStroke: 0.6,
  /** Used with 'patterns' only, and as the starting values with sliders */
  speed: 0.25,
  depth: 0.5,
  stroke: 0.4,
  /** The performer's camera on the viewer page, in the OBS preview of the settings and in the OBS link */
  webcam: false,
  webcamPreview: true,
  webcamObs: false,
  /** Viewers cam: the performer sees the viewer's camera, in the control panel only */
  viewerCam: false,
  /** Who is heard: 'off' | 'performer' | 'viewer' | 'both' */
  audio: 'off',
  chat: false,
  /** The link must be opened within this time after approval */
  linkValidMinutes: 15,
  /** When it is their turn: how long to wait for the viewer, and how long a viewer may be gone */
  waitSeconds: 60,
  /** Base address when no temporary tunnel is running */
  publicUrl: 'http://127.0.0.1:4849',
};

const FINISHED = ['done', 'refused', 'revoked', 'expired', 'missed'];
const KEEP_FINISHED_MS = 10 * 60 * 1000;
const MAX_INPUTS_PER_SECOND = 10;
const MAX_DRAG_MOVES_PER_SECOND = 30;
const DRAG_LEASE_MS = 850;
const MAX_CHAT = 50;
const PICTURE_MS = 4000; // a camera picture older than this is no longer shown
const SOUND_MS = 2500;

const newMedia = () => ({ frame: null, audio: [] });
const isPicture = (v) => typeof v === 'string' && v.length <= 60_000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(v);
const isSound = (v) => typeof v === 'string' && v.length <= 16_000 && /^[A-Za-z0-9+/]+={0,2}$/.test(v);

const token = (bytes) => toBase64Url(randomBytes(bytes));

export class RemoteControl {
  constructor(engine) {
    this.engine = engine;
    this.grants = new Map(); // id -> grant
    this.media = newMedia(); // the performer's camera and microphone
    this.mediaSeq = 0;
    this.configure({});
  }

  /** `links`: the control links of the tip menu and the goals, as { source, name, item }. */
  configure(settings, links = []) {
    this.settings = { ...DEFAULT_REMOTE, ...(settings ?? {}) };
    this.links = links;
    // A changed limit also applies to links that were already bought
    for (const grant of this.grants.values()) {
      const same = links.filter(({ source, name }) => source === grant.source && name === grant.name);
      if (same.length !== 1) continue;
      const line = controlLine(same[0].item);
      grant.options = same[0].item.viewer ?? null;
      if (line.ossm) grant.maxSpeed = line.ossm.maxSpeed ?? 1;
    }
  }

  /** The settings of one link. */
  optionsOf(grant) {
    return grant?.options ? { ...this.settings, ...grant.options } : this.settings;
  }

  /** A control tip came in. `source`: 'menu' (a tip menu item) or 'goal'. */
  create(item, from, source = 'menu') {
    const now = this.engine.now();
    const line = controlLine(item, item.toyControl ? this.maxValues().speed : 1);
    const { speed, depth, stroke } = this.optionsOf({ options: item.viewer });
    const ossm = this.engine.toyOnly ? null : line.ossm;
    const toys = this.engine.toysEnabled ? line.toys : [];
    if (!ossm && !toys.length) return null; // none of its devices is switched on
    const grant = {
      id: token(6),
      token: token(18), // the link (144 bits)
      secret: null, // the device that opened the link first
      toyControl: !ossm, // toys only
      source,
      options: item.viewer ?? null,
      maxSpeed: ossm?.maxSpeed ?? 1,
      torqueMode: ossm?.torqueMode, torqueOutput: ossm?.torqueOutput,
      toys: toys.map(({ id, name, intensity }) => ({ id, name, max: intensity, level: 0, pattern: null })),
      chat: [],
      chatTimes: [],
      mediaTimes: [],
      media: newMedia(),
      user: from.user,
      site: from.site,
      name: item.name,
      scene: item.scene?.name && item.scene.at !== 'tip' ? item.scene : null, // for OBS, when the turn starts
      seconds: item.seconds ?? 180,
      mode: item.mode ?? 'queue',
      status: 'pending',
      createdAt: now,
      approvedAt: null,
      lastSeen: 0,
      connections: 0,
      waitedMs: 0,
      input: { pattern: null, speed, depth, stroke },
      manualMode: false,
      drag: null,
      inputTimes: [],
    };
    this.grants.set(grant.id, grant);
    this.engine.emit('log', 'info', formatMessage('{user} bought {seconds}s of control', { user: grant.user, seconds: grant.seconds }));
    if (this.settings.approval === 'auto') this.approve(grant.id);
    this.engine.emit('change');
    return grant;
  }

  approve(id) {
    const grant = this.grants.get(id);
    if (!grant || grant.status !== 'pending') return 'Cannot be approved (anymore)';
    grant.status = 'ready';
    grant.approvedAt = this.engine.now();
    this.engine.enqueueControl(grant);
    this.engine.emit('log', 'info', formatMessage('control for {user} approved', { user: grant.user }));
    this.engine.emit('change');
    return null;
  }

  refuse(id) {
    const grant = this.grants.get(id);
    if (!grant || grant.status !== 'pending') return 'Cannot be refused (anymore)';
    this.finish(grant, 'refused');
    return null;
  }

  /** The performer takes control back (or cancels a link that was not used yet). */
  revoke(id) {
    const grant = this.grants.get(id);
    if (!grant || FINISHED.includes(grant.status)) return 'Not active (anymore)';
    this.finish(grant, 'revoked');
    return null;
  }

  finish(grant, status) {
    if (FINISHED.includes(grant.status)) return;
    this.endDrag(grant);
    grant.status = status;
    grant.endedAt = this.engine.now();
    this.engine.removeControl(grant);
    const text = {
      done: 'control {user}: finished',
      refused: 'control {user}: refused',
      revoked: 'control {user}: taken back',
      expired: 'control {user}: link expired',
      missed: 'control {user}: controller not present',
    }[status];
    this.engine.emit('log', status === 'done' ? 'info' : 'warn', formatMessage(text, { user: grant.user }));
    this.engine.emit('change');
  }

  link(grant) {
    const base = this.settings.publicUrl === DEFAULT_REMOTE.publicUrl && this.helperPort
      ? `http://127.0.0.1:${this.helperPort}` : this.settings.publicUrl;
    return `${(this.tunnelUrl || base).replace(/\/+$/, '')}/c/${grant.token}`;
  }

  // ---- Called by the engine ------------------------------------------------

  /** Expire links nobody opened, forget old grants. */
  tick() {
    const now = this.engine.now();
    for (const grant of this.grants.values()) {
      if (grant.status === 'ready' && !grant.secret && now - grant.approvedAt > this.settings.linkValidMinutes * 60000) {
        this.finish(grant, 'expired');
      }
      if (grant.drag && (now >= grant.drag.expires || !this.manualAvailable(grant))) this.endDrag(grant);
      if (FINISHED.includes(grant.status) && now - grant.endedAt > KEEP_FINISHED_MS) this.grants.delete(grant.id);
    }
  }

  connected(grant) {
    return grant.connections > 0;
  }

  /** The target for the machine while this grant's action runs, or null to wait. */
  target(grant) {
    if (!this.connected(grant)) return null;
    const s = this.optionsOf(grant);
    const max = this.maxValues(grant);
    const minDepth = Math.max(this.engine.limits.minDepth, max.from);
    if (max.depth < minDepth) return null;
    const sliders = s.allow === 'patterns-sliders';
    const speed = this.speedFor(grant, max.speed);
    if (grant.manualMode) {
      if (!this.manualAvailable(grant) || !Number.isFinite(grant.drag?.position)) return null;
      const { from, to } = this.manualRange(grant);
      // The mouse sets the pace: follow at the highest allowed speed (viewer
      // limit and comfort limit), not at the viewer's speed slider
      return {
        name: grant.name, pattern: 'Simple Stroke', manual: true, speed: max.speed,
        depth: from + grant.drag.position * (to - from), stroke: 0, sensation: 0,
        // The allowed range: firmware with its own manual mode keeps moves
        // within depth and stroke, so they are set to it
        range: { from, to },
      };
    }
    const allowed = this.allowedPatterns(grant);
    const pattern = allowed.includes(grant.input.pattern) ? grant.input.pattern : allowed[0];
    if (!pattern) return null;
    const depth = Math.max(minDepth, Math.min(sliders ? grant.input.depth : s.depth, max.depth));
    return {
      name: grant.name,
      pattern,
      speed,
      depth,
      stroke: Math.min(sliders ? grant.input.stroke : s.stroke, max.stroke, depth - max.from),
      sensation: 0,
    };
  }

  maxValues(grant) {
    const { limits } = this.engine;
    const s = this.optionsOf(grant);
    return {
      speed: Math.min(s.maxSpeed, limits.maxSpeed, grant?.maxSpeed ?? 1),
      from: s.minDepth,
      depth: Math.min(s.maxDepth, limits.maxDepth),
      stroke: Math.min(s.maxStroke, limits.maxStroke),
    };
  }

  speedFor(grant, maximum) {
    const { speedSlider, speed: fixed } = this.optionsOf(grant);
    const speed = speedSlider ? grant.input.speed : fixed;
    return Math.min(speed, maximum);
  }

  manualRange(grant) {
    const max = this.maxValues(grant);
    return { from: Math.max(this.engine.limits.minDepth, max.from, max.depth - max.stroke), to: max.depth };
  }

  manualAvailable(grant) {
    const { from, to } = this.manualRange(grant);
    return this.optionsOf(grant).manual === true && to > from && this.engine.machine.patternIndex('Simple Stroke') !== null;
  }

  endDrag(grant) {
    if (!grant.drag) return;
    grant.drag = null;
    // The firmware's own manual mode holds the last position; the pattern
    // route has to pause, or Simple Stroke would carry on.
    if (this.engine.current?.grant === grant && !this.engine.nativeManual()) this.engine.pauseViewerMotion();
    this.engine.emit('change');
  }

  allowedPatterns(grant) {
    const all = this.engine.machine.info.hello?.patterns?.map((p) => p.name).filter((n) => n !== 'None' && n !== 'Torque') ?? [];
    const chosen = this.optionsOf(grant).patterns ?? [];
    return chosen.length ? all.filter((n) => chosen.includes(n)) : all;
  }

  allowedToyPatterns(grant) {
    const { toyPatterns = [] } = this.optionsOf(grant);
    const all = Object.keys(TOY_PATTERNS);
    return toyPatterns.length ? all.filter((name) => toyPatterns.includes(name)) : all;
  }

  toysActive(grant) {
    return grant.toys.some(({ level }) => level > 0);
  }

  /** What the viewer's toys do now. `seconds`: how long the turn has run. */
  toyOutputs(grant, seconds) {
    const allowed = this.allowedToyPatterns(grant);
    return grant.toys.map(({ id, name, max, level, pattern }) => {
      const rhythm = toyPatternLevel(allowed.includes(pattern) ? pattern : allowed[0], seconds);
      // Steps of 2%: no flood of tiny changes to the toy
      return { id, name, intensity: Math.round(50 * level * max * rhythm) / 50 };
    });
  }

  // ---- Camera, sound and chat -----------------------------------------------

  /** What at least one link offers, for the panel and the overlay. */
  features() {
    const open = [...this.grants.values()].filter(({ status }) => !FINISHED.includes(status));
    const offers = [...this.links.map(({ item }) => this.optionsOf({ options: item.viewer })), ...open.map((grant) => this.optionsOf(grant))];
    if (!offers.length) offers.push(this.settings);
    const any = (key) => offers.some((options) => options[key]);
    const speaks = (side) => offers.some((options) => this.hears(side, options));
    const { webcamPreview, webcamObs } = this.settings;
    return {
      webcam: any('webcam'), webcamPreview, webcamObs, viewerCam: any('viewerCam'), chat: any('chat'),
      audio: speaks('performer') ? (speaks('viewer') ? 'both' : 'performer') : speaks('viewer') ? 'viewer' : 'off',
    };
  }

  /** Camera and sound only pass during a turn that runs: PAUSE and STOP cut them off too. */
  live(grant) {
    return Boolean(grant) && this.engine.current?.grant === grant && !this.engine.hold && this.connected(grant);
  }

  hears(side, { audio }) {
    return [side, 'both'].includes(audio);
  }

  keepMedia(media, { frame, audio }, { camera, sound }) {
    const at = this.engine.now();
    if (frame === null || !camera) media.frame = null;
    else if (isPicture(frame)) media.frame = { seq: ++this.mediaSeq, at, data: frame };
    if (sound && isSound(audio)) media.audio.push({ seq: ++this.mediaSeq, at, data: audio });
    media.audio = media.audio.filter((chunk) => at - chunk.at < SOUND_MS);
  }

  newMedia(media, since, { camera, sound }) {
    const now = this.engine.now();
    const after = Number(since) || 0;
    const frame = camera && media.frame && now - media.frame.at < PICTURE_MS ? media.frame : null;
    return {
      live: true,
      seq: this.mediaSeq,
      ...(!frame ? { frame: null } : frame.seq > after ? { frame: frame.data } : {}),
      // Someone who just turned on the sound starts with the newest
      audio: sound ? media.audio.filter((chunk) => chunk.seq > after && now - chunk.at < SOUND_MS)
        .slice(after ? 0 : -1).map(({ data }) => data) : [],
    };
  }

  /** The viewer page sends its camera and sound and gets the performer's. */
  viewerMedia(grant, body) {
    const now = this.engine.now();
    grant.mediaTimes = grant.mediaTimes.filter((t) => now - t < 1000);
    if (!this.live(grant) || grant.mediaTimes.length >= 15) {
      if (!this.live(grant)) grant.media = newMedia();
      return { live: false, frame: null, audio: [] };
    }
    grant.mediaTimes.push(now);
    const options = this.optionsOf(grant);
    this.keepMedia(grant.media, body, { camera: options.viewerCam, sound: this.hears('viewer', options) });
    return this.newMedia(this.media, body.since, { camera: options.webcam, sound: this.hears('performer', options) });
  }

  /** The control panel sends the performer's camera and sound and gets those of the viewer in control. */
  performerMedia(body) {
    const features = this.features();
    const before = this.media.frame;
    this.keepMedia(this.media, body ?? {}, { camera: features.webcam, sound: this.hears('performer', features) });
    if (this.media.frame !== before && (features.webcamPreview || features.webcamObs)) this.engine.emit('webcam', this.media.frame?.data ?? null);
    const grant = this.engine.current?.grant;
    if (!this.live(grant)) return { live: false, frame: null, audio: [] };
    const options = this.optionsOf(grant);
    return this.newMedia(grant.media, body?.since, { camera: options.viewerCam, sound: this.hears('viewer', options) });
  }

  /** Adds a message from 'viewer' or 'performer'. Returns an error text or null. */
  say(grant, from, message) {
    if (!grant || !['ready', 'active'].includes(grant.status)) return 'This chat has ended';
    if (!this.optionsOf(grant).chat) return 'The chat is off';
    const text = typeof message === 'string' ? message.trim().slice(0, 300) : '';
    if (!text) return 'Type a message first';
    const now = this.engine.now();
    if (from === 'viewer') {
      grant.chatTimes = grant.chatTimes.filter((t) => now - t < 10_000);
      if (grant.chatTimes.length >= 6) return 'Too many messages. Wait a moment.';
      grant.chatTimes.push(now);
    }
    grant.chat.push({ n: (grant.chat.at(-1)?.n ?? 0) + 1, from, text });
    grant.chat = grant.chat.slice(-MAX_CHAT);
    this.engine.emit('change');
    return null;
  }

  /** The routes of the viewer page that work the same directly and through the helper. Null: not one of these. */
  handle(grant, route, body) {
    if (route === 'attachment') return { status: 200, body: this.attachment() };
    if (route === 'media') return { status: 200, body: this.viewerMedia(grant, body) };
    if (route === 'chat') {
      const problem = body.text === undefined ? null : this.say(grant, 'viewer', body.text);
      return problem ? { status: 409, body: { error: problem } }
        : { status: 200, body: { messages: this.optionsOf(grant).chat ? grant.chat : [] } };
    }
    return null;
  }

  // ---- Called by the public control server -----------------------------------

  byToken(tokenValue) {
    const given = String(tokenValue ?? '');
    for (const grant of this.grants.values()) {
      if (sameText(given, grant.token)) return grant;
    }
    return null;
  }

  /** Whether `secret` is the device that holds this grant. */
  owns(grant, secret) {
    if (!grant.secret || typeof secret !== 'string') return false;
    return sameText(secret, grant.secret);
  }

  /**
   * Open the link. The first device gets a secret; only it can use the link
   * afterwards (also after a reload). Returns { secret } or { error, status }.
   */
  claim(grant, secret) {
    if (!grant || grant.status === 'pending' || grant.status === 'refused') return { error: 'This link does not exist', status: 404 };
    if (FINISHED.includes(grant.status)) return { error: 'This link is no longer valid', status: 410 };
    if (grant.secret) {
      if (this.owns(grant, secret)) return { secret: grant.secret };
      return { error: 'This link has already been opened on another device', status: 409 };
    }
    grant.secret = token(18);
    this.engine.emit('log', 'info', formatMessage('{user} opened the control link', { user: grant.user }));
    this.engine.emit('change');
    return { secret: grant.secret };
  }

  /** A viewer page connected (true) or went away (false). */
  presence(grant, here) {
    grant.connections = Math.max(0, grant.connections + (here ? 1 : -1));
    if (!this.connected(grant)) {
      this.endDrag(grant);
      for (const toy of grant.toys) toy.level = 0;
      grant.media = newMedia();
    }
    grant.lastSeen = this.engine.now();
    this.engine.emit('change');
  }

  /** The viewer's choices. Returns an error text or null. */
  input(grant, data) {
    if (!['ready', 'active'].includes(grant.status)) return "You don't have control (yet)";
    const current = this.engine.current?.grant === grant;
    if (grant.toyControl && (data?.drag || data?.pattern || data?.mode)) return 'Only the toys are available';
    const drag = data?.drag;
    if (drag?.action === 'stop') {
      if (grant.drag?.id === drag.id) this.endDrag(grant);
      return null;
    }
    if (current && this.engine.hold) return 'Only the performer can resume';
    const now = this.engine.now();
    if (drag?.action === 'move') {
      // Live positions have their own, higher budget so sliders stay usable
      grant.dragTimes = (grant.dragTimes ?? []).filter((t) => now - t < 1000);
      if (grant.dragTimes.length >= MAX_DRAG_MOVES_PER_SECOND) return null;
      grant.dragTimes.push(now);
      return this.dragInput(grant, drag);
    }
    grant.inputTimes = grant.inputTimes.filter((t) => now - t < 1000);
    if (grant.inputTimes.length >= MAX_INPUTS_PER_SECOND) return null; // silently drop floods
    grant.inputTimes.push(now);
    if (drag) return this.dragInput(grant, drag);
    // The 'Mouse control' option: stop the pattern, wait for dragging
    if (data?.mode === 'manual') {
      if (!this.manualAvailable(grant)) return 'Mouse control is not available';
      this.endDrag(grant);
      grant.manualMode = true;
      this.engine.emit('change');
      return null;
    }
    for (const [index, toy] of grant.toys.entries()) {
      const wish = data?.toys?.[index];
      if (Number.isFinite(wish?.level)) toy.level = Math.min(1, Math.max(0, wish.level));
      if (this.allowedToyPatterns(grant).includes(wish?.pattern)) toy.pattern = wish.pattern;
    }
    if (typeof data?.pattern === 'string') {
      if (!this.allowedPatterns(grant).includes(data.pattern)) return 'This pattern is not allowed';
      this.endDrag(grant);
      grant.manualMode = false;
      grant.input.pattern = data.pattern;
    }
    {
      const keys = grant.toyControl ? [] : this.optionsOf(grant).allow === 'patterns-sliders' ? ['speed', 'depth', 'stroke'] : ['speed'];
      for (const key of keys) {
        const v = Number(data?.[key]);
        if (Number.isFinite(v)) grant.input[key] = Math.min(1, Math.max(0, v));
      }
    }
    this.engine.emit('change');
    return null;
  }

  dragInput(grant, { action, id, position, seq }) {
    const { engine } = this;
    const info = engine.machine.info;
    if (engine.current?.grant !== grant || !this.connected(grant) || engine.hold
        || !info.connected || !info.inControl || info.status?.fault || !this.manualAvailable(grant)) {
      return 'Mouse control is not available right now';
    }
    if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id)) return 'Invalid mouse control';
    if (action === 'start') {
      if (grant.drag) return 'Mouse control is already active';
      // 'move' stops a pattern by itself; the pattern route pauses first
      if (!engine.nativeManual()) engine.pauseViewerMotion();
      engine.sentMove = null;
      engine.sentRange = null;
      grant.manualMode = true;
      grant.drag = { id, position: null, expires: engine.now() + DRAG_LEASE_MS };
    } else {
      if (action !== 'move' || grant.drag?.id !== id || engine.now() >= grant.drag.expires) return 'Mouse control has stopped';
      if (!Number.isFinite(position)) return 'Invalid position';
      // Several moves can be in flight; an older one arriving late must not win
      if (Number.isSafeInteger(seq)) {
        if (seq <= (grant.drag.seq ?? -1)) return null;
        grant.drag.seq = seq;
      }
      grant.drag.position = Math.min(1, Math.max(0, position));
      grant.drag.expires = engine.now() + DRAG_LEASE_MS;
      engine.manualMoved(grant);
    }
    engine.emit('change');
    return null;
  }

  /** The picture on the machine. Not part of the view: the page asks for it when its key changes. */
  attachment() {
    return { attachment: shownAttachment(this.engine.attachment) };
  }

  /** What the viewer's page shows. */
  view(grant) {
    const engine = this.engine;
    const s = this.optionsOf(grant);
    const current = engine.current?.grant === grant ? engine.current : null;
    const position = engine.queue.findIndex((a) => a.grant === grant);
    const action = current ?? engine.queue[position];
    let state = grant.status;
    if (grant.status === 'ready' && !current) state = 'waiting';
    if (current && engine.hold) state = 'paused';
    const patterns = grant.toyControl ? [] : this.allowedPatterns(grant);
    const max = this.maxValues(grant);
    const toyPatterns = this.allowedToyPatterns(grant);
    return {
      state, // waiting | active | paused | ready | done | revoked | expired | missed
      name: grant.name,
      user: grant.user,
      seconds: grant.seconds,
      remaining: action ? Math.max(0, Math.ceil(action.remainingMs / 1000)) : grant.seconds,
      ahead: position >= 0 ? position + (engine.current ? 1 : 0) : 0,
      // About how long until their turn, and whether everything waits for the performer
      startsIn: position >= 0 ? engine.startsIn(position) : 0,
      held: Boolean(engine.hold),
      waitLeft: current && !this.connected(grant) ? Math.max(0, Math.ceil((s.waitSeconds * 1000 - grant.waitedMs) / 1000)) : null,
      toyControl: grant.toyControl,
      attachment: attachmentKey(engine.attachment),
      motor: motorLook(engine.overlay),
      allow: grant.toyControl ? 'toy' : s.allow,
      speedSlider: s.speedSlider,
      // By position in the list: the ids of the toys stay here
      toys: grant.toys.map(({ name, level, pattern }) => ({ name, level, pattern: toyPatterns.includes(pattern) ? pattern : toyPatterns[0] })),
      toyPatterns,
      media: { webcam: s.webcam, viewerCam: s.viewerCam, audio: s.audio },
      chat: s.chat ? grant.chat.at(-1)?.n ?? 0 : null,
      patterns,
      patternDetails: describePatterns(engine.machine.info.hello?.patterns)
        .filter((p) => patterns.includes(p.name)),
      input: grant.input,
      max,
      manual: !grant.toyControl && this.manualAvailable(grant) ? { ...this.manualRange(grant), selected: grant.manualMode } : null,
      // Mouse control always follows at the highest allowed speed
      speed: grant.manualMode && this.manualAvailable(grant) ? max.speed : this.speedFor(grant, max.speed),
    };
  }

  /** For the performer's panel (local only: includes the links). */
  list() {
    const { current, queue } = this.engine;
    return [...this.grants.values()]
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 12)
      .map((g) => {
        const action = current?.grant === g ? current : queue.find((a) => a.grant === g);
        return {
          id: g.id, user: g.user, site: g.site, name: g.name, seconds: g.seconds, status: g.status,
          link: ['ready', 'active'].includes(g.status) ? this.link(g) : null,
          opened: Boolean(g.secret), connected: this.connected(g),
          remaining: action ? Math.max(0, Math.ceil(action.remainingMs / 1000)) : null,
          chat: g.chat,
          offers: Object.fromEntries(['webcam', 'viewerCam', 'audio', 'chat'].map((key) => [key, this.optionsOf(g)[key]])),
        };
      });
  }
}
