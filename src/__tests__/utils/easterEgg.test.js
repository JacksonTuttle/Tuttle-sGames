/**
 * easterEgg.test.js — eighteen taps, one minute, ten billion coins, once.
 *
 * ── WHAT IS ACTUALLY AT RISK HERE ───────────────────────────────────────────
 *
 * Not the sequence. It is in the bundle, which is on every phone, and anybody
 * willing to read it has the taps in a minute — nothing here pretends the taps
 * are a secret.
 *
 * What matters is the BOUND: once per account, held by the server. So these
 * cases split in two. The state machine is ordinary logic and is tested as
 * such. The bound is tested by proving the three things that hold it up:
 *
 *   · `eggFoundAt` is on protectedUserFields() in firestore.rules, so no
 *     client write can set it, clear it, or reach around it. If that name
 *     fell off the list a player could delete it and claim again, and again.
 *   · the payout is written by a Cloud Function, not by the phone.
 *   · the prize the client shows and the prize the server pays are the same
 *     number — they are two literals in two files that cannot import each
 *     other, which is exactly how the jackpot's growth rate once drifted.
 *
 * And one piece of wiring that is easy to lose and silent when lost: the
 * sequence must END on the Shop, because ShopPage is what renders the prize.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import {
  EGG_PRIZE, EGG_LATE_PRIZE, EGG_SEQUENCE, EGG_STEP_ENDS, advance,
  noteEggStep, subscribeEgg, subscribeEggStep, eggProgress, __resetEggProgress,
} from '../../utils/easterEgg';

const rules = fs.readFileSync('firestore.rules', 'utf8');
const fns = fs.readFileSync('functions/index.js', 'utf8');

/** Walk the whole sequence through the module singleton. */
/** The whole sequence, in order. No timestamps — there is no clock. */
const runAll = () => EGG_SEQUENCE.map((t) => noteEggStep(t));

/** Walk the first `n` taps of the sequence, from wherever the run is. */
const runTo = (n) => { __resetEggProgress(); EGG_SEQUENCE.slice(0, n).forEach((t) => noteEggStep(t)); };

beforeEach(() => { __resetEggProgress(); });

describe('the sequence itself', () => {
  it('IS THE THREE STEPS THAT WERE ASKED FOR, in order', () => {
    // Spelled out rather than derived, because this list IS the feature and a
    // test that rebuilt it from the same source would agree with any typo.
    expect([...EGG_SEQUENCE]).toEqual([
      'sound', 'sound', 'sound', 'sound', 'sound',
      'friends:add', 'friends:stats', 'friends:requests', 'friends:friends', 'friends:add',
      'shop:coins', 'shop:coins', 'shop:coins', 'shop:coins', 'shop:coins',
      'shop:sections', 'shop:inventory', 'shop:sections',
    ]);
  });

  it('ENDS ON THE SHOP, which is where the prize is rendered', () => {
    /**
     * ShopPage mounts EasterEggPrize, so the Shop is where the player has to
     * be standing when the sequence completes. Reorder the list so it ends
     * somewhere else and the ten billion is still paid and NOBODY IS TOLD — the
     * quietest way this feature could break.
     */
    expect(EGG_SEQUENCE[EGG_SEQUENCE.length - 1]).toMatch(/^shop:/);
    expect(fs.readFileSync('src/pages/ShopPage.jsx', 'utf8'),
      'the Shop no longer renders the prize').toContain('<EasterEggPrize />');
  });

  it('pays a hundred and fifty million once and 25,000 after', () => {
    expect(EGG_PRIZE).toBe(150000000);
    expect(EGG_LATE_PRIZE).toBe(25000);
  });
});

