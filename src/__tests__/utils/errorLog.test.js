/**
 * errorLog.test.js — the logger must never make things worse.
 *
 * Two failure modes are worse than having no error logging at all, and both of
 * them are what this file is really about:
 *
 *   A LOGGER THAT THROWS turns a caught error into an uncaught one, inside the
 *   handler, which is how a recoverable bug becomes a white screen.
 *
 *   A LOGGER THAT FLOODS. The error this most wants to catch is a render loop
 *   — and a render loop throwing on every frame would write thousands of
 *   documents a minute, a bill and a ruined collection caused by the very tool
 *   meant to diagnose it.
 *
 * The third thing here is the scrubbing. A route like /golf/game/A7X2 names a
 * room and, through it, who was in it; the log is meant to say which SCREEN
 * broke and to name nobody.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const addDoc = vi.fn(() => Promise.resolve({ id: 'x' }));
vi.mock('firebase/firestore', () => ({
  addDoc: (...a) => addDoc(...a),
  collection: () => ({}),
  serverTimestamp: () => 'SERVER_TIME',
  onSnapshot: () => () => {},
  query: (...a) => a,
  orderBy: () => 'orderBy',
  limit: () => 'limit',
  getDocs: () => Promise.resolve({ docs: [] }),
  deleteDoc: () => Promise.resolve(),
  doc: () => ({}),
}));
let currentUser = { uid: 'u1' };
vi.mock('../../firebase', () => ({
  db: {},
  get auth() { return { currentUser }; },
}));
let guest = false;
vi.mock('../../utils/social/guest', () => ({ isGuest: () => guest }));

const {
  logClientError, scrubRoute, installGlobalErrorLogging, groupErrors, __resetErrorThrottle,
  onRecoverableError,
} = await import('../../utils/errorLog');
import fs from 'node:fs';

beforeEach(() => {
  addDoc.mockClear();
  __resetErrorThrottle();
  currentUser = { uid: 'u1' };
  guest = false;
});

describe('writing a report', () => {
  it('records what broke, where, and on which build', async () => {
    await logClientError({ error: new Error('boom'), where: 'render', route: '#/home' });
    expect(addDoc).toHaveBeenCalledTimes(1);
    const row = addDoc.mock.calls[0][1];
    expect(row.uid).toBe('u1');
    expect(row.message).toBe('boom');
    expect(row.where).toBe('render');
    expect(row.route).toBe('/home');
    expect(row.at).toBe('SERVER_TIME');
    expect(typeof row.version).toBe('string');
  });

  it('KEEPS NOTHING ABOUT THE PLAYER BUT THEIR UID', async () => {
    // The decision this log was built on. The first question about any error is
    // whether it hit one person fifty times or fifty people once, and the uid
    // is what answers it. Nothing else identifying belongs here — errors can
    // capture whatever somebody had typed, and this is a family's data.
    await logClientError({ error: new Error('boom'), route: '#/home' });
    const row = addDoc.mock.calls[0][1];
    expect(Object.keys(row).sort()).toEqual(
      ['at', 'fingerprint', 'message', 'route', 'stack', 'uid', 'version', 'where'],
    );
  });

  it('writes nothing for a guest or a signed-out player', async () => {
    guest = true;
    expect(await logClientError({ error: new Error('boom') })).toBe(false);
    guest = false;
    currentUser = null;
    expect(await logClientError({ error: new Error('boom') })).toBe(false);
    expect(addDoc).not.toHaveBeenCalled();
  });

  it('truncates rather than posting somebody\'s heap', async () => {
    await logClientError({ error: Object.assign(new Error('m'.repeat(999)), { stack: 's'.repeat(9999) }) });
    const row = addDoc.mock.calls[0][1];
    // Must match the caps in firestore.rules, or the rule refuses the write and
    // the log silently stops working.
    expect(row.message.length).toBeLessThanOrEqual(300);
    expect(row.stack.length).toBeLessThanOrEqual(1200);
  });
});

describe('the throttle', () => {
  it('WRITES A REPEATING ERROR ONCE, not sixty times a second', async () => {
    // The whole reason this exists. A render loop throwing on every frame is
    // exactly the bug worth catching and exactly the one that would flood the
    // collection reporting it.
    for (let i = 0; i < 500; i++) {
      await logClientError({ error: new Error('same fault'), route: '#/home' });
    }
    expect(addDoc).toHaveBeenCalledTimes(1);
  });

  it('still records a DIFFERENT error while one is being suppressed', async () => {
    // Suppressing the loud one must not deafen the log to everything else —
    // the second bug is usually the one that explains the first.
    //
    // The errors are built by ONE factory on purpose. `new Error('first')`
    // written out twice sits on two different lines, so it carries two
    // different top stack frames and is correctly two different fingerprints —
    // which made the first version of this test read three writes and look
    // like the throttle was broken. A real repeat throws from one place.
    const thrown = (m) => new Error(m);
    await logClientError({ error: thrown('first') });
    await logClientError({ error: thrown('first') });
    await logClientError({ error: thrown('second') });
    expect(addDoc).toHaveBeenCalledTimes(2);
    expect(addDoc.mock.calls.map(c => c[1].message)).toEqual(['first', 'second']);
  });

  it('CAPS THE SESSION however many different errors there are', async () => {
    // The per-fingerprint bound does nothing about a page falling apart in a
    // new way every frame, which is a real shape: an error whose message
    // carries a changing value is a new fingerprint every time.
    for (let i = 0; i < 200; i++) {
      await logClientError({ error: new Error(`unique ${i}`) });
    }
    expect(addDoc.mock.calls.length).toBeLessThanOrEqual(20);
  });

  it('groups by the fault, not by the screen it surfaced on', async () => {
    // The same fault reached through two routes is one bug. Fingerprinting on
    // the whole stack would show it as several and bury the count that says
    // how bad it is.
    const err = () => Object.assign(new Error('shared'), { stack: 'Error\n  at f (a.js:1:1)' });
    await logClientError({ error: err(), route: '#/golf/game/A7X2' });
    await logClientError({ error: err(), route: '#/home' });
    expect(addDoc).toHaveBeenCalledTimes(1);
  });
});

describe('scrubRoute', () => {
  it('STRIPS THE ROOM CODE, which names who was in it', () => {
    expect(scrubRoute('#/golf/game/A7X2')).toBe('/golf/game/:id');
    expect(scrubRoute('#/join/fivecrowns/9KQ2')).toBe('/join/fivecrowns/:id');
  });

  it('strips dates and long ids, and keeps the screen', () => {
    expect(scrubRoute('#/tournament/2026-08-26')).toBe('/tournament/:date');
    expect(scrubRoute('#/addfriend/aVeryLongUidLikeThisOne')).toBe('/addfriend/:id');
    expect(scrubRoute('#/home')).toBe('/home');
    expect(scrubRoute('#/turtle-warfare')).toBe('/turtle-warfare');
  });

  it('survives nothing at all', () => {
    expect(scrubRoute('')).toBe('/');
    expect(scrubRoute(undefined)).toBe('/');
    expect(scrubRoute('#/')).toBe('/');
  });
});

describe('never making things worse', () => {
  it('DOES NOT THROW WHEN FIRESTORE IS BROKEN', async () => {
    // The path that matters: this runs inside an error handler. If it throws,
    // a caught bug becomes an uncaught one at the worst possible moment.
    addDoc.mockImplementationOnce(() => { throw new Error('offline'); });
    await expect(logClientError({ error: new Error('boom') })).resolves.toBe(false);
  });

  it('does not reject when the write is refused', async () => {
    addDoc.mockImplementationOnce(() => Promise.reject(new Error('permission-denied')));
    await expect(logClientError({ error: new Error('boom') })).resolves.toBe(false);
  });

  it('survives being handed something that is not an Error', async () => {
    // window.onerror hands over a string; a rejected promise hands over
    // whatever it was rejected with, which is routinely undefined.
    await logClientError({ error: 'a bare string' });
    await logClientError({ error: undefined });
    await logClientError({ error: { weird: true } });
    expect(addDoc).toHaveBeenCalled();
    for (const call of addDoc.mock.calls) {
      expect(typeof call[1].message).toBe('string');
      expect(typeof call[1].stack).toBe('string');
    }
  });
});

describe('the global handlers', () => {
  it('catch what React cannot — a rejected promise and a thrown event', async () => {
    // An ErrorBoundary sees render, lifecycle and effects. It does not see an
    // event handler that throws or a promise nobody caught, and in this app
    // those are most of the code: every Firestore write, every game loop tick.
    const teardown = installGlobalErrorLogging();

    window.dispatchEvent(Object.assign(new Event('error'), { error: new Error('from window') }));
    window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: new Error('from promise') }));
    await Promise.resolve();

    const wheres = addDoc.mock.calls.map(c => c[1].where);
    expect(wheres).toContain('window');
    expect(wheres).toContain('promise');

    teardown();
  });

  it('DROPS A FAULT THROWN BY THE BROWSER AROUND THE APP, not by the app', async () => {
    /**
     * From the log: "Error invoking postMessage: Java object is gone",
     * `where: window`, route /join-game. Nothing here calls postMessage —
     * that is Android WebView's injected bridge, belonging to whatever app the
     * invite link was opened inside, reported to our window because it threw
     * on our page. No change to this codebase could ever resolve it, and the
     * triage rule is that a log full of those is one nobody reads.
     */
    const teardown = installGlobalErrorLogging();

    window.dispatchEvent(Object.assign(new Event('error'), {
      error: new Error('Error invoking postMessage: Java object is gone'),
    }));
    window.dispatchEvent(Object.assign(new Event('unhandledrejection'), {
      reason: new Error('Error invoking blur: Java object is gone'),
    }));
    await Promise.resolve();

    expect(addDoc, "the host browser's own bridge was filed as our fault").not.toHaveBeenCalled();

    // AND THE APP'S OWN FAULTS STILL LAND. A filter that quietly widened to
    // everything on the window would take the real reports with it.
    window.dispatchEvent(Object.assign(new Event('error'), { error: new Error('from window') }));
    await Promise.resolve();
    expect(addDoc.mock.calls.map(c => c[1].message)).toEqual(['from window']);

    teardown();
  });

  it('unhooks cleanly, so listeners cannot stack up', () => {
    // A hot reload, or a test suite, installing this repeatedly would end with
    // one error writing a dozen identical lines.
    //
    // Asserted on the LISTENERS rather than by firing an event afterwards.
    // Dispatching an unhandled 'error' event is itself reported as a failure by
    // the test environment, so the obvious version of this test fails on a
    // teardown that works perfectly — which is how it was first written.
    const added = [];
    const removed = [];
    const addSpy = vi.spyOn(window, 'addEventListener')
      .mockImplementation((t, f) => added.push([t, f]));
    const removeSpy = vi.spyOn(window, 'removeEventListener')
      .mockImplementation((t, f) => removed.push([t, f]));

    installGlobalErrorLogging()();

    expect(added.map(a => a[0]).sort()).toEqual(['error', 'unhandledrejection']);
    // The SAME function references, or removeEventListener is a no-op and the
    // listener stays attached for ever.
    expect(removed).toEqual(added);

    addSpy.mockRestore();
    removeSpy.mockRestore();
  });
});

