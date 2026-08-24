/**
 * WordHuntLeaderboard — daily standings with Global/Friends tabs,
 * tie-aware ranks, and live profile resolution (fresh names/photos,
 * Founder + equipped-tag badges), adapted from RacerLeaderboard with the
 * racing-specific parts (sectors, DNFs, best-possible-lap) stripped.
 * Right side shows points with the word count beneath.
 */
import { useState, useEffect, useMemo } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../../../../firebase';
import PlayerAvatar from '../../../../components/PlayerAvatar';
import LoadingDots from '../../../../components/LoadingDots';
import { isAdmin, adminSetUserName } from '../../../../utils/social/admin';
import { sendFriendRequest, listenFriendUids, listenOutgoingRequests } from '../../../../utils/social/friends';
import { tagBadgeLabel } from '../../../../utils/economy/customTag';
import { finderCounts, displayWords } from '../utils/leaderboardWords';

/**
 * `canReveal` — whether the viewer may see players' found-word lists:
 * true once they've finished today's hunt themselves (or for past days,
 * whose boards have expired). Until then rows don't expand, so the day's
 * answers aren't spoiled before you've played.
 */
export default function WordHuntLeaderboard({ entries, myUid, loaded, canReveal = false }) {
  const [friendUids,  setFriendUids]  = useState([]);
  const [pendingUids, setPendingUids] = useState([]);
  const [lbTab,       setLbTab]       = useState('global');
  const [profiles,    setProfiles]    = useState({});
  const [expandedUid, setExpandedUid] = useState(null);

  useEffect(() => {
    if (!myUid) return;
    const unsubF = listenFriendUids(myUid, setFriendUids);
    const unsubP = listenOutgoingRequests(myUid, reqs => setPendingUids(reqs.map(r => r.toUid)));
    return () => { unsubF(); unsubP(); };
  }, [myUid]);

  useEffect(() => {
    let alive = true;
    Promise.all(entries.map(async e => {
      try {
        const s = await getDoc(doc(db, 'users', e.uid));
        return [e.uid, s.exists() ? s.data() : {}];
      } catch { return [e.uid, {}]; }
    })).then(pairs => { if (alive) setProfiles(Object.fromEntries(pairs)); });
    return () => { alive = false; };
  }, [entries]);

  /**
   * Who found what, over the WHOLE field — `entries`, not the filtered tab.
   *
   * "Nobody else found it" has to mean nobody at all. Counted against the
   * Friends tab it would mean "nobody else among my friends", so switching
   * tabs would repaint half of somebody's list purple without a word of theirs
   * changing.
   */
  const finders = useMemo(() => finderCounts(entries), [entries]);

  if (!loaded) return <p className="dg-lb-empty"><LoadingDots /></p>;
  if (!entries.length) return <p className="dg-lb-empty">No scores yet — set the bar!</p>;

  const shown = lbTab === 'friends'
    ? entries.filter(e => e.uid === myUid || friendUids.includes(e.uid))
    : entries;

  // Tie-aware ranks: equal points share the better rank.
  const ranks = shown.map((e, i) =>
    (i > 0 && e.points === shown[i - 1].points) ? null : i + 1);
  for (let i = 1; i < ranks.length; i++) if (ranks[i] === null) ranks[i] = ranks[i - 1];
  const rankCounts = ranks.reduce((m, r) => { m[r] = (m[r] ?? 0) + 1; return m; }, {});

  const amAdmin = isAdmin(auth.currentUser);
  const medals = ['🥇', '🥈', '🥉'];

  const tabBtn = (key, label) => (
    <button
      onClick={() => setLbTab(key)}
      style={{
        flex: 1, padding: '8px 0', borderRadius: 8, cursor: 'pointer',
        fontSize: '0.82rem', fontWeight: 700,
        background: lbTab === key ? 'rgba(74,222,128,0.16)' : 'rgba(255,255,255,0.05)',
        border: `1px solid ${lbTab === key ? 'rgba(74,222,128,0.4)' : 'rgba(255,255,255,0.1)'}`,
        color: lbTab === key ? '#4ade80' : 'rgba(255,255,255,0.55)',
      }}
    >
      {label}
    </button>
  );

  const handleAdminRename = async (ev, e) => {
    ev.stopPropagation();
    const current = profiles[e.uid]?.displayName || e.name;
    const next = window.prompt(`Admin: new name for ${current}`, current);
    if (!next || !next.trim() || next.trim() === current) return;
    try {
      await adminSetUserName(e.uid, next.trim());
      setProfiles(prev => ({ ...prev, [e.uid]: { ...prev[e.uid], displayName: next.trim() } }));
    } catch { alert('Rename failed — check Firestore admin rules.'); }
  };

  const handleAddFriend = async (ev, e) => {
    ev.stopPropagation();
    const me = auth.currentUser;
    if (!me) return;
    try {
      await sendFriendRequest({
        fromUid: me.uid,
        fromName: me.displayName || 'Player',
        fromPhotoURL: me.photoURL || null,
        toUid: e.uid,
        toName: e.name,
        toPhotoURL: e.photoURL || null,
      });
    } catch { /* best-effort */ }
  };

  return (
    <div className="dg-leaderboard">
      <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
        {tabBtn('global', 'Global')}
        {tabBtn('friends', 'Friends')}
      </div>
      {lbTab === 'friends' && !shown.length && (
        <p className="dg-lb-empty">No friends on the board yet — add some from the Global tab!</p>
      )}
      {shown.map((e, i) => {
        const isMe      = e.uid === myUid;
        const isFriend  = friendUids.includes(e.uid);
        const isPending = pendingUids.includes(e.uid);
        const r = ranks[i], tied = rankCounts[r] > 1;
        const canExpand = canReveal && Array.isArray(e.foundWords) && e.foundWords.length > 0;
        const isExpanded = expandedUid === e.uid;
        return (
          <div key={e.uid} className="dg-lb-entry">
            <div
              className={`dg-lb-row${isMe ? ' dg-lb-me' : ''}${profiles[e.uid]?.equipped?.profileBanner ? ` pb-banner pb-${profiles[e.uid].equipped.profileBanner}` : ''}`}
              onClick={canExpand ? () => setExpandedUid(isExpanded ? null : e.uid) : undefined}
              style={canExpand ? { cursor: 'pointer' } : undefined}
            >
              <span className="dg-lb-rank">
                {r <= 3
                  ? <>{medals[r - 1]}{tied && <small style={{ fontSize: '0.6em', marginLeft: 1 }}>T{r}</small>}</>
                  : (tied ? `T${r}` : `#${r}`)}
              </span>
              <PlayerAvatar
                frame={profiles[e.uid]?.equipped?.profileFrame}
                name={profiles[e.uid]?.displayName || e.name}
                photoURL={profiles[e.uid]?.photoURL ?? e.photoURL}
                className="dg-lb-avatar"
              />
              <span className="dg-lb-name">
                {profiles[e.uid]?.displayName || e.name}
                {profiles[e.uid]?.founder && (
                  <span style={{
                    marginLeft: 6, padding: '1px 6px', borderRadius: 5,
                    fontSize: '0.55rem', fontWeight: 800, letterSpacing: '0.06em',
                    background: 'rgba(250,204,21,0.18)', border: '1px solid rgba(250,204,21,0.45)',
                    color: '#fde047', verticalAlign: 'middle',
                  }}>FOUNDER</span>
                )}
                {(() => {
                  // Catalogue tag or a player's own approved custom one —
                  // tagBadgeLabel resolves both, so no screen needs to know
                  // which kind it is looking at.
                  const label = tagBadgeLabel(profiles[e.uid]?.equipped?.tag);
                  return label && (
                    <span style={{
                      marginLeft: 6, padding: '1px 6px', borderRadius: 5,
                      fontSize: '0.55rem', fontWeight: 800, letterSpacing: '0.06em',
                      background: 'rgba(192,132,252,0.18)', border: '1px solid rgba(192,132,252,0.5)',
                      color: '#c084fc', verticalAlign: 'middle',
                    }}>{label}</span>
                  );
                })()}
                {amAdmin && (
                  <button
                    onClick={(ev) => handleAdminRename(ev, e)}
                    title="Admin: rename player"
                    style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '0.72rem', padding: '0 4px', opacity: 0.55 }}
                  >
                    ✏️
                  </button>
                )}
              </span>
              {!isMe && !isFriend && (
                <button
                  className={`dg-lb-add${isPending ? ' sent' : ''}`}
                  onClick={(ev) => handleAddFriend(ev, e)}
                  disabled={isPending}
                >
                  {isPending ? 'Sent' : 'Add'}
                </button>
              )}
              <span className="dg-lb-strokes" style={{ fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>
                <span style={{ display: 'block', fontWeight: 800 }}>{(e.points ?? 0).toLocaleString()}</span>
                <span style={{ display: 'block', fontSize: '0.62rem', color: 'rgba(255,255,255,0.45)', fontWeight: 600 }}>
                  {e.words ?? 0} word{e.words === 1 ? '' : 's'}
                </span>
              </span>
              {canExpand && <span className="dg-lb-chevron">{isExpanded ? '▲' : '▼'}</span>}
            </div>
            {isExpanded && (() => {
              const rows = displayWords(e.foundWords, finders);
              const mine = rows.filter(r => r.unique).length;
              return (
                <div className="dg-lb-breakdown">
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {rows.map(r => (
                      <span
                        key={r.word}
                        className={`wh-found-chip${r.unique ? ' wh-found-only' : ''}`}
                        title={r.unique ? 'Nobody else found this one' : undefined}
                      >
                        {r.word}
                      </span>
                    ))}
                  </div>
                  {/* Purple means nothing unless it is said once. */}
                  {mine > 0 && (
                    <div style={{ marginTop: 8, fontSize: '0.66rem', color: 'rgba(255,255,255,0.45)' }}>
                      <span className="wh-found-chip wh-found-only wh-found-key">A word</span>
                      {' '}nobody else found — {mine} of {rows.length}.
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        );
      })}
    </div>
  );
}
