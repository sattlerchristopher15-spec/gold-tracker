import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchSpot, isFresh } from '../src/prices.js';
import { OZ } from '../src/calc.js';

const fakeFetch = (map) => async (url) => {
  const key = Object.keys(map).find((k) => url.includes(k));
  const body = map[key];
  return body instanceof Error ? Promise.reject(body) : { ok: body !== 500, status: body === 500 ? 500 : 200, json: async () => body };
};
const OK = {
  frankfurter: { rates: { EUR: 0.9 } },
  XAU: { price: 3110.35 / 0.9 }, XAG: { price: 31.1035 / 0.9 }, XPT: { price: 1555.175 / 0.9 },
};

test('fetchSpot converts USD/oz to EUR/g', async () => {
  const s = await fetchSpot(fakeFetch(OK), new Date(2026, 11, 1, 9, 30));
  assert.equal(s.date, '2026-12-01');
  assert.ok(Math.abs(s.perGram.gold - 100) < 1e-9);
  assert.ok(Math.abs(s.perGram.silver - 1) < 1e-9);
  assert.ok(Math.abs(s.perGram.platinum - 50) < 1e-9);
  assert.match(s.source, /gold-api/);
});

test('fetchSpot throws on HTTP error, network error or bad data', async () => {
  await assert.rejects(fetchSpot(fakeFetch({ ...OK, XAG: 500 })), /HTTP 500/);
  await assert.rejects(fetchSpot(fakeFetch({ ...OK, frankfurter: new Error('offline') })), /offline/);
  await assert.rejects(fetchSpot(fakeFetch({ ...OK, XPT: { price: null } })), /platinum/);
  await assert.rejects(fetchSpot(fakeFetch({ ...OK, frankfurter: { rates: {} } })), /USD→EUR/);
});

test('isFresh: 10 minute window', () => {
  const t = Date.parse('2026-12-01T09:00:00Z');
  const snap = { fetchedAt: '2026-12-01T09:00:00Z' };
  assert.equal(isFresh(snap, t + 9 * 60e3), true);
  assert.equal(isFresh(snap, t + 10 * 60e3), false);
  assert.equal(isFresh(null, t), false);
  assert.ok(OZ);
});
