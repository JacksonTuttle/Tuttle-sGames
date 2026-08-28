import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { confirmPasswordReset, verifyPasswordResetCode, signInWithEmailAndPassword } from "firebase/auth";
import { auth } from "../../firebase";
import AuthLayout from "./AuthLayout";
import LoadingDots from "../../components/LoadingDots";
import styles from "./Login.module.css";

export default function ResetPassword() {
  const navigate = useNavigate();

  const [oobCode, setOobCode] = useState("");
  const [firebaseEmail, setFirebaseEmail] = useState("");
  const [loading, setLoading] = useState(true);
  const [validCode, setValidCode] = useState(false);

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // Extract oobCode from hash URL (HashRouter)
useEffect(() => {
  // Give the bundle time to load before parsing URL
  const timeout = setTimeout(() => {
    let params;

    // HASH ROUTER case
    if (window.location.hash.includes("?")) {
      const hashPart = window.location.hash.split("?")[1];
      params = new URLSearchParams(hashPart);
    } 
    // BrowserRouter fallback
    else {
      params = new URLSearchParams(window.location.search);
    }

    const code = params.get("oobCode");
    setOobCode(code);

    if (!code) {
      setError("Invalid or missing reset link.");
      setLoading(false);
      return;
    }

    verifyPasswordResetCode(auth, code)
      .then((emailFromFirebase) => {
        setFirebaseEmail(emailFromFirebase);
        setValidCode(true);
      })
      .catch(() => {
        setError("Reset link is invalid or has expired.");
      })
      .finally(() => setLoading(false));
  }, 150); // ← delay to allow hash to load

  return () => clearTimeout(timeout);
}, []);


  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    try {
      await confirmPasswordReset(auth, oobCode, password);
      setSuccess("Password updated! Signing you in...");
      await signInWithEmailAndPassword(auth, firebaseEmail, password);
      navigate("/home");
    } catch (err) {
      console.error(err);
      setError("Password reset failed. Try again.");
    }
  };

  if (loading) return <p style={{ color: "white" }}><LoadingDots /></p>;

  return (
    <AuthLayout>
      <div className={styles.loginBox}>
        <h1 className={styles.title}>Reset Password</h1>

        {/* ── EVERY ERROR IS SHOWN, NOT JUST THE DEAD-LINK ONE ─────────────────
            This was `error && !validCode`, so anything that went wrong AFTER the
            link checked out was set into state and never rendered: mismatched
            passwords and a failed reset both left the player tapping Update
            Password and watching nothing happen. On the screen somebody reaches
            because they are already locked out.

            The "Request New Reset Link" button stays behind !validCode, because
            that is the only error a new link would fix — offering it for a typo
            in the confirm box would send somebody back to their inbox to solve
            a problem that is on the page in front of them. */}
        {error && (
          <>
            <p className={styles.errorText}>{error}</p>
            {!validCode && (
              <button className={styles.button} onClick={() => navigate("/forgot-password")}>
                Request New Reset Link
              </button>
            )}
          </>
        )}

        {success && <p className={styles.successText}>{success}</p>}

        {validCode && !success && (
          <form onSubmit={handleSubmit}>
            {/* ── WHOSE PASSWORD THIS RESETS IS NOT A FIELD ──────────────────
                It is decided by the oobCode in the link, which Firebase issued
                and mailed to that account, and confirmPasswordReset below reads
                the account out of the code — never out of anything typed here.
                So this box is an ANSWER, not a question: it shows whose reset
                link was opened, and it is read-only because there is nothing a
                different value could change.

                It used to be a blank input you had to fill in, checked against
                the code's address before submitting. That check protected
                nothing — a wrong address could only ever refuse your own reset —
                and it turned a mistyped email into "Email does not match this
                reset request", which reads as an accusation on the one screen
                where somebody is already locked out and anxious. */}
            <label className={styles.label}>Resetting the password for</label>
            <input
              type="email"
              className={styles.input}
              value={firebaseEmail}
              readOnly
              aria-readonly="true"
              tabIndex={-1}
              style={{ opacity: 0.75, cursor: "not-allowed" }}
            />

            <label className={styles.label}>New Password</label>
            <input
              type="password"
              className={styles.input}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter new password"
            />

            <label className={styles.label}>Confirm Password</label>
            <input
              type="password"
              className={styles.input}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm new password"
            />

            <button type="submit" className={styles.button}>
              Update Password
            </button>
          </form>
        )}
      </div>
    </AuthLayout>
  );
}
