/**
 * raid.test.js — the battle, and the four ways it fails silently.
 *
 * A battle sim is the easiest thing in this app to ship broken, because broken
 * looks like playing. Troops that never reach anything look like a hard base.
 * Defences that never fire look like a good army. Walls that stop nobody look
 * like walls. Every one of those renders perfectly and is wrong.
 *
 * So nothing here asserts on a stat. Every case runs a whole raid and asks what
 * HAPPENED:
 *
 *   1. DO TROOPS ARRIVE AT ALL — the one that turns the game into a screensaver.
 *   2. DO WALLS DO ANYTHING — a wall that is walked through is a wasted
 *      building, and a wall that cannot be walked through at all freezes the
 *      whole raid the moment somebody encloses their base, which is the first
 *      thing anybody builds.
 *   3. DO DEFENCES KILL ANYTHING — otherwise every raid is three stars and
 *      there is no game.
 *   4. IS THE PAYOUT BOUNDED — this runs unverified on the attacker's phone,
 *      so the money is the only thing standing between it and a coin printer.
 */
import { describe, it, expect } from 'vitest';
import * as R from '../../utils/raid';
import * as B from '../../utils/base';

/** Run a raid to its end, deploying everything at once from the edge. */
function fight(base, army, { seed = 7, at = [0.5, 0.5] } = {}) {
  const s = R.startRaid(base, army, seed);
  for (const id of R.TROOP_IDS) {
    for (let i = 0; i < (army[id] || 0); i++) {
      // Spread along the top edge so they are not all stacked on one cell.
      R.deploy(s, id, Math.min(B.GRID - 0.5, at[0] + i * 0.6), at[1]);
    }
  }
  let ticks = 0;
  while (!s.over && ticks < 5000) { R.step(s); ticks++; }
  return s;
}

/**
 * When the core FIRST takes damage, or Infinity if the raid ended without the
 * troops ever reaching it. The honest measure of "did they get in", and it is
 * unaffected by whatever they do afterwards.
 */
function timeToBreachCore(base, army) {
  const s = R.startRaid(base, army, 7);
  for (const id of R.TROOP_IDS) {
    for (let i = 0; i < (army[id] || 0); i++) {
      R.deploy(s, id, Math.min(B.GRID - 0.5, 0.5 + i * 0.6), 0.5);
    }
  }
  const core = s.buildings.find(b => b.kind === 'core');
  let ticks = 0;
  while (!s.over && ticks < 5000) {
    R.step(s);
    ticks++;
    if (core.hp < core.maxHp) return s.t;
  }
  return Infinity;
}

/** A base with one thing in the middle and nothing else. */
const bare = (extra = []) => ({
  layout: [{ type: 'outpost', x: 5, y: 5, level: 1 }, ...extra],
  vault: 0, vaultAt: null,
});

/** The same, ringed in walls with no way through. */
function walledIn(level = 1) {
  const walls = [];
  for (let x = 3; x <= 8; x++) {
    walls.push({ type: 'wall', x, y: 3, level });
    walls.push({ type: 'wall', x, y: 8, level });
  }
  for (let y = 4; y <= 7; y++) {
    walls.push({ type: 'wall', x: 3, y, level });
    walls.push({ type: 'wall', x: 8, y, level });
  }
  return bare(walls);
}

