import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import './css/Golf.css';
import { auth } from '../../../firebase';
import PlayingCard from '../../../components/PlayingCard';
import CardGrid from '../../../components/CardGrid';
import PlayerAvatar from '../../../components/PlayerAvatar';
import { fetchUserPhotoURL } from '../../../utils/profilePhoto';
import {
  initRound,
  computeAIMove,
  calcHandScore,
  isHandComplete,
  reshuffleIfNeeded,
  liveHandScore,
} from './utils/gameLogic';

const DIFFICULTY_DESC = {
  easy: 'Makes mistakes. Good for beginners.',
  medium: 'Plays smart most of the time.',
  hard: 'Near-optimal. Good luck.',
};

// ── HELPERS ────────────────────────────────────────────────────────────────────

function nextPlayer(cur, numAI) {
  return (cur + 1) % (numAI + 1);
}

function endRound(gs) {
  const hFinal = gs.humanCards.map(c => ({ ...c, faceUp: true }));
  const aiFinals = gs.aiHands.map(hand => hand.map(c => ({ ...c, faceUp: true })));
  let roundScoreHuman = calcHandScore(hFinal);
  let roundScoreAIs = aiFinals.map(h => calcHandScore(h));

  // Knock penalty: if the knocker is beaten by anyone else, +10 to their score
  const knocker = gs.lastRoundInitiator; // 0=human, 1+=(AI index+1)
  if (knocker >= 0) {
    const allScores = [roundScoreHuman, ...roundScoreAIs];
    const knockerScore = allScores[knocker];
    const bestOtherScore = Math.min(...allScores.filter((_, i) => i !== knocker));
    if (bestOtherScore < knockerScore) {
      if (knocker === 0) roundScoreHuman += 10;
      else roundScoreAIs[knocker - 1] += 10;
    }
  }

  return {
    ...gs,
    humanCards: hFinal,
    aiHands: aiFinals,
    drawnCard: null,
    drawnFrom: null,
    turnStep: 'draw',
    phase: 'roundReveal', // cards flip first; modal shows after delay
    roundScoreHuman,
    roundScoreAIs,
    message: 'Round over!',
  };
}

function concludeTurn(gs, actingPlayer) {
  const complete = actingPlayer === 0
    ? isHandComplete(gs.humanCards)
    : isHandComplete(gs.aiHands[actingPlayer - 1]);

  const base = { ...gs, drawnCard: null, drawnFrom: null };

  if (complete && !gs.lastRound) {
    const finalTurnsLeft = gs.numAI; // every other player gets one more turn
    return {
      ...base,
      lastRound: true,
      lastRoundInitiator: actingPlayer,
      finalTurnsLeft,
      currentPlayer: nextPlayer(actingPlayer, gs.numAI),
      turnStep: 'draw',
    };
  }

  if (gs.lastRound) {
    const turnsLeft = gs.finalTurnsLeft - 1;
    if (turnsLeft <= 0) return endRound({ ...base, finalTurnsLeft: 0 });
    return {
      ...base,
      finalTurnsLeft: turnsLeft,
      currentPlayer: nextPlayer(actingPlayer, gs.numAI),
      turnStep: 'draw',
    };
  }

  return {
    ...base,
    currentPlayer: nextPlayer(actingPlayer, gs.numAI),
    turnStep: 'draw',
  };
}

function buildGameState(config) {
  const { numAI, difficulty, totalRounds } = config;
  const round = initRound(numAI, difficulty);
  return {
    ...round,
    phase: 'setup',
    turnStep: 'draw',
    drawnCard: null,
    drawnFrom: null,
    currentPlayer: 0,
    startingPlayer: 0,
    setupFlipsLeft: 2,
    lastRound: false,
    lastRoundInitiator: -1,
    finalTurnsLeft: 0,
    humanScores: [],
    aiScores: Array.from({ length: numAI }, () => []),
    roundScoreHuman: 0,
    roundScoreAIs: Array(numAI).fill(0),
    round: 1,
    totalRounds,
    numAI,
    difficulty,
    message: 'Tap 2 of your cards to peek at them',
  };
}

