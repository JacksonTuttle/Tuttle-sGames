/**
 * bundleBudget.mjs — what a phone has to download before the app does anything.
 *
 * ── WHY THIS IS THE NUMBER, AND NOT A LIGHTHOUSE SCORE ──────────────────────
 *
 * Everybody who plays this is on a phone, usually on mobile data, and the thing
 * that decides whether the app feels instant or feels broken is how many bytes
 * have to arrive and be parsed before the first screen can render. On a slow
 * connection that is the whole story; everything else is noise around it.
 *
 * A Lighthouse-style score would be a better description of the experience and
 * a far worse gate: it varies run to run, it depends on the machine CI happens
 * to get, and a number that moves on its own is one people learn to ignore. The
 * bytes on the critical path are exactly reproducible from a build, so they can
 * be a ratchet — and a ratchet is what actually stops a regression, because it
 * fails the build on the day it is introduced rather than a month later when
 * somebody notices the app got slow.
 *
 * ── WHAT COUNTS AS "CRITICAL PATH" ──────────────────────────────────────────
 *
 * The entry chunk and the entry stylesheet, gzipped. Not the whole dist: the
 * route chunks are the point of splitting them, and counting a 3D racing game
 * nobody has opened against the home screen's budget would make the number
 * meaningless and the gate un-actionable.
 *
 * GZIPPED, because that is what crosses the wire. Raw bytes flatter minified
 * code that compresses well and punish data tables that do not, which is the
 * opposite of what matters to somebody waiting.
 */
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

/** Where a built site lives, relative to the repo root. */
export const DIST = 'dist/assets';

const gz = (file) => zlib.gzipSync(fs.readFileSync(file), { level: 9 }).length;

/**
 * Measure the entry chunk and entry stylesheet of a build.
 *
 * Throws rather than returning zeroes for a missing build. A budget check that
 * quietly passes because there was nothing to measure is the same false green
 * tick this repo keeps having to replace with a measurement.
 */
export function measureCriticalPath(dir = DIST) {
  if (!fs.existsSync(dir)) {
    throw new Error(`no ${dir} — run \`npx vite build\` first`);
  }
  const files = fs.readdirSync(dir);
  const pick = (re, what) => {
    const hit = files.filter(f => re.test(f));
    if (hit.length !== 1) {
      throw new Error(`expected exactly one ${what} in ${dir}, found ${hit.length}`);
    }
    return path.join(dir, hit[0]);
  };
  const js = pick(/^index-[^.]+\.js$/, 'entry chunk');
  const css = pick(/^index-[^.]+\.css$/, 'entry stylesheet');
  const jsBytes = gz(js);
  const cssBytes = gz(css);
  return {
    js: path.basename(js),
    css: path.basename(css),
    jsBytes,
    cssBytes,
    total: jsBytes + cssBytes,
  };
}

/**
 * ── THE BUDGET ──────────────────────────────────────────────────────────────
 *
 * A ceiling, in gzipped bytes, on what the first screen costs. It works the way
 * the lint gate and the file-size ratchet work: whatever it is today is the
 * limit, and it may only come down.
 *
 * LOWER IT WHEN A BUILD COMES IN UNDER. The gate is one-directional, so leaving
 * a stale ceiling after a win silently re-opens exactly the room that was just
 * cleared — which is how the lint baseline sat at 149 for months after the work
 * that should have moved it.
 *
 * The headroom is deliberately small — a few kB, not tens. A budget with room
 * to spare is not a budget, it is a delay before the same conversation.
 */
/**
 * RAISED FROM 242 TO 246 FOR APP CHECK, deliberately and once.
 *
 * firebase/app-check is 2.4kB gzipped on the critical path and it buys the one
 * control this app did not have: proof that a request came from the real app
 * rather than from a script holding the (public, unavoidably public) API key.
 *
 * It is a STATIC import even though it does nothing until a site key is set,
 * and that is the considered choice rather than the lazy one. Loading it
 * dynamically would cost nothing today — but the token has to be attached
 * before the first Firebase request of the session, and the first request goes
 * out while auth resolves. A dynamic import turns that into a race, and the
 * requests that lose the race are exactly the ones at the start of a session,
 * which is the window anybody attacking this would use. A security control with
 * a race in it is not one worth 2.4kB of savings.
 *
 * The extra headroom above the measured 241.9 is because a budget with 0.1kB
 * left fails the next trivial change for no reason anybody can act on.
 */
