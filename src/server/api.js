// The control API and the live event stream, without a transport. The Node web
// server (http.js) serves them over HTTP and Server-Sent Events; the browser
// extension passes the same requests and events between its pages.

import { motionRange, orientDepth } from '../ossm/link.js';
import { shownAttachment } from '../../public/overlay-layout.js';

const MOTION_INTERVAL_MS = 33; // ~30 fps for the overlay's stroke bar
/** A firmware update image is about 1.6 MB; the machine's slots hold 1.9 MB */
export const MAX_FIRMWARE = 4 * 1024 * 1024;

export function motionData(motion, range, reversed) {
  const railPosition = range ? (motion.position - range.minPosition) / (range.maxPosition - range.minPosition) : 0;
  return {
    position: range ? orientDepth(railPosition, reversed) : 0,
    positionMm: motion.position,
    targetMm: motion.target,
    velocityMmS: motion.velocity,
    phase: motion.phase,
  };
}

/**
 * Calls `broadcast(event, data)` for everything the pages show live: snapshot,
 * tip, firmware, log, motion and ping. `initial()` lists the events a page that
 * just connected needs.
 */
export function createEventHub(app, broadcast) {
  const { engine, link, firmware } = app;
  const snapshot = () => {
    const toys = app.toyStatus?.();
    return {
      ...engine.snapshot(), sources: app.sourcesStatus?.() ?? [],
      toys: toys && { route: toys.route, ready: toys.canPlay ?? toys.ready },
      obs: app.obsStatus?.(), showsVersion: app.showsVersion?.(), layoutsVersion: app.layouts?.().version,
    };
  };
  let lastMotion = null;
  let lastMotionSent = 0;

  // What only the overlay needs: the toys, and the pictures its elements show
  const sent = { toys: '[]', attachment: 'null', pictures: '[]' };
  const overlayData = () => {
    const elements = engine.overlay?.elements ?? [];
    const shown = engine.attachment && elements.some(({ type, attachment }) => type === 'machine' && attachment);
    return {
      toys: app.toyLevels?.() ?? [],
      attachment: shown ? shownAttachment(engine.attachment) : null,
      pictures: Object.fromEntries((engine.overlayPictures ?? []).filter(({ id }) => elements.some(({ picture }) => picture === id)).map(({ id, image }) => [id, image])),
    };
  };
  const sendOverlayData = () => {
    for (const [event, data] of Object.entries(overlayData())) {
      // A picture never changes, so its id is enough and quick to compare
      const text = JSON.stringify(event === 'pictures' ? Object.keys(data) : data);
      if (sent[event] === text) continue;
      sent[event] = text;
      broadcast(event, data);
    }
  };
  engine.on('toy-levels', sendOverlayData);
  engine.on('change', sendOverlayData);

  let pending = false;
  const sendSnapshot = () => {
    if (pending) return;
    pending = true;
    setTimeout(() => {
      pending = false;
      broadcast('snapshot', snapshot());
    }, 100);
  };
  engine.on('change', sendSnapshot);
  link.on('change', sendSnapshot);
  engine.on('tip', (tip) => broadcast('tip', tip));
  engine.on('obs-scene', (scene) => broadcast('obs-scene', scene));
  engine.on('webcam', (image) => broadcast('webcam', { image }));
  let firmwarePending = false;
  firmware?.on('change', () => {
    if (firmwarePending) return;
    firmwarePending = true;
    setTimeout(() => {
      firmwarePending = false;
      broadcast('firmware', firmware.status());
    }, 100);
  });
  const log = (level, message) => broadcast('log', { level, message, at: Date.now() });
  engine.on('log', log);
  link.on('log', log);
  firmware?.on('log', log);

  link.on('motion', (m) => {
    lastMotion = m;
    const now = Date.now();
    if (now - lastMotionSent < MOTION_INTERVAL_MS) return;
    lastMotionSent = now;
    broadcast('motion', motionData(m, motionRange(link.info), engine.reverseDepth));
  });
  link.on('disconnected', () => { lastMotion = null; });
  // Keep-alive for proxies and to notice closed connections
  const ping = setInterval(() => broadcast('ping', Date.now()), 15000);
  ping.unref?.();

  return {
    log,
    initial() {
      const events = [['snapshot', snapshot()], ...Object.entries(overlayData())];
      if (lastMotion && link.info.status?.homing === 'homed') {
        events.push(['motion', motionData(lastMotion, motionRange(link.info), engine.reverseDepth)]);
      }
      return events;
    },
  };
}

