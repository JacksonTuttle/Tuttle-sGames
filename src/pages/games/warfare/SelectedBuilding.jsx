/**
 * SelectedBuilding.jsx — what is selected, and what it would cost to improve it.
 *
 * ── WHY THESE TWO LIVE TOGETHER, AND OUT HERE ───────────────────────────────
 *
 * ONE COPY, USED TWICE. The edit bar has offered this since editing became its
 * own screen; the Base tab offers it too, because tapping a tower to see what
 * it covers and then being told to go somewhere else to upgrade it is a trip
 * nobody was asking to make. Two copies of a button that spends coins is two
 * places for a price to drift from the one the store will actually charge,
 * which is a failure this app has already shipped once.
 *
 * They moved out of TurtleWarfareGame.jsx because that file is the largest in
 * the repo and sits on a line ceiling it has now hit twice in one day — once
 * for a presence bug fix and once for a leaked toast timer. Neither had
 * anything to do with these two components, which is the tell: they were
 * paying rent in a file they have no reason to be in. They are pure
 * presentation over props, with no state and no store access.
 */
import BuildingArt from './BuildingArt';
import {
  BUILDINGS, clampLevel, tierOf, tierName, nextTierAt,
} from '../../../utils/warfare/base';
import { num as n } from '../../../utils/format';

import Coin from '../../../components/Coin';
/**
 * WHAT IS SELECTED, and what it would cost to improve it.
 *
 * ONE COPY, USED TWICE. The edit bar has offered this since editing became its
 * own screen; the Base tab now offers it too, because tapping a tower to see
 * what it covers and then being told to go somewhere else to upgrade it is a
 * trip nobody was asking to make. Two copies of a button that spends coins is
 * two places for a price to drift from the one the store will actually charge,
 * which is the failure this app has already shipped once.
 *
 * DECLARED AT MODULE SCOPE, like Screen above and for the same reason: a
 * component defined inside a render is a new component TYPE every render, so
 * React throws the subtree away and builds it again — every animation restarts
 * and anything with focus loses it.
 */
export function SelectedBuilding({ sel }) {
  const d = BUILDINGS[sel.type];
  const lvl = clampLevel(sel.level);
  return (
    <span className="wf-edit-what">
      <span className="wf-what-art">
        <BuildingArt type={sel.type} targets={d.targets} tier={tierOf(lvl, sel.type)} />
      </span>
      <b>{d.name}</b>
      {' '}lvl {lvl}
      {' · '}<span style={{ opacity: 0.75 }}>{tierName(sel.level, sel.type)}</span>
      {nextTierAt(sel.level, sel.type) && (
        <span style={{ opacity: 0.6, fontSize: '0.68rem' }}>
          {' '}· new look at {nextTierAt(sel.level, sel.type)}
        </span>
      )}
    </span>
  );
}

/** The upgrade itself, or the reason there is not one. */
export function UpgradeAction({ name, cost, blocked, busy, coins, onUpgrade }) {
  if (blocked || cost === null) {
    return (
      <span style={{ opacity: 0.7, fontSize: '0.72rem' }}>
        {blocked || 'Fully upgraded'}
      </span>
    );
  }
  return (
    <button className="tt-btn" disabled={busy || coins < cost}
      onClick={onUpgrade} title={`Upgrade ${name}`}>
      Upgrade · {n(cost)} <Coin />
    </button>
  );
}