describe('troops actually get somewhere', () => {
  it('REACHES AN UNDEFENDED BASE AND FLATTENS IT', () => {
    // The floor of the whole thing. If this fails, nothing else in this file
    // is measuring what it says it is.
    const s = fight(bare(), { grunt: 8 });
    expect(R.destruction(s), 'the troops never reached anything').toBeCloseTo(1, 2);
    expect(R.stars(s)).toBe(3);
  });

  it('WALKS IN FROM ANY EDGE', () => {
    for (const at of [[0.5, 0.5], [11.5, 0.5], [0.5, 11.5], [11.5, 11.5]]) {
      const s = fight(bare(), { grunt: 8 }, { at });
      expect(R.destruction(s), `stuck when deployed at ${at}`).toBeGreaterThan(0.9);
    }
  });

  it('WILL NOT LET YOU DROP TROOPS ON TOP OF THE VAULT', () => {
    // Edge-only deployment is the one rule that makes a layout mean anything.
    // Without it a player drops next to the loot and every wall in the game is
    // decoration.
    const s = R.startRaid(bare(), { grunt: 4 }, 1);
    expect(R.deploy(s, 'grunt', 6, 6).ok, 'deployed into the middle of the base').toBe(false);
    expect(R.deploy(s, 'grunt', 0.5, 6).ok).toBe(true);
    expect(R.deploy(s, 'grunt', 6, 11.5).ok).toBe(true);
  });

  it('WILL NOT DEPLOY WHAT YOU DID NOT BRING', () => {
    const s = R.startRaid(bare(), { grunt: 1 }, 1);
    expect(R.deploy(s, 'grunt', 0.5, 0.5).ok).toBe(true);
    expect(R.deploy(s, 'grunt', 0.5, 0.5).ok, 'deployed a troop out of thin air').toBe(false);
    expect(R.deploy(s, 'brute', 0.5, 0.5).ok).toBe(false);
  });
});

describe('walls, which is where a sim like this really goes wrong', () => {
  it('BREAKS INTO A FULLY ENCLOSED BASE rather than standing there forever', () => {
    // THE FREEZE. Treat walls as impassable and troops stop dead the moment
    // somebody rings their base — which is the first thing anybody builds. The
    // raid then runs its full two minutes doing nothing and looks like a
    // brilliantly defended base rather than a broken game.
    const s = fight(walledIn(), { grunt: 10 });
    expect(R.destruction(s), 'the troops never got in').toBeGreaterThan(0.5);
  });

  it('STILL FINDS A ROUTE INTO A SEALED BASE — the pathfinder, not the fallback', () => {
    // The case above passes even with walls made genuinely impassable, because
    // a troop with no route walks in a straight line and hits whatever it bumps
    // into. That fallback is deliberate — nothing should ever freeze — but it
    // means the case above proves the FALLBACK works, not the pathfinder.
    //
    // So this asks the pathfinder directly: from outside a fully sealed ring,
    // is there a route at all? Walls have to be expensive rather than solid, or
    // this is null and every enclosed base is navigated by accident.
    const sealed = walledIn(6);
    const state = R.startRaid(sealed, { grunt: 1 }, 1);
    const core = state.buildings.find(b => b.kind === 'core');
    expect(R.nextStep(state, { x: 0.5, y: 0.5 }, core),
      'the pathfinder sees no way into a sealed base').toBeTruthy();
  });

  it('WALKS THE LONG WAY ROUND rather than through, when going round is open', () => {
    // What WALL_COST is actually for, and the case that tells a real cost
    // search from a step count. A wall across the middle with the only gap at
    // the far end: routing by cost goes the long way and touches nothing;
    // routing by steps punches straight through the brick above the core,
    // because one wall is one step and the detour is a dozen.
    const walls = [];
    for (let x = 0; x <= 8; x++) walls.push({ type: 'wall', x, y: 5, level: 6 });
    const base = {
      layout: [{ type: 'outpost', x: 4, y: 7, level: 1 }, ...walls],
      vault: 0, vaultAt: null,
    };
    const s = fight(base, { grunt: 4 }, { at: [0.5, 0.5] });
    const shortcut = s.buildings.find(b => b.kind === 'wall' && b.x === 4 && b.y === 5);
    expect(shortcut.hp, 'they punched through instead of using the open end')
      .toBe(shortcut.maxHp);
    expect(R.destruction(s), 'they never got round at all').toBeGreaterThan(0.1);
  });

  it('MAKES A WALLED BASE GENUINELY HARDER THAN AN OPEN ONE', () => {
    // The other direction, and just as silent: walls that are walked straight
    // through render perfectly and cost the defender money for nothing.
    const openS = fight(bare(), { grunt: 6 });
    const walledS = fight(walledIn(6), { grunt: 6 });
    expect(R.destruction(walledS), 'walls changed nothing')
      .toBeLessThan(R.destruction(openS));
  });

  it('PREFERS A DOORWAY TO A WALL, when one exists', () => {
    // Walls are expensive to path through, not impossible — so an opening is
    // taken. A sim that always smashed through would make layout meaningless.
    //
    // MEASURED AS TIME TO REACH THE CORE, not as walls broken, and the first
    // attempt got that wrong in a way worth recording: counting broken walls
    // in a base that is nothing BUT walls and a core measures the cleanup
    // after the core has already fallen, which is identical either way. What
    // separates the two layouts is how long it takes to get in.
    const ring = walledIn(6).layout.filter(b => !(b.type === 'wall' && b.x === 5 && b.y === 3));
    const withDoor = { layout: ring, vault: 0, vaultAt: null };
    expect(timeToBreachCore(withDoor, { grunt: 6 }),
      'the door was no faster than the bricks')
      .toBeLessThan(timeToBreachCore(walledIn(6), { grunt: 6 }));
  });

  it('LETS A RAM THROUGH BRICKS FAR FASTER THAN A GRUNT', () => {
    // The Ram's whole reason to exist. If wallMult did nothing, the roster
    // would be four troops solving one problem.
    const wallHp = (s) => s.buildings.filter(b => b.kind === 'wall')
      .reduce((sum, b) => sum + b.hp, 0);
    const byGrunts = fight(walledIn(6), { grunt: 4 });
    const byRams = fight(walledIn(6), { ram: 2 });   // same housing space
    expect(wallHp(byRams), 'rams are no better at walls than grunts')
      .toBeLessThan(wallHp(byGrunts));
  });

  it('LETS AN ARCHER SHOOT OVER A WALL SHE CANNOT WALK THROUGH', () => {
    // Her range is longer than a wall is thick, so a compartment that stops a
    // Grunt should not stop her. Measured as damage dealt to the thing BEHIND
    // the wall, which is the only thing that proves it.
    const s = fight(walledIn(6), { archer: 6 });
    const core = s.buildings.find(b => b.kind === 'core');
    expect(core.hp, 'the archers never hit anything behind the wall')
      .toBeLessThan(core.maxHp);
  });
});

