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
import { challengeStateFrom } from '../../utils/challengeProgress';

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

describe('the rollover is written, not just remembered', () => {
  const src = fs.readFileSync('src/utils/challengeProgress.js', 'utf8');

  it('clears the stored counters when the day has moved on', () => {
    // Resetting only the in-memory cache is what produced the bug: the next
    // bump stamped today's date onto yesterday's numbers.
    expect(src).toContain("updateDoc(doc(db, 'users', uid), { chDate: date, chProg: {}, chClaimed: [] })");
  });

  it('waits for it, so the next increment counts up from zero', () => {
    const fn = src.slice(src.indexOf('async function ensureToday'));
    expect(fn.slice(0, 1600)).toContain('await updateDoc');
  });
});

describe('firestore.rules lets the rollover through, and only to clear', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');

  it('has a clause for it', () => {
    expect(rules).toContain("affected.hasOnly(['chDate', 'chProg', 'chClaimed'])");
    expect(rules).toContain('isValidChallengeRollover(before, after)');
  });

  it('only ever empties, and only as the date advances', () => {
    // This is the one write that touches chClaimed without granting a box. If
    // it could leave anything behind, it would be a way to wipe a claim and
    // take a second box for the same day.
    const fn = rules.slice(rules.indexOf('function isValidChallengeRollover'));
    expect(fn.slice(0, 500)).toContain("before.get('chDate', '') != after.get('chDate', '')");
    expect(fn.slice(0, 500)).toContain("after.get('chProg', {}).keys().size() == 0");
    expect(fn.slice(0, 500)).toContain("after.get('chClaimed', []).size() == 0");
  });
});
