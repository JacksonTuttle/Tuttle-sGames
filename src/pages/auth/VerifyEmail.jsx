import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { signOut } from 'firebase/auth';
import { auth } from '../../firebase';
import { sendVerification, submitVerificationCode, BY_CODE } from '../../utils/auth/verificationCode';
import AuthLayout from './AuthLayout';
import styles from './Login.module.css';

/** How long before the resend button comes back. Firebase rate-limits these
 *  itself and answers a burst with auth/too-many-requests, which reads to a
 *  player as a broken button rather than as "you already did that". */
export const RESEND_COOLDOWN_S = 60;

/** How often to ask Firebase whether the link has been followed yet. */
const POLL_MS = 4000;

/**
 * VerifyEmail — the screen a brand-new account waits on.
 *
 * ── IT CHECKS BY ITSELF ─────────────────────────────────────────────────────
 *
 * The link opens in whatever app owns email on that phone, and coming back to
 * the game is a separate deliberate act — so a screen that only offered a
 * "I've verified" button would be asking somebody to do the same thing twice.
 * It polls instead, and the button stays for anyone who would rather press it.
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

  // WHICH PROOF THIS PROJECT CAN ACTUALLY ASK FOR.
  //
  // A typed code needs a Cloud Function; if none is deployed the app falls back
  // to Firebase's own link email. Rather than guess, the screen asks — the
  // first send reports which way it went, and the screen becomes that screen.
  // Until it answers, neither the code box nor the link wording is shown: a
  // form that changes shape a second after it renders is worse than one that
  // takes a moment to arrive.
  const [method, setMethod] = useState(null);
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
      if (announce) setNote('Not confirmed yet — the link may still be on its way.');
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

  // Ask once, on arrival, which kind of proof is available. CreateAccount has
  // already sent the first one; this call is what tells the SCREEN which one it
  // was, and it is why an already-sent code is answered with a cooldown rather
  // than a second mail.
  useEffect(() => {
    let gone = false;
    (async () => {
      const res = await sendVerification();
      if (gone) return;
      setMethod(res.method);
      if (res.alreadyVerified) { navigate('/home', { replace: true }); return; }
      // A cooldown here is expected — the signup just sent one. Not an error.
      if (res.error && !res.waitMs) setError(res.error);
      if (res.method === BY_CODE) setCooldown(RESEND_COOLDOWN_S);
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
    setMethod(res.method);
    if (res.error) {
      setError(res.error);
    } else {
      setNote(res.method === BY_CODE
        ? 'Sent. It can take a minute, and it may land in spam.'
        : 'Link sent. It can take a minute, and it may land in spam.');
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
          {method === BY_CODE
            ? <>We sent a six-digit code to <strong>{user?.email || 'your email address'}</strong>.</>
            : <>We sent a link to <strong>{user?.email || 'your email address'}</strong>.
              Open it, and this page will let you straight in.</>}
        </p>

        {note && <p className={styles.successText}>{note}</p>}
        {error && <p className={styles.errorText}>{error}</p>}

        {method === BY_CODE ? (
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
        ) : (
          <button className={styles.button} onClick={() => recheck(true)}>
            I&rsquo;ve confirmed it
          </button>
        )}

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
