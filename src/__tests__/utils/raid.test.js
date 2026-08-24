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
import * as R from '../../utils/warfare/raid';
import * as B from '../../utils/warfare/base';

/** The far edge of the board. Written as a constant rather than as 11.5 in
 *  twenty places, which is what broke every one of them when the board grew
 *  from twelve to fourteen — a deploy that lands in the middle is refused, so
 *  the army never arrives and the case reads as a balance failure. */
const EDGE = B.GRID - 0.5;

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
    for (const at of [[0.5, 0.5], [EDGE, 0.5], [0.5, EDGE], [EDGE, EDGE]]) {
      const s = fight(bare(), { grunt: 8 }, { at });
      expect(R.destruction(s), `stuck when deployed at ${at}`).toBeGreaterThan(0.9);
    }
  });

  it('WILL NOT LET YOU DROP TROOPS ON TOP OF THE VAULT', () => {
    // The clearance is what makes a layout mean anything. Without it a player
    // drops next to the loot and every wall in the game is decoration.
    const s = R.startRaid(bare(), { grunt: 4 }, 1);
    expect(R.deploy(s, 'grunt', 6, 6).ok, 'deployed into the middle of the base').toBe(false);
    expect(R.deploy(s, 'grunt', 0.5, 6).ok).toBe(true);
    expect(R.deploy(s, 'grunt', 6, EDGE).ok).toBe(true);
  });

  it('WILL NOT DEPLOY WHAT YOU DID NOT BRING', () => {
    const s = R.startRaid(bare(), { grunt: 1 }, 1);
    expect(R.deploy(s, 'grunt', 0.5, 0.5).ok).toBe(true);
    expect(R.deploy(s, 'grunt', 0.5, 0.5).ok, 'deployed a troop out of thin air').toBe(false);
    expect(R.deploy(s, 'brute', 0.5, 0.5).ok).toBe(false);
  });
});

/**
 * WHERE YOU MAY STAND.
 *
 * Deployment used to be the outermost band of the board and nothing else, on a
 * fourteen-by-fourteen field holding bases that fit in a third of it. The rule
 * is a clearance now — a block off anything standing — and these are the four
 * things that have to stay true of it: the open field opens up, the base does
 * not, the rim never closes, and a hidden trap neither refuses a tap nor gets
 * drawn by refusing one.
 */
describe('where troops are allowed to land', () => {
  // The Headquarters is 2x2 at (5,5), so it covers 5 and 6 on both axes. Cell
  // 4 and cell 7 touch it; cell 3 and cell 8 are the first with a block of
  // daylight in between.
  const hq = () => R.startRaid(bare(), { grunt: 400 }, 1);

  it('LETS YOU STAND IN THE OPEN FIELD, NOT JUST ON THE RIM', () => {
    // The whole request. Cell 3 is five cells in from every edge — under the
    // old rule this was refused, and there was nothing there.
    const s = hq();
    expect(R.deploy(s, 'grunt', 3.5, 3.5).ok, 'refused open ground').toBe(true);
    expect(R.deploy(s, 'grunt', 8.5, 8.5).ok, 'refused open ground').toBe(true);
    expect(R.deploy(s, 'grunt', 3.5, 10.5).ok, 'refused open ground').toBe(true);
  });

  it('KEEPS A BLOCK CLEAR OF THE BUILDING ITSELF', () => {
    // The cells that touch it, on all four sides and on a corner. If any of
    // these opens up, the clearance is not a clearance and troops can be
    // handed to the Headquarters at arm's length.
    const s = hq();
    for (const [x, y] of [[4.5, 5.5], [7.5, 5.5], [5.5, 4.5], [5.5, 7.5], [4.5, 4.5], [7.5, 7.5]]) {
      expect(R.deploy(s, 'grunt', x, y).ok, `landed touching the base at ${x},${y}`).toBe(false);
    }
    // And the far side of that ring is fine, which is what makes the two lines
    // above a boundary rather than a blanket refusal.
    expect(R.deploy(s, 'grunt', 3.5, 5.5).ok).toBe(true);
    expect(R.deploy(s, 'grunt', 8.5, 5.5).ok).toBe(true);
  });

  it('MEASURES THE CLEARANCE SQUARE, SO A CORNER IS NO DIFFERENT FROM A SIDE', () => {
    // Straight-line distance would make the diagonal of that ring further away
    // than the flat of it — 1.41 against 1 — and open the corners while the
    // sides stayed shut. Nobody could read that off a board.
    const s = hq();
    expect(R.deploy(s, 'grunt', 4.5, 4.5).ok, 'a corner cell was treated as further off').toBe(false);
    expect(R.deploy(s, 'grunt', 3.5, 3.5).ok).toBe(true);
  });

  it('STILL TAKES THE RIM WHATEVER IS BUILT THERE', () => {
    // A base built wall to wall leaves no cell a block clear of anything. If
    // the rim ever stopped being legal, that raid could not be started at all
    // — the army would have nowhere to land and the raid is lost on the clock.
    // A ring one cell in from the rim, compartmented every third row — 74 of
    // the 90 bricks the catalogue allows, so none of it is dropped on the way
    // in. Nothing inside it is a block clear of a brick, and there is no
    // ground outside it that is not the rim.
    const packed = [];
    for (let i = 1; i <= 12; i++) {
      packed.push({ type: 'wall', x: i, y: 1, level: 1 });
      packed.push({ type: 'wall', x: i, y: 12, level: 1 });
    }
    for (let i = 2; i <= 11; i++) {
      packed.push({ type: 'wall', x: 1, y: i, level: 1 });
      packed.push({ type: 'wall', x: 12, y: i, level: 1 });
      for (const y of [4, 7, 10]) packed.push({ type: 'wall', x: i, y, level: 1 });
    }
    const s = R.startRaid({ layout: packed, vault: 0, vaultAt: null }, { grunt: 300 }, 1);
    expect(s.buildings, 'the fixture lost bricks to the catalogue cap').toHaveLength(packed.length);
    // Nowhere off the rim at all — which is the situation the rim exists for.
    const inland = [];
    for (let x = 1; x < B.GRID - 1; x++) {
      for (let y = 1; y < B.GRID - 1; y++) {
        if (R.canDeployAt(s.buildings, x + 0.5, y + 0.5)) inland.push(`${x},${y}`);
      }
    }
    expect(inland, 'the fixture left clear ground, so it proves nothing').toEqual([]);
    expect(R.deploy(s, 'grunt', 7.5, 6.5).ok).toBe(false);
    // But the rim takes them, so there is always a raid to fight.
    expect(R.deploy(s, 'grunt', 0.5, 7).ok, 'a packed base could not be raided at all').toBe(true);
    expect(R.deploy(s, 'grunt', EDGE, 7).ok).toBe(true);
    expect(R.deploy(s, 'grunt', 7, 0.5).ok).toBe(true);
    expect(R.deploy(s, 'grunt', 7, EDGE).ok).toBe(true);
  });

  it('LETS A TRAP BE STOOD ON, SO IT NEVER REFUSES A TAP IT CANNOT EXPLAIN', () => {
    // A trap is hidden from the raider. A trap that held troops off would be
    // refusing taps for a reason the player cannot see — and the refused
    // ground would BE the drawing of the trap. Ignoring them leaves the board
    // looking exactly as it would if the trap were not there.
    const trap = { type: 'spikePit', x: 2, y: 2, level: 1 };
    expect(B.BUILDINGS[trap.type]?.once, 'the fixture is not a trap').toBe(true);
    const s = R.startRaid(bare([trap]), { grunt: 4 }, 1);
    expect(R.deploy(s, 'grunt', 2.5, 2.5).ok, 'a hidden trap refused a tap').toBe(true);
    expect(R.deploy(s, 'grunt', 1.5, 2.5).ok).toBe(true);
  });

  it('OPENS THE GROUND BACK UP AS BUILDINGS COME DOWN', () => {
    // Rubble is not in the way. This also keeps the drawing honest: the screen
    // shades whatever blocksDeploy says, off the same live sim buildings, so a
    // flattened base cannot leave a shadow you are still refused.
    const s = hq();
    expect(R.deploy(s, 'grunt', 4.5, 5.5).ok).toBe(false);
    s.buildings.find(b => b.kind === 'core').hp = 0;
    expect(R.deploy(s, 'grunt', 4.5, 5.5).ok, 'rubble was still holding troops off').toBe(true);
  });

  it('agrees with the predicate the screen shades the board with', () => {
    // Two implementations of one rule is how a board comes to show ground you
    // are then refused. There is one, and this is the assertion that says so.
    const s = hq();
    for (let x = 0; x < B.GRID; x++) {
      for (let y = 0; y < B.GRID; y++) {
        const drawn = R.canDeployAt(s.buildings, x + 0.5, y + 0.5);
        const took = R.deploy(s, 'grunt', x + 0.5, y + 0.5).ok;
        expect(took, `the board and the sim disagree at ${x},${y}`).toBe(drawn);
      }
    }
  });
});

