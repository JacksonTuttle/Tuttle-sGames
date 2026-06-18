import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ChevronDown, ChevronUp } from "lucide-react";
import { auth } from "../firebase";
import { isAdmin, listenGameStatus, statusFor, HIDDEN_FOR_NON_ADMIN } from "../utils/admin";
import { fetchWinStreak } from "../utils/winStreak";
import "./css/GamesPage.css";

const ADMIN_BADGE_LABELS = {
  "test-all": "Test Mode (All)",
  "test-admin": "Test Mode (Admin)",
  disabled: "Disabled",
};

export default function GamesPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const admin = isAdmin(auth.currentUser);

  const [gameStatus, setGameStatus] = useState({});
  const [winStreak, setWinStreak] = useState(0);

  useEffect(() => listenGameStatus(setGameStatus), []);

  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    let cancelled = false;
    fetchWinStreak(uid).then(streak => { if (!cancelled) setWinStreak(streak); });
    return () => { cancelled = true; };
  }, []);

  const [golfOpen, setGolfOpen] = useState(
    location.state?.openGolf || location.state?.expandGolf || false
  );
  const [fcOpen, setFcOpen] = useState(false);
  const [bjOpen, setBjOpen] = useState(false);
  const [cgOpen, setCgOpen] = useState(false);

  const golfStatus = statusFor(gameStatus, "golf");
  const fcStatus = statusFor(gameStatus, "fivecrowns");
  const bjStatus = statusFor(gameStatus, "blackjack");
  const cgStatus = statusFor(gameStatus, "coffeeGolf");

  // Non-admins can't see games marked test-admin / disabled at all.
  const showGolf = admin || !HIDDEN_FOR_NON_ADMIN.includes(golfStatus);
  const showFC = admin || !HIDDEN_FOR_NON_ADMIN.includes(fcStatus);
  const showBj = admin || !HIDDEN_FOR_NON_ADMIN.includes(bjStatus);
  const showCg = admin || !HIDDEN_FOR_NON_ADMIN.includes(cgStatus);

  return (
    <div className="games-page">

      {winStreak > 0 && (
        <div className="games-streak-banner">
          🔥 Win Streak: <strong>{winStreak}</strong>
        </div>
      )}

      {/* GOLF CARD */}
      {showGolf && (
        <div className="game-card" style={{ backgroundImage: "url('/golf.png')" }}>
          <div className="game-header" onClick={() => setGolfOpen(!golfOpen)}>
            <h2>
              Golf
              {admin && golfStatus !== "enabled" && (
                <span className={`game-status-badge ${golfStatus}`}>{ADMIN_BADGE_LABELS[golfStatus]}</span>
              )}
            </h2>
            {golfOpen ? <ChevronUp size={24} /> : <ChevronDown size={24} />}
          </div>

          {golfStatus === "test-all" && (
            <div className="game-test-note">This game is in test mode — you may run into bugs.</div>
          )}

          <div
            className="game-expand"
            style={{
              maxHeight: golfOpen ? "300px" : "0px",
              opacity: golfOpen ? 1 : 0,
              padding: golfOpen ? "15px 0" : "0",
              pointerEvents: golfOpen ? "auto" : "none",
            }}
          >
            <button className="game-btn" onClick={() => navigate("/golf/host")}>
              Host Game
            </button>

            <button className="game-btn" onClick={() => navigate("/golf/join")}>
              Join Game
            </button>

            <button className="game-btn" onClick={() => navigate("/golf/how-to-play")}>
              How to Play
            </button>

            <button className="game-btn" onClick={() => navigate("/golf/ai")}>
              Play Against AI
            </button>
          </div>
        </div>
      )}

      {/* FIVE CROWNS CARD */}
      {showFC && (
        <div className="game-card" style={{ backgroundImage: "url('/five-crowns.jpg')" }}>
          <div className="game-header" onClick={() => setFcOpen(!fcOpen)}>
            <h2>
              Five Crowns
              {admin && fcStatus !== "enabled" && (
                <span className={`game-status-badge ${fcStatus}`}>{ADMIN_BADGE_LABELS[fcStatus]}</span>
              )}
            </h2>
            {fcOpen ? <ChevronUp size={24} /> : <ChevronDown size={24} />}
          </div>

          {fcStatus === "test-all" && (
            <div className="game-test-note">This game is in test mode — you may run into bugs.</div>
          )}

          <div
            className="game-expand"
            style={{
              maxHeight: fcOpen ? "300px" : "0px",
              opacity: fcOpen ? 1 : 0,
              padding: fcOpen ? "15px 0" : "0",
              pointerEvents: fcOpen ? "auto" : "none",
            }}
          >
            <button className="game-btn" onClick={() => navigate("/fivecrowns/host")}>
              Host Game
            </button>

            <button className="game-btn" onClick={() => navigate("/fivecrowns/join")}>
              Join Game
            </button>

            <button className="game-btn" onClick={() => navigate("/fivecrowns/how-to-play")}>
              How to Play
            </button>

            <button className="game-btn" onClick={() => navigate("/fivecrowns/ai")}>
              Play Against AI
            </button>
          </div>
        </div>
      )}

      {/* BLACKJACK CARD */}
      {showBj && (
        <div className="game-card" style={{ backgroundImage: "url('/blackjack.jpg')" }}>
          <div className="game-header" onClick={() => setBjOpen(!bjOpen)}>
            <h2>
              Blackjack
              {admin && bjStatus !== "enabled" && (
                <span className={`game-status-badge ${bjStatus}`}>{ADMIN_BADGE_LABELS[bjStatus]}</span>
              )}
            </h2>
            {bjOpen ? <ChevronUp size={24} /> : <ChevronDown size={24} />}
          </div>

          {bjStatus === "test-all" && (
            <div className="game-test-note">This game is in test mode — you may run into bugs.</div>
          )}

          <div
            className="game-expand"
            style={{
              maxHeight: bjOpen ? "300px" : "0px",
              opacity: bjOpen ? 1 : 0,
              padding: bjOpen ? "15px 0" : "0",
              pointerEvents: bjOpen ? "auto" : "none",
            }}
          >
            <button className="game-btn" onClick={() => navigate("/blackjack/table")}>
              Join Table
            </button>

            <button className="game-btn" onClick={() => navigate("/blackjack/how-to-play")}>
              How to Play
            </button>
          </div>
        </div>
      )}

      {/* COFFEE GOLF CARD */}
      {showCg && (
        <div className="game-card" style={{ backgroundImage: "url('/golf.png')", filter: "sepia(0.4)" }}>
          <div className="game-header" onClick={() => setCgOpen(!cgOpen)}>
            <h2>
              Coffee Golf
              {admin && cgStatus !== "enabled" && (
                <span className={`game-status-badge ${cgStatus}`}>{ADMIN_BADGE_LABELS[cgStatus]}</span>
              )}
            </h2>
            {cgOpen ? <ChevronUp size={24} /> : <ChevronDown size={24} />}
          </div>

          {cgStatus === "test-all" && (
            <div className="game-test-note">This game is in test mode — you may run into bugs.</div>
          )}

          <div
            className="game-expand"
            style={{
              maxHeight: cgOpen ? "300px" : "0px",
              opacity: cgOpen ? 1 : 0,
              padding: cgOpen ? "15px 0" : "0",
              pointerEvents: cgOpen ? "auto" : "none",
            }}
          >
            <div style={{ padding: "0 0 10px", fontSize: "0.85rem", color: "rgba(255,255,255,0.6)", lineHeight: 1.5 }}>
              A new 6-hole course every day. One attempt — post your score on the daily leaderboard!
            </div>
            <button className="game-btn" onClick={() => navigate("/coffee-golf")}>
              Play Today's Course
            </button>
          </div>
        </div>
      )}

    </div>
  );
}
