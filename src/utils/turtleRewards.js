import { rollChestContents, artifactById } from './turtleArtifacts';

/**
 * turtleRewards.js — the two things there were to chase, and now are.
 *
 * The game had a hole in the middle. You hatch a turtle, you upgrade him, and
 * between those two points there is nothing to aim at except a number going
 * up — no landmarks, nothing that arrives, nothing to find. Both of the things
 * in this file came from a player saying so.
 *
 * MILESTONES pay a free upgrade for coins brought home over the turtle's
 * lifetime. CHESTS turn up occasionally on a quest and hold something to wear.
 * They are deliberately different KINDS of reward: one is earned and certain,
 * the other is found and is not, and a game wants both.
 *
 * WHAT EACH ONE COSTS THE ECONOMY, because that is the part that decides how
 * they are built:
 *
 *   · A free upgrade is worth real coins — up to 1,370,000 for the dearest
 *     rank — so `lifetime` is a number worth forging, and it is bounded by
 *     the rules on every write that moves it.
 *   · A cosmetic is worth NOTHING. It moves no coins and it never will; the
 *     shop already sells looks for coins and these are not those. So the
 *     chest is bounded loosely on purpose, and the reasoning is written down
 *     here rather than defended with expressions the game would pay for on
 *     every write.
 *
 * That asymmetry is the whole design of this file.
 */

/**
 * WHAT COUNTS AS "BROUGHT HOME": everything the turtle has earned you.
 *
 * The trickle, quest hauls, rescues and battle spoils all count, because from
 * the player's side they are all the same thing — the turtle made you money.
 * Splitting them would make the milestone bar move at a rate nobody could
 * predict from what they were looking at.
 */

/**
 * The landmarks. Deliberately SPARSE and finite rather than one every hundred
 * thousand, which is what was originally suggested.
 *
 * A turtle has 36 upgrades in him (four tracks, nine ranks each) costing about
 * ten million coins in total. A free upgrade every 100,000 would hand back
 * nearly the whole tree — the upgrade cost IS the game's only real sink, and a
 * reward that quietly removes the sink stops being a reward and starts being
 * an inflation setting.
 *
 * Five, spread across the whole arc, means the last one is a genuine event and
 * the sink survives. The steps widen because earning does too: 100,000 is a
 * first week, 10,000,000 is a maxed turtle running for months.
 */
export const MILESTONES = [
  { at: 100000,   name: 'First Fortune' },
  { at: 500000,   name: 'Well Travelled' },
  { at: 2000000,  name: 'Old Road' },
  { at: 5000000,  name: 'Legend of the Reef' },
  { at: 10000000, name: 'Ten Million' },
];

/** Every milestone pays exactly one, and there are no other sources — so this
 *  is the most free ranks anybody can ever hold, and the rules use it. */
export const MAX_TOKENS = MILESTONES.length;

export const lifetimeOf = (turtle) => Math.max(0, Math.round(turtle?.lifetime || 0));
export const tokensUsedBy = (turtle) => Math.max(0, Math.round(turtle?.tokensUsed || 0));

/** How many milestones this much earning has passed. */
export function milestonesPassed(lifetime) {
  let n = 0;
  for (const m of MILESTONES) if (lifetime >= m.at) n++;
  return n;
}

/** Free upgrades in hand: earned, less spent. Never negative — a document
 *  claiming more spent than earned is nonsense rather than a debt. */
export function tokensAvailable(turtle) {
  return Math.max(0, milestonesPassed(lifetimeOf(turtle)) - tokensUsedBy(turtle));
}

/** The next landmark, or null once they are all behind you. */
export function nextMilestone(turtle) {
  const lifetime = lifetimeOf(turtle);
  const i = milestonesPassed(lifetime);
  if (i >= MILESTONES.length) return null;
  const m = MILESTONES[i];
  const from = i === 0 ? 0 : MILESTONES[i - 1].at;
  return {
    ...m, index: i,
    remaining: m.at - lifetime,
    progress: Math.min(1, Math.max(0, (lifetime - from) / (m.at - from))),
  };
}

