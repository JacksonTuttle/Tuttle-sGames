/**
 * wordHuntRoom.test.js — the friends-room rules, and the order of the reveal.
 *
 * The reveal is the reason the mode exists, and its ORDER is the whole of it:
 * shared words first with everyone who found them shown together, then each
 * player's unique words, then the winner. That is a sequence, which means it
 * can be asserted exactly rather than eyeballed, which is why it is a pure
 * function returning a list of steps instead of a component full of timeouts.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import {
  buildReveal, standings, scoreEntry, cleanWords, wordFinders,
  readyToReveal, SUBMIT_GRACE_MS, MAX_ROOM_PLAYERS, tallyWins, winsFor,
  revealEntries, revealReady, revealIndex,
  revealHold, revealMissing, REVEAL_HOLD_MS, friendsRoundWin,
  roundWinners, lateRevealUids,
} from '../../../pages/games/wordHunt/utils/wordHuntRoom';
import { scoreForWord } from '../../../pages/games/wordHunt/utils/gameLogic';

/** Four players. RATES is found by three of them, STARE by two. */
const FIELD = [
  { uid: 'ann', name: 'Ann', words: ['RATES', 'STARE', 'ARTS', 'SEA'] },
  { uid: 'bob', name: 'Bob', words: ['RATES', 'STARE', 'TEARS'] },
  { uid: 'cat', name: 'Cat', words: ['RATES', 'EAT'] },
  { uid: 'dan', name: 'Dan', words: ['ASTER'] },
];

const kinds = (steps) => steps.map(s => s.kind);

describe('cleaning what a client submits', () => {
  it('upper-cases and de-duplicates', () => {
    // Two players who found the same word must land in the SAME bucket
    // however their client cased it, or the reveal shows one word twice and
    // calls both of them unique.
    expect(cleanWords([' rates ', 'RATES', 'Rates']).sort()).toEqual(['RATES']);
    expect(cleanWords(['a', '', null, undefined, '  '])).toEqual(['A']);
    expect(cleanWords(null)).toEqual([]);
  });

  it('scores from the words, not from a submitted total', () => {
    // The score beside somebody's name during the reveal has to be derived
    // from the words being shown beside their name — otherwise the two can
    // disagree on screen with no way to tell which is wrong.
    const e = { uid: 'x', words: ['SEA', 'RATES'], score: 999999 };
    expect(scoreEntry(e)).toBe(scoreForWord('SEA') + scoreForWord('RATES'));
    // And a duplicate does not pay twice.
    expect(scoreEntry({ uid: 'x', words: ['SEA', 'sea'] })).toBe(scoreForWord('SEA'));
  });
});

describe('who found what', () => {
  it('groups a word by every player who found it', () => {
    const f = wordFinders(FIELD);
    expect(f.get('RATES')).toEqual(['ann', 'bob', 'cat']);
    expect(f.get('STARE')).toEqual(['ann', 'bob']);
    expect(f.get('ASTER')).toEqual(['dan']);
  });
});

