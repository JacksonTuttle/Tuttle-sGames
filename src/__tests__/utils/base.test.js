/**
 * base.test.js — Turtle Warfare's model, and the two things it must not be.
 *
 * IT MUST NOT BE A FAUCET. Every other game in this app mints coins; this one
 * is meant to mostly MOVE them, and the only thing that mints is mine
 * production. If that number drifts up, the raid game quietly becomes a second
 * turtle and every hour anybody spent on the first one is worth less.
 *
 * IT MUST NOT TRUST A LAYOUT. A base is the one player-authored structure that
 * somebody ELSE'S device has to render and simulate against. An unknown
 * building, an off-grid coordinate or two things stacked on one cell are not
 * hypothetical — they are what a stale client, a half-finished write or a
 * console produce, and every one of them lands in a stranger's raid.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import * as B from '../../utils/warfare/base';
import { TROOP_COST } from '../../utils/warfare/raid';

const HOUR = 3600000;

const maxedBase = () => ({
  layout: [
    { type: 'outpost', x: 5, y: 5, level: 6 },
    { type: 'vault', x: 0, y: 0, level: 6 },
    { type: 'vault', x: 2, y: 0, level: 6 },
    { type: 'mine', x: 0, y: 10, level: 6 },
    { type: 'mine', x: 1, y: 10, level: 6 },
    { type: 'mine', x: 2, y: 10, level: 6 },
    { type: 'mine', x: 3, y: 10, level: 6 },
  ],
  vault: 0,
  vaultAt: Date.now() - 400 * HOUR,
});

describe('the building tables', () => {
  it('RISES WITH EVERY LEVEL, on every number a level has', () => {
    // A table that dips anywhere is an upgrade that makes something worse, and
    // it is invisible in a wall of numbers.
    for (const [id, d] of Object.entries(B.BUILDINGS)) {
      for (const key of ['hp', 'dps', 'holds', 'rate', 'cost']) {
        const table = d[key];
        if (!table) continue;
        expect(table, `${id}.${key} has the wrong number of levels`).toHaveLength(B.MAX_LEVEL);
        for (let i = 1; i < table.length; i++) {
          expect(table[i], `${id}.${key} dips at level ${i + 1}`)
            .toBeGreaterThanOrEqual(table[i - 1]);
        }
      }
    }
  });

  it('GIVES EVERY BUILDING A JOB THE SIM KNOWS ABOUT', () => {
    const kinds = ['core', 'vault', 'mine', 'defence', 'wall'];
    for (const [id, d] of Object.entries(B.BUILDINGS)) {
      expect(kinds, `${id} has a kind nothing handles`).toContain(d.kind);
      expect(d.max, `${id} can never be placed`).toBeGreaterThan(0);
      expect(d.desc.length, `${id} has no description`).toBeGreaterThan(0);
      // Anything that shoots needs all three, or it is a defence that cannot.
      if (d.kind === 'defence') {
        expect(d.dps, `${id} does no damage`).toBeTruthy();
        expect(d.range, `${id} has no range`).toBeTruthy();
      }
    }
  });

  it('PUTS EVERY BUILDING IN THE BUILD MENU', () => {
    // A building nobody can place is dead weight the sim still has to handle.
    expect([...B.BUILD_MENU].sort()).toEqual([...B.BUILDING_IDS].sort());
  });
});

describe('what the base earns, which is the only thing that mints coins', () => {
  it('STAYS WELL UNDER A MAXED TURTLE — the whole economy argument', () => {
    // A maxed turtle is about 114,000 a day. This is meant to be a fraction of
    // that: the appeal is the raiding, not the earning, and a second
    // six-figure income would devalue every hour spent on the first one.
    const perDay = B.ratePerHour(maxedBase()) * 24;
    expect(perDay).toBeGreaterThan(10000);   // still worth collecting
    expect(perDay).toBeLessThan(45000);      // and nowhere near a turtle
  });

  it('FILLS IN ABOUT A DAY AT EVERY LEVEL, so the loop reads the same', () => {
    // A cap far above production means a vault that is never full, so raiders
    // find scraps; far below and the vault caps out overnight and the mines
    // are decoration. Both ends break the same loop.
    const at = (level, mines, vaults) => ({
      layout: [
        ...Array.from({ length: mines }, (_, i) => ({ type: 'mine', x: i, y: 10, level })),
        ...Array.from({ length: vaults }, (_, i) => ({ type: 'vault', x: i * 2, y: 0, level })),
      ],
    });
    for (const [level, mines, vaults] of [[1, 2, 1], [3, 3, 1], [6, 4, 2]]) {
      const base = at(level, mines, vaults);
      const hours = B.vaultCap(base) / B.ratePerHour(base);
      expect(hours, `level ${level} fills in ${hours.toFixed(1)}h`).toBeGreaterThan(8);
      expect(hours, `level ${level} fills in ${hours.toFixed(1)}h`).toBeLessThan(40);
    }
  });

  it('NEVER GOES PAST THE CAP, however long you leave it', () => {
    const base = maxedBase();
    expect(B.vaultNow(base, Date.now())).toBe(B.vaultCap(base));
    expect(B.vaultNow(base, Date.now() + 10000 * HOUR)).toBe(B.vaultCap(base));
  });

  it('PRODUCES NOTHING WITHOUT MINES, and holds nothing without vaults', () => {
    const bare = { layout: [{ type: 'outpost', x: 5, y: 5, level: 1 }], vault: 0, vaultAt: 1 };
    expect(B.ratePerHour(bare)).toBe(0);
    expect(B.vaultCap(bare)).toBe(0);
    expect(B.vaultNow(bare, Date.now())).toBe(0);
    expect(B.msUntilFull(bare, Date.now()), 'a base with no rate counts down forever').toBe(0);
  });

  it('AGREES WITH ITS OWN CEILING', () => {
    // MAX_VAULT is what the security rule will be written against, so a base
    // that can exceed it is a base whose best raid the server refuses.
    expect(B.vaultCap(maxedBase())).toBe(B.MAX_VAULT);
    expect(B.MAX_LOOT).toBe(Math.floor(B.MAX_VAULT * B.LOOT_SHARE));
    expect(B.lootAvailable(maxedBase())).toBeLessThanOrEqual(B.MAX_LOOT);
  });

  it('LEAVES THE DEFENDER SOMETHING — a raid is not a wipe', () => {
    // Losing everything to one raid you were asleep for is how a casual player
    // decides the game is not for them, and this family has more of those than
    // it has raiders.
    expect(B.LOOT_SHARE).toBeLessThan(1);
    const base = maxedBase();
    expect(B.lootAvailable(base)).toBeLessThan(B.vaultNow(base));
  });
});

describe('a layout it did not write itself', () => {
  const bad = (layout) => B.layoutOf({ layout });

  it('DROPS A BUILDING THAT DOES NOT EXIST', () => {
    expect(bad([{ type: 'deathray', x: 0, y: 0, level: 1 }])).toEqual([]);
  });

  it('DROPS ANYTHING OFF THE GRID, including one that only just hangs off', () => {
    expect(bad([{ type: 'wall', x: -1, y: 0, level: 1 }])).toEqual([]);
    expect(bad([{ type: 'wall', x: B.GRID, y: 0, level: 1 }])).toEqual([]);
    // A 2x2 at the last column fits its origin and not its body — the case a
    // bounds check on x alone would wave through.
    expect(bad([{ type: 'cannon', x: B.GRID - 1, y: 0, level: 1 }])).toEqual([]);
    expect(bad([{ type: 'cannon', x: B.GRID - 2, y: 0, level: 1 }])).toHaveLength(1);
  });

  it('DROPS THE SECOND OF TWO THINGS ON ONE CELL', () => {
    const out = bad([
      { type: 'cannon', x: 3, y: 3, level: 1 },
      { type: 'wall', x: 4, y: 4, level: 1 },   // inside the cannon's 2x2
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].type).toBe('cannon');
  });

  it('DROPS MORE THAN THE ALLOWED NUMBER OF A TYPE', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ type: 'mine', x: i, y: 0, level: 1 }));
    expect(bad(many)).toHaveLength(B.BUILDINGS.mine.max);
  });

  it('CLAMPS A LEVEL RATHER THAN INDEXING OFF THE END OF A TABLE', () => {
    // The failure this prevents is not a wrong number, it is undefined hit
    // points reaching a sim that then never kills the building.
    const out = bad([{ type: 'wall', x: 0, y: 0, level: 999 }]);
    expect(out[0].level).toBe(B.MAX_LEVEL);
    expect(B.buildingHp(out[0])).toBeGreaterThan(0);
    expect(B.buildingHp({ type: 'wall', level: -5 })).toBe(B.BUILDINGS.wall.hp[0]);
    expect(B.buildingHp({ type: 'nope', level: 1 })).toBe(0);
  });

  it('SURVIVES A DOCUMENT WITH NO LAYOUT AT ALL', () => {
    for (const v of [undefined, null, {}, { layout: null }, { layout: 'nope' }]) {
      expect(B.layoutOf(v)).toEqual([]);
      expect(B.ratePerHour(v)).toBe(0);
      expect(B.vaultNow(v, Date.now())).toBe(0);
      expect(B.baseStrength(v)).toBe(0);
    }
  });
});

describe('placing a building', () => {
  it('SAYS WHY IT CANNOT, rather than doing nothing', () => {
    // A tap that silently fails is the fastest way to make somebody think the
    // editor is broken — the same argument as the turtle's upgrade gate.
    const layout = [{ type: 'cannon', x: 3, y: 3, level: 1 }];
    expect(B.placeBlockedReason(layout, 'wall', 3, 3)).toMatch(/already/i);
    expect(B.placeBlockedReason(layout, 'wall', -1, 0)).toMatch(/grid/i);
    expect(B.placeBlockedReason(layout, 'nope', 0, 0)).toBeTruthy();
    expect(B.placeBlockedReason(layout, 'wall', 8, 8), 'a clear cell was refused').toBeNull();
  });

  it('REFUSES ONE TOO MANY, and counts the one being moved as not there', () => {
    // A MAXED HEADQUARTERS, so this is testing the catalogue limit rather than
    // the HQ gate — those are two different refusals and a test that cannot
    // tell them apart is a test that passes when either one is broken.
    // Mines first, so index 0 is a mine — the Headquarters goes last. It has
    // to be in the layout at all (it is what sets the limit) and it must not
    // be the thing index 0 points at, or the move case below ignores the HQ
    // instead of the mine and passes for the wrong reason.
    const full = [
      ...Array.from({ length: B.BUILDINGS.mine.max },
        (_, i) => ({ type: 'mine', x: i, y: 0, level: 1 })),
      { type: 'outpost', x: 9, y: 9, level: B.MAX_LEVEL },
    ];
    expect(B.placeBlockedReason(full, 'mine', 6, 6)).toMatch(/only have/i);
    // Moving an existing one must not count against its own limit, or nothing
    // could ever be repositioned once the board is full.
    expect(B.placeBlockedReason(full, 'mine', 6, 6, 0)).toBeNull();
  });

  it('PRICES A PLACEMENT AND AN UPGRADE, and stops at the top', () => {
    expect(B.placeCost('cannon')).toBe(B.BUILDINGS.cannon.cost[0]);
    expect(B.upgradeCost('cannon', 1)).toBe(B.BUILDINGS.cannon.cost[1]);
    expect(B.upgradeCost('cannon', B.MAX_LEVEL)).toBeNull();
    expect(B.upgradeCost('nope', 1)).toBeNull();
  });
});

describe('the shelf', () => {
  /**
   * ── WHAT MAKES STORAGE SAFE ────────────────────────────────────────────────
   *
   * A shelved building is still OWNED, and every limit in the game counts it.
   * Without that the shelf is a way to buy past the caps: build four Coin
   * Mines, shelve them, build four more, put the first four back, stand on
   * eight — paying full price each time, which the gate does not care about,
   * and doubling the production of the only building in the game that makes
   * coins.
   *
   * The tests below are the two halves of that one property. Counting has to be
   * strict enough to refuse the fifth purchase, and loose enough to let the
   * fourth one HOME — those pull in opposite directions and getting either
   * wrong is invisible until somebody is at their cap.
   */
  const hqAt = (level) => [{ type: 'outpost', x: 0, y: 0, level }];

  it('COUNTS AGAINST THE LIMIT, which is what stops it minting mines', () => {
    const layout = [...hqAt(10), { type: 'mine', x: 5, y: 5, level: 1 }];
    const allowed = B.allowedCount(layout, 'mine');
    // Everything else on the shelf, so the board plus the shelf is exactly at
    // the cap and the next purchase must be refused.
    const stored = Array.from({ length: allowed - 1 }, () => ({ type: 'mine', level: 1 }));
    expect(B.placeBlockedReason(layout, 'mine', 8, 8, -1, stored),
      'the shelf let a purchase past the Headquarters cap').toBeTruthy();
    // And with one fewer on the shelf there is room again — otherwise this
    // would pass by refusing everything.
    expect(B.placeBlockedReason(layout, 'mine', 8, 8, -1, stored.slice(1)),
      'it refused a purchase there was room for').toBeNull();
  });

  it('and PUTTING ONE BACK IS NEVER REFUSED BY THE CAP', () => {
    // The other direction, and the off-by-one that only bites at the ceiling.
    // The full check counts the building being placed — it has been on the
    // shelf against the cap the whole time — so the last one home comes back
    // "Headquarters 10 allows 4". fitsBlockedReason is the answer.
    const layout = [...hqAt(10)];
    const allowed = B.allowedCount(layout, 'mine');
    for (let k = 0; k < allowed - 1; k++) layout.push({ type: 'mine', x: k * 2, y: 12, level: 1 });
    const stored = [{ type: 'mine', level: 1 }];

    expect(B.placeBlockedReason(layout, 'mine', 8, 8, -1, stored),
      'the full check should refuse this — it counts the one being placed')
      .toBeTruthy();
    expect(B.fitsBlockedReason(layout, 'mine', 8, 8),
      'the last mine home was refused as over the limit').toBeNull();
  });

  it('still refuses a square that is off the grid or already taken', () => {
    // fitsBlockedReason drops the CAP check and must not drop the others with
    // it — a version that returned null for everything would satisfy the test
    // above and let buildings be stacked on each other.
    const layout = [...hqAt(10), { type: 'mine', x: 5, y: 5, level: 1 }];
    expect(B.fitsBlockedReason(layout, 'mine', 5, 5), 'it stacked two buildings')
      .toMatch(/already/i);
    expect(B.fitsBlockedReason(layout, 'mine', -1, 0)).toMatch(/grid/i);
    expect(B.fitsBlockedReason(layout, 'mine', B.GRID, 0)).toMatch(/grid/i);
    expect(B.fitsBlockedReason(layout, 'nope', 3, 3)).toBeTruthy();
    expect(B.fitsBlockedReason(layout, 'mine', 8, 8), 'a clear square was refused')
      .toBeNull();
  });

  it('reads a shelf off a document, and drops what could not be there', () => {
    const base = {
      layout: [...hqAt(10), { type: 'mine', x: 5, y: 5, level: 3 }],
      stored: [
        { type: 'mine', level: 2 },
        { type: 'nope', level: 1 },        // not a building
        { type: 'cannon', level: 99 },     // clamped, not dropped
      ],
    };
    const stored = B.storedOf(base);
    expect(stored.map(s => s.type)).toEqual(['mine', 'cannon']);
    expect(stored[1].level).toBe(B.MAX_LEVEL);
    expect(B.storedOf({}), 'a base with no shelf should read as an empty one').toEqual([]);
    expect(B.storedOf({ stored: 'nonsense' })).toEqual([]);
  });

  it('TRIMS A FORGED SHELF at the catalogue maximum, counting the board first', () => {
    // The same defence layoutOf runs, for the same reason: this reads a
    // document the reader did not write. A legitimate shelf can never reach
    // this — you cannot buy the one that would exceed it — so it only ever
    // trims a forged one.
    const max = B.BUILDINGS.mine.max;
    const base = {
      layout: [...hqAt(15), ...Array.from({ length: max },
        (_, k) => ({ type: 'mine', x: k * 2, y: 12, level: 1 }))],
      stored: Array.from({ length: 5 }, () => ({ type: 'mine', level: 6 })),
    };
    expect(B.storedOf(base), 'a forged shelf smuggled mines past the catalogue max')
      .toEqual([]);
  });

  it('adds up what you own across the board and the shelf', () => {
    const layout = [...hqAt(10), { type: 'mine', x: 5, y: 5, level: 1 }];
    expect(B.ownedCount(layout, [{ type: 'mine', level: 1 }], 'mine')).toBe(2);
    expect(B.ownedCount(layout, [], 'mine')).toBe(1);
    expect(B.ownedCount(layout, [{ type: 'cannon', level: 1 }], 'mine')).toBe(1);
    expect(B.ownedCount(layout, null, 'mine'), 'a missing shelf should count as none').toBe(1);
  });
});