/**
 * ── WHICH WAY A TOWER IS POINTING ───────────────────────────────────────────
 *
 * THE REPORT: "can we make it so the bolt tower moves the point and it is like
 * shooting at the enemy? So it isn't just in one place the entire time."
 *
 * The bearing is set HERE rather than worked out by the screen, for the same
 * reason a troop's `hitting` and `face` are: a renderer deriving it would be a
 * second copy of the targeting rules, and it would have only the beams to work
 * from — a beam lives a quarter of a second, so between shots every tower
 * would snap back to due east and the whole thing would read as a twitch.
 */
describe('a defence turning to face what it shoots', () => {
  /**
   * ONE TOWER ON AN EMPTY BOARD, and nothing else — no Headquarters, so the
   * only thing a troop can walk at is the tower itself. That is what makes the
   * bearing predictable: a troop dropped on the west edge approaches from the
   * west and stays there, so "which way is it pointing" has an answer a test
   * can state without recomputing the angle the code just computed.
   */
  const alone = (type, level = 5) => ({
    layout: [{ type, x: 9, y: 9, level }], vault: 0, vaultAt: null,
  });

  /** Wind on until it fires, and hand back the tower. */
  const shootFrom = (at, type = 'cannon') => {
    const s = R.startRaid(alone(type), { grunt: 1 }, 1);
    expect(R.deploy(s, 'grunt', at[0], at[1]).ok, 'the fixture dropped its troop nowhere').toBe(true);
    const b = s.buildings.find(x => x.type === type);
    expect(b, 'the fixture tower is not on the board').toBeTruthy();
    for (let i = 0; i < 600 && b.aim === 0 && !s.over; i++) R.step(s);
    return { s, b };
  };

  it('POINTS AT WHOEVER IT IS SHOOTING, not east for ever', () => {
    // The Bolt Tower is the one that was reported. Coming at it from the west,
    // it should be pointing west — under the old sprite every tower on the
    // board faced due east for the whole raid.
    const { b } = shootFrom([0.5, 10]);
    expect(b.aim, 'the tower never turned at all').not.toBe(0);
    expect(Math.abs(b.aim), 'it was not pointing at the troop').toBeGreaterThan(150);
  });

  it('MEASURES IT CLOCKWISE FROM EAST, on a board whose y grows DOWNWARD', () => {
    // Get this sign backwards and every tower aims at the mirror image of the
    // fight — which looks entirely plausible, because towers still move.
    expect(shootFrom([10, EDGE]).b.aim, 'a troop below the tower did not read as below')
      .toBeGreaterThan(0);
    expect(shootFrom([10, 0.5]).b.aim, 'a troop above the tower did not read as above')
      .toBeLessThan(0);
    // And east really is zero, which is what the sprites are drawn along.
    expect(Math.abs(shootFrom([EDGE, 10]).b.aim)).toBeLessThan(30);
  });

  it('HOLDS ITS BEARING once there is nothing left to shoot', () => {
    // A tower left pointing where it last fired is what a tower does. Swinging
    // back to a default the moment a troop falls is a twitch, not a gun.
    //
    // A GNAT SWARM IS ON THE BOARD THE WHOLE TIME, and it is the entire point
    // of the fixture. The first version of this killed every troop and wound
    // on — which ENDS THE RAID, so step() returned early, the defence loop
    // never ran and nothing could have cleared the bearing whatever the code
    // said. It passed with the fix deliberately broken. A flier keeps the raid
    // alive while giving a ground-only Bolt Tower nothing it may shoot at,
    // which is the state this is actually about.
    const s = R.startRaid(alone('cannon'), { grunt: 1, swarmling: 1 }, 1);
    expect(B.BUILDINGS.cannon.targets, 'the Bolt Tower can hit the flier now').toBe('ground');
    R.deploy(s, 'grunt', 0.5, 10);
    R.deploy(s, 'swarmling', EDGE, 0.5);
    const b = s.buildings.find(x => x.type === 'cannon');
    for (let i = 0; i < 600 && b.aim === 0 && !s.over; i++) R.step(s);
    const held = b.aim;
    expect(held, 'the fixture never fired, so this proves nothing').not.toBe(0);

    for (const t of s.troops) { if (t.type === 'grunt') t.hp = 0; }
    for (let i = 0; i < 40; i++) R.step(s);
    expect(s.over, 'the raid ended, so the defences never got a tick to clear it').toBe(false);
    expect(b.aim, 'it swung back to a default when its target died').toBe(held);
  });

  it('starts flat, so a base at rest looks like a base at rest', () => {
    // The editor draws from the same sprites. Every tower pointing somewhere
    // different on a screen where nothing is happening reads as a fort
    // mid-fight, which is a lie about a base nobody has attacked.
    const s = R.startRaid(alone('cannon'), { grunt: 1 }, 1);
    expect(s.buildings.every(b => b.aim === 0),
      'a base nobody has attacked is already pointing somewhere').toBe(true);
  });

  it('does not give a bearing to something that has no direction', () => {
    // A Bog Vent hits everything in range at once. There is nobody it is
    // pointing at, and no barrel to point — see the split in BuildingArt. A
    // number here would be a fact about nothing, and the sprite would be told
    // to aim while drawn as a hole in the ground.
    const vent = B.BUILD_MENU.find(t => B.BUILDINGS[t].aura);
    expect(vent, 'no aura defence in the catalogue to test with').toBeTruthy();
    const s = R.startRaid(alone(vent), { grunt: 4 }, 1);
    for (let i = 0; i < 4; i++) R.deploy(s, 'grunt', 0.5, 9.5 + i * 0.4);
    for (let i = 0; i < 600 && !s.over; i++) R.step(s);
    const b = s.buildings.find(x => x.type === vent);
    // It really did fire — otherwise this passes by the vent doing nothing.
    expect(b.hp < b.maxHp || s.troops.some(t => t.hp < t.maxHp),
      'the vent never got into a fight at all').toBe(true);
    expect(b.aim, 'an aura defence was given a direction it does not have').toBe(0);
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
    // MEASURED AT THE MOMENT THEY REACH THE CORE, not at the end of the raid.
    // Running to the end contaminated this: once the Headquarters is down the
    // only thing left standing is walls, so the troops correctly fall back to
    // chewing them — and the shortcut wall ends the raid at zero having been
    // untouched for the whole of the part this case is about.
    const s = R.startRaid(base, { grunt: 4 }, 7);
    for (let i = 0; i < 4; i++) R.deploy(s, 'grunt', 0.5 + i * 0.6, 0.5);
    const core = s.buildings.find(b => b.kind === 'core');
    const shortcut = s.buildings.find(b => b.kind === 'wall' && b.x === 4 && b.y === 5);
    let ticks = 0;
    while (!s.over && core.hp === core.maxHp && ticks < 5000) { R.step(s); ticks++; }
    expect(core.hp, 'they never reached the core at all').toBeLessThan(core.maxHp);
    expect(shortcut.hp, 'they punched through instead of using the open end')
      .toBe(shortcut.maxHp);
  });

  it('MAKES A WALLED BASE GENUINELY HARDER THAN AN OPEN ONE', () => {
    // The other direction, and just as silent: walls that are walked straight
    // through render perfectly and cost the defender money for nothing.
    //
    // MEASURED AS TIME TO REACH THE CORE. This case used to compare
    // destruction, and it passed for a reason that had nothing to do with
    // walls working: unbroken walls were counted in the percentage, so a
    // walled base scored lower whether or not the walls had slowed anybody
    // down. The moment walls stopped counting — which is the correct way to
    // score a raid, see 'what destruction actually counts' — both bases came
    // out at 100% and the case failed, having never once tested its own name.
    expect(timeToBreachCore(walledIn(3), { grunt: 6 }),
      'a wall ring did not cost the raider a single second')
      .toBeGreaterThan(timeToBreachCore(bare(), { grunt: 6 }));
  });

  it('MAKES THE WALL LADDER WORTH CLIMBING', () => {
    // Upgrading walls has to buy time, or the levels are a bigger number on a
    // card. Level 1 bricks are a formality; level 6 bricks cost a level 1 army
    // a third of the whole raid before it has touched anything that matters.
    //
    // NOT "they never get through" — they do, in about 41 seconds, because six
    // Footsoldiers gang up on the one wall in their way. That was this case's
    // first draft and it was simply wrong about the game.
    const cheap = timeToBreachCore(walledIn(1), { grunt: 6 });
    const maxed = timeToBreachCore(walledIn(B.MAX_LEVEL), { grunt: 6 });
    expect(maxed, 'maxed walls bought no time over level 1 ones')
      .toBeGreaterThan(cheap * 3);
    expect(maxed, 'a maxed ring barely delayed anybody')
      .toBeGreaterThan(R.RAID_MS / 3);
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
    // thirty bricks, leave every defence and the Headquarters standing, and be told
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
      const top = R.troopStats({ [id]: R.TROOP_MAX_LEVEL }, id);
      expect(top.hp, `${id} hp did not rise`).toBeGreaterThan(one.hp);
      // The Shell Mender is the exception and has to be named as one: it does
      // no damage at all by design, and heals instead. A blanket "every troop
      // deals more damage" would either fail here or force a fake number onto
      // a troop whose whole identity is not having one.
      if (R.TROOPS[id].heals) {
        expect(top.heals, `${id} heals no harder`).toBeGreaterThan(one.heals);
        expect(top.dps, `${id} is supposed to deal no damage`).toBe(0);
        continue;
      }
      expect(top.dps, `${id} damage did not rise`).toBeGreaterThan(one.dps);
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
    // It used to hang off the Headquarters. That made one upgrade improve both halves
    // of the game, which sounded elegant and played badly — the Headquarters is the
    // first thing anybody upgrades anyway, so the offensive half had no
    // decisions in it at all.
    expect(R.armySpace({ camp: 6 })).toBeGreaterThan(R.armySpace({ camp: 1 }));
    expect(R.armySpace({}), 'a base with no camp field is not level 1')
      .toBe(R.ARMY_SPACE[0]);
    for (let i = 1; i < R.ARMY_SPACE.length; i++) {
      expect(R.ARMY_SPACE[i]).toBeGreaterThan(R.ARMY_SPACE[i - 1]);
    }
  });

  it('DOES NOT GROW WITH THE HEADQUARTERS ANY MORE', () => {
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
      // A healer deals no damage on purpose; everything else must.
      if (t.heals) expect(t.heals).toBeGreaterThan(0);
      else expect(t.dps, `${id} does nothing`).toBeGreaterThan(0);
      expect(t.desc.length).toBeGreaterThan(0);
    }
  });
});

