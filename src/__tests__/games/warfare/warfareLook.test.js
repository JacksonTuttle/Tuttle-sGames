/**
 * warfareLook.test.js — three things about Turtle Warfare that were WRONG ON
 * SCREEN while every model test passed.
 *
 * All three are the same class of bug and it is the one this repo keeps
 * hitting: the numbers were right and the pixels were not. None of them could
 * have been caught by asserting on a rendered DOM either, because jsdom has no
 * layout engine — they were found by screenshotting the real thing in
 * headless Chromium and looking at it. What is pinned here is the CAUSE of
 * each, in a form a test can hold.
 *
 *   1. THE WALKTHROUGH'S BASE WAS A 110px THUMBNAIL. `.wf-grid` sizes off its
 *      wrapper, and the wrapper declared no width — which is invisible in
 *      normal flow, where a block fills its parent anyway, and collapses to
 *      almost nothing inside a flex column with `align-items: center`. The
 *      walkthrough is exactly such a column, so the scene meant to show a
 *      player what a base looks like showed a smudge of overlapping emoji.
 *
 *   2. BUTTON TEXT DOUBLED AND OVERLAPPED after moving a building. `.tt-btn`
 *      had `transition: 0.15s ease` — no property named, which means `all`,
 *      which includes WIDTH. A button whose label grows ("Move" becoming
 *      "Cancel move") then spends 150ms with the long text drawn inside the
 *      short box, spilling over its neighbour and shoving the row about.
 *
 *   3. A GENERATED BASE SAT IN THE TOP THIRD of the grid with half the board
 *      empty. The interior was filled by scanning rows from a random offset
 *      and stopping the moment it had placed enough — so the sparser the base,
 *      the earlier it stopped and the more lopsided it came out. Worst for
 *      Easy, which is the one the walkthrough sends you to raid.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import { makeAiBase } from '../../../utils/warfare/aiBases';
import { GRID, BUILDINGS, layoutOf } from '../../../utils/warfare/base';

/**
 * COMMENTS ARE STRIPPED FIRST, and this is not housekeeping: the comment
 * explaining each of these fixes quotes the BROKEN declaration verbatim, so a
 * parser that reads raw source finds `transition: 0.15s ease` in the prose
 * above the rule and fails a file that is correct. It did, immediately.
 */