describe('the reveal', () => {
  it('plays EVERY shared word before ANY unique word', () => {
    // The ordering rule the whole thing rests on. A unique word is only
    // interesting once you know nobody else has it, and the player only knows
    // that after the shared list has run out.
    const steps = buildReveal(FIELD);
    const k = kinds(steps);
    const lastShared = k.lastIndexOf('shared');
    const firstPlayer = k.indexOf('player');
    expect(lastShared).toBeGreaterThan(-1);
    expect(firstPlayer, 'a unique-word step came before the shared words ended')
      .toBeGreaterThan(lastShared);
  });

  it('shows all of a shared word\'s finders together, in one step', () => {
    const shared = buildReveal(FIELD).filter(s => s.kind === 'shared');
    const rates = shared.find(s => s.word === 'RATES');
    expect(rates.finders, 'the three who found RATES are not shown together')
      .toEqual(['ann', 'bob', 'cat']);
    // ...and a word only one person found is NOT in the shared phase.
    expect(shared.map(s => s.word)).not.toContain('ASTER');
    expect(shared.map(s => s.word).sort()).toEqual(['RATES', 'STARE']);
  });

  it('builds: shared words go SHORTEST first, a player\'s own go LONGEST first', () => {
    /**
     * Two opposite orders on purpose. The shared list is the warm-up, so it
     * builds — opening on the best word in the room and descending is a reveal
     * that gets duller as it runs. A player's own list is a short burst, so the
     * biggest word leads.
     */
    const steps = buildReveal([
      { uid: 'a', words: ['CAT', 'RATES', 'TEA'] },
      { uid: 'b', words: ['CAT', 'RATES', 'TEA'] },
      { uid: 'c', words: ['ASTER', 'ARTS', 'EAT'] },
    ]);
    const sharedWords = steps.filter(s => s.kind === 'shared').map(s => s.word);
    expect(sharedWords.map(w => w.length), 'shared words are not shortest-first')
      .toEqual([...sharedWords.map(w => w.length)].sort((x, y) => x - y));

    const c = steps.find(s => s.kind === 'player' && s.uid === 'c');
    expect(c.words.map(w => w.word), 'a player\'s unique words are not longest-first')
      .toEqual(['ASTER', 'ARTS', 'EAT']);
  });

  it('reveals players in ASCENDING score, so the winner lands last', () => {
    // A countdown that ends on its weakest note is not a countdown. The
    // biggest haul should sit immediately before the winner card.
    const steps = buildReveal(FIELD);
    const players = steps.filter(s => s.kind === 'player');
    const scores = players.map(p => scoreEntry(FIELD.find(e => e.uid === p.uid)));
    expect(scores, 'players are not revealed weakest-first')
      .toEqual([...scores].sort((a, b) => a - b));
    expect(kinds(steps).at(-1)).toBe('winner');
    const winner = steps.at(-1);
    expect(players.at(-1).uid, 'the last player revealed is not the winner')
      .toBe(winner.uid);
  });

  it('GIVES A STEP TO A PLAYER WITH NO UNIQUE WORDS', () => {
    // Skipping them would drop somebody out of the reveal for the crime of
    // finding only what everyone else found, and the first thing they would
    // think is that the game lost their round.
    const steps = buildReveal([
      { uid: 'a', words: ['CAT', 'RATES'] },
      { uid: 'b', words: ['CAT'] },          // every word shared
    ]);
    const b = steps.find(s => s.kind === 'player' && s.uid === 'b');
    expect(b, 'the player with no unique words was left out entirely').toBeTruthy();
    expect(b.words).toEqual([]);
    expect(b.points).toBe(0);
  });

  it('is IDENTICAL on every phone, because everyone builds it themselves', () => {
    /**
     * Each player runs this on their own device from the same entries. If the
     * order depended on the arrival order of the entries, people would cheer
     * at different moments — so ties fall back to the word and the uid, and
     * shuffling the input must not change a thing.
     */
    const a = buildReveal(FIELD);
    const b = buildReveal([...FIELD].reverse());
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });

  it('names the winner, and reports a tie as a tie', () => {
    const clear = buildReveal(FIELD).at(-1);
    expect(clear.uid).toBe('bob');          // RATES + STARE + TEARS
    expect(clear.tied).toEqual(['bob']);

    const drawn = buildReveal([
      { uid: 'a', words: ['RATES'] },
      { uid: 'b', words: ['STARE'] },       // same length, same points
    ]).at(-1);
    expect(drawn.tied, 'a draw was reported as a win').toEqual(['a', 'b']);
    expect(drawn.score).toBe(scoreForWord('RATES'));
  });

  it('survives a room where nobody found anything', () => {
    const steps = buildReveal([{ uid: 'a', words: [] }, { uid: 'b', words: [] }]);
    expect(steps.filter(s => s.kind === 'shared')).toHaveLength(0);
    expect(steps.filter(s => s.kind === 'player')).toHaveLength(2);
    expect(steps.at(-1).score).toBe(0);
  });
});

