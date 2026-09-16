import { useEffect, useMemo, useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { onAuthStateChanged } from 'firebase/auth';
import { doc } from 'firebase/firestore';
import { auth, db } from '../../firebase';
import { syncFounderFlag } from '../../utils/social/admin';
import { needsEmailVerification } from '../../utils/auth/emailVerification';
import { guestSignupPending } from '../../utils/social/guest';
import { usePresence } from '../../hooks/usePresence';

/**
 * How often the global "last seen" stamp is refreshed while the app is open.
 *
 * 45 seconds against the two-minute window isOnline() uses, so a player stays
 * online through one dropped write. Friends only need "online now" versus "last
 * seen 20m ago", so this is deliberately far slower than the per-room
 * heartbeats a live game runs.
 */
const PRESENCE_INTERVAL_MS = 45_000;

/**
 * ProtectedRoute — layout route that guards all private pages.
 *
 * Three states while Firebase resolves the session:
 *   loading → blank dark screen (avoids a flash of the login page for returning users)
 *   signed out → redirect to login
 *   signed in → render the nested route via <Outlet>
 *
 * Usage in App.jsx:
 *   <Route element={<ProtectedRoute />}>
 *     <Route path="/home" element={<HomePage />} />
 *     ...
 *   </Route>
 *
 * ── IT ALSO CARRIES THE PRESENCE HEARTBEAT, AND THAT IS THE POINT ───────────
 *
 * The heartbeat used to live in HomePage, which is a ROUTE. Every game is a
 * different route, so opening one unmounted HomePage, React cleared the
 * interval, and `lastSeen` stopped being written. Two minutes later — the
 * window isOnline() uses — a player showed as OFFLINE TO THEIR FRIENDS WHILE
 * THEY WERE PLAYING.
 *
 * It was worst exactly where it was reported, Word Hunt's Play for Fun and
 * Play with Friends, because those are the screens somebody sits on for a
 * quarter of an hour. Shop, Friends and Settings never showed it: they are
 * TABS on /home, so HomePage stays mounted and the interval kept running.
 *
 * And it took the game label down with it. formatUserStatus checks
 * `isOnline(lastSeen)` BEFORE it looks at `activeGame`, so Word Hunt setting
 * `activeGame = { game: 'wordHunt', status: 'playing' }` — which it does, and
 * correctly — was never reached. The friends list read "6m ago" for somebody
 * mid-round.
 *
 * That ordering is right and is deliberately left alone: clearActiveGame runs
 * in a React cleanup, so a force-quit or a lost tab never clears it, and a
 * status trusted without a fresh heartbeat would read "Playing Word Hunt" for
 * ever. The heartbeat is what makes the check meaningful; it just has to be
 * running.
 *
 * This is a LAYOUT route. It renders <Outlet/>, so it stays mounted across
 * every protected navigation and the interval survives.
 */
export default function ProtectedRoute() {
  const [authState, setAuthState] = useState('loading'); // 'loading' | 'in' | 'out'
  const [user, setUser] = useState(null);
  const location = useLocation();

  // Before the early returns below, because hooks cannot be conditional. The
  // ref is null until auth resolves, and usePresence does nothing with a null.
  const uid = user?.uid;
  const userDocRef = useMemo(() => (uid ? doc(db, 'users', uid) : null), [uid]);
  usePresence(userDocRef, PRESENCE_INTERVAL_MS);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, u => {
      setUser(u);
      setAuthState(u ? 'in' : 'out');
      if (u) syncFounderFlag(u);  // stamp founder:true on the founder's users doc
    });
    return unsub;
  }, []);

  if (authState === 'loading') {
    // Match the app background so there's no white flash while Firebase initializes
    return <div style={{ minHeight: '100dvh', background: '#071428' }} />;
  }

  if (authState === 'out') {
    // A guest who tapped "Create Free Account" was signed out on purpose and
    // is on their way to the form. Sending them to the sign-in page instead
    // is the race described at markGuestSignup; this is the other half of
    // closing it. Read, not consumed: StrictMode renders twice and the form
    // clears the marker itself.
    return <Navigate to={guestSignupPending() ? '/create-account' : '/'} replace />;
  }

  // ── A NEW ACCOUNT WAITS UNTIL ITS ADDRESS IS CONFIRMED ────────────────────
  //
  // Guests, Google sign-ins and every account made before this shipped go
  // straight through — see utils/auth/emailVerification.js for why each.
  //
  // The verify screen is inside this guard (it needs a signed-in user to know
  // whose address to confirm), so it has to be excluded here or the redirect
  // would send it to itself for ever.
  if (needsEmailVerification(user) && location.pathname !== '/verify-email') {
    return <Navigate to="/verify-email" replace />;
  }

  return <Outlet />;
}
