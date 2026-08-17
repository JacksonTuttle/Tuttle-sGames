/**
 * scoring.js — Daily Golf display/scoring helpers (pure, unit-testable).
 */

/** Compass arrow for the HUD wind indicator. */
export function windArrow({ dx, dy }) {
  const deg = ((Math.atan2(dy, dx) * 180 / Math.PI) + 360) % 360;
  return ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'][Math.round(deg / 45) % 8];
}

/** Scorecard chip class for a hole result (condor → double). */
export function chipClass(strokes, par) {
  const d = strokes - par;
  if (d <= -4) return 'condor';
  if (d === -3) return 'albatross';
  if (d === -2) return 'eagle';
  if (d === -1) return 'birdie';
  if (d ===  0) return 'par';
  if (d ===  1) return 'bogey';
  return 'double';
}

/** Hole-result label shown on the end-of-hole popup. */
export function scoreLabel(diff) {
  return diff <= -4 ? 'Condor' : diff === -3 ? 'Albatross' : diff === -2 ? 'Eagle'
       : diff === -1 ? 'Birdie' : diff === 0 ? 'Par'
       : diff === 1 ? 'Bogey' : diff === 2 ? 'Double Bogey' : `+${diff}`;
}

/** Coins awarded for a hole result, Par or better — officially-scored
 *  rounds only (not practice). Albatross-or-better (incl. Condor) all pay
 *  the same top rate since anything past Albatross is vanishingly rare.
 *
 *  These were 2/4/8/10, set when the dearest thing in the shop was 3,000
 *  coins. A whole six-hole round paid about fifteen, which next to a 2,000
 *  loot box reads as nothing at all — playing well was worth less than
 *  opening the app. The scale is 15x that, so a clean round is a few hundred
 *  and a brilliant one is most of a Common box.
 *
 *  The top rate is also the cap the security rule enforces per award, so it
 *  can't be raised here alone — see isValidGolfHoleCoinAward. */
export function coinsForDiff(diff) {
  if (diff <= -3) return 150; // Albatross or better
  if (diff === -2) return 90; // Eagle
  if (diff === -1) return 45; // Birdie
  if (diff === 0) return 20;  // Par
  return 0;
}

/** The most one hole can ever pay. The rule bounds a single award by this,
 *  so the client and firestore.rules have to agree or a great hole would be
 *  silently refused. */
export const MAX_HOLE_COINS = 150;

/**
 * PLAY FOR FUN — a fresh random course, as many times as you like, paying the
 * same per-hole rate as a scored round until this much has been earned today.
 *
 * A cap is not a grudge, it is what makes the mode possible at all. Every
 * other faucet in the app is bounded by something you have to wait for: the
 * daily board is once a day, placements are once a period, a loot box costs
 * coins. For Fun is bounded by nothing — you can start another round the
 * moment one ends — so without a daily ceiling an evening of putting would
 * out-earn everything else in the game put together and make the rest of it
 * pointless to play.
 *
 * 5,000 is Word Hunt's number, deliberately. The two modes are the same idea
 * and a player should not have to learn two allowances; and being stingier
 * here than in the sibling game would be arbitrary rather than principled.
 * At these rates that is roughly fifteen to twenty-five good rounds a day,
 * which is far more golf than anybody plays in a sitting.
 *
 * The OFFICIAL daily and weekly rounds are exempt: each can only be played
 * once, so neither can be farmed, and the whole point of the daily is that it
 * is worth showing up for.
 */
export const GOLF_FUN_DAILY_COIN_CAP = 5000;

/** What a for-fun hole actually pays once today's allowance is taken into
 *  account: the hole's worth, trimmed by whatever is left. */
export function funCoinsForHole(diff, earnedToday = 0) {
  const left = Math.max(0, GOLF_FUN_DAILY_COIN_CAP - Math.max(0, earnedToday));
  return Math.min(coinsForDiff(diff), left);
}

/** 1 game unit ≈ 1 yard — straight-line tee→cup distance for the scorecard. */
export function holeYards(h) {
  return Math.round(Math.hypot(h.cup.x - h.tee.x, h.cup.y - h.tee.y));
}

/** Shift a YYYY-MM-DD date string by whole days (noon anchor avoids DST edges). */
export function shiftDate(ds, delta) {
  const d = new Date(`${ds}T12:00:00`);
  d.setDate(d.getDate() + delta);
  return d.toLocaleDateString('en-CA');
}

/**
 * A week key, moved by whole weeks.
 *
 * Weekly keys are the MONDAY of their week, so stepping a week is stepping
 * seven days — but only from a Monday. Built on shiftDate rather than on raw
 * date arithmetic so both share the midday anchor that stops a daylight-saving
 * hour from landing the result on the wrong calendar day, which is exactly the
 * bug a leaderboard that quietly shows the wrong week would be.
 */
export function shiftWeek(ws, delta) {
  return shiftDate(ws, delta * 7);
}

/** Celebration line for the round-complete screen. */
export function roundWord(rel) {
  if (rel <= -4) return 'Incredible!';
  if (rel === -3) return 'Amazing round!';
  if (rel === -2) return 'Great round!';
  if (rel === -1) return 'Solid round!';
  if (rel ===  0) return 'Even par!';
  if (rel ===  1) return 'Just over par';
  if (rel <=  3)  return 'Good effort!';
  return 'Keep at it!';
}
