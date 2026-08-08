import { useEffect, useState } from "react";
import { signOut } from "firebase/auth";
import { auth } from "../firebase";
import { useNavigate } from "react-router-dom";
import { getSoundEnabled, setSoundEnabled } from "../utils/preferences";
import { adminListUsers, adminGrantCoins, adminResetBonus, adminResetCoins, canClaimDailyBonus } from "../utils/coins";
import { isAdmin, listenGameStatus, setGameStatus, statusFor, GAME_STATUSES, listenBetaEmails, setBetaEmails } from "../utils/admin";
import { resetDailyGolfScore } from "../utils/dailyGolf";
import { resetDailyRacerTime } from "../utils/dailyRacer";
import "./css/SettingsPage.css";

const ADMIN_GAMES = [
  { key: "golf", label: "Golf" },
  { key: "fivecrowns", label: "Five Crowns" },
  { key: "blackjack", label: "Blackjack" },
  { key: "craps", label: "Craps" },
  { key: "roulette", label: "Roulette" },
  { key: "slots", label: "Tuttle Slot Time" },
  { key: "dailyGolf", label: "Golf (Daily + Weekly)" },
  { key: "dailyRacer", label: "Daily Racer" },
  { key: "dailyWordHunt", label: "Daily Word Hunt" },
  { key: "grandPrix", label: "Grand Prix" },
];

const STATUS_LABELS = {
  enabled: "Enabled",
  "test-all": "Test Mode for All Users",
  "test-admin": "Test Mode for Only Admin",
  disabled: "Disable",
};

const GITHUB_REPO_URL = "https://github.com/JacksonTuttle/Tuttle-sGames";
const FEEDBACK_EMAIL = "jacksontuttlemail@gmail.com";
const FEEDBACK_SUBJECT = "TuttlesGames Feedback";
const FEEDBACK_BODY = "Hey Jackson,\n\n";

