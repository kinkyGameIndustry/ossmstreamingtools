// Settings → OBS overlay: the URL for OBS and the preview of the overlay.
import { token, overlayUrl, overlayWindowUrl } from './client.js';
import { sameAttachment, shownAttachment } from './overlay-layout.js';

const source = document.getElementById('obs-source');
source.innerHTML = `
  <label for="obs-url">URL for OBS</label>
  <button type="button" class="info" aria-label="About the OBS URL"></button>
  <template><p>In OBS, add a source of the type <strong>Browser</strong>, paste the full URL and set the size to <strong>1920 × 1080</strong>.</p>
    <p>To let tips switch scenes, set <strong>Page permissions</strong> of that source to <strong>Advanced access to OBS</strong>.</p></template>
  <label id="obs-site-label" hidden>Site for token amounts <select id="obs-site"></select></label>
  <div class="small-buttons">
    <textarea id="obs-url" readonly rows="2" spellcheck="false" aria-describedby="obs-note"></textarea>
    <button class="primary" id="obs-copy">Copy OBS URL</button>
  </div>
  <p id="obs-note">Private: never share this URL with viewers.</p>
  <span role="status" id="obs-feedback"></span>`;
const field = document.getElementById('obs-url');
const copy = document.getElementById('obs-copy');
const feedback = document.getElementById('obs-feedback');
const siteSelect = document.getElementById('obs-site');
const windowUrl = overlayWindowUrl();
let windowLink;
if (windowUrl) {
  const note = document.createElement('p');
  note.className = 'hint';
  note.innerHTML = 'Start <strong>OST Overlay.command</strong> first, or <a target="_blank" rel="noopener">open the overlay in a window</a> <button type="button" class="info" aria-label="About the overlay in the extension" data-info="A Browser source needs the OST overlay helper: OST Overlay.command or npm run overlay. The window is for OBS Window Capture with a green Chroma Key filter."></button>';
  windowLink = note.querySelector('a');
  source.append(note);
}

function updateObsUrl() {
  const site = siteSelect.value;
  field.value = token ? overlayUrl(site) : 'Open the panel via the link from the terminal.';
  if (windowLink) windowLink.href = overlayWindowUrl(site);
  feedback.textContent = '';
}

export function setOverlaySites(sites) {
  const selected = siteSelect.value;
  const labels = { chaturbate: 'Chaturbate', stripchat: 'Stripchat', bongacams: 'BongaCams', cam4: 'CAM4', myfreecams: 'MyFreeCams' };
  siteSelect.replaceChildren(new Option('Shared overlay', ''), ...sites.map((site) => new Option(labels[site] ?? site, site)));
  siteSelect.value = sites.includes(selected) ? selected : '';
  document.getElementById('obs-site-label').hidden = !sites.length;
  updateObsUrl();
}

let refreshPreview = () => {};
/**
 * The overlay as it looks in OBS, with the camera of the viewer page when that is switched on.
 * `settings()` gives the settings being edited; call the returned function after a change.
 */
export function setupObsPreview(container, settings) {
  container.innerHTML = '<div class="obs-preview"></div>';
  const frame = container.lastChild;
  let page = null;
  let attachment = null;
  let pictures = '';
  refreshPreview = () => {
    const draft = settings();
    if (!draft) return;
    const chosen = shownAttachment(draft.attachments.find(({ id }) => id === draft.attachment));
    // The same object each time would load the picture again at every change
    if (!sameAttachment(attachment, chosen)) attachment = chosen;
    // Only when they change: together they can be large
    const ids = draft.overlayPictures.map(({ id: picture }) => picture).join();
    if (page?.contentWindow && pictures !== ids) {
      pictures = ids;
      page.contentWindow.postMessage({ pictures: Object.fromEntries(draft.overlayPictures.map(({ id: picture, image: data }) => [picture, data])) }, location.origin);
    }
    page?.contentWindow?.postMessage({ overlay: draft.overlay, site: siteSelect.value, attachment }, location.origin);
  };
  const fit = () => { if (page) page.style.transform = `scale(${frame.clientWidth / 1920})`; };
  new ResizeObserver(() => {
    // Only connected while it is on screen: a browser allows few live connections
    const shown = frame.clientWidth > 0;
    if (shown && !page) {
      page = document.createElement('iframe');
      page.title = 'Preview of the OBS overlay';
      page.src = `overlay.html#${new URLSearchParams({ token, preview: 1 })}`;
      page.onload = () => { pictures = ''; refreshPreview(); };
      frame.prepend(page);
    } else if (!shown && page) {
      page.remove();
      page = null;
    }
    fit();
  }).observe(frame);
  return () => refreshPreview();
}

addEventListener('storage', event => { if (event.key === 'ost.helperPort') updateObsUrl(); });
siteSelect.onchange = () => { updateObsUrl(); refreshPreview(); };
updateObsUrl();
field.onclick = () => field.select();
copy.disabled = !token;
copy.onclick = async () => {
  try {
    await navigator.clipboard.writeText(field.value);
    feedback.textContent = 'Copied. Paste the URL into OBS.';
  } catch {
    field.focus();
    field.select();
    feedback.textContent = 'The URL is selected. Copy with ⌘C or Ctrl+C.';
  }
};
