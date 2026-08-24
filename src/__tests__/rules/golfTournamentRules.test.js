/**
 * golfTournamentRules.test.js — the tournament's rules, actually executed.
 *
 * The collection had no rules tests at all until a forfeit needed writing, and
 * a forfeit is exactly the kind of change that must not be reasoned about on
 * paper: it adds a SECOND legal document shape to a collection whose whole job
 * is to bound how many rounds a player may post.
 *
 * The thing being protected is one sentence: A PLAYER GETS TWO ATTEMPTS AT A
 * ROUND, THREE IN THE CHAMPIONSHIP, AND NO MORE. Every case below is a way
 * somebody might get a third.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import fs from 'fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, deleteField, serverTimestamp } from 'firebase/firestore';

let env;
const ME = 'player1';
const OTHER = 'player2';
const COL = 'golfTournamentScores';
const TOUR = '2026-08-21';

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: `demo-tour-${Date.now()}`,
    firestore: {
      rules: fs.readFileSync('firestore.rules', 'utf8'),
      host: '127.0.0.1',
      port: 8089,
    },
  });
});
afterAll(async () => { if (env) await env.cleanup(); });
beforeEach(async () => { if (env) await env.clearFirestore(); });

const as = (uid) => env.authenticatedContext(uid, { email: `${uid}@example.com` }).firestore();
const id = (round, uid = ME) => `${TOUR}_${round}_${uid}`;
const seed = (round, data, uid = ME) => env.withSecurityRulesDisabled(
  (ctx) => setDoc(doc(ctx.firestore(), COL, id(round, uid)), data));

/**
 * A real eighteen-hole card, totalling what it says it totals.
 *
 * The first version made this by putting the whole difference on the last
 * hole, which for anything under 55 meant a hole of ZERO or FEWER strokes —
 * an invalid card. The rules then refused it correctly, and the test read that
 * refusal as a verdict about forfeits. A fixture that cannot build a legal
 * card is not testing the rule it names, so this one throws instead.
 */
const card = (total = 54, round = 1, uid = ME) => {
  if (total < 18 || total > 18 * 60) throw new Error(`unbuildable card: ${total}`);
  const holes = Array(18).fill(1);
  let left = total - 18;
  for (let i = 0; i < 18 && left > 0; i += 1) {
    const add = Math.min(59, left);
    holes[i] += add;
    left -= add;
  }
  if (holes.some(s => s < 1 || s > 60)) throw new Error('fixture built an illegal hole');
  return {
    tournament: TOUR, round, uid,
    name: 'Me', photoURL: null,
    holeStrokes: holes,
    totalStrokes: total,
    totalPar: 54,
    scoreToPar: total - 54,
    attempts: 1,
    postedAt: Date.now(),
  };
};

/** What forfeitAttempt writes when there is no document yet. */
const forfeit = (round = 1, uid = ME) => ({
  tournament: TOUR, round, uid, name: 'Me', photoURL: null,
  attempts: 1, forfeited: true, updatedAt: serverTimestamp(),
});

const tryCreate = async (db, round, data, uid = ME) => {
  try { await setDoc(doc(db, COL, id(round, uid)), data); return 'allowed'; }
  catch { return 'denied'; }
};
const tryUpdate = async (db, round, payload, uid = ME) => {
  try { await updateDoc(doc(db, COL, id(round, uid)), payload); return 'allowed'; }
  catch { return 'denied'; }
};

describe('posting a card', () => {
  it('takes a real eighteen-hole round', async () => {
    expect(await tryCreate(as(ME), 1, card(54))).toBe('allowed');
  });

  it('refuses a card whose total is not the sum of its holes', async () => {
    expect(await tryCreate(as(ME), 1, { ...card(54), totalStrokes: 18 })).toBe('denied');
  });

  it('refuses a round written into somebody else\'s document', async () => {
    expect(await tryCreate(as(OTHER), 1, card(54))).toBe('denied');
  });
});

