// Device sync: merge rules, one sync run, and the client for the sync server.
// Synced data = { positions, deleted: { id: timestamp }, history, settings }. Sample data never leaves the device.
import { validateBackup } from './backup.js';
import { deriveKeys, encryptJson, decryptJson, newSalt, newVaultId } from './crypto.js';

export const EMPTY = { positions: [], deleted: {}, history: [], settings: null };
export const VAULT_ID = /^[A-Za-z0-9_-]{22}$/;
export const aadFor = (vaultId) => `gold-tracker:${vaultId}`;

/** b wins over a on equal timestamps, so two devices converge on the same record. */
const newer = (a, b) => (b && (!a || (b.updatedAt ?? 0) >= (a.updatedAt ?? 0)) ? b : a);

/** Last-writer-wins per position, deletions as tombstones, history per day (later fetch wins). Output is sorted. */
export function mergeData(a, b) {
  const deleted = { ...a.deleted };
  for (const [id, t] of Object.entries(b.deleted)) deleted[id] = Math.max(deleted[id] ?? 0, t);

  const pos = new Map(a.positions.map((p) => [p.id, p]));
  for (const p of b.positions) pos.set(p.id, newer(pos.get(p.id), p));
  const positions = [...pos.values()].filter((p) => !(deleted[p.id] >= (p.updatedAt ?? 0))).sort((x, y) => (x.id < y.id ? -1 : 1));

  const hist = new Map(a.history.map((h) => [h.date, h]));
  for (const h of b.history) {
    const cur = hist.get(h.date);
    if (!cur || (h.fetchedAt ?? '') >= (cur.fetchedAt ?? '')) hist.set(h.date, h);
  }
  const history = [...hist.values()].sort((x, y) => x.date.localeCompare(y.date));

  return { positions, deleted: Object.fromEntries(Object.entries(deleted).sort()), history, settings: newer(a.settings, b.settings) };
}

/** JSON with sorted keys, to compare data regardless of key order. */
export function stable(v) {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}

/** Decrypted server data is still checked like an imported backup before it touches local data. */
export function fromPayload(p) {
  const clean = validateBackup({ app: 'gold-tracker', positions: p?.positions ?? [], history: p?.history ?? [], settings: p?.settings });
  const deleted = {};
  for (const [id, t] of Object.entries(p?.deleted ?? {})) if (typeof t === 'number' && Number.isFinite(t)) deleted[id] = t;
  return { positions: clean.positions, deleted, history: clean.history, settings: p?.settings ? clean.settings : null };
}

const ERRORS = {
  400: 'Ungültige Anfrage an den Sync-Server.', 401: 'Sync-Passwort falsch.', 404: 'Sync-Code unbekannt oder Sync-Daten gelöscht.',
  413: 'Datenmenge zu groß für den Sync.', 429: 'Zu viele Anfragen oder Fehlversuche. Bitte einige Minuten warten.',
};

export function syncApi(base, vaultId, token, fetchFn = fetch) {
  const url = `${base.replace(/\/$/, '')}/v/${vaultId}`;
  const call = async (method, path = '', body = null, auth = true) => {
    let res;
    try {
      res = await fetchFn(url + path, {
        method,
        headers: { ...(auth ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      throw new Error('Keine Verbindung zum Sync-Server.');
    }
    const data = await res.json().catch(() => ({}));
    if (res.ok || res.status === 409) return { status: res.status, ...data };
    throw new Error(ERRORS[res.status] ?? `Sync-Server meldet Fehler ${res.status}.`);
  };
  return {
    salt: () => call('GET', '/salt', null, false),
    create: (salt) => call('POST', '', { salt, token }, false),
    get: () => call('GET'),
    put: async (baseVersion, enc) => {
      const r = await call('PUT', '', { baseVersion, ...enc });
      return { conflict: r.status === 409, version: r.version };
    },
    remove: () => call('DELETE'),
  };
}

/** Pull, merge, apply locally, push if the server lacks something. Retries on concurrent writes. */
export async function syncOnce({ api, key, aad, getLocal, applyMerged }) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const remote = await api.get();
    const remoteData = remote.ct ? fromPayload(await decryptJson(key, remote, aad)) : EMPTY;
    const merged = mergeData(getLocal(), remoteData);
    await applyMerged(merged);
    if (stable(merged) === stable(mergeData(remoteData, EMPTY))) return;
    const r = await api.put(remote.version, await encryptJson(key, { v: 1, ...merged }, aad));
    if (!r.conflict) return;
  }
  throw new Error('Zu viele gleichzeitige Änderungen, bitte erneut synchronisieren.');
}

export const PASS_MIN = 12;

export async function createVault(base, passphrase, fetchFn = fetch) {
  if (passphrase.length < PASS_MIN) throw new Error(`Das Passwort braucht mindestens ${PASS_MIN} Zeichen.`);
  const vaultId = newVaultId(), salt = newSalt();
  const { key, token } = await deriveKeys(passphrase, salt);
  const r = await syncApi(base, vaultId, token, fetchFn).create(salt);
  if (r.status !== 201) throw new Error('Sync konnte nicht angelegt werden, bitte erneut versuchen.');
  return { vaultId, token, key };
}

/** Checks code and passphrase against the server before anything is stored. */
export async function joinVault(base, code, passphrase, fetchFn = fetch) {
  const vaultId = code.trim();
  if (!VAULT_ID.test(vaultId)) throw new Error('Der Sync-Code hat 22 Zeichen (Buchstaben, Ziffern, - und _).');
  const { salt } = await syncApi(base, vaultId, '', fetchFn).salt();
  const { key, token } = await deriveKeys(passphrase, salt);
  const remote = await syncApi(base, vaultId, token, fetchFn).get();
  if (remote.ct) await decryptJson(key, remote, aadFor(vaultId));
  return { vaultId, token, key };
}
