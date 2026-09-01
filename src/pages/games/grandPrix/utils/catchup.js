/**
 * catchup.js — how much speed a car gets back for being behind.
 *
 * Pulled out of physics.js because it is pure arithmetic that the rest of that
 * file only reads, and because it is the piece most often retuned: the two long
 * notes below are the record of what was measured, and they belong beside the
 * numbers rather than buried in a thousand-line engine.
 *
 * DELIBERATELY IMPORTS NOTHING. catchupOutrunsTheTow — the floor that says a
 * dropped car must not be slower than a drafting one — stays in physics.js
 * because DRAFT_BOOST does, and a module that imported it back would close a
 * cycle for one comparison.
 *
 * physics.js re-exports everything here, so nothing that imported from there
 * had to move.
 */

/**
 * ── THE CATCH-UP BOOST ──────────────────────────────────────────────────────
 *
 * Fall behind and the car gives some of it back: last +20%, third +15%, second
 * +8%, the leader nothing. Everybody is on one table — not an AI handicap; a
 * player who drops to last gets the same 20% an AI would.
 *
 * ── WHY THESE NUMBERS AND NOT THE ORIGINAL 10/5/3 ───────────────────────────
 *
 * Reported as: "when first and second are fighting for first they keep getting
 * slipstream off one another and people in 3rd/4th do not have a chance."
 *
 * The mechanism in that sentence is backwards, and measuring it found the real
 * one: in a tight pack the BACK cars get far more tow than the front — over 24
 * races P3/P4 spent 98% of their racing time drafting against P1's 69%, because
 * they have somebody ahead and the leader does not.
 *
 * The case that matches the report is a car that has dropped OUT of tow range.
 * Past DRAFT_RANGE (32 units) a car gets nothing but this table. Benched with
 * the front pair nose-to-tail and the back pair 60+ units adrift, 24 tracks:
 *
 *     last 10%, 3rd 5%, 2nd 3%    the back two won  2 of 24
 *     last 15%, 3rd 10%, 2nd 5%                     6 of 24
 *     last 20%, 3rd 15%, 2nd 8%                     7 of 24   ← shipped
 *
 * Seven in twenty-four is a chance, not a certainty, which is the aim. In the
 * tight-pack bench the winners stay mixed (9/6/9 by grid slot) and the finish
 * spread tightens from 3.51s to 2.97s, so leading still means something.
 *
 * THE FLOOR THAT MAKES IT WORK: CATCHUP_LAST_BOOST is deliberately >=
 * DRAFT_BOOST. A dropped car races cars who are drafting, so a last-place boost
 * SMALLER than the tow can never close the gap, so it never re-enters tow range
 * either — a one-way door, and exactly what 10% against a 15% tow was.
 *
 * ── WHY LAST PLACE BEATS THIRD PLACE WHEN A CAR IS BOTH ─────────────────────
 *
 * Grand Prix runs up to four cars, so in a full field the four places map
 * straight onto the table. In a three-car race the last car is ALSO third, and
 * in a two-car race the last car is also second. It takes the LAST-place value
 * both times, because "last" is the more specific description of where it is
 * and because the alternative is a duel where the trailing car gets 3% — which
 * is not enough to be worth having and would make the feature look broken in
 * the smallest race, the one two people are most likely to run.
 *
 * A SOLO CAR GETS NOTHING, which is the edge case worth stating: one car is
 * simultaneously first and last, and reading it as "last" would hand a
 * permanent 10% to anybody practising alone. The guard is on the count, not on
 * the place.
 */
export const CATCHUP_LAST_BOOST = 0.20;
export const CATCHUP_BOOST_BY_PLACE = { 2: 0.08, 3: 0.15 };


/**
 * The boost for a car in `place` (1-indexed) of `racing` cars still going.
 * Exported so the walkthrough quotes the same numbers the race runs on rather
 * than a second copy of them typed into a sentence.
 */
export function catchupBoostFor(place, racing) {
  if (racing < 2) return 0;
  if (place >= racing) return CATCHUP_LAST_BOOST;
  return CATCHUP_BOOST_BY_PLACE[place] || 0;
}

/**
 * ── THE GAP-SCALED VERSION THAT MEASURED BACKWARDS ──────────────────────────
 *
 * Recorded because it is the obvious next idea and it is wrong, and the next
 * person to have it should be able to read this instead of spending an evening
 * on it.
 *
 * The proposal: pay the table above as a CEILING rather than a flat amount,
 * ramping in with the gap to the leader — nothing at all while you are within
 * a car length or two (you already have the slipstream for that), the full
 * value once you are genuinely out of it. It sounds strictly better. It reads
 * as "rescue a bad lap without taxing being in front".
 *
 * It does the opposite, and the reason is obvious in hindsight: a boost that
 * GROWS with the gap is a rubber band, and a flat one is not. Pull away under
 * the flat table and the deficit compounds, because the car behind gets the
 * same 10% whether it is 5 units back or 500. Pull away under the ramp and the
 * field's help increases the further you go — so the harder you drive, the
 * harder the game pulls you back.
 *
 * Measured, 472 races, the Verstappen level in every grid slot in turn:
 *
 *     no boost at all      296 wins / 472    field finishes 1.10s apart
 *     flat table (shipped) 227 wins          0.96s apart
 *     gap-scaled ramp      160 wins          0.90s apart
 *
 * The ramp is simply MORE rubber band on both axes. If it is ever wanted, want
 * it for that reason and not for the one above.
 */
