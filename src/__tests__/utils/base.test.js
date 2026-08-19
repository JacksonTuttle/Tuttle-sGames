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
import * as B from '../../utils/base';
import { TROOP_COST } from '../../utils/raid';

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
    const full = Array.from({ length: B.BUILDINGS.mine.max },
      (_, i) => ({ type: 'mine', x: i, y: 0, level: 1 }));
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
