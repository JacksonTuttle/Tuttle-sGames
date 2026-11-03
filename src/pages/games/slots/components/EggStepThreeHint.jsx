/**
 * EggStepThreeHint — the last step of the easter egg, behind a button in the
 * slots paytable.
 *
 * ── WHAT WAS ASKED FOR ──────────────────────────────────────────────────────
 *
 * "Can we then show step 3 here? Basically after when someone completes step
 * 1/2, for them to find the answer to step 3, have a little hint button that
 * shows up and when they click on it it tells them how to complete step 3. I
 * want this to be right underneath 'Payouts are multiples of your line
 * bet…'."
 *
 * ── A BUTTON, WHERE THE WARFARE ONE IS PLAIN TEXT ───────────────────────────
 *
 * That difference was asked for and it is also right, for a reason worth
 * writing down: this is the LAST step. Somebody who has got this far has done
 * ten deliberate taps across two screens and may well want to work the rest
 * out themselves — the Shop is the obvious place to look next, and there are
 * only so many things on it. Printing the answer unasked would take the end of
 * the hunt away from the person who had nearly finished it.
 *
 * So the egg shows, the answer does not, and tapping is the player saying out
 * loud that they would rather be told. It also means the paytable gains one
 * small button rather than a paragraph.
 *
 * ── IT IS INVISIBLE TO EVERYBODY ELSE ───────────────────────────────────────
 *
 * Renders null unless a run is actually on step three. The slots paytable is
 * one of the most-read panels in the game and a secret printed there for
 * everybody is not a secret.
 *
 * ── AND THE TAPS HERE DO NOT COUNT ──────────────────────────────────────────
 *
 * No control on this screen emits an egg token, so reading the hint — and
 * opening the paytable to find it — cannot cost the run. Same property the
 * Turtle Warfare page relies on, and the reason the one-minute window had to
 * go before either hint could exist.
 */
import { useState, useSyncExternalStore } from 'react';
import { eggStepInProgress, eggStepTaps, subscribeEggStep } from '../../../../utils/easterEgg';

export default function EggStepThreeHint() {
  /**
   * useSyncExternalStore, because the run lives in module state outside React
   * and changes without a render. Reading it during render would be an impure
   * read React may tear on; setting it from an effect trips
   * react-hooks/set-state-in-effect, which is the lint gate's biggest
   * remaining backlog in this repo and not a thing to add to.
   */
  const step = useSyncExternalStore(subscribeEggStep, eggStepInProgress, () => 0);
  const [told, setTold] = useState(false);

  if (step !== 3) return null;

  if (!told) {
    return (
      <button type="button" className="slots-egg-hint-btn" onClick={() => setTold(true)}>
        🥚 Stuck on the last one?
      </button>
    );
  }

  return (
    <div className="slots-egg-hint" role="status">
      <strong>It finishes in the Shop.</strong> Tap{' '}
      {/* Read off EGG_SEQUENCE, never typed: a hint that disagrees with the
          sequence sends somebody to a wrong tap, which starts them over, and
          the thing that lied to them is the thing meant to help. */}
      <strong>{eggStepTaps(3).join(', then ')}</strong>.
    </div>
  );
}
