import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deriveKeys, encryptJson, decryptJson, newSalt, newVaultId, PBKDF2_ITERATIONS } from '../src/crypto.js';
import { mergeData, stable, syncOnce, syncApi, createVault, joinVault, aadFor, EMPTY } from '../src/sync.js';
import { handleVault, LOCK_AFTER, MAX_CT } from '../worker/vault.js';

// ---------- fake Durable Object storage + fetch that routes into handleVault ----------
function fakeServer() {
  const vaults = new Map();
  const storageFor = (id) => {
    if (!vaults.has(id)) vaults.set(id, new Map());
    const m = vaults.get(id);
    return {
      get: async (k) => structuredClone(m.get(k)),
      put: async (k, v) => (typeof k === 'object' ? Object.entries(k).forEach(([a, b]) => m.set(a, structuredClone(b))) : m.set(k, structuredClone(v))),
      deleteAll: async () => m.clear(),
    };
  };
  const fetchFn = async (url, init) => {
    const [, id, path = ''] = new URL(url).pathname.match(/^\/v\/([^/]+)(\/salt)?$/);
    return handleVault(storageFor(id), new Request(url, init), path);
  };
  return { vaults, fetchFn, storageFor };
}
const BASE = 'https://sync.test';

test('crypto: key derivation, round trip, wrong key and wrong vault fail', async () => {
  assert.equal(PBKDF2_ITERATIONS, 600000);
  const salt = newSalt();
  const a = await deriveKeys('richtig-langes-passwort', salt);
  const b = await deriveKeys('richtig-langes-passwort', salt);
  const wrong = await deriveKeys('falsches-langes-passwort', salt);
  assert.equal(a.token, b.token);
  assert.notEqual(a.token, wrong.token);
  assert.equal(a.token.length, 43);
  assert.equal(newVaultId().length, 22);
  const enc = await encryptJson(a.key, { x: 'Gold' }, 'gold-tracker:v1');
  assert.ok(!enc.ct.includes('Gold'));
  assert.deepEqual(await decryptJson(b.key, enc, 'gold-tracker:v1'), { x: 'Gold' });
  await assert.rejects(decryptJson(wrong.key, enc, 'gold-tracker:v1'), /Entschlüsselung fehlgeschlagen/);
  await assert.rejects(decryptJson(a.key, enc, 'gold-tracker:v2'), /Entschlüsselung fehlgeschlagen/);
  await assert.rejects(crypto.subtle.exportKey('raw', a.key)); // AES key cannot be read out
});

const P = (id, updatedAt, extra = {}) => ({ id, productId: null, name: id, metal: 'gold', kind: 'coin', fineGrams: 1, fineness: 999.9, qty: 1,
  buyDate: '2026-01-01', paidTotal: 100, dealer: '', note: '', buybackOverride: null, sales: [], updatedAt, ...extra });
const D = (positions = [], deleted = {}, history = [], settings = null) => ({ positions, deleted, history, settings });

test('merge: union, newer wins, tombstones, history, settings', () => {
  const a = D([P('x', 1, { note: 'alt' }), P('y', 5)], {}, [{ date: '2026-01-01', fetchedAt: '2026-01-01T08:00Z', perGram: { gold: 1 } }], { margins: {}, updatedAt: 3 });
  const b = D([P('x', 2, { note: 'neu' }), P('z', 1)], { y: 6 }, [{ date: '2026-01-01', fetchedAt: '2026-01-01T09:00Z', perGram: { gold: 2 } }], { margins: {}, updatedAt: 1 });
  const m = mergeData(a, b);
  assert.deepEqual(m.positions.map((p) => p.id), ['x', 'z']);
  assert.equal(m.positions[0].note, 'neu');
  assert.equal(m.history[0].perGram.gold, 2);
  assert.equal(m.settings.updatedAt, 3);
  // a position edited after its deletion survives
  assert.deepEqual(mergeData(D([P('y', 9)]), D([], { y: 6 })).positions.map((p) => p.id), ['y']);
  assert.equal(stable(mergeData(a, b)), stable(mergeData(mergeData(a, b), b)));
  assert.equal(stable({ b: 1, a: [2, { d: 1, c: 2 }] }), stable({ a: [2, { c: 2, d: 1 }], b: 1 }));
});

