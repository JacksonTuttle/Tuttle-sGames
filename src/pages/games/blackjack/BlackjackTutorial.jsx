import { useState } from 'react';
import TutorialShell from '../../../components/TutorialShell';
import PlayingCard from '../../../components/PlayingCard';
import {
  SCENES, ready, DEMO_SOFT, DEMO_SOFT_HIT, DEMO_DEALER_HITS, DEMO_DEALER_STANDS,
  DEMO_BLACKJACK, DEMO_PLAIN_21, DEMO_BUST,
} from './utils/blackjackTour';
import {
  createShoe, handValue, isBlackjack, dealerShouldHit,
} from './utils/gameLogic';
import './css/Blackjack.css';

/**
 * BlackjackTutorial — the four things people get wrong, then a real hand.
 *
 * ── A DIFFERENT TEACHING PROBLEM FROM THE CARD GAMES ────────────────────────
 *
 * Almost everybody arriving here has heard of blackjack, so the danger is not
 * bewilderment — it is CONFIDENT WRONGNESS. People know "get to 21" and stop,
 * and the two facts that actually decide whether they win are the two nobody
 * arrives with: that busting loses instantly even when the dealer would have
 * busted too, and that the dealer has no choices at all.
 *
 * ── EVERY NUMBER ON SCREEN IS COMPUTED BY THE REAL RULES ────────────────────
 *
 * handValue, isBlackjack and dealerShouldHit come from the live gameLogic, so
 * a hand the tutorial calls 17 is a hand the table would call 17. Writing the
 * totals by hand would work perfectly until somebody changed how aces are
 * counted, and then the tutorial would teach the old rule with total
 * confidence and nothing would fail.
 *
 * No coins, no stats, no Firestore.
 */
export default function BlackjackTutorial({ onClose }) {
  const [hand, setHand] = useState(null);

  return (
    <TutorialShell
      scenes={SCENES}
      onClose={onClose}
      ready={(scene) => ready(scene, { handOver: !!hand?.over })}
      renderArt={(scene) => <Art scene={scene} />}
      afterBody={(scene) => (scene.id === 'done' && hand?.over ? (
        <div className="tut-note">{hand.line}</div>
      ) : null)}
      takeover={(scene, { next }) => (scene.id === 'play' ? (
        <SandboxHand
          onDone={(r) => { setHand(r); next(); }}
          onSkip={() => { setHand({ over: true, line: 'Skipped the hand.' }); next(); }}
        />
      ) : null)}
    />
  );
}

/** A row of cards with its REAL total underneath. */
function Hand({ cards, label, tone }) {
  const { value, soft } = handValue(cards);
  return (
    <div style={{ textAlign: 'center' }}>
      <div style={{ display: 'flex', gap: 4, justifyContent: 'center' }}>
        {cards.map((c, i) => <PlayingCard key={i} card={c} />)}
      </div>
      <div style={{ marginTop: 6, fontWeight: 900, color: tone }}>
        {value > 21 ? `${value} — bust` : soft ? `${value} (soft)` : value}
      </div>
      <div style={{ fontSize: '0.72rem', opacity: 0.75 }}>{label}</div>
    </div>
  );
}

function Art({ scene }) {
  if (scene.art === 'values') {
    /**
     * The ace shown twice — the same two cards worth 17, and then worth 7 once
     * a third card would have busted them. Said as a rule it is forgettable;
     * seen as one number turning into another it is obvious.
     */
    return (
      <div className="tut-choices" style={{ alignItems: 'flex-start' }}>
        <Hand cards={DEMO_SOFT} label="Ace counted as 11" tone="#4ade80" />
        <Hand cards={DEMO_SOFT_HIT} label="Same ace, now worth 1" tone="#4ade80" />
      </div>
    );
  }

  if (scene.art === 'dealer') {
    // dealerShouldHit is the real rule, so the labels cannot drift from it.
    return (
      <div className="tut-choices" style={{ alignItems: 'flex-start' }}>
        <Hand
          cards={DEMO_DEALER_HITS}
          label={dealerShouldHit(DEMO_DEALER_HITS) ? 'Must take another' : 'Stands'}
          tone="#fbbf24"
        />
        <Hand
          cards={DEMO_DEALER_STANDS}
          label={dealerShouldHit(DEMO_DEALER_STANDS) ? 'Must take another' : 'Must stop'}
          tone="#4ade80"
        />
      </div>
    );
  }

  if (scene.art === 'blackjack') {
    return (
      <div className="tut-choices" style={{ alignItems: 'flex-start' }}>
        <Hand
          cards={DEMO_BLACKJACK}
          label={isBlackjack(DEMO_BLACKJACK) ? 'Blackjack — pays more' : 'not blackjack'}
          tone="#4ade80"
        />
        <Hand
          cards={DEMO_PLAIN_21}
          label={isBlackjack(DEMO_PLAIN_21) ? 'Blackjack' : 'Also 21 — but pays normally'}
          tone="#fbbf24"
        />
      </div>
    );
  }

  // goal / done
  return <Hand cards={DEMO_BUST} label="Over 21 — lost, whatever the dealer had" tone="#f87171" />;
}

