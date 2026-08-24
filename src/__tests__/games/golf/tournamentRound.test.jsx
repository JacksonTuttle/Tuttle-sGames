/**
 * tournamentRound.test.jsx — what pressing Play on the hub actually opens.
 *
 * IT OPENED A SECOND HUB. WeeklyGolfGame boots onto a menu — play, view the
 * board, read the eighteen holes — and that menu is right for the weekly
 * course, where it is the only place those things live. In a tournament they
 * all live one screen back: the hub names the round, holds every board with
 * the cut drawn on it, and its Play button already carries the attempts left.
 *
 * So pressing "Play Round 1" landed the player on "Play Round 1", above a
 * board wearing Weekly Golf's chrome — week arrows and "resets Monday midnight
 * CT" over tournament scores. Two screens deep in a tournament, being shown
 * the weekly game.
 *
 * Every test here goes through the hub and clicks the real button, because the
 * bug was never in a function — both screens were correct on their own. It was
 * in what one of them opened.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act, fireEvent } from '@testing-library/react';

const h = vi.hoisted(() => ({
  rounds: { 1: [], 2: [], 3: [] }, prev: { 1: [], 2: [], 3: [] },
  card: null, cardRound: 1, today: '2026-08-21', navigated: [],
  forfeits: [], forfeitFails: false,
}));

const T0 = await import('../../../utils/golf/golfTournament');

// jsdom has no WebGL. Everything else on the playing screen — the header, the
// scorecard, the quit modal, every callback — is ordinary React and runs.
vi.mock('../../../pages/games/dailyGolf/DailyGolfScene', () => ({
  default: () => <div data-testid="scene" />,
}));
vi.mock('react-router-dom', () => ({
  useNavigate: () => (to) => { h.navigated.push(to); },
}));
vi.mock('../../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me', email: 'me@x.com' } },
}));
vi.mock('../../../utils/social/guest', async (io) => ({ ...(await io()), isGuest: () => false }));
vi.mock('../../../utils/social/friends', () => ({
  setActiveGame: vi.fn(), clearActiveGame: vi.fn(),
  listenFriendUids: (uid, cb) => { cb([]); return () => {}; },
  listenOutgoingRequests: (uid, cb) => { cb([]); return () => {}; },
}));
vi.mock('../../../utils/economy/shop', async (io) => ({
  ...(await io()), fetchEquipped: async () => ({}),
}));
vi.mock('../../../utils/daily/challengeHooks', () => ({
  reportGolfHole: vi.fn(), reportGolfRound: vi.fn(),
}));
vi.mock('../../../hooks/useMyPhotoURL', () => ({ useMyPhotoURL: () => [null] }));
// Real course generation and real scoring — only the network is stubbed, so
// the weekly menu below is the real weekly menu.
vi.mock('../../../utils/golf/dailyGolf', async (io) => ({
  ...(await io()),
  fetchWeeklyBest: async () => null,
  fetchWeeklyCourseOverride: async () => null,
  settleWeeklyPlacements: async () => null,
  settleGolfHoleCoins: vi.fn(),
  submitWeeklyGolfScore: async () => {},
  listenWeeklyLeaderboard: (w, cb) => { cb([]); return () => {}; },
}));
vi.mock('../../../utils/golf/golfTournamentStore', async (io) => ({
  ...(await io()),
  fetchRound: async (id, r) => (id === T0.tournamentIdFor(h.today)
    ? (h.rounds[r] || []) : (h.prev?.[r] || [])),
  fetchMyCard: async (id, r) => (r === h.cardRound ? h.card : null),
  listenRound: (id, r, cb) => { cb(h.rounds[r] || []); return () => {}; },
  postRound: async () => ({ attempts: 1, best: 60, improved: true }),
  forfeitAttempt: async (args) => {
    if (h.forfeitFails) throw new Error('offline');
    h.forfeits.push(args);
    return (Number(h.card?.attempts) || 0) + 1;
  },
  todayStr: () => h.today,
}));

const { default: Hub } = await import('../../../pages/games/dailyGolf/GolfTournamentGame');
const T = await import('../../../utils/golf/golfTournament');

/** Exactly what postRound writes. */
const card = (uid, name, totalStrokes, postedAt = 0, attempts = 1) => ({
  tournament: T.tournamentIdFor(h.today), round: 1, uid, name,
  holeStrokes: [], totalStrokes, totalPar: 54,
  scoreToPar: totalStrokes - 54, attempts, postedAt,
});

/** Mount the hub and let both loads settle. */
const openHub = async () => {
  const out = render(<Hub />);
  await act(async () => {});
  return out;
};

