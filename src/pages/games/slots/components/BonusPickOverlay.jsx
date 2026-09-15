/**
 * BonusPickOverlay — the COIN BONUS: a full-screen pick-em triggered by
 * 3+ coin scatters on a spin. Each round hides exactly one 🔄 AGAIN
 * prize among its 9 coins — reveal it within your 3 picks and a whole
 * fresh round starts for free, banking what you've won so far. After
 * the 3rd pick every unpicked coin flips face-up (dimmed) so you can
 * see what you missed.
 *
 * Fairness stance matches the other reveal overlays: every round's
 * prizes exist BEFORE its first pick (round 1 rolled by the parent at
 * trigger time, later rounds rolled here at the moment the retrigger
 * resolves) — taps only reveal. Mounted with a `key` per trigger, and
 * reports the raw coin total back via onDone(total) as an argument (the
 * StrictMode-safe callback pattern); the parent clamps and settles.
 */
import { useEffect, useRef, useState } from 'react';
import { rollBonusPrizes, pickSum, pickedAgain, BONUS_JACKPOT_MULT } from '../utils/gameLogic';

import Coin from '../../../../components/Coin';
const PICKS_ALLOWED = 3;
const ROUND_HOLD_MS = 2600; // reveal-all pause before the next round / finish

export default function BonusPickOverlay({ prizes: firstPrizes, bet, onDone }) {
  const [prizes, setPrizes] = useState(firstPrizes);
  const [picked, setPicked] = useState([]); // this round's picks, in order
  const [round, setRound] = useState(1);
  const [bank, setBank] = useState(0); // coins locked in from finished rounds
  const onDoneRef = useRef(onDone);
  useEffect(() => { onDoneRef.current = onDone; }, [onDone]);
  const timersRef = useRef([]);
  useEffect(() => () => timersRef.current.forEach(clearTimeout), []);

  const done = picked.length >= PICKS_ALLOWED;
  const roundCoins = pickSum(prizes, picked);
  const wonAgain = done && pickedAgain(prizes, picked);

  const handlePick = (i) => {
    if (done || picked.includes(i)) return;
    const nextPicked = [...picked, i];
    setPicked(nextPicked);
    if (nextPicked.length < PICKS_ALLOWED) return;

    // Round complete — hold on the full reveal, then retrigger or finish.
    const coins = pickSum(prizes, nextPicked);
    const retrigger = pickedAgain(prizes, nextPicked);
    timersRef.current.push(setTimeout(() => {
      if (retrigger) {
        setBank(b => b + coins);
        setPrizes(rollBonusPrizes(bet)); // pre-rolled before any pick, as always
        setPicked([]);
        setRound(r => r + 1);
      } else {
        onDoneRef.current?.(bank + coins);
      }
    }, ROUND_HOLD_MS));
  };

  return (
    <div className="slots-bonus-overlay">
      <div className="slots-bonus-title">
        <Coin /> COIN BONUS{round > 1 ? ` · ROUND ${round}` : ''}
      </div>
      <div className="slots-bonus-sub">
        {done
          ? (wonAgain ? '🔄 BONUS AGAIN — a fresh round is coming!' : 'Nice picks!')
          : `Pick ${PICKS_ALLOWED - picked.length} coin${PICKS_ALLOWED - picked.length === 1 ? '' : 's'} to reveal prizes!`}
      </div>
      <div className="slots-bonus-grid">
        {prizes.map((prize, i) => {
          const wasPicked = picked.includes(i);
          const faceUp = wasPicked || done; // after the 3rd pick, show everything
          const isAgain = prize.kind === 'again';
          // The rare 50× coin gets its own gold treatment so finding one
          // (or seeing the one you just missed) actually lands.
          const isJackpot = prize.kind === 'coins' && prize.mult === BONUS_JACKPOT_MULT;
          const cls = [
            'slots-bonus-shell',
            wasPicked ? 'revealed' : '',
            done && !wasPicked ? 'missed' : '',
            faceUp && isAgain ? 'again-prize' : '',
            faceUp && isJackpot ? 'jackpot-prize' : '',
          ].filter(Boolean).join(' ');
          return (
            <button key={i} className={cls} onClick={() => handlePick(i)} disabled={done || wasPicked}>
              {faceUp
                ? <span className="slots-bonus-prize">{isAgain ? '🔄 AGAIN!' : <>+{prize.amount} <Coin /></>}</span>
                : <Coin />}
            </button>
          );
        })}
      </div>
      {done && (
        <div className="slots-bonus-total">
          {wonAgain
            ? <>+{roundCoins} <Coin /> banked — <strong>free round next!</strong></>
            : <>BONUS WIN: <strong>+{bank + roundCoins} <Coin /></strong></>}
        </div>
      )}
    </div>
  );
}
