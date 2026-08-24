/**
 * tournamentHistory.test.jsx — the tournament hub can be looked back through.
 *
 * It could not. `id` was resolved once at mount from today and never moved, so
 * the screen was pinned to the tournament that happened to be running: the
 * boards, the cut line and the champion of every finished tournament went out
 * of reach the moment the next one opened. One card mentioned the previous
 * winner and nothing at all reached the one before that. The weekly board has
 * had arrows since it shipped; the tournament simply never got them.
 *
 * ── WHAT IS ACTUALLY CHECKED IS THE READ, NOT THE ARROWS ────────────────────
 *
 * A pair of buttons that move a label is easy and worth nothing. The thing
 * that has to be true is that the hub RE-READS the tournament now on screen. A
 * version that relabelled and kept the old boards would look completely
 * correct and show one tournament's scores under another's dates — which is
 * worse than not having the feature, because it is an answer rather than a
 * blank.
 *
 * ── AND WHY IT PAGES TWO BACK ───────────────────────────────────────────────
 *
 * The hub already showed the PREVIOUS tournament's champion in its news card,
 * so "click ‹ and the last champion appears" is satisfied by a screen that did
 * nothing at all. Every assertion here is therefore aimed at the tournament
 * TWO back, whose winner has never been on the live screen under any version.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act, screen, waitFor } from '@testing-library/react';

const h = vi.hoisted(() => ({ boards: {}, fetched: [], today: '', gate: null }));

vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }));
vi.mock('../../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me', email: 'me@x.com' } },
}));
vi.mock('../../../utils/social/guest', async (io) => ({ ...(await io()), isGuest: () => false }));
vi.mock('../../../utils/golf/golfTournamentStore', async (io) => ({
  ...(await io()),
  // EVERY tournament it reads is recorded. That list is the assertion.
  fetchRound: async (id, r) => {
    h.fetched.push(id);
    if (h.gate) await h.gate;
    return h.boards[id]?.[r] || [];
  },
  fetchMyCard: async () => null,
  todayStr: () => h.today,
}));

const { default: Hub } = await import('../../../pages/games/dailyGolf/GolfTournamentGame');
const T = await import('../../../utils/golf/golfTournament');

const LIVE = T.addDays(T.KICKOFF, 6);
const ONE_BACK = T.addDays(T.KICKOFF, 3);
const TWO_BACK = T.KICKOFF;

/** Exactly what postRound writes — no invented fields. */
const card = (tournament, round, uid, name, totalStrokes, postedAt = 0) => ({
  tournament, round, uid, name,
  holeStrokes: [], totalStrokes, totalPar: 54,
  scoreToPar: totalStrokes - 54, attempts: 1, postedAt,
});

/**
 * A tournament played through to a champion. `winner` takes the final.
 *
 * All three rounds, because a champion is read off Round 3 and the cut off
 * Round 1 — a fixture with only one of them would leave half the archive card
 * blank and the test would be checking the blank.
 */
const played = (id, winner, second) => ({
  1: [card(id, 1, winner.uid, winner.name, 58, 1),
      card(id, 1, second.uid, second.name, 62, 2)],
  2: [card(id, 2, winner.uid, winner.name, 57, 1),
      card(id, 2, second.uid, second.name, 61, 2)],
  3: [card(id, 3, winner.uid, winner.name, 55, 1),
      card(id, 3, second.uid, second.name, 60, 2)],
});

const body = () => document.body.textContent;
const arrow = (label) => screen.getByLabelText(label);

const open = async () => {
  render(<Hub />);
  await act(async () => {});
  await waitFor(() => expect(screen.queryByLabelText('Earlier tournament')).toBeTruthy());
};

const back = async (n = 1) => {
  for (let i = 0; i < n; i += 1) {
    await act(async () => { arrow('Earlier tournament').click(); });
  }
  await act(async () => {});
};

beforeEach(() => {
  h.today = LIVE;
  h.fetched = [];
  h.gate = null;
  h.boards = {
    // The live one has a Round 1 under way and no champion yet.
    [LIVE]: { 1: [card(LIVE, 1, 'me', 'Me', 60, 1)], 2: [], 3: [] },
    [ONE_BACK]: played(ONE_BACK,
      { uid: 'p', name: 'Lastchampion' }, { uid: 'q', name: 'Lastrunnerup' }),
    [TWO_BACK]: played(TWO_BACK,
      { uid: 'x', name: 'Ancientchampion' }, { uid: 'y', name: 'Ancientrunnerup' }),
  };
});

