/**
 * turtleEscape.js — the lockpick: what a rescue is worth and how the lock
 * behaves.
 *
 * ── WHY IT IS NOT IN turtle.js ──────────────────────────────────────────────
 *
 * The last of the three moves refactor-scout proposed for turtle.js (see the
 * turtleRanks.js header for how big the file had got and why that mattered).
 * The lockpick is the block that has been retuned most often — the widths,
 * the sweep speeds, the moving target, the reflecting needle — and each retune
 * carried its own account of the bug it fixed, all of it sitting between the
 * escape multiples and the Firestore writes. Now a lock retune touches a file
 * with nothing else in it.
 *
 * It needs two things: clampRank from the rank tables and nerveMult from the
 * gear stats. Neither imports turtle.js, so no cycle. escapeReward STAYS in
 * turtle.js, because it multiplies questHaul, which is the maths section's
 * — pulling it here would have pulled the whole rate model with it.
 *
 * Everything here is re-exported from turtle.js, so no call site moved.
 */
import { nerveMult } from '../economy/gearStats';
import { clampRank } from './turtleRanks';

/**
 * THE ESCAPE — what freeing him is worth, as a multiple of the haul he was
 * carrying, per tier.
 *
 * This is the "double, triple, or even millions" the game was pitched on, and
 * it is deliberately multiplied against the HAUL rather than against your bank
 * balance. Tripling a balance would mean a player sitting on fifty million
 * winning a hundred million from one lucky tap, and the Coin Tracker would
 * show the economy inflating that same evening. Against the haul it scales
 * with how well the turtle is doing, which is the thing you actually invested
 * in: a maxed turtle on a Great Voyage is carrying 75,000, and six times that
 * is 450,000 from a single rescue.
 *
 * The long roads pay the big multiples because they are also the ones most
 * likely to end in capture. Risk and reward move together or the choice on the
 * quest board is not a choice.
 */
export const ESCAPE_MULT = {
  // Every ordinary road, in catalogue order, and the order is checked: a test
  // walks QUEST_TIERS and asserts these rise with it, because risk and reward
  // moving together is what makes the board a choice.
  //
  // THE PRODUCT `haul * mult` IS THE REAL CONSTRAINT and it is not obvious from
  // here. MAX_ESCAPE is derived from the largest of those products, and a rules
  // ceiling is mirrored from it — so a road whose haul times its multiple beat
  // the Great Voyage's 9,000 would raise the ordinary escape ceiling for every
  // account in the game. The eight roads added in the 2.129 expansion were
  // given multiples that interleave rather than extend, which is why the
  // ceiling did not move: the largest product is still epic's.
  short: 2, tide: 2.25, reef: 2.5, kelp: 2.75, day: 3, lagoon: 3.25, trade: 3.5,
  wreck: 3.75, long: 4, strait: 4.25, trench: 4.5, deep: 5, monsoon: 5.25,
  stormwall: 5.5, epic: 6,
  // THE GRAND ROADS GET THE SMALLEST MULTIPLE IN THE GAME, and that inversion
  // is the entire risk design rather than an oversight.
  //
  // The multiple rises with length everywhere else because capture is rare and
  // a rescue should be worth chasing. On a road where a maxed turtle is taken
  // more than half the time, a six-times multiple would make being captured
  // BETTER than a clean run — the player would be hoping for the thing that is
  // supposed to frighten them, and "super high risk" would mean a jackpot with
  // extra steps.
  //
  // At two, with a lock this narrow, a capture is roughly break-even when you
  // pick your way out and a total loss when you do not. That is what makes the
  // haul itself the prize and the road itself the gamble.
  odyssey: 2, maelstrom: 2, sunless: 2, starless: 2, leviathan: 2,
};

/**
 * How much of that multiple you actually keep, by how many locks you fumbled.
 *
 * Escaping cleanly is worth the full multiple; scraping out on your last life
 * still beats the ordinary haul. That floor is the point — a rescue you barely
 * survived should never be worse than not being captured at all, or the whole
 * event reads as a punishment with extra steps.
 *
 * The worst grade is 0.55 rather than something harsher because of the SHORT
 * trip: its multiple is only 2, and at 0.35 a scraped rescue paid 0.7x the
 * haul — LESS than simply not being caught. Every grade has to clear 1.0 when
 * multiplied by the smallest multiple, and that is what sets this floor.
 */
export const ESCAPE_GRADE = [1, 0.7, 0.55];

/** Locks to pick, and lives to do it with. Three of each: enough to build
 *  tension, short enough to play one-handed in under half a minute. */
export const ESCAPE_LOCKS = 3;
export const ESCAPE_LIVES = 3;

