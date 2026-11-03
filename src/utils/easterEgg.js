/**
 * easterEgg.js — the easter egg, and the taps that find it.
 *
 * ── WHAT IT IS ──────────────────────────────────────────────────────────────
 *
 * Eighteen taps across three screens, in order:
 *
 *   1. Roulette — the dealer-voice button, five times (on, off, on, off, on)
 *   2. Friends  — Add, Stats, Requests, Friends, Add
 *   3. Shop     — the coin balance five times, Expand all, Inventory,
 *                 Collapse all
 *
 * Find it FIRST and the account is paid 25,000,000,000 coins. Find it after
 * somebody else already has and it is 25,000. Either way, once per account —
 * except for an admin, who may run it as often as they like. An admin can also
 * give somebody else the chance again from Settings.
 *
 * ── IT IS NOT A SECRET, IT IS A ONE-SHOT, AND THAT IS THE WHOLE SECURITY ────
 *
 * The first-finder prize is a thousand times the grand slots jackpot and
 * twenty-five thousand times the daily gambling cap — not merely the largest
 * payout in the game but three orders of magnitude past anything else that can
 * be won. The sequence
 * itself protects nothing: it is in the bundle, which is in every phone, and
 * anybody willing to read it can find the taps in a moment. Nothing here
 * pretends otherwise.
 *
 * What bounds it is that it pays EXACTLY ONCE PER ACCOUNT, and that the
 * decision is not the browser's. `claimEasterEgg` in functions/index.js reads
 * `eggFoundAt` off the user document inside a transaction, refuses if it is
 * already set, and pays with the Admin SDK. `eggFoundAt` is on
 * protectedUserFields() in firestore.rules, so no client write can set it,
 * clear it, or reach around it.
 *
 * So a forger gets what an honest player gets: whatever tier is live, once.
 * And the tiers are what make the taps leaking out of the bundle survivable —
 * the twenty-five billion is gone the moment one person has it, and what is
 * left for everybody who reads the source afterwards is 25,000.
 *
 * THIS IS THE SAME CALL THE GRAND JACKPOT MADE, for the same reason, written
 * down in CLAUDE.md: "when a prize is too large for a bound, the browser must
 * not be the one who decides it won." A rate bound could not tell a forged
 * five diamonds from a real one. A once-ever bound CAN tell a second claim
 * from a first — but only if something other than the phone is holding the
 * count.
 *
 * ── WHY THIS FILE IS PURE ───────────────────────────────────────────────────
 *
 * No imports at all, deliberately. Three LAZY screens call noteEggStep() on
 * every tap of the controls above, so whatever this file imports is pulled
 * into whichever chunk those three share — and the first load has about a
 * kilobyte of room in it (see scripts/lib/bundleBudget.mjs). The claim talks
 * to a Cloud Function and the prize paints a modal; both live elsewhere and
 * are reached only when the sequence actually completes, which for any given
 * account happens at most once ever.
 */

/**
 * What finding it pays, in the two tiers.
 *
 * EGG_PRIZE goes to the FIRST person to find it who is not an admin, once
 * ever; EGG_LATE_PRIZE to everybody after them. Which one a claim lands in is
 * the server's decision and not this file's — see planEggClaim() — so these
 * are here for the copy on screen and for the drift test, never to work out
 * what somebody is owed.
 *
 * The Cloud Function carries its own copies, because rules and functions
 * cannot import from src, and easterEgg.test.js reads BOTH numbers back out
 * of functions/lib/easterEggPrize.js and fails the build if they drift.
 */
export const EGG_PRIZE = 25000000000;
export const EGG_LATE_PRIZE = 25000;

/*
 * THERE USED TO BE A ONE-MINUTE WINDOW HERE, and it is gone on request.
 *
 * It was never the security — the payout is bounded by the Cloud Function's
 * once-ever check and by the crown, and the comment that introduced the clock
 * said as much: it gated the fun, not the money. What it actually did was
 * punish the person doing it RIGHT. The sequence crosses three screens, two of
 * them behind a tab bar, and anybody who stopped to read a hint, took a phone
 * call or simply moved at a normal speed lost the run with nothing on screen
 * to say why — which is most of what "I have not been able to reproduce this"
 * was about the first time.
 *
 * What is left still makes it a sequence: a wrong tap starts over. That is the
 * part that stops somebody stumbling into it, and it never needed a clock.
 */

