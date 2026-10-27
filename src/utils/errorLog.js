/**
 * errorLog.js — finding out that the app broke without being told.
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────
 *
 * Every bug this project has ever fixed was reported by a person noticing
 * something odd. Raids paying nothing was found because somebody texted "did
 * not get the 1100 coins I robbed him of". The coin tracker miscounting every
 * custom-tag approval was found by reading a function next to an unrelated
 * one. That works for six players who know the developer. It is not a way to
 * run software.
 *
 * So this catches what the app throws and writes it down, and an admin panel in
 * Settings reads it back. There is no server to send it to and no third party
 * involved — Firestore is already loaded, already authenticated, and already
 * has rules, so a line costs nothing that is not already paid for.
 *
 * ── WHAT A LINE HOLDS, AND WHAT IT DELIBERATELY DOES NOT ────────────────────
 *
 *   message      what threw, truncated
 *   stack        where, truncated. MINIFIED — see below.
 *   where        which boundary caught it: 'render', 'window', 'promise'
 *   route        the hash route at the time, with ids stripped
 *   version      the build, so a fixed bug stops being reported by old tabs
 *   uid          WHO, and nothing else about them
 *   at           server time
 *
 * The uid is here on purpose and by decision: the first question about any
 * error is whether it hit one person fifty times or fifty people once, and
 * without it that cannot be answered. Nothing else identifying goes in — no
 * display name, no room code, no chat text, no game state. Errors can capture
 * whatever a person had typed, and this is a family's data.
 *
 * ROUTES ARE STRIPPED OF IDS for the same reason. `/golf/game/A7X2` names a
 * room and, through it, who was in it; `/golf/game/:id` groups the bug just as
 * well and names nobody.
 *
 * ── THE STACKS ARE MINIFIED, AND THAT IS THE ACCEPTED COST ──────────────────
 *
 * A production build has no source maps published, so a stack reads like
 * `a.b is not a function (index-Dx.js:1:48213)`. That is worth less than a
 * Sentry trace and it is not worth nothing: the message, the route and the
 * build are usually enough to find the fault in a codebase this size with this
 * many tests. Publishing source maps would fix it and would also publish the
 * source; that is a decision for the day this stops being enough.
 *
 * ── AND IT MUST NEVER MAKE THINGS WORSE ─────────────────────────────────────
 *
 * Two failure modes, both worse than having no logger at all:
 *
 * A LOGGER THAT THROWS turns a handled error into an unhandled one, inside the
 * handler, which is how a recoverable bug becomes a white screen. Every path
 * below is wrapped, including the parts that run before any promise exists.
 *
 * A LOGGER THAT FLOODS. The error this most wants to catch is a render loop,
 * and a render loop throwing on every frame would write thousands of documents
 * a minute — a bill and a ruined collection, caused by the thing meant to
 * diagnose it. Hence the throttle below, which is the most important code in
 * this file.
 */
import {
  addDoc, collection, serverTimestamp, onSnapshot, query, orderBy,
  limit as fbLimit, getDocs, deleteDoc, doc, setDoc,
} from 'firebase/firestore';
import { db, auth } from '../firebase';
import { isGuest } from './social/guest';
import { isChunkLoadError } from './chunkLoad';
import { isForeignError } from './foreignError';

const COL = 'clientErrors';

const MAX_MESSAGE = 300;
const MAX_STACK = 1200;

/**
 * ── THE THROTTLE ────────────────────────────────────────────────────────────
 *
 * Two bounds, because they stop different things.
 *
 * PER FINGERPRINT: the same error is written once and then not again for ten
 * minutes. A render loop throwing sixty times a second produces one line, and
 * the line is the point — the second one tells you nothing the first did not.
 *
 * PER SESSION: a hard ceiling regardless of how many DIFFERENT errors occur,
 * because a page that is genuinely falling apart produces a new fingerprint
 * every frame and the per-fingerprint bound does nothing about it.
 *
 * Both are in memory and reset on reload, which is the right scope: a reload is
 * a new report of a bug that survived one, and that is worth knowing.
 */
