/**
 * turtleSpin.js — the daily wheel: hours off a trip he is already on.
 *
 * The tycoon had no reason to be opened on any particular day. Quests run for
 * hours whether you watch them or not, which is the whole appeal and also the
 * problem — a game you never need to open is a game you stop opening. This is
 * the daily hook, and it is the one addition that does a job nothing else in
 * the game does.
 *
 * WHY THIS IS SAFE WHEN "PERMANENTLY FASTER" WOULD NOT HAVE BEEN.
 *
 * The obvious version of this idea is a permanent speed boost, and it is the
 * expensive one. Quest length is floored in firestore.rules — `ms` must be at
 * least 4,896,000, the shortest a fully-upgraded turtle can make the shortest
 * tier — and the coin claim is gated at one per 4,800 seconds. Cutting quest
 * time permanently means lowering both, forever, for every player including
 * the ones who never earned it. That is a wider forgery window as the price of
 * a perk.
 *
 * A one-off, rate-limited skip needs neither. The wheel moves the CLOCK on one
 * quest already in progress; it never touches what that quest pays. The coin
 * write still walks the same 80-second-per-claim cooldown and the same
 * ceiling it always did. So the whole exposure is "one quest arrives early,
 * once a day" — bounded by a server timestamp, exactly like every other
 * cooldown in this game.
 *
 * WHAT A CHEAT GETS, stated plainly rather than pretended away. A rule cannot
 * know what a wheel landed on, so the client picks the prize and the rules can
 * only bound it. A forged spin takes the maximum every day instead of the
 * average — twelve hours rather than about three. That is the entire exploit,
 * it is worth at most one extra quest cycle a day, and it is why the top prize
 * is twelve hours and not a free finish.
 */

export const HOUR_MS = 3600000;

/**
 * The wheel. Hours off, and how likely each is.
 *
 * Weighted hard towards the small prizes: the twelve is meant to be the thing
 * you tell somebody about, and a jackpot that lands one spin in three is not
 * one. Ordered smallest to largest so the wheel reads round in one direction
 * rather than looking shuffled.
 */
export const SPIN_PRIZES = [
  { hours: 1,  weight: 30 },
  { hours: 2,  weight: 22 },
  { hours: 3,  weight: 17 },
  { hours: 4,  weight: 13 },
  { hours: 6,  weight: 9 },
  { hours: 8,  weight: 6 },
  { hours: 12, weight: 3 },
];

/** The most any single spin can take off. Mirrored in firestore.rules — the
 *  two must agree or the best prize on the wheel is one the server refuses. */
export const MAX_SPIN_HOURS = Math.max(...SPIN_PRIZES.map(p => p.hours));
export const MAX_SPIN_MS = MAX_SPIN_HOURS * HOUR_MS;

/** One a day, measured off a server stamp so the phone's clock cannot buy a
 *  second one. */
export const SPIN_COOLDOWN_MS = 24 * HOUR_MS;

const TOTAL_WEIGHT = SPIN_PRIZES.reduce((a, p) => a + p.weight, 0);

/** What the wheel pays on average, in hours. Exported so a test can hold the
 *  balance still — this is the number that decides what the feature is worth
 *  per day, and it is easy to move by accident while tuning the weights. */
export const SPIN_EXPECTED_HOURS =
  SPIN_PRIZES.reduce((a, p) => a + p.hours * p.weight, 0) / TOTAL_WEIGHT;

/** Spin it. Returns the prize and the index it landed on, so the wheel can be
 *  animated to the same place the maths chose rather than the other way
 *  round — an animation that picks the winner is an animation that can be
 *  stopped early. */
export function spinWheel(rand = Math.random) {
  let roll = rand() * TOTAL_WEIGHT;
  for (let i = 0; i < SPIN_PRIZES.length; i++) {
    roll -= SPIN_PRIZES[i].weight;
    if (roll < 0) return { ...SPIN_PRIZES[i], index: i };
  }
  const last = SPIN_PRIZES.length - 1;
  return { ...SPIN_PRIZES[last], index: last };
}

/** Firestore Timestamp | number | null → millis. Same tolerance as everywhere
 *  else: a stamp is a sentinel immediately after a write and a Timestamp once
 *  it comes back off the wire. */
export function stampMs(v) {
  if (!v) return 0;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v === 'number') return v;
  return 0;
}

/** Millis until the next spin is available, or 0 if it is available now. */
export function msUntilSpin(turtle, now = Date.now()) {
  const last = stampMs(turtle?.rushedAt);
  if (!last) return 0;
  return Math.max(0, last + SPIN_COOLDOWN_MS - now);
}

/**
 * Why the wheel is not available, or null if it is.
 *
 * A REASON RATHER THAN A BOOLEAN, because every one of these needs saying out
 * loud. "Spin" greyed out with no explanation is the single most annoying
 * thing a daily reward can do, and there are three separate ways to be
 * ineligible here.
 */
