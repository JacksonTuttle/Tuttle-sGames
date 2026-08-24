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

const h = vi.hoisted(() => ({ docs: {}, writes: [] }));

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
  settlementFor, settleableSeats, settleRoundPayouts, STARTING_COINS,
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

beforeEach(() => { h.docs = {}; h.writes = []; });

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