/**
 * Handles one API request: `path` after /api (e.g. '/pause'), `body` the parsed
 * JSON, or the bytes for /firmware/upload. Resolves with { status, body }.
 * The caller checks the access token first.
 */
export function createApi({ app, tunnel }) {
  const { engine, firmware } = app;
  const actions = {
    torque: (body) => {
      if (!engine.hold) return 'Pause before changing the torque override';
      if (!['inherit', 'on', 'off'].includes(body?.mode)) return 'Invalid torque mode';
      if (body.mode === 'on' && (!Number.isInteger(body.output) || body.output < 5 || body.output > 100)) return 'Force must be 5–100%';
      engine.torqueOverride = body.mode === 'inherit' ? null : { torqueMode: body.mode, torqueOutput: body.output };
      engine.emit('change');
      return null;
    },
    pause: () => app.haltPlayback('pause'),
    stop: () => app.haltPlayback('stop'),
    start: () => app.startPlayback('start'),
    resume: () => app.startPlayback('resume'),
    skip: () => engine.skipCurrent(),
    'clear-queue': () => engine.clearQueue(),
    'queue-move': (body) => engine.moveInQueue(body ?? {}),
    'queue-remove': (body) => engine.removeFromQueue(body ?? {}),
    'report-reset': () => { app.newShow(); },
    'reset-goals': () => engine.resetGoals(),
    'depth-preview': (body) => engine.previewDepth(body ?? {}),
    'obs-test': (body) => app.obsTest(body),
    'obs-scene': (body) => app.obsScene(body),
    tip: (body) => app.onTip(body),
    code: (body) => app.onCode(body?.code),
  };
  if (app.viewerLinks) {
    Object.assign(actions, {
      'tunnel-start': () => tunnel?.start() ?? 'Not available here',
      'tunnel-stop': () => tunnel?.stop(),
      'control-approve': (body) => engine.remote.approve(body?.id),
      'control-refuse': (body) => engine.remote.refuse(body?.id),
      'control-revoke': (body) => engine.remote.revoke(body?.id),
      'control-chat': (body) => engine.remote.say(engine.remote.grants.get(body?.id), 'performer', body?.text),
    });
  }

  const ok = (body) => ({ status: 200, body });

  return async function handle({ method, path, body }) {
    if (path === '/tunnel') return ok(tunnel?.status() ?? { running: false, url: '', message: '', local: true });

    // The performer's camera and microphone from the control panel; answers with those of the viewer
    if (path === '/media' && app.viewerLinks) {
      if (method !== 'POST') return { status: 405, body: { error: 'POST only' } };
      return ok(engine.remote.performerMedia(body));
    }

    if (path === '/toys') {
      if (method === 'GET') return ok(app.toyStatus());
      if (method !== 'POST') return { status: 405, body: { error: 'GET or POST' } };
      const error = await app.toyCommand(body);
      return error ? { status: 409, body: { error } } : ok(app.toyStatus());
    }

    // GET: the pictures to choose from; POST { id }: the one on the machine, '' for none
    if (path === '/attachments') {
      if (method === 'GET') return ok(app.attachments());
      if (method !== 'POST') return { status: 405, body: { error: 'GET or POST' } };
      const error = await app.chooseAttachment(body);
      return error ? { status: 409, body: { error } } : ok({ ok: true });
    }

    // GET: the scenes of OBS; POST: the overlay in OBS reports them
    if (path === '/obs') {
      if (method === 'POST') app.obsReport(body);
      return ok(app.obsStatus());
    }

    // GET: the totals of earlier shows; POST { id, name }, { remove: id } or { clear: true }
    if (path === '/shows') {
      const error = method === 'POST' ? app.changeShows(body) : null;
      return error ? { status: 409, body: { error } } : ok({ shows: app.earlierShows() });
    }

    // The comfort limits. POST { maxSpeed: 0.4 } changes them while the machine runs
    if (path === '/limits') {
      const error = method === 'POST' ? await app.changeLimits(body) : null;
      return error ? { status: 409, body: { error } } : ok({ limits: app.limits() });
    }

    // The named panel layouts. POST { layout } adds or replaces one, { remove: id } deletes it
    if (path === '/layouts') {
      const error = method === 'POST' ? await app.changeLayouts(body) : null;
      return error ? { status: 409, body: { error } } : ok(app.layouts());
    }

    // Other programs that get the tips: GET how it goes, POST a test or the actions of Streamer.bot
    if (path === '/forward') return ok({ targets: app.forwardStatus() });
    if (path === '/forward-test' && method === 'POST') {
      const error = await app.forwardTest(body);
      return error ? { status: 409, body: { error } } : ok({ ok: true });
    }
    if (path === '/forward-actions' && method === 'POST') {
      try { return ok({ actions: await app.forwardActions(body) }); } catch { return { status: 409, body: { error: 'Streamer.bot did not answer. Start its HTTP server: Servers/Clients → HTTP Server.' } }; }
    }

    if (path === '/settings') {
      if (method === 'GET') return ok(app.getSettings());
      if (method !== 'POST') return { status: 405, body: { error: 'GET or POST' } };
      const result = await app.saveSettings(body);
      return { status: result.errors.length ? 422 : 200, body: result };
    }

    // Cleans settings from a backup the way saving does, without saving them
    if (path === '/settings/check' && method === 'POST') {
      return ok(app.checkSettings(body));
    }

    // The overview of the show; `list`: with every tip, for the CSV
    if (path === '/report' && method === 'POST') {
      return ok(engine.report({ test: body?.test === true, list: body?.list === true }));
    }

    // GET: the code this app uses and whether it can change it; POST { code }: change it on the OSSM
    if (path === '/machine-code') {
      if (method === 'GET') return ok(app.machineCode());
      if (method !== 'POST') return { status: 405, body: { error: 'GET or POST' } };
      const error = await app.onChangeCode(body?.code);
      return error ? { status: 409, body: { error, ...app.machineCode() } } : ok({ ok: true, ...app.machineCode() });
    }

    if (path.startsWith('/firmware') && firmware) return firmwareApi(method, path.slice('/firmware'.length), body, firmware);

    if (method !== 'POST') return { status: 405, body: { error: 'POST only' } };
    const action = actions[path.slice(1)];
    if (!action) return { status: 404, body: { error: 'unknown action' } };
    const error = action(body);
    return error ? { status: 409, body: { error } } : ok({ ok: true });
  };
}

/**
 * GET /api/firmware: what runs and the update's progress
 * POST /api/firmware/check: looks up the latest release
 * POST /api/firmware/install: installs the latest release (runs on, see GET)
 * POST /api/firmware/upload: installs the image in the body (bytes)
 */
async function firmwareApi(method, action, body, firmware) {
  if (action === '' && method === 'GET') return { status: 200, body: firmware.status() };
  if (method !== 'POST') return { status: 405, body: { error: 'POST only' } };
  const started = (promise) => {
    promise.catch(() => {}); // reported in the status
    return { status: 202, body: firmware.status() };
  };
  try {
    if (action === '/check') return { status: 200, body: await firmware.check() };
    if (action === '/install') return started(firmware.installLatest());
    if (action === '/upload') {
      const image = body instanceof Uint8Array ? body : new Uint8Array(body ?? 0);
      if (image.length > MAX_FIRMWARE) throw new Error('The file is too large');
      firmware.checkImage(image);
      return started(firmware.install(image));
    }
    return { status: 404, body: { error: 'unknown action' } };
  } catch (error) {
    return { status: 409, body: { error: error.message, ...firmware.status() } };
  }
}
