/**
 * dayAnswers.test.jsx — what a daily board was worth, and the day it may be
 * said.
 *
 * ── THE REQUEST ─────────────────────────────────────────────────────────────
 *
 * "Can you add something so after you finish the day's Word Hunt you can see
 * the max possible score? And the longest word? Only once the day has passed
 * you are able to see this."
 *
 * The second sentence is the feature, not a footnote. A daily board is the
 * same grid for everybody all day, which is exactly why bestWord.js has been
 * Fun-and-Friends-only since it was written: its answers shown to the first
 * person who finishes are handed to everybody who plays after them. A board
 * whose day is over cannot be spoiled, so that is when it may be shown — and
 * the half of these cases that matters is the one that proves TODAY still
 * cannot be.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { renderHook, waitFor } from '@testing-library/react';

const h = vi.hoisted(() => ({ nonce: '', nonceCalls: [] }));

vi.mock('../../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));
vi.mock('../../../utils/daily/dailyWordHunt', async (io) => ({
  ...(await io()),
  fetchBoardNonce: async (d) => { h.nonceCalls.push(d); return h.nonce; },
}));

const { useDayAnswers } = await import('../../../pages/games/wordHunt/utils/useDayAnswers');
const { default: DayAnswers } = await import('../../../pages/games/wordHunt/components/DayAnswers');
const { boardStats, longestWord } = await import('../../../pages/games/wordHunt/utils/bestWord');
const { getDailyBoard } = await import('../../../pages/games/wordHunt/utils/gameLogic');

/** Enough of a dictionary to make a real board worth something. */
const DICT = new Set(['cat', 'cats', 'act', 'acts', 'cast', 'scat', 'tacs', 'at', 'ta']);
/**
 * C A over T S — a 2x2 block, so all four tiles are mutually adjacent and
 * every arrangement of them is traceable. Laid out in a row instead, C and T
 * are two apart and most of the words below are not on the board at all,
 * which makes the totals a test of the fixture rather than of the code.
 */
const BOARD = [
  'C', 'A', 'X', 'X',
  'T', 'S', 'X', 'X',
  'X', 'X', 'X', 'X',
  'X', 'X', 'X', 'X',
];

const TODAY = '2026-10-12';
const YESTERDAY = '2026-10-11';

beforeEach(() => { h.nonce = ''; h.nonceCalls = []; });

describe('the gate', () => {
  it('ANSWERS NOTHING FOR TODAY, however the screen asks', async () => {
    /**
     * The whole point. A board still being played must not be given away —
     * and the refusal is in the DATA, not only in the markup, so a future
     * card that forgot to check cannot leak the day either.
     *
     * Sabotage: drop `date === today` from the hook and this fails.
     */
    const { result } = renderHook(() => useDayAnswers({
      active: true, date: TODAY, today: TODAY, dict: DICT,
    }));
    await act(async () => {});
    expect(result.current, "today's board was handed over").toBeNull();
    expect(h.nonceCalls, 'it went looking for a board it must not show').toEqual([]);
  });

  it('ANSWERS FOR A DAY THAT IS OVER', async () => {
    const { result } = renderHook(() => useDayAnswers({
      active: true, date: YESTERDAY, today: TODAY, dict: DICT,
    }));
    await waitFor(() => expect(result.current).toBeTruthy());
    expect(result.current.date).toBe(YESTERDAY);
    expect(result.current.board, 'the board was not rebuilt').toHaveLength(16);
    expect(result.current.stats).toBeTruthy();
  });

  it('says nothing while the screen is not open, or with no dictionary', async () => {
    // The walk is the only expensive thing here; it must not run for a screen
    // nobody is looking at, and it cannot run at all without the words.
    const a = renderHook(() => useDayAnswers({ active: false, date: YESTERDAY, today: TODAY, dict: DICT }));
    const b = renderHook(() => useDayAnswers({ active: true, date: YESTERDAY, today: TODAY, dict: null }));
    await act(async () => {});
    expect(a.result.current).toBeNull();
    expect(b.result.current).toBeNull();
    expect(h.nonceCalls).toEqual([]);
  });

  it('NEVER SHOWS THE PREVIOUS DAY WHILE PAGING, which would be a wrong board', async () => {
    /**
     * The answer is tagged with the date it was computed for. Without that,
     * stepping from one past day to another draws the day you just left under
     * the date you just moved to — two frames of a board that is not the one
     * on screen, which is worse than a blank.
     */
    const { result, rerender } = renderHook(
      ({ date }) => useDayAnswers({ active: true, date, today: TODAY, dict: DICT }),
      { initialProps: { date: YESTERDAY } },
    );
    await waitFor(() => expect(result.current?.date).toBe(YESTERDAY));
    rerender({ date: '2026-10-10' });
    expect(result.current, 'yesterday was shown under the day before it').toBeNull();
    await waitFor(() => expect(result.current?.date).toBe('2026-10-10'));
  });

  it('REBUILDS AN ADMIN-RESET DAY FROM ITS OWN NONCE, not the default grid', async () => {
    // A reset salts the seed for that date, so without the nonce this would
    // show a grid nobody ever played. Pinned against the real builder.
    h.nonce = 'reset7';
    const { result } = renderHook(() => useDayAnswers({
      active: true, date: YESTERDAY, today: TODAY, dict: DICT,
    }));
    await waitFor(() => expect(result.current).toBeTruthy());
    expect(result.current.board).toEqual(getDailyBoard(YESTERDAY, 'reset7'));
    expect(result.current.board, 'the default board was shown for a reset day')
      .not.toEqual(getDailyBoard(YESTERDAY, ''));
  });
});

