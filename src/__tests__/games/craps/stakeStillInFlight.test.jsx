/**
 * stakeStillInFlight.test.jsx — the table cannot be bet against money that is
 * already lost but not yet written.
 *
 * THE FAULT THIS NAMES: "craps stake refused: Missing or insufficient
 * permissions", `where: casino-payout`, 2026-09-20 11:38 UTC. A craps stake is
 * never deducted when it is placed — the round settles afterwards as one net
 * delta — so `canAfford` was the only thing standing between a player and
 * betting coins they no longer had, and it asked the Firestore listener, which
 * after a losing roll is still showing the PRE-roll balance for a full round
 * trip (settleGamblingRound reads the user document before it writes). The
 * dice are back on the felt for all of it and nothing re-checks at Roll time,
 * so the next losing roll broke `dCoins >= -bal - 10` in isValidGamblingRoll
 * and was refused — which hands the player back the coins they lost.
 *
 * WHY THE SETTLEMENT PROMISE IS LEFT HANGING IN THESE CASES: that hanging
 * promise IS the window. A mock that resolves straight away reproduces nothing
 * — it is a table whose coins move instantly, which is the one thing a phone
 * never has.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render as rawRender, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/** The screen calls useNavigate for its back button. */
const render = (ui) => rawRender(<MemoryRouter>{ui}</MemoryRouter>);

const h = vi.hoisted(() => ({ push: null, settles: [] }));

vi.mock('../../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));
vi.mock('../../../utils/social/guest', () => ({ isGuest: () => false, can: () => true }));
vi.mock('../../../utils/economy/coinLog', () => ({ logCoins: () => Promise.resolve(true) }));
vi.mock('../../../utils/sound', () => ({
  playCardDrawSound: () => {}, playBJWinSound: () => {}, playBJLoseSound: () => {},
}));
vi.mock('../../../utils/announcer', () => ({ announce: () => {}, announceSequence: () => {} }));
vi.mock('../../../utils/preferences', () => ({
  getAnnouncerEnabled: () => false, setAnnouncerEnabled: () => {},
}));
vi.mock('../../../utils/social/friends', () => ({ setActiveGame: () => {}, clearActiveGame: () => {} }));
// The settlement is handed out UNRESOLVED and kept, so a test decides when —
// and whether — the coins land. See the note in the file header.
vi.mock('../../../utils/casino/craps', () => ({
  settleCrapsRoll: (uid, delta) => new Promise(resolve => { h.settles.push({ delta, resolve }); }),
}));
vi.mock('../../../utils/economy/coins', () => ({
  listenUserCoins: (uid, cb) => {
    h.push = (coins) => cb({ coins, lastBonusDate: null, bonusStreak: 0 });
    h.push(100);
    return () => {};
  },
  STARTING_COINS: 1000,
}));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}), collection: () => ({}), getDoc: async () => ({ exists: () => false }),
  setDoc: async () => {}, updateDoc: async () => {}, onSnapshot: () => () => {},
  increment: (n) => n, serverTimestamp: () => new Date(), arrayUnion: (...v) => v,
}));

const { default: CrapsGame } = await import('../../../pages/games/craps/CrapsGame');

const rollBtn = () => [...document.querySelectorAll('button')].find(b => /^Roll \(/.test(b.textContent));
/** What the Roll button says is on the felt — the screen's own count, not the test's. */
const atRisk = () => Number(/Roll \((\d+) at risk\)/.exec(rollBtn().textContent)[1]);

/** Pick a chip denomination from the action panel. */
const chip = (amount) => {
  const btn = [...document.querySelectorAll('.craps-denom-chip')]
    .find(b => b.textContent.trim() === String(amount));
  fireEvent.click(btn);
};
/** The Field is a one-roll bet that always comes down, so a roll of it settles
 *  the whole board and leaves nothing standing to confuse the next count. */
const betField = () => fireEvent.click(document.querySelector('.craps-field-main'));

/** Drive one roll to the end of DiceRollOverlay's tumble + hold. */
const roll = async () => {
  await act(async () => { fireEvent.click(rollBtn()); });
  await act(async () => { await new Promise(r => setTimeout(r, 5000)); });
};

/** Every die reads `1 + floor(random * 6)`, so a fixed random is a fixed pair. */
const fixDice = (value) => vi.spyOn(Math, 'random').mockReturnValue((value - 1) / 6 + 0.01);

beforeEach(() => { h.settles.length = 0; });
afterEach(() => { vi.restoreAllMocks(); });

describe('a craps stake that is already lost', () => {
  it('CANNOT BE BET AGAIN WHILE THE LOSS IS STILL IN FLIGHT — the reported refusal', async () => {
    fixDice(4);           // 4 + 4 = 8, which the Field does not pay: the stake is lost
    render(<CrapsGame />);
    chip(100);
    betField();
    expect(atRisk(), 'the whole purse should be on the Field').toBe(100);

    await roll();
    expect(h.settles.map(s => s.delta), 'the roll did not settle as a loss').toEqual([-100]);
    // The listener has not moved, and cannot have: settleGamblingRound reads
    // before it writes, so nothing has reached the database yet. This IS the
    // state the refusal was reported from.
    expect(document.querySelector('.craps-coins').textContent,
      'the balance on screen is still the old one').toContain('100');

    // One coin. The player has none, and before this fix the table took it.
    chip(1);
    betField();
    expect(atRisk(), 'the table accepted a bet against coins already lost').toBe(0);
  }, 20000);

  it('LETS THE PLAYER BET AGAIN ONCE THE REFUSAL COMES BACK — the coins never moved', async () => {
    // A hold released only on success would leave a player who hit one refused
    // write unable to bet for the rest of the session, which is worse than the
    // bug: their coins are demonstrably still there.
    fixDice(4);
    render(<CrapsGame />);
    chip(100);
    betField();
    await roll();
    chip(1);
    betField();
    expect(atRisk(), 'the hold is not in place, so its release proves nothing').toBe(0);

    await act(async () => { h.settles[0].resolve(false); });
    betField();
    expect(atRisk(), 'the purse is still held after a write that never happened').toBe(1);
  }, 20000);

  it('DOES NOT LET A WIN BE SPENT BEFORE IT ARRIVES EITHER', async () => {
    // The hold is one-sided on purpose. Counting a pending WIN would raise the
    // ceiling on coins that have not landed — the same mistake, pointing the
    // other way — and it is exactly what a plain `coins + pending` would do.
    fixDice(2);           // 2 + 2 = 4, which the Field pays 1:1
    render(<CrapsGame />);
    chip(100);
    betField();
    await roll();
    expect(h.settles.map(s => s.delta), 'the roll did not settle as a win').toEqual([100]);

    chip(100);
    betField();
    expect(atRisk(), 'the first 100 is the purse, and that much is honest').toBe(100);
    betField();
    expect(atRisk(), 'a pending win was spent before it arrived').toBe(100);
  }, 20000);
});
