/**
 * autoTutorial.test.jsx — a player starting fresh is taken through the
 * walkthrough instead of being offered it.
 *
 * It used to be a button on the hatchery, which a new player could walk
 * straight past — and the whole game is quests, upgrades, captures, fights and
 * prestige, none of which explains itself from a naming screen.
 *
 * The two halves that matter are the two that are easy to get wrong:
 *
 *   IT MUST NOT FIRE WHILE THE TURTLE IS STILL LOADING, or somebody who has
 *   played for weeks gets a tutorial thrown at them every time Firestore is
 *   slow. "No turtle" and "don't know yet" are different answers.
 *
 *   IT MUST NOT FIRE TWICE. A five-minute tutorial that comes back after you
 *   closed the app is how people learn where the Skip button is rather than
 *   read anything.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act, fireEvent } from '@testing-library/react';

const h = vi.hoisted(() => ({ turtle: null, coins: 500000, guest: false, push: null }));

vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }));
vi.mock('../../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me', email: 'me@x.com' } },
}));
vi.mock('../../../utils/social/guest', () => ({ isGuest: () => h.guest, can: () => true }));
vi.mock('../../../utils/social/admin', async (io) => ({ ...(await io()), isAdmin: () => false }));
vi.mock('../../../utils/social/friends', () => ({ setActiveGame: vi.fn(), clearActiveGame: vi.fn() }));
vi.mock('../../../utils/economy/coins', async (io) => ({
  ...(await io()),
  listenUserCoins: (uid, cb) => { cb({ coins: h.coins }); return () => {}; },
}));
vi.mock('../../../utils/turtle/turtle', async (io) => {
  const real = await io();
  return {
    ...real,
    // The callback is kept so a test can deliver the turtle LATER, the way a
    // real snapshot does — which is the only way to exercise the loading gap.
    listenTurtle: (uid, cb) => { h.push = cb; cb(h.turtle); return () => {}; },
    pendingBattles: async () => [],
    createTurtle: async () => {},
  };
});

const { default: Tycoon } = await import('../../../pages/games/turtle/TurtleTycoonGame');

const draw = async () => {
  const out = render(<Tycoon />);
  await act(async () => {});
  return out;
};

/**
 * The walkthrough, by ITS OWN skip button.
 *
 * "A button labelled Skip" is not enough: the coach bar on the live screen —
 * the hints that point at real controls — has one too, so a player who
 * already had a turtle read as being inside the tutorial. That mistake made
 * the loading test fail for the right reason and the wrong one at once.
 */
const onTour = (c) => !!c.querySelector('.tt-tut-skip');
const onHatchery = (c) => /hatching/i.test(c.textContent);

beforeEach(() => {
  h.turtle = null;
  h.guest = false;
  h.push = null;
  localStorage.clear();
});

describe('starting fresh', () => {
  it('OPENS THE WALKTHROUGH BY ITSELF', async () => {
    const { container } = await draw();
    expect(onTour(container), 'a new player was left on the hatchery').toBe(true);
  });

  it('LANDS ON THE HATCHERY once it is done with', async () => {
    const { container } = await draw();
    await act(async () => { fireEvent.click(container.querySelector('.tt-tut-skip')); });
    expect(onTour(container), 'skipping did not close it').toBe(false);
    expect(onHatchery(container), 'it did not hand over to the hatchery').toBe(true);
  });

  it('NEVER AMBUSHES THE SAME PLAYER TWICE', async () => {
    const first = await draw();
    expect(onTour(first.container)).toBe(true);
    first.unmount();

    const second = await draw();
    expect(onTour(second.container), 'the walkthrough came back a second time').toBe(false);
    expect(onHatchery(second.container)).toBe(true);
  });

  it('does not come back after being skipped, within the same visit', async () => {
    const { container } = await draw();
    await act(async () => { fireEvent.click(container.querySelector('.tt-tut-skip')); });
    await act(async () => {});
    expect(onTour(container)).toBe(false);
  });
});

describe('who is left alone', () => {
  it('DOES NOT FIRE WHILE THE TURTLE IS STILL LOADING', async () => {
    // The dangerous case: `undefined` means "not known yet", and treating it
    // as "no turtle" throws a tutorial at everybody on a slow connection.
    h.turtle = undefined;
    const { container } = await draw();
    expect(onTour(container), 'it fired before the turtle had loaded').toBe(false);
    expect(container.textContent, 'this is not the loading screen').toMatch(/Waking him up/i);

    // Now the real answer arrives, and it is a turtle this player already has.
    await act(async () => {
      h.push({ uid: 'me', name: 'Shelly', color: 'green', pattern: 'plates',
        fortune: 1, speed: 1, shell: 1, satchel: 1 });
    });
    expect(onTour(container), 'an existing player was given the walkthrough').toBe(false);
  });

  it('LEAVES A PLAYER WHO ALREADY HAS A TURTLE ALONE', async () => {
    h.turtle = {
      uid: 'me', name: 'Shelly', color: 'green', pattern: 'plates',
      fortune: 2, speed: 1, shell: 1, satchel: 1,
    };
    const { container } = await draw();
    expect(onTour(container)).toBe(false);
  });

  it('LEAVES GUESTS ALONE, and does not spend their one showing', async () => {
    // The screen alone cannot prove this: the guest message renders before
    // the walkthrough would, so a guest never sees it either way. What the
    // guard actually protects is the RECORD — without it a guest is marked as
    // having been shown a tutorial they were never shown, and if they make an
    // account on that same device they never get it.
    h.guest = true;
    const { container } = await draw();
    expect(onTour(container), 'a guest was shown five minutes of a game they cannot play')
      .toBe(false);
    expect(container.textContent).toMatch(/create one/i);
    expect(localStorage.getItem('tt.tour.me'),
      'a guest burned the one showing without seeing it').toBeNull();
  });
});
