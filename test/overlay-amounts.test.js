import { test } from 'node:test';
import assert from 'node:assert/strict';
import { previewSnapshot, tokenRange } from '../public/overlay-amounts.js';
import { DEFAULT_SITE_TOKEN_VALUES, validateSettings } from '../src/settings.js';

test('token menu ranges match the engine rounding for default and custom site factors', () => {
  for (const factor of [...Object.values(DEFAULT_SITE_TOKEN_VALUES), 0.01, 0.58, 1, 1.15, 2.5, 100]) {
    const expected = [];
    for (let tokens = 1; tokens <= 10_000; tokens++) {
      const points = Math.round(tokens * factor);
      if (points >= 25 && points <= 49) expected.push(tokens);
    }
    assert.deepEqual(tokenRange(25, 49, factor), expected.length
      ? { min: expected[0], max: expected.at(-1) }
      : null, `factor ${factor}`);
  }
});

test('one point can be unreachable, and a displayed exact amount really triggers it', () => {
  assert.equal(tokenRange(51, 51, 2), null);
  assert.deepEqual(tokenRange(50, 50, 2), { min: 25, max: 25 });
  assert.deepEqual(tokenRange(50, 50, 1.126), { min: 44, max: 44 });
});

test('overlay amount mode is saved and defaults to points for older settings', () => {
  for (const amountMode of ['points', 'tokens', 'hidden', undefined, 'invalid']) {
    const { settings, errors } = validateSettings({ overlay: { amountMode, showMenu: true } });
    assert.deepEqual(errors, []);
    assert.equal(settings.overlay.amountMode, amountMode === 'tokens' || amountMode === 'hidden' ? amountMode : 'points');
    assert.equal(settings.overlay.showMenu, true);
  }
});

test('the preview follows the overlay options being edited, with examples only where nothing is live', () => {
  const overlay = { side: 'right', amountMode: 'tokens' };
  const live = {
    overlay: { side: 'left' }, overlayTokenValues: { chaturbate: 2 },
    recentTips: [{ id: 1, user: 'alice' }], tipMenu: [{ name: 'Gentle', min: 10, max: 24 }],
  };
  const shown = previewSnapshot({ ...live, current: { name: 'Now' }, goal: { name: 'Goal' } }, { overlay, site: 'chaturbate' });
  assert.deepEqual(shown, { ...live, overlay, current: { name: 'Now' }, goal: { name: 'Goal' } });
  assert.equal(live.overlay.side, 'left');

  const empty = previewSnapshot({ ...live, recentTips: [], tipMenu: [], current: null, goal: null }, { overlay, site: 'chaturbate' });
  assert.equal(empty.recentTips[0].points, 50);
  assert.equal(empty.recentTips[0].site, 'chaturbate');
  assert.deepEqual([empty.tipMenu.length, Boolean(empty.current), Boolean(empty.goal)], [1, true, true]);
});
