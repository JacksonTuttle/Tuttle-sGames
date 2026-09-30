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
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';

const h = vi.hoisted(() => ({ turtle: null, coins: 500000, calls: [], claim: null, pending: [], push: null, admin: false, email: 'me@example.com' }));

vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }));
vi.mock('../../firebase', () => ({
  db: {},
  // The email is read through a getter so a test can make this account a real
  // admin — which is the only way to exercise "view as player" for real rather
  // than against a stubbed answer.
  auth: { currentUser: { uid: 'me', displayName: 'Me', get email() { return h.email; } } },
}));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => false }));
// `admin: null` hands the question back to the real module, so a test can drive
// the genuine isAdmin/view-as-player wiring instead of a stub of it.
vi.mock('../../utils/social/admin', async (io) => {
  const real = await io();
  return { ...real, isAdmin: (u) => (h.admin === null ? real.isAdmin(u) : h.admin) };
});
vi.mock('../../utils/social/friends', () => ({ setActiveGame: vi.fn(), clearActiveGame: vi.fn() }));
vi.mock('../../utils/economy/coins', () => ({
  STARTING_COINS: 100,
  listenUserCoins: (uid, cb) => { cb({ coins: h.coins }); return () => {}; },
}));
vi.mock('../../utils/turtle/turtle', async (importOriginal) => {
  // The real maths — the screen's numbers have to come from the model, not
  // from a second copy of it written inline in the JSX — and a stubbed wire.
  const real = await importOriginal();
  return {
    ...real,
    // The callback is kept so a test can push a LATER turtle through it, the
    // way the real snapshot listener does after a write lands. Re-rendering
    // alone would not: the subscribe effect is keyed on uid, so it never runs
    // again and the screen would keep the turtle it first saw.
    listenTurtle: (uid, cb) => { h.push = cb; cb(h.turtle); return () => {}; },
    createTurtle: async (uid, d) => { h.calls.push(['create', d]); },
    customizeTurtle: async (uid, d) => { h.calls.push(['look', d]); },
    collectSatchel: async () => { h.calls.push(['collect']); return 1234; },
    startQuest: async (uid, t, tier) => { h.calls.push(['start', tier.id]); },
    claimQuest: async () => {
      h.calls.push(['claim']);
      return h.claim || { coins: 900, mishap: false, lost: 0, tier: real.tierById('day') };
    },
    pendingBattles: async () => h.pending,
    settleBattle: async (uid, b) => {
      h.calls.push(['settle', b.id]);
      return b.attackerWon ? -b.amount : b.amount;
    },
    upgradeTrack: async (uid, t, id, free) => { h.calls.push(['upgrade', id, !!free]); return 2; },
    markAttempt: async () => { h.calls.push(['attempt']); },
    prestigeTurtle: async () => { h.calls.push(['prestige']); return 1; },
    spendArtifact: async (uid, t, id) => { h.calls.push(['artifact', id]); return { id }; },
    // The REAL clamp, so the wording on screen is driven by what the model
    // would actually take off rather than by a made-up number. A stub that
    // always returned a full reduction could never show the clamped case, which
    // is the case that was reported.
    spinRush: async (uid, t, hours) => {
      h.calls.push(['spin', hours]);
      return realSpin.rushedQuestMs(t, hours);
    },
    resolveEscape: async (uid, t, misses) => {
      h.calls.push(['escape', misses]);
      return { freed: misses !== null, coins: misses !== null ? 90000 : 0, tier: real.tierById('epic'), misses };
    },
  };
});

const { default: TurtleTycoonGame } = await import('../../pages/games/turtle/TurtleTycoonGame');
const realModel = await vi.importActual('../../utils/turtle/turtle');
const realSpin = await vi.importActual('../../utils/turtle/turtleSpin');
const realAdmin = await vi.importActual('../../utils/turtle/turtleAdmin');
const { TABS: TAB_LABELS } = await import('../../pages/games/turtle/tycoon/labels');
const realArti = await vi.importActual('../../utils/turtle/turtleArtifacts');
const realRewards = await vi.importActual('../../utils/turtle/turtleRewards');

const HOUR = 3600000;
const turtle = (over = {}) => ({
  uid: 'me', name: 'Shelly', color: 'moss', pattern: 'plates',
  fortune: 1, speed: 1, shell: 1, satchel: 1, quest: null,
  collectedAt: { toMillis: () => Date.now() - 3 * HOUR }, ...over,
});

beforeEach(() => {
  h.turtle = null; h.coins = 500000; h.calls = []; h.claim = null; h.pending = [];
  // The walkthrough's high-water mark lives in localStorage, and jsdom keeps
  // it between tests. Without this the first test to finish the tutorial
  // silently switches the coach off for every test after it.
  window.localStorage.clear();
  // A player with no turtle is now taken straight into the five-minute
  // walkthrough, so every test below would open on that instead of the screen
  // it is about. This is the state all but the very first visit is in: it has
  // been shown once already. The auto-open has its own file — see
  // games/turtle/autoTutorial.test.jsx.
  window.localStorage.setItem('tt.tour.me', '1');
  h.admin = false;
  h.email = 'me@example.com';
});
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
    /**
     * THIS TEST USED TO PASS FOR THE WRONG REASON.
     *
     * It waited for the word "Needs" to appear anywhere on the page — and the
     * text it was matching came from the PRESTIGE button, which said "Needs
     * every track at rank 10" no matter what. Nothing about the upgrade rows
     * was being checked at all, and the moment that button's copy changed the
     * test went red for a completely unrelated reason.
     *
     * Now it looks at the upgrade buttons themselves.
     */
    h.coins = 0;
    render(<TurtleTycoonGame />);
    fireEvent.click(screen.getByText('Upgrades'));
    await waitFor(() => expect(document.querySelectorAll('.tt-upgrade').length).toBeGreaterThan(0));
    const buys = [...document.querySelectorAll('.tt-upgrade button')];
    expect(buys.length, 'no upgrade buttons to check').toBeGreaterThan(0);
    for (const b of buys) {
      expect(b.disabled, `${b.textContent} is buyable with no coins`).toBe(true);
    }
    fireEvent.click(buys[0]);
    expect(h.calls, 'a broke turtle bought an upgrade').toEqual([]);
  });

  it('renders the customise tab', async () => {
    render(<TurtleTycoonGame />);
    fireEvent.click(screen.getByText('Look'));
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
    // The trial is drawn from the road's band, so WHICH minigame appears is
    // not fixed any more - what this case is about is that one of them is on
    // screen by the time the attempt has been recorded.
    await waitFor(() => expect(document.querySelector('.tt-trial-blurb')).toBeTruthy());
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
    // "1 / 3" rather than "Lock 1 / 3": the counter now carries the name of
    // whichever trial was dealt, because with twelve of them a player needs to
    // be told what they are about to be asked to do.
    await waitFor(() => expect(body()).toMatch(/1 \/ 3/));
    expect(document.querySelectorAll('.tt-lives b.on').length).toBe(3);
    // A blurb and something to interact with, whichever trial came up - the
    // bar and needle belong to the lockpick alone now.
    expect(document.querySelector('.tt-trial-blurb')).toBeTruthy();
    expect(document.querySelector('.tt-escape button, .tt-escape .tt-trial-cell'),
      'the trial rendered nothing to tap').toBeTruthy();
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

/**
 * BATTLES. Two screens, and they carry the two halves of a transfer that the
 * security rules cannot join up — so what each one says has to be right, or a
 * player is told they gained coins nobody lost.
 */
describe('meeting another turtle on the road', () => {
  const home = () => turtle({
    quest: { tier: 'short', startedAt: { toMillis: () => Date.now() - 5 * HOUR }, ms: 2 * HOUR },
  });
  const claimWith = (battle, coins) => ({
    coins, mishap: false, lost: 0, tier: real().tierById('day'), battle,
  });
  const real = () => realModel;

  it('MOUNTS the reward card after a fight that was won, and adds both amounts', async () => {
    h.turtle = home();
    h.claim = claimWith(
      { attackerWon: true, amount: 4200, defenderTurtle: 'Bandit', chance: 0.72 }, 900);
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(screen.getByText('Welcome him home')).toBeTruthy());
    fireEvent.click(screen.getByText('Welcome him home'));
    // The haul AND the spoils — they are two writes, and one number to the
    // player. Showing only the haul would make the robbery look free.
    await waitFor(() => expect(body()).toMatch(/\+5,100/));
    expect(body()).toMatch(/Bandit/);
    expect(body()).toMatch(/72%/);
  });

  it('MOUNTS it after a fight that was lost, and shows nothing gained', async () => {
    h.turtle = home();
    h.claim = claimWith(
      { attackerWon: false, amount: 900, defenderTurtle: 'Bandit', chance: 0.3 }, 0);
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(screen.getByText('Welcome him home')).toBeTruthy());
    fireEvent.click(screen.getByText('Welcome him home'));
    await waitFor(() => expect(body()).toMatch(/Robbed on the road/i));
    expect(body()).toMatch(/\+0/);
    expect(body()).toMatch(/went with them/i);
  });

  it('still shows an ordinary completion when nobody was met', async () => {
    h.turtle = home();
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(screen.getByText('Welcome him home')).toBeTruthy());
    fireEvent.click(screen.getByText('Welcome him home'));
    await waitFor(() => expect(body()).toMatch(/complete/i));
    expect(body()).not.toMatch(/Robbed on the road/i);
    expect(body()).not.toMatch(/vs/);
  });
});

