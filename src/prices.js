// Price source. Swap this module to change the provider; the app only uses fetchSpot() and isFresh().
// gold-api.com: spot USD per troy ounce, no key, CORS *.
// frankfurter.dev: ECB reference rate USD→EUR, no key, CORS *. (frankfurter.app 301-redirects here
// without a CORS header, which breaks browser fetch, so the target is called directly.)
import { spotPerGram } from './calc.js';
import { localIsoDate } from './format.js';

export const SOURCE = 'gold-api.com (Spot USD) · EZB-Kurs via frankfurter.dev';
export const MIN_INTERVAL_MS = 10 * 60 * 1000;
const SYMBOLS = { gold: 'XAU', silver: 'XAG', platinum: 'XPT' };

async function getJson(fetchFn, url) {
  const res = await fetchFn(url, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

const positive = (v, what) => {
  if (!(typeof v === 'number' && v > 0)) throw new Error(`Ungültiger Wert für ${what}`);
  return v;
};

/** Current spot prices as a Snapshot { date, fetchedAt, source, perGram: { gold, silver, platinum } } in EUR/g. Throws on any failure. */
export async function fetchSpot(fetchFn = fetch, now = new Date()) {
  const metals = Object.keys(SYMBOLS);
  const [fx, ...quotes] = await Promise.all([
    getJson(fetchFn, 'https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR'),
    ...metals.map((m) => getJson(fetchFn, `https://api.gold-api.com/price/${SYMBOLS[m]}`)),
  ]);
  const usdEur = positive(fx?.rates?.EUR, 'USD→EUR');
  const perGram = {};
  metals.forEach((m, i) => { perGram[m] = spotPerGram(positive(quotes[i]?.price, m) * usdEur); });
  return { date: localIsoDate(now), fetchedAt: now.toISOString(), source: SOURCE, perGram };
}

/** True while the last snapshot is younger than 10 minutes: no new request then, not even on button press. */
export const isFresh = (snap, now = Date.now()) => !!snap && now - Date.parse(snap.fetchedAt) < MIN_INTERVAL_MS;
