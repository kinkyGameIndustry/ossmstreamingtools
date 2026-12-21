// Changes the scene in OBS for a while and then goes back. The overlay in OBS does the switching
// and reports which scene is on (public/obs-scenes.js); this decides. The performer always wins:
// after a scene chosen in OBS itself, nothing is switched back.

import { CAN_SWITCH, cleanReport } from '../../public/obs-scenes.js';

/** An overlay that has not reported for this long is gone. It reports every 10 seconds. */
const STALE_MS = 25_000;
/** A scene that is not there after this long did not come (a transition can take a while). */
const ARRIVE_MS = 20_000;

export class SceneSwitcher {
  /** `send(name)` asks the overlay for a scene, `log(level, message)` reports. */
  constructor({ send, log = () => {}, changed = () => {}, now = () => Date.now() }) {
    Object.assign(this, { send, log, changed, now });
    this.info = { level: 0, scene: '', scenes: [] };
    this.seen = -Infinity;
    this.wasConnected = false;
    /** { target, origin, from, ms, until }; `until` is null until the scene is there */
    this.active = null;
  }

  connected() { return this.now() - this.seen < STALE_MS; }

  status() {
    const connected = this.connected();
    return { connected, ...this.info, canSwitch: connected && this.info.level >= CAN_SWITCH, active: this.active?.target ?? null };
  }

  report(input) {
    const before = JSON.stringify([this.connected(), this.info]);
    this.info = cleanReport(input);
    this.seen = this.now();
    this.follow(this.info.scene);
    if (before !== JSON.stringify([true, this.info])) this.changed();
  }

  follow(scene) {
    const { active } = this;
    if (!active || !scene) return;
    if (scene === active.target) active.until ??= this.now() + active.ms;
    // Still on its way: OBS reports the scene it is leaving
    else if (active.until === null && scene === active.from) return;
    else this.active = null; // the performer chose a scene
  }

  /** Returns an error text when this scene can not be shown. */
  show({ name, seconds }) {
    const problem = this.problem(name);
    if (problem) {
      this.log('warn', `OBS scene “${name}” not shown: ${problem}`);
      return problem;
    }
    const { scene } = this.info;
    const origin = this.active?.origin ?? scene;
    const ms = seconds * 1000;
    if (name === origin) {
      // Already there, or back to where it came from
      if (this.active) this.back();
      return null;
    }
    if (this.active?.target === name) {
      // Again the same: it stays for the longest of the two
      this.active.ms = Math.max(this.active.ms, ms);
      if (this.active.until !== null) this.active.until = Math.max(this.active.until, this.now() + ms);
      return null;
    }
    this.active = { target: name, origin, from: scene, ms, until: null, deadline: this.now() + ARRIVE_MS };
    this.send(name);
    return null;
  }

  /** The performer switches here: it stays, also when a tip was about to switch back. */
  go(name) {
    const problem = this.problem(name);
    if (problem) return problem;
    this.active = null;
    this.info.scene = name; // until the overlay reports it, as in back()
    this.send(name);
    this.changed();
    return null;
  }

  problem(name) {
    if (!name) return 'choose a scene';
    if (!this.connected()) return 'the overlay is not open in OBS';
    if (this.info.level < CAN_SWITCH) return 'set Page permissions of the Browser source to “Advanced access to OBS”';
    if (!this.info.scenes.includes(name)) return 'OBS has no scene with this name';
    return null;
  }

  back() {
    const { origin } = this.active;
    this.active = null;
    // Until the overlay reports it: a new tip right now must not take the old scene as the one to go back to
    this.info.scene = origin;
    this.send(origin);
  }

  tick() {
    const connected = this.connected();
    if (connected !== this.wasConnected) {
      this.wasConnected = connected;
      this.changed();
    }
    const { active } = this;
    if (!active) return;
    if (active.until === null) {
      if (this.now() < active.deadline) return;
      this.active = null;
      this.log('warn', `OBS did not switch to “${active.target}”`);
    } else if (this.now() >= active.until) this.back();
  }
}
