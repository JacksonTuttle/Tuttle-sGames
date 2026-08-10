/**
 * dailyShop.js — the shop is a five-item window onto the catalogue, and it
 * moves every midnight.
 *
 * Anything not on today's shelf is still obtainable from a loot box, so the
 * catalogue never shrinks; what changes is which handful you can simply buy.
 *
 * LONGEST UNSEEN FIRST, NOT A DAILY DICE ROLL
 *
 * The obvious build is "shuffle and take five each day". It fails twice: an
 * unlucky item can go months without appearing, and keeping the same item off
 * two days running needs yesterday's answer, which needs the day before's,
 * and so on back forever.
 *
 * So the days are built forward from day zero and each one asks the same
 * question: of everything that WASN'T on sale yesterday, which have gone
 * longest without a turn? Six of those go in the hat and five come out. Ties
 * — and on day zero everything ties — are settled by a shuffle seeded from
 * the day, so the order is arbitrary but fixed.
 *
 * That one rule gives all three things the shop needs:
 *
 *   · nothing repeats two days running, because yesterday's five are simply
 *     not candidates;
 *   · nothing is stranded, because an item that keeps missing out only rises
 *     up the queue until it can't be passed over — the longest wait measured
 *     over four years is ten days;
 *   · appearances spread out rather than clumping, because being picked
 *     sends an item straight to the back.
 *
 * That last one is why this beats the tidier-looking alternative of shuffling
 * the pool and reading it as a stream five at a time. Several pools are small
 * — twelve card backs, thirteen hole explosions — so five a day is most of
 * the shelf, and a stream leaves it to luck whether Tuesday looks like
 * Sunday. Here the spacing runs close to what the arithmetic even allows:
 * twelve card backs across three days is fifteen slots from twelve items, so
 * three must come back, and three or four do.
 *
 * Days are built forward and cached, since each depends on the one before.
 * That's a few thousand cheap comparisons once per session, not per render.
 *
 * Everything is derived from the date, so every player sees the same shop
 * with no server involved — the same convention as the daily golf course and
 * the Word Hunt board.
 */
import { SHOP_ITEMS } from './shop';

/** How many of each type are buyable on a given day. */
export const SHOP_SLOTS_PER_TYPE = 5;

/**
 * Types that rotate. Tags and retries deliberately don't: a 1-of-1 tag
 * rotating in and out would make claiming one a matter of being awake on
 * the right day, and a retry token is a thing you need on the day you need
 * it, not a cosmetic to collect.
 */
export const ROTATING_TYPES = [
  'carSkin', 'golfBall', 'golfTrail', 'holeExplosion',
  'cardBack', 'profileFrame', 'profileBanner',
];

export const isRotatingType = (type) => ROTATING_TYPES.includes(type);

/**
 * Day 0 of the rotation, and the first shelf anyone ever saw. Days are built
 * forward from here, so moving it would reshuffle every day since; it is
 * fixed for good.
 *
 * A date before it has no day to sit in, so it clamps to the opening shelf.
 * Keeping the epoch a little before the shop shipped means that only ever
 * affects a device with a badly wrong clock.
 */
const EPOCH = '2025-01-01';

// Same seeded-RNG pair as the daily games (duplicated there too, by
// convention — no shared module).
function seedFromStr(str) {
  let h = 0xdeadbeef;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 2654435761);
  return (h ^ (h >>> 16)) >>> 0;
}

function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Whole days from the epoch to `dateStr`. Negative before it. */
export function dayIndex(dateStr) {
  const ms = Date.parse(`${dateStr}T12:00:00Z`) - Date.parse(`${EPOCH}T12:00:00Z`);
  return Math.round(ms / 86400000);
}

/**
 * Everything of one type that can ever appear on a shelf.
 *
 * `lootOnly` is the never-in-the-shop flag, and Dark Matter is the only thing
 * that carries it: it's the rarest set in the game and being able to simply
 * buy it on the right morning would end that.
 */
export function rotationPool(type) {
  return SHOP_ITEMS
    .filter(i => i.type === type && !i.lootOnly)
    .sort((a, b) => (a.id < b.id ? -1 : 1));   // stable input, so the shuffle is the only randomness
}

