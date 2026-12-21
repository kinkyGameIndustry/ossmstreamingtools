// The public side of "control by a tipper": a separate web server that only
// knows /c/<token>. The panel, settings and API are not reachable from here.
//
//   POST /c/<token>/poll    {secret, patterns?}  temporary tunnel updates
//   GET  /c/<token>                       the control page
//   GET  /c/<token>/fonts/<name>.woff2    a font for the words on the motor
//   POST /c/<token>/claim   {secret?}     open the link (first device wins) -> {secret}
//   GET  /c/<token>/events?secret=…       live view + machine motion (Server-Sent Events)
//   POST /c/<token>/attachment {secret}     the picture on the machine
//   POST /c/<token>/chat    {secret, text?}   send a message, get the conversation
//   POST /c/<token>/media   {secret, since, frame?, audio?}  camera and sound, both ways
//   POST /c/<token>/input   {secret, pattern?, speed?, depth?, stroke?, drag?}

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { motionRange, orientDepth } from '../ossm/link.js';
import { formatMessage } from '../../public/messages.js';

const MAX_BODY = 2048;
const MAX_MEDIA = 96 * 1024;
const SHARED_ROUTES = ['attachment', 'chat', 'media'];
const VIEW_INTERVAL_MS = 250;
const MOTION_INTERVAL_MS = 50;
const PUBLIC = new URL('../../public/', import.meta.url);

// The control page loads no scripts from elsewhere (strict CSP): the message
// formatter and the machine drawing are inlined as a classic script, its pictures as data.
const readPublic = (path) => readFile(new URL(path, PUBLIC), 'utf8');
const readPicture = async (path) => `data:image/webp;base64,${await readFile(new URL(path, PUBLIC), 'base64')}`;
const inline = (source) => source.replace(/^export /gm, '');

