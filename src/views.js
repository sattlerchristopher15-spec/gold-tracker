// Screens as HTML strings. All user text goes through esc().
import * as f from './format.js';
import { METALS, METAL_NAMES, GROUP_NAMES, PRODUCTS, productById } from './products.js';
import { positionStats, portfolio, saleResult, openQty, dayChange, historySince, purchaseHint, calibrateDiscount, blendedDiscount } from './calc.js';
import { SOURCE } from './prices.js';
import { lineChart } from './charts.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const cls = (v) => (v > 0 ? 'gain' : v < 0 ? 'loss' : '');
const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
const daysAgo = (n) => f.localIsoDate(new Date(Date.now() - n * 864e5));
const pressed = (on) => `aria-pressed="${on}"`;
/** One-time highlight right after a new price arrived: green up, orange down. */
const flash = (s, m) => (s.flash?.[m] ? `flash-${s.flash[m]}` : '');
export const GROUPS_BY_METAL = { gold: ['phil', 'bar', 'trade', 'custom'], silver: ['phil', 'bar', 'custom'], platinum: ['phil', 'custom'] };

const ICON = {
  refresh: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg>',
};

/** Factor that turns a spot price into Ankauf ('buyback') or Verkauf ('sell'). */
export const sideFactor = (s, metal, side = 'buyback') => {
  const m = s.settings.margins[metal];
  return side === 'sell' ? 1 + m.premium : 1 - m.discount;
};

function change(s, metal, factor) {
  const d = dayChange(s.history, metal);
  if (!d) return '<span class="muted small">Tagesänderung ab dem 2. Tag</span>';
  const prev = s.history.filter((h) => h.perGram?.[metal] != null).at(-2).date;
  return `<span class="small ${cls(d.abs)}">${f.signedEur(d.abs * factor)} (${f.signedPct(d.pct)})</span> <span class="muted small ref">ggü. ${f.date(prev).slice(0, 6)}</span>`;
}

export function priceBar(s) {
  let text;
  if (s.priceStatus === 'loading' && !s.snap) text = 'Preis wird geladen …';
  else if (!s.snap) text = s.priceStatus === 'error' ? 'Kein Preis verfügbar, bitte später erneut versuchen.' : 'Noch kein Preis geladen.';
  else text = `Stand: ${f.dateTime(s.snap.fetchedAt)}`;
  const warn = s.priceStatus === 'error' && s.snap ? '<span class="warn">Aktualisierung fehlgeschlagen, letzter Preis</span>' : '';
  const syncWarn = s.sync?.keys && s.sync.status === 'error'
    ? `<a class="warn" href="#/einstellungen">Nicht synchronisiert${s.sync.lastSync ? ` seit ${f.dateTime(s.sync.lastSync)}` : ''}: ${esc(s.sync.error)}</a>` : '';
  return `<div class="pricebar"><div class="pricebar-text"><span class="muted small">${text}</span>${warn}${syncWarn}</div>
<button class="btn-icon ${s.priceStatus === 'loading' ? 'spin' : ''}" data-action="refresh" aria-label="Preis aktualisieren">${ICON.refresh}</button></div>`;
}

const header = (s, title) => `<header class="top"><h1>${title}</h1>${priceBar(s)}</header>`;

const empty = (title, text) => `<section class="card empty"><h2>${title}</h2><p class="muted">${text}</p>
<a class="btn primary" href="#/erfassen">Kauf erfassen</a></section>`;

function posItem(c, pos) {
  const st = positionStats(pos, c.bb);
  const sold = pos.qty - st.openQty;
  return `<a class="item" href="#/position/${encodeURIComponent(pos.id)}">
<div class="row"><strong>${esc(pos.name)}</strong><span class="num">${f.eur(st.value)}</span></div>
<div class="row small"><span class="muted">${f.date(pos.buyDate)}${pos.dealer ? ` · ${esc(pos.dealer)}` : ''}</span><span class="${cls(st.pl)}">${f.signedEur(st.pl)} · ${f.signedPct(st.plPct)}</span></div>
<div class="row small muted"><span>${st.openQty}${sold ? ` von ${pos.qty}` : ''} Stk · ${f.grams(round(st.openQty * pos.fineGrams, 4))}</span><span>bezahlt ${f.eur(st.invested)}</span></div></a>`;
}

