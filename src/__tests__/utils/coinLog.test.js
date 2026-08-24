/**
 * coinLog.test.js — the coin ledger, and what it is worth.
 *
 * This grew out of a casino bet log, and the reason it grew is worth keeping
 * in front of whoever reads this next: the casino was one faucet among a
 * dozen, and a balance that looks wrong is usually wrong somewhere else. So
 * the claim is now "every coin that moves", which is a much larger promise and
 * needs two different kinds of test.
 *
 * COMPLETENESS lives in coinLogCoverage.test.js, which scans the codebase and
 * fails if a coin write exists anywhere without a log beside it. That is the
 * one this file cannot do.
 *
 * ARITHMETIC lives here — and the piece that matters most is the money view.
 * Faucets, sinks and transfers have to be added up SEPARATELY or the headline
 * number is nonsense: a busy marketplace day would read as runaway inflation
 * while not creating a single coin. Getting that wrong produces a screen that
 * still looks like a screen, full of numbers that are all wrong together,
 * which is the failure nobody notices.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ added: [], guest: false, fail: false }));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { displayName: 'Signed In' } } }));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => h.guest }));
vi.mock('firebase/firestore', () => ({
  addDoc: async (ref, data) => {
    if (h.fail) throw new Error('offline');
    h.added.push({ ref, data });
    return { id: `line${h.added.length}` };
  },
  collection: (_db, name) => ({ name }),
  doc: (_db, col, id) => ({ col, id }),
  deleteDoc: vi.fn(),
  getDocs: async () => ({ docs: [] }),
  onSnapshot: vi.fn(),
  orderBy: (f, d) => ({ orderBy: f, d }),
  limit: (n) => ({ limit: n }),
  query: (...parts) => parts,
  where: (f, op, v) => ({ f, op, v }),
  serverTimestamp: () => ({ __serverTimestamp: true }),
}));

const log = await import('../../utils/economy/coinLog');
const { gambDayNumber } = await import('../../utils/economy/gamblingLedger');

/** A normalized line, as the tracker sees one. */
const line = (over = {}) => log.normalizeLine('x', {
  uid: 'u1', name: 'Ann', source: 'slots', amount: -100, stake: 100, detail: '', ...over,
});

beforeEach(() => { h.added.length = 0; h.guest = false; h.fail = false; });

describe('writing a line', () => {
  it('records who, which source, what was staked and what moved', async () => {
    await log.logCoins({ uid: 'u1', name: 'Ann', source: 'lootBox', amount: -2000, stake: 2000, detail: 'Common Loot Box' });
    expect(h.added[0].data).toMatchObject({
      uid: 'u1', name: 'Ann', source: 'lootBox', amount: -2000, stake: 2000, detail: 'Common Loot Box',
    });
  });

  it('stamps SERVER time, not the device clock', async () => {
    // A client clock could file a payout into a quiet stretch of the night, or
    // past the next prune. The rule requires request.time; this is the client
    // half of the same promise.
    await log.logCoins({ uid: 'u1', source: 'dailyBonus', amount: 100 });
    expect(h.added[0].data.at).toEqual({ __serverTimestamp: true });
  });

  it('takes a payout with no stake, which most sources are', async () => {
    await log.logCoins({ uid: 'u1', source: 'dailyBonus', amount: 100 });
    expect(h.added[0].data.stake).toBe(0);
  });

  it('ignores a non-event: nothing moved and nothing staked', async () => {
    await log.logCoins({ uid: 'u1', source: 'golf', amount: 0 });
    expect(h.added).toHaveLength(0);
  });

  it('logs nothing for a guest, who has no balance to move', async () => {
    h.guest = true;
    await log.logCoins({ uid: 'u1', source: 'dailyBonus', amount: 100 });
    expect(h.added).toHaveLength(0);
  });

  it('refuses a number too large to be real, rather than wrecking every total', async () => {
    for (const bad of [{ amount: log.MAX_COIN_RECORD + 1 }, { amount: -log.MAX_COIN_RECORD - 1 }, { stake: -5 }]) {
      h.added.length = 0;
      await log.logCoins({ uid: 'u1', source: 'slots', amount: 10, stake: 10, ...bad });
      expect(h.added, `${JSON.stringify(bad)} was logged`).toHaveLength(0);
    }
  });

  it('trims a detail somebody could have typed anything into', async () => {
    await log.logCoins({ uid: 'u1', source: 'shop', amount: -10, detail: 'z'.repeat(500) });
    expect(h.added[0].data.detail.length).toBe(log.MAX_DETAIL_LEN);
  });

  it('NEVER THROWS — a failed log must not cost somebody their coins', async () => {
    // The payout and the log run on the same handler. A log that can reject is
    // a log that can take a win down with it.
    h.fail = true;
    await expect(log.logCoins({ uid: 'u1', source: 'golf', amount: 45 })).resolves.toBe(false);
  });

  it('survives the SDK itself being missing, not just a rejected write', async () => {
    // Caught in the wild: a `.catch()` covers a promise that rejects, and
    // nothing at all covers a call that throws before a promise exists. Five
    // unrelated tests started failing with "No addDoc export" — which, in
    // production, would have been a payout swallowed by its own bookkeeping.
    const { logCoins } = await import('../../utils/economy/coinLog');
    const real = (await import('firebase/firestore')).addDoc;
    try {
      (await import('firebase/firestore')).addDoc = undefined;
      await expect(logCoins({ uid: 'u1', source: 'golf', amount: 45 })).resolves.toBe(false);
    } finally {
      (await import('firebase/firestore')).addDoc = real;
    }
  });
});