describe('fights that happened while the app was shut', () => {
  it('MOUNTS the report, settles every one of them, and nets them up', async () => {
    h.turtle = turtle();
    h.pending = [
      { id: 'b1', attackerWon: true, amount: 3000, attackerTurtle: 'Bandit', defenderTurtle: 'Shelly' },
      { id: 'b2', attackerWon: false, amount: 500, attackerTurtle: 'Nibs', defenderTurtle: 'Shelly' },
    ];
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(body()).toMatch(/2 fights while you were away/i));
    // Settled BEFORE the card is shown. A card the player could dismiss first
    // would be a card they could dismiss to avoid paying.
    expect(h.calls).toContainEqual(['settle', 'b1']);
    expect(h.calls).toContainEqual(['settle', 'b2']);
    expect(body()).toMatch(/-3,000/);
    expect(body()).toMatch(/\+500/);
  });

  it('says nothing at all when there were none', async () => {
    h.turtle = turtle();
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(body()).toMatch(/Shelly/));
    expect(body()).not.toMatch(/while you were away/i);
  });

  it('reports it on the capture screen too, where the rest of the game is hidden', async () => {
    // The captured screen takes over everything. A robbery reported only on
    // the home screen would be invisible to a player whose turtle is in a net.
    h.turtle = turtle({
      quest: { tier: 'epic', startedAt: { toMillis: () => Date.now() - 30 * HOUR }, ms: 24 * HOUR, captured: true },
    });
    h.pending = [
      { id: 'b1', attackerWon: true, amount: 3000, attackerTurtle: 'Bandit', defenderTurtle: 'Shelly' },
    ];
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(body()).toMatch(/while you were away/i));
  });
});

/**
 * THE WALKTHROUGH, on the screen.
 *
 * The step model is pinned in turtleTutorial.test.js; what is checked here is
 * that the screen actually shows it, points at the right control, and — the
 * one with teeth — that finishing the last step makes it go away for good.
 */
describe('the guided first run', () => {
  const fresh = (over = {}) => turtle({
    createdAt: { toMillis: () => Date.now() - HOUR },
    collectedAt: { toMillis: () => Date.now() - HOUR },
    ...over,
  });

  it('MOUNTS the coach for a brand-new turtle, pointing at the satchel', async () => {
    h.turtle = fresh();
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(body()).toMatch(/Empty his satchel/i));
    expect(body()).toMatch(/Step 1 of 4/);
    expect(document.querySelector('.tt-btn.tt-lit')).toBeTruthy();
  });

  it('moves to the quest board after a collection', async () => {
    h.turtle = fresh();
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(body()).toMatch(/Empty his satchel/i));
    fireEvent.click(screen.getByText(/Collect .* coins/));
    await waitFor(() => expect(body()).toMatch(/Send him out/i));
    expect(h.calls).toContainEqual(['collect']);
    expect(document.querySelector('.tt-board.tt-lit')).toBeTruthy();
  });

  it('tells you to wait while he is genuinely away, and points at nothing', async () => {
    h.turtle = fresh({
      quest: { tier: 'short', startedAt: { toMillis: () => Date.now() - 600000 }, ms: 2 * HOUR },
    });
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(body()).toMatch(/Now you wait/i));
    expect(document.querySelector('.tt-lit')).toBeNull();
  });

  it('lights the claim button the moment he is due', async () => {
    h.turtle = fresh({
      quest: { tier: 'short', startedAt: { toMillis: () => Date.now() - 5 * HOUR }, ms: 2 * HOUR },
    });
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(body()).toMatch(/He is back/i));
    expect(document.querySelector('.tt-btn.tt-lit')).toBeTruthy();
  });

  it('DOES NOT SEND YOU BACK TO THE BOARD after the first quest is claimed', async () => {
    // The bug the whole milestone model exists to prevent: a claimed quest
    // leaves the document identical to one that never left home, so a purely
    // derived coach walks you to "bring him home" and then straight back to
    // "send him out".
    h.turtle = fresh({
      quest: { tier: 'short', startedAt: { toMillis: () => Date.now() - 5 * HOUR }, ms: 2 * HOUR },
    });
    h.claim = { coins: 900, tier: realModel.tierById('short') };
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(screen.getByText('Welcome him home')).toBeTruthy());
    fireEvent.click(screen.getByText('Welcome him home'));
    await waitFor(() => expect(h.calls).toContainEqual(['claim']));

    // The listener now reports him home with nothing to show for it — quest
    // cleared, collectedAt moved. Byte for byte a turtle who never left.
    act(() => h.push(fresh({ collectedAt: { toMillis: () => Date.now() - 1000 } })));
    await waitFor(() => expect(body()).toMatch(/Spend it on him/i));
    // Scoped to the coach on purpose. The daily wheel also says "Send him out
    // first" when he is home, so a whole-page negative match here would be
    // checking the wrong element and would fail for a reason that has nothing
    // to do with the walkthrough.
    expect(document.querySelector('.tt-coach').textContent).not.toMatch(/Send him out/i);
  });

  it('goes away for good once he has been upgraded', async () => {
    h.turtle = fresh({ fortune: 2 });
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(body()).toMatch(/Shelly/));
    expect(document.querySelector('.tt-coach')).toBeNull();
  });

  it('goes away when it is skipped, and STAYS away on the next mount', async () => {
    // Skipping is finishing. A tutorial that comes back after the × is a
    // tutorial nobody trusts the × on.
    h.turtle = fresh();
    const { unmount } = render(<TurtleTycoonGame />);
    await waitFor(() => expect(document.querySelector('.tt-coach')).toBeTruthy());
    fireEvent.click(screen.getByText('Skip'));
    await waitFor(() => expect(document.querySelector('.tt-coach')).toBeNull());

    unmount();
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(body()).toMatch(/Shelly/));
    expect(document.querySelector('.tt-coach')).toBeNull();
  });

  it('offers to switch tabs only when you are not already there', async () => {
    h.turtle = fresh();
    render(<TurtleTycoonGame />);
    // Step 1 lives on the Quests tab, which is where you start.
    await waitFor(() => expect(body()).toMatch(/Empty his satchel/i));
    expect(screen.queryByText('Take me there')).toBeNull();
    // The upgrade step lives on another tab, so the offer appears.
    fireEvent.click(screen.getByText('Upgrades'));
    await waitFor(() => expect(screen.getByText('Take me there')).toBeTruthy());
    fireEvent.click(screen.getByText('Take me there'));
    await waitFor(() => expect(screen.queryByText('Take me there')).toBeNull());
  });
});

/**
 * MILESTONES, FREE RANKS AND FOUND LOOKS, on the screen.
 *
 * The model is pinned in turtleRewards.test.js. What matters here is that the
 * free rank is only OFFERED when one has actually been earned — a button that
 * appears without one would send every player into a write the server refuses,
 * which reads as the game being broken rather than as a rule working.
 */
