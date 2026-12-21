// The app without its surroundings: OSSM link, tip engine, firmware updates,
// the Chaturbate Events API and everything the control API needs. Runs in Node
// (src/main.js, with a local web server) and in the browser extension
// (extension/host/worker.js), so both behave exactly the same.

import { ToyOutput } from './toys/output.js';
import { OssmLink } from './ossm/link.js';
import { FirmwareUpdater } from './ossm/firmware.js';
import { TipEngine } from './engine/engine.js';
import { SceneSwitcher } from './engine/scene-switcher.js';
import { ShowHistory } from './engine/show-history.js';
import { cleanForward, TipForwarder, validateForwards } from './engine/tip-forwarder.js';
import { describePatterns } from './engine/pattern-previews.js';
import { ChaturbateSource } from './sources/chaturbate.js';
import { applyConnection, editableSettings, limitsFrom, validateSettings, DEFAULT_SITE_TOKEN_VALUES, DEFAULT_TOYS, PAGE_SITES } from './settings.js';
import { formatMessage } from '../public/messages.js';
import { shownAttachment } from '../public/overlay-layout.js';
import { cleanLayouts, MAX_LAYOUTS } from '../public/panel-layout.js';

const TICK_MS = 100;
/** A tab that reads a site's chat counts as gone when it has not reported for this long. */
const PAGE_STALE_MS = 20000;

/** The machine's reasons for not changing the code (web-telemetry `code` message). */
export function codeRefusal(reason) {
  const texts = {
    invalid: 'the control code is 6 digits',
    moving: 'Stop the machine first: the code can not be changed while it moves',
    fixed: 'This OSSM was built with a fixed code, which can not be changed',
    store_failed: 'The OSSM could not store the code',
    unavailable: 'This firmware can not change the code (2.2.0 or newer can)',
    timeout: 'The OSSM did not answer',
    'not in control': 'No control over the machine (control code?)',
  };
  return formatMessage(texts[reason] ?? 'The OSSM refused the code ({reason})', { reason });
}

/**
 * `config` is the whole configuration (changed in place), `saveConfig()` stores
 * it, `log(level, message)` reports, `upload` sends firmware to the machine.
 * `shows` is what `saveShows(data)` stored before: the current show and the totals of earlier ones.
 * `features.viewerLinks` is false when viewer links are disabled.
 */
