// Sync server logic for one vault. `storage` is the Durable Object storage (get/put/deleteAll).
// The server only ever holds: salt (public), SHA-256 of the access token, version, ciphertext.
const B64U = /^[A-Za-z0-9_-]+$/;
export const MAX_CT = 1_500_000; // characters of base64 ciphertext (DO values are capped at 2 MB)
export const MAX_BODY = MAX_CT + 1000;
export const LOCK_AFTER = 10;
export const LOCK_MS = 15 * 60 * 1000;

export const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});

async function sha256Hex(s) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

const isB64u = (v, len) => typeof v === 'string' && B64U.test(v) && (len ? v.length === len : v.length > 0);

async function body(req) {
  const text = await req.text();
  if (text.length > MAX_BODY) return null;
  try { return JSON.parse(text); } catch { return null; }
}

/** path is '' or '/salt'. */
export async function handleVault(storage, req, path, now = Date.now()) {
  const meta = await storage.get('meta');

  if (path === '/salt') {
    if (req.method !== 'GET') return json(405, { error: 'Methode nicht erlaubt.' });
    return meta ? json(200, { salt: meta.salt }) : json(404, { error: 'Unbekannter Sync-Code.' });
  }
  if (path !== '') return json(404, { error: 'Nicht gefunden.' });

  if (req.method === 'POST') {
    if (meta) return json(409, { error: 'Sync-Code existiert bereits.' });
    const b = await body(req);
    if (!b || !isB64u(b.salt, 22) || !isB64u(b.token, 43)) return json(400, { error: 'Ungültige Anfrage.' });
    await storage.put('meta', { salt: b.salt, tokenHash: await sha256Hex(b.token), version: 0, failures: 0, lockedUntil: 0 });
    return json(201, { version: 0 });
  }

  if (!meta) return json(404, { error: 'Unbekannter Sync-Code.' });
  if (meta.lockedUntil > now) return json(429, { error: 'Zu viele Fehlversuche.' });

  const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
  if (!safeEqual(await sha256Hex(token), meta.tokenHash)) {
    meta.failures += 1;
    if (meta.failures >= LOCK_AFTER) { meta.lockedUntil = now + LOCK_MS; meta.failures = 0; }
    await storage.put('meta', meta);
    return json(401, { error: 'Nicht berechtigt.' });
  }
  if (meta.failures) { meta.failures = 0; await storage.put('meta', meta); }

  if (req.method === 'GET') {
    const blob = await storage.get('blob');
    return json(200, { version: meta.version, ...(blob || {}) });
  }
  if (req.method === 'PUT') {
    const b = await body(req);
    if (!b || !Number.isInteger(b.baseVersion) || !isB64u(b.iv, 16) || !isB64u(b.ct) || b.ct.length > MAX_CT) {
      return json(b ? 400 : 413, { error: 'Ungültige oder zu große Daten.' });
    }
    if (b.baseVersion !== meta.version) return json(409, { version: meta.version });
    meta.version += 1;
    await storage.put({ meta, blob: { iv: b.iv, ct: b.ct } });
    return json(200, { version: meta.version });
  }
  if (req.method === 'DELETE') {
    await storage.deleteAll();
    return json(200, { deleted: true });
  }
  return json(405, { error: 'Methode nicht erlaubt.' });
}
