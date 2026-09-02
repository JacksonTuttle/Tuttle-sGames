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
} from '../../utils/economy/dailyShop';
import { SHOP_ITEMS, TYPE_LABELS } from '../../utils/economy/shop';
import { DARK_MATTER_IDS } from '../../utils/economy/lootItems';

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

  it('covers every type the shop has a heading for, bar retries', () => {
    // A type with a heading and no rotation would show its whole stock
    // forever — or nothing at all.
    const rotatable = [...new Set(SHOP_ITEMS.map(i => i.type))]
      .filter(t => t !== 'consumable');
    expect([...ROTATING_TYPES].sort()).toEqual(rotatable.sort());
    for (const t of ROTATING_TYPES) expect(TYPE_LABELS[t]).toBeTruthy();
  });

  it('rotates tags too, and leaves retries alone', () => {
    // A retry is needed on the day it's needed, not collected.
    expect(isRotatingType('tag')).toBe(true);
    expect(isRotatingType('consumable')).toBe(false);
    const retry = SHOP_ITEMS.find(i => i.type === 'consumable');
    expect(isOnSale(retry, '2026-03-01')).toBe(true);
    expect(isOnSale(retry, '2026-09-14')).toBe(true);
  });

  /**
   * A GENEROUS EXPLICIT BUDGET, and it is not papering over a slow test.
   *
   * This is a real combinatorial sweep — every rotating type on every day —
   * and it got half again as expensive when the turtle's and tiger's eight kit
   * slots joined ROTATING_TYPES. That pushed it up against vitest's 5-second
   * default, so it started failing on a loaded machine and passing on an idle
   * one: a coin-toss red build with nothing wrong with it.
   *
   * That is worse than it sounds here, because this suite gates the Firestore
   * rules deploy. A flaky timeout in a shop test blocks a security rule from
   * shipping, and the failure gives no hint that timing is all that happened.
   */
  it('never lists an item twice on the same day', () => {
    for (const day of dates(120)) {
      for (const type of ROTATING_TYPES) {
        const ids = dailyShopFor(type, day).map(i => i.id);
        expect(new Set(ids).size, `${type} on ${day}`).toBe(ids.length);
      }
    }
  }, 30000);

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
  }, 30000);   // two years x every type — see the note on the sweep above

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
  }, 30000);   // two years x every type — see the note on the sweep above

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

