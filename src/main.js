import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/space-grotesk/wght.css';
import './style.css';
import * as db from './db.js';
import { DEFAULT_MARGINS, pricesPerGram, upsertHistory, addSale, soldQty, calibrateDiscount } from './calc.js';
import { fetchSpot, isFresh, MIN_INTERVAL_MS } from './prices.js';
import { productById, METALS, METAL_NAMES, PRODUCTS } from './products.js';
import * as f from './format.js';
import * as v from './views.js';
import { makeSample } from './sample.js';
import { backupData, validateBackup, purchasesCsv, salesCsv } from './backup.js';

const state = {
  positions: [], history: [], settings: { margins: structuredClone(DEFAULT_MARGINS) }, snap: null,
  priceStatus: 'idle', filter: 'all', sort: 'date', priceSide: 'buyback', chartMetal: 'gold', chartRange: '30',
  draft: null, saleOpen: false, cal: { productId: 'phil-gold-1 oz', price: '' },
};
const app = document.getElementById('app');
const ctx = () => ({ s: state, bb: state.snap ? pricesPerGram(state.snap.perGram, state.settings.margins) : null });
const $ = (id) => document.getElementById(id);

// ---------- routing & rendering ----------
function route() {
  const [path = '', ...rest] = location.hash.replace(/^#\/?/, '').split('/');
  return { path, id: rest.length ? decodeURIComponent(rest.join('/')) : null };
}

function render() {
  const { path, id } = route();
  const c = ctx();
  const views = {
    kaeufe: () => v.purchases(c), erfassen: () => v.purchaseForm(c), position: () => v.position(c, id),
    preis: () => v.price(c), einstellungen: () => v.settings(c),
  };
  app.innerHTML = (views[path] ?? (() => v.overview(c)))();
  const tab = path === 'position' ? 'kaeufe' : views[path] ? path : '';
  document.querySelectorAll('.tabbar a').forEach((a) => (a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
}

/** Re-render unless the user is typing in a field; then only refresh the price bar and live hints. */
function refresh() {
  if (!app.contains(document.activeElement) || !document.activeElement.matches('input, textarea, select')) return render();
  document.querySelectorAll('.pricebar').forEach((el) => (el.outerHTML = v.priceBar(state)));
  if ($('hint') && state.draft) $('hint').textContent = v.purchaseHintText(ctx(), state.draft);
  if ($('cal-hint')) $('cal-hint').innerHTML = v.calHint(ctx());
}

function newDraft(id) {
  const pos = id && state.positions.find((p) => p.id === id);
  if (!pos) return { id: null, metal: 'gold', group: 'phil', productId: 'phil-gold-1 oz', qty: '1', buyDate: f.localIsoDate(), paidTotal: '', dealer: '', note: '', override: '', customName: '', customKind: 'coin', customFine: '', customFineness: '' };
  const p = productById(pos.productId);
  return {
    id: pos.id, metal: pos.metal, group: p ? p.group : 'custom', productId: p ? p.id : '', qty: String(pos.qty), buyDate: pos.buyDate,
    paidTotal: f.num(pos.paidTotal), dealer: pos.dealer, note: pos.note, override: pos.buybackOverride != null ? f.num(pos.buybackOverride) : '',
    customName: p ? '' : pos.name, customKind: pos.kind, customFine: p ? '' : String(pos.fineGrams).replace('.', ','),
    customFineness: p || pos.fineness == null ? '' : String(pos.fineness).replace('.', ','),
  };
}

function onRoute() {
  const { path, id } = route();
  if (path === 'erfassen') state.draft = newDraft(id);
  state.saleOpen = false;
  render();
  window.scrollTo(0, 0);
}

let toastTimer;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

// ---------- price ----------
async function loadPrice(manual) {
  if (state.priceStatus === 'loading') return;
  if (isFresh(state.snap)) {
    if (manual) {
      const next = new Date(Date.parse(state.snap.fetchedAt) + MIN_INTERVAL_MS);
      toast(`Preis ist aktuell. Nächste Abfrage ab ${next.toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' })} Uhr.`);
    }
    return;
  }
  state.priceStatus = 'loading';
  refresh();
  try {
    const snap = await fetchSpot();
    state.snap = snap;
    state.history = upsertHistory(state.history, snap);
    state.priceStatus = 'ok';
    await db.putKv('snap', snap);
    await db.put('history', snap);
    if (manual) toast('Preis aktualisiert.');
  } catch (e) {
    console.warn('Preisabfrage fehlgeschlagen', e);
    state.priceStatus = 'error';
    if (manual) toast(state.snap ? `Keine Verbindung zur Preisquelle. Angezeigt: Stand ${f.dateTime(state.snap.fetchedAt)}.` : 'Keine Verbindung zur Preisquelle.');
  }
  refresh();
}

// ---------- persistence helpers ----------
async function savePosition(pos) {
  await db.put('positions', pos);
  const i = state.positions.findIndex((p) => p.id === pos.id);
  if (i >= 0) state.positions[i] = pos; else state.positions.push(pos);
}
const saveSettings = () => db.putKv('settings', state.settings);

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ---------- forms ----------
async function submitPurchase() {
  const d = state.draft;
  const err = (m) => { $('form-error').textContent = m; };
  const qty = Number(d.qty);
  if (!Number.isInteger(qty) || qty < 1) return err('Stückzahl muss eine ganze Zahl ab 1 sein.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.buyDate)) return err('Bitte ein Kaufdatum wählen.');
  const paid = f.parseNumber(d.paidTotal);
  if (!(paid > 0)) return err('Bitte den bezahlten Gesamtpreis eingeben.');
  let prod;
  if (d.group === 'custom') {
    const fine = f.parseNumber(d.customFine), fineness = f.parseNumber(d.customFineness);
    if (!(fine > 0)) return err('Bitte das Feingewicht in Gramm eingeben.');
    if (!(fineness > 0 && fineness <= 1000)) return err('Feinheit in Promille eingeben, z. B. 999,9 oder 900.');
    prod = { id: null, name: d.customName.trim() || `Eigenes Produkt ${METAL_NAMES[d.metal]}`, metal: d.metal, kind: d.customKind, fineGrams: fine, fineness };
  } else {
    prod = productById(d.productId);
    if (!prod) return err('Bitte eine Stückelung wählen.');
  }
  let override = null;
  if (d.override.trim()) {
    override = f.parseNumber(d.override);
    if (!(override >= 0)) return err('Eigener Ankaufswert ist keine gültige Zahl.');
  }
  const existing = d.id ? state.positions.find((p) => p.id === d.id) : null;
  if (existing && qty < soldQty(existing)) return err(`Es wurden bereits ${soldQty(existing)} Stück verkauft.`);
  const pos = {
    id: existing?.id ?? crypto.randomUUID(), productId: prod.id, name: prod.name, metal: prod.metal, kind: prod.kind,
    fineGrams: prod.fineGrams, fineness: prod.fineness, qty, buyDate: d.buyDate, paidTotal: paid,
    dealer: d.dealer.trim(), note: d.note.trim(), buybackOverride: override, sales: existing?.sales ?? [],
    ...(existing?.sample ? { sample: true } : {}),
  };
  try {
    await savePosition(pos);
  } catch (e) {
    return err(`Speichern fehlgeschlagen: ${e.message}`);
  }
  location.hash = `#/position/${encodeURIComponent(pos.id)}`;
  toast(existing ? 'Änderungen gespeichert.' : 'Kauf gespeichert.');
}

const currentPosition = () => state.positions.find((p) => p.id === route().id);

async function submitSale(form) {
  const err = (m) => { $('form-error').textContent = m; };
  const pos = currentPosition();
  const date = form.date.value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return err('Bitte ein Verkaufsdatum wählen.');
  if (date < pos.buyDate) return err('Das Verkaufsdatum liegt vor dem Kaufdatum.');
  try {
    const updated = addSale(pos, { id: crypto.randomUUID(), date, qty: Number(form.qty.value), received: f.parseNumber(form.received.value) });
    await savePosition(updated);
  } catch (e) {
    return err(e.message);
  }
  state.saleOpen = false;
  render();
  toast('Verkauf gespeichert.');
}

// ---------- events ----------
const actions = {
  refresh: () => loadPrice(true),
  'goto-price': (val) => { state.chartMetal = val; location.hash = '#/preis'; },
  filter: (val) => { state.filter = val; render(); },
  side: (val) => { state.priceSide = val; render(); },
  'chart-metal': (val) => { state.chartMetal = val; render(); },
  'chart-range': (val) => { state.chartRange = val; render(); },
  'draft-metal': (val) => {
    const d = state.draft;
    d.metal = val;
    if (!v.GROUPS_BY_METAL[val].includes(d.group)) d.group = 'phil';
    d.productId = PRODUCTS.find((p) => p.metal === val && p.group === d.group)?.id ?? '';
    render();
  },
  'toggle-sale': () => { state.saleOpen = !state.saleOpen; render(); },
  'del-pos': async () => {
    const pos = currentPosition();
    if (!confirm(`„${pos.name}“ wirklich löschen?${pos.sales?.length ? ' Die Verkäufe dieser Position werden mitgelöscht.' : ''}`)) return;
    await db.delMany('positions', [pos.id]);
    state.positions = state.positions.filter((p) => p !== pos);
    location.hash = '#/kaeufe';
    toast('Position gelöscht.');
  },
  'del-sale': async (val) => {
    if (!confirm('Diesen Verkauf löschen? Die Stück zählen dann wieder zum Bestand.')) return;
    const pos = currentPosition();
    await savePosition({ ...pos, sales: pos.sales.filter((x) => x.id !== val) });
    render();
  },
  calibrate: async () => {
    const p = productById(state.cal.productId);
    const price = f.parseNumber(state.cal.price);
    try {
      const d = calibrateDiscount(price, p.fineGrams, state.snap?.perGram[p.metal]);
      state.settings.margins[p.metal].discount = d;
      await saveSettings();
      state.cal.price = '';
      render();
      toast(`Abschlag für ${METAL_NAMES[p.metal]} auf ${f.num(d * 100, 2)} % gesetzt.`);
    } catch (e) {
      toast(e.message);
    }
  },
  'export-json': () => download(`gold-tracker-sicherung-${f.localIsoDate()}.json`, JSON.stringify(backupData(state), null, 1), 'application/json'),
  'export-csv-buys': () => download(`gold-tracker-kaeufe-${f.localIsoDate()}.csv`, f.toCsv(purchasesCsv(state.positions, ctx().bb)), 'text/csv;charset=utf-8'),
  'export-csv-sales': () => download(`gold-tracker-verkaeufe-${f.localIsoDate()}.csv`, f.toCsv(salesCsv(state.positions)), 'text/csv;charset=utf-8'),
  'sample-load': async () => {
    const { positions, history } = makeSample(state.snap?.perGram);
    const real = new Set(state.history.map((h) => h.date));
    const extra = history.filter((h) => !real.has(h.date));
    await db.putMany('positions', positions);
    await db.putMany('history', extra);
    state.positions.push(...positions);
    state.history = [...state.history, ...extra].sort((a, b) => a.date.localeCompare(b.date));
    render();
    toast('Beispieldaten geladen.');
  },
  'sample-remove': async () => {
    await db.delMany('positions', state.positions.filter((p) => p.sample).map((p) => p.id));
    await db.delMany('history', state.history.filter((h) => h.sample).map((h) => h.date));
    state.positions = state.positions.filter((p) => !p.sample);
    state.history = state.history.filter((h) => !h.sample);
    render();
    toast('Beispieldaten entfernt.');
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  Promise.resolve(actions[el.dataset.action]?.(el.dataset.value)).catch((err) => toast(`Fehler: ${err.message}`));
});

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.draft) {
    state.draft[t.dataset.draft] = t.value;
    if ($('hint')) $('hint').textContent = v.purchaseHintText(ctx(), state.draft);
  } else if (t.dataset.cal) {
    state.cal[t.dataset.cal] = t.value;
    $('cal-hint').innerHTML = v.calHint(ctx());
  } else if (t.form?.dataset.form === 'sale') {
    $('sale-hint').textContent = v.saleHint(currentPosition(), Number(t.form.qty.value), f.parseNumber(t.form.received.value));
  }
});

document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.dataset.draft === 'group') {
    state.draft.productId = PRODUCTS.find((p) => p.metal === state.draft.metal && p.group === t.value)?.id ?? '';
    render();
  } else if (t.dataset.draft === 'productId' || t.dataset.draft === 'customKind') {
    render();
  } else if (t.dataset.field === 'sort') {
    state.sort = t.value;
    render();
  } else if (t.dataset.margin) {
    const [metal, key] = t.dataset.margin.split('.');
    const val = f.parseNumber(t.value);
    if (!(val >= 0 && val < 100)) {
      toast('Bitte einen Wert zwischen 0 und 100 % eingeben.');
      return render();
    }
    state.settings.margins[metal][key] = val / 100;
    await saveSettings();
    render();
    toast('Gespeichert.');
  } else if (t.dataset.field === 'import' && t.files[0]) {
    try {
      const data = validateBackup(JSON.parse(await t.files[0].text()));
      const n = data.positions.length;
      if (!confirm(`Sicherung mit ${n} Positionen und ${data.history.length} Kurstagen einspielen? Alle aktuellen Daten auf diesem Gerät werden ersetzt.`)) return;
      await db.replaceAll(data);
      Object.assign(state, { positions: data.positions, history: data.history.sort((a, b) => a.date.localeCompare(b.date)), settings: data.settings, snap: data.snap });
      render();
      toast('Sicherung eingespielt.');
    } catch (err) {
      toast(err instanceof SyntaxError ? 'Die Datei ist kein gültiges JSON.' : err.message);
    } finally {
      t.value = '';
    }
  }
});

document.addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target;
  const run = form.dataset.form === 'purchase' ? submitPurchase() : form.dataset.form === 'sale' ? submitSale(form) : null;
  Promise.resolve(run).catch((err) => toast(`Fehler: ${err.message}`));
});

window.addEventListener('hashchange', onRoute);
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && loadPrice(false));

// ---------- start ----------
async function init() {
  navigator.storage?.persist?.(); // ask the browser not to evict local data
  const [positions, history, settings, snap] = await Promise.all([db.getAll('positions'), db.getAll('history'), db.getKv('settings'), db.getKv('snap')]);
  state.positions = positions;
  state.history = history.sort((a, b) => a.date.localeCompare(b.date));
  if (settings) for (const m of METALS) state.settings.margins[m] = { ...DEFAULT_MARGINS[m], ...settings.margins?.[m] };
  state.snap = snap ?? null;
  onRoute();
  loadPrice(false);
  if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js');
}

init().catch((e) => {
  app.innerHTML = `<p class="error">Die gespeicherten Daten konnten nicht geladen werden: ${v.esc(e.message)}</p>`;
});
