/**
 * challengeRollover.test.js — what a challenge document means the morning
 * after.
 *
 * THE BUG THIS EXISTS FOR
 *
 * A finished challenge showed a tick instead of a Claim button, so the box
 * could not be collected at all. The cause was a rollover that only ever
 * happened in memory: the day check reset the local cache and nothing else,
 * and then the first progress bump of the new day wrote `chDate: today`
 * beside its counter. The stored document was left dated today while
 * `chClaimed` and `chProg` still held yesterday's values, and every reader
 * trusted the date and believed them.
 *
 * Two things were wrong at once, and both are checked here:
 *   · yesterday's claim for a difficulty read as today's, which hid the
 *     button;
 *   · `increment` was adding to yesterday's total, so progress crossed
 *     midnight and a challenge could be part-finished before it began.
 */
import { describe, it, expect } from 'vitest';
import { rulesDayKey } from '../../utils/dayKey';
import fs from 'fs';
import { challengeStateFrom } from '../../utils/daily/challengeProgress';

const today = '2026-08-11';
const yesterday = '2026-08-10';

/** A Firestore-shaped timestamp landing at midday Central on `date`. */
const stampOn = (date) => ({ toDate: () => new Date(`${date}T17:00:00Z`) });

describe('a document left over from yesterday', () => {
  it('does not count yesterday\'s claims as today\'s', () => {
    // The reported bug, exactly: dated today, claimed yesterday.
    const state = challengeStateFrom({
      chDate: today,
      chProg: { golfHoles: 10 },
      chClaimed: ['uncommon'],
      chLastClaimAt: stampOn(yesterday),
    }, today);
    expect(state.claimed, 'yesterday\'s claim is still hiding today\'s button').toEqual([]);
  });

  it('does count a claim actually made today', () => {
    const state = challengeStateFrom({
      chDate: today,
      chClaimed: ['uncommon'],
      chLastClaimAt: stampOn(today),
    }, today);
    expect(state.claimed).toEqual(['uncommon']);
  });

  it('trusts a claim whose timestamp has not come back from the server yet', () => {
    // serverTimestamp() reads null locally for the moment between writing and
    // the server answering. Treating that as "not today" would flash the
    // Claim button back at someone who had just claimed.
    for (const at of [null, undefined, {}]) {
      const state = challengeStateFrom({
        chDate: today, chClaimed: ['rare'], chLastClaimAt: at,
      }, today);
      expect(state.claimed, `pending stamp ${JSON.stringify(at)}`).toEqual(['rare']);
    }
  });

  it('drops the whole day when the date itself is stale', () => {
    const state = challengeStateFrom({
      chDate: yesterday,
      chProg: { golfHoles: 40 },
      chClaimed: ['uncommon', 'rare'],
      chLastClaimAt: stampOn(yesterday),
    }, today);
    expect(state.prog).toEqual({});
    expect(state.claimed).toEqual([]);
  });

  it('leaves free boxes alone — those are not a daily thing', () => {
    // A box won yesterday and not yet opened is still yours.
    const state = challengeStateFrom({
      chDate: yesterday, freeBoxes: { loot_rare: 1 },
    }, today);
    expect(state.freeBoxes).toEqual({ loot_rare: 1 });
  });
});

describe('the Claim button is decided per challenge, not per difficulty', () => {
  it('ignores a difficulty marked claimed when no challenge id backs it', () => {
    // A difficulty is a slot that exists every single day, so anything that
    // leaves an entry in that list disables today's button and reads as a
    // rule rather than a bug — which is how an uncollectable box happened
    // twice. An id names one challenge on one day: a leftover cannot match
    // today's card, whatever put it there.
    const state = challengeStateFrom({
      chDate: today, chClaimed: ['uncommon'], chLastClaimAt: stampOn(today),
    }, today);
    expect(state.claimedIds, 'nothing was actually claimed').toEqual([]);
  });

  it('reports the challenge ids that really were claimed', () => {
    const state = challengeStateFrom({
      chDate: today,
      chClaimed: ['uncommon'],
      chClaimedIds: ['uncommon_golfHoles_10'],
      chLastClaimAt: stampOn(today),
    }, today);
    expect(state.claimedIds).toEqual(['uncommon_golfHoles_10']);
  });

  it('drops the ids with the day, like everything else', () => {
    const state = challengeStateFrom({
      chDate: yesterday, chClaimedIds: ['uncommon_golfHoles_10'],
    }, today);
    expect(state.claimedIds).toEqual([]);
  });

  it('is what the card reads', () => {
    const card = fs.readFileSync('src/components/DailyChallenges.jsx', 'utf8');
    expect(card).toContain('(state.claimedIds || []).includes(c.id)');
    expect(card, 'the difficulty list is back to gating the button')
      .not.toContain('state.claimed.includes(tier.id)');
  });

  it('is not blocked by a stale difficulty at the rules layer either', () => {
    // The rule used to require exactly one difficulty ADDED to chClaimed. On
    // a document already carrying that difficulty, adding it grows the list
    // by nothing and the write was refused — a Claim button that did nothing,
    // with no way to tell why. It bounds the box and the ids now.
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    const fn = rules.slice(rules.indexOf('function isValidChallengeClaim'));
    expect(fn.slice(0, 2400)).not.toContain('!(tier in was)');
    expect(fn.slice(0, 2400)).not.toContain('now.size() == was.size() + 1');
    expect(fn.slice(0, 2400)).toContain('dU + dR + dL == 1');
  });
});

