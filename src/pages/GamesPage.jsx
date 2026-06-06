import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ChevronDown, ChevronUp } from "lucide-react";
import "./css/GamesPage.css";

export default function GamesPage() {
  const location = useLocation();
  const navigate = useNavigate();

  const [golfOpen, setGolfOpen] = useState(
    location.state?.openGolf || location.state?.expandGolf || false
  );

  return (
    <div className="games-page">

      {/* GOLF CARD */}
      <div className="game-card">
        <div className="game-header" onClick={() => setGolfOpen(!golfOpen)}>
          <h2>Golf</h2>
          {golfOpen ? <ChevronUp size={24} /> : <ChevronDown size={24} />}
        </div>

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

    </div>
  );
}
