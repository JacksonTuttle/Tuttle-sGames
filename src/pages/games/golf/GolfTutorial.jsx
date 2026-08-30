import { useState } from 'react';
import TutorialShell from '../../../components/TutorialShell';
import CardGrid from '../../../components/CardGrid';
import PlayingCard from '../../../components/PlayingCard';
import {
  SCENES, ready, DEMO_CARDS, DEMO_OPEN, REVEALED, PAIR_SWAP,
} from './utils/golfTour';
import {
  initRound, computeAIMove, reshuffleIfNeeded, calcHandScore, liveHandScore,
  cardScore, isHandComplete,
} from './utils/gameLogic';
import './css/Golf.css';

/**
 * GolfTutorial — the whole of card Golf, in about three minutes, ending in a
 * real hand.
 *
 * ── WHY THIS GAME NEEDED ONE MOST ───────────────────────────────────────────
 *
 * Golf's rules are simple and its strategy is invisible. Everything a player
 * needs is on the rules card and reading it does not help, because the two
 * things that decide whether you enjoy the game — that LOW wins, and that a
 * matching column is worth nothing — are single lines among nine, and getting
 * either wrong costs a whole round before the shape of it appears.
 *
 * ── IT PLAYS A REAL HAND, AND NOTHING ABOUT IT IS A MOCKUP ──────────────────
 *
 * The final scene deals from the real initRound, the opponent is the real
 * computeAIMove, the scoring is the real calcHandScore and the cards are the
 * real CardGrid. Following the principle the Warfare walkthrough set: a
 * tutorial that teaches an imitation of the game leaves the first real hand
 * still being the first hand.
 *
 * WHAT IT IS NOT is connected to anything. No coins, no stats, no Firestore, no
 * rules — the whole thing is local state that is thrown away on close. Which is
 * what makes it safe to be generous with: play it badly on purpose, walk out
 * halfway, it costs nothing.
 */
export default function GolfTutorial({ onClose }) {
  const [hand, setHand] = useState(null);

  return (
    <TutorialShell
      scenes={SCENES}
      onClose={onClose}
      ready={(scene) => ready(scene, { handOver: !!hand?.over })}
      renderArt={(scene) => <Art scene={scene} />}
      afterBody={(scene) => (scene.id === 'done' && hand?.over ? (
        <div className="tut-note">
          You finished on <b>{hand.playerScore}</b> against <b>{hand.aiScore}</b> —{' '}
          {hand.playerScore < hand.aiScore ? 'that is a win.'
            : hand.playerScore === hand.aiScore ? 'a tie.'
              : 'the opponent got you that time.'}
        </div>
      ) : null)}
      takeover={(scene, { next }) => (scene.id === 'play' ? (
        <SandboxHand
          onDone={(result) => { setHand(result); next(); }}
          onSkip={() => { setHand({ over: true }); next(); }}
        />
      ) : null)}
    />
  );
}

