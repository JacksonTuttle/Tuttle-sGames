import { useEffect, useState } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../../firebase';
import { syncFounderFlag } from '../../utils/social/admin';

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

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, user => {
      setAuthState(user ? 'in' : 'out');
      if (user) syncFounderFlag(user);  // stamp founder:true on the founder's users doc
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

  return <Outlet />;
}
