import { readFile } from 'node:fs/promises';

// Serve only the message formatter from the app's public directory.
const file = new URL('../../public/messages.js', import.meta.url);

export async function serveMessageFile(pathname, res) {
  if (pathname !== '/messages.js') return false;
  const body = await readFile(file);
  res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' });
  res.end(body);
  return true;
}
