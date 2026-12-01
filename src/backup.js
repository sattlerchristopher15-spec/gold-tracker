// JSON backup (full data incl. price history) and CSV export for Excel.
import { DEFAULT_MARGINS, positionStats, saleResult, soldQty } from './calc.js';
import { METALS, METAL_NAMES } from './products.js';
import { date } from './format.js';

export function backupData(s) {
  return { app: 'gold-tracker', version: 1, exportedAt: new Date().toISOString(), positions: s.positions, history: s.history, settings: s.settings, snap: s.snap };
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const fail = (msg) => { throw new Error(`Ungültige Sicherung: ${msg}`); };

/** Checks an imported file before anything is overwritten. Returns clean data or throws. */
export function validateBackup(d) {
  if (!d || d.app !== 'gold-tracker' || !Array.isArray(d.positions) || !Array.isArray(d.history)) fail('keine Gold-Tracker-Datei.');
  const positions = d.positions.map((p, i) => {
    const where = `Position ${i + 1}`;
    if (typeof p?.id !== 'string' || !p.id) fail(`${where} ohne ID.`);
    if (!METALS.includes(p.metal)) fail(`${where}: unbekanntes Metall.`);
    if (!(num(p.fineGrams) && p.fineGrams > 0)) fail(`${where}: Feingewicht fehlt.`);
    if (!(Number.isInteger(p.qty) && p.qty > 0)) fail(`${where}: Stückzahl ungültig.`);
    if (!(num(p.paidTotal) && p.paidTotal >= 0)) fail(`${where}: Kaufpreis ungültig.`);
    if (!ISO.test(p.buyDate)) fail(`${where}: Kaufdatum ungültig.`);
    if (p.buybackOverride != null && !(num(p.buybackOverride) && p.buybackOverride >= 0)) fail(`${where}: Ankaufswert ungültig.`);
    const sales = (p.sales ?? []).map((s) => {
      if (!(Number.isInteger(s?.qty) && s.qty > 0 && num(s.received) && ISO.test(s.date))) fail(`${where}: Verkauf ungültig.`);
      return { id: String(s.id ?? crypto.randomUUID()), date: s.date, qty: s.qty, received: s.received };
    });
    const clean = {
      id: p.id, productId: p.productId ?? null, name: String(p.name ?? ''), metal: p.metal, kind: p.kind === 'bar' ? 'bar' : 'coin',
      fineGrams: p.fineGrams, fineness: num(p.fineness) ? p.fineness : null, qty: p.qty, buyDate: p.buyDate, paidTotal: p.paidTotal,
      dealer: String(p.dealer ?? ''), note: String(p.note ?? ''), buybackOverride: p.buybackOverride ?? null, sales,
      ...(num(p.updatedAt) ? { updatedAt: p.updatedAt } : {}),
      ...(p.sample ? { sample: true } : {}),
    };
    if (soldQty(clean) > clean.qty) fail(`${where}: mehr verkauft als gekauft.`);
    return clean;
  });
  const history = d.history.map((h) => {
    if (!ISO.test(h?.date) || !h.perGram || !Object.values(h.perGram).every(num)) fail(`Kursverlauf ${h?.date ?? ''} ungültig.`);
    return h;
  });
  const margins = structuredClone(DEFAULT_MARGINS);
  for (const m of METALS) {
    const x = d.settings?.margins?.[m];
    if (x && num(x.discount) && num(x.premium)) margins[m] = { discount: x.discount, premium: x.premium };
  }
  const snap = d.snap?.perGram && Object.values(d.snap.perGram).every(num) ? d.snap : null;
  const productDiscounts = {};
  for (const [id, x] of Object.entries(d.settings?.productDiscounts ?? {})) {
    if (METALS.includes(x?.metal) && num(x.discount) && x.discount > -1 && x.discount < 1) productDiscounts[id] = { metal: x.metal, discount: x.discount };
  }
  const settings = { margins, productDiscounts, ...(num(d.settings?.updatedAt) ? { updatedAt: d.settings.updatedAt } : {}) };
  return { positions, history, settings, snap };
}

const r2 = (v) => (v == null ? null : Math.round(v * 100) / 100);

export function purchasesCsv(positions, buybackG) {
  const rows = [['Kaufdatum', 'Produkt', 'Metall', 'Art', 'Stück gekauft', 'Stück offen', 'Feingewicht je Stück (g)', 'Feinheit',
    'Bezahlt gesamt (€)', 'Kaufpreis offen (€)', 'Wert heute offen (€)', 'Gewinn/Verlust offen (€)', 'Händler', 'Notiz']];
  for (const p of positions) {
    const s = positionStats(p, buybackG);
    rows.push([date(p.buyDate), p.name, METAL_NAMES[p.metal], p.kind === 'bar' ? 'Barren' : 'Münze', p.qty, s.openQty,
      Math.round(p.fineGrams * 10000) / 10000, p.fineness, r2(p.paidTotal), r2(s.invested), r2(s.value), r2(s.pl), p.dealer, p.note]);
  }
  return rows;
}

export function salesCsv(positions) {
  const rows = [['Verkaufsdatum', 'Produkt', 'Metall', 'Stück', 'Erhalten (€)', 'Kaufpreis anteilig (€)', 'Gewinn/Verlust (€)', 'Gewinn/Verlust (%)', 'Kaufdatum', 'Händler (Kauf)']];
  for (const p of positions) {
    for (const sale of p.sales ?? []) {
      const r = saleResult(p, sale);
      rows.push([date(sale.date), p.name, METAL_NAMES[p.metal], sale.qty, r2(sale.received), r2(r.cost), r2(r.pl), r2(r.plPct), date(p.buyDate), p.dealer]);
    }
  }
  return rows;
}
