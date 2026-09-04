/**
 * prefetchModule.js — starting a chunk at boot without filing a bug report
 * about the last deploy.
 *
 * ── THE FAULT, WHICH THE APP REPORTED ABOUT ITSELF ──────────────────────────
 *
 * Three modules behind the home screen are fetched at MODULE SCOPE so the
 * download starts when the app boots rather than on the tap that needs it: the
 * loot table and the thank-you ladder writes (DailyChallenges), and the
 * placement settlers (GamesPage). Each of them was a bare
 *
 *     const m = import('./thing');
 *
 * and a bare `import()` kept in a const is a promise with NO HANDLER ON IT. The
 * handlers go on later — inside an effect that waits for a Firestore snapshot,
 * or inside a tap handler that may never run at all. So when the fetch fails,
 * the rejection is unhandled AT THE MOMENT IT HAPPENS, which is what
 * `window.onunhandledrejection` is for, and installGlobalErrorLogging duly
 * wrote a crash report about it.
 *
 * That is the report that came in: "Importing a module script failed." — the
 * Safari wording for a dynamic import that 404s — twice, `where: promise`,
 * route `/home`, no stack, on build 2.104.3.0. And 2.104.3.0 had been REPLACED
 * on gh-pages four hours before the first of the two. A phone reopened the app,
 * got index.html and the entry chunk out of its own cache (hashed assets are
 * cached hard and for a year), booted the old build perfectly happily, and then
 * asked for a lazy chunk that had not existed since the deploy.
 *
 * lazyRoute.js already covers the other half of that story, and it cannot cover
 * this one. Nothing is rendering, no Suspense boundary is involved, and the
 * failure happens while the player is looking at a home screen that works.
 *
 * ── SO: A HANDLER FROM THE FIRST MICROTASK, AND A SECOND CHANCE ─────────────
 *
 * Two things, fixing two different halves.
 *
 * A HANDLER IS ATTACHED THE INSTANT THE IMPORT STARTS, so a failed prefetch is
 * never "unhandled" and never becomes a bug report about a deploy that already
 * happened. Nothing is swallowed by this: whoever actually needs the module
 * still gets the rejection, and every call site is inside a try/catch that
 * toasts. It stops the report, not the failure.
 *
 * AND THE IMPORT IS RETRIED ON USE. Before this, one failed prefetch broke the
 * Claim button for the REST OF THE SESSION — the rejected promise sat in a
 * module-scope const, so every later `await` got the same rejection handed back
 * to it, even if the phone had come out of the tunnel a second afterwards. The
 * retry costs nothing when the prefetch worked (the settled promise is handed
 * straight back, with no second request) and it is the whole fix when the
 * failure was a blip rather than a deploy.
 *
 * A stale tab whose chunk is genuinely gone retries the same 404 and fails
 * again, deliberately. The answer to THAT is a reload, the player gets a
 * bounded one from lazyRoute the moment they navigate anywhere, and reloading
 * the app out from under somebody because a BACKGROUND prefetch failed is a
 * worse trade than the broken button it would fix — offline, it swaps a working
 * home screen for the browser's own error page.
 */

/**
 * Start `factory()` now, and hand back a getter for whoever needs the module.
 *
 * @param {() => Promise<any>} factory the `() => import('...')`. A function and
 *   not the promise itself, because the retry has to be able to ask a second
 *   time — and because `import()` with a literal specifier is a split point
 *   wherever it is written, so wrapping it costs no bundling.
 * @returns {() => Promise<any>} awaited at the point of use.
 */
export function prefetchModule(factory) {
  const prefetched = factory();
  // The whole fix for the reported fault, and it has to be HERE — synchronously,
  // while the import is still in flight. Attaching the handler later (in the
  // effect, on the tap) is too late: the browser decides a rejection is
  // unhandled at the end of the microtask checkpoint it rejected in, and files
  // the report then. `() => undefined` rather than an empty block so it does not
  // read as a `no-empty` waiting to be "tidied up" by somebody who does not know
  // what it is holding shut.
  prefetched.catch(() => undefined);
  return () => prefetched.catch(() => factory());
}
