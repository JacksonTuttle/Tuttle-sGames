/**
 * dailyShop.test.js — the five-a-day rotating shop.
 *
 * Two promises, and neither is visible from one day's shelf:
 *
 *   no repeats  — an item may not appear two days running. Easy to state,
 *                 easy to break at the seam between cycles, and nobody
 *                 would notice for weeks.
 *   nothing stranded — every item must come round. A shuffle-and-take-five
 *                 leaves unlucky items unbuyable for months, which is the
 *                 same as not shipping them.
 *
 * Both are checked by simulating years of shelves rather than asserting on
 * the implementation, so a different rotation that keeps the promises stays
 * passing.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import {
  SHOP_SLOTS_PER_TYPE, ROTATING_TYPES, isRotatingType,
  dayIndex, rotationPool, dailyShopFor, dailyShop, isOnSale,
} from '../../utils/dailyShop';
import { SHOP_ITEMS, TYPE_LABELS } from '../../utils/shop';
import { DARK_MATTER_IDS } from '../../utils/lootItems';

/** `days` consecutive dates from a fixed start. */
function dates(days, from = '2026-03-01') {
  const out = [];
  const d = new Date(`${from}T12:00:00Z`);
  for (let i = 0; i < days; i++) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

describe('the shelf', () => {
  it('shows five of each rotating kind', () => {
    for (const type of ROTATING_TYPES) {
      const shelf = dailyShopFor(type, '2026-03-01');
      expect(shelf.length, `${type} showed ${shelf.length}`)
        .toBe(Math.min(SHOP_SLOTS_PER_TYPE, rotationPool(type).length));
    }
  });

  it('covers every cosmetic type the shop has a heading for', () => {
    // A type with a heading and no rotation would show its whole stock
    // forever — or nothing at all.
    const cosmetic = [...new Set(SHOP_ITEMS.map(i => i.type))]
      .filter(t => t !== 'tag' && t !== 'consumable');
    expect([...ROTATING_TYPES].sort()).toEqual(cosmetic.sort());
    for (const t of ROTATING_TYPES) expect(TYPE_LABELS[t]).toBeTruthy();
  });

  it('leaves tags and retries alone', () => {
    // A 1-of-1 tag rotating would make claiming one a matter of being awake
    // on the right day; a retry is needed on the day it's needed.
    expect(isRotatingType('tag')).toBe(false);
    expect(isRotatingType('consumable')).toBe(false);
    const tag = SHOP_ITEMS.find(i => i.type === 'tag');
    expect(isOnSale(tag, '2026-03-01')).toBe(true);
    expect(isOnSale(tag, '2026-09-14')).toBe(true);
  });

  it('never lists an item twice on the same day', () => {
    for (const day of dates(120)) {
      for (const type of ROTATING_TYPES) {
        const ids = dailyShopFor(type, day).map(i => i.id);
        expect(new Set(ids).size, `${type} on ${day}`).toBe(ids.length);
      }
    }
  });

  it('shows the same shop to everyone, derived from the date alone', () => {
    const a = dailyShop('2026-05-09');
    const b = dailyShop('2026-05-09');
    expect(a).toEqual(b);
  });

  it('changes at all from one day to the next', () => {
    const changed = ROTATING_TYPES.filter(type =>
      dailyShopFor(type, '2026-05-09').map(i => i.id).join() !==
      dailyShopFor(type, '2026-05-10').map(i => i.id).join());
    expect(changed).toEqual(ROTATING_TYPES);
  });
});

describe('nothing repeats two days running', () => {
  it('holds across two years, on every type', () => {
    const days = dates(730);
    for (const type of ROTATING_TYPES) {
      let prev = new Set(dailyShopFor(type, days[0]).map(i => i.id));
      for (let d = 1; d < days.length; d++) {
        const today = dailyShopFor(type, days[d]).map(i => i.id);
        const repeats = today.filter(id => prev.has(id));
        expect(repeats, `${type} repeated ${repeats.join(', ')} on ${days[d]}`).toEqual([]);
        prev = new Set(today);
      }
    }
  });

  it('holds over a year read backwards, so no start date is special', () => {
    // Days are built forward and cached, so asking for a late day first and
    // an early one after has to give the same answers as walking forwards —
    // otherwise the shop would differ between someone who opened it
    // yesterday and someone who didn't.
    const days = dates(400, '2027-06-01').reverse();
    for (const type of ROTATING_TYPES) {
      let prev = new Set(dailyShopFor(type, days[0]).map(i => i.id));
      for (let d = 1; d < days.length; d++) {
        const today = dailyShopFor(type, days[d]).map(i => i.id);
        const repeats = today.filter(id => prev.has(id));
        expect(repeats, `${type} repeated ${repeats.join(', ')} on ${days[d]}`).toEqual([]);
        prev = new Set(today);
      }
    }
  });

  it('still shows a full, valid shop on a device whose clock predates the epoch', () => {
    // Before day zero there is no cycle to sit in, so those days clamp to the
    // opening shelf. That's a broken clock showing a stale shop, which is
    // fine — what would not be fine is an empty or half-filled one.
    for (const day of ['1999-04-01', '2024-12-31', '2025-01-01']) {
      for (const type of ROTATING_TYPES) {
        const ids = dailyShopFor(type, day).map(i => i.id);
        expect(ids.length, `${type} on ${day}`)
          .toBe(Math.min(SHOP_SLOTS_PER_TYPE, rotationPool(type).length));
        expect(new Set(ids).size, `${type} on ${day}`).toBe(ids.length);
      }
    }
  });
});

describe('nothing is stranded', () => {
  it('brings every item back inside a fortnight, on every type', () => {
    // The queue is the whole guarantee: an item that keeps missing out rises
    // until it can't be passed over. This measures the worst gap that
    // actually occurs rather than trusting the argument.
    for (const type of ROTATING_TYPES) {
      const pool = rotationPool(type);
      const lastSeen = new Map();
      const worst = new Map(pool.map(i => [i.id, 0]));
      dates(730).forEach((day, d) => {
        for (const item of dailyShopFor(type, day)) {
          const since = lastSeen.has(item.id) ? d - lastSeen.get(item.id) : d + 1;
          worst.set(item.id, Math.max(worst.get(item.id), since));
          lastSeen.set(item.id, d);
        }
      });
      for (const item of pool) {
        expect(lastSeen.has(item.id), `${type}: ${item.id} never appeared at all`).toBe(true);
        expect(worst.get(item.id), `${type}: ${item.id} sat out ${worst.get(item.id)} days`)
          .toBeLessThanOrEqual(14);
      }
    }
  });

  it('keeps every pool big enough for the rotation to be possible at all', () => {
    // Five slots plus yesterday's five off the table means a pool of ten can
    // only ever show the same two shelves alternating, and a pool of nine
    // can't avoid a repeat. A new type added below this line would break the
    // promise silently, so it's checked rather than assumed.
    for (const type of ROTATING_TYPES) {
      expect(rotationPool(type).length, `${type} is too small to rotate`)
        .toBeGreaterThan(2 * SHOP_SLOTS_PER_TYPE + 1);
    }
  });

  it('does not settle into a handful of fixed line-ups', () => {
    // Taking strictly the oldest five locks: items shown together fall due
    // together and come back together, and a pool that divides by five ends
    // up as fixed gangs — the 25 golf balls collapse to five shelves, for
    // ever. The spare contender is what shears that apart, and this is the
    // measurement that noticed.
    const days = dates(400);
    for (const type of ROTATING_TYPES) {
      const shelves = new Set(days.map(d =>
        dailyShopFor(type, d).map(i => i.id).sort().join()));
      expect(shelves.size, `${type} only ever shows ${shelves.size} line-ups`)
        .toBeGreaterThan(100);
    }
  });

  it('gives every item roughly its fair share over a long run', () => {
    // A cycle guarantees appearances; this catches a rotation that technically
    // includes everything but crams some items into one window forever.
    for (const type of ROTATING_TYPES) {
      const counts = new Map(rotationPool(type).map(i => [i.id, 0]));
      const days = dates(365);
      for (const day of days) {
        for (const item of dailyShopFor(type, day)) counts.set(item.id, counts.get(item.id) + 1);
      }
      const seen = [...counts.values()];
      const expected = (days.length * SHOP_SLOTS_PER_TYPE) / counts.size;
      expect(Math.min(...seen), `${type} rarest item`).toBeGreaterThan(expected * 0.5);
      expect(Math.max(...seen), `${type} commonest item`).toBeLessThan(expected * 1.5);
    }
  });
});

describe('Dark Matter', () => {
  it('never reaches a shelf, on any day of two years', () => {
    // The rarest set in the game. Buyable on the right morning, it stops
    // being that.
    for (const day of dates(730)) {
      for (const type of ROTATING_TYPES) {
        for (const item of dailyShopFor(type, day)) {
          expect(DARK_MATTER_IDS, `${item.id} on sale ${day}`).not.toContain(item.id);
        }
      }
    }
  });

  it('is out of the rotation pool entirely', () => {
    for (const type of ROTATING_TYPES) {
      for (const item of rotationPool(type)) {
        expect(DARK_MATTER_IDS).not.toContain(item.id);
      }
    }
    for (const id of DARK_MATTER_IDS) {
      const item = SHOP_ITEMS.find(i => i.id === id);
      expect(isOnSale(item, '2026-03-01')).toBe(false);
    }
  });

  it('has no price the purchase rule could sell it at', () => {
    // isValidShopPurchase buys anything in shopItemPrices(). Listing Dark
    // Matter there would have made it purchasable outright, whatever the
    // client showed.
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    const block = rules.match(/function shopItemPrices\(\)\s*\{(.*?)\n {4}\}/s)[1];
    for (const id of DARK_MATTER_IDS) {
      expect(block, `${id} is purchasable`).not.toContain(`'${id}'`);
    }
  });
});

describe('dayIndex', () => {
  it('advances by one per day and is stable within one', () => {
    expect(dayIndex('2026-01-02') - dayIndex('2026-01-01')).toBe(1);
    expect(dayIndex('2026-03-01') - dayIndex('2026-02-28')).toBe(1);
  });

  it('handles a daylight-saving change without skipping or repeating a day', () => {
    // US DST starts 8 March 2026. A local-time subtraction would give 23
    // hours here and round to zero, freezing the shop for a day.
    expect(dayIndex('2026-03-09') - dayIndex('2026-03-08')).toBe(1);
    expect(dayIndex('2026-11-02') - dayIndex('2026-11-01')).toBe(1);
  });

  it('reports days before the epoch as negative, leaving the clamp to callers', () => {
    expect(dayIndex('2025-01-01')).toBe(0);
    expect(dayIndex('2024-12-31')).toBe(-1);
    expect(dayIndex('2024-12-01')).toBe(-31);
  });
});