describe('what a standing building cost to get there', () => {
  /**
   * ── THIS NUMBER IS SHOWN TO A PLAYER AS THE REASON TO SAY NO ────────────────
   *
   * investedIn is the figure in the "Remove this Cannon?" confirmation — the
   * whole point of which is that a level is a label and 340,000 is a decision.
   * A wrong number there is worse than no number: it is a confident lie told at
   * the exact moment somebody is deciding whether to destroy something.
   *
   * The component test cannot catch that. It renders the modal and checks that
   * whatever investedIn returned appears in the warning, so it passes for any
   * arithmetic at all — a sabotage that made this return only the LAST upgrade's
   * price sailed through all 94 tests in screens.test.jsx. The arithmetic needs
   * checking where the arithmetic lives.
   */
  it('IS THE WHOLE LADDER, not the last rung', () => {
    // Written as the sum from the table rather than a hardcoded total, so a
    // re-tune of the cost curve does not turn this into a failing test about
    // nothing. The property is "every level was paid for", which survives tuning.
    const sumTo = (type, lvl) =>
      B.BUILDINGS[type].cost.slice(0, lvl).reduce((a, c) => a + c, 0);

    for (const type of ['cannon', 'wall', 'mine', 'outpost']) {
      for (const lvl of [1, 2, 5, B.maxLevelOf(type)]) {
        expect(B.investedIn(type, lvl), `${type} at level ${lvl}`).toBe(sumTo(type, lvl));
      }
    }
  });

  it('and is STRICTLY MORE than the last upgrade alone, above level 1', () => {
    // The sabotage stated as a property. `cost[lvl - 1]` is the plausible wrong
    // answer — it is the number upgradeCost deals in, it is right at level 1,
    // and it is wrong by most of the total everywhere else.
    const lvl = 6;
    const lastRungOnly = B.BUILDINGS.cannon.cost[lvl - 1];
    expect(B.investedIn('cannon', lvl),
      'investedIn is reporting one upgrade rather than the whole build')
      .toBeGreaterThan(lastRungOnly);
  });

  it('at level 1 is exactly what placing it cost', () => {
    for (const type of ['cannon', 'wall', 'mine']) {
      expect(B.investedIn(type, 1)).toBe(B.placeCost(type));
    }
  });

  it('CLIMBS with every level, so the warning can never understate a build', () => {
    let prev = 0;
    for (let lvl = 1; lvl <= B.maxLevelOf('cannon'); lvl++) {
      const now = B.investedIn('cannon', lvl);
      expect(now, `level ${lvl} is not more than level ${lvl - 1}`).toBeGreaterThan(prev);
      prev = now;
    }
  });

  it('answers 0 for a type that does not exist, rather than throwing', () => {
    // A corrupt layout must not take the editor down — the same argument as
    // clampLevel. The modal would rather say 0 than crash on open.
    expect(B.investedIn('nope', 4)).toBe(0);
    expect(B.investedIn(undefined, 1)).toBe(0);
  });

  it('clamps a nonsense level instead of indexing off the end of the table', () => {
    expect(B.investedIn('cannon', 0)).toBe(B.placeCost('cannon'));
    expect(B.investedIn('cannon', -3)).toBe(B.placeCost('cannon'));
    expect(B.investedIn('cannon', 999)).toBe(B.investedIn('cannon', B.MAX_LEVEL));
    expect(Number.isFinite(B.investedIn('cannon', 999)),
      'a silly level produced NaN, which would render as "NaN 🪙"').toBe(true);
  });
});

