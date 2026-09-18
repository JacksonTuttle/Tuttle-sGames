/**
 * useVersusWinReport — report "beat a real person" once per finished round.
 *
 * The `humanWins` challenge was bumped from exactly one place, the card
 * games' recordGameResult, so winning a Word Hunt room counted for nothing.
 * Winning a room is the most literal reading of that challenge there is.
 *
 * Two things make this a hook rather than four lines in the screen. WHO WON
 * is not known when the round ends - it is known once every entry has
 * arrived and the standings are final - so the report is tied to the reveal
 * being settled, not to the buzzer. And it must fire ONCE: a reveal re-renders
 * on every snapshot for as long as people sit reading it, and a bump per
 * render would finish the challenge on one round. `roundKey` is what makes a
 * round distinct (the reveal's endedAt, which changes every round).
 *
 * @param {object} p
 * @param {boolean} p.ready  the standings are final (not still tallying)
 * @param {*} p.roundKey     identifies this round; null while there isn't one
 * @param {boolean} p.won    did I beat a real person this round
 * @param {Function} p.report called once, with no arguments
 */
import { useEffect, useRef } from 'react';

export function useVersusWinReport({ ready, roundKey, won, report }) {
  const doneRef = useRef(null);
  useEffect(() => {
    if (!ready || roundKey == null) return;
    if (doneRef.current === roundKey) return;
    doneRef.current = roundKey;
    if (won) report();
  }, [ready, roundKey, won, report]);
}
