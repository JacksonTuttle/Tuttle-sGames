/**
 * restart.js — what pressing R in the Daily Racer does, decided in one place.
 *
 * "Make it like a restart. It will count as an attempt if they haven't done
 * an official run yet." The rules of practice: three attempts before the
 * official run, unlimited after, and an attempt is counted when a run ends
 * (finish or crash - see DailyRacerGame). A restart abandons a run before it
 * ends, so without this it would have been a free fourth, fifth, sixth
 * attempt at the warm-up the cap exists to limit. So:
 *
 *   - mid-run, before the official run: the abandoned run counts, and the
 *     restart is allowed only if an attempt is left after it - during the
 *     third practice run R does nothing, because a fourth is not yours;
 *   - mid-run, after the official run: practice is unlimited, nothing counts;
 *   - on the finish or crash screen: the run already counted, so this is Run
 *     Again with a key, under Run Again's rule;
 *   - an official run never restarts. Backing out of one is a DNF with a
 *     confirm, and a key must not be a quieter way to the same place.
 *
 * Pure, so every branch is a case in practiceRestart.test.js.
 */
export const PRACTICE_CAP = 3;

/** @returns {{ ok: boolean, counts: boolean }} whether to restart, and whether
 *  the abandoned run uses up a practice attempt first. */
export function practiceRestart({ isPractice, runPhase, todayTime, practiceCount, cap = PRACTICE_CAP }) {
  if (!isPractice) return { ok: false, counts: false };
  const official = todayTime != null;
  const used = Number(practiceCount) || 0;
  const over = runPhase === 'finished' || runPhase === 'crashed';
  if (over) return { ok: official || used < cap, counts: false };
  if (official) return { ok: true, counts: false };
  return { ok: used + 1 < cap, counts: used + 1 < cap };
}
