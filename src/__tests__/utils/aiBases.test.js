/**
 * aiBases.test.js — generated opponents, and the one thing about them that is
 * genuinely dangerous.
 *
 * THE ECONOMY. Every other raid in this game MOVES coins: the raider gains
 * what a real defender loses out of a capped, slowly-filled treasury. A raid
 * on a generated base MINTS them, because there is nobody on the other end.
 * That is the only faucet Turtle Warfare has ever had, and most of this file
 * is about holding it down.
 *
 * The other half is the promise the difficulty labels make. "Easy" and "Hard"
 * are a contract with the player, and a generator that produced the same base
 * for both — or an Easy one nobody could beat — would be worse than no labels.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import * as A from '../../utils/warfare/aiBases';
import * as B from '../../utils/warfare/base';
import * as R from '../../utils/warfare/raid';

/** Run one generated attack against a base and report what it did. */
function play(base, attack) {
  const s = R.startRaid(base, attack.army, attack.seed, attack.levels);
  const q = [...attack.script].sort((a, b) => a[0] - b[0]);
  let i = 0;
  let ticks = 0;
  while (!s.over && ticks < 5000) {
    while (i < q.length && q[i][0] * 1000 <= s.t) {
      R.deploy(s, q[i][1], q[i][2], q[i][3]);
      i += 1;
    }
    R.step(s);
    ticks += 1;
  }
  return { destruction: R.destruction(s), stars: R.stars(s) };
}

describe('the money, which is the only dangerous part', () => {
  it('PAYS A FRACTION OF WHAT A REAL BASE DOES', () => {
    // Raiding people has to stay the better game, or the social half of this
    // dies and the faucet is all that is left.
    expect(A.AI_LOOT_SHARE).toBeLessThan(0.5);
    const base = A.makeAiBase(1, 'hard', B.MAX_LEVEL);
    const real = Math.floor(B.vaultCap(base) * B.LOOT_SHARE);
    expect(A.aiLootFor(base, 1), 'a generated base pays like a real one')
      .toBeLessThan(real);
  });

  it('CAPS ONE RAID AT WHAT THE FULLEST GENERATED BASE HOLDS', () => {
    for (const tier of A.AI_TIER_IDS) {
      for (let seed = 0; seed < 40; seed++) {
        const b = A.makeAiBase(seed, tier, B.MAX_LEVEL);
        expect(A.aiLootFor(b, 1), `${tier} seed ${seed} pays over the ceiling`)
          .toBeLessThanOrEqual(A.MAX_AI_LOOT);
      }
    }
  });

  it('KEEPS A DAY OF IT WELL UNDER WHAT THE GAME ALREADY PAYS', () => {
    // The whole point of the cap. A maxed turtle is about 114,000 a day and
    // four maxed mines about 30,000; this must be a small thing beside both,
    // or the quiet-evening fallback has quietly become the best income in the
    // app.
    expect(A.AI_DAILY_CAP).toBeLessThan(30000);
    expect(A.AI_DAILY_CAP, 'the cap is so low it is not worth playing for')
      .toBeGreaterThan(A.MAX_AI_LOOT);
  });

  it('CARRIES BOTH NUMBERS INTO firestore.rules, which cannot import them', () => {
    // The drift check every ceiling in this app has. A re-tune here that did
    // not reach the rules means the server silently refusing the best raid a
    // player can make — or, far worse in this direction, allowing more than
    // the cap says.
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    const body = /function isValidWarfareAiRaid\([^)]*\)\s*\{([\s\S]*?)\n {4}\}/.exec(rules)[1];
    expect(body, 'the per-raid ceiling drifted').toContain(`dCoins <= ${A.MAX_AI_LOOT}`);
    expect(body, 'the daily cap drifted').toContain(`earned <= ${A.AI_DAILY_CAP}`);
  });

  it('IS THE ONLY CLAUSE THAT CAN MINT, and it is the only one with a daily cap', () => {
    // Stated so the asymmetry is deliberate rather than an oversight: the
    // other direction — a generated raider taking from YOUR treasury — pays
    // nobody, which is a sink and can never break an economy.
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    const body = /function isValidWarfareRaid\([^)]*\)\s*\{([\s\S]*?)\n {4}\}/.exec(rules)[1];
    expect(body, 'the human-raid clause grew a daily total it does not need')
      .not.toContain('Today');
  });
});

