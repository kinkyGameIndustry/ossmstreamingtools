import { token } from './client.js';
import { t, translatePage } from './i18n.js';
import './i18n/nl-panel.js';

const source = document.getElementById('obs-source');
source.innerHTML = `
  <label for="obs-url" data-i18n>URL for OBS · Browser source</label>
  <p data-i18n>In OBS, add a source of the type <strong>Browser</strong>. Paste the full URL and set the size to <strong>1920 × 1080</strong>.</p>
  <div class="small-buttons">
    <textarea id="obs-url" readonly rows="2" spellcheck="false" aria-describedby="obs-note"></textarea>
    <button class="primary" id="obs-copy" data-i18n>Copy OBS URL</button>
  </div>
  <p id="obs-note" data-i18n>Private · This URL contains your access code. Never share it with viewers.</p>
  <span role="status" id="obs-feedback"></span>`;
translatePage(source);
const field = document.getElementById('obs-url');
const copy = document.getElementById('obs-copy');
const feedback = document.getElementById('obs-feedback');
const url = new URL('/overlay.html', location.origin);
url.hash = new URLSearchParams({ token });
const showUrl = () => { field.value = token ? url.href : t('Open the panel via the link from the terminal.'); };
showUrl();
window.addEventListener('langchange', () => { showUrl(); feedback.textContent = ''; });
field.onclick = () => field.select();
copy.disabled = !token;
copy.onclick = async () => {
  try {
    await navigator.clipboard.writeText(field.value);
    feedback.textContent = t('Copied. Paste the URL into OBS.');
  } catch {
    field.focus();
    field.select();
    feedback.textContent = t('The URL is selected. Copy with ⌘C or Ctrl+C.');
  }
};

// Help texts shown after hovering a button for two seconds (English keys, translated when shown).
const descriptions = {
  'btn-pause': 'Pauses the machine and the timers. New tips keep coming in. Shortcut outside input fields: space.',
  'btn-stop': 'Turns the motor off. On the next start the machine calibrates again. Shortcut outside input fields: Esc.',
  'btn-resume': 'Opens the confirmation to start or resume. During calibration the OSSM moves.',
  'btn-skip': 'Skips the current action. A viewer turn moves to the end of the queue with its remaining time.',
  'btn-clear': 'Removes waiting actions after confirmation.',
  'btn-reset-goals': 'Resets the progress of the tip goals to zero after confirmation.',
  'obs-copy': 'Copies the full private link for the URL field of your OBS browser source.',
  'settings-link': 'Set comfort limits, tip actions, viewer links and the OBS overlay.',
  back: 'Go back to the controls. Save your changes first.',
  save: 'Saves all categories together. The changes take effect immediately.',
  reset: 'Discards all changes since the last save after confirmation.',
  'add-item': 'Add a new token range for a pattern or viewer turn.',
  'add-goal': 'Add another tip goal, optionally with a reward.',
  'depth-select-min': 'Selects the minimum depth. During an active depth test the OSSM moves to this point.',
  'depth-select-max': 'Selects the maximum depth. During an active depth test the OSSM moves to this point.',
  'control-approve': 'Creates a private link and puts the viewer in the queue.',
  'control-refuse': 'Refuses the request. The viewer gets no link.',
  'control-revoke': 'Ends the viewer turn and invalidates the private link.',
  'page-comfort': 'Limit speed, depth and stroke. The live depth test is here too.',
  'page-behavior': 'Choose how the OSSM reacts to pauses and an empty queue.',
  'page-tips': 'Link token amounts to patterns, duration and viewer control.',
  'page-goals': 'Set a goal amount and an optional reward.',
  'page-links': 'Choose who may take control, which patterns are available and how long links stay valid.',
  'page-sites': 'Set per platform how many points a token is worth.',
  'page-overlay': 'Copy the OBS URL and choose which information appears on screen.',
};

function describe(button) {
  if (button.id === 'share-toggle') return t(button.classList.contains('primary')
    ? 'Make the viewer server temporarily reachable via Cloudflare. Your panel stays local.'
    : 'Close the temporary connection and revoke all approved viewer links.');
  if (button.hasAttribute('data-tokens') || button.closest('#tip-form')) return t('Simulates a tip without payment. This can move the real machine.');
  if (button.closest('#code-form')) return t('Requests control with the six-digit code of the current machine start.');
  if (button.hasAttribute('data-copy')) return t('Copies a personal link. Only send it to the right viewer.');
  if (button.matches('.remove')) return t('Removes this item. Save to apply the change.');
  if (button.value === 'cancel') return t('Closes this window without starting.');
  if (button.value === 'confirm') return t('Confirms the start. The machine can move right away.');
  const help = descriptions[button.id || button.dataset.c || button.getAttribute('aria-controls')];
  return help && t(help);
}

const tip = document.createElement('div');
tip.id = 'button-help';
tip.setAttribute('role', 'tooltip');
tip.popover = 'manual';
document.body.append(tip);
let current, timer;
function hide() {
  clearTimeout(timer);
  if (!current) return;
  if (current.getAttribute('aria-describedby') === tip.id) current.removeAttribute('aria-describedby');
  current = null;
  tip.hidePopover();
}
function schedule(button) {
  if (current === button) return;
  hide();
  const help = describe(button);
  if (!help) return;
  current = button;
  timer = setTimeout(() => {
    if (!button.getClientRects().length) return hide();
    (button.closest('dialog') || document.body).append(tip);
    tip.textContent = help;
    button.setAttribute('aria-describedby', tip.id);
    tip.showPopover();
    const rect = button.getBoundingClientRect();
    const x = rect.left + (rect.width - tip.offsetWidth) / 2;
    tip.style.left = Math.max(10, Math.min(x, innerWidth - tip.offsetWidth - 10)) + 'px';
    tip.style.top = (rect.top > tip.offsetHeight + 14 ? rect.top - tip.offsetHeight - 8 : rect.bottom + 8) + 'px';
  }, 2000);
}
for (const event of ['pointerover', 'focusin']) {
  document.addEventListener(event, e => {
    const button = e.target.closest('button, #back, #settings-link');
    if (button && (event === 'focusin' ? button.matches(':focus-visible') : e.pointerType === 'mouse')) schedule(button);
  });
}
for (const event of ['pointerout', 'focusout']) {
  document.addEventListener(event, e => {
    if (current?.contains(e.target) && !current.contains(e.relatedTarget)) hide();
  });
}
for (const event of ['click', 'keydown', 'resize', 'blur']) window.addEventListener(event, hide);
window.addEventListener('scroll', () => {
  if (tip.matches(':popover-open') || !current?.matches(':hover')) hide();
});