describe('giving up a round', () => {
  it('LETS A PLAYER SPEND AN ATTEMPT WITH NO CARD', async () => {
    // The whole point: an attempt is spent, nothing is scored.
    expect(await tryCreate(as(ME), 1, forfeit(1))).toBe('allowed');
  });

  it('REFUSES A FORFEIT CARRYING A SCORE, even a zero', async () => {
    // A forfeit with totalStrokes: 0 is a hole-in-one on all eighteen, and
    // every board in this app reads a number wherever it finds one.
    expect(await tryCreate(as(ME), 1, {
      ...forfeit(1), totalStrokes: 0, holeStrokes: Array(18).fill(0), scoreToPar: -54,
    })).toBe('denied');
  });

  it('COUNTS TOWARDS THE LIMIT — a forfeit then two cards is refused', async () => {
    // Two attempts. If the forfeit did not count, this is three rounds.
    await seed(1, { ...forfeit(1), updatedAt: null });
    expect(await tryUpdate(as(ME), 1, { ...card(50), attempts: 2 })).toBe('allowed');
    expect(await tryUpdate(as(ME), 1, { ...card(48), attempts: 3 })).toBe('denied');
  });

  it('lets a real card land on top of a forfeit', async () => {
    // There is no stored total to beat, and the card must still be written.
    await seed(1, { ...forfeit(1), updatedAt: null });
    expect(await tryUpdate(as(ME), 1, { ...card(61), attempts: 2 })).toBe('allowed');
  });

  it('REFUSES A FORFEIT THAT WOULD ERASE A POSTED CARD', async () => {
    // The dangerous one. A player who shot badly and can see the cut coming
    // must not be able to wipe the card off the board on Wednesday morning.
    await seed(1, card(80));
    expect(await tryUpdate(as(ME), 1, {
      attempts: 2,
      totalStrokes: deleteField(), holeStrokes: deleteField(), scoreToPar: deleteField(),
    })).toBe('denied');
  });

  it('keeps a stored card exactly as it is when a later round is given up', async () => {
    // The championship allows three, so this is reachable: one card posted,
    // a second round started and binned.
    await seed(3, { ...card(54, 3), round: 3 });
    expect(await tryUpdate(as(ME), 3, { attempts: 2 })).toBe('allowed');
  });

  it('REFUSES A FORFEIT PAST THE ATTEMPTS THE ROUND ALLOWS', async () => {
    await seed(1, { ...forfeit(1), updatedAt: null, attempts: 2 });
    expect(await tryUpdate(as(ME), 1, { attempts: 3 })).toBe('denied');
  });

  it('refuses a forfeit into somebody else\'s round', async () => {
    expect(await tryCreate(as(OTHER), 1, forfeit(1))).toBe('denied');
  });
});

describe('the attempt limit itself', () => {
  it('allows a second card that improves', async () => {
    await seed(1, card(61));
    expect(await tryUpdate(as(ME), 1, { ...card(54), attempts: 2 })).toBe('allowed');
  });

  it('REFUSES A THIRD CARD IN ROUND 1', async () => {
    await seed(1, { ...card(61), attempts: 2 });
    expect(await tryUpdate(as(ME), 1, { ...card(54), attempts: 3 })).toBe('denied');
  });

  it('allows a third in the CHAMPIONSHIP, which is the one round that has it', async () => {
    await seed(3, { ...card(61, 3), round: 3, attempts: 2 });
    expect(await tryUpdate(as(ME), 3, { ...card(54, 3), round: 3, attempts: 3 }))
      .toBe('allowed');
  });

  it('REFUSES AN ATTEMPT THAT SKIPS A NUMBER', async () => {
    // attempts is the only counter here, so a jump from 1 to 3 would be a
    // round nobody played and one fewer that anybody could check.
    await seed(1, card(61));
    expect(await tryUpdate(as(ME), 1, { ...card(54), attempts: 3 })).toBe('denied');
  });

  it('REFUSES A CARD THAT GOT WORSE, while still charging the attempt', async () => {
    // Posting a worse card on purpose is how you dodge a cut you would
    // otherwise have made.
    await seed(1, card(54));
    expect(await tryUpdate(as(ME), 1, { ...card(80), attempts: 2 })).toBe('denied');
  });
});

