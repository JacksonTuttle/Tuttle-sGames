/**
 * BaseGrid — one grid, three jobs: your base, a target's base, and the battle.
 *
 * ONE COMPONENT FOR ALL THREE, because the alternative is three renderers that
 * drift. A base that looks one way in the editor and another way under attack
 * is a base nobody can plan, and the moment they differ the player is being
 * asked to defend a layout they were never shown.
 *
 * DIVS RATHER THAN A CANVAS. A canvas would draw faster and be untestable: the
 * whole point of keeping the sim pure is that a test can run a battle and check
 * what happened, and that only pays off if the screen is inspectable too. At
 * 144 cells and a few dozen sprites this is nowhere near the point where the
 * difference is felt on a phone.
 *
 * Everything is positioned in PERCENTAGES of the grid, so the same markup fits
 * a 320px phone and a desktop without a second set of numbers.
 */
import { useRef } from 'react';
import {
  GRID, BUILDINGS, clampLevel, tierOf, maxLevelOf, isConcealed,
} from '../../../utils/warfare/base';
import {
  DRAG_START_PX, startedDragging, pointerCell, dragOrigin,
} from '../../../utils/warfare/dragMove';
import { TROOPS, SHOT_MS, blocksDeploy, DEPLOY_CLEAR } from '../../../utils/warfare/raid';
import TroopArt from './TroopArt';
import BuildingArt from './BuildingArt';
import './css/Warfare.css';

const pc = (n) => `${(n / GRID) * 100}%`;

/**
 * A building. `hp`/`maxHp` are only present during a battle, and their absence
 * is what tells the editor from the fight — no separate mode flag to get wrong.
 */
function Building({ b, selected, onTap, onGrab, ghost, bad, firing, lifted }) {
  const d = BUILDINGS[b.type];
  if (!d) return null;
  const hurt = typeof b.hp === 'number' && typeof b.maxHp === 'number';
  const dead = hurt && b.hp <= 0;
  const frac = hurt && b.maxHp ? Math.max(0, b.hp / b.maxHp) : 1;
  // The tier is drawn as a FRAME rather than as the fill, because the fill
  // already says what kind of building this is — which is what a raider reads
  // first — and two meanings on one channel costs more than it buys.
  const lvl = clampLevel(b.level);
  const tier = tierOf(lvl, b.type);
  return (
    <button
      type="button"
      className={`wf-b wf-b-${d.kind}${selected ? ' on' : ''}${dead ? ' dead' : ''}${ghost ? ' ghost' : ''}${bad ? ' bad' : ''}${firing ? ' firing' : ''}`
        + `${lifted ? ' lifted' : ''} wf-t${tier}${lvl >= maxLevelOf(b.type) ? ' maxed' : ''}`}
      style={{ left: pc(b.x), top: pc(b.y), width: pc(d.size), height: pc(d.size) }}
      onClick={onTap ? (e) => { e.stopPropagation(); onTap(); } : undefined}
      onPointerDown={onGrab}
      disabled={!onTap}
      aria-label={`${d.name} level ${lvl}`}
    >
      <BuildingArt type={b.type} targets={d.targets} dead={dead} aim={b.aim} tier={tier} />
      {!dead && <span className="wf-b-lvl">{lvl}</span>}
      {/* A damage bar only while it is being damaged. A building at full health
          in the editor showing an empty bar reads as broken. */}
      {hurt && frac < 1 && !dead && (
        <span className="wf-b-hp"><span style={{ width: `${frac * 100}%` }} /></span>
      )}
    </button>
  );
}

/**
 * HOW FAR A DEFENCE ACTUALLY SHOOTS, drawn on the board.
 *
 * The catalogue has twenty defences whose ranges run from 2.2 cells to 10, and
 * until this existed the only way to find out was to build one and get raided.
 * A player placing a Longshot Perch could not see that it covers most of the
 * board, or that a Catapult has a hole under it they were about to put their
 * Treasury in.
 *
 * COLOURED BY WHAT IT CAN SHOOT AT, because that is the other half of the same
 * question and the one that loses raids: a ring that covers your whole base is
 * worth nothing against fliers if every tower drawing it is ground-only.
 *
 * The blind spot is drawn as its own inner ring. A Catapult's reach is a
 * doughnut, not a circle, and drawing it as a circle would be a lie in exactly
 * the place somebody is deciding where to stand.
 */
