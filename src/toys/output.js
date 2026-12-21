import { ButtplugLink } from './buttplug.js';

const LEASE_SECONDS = 5;
const REFRESH_MS = 3000;

export class ToyOutput {
  constructor(onError, onChanged) {
    this.onError = onError;
    this.buttplug = new ButtplugLink((message) => this.fault(message));
    this.buttplug.onChanged = onChanged;
    this.buttplug.onLostServer = () => {
      if (this.skipServer) return;
      for (const device of this.buttplug.devices.values()) {
        for (const output of device.outputs) {
          if (!this.skipped.has(output.id)) this.lost.set(output.id, device.name);
        }
      }
      if (this.buttplug.selected) this.lost.set('default', this.buttplug.selected.name);
    };
    this.lost = new Map();
    this.skipped = new Map();
    this.buttplug.onRemoved = (device, wasDefault) => {
      if (this.config.route === 'ossm' || this.skipServer) return;
      for (const output of device.outputs) {
        if (!this.skipped.has(output.id)) this.lost.set(output.id, device.name);
      }
      if (wasDefault && !this.skipped.has('default')) this.lost.set('default', device.name);
      if (this.lost.size) this.missing(device.name);
    };
    this.pending = Promise.resolve();
    this.active = new Map();
    this.verified = new Set();
  }

  configure(config) {
    const next = { ...config };
    if (this.config && JSON.stringify(this.config) === JSON.stringify(next)) return;
    const close = this.config?.provider !== next.provider || this.config?.url !== next.url || next.route === 'ossm';
    this.stop();
    this.config = next;
    this.lost.clear();
    this.skipped.clear();
    this.skipServer = false;
    this.error = null;
    this.verified.clear();
    if (close) this.pending = this.pending.then(() => this.buttplug.close());
  }

  webhooks() {
    const { webhook, webhooks = [] } = this.config;
    return [
      ...(webhook ? [{ id: 'xt:default', name: 'Default XToys toy', webhook }] : []),
      ...webhooks.map((entry) => ({ ...entry, id: 'xt:' + entry.id })),
    ];
  }

  // Exclusions are local to this session. A returning output stays excluded
  // until the operator explicitly restores it while paused.
  recovery() {
    if (this.config.provider !== 'buttplug' || this.config.route === 'ossm') return null;
    const link = this.buttplug;
    const available = link.outputs();
    for (const id of this.lost.keys()) {
      if (id === 'default' ? link.selected : available.some(output => output.id === id)) this.lost.delete(id);
    }
    const offline = !link.ready || !link.devices.size || Boolean(this.error);
    const missing = [...new Set(this.lost.values())];
    const remaining = [...link.devices.values()].some(d => d.outputs.some(o => !this.skipped.has(o.id) && !this.lost.has(o.id)));
    const blocked = !this.skipServer && (offline || missing.length > 0 || (this.config.route === 'toys' && !remaining));
    return {
      blocked, missing, offline, needsDefault: this.lost.has('default'),
      skipped: [...new Set(this.skipped.values())], skipServer: this.skipServer,
      canSkip: blocked && (this.config.route === 'both' || (!offline && remaining)),
    };
  }

  canPlay() {
    const recovery = this.recovery();
    return recovery ? !recovery.blocked : this.ready();
  }

  ready() {
    if (this.config.route === 'ossm' || this.error) return false;
    return this.config.provider === 'xtoys' ? this.verified.size > 0
      : this.buttplug.ready && this.buttplug.devices.size > 0;
  }

  status() {
    return {
      ready: this.ready(),
      provider: this.config.provider,
      recovery: this.recovery(),
      active: [...this.active.values()].map(({ target, level }) => ({ index: target.index, id: target.id, level })),
      connected: this.buttplug.ready,
      scanning: this.buttplug.scanning,
      devices: [...this.buttplug.devices.values()].map(device => ({
        ...device, outputs: device.outputs.map(output => ({ ...output, skipped: this.skipped.has(output.id) })),
      })),
      selected: this.buttplug.selected ?? null,
      targets: this.buttplug.outputs().map(({ id, name }) => ({ id, name })),
      webhooks: this.webhooks().map(({ id, name }) => ({ id, name, tested: this.verified.has(id) })),
      error: this.error,
      webhookSet: Boolean(this.config.webhook),
    };
  }

  /** Every toy that can play with its level now (0..1), for the overlay. */
  levels() {
    if (this.config.route === 'ossm') return [];
    const targets = this.config.provider === 'xtoys' ? this.webhooks().filter(({ id }) => this.verified.has(id)) : this.buttplug.outputs();
    const playing = [...this.active.values()].map(({ target }) => target).filter(({ id }) => !targets.some((target) => target.id === id));
    return [...targets, ...playing].filter(({ id }) => !this.skipped.has(id))
      .map(({ id, name }) => ({ id, name, level: this.active.get(id)?.level ?? 0 }));
  }

