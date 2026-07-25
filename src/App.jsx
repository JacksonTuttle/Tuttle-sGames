import { useEffect } from "react";
import { HashRouter as Router, Routes, Route } from "react-router-dom";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "./firebase";
import ProtectedRoute from "./pages/auth/ProtectedRoute";
import GameGate from "./pages/games/GameGate";
import { playClickSound } from "./utils/sound";
import { syncDisplayName } from "./utils/friends";
import { usePlaytimeTracker } from "./hooks/usePlaytimeTracker";
import Login from "./pages/auth/Login";
import CreateAccount from "./pages/auth/CreateAccount";
import ForgotPassword from "./pages/auth/ForgotPassword";
import ResetPassword from "./pages/auth/Resetpassword";
import HomePage from "./pages/HomePage";
import EditProfile from "./pages/auth/EditProfile";
import MyStatsPage from "./pages/MyStatsPage";
import AddFriendPage from "./pages/AddFriendPage";
import JoinByLinkPage from "./pages/JoinByLinkPage";
import GolfHowToPlay from "./pages/games/golf/GolfHowToPlay";
import GolfAIGame from "./pages/games/golf/GolfAIGame";
import GolfHostGame from "./pages/games/golf/GolfHostGame";
import GolfJoinGame from "./pages/games/golf/GolfJoinGame";
import GolfLobby from "./pages/games/golf/GolfLobby";
import GolfMultiplayerGame from "./pages/games/golf/GolfMultiplayerGame";
import FiveCrownsHowToPlay from "./pages/games/fivecrowns/FiveCrownsHowToPlay";
import FiveCrownsAIGame from "./pages/games/fivecrowns/FiveCrownsAIGame";
import FiveCrownsHostGame from "./pages/games/fivecrowns/FiveCrownsHostGame";
import FiveCrownsJoinGame from "./pages/games/fivecrowns/FiveCrownsJoinGame";
import FiveCrownsLobby from "./pages/games/fivecrowns/FiveCrownsLobby";
import FiveCrownsMultiplayerGame from "./pages/games/fivecrowns/FiveCrownsMultiplayerGame";
import BlackjackTable from "./pages/games/blackjack/BlackjackTable";
import BlackjackHowToPlay from "./pages/games/blackjack/BlackjackHowToPlay";
import CrapsGame from "./pages/games/craps/CrapsGame";
import CrapsHowToPlay from "./pages/games/craps/CrapsHowToPlay";
import RouletteGame from "./pages/games/roulette/RouletteGame";
import RouletteHowToPlay from "./pages/games/roulette/RouletteHowToPlay";
import SlotsGame from "./pages/games/slots/SlotsGame";
import SlotsHowToPlay from "./pages/games/slots/SlotsHowToPlay";
import DailyGolfGame from "./pages/games/dailyGolf/DailyGolfGame";
import WeeklyGolfGame from "./pages/games/dailyGolf/WeeklyGolfGame";
import DailyRacerGame from "./pages/games/dailyRacer/DailyRacerGame";
import WordHuntGame from "./pages/games/wordHunt/WordHuntGame";
import GrandPrixHostGame from "./pages/games/grandPrix/GrandPrixHostGame";
import GrandPrixJoinGame from "./pages/games/grandPrix/GrandPrixJoinGame";
import GrandPrixLobby from "./pages/games/grandPrix/GrandPrixLobby";
import GrandPrixRace from "./pages/games/grandPrix/GrandPrixRace";
import GrandPrixAIGame from "./pages/games/grandPrix/GrandPrixAIGame";
import GrandPrixHowToPlay from "./pages/games/grandPrix/GrandPrixHowToPlay";
import GlobalDMToast from "./components/GlobalDMToast";

