// Pictures for the OBS overlay: reads a file and makes it small enough to keep in the settings.
import { MAX_PICTURE } from './overlay-layout.js';

const asDataUrl = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(new Error('This file could not be read.'));
  reader.readAsDataURL(file);
});

/** Returns { id, name, image, ratio, still }. `still`: an animation that was too large to keep moving. */
export async function readPicture(file) {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('This file is not a picture the browser can open.'); });
  const picture = {
    id: Array.from(crypto.getRandomValues(new Uint8Array(6)), (byte) => byte.toString(16).padStart(2, '0')).join(''),
    name: file.name.replace(/\.[^.]*$/, '').slice(0, 40) || 'Picture',
    ratio: bitmap.width / bitmap.height,
    still: false,
  };
  // Drawing it again would stop an animation
  if (['image/gif', 'image/webp'].includes(file.type)) {
    const image = await asDataUrl(file);
    if (image.length <= MAX_PICTURE) return { ...picture, image };
    picture.still = file.type === 'image/gif';
  }
  const canvas = document.createElement('canvas');
  for (let size = 1920; size >= 120; size *= .8) {
    const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const image = canvas.toDataURL('image/webp', .88);
    if (image.length <= MAX_PICTURE) return { ...picture, image };
  }
  throw new Error('This picture could not be made small enough.');
}