/**
 * ── THE PAYOUT ──────────────────────────────────────────────────────────────
 *
 * The tournament pays itself now. This is the clause that lets it, and it is
 * the leanest branch in the users/{uid} dispatcher on purpose — the ordinary
 * placement shape was written first and MEASURED, and it tipped that document
 * over Firestore's 1000-expression budget, which showed up as the marketplace
 * escrow write failing.
 *
 * So what is left has to carry the weight: the watermark must strictly
 * advance, and the credit is capped at what one tournament can owe one player.
 * Both are tested here, along with everything the branch must refuse.
 */
describe('paying a tournament prize', () => {
  const PLAYER = 'player1';

  // ── EVERY DATE HERE COMES OFF THE CLOCK ───────────────────────────────────
  //
  // The watermark used to be any string that sorted above the stored one, and
  // "2026-08-21a" sorts above "2026-08-21" — so the same tournament's prize
  // was payable again on every write, without limit, by appending a character.
  // It must now be a real YYYY-MM-DD no later than the SERVER's today, which
  // makes the values it can take the calendar and nothing else.
  //
  // Which means the fixed dates these tests used to carry would have started
  // failing the day the clock passed them. They are derived instead.
  const utcDay = (offset = 0) =>
    new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
  const TODAY = utcDay(0);
  const EARLIER = utcDay(-7);
  const gambDay = () => {
    const n = new Date();
    return n.getUTCFullYear() * 10000 + (n.getUTCMonth() + 1) * 100 + n.getUTCDate();
  };

  const seedUser = (data) => env.withSecurityRulesDisabled(
    (ctx) => setDoc(doc(ctx.firestore(), 'users', PLAYER), data));
  const tryPay = async (payload, uid = PLAYER) => {
    try { await updateDoc(doc(as(uid), 'users', PLAYER), payload); return 'allowed'; }
    catch { return 'denied'; }
  };
  /** A prize write: land on `coins`, from a balance of `from`. */
  const pay = (coins, from, through, over = {}) => ({
    coins, tourPlacementsThrough: through,
    plDay: gambDay(), plNet: coins - from, ...over,
  });

  it('PAYS THE CHAMPIONSHIP AND THE CUT TOGETHER', async () => {
    // 250,000 + 10,000 — the most one tournament can owe one player, and the
    // exact number the cap is set to.
    await seedUser({ coins: 500, tourPlacementsThrough: EARLIER });
    expect(await tryPay(pay(260500, 500, TODAY))).toBe('allowed');
  });

  it('pays a cut on its own', async () => {
    await seedUser({ coins: 500, tourPlacementsThrough: EARLIER });
    expect(await tryPay(pay(10500, 500, TODAY))).toBe('allowed');
  });

  it('lets the watermark move with no coins, for a tournament that owed nothing', async () => {
    // The tail write. It pays nothing and still has to carry the ledger — the
    // rule checks it on every branch holding a watermark, so leaving it off
    // turns a harmless no-op into a refusal, and a refused tail means the same
    // finished tournaments are read again on every visit forever.
    await seedUser({ coins: 500, tourPlacementsThrough: EARLIER });
    expect(await tryPay(pay(500, 500, TODAY))).toBe('allowed');
  });

  // ── THE WATERMARK USED TO BE ANY STRING THAT SORTED HIGHER ────────────────
  it('REFUSES A WATERMARK THAT IS NOT A DATE AT ALL', async () => {
    // The exploit, in one line: append a character to the mark you already
    // have and the SAME tournament pays again. Repeat for as long as you like.
    await seedUser({ coins: 500, tourPlacementsThrough: EARLIER });
    expect(await tryPay(pay(260500, 500, `${EARLIER}a`))).toBe('denied');
  });

  it('REFUSES A WATERMARK IN THE FUTURE', async () => {
    // The other way round it: a real-looking date the calendar has not
    // reached, which would settle tournaments that have not happened and
    // leave the mark somewhere no honest write could ever advance past.
    await seedUser({ coins: 500, tourPlacementsThrough: EARLIER });
    expect(await tryPay(pay(260500, 500, utcDay(2)))).toBe('denied');
  });

  it('REFUSES A PRIZE PAST THE DAY’S PLACEMENT CEILING', async () => {
    // The shape check makes the watermark walk finite. This is what makes it
    // slow: a running daily total that many writes cannot climb past.
    await seedUser({
      coins: 500, tourPlacementsThrough: EARLIER,
      plDay: gambDay(), plNet: 900000,
    });
    expect(await tryPay({
      coins: 260500, tourPlacementsThrough: TODAY,
      plDay: gambDay(), plNet: 1160000,
    })).toBe('denied');
  });

  it('REFUSES A PRIZE THAT LEAVES THE LEDGER ALONE', async () => {
    await seedUser({ coins: 500, tourPlacementsThrough: EARLIER });
    expect(await tryPay({ coins: 260500, tourPlacementsThrough: TODAY }))
      .toBe('denied');
  });

  it('REFUSES A LEDGER STAMPED WITH A DAY THAT IS NOT TODAY', async () => {
    // Claiming the day rolled over is how a ceiling becomes resettable at
    // will. The day number comes from request.time inside the rule.
    await seedUser({
      coins: 500, tourPlacementsThrough: EARLIER,
      plDay: gambDay(), plNet: 1000000,
    });
    expect(await tryPay({
      coins: 260500, tourPlacementsThrough: TODAY,
      plDay: gambDay() + 1, plNet: 260000,
    })).toBe('denied');
  });

  it('REFUSES A REPLAY OF THE SAME TOURNAMENT', async () => {
    // Paying yourself the same tournament twice, which is what the watermark
    // exists to stop.
    //
    // NOT A TEST OF THIS CLAUSE, and it took a sabotage run to find that out:
    // delete the watermark condition entirely and this still passes. Writing a
    // field its existing value leaves `coins` as the only affected key, which
    // makes other branches of the dispatcher eligible, and one of them errors
    // on a document that is not there — and an error in a rule denies the
    // request outright. The refusal is real and worth pinning; the reason for
    // it is somewhere else. The clause's own guard is the case below.
    await seedUser({ coins: 500, tourPlacementsThrough: TODAY });
    expect(await tryPay(pay(260500, 500, TODAY))).toBe('denied');
  });

  it('REFUSES A WATERMARK THAT GOES BACKWARDS', async () => {
    // Rewinding it would make every tournament payable again.
    await seedUser({ coins: 500, tourPlacementsThrough: TODAY });
    expect(await tryPay(pay(260500, 500, EARLIER))).toBe('denied');
  });

  it('REFUSES MORE THAN ONE TOURNAMENT CAN OWE', async () => {
    // The cap is only a real bound because the client settles one tournament
    // per write. A write claiming two championships is refused.
    await seedUser({ coins: 500, tourPlacementsThrough: EARLIER });
    expect(await tryPay(pay(500 + 260001, 500, TODAY))).toBe('denied');
  });

  it('refuses a payout into somebody else\'s document', async () => {
    await seedUser({ coins: 500, tourPlacementsThrough: EARLIER });
    expect(await tryPay(pay(260500, 500, TODAY), 'player2')).toBe('denied');
  });

  it('REFUSES SMUGGLING ANOTHER FIELD ALONG WITH IT', async () => {
    // hasOnly is what stops this branch being a way to write anything else on
    // the document while a legitimate prize is in flight.
    await seedUser({ coins: 500, tourPlacementsThrough: EARLIER, bonusStreak: 1 });
    expect(await tryPay(pay(10500, 500, TODAY, { bonusStreak: 99 }))).toBe('denied');
  });

  it('refuses taking coins away', async () => {
    await seedUser({ coins: 500, tourPlacementsThrough: EARLIER });
    expect(await tryPay(pay(100, 500, TODAY))).toBe('denied');
  });
});
