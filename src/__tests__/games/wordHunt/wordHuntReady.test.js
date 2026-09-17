/**
 * wordHuntReady.test.js — the ready gate, and seeing your own round.
 *
 * Both come from the same report. "Only the host got to see all of the words
 * that they got" had two causes at once:
 *
 *   1. The host alone decided when the next round began, and starting one wipes
 *      the entries — so the host, who had watched the reveal before deciding to
 *      tap, ended it for everybody else mid-sentence.
 *   2. Nothing ever listed a player's WHOLE round. The reveal shows shared words
 *      attributed to the group and then each player's unique ones, so a word two
 *      people found is listed under neither, and the final table had a score.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import { allReady, standings } from
  '../../../pages/games/wordHunt/utils/wordHuntRoom';

// The screen and the Final table it renders, which moved to its own file
// when the screen crossed the file-size ceiling: the chip and its caption
// live there now, and the ready pills are on both.
const screen = fs.readFileSync('src/pages/games/wordHunt/WordHuntFriendsGame.jsx', 'utf8')
  + fs.readFileSync('src/pages/games/wordHunt/components/FinalTable.jsx', 'utf8');

/**
 * The same file with its comments taken out.
 *
 * Needed because this repo's comments quote the behaviour they replaced — the
 * note beside the ready gate says in so many words that it "shipped as 'Start
 * anyway'". A check for that phrase matched the explanation of the fix and
 * failed on the fixed code, which is a test reading prose rather than code.
 */
const code = screen
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n').filter(l => !l.trim().startsWith('//')).join('\n');

const PLAYERS = [{ uid: 'ann' }, { uid: 'bo' }, { uid: 'cy' }];

describe('the ready gate', () => {
  it('is not satisfied until everybody has pressed it', () => {
    expect(allReady(PLAYERS, { ann: true, bo: true })).toBe(false);
  });

  it('is satisfied when they all have', () => {
    expect(allReady(PLAYERS, { ann: true, bo: true, cy: true })).toBe(true);
  });

  it('treats a missing map as nobody ready, not everybody', () => {
    /**
     * A room opened before this feature existed has no `ready` key at all, and
     * the dangerous reading is the optimistic one: it would start a round under
     * five people who never pressed anything, which is the exact bug the gate
     * is here to prevent.
     */
    expect(allReady(PLAYERS, undefined)).toBe(false);
    expect(allReady(PLAYERS, {})).toBe(false);
  });

  it('is not satisfied by an empty room', () => {
    // Otherwise `every` on an empty list is vacuously true and a room with
    // nobody in it reads as ready to start.
    expect(allReady([], { ann: true })).toBe(false);
  });

  it('ignores a departed player who is still in the ready map', () => {
    // leaveRoom deletes their key, but a snapshot can arrive with the player
    // already gone from `players` and the key not yet removed.
    expect(allReady([{ uid: 'ann' }], { ann: true, gone: false })).toBe(true);
  });

  it('counts only a literal true, not anything truthy', () => {
    // The field is written by setReady as a boolean. A string or a timestamp
    // arriving here means something else wrote it, and guessing is worse than
    // waiting.
    expect(allReady([{ uid: 'ann' }], { ann: 'yes' })).toBe(false);
    expect(allReady([{ uid: 'ann' }], { ann: 1 })).toBe(false);
  });
});

describe('the final table', () => {
  const ENTRIES = [
    { uid: 'ann', name: 'Ann', words: ['RATES', 'SLATE', 'ATE'] },
    { uid: 'bo', name: 'Bo', words: ['ate', 'RATES'] },
    { uid: 'cy', name: 'Cy', words: [] },
  ];

  it('carries every word a player found, not only their unique ones', () => {
    /**
     * The point of the whole change. RATES and ATE were found by more than one
     * player, so they appear in the reveal's SHARED phase and never under any
     * individual — before this, Bo could finish a round having seen no list of
     * what Bo found.
     */
    const bo = standings(ENTRIES).find(r => r.uid === 'bo');
    expect(bo.list.map(w => w.word).sort()).toEqual(['ATE', 'RATES']);
  });

  it('lists the longest words first, the way daily Word Hunt does', () => {
    const ann = standings(ENTRIES).find(r => r.uid === 'ann');
    expect(ann.list.map(w => w.word)).toEqual(['RATES', 'SLATE', 'ATE']);
  });

  it('scores each word in the list, so the row adds up to the total', () => {
    const ann = standings(ENTRIES).find(r => r.uid === 'ann');
    const summed = ann.list.reduce((s, w) => s + w.points, 0);
    expect(summed, 'the expandable list disagrees with the score beside it')
      .toBe(ann.score);
  });

  it('normalises case, so one player\'s lowercase is the same word', () => {
    const bo = standings(ENTRIES).find(r => r.uid === 'bo');
    expect(bo.list.map(w => w.word)).toContain('ATE');
  });

  it('gives a player who found nothing an empty list rather than no list', () => {
    // The row still opens; it says so. `undefined` here would throw on .length
    // in the row that renders it.
    const cy = standings(ENTRIES).find(r => r.uid === 'cy');
    expect(cy.list).toEqual([]);
  });

  it('still reports the count separately, which the row prints', () => {
    const ann = standings(ENTRIES).find(r => r.uid === 'ann');
    expect(ann.words).toBe(3);
    expect(ann.list).toHaveLength(3);
  });
});