export default function SettingsPage() {
  const navigate = useNavigate();
  const [soundOn, setSoundOn] = useState(getSoundEnabled());
  const admin = isAdmin(auth.currentUser);
  const [gameStatus, setGameStatusState] = useState({});
  const [betaEmails, setBetaEmailsState] = useState([]);
  const [betaInput, setBetaInput] = useState('');

  useEffect(() => {
    if (!admin) return;
    return listenGameStatus(setGameStatusState);
  }, [admin]);

  useEffect(() => {
    if (!admin) return;
    return listenBetaEmails(list => { setBetaEmailsState(list); setBetaInput(list.join('\n')); });
  }, [admin]);

  const handleSetGameStatus = (game, status) => {
    setGameStatus(game, status).catch(() => {});
  };

  const handleToggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setSoundEnabled(next);
  };

  // ── Admin: coin management ─────────────────────────────────────────────────
  const [coinUsers, setCoinUsers] = useState(null);   // null until loaded
  const [coinBusy, setCoinBusy] = useState(null);     // uid being updated

  const loadCoinUsers = async () => {
    try { setCoinUsers(await adminListUsers()); } catch { setCoinUsers([]); }
  };

  const handleGrant = async (uid, amount) => {
    setCoinBusy(uid);
    try {
      const coins = await adminGrantCoins(uid, amount);
      setCoinUsers(users => users.map(u => (u.uid === uid ? { ...u, coins } : u)));
    } catch (e) {
      console.error('Admin coin grant failed:', e);
      alert(`Grant failed${e?.code ? ` (${e.code})` : ''} — check Firestore admin rules.`);
    }
    setCoinBusy(null);
  };

  const handleResetBonus = async (uid) => {
    setCoinBusy(uid);
    try {
      await adminResetBonus(uid);
      setCoinUsers(users => users.map(u => (u.uid === uid ? { ...u, lastBonusDate: null } : u)));
    } catch (e) {
      console.error('Admin bonus reset failed:', e);
      alert(`Reset failed${e?.code ? ` (${e.code})` : ''} — check Firestore admin rules.`);
    }
    setCoinBusy(null);
  };

  const handleResetCoins = async (uid, name) => {
    if (!window.confirm(`Reset ${name || 'this player'}'s coins back to 100?`)) return;
    setCoinBusy(uid);
    try {
      const coins = await adminResetCoins(uid);
      setCoinUsers(users => users.map(u => (u.uid === uid ? { ...u, coins } : u)));
    } catch (e) {
      console.error('Admin coin reset failed:', e);
      alert(`Reset failed${e?.code ? ` (${e.code})` : ''} — check Firestore admin rules.`);
    }
    setCoinBusy(null);
  };

  const handleResetGolfScore = async (uid, name) => {
    if (!window.confirm(`Delete ${name || 'this player'}'s Daily Golf score for today? They'll be able to play again.`)) return;
    setCoinBusy(uid);
    const ok = await resetDailyGolfScore(uid);
    if (!ok) alert('Reset failed — check Firestore admin rules.');
    setCoinBusy(null);
  };

  const handleResetRacerTime = async (uid, name) => {
    if (!window.confirm(`Delete ${name || 'this player'}'s Daily Racer time for today? They'll be able to race again.`)) return;
    setCoinBusy(uid);
    const ok = await resetDailyRacerTime(uid);
    if (!ok) alert('Reset failed — check Firestore admin rules.');
    setCoinBusy(null);
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
      navigate("/");
    } catch (error) {
      console.error("Logout error:", error);
    }
  };

  const handleFeedback = () => {
    const subject = encodeURIComponent(FEEDBACK_SUBJECT);
    const body = encodeURIComponent(FEEDBACK_BODY);
    window.location.href = `mailto:${FEEDBACK_EMAIL}?subject=${subject}&body=${body}`;
  };

  return (
    <div className="settings-container">
      <div className="settings-content">
        <h1 className="settings-title">Settings</h1>

        <div className="settings-section">
          <h2 className="settings-section-label">Account</h2>
          <button
            className="settings-item"
            onClick={() => navigate("/edit-profile")}
          >
            Edit Profile
          </button>
          {/* My Stats lived here until v1.70.1.41 — it's now surfaced on the
              Games page instead, where people actually find it. The
              /my-stats route stays (the card and the friends-list ⚖️ button
              both navigate to it). */}
        </div>

        <div className="settings-section">
          <h2 className="settings-section-label">Gameplay</h2>
          <label className="settings-toggle-row" htmlFor="sound-toggle">
            <span>
              <span className="settings-toggle-label">Sound</span>
              <span className="settings-toggle-hint">Play sounds across the whole app — clicks, cards, golf shots &amp; turn alerts</span>
            </span>
            <input
              id="sound-toggle"
              type="checkbox"
              className="settings-toggle-switch"
              checked={soundOn}
              onChange={handleToggleSound}
            />
          </label>
        </div>

        {admin && (
          <div className="settings-section">
            <h2 className="settings-section-label">Admin — Beta Users</h2>
            <div className="settings-toggle-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
              <span className="settings-toggle-hint">
                Beta users can see games set to "Test Mode for Only Admin". One email per line.
              </span>
              <textarea
                value={betaInput}
                onChange={e => setBetaInput(e.target.value)}
                rows={4}
                placeholder="user@example.com"
                style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.15)', borderRadius: 8, color: '#fff', padding: '8px 10px', fontSize: '0.85rem', resize: 'vertical' }}
              />
              <button
                className="admin-status-btn selected"
                onClick={() => {
                  const emails = betaInput.split('\n').map(e => e.trim()).filter(Boolean);
                  setBetaEmails(emails).catch(() => {});
                }}
              >
                Save Beta Users
              </button>
              {betaEmails.length > 0 && (
                <span className="settings-toggle-hint">{betaEmails.length} beta user{betaEmails.length !== 1 ? 's' : ''} currently active</span>
              )}
            </div>
          </div>
        )}

        {admin && (
          <div className="settings-section">
            <h2 className="settings-section-label">Admin — Coins &amp; Daily Scores</h2>
            <div className="settings-toggle-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
              <span className="settings-toggle-hint">
                Grant coins, reset a daily bonus, reset a balance back to 100, or clear an
                individual player's today's Daily Golf score / Daily Racer time so they can replay.
              </span>
              {coinUsers === null ? (
                <button className="admin-status-btn" onClick={loadCoinUsers}>Load Players</button>
              ) : coinUsers.length === 0 ? (
                <span className="settings-toggle-hint">No players found.</span>
              ) : coinUsers.map(u => (
                <div key={u.uid} style={{
                  display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
                  padding: '6px 8px', borderRadius: 8, background: 'rgba(255,255,255,0.04)',
                  opacity: coinBusy === u.uid ? 0.5 : 1,
                }}>
                  <span style={{ flex: 1, minWidth: 90, fontSize: '0.85rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {u.displayName || u.uid.slice(0, 8)}
                  </span>
                  <span style={{ fontSize: '0.8rem', color: 'var(--gold-bright, #f0cf8c)', fontWeight: 700 }}>
                    🪙 {typeof u.coins === 'number' ? u.coins : '—'}
                  </span>
                  <button className="admin-status-btn" disabled={coinBusy === u.uid} onClick={() => handleGrant(u.uid, 100)}>+100</button>
                  <button className="admin-status-btn" disabled={coinBusy === u.uid} onClick={() => handleGrant(u.uid, 1000)}>+1000</button>
                  <button
                    className="admin-status-btn"
                    disabled={coinBusy === u.uid || canClaimDailyBonus(u.lastBonusDate)}
                    title={canClaimDailyBonus(u.lastBonusDate) ? 'Bonus already available' : 'Let them claim +100 again today'}
                    onClick={() => handleResetBonus(u.uid)}
                  >
                    Reset Bonus
                  </button>
                  <button
                    className="admin-status-btn"
                    disabled={coinBusy === u.uid}
                    title="Reset their coin balance back to 100"
                    onClick={() => handleResetCoins(u.uid, u.displayName)}
                  >
                    Reset Coins
                  </button>
                  <button
                    className="admin-status-btn"
                    disabled={coinBusy === u.uid}
                    title="Delete their Daily Golf score for today"
                    onClick={() => handleResetGolfScore(u.uid, u.displayName)}
                  >
                    Reset Golf Score
                  </button>
                  <button
                    className="admin-status-btn"
                    disabled={coinBusy === u.uid}
                    title="Delete their Daily Racer time for today"
                    onClick={() => handleResetRacerTime(u.uid, u.displayName)}
                  >
                    Reset Racer Time
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {admin && (
          <div className="settings-section">
            <h2 className="settings-section-label">Admin — Game Status</h2>
            {ADMIN_GAMES.map(({ key, label }) => (
              <div key={key} className="settings-toggle-row admin-game-row">
                <span>
                  <span className="settings-toggle-label">{label}</span>
                  <span className="settings-toggle-hint">
                    Test Mode for All Users shows everyone the game with a test note. Test Mode for Only
                    Admin and Disable hide the game from everyone but you.
                  </span>
                </span>
                <div className="admin-status-row">
                  {GAME_STATUSES.map(status => (
                    <button
                      key={status}
                      className={`admin-status-btn${statusFor(gameStatus, key) === status ? ' selected' : ''} ${status}`}
                      onClick={() => handleSetGameStatus(key, status)}
                    >
                      {STATUS_LABELS[status]}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="settings-section">
          <h2 className="settings-section-label">About</h2>
          <button className="settings-item" onClick={handleFeedback}>
            Send Feedback
          </button>
          <a
            className="settings-item"
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            View Source on GitHub
          </a>
        </div>
      </div>

      <button className="logout-btn" onClick={handleLogout}>
        Logout
      </button>

      <p className="settings-version">v{__APP_VERSION__}</p>
    </div>
  );
}
