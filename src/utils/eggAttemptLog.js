/**
 * eggAttemptLog.js — who has been hunting the easter egg, and how close.
 *
 * ── WHAT WAS ASKED FOR ──────────────────────────────────────────────────────
 *
 * "Can we also keep a log of the people that have tried to get close to the
 * Easter egg and what the farthest step they have gotten is? Only for admin to
 * see."
 *
 * One row per player in `eggAttempts/{uid}`: the farthest of the three steps
 * they have reached, when they last reached one, and how many times. LISTED
 * only by an admin, in the panel on Settings — a player may fetch the single
 * row that is about them, which is what this module does before writing, and
 * cannot enumerate the collection.
 *
 * THAT DISTINCTION IS NOT PEDANTRY, IT IS THE BUG THIS SHIPPED WITH. The rule
 * was `allow read: if isAdminEmail()` and the read below was refused for every
 * non-admin, so the panel showed one hunter while two people had been hunting.
 * See docs/firestore-rules-notes.md.
 *
 * ── WHY THERE WAS NOTHING TO READ BEFORE ────────────────────────────────────
 *
 * The egg is silent by design. Until this, the only trace a run ever left
 * anywhere was the payout on the eighteenth tap — so a run that died on tap
 * six, a run that was never started, and a phone running a build without the
 * feature in it were all the same thing from the outside, and "has anybody
 * even been trying?" had no answer at all. EggRunReadout answers it for the
 * device you are holding; this answers it for the family.
 *
 * ── IT WRITES AT A STEP BOUNDARY, AND NOWHERE ELSE ──────────────────────────
 *
 * Not per tap. Eighteen writes a run would be absurd for a joke, and worse,
 * the first of them would fire on somebody turning the roulette dealer voice
 * off — so the log would fill with people who were not hunting anything.
 *
 * A step is five deliberate taps inside a minute, which nobody does by
 * accident. So: at most three writes a run (step one, step two, the finish),
 * and none at all from a player who never goes near it.
 *
 * ── NOTHING MAY EVER BE PAID ON THIS ────────────────────────────────────────
 *
 * `best` is the browser's word for it. No server watches the taps, so a player
 * who wanted a row claiming step 3 could write one, and no rule can tell that
 * from a real run. What makes that pointless rather than dangerous is that the
 * prize is bounded somewhere else entirely: claimEasterEgg reads `eggFoundAt`
 * off the user document inside a transaction and never looks at this
 * collection.
 *
 * THAT IS A PROPERTY TO KEEP. The day a payout, a badge or a leaderboard reads
 * `best`, a forged row becomes money — and the answer then is not a tighter
 * rule here, because there isn't one; it is to move the decision to a server,
 * the way the grand jackpot and the egg itself both had to. The long form is in
 * docs/firestore-rules-notes.md under "the easter egg attempt log".
 *
 * ── AND IT MUST NOT BE ABLE TO BREAK THE RUN IT IS RECORDING ────────────────
 *
 * Every path here swallows its own failure. The player is mid-sequence on a
 * one-minute clock; an offline phone, a refused write or a missing collection
 * must cost them a log entry and not the egg. Nothing here is awaited by
 * anything the player can see.
 */
import { doc, getDoc, setDoc, increment, serverTimestamp } from 'firebase/firestore';
import { db, auth } from '../firebase';
import { subscribeEgg, subscribeEggStep, EGG_STEP_ENDS } from './easterEgg';

/**
 * The step number the finish counts as.
 *
 * EGG_STEP_ENDS covers the two steps that end mid-sequence; completing the
 * thing is the step after the last of those. Derived rather than written as
 * `3`, so adding a fourth step to the egg does not quietly leave this log
 * capping at three — though note the rules also bound `best` at 3, and that
 * number would have to move with it. eggAttemptLog.test.js asserts the two
 * agree.
 */
export const EGG_FINAL_STEP = EGG_STEP_ENDS.length + 1;