/** Mount the hub, then press the real Play button on it. */
const pressPlay = async () => {
  const out = await openHub();
  const play = [...out.container.querySelectorAll('button')]
    .find(b => /Play Round/.test(b.textContent));
  expect(play, 'the hub offered no round to play').toBeTruthy();
  await act(async () => { fireEvent.click(play); });
  await act(async () => {});
  return out;
};

/** Leave a round half played, exactly as the game saves it. */
const saveHalfARound = (holeIdx) => localStorage.setItem(
  `dg_save_tour_${T.tournamentIdFor(h.today)}_r1`,
  JSON.stringify({
    holeIdx,
    holeStrokes: Array(holeIdx).fill(4),
    ballState: null,
    courseVersion: 0,
  }),
);

beforeEach(() => {
  h.rounds = { 1: [], 2: [], 3: [] };
  h.prev = { 1: [], 2: [], 3: [] };
  h.card = null;
  h.cardRound = 1;
  h.today = T.KICKOFF;
  h.navigated = [];
  h.forfeits = [];
  h.forfeitFails = false;
  localStorage.clear();
});

describe('pressing Play opens the course, not another menu', () => {
  it('IS ON THE FIRST TEE, not on a second Play button', async () => {
    const { container } = await pressPlay();
    const txt = container.textContent;
    expect(txt, 'still on a lobby — Play opened another Play')
      .not.toMatch(/Play Round 1/);
    expect(txt, 'the first hole is not on screen').toMatch(/Hole 1\/18/);
    expect(container.querySelector('[data-testid="scene"]'),
      'the course itself never rendered').toBeTruthy();
  });

  it('DOES NOT MAKE THEM SCROLL THE EIGHTEEN HOLES FIRST', async () => {
    // The old lobby listed every hole with its par and yardage, below the
    // button, on a phone.
    const { container } = await pressPlay();
    expect(container.textContent, 'the course listing is still in the way')
      .not.toMatch(/Round 1 Course/);
  });

  it('SAYS WHICH ROUND IT IS, not "Weekly Golf"', async () => {
    // Same engine, different competition. The header was the weekly one.
    const { container } = await pressPlay();
    expect(container.textContent).toMatch(/Round 1/);
    expect(container.textContent, 'a tournament round is calling itself Weekly Golf')
      .not.toMatch(/Weekly Golf/);
  });

  it('never shows the weekly board inside a tournament round', async () => {
    // The screenshot that started this: tournament scores under week arrows
    // and "resets Monday midnight CT".
    const { container } = await pressPlay();
    expect(container.textContent).not.toMatch(/resets Monday midnight/i);
    expect(container.textContent).not.toMatch(/Weekly Leaderboard/i);
  });
});

describe('leaving a round gets back to the tournament', () => {
  /**
   * THE HUB RENDERS THE ROUND INSIDE ITSELF, at /golf-tournament. So the
   * round's own `navigate('/golf-tournament')` was navigating to the page it
   * was already on: React kept the hub mounted with `playing` still true, and
   * the back arrow did nothing at all. It has to tell the hub, not the router.
   */
  it('BACK OUT OF A ROUND LANDS ON THE HUB', async () => {
    const { container } = await pressPlay();
    const back = container.querySelector('.dg-back-btn');
    await act(async () => { fireEvent.click(back); });
    // Leaving mid-round asks first — progress is saved either way.
    const leave = [...document.querySelectorAll('button')]
      .find(b => b.textContent.trim() === 'Leave');
    expect(leave, 'no way out of the round').toBeTruthy();
    await act(async () => { fireEvent.click(leave); });
    await act(async () => {});
    expect(container.textContent, 'still inside the round after leaving it')
      .toMatch(/Play Round 1/);
    expect(container.textContent, 'the hub is not back').toMatch(/Round 1 · open now/);
  });

  /**
   * ── TWO ATTEMPTS MEANS TWO GOES AT THE COURSE ─────────────────────────────
   *
   * The attempt is spent when a card is POSTED, which is the only thing a
   * security rule can count. So anything that lets a player abandon a round
   * and tee off again from hole 1 hands them unlimited golf: play to hole 17,
   * see a bad score, start again, and only ever post the good one.
   *
   * A "Start Over" in the quit dialog did exactly that for one afternoon. It
   * is not enough to have removed the button — what has to be true is that
   * NO route out of a round leads back to the first tee.
   */
  it('CANNOT RESTART A ROUND — no free re-roll', async () => {
    await pressPlay();
    await act(async () => { fireEvent.click(document.querySelector('.dg-back-btn')); });
    const labels = [...document.querySelectorAll('button')].map(b => b.textContent.trim());
    expect(labels, 'a tournament round can be restarted for free')
      .not.toContain('Start Over');
    expect(labels, 'and not under another name either')
      .not.toEqual(expect.arrayContaining([expect.stringMatching(/start (over|fresh)|restart/i)]));
  });

  it('COMES BACK TO THE HOLE THEY LEFT, not to the first tee', async () => {
    // The other half of the same rule. If leaving and re-entering dealt a
    // fresh eighteen, removing the button would have changed nothing.
    saveHalfARound(6);
    const { container } = await pressPlay();
    await act(async () => {
      fireEvent.click([...container.querySelectorAll('button')]
        .find(b => /Resume Round/.test(b.textContent)));
    });
    expect(container.textContent, 'a saved card was dealt a fresh round instead')
      .not.toMatch(/Hole 1\/18/);
    expect(container.textContent).toMatch(/Hole 7\/18/);
  });
});

