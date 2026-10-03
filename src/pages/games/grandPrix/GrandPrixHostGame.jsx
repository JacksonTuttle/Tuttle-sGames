import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { doc, getDoc, setDoc, onSnapshot, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db, auth } from '../../../firebase';
import { generateRoomCode } from './utils/roomLogic';
import { TRACKS } from '../dailyRacer/utils/tracks';
import LobbyPlayerList from '../../../components/LobbyPlayerList';
import { waitingLabel, waitingOn, everyoneReady } from '../../../utils/social/lobbyReady';
import ReadyUpButton from '../../../components/ReadyUpButton';
import { useRoomReady } from '../../../hooks/useRoomReady';
import ShareCodeButton from '../../../components/ShareCodeButton';
import InviteFriendButton from '../../../components/InviteFriendButton';
import ConfirmModal from '../../../components/ConfirmModal';
import RoomChat from '../../../components/RoomChat';
import { setActiveGame, clearActiveGame } from '../../../utils/social/friends';
import { playLobbyPing } from '../../../utils/sound';
import '../golf/css/Golf.css';
import { AI_LEVELS, AI_LEVEL_LABEL, AI_LEVEL_DESC, CATCHUP_LABEL, CATCHUP_DESC, CATCHUP_DEFAULT_FOR, DEFAULT_TRACK_NAME } from './utils/raceSetup';
import './css/GrandPrix.css';

const AI_AVATAR_STYLE = { background: '#60a5fa', color: '#0b1220' };
const AI_BADGE_STYLE = { background: 'rgba(96,165,250,0.15)', color: '#60a5fa' };
const MAX_RACERS = 4;
const MAX_AI = 2;

const DIFFICULTY_ORDER = { Easy: 0, Medium: 1, Hard: 2 };
const SORTERS = {
  name: (a, b) => a.name.localeCompare(b.name),
  length: (a, b) => a.length - b.length,
  difficulty: (a, b) => DIFFICULTY_ORDER[a.difficulty] - DIFFICULTY_ORDER[b.difficulty] || a.name.localeCompare(b.name),
};

