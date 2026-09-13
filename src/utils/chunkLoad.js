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

/**
 * What to write down about a chunk failure, or null for nothing.
 *
 * OFFLINE IS NOT A BUG. A phone with no network cannot download anything, and
 * a report saying so — queued by Firestore and delivered when the signal comes
 * back — is a line in the log that no code change can ever resolve. Nothing is
 * written.
 *
 * ONLINE IS WORTH ONE LINE. A chunk that will not load on a working connection
 * is either a deploy that lost a file or a host that is down, and the log is
 * the only way this project would find out. The message is normalised so every
 * browser's wording groups as ONE fault with a title that says what it is,
 * rather than three faults named by three engines' phrasing.
 */
export function chunkLoadReport(error, online = navigator?.onLine !== false) {
  if (!online) return null;
  const said = String(error?.message ?? error ?? '').slice(0, 120);
  const report = new Error(`A screen's code failed to download while online (${said})`);
  report.stack = String(error?.stack || '');
  return report;
}