/**
 * A MAXED BASE, and a maxed army, and the question the whole upgrade ladder
 * finally answers: can the best army in the game beat the best base in the
 * game?
 *
 * IT COULD NOT, and the reason was not strategy — it was arithmetic nobody had
 * ever put side by side. Across their six levels, buildings gain about 5.2x
 * their hit points and defences about 6.1x their damage, while troops gained
 * 3.1x. The two ladders had different slopes, so every level either side
 * bought made the defender stronger relative to the raider, and at the top a
 * perfect raid with a perfect army finished at 47% and no stars. No amount of
 * playing well closes a structural gap of two.
 *
 * These cases exist so that never quietly comes back.
 */
/**
 * THE BEST BASE THE GAME ALLOWS, packed onto the board from the real limits.
 *
 * BUILT FROM HQ_LIMITS RATHER THAN LISTED BY HAND, which is not tidiness. A
 * hand-written maxed base is a copy of the catalogue that nothing checks, and
 * it goes stale the instant a defence is added — which is exactly what this
 * fixture did: it listed four building types, and by the time there were
 * twenty it was quietly testing a maxed army against a base with three kinds
 * of tower in it, and a hundred and fifty Footsoldiers walked through it.
 *
 * Packed greedily, biggest first, with a wall ring last. It will not fit
 * everything a Headquarters 15 allows — that is deliberate, and the note on
 * GRID explains why — so the fixture reports what it managed and the case
 * below asserts that is a real base rather than a half-empty board.
 */
const maxedBase = () => {
  const layout = [];
  const taken = new Set();
  const fits = (type, x, y) => {
    const size = B.BUILDINGS[type].size;
    if (x < 0 || y < 0 || x + size > B.GRID || y + size > B.GRID) return false;
    return B.cellsOf({ type, x, y }).every(c => !taken.has(c));
  };
  const put = (type, x, y) => {
    layout.push({ type, x, y, level: B.maxLevelOf(type) });
    for (const c of B.cellsOf({ type, x, y })) taken.add(c);
  };
  // Ring 1 is kept clear for the wall ring; the interior is filled first and
  // the outer ring takes the overflow.
  //
  // THE FIRST DRAFT SCANNED ONLY THE INTERIOR and it placed ZERO of ten
  // building types — the 2x2 towers filled the band before any 1x1 was
  // reached, so the "maxed base" had no traps, no Spike Traps, no Crossbow
  // Nests and almost no air cover. Every flying troop in the game duly "beat a
  // maxed base", and the balance conclusion drawn from it was worthless. A
  // fixture that silently builds something other than what it claims is worse
  // than no fixture, because every case downstream still passes.
  const RING = 1;
  const place = (type, want) => {
    let done = 0;
    const onRing = (x, y) => {
      const size = B.BUILDINGS[type].size;
      for (let dx = 0; dx < size; dx++) {
        for (let dy = 0; dy < size; dy++) {
          if (x + dx === RING || y + dy === RING) return true;
          if (x + dx === B.GRID - 1 - RING || y + dy === B.GRID - 1 - RING) return true;
        }
      }
      return false;
    };
    for (const band of [[2, B.GRID - 3], [0, B.GRID - 1]]) {
      for (let y = band[0]; y <= band[1] && done < want; y++) {
        for (let x = band[0]; x <= band[1] && done < want; x++) {
          if (onRing(x, y) || !fits(type, x, y)) continue;
          put(type, x, y);
          done += 1;
        }
      }
    }
    return done;
  };

  put('outpost', 6, 6);
  const byType = Object.entries(B.HQ_LIMITS)
    .filter(([type]) => type !== 'outpost' && type !== 'wall')
    .sort((a, c) => B.BUILDINGS[c[0]].size - B.BUILDINGS[a[0]].size);
  for (const [type, row] of byType) place(type, row[B.MAX_LEVEL - 1]);

  // The ring, which is what anybody who has upgraded this far builds.
  // The ring first, then the allowance is spent on inner compartments — which
  // is what somebody with ninety walls actually builds, and what makes the
  // limit worth raising. Ringing the board only uses forty-four of them, so a
  // fixture that stopped there would have quietly tested the OLD wall count
  // however high the limit went.
  let walls = 0;
  const want = B.HQ_LIMITS.wall[B.MAX_LEVEL - 1];
  const wall = (x, y) => {
    if (walls >= want || !fits('wall', x, y)) return;
    put('wall', x, y);
    walls += 1;
  };
  for (let i = 1; i < B.GRID - 1; i++) {
    for (const [x, y] of [[i, 1], [i, B.GRID - 2], [1, i], [B.GRID - 2, i]]) wall(x, y);
  }
  for (let y = 2; y <= B.GRID - 3 && walls < want; y++) {
    for (let x = 2; x <= B.GRID - 3 && walls < want; x++) wall(x, y);
  }
  return { layout, vault: B.MAX_VAULT, vaultAt: Date.now() };
};

const MAX_LEVELS = Object.fromEntries(R.TROOP_IDS.map(id => [id, R.TROOP_MAX_LEVEL]));

/** Play a raid from a script of [second, troop, x, y] — what a player does. */
function playOut(base, army, script, levels = MAX_LEVELS) {
  const s = R.startRaid(base, army, 7, levels);
  const queue = [...script].sort((a, b) => a[0] - b[0]);
  let i = 0;
  let ticks = 0;
  while (!s.over && ticks < 5000) {
    while (i < queue.length && queue[i][0] * 1000 <= s.t) {
      const [, id, x, y] = queue[i];
      R.deploy(s, id, x, y);
      i++;
    }
    R.step(s);
    ticks++;
  }
  return s;
}

/**
 * THE ARMY THAT TAKES A MAXED BASE, and it is a composition rather than an
 * order: Rams to open the wall, Stone Shells to be shot at, Shell Menders
 * behind them, and then the range — Reef Witches for the towers, Tide Callers
 * and Whirl Guards for everything in the compartment.
 */
const WINNING_ARMY = { ram: 8, golem: 4, healer: 2, witch: 6, wizard: 10, archer: 10, valkyrie: 5 };

/** Concentrated on one flank, Rams a beat ahead to open the lane. */
const flankScript = () => {
  const script = [];
  const at = (t, id, n, x0) => {
    for (let i = 0; i < n; i++) script.push([t + i * 0.1, id, x0 + i * 0.25, EDGE]);
  };
  at(0, 'ram', 8, 5);
  at(2, 'golem', 4, 5.5); at(2.5, 'healer', 2, 5.5);
  at(3, 'witch', 6, 5); at(3.5, 'wizard', 10, 4.5);
  at(4, 'valkyrie', 5, 5.5); at(4.5, 'archer', 10, 4.5);
  return script;
};

