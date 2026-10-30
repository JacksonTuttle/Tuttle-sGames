/**
 * A Firestore that answers immediately, from the real game logic.
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────
 *
 * Most screens in the harness render fine against the inert firebaseStub: they
 * draw their own state and only touch the database to save it. The Blackjack
 * table does not — it renders NOTHING until a snapshot arrives, because the
 * table is a shared document and every card on screen comes out of it. Against
 * a stub that never calls back, it sits on its loading state for ever, which is
 * what hung the first screenshot run.
 *
 * So this hands it one snapshot and stops. The table it hands over is built by
 * the SAME functions the game uses — createInitialTable, sitDown, placeBet,
 * dealRound — so the cards are dealt by the real dealer out of the real shoe. A
 * hand-written table would be a drawing of Blackjack; this is Blackjack, paused.
 *
 * Only `blackjackTables/main` is seeded. Everything else answers "no document",
 * which is the honest thing for a screen with no data behind it and is why the
 * Tycoon photographs as a new player hatching a turtle.
 */
import {
  createInitialTable, sitDown, placeBet, dealRound,
} from '../src/pages/games/blackjack/utils/gameLogic';

/** Two seats taken, nobody dealt yet — the betting window is still open. */
function bettingTable() {
  let t = createInitialTable();
  t = sitDown(t, 1, 'shot', 'You');
  t = sitDown(t, 2, 'ai-1', 'Anthony');
  t = placeBet(t, 2, 50, {});
  // Left wide open so the panel renders. The seat labelled "You" deliberately
  // has NO bet down: the betting panel — chip selector, stack, Place Bet — only
  // appears for a player who has not committed yet, and it is the half of this
  // screen that had never been photographed. It is also where the round-stamped
  // bet fix lives (utils/roundBets.js), so it is worth a look.
  return { ...t, bettingEndsAt: Date.now() + 30_000 };
}

function seededTable() {
  let t = bettingTable();
  // dealRound refuses while the betting window is open — the game closes it on
  // a timer, and here it just has to be closed.
  t = placeBet(t, 1, 25, {});
  t = dealRound({ ...t, bettingEndsAt: 0 });
  return t;
}

// Which table the Blackjack screens get. `?s=blackjackbet` swaps in the
// betting-phase one; anything else photographs the dealt table.
const wantBetting = typeof window !== 'undefined'
  && new URLSearchParams(window.location.search).get('s') === 'blackjackbet';

/**
 * EVERY GAME TURNED ON.
 *
 * GameGate guards each game's routes and defaults every game to 'test-admin'
 * — hidden from non-admins — whenever it cannot read appConfig/games. Against
 * a stub with no documents that is exactly what happens, so every game route
 * bounced straight to /home and the browser check was measuring the games
 * page over and over while believing it was looking at Blackjack.
 *
 * appConfig/roles is seeded too, as an empty beta list. GameGate waits for
 * BOTH answers before deciding, and "no document" is a real answer here.
 */
const ALL_GAMES_ENABLED = () => Object.fromEntries(
  ['blackjack', 'dailyGolf', 'dailyRacer', 'craps', 'grandPrix', 'roulette',
    'slots', 'dailyWordHunt', 'turtleTycoon', 'turtleWarfare'].map(g => [g, 'enabled']),
);

const SEEDED = {
  'blackjackTables/main': wantBetting ? bettingTable : seededTable,
  'appConfig/games': ALL_GAMES_ENABLED,
  'appConfig/roles': () => ({ betaEmails: [] }),
};

const snapFor = (path) => {
  const build = SEEDED[path];
  const data = build ? build() : null;
  return { exists: () => !!data, data: () => data, id: path.split('/').pop() };
};

