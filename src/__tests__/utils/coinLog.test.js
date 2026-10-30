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
import fs from 'node:fs';

const h = vi.hoisted(() => ({
  added: [], guest: false, fail: false,
  /** Pages the stubbed getDocs hands back, oldest page last — see the
   *  fetchLinesSince cases. Each entry is one page of raw docs. */
  pages: [], asked: [],
}));

vi.mock('../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'u1', displayName: 'Signed In' } },
}));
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
  // Pages are served in order, one per call, so a test describes what the
  // pagination walks through rather than what a single read returns.
  getDocs: async (q) => {
    h.asked.push(q);
    const page = h.pages.shift() || [];
    const docs = page.map((d, i) => ({ id: `p${h.asked.length}-${i}`, data: () => d }));
    return { docs, empty: docs.length === 0, size: docs.length };
  },
  onSnapshot: vi.fn(),
  orderBy: (f, d) => ({ orderBy: f, d }),
  limit: (n) => ({ limit: n }),
  startAfter: (cur) => ({ startAfter: cur }),
  query: (...parts) => parts,
  where: (f, op, v) => ({ f, op, v }),
  serverTimestamp: () => ({ __serverTimestamp: true }),
}));

/**
 * TWO MODULES, ONE SUBJECT. Writing a line is coinLog (the entry chunk has to
 * carry it — logCoins is called by the home screen's own hooks); reading the
 * log is coinAudit, which only the admin tracker imports. The split is a perf
 * one and it is asserted on its own below; the arithmetic cases below do not
 * care which file a function lives in, so they go through one namespace.
 */
const write = await import('../../utils/economy/coinLog');
const audit = await import('../../utils/economy/coinAudit');
const log = { ...write, ...audit };
const { gambDayNumber } = await import('../../utils/economy/gamblingLedger');

/** A normalized line, as the tracker sees one. */
const line = (over = {}) => log.normalizeLine('x', {
  uid: 'u1', name: 'Ann', source: 'slots', amount: -100, stake: 100, detail: '', ...over,
});

beforeEach(() => {
  h.added.length = 0; h.guest = false; h.fail = false;
  h.pages = []; h.asked = [];
});

/**
 * ── THE AUDIT'S OWN READ ────────────────────────────────────────────────────
 *
 * The balance audit used to be handed the 400-line LIVE FEED while computing
 * "baseline plus every line since". Any baseline older than those 400 lines
 * meant every line before the window was missing from the sum, so the audit
 * reported a gap the size of what it could not see — and the Fix button beside
 * that row sets a balance to what the audit says. On a false gap it does not
 * report coins missing; it is what makes them missing, irreversibly.
 *
 * In this app one for-fun golf round is five lines, so four hundred lines is a
 * busy evening.
 *
 * So the audit reads its own lines and says HOW FAR BACK it got. `coverFrom`
 * is the earliest moment the result is complete from, and 0 means it reached
 * the start of the log and nothing is missing at all.
 */