/**
 * How wide the target zone is, as a fraction of the bar.
 *
 * Shrinks with each lock and widens with Shell — so the track that stops him
 * being caught also helps him get out, which is what makes it feel like one
 * upgrade rather than two unrelated ones. The floor is generous enough that a
 * rank-1 turtle's third lock is still winnable; a minigame you cannot beat
 * without upgrades is a paywall, not a game.
 *
 * RETUNED, because it was free. The widths below used to be [0.30, 0.22, 0.16]
 * against slower sweeps, which gave a mid-Shell turtle well over half a second
 * of green on the first lock — but the width was never really the problem (see
 * escapeZoneAt). These are tighter to match the target no longer sitting still,
 * and Shell buys proportionally more than it used to, because being good at the
 * minigame and being invested in the turtle should both be ways through it.
 */
export function escapeZone(lockIndex, shellRank, equipped, lockScale = 1) {
  const base = [0.22, 0.16, 0.115][Math.min(lockIndex, 2)];
  // Nerve widens the target. Under the SAME ceiling Shell is under, which is
  // the whole reason gear can touch this at all: a lock that fills the bar is
  // not a minigame, and the escape pays a MULTIPLE of the haul.
  //
  // `lockScale` narrows it, and only the grand roads pass one. Their capture
  // chance alone would not make them risky — a maxed turtle picks an ordinary
  // lock most times, so being taken would just be a detour. Narrowing the
  // target is what turns a high capture chance into a real chance of coming
  // home with nothing.
  return Math.min(0.45,
    base * (1 + (clampRank(shellRank) - 1) * 0.075) * nerveMult(equipped))
    * Math.max(0.1, Number(lockScale) || 1);
}

/** How fast the needle sweeps, in full passes per second. */
export function escapeSpeed(lockIndex) {
  return [0.72, 0.88, 1.05][Math.min(lockIndex, 2)];
}

/**
 * MOVE THE NEEDLE, and the reason this is a function rather than four lines
 * inside the animation loop.
 *
 * Two places need the needle's position and they must agree exactly: the frame
 * loop that draws it, and the tap that judges whether you were in the green.
 * While the loop owned the arithmetic, the tap could only read whatever the
 * last frame happened to leave behind — up to a frame stale, which is a sixth
 * of the window on the hardest lock. One function, two callers, no drift; the
 * same argument this file already makes about the target zone.
 *
 * IT REFLECTS OFF THE WALLS rather than clamping to them. Clamping parked the
 * needle exactly on 0 or 1 for the leftover slice of a frame, which is a
 * fraction of a beat where the needle is not where a constant sweep says it
 * should be — small, but this is a game about exactly where the needle is.
 */
export function advanceNeedle(pos, dir, speed, dt) {
  let p = pos + dir * speed * dt;
  let d = dir;
  // A loop rather than a single test: a backgrounded tab can hand back a large
  // dt, and one bounce would leave the needle off the bar.
  while (p > 1 || p < 0) {
    if (p > 1) { p = 2 - p; d = -1; }
    if (p < 0) { p = -p; d = 1; }
  }
  return { pos: p, dir: d };
}

/** How close to a wall the target may be placed. */
export const ESCAPE_MARGIN = 0.06;

/**
 * WHERE the target sits, from a roll in [0, 1].
 *
 * THIS IS THE FIX FOR "THE LOCKPICK IS TOO EASY", and the width was never the
 * real culprit. The zone used to be dead centre — every lock, every attempt,
 * forever. A needle sweeping at a constant speed between two walls is at the
 * midpoint at a perfectly predictable moment, so the entire minigame could be
 * played on rhythm, with your eyes shut, on the beat. No amount of narrowing a
 * target fixes a target you do not have to look at.
 *
 * So it moves. The skill becomes timing something you have to actually watch,
 * which is the game the bar always looked like it was offering.
 *
 * The margin keeps it off both walls, and that is not cosmetic: a zone flush
 * against an end is EASIER than one in open bar, because the needle turns
 * around inside it and sweeps back through it immediately. The one placement
 * that must never be free is the one at the edge.
 */
export function escapeZoneAt(lockIndex, shellRank, roll = 0.5, equipped, lockScale = 1) {
  const width = escapeZone(lockIndex, shellRank, equipped, lockScale);
  const room = 1 - width - 2 * ESCAPE_MARGIN;
  // A zone too wide to place with margins is centred rather than shoved off
  // the end. Not reachable with today's numbers; it stays because the numbers
  // above are meant to be tuned.
  if (room <= 0) {
    const lo = Math.max(0, (1 - width) / 2);
    return { lo, hi: Math.min(1, lo + width), width };
  }
  const r = Math.min(1, Math.max(0, Number(roll) || 0));
  const lo = ESCAPE_MARGIN + r * room;
  return { lo, hi: lo + width, width };
}
