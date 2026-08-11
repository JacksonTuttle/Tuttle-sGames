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

describe('challenges took the stats card\'s place above the games', () => {
  const jsx = fs.readFileSync('src/pages/GamesPage.jsx', 'utf8');
  const friends = fs.readFileSync('src/pages/FriendsPage.jsx', 'utf8');

  it('puts the challenges where the stats card used to be', () => {
    // The stats card sat above the games and stood taller than any of them,
    // which read as though your record mattered more than playing. A
    // challenge is something you're part-way through, so it earns the space.
    expect(jsx).toContain('<DailyChallenges />');
    expect(jsx).not.toContain('games-stats-card');
    expect(jsx).not.toContain('statChips');
  });

  it('moved the stats to their own tab under Friends rather than deleting them', () => {
    expect(friends).toContain("{ key: 'stats', label: 'Stats' }");
    expect(friends).toContain('<StatsPanel />');
  });

  it('leaves the full stats page reachable, since Compare still lives there', () => {
    const panel = fs.readFileSync('src/components/StatsPanel.jsx', 'utf8');
    expect(panel).toContain("navigate('/my-stats')");
  });
});
