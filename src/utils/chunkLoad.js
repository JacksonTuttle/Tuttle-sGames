/**
 * chunkLoad.js — telling "the code for that screen did not arrive" apart from
 * "that screen has a bug".
 *
 * ── THE LOG ENTRY THIS IS FOR ───────────────────────────────────────────────
 *
 * "Importing a module script failed." — twelve times in a minute, one person,
 * routes /turtle and /daily-racer, build 2.104.16.0. That build had been live
 * for ten hours and was not replaced for another hour and a half, so this was
 * NOT the stale-tab-after-a-deploy case lazyRoute.js heals with a reload. It
 * was a phone that could not fetch a chunk at all — no signal, or a network
 * that reaches Firestore and not GitHub Pages — and here is what the app did
 * with that:
 *
 *   - showed "That screen fell over", with a monospace error underneath, for
 *     a screen with nothing wrong with it;
 *   - filed a crash report for it, and again on every reload, because the
 *     report throttle lives in memory and the Reload button empties it;
 *   - and had React file a SECOND report for the same event — "Minified React
 *     error #520", which is React saying it retried a concurrent render
 *     synchronously after it threw, and whose actual cause is the same
 *     import failure.
 *
 * Two open issues, both saying the same thing, neither of which any change to
 * the turtle or the racer could fix. The triage rule is that a log full of
 * things that are not bugs is one nobody reads, so this is the module that
 * lets the boundary and the logger recognise the case.
 *
 * ── MATCHED BY MESSAGE, AND WHY THAT IS ACCEPTABLE HERE ─────────────────────
 *
 * lazyRoute.js deliberately does NOT match messages when deciding whether to
 * reload, because a self-heal that only works on browsers whose wording is on
 * the list is one that silently stops working. This is a different decision
 * with a different cost: an unknown wording here means a network failure gets
 * the ordinary crash screen and an ordinary report — which is today's
 * behaviour, not a regression. So the list is the three engines this family
 * uses, plus the two Vite/webpack forms for completeness.
 *
 * ── AND THE THROTTLE HAD TO FOLLOW THE RELOAD ───────────────────────────────
 *
 * The header above names three things that went wrong with the original
 * twelve-in-a-minute report. Two were fixed when this file was written. The
 * third was only described: the app "filed a crash report for it, and again on
 * every reload, because the report throttle lives in memory and the Reload
 * button empties it."
 *
 * It came back, exactly as written: "A screen's code failed to download while
 * online (Importing a module script failed.)", THREE times in one minute, one
 * person, route /turtle, build 2.141.0.0. Three lines is what one episode of a
 * bad connection costs, because reloading is both the app's own recovery
 * (lazyRoute) and the only button the error screen offers — and every reload
 * starts a fresh, empty throttle.
 *
 * So this one fault keeps its own mark in sessionStorage, which a reload does
 * not clear. One line per tab per quiet window, however many reloads happen
 * inside it. The scope is deliberate and it is NOT the one errorLog uses:
 * errorLog's own header argues that "a reload is a new report of a bug that
 * survived one, and that is worth knowing", which is right for a bug in a
 * screen and wrong here, because the reload is not somebody retrying — it is
 * this app's own recovery path, and counting it is counting ourselves.
 *
 * What the log still answers is the question that decides whether this is a
 * lost deploy or one phone in a tunnel: HOW MANY PEOPLE. Every tab files its
 * own line, so a file missing from gh-pages still shows up as everybody at
 * once, which is the number groupErrors puts on the row.
 */

const CHUNK_MESSAGES = [
  /importing a module script failed/i,                 // Safari
  /failed to fetch dynamically imported module/i,      // Chrome
  /error loading dynamically imported module/i,        // Firefox
  /loading (css )?chunk [\w-]+ failed/i,               // bundler fallbacks
];

/** Is this error a screen's code failing to download, rather than a bug? */
export function isChunkLoadError(error) {
  const message = String(error?.message ?? error ?? '');
  return CHUNK_MESSAGES.some(re => re.test(message));
}

/** Where this tab remembers it has already filed one of these. */
export const REPORT_KEY = 'tg:chunkReportedAt';

/**
 * How long one line covers.
 *
 * The same window as errorLog's own REPEAT_QUIET_MS, so the across-reload
 * bound and the in-memory one agree on what "again" means — and written as a
 * number here rather than imported from there on purpose: errorLog imports
 * THIS module, and the cycle would be real. chunkLoad.test.js asserts the two
 * are equal, because a comment claiming they match is exactly how one of them
 * quietly becomes thirty seconds.
 */
export const REPORT_QUIET_MS = 10 * 60 * 1000;

/**
 * Has enough time passed to file another of these?
 *
 * Pure, and the same shape as lazyRoute's decideReload for the same reason:
 * everything that can go wrong is arithmetic on a stored number a browser is
 * free to hand back as anything at all — missing, empty, "null", or written
 * before the device clock was corrected. A clock that moved backwards counts
 * as stale rather than fresh, because the failure of being wrong that way is
 * one extra line in the log, and the other way is silence for ten minutes
 * that never elapse.
 */
export function decideChunkReport(lastAt, now) {
  const last = Number(lastAt);
  if (!Number.isFinite(last) || last <= 0) return true;
  if (last > now) return true;
  return now - last >= REPORT_QUIET_MS;
}

/* eslint-disable no-empty */
/** Storage that answers rather than throwing — Safari in private mode makes
 *  sessionStorage itself throw on access, and a crash inside the reporting
 *  path turns a missing chunk into a white screen. Unreadable storage reads as
 *  "nothing filed yet", which files the line. */
function readMark() {
  try { return window.sessionStorage.getItem(REPORT_KEY); } catch { return null; }
}
function writeMark(at) {
  try { window.sessionStorage.setItem(REPORT_KEY, String(at)); } catch {}
}
/* eslint-enable no-empty */

/**
 * What to write down about a chunk failure, or null for nothing.
 *
 * OFFLINE IS NOT A BUG. A phone with no network cannot download anything, and
 * a report saying so — queued by Firestore and delivered when the signal comes
 * back — is a line in the log that no code change can ever resolve. Nothing is
 * written.
 *
 * ONCE PER TAB PER QUIET WINDOW. See the header: the reload that heals this is
 * the app's own, and it empties errorLog's in-memory throttle, so one bad
 * connection used to file one line per reload.
 *
 * ONLINE IS WORTH ONE LINE. A chunk that will not load on a working connection
 * is either a deploy that lost a file or a host that is down, and the log is
 * the only way this project would find out. The message is normalised so every
 * browser's wording groups as ONE fault with a title that says what it is,
 * rather than three faults named by three engines' phrasing.
 *
 * `io` is injected only by the tests, which must not read or write the real
 * session storage.
 */
export function chunkLoadReport(error, online = navigator?.onLine !== false, io = {}) {
  if (!online) return null;
  const { read = readMark, write = writeMark, now = () => Date.now() } = io;
  const at = now();
  if (!decideChunkReport(read(), at)) return null;
  // Marked BEFORE the caller does anything with the report. The caller's very
  // next move, on the path this is for, is to reload the page — see
  // ErrorBoundary's Try Again — so "mark it afterwards" is "never".
  write(at);
  const said = String(error?.message ?? error ?? '').slice(0, 120);
  const report = new Error(`A screen's code failed to download while online (${said})`);
  report.stack = String(error?.stack || '');
  return report;
}
