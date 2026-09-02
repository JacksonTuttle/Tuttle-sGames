/**
 * settle.test.js — who may be paid, by whom, and what the ledger is told.
 *
 * THE TWO HOLES THIS FILE STANDS OVER, both closed in firestore.rules and both
 * mirrored here so the client never sends a write it knows will be refused:
 *
 *   ANYBODY COULD EMPTY ANYBODY'S ACCOUNT. The table is host-less, so whoever
 *   ticks settles every seat and the rule cannot demand a self-write. It
 *   demanded nothing else either, and blackjackTables/main takes any shape
 *   from any signed-in user — so a table holding a seat with the victim's uid
 *   and a `lastNetChange` of minus their balance, then a write of that balance
 *   to zero, was two ordinary writes to clean anybody out.
 *
 *   A HUNDRED COINS BECAME TWENTY-ONE BILLION IN FOUR WRITES. The payout is
 *   bounded at `balance * 120 + 5000`, which bounds one write and nothing
 *   else: each win raises the balance the next bound is taken from. Blackjack
 *   was the one casino game not on the daily gambling ledger, which is the
 *   ceiling that many writes cannot climb past.
 *
 * A REFUSED WRITE IS INVISIBLE, and on a shared table an invisible refusal is
 * how it wedges: the payout used to settle every seat and advance the table in
 * one transaction, so one refusal stopped the table for everyone, forever.
 * That is why `settleableSeats` exists at all — the writes it filters out are
 * ones the rule would refuse, and they are never sent.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs';

const h = vi.hoisted(() => ({ docs: {}, writes: [], faults: [] }));

// The error log is the whole point of the reporting tests below: a refused
// payout that is not written down here is a payout that failed in silence,
// which is how the settlement order stayed broken with an empty fault queue.
vi.mock('../../../utils/errorLog', () => ({
  logClientError: ({ where }) => { h.faults.push(where); },
}));

vi.mock('../../../firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  doc: (_db, _col, id) => ({ id }),
  getDoc: async (ref) => ({
    exists: () => h.docs[ref.id] !== undefined,
    data: () => h.docs[ref.id],
  }),
  setDoc: async (ref, data) => { h.writes.push({ uid: ref.id, data }); },
  increment: (n) => ({ __increment: n }),
}));

const {
  settlementFor, settleableSeats, settleRoundPayouts, finishPayoutRound, STARTING_COINS,
} = await import('../../../pages/games/blackjack/utils/settle');
const { gambDayNumber } = await import('../../../utils/economy/gamblingLedger');

const ROUND = 12;
const ME = 'me';
const THEM = 'them';

/** A seat that finished the round `net` coins up (or down). */
const seat = (uid, net, over = {}) => ({
  occupied: true, uid, lastNetChange: net,
  hands: [{ bet: 500, status: 'stand', cards: [] }], ...over,
});

beforeEach(() => { h.docs = {}; h.writes = []; h.faults = []; });

