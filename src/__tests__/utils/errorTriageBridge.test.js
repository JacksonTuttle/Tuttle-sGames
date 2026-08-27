/**
 * errorTriageBridge.test.js — the queue that carries crashes to a fixer.
 *
 * ── WHAT IS ACTUALLY RISKY HERE ─────────────────────────────────────────────
 *
 * Not the Firestore call and not the GitHub call. The risk is entirely in the
 * decisions taken between them, and every one of them is about stale data:
 *
 *   · opening a SECOND issue for a fault that already has one — an hourly job
 *     getting this wrong files twenty-four issues a day for one bug;
 *   · marking something resolved that has happened again since;
 *   · reopening and resolving the SAME fault in one run, which leaves an open
 *     issue on a resolved fault that nothing will ever close again.
 *
 * That last one was real. The first version of shouldReopenIssue was "closed
 * and not resolved", which overlaps shouldResolveFromIssue, and the two loops
 * fought each other. They split on the same comparison now, and the first test
 * below is the one that would have caught it.
 */
import { describe, it, expect } from 'vitest';
import {
  groupFaults, faultKeyFromBody, issueBody, issueTitle,
  shouldResolveFromIssue, shouldReopenIssue, millis,
} from '../../../scripts/lib/errorTriageLogic.mjs';
import { triageKey } from '../../utils/errorTriage';

const T = 1_700_000_000_000;
const iso = (ms) => new Date(ms).toISOString();

const fault = (last, resolved = false) => ({
  key: 'eabc', message: 'boom', last, status: { resolved, recurred: false },
});
const closedAt = (ms) => ({ state: 'closed', closed_at: iso(ms), number: 7 });

describe('resolving and reopening never both fire', () => {
  // The overlap bug, stated as a property rather than as three examples.
  it('NEVER BOTH, for any combination of clock and state', () => {
    for (const lastOffset of [-10_000, -1, 0, 1, 10_000]) {
      for (const resolved of [true, false]) {
        for (const state of ['open', 'closed']) {
          const f = fault(T + lastOffset, resolved);
          const issue = { state, closed_at: state === 'closed' ? iso(T) : null, number: 7 };
          const both = shouldResolveFromIssue(f, issue) && shouldReopenIssue(f, issue);
          expect(both, `last=${lastOffset} resolved=${resolved} ${state}`).toBe(false);
        }
      }
    }
  });

  it('one of them fires for every live fault with a closed issue', () => {
    // The complement of the above: a closed issue on an unresolved fault must
    // always be handled, or it sits in limbo doing nothing for ever.
    for (const lastOffset of [-10_000, -1, 0, 1, 10_000]) {
      const f = fault(T + lastOffset, false);
      const issue = closedAt(T);
      const handled = shouldResolveFromIssue(f, issue) || shouldReopenIssue(f, issue);
      expect(handled, `last=${lastOffset}`).toBe(true);
    }
  });
});

describe('a closed issue marking a fault resolved', () => {
  it('resolves when the close is newer than the last report', () => {
    expect(shouldResolveFromIssue(fault(T - 1000), closedAt(T))).toBe(true);
  });

  it('resolves at the exact boundary', () => {
    expect(shouldResolveFromIssue(fault(T), closedAt(T))).toBe(true);
  });

  it('DOES NOT RESOLVE A FAULT THAT CAME BACK after the close', () => {
    // The one that matters. Resolving here would hide a live bug behind a green
    // label, which is the failure this whole feature exists to avoid.
    expect(shouldResolveFromIssue(fault(T + 1), closedAt(T))).toBe(false);
    expect(shouldReopenIssue(fault(T + 1), closedAt(T))).toBe(true);
  });

  it('ignores an open issue', () => {
    expect(shouldResolveFromIssue(fault(T), { state: 'open' })).toBe(false);
  });

  it('does not rewrite a fault that is already resolved', () => {
    expect(shouldResolveFromIssue(fault(T - 1, true), closedAt(T))).toBe(false);
  });

  it('refuses to act on a close with no usable date', () => {
    // Rather than falling back to "now", which would date the watermark after
    // reports it has no business covering.
    expect(shouldResolveFromIssue(fault(T), { state: 'closed', closed_at: null })).toBe(false);
    expect(shouldResolveFromIssue(fault(T), { state: 'closed', closed_at: 'junk' })).toBe(false);
    // ...and the live fault wins instead.
    expect(shouldReopenIssue(fault(T), { state: 'closed', closed_at: null })).toBe(true);
  });
});

