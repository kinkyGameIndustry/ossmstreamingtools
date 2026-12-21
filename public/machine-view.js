/** On the housing, in 1/90 cm: the slots of the model and a socket head screw in its hole. `id`: of the gradient. */
const housingExtras = (id) => {
  const slots = Array.from({ length: 16 }, (_, i) => `M393 ${264 + 27 * i}l57-10.5q54-10 108 0l58 10.5`).join('');
  return `<defs><radialGradient id="${id}" cx=".38" cy=".3" r=".8"><stop offset="0" stop-color="#f3f4f6"/><stop offset=".45" stop-color="#a3a8b0"/><stop offset="1" stop-color="#4b5058"/></radialGradient></defs>
    <g class="vents" fill="none" stroke-linecap="round"><path d="${slots}" transform="translate(0 2.5)" stroke="#fff" stroke-opacity=".28" stroke-width="13.5"/><path d="${slots}" stroke="#000" stroke-opacity=".72" stroke-width="13.5"/></g>
    <circle cx="379.5" cy="811" r="42" fill="#000" fill-opacity=".6"/>
    <circle cx="379.5" cy="811" r="35" fill="url(#${id})" stroke="#2b2e33" stroke-width="2"/>
    <path d="M379.5 790l18.2 10.5v21l-18.2 10.5-18.2-10.5v-21z" fill="#17191c" stroke="#d6d9de" stroke-opacity=".5" stroke-width="2"/>`;
};
let machines = 0;

const housings = new Map(); // color -> the picture in that color, for every machine on the page
/** The purple housing in another color, with its own light and shade. */
function paintHousing(housing, color) {
  if (!housings.has(color)) housings.set(color, (async () => {
    const image = new Image();
    image.src = housing;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    const { data } = pixels;
    const PURPLE = 143; // brightness of the flat side
    // Black keeps a little light, or no shape is left
    const paint = [1, 3, 5].map((at) => Math.max(30, parseInt(color.slice(at, at + 2), 16)));
    for (let i = 0; i < data.length; i += 4) {
      const light = Math.max(data[i], data[i + 1], data[i + 2]) / PURPLE;
      const shine = Math.min(1, Math.max(0, light - 1));
      for (let c = 0; c < 3; c++) data[i + c] = paint[c] * Math.min(1, light) + (255 - paint[c]) * shine;
    }
    context.putImageData(pixels, 0, 0);
    return canvas.toDataURL();
  })());
  return housings.get(color);
}

