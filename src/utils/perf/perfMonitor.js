/**
 * perfMonitor.js — collect what a launch actually cost, on the actual phone.
 *
 * ── WHAT IT WATCHES ─────────────────────────────────────────────────────────
 *
 *   lcp         Largest Contentful Paint — when the main thing appeared
 *   ttfb        how much of the wait was the network, before any app arrived
 *   slowestTap  the worst tap-to-repaint in the session
 *   clsx1000    how much the layout jumped about, ×1000 so it stores as an int
 *
 * All four come from PerformanceObserver, which every browser this app runs on
 * has had for years. No library: web-vitals would be a more correct INP and
 * about 1.5kB, and adding bytes to the critical path to measure the bytes on
 * the critical path is a trade worth refusing. What is lost is the percentile
 * maths, and the metric is named `slowestTap` rather than INP precisely so
 * nobody reads it as the thing it is not.
 *
 * ── IT MUST NEVER MAKE ANYTHING WORSE ───────────────────────────────────────
 *
 * The same two rules as errorLog.js, learned there and applying here for the
 * same reasons.
 *
 * IT MUST NOT THROW. A monitor that throws inside a lifecycle handler turns a
 * working app into a white screen, and it would do it on the slowest devices
 * first — the exact ones it exists to find. Every entry point is wrapped.
 *
 * IT MUST NOT FLOOD. One write per session, at the end, and the document id is
 * one per player per day, so a tab left reloading in a loop overwrites the same
 * document instead of filling a collection. See sampleIdFor in perfSample.js.
 *
 * ── AND IT MUST NOT COST WHAT IT MEASURES ───────────────────────────────────
 *
 * The write happens on `visibilitychange` → hidden, not on load. Writing during
 * startup would put a Firestore round trip in the middle of the thing being
 * timed, which would both slow the launch and corrupt the reading of it.
 */
import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { db, auth } from '../../firebase';
import { isGuest } from '../social/guest';
import { scrubRoute } from '../errorLog';
import { todayDateStr } from '../golf/dailyGolf';
import { cleanSample, mergeSample, sampleIdFor } from './perfSample';

const COL = 'perfSamples';

/** What the observers have seen so far this session. */
const live = { lcp: null, ttfb: null, slowestTap: null, cls: 0 };
let started = false;
let sent = false;

const quietly = (fn) => { try { return fn(); } catch { return undefined; } };

/**
 * Start watching. Called once from App.
 *
 * Every observer is registered separately and each in its own try: a browser
 * that does not know one entry type throws on `observe`, and one unsupported
 * type must not cost the other three.
 */
export function startPerfMonitoring() {
  if (started || typeof PerformanceObserver === 'undefined') return;
  started = true;

  const watch = (type, handle, extra = {}) => quietly(() => {
    const obs = new PerformanceObserver((list) => quietly(() => {
      for (const entry of list.getEntries()) handle(entry);
    }));
    obs.observe({ type, buffered: true, ...extra });
  });

  // The LAST largest-contentful-paint entry wins: the browser reports a new one
  // each time something bigger paints, and only the final one is the answer.
  watch('largest-contentful-paint', (e) => { live.lcp = e.startTime; });

  watch('navigation', (e) => { live.ttfb = e.responseStart; });

  // `duration` on an event entry is the whole tap-to-next-paint, which is the
  // number a person actually feels — not the handler's own runtime.
  watch('event', (e) => {
    if (e.duration > (live.slowestTap ?? 0)) live.slowestTap = e.duration;
  }, { durationThreshold: 40 });

  watch('layout-shift', (e) => {
    // hadRecentInput excludes shifts the player caused themselves by tapping.
    // Without it, opening any menu counts as the layout being unstable.
    if (!e.hadRecentInput) live.cls += e.value;
  });

  quietly(() => {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') sendSample();
    });
    // pagehide as well as visibilitychange: iOS Safari has historically not
    // fired visibilitychange when a tab is closed or the app is swiped away,
    // and a session that is never reported is a session that never happened.
    window.addEventListener('pagehide', () => sendSample());
  });
}

/**
 * Write the session down. At most once, and never for a guest.
 *
 * GUESTS ARE EXCLUDED because the document is keyed by uid and an anonymous
 * session gets a fresh one every time, so every guest visit would create a
 * document that is never written to again — an unbounded collection keyed by
 * something meaningless, which is exactly what the per-player-per-day id exists
 * to prevent.
 */
export async function sendSample() {
  if (sent) return;
  const uid = quietly(() => auth.currentUser?.uid);
  if (!uid || quietly(() => isGuest(auth.currentUser))) return;

  const sample = cleanSample({
    lcp: live.lcp,
    ttfb: live.ttfb,
    slowestTap: live.slowestTap,
    clsx1000: live.cls * 1000,
  });
  // Nothing measured — a browser with no observers, or a tab hidden before it
  // ever painted. A document saying only "one more session" is worse than no
  // document, because it drags the count up and tells you nothing.
  if (!Object.keys(sample).length) return;
  sent = true;

  try {
    const ref = doc(db, COL, sampleIdFor(uid, todayDateStr()));
    /**
     * ── THIS READ IS WHY THE PANEL SAID "1 PLAYER" FOR MONTHS ───────────────
     *
     * perfSamples was `allow read: if isAdminEmail()` — a usage log is nobody
     * else's business — and this getDoc runs on EVERY player's phone. So for
     * everybody but the one admin account it threw permission-denied before
     * the write was even attempted, the catch below swallowed it as a quiet
     * hiccup, and no sample was ever recorded. The Speed panel was not
     * miscounting; one player really was all the collection had.
     *
     * Precisely the fault gamePlays had first, and the comment there says the
     * fix was to drop the read for an increment(). That answer does not exist
     * here: the day keeps each metric's WORST reading and Firestore has no max
     * transform, so beating a maximum means knowing it. The rule now allows a
     * get of YOUR OWN document (by the uid in the id) and nothing else —
     * listing is still admin-only, so the collection cannot be swept. Do not
     * narrow that back to `read` without deleting this read first, or the
     * whole thing silently stops collecting again.
     */
    const snap = await getDoc(ref);
    await setDoc(ref, {
      ...mergeSample(snap.exists() ? snap.data() : null, sample),
      uid,
      day: todayDateStr(),
      version: __APP_VERSION__,
      // Which SCREEN they landed on, with ids stripped — see scrubRoute. A
      // slow launch into the 3D racer is a different fact from a slow launch
      // into the home screen, and the route is what tells them apart.
      route: scrubRoute(quietly(() => window.location.hash) || ''),
      at: serverTimestamp(),
    }, { merge: true });
  } catch {
    // A monitor that cannot write is not a fault worth surfacing, and
    // certainly not one worth logging as an error — that would turn a quiet
    // Firestore hiccup into a line in the error panel on every launch.
    sent = false;
  }
}
