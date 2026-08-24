/**
 * turtleArtifacts.js — the things a chest holds besides a paint job.
 *
 * Chests already drop rare looks. These are the other half: five permanent
 * finds that DO something, kept behind a cooldown rather than consumed, so
 * turning one up is exciting forever instead of once.
 *
 * WHY THIS REPLACED THE SECOND CURRENCY.
 *
 * The original idea was gold coins found on voyages, spent in a shop on
 * permanent boosts. Two problems with that. A second currency is invisible to
 * the Coin Tracker, which exists precisely so nothing about this economy is
 * invisible; and the boost that was wanted — permanently faster travel — is
 * the single most expensive thing to grant, because quest length is floored in
 * firestore.rules and cutting it means lowering that floor for everybody
 * forever.
 *
 * Artifacts get to the same place without either cost. No new currency, no new
 * shop, and they reuse the chest that already exists. What they buy is LUCK
 * AND SAFETY rather than speed or coins.
 *
 * WHAT EACH ONE IS WORTH TO A FORGER, stated plainly, because that is what
 * decides how hard each has to be defended:
 *
 *   Ward     Nothing, or slightly less than nothing. Skipping a capture skips
 *            the escape too, and a clean escape pays a MULTIPLE of the haul —
 *            so a ward used greedily is a ward that costs you money.
 *   Lure     Nothing. A guaranteed chest is a guaranteed cosmetic, and a
 *            cosmetic moves no coins and never will.
 *   Banner   Bounded already. Winning a battle pays at most one satchel, and
 *            the user-document clause caps that at 131,250 per 80 minutes
 *            whether the win was honest or not.
 *   Compass  Nothing. Re-dealing the board changes which three tiers are
 *            offered, and every tier pays about the same per hour by design.
 *   Staff    THE ONE WITH TEETH. Finishing a quest early is the daily wheel
 *            without the ceiling, so it is server-stamped and gated at seven
 *            days, exactly like the wheel is gated at one.
 *
 * So four of the five need no rule at all, and that is a finding rather than a
 * shortcut: their cooldowns are enforced by the client, and a player who
 * defeats them gains luck they could have had anyway. The Staff is enforced
 * where it matters.
 */

export const HOUR_MS = 3600000;
export const DAY_MS = 24 * HOUR_MS;

export const ARTIFACTS = [
  {
    id: 'ward', name: 'Shellward Charm', icon: '🪬',
    blurb: 'He cannot be taken on his next quest.',
    note: 'Safety, not profit — a capture you escape cleanly pays several times the haul, '
        + 'so save this for a trip you cannot afford to lose.',
    cooldown: DAY_MS,
  },
  {
    id: 'lure', name: 'Trailmarker', icon: '🧭',
    blurb: 'His next quest is certain to turn up a chest.',
    note: 'Only rare looks come out of chests, and coins cannot buy those.',
    cooldown: DAY_MS,
  },
  {
    id: 'banner', name: 'Warden’s Banner', icon: '🚩',
    blurb: 'He wins his next fight on the road, whoever he meets.',
    note: 'Only what the other turtle is carrying is ever at stake — never anyone’s balance.',
    cooldown: 2 * DAY_MS,
  },
  {
    id: 'compass', name: 'Old Compass', icon: '🗺️',
    blurb: 'Deals a fresh hand of quests.',
    note: 'Every road pays about the same per hour, so this is for picking a LENGTH that '
        + 'suits your day rather than for finding a better one.',
    cooldown: 12 * HOUR_MS,
  },
  {
    id: 'staff', name: 'Golden Staff', icon: '🪄',
    blurb: 'Ends a journey on the spot, however long was left.',
    note: 'Once a week, and never while he is in a net — getting him out is the best thing '
        + 'in the game and this will not skip it. If you have just banked another haul it '
        + 'ends the trip a few minutes from now rather than this second, so the coins '
        + 'always land.',
    cooldown: 7 * DAY_MS,
  },
];

