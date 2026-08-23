/**
 * buildingArt.test.jsx — the base is drawn now, not a grid of emoji.
 *
 * The same three failure modes as the troops, plus one that is specific to
 * buildings and much sharper:
 *
 *   THE BUDGET. A base at the top Headquarters level is ONE HUNDRED AND FIFTY
 *   buildings, NINETY OF THEM WALLS, and a raid puts fifty troops on top of
 *   that. The troops could afford limb animation; the buildings cannot afford
 *   to move at all. So the rule is: nothing animates unless the sim says it is
 *   firing, and a wall — sixty per cent of everything on the board — is three
 *   shapes and stands still. Both are checked here, because "it felt fine on
 *   the laptop" is not evidence about a phone rendering two hundred sprites.
 *
 *   THE TRIM IS INFORMATION. A defence's trim is the colour of its own range
 *   ring: orange for ground-only, blue for air-only, green for both. That is
 *   the fact that loses raids — a ring covering your whole base is worth
 *   nothing against fliers if every tower drawing it is ground-only — so the
 *   two are pinned to each other rather than left to drift.
 */
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import fs from 'fs';
import BuildingArt from '../../../pages/games/warfare/BuildingArt';
import { ART_IDS, artFor, AIM } from '../../../utils/buildingLooks';
import BaseGrid from '../../../pages/games/warfare/BaseGrid';
import { BUILDINGS, BUILD_MENU, HQ_LIMITS } from '../../../utils/base';
import { makeAiBase } from '../../../utils/aiBases';

