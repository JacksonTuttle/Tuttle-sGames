/**
 * alwaysRaidable.test.js — every base has a way in, however it is built.
 *
 * ── THE EXPLOIT A PLAYER FOUND ──────────────────────────────────────────────
 *
 * "We found out if people build to the limit then people can't get their base
 * attacked" — sent with a screenshot of a raid screen, a full army in reserve,
 * and 0% destroyed with nowhere to tap.
 *
 * Two things had to be true at once, and only one of them was a bug.
 *
 * THE RULE WAS ALREADY RIGHT. onDeployEdge says the border is legal "whatever
 * is built on it", written precisely so that a base packed wall to wall still
 * has somewhere for an attacker to stand. DEPLOY_CLEAR on its own can be
 * satisfied by nowhere at all.
 *
 * WHAT WAS WRONG WAS THAT NOBODY COULD REACH IT. BaseGrid draws every building
 * as a <button>, and a raid passes no onBuilding, so they render `disabled` — a
 * disabled button is still the hit-test target, and a click on one is dispatched
 * nowhere, not even to the grid beneath. So an edge cell with a wall on it was
 * a dead square, and a ring of walls was a base that could not be attacked. The
 * fix is one line of CSS; see Warfare.css.
 *
 * ── WHY THIS FILE ASSERTS THE GUARANTEE AND NOT THE FIX ─────────────────────
 *
 * The CSS line is the repair. The guarantee is "a base can always be raided",
 * and it is worth holding on its own because there is more than one way to take
 * it away — a clearance rule that grows, an edge rule that gets narrowed, a
 * board that gets bigger. Any of those would pass a test aimed at pointer
 * events and still hand somebody an invulnerable base.
 *
 * The hit-testing half cannot be tested here at all: jsdom has no layout engine
 * and no opinion about what a tap lands on. It was measured in headless
 * Chromium instead — elementFromPoint on a walled edge cell returns BUTTON.wf-b
 * without the fix and DIV.wf-grid with it — and what is held here is that the
 * CSS which makes that true is still present.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { GRID, BUILDINGS } from '../../../utils/warfare/base';
import { canDeployAt, onDeployEdge, blocksDeploy } from '../../../utils/warfare/raid';

/**
 * The worst case a player can actually build: a wall on every single cell.
 *
 * Deliberately beyond what the build limits allow. A test that used a legal
 * maximum would have to be retuned every time a limit moves, and would quietly
 * stop covering the case the moment somebody raised one.
 */
function packedSolid() {
  const out = [];
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) out.push({ type: 'wall', x, y, level: 1, hp: 100 });
  }
  return out;
}

/** Every cell centre on the board. */
function everyCell() {
  const out = [];
  for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) out.push([x + 0.5, y + 0.5]);
  return out;
}

