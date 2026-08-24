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
import {
  GRID, BUILDINGS, clampLevel, tierOf, maxLevelOf, isConcealed,
} from '../../../utils/warfare/base';
import { TROOPS, SHOT_MS, blocksDeploy, DEPLOY_CLEAR } from '../../../utils/warfare/raid';
import TroopArt from './TroopArt';
import BuildingArt from './BuildingArt';
import './css/Warfare.css';

const pc = (n) => `${(n / GRID) * 100}%`;

/**
 * A building. `hp`/`maxHp` are only present during a battle, and their absence
 * is what tells the editor from the fight — no separate mode flag to get wrong.
 */
function Building({ b, selected, onTap, ghost, bad, firing }) {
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
        + ` wf-t${tier}${lvl >= maxLevelOf(b.type) ? ' maxed' : ''}`}
      style={{ left: pc(b.x), top: pc(b.y), width: pc(d.size), height: pc(d.size) }}
      onClick={onTap ? (e) => { e.stopPropagation(); onTap(); } : undefined}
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
 */
export default function BaseGrid({
  layout = [], troops = [], shots = [], now = 0, onCell, onBuilding,
  selected = -1, ghost = null, ghostBad = false, showRanges = false,
  conceal = false, deployable = false, label,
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
    if (!onCell) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * GRID;
    const y = ((e.clientY - r.top) / r.height) * GRID;
    if (x < 0 || y < 0 || x >= GRID || y >= GRID) return;
    onCell(x, y);
  };

  return (
    <div className="wf-grid-wrap">
      {label && <div className="wf-grid-label">{label}</div>}
      {/* The cell size is handed to CSS rather than written there, so the board
          size lives in exactly one place — see --wf-cell in Warfare.css. */}
      <div className="wf-grid" onClick={tap} role="presentation"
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
              onTap={onBuilding ? () => onBuilding(i) : undefined}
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
