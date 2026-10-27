/**
 * chunkLoad.test.js — a screen that did not download is told apart from a
 * screen that has a bug.
 *
 * THE LOG ENTRY: "Importing a module script failed." twelve times in a minute
 * on /turtle and /daily-racer, on a build that had been live for ten hours.
 * A phone with no signal, reported as a crash — with React's "#520" recovery
 * notice filed beside it as a second fault.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  isChunkLoadError, chunkLoadReport, decideChunkReport, REPORT_QUIET_MS, REPORT_KEY,
} from '../../utils/chunkLoad';

// Only so the window below can be read off the real errorLog, which pulls in
// Firebase on import. Nothing in this file calls it.
vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));
const { REPEAT_QUIET_MS } = await import('../../utils/errorLog');

/**
 * A pretend sessionStorage that does NOT survive the test, plus a clock.
 *
 * Injected everywhere below because the report is throttled across reloads now
 * (see the header of chunkLoad.js) — against the real sessionStorage, the
 * second call in any of these would come back null and the cases would be
 * testing the throttle instead of what they are about.
 */
function freshIo(at = 1_000_000) {
  const io = { mark: null, at };
  io.read = () => io.mark;
  io.write = (v) => { io.mark = v; };
  io.now = () => io.at;
  return io;
}

describe('recognising a chunk that did not arrive', () => {
  it('KNOWS ALL THREE ENGINES', () => {
    // Safari is the one in the log; the other two are the same failure with
    // different words, and a family is not all on one phone forever.
    expect(isChunkLoadError(new Error('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://x/y.js'))).toBe(true);
    expect(isChunkLoadError(new TypeError('error loading dynamically imported module: https://x/y.js'))).toBe(true);
    expect(isChunkLoadError(new Error('Loading chunk 12 failed.'))).toBe(true);
    expect(isChunkLoadError(new Error('Loading CSS chunk 3 failed.'))).toBe(true);
  });

  it('does NOT mistake a bug for a download', () => {
    expect(isChunkLoadError(new Error("Cannot read properties of undefined (reading 'map')"))).toBe(false);
    expect(isChunkLoadError(new Error('Minified React error #520'))).toBe(false);
    expect(isChunkLoadError(new Error('boom'))).toBe(false);
  });

  it('survives not being handed an Error at all', () => {
    expect(isChunkLoadError('Importing a module script failed.')).toBe(true);
    expect(isChunkLoadError(null)).toBe(false);
    expect(isChunkLoadError(undefined)).toBe(false);
    expect(isChunkLoadError({})).toBe(false);
  });
});