describe('a maxed army against a maxed base', () => {
  it('IS A LEGAL ARMY IN THE FIRST PLACE — 42 space, no more', () => {
    // Everything below is worthless if the winning army could not actually be
    // brought. This is the one that stops the rest of this block quietly
    // testing a raid nobody can launch.
    const maxedCamp = { camp: B.CAMP_MAX };
    expect(R.armyCost(WINNING_ARMY)).toBeLessThanOrEqual(R.armySpace(maxedCamp));
    expect(R.armyBlockedReason(maxedCamp, WINNING_ARMY)).toBeNull();
    // And every troop in it is one a maxed Headquarters has actually unlocked.
    for (const id of Object.keys(WINNING_ARMY)) {
      expect(R.troopUnlocked({ layout: [{ type: 'outpost', x: 0, y: 0, level: B.MAX_LEVEL }] }, id),
        `${id} is in the winning army and is not unlocked at the top`).toBe(true);
    }
  });

  it('WINS OUTRIGHT WITH THE RIGHT STRATEGY — three stars, all of it', () => {
    const s = playOut(maxedBase(), WINNING_ARMY, flankScript());
    expect(R.destruction(s), 'a maxed army could not flatten a maxed base')
      .toBeGreaterThanOrEqual(0.999);
    expect(R.stars(s)).toBe(3);
  });

  it('DOES NOT WIN ON ONE TROOP, whichever one you pick', () => {
    // The inverted half, and the reason the case above is worth anything. If
    // any single-troop army also three-starred, "the right strategy" would
    // mean nothing and the roster would be decoration.
    //
    // Each one fails for its own reason, which is the roster working: brutes
    // will not break a wall, rams will not touch a building, archers and
    // grunts die to what is behind the wall.
    // SWEPT ACROSS SEVERAL DEPLOYMENTS, not played one way, and that is the
    // whole strength of this case. The first draft spread each troop evenly
    // along one edge and staggered the drops, concluded that no single troop
    // wins, and was WRONG: eight Shellbreakers clustered on one flank three
    // starred the same base. The case passed anyway, because it had picked the
    // one deployment that happens to fail. A conclusion of "you cannot win
    // this way" has to survive somebody trying properly.
    const space = R.armySpace({ camp: B.CAMP_MAX });
    const patterns = {
      'spread along an edge': (id, n) =>
        Array.from({ length: n }, (_, i) =>
          [i * 0.2, id, 1 + ((B.GRID - 2) * i) / Math.max(1, n - 1), EDGE]),
      'spread, all at once': (id, n) =>
        Array.from({ length: n }, (_, i) =>
          [0, id, 1 + ((B.GRID - 2) * i) / Math.max(1, n - 1), EDGE]),
      'clustered on one flank': (id, n) =>
        Array.from({ length: n }, (_, i) => [0, id, 5 + i * 0.2, EDGE]),
      'clustered and staggered': (id, n) =>
        Array.from({ length: n }, (_, i) => [i * 0.5, id, 5 + i * 0.2, EDGE]),
      'into a corner': (id, n) =>
        Array.from({ length: n }, (_, i) => [i * 0.3, id, 0.5, EDGE - i * 0.2]),
    };
    for (const id of R.TROOP_IDS) {
      const n = Math.floor(space / R.TROOPS[id].housing);
      for (const [how, build] of Object.entries(patterns)) {
        const s = playOut(maxedBase(), { [id]: n }, build(id, n));
        expect(R.stars(s), `${n} maxed ${id}s alone, ${how}, took a maxed base`)
          .toBeLessThan(3);
      }
    }
    // AN EXPLICIT BUDGET, because this is twenty troops by five deployments by
    // a two-minute raid each and vitest's default is five seconds. A sweep
    // that only fails on the clock tells nobody anything about the balance it
    // exists to check.
  }, 60000);

  it('NEEDS A MIXED ARMY, not the best single troop in bulk', () => {
    // WHAT THE DISCRIMINATOR IS, AND WHAT IT STOPPED BEING.
    //
    // At six levels and forty-two camp space the thing that separated a good
    // raid from a bad one was the ORDER of deployment: the same army trickled
    // in achieved half what it did sent in properly. That case lived here and
    // it was true.
    //
    // It is not true at fifteen levels and a hundred and fifty space, and
    // rather than keep a test that says so, here is what replaced it. With
    // forty-five troops on the field no base can focus them anywhere, so
    // concentrating and scattering both work — measured, and scattering is
    // marginally the faster of the two. What still decides a raid is
    // COMPOSITION. The strongest troop in the game, at a full camp of nothing
    // else, does not finish a maxed base; a balanced army does.
    const space = R.armySpace({ camp: B.CAMP_MAX });
    const mixed = playOut(maxedBase(), WINNING_ARMY, flankScript());
    let bestSolo = 0;
    for (const id of R.TROOP_IDS) {
      const n = Math.floor(space / R.TROOPS[id].housing);
      const script = Array.from({ length: n }, (_, i) =>
        [0, id, 1 + ((B.GRID - 2) * i) / Math.max(1, n - 1), EDGE]);
      bestSolo = Math.max(bestSolo, R.destruction(playOut(maxedBase(), { [id]: n }, script)));
    }
    expect(R.destruction(mixed), 'a balanced army did no better than one troop')
      .toBeGreaterThan(bestSolo);
  }, 60000);

  it('KEEPS THE TROOP LADDER IN THE SAME WORLD AS THE BUILDING ONE', () => {
    // A SANITY CHECK, NOT A BALANCE PROOF, and the demotion is the point.
    //
    // This case used to assert parity between the troop multiplier and the
    // steeper of the two defensive ladders, and that arithmetic was right when
    // both sides had one dial. It is wrong now. Offence grew a second way —
    // camp space climbs from 12 to 150 — and defence grew a third — a
    // Headquarters 15 allows fifty-three defences where a Headquarters 1
    // allows three. Multiply those out and the proxy says offence is more than
    // twice behind, while the sim says a maxed army wins comfortably. A guard
    // that disagrees with the thing it is guarding is worse than no guard.
    //
    // So the real check is the direct one, three cases above: a maxed army
    // takes a maxed base, and no single troop does. Those measure the game
    // rather than a model of it, and they fail for a building re-tune exactly
    // as this used to. What is left here is the typo net — `ladder(1, 4)`
    // instead of `ladder(1, 40)` would sail past a balance test that only
    // looks at one end.
    const defence = Math.max(
      ...['cannon', 'mortar', 'tesla'].map(
        id => B.BUILDINGS[id].dps[B.MAX_LEVEL - 1] / B.BUILDINGS[id].dps[0]));
    const troops = R.TROOP_MULT[R.TROOP_MAX_LEVEL - 1] / R.TROOP_MULT[0];
    expect(troops, 'the troop ladder is an order of magnitude off the defensive one')
      .toBeGreaterThan(defence / 4);
    expect(troops).toBeLessThan(defence * 4);
  });
});

describe('what destruction actually counts', () => {
  it('DOES NOT COUNT WALLS', () => {
    // Forty maxed walls are 152,000 hit points against 30,300 for every real
    // building in a maxed base put together. Counting them made "destruction"
    // a measure of masonry: twenty-one Rams eating a wall ring while every
    // defence and the Headquarters stood scored higher than a raid that levelled the
    // base but walked around the bricks.
    const base = maxedBase();
    const s = R.startRaid(base, {}, 1, MAX_LEVELS);
    for (const b of s.buildings) if (b.kind === 'wall') b.hp = 0;
    expect(R.destruction(s), 'flattening every wall counted as destruction')
      .toBe(0);
    expect(R.stars(s), 'a wall-only raid was given a star').toBe(0);
  });

  it('COUNTS EVERY BUILDING THAT IS NOT A WALL', () => {
    const base = maxedBase();
    const s = R.startRaid(base, {}, 1, MAX_LEVELS);
    for (const b of s.buildings) if (b.kind !== 'wall') b.hp = 0;
    expect(R.destruction(s)).toBe(1);
    expect(R.stars(s)).toBe(3);
  });

});