/** Milestones already reached, for the trophy row. */
export const milestonesEarned = (turtle) =>
  MILESTONES.slice(0, milestonesPassed(lifetimeOf(turtle)));

// ── CHESTS ──────────────────────────────────────────────────────────────────

/**
 * Things to wear, found rather than bought.
 *
 * These are shell colours and patterns, which means they cost NOTHING to
 * render — the turtle already draws whatever colour and pattern it is handed,
 * so a found colour is a new entry in a list rather than new artwork and new
 * code. The six starting colours stay free; these sit alongside them, locked
 * until a chest turns one up.
 *
 * Kept out of the shop on purpose. The shop sells looks for coins already, and
 * the whole point of these is that coins cannot buy them — a maxed player with
 * ten million spare should still want to open a chest.
 */
export const RARE_COSMETICS = [
  { id: 'ember',    kind: 'color',   name: 'Ember',      shell: '#8c2f24', skin: '#d9713f' },
  { id: 'jade',     kind: 'color',   name: 'Jade',       shell: '#1f7a5c', skin: '#63c39c' },
  { id: 'frost',    kind: 'color',   name: 'Frost',      shell: '#7d97ad', skin: '#cfe2ee' },
  { id: 'obsidian', kind: 'color',   name: 'Obsidian',   shell: '#1b1b22', skin: '#4a4a58' },
  { id: 'coral',    kind: 'color',   name: 'Coral',      shell: '#b8465f', skin: '#f0918f' },
  { id: 'gilded',   kind: 'color',   name: 'Gilded',     shell: '#8a6b1f', skin: '#e0c060' },
  { id: 'shards',   kind: 'pattern', name: 'Shards' },
  { id: 'waves',    kind: 'pattern', name: 'Waves' },
  { id: 'scales',   kind: 'pattern', name: 'Scales' },
];

export const RARE_IDS = RARE_COSMETICS.map(c => c.id);
export const isRare = (id) => RARE_IDS.includes(id);
export const rareById = (id) => RARE_COSMETICS.find(c => c.id === id) || null;

/** What this turtle has found. */
export const foundCosmetics = (turtle) =>
  (Array.isArray(turtle?.cosmetics) ? turtle.cosmetics : []).filter(isRare);

export const hasCosmetic = (turtle, id) => !isRare(id) || foundCosmetics(turtle).includes(id);

/**
 * How often a chest turns up, scaled by how rough the road is — the same
 * `risk` multiplier the capture and encounter rolls use, so a dangerous quest
 * is dangerous and rewarding in one dial rather than three unrelated ones.
 *
 * Capped so the longest quest is not a guaranteed chest: the nine cosmetics
 * are meant to arrive over weeks, and something that shows up every single
 * Great Voyage is a checklist rather than a find.
 */
export const CHEST_BASE = 0.10;
export const chestChance = (tier) => Math.min(0.28, CHEST_BASE * (tier?.risk || 1));

/**
 * Roll for a chest. Returns a cosmetic the turtle does NOT already own, or
 * null.
 *
 * Never returns a duplicate, and that is the whole reason the owned list is a
 * parameter. A chest that hands back something already in the wardrobe is the
 * loot-box duplicate problem again, and the answer there was the same: pick
 * from what is missing rather than from everything.
 */
export function rollChest(tier, turtle, rand = Math.random, { guaranteed = false } = {}) {
  if (!tier) return null;
  if (!guaranteed && rand() >= chestChance(tier)) return null;
  const have = foundCosmetics(turtle);
  const missing = RARE_COSMETICS.filter(c => !have.includes(c.id));
  // Delegated, because a chest holds either a look or an artifact and only
  // turtleArtifacts knows which of those are still missing.
  const got = rollChestContents(turtle, missing, rand);
  if (!got) return null;
  const found = got.kind === 'look' ? rareById(got.id) : artifactById(got.id);
  if (!found) return null;
  // `slot` says which ARRAY it belongs in; `kind` stays whatever the thing
  // itself is, because the screen uses it to say "a rare shell" or "a rare
  // pattern". Collapsing the two is what made the first version of this
  // silently drop every look on the floor.
  return { ...found, slot: got.kind };
}
