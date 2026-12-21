// Rhythms a viewer can choose for a toy. Shared by the engine, the settings page and the
// self-contained viewer page, which inlines it. A level is a part (0..1) of the chosen intensity.
export const TOY_PATTERNS = {
  Steady: () => 1,
  Pulse: (t) => (t % 2 < 1 ? 1 : 0),
  Wave: (t) => (1 - Math.cos(t * Math.PI / 2)) / 2,
  Climb: (t) => (t % 6) / 6,
  Tease: (t) => (t % 10 < 6 ? 0.3 : t % 10 < 8 ? 1 : 0),
};

export function toyPatternLevel(name, seconds) {
  return Math.min(1, Math.max(0, (TOY_PATTERNS[name] ?? TOY_PATTERNS.Steady)(Math.max(0, seconds))));
}

/** Points of a polyline in a 120 x 24 viewBox, ten seconds long. */
export function toyPatternPlot(name) {
  return Array.from({ length: 121 }, (_, x) => `${x},${(22 - 20 * toyPatternLevel(name, x / 12)).toFixed(1)}`).join(' ');
}
