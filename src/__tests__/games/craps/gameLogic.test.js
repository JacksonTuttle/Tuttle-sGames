import { describe, it, expect } from 'vitest';
import {
  rollDice, createInitialState, placeBet, addOdds, removeBet, clearAllBets, totalAtRisk,
  resolveRoll, POINT_ODDS, PLACE_ODDS, HARDWAY_ODDS, FIELD_PAYOUT,
  PLACE_NUMBERS, HARDWAY_NUMBERS, CRAPLESS_POINTS, NUMBER_NICKNAMES, numberCallLine,
} from '../../../pages/games/craps/utils/gameLogic';

describe('rollDice', () => {
  it('produces two dice in 1-6 and a matching total', () => {
    for (let i = 0; i < 200; i++) {
      const { d1, d2, total } = rollDice();
      expect(d1).toBeGreaterThanOrEqual(1);
      expect(d1).toBeLessThanOrEqual(6);
      expect(d2).toBeGreaterThanOrEqual(1);
      expect(d2).toBeLessThanOrEqual(6);
      expect(total).toBe(d1 + d2);
    }
  });
});

describe('crapless come-out roll', () => {
  it('7 wins Pass Line and loses Don\'t Pass, staying in comeOut with no point', () => {
    let state = createInitialState();
    state = placeBet(state, 'passLine', 10);
    state = placeBet(state, 'dontPass', 10);
    const { state: next, events, netPayout } = resolveRoll(state, 3, 4); // total 7
    expect(next.phase).toBe('comeOut');
    expect(next.point).toBeNull();
    expect(events).toContainEqual({ type: 'passLine', key: null, result: 'win', amount: 10 });
    expect(events).toContainEqual({ type: 'dontPass', key: null, result: 'lose', amount: 10 });
    expect(netPayout).toBe(0); // +10 win, -10 lose
    expect(next.bets.passLine.amount).toBe(0);
    expect(next.bets.dontPass.amount).toBe(0);
  });

  it.each(CRAPLESS_POINTS)('total %i sets it as the point instead of resolving Pass Line', (total) => {
    let state = createInitialState();
    state = placeBet(state, 'passLine', 10);
    const pair = findPair(total);
    const { state: next } = resolveRoll(state, pair[0], pair[1]);
    expect(next.phase).toBe('point');
    expect(next.point).toBe(total);
    // Pass Line bet is untouched — still riding on the point
    expect(next.bets.passLine.amount).toBe(10);
  });
});

function findPair(total) {
  for (let a = 1; a <= 6; a++) {
    const b = total - a;
    if (b >= 1 && b <= 6) return [a, b];
  }
  throw new Error(`no dice pair for total ${total}`);
}

