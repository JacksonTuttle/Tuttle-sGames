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
import { GRID, BUILDINGS, clampLevel } from '../../../utils/base';
import { TROOPS } from '../../../utils/raid';
import './css/Warfare.css';

const pc = (n) => `${(n / GRID) * 100}%`;

/**
 * A building. `hp`/`maxHp` are only present during a battle, and their absence
 * is what tells the editor from the fight — no separate mode flag to get wrong.
 */
function Building({ b, selected, onTap, ghost, bad }) {
  const d = BUILDINGS[b.type];
  if (!d) return null;
  const hurt = typeof b.hp === 'number' && typeof b.maxHp === 'number';
  const dead = hurt && b.hp <= 0;
  const frac = hurt && b.maxHp ? Math.max(0, b.hp / b.maxHp) : 1;
  return (
    <button
      type="button"
      className={`wf-b wf-b-${d.kind}${selected ? ' on' : ''}${dead ? ' dead' : ''}${ghost ? ' ghost' : ''}${bad ? ' bad' : ''}`}
      style={{ left: pc(b.x), top: pc(b.y), width: pc(d.size), height: pc(d.size) }}
      onClick={onTap ? (e) => { e.stopPropagation(); onTap(); } : undefined}
      disabled={!onTap}
      aria-label={`${d.name} level ${clampLevel(b.level)}`}
    >
      <span className="wf-b-icon">{d.icon}</span>
      {!dead && <span className="wf-b-lvl">{clampLevel(b.level)}</span>}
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

function Troop({ t }) {
  const d = TROOPS[t.type];
  if (!d || t.hp <= 0) return null;
  const frac = Math.max(0, t.hp / t.maxHp);
  return (
    <span className="wf-t" style={{ left: pc(t.x), top: pc(t.y) }}>
      <span className="wf-t-icon">{d.icon}</span>
      {frac < 1 && <span className="wf-t-hp"><span style={{ width: `${frac * 100}%` }} /></span>}
    </span>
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
 * @param showRanges draw every defence's reach at once, for planning cover
 * @param deployable draws the edge band you may deploy onto
 */
export default function BaseGrid({
  layout = [], troops = [], onCell, onBuilding, selected = -1, ghost = null,
  ghostBad = false, showRanges = false, deployable = false, label,
}) {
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
        {/* The deploy band. Drawn rather than explained, because "around the
            edge" is a rule nobody reads and everybody understands on sight. */}
        {deployable && <div className="wf-deploy-band" aria-hidden="true" />}
        {/* Rings go under the buildings so a tower is never hidden by its own
            reach, and every ring is under every building rather than under its
            own — otherwise a big ring paints over the towers beside it. */}
        {showRanges && layout.map((b, i) => (
          <RangeRing key={`ring-${b.type}-${b.x}-${b.y}-${i}`} b={b} faint />
        ))}
        {!showRanges && selected >= 0 && layout[selected] && (
          <RangeRing b={layout[selected]} />
        )}
        {/* No ring on a refused placement. Nothing will ever shoot from there,
            and drawing its reach next to a red footprint says two things at
            once — the useful half being the one that is not true. */}
        {ghost && !ghostBad && <RangeRing b={ghost} />}
        {layout.map((b, i) => (
          <Building
            key={`${b.type}-${b.x}-${b.y}-${i}`}
            b={b}
            selected={i === selected}
            onTap={onBuilding ? () => onBuilding(i) : undefined}
          />
        ))}
        {ghost && <Building b={ghost} ghost bad={ghostBad} />}
        {troops.map(t => <Troop key={t.id} t={t} />)}
      </div>
    </div>
  );
}
