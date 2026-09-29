/**
 * foreignError.js — a fault thrown by the thing the app is running INSIDE,
 * rather than by the app.
 *
 * ── THE LOG ENTRY THIS IS FOR ───────────────────────────────────────────────
 *
 * "Error invoking postMessage: Java object is gone", `where: window`, once,
 * one person, route /join-game, build 2.123.5.0.
 *
 * Nothing in this repository calls postMessage — grep says so, and /join-game
 * is a form with a room code in it. That message is Android WebView's, and it
 * means the Java object behind an injected JavaScript bridge has been garbage
 * collected while a script still held a reference to it. The bridge belongs to
 * whatever app was hosting the page: an invite link opened inside Messenger,
 * Instagram, Gmail or any other in-app browser, whose own injected code called
 * its own bridge after the host had torn it down.
 *
 * So it is a real error, reported honestly by `window.onerror`, about code
 * this project does not ship, cannot see, and cannot change. The app carried
 * on — one report, one person, and the person went on to join their game.
 *
 * ── WHY IT IS DROPPED RATHER THAN KEPT ──────────────────────────────────────
 *
 * The rule this project already follows twice: a log full of things that are
 * not bugs is one nobody reads. chunkLoad.js writes nothing for a chunk that
 * failed while OFFLINE, for exactly this reason — "a line in the log that no
 * code change can ever resolve" — and errorLog drops React's #520 when its
 * cause has already been handled. This is the third of the same shape and the
 * clearest: there is no change to this codebase, in any file, that makes an
 * in-app browser keep its bridge alive.
 *
 * ── MATCHED NARROWLY, AND DELIBERATELY NOT "ANYTHING FROM A WEBVIEW" ────────
 *
 * The temptation is a broad rule — drop everything whose stack is not ours,
 * or everything seen inside an in-app browser. Both would hide real faults:
 * this app is PLAYED in in-app browsers, invite links arrive in messages, and
 * a crash that only happens there is a crash worth knowing about. So the list
 * holds one pattern, for the one thing that happened, and the next one earns
 * its place the same way — by turning up in the log with a name.
 */

const FOREIGN_MESSAGES = [
  /**
   * Android WebView's JavaScript bridge, after the host collected the Java
   * object on the other side of it. The wording is the platform's and has been
   * stable for years; the method name in front of it varies with whatever the
   * host was calling, which is why the match starts after it.
   */
  /java object is gone/i,
];

/** Was this thrown by the host browser's own machinery rather than by us? */
export function isForeignError(error) {
  const message = String(error?.message ?? error ?? '');
  return FOREIGN_MESSAGES.some(re => re.test(message));
}
