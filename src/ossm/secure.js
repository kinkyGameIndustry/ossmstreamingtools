// Client side of the encrypted OSSM WebSocket session (protocol 2).
//
// Implemented from the protocol description in the OSSM firmware docs
// (docs/websocket-telemetry.md, "Handshake"), in plain JavaScript so it runs
// in Node and in the browser extension (src/lib/crypto.js):
//   proof = HMAC-SHA256(key, "ossm-ws-v2 client" || serverSalt || clientSalt)
//   keys  = HKDF-SHA256(key, serverSalt || clientSalt, "ossm-ws-v2 keys", 64)
//           bytes 0-31: machine -> client, bytes 32-63: client -> machine
//   frame = ChaCha20-Poly1305(ciphertext || 16 byte tag), no associated data,
//           nonce = 4 zero bytes || 64 bit little endian counter per direction

import { aeadOpen, aeadSeal, hkdfSha256, hmacSha256 } from '../lib/crypto.js';
import { concat, fromBase64, fromUtf8, randomBytes, toBase64, utf8 } from '../lib/bytes.js';

/** Decode the 43 character base64url access key. Returns null if it is not 32 bytes. */
export function decodeKey(text) {
  if (typeof text !== 'string') return null;
  const bytes = fromBase64(text.trim());
  return bytes?.length === 32 ? bytes : null;
}

class Direction {
  constructor(key) {
    this.key = key;
    this.counter = 0n;
  }

  nonce() {
    const nonce = new Uint8Array(12);
    new DataView(nonce.buffer).setBigUint64(4, this.counter, true);
    this.counter += 1n;
    return nonce;
  }
}

export const seal = aeadSeal;

/** Returns null when the message does not authenticate. */
export const open = aeadOpen;

/**
 * Start a session from the machine's handshake message
 * ({"type":"handshake","protocol":2,"cipher":"chacha20-poly1305","salt":"..."}).
 */
export function startSession(key, handshake, clientSalt = randomBytes(16)) {
  if (handshake?.cipher && handshake.cipher !== 'chacha20-poly1305') {
    throw new Error(`unsupported cipher ${handshake.cipher}`);
  }
  const serverSalt = fromBase64(handshake.salt);
  if (!serverSalt) throw new Error('invalid salt');
  const proof = hmacSha256(key, concat(utf8('ossm-ws-v2 client'), serverSalt, clientSalt));
  const keys = hkdfSha256(key, concat(serverSalt, clientSalt), utf8('ossm-ws-v2 keys'), 64);
  const receive = new Direction(keys.slice(0, 32));
  const send = new Direction(keys.slice(32, 64));

  return {
    reply: JSON.stringify({
      type: 'handshake',
      salt: toBase64(clientSalt),
      proof: toBase64(proof),
    }),
    encrypt: (text) => seal(send.key, send.nonce(), utf8(text)),
    decrypt: (bytes) => {
      const plain = open(receive.key, receive.nonce(), new Uint8Array(bytes));
      return plain && fromUtf8(plain);
    },
  };
}
