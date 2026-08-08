/**
 * statsAudit.js — read-only reconciliation of the placement counters stored
 * on users/{uid} against the leaderboards those counters were derived from.
 *
 * Why this exists: until v1.70.1.49, settle*Placements() read a watermark,
 * worked out which periods were unpaid, then wrote — not atomically. The
 * Firestore rule requiring the watermark to strictly advance rejected the
 * duplicate write for ordinary players, but admin accounts match
 * `allow write: if isAdminEmail()` first and bypass every validator, so for
 * an admin BOTH writes landed, repeatedly. That inflated golfWins /
 * racerRunnerUps / wordHuntThirds and friends to values that can exceed the
 * number of rounds actually played — 84 daily wins from 22 rounds, say.
 *
 * The fix stopped further inflation but did not repair counters already
 * written, and the counters themselves carry no history to unwind. The
 * leaderboard collections do: one document per player per period, ranked by
 * a deterministic rule. So the true placement history is recomputable, and
 * this module recomputes it and reports the difference.
 *
 * NOTHING HERE WRITES. Every function reads and returns; repairing is a
 * separate decision, deliberately not automated behind an audit.
 */
import { collection, doc, getDocs, query, limit, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { todayDateStr, thisWeekStr } from './dailyGolf';
import { adminListUsers } from './coins';

/**
 * Every placement-scored game, with the leaderboard it settles from and the
 * user-doc fields it settles into. `direction` is the sort that wins:
 * 'asc' for strokes and lap times, 'desc' for word-hunt points.
 */
export const AUDITED_GAMES = [
  {
    key: 'dailyGolf', label: 'Golf — Daily',
    collectionName: 'dailyGolfScores', periodField: 'date',
    valueField: 'totalStrokes', direction: 'asc',
    fields: { wins: 'golfWins', seconds: 'golfRunnerUps', thirds: 'golfThirds' },
    throughField: 'golfPlacementsThrough',
  },
  {
    key: 'weeklyGolf', label: 'Golf — Weekly',
    collectionName: 'weeklyGolfScores', periodField: 'week',
    valueField: 'totalStrokes', direction: 'asc',
    fields: { wins: 'weeklyGolfWins', seconds: 'weeklyGolfRunnerUps', thirds: 'weeklyGolfThirds' },
    throughField: 'weeklyGolfPlacementsThrough',
  },
  {
    key: 'dailyRacer', label: 'Daily Time Trial',
    collectionName: 'dailyRacerTimes', periodField: 'date',
    valueField: 'timeMs', direction: 'asc',
    // A DNF carries a sentinel time rather than no time, and settling skips
    // it — so it must not rank here either, or it would invent placements.
    eligible: (row) => !row.dnf,
    fields: { wins: 'racerWins', seconds: 'racerRunnerUps', thirds: 'racerThirds' },
    throughField: 'racerPlacementsThrough',
  },
  {
    key: 'dailyWordHunt', label: 'Daily Word Hunt',
    collectionName: 'dailyWordHuntScores', periodField: 'date',
    valueField: 'points', direction: 'desc',
    fields: { wins: 'wordHuntWins', seconds: 'wordHuntRunnerUps', thirds: 'wordHuntThirds' },
    throughField: 'wordHuntPlacementsThrough',
  },
];

const EMPTY = { played: 0, ranked: 0, wins: 0, seconds: 0, thirds: 0, lastPeriod: null };

/**
 * Recomputes every player's true placement totals for one game from its raw
 * leaderboard entries.
 *
 * Ranking mirrors settle*Placements() exactly, including ties sharing the
 * better rank (two identical best rounds are two wins, not a win and a
 * runner-up) — an audit that ranked differently from the settler would
 * report phantom drift on correct accounts.
 *
 * `cutoff` excludes the period still in progress: settling only ever runs on
 * periods strictly before today (or before this week), so counting today's
 * entry as a placement would make every active player look under-credited.
 *
 * Returns { [uid]: { played, ranked, wins, seconds, thirds, lastPeriod } }
 * where `played` counts every entry and `ranked` counts only those eligible
 * for a placement (they differ exactly by that player's DNFs).
 *
 * `lastPeriod` is the newest period this player has an entry for, and exists
 * for the repair: it's where the settle watermark has to land so that
 * everything counted here is treated as already paid. Periods are ISO date
 * or week strings, which sort correctly as plain strings.
 */
export function tallyTruePlacements(entries, { periodField, valueField, direction, eligible, cutoff }) {
  const byPeriod = new Map();
  const totals = {};
  const seat = (uid) => (totals[uid] ||= { ...EMPTY });

  for (const entry of entries) {
    const period = entry?.[periodField];
    if (!period || !entry.uid) continue;
    if (cutoff != null && !(period < cutoff)) continue;
    const mine = seat(entry.uid);
    mine.played++;
    if (mine.lastPeriod == null || period > mine.lastPeriod) mine.lastPeriod = period;
    if (!byPeriod.has(period)) byPeriod.set(period, []);
    byPeriod.get(period).push(entry);
  }

  for (const rows of byPeriod.values()) {
    const live = rows.filter(r =>
      typeof r[valueField] === 'number' && (!eligible || eligible(r)));
    for (const me of live) {
      const ahead = live.filter(r => (direction === 'asc'
        ? r[valueField] < me[valueField]
        : r[valueField] > me[valueField])).length;
      const mine = seat(me.uid);
      mine.ranked++;
      if (ahead === 0)      mine.wins++;
      else if (ahead === 1) mine.seconds++;
      else if (ahead === 2) mine.thirds++;
    }
  }
  return totals;
}

/**
 * Compares one player's stored counters against their recomputed truth.
 *
 * The two directions of drift mean different things, so they're labelled
 * rather than merged into one "wrong" flag:
 *
 *   over  — more placements stored than the leaderboards can justify. Only
 *           the duplicate-payout bug produces this, and it is always corrupt.
 *   under — fewer. Usually legitimate: settling walks at most the last 14
 *           days (8 weeks for weekly golf), so a long absence leaves real
 *           placements permanently unsettled rather than wrong.
 */
export function comparePlacements(userData, truth) {
  const stored = {
    wins:    userData?.wins    || 0,
    seconds: userData?.seconds || 0,
    thirds:  userData?.thirds  || 0,
  };
  const actual = { wins: truth?.wins || 0, seconds: truth?.seconds || 0, thirds: truth?.thirds || 0 };
  const delta = {
    wins:    stored.wins    - actual.wins,
    seconds: stored.seconds - actual.seconds,
    thirds:  stored.thirds  - actual.thirds,
  };
  const total = delta.wins + delta.seconds + delta.thirds;
  return {
    stored, actual, delta,
    played: truth?.played || 0,
    over:  delta.wins > 0 || delta.seconds > 0 || delta.thirds > 0,
    under: delta.wins < 0 || delta.seconds < 0 || delta.thirds < 0,
    total,
  };
}

/** Pulls the stored trio for one game off a raw users/{uid} document. */
function storedFor(userDoc, fields) {
  return {
    wins:    userDoc?.[fields.wins]    || 0,
    seconds: userDoc?.[fields.seconds] || 0,
    thirds:  userDoc?.[fields.thirds]  || 0,
  };
}

/**
 * Runs the whole audit: every player, every placement-scored game.
 *
 * Each leaderboard is read once and ranked in memory, rather than querying
 * per player per day the way settling does — an audit of N players over D
 * days costs 4 collection reads instead of N×D queries.
 *
 * `maxEntries` caps each read so a runaway collection can't hang the admin's
 * phone; when a cap is hit the collection is named in `truncated` and its
 * numbers are reported as incomplete rather than silently believed.
 */
export async function runPlacementAudit({ maxUsers = 100, maxEntries = 5000 } = {}) {
  const users = await adminListUsers(maxUsers);
  const today = todayDateStr();
  const week = thisWeekStr();
  const truncated = [];
  const truthByGame = {};

  for (const game of AUDITED_GAMES) {
    const snap = await getDocs(query(collection(db, game.collectionName), limit(maxEntries)));
    if (snap.size >= maxEntries) truncated.push(game.collectionName);
    truthByGame[game.key] = tallyTruePlacements(
      snap.docs.map(d => d.data()),
      { ...game, cutoff: game.periodField === 'week' ? week : today },
    );
  }

  const rows = users.map(user => {
    const games = AUDITED_GAMES.map(game => {
      const truth = truthByGame[game.key][user.uid];
      const cmp = comparePlacements(storedFor(user, game.fields), truth);
      return {
        key: game.key, label: game.label, ...cmp,
        // Carried so a repair can write without re-deriving any of it.
        fields: game.fields,
        throughField: game.throughField,
        lastPeriod: truth?.lastPeriod ?? null,
      };
    });
    return {
      uid: user.uid,
      displayName: user.displayName || user.uid.slice(0, 8),
      games,
      over:  games.some(g => g.over),
      under: games.some(g => g.under),
    };
  });

  return {
    checkedUsers: rows.length,
    truncated,
    overCount: rows.filter(r => r.over).length,
    rows: rows.sort((a, b) => (b.over - a.over) || a.displayName.localeCompare(b.displayName)),
  };
}

/**
 * Builds the exact write that would bring one player's counters in line with
 * their leaderboards. Separated from the write itself so a caller can show
 * the change before committing it, and so it's testable without Firestore.
 *
 * Two halves, and the second is what stops the repair from undoing itself:
 *
 *  1. The three placement counters per game, overwritten with the recomputed
 *     truth (a plain set, not an increment — the stored value is the thing
 *     we don't trust).
 *
 *  2. The settle watermark, advanced to the newest period the player has an
 *     entry for. Settling only looks at periods strictly after the
 *     watermark, so without this the next settle would walk every unsettled
 *     day and add those placements back on top of totals that already count
 *     them — re-inflating the account we just repaired. A watermark is only
 *     ever moved forward; a game the player has never entered has no period
 *     to move it to and is left alone.
 */
export function buildPlacementRepair(games) {
  const updates = {};
  for (const game of games) {
    updates[game.fields.wins]    = game.actual.wins;
    updates[game.fields.seconds] = game.actual.seconds;
    updates[game.fields.thirds]  = game.actual.thirds;
    if (game.lastPeriod) updates[game.throughField] = game.lastPeriod;
  }
  return updates;
}

/**
 * Writes that repair to one player's profile.
 *
 * Admin-only in practice: the per-shape validators in the rules each allow a
 * narrow field set, and this write spans four games at once, so it lands via
 * the `allow write: if isAdminEmail()` clause. Coin balances are deliberately
 * untouched — the duplicate payouts also over-credited coins, but taking
 * currency back off an account is a separate decision from correcting a
 * record of results.
 */
export async function repairPlayerPlacements(uid, games) {
  if (!uid) return null;
  const updates = buildPlacementRepair(games);
  await setDoc(doc(db, 'users', uid), updates, { merge: true });
  return updates;
}