const read = (p) => fs.readFileSync(p, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** One rule's body, by selector, from a stylesheet source. */
function ruleBody(css, selector) {
  const i = css.indexOf(`\n${selector} {`);
  if (i < 0) return null;
  const start = css.indexOf('{', i);
  return css.slice(start + 1, css.indexOf('}', start));
}

describe('the base grid can be drawn at a readable size', () => {
  const css = read('src/pages/games/warfare/css/Warfare.css');

  it('GIVES THE GRID WRAPPER A WIDTH, so a flex column cannot collapse it', () => {
    // `max-width` alone is not a width. Inside `align-items: center` the
    // wrapper takes its fit-content size, and its only child sizes off the
    // wrapper — so it resolves to a thumbnail.
    const body = ruleBody(css, '.wf-grid-wrap');
    expect(body, '.wf-grid-wrap is gone or was renamed').toBeTruthy();
    expect(body, 'no width, so the grid collapses wherever it is centred')
      .toMatch(/(^|[;\s])width:\s*100%/);
  });

  it('still caps how big it gets, so a desktop does not draw a wall-sized base', () => {
    expect(ruleBody(css, '.wf-grid-wrap')).toMatch(/max-width:\s*\d+px/);
  });
});

/**
 * ── THE PHANTOM BUTTON, AND WHY THE FIRST FIX MISSED IT ─────────────────────
 *
 * After moving a building, the editor showed two overlapping buttons: a real
 * one reading "Move" and a clipped one beside it reading "move".
 *
 * The first attempt blamed `transition: all` animating width — which IS a real
 * defect and is still fixed below, but it was the wrong culprit: two
 * screenshots seconds apart both showed the phantom, and a 150ms animation
 * does not persist.
 *
 * MEASURED IN A REAL BROWSER instead of reasoned about. The same button, at
 * the same x, is 95px wide as "Cancel move" and 53px as "Move" — it shrinks in
 * place and gives up 42px, which is exactly where the tail of the longer label
 * sat. Something was leaving that strip painted, and the bar it lives in is
 * `position: sticky` with `backdrop-filter` — the combination that leaves
 * stale composited tiles in iOS Safari, because the backdrop is snapshotted
 * and not re-invalidated when the content above it resizes.
 *
 * Two things are held here, because either alone would have fixed it and both
 * are worth keeping: nothing for a stale tile to expose (the button keeps its
 * width), and nothing doing the caching (no backdrop-filter on the sticky bar).
 */
describe('the editor toolbar cannot leave a phantom behind', () => {
  const css = read('src/pages/games/warfare/css/Warfare.css');

  it('KEEPS NO BACKDROP-FILTER ON THE STICKY BAR', () => {
    const body = ruleBody(css, '.wf-edit-top');
    expect(body, '.wf-edit-top is gone or was renamed').toBeTruthy();
    expect(body, 'sticky + backdrop-filter is what cached the stale tile')
      .not.toMatch(/backdrop-filter/);
    expect(body, 'it is still sticky, so the background has to stand on its own')
      .toMatch(/position:\s*sticky/);
  });

  it('PAINTS THAT BAR OPAQUE, since there is no blur holding it up any more', () => {
    const body = ruleBody(css, '.wf-edit-top');
    const bg = body.match(/background:\s*([^;]+);/);
    expect(bg, '.wf-edit-top has no background at all').toBeTruthy();
    expect(bg[1], 'a translucent toolbar over a gradient, with the blur removed')
      .not.toMatch(/rgba|transparent/);
  });

  it('GIVES THE LABEL-CHANGING BUTTON A STEADY WIDTH', () => {
    // "Move" and "Cancel move" are one control. If its box resizes, the row
    // reflows and there is a strip for a phantom to sit in.
    expect(ruleBody(css, '.wf-btn-steady'),
      'nothing stops the Move button resizing when its label changes')
      .toMatch(/min-width:/);
  });

  it('puts that class on the button that actually changes label', () => {
    const jsx = fs.readFileSync('src/pages/games/warfare/TurtleWarfareGame.jsx', 'utf8');
    const i = jsx.indexOf("'Cancel move' : 'Move'");
    expect(i, 'the Move/Cancel move button is gone or was reworded')
      .toBeGreaterThan(-1);
    // The class has to be on THIS button, not merely defined somewhere.
    expect(jsx.slice(Math.max(0, i - 600), i),
      'the steady-width class is not on the button whose label changes')
      .toMatch(/wf-btn-steady/);
  });
});

/**
 * ── THE BUILD TRAY SWIPES SIDEWAYS ──────────────────────────────────────────
 *
 * It was a wrapping grid, chosen so the whole catalogue could be taken in at a
 * glance rather than swiped through. That reasoning held while the tray was
 * five tiles. It is a dozen by Headquarters 3 and grows with every unlock, so
 * the rows multiplied and pushed the tray off the bottom — and reaching the
 * buildings by scrolling the PAGE takes the board out of view at the same
 * time, which is the exact thing the edit screen exists to prevent.
 *
 * The board's height cap moved with it: `52vh` was sized for two wrapped rows,
 * and one row of taller tiles left the tray 42px below the fold on a short
 * phone. Measured at 47vh it lands exactly on the fold, and it does not bind
 * at all on a tall phone.
 */
describe('the build tray scrolls sideways, not down', () => {
  const css = read('src/pages/games/warfare/css/Warfare.css');
  const tray = () => ruleBody(css, '.wf-edit-tray');

  it('SCROLLS ON X AND NOT ON Y', () => {
    expect(tray(), '.wf-edit-tray is gone or was renamed').toBeTruthy();
    expect(tray(), 'nothing lets it scroll sideways').toMatch(/overflow-x:\s*auto/);
    // Without this a sideways drag can turn into a vertical one mid-swipe.
    expect(tray(), 'it can still scroll vertically').toMatch(/overflow-y:\s*hidden/);
  });

  it('DOES NOT WRAP INTO ROWS, which is the thing being replaced', () => {
    expect(tray(), 'it is a wrapping grid again').not.toMatch(/grid-template-columns/);
    expect(tray(), 'it wraps, so it is still growing downwards').not.toMatch(/flex-wrap:\s*wrap/);
  });

  it('GIVES THE TILES A FIXED WIDTH, so the last one is clipped', () => {
    // A fitted fraction (`1fr`, or `width: 100%`) makes the row end exactly on
    // the edge, and a row that ends flush looks finished. A half tile hanging
    // off the right is the only thing saying there is more.
    const tile = ruleBody(css, '.wf-edit-tray .wf-tray-btn');
    expect(tile, 'the tray tile rule is gone').toBeTruthy();
    expect(tile).toMatch(/width:\s*\d+px/);
    expect(tile, 'a fitted tile ends the row flush and hides that it scrolls')
      .not.toMatch(/width:\s*100%/);
  });

  it('leaves the board a cap that fits one row of tray under it', () => {
    const board = ruleBody(css, '.wf-edit-top .wf-grid-wrap');
    const m = board.match(/max-width:\s*min\(([^)]*)\)/);
    expect(m, 'the board lost its viewport-height cap').toBeTruthy();
    const vh = Number((m[1].match(/(\d+)vh/) || [])[1]);
    expect(vh, 'no vh cap, so a tall board can push the tray off a short phone')
      .toBeGreaterThan(0);
    expect(vh, 'still sized for the two wrapped rows the tray no longer has')
      .toBeLessThanOrEqual(48);
  });
});

