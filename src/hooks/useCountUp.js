import { useEffect, useState } from 'react';

/**
 * Roll a number up to `to` over `ms`, eased so the last digits settle.
 *
 * Theatre only: the figure already exists and was already paid - the same
 * stance as the pick-em reveal. Shared by the free-spins cards and the
 * jackpot modal so a Major inside the round and a Major outside it roll the
 * same way.
 */
export function useCountUp(to, ms) {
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
