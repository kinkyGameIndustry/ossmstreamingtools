import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv, createHash, createHmac, hkdfSync, randomBytes as nodeRandom } from 'node:crypto';
import { aeadOpen, aeadSeal, hkdfSha256, hmacSha256, sha256 } from '../src/lib/crypto.js';
import { fromBase64, toBase64, toBase64Url, sameText } from '../src/lib/bytes.js';
import { decodeKey, startSession } from '../src/ossm/secure.js';

const sizes = [0, 1, 15, 16, 17, 55, 56, 63, 64, 65, 127, 128, 1000, 70000];

test('SHA-256 and HMAC match Node for many lengths', () => {
  for (const size of sizes) {
    const data = nodeRandom(size);
    assert.equal(Buffer.from(sha256(data)).toString('hex'), createHash('sha256').update(data).digest('hex'));
    for (const keySize of [16, 32, 64, 65, 100]) {
      const key = nodeRandom(keySize);
      assert.equal(Buffer.from(hmacSha256(key, data)).toString('hex'), createHmac('sha256', key).update(data).digest('hex'));
    }
  }
});

test('HKDF matches Node', () => {
  const key = nodeRandom(32);
  const salt = nodeRandom(32);
  const info = Buffer.from('ossm-ws-v2 keys');
  assert.deepEqual(Buffer.from(hkdfSha256(key, salt, info, 64)), Buffer.from(hkdfSync('sha256', key, salt, info, 64)));
  assert.deepEqual(Buffer.from(hkdfSha256(key, salt, info, 100)), Buffer.from(hkdfSync('sha256', key, salt, info, 100)));
});

test('ChaCha20-Poly1305 matches Node and refuses tampering', () => {
  for (const size of sizes) {
    const key = nodeRandom(32);
    const nonce = nodeRandom(12);
    const plain = nodeRandom(size);
    const cipher = createCipheriv('chacha20-poly1305', key, nonce, { authTagLength: 16 });
    const expected = Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
    const sealed = aeadSeal(key, nonce, plain);
    assert.deepEqual(Buffer.from(sealed), expected);
    assert.deepEqual(Buffer.from(aeadOpen(key, nonce, sealed)), plain);
    const broken = Uint8Array.from(sealed);
    broken[broken.length - 1] ^= 1;
    assert.equal(aeadOpen(key, nonce, broken), null);
  }
});

test('base64 helpers match Buffer, and text compares exactly', () => {
  for (const size of [0, 1, 2, 3, 4, 31, 32, 33]) {
    const data = nodeRandom(size);
    assert.equal(toBase64(data), data.toString('base64'));
    assert.equal(toBase64Url(data), data.toString('base64url'));
    assert.deepEqual(Buffer.from(fromBase64(data.toString('base64'))), data);
    assert.deepEqual(Buffer.from(fromBase64(data.toString('base64url'))), data);
  }
  assert.equal(fromBase64('not base64!'), null);
  assert.ok(sameText('abc', 'abc'));
  assert.ok(!sameText('abc', 'abd'));
  assert.ok(!sameText('abc', 'abcd'));
});

test('a session agrees with a machine built on Node crypto', () => {
  const keyBytes = nodeRandom(32);
  const key = decodeKey(keyBytes.toString('base64url'));
  assert.deepEqual(Buffer.from(key), keyBytes);
  assert.equal(decodeKey('short'), null);

  const serverSalt = nodeRandom(16);
  const session = startSession(key, { type: 'handshake', protocol: 2, cipher: 'chacha20-poly1305', salt: serverSalt.toString('base64') });
  const reply = JSON.parse(session.reply);
  const clientSalt = Buffer.from(reply.salt, 'base64');
  const proof = createHmac('sha256', keyBytes).update(Buffer.concat([Buffer.from('ossm-ws-v2 client'), serverSalt, clientSalt])).digest('base64');
  assert.equal(reply.proof, proof);

  const keys = Buffer.from(hkdfSync('sha256', keyBytes, Buffer.concat([serverSalt, clientSalt]), Buffer.from('ossm-ws-v2 keys'), 64));
  const nonce = (n) => { const b = Buffer.alloc(12); b.writeBigUInt64LE(BigInt(n), 4); return b; };
  // Machine -> client
  const cipher = createCipheriv('chacha20-poly1305', keys.subarray(0, 32), nonce(0), { authTagLength: 16 });
  const frame = Buffer.concat([cipher.update('{"type":"hello"}'), cipher.final(), cipher.getAuthTag()]);
  assert.equal(session.decrypt(frame), '{"type":"hello"}');
  // Client -> machine, second message uses counter 1
  session.encrypt('{"type":"ping"}');
  const second = session.encrypt('{"type":"auth"}');
  const check = createCipheriv('chacha20-poly1305', keys.subarray(32, 64), nonce(1), { authTagLength: 16 });
  const expected = Buffer.concat([check.update('{"type":"auth"}'), check.final(), check.getAuthTag()]);
  assert.deepEqual(Buffer.from(second), expected);
});
