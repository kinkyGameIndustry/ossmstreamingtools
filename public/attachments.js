import { createMachine } from './machine-view.js';
import { infoButton, infoHtml } from './info.js';
import { cleanPlacement, cleanWording, FONTS, motorLook, PLACEMENT, WORDING } from './overlay-layout.js';
import { placeFrames } from './place-frame.js';
import { placeSlider } from './place-slider.js';
import { el } from './step-editor.js';

const MAX_ITEMS = 12;
// Fits in one message to the viewer, also through the overlay helper (64 kB per frame)
const MAX_CHARS = 56_000;

/** Makes a plain background transparent: everything like the corner colour that touches the edge. */
export function clearBackground({ data, width, height }) {
  const corners = [0, width - 1, (height - 1) * width, width * height - 1].map((p) => [...data.subarray(p * 4, p * 4 + 4)]);
  const [r, g, b, a] = corners[0];
  const near = (p, limit) => Math.hypot(data[p * 4] - r, data[p * 4 + 1] - g, data[p * 4 + 2] - b) < limit;
  if (a < 250 || corners.some((c) => c[3] < 250 || Math.hypot(c[0] - r, c[1] - g, c[2] - b) > 30)) return;
  const seen = new Uint8Array(width * height);
  const stack = [];
  const visit = (p) => { if (!seen[p] && near(p, 42)) { seen[p] = 1; stack.push(p); } };
  for (let x = 0; x < width; x++) { visit(x); visit((height - 1) * width + x); }
  for (let y = 0; y < height; y++) { visit(y * width); visit(y * width + width - 1); }
  while (stack.length) {
    const p = stack.pop();
    data[p * 4 + 3] = 0;
    const x = p % width;
    if (x) visit(p - 1);
    if (x < width - 1) visit(p + 1);
    if (p >= width) visit(p - width);
    if (p < width * (height - 1)) visit(p + width);
  }
}

/** The part of the image that is not transparent, or null when there is none. */
export function visibleBox({ data, width, height }) {
  let left = width; let top = height; let right = -1; let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < 24) continue;
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
  }
  return right < 0 ? null : { left, top, width: right - left + 1, height: bottom - top + 1 };
}

function canvas(width, height) {
  const node = document.createElement('canvas');
  node.width = Math.max(1, Math.round(width));
  node.height = Math.max(1, Math.round(height));
  return [node, node.getContext('2d', { willReadFrequently: true })];
}

function encode(source) {
  for (let width = 640; width >= 80; width *= .8) {
    const scale = Math.min(1, width / source.width, 320 / source.height);
    const [out, context] = canvas(source.width * scale, source.height * scale);
    context.drawImage(source, 0, 0, out.width, out.height);
    const image = out.toDataURL('image/webp', .86);
    if (image.length <= MAX_CHARS) return image;
  }
  throw new Error('This image could not be made small enough.');
}

/** Cuts the picture out, lays it flat and makes it small. */
async function prepare(file) {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('This file is not a picture the browser can open.'); });
  const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
  const [full, context] = canvas(bitmap.width * scale, bitmap.height * scale);
  context.drawImage(bitmap, 0, 0, full.width, full.height);
  bitmap.close();
  const pixels = context.getImageData(0, 0, full.width, full.height);
  clearBackground(pixels);
  const box = visibleBox(pixels);
  if (!box) throw new Error('This picture is empty.');
  context.putImageData(pixels, 0, 0);
  const upright = box.height > box.width;
  const [cut, target] = canvas(upright ? box.height : box.width, upright ? box.width : box.height);
  if (upright) { target.translate(cut.width, 0); target.rotate(Math.PI / 2); } // the top ends up on the right
  target.drawImage(full, box.left, box.top, box.width, box.height, 0, 0, box.width, box.height);
  return encode(cut);
}

const mirrored = ({ flipX, flipY }) => `scale(${flipX ? -1 : 1}, ${flipY ? -1 : 1})`;
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (byte) => byte.toString(16).padStart(2, '0')).join('');