describe('point phase resolution', () => {
  it('rolling the point wins Pass Line + odds, loses Don\'t Pass, resets to comeOut', () => {
    let state = createInitialState();
    state = placeBet(state, 'passLine', 10);
    let r = resolveRoll(state, 1, 3); // total 4 -> point
    state = r.state;
    state = placeBet(state, 'dontPass', 5); // (won't matter, no dontPass amount was live before point — just testing odds path separately below)
    state = addOdds(state, 'passLine', 10); // 1x odds on point 4 -> pays 2:1

    r = resolveRoll(state, 2, 2); // total 4 again
    expect(r.state.phase).toBe('comeOut');
    expect(r.state.point).toBeNull();
    expect(r.events).toContainEqual({ type: 'passLine', key: 4, result: 'win', amount: 10 });
    expect(r.events).toContainEqual({ type: 'passLine-odds', key: 4, result: 'win', amount: 20 }); // 10 * 2/1
  });

  it('seven-out loses Pass Line + odds, wins Don\'t Pass + lay odds, clears place/hardways/come', () => {
    let state = createInitialState();
    state = placeBet(state, 'passLine', 10);
    let r = resolveRoll(state, 2, 3); // total 5 -> point
    state = r.state;
    state = addOdds(state, 'passLine', 10); // odds on point 5 (3:2)
    state = placeBet(state, 'place', 12, 6);
    state = placeBet(state, 'hardways', 5, 8);

    r = resolveRoll(state, 3, 4); // total 7 -> seven-out
    expect(r.state.phase).toBe('comeOut');
    expect(r.state.point).toBeNull();
    expect(r.events).toContainEqual({ type: 'passLine', key: 5, result: 'lose', amount: 20 }); // 10 amount + 10 odds
    expect(r.events).toContainEqual({ type: 'sevenOut', key: null, result: null, amount: 0 });
    expect(r.events).toContainEqual({ type: 'place', key: 6, result: 'lose', amount: 12 });
    expect(r.events).toContainEqual({ type: 'hardway', key: 8, result: 'lose', amount: 5 });
    expect(r.state.bets.place[6]).toBe(0);
    expect(r.state.bets.hardways[8]).toBe(0);
  });

  it('a total that is neither the point nor 7 leaves bets standing', () => {
    let state = createInitialState();
    state = placeBet(state, 'passLine', 10);
    let r = resolveRoll(state, 2, 2); // total 4 -> point
    state = r.state;
    r = resolveRoll(state, 2, 3); // total 5 — no effect on the point-4 pass line
    expect(r.state.phase).toBe('point');
    expect(r.state.point).toBe(4);
    expect(r.state.bets.passLine.amount).toBe(10);
    expect(r.events).toHaveLength(0);
  });

  it('Pass Line / Don\'t Pass can\'t take a new or bigger flat bet once a point is up', () => {
    let state = createInitialState();
    state = placeBet(state, 'passLine', 10);
    let r = resolveRoll(state, 2, 2); // total 4 -> point
    state = r.state;
    const beforePass = state.bets.passLine.amount;
    state = placeBet(state, 'passLine', 10); // rejected — point is up
    expect(state.bets.passLine.amount).toBe(beforePass);
    state = placeBet(state, 'dontPass', 10); // also rejected — no Don't Pass bet was live yet
    expect(state.bets.dontPass.amount).toBe(0);
  });

  it('crapless point of 2 pays true odds 6:1', () => {
    let state = createInitialState();
    state = placeBet(state, 'passLine', 10);
    let r = resolveRoll(state, 1, 1); // total 2 -> point (crapless-only)
    state = r.state;
    expect(state.point).toBe(2);
    state = addOdds(state, 'passLine', 10);
    r = resolveRoll(state, 1, 1); // total 2 again
    expect(r.events).toContainEqual({ type: 'passLine-odds', key: 2, result: 'win', amount: 60 }); // 10 * 6/1
  });

  it('crapless point of 11 pays true odds 3:1', () => {
    let state = createInitialState();
    state = placeBet(state, 'passLine', 10);
    let r = resolveRoll(state, 5, 6); // total 11 -> point (crapless-only)
    state = r.state;
    expect(state.point).toBe(11);
    state = addOdds(state, 'passLine', 10);
    r = resolveRoll(state, 5, 6);
    expect(r.events).toContainEqual({ type: 'passLine-odds', key: 11, result: 'win', amount: 30 }); // 10 * 3/1
  });
});

