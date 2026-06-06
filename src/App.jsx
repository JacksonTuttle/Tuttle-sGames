import { HashRouter as Router, Routes, Route } from "react-router-dom";
import Login from "./pages/auth/Login";
import CreateAccount from "./pages/auth/CreateAccount";
import ForgotPassword from "./pages/auth/ForgotPassword";
import HomePage from "./pages/HomePage";
import ResetPassword from "./pages/auth/Resetpassword";
import GolfHowToPlay from "./pages/games/golf/GolfHowToPlay";
import GolfAIGame from "./pages/games/golf/GolfAIGame";
import GolfHostGame from "./pages/games/golf/GolfHostGame";
import GolfJoinGame from "./pages/games/golf/GolfJoinGame";
import GolfLobby from "./pages/games/golf/GolfLobby";
import GolfMultiplayerGame from "./pages/games/golf/GolfMultiplayerGame";
import EditProfile from "./pages/auth/EditProfile";

export default function App() {
  return (
    <Router>
      <Routes>
        <Route path="/" element={<Login />} />
        <Route path="/create-account" element={<CreateAccount />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/home" element={<HomePage />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/edit-profile" element={<EditProfile />} />

        {/* Golf */}
        <Route path="/golf/how-to-play" element={<GolfHowToPlay />} />
        <Route path="/golf/ai" element={<GolfAIGame />} />
        <Route path="/golf/host" element={<GolfHostGame />} />
        <Route path="/golf/join" element={<GolfJoinGame />} />
        <Route path="/golf/lobby/:roomId" element={<GolfLobby />} />
        <Route path="/golf/game/:roomId" element={<GolfMultiplayerGame />} />
      </Routes>
    </Router>
  );
}