/**
 * What this device has already written, so one run does not write the same
 * step twice.
 *
 * Also the reason `best` is not read back before every write: the rules refuse
 * a row whose `best` falls, so a write has to know the stored watermark. One
 * read per session gets it, and after that this cache is ahead of or level
 * with the server for every write this device makes. A second device racing
 * the same account would lose a `tries` increment and nothing else.
 *
 * Stays null while the read has not SUCCEEDED, which is deliberate — see the
 * read itself. A failed read is a read to try again, not a watermark of zero
 * to remember.
 */
let known = null;

/**
 * Record that this account reached `step`.
 *
 * Returns a promise so the tests can wait for it, but no caller does: see the
 * header. Resolves to true when something was written.
 */
export async function recordEggStep(step) {
  try {
    const user = auth.currentUser;
    // Nobody to attribute it to. The rules refuse an anonymous write as well
    // (see !isGuest()); this is the same decision made early so a guest does
    // not spend a round trip discovering it.
    if (!user || user.isAnonymous) return false;
    if (!Number.isInteger(step) || step < 1 || step > EGG_FINAL_STEP) return false;

    const ref = doc(db, 'eggAttempts', user.uid);
    if (known === null) {
      /**
       * A FAILED READ MUST NOT ABANDON THE WRITE, and the first version of
       * this let it. The read was refused for every non-admin — `allow read`
       * on eggAttempts was admin-only, and the client reads the watermark
       * before writing — so the catch below swallowed it and NOBODY was ever
       * logged. The rule is fixed; this is the belt.
       *
       * Falling through with a watermark of 0 is safe because the rule is the
       * real watermark: a `best` that would fall is refused by the server, so
       * the worst a guessed 0 does is spend one refused write. Not cached, so
       * a read that failed because the phone was in a tunnel is retried on the
       * next step rather than written off for the session.
       */
      let seen = null;
      try {
        const snap = await getDoc(ref);
        seen = { best: snap.exists() ? (snap.data().best || 0) : 0 };
      } catch { seen = null; }
      if (seen) known = seen;
    }
    // Already logged this far. The taps keep working after the prize has been
    // paid — somebody showing a friend how to do it runs the whole sequence
    // again — and that is not a new attempt worth a row.
    if (known && step <= known.best) return false;

    await setDoc(ref, {
      best: step,
      // Server-stamped, like every other log in this app: a time the writer
      // chose cannot say WHEN somebody was hunting, which is most of what the
      // column is for.
      at: serverTimestamp(),
      // increment() rather than known.tries + 1, so two tabs of the same
      // account cannot settle on the same total. The rule requires exactly
      // +1, and Firestore resolves the transform before the rule sees it.
      tries: increment(1),
    }, { merge: true });
    known = { best: step };
    return true;
  } catch {
    // Deliberately silent, and NOT logClientError. A refused or offline write
    // here is worth nothing to anybody: the player loses a row in a curiosity
    // list, and filing a crash report for it would put noise in the one panel
    // that has to stay readable.
    return false;
  }
}

/**
 * Start listening. Idempotent, so every screen that might be first can call it.
 *
 * Subscribed rather than called from the tap handlers because the three
 * screens are three routes and the sequence crosses all of them — and because
 * easterEgg.js is deliberately pure and must not import Firebase (its imports
 * land in the chunk the three lazy screens share, and the first load has about
 * a kilobyte of room in it).
 */
let offs = null;
export function startEggAttemptLog() {
  if (offs) return;
  offs = [
    subscribeEggStep((step) => { recordEggStep(step); }),
    subscribeEgg(() => { recordEggStep(EGG_FINAL_STEP); }),
  ];
}

/**
 * Test seam. Both pieces of module state, and the subscriptions with them —
 * a reset that left the old listeners attached would have every later test
 * writing through the previous one's mock.
 */
export function __resetEggAttemptLog() {
  if (offs) for (const off of offs) off();
  offs = null;
  known = null;
}