describe('milestones and free ranks', () => {
  const rich = (over = {}) => turtle({ lifetime: 150000, tokensUsed: 0, cosmetics: [], ...over });

  it('MOUNTS the milestone panel and shows what is next', async () => {
    h.turtle = turtle({ lifetime: 50000 });
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(screen.getByText('Upgrades')).toBeTruthy());
    fireEvent.click(screen.getByText('Upgrades'));
    await waitFor(() => expect(body()).toMatch(/Brought home/i));
    expect(body()).toMatch(/First Fortune/);
    expect(body()).toMatch(/50,000 more/);
  });

  it('offers a free rank once one is earned', async () => {
    h.turtle = rich();
    render(<TurtleTycoonGame />);
    fireEvent.click(screen.getByText('Upgrades'));
    await waitFor(() => expect(body()).toMatch(/1 free rank/i));
    expect(screen.getAllByText(/Use a free rank/).length).toBe(4);
  });

  it('DOES NOT OFFER ONE THAT HAS NOT BEEN EARNED', async () => {
    h.turtle = turtle({ lifetime: 50000 });
    render(<TurtleTycoonGame />);
    fireEvent.click(screen.getByText('Upgrades'));
    await waitFor(() => expect(body()).toMatch(/Brought home/i));
    expect(screen.queryByText(/Use a free rank/)).toBeNull();
  });

  it('does not offer one that has already been spent', async () => {
    h.turtle = rich({ tokensUsed: 1 });
    render(<TurtleTycoonGame />);
    fireEvent.click(screen.getByText('Upgrades'));
    await waitFor(() => expect(body()).toMatch(/Brought home/i));
    expect(screen.queryByText(/Use a free rank/)).toBeNull();
  });

  it('spends it as a free upgrade rather than a bought one', async () => {
    h.turtle = rich();
    render(<TurtleTycoonGame />);
    fireEvent.click(screen.getByText('Upgrades'));
    await waitFor(() => expect(screen.getAllByText(/Use a free rank/).length).toBe(4));
    fireEvent.click(screen.getAllByText(/Use a free rank/)[0]);
    await waitFor(() => expect(h.calls).toContainEqual(['upgrade', 'fortune', true]));
  });
});

describe('found looks', () => {
  it('shows locked ones, greyed, rather than hiding them', async () => {
    // A wardrobe with gaps is a reason to send him out again; one you cannot
    // see is not a wardrobe.
    h.turtle = turtle({ cosmetics: [] });
    render(<TurtleTycoonGame />);
    fireEvent.click(screen.getByText('Look'));
    await waitFor(() => expect(document.querySelector('.tt-swatch.locked')).toBeTruthy());
    expect(body()).toMatch(/0 of 9 rare looks found/);
  });

  it('unlocks the one he found, and only that one', async () => {
    h.turtle = turtle({ cosmetics: ['jade'] });
    render(<TurtleTycoonGame />);
    fireEvent.click(screen.getByText('Look'));
    await waitFor(() => expect(body()).toMatch(/1 of 9 rare looks found/));
    const locked = document.querySelectorAll('.tt-swatch.locked, .tt-pattern.locked');
    expect(locked.length).toBe(8);
  });

  it('MOUNTS the chest card when a quest turns one up', async () => {
    h.turtle = turtle({
      quest: { tier: 'short', startedAt: { toMillis: () => Date.now() - 5 * HOUR }, ms: 2 * HOUR },
    });
    h.claim = {
      coins: 900, tier: realModel.tierById('short'),
      chest: { id: 'jade', kind: 'color', name: 'Jade' },
    };
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(screen.getByText('Welcome him home')).toBeTruthy());
    fireEvent.click(screen.getByText('Welcome him home'));
    await waitFor(() => expect(body()).toMatch(/A chest on the road/i));
    expect(body()).toMatch(/Jade/);
    expect(body()).toMatch(/coins cannot\s*buy this one/i);
  });
});

/**
 * PRESTIGE, on the screen.
 *
 * The button is the whole risk here: it throws away ten million coins of
 * upgrades. It must be impossible to reach for a turtle who is not ready, and
 * impossible to hit without being told exactly what is lost and what is kept.
 */
describe('prestige', () => {
  // Prestige asks for the WHOLE game maxed now — four turtle tracks and the
  // tiger's three claws — so a fixture that stops at the turtle no longer
  // reaches the panel it is testing.
  const topped = (over = {}) => turtle({
    fortune: 10, speed: 10, shell: 10, satchel: 10,
    huntName: 'Rajah', huntPower: 10, huntSpeed: 10, huntFury: 10,
    ...over,
  });
  const openUpgrades = async () => {
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(screen.getByText('Upgrades')).toBeTruthy());
    fireEvent.click(screen.getByText('Upgrades'));
    await waitFor(() => expect(document.querySelector('.tt-prestige')).toBeTruthy());
  };

  it('MOUNTS the panel from the start, so the road has a visible end', async () => {
    h.turtle = turtle();
    await openUpgrades();
    expect(body()).toMatch(/Prestige/);
    expect(body()).toMatch(/Max every track/i);
  });

  it('DOES NOT LET AN UNREADY TURTLE DO IT, and says which track', async () => {
    // The button used to print one fixed sentence whatever was wrong — which
    // is how a hidden requirement went undiscovered: a player with every track
    // at rank 10 was told to get every track to rank 10.
    h.turtle = topped({ satchel: 9 });
    await openUpgrades();
    // By class, not by text: "Satchel" also labels the track row above it, and
    // getByText refuses an ambiguous match.
    const btn = document.querySelector('.tt-prestige-btn');
    expect(btn.disabled).toBe(true);
    expect(btn.textContent, 'it does not name the track that is short')
      .toMatch(/Satchel/);
  });

  it('SAYS TO BRING HIM HOME when that is the actual problem', async () => {
    h.turtle = topped({ quest: { tier: 'epic', ms: 1, startedAt: null } });
    await openUpgrades();
    const btn = [...document.querySelectorAll('.tt-prestige-btn')][0];
    expect(btn, 'no prestige button at all').toBeTruthy();
    expect(btn.textContent, 'it blamed the ranks for a turtle who is out')
      .toMatch(/home/i);
  });

  it('OFFERS IT TO A MAXED TURTLE WHOSE TIGER IS UNTOUCHED', async () => {
    // The reported bug. Prestige used to require the tiger's claws too, and
    // nothing on screen ever said so.
    h.turtle = topped({ huntPower: 1, huntSpeed: 1, huntFury: 1 });
    await openUpgrades();
    expect(screen.getByText('Prestige 1').disabled,
      'a maxed turtle is still blocked by the tiger').toBe(false);
  });

  it('offers it once every track is maxed', async () => {
    h.turtle = topped();
    await openUpgrades();
    expect(screen.getByText('Prestige 1').disabled).toBe(false);
  });

  it('asks first, and says what is lost AND what is kept', async () => {
    h.turtle = topped();
    await openUpgrades();
    fireEvent.click(screen.getByText('Prestige 1'));
    await waitFor(() => expect(body()).toMatch(/Send Shelly round again/i));
    expect(body()).toMatch(/back to rank 1/i);
    expect(body()).toMatch(/keeps everything he has ever brought home/i);
    expect(body()).toMatch(/1\.25×/);
    expect(body()).toMatch(/cannot be undone/i);
    // And nothing has happened yet.
    expect(h.calls).not.toContainEqual(['prestige']);
  });

  it('does it only after the confirm', async () => {
    h.turtle = topped();
    await openUpgrades();
    fireEvent.click(screen.getByText('Prestige 1'));
    await waitFor(() => expect(body()).toMatch(/cannot be undone/i));
    fireEvent.click(screen.getByText('Prestige 1', { selector: 'button.golf-btn' }));
    await waitFor(() => expect(h.calls).toContainEqual(['prestige']));
  });

  it('backs out cleanly', async () => {
    h.turtle = topped();
    await openUpgrades();
    fireEvent.click(screen.getByText('Prestige 1'));
    await waitFor(() => expect(body()).toMatch(/cannot be undone/i));
    fireEvent.click(screen.getByText('Not yet'));
    await waitFor(() => expect(body()).not.toMatch(/cannot be undone/i));
    expect(h.calls).not.toContainEqual(['prestige']);
  });

  it('shows the multiplier a prestiged turtle already has', async () => {
    h.turtle = turtle({ prestige: 2 });
    await openUpgrades();
    expect(body()).toMatch(/1\.45× on everything/i);
  });

  it('says there is nothing above the top of the ladder', async () => {
    // Derived from the constant: the ladder went from five rungs to
    // twenty-five, and a hard-coded 5 would have kept passing while testing a
    // level in the middle of the ladder rather than the end of it.
    const { MAX_PRESTIGE } = await import('../../utils/turtle/turtle');
    h.turtle = topped({ prestige: MAX_PRESTIGE });
    await openUpgrades();
    expect(body()).toMatch(/nothing above this/i);
    expect(screen.queryByText(new RegExp(`^Prestige ${MAX_PRESTIGE + 1}$`))).toBeNull();
  });

  it('NEVER PRINTS THE TOP OF THE LADDER, which is the whole point of hiding it', async () => {
    /**
     * "Can we make it so that the user doesn't know what the max prestige
     * level is, so it is like unknown." The panel used to render
     * `{level} / {MAX_PRESTIGE}` - so every player learned the length of the
     * ladder from the main screen, at a glance, without looking for it.
     *
     * Checked at a level that is NOT the top, because at the top the number
     * is legitimately on screen as the level itself.
     */
    h.turtle = topped({ prestige: 12 });
    await openUpgrades();
    // The row itself, not the whole screen: a blanket search for the number
    // matches a coin balance of 500,000 and would fail on a player's wallet.
    const rank = document.querySelector('.tt-prestige .tt-rank');
    expect(rank, 'the prestige row is gone').toBeTruthy();
    expect(rank.textContent.trim(), 'the row still says how long the ladder is')
      .toBe('12');
  });
});