describe('finding it', () => {
  it('PAYS OUT ON THE LAST TAP AND NOT ONE BEFORE', () => {
    const results = runAll();
    expect(results.slice(0, -1).some(Boolean), 'it fired part-way through').toBe(false);
    expect(results[results.length - 1], 'the last tap did not complete it').toBe(true);
  });

  it('tells whoever is listening, once', () => {
    const heard = vi.fn();
    const off = subscribeEgg(heard);
    runAll();
    expect(heard).toHaveBeenCalledTimes(1);
    off();
  });

  it('GOES BACK TO IDLE AFTERWARDS, so the next tap is not mid-run', () => {
    // Otherwise the tap after the prize lands on a sequence nobody started,
    // and a player poking at the shop re-fires the modal.
    runAll();
    expect(eggProgress().at).toBe(0);
    expect(noteEggStep('shop:collapse')).toBe(false);
  });

  it('stops telling a listener that unsubscribed', () => {
    const heard = vi.fn();
    subscribeEgg(heard)();
    runAll();
    expect(heard).not.toHaveBeenCalled();
  });

  it('survives a listener that throws', () => {
    // The listener claims ten billion coins over the network. If it threw and
    // took the tap handler with it, the Shop's Collapse all button would stop
    // working for the one person who found the egg.
    const boom = () => { throw new Error('nope'); };
    const after = vi.fn();
    const offA = subscribeEgg(boom);
    const offB = subscribeEgg(after);
    expect(() => runAll()).not.toThrow();
    expect(after, 'one broken listener ate the prize').toHaveBeenCalledTimes(1);
    offA(); offB();
  });
});

/**
 * ── THE TWO NUDGES ──────────────────────────────────────────────────────────
 *
 * "Can we give a quick notification when someone starts the Easter egg, so
 * they know they started it. And also give them another notification when
 * they complete step 2."
 *
 * Step one ends on Roulette, step two on Friends. Step three has no nudge: it
 * ends in the prize.
 */
describe('telling somebody a step landed', () => {
  const heard = () => {
    const seen = [];
    const off = subscribeEggStep(n => seen.push(n));
    return { seen, off };
  };

  it('FIRES AFTER FIVE TAPS, NOT AFTER ONE', () => {
    /**
     * The decision this case exists to hold. "Started" cannot mean the first
     * tap, because the first tap is somebody turning the dealer-voice button
     * off — the most ordinary thing there is to do on that screen. Firing
     * there would toast at every player every time they touched it, and hand
     * the secret to all of them.
     *
     * Sabotage: make EGG_STEP_ENDS start at 1 and this reads [1,1,1,1,1].
     */
    const { seen, off } = heard();
    for (let i = 0; i < 4; i++) noteEggStep('sound');
    expect(seen, 'it spoke before the step was finished').toEqual([]);
    noteEggStep('sound');
    expect(seen).toEqual([1]);
    off();
  });

  it('FIRES AGAIN AT THE END OF STEP TWO', () => {
    const { seen, off } = heard();
    for (let i = 0; i < 5; i++) noteEggStep('sound');
    for (const t of ['friends:add', 'friends:stats', 'friends:requests', 'friends:friends']) {
      noteEggStep(t);
    }
    expect(seen, 'step two spoke early').toEqual([1]);
    noteEggStep('friends:add');
    expect(seen).toEqual([1, 2]);
    off();
  });

  it('SAYS NOTHING FOR THE LAST STEP, which has the prize instead', () => {
    // A toast on top of the modal would be two things saying the same thing
    // over each other.
    const { seen, off } = heard();
    EGG_SEQUENCE.forEach(t => noteEggStep(t));
    expect(seen, 'the finish fired a step toast as well as the prize').toEqual([1, 2]);
    off();
  });

  it('does not fire on a step the run never actually reached', () => {
    // A run that dies and restarts must not carry a step with it.
    const { seen, off } = heard();
    for (let i = 0; i < 3; i++) noteEggStep('sound');
    noteEggStep('shop:coins');          // wrong — the run dies
    for (let i = 0; i < 4; i++) noteEggStep('sound');
    expect(seen, 'it counted taps across a dead run').toEqual([]);
    noteEggStep('sound');
    expect(seen).toEqual([1]);
    off();
  });

  it('survives a listener that throws, like the prize does', () => {
    const after = vi.fn();
    const offA = subscribeEggStep(() => { throw new Error('nope'); });
    const offB = subscribeEggStep(after);
    expect(() => { for (let i = 0; i < 5; i++) noteEggStep('sound'); }).not.toThrow();
    expect(after).toHaveBeenCalledWith(1);
    offA(); offB();
  });

  it('stops telling a listener that unsubscribed', () => {
    const seen = [];
    subscribeEggStep(n => seen.push(n))();
    for (let i = 0; i < 5; i++) noteEggStep('sound');
    expect(seen).toEqual([]);
  });

  it('and the two screens the steps END ON are the two that show it', () => {
    /**
     * Step one finishes on Roulette and step two on Friends, so those are the
     * screens that have to be mounting the toast. The Shop does not: its step
     * ends in the prize modal.
     */
    const roulette = fs.readFileSync('src/pages/games/roulette/RouletteGame.jsx', 'utf8');
    const friends = fs.readFileSync('src/pages/FriendsPage.jsx', 'utf8');
    const shop = fs.readFileSync('src/pages/ShopPage.jsx', 'utf8');
    expect(roulette, 'step one lands on a screen with nothing to show it').toContain('<EggStepToast />');
    expect(friends, 'step two lands on a screen with nothing to show it').toContain('<EggStepToast />');
    expect(shop, 'the shop shows a step toast as well as the prize').not.toContain('<EggStepToast />');
    // And the steps really do end where those screens are.
    expect(EGG_SEQUENCE[EGG_STEP_ENDS[0] - 1]).toBe('sound');
    expect(EGG_SEQUENCE[EGG_STEP_ENDS[1] - 1]).toMatch(/^friends:/);
  });
});