describe('reading back far enough to add up', () => {
  const page = (n, startMs, step = 1000) => Array.from({ length: n }, (_, i) => ({
    uid: 'u1', name: 'Ann', source: 'golf', amount: 1, stake: 0,
    at: { toMillis: () => startMs - i * step },
  }));

  it('STOPS AS SOON AS IT HAS REACHED THE MOMENT ASKED FOR', async () => {
    // Two pages are available; the first already reaches back past `sinceMs`,
    // so the second must never be asked for. A read that kept going would be
    // correct and wasteful; one that stopped too early is the fault.
    h.pages = [page(500, 10_000_000, 10_000), page(500, 4_000_000, 10_000)];
    const out = await log.fetchLinesSince(9_000_000, { page: 500 });
    expect(h.asked, 'it asked for a page it did not need').toHaveLength(1);
    expect(out.complete).toBe(true);
    expect(out.coverFrom).toBe(10_000_000 - 499 * 10_000);
    expect(out.lines).toHaveLength(500);
  });

  it('KEEPS GOING UNTIL IT DOES, which is the whole fix', async () => {
    /**
     * Sabotage: make this read one page and stop — which is what the old
     * audit effectively did — and `lines` is 500 instead of 1,000 and
     * `coverFrom` never reaches the baseline it was asked about.
     */
    h.pages = [page(500, 10_000_000, 1000), page(500, 9_499_000, 1000)];
    const out = await log.fetchLinesSince(9_100_000, { page: 500 });
    expect(h.asked, 'it gave up before reaching the moment asked for').toHaveLength(2);
    expect(out.lines).toHaveLength(1000);
    expect(out.coverFrom).toBeLessThanOrEqual(9_100_000);
    expect(out.complete).toBe(true);
  });

  it('REPORTS coverFrom 0 WHEN IT REACHED THE START OF THE LOG', async () => {
    // A short page means there is nothing older, and that is the one case
    // where no baseline can be out of range however old it is. Reporting
    // anything but 0 here would make the audit refuse to judge everybody.
    h.pages = [page(12, 10_000_000)];
    const out = await log.fetchLinesSince(0, { page: 500 });
    expect(out.coverFrom).toBe(0);
    expect(out.complete).toBe(true);
    expect(out.lines).toHaveLength(12);
  });

  it('answers at all when the log is empty', async () => {
    const out = await log.fetchLinesSince(123);
    expect(out).toEqual({ lines: [], coverFrom: 0, complete: true });
  });

  it('IS BOUNDED, and says it did not finish', async () => {
    // A log longer than the ceiling must not turn this into an unbounded read
    // on somebody's phone, and the caller has to be able to tell the
    // difference between "it all adds up" and "I could not see all of it".
    h.pages = Array.from({ length: 10 }, (_, p) => page(2, 10_000_000 - p * 10_000));
    const out = await log.fetchLinesSince(0, { page: 2, maxLines: 6 });
    expect(out.complete).toBe(false);
    expect(out.lines).toHaveLength(6);
    expect(out.coverFrom, 'it claimed to cover further back than it read')
      .toBeGreaterThan(0);
  });
});

/**
 * ── THE WRITE PATH CARRIES NOTHING THAT READS ───────────────────────────────
 *
 * coinLog.js is in the ENTRY CHUNK and has to be: `logCoins` is called by the
 * daily bonus and the challenge hooks, which the home screen renders. So every
 * phone downloads it to look at the home screen, and anything else in it is
 * weight paid by everybody for a screen one person opens.
 *
 * That is not hypothetical. Adding a paginated read to it for the balance
 * audit took the first load to 48 bytes under the gate; moving the whole
 * READING half out — the table, the labels, the feed, the totals, the money
 * view, the ledger check, the audit — brought it in a kilobyte BELOW where it
 * started. See the note in scripts/lib/bundleBudget.mjs.
 *
 * Rollup cannot help here: it keeps a module something on the path imports and
 * it cannot drop an import that module itself uses. So the only thing holding
 * the saving is the import list, and the only thing holding the import list is
 * this.
 */
/**
 * ── WHOSE NAME GOES ON A LINE ───────────────────────────────────────────────
 *
 * An admin may now write a line about another player: every grant, reset,
 * correction and approved custom tag logs under the TARGET's uid, and the rule
 * refused all of them until `|| isAdminEmail()` was added to coinLog's create
 * clause (see the notes doc). That makes the name fallback load-bearing, where
 * before it could only ever name the one person it was about.
 */
describe('the name on a line somebody else wrote', () => {
  it('IS NOT THE SIGNED-IN ADMIN\'S', async () => {
    /**
     * The tracker shows the NAME. Falling back to the signed-in name on a
     * cross-uid line labels an admin grant with the admin's own name while the
     * uid says somebody else — so the Players tab reads as the admin paying
     * themselves, which is the one thing that page exists to make visible and
     * would now be pointing at the wrong person.
     *
     * Sabotage: drop the `uid === auth.currentUser?.uid` guard and this comes
     * back 'Signed In'.
     */
    await log.logCoins({ uid: 'someone-else', source: 'adminGrant', amount: 500000 });
    expect(h.added[0].data.name).toBe('Someone');
    expect(h.added[0].data.uid, 'the uid is what the audit joins on').toBe('someone-else');
  });

  it('is still the signed-in name on your own line', async () => {
    // The control, and the reason the fallback exists at all: every ordinary
    // payout logs without a name and the feed has to read as people.
    await log.logCoins({ uid: 'u1', source: 'golf', amount: 100 });
    expect(h.added[0].data.name).toBe('Signed In');
  });

  it('and an explicit name always wins', async () => {
    // Which is what the admin paths actually pass — they read the target's
    // displayName off their document first. The fallback is the case where
    // that document had no name on it.
    await log.logCoins({ uid: 'someone-else', name: 'Bo', source: 'adminGrant', amount: 1 });
    expect(h.added[0].data.name).toBe('Bo');
  });
});

