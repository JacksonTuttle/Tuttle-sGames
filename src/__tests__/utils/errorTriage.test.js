/**
 * errorTriage.test.js — the label has to be true, or it is worse than nothing.
 *
 * ── WHAT A STORED BOOLEAN WOULD DO ──────────────────────────────────────────
 *
 * Mark a fault fixed, ship, and watch it come back three builds later. A stored
 * flag goes on saying "resolved" for ever, and the panel now actively lies
 * about the one thing it exists to report — which is strictly worse than having
 * no label, because a person stops checking.
 *
 * So resolution is a WATERMARK compared against reality: resolved only while
 * nothing newer than the mark has been reported. Most of this file is that one
 * property, poked at from both sides of the boundary, plus the ways a stored
 * number can be junk.
 */
import { describe, it, expect } from 'vitest';
import { triageKey, triageStatus, triageLabel } from '../../utils/errorTriage';

const T = 1_700_000_000_000;

describe('the key for a fault', () => {
  it('is stable — the app and the runner must agree', () => {
    // Both sides compute this independently; if they ever disagree the panel
    // and the automatic fixer are silently working on different queues.
    expect(triageKey('a::b')).toBe(triageKey('a::b'));
  });

  it('separates different faults', () => {
    expect(triageKey('a::b')).not.toBe(triageKey('a::c'));
    expect(triageKey('')).not.toBe(triageKey('x'));
  });

  it('IS A LEGAL FIRESTORE DOCUMENT ID, which the fingerprint is not', () => {
    // The natural key carries `/` — it is message + stack frame, and frames are
    // URLs — and a slash is a path separator in a document id. It also runs to
    // 200 characters. Both are why this is hashed at all.
    const nasty = 'TypeError: x is not a function::at https://tuttlesgames.com/assets/index-JIXP7Udy.js:1:48213';
    const key = triageKey(nasty);
    expect(key).not.toContain('/');
    expect(key).not.toContain('.');
    expect(key.length).toBeLessThan(20);
    expect(key.length).toBeGreaterThan(1);
    expect(key).toMatch(/^e[0-9a-z]+$/);
  });

  it('never returns something empty, whatever it is handed', () => {
    for (const junk of ['', null, undefined, 0]) {
      expect(triageKey(junk).length, `for ${String(junk)}`).toBeGreaterThan(1);
    }
  });
});

describe('whether a fault is resolved', () => {
  it('is unresolved when nobody has touched it', () => {
    expect(triageStatus(null, T)).toMatchObject({ resolved: false, recurred: false });
    expect(triageStatus(undefined, T)).toMatchObject({ resolved: false });
    expect(triageStatus({}, T)).toMatchObject({ resolved: false });
  });

  it('is resolved when the mark is newer than the last report', () => {
    expect(triageStatus({ resolvedThrough: T + 1000 }, T)).toMatchObject({
      resolved: true, recurred: false,
    });
  });

  it('is resolved at the exact boundary', () => {
    // The off-by-one that would reopen every fault the instant it was closed.
    expect(triageStatus({ resolvedThrough: T }, T).resolved).toBe(true);
  });

  it('REOPENS ITSELF when the fault happens again', () => {
    // The whole reason this is a watermark. Nobody has to remember anything;
    // one more crash and the same stored record reads differently.
    const status = triageStatus({ resolvedThrough: T }, T + 1);
    expect(status.resolved).toBe(false);
    expect(status.recurred, 'came back is not the same as never looked at').toBe(true);
  });

  it('tells "came back" apart from "never looked at"', () => {
    expect(triageStatus(null, T).recurred).toBe(false);
    expect(triageStatus({ resolvedThrough: T - 1 }, T).recurred).toBe(true);
  });

  it('treats zero as deliberately unresolved, not as missing', () => {
    // Writing 0 is how "I looked at this and it is NOT fixed" is recorded, so
    // it has to be a real state rather than an absent one.
    expect(triageStatus({ resolvedThrough: 0 }, T)).toMatchObject({
      resolved: false, recurred: false,
    });
  });

  it('does not let a junk watermark mark anything resolved', () => {
    // The safe direction: unreadable bookkeeping must never hide a live bug.
    for (const junk of ['abc', NaN, -5, null, undefined, {}]) {
      expect(triageStatus({ resolvedThrough: junk }, T).resolved, `through ${String(junk)}`)
        .toBe(false);
    }
  });

  it('does not let a report with no timestamp reopen a fixed fault', () => {
    // serverTimestamp() reads as null between the write and the server
    // answering. Counting that as "after the fix" would flip the row to
    // unresolved and back for every admin watching the panel.
    const rec = { resolvedThrough: T };
    for (const bad of [0, null, undefined, NaN]) {
      expect(triageStatus(rec, bad).resolved, `last seen ${String(bad)}`).toBe(true);
    }
  });
});

describe('the label', () => {
  it('says which it is, in words', () => {
    // Words and not only colour: this is read on a phone in daylight, and
    // red/green is the exact pair a colourblind reader cannot separate.
    expect(triageLabel({ resolved: true })).toBe('Resolved');
    expect(triageLabel({ resolved: false })).toBe('Unresolved');
  });
});
