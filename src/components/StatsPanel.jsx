/**
 * StatsPanel — your record, rendered inside the Friends page's Stats tab.
 *
 * Stats used to be a card above the games, which put your record in front of
 * the thing the record is about. They live here now: Friends is where the
 * rest of the who-beat-whom is, and comparing against someone is a tap away
 * rather than a page away.
 *
 * The full page (with side-by-side Compare) is still at /my-stats and is
 * still where the ⚖️ deep-links land — this is the same data through the
 * same section definitions in utils/statsView.js, so a stat added there shows
 * up in both without being described twice.
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../firebase';
import { isGuest } from '../utils/social/guest';
import { fetchStats } from '../utils/winStreak';
import { statsSections, perGameRows } from '../utils/statsView';
import { GAME_LABELS } from '../utils/gameInfo';
import LoadingDots from './LoadingDots';
import '../pages/css/MyStatsPage.css';

export default function StatsPanel() {
  const navigate = useNavigate();
  const uid = auth.currentUser?.uid;
  const guest = isGuest(auth.currentUser);
  const [stats, setStats] = useState(null);
  // Decided at init rather than switched off inside the effect: with no uid,
  // or as a guest, there is nothing to fetch and so nothing to wait for.
  const [loading, setLoading] = useState(!!uid && !guest);

  useEffect(() => {
    if (!uid || guest) return undefined;
    let cancelled = false;
    fetchStats(uid)
      .then(s => { if (!cancelled) setStats(s); })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [uid, guest]);

  if (guest) {
    return (
      <div className="golf-info">
        Guests aren't tracked — nothing you play is saved. Make an account and
        your record starts from your next game.
      </div>
    );
  }
  if (loading) return <LoadingDots />;

  const sections = statsSections(stats);
  const games = perGameRows(stats, GAME_LABELS);
  const played = sections.length > 0 || games.length > 0;

  if (!played) {
    return <div className="golf-info">Play a game and your record starts here.</div>;
  }

  return (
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

      {games.length > 0 && (
        <div className="settings-section">
          <h2 className="settings-section-label">By Game</h2>
          {games.map(r => (
            <div className="golf-score-row" key={r.key}>
              <span>{r.label}</span>
              <span><strong>{r.display}</strong></span>
            </div>
          ))}
        </div>
      )}

      {/* Compare needs a friend picker and a second column, which is more
          than a tab wants to be — it stays on the full page. */}
      <button className="stats-compare-btn" onClick={() => navigate('/my-stats')}>
        ⚖️ Compare with a friend
      </button>
    </>
  );
}
