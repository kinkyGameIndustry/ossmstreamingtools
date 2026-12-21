// A backup file: which settings go into it and come back out of it. Never in it: the OSSM
// address and its keys, the control code, the sites and toys you connect, and your public address.
export const MAX_SHOWS = 12;
export const PARTS = {
  tipMenu: { label: 'Tip menu', keys: ['tipMenu'], count: ({ tipMenu }) => many(tipMenu, 'action') },
  goals: { label: 'Tip goals', keys: ['goals', 'goalSort'], count: ({ goals }) => many(goals, 'goal') },
  shows: { label: 'Saved shows', keys: ['shows'], count: ({ shows }) => many(shows, 'show') },
  links: { label: 'Viewer links and attachments', keys: ['remoteControl', 'attachments', 'attachment'], count: ({ attachments }) => many(attachments, 'attachment') },
  overlay: { label: 'OBS overlay', keys: ['overlay', 'overlayStyles', 'overlayPictures', 'tipScene'], count: ({ overlayStyles }) => many(overlayStyles, 'own style') },
  layouts: { label: 'Panel layouts with a name', keys: ['panelLayouts'], count: ({ panelLayouts }) => many(panelLayouts, 'layout') },
  sites: { label: 'Token values', keys: ['sites'], count: () => '' },
  comfort: { label: 'Comfort limits and behavior', keys: ['limits', 'behavior', 'idle', 'maxQueue'], count: () => '' },
};
const many = (list, word) => { const n = Array.isArray(list) ? list.length : 0; return `${n} ${word}${n === 1 ? '' : 's'}`; };
const pick = (from, parts) => Object.fromEntries(parts.flatMap((part) => PARTS[part].keys).filter((key) => from[key] !== undefined).map((key) => [key, from[key]]));

export function writeBackup(settings, parts, savedAt = new Date().toISOString()) {
  const picked = structuredClone(pick(settings, parts));
  delete picked.remoteControl?.publicUrl;
  return JSON.stringify({ app: 'OSSM Streaming Tools', kind: 'settings', version: 1, savedAt, settings: picked }, null, 2);
}

/** What is in a file: { settings, parts, savedAt }. Throws a message for the performer. */
export function readBackup(text) {
  let file;
  try { file = JSON.parse(text); } catch { /* reported below */ }
  if (file?.app !== 'OSSM Streaming Tools' || file.kind !== 'settings' || !file.settings || typeof file.settings !== 'object') throw new Error('This is not a backup of OSSM Streaming Tools.');
  if (file.version !== 1) throw new Error('This backup comes from a newer version. Update this app first.');
  const parts = Object.keys(PARTS).filter((part) => file.settings[PARTS[part].keys[0]] !== undefined);
  if (!parts.length) throw new Error('This backup is empty.');
  return { settings: file.settings, parts, savedAt: new Date(file.savedAt) };
}

/** The settings with the chosen parts of a backup in them. */
export function withBackup(settings, backup, parts) {
  const next = { ...settings, ...pick(backup, parts) };
  if (parts.includes('links')) next.remoteControl = { ...settings.remoteControl, ...backup.remoteControl, publicUrl: settings.remoteControl.publicUrl };
  return next;
}

const SHOW_KEYS = ['tipMenu', 'goals', 'goalSort'];
/** What a show can switch besides its tip menu and goals. Not there in the show: that stays as it is. */
export const SHOW_EXTRAS = { overlay: 'OBS overlay', tipScene: 'Scene for big tips', attachment: 'Attachment' };
/** What a show keeps of these settings, or of a show itself. */
export const showOf = (from, extras = Object.keys(SHOW_EXTRAS)) => structuredClone(Object.fromEntries(
  [...SHOW_KEYS, ...extras].filter((key) => from[key] !== undefined).map((key) => [key, from[key]])));
export const extrasOf = (show) => Object.keys(SHOW_EXTRAS).filter((key) => show[key] !== undefined);
// Any order of the keys, and a goal without a reward with or without its empty list of steps
const ordered = (value) => (Array.isArray(value) ? value.map(ordered)
  : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).filter(([key, item]) => key !== 'steps' || item.length).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, item]) => [key, ordered(item)])) : value);
/** Whether everything this show switches is like that in the settings. */
export const sameShow = (show, settings) => JSON.stringify(ordered(showOf(show))) === JSON.stringify(ordered(showOf(settings, extrasOf(show))));