describe('the rollover is written, not just remembered', () => {
  const src = fs.readFileSync('src/utils/daily/challengeProgress.js', 'utf8');

  it('clears the stored counters when the day has moved on', () => {
    // Resetting only the in-memory cache is what produced the bug: the next
    // bump stamped today's date onto yesterday's numbers.
    expect(src).toContain("{ chDate: date, chProg: {}, chClaimed: [], chClaimedIds: [] }");
  });

  it('waits for it, so the next increment counts up from zero', () => {
    const fn = src.slice(src.indexOf('async function ensureToday'));
    expect(fn.slice(0, 1600)).toContain('await updateDoc');
  });
});

describe('firestore.rules lets the rollover through, and only to clear', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');

  it('has a clause for it', () => {
    expect(rules).toContain("affected.hasOnly(['chDate', 'chProg', 'chClaimed', 'chClaimedIds'])");
    expect(rules).toContain('isValidChallengeRollover(before, after)');
  });

  it('only ever empties, and only as the date advances', () => {
    // This is the one write that touches chClaimed without granting a box. If
    // it could leave anything behind, it would be a way to wipe a claim and
    // take a second box for the same day.
    // The function's OWN body, not a guessed number of characters from its
    // start — a fixed window silently stops covering the clause the moment
    // somebody writes a long comment above it, which is exactly what happened.
    const from = rules.indexOf('function isValidChallengeRollover');
    // COMMENTS STRIPPED, and this file learned that the hard way twice over.
    // The prose inside this clause now explains at length what the day bound
    // USED to be, so a raw scan finds `dayStr(request.time)` in the comment
    // describing why it is no longer there, and passes on rules that no longer
    // contain it. That is the same failure the crypto-source test in
    // verificationCodes.test.js was caught by — a test satisfied by the
    // sentence explaining the bug rather than by the fix.
    const body = rules.slice(from, rules.indexOf('\n    }', from))
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    expect(body).toContain("before.get('chDate', '') != after.get('chDate', '')");
    // ── AND THE DAY IS THE SERVER'S, IN THE ZONE THE APP MEANS ────────────
    //
    // The rollover asked only that chDate CHANGE — a client string, free, no
    // cooldown — so a fake day cleared the claim list and unlocked three more
    // free boxes, instantly and as often as you liked. MAX_FREE_BOXES bounded
    // the stock; boxes are consumable, so nothing bounded the flow.
    //
    // Then the bound that fixed that was UTC while chDate is Central, which
    // broke it the other way: after 7pm Central the stamp of a claim is already
    // tomorrow in UTC, so the next morning's rollover read as a second one on
    // the same day and was refused — stranding the card on yesterday and
    // putting the day's boxes out of reach. Both sides are Central now.
    expect(body, 'the day bound is back on the UTC clock, five hours ahead of chDate')
      .toContain('centralDayStr(request.time)');
    expect(body, 'a second rollover in one day is free, or a first one is refused')
      .toContain('sameCentralDayAsLastClaim');
    expect(body).toContain("after.get('chProg', {}).keys().size() == 0");
    expect(body).toContain("after.get('chClaimed', []).size() == 0");
  });

  it('measures the Central day in a direction that can only ever be LATE', () => {
    /**
     * THIS CASE USED TO ASSERT THE OPPOSITE, and it was wrong, and it shipped.
     *
     * Chicago is UTC-5 in summer and UTC-6 in winter and rules have no
     * timezone conversion, so the offset was a flat five on this reasoning:
     * five is exact in summer and runs the computed day up to an hour EARLY in
     * winter, "and early only ever releases a guard sooner".
     *
     * Early only releases a guard sooner when the guard is a running TOTAL.
     * THIS clause is a rollover, and a rollover needs the two days to DIFFER.
     * At UTC-5 in winter the rules' day turns over at 23:00 Central, so a
     * challenge claimed at 23:30 lands in tomorrow's bucket and the next
     * morning's rollover reads as the same day and is refused — until 23:00
     * that night. Claim in that hour and the whole next day's challenges are
     * gone. Every night, all winter.
     *
     * Nothing caught it until the clocks actually went back: this case and the
     * emulator's rollover case were both written in summer, where five is
     * exact. The emulator one went red on 2 November 2026; this one went on
     * passing, because it was pinned to the number rather than to the
     * property.
     *
     * So it is pinned to the PROPERTY now, and the property is the direction:
     * never early. dayKey.test.js walks every midnight hour of the year
     * against the real America/Chicago zone to prove it, and the offset itself
     * follows daylight saving by month.
     */
    const from = rules.indexOf('function centralDayStr');
    const body = rules.slice(from, rules.indexOf('\n    }', from))
      .replace(/\/\/.*$/gm, '');
    expect(body, 'the offset is a flat number again, so it is early all winter')
      .toMatch(/t\.month\(\)[^?]*\?\s*5\s*:\s*6/);

    // And the direction itself, measured rather than described. An offset that
    // is ever SMALLER than Central's own is an offset that turns the day over
    // before Central does, which is what loses the day.
    const central = (ms) => new Date(ms)
      .toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
    for (let day = 0; day < 365; day++) {
      for (const h of [4, 5, 6, 7]) {
        const ms = Date.UTC(2026, 0, 1, h, 30) + day * 86400000;
        expect(rulesDayKey(ms) <= central(ms),
          `the rules day is ahead of Central at ${new Date(ms).toISOString()}`)
          .toBe(true);
      }
    }
  });
});