describe('what one seat does to one balance', () => {
  it('pays a win', () => {
    expect(settlementFor(seat(ME, 750), { coins: 5000 }, ROUND))
      .toEqual({ uid: ME, coins: 5750, delta: 750 });
  });

  it('takes a loss', () => {
    expect(settlementFor(seat(ME, -500), { coins: 5000 }, ROUND))
      .toEqual({ uid: ME, coins: 4500, delta: -500 });
  });

  it('ADDS BACK A BUST THAT WAS ALREADY TAKEN', () => {
    // The busted hand was deducted the instant it busted, so the balance is
    // already 4,500 — but `lastNetChange` still carries the full -500. Leaving
    // this term out is what wedged the table the last time this was touched:
    // the rule refuses the arithmetic, the payout transaction throws, and the
    // client retries it every second forever.
    expect(settlementFor(seat(ME, -500), {
      coins: 4500, bjBustRound: ROUND, bjBustPaid: 500,
    }, ROUND)).toEqual({ uid: ME, coins: 4500, delta: 0 });
  });

  it('IGNORES A BUST CREDIT LEFT OVER FROM AN EARLIER ROUND', () => {
    // Scoped to the round being settled, or last round's deduction would be
    // refunded again on this one — the same coins handed back twice.
    expect(settlementFor(seat(ME, -500), {
      coins: 4500, bjBustRound: ROUND - 1, bjBustPaid: 500,
    }, ROUND)).toEqual({ uid: ME, coins: 4000, delta: -500 });
  });

  it('will not take a balance below zero', () => {
    expect(settlementFor(seat(ME, -900), { coins: 400 }, ROUND))
      .toEqual({ uid: ME, coins: 0, delta: -400 });
  });

  it('says nothing to do for a round already paid', () => {
    expect(settlementFor(seat(ME, 750), {
      coins: 5000, bjLastSettledRound: ROUND,
    }, ROUND)).toBeNull();
  });

  it('says nothing to do for a seat with no result', () => {
    expect(settlementFor(seat(ME, null), { coins: 5000 }, ROUND)).toBeNull();
    expect(settlementFor({ occupied: false, uid: null }, { coins: 5000 }, ROUND)).toBeNull();
  });

  it('assumes the starting balance for a player with no document yet', () => {
    expect(settlementFor(seat(ME, 50), null, ROUND))
      .toEqual({ uid: ME, coins: STARTING_COINS + 50, delta: 50 });
  });
});

describe('who this client may settle', () => {
  const pick = (seats, docs, me = ME) =>
    settleableSeats(seats, ROUND, me, docs).map(s => `${s.uid}:${s.delta}`);

  it('SETTLES MY OWN LOSS', () => {
    expect(pick([seat(ME, -500)], { [ME]: { coins: 5000 } })).toEqual(['me:-500']);
  });

  it('SETTLES SOMEBODY ELSE’S WIN', () => {
    // The whole reason this is not a self-write rule: whoever ticks pays the
    // table, and a player whose tab froze still has to get their money.
    expect(pick([seat(THEM, 750)], { [THEM]: { coins: 5000 } })).toEqual(['them:750']);
  });

  it('REFUSES TO TAKE COINS FROM SOMEBODY ELSE', () => {
    // The drain. With this line gone the client sends the write, the rule
    // refuses it, and the refusal is silent — so the bug would look like
    // nothing at all until somebody noticed a balance at zero.
    expect(pick([seat(THEM, -500)], { [THEM]: { coins: 5000 } })).toEqual([]);
  });

  it('refuses to take even one coin from somebody else', () => {
    expect(pick([seat(THEM, -1)], { [THEM]: { coins: 5000 } })).toEqual([]);
  });

  it('SETTLES SOMEBODY ELSE’S BUSTED ROUND, which moves nothing', () => {
    // The ordinary write the ticking client actually makes, and the reason
    // the test is on the REAL balance movement rather than on lastNetChange:
    // the seat's net is -500 but the balance does not move, because the bust
    // was already taken. Gated on the net instead, this would be refused and
    // the table would stop.
    expect(pick([seat(THEM, -500)], {
      [THEM]: { coins: 4500, bjBustRound: ROUND, bjBustPaid: 500 },
    })).toEqual(['them:0']);
  });

  it('takes everyone it can and drops only the ones it cannot', () => {
    const seats = [seat(ME, -500), seat(THEM, -500), seat('c', 200)];
    expect(pick(seats, {
      [ME]: { coins: 5000 }, [THEM]: { coins: 5000 }, c: { coins: 5000 },
    })).toEqual(['me:-500', 'c:200']);
  });

  it('SKIPS A PLAYER WHOSE DOCUMENT COULD NOT BE READ', () => {
    // A MISSING KEY means the read threw; settleRoundPayouts stores an
    // explicit null when the read succeeded and there simply is no document.
    // The settlement writes an ABSOLUTE coins figure, so treating an unread
    // document as a brand-new one computes it from the starting 100 and
    // overwrites whatever that player actually holds — a read failure turning
    // into somebody's balance being wiped.
    expect(pick([seat(THEM, 200)], {})).toEqual([]);
  });

  it('still settles a player who genuinely has no document yet', () => {
    // The other half, so the skip above is about UNREAD and not about EMPTY.
    expect(pick([seat(THEM, 200)], { [THEM]: null })).toEqual(['them:200']);
  });
});