describe('which troops you have at all', () => {
  const at = (level) => ({ layout: [{ type: 'outpost', x: 5, y: 5, level }] });

  it('GIVES A NEW PLAYER A CHOICE, not a single troop', () => {
    // The roster was ungated for a reason worth keeping: a raid fought with one
    // troop teaches nothing about a game whose whole point is which troops you
    // bring. Two is where that argument stops applying — bodies against a wall,
    // or damage that goes over it, is already a decision.
    const first = R.unlockedTroops(at(1));
    expect(first.length, 'a new player has nothing to choose between')
      .toBeGreaterThanOrEqual(2);
  });

  it('OPENS THE WHOLE ROSTER BY THE TOP, and not at the start', () => {
    expect(R.unlockedTroops(at(B.MAX_LEVEL))).toEqual(R.TROOP_IDS);
    expect(R.unlockedTroops(at(1)).length, 'every troop was available on day one')
      .toBeLessThan(R.TROOP_IDS.length);
  });

  it('UNLOCKS THE TWO TROOPS THAT CHANGE HOW A RAID IS PLAYED', () => {
    // Not an arbitrary pick. The Ram is the only way through a wall and the
    // Shellbreaker is the only thing that soaks a defence, so these two are
    // what turn a raid from "send everything" into a plan — see the maxed
    // army cases above, which need both.
    for (const id of ['ram', 'brute']) {
      expect(R.troopUnlocked(at(1), id), `${id} was available immediately`).toBe(false);
      expect(R.troopUnlocked(at(B.MAX_LEVEL), id)).toBe(true);
    }
  });

  it('CAPS A TROOP LEVEL AT THE HEADQUARTERS LEVEL', () => {
    expect(R.troopUpgradeBlockedReason(at(1), {}, 'grunt')).toMatch(/Headquarters 1/);
    expect(R.troopUpgradeBlockedReason(at(2), {}, 'grunt')).toBeNull();
    expect(R.troopUpgradeBlockedReason(at(2), { grunt: 2 }, 'grunt')).toMatch(/Headquarters 2/);
    expect(R.troopUpgradeBlockedReason(at(B.MAX_LEVEL), { grunt: R.TROOP_MAX_LEVEL }, 'grunt'))
      .toBe('Fully upgraded');
  });

  it('SAYS WHICH LEVEL A LOCKED TROOP NEEDS, rather than just refusing', () => {
    // "You cannot do that" sends a player nowhere. The number sends them to the
    // Headquarters, which is the whole design.
    const why = R.troopUpgradeBlockedReason(at(1), {}, 'brute');
    expect(why).toMatch(new RegExp(`Headquarters ${R.TROOP_UNLOCK.brute}`));
    expect(R.troopUpgradeBlockedReason(at(1), {}, 'nope')).toBeTruthy();
  });

  it('UNLOCKS EVERY TROOP AT A LEVEL THAT EXISTS', () => {
    for (const id of R.TROOP_IDS) {
      const lvl = R.TROOP_UNLOCK[id];
      expect(lvl, `${id} has no unlock level`).toBeGreaterThanOrEqual(1);
      expect(lvl, `${id} unlocks past the top of the game`).toBeLessThanOrEqual(B.MAX_LEVEL);
    }
  });

  it('STILL LETS A MAXED PLAYER BRING THE WINNING ARMY', () => {
    // The join between this gate and the balance work above: the army that
    // takes a maxed base has to be an army a maxed player actually has.
    const maxed = at(B.MAX_LEVEL);
    for (const id of ['ram', 'brute', 'archer']) {
      expect(R.troopUnlocked(maxed, id), `${id} is not available at the top`).toBe(true);
    }
  });
});

/**
 * THE MECHANICS THE TWENTY-AND-TWENTY EXPANSION ADDED.
 *
 * Every one of these is a flag on a table. A flag that the sim quietly ignores
 * is the worst kind of bug in this game: the catalogue promises a Sky Piercer
 * that only hits fliers and a Frost Post that halves your speed, the rules page
 * repeats the promise, the building costs two million coins — and it behaves
 * exactly like a Bolt Tower. Nothing errors and nothing looks wrong.
 *
 * So each case sets up the smallest situation where the flag is the ONLY thing
 * that can explain the outcome.
 */
