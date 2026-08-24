import { useState, useRef, useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { playGoingOutSound, playRoundStartSound, playRoundEndSound, playWinSound, playCardDrawSound, playCardPlaceSound, playOtherTurnSound } from '../../../utils/sound';
import './css/Golf.css';
import { auth } from '../../../firebase';
import { setActiveGame, clearActiveGame } from '../../../utils/social/friends';
import { recordGameResult, AI_WIN_COINS } from '../../../utils/winStreak';
import { fetchEquipped } from '../../../utils/economy/shop';
import PlayingCard from '../../../components/PlayingCard';
import RulesButton from '../../../components/RulesButton';
import { GolfRules } from './GolfHowToPlay';
import CardGrid from '../../../components/CardGrid';
import { DeckPile, DiscardPile } from '../../../components/FeltPiles';
import PlayerStandingsList from '../../../components/PlayerStandingsList';
import ConfirmModal from '../../../components/ConfirmModal';
import PlayerAvatar from '../../../components/PlayerAvatar';
import { aiAvatarEmoji } from '../../../utils/aiAvatars';
import { useMyPhotoURL } from '../../../hooks/useMyPhotoURL';
import { useAITurnTimer } from '../../../hooks/useAITurnTimer';
import { useActiveSeatScroll } from '../../../hooks/useActiveSeatScroll';
import { useTurnAlert } from '../../../hooks/useTurnAlert';
import { useWinConfetti } from '../../../hooks/useWinConfetti';
import { useRoundRevealTransition } from '../../../hooks/useRoundRevealTransition';
import GolfSetupScreen from './GolfSetupScreen';
import DrawRevealOverlay from '../../../components/game/DrawRevealOverlay';
import {
  initRound,
  computeAIMove,
  reshuffleIfNeeded,
  liveHandScore,
  nextPlayer,
  endRound,
  concludeTurn,
  buildGameState,
} from './utils/gameLogic';

const DRAW_REVEAL_MS = 1400;

// ── MAIN GAME ──────────────────────────────────────────────────────────────────

export default function GolfAIGame() {
  // Friends see "Playing Golf (vs AI)" while this screen is open
  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    setActiveGame(uid, { game: 'golf', status: 'playing', vsAI: true });
    return () => { clearActiveGame(uid); };
  }, []);

  const navigate = useNavigate();
  const [config, setConfig] = useState(null); // null = on setup screen
  const [gs, setGs] = useState(null);
  const [showQuitModal, setShowQuitModal] = useState(false);
  const [alertBanner, setAlertBanner] = useState(null); // { msg, id }
  const [revealCard, setRevealCard] = useState(null); // { card, source: 'deck' | 'discard' }
  const [myPhotoURL] = useMyPhotoURL(auth.currentUser?.uid);
  const [cardBack, setCardBack] = useState(undefined);
  useEffect(() => { fetchEquipped(auth.currentUser?.uid).then(eq => setCardBack(eq.cardBack || undefined)); }, []);
  const activeSeatRef = useRef(null);
  const prevLastRoundRef = useRef(false);
  const prevRoundRef = useRef(null);
  const revealTimeoutRef = useRef(null);

  // ── ALERT BANNER AUTO-DISMISS ─────────────────────────────────────────────
  useEffect(() => {
    if (!alertBanner) return;
    const t = setTimeout(() => setAlertBanner(null), 2800);
    return () => clearTimeout(t);
  }, [alertBanner?.id]);

  // ── DRAW-CARD REVEAL ──────────────────────────────────────────────────────
  useEffect(() => () => clearTimeout(revealTimeoutRef.current), []);
  const showDrawReveal = (card, source) => {
    clearTimeout(revealTimeoutRef.current);
    setRevealCard({ card, source });
    revealTimeoutRef.current = setTimeout(() => setRevealCard(null), DRAW_REVEAL_MS);
  };

  // ── "PLAYER KNOCKED" NOTIFICATION ─────────────────────────────────────────
  useEffect(() => {
    if (!gs) return;
    if (gs.lastRound && !prevLastRoundRef.current) {
      const knocker = gs.lastRoundInitiator;
      const label = knocker === 0 ? 'You' : `AI ${knocker}`;
      setAlertBanner({ msg: `${label} knocked!\nFinal turn for everyone`, id: Date.now() });
      playGoingOutSound();
    }
    prevLastRoundRef.current = !!gs?.lastRound;
  }, [gs?.lastRound, gs?.lastRoundInitiator]);

  // ── ROUND TRANSITION SOUNDS ────────────────────────────────────────────────
  useEffect(() => {
    if (!gs?.round) return;
    if (prevRoundRef.current !== null && gs.round !== prevRoundRef.current) {
      playRoundStartSound();
      if (gs.round === gs.totalRounds && gs.totalRounds > 1) {
        setAlertBanner({ msg: 'Final Hole!\nMake it count', id: Date.now() });
      }
    }
    prevRoundRef.current = gs.round;
  }, [gs?.round, gs?.totalRounds]);

  useEffect(() => {
    if (gs?.phase === 'roundEnd') playRoundEndSound();
  }, [gs?.phase]);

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
      showDrawReveal(drawnCard, 'deck');
      playCardDrawSound();
      return { ...prev, deck: newDeck, discard, drawnCard, drawnFrom: 'deck', turnStep: 'held', message: `You drew ${drawnCard.value}${drawnCard.suit} — swap it, or discard` };
    });
  };

  // ── TAKE FROM DISCARD ─────────────────────────────────────────────────
  const handleTakeDiscard = () => {
    setGs(prev => {
      if (prev.phase !== 'playing' || prev.currentPlayer !== 0 || prev.turnStep !== 'draw' || !prev.discard.length) return prev;
      const discard = [...prev.discard];
      const drawnCard = discard.pop();
      showDrawReveal(drawnCard, 'discard');
      playCardDrawSound();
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
      playCardPlaceSound();
      const next = concludeTurn({ ...prev, humanCards, discard }, 0);
      return addTurnMessage(next);
    });
  };

  // ── DISCARD HELD ──────────────────────────────────────────────────────
  const handleDiscardHeld = () => {
    setGs(prev => {
      if (prev.phase !== 'playing' || prev.currentPlayer !== 0 || prev.turnStep !== 'held' || prev.drawnFrom !== 'deck') return prev;
      const discard = [...prev.discard, { ...prev.drawnCard, faceUp: true }];
      playCardPlaceSound();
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

  useAITurnTimer(
    gs?.phase === 'playing' && gs?.currentPlayer > 0,
    executeAITurn,
    [gs?.currentPlayer, gs?.round],
  );

  // Short haptic pulse when it becomes the human player's turn
  useTurnAlert(gs?.phase === 'playing' && gs?.currentPlayer === 0);

  // Soft chime when a different (AI) player's turn begins
  const prevCurrentPlayerRef = useRef(null);
  useEffect(() => {
    if (!gs || gs.phase !== 'playing') return;
    if (prevCurrentPlayerRef.current !== null && gs.currentPlayer !== prevCurrentPlayerRef.current && gs.currentPlayer !== 0) {
      playOtherTurnSound();
    }
    prevCurrentPlayerRef.current = gs.currentPlayer;
  }, [gs?.currentPlayer, gs?.phase]);

  // Confetti when the human wins (must run unconditionally — before the setup-screen early return)
  {
    const humanTotalForWin = gs?.humanScores?.reduce((s, x) => s + x, 0) ?? 0;
    const aiTotalsForWin = (gs?.aiScores ?? []).map(arr => arr.reduce((s, x) => s + x, 0));
    useWinConfetti(!!gs && gs.phase === 'gameOver' && humanTotalForWin === Math.min(humanTotalForWin, ...aiTotalsForWin));
  }

  const recordedResultRef = useRef(false);
  useEffect(() => {
    if (!gs || gs.phase !== 'gameOver') { recordedResultRef.current = false; return; }
    if (recordedResultRef.current) return;
    recordedResultRef.current = true;
    const uid = auth.currentUser?.uid;
    const hTotal = gs.humanScores.reduce((s, x) => s + x, 0);
    const aiMin = gs.aiScores.reduce((min, arr) => Math.min(min, arr.reduce((s, x) => s + x, 0)), Infinity);
    const won = hTotal <= aiMin;
    if (won) playWinSound();
    if (uid) recordGameResult(uid, won, 'golf', won ? AI_WIN_COINS : 0);
  }, [gs?.phase]);

  // Scroll the active opponent's seat into the center of the AI zone so the
  // user can always see whose turn it is without having to scroll manually.
  useActiveSeatScroll(activeSeatRef, gs?.phase === 'playing' && gs?.currentPlayer > 0, [gs?.currentPlayer]);

  // Flip all cards, wait 1.5s, then show the round-end modal
  useRoundRevealTransition(
    gs?.phase === 'roundReveal',
    () => setGs(prev => prev?.phase === 'roundReveal' ? { ...prev, phase: 'roundEnd' } : prev),
  );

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
  if (!gs) return <GolfSetupScreen onStart={handleStart} onBack={() => navigate('/home')} />;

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

  // Standings data for PlayerStandingsList — lowest score wins in Golf
  const roundScoreEntries = gs.phase === 'roundEnd' ? [
    { key: 'human', name: 'You', photoURL: myPhotoURL, value: gs.roundScoreHuman },
    ...gs.roundScoreAIs.map((s, i) => ({ key: `ai${i}`, name: `AI ${i + 1}`, photoURL: null, value: s })),
  ] : [];
  const runningTotalEntries = gs.phase === 'roundEnd' ? [
    { key: 'human', name: 'You', photoURL: myPhotoURL, value: humanTotal + gs.roundScoreHuman },
    ...gs.roundScoreAIs.map((s, i) => ({ key: `ai${i}`, name: `AI ${i + 1}`, photoURL: null, value: aiTotals[i] + s })),
  ] : [];
  const finalStandingEntries = gs.phase === 'gameOver' ? [
    { key: 'human', name: 'You', photoURL: myPhotoURL, value: humanTotal },
    ...aiTotals.map((t, i) => ({ key: `ai${i}`, name: `AI ${i + 1}`, photoURL: null, value: t })),
  ] : [];

  // ── RENDER ────────────────────────────────────────────────────────────
  // 2+ opponents: small cards so all seats fit in the scrollable row.
  // Exactly 1 opponent: medium — the full-size grid makes that lone seat
  // tall enough to overlap/clip against the felt area below it.
  const gridSizeClass = gs.numAI >= 2 ? 'golf-grid-sm' : gs.numAI === 1 ? 'golf-grid-md' : '';
  const zoneClass = 'golf-ai-zone';

  return (
    <div className="golf-game-screen">

      {alertBanner && (
        <div className="golf-alert-banner">
          {alertBanner.msg.split('\n').map((line, i) => <div key={i}>{line}</div>)}
        </div>
      )}

      {/* ── HEADER ── */}
      <div className="golf-header">
        <button className="golf-back-btn" onClick={() => setShowQuitModal(true)}>&#8592;</button>
        <h2>Golf vs AI</h2>
        <span style={{ marginLeft: 'auto', fontSize: '0.78rem', color: 'rgba(255,255,255,0.45)' }}>
          Hole {gs.round}/{gs.totalRounds}
        </span>
        <span style={{ marginLeft: 10 }}>
          <RulesButton title="How to Play Golf"><GolfRules /></RulesButton>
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
              <div
                key={i}
                ref={isThinking ? activeSeatRef : null}
                className={`golf-ai-seat${isThinking ? ' active-seat' : ''}`}
              >
                <div className="golf-ai-seat-label">
                  <PlayerAvatar name={`AI ${i + 1}`} emoji={aiAvatarEmoji(`ai_${i}`)} className="golf-seat-avatar" />
                  AI {i + 1}
                  {isThinking && <span className="golf-thinking-dot" />}
                  <span style={{ color: 'var(--gold)' }}>{liveHandScore(hand)}pt</span>
                </div>
                <CardGrid cards={hand} sizeClass={gridSizeClass} cardBack={cardBack} />
              </div>
            );
          })}
        </div>

        {/* ── CENTER FELT ── */}
        <div className="golf-felt">

          {/* Deck + discard side by side */}
          <div className="golf-felt-piles">
            <DeckPile
              count={gs.deck.length}
              clickable={deckClickable}
              onClick={handleDrawDeck}
              overlay={revealCard?.source === 'deck' ? <DrawRevealOverlay card={revealCard.card} /> : null}
              cardBack={cardBack}
            />

            {/* Hide discard pile while holding a card — cleaner focus */}
            {!(isHumanTurn && gs.turnStep === 'held') && (
              <DiscardPile
                topCard={discardTop}
                clickable={discardClickable}
                onClick={handleTakeDiscard}
                overlay={revealCard?.source === 'discard' ? <DrawRevealOverlay card={revealCard.card} /> : null}
              />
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
            <PlayerAvatar name="You" photoURL={myPhotoURL} className="golf-seat-avatar" />
            You
            {isHumanTurn && gs.phase === 'playing' && (
              <span className="golf-your-turn-badge">Your turn</span>
            )}
            <span style={{ color: 'var(--gold)' }}>{liveHandScore(gs.humanCards)}pt</span>
          </div>
          <CardGrid
            cards={gs.humanCards}
            selectableIndices={humanSelectableIndices}
            onCardClick={handleGridClick}
            cardBack={cardBack}
          />
        </div>

      </div>{/* end table-body */}

      {/* ── ROUND END MODAL ── */}
      {gs.phase === 'roundEnd' && (
        <div className="golf-modal-overlay">
          <div className="golf-modal">
            <h3>Hole {gs.round} Complete</h3>
            <PlayerStandingsList players={roundScoreEntries} highlightBest />
            {gs.curtRule && (
              <div className="golf-curt-rule-note">
                Curt Rule: {gs.curtRule.player === 0 ? 'You were' : `AI ${gs.curtRule.player} was`} beaten by{' '}
                {gs.curtRule.count} player{gs.curtRule.count > 1 ? 's' : ''} (+{gs.curtRule.penalty})
              </div>
            )}
            <div style={{ height: 1, background: 'rgba(255,255,255,0.1)', margin: '10px 0' }} />
            <div className="golf-score-row bold"><span>Running Total</span></div>
            <PlayerStandingsList players={runningTotalEntries} />
            <button className="golf-modal-btn" onClick={handleNextRound}>
              {gs.round >= gs.totalRounds ? 'See Final Results' : `Start Hole ${gs.round + 1}`}
            </button>
          </div>
        </div>
      )}

      {/* ── QUIT CONFIRM MODAL ── */}
      {showQuitModal && (
        <ConfirmModal
          title="Quit Game?"
          message="Your progress will be lost."
          actions={[
            { label: 'Yes, Quit', className: 'golf-modal-btn', onClick: () => navigate('/home') },
            { label: 'Keep Playing', className: 'golf-btn', onClick: () => setShowQuitModal(false) },
          ]}
        />
      )}

      {/* ── GAME OVER MODAL ── */}
      {gs.phase === 'gameOver' && (
        <div className="golf-modal-overlay">
          <div className="golf-modal">
            <h3>Game Over!</h3>
            <div className="golf-section-label">Final Standings</div>
            <div style={{ marginBottom: 16 }}>
              <PlayerStandingsList players={finalStandingEntries} showRank highlightBest />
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
            {humanTotal === bestTotal && (
              <div className="golf-coins-earned">
                🪙 You won <strong>+{AI_WIN_COINS} coins</strong> for the victory!
              </div>
            )}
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
