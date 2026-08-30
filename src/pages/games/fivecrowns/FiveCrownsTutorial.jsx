import { useState } from 'react';
import TutorialShell from '../../../components/TutorialShell';
import HandRow from '../../../components/game/HandRow';
import PlayingCard from '../../../components/PlayingCard';
import {
  SCENES, ready, DEMO_BOOK, DEMO_RUN, DEMO_STUCK, DEMO_RESCUED,
  WILD_ROUND, WILD_BY_ROUND,
} from './utils/fiveCrownsTour';
import {
  initFCRound, computeFCAIMove, reshuffleIfNeeded, fcHandScore, canGoOut,
  wildRank, handSize,
} from './utils/gameLogic';
import './css/FiveCrowns.css';

/**
 * FiveCrownsTutorial — the four rules that matter, then a real round one.
 *
 * ── WHY THIS GAME NEEDED A DIFFERENT TUTORIAL FROM GOLF'S ───────────────────
 *
 * Golf's problem is that its strategy is invisible: the rules are three lines
 * and the game underneath them takes four rounds to appear. Five Crowns is the
 * other way round. Its rules card is 116 cards, five suits, eleven rounds, a
 * table of wild ranks and a scoring list — every line true, and none of it
 * telling you what to do on your turn.
 *
 * So this teaches FOUR things and deliberately refuses to teach the rest. The
 * deck size, the five suits and the eleven-round arc are all absorbed by
 * playing; putting them in front of somebody before their first hand is how the
 * rules card already fails.
 *
 * ── IT PLAYS ROUND ONE, WHICH IS THE POINT OF PICKING ROUND ONE ─────────────
 *
 * Three cards, 3s wild: the shortest real round the game has. Dealt by the real
 * initFCRound, grouped by the real HandRow, scored by the real fcHandScore,
 * against the real computeFCAIMove. Nothing here is a mockup, and nothing here
 * touches coins, stats or Firestore.
 */
export default function FiveCrownsTutorial({ onClose }) {
  const [round, setRound] = useState(null);

  return (
    <TutorialShell
      scenes={SCENES}
      onClose={onClose}
      ready={(scene) => ready(scene, { roundOver: !!round?.over })}
      renderArt={(scene) => <Art scene={scene} />}
      afterBody={(scene) => (scene.id === 'done' && round?.over ? (
        <div className="tut-note">
          {round.wentOut
            ? 'You went out — nothing scored against you at all.'
            : `You were left holding ${round.score} point${round.score === 1 ? '' : 's'}.`}
        </div>
      ) : null)}
      takeover={(scene, { next }) => (scene.id === 'play' ? (
        <SandboxRound
          onDone={(result) => { setRound(result); next(); }}
          onSkip={() => { setRound({ over: true, score: 0, wentOut: false }); next(); }}
        />
      ) : null)}
    />
  );
}

/** A row of cards with a caption, which is most of what these scenes are. */
function Pile({ cards, label, tone }) {
  return (
    <div style={{ textAlign: 'center' }}>
      <div style={{ display: 'flex', gap: 4, justifyContent: 'center' }}>
        {cards.map((c, i) => <PlayingCard key={i} card={c} />)}
      </div>
      <div style={{ marginTop: 6, fontSize: '0.74rem', fontWeight: 700, color: tone }}>
        {label}
      </div>
    </div>
  );
}

function Art({ scene }) {
  if (scene.art === 'groups') {
    // The two, side by side, because "a set or a run" means nothing as words
    // and is obvious as a picture.
    return (
      <div className="tut-choices" style={{ alignItems: 'flex-start' }}>
        <Pile cards={DEMO_BOOK} label="Same number" tone="#4ade80" />
        <Pile cards={DEMO_RUN} label="In a row, one suit" tone="#4ade80" />
      </div>
    );
  }

  if (scene.art === 'wild') {
    /**
     * The scene the whole tutorial is built around, and it has to SHOW the
     * rescue rather than describe it: the same two nines, once with a useless
     * king and once with the round's wild. Nothing else in this game surprises
     * people as much as a wild rank that moves.
     */
    return (
      <div>
        <div className="tut-choices" style={{ alignItems: 'flex-start' }}>
          <Pile cards={DEMO_STUCK} label="Nothing — a stray King" tone="#f87171" />
          <Pile cards={DEMO_RESCUED} label={`A 3 is wild — that is three 9s`} tone="#4ade80" />
        </div>
        <div style={{
          display: 'flex', gap: 6, justifyContent: 'center', flexWrap: 'wrap', marginTop: 10,
        }}>
          {WILD_BY_ROUND.map(({ round: r, wild }, i) => (
            <span key={r} style={{ fontSize: '0.72rem', opacity: 0.8 }}>
              {i === WILD_BY_ROUND.length - 1 && <span style={{ opacity: 0.5 }}>… </span>}
              Round {r}: <b>{wild}s</b>
            </span>
          ))}
        </div>
      </div>
    );
  }

  if (scene.art === 'jokers') {
    return (
      <div className="tut-choices" style={{ alignItems: 'flex-start' }}>
        <Pile
          cards={[{ value: 'JKR', suit: '★', faceUp: true }]}
          label="Wild every round · 50 against you"
          tone="#fbbf24"
        />
        <Pile
          cards={[{ value: String(wildRank(WILD_ROUND)), suit: '♥', faceUp: true }]}
          label={`This round's wild · 20 against you`}
          tone="#fbbf24"
        />
      </div>
    );
  }

  if (scene.art === 'out') {
    return <Pile cards={[...DEMO_BOOK]} label="A finished hand — you are out" tone="#4ade80" />;
  }

  // goal / done
  return (
    <div style={{ textAlign: 'center' }}>
      <Pile cards={DEMO_RESCUED} label="Three cards, all in a group, worth nothing" tone="#4ade80" />
      <div style={{ marginTop: 10, fontSize: '0.8rem', opacity: 0.8 }}>
        Left over at the end? Those are your points — and low wins.
      </div>
    </div>
  );
}

