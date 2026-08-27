/**
 * lazyRoute.test.jsx — the deploy that lands while somebody is playing.
 *
 * ── WHAT BROKE ──────────────────────────────────────────────────────────────
 *
 * Every screen is its own content-hashed chunk and `npm run deploy` replaces
 * the whole gh-pages branch, so a deploy deletes every chunk filename the open
 * tabs know about. A tab on 2.64.0.0 navigated to /daily-racer, asked for
 * `assets/index-JIXP7Udy.js`, and got a 404 for a route whose code was fine.
 *
 * ── AND WHY THE FIX IS MORE DANGEROUS THAN THE BUG ──────────────────────────
 *
 * The cure is to reload. A reload that can repeat is an unbreakable loop on
 * somebody's phone — worse than a broken screen, because a broken screen at
 * least holds still and gets logged. So half of this file is about the reload
 * NOT happening: the second failure, the failure after a stored mark, the
 * failure when storage throws.
 *
 * Everything is driven through the injected `io`, because the two things this
 * module really does — reload the document and touch sessionStorage — are the
 * two things a test must never let happen for real.
 */
import { describe, it, expect } from 'vitest';
import { Component, Suspense } from 'react';
import { render, screen, act } from '@testing-library/react';
import { lazyRoute, decideReload, RELOAD_QUIET_MS, RELOAD_KEY } from '../../utils/lazyRoute';

/** A test double for the tab's memory of its last reload. */
function fakeIo({ stored = null, at = 1_000_000 } = {}) {
  const io = {
    reloads: 0,
    written: [],
    read: () => stored,
    write: (v) => { io.written.push(v); stored = String(v); },
    // A REAL reload never returns — the document is replaced — so this has to
    // record what was true AT THE MOMENT it was called. Recording only that it
    // happened let the "marks it first" test pass with the two lines swapped,
    // because a fake reload does not stop the write that follows it and a real
    // one does. That test proved nothing until this line existed.
    reload: () => { io.reloads += 1; io.markedFirst = io.written.length > 0; },
    now: () => at,
  };
  return io;
}

const chunkGone = () => new Error('Importing a module script failed.');

/** Minimal boundary — the app's own is a different module and not under test. */
class ErrorCatcher extends Component {
  static getDerivedStateFromError() { return { dead: true }; }
  componentDidCatch(error) { this.props.onError?.(error); }
  render() { return this.state?.dead ? <div>caught</div> : this.props.children; }
}

/** Render a lazy element and let its promise settle. Takes the ELEMENT rather
 *  than the component, so each call site uses its own `Comp` in JSX. */
async function renderLazy(element) {
  await act(async () => {
    render(<Suspense fallback={<div>loading</div>}>{element}</Suspense>);
  });
}

describe('deciding whether to reload', () => {
  it('reloads when nothing has been stored — the first failure', () => {
    expect(decideReload(null, 1000)).toBe(true);
    expect(decideReload('', 1000)).toBe(true);
    expect(decideReload(undefined, 1000)).toBe(true);
  });

  it('REFUSES A SECOND RELOAD INSIDE THE WINDOW, which is the loop guard', () => {
    const now = 1_000_000;
    expect(decideReload(now, now)).toBe(false);
    expect(decideReload(now - 1, now)).toBe(false);
    expect(decideReload(now - (RELOAD_QUIET_MS - 1), now)).toBe(false);
  });

  it('allows one again once the window has passed, for a later deploy', () => {
    const now = 1_000_000;
    expect(decideReload(now - RELOAD_QUIET_MS, now)).toBe(true);
    expect(decideReload(now - RELOAD_QUIET_MS * 10, now)).toBe(true);
  });

  it('treats garbage in storage as nothing stored, rather than as recent', () => {
    // A stored value that parses to NaN must not read as "just reloaded" — that
    // would leave somebody stuck on a broken screen for ever rather than for
    // fifteen seconds.
    for (const junk of ['null', 'undefined', 'abc', '{}', NaN, 0, -5]) {
      expect(decideReload(junk, 1_000_000), `stored ${String(junk)}`).toBe(true);
    }
  });

  it('treats a mark from the future as stale, not as fresh', () => {
    // The device clock moved backwards between the two failures. Reading that
    // as "recently reloaded" waits for a clock that never arrives.
    expect(decideReload(2_000_000, 1_000_000)).toBe(true);
  });
});

describe('a chunk that is no longer on the server', () => {
  it('RELOADS THE PAGE, once', async () => {
    const io = fakeIo();
    const Comp = lazyRoute(() => Promise.reject(chunkGone()), io);

    await renderLazy(<Comp />);

    expect(io.reloads).toBe(1);
  });

  it('marks the reload BEFORE reloading, or the next failure loops', async () => {
    // Marking afterwards is marking never: the document is being replaced.
    const io = fakeIo({ at: 4242 });
    const Comp = lazyRoute(() => Promise.reject(chunkGone()), io);

    await renderLazy(<Comp />);

    expect(io.written).toEqual([4242]);
    expect(io.markedFirst, 'the page was reloaded before the mark was stored').toBe(true);
  });

  it('NEVER RESOLVES, so the error screen is not flashed on the way out', async () => {
    // Resolving with anything — a placeholder, a re-throw — paints it before
    // the document goes away, for a failure that is already being fixed.
    const io = fakeIo();
    const Comp = lazyRoute(() => Promise.reject(chunkGone()), io);

    await renderLazy(<Comp />);

    expect(screen.getByText('loading')).toBeTruthy();
  });

  it('DOES NOT RELOAD AGAIN inside the quiet window — it rethrows', async () => {
    // The loop guard, and the most important assertion in this file. A page
    // that reloads, fails and reloads again cannot be escaped on a phone.
    const io = fakeIo({ stored: 1_000_000, at: 1_000_000 + 5 });
    const err = chunkGone();
    const Comp = lazyRoute(() => Promise.reject(err), io);

    // React re-throws inside the boundary; with no boundary here the render
    // rejects, which is exactly the "held still, and logged" outcome.
    const seen = [];
    await act(async () => {
      try {
        render(
          <Suspense fallback={<div>loading</div>}>
            <ErrorCatcher onError={(e) => seen.push(e)}><Comp /></ErrorCatcher>
          </Suspense>,
        );
      } catch (e) { seen.push(e); }
    });

    expect(io.reloads, 'reloaded a second time inside the window').toBe(0);
    expect(seen.length, 'the error was swallowed instead of surfacing').toBeGreaterThan(0);
  });

  it('reloads again for a genuinely later failure', async () => {
    const io = fakeIo({ stored: 1_000_000, at: 1_000_000 + RELOAD_QUIET_MS });
    const Comp = lazyRoute(() => Promise.reject(chunkGone()), io);

    await renderLazy(<Comp />);

    expect(io.reloads).toBe(1);
  });
});

describe('a chunk that is fine', () => {
  it('renders it and touches nothing', async () => {
    const io = fakeIo();
    const Comp = lazyRoute(
      () => Promise.resolve({ default: () => <div>the screen</div> }),
      io,
    );

    await renderLazy(<Comp />);

    expect(screen.getByText('the screen')).toBeTruthy();
    expect(io.reloads).toBe(0);
    expect(io.written).toEqual([]);
  });
});

describe('the storage key', () => {
  it('is scoped to this app and this tab', () => {
    // sessionStorage, not localStorage: the bound should cover this visit, not
    // follow somebody around for weeks after a deploy they already picked up.
    expect(RELOAD_KEY).toMatch(/^tg:/);
  });
});

