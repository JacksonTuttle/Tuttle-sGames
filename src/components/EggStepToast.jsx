/**
 * EggStepToast — a nudge when a step of the easter egg lands.
 *
 * ── WHAT WAS ASKED FOR ──────────────────────────────────────────────────────
 *
 * "Can we give a quick notification when someone starts the Easter egg for the
 * user? So they know they started it. And also give them another notification
 * when they complete step 2."
 *
 * Step one ends on Roulette and step two ends on Friends, so this is rendered
 * by both of those screens. Step three does not get one: it ends in the prize,
 * which is a modal of its own on the Shop.
 *
 * ── IT MUST NOT COST THEM THE RUN ───────────────────────────────────────────
 *
 * The whole sequence is on a one-minute clock, and the toast appears in the
 * middle of it, over the screen they are still tapping. So:
 *
 *   · `pointer-events: none`, which is the load-bearing line in the
 *     stylesheet. A toast that sat over the Friends sub-tabs and swallowed one
 *     tap would break the very run it is congratulating, and the player would
 *     have no way to know why.
 *   · no button, nothing to dismiss, nothing to read carefully. It goes by
 *     itself.
 *   · it says nothing about what to do next. Somebody who stumbled into five
 *     taps of the dealer voice learns that something exists, which is the
 *     reward being asked for here; they do not get told the rest of it.
 */
import { useEffect, useState } from 'react';
import { subscribeEggStep, EGG_TOAST_MS } from '../utils/easterEgg';
import './EggStepToast.css';

const WORDS = {
  1: { title: 'You’ve started something', sub: 'Keep going — you have a minute.' },
  2: { title: 'Two down, one to go', sub: 'Whatever this is, you’re nearly there.' },
};

export default function EggStepToast() {
  const [step, setStep] = useState(null);

  useEffect(() => subscribeEggStep(setStep), []);

  useEffect(() => {
    if (step === null) return undefined;
    const id = setTimeout(() => setStep(null), EGG_TOAST_MS);
    // Cleared on the way out, so a step that lands while one is still showing
    // restarts the clock rather than being cut short by the first one's timer.
    return () => clearTimeout(id);
  }, [step]);

  const words = WORDS[step];
  if (!words) return null;

  return (
    <div className="egg-toast" role="status" aria-live="polite">
      <span className="egg-toast-mark" aria-hidden="true">🥚</span>
      <span className="egg-toast-text">
        <b>{words.title}</b>
        <em>{words.sub}</em>
      </span>
    </div>
  );
}
