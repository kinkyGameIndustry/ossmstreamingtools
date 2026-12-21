// Keeps the overview of the show across restarts, and the totals of earlier shows to compare with.
// `save(data)` stores { version, current, shows }; only the current show has every tip.
import { summarize } from '../../public/show-report.js';

export const MAX_EARLIER_SHOWS = 60;
/** After this long without a tip, the next one belongs to a new show. */
export const SHOW_GAP_MS = 8 * 3600_000;
const SAVE_MS = 1000;

const list = (value) => (Array.isArray(value) ? value : []);
const name = (value) => (typeof value === 'string' ? value.trim().slice(0, 60) : '');

export class ShowHistory {
  constructor({ engine, saved = null, save = async () => {}, log = () => {}, now = () => Date.now() }) {
    Object.assign(this, { engine, save, log, now });
    this.version = this.now(); // pages ask for the shows again when this changes
    this.shows = list(saved?.shows).filter((show) => show && typeof show.id === 'string' && Array.isArray(show.actions));
    const tips = list(saved?.current?.tips).filter((tip) => Number.isFinite(tip?.at) && Number.isFinite(tip.points) && Array.isArray(tip.actions) && Array.isArray(tip.goals));
    if (tips.length) {
      engine.showTips = tips;
      engine.showSince = Number(saved.current.since) || tips[0].at;
    }
    this.roll();
    engine.on('tip', () => this.store());
  }

  /** Files the show away when the last tip is long ago. Call it before a tip is counted. */
  roll() {
    const last = this.engine.showTips.at(-1);
    if (last && this.now() - last.at > SHOW_GAP_MS) this.startNew();
  }

  /** Test tips are never kept. */
  startNew() {
    const { tests, ...totals } = summarize(this.engine.showTips, { actions: 200 });
    if (totals.tips) {
      // The time makes it unique: two shows never have the same first and last tip
      this.shows = [{ id: `s${totals.first.toString(36)}${totals.last.toString(36)}${this.shows.length}`, name: '', ...totals }, ...this.shows].slice(0, MAX_EARLIER_SHOWS);
    }
    this.engine.resetReport();
    this.changed();
  }

  /** { id, name } renames, { remove: id } deletes one, { clear: true } all. Returns an error text. */
  change(body) {
    if (body?.clear === true) this.shows = [];
    else {
      const id = body?.remove ?? body?.id;
      const show = this.shows.find((item) => item.id === id);
      if (!show) return 'This show no longer exists';
      if (body.remove !== undefined) this.shows = this.shows.filter((item) => item !== show);
      else show.name = name(body.name);
    }
    this.changed();
    return null;
  }

  changed() {
    this.version += 1;
    this.engine.emit('change');
    this.store();
  }

  /** Several tips right after each other are written once. */
  store() {
    this.timer ??= setTimeout(() => this.flush(), SAVE_MS);
    this.timer.unref?.();
  }

  flush() {
    if (!this.timer) return this.writing;
    clearTimeout(this.timer);
    this.timer = null;
    this.writing = Promise.resolve(this.writing)
      .then(() => this.save({ version: 1, current: { since: this.engine.showSince, tips: this.engine.showTips }, shows: this.shows }))
      .catch((error) => this.log('error', `The show could not be saved: ${error.message}`));
    return this.writing;
  }
}
