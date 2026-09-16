import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { createUserWithEmailAndPassword, updateProfile, fetchSignInMethodsForEmail } from "firebase/auth";
import { sendVerification } from "../../utils/auth/verificationCode";
import { signupErrors, passwordStrength as strengthOf } from "../../utils/auth/signupValidation";
import { auth } from "../../firebase";
import { clearGuestSignup } from "../../utils/social/guest";
import ProviderButtons from "./ProviderButtons";
import AuthLayout from "./AuthLayout";
import styles from "./Login.module.css";

export default function CreateAccount() {
  const navigate = useNavigate();
  // A guest arriving from "Create Free Account" set a marker so the sign-out
  // on the way here could not bounce them to the sign-in page (see
  // markGuestSignup). This form is where it is consumed.
  useEffect(() => { clearGuestSignup(); }, []);

  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    email: "",
    password: "",
    confirmPassword: "",
  });

  // WORKED OUT WHILE RENDERING, not kept in state and refilled by an effect.
  // Both of these are pure functions of what has been typed, and holding them
  // in state meant they were always one keystroke behind the boxes — including
  // for the Create Account button, which is gated on them. See
  // utils/auth/signupValidation.js for what that let through.
  const errors = signupErrors(form);
  const passwordStrength = strengthOf(form.password);

  /**
   * WHEN A FIELD'S ERROR IS SHOWN, as opposed to when it exists.
   *
   * `errors` is computed from the form on every render (see above), which is
   * right for gating the button — but it was also what decided whether the red
   * text was painted, so a brand-new player opening this screen was greeted by
   * "Enter a valid email address" and "Password must be at least 8 characters"
   * under two boxes they had not touched yet. Found by the site QA pass, in a
   * screenshot of the pristine form. The first screen a new player sees was
   * telling them off for nothing.
   *
   * A message now waits until the player has LEFT that field (blur) or tried
   * to submit. The gating on the button is untouched: a form with errors is
   * still not submittable for a single render, shown or not.
   */
  const [touched, setTouched] = useState({});
  const [triedSubmit, setTriedSubmit] = useState(false);
  const show = (field) => touched[field] || triedSubmit;
  const handleBlur = (e) => setTouched((t) => ({ ...t, [e.target.name]: true }));

  const [emailInUse, setEmailInUse] = useState(false);
  const [checkingEmail, setCheckingEmail] = useState(false);
  const [firebaseError, setFirebaseError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  /**
   * AGREED TO THE TERMS AND THE PRIVACY POLICY.
   *
   * Unticked to start, and it has to stay that way: a box that arrives already
   * ticked is not an agreement, it is a notice, and it is the one detail that
   * makes the difference legally as well as honestly.
   *
   * Both documents already exist and are already linked from Settings — what
   * was missing was anybody ever being ASKED. See the note on the Google
   * buttons for why this gates those too.
   */
  const [agreed, setAgreed] = useState(false);
  const AGREE_FIRST = "Please agree to the Terms and the Privacy Policy first.";


  // Check if email already exists in Firebase
  useEffect(() => {
    if (!form.email.includes("@") || !form.email.includes(".")) {
      setEmailInUse(false);
      return;
    }

    const timeout = setTimeout(async () => {
      setCheckingEmail(true);
      try {
        const methods = await fetchSignInMethodsForEmail(auth, form.email);
        setEmailInUse(methods.length > 0);
      } catch (err) {
        console.error(err);
      }
      setCheckingEmail(false);
    }, 300);

    return () => clearTimeout(timeout);
  }, [form.email]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm({ ...form, [name]: value });
  };




  const allFieldsFilled =
    form.firstName && form.lastName && form.email && form.password && form.confirmPassword;

  const noErrors = !errors.email && !errors.password && !errors.confirmPassword;

  const handleSubmit = async (e) => {
  e.preventDefault();
  setFirebaseError("");
  // Every field's message becomes visible from here on, whatever was blurred.
  setTriedSubmit(true);

  // The button below is disabled without this, but a disabled attribute is
  // advice — it does nothing for a stale render or for anybody with the
  // inspector open. The gate that matters is the one in the handler.
  if (!agreed) { setFirebaseError(AGREE_FIRST); return; }
  if (!allFieldsFilled || !noErrors || emailInUse) return;

  try {
    const credential = await createUserWithEmailAndPassword(auth, form.email, form.password);
    await updateProfile(credential.user, {
      displayName: `${form.firstName.trim()} ${form.lastName.trim()}`,
    });
    // SENT HERE, NOT ON THE VERIFY SCREEN. The screen can resend, but the first
    // one goes out as part of creating the account: a person who closes the tab
    // before it renders should still find the link waiting for them.
    //
    // A failure to send is deliberately not fatal. The account exists either
    // way, and the verify screen has a resend button — bouncing somebody back
    // to a signup form for an account that was already created would leave them
    // unable to make it again ("this email is already registered") and unable
    // to get in.
    //
    // THROUGH sendVerification, NOT sendEmailVerification. This called Firebase's
    // link mail directly, hard-coded, which meant sign-up ignored the code
    // service entirely: a new account got a LINK from here and then, if the
    // callable was working, a CODE from the verify screen — two different proofs
    // for one address, in whichever order the mail server felt like. And when
    // the callable was NOT working the fallback happened twice over, which is
    // how a fresh sign-up managed to hit Firebase's own rate limit and land on
    // "Too many requests just now".
    //
    // sendVerification asks for a code and falls back to the link by itself, so
    // there is one decision about which proof to ask for and it is made in one
    // place.
    try {
      await sendVerification(credential.user);
    } catch (sendErr) {
      console.error('verification email did not send', sendErr);
    }
    navigate("/verify-email");
  } catch (err) {
    console.error(err);

    if (err.code === "auth/email-already-in-use") {
      setFirebaseError("This email is already registered. Please use another email.");
    } else {
      setFirebaseError("Failed to create account. Try again.");
    }
  }
};

  return (
    <AuthLayout>
      <div className={styles.loginBox}>
        <h1 className={styles.title}>Create Account</h1>

        {firebaseError && <p className={styles.errorText}>{firebaseError}</p>}

        {/* ABOVE THE FORM here, and below it on the sign-in screen, and the
            difference is deliberate: somebody on this page has no account yet,
            so the shortest way to one belongs first. The same tap signs them in
            next time — a provider account has no separate "sign up". */}
        <ProviderButtons
          onSignedIn={() => navigate("/home")}
          onError={setFirebaseError}
          blocked={agreed ? null : AGREE_FIRST}
        />
        <div className={styles.guestDivider}><span>or</span></div>

        <form onSubmit={handleSubmit}>
          {/* FIRST NAME */}
          <label className={styles.label}>First Name</label>
          <input
            className={styles.input}
            name="firstName"
            value={form.firstName}
            onChange={handleChange}
            placeholder="First Name"
            maxLength={19}
          />

          {/* LAST NAME */}
          <label className={styles.label}>Last Name</label>
          <input
            className={styles.input}
            name="lastName"
            value={form.lastName}
            onChange={handleChange}
            placeholder="Last Name"
            maxLength={19}
          />

          {/* EMAIL */}
          <label className={styles.label}>Email</label>
          <input
            className={styles.input}
            name="email"
            value={form.email}
            onChange={handleChange}
            onBlur={handleBlur}
            placeholder="email@example.com"
          />
          {show('email') && errors.email && <p className={styles.errorText}>{errors.email}</p>}
          {emailInUse && <p className={styles.errorText}>This email is already registered.</p>}

          {/* PASSWORD */}
          <label className={styles.label}>Password</label>
          <div className={styles.passwordInputContainer}>
            <input
              className={styles.input}
              type={showPassword ? "text" : "password"}
              name="password"
              value={form.password}
              onChange={handleChange}
              onBlur={handleBlur}
              placeholder="Password"
            />
            <span className={styles.eyeIcon} onClick={() => setShowPassword(!showPassword)}>
              {showPassword ? "🙈" : "👁️"}
            </span>
          </div>
          {show('password') && errors.password && <p className={styles.errorText}>{errors.password}</p>}

          {/* STRENGTH BAR */}
          {form.password && (
            <div className={styles.strengthContainer}>
              <div
                className={`${styles.strengthBar} ${
                  passwordStrength === "Weak"
                    ? styles.strengthWeak
                    : passwordStrength === "Medium"
                    ? styles.strengthMedium
                    : passwordStrength === "Strong"
                    ? styles.strengthStrong
                    : ""
                }`}
              ></div>
            </div>
          )}

          {/* CONFIRM PASSWORD */}
          <label className={styles.label}>Confirm Password</label>
          <div className={styles.passwordInputContainer}>
            <input
              className={styles.input}
              type={showConfirmPassword ? "text" : "password"}
              name="confirmPassword"
              value={form.confirmPassword}
              onChange={handleChange}
              onBlur={handleBlur}
              placeholder="Confirm Password"
            />
            <span
              className={styles.eyeIcon}
              onClick={() => setShowConfirmPassword(!showConfirmPassword)}
            >
              {showConfirmPassword ? "🙈" : "👁️"}
            </span>
          </div>
          {show('confirmPassword') && errors.confirmPassword && (
            <p className={styles.errorText}>{errors.confirmPassword}</p>
          )}

          {/* AGREEING IS A TAP ON THE BOX, AND THE LINKS OPEN IN A NEW TAB.
              Same-tab links here would throw away everything typed into the
              form — name, email, both passwords — to go and read a document,
              and a player who did that once would not do it again. */}
          <label className={styles.agreeRow}>
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
            />
            <span>
              I agree to the{" "}
              <Link to="/terms" target="_blank" rel="noopener noreferrer">Terms of Use</Link>
              {" "}and the{" "}
              <Link to="/privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</Link>.
            </span>
          </label>

          {/* SUBMIT */}
          <button
            className={styles.button}
            type="submit"
            disabled={!agreed || !allFieldsFilled || !noErrors || emailInUse || checkingEmail}
            style={{
              opacity: !agreed || !allFieldsFilled || !noErrors || emailInUse || checkingEmail ? 0.5 : 1,
              cursor:
                !agreed || !allFieldsFilled || !noErrors || emailInUse || checkingEmail
                  ? "not-allowed"
                  : "pointer",
            }}
          >
            SUBMIT
          </button>
        </form>

        <div className={styles.bottomText}>
          Already have an account? <Link to="/">Sign in</Link>
        </div>
      </div>
    </AuthLayout>
  );
}