// ── SETUP SCREEN ───────────────────────────────────────────────────────────────

function SetupScreen({ onStart, onBack }) {
  const [numAI, setNumAI] = useState(1);
  const [difficulty, setDifficulty] = useState('medium');
  const [totalRounds, setTotalRounds] = useState(9);

  return (
    <div className="golf-container">
      <div className="golf-header">
        <button className="golf-back-btn" onClick={onBack}>&#8592;</button>
        <h2>Play Against AI</h2>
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
          <span className="golf-difficulty-desc">
            {numAI + 1} players total at the table
          </span>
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

        <div className="golf-setup-group">
          <label>Number of Rounds (Holes)</label>
          <div className="golf-option-row">
            {[3, 6, 9, 18].map(r => (
              <button
                key={r}
                className={`golf-option-btn${totalRounds === r ? ' selected' : ''}`}
                onClick={() => setTotalRounds(r)}
              >
                {r}
              </button>
            ))}
          </div>
          <span className="golf-difficulty-desc">
            {totalRounds === 9 ? 'Standard game' : totalRounds === 18 ? 'Full game' : totalRounds < 9 ? 'Quick game' : ''}
          </span>
        </div>

        <div style={{ background: 'rgba(255,255,255,0.04)', borderRadius: 14, padding: '14px 16px', border: '1px solid rgba(255,255,255,0.08)', fontSize: '0.85rem', color: 'rgba(255,255,255,0.6)', lineHeight: 1.6 }}>
          <strong style={{ color: 'white' }}>Table</strong><br />
          You + {numAI} AI &nbsp;·&nbsp; {totalRounds} holes &nbsp;·&nbsp; 3 decks shuffled together<br />
          Lowest total score wins.
        </div>

        <button className="golf-start-btn" onClick={() => onStart({ numAI, difficulty, totalRounds })}>
          Start Game
        </button>
      </div>
    </div>
  );
}

// ── MAIN GAME ──────────────────────────────────────────────────────────────────

