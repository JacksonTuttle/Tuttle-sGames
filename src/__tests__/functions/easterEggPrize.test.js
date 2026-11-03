/**
 * easterEggPrize.test.js — who the egg pays, how much, and who it refuses.
 *
 * This decides a 150,000,000-coin payout and it is NOT a Firestore rule, so
 * it has to be pinned at least as well as a rule would have been. Same reason
 * slotsJackpot.test.js exists: the grand jackpot's `randomInt` range bug lived
 * in index.js for a day because nothing could reach it without an emulator.
 * planEggClaim has no Firestore in it so every branch is reachable here.
 *
 * The three things that would hurt, in order:
 *
 *   · paying the first-finder prize twice — it is a thousand grand jackpots,
 *     and the whole design is that it happens once in the life of the game;
 *   · an admin's test run quietly taking the crown, so the first real player
 *     to find it gets 25,000 and a banner naming the person who built it;
 *   · an ordinary player claiming twice.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import {
  planEggClaim, EGG_PRIZE, EGG_LATE_PRIZE,
} from '../../../functions/lib/easterEggPrize.js';

/** A real, signed-in, never-claimed account. */
const fresh = (over = {}) => ({ displayName: 'Casey', ...over });
/** The crown, held by somebody else. */
const crown = (over = {}) => ({ uid: 'winner1', name: 'Dad', ...over });

describe('the first finder', () => {
  it('IS PAID 150,000,000 AND TAKES THE CROWN', () => {
    const out = planEggClaim({ user: fresh(), first: null });
    expect(out.paid).toBe(true);
    expect(out.amount).toBe(150000000);
    expect(out.youAreFirst, 'the claim did not take the crown').toBe(true);
    expect(out.recordFirst, 'the caller is not told to write the crown').toBe(true);
    expect(out.firstName, 'somebody is named as first before anybody is').toBeNull();
  });

  it('and is the only one, because the next claim sees the crown', () => {
    // The sequence as it really runs: index.js writes what recordFirst asks
    // for, in the same transaction, so the next reader cannot miss it.
    const first = planEggClaim({ user: fresh(), first: null });
    expect(first.recordFirst).toBe(true);
    const second = planEggClaim({ user: fresh({ displayName: 'Sam' }), first: crown() });
    expect(second.amount, 'the big prize was paid twice').toBe(EGG_LATE_PRIZE);
    expect(second.youAreFirst).toBe(false);
    expect(second.recordFirst, 'the crown was overwritten by a later finder').toBe(false);
  });
});

describe('everybody after them', () => {
  it('IS PAID 25,000, AND TOLD WHO BEAT THEM TO IT', () => {
    const out = planEggClaim({ user: fresh(), first: crown() });
    expect(out.paid).toBe(true);
    expect(out.amount).toBe(25000);
    expect(out.firstName, 'the modal has no name to show').toBe('Dad');
  });

  it('prefers the crown holder\'s LIVE name over the stored one', () => {
    // The crown is permanent and people rename themselves. A banner still
    // calling somebody by the name they had in November looks broken.
    const out = planEggClaim({ user: fresh(), first: crown(), firstLiveName: 'Dad The Elder' });
    expect(out.firstName).toBe('Dad The Elder');
  });

  it('and falls back to the stored one when the account is gone', () => {
    // A deleted account reads as no live name. The row it earned still has a
    // name on it, which is the whole reason the name is stored at all.
    const out = planEggClaim({ user: fresh(), first: crown(), firstLiveName: '' });
    expect(out.firstName).toBe('Dad');
  });

  it('and never prints an empty banner', () => {
    const out = planEggClaim({ user: fresh(), first: { uid: 'ghost' }, firstLiveName: '' });
    expect(out.firstName).toBe('Someone');
  });

  it('and cannot be made to print a paragraph', () => {
    // Forty characters, the same cut every other denormalised name in this
    // app takes. A display name is whatever somebody typed.
    const out = planEggClaim({ user: fresh(), first: crown({ name: 'x'.repeat(500) }) });
    expect(out.firstName.length).toBe(40);
  });
});

describe('the once-per-account bound', () => {
  it('REFUSES A SECOND CLAIM, and does not call it an error', () => {
    /**
     * The taps keep working after the prize has been paid — somebody showing
     * a friend how to do it runs the whole sequence again — so this is a
     * `reason`, not a throw. Throwing would file a crash report every time.
     */
    const out = planEggClaim({ user: fresh({ eggFoundAt: new Date() }), first: null });
    expect(out.paid).toBe(false);
    expect(out.reason).toBe('already');
    expect(out.amount, 'a refused claim still named an amount').toBeUndefined();
  });

  it('and a refused claim still says who found it first', () => {
    // They did the eighteen taps. The answer to "so who got it then?" is the
    // one useful thing left to tell them.
    const out = planEggClaim({ user: fresh({ eggFoundAt: new Date() }), first: crown() });
    expect(out.firstName).toBe('Dad');
  });

  it('REFUSES A GUEST, who holds no balance to pay into', () => {
    for (const user of [null, undefined, { guest: true }]) {
      const out = planEggClaim({ user, first: null });
      expect(out.paid, `${JSON.stringify(user)} was paid`).toBe(false);
      expect(out.reason).toBe('guest');
    }
  });

  it('and refuses a guest BEFORE it looks at the crown', () => {
    // A guest must not be able to take the crown on an account that is thrown
    // away when the tab closes, which would burn the first-finder prize on
    // nobody.
    const out = planEggClaim({ user: { guest: true }, first: null });
    expect(out.recordFirst).toBeFalsy();
  });
});