describe('defences, which have to actually stop somebody', () => {
  it('KILLS TROOPS — otherwise every raid is three stars', () => {
    const heavy = bare([
      { type: 'cannon', x: 3, y: 3, level: 6 },
      { type: 'cannon', x: 7, y: 3, level: 6 },
      { type: 'cannon', x: 3, y: 7, level: 6 },
      { type: 'cannon', x: 7, y: 7, level: 6 },
    ]);
    const s = fight(heavy, { grunt: 6 });
    expect(s.troops.some(t => t.hp <= 0), 'the defences never killed anything').toBe(true);
  });

  it('MAKES A BETTER BASE HARDER, which is the whole point of upgrading', () => {
    const at = (level) => bare([
      { type: 'cannon', x: 3, y: 3, level },
      { type: 'cannon', x: 7, y: 3, level },
      { type: 'cannon', x: 3, y: 7, level },
      { type: 'cannon', x: 7, y: 7, level },
    ]);
    const weak = fight(at(1), { grunt: 8 });
    const strong = fight(at(6), { grunt: 8 });
    expect(R.destruction(strong), 'upgrading the cannons changed nothing')
      .toBeLessThan(R.destruction(weak));
  });

  it('GIVES SPLASH A REASON TO EXIST — one shell, two casualties', () => {
    // Asked of a SINGLE TICK, because at the scale of a whole raid a mortar
    // kills plenty of grunts one at a time and "lots of them died" is true
    // whether splash works or not. The first version of this passed with splash
    // switched off entirely.
    //
    // Two troops standing on top of each other, one shell: if splash works,
    // both are hurt. If it does not, exactly one is — and the mortar is a
    // slower cannon with a bigger price tag.
    const base = bare([{ type: 'mortar', x: 5, y: 2, level: 6 }]);
    const s = R.startRaid(base, { grunt: 2 }, 1);
    R.deploy(s, 'grunt', 5.5, 0.5);
    R.deploy(s, 'grunt', 5.6, 0.5);
    for (let i = 0; i < 12 && s.troops.every(t => t.hp === t.maxHp); i++) R.step(s);
    const hurt = s.troops.filter(t => t.hp < t.maxHp).length;
    expect(hurt, 'the shell only ever hit the one it aimed at').toBe(2);
  });

  it('LEAVES A BRUTE GOING FOR THE GUNS, past everything else', () => {
    // The Brute's only job. A targeting bug here reads as "the brute is bad"
    // rather than as a bug.
    //
    // ASKED WHILE THE CANNON IS STILL STANDING. Once every defence is down a
    // Brute falls back to whatever is nearest, on purpose — one standing idle
    // because its favourite is gone looks broken — so "never touches a mine"
    // is false by design and the ORDER is what actually distinguishes
    // preference from proximity.
    const base = bare([
      { type: 'cannon', x: 8, y: 8, level: 4 },
      { type: 'mine', x: 1, y: 1, level: 1 },
    ]);
    // The mine is right where they land and the cannon is across the map, so
    // "nearest" and "preferred" disagree — exactly the case that tells them
    // apart.
    const s = R.startRaid(base, { brute: 2 }, 7);
    R.deploy(s, 'brute', 0.5, 0.5);
    R.deploy(s, 'brute', 1.1, 0.5);
    const cannon = s.buildings.find(b => b.type === 'cannon');
    const mine = s.buildings.find(b => b.type === 'mine');
    let sawCannonHit = false;
    for (let i = 0; i < 2000 && !s.over; i++) {
      R.step(s);
      if (cannon.hp < cannon.maxHp) { sawCannonHit = true; break; }
      expect(mine.hp, 'the brute stopped for a mine on its way to the guns')
        .toBe(mine.maxHp);
    }
    expect(sawCannonHit, 'the brute never reached the defences at all').toBe(true);
  });
});

