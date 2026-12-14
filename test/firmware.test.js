import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { compareVersions, parseVersion, parseSums, imageInfo, otaAssetName, refusalText, FirmwareUpdater } from '../src/ossm/firmware.js';
import { OssmLink } from '../src/ossm/link.js';

test('versions compare numerically, with or without v', () => {
  assert.deepEqual(parseVersion('v2.1.0'), [2, 1, 0]);
  assert.deepEqual(parseVersion('2.10'), [2, 10, 0]);
  assert.equal(parseVersion('dev'), null);
  assert.ok(compareVersions('2.10.0', '2.9.9') > 0);
  assert.ok(compareVersions('v2.1.0', '2.1.0') === 0);
  assert.ok(compareVersions('2.0.0', '2.1.0') < 0);
  assert.ok(compareVersions(null, '2.1.0') < 0);
});

test('SHA256SUMS.txt lines map files to hashes', () => {
  const a = 'a'.repeat(64);
  const b = 'B'.repeat(64);
  const sums = parseSums(`${a}  ossm-v2.1.0-waveshare-ota.bin\n${b} *ossm-v2.1.0-waveshare.bin\nnot a line\n`);
  assert.equal(sums.get('ossm-v2.1.0-waveshare-ota.bin'), a);
  assert.equal(sums.get('ossm-v2.1.0-waveshare.bin'), 'b'.repeat(64));
  assert.equal(sums.size, 2);
  assert.equal(otaAssetName('v2.1.0', 'seeed-xiao'), 'ossm-v2.1.0-seeed-xiao-ota.bin');
});

test('an app image tells its chip, version and board; other files are not images', () => {
  const image = Buffer.alloc(4096, 0);
  image[0] = 0xe9;
  image.writeUInt16LE(9, 12);
  image.writeUInt32LE(0xabcd5432, 32);
  image.write('2.1.0', 48, 'latin1');
  image.write('ossm-alt', 80, 'latin1');
  assert.deepEqual(imageInfo(image), { chip: 9, version: '2.1.0', variant: 'ossm-alt' });
  const merged = Buffer.from(image);
  merged.writeUInt32LE(0, 32); // a merged image starts with the bootloader
  assert.equal(imageInfo(merged), null);
  assert.equal(imageInfo(Buffer.from('hello')), null);
});

test('refusals from the machine become readable texts', () => {
  assert.match(refusalText('motor_on'), /motor/);
  assert.match(refusalText('something_new'), /something_new/);
});

test('the update URL follows the WebSocket address', () => {
  const link = new OssmLink({ url: 'ws://ossm.local/ws', key: 'A'.repeat(43) });
  assert.equal(link.updateUrl('00ff'), 'http://ossm.local/update?token=00ff');
  link.url = 'ws://192.168.1.42:8090/ws';
  assert.equal(link.updateUrl('ab'), 'http://192.168.1.42:8090/update?token=ab');
});

test('checking finds the image for this board in the latest release', async () => {
  const link = Object.assign(new EventEmitter(), {
    info: { connected: true, hello: { firmware: { version: '2.1.0', variant: 'waveshare', update: true, capacity: 2031616 } } },
  });
  const requests = [];
  const fetch = async (url) => {
    requests.push(url);
    return {
      ok: true,
      json: async () => ({
        tag_name: 'v2.2.0',
        name: 'OSSM v2.2.0',
        html_url: 'https://github.com/kinkyGameIndustry/ossm/releases/tag/v2.2.0',
        assets: [
          { name: 'ossm-v2.2.0-waveshare-ota.bin', browser_download_url: 'https://example.invalid/ota.bin' },
          { name: 'SHA256SUMS.txt', browser_download_url: 'https://example.invalid/sums' },
        ],
      }),
    };
  };
  const updater = new FirmwareUpdater({ link, engine: new EventEmitter(), fetch });
  const status = await updater.check();
  assert.equal(requests[0], 'https://api.github.com/repos/kinkyGameIndustry/ossm/releases/latest');
  assert.deepEqual(
    { version: status.latest.version, newer: status.latest.newer, hasImage: status.latest.hasImage },
    { version: '2.2.0', newer: true, hasImage: true },
  );
  assert.equal(status.job.phase, 'idle');
});

test('an image for another board is refused before anything happens', () => {
  const link = Object.assign(new EventEmitter(), {
    info: { connected: true, inControl: true, hello: { firmware: { version: '2.1.0', variant: 'waveshare', update: true } } },
  });
  const updater = new FirmwareUpdater({ link, engine: new EventEmitter() });
  const image = Buffer.alloc(4096, 0);
  image[0] = 0xe9;
  image.writeUInt16LE(9, 12);
  image.writeUInt32LE(0xabcd5432, 32);
  image.write('2.2.0', 48, 'latin1');
  image.write('ossm-alt', 80, 'latin1');
  assert.throws(() => updater.checkImage(image), /ossm-alt/);
  link.info.hello.firmware = undefined;
  assert.throws(() => updater.checkImage(image), /USB/);
});