describe('the base everybody starts with', () => {
  it('IS ALREADY A REAL BASE, not an empty grid', () => {
    // An empty grid makes the first raid against a new player a formality and
    // teaches them nothing about what defences are for.
    const start = B.newBase();
    const layout = B.layoutOf(start);
    expect(layout.length).toBe(start.layout.length);   // all of it is legal
    expect(layout.some(b => b.type === 'cannon'), 'nothing defends it').toBe(true);
    expect(layout.some(b => b.type === 'vault'), 'nothing to raid').toBe(true);
    expect(B.ratePerHour(start)).toBeGreaterThan(0);
  });
});

describe('the numbers firestore.rules has to carry', () => {
  // The drift check. Rules cannot import anything, so every one of these is
  // typed there by hand — and a re-tune here that did not reach them means the
  // server silently refusing the biggest legitimate raid in the game.
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  const body = (name) =>
    new RegExp(`function ${name}\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n {4}\\}`).exec(rules)[1];

  it('CARRIES THE TREASURY CEILING, in the collect clause', () => {
    expect(body('isValidWarfareCollect')).toContain(`dCoins <= ${B.MAX_VAULT}`);
  });

  it('CARRIES THE MINING RATE, which is what bounds the only faucet', () => {
    const maxRate = B.BUILDINGS.mine.rate[B.MAX_LEVEL - 1] * B.BUILDINGS.mine.max;
    expect(body('isValidWarfareCollect')).toContain(`elapsedMs * ${maxRate}`);
  });

  /**
   * ── THE ACCRUAL BOUND, AND THE BUG THAT PUT IT THERE ──────────────────────
   *
   * isWarfareRaidWrite used to say `after.vault <= before.vault`, which reads as
   * obviously correct and refused most honest raids. The stored `vault` is what
   * the base held at `vaultAt`; vaultNow() adds what the mines have made since.
   * The client loots against the live total and writes back `vaultNow - loot`,
   * which is LARGER than the stored figure whenever the accrual beats the loot
   * — most raids on anybody who has not collected in an hour or two.
   *
   * It failed silently on the FIRST of the raid's two writes, so the raider's
   * coins were never written either. Reported as "just raided Jake, did not get
   * the 1100 coins I robbed him of".
   *
   * The rule now allows what the treasury could have gained since vaultAt, at
   * the fastest rate the catalogue permits, capped at the biggest treasury it
   * can build. Both of those numbers are typed into the rules by hand, so both
   * are checked here.
   */
  it('CARRIES THE FILL RATE THE RAID CLAUSE JUDGES ACCRUAL BY', () => {
    expect(B.MAX_RATE_PER_HOUR,
      'the derived rate is not what the mine table says')
      .toBe(B.BUILDINGS.mine.rate[B.MAX_LEVEL - 1] * B.BUILDINGS.mine.max);
    expect(body('isWarfareRaidWrite'),
      'the raid clause is judging how full a treasury could be against a mining '
      + 'rate the game no longer has — too low and honest raids are refused '
      + 'silently, which is exactly the bug this clause was added to fix')
      .toContain(`* ${B.MAX_RATE_PER_HOUR}`);
  });

  it('CARRIES THE TREASURY CEILING IN THE RAID CLAUSE TOO', () => {
    // The accrual allowance grows without limit as vaultAt recedes — a month
    // untouched is over 900,000 — so this cap is the only thing standing
    // between a raider and writing any number they like into a stranger's
    // vault.
    expect(body('isWarfareRaidWrite'), 'the raid clause lost the treasury ceiling')
      .toContain(`<= ${B.MAX_VAULT}`);
  });

  it('CARRIES THE LOOT CEILING, in the clause AND on the receipt AND on the base', () => {
    // Three places, and they have to agree. A receipt capped below the coin
    // clause means a legitimate maximum raid banks the coins and then fails to
    // write its own record; a base write capped below it means the treasury
    // cannot be emptied by the raid that just emptied it.
    expect(body('isValidWarfareRaid')).toContain(`dCoins <= ${B.MAX_LOOT}`);
    expect(rules, 'the receipt cap drifted').toContain(`get('loot', -1) <= ${B.MAX_LOOT}`);
    expect(body('isWarfareRaidWrite'), 'the base write cap drifted')
      .toContain(`<= ${B.MAX_LOOT}`);
  });

  it('ADMITS THE MOST EXPENSIVE PURCHASE IN THE GAME, in the debit floor', () => {
    // The upgrade clause names the largest single debit it will accept, and
    // EVERY shop in this game goes through it — buildings, troop levels and the
    // camp. A floor left behind by a new cost table does not refuse a cheat, it
    // refuses the one purchase a player spent a week saving for, and it refuses
    // it as a bare "that did not work" with no way to tell it from bad signal.
    //
    // This is exactly how it nearly shipped: the floor was the top building
    // upgrade, and the last Shellbreaker rung is dearer than any building.
    const biggest = Math.max(
      ...Object.values(B.BUILDINGS).flatMap(d => d.cost || []),
      ...Object.values(TROOP_COST).flatMap(c => c),
      ...B.CAMP_COST,
    );
    expect(biggest, 'nothing costs anything — the sweep is empty').toBeGreaterThan(0);
    const floor = Number(/dCoins >= -(\d+)/.exec(body('isValidWarfareUpgrade'))[1]);
    expect(floor, `the priciest thing in the game costs ${biggest}`)
      .toBeGreaterThanOrEqual(biggest);
  });

  it('KEEPS THE FORGEABLE NUMBER SMALL, next to what already ships', () => {
    // Raid loot is the one number in this game a forger can mint, because the
    // battle runs on their phone and nothing witnesses it. Worth holding
    // explicitly against the turtle, which has allowed far more for months.
    const questCeiling = Number(/dCoins <= (\d+)/.exec(body('isValidTurtleQuest'))[1]);
    expect(B.MAX_LOOT).toBeLessThan(questCeiling / 5);
  });
});

