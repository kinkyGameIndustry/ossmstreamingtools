// Panel → OSSM: the attachments as small pictures. One click shows another one to viewers and
// in the overlay, also for a link that is already open.
import { token } from './client.js';
import { el } from './step-editor.js';

/** Returns render(snapshot.attachments): { version, selected }. The pictures come once per version. `shown(item)`: the one on the machine. */
export function setupAttachmentRow({ root, post, problem, shown = () => {} }) {
  let version = null; // of the pictures that are here
  let asking = false;
  let items = [];
  let state = null;
  const choice = (item) => {
    const name = item?.name || (item ? 'Attachment' : 'None');
    const button = el('button', { type: 'button', title: name, onclick: () => choose(item?.id ?? '') });
    if (item) {
      const image = el('img', { src: item.image, alt: '' });
      image.style.transform = `scale(${item.flipX ? -1 : 1}, ${item.flipY ? -1 : 1})`;
      button.append(image);
    }
    button.append(el('span', { textContent: name }));
    button.dataset.id = item?.id ?? '';
    return button;
  };
  function mark() {
    shown(items.find(({ id }) => id === state.selected) ?? null);
    for (const button of root.querySelectorAll('button')) button.setAttribute('aria-pressed', button.dataset.id === (state.selected ?? ''));
  }
  async function choose(id) {
    const before = state;
    if (id === (state.selected ?? '')) return;
    state = { ...state, selected: id };
    mark(); // at once; the next snapshot confirms it
    try { await post('attachments', { id }); } catch (error) {
      state = before;
      mark();
      problem(error.message);
    }
  }
  async function load() {
    asking = true;
    const wanted = state.version;
    try {
      const response = await fetch('/api/attachments', { headers: { 'x-token': token } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      ({ items } = await response.json());
      version = wanted;
      const settings = `settings.html?section=links#token=${encodeURIComponent(token)}`;
      root.replaceChildren(...(items.length ? [choice(null), ...items.map(choice)]
        : [el('a', { href: settings, textContent: 'Add a picture' })]));
      mark();
    } catch { /* the next snapshot asks again */ }
    asking = false;
  }
  return (next) => {
    if (!next) return;
    const changed = state?.selected !== next.selected;
    state = next;
    if (next.version !== version && !asking) load();
    else if (changed) mark();
  };
}
