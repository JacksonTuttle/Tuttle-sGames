import { useNavigate } from 'react-router-dom';

/**
 * A back button that works even when there is nothing behind it.
 *
 * ── THE CASE THAT BREAKS THE ORDINARY ONE ───────────────────────────────────
 *
 * `navigate(-1)` is right whenever the page was reached from somewhere inside
 * the app — Settings, say. In a tab that OPENED on this page it does nothing at
 * all: the browser has no earlier entry to go to, so the arrow is a control
 * that visibly does nothing, which reads as a broken app rather than as a tab
 * with no history.
 *
 * That is not a hypothetical. The sign-up screen links to the Terms and the
 * Privacy Policy with `target="_blank"`, deliberately — a same-tab link would
 * throw away a half-filled form, name, email and both passwords, to go and read
 * a document. So the common way these two pages are opened is the one where
 * going back is impossible.
 *
 * ── HOW IT KNOWS ────────────────────────────────────────────────────────────
 *
 * React Router keeps an index in `history.state.idx`, counting from 0 at the
 * first entry of the tab. Zero (or missing, which is what a plain load gives)
 * means there is nothing behind this page and the fallback is the honest
 * answer.
 *
 * Reading history rather than tracking it in state on purpose: a hook that
 * counted its own navigations would be wrong the moment somebody arrived by
 * pasting the URL, which is exactly the case being handled.
 */
export function useBackOrHome(fallback = '/') {
  const navigate = useNavigate();
  return () => {
    const idx = window.history.state?.idx;
    if (typeof idx === 'number' && idx > 0) navigate(-1);
    else navigate(fallback, { replace: true });
  };
}