// ---------- 1. Übersicht ----------
export function overview(c) {
  const { s, bb } = c;
  const p = portfolio(s.positions, bb);
  const hero = s.positions.length ? `<section class="card hero">
<div class="label">Wert heute zum Ankaufspreis</div>
<div class="big" data-count="${p.value ?? ''}">${f.eur(p.value)}</div>
<div class="plline ${cls(p.pl)}">${f.signedEur(p.pl)} · ${f.signedPct(p.plPct)}</div>
<dl class="kv">
<div><dt>Investiert</dt><dd>${f.eur(p.invested)}</dd></div>
<div><dt>Positionen</dt><dd>${p.openCount}</dd></div>
${(() => { const b = blendedDiscount(s.positions, s.snap?.perGram, bb); return b == null ? '' : `<div><dt>Ø Abschlag</dt><dd>${f.num(b * 100, 2)} %</dd></div>`; })()}
${METALS.filter((m) => p.fineGrams[m] > 0).map((m) => `<div><dt>Feingewicht ${METAL_NAMES[m]}</dt><dd>${f.grams(round(p.fineGrams[m]))}</dd></div>`).join('')}
${p.realized ? `<div><dt>Realisiert</dt><dd class="${cls(p.realized)}">${f.signedEur(p.realized)}</dd></div>` : ''}
</dl></section>` : empty('Noch kein Kauf erfasst', 'Trag deinen ersten Kauf ein, dann siehst du hier, was er heute beim Verkauf bringt.');

  const since = historySince(s.history, daysAgo(30));
  const cards = METALS.map((m) => {
    const factor = sideFactor(s, m);
    return `<button class="card metal" data-action="goto-price" data-value="${m}">
<div class="metal-head"><span class="metal-name">${METAL_NAMES[m]}</span><span class="muted small">Ankauf/g</span></div>
<div class="metal-price ${flash(s, m)}">${bb ? f.eur(bb[m]) : '–'}</div>
<div>${change(s, m, factor)}</div>
${lineChart(since.map((h) => h.perGram[m]).filter((v) => v != null), { spark: true, w: 100, h: 32, label: `Verlauf ${METAL_NAMES[m]} 30 Tage` })}
</button>`;
  }).join('');

  const recent = [...s.positions].sort((a, b) => b.buyDate.localeCompare(a.buyDate)).slice(0, 3);
  return `${header(s, 'Gold-Tracker')}${hero}
<h2 class="section">Preise heute</h2><div class="metals">${cards}</div>
${recent.length ? `<h2 class="section">Letzte Käufe</h2><div class="list">${recent.map((x) => posItem(c, x)).join('')}</div>` : ''}`;
}

// ---------- 2. Käufe ----------
const FILTERS = [['all', 'Alle'], ['gold', 'Gold'], ['silver', 'Silber'], ['platinum', 'Platin'], ['coin', 'Münzen'], ['bar', 'Barren'], ['sold', 'Verkauft']];