function RangeRing({ b, faint }) {
  const d = BUILDINGS[b.type];
  if (!d || d.kind !== 'defence') return null;
  const r = d.range[clampLevel(b.level) - 1];
  const cx = b.x + d.size / 2;
  const cy = b.y + d.size / 2;
  const box = (rad) => ({
    left: pc(cx - rad), top: pc(cy - rad), width: pc(rad * 2), height: pc(rad * 2),
  });
  const kind = d.targets || 'ground';
  return (
    <>
      <span className={`wf-range wf-range-${kind}${faint ? ' faint' : ''}`}
        style={box(r)} aria-hidden="true" />
      {d.minRange > 0 && (
        <span className={`wf-range wf-range-blind${faint ? ' faint' : ''}`}
          style={box(d.minRange)} aria-hidden="true" />
      )}
    </>
  );
}

/**
 * A troop on the board.
 *
 * WHAT IT IS DOING COMES FROM THE SIM, not from watching it move. `hitting`
 * and `face` are set in raid.js at the exact branch that decided them, so the
 * animation cannot disagree with the fight — a renderer inferring "it must be
 * attacking, it stopped moving" would be a second, worse copy of the rules,
 * and it would be wrong for every troop that is merely frozen by a Frost Post.
 */
function Troop({ t, hit }) {
  const d = TROOPS[t.type];
  if (!d || t.hp <= 0) return null;
  const frac = Math.max(0, t.hp / t.maxHp);
  return (
    <span className={`wf-t${hit ? ' hit' : ''}`} style={{ left: pc(t.x), top: pc(t.y) }}>
      <TroopArt id={t.type} state={t.hitting ? 'attack' : 'walk'} facing={t.face ?? 1}
        tier={tierOf(t.lvl)} />
      {frac < 1 && <span className="wf-t-hp"><span style={{ width: `${frac * 100}%` }} /></span>}
    </span>
  );
}

/**
 * WHAT IS SHOOTING WHAT, drawn as beams over the board.
 *
 * The most-asked question about this game was "what is attacking my troops",
 * and it was a fair question: the sim applied damage silently, so a raid
 * looked like troops walking into a base and evaporating for no visible
 * reason. Every number was right and none of them were on screen.
 *
 * AN SVG OVERLAY rather than rotated divs. A beam is a line between two
 * arbitrary points, which in divs means computing a length and an angle per
 * shot and getting the transform origin right; in SVG it is two coordinate
 * pairs. The viewBox is the grid itself, so the same numbers the sim uses go
 * straight in with no conversion — and a conversion is exactly where a beam
 * ends up pointing at the wrong troop.
 */
function Shots({ shots }) {
  if (!shots.length) return null;
  return (
    <svg className="wf-shots" viewBox={`0 0 ${GRID} ${GRID}`} preserveAspectRatio="none"
      aria-hidden="true">
      {shots.map((s, i) => (
        <g key={`${s.fromId}-${s.at}-${i}`}>
          {/* An aura is a ring at the tower, not a beam — it hits everything in
              range at once, and drawing that as one line per troop merged into
              a blob that hid the troops it was hitting. */}
          {s.aura ? (
            <circle className={`wf-shot-aura wf-shot-${s.kind}`}
              cx={s.x1} cy={s.y1} r={s.aura} />
          ) : (
            <>
              {/* The splash radius, so a Catapult reads as a shell rather than
                  as a beam that mysteriously hurt four troops. */}
              {s.splash > 0 && (
                <circle className={`wf-shot-splash wf-shot-${s.kind}`}
                  cx={s.x2} cy={s.y2} r={s.splash} />
              )}
              <line className={`wf-shot wf-shot-${s.kind}${s.chain ? ' chain' : ''}`}
                x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} />
              <circle className={`wf-shot-hit wf-shot-${s.kind}`}
                cx={s.x2} cy={s.y2} r={0.16} />
            </>
          )}
        </g>
      ))}
    </svg>
  );
}

/**
 * THE GROUND YOU MAY NOT LAND ON, drawn as one dark patch.
 *
 * The rule is a clearance now rather than a rectangle — stay a block off
 * anything standing — and a clearance has a shape you cannot describe in a
 * sentence a player will read mid-raid. So it is not described: the illegal
 * ground is shaded and everything else is fair, which takes no reading at all.
 *
 * ONE BOX PER BUILDING, GROWN BY THE CLEARANCE. The boxes overlap constantly —
 * on a walled base, every brick's halo laps the two beside it — so the fade
 * lives on the WRAPPER rather than on the boxes. A wrapper with an opacity is
 * flattened before the alpha is applied, which is what makes forty overlapping
 * halos read as one patch instead of a stack of ever-darker squares.
 *
 * The clip is the other half of the rule: the outermost band is legal whatever
 * is built on it, so the shading never reaches it — see onDeployEdge.
 *
 * Traps are absent because they do not hold troops off, and drawn ground round
 * a hidden trap would be a drawing of the trap — see blocksDeploy.
 */
