import { useEffect, useMemo } from 'react';
import { lateRevealUids } from '../pages/games/wordHunt/utils/wordHuntRoom';
import { adoptRevealEntries } from '../pages/games/wordHunt/utils/wordHuntRoomStore';

/**
 * useLateRevealEntries — a straggler's words still make it into the reveal.
 *
 * ── THE RACE THIS CLOSES ────────────────────────────────────────────────────
 *
 * The host opens the reveal SUBMIT_GRACE_MS after its own buzzer, naming the
 * entries it has by then. A phone that finished later writes its entry into a
 * reveal that was named without it, so the host adopts it — but only while the
 * reveal is still on step 0.
 *
 * WHETHER IT GOT THE CHANCE WAS A COIN TOSS. That phone sends two writes at
 * almost the same moment: its entry, and its `revealSeen`. revealSeen is what
 * lifts the hold on step 0. If revealSeen landed first the host advanced, and
 * the entry arriving a beat later was never adopted; if the entry landed
 * first, everything worked.
 *
 * Reported as "on one person's screen it will go through them and on another
 * it will say tallying with words, but then it will jump to the end only
 * showing as if that person played by themselves and not with another person."
 * That is what losing the toss looks like from the straggler's chair: the
 * reveal is built from the host's entry alone, so the host appears to have
 * played solo and to have won it, and the straggler's words are nowhere — not
 * in the steps, not in the shared-word attributions, not on the winner card.
 *
 * The uids are returned as well as adopted, because the host's step timer has
 * to hold step 0 while any of them are outstanding (revealHold takes them).
 * Holding is what turns the toss into an ordering: the adopt cannot be raced
 * past, and the same REVEAL_HOLD_MS bound means a write that never lands
 * cannot hang the room either.
 *
 * Only the host writes. Every other phone just reads the result, as with
 * every other field in this reveal.
 */
export function useLateRevealEntries({ isHost, phase, revealStep, revealUids, roundEntries, code }) {
  const lateUids = useMemo(
    () => (phase === 'reveal' ? lateRevealUids(roundEntries, revealUids) : []),
    [phase, roundEntries, revealUids],
  );

  useEffect(() => {
    if (!isHost || phase !== 'reveal' || !code) return;
    // Past step 0 the list is fixed: growing it then would move every phone's
    // counter under it, which is the "skip to the end and then go back through
    // the words" fault the room-held step counter exists to prevent.
    if ((revealStep ?? 0) !== 0) return;
    if (lateUids.length) adoptRevealEntries(code, [...(revealUids || []), ...lateUids]);
  }, [isHost, phase, revealStep, revealUids, lateUids, code]);

  return lateUids;
}
