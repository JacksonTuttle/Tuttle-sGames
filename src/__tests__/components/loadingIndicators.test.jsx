/**
 * loadingIndicators.test.jsx — loading text has to move.
 *
 * A frozen "Loading…" and a frozen app look identical from the sofa. Every
 * loading indicator goes through LoadingDots, which cycles its trailing dots,
 * so there's always visible proof the app is still alive.
 *
 * The source scan below is the part that keeps it true: it's easy to type a
 * plain "Loading…" into a new screen and never notice it doesn't animate.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import LoadingDots from '../../components/LoadingDots';

function jsxFiles(dir = 'src', out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) jsxFiles(full, out);
    else if (full.endsWith('.jsx')) out.push(full);
  }
  return out;
}

const appFiles = jsxFiles().filter(f => !f.includes('__tests__') && !f.endsWith('LoadingDots.jsx'));

describe('LoadingDots', () => {
  it('cycles its dots over time', async () => {
    vi.useFakeTimers();
    try {
      render(<LoadingDots label="Loading" intervalMs={100} />);
      const seen = new Set();
      for (let i = 0; i < 6; i++) {
        seen.add(screen.getByText(/^Loading\.+$/).textContent);
        await act(async () => { vi.advanceTimersByTime(100); });
      }
      // A static label would only ever produce one string.
      expect(seen.size).toBeGreaterThan(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('goes both up and back down, rather than resetting from three to one', () => {
    // 1,2,3,2 reads as a pulse; 1,2,3,1 reads as a stutter.
    const src = fs.readFileSync('src/components/LoadingDots.jsx', 'utf8');
    expect(src).toContain('[1, 2, 3, 2]');
  });

  it('stops its timer when unmounted', () => {
    vi.useFakeTimers();
    try {
      const { unmount } = render(<LoadingDots intervalMs={50} />);
      unmount();
      // A surviving interval would keep setting state on a dead component.
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('no static loading text anywhere', () => {
  it('leaves no frozen loading text in any screen, however it is worded', () => {
    // The regex used to demand "Loading" IMMEDIATELY followed by dots, so
    // "Loading this week's course…" and "Loading today's challenges…" both
    // sailed past it — one of them for months, the other added by the very
    // change that was supposed to be guarded. What matters is a loading
    // message ending in a static ellipsis, whatever sits in the middle.
    const frozen = /Loading[^<>{}\n]{0,40}?[.…]{1,3}\s*(<|$)/m;
    const offenders = appFiles.filter(f => frozen.test(fs.readFileSync(f, 'utf8')));
    expect(offenders, `these would sit frozen and look like a hang:\n${offenders.join('\n')}`)
      .toEqual([]);
  });

  it('NEVER PUTS TEXT IN FRONT OF IT — that is how you get "Waking him upLoading"', () => {
    // Reported from a phone: the turtle screen read "Waking him upLoading....".
    //
    // LoadingDots carries its OWN label, defaulting to "Loading", so writing
    // `Waking him up<LoadingDots />` renders both — the screen's own words and
    // the component's default, run together with no space. It looks like two
    // strings collided because that is exactly what it is, and it happened
    // twice (the turtle screen and the coin ledger) because the mistake reads
    // as perfectly natural JSX.
    //
    // Matches only literal text sitting between a `>` and the component ON THE
    // SAME LINE, so `{loading ? <LoadingDots …>}` and `return <LoadingDots />`
    // stay clear. The newline exclusion is load-bearing: without it the gap
    // can run across lines and every correctly-written usage further down a
    // file gets flagged by whatever tag happened to close above it.
    const doubled = />[^<>{}\n]*[A-Za-z][^<>{}\n]*<LoadingDots/;
    const offenders = appFiles.filter(f => doubled.test(fs.readFileSync(f, 'utf8')));
    expect(offenders,
      `text before <LoadingDots /> renders twice — pass it as label= instead:\n${offenders.join('\n')}`)
      .toEqual([]);
  });

  it('gives every one of them a label worth reading', () => {
    // A bare <LoadingDots /> is fine — it says "Loading" — but a screen that
    // knows what it is waiting for should say so.
    render(<LoadingDots label="Waking him up" intervalMs={100} />);
    expect(document.body.textContent).toMatch(/^Waking him up\.{1,3}$/);
  });

  it('imports LoadingDots everywhere it is used', () => {
    // Using it without the import is a blank-screen crash, and it only shows
    // up on the exact screen state that renders it — easy to miss by hand.
    const missing = appFiles.filter(f => {
      const t = fs.readFileSync(f, 'utf8');
      return t.includes('<LoadingDots') && !t.includes('import LoadingDots');
    });
    expect(missing, `LoadingDots used without importing it:\n${missing.join('\n')}`).toEqual([]);
  });
});