// The OSSM from the side, to scale, with the rod moving through the housing.
// Shared by the settings page and the self-contained viewer page, which inlines it.
// ossm-rail.webp and ossm-housing.webp are renders (3000 px per metre) of ossm-alt.gltf
// in the OSSM firmware repository. All sizes here are in centimetres from the centre of
// the housing: x to the right, y up.
export function createMachine({ rail, housing }) {
  const TRAVEL = 25;
  const LEFT = -5;
  const AXIS = 3.76; // height of the rod
  const RAIL = { left: -8.09, width: 42.53, top: 6.79 };
  const HOUSING = { left: -4.2, width: 8.4, top: 6.02 };
  const THREAD = { from: 30.7, to: 34.45 };

  const part = (tag, parent, style) => {
    const node = document.createElement(tag);
    Object.assign(node.style, { position: 'absolute' }, style);
    if (tag === 'img') { node.alt = ''; node.draggable = false; }
    parent.append(node);
    return node;
  };
  const element = document.createElement('div');
  element.className = 'machine-view';
  element.setAttribute('aria-hidden', 'true');
  Object.assign(element.style, { position: 'relative', overflow: 'hidden', pointerEvents: 'none' });
  // Starts behind the housing, so the far end of the rod never shows
  const front = part('div', element, { top: 0, bottom: 0, right: 0, overflow: 'hidden' });
  const rod = part('div', front, { inset: 0, willChange: 'transform' });
  const railImage = part('img', rod, {});
  const toy = part('img', rod, { display: 'none' });
  const body = part('img', element, {});
  const extras = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  extras.setAttribute('viewBox', '0 0 756 972');
  Object.assign(extras.style, { position: 'absolute' });
  extras.innerHTML = housingExtras(`screw-${++machines}`);
  element.append(extras);
  // Words on the flat side of the motor. Drawn in the units of the box, so they scale along
  const PLATE = { left: -3.33, width: 6.67, top: 5.55 };
  const CM = 100 / PLATE.width; // the words are in hundredths of the plate
  const svg = (tag) => document.createElementNS('http://www.w3.org/2000/svg', tag);
  const plate = svg('svg');
  plate.setAttribute('viewBox', '0 0 100 100');
  Object.assign(plate.style, { position: 'absolute', aspectRatio: '1', overflow: 'visible' });
  element.append(plate);
  railImage.src = rail;
  body.src = housing;

  let frontWidth = 1;
  let ceiling = 7; // the top of the element, in cm
  let floor = -5;
  let position = 1;
  let held = false;
  let words = null; // the place of the words on the plate
  // In parts of the width, so also when that changes
  function moveRod() {
    rod.style.transform = `translateX(${-100 * (1 - position) * TRAVEL / frontWidth}%)`;
  }
  function layout(attachment, ratio = 4) {
    const { lengthCm: length = 0, rotation = 0, x = 0, y = 0, flipX = 0, flipY = 0 } = attachment ?? {};
    const height = length / ratio;
    // It turns around the middle of its base, clockwise. Where its corners end up decides the room it needs
    const angle = rotation * Math.PI / 180;
    const corners = !attachment ? [] : [[0, 1], [0, -1], [length, 1], [length, -1]].map(([along, side]) => [
      THREAD.from + x + along * Math.cos(angle) + side * height / 2 * Math.sin(angle),
      AXIS + y - along * Math.sin(angle) + side * height / 2 * Math.cos(angle),
    ]);
    const right = held ? frontWidth : Math.max(THREAD.to, ...corners.map(([at]) => at)) + 1;
    const top = held ? ceiling : Math.max(7, ...corners.map(([, at]) => at + .3));
    const bottom = held ? floor : Math.min(-5, ...corners.map(([, at]) => at - .3));
    const width = right - LEFT;
    frontWidth = right;
    ceiling = top;
    floor = bottom;
    element.style.aspectRatio = `${width} / ${top - bottom}`;
    const place = (node, left, size, y, from, total) => Object.assign(node.style, {
      left: `${100 * (left - from) / total}%`, width: `${100 * size / total}%`, top: `${100 * (top - y) / (top - bottom)}%`,
    });
    moveRod();
    front.style.left = `${100 * -LEFT / width}%`;
    place(railImage, RAIL.left, RAIL.width, RAIL.top, 0, right);
    place(body, HOUSING.left, HOUSING.width, HOUSING.top, LEFT, width);
    place(extras, HOUSING.left, HOUSING.width, HOUSING.top, LEFT, width);
    place(plate, PLATE.left, PLATE.width, PLATE.top, LEFT, width);
    place(toy, THREAD.from + x, length, AXIS + y + height / 2, 0, right);
    Object.assign(toy.style, { transformOrigin: '0 50%', transform: `rotate(${rotation}deg) translateX(50%) scale(${flipX ? -1 : 1}, ${flipY ? -1 : 1}) translateX(-50%)` });
  }

  /** As large as fits, in lines; `vertical`: every line is a column of letters. Measured on a canvas, so it also works while the machine is hidden. */
  function writeLabel(label, fontFamily, color, { size = 100, width: wide = 100, height: high = 100, x = 0, y = 0, rotation = 0, flipX = 0, flipY = 0, vertical = 0 } = {}) {
    words = null;
    if (!label) return plate.replaceChildren();
    const lines = label.split('\n');
    const letters = (line) => Array.from(new Intl.Segmenter().segment(line), ({ segment }) => segment);
    const node = svg('text');
    Object.assign(node.style, { fontFamily, fontWeight: 700, fontSize: '20px', textAnchor: 'middle', fill: color || '#fff', textShadow: 'none' });
    const context = document.createElement('canvas').getContext('2d');
    context.font = `700 20px ${fontFamily}`;
    const parts = vertical ? columns(lines.map(letters)) : lines.map((text, i) => ({ text, middle: 0, base: i * 22 }));
    /** Letters are not equally high: they go below each other with the same small space in between. */
    function columns(list) {
      const GAP = 2.5;
      const sizes = list.map((column) => column.map((text) => context.measureText(text)));
      const step = Math.max(0, ...sizes.flat().map((size) => size.actualBoundingBoxLeft + size.actualBoundingBoxRight)) + 2 * GAP;
      return list.flatMap((column, at) => {
        let top = 0;
        return column.map((text, i) => {
          const { actualBoundingBoxAscent: up, actualBoundingBoxDescent: down } = sizes[at][i];
          const base = top + up;
          top += text.trim() ? up + down + GAP : 7;
          return { text, middle: at * step, base };
        });
      });
    }
    const box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
    for (const { text, middle, base } of parts) {
      if (!text.trim()) continue;
      const row = svg('tspan');
      row.setAttribute('x', middle);
      row.setAttribute('y', base);
      row.textContent = text;
      node.append(row);
      const size = context.measureText(text);
      // Letters such as a curly f reach outside their own width
      box.left = Math.min(box.left, middle - size.actualBoundingBoxLeft - size.width / 2);
      box.right = Math.max(box.right, middle + size.actualBoundingBoxRight - size.width / 2);
      box.top = Math.min(box.top, base - size.actualBoundingBoxAscent);
      box.bottom = Math.max(box.bottom, base + size.actualBoundingBoxDescent);
    }
    const width = box.right - box.left;
    const height = box.bottom - box.top;
    const scale = Math.min(100 / width, 100 / height);
    const [across, up] = [scale * size * wide / 1e4, scale * size * high / 1e4];
    if (Number.isFinite(scale) && scale > 0) {
      words = { x: 50 + x * CM, y: 50 - y * CM, width: width * across, height: height * up, rotation };
      node.setAttribute('transform', `translate(${words.x} ${words.y}) rotate(${rotation}) scale(${flipX ? -across : across} ${flipY ? -up : up}) translate(${-(box.left + width / 2)} ${-(box.top + height / 2)})`);
    }
    plate.replaceChildren(node);
  }

  let shown = null;
  let loaded = ''; // the picture that is on the machine now
  let look = '';
  let painted = '';
  layout(null);
  return {
    element,
    /** 0 = retracted, 1 = deepest. `ms`: how long to take to get there. */
    setPosition(next, ms = 0) {
      position = Math.min(1, Math.max(0, next));
      rod.style.transition = ms ? `transform ${ms}ms linear` : 'none';
      moveRod();
    },
    /**
     * The performer's own look: { color, label, fontFamily, textColor }, where '' is the original,
     * `vents`: whether the ventilation slots show, and `text`: how the words sit (WORDING in overlay-layout.js).
     * `turn`: a CSS transform that keeps the words upright when the machine is turned.
     */
    setLook({ color = '', label = '', fontFamily = '', textColor = '', vents = true, text = {} } = {}, turn = '') {
      extras.querySelector('.vents').style.display = vents ? '' : 'none';
      plate.style.transform = turn;
      const next = JSON.stringify([color, label, fontFamily, textColor, text]);
      if (next === look) return;
      look = next;
      if (color !== painted) {
        painted = color;
        if (!color) body.src = housing;
        else paintHousing(housing, color).then((picture) => { if (painted === color) body.src = picture; }, () => {});
      }
      const font = fontFamily || 'system-ui, sans-serif';
      writeLabel(label, font, textColor, text);
      // Until a font is there, its letters have another size
      if (label) document.fonts.load(`700 20px ${font}`, label).then(() => { if (look === next) writeLabel(label, font, textColor, text); }, () => {});
    },
    /** Where the thread of the rod is at a depth (0..1), in pixels from the left of the element; depthAt() the other way round. */
    xAt(depth) { return (THREAD.from - (1 - depth) * TRAVEL - LEFT) * (element.clientWidth || 1) / (frontWidth - LEFT); },
    depthAt(x) { return 1 - (THREAD.from - LEFT - x * (frontWidth - LEFT) / (element.clientWidth || 1)) / TRAVEL; },
    /** Keeps the scale while the attachment is being dragged, or it would move away from the pointer. */
    holdScale(on) {
      held = on;
      if (!on && shown && shown.image === loaded) layout(shown, toy.naturalWidth / toy.naturalHeight);
    },
    /**
     * Where the attachment and the words are, in pixels on the element: { x, y } of the middle, size, angle in
     * radians, `pivot`: the point it turns around, and `cm`: of one pixel. null: not there.
     */
    frames() {
      const cm = (frontWidth - LEFT) / (element.clientWidth || 1);
      const frame = (pivot, along, width, height, rotation) => {
        const angle = rotation * Math.PI / 180;
        const [px, py] = [(pivot[0] - LEFT) / cm, (ceiling - pivot[1]) / cm];
        return { x: px + along / cm * Math.cos(angle), y: py + along / cm * Math.sin(angle), width: width / cm, height: height / cm, angle, pivot: [px, py], cm };
      };
      const picture = () => {
        const { lengthCm, rotation = 0, x = 0, y = 0 } = shown;
        return frame([THREAD.from + x - (1 - position) * TRAVEL, AXIS + y], lengthCm / 2, lengthCm, lengthCm * toy.naturalHeight / toy.naturalWidth, rotation);
      };
      return {
        picture: shown && shown.image === loaded ? picture() : null,
        words: words && frame([PLATE.left + words.x / CM, PLATE.top - words.y / CM], 0, words.width / CM, words.height / CM, words.rotation),
      };
    },
    /** { image, lengthCm, rotation, x, y, flipX, flipY }: drawn to scale with its base on the thread, unless moved; null: none. */
    setAttachment(attachment) {
      shown = attachment;
      // Only moved: no need to load the picture again
      if (attachment && attachment.image === loaded) {
        layout(attachment, toy.naturalWidth / toy.naturalHeight);
        return;
      }
      loaded = '';
      toy.style.display = 'none';
      layout(null);
      if (!attachment) return;
      toy.onload = () => {
        if (shown !== attachment) return;
        layout(attachment, toy.naturalWidth / toy.naturalHeight);
        toy.style.display = '';
        loaded = attachment.image;
      };
      toy.src = attachment.image;
    },
  };
}

/** Reads a pattern trace ("x,y x,y", 120 x 36, five seconds): the depth (0..1) at a moment. */
export function readTrace(plot) {
  const depths = plot.trim().split(/\s+/).map((point) => (36 - Number(point.split(',')[1])) / 36);
  return (seconds) => {
    const at = ((seconds % 5) / 5) * depths.length;
    const i = Math.floor(at);
    const from = depths[i];
    return from + (depths[(i + 1) % depths.length] - from) * (at - i);
  };
}
