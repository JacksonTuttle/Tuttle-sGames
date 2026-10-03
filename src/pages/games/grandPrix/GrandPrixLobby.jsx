import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { doc, getDoc, onSnapshot, updateDoc } from 'firebase/firestore';
import { db, auth } from '../../../firebase';
import LobbyPlayerList from '../../../components/LobbyPlayerList';
import ReadyUpButton from '../../../components/ReadyUpButton';
import { useRoomReady } from '../../../hooks/useRoomReady';
import ShareCodeButton from '../../../components/ShareCodeButton';
import InviteFriendButton from '../../../components/InviteFriendButton';
import ConfirmModal from '../../../components/ConfirmModal';
import RoomChat from '../../../components/RoomChat';
import { setActiveGame, clearActiveGame } from '../../../utils/social/friends';
import '../golf/css/Golf.css';
import './css/GrandPrix.css';

const AI_AVATAR_STYLE = { background: '#60a5fa', color: '#0b1220' };
const AI_BADGE_STYLE = { background: 'rgba(96,165,250,0.15)', color: '#60a5fa' };

export default function GrandPrixLobby() {
  const { roomId } = useParams();
  const navigate = useNavigate();
  const [players, setPlayers] = useState([]);
  const [settings, setSettings] = useState(null);
  const [ready, setReady] = useState({});
  // Whether this device is holding a ready write the server has not
  // acknowledged. See useRoomReady — this is the difference between
  // "you are ready" and "your phone thinks so".
  const [readyPending, setReadyPending] = useState(false);
  const [error, setError] = useState('');
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);

  const user = auth.currentUser;

  useEffect(() => {
    if (!roomId || !user?.uid) return;
    setActiveGame(user.uid, { game: 'grandPrix', roomCode: roomId, status: 'lobby' });
    return () => { clearActiveGame(user.uid); };
  }, [roomId, user?.uid]);

  useEffect(() => {
    if (!roomId) return;
    const unsub = onSnapshot(doc(db, 'grandPrixRooms', roomId), { includeMetadataChanges: true }, (snap) => {
      if (!snap.exists()) { setError('Room not found.'); return; }
      const data = snap.data();
      setPlayers(data.players || []);
      setSettings(data.settings || null);
      setReady(data.ready || {});
      setReadyPending(snap.metadata.hasPendingWrites);
      if (data.status === 'playing') navigate(`/grand-prix/race/${roomId}`);
      if (data.status === 'cancelled') navigate('/home');
      if (data.status === 'waiting' && user?.uid && !(data.players || []).some((p) => p.uid === user.uid)) {
        sessionStorage.setItem('homeToast', 'You were removed from the lobby.');
        navigate('/home');
      }
    });
    return unsub;
  }, [roomId, navigate, user?.uid]);

  const numAI = settings?.numAI || 0;
  const difficulty = settings?.difficulty || 'medium';
  const trackName = settings?.trackName || '';
  const laps = settings?.laps || 3;
  const totalPlayers = players.length + numAI;

  const { isReady, toggle: handleToggleReady, saving: readySaving, refused: readyRefused }
    = useRoomReady({ roomCollection: 'grandPrixRooms', roomId, uid: user?.uid, ready, pending: readyPending });

  const handleLeave = async () => {
    setShowLeaveConfirm(false);
    try {
      const roomRef = doc(db, 'grandPrixRooms', roomId);
      const snap = await getDoc(roomRef);
      if (snap.exists()) {
        const data = snap.data();
        const newPlayers = (data.players || []).filter((p) => p.uid !== user.uid);
        const newReady = Object.fromEntries(Object.entries(data.ready || {}).filter(([k]) => k !== user.uid));
        await updateDoc(roomRef, { players: newPlayers, ready: newReady });
      }
    } catch {
      // leaving is a local navigation; a failed tidy-up must not trap the player
    }
    clearActiveGame(user.uid);
    navigate('/home');
  };

  return (
    <div className="golf-container">
      <div className="golf-header">
        <button aria-label="Back" className="golf-back-btn" onClick={() => setShowLeaveConfirm(true)}>&#8592;</button>
        <h2>Waiting Room</h2>
      </div>

      <div className="golf-lobby">
        {error && <div className="golf-error">{error}</div>}

        <div className="lobby-ready-area">
          <ReadyUpButton isReady={isReady} onToggle={handleToggleReady}
              saving={readySaving} refused={readyRefused} />
          <div className="golf-info" style={{ margin: 0 }}>
            {isReady ? 'Waiting for the host to start the race...' : "Tap I'm ready when you're ready to race!"}
          </div>
        </div>

        <div>
          <div className="golf-section-label">Room Code</div>
          <div className="golf-room-code">{roomId}</div>
          <ShareCodeButton
            roomId={roomId}
            gameName="Grand Prix"
            shareText={`Race me in Grand Prix — room code ${roomId} — or just tap this link: ${window.location.origin}${window.location.pathname}#/join/grandPrix/${roomId}`}
          />
        </div>

        <div>
          <div className="golf-section-label">
            Racers ({totalPlayers}/4) &nbsp;·&nbsp; {trackName} &nbsp;·&nbsp; {laps} laps
          </div>
          <LobbyPlayerList
            players={players}
            numAI={numAI}
            difficulty={difficulty}
            currentUid={user?.uid}
            showYou
            aiAvatarStyle={AI_AVATAR_STYLE}
            aiBadgeStyle={AI_BADGE_STYLE}
            ready={ready}
          />
        </div>

        <InviteFriendButton game="grandPrix" gameLabel="Grand Prix" roomCode={roomId} players={players} />
      </div>

      {showLeaveConfirm && (
        <ConfirmModal
          title="Leave Lobby"
          message="Leave this waiting room?"
          actions={[
            { label: 'Leave', className: 'golf-btn danger', onClick: handleLeave },
            { label: 'Cancel', className: 'golf-btn', onClick: () => setShowLeaveConfirm(false) },
          ]}
        />
      )}

      <RoomChat roomCollection="grandPrixRooms" roomId={roomId} />
    </div>
  );
}
