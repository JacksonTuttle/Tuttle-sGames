/**
 * appVersion — noticing that the phone is running last week's game.
 *
 * THE PROBLEM THIS EXISTS FOR. Vite gives every build content-hashed asset
 * names (index-Dhsf2lij.css), and `index.html` is the only file that says
 * which ones to load. That is exactly the right way round for caching — the
 * assets can be cached forever because their names change — but it means a
 * stale `index.html` is not a slightly-old app, it is a PERFECTLY PRESERVED
 * OLD ONE. It keeps asking for the old hashes, the old hashes are still on the
 * server, and every one of them answers. Nothing looks broken. The app just
 * silently stops receiving updates.
 *
 * GitHub Pages sends its own cache headers and we cannot change them, and a
 * phone that has kept the site on its home screen is the most likely thing in
 * the world to sit on a cached document. Two bugs were fixed, deployed,
 * verified in the served CSS — and then reported again from a phone, because
 * the phone had never fetched the document that points at the fixed CSS.
 *
 * So the app asks. `version.json` is emitted next to index.html on every build
 * (see vite.config.js), it is NOT content-hashed, and it is fetched with
 * cache-busting so the answer is always the server's rather than the phone's.
 * If it names a newer build than the one running, the user gets a banner.
 *
 * WHY NEWER AND NOT MERELY DIFFERENT. A rollback, or one edge server lagging
 * another, would otherwise nag a perfectly current app into reloading itself
 * in a loop. Only forwards counts.
 */

/** The build that is actually running, baked in at compile time. */
export const CURRENT_VERSION = __APP_VERSION__;

/** How often to ask while the app is open. The far more useful trigger is the
 *  app coming back to the foreground — see useAppUpdate — because a phone
 *  spends almost all of its time backgrounded. */
export const CHECK_EVERY_MS = 15 * 60 * 1000;

/**
 * Compare two `major.minor.patch.build` strings.
 * Returns -1, 0 or 1. Anything unparseable compares EQUAL rather than
 * guessing — a malformed version must never trigger a reload.
 */
export function compareVersions(a, b) {
  // A blank segment is UNKNOWN, not zero. Number('') is 0, which would read a
  // missing or empty version as 0.0.0.0 — an ordering, when the honest answer
  // is that there is nothing here to order.
  const parts = (v) => String(v ?? '').split('.')
    .map((s) => (s.trim() === '' ? NaN : Number(s)));
  const pa = parts(a);
  const pb = parts(b);
  if (pa.some(Number.isNaN) || pb.some(Number.isNaN)) return 0;
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

/**
 * What the server says the current build is, or null if it will not say.
 *
 * Every failure is null and silent on purpose: the dev server has no
 * version.json, a phone on a dead train has no network, and neither of those
 * is worth a message. The cost of being wrong here is nagging somebody to
 * reload for no reason, so the bar for returning a version is high.
 */
export async function fetchDeployedVersion(fetcher = globalThis.fetch, base = '/') {
  if (typeof fetcher !== 'function') return null;
  try {
    const res = await fetcher(`${base}version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res?.ok) return null;
    const body = await res.json();
    const v = body?.version;
    return typeof v === 'string' && v.trim() ? v.trim() : null;
  } catch {
    return null;
  }
}

/** True if `deployed` is a build worth reloading for. */
export function updateAvailable(deployed, current = CURRENT_VERSION) {
  if (!deployed) return false;
  return compareVersions(deployed, current) > 0;
}

/**
 * Reload onto the new build.
 *
 * A plain location.reload() is not enough — it is allowed to serve the very
 * cached document that caused the problem. Changing the URL's query string
 * makes it a different document as far as the cache is concerned, so the
 * server must be asked. The route lives in the hash (HashRouter), so it rides
 * along untouched and the player lands back where they were.
 */
export function applyUpdate(version, loc = window.location) {
  const url = new URL(loc.href);
  url.searchParams.set('v', version || String(Date.now()));
  loc.replace(url.toString());
}

/**
 * How long to leave between asking the server what the current build is.
 *
 * The interval above is the background poll. This is the floor for the
 * OPPORTUNISTIC checks — the ones triggered by the person using the app rather
 * than by a clock — so moving between screens cannot turn into a request per
 * tap.
 */
export const MIN_CHECK_GAP_MS = 60 * 1000;

/**
 * Is it time to ask again?
 *
 * ── WHY NAVIGATION IS A TRIGGER AT ALL ──────────────────────────────────────
 *
 * The checks used to be: once on mount, once whenever the app came back to the
 * foreground, and otherwise every fifteen minutes. That is the right shape for
 * a phone that is opened, used and put down — and it is exactly wrong for the
 * way this app is actually played, which is one long sitting moving between
 * games without ever backgrounding it.
 *
 * Measured against real behaviour: five releases went out in about an hour
 * while the owner was playing, and their phone stayed on the build it had
 * loaded at the start through all five. Three of the bugs reported in that hour
 * were already fixed and live. The foreground trigger never fired because the
 * app was never backgrounded, and the fifteen-minute poll is slower than the
 * releases were landing.
 *
 * Moving between screens is the signal that was already there and unused: it
 * happens constantly during play, it means the person is between things rather
 * than mid-hand, and version.json is a couple of dozen bytes. Throttled so a
 * burst of navigation is still one request.
 */
export function dueForCheck(lastCheckedAt, now, gap = MIN_CHECK_GAP_MS) {
  if (!lastCheckedAt) return true;
  return now - lastCheckedAt >= gap;
}
