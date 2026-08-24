/**
 * tournamentRoundExit.test.jsx — leaving a round, through the REAL router.
 *
 * The sibling file mocks `useNavigate`, so it can show that the round tells
 * the hub it is done. It cannot show WHY that is necessary, and the reason is
 * a claim about react-router worth checking rather than asserting:
 *
 *   the hub renders the round INSIDE itself, at /golf-tournament. So the
 *   round's own navigate('/golf-tournament') is a navigation to the page it is
 *   already on. The matched route does not change, React keeps the same
 *   component instance mounted, `playing` stays true — and the back arrow does
 *   nothing whatsoever.
 *
 * This mounts the actual route table entry with a real MemoryRouter, so the
 * navigation is real. Point the exit back at the router and this test fails
 * with the player still standing on the course.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

const h = vi.hoisted(() => ({ rounds: { 1: [], 2: [], 3: [] }, today: '2026-08-21' }));
const T0 = await import('../../../utils/golf/golfTournament');

vi.mock('../../../pages/games/dailyGolf/DailyGolfScene', () => ({
  default: () => <div data-testid="scene" />,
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
vi.mock('../../../utils/economy/shop', async (io) => ({ ...(await io()), fetchEquipped: async () => ({}) }));
vi.mock('../../../utils/daily/challengeHooks', () => ({
  reportGolfHole: vi.fn(), reportGolfRound: vi.fn(),
}));
vi.mock('../../../hooks/useMyPhotoURL', () => ({ useMyPhotoURL: () => [null] }));
vi.mock('../../../utils/golf/golfTournamentStore', async (io) => ({
  ...(await io()),
  fetchRound: async (id, r) => (id === T0.tournamentIdFor(h.today) ? (h.rounds[r] || []) : []),
  fetchMyCard: async () => null,
  listenRound: (id, r, cb) => { cb(h.rounds[r] || []); return () => {}; },
  todayStr: () => h.today,
}));

const { default: Hub } = await import('../../../pages/games/dailyGolf/GolfTournamentGame');
const T = await import('../../../utils/golf/golfTournament');

beforeEach(() => {
  h.rounds = { 1: [], 2: [], 3: [] };
  h.today = T.KICKOFF;
  localStorage.clear();
});

describe('the way out of a round, with the router that ships', () => {
  it('GETS BACK TO THE HUB even though the hub owns that URL', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/golf-tournament']}>
        <Routes><Route path="/golf-tournament" element={<Hub />} /></Routes>
      </MemoryRouter>,
    );
    await act(async () => {});

    const play = [...container.querySelectorAll('button')]
      .find(b => /Play Round/.test(b.textContent));
    await act(async () => { fireEvent.click(play); });
    await act(async () => {});
    expect(container.textContent, 'never got onto the course').toMatch(/Hole 1\/18/);

    await act(async () => { fireEvent.click(container.querySelector('.dg-back-btn')); });
    const leave = [...document.querySelectorAll('button')]
      .find(b => b.textContent.trim() === 'Leave');
    await act(async () => { fireEvent.click(leave); });
    await act(async () => {});

    expect(container.textContent, 'still on the course — the exit went nowhere')
      .not.toMatch(/Hole 1\/18/);
    expect(container.textContent, 'the hub did not come back').toMatch(/Round 1 · open now/);
  });
});
