import { useEffect, useState } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { auth } from '../../firebase';
import { isAdmin, listenGameStatus, statusFor, HIDDEN_FOR_NON_ADMIN } from '../../utils/admin';

/**
 * Layout route guarding all routes for a given game. Non-admins are bounced
 * to /home if the admin has set the game to 'test-admin' (hidden, admin-only)
 * or 'disabled' (off for everyone else) — this covers direct URL/deep-link
 * access, not just the GamesPage entry points.
 */
export default function GameGate({ game }) {
  const [status, setStatus] = useState(null);

  useEffect(() => listenGameStatus(s => setStatus(statusFor(s, game))), [game]);

  if (status === null) return null;

  if (HIDDEN_FOR_NON_ADMIN.includes(status) && !isAdmin(auth.currentUser)) {
    return <Navigate to="/home" replace />;
  }

  return <Outlet />;
}