describe('the bases themselves', () => {
  const tiers = A.AI_TIER_IDS;

  it('BUILDS THREE DIFFERENT BASES, not one with three names', () => {
    // "All different bases" was the ask, and a generator seeded once produces
    // three identical boards with different labels.
    for (const day of ['2026-08-20', '2026-09-01', '2026-12-25']) {
      const bases = A.aiBasesFor(day, 9);
      const shapes = bases.map(b => JSON.stringify(B.layoutOf(b)));
      expect(new Set(shapes).size, `${day} offered the same base more than once`)
        .toBe(bases.length);
    }
  });

  it('GIVES A DIFFERENT SET EVERY DAY, and the same set all day', () => {
    const a = A.aiBasesFor('2026-08-20', 9).map(b => JSON.stringify(B.layoutOf(b)));
    const again = A.aiBasesFor('2026-08-20', 9).map(b => JSON.stringify(B.layoutOf(b)));
    const tomorrow = A.aiBasesFor('2026-08-21', 9).map(b => JSON.stringify(B.layoutOf(b)));
    expect(again, 'the same day gave a different set — "find another" is a reroll')
      .toEqual(a);
    expect(tomorrow, 'every day is the same three bases').not.toEqual(a);
  });

  it('MEANS SOMETHING BY EASY, MEDIUM AND HARD', () => {
    // Measured on the thing that actually decides a raid — how much there is
    // and how well defended it is — rather than on the label.
    const strength = (b) => B.baseStrength(b);
    for (const hq of [4, 9, B.MAX_LEVEL]) {
      const [easy, medium, hard] = A.aiBasesFor('2026-08-20', hq);
      expect(strength(easy), `at HQ ${hq} Easy is not easier than Medium`)
        .toBeLessThan(strength(medium));
      expect(strength(medium), `at HQ ${hq} Medium is not easier than Hard`)
        .toBeLessThan(strength(hard));
    }
  });

  it('SEALS A HARD BASE AND LEAVES AN EASY ONE OPEN', () => {
    // The gaps in the ring are the single biggest lever on how a base plays,
    // and they were also the thing that silently broke: the ring used to be
    // built LAST, so a Hard base at the top of the game came out with a
    // perimeter full of holes because its towers had taken the cells.
    for (let seed = 0; seed < 12; seed++) {
      const easy = B.layoutOf(A.makeAiBase(seed, 'easy', 10));
      const hard = B.layoutOf(A.makeAiBase(seed, 'hard', 10));
      const walls = (l) => l.filter(b => b.type === 'wall').length;
      expect(walls(hard), `seed ${seed}: a Hard base is not better walled`)
        .toBeGreaterThan(walls(easy));
    }
  });

  it('SCALES TO THE PLAYER, so a beginner is not offered a fortress', () => {
    const small = A.aiBasesFor('2026-08-20', 2);
    const big = A.aiBasesFor('2026-08-20', 14);
    expect(B.baseStrength(small[2]), 'a Headquarters 2 player is offered a maxed base')
      .toBeLessThan(B.baseStrength(big[0]));
  });

  it('BUILDS SOMETHING RAIDABLE EVERY TIME, at every level', () => {
    // The generator is the one thing here a player cannot work around. A base
    // with no buildings, or one the layout normaliser throws away, is a raid
    // that cannot be played.
    for (const tier of tiers) {
      for (let hq = 1; hq <= B.MAX_LEVEL; hq++) {
        for (let seed = 0; seed < 4; seed++) {
          const b = A.makeAiBase(seed, tier, hq);
          const kept = B.layoutOf(b);
          expect(kept.length, `${tier} at HQ ${hq} built nothing`).toBeGreaterThan(0);
          expect(kept.length, `${tier} at HQ ${hq} lost buildings to the normaliser`)
            .toBe(b.layout.length);
          expect(kept.some(x => x.type === 'outpost'), 'no Headquarters').toBe(true);
        }
      }
    }
  });

  it('NEVER EXCEEDS WHAT A REAL PLAYER OF THAT LEVEL COULD BUILD', () => {
    // A generated base is judged by the same gate a person climbs. One that
    // ignored HQ_LIMITS would be a base no player could ever have made, which
    // is not difficulty, it is cheating.
    for (const tier of tiers) {
      for (let seed = 0; seed < 8; seed++) {
        const b = A.makeAiBase(seed, tier, 9);
        const layout = B.layoutOf(b);
        const hq = B.hqLevel(layout);
        for (const type of B.BUILDING_IDS) {
          const have = layout.filter(x => x.type === type).length;
          expect(have, `${tier}: ${have} ${type} at Headquarters ${hq}`)
            .toBeLessThanOrEqual(B.allowedCount(layout, type));
        }
        for (const x of layout) {
          expect(x.level, `${tier}: a ${x.type} above its Headquarters level`)
            .toBeLessThanOrEqual(Math.max(hq, 1));
        }
      }
    }
  });
});

