/**
 * MyStatsPage — your own record, plus a side-by-side "Compare" mode against
 * any friend.
 *
 * Both views render from the same section definitions in utils/statsView.js,
 * so a stat only has to be described once to appear in each.
 */
import { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { auth } from '../firebase';
import { fetchStats } from '../utils/winStreak';
import { GAME_LABELS } from '../utils/gameInfo';
import { fetchEquipped } from '../utils/economy/shop';
import { fetchFriendUids, fetchUserProfiles } from '../utils/social/friends';
import { statsSections, perGameRows, compareSections } from '../utils/statsView';
import { useMyPhotoURL } from '../hooks/useMyPhotoURL';
import PlayerAvatar from '../components/PlayerAvatar';
import LoadingDots from '../components/LoadingDots';
import './games/dailyGolf/css/DailyGolf.css';
import './css/SettingsPage.css';
import './css/MyStatsPage.css';


export default function MyStatsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const uid = auth.currentUser?.uid;
  // The Friends page can deep-link straight into a comparison (⚖️ on a row).
  // Pulled apart into primitives so the loader effect below can depend on
  // them directly instead of on a fresh object identity every render.
  const compareUid = location.state?.compareUid || null;
  const compareName = location.state?.compareName || 'Player';
  const comparePhoto = location.state?.comparePhoto || null;

  // Profile photos live on users/{uid}.photoURL in Firestore, which is what
  // fetchUserProfiles reads for the rival. auth.currentUser.photoURL is a
  // separate Firebase Auth field this app never writes, so reading my own
  // avatar from there rendered a blank next to a friend's real picture.
  const [myPhotoURL] = useMyPhotoURL(uid);
  const [myFrame, setMyFrame] = useState(null);
  useEffect(() => {
    if (!uid) return undefined;
    let cancelled = false;
    fetchEquipped(uid).then(eq => { if (!cancelled) setMyFrame(eq.profileFrame || null); }).catch(() => {});
    return () => { cancelled = true; };
  }, [uid]);

  const [stats, setStats] = useState(null);
  const [friends, setFriends] = useState(null);       // [{ uid, displayName, photoURL }]
  const [picking, setPicking] = useState(false);      // friend-picker open
  const [rival, setRival] = useState(null);           // { profile, stats } | null
  const [rivalLoading, setRivalLoading] = useState(!!compareUid);

  useEffect(() => {
    if (!uid) return undefined;
    let cancelled = false;
    fetchStats(uid).then(s => { if (!cancelled) setStats(s); });
    return () => { cancelled = true; };
  }, [uid]);

  // Deep-linked comparison: load that friend's stats immediately.
  useEffect(() => {
    if (!compareUid) return undefined;
    let cancelled = false;
    fetchStats(compareUid)
      .then(s => {
        if (cancelled) return;
        setRival({
          profile: { uid: compareUid, displayName: compareName, photoURL: comparePhoto },
          stats: s,
        });
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setRivalLoading(false); });
    return () => { cancelled = true; };
  }, [compareUid, compareName, comparePhoto]);

  // Friend list is only needed once Compare is tapped — fetched lazily there.
  const openPicker = async () => {
    setPicking(true);
    if (friends) return;
    try {
      const uids = await fetchFriendUids(uid);
      // fetchUserProfiles returns an array of { uid, ...doc } — key it so the
      // list keeps the friend order rather than Firestore's chunked order.
      const byUid = Object.fromEntries((await fetchUserProfiles(uids)).map(p => [p.uid, p]));
      setFriends(uids.map(u => ({
        uid: u,
        displayName: byUid[u]?.displayName || 'Player',
        photoURL: byUid[u]?.photoURL || null,
        frame: byUid[u]?.equipped?.profileFrame || null,
      })).sort((a, b) => a.displayName.localeCompare(b.displayName)));
    } catch {
      setFriends([]);
    }
  };

  const pickFriend = async (f) => {
    setPicking(false);
    setRivalLoading(true);
    try {
      const s = await fetchStats(f.uid);
      setRival({ profile: f, stats: s });
    } catch {
      setRival(null);
    }
    setRivalLoading(false);
  };

  const myName = auth.currentUser?.displayName || 'You';
  const comparing = !!rival;
  const sections = stats ? statsSections(stats) : [];
  const gameRows = stats ? perGameRows(stats, GAME_LABELS) : [];
  const cmp = comparing ? compareSections(stats, rival.stats) : [];

  return (
    <div className="settings-container settings-standalone">
      <div className="settings-content">
        {/* Named so the desktop grid can span it. Unclassed, it was just the
            first grid item — so on a wide screen the page title sat in column
            one with "Compare with a friend" beside it in column two, reading
            as a card rather than as the top of the page. */}
        <div className="settings-pagehead"
          style={{ display: 'flex', alignItems: 'center', marginBottom: 20 }}>
          <button
            onClick={() => navigate('/home')}
            aria-label="Back"
            style={{ background: 'none', border: 'none', color: 'white', fontSize: 22, cursor: 'pointer', padding: '0 12px 0 0', lineHeight: 1 }}
          >
            &#8592;
          </button>
          <h1 className="settings-title" style={{ margin: 0 }}>
            {comparing ? 'Compare Stats' : 'My Stats'}
          </h1>
        </div>

        {!stats ? (
          <div className="golf-info"><LoadingDots /></div>
        ) : (
          <>
            {/* ── COMPARE CONTROL ── */}
            {!comparing ? (
              <button className="stats-compare-btn" onClick={openPicker}>
                ⚖️ Compare with a friend
              </button>
            ) : (
              <div className="stats-compare-head">
                <div className="stats-compare-who">
                  <PlayerAvatar name={myName} photoURL={myPhotoURL} frame={myFrame} className="stats-cmp-avatar" />
                  <span>{myName}</span>
                </div>
                <span className="stats-vs">VS</span>
                <div className="stats-compare-who">
                  <PlayerAvatar name={rival.profile.displayName} photoURL={rival.profile.photoURL} frame={rival.profile.frame} className="stats-cmp-avatar" />
                  <span>{rival.profile.displayName}</span>
                </div>
                <button aria-label="Close" className="stats-compare-exit" onClick={() => setRival(null)}>✕</button>
              </div>
            )}

            {rivalLoading && <div className="golf-info"><LoadingDots /></div>}

            {/* ── FRIEND PICKER ── */}
            {picking && (
              <div className="stats-picker-overlay" onClick={() => setPicking(false)}>
                <div className="stats-picker" onClick={e => e.stopPropagation()}>
                  <h2 className="settings-section-label" style={{ marginTop: 0 }}>Compare with…</h2>
                  {!friends ? (
                    <div className="golf-info"><LoadingDots /></div>
                  ) : friends.length === 0 ? (
                    <p className="dg-lb-empty">
                      No friends yet — add some from a leaderboard or the Friends page first!
                    </p>
                  ) : (
                    friends.map(f => (
                      <button key={f.uid} className="stats-picker-row" onClick={() => pickFriend(f)}>
                        <PlayerAvatar name={f.displayName} photoURL={f.photoURL} frame={f.frame} className="stats-cmp-avatar" />
                        <span>{f.displayName}</span>
                      </button>
                    ))
                  )}
                  <button className="stats-picker-cancel" onClick={() => setPicking(false)}>Cancel</button>
                </div>
              </div>
            )}

            {/* ── COMPARE VIEW ── */}
            {comparing && !rivalLoading && cmp.map(sec => (
              <div className="settings-section" key={sec.key}>
                <h2 className="settings-section-label">{sec.label}</h2>
                {sec.rows.map(r => (
                  <div className="stats-cmp-row" key={r.key}>
                    <span className={`stats-cmp-val${r.winner === 'mine' ? ' win' : ''}`}>{r.mineDisplay}</span>
                    <span className="stats-cmp-label">{r.label}</span>
                    <span className={`stats-cmp-val${r.winner === 'theirs' ? ' win' : ''}`}>{r.theirsDisplay}</span>
                  </div>
                ))}
              </div>
            ))}

            {/* ── SOLO VIEW ── */}
            {!comparing && (
              <>
                {sections.map(sec => (
                  <div className="settings-section" key={sec.key}>
                    <h2 className="settings-section-label">{sec.label}</h2>
                    {sec.rows.map(r => (
                      <div className="golf-score-row" key={r.key}>
                        <span>{r.label}</span>
                        <span><strong>{r.display ?? r.value ?? '—'}</strong></span>
                      </div>
                    ))}
                  </div>
                ))}

                {gameRows.length > 0 && (
                  <div className="settings-section">
                    <h2 className="settings-section-label">By Game</h2>
                    {gameRows.map(r => (
                      <div className="golf-score-row" key={r.key}>
                        <span>{r.label}</span>
                        <span><strong>{r.display}</strong></span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
