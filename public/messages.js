/** Fill the named placeholders in a message. */
export function formatMessage(text, params) {
  if (text == null) return text;
  return String(text).replace(/\{(\w+)\}/g, (match, key) => (params && key in params ? String(params[key]) : match));
}
