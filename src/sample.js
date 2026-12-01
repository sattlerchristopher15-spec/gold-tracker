// Demo data for trying the app. Everything carries sample:true so it can be removed again.
import { productById } from './products.js';
import { localIsoDate } from './format.js';

const FALLBACK = { gold: 108, silver: 1.3, platinum: 38.5 }; // EUR/g, used when no price was loaded yet
const DAYS = 420;
const r2 = (v) => Math.round(v * 100) / 100;

export function makeSample(perGram, today = new Date()) {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const cur = { ...(perGram ?? FALLBACK) };
  const history = [];
  for (let d = 0; d <= DAYS; d++) {
    const day = new Date(today);
    day.setDate(day.getDate() - d);
    history.push({ date: localIsoDate(day), fetchedAt: day.toISOString(), source: 'Beispieldaten', perGram: { ...cur }, sample: true });
    for (const m in cur) cur[m] *= 1 - 0.0007 + (rnd() - 0.5) * 0.02; // walking back in time: slight uptrend forward
  }
  history.reverse();
  const at = (daysAgo) => history[DAYS - daysAgo];

  const mk = (productId, qty, daysAgo, premium) => {
    const p = productById(productId);
    return {
      id: crypto.randomUUID(), productId, name: p.name, metal: p.metal, kind: p.kind, fineGrams: p.fineGrams, fineness: p.fineness,
      qty, buyDate: at(daysAgo).date, paidTotal: r2(qty * p.fineGrams * at(daysAgo).perGram[p.metal] * (1 + premium)),
      dealer: 'Beispielhändler', note: '', buybackOverride: null, sales: [], sample: true,
    };
  };

  const silver = mk('phil-silver-1 oz', 20, 300, 0.18);
  silver.sales = [{ id: crypto.randomUUID(), date: at(30).date, qty: 5, received: r2(5 * silver.fineGrams * at(30).perGram.silver * 0.95) }];
  const dukat = mk('trade-dukat1', 2, 100, 0.06);
  dukat.buybackOverride = r2(dukat.fineGrams * at(0).perGram.gold * 1.15);
  dukat.note = 'Sammlerstück, eigener Ankaufswert';

  return {
    positions: [mk('phil-gold-1 oz', 2, 400, 0.03), mk('bar-gold-10', 1, 200, 0.04), silver, dukat, mk('phil-platinum-1 oz', 1, 60, 0.06)],
    history,
  };
}