describe('the same inputs give the same battle', () => {
  it('IS DETERMINISTIC — a seed pins the whole thing', () => {
    // Not tidiness. Every assertion in this file about a two-minute battle with
    // forty moving parts is worthless if the battle differs each run.
    const a = fight(walledIn(3), { grunt: 6, ram: 2 }, { seed: 42 });
    const b = fight(walledIn(3), { grunt: 6, ram: 2 }, { seed: 42 });
    expect(R.destruction(a)).toBe(R.destruction(b));
    expect(a.t).toBe(b.t);
  });

  it('ENDS, always — a raid that never finishes hangs the screen', () => {
    for (const army of [{ grunt: 1 }, { ram: 1 }, { brute: 1 }, { archer: 1 }]) {
      const s = fight(walledIn(6), army);
      expect(s.over, `${Object.keys(army)[0]} never ended the raid`).toBe(true);
      expect(s.t).toBeLessThanOrEqual(R.RAID_MS);
    }
  });

  it('ENDS EARLY WHEN THERE IS NOTHING LEFT TO KILL', () => {
    const s = fight(bare(), { grunt: 8 });
    expect(s.t, 'it ran the full clock against a flattened base').toBeLessThan(R.RAID_MS);
  });
});

describe('what a raid pays, which is the only thing that has to be safe', () => {
  const full = () => ({
    layout: [
      { type: 'outpost', x: 5, y: 5, level: 1 },
      { type: 'vault', x: 0, y: 0, level: 6 },
      { type: 'vault', x: 2, y: 0, level: 6 },
      { type: 'mine', x: 0, y: 10, level: 6 },
    ],
    vault: B.MAX_VAULT, vaultAt: Date.now(),
  });

  it('NEVER PAYS MORE THAN THE RULES CEILING, at any destruction', () => {
    // This sim is unverified and runs on the attacker's device. The money is
    // the only thing between it and a coin printer.
    for (const army of [{ grunt: 20 }, { grunt: 40 }, { brute: 8, ram: 6 }]) {
      const s = fight(full(), army);
      expect(R.lootFor(s, full()), `${JSON.stringify(army)}`)
        .toBeLessThanOrEqual(B.MAX_LOOT);
    }
  });

  it('PAYS NOTHING FOR A RAID ON AN EMPTY VAULT, however cleanly done', () => {
    // What stops one player being farmed all day for loot they have not
    // earned yet.
    const empty = { ...full(), vault: 0, vaultAt: Date.now() };
    const s = fight(empty, { grunt: 20 });
    expect(R.destruction(s)).toBeGreaterThan(0.5);
    expect(R.lootFor(s, empty)).toBe(0);
  });

  it('PAYS IN PROPORTION — a scrape is worth less than a flattening', () => {
    const scrape = R.startRaid(full(), { grunt: 1 }, 1);
    R.deploy(scrape, 'grunt', 0.5, 0.5);
    for (let i = 0; i < 40; i++) R.step(scrape);
    const whole = fight(full(), { grunt: 30 });
    expect(R.lootFor(scrape, full())).toBeLessThan(R.lootFor(whole, full()));
  });

  it('LEAVES THE DEFENDER HALF, even on a perfect raid', () => {
    const base = full();
    const s = fight(base, { grunt: 40 });
    expect(R.destruction(s)).toBeGreaterThan(0.99);
    expect(R.lootFor(s, base)).toBeLessThanOrEqual(Math.floor(B.vaultNow(base) * R.LOOT_SHARE));
  });

  it('WEIGHS DESTRUCTION BY HIT POINTS, not by counting buildings', () => {
    // A base is mostly walls. Counting buildings would let somebody flatten
    // thirty bricks, leave every defence and the Keep standing, and be told
    // they had won.
    const s = fight(walledIn(1), { ram: 8 });
    const wallsDown = s.buildings.filter(b => b.kind === 'wall' && b.hp <= 0).length;
    const core = s.buildings.find(b => b.kind === 'core');
    if (wallsDown > 10 && core.hp === core.maxHp) {
      expect(R.destruction(s), 'flattening only walls counted as most of the base')
        .toBeLessThan(0.75);
    }
  });
});

