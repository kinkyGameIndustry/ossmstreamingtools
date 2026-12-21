// OSSM Tip Control: cam site tips -> tip engine -> OSSM (encrypted WebSocket),
// plus an OBS overlay and a performer panel on a local web server.
//
//   node src/main.js [config.json]

import { readFile, writeFile, copyFile, access, rename } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createApp } from './app.js';
import { uploadNode } from './ossm/upload-node.js';
import { startHttpServer } from './server/http.js';
import { createTunnel } from './remote/tunnel.js';
import { startRemoteServer } from './remote/server.js';
import { formatMessage } from '../public/messages.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

async function loadConfig(path) {
  const exists = await access(path).then(() => true, () => false);
  if (!exists) {
    await copyFile(join(ROOT, 'config.example.json'), path);
    console.log(formatMessage('New configuration created: {path}', { path }));
  }
  const config = JSON.parse(await readFile(path, 'utf8'));
  config.server ??= {};
  if (!config.server.token) {
    config.server.token = randomBytes(18).toString('base64url');
    await writeFile(path, `${JSON.stringify(config, null, 2)}\n`);
  }
  return config;
}

/** The shows are next to the configuration, only for this user: they hold the names of tippers. */
async function loadShows(path) {
  const text = await readFile(path, 'utf8').catch((error) => { if (error.code === 'ENOENT') return null; throw error; });
  if (text === null) return null;
  try { return JSON.parse(text); } catch {
    await rename(path, `${path}.broken`);
    log('warn', formatMessage('The saved shows could not be read and were put aside as {path}', { path: `${path}.broken` }));
    return null;
  }
}

function log(level, message) {
  const time = new Date().toLocaleTimeString('en');
  (level === 'error' ? console.error : console.log)(`${time} [${level}] ${message}`);
}

async function main() {
  const configPath = resolve(process.argv[2] ?? join(ROOT, 'config.json'));
  const config = await loadConfig(configPath);

  // Write atomically, so a crash never leaves a half-written configuration
  const saveConfig = async () => {
    const tmp = `${configPath}.tmp`;
    await writeFile(tmp, `${JSON.stringify(config, null, 2)}\n`);
    await rename(tmp, configPath);
  };
  const showsPath = join(dirname(configPath), `${basename(configPath, '.json')}.shows.json`);
  const saveShows = async (data) => {
    const tmp = `${showsPath}.tmp`;
    await writeFile(tmp, JSON.stringify(data), { mode: 0o600 });
    await rename(tmp, showsPath);
  };
  const app = createApp({ config, saveConfig, log, upload: uploadNode, shows: await loadShows(showsPath), saveShows });
  const { link, engine } = app;

  // Diagnostics: OSSM_MOTION_LOG=<file> writes every motion sample (100/s) as
  // a JSON line, to examine how the machine moves without another connection
  // (the machine allows only a few).
  if (process.env.OSSM_MOTION_LOG) {
    const out = createWriteStream(process.env.OSSM_MOTION_LOG, { flags: 'a' });
    link.on('motion', (m) => out.write(`${JSON.stringify({ at: Date.now(), ...m })}\n`));
    log('warn', formatMessage('recording motion samples to {file}', { file: process.env.OSSM_MOTION_LOG }));
  }

  const { host = '127.0.0.1', port = 4747, token } = config.server;
  // The public control page for tippers: its own server, only /c/<token>
  const { remoteHost = '127.0.0.1', remotePort = 4849 } = config.server;
  const viewerServer = startRemoteServer({
    host: remoteHost,
    port: remotePort,
    pagePath: join(ROOT, 'public-remote', 'control.html'),
    engine,
    link,
    log,
  });

  const tunnel = createTunnel(viewerServer, engine);
  startHttpServer({ app, tunnel, host, port, token, publicDir: join(ROOT, 'public') });

  app.start();

  const base = `http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`;
  console.log('');
  console.log(`Panel:   ${base}/panel.html#token=${token}`);
  console.log(`Overlay: ${base}/overlay.html#token=${token}   (OBS Browser Source, 1920x1080)`);
  console.log('');

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    log('info', 'shutting down: stopping outputs');
    const deadline = setTimeout(() => process.exit(0), 5500);
    tunnel.stop();
    await app.stop();
    clearTimeout(deadline);
    setTimeout(() => process.exit(0), 200);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
