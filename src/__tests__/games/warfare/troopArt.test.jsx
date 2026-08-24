/**
 * troopArt.test.jsx — the troops are drawn characters now, not emoji.
 *
 * Three different things can go wrong with art, and only one of them looks
 * like a bug on the day it happens:
 *
 *   A TROOP WITH NO ART. The roster is twenty and grows. A sprite table that
 *   falls back to "draw a Footsoldier" would put the wrong character on the
 *   board and never report it — the raid would show one thing and the sim
 *   would be doing another. The art returns NOTHING for an id it does not
 *   know, and this file is what makes that loud instead of invisible.
 *
 *   AN ANIMATION THAT COSTS LAYOUT. A raid can put fifty sprites on a phone.
 *   Transform and opacity run on the compositor; a width, a fill, an r or a cx
 *   hands the whole board back to the main thread on every frame. That is not
 *   visible on a laptop and is the difference between a fight and a slideshow
 *   on a four-year-old handset, so it is checked mechanically rather than
 *   remembered.
 *
 *   A POSE THAT DISAGREES WITH THE FIGHT. What a troop is doing comes from the
 *   sim — `hitting` and `face` are set in raid.js at the branch that decided
 *   them. A renderer that guessed "stopped moving, must be attacking" would be
 *   a second copy of the rules, and wrong for everything a Frost Post freezes.
 */
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import fs from 'fs';
import TroopArt from '../../../pages/games/warfare/TroopArt';
import { ART_IDS, artFor } from '../../../utils/warfare/troopLooks';
import BaseGrid from '../../../pages/games/warfare/BaseGrid';
import { TROOP_IDS, TROOPS, startRaid, deploy, step } from '../../../utils/warfare/raid';
import { makeAiBase } from '../../../utils/warfare/aiBases';

