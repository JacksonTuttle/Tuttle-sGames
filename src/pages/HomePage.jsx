import { useState, useMemo, useEffect, useRef } from "react";
import { doc } from "firebase/firestore";
import { db, auth } from "../firebase";
import { usePresence } from "../hooks/usePresence";
import { listenIncomingRequests } from "../utils/friends";
import { useGameInvites } from "../hooks/useGameInvites";
import { shortName } from "../utils/format";
import { playLobbyPing } from "../utils/sound";
import FriendsPage from "./FriendsPage";
import GamesPage from "./GamesPage";
import SettingsPage from "./SettingsPage";
import "./css/HomePage.css";

// How often to refresh the global "last seen" timestamp while the app is open.
// Friends only need a rough sense of "online now" vs "last seen X ago", so this
// can be much less frequent than the in-game presence heartbeats.
const PRESENCE_INTERVAL_MS = 45_000;

const INVITE_GAME_LABELS = { golf: "Golf", fivecrowns: "Five Crowns" };

export default function HomePage() {
  const [tab, setTab] = useState("games");
  const [toast, setToast] = useState(null); // { msg, id }
  const [incomingRequestCount, setIncomingRequestCount] = useState(0);

  const uid = auth.currentUser?.uid;
  const userDocRef = useMemo(() => (uid ? doc(db, "users", uid) : null), [uid]);
  usePresence(userDocRef, PRESENCE_INTERVAL_MS);

  const invites = useGameInvites(uid);
  const mailCount = incomingRequestCount + invites.length;

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast?.id]);

  // Pop a toast for any newly-arrived friend request or game invite, no
  // matter which tab the user is currently on (mirrors the "player left"
  // toast shown mid-game).
  const seenRequestIds = useRef(null);
  const seenInviteIds = useRef(null);

  useEffect(() => {
    if (!uid) return;
    const unsubRequests = listenIncomingRequests(uid, (requests) => {
      setIncomingRequestCount(requests.length);
      const ids = new Set(requests.map(r => r.id));
      if (seenRequestIds.current) {
        for (const r of requests) {
          if (!seenRequestIds.current.has(r.id)) {
            setToast({ msg: `${shortName(r.fromName)} sent you a friend request`, id: Date.now() });
            playLobbyPing();
          }
        }
      }
      seenRequestIds.current = ids;
    });

    return () => { unsubRequests(); };
  }, [uid]);

  // Pop a toast for any newly-arrived (and still valid) game invite.
  useEffect(() => {
    const ids = new Set(invites.map(i => i.id));
    if (seenInviteIds.current) {
      for (const inv of invites) {
        if (!seenInviteIds.current.has(inv.id)) {
          const label = INVITE_GAME_LABELS[inv.game] || inv.game;
          setToast({ msg: `${shortName(inv.fromName)} invited you to ${label}`, id: Date.now() });
          playLobbyPing();
        }
      }
    }
    seenInviteIds.current = ids;
  }, [invites]);

  return (
    <div className="home-container">
      {toast && <div className="home-toast">{toast.msg}</div>}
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
          {mailCount > 0 && <span className="nav-mail-badge">{mailCount > 9 ? '9+' : mailCount}</span>}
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