function NoDropZone({ layout }) {
  return (
    <div className="wf-nodrop" aria-hidden="true">
      {layout.map((b, i) => {
        if (!blocksDeploy(b)) return null;
        const size = BUILDINGS[b.type]?.size || 1;
        return (
          <span key={`nd-${b.type}-${b.x}-${b.y}-${i}`} style={{
            left: pc(b.x - DEPLOY_CLEAR), top: pc(b.y - DEPLOY_CLEAR),
            width: pc(size + DEPLOY_CLEAR * 2), height: pc(size + DEPLOY_CLEAR * 2),
          }} />
        );
      })}
    </div>
  );
}

/**
 * @param layout    buildings to draw — plain ones, or sim ones with hp
 * @param troops    live troops, during a battle
 * @param onCell    tapping empty ground; gets grid coordinates
 * @param onBuilding tapping a building; gets its index
 * @param selected  index of the highlighted building
 * @param ghost     a building being placed, drawn semi-transparent
 * @param ghostBad  the ghost is somewhere it cannot go — drawn as a refusal
 * @param conceal   hide traps that have not gone off — see isHidden
 * @param shots     what fired at what this instant, drawn as beams
 * @param now       the sim clock, for ageing the hit flash
 * @param showRanges draw every defence's reach at once, for planning cover
 * @param deployable shades the ground troops may not land on
 * @param onDragTo  a building is being dragged; gets (index, x, y) as it moves
 * @param onDragEnd the finger came up; gets (index, x, y) — commit or refuse
 * @param dragging  index of the building currently in the air, or -1
 */
