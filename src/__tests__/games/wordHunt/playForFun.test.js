/**
 * playForFun.test.js — the unranked Word Hunt mode, and the name.
 *
 * Two things have to stay true for Play for Fun to be what it says:
 * a different board every round (or it's just the daily board again), and
 * nothing written anywhere (or it quietly eats your one daily attempt).
 * The second is the dangerous one — a for-fun round that submits would
 * overwrite a real score.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import {
  getDailyBoard, getRandomBoard, GRID,
} from '../../../pages/games/wordHunt/utils/gameLogic';
import { gameLabel } from '../../../utils/gameInfo';

const src = fs.readFileSync('src/pages/games/wordHunt/WordHuntGame.jsx', 'utf8');

describe('getRandomBoard', () => {
  it('returns a full board, same shape as the daily one', () => {
    const board = getRandomBoard();
    expect(board).toHaveLength(GRID * GRID);
    for (const tile of board) expect(tile).toMatch(/^[A-Z]$/);
  });

  it('deals a different board almost every time', () => {
    // The whole point of the mode. A handful of collisions across 40 deals
    // would be normal chance; all 40 identical means it isn't random at all.
    const seen = new Set(Array.from({ length: 40 }, () => getRandomBoard().join('')));
    expect(seen.size).toBeGreaterThan(30);
  });

  it('keeps the four-vowel guarantee the daily board has', () => {
    const vowels = new Set(['A', 'E', 'I', 'O', 'U']);
    for (let i = 0; i < 30; i++) {
      const count = getRandomBoard().filter(t => vowels.has(t)).length;
      expect(count).toBeGreaterThanOrEqual(4);
    }
  });

  it('is reproducible when its seed is', () => {
    expect(getRandomBoard(() => 'pinned')).toEqual(getRandomBoard(() => 'pinned'));
  });

  it('never collides with the daily board for the same day', () => {
    // A for-fun round handing out today's board would leak it to someone
    // who hasn't taken their attempt yet.
    const today = getDailyBoard('2026-08-09').join('');
    expect(getRandomBoard(() => '2026-08-09').join('')).not.toBe(today);
  });
});

describe('a for-fun round', () => {
  it('writes nothing and claims no day', () => {
    // startGame submits a 0-score record to claim the daily board; a for-fun
    // round must return before reaching it.
    expect(src).toContain("if (nextMode === 'fun') return;");
  });

  it('skips the submit at the end of the round too', () => {
    const finish = src.slice(src.indexOf('const finishGame'), src.indexOf('// The ticker polls'));
    expect(finish).toContain("modeRef.current === 'fun'");
    expect(finish.indexOf("modeRef.current === 'fun'"))
      .toBeLessThan(finish.indexOf('submitDailyWordHuntScore'));
  });

  it('reads the mode from a ref, so the running timer cannot use a stale one', () => {
    // finishGame is called from an interval — a captured `mode` would be
    // whatever it was when the interval was armed.
    expect(src).toContain('modeRef');
  });

  it('offers another board rather than the leaderboard when it ends', () => {
    expect(src).toContain('Play Again — New Board');
  });

  it('shares without quoting a leaderboard position it never had', () => {
    expect(src).toContain('const place = forFun ? null');
  });
});

describe('the name', () => {
  it('is Word Hunt, not Daily Word Hunt', () => {
    expect(gameLabel('dailyWordHunt')).toBe('Word Hunt');
    expect(gameLabel('wordHunt')).toBe('Word Hunt');
  });

  it('is gone from every user-facing string in the app', () => {
    // The daily board still exists — it's the game that isn't "daily".
    const files = [
      'src/pages/games/wordHunt/WordHuntGame.jsx',
      'src/pages/GamesPage.jsx',
      'src/pages/SettingsPage.jsx',
      'src/utils/statsView.js',
      'src/utils/statsAudit.js',
      'src/utils/guest.js',
    ];
    const stale = files.filter(f => fs.readFileSync(f, 'utf8').includes('Daily Word Hunt'));
    expect(stale, `still say "Daily Word Hunt": ${stale.join(', ')}`).toEqual([]);
  });
});
