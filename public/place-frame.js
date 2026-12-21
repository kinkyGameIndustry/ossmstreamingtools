// Frames on a drawn machine: drag one to move what is in it, its round handle to turn it and its edges to resize it.
import { el } from './step-editor.js';

const turned = ([x, y], angle) => [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)];
const within180 = (degrees) => ((degrees + 180) % 360 + 360) % 360 - 180;
/** Between -180 and 180, and exactly straight when it nearly is. */
export function snapAngle(degrees) {
  const angle = within180(degrees);
  const straight = Math.round(angle / 90) * 90;
  return Math.abs(angle - straight) <= 3 ? straight || 0 : angle;
}

/**
 * What a drag makes of the values it started with. `from` and `to`: the pointer in pixels from the point
 * `frame` turns around; `frame`: { pivot, cm (of one pixel), angle }. `size`: the value that is its size.
 */
export function placed(mode, start, from, to, { cm, angle }, size) {
  if (mode === 'move') return { x: start.x + (to[0] - from[0]) * cm, y: start.y - (to[1] - from[1]) * cm };
  if (mode === 'turn') return { rotation: snapAngle(start.rotation + (Math.atan2(to[1], to[0]) - Math.atan2(from[1], from[0])) * 180 / Math.PI) };
  const [a, b] = [from, to].map((point) => turned(point, -angle));
  const grow = (axis) => Math.max(.02, b[axis] / a[axis]);
  if (mode === 'e' || mode === 'w') return { width: start.width * grow(0) };
  if (mode === 'n' || mode === 's') return { height: start.height * grow(1) };
  return { [size]: start[size] * Math.max(.02, (a[0] * b[0] + a[1] * b[1]) / (a[0] ** 2 + a[1] ** 2)) };
}

/**
 * `things`: [{ name, size, handles, frame(), values(), set(values), step }]; `frame()` is null when there is nothing.
 * Returns `draw()`, for after every movement, and `busy()`. `hold(on)` keeps the scale while dragging.
 */
export function placeFrames(layer, things, hold) {
  let active = null;
  let drag = null;
  const boxes = things.map((thing) => {
    const box = el('div', { className: 'place-frame', tabIndex: 0, label: `${thing.name}. Arrow keys move, Shift and arrow keys resize, R and Shift R turn` },
      el('span', { textContent: thing.name }), ...thing.handles.map(() => el('i')));
    box.setAttribute('role', 'group');
    box.querySelectorAll('i').forEach((handle, i) => { handle.dataset.mode = thing.handles[i]; });
    box.onfocus = () => { active = thing; draw(); };
    box.onkeydown = (event) => {
      const values = thing.values();
      const [x, y] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key] ?? [0, 0];
      if (event.key.toLowerCase() === 'r' && !event.metaKey && !event.ctrlKey) thing.set({ rotation: within180(values.rotation + (event.shiftKey ? -1 : 1)) });
      else if (!x && !y) return;
      else if (event.shiftKey) thing.set({ [thing.size]: values[thing.size] + (x + y) * thing.step });
      else thing.set({ x: values.x + x * .1, y: values.y + y * .1 });
      event.preventDefault();
    };
    box.onpointerdown = (event) => {
      const frame = thing.frame();
      if (event.button || !frame) return;
      event.preventDefault();
      box.focus({ preventScroll: true });
      box.setPointerCapture(event.pointerId);
      hold(true);
      drag = { thing, frame, mode: event.target.dataset.mode ?? 'move', start: { ...thing.values() }, from: from(event, frame) };
    };
    box.onpointermove = (event) => {
      if (drag?.thing !== thing) return;
      thing.set(placed(drag.mode, drag.start, drag.from, from(event, drag.frame), drag.frame, thing.size));
    };
    box.onpointerup = box.onpointercancel = () => {
      if (!drag) return;
      drag = null;
      hold(false);
      draw();
    };
    layer.append(box);
    return [thing, box];
  });
  function from(event, { pivot }) {
    const place = layer.getBoundingClientRect();
    return [event.clientX - place.left - pivot[0], event.clientY - place.top - pivot[1]];
  }
  function draw() {
    // A picture that is still loading has no frame yet, but stays chosen
    const shown = active?.frame() ? active : things.find((thing) => thing.frame());
    for (const [thing, box] of boxes) {
      const frame = thing.frame();
      box.hidden = !frame;
      if (!frame) continue;
      const { x, y, width, height, angle } = frame;
      box.classList.toggle('active', thing === shown);
      box.classList.toggle('small', Math.min(width, height) < 46);
      box.classList.toggle('tiny', Math.min(width, height) < 32);
      Object.assign(box.style, { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px`, transform: `translate(-50%, -50%) rotate(${angle}rad)` });
    }
  }
  return { draw, busy: () => Boolean(drag) || layer.parentNode.parentNode.matches(':hover, :focus-within'), select: (name) => { active = things.find((thing) => thing.name === name) ?? null; } };
}