/**
 * ── A REAL ROUND ONE, AGAINST THE REAL OPPONENT ─────────────────────────────
 *
 * Deliberately NOT FiveCrownsAIGame. That screen owns an eleven-round match,
 * coin stakes, stat writes and a setup flow, and the point here is one short
 * round somebody can play badly. What it shares is everything that decides how
 * the round goes: the deal, the grouping, the opponent and the scoring.
 *
 * ROUND ONE IS THREE CARDS, which is why it is round one. A tutorial that
 * opened on a thirteen-card hand would teach the rules of the game and the
 * feeling of drowning at the same time.
 */
function SandboxRound({ onDone, onSkip }) {
  const R = WILD_ROUND;
  const [state, setState] = useState(() => {
    const r = initFCRound(R, 1);
    return { ...r, turn: 'you', drawn: false, over: false };
  });

  const you = state.humanCards;
  const ai = state.aiHands[0];
  const top = state.discard[state.discard.length - 1];

  const finish = (cards, wentOut) => {
    setState(s => ({ ...s, over: true }));
    onDone({ over: true, wentOut, score: wentOut ? 0 : fcHandScore(cards, R) });
  };

  /** The opponent's move, using the real AI. */
  const aiTurn = (aiCards, deck, discard) => {
    const { deck: d2, discard: dis2 } = reshuffleIfNeeded(deck, discard);
    const move = computeFCAIMove(aiCards, dis2, d2, R, 'easy');
    let hand = [...aiCards];
    const d3 = [...d2];
    const dis3 = [...dis2];

    if (move.action === 'takeDiscard') {
      hand.push({ ...dis3.pop(), faceUp: true });
    } else {
      const drawn = d3.shift();
      if (drawn) hand.push({ ...drawn, faceUp: true });
    }
    const idx = Math.min(move.discardIdx ?? hand.length - 1, hand.length - 1);
    dis3.push({ ...hand[idx], faceUp: true });
    hand = hand.filter((_, i) => i !== idx);

    if (canGoOut(hand, R)) { finish(you, false); return; }
    setState(s => ({
      ...s, aiHands: [hand], deck: d3, discard: dis3, turn: 'you', drawn: false,
    }));
  };

  const take = (from) => {
    if (state.turn !== 'you' || state.drawn) return;
    if (from === 'discard') {
      const dis = [...state.discard];
      const card = { ...dis.pop(), faceUp: true };
      setState(s => ({ ...s, discard: dis, humanCards: [...s.humanCards, card], drawn: true }));
    } else {
      const { deck, discard } = reshuffleIfNeeded(state.deck, state.discard);
      const d = [...deck];
      const card = { ...d.shift(), faceUp: true };
      setState(s => ({
        ...s, deck: d, discard, humanCards: [...s.humanCards, card], drawn: true,
      }));
    }
  };

  /** Throw one away to finish the turn — which is also how you go out. */
  const discardAt = (idx) => {
    if (!state.drawn || state.turn !== 'you') return;
    const kept = you.filter((_, i) => i !== idx);
    const dis = [...state.discard, { ...you[idx], faceUp: true }];
    if (canGoOut(kept, R)) { finish(kept, true); return; }
    setState(s => ({ ...s, humanCards: kept, discard: dis, drawn: false, turn: 'ai' }));
    setTimeout(() => aiTurn(ai, state.deck, dis), 700);
  };

  const prompt = state.turn === 'ai' ? 'Opponent is thinking…'
    : state.drawn ? 'Now throw one away — double-tap a card'
      : 'Take the discard, or draw from the deck';

  return (
    <div className="tut-wrap">
      <div className="tut">
        <div className="tut-head">
          <span className="tut-n">Round 1 · {wildRank(R)}s are wild</span>
          <button className="tut-skip" onClick={onSkip}>Skip the round</button>
        </div>

        <div style={{ textAlign: 'center', opacity: 0.8, fontSize: '0.78rem' }}>
          Opponent · {ai.length} card{ai.length === 1 ? '' : 's'}
        </div>

        <div className="tut-choices" style={{ alignItems: 'center', margin: '6px 0' }}>
          <button
            className="tut-choice"
            style={{ maxWidth: 120 }}
            disabled={state.turn !== 'you' || state.drawn}
            onClick={() => take('deck')}
          >
            Draw
          </button>
          <div style={{ textAlign: 'center' }}>
            <PlayingCard card={top} />
            <div style={{ marginTop: 4, fontSize: '0.72rem', opacity: 0.75 }}>Discard</div>
          </div>
          <button
            className="tut-choice"
            style={{ maxWidth: 120 }}
            disabled={state.turn !== 'you' || state.drawn}
            onClick={() => take('discard')}
          >
            Take it
          </button>
        </div>

        <div className="tut-body" style={{ minHeight: '1.6em' }}>{prompt}</div>

        {/* The real HandRow, which groups the hand the way the live game does —
            so what a finished hand LOOKS like is learned here rather than in
            the first real round. */}
        <HandRow
          cards={you}
          selectableIndices={state.drawn ? you.map((_, i) => i) : []}
          onCardClick={discardAt}
          sizeClass="fc-hand-lg"
          round={R}
        />
        <div style={{ textAlign: 'center', fontWeight: 900 }}>
          {/* NOT "3 cards to go out", which the first version said and which
              reads as "you need three more". It is the hand size — every card
              you hold has to end up in a group. */}
          Holding {fcHandScore(you, R)} — all {handSize(R)} must fit into a group
        </div>
      </div>
    </div>
  );
}
