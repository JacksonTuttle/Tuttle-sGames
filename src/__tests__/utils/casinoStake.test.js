/**
 * casinoStake.test.js — the "Bet" column has to be the real bet.
 *
 * Every casino game already reported its net. The tracker needed the other
 * half, and the other half is the one that is easy to get subtly wrong:
 *
 *   ROULETTE  every bet resolves on every spin, so the stake is simply the
 *             table total. Nothing to get wrong.
 *   CRAPS     a roll resolves SOME bets and leaves others standing. The table
 *             total would report a 10-coin Field roll as a 4,000-coin one
 *             whenever there was a big Pass Line sitting behind it, and the
 *             house-edge column computed from that would be nonsense.
 *   BLACKJACK a split or a double is a second wager, and the three side bets
 *             are real money. A stake of "the seat's bet" undercounts all of
 *             them.
 *
 * So the stake is asserted here against hands that were dealt, not against
 * the field's own arithmetic.
 */
import { describe, it, expect } from 'vitest';
import {
  createInitialState as crapsState, placeBet as crapsBet, resolveRoll, totalAtRisk as crapsAtRisk,
} from '../../pages/games/craps/utils/gameLogic';
import {
  createInitialState as rouletteState, placeBet as rouletteBet, outsideZone, straightZone,
  resolveSpin, totalAtRisk as rouletteAtRisk,
} from '../../pages/games/roulette/utils/gameLogic';
import { stakeForSeat } from '../../pages/games/blackjack/utils/gameLogic';

describe('craps counts what came down, not what is on the felt', () => {
  it('counts a one-roll bet that resolved', () => {
    // Field only: 7 is a loser, so 100 was at risk and 100 was lost.
    const g = crapsBet(crapsState(), 'field', 100);
    const { netPayout, staked } = resolveRoll(g, 3, 4);
    expect(staked).toBe(100);
    expect(netPayout).toBe(-100);
  });

  it('counts a winning bet at its STAKE, not its payout', () => {
    // The Field pays 1:1 on a 9. Staking 100 and winning 100 is a 100-coin
    // bet — recording it as 200 would halve every edge on the page.
    const g = crapsBet(crapsState(), 'field', 100);
    const { netPayout, staked } = resolveRoll(g, 4, 5);
    expect(netPayout).toBe(100);
    expect(staked).toBe(100);
  });

  it('LEAVES OUT the money that did not resolve, which is the whole point', () => {
    // A big Pass Line rides through the come-out into a point and is still
    // standing afterwards; only the Field came down. The table holds 4,100
    // and the roll risked 100 of it.
    let g = crapsBet(crapsState(), 'passLine', 4000);
    g = crapsBet(g, 'field', 100);
    expect(crapsAtRisk(g)).toBe(4100);
    const { staked } = resolveRoll(g, 3, 3);      // 6 — point established, Field loses
    expect(staked).toBe(100);
  });

  it('is zero on a roll where nothing came down at all', () => {
    // Which is what keeps those rolls out of the log entirely: no stake and
    // no net is not a round, it is a pair of dice landing.
    let g = crapsBet(crapsState(), 'passLine', 500);
    ({ state: g } = resolveRoll(g, 3, 3));         // point is 6
    const { staked, netPayout } = resolveRoll(g, 2, 3);  // 5 — nothing resolves
    expect(staked).toBe(0);
    expect(netPayout).toBe(0);
  });

  it('adds up every bet that resolved together', () => {
    let g = crapsBet(crapsState(), 'field', 100);
    g = crapsBet(g, 'anySeven', 50);
    const { staked } = resolveRoll(g, 3, 4);       // 7: Field loses, Any Seven wins
    expect(staked).toBe(150);
  });
});

describe('roulette stakes the whole layout, because the whole layout resolves', () => {
  it('matches the table total exactly', () => {
    let g = rouletteBet(rouletteState(), outsideZone('red'), 300);
    g = rouletteBet(g, straightZone('17'), 40);
    const { staked, netPayout } = resolveSpin(g, '17');
    expect(staked).toBe(rouletteAtRisk(g));
    expect(staked).toBe(340);
    // 35:1 on the straight-up, minus the losing red — a win recorded against
    // a 340 stake, not against the 1,400 it paid.
    expect(netPayout).toBe(40 * 35 - 300);
  });

  it('is zero with nothing on the layout', () => {
    expect(resolveSpin(rouletteState(), '5').staked).toBe(0);
  });
});

describe('blackjack counts every wager on the seat', () => {
  it('adds the split hands and the side bets, not just the opening bet', () => {
    const seat = {
      hands: [{ bet: 100 }, { bet: 100 }],
      sideBets: { perfectPairs: 25, twentyOnePlusThree: 25, insurance: 50 },
    };
    expect(stakeForSeat(seat)).toBe(300);
  });

  it('survives a seat that is sitting out', () => {
    expect(stakeForSeat({ hands: [], sideBets: {} })).toBe(0);
    expect(stakeForSeat(null)).toBe(0);
  });
});
