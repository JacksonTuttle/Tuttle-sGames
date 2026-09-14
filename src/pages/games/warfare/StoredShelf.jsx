/**
 * StoredShelf — the buildings you own that are not on the board.
 *
 * ── WHY IT EXISTS AT ALL ────────────────────────────────────────────────────
 *
 * Remove destroyed things outright and refunded nothing, which is a defensible
 * economy rule right up until a thumb slips while rearranging: "I accidentally
 * deleted two upgraded towers." The first fix was a confirmation. The player's
 * own suggestion was better and is the one that shipped — "instead of remove it
 * could be storage and you can place it later." An undo beats an are-you-sure.
 *
 * ── WHY IT IS ITS OWN FILE ──────────────────────────────────────────────────
 *
 * TurtleWarfareGame.jsx was at its size ceiling when this was written, and this
 * block is the part of the feature with no logic in it: a row of tiles and a
 * callback. Everything that could be got wrong — what counts against a limit,
 * which check runs on the way back — lives in base.js and baseStore.js, and is
 * tested there.
 *
 * NO CONSTANTS ARE EXPORTED FROM HERE, on purpose: a component file that also
 * exports data breaks react-refresh/only-export-components, which is this
 * repo's most common way of pushing lint above its baseline.
 */
import BuildingArt from './BuildingArt';
import { BUILDINGS, tierOf, investedIn } from '../../../utils/warfare/base';
import { num as n } from '../../../utils/format';

import Coin from '../../../components/Coin';
export default function StoredShelf({ stored, placing, busy, onPick }) {
  // ONLY WHEN SOMETHING IS ON IT. An empty rack would take a third of a phone
  // screen to be a permanent reminder of a feature most sessions never touch.
  if (!stored.length) return null;
  return (
    <div className="wf-shelf">
      <div className="wf-shelf-head">
        <b>🧰 Shelf · {stored.length}</b>
        <span className="wf-shelf-hint">
          Tap one, then tap a square. Nothing here costs anything — it is
          still yours, and you already paid for it.
        </span>
      </div>
      <div className="wf-tray">
        {stored.map((s, i) => (
          <button key={`${s.type}-${i}`} type="button"
            className={`wf-tray-btn${placing === i ? ' on' : ''}`}
            disabled={busy}
            onClick={() => onPick(placing === i ? -1 : i)}>
            <span className="wf-tray-icon">
              <BuildingArt type={s.type} targets={BUILDINGS[s.type].targets}
                tier={tierOf(s.level, s.type)} />
            </span>
            <span>{BUILDINGS[s.type].name}</span>
            <span className="wf-tray-cost">lvl {s.level}</span>
            {/* WHAT IT COST TO GET IT THERE, which is the one number that says
                which of six shelved things is the one you spent a fortune
                levelling. A level alone does not: a level 6 wall and a level 6
                Bolt Tower are two orders of magnitude apart. */}
            <span style={{ opacity: 0.6 }}>{n(investedIn(s.type, s.level))} <Coin /></span>
          </button>
        ))}
      </div>
    </div>
  );
}