describe('reading the totals', () => {
  const lines = [
    line({ source: 'dailyBonus', amount: 300, stake: 0 }),
    line({ source: 'slots', amount: -100, stake: 100 }),
    line({ source: 'slots', amount: 0, stake: 200 }),
    line({ source: 'shop', amount: -100, stake: 100 }),
  ];

  it('keeps coins IN and coins OUT apart, not just the net', () => {
    // "This source moved 400" hides whether that was 400 in or 8,400 in and
    // 8,000 out. The second is a busy economy and the first is a trickle.
    const s = log.summarize(lines);
    expect(s).toMatchObject({ count: 4, earned: 300, spent: 200, net: 100, staked: 400 });
  });

  it('reads the edge from the HOUSE side, and only where something was staked', () => {
    // Players up 100 on 400 staked means the house is down 25%. And a pure
    // faucet has no edge at all — null rather than a misleading zero.
    expect(log.summarize(lines).edge).toBeCloseTo(-0.25, 6);
    expect(log.summarize([line({ source: 'dailyBonus', amount: 100, stake: 0 })]).edge).toBeNull();
  });

  it('groups by source and by player, busiest first', () => {
    const mixed = [
      line({ uid: 'u1', name: 'Ann', source: 'golf', amount: 45, stake: 0 }),
      line({ uid: 'u2', name: 'Bo', source: 'shop', amount: -9000, stake: 9000 }),
    ];
    expect(log.groupBy(mixed, 'source').map(g => g.key)).toEqual(['shop', 'golf']);
    expect(log.groupBy(mixed, 'uid').map(g => g.key)).toEqual(['u2', 'u1']);
  });
});

describe('where the money actually comes from and goes', () => {
  it('counts what was created and what was destroyed', () => {
    const f = log.moneyFlow([
      line({ source: 'dailyBonus', amount: 100, stake: 0 }),
      line({ source: 'golf', amount: 45, stake: 0 }),
      line({ source: 'shop', amount: -9000, stake: 9000 }),
    ]);
    expect(f.created).toBe(145);
    expect(f.destroyed).toBe(9000);
    expect(f.minted).toBe(-8855);
  });

  it('HOLDS TRANSFERS OUT, or a busy market day reads as inflation', () => {
    // The single most important line in this file. A marketplace sale is one
    // player's gain and another's identical loss — the economy nets to zero.
    // Counted as a faucet it would look like coins appearing from nowhere,
    // and an admin would go hunting for a leak that does not exist.
    const f = log.moneyFlow([
      line({ source: 'marketBuy', amount: -50000, stake: 50000 }),
      line({ source: 'marketSale', amount: 50000, stake: 0 }),
    ]);
    expect(f.created).toBe(0);
    expect(f.destroyed).toBe(0);
    expect(f.minted).toBe(0);
    expect(f.transferred).toBe(50000);
  });

  it('still reports a wager\'s real effect, which is a sink', () => {
    // A loot box takes 20,000 and gives back 18,000 as a duplicate: 2,000 of
    // the economy is gone, and the item that came out is not coins.
    const f = log.moneyFlow([line({ source: 'lootBox', amount: -2000, stake: 20000 })]);
    expect(f.minted).toBe(-2000);
  });

  it('breaks the net down by flow, so a leak has an address', () => {
    const f = log.moneyFlow([
      line({ source: 'dailyBonus', amount: 100, stake: 0 }),
      line({ source: 'shop', amount: -500, stake: 500 }),
      line({ source: 'marketSale', amount: 900, stake: 0 }),
    ]);
    expect(f.byFlow.faucet).toBe(100);
    expect(f.byFlow.sink).toBe(-500);
    expect(f.byFlow.transfer).toBe(900);
  });
});

