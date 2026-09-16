import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { signOut } from 'firebase/auth';
import { auth } from '../firebase';
import { limitCopy, markGuestSignup } from '../utils/social/guest';

/**
 * GuestUpsell — the wall a guest hits, and the pitch to get past it.
 *
 * Rendered in two shapes from the same copy so the message is identical
 * wherever it appears:
 *   inline  — a panel inside a tab (Friends, My Stats)
 *   page    — the same panel centred, for a whole blocked route
 *
 * "Create Account" signs the guest out on the way to the signup form.
 * Firebase won't let a new email account be created while an anonymous
 * session is active, and leaving the guest session in place would send them
 * back to the same wall after signing up. The guest session holds nothing
 * worth preserving by design, so dropping it costs the user nothing.
 *
 * ── THE ORDER, AND THE MARKER ───────────────────────────────────────────────
 *
 * It used to await the sign-out and then navigate. ProtectedRoute answers a
 * sign-out with its own redirect to "/", and that redirect is an urgent
 * update while the navigate is a transition, so which screen the guest
 * landed on depended on a task's timing - a headless walk-through got the
 * form from some screens and the sign-in page from others. Now the marker
 * is set first (ProtectedRoute reads it and redirects to the form instead),
 * the navigate goes second so the form is what is requested, and the
 * sign-out last. The button is also disabled while that runs, because a
 * slow sign-out with no busy state was a button that looked dead.
 *
 * `onDismiss` is required wherever this renders INSIDE /home — the Friends
 * tab and the two modals. Those all already live at /home, so the fallback
 * navigate('/home') is a no-op there and the dismiss button appears dead.
 * Callers that own a way out (close the modal, switch tab) pass it; only a
 * whole blocked route, which really is somewhere else, relies on the
 * fallback.
 */
export default function GuestUpsell({ capability, page = false, onDismiss }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const copy = limitCopy(capability);
  if (!copy) return null;

  const startSignup = async () => {
    if (busy) return;
    setBusy(true);
    markGuestSignup();
    navigate('/create-account');
    try { await signOut(auth); } catch { /* the form is already on its way */ }
  };

  return (
    <div className={page ? 'guest-upsell guest-upsell-page' : 'guest-upsell'}>
      <div className="guest-upsell-badge">Guest Mode</div>
      <h2 className="guest-upsell-title">{copy.title}</h2>
      <p className="guest-upsell-reason">{copy.reason}</p>
      <button className="guest-upsell-cta" onClick={startSignup} disabled={busy}>
        {busy ? 'One moment…' : 'Create Free Account'}
      </button>
      <button
        className="guest-upsell-secondary"
        onClick={onDismiss ? onDismiss : () => navigate('/home')}
      >
        Keep Looking Around
      </button>
    </div>
  );
}