  async command(body) {
    if (this.config.route === 'ossm') throw new Error('Save a toy output route first');
    if (body?.action === 'test') {
      const provider = this.config.provider;
      const config = this.config;
      const target = provider === 'xtoys'
        ? this.webhooks().find(({ id }) => id === (body.target ?? 'xt:default'))
        : this.buttplug.selected;
      if (!target || (provider === 'buttplug' && !this.buttplug.isPresent(target))) throw new Error('Select a toy first');
      this.error = null;
      this.stop();
      const entry = this.entry(target, Math.min(0.1, config.maxIntensity), null);
      this.active.set(entry.id, entry);
      this.send([entry], 2);
      this.onLevels?.();
      this.testTimer = setTimeout(() => this.stop(), 2000);
      await this.pending;
      if (provider === 'xtoys' && this.config === config && !this.error && this.active.get(entry.id) === entry) {
        this.verified.add(entry.id);
      }
      return;
    }
    if (this.config.provider !== 'buttplug') throw new Error('This action requires a Buttplug server');
    if (body?.action === 'skip-missing') {
      const state = this.recovery();
      if (!state.canSkip) throw new Error('No remaining output or the device status changed');
      this.stop();
      this.skipServer = state.offline;
      for (const [id, name] of this.lost) this.skipped.set(id, name);
      this.lost.clear();
      return;
    }
    if (body?.action === 'restore') {
      this.stop();
      this.skipServer = false;
      for (const [id, name] of this.skipped) this.lost.set(id, name);
      this.skipped.clear();
      return;
    }
    const config = this.config;
    if (['connect', 'select'].includes(body?.action)) this.stop();
    await this.pending;
    if (config !== this.config) throw new Error('Toy settings changed. Try again.');
    switch (body?.action) {
      case 'connect':
        this.error = null;
        return this.buttplug.connect(this.config.url);
      case 'scan': return this.buttplug.scan();
      case 'stop-scan': return this.buttplug.stopScan();
      case 'select':
        this.buttplug.select(body.device, body.output);
        this.skipped.delete('default');
        this.error = null;
        return;
      default: throw new Error('Unknown toy action');
    }
  }

  entry(target, level, action) {
    return {
      id: target.id, target, level, action, at: Date.now(), provider: this.config.provider,
    };
  }

  update(level, seconds, { action = null, outputs } = {}) {
    if (this.skipServer || !this.ready() || seconds <= 0) return this.stop();
    const provider = this.config.provider;
    const assignments = outputs ?? action?.item?.toyOutputs ?? [{ id: 'default', name: 'default toy', intensity: level }];
    const desired = new Map();
    const available = provider === 'xtoys'
      ? this.webhooks().filter(({ id }) => this.verified.has(id)) : this.buttplug.outputs();
    for (const { id, name, intensity } of assignments) {
      if (!(intensity > 0) || this.skipped.has(id)) continue;
      const target = id !== 'default' ? available.find((output) => output.id === id)
        : provider === 'xtoys' ? available.find((output) => output.id === 'xt:default') : this.buttplug.selected;
      if (this.skipped.has(target?.id)) continue;
      if (!target || (id === 'default' && provider === 'buttplug' && !this.buttplug.isPresent(target))) {
        return this.missing(name || 'assigned toy', id);
      }
      // The default toy can also be assigned by its own id: the strongest one wins
      const entry = this.entry(target, Math.min(intensity, this.config.maxIntensity), action);
      if (!(desired.get(target.id)?.level >= entry.level)) desired.set(target.id, entry);
    }

    const commands = [];
    for (const [id, previous] of this.active) {
      if (!desired.has(id)) commands.push({ ...previous, level: 0 });
    }
    for (const [id, entry] of desired) {
      const previous = this.active.get(id);
      const sameOutput = previous && (provider === 'xtoys'
        ? previous.target.webhook === entry.target.webhook : previous.target === entry.target);
      if (sameOutput && previous.level === entry.level
          && (provider !== 'xtoys' || (previous.action === action && entry.at - previous.at < REFRESH_MS))) {
        desired.set(id, previous);
      } else {
        if (previous && !sameOutput) commands.push({ ...previous, level: 0 });
        commands.push(entry);
      }
    }
    this.active = desired;
    if (commands.length) {
      this.send(commands, Math.min(LEASE_SECONDS, seconds));
      this.onLevels?.();
    }
  }

  missing(name, id) {
    if (id && this.config.provider === 'buttplug') this.lost.set(id, name);
    this.stop();
    this.onError(`Toy output unavailable: ${name}. Check Settings → OSSM & Toys before resuming.`);
  }

  stop() {
    clearTimeout(this.testTimer);
    this.testTimer = null;
    if (!this.active.size) return;
    const commands = [...this.active.values()].map((entry) => ({ ...entry, level: 0 }));
    this.active.clear();
    this.send(commands, 0);
    this.onLevels?.();
  }

  send(commands, seconds) {
    const provider = commands[0].provider;
    this.pending = this.pending.then(async () => {
      // Clear old outputs before starting a replacement set, then start the whole set together.
      for (const starting of [false, true]) {
        const results = await Promise.allSettled(commands.filter(({ level }) => (level > 0) === starting)
          .map(async (entry) => {
            const { id, target, level } = entry;
            if (level > 0 && this.active.get(id) !== entry) return;
            if (provider === 'buttplug') {
              if (this.buttplug.ready && this.buttplug.isPresent(target)) {
                try { await this.buttplug.setLevel(target, level); }
                catch (error) {
                  // A removed device can reject its final command. Keep the other devices connected.
                  if (this.buttplug.isPresent(target)) throw error;
                }
              }
            } else {
              const response = await fetch(`https://webhook.xtoys.app/${encodeURIComponent(target.webhook)}`, {
                method: 'POST', redirect: 'error', signal: AbortSignal.timeout(2500),
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'ost', intensity: Math.round(level * 100), seconds: level ? seconds : 0 }),
              });
              if (!response.ok) throw new Error('XToys refused the webhook request');
            }
          }));
        if (results.some(({ status }) => status === 'rejected')) throw new Error('Toy output failed');
      }
    }).catch(() => {
      if (provider === 'buttplug') this.buttplug.fail('Buttplug command failed');
      else this.fault('XToys webhook did not respond');
    });
  }

  fault(message) {
    const first = !this.error;
    this.error = message;
    this.verified.clear();
    if (first) this.stop();
    if (first && !this.skipServer) this.onError(message);
  }

  shutdown() {
    this.stop();
    this.pending = this.pending.then(() => this.buttplug.close());
    return this.pending;
  }
}
