/**
 * signupValidation.js — what is wrong with a half-filled sign-up form.
 *
 * ── WHY THIS IS NOT IN THE COMPONENT ANY MORE ───────────────────────────────
 *
 * CreateAccount used to keep `errors` and `passwordStrength` in state and
 * refill them from an effect on every keystroke:
 *
 *   useEffect(() => {
 *     validateEmail(form.email);            // each of these setErrors(...)
 *     validatePassword(form.password);
 *     validateConfirmPassword(...);
 *   }, [form.email, form.password, form.confirmPassword]);
 *
 * An effect runs after the render it reacts to, so `errors` was always one
 * keystroke behind what was on screen. That is not cosmetic here, because the
 * Create Account button is gated on it:
 *
 *   const noErrors = !errors.email && !errors.password && !errors.confirmPassword;
 *   disabled={!allFieldsFilled || !noErrors || emailInUse || checkingEmail}
 *
 * So the render in which a field FIRST becomes invalid still held the previous,
 * valid, verdict — and if that keystroke was also the one that filled the last
 * empty field, `allFieldsFilled` flipped true in the same render. Both halves
 * of the gate said yes at once and the button went live on a form that had just
 * become invalid. Submitting then failed at Firebase instead of at the field,
 * which is the worst place to find out.
 *
 * None of this needed to be state. Which fields are wrong is a pure function of
 * what has been typed, so the component now works it out while rendering and
 * cannot disagree with itself.
 */

/** Long enough, and with something in it that is not a letter or a number. */
const SPECIAL = /[!@#$%^&*(),.?":{}|<>]/;

/**
 * Strength shown under the password box. Deliberately a different test from
 * the one that blocks submission — this is advice, not a rule.
 */
export function passwordStrength(value) {
  if (!value) return '';
  if (value.length < 8) return 'Weak';
  return /[!@#$%^&*]/.test(value) ? 'Strong' : 'Medium';
}

/**
 * Every problem with the form as typed so far, as { email, password,
 * confirmPassword } — an empty string meaning "nothing wrong with this one".
 *
 * ── EMPTY FIELDS COUNT AS WRONG, WHICH IS DELIBERATE ────────────────────────
 *
 * An empty email and an empty password both come back with a message, so a
 * freshly opened form shows two of them before anything has been typed. That
 * reads as scolding and is worth revisiting — but it is what this form has
 * always done, and this change is about the verdict being a keystroke stale,
 * not about when the verdict is shown. Changing both at once would leave no way
 * to tell which one moved. Kept identical on purpose.
 */
export function signupErrors({ email = '', password = '', confirmPassword = '' } = {}) {
  let passwordError = '';
  if (password.length < 8) passwordError = 'Password must be at least 8 characters.';
  else if (!SPECIAL.test(password)) passwordError = 'Password must contain one special character.';

  return {
    email: email.includes('@') && email.includes('.')
      ? '' : 'Enter a valid email address.',
    password: passwordError,
    confirmPassword: confirmPassword && confirmPassword !== password
      ? 'Passwords do not match.' : '',
  };
}

/** True when nothing is wrong — the half of the submit gate this file owns. */
export function isSignupValid(errors) {
  return !errors.email && !errors.password && !errors.confirmPassword;
}