describe('the writes it actually sends', () => {
  it('WRITES THE LEDGER IN THE SAME WRITE AS THE COINS', async () => {
    // The rule checks them together — `gambNet` must land on exactly the
    // prior net plus this write's movement — so a settlement that wrote the
    // coins and left the ledger alone would simply be refused.
    h.docs[ME] = { coins: 5000 };
    await settleRoundPayouts([seat(ME, 750)], ROUND, ME);
    expect(h.writes).toHaveLength(1);
    expect(h.writes[0].data).toEqual({
      coins: 5750,
      bjLastSettledRound: ROUND,
      gambDay: gambDayNumber(),
      gambNet: 750,
    });
  });

  it('ADDS TO AN OPEN DAY RATHER THAN OVERWRITING IT', async () => {
    // Written absolutely on a fresh day and incremented within one, so two
    // settlements landing at once cannot clobber each other's ledger.
    h.docs[ME] = { coins: 5000, gambDay: gambDayNumber(), gambNet: 4000 };
    await settleRoundPayouts([seat(ME, 750)], ROUND, ME);
    expect(h.writes[0].data.gambNet).toEqual({ __increment: 750 });
  });

  it('starts a fresh day absolutely, not from yesterday’s total', async () => {
    h.docs[ME] = { coins: 5000, gambDay: gambDayNumber() - 1, gambNet: 900000 };
    await settleRoundPayouts([seat(ME, 750)], ROUND, ME);
    expect(h.writes[0].data.gambNet).toBe(750);
  });

  it('TELLS THE LEDGER WHAT THE BALANCE ACTUALLY DID, NOT WHAT THE SEAT SAYS', async () => {
    // A busted round moves no coins — the deduction was taken when it busted
    // and its own write told the ledger. Reporting the seat's -500 here would
    // count one loss twice and bring the player's daily ceiling down early.
    h.docs[ME] = { coins: 4500, bjBustRound: ROUND, bjBustPaid: 500 };
    await settleRoundPayouts([seat(ME, -500)], ROUND, ME);
    expect(h.writes[0].data.gambNet).toBe(0);
  });

  it('SENDS NOTHING FOR A SEAT IT MAY NOT SETTLE', async () => {
    h.docs[THEM] = { coins: 5000 };
    await settleRoundPayouts([seat(THEM, -500)], ROUND, ME);
    expect(h.writes, 'it tried to take another player’s coins').toHaveLength(0);
  });

  it('CARRIES ON AFTER ONE PLAYER’S WRITE IS REFUSED', async () => {
    // The wedge, in one test. These used to be one transaction with the
    // table's own phase change, so a single refusal stopped the round from
    // ever closing — for everybody — and the client retried it every second
    // treating the failure as ordinary contention.
    const { setDoc } = await import('firebase/firestore');
    const real = setDoc;
    h.docs[ME] = { coins: 5000 };
    h.docs.c = { coins: 5000 };
    const seats = [seat(ME, 100), seat('c', 200)];
    // Refuse the first one the way Firestore would.
    let first = true;
    vi.mocked?.(real);
    const spy = vi.spyOn(await import('firebase/firestore'), 'setDoc')
      .mockImplementation(async (ref, data) => {
        if (first) { first = false; throw new Error('PERMISSION_DENIED'); }
        h.writes.push({ uid: ref.id, data });
      });
    await settleRoundPayouts(seats, ROUND, ME);
    spy.mockRestore();
    expect(h.writes.map(w => w.uid), 'the second player was never paid').toEqual(['c']);
  });
});

