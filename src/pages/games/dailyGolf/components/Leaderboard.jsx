/**
 * Leaderboard — the Daily Golf leaderboard with Global/Friends tabs,
 * tour-style tie ranks (T1, T2, …), live profile resolution (fresh
 * names/photos/founder badge from users/{uid}), admin rename, and the
 * per-entry scorecard breakdown. Also exports CommentBox.
 */
import { useState, useEffect } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../../../../firebase';
import PlayerAvatar from '../../../../components/PlayerAvatar';
import { isAdmin, adminSetUserName } from '../../../../utils/admin';
import { sendFriendRequest, listenFriendUids, listenOutgoingRequests } from '../../../../utils/friends';
import { setDailyGolfComment } from '../../../../utils/dailyGolf';
import { chipClass } from '../utils/scoring';

const MAX_COMMENT = 120;

export function CommentBox({ uid, dateStr, initialComment }) {
  const [text,   setText]   = useState(initialComment ?? '');
  const [status, setStatus] = useState(initialComment ? 'saved' : 'idle');

  const handlePost = async () => {
    if (!text.trim()) return;
    setStatus('saving');
    try {
      await setDailyGolfComment(uid, dateStr, text.trim());
      setStatus('saved');
    } catch {
      setStatus('error');
    }
  };

  return (
    <div className="dg-comment-box">
      <div className="dg-comment-label">Leave a message on the leaderboard</div>
      <div className="dg-comment-input-row">
        <input
          className="dg-comment-input"
          maxLength={MAX_COMMENT}
          placeholder="Oh no way y'all are beating that! 🔥"
          value={text}
          onChange={e => { setText(e.target.value); setStatus('idle'); }}
          onKeyDown={e => e.key === 'Enter' && handlePost()}
        />
        <button
          className="dg-btn primary w-auto shrink-0 px-4 py-2.5"
          onClick={handlePost}
          disabled={status === 'saving' || !text.trim()}
        >
          {status === 'saving' ? '…' : status === 'saved' ? 'Update' : 'Post'}
        </button>
      </div>
      {status === 'saved' && <p className="dg-saved mt-0.5 mb-0">Comment posted!</p>}
      {status === 'error' && <p className="dg-save-error mt-0.5 mb-0">Failed to post — check your connection.</p>}
    </div>
  );
}

