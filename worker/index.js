// Cloudflare Worker: routes /v/<vaultId>[/salt] to one Durable Object per vault.
import { DurableObject } from 'cloudflare:workers';
import { handleVault, json, MAX_BODY } from './vault.js';

export class Vault extends DurableObject {
  fetch(req) {
    const path = new URL(req.url).pathname.replace(/^\/v\/[^/]+/, '');
    // one request at a time per vault, so the version check and the write are atomic
    return this.ctx.blockConcurrencyWhile(() => handleVault(this.ctx.storage, req, path));
  }
}

export default {
  async fetch(req, env) {
    const cors = {
      'access-control-allow-origin': env.ALLOWED_ORIGIN,
      'access-control-allow-methods': 'GET, POST, PUT, DELETE',
      'access-control-allow-headers': 'authorization, content-type',
      'access-control-max-age': '86400',
      vary: 'Origin',
    };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const m = new URL(req.url).pathname.match(/^\/v\/([A-Za-z0-9_-]{22})(\/salt)?$/);
    let res;
    if (!m) res = json(404, { error: 'Nicht gefunden.' });
    else if (!['GET', 'POST', 'PUT', 'DELETE'].includes(req.method)) res = json(405, { error: 'Methode nicht erlaubt.' });
    else if (Number(req.headers.get('content-length') || 0) > MAX_BODY) res = json(413, { error: 'Zu große Daten.' });
    else if (!(await (req.method === 'POST' ? env.CREATE_LIMITER : env.LIMITER).limit({ key: req.headers.get('cf-connecting-ip') || 'unknown' })).success) {
      res = json(429, { error: 'Zu viele Anfragen, bitte kurz warten.' });
    } else res = await env.VAULT.get(env.VAULT.idFromName(m[1])).fetch(req);

    res = new Response(res.body, res);
    for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
    res.headers.set('x-content-type-options', 'nosniff');
    return res;
  },
};