describe('the raiders who come for you', () => {
  const myBase = (hq) => ({ layout: A.makeAiBase(3, 'medium', hq + 1).layout });

  it('SENDS TWO A DAY, and never the worst one first', () => {
    // Two war bands in a row is a day that empties a treasury twice for
    // reasons the player had no hand in. The point of these is to make
    // defences visible, not to farm the defender.
    expect(A.AI_RAIDS_PER_DAY).toBe(2);
    for (let seed = 0; seed < 40; seed++) {
      expect(A.aiRaidTier(seed, 0), `seed ${seed} opened with a war band`)
        .not.toBe('hard');
    }
  });

  it('BRINGS ALL THREE DIFFICULTIES ACROSS A RUN OF DAYS', () => {
    // The inverted half: "never hard first" implemented carelessly becomes
    // "never hard", and the hardest visitor is the one that makes defences
    // worth buying.
    const seen = new Set();
    for (let seed = 0; seed < 60; seed++) {
      for (let i = 0; i < A.AI_RAIDS_PER_DAY; i++) seen.add(A.aiRaidTier(seed, i));
    }
    expect([...seen].sort()).toEqual(['easy', 'hard', 'medium']);
  });

  it('ACTUALLY DENTS A BASE — a raid nobody notices is not a raid', () => {
    // The reason this exists at all: people were upgrading defences they had
    // never once seen do anything.
    let worst = 0;
    for (let seed = 0; seed < 10; seed++) {
      const a = A.aiAttack(seed, 'hard', myBase(9));
      worst = Math.max(worst, play(myBase(9), a).destruction);
    }
    expect(worst, 'the hardest raider cannot scratch a base').toBeGreaterThan(0.25);
  });

  it('DOES NOT FLATTEN ONE EITHER, on the difficulty that is meant to hurt', () => {
    // Twice a day, unattended, with the treasury on the line. A wipe every
    // time is not tension, it is a reason to stop filling the vault.
    let wipes = 0;
    for (let seed = 0; seed < 10; seed++) {
      const a = A.aiAttack(seed, 'hard', myBase(9));
      if (play(myBase(9), a).stars >= 3) wipes += 1;
    }
    expect(wipes, 'a war band wipes the board most days').toBeLessThan(5);
  });

  it('GETS HARDER WITH THE DIFFICULTY, measured rather than labelled', () => {
    const mean = (tier) => {
      let total = 0;
      for (let seed = 0; seed < 10; seed++) {
        total += play(myBase(9), A.aiAttack(seed, tier, myBase(9))).destruction;
      }
      return total / 10;
    };
    const easy = mean('easy');
    const medium = mean('medium');
    const hard = mean('hard');
    expect(medium, 'Medium is no worse than Easy').toBeGreaterThan(easy);
    expect(hard, 'Hard is no worse than Medium').toBeGreaterThan(medium);
  });

  it('NEVER BRINGS A TROOP THE DEFENDER HAS NOT MET', () => {
    // A Headquarters 3 player being visited by a Leviathan is a player who
    // does not know what hit them or what to build against it.
    for (let hq = 1; hq <= B.MAX_LEVEL; hq++) {
      const base = { layout: [{ type: 'outpost', x: 5, y: 5, level: hq }] };
      for (const tier of ['easy', 'medium', 'hard']) {
        const a = A.aiAttack(hq * 31 + 7, tier, base);
        for (const id of Object.keys(a.army)) {
          expect(R.TROOP_UNLOCK[id], `a ${id} visited a Headquarters ${hq} base`)
            .toBeLessThanOrEqual(hq);
        }
      }
    }
  });

  it('DEPLOYS ON THE EDGE, like anybody else has to', () => {
    // The script goes straight into the same deploy() a player uses, which
    // refuses anything off the edge — so a script that ignored the rule would
    // simply drop troops on the floor and the raid would be a no-op.
    for (let seed = 0; seed < 20; seed++) {
      const base = myBase(9);
      const a = A.aiAttack(seed, 'hard', base);
      const s = R.startRaid(base, a.army, a.seed, a.levels);
      for (const [, id, x, y] of a.script) {
        expect(R.deploy(s, id, x, y).ok, `seed ${seed}: a troop landed off the edge`)
          .toBe(true);
      }
    }
  });

  it('IS THE SAME RAID EVERY TIME IT IS RUN, which is what makes a replay possible', () => {
    // Nothing is stored frame by frame. A replay is the same battle run again
    // from the seed, so "deterministic" is not a nicety here, it is the
    // feature.
    const base = myBase(9);
    const a = A.aiAttack(77, 'medium', base);
    const b = A.aiAttack(77, 'medium', base);
    expect(b).toEqual(a);
    expect(play(base, b)).toEqual(play(base, a));
  });
});
