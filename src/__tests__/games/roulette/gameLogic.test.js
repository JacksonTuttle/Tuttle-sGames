import { describe, it, expect } from 'vitest';
import {
  numberColor, straightZone, outsideZone, generateCornerZones, OUTSIDE_KEYS,
  createInitialState, totalAtRisk, placeBet, removeBet, clearAllBets,
  spinWheel, resolveSpin, PAYOUTS, pocketCallLine, rebet, betsTotal,
} from '../../../pages/games/roulette/utils/gameLogic';

describe('generateCornerZones', () => {
  const corners = generateCornerZones();

  it('produces the standard 22 corners with unique ids and no 0/00', () => {
    expect(corners).toHaveLength(22);
    expect(new Set(corners.map(z => z.id)).size).toBe(22);
    for (const z of corners) {
      expect(z.numbers).toHaveLength(4);
      for (const n of z.numbers) {
        expect(Number(n)).toBeGreaterThanOrEqual(1);
        expect(Number(n)).toBeLessThanOrEqual(36);
      }
    }
  });

  it('includes known corners', () => {
    const ids = new Set(corners.map(z => z.id));
    expect(ids.has('corner-1-2-4-5')).toBe(true);
    expect(ids.has('corner-2-3-5-6')).toBe(true);
    expect(ids.has('corner-32-33-35-36')).toBe(true);
  });

  it('a corner pays 8:1 when any of its four numbers hits, loses otherwise', () => {
    const zone = corners.find(z => z.id === 'corner-1-2-4-5');
    let state = createInitialState();
    state = placeBet(state, zone, 10);
    const win = resolveSpin(state, '5');
    expect(win.events).toContainEqual({ id: 'corner-1-2-4-5', type: 'corner', result: 'win', amount: 80 });
    expect(win.netPayout).toBe(80);

    state = createInitialState();
    state = placeBet(state, zone, 10);
    expect(resolveSpin(state, '6').netPayout).toBe(-10);
    state = createInitialState();
    state = placeBet(state, zone, 10);
    expect(resolveSpin(state, '0').netPayout).toBe(-10);
  });
});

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


/**
 * SAME BET AS LAST SPIN.
 *
 * The board is swept on every spin — resolveSpin returns `bets: []`, which is
 * right, since nothing in roulette carries over the way a Craps Pass Line does.
 * The cost is that anyone playing the same eight numbers every time re-places
 * eight chips across a sideways-scrolling layout by hand, every single spin.
 */
describe('rebet', () => {
  const swept = () => ({ bets: [], history: [{ pocket: '7', color: 'red' }] });
  const remembered = [
    { ...straightZone('7'), amount: 25 },
    { ...outsideZone(OUTSIDE_KEYS[0]), amount: 50 },
  ];

  it('PUTS THE WHOLE SET BACK', () => {
    const next = rebet(swept(), remembered);
    expect(next.bets).toHaveLength(2);
    expect(totalAtRisk(next)).toBe(75);
    expect(next.bets.map(b => b.id).sort()).toEqual(remembered.map(b => b.id).sort());
  });

  it('leaves the spin history alone', () => {
    expect(rebet(swept(), remembered).history).toHaveLength(1);
  });

  it('COPIES THE BETS, so the board and the memory cannot drift into one', () => {
    // The remembered list outlives the spin. Handing the same objects back
    // would mean the next chip placed also edited the record of last spin —
    // and "same bet as last time" would quietly stop meaning that.
    const next = rebet(swept(), remembered);
    const after = placeBet(next, straightZone('7'), 100);
    expect(totalAtRisk(after)).toBe(175);
    expect(remembered[0].amount, 'the remembered set was mutated').toBe(25);
    expect(betsTotal(remembered)).toBe(75);
  });

  it('can be replayed over and over from one memory', () => {
    // Which is the whole point: spin, rebet, spin, rebet.
    for (let i = 0; i < 5; i++) {
      expect(totalAtRisk(rebet(swept(), remembered))).toBe(75);
    }
  });

  it('is a no-op with nothing remembered', () => {
    const board = swept();
    expect(rebet(board, [])).toBe(board);
    expect(rebet(board, null)).toBe(board);
    expect(rebet(board, undefined)).toBe(board);
  });

  it('REPLACES rather than stacking, so tapping twice is not double the money', () => {
    // It restores a board; it does not add a round of bets to one.
    const once = rebet(swept(), remembered);
    const twice = rebet(once, remembered);
    expect(totalAtRisk(twice)).toBe(75);
  });

  it('survives a real spin-and-restore round trip at the same stake', () => {
    let board = createInitialState();
    board = placeBet(board, straightZone('17'), 10);
    board = placeBet(board, outsideZone(OUTSIDE_KEYS[1]), 20);
    const before = board.bets.map(b => ({ ...b }));
    const staked = totalAtRisk(board);

    const { state: afterSpin } = resolveSpin(board, '17');
    expect(afterSpin.bets).toHaveLength(0);

    const again = rebet(afterSpin, before);
    expect(totalAtRisk(again)).toBe(staked);
    expect(again.bets.map(b => b.id).sort()).toEqual(board.bets.map(b => b.id).sort());
  });
});

describe('betsTotal', () => {
  it('adds up a bare list, and copes with an empty one', () => {
    expect(betsTotal([{ amount: 5 }, { amount: 15 }])).toBe(20);
    expect(betsTotal([])).toBe(0);
    expect(betsTotal(null)).toBe(0);
  });

  it('agrees with totalAtRisk', () => {
    let board = createInitialState();
    board = placeBet(board, straightZone('3'), 7);
    board = placeBet(board, straightZone('9'), 11);
    expect(betsTotal(board.bets)).toBe(totalAtRisk(board));
  });
});