export const ARTIFACT_IDS = ARTIFACTS.map(a => a.id);
export const artifactById = (id) => ARTIFACTS.find(a => a.id === id) || null;
export const isArtifact = (id) => ARTIFACT_IDS.includes(id);

/** What this turtle has found. Junk in the list is ignored rather than
 *  counted — the array is written by a client and read by a screen. */
export const foundArtifacts = (t) =>
  (Array.isArray(t?.artifacts) ? t.artifacts : []).filter(isArtifact);

export const hasArtifact = (t, id) => foundArtifacts(t).includes(id);

/** Firestore Timestamp | number | null → millis. */
export function stampMs(v) {
  if (!v) return 0;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v === 'number') return v;
  return 0;
}

/** The field each artifact's last use is stamped in. Separate top-level fields
 *  rather than a map, because a rule can name a field and cannot iterate a
 *  map's keys — and the Staff's has to be checked by one. */
export const stampField = (id) => `${id}At`;

/** Millis until this artifact can be used again. */
export function msUntilReady(t, id, now = Date.now()) {
  const a = artifactById(id);
  if (!a) return 0;
  const last = stampMs(t?.[stampField(id)]);
  if (!last) return 0;
  return Math.max(0, last + a.cooldown - now);
}

/**
 * Why an artifact cannot be used, or null if it can.
 *
 * A REASON rather than a boolean. Five artifacts with four different reasons
 * to be unavailable is exactly the situation where a greyed-out button teaches
 * a player nothing except that the game is annoying.
 */
export function artifactBlockedReason(t, id, now = Date.now()) {
  const a = artifactById(id);
  if (!a) return 'Unknown';
  if (!hasArtifact(t, id)) return 'Not found yet';
  if (msUntilReady(t, id, now) > 0) return 'Resting';
  if (id === 'staff') {
    if (!t?.quest) return 'He is not on a quest';
    if (t.quest.captured) return 'Not while he is in a net';
  }
  if (id === 'ward' || id === 'lure' || id === 'banner') {
    if (t?.quest) return 'Use it before he sets off';
  }
  if (id === 'compass' && t?.quest) return 'He is already out';
  return null;
}

export const canUseArtifact = (t, id, now = Date.now()) =>
  artifactBlockedReason(t, id, now) === null;

/** The charms currently hanging on his next quest. */
export const activeCharms = (t) => ({
  ward: !!t?.charms?.ward,
  lure: !!t?.charms?.lure,
  banner: !!t?.charms?.banner,
});

/**
 * How often a chest holds an artifact rather than a look.
 *
 * One in four, and only while there are artifacts left to find. Rare enough
 * that the fifth one is a genuine event; common enough that a player who opens
 * chests for a couple of weeks has most of them.
 */
export const ARTIFACT_SHARE = 0.25;

/**
 * Roll what a chest contains. Returns `{ kind: 'artifact' | 'look', id }`, or
 * null if there is nothing left it could hold.
 *
 * Never a duplicate, same as the looks — the answer to the loot-box duplicate
 * problem was to pick from what is MISSING, and it is the same answer here.
 */
export function rollChestContents(t, missingLooks, rand = Math.random) {
  const missingArtifacts = ARTIFACTS.filter(a => !hasArtifact(t, a.id));
  const wantArtifact = rand() < ARTIFACT_SHARE;

  if (wantArtifact && missingArtifacts.length) {
    return { kind: 'artifact', id: missingArtifacts[Math.floor(rand() * missingArtifacts.length)].id };
  }
  if (missingLooks.length) {
    return { kind: 'look', id: missingLooks[Math.floor(rand() * missingLooks.length)].id };
  }
  // Nothing left of the kind we wanted; fall back to the other rather than
  // handing back an empty chest.
  if (missingArtifacts.length) {
    return { kind: 'artifact', id: missingArtifacts[Math.floor(rand() * missingArtifacts.length)].id };
  }
  return null;
}
