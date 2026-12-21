// Settings → Shows & backup: switch between shows, and save the settings to a file and back.
import { extrasOf, MAX_SHOWS, PARTS, readBackup, sameShow, SHOW_EXTRAS, showOf, withBackup, writeBackup } from './backup-file.js';
import { infoButton } from './info.js';
import { el } from './step-editor.js';

/**
 * `check(settings)` has the app clean settings without saving them, `apply(values)` puts them in
 * the settings being edited. Returns { render, refresh }: draw again, and only update what is in use.
 */
export function setupBackup({ root, settings, markDirty, check, apply, resetGoals }) {
  const shows = el('div', { className: 'shows' });
  const showNote = el('div', { className: 'show-note' });
  const saveParts = el('div', { className: 'parts' });
  const restore = el('div');
  const problem = el('p', { className: 'backup-problem' });
  showNote.setAttribute('role', 'status');
  problem.setAttribute('role', 'alert');
  let updates = [];

  // ---- Shows
  const summary = (show) => `${PARTS.tipMenu.count(show)} · ${PARTS.goals.count(show)}`;
  const parts = (show) => {
    const words = ['tip menu', 'goals', ...extrasOf(show).map((key) => ({ overlay: 'OBS overlay', tipScene: 'scene for big tips', attachment: 'attachment' })[key])];
    return `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
  };
  const changeShows = (action, focus) => { action(); drawShows(focus); markDirty(); };
  function use(show) {
    // Kept: another show has everything that this one replaces
    const kept = settings().shows.some((other) => sameShow(other, settings()) && extrasOf(show).every((key) => other[key] !== undefined));
    if (!kept && !confirm(`“${show.name}” replaces your ${parts(show)}. What you have now is not kept in a show. Replace it?`)) return;
    apply(showOf(show));
    const reset = el('button', { textContent: 'Start the goals from 0', onclick: async () => {
      if (!confirm('Set the goal progress to 0 now?')) return;
      try { await resetGoals(); reset.replaceWith('The goals start from 0.'); } catch (error) { reset.replaceWith(error.message); }
    } });
    showNote.replaceChildren(el('span', {}, el('strong', { textContent: show.name }), ' is loaded. Save all makes it active.'), reset);
  }
  function drawShows(nameOf = null) {
    const list = settings().shows;
    updates = [];
    shows.replaceChildren(...list.map((show) => {
      const name = el('input', { type: 'text', maxLength: 40, value: show.name, label: 'Name of this show' });
      name.oninput = () => { show.name = name.value; markDirty(); };
      const count = el('small');
      const useIt = el('button', { className: 'primary', label: `Use ${show.name}`, onclick: () => use(show) });
      const update = el('button', { textContent: 'Update', title: 'Replace this show with what you have now', onclick: () => {
        if (confirm(`Replace “${show.name}” with the ${parts(show)} you have now?`)) changeShows(() => Object.assign(show, showOf(settings(), extrasOf(show))));
      } });
      const row = el('div', { className: 'show' }, el('div', {}, name, count), useIt, update,
        el('button', { className: 'remove', textContent: 'Delete', label: `Delete ${show.name}`, onclick: () => {
          if (confirm(`Delete the show “${show.name}”?`)) changeShows(() => { settings().shows = settings().shows.filter((other) => other !== show); });
        } }),
        el('div', { className: 'extras' }, 'Also switches:', ...Object.entries(SHOW_EXTRAS).map(([key, label]) => el('label', { className: 'check' },
          el('input', { type: 'checkbox', checked: show[key] !== undefined, onchange: (event) => {
            // Switched on, the show takes over what you have now
            if (event.target.checked) show[key] = structuredClone(settings()[key]);
            else delete show[key];
            markDirty();
          } }), el('span', { textContent: label })))));
      updates.push(() => {
        const now = sameShow(show, settings());
        row.dataset.now = now;
        useIt.textContent = now ? 'In use' : 'Use';
        useIt.disabled = update.disabled = now;
        count.textContent = summary(show);
      });
      if (show.id === nameOf) queueMicrotask(() => name.select());
      return row;
    }), el('button', { className: 'add-show', textContent: '+ Save what you have now as a show', disabled: list.length >= MAX_SHOWS, onclick: () => {
      const id = crypto.randomUUID().replaceAll('-', '');
      showNote.replaceChildren();
      changeShows(() => list.push({ id, name: `My show ${list.length + 1}`, ...showOf(settings()) }), id);
    } }));
    refresh();
  }

  // ---- Save to a file
  function choices(from, parts, checked) {
    return parts.map((part) => {
      const input = el('input', { type: 'checkbox', checked: checked(part), value: part });
      const count = PARTS[part].count(from);
      return el('label', { className: 'check' }, input, el('span', {}, PARTS[part].label, count ? el('small', { textContent: ` ${count}` }) : ''));
    });
  }
  const chosen = (box) => [...box.querySelectorAll('input:checked')].map(({ value }) => value);
  const download = el('button', { className: 'primary', textContent: 'Download backup', onclick: () => {
    const url = URL.createObjectURL(new Blob([writeBackup(settings(), chosen(saveParts))], { type: 'application/json' }));
    el('a', { href: url, download: `ost-settings-${new Date().toLocaleDateString('sv')}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  } });
  saveParts.onchange = () => { download.disabled = !chosen(saveParts).length; };

  // ---- And back
  const file = el('input', { type: 'file', accept: '.json,application/json', label: 'Backup file' });
  file.onchange = async () => {
    problem.textContent = '';
    restore.replaceChildren();
    const [picked] = file.files;
    if (!picked) return;
    try {
      if (picked.size > 5_000_000) throw new Error('This file is too large for a backup.');
      const backup = readBackup(await picked.text());
      const date = Number.isNaN(backup.savedAt.getTime()) ? '' : ` of ${backup.savedAt.toLocaleString('en', { dateStyle: 'long', timeStyle: 'short' })}`;
      const box = el('div', { className: 'parts' }, ...choices(backup.settings, backup.parts, (part) => part !== 'comfort'));
      const load = el('button', { className: 'primary', textContent: 'Load these settings', onclick: async () => {
        const parts = chosen(box);
        load.disabled = true;
        try {
          const { settings: clean, errors = [] } = await check(withBackup(settings(), backup.settings, parts));
          if (!clean) throw new Error('This backup could not be read.');
          const values = Object.fromEntries(parts.flatMap((part) => PARTS[part].keys).map((key) => [key, clean[key]]));
          apply(values);
          file.value = '';
          restore.replaceChildren(el('p', { textContent: 'Loaded. Look through your settings and choose Save all to use them, or Discard changes to go back.' }));
          problem.textContent = errors.length ? `To check before saving: ${errors.slice(0, 3).join(' · ')}` : '';
        } catch (error) { problem.textContent = error.message; load.disabled = false; }
      } });
      box.onchange = () => { load.disabled = !chosen(box).length; };
      restore.replaceChildren(el('p', { textContent: `Backup${date}. What you choose replaces what you have now.` }), box,
        ...(backup.parts.includes('comfort') ? [el('p', { className: 'hint', textContent: 'Comfort limits decide how fast and deep the OSSM may go. Only load them from a backup you made yourself.' })] : []), load);
    } catch (error) { problem.textContent = error.message; }
  };

  root.append(
    el('h3', {}, 'Shows ', infoButton('shows', `A show keeps a tip menu with its goals, and if you want the OBS overlay, the scene for big tips and the attachment on the machine. What is not ticked stays as it is when you switch. Up to ${MAX_SHOWS}.`)),
    shows, showNote,
    el('h3', {}, 'Save a backup ', infoButton('the backup file', 'The file never holds your access keys, control code, OSSM address, room names or toy connections. It does hold your own names, texts and pictures.')), saveParts,
    download,
    el('h3', { textContent: 'Restore a backup' }), file, restore, problem);

  function refresh() { for (const update of updates) update(); }
  function render() {
    drawShows();
    const off = new Set([...saveParts.querySelectorAll('input:not(:checked)')].map(({ value }) => value));
    saveParts.replaceChildren(...choices(settings(), Object.keys(PARTS), (part) => !off.has(part)));
  }
  return { render, refresh };
}
