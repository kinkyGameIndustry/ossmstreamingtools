// The sounds of a tip alert, made on the spot: no files, no licenses.
let audio = null;

/** Notes: [start, frequency, length, loudness, wave]. */
const TUNES = {
  chime: [[0, 880, .5, .7], [.12, 1318.5, .9, .7]],
  bell: [[0, 659.3, 1.8, .7], [0, 1318.5, 1.3, .35], [0, 1975.5, .8, .2], [0, 2637, .5, .12]],
  coin: [[0, 987.8, .09, .5, 'square'], [.08, 1318.5, .5, .5, 'square']],
  sparkle: [1046.5, 1318.5, 1568, 2093, 2637, 3136].map((note, i) => [i * .06, note, .35, .4]),
  pop: [[0, 300, .13, 1, 'sine', 900]],
  fanfare: [[0, 523.3, .16, .45, 'sawtooth'], [.15, 523.3, .1, .4, 'sawtooth'], [.25, 523.3, .1, .4, 'sawtooth'],
    ...[523.3, 659.3, 784, 1046.5].map((note) => [.36, note, .95, .26, 'sawtooth'])],
};

/** `volume` is 0 to 100. A browser may refuse sound until you click on the page; OBS does not. */
export function playSound(name, volume) {
  if (!Object.hasOwn(TUNES, name) || !(volume > 0) || document.hidden) return;
  audio ??= new AudioContext();
  audio.resume().catch(() => {});
  if (audio.state === 'suspended' && !navigator.userActivation?.hasBeenActive && !window.obsstudio) return;
  const begin = audio.currentTime + .02;
  const out = audio.createGain();
  out.gain.value = .35 * (volume / 100) ** 1.5;
  const soft = audio.createBiquadFilter();
  soft.frequency.value = 5200;
  soft.connect(out).connect(audio.destination);
  for (const [start, note, length, loud, wave = 'sine', slide] of TUNES[name]) {
    const tone = audio.createOscillator();
    const shape = audio.createGain();
    tone.type = wave;
    tone.frequency.setValueAtTime(note, begin + start);
    if (slide) tone.frequency.exponentialRampToValueAtTime(slide, begin + start + length);
    shape.gain.setValueAtTime(0, begin + start);
    shape.gain.linearRampToValueAtTime(loud, begin + start + .012);
    shape.gain.exponentialRampToValueAtTime(.0008, begin + start + length);
    tone.connect(shape).connect(soft);
    tone.start(begin + start);
    tone.stop(begin + start + length + .03);
  }
}