describe('a free rank with nowhere to go', () => {
  it('does not tell a maxed turtle to spend one on a track below', async () => {
    // Every track is full, so there is no track below. This is exactly the
    // state a player about to prestige is in, which makes it the moment most
    // people read that line.
    h.turtle = turtle({
      fortune: 10, speed: 10, shell: 10, satchel: 10, lifetime: 150000, tokensUsed: 0,
    });
    render(<TurtleTycoonGame />);
    fireEvent.click(screen.getByText('Upgrades'));
    await waitFor(() => expect(body()).toMatch(/1 free rank/i));
    expect(body()).toMatch(/keeps until he goes round again/i);
    expect(body()).not.toMatch(/Spend one on any track below/i);
  });

  it('still says it when there IS somewhere to spend it', async () => {
    h.turtle = turtle({ lifetime: 150000, tokensUsed: 0 });
    render(<TurtleTycoonGame />);
    fireEvent.click(screen.getByText('Upgrades'));
    await waitFor(() => expect(body()).toMatch(/1 free rank/i));
    expect(body()).toMatch(/Spend one on any track below/i);
  });
});

/**
 * THE DAILY WHEEL, on the screen.
 *
 * The order of operations is the whole thing here. The prize is chosen, the
 * WRITE goes second, and the animation starts only once the server has taken
 * it — spinning first and writing after would show somebody twelve hours and
 * then take it back if the write failed, which is the worst possible way to
 * lose a daily reward.
 */
