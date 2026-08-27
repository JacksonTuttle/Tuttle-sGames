/**
 * errorLogFilters.test.jsx — the panel's three shelves.
 *
 * ── WHY A FILTER IS RISKIER THAN IT LOOKS ───────────────────────────────────
 *
 * The failure mode is not "the wrong rows show". It is a resolved pile that
 * quietly becomes a place bugs go to be lost: something is marked resolved,
 * comes back, and is never seen again because the default shelf is the one it
 * is no longer on.
 *
 * Two things stop that, and both are tested here. Status is computed against
 * the last report rather than stored, so a fault that recurs LEAVES the
 * resolved shelf by itself. And the counts sit on the tabs, so the shelf you
 * are not looking at still says whether it is worth looking at.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';

const T = Date.now();
const h = vi.hoisted(() => ({ rows: [], triage: {} }));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'admin' } } }));
vi.mock('../../utils/errorLog', async () => {
  const real = await vi.importActual('../../utils/errorLog');
  return {
    ...real,
    listenClientErrors: (cb) => { cb(h.rows); return () => {}; },
    listenErrorTriage: (cb) => { cb(h.triage); return () => {}; },
    pruneClientErrors: async () => 0,
    setErrorResolved: async () => true,
  };
});

const { triageKey } = await import('../../utils/errorTriage');
const { default: ErrorLog } = await import('../../components/ErrorLog');

const report = (fp, message, at) => ({
  id: `${fp}${at}`, fingerprint: fp, message, where: 'render', route: '/home',
  version: '2.0.0.0', uid: 'u1', at: { toMillis: () => at }, stack: '',
});

// ANCHORED. "Resolved" is a substring of "Unresolved", so an unanchored match
// finds both tabs and every lookup throws. The accessible name is the label
// plus its count ("Resolved 1"), so anchoring at the start is enough.
const tab = (name) => screen.getByRole('tab', { name: new RegExp(`^${name}`) });
const rowTexts = () => [...document.querySelectorAll('.el-row .el-msg')].map(n => n.textContent);

beforeEach(() => {
  h.rows = [
    report('live', 'still broken', T - 1000),
    report('fixed', 'dealt with', T - 5000),
  ];
  h.triage = { [triageKey('fixed')]: { resolvedThrough: T } };
});

describe('the three shelves', () => {
  it('OPENS ON UNRESOLVED, because that is the question being asked', () => {
    render(<ErrorLog />);
    expect(rowTexts()).toEqual(['still broken']);
  });

  it('shows only the resolved ones on the resolved shelf', () => {
    render(<ErrorLog />);
    fireEvent.click(tab('Resolved'));
    expect(rowTexts()).toEqual(['dealt with']);
  });

  it('shows everything on All', () => {
    render(<ErrorLog />);
    fireEvent.click(tab('All'));
    expect(rowTexts().sort()).toEqual(['dealt with', 'still broken']);
  });

  it('COUNTS ON EVERY TAB, including the one not being shown', () => {
    // A filter that hides how much it is hiding is how the resolved pile
    // becomes a place things go to be lost.
    render(<ErrorLog />);
    expect(within(tab('Unresolved')).getByText('1')).toBeTruthy();
    expect(within(tab('Resolved')).getByText('1')).toBeTruthy();
    expect(within(tab('All')).getByText('2')).toBeTruthy();
  });

  it('A FAULT THAT COMES BACK LEAVES THE RESOLVED SHELF BY ITSELF', () => {
    // The whole reason status is computed rather than stored. Without this the
    // default shelf would never show it again and the panel would be lying.
    h.rows = [report('fixed', 'dealt with', T + 10_000)];   // newer than the mark
    render(<ErrorLog />);
    expect(rowTexts(), 'it stayed hidden on the resolved shelf').toEqual(['dealt with']);
    fireEvent.click(tab('Resolved'));
    expect(rowTexts()).toEqual([]);
  });

  it('says which shelf is empty rather than showing a blank panel', () => {
    h.triage = {};   // nothing resolved
    render(<ErrorLog />);
    fireEvent.click(tab('Resolved'));
    expect(screen.getByText(/Nothing has been marked resolved/i)).toBeTruthy();
  });

  it('the header badge counts only what is unresolved', () => {
    // A badge that includes things already fixed is a badge nobody believes
    // after the first week.
    render(<ErrorLog />);
    expect(document.querySelector('.el-count').textContent).toBe('1');
  });
});