/** What is drawn above the words. */
function Art({ scene }) {
  const shown = REVEALED[scene.art] || [];
  const cards = DEMO_CARDS.map((c, i) => ({ ...c, faceUp: shown.includes(i) }));

  if (scene.art === 'values') {
    // The four cards whose values are not obvious, with their cost under them.
    return (
      <div className="tut-choices">
        {['A', '5', 'K', 'Q'].map(v => (
          <div key={v} style={{ textAlign: 'center' }}>
            <PlayingCard card={{ value: v, suit: '♠', faceUp: true }} />
            <div style={{
              marginTop: 4, fontWeight: 900,
              color: cardScore(v) >= 13 ? '#f87171' : cardScore(v) >= 10 ? '#fbbf24' : '#4ade80',
            }}>
              {cardScore(v)}
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (scene.art === 'pairs') {
    /**
     * The one scene that has to SHOW rather than say. Two grids side by side:
     * the same six cards, and the same six cards with the queens moved into one
     * column. 51 becomes 25, and the arithmetic is done by the real
     * calcHandScore so the number on screen cannot drift from the number the
     * game would give.
     */
    const spread = DEMO_OPEN;
    const paired = [...DEMO_OPEN];
    const [a, b] = PAIR_SWAP;
    [paired[a], paired[b]] = [paired[b], paired[a]];
    return (
      /* LABELLED, because two card grids side by side with a number under each
         is not self-evidently a before and an after — it reads as two unrelated
         hands. The screenshot made that obvious and the markup never would. */
      <div className="tut-choices" style={{ alignItems: 'flex-start' }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: '0.7rem', opacity: 0.7, marginBottom: 4 }}>Queens apart</div>
          <CardGrid cards={spread} sizeClass="golf-grid-sm" />
          <div style={{ marginTop: 6, fontWeight: 900, color: '#f87171' }}>
            {calcHandScore(spread)} points
          </div>
        </div>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: '0.7rem', opacity: 0.7, marginBottom: 4 }}>
            Same cards, queens stacked
          </div>
          <CardGrid cards={paired} sizeClass="golf-grid-sm" />
          <div style={{ marginTop: 6, fontWeight: 900, color: '#4ade80' }}>
            {calcHandScore(paired)} points
          </div>
        </div>
      </div>
    );
  }

  if (scene.art === 'turn') {
    return (
      <div className="tut-choices" style={{ alignItems: 'center' }}>
        <div style={{ textAlign: 'center' }}>
          <PlayingCard card={null} />
          <div style={{ marginTop: 4, fontSize: '0.72rem', opacity: 0.75 }}>Deck</div>
        </div>
        <div style={{ textAlign: 'center' }}>
          <PlayingCard card={{ value: '3', suit: '♦', faceUp: true }} />
          <div style={{ marginTop: 4, fontSize: '0.72rem', opacity: 0.75 }}>Discard</div>
        </div>
        <CardGrid cards={cards} sizeClass="golf-grid-sm" />
      </div>
    );
  }

  const total = scene.art === 'score' ? calcHandScore(DEMO_OPEN) : null;
  return (
    <div style={{ textAlign: 'center' }}>
      <CardGrid cards={cards} />
      {total != null && (
        <div style={{ marginTop: 8, fontWeight: 900, fontSize: '1.1rem' }}>
          This hand scores {total}
        </div>
      )}
    </div>
  );
}

/**
 * ── A REAL HAND, AGAINST THE REAL OPPONENT ──────────────────────────────────
 *
 * Deliberately NOT GolfAIGame. That screen owns a setup flow, a three-round
 * match, coin stakes and stat writes, and a tutorial has no business touching
 * any of them — the point is a hand somebody can play badly with nothing at
 * stake. What it shares with the live game is everything that decides how the
 * hand goes: the deal, the opponent, the scoring and the cards.
 *
 * ONE ROUND, TWO PLAYERS, NO KNOCKING. The live game's knock rule and
 * three-round total are real and they are not what a first hand should be
 * spent on; the hand ends when somebody's six cards are all face up, which is
 * the same ending condition, reached the same way.
 */
function SandboxHand({ onDone, onSkip }) {
  const [state, setState] = useState(() => {
    const r = initRound(1, 'easy');
    // Two face up to start, exactly as the live game's peek phase leaves it.
    const cards = r.humanCards.map((c, i) => ({ ...c, faceUp: i === 0 || i === 4 }));
    return {
      ...r, humanCards: cards, turn: 'you', held: null, over: false,
    };
  });

  const you = state.humanCards;
  const ai = state.aiHands[0];
  /**
   * FACE UP, ALWAYS. initRound's first discard comes straight off the deck with
   * no faceUp flag, so PlayingCard drew it as a BACK — and the whole choice this
   * screen asks for ("take the discard, or draw?") is unanswerable when you
   * cannot see the discard. Caught by screenshotting it; nothing about the
   * markup or the state was wrong, the picture just showed a blue rectangle
   * where the decision was.
   */
  const top = { ...state.discard[state.discard.length - 1], faceUp: true };

  const finish = (nextYou, nextAi) => {
    const openYou = nextYou.map(c => ({ ...c, faceUp: true }));
    const openAi = nextAi.map(c => ({ ...c, faceUp: true }));
    setState(s => ({ ...s, humanCards: openYou, aiHands: [openAi], over: true }));
    onDone({
      over: true,
      playerScore: calcHandScore(openYou),
      aiScore: calcHandScore(openAi),
    });
  };

  /** The opponent's move, using the real AI. */
  const aiTurn = (playerCards, aiCards, deck, discard) => {
    const { deck: d2, discard: dis2 } = reshuffleIfNeeded(deck, discard);
    const move = computeAIMove(aiCards, dis2, d2, 'easy');
    const next = aiCards.map(c => ({ ...c }));
    let deck3 = [...d2];
    let dis3 = [...dis2];

    if (move.action === 'takeDiscard') {
      const taken = dis3.pop();
      dis3.push({ ...next[move.swapIdx] });
      next[move.swapIdx] = { ...taken, faceUp: true };
    } else if (move.action === 'drawSwap') {
      const drawn = deck3.shift();
      dis3.push({ ...next[move.swapIdx] });
      next[move.swapIdx] = { ...drawn, faceUp: true };
    } else {
      const drawn = deck3.shift();
      dis3.push(drawn);
      if (move.flipIdx >= 0 && next[move.flipIdx]) next[move.flipIdx].faceUp = true;
    }

    if (isHandComplete(next) || isHandComplete(playerCards)) {
      finish(playerCards, next);
      return;
    }
    setState(s => ({
      ...s, aiHands: [next], deck: deck3, discard: dis3, turn: 'you', held: null,
    }));
  };

  /** Take the discard, or draw. Both leave a card in hand to place. */
  const take = (from) => {
    if (state.turn !== 'you' || state.held) return;
    if (from === 'discard') {
      const d = [...state.discard];
      const card = d.pop();
      setState(s => ({ ...s, discard: d, held: { ...card, from } }));
    } else {
      const { deck, discard } = reshuffleIfNeeded(state.deck, state.discard);
      const d = [...deck];
      const card = d.shift();
      setState(s => ({ ...s, deck: d, discard, held: { ...card, from } }));
    }
  };

  /** Put the held card into the grid, in place of the one tapped. */
  const place = (idx) => {
    if (!state.held) return;
    const next = you.map(c => ({ ...c }));
    const thrown = { ...next[idx] };
    next[idx] = { value: state.held.value, suit: state.held.suit, faceUp: true };
    const dis = [...state.discard, thrown];
    if (isHandComplete(next)) { finish(next, ai); return; }
    setState(s => ({ ...s, humanCards: next, discard: dis, held: null, turn: 'ai' }));
    setTimeout(() => aiTurn(next, ai, state.deck, dis), 700);
  };

  /** Throw the drawn card away and turn one of your own over instead. */
  const throwAway = () => {
    if (!state.held || state.held.from === 'discard') return;
    setState(s => ({ ...s, discard: [...s.discard, s.held], held: null, turn: 'flip' }));
  };

  const flip = (idx) => {
    if (state.turn !== 'flip' || you[idx].faceUp) return;
    const next = you.map((c, i) => (i === idx ? { ...c, faceUp: true } : { ...c }));
    if (isHandComplete(next)) { finish(next, ai); return; }
    setState(s => ({ ...s, humanCards: next, turn: 'ai' }));
    setTimeout(() => aiTurn(next, ai, state.deck, state.discard), 700);
  };

  const selectable = state.held
    ? [0, 1, 2, 3, 4, 5]
    : state.turn === 'flip'
      ? you.map((c, i) => (c.faceUp ? -1 : i)).filter(i => i >= 0)
      : [];

  const prompt = state.turn === 'ai' ? 'Opponent is thinking…'
    : state.turn === 'flip' ? 'Now turn one of your own cards over'
      : state.held ? 'Tap a card to swap it for this one'
        : 'Take the discard, or draw from the deck';

  return (
    <div className="tut-wrap">
      <div className="tut">
        <div className="tut-head">
          <span className="tut-n">Practice hand</span>
          <button className="tut-skip" onClick={onSkip}>Skip the hand</button>
        </div>

        <div style={{ textAlign: 'center', opacity: 0.8, fontSize: '0.78rem' }}>Opponent</div>
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <CardGrid cards={ai} sizeClass="golf-grid-sm" />
        </div>

        <div className="tut-choices" style={{ alignItems: 'center', margin: '4px 0' }}>
          <button
            className="tut-choice"
            style={{ maxWidth: 120 }}
            disabled={state.turn !== 'you' || !!state.held}
            onClick={() => take('deck')}
          >
            Draw
          </button>
          <div style={{ textAlign: 'center' }}>
            <PlayingCard card={state.held ? { ...state.held, faceUp: true } : top} />
            <div style={{ marginTop: 4, fontSize: '0.72rem', opacity: 0.75 }}>
              {state.held ? 'In hand' : 'Discard'}
            </div>
          </div>
          <button
            className="tut-choice"
            style={{ maxWidth: 120 }}
            disabled={state.turn !== 'you' || !!state.held}
            onClick={() => take('discard')}
          >
            Take it
          </button>
        </div>

        {state.held && state.held.from === 'deck' && (
          <button className="tut-choice" onClick={throwAway}>
            Throw it away and flip one of mine
          </button>
        )}

        <div className="tut-body" style={{ minHeight: '1.6em' }}>{prompt}</div>

        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <CardGrid
            cards={you}
            selectableIndices={selectable}
            onCardClick={state.held ? place : flip}
          />
        </div>
        {/* liveHandScore, not calcHandScore. The first version forced every card
            face up before scoring, which told the player the value of cards
            they have not turned over yet — it silently gave away the hidden
            half of their own hand, which is most of the game. The live screens
            use liveHandScore for exactly this reason. */}
        <div style={{ textAlign: 'center', fontWeight: 900 }}>
          Showing so far: {liveHandScore(you)}
        </div>
      </div>
    </div>
  );
}
