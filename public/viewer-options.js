// What one control link lets its viewer do and see: the lists in the editor of tip menu and goals.
import { TOY_PATTERNS, toyPatternPlot } from './toy-patterns.js';
import { formatMessage } from './messages.js';

const KEYS = ['allow', 'manual', 'speedSlider', 'patterns', 'toyPatterns', 'maxSpeed', 'minDepth', 'maxDepth', 'maxStroke',
  'speed', 'depth', 'stroke', 'webcam', 'viewerCam', 'audio', 'chat'];

/** Gives a link its own settings. `shared`: the values it used before, from when all links had the same. */
export function ownOptions(line, shared) {
  if (line.viewer) return;
  line.viewer = structuredClone(Object.fromEntries(KEYS.map((key) => [key, shared[key]])));
  if (line.ossm?.maxSpeed !== undefined) line.viewer.maxSpeed = Math.min(line.viewer.maxSpeed, line.ossm.maxSpeed);
  delete line.ossm?.maxSpeed;
}

export const SOUND = { performer: 'Viewer hears me', viewer: 'I hear the viewer', both: 'Both ways' };

/** A list of checkboxes. An empty `chosen` means all, also the ones a later version or firmware adds. */
function choiceList(className, html, names, chosen, set) {
  const list = document.createElement('div');
  list.className = `mode-list ${className}`;
  list.innerHTML = html;
  const inputs = [...list.querySelectorAll('input')];
  inputs.forEach((input, i) => {
    input.value = names[i];
    input.checked = !chosen?.length || chosen.includes(names[i]);
  });
  list.onchange = (event) => {
    const on = inputs.filter((input) => input.checked);
    if (!on.length) { event.target.checked = true; return; } // at least one
    set(on.length === inputs.length ? [] : on.map((input) => input.value));
  };
  return list;
}

/** The modes, each with a ? that shows how it moves. Names and texts come from the machine, so they go in as text. */
export function modeList(names, details, chosen, set) {
  const list = choiceList('modes', names.map((_, i) => `<div class="pattern-option">
      <label class="check"><input type="checkbox"> <span></span></label>
      <button type="button" class="pattern-info" aria-describedby="link-tip-${i}" aria-expanded="false">?</button>
      <span class="pattern-tip" role="tooltip" id="link-tip-${i}">
        <svg viewBox="0 0 120 36" aria-label="Simulated motion" role="img"><polyline fill="none" stroke="currentColor" stroke-width="1.5"/></svg>
        <span></span>
      </span></div>`).join(''), names, chosen, set);
  list.querySelectorAll('.pattern-option').forEach((option, i) => {
    const name = names[i];
    const detail = details.get(name);
    option.querySelector('label span').textContent = name;
    const info = option.querySelector('.pattern-info');
    info.dataset.patternName = name;
    info.setAttribute('aria-label', formatMessage('Preview of {pattern}', { pattern: name }));
    if (detail?.plot) option.querySelector('polyline').setAttribute('points', detail.plot);
    else option.querySelector('svg').remove();
    option.querySelector('.pattern-tip > span').textContent = detail?.description || 'No preview is available for this pattern yet.';
  });
  return list;
}

const RHYTHMS = Object.keys(TOY_PATTERNS);
export const toyPatternList = (chosen, set) => choiceList('rhythms', RHYTHMS.map((name) => `
  <label class="check toy-pattern"><input type="checkbox"> ${name}
    <svg viewBox="0 0 120 24" aria-hidden="true"><polyline points="${toyPatternPlot(name)}" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></label>`).join(''), RHYTHMS, chosen, set);
