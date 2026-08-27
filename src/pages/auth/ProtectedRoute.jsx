import { useEffect, useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../../firebase';
import { syncFounderFlag } from '../../utils/social/admin';
import { needsEmailVerification } from '../../utils/auth/emailVerification';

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
 */
export default function ProtectedRoute() {
  const [authState, setAuthState] = useState('loading'); // 'loading' | 'in' | 'out'
  const [user, setUser] = useState(null);
  const location = useLocation();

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
    return <Navigate to="/" replace />;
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
