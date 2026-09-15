import Coin from '../../../../components/Coin';
import { useCountUp } from '../../../../hooks/useCountUp';
import { JACKPOT_TIER_DIAMONDS } from '../utils/gameLogic';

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
 *              count rolls up from 0 to 10, "LINE WINS PAY DOUBLE" under it
 *              (not "ALL WINS": the coin bonus and the diamond tiers pay
 *              their ordinary amount, and "all" was read as a promise about
 *              the round's total).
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

const TIER_TITLE = { mini: 'MINI JACKPOT!', minor: 'MINOR JACKPOT!', major: 'MAJOR JACKPOT!', jackpot: 'JACKPOT!!!' };

export default function FreeSpinsSplash({ kind, spins = 0, total = 0, tier = 'mini' }) {
  const shown = useCountUp(kind === 'end' || kind === 'jackpot' ? total : spins, kind === 'retrigger' ? 500 : 1100);

  if (kind === 'jackpot') {
    // A diamond tier INSIDE the round. It used to be a two-second flash in
    // the corner while the reels kept going - "it should be more of like
    // grand when you hit them". The round pauses for this card.
    return (
      <div className={`slots-fs-splash jackpot tier-${tier}`} role="status" aria-live="polite">
        <div className="slots-fs-rays" aria-hidden="true" />
        <div className="slots-fs-card">
          <div className="slots-fs-diamonds" aria-hidden="true">
            {Array.from({ length: JACKPOT_TIER_DIAMONDS[tier] || 2 }, (_, i) => <span key={i}>💎</span>)}
          </div>
          <div className="slots-fs-title">{TIER_TITLE[tier] || 'JACKPOT!'}</div>
          <div className="slots-fs-big gold"><Coin /> {shown.toLocaleString()}</div>
          <div className="slots-fs-sub">ADDED TO YOUR COINS · THE ROUND CONTINUES</div>
        </div>
      </div>
    );
  }

  if (kind === 'resume') {
    // Back on the screen with spins still owed (bonusResume.js). The count
    // is what is LEFT, not the round's size.
    return (
      <div className="slots-fs-splash start resume" role="status" aria-live="polite">
        <div className="slots-fs-rays" aria-hidden="true" />
        <div className="slots-fs-card">
          <div className="slots-fs-turtles" aria-hidden="true">
            <span>🐢</span><span>🐢</span><span>🐢</span>
          </div>
          <div className="slots-fs-big">{shown}</div>
          <div className="slots-fs-title">FREE SPINS LEFT</div>
          <div className="slots-fs-sub">PICKING UP WHERE YOU LEFT OFF</div>
        </div>
      </div>
    );
  }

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
        <div className="slots-fs-sub">LINE WINS PAY DOUBLE · COIN BONUS STILL PAYS</div>
      </div>
    </div>
  );
}