describe('grouping them for the panel', () => {
  const line = (over = {}) => ({
    id: Math.random().toString(36), fingerprint: 'f1', message: 'boom',
    stack: 'at x', where: 'render', route: '/home', version: '2.61.0.0',
    uid: 'u1', at: 1000, ...over,
  });

  it('COUNTS PEOPLE SEPARATELY FROM TIMES', () => {
    // The distinction the whole panel exists for. One player hitting a bug
    // fifty times is a bad screen; fifty players hitting it once is an outage,
    // and a raw feed shows those two identically.
    const oneAngryPlayer = groupErrors([line(), line(), line(), line()]);
    expect(oneAngryPlayer[0].count).toBe(4);
    expect(oneAngryPlayer[0].people).toBe(1);

    const everybody = groupErrors([
      line({ uid: 'a' }), line({ uid: 'b' }), line({ uid: 'c' }), line({ uid: 'd' }),
    ]);
    expect(everybody[0].count).toBe(4);
    expect(everybody[0].people).toBe(4);
  });

  it('keeps distinct faults apart', () => {
    const g = groupErrors([line({ fingerprint: 'f1' }), line({ fingerprint: 'f2' })]);
    expect(g).toHaveLength(2);
  });

  it('SORTS BY WHAT IS HAPPENING NOW, not by what happened most', () => {
    // A fault that stopped two builds ago is history. The top of this list has
    // to be whatever is going wrong at the moment somebody opens the panel, or
    // the panel answers a question nobody asked.
    const g = groupErrors([
      line({ fingerprint: 'old', at: 1000 }),
      line({ fingerprint: 'old', at: 1001 }),
      line({ fingerprint: 'old', at: 1002 }),
      line({ fingerprint: 'recent', at: 90000 }),
    ]);
    expect(g[0].key).toBe('recent');
    expect(g[0].count, 'the recent one is rarer, and still first').toBe(1);
  });

  it('collects the routes and builds a fault was seen on', () => {
    // The build is what tells a fixed bug still being reported by an old tab
    // apart from a regression.
    const g = groupErrors([
      line({ route: '/home', version: '2.60.0.0' }),
      line({ route: '/golf/game/:id', version: '2.61.0.0' }),
    ]);
    expect(g[0].routes.sort()).toEqual(['/golf/game/:id', '/home']);
    expect(g[0].versions.sort()).toEqual(['2.60.0.0', '2.61.0.0']);
  });

  it('survives an empty log and a line with nothing in it', () => {
    expect(groupErrors([])).toEqual([]);
    expect(groupErrors()).toEqual([]);
    const g = groupErrors([{ id: 'x' }]);
    expect(g).toHaveLength(1);
    expect(g[0].message).toBe('(no message)');
  });

  it('reads a Firestore Timestamp as well as a number', () => {
    // Live rows arrive as Timestamps and tests hand over millis; a grouper that
    // only understood one would sort the real panel by a field of zeroes and
    // look, at a glance, like it was working.
    const g = groupErrors([line({ at: { toMillis: () => 5000 } })]);
    expect(g[0].last).toBe(5000);
  });
});

