import test from 'node:test';
import assert from 'node:assert/strict';
import { goalSegments, goalSteps, sortGoals } from '../public/goal-steps.js';

const action = { pattern: 'Knot', speed: 0.35, depth: 0.7, stroke: 0.5, seconds: 60 };
const move = { pattern: 'Knot', speed: 0.35, depth: 0.7, stroke: 0.5 };

test('a reward saved as one action becomes one line with the same outputs', () => {
  assert.deepEqual(goalSteps({ action }, 'ossm'), [[{ seconds: 60, move, toys: [] }]]);
  assert.deepEqual(goalSteps({ action }, 'both')[0][0].toys, [{ id: 'default', name: 'Default toy', intensity: 0.35 }]);
  assert.deepEqual(goalSteps({ action: { ...action, ossmEnabled: false, toyOutputs: [] } }, 'both'), [[{ seconds: 60, toys: [] }]]);
  assert.deepEqual(goalSteps({}, 'both'), []);
});

test('a step is cut wherever a line ends', () => {
  const toys = [{ id: 'default', name: 'Default toy', intensity: 0.2 }];
  assert.deepEqual(goalSegments({ name: 'G', steps: [[{ seconds: 30, toys }, { seconds: 20, move }]] }), [
    { name: 'G', seconds: 20, ...move, toyOutputs: toys },
    { name: 'G', seconds: 10, ossmEnabled: false, toyOutputs: toys },
  ]);
});

test('goals sort by points or by name, and stay put when sorted by hand', () => {
  const goals = [{ name: 'Goal 10', tokens: 500 }, { name: 'goal 2', min: 600, max: 700 }, { name: 'Alpha', tokens: 900 }, { name: 'Beta', tokens: 100 }];
  const names = (by) => sortGoals([...goals], by).map(({ name }) => name);
  assert.deepEqual(names('manual'), ['Goal 10', 'goal 2', 'Alpha', 'Beta']);
  assert.deepEqual(names('points'), ['Beta', 'Goal 10', 'goal 2', 'Alpha']);
  assert.deepEqual(names('name'), ['Alpha', 'Beta', 'goal 2', 'Goal 10']);
});