const css = fs.readFileSync('src/pages/games/warfare/css/Warfare.css', 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

describe('every troop is drawn', () => {
  it('HAS ART FOR EVERY TROOP IN THE ROSTER', () => {
    const missing = TROOP_IDS.filter(id => !artFor(id));
    expect(missing, `these would render as nothing at all: ${missing.join(', ')}`).toEqual([]);
  });

  it('carries no art for a troop that does not exist', () => {
    const stale = ART_IDS.filter(id => !TROOPS[id]);
    expect(stale, `art for troops the roster dropped: ${stale.join(', ')}`).toEqual([]);
  });

  it('DRAWS SOMETHING FOR EVERY ONE, rather than an empty box', () => {
    for (const id of TROOP_IDS) {
      const { container } = render(<TroopArt id={id} />);
      const svg = container.querySelector('svg');
      expect(svg, `${id} rendered no sprite`).toBeTruthy();
      // A sprite with one shape in it is a placeholder somebody meant to
      // finish. Every plan here is at least a body, a face and a limb.
      expect(svg.querySelectorAll('ellipse, rect, circle, path').length,
        `${id} is barely drawn`).toBeGreaterThanOrEqual(4);
    }
  });

  it('REFUSES TO GUESS AT AN UNKNOWN TROOP', () => {
    // The tempting fallback is the Footsoldier. It would mean a new troop ships
    // looking like an old one, on the board, silently.
    const { container } = render(<TroopArt id="no-such-troop" />);
    expect(container.querySelector('svg'),
      'an unknown troop was drawn as something').toBeFalsy();
  });
});

describe('what a sprite is doing comes from the sim', () => {
  /** A real push against a real generated base. Big enough to still be
   *  standing part way in — four Footsoldiers alone are dead inside twenty
   *  seconds, which makes for a test that proves nothing. */
  const raid = (ticks = 200) => {
    const target = makeAiBase(19260514, 'easy', 5);
    const army = { grunt: 6, scout: 4, archer: 3, brute: 2, golem: 1 };
    const levels = Object.fromEntries(TROOP_IDS.map(id => [id, 5]));
    const st = startRaid(target, army, 1, levels);
    let n = 0;
    for (const [id, count] of Object.entries(army)) {
      for (let i = 0; i < count; i += 1) {
        deploy(st, id, n % 2 ? 0.5 : 13.5, 1 + (n % 12));
        n += 1;
      }
    }
    for (let i = 0; i < ticks; i += 1) step(st, 1 / 20);
    return st;
  };

  it('SETS hitting AND face ON EVERY TROOP IT MOVES', () => {
    const st = raid();
    const alive = st.troops.filter(t => t.hp > 0);
    expect(alive.length, 'nothing survived to check').toBeGreaterThan(0);
    for (const t of alive) {
      expect(typeof t.hitting, `${t.type} never had its pose set`).toBe('boolean');
      expect([1, -1], `${t.type} faces ${t.face}`).toContain(t.face);
    }
  });

  it('PUTS AN ATTACKING TROOP IN THE ATTACK POSE', () => {
    const st = raid();
    const hitting = st.troops.filter(t => t.hp > 0 && t.hitting);
    expect(hitting.length, 'nobody reached anything to hit').toBeGreaterThan(0);
    const { container } = render(
      <BaseGrid layout={st.buildings} troops={hitting} shots={[]} now={0} />);
    expect(container.querySelectorAll('.ts-attack').length,
      'troops in contact are still drawn walking').toBe(hitting.length);
    expect(container.querySelector('.ts-walk'),
      'something is walking that the sim says is fighting').toBeFalsy();
  });

  it('draws one sprite per living troop and no emoji', () => {
    const st = raid(60);
    const alive = st.troops.filter(t => t.hp > 0);
    const { container } = render(
      <BaseGrid layout={st.buildings} troops={alive} shots={[]} now={0} />);
    expect(container.querySelectorAll('.wf-t .ts').length).toBe(alive.length);
    // The emoji span is gone; if it comes back it means a merge undid this.
    expect(container.querySelector('.wf-t-icon'),
      'the emoji troop is back on the board').toBeFalsy();
  });

  it('MIRRORS A TROOP WALKING THE OTHER WAY', () => {
    // Every shape is drawn facing right exactly once, so this is the only
    // thing making half the army not moonwalk into the base.
    const { container } = render(<TroopArt id="grunt" facing={-1} />);
    expect(container.querySelector('svg').getAttribute('style')).toMatch(/scaleX\(-1\)/);
    const fwd = render(<TroopArt id="grunt" facing={1} />);
    expect(fwd.container.querySelector('svg').getAttribute('style') || '')
      .not.toMatch(/scaleX/);
  });
});

/**
 * The performance guard.
 *
 * Parsed out of the stylesheet rather than trusted to review, because the
 * cost of getting it wrong shows up only on somebody else's phone, in a
 * two-minute raid, with fifty of these on screen.
 */
describe('the sprites stay off the main thread', () => {
  /** Every property named inside a `ts-` keyframes block. */
  function animatedProps() {
    const props = new Set();
    const re = /@keyframes\s+(ts-[\w-]+)\s*\{/g;
    let m;
    while ((m = re.exec(css))) {
      // Walk braces from the block's opening one, so a nested keyframe step
      // does not end the block early.
      let i = css.indexOf('{', m.index), depth = 0, end = i;
      for (; end < css.length; end += 1) {
        if (css[end] === '{') depth += 1;
        else if (css[end] === '}') { depth -= 1; if (depth === 0) break; }
      }
      for (const p of css.slice(i, end).matchAll(/([a-z-]+)\s*:/g)) props.add(p[1]);
    }
    return [...props];
  }

  it('ANIMATES NOTHING BUT TRANSFORM AND OPACITY', () => {
    const allowed = new Set(['transform', 'opacity']);
    const bad = animatedProps().filter(p => !allowed.has(p));
    expect(bad, `these force layout or paint every frame: ${bad.join(', ')}`).toEqual([]);
  });

  it('has keyframes at all, so the check above is not vacuous', () => {
    expect(animatedProps()).toContain('transform');
    expect(css.match(/@keyframes\s+ts-/g).length).toBeGreaterThan(6);
  });

  it('GIVES SVG CHILDREN A FILL-BOX TRANSFORM ORIGIN', () => {
    // An SVG child's transform-origin defaults to the origin of the whole
    // viewBox, so a leg rotating without this swings around the sprite's
    // top-left corner and the limb sails off across the board.
    expect(css, 'limbs will pivot around the corner of the sprite')
      .toMatch(/\.ts \*\s*\{[^}]*transform-box:\s*fill-box/);
  });

  it('STANDS STILL FOR ANYONE WHO ASKED FOR THAT', () => {
    expect(css, 'a marching army with no way to turn it off')
      .toMatch(/prefers-reduced-motion[\s\S]{0,200}animation:\s*none/);
  });
});

/**
 * ── A TROOP WEARING ITS UPGRADES ────────────────────────────────────────────
 *
 * THE REQUEST: "can we make the troops/defences visually change when you
 * upgrade them?" Fifteen levels of Footsoldier all looked like the same
 * Footsoldier.
 *
 * ── THE FIRST VERSION OF THIS WAS WRONG, AND IT IS WORTH SAYING HOW ─────────
 *
 * The tier's metal went round the WHOLE shell as a rim. It read beautifully on
 * one sprite and was a disaster on twenty: the shell colour is the only thing
 * telling a green Footsoldier from a purple Archer, and at gold the rim ate
 * enough of each one that the whole army came out as identical gold blobs. The
 * roster stopped being told apart at exactly the point somebody has spent most
 * on it.
 *
 * So the metal is a PLATE on one corner and a helmet on the head. Both tests
 * below exist because of that: one says the upgrade must show, the other says
 * the troop must survive showing it, and neither is safe on its own.
 */
describe('a troop wearing its upgrades', () => {
  const atTier = (id, tier) => render(
    <TroopArt id={id} state="idle" tier={tier} />).container.innerHTML;

  it('DRAWS EVERY TROOP DIFFERENTLY AT THE TOP OF ITS LADDER', () => {
    const same = ART_IDS.filter(id => atTier(id, 1) === atTier(id, 5));
    expect(same, `these look identical at Rough and at Gold: ${same.join(', ')}`).toEqual([]);
  });

  it('CHANGES MORE THAN ONCE ON THE WAY UP', () => {
    const thin = ART_IDS
      .map(id => [id, new Set([1, 2, 3, 4, 5].map(n => atTier(id, n))).size])
      .filter(([, n]) => n < 3);
    expect(thin, `these barely change across five tiers: ${thin.map(([i, n]) => `${i}(${n})`).join(', ')}`)
      .toEqual([]);
  });

  it('KEEPS EVERY TROOP RECOGNISABLE AS ITSELF AT GOLD', () => {
    // The shell colour is still ON the sprite at the top tier.
    //
    // ON ITS OWN THIS PROVES ALMOST NOTHING, and it is worth saying so: the
    // body is drawn first, so its colour is in the markup whether or not
    // anything was painted over the top of it. This passed with the gold-blob
    // version deliberately restored. The test below is the one with teeth.
    const lost = ART_IDS.filter(id => !atTier(id, 5).includes(artFor(id).shell));
    expect(lost, `the tier painted over these: ${lost.join(', ')}`).toEqual([]);
  });

  it('DOES NOT LET THE TIER MARK COVER THE TROOP IT IS ON', () => {
    // THE ONE THAT CATCHES THE FIRST ATTEMPT. The metal went round the whole
    // shell as a rim, and at gold the army came out as twenty identical gold
    // blobs — the shell colour was still in the markup, underneath, doing
    // nothing.
    //
    // The gear is found by DIFFING the top tier against the bottom rather than
    // by tagging it: the shapes an upgrade adds are exactly the shapes that
    // are in one and not the other, so this cannot drift out of date with the
    // sprites and there is no class anybody has to remember to add.
    const BOX = 24 * 24;
    const area = (el) => {
      const n = (a) => Number(el.getAttribute(a) || 0);
      if (el.tagName === 'ellipse') return Math.PI * n('rx') * n('ry');
      if (el.tagName === 'circle') return Math.PI * n('r') ** 2;
      if (el.tagName === 'rect') return n('width') * n('height');
      // Paths are measured by nothing here — jsdom has no getBBox — and that
      // is a real hole, stated rather than hidden. What it does still catch is
      // the shape a repaint actually takes: covering the body means covering
      // the middle of the sprite, and the two rules below say so.
      return 0;
    };
    const covers = (el) => {
      const n = (a) => Number(el.getAttribute(a) || 0);
      if (el.tagName === 'ellipse') {
        return ((12 - n('cx')) / n('rx')) ** 2 + ((12 - n('cy')) / n('ry')) ** 2 <= 1;
      }
      if (el.tagName === 'circle') return Math.hypot(12 - n('cx'), 12 - n('cy')) <= n('r');
      if (el.tagName === 'rect') {
        return 12 >= n('x') && 12 <= n('x') + n('width')
          && 12 >= n('y') && 12 <= n('y') + n('height');
      }
      return false;
    };
    const gearOf = (id) => {
      const base = new Set([...render(<TroopArt id={id} state="idle" tier={1} />)
        .container.querySelectorAll('*')].map(e => e.outerHTML));
      return [...render(<TroopArt id={id} state="idle" tier={5} />)
        .container.querySelectorAll('*')].filter(e => !base.has(e.outerHTML));
    };

    const bad = [];
    for (const id of ART_IDS) {
      const gear = gearOf(id);
      expect(gear.length, `${id} gained nothing at gold`).toBeGreaterThan(0);
      for (const el of gear) {
        // A quarter of the sprite is generous — a helmet is nearer a
        // twentieth — and still far under the rim, which was most of the body.
        if (area(el) > BOX * 0.25) bad.push(`${id}: <${el.tagName}> covers ${Math.round(area(el))} of ${BOX}`);
        // Filled, not stroked: an outline THROUGH the middle is a rim round
        // the body, which is the bug. A fill through the middle is a repaint.
        if (covers(el)) bad.push(`${id}: <${el.tagName}> sits over the middle of the troop`);
      }
    }
    expect(bad, `the tier mark has become the character:\n${bad.join('\n')}`).toEqual([]);
  });

  it('does not let the gear crowd out the troop', () => {
    // The other half of the same guard, by area rather than by colour: a
    // sprite that doubled in shapes at gold is one where the armour has become
    // the character.
    const shapes = (id, n) => render(<TroopArt id={id} state="idle" tier={n} />)
      .container.querySelectorAll('*').length;
    const bloated = ART_IDS.filter(id => shapes(id, 5) > shapes(id, 1) + 4);
    expect(bloated, `these grew more than four shapes: ${bloated.join(', ')}`).toEqual([]);
  });

  it('CARRIES THE LEVEL FROM THE SIM ONTO THE BOARD', () => {
    // The wiring, which is the half a sprite test cannot see. `lvl` is put on
    // the troop in deploy(); if the board stops reading it, every troop in
    // every raid is drawn at Rough and nothing above would notice.
    const troop = (lvl) => ({
      id: 't1', type: 'grunt', x: 4, y: 4, hp: 10, maxHp: 10, lvl,
    });
    const one = render(<BaseGrid layout={[]} troops={[troop(1)]} />)
      .container.querySelector('.ts').outerHTML;
    const maxed = render(<BaseGrid layout={[]} troops={[troop(15)]} />)
      .container.querySelector('.ts').outerHTML;
    expect(maxed, 'the board draws a maxed troop exactly like a new one').not.toBe(one);
  });
});