describe('getting it wrong', () => {
  it('STARTS OVER ON A WRONG TAP', () => {
    // Sabotage: make a mismatch a no-op and the "sequence" is eighteen taps in
    // any order with anything in between, which is not a sequence.
    noteEggStep('sound');
    noteEggStep('sound');
    noteEggStep('friends:stats');   // not what comes next
    expect(eggProgress().at).toBe(0);
  });

  it('RESTARTS THE STEP when the wrong tap is itself that step\'s first tap', () => {
    /**
     * Mid-step-two, a stray tap on Add is the start of a fresh attempt at
     * step two — not a dead run and not a trip back to the roulette table.
     *
     * Sabotage: drop the restart branch and `at` reads 5 here, so the player
     * has to tap Add again to get the credit they just earned.
     */
    runTo(5);                         // step one banked
    noteEggStep('friends:add');
    noteEggStep('friends:stats');     // at 7, next wanted is Requests
    noteEggStep('friends:add');       // wrong, but it IS step two's first tap
    expect(eggProgress().at, 'the stray tap did not restart step two').toBe(6);
  });

  it('and the same a step later, on the Shop balance', () => {
    // A sixth tap of the balance is five plus the start of a fresh step
    // three. The case above would pass with the step start hard-coded to 5.
    runTo(15);
    noteEggStep('shop:coins');        // wrong — a sixth balance tap
    expect(eggProgress().at).toBe(11);
  });

  it('A FINISHED STEP STAYS FINISHED, which is the whole of the ask', () => {
    /**
     * "If someone gets step 1 but messes up on step 2, they do not have to
     * redo step 1 in order to retry step 2."
     *
     * It used to cost the whole run. Eighteen taps across three screens meant
     * one fumble on the Friends tabs sent you back to the roulette table for
     * five taps you had already done — and step three is eight taps long, so
     * the back half was the part nobody could finish.
     *
     * Sabotage: drop stepStart() and return IDLE, and both of these read 0.
     */
    runTo(5);
    noteEggStep('friends:add');
    expect(eggProgress().at).toBe(6);
    noteEggStep('shop:coins');        // wrong — step two is not finished
    expect(eggProgress().at, 'a fumble in step two cost step one').toBe(5);

    runTo(10);
    noteEggStep('shop:coins');
    expect(eggProgress().at).toBe(11);
    noteEggStep('friends:stats');     // wrong — step three is not finished
    expect(eggProgress().at, 'a fumble in step three cost steps one and two').toBe(10);
  });

  it('INCLUDING A WRONG TAP THE INSTANT A STEP ENDS, before the next begins', () => {
    /**
     * THE CASE A SABOTAGE FOUND MISSING. Everything above fumbles at least
     * one tap INTO the next step, so `at` is strictly past the boundary — and
     * stepStart() written with `>` instead of `>=` passes all of it while
     * losing the banked step for anybody who taps something wrong the moment
     * they finish one. Which is the likeliest moment of all: they have just
     * walked to a new screen and are looking for the next control.
     */
    runTo(5);
    noteEggStep('shop:coins');        // wrong, and step two has not started
    expect(eggProgress().at, 'a wrong tap right on the boundary cost step one').toBe(5);

    runTo(10);
    noteEggStep('sound');             // wrong, and step three has not started
    expect(eggProgress().at, 'a wrong tap right on the boundary cost steps one and two')
      .toBe(10);
  });

  it('but FINISHING IT clears the lot, so a replay is the whole thing again', () => {
    // "...until they complete the whole thing and want to redo the entire
    // Easter egg." Banked steps are banked for one run, not for ever.
    runAll();
    expect(eggProgress().at, 'the run kept its banked steps after paying out').toBe(0);
    noteEggStep('friends:add');
    expect(eggProgress().at, 'step two was still credited after a payout').toBe(0);
  });
});

