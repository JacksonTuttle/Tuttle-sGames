/**
 * WarfareTroops — the army you bring, and what levelling it buys.
 *
 * ── WHY IT IS ITS OWN FILE ──────────────────────────────────────────────────
 *
 * Split out of TurtleWarfareGame, which had grown to about twelve hundred
 * lines holding four tabs, an editor screen, a battle, a replay and all their
 * state. This tab and the log were the two clean seams in it: everything here
 * is derived from `base` and nothing here touches the editor's placing/moving/
 * ghost state or the raid's target and army.
 *
 * ── EVERYTHING IS DERIVED, NOT PASSED ───────────────────────────────────────
 *
 * The camp level, the army space, the upgrade cost and the reason there is not
 * one are all pure functions of `base`, so they are computed here rather than
 * threaded down as four more props. The parent computes some of the same
 * values for its own tabs and that is fine — they are pure and they cannot
 * disagree. What must never be duplicated is a PRICE the store will charge,
 * and that is not duplicated: `campUpgradeCost` and `troopUpgradeCost` are the
 * same functions `upgradeCamp` and `upgradeTroop` read.
 */
import TroopArt from './TroopArt';
import {
  CAMP_MAX, campLevel, campSpace, campUpgradeCost, campBlockedReason,
  hqLevel, layoutOf, tierOf,
} from '../../../utils/warfare/base';
import {
  TROOPS, TROOP_IDS, armySpace, TROOP_MAX_LEVEL, troopLevel, troopStats,
  troopUpgradeCost, TROOP_UNLOCK, troopUnlocked, troopUpgradeBlockedReason,
} from '../../../utils/warfare/raid';
import { upgradeTroop, upgradeCamp } from '../../../utils/warfare/baseStore';
import { num as n } from '../../../utils/format';

import Coin from '../../../components/Coin';
export default function WarfareTroops({ base, coins, busy, uid, run, say }) {
  const levels = base?.troops || {};
  const space = armySpace(base);
  const hq = hqLevel(layoutOf(base));
  const campCost = campUpgradeCost(base);
  const campBlocked = campBlockedReason(base);
  // Two Headquarters levels ahead and no further. The rest of the roster is
  // padlocks a player would have to scroll past, and the ? panel lists them.
  const shown = TROOP_IDS.filter(id => TROOP_UNLOCK[id] <= hq + 2);
  const locked = TROOP_IDS.length - shown.length;

  return (
    <>
      {/* THE CAMP SITS ABOVE THE TROOPS because it is the upgrade that changes
          every raid rather than one troop in it, and because a player looking
          for "how do I bring more" should not have to scroll past four cards
          to find it. */}
      <div className="wf-row">
        <span className="wf-stat">🏕 <b>Camp</b> lvl {campLevel(base)}</span>
        <span className="wf-stat"><span>{space} army space</span></span>
        <span className="wf-spacer" />
        {campBlocked ? (
          <span style={{ opacity: 0.7, fontSize: '0.74rem' }}>{campBlocked}</span>
        ) : campCost === null ? (
          <span style={{ opacity: 0.7, fontSize: '0.74rem' }}>Fully upgraded</span>
        ) : (
          <button className="tt-btn" disabled={busy || coins < campCost}
            onClick={() => run(async () => {
              await upgradeCamp(uid, base, coins);
              say(`Camp is now level ${campLevel(base) + 1}`);
            })}>
            {campSpace({ camp: campLevel(base) + 1 })} space · {n(campCost)} <Coin />
          </button>
        )}
      </div>

      <div className="wf-troops">
        {shown.map(id => {
          const lvl = troopLevel(levels, id);
          const now = troopStats(levels, id);
          const blocked = troopUpgradeBlockedReason(base, levels, id);
          const open = troopUnlocked(base, id);
          // The NEXT level's numbers, shown next to the current ones — "+25%"
          // is a thing to work out, "90 → 113" is a thing to read.
          const next = lvl < TROOP_MAX_LEVEL
            ? troopStats({ ...levels, [id]: lvl + 1 }, id) : null;
          const cost = troopUpgradeCost(levels, id);
          return (
            <div key={id} className={`wf-troop-card${open ? '' : ' locked'}`}>
              <div className="wf-troop-head">
                <span className="wf-troop-icon">
                  {open ? <TroopArt id={id} state="idle" tier={tierOf(lvl)} /> : '🔒'}
                </span>
                <b>{TROOPS[id].name}</b>
                <span className="wf-troop-lvl">
                  {open ? `lvl ${lvl}/${TROOP_MAX_LEVEL}` : `Headquarters ${TROOP_UNLOCK[id]}`}
                </span>
              </div>
              {open && (
                <div className="wf-troop-stats">
                  <span>❤️ {n(now.hp)}{next ? ` → ${n(next.hp)}` : ''}</span>
                  <span>⚔️ {n(now.dps)}{next ? ` → ${n(next.dps)}` : ''}</span>
                  <span>{TROOPS[id].housing} sp</span>
                </div>
              )}
              <div className="wf-troop-desc">{TROOPS[id].desc}</div>
              {blocked || cost === null ? (
                <span className="wf-troop-max">{blocked || 'Fully upgraded'}</span>
              ) : (
                <button className="tt-btn" disabled={busy || coins < cost}
                  onClick={() => run(async () => {
                    await upgradeTroop(uid, base, coins, id);
                    say(`${TROOPS[id].name} is now level ${lvl + 1}`);
                  })}>
                  Upgrade · {n(cost)} <Coin />
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="tt-note">
        A level raises a troop&rsquo;s <b>health and its damage together</b> —
        damage alone gives you an army that still evaporates to a Catapult.
        Upgrades will not make a raid pay more: loot is the defender&rsquo;s
        treasury times how much of their base you flattened, and flattening
        stops at all of it. What levels buy is being able to do that to bases
        you currently cannot dent. Camp space is the other half — more troops
        on the field at once, up to {campSpace({ camp: CAMP_MAX })} at camp{' '}
        {CAMP_MAX}.
      </div>
      {locked > 0 && (
        <div className="tt-note">
          <b>{locked} more troops</b> are waiting further up the Headquarters
          ladder — the full roster is twenty. Tap the <b>?</b> at the top for
          the whole list and what each one is for.
        </div>
      )}

      <div className="tt-note">
        A <b>fully upgraded army can take a fully upgraded base</b> — all of it,
        three stars — but not on one troop and not by dumping everything in at
        once. Rams open a lane, Shellbreakers follow into it and eat the
        defences, Archers come last once there is a gap to shoot into.
      </div>
    </>
  );
}
