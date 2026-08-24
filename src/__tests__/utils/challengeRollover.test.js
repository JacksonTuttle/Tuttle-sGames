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
    const body = rules.slice(from, rules.indexOf('\n    }', from));
    expect(body).toContain("before.get('chDate', '') != after.get('chDate', '')");
    // ── AND THE DAY IS THE SERVER'S ───────────────────────────────────────
    //
    // The rollover asked only that chDate CHANGE — a client string, free, no
    // cooldown — so a fake day cleared the claim list and unlocked three more
    // free boxes, instantly and as often as you liked. MAX_FREE_BOXES bounded
    // the stock; boxes are consumable, so nothing bounded the flow.
    expect(body, 'the day is still whatever the writer says it is')
      .toContain('dayStr(request.time)');
    expect(body, 'a second rollover in one day is still free')
      .toContain('sameDayAsLastClaim');
    expect(body).toContain("after.get('chProg', {}).keys().size() == 0");
    expect(body).toContain("after.get('chClaimed', []).size() == 0");
  });
});