/**
 * ── THE ORDER THE ROUND IS CLOSED IN ────────────────────────────────────────
 *
 * The bug this file's neighbours could not see, because they all seed a table
 * parked in 'payout' and settle against it — which is not what the app did.
 *
 * tick() advanced the table INSIDE its transaction and sent the settlements
 * afterwards. isValidBlackjackSettlement re-reads blackjackTables/main and
 * ends with `t.phase == 'payout' && t.roundNumber == round`, and by then the
 * table said 'betting' at roundNumber + 1 with every lastNetChange cleared. So
 * every payout in the game was refused, for every seat, on every round — and
 * the bare catch in settleRoundPayouts meant the only symptom was that coins
 * never moved.
 *
 * Nothing about that is visible in a rule or in a diff. What makes it a thing
 * a test can hold is that the sequence is now its own function.
 */
describe('closing out a finished round', () => {
  const table = { roundNumber: 9, seats: [{ uid: 'a', lastNetChange: 100 }] };

  it('SETTLES BEFORE IT ADVANCES THE TABLE', async () => {
    const order = [];
    await finishPayoutRound({
      table,
      myUid: 'a',
      settle: async () => { order.push('settle'); },
      advance: async () => { order.push('advance'); },
    });
    expect(order, 'the table advanced before the payouts were sent — every '
      + 'settlement will be refused against a table that has left payout')
      .toEqual(['settle', 'advance']);
  });

  it('hands the settler the round it is closing, not the next one', async () => {
    let seen = null;
    await finishPayoutRound({
      table, myUid: 'a',
      settle: async (seats, roundNumber) => { seen = { seats, roundNumber }; },
      advance: async () => {},
    });
    expect(seen.roundNumber).toBe(9);
    expect(seen.seats).toBe(table.seats);
  });

  it('ADVANCES EVEN WHEN THE SETTLEMENT THROWS', async () => {
    // The wedge, guarded from the other side. A round that cannot be paid must
    // still end, or one player's problem stops the table for everybody — which
    // is exactly what the old all-in-one transaction did.
    let advanced = false;
    await finishPayoutRound({
      table, myUid: 'a',
      settle: async () => { throw new Error('PERMISSION_DENIED'); },
      advance: async () => { advanced = true; },
    });
    expect(advanced, 'a refused settlement left the table stuck in payout').toBe(true);
  });

  it('tells the advance which round it settled, so it cannot skip one', async () => {
    // The advance re-reads the table and only writes if it is still in payout
    // at this round; two clients reaching it at once would otherwise deal one
    // round and skip the next.
    let seen = null;
    await finishPayoutRound({
      table, myUid: 'a',
      settle: async () => {},
      advance: async (roundNumber) => { seen = roundNumber; },
    });
    expect(seen).toBe(9);
  });
});

