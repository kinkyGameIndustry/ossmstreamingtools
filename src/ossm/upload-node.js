// Sends a firmware image to the OSSM from Node (see FirmwareUpdater.upload).

import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';

const CHUNK = 16 * 1024;

/** Resolves with { status, body } once the machine answered. */
export function uploadNode(url, image, onProgress, idleTimeoutMs) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const request = (target.protocol === 'https:' ? httpsRequest : httpRequest)(target, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', 'content-length': image.length },
    });
    let sent = 0;
    request.setTimeout(idleTimeoutMs, () => request.destroy(new Error('The OSSM stopped receiving the firmware')));
    request.on('error', reject);
    request.on('response', async (response) => {
      let body = '';
      for await (const chunk of response) body += chunk;
      resolve({ status: response.statusCode, body });
      // A refusal can come before the whole image is sent: stop sending
      if (sent < image.length) request.destroy();
    });
    const writeMore = () => {
      while (sent < image.length) {
        if (request.destroyed) return;
        const chunk = image.subarray(sent, sent + CHUNK);
        sent += chunk.length;
        onProgress(sent / image.length);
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