describe('the troop picker scrolls sideways too', () => {
  const css2 = read('src/pages/games/warfare/css/Warfare.css');
  const army = () => ruleBody(css2, '.wf-army');

  it('SCROLLS ON X AND NOT ON Y', () => {
    expect(army(), '.wf-army is gone or was renamed').toBeTruthy();
    expect(army(), 'nothing lets it scroll sideways').toMatch(/overflow-x:\s*auto/);
    expect(army(), 'it can still scroll vertically').toMatch(/overflow-y:\s*hidden/);
  });

  it('DOES NOT WRAP — the roster is twenty troops at the top level', () => {
    expect(army(), 'it wraps, so it still grows downwards').not.toMatch(/flex-wrap:\s*wrap/);
  });

  it('DOES NOT CENTRE A ROW THAT CAN OVERFLOW', () => {
    // A centred flex row whose content overflows puts its first items off the
    // left edge, where no amount of scrolling reaches them. Left-aligned is
    // the version you can actually get to every troop in.
    expect(army(), 'centred, so the first troops become unreachable')
      .not.toMatch(/justify-content:\s*center/);
  });

  it('gives the tiles a fixed width, so the last one is clipped', () => {
    expect(ruleBody(css2, '.wf-army-btn')).toMatch(/width:\s*\d+px/);
  });
});

describe('buttons do not animate their own layout', () => {
  const css = read('src/pages/games/turtle/TurtleTycoon.css');
  const body = ruleBody(css, '.tt-btn');

  it('NAMES THE PROPERTIES IT TRANSITIONS — never `all`', () => {
    expect(body, '.tt-btn is gone or was renamed').toBeTruthy();
    const m = body.match(/transition:\s*([^;]+);/);
    expect(m, '.tt-btn lost its transition entirely').toBeTruthy();
    const value = m[1].replace(/\s+/g, ' ').trim();
    // A bare duration is shorthand for `all`, which is the actual bug: it is
    // not spelled "all" anywhere, it is spelled by leaving the property out.
    expect(value, `\`transition: ${value}\` animates every property, width included`)
      .not.toMatch(/(^|[,\s])all[\s,]|^\d/);
  });

  it('ANIMATES NOTHING THAT MOVES THE LAYOUT', async () => {
    const value = body.match(/transition:\s*([^;]+);/)[1];
    for (const prop of ['width', 'height', 'padding', 'margin', 'font-size', 'flex']) {
      expect(value, `${prop} is a layout property and must not animate`)
        .not.toMatch(new RegExp(`(^|[,\\s])${prop}[\\s,]`));
    }
  });
});

/**
 * Where the inside of a generated base sits.
 *
 * Measured on the NON-WALL buildings on purpose. The wall ring reaches the
 * edges by definition, so a bounding box over everything is symmetric even
 * when every building it is supposed to protect is jammed against one side —
 * which is precisely what was happening, and precisely why a whole-layout
 * check would have passed the broken generator.
 */
function offset(base) {
  const inner = layoutOf(base).filter(b => b.type !== 'wall');
  if (!inner.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (const b of inner) {
    const s = BUILDINGS[b.type].size;
    x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + s); y1 = Math.max(y1, b.y + s);
  }
  return { dx: Math.abs(x0 - (GRID - x1)), dy: Math.abs(y0 - (GRID - y1)) };
}