export function purchases(c) {
  const { s } = c;
  const chips = `<div class="chips" role="group" aria-label="Filter">${FILTERS.map(([v, l]) => `<button class="chip" data-action="filter" data-value="${v}" ${pressed(s.filter === v)}>${l}</button>`).join('')}</div>`;
  if (!s.positions.length) return `${header(s, 'Käufe')}${empty('Noch kein Kauf erfasst', 'Hier erscheinen alle Positionen mit Wert und Rendite.')}`;
  if (s.filter === 'sold') return `${header(s, 'Käufe')}${chips}${soldList(c)}`;

  const stats = new Map(s.positions.map((p) => [p, positionStats(p, c.bb)]));
  const list = s.positions
    .filter((p) => openQty(p) > 0 && (s.filter === 'all' || p.metal === s.filter || p.kind === s.filter))
    .sort((a, b) => {
      if (s.sort === 'return') return (stats.get(b).plPct ?? -Infinity) - (stats.get(a).plPct ?? -Infinity);
      if (s.sort === 'value') return (stats.get(b).value ?? -Infinity) - (stats.get(a).value ?? -Infinity);
      return b.buyDate.localeCompare(a.buyDate);
    });
  const sort = `<label class="sort"><span class="muted small">Sortieren</span>
<select data-field="sort">${[['date', 'Datum'], ['return', 'Rendite'], ['value', 'Wert']].map(([v, l]) => `<option value="${v}" ${s.sort === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
  return `${header(s, 'Käufe')}${chips}${sort}
<div class="list">${list.length ? list.map((p) => posItem(c, p)).join('') : '<p class="muted center">Keine offenen Positionen in diesem Filter.</p>'}</div>`;
}

function soldList(c) {
  const rows = c.s.positions.flatMap((p) => (p.sales ?? []).map((sale) => ({ p, sale, r: saleResult(p, sale) })))
    .sort((a, b) => b.sale.date.localeCompare(a.sale.date));
  if (!rows.length) return '<p class="muted center">Noch nichts verkauft. Verkäufe erfasst du in den Details einer Position.</p>';
  const total = rows.reduce((sum, x) => sum + x.r.pl, 0);
  return `<section class="card"><div class="label">Realisierter Gewinn gesamt</div><div class="big ${cls(total)}">${f.signedEur(total)}</div></section>
<div class="list">${rows.map(({ p, sale, r }) => `<a class="item" href="#/position/${encodeURIComponent(p.id)}">
<div class="row"><strong>${esc(p.name)}</strong><span class="num">${f.eur(sale.received)}</span></div>
<div class="row small"><span class="muted">${f.date(sale.date)} · ${sale.qty} Stk</span><span class="${cls(r.pl)}">${f.signedEur(r.pl)} · ${f.signedPct(r.plPct)}</span></div>
<div class="row small muted"><span>gekauft ${f.date(p.buyDate)}</span><span>Kaufpreis anteilig ${f.eur(r.cost)}</span></div></a>`).join('')}</div>`;
}

// ---------- Position details ----------
export function position(c, id) {
  const { s } = c;
  const pos = s.positions.find((p) => p.id === id);
  if (!pos) return `${header(s, 'Position')}<p class="muted center">Diese Position gibt es nicht mehr.</p><a class="btn" href="#/kaeufe">Zu den Käufen</a>`;
  const st = positionStats(pos, c.bb);
  const dl = [
    ['Metall', METAL_NAMES[pos.metal]],
    ['Kaufdatum', f.date(pos.buyDate)],
    ['Stück', st.openQty === pos.qty ? pos.qty : `${st.openQty} offen von ${pos.qty}`],
    ['Feingewicht je Stück', f.grams(round(pos.fineGrams, 4))],
    ['Feinheit', pos.fineness ? f.num(pos.fineness, pos.fineness % 1 ? 1 : 0) : '–'],
    ['Bezahlt gesamt', f.eur(pos.paidTotal)],
    ['Kaufpreis je Stück', f.eur(pos.paidTotal / pos.qty)],
    ...(pos.buybackOverride != null ? [['Eigener Ankaufswert je Stück', f.eur(pos.buybackOverride)]] : []),
    ...(pos.dealer ? [['Händler', esc(pos.dealer)]] : []),
    ...(pos.note ? [['Notiz', esc(pos.note)]] : []),
  ];
  const sales = (pos.sales ?? []).map((sale) => {
    const r = saleResult(pos, sale);
    return `<div class="item"><div class="row"><strong>${f.date(sale.date)} · ${sale.qty} Stk</strong><span class="num">${f.eur(sale.received)}</span></div>
<div class="row small"><span class="muted">Kaufpreis anteilig ${f.eur(r.cost)}</span><span class="${cls(r.pl)}">${f.signedEur(r.pl)} · ${f.signedPct(r.plPct)}</span></div>
<button class="btn small-btn ghost" data-action="del-sale" data-value="${esc(sale.id)}">Verkauf löschen</button></div>`;
  }).join('');

  return `${header(s, esc(pos.name))}
<section class="card hero">
<div class="label">${st.openQty ? 'Wert heute (offene Stück)' : 'Vollständig verkauft'}</div>
<div class="big">${f.eur(st.value)}</div>
${st.openQty ? `<div class="plline ${cls(st.pl)}">${f.signedEur(st.pl)} · ${f.signedPct(st.plPct)}</div><div class="muted small">Kaufpreis offen ${f.eur(st.invested)}</div>` : ''}
</section>
<div class="actions">
${st.openQty ? `<button class="btn primary" data-action="toggle-sale">Verkaufen</button>` : ''}
<a class="btn" href="#/erfassen/${encodeURIComponent(pos.id)}">Bearbeiten</a>
<button class="btn danger" data-action="del-pos">Löschen</button>
</div>
${s.saleOpen && st.openQty ? saleForm(pos, st.openQty) : ''}
<section class="card"><dl class="details">${dl.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></section>
${sales ? `<h2 class="section">Verkäufe</h2><div class="list">${sales}</div>` : ''}`;
}

function saleForm(pos, open) {
  return `<form class="card stack" data-form="sale" novalidate>
<h2>Verkauf erfassen</h2>
<label>Stück (max. ${open})<input type="number" name="qty" inputmode="numeric" min="1" max="${open}" step="1" value="${open}" required></label>
<label>Verkaufsdatum<input type="date" name="date" value="${f.localIsoDate()}" max="${f.localIsoDate()}" required></label>
<label>Erhaltener Betrag (€)<input type="text" name="received" inputmode="decimal" placeholder="z. B. 3.793,92" required></label>
<p class="hint" id="sale-hint" aria-live="polite"></p>
<p class="error" id="form-error" role="alert"></p>
<button class="btn primary" type="submit">Verkauf speichern</button>
</form>`;
}

export function saleHint(pos, qty, received) {
  if (!(Number.isInteger(qty) && qty > 0 && received >= 0)) return '';
  const r = saleResult(pos, { qty, received });
  return `Kaufpreis anteilig ${f.eur(r.cost)}, Gewinn/Verlust ${f.signedEur(r.pl)} (${f.signedPct(r.plPct)}).`;
}

// ---------- 3. Kauf erfassen ----------
export function draftProduct(d) {
  if (d.group !== 'custom') return productById(d.productId);
  return { metal: d.metal, kind: d.customKind, fineGrams: f.parseNumber(d.customFine), fineness: f.parseNumber(d.customFineness) };
}

export function purchaseHintText(c, d) {
  const p = draftProduct(d);
  const qty = Number(d.qty);
  const h = purchaseHint(f.parseNumber(d.paidTotal), (p?.fineGrams || 0) * (Number.isInteger(qty) ? qty : 0), (d.group !== 'custom' && c.bb?.byProduct?.[d.productId]) || c.bb?.[d.metal]);
  if (!h) return 'Gib Stückzahl und bezahlten Gesamtpreis ein, dann siehst du den Grammpreis.';
  if (h.overPct == null) return `Das sind ${f.eur(h.perGram)} pro Gramm. Der heutige Ankaufspreis ist noch nicht geladen.`;
  const word = h.overPct >= 0 ? 'über' : 'unter';
  return `Das sind ${f.eur(h.perGram)} pro Gramm, ${f.num(Math.abs(h.overPct), 1)} % ${word} dem heutigen Ankaufspreis.`;
}

export function purchaseForm(c) {
  const { s } = c;
  const d = s.draft;
  const products = PRODUCTS.filter((p) => p.metal === d.metal && p.group === d.group);
  const p = draftProduct(d);
  const today = f.localIsoDate();
  const field = (label, name, attrs = '') => `<label>${label}<input data-draft="${name}" value="${esc(d[name])}" ${attrs}></label>`;
  return `<header class="top"><h1>${d.id ? 'Kauf bearbeiten' : 'Kauf erfassen'}</h1>${priceBar(s)}</header>
<form class="stack" data-form="purchase" novalidate>
<fieldset><legend>Metall</legend><div class="seg">${METALS.map((m) => `<button type="button" data-action="draft-metal" data-value="${m}" ${pressed(d.metal === m)}>${METAL_NAMES[m]}</button>`).join('')}</div></fieldset>
<label>Vorlage<select data-draft="group">${GROUPS_BY_METAL[d.metal].map((g) => `<option value="${g}" ${d.group === g ? 'selected' : ''}>${GROUP_NAMES[g]}</option>`).join('')}</select></label>
${d.group === 'custom' ? `
${field('Bezeichnung', 'customName', `placeholder="z. B. Krügerrand 1 oz"`)}
<label>Art<select data-draft="customKind"><option value="coin" ${d.customKind === 'coin' ? 'selected' : ''}>Münze</option><option value="bar" ${d.customKind === 'bar' ? 'selected' : ''}>Barren</option></select></label>
${field('Feingewicht je Stück (g)', 'customFine', 'inputmode="decimal" placeholder="z. B. 31,1035"')}
${field('Feinheit (‰)', 'customFineness', 'inputmode="decimal" placeholder="z. B. 916,7"')}` : `
<label>Stückelung<select data-draft="productId">${products.map((x) => `<option value="${esc(x.id)}" ${d.productId === x.id ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label>
<p class="muted small">Feingewicht ${f.grams(round(p.fineGrams, 4))} · Feinheit ${f.num(p.fineness, p.fineness % 1 ? 1 : 0)}</p>`}
${field('Stück', 'qty', 'type="number" inputmode="numeric" min="1" step="1"')}
${field('Kaufdatum', 'buyDate', `type="date" max="${today}"`)}
${field('Bezahlter Gesamtpreis inkl. Aufschlag (€)', 'paidTotal', 'inputmode="decimal" placeholder="z. B. 3.850,00"')}
<p class="hint" id="hint" aria-live="polite">${purchaseHintText(c, d)}</p>
${field('Händler (optional)', 'dealer', 'autocomplete="off"')}
<label>Notiz (optional)<textarea data-draft="note" rows="2">${esc(d.note)}</textarea></label>
<details ${d.override ? 'open' : ''}><summary>Eigener Ankaufswert (optional)</summary>
<p class="muted small">Für Münzen mit Sammleraufschlag: Dieser Wert pro Stück ersetzt die Berechnung aus dem Metallpreis.</p>
${field('Ankaufswert je Stück (€)', 'override', 'inputmode="decimal"')}</details>
<p class="error" id="form-error" role="alert"></p>
<button class="btn primary" type="submit">${d.id ? 'Änderungen speichern' : 'Kauf speichern'}</button>
${d.id ? `<a class="btn ghost" href="#/position/${encodeURIComponent(d.id)}">Abbrechen</a>` : ''}
</form>`;
}

// ---------- 4. Preis ----------
const RANGES = [['30', '30 Tage'], ['365', '1 Jahr'], ['first', 'Seit 1. Kauf']];

export function price(c) {
  const { s } = c;
  const side = s.priceSide;
  const pg = (m) => (s.snap ? s.snap.perGram[m] * sideFactor(s, m, side) : null);
  const cards = METALS.map((m) => `<div class="card metal static">
<div class="metal-head"><span class="metal-name">${METAL_NAMES[m]}</span><span class="muted small">${side === 'sell' ? 'Verkauf' : 'Ankauf'}/g</span></div>
<div class="metal-price ${flash(s, m)}">${f.eur(pg(m))}</div><div>${change(s, m, sideFactor(s, m, side))}</div></div>`).join('');

  const firstBuy = s.positions.map((p) => p.buyDate).sort()[0];
  const from = s.chartRange === 'first' ? (firstBuy ?? '0000') : daysAgo(Number(s.chartRange));
  const pts = historySince(s.history, from).filter((h) => h.perGram?.[s.chartMetal] != null);
  const factor = sideFactor(s, s.chartMetal, side);
  const vals = pts.map((h) => h.perGram[s.chartMetal] * factor);
  const axis = vals.length > 1 ? `<div class="axis small muted"><span>${f.date(pts[0].date)}</span><span>min ${f.eur(Math.min(...vals))} · max ${f.eur(Math.max(...vals))}</span><span>${f.date(pts.at(-1).date)}</span></div>` : '';

  const rows = [['1 oz Philharmoniker', (m) => `phil-${m}-1 oz`], ['10 g', (m) => `bar-${m}-10`], ['100 g', (m) => `bar-${m}-100`]];
  // own product discounts apply to the Ankauf column; bars that do not exist (e.g. 10 g platinum) use the metal price
  const rowPrice = (m, id) => {
    if (pg(m) == null) return null;
    const p = productById(id(m)), grams = p?.fineGrams ?? Number(id(m).match(/-(\d+)$/)?.[1]);
    return grams * ((side === 'buyback' && c.bb?.byProduct?.[p?.id]) || pg(m));
  };
  return `${header(s, 'Preis')}
<div class="seg wide" role="group" aria-label="Preisart">
<button data-action="side" data-value="buyback" ${pressed(side === 'buyback')}>Ankauf</button>
<button data-action="side" data-value="sell" ${pressed(side === 'sell')}>Verkauf</button></div>
<p class="muted small">${side === 'sell' ? 'Verkauf: das zahlst du beim Kauf (Spot + Aufschlag).' : 'Ankauf: das bekommst du beim Verkauf (Spot − Abschlag).'}</p>
<div class="metals">${cards}</div>
<h2 class="section">Verlauf</h2>
<div class="chips">${METALS.map((m) => `<button class="chip" data-action="chart-metal" data-value="${m}" ${pressed(s.chartMetal === m)}>${METAL_NAMES[m]}</button>`).join('')}</div>
<div class="chips">${RANGES.map(([v, l]) => `<button class="chip" data-action="chart-range" data-value="${v}" ${pressed(s.chartRange === v)}>${l}</button>`).join('')}</div>
<section class="card">${lineChart(vals, { label: `Verlauf ${METAL_NAMES[s.chartMetal]} pro Gramm` })}${axis}</section>
<h2 class="section">Beispielprodukte</h2>
<section class="card table-wrap"><table><thead><tr><th>Produkt</th>${METALS.map((m) => `<th>${METAL_NAMES[m]}</th>`).join('')}</tr></thead>
<tbody>${rows.map(([label, id]) => `<tr><td>${label}</td>${METALS.map((m) => `<td class="num">${f.eur(rowPrice(m, id))}</td>`).join('')}</tr>`).join('')}</tbody></table></section>
<p class="muted small">Quelle: ${SOURCE}.${s.snap ? ` Stand: ${f.dateTime(s.snap.fetchedAt)}.` : ''} Ab- und Aufschläge änderst du in den Einstellungen.</p>`;
}

// ---------- 5. Einstellungen ----------
export function calHint(c) {
  const { s } = c;
  if (!s.snap) return 'Zum Kalibrieren braucht die App einen aktuellen Preis.';
  const p = productById(s.cal.productId);
  const price = f.parseNumber(s.cal.price);
  if (!(price > 0)) return `Trag den Ankaufspreis deines Händlers für ${esc(p.name)} ein.`;
  const d = calibrateDiscount(price, p.fineGrams, s.snap.perGram[p.metal]);
  const before = s.settings.productDiscounts?.[p.id]?.discount ?? s.settings.margins[p.metal].discount;
  return `Neuer Abschlag für ${esc(p.name)}: ${f.num(d * 100, 2)} % (bisher ${f.num(before * 100, 2)} %).`;
}

export function settings(c) {
  const { s } = c;
  const hasSample = s.positions.some((p) => p.sample) || s.history.some((h) => h.sample);
  const margins = METALS.map((m) => `<div class="margin-row"><span class="metal-name">${METAL_NAMES[m]}</span>
<label>Abschlag %<input inputmode="decimal" data-margin="${m}.discount" value="${f.num(s.settings.margins[m].discount * 100, 2)}"></label>
<label>Aufschlag %<input inputmode="decimal" data-margin="${m}.premium" value="${f.num(s.settings.margins[m].premium * 100, 2)}"></label></div>`).join('');
  const groups = ['phil', 'bar', 'trade'].map((g) => `<optgroup label="${GROUP_NAMES[g]}">${PRODUCTS.filter((p) => p.group === g)
    .map((p) => `<option value="${esc(p.id)}" ${s.cal.productId === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</optgroup>`).join('');
  return `<header class="top"><h1>Einstellungen</h1>${priceBar(s)}</header>
<h2 class="section">Ab- und Aufschläge</h2>
<section class="card stack"><p class="muted small">Ankauf = Spot × (1 − Abschlag), Verkauf = Spot × (1 + Aufschlag). Der Abschlag gilt für alle Produkte des Metalls ohne eigenen Abschlag.</p>${margins}
${(() => {
    const parts = METALS.map((m) => [m, blendedDiscount(s.positions, s.snap?.perGram, c.bb, m)]).filter(([, b]) => b != null);
    return parts.length ? `<p class="small">Mischabschlag deines Bestands: ${parts.map(([m, b]) => `${METAL_NAMES[m]} ${f.num(b * 100, 2)} %`).join(' · ')}</p>` : '';
  })()}</section>
<h2 class="section">Kalibrieren</h2>
<section class="card stack"><p class="muted small">Trag den echten Ankaufspreis deines Händlers für ein Produkt ein. Die App rechnet daraus einen eigenen Abschlag für genau dieses Produkt aus.</p>
<label>Produkt<select data-cal="productId">${groups}</select></label>
<label>Ankaufspreis des Händlers (€)<input inputmode="decimal" data-cal="price" value="${esc(s.cal.price)}" placeholder="z. B. 3.793,92"></label>
<p class="hint" id="cal-hint" aria-live="polite">${calHint(c)}</p>
<button class="btn primary" data-action="calibrate" ${s.snap ? '' : 'disabled'}>Abschlag übernehmen</button>
${productDiscountList(s)}</section>
<h2 class="section">Sicherung</h2>
<section class="card stack"><p class="muted small">Deine Daten liegen nur auf diesem Gerät. Sichere sie regelmäßig als Datei.</p>
<button class="btn" data-action="export-json">Sicherung exportieren (JSON)</button>
<label class="btn file-btn">Sicherung importieren (JSON)<input type="file" accept="application/json,.json" data-field="import" hidden></label>
<button class="btn" data-action="export-csv-buys">Käufe als CSV</button>
<button class="btn" data-action="export-csv-sales">Verkäufe als CSV</button></section>
${syncSection(s)}
<h2 class="section">Testen</h2>
<section class="card stack">${hasSample
    ? '<button class="btn danger" data-action="sample-remove">Beispieldaten entfernen</button><p class="muted small">Entfernt nur Beispiel-Käufe und Beispiel-Kurse, deine eigenen Daten bleiben.</p>'
    : '<button class="btn" data-action="sample-load">Beispieldaten laden</button><p class="muted small">Fügt 5 Beispiel-Käufe und einen Kursverlauf über 14 Monate hinzu. Lässt sich wieder entfernen.</p>'}</section>
<p class="muted small center">Gold-Tracker · Preise: ${SOURCE} · keine Anmeldung, kein Tracking</p>`;
}

function syncSection(s) {
  if (!s.syncUrl) return '';
  const k = s.sync.keys;
  if (!k) {
    return `<h2 class="section">Geräte-Sync</h2>
<section class="card stack">
<p class="muted small">Gleicht deine Daten zwischen deinen Geräten ab. Die App verschlüsselt alles auf dem Gerät mit deinem Sync-Passwort, bevor es gesendet wird. Der Server speichert nur unlesbare Daten, auch der Betreiber kann sie nicht lesen. Ohne das Passwort lassen sich die Daten nicht wiederherstellen, bewahre es gut auf (z. B. im Passwort-Manager).</p>
<form class="stack" data-form="sync-create" novalidate>
<h3>Neuen Sync starten</h3>
<input type="text" name="username" autocomplete="username" value="Gold-Tracker Sync" hidden>
<label>Sync-Passwort (mindestens 12 Zeichen)<input type="password" name="pass" autocomplete="new-password" minlength="12" required></label>
<label>Passwort wiederholen<input type="password" name="pass2" autocomplete="new-password" required></label>
<button class="btn primary" type="submit">Sync starten</button>
</form>
<form class="stack" data-form="sync-join" novalidate>
<h3>Mit einem Gerät verbinden, das schon synchronisiert</h3>
<input type="text" name="username" autocomplete="username" value="Gold-Tracker Sync" hidden>
<label>Sync-Code<input type="text" name="code" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="22 Zeichen vom anderen Gerät"></label>
<label>Sync-Passwort<input type="password" name="pass" autocomplete="current-password" required></label>
<button class="btn" type="submit">Verbinden</button>
<p class="muted small">Käufe, die schon auf diesem Gerät sind, bleiben erhalten und werden mit abgeglichen.</p>
</form>
<p class="error" id="sync-error" role="alert"></p>
</section>`;
  }
  const status = s.sync.status === 'running' ? 'Synchronisiert gerade …'
    : s.sync.status === 'error' ? `<span class="loss">Nicht synchronisiert: ${esc(s.sync.error)}</span>`
      : s.sync.lastSync ? `Zuletzt synchronisiert: ${f.dateTime(s.sync.lastSync)}` : 'Noch nicht synchronisiert.';
  return `<h2 class="section">Geräte-Sync</h2>
<section class="card stack">
<p class="small">${status}</p>
<div><div class="muted small">Sync-Code für weitere Geräte (zusammen mit deinem Passwort eingeben)</div>
<code class="code">${esc(k.vaultId)}</code></div>
<button class="btn" data-action="sync-copy">Sync-Code kopieren</button>
<button class="btn primary" data-action="sync-now">Jetzt synchronisieren</button>
<button class="btn ghost" data-action="sync-stop">Sync auf diesem Gerät beenden</button>
<button class="btn danger" data-action="sync-delete">Sync-Daten vom Server löschen</button>
</section>`;
}

function productDiscountList(s) {
  const entries = Object.entries(s.settings.productDiscounts ?? {});
  if (!entries.length) return '';
  return `<h3>Eigene Abschläge je Produkt</h3>
${entries.map(([id, x]) => {
    const name = esc(productById(id)?.name ?? id);
    return `<div class="pd-row"><span>${name}</span>
<input inputmode="decimal" data-pdisc="${esc(id)}" value="${f.num(x.discount * 100, 2)}" aria-label="Abschlag in % für ${name}"><span class="muted">%</span>
<button class="btn-icon" data-action="pdisc-remove" data-value="${esc(id)}" aria-label="Eigenen Abschlag für ${name} entfernen">×</button></div>`;
  }).join('')}`;
}
