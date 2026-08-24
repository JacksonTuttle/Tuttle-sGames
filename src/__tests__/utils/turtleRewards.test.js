/**
 * turtleRewards.test.js — the milestone ladder and the chest, and the one
 * number in the game that is worth lying about.
 *
 * `lifetime` decides free ranks, and the dearest rank is worth 1,370,000
 * coins. The rules bound what a single write can add to it (covered in the
 * emulator suite); what is checked HERE is the other half — that the ladder
 * itself cannot pay more than it should, that spent never outruns earned, and
 * that the client never asks for something the rules would have to refuse.
 *
 * The chest is the opposite case and is tested as such. A cosmetic moves no
 * coins, so nothing about it needs defending; what it does need is to never
 * hand back something already owned, which is the loot-box duplicate problem
 * wearing a different hat.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import * as r from '../../utils/turtle/turtleRewards';
import * as art from '../../utils/turtle/turtleArtifacts';
import { QUEST_TIERS, tierById, UPGRADE_COST } from '../../utils/turtle/turtle';

const turtle = (over = {}) => ({
  name: 'Shelly', fortune: 1, speed: 1, shell: 1, satchel: 1,
  lifetime: 0, tokensUsed: 0, cosmetics: [], ...over,
});

describe('the milestone ladder', () => {
  it('pays nothing at the start', () => {
    expect(r.tokensAvailable(turtle())).toBe(0);
    expect(r.milestonesPassed(0)).toBe(0);
  });

  it('pays one free rank per landmark, in order', () => {
    for (let i = 0; i < r.MILESTONES.length; i++) {
      expect(r.milestonesPassed(r.MILESTONES[i].at)).toBe(i + 1);
    }
  });

  it('pays nothing extra once every landmark is behind you', () => {
    expect(r.milestonesPassed(999999999)).toBe(r.MILESTONES.length);
    expect(r.tokensAvailable(turtle({ lifetime: 999999999 }))).toBe(r.MAX_TOKENS);
  });

  it('subtracts what has been spent', () => {
    const t = turtle({ lifetime: 600000, tokensUsed: 1 });   // two passed, one spent
    expect(r.tokensAvailable(t)).toBe(1);
  });

  it('NEVER GOES NEGATIVE, however odd the document looks', () => {
    // A turtle claiming more spent than earned is nonsense, not a debt — and
    // a negative here would flow straight into the screen as a free rank.
    expect(r.tokensAvailable(turtle({ lifetime: 0, tokensUsed: 9 }))).toBe(0);
    expect(r.tokensAvailable(turtle({ lifetime: -5, tokensUsed: 0 }))).toBe(0);
    expect(r.tokensAvailable({})).toBe(0);
  });

  it('is FINITE, and small enough not to hand back the upgrade tree', () => {
    // Upgrades are the game's only real coin sink. A free rank every hundred
    // thousand — the version first suggested — would have paid for most of
    // the 36 ranks in a turtle, which is an inflation setting wearing a
    // rosette rather than a reward.
    const wholeTree = 4 * UPGRADE_COST.reduce((a, b) => a + b, 0);
    const dearest = r.MAX_TOKENS * UPGRADE_COST[UPGRADE_COST.length - 1];
    expect(r.MAX_TOKENS).toBe(5);
    expect(dearest).toBeLessThan(wholeTree * 0.75);
  });

  it('agrees with the ceiling the rules enforce', () => {
    // firestore.rules caps tokensUsed at 5 and lists the same five
    // thresholds. If the ladder grew here and not there, the last milestone
    // would pay a rank the server silently refused.
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    const block = rules.slice(rules.indexOf('function isTurtleFreeRank'));
    const body = block.slice(0, block.indexOf('\n    }'));
    expect(body).toContain(`used <= ${r.MAX_TOKENS}`);
    for (const m of r.MILESTONES) {
      expect(body, `rules do not know about ${m.at}`).toContain(String(m.at));
    }
  });

  it('reports the next landmark, and how far off it is', () => {
    const next = r.nextMilestone(turtle({ lifetime: 50000 }));
    expect(next.at).toBe(r.MILESTONES[0].at);
    expect(next.remaining).toBe(r.MILESTONES[0].at - 50000);
    expect(next.progress).toBeCloseTo(0.5, 2);
  });

  it('reports nothing left once they are all done', () => {
    expect(r.nextMilestone(turtle({ lifetime: 999999999 }))).toBeNull();
  });

  it('measures progress from the LAST landmark, not from zero', () => {
    // Otherwise the bar for the second milestone starts four fifths full and
    // barely moves, which reads as broken.
    const justPast = r.nextMilestone(turtle({ lifetime: r.MILESTONES[0].at }));
    expect(justPast.index).toBe(1);
    expect(justPast.progress).toBeCloseTo(0, 2);
  });
});

describe('chests', () => {
  const epic = () => tierById('epic');
  const short = () => tierById('short');

  it('turns up more often on a rougher road, but never most of the time', () => {
    expect(r.chestChance(epic())).toBeGreaterThan(r.chestChance(short()));
    for (const t of QUEST_TIERS) expect(r.chestChance(t)).toBeLessThanOrEqual(0.28);
  });

  it('gives nothing on a roll that misses', () => {
    expect(r.rollChest(epic(), turtle(), () => 0.99)).toBeNull();
  });

  it('gives something on a roll that hits', () => {
    // A chest holds a rare look OR an artifact now, so either is a pass.
    const got = r.rollChest(epic(), turtle(), () => 0);
    expect(got).toBeTruthy();
    expect([...r.RARE_IDS, ...art.ARTIFACT_IDS]).toContain(got.id);
  });

  it('holds an artifact sometimes, and a look the rest of the time', () => {
    // Both halves have to be reachable. A share that rounded to never would
    // make five artifacts unfindable and nothing would say so.
    const kinds = new Set();
    for (let i = 0; i < 400; i++) {
      const got = r.rollChest(epic(), turtle(), Math.random);
      if (got) kinds.add(got.slot);
    }
    expect(kinds.has('artifact')).toBe(true);
    expect(kinds.has('look')).toBe(true);
  });

  it('is CERTAIN when a Trailmarker was hung on the quest', () => {
    // The artifact's whole effect. Without this it is a charm that does
    // nothing on most quests and nobody could tell.
    for (let i = 0; i < 50; i++) {
      expect(r.rollChest(short(), turtle(), Math.random, { guaranteed: true })).toBeTruthy();
    }
  });

  it('NEVER HANDS BACK ONE ALREADY FOUND', () => {
    // The loot-box duplicate problem again, and the same answer: pick from
    // what is missing rather than from everything.
    const have = r.RARE_IDS.slice(0, r.RARE_IDS.length - 1);
    const only = r.RARE_COSMETICS[r.RARE_COSMETICS.length - 1];
    const him = turtle({ cosmetics: have, artifacts: [...art.ARTIFACT_IDS] });
    for (let i = 0; i < 200; i++) {
      const got = r.rollChest(epic(), him, () => 0.001 * (i % 90));
      if (got) expect(got.id).toBe(only.id);
    }
  });

  it('gives nothing at all once there is nothing left to find', () => {
    const done = turtle({ cosmetics: r.RARE_IDS, artifacts: [...art.ARTIFACT_IDS] });
    expect(r.rollChest(epic(), done, () => 0)).toBeNull();
    // And a guaranteed chest on an empty pool is still nothing, rather than a
    // duplicate handed over to avoid an empty box.
    expect(r.rollChest(epic(), done, () => 0, { guaranteed: true })).toBeNull();
  });

  it('falls back to the other kind rather than handing over an empty chest', () => {
    const noLooksLeft = turtle({ cosmetics: r.RARE_IDS });
    const got = r.rollChest(epic(), noLooksLeft, () => 0.99, { guaranteed: true });
    expect(got.slot).toBe('artifact');
  });

  it('ignores junk in the cosmetics list rather than counting it', () => {
    const t = turtle({ cosmetics: ['jade', 'not_a_real_look', 42, null] });
    expect(r.foundCosmetics(t)).toEqual(['jade']);
  });
});

describe('who may wear what', () => {
  it('lets anybody wear the free looks', () => {
    expect(r.hasCosmetic(turtle(), 'moss')).toBe(true);
    expect(r.hasCosmetic(turtle(), 'stripe')).toBe(true);
  });

  it('refuses a rare look that has not been found', () => {
    expect(r.hasCosmetic(turtle(), 'obsidian')).toBe(false);
    expect(r.hasCosmetic(turtle(), 'shards')).toBe(false);
  });

  it('allows it once it has', () => {
    expect(r.hasCosmetic(turtle({ cosmetics: ['obsidian'] }), 'obsidian')).toBe(true);
  });

  it('keeps every rare id out of the free lists, so nothing is free twice', () => {
    // A duplicate id would make a rare look selectable from the free list and
    // the check above would never run.
    const free = ['moss', 'ocean', 'sand', 'sunset', 'violet', 'midnight',
      'plates', 'rings', 'spots', 'stripe'];
    for (const id of r.RARE_IDS) expect(free).not.toContain(id);
  });

  it('gives every rare colour the two paints the turtle is drawn with', () => {
    for (const c of r.RARE_COSMETICS.filter(x => x.kind === 'color')) {
      expect(c.shell, `${c.id} has no shell colour`).toMatch(/^#[0-9a-f]{6}$/i);
      expect(c.skin, `${c.id} has no skin colour`).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
});
