import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../firebase';
import { fetchStats } from '../utils/winStreak';
import { formatPlaytime } from '../utils/format';
import LoadingDots from '../components/LoadingDots';
import './css/SettingsPage.css';

const GAME_LABELS = { golf: 'Golf', fivecrowns: 'Five Crowns' };

export default function MyStatsPage() {
  const navigate = useNavigate();
  const uid = auth.currentUser?.uid;
  const [stats, setStats] = useState(null);

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    fetchStats(uid).then(s => { if (!cancelled) setStats(s); });
    return () => { cancelled = true; };
  }, [uid]);

  const games = stats?.games || {};
  const totals = Object.values(games).reduce((acc, g) => ({
    wins: acc.wins + (g.wins || 0),
    losses: acc.losses + (g.losses || 0),
  }), { wins: 0, losses: 0 });
  const played = totals.wins + totals.losses;
  const winRate = played > 0 ? Math.round((totals.wins / played) * 100) : 0;

  return (
    <div className="settings-container">
      <div className="settings-content">
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 26 }}>
          <button
            onClick={() => navigate('/home')}
            aria-label="Back"
            style={{ background: 'none', border: 'none', color: 'white', fontSize: 22, cursor: 'pointer', padding: '0 12px 0 0', lineHeight: 1 }}
          >
            &#8592;
          </button>
          <h1 className="settings-title" style={{ margin: 0 }}>My Stats</h1>
        </div>

        {!stats ? (
          <div className="golf-info"><LoadingDots /></div>
        ) : (
          <>
            <div className="settings-section">
              <h2 className="settings-section-label">Win Streak</h2>
              <div className="golf-score-row">
                <span>🔥 Current Streak</span>
                <span><strong>{stats.winStreak}</strong></span>
              </div>
              <div className="golf-score-row">
                <span>🏆 Longest Streak</span>
                <span><strong>{stats.longestWinStreak}</strong></span>
              </div>
              <div className="golf-score-row">
                <span>⏱️ Time Played</span>
                <span><strong>{formatPlaytime(stats.totalPlaySeconds)}</strong></span>
              </div>
            </div>

            <div className="settings-section">
              <h2 className="settings-section-label">Overall Record</h2>
              <div className="golf-score-row">
                <span>Games Played</span>
                <span><strong>{played}</strong></span>
              </div>
              <div className="golf-score-row">
                <span>Wins</span>
                <span><strong>{totals.wins}</strong></span>
              </div>
              <div className="golf-score-row">
                <span>Losses</span>
                <span><strong>{totals.losses}</strong></span>
              </div>
              <div className="golf-score-row">
                <span>Win Rate</span>
                <span><strong>{winRate}%</strong></span>
              </div>
            </div>

            {Object.keys(games).length > 0 && (
              <div className="settings-section">
                <h2 className="settings-section-label">By Game</h2>
                {Object.entries(games).map(([key, g]) => (
                  <div className="golf-score-row" key={key}>
                    <span>{GAME_LABELS[key] || key}</span>
                    <span><strong>{g.wins || 0}W</strong> – {g.losses || 0}L</span>
                  </div>
                ))}
              </div>
            )}

            {stats.dailyGolf && stats.dailyGolf.played > 0 && (
              <div className="settings-section">
                <h2 className="settings-section-label">Golf — Daily</h2>
                <div className="golf-score-row">
                  <span>Rounds Played</span>
                  <span><strong>{stats.dailyGolf.played}</strong></span>
                </div>
                {stats.dailyGolf.best !== null && (
                  <div className="golf-score-row">
                    <span>Best Round</span>
                    <span><strong>{stats.dailyGolf.best}</strong>{typeof stats.dailyGolf.bestToPar === 'number' && (
                      <> ({stats.dailyGolf.bestToPar === 0 ? 'E' : stats.dailyGolf.bestToPar > 0 ? `+${stats.dailyGolf.bestToPar}` : stats.dailyGolf.bestToPar})</>
                    )}</span>
                  </div>
                )}
                <div className="golf-score-row">
                  <span>🥇 Daily Wins</span>
                  <span><strong>{stats.dailyGolf.wins}</strong></span>
                </div>
                <div className="golf-score-row">
                  <span>🥈 Runner-ups</span>
                  <span><strong>{stats.dailyGolf.runnerUps}</strong></span>
                </div>
                <div className="golf-score-row">
                  <span>🥉 Third Places</span>
                  <span><strong>{stats.dailyGolf.thirds}</strong></span>
                </div>
              </div>
            )}

            {stats.dailyRacer && (stats.dailyRacer.wins + stats.dailyRacer.runnerUps + stats.dailyRacer.thirds) > 0 && (
              <div className="settings-section">
                <h2 className="settings-section-label">Daily Time Trial</h2>
                <div className="golf-score-row">
                  <span>🥇 Daily Wins</span>
                  <span><strong>{stats.dailyRacer.wins}</strong></span>
                </div>
                <div className="golf-score-row">
                  <span>🥈 Runner-ups</span>
                  <span><strong>{stats.dailyRacer.runnerUps}</strong></span>
                </div>
                <div className="golf-score-row">
                  <span>🥉 Third Places</span>
                  <span><strong>{stats.dailyRacer.thirds}</strong></span>
                </div>
              </div>
            )}

            {stats.dailyWordHunt && (stats.dailyWordHunt.wins + stats.dailyWordHunt.runnerUps + stats.dailyWordHunt.thirds) > 0 && (
              <div className="settings-section">
                <h2 className="settings-section-label">Daily Word Hunt</h2>
                <div className="golf-score-row">
                  <span>🥇 Daily Wins</span>
                  <span><strong>{stats.dailyWordHunt.wins}</strong></span>
                </div>
                <div className="golf-score-row">
                  <span>🥈 Runner-ups</span>
                  <span><strong>{stats.dailyWordHunt.runnerUps}</strong></span>
                </div>
                <div className="golf-score-row">
                  <span>🥉 Third Places</span>
                  <span><strong>{stats.dailyWordHunt.thirds}</strong></span>
                </div>
              </div>
            )}

            {stats.grandPrix && stats.grandPrix.races > 0 && (
              <div className="settings-section">
                <h2 className="settings-section-label">Grand Prix</h2>
                <div className="golf-score-row">
                  <span>🏁 Races</span>
                  <span><strong>{stats.grandPrix.races}</strong></span>
                </div>
                <div className="golf-score-row">
                  <span>🥇 Wins</span>
                  <span><strong>{stats.grandPrix.wins}</strong></span>
                </div>
                <div className="golf-score-row">
                  <span>🏆 Podiums (Top 3)</span>
                  <span><strong>{stats.grandPrix.podiums}</strong></span>
                </div>
                <div className="golf-score-row">
                  <span>Win Rate</span>
                  <span><strong>{Math.round((stats.grandPrix.wins / stats.grandPrix.races) * 100)}%</strong></span>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