/**
 * ── THERE IS NO WINDOW ANY MORE ─────────────────────────────────────────────
 *
 * This describe used to be "the one-minute window" and held three cases about
 * running out of time. The clock is gone on request, so what replaces them is
 * the opposite assertion: a run must survive ANY amount of waiting.
 *
 * It was never the security — the payout is bounded by the Cloud Function's
 * once-ever check and by the crown. What it actually did was punish somebody
 * moving at a normal speed across three screens, which is now worse than
 * pointless: the step-two hint lives in another game's rules panel, and a
 * clock would kill the run on the way to reading it.
 */
describe('a run that is taking its time', () => {
  it('NEVER EXPIRES, however long it sits between taps', () => {
    /**
     * Sabotage: put any expiry back into advance() and this fails. A day
     * between taps, which is well past any window anybody would pick.
     */
    const DAY = 24 * 3600 * 1000;
    const start = Date.now();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let i = 0;
    const results = EGG_SEQUENCE.map((t) => {
      // The clock really does move between taps — eighteen days of it — which
      // is the thing no window could survive.
      vi.setSystemTime(start + (i += 1) * DAY);
      return noteEggStep(t);
    });
    vi.useRealTimers();
    expect(results.at(-1), 'a run spread over eighteen days was refused').toBe(true);
    expect(results.slice(0, -1).some(Boolean)).toBe(false);
  });

  it('TAKES NO TIMESTAMP AT ALL, so a window cannot creep back in', () => {
    /**
     * The shape of the change rather than a detail. While advance() took a
     * `now`, a caller could hand it a stale one and silently reintroduce the
     * expiry — and a dozen tests used to pass one, which is how a fixture
     * that seeded taps at times 0..9 and then tapped on the real clock came
     * to read as expired.
     *
     * Read off the source, because a second ignored argument would pass every
     * behavioural case in this file.
     */
    expect(advance.length, 'advance() takes a third argument again').toBe(2);
    expect(noteEggStep.length, 'noteEggStep() takes a timestamp again').toBe(1);
    const src = fs.readFileSync('src/utils/easterEgg.js', 'utf8');
    expect(src, 'a window constant is back in the module')
      .not.toMatch(/EGG_WINDOW_MS|startedAt/);
  });

  it('advance() is pure — the same call twice gives the same answer', () => {
    // The singleton above is the only state. Everything else is arithmetic,
    // which is what makes the cases in this file cheap to trust.
    const state = { at: 3 };
    const a = advance(state, 'sound');
    const b = advance(state, 'sound');
    expect(a).toEqual(b);
    expect(state, 'advance mutated what it was handed').toEqual({ at: 3 });
  });
});