describe('tags, which are 1-of-1 and get claimed', () => {
  const allTags = SHOP_ITEMS.filter(i => i.type === 'tag');
  const idsOn = (day, taken) => dailyShopFor('tag', day, taken).map(i => i.id);

  it('shows five tags a day like everything else', () => {
    expect(idsOn('2026-03-01', new Set())).toHaveLength(SHOP_SLOTS_PER_TYPE);
  });

  it('keeps the shelf full as tags are claimed', () => {
    // The whole reason claims go into the POOL rather than being filtered off
    // the answer. Filtered afterwards, a day whose five happened to include
    // three claimed tags would show two, and the shelf would thin out while
    // unclaimed tags waited their turn.
    const order = allTags.map(i => i.id);
    for (let claimed = 0; claimed <= allTags.length - SHOP_SLOTS_PER_TYPE; claimed++) {
      const taken = new Set(order.slice(0, claimed));
      for (const day of dates(30)) {
        expect(idsOn(day, taken), `${claimed} claimed, ${day}`)
          .toHaveLength(SHOP_SLOTS_PER_TYPE);
      }
    }
  });

  it('never offers a tag somebody already holds', () => {
    const taken = new Set(allTags.slice(0, 7).map(i => i.id));
    for (const day of dates(200)) {
      for (const id of idsOn(day, taken)) {
        expect(taken.has(id), `${id} is claimed but on sale ${day}`).toBe(false);
      }
    }
    for (const id of taken) {
      expect(isOnSale(SHOP_ITEMS.find(i => i.id === id), '2026-03-01', taken)).toBe(false);
    }
  });

  it('shows what is left once too few remain to rotate', () => {
    // Twelve of sixteen claimed leaves four, and four is the shelf — there is
    // nothing to hold back and no way to avoid repeating it tomorrow.
    const taken = new Set(allTags.slice(0, 12).map(i => i.id));
    const left = allTags.filter(i => !taken.has(i.id)).map(i => i.id).sort();
    for (const day of ['2026-03-01', '2026-03-02', '2027-01-01']) {
      expect(idsOn(day, taken).sort()).toEqual(left);
    }
  });

  it('repeats as little as the arithmetic allows once the pool runs low', () => {
    // Below ten there is no choice: five a day over two days is ten slots, so
    // a pool of nine must show something twice. What it must NOT do is show
    // more of yesterday than it has to.
    for (let claimed = 7; claimed <= 10; claimed++) {
      const taken = new Set(allTags.slice(0, claimed).map(i => i.id));
      const pool = allTags.length - claimed;
      const forced = 2 * SHOP_SLOTS_PER_TYPE - pool;
      const days = dates(60);
      let prev = new Set(idsOn(days[0], taken));
      for (let d = 1; d < days.length; d++) {
        const today = idsOn(days[d], taken);
        expect(today, `pool ${pool} on ${days[d]}`).toHaveLength(SHOP_SLOTS_PER_TYPE);
        expect(today.filter(id => prev.has(id)).length, `pool ${pool} on ${days[d]}`)
          .toBe(forced);
        prev = new Set(today);
      }
    }
  }, 30000);   // two years x every type — see the note on the sweep above

  it('still never repeats two days running while the pool can manage it', () => {
    for (const claimed of [0, 1, 4, 6]) {
      const taken = new Set(allTags.slice(0, claimed).map(i => i.id));
      const days = dates(200);
      let prev = new Set(idsOn(days[0], taken));
      for (let d = 1; d < days.length; d++) {
        const today = idsOn(days[d], taken);
        const repeats = today.filter(id => prev.has(id));
        expect(repeats, `${claimed} claimed: ${repeats.join(', ')} on ${days[d]}`).toEqual([]);
        prev = new Set(today);
      }
    }
  }, 30000);   // two years x every type — see the note on the sweep above

  it('gives the same shop for the same claims, whatever order they arrive in', () => {
    // The pool is decided by MEMBERSHIP, so this holds by construction — but
    // the claim set also keys a cache, and a key that depended on iteration
    // order would mint a second entry for the same shop. `takenKey` sorts for
    // that reason, and this is the property that would notice if it stopped.
    const ids = allTags.slice(0, 5).map(i => i.id);
    expect(idsOn('2026-04-02', new Set(ids)))
      .toEqual(idsOn('2026-04-02', new Set([...ids].reverse())));
  });

  it('caches on what the claim set contains, not which Set it is', () => {
    // Not correctness, cost — and the reason ShopPage can build this Set
    // fresh on every render without memoising it. The rotation behind a claim
    // set is years of shelves built a day at a time; keyed on identity, every
    // render would rebuild all of them and evict the other seven types on the
    // way past. Keyed on contents, an equal Set is a cache hit.
    //
    // The cache returns the stored shelf array itself, so a hit is observable
    // as reference equality — a rebuild would produce an equal but distinct
    // array, and toBe would catch it where toEqual could not.
    const ids = allTags.slice(0, 5).map(i => i.id);
    const first = dailyShopFor('tag', '2026-04-02', new Set(ids));
    for (const order of [ids, [...ids].reverse(), [...ids].sort()]) {
      expect(dailyShopFor('tag', '2026-04-02', new Set(order))).toBe(first);
    }
  });

  it('puts a resold tag back into the rotation', () => {
    // Claims are not permanent — resellTag deletes the claim doc — so the
    // pool has to be able to grow back, not only shrink.
    const id = allTags[0].id;
    const withIt = new Set(allTags.slice(1, 6).map(i => i.id));
    const withoutIt = new Set([...withIt, id]);
    const backOnSale = dates(200).some(day => idsOn(day, withIt).includes(id));
    expect(backOnSale, `${id} never returned after being resold`).toBe(true);
    expect(dates(200).some(day => idsOn(day, withoutIt).includes(id))).toBe(false);
  });

  it('does not let one claim set leak into another', () => {
    // Same cache, different pools. A key collision would show tags that are
    // claimed, or hide ones that aren't.
    const none = idsOn('2026-05-05', new Set());
    const some = new Set(allTags.slice(0, 6).map(i => i.id));
    idsOn('2026-05-05', some);
    expect(idsOn('2026-05-05', new Set())).toEqual(none);
  });
});

describe('Dark Matter', () => {
  it('never reaches a shelf, on any day of two years', () => {
    // The rarest set in the game. Buyable on the right morning, it stops
    // being that.
    //
    // SWEPT OVER THE TYPES DARK MATTER ACTUALLY BELONGS TO, not all of them.
    // It used to walk every rotating type, which was the same assertion and
    // fifteen times the work once the turtle's and the tiger's eight slots
    // joined the rotation — two years times seventeen types, to prove
    // something about two items that can only ever appear in two of them. The
    // list is derived, so a Dark Matter piece of a NEW type is swept too
    // rather than being quietly skipped.
    const dmTypes = [...new Set(
      DARK_MATTER_IDS.map(id => SHOP_ITEMS.find(i => i.id === id)?.type)
    )].filter(t => ROTATING_TYPES.includes(t));
    expect(dmTypes.length, 'nothing to sweep — this would pass vacuously')
      .toBeGreaterThan(0);
    for (const day of dates(730)) {
      for (const type of dmTypes) {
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
    // Every *Prices() map in the rules, not just one: the catalogue is split
    // by id prefix now, and reading a single block would report an item as
    // unpriced when it is priced in the block next door.
    const block = [...rules.matchAll(/function [A-Za-z]+Prices\(\)\s*\{(.*?)\n {4}\}/gs)]
      .map(m => m[1]).join('\n');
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