describe('the flags actually do something', () => {
  const only = (type, x, y, level = B.MAX_LEVEL) => {
    const base = {
      layout: [{ type: 'outpost', x: 10, y: 10, level: 1 }, { type, x, y, level }],
      vault: 0, vaultAt: null,
    };
    // THE FIXTURE GUARD, and it is here because the first draft did not have
    // it. The Headquarters sat at (7,7) and a 2x2 defence at (6,6) overlapped
    // it, so layoutOf silently dropped the defence and the case measured a
    // board with nothing on it but a Headquarters — "the Catapult did not
    // fire" was true, and had nothing to do with the Catapult.
    expect(B.layoutOf(base), `a ${type} at ${x},${y} was dropped as an overlap`)
      .toHaveLength(2);
    return base;
  };
  /** Run n ticks with one troop dropped at the given spot. */
  const runOne = (base, troopId, x, y, ticks, levels = {}) => {
    const s = R.startRaid(base, { [troopId]: 1 }, 1, levels);
    R.deploy(s, troopId, x, y);
    for (let i = 0; i < ticks && !s.over; i++) R.step(s);
    return s;
  };

  it('LETS A FLIER OVER A WALL RING THAT STOPS A WALKER', () => {
    // The single biggest addition, and the reason half the roster exists.
    const walls = [];
    for (let x = 4; x <= 9; x++) { walls.push({ type: 'wall', x, y: 4, level: B.MAX_LEVEL }); walls.push({ type: 'wall', x, y: 9, level: B.MAX_LEVEL }); }
    for (let y = 5; y <= 8; y++) { walls.push({ type: 'wall', x: 4, y, level: B.MAX_LEVEL }); walls.push({ type: 'wall', x: 9, y, level: B.MAX_LEVEL }); }
    const sealed = { layout: [{ type: 'outpost', x: 6, y: 6, level: 1 }, ...walls], vault: 0, vaultAt: null };
    const maxed = Object.fromEntries(R.TROOP_IDS.map(id => [id, R.TROOP_MAX_LEVEL]));

    const flier = runOne(sealed, 'hawk', 0.5, 0.5, 400, maxed);
    const walker = runOne(sealed, 'grunt', 0.5, 0.5, 400, maxed);
    const core = (s) => s.buildings.find(b => b.kind === 'core');
    expect(core(flier).hp, 'the flier was stopped by a wall').toBeLessThan(core(flier).maxHp);
    expect(core(walker).hp, 'the walker strolled through a sealed ring')
      .toBe(core(walker).maxHp);
  });

  it('LETS A TUNNELER UNDER ONE TOO, without making it a flier', () => {
    // Two different things that both ignore walls, and the difference is what
    // can shoot at them. A Tunneler counted as flying would be shot down by a
    // Sky Piercer, which is the opposite of what it is for.
    expect(R.canShoot(B.BUILDINGS.flak, { type: 'miner' }),
      'an air defence could see a troop that is underground').toBe(false);
    expect(R.canShoot(B.BUILDINGS.cannon, { type: 'miner' })).toBe(true);
    expect(R.canShoot(B.BUILDINGS.flak, { type: 'hawk' })).toBe(true);
    expect(R.canShoot(B.BUILDINGS.cannon, { type: 'hawk' }),
      'a ground-only defence shot a flier').toBe(false);
  });

  it('LEAVES A GROUND-ONLY BASE HELPLESS AGAINST FLIERS, and the reverse', () => {
    // Measured through the sim rather than off the table, because canShoot
    // being right and never being called is the same bug.
    const maxed = Object.fromEntries(R.TROOP_IDS.map(id => [id, R.TROOP_MAX_LEVEL]));
    const groundOnly = only('cannon', 6, 4);
    const airOnly = only('flak', 6, 4);
    const hawkVsGround = runOne(groundOnly, 'hawk', 0.5, 0.5, 200, maxed);
    const gruntVsAir = runOne(airOnly, 'grunt', 0.5, 0.5, 200, maxed);
    expect(hawkVsGround.troops[0].hp, 'a ground-only tower shot a flier')
      .toBe(hawkVsGround.troops[0].maxHp);
    expect(gruntVsAir.troops[0].hp, 'an air-only tower shot a walker')
      .toBe(gruntVsAir.troops[0].maxHp);
  });

  it('GIVES A CATAPULT A BLIND SPOT WORTH WALKING INTO', () => {
    // minRange, and without it a Catapult is a Bolt Tower that also outranges
    // everything — which is what it was before the expansion added the flag.
    const base = only('mortar', 4, 4);
    const d = B.BUILDINGS.mortar;
    expect(d.minRange, 'the Catapult lost its blind spot').toBeGreaterThan(0);
    // Standing well inside the blind spot: untouched. Standing outside it but
    // inside the range: shot.
    // Deployed on the edge — the one place a troop may land — and then moved
    // into position, because the point here is the blind spot, not the walk.
    const close = R.startRaid(base, { grunt: 1 }, 1);
    R.deploy(close, 'grunt', 6.5, 0.5);
    const far = R.startRaid(base, { grunt: 1 }, 1);
    R.deploy(far, 'grunt', 6.5, 0.5);
    for (let i = 0; i < 40; i++) {
      // Pinned in place so this measures the blind spot and not walking. The
      // Catapult's centre is (5,5): one troop stands on top of it, the other
      // three and a half cells out.
      close.troops[0].x = 5.5; close.troops[0].y = 5.5;
      far.troops[0].x = 5; far.troops[0].y = 1.5;
      R.step(close); R.step(far);
    }
    expect(close.troops[0].hp, 'the Catapult hit something under its nose')
      .toBe(close.troops[0].maxHp);
    expect(far.troops[0].hp, 'the Catapult did not fire at all')
      .toBeLessThan(far.troops[0].maxHp);
  });

  it('SPENDS A TRAP ONCE AND LEAVES IT STANDING', () => {
    // Both halves. A trap that keeps firing is a tower; a trap that vanishes
    // when it goes off hands the raider free destruction for setting it off.
    const base = only('spikePit', 6, 6);
    const s = R.startRaid(base, { grunt: 2 }, 1);
    R.deploy(s, 'grunt', 6.5, 0.5);
    R.deploy(s, 'grunt', 5.5, 0.5);
    const trap = s.buildings.find(b => b.type === 'spikePit');
    for (let i = 0; i < 300 && !s.over; i++) R.step(s);
    expect(trap.spent, 'the trap never fired').toBe(true);
    expect(trap.hp, 'a spent trap destroyed itself').toBe(trap.maxHp);
  });

  it('SLOWS WHAT WALKS PAST A FROST POST', () => {
    // MEASURED ON A BATTERING RAM, which only ever wants walls, so the Frost
    // Post is not a target it stops to hit. The first draft used a Footsoldier
    // and it simply attacked the Frost Post it was standing next to — it
    // travelled zero cells in both runs and the case failed for a reason that
    // had nothing to do with slowing.
    const withFrost = {
      layout: [
        { type: 'outpost', x: 11, y: 11, level: 1 },
        { type: 'wall', x: 6, y: 11, level: 1 },
        { type: 'frost', x: 5, y: 5, level: B.MAX_LEVEL },
      ], vault: 0, vaultAt: null,
    };
    const without = {
      layout: [
        { type: 'outpost', x: 11, y: 11, level: 1 },
        { type: 'wall', x: 6, y: 11, level: 1 },
      ], vault: 0, vaultAt: null,
    };
    const walk = (base) => {
      const s = R.startRaid(base, { ram: 1 }, 1);
      R.deploy(s, 'ram', 6.5, 0.5);
      s.troops[0].x = 6.5; s.troops[0].y = 5.0;
      const from = s.troops[0].y;
      for (let i = 0; i < 10; i++) R.step(s);
      return s.troops[0].y - from;
    };
    const slowed = walk(withFrost);
    const normal = walk(without);
    expect(normal, 'nobody moved at all — this measures nothing').toBeGreaterThan(0);
    expect(slowed, 'the Frost Post did not slow anybody').toBeLessThan(normal * 0.8);
    expect(slowed, 'it froze somebody to a complete stop').toBeGreaterThan(0);
    // And the field itself, so a slow that stops working outside its range
    // does not hide behind a troop that happened to be walking anyway.
    const s = R.startRaid(withFrost, { ram: 1 }, 1);
    R.deploy(s, 'ram', 6.5, 0.5);
    expect(R.slowFactorAt(s, { x: 5.5, y: 5.5, type: 'ram' }),
      'standing on the Frost Post was not slowed').toBeLessThan(1);
    expect(R.slowFactorAt(s, { x: 13.5, y: 13.5, type: 'ram' }),
      'the whole board was slowed').toBe(1);
  });

  it('KEEPS A SHELL MENDER HEALING AND NOT FIGHTING', () => {
    const base = { layout: [{ type: 'outpost', x: 7, y: 7, level: 1 }], vault: 0, vaultAt: null };
    const s = R.startRaid(base, { healer: 1, grunt: 1 }, 1);
    R.deploy(s, 'grunt', 0.5, 0.5);
    R.deploy(s, 'healer', 0.5, 0.5);
    const hurt = s.troops[0];
    hurt.hp = Math.round(hurt.maxHp / 2);
    const before = hurt.hp;
    for (let i = 0; i < 20; i++) R.step(s);
    expect(hurt.hp, 'the Shell Mender healed nobody').toBeGreaterThan(before);
    expect(hurt.hp, 'it healed past full').toBeLessThanOrEqual(hurt.maxHp);
    const core = s.buildings.find(b => b.kind === 'core');
    const solo = R.startRaid(base, { healer: 1 }, 1);
    R.deploy(solo, 'healer', 0.5, 0.5);
    for (let i = 0; i < 600 && !solo.over; i++) R.step(solo);
    expect(R.destruction(solo), 'a Shell Mender damaged a building').toBe(0);
    expect(core).toBeTruthy();
  });

  it('SETS A SAPPER OFF WHEN IT DIES', () => {
    // It does almost nothing alive. If the blast does not land, the troop is a
    // worse Footsoldier that costs the same.
    const walls = [{ type: 'wall', x: 6, y: 5, level: 1 }];
    const base = { layout: [{ type: 'outpost', x: 7, y: 7, level: 1 }, ...walls], vault: 0, vaultAt: null };
    const s = R.startRaid(base, { sapper: 1 }, 1);
    R.deploy(s, 'sapper', 6.5, 0.5);
    const wall = s.buildings.find(b => b.kind === 'wall');
    // Walk it to the wall, then kill it there.
    for (let i = 0; i < 60; i++) R.step(s);
    s.troops[0].x = 6.5; s.troops[0].y = 5.5;
    const before = wall.hp;
    s.troops[0].hp = 0;
    R.step(s);
    expect(wall.hp, 'the Sapper died without going off').toBeLessThan(before);
  });

  it('ARCS A CHAIN COIL TO MORE THAN ONE TROOP', () => {
    const base = only('coilTower', 6, 5);
    const s = R.startRaid(base, { grunt: 3 }, 1);
    for (let i = 0; i < 3; i++) R.deploy(s, 'grunt', 6 + i * 0.3, 0.5);
    for (const t of s.troops) { t.x = 6 + s.troops.indexOf(t) * 0.3; t.y = 5.6; }
    for (let i = 0; i < 4; i++) {
      for (const t of s.troops) t.y = 5.6;
      R.step(s);
    }
    const hurt = s.troops.filter(t => t.hp < t.maxHp).length;
    expect(hurt, 'the Chain Coil only ever hit one troop').toBeGreaterThan(1);
  });

  it('HITS EVERYTHING IN RANGE WITH A BOG VENT', () => {
    const base = only('poison', 6, 5);
    const s = R.startRaid(base, { grunt: 4 }, 1);
    for (let i = 0; i < 4; i++) R.deploy(s, 'grunt', 5.5 + i * 0.4, 0.5);
    for (let i = 0; i < 4; i++) {
      s.troops.forEach((t, k) => { t.x = 5.5 + k * 0.4; t.y = 5.6; });
      R.step(s);
    }
    expect(s.troops.every(t => t.hp < t.maxHp),
      'the Bog Vent picked a mark instead of hitting the crowd').toBe(true);
  });

  it('SPLASHES A TIDE CALLER ONTO THE NEIGHBOURS', () => {
    // MEASURED WHILE EVERYTHING IS STILL STANDING, and the first draft was
    // not. It ran the raid out and counted damaged buildings, which a
    // single-target troop also racks up — it kills one, moves to the next, and
    // ends with three dented buildings and no splash involved. Turning splash
    // off entirely left that case passing.
    //
    // So: mines tough enough to survive the window, a handful of swings, and
    // the question asked while the target is still alive.
    const base = {
      layout: [
        { type: 'outpost', x: 11, y: 11, level: 1 },
        { type: 'mine', x: 6, y: 6, level: B.MAX_LEVEL },
        { type: 'mine', x: 6, y: 7, level: B.MAX_LEVEL },
        { type: 'mine', x: 7, y: 6, level: B.MAX_LEVEL },
      ],
      vault: 0, vaultAt: null,
    };
    expect(B.layoutOf(base), 'the fixture lost a building').toHaveLength(4);
    const s = R.startRaid(base, { wizard: 1 }, 1);
    R.deploy(s, 'wizard', 6.5, 0.5);
    let ticks = 0;
    const mines = () => s.buildings.filter(b => b.kind === 'mine');
    while (ticks < 900 && mines().every(b => b.hp === b.maxHp)) { R.step(s); ticks++; }
    // A few more swings, but stop before anything actually falls over.
    for (let i = 0; i < 12 && mines().every(b => b.hp > 0); i++) R.step(s);
    expect(mines().every(b => b.hp > 0), 'a mine died — the window was too long')
      .toBe(true);
    expect(mines().filter(b => b.hp < b.maxHp).length,
      'the Tide Caller hit one building and left its neighbours alone')
      .toBeGreaterThan(1);
  });
});

/**
 * WHAT IS SHOOTING WHAT, which the sim has to record before a screen can draw
 * it.
 *
 * The most-asked question about this game was "what is attacking my troops",
 * and it was fair: damage was applied silently, so a raid looked like troops
 * walking into a base and evaporating for no visible reason. Every number was
 * right and none of them were on screen.
 *
 * The failure mode to guard against is not an exception. It is a shot list
 * that is always empty, or that points at the wrong thing, or that grows
 * without bound — a battle that gets slower the longer it runs.
 */