// 246 → 244: removing the denormalised profile-photo writes took 4.3kB off the
// first load. The gate is a one-directional ratchet, so the room it cleared is
// closed behind it rather than left for the next thing to fill silently.
//
// 244 -> 238: splitting the placement SETTLERS out of placementRecap.js took
// 7.2kB off the first load. GamesPage imports that file for its labels and its
// localStorage helpers, and the settlers used to sit in the same table - so the
// home screen statically pulled in golfTournamentStore, golfTournament,
// dailyGolf, dailyRacer and dailyWordHunt to draw a menu.
//
// The +256 that used to be here is gone with it. That was a bounded, recorded
// bump to land a correctness fix that came in THIRTEEN bytes over, on a gate
// that had been pinned at exactly 244.0kB for several ships - which is not
// headroom, it is a coincidence holding. Shaving those thirteen was not
// engineering: dropping a string made the gzipped total go UP, because gzip is
// not monotonic. The right answer was always to buy real room, and this is it.
//
// 238 leaves about a kilobyte spare, deliberately. A budget with nothing left
// fails the next trivial change for a reason nobody can act on - which is
// exactly what had been happening.
//
// Run the gate with PERF_EXACT=1 for the byte figure; "0.0kB over" cannot tell
// thirteen bytes from five hundred.
//
// 238 -> 239 (2.116.0.0). The kilobyte of room went on two things that were
// decided, not drifted into: the app-wide invite and friend-request toast
// (2.114, so a game in progress no longer swallows an invite) and the landing
// page's pitch line and game chips above the sign-in form (the ads campaign's
// walk-through, marketing/ads/campaign.md). The gate then failed the landing
// page by 0.2kB with nothing accidental left to remove: the report's biggest
// own-code entries are GamesPage, DailyChallenges and the coin log, all needed
// on the home screen. The one real candidate for later is placementRecap.js
// (10kB source), read synchronously by GamesPage's render; deferring it means
// restructuring the recap and is not a thing to do for two hundred bytes.
// 239 -> 239kB less 114 bytes (2.123.1.0). Splitting gambDay.js out of
// gamblingLedger.js took the casino's settlement module off the critical path
// and 114 bytes off the entry. The ratchet is one-directional, so those bytes
// are closed behind it — but only those: main was already sitting 86 bytes
// under this gate, and pinning the budget AT the measured figure instead would
// hand the next ship a failure it cannot act on, which is the trap the -256
// note above records. The margin is what it was; the room cleared is gone.
//
// 239kB less 114 -> 239kB again (2.123.6.0), and the -114 was the mistake the
// line above thought it was avoiding. It kept the margin at 86 bytes because
// that is what main happened to be sitting at — but 86 bytes is not headroom,
// it is a coincidence holding, which is word for word what the -256 note says
// about the pin that preceded it. The very next ship came in FIFTEEN BYTES
// over, for one small predicate that stops the error log filling with an in-app
// browser's own faults. Shaving fifteen bytes off a correctness fix is not
// engineering — gzip is not monotonic and dropping a string can make the total
// go UP, which this repository has already proved once.
//
// So the ratchet is wound back exactly as far as this session wound it on, and
// no further: the budget is the 239kB it has been for weeks. The real room is
// still where the note above says it is — placementRecap.js, 10kB of source
// read synchronously by GamesPage's render — and that is a refactor to do on
// purpose, not something to bolt onto a fix for two error-log entries.
//
// 239 -> 240 (2.138.0.0), and this is the third time the note above has been
// proved right by the very next ship. main was sitting THREE BYTES under the
// gate, which is not headroom by any definition — and the next change to the
// app-start path was always going to fail, whatever it was.
//
// What it was: `joinedAt`, the account's own creation date, stamped onto
// users/{uid} by syncDisplayName so the admin panel can answer "who has signed
// up, newest first". That is on the critical path by nature — syncDisplayName
// runs at app start and is the only thing that creates a user document — and
// it came in THIRTY BYTES over.
//
// THREE FORMULATIONS WERE MEASURED, and the file's standing lesson held every
// time. The object-spread version was +17; collapsing the two writes into one
// payload — strictly better code, one write path and zero writes on a launch
// that changes nothing — was +30; and a lazy `await import()`, on the entirely
// sound reasoning that a once-per-account backfill does not belong in the entry
// chunk, was +80, because the chunk-loader preamble Vite emits for a dynamic
// import outweighs four lines several times over. Gzip is not monotonic. The
// smallest diff was not the best code and the cleverest idea was the worst
// number.
//
// So: real room, recorded, rather than thirteen bytes of golf. 240 leaves about
// a kilobyte, which is what the 238 -> 239 note says a budget needs to be a
// budget. The saving that would pay this back is unchanged and still named
// above — placementRecap.js — and it is still a refactor to do deliberately.
//
// 2.141.1.0 SPENT 0.4kB OF THAT KILOBYTE AND THE BUDGET STAYED AT 240. The
// chunk-failure report is throttled across reloads now (chunkLoad.js), and
// chunkLoad is in the entry chunk by necessity — ErrorBoundary wraps the whole
// tree, so the module that recognises a missing chunk cannot itself be one.
// 239.2kB against 240. The standing ratchet is to LOWER this when a build
// comes in under, and it is deliberately not applied here: this file's own
// argument, two paragraphs up, is that a budget needs about a kilobyte to be
// a budget rather than a tripwire, and ratcheting down to a hundred bytes of
// margin recreates the three-bytes-under state that cost a whole release.
// Lower it when a real saving lands — not to chase the last ship's number.
//
// 240 -> 239, AND A REAL SAVING LANDED. 238.1kB, which is a KILOBYTE BELOW
// where this file started the day.
//
// It was not meant to be a saving. Fixing the coin tracker's balance audit
// needed a paginated read of the log, `startAfter` was a Firestore helper
// nothing else in the app imported, and coinLog.js is on the entry path
// because `logCoins` is called by the daily bonus and the challenge hooks that
// the HOME SCREEN renders. The gate caught it at 240.0kB — forty-eight bytes
// under — which is the state the paragraph above says must not be allowed to
// stand.
//
// Chasing those forty-eight bytes asked the better question: WHAT ELSE IS IN
// THERE THAT ONLY AN ADMIN READS? Four fifths of coinLog.js, as it turned out.
// The source table, the labels, the live feed, the totals, the money view, the
// ledger check and the balance audit are imported by exactly one lazy screen;
// only `logCoins` and `AUDIT_SOURCE` are wanted anywhere else. Rollup keeps a
// module something on the path imports and cannot drop an import that module
// itself uses, so no amount of tree-shaking was ever going to move it — the
// split is what moved it, into the chunk that uses it (utils/economy/
// coinAudit.js). The entry chunk came out smaller than before the fix that
// started it, and coinLog.test.js pins the import list so the room cannot
// silently re-open.
//
// ── 237, AFTER THE COSMETIC STYLESHEET MOVED OUT ────────────────────────────
//
// 2.4kB came back on the CSS side rather than the JS side, which is a first
// here and worth saying why: SIXTY frame and banner rules plus fifteen sets of
// keyframes lived in index.css, the one stylesheet every phone downloads to
// look at the home screen. The home screen wears no frame and no banner. They
// are now src/components/cosmetics.css, imported by the five lazy components
// that actually paint one, and cosmeticsCss.test.js holds that import list —
// because a sixth place rendering `pa-frame_gold` without the import gets a
// plain grey ring and NOTHING FAILS.
//
// The ratchet is the point. 239 was set when the first load was 238.1kB; the
// move took it to 235.9kB, and leaving the budget at 239 would have left three
// kilobytes of room that nobody decided to give away. 237 keeps about a
// kilobyte, which is what this file says a budget needs.
//
// placementRecap.js is still the next saving available and still a refactor to
// do deliberately.
export const BUDGET_BYTES = 237 * 1024;

