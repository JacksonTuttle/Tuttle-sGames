/**
 * challengeRolloverReporting.test.js — a refused rollover has to leave a trace.
 *
 * ── THE THREE DAYS NOBODY COULD SEE ─────────────────────────────────────────
 *
 * The daily-challenge rollover was refused by the rules every morning that
 * followed an evening claim — `chDate` is the Central day and the guard was
 * asking its question in UTC, which is five hours ahead. The card stayed on
 * yesterday's counters and the day's boxes could not be claimed.
 *
 * It ran for three days and produced NOT ONE LINE anywhere. errorLog records
 * what nobody caught, and this was caught twice on purpose: bumpChallenge
 * swallows it so a counter can never cost somebody a round, and the card turns
 * it into "try again in a moment" so that a rules denial is never shown to a
 * player as PERMISSION_DENIED. Both of those are right. Together they meant the
 * only way to find out was for a person to say so.
 *
 * So the rollover reports itself at the source, where it is still known to be a
 * refused write rather than a friendly sentence — and this is the test that the
 * reporting is actually wired up, because the whole failure mode being guarded
 * against is silence, and silence is what a missing call looks like too.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  logged: [],
  stored: {},
  updateError: null,
  updates: [],
}));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'u1' } } }));
vi.mock('../../utils/errorLog', () => ({
  logClientError: (entry) => { h.logged.push(entry); return Promise.resolve(true); },
}));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('../../utils/golf/dailyGolf', () => ({ todayDateStr: () => '2026-08-27' }));

vi.mock('firebase/firestore', () => ({
  doc: (_db, path, id) => ({ path, id }),
  getDoc: async () => ({ exists: () => true, data: () => h.stored }),
  // ONLY THE ROLLOVER WRITE FAILS, and getting this wrong made a test here
  // prove nothing. Failing every write meant the CLAIM write threw too, so
  // claimChallengeReward rejected whether or not the rollover re-threw — and
  // deleting `throw e` from the source passed cleanly. The rollover is the
  // write carrying chProg; the claim never does.
  updateDoc: async (_ref, payload) => {
    h.updates.push(payload);
    if (h.updateError && 'chProg' in payload) throw h.updateError;
  },
  increment: (n) => ({ __increment: n }),
  serverTimestamp: () => ({ __serverTimestamp: true }),
}));

const { claimChallengeReward, resetChallengeCache } =
  await import('../../utils/daily/challengeProgress');

/** A Firestore rejection carries a `code`; that is what marks it as one. */
const denied = () =>
  Object.assign(new Error('Missing or insufficient permissions.'), {
    code: 'permission-denied',
  });

beforeEach(() => {
  h.logged = [];
  h.updates = [];
  h.updateError = null;
  // Dated YESTERDAY, which is what makes the next call attempt a rollover.
  h.stored = { chDate: '2026-08-26', chProg: { x: 1 }, chClaimed: ['uncommon'], chClaimedIds: ['a'] };
  resetChallengeCache();
});

describe('when the rules refuse the day rollover', () => {
  it('WRITES IT DOWN, rather than failing in silence', async () => {
    h.updateError = denied();

    await expect(claimChallengeReward('u1', 'uncommon', 'ch-1')).rejects.toThrow();

    expect(h.logged, 'the refused rollover was never reported').toHaveLength(1);
    expect(h.logged[0].where).toBe('ch-rollover');
    expect(h.logged[0].error).toBe(h.updateError);
  });

  it('still throws, so the card does not act as though the day had rolled', async () => {
    // Reporting must not become handling. If this swallowed the error the
    // counters would stay on yesterday while the code believed they were
    // cleared, which is the state the rollover write exists to prevent — and
    // claiming against it could pay a second box for a day already claimed.
    h.updateError = denied();
    await expect(claimChallengeReward('u1', 'uncommon', 'ch-1')).rejects.toThrow(
      /insufficient permissions/i,
    );
  });
});

describe('when the rollover goes through', () => {
  it('says nothing at all', async () => {
    // The other half, and the one that keeps the log worth reading: a logger
    // that fires on the happy path buries the mornings that actually broke.
    const res = await claimChallengeReward('u1', 'uncommon', 'ch-1');

    expect(h.logged).toEqual([]);
    expect(res.claimed).toBe(true);
    // The clearing write first, then the claim — in that order.
    expect(h.updates[0]).toMatchObject({
      chDate: '2026-08-27', chProg: {}, chClaimed: [], chClaimedIds: [],
    });
  });

  it('does not report a day that had already rolled', async () => {
    h.stored = { chDate: '2026-08-27', chProg: {}, chClaimed: [], chClaimedIds: [] };
    await claimChallengeReward('u1', 'uncommon', 'ch-1');
    expect(h.logged).toEqual([]);
  });
});
