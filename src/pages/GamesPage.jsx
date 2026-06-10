import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ChevronDown, ChevronUp } from "lucide-react";
import { auth } from "../firebase";
import { isAdmin, listenGameStatus, statusFor } from "../utils/admin";
import "./css/GamesPage.css";

const STATUS_LABELS = { test: "Test Mode", disabled: "Disabled" };

export default function GamesPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const admin = isAdmin(auth.currentUser);

  const [gameStatus, setGameStatus] = useState({});

  useEffect(() => listenGameStatus(setGameStatus), []);

  const [golfOpen, setGolfOpen] = useState(
    location.state?.openGolf || location.state?.expandGolf || false
  );
  const [fcOpen, setFcOpen] = useState(false);

  const golfStatus = statusFor(gameStatus, "golf");
  const fcStatus = statusFor(gameStatus, "fivecrowns");

  // Non-admins never see games the admin has marked "test" — they're not
  // ready to be shown yet.
  const showGolf = admin || golfStatus !== "test";
  const showFC = admin || fcStatus !== "test";

  // Non-admins can't open/play a game that's been turned off entirely.
  const golfPlayable = admin || golfStatus !== "disabled";
  const fcPlayable = admin || fcStatus !== "disabled";

  return (
    <div className="games-page">

      {/* GOLF CARD */}
      {showGolf && (
        <div className="game-card" style={{ backgroundImage: "url('/golf.png')" }}>
          <div className="game-header" onClick={() => golfPlayable && setGolfOpen(!golfOpen)}>
            <h2>
              Golf
              {admin && golfStatus !== "enabled" && (
                <span className={`game-status-badge ${golfStatus}`}>{STATUS_LABELS[golfStatus]}</span>
              )}
            </h2>
            {golfPlayable && (golfOpen ? <ChevronUp size={24} /> : <ChevronDown size={24} />)}
          </div>

          {!golfPlayable ? (
            <div className="game-unavailable">This game is currently unavailable.</div>
          ) : (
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
          )}
        </div>
      )}

      {/* FIVE CROWNS CARD */}
      {showFC && (
        <div className="game-card" style={{ backgroundImage: "url('/five-crowns.jpg')" }}>
          <div className="game-header" onClick={() => fcPlayable && setFcOpen(!fcOpen)}>
            <h2>
              Five Crowns
              {admin && fcStatus !== "enabled" && (
                <span className={`game-status-badge ${fcStatus}`}>{STATUS_LABELS[fcStatus]}</span>
              )}
            </h2>
            {fcPlayable && (fcOpen ? <ChevronUp size={24} /> : <ChevronDown size={24} />)}
          </div>

          {!fcPlayable ? (
            <div className="game-unavailable">This game is currently unavailable.</div>
          ) : (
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
          )}
        </div>
      )}

    </div>
  );
}