describe('the daily wheel', () => {
  const HOUR_MS = 3600000;
  /**
   * THE PRIZE, read off its own element.
   *
   * Matching /off his trip/ against the whole body looks like the obvious
   * check and is not one: the panel's idle copy reads "Up to 12 hours off his
   * trip", so that phrase is on screen BEFORE anything is spun. A waitFor on it
   * returns immediately and every assertion after it runs against a wheel that
   * has not started turning.
   */
  const won = () => document.querySelector('.tt-spin-won');
  const waitForPrize = () => waitFor(() => expect(won()).toBeTruthy(), { timeout: 6000 });
  const away = (over = {}) => turtle({
    quest: { tier: 'epic', startedAt: { toMillis: () => Date.now() - 2 * HOUR_MS }, ms: 24 * HOUR_MS },
    ...over,
  });

  it('MOUNTS, and is spinnable while he is out', async () => {
    h.turtle = away();
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(document.querySelector('.tt-wheel')).toBeTruthy());
    expect(screen.getByText('Spin').disabled).toBe(false);
  });

  it('IS NOT ON THE SCREEN AT ALL WHILE HE IS HOME', async () => {
    // It used to sit there saying "Send him out first", on the argument that a
    // greyed button with no explanation is the most annoying thing a daily
    // reward can do. True — but the wheel takes hours off a trip, so with no
    // trip running it is not a reward being withheld, it is a reward with
    // nothing to apply to, and explaining that to somebody looking at a turtle
    // sitting at home is answering a question they did not ask.
    h.turtle = turtle();          // at home
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(body()).toMatch(/Shelly/));
    expect(document.querySelector('.tt-spin')).toBeNull();
    expect(body()).not.toMatch(/Daily spin/i);
  });

  it('IS NOT ON THE SCREEN ONCE IT HAS BEEN SPUN TODAY', async () => {
    // Done, and a day away. A countdown to a wheel is not something anybody is
    // waiting on.
    h.turtle = away({ rushedAt: { toMillis: () => Date.now() - HOUR_MS } });
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(body()).toMatch(/Shelly/));
    expect(document.querySelector('.tt-spin')).toBeNull();
  });

  it('comes back when the day is up', async () => {
    // The other side of the boundary, on the screen. Without it a cooldown
    // read the wrong way round would hide the wheel for good and the two cases
    // above would still pass.
    h.turtle = away({
      rushedAt: { toMillis: () => Date.now() - (realSpin.SPIN_COOLDOWN_MS + 60000) },
    });
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(document.querySelector('.tt-spin')).toBeTruthy());
    expect(screen.getByText('Spin').disabled).toBe(false);
  });

  /**
   * IT IS GONE WHENEVER IT CANNOT BE TURNED.
   *
   * These two used to assert the opposite — that the panel STAYED for a quest
   * already home and for a captured turtle, on the argument that the player was
   * about to act and the spin was still live. They are not and it is not:
   * collecting and escaping both clear the quest, so the spin can never be
   * spent on it. Reported from the phone, where the wheel is most of a screen:
   * it takes up a lot of room and cannot be used.
   */
  it('IS GONE ONCE HE IS HOME — collecting ends the trip anyway', async () => {
    h.turtle = turtle({
      quest: { tier: 'short', startedAt: { toMillis: () => Date.now() - 5 * HOUR_MS }, ms: 2 * HOUR_MS },
    });
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(document.querySelector('.tt-tabs')).toBeTruthy());
    expect(document.querySelector('.tt-spin'), 'the wheel is still taking up the screen')
      .toBeNull();
    // And it is gone rather than merely quiet: no leftover explanation either.
    expect(body()).not.toMatch(/already home — no time left/i);
  });

  it('IS GONE ON A GRAND ROAD, which the wheel never reached', async () => {
    // The longest one to sit through: a grand road runs for up to three days,
    // and NO_WHEEL_TIERS means the wheel was never on offer for a minute of it.
    h.turtle = away({ quest: { tier: 'leviathan', startedAt: { toMillis: () => Date.now() - HOUR_MS }, ms: 72 * HOUR_MS } });
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(document.querySelector('.tt-tabs')).toBeTruthy());
    expect(document.querySelector('.tt-spin'), 'the wheel showed up on a grand road')
      .toBeNull();
  });

  it('DOES NOT VANISH MID-SPIN, which is what taking the spin would otherwise do', async () => {
    // The trap in hiding it. The prize is WRITTEN before the wheel animates —
    // deliberately, so a failed write cannot show somebody twelve hours and
    // then take them back — and that write is exactly what makes the panel's
    // own test say "already spun today". Hide on that alone and the wheel is
    // snatched away the instant it is used, so nobody ever sees what they won.
    // A FIXED start stamp, which is what Firestore actually returns. The shared
    // `away` helper recomputes its `toMillis` from the clock on every read, so
    // the same quest reports a different start each time it is asked — fine for
    // a countdown, useless for asking "is this still the trip the prize was won
    // on".
    const START = Date.now() - 2 * HOUR_MS;
    const onTrip = (over = {}) => turtle({
      quest: { tier: 'epic', startedAt: { toMillis: () => START }, ms: 24 * HOUR_MS },
      ...over,
    });
    h.turtle = onTrip();
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(screen.getByText('Spin')).toBeTruthy());
    fireEvent.click(screen.getByText('Spin'));
    await waitFor(() => expect(h.calls.some(c => c[0] === 'spin')).toBe(true));

    // The listener now reports the turtle with the stamp the write just set —
    // the state that would hide the panel. It must still be there.
    const written = h.calls.find(c => c[0] === 'spin')[1];
    act(() => h.push(onTrip({ rushedAt: { toMillis: () => Date.now() } })));
    expect(document.querySelector('.tt-spin'), 'the wheel vanished mid-spin').toBeTruthy();
    await waitForPrize();
    expect(won().textContent).toMatch(new RegExp(`^${written} hours?`));
    expect(document.querySelector('.tt-spin'), 'the prize vanished before it was read').toBeTruthy();
  }, 20000);

  /**
   * REPORTED: "6 hours off the trip but it didn't take any time off."
   *
   * The maths was right — a six-hour prize on a trip with two hours left takes
   * the two hours and finishes it. The PANEL was not: it announced the wheel's
   * number and nothing else, so a player read "6 hours off his trip", looked at
   * a clock that had moved by two, and reasonably concluded the wheel had done
   * nothing.
   */
  it('SAYS WHAT ACTUALLY CAME OFF when the prize is bigger than the trip', async () => {
    // FORTY-FIVE MINUTES LEFT, which is less than the smallest prize on the
    // wheel — so whatever it lands on, the clamped case is the one under test
    // and the assertion below has no branch to hide in.
    const START = Date.now() - (24 * HOUR_MS - 45 * 60000);
    h.turtle = turtle({
      quest: { tier: 'epic', startedAt: { toMillis: () => START }, ms: 24 * HOUR_MS },
    });
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(screen.getByText('Spin')).toBeTruthy());
    fireEvent.click(screen.getByText('Spin'));
    await waitFor(() => expect(h.calls.some(c => c[0] === 'spin')).toBe(true));
    await waitForPrize();

    const hours = h.calls.find(c => c[0] === 'spin')[1];
    const text = won().textContent;
    // The prize is still named — it is what the wheel landed on, and hiding it
    // would be a different lie.
    expect(text, 'the prize it landed on is not mentioned').toMatch(new RegExp(`${hours} hour`));
    expect(text, `announced ${hours}h on a trip with 45m left and said nothing about it`)
      .toMatch(/more than the trip had left/i);
    expect(text, 'it does not say he is home').toMatch(/home/i);
  }, 20000);

  it('SAYS THE PLAIN THING when the whole prize fits', async () => {
    // The common case must not gain a caveat it does not need.
    const START = Date.now() - 2 * HOUR_MS;                     // 22 hours left
    h.turtle = turtle({
      quest: { tier: 'epic', startedAt: { toMillis: () => START }, ms: 24 * HOUR_MS },
    });
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(screen.getByText('Spin')).toBeTruthy());
    fireEvent.click(screen.getByText('Spin'));
    await waitFor(() => expect(h.calls.some(c => c[0] === 'spin')).toBe(true));
    await waitForPrize();
    expect(won().textContent).toMatch(/off his trip/);
    expect(won().textContent, 'it warned about a clamp that did not happen')
      .not.toMatch(/more than the trip had left/i);
  }, 20000);

  it('DOES NOT CARRY A PRIZE OVER ONTO THE NEXT TRIP', async () => {
    // The result outlives the panel's own visibility test, so it has to be
    // tied to the trip it was won on. Otherwise a turtle sent straight back out
    // shows the last quest's winnings over a wheel that cannot be spun.
    const START = Date.now() - 2 * HOUR_MS;
    h.turtle = turtle({
      quest: { tier: 'epic', startedAt: { toMillis: () => START }, ms: 24 * HOUR_MS },
    });
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(screen.getByText('Spin')).toBeTruthy());
    fireEvent.click(screen.getByText('Spin'));
    await waitForPrize();

    // Home, then out again on a NEW trip, still inside the cooldown.
    const LATER = Date.now();
    act(() => h.push(turtle({ rushedAt: { toMillis: () => LATER } })));
    expect(document.querySelector('.tt-spin'), 'the prize outlived the trip').toBeNull();
    act(() => h.push(turtle({
      rushedAt: { toMillis: () => LATER },
      quest: { tier: 'epic', startedAt: { toMillis: () => LATER }, ms: 24 * HOUR_MS },
    })));
    expect(document.querySelector('.tt-spin'), 'the old prize followed him out').toBeNull();
  }, 20000);

  it('writes the prize BEFORE it animates, and shows what it won', async () => {
    h.turtle = away();
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(screen.getByText('Spin')).toBeTruthy());
    fireEvent.click(screen.getByText('Spin'));
    await waitFor(() => expect(h.calls.some(c => c[0] === 'spin')).toBe(true));
    // Whatever it landed on is what was written — never a different number.
    const written = h.calls.find(c => c[0] === 'spin')[1];
    expect(realSpin.SPIN_PRIZES.map(p => p.hours)).toContain(written);
    await waitForPrize();
    expect(won().textContent).toMatch(new RegExp(`^${written} hours?`));
  });

  it('cannot be spun twice in one go', async () => {
    // Targeted by class rather than by label: "Spinning…" appears on both the
    // button and the note beneath it, so getByText would be ambiguous — and
    // an ambiguous query fails for a reason that has nothing to do with
    // double-spinning.
    h.turtle = away();
    render(<TurtleTycoonGame />);
    const btn = () => document.querySelector('.tt-spin-btn');
    await waitFor(() => expect(btn().disabled).toBe(false));
    fireEvent.click(btn());
    await waitFor(() => expect(btn().disabled).toBe(true));
    fireEvent.click(btn());
    fireEvent.click(btn());
    await waitForPrize();
    expect(h.calls.filter(c => c[0] === 'spin')).toHaveLength(1);
  });

  it('stays quiet while he is captured — that screen has its own job', async () => {
    h.turtle = turtle({
      quest: {
        tier: 'epic', startedAt: { toMillis: () => Date.now() - 30 * HOUR_MS },
        ms: 24 * HOUR_MS, captured: true,
      },
    });
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(body()).toMatch(/has been taken/i));
    expect(document.querySelector('.tt-spin')).toBeNull();
  });
});

/**
 * THE ADMIN TEST PANEL.
 *
 * It writes states ordinary players are refused, so the assertion that matters
 * most is the negative one: a player must never see it. The rest is that every
 * group of shortcuts is actually reachable, because a button behind a
 * collapsed panel that never opens is a button that does not exist.
 */