/**
 * UPGRADING TROOPS.
 *
 * What is checked is that a better army DOES BETTER — measured as destruction
 * against the same base, not as a stat on a card. A level that raised the
 * numbers on screen and never reached the sim is the exact failure the tiger's
 * gear walked into, where every stat went up and the kill rate did not move.
 *
 * And that it cannot raise a PAYOUT, which is why this needed no security work:
 * loot is treasury times destruction and destruction stops at all of it, so the
 * best army in the game takes what a lucky cheap one takes, just more reliably.
 */
describe('upgrading troops', () => {
  const guarded = () => bare([
    { type: 'cannon', x: 3, y: 3, level: 5 },
    { type: 'cannon', x: 7, y: 3, level: 5 },
    { type: 'mortar', x: 5, y: 7, level: 4 },
  ]);

  const fightAt = (base, army, levels) => {
    const s = R.startRaid(base, army, 7, levels);
    for (const id of R.TROOP_IDS) {
      for (let i = 0; i < (army[id] || 0); i++) {
        R.deploy(s, id, Math.min(B.GRID - 0.5, 0.5 + i * 0.6), 0.5);
      }
    }
    let n = 0;
    while (!s.over && n < 5000) { R.step(s); n++; }
    return s;
  };

  it('MAKES A LEVELLED ARMY FLATTEN MORE OF THE SAME BASE', () => {
    const army = { grunt: 6, ram: 2 };
    const weak = fightAt(guarded(), army, {});
    const strong = fightAt(guarded(), army, { grunt: 6, ram: 6 });
    expect(R.destruction(strong), 'upgrading the troops changed nothing')
      .toBeGreaterThan(R.destruction(weak));
  });

  it('REACHES THE SIM AT ALL — the level is on the troop, not just the card', () => {
    // The stat-that-does-nothing failure, asked directly: a deployed troop has
    // to carry the numbers its level says it has.
    const s = R.startRaid(bare(), { brute: 1 }, 1, { brute: 6 });
    R.deploy(s, 'brute', 0.5, 0.5);
    const t = s.troops[0];
    expect(t.hp).toBe(R.troopStats({ brute: 6 }, 'brute').hp);
    expect(t.dps).toBe(R.troopStats({ brute: 6 }, 'brute').dps);
    expect(t.hp, 'a level 6 brute is no tougher than a level 1')
      .toBeGreaterThan(R.TROOPS.brute.hp);
  });

  it('RAISES HEALTH AND DAMAGE TOGETHER', () => {
    // Damage alone is an army that evaporates to a Catapult; health alone is
    // one that survives to achieve nothing.
    for (const id of R.TROOP_IDS) {
      const one = R.troopStats({}, id);
      const six = R.troopStats({ [id]: 6 }, id);
      expect(six.hp, `${id} hp did not rise`).toBeGreaterThan(one.hp);
      expect(six.dps, `${id} damage did not rise`).toBeGreaterThan(one.dps);
    }
  });

  it('CANNOT RAISE WHAT A RAID PAYS, however good the army', () => {
    // The security answer in one case. Loot is treasury x destruction, and
    // destruction stops at all of it.
    const full = {
      layout: [
        { type: 'outpost', x: 5, y: 5, level: 1 },
        { type: 'vault', x: 0, y: 0, level: 6 },
        { type: 'vault', x: 2, y: 0, level: 6 },
      ],
      vault: B.MAX_VAULT, vaultAt: Date.now(),
    };
    const maxed = Object.fromEntries(R.TROOP_IDS.map(id => [id, R.TROOP_MAX_LEVEL]));
    const s = fightAt(full, { grunt: 40, brute: 10 }, maxed);
    expect(R.lootFor(s, full)).toBeLessThanOrEqual(B.MAX_LOOT);
  });

  it('PRICES EVERY LEVEL, and stops at the top', () => {
    for (const id of R.TROOP_IDS) {
      expect(R.troopUpgradeCost({}, id), `${id} level 2 is free`).toBeGreaterThan(0);
      expect(R.troopUpgradeCost({ [id]: R.TROOP_MAX_LEVEL }, id)).toBeNull();
      // Rising, or a later level would be a cheaper way to buy the same thing.
      for (let lvl = 1; lvl < R.TROOP_MAX_LEVEL; lvl++) {
        expect(R.troopUpgradeCost({ [id]: lvl + 1 }, id) ?? Infinity,
          `${id} gets cheaper at level ${lvl + 2}`)
          .toBeGreaterThan(R.troopUpgradeCost({ [id]: lvl }, id));
      }
    }
    expect(R.troopUpgradeCost({}, 'nope')).toBeNull();
  });

  it('CLAMPS A NONSENSE LEVEL rather than indexing off the end of a table', () => {
    for (const bad of [0, -3, 99, null, undefined, 'six']) {
      const st = R.troopStats({ grunt: bad }, 'grunt');
      expect(st.hp, `level ${bad}`).toBeGreaterThan(0);
      expect(Number.isFinite(st.dps)).toBe(true);
    }
  });
});