describe('what the write path is allowed to carry', () => {
  const source = fs.readFileSync('src/utils/economy/coinLog.js', 'utf8');

  it('IMPORTS ONLY WHAT WRITING A LINE NEEDS', () => {
    /**
     * Sabotage: put `onSnapshot` (or a query helper, or `startAfter`) back in
     * coinLog.js and this fails by name. Anything that reads the log belongs
     * in coinAudit.js, which only a lazy screen imports.
     */
    const imported = source.match(/import \{([^}]*)\} from 'firebase\/firestore'/)?.[1] || '';
    const names = imported.split(',').map(t => t.trim().split(/\s+as\s+/)[0]).filter(Boolean);
    expect(names.sort()).toEqual(['addDoc', 'collection', 'serverTimestamp']);
  });

  it('exports only what something other than the tracker asks for', () => {
    // Every other export was read by CoinTracker and nobody else. A new one
    // here is a new thing on every phone's first load, so it should be a
    // decision rather than a habit.
    const names = [...source.matchAll(/^export (?:const|function|async function) (\w+)/gm)]
      .map(m => m[1]);
    expect(names.sort()).toEqual(
      ['AUDIT_SOURCE', 'MAX_COIN_RECORD', 'MAX_DETAIL_LEN', 'coinLogRef', 'logCoins']);
  });

  it('and the reading half really is somewhere else', () => {
    // The other direction: a build that simply DELETED the audit would pass
    // both cases above.
    for (const name of ['COIN_SOURCES', 'listenCoinLog', 'auditBalances', 'fetchLinesSince']) {
      expect(typeof audit[name], `${name} is not in coinAudit`).not.toBe('undefined');
    }
  });
});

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

describe('a baseline the lines do not reach back to', () => {
  const hour = 3600000;
  const now = Date.now();
  const at = (ms) => ({ toMillis: () => ms });
  const player = (over = {}) => ({
    uid: 'u1', displayName: 'Ann', coins: 900000,
    auditBase: 1000, auditAt: at(now - 7 * 24 * hour), ...over,
  });

  it('IS NOT GIVEN A GAP, because there is no honest total to compare', () => {
    /**
     * The read got back an hour; this baseline is a week old. Every line in
     * between is missing from the sum, so a gap computed here is the size of
     * what the audit cannot see — and the action offered beside it moves coins
     * for real.
     *
     * Sabotage: drop the coverFrom branch and this row comes back audited with
     * a +899,000 gap.
     */
    const out = log.auditBalances([player()], [], { coverFrom: now - hour });
    expect(out).toHaveLength(1);
    expect(out[0].audited, 'it claimed to have audited a balance it could not add up').toBe(false);
    expect(out[0].stale).toBe(true);
    expect(out[0].gap, 'it produced a gap from an incomplete reading').toBeUndefined();
    expect(out[0].expected).toBeUndefined();
  });

  it('still audits one the lines DO reach', () => {
    // The control: the guard must not swallow the finding the audit exists for.
    const out = log.auditBalances(
      [player({ auditAt: at(now - hour) })], [], { coverFrom: now - 2 * hour });
    expect(out[0].audited).toBe(true);
    expect(out[0].gap).toBe(899000);
  });

  it('audits everybody when the read reached the start of the log', () => {
    // coverFrom 0 is "nothing is missing", which has to mean nobody is out of
    // range — otherwise a fresh log would refuse to judge every player in it.
    const out = log.auditBalances([player()], [], { coverFrom: 0 });
    expect(out[0].audited).toBe(true);
    expect(out[0].stale).toBeUndefined();
  });

  it('is unchanged when no coverage is stated at all', () => {
    // Callers that pass nothing (every existing test, and reconcile's own
    // path) must behave exactly as before.
    const out = log.auditBalances([player()], []);
    expect(out[0].audited).toBe(true);
    expect(out[0].gap).toBe(899000);
  });

  it('a player with no baseline is still just unbaselined, not stale', () => {
    // Two different "cannot audit this" states, and they need different
    // answers on screen: one has never been started, the other has been
    // outrun by the prune.
    const out = log.auditBalances(
      [player({ auditBase: undefined, auditAt: undefined })], [], { coverFrom: now - hour });
    expect(out[0].audited).toBe(false);
    expect(out[0].stale).toBeUndefined();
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
