// The engine matches a tip after rounding its value to whole points.
// Find the first positive token count at or above a menu boundary.
function firstTokenAt(points, factor) {
  const guess = Math.max(1, Math.ceil((points - 0.5) / factor));
  if (guess > 1 && Math.round((guess - 1) * factor) >= points) return guess - 1;
  return Math.round(guess * factor) < points ? guess + 1 : guess;
}

export function tokenRange(min, max, factor) {
  const from = firstTokenAt(min, factor);
  const to = firstTokenAt(max + 1, factor) - 1;
  return from <= to ? { min: from, max: to } : null;
}

/**
 * The snapshot for the preview in the settings: with the overlay options being
 * edited, and examples where there is nothing yet for an option to show.
 */
export function previewSnapshot(snapshot, { overlay, site }) {
  const points = Math.round(25 * (snapshot.overlayTokenValues?.[site] ?? 1));
  return {
    ...snapshot, overlay,
    current: snapshot.current ?? { name: 'Example action', user: 'example_viewer', remaining: 18, total: 30 },
    goal: snapshot.goal ?? { name: 'Example goal', index: 0, count: 1, progress: 320, target: 500 },
    recentTips: snapshot.recentTips.length ? snapshot.recentTips
      : ['example_viewer', 'another_viewer', 'third_viewer'].map((user, i) => ({ id: `example${i}`, user, site, tokens: 25, points })),
    tipMenu: snapshot.tipMenu.length ? snapshot.tipMenu : [{ name: 'Example action', min: 10, max: 49 }],
  };
}
