/**
 * gamePlays.test.js — the admin "most played" ranking, and the one thing that
 * decides whether it is right: which statuses count as playing.
 *
 * ── THE FAILURE MODE THIS FILE IS FOR ───────────────────────────────────────
 *
 * "Can you also make an admin stat where it tells me what is the most
 * frequently played games?"
 *
 * A stat is not like a screen. A screen that breaks is obvious; a ranking that
 * is wrong looks exactly like a ranking that is right, and the owner would act
 * on it — deciding what to build next — without ever finding out. So the ways
 * it can be quietly wrong are what is asserted here:
 *
 *   - counting 'lobby' makes every room game look more popular than it is,
 *     because a lobby is on the way to every single round of them;
 *   - missing 'friends' loses Word Hunt's entire multiplayer mode;
 *   - letting 'wordHunt' and 'dailyWordHunt' rank separately puts the same
 *     game in the table twice, each with half its real total.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
  PLAYING_STATUSES, NON_PLAYING_STATUSES, isPlayingStatus,
  playIdFor, rankGames, canonicalGame, COUNTABLE_GAMES, MAX_PLAYS_PER_DAY,
} from '../../utils/stats/gamePlays';
import { GAME_LABELS } from '../../utils/gameInfo';

describe('which statuses mean somebody is playing', () => {
  it('counts playing and the Word Hunt friends room', () => {
    expect(isPlayingStatus('playing')).toBe(true);
    expect(isPlayingStatus('friends')).toBe(true);
  });

  it('does NOT count a lobby', () => {
    // The one that would skew everything. You pass through a lobby on the way
    // to every round of Golf, Five Crowns, Grand Prix and Word Hunt friends —
    // counting it would roughly double every room game against the solo ones.
    expect(isPlayingStatus('lobby')).toBe(false);
  });

  it('does NOT count watching a blackjack table or browsing the shop', () => {
    expect(isPlayingStatus('watching')).toBe(false);
    expect(isPlayingStatus('shopping')).toBe(false);
  });

  it('does not count an unknown status', () => {
    expect(isPlayingStatus('parachuting')).toBe(false);
    expect(isPlayingStatus(undefined)).toBe(false);
  });

  it('CLASSIFIES EVERY STATUS THE APP ACTUALLY PASSES TO setActiveGame', () => {
    /**
     * The drift guard, and the reason the split is an allowlist plus an
     * explicit denylist rather than "playing, and everything else is not".
     *
     * A new game screen with a new status word would otherwise be silently
     * uncounted — the panel would report that nobody plays it, which is a
     * plausible-looking answer rather than a visible break. Walking the source
     * is the same trick gameLabels.test.js uses to stop a game shipping
     * without a display name, and for the same reason: the registry and the
     * call sites drift apart the moment nothing compares them.
     */
    // Relative 'src', the same root gameLabels.test.js walks — __dirname does
    // not exist in these ESM test modules and lint says so.
    const root = 'src';
    const found = new Set();
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
          walk(full);
        } else if (/\.jsx?$/.test(entry.name)) {
          const src = fs.readFileSync(full, 'utf8');
          /**
           * EVERY quoted word from `status:` to the end of the object, not
           * just the first one.
           *
           * The first version of this scan matched `status:\s*'(\w+)'` and
           * found four statuses when the app uses five. Blackjack writes
           * `status: seatedNow ? 'playing' : 'watching'`, so the regex took
           * 'playing' and walked straight past 'watching' — the scan built to
           * stop a status going unnoticed was itself not noticing one. A
           * ternary is the natural way to write "playing, unless they are just
           * watching", so this is the shape it most needs to survive.
           */
          for (const call of src.matchAll(/setActiveGame\(([\s\S]*?)\)\s*;/g)) {
            const at = call[1].indexOf('status:');
            if (at < 0) continue;
            for (const q of call[1].slice(at).matchAll(/'([a-zA-Z]+)'/g)) found.add(q[1]);
          }
        }
      }
    };
    walk(root);

    // Five today: playing, friends, lobby, watching, shopping. Asserting the
    // count catches a scan that has silently stopped matching — which is how
    // the ternary above was found in the first place.
    expect([...found].sort(), 'the scan is no longer seeing what the app does')
      .toEqual(['friends', 'lobby', 'playing', 'shopping', 'watching']);
    const known = new Set([...PLAYING_STATUSES, ...NON_PLAYING_STATUSES]);
    const unclassified = [...found].filter(s => !known.has(s));
    expect(unclassified,
      'a status reaches setActiveGame that gamePlays.js has never heard of, so '
      + 'those visits are silently missing from the admin ranking')
      .toEqual([]);
  });

  it('keeps the two lists from disagreeing with each other', () => {
    for (const s of PLAYING_STATUSES) expect(NON_PLAYING_STATUSES).not.toContain(s);
  });
});

