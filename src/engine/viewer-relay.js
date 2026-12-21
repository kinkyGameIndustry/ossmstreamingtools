// The helper can only relay the public viewer operations. No panel API dispatch.
import { motionData } from '../server/api.js';
import { motionRange } from '../ossm/link.js';

export function viewerRelay(engine, link) {
  const remote = engine.remote;
  const leases = new Map();
  let motion;
  link.on('motion', sample => {
    if (!leases.size) return;
    const range = motionRange(link.info);
    if (!range) return;
    const { position, velocityMmS } = motionData(sample, range, engine.reverseDepth);
    motion = { position, velocity: Math.abs(velocityMmS), sample: Date.now() };
  });
  function release(grant) {
    clearTimeout(leases.get(grant));
    leases.delete(grant);
    remote.presence(grant, false);
  }
  const error = (status, message) => ({ status, body: { error: message } });
  function handle({ token, route, body }) {
    const grant = remote.byToken(token);
    if (route === 'claim') {
      const result = remote.claim(grant, body?.secret);
      return result.error ? error(result.status, result.error) : { status: 200, body: { secret: result.secret } };
    }
    if (!grant || !remote.owns(grant, body?.secret)) return error(403, 'No access');
    if (route === 'input') {
      const problem = remote.input(grant, body);
      return problem ? error(409, problem) : { status: 200, body: { ok: true } };
    }
    const answer = remote.handle(grant, route, body);
    if (answer) return answer;
    if (route !== 'poll') return error(404, 'Not found');
    if (['ready', 'active'].includes(grant.status)) {
      if (!leases.has(grant)) remote.presence(grant, true);
      clearTimeout(leases.get(grant));
      leases.set(grant, setTimeout(() => release(grant), 1200));
    }
    const view = remote.view(grant);
    if (body.patterns === JSON.stringify(view.patterns)) delete view.patternDetails;
    return { status: 200, body: { view, motion: !grant.toyControl && motion && Date.now() - motion.sample < 500 ? motion : null } };
  }
  function disconnect() {
    for (const grant of leases.keys()) release(grant);
    for (const grant of remote.grants.values()) {
      if (['ready', 'active'].includes(grant.status)) remote.revoke(grant.id);
    }
    remote.tunnelUrl = null;
    engine.emit('change');
  }
  return { handle, disconnect };
}