export default function GrandPrixHostGame() {
  const navigate = useNavigate();

  /* Boulevard Blast by name, not by index. TRACKS is a hand-ordered list that
     has grown to 118 entries and gets appended to; TRACKS[0] means "whatever is
     first today", which is how a default silently moves. The fallbacks below
     already resolve an unknown name to TRACKS[0], so a rename cannot break the
     screen — it just puts the default back to the top of the list. */
  const [trackName, setTrackName] = useState(DEFAULT_TRACK_NAME);
  const [trackSort, setTrackSort] = useState('name');
  const [showTrackPicker, setShowTrackPicker] = useState(false);
  const [laps, setLaps] = useState(3);
  const [numAI, setNumAI] = useState(0);
  const [difficulty, setDifficulty] = useState('medium');
  const [catchup, setCatchup] = useState(true);
  /* Once the player taps the catch-up buttons themselves, picking a difficulty
     stops moving it. A default is a starting point; a tap is a decision. */
  const [catchupTouched, setCatchupTouched] = useState(false);
  const pickDifficulty = (d) => {
    setDifficulty(d);
    if (!catchupTouched) setCatchup(CATCHUP_DEFAULT_FOR(d));
  };
  const pickCatchup = (on) => { setCatchup(on); setCatchupTouched(true); };

  const [phase, setPhase] = useState('setup'); // 'setup' | 'lobby' | 'starting'
  const [roomId, setRoomId] = useState(null);
  const [players, setPlayers] = useState([]);
  const [ready, setReady] = useState({});
  // Whether this device is holding a ready write the server has not
  // acknowledged. See useRoomReady — this is the difference between
  // "you are ready" and "your phone thinks so".
  const [readyPending, setReadyPending] = useState(false);
  const [error, setError] = useState('');
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const gameStartedRef = useRef(false);

  const user = auth.currentUser;
  const displayName = user?.displayName || user?.email?.split('@')[0] || 'Host';
  const selectedTrack = TRACKS.find((t) => t.name === trackName) || TRACKS[0];

  useEffect(() => {
    if (!roomId) return;
    const roomRef = doc(db, 'grandPrixRooms', roomId);
    return () => {
      if (!gameStartedRef.current) {
        updateDoc(roomRef, { status: 'cancelled' }).catch(() => {});
      }
    };
  }, [roomId]);

  useEffect(() => {
    if (!roomId || !user?.uid) return;
    setActiveGame(user.uid, { game: 'grandPrix', roomCode: roomId, status: 'lobby' });
    return () => { clearActiveGame(user.uid); };
  }, [roomId, user?.uid]);

  useEffect(() => {
    if (phase !== 'lobby') return;
    const id = setInterval(() => playLobbyPing(), 7000);
    return () => clearInterval(id);
  }, [phase]);

  useEffect(() => {
    if (!roomId) return;
    const unsub = onSnapshot(doc(db, 'grandPrixRooms', roomId), { includeMetadataChanges: true }, (snap) => {
      if (!snap.exists()) return;
      const data = snap.data();
      setPlayers(data.players || []);
      setReady(data.ready || {});
      setReadyPending(snap.metadata.hasPendingWrites);
      if (data.status === 'playing') navigate(`/grand-prix/race/${roomId}`);
    });
    return unsub;
  }, [roomId, navigate]);

  const handleCreateRoom = async () => {
    setError('');
    const code = generateRoomCode();
    try {
      await setDoc(doc(db, 'grandPrixRooms', code), {
        code,
        hostUid: user.uid,
        status: 'waiting',
        // No photo on the room entry — lobbies render <PlayerAvatar uid=…/>
        // and look the moderated one up. See joinRoom.
        players: [{ uid: user.uid, name: displayName }],
        // NOT born ready. The host taps the same button as everyone else -
        // see the note by handleToggleReady. Seeding this to true put the
        // host's own button in its pressed state before they had touched it.
        ready: {},
        presence: { [user.uid]: Date.now() },
        settings: { trackName, laps, numAI, difficulty, catchup },
        maxHumanPlayers: MAX_RACERS - numAI,
        positions: null,
        inputs: null,
        results: null,
        raceStartAt: null,
        createdAt: serverTimestamp(),
      });
      setRoomId(code);
      setPhase('lobby');
    } catch {
      setError('Failed to create room. Check your connection.');
    }
  };

  /**
   * ── THE HOST READIES UP TOO ─────────────────────────────────────────────
   *
   * "For the racing, five crowns and golf there is no ready up system even
   * for the host." The room always carried a `ready` map and a joiner in the
   * waiting room always had a button; the host's readiness was implicit in
   * their pressing Start. That left the one person deciding when to go as the
   * only face in the room whose state nobody could read - and it is not how
   * Word Hunt, the lobby the owner keeps pointing at, has ever worked.
   *
   * The host writes their own key like anybody else, and no rule change was
   * needed for it: the host may write anything to their own room (see
   * cardRoomWriteOk / raceRoomWriteOk in firestore.rules), and every other
   * member was already allowed their own `ready` entry.
   */
  const { isReady: iAmReady, toggle: handleToggleReady, saving: readySaving, refused: readyRefused }
    = useRoomReady({ roomCollection: 'grandPrixRooms', roomId, uid: user?.uid, ready, pending: readyPending });

  const handleStartRace = async () => {
    const startAI = Math.max(0, Math.min(numAI, MAX_RACERS - players.length));
    if (players.length + startAI < 2) return;
    setPhase('starting');
    try {
      const track = TRACKS.find((t) => t.name === trackName) || TRACKS[0];
      const allPlayers = [
        // No photoURL — the race screen looks each driver's picture up from
        // users/{uid}; see joinRoom.
        ...players.map((p) => ({ uid: p.uid, name: p.name })),
        ...Array.from({ length: startAI }, (_, i) => ({ uid: `ai-${i + 1}`, name: `AI ${i + 1}`, isAI: true, difficulty })),
      ];
      gameStartedRef.current = true;
      // raceStartAt is NOT set here — the race screen runs a start barrier:
      // every racer marks itself loaded, then the host fires the go signal
      // (see GrandPrixRace.jsx). Setting it at start-click gave the host a
      // real head start: their own write echoed locally with zero delay
      // while joiners only saw it a network round-trip later.
      await updateDoc(doc(db, 'grandPrixRooms', roomId), {
        status: 'playing',
        players: allPlayers,
        settings: { trackName: track.name, laps, numAI: startAI, difficulty, catchup },
        raceStartAt: null,
        loaded: {},
        results: null,
      });
    } catch {
      gameStartedRef.current = false;
      setError('Failed to start race. Try again.');
      setPhase('lobby');
    }
  };

  const handleKickAI = async () => {
    if (!roomId || numAI <= 0) return;
    const next = numAI - 1;
    setNumAI(next);
    try {
      await updateDoc(doc(db, 'grandPrixRooms', roomId), {
        'settings.numAI': next,
        maxHumanPlayers: MAX_RACERS - next,
      });
    } catch {
      // the AI count stays where it was and the host can tap again
    }
  };

  const handleKick = async (uid) => {
    if (!roomId) return;
    try {
      const roomRef = doc(db, 'grandPrixRooms', roomId);
      const snap = await getDoc(roomRef);
      if (snap.exists()) {
        const data = snap.data();
        const newPlayers = (data.players || []).filter((p) => p.uid !== uid);
        const newReady = Object.fromEntries(Object.entries(data.ready || {}).filter(([k]) => k !== uid));
        await updateDoc(roomRef, { players: newPlayers, ready: newReady });
      }
      clearActiveGame(uid);
    } catch {
      // leaving is a local navigation; a failed tidy-up must not trap the player
    }
  };

  // ── SETUP SCREEN ────────────────────────────────────────────────────────
  if (phase === 'setup') {
    if (showTrackPicker) {
      return (
        <div className="golf-container">
          <div className="golf-header">
            <button aria-label="Back" className="golf-back-btn" onClick={() => setShowTrackPicker(false)}>&#8592;</button>
            <h2>Pick a Track</h2>
          </div>
          <div className="golf-lobby">
            <div style={{ display: 'flex', gap: 6, marginBottom: 4 }}>
              {[['name', 'Name'], ['length', 'Length'], ['difficulty', 'Difficulty']].map(([key, label]) => (
                <button
                  key={key}
                  className={`golf-option-btn${trackSort === key ? ' selected' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => setTrackSort(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            {[...TRACKS].sort(SORTERS[trackSort]).map((t) => (
              <button
                key={t.name}
                className="gp-track-row"
                onClick={() => { setTrackName(t.name); setShowTrackPicker(false); }}
              >
                <span style={{ flex: 1, fontWeight: 600 }}>{t.name}</span>
                <span style={{ fontSize: '0.72rem', opacity: 0.6 }}>{t.length}m</span>
                <span className={`gp-difficulty-chip gp-diff-${t.difficulty.toLowerCase()}`}>{t.difficulty}</span>
              </button>
            ))}
          </div>
        </div>
      );
    }

    return (
      <div className="golf-container">
        <div className="golf-header">
          <button aria-label="Back" className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
          <h2>Host Grand Prix</h2>
        </div>

        <div className="golf-setup">
          <div className="golf-setup-group">
            <label>Track</label>
            <button className="gp-track-row gp-track-selected" onClick={() => setShowTrackPicker(true)}>
              <span style={{ flex: 1, fontWeight: 700 }}>{selectedTrack.name}</span>
              <span style={{ fontSize: '0.72rem', opacity: 0.6 }}>{selectedTrack.length}m</span>
              <span className={`gp-difficulty-chip gp-diff-${selectedTrack.difficulty.toLowerCase()}`}>{selectedTrack.difficulty}</span>
            </button>
          </div>

          <div className="golf-setup-group">
            <label>Laps</label>
            <div className="golf-option-row">
              {[3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                <button
                  key={n}
                  className={`golf-option-btn${laps === n ? ' selected' : ''}`}
                  onClick={() => setLaps(n)}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>

          <div className="golf-setup-group">
            <label>AI Opponents (optional)</label>
            <div className="golf-option-row">
              {Array.from({ length: MAX_AI + 1 }, (_, n) => n).map((n) => (
                <button
                  key={n}
                  className={`golf-option-btn${numAI === n ? ' selected' : ''}`}
                  onClick={() => setNumAI(n)}
                >
                  {n === 0 ? 'None' : `${n} AI`}
                </button>
              ))}
            </div>
            <span className="golf-difficulty-desc">
              {numAI > 0
                ? `${numAI} AI car${numAI > 1 ? 's' : ''} · up to ${MAX_RACERS - numAI} human${MAX_RACERS - numAI > 1 ? 's' : ''} total`
                : `Up to ${MAX_RACERS} human players`}
            </span>
          </div>

          {numAI > 0 && (
            <div className="golf-setup-group">
              <label>AI Difficulty</label>
              <div className="golf-option-row">
                {AI_LEVELS.map((d) => (
                  <button
                    key={d}
                    className={`golf-option-btn golf-difficulty-${d}${difficulty === d ? ' selected' : ''}`}
                    onClick={() => pickDifficulty(d)}
                  >
                    {AI_LEVEL_LABEL[d]}
                  </button>
                ))}
              </div>
              <span className="golf-difficulty-desc">{AI_LEVEL_DESC[difficulty]}</span>
            </div>
          )}

          {/* OUTSIDE the numAI > 0 block: the catch-up boost applies to human
              cars too, so a room of four people with no AI in it still needs
              the setting. It was written inside that block first, which hid it
              from exactly the race most likely to want it. */}
          <div className="golf-setup-group">
            <label>Catch-up boost</label>
            <div className="golf-option-row">
              {[true, false].map((on) => (
                <button
                  key={String(on)}
                  className={`golf-option-btn${catchup === on ? ' selected' : ''}`}
                  onClick={() => pickCatchup(on)}
                >
                  {on ? CATCHUP_LABEL.on : CATCHUP_LABEL.off}
                </button>
              ))}
            </div>
            <span className="golf-difficulty-desc">
              {catchup ? CATCHUP_DESC.on : CATCHUP_DESC.off}
            </span>
          </div>

          {error && <div className="golf-error">{error}</div>}

          <button className="golf-start-btn" onClick={handleCreateRoom}>
            Create Room
          </button>
        </div>
      </div>
    );
  }

  // ── LOBBY ────────────────────────────────────────────────────────────────
  // If more humans join than the setup screen's AI pick leaves room for,
  // shrink the effective AI count here rather than syncing state back — the
  // real cap is enforced in handleStartRace regardless.
  const effectiveNumAI = Math.max(0, Math.min(numAI, MAX_RACERS - players.length));
  const totalPlayers = players.length + effectiveNumAI;
  // A host racing only AI still readies up: `players` is just them, so
  // everyoneReady is their own key. The old form exempted the host AND
  // short-circuited when nobody else had joined, which is why a solo-vs-AI
  // grid could start with nothing readied at all.
  const allReady = everyoneReady(players, ready);
  const canStart = totalPlayers >= 2 && allReady;

  return (
    <div className="golf-container">
      <div className="golf-header">
        <button aria-label="Back" className="golf-back-btn" onClick={() => setShowLeaveConfirm(true)}>&#8592;</button>
        <h2>Host Grand Prix</h2>
      </div>

      <div className="golf-lobby">
        {error && <div className="golf-error">{error}</div>}

        <div>
          <div className="golf-section-label">Room Code — share with friends</div>
          <div className="golf-room-code">{roomId}</div>
          <ShareCodeButton
            roomId={roomId}
            gameName="Grand Prix"
            shareText={`Race me in Grand Prix — room code ${roomId} — or just tap this link: ${window.location.origin}${window.location.pathname}#/join/grandPrix/${roomId}`}
          />
        </div>

        <div>
          <div className="golf-section-label">
            Racers ({totalPlayers}/{MAX_RACERS}) &nbsp;·&nbsp; {selectedTrack.name} &nbsp;·&nbsp; {laps} laps
          </div>
          <LobbyPlayerList
            players={players}
            numAI={effectiveNumAI}
            difficulty={difficulty}
            currentUid={user?.uid}
            showYou
            aiAvatarStyle={AI_AVATAR_STYLE}
            aiBadgeStyle={AI_BADGE_STYLE}
            ready={ready}
            onKick={handleKick}
            onKickAI={handleKickAI}
          />
        </div>

        <InviteFriendButton game="grandPrix" gameLabel="Grand Prix" roomCode={roomId} players={players} />

        {totalPlayers < 2 && (
          <div className="golf-info">Waiting for at least 1 more racer to join, or add AI opponents...</div>
        )}
        {totalPlayers >= 2 && waitingLabel(players, ready) && (
          <div className="golf-info">{waitingLabel(players, ready)}</div>
        )}

        <ReadyUpButton isReady={iAmReady} onToggle={handleToggleReady}
          disabled={phase === 'starting'} saving={readySaving} refused={readyRefused} />

        <button
          className="golf-btn primary"
          disabled={!canStart || phase === 'starting'}
          onClick={handleStartRace}
        >
          {phase === 'starting' ? 'Starting...'
            : totalPlayers < 2 ? 'Waiting for one more\u2026'
              : allReady ? `Start Race (${totalPlayers} racers)`
                : `Waiting on ${waitingOn(players, ready).length} of ${players.length}`}
        </button>
      </div>

      {showLeaveConfirm && (
        <ConfirmModal
          title="Cancel Race"
          message="Leaving will cancel this room for everyone who joined. Continue?"
          actions={[
            { label: 'Leave', className: 'golf-btn danger', onClick: () => navigate('/home') },
            { label: 'Cancel', className: 'golf-btn', onClick: () => setShowLeaveConfirm(false) },
          ]}
        />
      )}

      <RoomChat roomCollection="grandPrixRooms" roomId={roomId} />
    </div>
  );
}
