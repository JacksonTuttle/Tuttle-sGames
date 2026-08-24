import { useEffect } from "react";
import { HashRouter as Router, Routes, Route } from "react-router-dom";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "./firebase";
import ProtectedRoute from "./pages/auth/ProtectedRoute";
import GameGate from "./pages/games/GameGate";
import JoinAnyGame from "./pages/games/JoinAnyGame";
import GuestGate from "./pages/auth/GuestGate";
import { playClickSound } from "./utils/sound";
import { syncDisplayName } from "./utils/social/friends";
import { syncGuestFlag } from "./utils/social/guest";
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
import TurtleTycoonGame from "./pages/games/turtle/TurtleTycoonGame";
import TurtleWarfareGame from "./pages/games/warfare/TurtleWarfareGame";
import WarfareHowToPlay from "./pages/games/warfare/WarfareHowToPlay";
import WeeklyGolfGame from "./pages/games/dailyGolf/WeeklyGolfGame";
import GolfTournamentGame from "./pages/games/dailyGolf/GolfTournamentGame";
import DailyRacerGame from "./pages/games/dailyRacer/DailyRacerGame";
import WordHuntGame from "./pages/games/wordHunt/WordHuntGame";
import GrandPrixHostGame from "./pages/games/grandPrix/GrandPrixHostGame";
import GrandPrixJoinGame from "./pages/games/grandPrix/GrandPrixJoinGame";
import GrandPrixLobby from "./pages/games/grandPrix/GrandPrixLobby";
import GrandPrixRace from "./pages/games/grandPrix/GrandPrixRace";
import GrandPrixAIGame from "./pages/games/grandPrix/GrandPrixAIGame";
import GrandPrixHowToPlay from "./pages/games/grandPrix/GrandPrixHowToPlay";
import GlobalDMToast from "./components/GlobalDMToast";
import UpdateBanner from "./components/UpdateBanner";

