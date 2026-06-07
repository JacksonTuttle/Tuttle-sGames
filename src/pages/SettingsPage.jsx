import { signOut } from "firebase/auth";
import { auth } from "../firebase";
import { useNavigate } from "react-router-dom";
import "./css/SettingsPage.css";

const FEEDBACK_EMAIL = "jacksontuttlemail@gmail.com";
const FEEDBACK_SUBJECT = "TuttlesGames Feedback";
const FEEDBACK_BODY = "Hey Jackson,\n\n";

export default function SettingsPage() {
  const navigate = useNavigate();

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
        </div>

        <div className="settings-section">
          <h2 className="settings-section-label">About</h2>
          <button className="settings-item" onClick={handleFeedback}>
            Send Feedback
          </button>
        </div>
      </div>

      <button className="logout-btn" onClick={handleLogout}>
        Logout
      </button>

      <p className="settings-version">v{__APP_VERSION__}</p>
    </div>
  );
}
