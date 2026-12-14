import { spawn } from 'node:child_process';
import { t } from '../i18n.js';

// Only the dedicated viewer listener can be shared. Never accept a target from the browser.
// Texts are English; status() and the panel's API translate them into the server language.
export function createTunnel(server, engine, launch = spawn) {
  const remote = engine.remote;
  let child, timeout, message = '';
  const status = () => ({
    running: Boolean(child), url: remote.tunnelUrl || '', message: t(message),
    local: /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/i.test(remote.settings.publicUrl),
  });
  function stop(reason = '') {
    clearTimeout(timeout);
    const previous = child;
    child = null;
    previous?.kill('SIGTERM');
    if (remote.tunnelUrl) {
      remote.tunnelUrl = null;
      for (const grant of remote.grants.values()) {
        if (['ready', 'active'].includes(grant.status)) remote.revoke(grant.id);
      }
    }
    message = reason;
    engine.emit('change');
  }
  function start() {
    if (child) return;
    const address = server.address();
    if (!address || !['127.0.0.1', '0.0.0.0', '::1'].includes(address.address))
      return 'Use 127.0.0.1 as remoteHost for the temporary link.';
    if ([...remote.grants.values()].some(g => g.secret && ['ready', 'active'].includes(g.status)))
      return 'End the open viewer turn first.';
    const host = address.address === '::1' ? '[::1]' : '127.0.0.1';
    message = '';
    const proc = child = launch('cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://${host}:${address.port}`],
      { stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH, HOME: process.env.HOME } });
    timeout = setTimeout(() => {
      if (child === proc) stop('No address received. Check your internet connection and try again.');
    }, 30000);
    for (const stream of [proc.stdout, proc.stderr]) {
      let buffer = '';
      stream.on('data', chunk => {
        if (child !== proc || remote.tunnelUrl) return;
        buffer = (buffer + chunk).slice(-4096);
        const url = buffer.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com(?=[\s/|])/i)?.[0];
        if (!url) return;
        clearTimeout(timeout);
        remote.tunnelUrl = url;
        engine.emit('change');
      });
    }
    proc.on('error', error => {
      if (child === proc) stop(error.code === 'ENOENT' ? 'Install cloudflared first. On a Mac with Homebrew: brew install cloudflared.' : 'Cannot start cloudflared.');
    });
    proc.on('exit', () => {
      if (child === proc) stop('Tunnel disconnected. Check cloudflared and start again.');
    });
  }
  server.on('close', () => stop());
  return { start, stop, status };
}
