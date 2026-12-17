// Firmware updates for the OSSM over WiFi (OSSM firmware 2.1.0 and later).
//
// The app downloads the board's update image from the fork's GitHub releases
// (or takes a file), checks it, stops the machine and hands the image over:
//
//   1. over the encrypted WebSocket: {"type":"update","size":...,"sha256":...}
//      -> the machine answers with a one-time token (the motor must be off)
//   2. POST http://<machine>/update?token=... with the image
//   3. the machine restarts into it, and goes back to the old firmware by
//      itself when the new one does not start properly
//
// The machine accepts only an image whose SHA-256 matches the one announced
// over the encrypted connection, for its own chip and board.

import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { formatMessage } from '../../public/messages.js';

/** Where the update images come from: kinkyGameIndustry's OSSM fork. */
export const RELEASES_REPO = 'kinkyGameIndustry/ossm';
/** Firmware older than this can not update itself over WiFi. */
export const MIN_OTA_VERSION = '2.1.0';
const CHIP_ESP32S3 = 9;
const APP_DESC_MAGIC = 0xabcd5432;
const UPLOAD_CHUNK = 16 * 1024;
const STOP_TIMEOUT_MS = 15000;
const ANNOUNCE_TIMEOUT_MS = 5000;
const UPLOAD_IDLE_TIMEOUT_MS = 60000;
// Writing and restarting takes a while: the machine erases its flash while
// receiving, then starts the new firmware and joins the WiFi again
const RESTART_TIMEOUT_MS = 120000;

/** [major, minor, patch] of `2.1.0` or `v2.1.0`, or null. */
export function parseVersion(text) {
  const match = /^v?(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(text ?? '').trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)] : null;
}