// EXPORTED for chunkLoad.js, which keeps a second throttle of its own in
// sessionStorage because a reload empties this one — see its header. That
// throttle claims to use the same window as this, and a claim with nothing
// holding it is how it ends up at thirty seconds; chunkLoad.test.js asserts
// the two are equal.
export const REPEAT_QUIET_MS = 10 * 60 * 1000;
const MAX_PER_SESSION = 20;

const seen = new Map();
let written = 0;

/**
 * What makes two errors "the same error".
 *
 * The message plus the first frame of the stack. Not the whole stack: the same
 * fault reached through two different screens produces two stacks and one bug,
 * and grouping them apart would show a single problem as several.
 */
function fingerprintOf(message, stack) {
  const frame = String(stack || '').split('\n')[1] || '';
  return `${message}::${frame}`.slice(0, 200);
}

/** True if this one should be written, and records that it was. */
function allow(fingerprint, now) {
  if (written >= MAX_PER_SESSION) return false;
  const last = seen.get(fingerprint);
  if (last && now - last < REPEAT_QUIET_MS) return false;
  seen.set(fingerprint, now);
  written += 1;
  return true;
}

/**
 * The current route with anything identifying taken out.
 *
 * Room codes, uids and dates are all path segments here, and all of them name
 * a person or a game somebody was in. What is wanted is which SCREEN broke.
 */
export function scrubRoute(hash) {
  const path = String(hash || '').replace(/^#/, '').split('?')[0];
  return path
    .split('/')
    .map(seg => {
      if (!seg) return seg;
      // A room code, a uid, a date, an id — anything that is not a word.
      if (/^\d{4}-\d{2}-\d{2}$/.test(seg)) return ':date';
      if (/\d/.test(seg) && seg.length >= 4) return ':id';
      if (seg.length >= 20) return ':id';
      return seg;
    })
    .join('/') || '/';
}

/**
 * Write one error down. Never throws, never rejects, never blocks anything.
 *
 * Returns a promise resolving true/false for tests; no caller should await it,
 * and nothing should branch on it — an error path that depends on the error
 * logger having succeeded is a second thing to go wrong at the worst moment.
 */
export function logClientError({ error, where = 'window', route } = {}) {
  try {
    // Guests have no uid to attribute and no document to write from. The rules
    // refuse the write anyway; refusing it here saves a round trip and a
    // console full of permission errors on top of the actual bug.
    const uid = auth.currentUser?.uid;
    if (!uid || isGuest()) return Promise.resolve(false);

    const message = String(error?.message || error || 'Unknown error').slice(0, MAX_MESSAGE);
    const stack = String(error?.stack || '').slice(0, MAX_STACK);
    const fingerprint = fingerprintOf(message, stack);
    if (!allow(fingerprint, Date.now())) return Promise.resolve(false);

    return addDoc(collection(db, COL), {
      uid,
      message,
      stack,
      fingerprint,
      where: String(where).slice(0, 16),
      route: scrubRoute(route ?? (typeof window !== 'undefined' ? window.location.hash : '')),
      version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev',
      at: serverTimestamp(),
    }).then(() => true).catch(() => false);
  } catch {
    // The whole point. A logger that throws inside an error handler turns a
    // caught bug into an uncaught one — see the header.
    return Promise.resolve(false);
  }
}

/**
 * Catch what React does not: errors thrown outside the render tree.
 *
 * An ErrorBoundary sees render, lifecycle and effect errors. It does NOT see an
 * event handler that throws, a setTimeout callback, or a rejected promise
 * nobody caught — and in this app those are most of the code: every Firestore
 * write, every sound, every game loop tick.
 *
 * Returns a teardown so tests can install and remove it cleanly.
 */
export function installGlobalErrorLogging() {
  if (typeof window === 'undefined') return () => {};

  /**
   * NOT EVERY ERROR ON THIS WINDOW IS THIS APP'S. An in-app browser injects
   * its own scripts and its own bridge into the page, and when those throw,
   * `window.onerror` reports them here with no way to tell from the event that
   * they were never ours. One reached the log — Android WebView's "Java object
   * is gone", on an invite link opened inside some other app — and there is no
   * change to this codebase that could ever resolve it. See foreignError.js,
   * which keeps the list to the one thing that has actually happened.
   */
  const onError = (event) => {
    const error = event?.error || event?.message;
    if (isForeignError(error)) return;
    logClientError({ error, where: 'window' });
  };
  const onRejection = (event) => {
    if (isForeignError(event?.reason)) return;
    logClientError({ error: event?.reason, where: 'promise' });
  };

  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
  };
}

