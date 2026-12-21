// Builds the browser extension for Chrome (and Edge, Brave…) and Firefox:
//
//   npm run build:extension
//
// -> dist/chrome/ and dist/firefox/ (load unpacked / as a temporary add-on)
//    dist/ost-chrome.zip and dist/ost-firefox.zip
//
// The extension holds the same app as the Node version: src/ for the engine,
// public/ for the pages. Extension pages may not run inline scripts, so the
// inline <script type="module"> blocks of the pages become files here.

import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { deflateSync } from 'node:zlib';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'));

// The cam sites whose chat the extension reads (content/tips.js knows each one)
const SITE_MATCHES = [
  '*://chaturbate.com/*', '*://*.chaturbate.com/*',
  '*://stripchat.com/*', '*://*.stripchat.com/*',
  '*://bongacams.com/*', '*://*.bongacams.com/*', '*://bongacams.net/*', '*://*.bongacams.net/*',
  '*://bongacams.org/*', '*://*.bongacams.org/*',
  '*://cam4.com/*', '*://*.cam4.com/*',
  '*://myfreecams.com/*', '*://*.myfreecams.com/*',
];

// The engine and what it needs; not the Node-only parts (web server, tunnel, viewer server)
const SOURCES = [
  'src/app.js', 'src/settings.js', 'src/lib', 'src/engine', 'src/sources', 'src/toys',
  'src/ossm/link.js', 'src/ossm/secure.js', 'src/ossm/firmware.js', 'src/server/api.js',
];

function manifest(browser) {
  const base = {
    manifest_version: 3,
    name: 'OSSM Streaming Tools',
    short_name: 'OST',
    version: pkg.version,
    description: 'Cam site tips move your OSSM: tip menu, goals, comfort limits and an OBS overlay, all in the browser.',
    icons: { 16: 'ext/icons/16.png', 48: 'ext/icons/48.png', 128: 'ext/icons/128.png' },
    action: { default_title: 'OSSM Streaming Tools', default_popup: 'ext/popup.html', default_icon: { 16: 'ext/icons/16.png', 48: 'ext/icons/48.png' } },
    // scripting: read tips in cam site tabs that were open before the control room started
    permissions: ['storage', 'scripting'],
    host_permissions: [
      // The OSSM on the local network (firmware upload) and the overlay helper
      'http://*/*',
      // Firmware releases
      'https://api.github.com/*', 'https://github.com/*',
      'https://objects.githubusercontent.com/*', 'https://release-assets.githubusercontent.com/*',
      // Chaturbate Events API
      'https://eventsapi.chaturbate.com/*',
      'https://webhook.xtoys.app/*',
      // The cam sites (the same as content_scripts), for tabs that were already open
      ...SITE_MATCHES,
    ],
    content_scripts: [{ matches: SITE_MATCHES, js: ['ext/content/tips.js'], run_at: 'document_idle' }],
  };
  if (browser === 'firefox') {
    base.browser_specific_settings = { gecko: {
      id: 'ost@ossm-streaming-tools',
      strict_min_version: '142.0',
      // Nothing leaves this computer except to the OSSM, GitHub (firmware) and Chaturbate's Events API
      data_collection_permissions: { required: ['none'] },
    } };
  } else {
    base.minimum_chrome_version = '116';
  }
  return base;
}

/** Moves inline module scripts into files: extension pages only run scripts from files. */
function extractScripts(html, name) {
  const scripts = [];
  const out = html.replace(/<script type="module">([\s\S]*?)<\/script>/g, (match, code) => {
    const file = `${name}.page${scripts.length || ''}.js`;
    scripts.push([file, code.replace(/^\n/, '')]);
    return `<script type="module" src="${file}"></script>`;
  });
  if (/<script(?![^>]*\bsrc=)[^>]*>/.test(out)) throw new Error(`${name}.html still has an inline script`);
  if (/\son[a-z]+="/i.test(out)) throw new Error(`${name}.html has an inline event handler`);
  return { html: out, scripts };
}

// ---- Icons: a pink rounded square with a white stroke bar, no image tools needed
function png(size) {
  const rows = [];
  const radius = size * 0.22;
  for (let y = 0; y < size; y++) {
    const row = [0];
    for (let x = 0; x < size; x++) {
      const cx = Math.min(x, size - 1 - x);
      const cy = Math.min(y, size - 1 - y);
      const corner = cx < radius && cy < radius && Math.hypot(radius - cx, radius - cy) > radius;
      const bar = x > size * 0.42 && x < size * 0.58 && y > size * 0.2 && y < size * 0.8;
      const knob = Math.hypot(x - size / 2, y - size * 0.62) < size * 0.16;
      if (corner) row.push(0, 0, 0, 0);
      else if (bar || knob) row.push(255, 255, 255, 255);
      else row.push(255, 79, 163, 255);
    }
    rows.push(Buffer.from(row));
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0)),
  ]);
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** The starting configuration: config.example.json without what only the Node app uses. */
async function defaultConfig() {
  const config = JSON.parse(await readFile(join(ROOT, 'config.example.json'), 'utf8'));
  delete config.server;
  config.tipMenu = config.tipMenu.filter((item) => item.type !== 'control');
  // Sites without a value use the reference token rates (defaultTokenValue in src/settings.js)
  config.sites = { ...(config.sites ?? {}) };
  config.sources = {
    chaturbate: { enabled: false, url: '' },
    pages: Object.fromEntries(['chaturbate', 'stripchat', 'bongacams', 'cam4', 'myfreecams'].map((site) => [site, { enabled: false, room: '' }])),
  };
  return config;
}

