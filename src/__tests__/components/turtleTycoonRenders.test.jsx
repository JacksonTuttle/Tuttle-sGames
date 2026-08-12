/**
 * turtleTycoonRenders.test.jsx — the Turtle screen actually renders.
 *
 * Written before the game shipped rather than after it broke, which is the
 * only difference between this file and the one Daily Golf got. That one
 * exists because a useCallback named a const declared further down the
 * component — valid syntax, so the build passed; not modelled by
 * rules-of-hooks, so eslint passed; and the feature's own tests read the file
 * as TEXT, so they passed too. The page was blank for everybody.
 *
 * A game with three top-level states and a hatchery is exactly the shape of
 * thing that renders fine in one and throws in another, so all of them are
 * mounted here. The assertions are deliberately thin: the point is not to pin
 * the layout, it is that rendering does not throw.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const h = vi.hoisted(() => ({ turtle: null, coins: 500000, calls: [] }));

vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }));
vi.mock('../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me', email: 'me@example.com' } },
}));
vi.mock('../../utils/guest', () => ({ isGuest: () => false }));
vi.mock('../../utils/friends', () => ({ setActiveGame: vi.fn(), clearActiveGame: vi.fn() }));
vi.mock('../../utils/coins', () => ({
  STARTING_COINS: 100,
  listenUserCoins: (uid, cb) => { cb({ coins: h.coins }); return () => {}; },
}));
vi.mock('../../utils/turtle', async (importOriginal) => {
  // The real maths — the screen's numbers have to come from the model, not
  // from a second copy of it written inline in the JSX — and a stubbed wire.
  const real = await importOriginal();
  return {
    ...real,
    listenTurtle: (uid, cb) => { cb(h.turtle); return () => {}; },
    createTurtle: async (uid, d) => { h.calls.push(['create', d]); },
    customizeTurtle: async (uid, d) => { h.calls.push(['look', d]); },
    collectSatchel: async () => { h.calls.push(['collect']); return 1234; },
    startQuest: async (uid, t, tier) => { h.calls.push(['start', tier.id]); },
    claimQuest: async () => { h.calls.push(['claim']); return { coins: 900, mishap: false, lost: 0, tier: real.tierById('day') }; },
    upgradeTrack: async (uid, t, id) => { h.calls.push(['upgrade', id]); return 2; },
    markAttempt: async () => { h.calls.push(['attempt']); },
    resolveEscape: async (uid, t, misses) => {
      h.calls.push(['escape', misses]);
      return { freed: misses !== null, coins: misses !== null ? 90000 : 0, tier: real.tierById('epic'), misses };
    },
  };
});

const { default: TurtleTycoonGame } = await import('../../pages/games/turtle/TurtleTycoonGame');

const HOUR = 3600000;
const turtle = (over = {}) => ({
  uid: 'me', name: 'Shelly', color: 'moss', pattern: 'plates',
  fortune: 1, speed: 1, shell: 1, satchel: 1, quest: null,
  collectedAt: { toMillis: () => Date.now() - 3 * HOUR }, ...over,
});

beforeEach(() => { h.turtle = null; h.coins = 500000; h.calls = []; });
const body = () => document.body.textContent;

describe('the hatchery, for somebody with no turtle', () => {
  it('MOUNTS WITHOUT THROWING', async () => {
    const { container } = render(<TurtleTycoonGame />);
    await waitFor(() => expect(container.querySelector('.tt-screen')).toBeTruthy());
    expect(body()).toMatch(/hatching/i);
  });

  it('teaches the three things you need before your first quest', () => {
    // The tutorial is the hatchery rather than a walkthrough over an empty
    // game, so if this text goes missing there is no onboarding at all.
    render(<TurtleTycoonGame />);
    expect(body()).toMatch(/satchel/i);
    expect(body()).toMatch(/quest/i);
    expect(body()).toMatch(/upgrad/i);
  });

  it('will not hatch one without a name', () => {
    render(<TurtleTycoonGame />);
    fireEvent.click(screen.getByText('Hatch him'));
    expect(h.calls, 'it hatched a nameless turtle').toEqual([]);
    expect(body()).toMatch(/give him a name/i);
  });

  it('hatches him once he has one', async () => {
    render(<TurtleTycoonGame />);
    fireEvent.change(screen.getByPlaceholderText('Name him'), { target: { value: 'Shelly' } });
    fireEvent.click(screen.getByText('Hatch him'));
    await waitFor(() => expect(h.calls[0][0]).toBe('create'));
    expect(h.calls[0][1]).toMatchObject({ name: 'Shelly', color: 'moss', pattern: 'plates' });
  });
});

describe('at home', () => {
  beforeEach(() => { h.turtle = turtle(); });

  it('mounts, and shows his name and what the satchel holds', async () => {
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(body()).toContain('Shelly'));
    expect(body()).toMatch(/Satchel/);
    expect(body()).toMatch(/Collect/);
  });

  it('offers three quests, and sends him on one', async () => {
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(document.querySelectorAll('.tt-quest-card').length).toBe(3));
    fireEvent.click(document.querySelectorAll('.tt-quest-card')[0]);
    // Confirms first — a quest is hours of commitment, not a tap to undo.
    await waitFor(() => expect(body()).toMatch(/Send him/));
    fireEvent.click(screen.getByText('Send him'));
    await waitFor(() => expect(h.calls.some(c => c[0] === 'start')).toBe(true));
  });

  it('collects the satchel', async () => {
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(body()).toMatch(/Collect/));
    fireEvent.click(document.querySelector('.tt-primary'));
    await waitFor(() => expect(h.calls).toContainEqual(['collect']));
  });

  it('renders the upgrades tab with all four tracks', async () => {
    render(<TurtleTycoonGame />);
    fireEvent.click(screen.getByText('Upgrades'));
    await waitFor(() => expect(body()).toMatch(/Fortune/));
    for (const name of ['Fortune', 'Speed', 'Shell', 'Satchel']) {
      expect(body(), `${name} is missing`).toContain(name);
    }
  });

  it('will not offer an upgrade you cannot afford', async () => {
    h.coins = 0;
    render(<TurtleTycoonGame />);
    fireEvent.click(screen.getByText('Upgrades'));
    await waitFor(() => expect(body()).toMatch(/Needs/));
    expect(h.calls).toEqual([]);
  });

  it('renders the customise tab', async () => {
    render(<TurtleTycoonGame />);
    fireEvent.click(screen.getByText('Turtle'));
    await waitFor(() => expect(document.querySelectorAll('.tt-swatch').length).toBeGreaterThan(3));
  });
});

describe('captured', () => {
  const HELD = { tier: 'epic', startedAt: { toMillis: () => Date.now() - 30 * HOUR }, ms: 24 * HOUR };

  it('takes over the whole screen — there is nothing else to do', async () => {
    h.turtle = turtle({ quest: { ...HELD, captured: true } });
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(body()).toMatch(/has been taken/i));
    expect(body(), 'it still offered the quest board').not.toMatch(/Great Voyage.*Send/s);
    expect(screen.queryByText('Quests'), 'the tabs are still there').toBeNull();
  });

  it('WARNS that it is one attempt before spending it', async () => {
    // The whole design rests on walking away counting as losing. That is only
    // fair if it is said before the tap, not discovered after it.
    h.turtle = turtle({ quest: { ...HELD, captured: true } });
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(body()).toMatch(/One attempt/i));
    expect(body()).toMatch(/leaving before it is finished counts as failing/i);
  });

  it('records the attempt BEFORE the minigame starts', async () => {
    // If the attempt were recorded on the way out, closing the app after a bad
    // lock would be a free retry, and every rescue would pay the top multiple.
    h.turtle = turtle({ quest: { ...HELD, captured: true } });
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(screen.getByText('Go and get him')).toBeTruthy());
    fireEvent.click(screen.getByText('Go and get him'));
    await waitFor(() => expect(h.calls).toContainEqual(['attempt']));
    await waitFor(() => expect(screen.getByText('Pick the lock')).toBeTruthy());
  });

  it('honours a spent attempt rather than handing back a second go', async () => {
    h.turtle = turtle({ quest: { ...HELD, captured: true, tried: true } });
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(body()).toMatch(/already spent/i));
    expect(screen.queryByText('Go and get him'), 'it offered another go').toBeNull();
  });

  it('lets you walk away, and pays nothing for it', async () => {
    h.turtle = turtle({ quest: { ...HELD, captured: true } });
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(screen.getByText(/Leave him/)).toBeTruthy());
    fireEvent.click(screen.getByText(/Leave him/));
    await waitFor(() => expect(h.calls).toContainEqual(['escape', null]));
  });

  it('shows the locks, the lives and what is at stake', async () => {
    h.turtle = turtle({ quest: { ...HELD, captured: true } });
    render(<TurtleTycoonGame />);
    fireEvent.click(await screen.findByText('Go and get him'));
    await waitFor(() => expect(body()).toMatch(/Lock 1 \/ 3/));
    expect(document.querySelectorAll('.tt-lives b.on').length).toBe(3);
    expect(document.querySelector('.tt-bar-zone')).toBeTruthy();
    expect(document.querySelector('.tt-bar-needle')).toBeTruthy();
  });
});

describe('he looks like a turtle', () => {
  // THE BUG THIS IS HERE FOR: SVG paints in document order, and the shell was
  // drawn last because it felt like the "main" part — so it covered the head
  // completely. What shipped was a green blob with a hat and one goggle lens
  // floating beside it, and the reason it did not look like a turtle is that
  // the turtle's head was underneath its shell.
  it('paints the HEAD AFTER THE SHELL, or the head is not visible at all', () => {
    h.turtle = turtle();
    const { container } = render(<TurtleTycoonGame />);
    const svg = container.querySelector('.tt-svg');
    const order = [...svg.querySelectorAll('g')].map(g => g.getAttribute('class'));
    const shell = order.indexOf('tt-shell');
    const head = order.indexOf('tt-head');
    expect(shell, 'no shell').toBeGreaterThanOrEqual(0);
    expect(head, 'no head').toBeGreaterThanOrEqual(0);
    expect(head, 'the shell is painted over the head').toBeGreaterThan(shell);
  });

  it('gives him a head, a shell, flippers and a face', () => {
    // Thin on purpose — this is not pinning the artwork, it is checking the
    // parts are all there. A turtle missing its flippers is a rock.
    h.turtle = turtle();
    const { container } = render(<TurtleTycoonGame />);
    for (const part of ['tt-shell', 'tt-head', 'tt-legs-front', 'tt-legs-back', 'tt-eye']) {
      expect(container.querySelector(`.${part}`), `${part} is missing`).toBeTruthy();
    }
  });

  it('keeps the hat and goggles INSIDE the head group, so they move with it', () => {
    // Kit parented anywhere else hovers politely where it was while he cranes
    // his neck, which is its own species of wrong-looking.
    h.turtle = turtle({ fortune: 6, speed: 6, shell: 3, satchel: 3 });
    const { container } = render(<TurtleTycoonGame />);
    const head = container.querySelector('.tt-head');
    expect(head.querySelector('.tt-gear-hat'), 'the hat floats free of the head').toBeTruthy();
    expect(head.querySelector('.tt-gear-goggles')).toBeTruthy();
  });
});

describe('the gear the banner promises', () => {
  it('draws a plain turtle at rank 1 and a kitted-out one at rank 10', () => {
    // Rendered rather than grepped: gearTier returning the right string is no
    // use if the SVG ignores it.
    h.turtle = turtle();
    const { container, unmount } = render(<TurtleTycoonGame />);
    const plain = container.querySelectorAll('.tt-svg g').length;
    unmount();

    h.turtle = turtle({ fortune: 10, speed: 10, shell: 10, satchel: 10 });
    const { container: c2 } = render(<TurtleTycoonGame />);
    expect(c2.querySelectorAll('.tt-svg g').length,
      'a fully upgraded turtle looks identical to a fresh one').toBeGreaterThan(plain);
    expect(document.body.textContent).toMatch(/Legendary/);
  });
});

describe('away on a quest', () => {
  it('shows a countdown and no way to claim early', async () => {
    h.turtle = turtle({
      quest: { tier: 'epic', startedAt: { toMillis: () => Date.now() - HOUR }, ms: 24 * HOUR },
    });
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(body()).toMatch(/Back in/));
    expect(body(), 'it offered to bring him home early').not.toMatch(/Welcome him home/);
    expect(body()).toMatch(/He is out/);
  });

  it('offers to welcome him home once the time has passed', async () => {
    h.turtle = turtle({
      quest: { tier: 'short', startedAt: { toMillis: () => Date.now() - 5 * HOUR }, ms: 2 * HOUR },
    });
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(screen.getByText('Welcome him home')).toBeTruthy());
    fireEvent.click(screen.getByText('Welcome him home'));
    await waitFor(() => expect(body()).toMatch(/complete/i));
    expect(h.calls).toContainEqual(['claim']);
  });

  it('DOES NOT let him home while the server stamp is still in flight', async () => {
    // The one-second window after starting a quest, before the round trip
    // lands. Reading the missing stamp as zero would make every brand-new
    // quest instantly claimable.
    h.turtle = turtle({ quest: { tier: 'epic', startedAt: null, ms: 24 * HOUR } });
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(body()).toMatch(/Away/));
    expect(body()).not.toMatch(/Welcome him home/);
  });
});