export default function Leaderboard({ entries, myUid, loaded, todayHoles }) {
  const [expandedUid, setExpandedUid] = useState(null);
  const [friendUids,  setFriendUids]  = useState([]);
  const [pendingUids, setPendingUids] = useState([]);
  const [lbTab,       setLbTab]       = useState('global');
  const [profiles,    setProfiles]    = useState({});

  useEffect(() => {
    if (!myUid) return;
    const unsubF = listenFriendUids(myUid, setFriendUids);
    const unsubP = listenOutgoingRequests(myUid, reqs => setPendingUids(reqs.map(r => r.toUid)));
    return () => { unsubF(); unsubP(); };
  }, [myUid]);

  // Resolve fresh profiles from users/{uid} — score docs freeze name/photo at
  // submit time, so renames and new pictures wouldn't show otherwise. Also
  // carries the founder flag for the badge.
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

  if (!loaded) return <p className="dg-lb-empty">Loading…</p>;
  if (!entries.length) return <p className="dg-lb-empty">No scores yet — be the first!</p>;

  const shown = lbTab === 'friends'
    ? entries.filter(e => e.uid === myUid || friendUids.includes(e.uid))
    : entries;

  // Tour-style ranks: tied stroke totals share a rank, shown as T1, T2, ...
  const ranks = shown.map((e, i) =>
    i > 0 && e.totalStrokes === shown[i - 1].totalStrokes ? null : i + 1);
  for (let i = 1; i < ranks.length; i++) if (ranks[i] === null) ranks[i] = ranks[i - 1];
  const rankCounts = ranks.reduce((m, r) => { m[r] = (m[r] ?? 0) + 1; return m; }, {});

  const tabBtn = (key, label) => (
    <button
      onClick={() => setLbTab(key)}
      className={`flex-1 py-2 rounded-lg cursor-pointer text-[0.82rem] font-bold border ${
        lbTab === key
          ? 'bg-green-400/15 border-green-400/40 text-green-400'
          : 'bg-white/5 border-white/10 text-white/55'
      }`}
    >
      {label}
    </button>
  );

  const amAdmin = isAdmin(auth.currentUser);

  const handleAdminRename = async (ev, e) => {
    ev.stopPropagation();
    const current = profiles[e.uid]?.displayName || e.name;
    const next = window.prompt(`Admin: new name for ${current}`, current);
    if (!next || !next.trim() || next.trim() === current) return;
    try {
      await adminSetUserName(e.uid, next.trim());
      setProfiles(prev => ({ ...prev, [e.uid]: { ...prev[e.uid], displayName: next.trim() } }));
    } catch {
      alert('Rename failed — make sure Firestore rules allow admin updates to users docs.');
    }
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
    } catch {}
  };

  const medals = ['🥇', '🥈', '🥉'];

  return (
    <div className="dg-leaderboard">
      <div className="flex gap-2 mb-2.5">
        {tabBtn('global', 'Global')}
        {tabBtn('friends', 'Friends')}
      </div>
      {lbTab === 'friends' && !shown.length && (
        <p className="dg-lb-empty">No friends on the board yet — add some from the Global tab!</p>
      )}
      {shown.map((e, i) => {
        const rel = e.scoreToPar === 0 ? 'E' : e.scoreToPar > 0 ? `+${e.scoreToPar}` : `${e.scoreToPar}`;
        const isMe       = e.uid === myUid;
        const isFriend   = friendUids.includes(e.uid);
        const isPending  = pendingUids.includes(e.uid);
        const isExpanded = expandedUid === e.uid;
        return (
          <div key={e.uid} className="dg-lb-entry">
            <div
              className={`dg-lb-row${isMe ? ' dg-lb-me' : ''}`}
              onClick={() => setExpandedUid(isExpanded ? null : e.uid)}
            >
              <span className="dg-lb-rank">
                {(() => {
                  const r = ranks[i], tied = rankCounts[r] > 1;
                  if (r <= 3) return <>{medals[r - 1]}{tied && <small className="text-[0.6em] ml-px">T{r}</small>}</>;
                  return tied ? `T${r}` : `#${r}`;
                })()}
              </span>
              <PlayerAvatar
                name={profiles[e.uid]?.displayName || e.name}
                photoURL={profiles[e.uid]?.photoURL ?? e.photoURL}
                className="dg-lb-avatar"
              />
              <span className="dg-lb-name">
                {profiles[e.uid]?.displayName || e.name}
                {profiles[e.uid]?.founder && (
                  <span className="ml-1.5 px-1.5 rounded-[5px] text-[0.55rem] font-extrabold tracking-[0.06em] bg-yellow-300/20 border border-yellow-300/45 text-yellow-300 align-middle">
                    FOUNDER
                  </span>
                )}
                {amAdmin && (
                  <button
                    onClick={(ev) => handleAdminRename(ev, e)}
                    title="Admin: rename player"
                    className="bg-transparent border-0 cursor-pointer text-[0.72rem] px-1 opacity-55"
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
                  title={isPending ? 'Request sent' : 'Add friend'}
                >
                  {isPending ? 'Sent' : 'Add'}
                </button>
              )}
              <span className="dg-lb-strokes">{e.totalStrokes}</span>
              <span className={`dg-lb-rel ${e.scoreToPar < 0 ? 'under' : e.scoreToPar === 0 ? 'even' : 'over'}`}>
                {rel}
              </span>
              <span className="dg-lb-chevron">{isExpanded ? '▲' : '▼'}</span>
            </div>
            {isExpanded && (
              <div className="dg-lb-breakdown">
                {e.holeStrokes?.map((s, hi) => {
                  const par = todayHoles?.[hi]?.par ?? 3;
                  const cc = chipClass(s, par);
                  return (
                    <div key={hi} className={`dg-lb-hole-chip ${cc}`}>
                      <span className="dg-lb-hole-num">H{hi + 1}</span>
                      <span className="dg-lb-hole-val">{s}</span>
                    </div>
                  );
                })}
                {e.comment && (
                  <div className="dg-lb-comment">
                    <span className="dg-lb-comment-icon">💬</span>
                    <span className="dg-lb-comment-text">{e.comment}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