/**
 * ── COMING BACK TO HALF A ROUND ───────────────────────────────────────────
 *
 * It used to resume silently: you pressed Play and appeared on hole seven with
 * no account of holes one to six. Now it asks — and the second option, giving
 * the round up, SPENDS THE ATTEMPT, which is the only thing that keeps it from
 * being the free re-roll all over again.
 */
describe('resuming, or giving the round up', () => {
  it('ASKS INSTEAD OF SILENTLY RESUMING, and says which hole', async () => {
    saveHalfARound(6);
    const { container } = await pressPlay();
    expect(container.textContent, 'it dropped them straight back into the round')
      .not.toMatch(/Hole 7\/18/);
    expect(container.textContent).toMatch(/Resume Round/);
    expect(container.textContent, 'it does not say where they left off')
      .toMatch(/hole 7/i);
  });

  it('OFFERS START FRESH ONLY WITH AN ATTEMPT TO SPARE', async () => {
    saveHalfARound(6);
    const { container } = await pressPlay();
    expect(container.textContent).toMatch(/Start Fresh/);
  });

  it('REFUSES START FRESH ON THE LAST ATTEMPT', async () => {
    // One card already posted, one attempt left. Binding this round would
    // leave nothing to play, so the round has to be finished.
    h.card = card('me', 'Me', 61, 1, 1);
    saveHalfARound(6);
    const { container } = await pressPlay();
    expect(container.textContent, 'a last attempt could still be thrown away')
      .not.toMatch(/Start Fresh/);
    expect(container.textContent).toMatch(/Resume Round/);
    expect(container.textContent, 'it does not explain why').toMatch(/last attempt/i);
  });

  it('SPENDS THE ATTEMPT BEFORE DEALING THE NEW ROUND', async () => {
    saveHalfARound(6);
    const { container } = await pressPlay();
    await act(async () => {
      fireEvent.click([...container.querySelectorAll('button')]
        .find(b => /Start Fresh/.test(b.textContent)));
    });
    await act(async () => {
      fireEvent.click([...document.querySelectorAll('button')]
        .find(b => /Give it up/.test(b.textContent)));
    });
    expect(h.forfeits, 'the round was thrown away without charging the attempt')
      .toHaveLength(1);
    expect(h.forfeits[0]).toMatchObject({ round: 1, uid: 'me' });
    expect(container.textContent, 'the fresh round did not start').toMatch(/Hole 1\/18/);
  });

  it('KEEPS THE CARD when the forfeit write fails', async () => {
    // Turning the wifi off at the right moment must not be a way to throw a
    // round away for nothing.
    h.forfeitFails = true;
    saveHalfARound(6);
    const { container } = await pressPlay();
    await act(async () => {
      fireEvent.click([...container.querySelectorAll('button')]
        .find(b => /Start Fresh/.test(b.textContent)));
    });
    await act(async () => {
      fireEvent.click([...document.querySelectorAll('button')]
        .find(b => /Give it up/.test(b.textContent)));
    });
    expect(container.textContent, 'a failed forfeit still dealt a fresh round')
      .not.toMatch(/Hole 1\/18/);
    expect(container.textContent).toMatch(/Couldn't give the round up/i);
    expect(container.textContent, 'the saved card is no longer resumable')
      .toMatch(/Resume Round/);
  });

  it('does not ask when there is no round in flight', async () => {
    const { container } = await pressPlay();
    expect(container.textContent, 'asked to resume a round nobody started')
      .not.toMatch(/Resume Round/);
    expect(container.textContent).toMatch(/Hole 1\/18/);
  });
});

describe('a round that cannot be played still explains itself', () => {
  it('SAYS WHY INSTEAD OF OPENING A COURSE', async () => {
    // Round 2, and this player was cut. The hub does not offer the button, so
    // this is the guard behind it — reached by rendering the round directly.
    h.today = T.addDays(T.KICKOFF, 1);
    // Five, because four now goes through whole — see MIN_FIELD_TO_CUT.
    h.rounds[1] = [card('a', 'A', 50), card('b', 'B', 52), card('c', 'C', 54),
                   card('me', 'Me', 80), card('d', 'D', 82)];
    const { default: Round } = await import('../../../pages/games/dailyGolf/WeeklyGolfGame');
    const { container } = render(
      <Round tour={{
        tournamentId: T.tournamentIdFor(h.today), round: 2,
        qualifiers: { 1: T.qualifiersFrom(1, h.rounds[1]), 2: [] },
      }} onLeave={() => { h.navigated.push('left'); }} />,
    );
    await act(async () => {});
    expect(container.textContent, 'a cut player was handed a course anyway')
      .not.toMatch(/Hole 1\/18/);
    expect(container.textContent).toMatch(/Not in this round/i);
    const back = [...container.querySelectorAll('button')]
      .find(b => /Back to Tournament/.test(b.textContent));
    expect(back, 'no way back from a round they cannot play').toBeTruthy();
    fireEvent.click(back);
    expect(h.navigated).toContain('left');
  });
});

describe('the weekly course keeps its menu', () => {
  /**
   * The whole point of `tour` being a prop is that the free weekly game is
   * untouched by any of this. Its menu is not a duplicate of anything — it is
   * the only place its board, its course and its Play button live, so skipping
   * it there would be deleting a screen rather than removing one.
   */
  it('STILL OPENS ON ITS LOBBY when there is no tournament', async () => {
    const { default: Round } = await import('../../../pages/games/dailyGolf/WeeklyGolfGame');
    const { container } = render(<Round />);
    await act(async () => {});
    const txt = container.textContent;
    expect(txt, 'the weekly course was dropped onto a tee too').not.toMatch(/Hole 1\/18/);
    expect(txt).toMatch(/Weekly Golf/);
    expect(txt, 'the weekly menu lost its board').toMatch(/View Weekly Leaderboard/);
    expect(txt, 'the weekly menu lost its course listing').toMatch(/This Week's Course/);
  });

  it('KEEPS ITS FREE RESTART, which costs nothing there', async () => {
    // The weekly course is unlimited attempts all week by design, so starting
    // fresh is not a loophole in it — it is the game. The tournament rule must
    // not be applied to it by accident.
    localStorage.setItem(`dg_save_week_${(await import('../../../utils/golf/dailyGolf')).thisWeekStr()}`,
      JSON.stringify({ holeIdx: 3, holeStrokes: [3, 4, 3], ballState: null, courseVersion: 0 }));
    const { default: Round } = await import('../../../pages/games/dailyGolf/WeeklyGolfGame');
    const { container } = render(<Round />);
    await act(async () => {});
    expect([...container.querySelectorAll('button')].map(b => b.textContent.trim()))
      .toContain('Start Fresh Round');
  });
});

/**
 * ── THE SAME CONTROLS, FROM THE OTHER CALLER ────────────────────────────────
 *
 * WeeklyGolfGame has two callers — the weekly board, which passes no `tour`,
 * and the tournament, which does. This pins the play screen from the
 * tournament side; `weeklyHistory.test.jsx` and the weekly cases exercise the
 * other. A prop only the tournament passes (the round's name, the tournament
 * save key) can be dropped while every weekly test stays green.
 *
 * AN EARLIER VERSION OF THIS NOTE SAID THE DAILY SHARES THIS SCREEN. IT DOES
 * NOT. DailyGolfGame carries its own copy of the ~160 lines of play-screen
 * markup, and only the part that changes what the GAME DOES — the save and the
 * auto-club — is shared, through makeBallPhaseHandler. So a daily test proves
 * nothing about this screen and vice versa, which is the opposite of what that
 * note implied and would have sent somebody looking for coverage that was
 * never there.
 */
describe('the tournament round keeps the play screen it shares', () => {
  it('SHOWS THE CLUB BAR AND THE SCORE STRIP HERE TOO', async () => {
    const { container } = await pressPlay();
    const clubs = container.querySelectorAll('.dg-club-btn');
    expect(clubs.length, 'the club bar is empty in a tournament round')
      .toBeGreaterThan(1);
    expect([...clubs].filter(b => b.className.includes('active')),
      'no club is selected').toHaveLength(1);
    expect(container.querySelector('.dg-hud-shots'), 'no shot counter').toBeTruthy();
    expect(container.querySelector('.dg-hud-round'), 'no round total').toBeTruthy();
    expect(container.querySelector('.dg-back-btn'), 'no way out').toBeTruthy();
  });

  it('NAMES THE ROUND, which is the prop only this caller passes', async () => {
    // The daily says "Golf — Daily" and this says the round's name. It is the
    // single most likely thing to be lost when two screens become one, and
    // losing it would leave a tournament round looking like a practice one.
    const { container } = await pressPlay();
    const title = container.querySelector('.dg-header-game')?.textContent || '';
    expect(title, 'the round is not named on the screen you play it on')
      .not.toMatch(/Daily/);
    expect(title.length, 'the competition name is blank').toBeGreaterThan(0);
  });
});
