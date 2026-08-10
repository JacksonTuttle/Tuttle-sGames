/**
 * leaderboardAccess.test.js — the leaderboard is reachable from where a
 * round ends.
 *
 * Both golf screens finished a round with Home as the only real way out, so
 * seeing the board meant leaving the game and coming back into it. Every
 * other game offers it right there; these now do too.
 *
 * The subtle part is the way back. The leaderboard is a bootState, and its
 * back button used to hard-code 'menu' — fine when you opened it from the
 * menu, but from the results screen it silently threw the round away. So
 * where it was opened from is remembered.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';

const screens = {
  'Daily Golf': 'src/pages/games/dailyGolf/DailyGolfGame.jsx',
  'Weekly Golf': 'src/pages/games/dailyGolf/WeeklyGolfGame.jsx',
};

for (const [label, file] of Object.entries(screens)) {
  describe(`${label} results screen`, () => {
    const src = fs.readFileSync(file, 'utf8');
    const gameOver = src.slice(src.indexOf('if (showGameOver)'), src.indexOf('// ── PLAYING'));

    it('offers the leaderboard without going Home first', () => {
      expect(gameOver).toContain('View Leaderboard');
      expect(gameOver).toContain("openLeaderboard('done')");
    });

    it('still offers Home, so the round has a plain way out', () => {
      expect(gameOver).toContain("navigate('/home')");
    });

    it('remembers where the leaderboard was opened from', () => {
      // A hard-coded 'menu' here loses the finished round on the way back.
      expect(src).toContain('setBootState(lbFrom)');
      expect(src).not.toMatch(/dg-back-btn" onClick=\{\(\) => setBootState\('menu'\)\}/);
    });

    it('opens it through one helper, so the menu and results agree', () => {
      expect(src).toContain("openLeaderboard('menu')");
      const opens = src.match(/setBootState\('leaderboard'\)/g) || [];
      expect(opens, 'a second path into the leaderboard would skip lbFrom').toHaveLength(1);
    });
  });
}

describe('the Games page stats card', () => {
  const jsx = fs.readFileSync('src/pages/GamesPage.jsx', 'utf8');
  const css = fs.readFileSync('src/pages/css/Gamespage.css', 'utf8');

  it('is a single row, not a stack', () => {
    // Stacked, it stood taller than the game cards under it, which read as
    // though your record mattered more than playing.
    const rule = css.match(/\.games-stats-card \{[^}]*\}/)[0];
    expect(rule).toContain('flex-direction: row');
    expect(rule).not.toContain('flex-direction: column');
  });

  it('dropped the tap-hint line the chevron already says', () => {
    expect(jsx).not.toContain('games-stats-cta');
    expect(css).not.toContain('.games-stats-cta');
    expect(jsx).toContain('games-stats-chevron');
  });

  it('still shows the numbers, so shrinking it did not empty it', () => {
    expect(jsx).toContain('games-stats-chips');
    expect(jsx).toContain('statChips.map');
  });
});