describe('a base packed solid can still be raided', () => {
  const solid = packedSolid();

  it('LEAVES SOMEWHERE TO DEPLOY, with a wall on all 196 cells', () => {
    const legal = everyCell().filter(([x, y]) => canDeployAt(solid, x, y));
    expect(legal.length,
      'a base built wall to wall cannot be attacked at all — this is the exploit '
      + 'a player found, and the whole reason onDeployEdge exists')
      .toBeGreaterThan(0);
  });

  it('leaves the WHOLE BORDER, not one lucky square', () => {
    // A single legal cell would satisfy the test above and still be a base
    // nobody can raid in practice: one square, against a timer, with an army
    // that has to walk in single file. The guarantee is the ring.
    const border = everyCell().filter(([x, y]) =>
      x < 1 || y < 1 || x > GRID - 1 || y > GRID - 1);
    for (const [x, y] of border) {
      expect(canDeployAt(solid, x, y), `the border cell ${x},${y} is not deployable`)
        .toBe(true);
    }
    expect(border.length).toBe(GRID * 4 - 4);
  });

  it('still refuses the middle of a packed base, so the ring is a RING', () => {
    // The other half of the boundary. If everything were legal the first two
    // tests would pass on a build that had thrown the clearance rule away, and
    // the border would stop being a meaningful place to land.
    expect(canDeployAt(solid, GRID / 2, GRID / 2)).toBe(false);
  });

  it('holds for an empty board too, which is the other extreme', () => {
    expect(canDeployAt([], GRID / 2, GRID / 2)).toBe(true);
  });

  it('counts a destroyed building as no obstacle', () => {
    // blocksDeploy already says so; asserted because a raid in progress flattens
    // buildings, and the mid-raid board is the one an attacker actually taps on.
    const dead = packedSolid().map(b => ({ ...b, hp: 0 }));
    expect(dead.every(b => !blocksDeploy(b))).toBe(true);
    expect(canDeployAt(dead, GRID / 2, GRID / 2)).toBe(true);
  });

  it('keeps the edge rule keyed to the board, not to a typed-in 14', () => {
    // GRID has moved before. An edge rule with the old number baked in would
    // put the legal ring somewhere inside a bigger board, or off a smaller one.
    expect(onDeployEdge(0.5, GRID / 2)).toBe(true);
    expect(onDeployEdge(GRID - 0.5, GRID / 2)).toBe(true);
    expect(onDeployEdge(GRID / 2, GRID / 2)).toBe(false);
  });
});

describe('the way in is reachable, not just legal', () => {
  const css = readFileSync('src/pages/games/warfare/css/Warfare.css', 'utf8');

  it('DISABLED BUILDINGS DO NOT SWALLOW THE TAP', () => {
    /**
     * The actual bug. A raid passes no onBuilding, so BaseGrid renders every
     * building `disabled`, and a disabled <button> is the hit-test target while
     * dispatching no click anywhere — the grid's own listener never runs.
     *
     * Measured in headless Chromium, because this is hit testing and jsdom has
     * no view on it: without this rule elementFromPoint over a walled edge cell
     * returns BUTTON.wf-b and the grid's click listener does not fire; with it,
     * DIV.wf-grid and it does.
     */
    const rule = /\.wf-b:disabled\s*\{[^}]*pointer-events:\s*none/;
    expect(css, 'a disabled building is eating taps meant for the ground again, '
      + 'so a base ringed with walls cannot be raided')
      .toMatch(rule);
  });

  it('leaves an ENABLED building tappable, or the editor stops working', () => {
    // The fix must not reach buildings that carry an onTap: in the editor they
    // are selected and dragged, and pointer-events: none on those would be a
    // base nobody can edit — the same bug pointing the other way.
    //
    // Scoped to selectors that actually target a BUILDING. Plenty of other
    // things in this stylesheet are rightly transparent to a pointer — the
    // troops, the shots, and .wf-nodrop, the shaded overlay that draws the
    // no-deploy zone and is aria-hidden decoration. Flagging those was the
    // first version of this test and it failed on a rule that is correct.
    const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [...bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .map(m => ({ sel: m[1].trim(), body: m[2] }));
    const onBuildings = rules
      .filter(r => /pointer-events:\s*none/.test(r.body))
      .flatMap(r => r.sel.split(',').map(x => x.trim()))
      .filter(sel => /\.wf-b\b/.test(sel));
    expect(onBuildings.length,
      'no rule turns pointer events off for a building at all — the disabled '
      + 'case is what makes a walled base raidable')
      .toBeGreaterThan(0);
    for (const sel of onBuildings) {
      expect(sel, `${sel} switches pointer events off for buildings that are `
        + 'still interactive, so the editor cannot select or drag them')
        .toMatch(/:disabled|\.ghost/);
    }
  });

  it('and BUILDINGS still knows what a wall is, which the packing test leans on', () => {
    expect(BUILDINGS.wall, 'the wall type is gone, so packedSolid() builds nothing')
      .toBeTruthy();
  });
});
