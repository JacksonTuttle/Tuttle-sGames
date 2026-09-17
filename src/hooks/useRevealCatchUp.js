/**
 * useRevealCatchUp — the step a phone SHOWS trails the room's and catches up
 * one step at a time, so a step that arrived folded into a later snapshot is
 * still drawn.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "It will show for some people at times, some other times show for everyone,
 * other times show for no one" - the Word Hunt room's cycling through the
 * words everyone got. The room's step is the truth and the host writes it
 * (wordHuntRevealSync), but every phone rendered that step DIRECTLY, whatever
 * the latest snapshot said, and Firestore delivers the latest state, not
 * every state. A phone whose connection hiccupped, or that was in the
 * background through "waiting for everyone else", received steps 1, 2 and 3
 * as one snapshot and never drew the two shared words in between. A phone
 * still tallying when the host started built its list late and jumped to
 * wherever the room had got to. Shared steps are 1.4 seconds each, so a
 * two-second stall was a word that phone never saw - and which phones
 * stalled was luck, which is why it looked random.
 *
 * ── WHAT THIS DOES ──────────────────────────────────────────────────────────
 *
 * Returns the index to render. It advances toward `target` (the room's step,
 * already clamped to this phone's list) one step at a time: with no delay
 * when one behind, which is the ordinary cadence, and holding each missed
 * step for `dwellMs` when further behind, so a missed word is a word seen
 * late rather than never. It never runs ahead of the room, and it starts from
 * the first step again for each new reveal - `revealKey` is the reveal's
 * endedAt, which changes every round. Phones may drift a second apart while
 * one catches up; nobody misses a word, which is the thing that was asked.
 *
 * @param {object} p
 * @param {boolean} p.active     the reveal is on screen and has steps
 * @param {*}       p.revealKey  identifies this reveal (endedAt)
 * @param {number}  p.target     the room's step, clamped to this phone's list
 * @param {number}  p.dwellMs    how long to hold each missed step
 */
import { useEffect, useState } from 'react';

export function useRevealCatchUp({ active, revealKey, target, dwellMs }) {
  const [shown, setShown] = useState({ key: null, idx: 0 });
  const key = revealKey ?? null;
  const shownIdx = shown.key === key ? Math.min(shown.idx, target) : 0;
  useEffect(() => {
    if (!active || shownIdx >= target) return undefined;
    const dwell = target - shownIdx >= 2 ? dwellMs : 0;
    const next = shownIdx + 1;
    const t = setTimeout(() => setShown({ key, idx: next }), dwell);
    return () => clearTimeout(t);
  }, [active, key, target, shownIdx, dwellMs]);
  return shownIdx;
}