describe('what the board was worth', () => {
  it('SUMS EVERY DISTINCT WORD, not every path to one', () => {
    /**
     * A word the grid can trace two ways is still one word: the game refuses
     * a word it has already taken. Counting paths would print a target nobody
     * could ever reach, which is worse than printing none.
     *
     * Sabotage: drop the Set in boardStats and this fails — CAT/ACT and the
     * rest are reachable more ways than once on this grid.
     */
    const stats = boardStats(BOARD, DICT);
    // CAT 100, ACT 100, and CATS/ACTS/CAST/SCAT/TACS at 200 each. The
    // two-letter entries are under MIN_WORD_LEN and must not count.
    expect(stats.wordCount).toBe(7);
    expect(stats.maxScore).toBe(1200);
    expect(stats.longest.word).toBe('ACTS');   // four letters, first alphabetically
  });

  it('agrees with longestWord, because it is the same walk', () => {
    // longestWord reads this now. Two walks could disagree about a board;
    // one cannot.
    expect(longestWord(BOARD, DICT)).toEqual(boardStats(BOARD, DICT).longest);
  });

  it('survives a board with nothing on it', () => {
    const stats = boardStats(['Q', 'Z', 'X', 'J', 'Q', 'Z', 'X', 'J', 'Q', 'Z', 'X', 'J', 'Q', 'Z', 'X', 'J'], DICT);
    expect(stats.longest).toBeNull();
    expect(stats.maxScore).toBe(0);
    expect(boardStats(null, DICT)).toBeNull();
    expect(boardStats(BOARD, new Set())).toBeNull();
  });
});

describe('the card', () => {
  const stats = { longest: { word: 'ACTS', path: [0, 1, 2, 3], points: 200 }, maxScore: 1000, wordCount: 6 };

  it('GIVES THE NUMBER ITS SCALE, so a good round does not read as a failure', () => {
    /**
     * Real boards run from about 4,600 points to over 110,000, against daily
     * scores in the low thousands. Printed bare, the number is a target
     * everybody missed; printed with how many words it is spread across and
     * what the day actually produced, it is a fact about the board.
     *
     * A NUMBER, NOT A PERCENTAGE. The first version said "the day's best took
     * 25%", which is what the arithmetic gives and a horrible thing to show
     * somebody who had a good round.
     */
    render(<DayAnswers board={BOARD} stats={stats} topScore={250} />);
    expect(screen.getByText('1,000')).toBeTruthy();
    expect(screen.getByText(/6 of them/)).toBeTruthy();
    expect(screen.getByText(/day.s best score was 250/)).toBeTruthy();
    expect(screen.queryByText(/%/), 'the board was graded as a percentage').toBeNull();
  });

  it('SHOWS THE LONGEST WORD TRACED ON THE BOARD', () => {
    const { container } = render(<DayAnswers board={BOARD} stats={stats} topScore={0} />);
    expect(screen.getByText(/ACTS/)).toBeTruthy();
    expect(container.querySelector('.wh-path-svg polyline'), 'no trace was drawn').toBeTruthy();
    expect(container.querySelectorAll('.wh-tile.selected')).toHaveLength(4);
  });

  it('says who found it, and says so when nobody did', () => {
    // The thing people ask next, off the leaderboard's own entries.
    render(<DayAnswers board={BOARD} stats={stats} topScore={0} foundBy={['Jackson']} />);
    expect(screen.getByText(/Found by Jackson/)).toBeTruthy();
  });

  it('LEAVES THE COMPARISON OUT WHEN NOBODY PLAYED THAT DAY', () => {
    render(<DayAnswers board={BOARD} stats={stats} topScore={0} />);
    expect(screen.queryByText(/day.s best/), 'a day nobody played claimed a best score').toBeNull();
  });

  it('renders nothing at all without stats, a board, or a word on it', () => {
    const { container: a } = render(<DayAnswers board={BOARD} stats={null} />);
    const { container: b } = render(<DayAnswers board={null} stats={stats} />);
    const { container: c } = render(
      <DayAnswers board={BOARD} stats={{ longest: null, maxScore: 0, wordCount: 0 }} />);
    expect(a.textContent).toBe('');
    expect(b.textContent).toBe('');
    // A dictionary that failed to load looks exactly like an empty board, and
    // a card claiming it was worth nothing is worse than no card.
    expect(c.textContent).toBe('');
  });
});
