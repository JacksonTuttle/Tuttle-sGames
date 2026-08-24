/**
 * statsView.test.js — the section/row model behind My Stats and the
 * side-by-side Compare view, plus currentDailyStreak (the Games-page
 * "Daily Streak" banner).
 */
import { describe, it, expect } from 'vitest';
import { statsSections, perGameRows, overallRecord, compareSections, statsHeadline } from '../../utils/statsView';
import { currentDailyStreak } from '../../utils/economy/coins';

const mkStats = (over = {}) => ({
  winStreak: 3,
  longestWinStreak: 9,
  totalPlaySeconds: 3600,
  games: { golf: { wins: 5, losses: 2 }, fivecrowns: { wins: 1, losses: 4 } },
  dailyGolf: { played: 10, best: 21, bestToPar: -3, wins: 2, runnerUps: 1, thirds: 0 },
  dailyRacer: { played: 5, wins: 0, runnerUps: 0, thirds: 0 },
  dailyWordHunt: { played: 7, wins: 4, runnerUps: 0, thirds: 1 },
  grandPrix: { races: 8, wins: 3, podiums: 6 },
  ...over,
});

describe('overallRecord', () => {
  it('sums multiplayer games, every daily round and every GP race', () => {
    // multiplayer 6W–6L (12) + daily rounds 10 + 5 + 7 + 8 GP races = 42 played.
    // Wins are firsts only: 6 multiplayer + 2 golf + 0 racer + 4 word hunt + 3 GP = 15.
    expect(overallRecord(mkStats())).toEqual({ wins: 15, losses: 27, played: 42, winRate: 36 });
  });

  it('counts a Grand Prix podium that was not a win as a loss', () => {
    // 5 races, 1 won, 4 podiums: the 3 non-winning podiums are still losses.
    const gp = { games: {}, grandPrix: { races: 5, wins: 1, podiums: 4 } };
    expect(overallRecord(gp)).toMatchObject({ wins: 1, losses: 4, played: 5 });
  });

  it('counts a daily round that was not won as a loss', () => {
    const oneRound = { games: {}, dailyGolf: { played: 1, wins: 0 } };
    expect(overallRecord(oneRound)).toMatchObject({ wins: 0, losses: 1, played: 1 });
  });

  it('treats runner-up and third as losses, not as wins', () => {
    // Three rounds, one of them won: the podium finishes still count against you.
    const podiums = { games: {}, dailyGolf: { played: 3, wins: 1, runnerUps: 1, thirds: 1 } };
    expect(overallRecord(podiums)).toMatchObject({ wins: 1, losses: 2, played: 3 });
  });

  it('never reports negative losses when wins outrun the rounds counter', () => {
    // Placements settle a day late, and golfPlayed post-dates golfWins in the
    // schema, so firsts can exceed the known rounds. Wins must all survive.
    const skewed = { games: {}, dailyGolf: { played: 0, wins: 3 } };
    expect(overallRecord(skewed)).toEqual({ wins: 3, losses: 0, played: 3, winRate: 100 });
  });

  it('never divides by zero with no games played', () => {
    expect(overallRecord({ games: {} })).toEqual({ wins: 0, losses: 0, played: 0, winRate: 0 });
    expect(overallRecord(null)).toEqual({ wins: 0, losses: 0, played: 0, winRate: 0 });
  });
});

describe('statsSections', () => {
  it('returns nothing without stats', () => {
    expect(statsSections(null)).toEqual([]);
  });

  it('builds every section with unique row keys', () => {
    const secs = statsSections(mkStats());
    const keys = secs.map(s => s.key);
    expect(keys).toEqual(['streak', 'overall', 'dailyGolf', 'dailyRacer', 'dailyWordHunt', 'grandPrix']);
    for (const s of secs) {
      const rk = s.rows.map(r => r.key);
      expect(new Set(rk).size).toBe(rk.length);
    }
  });

  it('formats golf best round with its to-par, and dashes when unplayed', () => {
    const withScore = statsSections(mkStats()).find(s => s.key === 'dailyGolf');
    expect(withScore.rows.find(r => r.key === 'best').display).toBe('21 (-3)');

    const none = statsSections(mkStats({ dailyGolf: { played: 0, best: null, bestToPar: null, wins: 0, runnerUps: 0, thirds: 0 } }));
    expect(none.find(s => s.key === 'dailyGolf').rows.find(r => r.key === 'best').display).toBe('—');
  });

  it('marks losses and golf scores as lower-is-better', () => {
    const secs = statsSections(mkStats());
    expect(secs.find(s => s.key === 'overall').rows.find(r => r.key === 'losses').better).toBe('low');
    expect(secs.find(s => s.key === 'dailyGolf').rows.find(r => r.key === 'best').better).toBe('low');
    expect(secs.find(s => s.key === 'overall').rows.find(r => r.key === 'wins').better).toBe('high');
  });
});

describe('perGameRows', () => {
  it('labels known games and passes through unknown keys', () => {
    const rows = perGameRows(mkStats({ games: { golf: { wins: 2, losses: 1 }, chess: { wins: 1, losses: 0 } } }),
      { golf: 'Golf' });
    expect(rows.find(r => r.key === 'golf').label).toBe('Golf');
    expect(rows.find(r => r.key === 'golf').display).toBe('2W – 1L');
    expect(rows.find(r => r.key === 'chess').label).toBe('chess');
  });
});

