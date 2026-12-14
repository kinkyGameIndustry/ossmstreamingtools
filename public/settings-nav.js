import { t } from './i18n.js';

const groups = [
  ['Machine', [
    ['comfort', 'Comfort limits', 'M12 3 4 6v5q0 6 8 10 8-4 8-10V6Z M9 12l2 2 4-5'],
    ['behavior', 'Behavior & queue', 'M4 6h5m4 0h7M4 12h10m4 0h2M4 18h2m4 0h10 M9 4v4h4V4zM14 10v4h4v-4zM6 16v4h4v-4z'],
  ]],
  ['Interaction', [
    ['tips', 'Tip menu', 'M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1'],
    ['goals', 'Tip goals', 'M21 12a9 9 0 1 1-9-9M17 12a5 5 0 1 1-5-5M12 12 21 3m-4 0v4h4'],
    ['links', 'Viewer links', 'M10 14l4-4M9 8l3-3a5 5 0 0 1 7 7l-3 3M15 16l-3 3a5 5 0 0 1-7-7l3-3'],
  ]],
  ['Stream', [
    ['sites', 'Sites', 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M3 12h18M12 3q-8 9 0 18 8-9 0-18'],
    ['overlay', 'OBS overlay', 'M3 4h18v13H3zM12 17v3m-4 0h8'],
  ]],
  ['General', [
    ['code', 'Control code', 'M8 11V7a4 4 0 0 1 8 0v4M5 11h14v10H5zM12 15v2'],
    ['firmware', 'OSSM firmware', 'M7 7h10v10H7zM10 10h4v4h-4zM9 3v4m6-4v4M9 17v4m6-4v4M3 9h4m-4 6h4m10-6h4m-4 6h4'],
    ['language', 'Language', 'M3 5h10M8 3v2m3 0q-1 6-7 10m2-6q2 4 7 6M12 21l4.5-10 4.5 10m-7.2-4h5.4'],
  ]],
];

export function setupNavigation(stopPreview) {
  const nav = document.getElementById('categories');
  const picker = document.getElementById('category');
  const pages = new Map();
  let active;
  function select(key) {
    if (!pages.has(key) || active === key) return;
    if (active === 'comfort') stopPreview();
    active = key;
    picker.value = key;
    for (const [id, { section, button }] of pages) {
      section.hidden = id !== key;
      if (id === key) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    const url = new URL(location.href);
    url.searchParams.set('section', key);
    history.replaceState(null, '', url);
    window.scrollTo(0, 0);
  }
  const texts = []; // [element, English text, property]
  for (const [title, items] of groups) {
    const label = document.createElement('strong');
    nav.append(label);
    const group = document.createElement('optgroup');
    picker.append(group);
    texts.push([label, title, 'textContent'], [group, title, 'label']);
    for (const [key, name, icon] of items) {
      const section = document.getElementById('page-' + key);
      const button = document.createElement('button');
      button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icon}"/></svg><span></span>`;
      button.setAttribute('aria-controls', section.id);
      button.onclick = () => select(key);
      nav.append(button);
      const option = new Option('', key);
      group.append(option);
      texts.push([button.lastChild, name, 'textContent'], [option, name, 'textContent']);
      pages.set(key, { section, button });
    }
  }
  const translate = () => {
    for (const [element, text, property] of texts) element[property] = t(text);
    nav.setAttribute('aria-label', t('Settings'));
    picker.setAttribute('aria-label', t('Category'));
  };
  translate();
  addEventListener('langchange', translate);
  picker.onchange = () => select(picker.value);
  const initial = new URLSearchParams(location.search).get('section');
  select(pages.has(initial) ? initial : 'comfort');

  // Validation messages come from the server in its language, English or Dutch.
  return function showError(message) {
    if (/^(Tipmenu|Tip menu)/i.test(message)) {
      select('tips');
      const index = Number(message.match(/(?:regel|row|line|item) (\d+)/i)?.[1]) - 1;
      const item = document.getElementById('menu').children[index];
      if (item) { item.open = true; item.scrollIntoView({ block: 'center' }); }
    } else if (/^(Goal|Doel)/i.test(message)) select('goals');
    else if (/^(Rustpatroon|Idle pattern)/i.test(message)) select('behavior');
    else if (/^Comfort/i.test(message)) select('comfort');
  };
}