/** <0, 0 or >0 like a sort comparator; unparsable versions sort first. */
export function compareVersions(a, b) {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return (x ? 1 : 0) - (y ? 1 : 0);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

/** Name of the update image (app only, written to an app slot) of a release. */
export const otaAssetName = (version, variant) => `ossm-v${String(version).replace(/^v/, '')}-${variant}-ota.bin`;

/** `SHA256SUMS.txt` (`<hash>  <file>` per line) as a Map of file -> hash. */
export function parseSums(text) {
  const sums = new Map();
  for (const line of String(text).split(/\r?\n/)) {
    const match = /^([0-9a-f]{64})\s+\*?(\S+)\s*$/i.exec(line.trim());
    if (match) sums.set(match[2], match[1].toLowerCase());
  }
  return sums;
}

/**
 * What an ESP32 app image says about itself: chip, version and project name
 * (the board, in this firmware), from its header and app descriptor. Null for
 * anything else, such as a merged image for USB flashing (which starts with
 * the bootloader).
 */
export function imageInfo(image) {
  if (!Buffer.isBuffer(image) || image.length < 112 || image[0] !== 0xe9) return null;
  if (image.readUInt32LE(32) !== APP_DESC_MAGIC) return null;
  const text = (from, to) => image.subarray(from, to).toString('latin1').replace(/\0.*$/s, '');
  return {
    chip: image.readUInt16LE(12),
    version: text(48, 80),
    variant: text(80, 112),
  };
}

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

/**
 * Runs one update at a time and reports its progress (`status()`, 'change').
 * `link` is the OssmLink, `engine` the TipEngine (stopped for the update).
 */
export class FirmwareUpdater extends EventEmitter {
  constructor({ link, engine, fetch = globalThis.fetch, repo = RELEASES_REPO }) {
    super();
    this.link = link;
    this.engine = engine;
    this.fetch = fetch;
    this.repo = repo;
    this.latest = null;
    this.job = { phase: 'idle', progress: 0, error: null, version: null };
    link.on('connected', () => this.emit('change'));
  }

  /** The running firmware as the machine reported it, or null when not connected. */
  current() {
    const hello = this.link.info.connected ? this.link.info.hello : null;
    if (!hello) return null;
    const firmware = hello.firmware;
    return {
      version: firmware?.version ?? null,
      variant: firmware?.variant ?? null,
      // Older firmware does not report itself, and can not update over WiFi
      updatable: firmware?.update === true,
      capacity: firmware?.capacity ?? null,
      rolledBack: firmware?.rolledBack === true,
    };
  }

  status() {
    const current = this.current();
    const latest = this.latest;
    return {
      current,
      latest: latest && {
        version: latest.version,
        name: latest.name,
        url: latest.url,
        hasImage: Boolean(latest.asset),
        newer: Boolean(current?.version && compareVersions(latest.version, current.version) > 0),
      },
      job: { ...this.job },
      busy: this.busy(),
      repo: this.repo,
    };
  }

  busy() {
    return ['checking', 'downloading', 'stopping', 'uploading', 'restarting'].includes(this.job.phase);
  }

  setJob(changes) {
    Object.assign(this.job, changes);
    this.emit('change');
  }

  /** Looks up the latest release for this machine's board. Returns `status()`. */
  async check() {
    if (this.busy()) throw new Error('A firmware update is already running');
    const variant = this.current()?.variant;
    this.setJob({ phase: 'checking', progress: 0, error: null, version: null });
    try {
      const response = await this.fetch(`https://api.github.com/repos/${this.repo}/releases/latest`, {
        headers: { accept: 'application/vnd.github+json', 'user-agent': 'ossm-streaming-tools' },
      });
      if (!response.ok) throw new Error(formatMessage('GitHub answered {status}', { status: response.status }));
      const release = await response.json();
      const version = String(release.tag_name ?? '').replace(/^v/, '');
      if (!parseVersion(version)) throw new Error('The latest release has no version number');
      const assets = release.assets ?? [];
      const find = (name) => assets.find((asset) => asset.name === name)?.browser_download_url ?? null;
      this.latest = {
        version,
        name: release.name || release.tag_name,
        url: release.html_url,
        variant,
        asset: variant ? find(otaAssetName(version, variant)) : null,
        sums: find('SHA256SUMS.txt'),
      };
      this.setJob({ phase: 'idle' });
      return this.status();
    } catch (error) {
      this.setJob({ phase: 'failed', error: error.message });
      throw error;
    }
  }

  /** Downloads the latest release's image for this board and installs it. */
  async installLatest() {
    if (this.busy()) throw new Error('A firmware update is already running');
    const latest = this.latest;
    const variant = this.current()?.variant;
    if (!latest || latest.variant !== variant) throw new Error('Check for updates first');
    if (!latest.asset) throw new Error(formatMessage('The latest release has no update image for this board ({variant})', { variant }));
    if (!latest.sums) throw new Error('The latest release has no SHA256SUMS.txt');
    this.setJob({ phase: 'downloading', progress: 0, error: null, version: latest.version });
    let image;
    try {
      const [file, sums] = await Promise.all([this.download(latest.asset), this.download(latest.sums)]);
      const expected = parseSums(sums.toString('utf8')).get(otaAssetName(latest.version, variant));
      if (!expected) throw new Error('SHA256SUMS.txt does not list the update image');
      if (sha256(file) !== expected) throw new Error('The download does not match its SHA-256: try again');
      image = file;
    } catch (error) {
      this.setJob({ phase: 'failed', error: error.message });
      throw error;
    }
    return this.install(image);
  }

  async download(url) {
    const response = await this.fetch(url, { headers: { 'user-agent': 'ossm-streaming-tools' } });
    if (!response.ok) throw new Error(formatMessage('Download failed ({status})', { status: response.status }));
    return Buffer.from(await response.arrayBuffer());
  }

  /** Checks `image` without installing it: returns its info or throws why it does not fit. */
  checkImage(image) {
    const current = this.current();
    if (!current) throw new Error('No connection to the machine');
    if (!current.updatable) throw new Error(formatMessage('This firmware can not update over WiFi: flash {version} once over USB', { version: MIN_OTA_VERSION }));
    const info = imageInfo(image);
    if (!info) throw new Error('This is not an update image (use the file ending in -ota.bin)');
    if (info.chip !== CHIP_ESP32S3) throw new Error('This image is for another chip');
    if (info.variant !== current.variant) {
      throw new Error(formatMessage('This image is for the {image} board, this OSSM is a {board}', { image: info.variant, board: current.variant }));
    }
    if (compareVersions(info.version, MIN_OTA_VERSION) < 0) {
      throw new Error(formatMessage('Firmware {version} can not update itself: choose {min} or newer', { version: info.version, min: MIN_OTA_VERSION }));
    }
    if (current.capacity && image.length > current.capacity) throw new Error('The image is too large for this OSSM');
    return info;
  }

  /**
   * Installs `image` (an app image, `...-ota.bin`): stops the machine, sends
   * the image and waits until the machine is back. Resolves with `status()`.
   */
  async install(image) {
    if (this.busy() && this.job.phase !== 'downloading') throw new Error('A firmware update is already running');
    let info;
    try {
      info = this.checkImage(image);
      if (!this.link.info.inControl) throw new Error('No control over the machine (control code?)');
    } catch (error) {
      this.setJob({ phase: 'failed', error: error.message });
      throw error;
    }
    const from = this.current().version;
    this.engine.firmwareUpdate = true;
    this.engine.emit('change');
    this.emit('log', 'warn', formatMessage('firmware update to {version}: stopping the machine', { version: info.version }));
    try {
      this.setJob({ phase: 'stopping', progress: 0, error: null, version: info.version });
      await this.stopMachine();

      const digest = sha256(image);
      const answer = await this.link.announceUpdate(image.length, digest, ANNOUNCE_TIMEOUT_MS);
      if (!answer.ok) throw new Error(refusalText(answer.reason));

      this.setJob({ phase: 'uploading' });
      await this.upload(this.link.updateUrl(answer.token), image);

      this.setJob({ phase: 'restarting', progress: 1 });
      this.emit('log', 'info', 'firmware sent, the OSSM restarts');
      const hello = await this.waitForRestart();
      const now = hello.firmware?.version;
      if (hello.firmware?.rolledBack || now !== info.version) {
        throw new Error(formatMessage('The new firmware did not start properly: the OSSM went back to {version}', { version: now ?? from }));
      }
      this.setJob({ phase: 'done', error: null });
      this.emit('log', 'info', formatMessage('firmware updated to {version}', { version: now }));
      return this.status();
    } catch (error) {
      this.setJob({ phase: 'failed', error: error.message });
      this.emit('log', 'error', formatMessage('firmware update failed: {error}', { error: error.message }));
      throw error;
    } finally {
      this.engine.firmwareUpdate = false;
      this.engine.emit('change');
    }
  }

  /** Stops the machine through the engine (on hold until the performer starts again). */
  async stopMachine() {
    this.engine.stop('firmware-update');
    const deadline = Date.now() + STOP_TIMEOUT_MS;
    while (this.link.info.status?.motor !== 'disabled') {
      if (Date.now() > deadline) throw new Error('The motor did not switch off');
      if (!this.link.info.connected) throw new Error('No connection to the machine');
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  upload(url, image) {
    return new Promise((resolve, reject) => {
      const target = new URL(url);
      const request = (target.protocol === 'https:' ? httpsRequest : httpRequest)(target, {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream', 'content-length': image.length },
      });
      let sent = 0;
      let lastProgress = 0;
      request.setTimeout(UPLOAD_IDLE_TIMEOUT_MS, () => request.destroy(new Error('The OSSM stopped receiving the firmware')));
      request.on('error', reject);
      request.on('response', async (response) => {
        let body = '';
        for await (const chunk of response) body += chunk;
        let result = {};
        try { result = JSON.parse(body); } catch { /* not JSON */ }
        if (response.statusCode === 200 && result.ok) return resolve();
        reject(new Error(refusalText(result.reason ?? `HTTP ${response.statusCode}`)));
        // A refusal can come before the whole image is sent: stop sending
        request.destroy();
      });
      const writeMore = () => {
        while (sent < image.length) {
          if (request.destroyed) return;
          const chunk = image.subarray(sent, sent + UPLOAD_CHUNK);
          sent += chunk.length;
          // Progress by what the socket took; the machine reads it as it writes flash
          const progress = sent / image.length;
          if (progress - lastProgress >= 0.01 || sent === image.length) {
            lastProgress = progress;
            this.setJob({ progress });
          }
          if (!request.write(chunk)) {
            request.once('drain', writeMore);
            return;
          }
        }
        request.end();
      };
      writeMore();
    });
  }

  /** Resolves with the `hello` of the machine once it is back after the restart. */
  waitForRestart() {
    return new Promise((resolve, reject) => {
      let sawDisconnect = !this.link.info.connected;
      const onDisconnected = () => { sawDisconnect = true; };
      const onConnected = (hello) => {
        if (!sawDisconnect) return;
        cleanup();
        resolve(hello);
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error('The OSSM did not come back after the update: check it, it may need a restart'));
      }, RESTART_TIMEOUT_MS);
      const cleanup = () => {
        clearTimeout(timer);
        this.link.off('disconnected', onDisconnected);
        this.link.off('connected', onConnected);
      };
      this.link.on('disconnected', onDisconnected);
      this.link.on('connected', onConnected);
    });
  }
}

/** The machine's refusal reasons (`update::Refusal`, `ota.rs`) as text. */
export function refusalText(reason) {
  const texts = {
    motor_on: 'The motor is still on',
    too_large: 'The image is too large for this OSSM',
    unavailable: 'This firmware can not update over WiFi',
    unconfirmed: 'The OSSM is still checking its last update: try again in a minute',
    token: 'The update was refused (expired): try again',
    size: 'The image size does not match',
    checksum: 'The image arrived damaged: try again',
    not_firmware: 'This is not an update image (use the file ending in -ota.bin)',
    wrong_chip: 'This image is for another chip',
    wrong_board: 'This image is for another board',
    too_old: 'This firmware is too old to update itself',
    timeout: 'The OSSM did not answer',
  };
  return formatMessage(texts[reason] ?? 'The OSSM refused the update ({reason})', { reason });
}
