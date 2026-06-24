import { useEffect, useState } from "react";
import { signOut } from "firebase/auth";
import { auth } from "../firebase";
import { useNavigate } from "react-router-dom";
import { getTurnAlertEnabled, setTurnAlertEnabled } from "../utils/preferences";
import { isAdmin, listenGameStatus, setGameStatus, statusFor, GAME_STATUSES, listenBetaEmails, setBetaEmails } from "../utils/admin";
import "./css/SettingsPage.css";

const ADMIN_GAMES = [
  { key: "golf", label: "Golf" },
  { key: "fivecrowns", label: "Five Crowns" },
  { key: "blackjack", label: "Blackjack" },
  { key: "dailyGolf", label: "Daily Golf" },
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
  const [turnAlertOn, setTurnAlertOn] = useState(getTurnAlertEnabled());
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

  const handleToggleTurnAlert = () => {
    const next = !turnAlertOn;
    setTurnAlertOn(next);
    setTurnAlertEnabled(next);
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
          <button
            className="settings-item"
            onClick={() => navigate("/my-stats")}
          >
            My Stats
          </button>
        </div>

        <div className="settings-section">
          <h2 className="settings-section-label">Gameplay</h2>
          <label className="settings-toggle-row" htmlFor="turn-alert-toggle">
            <span>
              <span className="settings-toggle-label">Turn alert</span>
              <span className="settings-toggle-hint">Vibrate &amp; play a sound when it's your turn</span>
            </span>
            <input
              id="turn-alert-toggle"
              type="checkbox"
              className="settings-toggle-switch"
              checked={turnAlertOn}
              onChange={handleToggleTurnAlert}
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