test('two devices sync through the server; server only stores ciphertext', async () => {
  const srv = fakeServer();
  const pass = 'mein geheimes sync passwort';
  const keysA = await createVault(BASE, pass, srv.fetchFn);
  const keysB = await joinVault(BASE, keysA.vaultId, pass, srv.fetchFn);
  await assert.rejects(joinVault(BASE, keysA.vaultId, 'falsches passwort!!', srv.fetchFn), /Sync-Passwort falsch/);
  await assert.rejects(createVault(BASE, 'kurz', srv.fetchFn), /mindestens 12/);

  const device = (keys, data) => {
    const d = { data, run: () => syncOnce({ api: syncApi(BASE, keys.vaultId, keys.token, srv.fetchFn), key: keys.key, aad: aadFor(keys.vaultId),
      getLocal: () => d.data, applyMerged: async (m) => { d.data = mergeData(d.data, m); } }) };
    return d;
  };
  const A = device(keysA, D([P('kauf-a', 10, { name: 'Philharmoniker' })], {}, [], { margins: {}, updatedAt: 1 }));
  const B = device(keysB, D([P('kauf-b', 11)]));
  await A.run(); await B.run(); await A.run();
  assert.deepEqual(A.data.positions.map((p) => p.id), ['kauf-a', 'kauf-b']);
  assert.equal(stable(A.data), stable(B.data));

  const stored = JSON.stringify([...srv.vaults.get(keysA.vaultId).entries()]);
  assert.ok(!stored.includes('Philharmoniker') && !stored.includes(pass) && !stored.includes(keysA.token), 'server holds no plaintext, passphrase or token');

  // delete on B reaches A
  B.data = { ...B.data, positions: B.data.positions.filter((p) => p.id !== 'kauf-a'), deleted: { 'kauf-a': 20 } };
  await B.run(); await A.run();
  assert.deepEqual(A.data.positions.map((p) => p.id), ['kauf-b']);

  // concurrent write: A pushes a stale version, gets a conflict, retries and keeps both changes
  const api = syncApi(BASE, keysA.vaultId, keysA.token, srv.fetchFn);
  const before = await api.get();
  B.data = mergeData(B.data, D([P('kauf-c', 30)]));
  await B.run();
  assert.equal((await api.put(before.version, { iv: 'AAAAAAAAAAAAAAAA', ct: 'AAAA' })).conflict, true);
  A.data = mergeData(A.data, D([P('kauf-d', 31)]));
  await A.run(); await B.run();
  assert.deepEqual(B.data.positions.map((p) => p.id), ['kauf-b', 'kauf-c', 'kauf-d']);
});

test('server: auth, lockout, validation, size limit, delete', async () => {
  const srv = fakeServer();
  const id = newVaultId();
  const st = srv.storageFor(id);
  const req = (method, body, token, path = '') => handleVault(st, new Request(`${BASE}/v/${id}${path}`, {
    method, body: body ? JSON.stringify(body) : undefined, headers: token ? { authorization: `Bearer ${token}` } : {},
  }), path, 1000);
  const token = 'A'.repeat(43);
  assert.equal((await req('GET', null, token)).status, 404);
  assert.equal((await req('POST', { salt: 'x', token })).status, 400);
  assert.equal((await req('POST', { salt: 'S'.repeat(22), token })).status, 201);
  assert.equal((await req('POST', { salt: 'S'.repeat(22), token: 'B'.repeat(43) })).status, 409, 'cannot take over an existing vault');
  assert.equal((await req('GET', null, null, '/salt')).status, 200);
  assert.equal((await req('GET')).status, 401);
  assert.equal((await req('PUT', { baseVersion: 0, iv: 'A'.repeat(16), ct: 'A'.repeat(MAX_CT + 1) }, token)).status, 400);
  assert.equal((await req('PUT', { baseVersion: 0, iv: '<script>', ct: 'AAAA' }, token)).status, 400);
  assert.equal((await req('PUT', { baseVersion: 0, iv: 'A'.repeat(16), ct: 'AAAA' }, token)).status, 200);
  assert.equal((await req('PUT', { baseVersion: 0, iv: 'A'.repeat(16), ct: 'BBBB' }, token)).status, 409);
  for (let i = 0; i < LOCK_AFTER; i++) await req('GET', null, 'X'.repeat(43));
  assert.equal((await req('GET', null, token)).status, 429, 'locked after repeated failures, even for the right token');
  const later = await handleVault(st, new Request(`${BASE}/v/${id}`, { headers: { authorization: `Bearer ${token}` } }), '', 1000 + 16 * 60000);
  assert.equal(later.status, 200);
  assert.equal((await later.json()).ct, 'AAAA');
  assert.equal((await handleVault(st, new Request(`${BASE}/v/${id}`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } }), '', 2e6)).status, 200);
  assert.equal((await req('GET', null, token)).status, 404);
  assert.equal(EMPTY.positions.length, 0);
});