describe('the shot log the screen draws from', () => {
  const oneTower = (type) => ({
    layout: [
      { type: 'outpost', x: 11, y: 11, level: 1 },
      { type, x: 5, y: 5, level: B.MAX_LEVEL },
    ],
    vault: 0, vaultAt: null,
  });

  /** Walk a troop in and run until the tower has fired at least once. */
  const untilShot = (base, troopId, ticks = 400) => {
    const s = R.startRaid(base, { [troopId]: 4 }, 1);
    for (let i = 0; i < 4; i++) R.deploy(s, troopId, 5 + i * 0.3, 0.5);
    for (let i = 0; i < ticks && !s.over && !s.shots.length; i++) R.step(s);
    return s;
  };

  it('RECORDS A SHOT AT ALL, from the tower to what it hit', () => {
    const s = untilShot(oneTower('cannon'), 'grunt');
    expect(s.shots.length, 'the tower fired and told nobody').toBeGreaterThan(0);
    const shot = s.shots[0];
    const tower = s.buildings.find(b => b.type === 'cannon');
    expect(shot.fromId, 'the shot does not say what fired it').toBe(tower.id);
    // Aimed from the tower's centre at something on the board.
    expect(shot.x1).toBeCloseTo(tower.x + 1, 5);
    expect(shot.y1).toBeCloseTo(tower.y + 1, 5);
    expect(shot.x2).toBeGreaterThan(0);
    expect(shot.kind, 'the shot does not say what kind of tower fired it')
      .toBe(B.BUILDINGS.cannon.targets);
  });

  it('POINTS AT A TROOP THAT WAS ACTUALLY HURT', () => {
    // A beam is a claim about cause. One that lands somewhere nothing was hit
    // is a prettier version of the confusion this exists to remove.
    const s = untilShot(oneTower('cannon'), 'grunt');
    const shot = s.shots[0];
    const near = s.troops.filter(t =>
      Math.hypot(t.x - shot.x2, t.y - shot.y2) < 1.5);
    expect(near.length, 'the beam points at empty ground').toBeGreaterThan(0);
    expect(s.troops.some(t => t.hp < t.maxHp), 'nothing was actually hurt').toBe(true);
  });

  it('STAMPS THE TROOP THAT WAS HIT, so the screen can flash it', () => {
    const s = untilShot(oneTower('cannon'), 'grunt');
    const hit = s.troops.find(t => t.hp < t.maxHp);
    expect(hit, 'nothing was hit').toBeTruthy();
    expect(hit.hitAt, 'a hit troop carries no stamp').toBe(s.t);
  });

  it('DROPS OLD SHOTS RATHER THAN KEEPING EVERY ONE', () => {
    // A twelve-hundred-tick raid with forty towers firing twice a second is
    // tens of thousands of shots. An array that only grows is a phone that
    // gets slower the longer the battle runs, which nobody would report as a
    // bug — they would report the game as janky.
    const s = untilShot(oneTower('cannon'), 'grunt');
    let peak = 0;
    for (let i = 0; i < 600 && !s.over; i++) {
      R.step(s);
      peak = Math.max(peak, s.shots.length);
      for (const shot of s.shots) {
        expect(s.t - shot.at, 'a shot outlived its window').toBeLessThan(R.SHOT_MS);
      }
    }
    expect(peak, 'no shots were ever recorded — this proves nothing')
      .toBeGreaterThan(0);
    expect(s.shots.length, 'the shot log grew without bound').toBeLessThan(40);
  });

  it('MARKS A SPLASH SHOT AS ONE, with the radius it covers', () => {
    const s = untilShot(oneTower('mortar'), 'grunt', 900);
    expect(s.shots.length, 'the Catapult never fired').toBeGreaterThan(0);
    expect(s.shots[0].splash, 'a splash shot is drawn as a single beam')
      .toBe(B.BUILDINGS.mortar.splash);
  });

  it('DRAWS A CHAIN AS A CHAIN, arc to arc rather than three beams', () => {
    // LINKED END TO END, and checking that is the whole case. The first draft
    // only asserted that an arc did not start at the tower — which is still
    // true if every arc starts at the first troop, i.e. if it is a fan and not
    // a chain. Breaking the link left it passing.
    const s = untilShot(oneTower('coilTower'), 'grunt', 900);
    expect(s.shots.length, 'the Chain Coil never fired').toBeGreaterThan(0);
    const tick = s.shots[0].at;
    const volley = s.shots.filter(x => x.at === tick);
    const arcs = volley.filter(x => x.chain);
    expect(arcs.length, 'no arc was drawn at all').toBeGreaterThan(1);
    // The first arc starts where the tower's beam landed...
    const beam = volley.find(x => !x.chain);
    expect(beam, 'the chain has no opening shot').toBeTruthy();
    expect(Math.hypot(arcs[0].x1 - beam.x2, arcs[0].y1 - beam.y2),
      'the first arc does not start where the shot landed').toBeLessThan(0.01);
    // ...and each one after it starts where the last one ended.
    for (let i = 1; i < arcs.length; i++) {
      expect(Math.hypot(arcs[i].x1 - arcs[i - 1].x2, arcs[i].y1 - arcs[i - 1].y2),
        `arc ${i} does not start where arc ${i - 1} ended — that is a fan, not a chain`)
        .toBeLessThan(0.01);
    }
  });

  it('DRAWS AN AURA AS ONE RING, carrying the radius it covers', () => {
    // A BEAM PER TROOP WAS THE FIRST DRAFT and it looked like a bug: fifteen
    // lines from one vent merged into a solid blob that hid the troops it was
    // hitting, which is worse than the silence this whole feature replaced.
    // One ring says the true thing — everything inside this is being hurt —
    // and the troops flash on their own.
    const s = untilShot(oneTower('poison'), 'grunt', 900);
    expect(s.shots.length, 'the Bog Vent never fired').toBeGreaterThan(0);
    const tick = s.shots[0].at;
    const volley = s.shots.filter(x => x.at === tick);
    expect(volley.length, 'the aura was drawn as more than one thing').toBe(1);
    expect(volley[0].aura, 'the ring carries no radius')
      .toBe(B.BUILDINGS.poison.range[B.MAX_LEVEL - 1]);
    // And it still hurt more than one troop, or the ring is a lie.
    expect(s.troops.filter(t => t.hp < t.maxHp).length,
      'the Bog Vent only hurt one troop').toBeGreaterThan(1);
  });

  it('KEEPS THE BATTLE IDENTICAL — the log observes, it does not decide', () => {
    // The one thing that would make this change dangerous rather than useful:
    // if recording a shot could alter what the shot did.
    const a = fight(walledIn(3), { grunt: 6, ram: 2 }, { seed: 42 });
    const b = fight(walledIn(3), { grunt: 6, ram: 2 }, { seed: 42 });
    expect(R.destruction(a)).toBe(R.destruction(b));
    expect(a.t).toBe(b.t);
    expect(a.troops.map(t => Math.round(t.hp)))
      .toEqual(b.troops.map(t => Math.round(t.hp)));
  });
});

describe('a raid that has already won', () => {
  /** A base with a little worth taking and a lot of brickwork around it. */
  const wallHeavy = () => {
    const layout = [{ type: 'outpost', x: 6, y: 6, level: 1 },
      { type: 'mine', x: 6, y: 8, level: 1 }];
    for (let i = 2; i <= B.GRID - 3; i++) {
      layout.push({ type: 'wall', x: i, y: 2, level: B.MAX_LEVEL });
      layout.push({ type: 'wall', x: i, y: B.GRID - 3, level: B.MAX_LEVEL });
      layout.push({ type: 'wall', x: 2, y: i, level: B.MAX_LEVEL });
      layout.push({ type: 'wall', x: B.GRID - 3, y: i, level: B.MAX_LEVEL });
    }
    return { layout, vault: 0, vaultAt: null };
  };

  it('STOPS THE MOMENT THERE IS NOTHING LEFT WORTH HITTING', () => {
    // The waste this removes. Walls do not count toward destruction — that has
    // been true since they stopped being the scoreboard — but the END
    // condition still asked whether ANY building stood, walls included. So a
    // raid that had flattened every real building at forty seconds ran the
    // other eighty while the troops chewed sixty bricks worth nothing. The
    // player had already won and was watching a demolition.
    const s = R.startRaid(wallHeavy(), { hawk: 12 }, 7,
      Object.fromEntries(R.TROOP_IDS.map(id => [id, R.TROOP_MAX_LEVEL])));
    // Fliers, so the walls are not in the way and this measures the ending
    // rather than the breaking-in.
    for (let i = 0; i < 12; i++) R.deploy(s, 'hawk', 1 + i * 0.4, 0.5);
    let ticks = 0;
    while (!s.over && ticks < 5000) { R.step(s); ticks++; }

    expect(R.destruction(s), 'the army did not finish the job').toBe(1);
    expect(s.t, 'the raid ran on after everything worth hitting was down')
      .toBeLessThan(R.RAID_MS);
    expect(s.buildings.some(b => b.kind === 'wall' && b.hp > 0),
      'it demolished the walls anyway').toBe(true);
  });

  it('LEAVES WALLS STANDING AT A HUNDRED PER CENT', () => {
    // Stated on its own because it is the promise: a wall never has to come
    // down for the score, only to get past.
    const s = R.startRaid(wallHeavy(), { hawk: 12 }, 7,
      Object.fromEntries(R.TROOP_IDS.map(id => [id, R.TROOP_MAX_LEVEL])));
    for (let i = 0; i < 12; i++) R.deploy(s, 'hawk', 1 + i * 0.4, 0.5);
    let ticks = 0;
    while (!s.over && ticks < 5000) { R.step(s); ticks++; }
    const standing = s.buildings.filter(b => b.kind === 'wall' && b.hp > 0).length;
    const total = s.buildings.filter(b => b.kind === 'wall').length;
    expect(R.stars(s)).toBe(3);
    expect(standing, 'every wall had to come down for three stars')
      .toBeGreaterThan(total / 2);
  });

  it('GIVES A TROOP NOTHING TO HIT WHEN ONLY WALLS ARE LEFT', () => {
    // The targeting half. pickTarget used to fall back to `standing`, which
    // includes walls, so the whole army turned on the brickwork.
    const s = R.startRaid(wallHeavy(), { grunt: 1 }, 1);
    R.deploy(s, 'grunt', 0.5, 0.5);
    for (const b of s.buildings) if (b.kind !== 'wall') b.hp = 0;
    expect(R.pickTarget(s.troops[0], s.buildings),
      'a troop went looking for a wall to knock down').toBeNull();
  });

  it('STILL SENDS A RAM AT A WALL, which is its entire job', () => {
    // The inverted half, and it matters: "never target a wall" would break the
    // one troop whose whole purpose is targeting walls.
    const s = R.startRaid(wallHeavy(), { ram: 1 }, 1);
    R.deploy(s, 'ram', 0.5, 0.5);
    expect(R.pickTarget(s.troops[0], s.buildings)?.kind,
      'the Battering Ram stopped wanting walls').toBe('wall');
  });

  it('STILL BREAKS A WALL THAT IS IN THE WAY', () => {
    // And the other inverted half: not targeting walls must not mean walking
    // through them. A sealed ring still has to come down for anyone on foot.
    const s = R.startRaid(walledIn(1), { grunt: 8 }, 1);
    for (let i = 0; i < 8; i++) R.deploy(s, 'grunt', 0.5 + i * 0.5, 0.5);
    let ticks = 0;
    while (!s.over && ticks < 5000) { R.step(s); ticks++; }
    expect(s.buildings.some(b => b.kind === 'wall' && b.hp <= 0),
      'nobody broke into a sealed base').toBe(true);
    expect(R.destruction(s), 'they never reached the core').toBe(1);
  });
});

