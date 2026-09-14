import { useEffect, useState } from 'react';
import { auth } from '../firebase';
import { useBlockedUids, unblockPlayer } from '../utils/social/blocks';
import { fetchUserProfiles } from '../utils/social/friends';
import PlayerAvatar from './PlayerAvatar';

/**
 * BlockedPlayers — the undo for the Block button, in Settings.
 *
 * A block is made in a hurry, from a report sheet, about somebody who has just
 * been unpleasant. The undo has to exist and it has to be somewhere calm; the
 * sheet said "You can undo this in Settings", so this is that. Names are
 * looked up from users/{uid} — the block document carries only the uid, so a
 * blocked player who renames themselves is still recognisable.
 *
 * Rendered only when there is somebody on the list: an empty "Blocked
 * players" section on every family member's Settings page would be a
 * standing suggestion that the game has a problem it does not have.
 */
export default function BlockedPlayers() {
  const blocked = useBlockedUids();
  const [profiles, setProfiles] = useState({});
  const [busy, setBusy] = useState(null);
  const uids = [...blocked];

  useEffect(() => {
    if (uids.length === 0) return;
    const missing = uids.filter(u => !profiles[u]);
    if (missing.length === 0) return;
    let live = true;
    fetchUserProfiles(missing).then((list) => {
      if (!live) return;
      setProfiles(prev => {
        const next = { ...prev };
        for (const p of list) next[p.uid] = p;
        return next;
      });
    }).catch(() => {});
    return () => { live = false; };
    // uids is derived from the Set each render; its join is the stable key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uids.join(',')]);

  if (uids.length === 0) return null;

  const unblock = async (uid) => {
    setBusy(uid);
    try { await unblockPlayer(auth.currentUser?.uid, uid); } finally { setBusy(null); }
  };

  return (
    <div className="settings-section">
      <h2 className="settings-section-label">Blocked players</h2>
      {/* golf-player-item is in the globally loaded stylesheet (ship.mjs
          checks); the Friends page's own row classes are in its route chunk
          and would be missing here unless Friends had been opened. */}
      <div className="golf-player-list">
        {uids.map(uid => (
          <div key={uid} className="golf-player-item" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <PlayerAvatar uid={uid} name={profiles[uid]?.displayName || 'Player'} />
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {profiles[uid]?.displayName || 'Player'}
            </span>
            <button
              className="golf-btn small"
              disabled={busy === uid}
              onClick={() => unblock(uid)}
            >
              {busy === uid ? 'Unblocking…' : 'Unblock'}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