/**
 * What React is told to do with an error it recovered from on its own.
 *
 * ── "MINIFIED REACT ERROR #520" ─────────────────────────────────────────────
 *
 * That is the message that reached the log, and it is React 19's for "there
 * was an error during concurrent rendering but React was able to recover by
 * instead synchronously rendering the entire root". React's default handler
 * for these is `reportError(error)`, which fires the window's 'error' event —
 * so the global handler above wrote it down as a fault of its own, with a
 * message that names nothing and a stack inside React.
 *
 * The thing that actually threw is on `error.cause`. When that is a screen's
 * code failing to download, the boundary has already dealt with it (see
 * ErrorBoundary and chunkLoad.js) and a second line saying "#520" is the
 * duplicate that filled the log. Anything else is written down BY ITS CAUSE,
 * so the row says what went wrong rather than what React did about it —
 * still worth having, because a render that failed once and passed on the
 * retry never reaches a boundary and would otherwise vanish.
 *
 * Wired in main.jsx: createRoot(el, { onRecoverableError }).
 */
export function onRecoverableError(error) {
  try {
    const cause = error?.cause ?? error;
    if (isChunkLoadError(cause)) return;
    logClientError({ error: cause, where: 'recovered' });
  } catch { /* the same rule as everything else here: never make it worse */ }
}

/** Test seam — the throttle is module state and has to be resettable. */
export function __resetErrorThrottle() {
  seen.clear();
  written = 0;
}

// ── READING THEM BACK ───────────────────────────────────────────────────────

/**
 * The newest reports, live.
 *
 * ONE ORDER AND NO FILTER, which is a constraint rather than a preference: a
 * `where` next to an `orderBy` needs a composite index, and this project has no
 * way to deploy one — there is no firestore.indexes.json and the workflow ships
 * rules only. A query needing an index fails at runtime, gets swallowed by the
 * catch, and renders as an empty screen. Grouping and filtering happen below,
 * on the client, for exactly that reason.
 */