describe('what gets written down', () => {
  const safari = new Error('Importing a module script failed.');

  it('NOTHING WHILE OFFLINE — a phone with no signal is not a bug', () => {
    expect(chunkLoadReport(safari, false, freshIo())).toBeNull();
  });

  it('one normalised line while online, so every browser groups as one fault', () => {
    const a = chunkLoadReport(new Error('Importing a module script failed.'), true, freshIo());
    const b = chunkLoadReport(new TypeError('Failed to fetch dynamically imported module: https://x/y.js'), true, freshIo());
    expect(a).toBeInstanceOf(Error);
    expect(a.message).toMatch(/^A screen's code failed to download while online/);
    expect(b.message).toMatch(/^A screen's code failed to download while online/);
    // The browser's own words are kept, after the shared prefix.
    expect(a.message).toContain('Importing a module script failed.');
  });

  it('says ONLINE in the message, because that is the whole finding', () => {
    // A chunk missing on a working connection is a deploy that lost a file or
    // a host that is down; the row has to be readable as that at a glance.
    expect(chunkLoadReport(safari, true, freshIo()).message).toMatch(/while online/);
  });
});

/**
 * ── ONE LINE PER EPISODE, NOT ONE PER RELOAD ────────────────────────────────
 *
 * The fault these are for: "A screen's code failed to download while online
 * (Importing a module script failed.)", THREE times in one minute, one person,
 * /turtle, build 2.141.0.0.
 *
 * Three, for one bad connection, because reloading is both this app's own
 * recovery (lazyRoute) and the only button the error screen offers — and
 * errorLog's throttle is in memory, so every reload starts it empty. The
 * original twelve-in-a-minute report named this as one of its three causes and
 * it was the one left unfixed.
 *
 * `io` stands in for sessionStorage, which a reload does NOT clear: carrying
 * the same `io` across two calls is exactly what "the page reloaded and asked
 * again" looks like from in here.
 */
describe('the throttle that outlives a reload', () => {
  const safari = new Error('Importing a module script failed.');

  it('FILES ONE LINE AND THEN NOT AGAIN, HOWEVER MANY RELOADS FOLLOW', () => {
    /**
     * Sabotage: delete the decideChunkReport guard from chunkLoadReport and
     * this fails on the second call — which is the 2.141.0.0 log, three lines
     * for one episode.
     */
    const io = freshIo();
    expect(chunkLoadReport(safari, true, io), 'the first failure was not reported').toBeTruthy();
    io.at += 2_000;   // the reload, and the same chunk failing again
    expect(chunkLoadReport(safari, true, io), 'a second line for the same episode').toBeNull();
    io.at += 20_000;  // Try Again, and again
    expect(chunkLoadReport(safari, true, io)).toBeNull();
  });

  it('comes back once the quiet window has passed', () => {
    // A deploy that loses a file half an hour later is a different event and
    // has to be able to reach the log. A throttle with no end is silence.
    const io = freshIo();
    expect(chunkLoadReport(safari, true, io)).toBeTruthy();
    io.at += REPORT_QUIET_MS;
    expect(chunkLoadReport(safari, true, io)).toBeTruthy();
  });

  it('an OFFLINE failure does not spend the window', () => {
    // Offline writes nothing, so it must also mark nothing — otherwise a phone
    // that went through a tunnel first would swallow the real report that
    // followed it back onto a working connection.
    const io = freshIo();
    expect(chunkLoadReport(safari, false, io)).toBeNull();
    expect(io.mark, 'an offline failure consumed the quiet window').toBeNull();
    expect(chunkLoadReport(safari, true, io)).toBeTruthy();
  });

  it('uses THIS TAB\'S sessionStorage when nothing is injected', () => {
    // The io seam above is for these tests only. What the app gets is
    // sessionStorage, and sessionStorage is the whole point: it is the one
    // store that survives a reload and does not follow somebody around for
    // weeks afterwards.
    window.sessionStorage.removeItem(REPORT_KEY);
    try {
      expect(chunkLoadReport(safari, true)).toBeTruthy();
      expect(window.sessionStorage.getItem(REPORT_KEY), 'nothing was written down').toBeTruthy();
      expect(chunkLoadReport(safari, true), 'the mark was written and not read back').toBeNull();
    } finally {
      window.sessionStorage.removeItem(REPORT_KEY);
    }
  });

  it('still files the line when sessionStorage itself throws', () => {
    // Safari in private mode makes touching it throw. A crash inside the
    // reporting path would turn a missing chunk into a white screen, and
    // unreadable storage has to read as "nothing filed yet" — the other way
    // round is total silence on that browser.
    const real = Object.getOwnPropertyDescriptor(window, 'sessionStorage');
    Object.defineProperty(window, 'sessionStorage', {
      configurable: true,
      get() { throw new Error('SecurityError'); },
    });
    try {
      expect(chunkLoadReport(safari, true)).toBeTruthy();
      expect(chunkLoadReport(safari, true)).toBeTruthy();
    } finally {
      Object.defineProperty(window, 'sessionStorage', real);
    }
  });

  it('COVERS THE SAME WINDOW errorLog\'s own throttle does', () => {
    /**
     * The two throttles answer the same question in different scopes — this
     * one across reloads, errorLog's within one page — so they have to agree
     * on what "again" means, and chunkLoad.js says in a comment that they do.
     * Nothing held that claim: a thirty-second window here still files two
     * lines a minute during the reported episode and passed every other case
     * in this block, because they all measure in multiples of the constant.
     */
    expect(REPORT_QUIET_MS).toBe(REPEAT_QUIET_MS);
    expect(REPORT_QUIET_MS, 'a window this short is not a throttle')
      .toBeGreaterThanOrEqual(5 * 60 * 1000);
  });

  describe('the decision on its own', () => {
    // Same arithmetic, and the same hazards, as lazyRoute's decideReload: a
    // browser is free to hand back anything at all for a stored number.
    it('reports when nothing is stored', () => {
      expect(decideChunkReport(null, 1000)).toBe(true);
      expect(decideChunkReport('', 1000)).toBe(true);
      expect(decideChunkReport('null', 1000)).toBe(true);
      expect(decideChunkReport('0', 1000)).toBe(true);
    });
    it('holds inside the window and reports outside it', () => {
      expect(decideChunkReport(1000, 1000 + REPORT_QUIET_MS - 1)).toBe(false);
      expect(decideChunkReport(1000, 1000 + REPORT_QUIET_MS)).toBe(true);
    });
    it('treats a mark from the future as stale, not as fresh', () => {
      // The device clock moved backwards between the two. Reading that as
      // "recently reported" would silence the log until a time that never
      // arrives.
      expect(decideChunkReport(9_000_000, 1000)).toBe(true);
    });
  });
});
