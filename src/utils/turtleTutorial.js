/**
 * turtleTutorial.js — the guided first run of Turtle Traveler Tycoon.
 *
 * The hatchery already explains the game in three lines and the ? button holds
 * the full rules. What neither of those does is get a new player through the
 * one loop that makes the game make sense: collect, send him out, wait, bring
 * him home, spend it. Reading that is not the same as having done it once, and
 * the gap between them is where a tycoon game loses people — everything is on
 * a clock, so a player who taps the wrong thing first waits two hours to find
 * out.
 *
 * HOW PROGRESS IS TRACKED, and why it is not stored on the server.
 *
 * Almost all of it is DERIVED from the turtle document, which already records
 * everything the tutorial needs to know:
 *
 *   · he has been collected from    collectedAt has moved past createdAt
 *   · he is out, or is home due     the quest, and its clock
 *   · he has been upgraded          any rank above 1
 *
 * That means no new field, no new write, and no new security rule — and it
 * means a player who reaches a new phone half way through does not get told to
 * empty a satchel they emptied yesterday. A tutorial is not worth a write on
 * every tap, and it is definitely not worth widening the ruleset.
 *
 * The one thing derivation cannot see is the MIDDLE of the loop. A quest that
 * has been claimed leaves the document looking exactly like one that was never
 * started — the quest is cleared, and `collectedAt` moves the same way a plain
 * collection moves it. So a purely derived tutorial walks a player forward to
 * "bring him home" and then, the moment they do, drops them back to "send him
 * out" — the single most confusing thing it could possibly do.
 *
 * So there is a local high-water mark as well, and the step is the FURTHEST of
 * the two. Derivation carries the milestones across devices; the local mark
 * stops the step ever moving backwards on the device actually being used. If
 * localStorage is empty the derived floor still holds, which is why losing it
 * costs at most one repeated hint rather than the whole sequence.
 */

/** The milestones, in order. The tutorial's whole state is "which of these has
 *  happened", and both halves above resolve to one of these numbers. */
export const TUT = {
  NOTHING: 0,
  COLLECTED: 1,
  SENT: 2,
  CLAIMED: 3,
  UPGRADED: 4,
};

/** Past this, the walkthrough is finished and never shows again. */
export const TUT_DONE = TUT.UPGRADED;

const KEY = (uid) => `tt.tut.${uid}`;

/**
 * `createdAt` and `collectedAt` are both stamped by the same write when a
 * turtle hatches, so they land within the same server timestamp — but they are
 * two separate sentinels and nothing promises they resolve to the identical
 * millisecond. A few seconds of slack is what separates "he has never been
 * collected from" from "these two stamps disagree slightly".
 */
export const HATCH_GRACE_MS = 5000;

/**
 * What the turtle document alone proves has happened.
 *
 * A FLOOR, not an answer — it can only ever under-report, never over-report,
 * which is the safe direction for something that decides what a player is
 * told to do next.
 */
export function derivedMilestone(turtle) {
  if (!turtle) return TUT.NOTHING;
  const ranks = (turtle.fortune || 1) + (turtle.speed || 1)
    + (turtle.shell || 1) + (turtle.satchel || 1);
  if (ranks > 4) return TUT.UPGRADED;
  if (turtle.quest) return TUT.SENT;
  const created = ms(turtle.createdAt);
  const collected = ms(turtle.collectedAt);
  if (created && collected && collected > created + HATCH_GRACE_MS) return TUT.COLLECTED;
  return TUT.NOTHING;
}

const ms = (v) => {
  if (!v) return 0;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v === 'number') return v;
  return 0;
};

/** The local high-water mark. Any failure reads as "nothing recorded", which
 *  falls back on the derived floor rather than breaking the screen — private
 *  browsing and a full disk both land here. */
export function storedMilestone(uid) {
  try {
    const raw = window.localStorage.getItem(KEY(uid));
    const n = Number(raw);
    return Number.isFinite(n) ? Math.max(TUT.NOTHING, Math.min(TUT_DONE, n)) : TUT.NOTHING;
  } catch { return TUT.NOTHING; }
}

/** Record a milestone. Only ever moves forward — passing an earlier one is a
 *  no-op rather than a rewind, so the order handlers happen to fire in cannot
 *  walk a player backwards. */
export function recordMilestone(uid, milestone) {
  try {
    if (milestone <= storedMilestone(uid)) return;
    window.localStorage.setItem(KEY(uid), String(milestone));
  } catch { /* nothing to do; the derived floor still applies */ }
}

