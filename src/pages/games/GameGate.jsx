import { useEffect, useState } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { auth } from '../../firebase';
import { isAdmin, listenGameStatus, statusFor } from '../../utils/admin';

/**
 * Layout route guarding all routes for a given game. Non-admins are bounced
 * to /home if the admin has set the game to 'test' (hidden, admin-only) or
 * 'disabled' (off for everyone) — this covers direct URL/deep-link access,
 * not just the GamesPage entry points.
 */
export default function GameGate({ game }) {
  const [status, setStatus] = useState(null);

  useEffect(() => listenGameStatus(s => setStatus(statusFor(s, game))), [game]);

  if (status === null) return null;

  if (status !== 'enabled' && !isAdmin(auth.currentUser)) {
    return <Navigate to="/home" replace />;
  }

  return <Outlet />;
}
