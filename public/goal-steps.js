// A reward (of a tip goal or a tip menu action) is a list of steps that run one after another. The lines of a
// step start together, each with its own duration. The step ends with its longest line.
//   line: { seconds, move?: { pattern, speed, depth, stroke, sensation, torqueMode?, torqueOutput? },
//           toys?: [{ id, name, intensity }] }   (id 'default' is the selected default toy)

export const MAX_STEPS = 10;
export const MAX_LINES = 6;

export const isRange = (goal) => goal.min !== undefined;

/** The steps of a goal. Rewards saved as one action (before steps existed) become one line. */
export function goalSteps(goal, route) {
  if (goal.steps) return goal.steps;
  const { action } = goal;
  if (!action) return [];
  const line = { seconds: action.seconds ?? 30, toys: [] };
  if (action.ossmEnabled !== false) {
    line.move = Object.fromEntries(['pattern', 'speed', 'depth', 'stroke', 'sensation', 'torqueMode', 'torqueOutput']
      .filter((key) => action[key] !== undefined).map((key) => [key, action[key]]));
  }
  if (action.toyOutputs) line.toys = action.toyOutputs.map((toy) => ({ ...toy }));
  else if (route !== 'ossm') line.toys = [{ id: 'default', name: 'Default toy', intensity: action.toyIntensity ?? action.speed ?? 0 }];
  return [[line]];
}

/** The steps of a tip menu action. Actions from before steps existed become one line. */
export const actionSteps = (item, route) => goalSteps({ steps: item.steps, action: item }, route);

/**
 * What a viewer may control, for a tip menu item or goal of the kind control:
 * { seconds, ossm?: { maxSpeed?, torqueMode?, torqueOutput? }, toys: [{ id, name, intensity }] }.
 * An intensity is the maximum for that toy. Older items had only `toyControl`: the default toy
 * up to `toyLimit`, otherwise the OSSM.
 */
export function controlLine(item, toyLimit = 1) {
  const seconds = item.seconds ?? 180;
  if (Array.isArray(item.toys)) return { seconds, ...(item.ossm ? { ossm: item.ossm } : {}), toys: item.toys };
  if (item.toyControl) return { seconds, toys: [{ id: 'default', name: 'Default toy', intensity: toyLimit }] };
  return { seconds, ossm: item.torqueMode ? { torqueMode: item.torqueMode, torqueOutput: item.torqueOutput } : {}, toys: [] };
}

/** Sorts in place by 'points' (a range by its minimum) or 'name'; 'manual' keeps the order. */
export function sortGoals(goals, by) {
  const name = (a, b) => a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' });
  const points = (goal) => goal.min ?? goal.tokens;
  if (by === 'name') goals.sort(name);
  else if (by === 'points') goals.sort((a, b) => points(a) - points(b) || name(a, b));
  return goals;
}

export const stepSeconds = (step) => Math.max(0, ...step.map((line) => line.seconds));

/** Cuts the steps wherever a line ends: actions to play one after another, each with fixed outputs. */
export function goalSegments(goal) {
  const segments = [];
  for (const step of goal.steps ?? []) {
    let from = 0;
    for (const until of [...new Set(step.map((line) => line.seconds))].sort((a, b) => a - b)) {
      const active = step.filter((line) => line.seconds > from);
      const move = active.find((line) => line.move)?.move;
      segments.push({
        name: goal.name,
        seconds: until - from,
        ...(move ?? { ossmEnabled: false }),
        toyOutputs: active.flatMap((line) => line.toys ?? []),
      });
      from = until;
    }
  }
  return segments;
}
