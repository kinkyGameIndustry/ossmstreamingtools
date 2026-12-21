// The control panel's side of a viewer turn: camera, microphone, the viewer's camera and
// voice, and the chat. Nothing is captured until the performer presses a button here, or chose
// in Settings → Viewer links to start it at every turn.
import { createLiveMedia } from './live-media.js';
import { deviceOf, deviceProblem, isAutomatic } from './live-devices.js';
import { token } from './client.js';

const DEVICE_SETTINGS = `settings.html?section=links#token=${encodeURIComponent(token)}`;

const CONTROLS = `
  <p id="live-state" class="note" role="status"></p>
  <div class="live-views" hidden>
    <figure id="live-own" hidden><figcaption>You</figcaption></figure>
    <figure id="live-peer" hidden><img alt="Camera of the viewer"><figcaption>Viewer · only you see this</figcaption></figure>
  </div>
  <div class="small-buttons">
    <button type="button" id="live-camera" hidden></button>
    <button type="button" id="live-microphone" hidden></button>
    <button type="button" id="live-sound" hidden></button>
  </div>
  <p id="live-devices" class="muted"><span></span> <a href="${DEVICE_SETTINGS}">Camera and microphone settings</a></p>
  <p id="live-problem" role="alert"></p>
  <div id="live-chat" hidden><ul></ul>
    <form><select aria-label="Viewer" hidden></select><input type="text" maxlength="300" placeholder="Message to the viewer" aria-label="Message to the viewer" autocomplete="off"><button>Send</button></form>
  </div>`;

