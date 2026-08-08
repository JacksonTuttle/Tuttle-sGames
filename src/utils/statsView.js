/**
 * statsView.js — turns a raw fetchStats() result into the ordered list of
 * sections/rows the stats screen renders.
 *
 * Kept out of MyStatsPage.jsx so both the solo view and the side-by-side
 * "Compare" view render from one definition — a stat added here shows up in
 * both automatically, and the two can never drift apart.
 *
 * Each row carries `better`, which tells the compare view which side to
 * highlight: 'high' (more is better), 'low' (less is better — golf scores),
 * or null (informational, never crowned).
 */
import { formatPlaytime } from './format';

const toPar = (n) => (n === 0 ? 'E' : n > 0 ? `+${n}` : String(n));

/**
 * Placement-scored games folded into the overall record, in section order,
 * paired with the field each one counts its rounds in (Grand Prix counts
 * races; the dailies count rounds played).
 */
const PLACEMENT_GAMES = [
  ['dailyGolf',     'played'],
  ['dailyRacer',    'played'],
  ['dailyWordHunt', 'played'],
  ['grandPrix',     'races'],
];

/**
 * The whole-account record: every multiplayer result, every daily round, and
 * every Grand Prix race.
 *
 * Multiplayer games store an explicit { wins, losses } pair, so they add in
 * directly. The placement-scored games have no loss counter at all — they
 * only ever record finishing positions — so a round is scored here the same
 * way the player reads a leaderboard: finishing 1st is a win, and every
 * other outcome is a loss, including 4th and worse, including a DNF, and
 * including a podium that wasn't a win. That makes losses a derived number
 * (rounds played minus firsts) rather than a stored one.
 *
 * Rounds played is floored at the win count per game. A game's wins and its
 * rounds counter come from different places — daily placements settle a day
 * late, and `golfPlayed` was added to the schema after golfWins already
 * existed — so a player can legitimately hold more firsts than the counter
 * knows about. Taking the max keeps every win visible and keeps losses from
 * ever going negative; the alternative (clamping wins) would silently delete
 * medals people actually earned.
 */
export function overallRecord(stats) {
  const games = stats?.games || {};
  const totals = Object.values(games).reduce((acc, g) => ({
    wins: acc.wins + (g.wins || 0),
    losses: acc.losses + (g.losses || 0),
  }), { wins: 0, losses: 0 });

  let wins = totals.wins;
  let played = totals.wins + totals.losses;
  for (const [key, roundsField] of PLACEMENT_GAMES) {
    const game = stats?.[key];
    if (!game) continue;
    const gameWins = game.wins || 0;
    wins   += gameWins;
    played += Math.max(game[roundsField] || 0, gameWins);
  }

  return {
    wins,
    losses: played - wins,
    played,
    winRate: played > 0 ? Math.round((wins / played) * 100) : 0,
  };
}

/**
 * Sections for one player's stats.
 *
 * `full` (the solo view) keeps every section. The compare view passes
 * full=false, which drops sections that would be all-zero for BOTH players —
 * that filtering happens in compareSections below, since it needs both sides.
 */
export function statsSections(stats) {
  if (!stats) return [];
  const rec = overallRecord(stats);
  const dg = stats.dailyGolf, dr = stats.dailyRacer, wh = stats.dailyWordHunt, gp = stats.grandPrix;

  const sections = [
    {
      key: 'streak',
      label: 'Win Streak',
      rows: [
        { key: 'cur',  label: '🔥 Current Streak', value: stats.winStreak || 0, better: 'high' },
        { key: 'best', label: '🏆 Longest Streak', value: stats.longestWinStreak || 0, better: 'high' },
        { key: 'time', label: '⏱️ Time Played', value: stats.totalPlaySeconds || 0,
          display: formatPlaytime(stats.totalPlaySeconds || 0), better: 'high' },
      ],
    },
    {
      key: 'overall',
      label: 'Overall Record',
      rows: [
        { key: 'played', label: 'Games Played', value: rec.played,  better: 'high' },
        { key: 'wins',   label: 'Wins',         value: rec.wins,    better: 'high' },
        { key: 'losses', label: 'Losses',       value: rec.losses,  better: 'low'  },
        { key: 'rate',   label: 'Win Rate',     value: rec.winRate, display: `${rec.winRate}%`, better: 'high' },
      ],
    },
  ];

  if (dg) {
    sections.push({
      key: 'dailyGolf',
      label: 'Golf — Daily',
      rows: [
        { key: 'played', label: 'Rounds Played', value: dg.played || 0, better: 'high' },
        {
          key: 'best', label: 'Best Round',
          value: dg.best ?? null,
          display: dg.best == null ? '—'
            : `${dg.best}${typeof dg.bestToPar === 'number' ? ` (${toPar(dg.bestToPar)})` : ''}`,
          better: 'low',
        },
        { key: 'w', label: '🥇 Daily Wins',   value: dg.wins || 0,      better: 'high' },
        { key: 'r', label: '🥈 Runner-ups',   value: dg.runnerUps || 0, better: 'high' },
        { key: 't', label: '🥉 Third Places', value: dg.thirds || 0,    better: 'high' },
      ],
    });
  }

  if (dr) {
    sections.push({
      key: 'dailyRacer',
      label: 'Daily Time Trial',
      rows: [
        { key: 'played', label: 'Rounds Played', value: dr.played || 0, better: 'high' },
        { key: 'w', label: '🥇 Daily Wins',   value: dr.wins || 0,      better: 'high' },
        { key: 'r', label: '🥈 Runner-ups',   value: dr.runnerUps || 0, better: 'high' },
        { key: 't', label: '🥉 Third Places', value: dr.thirds || 0,    better: 'high' },
      ],
    });
  }

  if (wh) {
    sections.push({
      key: 'dailyWordHunt',
      label: 'Daily Word Hunt',
      rows: [
        { key: 'played', label: 'Rounds Played', value: wh.played || 0, better: 'high' },
        { key: 'w', label: '🥇 Daily Wins',   value: wh.wins || 0,      better: 'high' },
        { key: 'r', label: '🥈 Runner-ups',   value: wh.runnerUps || 0, better: 'high' },
        { key: 't', label: '🥉 Third Places', value: wh.thirds || 0,    better: 'high' },
      ],
    });
  }

  if (gp) {
    const rate = gp.races > 0 ? Math.round((gp.wins / gp.races) * 100) : 0;
    sections.push({
      key: 'grandPrix',
      label: 'Grand Prix',
      rows: [
        { key: 'races',   label: '🏁 Races',           value: gp.races || 0,   better: 'high' },
        { key: 'wins',    label: '🥇 Wins',            value: gp.wins || 0,    better: 'high' },
        { key: 'podiums', label: '🏆 Podiums (Top 3)', value: gp.podiums || 0, better: 'high' },
        { key: 'rate',    label: 'Win Rate',           value: rate, display: `${rate}%`, better: 'high' },
      ],
    });
  }

  return sections;
}