describe('the admin test panel', () => {
  it('IS INVISIBLE TO AN ORDINARY PLAYER', async () => {
    h.admin = false;
    h.turtle = turtle();
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(body()).toMatch(/Shelly/));
    expect(document.querySelector('.tt-admin')).toBeNull();
    expect(body()).not.toMatch(/Test panel/i);
  });

  it('MOUNTS for an admin, collapsed', async () => {
    h.admin = true;
    h.turtle = turtle();
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(document.querySelector('.tt-admin')).toBeTruthy());
    // Collapsed: it is scaffolding, and should never be the first thing seen.
    expect(document.querySelector('.tt-admin-btn')).toBeNull();
  });

  it('opens to every group of shortcuts', async () => {
    h.admin = true;
    h.turtle = turtle();
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(document.querySelector('.tt-admin')).toBeTruthy());
    fireEvent.click(screen.getByText(/Test panel/));
    await waitFor(() => expect(document.querySelector('.tt-admin-btn')).toBeTruthy());
    for (const g of realAdmin.ADMIN_GROUPS) expect(body()).toMatch(new RegExp(g));
    // ALL THREE lists. The panel renders the turtle's actions, one seeder per
    // road, and the kit ones — separate exports because turtleAdmin holds an
    // invariant the kit grant cannot satisfy (it writes the user document,
    // where the inventory lives). Counting one list would let another silently
    // vanish, which is how the road seeders would go missing.
    const gearAdmin = await import('../../utils/economy/gearAdmin');
    // NOT the sandbox's buttons. The trial sandbox shares this button style
    // but is not a shortcut action - counting its twelve trials and five band
    // buttons here would turn "a whole list went missing" into a number that
    // moves whenever a minigame is added.
    expect(document.querySelectorAll('.tt-admin-btn:not(.tt-sandbox-btn)').length).toBe(
      realAdmin.ADMIN_ACTIONS.length
      + realAdmin.QUEST_SEED_ACTIONS.length
      + gearAdmin.GEAR_ADMIN_ACTIONS.length);
    for (const a of gearAdmin.GEAR_ADMIN_ACTIONS) expect(body()).toContain(a.label);
  });

  it('CAN FINISH EVERY ROAD ON THE BOARD, including the ones measured in days', async () => {
    // The point of the seeders. A road that can only be reached by waiting out
    // its real duration is a road nobody tests — and three of them now take
    // between a day and a half and three days.
    h.admin = true;
    h.turtle = turtle();
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(document.querySelector('.tt-admin')).toBeTruthy());
    fireEvent.click(screen.getByText(/Test panel/));
    await waitFor(() => expect(document.querySelector('.tt-admin-btn')).toBeTruthy());

    const t = await import('../../utils/turtle/turtle');
    for (const tier of t.QUEST_TIERS) {
      expect(body(), `no way to finish ${tier.id}`).toContain(tier.name);
    }
    // Generated, not hand-listed — that is what keeps a new road from arriving
    // untestable, which is exactly how the grand ones did.
    expect(realAdmin.QUEST_SEED_ACTIONS.map(a => a.id).sort())
      .toEqual(t.QUEST_TIERS.map(q => `finish_${q.id}`).sort());
  });

  /**
   * VIEW AS PLAYER, and the reason this needs its own cases.
   *
   * The screen asked isRealAdmin, which ignores the preview toggle BY DESIGN —
   * it exists so the toggle in Settings stays reachable while the preview is
   * on. Everything else is supposed to ask isAdmin. Getting it the wrong way
   * round left a row of buttons that write states no player can reach sitting
   * on the screen throughout a preview whose entire job is to show what
   * everybody else sees.
   *
   * Driven through the REAL module rather than a stub of it: a mocked isAdmin
   * would answer whatever the test told it to and would have agreed with the
   * broken screen just as readily as the fixed one.
   */
  describe('with an admin previewing the app as a player', () => {
    const asRealAdmin = async () => {
      const { ADMIN_EMAILS } = await import('../../utils/social/admin');
      h.admin = null;                 // use the real isAdmin
      h.email = ADMIN_EMAILS[0];
    };

    it('HIDES THE TEST PANEL while view-as-player is on', async () => {
      await asRealAdmin();
      const { setViewingAsPlayer } = await import('../../utils/social/admin');
      setViewingAsPlayer(true);
      h.turtle = turtle();
      render(<TurtleTycoonGame />);
      await waitFor(() => expect(body()).toMatch(/Shelly/));
      expect(document.querySelector('.tt-admin')).toBeNull();
      expect(body()).not.toMatch(/Test panel/i);
    });

    it('shows it again once the preview is switched off', async () => {
      // The other side of the boundary. Without it, a screen that had simply
      // dropped its admin panel altogether would pass the case above.
      await asRealAdmin();
      const { setViewingAsPlayer } = await import('../../utils/social/admin');
      setViewingAsPlayer(false);
      h.turtle = turtle();
      render(<TurtleTycoonGame />);
      await waitFor(() => expect(document.querySelector('.tt-admin')).toBeTruthy());
    });

    it('hides it on the capture screen too, which has its own copy', async () => {
      // Two render paths, two chances to get it wrong — and the capture screen
      // is the one an admin is most likely to be looking at.
      await asRealAdmin();
      const { setViewingAsPlayer } = await import('../../utils/social/admin');
      setViewingAsPlayer(true);
      h.turtle = turtle({
        quest: { tier: 'epic', startedAt: { toMillis: () => Date.now() - 30 * HOUR }, ms: 24 * HOUR, captured: true },
      });
      render(<TurtleTycoonGame />);
      await waitFor(() => expect(body()).toMatch(/has been taken/i));
      expect(document.querySelector('.tt-admin')).toBeNull();
    });

    it('leaves an ordinary player exactly as they were', async () => {
      h.admin = null;
      h.email = 'someone@example.com';
      h.turtle = turtle();
      render(<TurtleTycoonGame />);
      await waitFor(() => expect(body()).toMatch(/Shelly/));
      expect(document.querySelector('.tt-admin')).toBeNull();
    });
  });

  it('shows on the capture screen too, which is where it is most needed', async () => {
    h.admin = true;
    h.turtle = turtle({
      quest: { tier: 'epic', startedAt: { toMillis: () => Date.now() - 30 * HOUR }, ms: 24 * HOUR, captured: true },
    });
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(body()).toMatch(/has been taken/i));
    expect(document.querySelector('.tt-admin')).toBeTruthy();
  });
});

/**
 * THE WORK GATE, on the screen.
 *
 * A rank now costs coins AND proof the turtle did the work, which means the
 * Upgrades tab can be full of buttons a rich player cannot press. A locked
 * button with no explanation is the fastest way to make somebody think the
 * game is broken, so what is checked here is that it always says why.
 */
describe('ranks are earned as well as bought', () => {
  const openUpgrades = async () => {
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(screen.getByText('Upgrades')).toBeTruthy());
    fireEvent.click(screen.getByText('Upgrades'));
    await waitFor(() => expect(body()).toMatch(/Fortune/));
  };

  it('LOCKS A RANK THE TURTLE HAS NOT EARNED, however many coins are in hand', async () => {
    h.turtle = turtle({ lifetime: 0 });
    h.coins = 99999999;
    await openUpgrades();
    expect(body()).toMatch(/more brought home/i);
    expect(body()).toMatch(/earned as well as bought/i);
    expect(screen.getAllByText(/more brought home/i)[0].closest('button').disabled).toBe(true);
  });

  it('opens it once the work is done', async () => {
    h.turtle = turtle({ lifetime: 5000 });
    h.coins = 99999999;
    await openUpgrades();
    expect(body()).not.toMatch(/more brought home/i);
    expect(screen.getAllByText(/Upgrade — /)[0].closest('button').disabled).toBe(false);
  });

  it('still says when it is the COINS that are short, not the work', async () => {
    // Two different reasons, and telling them apart is the whole point of
    // spelling either of them out.
    h.turtle = turtle({ lifetime: 5000 });
    h.coins = 0;
    await openUpgrades();
    expect(body()).toMatch(/Needs/);
    expect(body()).not.toMatch(/more brought home/i);
  });

  it('does not offer a free rank as a way past the gate', async () => {
    // A milestone token pays the coins, never the work.
    h.turtle = turtle({ lifetime: 0, tokensUsed: 0 });
    await openUpgrades();
    expect(screen.queryByText(/Use a free rank/)).toBeNull();
  });
});

/**
 * ARTIFACTS, on the screen.
 *
 * Every one is shown whether it has been found or not, because half the pull
 * of a chest is knowing what is still out there. The assertions past that are
 * about the four different reasons one can be unusable — a greyed button that
 * does not say which teaches a player nothing.
 */
