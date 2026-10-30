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
 * The window keeps running while you read, so a run that was alive when you
 * left can be dead by the time you get here — which the readout says in as
 * many words rather than silently showing nothing.
 */
import { useEffect, useState } from 'react';
import { eggProgress, EGG_SEQUENCE, EGG_WINDOW_MS } from '../utils/easterEgg';

/** What a token means to somebody holding the phone. */
const WHERE = {
  sound: 'Roulette — the dealer-voice button',
  'friends:friends': 'Friends — the Friends tab',
  'friends:stats': 'Friends — the Stats tab',
  'friends:add': 'Friends — the Add tab',
  'friends:requests': 'Friends — the Requests tab',
  'shop:coins': 'Shop — the coin balance',
  'shop:sections': 'Shop — the Expand/Collapse all button',
  'shop:inventory': 'Shop — the Inventory tab',
};

export default function EggRunReadout() {
  // Read on a timer rather than during render: eggProgress() is module state
  // and Date.now() is impure, and the lint gate refuses both in a render path.
  const [run, setRun] = useState({ at: 0, left: 0 });
  useEffect(() => {
    const read = () => {
      const now = Date.now();
      const p = eggProgress();
      setRun({
        at: p.at,
        left: p.at > 0 ? Math.max(0, EGG_WINDOW_MS - (now - p.startedAt)) : 0,
      });
    };
    read();
    const id = setInterval(read, 500);
    return () => clearInterval(id);
  }, []);

  const total = EGG_SEQUENCE.length;
  const next = EGG_SEQUENCE[run.at];
  const dead = run.at > 0 && run.left === 0;

  return (
    <div className="settings-section">
      <h2 className="settings-section-label">Admin — Easter egg run</h2>
      <span className="settings-toggle-hint">
        Where the sequence has got to <b>on this device, right now</b>. Coming to
        this screen does not break a run — no tap here counts — so the way to
        find out which step is failing is to do that step, look, and see whether
        the number moved. Nobody but an admin sees this.
      </span>
      {/* Styled inline rather than with CoinTracker's ct-* classes. Those
          happen to be on this screen because CoinTracker renders directly
          below, which is a dependency on a sibling's stylesheet that would
          break silently the day that sibling moved — the exact failure
          sharedCssLoaded.test.js exists for. Two numbers do not need a
          stylesheet. */}
      <div style={{ display: 'flex', gap: 18, margin: '10px 0' }}>
        <div>
          <b style={{ fontSize: '1.3rem' }}>{run.at} / {total}</b>
          <div style={{ fontSize: '0.72rem', opacity: 0.7 }}>taps</div>
        </div>
        <div>
          <b style={{ fontSize: '1.3rem', color: dead ? '#e08585' : '#8fd6a0' }}>
            {run.at === 0 ? '—' : dead ? 'out of time' : `${Math.ceil(run.left / 1000)}s`}
          </b>
          <div style={{ fontSize: '0.72rem', opacity: 0.7 }}>left in the minute</div>
        </div>
      </div>
      <span className="settings-toggle-hint">
        {run.at === 0
          ? `Nothing in progress. The next tap that counts is ${WHERE[EGG_SEQUENCE[0]]}.`
          : dead
            ? 'That run ran out of time. The next tap starts a fresh one.'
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