describe('the component still closes the round in that order', () => {
  /**
   * A SOURCE SCAN, because the helper above can be correct while the caller
   * has gone back to doing it inline — which is precisely the state this bug
   * shipped in. The invariant is narrow and easy to state: tick()'s payout
   * branch must not WRITE to the table. It may decide the round is over; the
   * advance happens afterwards, once the settlements have been sent against a
   * table that is still in 'payout'.
   */
  const src = () => fs.readFileSync('src/pages/games/blackjack/BlackjackTable.jsx', 'utf8');

  /** The body of `if (t.phase === 'payout') { ... }` inside the transaction. */
  const payoutBranch = (text) => {
    const start = text.indexOf("if (t.phase === 'payout')");
    expect(start, 'the payout branch has been renamed — this guard is now blind')
      .toBeGreaterThan(-1);
    // To the end of the transaction callback, which is the next line that
    // closes it at this indentation.
    const end = text.indexOf('\n      });', start);
    expect(end).toBeGreaterThan(start);
    return text.slice(start, end);
  };

  it('DOES NOT ADVANCE THE TABLE INSIDE THE TRANSACTION', () => {
    expect(payoutBranch(src()),
      'tick() writes the table during payout again. The settlement writes go '
      + 'out after this transaction commits, and isValidBlackjackSettlement '
      + 're-reads the table and requires phase payout at the same round — so '
      + 'advancing here refuses every payout in the game, silently.')
      .not.toMatch(/tx\.set/);
  });

  it('and the guard is looking at the right code', () => {
    // The vacuous shape of the test above is a slice that found nothing. The
    // branch must still be the one that decides a round is finished.
    expect(payoutBranch(src())).toContain('payoutEndsAt');
    expect(payoutBranch(src())).toContain('toSettle');
    // And a control: tx.set IS present elsewhere in the file, so the assertion
    // above is not passing because the string never appears at all.
    expect(src()).toMatch(/tx\.set/);
  });
});

describe('a payout that is refused', () => {
  const ME = 'me';
  const ROUND = 4;
  const seat = (uid, lastNetChange) => ({ uid, lastNetChange });

  /** Make every settlement write fail the way a rules refusal does. */
  const refuseWrites = async () => {
    const mod = await import('firebase/firestore');
    return vi.spyOn(mod, 'setDoc').mockImplementation(async () => {
      throw Object.assign(new Error('Missing or insufficient permissions.'),
        { code: 'permission-denied' });
    });
  };

  it('REPORTS A REFUSED PAYOUT instead of swallowing it', async () => {
    /**
     * The catch here was bare, and that is why a total payout outage produced
     * an empty error log — the queue said "No unresolved faults" while not one
     * player had been paid for as long as the bug had been live.
     *
     * A refusal still must not throw. It must be VISIBLE.
     */
    h.docs[ME] = { coins: 5000 };
    const spy = await refuseWrites();
    await settleRoundPayouts([seat(ME, 500)], ROUND, ME);
    spy.mockRestore();
    expect(h.faults, 'a player was not paid and nothing was written down')
      .toEqual(['bj-settle-win']);
  });

  it('says which direction the money was going', async () => {
    // Two stable keys, because "a player was not paid what they won" and "a
    // loss failed to apply" are different bugs and must not share a row.
    h.docs[ME] = { coins: 5000 };
    const spy = await refuseWrites();
    await settleRoundPayouts([seat(ME, -500)], ROUND, ME);
    spy.mockRestore();
    expect(h.faults).toEqual(['bj-settle-loss']);
  });

  it('SAYS NOTHING when another client settled the seat first', async () => {
    /**
     * Any client may drive the table, so two can settle the same seat at once
     * and the second is refused because bjLastSettledRound is already this
     * round. That is the mechanism working. Logging it would file an issue
     * every round on a table with two people at it, and a queue full of
     * non-faults is a queue nobody reads.
     */
    h.docs[ME] = { coins: 5000 };
    const mod = await import('firebase/firestore');
    const spy = vi.spyOn(mod, 'setDoc').mockImplementation(async () => {
      // The other client's write lands, then ours is refused.
      h.docs[ME] = { coins: 5500, bjLastSettledRound: ROUND };
      throw Object.assign(new Error('Missing or insufficient permissions.'),
        { code: 'permission-denied' });
    });
    await settleRoundPayouts([seat(ME, 500)], ROUND, ME);
    spy.mockRestore();
    expect(h.faults, 'a routine race was filed as a fault').toEqual([]);
  });

  it('never throws, whatever happens — the table has to keep moving', async () => {
    h.docs[ME] = { coins: 5000 };
    const spy = await refuseWrites();
    await expect(settleRoundPayouts([seat(ME, 500)], ROUND, ME)).resolves.toBeUndefined();
    spy.mockRestore();
  });
});
