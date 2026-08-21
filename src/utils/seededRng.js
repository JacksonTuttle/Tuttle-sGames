/**
 * seededRng.js — the one seeded random number generator in this app.
 *
 * Lifted out of dailyGolf.js when the tournament needed it too. It could have
 * been exported from there, and deliberately was not: dailyGolf.js imports
 * Firestore, so every module that wanted a seeded shuffle would have dragged a
 * database into a pure calculation — and a pure calculation is exactly the
 * thing that should be testable without one.
 *
 * The alternative was a second copy, which is how two courses seeded "the same
 * way" quietly stop matching.
 *
 * The generator itself is unchanged from the one every daily and weekly course
 * has been drawn with, and it has to stay that way: change a constant here and
 * every seeded course in the game becomes a different course.
 */

/** A string → a 32-bit seed. */
export function seedFromStr(str) {
  let h = 0xdeadbeef;
  for (let i = 0; i < String(str).length; i++) {
    h = Math.imul(h ^ String(str).charCodeAt(i), 2654435761);
  }
  return (h ^ (h >>> 16)) >>> 0;
}

/** mulberry32 — small, fast, and good enough to shuffle a hole list. */
export function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
