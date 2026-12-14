// Two languages: English (the default) and Dutch.
//
// English is the source text and the lookup key: t('Not started yet') returns
// 'Nog niet gestart' when the language is 'nl', and the English text otherwise.
// A text without a Dutch translation simply stays English. Placeholders in
// braces are filled in after translating: t('{user} bought {minutes} min', { user, minutes }).
//
// The Dutch texts live in ./i18n/nl-*.js, one file per part of the app; each
// calls addDutch({ English: 'Nederlands' }). The same module runs in the
// browser pages and in the Node server (src/i18n.js).
//
// HTML pages mark translatable elements with data-i18n (the element's English
// inner HTML is the key) and translatable attributes with
// data-i18n-attr="title,placeholder,aria-label" (each attribute's English value
// is the key). translatePage() swaps them; switching back restores the English.
//
// Note: public-remote/control.html gets this file inlined by src/remote/server.js
// (lines starting with "import" are dropped and "export " is removed), so keep
// it free of other imports and top-level side effects outside the browser check.

export const LANGUAGES = { en: 'English', nl: 'Nederlands' };
export const DEFAULT_LANGUAGE = 'en';

const dutch = Object.create(null);
let current = DEFAULT_LANGUAGE;
let forced = false;
const originals = new WeakMap(); // element -> { attribute: English value }
const STORAGE_KEY = 'ossm-lang';
const inBrowser = typeof document !== 'undefined';

// Classic (non-module) scripts such as pattern-help.js reach the functions
// through this global. Call it lazily: module scripts run after classic ones.
if (inBrowser) globalThis.i18n = { t: (...args) => t(...args), getLang: () => current };

export function addDutch(entries) {
  Object.assign(dutch, entries);
}

/** 'en' or 'nl' for a supported language (also 'nl-BE', 'en-US'), else null. */
export function normalizeLang(value) {
  const lang = String(value ?? '').toLowerCase().slice(0, 2);
  return lang in LANGUAGES ? lang : null;
}

export function getLang() {
  return current;
}

/** Translate `text` into `lang` (the current language by default). */
export function t(text, params, lang = current) {
  if (text === null || text === undefined) return text;
  let out = String(text);
  if (lang === 'nl') out = dutch[out] ?? out;
  if (params) out = out.replace(/\{(\w+)\}/g, (match, key) => (key in params ? String(params[key]) : match));
  return out;
}

/** Whether `text` has a Dutch translation. */
export function hasDutch(text) {
  return text in dutch;
}

/**
 * Pick the language a page starts in: a `lang` URL parameter (in the hash or
 * the query) wins and stays fixed; otherwise the language last chosen in this
 * browser; otherwise, with `browser: true`, the browser's own language.
 */
export function initLang({ browser = false } = {}) {
  if (!inBrowser) return current;
  const fromUrl = normalizeLang(new URLSearchParams(location.hash.slice(1)).get('lang'))
    ?? normalizeLang(new URLSearchParams(location.search).get('lang'));
  let stored = null;
  try { stored = normalizeLang(localStorage.getItem(STORAGE_KEY)); } catch { /* storage blocked */ }
  const fromBrowser = browser ? (navigator.languages ?? [navigator.language]).map(normalizeLang).find(Boolean) : null;
  forced = Boolean(fromUrl);
  apply(fromUrl ?? stored ?? fromBrowser ?? DEFAULT_LANGUAGE, { store: false });
  return current;
}

/** Switch language, translate the page and remember the choice in this browser. */
export function setLang(lang) {
  return apply(lang, { store: true });
}

/** The server's language setting: followed unless the URL fixes the language. */
export function followServerLang(lang) {
  if (forced) return false;
  return apply(lang, { store: true });
}

function apply(lang, { store }) {
  const next = normalizeLang(lang);
  if (!next) return false;
  const changed = next !== current;
  current = next;
  if (!inBrowser) return changed;
  document.documentElement.lang = next;
  if (store) {
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* storage blocked */ }
  }
  translatePage();
  if (changed) window.dispatchEvent(new CustomEvent('langchange', { detail: next }));
  return changed;
}

const normalizeKey = (html) => html.trim().replace(/\s+/g, ' ');

/** Translate every data-i18n element and data-i18n-attr attribute under `root`. */
export function translatePage(root = inBrowser ? document : null) {
  if (!root) return;
  for (const el of root.querySelectorAll('[data-i18n]')) {
    if (!el.dataset.i18n) el.dataset.i18n = normalizeKey(el.innerHTML);
    el.innerHTML = t(el.dataset.i18n);
  }
  for (const el of root.querySelectorAll('[data-i18n-attr]')) {
    let saved = originals.get(el);
    if (!saved) originals.set(el, saved = {});
    for (const name of el.dataset.i18nAttr.split(',').map((s) => s.trim()).filter(Boolean)) {
      if (!(name in saved)) saved[name] = el.getAttribute(name) ?? '';
      el.setAttribute(name, t(saved[name]));
    }
  }
  if (root === document) {
    const title = document.querySelector('title[data-i18n]');
    if (title) document.title = title.textContent;
  }
}

/**
 * A small EN | NL switch. `onChoose(lang)` runs when the user picks a language
 * (by default it just calls setLang). Returns the element.
 */
export function languageSwitch(onChoose = setLang) {
  const box = document.createElement('span');
  box.className = 'lang-switch';
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Language / Taal');
  const render = () => {
    for (const button of box.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.value === current));
    }
  };
  for (const lang of Object.keys(LANGUAGES)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.value = lang;
    button.textContent = lang.toUpperCase();
    button.title = LANGUAGES[lang];
    button.addEventListener('click', () => onChoose(lang));
    box.append(button);
  }
  render();
  window.addEventListener('langchange', render);
  return box;
}