describe('finding the issue for a fault again', () => {
  it('ROUND-TRIPS through the body, which is what stops duplicate issues', () => {
    const f = { ...fault(T), key: triageKey('TypeError: x::at https://a/b.js:1:2') };
    expect(faultKeyFromBody(issueBody({
      ...f, count: 1, people: 1, first: T, routes: [], versions: [], where: 'render', stack: '',
    }))).toBe(f.key);
  });

  it('survives the title being rewritten, because it is not in the title', () => {
    // Titles get edited — by people, and by the fixer summarising what it
    // found. Deduping on one would file a fresh issue every hour afterwards.
    const b = issueBody({
      key: 'exyz', message: 'original', count: 1, people: 1, first: T, last: T,
      routes: [], versions: [], where: 'window', stack: '', status: { recurred: false },
    });
    expect(faultKeyFromBody(b)).toBe('exyz');
    expect(issueTitle({ message: 'renamed by a human' })).not.toContain('exyz');
  });

  it('returns nothing for an unrelated issue', () => {
    expect(faultKeyFromBody('just a normal issue somebody filed')).toBe('');
    expect(faultKeyFromBody('')).toBe('');
    expect(faultKeyFromBody(null)).toBe('');
  });

  it('keeps the title inside GitHub limits even for a huge message', () => {
    expect(issueTitle({ message: 'x'.repeat(5000) }).length).toBeLessThanOrEqual(240);
  });
});

describe('grouping the raw reports', () => {
  const row = (over = {}) => ({
    id: 'r1', fingerprint: 'fp-a', message: 'boom', where: 'render',
    route: '/home', version: '2.0.0.0', uid: 'u1', at: T, ...over,
  });

  it('folds one fault together and counts the people, not the crashes', () => {
    const [g] = groupFaults([
      row(), row({ id: 'r2', uid: 'u1', at: T + 1 }), row({ id: 'r3', uid: 'u2' }),
    ]);
    expect(g.count).toBe(3);
    expect(g.people).toBe(2);
    expect(g.last).toBe(T + 1);
    expect(g.first).toBe(T);
  });

  it('keeps different faults apart', () => {
    expect(groupFaults([row(), row({ id: 'r2', fingerprint: 'fp-b' })])).toHaveLength(2);
  });

  it('AGREES WITH THE APP about the key', () => {
    // The panel and this script compute the key independently. If they ever
    // disagree, the in-app label and the issue queue are silently tracking
    // different things and neither is wrong on its own.
    const [g] = groupFaults([row()]);
    expect(g.key).toBe(triageKey('fp-a'));
  });

  it('reads the stored watermark, so a resolved fault is not re-filed', () => {
    const key = triageKey('fp-a');
    const [g] = groupFaults([row()], { [key]: { resolvedThrough: T + 1 } });
    expect(g.status.resolved).toBe(true);
  });

  it('reopens by arithmetic when a newer report arrives', () => {
    const key = triageKey('fp-a');
    const [g] = groupFaults([row({ at: T + 5 })], { [key]: { resolvedThrough: T } });
    expect(g.status.resolved).toBe(false);
    expect(g.status.recurred).toBe(true);
  });

  it('falls back to the message when there is no fingerprint', () => {
    const [g] = groupFaults([row({ fingerprint: '' })]);
    expect(g.key).toBe(triageKey('boom'));
  });
});

describe('reading Firestore timestamps', () => {
  it('takes millis off a Timestamp, a number, or nothing', () => {
    expect(millis({ toMillis: () => T })).toBe(T);
    expect(millis(T)).toBe(T);
    expect(millis(null)).toBe(0);
    expect(millis(undefined)).toBe(0);
    // A pending serverTimestamp reads as null and must not become NaN, which
    // would make every comparison against it false in confusing ways.
    expect(Number.isNaN(millis({}))).toBe(false);
  });
});
