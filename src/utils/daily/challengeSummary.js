import { CHALLENGE_TIERS, isChallengeComplete } from './challenges';
import { freeBoxCount } from './challengeProgress';

/**
 * What the Tuttle's Challenges header says while the card is FOLDED.
 *
 * ── WHY THIS IS A FUNCTION AND NOT THREE LINES OF JSX ───────────────────────
 *
 * Because it is the one thing that makes folding the card safe. The card pays
 * loot boxes; a collapsed card that said nothing would quietly bury a box
 * somebody had already earned, and they would have no way of knowing. Tidier
 * screen, worse off player — exactly the trade an app should not make on
 * somebody's behalf.
 *
 * So the rule is: if anything is waiting, the fold has to say so. That is a
 * property worth a test rather than a glance, which means it has to be
 * reachable without rendering a card that wants Firestore.
 *
 * ── "READY" MEANS ANYTHING THAT STILL OWES YOU SOMETHING ────────────────────
 *
 * Two different states, and missing either would hide a reward:
 *   - finished but not claimed — the Claim button is live;
 *   - claimed, but the box it won is still sitting unopened.
 * The second is easy to forget precisely because the challenge looks done.
 */
export function challengeSummary({ today, state, guest = false, tiers = CHALLENGE_TIERS }) {
  if (guest || !today) return null;

  let ready = 0;
  let done = 0;
  for (const tier of tiers) {
    const c = today[tier.id];
    if (!c) continue;
    const complete = isChallengeComplete(c, state?.prog ?? {});
    if (complete) done += 1;
    const claimed = (state?.claimedIds ?? []).includes(c.id);
    const banked = freeBoxCount(state?.freeBoxes ?? {}, tier.box);
    if ((complete && !claimed) || (claimed && banked > 0)) ready += 1;
  }

  return { ready, done, total: tiers.length };
}
