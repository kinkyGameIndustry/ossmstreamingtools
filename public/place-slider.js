// A slider with a number next to it, for a size.
import { el } from './step-editor.js';

/** Returns the row and `show()`, which puts the value of `get()` in it. */
export function placeSlider(text, unit, [min, max, step], get, set) {
  const slider = el('input', { type: 'range', min, max, step, label: text, oninput: () => set(slider.value) });
  const number = el('input', { type: 'number', min, max, step, label: `${text} in ${unit === '%' ? 'percent' : unit}`,
    oninput: () => { if (number.value !== '' && number.validity.valid) set(number.value); }, onblur: () => { number.value = get(); } });
  const show = () => {
    slider.value = get();
    if (number !== document.activeElement) number.value = get(); // not while someone types in it
  };
  show();
  return { row: el('div', { className: 'place-slider' }, el('span', { textContent: text }), slider, number, el('span', { textContent: unit })), show };
}
