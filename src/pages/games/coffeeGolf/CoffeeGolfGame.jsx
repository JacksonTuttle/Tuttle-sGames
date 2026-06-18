import { useState, useRef, useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { playGoingOutSound, playRoundStartSound, playRoundEndSound, playWinSound, playCardDrawSound, playCardPlaceSound } from '../../../utils/sound';
import '../golf/css/Golf.css';
import './css/CoffeeGolf.css';
import { auth } from '../../../firebase';
import PlayingCard from '../../../components/PlayingCard';
import CardGrid from '../../../components/CardGrid';
import { DeckPile, DiscardPile } from '../../../components/FeltPiles';
import ConfirmModal from '../../../components/ConfirmModal';
import PlayerAvatar from '../../../components/PlayerAvatar';
import { useMyPhotoURL } from '../../../hooks/useMyPhotoURL';
import { useTurnAlert } from '../../../hooks/useTurnAlert';
import { useWinConfetti } from '../../../hooks/useWinConfetti';
import { useRoundRevealTransition } from '../../../hooks/useRoundRevealTransition';
import DrawRevealOverlay from '../../../components/game/DrawRevealOverlay';
import { reshuffleIfNeeded, liveHandScore } from '../golf/utils/gameLogic';
import {
  todayDateStr,
  initSeededRound,
  buildCoffeeGolfState,
  concludeTurnSolo,
  fetchTodayScore,
  submitDailyCoffeeGolfScore,
  listenDailyCoffeeGolfLeaderboard,
} from '../../../utils/coffeeGolf';

const DRAW_REVEAL_MS = 1400;
const TOTAL_HOLES = 6;

// ── LEADERBOARD ───────────────────────────────────────────────────────────────

function CoffeeGolfLeaderboard({ entries, myUid, myScore }) {
  if (!entries.length) {
    return <div className="cg-lb-empty">Leaderboard loading...</div>;
  }
  return (
    <div className="cg-leaderboard">
      <div className="golf-section-label">Today's Leaderboard</div>
      {entries.map((e, i) => (
        <div key={e.uid} className={`cg-lb-row${e.uid === myUid ? ' cg-lb-me' : ''}`}>
          <span className="cg-lb-rank">#{i + 1}</span>
          <PlayerAvatar name={e.name} photoURL={e.photoURL} className="golf-seat-avatar" />
          <span className="cg-lb-name">{e.name}</span>
          <span className="cg-lb-score">{e.totalScore}</span>
        </div>
      ))}
    </div>
  );
}

// ── ALREADY PLAYED SCREEN ─────────────────────────────────────────────────────

function AlreadyPlayedScreen({ score, leaderboard, myUid, onBack }) {
  return (
    <div className="golf-game-screen cg-scope">
      <div className="golf-header">
        <button className="golf-back-btn" onClick={onBack}>&#8592;</button>
        <h2>Coffee Golf</h2>
        <span className="cg-date-badge">{score.date}</span>
      </div>
      <div className="golf-table-body" style={{ padding: '0 16px 80px', overflowY: 'auto' }}>
        <div className="golf-modal" style={{ margin: '24px 0', position: 'relative' }}>
          <h3>You played today!</h3>
          <div className="golf-score-row" style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--cg-accent)' }}>
            <span>Total</span><span>{score.totalScore}</span>
          </div>
          <div style={{ height: 1, background: 'rgba(255,255,255,0.1)', margin: '10px 0' }} />
          <div className="golf-section-label">Hole by Hole</div>
          {score.holeScores.map((s, i) => (
            <div key={i} className="golf-score-row">
              <span>Hole {i + 1}</span><span>{s}</span>
            </div>
          ))}
          <div style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.4)', marginTop: 16, textAlign: 'center' }}>
            Come back tomorrow for a new course!
          </div>
        </div>
        <CoffeeGolfLeaderboard entries={leaderboard} myUid={myUid} />
      </div>
    </div>
  );
}

// ── MAIN GAME ──────────────────────────────────────────────────────────────────

