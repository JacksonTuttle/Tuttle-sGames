import { useEffect, useState } from 'react';

/**
 * PayoutRefused — the one thing a casino screen says when the coins did not
 * move.
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────
 *
 * "The coins payout on Tuttle Slot Time isn't working."
 *
 * Every slots, craps and roulette settlement used to fail silently: the write
 * was refused, the catch swallowed it, and the player watched the machine say
 * +400 and their balance not move — with nothing on screen, nothing in the
 * log, and nothing in the source that could say why. The log half was fixed
 * first (gamblingLedger.js reports a refusal with the game and the cause) and
 * the settle functions began returning whether the coins actually moved. This
 * is the half the player sees.
 *
 * ── WHY IT IS NOT THE WIN FLASH ─────────────────────────────────────────────
 *
 * Each game already has a flash, and it is gold, three rem tall and
 * celebratory — the shape of a payout, which is exactly what this is not.
 * A refusal in that costume would read as a bigger win. This is small, low
 * and plain, and it stays longer than a flash because a person who has just
 * been told their coins did not arrive is going to read it twice.
 *
 * ── AND WHY THE STYLES ARE INLINE ───────────────────────────────────────────
 *
 * The same reason GamePlaysPanel's are: three games load three different
 * stylesheets and the phone loads all of them, so a class in any one would be
 * a stylesheet change that needs the full phone-diff to prove it moved nothing
 * else. Inline, it touches no file any other screen loads.
 *
 * `at` is the moment of the refusal; a new refusal re-shows it. Null hides it.
 */
export const PAYOUT_REFUSED_MS = 4500;

export default function PayoutRefused({ at }) {
  // Which refusal has already been dismissed, rather than whether one is
  // showing: `shown` is then derived on render, and the effect only arms the
  // timer that dismisses it. A setState in the effect BODY is what the repo's
  // lint refuses (react-hooks/set-state-in-effect), and for good reason — it
  // is a second render for a value the first one could have computed.
  const [hiddenAt, setHiddenAt] = useState(null);
  useEffect(() => {
    if (!at) return undefined;
    const t = setTimeout(() => setHiddenAt(at), PAYOUT_REFUSED_MS);
    return () => clearTimeout(t);
  }, [at]);
  const shown = at && at !== hiddenAt;
  if (!shown) return null;
  return (
    <div role="alert" style={{
      position: 'fixed', left: '50%', bottom: 'max(18px, env(safe-area-inset-bottom))',
      transform: 'translateX(-50%)', zIndex: 950, maxWidth: 'calc(100vw - 32px)',
      padding: '10px 14px', borderRadius: 10,
      background: 'rgba(120, 30, 30, 0.94)', color: '#fff',
      border: '1px solid rgba(255,120,120,0.5)', boxShadow: '0 6px 24px rgba(0,0,0,0.55)',
      fontSize: '0.86rem', fontWeight: 700, lineHeight: 1.3, textAlign: 'center',
    }}>
      Payout didn&rsquo;t save — your coins were not changed.
      <div style={{ fontWeight: 500, opacity: 0.85, marginTop: 2 }}>
        Check your connection. If it keeps happening, tell Jackson.
      </div>
    </div>
  );
}
