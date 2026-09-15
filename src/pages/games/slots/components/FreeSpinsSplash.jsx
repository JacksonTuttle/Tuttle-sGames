import { useEffect, useState } from 'react';
import Coin from '../../../../components/Coin';

/**
 * FreeSpinsSplash — the free-spins theatre.
 *
 * "When someone gets the free spins, can we make it more like a true slot
 * machine of how it displays/feels like winning the free spins. Like some
 * slots will have the item like spins or explode or some type of animation.
 * And how it like transforms into a new setting/view of the free spins."
 *
 * Three cards, all full-screen, all over the reels:
 *
 *   start      three turtles drop in and spin, "FREE SPINS" slams in, the
 *              count rolls up from 0 to 10, "ALL WINS DOUBLED" under it.
 *              The reels wait for it (SlotsGame starts the round after
 *              SPLASH_MS.start) - a bonus that begins while you are still
 *              reading that you won it is a bonus you did not see.
 *   retrigger  "+N FREE SPINS", quick, the round pauses for it.
 *   end        "FREE SPINS COMPLETE", the total rolls up, and the cabinet
 *              changes back underneath.
 *
 * The cabinet's own change of setting is CSS (.free-spins-mode in Slots.css):
 * the ocean night goes violet, the cabinet glows, and the readout panel
 * replaces the small banner. This file is only the cards.
 *
 * Purely presentational: no coins move here. The round's outcome was decided
 * and settled by SlotsGame; the rolling numbers are a count-UP to a figure
 * that already exists, the same fairness stance as the pick-em reveal.
 */

/** Roll a number up to `to` over `ms`, eased so the last digits settle. */
function useCountUp(to, ms) {
  const [n, setN] = useState(0);
  useEffect(() => {
    // Nothing to roll to: the state starts at 0 and each card is mounted
    // fresh under its own key, so there is nothing to reset here.
    if (!to) return undefined;
    const t0 = performance.now();
    let raf = 0;
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / ms);
      const eased = 1 - Math.pow(1 - p, 3);
      setN(Math.round(to * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, ms]);
  return n;
}

export default function FreeSpinsSplash({ kind, spins = 0, total = 0 }) {
  const shown = useCountUp(kind === 'end' ? total : spins, kind === 'retrigger' ? 500 : 1100);

  if (kind === 'retrigger') {
    return (
      <div className="slots-fs-splash retrigger" role="status" aria-live="polite">
        <div className="slots-fs-card">
          <div className="slots-fs-turtles small"><span>🐢</span><span>🐢</span></div>
          <div className="slots-fs-big">+{shown}</div>
          <div className="slots-fs-title">MORE FREE SPINS</div>
        </div>
      </div>
    );
  }

  if (kind === 'end') {
    return (
      <div className="slots-fs-splash end" role="status" aria-live="polite">
        <div className="slots-fs-card">
          <div className="slots-fs-title">FREE SPINS COMPLETE</div>
          <div className="slots-fs-big gold"><Coin /> {shown.toLocaleString()}</div>
          <div className="slots-fs-sub">{spins} spins · added to your coins</div>
        </div>
      </div>
    );
  }

  return (
    <div className="slots-fs-splash start" role="status" aria-live="polite">
      <div className="slots-fs-rays" aria-hidden="true" />
      <div className="slots-fs-card">
        <div className="slots-fs-turtles" aria-hidden="true">
          <span>🐢</span><span>🐢</span><span>🐢</span>
        </div>
        <div className="slots-fs-big">{shown}</div>
        <div className="slots-fs-title">FREE SPINS</div>
        <div className="slots-fs-sub">ALL WINS DOUBLED · COINS STILL PAY</div>
      </div>
    </div>
  );
}
