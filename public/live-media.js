// Camera and sound between the control panel and the viewer page. Small JPEG pictures and
// 16 kHz speech travel in ordinary requests, through the same server or tunnel as the rest
// of the page: the two sides never learn each other's network address.
// The viewer page inlines this file, so it has no imports.

const VOICE_RATE = 16000;
const MAX_PICTURE = 60000;

export function encodeVoice(samples) {
  let text = '';
  for (const sample of samples) {
    // 8-bit mu-law
    const value = Math.max(-1, Math.min(1, sample));
    const level = Math.round(127 * Math.log1p(255 * Math.abs(value)) / Math.log(256));
    text += String.fromCharCode(value < 0 ? 127 - level : 128 + level);
  }
  return btoa(text);
}

export function decodeVoice(data) {
  return Float32Array.from(atob(data), (char) => {
    const code = char.charCodeAt(0);
    const level = code < 128 ? 127 - code : code - 128;
    return (code < 128 ? -1 : 1) * (256 ** (level / 127) - 1) / 255;
  });
}

/**
 * `exchange(body)` sends { frame?, audio?, since } and resolves with what the other side sent:
 * { live, frame?, audio: [], seq }. `onPeer(picture | null)` shows the other camera.
 */
export function createLiveMedia({ exchange, wait, onPeer }) {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  const canvas = document.createElement('canvas');
  let camera = null;
  let microphone = null; // { stream, source, processor }
  let context = null;
  let sound = false;
  let playAt = 0;
  let voice = [];
  let running = false;
  let since = 0;
  let quality = 0.6;
  let clear = false; // tell the other side that the camera went off

  function audioContext() {
    if (!context) {
      context = new AudioContext();
      // Without a click on the page the browser may hold the sound back until there is one
      for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => context.resume());
    }
    context.resume();
    return context;
  }

  function takePicture() {
    const { videoWidth, videoHeight } = video;
    if (!videoWidth) return undefined;
    const scale = Math.min(1, 640 / Math.max(videoWidth, videoHeight));
    canvas.width = Math.round(videoWidth * scale);
    canvas.height = Math.round(videoHeight * scale);
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    const picture = canvas.toDataURL('image/jpeg', quality);
    if (picture.length > MAX_PICTURE) {
      quality = Math.max(0.2, quality - 0.1);
      return undefined;
    }
    if (picture.length < MAX_PICTURE / 2) quality = Math.min(0.7, quality + 0.02);
    return picture;
  }

  function play(chunk) {
    if (!sound || !context) return;
    const samples = decodeVoice(chunk);
    const buffer = context.createBuffer(1, samples.length, VOICE_RATE);
    buffer.copyToChannel(samples, 0);
    const now = context.currentTime;
    if (playAt < now) playAt = now + 0.2;
    if (playAt > now + 1.5) return; // fell behind: skip instead of growing the delay
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.start(playAt);
    playAt += buffer.duration;
  }

  async function loop() {
    while (running) {
      const started = performance.now();
      const body = { since };
      if (camera) body.frame = takePicture();
      else if (clear) { body.frame = null; clear = false; }
      if (voice.length) { body.audio = encodeVoice(voice); voice = []; }
      try {
        const answer = await exchange(body);
        if (!running) break;
        since = answer.seq ?? since;
        if (answer.frame !== undefined) onPeer(answer.frame);
        for (const chunk of answer.audio ?? []) play(chunk);
      } catch {
        onPeer(null);
        await wait(1500);
      }
      await wait(Math.max(20, 130 - (performance.now() - started)));
    }
  }

  const stopTracks = (stream) => { for (const track of stream?.getTracks() ?? []) track.stop(); };

  return {
    video,
    get camera() { return Boolean(camera); },
    get microphone() { return Boolean(microphone); },
    get sound() { return sound; },

    run(on) {
      if (running === on) return;
      running = on;
      if (on) loop();
      else onPeer(null);
    },

    async setCamera(on, deviceId) {
      stopTracks(camera);
      clear = Boolean(camera);
      camera = null;
      video.srcObject = null;
      if (!on) return;
      camera = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) },
      });
      video.srcObject = camera;
      await video.play();
    },

    async setMicrophone(on, deviceId) {
      if (microphone) {
        stopTracks(microphone.stream);
        microphone.source.disconnect();
        microphone.processor.disconnect();
      }
      microphone = null;
      voice = [];
      if (!on) return;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) },
      });
      const audio = audioContext();
      const source = audio.createMediaStreamSource(stream);
      // Deprecated but everywhere; an AudioWorklet needs a script file the viewer page may not load
      const processor = audio.createScriptProcessor(4096, 1, 1);
      const step = audio.sampleRate / VOICE_RATE;
      processor.onaudioprocess = ({ inputBuffer }) => {
        const input = inputBuffer.getChannelData(0);
        for (let at = 0; at + step <= input.length; at += step) {
          let sum = 0;
          const from = Math.floor(at);
          const to = Math.max(from + 1, Math.floor(at + step));
          for (let i = from; i < to; i++) sum += input[i];
          voice.push(sum / (to - from));
        }
        // At most 0.7 s waits for a slow connection
        if (voice.length > VOICE_RATE * 0.7) voice = voice.slice(-VOICE_RATE * 0.7);
      };
      source.connect(processor);
      processor.connect(audio.destination);
      microphone = { stream, source, processor };
    },

    setSound(on) {
      sound = on;
      if (on) audioContext();
    },
  };
}