describe('an admin', () => {
  it('MAY CLAIM OVER AND OVER, which is the point of the exemption', () => {
    // "Make it so that an admin is able to claim it over and over again."
    // Testing the egg means doing the eighteen taps, repeatedly.
    const claimed = fresh({ eggFoundAt: new Date() });
    for (let i = 0; i < 5; i++) {
      const out = planEggClaim({ user: claimed, first: crown(), admin: true });
      expect(out.paid, `run ${i + 1} was refused`).toBe(true);
      expect(out.amount).toBe(EGG_LATE_PRIZE);
    }
  });

  it('NEVER TAKES THE CROWN — "(not an admin)" is the load-bearing bit', () => {
    /**
     * The failure this prevents: the owner tests the egg, their run records
     * the crown, and the first person in the family to actually find it gets
     * 25,000 and a banner with the name of the person who wrote it.
     *
     * Sabotage: drop `&& !admin` from youAreFirst and this fails.
     */
    const out = planEggClaim({ user: fresh(), first: null, admin: true });
    expect(out.paid).toBe(true);
    expect(out.youAreFirst, 'an admin test run took the crown').toBe(false);
    expect(out.recordFirst, 'an admin test run wrote the crown').toBe(false);
  });

  it('and the prize is still there for the first real player afterwards', () => {
    planEggClaim({ user: fresh(), first: null, admin: true });
    planEggClaim({ user: fresh(), first: null, admin: true });
    const player = planEggClaim({ user: fresh({ displayName: 'Sam' }), first: null });
    expect(player.amount, 'the admin burned the first-finder prize').toBe(EGG_PRIZE);
    expect(player.youAreFirst).toBe(true);
  });

  it('is paid whatever tier is live, not always the big one', () => {
    // Repeat claims at 150,000,000 would be a faucet with no bottom. The
    // exemption is from the once-ever bound, not from the tiers.
    expect(planEggClaim({ user: fresh(), first: null, admin: true }).amount).toBe(EGG_PRIZE);
    expect(planEggClaim({ user: fresh(), first: crown(), admin: true }).amount)
      .toBe(EGG_LATE_PRIZE);
  });

  it('but an ADMIN GUEST is still a guest', () => {
    // There is no such account, and that is exactly why the ordering has to
    // be right: the guest check must not sit behind the admin exemption.
    const out = planEggClaim({ user: { guest: true }, first: null, admin: true });
    expect(out.paid).toBe(false);
    expect(out.reason).toBe('guest');
  });
});

describe('the numbers, and where else they live', () => {
  it('ARE FAR ENOUGH APART THAT THE TAPS LEAKING IS SURVIVABLE', () => {
    /**
     * This asserted the ratio was exactly A MILLION, back when the first
     * prize was 25,000,000,000. It is 150,000,000 now, on request, so the
     * ratio is six thousand.
     *
     * The ratio was never the property worth pinning, and pinning it exactly
     * is what made this fail on a change that did not touch the thing it
     * cares about. WHAT MATTERS IS THAT THE LATE PRIZE IS SMALL ENOUGH THAT
     * THE SECRET GETTING OUT COSTS NOTHING. Eighteen taps are in the bundle
     * on every phone; the whole family learning them has to be an outcome the
     * economy shrugs off, and 25,000 — a day's play at the non-casino cap —
     * is that whether the first prize is a hundred and fifty million or
     * twenty-five billion.
     *
     * So the numbers are still pinned, because a silent change to either is
     * worth knowing about, and the RELATIONSHIP is asserted as the bound it
     * actually is rather than as an exact ratio.
     */
    expect(EGG_PRIZE).toBe(150000000);
    expect(EGG_LATE_PRIZE).toBe(25000);
    // The late prize is a rounding error against the first one, and it is
    // also small against the daily non-casino cap rather than against the
    // first prize — that is the half that makes the leak survivable.
    expect(EGG_PRIZE / EGG_LATE_PRIZE,
      'the two prizes have converged — finding it late is now nearly as good '
      + 'as finding it first, so there is no race and no secret worth keeping')
      .toBeGreaterThan(1000);
    expect(EGG_LATE_PRIZE, 'the consolation prize is now big enough that the '
      + 'taps leaking to everybody costs real money').toBeLessThanOrEqual(25000);
  });

  it('are what index.js actually pays with', () => {
    // index.js must not carry its own copy of either figure. It did carry
    // EGG_PRIZE before this split, which is how the client and the server
    // could have drifted without the drift test noticing the right file.
    const src = fs.readFileSync('functions/index.js', 'utf8');
    expect(src, 'index.js declares its own prize again')
      .not.toMatch(/const EGG_(LATE_)?PRIZE\s*=/);
    expect(src).toContain("import { planEggClaim } from './lib/easterEggPrize.js'");
    expect(src, 'the payout is not the plan\'s amount').toContain('increment(plan.amount)');
  });

  it('and the crown is written in the SAME transaction that pays for it', () => {
    /**
     * Two people finishing in the same second must not both be paid the big
     * one. A crown written after the transaction, or by a second call, would
     * leave an instant where it had been paid and not yet recorded.
     */
    const src = fs.readFileSync('functions/index.js', 'utf8');
    const tx = src.slice(src.indexOf('claimEasterEgg'));
    const body = tx.slice(tx.indexOf('runTransaction'), tx.indexOf('asCallableError'));
    expect(body, 'the crown is not written inside the transaction')
      .toMatch(/if \(plan\.recordFirst\)[\s\S]*tx\.set\(crownRef/);
    expect(body, 'the crown is read somewhere other than the transaction')
      .toMatch(/tx\.get\(crownRef\)/);
  });
});