/**
 * How long a step's nudge stays on screen.
 *
 * Here rather than in EggStepToast.jsx, where it started: a component file
 * that exports a constant trips react-refresh/only-export-components, which
 * is the lint gate's most common complaint in this repo and is written up in
 * CLAUDE.md. It also belongs next to the window it is measured against — long
 * enough to read twice, and comfortably shorter than the minute it appears
 * inside.
 */
export const EGG_TOAST_MS = 3200;

/**
 * The taps, in order, as one flat list.
 *
 * Flat rather than three nested steps because the matching is the same
 * whichever screen a token came from, and a step boundary would be a second
 * thing to keep in step with no behaviour behind it. The screens are visible
 * in the prefixes.
 *
 * THE LAST TOKEN IS A SHOP ONE AND THAT IS LOAD-BEARING: the prize modal is
 * rendered by ShopPage, which is where the player must be standing when the
 * sequence completes. Reorder this and the payout still happens and nobody is
 * told — easterEgg.test.js asserts the last token is a `shop:` one so that
 * cannot happen quietly.
 */
export const EGG_SEQUENCE = Object.freeze([
  // Roulette: the dealer-voice button, five taps — on, off, on, off, on.
  'sound', 'sound', 'sound', 'sound', 'sound',
  // Friends: the sub-tabs. The screen opens on Friends, so this is five taps.
  'friends:add', 'friends:stats', 'friends:requests', 'friends:friends', 'friends:add',
  // Shop: the coin balance, five taps.
  'shop:coins', 'shop:coins', 'shop:coins', 'shop:coins', 'shop:coins',
  /**
   * Shop: the sections button, the Inventory tab, the sections button again.
   *
   * ONE TOKEN FOR BOTH TAPS OF THAT BUTTON, and the first version of this had
   * two — `shop:expand` then `shop:collapse`, keyed off which way the button
   * was pointing. That made the egg unfindable for most people, quietly:
   *
   * The Shop remembers which sections you left open, in localStorage, per
   * device. Arrive with anything open and the button reads "Collapse all", so
   * the first tap emitted `shop:collapse` where the sequence wanted
   * `shop:expand`, and the run died with nothing on screen to say why.
   *
   * Worse, it was SELF-INFLICTED AND PERMANENT. Step three is "Expand all" —
   * so one attempt that got that far left every section open, and from then on
   * the button said "Collapse all" on arrival for ever. Trying again could
   * never work. That is what "I have not been able to reproduce this" was.
   *
   * What the player was ever asked to do is tap that button, go to Inventory,
   * and tap it again. Which way round it reads is the shop's business, not the
   * egg's.
   */
  'shop:sections', 'shop:inventory', 'shop:sections',
]);

/**
 * Where each step ends, as a position in EGG_SEQUENCE.
 *
 * Only the first two. The third does not end in a step, it ends in the prize,
 * and the modal is already told about that through subscribeEgg.
 *
 * ── WHY "STARTED" IS FIVE TAPS AND NOT ONE ──────────────────────────────────
 *
 * "Can we give a quick notification when someone starts the Easter egg, so
 * they know they started it."
 *
 * Firing on the FIRST tap would fire on the first tap of the dealer-voice
 * button — which is somebody turning the dealer off, the most ordinary thing
 * there is to do on that screen, and they would get a mysterious toast every
 * single time. It would also hand the secret to everybody who ever touched
 * that button, which is the opposite of an easter egg.
 *
 * Five taps of one button in a row is not something anybody does by accident. That is the point at which somebody HAS started it, and it is the
 * first moment where telling them is a reward rather than a spoiler.
 */
export const EGG_STEP_ENDS = Object.freeze([5, 10]);

/**
 * What the control behind each token is CALLED on screen.
 *
 * Here rather than in the two components that need it, because they would
 * otherwise be two hand-written copies of the same list: the admin readout
 * says which tap is next, and the Turtle Warfare rules panel spells out step
 * two for somebody who has started. Two copies of a list is how the turtle
 * roads drifted and minted coins, and that was a list of seven strings too.
 */