/**
 * A DOC REF AND A COLLECTION REF ARE DIFFERENT THINGS, AND onSnapshot HAS TO
 * KNOW WHICH IT WAS HANDED.
 *
 * Both used to be `{ _path }`, and onSnapshot answered every one of them with a
 * document snapshot — `{ exists, data, id }`, with no `.docs`. Any listener on
 * a COLLECTION then did `snap.docs.map(...)` on undefined and threw, which took
 * the whole app down at startup with "Cannot read properties of undefined
 * (reading 'map')" and a blank page.
 *
 * The screenshot harness never noticed because the only thing it reads is one
 * Blackjack document. The e2e build renders the real app, where the first thing
 * that happens after sign-in is a handful of collection listeners.
 */
export const doc = (_db, ...parts) => ({ _path: parts.join('/'), _kind: 'doc' });
export const collection = (_db, ...parts) => ({ _path: parts.join('/'), _kind: 'collection' });

/** An empty result set, shaped the way Firestore shapes one. */
const emptyQuerySnap = () => ({ docs: [], empty: true, size: 0, forEach: () => {} });

export const onSnapshot = (ref, next) => {
  const cb = typeof next === 'function' ? next : next?.next;
  const snap = ref?._kind === 'collection' || !ref?._path
    ? emptyQuerySnap()
    : snapFor(ref._path);
  // Asynchronously, like the real thing — a component that setStates from a
  // snapshot must not be asked to do it during its own render.
  setTimeout(() => cb?.(snap), 0);
  return () => {};
};
export const getDoc = (ref) => Promise.resolve(snapFor(ref?._path || ''));
// The same answer. Real code reaches for this where a cached read would be
// wrong — the turtle's payout cooldown, which must not be waved through by a
// stale local copy — and there is no cache here to be stale, but a missing
// export fails the whole e2e build rather than just that screen.
export const getDocFromServer = getDoc;
export const getDocs = () => Promise.resolve(emptyQuerySnap());

// Writes go nowhere. The harness photographs screens; it never changes one.
const nothing = () => Promise.resolve();
export const setDoc = nothing;
export const updateDoc = nothing;
export const addDoc = () => Promise.resolve({ id: 'shot' });
export const deleteDoc = nothing;
export const runTransaction = nothing;
export const writeBatch = () => ({ set: () => {}, update: () => {}, delete: () => {}, commit: nothing });
export const serverTimestamp = () => new Date();
export const increment = (n) => n;
export const arrayUnion = (...v) => v;
export const arrayRemove = (...v) => v;
export const deleteField = () => undefined;
// query() must carry the ref's kind through, or a query on a collection
// comes back looking like a document listener again.
export const query = (r) => r;
export const where = () => ({});
export const orderBy = () => ({});
export const limit = () => ({});
// A cursor the stub never pages past — getDocs here answers from a fixture, so
// there is no second page to ask for. Present only because an UNEXPORTED name
// fails the e2e build outright: the browser check builds the real app against
// this file, and a missing export is a rollup error, not a blank screen. See
// coinAudit.js, whose paginated read is what wanted it.
export const startAfter = () => ({});
export const Timestamp = { now: () => new Date(), fromDate: (d) => d };

/**
 * src/firebase.js calls this at module scope. It is aliased rather than left to
 * the real SDK because the alias for src/firebase.js itself does not fire:
 * every import in the app is written `'../../../firebase'`, which has no
 * `/src/` in it for a path regex to match. Stubbing the SDK underneath catches
 * it wherever it is imported from.
 */
export const getFirestore = () => ({});
export const enableIndexedDbPersistence = () => Promise.resolve();
export const initializeFirestore = () => ({});
export const connectFirestoreEmulator = () => {};

/**
 * The rest of what src/ imports from firebase/firestore.
 *
 * Generated by scanning every `import { … } from 'firebase/firestore'` in the
 * app rather than added one build failure at a time — Rollup reports exactly
 * one missing export per run, and the app uses twenty-three of them.
 */
export const documentId = () => '__name__';
export const getCountFromServer = () => Promise.resolve({ data: () => ({ count: 0 }) });
