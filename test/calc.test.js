import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../src/calc.js';
import { PRODUCTS, productById } from '../src/products.js';
import * as f from '../src/format.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

const pos = (o = {}) => ({
  id: 'p1', productId: 'phil-gold-1 oz', name: 'Phil 1 oz', metal: 'gold', kind: 'coin',
  fineGrams: c.OZ, fineness: 999.9, qty: 4, buyDate: '2025-01-10', paidTotal: 10000,
  dealer: '', note: '', buybackOverride: null, sales: [], ...o,
});

test('gram prices: spot, Ankauf, Verkauf', () => {
  const g = c.spotPerGram(3110.35);
  near(g, 100);
  near(c.buybackPrice(g, 0.005), 99.5);
  near(c.sellPrice(g, 0.05), 105);
  const p = c.pricesPerGram({ gold: 100, silver: 1 }, c.DEFAULT_MARGINS);
  near(p.gold, 99.5); near(p.silver, 0.95);
  near(c.pricesPerGram({ gold: 100, silver: 1 }, c.DEFAULT_MARGINS, 'sell').silver, 1.05);
});

test('position value and profit', () => {
  const s = c.positionStats(pos(), { gold: 100 });
  assert.equal(s.openQty, 4);
  near(s.value, 4 * c.OZ * 100);
  near(s.invested, 10000);
  near(s.pl, 4 * c.OZ * 100 - 10000);
  near(s.plPct, (s.pl / 10000) * 100);
});

test('buyback override per piece wins over spot', () => {
  const s = c.positionStats(pos({ buybackOverride: 3000 }), { gold: 100 });
  near(s.value, 12000);
  near(s.pl, 2000);
  near(s.plPct, 20);
});

test('no price known → value null, no crash', () => {
  const s = c.positionStats(pos(), null);
  assert.equal(s.value, null);
  assert.equal(s.pl, null);
  const p = c.portfolio([pos()], {});
  assert.equal(p.value, null);
  near(p.invested, 10000);
});

test('partial sale splits cost per piece', () => {
  const p1 = c.addSale(pos(), { id: 's1', date: '2026-01-01', qty: 1, received: 3000 });
  assert.equal(c.openQty(p1), 3);
  const r = c.saleResult(p1, p1.sales[0]);
  near(r.cost, 2500);
  near(r.pl, 500);
  near(r.plPct, 20);
  const s = c.positionStats(p1, { gold: 100 });
  near(s.invested, 7500);
  near(s.value, 3 * c.OZ * 100);
});

test('sale validation', () => {
  const p = c.addSale(pos(), { id: 's1', date: '2026-01-01', qty: 3, received: 1 });
  assert.throws(() => c.addSale(p, { id: 's2', date: '2026-01-02', qty: 2, received: 1 }), /Nur noch 1 Stück/);
  assert.throws(() => c.addSale(p, { id: 's2', date: '2026-01-02', qty: 0, received: 1 }));
  assert.throws(() => c.addSale(p, { id: 's2', date: '2026-01-02', qty: 1.5, received: 1 }));
  assert.throws(() => c.addSale(p, { id: 's2', date: '2026-01-02', qty: 1, received: NaN }));
});

test('portfolio: fully sold positions drop out, realised profit counted', () => {
  const sold = c.addSale(pos({ id: 'p2', qty: 1, paidTotal: 2000 }), { id: 's', date: '2026-01-01', qty: 1, received: 2600 });
  const silver = pos({ id: 'p3', metal: 'silver', fineGrams: c.OZ * 0.999, qty: 10, paidTotal: 400 });
  const p = c.portfolio([pos(), sold, silver], { gold: 100, silver: 1 });
  assert.equal(p.openCount, 2);
  near(p.invested, 10400);
  near(p.value, 4 * c.OZ * 100 + 10 * c.OZ * 0.999);
  near(p.realized, 600);
  near(p.fineGrams.gold, 4 * c.OZ);
  near(p.fineGrams.silver, 10 * c.OZ * 0.999);
  assert.equal(p.fineGrams.platinum, 0);
});

test('calibration: 1 oz Philharmoniker at 3.793,92 €', () => {
  const spotG = 3812.98 / c.OZ;
  const d = c.calibrateDiscount(3793.92, c.OZ, spotG);
  near(d, 1 - 3793.92 / 3812.98);
  near(c.buybackPrice(spotG, d) * c.OZ, 3793.92);
  assert.throws(() => c.calibrateDiscount(0, c.OZ, spotG));
});

test('purchase hint', () => {
  const h = c.purchaseHint(1050, 10, 100);
  near(h.perGram, 105);
  near(h.overPct, 5);
  assert.equal(c.purchaseHint(0, 10, 100), null);
  assert.equal(c.purchaseHint(100, 1, null).overPct, null);
});

