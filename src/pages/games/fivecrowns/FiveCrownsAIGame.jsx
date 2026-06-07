import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../../../firebase';
import PlayingCard from '../../../components/PlayingCard';
import PlayerAvatar from '../../../components/PlayerAvatar';
import { fetchUserPhotoURL } from '../../../utils/profilePhoto';
import {
  initFCRound, computeFCAIMove, reshuffleIfNeeded,
  fcHandScore, canGoOut, wildRank, handSize, TOTAL_ROUNDS, groupHandForDisplay,
} from './utils/gameLogic';
import '../golf/css/Golf.css';
import './css/FiveCrowns.css';

const DIFFICULTY_DESC = {
  easy: 'Makes mistakes. Good for beginners.',
  medium: 'Plays smart most of the time.',
  hard: 'Near-optimal. Good luck.',
};

function nextPlayer(cur, numAI) { return (cur + 1) % (numAI + 1); }

// Reveal a player's cards and record their score in the state
function revealPlayer(gs, actingPlayer) {
  const revealedPlayers = [...(gs.revealedPlayers || Array(gs.numAI + 1).fill(false))];
  const revealedScores = [...(gs.revealedScores || Array(gs.numAI + 1).fill(null))];
  let humanCards = gs.humanCards;
  let aiHands = gs.aiHands.map(h => [...h]);

  revealedPlayers[actingPlayer] = true;
  if (actingPlayer === 0) {
    revealedScores[0] = fcHandScore(humanCards, gs.round);
    humanCards = humanCards.map(c => ({ ...c, faceUp: true }));
  } else {
    const i = actingPlayer - 1;
    revealedScores[actingPlayer] = fcHandScore(aiHands[i], gs.round);
    aiHands[i] = aiHands[i].map(c => ({ ...c, faceUp: true }));
  }

  return { ...gs, humanCards, aiHands, revealedPlayers, revealedScores };
}

function endRound(gs) {
  // Cards already revealed progressively — just pull the pre-computed scores
  const revealedScores = gs.revealedScores || Array(gs.numAI + 1).fill(null);
  const roundScoreHuman = revealedScores[0] ?? fcHandScore(gs.humanCards, gs.round);
  const roundScoreAIs = gs.aiHands.map((h, i) => revealedScores[i + 1] ?? fcHandScore(h, gs.round));
  return {
    ...gs,
    turnStep: 'draw',
    phase: 'roundReveal', // pause so the last hand can be seen before the modal appears
    roundScoreHuman,
    roundScoreAIs,
    message: 'Round over!',
  };
}

function concludeTurn(gs, actingPlayer) {
  const complete = actingPlayer === 0
    ? canGoOut(gs.humanCards, gs.round)
    : canGoOut(gs.aiHands[actingPlayer - 1], gs.round);

  // Going out → reveal this player immediately
  if (complete && !gs.lastRound) {
    const revealed = revealPlayer(gs, actingPlayer);
    return {
      ...revealed,
      lastRound: true,
      lastRoundInitiator: actingPlayer,
      finalTurnsLeft: gs.numAI,
      currentPlayer: nextPlayer(actingPlayer, gs.numAI),
      turnStep: 'draw',
    };
  }

  // Final round: reveal this player after their last turn
  if (gs.lastRound) {
    const revealed = revealPlayer(gs, actingPlayer);
    const turnsLeft = gs.finalTurnsLeft - 1;
    if (turnsLeft <= 0) return endRound({ ...revealed, finalTurnsLeft: 0 });
    return {
      ...revealed,
      finalTurnsLeft: turnsLeft,
      currentPlayer: nextPlayer(actingPlayer, gs.numAI),
      turnStep: 'draw',
    };
  }

  return { ...gs, currentPlayer: nextPlayer(actingPlayer, gs.numAI), turnStep: 'draw' };
}

function buildGameState(cfg) {
  const { numAI, difficulty } = cfg;
  const round = initFCRound(1, numAI);
  return {
    ...round,
    phase: 'playing',
    turnStep: 'draw',
    currentPlayer: 0,
    startingPlayer: 0,
    lastRound: false,
    lastRoundInitiator: -1,
    finalTurnsLeft: 0,
    revealedPlayers: Array(numAI + 1).fill(false),
    revealedScores: Array(numAI + 1).fill(null),
    humanScores: [],
    aiScores: Array.from({ length: numAI }, () => []),
    roundScoreHuman: 0,
    roundScoreAIs: Array(numAI).fill(0),
    round: 1,
    numAI,
    difficulty,
    message: 'Your turn — draw from the deck or take the discard',
  };
}

