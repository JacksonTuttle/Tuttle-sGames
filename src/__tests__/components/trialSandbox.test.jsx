/**
 * trialSandbox.test.jsx — the admin can play every trial, and playing one
 * cannot move anything.
 *
 * ── THE LINE THIS FILE HOLDS ────────────────────────────────────────────────
 *
 * The sandbox renders the half of the escape that decides a payout. Every
 * other button on the admin panel writes a state on purpose; this one must
 * write NOTHING — no coin, no attempt, no turtle field — because a sandbox
 * wired to any part of the real path would be a way to practise a rescue for
 * free, or a way to reach resolveEscape without ever having been captured.
 *
 * So the important case here is not "it opens a minigame". It is that the
 * whole of firebase/firestore stays untouched while one is played to a
 * verdict, asserted against every write function the app uses rather than
 * against the one that seemed likely.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';

const writes = vi.hoisted(() => ({ calls: [] }));

/**
 * EVERY WRITE, NOT THE LIKELY ONE. A mock that only watched updateDoc would
 * pass a sandbox that called setDoc, and the point of this file is that none
 * of them are reachable from here.
 */
vi.mock('firebase/firestore', () => {
  const note = (name) => (...args) => { writes.calls.push([name, ...args.slice(0, 1)]); };
  return {
    doc: () => ({}), collection: () => ({}),
    updateDoc: note('updateDoc'), setDoc: note('setDoc'), addDoc: note('addDoc'),
    deleteDoc: note('deleteDoc'), writeBatch: () => {
      writes.calls.push(['writeBatch']);
      return { update: note('batch.update'), set: note('batch.set'), commit: note('batch.commit') };
    },
    increment: (n) => n, serverTimestamp: () => new Date(), arrayUnion: (...v) => v,
    getDoc: async () => ({ exists: () => false }), getDocs: async () => ({ docs: [] }),
    onSnapshot: () => () => {}, query: () => ({}), where: () => ({}), limit: () => ({}),
    orderBy: () => ({}),
  };
});
vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'admin' } } }));

const { default: TrialSandbox } = await import('../../pages/games/turtle/tycoon/TrialSandbox');
const { TRIALS } = await import('../../utils/turtle/escapeTrials');

beforeEach(() => { writes.calls.length = 0; });

/** Whatever this trial offers to tap: a button, or a cell in its grid. */
const something = () =>
  document.querySelector('.tt-sandbox .tt-escape-tap')
  || document.querySelector('.tt-sandbox .tt-trial-cell')
  || document.querySelector('.tt-sandbox .tt-trial-answer');

describe('the admin trial sandbox', () => {
  it('OFFERS EVERY TRIAL, so none of them is the one nobody ever checks', () => {
    // Twelve buttons for twelve trials. A sandbox that listed eleven would
    // leave exactly the untested one untested.
    render(<TrialSandbox />);
    for (const t of TRIALS) {
      expect(screen.getByText(t.name), `${t.id} is not offered`).toBeTruthy();
    }
  });

  it('OPENS ONE AND PLAYS IT TO A VERDICT', async () => {
    render(<TrialSandbox />);
    fireEvent.click(screen.getByText('Odd one out'));
    expect(document.querySelector('.tt-sandbox'), 'nothing opened').toBeTruthy();

    // Tap a cell — right or wrong, a verdict is a verdict.
    await act(async () => { fireEvent.pointerDown(something()); });
    expect(document.querySelector('.tt-sandbox-verdict'), 'no verdict was shown').toBeTruthy();
  });

  it('WRITES NOTHING — not a coin, not an attempt, not a field', async () => {
    /**
     * The whole reason this file exists. Played to a verdict, with every
     * Firestore write in the SDK watched.
     */
    render(<TrialSandbox />);
    fireEvent.click(screen.getByText('Odd one out'));
    await act(async () => { fireEvent.pointerDown(something()); });
    fireEvent.click(screen.getByText('Again'));
    await act(async () => { fireEvent.pointerDown(something()); });

    expect(writes.calls, `the sandbox wrote: ${JSON.stringify(writes.calls)}`).toEqual([]);
  });

  it('KEEPS A TALLY, which is the reason to play one twenty times', () => {
    // "Is this trial too hard" is a question about a rate, and counting in
    // your head is how a rate becomes "felt about right".
    render(<TrialSandbox />);
    fireEvent.click(screen.getByText('Odd one out'));
    expect(document.querySelector('.tt-sandbox-tally').textContent).toMatch(/0 hit \/ 0 missed/);
  });

  it('DEALS A FRESH PUZZLE ON "AGAIN", not the finished one again', async () => {
    /**
     * Every trial lays its puzzle out once and holds it, and REFUSES a second
     * answer — so a replay that did not remount would be a board already
     * spent, silently swallowing every tap after the first.
     *
     * Asserted on the TALLY rather than on the markup, and that is the whole
     * lesson of this case: the first version checked that no cell carried the
     * "gone" class, which Odd one out never uses, so it passed with the
     * remount key deliberately removed. A second verdict can only arrive from
     * a component that was genuinely dealt again.
     */
    render(<TrialSandbox />);
    fireEvent.click(screen.getByText('Odd one out'));
    await act(async () => { fireEvent.pointerDown(something()); });
    const afterOne = document.querySelector('.tt-sandbox-tally').textContent;
    expect(afterOne, 'the first answer was not counted').toMatch(/1 hit|1 missed/);

    fireEvent.click(screen.getByText('Again'));
    await act(async () => { fireEvent.pointerDown(something()); });
    const counted = document.querySelector('.tt-sandbox-tally').textContent
      .match(/(\d+) hit \/ (\d+) missed/).slice(1).reduce((a, b) => Number(a) + Number(b), 0);
    expect(counted, 'the replay was the spent board, which swallowed the tap').toBe(2);
  });

  it('CLOSES, and leaves nothing of the trial behind', async () => {
    render(<TrialSandbox />);
    fireEvent.click(screen.getByText('Odd one out'));
    expect(document.querySelector('.tt-sandbox')).toBeTruthy();
    fireEvent.click(screen.getByText('Close'));
    expect(document.querySelector('.tt-sandbox'), 'the sandbox stayed open').toBeNull();
  });

  it('CHANGES THE BAND, and the band reaches the trial', async () => {
    // The dial is the only way to see a trial at the difficulty a grand road
    // would deal it. If it did not reach the trial it would be a decoration
    // on the one screen built to judge difficulty.
    render(<TrialSandbox />);
    fireEvent.click(screen.getByText('Band 1'));
    fireEvent.click(screen.getByText('Odd one out'));
    const easy = document.querySelectorAll('.tt-sandbox .tt-trial-cell').length;

    fireEvent.click(screen.getByText('Band 5'));
    const hard = document.querySelectorAll('.tt-sandbox .tt-trial-cell').length;
    expect(hard, 'band 5 dealt the same board as band 1').toBeGreaterThan(easy);
  });
});