describe('a generated base is built around the middle', () => {
  // Two cells, measured: across 540 bases the worst any of them manages is 2,
  // and the old row-scan put the walkthrough's target out by 3 vertically.
  const SLACK = 2;

  it('CENTRES EVERY TIER, AT EVERY HEADQUARTERS LEVEL', () => {
    const bad = [];
    for (const tier of ['easy', 'medium', 'hard']) {
      for (let s = 0; s < 40; s += 1) {
        for (const hq of [3, 5, 8]) {
          const o = offset(makeAiBase(s * 977 + 13, tier, hq));
          if (o && Math.max(o.dx, o.dy) > SLACK) {
            bad.push(`${tier} hq${hq} seed${s}: off by ${o.dx},${o.dy}`);
          }
        }
      }
    }
    expect(bad, `bases built against one edge:\n${bad.slice(0, 8).join('\n')}`).toEqual([]);
  });

  it('IS WORST FOR A SPARSE BASE, so that is the one named', () => {
    // An Easy base is under-built, which is what made the old scan stop early
    // and leave the bottom half of the board bare. It is also the base the
    // walkthrough hands a new player to raid, so it is the first base most
    // people ever look at.
    const o = offset(makeAiBase(19260514, 'easy', 5));
    expect(o.dy, 'the walkthrough target sits high on the board').toBeLessThanOrEqual(SLACK);
    expect(o.dx).toBeLessThanOrEqual(SLACK);
  });

  it('WALLS ALL FOUR SIDES WHEN IT CANNOT AFFORD A WHOLE RING', () => {
    // The ring is laid in a fixed order and cut off when the allowance runs
    // out, so the order is what a half-funded ring looks like. Laying each
    // side from one end put every wall it could afford near one corner. The
    // centroid of the walls is the cheapest way to say "not all bunched in
    // one place" — a ring, whole or dotted, has its centre in the middle.
    const mid = (GRID - 1) / 2;
    const bad = [];
    for (const tier of ['easy', 'medium', 'hard']) {
      for (let s = 0; s < 30; s += 1) {
        const walls = layoutOf(makeAiBase(s * 631 + 5, tier, 4)).filter(b => b.type === 'wall');
        if (walls.length < 8) continue;
        const cx = walls.reduce((t, b) => t + b.x, 0) / walls.length;
        const cy = walls.reduce((t, b) => t + b.y, 0) / walls.length;
        if (Math.abs(cx - mid) > SLACK || Math.abs(cy - mid) > SLACK) {
          bad.push(`${tier} seed${s}: walls centred on ${cx.toFixed(1)},${cy.toFixed(1)}`);
        }
      }
    }
    expect(bad, `walls bunched to one side:\n${bad.slice(0, 8).join('\n')}`).toEqual([]);
  });

  it('does not stack everything on one square to achieve it', () => {
    // The cheap way to pass the check above is to place nothing at all, or to
    // pile it into the centre. Both are worse bases than the lopsided one.
    const b = makeAiBase(19260514, 'easy', 5);
    const inner = layoutOf(b).filter(x => x.type !== 'wall');
    expect(inner.length, 'the interior is empty').toBeGreaterThan(3);
    const spread = new Set(inner.map(x => `${x.x},${x.y}`));
    expect(spread.size, 'every building landed on the same square').toBe(inner.length);
  });
});

/**
 * THE KEEP-OUT PATCH, and the two ways of drawing it that render beautifully
 * and mean the wrong thing.
 *
 * It is one box per standing building, grown by the clearance, and on a walled
 * base those boxes overlap constantly. Both hazards come out of that overlap.
 */
