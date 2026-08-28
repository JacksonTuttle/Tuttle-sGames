/**
 * ProviderButtons — "Continue with Google", and whatever else is offered.
 *
 * ONE COMPONENT ON BOTH SCREENS, because on a provider sign-in there is no
 * difference between signing in and signing up: the same tap creates the
 * account if there is not one and opens it if there is. Two copies of these
 * buttons would be two places for that to drift, and the wording that promises
 * it ("Continue with") would only be true on one of them.
 *
 * WHICH providers appear is decided by OFFERED in utils/authProviders — Apple
 * is built and currently not offered, so its mark below is unused on purpose
 * and comes back the moment its id is added to that list.
 *
 * The marks are drawn rather than fetched. Everything in this app is
 * self-hosted on GitHub Pages, and a logo pulled from a CDN is a login screen
 * that half-renders on a bad connection — on the one screen where a player has
 * no way to tell a broken image from a broken app.
 */
import { useState } from 'react';
import {
  AUTH_PROVIDERS, signInWithProvider, providerErrorMessage,
} from '../../utils/social/authProviders';
import styles from './Login.module.css';

function GoogleMark() {
  // Google's four-colour G, as paths. Their brand terms require the official
  // colours rather than a tinted one.
  return (
    <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
      <path fill="#4285F4" d="M45.1 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h11.8c-.5 2.7-2 5-4.4 6.6v5.5h7.1c4.2-3.8 6.6-9.5 6.6-16.1z" />
      <path fill="#34A853" d="M24 46c6 0 11-2 14.5-5.4l-7.1-5.5c-2 1.3-4.5 2.1-7.4 2.1-5.7 0-10.6-3.9-12.3-9.1H4.3v5.7C7.8 41.1 15.3 46 24 46z" />
      <path fill="#FBBC05" d="M11.7 28.1c-.4-1.3-.7-2.7-.7-4.1s.3-2.8.7-4.1v-5.7H4.3C2.8 17.1 2 20.4 2 24s.8 6.9 2.3 9.8l7.4-5.7z" />
      <path fill="#EA4335" d="M24 10.8c3.2 0 6.1 1.1 8.4 3.3l6.3-6.3C34.9 4.2 30 2 24 2 15.3 2 7.8 6.9 4.3 14.2l7.4 5.7c1.7-5.2 6.6-9.1 12.3-9.1z" />
    </svg>
  );
}

function AppleMark() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor">
      <path d="M16.4 12.8c0-2.3 1.9-3.4 2-3.5-1.1-1.6-2.8-1.8-3.4-1.8-1.4-.1-2.8.9-3.5.9s-1.8-.9-3-.8c-1.5 0-2.9.9-3.7 2.3-1.6 2.7-.4 6.8 1.1 9 .8 1.1 1.7 2.3 2.9 2.2 1.2 0 1.6-.7 3-.7s1.8.7 3 .7c1.2 0 2-1.1 2.8-2.2.9-1.3 1.2-2.5 1.3-2.6-.1 0-2.5-1-2.5-3.5zM14.2 5.9c.6-.8 1.1-1.9 1-3-.9 0-2 .6-2.7 1.4-.6.7-1.1 1.8-1 2.9 1 .1 2-.5 2.7-1.3z" />
    </svg>
  );
}

const MARKS = { google: <GoogleMark />, apple: <AppleMark /> };

/**
 * `blocked` is a REASON or null, and it exists because of the sign-up screen.
 *
 * A tap on "Continue with Google" over there CREATES an account — that is the
 * whole point of the wording — so the terms checkbox has to gate it as surely
 * as it gates the Submit button. Without this the agreement was one tap away
 * from being optional, and the tap that skipped it was the fastest way in.
 *
 * A reason rather than a boolean so the button can say why it is dead. A
 * disabled control with no explanation reads as a broken app, which on a login
 * screen is the one place a player cannot work around it.
 *
 * Left null on the SIGN-IN screen, where these buttons open an account that
 * already exists and agreed once.
 */
export default function ProviderButtons({ onSignedIn, onError, blocked = null }) {
  // Which provider is mid-flight, so only that button says so — disabling both
  // with one flag makes the other look broken rather than busy.
  const [busy, setBusy] = useState(null);

  const go = async (id) => {
    if (busy) return;
    // Checked here as well as on the button's `disabled`, because a disabled
    // attribute is advice: it does nothing for a keyboard Enter on a stale
    // render, and nothing at all for anybody who has opened the inspector.
    if (blocked) { onError(blocked); return; }
    onError('');
    setBusy(id);
    try {
      const user = await signInWithProvider(id);
      // null means they closed the window, or a redirect is now in flight and
      // this page is on its way out. Neither is an error and neither is a
      // sign-in, so there is nothing to do but let the button come back.
      if (user) onSignedIn(user);
    } catch (err) {
      console.error(`${id} sign-in failed:`, err);
      onError(providerErrorMessage(err, id));
    }
    setBusy(null);
  };

  return (
    <div className={styles.providerRow}>
      {AUTH_PROVIDERS.map(p => (
        <button
          key={p.id}
          type="button"
          className={styles.providerButton}
          disabled={busy === p.id || !!blocked}
          title={blocked || undefined}
          style={blocked ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}
          onClick={() => go(p.id)}
        >
          <span className={styles.providerMark}>{MARKS[p.id]}</span>
          {busy === p.id ? 'Opening…' : `Continue with ${p.name}`}
        </button>
      ))}
    </div>
  );
}