async function build(browser) {
  const out = join(DIST, browser);
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });

  for (const path of SOURCES) await cp(join(ROOT, path), join(out, path), { recursive: true });

  await mkdir(join(out, 'public'), { recursive: true });
  for (const file of await readdir(join(ROOT, 'public'), { withFileTypes: true })) {
    if (!file.isFile() || file.name === 'client.js' || file.name.startsWith('.')) continue;
    const source = join(ROOT, 'public', file.name);
    if (!file.name.endsWith('.html')) {
      await cp(source, join(out, 'public', file.name));
      continue;
    }
    const name = file.name.replace(/\.html$/, '');
    let { html, scripts } = extractScripts(await readFile(source, 'utf8'), name);
    if (name === 'panel') {
      // The control room hosts the engine
      html = html.replace('</head>', '<script type="module" src="../ext/host.js"></script>\n</head>');
      html = html.replace('<h1>OSSM Tip Control</h1>', '<h1>OST control room</h1>');

    }
    await writeFile(join(out, 'public', file.name), html);
    for (const [script, code] of scripts) await writeFile(join(out, 'public', script), code);
  }
  await cp(join(ROOT, 'public', 'fonts'), join(out, 'public', 'fonts'), { recursive: true });
  await cp(join(ROOT, 'extension', 'client.js'), join(out, 'public', 'client.js'));

  const ext = join(out, 'ext');
  await mkdir(join(ext, 'icons'), { recursive: true });
  for (const file of ['host.js', 'worker.js', 'popup.html', 'popup.js']) await cp(join(ROOT, 'extension', file), join(ext, file));
  await cp(join(ROOT, 'extension', 'content'), join(ext, 'content'), { recursive: true });
  for (const size of [16, 48, 128]) await writeFile(join(ext, 'icons', `${size}.png`), png(size));
  await writeFile(join(ext, 'default-config.json'), `${JSON.stringify(await defaultConfig(), null, 2)}\n`);
  await writeFile(join(out, 'manifest.json'), `${JSON.stringify(manifest(browser), null, 2)}\n`);

  const zip = join(DIST, `ost-${browser}.zip`);
  await rm(zip, { force: true });
  try {
    execFileSync('zip', ['-qr', zip, '.'], { cwd: out });
  } catch {
    console.warn(`(no zip program: ${browser} is only built as a folder)`);
  }
  console.log(`${browser}: ${out}`);
}

await build('chrome');
await build('firefox');

// A separate download for the optional local helper. Never bundle live configuration.
const helperZip = join(DIST, 'ost-helper.zip');
await rm(helperZip, { force: true });
execFileSync('zip', ['-qr', helperZip,
  'OST Overlay.command', 'package.json', 'src/overlay-helper.js',
  'src/remote/server.js', 'src/remote/tunnel.js', 'src/server/http.js', 'src/server/api.js',
  'src/server/ws-server.js', 'src/ossm/link.js', 'src/ossm/secure.js',
  'src/lib/bytes.js', 'src/lib/crypto.js', 'src/lib/emitter.js',
  'public-remote/control.html', 'public/machine-view.js', 'public/toy-patterns.js', 'public/live-media.js', 'public/info.js', 'public/info.css', 'public/ossm-rail.webp', 'public/ossm-housing.webp', 'public/messages.js',
  'public/overlay.html', 'public/overlay-amounts.js', 'public/overlay-layout.js', 'public/overlay-effects.js', 'public/overlay-sounds.js', 'public/obs-scenes.js', 'public/overlay-fonts.css', 'public/fonts', 'public/client.js',
], { cwd: ROOT });
console.log('Helper: ' + helperZip);