export function setupViewerLive({ post }) {
  const card = document.getElementById('viewer-live');
  card.querySelector('.panel-body').innerHTML = CONTROLS;
  const $ = (id) => document.getElementById(id);
  const peer = $('live-peer').querySelector('img');

  const timer = new Worker(new URL('./media-timer.js', import.meta.url));
  const waiting = new Map();
  let timers = 0;
  timer.onmessage = ({ data }) => { waiting.get(data)?.(); waiting.delete(data); };
  const media = createLiveMedia({
    exchange: (body) => post('media', body),
    wait: (ms) => new Promise((resolve) => { waiting.set(++timers, resolve); timer.postMessage({ id: timers, ms }); }),
    onPeer(picture) {
      if (picture) peer.src = picture;
      $('live-peer').hidden = !picture;
      showViews();
    },
  });
  $('live-own').prepend(media.video);

  let features = {};
  let turn = null;
  let autoTurn = null; // the turn for which everything automatic was started
  const started = new Set(); // what started by itself, and stops after the turn

  function showViews() {
    $('live-own').hidden = !media.camera;
    card.querySelector('.live-views').hidden = !media.camera && $('live-peer').hidden;
  }

  /** Whether a link offers this: the links together, or the one of `from`. */
  const offered = (name, from = features) => (name === 'camera' ? from.webcam
    : [name === 'microphone' ? 'performer' : 'viewer', 'both'].includes(from.audio));

  function update() {
    const { webcam, audio } = features;
    const hears = (side) => [side, 'both'].includes(audio);
    const button = (id, shown, on, texts) => {
      $(id).hidden = !shown;
      $(id).textContent = texts[on ? 1 : 0];
      $(id).setAttribute('aria-pressed', on);
    };
    button('live-camera', webcam, media.camera, ['Turn on my camera', 'Turn off my camera']);
    button('live-microphone', hears('performer'), media.microphone, ['Turn on my microphone', 'Mute my microphone']);
    button('live-sound', hears('viewer'), media.sound, ['Hear the viewer', 'Stop hearing the viewer']);
    $('live-devices').hidden = !webcam && audio === 'off';
    const automatic = ['camera', 'microphone', 'sound'].filter((name) => offered(name) && isAutomatic(name));
    $('live-devices').firstChild.textContent = automatic.length
      ? `Starts at every viewer turn: ${automatic.map((name) => ({ camera: 'your camera', microphone: 'your microphone', sound: 'the viewer’s voice' })[name]).join(', ')}.` : '';
    const without = turn ? ['camera', 'microphone'].filter((name) => media[name] && !offered(name, turn.offers)) : [];
    $('live-state').textContent = !turn ? 'No viewer has a turn.'
      : `${turn.user} has control${without.length ? ` · this link is without your ${without.join(' and ')}` : ''}`;
    media.run(media.camera || media.microphone || Boolean(turn && (turn.offers.viewerCam || media.sound)));
    showViews();
  }

  // One at a time: a turn can end while the camera is still starting
  let last = Promise.resolve();
  const turnOn = (name, on, wanted = () => true) => (last = last.then(async () => {
    if (!wanted() || media[name] === on) return;
    $('live-problem').textContent = '';
    try {
      if (name === 'sound') media.setSound(on);
      else {
        await (name === 'camera' ? media.setCamera : media.setMicrophone)(on, deviceOf(name));
        // Tell the server at once, also when nothing else keeps the exchange going
        if (name === 'camera' && !on) await post('media', { frame: null });
      }
    } catch (error) {
      $('live-problem').textContent = deviceProblem(name, error);
    }
    update();
  }));
  for (const name of ['camera', 'microphone', 'sound']) {
    $(`live-${name}`).onclick = () => {
      started.delete(name); // the performer decides now
      turnOn(name, !media[name]);
    };
  }

  /** Starts what is set to automatic when a viewer takes their turn, and stops it afterwards. */
  function followTurn(active) {
    if (autoTurn && active?.id !== autoTurn) {
      autoTurn = null;
      for (const name of started) turnOn(name, false, () => !started.has(name));
      started.clear();
    }
    if (!active?.connected || autoTurn) return;
    autoTurn = active.id;
    for (const name of ['camera', 'microphone', 'sound']) {
      if (!offered(name, active.offers) || !isAutomatic(name) || media[name]) continue;
      started.add(name);
      turnOn(name, true, () => started.has(name));
    }
  }

  // ---- Chat
  const chat = $('live-chat');
  const list = chat.querySelector('ul');
  const form = chat.querySelector('form');
  const [who, text] = [form.querySelector('select'), form.querySelector('input')];
  let chats = [];
  let shown = '';
  function showChat() {
    const current = chats.find(({ id }) => id === who.value);
    const key = JSON.stringify([current?.id, current?.chat.at(-1)?.n]);
    if (key === shown) return;
    shown = key;
    list.replaceChildren(...(current?.chat ?? []).map((message) => {
      const row = document.createElement('li');
      row.className = message.from;
      row.textContent = message.text;
      return row;
    }));
    list.scrollTop = list.scrollHeight;
  }
  who.onchange = showChat;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (!text.value.trim()) return;
    try {
      await post('control-chat', { id: who.value, text: text.value });
      text.value = '';
      $('live-problem').textContent = '';
    } catch (error) { $('live-problem').textContent = error.message; }
  };

  return function render(snapshot) {
    const next = snapshot.viewer ?? {};
    const changed = JSON.stringify(next) !== JSON.stringify(features);
    features = next;
    const any = features.webcam || features.viewerCam || features.audio !== 'off' || features.chat;
    card.hidden = !any;
    const before = turn?.id;
    const active = (snapshot.controls ?? []).find((c) => c.status === 'active') ?? null;
    turn = active?.connected ? active : null;
    if (changed) for (const name of ['camera', 'microphone', 'sound']) if (!offered(name)) turnOn(name, false);
    followTurn(active);
    if (changed || before !== turn?.id) update();

    chats = (snapshot.controls ?? []).filter((c) => c.offers.chat && ['ready', 'active'].includes(c.status) && c.opened);
    chat.hidden = !chats.length;
    const ids = chats.map(({ id }) => id).join();
    if (who.dataset.ids !== ids) {
      const selected = who.value;
      who.dataset.ids = ids;
      who.replaceChildren(...chats.map((c) => new Option(c.user, c.id)));
      if (chats.some(({ id }) => id === selected)) who.value = selected;
      who.hidden = chats.length < 2;
    }
    showChat();
  };
}