export function startRemoteServer({ host, port, pagePath, engine, link, log, forward }) {
  const remote = engine?.remote;
  const watchers = new Set(); // { grant, res }

  // Live updates for every open control page
  let viewPending = false;
  const sendViews = () => {
    if (viewPending) return;
    viewPending = true;
    setTimeout(() => {
      viewPending = false;
      for (const w of watchers) write(w.res, 'view', remote.view(w.grant));
    }, VIEW_INTERVAL_MS);
  };
  engine?.on('change', sendViews);
  setInterval(sendViews, 1000).unref();

  const polls = new Map();
  let motion = null;
  let lastMotion = 0;
  link?.on('motion', (m) => {
    const now = Date.now();
    if (now - lastMotion < MOTION_INTERVAL_MS || (!watchers.size && !polls.size)) return;
    lastMotion = now;
    const range = motionRange(link.info);
    if (!range) return;
    const railPosition = (m.position - range.minPosition) / (range.maxPosition - range.minPosition);
    const position = orientDepth(railPosition, engine.reverseDepth);
    motion = {
      position: Math.round(position * 1000) / 1000,
      sample: now,
      velocity: Math.round(Math.abs(m.velocity)),
    };
    for (const w of watchers) if (!w.grant.toyControl) write(w.res, 'motion', motion);
  });

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const match = /^\/c\/([A-Za-z0-9_-]{16,64})(\/(claim|events|input|poll|attachment|chat|media))?\/?$/.exec(url.pathname);
    const error = (text) => ({ error: text });
    try {
      const font = /^\/c\/[A-Za-z0-9_-]{16,64}\/fonts\/([a-z0-9-]+\.woff2)$/.exec(url.pathname);
      if (font && req.method === 'GET') {
        const data = await readFile(new URL(`fonts/${font[1]}`, PUBLIC)).catch(() => null);
        if (!data) return send(res, 404, error('Not found'));
        res.writeHead(200, { 'content-type': 'font/woff2', 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' });
        return res.end(data);
      }
      if (!match) return send(res, 404, error('Not found'));
      const [, tokenValue, , route] = match;
      const grant = remote?.byToken(tokenValue);

      if (!route) {
        if (req.method !== 'GET') return send(res, 405, { error: 'GET' });
        const nonce = randomBytes(16).toString('base64');
        const [page, messages, machine, toys, info, infoCss, media, fonts, rail, housing] = await Promise.all([
          readFile(pagePath, 'utf8'), readPublic('messages.js'), readPublic('machine-view.js'),
          readPublic('toy-patterns.js'), readPublic('info.js'), readPublic('info.css'), readPublic('live-media.js'), readPublic('overlay-fonts.css'),
          readPicture('ossm-rail.webp'), readPicture('ossm-housing.webp'),
        ]);
        // Replacement functions: a '$' in the sources must stay literal
        const html = page.replace('/*__POLL_ONLY__*/false', forward ? 'true' : 'false').replace('/*__MESSAGES__*/', () => inline(messages))
          .replace('/*__FONTS__*/', () => fonts.replaceAll('url(fonts/', `url(/c/${tokenValue}/fonts/`))
          .replace('/*__MACHINE_VIEW__*/', () => inline(machine))
          .replace('/*__TOY_PATTERNS__*/', () => inline(toys)).replace('/*__INFO__*/', () => inline(info)).replace('/*__INFO_CSS__*/', () => infoCss).replace('/*__LIVE_MEDIA__*/', () => inline(media))
          .replace('__RAIL__', rail).replace('__HOUSING__', housing).replaceAll('__NONCE__', nonce);
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
          'referrer-policy': 'no-referrer',
          'x-content-type-options': 'nosniff',
          'x-robots-tag': 'noindex, nofollow',
          'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; frame-ancestors 'none'; connect-src 'self'; img-src data:; font-src 'self'; base-uri 'none'; form-action 'none'`,
        });
        return res.end(html);
      }

      if (forward) {
        if (req.method !== 'POST' || !['claim', 'poll', 'input', ...SHARED_ROUTES].includes(route)) return send(res, 405, error('POST only'));
        const result = await forward({ token: tokenValue, route, body: await readBody(req, route) });
        return send(res, result.status, result.body);
      }

      if (route === 'claim') {
        if (req.method !== 'POST') return send(res, 405, { error: 'POST' });
        const body = await readBody(req);
        const result = remote.claim(grant, body?.secret);
        return send(res, result.error ? result.status : 200, result.error ? error(result.error) : { secret: result.secret });
      }

      // events and input need the device's secret
      if (route === 'media' && !grant) return send(res, 403, error('No access'));
      const secret = route === 'events' ? url.searchParams.get('secret') : (await readBody(req, route))?.secret;
      if (!grant || !remote.owns(grant, secret)) return send(res, 403, error('No access'));

      if (SHARED_ROUTES.includes(route)) {
        if (req.method !== 'POST') return send(res, 405, { error: 'POST' });
        const answer = remote.handle(grant, route, req.body);
        return send(res, answer.status, answer.body);
      }

      // Quick Tunnels do not stream SSE. A short lease bounds presence after disconnect.
      if (route === 'poll') {
        if (req.method !== 'POST') return send(res, 405, { error: 'POST' });
        if (['ready', 'active'].includes(grant.status)) {
          if (!polls.has(grant)) remote.presence(grant, true);
          clearTimeout(polls.get(grant));
          polls.set(grant, setTimeout(() => {
            polls.delete(grant);
            remote.presence(grant, false);
          }, 1200).unref());
        }
        const view = remote.view(grant);
        if (req.body.patterns === JSON.stringify(view.patterns)) delete view.patternDetails;
        return send(res, 200, { view, motion: !grant.toyControl && Date.now() - lastMotion < 500 ? motion : null });
      }

      if (route === 'events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        const watcher = { grant, res };
        watchers.add(watcher);
        remote.presence(grant, true);
        write(res, 'view', remote.view(grant));
        const keepAlive = setInterval(() => res.write(': ping\n\n'), 15000);
        req.on('close', () => {
          clearInterval(keepAlive);
          watchers.delete(watcher);
          remote.presence(grant, false);
        });
        return;
      }

      if (route === 'input') {
        if (req.method !== 'POST') return send(res, 405, { error: 'POST' });
        // body was read above for the secret
        const problem = remote.input(grant, req.body);
        return send(res, problem ? 409 : 200, problem ? error(problem) : { ok: true });
      }
    } catch (failure) {
      log?.('error', formatMessage('control server: {message}', { message: failure.message }));
      send(res, 500, error('Error'));
    }
  });

  server.listen(port, host);
  return server;

  async function readBody(req, route) {
    if (req.body !== undefined) return req.body;
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > (route === 'media' ? MAX_MEDIA : MAX_BODY)) throw new Error('body too large');
      chunks.push(chunk);
    }
    try {
      req.body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null;
    } catch {
      req.body = null;
    }
    return req.body;
  }
}

function write(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function send(res, status, body) {
  if (res.headersSent) return;
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}
