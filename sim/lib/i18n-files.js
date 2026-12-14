// The shared language files (public/i18n.js and the sim's Dutch texts) for the
// sim pages. Fixed paths only: nothing else from public/ is served.

import { readFile } from 'node:fs/promises';

const FILES = {
  '/i18n.js': new URL('../../public/i18n.js', import.meta.url),
  '/i18n/nl-sim.js': new URL('../../public/i18n/nl-sim.js', import.meta.url),
};

/** Serve `pathname` if it is one of the language files. Returns whether it did. */
export async function serveI18n(pathname, res) {
  const file = FILES[pathname];
  if (!file) return false;
  const body = await readFile(file);
  res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' });
  res.end(body);
  return true;
}