export function createApp({ config, saveConfig, log, upload, shows = null, saveShows, features = {} }) {
  const viewerLinks = features.viewerLinks !== false;
  if (!viewerLinks) {
    config.tipMenu = (config.tipMenu ?? []).filter((item) => item.type !== 'control');
    config.goals = (config.goals ?? []).filter((goal) => !goal.control);
  }

  const link = new OssmLink(config.ossm ?? {});
  const engine = new TipEngine(config, link);
  const firmware = new FirmwareUpdater({ link, engine, upload });

  link.on('log', log);
  engine.on('log', log);
  firmware.on('log', log);
  // The app's own messages go through the engine, so the panel shows them too
  const say = (level, message) => engine.emit('log', level, message);
  const toys = new ToyOutput((message) => {
    say('warn', message);
    if (!engine.hold) engine.pause();
  }, () => engine.emit('change'));
  // Scenes in OBS: the overlay there switches them
  const scenes = new SceneSwitcher({
    send: (name) => engine.emit('obs-scene', { name }), log: say, changed: () => engine.emit('change'),
  });
  engine.on('cue', ({ scene }) => { if (scene) scenes.show(scene); });
  const history = new ShowHistory({ engine, saved: shows, save: saveShows, log: say });
  const forwarder = new TipForwarder({ log: say });
  forwarder.configure(config.forwards);
  engine.on('tip', (tip) => forwarder.tip(tip));
  let layoutsVersion = Date.now();
  toys.configure({ ...DEFAULT_TOYS, ...config.toys });
  toys.onLevels = () => engine.emit('toy-levels');
  engine.on('change', () => {
    if (engine.hold && !toys.testTimer) toys.stop();
  });
  link.on('state', (state) => engine.onMachineState(state));
  link.on('status', (status) => engine.onMachineStatus(status));
  link.on('control', (inControl) => engine.onControl(inControl));
  link.on('disconnected', () => engine.onDisconnected());

  let sources = [];
  const startSources = () => {
    for (const source of sources) source.stop();
    sources = [];
    const api = config.sources?.chaturbate;
    if (api?.enabled && api.url) sources.push(new ChaturbateSource(api));
    for (const source of sources) {
      source.on('log', (level, message) => {
        say(level, message);
        engine.emit('change'); // its connection state changed
      });
      source.on('tip', (tip) => addTip({ ...tip, via: 'api' }));
      source.start();
    }
  };

  /** Whether the Events API delivers this site's tips, so the page must not count them again. */
  const apiCovers = (site) => site === 'chaturbate' && sources.some((s) => s instanceof ChaturbateSource);

  // Tips per site this session (the list in the snapshot only keeps the latest)
  const sessionCounts = new Map();
  function addTip(tip) {
    history.roll();
    const result = engine.addTip(tip);
    if (result.accepted) {
      const count = sessionCounts.get(tip.site) ?? { tips: 0, tokens: 0 };
      count.tips += 1;
      count.tokens += Number(tip.tokens);
      sessionCounts.set(tip.site, count);
    }
    if (result.accepted) say('info', `tip ${tip.site} ${tip.user ?? 'anonymous'} ${tip.tokens} -> ${result.item?.name ?? '(no action)'}`);
    return result;
  }

  // Tabs that read a site's chat (browser extension): site -> { tab, room, chat, seen }.
  // One tab per site counts, so the same tip in two open tabs is counted once.
  const readers = new Map();
  // Tabs of a switched-on site that are not read, and why (shown in the control room)
  const refused = new Map();
  const now = () => Date.now();
  const roomOf = (site) => String(config.sources?.pages?.[site]?.room ?? '').toLowerCase();

  /**
   * A tab of the extension reports what it sees: `room` is the room it is on,
   * `broadcast` whether it is the site's broadcaster page (only the performer
   * can open that, and it may not name the room), `chat` whether it found the chat. Returns whether this tab is the one whose
   * tips count, and why not.
   */
  function pageSeen(tab, report) {
    const site = String(report?.site ?? '');
    if (!PAGE_SITES.includes(site)) return { reading: false, reason: 'site' };
    const page = config.sources?.pages?.[site];
    if (page?.enabled !== true) return { reading: false, reason: 'off' };
    if (apiCovers(site)) return { reading: false, reason: 'api' };
    const ownRoom = report.broadcast === true || (roomOf(site) && String(report.room ?? '').toLowerCase() === roomOf(site));
    const refuse = (reason) => {
      // The tab that read this site went to another room: it no longer reads
      if (readers.get(site)?.tab === tab) {
        readers.delete(site);
        engine.emit('change');
      }
      const before = refused.get(site);
      refused.set(site, { tab, reason, room: String(report.room ?? '').slice(0, 60), path: String(report.path ?? '').slice(0, 80), seen: now() });
      if (!before || before.reason !== reason || before.room !== report.room) engine.emit('change');
      return { reading: false, reason };
    };
    if (!roomOf(site) || !ownRoom) return refuse('room');
    const current = readers.get(site);
    if (current && current.tab !== tab && now() - current.seen < PAGE_STALE_MS) return { reading: false, reason: 'other-tab' };
    if (refused.get(site)?.tab === tab) refused.delete(site);
    const changed = !current || current.tab !== tab || current.chat !== Boolean(report.chat);
    readers.set(site, { tab, room: roomOf(site), chat: Boolean(report.chat), seen: now() });
    if (changed) {
      say('info', formatMessage('{site}: reading tips from the chat of {room}', { site, room: roomOf(site) }));
      engine.emit('change');
    }
    return { reading: true };
  }

  function pageGone(tab) {
    for (const [site, other] of refused) if (other.tab === tab) refused.delete(site);
    for (const [site, reader] of readers) {
      if (reader.tab !== tab) continue;
      readers.delete(site);
      say('warn', formatMessage('{site}: the tab with your room was closed', { site }));
      engine.emit('change');
    }
  }

  /**
   * A tip read from the chat of a cam site page (browser extension). Only for
   * sites switched on in the settings, from the tab that reads that site, and
   * not when the Events API already reports that site.
   */
  function addPageTip(tip, tab) {
    const site = String(tip?.site ?? '');
    const seen = pageSeen(tab, { site, room: tip?.room, broadcast: tip?.broadcast === true, chat: true });
    if (!seen.reading) return { accepted: false, reason: seen.reason };
    const tokens = Number(tip.tokens);
    if (!Number.isInteger(tokens) || tokens <= 0 || tokens > 1_000_000) return { accepted: false, reason: 'tokens' };
    return addTip({
      site,
      via: 'page',
      id: tip.id ? String(tip.id).slice(0, 120) : undefined,
      user: tip.anonymous ? null : String(tip.user ?? '').slice(0, 60) || null,
      anonymous: Boolean(tip.anonymous),
      tokens,
      message: String(tip.message ?? '').slice(0, 300),
    });
  }

  let timer = null;
  let last = 0;
  const tick = () => {
    const now = Date.now();
    // A tab that stopped reporting (closed, or another page): show it in the control room
    for (const reader of readers.values()) {
      if (!reader.stale && now - reader.seen >= PAGE_STALE_MS) {
        reader.stale = true;
        engine.emit('change');
      }
    }
    const enabled = toys.config.route !== 'ossm';
    if (enabled && !engine.hold && !toys.canPlay()) engine.pause();
    engine.tick(Math.min(now - last, 500));
    scenes.tick();
    if (enabled && !engine.hold) {
      const current = engine.current;
      const playing = engine.toyOnly || (engine.toysWithoutMachine() ? engine.machineStill() : !engine.startupHoming && link.info.state?.engine === 'playing'
        && link.info.state.pattern === link.patternIndex(current?.item.pattern));
      if (current?.grant) {
        // The rhythm follows the time of the turn, in steps the toy connection can keep up with
        const step = toys.config.provider === 'xtoys' ? 1000 : 250;
        const seconds = Math.floor((current.totalMs - current.remainingMs) / step) * step / 1000;
        if (engine.runningAction === current && current.grant.toys.length) {
          toys.update(0, current.remainingMs / 1000, { action: current, outputs: engine.remote.toyOutputs(current.grant, seconds) });
        } else toys.stop();
      } else if (playing && current) {
        const level = Math.min(toys.config.maxIntensity, Math.max(0, current.item.toyIntensity ?? current.item.speed ?? 0));
        toys.update(level, current.remainingMs / 1000, { action: current });
      } else toys.stop();
    }
    last = now;
  };

  const app = {
    link,
    engine,
    firmware,
    viewerLinks,
    addTip,
    addPageTip,
    pageSeen,
    pageGone,

    start() {
      last = Date.now();
      timer = setInterval(tick, TICK_MS);
      if (!engine.toyOnly) link.start();
      startSources();
    },

    stop() {
      clearInterval(timer);
      for (const source of sources) source.stop();
      const stopped = Promise.all([toys.shutdown(), history.flush()]);
      link.stopMachine();
      link.stop();
      return stopped;
    },

    /**
     * Every tip source that is switched on, for the control room: the Events
     * API and each site whose chat is read, with its state and the tips it
     * delivered this session. state: 'connected' | 'connecting' | 'error'
     * (Events API), 'reading' | 'no-chat' | 'no-tab' (chat of a site).
     */
    sourcesStatus() {
      const counts = (site) => {
        const tips = engine.recentTips.filter((t) => t.site === site);
        return { tips: sessionCounts.get(site)?.tips ?? 0, tokens: sessionCounts.get(site)?.tokens ?? 0, lastAt: tips[0]?.at ?? null };
      };
      const list = sources.map((s) => ({
        site: 'chaturbate', kind: 'api', room: null, connected: s.connected,
        state: s.connected ? 'connected' : s.error ? 'error' : 'connecting', error: s.error, ...counts('chaturbate'),
      }));
      // Only the browser extension reads the chat of a site
      for (const site of features.pageTips === true ? PAGE_SITES : []) {
        const page = config.sources?.pages?.[site];
        if (page?.enabled !== true || apiCovers(site)) continue;
        const reader = readers.get(site);
        const fresh = reader && now() - reader.seen < PAGE_STALE_MS;
        const other = refused.get(site);
        const wrongRoom = !fresh && other && now() - other.seen < PAGE_STALE_MS;
        list.push({
          site, kind: 'page', room: roomOf(site), connected: Boolean(fresh && reader.chat),
          state: fresh ? (reader.chat ? 'reading' : 'no-chat') : wrongRoom ? 'wrong-room' : 'no-tab',
          // What the open tab shows instead, so the performer sees why it is not read
          seenRoom: wrongRoom ? other.room : null,
          seenPath: wrongRoom ? other.path : null,
          ...counts(site),
        });
      }
      return list;
    },

    // ---- What the control API needs (src/server/api.js) ----

    startPlayback(action) {
      if (toys.config.route !== 'ossm' && !toys.canPlay()) return 'Connect and select a toy in Settings first';
      toys.stop();
      return engine[action]();
    },

    haltPlayback(action) {
      toys.stop();
      return engine[action]();
    },

    /** Which scenes OBS has and whether the overlay may switch them. */
    obsStatus() { return scenes.status(); },
    obsReport(report) { scenes.report(report); },
    /** Try a scene from the settings. */
    obsTest(body) { return scenes.show({ name: String(body?.name ?? ''), seconds: 5 }); },

    /** The performer switches the scene in the panel. */
    obsScene(body) { return scenes.go(String(body?.name ?? '')); },

    /** Ends the show: its totals go to the earlier shows. */
    newShow() { history.startNew(); },
    earlierShows() { return history.shows; },
    showsVersion() { return history.version; },
    changeShows(body) { return history.change(body); },

    /** Panel layouts with a name, the same in every browser. */
    layouts() { return { version: layoutsVersion, layouts: config.panelLayouts ?? [] }; },
    async changeLayouts(body) {
      const list = config.panelLayouts ?? [];
      if (body?.remove !== undefined) config.panelLayouts = list.filter(({ id }) => id !== body.remove);
      else {
        const [layout] = cleanLayouts([body?.layout]);
        if (!layout) return 'This layout cannot be saved';
        const at = list.findIndex(({ id }) => id === layout.id);
        if (at < 0 && list.length >= MAX_LAYOUTS) return `You can keep ${MAX_LAYOUTS} layouts. Delete one first.`;
        config.panelLayouts = at < 0 ? [...list, layout] : list.with(at, layout);
      }
      layoutsVersion += 1;
      await saveConfig();
      engine.emit('change');
      return null;
    },

    forwardStatus() { return forwarder.status(); },
    forwardState() { return forwarder.states; },
    /** Tries a program as it is filled in, also before it is saved. */
    async forwardTest(body) {
      const errors = [];
      const target = cleanForward({ ...body, enabled: true }, config.forwards, errors);
      return errors[0] ?? forwarder.test(target);
    },
    forwardActions(body) { return forwarder.actions(body?.url); },

    limits() { return limitsFrom(config.limits, []); },
    /** One or more comfort limits from the panel. Returns an error text. */
    async changeLimits(body) {
      const before = app.limits();
      const given = Object.entries(body ?? {});
      if (!given.length || given.some(([key, value]) => !Object.hasOwn(before, key) || !Number.isFinite(value))) return 'Unknown limit';
      const errors = [];
      const limits = limitsFrom({ ...before, ...body }, errors);
      if (errors.length) return errors[0].replace('Comfort: ', '');
      config.limits = limits;
      engine.setLimits(limits); // first the machine, then the file
      await saveConfig();
      return null;
    },

    /** The pictures to choose from in the panel. */
    attachments() {
      return {
        selected: config.attachment ?? '',
        items: (config.attachments ?? []).map(({ id, name, ...item }) => ({ id, name, ...shownAttachment(item) })),
      };
    },

    async chooseAttachment(body) {
      const id = String(body?.id ?? '');
      const error = engine.chooseAttachment(id);
      if (error) return error;
      config.attachment = id;
      await saveConfig();
      return null;
    },

    toyLevels() { return toys.levels(); },

    toyStatus() { return { ...toys.status(), route: toys.config.route, canPlay: toys.canPlay() }; },

    async toyCommand(body) {
      if (body?.action === 'stop') {
        toys.stop();
        if (!engine.hold) engine.pause();
        return null;
      }
      if (!engine.hold) return 'Pause OST before setting up or testing a toy';
      try {
        await toys.command(body);
        return ['skip-missing', 'restore'].includes(body.action) ? null : toys.error || null;
      } catch (error) {
        return error.message;
      } finally {
        engine.emit('change');
      }
    },

    onTip(body) {
      // Test tips from the panel
      const tokens = Number(body?.tokens);
      if (!Number.isFinite(tokens) || tokens <= 0) return 'tokens missing';
      addTip({
        site: body.site ?? 'test',
        via: 'test',
        id: body.id,
        user: body.user === undefined ? 'test' : body.user,
        anonymous: Boolean(body.anonymous),
        tokens,
        message: body.message,
      });
      return null;
    },

    /** What saving would make of these settings. */
    checkSettings(input) {
      const { settings, errors } = validateSettings(input);
      return { settings, errors };
    },

    getSettings() {
      return {
        settings: editableSettings(config),
        // Torque is a setting of its own, not a movement to choose
        patterns: link.info.hello?.patterns?.map((p) => p.name).filter((name) => name !== 'Torque') ?? [],
        patternDetails: describePatterns(link.info.hello?.patterns),
        sites: [...PAGE_SITES, 'test'],
        defaultTokenValues: DEFAULT_SITE_TOKEN_VALUES,
        features: { viewerLinks, connection: true, pageTips: features.pageTips === true },
      };
    },

    async saveSettings(body) {
      // Without a choice of its own the page keeps the attachment chosen in the panel meanwhile
      // and the panel layouts, which are only sent after a backup. Comfort limits can be changed in both
      const { settings, connection, errors } = validateSettings({
        ...body, limits: body?.limits ?? config.limits, attachment: body?.attachment ?? config.attachment, panelLayouts: body?.panelLayouts ?? config.panelLayouts,
      });
      const forwards = body?.forwards === undefined ? config.forwards : validateForwards(body.forwards, config.forwards, errors);
      if (!viewerLinks && [...settings.tipMenu, ...settings.goals].some((item) => item.type === 'control' || item.control)) {
        errors.push('Control by tipper is not available here');
      }
      if (connection?.chaturbateApi.enabled && !connection.chaturbateApi.url && !config.sources?.chaturbate?.url) {
        errors.push('Connection: fill in the Events API URL, or switch the Events API off');
      }
      const previousToys = { ...DEFAULT_TOYS, ...config.toys };
      const nextToys = { ...previousToys };
      if (body?.toys) {
        const { route, provider, url, maxIntensity, webhook, clearWebhook } = body.toys;
        if (['ossm', 'toys', 'both'].includes(route)) nextToys.route = route;
        if (['buttplug', 'xtoys'].includes(provider)) nextToys.provider = provider;
        if (typeof url === 'string') nextToys.url = url.trim();
        if (Number.isFinite(maxIntensity)) nextToys.maxIntensity = Math.max(0.01, Math.min(1, maxIntensity));
        if (clearWebhook) delete nextToys.webhook;
        else if (typeof webhook === 'string' && webhook.trim()) nextToys.webhook = webhook.trim();
        if (nextToys.route !== 'ossm' && nextToys.provider === 'buttplug') {
          try {
            const address = new URL(nextToys.url);
            if (!['ws:', 'wss:'].includes(address.protocol) || address.username || address.password || address.hash) throw new Error();
          } catch {
            errors.push('Toys: enter a valid ws:// or wss:// server address');
          }
        }
        const validWebhook = (value) => /^[a-zA-Z0-9_-]{1,128}$/.test(value ?? '');
        if (Array.isArray(body.toys.webhooks)) {
          const saved = new Map((previousToys.webhooks ?? []).map((entry) => [entry.id, entry.webhook]));
          const entries = new Map();
          for (const entry of body.toys.webhooks.slice(0, 24)) {
            const id = entry?.id;
            const name = typeof entry?.name === 'string' ? entry.name.trim().slice(0, 80) : '';
            const secret = (typeof entry?.webhook === 'string' && entry.webhook.trim()) || saved.get(id);
            if (typeof id !== 'string' || id === 'default' || !/^[a-zA-Z0-9_-]{1,64}$/.test(id) || !name || !validWebhook(secret) || entries.has(id)) {
              errors.push('Toys: each XToys connection needs its own name and private webhook ID');
              continue;
            }
            entries.set(id, { id, name, webhook: secret });
          }
          if (entries.size || previousToys.webhooks?.length) nextToys.webhooks = [...entries.values()];
        }
        if (nextToys.route !== 'ossm' && nextToys.provider === 'xtoys') {
          if ((nextToys.webhook && !validWebhook(nextToys.webhook)) || (!nextToys.webhook && !nextToys.webhooks?.length)) {
            errors.push('Toys: enter a valid XToys private webhook ID');
          }
          const ids = [...(nextToys.webhook ? [nextToys.webhook] : []), ...(nextToys.webhooks ?? []).map((entry) => entry.webhook)];
          if (new Set(ids).size !== ids.length) errors.push('Toys: use a different XToys webhook for each toy');
        }
      }
      if (errors.length) return { errors };
      if (JSON.stringify(previousToys) !== JSON.stringify(nextToys)) {
        const routeChanged = previousToys.route !== nextToys.route;
        if (routeChanged) {
          engine.stop();
          if (nextToys.route === 'toys' && engine.current?.grant) {
            engine.remote.finish(engine.current.grant, 'revoked');
          }
        } else engine.pause();
        for (const grant of engine.remote.grants.values()) {
          if (grant.toys.length || nextToys.route === 'toys') engine.remote.revoke(grant.id);
        }
        toys.configure(nextToys);
        config.toys = nextToys;
      }
      if (JSON.stringify(config.panelLayouts ?? []) !== JSON.stringify(settings.panelLayouts)) layoutsVersion += 1;
      Object.assign(config, settings);
      if (forwards) config.forwards = forwards;
      forwarder.configure(config.forwards);
      const changed = applyConnection(config, connection);
      await saveConfig();
      engine.configure(config);
      if (changed.reverseDepth) {
        engine.reverseDepth = config.ossm.reverseDepth === true;
        engine.pause();
      }
      if (engine.toyOnly) {
        if (previousToys.route !== 'toys') link.stop();
      } else if (changed.machine || previousToys.route === 'toys') link.reconfigure(config.ossm);
      if (changed.sources) startSources();
      engine.emit('change');
      say('info', 'settings saved');
      return { errors: [], settings: editableSettings(config) };
    },

    onCode(code) {
      if (!/^\d{6}$/.test(String(code ?? ''))) return 'the control code is 6 digits';
      link.setCode(code);
      // Firmware 2.2.0+ keeps its code across restarts: remember it
      config.ossm = { ...config.ossm, code: String(code) };
      saveConfig().catch((error) => say('error', error.message));
      return null;
    },

    machineCode() {
      return {
        code: link.code,
        inControl: link.info.inControl,
        connected: link.info.connected,
        canChange: link.canChangeCode(),
      };
    },

    async onChangeCode(code) {
      if (!/^\d{6}$/.test(String(code ?? ''))) return 'the control code is 6 digits';
      const answer = await link.changeCode(String(code));
      if (!answer.ok) return codeRefusal(answer.reason);
      config.ossm = { ...config.ossm, code: String(code) };
      await saveConfig();
      say('info', 'control code of the OSSM changed');
      return null;
    },
  };
  return app;
}
