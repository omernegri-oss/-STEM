// Price clarity: the price screens explain prices with the same rule the shoppers use, and show what the store
// really pays (a supplier it can order from at its level, not one that unlocks later).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PRODUCT_MAP, SUPPLIERS, PRICE_SENS, buyChance, buyShare, priceVerdict, buyPrice } from '../shared/data.js';

// buy price: level 1 pays Pantry Wholesale's price; the cheaper bulk supplier only counts once it is unlocked
const flour = PRODUCT_MAP.flour, mega = SUPPLIERS.find(s => s.markup < 1 && s.cats.includes('grocery'));
assert.equal(buyPrice(flour, 1), flour.cost, 'a new store pays the normal cost');
assert.ok(mega && mega.level > 1, 'the bulk supplier unlocks later');
assert.equal(buyPrice(flour, mega.level), Math.round(flour.cost * mega.markup * 100) / 100, 'cheaper once unlocked');
// every product has a supplier at some level (no NaN or Infinity in the screens)
for (const p of Object.values(PRODUCT_MAP)) assert.ok(Number.isFinite(buyPrice(p, 1)) && buyPrice(p, 1) > 0, p.id);

// the share of shoppers who buy: matches many simulated shoppers with random sensitivity
for (const r of [1, 1.05, 1.1, 1.25, 1.5]) {
  let n = 0; const N = 200000;
  for (let i = 0; i < N; i++) if (Math.random() <= buyChance(r, PRICE_SENS[0] + Math.random() * (PRICE_SENS[1] - PRICE_SENS[0]))) n++;
  assert.ok(Math.abs(n / N - buyShare(r)) < 0.01, `ratio ${r}: simulated ${(n / N).toFixed(3)} vs shown ${buyShare(r).toFixed(3)}`);
}
// the words fit the numbers: "every shopper" only where nobody skips it
assert.equal(buyShare(1), 1); assert.equal(priceVerdict(1).label, 'Fair'); assert.match(priceVerdict(1).text, /every shopper/);
assert.equal(priceVerdict(0.8).label, 'Bargain');
assert.ok(buyShare(1.05) < 1 && !/every/.test(priceVerdict(1.05).text), 'just above the usual price some skip it');
assert.match(priceVerdict(1.05).text, new RegExp(`${Math.round(buyShare(1.05) * 100)}%`));
assert.equal(priceVerdict(1.2, -0.1).label, 'Loss');
// the shoppers use this rule (not a copy of it)
const cust = fs.readFileSync(new URL('../server/customers.js', import.meta.url), 'utf8');
assert.match(cust, /buyChance\(ratio, c\.sens\)/); assert.match(cust, /sens: rnd\(PRICE_SENS\[0\], PRICE_SENS\[1\]\)/);
console.log('✅ pricing clarity test passed');

// in a real game: shoppers who skip an expensive product say so in the store's messages, once per product and day
const { Game } = await import('../server/game.js');
const g = new Game('PRICY'); const s = g.s; s.phase = 'prep'; s.name = 'Pricy';
s.furniture.push({ id: 901, type: 'shelf', x: 3, z: 3, rot: 0, floor: 0, slots: Array.from({ length: 8 }, () => ({ pid: 'flour', qty: 12, exp: 99 })) }); g.rebuildGrid();
s.prices.flour = Math.round(flour.price * 1.9 * 100) / 100;
g.act({ id: 1, name: 'A', x: 1, z: 1, floor: 0, carry: [] }, { a: 'open' });
for (let i = 0; i < 4000 && !s.inbox.some(m => m.key?.startsWith('pricey:')); i++) g.tick(0.25);
const m = s.inbox.find(m => m.key?.startsWith('pricey:'));
assert.ok(m, 'a shopper said the price is too high'); assert.match(m.text, /too expensive at \$4\.35/);
assert.equal(s.inbox.filter(m => m.key?.startsWith('pricey:')).length, 1, 'one message per product and day');
console.log('✅ price message test passed:', m.text);