describe('the ground a raider may not land on', () => {
  const css = read('src/pages/games/warfare/css/Warfare.css');

  it('FADES THE WRAPPER, NOT THE BOXES, so overlaps do not draw a map of the walls', () => {
    // Semi-transparent boxes stacked on each other are DARKER where they lap.
    // On a base ringed in ninety bricks that is ninety overlaps, and the patch
    // stops being a patch: it becomes a picture of where the walls are, drawn
    // in shades of black, which is a rule nobody can read off a board.
    //
    // A wrapper with an opacity is flattened before its alpha is applied, so
    // the union is uniform however many boxes went into it. That only holds
    // while the boxes themselves are opaque.
    const wrap = ruleBody(css, '.wf-nodrop');
    expect(wrap, '.wf-nodrop is gone or was renamed').toBeTruthy();
    expect(wrap, 'the fade is not on the wrapper, so overlapping halos stack')
      .toMatch(/opacity:\s*0?\.\d+/);
    const box = ruleBody(css, '.wf-nodrop > span');
    expect(box, '.wf-nodrop > span is gone or was renamed').toBeTruthy();
    const bg = /background:\s*([^;]+)/.exec(box);
    expect(bg, 'the boxes have no fill at all').toBeTruthy();
    expect(bg[1], 'a see-through box stacks at every overlap — put the alpha on the wrapper')
      .not.toMatch(/rgba|hsla|transparent/);
  });

  it('CLIPS THE PATCH INSTEAD OF INSETTING IT, so the halos stay on their buildings', () => {
    // The rim is legal whatever is built on it, so the shading must stop short
    // of it. Insetting the wrapper would do that AND move the origin its
    // children are positioned against — every halo would slide off the
    // building it belongs to, by exactly the inset, in a way that looks like a
    // plausible base until you compare it with where the taps are refused.
    const wrap = ruleBody(css, '.wf-nodrop');
    expect(wrap, 'the patch is inset, which shifts every halo off its building')
      .toMatch(/(^|\s)inset:\s*0\s*;/);
    expect(wrap, 'nothing keeps the shading off the rim').toMatch(/clip-path:\s*inset\(/);
  });

  it('does not swallow taps', () => {
    // It sits over the board, and the board is one big tap target. Without
    // this the patch eats every deploy aimed near the base — including the
    // legal ones just outside it.
    expect(ruleBody(css, '.wf-nodrop')).toMatch(/pointer-events:\s*none/);
  });
});

/**
 * ── THE UPGRADE BUTTON THAT COLLAPSED INTO A COLUMN ─────────────────────────
 *
 * Reported as "the upgrade is kinda weird looking", and it was: "Upgrade ·
 * 1,220" came out stacked four words tall in a narrow strip at the edge of
 * the screen, with the row three times the height it needed.
 *
 * A CLASS COLLISION, not a missing style. The row was given `.wf-acts` on the
 * way in — the class that makes two buttons SHARE a row evenly, by way of
 * `flex: 1 1 0; min-width: 0`. That is right for "Edit base" beside "Show all
 * ranges" and wrong here, where the button sits next to a label that grows: a
 * building's name, its level, its tier and when it next changes look. The
 * label took the width, the button was the only thing able to give it up, and
 * `min-width: 0` let it give up all of it.
 *
 * The lesson is the reusable half: a utility class that says "share the row"
 * is not a class that says "this is a row with buttons in it".
 */
describe('the selected building row on the base tab', () => {
  const css = read('src/pages/games/warfare/css/Warfare.css');
  const jsx = fs.readFileSync('src/pages/games/warfare/TurtleWarfareGame.jsx', 'utf8');

  it('DOES NOT LET THE BUTTON SHRINK, whatever the label says', () => {
    const body = ruleBody(css, '.wf-sel-row .tt-btn');
    expect(body, '.wf-sel-row .tt-btn is gone or was renamed').toBeTruthy();
    expect(body, 'the button can still be squeezed by a long building name')
      .toMatch(/flex:\s*0\s+0\s+auto/);
    expect(body, 'the price can still be broken across lines')
      .toMatch(/white-space:\s*nowrap/);
  });

  it('KEEPS THE SHARE-THE-ROW CLASS OFF IT', () => {
    // `.wf-acts` sets `flex: 1 1 0; min-width: 0` at two classes deep, so it
    // beats anything `.wf-sel-row` says on its own. Fixing this by adding
    // more CSS would leave the collision in place and the next row to reuse
    // the class would hit it again.
    const acts = ruleBody(css, '.wf-row.wf-acts .tt-btn');
    expect(acts, 'the class this collided with is gone — check this still applies')
      .toMatch(/min-width:\s*0/);
    const row = /<div className="wf-row([^"]*)wf-sel-row([^"]*)"/.exec(jsx);
    expect(row, 'the selected-building row is gone or was renamed').toBeTruthy();
    expect(`${row[1]}${row[2]}`, 'the row carries the share-the-row class again')
      .not.toMatch(/wf-acts/);
  });

  it('puts the refusal where the button was, so the row does not jump', () => {
    // Tapping from an upgradeable building to a capped one swaps the button
    // for a sentence. Left-aligning one and right-aligning the other moves
    // the whole row under the thumb that is tapping through them.
    expect(ruleBody(css, '.wf-sel-row .tt-btn')).toMatch(/margin-left:\s*auto/);
    expect(ruleBody(css, '.wf-sel-row > span:not(.wf-edit-what)'),
      'the blocked reason does not sit where the button does')
      .toMatch(/margin-left:\s*auto/);
  });
});
