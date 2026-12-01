import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backupData, validateBackup, purchasesCsv, salesCsv } from '../src/backup.js';
import { DEFAULT_MARGINS } from '../src/calc.js';
import { makeSample } from '../src/sample.js';
import { toCsv } from '../src/format.js';

const pos = { id: 'a', productId: null, name: 'Test', metal: 'gold', kind: 'coin', fineGrams: 10, fineness: 999.9, qty: 2,
  buyDate: '2026-01-01', paidTotal: 2000, dealer: 'X', note: '', buybackOverride: null, sales: [{ id: 's', date: '2026-02-01', qty: 1, received: 1100 }] };
const state = { positions: [pos], history: [{ date: '2026-01-01', perGram: { gold: 100 } }], settings: { margins: DEFAULT_MARGINS }, snap: null };

test('backup round trip', () => {
  const back = validateBackup(JSON.parse(JSON.stringify(backupData(state))));
  assert.deepEqual(back.positions, [pos]);
  assert.deepEqual(back.history, state.history);
  assert.deepEqual(back.settings.margins, DEFAULT_MARGINS);
});

test('import rejects broken files', () => {
  const bad = (patch) => () => validateBackup({ app: 'gold-tracker', history: [], positions: [{ ...pos, ...patch }] });
  assert.throws(() => validateBackup({}), /keine Gold-Tracker-Datei/);
  assert.throws(bad({ metal: 'kupfer' }), /Metall/);
  assert.throws(bad({ qty: 0 }), /Stückzahl/);
  assert.throws(bad({ buyDate: '1.1.2026' }), /Kaufdatum/);
  assert.throws(bad({ sales: [{ date: '2026-02-01', qty: 3, received: 1 }] }), /mehr verkauft/);
  assert.throws(() => validateBackup({ app: 'gold-tracker', positions: [], history: [{ date: 'x', perGram: {} }] }), /Kursverlauf/);
});

test('CSV rows', () => {
  const buys = purchasesCsv([pos], { gold: 100 });
  assert.equal(buys[1][0], '01.01.2026');
  assert.equal(buys[1][9], 1000); // open cost: 1 of 2 pieces
  assert.equal(buys[1][10], 1000); // 1 × 10 g × 100
  const sales = salesCsv([pos]);
  assert.deepEqual(sales[1].slice(3, 8), [1, 1100, 1000, 100, 10]);
  assert.match(toCsv(sales), /^﻿Verkaufsdatum;/);
});

test('sample data is flagged and consistent', () => {
  const { positions, history } = makeSample({ gold: 100, silver: 1, platinum: 40 }, new Date(2026, 11, 1));
  assert.ok(positions.every((p) => p.sample) && history.every((h) => h.sample));
  assert.equal(history.at(-1).date, '2026-12-01');
  assert.equal(history.at(-1).perGram.gold, 100);
  assert.doesNotThrow(() => validateBackup({ app: 'gold-tracker', positions, history }));
});

test('product discounts survive backup and sync validation, invalid ones are dropped', () => {
  const settings = { margins: DEFAULT_MARGINS, updatedAt: 5, productDiscounts: {
    'phil-gold-1/25 oz': { metal: 'gold', discount: 0.06 }, kaputt: { metal: 'kupfer', discount: 0.1 }, zuviel: { metal: 'gold', discount: 3 } } };
  const back = validateBackup({ app: 'gold-tracker', positions: [], history: [], settings });
  assert.deepEqual(back.settings.productDiscounts, { 'phil-gold-1/25 oz': { metal: 'gold', discount: 0.06 } });
  assert.equal(back.settings.updatedAt, 5);
  assert.deepEqual(validateBackup({ app: 'gold-tracker', positions: [], history: [] }).settings.productDiscounts, {});
});