describe('the Finds tab', () => {
  const openFinds = async () => {
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(screen.getByText('Finds')).toBeTruthy());
    fireEvent.click(screen.getByText('Finds'));
    await waitFor(() => expect(document.querySelector('.tt-arti')).toBeTruthy());
  };

  it('MOUNTS, and lists every artifact including the ones not found', async () => {
    h.turtle = turtle({ artifacts: [] });
    await openFinds();
    for (const a of realArti.ARTIFACTS) expect(body()).toMatch(new RegExp(a.name));
    expect(body()).toMatch(/0 \/ 5/);
    expect(document.querySelectorAll('.tt-arti-card.locked').length).toBe(5);
  });

  it('offers only the ones he has found', async () => {
    h.turtle = turtle({ artifacts: ['ward'] });
    await openFinds();
    expect(body()).toMatch(/1 \/ 5/);
    expect(document.querySelectorAll('.tt-arti-card.locked').length).toBe(4);
    expect(screen.getAllByText('Use it')).toHaveLength(1);
  });

  it('uses one', async () => {
    h.turtle = turtle({ artifacts: ['ward'] });
    await openFinds();
    fireEvent.click(screen.getByText('Use it'));
    await waitFor(() => expect(h.calls).toContainEqual(['artifact', 'ward']));
  });

  it('SAYS WHY when one cannot be used, rather than greying out in silence', async () => {
    h.turtle = turtle({
      artifacts: ['ward', 'staff'],
      wardAt: { toMillis: () => Date.now() },
    });
    await openFinds();
    expect(body()).toMatch(/Resting/i);
    // The staff needs a quest, and he is at home.
    expect(body()).toMatch(/not on a quest/i);
  });

  it('shows a charm that is already hung, and will not hang it twice', async () => {
    h.turtle = turtle({ artifacts: ['ward'], charms: { ward: true } });
    await openFinds();
    expect(body()).toMatch(/Hung on his next quest/i);
    expect(screen.getByText('Ready to go').disabled).toBe(true);
  });

  it('MOUNTS the chest card when a quest turns up an artifact', async () => {
    h.turtle = turtle({
      quest: { tier: 'short', startedAt: { toMillis: () => Date.now() - 5 * HOUR }, ms: 2 * HOUR },
    });
    h.claim = {
      coins: 900, tier: realModel.tierById('short'),
      chest: { ...realArti.ARTIFACTS[4], slot: 'artifact' },
    };
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(screen.getByText('Welcome him home')).toBeTruthy());
    fireEvent.click(screen.getByText('Welcome him home'));
    await waitFor(() => expect(body()).toMatch(/A chest on the road/i));
    expect(body()).toMatch(/Golden Staff/);
    expect(body()).toMatch(/Finds tab/i);
  });

  /**
   * A FOUND LOOK HAS TO LEAVE A TRACE SOMEWHERE THAT SAYS "FOUND".
   *
   * This is the reported bug. A chest handed a player Ember, the card said so,
   * and the only screen in the game that counts found things read 0 / 5 —
   * because it counted artifacts and a rare shell is not one. The shell was in
   * the wardrobe as one more tappable square among twelve, unnamed. From the
   * player's side that is indistinguishable from having been given nothing,
   * and that is exactly what they reported.
   */
  it('COUNTS RARE LOOKS TOO, so a found shell is not invisible', async () => {
    h.turtle = turtle({ artifacts: [], cosmetics: ['ember'] });
    await openFinds();
    // Named, not merely coloured. A swatch that quietly became tappable is not
    // a receipt for anything.
    expect(body(), 'the found look is not named on the Finds tab').toMatch(/Ember/);
    expect(body()).toMatch(/1 \/ 9/);
    // The ones still out there are shown as well — the pull of a chest is
    // knowing what is left in it.
    expect(body()).toMatch(/Obsidian/);
    expect(document.querySelectorAll('.tt-find-look').length)
      .toBe(realRewards.RARE_COSMETICS.length);
    expect(document.querySelectorAll('.tt-find-look.locked').length)
      .toBe(realRewards.RARE_COSMETICS.length - 1);
  });

  it('shows none found when he has opened nothing', async () => {
    h.turtle = turtle({ artifacts: [], cosmetics: [] });
    await openFinds();
    expect(body()).toMatch(/0 \/ 9/);
    expect(document.querySelectorAll('.tt-find-look.locked').length)
      .toBe(realRewards.RARE_COSMETICS.length);
  });
});

/**
 * EVERY TAB THE GAME SENDS YOU TO IS A TAB THAT EXISTS.
 *
 * The chest card told a player who had just found a rare shell to put it on
 * him "in the Turtle tab". That tab had been renamed to Look months earlier,
 * so the directions pointed at nothing — and the player, hunting for a find
 * they had been told they had, concluded the chest was empty.
 *
 * It is the cheapest possible class of bug and it cost a real player a real
 * reward, so it is checked directly: any copy of the form "<Name> tab" must
 * name a button that is actually in the tab strip.
 */
describe('copy that gives directions', () => {
  const tabNames = () =>
    [...document.querySelectorAll('.tt-tabs .tt-tab')].map(b => b.textContent.trim());

  const claimWith = async (chest) => {
    h.turtle = turtle({
      quest: { tier: 'epic', startedAt: { toMillis: () => Date.now() - 48 * HOUR }, ms: 24 * HOUR },
    });
    h.claim = { coins: 0, tier: realModel.tierById('epic'), chest };
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(screen.getByText('Welcome him home')).toBeTruthy());
    fireEvent.click(screen.getByText('Welcome him home'));
    await waitFor(() => expect(body()).toMatch(/A chest on the road/i));
  };

  /** Every "<Something> tab" the screen currently says, wherever it says it. */
  const namedTabs = () => [...body().matchAll(/(\w+) tab\b/g)].map(m => m[1]);

  it('NAMES A REAL TAB when a chest holds a look', async () => {
    await claimWith({ ...realRewards.RARE_COSMETICS[0], slot: 'look' });
    const named = namedTabs();
    expect(named.length, 'the look chest gives no directions at all')
      .toBeGreaterThan(0);
    for (const name of named) {
      expect(tabNames(), `the copy sends players to a "${name}" tab that does not exist`)
        .toContain(name);
    }
  });

  it('names a real tab when a chest holds an artifact', async () => {
    await claimWith({ ...realArti.ARTIFACTS[0], slot: 'artifact' });
    const named = namedTabs();
    expect(named.length).toBeGreaterThan(0);
    for (const name of named) {
      expect(tabNames(), `the copy sends players to a "${name}" tab that does not exist`)
        .toContain(name);
    }
  });

  it('names a real tab on the Finds tab itself', async () => {
    h.turtle = turtle({ artifacts: [], cosmetics: [] });
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(screen.getByText('Finds')).toBeTruthy());
    fireEvent.click(screen.getByText('Finds'));
    await waitFor(() => expect(document.querySelector('.tt-arti')).toBeTruthy());
    const named = namedTabs();
    expect(named.length).toBeGreaterThan(0);
    for (const name of named) {
      expect(tabNames(), `the copy sends players to a "${name}" tab that does not exist`)
        .toContain(name);
    }
  });
});

describe('a road found on the trip', () => {
  it('TELLS THE PLAYER, and names where it goes', async () => {
    // A road that appears on the board with nothing said would read as the
    // board glitching rather than as something earned.
    h.turtle = turtle({
      quest: { tier: 'epic', startedAt: { toMillis: () => Date.now() - 48 * HOUR }, ms: 24 * HOUR },
    });
    h.claim = { coins: 900, tier: realModel.tierById('epic'), road: 'deep' };
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(screen.getByText('Welcome him home')).toBeTruthy());
    fireEvent.click(screen.getByText('Welcome him home'));
    await waitFor(() => expect(body()).toMatch(/road he did not know/i));
    expect(body()).toMatch(/The Deep/);
    expect(body()).toMatch(/quest board/i);
  });

  it('says nothing when he found none', async () => {
    h.turtle = turtle({
      quest: { tier: 'short', startedAt: { toMillis: () => Date.now() - 5 * HOUR }, ms: 2 * HOUR },
    });
    h.claim = { coins: 90, tier: realModel.tierById('short') };
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(screen.getByText('Welcome him home')).toBeTruthy());
    fireEvent.click(screen.getByText('Welcome him home'));
    await waitFor(() => expect(body()).toMatch(/90/));
    expect(body()).not.toMatch(/road he did not know/i);
  });
});

/**
 * THE HUNT, as a tab of the tycoon rather than a game of its own.
 *
 * The two halves are one game now: the turtle converts time into coins and the
 * hunt converts attention. What is checked here is that it is reachable from
 * the same screen, that it UNLOCKS rather than being there from the start, and
 * that waking it never touches the turtle sharing its document.
 */
/**
 * THE TWO HALVES, SEPARATED AT THE TOP.
 *
 * The hunt used to be the second of five tabs, which put it BELOW the entire
 * turtle screen — portrait, quest, satchel, daily wheel — so reaching a
 * different game meant scrolling past all of one to get to the other.
 *
 * What is checked here is that picking the tiger REPLACES the turtle's
 * furniture rather than appending to it. A switch that showed the hunt without
 * taking the turtle away would look like it worked and fix nothing, which is
 * exactly the failure worth a test.
 */
