// Server side of the two languages (see public/i18n.js). The server's own
// texts (terminal log lines, the panel's status and error messages) follow the
// `language` setting; texts for a tipper's control page follow that viewer's
// own language, passed explicitly as `t(text, params, lang)`.

import '../public/i18n/nl-server.js';
import { followServerLang, normalizeLang, DEFAULT_LANGUAGE } from '../public/i18n.js';

export { t, getLang, normalizeLang, LANGUAGES, DEFAULT_LANGUAGE } from '../public/i18n.js';

/** Set the server language from the configuration ('en' when missing or unknown). */
export function setServerLang(lang) {
  followServerLang(normalizeLang(lang) ?? DEFAULT_LANGUAGE);
}
