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
 * The toast appears in the middle of the sequence, over the screen they are
 * still tapping. So:
 *
 *   · `pointer-events: none`, which is the load-bearing line in the
 *     stylesheet. A toast that sat over the Friends sub-tabs and swallowed one
 *     tap would break the very run it is congratulating, and the player would
 *     have no way to know why.
 *   · no button, nothing to dismiss, nothing to read carefully. It goes by
 *     itself.
 *
 * ── THE SECOND LINE IS A HINT, AND IT IS DELIBERATELY A RIDDLE ──────────────
 *
 * "Can we make it so that the notification when you start it gives you a hint
 * like 'You've started something' and like 'tell your friends about it' (so
 * the hint is that they have to go the friends list area). The second hint
 * should be something like 'what would you buy?' So the hint is that they
 * have to go to the shop."
 *
 * So each toast names the NEXT SCREEN without naming it: "tell your friends"
 * for Friends, "what would you buy?" for the Shop. Neither says which control
 * to tap when they get there, which is the part that keeps it a hunt — and
 * neither reads as an instruction to somebody who has not noticed anything is
 * going on, which matters because the first one fires on five taps of a sound
 * button and some of those people were just fiddling with the volume.
 *
 * The clock used to be in the first toast ("you have a minute"), then it was
 * "quickly" alongside the hint. There is no clock at all now, so the word has
 * gone too — a nudge that still implies a deadline that cannot run out is the
 * kind of thing somebody rushes for no reason.
 */
import { useEffect, useState } from 'react';
import { subscribeEggStep, EGG_TOAST_MS } from '../utils/easterEgg';
import { startEggAttemptLog } from '../utils/eggAttemptLog';
import './EggStepToast.css';

const WORDS = {
  1: { title: 'You’ve started something', sub: 'Tell your friends about it.' },
  2: { title: 'Two down, one to go', sub: 'So… what would you buy?' },
};

export default function EggStepToast() {
  const [step, setStep] = useState(null);

  useEffect(() => subscribeEggStep(setStep), []);

  // The admin-only attempt log, which listens for the same events this does.
  // Idempotent and called from EasterEggPrize on the Shop as well, so the
  // whichever-mounts-first screen starts it and the log does not depend on
  // the sequence happening to begin on a screen that renders this toast.
  useEffect(() => { startEggAttemptLog(); }, []);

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
