// Which camera and microphone this browser uses for viewer turns, and whether they start by
// themselves. Kept in the browser: device ids and permissions belong to this browser too.
export const DEVICES = {
  camera: { kind: 'videoinput', media: 'video' },
  microphone: { kind: 'audioinput', media: 'audio' },
};

export const deviceOf = (name) => localStorage.getItem(`ost.${DEVICES[name].kind}`) ?? '';
export const setDevice = (name, id) => localStorage.setItem(`ost.${DEVICES[name].kind}`, id);

/** `name`: camera, microphone or sound (hearing the viewer). */
export const isAutomatic = (name) => localStorage.getItem(`ost.auto.${name}`) === '1';
export const setAutomatic = (name, on) => localStorage.setItem(`ost.auto.${name}`, on ? '1' : '0');

/** The browser's own question, if it was not answered before. Returns the stream. */
export function openDevice(name) {
  if (!navigator.mediaDevices) throw new Error('This page has no access to cameras. Open it on 127.0.0.1 or over HTTPS.');
  const id = deviceOf(name);
  return navigator.mediaDevices.getUserMedia({ [DEVICES[name].media]: id ? { deviceId: { exact: id } } : true });
}

export function deviceProblem(name, error) {
  if (error.name === 'NotAllowedError') return `The browser blocks the ${name}. Allow it with the icon next to the address bar, then try again.`;
  if (['NotFoundError', 'OverconstrainedError'].includes(error.name)) return `The chosen ${name} was not found. Connect it, or choose another one in Settings → Viewer links.`;
  return `The ${name} does not work: ${error.message}`;
}

export async function fillDevices(name, select) {
  const devices = await navigator.mediaDevices?.enumerateDevices().catch(() => []) ?? [];
  const choices = devices.filter((device) => device.kind === DEVICES[name].kind && device.deviceId);
  const saved = deviceOf(name);
  select.replaceChildren(new Option('Default', ''), ...choices.map((device, i) => new Option(device.label || `Device ${i + 1}`, device.deviceId)));
  // A device that is unplugged now stays chosen
  if (saved && !choices.some(({ deviceId }) => deviceId === saved)) select.add(new Option('Chosen device · not connected', saved));
  select.value = saved;
}
