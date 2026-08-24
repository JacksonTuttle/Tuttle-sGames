import { useEffect, useState } from 'react';
import JoinGamePage from '../../components/JoinGamePage';
import { auth } from '../../firebase';
import {
  isAdmin, isBetaEmail, listenGameStatus, listenBetaEmails, statusFor,
  HIDDEN_FOR_NON_ADMIN, HIDDEN_FOR_BETA,
} from '../../utils/social/admin';

/**
 * The one Join a Game screen. Passing no roomCollection puts JoinGamePage in
 * any-game mode, where the code itself decides which game you're joining.
 *
 * Deliberately not behind a GameGate: a code could belong to any game, so
 * there is nothing to gate on until the lookup has happened. The gate is
 * applied afterwards instead — same rules as GameGate, but checked before
 * you're added to the room so a turned-off game says so rather than silently
 * bouncing you home.
 */
export default function JoinAnyGame() {
  const [gameStatus, setGameStatus] = useState(null);
  const [betaEmails, setBetaEmails] = useState([]);

  useEffect(() => listenGameStatus(setGameStatus), []);
  useEffect(() => listenBetaEmails(setBetaEmails), []);

  const gameAvailable = (game) => {
    const status = statusFor(gameStatus, game);
    if (!HIDDEN_FOR_NON_ADMIN.includes(status)) return true;
    if (isAdmin(auth.currentUser)) return true;
    return isBetaEmail(auth.currentUser?.email, betaEmails)
      && !HIDDEN_FOR_BETA.includes(status);
  };

  return <JoinGamePage title="Join a Game" gameAvailable={gameAvailable} />;
}