describe('standings', () => {
  it('ranks highest first and counts words', () => {
    const table = standings(FIELD);
    expect(table.map(r => r.uid)).toEqual(['bob', 'ann', 'cat', 'dan']);
    expect(table[0].score).toBeGreaterThan(table[1].score);
    expect(table.find(r => r.uid === 'ann').words).toBe(4);
  });
});

describe('when the room is ready to reveal', () => {
  const players = [{ uid: 'a' }, { uid: 'b' }];

  it('goes as soon as everybody has submitted', () => {
    expect(readyToReveal({
      players,
      entries: [{ uid: 'a', done: true }, { uid: 'b', done: true }],
      endedAt: 1000, now: 1001,
    })).toBe(true);
  });

  it('WAITS for a straggler, but not forever', () => {
    /**
     * A phone that locks, loses signal or takes a call mid-round would
     * otherwise hold five other people on a spinner with no way out. The round
     * is over either way; the only question is how long to wait before saying
     * so.
     */
    const waiting = { players, entries: [{ uid: 'a', done: true }], endedAt: 1000 };
    expect(readyToReveal({ ...waiting, now: 1000 + SUBMIT_GRACE_MS - 1 })).toBe(false);
    expect(readyToReveal({ ...waiting, now: 1000 + SUBMIT_GRACE_MS })).toBe(true);
  });

  it('does not reveal before the round has even ended', () => {
    expect(readyToReveal({
      players, entries: [{ uid: 'a', done: true }], endedAt: null, now: 9e9,
    })).toBe(false);
  });
});

describe('the room cap', () => {
  it('IS TEN, and the lobby copy reads it rather than restating it', () => {
    // Raised from six when a room filled up. The number is pinned here because
    // it is the one the invite machinery hands to joinRoom as maxHumanPlayers,
    // so a change to it is a change to who can get in.
    expect(MAX_ROOM_PLAYERS).toBe(10);
    // And the two places that TELL a player the cap read the constant rather
    // than printing a number of their own. A hard-typed count in copy is how
    // this app once told players to go to a tab that no longer existed — and
    // here it would be an invite screen promising a room size the join path
    // does not actually allow.
    // BOTH SCREENS, because the entry screen is its own file now: the room
    // size is promised there ("up to N of you") and counted in the lobby
    // ("N of M in"), and this used to read only the file that happened to
    // hold both. Reading one of two is how a check like this quietly stops
    // covering the half that moved.
    const src = [
      'src/pages/games/wordHunt/WordHuntFriendsGame.jsx',
      'src/pages/games/wordHunt/components/FriendsEntry.jsx',
    ].map(f => fs.readFileSync(f, 'utf8')).join('\n');
    const printed = src.match(/\{MAX_ROOM_PLAYERS\}/g) || [];
    expect(printed.length, 'the screen stopped reading the cap from the constant')
      .toBeGreaterThanOrEqual(2);
  });
});

describe('one reveal on every phone', () => {
  // "On some people's screens it will show them the words and other times it
  // will just skip to the end and then go back through the words." The step
  // is the room's now, and the list is built from the entries the host named.

  it('builds the list from the entries the host named, and from all of them for an old room', () => {
    const entries = [{ uid: 'a' }, { uid: 'b' }, { uid: 'late' }];
    expect(revealEntries(entries, ['a', 'b']).map(e => e.uid)).toEqual(['a', 'b']);
    expect(revealEntries(entries, undefined).map(e => e.uid)).toEqual(['a', 'b', 'late']);
  });

  it('IS NOT READY UNTIL EVERY NAMED ENTRY HAS ARRIVED — a short list is a different list', () => {
    expect(revealReady({ revealUids: ['a', 'b'], entries: [{ uid: 'a' }] })).toBe(false);
    expect(revealReady({ revealUids: ['a', 'b'], entries: [{ uid: 'a' }, { uid: 'b' }] })).toBe(true);
    expect(revealReady({ revealUids: [], entries: [] })).toBe(true);
  });

  it('shows the room\'s step, clamped to the list this phone has', () => {
    expect(revealIndex({ revealStep: 3, stepsLength: 10 })).toBe(3);
    expect(revealIndex({ revealStep: 30, stepsLength: 10 }), 'ran off the end').toBe(9);
    expect(revealIndex({ revealStep: undefined, stepsLength: 10 }), 'an old room with no step').toBe(0);
    expect(revealIndex({ revealStep: 3, stepsLength: 0 })).toBe(0);
  });
});