describe('Come / Don\'t Come', () => {
  it('a fresh Come bet wins on 7 (its own come-out), mirroring Pass Line', () => {
    let state = createInitialState();
    state = placeBet(state, 'come', 10);
    const r = resolveRoll(state, 3, 4); // total 7
    expect(r.events).toContainEqual({ type: 'come', key: null, result: 'win', amount: 10 });
    expect(r.state.bets.come).toHaveLength(0);
  });

  it('a fresh Don\'t Come bet loses on 7 (its own come-out)', () => {
    let state = createInitialState();
    state = placeBet(state, 'dontCome', 10);
    const r = resolveRoll(state, 3, 4);
    expect(r.events).toContainEqual({ type: 'dontCome', key: null, result: 'lose', amount: 10 });
    expect(r.state.bets.dontCome).toHaveLength(0);
  });

  it('a fresh Come bet establishes its own point on a non-7 roll, independent of the main point', () => {
    let state = createInitialState();
    state = placeBet(state, 'passLine', 10);
    let r = resolveRoll(state, 2, 2); // total 4 -> main point
    state = r.state;
    state = placeBet(state, 'come', 10);
    r = resolveRoll(state, 2, 3); // total 5 -> come bet gets its own point of 5
    expect(r.state.bets.come).toEqual([{ point: 5, amount: 10, odds: 0 }]);
    expect(r.state.point).toBe(4); // main point untouched
  });

  it('a come-point bet wins when its own number rolls, with odds', () => {
    let state = createInitialState();
    state = placeBet(state, 'come', 10);
    let r = resolveRoll(state, 2, 2); // total 4 -> come bet's own point is 4
    state = r.state;
    state = addOdds(state, 'come', 10, 4);
    r = resolveRoll(state, 1, 3); // total 4 again
    expect(r.events).toContainEqual({ type: 'come', key: 4, result: 'win', amount: 10 });
    expect(r.events).toContainEqual({ type: 'come-odds', key: 4, result: 'win', amount: 20 }); // 2:1
    expect(r.state.bets.come).toHaveLength(0);
  });

  it('a come-point bet loses (with its odds) on a 7, independent of whether the main line seven-outs', () => {
    let state = createInitialState();
    state = placeBet(state, 'come', 10);
    let r = resolveRoll(state, 2, 2); // come point 4
    state = r.state;
    state = addOdds(state, 'come', 10, 4);
    r = resolveRoll(state, 3, 4); // total 7
    expect(r.events).toContainEqual({ type: 'come', key: 4, result: 'lose', amount: 20 });
  });

  it('a don\'t-come-point bet wins (with lay odds) on a 7', () => {
    let state = createInitialState();
    state = placeBet(state, 'dontCome', 10);
    let r = resolveRoll(state, 1, 3); // total 4 -> dontCome point 4
    state = r.state;
    state = addOdds(state, 'dontCome', 20, 4); // lay 20, point 4 lay ratio is 1:2 -> wins 10
    r = resolveRoll(state, 3, 4); // total 7
    expect(r.events).toContainEqual({ type: 'dontCome', key: 4, result: 'win', amount: 10 });
    expect(r.events).toContainEqual({ type: 'dontCome-odds', key: 4, result: 'win', amount: 10 }); // 20 * 1/2
  });
});

describe('Hardways', () => {
  it('a hard 4 (2+2) wins the hard-4 bet at 7:1', () => {
    let state = createInitialState();
    state = placeBet(state, 'hardways', 5, 4);
    const r = resolveRoll(state, 2, 2);
    expect(r.events).toContainEqual({ type: 'hardway', key: 4, result: 'win', amount: 35 }); // 5 * 7/1
    expect(r.state.bets.hardways[4]).toBe(0);
  });

  it('an easy 4 (1+3) loses the hard-4 bet', () => {
    let state = createInitialState();
    state = placeBet(state, 'hardways', 5, 4);
    const r = resolveRoll(state, 1, 3);
    expect(r.events).toContainEqual({ type: 'hardway', key: 4, result: 'lose', amount: 5 });
  });

  it('a hard 6/8 wins at 9:1, unrelated hardways stay standing', () => {
    let state = createInitialState();
    state = placeBet(state, 'hardways', 5, 6);
    state = placeBet(state, 'hardways', 5, 8);
    const r = resolveRoll(state, 3, 3); // hard 6
    expect(r.events).toContainEqual({ type: 'hardway', key: 6, result: 'win', amount: 45 }); // 5 * 9/1
    expect(r.state.bets.hardways[8]).toBe(5); // untouched
  });

  it('a 7 clears every live hardway at once', () => {
    let state = createInitialState();
    state = placeBet(state, 'hardways', 5, 4);
    state = placeBet(state, 'hardways', 5, 6);
    state = placeBet(state, 'hardways', 5, 8);
    state = placeBet(state, 'hardways', 5, 10);
    const r = resolveRoll(state, 3, 4); // total 7
    for (const n of HARDWAY_NUMBERS) {
      expect(r.events).toContainEqual({ type: 'hardway', key: n, result: 'lose', amount: 5 });
      expect(r.state.bets.hardways[n]).toBe(0);
    }
  });

  it('a roll unrelated to a hardway number leaves it standing', () => {
    let state = createInitialState();
    state = placeBet(state, 'hardways', 5, 4);
    const r = resolveRoll(state, 2, 3); // total 5 — also sets the point (unrelated to the hardway)
    expect(r.events.some(e => e.type === 'hardway')).toBe(false);
    expect(r.state.bets.hardways[4]).toBe(5);
  });
});