describe('the army you are allowed to bring', () => {
  it('GROWS WITH THE CAMP, which is now its own upgrade', () => {
    // It used to hang off the Keep. That made one upgrade improve both halves
    // of the game, which sounded elegant and played badly — the Keep is the
    // first thing anybody upgrades anyway, so the offensive half had no
    // decisions in it at all.
    expect(R.armySpace({ camp: 6 })).toBeGreaterThan(R.armySpace({ camp: 1 }));
    expect(R.armySpace({}), 'a base with no camp field is not level 1')
      .toBe(R.ARMY_SPACE[0]);
    for (let i = 1; i < R.ARMY_SPACE.length; i++) {
      expect(R.ARMY_SPACE[i]).toBeGreaterThan(R.ARMY_SPACE[i - 1]);
    }
  });

  it('DOES NOT GROW WITH THE KEEP ANY MORE', () => {
    // The inverted half of the move. Leaving the old wiring in place beside
    // the new one would double-count, and nothing on screen would show it.
    const keep = (level) => ({ camp: 2, layout: [{ type: 'outpost', x: 5, y: 5, level }] });
    expect(R.armySpace(keep(6))).toBe(R.armySpace(keep(1)));
  });

  it('SAYS WHY AN ARMY IS TOO BIG, and by how much', () => {
    const base = { layout: [{ type: 'outpost', x: 5, y: 5, level: 1 }] };
    expect(R.armyBlockedReason(base, {})).toMatch(/pick some/i);
    expect(R.armyBlockedReason(base, { grunt: 100 })).toMatch(/over your camp/i);
    expect(R.armyBlockedReason(base, { grunt: 4 })).toBeNull();
  });

  it('PRICES EVERY TROOP, so none is free', () => {
    for (const [id, t] of Object.entries(R.TROOPS)) {
      expect(t.housing, `${id} costs nothing to bring`).toBeGreaterThan(0);
      expect(t.hp).toBeGreaterThan(0);
      expect(t.dps).toBeGreaterThan(0);
      expect(t.desc.length).toBeGreaterThan(0);
    }
  });
});