/**
 * ── THE BOUND, WHICH IS THE ONLY SECURITY THERE IS ──────────────────────────
 *
 * Ten billion coins is four hundred times the grand jackpot and ten thousand
 * times the daily gambling cap. The taps protect nothing. These three cases are what
 * actually stops it being paid twice.
 */
describe('what stops it paying twice', () => {
  it('eggFoundAt IS A PROTECTED FIELD, or a player could clear it and re-claim', () => {
    /**
     * protectedUserFields() is the list a plain profile edit may NOT touch. A
     * field left off it is writable by its owner through the last clause of
     * the dispatcher — so a player could delete `eggFoundAt` and claim another
     * ten billion, as often as they liked.
     *
     * Sabotage: take the name out of firestore.rules and this fails. The
     * emulator case in firestoreRules.test.js proves the refusal for real.
     */
    const list = rules.match(/function protectedUserFields\(\)[\s\S]*?\];/)?.[0] || '';
    expect(list, 'eggFoundAt is not protected — it can be cleared by its owner')
      .toContain("'eggFoundAt'");
  });

  it('IS PAID BY THE SERVER, not by the phone', () => {
    // A once-ever bound is only worth something if the browser is not the one
    // holding the count. Same call the grand jackpot made.
    expect(fns).toContain('export const claimEasterEgg');
    expect(fns, 'the claim is not in a transaction, so two taps could both be paid')
      .toMatch(/claimEasterEgg[\s\S]*runTransaction/);
    // The stamp is read in the planner the transaction hands its documents to
    // — index.js does the Firestore and lib/easterEggPrize.js does the
    // deciding, which is what makes the deciding testable without an emulator.
    const plan = fs.readFileSync('functions/lib/easterEggPrize.js', 'utf8');
    expect(plan, 'the server does not read the stamp it is bounded by')
      .toMatch(/user\.eggFoundAt/);
    expect(fns, 'index.js does not hand the planner the user document')
      .toMatch(/planEggClaim\(\{ user,/);
    /**
     * And the phone's half of it CANNOT WRITE ANYTHING. Not "does not" — the
     * module imports no Firestore writer at all, so the only thing it can do
     * with the egg is ask. A `updateDoc`/`setDoc`/`increment` appearing here
     * would mean the browser had been handed a share of the decision again.
     */
    const client = fs.readFileSync('src/utils/easterEggClaim.js', 'utf8');
    const imports = client.match(/^import .*$/gm).join('\n');
    expect(imports, 'the phone imported a way to write the payout itself')
      .not.toMatch(/updateDoc|setDoc|increment|firebase\/firestore/);
  });

  it('PAYS THE SAME NUMBERS THE CLIENT PROMISES, BOTH TIERS', () => {
    /**
     * Literals in files that cannot import each other — the function runs on
     * a server with no access to src/. This is exactly how the slots
     * jackpot's growth rate once drifted from the copy in the rules, and the
     * answer there was the same: read them back out and fail the build.
     *
     * BOTH, since the tiers landed. The first-finder prize is a million times
     * the other one, so a drift in either direction is a screen promising
     * somebody a number that is not what lands in their balance.
     */
    const lib = fs.readFileSync('functions/lib/easterEggPrize.js', 'utf8');
    const read = (name) => Number(lib.match(
      new RegExp(`export const ${name} = (\\d+);`))?.[1]);
    expect(read('EGG_PRIZE'), 'the server no longer declares EGG_PRIZE').not.toBeNaN();
    expect(read('EGG_PRIZE'), 'the server pays a different first-finder prize')
      .toBe(EGG_PRIZE);
    expect(read('EGG_LATE_PRIZE'), 'the server pays a different late prize')
      .toBe(EGG_LATE_PRIZE);
  });

  it('and the admin reset is the only other way the stamp moves', () => {
    const coins = fs.readFileSync('src/utils/economy/coins.js', 'utf8');
    expect(coins).toContain('export async function adminResetEasterEgg');
    expect(coins, 'the reset blanks the field rather than removing it')
      .toMatch(/eggFoundAt: deleteField\(\)/);
  });

  it('AND THE RESET BUTTON IS ON SCREEN WHETHER OR NOT ANYBODY HAS FOUND IT', () => {
    /**
     * "I can't find where as an admin to reset an Easter egg for a user."
     *
     * It was rendered behind `{u.eggFoundAt && ...}`, which reads as tidy and
     * meant the control did not exist anywhere until somebody had already
     * found the egg — so it was missing exactly when an admin was trying to
     * test the feature, with no way to tell it from a thing that was never
     * built.
     *
     * Disabled-with-a-reason says the same thing and can be found. Sabotage:
     * put the `&&` back and this fails.
     */
    const page = fs.readFileSync('src/pages/SettingsPage.jsx', 'utf8');
    expect(page, 'the reset button is hidden until somebody has found the egg')
      .not.toMatch(/\{u\.eggFoundAt && \(/);
    expect(page).toContain('handleResetEasterEgg');
    // Rendered, and disabled rather than absent when there is nothing to undo.
    expect(page, 'the button is not disabled when there is nothing to reset')
      .toMatch(/disabled=\{coinBusy === u\.uid \|\| !u\.eggFoundAt\}/);
    expect(page, 'a disabled button with no reason on it is a dead end')
      .toMatch(/haven't found the easter egg yet/);
  });
});

/**
 * ── THE THREE SCREENS ACTUALLY COUNT THE TAPS ───────────────────────────────
 *
 * Everything above passes with the controls wired to nothing. These are the
 * cases that fail if a tap stops being noted — the whole feature's dead-man
 * switch, since there is no other way to find out than doing it on a phone.
 */
describe('the taps are wired up', () => {
  const SITES = {
    'src/pages/games/roulette/RouletteGame.jsx': ["noteEggStep('sound')"],
    'src/pages/FriendsPage.jsx': ['noteEggStep(`friends:${t.key}`)'],
    'src/pages/ShopPage.jsx': [
      "noteEggStep('shop:coins')",
      "noteEggStep('shop:inventory')",
      "noteEggStep('shop:sections')",
    ],
  };

  for (const [file, calls] of Object.entries(SITES)) {
    it(`${file.split('/').pop()} notes its taps`, () => {
      const src = fs.readFileSync(file, 'utf8');
      for (const call of calls) {
        expect(src, `${file} no longer notes ${call}`).toContain(call);
      }
    });
  }

  it('EVERY TOKEN IN THE SEQUENCE IS ONE SOME SCREEN CAN PRODUCE', () => {
    /**
     * The failure this catches is a token in the list that nothing emits —
     * which makes the egg unfindable by anybody, for ever, with nothing to
     * show for it. `friends:` comes from a template literal over the tab keys,
     * so those are checked against the tab list rather than against a literal.
     */
    const shop = fs.readFileSync('src/pages/ShopPage.jsx', 'utf8');
    const roulette = fs.readFileSync('src/pages/games/roulette/RouletteGame.jsx', 'utf8');
    const friends = fs.readFileSync('src/pages/FriendsPage.jsx', 'utf8');
    const tabKeys = [...friends.matchAll(/\{ key: '(\w+)'/g)].map(m => m[1]);
    // The screen opens on Friends, which is not in SUB_TABS as a key? It is —
    // this asserts the sequence only names tabs that exist.
    for (const token of new Set(EGG_SEQUENCE)) {
      if (token === 'sound') {
        expect(roulette, 'nothing emits `sound`').toContain("noteEggStep('sound')");
      } else if (token.startsWith('friends:')) {
        expect(tabKeys, `the Friends screen has no ${token} tab`)
          .toContain(token.slice('friends:'.length));
      } else {
        expect(shop, `nothing emits ${token}`).toContain(`'${token}'`);
      }
    }
  });
});
