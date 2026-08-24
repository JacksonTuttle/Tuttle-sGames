/**
 * huntTab.test.jsx — the pile on screen, and what happens to it when a bank
 * fails.
 *
 * Coins are earned per kill but banked on a fifteen-second timer, so there is
 * always a pile in hand that belongs to the player and is not yet anywhere. Two
 * things have to be true of that pile and neither was:
 *
 *   IT SURVIVES A REFUSED BANK. It used to be dropped the instant it left the
 *   player's hand — taken out of `pending`, handed to a write, and forgotten
 *   whether the write landed or not. Every failure was a silent, permanent
 *   loss, and the failure that mattered was happening on every bank after the
 *   first: see huntBanking.test.js for the dropped field behind it.
 *
 *   THE COUNTER COUNTS BANKED COINS TOO. "Earned today" reads the day's stored
 *   total plus the pile, so it steps up on a kill and does not lurch when the
 *   pile is banked. With the stored half coming back undefined, the number WAS
 *   the pile alone — so it climbed for fifteen seconds and dropped to zero,
 *   over and over, which is what a player reported as their coins disappearing.
 *
 * The timer is driven with fake ones. Real ones would mean a fifteen-second
 * test, and a test nobody waits for is a test nobody runs.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';

const h = vi.hoisted(() => ({ claim: null, calls: [] }));

vi.mock('../../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));
vi.mock('../../../components/Tiger', () => ({ default: () => <div /> }));
vi.mock('../../../utils/turtle/tiger', async (importActual) => {
  const real = await importActual();
  return {
    ...real,
    claimCoins: (...args) => { h.calls.push(args); return h.claim(...args); },
  };
});

const { default: HuntTab } = await import('../../../pages/games/turtle/HuntTab');
const { todayKey, coinsPerKill } = await import('../../../utils/turtle/tiger');

const TURTLE = {
  name: 'Shelly', huntName: 'Rajah',
  huntPower: 1, huntSpeed: 1, huntFury: 1, huntKills: 0, voyages: 1,
};

/** The user document as the live listener now reports it. */
const user = (earned) => ({ coins: 5000, tgDate: todayKey(), tgEarnedToday: earned });

const show = (userDoc = user(0)) =>
  render(<HuntTab uid="me" turtle={TURTLE} coins={5000} userDoc={userDoc} say={() => {}} />);

/** "Earned today" as rendered: the value beside that label. */
const earnedRow = () => {
  const label = [...document.querySelectorAll('.tt-note')]
    .find(n => n.textContent.trim() === 'Earned today');
  return label.parentElement.querySelector('.tt-value').textContent;
};

/** The pile still in hand, read off its own element. Matching against the whole
 *  body ran the budget straight into the pile — "600" and "2" adjoin, and the
 *  regex happily read 6002. */
const inHand = () => {
  const note = [...document.querySelectorAll('.tt-note')]
    .find(n => n.textContent.includes('still in hand'));
  return note ? /^([\d,]+)/.exec(note.textContent.trim())[1] : null;
};

/** Let his own swings run long enough to fell things, without the bank timer
 *  firing. A rank-1 creature takes about six seconds of swings. */
const fightFor = async (ms) => { await act(async () => { vi.advanceTimersByTime(ms); }); };

beforeEach(() => {
  vi.useFakeTimers();
  h.calls = [];
  h.claim = vi.fn(async (_uid, _t, amount) => amount);
});
afterEach(() => { vi.useRealTimers(); });

/**
 * A clean window: the bank fires at fifteen seconds, and a rank-1 creature
 * takes about six and a half, so stopping a moment past the bank leaves at most
 * one fresh kill on top of whatever was restored.
 *
 * That margin is the whole reason these read `>= banked` rather than `> 0`. The
 * first version of this test fought for twenty seconds and asked only whether
 * anything was in hand — which is true either way, because new kills refill the
 * pile regardless. It passed against the very bug it was written for.
 */
const JUST_PAST_A_BANK = 16000;

