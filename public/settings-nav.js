const groups = [
  ['Devices', [
    ['toys', 'OSSM & Toys', 'M9 3v5m6-5v5M7 8h10v4a5 5 0 0 1-10 0zM12 17v4'],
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
    ['forward', 'Other programs', 'M4 12h14m-5-5 5 5-5 5M21 5v14'],
  ]],
  ['Your settings', [
    ['backup', 'Shows & backup', 'M12 3v11m-4-4 4 4 4-4M4 15v5h16v-5'],
  ]],
  ['OSSM maintenance', [
    ['code', 'Control code', 'M8 11V7a4 4 0 0 1 8 0v4M5 11h14v10H5zM12 15v2'],
    ['firmware', 'OSSM firmware', 'M7 7h10v10H7zM10 10h4v4h-4zM9 3v4m6-4v4M9 17v4m6-4v4M3 9h4m-4 6h4m10-6h4m-4 6h4'],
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
  for (const [title, items] of groups) {
    const label = document.createElement('strong');
    nav.append(label);
    const group = document.createElement('optgroup');
    picker.append(group);
    label.textContent = title;
    group.label = title;
    for (const [key, name, icon] of items) {
      const section = document.getElementById('page-' + key);
      const button = document.createElement('button');
      button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icon}"/></svg><span></span>`;
      button.setAttribute('aria-controls', section.id);
      button.onclick = () => select(key);
      nav.append(button);
      const option = new Option(name, key);
      group.append(option);
      button.lastChild.textContent = name;
      pages.set(key, { section, button });
    }
  }
  nav.setAttribute('aria-label', 'Settings');
  picker.setAttribute('aria-label', 'Category');
  picker.onchange = () => select(picker.value);
  const initial = new URLSearchParams(location.search).get('section');
  // Legacy connection links open the device setup too.
  select(pages.has(initial) ? initial : 'toys');

  /** Removes a category that this version of the app does not have. */
  showError.hide = (key) => {
    const page = pages.get(key);
    if (!page) return;
    page.section.hidden = true;
    page.button.remove();
    picker.querySelector(`option[value="${key}"]`)?.remove();
    pages.delete(key);
    if (active === key) { active = null; select('comfort'); }
  };
  return showError;

  function showError(message) {
    if (/^Tip menu/i.test(message)) {
      select('tips');
      const index = Number(message.match(/(?:row|line|item) (\d+)/i)?.[1]) - 1;
      const item = document.getElementById('menu').children[index];
      item?.scrollIntoView({ block: 'center' });
    } else if (/^Goal/i.test(message)) {
      select('goals');
      document.getElementById('goals').children[Number(message.match(/\d+/)?.[0]) - 1]?.scrollIntoView({ block: 'center' });
    } else if (/^Show/i.test(message)) select('backup');
    else if (/^(Attachment|Viewer links)/i.test(message)) select('links');
    else if (/^OBS overlay/i.test(message)) select('overlay');
    else if (/^Other programs/i.test(message)) select('forward');
    else if (/^Idle pattern/i.test(message)) select('behavior');
    else if (/^Comfort/i.test(message)) select('comfort');
    else if (/^Connection:.*(Events API|room name)/i.test(message)) select('sites');
    else if (/^(Connection|Toys):/i.test(message)) select('toys');
  }
}