describe('the shield', () => {
  it('KEEPS THE WEAKEST BASE FROM BEING FARMED ALL DAY', () => {
    // Without it, whoever has the worst base is the one everybody raids,
    // repeatedly, and can never climb out — a game that punishes being new.
    const now = Date.now();
    expect(B.isShielded({ shieldUntil: now + B.SHIELD_MS }, now)).toBe(true);
    expect(B.isShielded({ shieldUntil: now - 1 }, now)).toBe(false);
    expect(B.isShielded({}, now)).toBe(false);
    expect(B.SHIELD_MS).toBeGreaterThanOrEqual(4 * HOUR);
  });
});

/**
 * THE HEADQUARTERS GATE, which is the progression.
 *
 * Every ceiling in the game is the HQ level: how many of each building you may
 * own, what level anything may reach, which troops exist at all, and how big
 * the camp gets. One rule rather than four tables, so "what do I upgrade next"
 * has an answer.
 *
 * The failure mode being guarded against is not an exception. It is a gate
 * that quietly allows everything — which renders perfectly, plays fine, and
 * means every upgrade in the game is available on day one.
 */
describe('the Headquarters gate', () => {
  const at = (level, extra = []) => [
    { type: 'outpost', x: 5, y: 5, level }, ...extra,
  ];

  it('READS THE LEVEL OFF THE BUILDING, and copes with a base that has none', () => {
    expect(B.hqLevel(at(4))).toBe(4);
    expect(B.hqLevel({ layout: at(3) })).toBe(3);
    // A base whose Headquarters is somehow missing must not become a base with
    // no ceiling at all — that is the direction this fails dangerously.
    expect(B.hqLevel([])).toBe(1);
    expect(B.hqLevel(null)).toBe(1);
    expect(B.hqLevel({ layout: [{ type: 'outpost', x: 0, y: 0, level: 999 }] }))
      .toBe(B.MAX_LEVEL);
  });

  it('OPENS EVERY BUILDING AND EVERY COUNT BY THE TOP, and not before', () => {
    // Both halves. If the table never reaches the catalogue maximum the top of
    // the game is unreachable; if it starts there the gate does nothing.
    for (const type of B.BUILD_MENU) {
      expect(B.allowedCount(at(B.MAX_LEVEL), type), `${type} is unreachable`)
        .toBe(B.BUILDINGS[type].max);
    }
    const gatedSomething = B.BUILD_MENU.some(
      type => B.allowedCount(at(1), type) < B.BUILDINGS[type].max);
    expect(gatedSomething, 'a level 1 Headquarters allowed the whole catalogue')
      .toBe(true);
  });

  it('NEVER TAKES SOMETHING AWAY AS YOU UPGRADE', () => {
    // A limit that dips is an upgrade that deletes a building somebody owns.
    for (const [type, row] of Object.entries(B.HQ_LIMITS)) {
      for (let i = 1; i < row.length; i++) {
        expect(row[i], `${type} drops at Headquarters ${i + 1}`)
          .toBeGreaterThanOrEqual(row[i - 1]);
      }
      expect(row, `${type} has the wrong number of levels`).toHaveLength(B.MAX_LEVEL);
    }
  });

  it('ADMITS THE BASE THE GAME HANDS YOU', () => {
    // The starting base is placed by newBase, not bought — so if the level 1
    // limits refuse it, the first thing a new player sees is an editor that
    // says they own too much. Checked against the real thing rather than
    // against a copy of its numbers.
    const start = B.layoutOf(B.newBase());
    for (const type of B.BUILDING_IDS) {
      const have = start.filter(b => b.type === type).length;
      expect(have, `the starting base has ${have} ${type} and HQ 1 allows fewer`)
        .toBeLessThanOrEqual(B.allowedCount(start, type));
    }
  });

  it('REFUSES A BUILDING THE HEADQUARTERS HAS NOT UNLOCKED, and says which level', () => {
    const locked = B.BUILD_MENU.find(t => B.unlocksAt(t) !== null);
    expect(locked, 'nothing in the game is gated at all').toBeTruthy();
    const need = B.unlocksAt(locked);
    expect(B.placeBlockedReason(at(need - 1), locked, 0, 0))
      .toMatch(new RegExp(`Headquarters ${need}`));
    expect(B.placeBlockedReason(at(need), locked, 0, 0), 'still refused after unlocking')
      .toBeNull();
  });

  it('CAPS AN UPGRADE AT THE HEADQUARTERS LEVEL', () => {
    const layout = at(2, [{ type: 'cannon', x: 0, y: 0, level: 2 }]);
    expect(B.upgradeBlockedReason(layout, 1), 'a level 2 HQ allowed level 3')
      .toMatch(/Headquarters 2/);
    const higher = at(3, [{ type: 'cannon', x: 0, y: 0, level: 2 }]);
    expect(B.upgradeBlockedReason(higher, 1)).toBeNull();
  });

  it('EXEMPTS THE HEADQUARTERS FROM ITS OWN CEILING', () => {
    // Otherwise the gate is sealed behind itself and nobody ever leaves level 1
    // — the one bug in this design that would make the whole game unplayable.
    for (let lvl = 1; lvl < B.MAX_LEVEL; lvl++) {
      expect(B.upgradeBlockedReason(at(lvl), 0), `a level ${lvl} HQ cannot upgrade itself`)
        .toBeNull();
    }
    expect(B.upgradeBlockedReason(at(B.MAX_LEVEL), 0)).toBe('Fully upgraded');
  });

  it('CAPS THE CAMP THE SAME WAY', () => {
    expect(B.campBlockedReason({ layout: at(1), camp: 1 })).toMatch(/Headquarters 1/);
    expect(B.campBlockedReason({ layout: at(2), camp: 1 })).toBeNull();
    expect(B.campBlockedReason({ layout: at(B.MAX_LEVEL), camp: B.CAMP_MAX }))
      .toBe('Fully upgraded');
  });

  it('DOES NOT DELETE BUILDINGS SOMEBODY ALREADY OWNS', () => {
    // The gate is a rule about BUYING. layoutOf runs on a stranger's device
    // against a document they did not write, and applying a purchase rule
    // there would strip a defender of defences they still have — in the copy
    // the raider simulates against, which is the worst possible place for it.
    const overGated = {
      layout: at(1, Array.from({ length: 3 },
        (_, i) => ({ type: 'mine', x: i, y: 0, level: 6 }))),
    };
    expect(B.allowedCount(overGated.layout, 'mine'),
      'HQ 1 was supposed to allow fewer mines than this').toBeLessThan(3);
    expect(B.layoutOf(overGated).filter(b => b.type === 'mine'),
      'a mine somebody owns was deleted by the gate').toHaveLength(3);
  });

  it('LISTS WHAT THE NEXT LEVEL OPENS, from the tables rather than by hand', () => {
    // The stale-copy failure this app has already shipped once. Every line has
    // to be derived, and the list has to be non-empty at every level below the
    // top or the panel tells a player upgrading buys nothing.
    for (let lvl = 1; lvl < B.MAX_LEVEL; lvl++) {
      const lines = B.hqUnlockLines(lvl);
      expect(lines.length, `Headquarters ${lvl + 1} appears to unlock nothing`)
        .toBeGreaterThan(0);
      expect(lines.join(' '), `Headquarters ${lvl + 1} does not mention the level cap`)
        .toContain(`level ${lvl + 1}`);
    }
    expect(B.hqUnlockLines(B.MAX_LEVEL), 'the top of the game promises more')
      .toEqual([]);
    // The first Catapult is a real unlock and has to read as one.
    const need = B.unlocksAt('mortar');
    expect(B.hqUnlockLines(need - 1).join(' ')).toMatch(/Catapult unlocked/);
  });
});