export const EGG_TAP_LABEL = Object.freeze({
  sound: 'the dealer-voice button',
  'friends:friends': 'Friends',
  'friends:stats': 'Stats',
  'friends:add': 'Add',
  'friends:requests': 'Requests',
  'shop:coins': 'the coin balance',
  'shop:sections': 'Expand/Collapse all',
  'shop:inventory': 'Inventory',
});

/** Where each step starts and stops in EGG_SEQUENCE: [0,5), [5,10), [10,18). */
const STEP_BOUNDS = Object.freeze([0, ...EGG_STEP_ENDS, EGG_SEQUENCE.length]);

/**
 * One step's taps, in order, as the words actually printed on the controls,
 * with consecutive repeats folded up.
 *
 * DERIVED FROM EGG_SEQUENCE rather than typed out, so reordering the sequence
 * moves every hint with it. A hint that says "Add, Stats, Requests, Friends,
 * Add" while the sequence wants something else is worse than no hint: the
 * player follows it, the run dies on the first wrong tap, and the thing that
 * lied to them is the thing that was supposed to help.
 *
 * THE FOLDING IS WHAT MAKES STEP THREE READABLE. Spelled out it begins "the
 * coin balance, the coin balance, the coin balance, the coin balance, the coin
 * balance", which is five instructions where there is one. Nobody follows a
 * list like that without losing count, and losing count is a wrong tap.
 */
export function eggStepTaps(step) {
  const taps = EGG_SEQUENCE.slice(STEP_BOUNDS[step - 1], STEP_BOUNDS[step]);
  const runs = [];
  for (const t of taps) {
    const label = EGG_TAP_LABEL[t] || t;
    const last = runs[runs.length - 1];
    if (last && last.label === label) last.times += 1;
    else runs.push({ label, times: 1 });
  }
  return runs.map((r) => (r.times > 1 ? `${r.label} ${r.times} times` : r.label));
}

/**
 * Which step a run in progress is WORKING ON — 1, 2 or 3, or 0 for nothing.
 *
 * One function rather than a predicate per hint, because there are two hints
 * now and there was very nearly a third copy of the same two comparisons. The
 * call sites are a Turtle Warfare rules page and a slots paytable, and neither
 * has any business knowing what the numbers in EGG_STEP_ENDS mean.
 *
 * Note the off-by-one that is not one: `at` is how many taps have LANDED, so
 * at 5 step one is finished and step two is what they are on.
 */
export const eggStepInProgress = () => {
  const at = progress.at;
  if (at <= 0) return 0;
  if (at < EGG_STEP_ENDS[0]) return 1;
  if (at < EGG_STEP_ENDS[1]) return 2;
  return 3;
};

/** Nothing in progress. */
const IDLE = Object.freeze({ at: 0 });

/**
 * Where a wrong tap drops a run back to: the start of the step it is in.
 *
 * A FINISHED STEP STAYS FINISHED, which is the whole of what was asked for —
 * "if someone gets step 1 but messes up on step 2, they do not have to redo
 * step 1 in order to retry step 2". Only completing the thing clears it.
 */
function stepStart(at) {
  let start = 0;
  for (const end of EGG_STEP_ENDS) if (at >= end) start = end;
  return start;
}

/**
 * One tap against a run in progress. Pure, and the whole state machine.
 *
 * A WRONG TAP STARTS THE CURRENT STEP OVER, and nothing before it. It used to
 * start the WHOLE THING over, which with eighteen taps across three screens
 * meant one fumble on the Friends tabs sent you back to the roulette table to
 * do five taps you had already done — and step three is eight taps long, so
 * the back half of the egg was the part nobody could finish.
 *
 * Each step is still a sequence: get the order wrong inside one and you do
 * that one again. That is what stops anybody stumbling into this, and with
 * the clock gone it is the only thing that does. What it no longer does is
 * punish you for the steps you already got right.
 *
 * The one subtlety is that the wrong tap may itself be the FIRST TAP OF THE
 * STEP — six taps of the dealer voice is five of them followed by the start
 * of a fresh attempt, not a dead run, and a sixth tap of the Shop balance is
 * the same thing a step later. So the reset checks that before giving up.
 * Without it, one extra tap anywhere would leave the run stuck at a step
 * boundary with no way to know why.
 *
 * TAKES NO CLOCK AT ALL, which is the shape of the change rather than a
 * detail: there is no `now` to pass and nothing to pass it from, so a caller
 * cannot quietly reintroduce a window by handing this a stale timestamp.
 */
