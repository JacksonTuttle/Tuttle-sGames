/**
 * wordHuntPlayAgain.test.js — one ready-up per round.
 *
 * "When playing word hunt with friends, at the end of a round, to play another
 * round, you basically have to ready up twice."
 *
 * Play again waited for everybody to press I'm ready on the reveal, then sent
 * the room to the lobby with `ready` cleared — where the same people pressed
 * the same button again and the host pressed a second Start. nextRound now
 * deals the round from the reveal (pinned in wordHuntRoomStore.test.js). This
 * file pins the two things that had to change on the screen for that to work,
 * because each one failed silently when it was missing.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import { entriesForRound } from '../../../pages/games/wordHunt/utils/wordHuntRoom';

const screen = fs.readFileSync('src/pages/games/wordHunt/WordHuntFriendsGame.jsx', 'utf8');
const code = screen
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n').filter(l => !l.trim().startsWith('//')).join('\n');

describe('only this round\'s entries are read', () => {
  const rows = [
    { uid: 'ann', round: 2, done: true, words: ['OLD'] },
    { uid: 'bo', round: 3, done: true, words: ['NEW'] },
    { uid: 'cy', round: 3, done: false, words: [] },
  ];

  it('DROPS LAST ROUND\'S DOCUMENTS', () => {
    // Play again clears them after the phase moves, so for a moment the
    // barrier is up and they still exist. Read unfiltered, Ann's old `done`
    // would count as a submission and open the reveal on a round she has not
    // started.
    expect(entriesForRound(rows, 3).map(e => e.uid)).toEqual(['bo', 'cy']);
  });

  it('keeps a round-less entry only for a round-less room', () => {
    expect(entriesForRound([{ uid: 'x' }], undefined)).toHaveLength(1);
    expect(entriesForRound([{ uid: 'x' }], 2)).toHaveLength(0);
    expect(entriesForRound([{ uid: 'x', round: 2 }], undefined)).toHaveLength(0);
  });

  it('drops the nothing entries the reveal already dropped', () => {
    expect(entriesForRound([null, {}, { uid: 'a', round: 1 }], 1)).toHaveLength(1);
    expect(entriesForRound(undefined, 1)).toEqual([]);
  });

  it('is what the screen hands to the reveal, the table and the host\'s gate', () => {
    // One derived list, three consumers. A consumer reading raw `entries` is
    // the stale-submission bug on that one path.
    // The reveal now narrows the round's entries to the ones the host named
    // (revealEntries) - still roundEntries underneath, never raw `entries`.
    expect(code).toMatch(/buildReveal\(revealEntries\(roundEntries,/);
    expect(code).toMatch(/standings\(roundEntries\)/);
    expect(code).toMatch(/readyToReveal\(\{ players, entries: roundEntries/);
    expect(code).toMatch(/const done = new Set\(roundEntries\.filter/);
    expect(code, 'something still reads the unfiltered entries')
      .not.toMatch(/buildReveal\(entries\)|standings\(entries\)|entries\.filter\(e => e\.done\)/);
  });
});

describe('the go signal is re-armed without a lobby', () => {
  it('RESETS goSeenRef ON loading, not only on lobby', () => {
    // With only the lobby re-arming it, a round dealt from the reveal reached
    // 'playing' with the flag still set from the previous round: no countdown,
    // no clock, and the round never started on anybody's phone.
    expect(code).toMatch(/if \(room\?\.phase === 'lobby' \|\| room\?\.phase === 'loading'\) goSeenRef\.current = false;/);
  });
});

describe('Play again is still the gated button', () => {
  it('waits for everyone, and then deals rather than opening a lobby', () => {
    expect(screen).toMatch(/disabled=\{!everyoneReady\}[\s\S]{0,300}nextRound\(code, room\.round\)/);
    const store = fs.readFileSync('src/pages/games/wordHunt/utils/wordHuntRoomStore.js', 'utf8');
    const fn = store.slice(store.indexOf('export async function nextRound'));
    expect(fn.slice(0, 900), 'Play again routes through the lobby again — everyone readies up twice')
      .toMatch(/phase: 'loading'/);
    expect(fn.slice(0, 900)).not.toMatch(/phase: 'lobby'/);
  });
});
