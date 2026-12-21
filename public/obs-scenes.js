// Scenes in OBS: what can be set (shared by the app and the settings), and the overlay's side of it.
// OBS gives a Browser source `window.obsstudio`; changing scenes needs its page permission "Advanced".

export const SCENE_SECONDS = [3, 3600];
/** The level of "Advanced access to OBS" in the Browser source. */
export const CAN_SWITCH = 4;
const MAX_SCENES = 100;

export const sceneName = (value) => (typeof value === 'string' ? value.slice(0, 200) : '');
const whole = (value, min, max, fallback) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n ? Math.min(max, Math.max(min, n)) : fallback;
};

/** The scene of an action or goal: { name, seconds, at }. `at`: 'start' of the action, or as soon as the 'tip' comes in. */
export function cleanScene(input) {
  if (!input || typeof input !== 'object') return null;
  return { name: sceneName(input.name), seconds: whole(input.seconds, ...SCENE_SECONDS, 20), at: input.at === 'tip' ? 'tip' : 'start' };
}

/** The scene for every tip from a number of points: { name, seconds, from }, or null. */
export function cleanTipScene(input) {
  if (!input || typeof input !== 'object') return null;
  return { name: sceneName(input.name), seconds: whole(input.seconds, ...SCENE_SECONDS, 20), from: whole(input.from, 1, 1_000_000, 100) };
}

/** What an overlay reports about OBS. */
export const cleanReport = (input) => ({
  level: whole(input?.level, 0, 5, 0),
  scene: sceneName(input?.scene),
  scenes: (Array.isArray(input?.scenes) ? input.scenes : []).map(sceneName).filter(Boolean).slice(0, MAX_SCENES),
});

/** In the overlay: tells the app about the scenes of OBS, and returns what switches to one. Nothing happens outside OBS. */
export function connectObs({ obs = globalThis.obsstudio, target = globalThis, report, every = 10_000 }) {
  if (!obs?.getControlLevel) return () => {};
  const ask = (name) => new Promise((resolve) => {
    // OBS does not answer what this page may not ask
    const timer = setTimeout(resolve, 2000);
    obs[name]((answer) => { clearTimeout(timer); resolve(answer); });
  });
  let turn = 0;
  async function send() {
    const now = ++turn;
    const level = await ask('getControlLevel') ?? 0;
    const [scene, scenes] = level >= 2 ? await Promise.all([ask('getCurrentScene'), ask('getScenes')]) : [];
    // Only the newest answer counts
    if (now === turn) await report({ level, scene: scene?.name ?? '', scenes: scenes ?? [] });
  }
  const tell = () => send().catch(() => { /* the app is closed: the next report tries again */ });
  for (const event of ['obsSceneChanged', 'obsSceneListChanged']) target.addEventListener(event, tell);
  setInterval(tell, every);
  tell();
  return ({ name }) => { if (name) obs.setCurrentScene?.(name); };
}
