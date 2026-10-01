/**
 * useSessionWins — the host banks "who won this round" once, on the room.
 *
 * "I think it would be cool if it showed a record of how many they have won
 * during that session of word hunt."
 *
 * A room plays rounds back to back and keeps NOTHING between them: a round's
 * entries are deleted when the next one starts, so by round nine there is no
 * trace of who won rounds one to eight. The tally therefore has to be
 * accumulated as it goes, and it lives on the room document because that is
 * the only thing in this mode that outlives a round.
 *
 * ── PAST STEP 0 ON PURPOSE ──────────────────────────────────────────────────
 *
 * Step 0 of the reveal is where a late entry is still adopted, and a late
 * entry can change who won — that is the whole of the "it shows the host won a
 * round they lost" bug this mode already had. Banking at the moment the reveal
 * OPENS would therefore sometimes store the wrong name for ever.
 *
 * ── AND AT THE END OF A ROUND, NOT THE START OF THE NEXT ────────────────────
 *
 * Writing it in nextRound would be simpler and would mean every final table
 * showed a tally one round behind the round it was sitting under — the player
 * watches themselves win and the number does not move. That reads as broken.
 *
 * ── WHY IT IS SAFE TO RUN FROM AN EFFECT ON A LIVE ROOM ─────────────────────
 *
 * It fires again on every snapshot, and all but the first are no-ops: the
 * watermark in tallyWins refuses a round it has already counted. Without it a
 * single round would be counted once per snapshot and a three-round session
 * would read as thirty.
 *
 * Lifted out of WordHuntFriendsGame because that file was one line under its
 * size ceiling and this took it over — the same move FinalTable made.
 */
import { useEffect } from 'react';
import { tallyWins, roundWinners } from '../pages/games/wordHunt/utils/wordHuntRoom';
import { recordRoundWins } from '../pages/games/wordHunt/utils/wordHuntRoomStore';

export function useSessionWins({ isHost, room, table, code }) {
  const phase = room?.phase;
  const step = room?.revealStep ?? 0;
  const wins = room?.wins;
  const winsThrough = room?.winsThrough;
  const round = room?.round;
  useEffect(() => {
    if (!isHost || phase !== 'reveal' || !code) return;
    if (step === 0) return;
    const next = tallyWins(wins, roundWinners(table).uids, round, winsThrough);
    if (next) recordRoundWins(code, next.wins, next.winsThrough);
  }, [isHost, phase, step, wins, winsThrough, round, table, code]);
}
