/**
 * RacerLeaderboard — daily time-trial standings with Global/Friends tabs,
 * tie-aware ranks, and live profile resolution (fresh names/photos + the
 * Founder badge), mirroring the Daily Golf leaderboard.
 */
import { useState, useEffect } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../../../../firebase';
import PlayerAvatar from '../../../../components/PlayerAvatar';
import LoadingDots from '../../../../components/LoadingDots';
import { isAdmin, adminSetUserName } from '../../../../utils/social/admin';
import { sendFriendRequest, listenFriendUids, listenOutgoingRequests } from '../../../../utils/social/friends';
import { setDailyRacerComment } from '../../../../utils/daily/dailyRacer';
import { tagBadgeLabel } from '../../../../utils/economy/customTag';
import { formatRaceTime } from '../utils/physics';

const MAX_COMMENT = 120;

export function CommentBox({ uid, dateStr, initialComment }) {
  const [text,   setText]   = useState(initialComment ?? '');
  const [status, setStatus] = useState(initialComment ? 'saved' : 'idle');

  const handlePost = async () => {
    if (!text.trim()) return;
    setStatus('saving');
    try {
      await setDailyRacerComment(uid, dateStr, text.trim());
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
          placeholder="Try and catch me! 🏎️"
          value={text}
          onChange={e => { setText(e.target.value); setStatus('idle'); }}
          onKeyDown={e => e.key === 'Enter' && handlePost()}
        />
        <button
          className="dg-btn primary"
          style={{ width: 'auto', padding: '10px 16px', flexShrink: 0 }}
          onClick={handlePost}
          disabled={status === 'saving' || !text.trim()}
        >
          {status === 'saving' ? '…' : status === 'saved' ? 'Update' : 'Post'}
        </button>
      </div>
      {status === 'saved' && <p className="dg-saved"   style={{ margin: '2px 0 0' }}>Comment posted!</p>}
      {status === 'error' && <p className="dg-save-error" style={{ margin: '2px 0 0' }}>Failed to post — check your connection.</p>}
    </div>
  );
}

export default function RacerLeaderboard({
  entries, myUid, loaded, timeField = 'timeMs',
  fieldBestSectors: fieldBestSectorsProp, bestPossibleMs: bestPossibleMsProp, fieldBestHolders,
}) {
  const [expandedUid, setExpandedUid] = useState(null);
  const [bestLapExpanded, setBestLapExpanded] = useState(false);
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

  if (!loaded) return <p className="dg-lb-empty"><LoadingDots /></p>;
  if (!entries.length) return <p className="dg-lb-empty">No times yet — set the pace!</p>;

  const shown = lbTab === 'friends'
    ? entries.filter(e => e.uid === myUid || friendUids.includes(e.uid))
    : entries;

  // Purple sector = fastest recorded for that sector across the WHOLE field
  // (not just the friends-filtered view), F1-timing-screen style. When the
  // caller passes combined official+practice bests (so the numbers don't
  // change depending on which board you're viewing), use those instead of
  // computing from just this board's own entries.
  const fieldBestSectors = fieldBestSectorsProp ?? [0, 1, 2].map(i => {
    const vals = entries.map(e => e.sectorMs?.[i]).filter(v => typeof v === 'number');
    return vals.length ? Math.min(...vals) : null;
  });
  const bestPossibleMs = bestPossibleMsProp !== undefined
    ? bestPossibleMsProp
    : (fieldBestSectors.every(v => v != null) ? fieldBestSectors.reduce((a, b) => a + b, 0) : null);

  // DNFs sort to the bottom (their timeMs is a sentinel, see RACER_DNF_SENTINEL_MS
  // in dailyRacer.js) and never get a competitive rank — just a "DNF" badge.
  const ranks = shown.map((e, i) => {
    if (e.dnf) return null;
    return (i > 0 && !shown[i - 1].dnf && e[timeField] === shown[i - 1][timeField]) ? null : i + 1;
  });
  for (let i = 1; i < ranks.length; i++) if (ranks[i] === null && !shown[i].dnf) ranks[i] = ranks[i - 1];
  const rankCounts = ranks.reduce((m, r) => { if (r != null) m[r] = (m[r] ?? 0) + 1; return m; }, {});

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
    } catch {
      // the nudge is a courtesy — a failed one must not look like a failed race
    }
  };

  return (
    <div className="dg-leaderboard">
      {bestPossibleMs != null && (
        <div
          onClick={() => setBestLapExpanded(v => !v)}
          style={{
            textAlign: 'center', fontSize: '0.78rem', color: 'rgba(255,255,255,0.55)',
            marginBottom: 10, padding: '6px 10px', borderRadius: 8, background: 'rgba(178,102,255,0.08)',
            cursor: fieldBestHolders ? 'pointer' : 'default',
          }}
        >
          Best Possible Lap (today's fastest sectors combined): <strong style={{ color: '#c084fc' }}>{formatRaceTime(bestPossibleMs)}</strong>
          {fieldBestHolders && <span style={{ marginLeft: 6, opacity: 0.6 }}>{bestLapExpanded ? '▲' : '▼'}</span>}
          {bestLapExpanded && fieldBestHolders && (
            <div style={{ display: 'flex', justifyContent: 'center', gap: 18, marginTop: 8, cursor: 'default' }} onClick={e => e.stopPropagation()}>
              {fieldBestHolders.map((h, i) => (
                <div key={i} style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: '0.62rem', color: 'rgba(255,255,255,0.4)', fontWeight: 700 }}>SECTOR {i + 1}</div>
                  <div style={{ fontSize: '0.85rem', fontWeight: 800, color: '#c084fc', fontVariantNumeric: 'tabular-nums' }}>
                    {h ? formatRaceTime(h.ms) : '—'}
                  </div>
                  <div style={{ fontSize: '0.68rem', color: 'rgba(255,255,255,0.55)', marginTop: 2 }}>
                    {h ? h.name : '—'}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
        {tabBtn('global', 'Global')}
        {tabBtn('friends', 'Friends')}
      </div>
      {lbTab === 'friends' && !shown.length && (
        <p className="dg-lb-empty">No friends on the board yet — add some from the Global tab!</p>
      )}
      {shown.map((e, i) => {
        const isMe       = e.uid === myUid;
        const isFriend   = friendUids.includes(e.uid);
        const isPending  = pendingUids.includes(e.uid);
        const isDnf      = !!e.dnf;
        const r = ranks[i], tied = !isDnf && rankCounts[r] > 1;
        const hasComment = !!e.comment;
        const hasSectors = Array.isArray(e.sectorMs) && e.sectorMs.length === 3;
        const canExpand = hasComment || hasSectors;
        const isExpanded = expandedUid === e.uid;
        return (
          <div key={e.uid} className="dg-lb-entry">
            <div
              className={`dg-lb-row${isMe ? ' dg-lb-me' : ''}${profiles[e.uid]?.equipped?.profileBanner ? ` pb-banner pb-${profiles[e.uid].equipped.profileBanner}` : ''}`}
              onClick={canExpand ? () => setExpandedUid(isExpanded ? null : e.uid) : undefined}
              style={canExpand ? { cursor: 'pointer' } : undefined}
            >
              <span className="dg-lb-rank">
                {isDnf
                  ? <span style={{ color: '#f87171', fontWeight: 800, fontSize: '0.8em' }}>DNF</span>
                  : r <= 3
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
              <span className="dg-lb-strokes" style={{ fontVariantNumeric: 'tabular-nums', color: isDnf ? '#f87171' : undefined }}>
                {isDnf ? 'DNF' : formatRaceTime(e[timeField])}
              </span>
              {canExpand && <span className="dg-lb-chevron">{isExpanded ? '▲' : '▼'}</span>}
            </div>
            {isExpanded && (
              <div className="dg-lb-breakdown">
                {hasSectors && (
                  <div style={{ display: 'flex', gap: 10, marginBottom: hasComment ? 8 : 0 }}>
                    {e.sectorMs.map((ms, si) => {
                      const isPurple = fieldBestSectors[si] != null && ms <= fieldBestSectors[si];
                      return (
                        <div key={si} style={{ textAlign: 'center' }}>
                          <div style={{ fontSize: '0.62rem', color: 'rgba(255,255,255,0.4)', fontWeight: 700 }}>S{si + 1}</div>
                          <div style={{
                            fontSize: '0.8rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums',
                            color: isPurple ? '#c084fc' : 'rgba(255,255,255,0.75)',
                          }}>
                            {formatRaceTime(ms)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {hasComment && (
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