describe('the pile in hand', () => {
  it('IS PUT BACK WHEN THE BANK IS REFUSED, not thrown away', async () => {
    h.claim = vi.fn(async () => { throw new Error('permission-denied'); });
    show();
    await fightFor(JUST_PAST_A_BANK);
    expect(h.calls, 'expected exactly one bank in this window').toHaveLength(1);
    const banked = h.calls[0][2];
    expect(banked, 'too small a pile for the check below to mean anything')
      .toBeGreaterThan(1);
    const kept = Number((inHand() || '0').replace(/,/g, ''));
    expect(kept, 'the refused pile vanished from the screen').toBeGreaterThanOrEqual(banked);
  });

  it('RETRIES IT LATER, and the retry carries the pile that was refused', async () => {
    // The point of keeping it. A refusal that is never retried is the same as
    // a loss with extra steps. Unmounting is what forces the second attempt —
    // leaving the tab banks whatever is in hand.
    let fail = true;
    h.claim = vi.fn(async (_uid, _t, amount) => {
      if (fail) throw new Error('permission-denied');
      return amount;
    });
    const { unmount } = show();
    await fightFor(JUST_PAST_A_BANK);
    const refused = h.calls[0][2];
    expect(refused).toBeGreaterThan(1);

    fail = false;
    await act(async () => { unmount(); });
    expect(h.calls, 'nothing was left to bank — the pile had been dropped')
      .toHaveLength(2);
    expect(h.calls[1][2], 'the retry banked less than was owed')
      .toBeGreaterThanOrEqual(refused);
  });

  it('does not keep re-banking coins that were accepted', async () => {
    show();
    await fightFor(20000);
    const banked = h.calls.reduce((s, c) => s + c[2], 0);
    await fightFor(1000);
    const after = h.calls.reduce((s, c) => s + c[2], 0);
    expect(after).toBe(banked);
  });
});

describe('the “Earned today” counter', () => {
  it('COUNTS WHAT IS ALREADY BANKED, not only what is in hand', () => {
    // The reported symptom, at rest. A player part-way through their day sees
    // the day's total; it read zero while the stored half was being dropped.
    show(user(420));
    expect(earnedRow()).toMatch(/^420 /);
  });

  it('does not fall back to zero when the pile is banked', async () => {
    // The moving half. The stored total does not change here — this component
    // is handed it — so the honest check is that the number never drops BELOW
    // what was already banked, whatever the timer does.
    const { rerender } = show(user(420));
    await fightFor(20000);
    expect(h.claim).toHaveBeenCalled();
    const paid = h.calls.reduce((s, c) => s + c[2], 0);
    // The write lands and the live listener reports the new total, which is
    // what the screen is given next.
    rerender(<HuntTab uid="me" turtle={TURTLE} coins={5000}
      userDoc={user(420 + paid)} say={() => {}} />);
    expect(Number(earnedRow().split(' ')[0].replace(/,/g, ''))).toBeGreaterThanOrEqual(420);
  });

  it('STOPS PAYING once the day’s budget is spent, and says so', async () => {
    // With the stored total dropped, the client believed the budget was always
    // untouched and kept paying — and every one of those writes was refused.
    show(user(600));                // a rank-1 tiger is worth 600 a day
    await fightFor(20000);
    expect(document.body.textContent).toMatch(/Today’s hunting is done/);
    expect(h.claim).not.toHaveBeenCalled();
  });

  it('never lets the pile grow past what the day has left', async () => {
    // Scoped to ONE banking window on purpose. Inside a window the pile is the
    // client's alone and it must clamp itself; across windows the stored total
    // is the live listener's job, and freezing it here would be testing the
    // test's own wiring rather than the screen's.
    const perKill = coinsPerKill(TURTLE);
    const left = perKill * 3;
    show(user(600 - left));
    await fightFor(14000);          // less than one bank
    expect(h.claim).not.toHaveBeenCalled();
    expect(Number((inHand() || '0').replace(/,/g, ''))).toBeLessThanOrEqual(left);
  });
});