/** The attachments on the viewer links page: add pictures and choose the one viewers see. */
export function setupAttachments({ settings, markDirty, motorChanged }) {
  const root = document.getElementById('attachments');
  root.innerHTML = `<h3>Attachment on the OSSM ${infoHtml('the attachment', '<p>Add a picture of what is on the machine and choose which one viewers see moving on the control page. A side view on a plain or transparent background works best.</p><p>Only viewers with a control link see it, unless you show it in the OBS overlay. You can also switch it in the control panel.</p>')}</h3>
    <div class="attachment-preview"><div></div></div>
    <div class="attachment-list" role="radiogroup" aria-label="Attachment shown to viewers"></div>
    <div class="attachment-editor"></div>
    <p class="attachment-message" role="status"></p>
    <input type="file" accept="image/*" hidden>
    <h3>Your motor ${infoHtml('your motor', '<p>It looks the same on the viewer page and in your OBS overlay.</p><p>Drag the text in the preview above to move it, its round handle to turn it, and its edges to make it wider or higher.</p>')}</h3>
    <div class="motor-editor"></div>`;
  const $ = (selector) => root.querySelector(selector);
  const machine = createMachine({ rail: 'ossm-rail.webp', housing: 'ossm-housing.webp' });
  const layer = el('div', { className: 'place-layer' });
  $('.attachment-preview > div').append(machine.element, layer);
  const file = $('input[type=file]');
  const selected = () => settings().attachments.find(({ id }) => id === settings().attachment) ?? null;
  const say = (text = '') => { $('.attachment-message').textContent = text; };
  const change = () => { markDirty(); render(); };

  const frames = placeFrames(layer, [
    { name: 'Text', size: 'size', step: 1, handles: ['turn', 'n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw'],
      frame: () => machine.frames().words, values: () => settings().overlay.motor.text, set: (values) => placeWords(values) },
    { name: 'Attachment', size: 'lengthCm', step: .5, handles: ['turn', 'ne', 'se'],
      frame: () => machine.frames().picture, values: () => selected(), set: (values) => placePicture(values) },
  ], machine.holdScale);
  // A slow stroke shows how much room the attachment takes
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let moved = 0;
  let before = 0;
  function animate(now) {
    if (root.offsetParent) showMotor();
    // Still while you place something
    if (root.offsetParent && !frames.busy()) {
      moved += Math.min(100, now - before);
      machine.setPosition(still.matches ? .6 : .5 - .4 * Math.cos(moved / 900));
    }
    if (root.offsetParent) frames.draw();
    before = now;
    requestAnimationFrame(animate);
  }
  requestAnimationFrame(animate);

  // ---- The motor: the same settings as in the overlay editor
  let motorShown = '';
  function placeWords(values) {
    const { motor } = settings().overlay;
    motor.text = cleanWording({ ...motor.text, ...values });
    motorShown = JSON.stringify(motor);
    machine.setLook(motorLook(settings().overlay));
    showWording();
    markDirty();
    motorChanged();
  }
  function showMotor() {
    const overlay = settings()?.overlay;
    if (!overlay?.motor) return;
    machine.setLook(motorLook(overlay));
    const now = JSON.stringify(overlay.motor);
    if (now === motorShown) return;
    motorShown = now;
    drawMotor(overlay);
  }
  let showWording = () => {};
  function drawMotor(overlay) {
    const { motor } = overlay;
    motor.text = cleanWording(motor.text);
    motorShown = JSON.stringify(motor);
    // Saving replaces the settings, so a field asks for them when it is used
    const current = () => settings().overlay.motor;
    const wording = placeSlider('Size of the text', '%', WORDING.size, () => current().text.size, (size) => placeWords({ size }));
    const vertical = el('input', { type: 'checkbox', onchange: () => placeWords({ vertical: vertical.checked ? 1 : 0 }) });
    showWording = () => { wording.show(); vertical.checked = Boolean(current().text.vertical); };
    showWording();
    // Typing must not draw the fields again; a checkbox does, for its color
    const set = (key, value, redraw = false) => {
      current()[key] = value;
      if (!redraw) motorShown = JSON.stringify(current());
      markDirty();
      motorChanged();
    };
    const own = (key, text, color, first) => {
      const row = el('div', { className: 'motor-color' }, el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: Boolean(color), onchange: (event) => {
        set(key, event.target.checked ? first : '', true);
        showMotor();
        $(`.motor-color[data-key=${key}] input`).focus();
      } }), el('span', { textContent: `Own ${text}` })),
      ...(color ? [el('input', { type: 'color', value: color, label: text, oninput: (event) => set(key, event.target.value) })] : []));
      row.dataset.key = key;
      return row;
    };
    const font = el('select', { onchange: () => set('font', font.value) }, ...Object.entries(FONTS).map(([id, name]) => new Option(id === 'standard' ? 'Same as the overlay' : name, id)));
    font.value = motor.font;
    $('.motor-editor').replaceChildren(
      el('label', {}, 'Text on the motor', el('textarea', { rows: 2, maxLength: 40, value: motor.label, placeholder: 'Your name, for example', oninput: (event) => set('label', event.target.value) })),
      el('label', {}, 'Font', font),
      own('color', 'motor color', motor.color, overlay.accent), own('textColor', 'text color', motor.textColor, overlay.accent2),
      el('label', { className: 'check motor-color' }, el('input', { type: 'checkbox', checked: motor.vents, onchange: (event) => set('vents', event.target.checked) }), el('span', { textContent: 'Ventilation slots' })),
      el('label', { className: 'check motor-color' }, vertical, el('span', { textContent: 'Vertical text' })),
      el('div', { className: 'motor-words' }, wording.row, el('div', { className: 'attachment-actions' },
        el('button', { textContent: '⇆ Mirror left/right', onclick: () => placeWords({ flipX: 1 - current().text.flipX }) }),
        el('button', { textContent: '⇅ Mirror up/down', onclick: () => placeWords({ flipY: 1 - current().text.flipY }) }),
        el('button', { textContent: 'Reset text', onclick: () => placeWords(cleanWording()) }))));
  }

  function tile(item) {
    const label = document.createElement('label');
    label.className = 'attachment-tile';
    const radio = document.createElement('input');
    Object.assign(radio, { type: 'radio', name: 'attachment', value: item?.id ?? '', checked: settings().attachment === (item?.id ?? '') });
    radio.onchange = () => { settings().attachment = radio.value; say(); change(); $(`input[value="${radio.value}"]`).focus(); };
    const picture = document.createElement(item ? 'img' : 'span');
    if (item) Object.assign(picture, { src: item.image, alt: '' }).style.transform = mirrored(item);
    const name = document.createElement('span');
    name.className = 'attachment-name';
    name.textContent = item ? item.name : 'None';
    label.append(radio, picture, name);
    return label;
  }

  let showPlacement = () => {};
  function placePicture(values) {
    const item = selected();
    Object.assign(item, cleanPlacement({ ...item, ...values }));
    showPlacement();
    markDirty();
  }

  /** Every value of an attachment can be changed at any time: the picture itself stays as it is. */
  function editor(item) {
    const box = $('.attachment-editor');
    showPlacement = () => {};
    box.replaceChildren();
    if (!item) return;
    Object.assign(item, cleanPlacement(item));
    const size = placeSlider('Size', 'cm', PLACEMENT.lengthCm, () => item.lengthCm, (lengthCm) => placePicture({ lengthCm }));
    showPlacement = () => {
      machine.setAttachment(item);
      root.querySelector('.attachment-tile:has(:checked) img').style.transform = mirrored(item);
      size.show();
    };
    const name = el('input', { type: 'text', maxLength: 40, value: item.name, oninput: () => {
      item.name = name.value;
      root.querySelector('.attachment-tile:has(:checked) .attachment-name').textContent = name.value;
      markDirty();
    } });
    box.append(
      el('label', {}, 'Name', name), size.row,
      el('div', { className: 'attachment-actions' },
        el('button', { textContent: '⇆ Mirror left/right', onclick: () => placePicture({ flipX: 1 - item.flipX }) }),
        el('button', { textContent: '⇅ Mirror up/down', onclick: () => placePicture({ flipY: 1 - item.flipY }) }),
        el('button', { textContent: 'Reset position', onclick: () => {
          placePicture({ x: 0, y: 0, rotation: 0 });
        } }),
        el('button', { textContent: 'Remove', onclick: () => {
          if (!confirm(`Remove “${item.name}”?`)) return;
          settings().attachments = settings().attachments.filter((other) => other !== item);
          settings().attachment = '';
          change();
        } }), infoButton('placing the picture', 'Drag the frame in the preview above to move the picture, its round handle to turn it and its corners to resize it.')));
    showPlacement();
  }

  function render() {
    const { attachments } = settings();
    const add = document.createElement('button');
    Object.assign(add, { type: 'button', className: 'attachment-add', textContent: '+ Add attachment', disabled: attachments.length >= MAX_ITEMS });
    add.onclick = () => file.click();
    $('.attachment-list').replaceChildren(tile(null), ...attachments.map(tile), add);
    frames.select(selected() ? 'Attachment' : 'Text');
    if (!selected()) machine.setAttachment(null);
    editor(selected());
  }

  file.onchange = async () => {
    const [picture] = file.files;
    file.value = '';
    if (!picture) return;
    say('Preparing the picture…');
    try {
      const image = await prepare(picture);
      const item = { id: newId(), name: picture.name.replace(/\.[^.]*$/, '').slice(0, 40) || 'Attachment', ...cleanPlacement(), image };
      settings().attachments.push(item);
      settings().attachment = item.id;
      change();
      say('Drag the frame to place the picture. Points the wrong way? Use Mirror left/right. Then save.');
    } catch (error) {
      say(error.message);
    }
  };
  return render;
}