export default function GolfAIGame() {
  const navigate = useNavigate();
  const [config, setConfig] = useState(null); // null = on setup screen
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

  // ── SETUP FLIP ────────────────────────────────────────────────────────
  const handleSetupFlip = (idx) => {
    setGs(prev => {
      // Double-tap guard: card already visible or no flips remaining
      if (prev.phase !== 'setup' || prev.humanCards[idx].faceUp || prev.setupFlipsLeft <= 0) return prev;
      const humanCards = prev.humanCards.map((c, i) => i === idx ? { ...c, faceUp: true } : c);
      const flipsLeft = prev.setupFlipsLeft - 1;
      if (flipsLeft === 0) {
        const sp = prev.startingPlayer ?? 0;
        const startMsg = sp === 0
          ? 'Your turn — draw from the deck or take the discard'
          : `AI ${sp}'s turn…`;
        return { ...prev, humanCards, setupFlipsLeft: 0, phase: 'playing', currentPlayer: sp, turnStep: 'draw', message: startMsg };
      }
      return { ...prev, humanCards, setupFlipsLeft: flipsLeft, message: 'Tap 1 more card to peek' };
    });
  };

  // ── DRAW FROM DECK ────────────────────────────────────────────────────
  const handleDrawDeck = () => {
    setGs(prev => {
      if (prev.phase !== 'playing' || prev.currentPlayer !== 0 || prev.turnStep !== 'draw') return prev;
      const { deck, discard } = reshuffleIfNeeded(prev.deck, prev.discard);
      const newDeck = [...deck];
      const drawnCard = newDeck.pop();
      return { ...prev, deck: newDeck, discard, drawnCard, drawnFrom: 'deck', turnStep: 'held', message: `You drew ${drawnCard.value}${drawnCard.suit} — swap it, or discard` };
    });
  };

  // ── TAKE FROM DISCARD ─────────────────────────────────────────────────
  const handleTakeDiscard = () => {
    setGs(prev => {
      if (prev.phase !== 'playing' || prev.currentPlayer !== 0 || prev.turnStep !== 'draw' || !prev.discard.length) return prev;
      const discard = [...prev.discard];
      const drawnCard = discard.pop();
      return { ...prev, discard, drawnCard, drawnFrom: 'discard', turnStep: 'held', message: `You took ${drawnCard.value}${drawnCard.suit} — swap it with one of your cards` };
    });
  };

  // ── SWAP HELD CARD ────────────────────────────────────────────────────
  const handleSwapCard = (idx) => {
    setGs(prev => {
      if (prev.phase !== 'playing' || prev.currentPlayer !== 0 || prev.turnStep !== 'held') return prev;
      const humanCards = prev.humanCards.map((c, i) => i === idx ? { ...prev.drawnCard, faceUp: true } : c);
      const oldCard = prev.humanCards[idx];
      const discard = [...prev.discard, { ...oldCard, faceUp: true }];
      const next = concludeTurn({ ...prev, humanCards, discard }, 0);
      return addTurnMessage(next);
    });
  };

  // ── DISCARD HELD ──────────────────────────────────────────────────────
  const handleDiscardHeld = () => {
    setGs(prev => {
      if (prev.phase !== 'playing' || prev.currentPlayer !== 0 || prev.turnStep !== 'held' || prev.drawnFrom !== 'deck') return prev;
      const discard = [...prev.discard, { ...prev.drawnCard, faceUp: true }];
      // Discarding always ends the turn — no optional flip
      const next = concludeTurn({ ...prev, discard, drawnCard: null, drawnFrom: null }, 0);
      return addTurnMessage(next);
    });
  };

  // ── AI TURN ───────────────────────────────────────────────────────────
  const executeAITurn = useCallback(() => {
    setGs(prev => {
      if (prev.phase !== 'playing' || prev.currentPlayer === 0) return prev;
      const aiIdx = prev.currentPlayer - 1;

      const { deck: rawDeck, discard: rawDiscard } = reshuffleIfNeeded(prev.deck, prev.discard);
      let deck = [...rawDeck];
      let discard = [...rawDiscard];
      let aiHands = prev.aiHands.map(h => h.map(c => ({ ...c })));

      const move = computeAIMove(aiHands[aiIdx], discard, deck, prev.difficulty);

      if (move.action === 'takeDiscard') {
        const taken = discard.pop();
        const old = aiHands[aiIdx][move.swapIdx];
        aiHands[aiIdx][move.swapIdx] = { ...taken, faceUp: true };
        discard.push({ ...old, faceUp: true });
      } else if (move.action === 'drawSwap') {
        const drawn = deck.pop();
        const old = aiHands[aiIdx][move.swapIdx];
        aiHands[aiIdx][move.swapIdx] = { ...drawn, faceUp: true };
        discard.push({ ...old, faceUp: true });
      } else {
        const drawn = deck.pop();
        discard.push({ ...drawn, faceUp: true });
        if (move.flipIdx >= 0) {
          aiHands[aiIdx][move.flipIdx] = { ...aiHands[aiIdx][move.flipIdx], faceUp: true };
        }
      }

      const next = concludeTurn({ ...prev, aiHands, discard, deck }, prev.currentPlayer);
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

  // Short haptic pulse when it becomes the human player's turn
  useEffect(() => {
    if (gs?.phase === 'playing' && gs?.currentPlayer === 0) {
      navigator.vibrate?.(60);
    }
  }, [gs?.currentPlayer, gs?.phase]);

  // Flip all cards, wait 1.5s, then show the round-end modal
  useEffect(() => {
    if (gs?.phase !== 'roundReveal') return;
    const t = setTimeout(() => {
      setGs(prev => prev?.phase === 'roundReveal' ? { ...prev, phase: 'roundEnd' } : prev);
    }, 1500);
    return () => clearTimeout(t);
  }, [gs?.phase]);

  // ── NEXT ROUND ────────────────────────────────────────────────────────
  const handleNextRound = () => {
    setGs(prev => {
      const humanScores = [...prev.humanScores, prev.roundScoreHuman];
      const aiScores = prev.aiScores.map((arr, i) => [...arr, prev.roundScoreAIs[i]]);

      if (prev.round >= prev.totalRounds) {
        return { ...prev, humanScores, aiScores, phase: 'gameOver', message: 'Game over!' };
      }

      const nextRound = initRound(prev.numAI, prev.difficulty);
      const nextStart = ((prev.startingPlayer ?? 0) + 1) % (prev.numAI + 1);
      return {
        ...nextRound,
        phase: 'setup', turnStep: 'draw',
        drawnCard: null, drawnFrom: null,
        currentPlayer: 0, startingPlayer: nextStart, setupFlipsLeft: 2,
        lastRound: false, lastRoundInitiator: -1, finalTurnsLeft: 0,
        humanScores, aiScores,
        roundScoreHuman: 0, roundScoreAIs: Array(prev.numAI).fill(0),
        round: prev.round + 1,
        totalRounds: prev.totalRounds,
        numAI: prev.numAI,
        difficulty: prev.difficulty,
        message: 'Tap 2 of your cards to peek at them',
      };
    });
  };

  // ── SETUP SCREEN ──────────────────────────────────────────────────────
  if (!gs) return <SetupScreen onStart={handleStart} onBack={() => navigate('/home')} />;

  // ── DERIVED ───────────────────────────────────────────────────────────
  const humanTotal = gs.humanScores.reduce((s, x) => s + x, 0);
  const aiTotals = gs.aiScores.map(arr => arr.reduce((s, x) => s + x, 0));
  const discardTop = gs.discard[gs.discard.length - 1];
  const isHumanTurn = gs.phase === 'playing' && gs.currentPlayer === 0;

  const humanSelectableIndices = (() => {
    if (gs.phase === 'setup' && gs.setupFlipsLeft > 0)
      return gs.humanCards.map((c, i) => (!c.faceUp ? i : -1)).filter(i => i >= 0);
    if (isHumanTurn && gs.turnStep === 'held') return [0, 1, 2, 3, 4, 5];
    return [];
  })();

  const deckClickable = isHumanTurn && gs.turnStep === 'draw' && gs.deck.length > 0;
  const discardClickable = isHumanTurn && gs.turnStep === 'draw' && gs.discard.length > 0;

  const handleGridClick = (idx) => {
    if (gs.phase === 'setup') return handleSetupFlip(idx);
    if (isHumanTurn && gs.turnStep === 'held') return handleSwapCard(idx);
  };

  const allScoresThisRound = [gs.roundScoreHuman, ...gs.roundScoreAIs];
  const bestThisRound = gs.phase === 'roundEnd' ? Math.min(...allScoresThisRound) : null;
  const allTotals = [humanTotal, ...aiTotals];
  const bestTotal = gs.phase === 'gameOver' ? Math.min(...allTotals) : null;

  // Standings — sorted so 1st place is first (lowest score wins in Golf)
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

  // ── RENDER ────────────────────────────────────────────────────────────
  // 2+ opponents: use small cards so all seats fit in the scrollable row
  const gridSizeClass = gs.numAI >= 2 ? 'golf-grid-sm' : '';
  const zoneClass = 'golf-ai-zone';

  return (
    <div className="golf-game-screen">

      {/* ── HEADER ── */}
      <div className="golf-header">
        <button className="golf-back-btn" onClick={() => setShowQuitModal(true)}>&#8592;</button>
        <h2>Golf vs AI</h2>
        <span style={{ marginLeft: 'auto', fontSize: '0.78rem', color: 'rgba(255,255,255,0.45)' }}>
          Hole {gs.round}/{gs.totalRounds}
        </span>
      </div>

      <div className="golf-table-body">

        {/* ── SCORE STRIP ── */}
        <div className="golf-table-scoreline">
          <span>You: <strong>{humanTotal}</strong></span>
          {aiTotals.map((t, i) => (
            <span key={i}>AI {i + 1}: <strong>{t}</strong></span>
          ))}
        </div>

        {/* ── AI ZONE (top — rotated to face the player) ── */}
        <div className={zoneClass}>
          {gs.aiHands.map((hand, i) => {
            const isThinking = gs.currentPlayer === i + 1;
            return (
              <div key={i} className={`golf-ai-seat${isThinking ? ' active-seat' : ''}`}>
                <div className="golf-ai-seat-label">
                  AI {i + 1}
                  {isThinking && <span className="golf-thinking-dot" />}
                  <span style={{ color: '#4fd1c5' }}>{liveHandScore(hand)}pt</span>
                </div>
                <CardGrid cards={hand} sizeClass={gridSizeClass} />
              </div>
            );
          })}
        </div>

        {/* ── CENTER FELT ── */}
        <div className="golf-felt">

          {/* Deck + discard side by side */}
          <div className="golf-felt-piles">
            <div className="golf-felt-pile">
              <div
                className={`golf-card face-down${deckClickable ? ' selectable' : ''}`}
                onClick={deckClickable ? handleDrawDeck : undefined}
              />
              <span className="golf-felt-pile-label">Deck ({gs.deck.length})</span>
            </div>

            {/* Hide discard pile while holding a card — cleaner focus */}
            {!(isHumanTurn && gs.turnStep === 'held') && (
              <div className="golf-felt-pile">
                {discardTop ? (
                  <PlayingCard
                    key={`d-${discardTop.value}${discardTop.suit}`}
                    card={{ ...discardTop, faceUp: true }}
                    selectable={discardClickable}
                    onClick={handleTakeDiscard}
                  />
                ) : (
                  <div className="golf-card" style={{ background: 'rgba(255,255,255,0.04)', border: '2px dashed rgba(255,255,255,0.15)' }} />
                )}
                <span className="golf-felt-pile-label">Discard</span>
              </div>
            )}

            {/* Held card sits right next to the piles */}
            {gs.drawnCard && (
              <div className="golf-felt-pile">
                <PlayingCard card={{ ...gs.drawnCard, faceUp: true }} />
                <span className="golf-felt-pile-label">In Hand</span>
              </div>
            )}
          </div>

          {/* Action buttons */}
          <div className="golf-felt-actions">
            {gs.drawnCard && gs.drawnFrom === 'deck' && (
              <button className="golf-btn danger" onClick={handleDiscardHeld}>
                Discard It
              </button>
            )}
          </div>

          {/* Status message */}
          <div className={`golf-felt-msg${gs.currentPlayer > 0 ? ' ai-turn' : ''}`}>
            {gs.message}
          </div>
        </div>

        {/* ── YOUR HAND (bottom) ── */}
        <div className={`golf-you-zone${isHumanTurn ? ' your-turn-glow' : ''}`}>
          <div className="golf-you-label">
            You
            {isHumanTurn && gs.phase === 'playing' && (
              <span className="golf-your-turn-badge">Your turn</span>
            )}
            <span style={{ color: '#4fd1c5' }}>{liveHandScore(gs.humanCards)}pt</span>
          </div>
          <CardGrid
            cards={gs.humanCards}
            selectableIndices={humanSelectableIndices}
            onCardClick={handleGridClick}
          />
        </div>

      </div>{/* end table-body */}

      {/* ── ROUND END MODAL ── */}
      {gs.phase === 'roundEnd' && (
        <div className="golf-modal-overlay">
          <div className="golf-modal">
            <h3>Hole {gs.round} Complete</h3>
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
              {gs.round >= gs.totalRounds ? 'See Final Results' : `Start Hole ${gs.round + 1}`}
            </button>
          </div>
        </div>
      )}

      {/* ── QUIT CONFIRM MODAL ── */}
      {showQuitModal && (
        <div className="golf-modal-overlay">
          <div className="golf-modal">
            <h3>Quit Game?</h3>
            <p style={{ color: 'rgba(255,255,255,0.65)', fontSize: '0.95rem', margin: '0 0 20px', lineHeight: 1.5 }}>
              Your progress will be lost.
            </p>
            <button className="golf-modal-btn" onClick={() => navigate('/home')}>
              Yes, Quit
            </button>
            <button
              className="golf-btn"
              style={{ width: '100%', marginTop: 10 }}
              onClick={() => setShowQuitModal(false)}
            >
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
                <span>Hole</span>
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