/**
 * THE PRESTIGE PANEL.
 *
 * A button that throws away three maxed claws has to be hard to hit by
 * accident and impossible to hit when it would be refused. Both halves are
 * quiet failures: offered too early it is a button that does nothing, and
 * fired without a confirmation it destroys days of upgrades on one tap.
 */
const { MAX_RANK: R, MAX_HUNT_PRESTIGE } = await import('../../../utils/turtle/tiger');

const clawed = (over = {}) => ({
  ...TURTLE, huntPower: R, huntSpeed: R, huntFury: R, ...over,
});
const claws = () => {
  const tab = [...document.querySelectorAll('.tt-tab')].find(b => b.textContent === 'Claws');
  act(() => { tab.click(); });
};
const btn = (re) => [...document.querySelectorAll('button')].find(b => re.test(b.textContent));

describe('the tiger’s prestige ladder on screen', () => {
  it('IS SHOWN FROM THE START, greyed, so it is something to aim at', () => {
    show();
    claws();
    const b = btn(/Needs every claw/);
    expect(b, 'no prestige button for a fresh tiger').toBeTruthy();
    expect(b.disabled).toBe(true);
    // Read off the panel's own rank element rather than the whole body, where
    // the neighbouring numbers run together.
    const rank = document.querySelector('.tt-prestige .tt-rank').textContent;
    expect(rank.replace(/\s/g, '')).toBe(`0/${MAX_HUNT_PRESTIGE}`);
  });

  it('OFFERS IT ONLY WITH EVERY CLAW AT THE TOP', () => {
    render(<HuntTab uid="me" turtle={clawed({ huntFury: R - 1 })} coins={5000}
      userDoc={user(0)} say={() => {}} />);
    claws();
    expect(btn(/Needs every claw/).disabled).toBe(true);
    expect(btn(/^Prestige \d/)).toBeUndefined();
  });

  it('ASKS BEFORE IT THROWS THE CLAWS AWAY', () => {
    render(<HuntTab uid="me" turtle={clawed()} coins={5000} userDoc={user(0)} say={() => {}} />);
    claws();
    const ask = btn(/^Prestige 1$/);
    expect(ask.disabled).toBe(false);
    act(() => { ask.click(); });
    // Nothing is written on the first tap — it only opens the confirmation.
    expect(h.calls).toHaveLength(0);
    expect(document.body.textContent).toMatch(/All three claws go back to rank 1/);
    expect(btn(/^Yes — Prestige 1$/)).toBeTruthy();
    expect(btn(/^Not yet$/)).toBeTruthy();
  });

  it('backs out cleanly', () => {
    render(<HuntTab uid="me" turtle={clawed()} coins={5000} userDoc={user(0)} say={() => {}} />);
    claws();
    act(() => { btn(/^Prestige 1$/).click(); });
    act(() => { btn(/^Not yet$/).click(); });
    expect(document.body.textContent).not.toMatch(/All three claws go back/);
    expect(btn(/^Prestige 1$/)).toBeTruthy();
  });

  it('SAYS WHAT THE NEXT RUNG IS WORTH, in coins rather than in a multiplier', () => {
    render(<HuntTab uid="me" turtle={clawed()} coins={5000} userDoc={user(0)} say={() => {}} />);
    claws();
    // 600 x 50 x 1.25 = 37,500 once he is maxed again.
    expect(document.body.textContent).toMatch(/1\.25×/);
    expect(document.body.textContent).toMatch(/37,500/);
  });

  it('has nothing left to offer at the top of the ladder', () => {
    render(<HuntTab uid="me" turtle={clawed({ huntPrestige: MAX_HUNT_PRESTIGE })} coins={5000}
      userDoc={user(0)} say={() => {}} />);
    claws();
    expect(document.body.textContent).toMatch(/nothing above this/);
    expect(btn(/Prestige \d/)).toBeUndefined();
  });
});