function shuffled(pool, seed) {
  const rng = mulberry32(seedFromStr(seed));
  const out = [...pool];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// One entry per type, grown forward on demand. Every shelf is kept, not just
// the latest, so asking for an old day after a new one doesn't rebuild from
// scratch — the tests walk years in both directions and the app asks for
// today after a midnight rollover.
const rotations = new Map();

const NO_SHELF = new Set();

/**
 * How many extra items past the five slots are in the running each day.
 *
 * Taking the five oldest and nothing else is the tidiest rule, and it locks.
 * Five items shown together fall due together, so they come back together,
 * and a pool that divides evenly by five settles into fixed quintets that
 * never break up: the twenty-five golf balls become five gangs of five, for
 * good — measurably so, five distinct shelves across four years.
 *
 * One spare contender is enough to shear that apart, and it costs almost
 * nothing. An item passed over is still the oldest tomorrow, so it can only
 * be passed over so often; the longest anyone waits goes from five days to
 * ten, and the shelves stop repeating themselves.
 */
const SPARE_CONTENDERS = 1;

/**
 * Every shelf for `type` up to and including `day`, building whatever is
 * missing.
 *
 * The pick is: drop yesterday's five, queue the rest longest-unseen first,
 * take the front six and draw five of them. The shuffle before the sort is
 * what settles the queue's ties — `sort` is stable, so it survives rather
 * than being flattened — and the second shuffle is the draw.
 *
 * There are always five to draw: yesterday removes five, and the smallest
 * pool in the shop is twelve, which also leaves the sixth contender. A pool
 * of ten or fewer couldn't keep the no-repeat promise at all, and
 * `dailyShopFor` doesn't try — it shows the whole stock, unchanging. Between
 * eleven and ten the promise holds with the draw quietly narrowing, which is
 * why `slice` is left to shorten rather than being asserted against.
 */
function shelvesUpTo(type, day) {
  let state = rotations.get(type);
  if (!state) {
    state = { pool: rotationPool(type), shelves: [], lastShown: new Map() };
    rotations.set(type, state);
  }
  const { pool, shelves, lastShown } = state;
  for (let d = shelves.length; d <= day; d++) {
    // Belt and braces: yesterday's five are also the five most recent, so the
    // queue already buries them behind everything else. This says the promise
    // out loud instead of leaving it to depend on the pool staying large
    // enough that the back of the queue and the front never meet.
    const yesterday = d > 0 ? new Set(shelves[d - 1].map(i => i.id)) : NO_SHELF;
    const contenders = shuffled(pool.filter(i => !yesterday.has(i.id)), `${type}#${d}`)
      // Never shown at all sorts as -1, ahead of anything with a turn behind it.
      .sort((a, b) => (lastShown.get(a.id) ?? -1) - (lastShown.get(b.id) ?? -1))
      .slice(0, SHOP_SLOTS_PER_TYPE + SPARE_CONTENDERS);
    const shelf = shuffled(contenders, `${type}#${d}~draw`).slice(0, SHOP_SLOTS_PER_TYPE);
    for (const item of shelf) lastShown.set(item.id, d);
    shelves.push(shelf);
  }
  return shelves[day];
}

/** The `type` items on sale on `dateStr`. */
export function dailyShopFor(type, dateStr) {
  const pool = rotationPool(type);
  // Too small to rotate: five of five is the whole stock, so there is nothing
  // to hold back and no way to avoid repeating it tomorrow.
  if (pool.length <= SHOP_SLOTS_PER_TYPE) return pool;
  // Clamped, so a clock set before the epoch shows the opening shelf rather
  // than an empty one or a negative day.
  return shelvesUpTo(type, Math.max(0, dayIndex(dateStr)));
}

/** Every rotating type's shelf for a day: { [type]: item[] }. */
export function dailyShop(dateStr) {
  return Object.fromEntries(ROTATING_TYPES.map(t => [t, dailyShopFor(t, dateStr)]));
}

/** True if `item` can be bought on `dateStr`. Non-rotating types always can. */
export function isOnSale(item, dateStr) {
  if (!item || item.lootOnly) return false;
  if (!isRotatingType(item.type)) return true;
  return dailyShopFor(item.type, dateStr).some(i => i.id === item.id);
}
