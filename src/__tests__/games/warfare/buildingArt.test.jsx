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
import { ART_IDS, artFor, AIM } from '../../../utils/warfare/buildingLooks';
import BaseGrid from '../../../pages/games/warfare/BaseGrid';
import { BUILDINGS, BUILD_MENU, HQ_LIMITS } from '../../../utils/warfare/base';
import { makeAiBase } from '../../../utils/warfare/aiBases';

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

/**
 * ── A TOWER POINTS AT WHOEVER IT IS SHOOTING ────────────────────────────────
 *
 * THE REPORT: "can we make it so the bolt tower moves the point and it is like
 * shooting at the enemy? So it isn't just in one place the entire time."
 *
 * The bearing comes off the sim as `b.aim` — see raid.js, where it is set at
 * the branch that picks the target. What is checked here is the drawing: that
 * the angle reaches the sprite, that it reaches the RIGHT group, and that the
 * heads which cannot survive being rotated are not rotated.
 */
describe('a defence facing what it is firing at', () => {
  const aimAt = (type, aim) => render(
    <BuildingArt type={type} targets={BUILDINGS[type]?.targets} aim={aim} />).container;

  /** The head is inside `.bs-turret`; the aiming group is the one wrapping it. */
  const aimGroup = (c) => c.querySelector('.bs-aim');

  it('TURNS A BARREL TO THE BEARING THE SIM GAVE IT', () => {
    // The Bolt Tower is the one that was reported. Straight down, which under
    // the old sprite was drawn pointing due east while shooting somebody
    // standing underneath it.
    const g = aimGroup(aimAt('cannon', 90));
    expect(g, 'the Bolt Tower has no aiming group at all').toBeTruthy();
    expect(g.style.transform, 'the bearing never reached the sprite').toBe('rotate(90deg)');
    expect(aimGroup(aimAt('cannon', -148)).style.transform).toBe('rotate(-148deg)');
  });

  it('DOES NOT PUT THE ROTATION ON THE GROUP THAT RECOILS', () => {
    // In SVG a CSS transform REPLACES the element's own transform rather than
    // combining with it, and the recoil is a CSS transform on `.bs-turret`.
    // Share one group and every shot snaps the barrel back to due east for the
    // 0.22s the recoil runs — which is a bug that only shows up in motion, on
    // a phone, for a fifth of a second at a time.
    const c = aimAt('cannon', 90);
    const aim = aimGroup(c);
    expect(aim.classList.contains('bs-turret'),
      'the aim and the recoil are fighting over one transform').toBe(false);
    expect(aim.querySelector('.bs-turret'), 'the recoil group is not inside the aiming one')
      .toBeTruthy();
    // And the recoil really is a transform, which is what makes the above
    // matter rather than being a rule about nothing.
    expect(css, 'the recoil stopped being a transform, so this pair can be merged')
      .toMatch(/@keyframes bs-recoil\s*\{[^}]*transform:/);
  });

  it('FLIPS THE HEADS THAT HAVE AN UP, RATHER THAN TURNING THEM OVER', () => {
    // The Sky Eagle has an eye. Rotated to face something on its left it comes
    // out upside down and reads as dead rather than as aiming, so it mirrors —
    // the same thing every troop sprite in this game already does.
    expect(aimGroup(aimAt('eagle', 20)).style.transform).toBe('scaleX(1)');
    expect(aimGroup(aimAt('eagle', 160)).style.transform).toBe('scaleX(-1)');
    // Never a rotation, at any bearing — that is the whole point of the split.
    for (const a of [0, 45, 90, 135, 180, -135, -90, -45]) {
      expect(aimGroup(aimAt('eagle', a)).style.transform,
        `the eagle was rotated at ${a}, which draws it upside down`)
        .toMatch(/^scaleX\(-?1\)$/);
    }
  });

  it('leaves a head with no direction alone entirely', () => {
    // A Quill Post throws every way at once and a Spike Ring is spikes
    // standing up. Turning those does not read as aiming, it reads as the
    // sprite having come loose — and on the radial ones it is invisible
    // anyway, so there is nothing to win.
    for (const type of ['repeater', 'tesla', 'coilTower']) {
      expect(aimGroup(aimAt(type, 130)), `${type} was given an aim it cannot show`)
        .toBeFalsy();
    }
  });

  it('faces the way it is drawn when nothing has been aimed at', () => {
    // The editor and the build tray pass no aim at all. A base sitting at rest
    // showing every tower pointing somewhere different would read as a fort
    // mid-fight on a screen where nothing is happening.
    expect(aimGroup(draw('cannon')).style.transform).toBe('rotate(0deg)');
    expect(aimGroup(draw('eagle')).style.transform).toBe('scaleX(1)');
  });

  it('PIVOTS ON THE MOUNT, NOT ON THE MIDDLE OF THE BARREL', () => {
    // `.bs *` sets `transform-box: fill-box` on everything in a sprite, which
    // is right for the wobbles and wrong for this: a fill box is whatever the
    // shapes happen to occupy, so a Longshot Perch would swing about the
    // middle of its own barrel and lever the gun off the tower.
    const rule = /\.bs \.bs-aim\s*\{([^}]*)\}/.exec(css);
    expect(rule, '.bs .bs-aim is gone or was renamed').toBeTruthy();
    expect(rule[1], 'the pivot is the sprite box, so a long barrel levers off its mount')
      .toMatch(/transform-box:\s*view-box/);
    expect(rule[1], 'nothing pins the pivot to the mount').toMatch(/transform-origin:/);
  });

  it('CARRIES THE BEARING FROM THE SIM ALL THE WAY ONTO THE BOARD', () => {
    // THE HAZARD THIS REPO KEEPS HITTING: the model is right, the sprite is
    // right, and the prop between them was never passed — so every tower on a
    // real board still faces east while a hundred unit tests agree it should
    // not. Both halves above pass with that wire cut. This is the one that
    // does not: a whole board, drawn from sim buildings, checked for the angle
    // the sim put on them.
    const layout = [
      { type: 'cannon', x: 4, y: 4, level: 5, id: 0, hp: 10, maxHp: 10, aim: 90 },
      { type: 'sniper', x: 9, y: 9, level: 5, id: 1, hp: 10, maxHp: 10, aim: -148 },
    ];
    const { container } = render(<BaseGrid layout={layout} />);
    const turned = [...container.querySelectorAll('.bs-aim')].map(g => g.style.transform);
    expect(turned, 'the board drew every tower facing the same way')
      .toEqual(['rotate(90deg)', 'rotate(-148deg)']);
  });

  it('sweeps between bearings instead of teleporting', () => {
    const rule = /\.bs \.bs-aim\s*\{([^}]*)\}/.exec(css);
    // Transform only — a transition on anything else would put a phone drawing
    // twenty towers back on the layout path every frame.
    expect(rule[1]).toMatch(/transition:\s*transform\s/);
  });
});