/**
 * ── THE REVEAL WAITS FOR EVERYONE TO ARRIVE ─────────────────────────────────
 *
 * "It just won't show the words at times and will skip right to the end."
 * The host's step timer started when the host's own screen reached the
 * reveal; a phone a few seconds behind found the room on its last step. The
 * hold is the fix, and its three edges are pinned here: who is waited for,
 * how long, and that a leaver is not.
 */
describe('revealHold', () => {
  const players = [{ uid: 'host' }, { uid: 'pal' }, { uid: 'gone' }];
  const loaded = { host: true, pal: true };          // 'gone' left mid-round: key deleted
  const T = 1_800_000_000_000;

  it('WAITS FOR EVERYONE WHO LOADED THE ROUND, and names them', () => {
    const r = revealHold({ players, loaded, revealSeen: { host: true }, endedAt: T, now: T + 1000 });
    expect(r.missing).toEqual(['pal']);
    expect(r.hold).toBe(REVEAL_HOLD_MS - 1000);
  });

  it('DOES NOT WAIT FOR A PLAYER WHO LEFT MID-ROUND (no loaded key)', () => {
    expect(revealMissing({ players, loaded, revealSeen: { host: true, pal: true } })).toEqual([]);
    expect(revealHold({ players, loaded, revealSeen: { host: true, pal: true }, endedAt: T, now: T }).hold).toBe(0);
  });

  it('GIVES UP AFTER EIGHT SECONDS, so one phone that is never coming cannot hold the room', () => {
    expect(REVEAL_HOLD_MS).toBe(8000);
    expect(revealHold({ players, loaded, revealSeen: {}, endedAt: T, now: T + 7999 }).hold).toBe(1);
    expect(revealHold({ players, loaded, revealSeen: {}, endedAt: T, now: T + 8000 }).hold).toBe(0);
  });

  it('WAITS ON EVERYBODY when a room carries no loaded map at all', () => {
    expect(revealMissing({ players, loaded: undefined, revealSeen: {} })).toEqual(['host', 'pal', 'gone']);
  });

  it('DOES NOT WAIT WITHOUT A CLOCK TO BOUND IT', () => {
    expect(revealHold({ players, loaded, revealSeen: {}, endedAt: null, now: T }).hold).toBe(0);
  });
});

/**
 * ── "BEAT A REAL PERSON" ────────────────────────────────────────────────────
 *
 * "When playing with friends, it doesn't work with the daily challenges."
 * `humanWins` was bumped from the card games and nowhere else, so winning a
 * room counted for nothing. What counts as beating somebody is pinned here,
 * because both edges are arguable and both are decided: a tie is not a win,
 * and a room of one is not versus anybody.
 */
describe('friendsRoundWin', () => {
  const row = (uid, score) => ({ uid, name: uid, score, words: 1, list: [] });

  it('IS A WIN WHEN I AM STRICTLY AHEAD of at least one other player', () => {
    expect(friendsRoundWin([row('me', 900), row('you', 400)], 'me')).toBe(true);
    expect(friendsRoundWin([row('me', 900), row('you', 400), row('third', 100)], 'me')).toBe(true);
  });

  it('IS NOT A WIN FOR A TIE - nobody was beaten', () => {
    expect(friendsRoundWin([row('me', 900), row('you', 900)], 'me')).toBe(false);
  });

  it('IS NOT A WIN FOR SECOND, or for anyone below it', () => {
    expect(friendsRoundWin([row('you', 900), row('me', 400)], 'me')).toBe(false);
    expect(friendsRoundWin([row('you', 900), row('third', 500), row('me', 400)], 'me')).toBe(false);
  });

  it('IS NOT A WIN ALONE - a room of one is not versus anybody', () => {
    expect(friendsRoundWin([row('me', 900)], 'me')).toBe(false);
    expect(friendsRoundWin([], 'me')).toBe(false);
    expect(friendsRoundWin([row('me', 900), row('you', 400)], null)).toBe(false);
  });

  it('survives a missing table', () => {
    expect(friendsRoundWin(undefined, 'me')).toBe(false);
  });
});

