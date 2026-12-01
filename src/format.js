// Display formats 1.234,56 € / TT.MM.JJJJ. de-AT groups plain numbers with a space and puts € in front,
// so numbers use de-DE grouping and the € sign is appended by hand.
const nf = (min, max = min) => new Intl.NumberFormat('de-DE', { minimumFractionDigits: min, maximumFractionDigits: max });
const n2 = nf(2), n1 = nf(1), n0to4 = nf(0, 4);

export const num = (v, digits = 2) => (digits === 2 ? n2 : nf(digits)).format(v);
export const eur = (v) => (v == null ? '–' : `${n2.format(v)} €`);
export const signedEur = (v) => (v == null ? '–' : `${v > 0 ? '+' : ''}${eur(v)}`);
export const signedPct = (v) => (v == null ? '–' : `${v > 0 ? '+' : ''}${n1.format(v)} %`);
export const grams = (v) => `${n0to4.format(v)} g`;

/** 'YYYY-MM-DD' → 'TT.MM.JJJJ' */
export const date = (iso) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');
export const dateTime = (isoTs) => {
  const d = new Date(isoTs);
  return `${date(localIsoDate(d))}, ${d.toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' })}`;
};
/** Local calendar date as 'YYYY-MM-DD' (toISOString would use UTC). */
export const localIsoDate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Parse user input like '3.793,92', '3793,92' or '3793.92'. NaN when not a number. */
export function parseNumber(s) {
  let t = String(s ?? '').trim().replace(/[\s€%]/g, '');
  if (!t) return NaN;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ''); // '3.793' = thousands
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
}

/** CSV for Excel (de): semicolon, decimal comma, BOM so umlauts survive. */
export function toCsv(rows) {
  const cell = (v) => {
    if (v == null) return '';
    if (typeof v === 'number') return String(v).replace('.', ',');
    const s = String(v);
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n');
}
