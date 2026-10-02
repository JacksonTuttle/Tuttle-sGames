/**
 * wordHuntFriendsPayout.test.js — the for-fun helper pays a friends round with
 * the same write, and logs it under its own source.
 *
 * The whole reason a friends round could be made to pay without touching
 * firestore.rules is that it uses the Play for Fun write exactly: `coins`,
 * `whFunLastAwardAt`, `whFunDate`, `whFunEarnedToday`, matched by
 * isValidWordHuntFunAward. So the write must not change shape with the flag -
 * only the coin-log line may. Sabotage: log 'wordHuntFun' for both and the
 * first case fails; add a field to the friends write and the second fails.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ writes: [], logs: [], user: {} }));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'u1', isAnonymous: false } } }));
vi.mock('firebase/firestore', async (io) => ({
  ...(await io()),
  doc: (...a) => a.slice(1).join('/'),
  getDoc: async () => ({ exists: () => true, data: () => h.user }),
  updateDoc: async (ref, data) => { h.writes.push({ ref, data }); },
  increment: (n) => ({ inc: n }),
  serverTimestamp: () => 'server-now',
}));
vi.mock('../../utils/economy/coinLog', () => ({ logCoins: (line) => h.logs.push(line) }));

const { awardFunRoundCoins } = await import('../../utils/daily/dailyWordHunt');
const { FUN_DAILY_COIN_CAP } = await import('../../pages/games/wordHunt/utils/gameLogic');

beforeEach(() => { h.writes.length = 0; h.logs.length = 0; h.user = {}; });

describe('awardFunRoundCoins with the friends flag', () => {
  it('LOGS A FRIENDS ROUND UNDER ITS OWN SOURCE, and a for-fun round under the old one', async () => {
    expect(await awardFunRoundCoins('u1', 500, { friends: true })).toMatchObject({ paid: 20, status: 'paid' });
    expect(await awardFunRoundCoins('u1', 500)).toMatchObject({ paid: 20, status: 'paid' });
    expect(h.logs.map(l => [l.source, l.detail, l.amount])).toEqual([
      ['wordHuntFriends', 'Friends round', 20],
      ['wordHuntFun', 'For-fun round', 20],
    ]);
  });

  it('WRITES EXACTLY THE PLAY FOR FUN SHAPE, which is what the rule matches', async () => {
    await awardFunRoundCoins('u1', 500, { friends: true });
    await awardFunRoundCoins('u1', 500);
    expect(h.writes).toHaveLength(2);
    expect(h.writes[0].ref).toBe('users/u1');
    expect(Object.keys(h.writes[0].data).sort()).toEqual(Object.keys(h.writes[1].data).sort());
    expect(Object.keys(h.writes[0].data).sort())
      .toEqual(['coins', 'whFunDate', 'whFunEarnedToday', 'whFunLastAwardAt']);
    expect(h.writes[0].data.coins).toEqual({ inc: 20 });
    expect(h.writes[0].data.whFunLastAwardAt).toBe('server-now');
  });

  it('SHARES THE DAY\'S ALLOWANCE WITH PLAY FOR FUN - one pot, not two', async () => {
    // Ten coins short of the day's allowance on the solo board: a 500-point
    // room round is worth 20 and gets the last 10; the next one gets nothing
    // and is told it is the cap, not a refusal.
    //
    // The allowance is READ, not typed. It was typed as 4,990 and 5,000, so
    // raising FUN_DAILY_COIN_CAP failed this case on a partial payout that
    // was behaving exactly as designed — the case is about the REMAINDER
    // arithmetic at the edge, and the edge moves with the cap.
    h.user = { whFunEarnedToday: FUN_DAILY_COIN_CAP - 10, whFunLastAwardAt: Date.now() };
    expect(await awardFunRoundCoins('u1', 500, { friends: true }))
      .toMatchObject({ paid: 10, earnedToday: FUN_DAILY_COIN_CAP, status: 'paid' });
    h.user = { whFunEarnedToday: FUN_DAILY_COIN_CAP, whFunLastAwardAt: Date.now() };
    expect(await awardFunRoundCoins('u1', 500, { friends: true })).toMatchObject({ paid: 0, status: 'capped' });
    expect(h.writes, 'a capped round still wrote something').toHaveLength(1);
  });

  it('REFUSES A GUEST, flag or no flag', async () => {
    const { auth } = await import('../../firebase');
    auth.currentUser.isAnonymous = true;
    try {
      expect(await awardFunRoundCoins('u1', 500, { friends: true })).toMatchObject({ paid: 0, status: 'none' });
      expect(h.writes).toEqual([]);
      expect(h.logs).toEqual([]);
    } finally { auth.currentUser.isAnonymous = false; }
  });
});