describe('roundWinners - the verdict comes from the table', () => {
  const row = (uid, score) => ({ uid, name: uid, score, words: 1, list: [] });

  it('IS THE TOP ROW, which is where the final table gets it too', () => {
    expect(roundWinners([row('you', 2500), row('me', 2000)]))
      .toEqual({ uids: ['you'], score: 2500 });
  });

  it('NAMES EVERYBODY ON THE TOP SCORE, so a tie reads as one', () => {
    expect(roundWinners([row('b', 900), row('a', 900), row('c', 100)]))
      .toEqual({ uids: ['a', 'b'], score: 900 });
  });

  it('answers nothing for an empty round rather than crowning nobody at 0', () => {
    // The card falls back to the step's own figures on this, which is what a
    // phone that has no standings yet should show.
    expect(roundWinners([])).toEqual({ uids: [], score: 0 });
    expect(roundWinners(undefined)).toEqual({ uids: [], score: 0 });
  });
});

describe('lateRevealUids - an entry the reveal was not built from', () => {
  const entry = (uid) => ({ uid, done: true, words: ['STAR'] });

  it('IS THE ONE THE HOST GAVE UP WAITING FOR', () => {
    expect(lateRevealUids([entry('host'), entry('pal')], ['host'])).toEqual(['pal']);
  });

  it('IS NOTHING when every entry is already named', () => {
    expect(lateRevealUids([entry('host'), entry('pal')], ['host', 'pal'])).toEqual([]);
  });

  it('IS NOTHING for a room that names nobody - it counts them all already', () => {
    // revealEntries returns every entry for an empty list, so adopting into it
    // would be a write that changes what the reveal shows to exactly itself.
    expect(lateRevealUids([entry('host'), entry('pal')], [])).toEqual([]);
    expect(lateRevealUids([entry('host')], undefined)).toEqual([]);
  });

  it('SKIPS AN ENTRY STILL BEING WRITTEN, which is not a round anybody finished', () => {
    expect(lateRevealUids([{ uid: 'pal', words: [] }], ['host'])).toEqual([]);
  });
});

/**
 * ── THE SESSION TALLY ──────────────────────────────────────────────────────
 *
 * "A record of how many they have won during that session." A room keeps
 * nothing between rounds — the entries are deleted when the next one starts —
 * so the count has to accumulate on the room document as it goes, and the
 * thing that can go wrong is counting the same round twice.
 */