/**
 * Modules that must NOT be statically reachable from the entry.
 *
 * ── WHY A LIST OF NAMES AND NOT JUST A BYTE COUNT ───────────────────────────
 *
 * The byte ceiling says the first load got bigger. This says WHY, on the day it
 * happens, in the words of the thing that caused it — and the difference
 * matters because the cause is never obvious from the number.
 *
 * Every entry here was found in the entry chunk, and every one arrived by
 * accident rather than by decision:
 *
 *   - the whole daily-golf course catalogue, ~180kB of hole data, pulled in
 *     because golfTournament.js named HOLES as a DEFAULT ARGUMENT to
 *     holesForRound(). The one real caller already passed it explicitly. One
 *     unused default, and every phone downloaded every golf course to look at
 *     the home screen.
 *
 *   - the turtle simulation, 85kB, reached through
 *     DailyChallenges → ItemPreview → Turtle → turtle.js, so that a reward
 *     preview shown when you open a loot box was loaded by everybody who opened
 *     the app.
 *
 *   - the casino's settlement module, 9.7kB of firestore writes, pulled in
 *     because coinLog.js and placementLedger.js are on the home screen's path
 *     and each wanted ONE pure function out of it: which day a gambling write
 *     belongs to. That is why gambDay.js exists as its own file. Taking it out
 *     gave back 114 bytes on a gate that had 86 left — which is to say the
 *     byte count could not have defended it, and this name can.
 *
 *     What re-opens it is not an import naming the wrong file: gamblingLedger
 *     re-exports the day from gambDay, so `gambDayNumber` taken from either
 *     one tree-shakes to the same three lines (sabotaged, and the build did
 *     not move a byte). It is the first home-screen path that actually USES
 *     the settlement — one call to settleGamblingRound from anything the entry
 *     reaches puts all of it back, which is exactly what this catches.
 *
 * Neither was a decision anybody made, both were invisible, and both would come
 * straight back the first time somebody adds an import that looks harmless.
 */
export const FORBIDDEN_IN_ENTRY = [
  'pages/games/dailyGolf/utils/courses',
  'utils/turtle/turtle.js',
  'components/gearArt.jsx',
  'utils/economy/lootBox.js',
  'utils/economy/gamblingLedger.js',
];

export const fmt = (bytes) => `${(bytes / 1024).toFixed(1)}kB`;
