/**
 * challengesGuest.test.jsx — Tuttle's Challenges are for members.
 *
 * "Tuttle's Challenges should only be available to members, no guests." A
 * guest used to get the whole card - the day's three at 0% with Locked
 * buttons - and the two reads that pin the day were made for them. Now a
 * guest gets one locked row that opens the account pitch, none of the
 * challenge rows, and no read; a member still gets the card with its three.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';

const h = vi.hoisted(() => ({ guest: false, dayReads: 0 }));

// The pitch's "Create Free Account" button navigates; nothing here taps it.
vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }));
vi.mock('../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', displayName: 'Guest 4821', email: null } },
}));
vi.mock('../../utils/social/guest', async (io) => ({ ...(await io()), isGuest: () => h.guest }));
vi.mock('../../utils/social/admin', async (io) => ({ ...(await io()), isAdmin: () => false }));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}),
  onSnapshot: (_r, next) => {
    next({ exists: () => true, data: () => ({}), metadata: { hasPendingWrites: false } });
    return () => {};
  },
  updateDoc: async () => {},
  getDoc: async () => ({ exists: () => true, data: () => ({}) }),
  increment: (n) => ({ __inc: n }),
  serverTimestamp: () => ({ __server: true }),
}));
vi.mock('../../components/ItemPreview', () => ({ default: () => <div /> }));
vi.mock('../../components/LootBoxOpener', () => ({ default: () => <div /> }));
vi.mock('../../utils/daily/challengeDay', async (io) => ({
  ...(await io()),
  fetchChallengeEdits: async () => { h.dayReads += 1; return {}; },
  resolveDayChallenges: async () => ({
    uncommon: { id: 'u1', text: 'Easy one', target: 1, metric: 'anyGame' },
    rare: { id: 'r1', text: 'Medium one', target: 1, metric: 'anyGame' },
    legendary: { id: 'l1', text: 'Hard one', target: 1, metric: 'anyGame' },
  }),
}));

await import('../../utils/economy/lootBox');
const { default: DailyChallenges } = await import('../../components/DailyChallenges');

const show = async () => {
  localStorage.setItem('tg.panel.challenges', '1');
  render(<DailyChallenges />);
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve(); });
};

beforeEach(() => { h.guest = false; h.dayReads = 0; localStorage.clear(); });

describe("Tuttle's Challenges for a guest", () => {
  it('SHOWS NO CHALLENGE, AND READS NONE', async () => {
    h.guest = true;
    await show();
    expect(document.querySelectorAll('.dc-row'), 'a guest got the challenge rows').toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/Easy one|Resets at midnight|Thanks for playing/);
    expect(h.dayReads, "the day's challenges were read for a guest").toBe(0);
  });

  it('OFFERS THE ACCOUNT INSTEAD: a locked row that opens the pitch', async () => {
    h.guest = true;
    await show();
    const row = document.querySelector('.dc-locked');
    expect(row, 'no locked row for a guest').toBeTruthy();
    expect(row.className).toMatch(/guest-locked/);
    expect(row.textContent).toMatch(/Tuttle's Challenges/);
    await act(async () => { fireEvent.click(row); });
    expect(screen.getByText('Create an account to take on challenges')).toBeTruthy();
  });

  it("a member still gets the card and the day's three", async () => {
    await show();
    expect(document.querySelector('.dc-locked'), 'a member got the locked row').toBeNull();
    expect(document.querySelectorAll('.dc-row')).toHaveLength(3);
    expect(document.body.textContent).toMatch(/Easy one/);
    expect(h.dayReads).toBe(1);
  });
});