describe('the turtle and the tiger are separate halves', () => {
  const awake = (over = {}) => turtle({
    lifetime: 5000, voyages: 1, huntName: 'Rajah',
    huntPower: 1, huntSpeed: 1, huntFury: 1, huntKills: 0,
    huntAt: { toMillis: () => Date.now() - 1000 }, ...over,
  });
  const goTiger = () => fireEvent.click(screen.getByText('Tiger'));

  it('OFFERS BOTH AT THE TOP, with the turtle showing first', async () => {
    h.turtle = awake();
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(document.querySelector('.tt-halves')).toBeTruthy());
    const [first, second] = [...document.querySelectorAll('.tt-half')];
    expect(first.textContent).toMatch(/Turtle/);
    expect(second.textContent).toMatch(/Tiger/);
    expect(first.getAttribute('aria-selected')).toBe('true');
    // First thing in the scroller, or it is not "a tab at the top".
    expect(document.querySelector('.tt-scroll').firstElementChild)
      .toBe(document.querySelector('.tt-halves'));
  });

  it('TAKES THE TURTLE AWAY when the tiger is picked — not just adds to it', async () => {
    h.turtle = awake();
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(document.querySelector('.tt-stage')).toBeTruthy());
    goTiger();
    await waitFor(() => expect(document.querySelector('.tg-foe')).toBeTruthy());
    expect(document.querySelector('.tt-stage'), 'the turtle portrait is still there').toBeNull();
    expect(document.querySelector('.tt-tabs'), 'the turtle tabs are still there').toBeNull();
    expect(body()).not.toMatch(/Satchel/);
  });

  it('takes the daily wheel away with it — that is the turtle’s', async () => {
    h.turtle = awake({
      quest: { tier: 'epic', startedAt: { toMillis: () => Date.now() - 2 * HOUR }, ms: 24 * HOUR },
    });
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(document.querySelector('.tt-spin')).toBeTruthy());
    goTiger();
    await waitFor(() => expect(document.querySelector('.tg-foe')).toBeTruthy());
    expect(document.querySelector('.tt-spin')).toBeNull();
  });

  it('AND PUTS IT ALL BACK, on the tab it was left on', async () => {
    h.turtle = awake();
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(screen.getByText('Upgrades')).toBeTruthy());
    fireEvent.click(screen.getByText('Upgrades'));
    await waitFor(() => expect(body()).toMatch(/Fortune/));
    goTiger();
    await waitFor(() => expect(document.querySelector('.tg-foe')).toBeTruthy());
    fireEvent.click(screen.getByText('Turtle'));
    await waitFor(() => expect(document.querySelector('.tt-stage')).toBeTruthy());
    expect(body(), 'it dumped him back on the quest board').toMatch(/Fortune/);
  });

  it('KEEPS THE HUNT OUT OF THE TURTLE’S TAB ROW', async () => {
    // The whole point. A leftover Hunt tab would put the game back where it
    // was for anybody who found it.
    h.turtle = awake();
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(document.querySelector('.tt-tabs')).toBeTruthy());
    const labels = [...document.querySelectorAll('.tt-tabs .tt-tab')].map(b => b.textContent);
    // The invariant is the absence of Hunt. The list itself is DERIVED from
    // TABS rather than restated: it was written out by hand, and adding the
    // Arcade tab then failed a case about the tiger for no reason connected to
    // it. A hand-typed list in a test about one missing entry quietly becomes
    // an assertion that no tab is ever added again.
    expect(labels).not.toContain('Hunt');
    expect(labels).toEqual(TAB_LABELS.map(([, label]) => label));
    expect(labels.length, 'the tab row rendered nothing').toBeGreaterThan(3);
  });

  it('does not call two different things "Turtle"', async () => {
    // The switch has a Turtle button, and the customise tab used to as well.
    // Two controls on one screen with the same word and different jobs is a
    // coin toss every time somebody wants to repaint him.
    h.turtle = awake();
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(document.querySelector('.tt-tabs')).toBeTruthy());
    expect(screen.getAllByText('Turtle')).toHaveLength(1);
    expect(screen.getByText('Turtle').className).toMatch(/tt-half/);
  });

  it('SHOWS THE TIGER SIDE BEFORE HE IS AWAKE, as the foreshadowing it is', async () => {
    // Behind it is one line saying something is watching the camp — no
    // upgrades, no numbers, nothing to learn. Hiding the switch entirely would
    // make the tiger arrive from nowhere.
    h.turtle = turtle({ lifetime: 4200 });
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(document.querySelector('.tt-halves')).toBeTruthy());
    goTiger();
    await waitFor(() => expect(body()).toMatch(/watching the camp/i));
    expect(document.querySelector('.tg-foe')).toBeNull();
  });

  it('WALKS THE COACH BACK when it is pointing at the turtle', async () => {
    // Every tutorial step is a turtle step. Somebody who wanders over to the
    // tiger mid-walkthrough must not be stranded with a guide that cannot get
    // them back to what it is teaching.
    h.turtle = turtle({
      createdAt: { toMillis: () => Date.now() - HOUR },
      collectedAt: { toMillis: () => Date.now() - HOUR },
      voyages: 1,
    });
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(document.querySelector('.tt-coach')).toBeTruthy());
    goTiger();
    await waitFor(() => expect(document.querySelector('.tt-stage')).toBeNull());
    // Still there, and now offering the way back.
    expect(document.querySelector('.tt-coach')).toBeTruthy();
    fireEvent.click(screen.getByText('Take me there'));
    await waitFor(() => expect(document.querySelector('.tt-stage')).toBeTruthy());
    expect(body()).toMatch(/Empty his satchel/i);
  });
});

describe('the Hunt tab', () => {
  it('IS THERE, alongside the turtle rather than somewhere else', async () => {
    h.turtle = turtle({ lifetime: 5000, voyages: 1 });
    render(<TurtleTycoonGame />);
    await waitFor(() => expect(screen.getByText('Tiger')).toBeTruthy());
    fireEvent.click(screen.getByText('Tiger'));
    await waitFor(() => expect(body()).toMatch(/come out of the trees/i));
  });

  it('STAYS HIDDEN until the first quest is home', async () => {
    // A new player already has a satchel, a board, upgrades, milestones,
    // chests, prestige and a wheel to learn. A second full system on day one
    // would bury all of it.
    //
    // Seeded with coins ALREADY COLLECTED and no voyage, which is the state
    // this test was named for and could not previously reach: the gate read
    // `lifetime > 0`, and emptying the satchel moves lifetime, so the tiger
    // used to appear here. At `lifetime: 0` the two readings agree, so the
    // old fixture passed without ever telling them apart.
    h.turtle = turtle({ lifetime: 4200 });
    render(<TurtleTycoonGame />);
    fireEvent.click(screen.getByText('Tiger'));
    await waitFor(() => expect(body()).toMatch(/watching the camp/i));
    expect(body()).not.toMatch(/come out of the trees/i);
    expect(document.querySelector('.tg-foe')).toBeNull();
  });

  it('runs the fight once he is awake', async () => {
    h.turtle = turtle({
      lifetime: 5000, huntName: 'Rajah',
      huntPower: 1, huntSpeed: 1, huntFury: 1, huntKills: 0,
      huntAt: { toMillis: () => Date.now() - 1000 },
    });
    render(<TurtleTycoonGame />);
    fireEvent.click(screen.getByText('Tiger'));
    await waitFor(() => expect(document.querySelector('.tg-foe')).toBeTruthy());
    expect(body()).toMatch(/Rajah/);
    fireEvent.click(document.querySelector('.tg-foe'));
    await waitFor(() => expect(document.querySelector('.tg-hit')).toBeTruthy());
  });

  it('KEEPS THE TURTLE\'S OWN RANKS OUT OF THE TIGER', async () => {
    // Both live on one document, and `speed` means something different to
    // each. A maxed turtle must not come with a fast tiger.
    h.turtle = turtle({
      lifetime: 5000, fortune: 10, speed: 10, shell: 10, satchel: 10,
      huntName: 'Rajah', huntPower: 1, huntSpeed: 1, huntFury: 1, huntKills: 0,
      huntAt: { toMillis: () => Date.now() - 1000 },
    });
    render(<TurtleTycoonGame />);
    fireEvent.click(screen.getByText('Tiger'));
    await waitFor(() => expect(document.querySelector('.tg-foe')).toBeTruthy());
    fireEvent.click(screen.getByText('Claws'));
    await waitFor(() => expect(body()).toMatch(/Power/));
    expect(body()).toMatch(/Rank 1 \/ 10/);
    expect(body()).not.toMatch(/Rank 10 \/ 10/);
  });
});