/**
 * HOW UPGRADED A BUILDING LOOKS.
 *
 * Fifteen levels is a long climb, and the only thing that changed over the
 * whole of it was a two-pixel number in the corner — a base somebody had
 * poured months into was pixel-identical to the one the game hands out on day
 * one. Five tiers, drawn as a frame.
 *
 * The failure to guard against is not an exception. It is a scale that never
 * reaches its top, or that says a finished building is a cheap one.
 */
describe('the look of an upgraded building', () => {
  it('SPANS EVERY TIER, from the first level to the last', () => {
    // Both ends. A scale whose top is unreachable is four tiers and a rumour;
    // one that starts at the top is decoration.
    for (const type of B.BUILDING_IDS) {
      const cap = B.maxLevelOf(type);
      expect(B.tierOf(1, type), `${type} starts above the bottom tier`).toBe(1);
      expect(B.tierOf(cap, type), `${type} never reaches the top tier`)
        .toBe(B.TIER_COUNT);
      const seen = new Set();
      for (let l = 1; l <= cap; l++) seen.add(B.tierOf(l, type));
      expect(seen.size, `${type} skips tiers on the way up`).toBe(B.TIER_COUNT);
    }
  });

  it('MAKES A FINISHED BUILDING LOOK FINISHED, whatever its ladder is', () => {
    // THE BUG THIS EXISTS FOR. Tiers were measured against MAX_LEVEL, so a
    // FULLY UPGRADED Coin Mine — which stops at 6 — came out two tiers up a
    // fifteen-level scale and sat in stone beside a half-built tower in
    // bronze. The board was answering "how big is this number" when what a
    // player wants from it is "how much of this is finished".
    const short = B.BUILDING_IDS.filter(t => B.maxLevelOf(t) < B.MAX_LEVEL);
    expect(short.length, 'nothing has a short ladder — this proves nothing')
      .toBeGreaterThan(0);
    for (const type of short) {
      expect(B.tierOf(B.maxLevelOf(type), type),
        `a maxed ${type} does not look maxed`).toBe(B.TIER_COUNT);
      // And it is genuinely a different answer from the naive one.
      expect(B.tierOf(B.maxLevelOf(type)), 'measured against the wrong ladder')
        .toBeLessThan(B.TIER_COUNT);
    }
  });

  it('NEVER GOES BACKWARDS AS YOU UPGRADE', () => {
    for (const type of B.BUILDING_IDS) {
      for (let l = 2; l <= B.maxLevelOf(type); l++) {
        expect(B.tierOf(l, type), `${type} looks worse at level ${l}`)
          .toBeGreaterThanOrEqual(B.tierOf(l - 1, type));
      }
    }
  });

  it('SAYS WHEN THE LOOK CHANGES NEXT, and stops at the top', () => {
    for (const type of B.BUILDING_IDS) {
      const cap = B.maxLevelOf(type);
      expect(B.nextTierAt(cap, type), `${type} promises a tier past its own top`)
        .toBeNull();
      const next = B.nextTierAt(1, type);
      expect(next, `${type} never changes its look`).toBeGreaterThan(1);
      expect(B.tierOf(next, type)).toBeGreaterThan(B.tierOf(1, type));
    }
  });

  it('HAS A NAME FOR EVERY TIER', () => {
    expect(B.TIER_NAMES).toHaveLength(B.TIER_COUNT);
    for (let t = 1; t <= B.TIER_COUNT; t++) {
      expect(B.TIER_NAMES[t - 1].length, `tier ${t} has no name`).toBeGreaterThan(0);
    }
    expect(B.tierName(1, 'cannon')).toBe(B.TIER_NAMES[0]);
    expect(B.tierName(B.MAX_LEVEL, 'cannon')).toBe(B.TIER_NAMES[B.TIER_COUNT - 1]);
  });

  it('CLAMPS A NONSENSE LEVEL rather than indexing off the end', () => {
    for (const bad of [0, -4, 999, null, undefined, 'gold']) {
      const t = B.tierOf(bad, 'cannon');
      expect(t, `level ${bad}`).toBeGreaterThanOrEqual(1);
      expect(t).toBeLessThanOrEqual(B.TIER_COUNT);
      expect(B.tierName(bad, 'cannon')).toBeTruthy();
    }
  });
});