export default function App() {
  usePlaytimeTracker();

  // Keep every signed-in user's displayName mirrored onto their profile doc
  // — not just when they happen to open the Friends page (see syncDisplayName).
  useEffect(() => onAuthStateChanged(auth, (user) => {
    if (!user) return;
    syncDisplayName(user);
    // Marks guests as such on their own profile, so everyone else's screens
    // and the security rules can tell them apart — see syncGuestFlag.
    syncGuestFlag(user);
  }), []);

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
      <UpdateBanner />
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
          <Route path="/join/:game/:code" element={<JoinByLinkPage />} />
          {/* One join screen for every game — the code picks the game. */}
          <Route path="/join-game" element={<JoinAnyGame />} />

          {/* Account-only: progress and people */}
          <Route element={<GuestGate need="stats" />}>
            <Route path="/my-stats" element={<MyStatsPage />} />
          </Route>
          <Route element={<GuestGate need="friends" />}>
            <Route path="/addfriend/:code" element={<AddFriendPage />} />
          </Route>

          {/* Golf — guests may play AI and join, but not host */}
          <Route element={<GameGate game="golf" />}>
            <Route path="/golf/how-to-play" element={<GolfHowToPlay />} />
            <Route path="/golf/ai" element={<GolfAIGame />} />
            <Route path="/golf/join" element={<GolfJoinGame />} />
            <Route path="/golf/lobby/:roomId" element={<GolfLobby />} />
            <Route path="/golf/game/:roomId" element={<GolfMultiplayerGame />} />
            <Route element={<GuestGate need="hostRoom" />}>
              <Route path="/golf/host" element={<GolfHostGame />} />
            </Route>
          </Route>

          {/* Five Crowns — same split as Golf */}
          <Route element={<GameGate game="fivecrowns" />}>
            <Route path="/fivecrowns/how-to-play" element={<FiveCrownsHowToPlay />} />
            <Route path="/fivecrowns/ai" element={<FiveCrownsAIGame />} />
            <Route path="/fivecrowns/join" element={<FiveCrownsJoinGame />} />
            <Route path="/fivecrowns/lobby/:roomId" element={<FiveCrownsLobby />} />
            <Route path="/fivecrowns/game/:roomId" element={<FiveCrownsMultiplayerGame />} />
            <Route element={<GuestGate need="hostRoom" />}>
              <Route path="/fivecrowns/host" element={<FiveCrownsHostGame />} />
            </Route>
          </Route>

          {/* Casino — coin games, closed to guests entirely */}
          <Route element={<GuestGate need="casino" />}>
            <Route element={<GameGate game="blackjack" />}>
              <Route path="/blackjack/table" element={<BlackjackTable />} />
              <Route path="/blackjack/how-to-play" element={<BlackjackHowToPlay />} />
            </Route>

            <Route element={<GameGate game="craps" />}>
              <Route path="/craps/table" element={<CrapsGame />} />
              <Route path="/craps/how-to-play" element={<CrapsHowToPlay />} />
            </Route>

            <Route element={<GameGate game="roulette" />}>
              <Route path="/roulette/table" element={<RouletteGame />} />
              <Route path="/roulette/how-to-play" element={<RouletteHowToPlay />} />
            </Route>

            <Route element={<GameGate game="slots" />}>
              <Route path="/slots/table" element={<SlotsGame />} />
              <Route path="/slots/how-to-play" element={<SlotsHowToPlay />} />
            </Route>
          </Route>

          {/* Dailies & weekly — leaderboard games, closed to guests */}
          <Route element={<GuestGate need="daily" />}>
            <Route element={<GameGate game="dailyGolf" />}>
              <Route path="/daily-golf" element={<DailyGolfGame />} />
              {/* The same screen, dropped straight into a for-fun round. Same
                  gates as the daily on purpose: this is a new way IN, not a
                  new level of access. */}
              <Route path="/golf-for-fun" element={<DailyGolfGame startInFun />} />
              <Route path="/weekly-golf" element={<WeeklyGolfGame />} />
              {/* The weekly knockout. Same gate as the other golf: it pays real
                  prizes and the board has to know who you are. */}
              <Route path="/golf-tournament" element={<GolfTournamentGame />} />
            </Route>
            <Route element={<GameGate game="dailyRacer" />}>
              <Route path="/daily-racer" element={<DailyRacerGame />} />
            </Route>
            {/* Turtle Traveler Tycoon. Behind the same guest gate as the other
                earners — a turtle is a coin balance with legs, and guests hold
                no balance. Admin-only for now via appConfig, not via the code. */}
            <Route element={<GameGate game="turtleTycoon" />}>
              <Route path="/turtle" element={<TurtleTycoonGame />} />
            </Route>

            {/* Turtle Warfare, gated the same way and for the same reason: a
                base is a coin balance with walls, and guests hold no balance.
                A guest reaching it would also be a base other people could
                raid that nobody owns. */}
            <Route element={<GameGate game="turtleWarfare" />}>
              <Route path="/warfare" element={<TurtleWarfareGame />} />
              <Route path="/warfare/how-to-play" element={<WarfareHowToPlay />} />
            </Route>
          </Route>

          {/* Word Hunt is open to guests for its Play for Fun mode, which
              records nothing and pays nothing. The daily board inside it is
              gated on can('daily') by the screen itself — the gate can't sit
              on the route, because the route serves both modes. */}
          <Route element={<GameGate game="dailyWordHunt" />}>
            <Route path="/word-hunt" element={<WordHuntGame />} />
          </Route>

          {/* Grand Prix — AI and joining are open to guests; hosting isn't */}
          <Route element={<GameGate game="grandPrix" />}>
            <Route path="/grand-prix/join" element={<GrandPrixJoinGame />} />
            <Route path="/grand-prix/lobby/:roomId" element={<GrandPrixLobby />} />
            <Route path="/grand-prix/race/:roomId" element={<GrandPrixRace />} />
            <Route path="/grand-prix/ai" element={<GrandPrixAIGame />} />
            <Route path="/grand-prix/how-to-play" element={<GrandPrixHowToPlay />} />
            <Route element={<GuestGate need="hostRoom" />}>
              <Route path="/grand-prix/host" element={<GrandPrixHostGame />} />
            </Route>
          </Route>

        </Route>

      </Routes>
    </Router>
  );
}