/**
 * A few headline numbers for the Games-page summary card — the teaser that
 * gets people into the full stats screen.
 *
 * Only chips with something to show are returned, so a brand-new player sees
 * a short honest card rather than a row of zeros. Returns [] when there's
 * genuinely nothing yet, which the card treats as "show a nudge instead".
 */
export function statsHeadline(stats) {
  if (!stats) return [];
  const rec = overallRecord(stats);
  const golds = (stats.dailyGolf?.wins || 0)
    + (stats.dailyRacer?.wins || 0)
    + (stats.dailyWordHunt?.wins || 0);
  const podiums = golds
    + (stats.dailyGolf?.runnerUps || 0) + (stats.dailyGolf?.thirds || 0)
    + (stats.dailyRacer?.runnerUps || 0) + (stats.dailyRacer?.thirds || 0)
    + (stats.dailyWordHunt?.runnerUps || 0) + (stats.dailyWordHunt?.thirds || 0);

  const chips = [];
  if (rec.played > 0) {
    chips.push({ key: 'wins', label: 'wins', value: String(rec.wins) });
    chips.push({ key: 'rate', label: 'win rate', value: `${rec.winRate}%` });
  }
  if (golds > 0) chips.push({ key: 'golds', label: 'daily wins', value: `🥇 ${golds}` });
  else if (podiums > 0) chips.push({ key: 'podiums', label: 'podiums', value: `🏆 ${podiums}` });
  if (stats.longestWinStreak > 0) {
    chips.push({ key: 'streak', label: 'best streak', value: `🔥 ${stats.longestWinStreak}` });
  }
  if (stats.grandPrix?.races > 0 && chips.length < 4) {
    chips.push({ key: 'gp', label: 'GP races', value: `🏁 ${stats.grandPrix.races}` });
  }
  return chips.slice(0, 4);
}

/** Per-game W–L rows, which are keyed dynamically rather than fixed. */
export function perGameRows(stats, labels) {
  const games = stats?.games || {};
  return Object.entries(games).map(([key, g]) => ({
    key,
    label: labels[key] || key,
    display: `${g.wins || 0}W – ${g.losses || 0}L`,
    value: g.wins || 0,
    better: 'high',
  }));
}

const shown = (v) => (typeof v === 'number' ? v : v == null ? 0 : 1);

/**
 * Merges two players' sections into compare rows:
 * `{ label, mine, theirs, mineDisplay, theirsDisplay, winner }` where winner
 * is 'mine' | 'theirs' | null (tie, or a row nobody should win).
 *
 * Sections where both players are entirely empty are dropped, so comparing
 * with someone who's never touched Grand Prix doesn't render a wall of
 * zero-vs-zero rows.
 */
export function compareSections(mineStats, theirsStats) {
  const a = statsSections(mineStats);
  const b = statsSections(theirsStats);
  const bByKey = Object.fromEntries(b.map(s => [s.key, s]));

  const out = [];
  for (const secA of a) {
    const secB = bByKey[secA.key];
    const rowsB = Object.fromEntries((secB?.rows || []).map(r => [r.key, r]));
    const rows = secA.rows.map(rA => {
      const rB = rowsB[rA.key];
      const mine = rA.value, theirs = rB ? rB.value : null;
      let winner = null;
      if (rA.better && typeof mine === 'number' && typeof theirs === 'number' && mine !== theirs) {
        const mineWins = rA.better === 'high' ? mine > theirs : mine < theirs;
        winner = mineWins ? 'mine' : 'theirs';
      } else if (rA.better === 'low' && mine != null && theirs == null) {
        winner = 'mine';        // only one of you has posted a score at all
      } else if (rA.better === 'low' && mine == null && theirs != null) {
        winner = 'theirs';
      }
      return {
        key: rA.key,
        label: rA.label,
        mineDisplay: rA.display ?? String(mine ?? '—'),
        theirsDisplay: rB ? (rB.display ?? String(theirs ?? '—')) : '—',
        winner,
      };
    });
    // Drop a section only if neither side has anything in it.
    const anyData = secA.rows.some(r => shown(r.value) > 0)
      || (secB?.rows || []).some(r => shown(r.value) > 0);
    if (anyData) out.push({ key: secA.key, label: secA.label, rows });
  }
  return out;
}
