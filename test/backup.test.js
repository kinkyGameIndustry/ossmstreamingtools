import test from 'node:test';
import assert from 'node:assert/strict';
import { extrasOf, PARTS, readBackup, sameShow, showOf, withBackup, writeBackup } from '../public/backup-file.js';
import { editableSettings, validateSettings } from '../src/settings.js';

const step = [{ seconds: 20, toys: [], move: { pattern: 'Deeper', speed: 0.2, depth: 0.5, stroke: 0.4, sensation: 0 } }];
const config = {
  ossm: { url: 'ws://secret-host/ws', key: 'k'.repeat(43), code: '123456' },
  sources: { pages: { chaturbate: { enabled: true, room: 'secret_room' } } },
  toys: { route: 'both', webhook: 'secret-hook' },
  tipMenu: [{ type: 'action', name: 'Deep', min: 5, max: 9, mode: 'queue', steps: [step] }],
  goals: [{ name: 'Goal', tokens: 100, steps: [step] }],
  remoteControl: { publicUrl: 'https://secret.example' },
  limits: { maxSpeed: 0.4 },
};
const clean = (input) => validateSettings({ ...editableSettings({}), ...input });

test('a backup holds what was chosen, never keys or addresses, and comes back the same', () => {
  const settings = editableSettings(config);
  const everything = writeBackup(settings, Object.keys(PARTS));
  assert.doesNotMatch(everything, /secret|123456|kkkk/);
  const backup = readBackup(everything);
  assert.deepEqual(backup.parts, Object.keys(PARTS));

  const mine = editableSettings({ remoteControl: { publicUrl: 'https://mine.example' }, limits: { maxSpeed: 0.2 } });
  const next = withBackup(mine, backup.settings, ['tipMenu', 'goals', 'links']);
  assert.deepEqual(next.tipMenu, settings.tipMenu);
  assert.equal(next.remoteControl.publicUrl, 'https://mine.example');
  assert.equal(next.limits.maxSpeed, 0.2); // not chosen
  assert.deepEqual(validateSettings(next).errors, []);

  assert.deepEqual(readBackup(writeBackup(settings, ['tipMenu'])).parts, ['tipMenu']);
  for (const text of ['', 'null', '[]', '{"tipMenu":[]}', '{"app":"OSSM Streaming Tools","kind":"settings","version":1,"settings":{}}']) assert.throws(() => readBackup(text), /backup/i);
  assert.throws(() => readBackup(everything.replace('"version": 1', '"version": 2')), /newer/);
});

test('shows are saved and checked like the tip menu itself', () => {
  const show = { id: 'abc123', name: ' Friday ', ...showOf(editableSettings(config)), extra: 1 };
  const { settings, errors } = clean({ tipMenu: config.tipMenu, goals: config.goals, shows: [show, { ...show, name: '' }] });
  assert.deepEqual(errors, []);
  assert.deepEqual(settings.shows.map(({ name }) => name), ['Friday', 'My show 2']);
  assert.notEqual(settings.shows[0].id, settings.shows[1].id);
  assert.equal(settings.shows[0].extra, undefined);
  assert.ok(sameShow(settings.shows[0], settings));
  assert.ok(!sameShow(settings.shows[0], { ...settings, goals: [] }));
  const bare = { tipMenu: [], goals: [{ name: 'Bare', tokens: 5 }], goalSort: 'manual' };
  assert.ok(sameShow(bare, { ...bare, goals: [{ steps: [], tokens: 5, name: 'Bare' }] }));
  const overlap = clean({ shows: [{ ...show, tipMenu: [config.tipMenu[0], config.tipMenu[0]] }] });
  assert.match(overlap.errors[0], /^Show "Friday": Tip menu/);
  assert.equal(clean({ shows: Array(20).fill(show) }).settings.shows.length, 12);
  assert.deepEqual(clean({ shows: 'x' }).settings.shows, []);
});

test('a show also switches the overlay, the scene for big tips and the attachment, when it was told to', () => {
  const attachments = [{ id: 'abcdef1', name: 'A', image: 'data:image/png;base64,AAAA' }];
  const now = clean({ attachments, attachment: 'abcdef1', tipScene: { name: 'Close', from: 50, seconds: 8 }, overlay: { theme: 'glass', accent: '#112233' } }).settings;
  const all = { id: 'abc123', name: 'All', ...showOf(now) };
  const few = { id: 'abc124', name: 'Few', ...showOf(now, ['tipScene']) };
  const { settings, errors } = clean({ ...now, shows: [all, few] });
  assert.deepEqual(errors, []);
  assert.deepEqual(settings.shows.map(extrasOf), [['overlay', 'tipScene', 'attachment'], ['tipScene']]);
  assert.ok(settings.shows.every((show) => sameShow(show, settings)));
  const other = { ...settings, attachment: '' };
  assert.deepEqual(settings.shows.map((show) => sameShow(show, other)), [false, true]);
  assert.deepEqual(showOf(settings.shows[1]).tipScene, now.tipScene);
  // Without a scene is a choice too; a deleted attachment is not
  const bare = clean({ shows: [{ ...all, tipScene: null }] }).settings.shows[0];
  assert.deepEqual([bare.tipScene, 'attachment' in bare], [null, false]);
  assert.match(clean({ shows: [{ ...all, tipScene: { name: '' } }] }).errors[0], /^Show "All"/);
});