describe('the one check that is not self-reported', () => {
  const today = gambDayNumber();
  const user = (over = {}) => ({ uid: 'u1', displayName: 'Ann', gambDay: today, gambNet: 0, ...over });

  it('flags a ledger that moved further than the bets explain', () => {
    const out = log.reconcile([user({ gambNet: 400000 })], [line({ uid: 'u1', source: 'slots', amount: -100 })]);
    expect(out[0]).toMatchObject({ name: 'Ann', ledger: 400000, logged: -100, gap: 400100 });
  });

  it('counts ONLY the sources that write the ledger', () => {
    // Everything else moves coins by another path. Counting golf or a daily
    // bonus here would flag every player who did anything but gamble.
    //
    // BLACKJACK JOINED THE LIST. It was the one casino game not on the daily
    // gambling ledger, which is exactly why it was the one whose payout could
    // be compounded — the per-write bound scales with the balance, so each win
    // raises the next allowed win. Now that its settlements write `gambNet`,
    // leaving it off here would report every honest Blackjack player as a
    // discrepancy on the tracker.
    // 'jackpot' joined when the slots fixed tiers went on the ledger. The
    // GRAND tier is deliberately not on it — the pot reaches 25,000,000 and
    // the daily cap is 1,000,000, so it is bounded by a rate instead (one a
    // day) and its lines are the reason this list is not simply "the casino".
    expect(log.LEDGER_SOURCES)
      .toEqual(['slots', 'craps', 'roulette', 'blackjack', 'jackpotTier']);
    const out = log.reconcile([user({ gambNet: -500 })], [
      line({ uid: 'u1', source: 'golf', amount: 450 }),
      line({ uid: 'u1', source: 'dailyBonus', amount: 100 }),
      line({ uid: 'u1', source: 'blackjack', amount: -500 }),
      line({ uid: 'u1', source: 'jackpot', amount: 500000 }),
      line({ uid: 'u1', source: 'lootBox', amount: -20000 }),
      line({ uid: 'u1', source: 'marketSale', amount: 90000 }),
    ]);
    expect(out).toEqual([]);
  });

  it('FLAGS A BLACKJACK LEDGER THAT DOES NOT MATCH THE HANDS LOGGED', () => {
    // The other half of the line above: adding blackjack to the list has to
    // mean the check can actually SEE it, not merely that it stops
    // complaining. A ledger showing a 400,000 win against a logged round of
    // 500 is the shape a forged settlement leaves behind.
    const out = log.reconcile([user({ gambNet: 400000 })], [
      line({ uid: 'u1', source: 'blackjack', amount: 500 }),
    ]);
    expect(out).toHaveLength(1);
  });

  it('ignores players whose ledger is from another day', () => {
    expect(log.reconcile([user({ gambDay: today - 1, gambNet: 900000 })], [])).toEqual([]);
  });

  it('has a tolerance, because the log is best-effort and drops lines', () => {
    const users = [user({ gambNet: 400 })];
    expect(log.reconcile(users, [line({ uid: 'u1', source: 'slots', amount: 300 })], { tolerance: 200 })).toEqual([]);
    expect(log.reconcile(users, [line({ uid: 'u1', source: 'slots', amount: 300 })], { tolerance: 50 })).toHaveLength(1);
  });
});