describe('how many rounds each player has won this session', () => {
  it('ADDS A WIN FOR THE ROUND, and moves the watermark with it', () => {
    const out = tallyWins({ a: 2 }, ['a'], 5, 4);
    expect(out).toEqual({ wins: { a: 3 }, winsThrough: 5 });
  });

  it('STARTS FROM NOTHING on the first round of a session', () => {
    expect(tallyWins(undefined, ['a'], 1, undefined))
      .toEqual({ wins: { a: 1 }, winsThrough: 1 });
  });

  it('COUNTS EVERY TIED WINNER, rather than inventing a tiebreak', () => {
    // The final table already shows a tie as T1/T1 instead of picking one, so
    // deciding a winner here would make the two halves of the screen disagree
    // — which is the bug this mode has already had once.
    expect(tallyWins({ b: 1 }, ['a', 'b'], 2, 1))
      .toEqual({ wins: { a: 1, b: 2 }, winsThrough: 2 });
  });

  it('REFUSES TO COUNT THE SAME ROUND TWICE, which is the whole guard', () => {
    /**
     * The host writes this from a render effect on a live room, so it runs
     * again on every snapshot. Without the watermark a round would be counted
     * once per snapshot and a three-round session would read as thirty.
     *
     * Sabotage: drop the `alreadyCounted >= r` check and this fails.
     */
    expect(tallyWins({ a: 3 }, ['a'], 5, 5), 'the round was counted again')
      .toBeNull();
    expect(tallyWins({ a: 3 }, ['a'], 5, 9), 'an older round was re-counted')
      .toBeNull();
  });

  it('MOVES THE WATERMARK EVEN WHEN NOBODY WON', () => {
    // A round with no entries has no winner. If that left the watermark alone
    // the host would retry it on every snapshot for as long as the reveal is
    // open, which is the same loop the guard above exists to stop.
    expect(tallyWins({ a: 1 }, [], 4, 3))
      .toEqual({ wins: { a: 1 }, winsThrough: 4 });
  });

  it('does not count a round that does not exist', () => {
    expect(tallyWins({}, ['a'], 0, 0)).toBeNull();
    expect(tallyWins({}, ['a'], undefined, 0)).toBeNull();
  });

  it('NEVER MUTATES WHAT IT WAS GIVEN', () => {
    // The previous tally comes straight off the room snapshot, which React is
    // still holding and comparing against.
    const prev = { a: 2 };
    tallyWins(prev, ['a'], 3, 2);
    expect(prev, 'the room snapshot was written through').toEqual({ a: 2 });
  });

  it('reads a missing or odd tally as zero rather than NaN', () => {
    expect(winsFor(undefined, 'a')).toBe(0);
    expect(winsFor({}, 'a')).toBe(0);
    expect(winsFor({ a: 'lots' }, 'a')).toBe(0);
    expect(winsFor({ a: 4 }, 'a')).toBe(4);
  });
});

/**
 * ── "EVERYONE FOUND" WAS NOT ALWAYS TRUE ───────────────────────────────────
 *
 * "Say 3 people are in a lobby and only two people find the word, it still
 * says everyone found, when in reality only those two found it."
 *
 * A word became "shared" the moment more than one person had it, and the
 * screen printed one heading over the lot. In a pair that heading is true; from
 * three up it is false, and it was false on the most-read card of the round
 * with the two faces sitting underneath it as the giveaway.
 *
 * Asked for as: everyone found, then pairings, then unique.
 */