describe('compareSections', () => {
  it('crowns the higher value on high-is-better rows', () => {
    const mine = mkStats({ winStreak: 7 });
    const theirs = mkStats({ winStreak: 2 });
    const streak = compareSections(mine, theirs).find(s => s.key === 'streak');
    const row = streak.rows.find(r => r.key === 'cur');
    expect(row.mineDisplay).toBe('7');
    expect(row.theirsDisplay).toBe('2');
    expect(row.winner).toBe('mine');
  });

  it('crowns the LOWER value on lower-is-better rows', () => {
    const mine = mkStats({ dailyGolf: { played: 4, best: 30, bestToPar: 2, wins: 0, runnerUps: 0, thirds: 0 } });
    const theirs = mkStats({ dailyGolf: { played: 4, best: 24, bestToPar: -1, wins: 0, runnerUps: 0, thirds: 0 } });
    const row = compareSections(mine, theirs).find(s => s.key === 'dailyGolf').rows.find(r => r.key === 'best');
    expect(row.winner).toBe('theirs');
  });

  it('calls a tie no winner', () => {
    const row = compareSections(mkStats(), mkStats()).find(s => s.key === 'streak').rows.find(r => r.key === 'cur');
    expect(row.winner).toBe(null);
  });

  it('awards the row to whoever has posted a score when the other has none', () => {
    const mine = mkStats({ dailyGolf: { played: 3, best: 28, bestToPar: 1, wins: 0, runnerUps: 0, thirds: 0 } });
    const theirs = mkStats({ dailyGolf: { played: 0, best: null, bestToPar: null, wins: 0, runnerUps: 0, thirds: 0 } });
    const row = compareSections(mine, theirs).find(s => s.key === 'dailyGolf').rows.find(r => r.key === 'best');
    expect(row.winner).toBe('mine');
  });

  it('drops sections neither player has touched', () => {
    const empty = {
      winStreak: 0, longestWinStreak: 0, totalPlaySeconds: 0, games: {},
      dailyGolf: { played: 0, best: null, bestToPar: null, wins: 0, runnerUps: 0, thirds: 0 },
      dailyRacer: { wins: 0, runnerUps: 0, thirds: 0 },
      dailyWordHunt: { wins: 0, runnerUps: 0, thirds: 0 },
      grandPrix: { races: 0, wins: 0, podiums: 0 },
    };
    const keys = compareSections(empty, empty).map(s => s.key);
    expect(keys).not.toContain('grandPrix');
    expect(keys).not.toContain('dailyRacer');

    // …but keeps a section as soon as ONE side has something there.
    const oneSide = compareSections(empty, mkStats()).map(s => s.key);
    expect(oneSide).toContain('grandPrix');
  });

  it('shows a dash for a rival missing a whole section', () => {
    const noGP = mkStats({ grandPrix: undefined });
    const row = compareSections(mkStats(), noGP).find(s => s.key === 'grandPrix').rows[0];
    expect(row.theirsDisplay).toBe('—');
  });
});

describe('statsHeadline (Games-page card)', () => {
  const blank = {
    winStreak: 0, longestWinStreak: 0, totalPlaySeconds: 0, games: {},
    dailyGolf: { played: 0, best: null, bestToPar: null, wins: 0, runnerUps: 0, thirds: 0 },
    dailyRacer: { wins: 0, runnerUps: 0, thirds: 0 },
    dailyWordHunt: { wins: 0, runnerUps: 0, thirds: 0 },
    grandPrix: { races: 0, wins: 0, podiums: 0 },
  };

  it('shows nothing for a brand-new player (card falls back to a nudge)', () => {
    expect(statsHeadline(blank)).toEqual([]);
    expect(statsHeadline(null)).toEqual([]);
  });

  it('leads with record and win rate once games have been played', () => {
    const chips = statsHeadline(mkStats());
    expect(chips.find(c => c.key === 'wins').value).toBe('15');
    expect(chips.find(c => c.key === 'rate').value).toBe('36%');
  });

  it('shows a record for a daily-only player who has never played multiplayer', () => {
    const dailyOnly = { ...blank, dailyGolf: { ...blank.dailyGolf, played: 4, wins: 1 } };
    const chips = statsHeadline(dailyOnly);
    expect(chips.find(c => c.key === 'wins').value).toBe('1');
    expect(chips.find(c => c.key === 'rate').value).toBe('25%');
  });

  it('sums daily golds across all three daily games', () => {
    // dailyGolf 2 + dailyRacer 0 + wordHunt 4 = 6
    expect(statsHeadline(mkStats()).find(c => c.key === 'golds').value).toBe('🥇 6');
  });

  it('falls back to podiums when there are no outright wins yet', () => {
    const podiumsOnly = { ...blank, dailyGolf: { ...blank.dailyGolf, runnerUps: 2, thirds: 1 } };
    const chips = statsHeadline(podiumsOnly);
    expect(chips.find(c => c.key === 'golds')).toBeUndefined();
    expect(chips.find(c => c.key === 'podiums').value).toBe('🏆 3');
  });

  it('never renders more than four chips', () => {
    expect(statsHeadline(mkStats()).length).toBeLessThanOrEqual(4);
  });
});

describe('currentDailyStreak', () => {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
  const shift = (days) => {
    const [y, m, d] = today.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    dt.setUTCDate(dt.getUTCDate() + days);
    return dt.toISOString().slice(0, 10);
  };

  it('is live when the bonus was claimed today', () => {
    expect(currentDailyStreak(today, 5)).toBe(5);
  });

  it('stays alive when yesterday was the last claim (today still pending)', () => {
    expect(currentDailyStreak(shift(-1), 5)).toBe(5);
  });

  it('is broken once a day has been missed — the stale count is not shown', () => {
    expect(currentDailyStreak(shift(-2), 5)).toBe(0);
    expect(currentDailyStreak(shift(-30), 99)).toBe(0);
  });

  it('is zero for a player who has never claimed', () => {
    expect(currentDailyStreak(null, 0)).toBe(0);
    expect(currentDailyStreak(undefined, 3)).toBe(0);
  });
});
