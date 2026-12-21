// ⓘ: an explanation that stays out of the way until you want it, with a mouse, keyboard or finger.
// In a page: <button type="button" class="info" aria-label="About torque" data-info="Text"></button>,
// or the same button followed by a <template> when the explanation has links or paragraphs.

/** A ⓘ button for pages that build their own elements. `about` completes "About …". */
export function infoButton(about, text) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'info';
  button.setAttribute('aria-label', `About ${about}`);
  button.dataset.info = text;
  return button;
}

export function setupInfo() {
  const tip = document.createElement('div');
  tip.id = 'info-tip';
  tip.popover = 'manual'; // "auto" would close the dialog or menu it is opened from
  let open = null; // the button it belongs to
  let pinned = false; // stays until it is closed: opened with a click, a tap or Enter
  let timer;

  function close() {
    clearTimeout(timer);
    if (!open) return;
    open.removeAttribute('aria-describedby');
    open = null;
    pinned = false;
    tip.remove();
  }
  function place() {
    if (!open) return;
    const at = open.getBoundingClientRect();
    if (!open.isConnected || (!at.width && !at.height)) return close();
    // Never over buttons that must stay in reach, such as STOP
    const bar = document.querySelector('[data-keep-visible]')?.getBoundingClientRect();
    const ceiling = bar && bar.top < innerHeight / 2 && at.top >= bar.bottom ? Math.max(0, bar.bottom) + 6 : 10;
    const floor = bar && bar.top >= innerHeight / 2 && at.bottom <= bar.top ? Math.min(innerHeight, bar.top) - 6 : innerHeight - 10;
    const [above, below] = [at.top - 8 - ceiling, floor - at.bottom - 8];
    tip.style.maxHeight = '';
    const under = tip.offsetHeight <= below || below >= above;
    tip.style.maxHeight = `${Math.max(60, under ? below : above)}px`;
    const [width, height] = [tip.offsetWidth, tip.offsetHeight];
    tip.style.left = `${Math.max(10, Math.min(at.left + at.width / 2 - width / 2, document.documentElement.clientWidth - width - 10))}px`;
    tip.style.top = `${under ? at.bottom + 8 : at.top - height - 8}px`;
  }
  function show(button, pin) {
    clearTimeout(timer);
    if (open !== button) {
      close();
      open = button;
      const rich = button.nextElementSibling?.matches('template') ? button.nextElementSibling : null;
      if (rich) tip.replaceChildren(rich.content.cloneNode(true));
      else tip.textContent = button.dataset.info;
      (rich ?? button).after(tip); // right after the button, so Tab goes to a link in it
      button.setAttribute('aria-describedby', tip.id);
      tip.showPopover();
      place();
    }
    pinned ||= pin;
  }
  const buttonAt = (event) => event.target.closest?.('button.info');

  document.addEventListener('pointerover', (event) => {
    if (event.pointerType !== 'mouse') return;
    const button = buttonAt(event);
    if (tip.contains(event.target) || (button && button === open)) return clearTimeout(timer);
    if (button && !pinned) {
      clearTimeout(timer);
      timer = setTimeout(show, 150, button, false);
    }
  });
  document.addEventListener('pointerout', (event) => {
    if (event.pointerType !== 'mouse' || pinned || (!buttonAt(event) && !tip.contains(event.target))) return;
    clearTimeout(timer);
    timer = setTimeout(close, 250); // long enough to move onto the explanation
  });
  document.addEventListener('focusin', (event) => {
    const button = buttonAt(event);
    if (button?.matches(':focus-visible')) show(button, false);
    else if (open && event.target !== open && !tip.contains(event.target)) close();
  });
  document.addEventListener('click', (event) => {
    const button = buttonAt(event);
    if (button) {
      event.preventDefault(); // also inside a label or a summary
      if (open === button && pinned) close();
      else show(button, true);
    } else if (!tip.contains(event.target)) close();
  });
  // The page keeps its own use of Escape, such as STOP
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') close(); }, true);
  addEventListener('resize', place);
  addEventListener('scroll', place, { capture: true, passive: true });
}

/** The same button for pages built from text. `html` is written by us, never by a viewer or a machine. */
export const infoHtml = (about, html) => `<button type="button" class="info" aria-label="About ${about}"></button><template>${html}</template>`;

/** Puts a ⓘ next to a label or a checkbox, or returns it as it is when there is nothing to explain. */
export function withInfo(node, about, text) {
  if (!text) return node;
  const row = document.createElement('div');
  row.className = 'with-info';
  row.append(node, infoButton(about, text));
  return row;
}
