import { useState, useEffect, useMemo } from 'react';
import StatsPanel from '../components/StatsPanel';
import { useNavigate } from 'react-router-dom';
import { auth } from '../firebase';
import PlayerAvatar from '../components/PlayerAvatar';
import ShareCodeButton from '../components/ShareCodeButton';
import ConfirmModal from '../components/ConfirmModal';
import FriendProfileModal from '../components/FriendProfileModal';
import DMChatView from '../components/DMChatView';
import { shortName, formatUserStatus, isOnline, lastSeenMillis } from '../utils/format';
import { joinRoomByCode } from '../utils/social/joinRoom';
import { GAME_INFO } from '../utils/gameInfo';
import { useGameInvites } from '../hooks/useGameInvites';
import { dmThreadId, listenDMThreads } from '../utils/social/dms';
import { useBlockedUids } from '../utils/social/blocks';
import {
  fetchOrCreateFriendCode, findUidByFriendCode, sendFriendRequest, cancelFriendRequest,
  respondToFriendRequest, removeFriend, listenIncomingRequests, listenOutgoingRequests,
  listenFriendUids, fetchUserProfiles, listenUserProfiles, dismissGameInvite, syncFriendUids,
} from '../utils/social/friends';
import { noteEggStep } from '../utils/easterEgg';
import EggStepToast from '../components/EggStepToast';
import './css/SettingsPage.css';
import './css/FriendsPage.css';

const SUB_TABS = [
  { key: 'friends', label: 'Friends' },
  { key: 'stats', label: 'Stats' },
  { key: 'add', label: 'Add' },
  { key: 'requests', label: 'Requests' },
];