describe('traps a raider cannot see', () => {
  const trap = B.BUILDING_IDS.find(t => B.BUILDINGS[t].once);
  const notTrap = B.BUILDING_IDS.find(t => B.BUILDINGS[t].kind === 'defence' && !B.BUILDINGS[t].once);

  it('HAS TRAPS TO HIDE IN THE FIRST PLACE', () => {
    // Every case below is about a building with `once`. If none existed they
    // would all pass while checking nothing.
    expect(trap, 'nothing in the catalogue is a trap').toBeTruthy();
    expect(notTrap).toBeTruthy();
  });

  it('HIDES AN UNSPRUNG TRAP ON SOMEBODY ELSE’S BASE', () => {
    // A Pit Trap you can see is a Pit Trap you walk around, which makes it an
    // expensive decoration. The whole of a trap is that it is unknown.
    expect(B.isConcealed({ type: trap }, true)).toBe(true);
    expect(B.isConcealed({ type: notTrap }, true),
      'a Bolt Tower was hidden too').toBe(false);
  });

  it('NEVER HIDES ANYTHING ON YOUR OWN BASE', () => {
    // You placed them. A defender who could not find their own traps could not
    // lay a base out around them, and would buy the same one twice.
    for (const type of B.BUILDING_IDS) {
      expect(B.isConcealed({ type }, false), `${type} vanished from its owner`)
        .toBe(false);
    }
  });

  it('REVEALS A TRAP THE MOMENT IT GOES OFF, or comes down', () => {
    // The payoff: the attacker learns where it was by standing on it.
    expect(B.isConcealed({ type: trap, spent: true }, true)).toBe(false);
    expect(B.isConcealed({ type: trap, hp: 0, maxHp: 100 }, true)).toBe(false);
    expect(B.isConcealed({ type: trap, hp: 50, maxHp: 100 }, true),
      'a trap that had merely been shot at gave itself away').toBe(true);
  });

  it('COPES WITH A BUILDING IT HAS NEVER HEARD OF', () => {
    expect(B.isConcealed(null, true)).toBe(false);
    expect(B.isConcealed({ type: 'deathray' }, true)).toBe(false);
  });
});

