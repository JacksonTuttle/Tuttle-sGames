import { useState, useEffect, useRef, useMemo } from 'react';
import { auth } from '../firebase';
import PlayerAvatar from './PlayerAvatar';
import DMChatView from './DMChatView';
import { shortName, isOnline } from '../utils/format';
import { listenFriendUids, fetchUserProfiles, sendGameInvite } from '../utils/social/friends';
import '../pages/css/FriendsPage.css';

/**
 * "Invite a friend" panel for game lobbies — lists the host/joiner's friends
 * and lets them fire off a `gameInvites` doc pointing at the current room.
 * Shared between Golf, Five Crowns, Word Hunt and Grand Prix lobbies.
 *
 * ── MESSAGING FROM HERE, AND WHY IT CHANGED WHO IS LISTED ──────────────────
 *
 * "Can we make it so that we can DM people through this as well? So I can
 * message my friends to join my lobby."
 *
 * The panel used to list ONLINE friends only, and the empty state read "None
 * of your friends are online right now" — which is a dead end dressed as a
 * status. The person you most need to reach when you are sitting alone in a
 * lobby is exactly the one who is not here yet, and there was nothing on the
 * screen that could reach them.
 *
 * So every friend is listed now, online ones first, and each row has a message
 * button beside its invite button. The invite is still the thing that puts a
 * join button in front of them; the message is how you get them to open the
 * app at all.
 *
 * AN INVITE TO AN OFFLINE FRIEND IS STILL WORTH SENDING — it waits in their
 * inbox — so the button is not disabled for them. It was already possible to
 * invite somebody who went offline a second later, and nothing about the
 * invite path assumes the recipient is watching.
 *
 * THE MESSAGE OPENS PRE-FILLED with the room code, because "tell them the
 * code" is the entire job and the screen already knows it. It is an ordinary
 * editable draft, not a canned send: the thread, the history and the rules it
 * goes through are identical to opening the same conversation from Friends.
 */
export default function InviteFriendButton({ game, gameLabel, roomCode, players = [] }) {
  const [open, setOpen] = useState(false);
  const [friends, setFriends] = useState([]);
  const [sentTo, setSentTo] = useState(() => new Set());
  // The friend whose conversation is open over the lobby, or null.
  const [dmWith, setDmWith] = useState(null);
  const prevPlayerUidsRef = useRef(new Set());

  const user = auth.currentUser;
  const myName = user?.displayName || user?.email?.split('@')[0] || 'Player';

  // When a player who was previously in the lobby leaves, allow re-inviting them
  useEffect(() => {
    const currentUids = new Set(players.map(p => p.uid));
    const prev = prevPlayerUidsRef.current;
    setSentTo(curr => {
      const next = new Set(curr);
      for (const uid of curr) {
        if (prev.has(uid) && !currentUids.has(uid)) next.delete(uid);
      }
      return next;
    });
    prevPlayerUidsRef.current = currentUids;
  }, [players]);

  useEffect(() => {
    if (!open || !user?.uid) return;
    let cancelled = false;
    const unsub = listenFriendUids(user.uid, uids => {
      fetchUserProfiles(uids).then(profiles => {
        if (!cancelled) setFriends(profiles);
      });
    });
    return () => { cancelled = true; unsub(); };
  }, [open, user?.uid]);

  /**
   * Who to show: everybody who is not already in the lobby, the ones who are
   * online first. Sorted rather than filtered — an offline friend is the whole
   * reason the message button exists, and burying them under the online ones
   * keeps the useful order without hiding anybody.
   */
  const listed = useMemo(() => {
    const inLobby = new Set(players.map(p => p.uid));
    return friends
      .filter(f => !inLobby.has(f.uid))
      .map(f => ({ ...f, online: isOnline(f.lastSeen) }))
      .sort((a, b) => (Number(b.online) - Number(a.online))
        || (a.displayName || '').localeCompare(b.displayName || ''));
  }, [friends, players]);

  const handleInvite = async (friend) => {
    setSentTo(prev => new Set(prev).add(friend.uid));
    try {
      await sendGameInvite({ fromUid: user.uid, fromName: myName, toUid: friend.uid, game, roomCode });
    } catch {
      setSentTo(prev => { const next = new Set(prev); next.delete(friend.uid); return next; });
    }
  };

  if (!open) {
    return (
      <button className="golf-btn" onClick={() => setOpen(true)}>
        Invite a Friend
      </button>
    );
  }

  return (
    <div>
      <div className="golf-section-label">Invite a Friend to {gameLabel}</div>
      {listed.length === 0 ? (
        <div className="golf-info">You have not added any friends yet.</div>
      ) : (
        <div className="golf-player-list">
          {listed.map(f => {
            const sent = sentTo.has(f.uid);
            const name = f.displayName || 'Player';
            return (
              <div key={f.uid} className="golf-player-item">
                <span className={`friend-status-dot${f.online ? ' online' : ''}`} />
                <PlayerAvatar uid={f.uid} name={name} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block' }}>{shortName(name)}</span>
                </span>
                {/* Icon only. The row already carries a dot, a face, a name and
                    the invite button, and a second worded button pushed the
                    whole thing off a 390px screen. */}
                <button
                  className="golf-btn small invite-dm-btn"
                  onClick={() => setDmWith({ uid: f.uid, displayName: name, lastSeen: f.lastSeen })}
                  aria-label={`Message ${name}`}
                  title={`Message ${name}`}
                >
                  💬
                </button>
                <button
                  className="golf-btn primary small"
                  disabled={sent}
                  onClick={() => handleInvite(f)}
                >
                  {sent ? 'Invited' : 'Invite'}
                </button>
              </div>
            );
          })}
        </div>
      )}
      <button className="golf-btn" onClick={() => setOpen(false)} style={{ marginTop: 12 }}>
        Close
      </button>
      {dmWith && (
        <DMChatView
          friend={dmWith}
          onClose={() => setDmWith(null)}
          initialText={roomCode
            ? `Come play ${gameLabel} with me — room code ${roomCode}`
            : `Come play ${gameLabel} with me`}
        />
      )}
    </div>
  );
}
