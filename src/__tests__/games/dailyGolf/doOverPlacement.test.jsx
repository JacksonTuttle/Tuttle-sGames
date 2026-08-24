/**
 * doOverPlacement.test.jsx — the Golf Do-Over is where somebody would look.
 *
 * REPORTED TWICE, the second time with the words that name the bug: "I'm not
 * able to retry — when I go to the game, I don't see an option to play again",
 * then "I found it under view my score, you would think it would be right here
 * where the play [button is]".
 *
 * It was only on the score screen. Somebody who has BOUGHT a Do-Over opens the
 * daily to spend it, and the screen with every button about today's round did
 * not mention that it existed.
 *
 * The rule these tests hold is not "put the button on the menu" — it is that
 * the button is on the screen you land on, ONLY when there is one to spend,
 * and that pressing it asks before spending. The menu deliberately does not
 * carry Practice or Play for Fun, and this must not become the excuse to put
 * them back: a Do-Over is today's round, not an alternative to it.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act, fireEvent } from '@testing-library/react';

const h = vi.hoisted(() => ({
  todayScore: null,
  retry: { inventory: [], lastGolfRetryDate: null },
  spent: [],
}));

vi.mock('../../../pages/games/dailyGolf/DailyGolfScene', () => ({
  default: () => <div data-testid="scene" />,
}));
vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }));
vi.mock('../../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me', email: 'me@x.com' } },
}));
vi.mock('../../../utils/social/friends', () => ({
  setActiveGame: vi.fn(), clearActiveGame: vi.fn(),
  listenFriendUids: (u, cb) => { cb([]); return () => {}; },
  listenOutgoingRequests: (u, cb) => { cb([]); return () => {}; },
}));
vi.mock('../../../utils/economy/shop', async (io) => ({
  ...(await io()),
  fetchEquipped: async () => ({}),
  fetchRetryState: async () => h.retry,
  spendRetryToken: async (uid, item, date) => { h.spent.push({ uid, item, date }); },
}));
vi.mock('../../../utils/daily/challengeHooks', async (io) => ({
  ...(await io()), reportGolfHole: vi.fn(), reportGolfRound: vi.fn(), reportFunGolfHole: vi.fn(),
}));
vi.mock('../../../hooks/useMyPhotoURL', () => ({ useMyPhotoURL: () => [null] }));
vi.mock('../../../utils/golf/dailyGolf', async (io) => {
  const real = await io();
  return {
    ...real,
    fetchTodayScore: async () => h.todayScore,
    fetchCourseOverride: async () => null,
    settleDailyPlacements: async () => null,
    settleGolfHoleCoins: vi.fn(),
    fetchGolfFunEarnedToday: async () => 0,
    listenDailyLeaderboard: (d, cb) => { cb([]); return () => {}; },
  };
});

const { default: Golf } = await import('../../../pages/games/dailyGolf/DailyGolfGame');
const { todayDateStr } = await import('../../../utils/golf/dailyGolf');

const played = () => ({
  date: todayDateStr(), uid: 'me', name: 'Me', photoURL: null,
  totalStrokes: 21, totalPar: 18, scoreToPar: 3, holeStrokes: [4, 4, 4, 5, 4],
});

const draw = async () => {
  const out = render(<Golf />);
  await act(async () => {});
  return out;
};

const buttons = (c) => [...c.querySelectorAll('button')].map(b => b.textContent.trim());
const find = (c, re) => [...c.querySelectorAll('button')].find(b => re.test(b.textContent));

beforeEach(() => {
  h.todayScore = null;
  h.retry = { inventory: [], lastGolfRetryDate: null };
  h.spent = [];
});

describe('finding the Do-Over after playing', () => {
  it('OFFERS IT ON THE SCREEN YOU LAND ON', async () => {
    h.todayScore = played();
    h.retry = { inventory: ['retry_daily_golf'], lastGolfRetryDate: null };
    const { container } = await draw();
    // Pinned to the MENU specifically — opening the game lands here, with
    // "View Your Score" where Play would be. Without these two the test would
    // pass just as happily on the score screen, which is where the button
    // already was and where nobody found it.
    expect(container.textContent, 'this is not the menu').toMatch(/Today's Course/);
    expect(container.textContent, 'this is the score screen, not the menu')
      .not.toMatch(/You played today/);
    expect(buttons(container).join(' | ')).toMatch(/View Your Score/);
    expect(container.textContent, 'the menu still says nothing about the Do-Over')
      .toMatch(/Do-Over/);
  });

  it('is still on the score screen too, for anybody used to finding it there', async () => {
    h.todayScore = played();
    h.retry = { inventory: ['retry_daily_golf'], lastGolfRetryDate: null };
    const { container } = await draw();
    await act(async () => { fireEvent.click(find(container, /View Your Score/)); });
    expect(container.textContent, 'the score screen lost its Do-Over').toMatch(/Do-Over/);
    expect(container.textContent).toMatch(/You played today/);
  });

  it('does not offer one nobody owns', async () => {
    h.todayScore = played();
    const { container } = await draw();
    expect(container.textContent, 'a Do-Over was offered to somebody without one')
      .not.toMatch(/Do-Over/);
  });

  it('DOES NOT OFFER ONE ALREADY SPENT TODAY', async () => {
    // The token is one per day, and the screen has to say so by not asking.
    h.todayScore = played();
    h.retry = { inventory: ['retry_daily_golf'], lastGolfRetryDate: todayDateStr() };
    const { container } = await draw();
    expect(container.textContent).not.toMatch(/Do-Over/);
  });

  it('does not offer one before today\'s round has been played', async () => {
    // Nothing to redo yet — the primary button is still Play.
    h.retry = { inventory: ['retry_daily_golf'], lastGolfRetryDate: null };
    const { container } = await draw();
    expect(container.textContent, 'offered a Do-Over to somebody who has not played')
      .not.toMatch(/Do-Over/);
    expect(buttons(container).join(' ')).toMatch(/Play Today's Course/);
  });
});

describe('spending it from there', () => {
  it('ASKS FIRST — the confirm has to exist on this screen too', async () => {
    // The modal lived inside the score screen's own tree, so a button on the
    // menu would have set the state and shown nothing at all.
    h.todayScore = played();
    h.retry = { inventory: ['retry_daily_golf'], lastGolfRetryDate: null };
    const { container } = await draw();
    await act(async () => { fireEvent.click(find(container, /Do-Over/)); });
    expect(document.body.textContent, 'pressing it did nothing visible')
      .toMatch(/replaces today's score/i);
    expect(h.spent, 'it spent the token without asking').toHaveLength(0);
  });

  it('SPENDS THE TOKEN AND STARTS THE ROUND once confirmed', async () => {
    h.todayScore = played();
    h.retry = { inventory: ['retry_daily_golf'], lastGolfRetryDate: null };
    const { container } = await draw();
    await act(async () => { fireEvent.click(find(container, /Do-Over/)); });
    const go = [...document.querySelectorAll('button')].find(b => /Retry Today/.test(b.textContent));
    expect(go, 'no way to go through with it').toBeTruthy();
    await act(async () => { fireEvent.click(go); });
    expect(h.spent, 'the token was not spent').toHaveLength(1);
    expect(h.spent[0]).toMatchObject({ uid: 'me', item: 'retry_daily_golf' });
    expect(container.querySelector('[data-testid="scene"]'),
      'the round did not start').toBeTruthy();
  });
});

describe('what the menu still refuses to carry', () => {
  it('KEEPS PRACTICE AND PLAY FOR FUN OFF IT', async () => {
    // Both were taken off this screen on purpose: they are unlimited
    // alternatives, and stacking them under the one attempt that counts
    // buried it. Adding the Do-Over must not become the excuse to bring them
    // back — a Do-Over IS today's round, which is why it belongs and they
    // don't.
    h.todayScore = played();
    h.retry = { inventory: ['retry_daily_golf'], lastGolfRetryDate: null };
    const { container } = await draw();
    const labels = buttons(container).join(' | ');
    expect(labels, 'Practice Round is back on the menu').not.toMatch(/Practice Round/);
    expect(labels, 'Play for Fun is back on the menu').not.toMatch(/Play for Fun/);
  });
});
