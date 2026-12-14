// OSSM Tip Control: cam site tips -> tip engine -> OSSM (encrypted WebSocket),
// plus an OBS overlay and a performer panel on a local web server.
//
//   node src/main.js [config.json]

import { readFile, writeFile, copyFile, access, rename } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { OssmLink } from './ossm/link.js';
import { FirmwareUpdater } from './ossm/firmware.js';
import { TipEngine } from './engine/engine.js';
import { describePatterns } from './engine/pattern-previews.js';
import { ChaturbateSource } from './sources/chaturbate.js';
import { startHttpServer } from './server/http.js';
import { createTunnel } from './remote/tunnel.js';
import { startRemoteServer } from './remote/server.js';
import { editableSettings, validateSettings } from './settings.js';
import { setServerLang, normalizeLang, t } from './i18n.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TICK_MS = 100;

async function loadConfig(path) {
  const exists = await access(path).then(() => true, () => false);
  if (!exists) {
    await copyFile(join(ROOT, 'config.example.json'), path);
    console.log(t('New configuration created: {path}', { path }));
  }
  const config = JSON.parse(await readFile(path, 'utf8'));
  config.server ??= {};
  // Set the language early, so the messages below follow it
  setServerLang(config.language);
  if (!config.server.token) {
    config.server.token = randomBytes(18).toString('base64url');
    await writeFile(path, `${JSON.stringify(config, null, 2)}\n`);
  }
  return config;
}

/** The machine's reasons for not changing the code (web-telemetry `code` message). */
function codeRefusal(reason) {
  const texts = {
    invalid: 'the control code is 6 digits',
    moving: 'Stop the machine first: the code can not be changed while it moves',
    fixed: 'This OSSM was built with a fixed code, which can not be changed',
    store_failed: 'The OSSM could not store the code',
    unavailable: 'This firmware can not change the code (2.2.0 or newer can)',
    timeout: 'The OSSM did not answer',
    'not in control': 'No control over the machine (control code?)',
  };
  return t(texts[reason] ?? 'The OSSM refused the code ({reason})', { reason });
}

function log(level, message) {
  const time = new Date().toLocaleTimeString();
  (level === 'error' ? console.error : console.log)(`${time} [${level}] ${message}`);
}

async function main() {
  const configPath = resolve(process.argv[2] ?? join(ROOT, 'config.json'));
  const config = await loadConfig(configPath);

  const link = new OssmLink(config.ossm ?? {});
  const engine = new TipEngine(config, link);

  // Diagnostics: OSSM_MOTION_LOG=<file> writes every motion sample (100/s) as
  // a JSON line, to examine how the machine moves without another connection
  // (the machine allows only a few).
  if (process.env.OSSM_MOTION_LOG) {
    const out = createWriteStream(process.env.OSSM_MOTION_LOG, { flags: 'a' });
    link.on('motion', (m) => out.write(`${JSON.stringify({ at: Date.now(), ...m })}\n`));
    log('warn', t('recording motion samples to {file}', { file: process.env.OSSM_MOTION_LOG }));
  }

  const firmware = new FirmwareUpdater({ link, engine });

  link.on('log', log);
  engine.on('log', log);
  firmware.on('log', log);
  link.on('state', (state) => engine.onMachineState(state));
  link.on('status', (status) => engine.onMachineStatus(status));
  link.on('control', (inControl) => engine.onControl(inControl));
  link.on('disconnected', () => engine.onDisconnected());

  const sources = [];
  if (config.sources?.chaturbate?.enabled) sources.push(new ChaturbateSource(config.sources.chaturbate));
  for (const source of sources) {
    source.on('log', log);
    source.on('tip', (tip) => {
      const result = engine.addTip(tip);
      if (result.accepted) log('info', `tip ${tip.site} ${tip.user ?? t('anonymous')} ${tip.tokens} -> ${result.item?.name ?? t('(no action)')}`);
    });
  }

  let last = Date.now();
  setInterval(() => {
    const now = Date.now();
    engine.tick(Math.min(now - last, 500));
    last = now;
  }, TICK_MS);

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

  // Write atomically, so a crash never leaves a half-written configuration
  const writeConfig = async () => {
    const tmp = `${configPath}.tmp`;
    await writeFile(tmp, `${JSON.stringify(config, null, 2)}\n`);
    await rename(tmp, configPath);
  };

  const tunnel = createTunnel(viewerServer, engine);
  startHttpServer({
    tunnel,
    host,
    port,
    token,
    publicDir: join(ROOT, 'public'),
    engine,
    link,
    firmware,
    onTip: (body) => {
      // Test tips from the panel, and later the browser extension for other sites
      const tokens = Number(body?.tokens);
      if (!Number.isFinite(tokens) || tokens <= 0) return 'tokens missing';
      engine.addTip({
        site: body.site ?? 'test',
        id: body.id,
        user: body.user === undefined ? 'test' : body.user,
        anonymous: Boolean(body.anonymous),
        tokens,
        message: body.message,
      });
      return null;
    },
    getSettings: () => ({
      settings: editableSettings(config),
      patterns: link.info.hello?.patterns?.map((p) => p.name) ?? [],
      patternDetails: describePatterns(link.info.hello?.patterns),
      sites: ['chaturbate', 'stripchat', 'cam4', 'bongacams', 'test'],
    }),
    saveSettings: async (body) => {
      const { settings, errors } = validateSettings(body);
      if (errors.length) return { errors };
      Object.assign(config, settings);
      setServerLang(config.language);
      await writeConfig();
      engine.configure(config);
      engine.emit('change');
      log('info', t('settings saved'));
      return { errors: [], settings: editableSettings(config) };
    },
    onLanguage: (language) => {
      const lang = normalizeLang(language);
      if (!lang) return 'unknown language';
      config.language = lang;
      setServerLang(lang);
      writeConfig().catch((error) => log('error', error.message));
      engine.emit('change');
      return null;
    },
    onCode: (code) => {
      if (!/^\d{6}$/.test(String(code ?? ''))) return 'the control code is 6 digits';
      link.setCode(code);
      // Firmware 2.2.0+ keeps its code across restarts: remember it
      config.ossm = { ...config.ossm, code: String(code) };
      writeConfig().catch((error) => log('error', error.message));
      return null;
    },
    machineCode: () => ({
      code: link.code,
      inControl: link.info.inControl,
      connected: link.info.connected,
      canChange: link.canChangeCode(),
    }),
    onChangeCode: async (code) => {
      if (!/^\d{6}$/.test(String(code ?? ''))) return t('the control code is 6 digits');
      const answer = await link.changeCode(String(code));
      if (!answer.ok) return codeRefusal(answer.reason);
      config.ossm = { ...config.ossm, code: String(code) };
      await writeConfig();
      log('info', t('control code of the OSSM changed'));
      return null;
    },
  });

  link.start();
  for (const source of sources) source.start();

  const base = `http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`;
  console.log('');
  console.log(`Panel:   ${base}/panel.html#token=${token}`);
  console.log(`Overlay: ${base}/overlay.html#token=${token}   (OBS Browser Source, 1920x1080)`);
  console.log('');

  const shutdown = () => {
    // Stop the machine on the way out; the firmware would also stop within 2 s
    log('info', t('shutting down: stopping the machine'));
    link.stopMachine();
    tunnel.stop();
    setTimeout(() => process.exit(0), 200);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
