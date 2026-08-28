import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { signOut } from 'firebase/auth';
import { auth } from '../../firebase';
import { sendVerification, submitVerificationCode } from '../../utils/auth/verificationCode';
import AuthLayout from './AuthLayout';
import styles from './Login.module.css';

/** How long before the resend button comes back. Firebase rate-limits these
 *  itself and answers a burst with auth/too-many-requests, which reads to a
 *  player as a broken button rather than as "you already did that". */
export const RESEND_COOLDOWN_S = 60;

/** How often to ask Firebase whether the address has been confirmed yet. */
const POLL_MS = 4000;

/**
 * VerifyEmail — the screen a brand-new account waits on.
 *
 * ── A CODE, AND NOTHING ELSE ────────────────────────────────────────────────
 *
 * Six digits, typed here. There is no link and no "I've confirmed it" button:
 * this screen used to grow those whenever the code service could not be
 * reached, which meant the flow somebody got depended on a thing they could not
 * see. See verificationCode.js — the fallback is gone at the source, so there
 * is only one shape to render.
 *
 * ── IT STILL POLLS, FOR THE ACCOUNT THAT WAS CONFIRMED SOMEWHERE ELSE ───────
 *
 * Typing the code navigates by itself, so the poll is not what normally gets
 * anybody off this screen. It is here for the session that is already verified
 * when it arrives — a second tab, another device, an admin — which would
 * otherwise sit on a code box for an address that needs no confirming.
 *
 * The poll is `user.reload()` rather than a re-render, because emailVerified is
 * baked into the cached ID token: the flag does not change on its own, no
 * matter how many times React looks at it. Nothing here would work without that
 * reload, and it is the single most likely thing to be "tidied" out.
 */
export default function VerifyEmail() {
  const navigate = useNavigate();
  const user = auth.currentUser;
  const [sending, setSending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const doneRef = useRef(false);

  // ── ONE WAY IN ────────────────────────────────────────────────────────────
  //
  // This screen used to decide its own shape from what the first send returned:
  // a six-digit box if the code service answered, or link wording and an
  // "I've confirmed it" button if it had fallen back. So the flow a person got
  // depended on something they could not see, and when the code service broke
  // the screen silently became a different screen.
  //
  // It is a code, always. sendVerification no longer falls back, so there is no
  // second shape to render and nothing to wait for before rendering the first.
  const [code, setCode] = useState('');
  const [checking, setChecking] = useState(false);

  /** Ask Firebase whether the address has been confirmed since we last looked. */
  const recheck = useCallback(async (announce) => {
    const u = auth.currentUser;
    if (!u || doneRef.current) return;
    try {
      await u.reload();
      if (u.emailVerified) {
        doneRef.current = true;      // stop the poll racing the navigation
        navigate('/home', { replace: true });
        return;
      }
      if (announce) setNote('Not confirmed yet — the code may still be on its way.');
    } catch {
      // A failed reload is a network blip, not a verdict. Saying "not verified"
      // here would accuse somebody of not having done the thing they just did.
      if (announce) setNote('Could not check just now. Try again in a moment.');
    }
  }, [navigate]);

  useEffect(() => {
    const id = setInterval(() => recheck(false), POLL_MS);
    return () => clearInterval(id);
  }, [recheck]);

  // Ask once, on arrival. CreateAccount has already sent a code, so this is
  // usually answered by the resend cooldown rather than by a second mail — and
  // that is not an error, which is why a `waitMs` refusal is not shown. It is
  // also what catches an address confirmed before this screen loaded.
  useEffect(() => {
    let gone = false;
    (async () => {
      const res = await sendVerification();
      if (gone) return;
      if (res.alreadyVerified) { navigate('/home', { replace: true }); return; }
      // A cooldown here is expected — the signup just sent one. Not an error.
      if (res.error && !res.waitMs) setError(res.error);
      setCooldown(RESEND_COOLDOWN_S);
    })();
    return () => { gone = true; };
  }, [navigate]);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const id = setTimeout(() => setCooldown(c => c - 1), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);

  const resend = async () => {
    const u = auth.currentUser;
    if (!u || sending || cooldown > 0) return;
    setSending(true);
    setError('');
    setNote('');
    const res = await sendVerification(u);
    if (res.error) {
      setError(res.error);
    } else {
      setNote('Sent. It can take a minute, and it may land in spam.');
      setCooldown(RESEND_COOLDOWN_S);
    }
    setSending(false);
  };

  const submit = async (e) => {
    e?.preventDefault?.();
    if (checking || code.trim().length !== 6) return;
    setChecking(true);
    setError('');
    setNote('');
    const res = await submitVerificationCode(code);
    setChecking(false);
    if (res.ok) {
      doneRef.current = true;
      navigate('/home', { replace: true });
      return;
    }
    setError(res.error);
    // A dead code is not worth retyping into. Clearing it stops somebody
    // hammering the same six digits at a code that has expired or locked.
    if (res.verdict === 'expired' || res.verdict === 'locked') setCode('');
  };

  const useAnotherAccount = async () => {
    // Signing out is the only way off this screen, and somebody who typed their
    // address wrong needs it — otherwise the account is a dead end holding a
    // mailbox they cannot read.
    await signOut(auth);
    navigate('/', { replace: true });
  };

  return (
    <AuthLayout>
      <div className={styles.loginBox}>
        <h1 className={styles.title}>Confirm your email</h1>

        <p className={styles.guestHint}>
          We sent a six-digit code to <strong>{user?.email || 'your email address'}</strong>.
        </p>

        {note && <p className={styles.successText}>{note}</p>}
        {error && <p className={styles.errorText}>{error}</p>}

        <form onSubmit={submit}>
          <input
            className={styles.input}
            value={code}
            onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="000000"
            aria-label="Six-digit code"
            /* inputMode numeric brings up the number pad rather than a full
               keyboard, and one-time-code lets a phone offer the code
               straight from the notification without opening the mail. */
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            style={{ textAlign: 'center', letterSpacing: '0.5em', fontSize: 22 }}
          />
          <button
            className={styles.button}
            type="submit"
            disabled={checking || code.length !== 6}
            style={{ opacity: checking || code.length !== 6 ? 0.5 : 1 }}
          >
            {checking ? 'Checking…' : 'Confirm'}
          </button>
        </form>

        <button
          className={styles.button}
          onClick={resend}
          disabled={sending || cooldown > 0}
          style={{ opacity: sending || cooldown > 0 ? 0.5 : 1, marginTop: 10 }}
        >
          {cooldown > 0 ? `Resend in ${cooldown}s` : 'Send it again'}
        </button>

        <div className={styles.bottomText}>
          Wrong address?{' '}
          <button className={styles.linkLikeBtn} onClick={useAnotherAccount}>
            Start over
          </button>
        </div>
      </div>
    </AuthLayout>
  );
}