export default function App() {
  usePlaytimeTracker();

  // Keep every signed-in user's displayName mirrored onto their profile doc
  // — not just when they happen to open the Friends page (see syncDisplayName).
  useEffect(() => onAuthStateChanged(auth, (user) => { if (user) syncDisplayName(user); }), []);

  useEffect(() => {
    const handleClick = (e) => {
      const el = e.target.closest('button, a[href]');
      if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
      playClickSound();
    };
    document.addEventListener('click', handleClick);
    return () => document.removeEventListener('click', handleClick);
  }, []);

  return (
    <Router>
      <GlobalDMToast />
      <Routes>

        {/* ── PUBLIC (no login required) ── */}
        <Route path="/" element={<Login />} />
        <Route path="/create-account" element={<CreateAccount />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />

        {/* ── PROTECTED (redirects to / if not signed in) ── */}
        <Route element={<ProtectedRoute />}>
          <Route path="/home" element={<HomePage />} />
          <Route path="/edit-profile" element={<EditProfile />} />
          <Route path="/my-stats" element={<MyStatsPage />} />
          <Route path="/addfriend/:code" element={<AddFriendPage />} />
          <Route path="/join/:game/:code" element={<JoinByLinkPage />} />

          {/* Golf */}
          <Route element={<GameGate game="golf" />}>
            <Route path="/golf/how-to-play" element={<GolfHowToPlay />} />
            <Route path="/golf/ai" element={<GolfAIGame />} />
            <Route path="/golf/host" element={<GolfHostGame />} />
            <Route path="/golf/join" element={<GolfJoinGame />} />
            <Route path="/golf/lobby/:roomId" element={<GolfLobby />} />
            <Route path="/golf/game/:roomId" element={<GolfMultiplayerGame />} />
          </Route>

          {/* Five Crowns */}
          <Route element={<GameGate game="fivecrowns" />}>
            <Route path="/fivecrowns/how-to-play" element={<FiveCrownsHowToPlay />} />
            <Route path="/fivecrowns/ai" element={<FiveCrownsAIGame />} />
            <Route path="/fivecrowns/host" element={<FiveCrownsHostGame />} />
            <Route path="/fivecrowns/join" element={<FiveCrownsJoinGame />} />
            <Route path="/fivecrowns/lobby/:roomId" element={<FiveCrownsLobby />} />
            <Route path="/fivecrowns/game/:roomId" element={<FiveCrownsMultiplayerGame />} />
          </Route>

          {/* Blackjack */}
          <Route element={<GameGate game="blackjack" />}>
            <Route path="/blackjack/table" element={<BlackjackTable />} />
            <Route path="/blackjack/how-to-play" element={<BlackjackHowToPlay />} />
          </Route>

          {/* Craps */}
          <Route element={<GameGate game="craps" />}>
            <Route path="/craps/table" element={<CrapsGame />} />
            <Route path="/craps/how-to-play" element={<CrapsHowToPlay />} />
          </Route>

          {/* Roulette */}
          <Route element={<GameGate game="roulette" />}>
            <Route path="/roulette/table" element={<RouletteGame />} />
            <Route path="/roulette/how-to-play" element={<RouletteHowToPlay />} />
          </Route>

          {/* Tuttle Slot Time */}
          <Route element={<GameGate game="slots" />}>
            <Route path="/slots/table" element={<SlotsGame />} />
            <Route path="/slots/how-to-play" element={<SlotsHowToPlay />} />
          </Route>

          {/* Golf (mini golf) — daily 5-hole round + weekly 18-hole course */}
          <Route element={<GameGate game="dailyGolf" />}>
            <Route path="/daily-golf" element={<DailyGolfGame />} />
            <Route path="/weekly-golf" element={<WeeklyGolfGame />} />
          </Route>
          <Route element={<GameGate game="dailyRacer" />}>
            <Route path="/daily-racer" element={<DailyRacerGame />} />
          </Route>

          {/* Daily Word Hunt */}
          <Route element={<GameGate game="dailyWordHunt" />}>
            <Route path="/word-hunt" element={<WordHuntGame />} />
          </Route>

          {/* Grand Prix */}
          <Route element={<GameGate game="grandPrix" />}>
            <Route path="/grand-prix/host" element={<GrandPrixHostGame />} />
            <Route path="/grand-prix/join" element={<GrandPrixJoinGame />} />
            <Route path="/grand-prix/lobby/:roomId" element={<GrandPrixLobby />} />
            <Route path="/grand-prix/race/:roomId" element={<GrandPrixRace />} />
            <Route path="/grand-prix/ai" element={<GrandPrixAIGame />} />
            <Route path="/grand-prix/how-to-play" element={<GrandPrixHowToPlay />} />
          </Route>

        </Route>

      </Routes>
    </Router>
  );
}