const css = fs.readFileSync('src/pages/games/warfare/css/Warfare.css', 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

const draw = (type) => render(
  <BuildingArt type={type} targets={BUILDINGS[type]?.targets} />).container;

describe('every building is drawn', () => {
  it('HAS ART FOR EVERY BUILDING IN THE CATALOGUE', () => {
    const missing = BUILD_MENU.filter(t => !artFor(t));
    expect(missing, `these would render as nothing: ${missing.join(', ')}`).toEqual([]);
  });

  it('carries no art for a building that does not exist', () => {
    const stale = ART_IDS.filter(t => !BUILDINGS[t]);
    expect(stale, `art for buildings the catalogue dropped: ${stale.join(', ')}`).toEqual([]);
  });

  it('DRAWS SOMETHING RECOGNISABLE FOR EACH', () => {
    for (const type of BUILD_MENU) {
      const svg = draw(type).querySelector('svg');
      expect(svg, `${type} rendered no sprite`).toBeTruthy();
      expect(svg.querySelectorAll('ellipse, rect, circle, path').length,
        `${type} is barely drawn`).toBeGreaterThanOrEqual(3);
    }
  });

  it('REFUSES TO GUESS AT AN UNKNOWN BUILDING', () => {
    const { container } = render(<BuildingArt type="no-such-building" />);
    expect(container.querySelector('svg')).toBeFalsy();
  });

  it('draws the board from sprites, with no emoji left on it', () => {
    const base = makeAiBase(7, 'hard', 10);
    const { container } = render(<BaseGrid layout={base.layout} />);
    expect(container.querySelectorAll('.wf-b .bs').length).toBe(base.layout.length);
    expect(container.querySelector('.wf-b-icon'),
      'the emoji building is back on the board').toBeFalsy();
  });
});

describe('the trim says what a defence can shoot', () => {
  /** The colour a range ring is painted, straight out of the stylesheet. */
  const ringColour = (kind) => {
    const m = css.match(new RegExp(`\\.wf-range-${kind}\\s*\\{[^}]*border-color:\\s*rgba?\\(([^)]*)\\)`));
    expect(m, `no range ring rule for ${kind}`).toBeTruthy();
    const [r, g, b] = m[1].split(',').map(n => Number(n.trim()));
    return `#${[r, g, b].map(v => v.toString(16).padStart(2, '0')).join('')}`;
  };

  it('USES THE SAME COLOUR AS THE RANGE RING, so the two cannot drift', () => {
    for (const kind of ['ground', 'air', 'both']) {
      expect(AIM[kind], `${kind} trim and its ring disagree`).toBe(ringColour(kind));
    }
  });

  it('gives every defence one of those three, and nothing else one', () => {
    for (const type of BUILD_MENU) {
      const d = BUILDINGS[type];
      if (d.kind !== 'defence') continue;
      expect(Object.keys(AIM), `${type} shoots at "${d.targets}", which has no colour`)
        .toContain(d.targets);
    }
  });
});

/**
 * The budget. This is the part that only shows up on somebody else's phone.
 */
describe('a base of a hundred and fifty buildings still moves', () => {
  it('KEEPS THE WALL THE CHEAPEST SPRITE THERE IS', () => {
    // Ninety of the hundred and fifty. Anything clever about a wall is paid
    // for ninety times, and nobody looks at one directly.
    const wall = draw('wall').querySelectorAll('*');
    expect(wall.length, 'the wall got expensive').toBeLessThanOrEqual(5);
    const biggest = Math.max(...BUILD_MENU.map(t => draw(t).querySelectorAll('*').length));
    expect(draw('wall').querySelectorAll('*').length,
      'the wall is no longer among the simplest things on the board')
      .toBeLessThan(biggest);
  });

  it('LETS NOTHING ANIMATE UNLESS THE SIM SAYS IT IS FIRING', () => {
    // Every `.bs` rule that STARTS an animation. `animation: none` is excluded
    // on purpose: the reduced-motion block turns everything off with exactly
    // that, and counting it as a rogue animation failed a file that was right.
    const rules = [...css.matchAll(/(\.[^{}]*\.bs[^{}]*)\{([^}]*)\}/g)]
      .filter(m => /animation:\s*(?!none)\S/.test(m[2]))
      .map(m => m[1].trim());
    const alwaysOn = rules.filter(sel => !sel.includes('.firing'));
    // The standing exceptions are named, not counted: the Headquarters flag,
    // the Treasury's two glints and the Flame Spire's flicker. There is at
    // most one Headquarters, two Treasuries and one Flame Spire on any base.
    const allowed = ['bs-flag', 'bs-glint', 'bs-glint2', 'bs-flicker'];
    const rogue = alwaysOn.filter(sel => !allowed.some(a => sel.includes(a)));
    expect(rogue, `these run on every building, all the time: ${rogue.join(' | ')}`).toEqual([]);
  });

  it('ALLOWS THOSE EXCEPTIONS ONLY ON BUILDINGS THERE ARE ALMOST NONE OF', () => {
    // The exception list is only safe while the buildings wearing it stay
    // rare. If the Flame Spire's cap ever rose to twenty, this fails.
    for (const type of ['outpost', 'vault', 'inferno']) {
      const cap = HQ_LIMITS[type][HQ_LIMITS[type].length - 1];
      expect(cap, `${type} animates always and there can be ${cap} of them`)
        .toBeLessThanOrEqual(2);
    }
  });

  it('ANIMATES NOTHING BUT TRANSFORM AND OPACITY', () => {
    const props = new Set();
    const re = /@keyframes\s+bs-[\w-]+\s*\{/g;
    let m;
    while ((m = re.exec(css))) {
      let i = css.indexOf('{', m.index), depth = 0, end = i;
      for (; end < css.length; end += 1) {
        if (css[end] === '{') depth += 1;
        else if (css[end] === '}') { depth -= 1; if (depth === 0) break; }
      }
      for (const p of css.slice(i, end).matchAll(/([a-z-]+)\s*:/g)) props.add(p[1]);
    }
    expect([...props], 'there are no building keyframes to check').toContain('transform');
    const bad = [...props].filter(p => p !== 'transform' && p !== 'opacity');
    expect(bad, `these force layout or paint every frame: ${bad.join(', ')}`).toEqual([]);
  });

  it('STANDS STILL FOR ANYONE WHO ASKED FOR THAT', () => {
    expect(css).toMatch(/prefers-reduced-motion[\s\S]{0,300}\.bs[\s\S]{0,120}animation:\s*none/);
  });
});
