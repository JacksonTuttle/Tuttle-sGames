import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { auth } from '../../firebase';
import { isAdmin, isBetaEmail, listenGameStatus, listenBetaEmails, statusFor, HIDDEN_FOR_NON_ADMIN, HIDDEN_FOR_BETA } from '../../utils/social/admin';

/**
 * Layout route guarding all routes for a given game. Non-admins are bounced
 * to /home if the admin has set the game to 'test-admin' (hidden, admin-only)
 * or 'disabled' (off for everyone else) — this covers direct URL/deep-link
 * access, not just the GamesPage entry points. Beta users can access
 * test-admin games but not disabled games.
 *
 * ── IT DECIDES WHEN YOU ARRIVE, AND THEN IT LETS GO ─────────────────────────
 *
 * This used to re-decide on every snapshot for as long as you were inside the
 * game, and `<Navigate to="/home" replace />` is not a soft failure — it
 * unmounts the screen and takes whatever was on it. A player reported being
 * dropped back to the home page fifteen seconds into a Word Hunt round.
 * Nothing they did caused it, and nothing in Word Hunt sends anybody home:
 * this was the only thing in the tree that could, and their round was simply
 * gone.
 *
 * Two things were wrong, and both are fixed:
 *
 *   · A FAILED READ WAS READ AS "HIDDEN". listenGameStatus answered an error
 *     with the built-in defaults, and those are 'test-admin' — so one dropped
 *     listener, which on a phone means walking out of wifi, ejected everybody
 *     who was not an admin. See utils/admin.js for that half.
 *
 *   · THE GATE COULD FIRE AT ANY MOMENT. Even with the read fixed, a status
 *     an admin changed mid-round would have yanked a player out of a game
 *     they were in the middle of. So the verdict is LATCHED: once this gate
 *     has let you in, it does not eject you. Leaving unmounts it, and coming
 *     back is a fresh decision — which is where a status change takes effect.
 *     Little is given up by that: this gate is a rollout control, not a
 *     security boundary, and the security boundary is firestore.rules.
 *
 * It also waits for BOTH answers now. `betaEmails` used to start as an empty
 * list with no way to tell "there are no beta users" from "the list has not
 * arrived yet", so a beta tester opening a test-admin game raced the two
 * snapshots and was sent home whenever the roles document was the slower one.
 */
export default function GameGate({ game }) {
  // null while undecided. 'in' is sticky — see the updater in decide().
  const [verdict, setVerdict] = useState(null);
  const statusRef = useRef(null);
  const betaRef = useRef(null);

  const decide = useCallback(() => {
    const status = statusRef.current;
    const betaEmails = betaRef.current;
    if (status === null || betaEmails === null) return;   // still waiting
    const admin = isAdmin(auth.currentUser);
    const beta = isBetaEmail(auth.currentUser?.email, betaEmails);
    const ok = !HIDDEN_FOR_NON_ADMIN.includes(status)
      || admin
      || (beta && !HIDDEN_FOR_BETA.includes(status));
    setVerdict(v => (v === 'in' ? 'in' : (ok ? 'in' : 'out')));
  }, []);

  useEffect(() => listenGameStatus(s => {
    statusRef.current = statusFor(s, game);
    decide();
  }), [game, decide]);

  useEffect(() => listenBetaEmails(list => {
    betaRef.current = list;
    decide();
  }), [decide]);

  // Nothing rather than a guess: a guess here is either a game flashing up
  // that should not have, or somebody sent home who should not have been.
  if (verdict === null) return null;
  if (verdict === 'out') return <Navigate to="/home" replace />;

  return <Outlet />;
}