describe('the random this game is seeded from', () => {
  it('SPREADS ON ITS FIRST DRAW, from consecutive seeds', () => {
    // THE BUG THIS EXISTS FOR, and it is invisible without counting.
    //
    // A raw xorshift fed a small number returns a small number first. Seeds 0
    // through 299 all produced a first draw under a third, so anything
    // choosing between three options on its first call chose the first option
    // three hundred times out of three hundred — generated raids picked the
    // same difficulty every single day, and the case asserting "never the
    // hardest first" passed for entirely the wrong reason.
    //
    // Consecutive seeds are the normal case here, not an edge one: a day's
    // three bases are seeded day+0, day+7919, day+15838, and a live raid is
    // seeded from a clock.
    for (const step of [1, 7, 7919, 104729]) {
      const buckets = [0, 0, 0, 0];
      for (let seed = 0; seed < 400; seed++) {
        buckets[Math.floor(R.makeRng(seed * step)() * 4)] += 1;
      }
      for (let i = 0; i < 4; i++) {
        expect(buckets[i], `seeds stepping by ${step} never land in quarter ${i}: ${buckets}`)
          .toBeGreaterThan(50);
      }
    }
  });

  it('IS STILL DETERMINISTIC — the same seed gives the same sequence', () => {
    // The whole game leans on this: a replay is the same battle run again.
    const a = Array.from({ length: 8 }, (() => { const r = R.makeRng(1234); return () => r(); })());
    const b = Array.from({ length: 8 }, (() => { const r = R.makeRng(1234); return () => r(); })());
    expect(b).toEqual(a);
    expect(new Set(a).size, 'the generator is stuck on one value').toBeGreaterThan(1);
  });
});

/**
 * PLAYING A SCRIPT BACK ON THE CLOCK IT WAS RECORDED ON.
 *
 * deployDue is the whole of what makes a battle watchable twice, and it is four
 * lines with one subtlety that is invisible by inspection: script times are in
 * SECONDS while the sim runs in whole 100ms ticks, so a troop dropped at 3050ms
 * is stored as 3.05 — and 3.05 * 1000 is 3050.0000000000005 in binary floating
 * point, which is NOT <= 3050.
 *
 * Without the rounding every deploy landing on an odd tick replays exactly one
 * tick late. That is a fifth of a second per troop, it never throws, it never
 * looks wrong on screen, and it is a replay of a slightly different battle.
 */
describe('replaying a deployment script', () => {
  const base = { layout: [{ type: 'outpost', x: 6, y: 6, level: 2 }] };
  const at = (t) => ({ ...R.startRaid(base, { grunt: 3 }, 1, {}), t });

  it('DEPLOYS ON THE EXACT TICK IT WAS RECORDED ON, odd tenths included', () => {
    // 3.05 seconds is the case the naive comparison gets wrong.
    const script = [[3.05, 'grunt', 0, 6]];
    const early = at(3000);
    expect(R.deployDue(early, script, 0), 'it deployed before its time').toBe(0);
    expect(early.troops).toHaveLength(0);

    const due = at(3050);
    expect(R.deployDue(due, script, 0), 'it missed the tick it was recorded on').toBe(1);
    expect(due.troops).toHaveLength(1);
  });

  it('holds for every tick in a raid, not just the one that was picked', () => {
    // The property. Any tick, recorded and played back, has to come due on
    // itself — the fixture above only proves one number.
    for (let ms = 0; ms <= R.RAID_MS; ms += R.TICK_MS) {
      const s = { ...R.startRaid(base, { grunt: 1 }, 1, {}), t: ms };
      const entry = R.scriptEntry({ t: ms }, 'grunt', 0, 6);
      expect(R.deployDue(s, [entry], 0), `${ms}ms did not come due on itself`).toBe(1);
    }
  });

  it('takes everything already due, in order, and stops', () => {
    const script = [[0.1, 'grunt', 0, 6], [0.2, 'grunt', 0, 7], [9, 'grunt', 0, 8]];
    const s = at(500);
    expect(R.deployDue(s, script, 0)).toBe(2);
    expect(s.troops).toHaveLength(2);
    // The cursor is carried, not rescanned — a second call at the same instant
    // must not land the same troops again.
    expect(R.deployDue(s, script, 2)).toBe(2);
    expect(s.troops).toHaveLength(2);
  });

  it('RECORDS THE INSTANT THE TROOP LANDED, and the value is checked absolutely', () => {
    // Pinned to a literal on purpose. A round trip cannot catch this on its
    // own: if the recorder is off by a constant, the replay is off by the same
    // constant and the two agree with each other while disagreeing with the
    // battle that was actually fought. The only way to catch it is to say what
    // the number should be.
    const s = R.startRaid(base, { grunt: 2 }, 1, {});
    R.step(s); R.step(s);
    expect(s.t).toBe(2 * R.TICK_MS);
    const entry = R.scriptEntry(s, 'grunt', 0, 6);
    expect(entry).toEqual([0.2, 'grunt', 0, 6]);
    // And it comes due on that very tick when played back.
    expect(R.deployDue(at(200), [entry], 0)).toBe(1);
    expect(R.deployDue(at(100), [entry], 0)).toBe(0);
  });

  it('survives an empty script', () => {
    const s = at(1000);
    expect(R.deployDue(s, [], 0)).toBe(0);
    expect(s.troops).toHaveLength(0);
  });
});

describe('a deployed troop remembers what level it is', () => {
  it('CARRIES ITS LEVEL ONTO THE FIELD, so the board can draw its upgrades', () => {
    // Resolved at deploy with everything else about the troop, and for the
    // same reason its numbers are: the levels prop can change under a raid
    // that is already running, and a sprite that swapped kit mid-battle would
    // be showing something that is not the thing fighting.
    const s = R.startRaid(bare(), { grunt: 1, archer: 1 }, 1, { grunt: 12, archer: 3 });
    R.deploy(s, 'grunt', 0.5, 0.5);
    R.deploy(s, 'archer', 0.5, 1.5);
    expect(s.troops.map(t => t.lvl), 'the troops landed with no level on them')
      .toEqual([12, 3]);
  });

  it('says level 1 for a troop nobody has upgraded', () => {
    const s = R.startRaid(bare(), { grunt: 1 }, 1);
    R.deploy(s, 'grunt', 0.5, 0.5);
    expect(s.troops[0].lvl).toBe(1);
  });

  it('does not change under a raid that is already running', () => {
    // The levels object is snapshotted into the sim at startRaid. Mutating it
    // afterwards is what an upgrade landing mid-battle would look like.
    const levels = { grunt: 4 };
    const s = R.startRaid(bare(), { grunt: 2 }, 1, levels);
    R.deploy(s, 'grunt', 0.5, 0.5);
    levels.grunt = 15;
    R.deploy(s, 'grunt', 0.5, 1.5);
    expect(s.troops.map(t => t.lvl), 'an upgrade reached troops already fighting')
      .toEqual([4, 4]);
  });
});