export default function BaseGrid({
  layout = [], troops = [], shots = [], now = 0, onCell, onBuilding,
  selected = -1, ghost = null, ghostBad = false, showRanges = false,
  conceal = false, deployable = false, label,
  onDragTo, onDragEnd, dragging = -1,
}) {
  // Which towers are mid-shot, so the thing that fired lights up as well as
  // the beam. Half of "what is attacking me" is finding the tower.
  const firing = new Set(shots.map(s => s.fromId));
  // Whether a troop was hit recently is read off the STAMP the sim puts on it,
  // not off the shot's coordinates. A shot is frozen where it landed and the
  // troop keeps walking, so matching the two by position is a comparison that
  // essentially never succeeds — the flash would simply never appear, and
  // nothing about the code would look wrong.
  // Where a tap landed, in grid coordinates. Read off the element's own box
  // rather than from a stored size, so it stays right through a rotation or a
  // keyboard opening and closing — the two things that resize a phone mid-tap.
  const tap = (e) => {
    if (!onCell || swallowClick()) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * GRID;
    const y = ((e.clientY - r.top) / r.height) * GRID;
    if (x < 0 || y < 0 || x >= GRID || y >= GRID) return;
    onCell(x, y);
  };

  /**
   * ── DRAGGING A BUILDING ───────────────────────────────────────────────────
   *
   * The gesture lives here and the arithmetic lives in dragMove.js, which is
   * the only part a test can reach. What is here is the part that cannot be
   * tested in jsdom and therefore has to be kept small enough to read.
   *
   * IN A REF, NOT IN STATE. Nothing in this component re-renders from the
   * gesture — the ghost is the PARENT's, drawn from what onDragTo reports — so
   * putting the in-flight pointer in state would re-render the whole board on
   * every pointermove for no pixels. On a 14x14 grid with forty buildings that
   * is the difference between a drag that tracks the finger and one that lags
   * behind it.
   *
   * POINTER CAPTURE, so a fast drag that leaves the grid (or the finger sliding
   * off the phone's edge) still delivers its move and its up. Without it the
   * building is left stuck in the air with no way to put it down, which is a
   * far worse bug than a slightly inaccurate drop.
   */
  const drag = useRef(null);
  /**
   * A DRAG IS FOLLOWED BY A CLICK, and that click has to be swallowed.
   *
   * The browser fires `click` after pointerup even when the pointer travelled a
   * hundred pixels in between — it is the same gesture as far as it is
   * concerned. Left alone that click lands on the building and then bubbles to
   * the grid, and in the editor both of those mean something:
   *
   *   after a LEGAL drop   the building is re-selected. Harmless, and it looked
   *                        fine, which is why this was nearly missed.
   *   after a REFUSED drop the move is still live, so the click is read as
   *                        "tap the building again" — which cancels the move and
   *                        wipes the red ghost and the reason with it. The
   *                        player sees the building snap home and no
   *                        explanation, the one moment they most need one.
   *
   * One flag, cleared by whichever handler gets there first, so a genuine tap
   * immediately afterwards still works.
   */
  const justDragged = useRef(false);

  const grab = (i) => (e) => {
    // Only the primary contact. A second finger landing during a drag would
    // otherwise start a second one, and the two fight over the same ghost.
    if (!onDragTo || !onDragEnd || e.button > 0 || drag.current) return;
    const grid = e.currentTarget.parentElement;
    if (!grid) return;
    const b = layout[i];
    const at = pointerCell(e.clientX, e.clientY, grid.getBoundingClientRect(), GRID);
    drag.current = {
      i, grid, moved: false,
      startX: e.clientX, startY: e.clientY,
      // Where inside the building the finger landed, kept for the whole drag.
      grabDx: at.x - b.x, grabDy: at.y - b.y,
      size: BUILDINGS[b.type]?.size || 1,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const dragMove = (e) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved) {
      if (!startedDragging(e.clientX - d.startX, e.clientY - d.startY)) return;
      d.moved = true;
    }
    // The board must not scroll or rubber-band under a drag. touch-action in
    // the stylesheet stops most of it; this is the rest, and it is only ever
    // called once the gesture is definitely a drag — preventing default on a
    // press that turns out to be a tap would eat the tap.
    e.preventDefault();
    const at = pointerCell(e.clientX, e.clientY, d.grid.getBoundingClientRect(), GRID);
    const o = dragOrigin({ px: at.x, py: at.y, grabDx: d.grabDx, grabDy: d.grabDy, size: d.size, grid: GRID });
    d.last = o;
    onDragTo(d.i, o.x, o.y);
  };

  const dragUp = () => {
    const d = drag.current;
    drag.current = null;
    // Never moved far enough to be a drag — leave it alone and let the click
    // that follows do the selecting, exactly as before.
    if (!d || !d.moved) return;
    justDragged.current = true;
    const o = d.last || { x: layout[d.i].x, y: layout[d.i].y };
    onDragEnd(d.i, o.x, o.y);
  };

  /** True once, immediately after a drag — see justDragged. */
  const swallowClick = () => {
    if (!justDragged.current) return false;
    justDragged.current = false;
    return true;
  };

  return (
    <div className="wf-grid-wrap">
      {label && <div className="wf-grid-label">{label}</div>}
      {/* The cell size is handed to CSS rather than written there, so the board
          size lives in exactly one place — see --wf-cell in Warfare.css. */}
      <div className="wf-grid" onClick={tap} role="presentation"
        onPointerMove={dragMove}
        onPointerUp={dragUp}
        onPointerCancel={dragUp}
        style={{ '--wf-cell': pc(1) }}>
        {/* Drawn rather than explained, because where you may stand is a rule
            nobody reads and everybody understands on sight. */}
        {deployable && <NoDropZone layout={layout} />}
        {/* Rings go under the buildings so a tower is never hidden by its own
            reach, and every ring is under every building rather than under its
            own — otherwise a big ring paints over the towers beside it. */}
        {showRanges && layout.map((b, i) => (
          isConcealed(b, conceal) ? null
            : <RangeRing key={`ring-${b.type}-${b.x}-${b.y}-${i}`} b={b} faint />
        ))}
        {!showRanges && selected >= 0 && layout[selected] && (
          <RangeRing b={layout[selected]} />
        )}
        {/* No ring on a refused placement. Nothing will ever shoot from there,
            and drawing its reach next to a red footprint says two things at
            once — the useful half being the one that is not true. */}
        {ghost && !ghostBad && <RangeRing b={ghost} />}
        {layout.map((b, i) => (
          isConcealed(b, conceal) ? null : (
            <Building
              key={`${b.type}-${b.x}-${b.y}-${i}`}
              b={b}
              selected={i === selected}
              firing={firing.has(b.id)}
              // The one in the air is drawn faint where it came FROM, so the
              // square it would vacate stays readable while you decide.
              lifted={i === dragging}
              onTap={onBuilding ? () => { if (!swallowClick()) onBuilding(i); } : undefined}
              onGrab={onDragTo ? grab(i) : undefined}
            />
          )
        ))}
        {ghost && <Building b={ghost} ghost bad={ghostBad} />}
        {troops.map(t => (
          <Troop key={t.id} t={t}
            hit={typeof t.hitAt === 'number' && now - t.hitAt < SHOT_MS} />
        ))}
        <Shots shots={shots} />
      </div>
    </div>
  );
}