/**
 * ── A REAL HAND AGAINST A REAL DEALER ───────────────────────────────────────
 *
 * Deliberately NOT BlackjackTable. That screen is a six-seat multiplayer table
 * with timers, betting phases, side bets, insurance and coin settlement — none
 * of which a first hand should involve. What it shares is the shoe, the hand
 * arithmetic and the dealer's rule, which is everything that decides how the
 * hand goes.
 *
 * NO BET. There is nothing to stake and nothing to lose, which is the point:
 * the fastest way to learn what busting feels like is to do it once for free.
 */
function SandboxHand({ onDone, onSkip }) {
  const [state, setState] = useState(() => {
    const shoe = createShoe(1);
    const you = [shoe.pop(), shoe.pop()].map(c => ({ ...c, faceUp: true }));
    const dealer = [shoe.pop(), shoe.pop()].map(c => ({ ...c, faceUp: true }));
    return { shoe, you, dealer, done: false, hole: true };
  });

  const you = state.you;
  const yourTotal = handValue(you).value;

  const settle = (finalYou, finalDealer) => {
    const p = handValue(finalYou).value;
    const d = handValue(finalDealer).value;
    let line;
    if (p > 21) line = `You went over on ${p} — the dealer did not have to do anything.`;
    else if (isBlackjack(finalYou)) line = 'Blackjack. That pays more than an ordinary win.';
    else if (d > 21) line = `The dealer went over on ${d}. You win with ${p}.`;
    else if (p > d) line = `${p} beats the dealer's ${d}.`;
    else if (p === d) line = `${p} each — a push, and your bet would come back.`;
    else line = `The dealer's ${d} beats your ${p}.`;
    setState(s => ({ ...s, you: finalYou, dealer: finalDealer, done: true, hole: false }));
    onDone({ over: true, line });
  };

  const hit = () => {
    if (state.done) return;
    const shoe = [...state.shoe];
    const next = [...you, { ...shoe.pop(), faceUp: true }];
    if (handValue(next).value > 21) { settle(next, state.dealer); return; }
    setState(s => ({ ...s, shoe, you: next }));
  };

  /** Stand, then play the dealer out by the real rule. */
  const stand = () => {
    if (state.done) return;
    const shoe = [...state.shoe];
    let dealer = [...state.dealer];
    while (dealerShouldHit(dealer)) dealer = [...dealer, { ...shoe.pop(), faceUp: true }];
    settle(you, dealer);
  };

  return (
    <div className="tut-wrap">
      <div className="tut">
        <div className="tut-head">
          <span className="tut-n">Practice hand</span>
          <button className="tut-skip" onClick={onSkip}>Skip the hand</button>
        </div>

        <div style={{ textAlign: 'center', opacity: 0.8, fontSize: '0.78rem' }}>Dealer</div>
        <div style={{ display: 'flex', gap: 4, justifyContent: 'center' }}>
          {/* THE HOLE CARD IS FACE DOWN until you stand, exactly as at the real
              table. Showing it would make every decision here trivial and teach
              a game nobody gets to play. */}
          {state.dealer.map((c, i) => (
            <PlayingCard key={i} card={state.hole && i === 1 ? { ...c, faceUp: false } : c} />
          ))}
        </div>
        <div style={{ textAlign: 'center', fontWeight: 900 }}>
          {state.hole ? `Showing ${handValue([state.dealer[0]]).value}` : handValue(state.dealer).value}
        </div>

        <div className="tut-body" style={{ minHeight: '1.6em' }}>
          {state.done ? 'Hand over.' : 'Take another card, or stop there?'}
        </div>

        <div style={{ textAlign: 'center', opacity: 0.8, fontSize: '0.78rem' }}>You</div>
        <div style={{ display: 'flex', gap: 4, justifyContent: 'center' }}>
          {you.map((c, i) => <PlayingCard key={i} card={c} />)}
        </div>
        <div style={{
          textAlign: 'center', fontWeight: 900,
          color: yourTotal > 21 ? '#f87171' : '#fff',
        }}>
          {yourTotal > 21 ? `${yourTotal} — bust` : yourTotal}
        </div>

        {!state.done && (
          <div className="tut-choices">
            <button className="tut-choice" onClick={hit}>Hit</button>
            <button className="tut-choice" onClick={stand}>Stand</button>
          </div>
        )}
      </div>
    </div>
  );
}