describe("React's recoverable errors", () => {
  // "Minified React error #520" reached the log: React retried a concurrent
  // render synchronously after it threw, and its default handler reports that
  // through the window's error event with the cause hidden inside.
  const react520 = (cause) => Object.assign(new Error('Minified React error #520; visit https://react.dev/errors/520'), { cause });

  it('WRITES THE CAUSE, not what React did about it', async () => {
    onRecoverableError(react520(new Error('boom in a store')));
    await Promise.resolve();
    expect(addDoc).toHaveBeenCalledTimes(1);
    const row = addDoc.mock.calls[0][1];
    expect(row.message).toBe('boom in a store');
    expect(row.message).not.toMatch(/#520/);
    expect(row.where).toBe('recovered');
  });

  it('WRITES NOTHING when the cause is a screen that did not download', async () => {
    // The boundary already dealt with that one; this was the duplicate line.
    onRecoverableError(react520(new Error('Importing a module script failed.')));
    await Promise.resolve();
    expect(addDoc).not.toHaveBeenCalled();
  });

  it('copes with an error that has no cause', async () => {
    onRecoverableError(new Error('bare'));
    await Promise.resolve();
    expect(addDoc.mock.calls[0][1].message).toBe('bare');
  });

  it('is what the root is created with', () => {
    // Without this line React's default reportError() puts "#520" back in the
    // log through the window handler.
    const main = fs.readFileSync('src/main.jsx', 'utf8');
    expect(main).toMatch(/createRoot\(document\.getElementById\('root'\), \{ onRecoverableError \}\)/);
  });
});
