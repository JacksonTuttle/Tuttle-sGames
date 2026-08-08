import { useNavigate } from 'react-router-dom';
import { signOut } from 'firebase/auth';
import { auth } from '../firebase';
import { limitCopy } from '../utils/guest';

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
 */
export default function GuestUpsell({ capability, page = false }) {
  const navigate = useNavigate();
  const copy = limitCopy(capability);
  if (!copy) return null;

  const startSignup = async () => {
    try { await signOut(auth); } catch { /* navigate anyway */ }
    navigate('/create-account');
  };

  return (
    <div className={page ? 'guest-upsell guest-upsell-page' : 'guest-upsell'}>
      <div className="guest-upsell-badge">Guest Mode</div>
      <h2 className="guest-upsell-title">{copy.title}</h2>
      <p className="guest-upsell-reason">{copy.reason}</p>
      <button className="guest-upsell-cta" onClick={startSignup}>
        Create Free Account
      </button>
      <button className="guest-upsell-secondary" onClick={() => navigate('/home')}>
        Keep Looking Around
      </button>
    </div>
  );
}