// ── SETUP SCREEN ───────────────────────────────────────────────────────────────

function SetupScreen({ onStart, onBack }) {
  const [numAI, setNumAI] = useState(1);
  const [difficulty, setDifficulty] = useState('medium');

  return (
    <div className="golf-container fc-scope">
      <div className="golf-header">
        <button className="golf-back-btn" onClick={onBack}>&#8592;</button>
        <h2>Five Crowns vs AI</h2>
      </div>

      <div className="golf-setup">
        <div className="golf-setup-group">
          <label>Number of AI Opponents</label>
          <div className="golf-option-row">
            {[1, 2, 3, 4, 5].map(n => (
              <button
                key={n}
                className={`golf-option-btn${numAI === n ? ' selected' : ''}`}
                onClick={() => setNumAI(n)}
              >
                {n} {n === 1 ? 'AI' : 'AIs'}
              </button>
            ))}
          </div>
          <span className="golf-difficulty-desc">{numAI + 1} players total</span>
        </div>

        <div className="golf-setup-group">
          <label>Difficulty</label>
          <div className="golf-option-row">
            {['easy', 'medium', 'hard'].map(d => (
              <button
                key={d}
                className={`golf-option-btn golf-difficulty-${d}${difficulty === d ? ' selected' : ''}`}
                onClick={() => setDifficulty(d)}
              >
                {d.charAt(0).toUpperCase() + d.slice(1)}
              </button>
            ))}
          </div>
          <span className="golf-difficulty-desc">{DIFFICULTY_DESC[difficulty]}</span>
        </div>

        <div style={{ background: 'rgba(255,255,255,0.04)', borderRadius: 14, padding: '14px 16px', border: '1px solid rgba(255,255,255,0.08)', fontSize: '0.85rem', color: 'rgba(255,255,255,0.6)', lineHeight: 1.6 }}>
          <strong style={{ color: 'white' }}>Five Crowns</strong><br />
          11 rounds · cards per round grows from 3 to 13<br />
          Wild rank changes each round · Lowest score wins.
        </div>

        <button className="golf-start-btn" onClick={() => onStart({ numAI, difficulty })}>
          Start Game
        </button>
      </div>
    </div>
  );
}

// ── HAND DISPLAY ────────────────────────────────────────────────────────────────

function HandRow({ cards, selectableIndices = [], onCardClick, sizeClass = '', round = null }) {
  let order = cards.map((_, i) => i);
  let groupEnds = new Set();
  if (round != null && cards.length > 0) {
    const g = groupHandForDisplay(cards, round);
    order = g.order;
    groupEnds = g.groupEnds;
  }
  return (
    <div className={`fc-hand ${sizeClass}`}>
      {order.map((origIdx, pos) => {
        const card = cards[origIdx];
        const selectable = selectableIndices.includes(origIdx);
        const classes = [
          card.justDrawn ? 'fc-just-drawn' : '',
          groupEnds.has(pos) ? 'fc-group-end' : '',
        ].filter(Boolean).join(' ');
        return (
          <div key={origIdx} className={classes || undefined}>
            <PlayingCard
              card={card}
              selectable={selectable}
              onClick={selectable ? () => onCardClick(origIdx) : undefined}
            />
          </div>
        );
      })}
    </div>
  );
}

// ── MAIN GAME ──────────────────────────────────────────────────────────────────

