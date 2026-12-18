import test from 'node:test';
import assert from 'node:assert/strict';
import { nextRange, preview, rangeIssue } from '../public/tip-menu.js';

test('new ranges follow the highest amount even for an unsorted menu', () => {
  assert.deepEqual(nextRange([]), { min: 10, max: 34 });
  assert.deepEqual(nextRange([{ max: 49 }, { max: 24 }], 10), { min: 50, max: 59 });
  assert.equal(nextRange([{ max: 1000000 }]), null);
});

test('preview rounds site amounts and identifies both sides of a conflict', () => {
  const a = { name: 'First', min: 10, max: 25 };
  const b = { name: 'Second', min: 25, max: 50 };
  const items = [a, b];
  assert.deepEqual(preview(items, 49, 0.5), { points: 25, matches: items });
  assert.equal(rangeIssue(items, a), 'Overlaps with Second');
  assert.equal(rangeIssue(items, b), 'Overlaps with First');
  a.max = 24;
  assert.equal(rangeIssue(items, b), '');
  assert.deepEqual(preview(items, 49, 0.5).matches, [b]);
  assert.deepEqual(preview(items, 1, 0.5).matches, []);
  a.max = 9;
  assert.match(rangeIssue(items, a), /Maximum/);
});