describe('paging back through the tournaments', () => {
  it('OFFERS THE ARROWS AT ALL, which is the whole of the request', async () => {
    await open();
    expect(screen.getByLabelText('Earlier tournament')).toBeTruthy();
    expect(screen.getByLabelText('Later tournament')).toBeTruthy();
    expect(body()).toMatch(/This tournament/);
  });

  it('RE-READS THE TOURNAMENT ON SCREEN, not just its label', async () => {
    // The failure worth catching: arrows that move a label while the boards
    // stay on the live tournament would show this tournament's scores under
    // another one's dates and look entirely correct.
    await open();
    h.fetched = [];
    await back(2);
    await waitFor(() => expect(h.fetched).toContain(TWO_BACK));
    expect(h.fetched, 'it never re-read anything').not.toHaveLength(0);
  });

  it('SHOWS A CHAMPION THAT WAS NEVER REACHABLE BEFORE', async () => {
    // Two back, deliberately. The tournament ONE back was already announced
    // on the live screen by the news card, so an assertion about that one is
    // satisfied by a hub that does nothing.
    await open();
    expect(body(), 'the two-back champion was already on the live screen')
      .not.toMatch(/Ancientchampion/);

    await back(2);
    await waitFor(() => expect(body()).toMatch(/Ancientchampion/));
    expect(body()).toMatch(/🏆 Ancientchampion wins/);
  });

  it('SHOWS THAT TOURNAMENT’S BOARDS, not the live one’s', async () => {
    // The champion line alone would be satisfied by a card fed from a
    // separate fetch while the boards below it stayed put — which is exactly
    // how the news card already worked.
    await open();
    await back(2);
    await waitFor(() => expect(body()).toMatch(/Ancientrunnerup/));
    expect(body(), 'the live tournament’s field is still on the board')
      .not.toMatch(/Me \(you\)/);
  });

  it('NAMES THE DAYS IT RAN, so the arrows land somewhere legible', async () => {
    await open();
    await back(2);
    await waitFor(() => expect(body()).toMatch(new RegExp(T.tournamentLabel(TWO_BACK))));
  });

  it('goes back two and forward again, landing where it started', async () => {
    // Two steps rather than one: a single step lands correctly from either
    // direction by luck, so it cannot tell a real cycle from an off-by-one.
    await open();
    await back(2);
    await waitFor(() => expect(body()).toMatch(/Ancientchampion/));

    await act(async () => { arrow('Later tournament').click(); });
    await act(async () => {});
    await waitFor(() => expect(body()).toMatch(/Lastchampion/));

    await act(async () => { arrow('Later tournament').click(); });
    await act(async () => {});
    await waitFor(() => expect(body()).toMatch(/This tournament/));
    expect(body()).toMatch(/Me \(you\)/);
  });

  it('WILL NOT PAGE INTO A TOURNAMENT THAT HAS NOT HAPPENED', async () => {
    // An empty future board reads as "nobody played" rather than as a
    // tournament that does not exist yet.
    await open();
    expect(arrow('Later tournament').disabled).toBe(true);
    await back(1);
    await waitFor(() => expect(arrow('Later tournament').disabled).toBe(false));
    expect(h.fetched, 'it read a tournament from the future')
      .not.toContain(T.addDays(LIVE, T.CYCLE_DAYS));
  });

  it('STOPS AT THE FIRST TOURNAMENT THERE EVER WAS', async () => {
    // Before KICKOFF there is nothing, and a board for a tournament that
    // never ran would read as one everybody skipped.
    await open();
    await back(2);
    await waitFor(() => expect(body()).toMatch(/Ancientchampion/));
    expect(arrow('Earlier tournament').disabled).toBe(true);
  });

  it('DOES NOT OFFER A ROUND OF A TOURNAMENT THAT IS OVER', async () => {
    // The play button is the one control that must stay pinned to the live
    // tournament however far back somebody has paged — an archived Round 1
    // would post a card into a finished board.
    await open();
    expect(body()).toMatch(/Play Round 1/);
    await back(1);
    await waitFor(() => expect(body()).not.toMatch(/Play Round 1/));
  });

  it('DROPS THE OLD BOARDS WHILE THE NEW ONES LOAD', async () => {
    // Otherwise the previous tournament's scores sit under the new one's
    // dates for as long as the read takes — on a phone, long enough to read,
    // and it reads as that tournament having had the same players and the
    // same numbers.
    await open();
    let release;
    h.gate = new Promise((r) => { release = r; });
    await act(async () => { arrow('Earlier tournament').click(); });
    expect(body(), 'the live tournament’s field survived the arrow')
      .not.toMatch(/Me \(you\)/);
    expect(body()).toMatch(/Reading the board/);
    await act(async () => { release(); await Promise.resolve(); });
  });

  it('KEEPS THE ARROWS UP WHILE IT IS READING', async () => {
    // They are what triggers the read, so hiding them for the duration takes
    // away the only control on the screen for exactly as long as the network
    // is slow — and somebody who pressed ‹ and watched everything vanish
    // presses it again.
    await open();
    let release;
    h.gate = new Promise((r) => { release = r; });
    await act(async () => { arrow('Earlier tournament').click(); });
    expect(screen.queryByLabelText('Earlier tournament'), 'the arrows went away')
      .toBeTruthy();
    await act(async () => { release(); await Promise.resolve(); });
  });
});