describe('how many walls a Headquarters hands out', () => {
  it('GIVES A REAL HANDFUL PER UPGRADE, not a trickle', () => {
    // Four a level through the middle of the game is not enough to rearrange
    // anything, so a Headquarters upgrade never changed how a base was laid
    // out. Every step has to be worth doing something with.
    const row = B.HQ_LIMITS.wall;
    for (let i = 1; i < row.length; i++) {
      expect(row[i] - row[i - 1], `Headquarters ${i + 1} adds too few walls`)
        .toBeGreaterThanOrEqual(2);
    }
    // And the early ones, where a base has room to use them, are generous.
    expect(row[1] - row[0], 'the first upgrade barely adds a wall')
      .toBeGreaterThanOrEqual(8);
  });

  it('FITS ON THE BOARD FOR MOST OF THE CLIMB', () => {
    // A limit you cannot physically place is not a limit, it is a lie. The
    // allowance has to fit alongside everything that level allows for most of
    // the ladder — the top is deliberately tight, see below.
    const cellsAt = (hq) => Object.entries(B.HQ_LIMITS)
      .filter(([t]) => t !== 'wall')
      .reduce((s, [t, row]) => s + row[hq - 1] * B.BUILDINGS[t].size ** 2, 0);
    for (let hq = 1; hq <= 11; hq++) {
      const free = B.GRID * B.GRID - cellsAt(hq);
      expect(free, `Headquarters ${hq} cannot fit the walls it allows`)
        .toBeGreaterThanOrEqual(B.HQ_LIMITS.wall[hq - 1]);
    }
  });

  it('IS TIGHT AT THE TOP ON PURPOSE, but not absurdly so', () => {
    // At the very top, walls and towers compete for floor space and that is
    // the intended decision. It stops being a decision if the shortfall is so
    // large the allowance is meaningless — which is what a limit raised
    // without looking at the board would produce.
    const cells = Object.entries(B.HQ_LIMITS)
      .filter(([t]) => t !== 'wall')
      .reduce((s, [t, row]) => s + row[B.MAX_LEVEL - 1] * B.BUILDINGS[t].size ** 2, 0);
    const free = B.GRID * B.GRID - cells;
    const allowed = B.HQ_LIMITS.wall[B.MAX_LEVEL - 1];
    expect(free, 'a maxed base has no room for walls at all')
      .toBeGreaterThan(allowed / 2);
    expect(allowed, 'the wall allowance is not actually tight at the top')
      .toBeGreaterThan(free);
  });

  it('NEVER ALLOWS MORE THAN THE CATALOGUE, which layoutOf enforces', () => {
    // layoutOf drops anything past BUILDINGS[type].max, so a gate that allowed
    // more would let a player buy walls that silently vanish.
    for (const [type, row] of Object.entries(B.HQ_LIMITS)) {
      expect(row[B.MAX_LEVEL - 1], `${type} is gated above its own catalogue max`)
        .toBeLessThanOrEqual(B.BUILDINGS[type].max);
    }
  });
});
