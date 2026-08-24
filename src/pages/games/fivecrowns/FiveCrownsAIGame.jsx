import { useState, useRef, useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../../../firebase';
import { setActiveGame, clearActiveGame } from '../../../utils/social/friends';
import { recordGameResult, AI_WIN_COINS } from '../../../utils/winStreak';
import { fetchEquipped } from '../../../utils/economy/shop';
import { DeckPile, DiscardPile } from '../../../components/FeltPiles';
import PlayerStandingsList from '../../../components/PlayerStandingsList';
import ConfirmModal from '../../../components/ConfirmModal';
import RulesButton from '../../../components/RulesButton';
import { FiveCrownsRules } from './FiveCrownsHowToPlay';
import PlayerAvatar from '../../../components/PlayerAvatar';
import { aiAvatarEmoji } from '../../../utils/aiAvatars';
import { useMyPhotoURL } from '../../../hooks/useMyPhotoURL';
import { useAITurnTimer } from '../../../hooks/useAITurnTimer';
import { useActiveSeatScroll } from '../../../hooks/useActiveSeatScroll';
import { useTurnAlert } from '../../../hooks/useTurnAlert';
import { useWinConfetti } from '../../../hooks/useWinConfetti';
import { useRoundRevealTransition } from '../../../hooks/useRoundRevealTransition';
import {
  initFCRound, computeFCAIMove, reshuffleIfNeeded,
  fcHandScore, canGoOut, canGoOutByDiscarding, wildRank, handSize, CLASSIC_ROUNDS,
  nextPlayer, revealPlayer, endRound, concludeTurn, buildGameState,
} from './utils/gameLogic';
import { playGoingOutSound, playWinSound, playRoundStartSound, playRoundEndSound, playCardDrawSound, playCardPlaceSound, playOtherTurnSound } from '../../../utils/sound';
import '../golf/css/Golf.css';
import './css/FiveCrowns.css';
import FiveCrownsSetupScreen from './FiveCrownsSetupScreen';
import HandRow from '../../../components/game/HandRow';
import DrawRevealOverlay from '../../../components/game/DrawRevealOverlay';

const DRAW_REVEAL_MS = 1400;

// ── MAIN GAME ──────────────────────────────────────────────────────────────────

export default function FiveCrownsAIGame() {
  // Friends see "Playing Five Crowns (vs AI)" while this screen is open
  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    setActiveGame(uid, { game: 'fivecrowns', status: 'playing', vsAI: true });
    return () => { clearActiveGame(uid); };
  }, []);

  const navigate = useNavigate();
  const [config, setConfig] = useState(null);
  const [gs, setGs] = useState(null);
  const [showQuitModal, setShowQuitModal] = useState(false);
  const [toast, setToast] = useState(null); // { msg, id }
  const [alertBanner, setAlertBanner] = useState(null); // { msg, id }
  const [revealCard, setRevealCard] = useState(null); // { card, source: 'deck' | 'discard' }
  const [myPhotoURL] = useMyPhotoURL(auth.currentUser?.uid);
  const [expandedOpponent, setExpandedOpponent] = useState(null);
  const [cardBack, setCardBack] = useState(undefined);
  useEffect(() => { fetchEquipped(auth.currentUser?.uid).then(eq => setCardBack(eq.cardBack || undefined)); }, []);
  const activeSeatRef = useRef(null);
  const prevLastRoundRef = useRef(false);
  const revealTimeoutRef = useRef(null);
  const opponentZoneRef = useRef(null);

  // ── COLLAPSE EXPANDED OPPONENT HAND ON OUTSIDE CLICK ──────────────────────
  useEffect(() => {
    if (expandedOpponent === null) return;
    const onPointerDown = (e) => {
      if (!opponentZoneRef.current?.contains(e.target)) setExpandedOpponent(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [expandedOpponent]);

  // ── TOAST AUTO-DISMISS ────────────────────────────────────────────────────
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast?.id]);

  // Alert banner auto-dismiss (shorter display time — it's prominent)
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

  // ── "PLAYER WENT OUT" NOTIFICATION ────────────────────────────────────────
  useEffect(() => {
    if (!gs) return;
    if (gs.lastRound && !prevLastRoundRef.current) {
      const goneOut = gs.lastRoundInitiator;
      const label = goneOut === 0 ? 'You' : `AI ${goneOut}`;
      setAlertBanner({ msg: `${label} went out!\nFinal turn for everyone`, id: Date.now() });
      playGoingOutSound();
    }
    prevLastRoundRef.current = !!gs?.lastRound;
  }, [gs?.lastRound, gs?.lastRoundInitiator]);

  // ── ROUND TRANSITION SOUNDS ────────────────────────────────────────────────
  const prevRoundRef = useRef(null);
  useEffect(() => {
    if (!gs?.round) return;
    if (prevRoundRef.current !== null && gs.round !== prevRoundRef.current) {
      playRoundStartSound();
      const roundSequence = gs.roundSequence || CLASSIC_ROUNDS;
      const roundIndex = gs.roundIndex ?? (gs.round - 1);
      if (roundIndex === roundSequence.length - 1 && roundSequence.length > 1) {
        setAlertBanner({ msg: 'Final Round!\nMake it count', id: Date.now() });
      }
    }
    prevRoundRef.current = gs.round;
  }, [gs?.round, gs?.roundIndex, gs?.roundSequence]);

  useEffect(() => {
    if (gs?.phase === 'roundEnd') playRoundEndSound();
  }, [gs?.phase]);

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
      showDrawReveal(drawn, 'deck');
      playCardDrawSound();
      const humanCards = [...prev.humanCards, { ...drawn, faceUp: true, justDrawn: true }];
      const suffix = prev.lastRound && prev.lastRoundInitiator !== 0 ? ' (Final turn!)' : '';
      return {
        ...prev, deck: newDeck, discard, humanCards,
        turnStep: 'discard',
        message: `You drew ${drawn.value}${drawn.suit} — double-tap a card to discard${suffix}`,
      };
    });
  };

  // ── TAKE FROM DISCARD ─────────────────────────────────────────────────────
  const handleTakeDiscard = () => {
    setGs(prev => {
      if (prev.phase !== 'playing' || prev.currentPlayer !== 0 || prev.turnStep !== 'draw' || !prev.discard.length) return prev;
      const discard = [...prev.discard];
      const taken = discard.pop();
      showDrawReveal(taken, 'discard');
      playCardDrawSound();
      const humanCards = [...prev.humanCards, { ...taken, faceUp: true, justDrawn: true }];
      const suffix = prev.lastRound && prev.lastRoundInitiator !== 0 ? ' (Final turn!)' : '';
      return {
        ...prev, discard, humanCards,
        turnStep: 'discard',
        message: `You took ${taken.value}${taken.suit} — double-tap a card to discard${suffix}`,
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
      playCardPlaceSound();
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

  useAITurnTimer(
    gs?.phase === 'playing' && gs?.currentPlayer > 0,
    executeAITurn,
    [gs?.currentPlayer, gs?.round],
  );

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

  // Confetti + win sound + stats when the human wins
  {
    const humanTotalForWin = gs?.humanScores?.reduce((s, x) => s + x, 0) ?? 0;
    const aiTotalsForWin = (gs?.aiScores ?? []).map(arr => arr.reduce((s, x) => s + x, 0));
    const didWin = !!gs && gs.phase === 'gameOver' && humanTotalForWin === Math.min(humanTotalForWin, ...aiTotalsForWin);
    useWinConfetti(didWin);
    const recordedResultRef = useRef(false); // eslint-disable-line react-hooks/rules-of-hooks
    useEffect(() => { // eslint-disable-line react-hooks/rules-of-hooks
      if (!gs || gs.phase !== 'gameOver') { recordedResultRef.current = false; return; }
      if (recordedResultRef.current) return;
      recordedResultRef.current = true;
      if (didWin) playWinSound();
      const uid = auth.currentUser?.uid;
      if (uid) recordGameResult(uid, didWin, 'fivecrowns', didWin ? AI_WIN_COINS : 0);
    }, [gs?.phase]); // eslint-disable-line react-hooks/exhaustive-deps
  }

  // Scroll the active opponent's seat into the center of the AI zone so the
  // user can always see whose turn it is without having to scroll manually.
  useActiveSeatScroll(activeSeatRef, gs?.phase === 'playing' && gs?.currentPlayer > 0, [gs?.currentPlayer]);

  // Pause on the final hand, then show the round-end modal
  useRoundRevealTransition(
    gs?.phase === 'roundReveal',
    () => setGs(prev => prev?.phase === 'roundReveal' ? { ...prev, phase: 'roundEnd' } : prev),
  );

  // ── NEXT ROUND ────────────────────────────────────────────────────────────
  const handleNextRound = () => {
    setGs(prev => {
      const humanScores = [...prev.humanScores, prev.roundScoreHuman];
      const aiScores = prev.aiScores.map((arr, i) => [...arr, prev.roundScoreAIs[i]]);

      const roundSequence = prev.roundSequence || CLASSIC_ROUNDS;
      const roundIndex = (prev.roundIndex ?? (prev.round - 1)) + 1;

      if (roundIndex >= roundSequence.length) {
        return { ...prev, humanScores, aiScores, phase: 'gameOver', message: 'Game over!' };
      }

      const nextR = roundSequence[roundIndex];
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
        roundIndex,
        roundSequence,
        gameMode: prev.gameMode,
        numAI: prev.numAI, difficulty: prev.difficulty, manualGrouping: prev.manualGrouping,
        message: nextStart === 0
          ? 'Your turn — draw from the deck or take the discard'
          : `AI ${nextStart}'s turn…`,
      };
    });
  };

  // ── SETUP SCREEN ──────────────────────────────────────────────────────────
  if (!gs) return <FiveCrownsSetupScreen onStart={handleStart} onBack={() => navigate('/home')} />;

  // ── DERIVED ───────────────────────────────────────────────────────────────
  const roundSequence = gs.roundSequence || CLASSIC_ROUNDS;
  const roundIndex = gs.roundIndex ?? (gs.round - 1);
  const totalRounds = roundSequence.length;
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

  // Standings data for PlayerStandingsList — lowest score wins in Five Crowns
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

  const opponentSizeClass = gs.numAI >= 2 ? 'fc-hand-sm' : '';
  // Opponent hands can grow to 11+ cards in late rounds; showing all of them
  // wraps to several rows and pushes the layout around. The "Xcd" / score
  // label already conveys the count, so cap what's actually rendered.
  const MAX_OPPONENT_CARDS = 5;

  const humanRevealed = gs.revealedPlayers?.[0];
  const humanRevealedScore = gs.revealedScores?.[0];

  return (
    <div className="golf-game-screen fc-scope">

      {toast && <div className="golf-toast">{toast.msg}</div>}
      {alertBanner && (
        <div className="golf-alert-banner" key={alertBanner.id}>
          {alertBanner.msg.split('\n').map((line, i) => (
            <div key={i} style={i > 0 ? { fontSize: '0.85rem', opacity: 0.8, marginTop: 4 } : undefined}>{line}</div>
          ))}
        </div>
      )}

      {/* ── HEADER ── */}
      <div className="golf-header">
        <button className="golf-back-btn" onClick={() => setShowQuitModal(true)}>&#8592;</button>
        <h2>Five Crowns</h2>
        <div style={{ marginLeft: 'auto', fontSize: '0.78rem', color: 'rgba(255,255,255,0.45)' }}>
          Round {roundIndex + 1}/{totalRounds}
        </div>
        <span style={{ marginLeft: 10 }}>
          <RulesButton title="How to Play Five Crowns"><FiveCrownsRules /></RulesButton>
        </span>
      </div>

      <div className="golf-table-body">

        {/* ── SCORE STRIP — running totals only, no live hand score ── */}
        <div className="golf-table-scoreline">
          <span>You: <strong style={{ color: 'var(--fc-accent-bright)' }}>{humanTotal}</strong></span>
          {aiTotals.map((t, i) => (
            <span key={i}>AI {i + 1}: <strong style={{ color: 'var(--fc-accent-bright)' }}>{t}</strong></span>
          ))}
        </div>

        {/* ── OPPONENT ZONE ── */}
        <div className="golf-ai-zone" ref={opponentZoneRef}>
          {gs.aiHands.map((hand, i) => {
            const isThinking = gs.currentPlayer === i + 1;
            const isRevealed = gs.revealedPlayers?.[i + 1];
            const revealedScore = gs.revealedScores?.[i + 1];
            const isExpanded = expandedOpponent === i;
            // Show actual cards only after revealed; otherwise face-down
            const fullHand = isRevealed ? hand : hand.map(c => ({ ...c, faceUp: false }));
            const displayHand = isExpanded ? fullHand : fullHand.slice(0, MAX_OPPONENT_CARDS);
            const hiddenCount = fullHand.length - displayHand.length;
            return (
              <div
                key={i}
                ref={isThinking ? activeSeatRef : null}
                className={`golf-ai-seat${isThinking ? ' active-seat' : ''}`}
                onClick={() => setExpandedOpponent(prev => (prev === i ? null : i))}
                style={{ cursor: 'pointer' }}
              >
                <div className="golf-ai-seat-label">
                  <PlayerAvatar name={`AI ${i + 1}`} emoji={aiAvatarEmoji(`ai_${i}`)} className="golf-seat-avatar" />
                  AI {i + 1}
                  {isThinking && <span className="golf-thinking-dot" />}
                  {isRevealed ? (
                    <span style={{ color: 'var(--fc-accent-bright)', fontSize: '0.75rem', fontWeight: 700 }}>
                      {revealedScore}pt
                    </span>
                  ) : (
                    <span style={{ fontSize: '0.7rem', color: 'rgba(255,255,255,0.3)' }}>
                      {handSize(gs.round)}cd
                    </span>
                  )}
                </div>
                <HandRow cards={displayHand} sizeClass={opponentSizeClass} onCardClick={() => {}} cardBack={cardBack} />
                {hiddenCount > 0 && (
                  <div style={{ fontSize: '0.7rem', color: 'rgba(255,255,255,0.3)', textAlign: 'center' }}>
                    +{hiddenCount} more
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* ── CENTER FELT ── */}
        <div className="golf-felt">
          <div className="fc-wild-info" style={{ marginBottom: 6 }}>
            <span className="fc-wild-highlight">{wr}s</span> are wild this round
          </div>
          <div className="golf-felt-piles">
            <DeckPile
              count={gs.deck.length}
              clickable={deckClickable}
              onClick={handleDrawDeck}
              overlay={revealCard?.source === 'deck' ? <DrawRevealOverlay card={revealCard.card} /> : null}
              cardBack={cardBack}
            />
            <DiscardPile
              topCard={discardTop}
              clickable={discardClickable}
              onClick={discardClickable ? handleTakeDiscard : undefined}
              overlay={revealCard?.source === 'discard' ? <DrawRevealOverlay card={revealCard.card} /> : null}
            />
          </div>

          <div className={`golf-felt-msg${gs.currentPlayer > 0 ? ' ai-turn' : ''}`}>
            {gs.message}
          </div>
        </div>

        {/* ── YOUR HAND ── */}
        <div className={`golf-you-zone${isHumanTurn ? ' your-turn-glow' : ''}`}>
          <div className="golf-you-label">
            <PlayerAvatar name="You" photoURL={myPhotoURL} className="golf-seat-avatar" />
            You
            {isHumanTurn && gs.turnStep === 'discard' && (
              <span className="golf-your-turn-badge">Double-tap a card to discard</span>
            )}
            {isHumanTurn && gs.turnStep === 'draw' && (
              <span className="golf-your-turn-badge">Your turn</span>
            )}
            {/* Show score only after you've gone out or finished your final turn */}
            {humanRevealed ? (
              <span style={{ color: 'var(--fc-accent-bright)', fontSize: '0.8rem', fontWeight: 700 }}>
                {humanRevealedScore}pt
              </span>
            ) : !gs?.manualGrouping ? (
              <span style={{ color: 'var(--ink-dim)', fontSize: '0.74rem', fontWeight: 600 }}>
                Sitting at: {fcHandScore(gs.humanCards, gs.round)}pt
              </span>
            ) : null}
          </div>
          {isHumanTurn && gs.turnStep === 'discard' && !gs?.manualGrouping
            && canGoOutByDiscarding(gs.humanCards, gs.round) && (
            <div style={{ color: 'var(--fc-accent-bright)', fontSize: '0.8rem', fontWeight: 700, textAlign: 'center', marginBottom: 6 }}>
              You can go out this turn! 🎉
            </div>
          )}
          <HandRow
            cards={gs.humanCards}
            selectableIndices={humanSelectableIndices}
            onCardClick={handleDiscardCard}
            sizeClass="fc-hand-lg"
            round={gs.round}
            manualGrouping={!!gs?.manualGrouping && !humanRevealed}
            cardBack={cardBack}
          />
        </div>

      </div>

      {/* ── ROUND END MODAL ── */}
      {gs.phase === 'roundEnd' && (
        <div className="golf-modal-overlay">
          <div className="golf-modal">
            <h3>Round {gs.round} Complete</h3>
            <div style={{ fontSize: '0.8rem', color: 'var(--fc-accent-bright)', textAlign: 'center', marginBottom: 12 }}>
              Wild was: {wr}s · {handSize(gs.round)} cards
            </div>
            <PlayerStandingsList players={roundScoreEntries} highlightBest />
            <div style={{ height: 1, background: 'rgba(255,255,255,0.1)', margin: '10px 0' }} />
            <div className="golf-score-row bold"><span>Running Total</span></div>
            <PlayerStandingsList players={runningTotalEntries} />
            <button className="golf-modal-btn" onClick={handleNextRound}>
              {roundIndex >= totalRounds - 1 ? 'See Final Results' : `Start Round ${roundIndex + 2}`}
            </button>
          </div>
        </div>
      )}

      {/* ── QUIT MODAL ── */}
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
