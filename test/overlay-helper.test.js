import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

async function freePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  server.close();
  await once(server, 'close');
  return port;
}

test('the overlay helper passes on everything the overlay needs, also large pictures', { timeout: 15000 }, async (t) => {
  const [port, viewerPort] = [await freePort(), await freePort()];
  const helper = spawn(process.execPath, ['src/overlay-helper.js'], { cwd: ROOT, env: { ...process.env, PORT: port, VIEWER_PORT: viewerPort } });
  t.after(() => helper.kill());
  for await (const text of helper.stdout) if (String(text).includes('OST overlay helper on')) break;

  // Every module and picture that the overlay page loads
  const page = readFileSync(`${ROOT}/public/overlay.html`, 'utf8');
  const files = [...page.matchAll(/from '\.\/([^']+)'/g), ...page.matchAll(/'(ossm-[a-z]+\.webp)'/g)].map(([, file]) => file);
  assert.ok(files.length >= 7);
  for (const file of ['overlay.html', 'overlay-fonts.css', 'fonts/lobster.woff2', ...files]) {
    const response = await fetch(`http://127.0.0.1:${port}/${file}`);
    await response.arrayBuffer();
    assert.equal(response.status, 200, file);
  }

  const token = '0123456789abcdef0123';
  const socket = new WebSocket(`ws://127.0.0.1:${port}/push?token=${token}`, { headers: { origin: 'chrome-extension://abc' } });
  t.after(() => socket.close());
  await once(socket, 'open');
  const sent = { pictures: { one: 'x'.repeat(2_900_000) }, attachment: { lengthCm: 12 }, toys: [{ id: 'a', level: 0.4 }], snapshot: { n: 1 } };
  for (const event of Object.entries(sent)) socket.send(JSON.stringify(event));

  // It keeps them for an overlay that connects later
  let events = {};
  while (!events.snapshot) {
    const response = await fetch(`http://127.0.0.1:${port}/events?token=${token}`);
    if (!response.ok) { await response.arrayBuffer(); continue; }
    let text = '';
    const decoder = new TextDecoder();
    for await (const chunk of response.body) {
      text += decoder.decode(chunk, { stream: true });
      const blocks = text.split('\n\n').slice(0, -1);
      events = Object.fromEntries(blocks.map((block) => [block.match(/^event: (.*)/)[1], JSON.parse(block.match(/^data: (.*)/m)[1])]));
      if (events.snapshot) break;
    }
  }
  assert.deepEqual(events, sent);

  // The overlay in OBS reports its scenes; nothing else of the API is here
  const report = (key, path = 'obs') => fetch(`http://127.0.0.1:${port}/api/${path}`, { method: 'POST', headers: { 'x-token': key }, body: '{"level":4}' });
  const passed = new Promise((resolve) => { socket.addEventListener('message', ({ data }) => { const [event, body] = JSON.parse(data); if (event === 'obs') resolve(body); }); });
  assert.equal((await report('wrong')).status, 401);
  assert.equal((await report(token, 'pause')).status, 404);
  assert.equal((await report(token)).status, 200);
  assert.deepEqual(await passed, { level: 4 });
});

test('the helper download holds every file its own files need', async () => {
  const { readFile } = await import('node:fs/promises');
  const { posix } = await import('node:path');
  const root = new URL('../', import.meta.url);
  const build = await readFile(new URL('scripts/build-extension.js', root), 'utf8');
  const files = new Set(build.slice(build.indexOf("'OST Overlay.command', 'package.json'")).match(/'[^'\s]+\.(js|html|css|webp)'/g).map((name) => name.slice(1, -1)));
  assert.ok(files.has('src/overlay-helper.js') && files.size > 20);
  for (const file of files) {
    if (!/\.(js|html)$/.test(file)) continue;
    const source = await readFile(new URL(file, root), 'utf8');
    for (const [, path] of source.matchAll(/^\s*(?:import|export)\s[^;]*?from\s+'(\.[^']+)'/gm)) {
      assert.ok(files.has(posix.join(posix.dirname(file), path)), `${file} needs ${path}`);
    }
  }
});