export function advance(state, token) {
  const at = (state || IDLE).at;

  if (EGG_SEQUENCE[at] === token) {
    const next = at + 1;
    // Finished. Back to idle, so the tap after the prize does not land
    // mid-sequence on a run nobody started — and so that somebody doing the
    // whole thing again does the WHOLE thing again, banked steps included.
    if (next === EGG_SEQUENCE.length) return { state: IDLE, done: true };
    return { state: { at: next }, done: false };
  }

  const start = stepStart(at);
  if (token === EGG_SEQUENCE[start]) return { state: { at: start + 1 }, done: false };
  return { state: start === 0 ? IDLE : { at: start }, done: false };
}

/**
 * The run in progress, for the whole app.
 *
 * Module scope, because the three screens are three separate routes and the
 * sequence crosses all of them — component state would be thrown away by the
 * first navigation, which is the second tap. Memory only, not sessionStorage:
 * a reload loses whatever has been tapped, which costs a retry and nothing
 * else, and there is no state here worth making durable.
 *
 * WITH THE CLOCK GONE A RUN LASTS AS LONG AS THE TAB DOES, which is the point:
 * somebody can start it, go and read the Turtle Warfare rules for the next
 * step, and carry on where they left off.
 */
let progress = IDLE;
const listeners = new Set();
const stepListeners = new Set();

/** Tell a set of listeners, without letting one broken one eat the rest. A
 *  copy, so a listener that unsubscribes itself does not change the set being
 *  walked. */
function tell(set, arg) {
  for (const fn of [...set]) {
    try { fn(arg); } catch { /* an easter egg must not break the screen */ }
  }
}

/**
 * Note one tap. Returns true if that tap just completed the sequence.
 *
 * Never throws: it is called from the onClick of a sound button, a tab and a
 * balance, and an easter egg must not be able to break the screen it is hidden
 * on.
 *
 * TAKES NO TIMESTAMP, since the window went. It used to, and a dozen tests
 * still handed it one — which is how a fixture that seeded the first ten taps
 * at times 0..9 and then tapped on the real clock came to read as an expired
 * run. There is nothing left for a clock to get wrong.
 */
export function noteEggStep(token) {
  try {
    const before = progress.at;
    const { state, done } = advance(progress, token);
    progress = state;
    if (!done) {
      /**
       * A step just finished. Told AFTER the state has moved, so a listener
       * that reads eggProgress() sees the tap it is being told about.
       *
       * `state.at > before` IS LOAD-BEARING NOW THAT STEPS ARE BANKED. A
       * wrong tap drops back TO a step boundary — 10 is both "step two just
       * finished" and "step three was fumbled" — so without this, every
       * fumble in step three would pop the step-two toast again, and every
       * fumble in step two the step-one one. A forward tap is the only way
       * `at` goes up, so this says "reached" rather than "is at".
       */
      const step = EGG_STEP_ENDS.indexOf(state.at);
      if (state.at > before && step >= 0) tell(stepListeners, step + 1);
      return false;
    }
    tell(listeners, undefined);
    return true;
  } catch {
    return false;
  }
}

/** Told when the sequence completes. Returns its own unsubscribe. */
export function subscribeEgg(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * Told when a STEP finishes, with its number (1 or 2). Returns its own
 * unsubscribe.
 *
 * Separate from subscribeEgg rather than one subscription with an event
 * shape, because the two have different audiences and different lifetimes:
 * the prize is claimed once ever by a modal on the Shop, and these are
 * passing toasts on the two screens the steps end on. Folding them together
 * would mean every listener filtering for the half it does not want.
 */
export function subscribeEggStep(fn) {
  stepListeners.add(fn);
  return () => stepListeners.delete(fn);
}

/** How far through a run is, for tests. Not shown anywhere: a progress meter
 *  would turn eighteen taps into a puzzle with a hint. */
export const eggProgress = () => progress;

/** Test seam — the run is module state and has to be resettable. */
export function __resetEggProgress() { progress = IDLE; }
