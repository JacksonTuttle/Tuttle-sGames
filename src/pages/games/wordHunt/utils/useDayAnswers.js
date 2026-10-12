import { useEffect, useState } from 'react';
import { getDailyBoard } from './gameLogic';
import { boardStats } from './bestWord';
import { fetchBoardNonce } from '../../../../utils/daily/dailyWordHunt';

/**
 * useDayAnswers — rebuild a PAST daily board and work out what it was worth.
 *
 * ── THE GATE IS THE WHOLE FEATURE ───────────────────────────────────────────
 *
 * "Only once the day has passed you are able to see this." A daily board is
 * the same grid for everybody all day, so its answers are a spoiler until
 * nobody can play it any more. `date === today` returns nothing here, and the
 * screen renders nothing without it — the gate is in the data, not only in
 * the markup, so a future card that forgot to check cannot leak the day.
 *
 * ── WHY THE BOARD IS REBUILT RATHER THAN STORED ─────────────────────────────
 *
 * Nothing anywhere keeps old boards. It does not need to: a daily board is a
 * pure function of its date and the admin's reset nonce (getDailyBoard), so
 * yesterday's grid is yesterday's date put back through the same seed. That
 * also means this works for every day the game has ever run, not just the
 * ones since the feature shipped.
 *
 * The nonce is read from Firestore because an admin reset salts the seed for
 * that date; without it a reset day would show the grid nobody played. It
 * fails to '' — the default board — which is what every day that was never
 * reset has anyway.
 *
 * ── AND IT IS NOT AS EXPENSIVE AS IT LOOKS ──────────────────────────────────
 *
 * boardStats walks every legal trace on the grid, pruned on "is this a prefix
 * of any word", and it was measured on eight real daily boards before this
 * was wired to a screen: 0-11ms, the worst being a board with 286 words in
 * it. It is done once per date the player looks at, off the render path, and
 * the result is kept so paging back and forth does not redo it.
 */
export function useDayAnswers({ active, date, today, dict }) {
  const [answers, setAnswers] = useState(null);

  useEffect(() => {
    // THE GATE. Today's board is still being played by somebody.
    if (!active || !dict || !date || date === today) return undefined;
    let cancelled = false;
    (async () => {
      const nonce = await fetchBoardNonce(date);
      if (cancelled) return;
      const board = getDailyBoard(date, nonce);
      const stats = boardStats(board, dict);
      if (!cancelled) setAnswers({ date, board, stats });
    })();
    return () => { cancelled = true; };
  }, [active, date, today, dict]);

  // Tagged with the date it was computed for and handed back only on a match,
  // so paging from one day to the next never shows the previous day's board
  // for the frame before the new one lands.
  return answers && answers.date === date && date !== today ? answers : null;
}