export function listenClientErrors(callback, { max = 300 } = {}) {
  const q = query(collection(db, COL), orderBy('at', 'desc'), fbLimit(max));
  return onSnapshot(
    q,
    snap => callback(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
    (e) => {
      // Loud. A silently empty error log reads as "nothing is broken", which is
      // the most misleading thing this screen could possibly say.
      console.error('listenClientErrors failed — the panel will look empty:', e);
      callback([]);
    },
  );
}

/**
 * Raw lines folded into one row per distinct fault.
 *
 * A list of five hundred individual crashes is unreadable and, worse, hides the
 * two numbers that decide what to fix first: HOW MANY TIMES and HOW MANY
 * PEOPLE. One player hitting a bug fifty times is a bad screen; fifty players
 * hitting it once is an outage, and the raw feed shows them the same way.
 */
export function groupErrors(rows = []) {
  const groups = new Map();
  for (const r of rows) {
    const key = r.fingerprint || r.message || r.id;
    const at = r.at?.toMillis?.() ?? (typeof r.at === 'number' ? r.at : 0);
    const g = groups.get(key) || {
      key, message: r.message || '(no message)', stack: r.stack || '',
      where: r.where || '', routes: new Set(), versions: new Set(), uids: new Set(),
      count: 0, first: at || Infinity, last: 0, sample: r,
    };
    g.count += 1;
    if (r.route) g.routes.add(r.route);
    if (r.version) g.versions.add(r.version);
    if (r.uid) g.uids.add(r.uid);
    if (at) { g.first = Math.min(g.first, at); g.last = Math.max(g.last, at); }
    groups.set(key, g);
  }
  return [...groups.values()]
    .map(g => ({
      ...g,
      routes: [...g.routes], versions: [...g.versions],
      people: g.uids.size,
      first: g.first === Infinity ? 0 : g.first,
    }))
    // Newest first, not commonest. A bug that stopped happening two builds ago
    // is history; the one from ten minutes ago is the one being asked about.
    .sort((a, b) => b.last - a.last);
}

/** Admin: clear the log out. Returns how many went. */
export async function pruneClientErrors({ max = 400 } = {}) {
  const snap = await getDocs(query(collection(db, COL), orderBy('at', 'desc'), fbLimit(max)));
  let gone = 0;
  // One at a time rather than a batch: a partial prune is a fine outcome here
  // and a batch that trips a limit removes nothing at all.
  for (const d of snap.docs) {
    try { await deleteDoc(doc(db, COL, d.id)); gone += 1; } catch { /* leave it; the next prune tries again */ }
  }
  return gone;
}

// ── TRIAGE: WHETHER A FAULT HAS BEEN DEALT WITH ─────────────────────────────
//
// Kept in its own collection rather than on the reports, because the reports
// are write-once and should stay that way — see utils/errorTriage.js for the
// whole argument, including why "resolved" is a watermark rather than a flag.

const TRIAGE_COL = 'errorTriage';

/**
 * The triage records, live, as { [key]: record }.
 *
 * Unfiltered and unordered, which is the same constraint listenClientErrors is
 * under: a `where` beside an `orderBy` needs a composite index and this project
 * has no way to deploy one. There is at most one record per distinct fault and
 * faults are pruned with the log, so the whole collection is small.
 */
export function listenErrorTriage(callback) {
  return onSnapshot(
    collection(db, TRIAGE_COL),
    (snap) => {
      const by = {};
      for (const d of snap.docs) by[d.id] = { key: d.id, ...d.data() };
      callback(by);
    },
    (e) => {
      // Loud, for the same reason as the log itself: silently empty triage
      // makes every fault read as unresolved, which is the safe direction to
      // fail but a confusing one to debug.
      console.error('listenErrorTriage failed — every fault will read unresolved:', e);
      callback({});
    },
  );
}

/**
 * Mark a fault resolved, or put it back.
 *
 * `resolvedThrough` is a CLIENT time, deliberately, and it is the one place in
 * this file that does not use serverTimestamp(). It is compared against the
 * `at` of crash reports to decide whether anything newer has come in, and
 * serverTimestamp() is null in the local snapshot until the server answers — so
 * a server value would read as "not resolved" for the second after the tap, and
 * the row would visibly flip back and forth. The value is an admin's own claim
 * about their own bookkeeping; nothing is paid on it and nobody but an admin
 * can write it.
 */
export async function setErrorResolved(key, resolved, meta = {}) {
  if (!key) return false;
  const ref = doc(db, TRIAGE_COL, key);
  try {
    await setDoc(ref, {
      // Zero rather than a delete: "looked at, and not fixed" is a real state,
      // and it is worth being able to see that somebody has been here.
      resolvedThrough: resolved ? Date.now() : 0,
      resolvedBy: auth.currentUser?.uid || '',
      version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev',
      note: String(meta.note || '').slice(0, 300),
      at: serverTimestamp(),
    }, { merge: true });
    return true;
  } catch (e) {
    console.error('setErrorResolved failed:', e);
    return false;
  }
}