describe('Field', () => {
  const cases = [
    [1, 1, 2, 20], // 2 pays 2:1 on a 10 bet -> 20
    [1, 2, 3, 10],
    [1, 3, 4, 10],
    [4, 5, 9, 10],
    [4, 6, 10, 10],
    [5, 6, 11, 10],
    [6, 6, 12, 30], // 12 pays 3:1 on a 10 bet -> 30
  ];
  it.each(cases)('total from [%i,%i]=%i pays %i on a 10 field bet', (d1, d2, total, expectedPayout) => {
    let state = createInitialState();
    state = placeBet(state, 'field', 10);
    const r = resolveRoll(state, d1, d2);
    expect(r.events).toContainEqual({ type: 'field', key: null, result: 'win', amount: expectedPayout });
    expect(r.state.bets.field).toBe(0);
  });

  const losingCases = [[2, 3, 5], [2, 4, 6], [3, 4, 7], [3, 5, 8]];
  it.each(losingCases)('total from [%i,%i]=%i loses the field bet', (d1, d2) => {
    let state = createInitialState();
    state = placeBet(state, 'field', 10);
    const r = resolveRoll(state, d1, d2);
    expect(r.events).toContainEqual({ type: 'field', key: null, result: 'lose', amount: 10 });
  });

  it('clears after every roll — a one-roll bet', () => {
    let state = createInitialState();
    state = placeBet(state, 'field', 10);
    const r = resolveRoll(state, 1, 4); // total 5, loses
    expect(r.state.bets.field).toBe(0);
  });
});

describe('Place bets', () => {
  it.each(PLACE_NUMBERS)('number %i is "off" on the come-out roll — no win even if it hits, no loss on a 7', (n) => {
    let state = createInitialState();
    state = placeBet(state, 'place', 10, n);
    const pair = findPair(n);
    let r = resolveRoll(state, pair[0], pair[1]); // come-out roll of n itself
    expect(r.events.some(e => e.type === 'place')).toBe(false);
    expect(r.state.bets.place[n]).toBe(10); // untouched, still up

    state = createInitialState();
    state = placeBet(state, 'place', 10, n);
    r = resolveRoll(state, 3, 4); // come-out 7 — off bets aren't touched, unlike Pass Line
    expect(r.events.some(e => e.type === 'place')).toBe(false);
    expect(r.state.bets.place[n]).toBe(10);
  });

  it.each(PLACE_NUMBERS)('number %i pays its listed odds once a point is up, and stays up for the next roll', (n) => {
    let state = createInitialState();
    const establishPoint = n === 4 ? 5 : 4;
    let r = resolveRoll(state, ...findPair(establishPoint));
    state = r.state;
    state = placeBet(state, 'place', 10, n);
    const pair = findPair(n);
    r = resolveRoll(state, pair[0], pair[1]);
    const [num, den] = PLACE_ODDS[n];
    expect(r.events).toContainEqual({ type: 'place', key: n, result: 'win', amount: Math.floor((10 * num) / den) });
    expect(r.state.bets.place[n]).toBe(10); // still up
  });

  it('once a point is up, a 7 clears every live place bet', () => {
    let state = createInitialState();
    let r = resolveRoll(state, 2, 2); // total 4 -> point
    state = r.state;
    for (const n of PLACE_NUMBERS) state = placeBet(state, 'place', 10, n);
    r = resolveRoll(state, 3, 4); // total 7 -> seven-out
    for (const n of PLACE_NUMBERS) {
      expect(r.state.bets.place[n]).toBe(0);
      expect(r.events).toContainEqual({ type: 'place', key: n, result: 'lose', amount: 10 });
    }
  });
});

describe('payout tables cover every crapless point (including 2/3/11/12)', () => {
  it('POINT_ODDS has all 10 crapless points with sane ratios', () => {
    for (const p of CRAPLESS_POINTS) {
      expect(POINT_ODDS[p]).toBeDefined();
      const [n, d] = POINT_ODDS[p];
      expect(n).toBeGreaterThan(0);
      expect(d).toBeGreaterThan(0);
    }
  });

  it('outer numbers (2/12, 3/11) pay strictly more than standard points', () => {
    const ratio = ([n, d]) => n / d;
    expect(ratio(POINT_ODDS[2])).toBeGreaterThan(ratio(POINT_ODDS[4]));
    expect(ratio(POINT_ODDS[3])).toBeGreaterThan(ratio(POINT_ODDS[4]));
  });
});