describe('the gate is hard', () => {
  /**
   * This shipped as "Start anyway", on the argument that a gate which cannot be
   * overridden is a room held hostage by whoever put their phone down. The
   * owner asked for the opposite — "make it so that the host can't start the
   * game until everyone ready up" — and it is their call: a family in one room
   * can ask the person who is not ready.
   *
   * Source-level because the alternative is mounting a screen that wants
   * Firebase, a dictionary and a live room. What is being guarded is a
   * `disabled` prop, and a `disabled` prop is legible in the source.
   */
  it('will not let the host start a round with somebody not ready', () => {
    expect(screen, 'the lobby Start button is not gated on everyone being ready')
      .toContain("disabled={players.length < 2 || room.phase === 'loading' || !everyoneReady}");
  });

  it('will not let the host start the NEXT round either', () => {
    // Play again wipes the entries and ends everybody's reveal, so it is the
    // button the gate was really for.
    expect(screen, 'Play again can still be pressed while people are reading')
      .toMatch(/disabled=\{!everyoneReady\}[\s\S]{0,200}nextRound/);
  });

  it('offers no override anywhere', () => {
    expect(code, 'the "start anyway" escape hatch is back').not.toMatch(/anyway/i);
  });

  it('still lets anybody leave, which is the way out of a stuck room', () => {
    // The gate has no timer, so a player who never readies would hold the room
    // forever if leaving did not drop them from the count. leaveRoom deletes
    // both their player entry and their ready key.
    const store = fs.readFileSync(
      'src/pages/games/wordHunt/utils/wordHuntRoomStore.js', 'utf8');
    expect(store, 'a departed player still holds the ready gate shut')
      .toContain('[`ready.${uid}`]: deleteField()');
    expect(screen).toContain('leaveRoom(code, myUid, isHost)');
  });
});

describe('the room makes the noises the solo board makes', () => {
  it('ticks the 3-2-1', () => {
    expect(screen, 'the countdown is silent').toContain('playCountdownTick(n <= 1)');
  });

  it('ticks the last ten seconds, once per second and not once per poll', () => {
    expect(screen).toContain('playCountdownTick(left <= 3)');
    expect(screen, 'the tick is not gated on the second changing, so it fires 4x a second')
      .toContain('left !== lastTick');
  });

  it('plays the round-end sound when time runs out', () => {
    expect(screen).toContain('playRoundEndSound()');
  });

  it('dings a found word', () => {
    expect(screen).toContain('playBJWinSound()');
  });
});

describe('purple marks the words nobody else found', () => {
  /**
   * The daily leaderboard already paints a word only you found in purple
   * (.wh-found-only). Asked for the same thing in the room's expandable rows —
   * and it is the more interesting half of a list, because a long word four
   * people also found is worth less bragging about than a short one only you
   * saw.
   *
   * Uniqueness is a fact about the WHOLE ROOM, so these cases all check one
   * player's list against what the others had.
   */
  const FIELD = [
    { uid: 'ann', name: 'Ann', words: ['RATES', 'SLATE', 'ATE'] },
    { uid: 'bo', name: 'Bo', words: ['RATES', 'TALES'] },
  ];
  const listOf = (uid) => standings(FIELD).find(r => r.uid === uid).list;
  const wordOf = (uid, w) => listOf(uid).find(x => x.word === w);

  it('marks a word only one player found', () => {
    expect(wordOf('ann', 'SLATE').unique).toBe(true);
    expect(wordOf('bo', 'TALES').unique).toBe(true);
  });

  it('does NOT mark a word two players found', () => {
    // The case that makes the mark mean anything. RATES is on both lists.
    expect(wordOf('ann', 'RATES').unique).toBe(false);
    expect(wordOf('bo', 'RATES').unique).toBe(false);
  });

  it('marks every word when a player is alone in the room', () => {
    const solo = standings([{ uid: 'ann', words: ['RATES', 'ATE'] }]);
    expect(solo[0].list.every(w => w.unique)).toBe(true);
  });

  it('counts a word as shared however the two players cased it', () => {
    // cleanWords upper-cases before grouping; if uniqueness were computed on
    // the raw strings, 'rates' and 'RATES' would both be marked unique and the
    // purple would be a lie on both screens at once.
    const mixed = standings([
      { uid: 'ann', words: ['rates'] },
      { uid: 'bo', words: ['RATES'] },
    ]);
    expect(mixed.find(r => r.uid === 'ann').list[0].unique).toBe(false);
  });

  it('paints the chip and explains the colour once', () => {
    expect(screen, 'the dropdown does not use the leaderboard\'s purple chip')
      .toContain("w.unique ? ' wh-found-only' : ''");
    expect(screen, 'purple is used with nothing saying what it means')
      .toContain('nobody else found —');
  });
});
