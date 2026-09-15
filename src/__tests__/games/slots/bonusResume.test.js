/**
 * bonusResume.test.js — the snapshot is one account's, on one device.
 *
 * Reviewed after it shipped: a single shared key let a second account on the
 * same phone overwrite the first's unfinished round the moment it opened a
 * bonus. One key per account now, and another account's snapshot is neither
 * read nor disturbed.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { saveBonus, loadBonus, clearBonus, sessionSnapshot } from '../../../pages/games/slots/utils/bonusResume';

const SESSION = { bet: 5, owed: 0, stake: 90, staked: true, accrued: 40, jackpotWon: 0, carried: 0, played: 3, total: 10, lastSpin: { win: 4, base: 2 }, resume: () => {} };

beforeEach(() => localStorage.clear());

describe('one snapshot per account', () => {
  it('DOES NOT LET A SECOND ACCOUNT ON THE PHONE DESTROY THE FIRST\'S ROUND', () => {
    saveBonus('a', { kind: 'freeSpins', session: sessionSnapshot(SESSION), pending: null });
    saveBonus('b', { kind: 'freeSpins', session: sessionSnapshot({ ...SESSION, played: 9 }), pending: null });
    expect(loadBonus('a')?.session.played, "a's round was overwritten by b's").toBe(3);
    expect(loadBonus('b')?.session.played).toBe(9);
    clearBonus('b');
    expect(loadBonus('b')).toBeNull();
    expect(loadBonus('a')?.session.played, "clearing b's took a's with it").toBe(3);
  });

  it('never hands one account another\'s snapshot', () => {
    saveBonus('a', { kind: 'freeSpins', session: sessionSnapshot(SESSION), pending: null });
    expect(loadBonus('b')).toBeNull();
    expect(loadBonus(null)).toBeNull();
  });

  it('keeps only the fields a mount can rebuild from', () => {
    const snap = sessionSnapshot(SESSION);
    expect(snap).not.toHaveProperty('resume');
    expect(snap).not.toHaveProperty('lastSpin');
    expect(snap.played).toBe(3);
  });

  it('abandons a snapshot older than a week rather than resuming it', () => {
    saveBonus('a', { kind: 'freeSpins', session: sessionSnapshot(SESSION), pending: null });
    const raw = JSON.parse(localStorage.getItem('slotsBonusResume:a'));
    localStorage.setItem('slotsBonusResume:a', JSON.stringify({ ...raw, savedAt: Date.now() - 8 * 24 * 3600 * 1000 }));
    expect(loadBonus('a')).toBeNull();
    expect(localStorage.getItem('slotsBonusResume:a'), 'a stale snapshot was left to be found again').toBeNull();
  });
});