describe('the document id', () => {
  it('names the player, the day and the game', () => {
    expect(playIdFor('abc123', '2026-09-01', 'blackjack'))
      .toBe('abc123_2026-09-01_blackjack');
  });

  it('stays unambiguous — no game key contains the separator', () => {
    // The id is what the Firestore rule checks the row's own fields against,
    // so nothing ever parses it back apart. It still must not be able to
    // collide: two different (day, game) pairs producing one id would let one
    // game's count land on another's row.
    for (const g of COUNTABLE_GAMES) expect(g).not.toContain('_');
  });
});

describe('ranking the rows', () => {
  const row = (game, uid, n, day = '2026-09-01') => ({ game, uid, n, day });

  it('puts the most played game first', () => {
    const out = rankGames([
      row('blackjack', 'a', 3), row('craps', 'b', 9), row('slots', 'c', 5),
    ]);
    expect(out.map(r => r.game)).toEqual(['craps', 'slots', 'blackjack']);
    expect(out[0].plays).toBe(9);
  });

  it('adds a game up across players and days', () => {
    const out = rankGames([
      row('slots', 'a', 2, '2026-09-01'),
      row('slots', 'b', 3, '2026-09-01'),
      row('slots', 'a', 4, '2026-09-02'),
    ]);
    expect(out[0].plays).toBe(9);
    expect(out[0].players, 'the same player counted twice').toBe(2);
    expect(out[0].lastDay).toBe('2026-09-02');
  });

  it('COUNTS PLAYERS SEPARATELY FROM PLAYS', () => {
    /**
     * Both numbers, because either alone misleads in a family this size. One
     * person opening Turtle Tycoon forty times and five people opening
     * Blackjack forty times are completely different facts, and only the second
     * means "this is what the family plays". A table showing plays alone reads
     * as the first being the most popular game in the app.
     */
    const out = rankGames([
      row('turtleTycoon', 'solo', 40),
      row('blackjack', 'a', 8), row('blackjack', 'b', 8), row('blackjack', 'c', 8),
      row('blackjack', 'd', 8), row('blackjack', 'e', 8),
    ]);
    const tycoon = out.find(r => r.game === 'turtleTycoon');
    const bj = out.find(r => r.game === 'blackjack');
    expect(tycoon.plays).toBe(bj.plays);
    expect(tycoon.players).toBe(1);
    expect(bj.players).toBe(5);
  });

  it('MERGES THE TWO WORD HUNT KEYS INTO ONE ROW', () => {
    // 'wordHunt' and 'dailyWordHunt' are the same game under two stored keys —
    // see gameInfo.js, where renaming either would orphan every saved score.
    // Two rows both labelled "Word Hunt", at different places in a "most
    // played" table, is not a ranking; it is a bug that looks like data.
    const out = rankGames([row('wordHunt', 'a', 4), row('dailyWordHunt', 'a', 6)]);
    expect(out.length, 'Word Hunt is listed twice').toBe(1);
    expect(out[0].plays).toBe(10);
    expect(out[0].label).toBe('Word Hunt');
  });

  it('labels every game with its display name, never a raw key', () => {
    const out = rankGames(Object.keys(GAME_LABELS).map(g => row(g, 'a', 1)));
    for (const r of out) expect(r.label).toBe(GAME_LABELS[r.game]);
  });

  it('breaks a tie by name so the order cannot flicker between loads', () => {
    const a = rankGames([row('slots', 'x', 3), row('craps', 'y', 3)]);
    const b = rankGames([row('craps', 'y', 3), row('slots', 'x', 3)]);
    expect(a.map(r => r.game)).toEqual(b.map(r => r.game));
  });

  it('survives rubbish rows instead of rendering NaN', () => {
    // Firestore hands back whatever is stored. A row with a broken count still
    // proves somebody opened the game, so it is worth one — and a single NaN
    // anywhere would turn the whole ranking into blanks.
    const out = rankGames([
      row('slots', 'a', undefined), row('slots', 'b', 'many'), row('slots', 'c', 2),
      { }, null, { game: '', uid: 'd', n: 5 },
    ]);
    expect(out.length).toBe(1);
    expect(out[0].plays).toBe(4);
  });

  it('refuses to let one row exceed the ceiling the rules enforce', () => {
    // Belt and braces with the Firestore rule. If a row ever holds more than
    // the rule allows, it arrived some other way and must not be able to
    // decide the ranking by itself.
    const out = rankGames([row('slots', 'a', 10 ** 9), row('craps', 'b', 600)]);
    expect(out[0].plays).toBe(MAX_PLAYS_PER_DAY);
  });

  it('is empty for no rows rather than throwing', () => {
    expect(rankGames([])).toEqual([]);
    expect(rankGames(undefined)).toEqual([]);
  });
});

describe('canonical game keys', () => {
  it('leaves every other key alone', () => {
    for (const g of COUNTABLE_GAMES) {
      if (g === 'dailyWordHunt') continue;
      expect(canonicalGame(g)).toBe(g);
    }
  });
});