/**
 * The roads the wheel cannot touch, by tier id.
 *
 * WRITTEN OUT RATHER THAN IMPORTED, because turtle.js imports this file and the
 * cycle back would be real. A test in turtleSpin's suite holds this list equal
 * to turtle.js's GRAND_TIERS, so the duplication cannot rot.
 *
 * The reason is security before it is design. The rules bound a grand claim by
 * the SHORTEST a grand road can legitimately take; twelve hours off a 36-hour
 * road would cut that cooldown in half, and halving it doubles what a forged
 * claim of the largest ceiling in the game is worth per day. It happens to be
 * the right design call as well — a road built for people who cannot check in
 * often should not be shortened by checking in.
 */
export const NO_WHEEL_TIERS = ['odyssey', 'maelstrom', 'sunless', 'starless', 'leviathan'];

export function spinBlockedReason(turtle, now = Date.now()) {
  if (!turtle) return 'No turtle yet';
  if (!turtle.quest) return 'Send him out first — the wheel takes time off a trip';
  if (NO_WHEEL_TIERS.includes(turtle.quest.tier)) {
    return 'The wheel does not reach the grand roads';
  }
  if (turtle.quest.captured) return 'Get him out of the net first';
  if (msUntilSpin(turtle, now) > 0) return 'Already spun today';
  // A quest already due needs no help, and rushing it would waste the spin on
  // a wait that is over.
  if (questIsDue(turtle, now)) return 'He is already home — no time left to skip';
  return null;
}

export const canSpin = (turtle, now = Date.now()) => spinBlockedReason(turtle, now) === null;

/**
 * Should the wheel be on the screen at all?
 *
 * IT USED TO ALWAYS BE, on the reasoning directly above spinBlockedReason: a
 * greyed button with no explanation is the most annoying thing a daily reward
 * can do, so it stayed put and said why. Then it was narrowed to hide for two
 * of the blocked states and keep the other three, on the argument that those
 * three were things the player was about to fix "with a live spin still
 * waiting".
 *
 * THAT ARGUMENT WAS WRONG, and it is worth writing down why rather than just
 * deleting it, because it reads convincingly. Check what each of those three
 * states actually leads to:
 *
 *   CAPTURED. The way out of the net is resolveEscape, and resolveEscape sets
 *   `quest: null`. The trip is over either way, so there is no trip left to
 *   take hours off.
 *
 *   ALREADY HOME. The way to act on it is claimQuest, and claimQuest sets
 *   `quest: null` too. Same thing.
 *
 *   A GRAND ROAD. The wheel never reaches those at all — see NO_WHEEL_TIERS —
 *   so the panel sat there through every hour of a trip that can run for three
 *   days, offering something that was never on offer.
 *
 * In all three the spin is not waiting for the player to do something; it
 * cannot be spent on this quest at all, whatever they do next. So the panel was
 * a wheel that would never turn, and the wheel is a large piece of art on a
 * phone screen — which is how it was reported: it takes up a lot of room and
 * cannot be used.
 *
 * So the rule is now the simple one. The panel is on screen exactly when the
 * wheel can be spun. Nothing is lost by it: there is no state where hiding this
 * costs somebody a spin they could otherwise have taken.
 *
 * The two states the SCREEN keeps it for are not blocked states at all — the
 * spin has just been taken and is animating, or its prize is still on show —
 * and they are handled at the call site, because both are about what the player
 * is in the middle of watching rather than about what the turtle is doing.
 */
export function spinPanelVisible(turtle, now = Date.now()) {
  return canSpin(turtle, now);
}

function questIsDue(turtle, now) {
  const started = stampMs(turtle?.quest?.startedAt);
  if (!started) return false;
  return started + (turtle.quest.ms || 0) <= now;
}

/**
 * What a prize is actually worth on THIS quest, in millis.
 *
 * Clamped to the time genuinely remaining, which matters more than it looks.
 * Without it a twelve-hour prize on a two-hour trip drives `ms` negative, and
 * a negative quest length is a quest that ended before it started — every
 * clock in the game reads off that number.
 */
export function rushMs(turtle, prizeHours, now = Date.now()) {
  const started = stampMs(turtle?.quest?.startedAt);
  const ms = turtle?.quest?.ms || 0;
  if (!started) return 0;
  const remaining = Math.max(0, started + ms - now);
  return Math.min(prizeHours * HOUR_MS, remaining);
}

/** The quest's new length after a prize is applied. Never below zero, and
 *  never longer than it was. */
export function rushedQuestMs(turtle, prizeHours, now = Date.now()) {
  const ms = turtle?.quest?.ms || 0;
  return Math.max(0, ms - rushMs(turtle, prizeHours, now));
}