export default function CoffeeGolfGame() {
  const navigate = useNavigate();
  const user = auth.currentUser;
  const [myPhotoURL] = useMyPhotoURL(user?.uid);

  // Boot: check if already played today
  const [checkLoading, setCheckLoading] = useState(true);
  const [todayScore, setTodayScore] = useState(null);
  const [leaderboard, setLeaderboard] = useState([]);
  const [submitted, setSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState(false);

  // Game state
  const [gs, setGs] = useState(null);
  const [showQuitModal, setShowQuitModal] = useState(false);
  const [alertBanner, setAlertBanner] = useState(null);
  const [revealCard, setRevealCard] = useState(null);
  const prevRoundRef = useRef(null);
  const prevLastRoundRef = useRef(false);
  const revealTimeoutRef = useRef(null);

  // ── CHECK IF PLAYED TODAY ─────────────────────────────────────────────────
  useEffect(() => {
    if (!user?.uid) return;
    fetchTodayScore(user.uid).then(score => {
      setTodayScore(score);
      setCheckLoading(false);
    });
  }, [user?.uid]);

  // ── INIT GAME ─────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!checkLoading && !todayScore) {
      setGs(buildCoffeeGolfState(todayDateStr()));
    }
  }, [checkLoading, todayScore]);

  // ── LEADERBOARD LISTENER ──────────────────────────────────────────────────
  useEffect(() => {
    if (!todayScore && !submitted) return;
    const dateStr = todayDateStr();
    return listenDailyCoffeeGolfLeaderboard(dateStr, setLeaderboard);
  }, [todayScore, submitted]);

  // ── SUBMIT SCORE ON GAME OVER ─────────────────────────────────────────────
  useEffect(() => {
    if (!gs || gs.phase !== 'gameOver' || submitted) return;
    const totalScore = gs.humanScores.reduce((s, x) => s + x, 0);
    submitDailyCoffeeGolfScore({
      uid: user.uid,
      name: user.displayName || 'Player',
      photoURL: myPhotoURL || user.photoURL || null,
      totalScore,
      holeScores: gs.humanScores,
    }).then(() => setSubmitted(true)).catch(() => setSubmitError(true));
  }, [gs?.phase]);

  // ── ALERT BANNER ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!alertBanner) return;
    const t = setTimeout(() => setAlertBanner(null), 2800);
    return () => clearTimeout(t);
  }, [alertBanner?.id]);

  // ── DRAW REVEAL ───────────────────────────────────────────────────────────
  useEffect(() => () => clearTimeout(revealTimeoutRef.current), []);
  const showDrawReveal = (card, source) => {
    clearTimeout(revealTimeoutRef.current);
    setRevealCard({ card, source });
    revealTimeoutRef.current = setTimeout(() => setRevealCard(null), DRAW_REVEAL_MS);
  };

  // ── ROUND TRANSITION SOUNDS ───────────────────────────────────────────────
  useEffect(() => {
    if (!gs?.round) return;
    if (prevRoundRef.current !== null && gs.round !== prevRoundRef.current) {
      playRoundStartSound();
      if (gs.round === TOTAL_HOLES) {
        setAlertBanner({ msg: 'Final Hole!\nMake it count', id: Date.now() });
      }
    }
    prevRoundRef.current = gs.round;
  }, [gs?.round]);

  useEffect(() => {
    if (gs?.phase === 'roundEnd') playRoundEndSound();
  }, [gs?.phase]);

  // ── SETUP FLIP ────────────────────────────────────────────────────────────
  const handleSetupFlip = (idx) => {
    setGs(prev => {
      if (prev.phase !== 'setup' || prev.humanCards[idx].faceUp || prev.setupFlipsLeft <= 0) return prev;
      const humanCards = prev.humanCards.map((c, i) => i === idx ? { ...c, faceUp: true } : c);
      const flipsLeft = prev.setupFlipsLeft - 1;
      if (flipsLeft === 0) {
        return { ...prev, humanCards, setupFlipsLeft: 0, phase: 'playing', currentPlayer: 0, turnStep: 'draw', message: 'Your turn — draw from the deck or take the discard' };
      }
      return { ...prev, humanCards, setupFlipsLeft: flipsLeft, message: 'Tap 1 more card to peek' };
    });
  };

  // ── DRAW FROM DECK ────────────────────────────────────────────────────────
  const handleDrawDeck = () => {
    setGs(prev => {
      if (prev.phase !== 'playing' || prev.turnStep !== 'draw') return prev;
      const { deck, discard } = reshuffleIfNeeded(prev.deck, prev.discard);
      const newDeck = [...deck];
      const drawnCard = newDeck.pop();
      showDrawReveal(drawnCard, 'deck');
      playCardDrawSound();
      return { ...prev, deck: newDeck, discard, drawnCard, drawnFrom: 'deck', turnStep: 'held', message: `You drew ${drawnCard.value}${drawnCard.suit} — swap it, or discard` };
    });
  };

  // ── TAKE FROM DISCARD ─────────────────────────────────────────────────────
  const handleTakeDiscard = () => {
    setGs(prev => {
      if (prev.phase !== 'playing' || prev.turnStep !== 'draw' || !prev.discard.length) return prev;
      const discard = [...prev.discard];
      const drawnCard = discard.pop();
      showDrawReveal(drawnCard, 'discard');
      playCardDrawSound();
      return { ...prev, discard, drawnCard, drawnFrom: 'discard', turnStep: 'held', message: `You took ${drawnCard.value}${drawnCard.suit} — swap it with one of your cards` };
    });
  };

  // ── SWAP HELD CARD ────────────────────────────────────────────────────────
  const handleSwapCard = (idx) => {
    setGs(prev => {
      if (prev.phase !== 'playing' || prev.turnStep !== 'held') return prev;
      const humanCards = prev.humanCards.map((c, i) => i === idx ? { ...prev.drawnCard, faceUp: true } : c);
      const oldCard = prev.humanCards[idx];
      const discard = [...prev.discard, { ...oldCard, faceUp: true }];
      playCardPlaceSound();
      const next = concludeTurnSolo({ ...prev, humanCards, discard });
      if (next.phase === 'roundReveal' || next.phase === 'playing') return next;
      return next;
    });
  };

  // ── DISCARD HELD ──────────────────────────────────────────────────────────
  const handleDiscardHeld = () => {
    setGs(prev => {
      if (prev.phase !== 'playing' || prev.turnStep !== 'held' || prev.drawnFrom !== 'deck') return prev;
      const discard = [...prev.discard, { ...prev.drawnCard, faceUp: true }];
      playCardPlaceSound();
      return concludeTurnSolo({ ...prev, discard, drawnCard: null, drawnFrom: null });
    });
  };

  // ── WIN CONFETTI (solo: always "win" since you beat yourself) ──────────────
  useWinConfetti(!!gs && gs.phase === 'gameOver');

  useEffect(() => {
    if (gs?.phase === 'gameOver') playWinSound();
  }, [gs?.phase]);

  // ── HAPTIC ON TURN ────────────────────────────────────────────────────────
  useTurnAlert(gs?.phase === 'playing' && gs?.currentPlayer === 0);

  // ── ROUND REVEAL → ROUND END ──────────────────────────────────────────────
  useRoundRevealTransition(
    gs?.phase === 'roundReveal',
    () => setGs(prev => prev?.phase === 'roundReveal' ? { ...prev, phase: 'roundEnd' } : prev),
  );

  // ── NEXT HOLE ─────────────────────────────────────────────────────────────
  const handleNextRound = () => {
    setGs(prev => {
      const humanScores = [...prev.humanScores, prev.roundScoreHuman];
      if (prev.round >= prev.totalRounds) {
        return { ...prev, humanScores, phase: 'gameOver', message: 'Game over!' };
      }
      const nextRound = initSeededRound(prev.dateStr, prev.round + 1);
      return {
        ...nextRound,
        aiHands: [],
        phase: 'setup', turnStep: 'draw',
        drawnCard: null, drawnFrom: null,
        currentPlayer: 0, setupFlipsLeft: 2,
        lastRound: false, lastRoundInitiator: -1, finalTurnsLeft: 0,
        humanScores,
        roundScoreHuman: 0,
        round: prev.round + 1,
        totalRounds: prev.totalRounds,
        numAI: 0,
        dateStr: prev.dateStr,
        message: 'Tap 2 of your cards to peek at them',
      };
    });
  };

  // ── LOADING / ALREADY PLAYED ──────────────────────────────────────────────
  if (checkLoading) {
    return (
      <div className="golf-game-screen cg-scope">
        <div className="golf-header">
          <button className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
          <h2>Coffee Golf</h2>
        </div>
        <div style={{ textAlign: 'center', padding: '60px 20px', color: 'rgba(255,255,255,0.5)' }}>
          Loading...
        </div>
      </div>
    );
  }

  if (todayScore) {
    return (
      <AlreadyPlayedScreen
        score={todayScore}
        leaderboard={leaderboard}
        myUid={user?.uid}
        onBack={() => navigate('/home')}
      />
    );
  }

  if (!gs) return null;

  // ── DERIVED ───────────────────────────────────────────────────────────────
  const humanTotal = gs.humanScores.reduce((s, x) => s + x, 0);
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

  // ── GAME OVER: show scoreboard + leaderboard ──────────────────────────────
  if (gs.phase === 'gameOver') {
    const total = gs.humanScores.reduce((s, x) => s + x, 0);
    return (
      <div className="golf-game-screen cg-scope">
        <div className="golf-header">
          <button className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
          <h2>Coffee Golf</h2>
          <span className="cg-date-badge">{gs.dateStr}</span>
        </div>
        <div className="golf-table-body" style={{ padding: '0 16px 80px', overflowY: 'auto' }}>
          <div className="golf-modal" style={{ margin: '24px 0', position: 'relative' }}>
            <h3>Course Complete!</h3>
            <div className="golf-score-row" style={{ fontSize: '2rem', fontWeight: 800, color: 'var(--cg-accent)' }}>
              <span>Total</span><span>{total}</span>
            </div>
            <div style={{ height: 1, background: 'rgba(255,255,255,0.1)', margin: '10px 0' }} />
            <div className="golf-section-label">Hole by Hole</div>
            {gs.humanScores.map((s, i) => (
              <div key={i} className="golf-score-row">
                <span>Hole {i + 1}</span><span>{s}</span>
              </div>
            ))}
            {submitError && (
              <div style={{ color: '#fc8181', fontSize: '0.8rem', marginTop: 8, textAlign: 'center' }}>
                Failed to save score. Check your connection.
              </div>
            )}
            {!submitted && !submitError && (
              <div style={{ color: 'rgba(255,255,255,0.4)', fontSize: '0.8rem', marginTop: 8, textAlign: 'center' }}>
                Saving...
              </div>
            )}
            {submitted && (
              <div style={{ color: '#68d391', fontSize: '0.8rem', marginTop: 8, textAlign: 'center' }}>
                Score saved!
              </div>
            )}
            <div style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.4)', marginTop: 12, textAlign: 'center' }}>
              Come back tomorrow for a new course!
            </div>
            <button className="golf-modal-btn" style={{ marginTop: 16 }} onClick={() => navigate('/home')}>
              Home
            </button>
          </div>
          {(submitted || submitError) && (
            <CoffeeGolfLeaderboard entries={leaderboard} myUid={user?.uid} />
          )}
        </div>
      </div>
    );
  }

  // ── RENDER (playing) ─────────────────────────────────────────────────────
  return (
    <div className="golf-game-screen cg-scope">

      {alertBanner && (
        <div className="golf-alert-banner">
          {alertBanner.msg.split('\n').map((line, i) => <div key={i}>{line}</div>)}
        </div>
      )}

      {/* ── HEADER ── */}
      <div className="golf-header">
        <button className="golf-back-btn" onClick={() => setShowQuitModal(true)}>&#8592;</button>
        <h2>Coffee Golf</h2>
        <span style={{ marginLeft: 'auto', fontSize: '0.78rem', color: 'rgba(255,255,255,0.45)' }}>
          Hole {gs.round}/{gs.totalRounds}
        </span>
      </div>

      <div className="golf-table-body">

        {/* ── SCORE STRIP ── */}
        <div className="golf-table-scoreline">
          <span>Running Total: <strong>{humanTotal}</strong></span>
        </div>

        {/* ── CENTER FELT ── */}
        <div className="golf-felt">
          <div className="golf-felt-piles">
            <DeckPile
              count={gs.deck.length}
              clickable={deckClickable}
              onClick={handleDrawDeck}
              overlay={revealCard?.source === 'deck' ? <DrawRevealOverlay card={revealCard.card} /> : null}
            />

            {!(isHumanTurn && gs.turnStep === 'held') && (
              <DiscardPile
                topCard={discardTop}
                clickable={discardClickable}
                onClick={handleTakeDiscard}
                overlay={revealCard?.source === 'discard' ? <DrawRevealOverlay card={revealCard.card} /> : null}
              />
            )}

            {gs.drawnCard && (
              <div className="golf-felt-pile">
                <PlayingCard card={{ ...gs.drawnCard, faceUp: true }} />
                <span className="golf-felt-pile-label">In Hand</span>
              </div>
            )}
          </div>

          <div className="golf-felt-actions">
            {gs.drawnCard && gs.drawnFrom === 'deck' && (
              <button className="golf-btn danger" onClick={handleDiscardHeld}>
                Discard It
              </button>
            )}
          </div>

          <div className="golf-felt-msg">
            {gs.message}
          </div>
        </div>

        {/* ── YOUR HAND ── */}
        <div className={`golf-you-zone${isHumanTurn ? ' your-turn-glow' : ''}`}>
          <div className="golf-you-label">
            <PlayerAvatar name={user?.displayName || 'You'} photoURL={myPhotoURL} className="golf-seat-avatar" />
            You
            {isHumanTurn && gs.phase === 'playing' && (
              <span className="golf-your-turn-badge">Your turn</span>
            )}
            <span style={{ color: 'var(--cg-accent)' }}>{liveHandScore(gs.humanCards)}pt</span>
          </div>
          <CardGrid
            cards={gs.humanCards}
            selectableIndices={humanSelectableIndices}
            onCardClick={handleGridClick}
          />
        </div>

      </div>

      {/* ── ROUND END MODAL ── */}
      {gs.phase === 'roundEnd' && (
        <div className="golf-modal-overlay">
          <div className="golf-modal">
            <h3>Hole {gs.round} Complete</h3>
            <div className="golf-score-row bold">
              <span>Score this hole</span>
              <span><strong>{gs.roundScoreHuman}</strong></span>
            </div>
            <div style={{ height: 1, background: 'rgba(255,255,255,0.1)', margin: '10px 0' }} />
            <div className="golf-score-row bold">
              <span>Running Total</span>
              <span><strong>{humanTotal + gs.roundScoreHuman}</strong></span>
            </div>
            <button className="golf-modal-btn" onClick={handleNextRound}>
              {gs.round >= gs.totalRounds ? 'See Final Results' : `Start Hole ${gs.round + 1}`}
            </button>
          </div>
        </div>
      )}

      {/* ── QUIT MODAL ── */}
      {showQuitModal && (
        <ConfirmModal
          title="Quit Game?"
          message="If you quit, you won't be able to play today's Coffee Golf again."
          actions={[
            { label: 'Yes, Quit', className: 'golf-modal-btn', onClick: () => navigate('/home') },
            { label: 'Keep Playing', className: 'golf-btn', onClick: () => setShowQuitModal(false) },
          ]}
        />
      )}

    </div>
  );
}