export default function FiveCrownsAIGame() {
  const navigate = useNavigate();
  const [config, setConfig] = useState(null);
  const [gs, setGs] = useState(null);
  const [showQuitModal, setShowQuitModal] = useState(false);
  const [myPhotoURL, setMyPhotoURL] = useState(null);
  const aiTimer = useRef(null);

  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (uid) fetchUserPhotoURL(uid).then(setMyPhotoURL);
  }, []);

  const handleStart = (cfg) => {
    setConfig(cfg);
    setGs(buildGameState(cfg));
  };

  // ── DRAW FROM DECK ────────────────────────────────────────────────────────
  const handleDrawDeck = () => {
    setGs(prev => {
      if (prev.phase !== 'playing' || prev.currentPlayer !== 0 || prev.turnStep !== 'draw') return prev;
      const { deck, discard } = reshuffleIfNeeded(prev.deck, prev.discard);
      const newDeck = [...deck];
      const drawn = newDeck.pop();
      const humanCards = [...prev.humanCards, { ...drawn, faceUp: true, justDrawn: true }];
      const suffix = prev.lastRound && prev.lastRoundInitiator !== 0 ? ' (Final turn!)' : '';
      return {
        ...prev, deck: newDeck, discard, humanCards,
        turnStep: 'discard',
        message: `You drew ${drawn.value}${drawn.suit} — tap a card to discard${suffix}`,
      };
    });
  };

  // ── TAKE FROM DISCARD ─────────────────────────────────────────────────────
  const handleTakeDiscard = () => {
    setGs(prev => {
      if (prev.phase !== 'playing' || prev.currentPlayer !== 0 || prev.turnStep !== 'draw' || !prev.discard.length) return prev;
      const discard = [...prev.discard];
      const taken = discard.pop();
      const humanCards = [...prev.humanCards, { ...taken, faceUp: true, justDrawn: true }];
      const suffix = prev.lastRound && prev.lastRoundInitiator !== 0 ? ' (Final turn!)' : '';
      return {
        ...prev, discard, humanCards,
        turnStep: 'discard',
        message: `You took ${taken.value}${taken.suit} — tap a card to discard${suffix}`,
      };
    });
  };

  // ── DISCARD A CARD ────────────────────────────────────────────────────────
  const handleDiscardCard = (idx) => {
    setGs(prev => {
      if (prev.phase !== 'playing' || prev.currentPlayer !== 0 || prev.turnStep !== 'discard') return prev;
      const { justDrawn, ...discarded } = prev.humanCards[idx];
      const humanCards = prev.humanCards.filter((_, i) => i !== idx).map(({ justDrawn, ...c }) => c);
      const discard = [...prev.discard, { ...discarded, faceUp: true }];
      const next = concludeTurn({ ...prev, humanCards, discard }, 0);
      return addTurnMessage(next);
    });
  };

  // ── AI TURN ───────────────────────────────────────────────────────────────
  const executeAITurn = useCallback(() => {
    setGs(prev => {
      if (prev.phase !== 'playing' || prev.currentPlayer === 0) return prev;
      const aiIdx = prev.currentPlayer - 1;
      const { deck: rawDeck, discard: rawDiscard } = reshuffleIfNeeded(prev.deck, prev.discard);
      let deck = [...rawDeck];
      let discard = [...rawDiscard];
      const aiHands = prev.aiHands.map(h => [...h]);

      const move = computeFCAIMove(aiHands[aiIdx], discard, deck, prev.round, prev.difficulty);

      let aiHand = [...aiHands[aiIdx]];
      if (move.action === 'takeDiscard') {
        const taken = discard.pop();
        aiHand = [...aiHand, { ...taken, faceUp: true }];
      } else {
        const drawn = deck.pop();
        aiHand = [...aiHand, { ...drawn, faceUp: true }];
      }

      const discarded = aiHand[move.discardIdx];
      aiHand = aiHand.filter((_, i) => i !== move.discardIdx);
      discard = [...discard, { ...discarded, faceUp: true }];
      aiHands[aiIdx] = aiHand;

      const next = concludeTurn({ ...prev, aiHands, deck, discard }, prev.currentPlayer);
      return addTurnMessage(next);
    });
  }, []);

  function addTurnMessage(gs) {
    if (gs.phase === 'roundEnd' || gs.phase === 'roundReveal' || gs.phase === 'gameOver') return gs;
    if (gs.currentPlayer === 0) {
      const suffix = gs.lastRound && gs.lastRoundInitiator !== 0 ? ' (Final turn!)' : '';
      return { ...gs, message: `Your turn — draw from the deck or take the discard${suffix}` };
    }
    const aiNum = gs.currentPlayer;
    const suffix = gs.lastRound && gs.lastRoundInitiator !== gs.currentPlayer ? ' (Final turn)' : '';
    return { ...gs, message: `AI ${aiNum}'s turn...${suffix}` };
  }

  useEffect(() => {
    if (gs?.phase === 'playing' && gs.currentPlayer > 0) {
      aiTimer.current = setTimeout(executeAITurn, 900);
    }
    return () => clearTimeout(aiTimer.current);
  }, [gs?.phase, gs?.currentPlayer, gs?.round, executeAITurn]);

  useEffect(() => {
    if (gs?.phase === 'playing' && gs?.currentPlayer === 0) {
      navigator.vibrate?.(60);
    }
  }, [gs?.currentPlayer, gs?.phase]);

  // Pause on the final hand, then show the round-end modal
  useEffect(() => {
    if (gs?.phase !== 'roundReveal') return;
    const t = setTimeout(() => {
      setGs(prev => prev?.phase === 'roundReveal' ? { ...prev, phase: 'roundEnd' } : prev);
    }, 1500);
    return () => clearTimeout(t);
  }, [gs?.phase]);

  // ── NEXT ROUND ────────────────────────────────────────────────────────────
  const handleNextRound = () => {
    setGs(prev => {
      const humanScores = [...prev.humanScores, prev.roundScoreHuman];
      const aiScores = prev.aiScores.map((arr, i) => [...arr, prev.roundScoreAIs[i]]);

      if (prev.round >= TOTAL_ROUNDS) {
        return { ...prev, humanScores, aiScores, phase: 'gameOver', message: 'Game over!' };
      }

      const nextR = prev.round + 1;
      const nextStart = (prev.startingPlayer + 1) % (prev.numAI + 1);
      const round = initFCRound(nextR, prev.numAI);
      return {
        ...round,
        phase: 'playing', turnStep: 'draw',
        currentPlayer: nextStart, startingPlayer: nextStart,
        lastRound: false, lastRoundInitiator: -1, finalTurnsLeft: 0,
        revealedPlayers: Array(prev.numAI + 1).fill(false),
        revealedScores: Array(prev.numAI + 1).fill(null),
        humanScores, aiScores,
        roundScoreHuman: 0, roundScoreAIs: Array(prev.numAI).fill(0),
        round: nextR,
        numAI: prev.numAI, difficulty: prev.difficulty,
        message: nextStart === 0
          ? 'Your turn — draw from the deck or take the discard'
          : `AI ${nextStart}'s turn…`,
      };
    });
  };

  // ── SETUP SCREEN ──────────────────────────────────────────────────────────
  if (!gs) return <SetupScreen onStart={handleStart} onBack={() => navigate('/home')} />;

  // ── DERIVED ───────────────────────────────────────────────────────────────
  const humanTotal = gs.humanScores.reduce((s, x) => s + x, 0);
  const aiTotals = gs.aiScores.map(arr => arr.reduce((s, x) => s + x, 0));
  const discardTop = gs.discard[gs.discard.length - 1];
  const isHumanTurn = gs.phase === 'playing' && gs.currentPlayer === 0;
  const wr = wildRank(gs.round);

  const humanSelectableIndices = isHumanTurn && gs.turnStep === 'discard'
    ? gs.humanCards.map((_, i) => i)
    : [];

  const deckClickable = isHumanTurn && gs.turnStep === 'draw' && gs.deck.length > 0;
  const discardClickable = isHumanTurn && gs.turnStep === 'draw' && gs.discard.length > 0;

  const allScoresThisRound = [gs.roundScoreHuman, ...gs.roundScoreAIs];
  const bestThisRound = gs.phase === 'roundEnd' ? Math.min(...allScoresThisRound) : null;
  const allTotals = [humanTotal, ...aiTotals];
  const bestTotal = gs.phase === 'gameOver' ? Math.min(...allTotals) : null;

  // Standings — sorted so 1st place is first (lowest score wins in Five Crowns)
  const roundStandings = gs.phase === 'roundEnd' ? [
    { key: 'human', name: 'You', photoURL: myPhotoURL, score: gs.roundScoreHuman, total: humanTotal + gs.roundScoreHuman },
    ...gs.roundScoreAIs.map((s, i) => ({ key: `ai${i}`, name: `AI ${i + 1}`, photoURL: null, score: s, total: aiTotals[i] + s })),
  ] : [];
  const byRoundScore = [...roundStandings].sort((a, b) => a.score - b.score);
  const byRunningTotal = [...roundStandings].sort((a, b) => a.total - b.total);

  const finalStandings = gs.phase === 'gameOver' ? [
    { key: 'human', name: 'You', photoURL: myPhotoURL, total: humanTotal },
    ...aiTotals.map((t, i) => ({ key: `ai${i}`, name: `AI ${i + 1}`, photoURL: null, total: t })),
  ].sort((a, b) => a.total - b.total) : [];

  const opponentSizeClass = gs.numAI >= 2 ? 'fc-hand-sm' : '';

  const humanRevealed = gs.revealedPlayers?.[0];
  const humanRevealedScore = gs.revealedScores?.[0];

  return (
    <div className="golf-game-screen fc-scope">

      {/* ── HEADER ── */}
      <div className="golf-header">
        <button className="golf-back-btn" onClick={() => setShowQuitModal(true)}>&#8592;</button>
        <h2>Five Crowns</h2>
        <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
          <div style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.45)' }}>
            Round {gs.round}/{TOTAL_ROUNDS}
          </div>
          <div style={{ fontSize: '0.7rem', color: '#f6ad55' }}>
            Wild: {wr}s
          </div>
        </div>
      </div>

      <div className="golf-table-body">

        {/* ── SCORE STRIP — running totals only, no live hand score ── */}
        <div className="golf-table-scoreline">
          <span>You: <strong style={{ color: '#f6ad55' }}>{humanTotal}</strong></span>
          {aiTotals.map((t, i) => (
            <span key={i}>AI {i + 1}: <strong style={{ color: '#f6ad55' }}>{t}</strong></span>
          ))}
        </div>

        {/* ── OPPONENT ZONE ── */}
        <div className="golf-ai-zone">
          {gs.aiHands.map((hand, i) => {
            const isThinking = gs.currentPlayer === i + 1;
            const isRevealed = gs.revealedPlayers?.[i + 1];
            const revealedScore = gs.revealedScores?.[i + 1];
            // Show actual cards only after revealed; otherwise face-down
            const displayHand = isRevealed ? hand : hand.map(c => ({ ...c, faceUp: false }));
            return (
              <div key={i} className={`golf-ai-seat${isThinking ? ' active-seat' : ''}`}>
                <div className="golf-ai-seat-label">
                  AI {i + 1}
                  {isThinking && <span className="golf-thinking-dot" />}
                  {isRevealed ? (
                    <span style={{ color: '#f6ad55', fontSize: '0.75rem', fontWeight: 700 }}>
                      {revealedScore}pt
                    </span>
                  ) : (
                    <span style={{ fontSize: '0.7rem', color: 'rgba(255,255,255,0.3)' }}>
                      {handSize(gs.round)}cd
                    </span>
                  )}
                </div>
                <HandRow cards={displayHand} sizeClass={opponentSizeClass} onCardClick={() => {}} />
              </div>
            );
          })}
        </div>

        {/* ── CENTER FELT ── */}
        <div className="golf-felt">
          <div className="golf-felt-piles">
            <div className="golf-felt-pile">
              <div
                className={`golf-card face-down${deckClickable ? ' selectable' : ''}`}
                onClick={deckClickable ? handleDrawDeck : undefined}
              />
              <span className="golf-felt-pile-label">Deck ({gs.deck.length})</span>
            </div>

            <div className="golf-felt-pile">
              {discardTop ? (
                <PlayingCard
                  key={`d-${discardTop.value}${discardTop.suit}`}
                  card={{ ...discardTop, faceUp: true }}
                  selectable={discardClickable}
                  onClick={discardClickable ? handleTakeDiscard : undefined}
                />
              ) : (
                <div className="golf-card" style={{ background: 'rgba(255,255,255,0.04)', border: '2px dashed rgba(255,255,255,0.15)' }} />
              )}
              <span className="golf-felt-pile-label">Discard</span>
            </div>
          </div>

          <div className={`golf-felt-msg${gs.currentPlayer > 0 ? ' ai-turn' : ''}`}>
            {gs.message}
          </div>
        </div>

        {/* ── YOUR HAND ── */}
        <div className={`golf-you-zone${isHumanTurn ? ' your-turn-glow' : ''}`}>
          <div className="golf-you-label">
            You
            {isHumanTurn && gs.turnStep === 'discard' && (
              <span className="golf-your-turn-badge">Tap a card to discard</span>
            )}
            {isHumanTurn && gs.turnStep === 'draw' && (
              <span className="golf-your-turn-badge">Your turn</span>
            )}
            {/* Show score only after you've gone out or finished your final turn */}
            {humanRevealed && (
              <span style={{ color: '#f6ad55', fontSize: '0.8rem', fontWeight: 700 }}>
                {humanRevealedScore}pt
              </span>
            )}
          </div>
          <HandRow
            cards={gs.humanCards}
            selectableIndices={humanSelectableIndices}
            onCardClick={handleDiscardCard}
            sizeClass="fc-hand-lg"
            round={gs.round}
          />
        </div>

      </div>

      {/* ── ROUND END MODAL ── */}
      {gs.phase === 'roundEnd' && (
        <div className="golf-modal-overlay">
          <div className="golf-modal">
            <h3>Round {gs.round} Complete</h3>
            <div style={{ fontSize: '0.8rem', color: '#f6ad55', textAlign: 'center', marginBottom: 12 }}>
              Wild was: {wr}s · {handSize(gs.round)} cards
            </div>
            {byRoundScore.map(p => (
              <div key={p.key} className="golf-score-row">
                <span className="golf-score-row-player">
                  <PlayerAvatar name={p.name} photoURL={p.photoURL} style={{ width: 30, height: 30, fontSize: '0.8rem' }} />
                  <span>{p.name}</span>
                </span>
                <span className={p.score === bestThisRound ? 'win-color' : 'lose-color'}>{p.score}</span>
              </div>
            ))}
            <div style={{ height: 1, background: 'rgba(255,255,255,0.1)', margin: '10px 0' }} />
            <div className="golf-score-row bold"><span>Running Total</span></div>
            {byRunningTotal.map(p => (
              <div key={p.key} className="golf-score-row">
                <span className="golf-score-row-player">
                  <PlayerAvatar name={p.name} photoURL={p.photoURL} style={{ width: 30, height: 30, fontSize: '0.8rem' }} />
                  <span>{p.name}</span>
                </span>
                <span>{p.total}</span>
              </div>
            ))}
            <button className="golf-modal-btn" onClick={handleNextRound}>
              {gs.round >= TOTAL_ROUNDS ? 'See Final Results' : `Start Round ${gs.round + 1}`}
            </button>
          </div>
        </div>
      )}

      {/* ── QUIT MODAL ── */}
      {showQuitModal && (
        <div className="golf-modal-overlay">
          <div className="golf-modal">
            <h3>Quit Game?</h3>
            <p style={{ color: 'rgba(255,255,255,0.65)', fontSize: '0.95rem', margin: '0 0 20px', lineHeight: 1.5 }}>
              Your progress will be lost.
            </p>
            <button className="golf-modal-btn" onClick={() => navigate('/home')}>Yes, Quit</button>
            <button className="golf-btn" style={{ width: '100%', marginTop: 10 }} onClick={() => setShowQuitModal(false)}>
              Keep Playing
            </button>
          </div>
        </div>
      )}

      {/* ── GAME OVER MODAL ── */}
      {gs.phase === 'gameOver' && (
        <div className="golf-modal-overlay">
          <div className="golf-modal">
            <h3>Game Over!</h3>
            <div className="golf-section-label">Final Standings</div>
            <div style={{ marginBottom: 16 }}>
              {finalStandings.map((p, i) => (
                <div key={p.key} className="golf-score-row">
                  <span className="golf-score-row-player">
                    <span className="golf-score-row-rank">{i + 1}</span>
                    <PlayerAvatar name={p.name} photoURL={p.photoURL} style={{ width: 30, height: 30, fontSize: '0.8rem' }} />
                    <span>{p.name}</span>
                  </span>
                  <span className={p.total === bestTotal ? 'win-color' : 'lose-color'}>{p.total}</span>
                </div>
              ))}
            </div>
            <div className="golf-scoreboard" style={{ marginBottom: 12 }}>
              <div className="golf-scoreboard-header">
                <span>Rnd</span>
                <span>You</span>
                {gs.aiScores.map((_, i) => <span key={i}>AI {i + 1}</span>)}
              </div>
              {gs.humanScores.map((s, i) => (
                <div key={i} className="golf-scoreboard-row">
                  <span>{i + 1}</span>
                  <span>{s}</span>
                  {gs.aiScores.map((arr, ai) => <span key={ai}>{arr[i]}</span>)}
                </div>
              ))}
              <div className="golf-scoreboard-row total-row">
                <span>Total</span>
                <span className={humanTotal === bestTotal ? 'win-color' : 'lose-color'}>{humanTotal}</span>
                {aiTotals.map((t, i) => (
                  <span key={i} className={t === bestTotal ? 'win-color' : 'lose-color'}>{t}</span>
                ))}
              </div>
            </div>
            <div style={{ textAlign: 'center', fontWeight: 700, fontSize: '1.1rem',
              color: humanTotal === bestTotal ? '#68d391' : '#fc8181', marginBottom: 4 }}>
              {humanTotal === bestTotal ? 'You Win!' : `AI ${aiTotals.indexOf(bestTotal) + 1} Wins`}
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
              <button className="golf-btn" style={{ flex: 1 }} onClick={() => navigate('/home')}>Home</button>
              <button className="golf-modal-btn" style={{ flex: 1, marginTop: 0 }}
                onClick={() => { setGs(null); setConfig(null); }}>
                Play Again
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