export default function FriendsPage() {
  const navigate = useNavigate();
  const user = auth.currentUser;
  const myUid = user?.uid;
  const myName = user?.displayName || user?.email?.split('@')[0] || 'Player';
  // Photos live on users/{uid}.photoURL; auth.currentUser.photoURL is a
  // separate field this app never writes.

  const [subTab, setSubTab] = useState('friends');
  const [myCode, setMyCode] = useState(null);

  const [friendUids, setFriendUids] = useState([]);
  const [friends, setFriends] = useState([]);
  const [rawIncoming, setIncoming] = useState([]);
  // A request already in the inbox from somebody blocked since is hidden;
  // the rules stop a new one being created at all. Filtered here, through
  // the live block set, so blocking from the report sheet empties the row at
  // once rather than on the next snapshot.
  const blocked = useBlockedUids();
  const incoming = useMemo(() => rawIncoming.filter(r => !blocked.has(r.fromUid)), [rawIncoming, blocked]);
  const [outgoing, setOutgoing] = useState([]);
  const invites = useGameInvites(myUid);

  const [searchCode, setSearchCode] = useState('');
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [searchSent, setSearchSent] = useState(false);

  const [actionError, setActionError] = useState('');
  const [removePending, setRemovePending] = useState(null); // { uid, name }
  const [viewedFriend, setViewedFriend] = useState(null);
  const [chatFriend, setChatFriend] = useState(null);
  const [dmThreads, setDmThreads] = useState([]);

  // Lazily generate/fetch this user's friend code (also syncs displayName)
  useEffect(() => {
    if (!myUid) return;
    let cancelled = false;
    fetchOrCreateFriendCode(myUid, { displayName: myName }).then(code => {
      if (!cancelled) setMyCode(code);
    });
    return () => { cancelled = true; };
  }, [myUid, myName]);

  // Live listeners for friendships, requests, and invites
  useEffect(() => {
    if (!myUid) return;
    const unsubs = [
      listenFriendUids(myUid, uids => { setFriendUids(uids); syncFriendUids(myUid, uids); }),
      listenIncomingRequests(myUid, setIncoming),
      listenOutgoingRequests(myUid, setOutgoing),
    ];
    return () => unsubs.forEach(u => u());
  }, [myUid]);

  // Friend profiles (name, photo, online status, active game) — streamed live
  // so a friend's lastSeen heartbeat or activeGame clearing (e.g. leaving a
  // lobby) is reflected immediately instead of waiting on a poll.
  useEffect(() => {
    if (friendUids.length === 0) { setFriends([]); return; }
    return listenUserProfiles(friendUids, setFriends);
  }, [friendUids]);

  // DM threads, for per-friend unread badges on the chat button.
  useEffect(() => {
    if (!myUid) return;
    return listenDMThreads(myUid, setDmThreads);
  }, [myUid]);

  // If the user got here via "View" on a DM notification toast, jump straight
  // into that conversation once the friend's profile has loaded.
  useEffect(() => {
    const targetUid = sessionStorage.getItem('openDMUid');
    if (!targetUid) return;
    const friend = friends.find(f => f.uid === targetUid);
    if (friend) {
      setChatFriend(friend);
      sessionStorage.removeItem('openDMUid');
    }
  }, [friends]);

  const dmUnreadByUid = useMemo(() => {
    const map = new Map();
    for (const friend of friends) {
      const thread = dmThreads.find(t => t.id === dmThreadId(myUid, friend.uid));
      map.set(friend.uid, thread?.unread?.[myUid] || 0);
    }
    return map;
  }, [friends, dmThreads, myUid]);

  // Online friends first, then most-recently-seen to longest-ago.
  const sortedFriends = useMemo(
    () => [...friends].sort((a, b) => lastSeenMillis(b.lastSeen) - lastSeenMillis(a.lastSeen)),
    [friends]
  );

  const pendingUidSet = new Set([
    ...incoming.map(r => r.fromUid),
    ...outgoing.map(r => r.toUid),
  ]);

  const handleSendRequest = async () => {
    const trimmed = searchCode.trim().toUpperCase();
    if (trimmed.length !== 6) {
      setSearchError('Enter the full 6-character friend code.');
      return;
    }
    setSearchBusy(true);
    setSearchError('');
    setSearchSent(false);
    try {
      const targetUid = await findUidByFriendCode(trimmed);
      if (!targetUid) { setSearchError('No one has that friend code.'); return; }
      if (targetUid === myUid) { setSearchError("That's your own code!"); return; }
      if (friendUids.includes(targetUid)) { setSearchError('You are already friends.'); return; }
      if (pendingUidSet.has(targetUid)) { setSearchError('A friend request is already pending.'); return; }

      const [target] = await fetchUserProfiles([targetUid]);
      await sendFriendRequest({
        fromUid: myUid, fromName: myName,
        toUid: targetUid, toName: target?.displayName,
      });
      setSearchSent(true);
      setSearchCode('');
    } catch {
      setSearchError('Something went wrong. Please try again.');
    } finally {
      setSearchBusy(false);
    }
  };

  const handleAccept = async (request) => {
    try {
      await respondToFriendRequest(request, true);
    } catch (err) {
      console.error('Accept friend request failed:', err);
      setActionError('Could not accept request — check your connection and try again.');
    }
  };
  const handleDecline = async (request) => {
    try {
      await respondToFriendRequest(request, false);
    } catch (err) {
      console.error('Decline friend request failed:', err);
      setActionError('Could not decline request — check your connection and try again.');
    }
  };
  const handleCancel = (request) => cancelFriendRequest(request.id).catch(() => {});
  const handleRemoveFriend = (friendUid, friendName) => {
    setRemovePending({ uid: friendUid, name: friendName });
  };

  const confirmRemove = () => {
    removeFriend(myUid, removePending.uid).catch(() => {});
    setRemovePending(null);
  };

  const goToRoom = async (game, roomCode) => {
    const info = GAME_INFO[game];
    if (!info) return;
    setActionError('');
    try {
      const route = await joinRoomByCode({
        roomCollection: info.collection, gameRoute: info.route,
        code: roomCode, user, displayName: myName,
      });
      navigate(route);
    } catch (err) {
      setActionError(err.message || 'Could not join that game.');
    }
  };

  const handleAcceptInvite = async (invite) => {
    await goToRoom(invite.game, invite.roomCode);
    dismissGameInvite(invite.id).catch(() => {});
  };
  const handleDismissInvite = (invite) => dismissGameInvite(invite.id).catch(() => {});

  const requestCount = incoming.length;

  return (
    <div className="settings-container friends-page">
      <div className="settings-content">
        <h1 className="settings-title">Friends</h1>

        {invites.length > 0 && (
          <div className="settings-section">
            <h2 className="settings-section-label">📬 Mailbox — Game Invites</h2>
            <div className="golf-player-list">
              {invites.map(invite => (
                <div key={invite.id} className="golf-player-item friend-invite-item">
                  <PlayerAvatar uid={invite.fromUid} name={invite.fromName} />
                  <span>
                    <strong>{shortName(invite.fromName)}</strong> invited you to {GAME_INFO[invite.game]?.label || invite.game}
                  </span>
                  <div className="friend-row-actions">
                    <button className="golf-btn primary small" onClick={() => handleAcceptInvite(invite)}>Join</button>
                    <button className="golf-btn small" onClick={() => handleDismissInvite(invite)}>Dismiss</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {actionError && <div className="golf-error">{actionError}</div>}

        {/* Step two ends on this screen. Fixed and pointer-events: none, so
            it cannot swallow a tap on the sub-tabs right under it. */}
        <EggStepToast />
        <div className="friends-subtabs">
          {SUB_TABS.map(t => (
            <button
              key={t.key}
              className={`friends-subtab-btn${subTab === t.key ? ' selected' : ''}`}
              /* Step two of the easter egg — Add, Stats, Requests, Friends,
                 Add. Noted on every tab tap including a re-tap of the one
                 already selected, which the sequence needs: its fifth step is
                 Add again. See src/utils/easterEgg.js. */
              onClick={() => { setSubTab(t.key); noteEggStep(`friends:${t.key}`); }}
            >
              {t.label}
              {t.key === 'requests' && requestCount > 0 && <span className="friends-badge">{requestCount}</span>}
            </button>
          ))}
        </div>

        {subTab === 'friends' && (
          <div className="settings-section">
            {friends.length === 0 ? (
              <div className="golf-info">
                You haven't added any friends yet. Switch to the "Add" tab to find them by friend code.
              </div>
            ) : (
              <div className="golf-player-list">
                {sortedFriends.map(friend => {
                  const online = isOnline(friend.lastSeen);
                  return (
                    <div
                      key={friend.uid}
                      className="golf-player-item friend-row friend-row-clickable"
                      onClick={() => setViewedFriend(friend)}
                    >
                      <span className={`friend-status-dot${online ? ' online' : ''}`} />
                      <PlayerAvatar
                        frame={friend.equipped?.profileFrame}
                        uid={friend.uid}
                        name={friend.displayName || 'Player'}
                      />
                      <span className="friend-row-info">
                        <span className="friend-row-name">{shortName(friend.displayName || 'Player')}</span>
                        <span className="friend-row-status">{formatUserStatus(friend.lastSeen, friend.activeGame)}</span>
                      </span>
                      <div className="friend-row-actions">
                        {dmUnreadByUid.get(friend.uid) > 0 && (
                          <span className="friend-row-chat-badge standalone">
                            {dmUnreadByUid.get(friend.uid) > 9 ? '9+' : dmUnreadByUid.get(friend.uid)}
                          </span>
                        )}
                        <span className="friend-row-chevron" aria-hidden="true">›</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Stats moved here from the Games page, where they sat above the
            games and read as though your record mattered more than playing.
            Friends is where the rest of the who-beat-whom lives, so a record
            belongs next to it — and comparing against a friend is one tab
            away rather than a page away. */}
        {subTab === 'stats' && <StatsPanel />}

        {subTab === 'add' && (
          <div className="settings-section">
            <h2 className="settings-section-label">Your Friend Code</h2>
            {myCode ? (
              <>
                <div className="golf-room-code friend-code-display">{myCode}</div>
                <ShareCodeButton
                  roomId={myCode}
                  gameName="TuttlesGames"
                  shareText={`Add me on TuttlesGames! My friend code is ${myCode} — or just tap this link: ${window.location.origin}${window.location.pathname}#/addfriend/${myCode}`}
                />
              </>
            ) : (
              <div className="golf-info">Generating your friend code...</div>
            )}

            <h2 className="settings-section-label friend-add-label">Add a Friend</h2>
            <input
              className="golf-input"
              maxLength={6}
              placeholder="ABC123"
              value={searchCode}
              onChange={e => { setSearchCode(e.target.value.toUpperCase()); setSearchError(''); setSearchSent(false); }}
              onKeyDown={e => e.key === 'Enter' && handleSendRequest()}
            />
            {searchError && <div className="golf-error">{searchError}</div>}
            {searchSent && <div className="golf-info">Friend request sent!</div>}
            <button
              className="golf-btn primary"
              disabled={searchBusy || searchCode.trim().length < 6}
              onClick={handleSendRequest}
            >
              {searchBusy ? 'Searching...' : 'Send Friend Request'}
            </button>
            <div className="golf-info">
              Ask a friend for their friend code (shown above on their device) to add them.
            </div>
          </div>
        )}

        {subTab === 'requests' && (
          <div className="settings-section">
            <h2 className="settings-section-label">Incoming</h2>
            {incoming.length === 0 ? (
              <div className="golf-info">No incoming requests.</div>
            ) : (
              <div className="golf-player-list">
                {incoming.map(req => (
                  <div key={req.id} className="golf-player-item friend-row">
                    <PlayerAvatar uid={req.fromUid} name={req.fromName} />
                    <span className="friend-row-info">
                      <span className="friend-row-name">{shortName(req.fromName)}</span>
                    </span>
                    <div className="friend-row-actions">
                      <button className="golf-btn primary small" onClick={() => handleAccept(req)}>Accept</button>
                      <button className="golf-btn small" onClick={() => handleDecline(req)}>Decline</button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <h2 className="settings-section-label friend-add-label">Outgoing</h2>
            {outgoing.length === 0 ? (
              <div className="golf-info">No outgoing requests.</div>
            ) : (
              <div className="golf-player-list">
                {outgoing.map(req => (
                  <div key={req.id} className="golf-player-item friend-row">
                    <PlayerAvatar uid={req.toUid} name={req.toName} />
                    <span className="friend-row-info">
                      <span className="friend-row-name">{shortName(req.toName)}</span>
                      <span className="friend-row-status">Pending</span>
                    </span>
                    <div className="friend-row-actions">
                      <button className="golf-btn small" onClick={() => handleCancel(req)}>Cancel</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {removePending && (
        <ConfirmModal
          title="Remove Friend"
          message={`Remove ${shortName(removePending.name)} from your friends list?`}
          actions={[
            { label: 'Remove', className: 'golf-btn danger', onClick: confirmRemove },
            { label: 'Cancel', className: 'golf-btn', onClick: () => setRemovePending(null) },
          ]}
        />
      )}

      {viewedFriend && (
        <FriendProfileModal
          // Remount per person, so the friends list is collapsed again when
          // you open somebody else's card.
          key={viewedFriend.uid}
          friend={viewedFriend}
          me={{ uid: myUid, name: myName }}
          relatedUids={new Set([myUid, ...friendUids, ...pendingUidSet])}
          unread={dmUnreadByUid.get(viewedFriend.uid) || 0}
          onMessage={() => { setChatFriend(viewedFriend); setViewedFriend(null); }}
          onCompare={() => navigate('/my-stats', {
            state: {
              compareUid: viewedFriend.uid,
              compareName: viewedFriend.displayName || 'Player',
              comparePhoto: viewedFriend.photoURL || null,
            },
          })}
          onRemove={() => {
            const friend = viewedFriend;
            setViewedFriend(null);
            handleRemoveFriend(friend.uid, friend.displayName || 'this friend');
          }}
          onClose={() => setViewedFriend(null)}
        />
      )}

      {chatFriend && (
        <DMChatView friend={chatFriend} onClose={() => setChatFriend(null)} />
      )}
    </div>
  );
}
