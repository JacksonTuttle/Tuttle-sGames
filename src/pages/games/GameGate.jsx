import { useEffect, useState } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { auth } from '../../firebase';
import { isAdmin, isBetaEmail, listenGameStatus, listenBetaEmails, statusFor, HIDDEN_FOR_NON_ADMIN, HIDDEN_FOR_BETA } from '../../utils/admin';

/**
 * Layout route guarding all routes for a given game. Non-admins are bounced
 * to /home if the admin has set the game to 'test-admin' (hidden, admin-only)
 * or 'disabled' (off for everyone else) — this covers direct URL/deep-link
 * access, not just the GamesPage entry points. Beta users can access
 * test-admin games but not disabled games.
 */
export default function GameGate({ game }) {
  const [status, setStatus] = useState(null);
  const [betaEmails, setBetaEmails] = useState([]);

  useEffect(() => listenGameStatus(s => setStatus(statusFor(s, game))), [game]);
  useEffect(() => listenBetaEmails(setBetaEmails), []);

  if (status === null) return null;

  const admin = isAdmin(auth.currentUser);
  const beta  = isBetaEmail(auth.currentUser?.email, betaEmails);

  if (HIDDEN_FOR_NON_ADMIN.includes(status) && !admin && !(beta && !HIDDEN_FOR_BETA.includes(status))) {
    return <Navigate to="/home" replace />;
  }

  return <Outlet />;
}
