import { useState, useEffect, useMemo } from 'react';
import { auth } from '../firebase';
import PlayerAvatar from '../components/PlayerAvatar';
import DMChatView from '../components/DMChatView';
import { shortName, lastSeenMillis, isOnline } from '../utils/format';
import { listenFriendUids, listenUserProfiles, syncFriendUids } from '../utils/friends';
import { dmThreadId, listenDMThreads } from '../utils/dms';
import './css/MessagesPage.css';

function formatMsgTime(timestamp) {
  if (!timestamp) return '';
  const date = typeof timestamp.toDate === 'function' ? timestamp.toDate() : new Date(timestamp);
  const diffMin = Math.floor((Date.now() - date.getTime()) / 60_000);
  if (diffMin < 1) return 'now';
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d`;
  return 'a while ago';
}

export default function MessagesPage() {
  const user = auth.currentUser;
  const myUid = user?.uid;

  const [friendUids, setFriendUids] = useState([]);
  const [friends, setFriends] = useState([]);
  const [threads, setThreads] = useState([]);
  const [activeFriend, setActiveFriend] = useState(null);

  useEffect(() => {
    if (!myUid) return;
    return listenFriendUids(myUid, uids => { setFriendUids(uids); syncFriendUids(myUid, uids); });
  }, [myUid]);

  useEffect(() => {
    if (friendUids.length === 0) { setFriends([]); return; }
    return listenUserProfiles(friendUids, setFriends);
  }, [friendUids]);

  useEffect(() => {
    if (!myUid) return;
    return listenDMThreads(myUid, setThreads);
  }, [myUid]);

  const threadByUid = useMemo(() => {
    const map = new Map();
    for (const friend of friends) {
      const id = dmThreadId(myUid, friend.uid);
      const thread = threads.find(t => t.id === id);
      if (thread) map.set(friend.uid, thread);
    }
    return map;
  }, [friends, threads, myUid]);

  // Conversations with messages first (most recent first), then friends
  // with no history yet, sorted by online/last-seen.
  const sortedFriends = useMemo(() => {
    return [...friends].sort((a, b) => {
      const ta = threadByUid.get(a.uid);
      const tb = threadByUid.get(b.uid);
      const ma = lastSeenMillis(ta?.lastMessageAt);
      const mb = lastSeenMillis(tb?.lastMessageAt);
      if (ma !== mb) return mb - ma;
      return lastSeenMillis(b.lastSeen) - lastSeenMillis(a.lastSeen);
    });
  }, [friends, threadByUid]);

  if (activeFriend) {
    return (
      <div className="settings-container messages-page">
        <DMChatView friend={activeFriend} onBack={() => setActiveFriend(null)} />
      </div>
    );
  }

  return (
    <div className="settings-container messages-page">
      <div className="settings-content">
        <h1 className="settings-title">Messages</h1>

        {friends.length === 0 ? (
          <div className="golf-info">
            Add friends to start a conversation. Head to the Friends tab to add someone by friend code.
          </div>
        ) : (
          <div className="golf-player-list">
            {sortedFriends.map(friend => {
              const thread = threadByUid.get(friend.uid);
              const unread = thread?.unread?.[myUid] || 0;
              const online = isOnline(friend.lastSeen);
              const preview = thread?.lastMessage || 'Say hi!';
              return (
                <div
                  key={friend.uid}
                  className="golf-player-item friend-row friend-row-clickable"
                  onClick={() => setActiveFriend(friend)}
                >
                  <span className={`friend-status-dot${online ? ' online' : ''}`} />
                  <PlayerAvatar name={friend.displayName || 'Player'} photoURL={friend.photoURL} />
                  <span className="friend-row-info">
                    <span className="friend-row-name">{shortName(friend.displayName || 'Player')}</span>
                    <span className="friend-row-status dm-preview">{preview}</span>
                  </span>
                  <div className="dm-row-meta">
                    {thread?.lastMessageAt && <span className="dm-row-time">{formatMsgTime(thread.lastMessageAt)}</span>}
                    {unread > 0 && <span className="dm-row-badge">{unread > 9 ? '9+' : unread}</span>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
