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
function Building({ b, selected, onTap, ghost }) {
  const d = BUILDINGS[b.type];
  if (!d) return null;
  const hurt = typeof b.hp === 'number' && typeof b.maxHp === 'number';
  const dead = hurt && b.hp <= 0;
  const frac = hurt && b.maxHp ? Math.max(0, b.hp / b.maxHp) : 1;
  return (
    <button
      type="button"
      className={`wf-b wf-b-${d.kind}${selected ? ' on' : ''}${dead ? ' dead' : ''}${ghost ? ' ghost' : ''}`}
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
 * @param deployable draws the edge band you may deploy onto
 */
export default function BaseGrid({
  layout = [], troops = [], onCell, onBuilding, selected = -1, ghost = null,
  deployable = false, label,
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
        {layout.map((b, i) => (
          <Building
            key={`${b.type}-${b.x}-${b.y}-${i}`}
            b={b}
            selected={i === selected}
            onTap={onBuilding ? () => onBuilding(i) : undefined}
          />
        ))}
        {ghost && <Building b={ghost} ghost />}
        {troops.map(t => <Troop key={t.id} t={t} />)}
      </div>
    </div>
  );
}
