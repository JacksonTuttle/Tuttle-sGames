import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../firebase';
import { listenIncomingRequests, respondToFriendRequest, dismissGameInvite } from '../utils/social/friends';
import { useGameInvites } from '../hooks/useGameInvites';
import { joinRoomByCode } from '../utils/social/joinRoom';
import { GAME_INFO, gameLabel } from '../utils/gameInfo';
import { shortName } from '../utils/format';
import { playLobbyPing } from '../utils/sound';
import '../pages/css/HomePage.css';

/**
 * Friend requests and game invites, on every screen.
 *
 * "Can we ensure that game notifications can appear (like invites) like how
 * it is when on the home page, to display even if you are playing a game."
 *
 * The home page used to pop a toast for a new request or invite, with
 * Accept/Decline or Join/Dismiss on it - and ONLY the home page. Its
 * listeners were part of that screen, so the moment you were on a table or a
 * course the invite went to a document nobody was reading, and you found it,
 * expired, when you came back. This is that toast, mounted once in the app
 * shell beside GlobalDMToast, and the home page no longer runs its own copy
 * (it keeps the listeners it needs for the mail badge). One place, every
 * route, including /home.
 *
 * The seen-sets are seeded on the FIRST delivery and only pop for ids that
 * were not in the previous one, so a request from yesterday does not announce
 * itself every time the app opens. Both are subscription callbacks - the
 * requests listener, and the invites hook's onFresh - so no effect here sets
 * state from its own body.
 */
export default function GlobalGameToast() {
  const navigate = useNavigate();
  const [toast, setToast] = useState(null);   // { id, type: 'request'|'invite', msg, data }
  const seenRequestIds = useRef(null);
  const seenInviteIds = useRef(null);
  const user = auth.currentUser;
  const uid = user?.uid;

  const onFreshInvites = useCallback((invites) => {
    const ids = new Set(invites.map(i => i.id));
    if (seenInviteIds.current) {
      for (const inv of invites) {
        if (!seenInviteIds.current.has(inv.id)) {
          setToast({ id: Date.now(), type: 'invite', msg: `${shortName(inv.fromName)} invited you to ${gameLabel(inv.game)}`, data: inv });
          playLobbyPing();
        }
      }
    }
    seenInviteIds.current = ids;
  }, []);
  useGameInvites(uid, onFreshInvites);

  const onRequests = useCallback((requests) => {
    const ids = new Set(requests.map(r => r.id));
    if (seenRequestIds.current) {
      for (const r of requests) {
        if (!seenRequestIds.current.has(r.id)) {
          setToast({ id: Date.now(), type: 'request', msg: `${shortName(r.fromName)} sent you a friend request`, data: r });
          playLobbyPing();
        }
      }
    }
    seenRequestIds.current = ids;
  }, []);

  useEffect(() => {
    if (!uid) { seenRequestIds.current = null; return undefined; }
    return listenIncomingRequests(uid, onRequests);
  }, [uid, onRequests]);

  // Actionable, so it stays as long as the home page's did.
  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(t);
  }, [toast]);

  const respond = (accept) => {
    respondToFriendRequest(toast.data, accept).catch(() => {});
    setToast(null);
  };

  const join = async () => {
    const inv = toast.data;
    const info = GAME_INFO[inv.game];
    setToast(null);
    if (!info) return;
    try {
      // Joining from inside another game LEAVES that game: the route change
      // unmounts it, and its own cleanup does what a back-button exit does.
      const route = await joinRoomByCode({
        roomCollection: info.collection, gameRoute: info.route,
        code: inv.roomCode, user,
        displayName: user?.displayName || user?.email?.split('@')[0] || 'Player',
      });
      dismissGameInvite(inv.id).catch(() => {});
      navigate(route);
    } catch {
      // the room is gone or full; the invite hook will retire it
    }
  };

  const dismissInvite = () => {
    dismissGameInvite(toast.data.id).catch(() => {});
    setToast(null);
  };

  if (!toast) return null;

  return (
    <div className="home-toast" role="status">
      <span className="home-toast-msg">{toast.msg}</span>
      {toast.type === 'request' && (
        <div className="home-toast-actions">
          <button className="home-toast-btn primary" onClick={() => respond(true)}>Accept</button>
          <button className="home-toast-btn" onClick={() => respond(false)}>Decline</button>
        </div>
      )}
      {toast.type === 'invite' && (
        <div className="home-toast-actions">
          <button className="home-toast-btn primary" onClick={join}>Join</button>
          <button className="home-toast-btn" onClick={dismissInvite}>Dismiss</button>
        </div>
      )}
    </div>
  );
}
