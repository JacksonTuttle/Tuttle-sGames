import { describe, it, expect } from 'vitest';
import {
  numberColor, straightZone, outsideZone, OUTSIDE_KEYS,
  createInitialState, totalAtRisk, placeBet, removeBet, clearAllBets,
  spinWheel, resolveSpin, PAYOUTS, pocketCallLine,
} from '../../../pages/games/roulette/utils/gameLogic';

describe('numberColor', () => {
  it('0 and 00 are green', () => {
    expect(numberColor('0')).toBe('green');
    expect(numberColor('00')).toBe('green');
  });

  it('every number 1-36 is red or black, split 18/18', () => {
    let red = 0, black = 0;
    for (let n = 1; n <= 36; n++) {
      const c = numberColor(String(n));
      expect(['red', 'black']).toContain(c);
      if (c === 'red') red++; else black++;
    }
    expect(red).toBe(18);
    expect(black).toBe(18);
  });
});

describe('placeBet / removeBet / clearAllBets / totalAtRisk', () => {
  it('accumulates onto the same zone instead of duplicating', () => {
    let state = createInitialState();
    state = placeBet(state, straightZone('17'), 10);
    state = placeBet(state, straightZone('17'), 5);
    expect(state.bets).toHaveLength(1);
    expect(state.bets[0].amount).toBe(15);
    expect(totalAtRisk(state)).toBe(15);
  });

  it('tracks separate zones independently', () => {
    let state = createInitialState();
    state = placeBet(state, straightZone('17'), 10);
    state = placeBet(state, outsideZone('red'), 20);
    expect(totalAtRisk(state)).toBe(30);
  });

  it('removeBet takes down exactly one zone by id', () => {
    let state = createInitialState();
    state = placeBet(state, straightZone('17'), 10);
    state = placeBet(state, outsideZone('red'), 20);
    state = removeBet(state, 'straight-17');
    expect(state.bets).toHaveLength(1);
    expect(state.bets[0].id).toBe('outside-red');
  });

  it('nothing is a contract bet — everything is removable/clearable any time', () => {
    let state = createInitialState();
    state = placeBet(state, straightZone('0'), 10);
    state = placeBet(state, outsideZone('black'), 10);
    state = clearAllBets(state);
    expect(state.bets).toHaveLength(0);
  });

  it('ignores non-positive amounts', () => {
    let state = createInitialState();
    state = placeBet(state, straightZone('5'), 0);
    state = placeBet(state, straightZone('5'), -10);
    expect(state.bets).toHaveLength(0);
  });
});

describe('spinWheel', () => {
  it('always returns one of the 38 valid pockets', () => {
    const valid = new Set(['0', '00', ...Array.from({ length: 36 }, (_, i) => String(i + 1))]);
    for (let i = 0; i < 300; i++) {
      expect(valid.has(spinWheel())).toBe(true);
    }
  });
});

describe('resolveSpin', () => {
  it('a winning straight-up pays 35:1 and clears', () => {
    let state = createInitialState();
    state = placeBet(state, straightZone('17'), 10);
    const r = resolveSpin(state, '17');
    expect(r.events).toContainEqual({ id: 'straight-17', type: 'straight', result: 'win', amount: 350 });
    expect(r.netPayout).toBe(350);
    expect(r.state.bets).toHaveLength(0);
  });

  it('a losing straight-up loses the stake', () => {
    let state = createInitialState();
    state = placeBet(state, straightZone('17'), 10);
    const r = resolveSpin(state, '18');
    expect(r.events).toContainEqual({ id: 'straight-17', type: 'straight', result: 'lose', amount: 10 });
    expect(r.netPayout).toBe(-10);
  });

  it.each(OUTSIDE_KEYS)('outside bet %s pays its listed ratio when it wins', (key) => {
    // Find a pocket that wins this outside bet by brute force over 1-36.
    let winner = null;
    for (let n = 1; n <= 36; n++) {
      const s = String(n);
      let state = createInitialState();
      state = placeBet(state, outsideZone(key), 10);
      const r = resolveSpin(state, s);
      if (r.netPayout > 0) { winner = { pocket: s, r }; break; }
    }
    expect(winner).not.toBeNull();
    expect(winner.r.netPayout).toBe(10 * PAYOUTS.outside[key]);
  });

  it('0 and 00 always lose every outside bet', () => {
    for (const pocket of ['0', '00']) {
      for (const key of OUTSIDE_KEYS) {
        let state = createInitialState();
        state = placeBet(state, outsideZone(key), 10);
        const r = resolveSpin(state, pocket);
        expect(r.netPayout).toBe(-10);
      }
    }
  });

  it('resolves multiple simultaneous bets independently in one spin', () => {
    let state = createInitialState();
    state = placeBet(state, straightZone('17'), 10);   // wins
    state = placeBet(state, outsideZone('red'), 20);    // 17 is black -> loses
    state = placeBet(state, outsideZone('black'), 5);   // wins
    const r = resolveSpin(state, '17');
    expect(r.netPayout).toBe(350 - 20 + 5);
    expect(r.state.bets).toHaveLength(0);
  });
});

describe('pocketCallLine', () => {
  it('calls zero and double zero specially', () => {
    expect(pocketCallLine('0')).toBe('Zero!');
    expect(pocketCallLine('00')).toBe('Double zero!');
  });

  it('calls a number with its color', () => {
    expect(pocketCallLine('17')).toBe('17, black!');
    expect(pocketCallLine('1')).toBe('1, red!');
  });
});
