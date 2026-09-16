import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { signInWithEmailAndPassword, onAuthStateChanged } from "firebase/auth";
import { auth } from "../../firebase";
import { signInAsGuest, isGuestModeDisabled } from "../../utils/social/guest";
import { completeRedirectSignIn, providerErrorMessage } from "../../utils/social/authProviders";
import { loadRemember, saveRemember, applyPersistence } from "../../utils/auth/rememberMe";
import ProviderButtons from "./ProviderButtons";
import AuthLayout from "./AuthLayout";
import styles from "./Login.module.css";

/** The games a stranger is told about, in the share image's order. */
const GAME_CHIPS = ['3D Mini Golf', 'Word Hunt', 'Racing', 'Turtle Warfare', 'Idle Tycoon', 'Card Games'];

export default function Login() {
  const navigate = useNavigate();

  // If the user is already signed in, skip the login screen entirely
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, user => {
      if (user) navigate("/home", { replace: true });
    });
    return unsub;
  }, [navigate]);

  // "Remember me": ticked by default, and the remembered address goes straight
  // into the email box. See utils/auth/rememberMe.js for what the tick means.
  const [remembered] = useState(loadRemember);
  const [remember, setRemember] = useState(remembered.remember);
  const [email, setEmail] = useState(remembered.email);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [guestBusy, setGuestBusy] = useState(false);

  // A sign-in that finished by REDIRECT lands back here already signed in, and
  // the effect above sends it on to /home. This is only for the other outcome:
  // without it a failed redirect returns to a login screen that never says
  // why, which is indistinguishable from the button doing nothing.
  useEffect(() => {
    let live = true;
    completeRedirectSignIn().then(({ error }) => {
      if (live && error) setError(providerErrorMessage(error, "google"));
    });
    return () => { live = false; };
  }, []);

  // The persistence is applied on load and on every toggle rather than inside
  // handleLogin, because the Google button signs in on its own and would
  // otherwise ignore the box.
  useEffect(() => { applyPersistence(remember); }, [remember]);

  // Guest mode depends on the Anonymous provider being switched on in the
  // Firebase console. If it isn't, say so plainly rather than showing the
  // generic sign-in failure — it's a setup step, not a user mistake.
  const handleGuest = async () => {
    setError("");
    setGuestBusy(true);
    try {
      await signInAsGuest();
      navigate("/home");
    } catch (err) {
      setError(isGuestModeDisabled(err)
        ? "Guest mode isn't switched on yet. Enable Anonymous sign-in in Firebase."
        : "Couldn't start a guest session. Try again.");
      setGuestBusy(false);
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setError("");

    if (!email.includes("@") || !email.includes(".")) {
      setError("Enter a valid email.");
      return;
    }

    try {
      await signInWithEmailAndPassword(auth, email, password);
      saveRemember(remember, email);
      navigate("/home"); // or your actual homepage
    } catch {
      // The reason is deliberately not shown. Firebase distinguishes "no such
      // user" from "wrong password", and repeating that back tells anybody with
      // a list of addresses which ones have accounts here.
      setError("Invalid email or password.");
    }
  };

  return (
    <AuthLayout>
      <div className={styles.loginBox}>
        <h1 className={styles.title}>Tuttle's Games</h1>

        {/* THE PITCH, ABOVE THE FORM. A stranger from an ad landed on a sign-in
            box that said nothing about the games and put "Play as guest" below
            the fold. This is the share image's own line and chips, and the
            guest button is the first thing after them - the page answers the
            ad before it asks for anything. No casino chip, on purpose: the ads
            cannot name those games (marketing/ads/copy.mjs says why) and the
            landing page is what their reviewer reads. */}
        <p className={styles.pitch}>A dozen free games. One coin balance. Play against your friends.</p>
        <ul className={styles.chips} aria-label="Games">
          {GAME_CHIPS.map(g => <li key={g}>{g}</li>)}
        </ul>
        <button className={styles.guestButton} onClick={handleGuest} disabled={guestBusy}>
          {guestBusy ? "STARTING…" : "PLAY AS GUEST"}
        </button>
        <p className={styles.guestHint}>
          Mini golf, Word Hunt, the card games and Grand Prix — no account needed.
          Coins, friends, daily boards and stats need a free account.
        </p>

        <div className={styles.guestDivider}><span>or sign in</span></div>

        {error && <p className={styles.errorText}>{error}</p>}

        {/* EMAIL */}
        <label className={styles.label}>Email</label>
        <input
          className={styles.input}
          placeholder="email@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />

        {/* PASSWORD */}
        <label className={styles.label}>Password</label>
        <div className={styles.passwordInputContainer}>
          <input
            className={styles.input}
            type={showPassword ? "text" : "password"}
            placeholder="Enter Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <span className={styles.eyeIcon} onClick={() => setShowPassword(!showPassword)}>
            {showPassword ? "🙈" : "👁️"}
          </span>
        </div>

        {/* REMEMBER ME — ticked keeps the sign-in across visits (Firebase's
            default, now said out loud) and fills the address in next time;
            unticked ends it when the browser closes, for a shared phone. */}
        <label className={styles.agreeRow}>
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => { setRemember(e.target.checked); if (!e.target.checked) saveRemember(false); }}
          />
          <span>Remember me on this device</span>
        </label>

        {/* LOGIN BUTTON */}
        <button className={styles.button} onClick={handleLogin}>
          SIGN IN
        </button>

        {/* One tap instead of an email and a password. Below the form rather
            than above it, because the people already holding an account here
            hold an email one — putting a new path first would ask every
            returning player to read past it. */}
        <ProviderButtons onSignedIn={() => { saveRemember(remember); navigate("/home"); }} onError={setError} />

        <Link to="/forgot-password" className={styles.forgot}>
          Forgot Password?
        </Link>

        <div className={styles.bottomText}>
          Don't have an account? <Link to="/create-account">Sign up</Link>
        </div>
      </div>
    </AuthLayout>
  );
}