describe('the reveal separates everyone from some of you', () => {
  const entry = (uid, words) => ({ uid, words });
  const kinds = (steps) => steps.map(s => s.kind);
  const sharedOf = (steps) => steps.filter(s => s.kind === 'shared');

  it('DOES NOT CALL TWO OUT OF THREE "EVERYONE"', () => {
    /**
     * The reported round, at its smallest. Sabotage: drop the `everyone` flag
     * and this fails — the word two of the three found is marked as the whole
     * room's.
     */
    const steps = buildReveal([
      entry('a', ['RILE', 'ALONE']),
      entry('b', ['RILE']),
      entry('c', ['TOAST']),
    ]);
    const rile = sharedOf(steps).find(s => s.word === 'RILE');
    expect(rile, 'the shared word vanished').toBeTruthy();
    expect(rile.finders).toEqual(['a', 'b']);
    expect(rile.everyone, 'two of three were called everyone').toBe(false);
  });

  it('DOES CALL THREE OUT OF THREE "EVERYONE"', () => {
    // The other half, or the fix is just "never say everyone".
    const steps = buildReveal([
      entry('a', ['RILE']), entry('b', ['RILE']), entry('c', ['RILE']),
    ]);
    expect(sharedOf(steps)[0].everyone).toBe(true);
  });

  it('STILL SAYS EVERYONE IN A PAIR, which is what it always meant', () => {
    // The old behaviour was right for two players, and most rooms are two.
    const steps = buildReveal([entry('a', ['RILE']), entry('b', ['RILE'])]);
    expect(sharedOf(steps)[0].everyone).toBe(true);
  });

  it('ORDERS IT EVERYONE, THEN PAIRINGS, THEN UNIQUE', () => {
    /**
     * The order that was asked for, and it is the one the reveal already
     * argued for: a word is more interesting the fewer people had it, so the
     * cards should narrow rather than wander.
     */
    const steps = buildReveal([
      entry('a', ['ALL', 'PAIR', 'MINE']),
      entry('b', ['ALL', 'PAIR']),
      entry('c', ['ALL']),
    ]);
    const shared = sharedOf(steps);
    expect(shared.map(s => s.word)).toEqual(['ALL', 'PAIR']);
    expect(shared.map(s => s.everyone)).toEqual([true, false]);
    // And every shared card lands before the first per-player list.
    const firstPlayer = kinds(steps).indexOf('player');
    const lastShared = kinds(steps).lastIndexOf('shared');
    expect(lastShared, 'a shared word came after a unique list')
      .toBeLessThan(firstPlayer);
    expect(kinds(steps).at(-1)).toBe('winner');
  });

  it('KEEPS SHORTEST-FIRST WITHIN EACH GROUP', () => {
    // The existing rule: the shared list is the warm-up and should build.
    // Splitting the group must not scramble it.
    const steps = buildReveal([
      entry('a', ['ALL', 'EVERY', 'PA', 'PAIRED']),
      entry('b', ['ALL', 'EVERY', 'PA', 'PAIRED']),
      entry('c', ['ALL', 'EVERY']),
    ]);
    const shared = sharedOf(steps);
    expect(shared.map(s => s.word)).toEqual(['ALL', 'EVERY', 'PA', 'PAIRED']);
    expect(shared.map(s => s.everyone)).toEqual([true, true, false, false]);
  });

  it('COUNTS ONLY THE PLAYERS THE REVEAL IS BUILT FROM', () => {
    /**
     * The denominator is the entries, not the room's roster. Somebody who left
     * before submitting never had a chance at the word, and counting them
     * would make "everyone" unreachable for the rest of the round — on a
     * screen that would then never say it again however well the round went.
     */
    const steps = buildReveal([entry('a', ['RILE']), entry('b', ['RILE'])]);
    expect(sharedOf(steps)[0].everyone,
      'a player who never submitted was counted against the room').toBe(true);
  });
});

/**
 * ── THE HOST'S WAY OUT, NAMED FOR WHAT IT DOES ─────────────────────────────
 *
 * "At the end of the game how the host can 'Finish up' — it is hard to
 * understand that. Can we make it say 'Close Room' instead?"
 *
 * It calls closeRoom and sends everybody home, and "Finish up" did not say so.
 * At the end of a round the host is choosing between another round and ending
 * the session for the whole room, and one of those two buttons was named after
 * a feeling rather than its effect.
 *
 * Read off the source rather than rendered: the reveal's end state needs a
 * live room, a built step list and a host, and this is a question about one
 * word. The button's behaviour is covered where the room store is.
 */
describe("the host's button at the end of a round", () => {
  it('IS NAMED FOR WHAT IT DOES, which is closing the room', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync('src/pages/games/wordHunt/WordHuntFriendsGame.jsx', 'utf8');
    // The label, and the call it sits on, so this cannot pass on a comment.
    const button = /closeRoom\(code\)[\s\S]{0,600}?<\/button>/.exec(src);
    expect(button, 'no close-the-room button on the reveal').toBeTruthy();
    expect(button[0], 'the host\'s exit is still named after a feeling')
      .toMatch(/>\s*Close Room\s*</);
    // The LABEL, not the file: the comment beside it names the old wording on
    // purpose, which is how every fix in this repo explains itself.
    expect(src, 'the old label is still rendered somewhere').not.toMatch(/>\s*Finish up\s*</);
  });
});