/**
 * ── AN UPGRADE HAS TO SHOW ──────────────────────────────────────────────────
 *
 * THE REQUEST: "can we make the troops/defences visually change when you
 * upgrade them? Like a tower might get a second missile."
 *
 * base.js has called the tiers Rough, Stone, Bronze, Silver and Gold since the
 * catalogue was written, and until now the only thing that changed when you
 * poured two million coins into a tower was the colour of the thin frame round
 * its button. A base somebody had spent a month on looked exactly like the one
 * the game hands out on day one.
 *
 * Two things have to hold at once, and they pull against each other: every
 * building has to LOOK different as it climbs, and every building has to stay
 * ITSELF while it does. A tier that repaints the body wins the first and loses
 * the second — see what it did to the troops, in troopArt's own file.
 */
describe('a building wearing its upgrades', () => {
  const atTier = (type, tier) => render(
    <BuildingArt type={type} targets={BUILDINGS[type]?.targets} tier={tier} />)
    .container.innerHTML;

  it('DRAWS EVERY BUILDING DIFFERENTLY AT THE TOP OF ITS LADDER', () => {
    // The whole request, as one assertion over the whole catalogue. A building
    // added later with no tier treatment fails here rather than shipping as
    // the one thing on the board that never changes.
    const same = BUILD_MENU.filter(t => atTier(t, 1) === atTier(t, 5));
    expect(same, `these look identical at Rough and at Gold: ${same.join(', ')}`).toEqual([]);
  });

  it('CHANGES MORE THAN ONCE ON THE WAY UP', () => {
    // Five tiers that produce two pictures is a ladder with one rung in it.
    // Three distinct drawings is the floor: something at Stone, something
    // later, and the top.
    const thin = BUILD_MENU
      .map(t => [t, new Set([1, 2, 3, 4, 5].map(n => atTier(t, n))).size])
      .filter(([, n]) => n < 3);
    expect(thin, `these barely change across five tiers: ${thin.map(([t, n]) => `${t}(${n})`).join(', ')}`)
      .toEqual([]);
  });

  it('KEEPS EVERY BUILDING RECOGNISABLE AS ITSELF AT GOLD', () => {
    // The failure the troops had first: the tier metal went round the whole
    // shell, and a maxed army came out as twenty identical gold blobs. A
    // building's own stone is what says which building it is, so it has to
    // survive to the top of the ladder.
    const lost = BUILD_MENU.filter(t => artFor(t) && !atTier(t, 5).includes(artFor(t).stone));
    expect(lost, `the tier painted over these: ${lost.join(', ')}`).toEqual([]);
  });

  it('DOES NOT SPEND THE TRIM, WHICH MEANS SOMETHING ELSE', () => {
    // The trim is what a defence can shoot — orange ground, blue air, green
    // both — and it is the fact that loses raids. A tier that took that
    // channel would be trading a fact for a decoration.
    for (const type of ['cannon', 'flak', 'eagle']) {
      const want = AIM[BUILDINGS[type].targets];
      for (const n of [1, 3, 5]) {
        expect(atTier(type, n), `${type} lost its aim colour at tier ${n}`).toContain(want);
      }
    }
  });

  it('KEEPS THE WALL CHEAP EVEN AT GOLD', () => {
    // Ninety of the hundred and fifty buildings on a full base, and a maxed
    // base is exactly where they are all at the top tier at once. One extra
    // rect is the entire budget.
    const shapes = (n) => render(<BuildingArt type="wall" tier={n} />)
      .container.querySelectorAll('*').length;
    expect(shapes(5), 'the gold wall got expensive').toBeLessThanOrEqual(6);
    expect(shapes(5) - shapes(1), 'a wall gained more than one shape').toBeLessThanOrEqual(2);
  });

  it('gives a second barrel to the heads that have a barrel', () => {
    // The change the request actually named. Counted rather than matched: the
    // twin is another rect of the same colour, so the only honest way to see
    // it is that there is one more shape than there was.
    const shapes = (type, n) => render(
      <BuildingArt type={type} targets={BUILDINGS[type].targets} tier={n} />)
      .container.querySelectorAll('.bs-turret > *').length;
    for (const type of ['cannon', 'sniper', 'wallGun', 'archerTower', 'flak']) {
      expect(shapes(type, 4), `${type} never grew a second barrel`)
        .toBeGreaterThan(shapes(type, 3));
    }
  });

  it('CARRIES THE LEVEL FROM THE BOARD ONTO THE SPRITE', () => {
    // The wiring, which is the half that unit tests above cannot see: both
    // sides can be perfect while the prop between them was never passed, and
    // then every building on a real base is drawn at Rough for ever.
    const one = render(<BaseGrid layout={[{ type: 'cannon', x: 2, y: 2, level: 1 }]} />)
      .container.querySelector('.bs').outerHTML;
    const maxed = render(<BaseGrid layout={[{ type: 'cannon', x: 2, y: 2, level: 15 }]} />)
      .container.querySelector('.bs').outerHTML;
    expect(maxed, 'the board draws a maxed tower exactly like a new one').not.toBe(one);
  });
});
