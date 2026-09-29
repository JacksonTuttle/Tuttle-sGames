/**
 * lazyRoute.js — surviving a deploy that happens while somebody is playing.
 *
 * ── THE FAILURE, WHICH IS NOT A BUG IN ANY SCREEN ───────────────────────────
 *
 * Every screen in this app is a separate chunk with a content hash in its
 * filename, and `npm run deploy` replaces the whole gh-pages branch — so the
 * moment a deploy lands, every chunk filename the OPEN TABS know about stops
 * existing. Nothing is wrong with the running page; it just holds a map of a
 * site that is no longer there.
 *
 * It surfaces the first time somebody navigates. The lazy import 404s, Suspense
 * gets a rejected promise, and the error boundary shows a broken screen for a
 * route whose code is perfectly fine. Reported from a phone, and confirmed
 * afterwards from the log: a tab on 2.64.0.0 asked for
 * `assets/index-JIXP7Udy.js`, which had been on gh-pages and had been replaced
 * three releases earlier.
 *
 * That is not a rare accident here. The standing rule in this project is that
 * every change goes all the way live, phones keep tabs open for days, and there
 * is no service worker holding old assets — so this is the expected outcome of
 * shipping, and it will happen again on the next deploy and the one after.
 *
 * ── THE ANSWER IS TO RELOAD, ONCE, AND THE "ONCE" IS THE WHOLE PROBLEM ──────
 *
 * A reload fixes it completely: index.html is re-fetched, the new chunk names
 * come with it, and the hash route is preserved so the person lands where they
 * were going. A reload that can repeat is FAR worse than the bug it fixes — a
 * page that reloads, fails, and reloads again is an unbreakable loop on
 * somebody's phone, and no error boundary ever gets to explain it.
 *
 * So the reload is bounded by a timestamp in sessionStorage: at most one per
 * RELOAD_QUIET_MS. The second failure inside that window is re-thrown and
 * becomes an ordinary boundary error, which is a bad screen but a bad screen
 * that holds still and gets logged.
 *
 * sessionStorage and not localStorage on purpose: the bound should last for
 * this tab and this visit, not follow somebody around for weeks after a deploy
 * they have long since picked up.
 *
 * ── ANY REJECTION COUNTS, NOT ONLY THE ONES WE CAN NAME ─────────────────────
 *
 * The obvious tightening is to reload only when the message looks like a chunk
 * failure. The messages are all different and all browser-specific — Safari
 * says "Importing a module script failed.", Chrome says "Failed to fetch
 * dynamically imported module", Firefox says "error loading dynamically
 * imported module" — and the one in our log was Safari's, because this is a
 * family on iPhones. Matching that list means the self-heal quietly stops
 * working on the browser or the version whose wording is not on it, which is
 * exactly the kind of thing nobody notices for months.
 *
 * So every rejection from the factory is treated as a reason to reload. The
 * cost of being wrong is bounded and small: a route module that throws while
 * evaluating — a real bug — costs one reload before the boundary reports it,
 * and the same bug would be caught by the suite long before a phone sees it.
 *
 * ── AND ONE RETRY FIRST, BECAUSE NOT EVERY FAILURE IS A DEPLOY ──────────────
 *
 * From the log: "A screen's code failed to download while online", FIVE times,
 * one person, routes /daily-racer and /word-hunt, build 2.123.5.0 — four hours
 * after that build went live. Nothing had been deployed in between, so the
 * chunk this phone asked for was still sitting on gh-pages exactly where its
 * filename said. It was the fetch that failed, not the file: a phone on a
 * connection good enough for `navigator.onLine` to say true and not good
 * enough to finish a request.
 *
 * Everything above answers that case with a full page reload, which is the
 * WORST available answer to it: it throws away a running app and asks the same
 * bad connection for the whole bundle instead of the one chunk that missed.
 * ErrorBoundary's own comment admits the gap — "Reload is the only retry there
 * is" — because React.lazy caches a rejected import, so going back to the same
 * screen re-throws without asking the network again.
 *
 * So the same request is simply asked for a second time, once, after a short
 * pause. A blip heals with no reload, no error screen and nothing in the log.
 * A chunk that is genuinely gone fails again in milliseconds — a 404 is fast —
 * and the reload below still happens, now about a second later than it did.
 * That second is the whole price, and it is paid only by somebody whose screen
 * was already broken.
 */