/** Give up on the walkthrough. Skipping is finishing — a tutorial that comes
 *  back after being dismissed is a tutorial nobody trusts the × on. */
export function skipTutorial(uid) { recordMilestone(uid, TUT_DONE); }

/**
 * ── THE FULL WALKTHROUGH, OPENED ONCE BY ITSELF ─────────────────────────────
 *
 * Separate from the milestones above, which track the coach bar — the hints
 * that point at real controls during the first loop. This is the five-minute
 * sandbox tour, and until now it was a button on the hatchery that a new
 * player could walk straight past.
 *
 * A player starting fresh is taken through it automatically instead. ONCE:
 * this records that it has been shown, so it never ambushes anybody twice.
 *
 * MARKED WHEN IT OPENS, NOT WHEN IT FINISHES, and that is the important half.
 * Marking it on the way out would mean anybody who closed the app thirty
 * seconds in — or was interrupted, or lost signal — gets a five-minute
 * tutorial thrown at them again the next time they open the game, which is
 * exactly the behaviour that makes people learn where the Skip button is
 * rather than read anything.
 *
 * Stored per device, like the milestones. That is right rather than merely
 * convenient: it only ever fires for a player with NO TURTLE, so somebody who
 * has already hatched one will never see it again on a new device either way.
 */
const TOUR_KEY = (uid) => `tt.tour.${uid}`;

/** Has the walkthrough already been put in front of this player? Any storage
 *  failure reads as "yes", because the cost of being wrong that way is one
 *  missed tutorial, and the other way is one that cannot be got rid of. */
export function tourShown(uid) {
  try { return window.localStorage.getItem(TOUR_KEY(uid)) === '1'; }
  catch { return true; }
}

export function markTourShown(uid) {
  try { window.localStorage.setItem(TOUR_KEY(uid), '1'); } catch { /* see above */ }
}

/** How far along this player really is. */
export function milestone(uid, turtle) {
  return Math.max(derivedMilestone(turtle), storedMilestone(uid));
}

export const tutorialDone = (uid, turtle) => milestone(uid, turtle) >= TUT_DONE;

/**
 * THE STEPS.
 *
 * `tab` is the tab this step lives on, so the coach can send the player to the
 * right place rather than describing where it is. `target` names the control
 * being talked about, which the screen highlights — on a phone, "tap Collect"
 * with nothing indicated is a scavenger hunt.
 */
export const TUT_STEPS = {
  collect: {
    id: 'collect', n: 1, tab: 'quests', target: 'collect',
    title: 'Empty his satchel',
    body: 'He has been finding coins since the moment he hatched, whether the app '
        + 'was open or not. Take them.',
  },
  quest: {
    id: 'quest', n: 2, tab: 'quests', target: 'board',
    title: 'Send him out',
    body: 'A quest pays far more than the trickle ever will. Start with the Short '
        + 'Trip — two real hours, and the safest road there is.',
  },
  waiting: {
    id: 'waiting', n: 3, tab: 'quests', target: null,
    title: 'Now you wait',
    body: 'He is genuinely gone for hours. Close the app — the clock is the '
        + "server's, so it runs whether you watch it or not.",
  },
  claim: {
    id: 'claim', n: 3, tab: 'quests', target: 'claim',
    title: 'He is back',
    body: 'Welcome him home and see what he found. Nothing is paid until you do.',
  },
  upgrade: {
    id: 'upgrade', n: 4, tab: 'upgrades', target: 'upgrades',
    title: 'Spend it on him',
    body: 'Fortune raises the trickle and every haul at once, so it is the one to '
        + 'buy first. This is the last step — the rest is yours.',
  },
};

export const TUT_TOTAL = 4;

/**
 * Which step to show right now, or null when there is nothing to say.
 *
 * The live quest beats the milestone, and it has to: a player who is part way
 * through their first quest should be told to wait, not told to start one. The
 * milestone decides only what they have NOT done yet.
 */
export function tutorialStep(uid, turtle, { questDone = false } = {}) {
  if (!turtle || tutorialDone(uid, turtle)) return null;
  const at = milestone(uid, turtle);
  if (turtle.quest) {
    // A capture takes over the whole screen and has its own explanation on it.
    // Talking over that would be the tutorial's worst moment to interrupt.
    if (turtle.quest.captured) return null;
    return questDone ? TUT_STEPS.claim : TUT_STEPS.waiting;
  }
  if (at >= TUT.CLAIMED) return TUT_STEPS.upgrade;
  if (at >= TUT.COLLECTED) return TUT_STEPS.quest;
  return TUT_STEPS.collect;
}
