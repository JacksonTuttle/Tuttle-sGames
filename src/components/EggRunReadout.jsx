/**
 * EggRunReadout — where the easter egg run on THIS device has actually got to.
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────
 *
 * "I have not been able to reproduce this."
 *
 * The egg has exactly one piece of feedback — the prize — and it only fires on
 * the eighteenth tap. Everything before that is silent by design, which is
 * right for a player and useless for the person trying to find out why it did
 * not work. A run that dies on tap six looks identical to a run that never
 * started, to a build that does not have the feature in it at all.
 *
 * That cost two rounds of guessing. The first guess was a real bug (the shop's
 * remembered sections); the second was wrong (the tracker is one shared chunk,
 * which I checked only after proposing it). Neither needed guessing: the run
 * is a number, and the number was always right there.
 *
 * So this prints it. ADMIN ONLY — the Settings panel it sits in is already
 * behind isAdminEmail, and a progress meter on a player's screen would turn
 * eighteen taps into a puzzle with a hint.
 *
 * ── IT IS SAFE TO WALK OVER HERE AND LOOK ───────────────────────────────────
 *
 * Switching to Settings emits no token, so a run survives the trip. Do the
 * five Roulette taps, come here, and it says 5/18. That is the whole point:
 * the answer to "which tap is it dying on" is one glance rather than a
 * theory.
 *
 * It used to say how much of the minute was left, and there is no minute any
 * more — a run now lasts as long as the tab does. The countdown went with it
 * rather than being left showing something that could not run out, which is
 * the sort of dead number an admin tool goes stale on.
 */
import { useEffect, useState } from 'react';
import { eggProgress, EGG_SEQUENCE, EGG_TAP_LABEL } from '../utils/easterEgg';

/** Which screen a token's prefix means. */
const SCREEN = { sound: 'Roulette', friends: 'Friends', shop: 'Shop' };

/**
 * What a token means to somebody holding the phone.
 *
 * COMPOSED FROM EGG_TAP_LABEL rather than written out, which it was: this file
 * carried its own copy of all eight control names, and the Turtle Warfare
 * hint would have made a third. Two copies of a list is how the turtle roads
 * drifted, and these would have drifted the same way — silently, into an admin
 * tool whose whole job is telling the truth about where a run has got to.
 */
const WHERE = Object.fromEntries(EGG_SEQUENCE.map((t) => [
  t, `${SCREEN[t.split(':')[0]] || ''} — ${EGG_TAP_LABEL[t] || t}`,
]));

export default function EggRunReadout() {
  // Read on a timer rather than during render: eggProgress() is module state,
  // and the lint gate refuses that in a render path.
  const [at, setAt] = useState(0);
  useEffect(() => {
    const read = () => setAt(eggProgress().at);
    read();
    const id = setInterval(read, 500);
    return () => clearInterval(id);
  }, []);

  const total = EGG_SEQUENCE.length;
  const next = EGG_SEQUENCE[at];

  return (
    <div className="settings-section">
      <h2 className="settings-section-label">Admin — Easter egg run</h2>
      <span className="settings-toggle-hint">
        Where the sequence has got to <b>on this device</b>. Coming to this
        screen does not break a run — no tap here counts, and there is no clock
        to run out any more — so the way to find out which step is failing is to
        do that step, look, and see whether the number moved. Nobody but an
        admin sees this.
      </span>
      {/* Styled inline rather than with CoinTracker's ct-* classes. Those
          happen to be on this screen because CoinTracker renders directly
          below, which is a dependency on a sibling's stylesheet that would
          break silently the day that sibling moved — the exact failure
          sharedCssLoaded.test.js exists for. Two numbers do not need a
          stylesheet. */}
      <div style={{ display: 'flex', gap: 18, margin: '10px 0' }}>
        <div>
          <b style={{ fontSize: '1.3rem', color: at > 0 ? '#8fd6a0' : undefined }}>
            {at} / {total}
          </b>
          <div style={{ fontSize: '0.72rem', opacity: 0.7 }}>taps</div>
        </div>
      </div>
      <span className="settings-toggle-hint">
        {at === 0
          ? `Nothing in progress. The next tap that counts is ${WHERE[EGG_SEQUENCE[0]]}.`
          : `Next: ${WHERE[next] || next}.`}
      </span>
      <span className="settings-toggle-hint">
        If this stays at 0 while you tap the dealer-voice button, this phone is
        running a build from before the easter egg shipped — reload the page.
        The version is at the bottom of this screen.
      </span>
    </div>
  );
}
