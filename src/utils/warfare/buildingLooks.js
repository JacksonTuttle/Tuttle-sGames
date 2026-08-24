/**
 * buildingLooks.js — what each building is made of, as data.
 *
 * Split from BuildingArt.jsx the way troopLooks.js is from TroopArt.jsx: a
 * file exporting both a component and constants breaks fast refresh, and this
 * is the half worth reading on its own.
 *
 * ── COLOUR CARRIES THE ONE FACT THAT LOSES RAIDS ────────────────────────────
 *
 * A defence's trim is the colour of its own range ring: orange for
 * ground-only, blue for air-only, green for both. Those are the exact colours
 * `.wf-range-ground` / `-air` / `-both` already paint, so turning the rings on
 * confirms what the buildings were already saying rather than teaching it for
 * the first time.
 *
 * It matters because "a ring covering my whole base" is worth nothing against
 * fliers if every tower drawing it is ground-only, and until now the only way
 * to know which was which was to tap each one in turn.
 */

/** Trim colours, matched to the range rings in Warfare.css. */
export const AIM = {
  ground: '#ffb05c',
  air: '#7abeff',
  both: '#7ee296',
};

/**
 * `plan` is the shape; `head` is what sits on a turret's mount.
 *
 * `stone` and `accent` are the body colours. They are deliberately close to
 * each other across the defences — a base should read as one fort somebody
 * built, not as twenty unrelated machines — and the trim does the telling
 * apart.
 */
export const LOOK = {
  outpost:     { plan: 'core',   stone: '#a3854f', accent: '#d8bd82' },
  vault:       { plan: 'vault',  stone: '#a3812f', accent: '#f0cf8c' },
  mine:        { plan: 'mine',   stone: '#6b7a5c', accent: '#c9b06a' },
  wall:        { plan: 'wall',   stone: '#8d8577', accent: '#6d6559' },

  cannon:      { plan: 'turret', head: 'bolt',    stone: '#7c8496', accent: '#5d6474' },
  mortar:      { plan: 'turret', head: 'arm',     stone: '#7c8496', accent: '#5d6474' },
  tesla:       { plan: 'turret', head: 'spikes',  stone: '#6f7787', accent: '#525a68' },
  repeater:    { plan: 'turret', head: 'quill',   stone: '#7c8496', accent: '#5d6474' },
  sniper:      { plan: 'turret', head: 'long',    stone: '#7c8496', accent: '#5d6474' },
  bombard:     { plan: 'turret', head: 'tube',    stone: '#7c8496', accent: '#5d6474' },
  scatter:     { plan: 'turret', head: 'flare',   stone: '#7c8496', accent: '#5d6474' },
  giantBow:    { plan: 'turret', head: 'bow',     stone: '#8a7256', accent: '#6a563f' },
  guardian:    { plan: 'turret', head: 'dome',    stone: '#7c8496', accent: '#5d6474' },
  flak:        { plan: 'turret', head: 'skyward', stone: '#6d7a8c', accent: '#4f5a69' },
  archerTower: { plan: 'turret', head: 'cross',   stone: '#8a7256', accent: '#6a563f' },
  eagle:       { plan: 'turret', head: 'beak',    stone: '#6d7a8c', accent: '#4f5a69' },
  coilTower:   { plan: 'turret', head: 'coil',    stone: '#6f7787', accent: '#525a68' },
  airMine:     { plan: 'turret', head: 'mine',    stone: '#6d7a8c', accent: '#4f5a69' },
  spikePit:    { plan: 'pit',    head: 'spikes',  stone: '#5f5a4e', accent: '#3f3b33' },
  frost:       { plan: 'turret', head: 'shard',   stone: '#6e8390', accent: '#4f6069' },
  moatTurret:  { plan: 'turret', head: 'spout',   stone: '#5f7f8c', accent: '#456069' },
  poison:      { plan: 'vent',   head: 'bubble',  stone: '#5f6b4e', accent: '#434d38' },
  wallGun:     { plan: 'turret', head: 'stub',    stone: '#8d8577', accent: '#6d6559' },
  inferno:     { plan: 'turret', head: 'flame',   stone: '#8a5f4a', accent: '#6a4636' },
};

export const ART_IDS = Object.keys(LOOK);

/** What to draw a building as, or null if there is no art for it. NULL RATHER
 *  THAN A DEFAULT, for the same reason as the troops: a building quietly drawn
 *  as something else would misreport what is on the board and never say so. */
export const artFor = (type) => LOOK[type] || null;