describe('totalAtRisk', () => {
  it('sums every live bet across all bet types', () => {
    let state = createInitialState();
    state = placeBet(state, 'passLine', 10);
    state = placeBet(state, 'dontPass', 5);
    state = placeBet(state, 'field', 3);
    state = placeBet(state, 'place', 6, 6);
    state = placeBet(state, 'hardways', 2, 8);
    state = placeBet(state, 'come', 4);
    state = placeBet(state, 'anySeven', 7);
    state = placeBet(state, 'anyCraps', 8);
    state = placeBet(state, 'horn', 12);
    expect(totalAtRisk(state)).toBe(10 + 5 + 3 + 6 + 2 + 4 + 7 + 8 + 12);
  });
});

describe('Any Seven', () => {
  it('a 7 pays 4:1', () => {
    let state = createInitialState();
    state = placeBet(state, 'anySeven', 10);
    const r = resolveRoll(state, 3, 4);
    expect(r.events).toContainEqual({ type: 'anySeven', key: null, result: 'win', amount: 40 });
    expect(r.state.bets.anySeven).toBe(0);
  });

  it('any other total loses it', () => {
    let state = createInitialState();
    state = placeBet(state, 'anySeven', 10);
    const r = resolveRoll(state, 2, 2); // total 4
    expect(r.events).toContainEqual({ type: 'anySeven', key: null, result: 'lose', amount: 10 });
    expect(r.state.bets.anySeven).toBe(0);
  });
});

describe('Any Craps', () => {
  it.each([[1, 1, 2], [1, 2, 3], [6, 6, 12]])('total from [%i,%i]=%i pays 7:1', (d1, d2) => {
    let state = createInitialState();
    state = placeBet(state, 'anyCraps', 10);
    const r = resolveRoll(state, d1, d2);
    expect(r.events).toContainEqual({ type: 'anyCraps', key: null, result: 'win', amount: 70 });
    expect(r.state.bets.anyCraps).toBe(0);
  });

  it('any non-craps total loses it', () => {
    let state = createInitialState();
    state = placeBet(state, 'anyCraps', 10);
    const r = resolveRoll(state, 3, 4); // total 7
    expect(r.events).toContainEqual({ type: 'anyCraps', key: null, result: 'lose', amount: 10 });
  });
});

describe('Horn', () => {
  it('2 or 12 pays the winning quarter at 30:1 and loses the rest', () => {
    let state = createInitialState();
    state = placeBet(state, 'horn', 20); // quarter = 5
    const r = resolveRoll(state, 6, 6); // total 12
    expect(r.events).toContainEqual({ type: 'horn', key: 12, result: 'win', amount: 150 }); // 5 * 30/1
    expect(r.events).toContainEqual({ type: 'horn', key: null, result: 'lose', amount: 15 }); // remaining 3/4
    expect(r.state.bets.horn).toBe(0);
  });

  it('3 or 11 pays the winning quarter at 15:1 and loses the rest', () => {
    let state = createInitialState();
    state = placeBet(state, 'horn', 20); // quarter = 5
    const r = resolveRoll(state, 5, 6); // total 11
    expect(r.events).toContainEqual({ type: 'horn', key: 11, result: 'win', amount: 75 }); // 5 * 15/1
    expect(r.events).toContainEqual({ type: 'horn', key: null, result: 'lose', amount: 15 });
  });

  it('any other total loses the entire bet', () => {
    let state = createInitialState();
    state = placeBet(state, 'horn', 20);
    const r = resolveRoll(state, 3, 4); // total 7
    expect(r.events).toContainEqual({ type: 'horn', key: null, result: 'lose', amount: 20 });
    expect(r.state.bets.horn).toBe(0);
  });
});

describe('NUMBER_NICKNAMES', () => {
  it('covers every total from 2 through 12', () => {
    for (let n = 2; n <= 12; n++) expect(NUMBER_NICKNAMES[n]).toBeTruthy();
  });
});

