// All money and weight calculations. Pure functions, no DOM, no storage.
//
// Data model (stored in IndexedDB, exported 1:1 in the JSON backup):
//
// Position  { id, productId|null, name, metal:'gold'|'silver'|'platinum', kind:'coin'|'bar',
//             fineGrams (per piece), fineness (e.g. 999.9), qty, buyDate:'YYYY-MM-DD',
//             paidTotal (EUR incl. premium), dealer, note,
//             buybackOverride: EUR per piece | null  (own Ankaufswert, e.g. collector coins),
//             sales: [ { id, date:'YYYY-MM-DD', qty, received (EUR) } ] }
// Settings  { margins: { gold: { discount, premium }, silver: {...}, platinum: {...} } }  fractions, 0.005 = 0,5 %
//           productDiscounts: { [productId]: { metal, discount } }  own discount per template, wins over the metal's
// Snapshot  { date:'YYYY-MM-DD', fetchedAt: ISO string, source, perGram: { gold, silver, platinum } }  spot EUR/g
//           price history = one snapshot per day, the last fetch of a day wins.

export const OZ = 31.1035;

export const DEFAULT_MARGINS = {
  gold: { discount: 0.005, premium: 0.005 },
  silver: { discount: 0.05, premium: 0.05 },
  platinum: { discount: 0.05, premium: 0.05 },
};

export const spotPerGram = (perOz) => perOz / OZ;
export const buybackPrice = (spotG, discount) => spotG * (1 - discount);
export const sellPrice = (spotG, premium) => spotG * (1 + premium);

/** Ankauf (side 'buyback') or Verkauf (side 'sell') price per gram for every metal.
 *  Ankauf also carries byProduct: the price per gram for products with their own discount. */
export function pricesPerGram(perGram, margins, side = 'buyback', productDiscounts = {}) {
  const out = {};
  for (const [metal, spot] of Object.entries(perGram)) {
    const m = margins[metal];
    out[metal] = side === 'sell' ? sellPrice(spot, m.premium) : buybackPrice(spot, m.discount);
  }
  if (side === 'buyback') {
    out.byProduct = {};
    for (const [id, p] of Object.entries(productDiscounts)) if (perGram[p.metal] != null) out.byProduct[id] = buybackPrice(perGram[p.metal], p.discount);
  }
  return out;
}

export const soldQty = (pos) => (pos.sales || []).reduce((s, x) => s + x.qty, 0);
export const openQty = (pos) => pos.qty - soldQty(pos);
export const costPerPiece = (pos) => pos.paidTotal / pos.qty;

/** Value of one piece today: own override, else fine weight × Ankaufspreis/g. null if no price known. */
export function pieceValue(pos, buybackG) {
  if (pos.buybackOverride != null) return pos.buybackOverride;
  const g = buybackG?.byProduct?.[pos.productId] ?? buybackG?.[pos.metal];
  return g == null ? null : pos.fineGrams * g;
}

/** Blended discount of the open pieces, weighted by their spot value: 1 − value at Ankauf ÷ value at spot.
 *  Pieces with an own buyback value are left out (that value is no discount). null when nothing is left. */
export function blendedDiscount(positions, perGram, buybackG, metal) {
  let spot = 0, value = 0;
  for (const p of positions) {
    if (p.buybackOverride != null || (metal && p.metal !== metal) || perGram?.[p.metal] == null) continue;
    const open = openQty(p);
    spot += open * p.fineGrams * perGram[p.metal];
    value += open * (pieceValue(p, buybackG) ?? 0);
  }
  return spot ? 1 - value / spot : null;
}

const pct = (part, base) => (base ? (part / base) * 100 : 0);

/** Figures for the still-open pieces of a position. value/pl are null when no price is known. */
export function positionStats(pos, buybackG) {
  const open = openQty(pos);
  const invested = open * costPerPiece(pos);
  const piece = pieceValue(pos, buybackG);
  const value = piece == null ? null : open * piece;
  const pl = value == null ? null : value - invested;
  return { openQty: open, invested, value, pl, plPct: pl == null ? null : pct(pl, invested) };
}

/** Realised result of one sale; cost basis is split evenly per piece. */
export function saleResult(pos, sale) {
  const cost = sale.qty * costPerPiece(pos);
  const pl = sale.received - cost;
  return { cost, pl, plPct: pct(pl, cost) };
}

/** Returns a new position with the sale appended. Throws on invalid quantity or amount. */
export function addSale(pos, sale) {
  if (!Number.isInteger(sale.qty) || sale.qty < 1) throw new Error('Stückzahl muss mindestens 1 sein.');
  if (sale.qty > openQty(pos)) throw new Error(`Nur noch ${openQty(pos)} Stück offen.`);
  if (!(sale.received >= 0)) throw new Error('Erhaltener Betrag fehlt.');
  return { ...pos, sales: [...(pos.sales || []), sale] };
}

export function portfolio(positions, buybackG) {
  const fineGrams = { gold: 0, silver: 0, platinum: 0 };
  let value = 0, invested = 0, openCount = 0, realized = 0, priced = true;
  for (const pos of positions) {
    const s = positionStats(pos, buybackG);
    for (const sale of pos.sales || []) realized += saleResult(pos, sale).pl;
    if (s.openQty === 0) continue;
    openCount++;
    invested += s.invested;
    fineGrams[pos.metal] += s.openQty * pos.fineGrams;
    if (s.value == null) priced = false; else value += s.value;
  }
  const pl = priced ? value - invested : null;
  return { value: priced ? value : null, invested, pl, plPct: pl == null ? null : pct(pl, invested), fineGrams, openCount, realized };
}

/** New discount from a real dealer buyback price for a product. */
export function calibrateDiscount(dealerPrice, fineGrams, spotG) {
  if (!(dealerPrice > 0 && fineGrams > 0 && spotG > 0)) throw new Error('Preis, Gewicht und Spotpreis müssen größer als 0 sein.');
  return 1 - dealerPrice / (fineGrams * spotG);
}

/** Live hint while entering a purchase: EUR per fine gram and % above today's Ankaufspreis. */
export function purchaseHint(paidTotal, totalFineGrams, buybackG) {
  if (!(paidTotal > 0 && totalFineGrams > 0)) return null;
  const perGram = paidTotal / totalFineGrams;
  return { perGram, overPct: buybackG > 0 ? pct(perGram - buybackG, buybackG) : null };
}

/** Insert or replace the snapshot for its date; result sorted by date ascending. */
export function upsertHistory(history, snap) {
  return [...history.filter((h) => h.date !== snap.date), snap].sort((a, b) => a.date.localeCompare(b.date));
}

/** Change of the latest day against the day before (spot EUR/g). null with fewer than 2 days. */
export function dayChange(history, metal) {
  const withMetal = history.filter((h) => h.perGram?.[metal] != null);
  if (withMetal.length < 2) return null;
  const now = withMetal.at(-1).perGram[metal], prev = withMetal.at(-2).perGram[metal];
  return { abs: now - prev, pct: pct(now - prev, prev) };
}

/** Snapshots on or after fromDate ('YYYY-MM-DD'). */
export const historySince = (history, fromDate) => history.filter((h) => h.date >= fromDate);
