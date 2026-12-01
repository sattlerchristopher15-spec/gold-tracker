// Product templates. Fine weights checked against muenzeoesterreich.at (30.11.2026):
// Philharmoniker Gold 999,9 (1 oz = 31,10 g fine), Silber 999 (31,07 g fine), Platin 999,5 (31,10 g fine);
// Handelsmünzen: Dukat 3,44 / 13,77 g, Kronen 3,05 / 6,10 / 30,49 g, Gulden 2,90 / 5,81 g.
// Exact values below follow the historical Münzfuß; they round to the published figures.
import { OZ } from './calc.js';

const phil = (metal, label, oz, fineness, fineGrams = oz * OZ) => ({
  id: `phil-${metal}-${label}`, group: 'phil', metal, kind: 'coin',
  name: `Wiener Philharmoniker ${label} ${METAL_NAMES[metal]}`, label, fineGrams, fineness,
});
const bar = (metal, g) => ({
  id: `bar-${metal}-${g}`, group: 'bar', metal, kind: 'bar',
  name: `${METAL_NAMES[metal]}barren ${g} g`, label: `${g} g`, fineGrams: g, fineness: 999.9,
});
const trade = (id, label, fineGrams, fineness) => ({
  id: `trade-${id}`, group: 'trade', metal: 'gold', kind: 'coin', name: label, label, fineGrams, fineness,
});

export const METALS = ['gold', 'silver', 'platinum'];
export const METAL_NAMES = { gold: 'Gold', silver: 'Silber', platinum: 'Platin' };
export const GROUP_NAMES = { phil: 'Wiener Philharmoniker', bar: 'Barren', trade: 'Handelsmünzen', custom: 'Eigenes Produkt' };

export const PRODUCTS = [
  phil('gold', '1/25 oz', 1 / 25, 999.9),
  phil('gold', '1/10 oz', 1 / 10, 999.9),
  phil('gold', '1/4 oz', 1 / 4, 999.9),
  phil('gold', '1/2 oz', 1 / 2, 999.9),
  phil('gold', '1 oz', 1, 999.9),
  phil('silver', '1 oz', 1, 999, OZ * 0.999), // MÖ: 31,07 g fine, gross weight 1 oz
  phil('platinum', '1 oz', 1, 999.5),
  ...[1, 2, 5, 10, 20, 50, 100, 250, 500, 1000].map((g) => bar('gold', g)),
  ...[100, 250, 500, 1000].map((g) => bar('silver', g)),
  trade('dukat1', '1 Dukat', 3.4424, 986.1),
  trade('dukat4', '4 Dukaten', 13.7695, 986.1),
  trade('kronen10', '10 Kronen', 3.0488, 900),
  trade('kronen20', '20 Kronen', 6.0976, 900),
  trade('kronen100', '100 Kronen', 30.4878, 900),
  trade('gulden4', '4 Gulden', 2.9032, 900),
  trade('gulden8', '8 Gulden', 5.8064, 900),
];

export const productById = (id) => PRODUCTS.find((p) => p.id === id);
