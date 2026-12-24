// First-day guide: the steps of a brand-new store, worked out from the shared game state (so a step a friend does
// counts for everyone) plus two things only this player's screen knows: that they opened the computer and that
// they looked at a price. Pure functions: the client draws the card and the pointer (client/js/guide.js).

import { center } from './grid.js';

export const GUIDE_STEPS = [
  { id: 'computer', title: 'Find the store computer', text: 'It is on the desk by the left wall. Walk up to it and press E.', touch: 'It is on the desk by the left wall. Walk up to it and tap the green button.' },
  { id: 'shelf', title: 'Order a shelf', text: 'On the computer, open Furniture and buy a Grocery Shelf. It is delivered in a box.' },
  { id: 'stock', title: 'Order stock', text: 'Open Order stock, add a few boxes of flour, sugar or oil (you are licensed for these) and press Order.' },
  { id: 'unpack', title: 'Unpack and arrange', text: 'Deliveries are left in the loading zone outside the entrance. Carry the shelf box in and place it, then fill the shelf from the stock boxes.' },
  { id: 'price', title: 'Check a price', optional: true, text: 'Look at a price label on the shelf and press E: you see what you pay, what you charge and your profit.', touch: 'Tap a price label on the shelf: you see what you pay, what you charge and your profit.' },
  { id: 'open', title: 'Open the store', text: 'Press Open Store at the top. Shoppers start coming in.' },
  { id: 'sale', title: 'Make your first sale', text: 'When a shopper waits at the checkout, stand behind it, click each item to scan it, then take the payment.', touch: 'When a shopper waits at the checkout, stand behind it, tap each item to scan it, then take the payment.' },
];

const SELLING = (f) => Array.isArray(f.slots) && f.type !== 'checkout' && f.type !== 'selfcheckout';

// meta: the store's meta view; world: its world view; seen: { computer, price } from this player's screen;
// was: the steps already counted as done (a step stays done, e.g. while a delivery is being unloaded)
export function guideProgress(meta, world, seen = {}, was = []) {
  const furniture = world?.furniture || [], boxes = world?.boxes || [], orders = meta?.orders || [];
  const stats = meta?.stats || {}, ledger = meta?.ledger || {};
  const shelves = furniture.filter(SELLING);
  const stocked = shelves.some(f => f.slots.some(sl => sl && sl.pid && sl.qty > 0));
  const sold = (stats.revenue || 0) > 0 || (ledger.served || 0) > 0 || (stats.playerCheckouts || 0) > 0;
  const opened = meta?.phase === 'open' || (meta?.day || 1) > 1 || sold;
  const shelfOrdered = shelves.length > 0 || boxes.some(b => b.ftype) || orders.some(o => o.furniture?.length);
  const stockOrdered = stocked || boxes.some(b => b.pid) || orders.some(o => o.items?.length);
  const done = {
    computer: !!seen.computer || shelfOrdered || stockOrdered,
    shelf: shelfOrdered,
    stock: stockOrdered,
    unpack: shelves.length > 0 && stocked,
    price: !!seen.price || opened,
    open: opened,
    sale: sold,
  };
  for (const k of was) if (k in done) done[k] = true;
  // the later steps make the earlier ones pointless to show (a friend did them, or this is an old store)
  if (done.sale) for (const k in done) done[k] = true;
  const steps = GUIDE_STEPS.map(s => ({ ...s, done: done[s.id] }));
  const current = steps.findIndex(s => !s.done);
  // what to point at for the current step, and a hint for where the step stands
  let target = null, hint = '';
  const comp = furniture.find(f => f.type === 'computer'), till = furniture.find(f => f.type === 'checkout');
  const at = (f) => { if (!f) return null; const [x, z] = center(f.type, f.x, f.z, f.rot || 0); return { x, z, floor: f.floor || 0 }; };
  const id = steps[current]?.id;
  if (id === 'computer' || id === 'shelf' || id === 'stock') target = at(comp);
  if (id === 'unpack') {
    const fbox = boxes.find(b => b.ftype && SELLING({ type: b.ftype, slots: [] })), pbox = boxes.find(b => b.pid);
    const coming = orders.filter(o => (o.remaining ?? o.eta) > 0);
    if (fbox) { target = { x: fbox.x, z: fbox.z, floor: fbox.floor || 0 }; hint = 'Pick up the shelf box (E), carry it inside and press E to place it.'; }
    else if (!shelves.length && coming.length) hint = 'The delivery is on its way.';
    else if (shelves.length && pbox) { target = { x: pbox.x, z: pbox.z, floor: pbox.floor || 0 }; hint = 'Pick up a stock box and hold E at the shelf to fill it.'; }
    else if (shelves.length && coming.length) { target = at(shelves[0]); hint = 'The stock is on its way.'; }
    else if (shelves.length) target = at(shelves[0]);
  }
  if (id === 'price') target = at(shelves[0]);
  if (id === 'sale') target = at(till);
  const eta = Math.max(0, ...orders.map(o => o.remaining ?? o.eta ?? 0)); // seconds until the last delivery
  return { steps, current, doneCount: steps.filter(s => s.done).length, total: steps.length, target, hint, eta: Math.round(eta) };
}

// a store a newcomer should be guided through: day one, nothing sold or shelved yet
export function freshStore(meta, world) {
  if (!meta || !world) return false;
  if ((meta.day || 1) > 1 || meta.phase === 'open') return false;
  if ((meta.stats?.revenue || 0) > 0) return false;
  return !(world.furniture || []).some(SELLING);
}
