import { useState, useMemo } from "react";
import { doc } from "firebase/firestore";
import { db, auth } from "../firebase";
import { usePresence } from "../hooks/usePresence";
import FriendsPage from "./FriendsPage";
import GamesPage from "./GamesPage";
import SettingsPage from "./SettingsPage";
import "./css/HomePage.css";

// How often to refresh the global "last seen" timestamp while the app is open.
// Friends only need a rough sense of "online now" vs "last seen X ago", so this
// can be much less frequent than the in-game presence heartbeats.
const PRESENCE_INTERVAL_MS = 45_000;

export default function HomePage() {
  const [tab, setTab] = useState("games");

  const uid = auth.currentUser?.uid;
  const userDocRef = useMemo(() => (uid ? doc(db, "users", uid) : null), [uid]);
  usePresence(userDocRef, PRESENCE_INTERVAL_MS);

  return (
    <div className="home-container">
      <div className="page-content">
        {tab === "friends" && <FriendsPage />}
        {tab === "games" && <GamesPage />}
        {tab === "settings" && <SettingsPage />}
      </div>

      {/* Bottom Banner */}
      <div className="bottom-nav">
        <button
          className={tab === "friends" ? "nav-btn active" : "nav-btn"}
          onClick={() => setTab("friends")}
        >
          👥 Friends
        </button>

        <button
          className={tab === "games" ? "nav-btn active" : "nav-btn"}
          onClick={() => setTab("games")}
        >
          🎮 Games
        </button>

        <button
          className={tab === "settings" ? "nav-btn active" : "nav-btn"}
          onClick={() => setTab("settings")}
        >
          ⚙️ Settings
        </button>
      </div>
    </div>
  );
}