test('history: one snapshot per day, day change', () => {
  let h = [];
  h = c.upsertHistory(h, { date: '2026-11-29', perGram: { gold: 100 } });
  assert.equal(c.dayChange(h, 'gold'), null);
  h = c.upsertHistory(h, { date: '2026-11-30', perGram: { gold: 101 } });
  h = c.upsertHistory(h, { date: '2026-11-30', perGram: { gold: 102 } });
  h = c.upsertHistory(h, { date: '2026-11-28', perGram: { gold: 99 } });
  assert.deepEqual(h.map((x) => x.date), ['2026-11-28', '2026-11-29', '2026-11-30']);
  const d = c.dayChange(h, 'gold');
  near(d.abs, 2); near(d.pct, 2);
  assert.equal(c.historySince(h, '2026-11-29').length, 2);
});

test('products: fine weights match Münze Österreich (2 decimals)', () => {
  const g = (id) => Math.round(productById(id).fineGrams * 100) / 100;
  assert.equal(g('phil-gold-1 oz'), 31.10);
  assert.equal(g('phil-gold-1/25 oz'), 1.24);
  assert.equal(g('phil-silver-1 oz'), 31.07);
  assert.equal(g('phil-platinum-1 oz'), 31.10);
  assert.equal(g('trade-dukat1'), 3.44);
  assert.equal(g('trade-dukat4'), 13.77);
  assert.equal(g('trade-kronen10'), 3.05);
  assert.equal(g('trade-kronen20'), 6.10);
  assert.equal(g('trade-kronen100'), 30.49);
  assert.equal(g('trade-gulden4'), 2.90);
  assert.equal(g('trade-gulden8'), 5.81);
  assert.equal(new Set(PRODUCTS.map((p) => p.id)).size, PRODUCTS.length);
  assert.equal(PRODUCTS.filter((p) => p.group === 'bar').length, 14);
});

test('format de-AT', () => {
  assert.equal(f.eur(1234.56), '1.234,56 €');
  assert.equal(f.signedPct(5.04), '+5,0 %');
  assert.equal(f.date('2026-01-05'), '05.01.2026');
  assert.equal(f.grams(31.1035), '31,1035 g');
  assert.equal(f.parseNumber('3.793,92'), 3793.92);
  assert.equal(f.parseNumber('3793.92'), 3793.92);
  assert.equal(f.parseNumber('3.793'), 3793);
  assert.equal(f.parseNumber('0,5 %'), 0.5);
  assert.ok(Number.isNaN(f.parseNumber('abc')));
  assert.equal(f.toCsv([['Name', 'Wert'], ['Phil; 1 oz', 3793.92]]), '﻿Name;Wert\r\n"Phil; 1 oz";3793,92');
});

test('own discount per product wins over the metal discount', () => {
  const bb = c.pricesPerGram({ gold: 100, silver: 1 }, c.DEFAULT_MARGINS, 'buyback', { 'phil-gold-1/25 oz': { metal: 'gold', discount: 0.06 } });
  near(bb.byProduct['phil-gold-1/25 oz'], 94);
  near(bb.gold, 99.5);
  const small = pos({ productId: 'phil-gold-1/25 oz', fineGrams: c.OZ / 25, qty: 25, paidTotal: 3000 });
  near(c.pieceValue(small, bb), (c.OZ / 25) * 94);
  near(c.pieceValue(pos(), bb), c.OZ * 99.5); // 1 oz has no own discount → metal
  assert.equal(c.pricesPerGram({ gold: 100 }, c.DEFAULT_MARGINS, 'sell').byProduct, undefined);
});

test('blended discount weights by spot value and skips own buyback values', () => {
  const perGram = { gold: 100, silver: 1, platinum: 40 };
  const bb = c.pricesPerGram(perGram, c.DEFAULT_MARGINS, 'buyback', { 'phil-gold-1/25 oz': { metal: 'gold', discount: 0.06 } });
  const big = pos({ id: 'a', qty: 1 }); // 1 oz at 0,5 %
  const small = pos({ id: 'b', productId: 'phil-gold-1/25 oz', fineGrams: c.OZ / 25, qty: 25 }); // also 1 oz in total, at 6 %
  near(c.blendedDiscount([big, small], perGram, bb), (0.005 + 0.06) / 2);
  const silver = pos({ id: 's', metal: 'silver', productId: 'phil-silver-1 oz', fineGrams: c.OZ * 0.999, qty: 10 });
  near(c.blendedDiscount([big, small, silver], perGram, bb, 'silver'), 0.05);
  near(c.blendedDiscount([big, pos({ id: 'o', buybackOverride: 9999 })], perGram, bb), 0.005);
  const sold = c.addSale(small, { id: 'x', date: '2026-01-01', qty: 25, received: 1 });
  near(c.blendedDiscount([big, sold], perGram, bb), 0.005); // sold pieces do not count
  assert.equal(c.blendedDiscount([], perGram, bb), null);
  assert.equal(c.blendedDiscount([big], null, null), null);
});