import { lazy } from 'react';

/** Where the last reload is remembered, for this tab only. */
export const RELOAD_KEY = 'tg:chunkReloadAt';

/** How long one reload covers. Long enough that a reload-fail-reload loop
 *  cannot form, short enough that a second, genuinely new deploy later in the
 *  same session still heals itself. */
export const RELOAD_QUIET_MS = 15000;

/**
 * How long to wait before asking for the chunk a second time.
 *
 * Not zero. An immediate retry is sent down the same connection in the same
 * instant that just failed, which is the connection deciding twice rather than
 * a second chance. Short enough that nobody reads it as the app hanging —
 * Suspense is still showing its fallback throughout.
 */
export const RETRY_DELAY_MS = 700;

/**
 * May we reload right now?
 *
 * Pure, and separated out because everything that can go wrong here is about
 * arithmetic on a stored number that a browser is free to hand back as
 * anything at all — missing, empty, "null", or a value written before the clock
 * was corrected.
 */
export function decideReload(lastReloadAt, now) {
  const last = Number(lastReloadAt);
  // Nothing stored, or nonsense stored: this is the first failure. Reload.
  if (!Number.isFinite(last) || last <= 0) return true;
  // Stored in the future — the device clock moved backwards between the two.
  // Treating that as "recently reloaded" would strand somebody on a broken
  // screen until the quiet window elapsed against a clock that never gets
  // there, so it counts as stale rather than fresh.
  if (last > now) return true;
  return now - last >= RELOAD_QUIET_MS;
}

/* eslint-disable no-empty */
/** Storage that answers rather than throwing. Safari in private mode makes
 *  sessionStorage itself throw on access, and a crash inside the recovery path
 *  turns a recoverable deploy into a white screen. */
function readMark() {
  try { return window.sessionStorage.getItem(RELOAD_KEY); } catch { return null; }
}
function writeMark(at) {
  try { window.sessionStorage.setItem(RELOAD_KEY, String(at)); } catch {}
}
/* eslint-enable no-empty */

/**
 * `React.lazy`, but a chunk that is no longer on the server heals itself.
 *
 * `io` is injected only by the tests — reloading the page and reading real
 * session storage are the two things a test cannot let happen for real.
 */
export function lazyRoute(factory, io = {}) {
  const {
    read = readMark,
    write = writeMark,
    reload = () => window.location.reload(),
    now = () => Date.now(),
    wait = (ms) => new Promise(resolve => setTimeout(resolve, ms)),
  } = io;

  return lazy(() => factory().catch(async (first) => {
    /**
     * ONCE. Not a loop with a backoff: a phone that cannot fetch a chunk is
     * usually a phone that cannot fetch anything, and three more attempts
     * would only keep Suspense's spinner up for longer before arriving at the
     * same reload. One retry is what covers a blip; anything past it is the
     * reload's job, and the reload is bounded where a retry loop is not.
     */
    let error = first;
    try {
      await wait(RETRY_DELAY_MS);
      return await factory();
    } catch (second) {
      // The SECOND failure is what the boundary hears about, because it is the
      // one that actually decided. Both are the same fault in every case seen
      // so far; keeping the later one means the report describes the attempt
      // that was given up on.
      error = second;
    }

    const at = now();
    if (!decideReload(read(), at)) throw error;
    // Marked BEFORE the reload, not after. After is never — the page is gone —
    // and an unmarked reload is a loop.
    write(at);
    reload();
    // Deliberately never settles. The document is being replaced, and either
    // resolving or rejecting here would paint something first: a flash of the
    // error screen on the way out, for a failure that is already fixed.
    return new Promise(() => {});
  }));
}
