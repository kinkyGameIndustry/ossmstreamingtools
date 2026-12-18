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