describe('the balance audit', () => {
  // The upgrade the whole ledger was tracking everything FOR: a balance is no
  // longer a number nobody can check. Expected is the baseline plus every coin
  // logged since, and anything left over arrived or vanished with no movement
  // behind it.
  const hour = 3600000;
  const now = Date.now();
  const at = (ms) => ({ toMillis: () => ms });
  const player = (over = {}) => ({
    uid: 'u1', displayName: 'Ann', coins: 1000,
    auditBase: 1000, auditAt: at(now - hour), ...over,
  });
  // `at`, not `atMs` — normalizeLine derives the millis from the Timestamp,
  // so passing atMs directly is silently ignored and the line reads as
  // undated. Two tests below passed vacuously that way before this was fixed:
  // an undated line is filtered out, so "no gap" was true for the wrong reason.
  const since = (over = {}) => line({ uid: 'u1', at: at(now - hour / 2), ...over });

  it('says nothing when the coins add up', () => {
    const out = log.auditBalances(
      [player({ coins: 1450 })],
      [since({ source: 'golf', amount: 450, stake: 0 })]);
    expect(out).toEqual([]);
  });

  it('FLAGS COINS THAT ARRIVED WITH NOTHING BEHIND THEM', () => {
    // The headline case: somebody's balance is a million up on what they
    // played for.
    const out = log.auditBalances(
      [player({ coins: 1000000 })],
      [since({ source: 'golf', amount: 450, stake: 0 })]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ name: 'Ann', actual: 1000000, expected: 1450, gap: 998550 });
  });

  it('flags coins that VANISHED too, which is the other half', () => {
    // Somebody taking another player's coins looks like this from the victim's
    // side, and only this — there is no line for a theft.
    const out = log.auditBalances([player({ coins: 10 })], []);
    expect(out[0].gap).toBe(-990);
  });

  it('counts spending as readily as earning', () => {
    const out = log.auditBalances(
      [player({ coins: 1000, auditBase: 21000 })],
      [since({ source: 'lootBox', amount: -20000, stake: 20000 })]);
    expect(out).toEqual([]);
  });

  it('REPORTS AN UNBASELINED PLAYER AS UNAUDITED, not as a finding', () => {
    // Without this the audit flags every player in the app with a gap the size
    // of their entire history — a screen of red that means nothing, which an
    // admin learns to ignore in a day and then misses the one real finding.
    const out = log.auditBalances([player({ auditBase: undefined, auditAt: undefined })], []);
    expect(out[0]).toMatchObject({ audited: false, actual: 1000 });
    expect(out[0].gap).toBeUndefined();
  });

  it('ignores lines from BEFORE the baseline, which are already inside it', () => {
    // Counting them twice would invent a gap out of an honest history.
    const out = log.auditBalances(
      [player({ coins: 1000 })],
      [line({ uid: 'u1', at: at(now - 5 * hour), source: 'golf', amount: 900, stake: 0 })]);
    expect(out).toEqual([]);
  });

  it('EXCLUDES its own corrections, or the Fix button could never close a gap', () => {
    // A correction that counted as a line would raise the expected balance by
    // exactly as much as it raised the real one. The gap would survive every
    // fix, forever.
    const out = log.auditBalances(
      [player({ coins: 5000, auditBase: 5000 })],
      [since({ source: log.AUDIT_SOURCE, amount: 4000 })]);
    expect(out).toEqual([]);
  });

  it('has a tolerance, since a dropped line leaves a real gap with nobody at fault', () => {
    const users = [player({ coins: 1100 })];
    expect(log.auditBalances(users, [], { tolerance: 200 })).toEqual([]);
    expect(log.auditBalances(users, [], { tolerance: 50 })).toHaveLength(1);
  });

  it('puts the worst gap at the top', () => {
    const out = log.auditBalances([
      player({ uid: 'u1', coins: 1500 }),
      player({ uid: 'u2', displayName: 'Bo', coins: 90000 }),
    ], []);
    expect(out.map(r => r.uid)).toEqual(['u2', 'u1']);
  });

  it('keeps each player to their OWN lines', () => {
    // A shared pot would let one player's honest earnings explain another's
    // invented ones.
    const out = log.auditBalances(
      [player({ uid: 'u1', coins: 5000 })],
      [line({ uid: 'u2', at: at(now - hour / 2), source: 'golf', amount: 4000, stake: 0 })]);
    expect(out[0].gap).toBe(4000);
  });
});

describe('a line the tracker does not recognise', () => {
  it('is shown rather than hidden, so it looks conspicuous', () => {
    // The safe direction for an unknown source: an unclassified row an admin
    // can see and ask about beats one that silently vanishes from every total.
    const l = line({ source: 'somethingNew' });
    expect(l.flow).toBe('unknown');
    expect(log.sourceLabel('somethingNew')).toBe('somethingNew');
    expect(log.summarize([l]).count).toBe(1);
  });

  it('is left out of the ledger check, which it cannot be part of', () => {
    expect(log.reconcile([{ uid: 'u1', gambDay: gambDayNumber(), gambNet: 0 }],
      [line({ uid: 'u1', source: 'somethingNew', amount: 5000 })])).toEqual([]);
  });
});
