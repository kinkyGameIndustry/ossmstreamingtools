// Every page: ⓘ explanations and the help texts of buttons.
import { setupInfo } from './info.js';

// Help texts shown after hovering a button for two seconds.
const descriptions = {
  'btn-pause': 'Pauses the machine and the timers. New tips keep coming in. Shortcut outside input fields: space.',
  'btn-stop': 'Turns the motor off. On the next start the machine calibrates again. Shortcut outside input fields: Esc.',
  'btn-resume': 'Opens the confirmation to start or resume. During calibration the OSSM moves.',
  'btn-skip': 'Skips the current action. A viewer turn moves to the end of the queue with its remaining time.',
  'page-backup': 'Switch between shows, and save your settings to a file.',
  'page-forward': 'Pass tips on to other programs, such as Streamer.bot for lights or chat messages.',
  'edit-dashboard': 'Move and resize the panels and manage layouts. Done keeps everything in place.',
  'btn-clear': 'Removes waiting actions after confirmation.',
  'btn-reset-goals': 'Resets the progress of the tip goals to zero after confirmation.',
  'obs-copy': 'Copies the full private link for the URL field of your OBS browser source.',
  'settings-link': 'Set comfort limits, tip actions, viewer links and the OBS overlay.',
  back: 'Go back to the controls. Save your changes first.',
  save: 'Saves all categories together. The changes take effect immediately.',
  reset: 'Discards all changes since the last save after confirmation.',
  'add-item': 'Add an action or a control link for a range of points.',
  'add-goal': 'Add a points goal or a tip range, with a reward in steps.',
  'depth-select-min': 'Selects the minimum depth. During an active depth test the OSSM moves to this point.',
  'depth-select-max': 'Selects the maximum depth. During an active depth test the OSSM moves to this point.',
  'control-approve': 'Creates a private link and puts the viewer in the queue.',
  'control-refuse': 'Refuses the request. The viewer gets no link.',
  'control-revoke': 'Ends the viewer turn and invalidates the private link.',
  'page-toys': 'Connect your OSSM and toys and choose which devices respond to tips.',
  'page-comfort': 'Limit speed, depth and stroke. The live depth test is here too.',
  'page-behavior': 'Choose how the OSSM reacts to pauses and an empty queue.',
  'page-tips': 'Link tip amounts to steps with movements and toys, or to a control link.',
  'page-goals': 'Set a points goal or a tip range, and build the reward from steps.',
  'page-links': 'Choose what a viewer with a link can do: modes, speed, range, toy patterns, camera, sound and chat.',
  'page-sites': 'Connect tip sources and set token values for each site.',
  'page-overlay': 'Choose a style, arrange the elements of your overlay and copy the OBS URL.',
};

setupInfo();

function describe(button) {
  if (button.matches('.info')) return undefined;
  if (button.id === 'share-toggle') return button.classList.contains('primary')
    ? 'Make the viewer server temporarily reachable via Cloudflare. Your panel stays local.'
    : 'Close the temporary connection and revoke all approved viewer links.';
  if (button.hasAttribute('data-tokens') || button.closest('#tip-form')) return 'Simulates a tip without payment. This can move the real machine.';
  if (button.closest('#code-form')) return 'Requests control with the six-digit code of the current machine start.';
  if (button.hasAttribute('data-copy')) return 'Copies a personal link. Only send it to the right viewer.';
  if (button.matches('.remove')) return 'Removes this item. Save to apply the change.';
  if (button.value === 'cancel') return 'Closes this window without starting.';
  if (button.value === 'confirm') return 'Confirms the start. The machine can move right away.';
  return descriptions[button.id || button.dataset.c || button.getAttribute('aria-controls')];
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