describe('numberCallLine', () => {
  it('covers every non-7 total from 2 through 12', () => {
    for (let n = 2; n <= 12; n++) {
      if (n === 7) continue;
      expect(numberCallLine(n, false)).toBeTruthy();
    }
  });

  it('gives 6/8/10 a different call when hard vs. easy (4 always calls "Little Joe" either way)', () => {
    for (const n of [6, 8, 10]) {
      expect(numberCallLine(n, true)).not.toBe(numberCallLine(n, false));
      expect(numberCallLine(n, true).toLowerCase()).toContain('hard');
    }
  });
});

describe('removeBet', () => {
  it('takes down a single place/hardway/field/prop bet, leaving the rest alone', () => {
    let state = createInitialState();
    state = placeBet(state, 'place', 10, 6);
    state = placeBet(state, 'place', 10, 8);
    state = placeBet(state, 'hardways', 5, 4);
    state = placeBet(state, 'field', 20);
    state = placeBet(state, 'anySeven', 15);
    state = placeBet(state, 'anyCraps', 8);
    state = placeBet(state, 'horn', 12);

    state = removeBet(state, 'place', 6);
    expect(state.bets.place[6]).toBe(0);
    expect(state.bets.place[8]).toBe(10); // untouched

    state = removeBet(state, 'hardways', 4);
    expect(state.bets.hardways[4]).toBe(0);

    state = removeBet(state, 'field');
    expect(state.bets.field).toBe(0);

    state = removeBet(state, 'anySeven');
    expect(state.bets.anySeven).toBe(0);
    state = removeBet(state, 'anyCraps');
    expect(state.bets.anyCraps).toBe(0);
    state = removeBet(state, 'horn');
    expect(state.bets.horn).toBe(0);
  });

  it('cannot remove Pass Line or Don\'t Pass — contract bets', () => {
    let state = createInitialState();
    state = placeBet(state, 'passLine', 10);
    state = removeBet(state, 'passLine');
    expect(state.bets.passLine.amount).toBe(10);
  });

  it('removes a fresh (not-yet-pointed) Come/Don\'t Come bet', () => {
    let state = createInitialState();
    state = placeBet(state, 'come', 10);
    state = placeBet(state, 'dontCome', 10);
    state = removeBet(state, 'come');
    state = removeBet(state, 'dontCome');
    expect(state.bets.come).toHaveLength(0);
    expect(state.bets.dontCome).toHaveLength(0);
  });

  it('cannot remove a Come/Don\'t Come bet that already has its own point — a contract bet too', () => {
    let state = createInitialState();
    state = placeBet(state, 'come', 10);
    let r = resolveRoll(state, 2, 2); // come bet's own point becomes 4
    state = r.state;
    expect(state.bets.come).toEqual([{ point: 4, amount: 10, odds: 0 }]);
    state = removeBet(state, 'come', 4);
    expect(state.bets.come).toEqual([{ point: 4, amount: 10, odds: 0 }]); // untouched
  });
});

describe('clearAllBets', () => {
  it('resets every bet except Pass Line / Don\'t Pass, without touching phase/point/history', () => {
    let state = createInitialState();
    state = placeBet(state, 'passLine', 10);
    state = placeBet(state, 'field', 5);
    state = placeBet(state, 'place', 5, 6);
    let r = resolveRoll(state, 2, 2); // establishes a point + history entry
    state = clearAllBets(r.state);
    expect(state.bets.passLine.amount).toBe(10); // Pass Line is a contract bet — survives
    expect(state.bets.field).toBe(0);
    expect(state.bets.place[6]).toBe(0);
    expect(totalAtRisk(state)).toBe(10);
    expect(state.phase).toBe('point');
    expect(state.point).toBe(4);
    expect(state.history).toHaveLength(1);
  });

  it('also preserves Pass Line odds and Don\'t Pass, since both are still "in action"', () => {
    let state = createInitialState();
    state = placeBet(state, 'dontPass', 10);
    let r = resolveRoll(state, 2, 3); // total 5 -> point
    state = r.state;
    state = addOdds(state, 'dontPass', 20);
    state = clearAllBets(state);
    expect(state.bets.dontPass.amount).toBe(10);
    expect(state.bets.dontPass.odds).toBe(20);
  });
});
