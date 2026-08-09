/**
 * standings.js — where a player sits on a leaderboard, as a line of text.
 *
 * Used by the Share buttons so a shared score carries the standing that
 * makes it mean something: "23 strokes" says little on its own, "🥇 1st of
 * 14" says everything.
 *
 * Ranking matches what the leaderboards themselves display — tour-style ties,
 * where equal scores share the better rank (two best rounds are both 1st,
 * and the next player is 3rd). It's computed by counting who is strictly
 * better rather than by reading array position, so it doesn't depend on the
 * caller having sorted anything first.
 */

/** 1 → "1st", 22 → "22nd". Handles the 11/12/13 exceptions. */
export function ordinal(n) {
  const rem100 = n % 100;
  if (rem100 >= 11 && rem100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:  return `${n}st`;
    case 2:  return `${n}nd`;
    case 3:  return `${n}rd`;
    default: return `${n}th`;
  }
}

const MEDALS = { 1: '🥇', 2: '🥈', 3: '🥉' };

/**
 * Works out one player's placing.
 *
 * @param entries  leaderboard rows; order doesn't matter
 * @param uid      the player to place
 * @param valueOf  row → the number being ranked (strokes, ms, points)
 * @param better   'low' when a smaller number wins (strokes, lap times),
 *                 'high' when a bigger one does (word-hunt points)
 * @param eligible optional filter — a DNF is on the board but not ranked
 * @returns { rank, tied, total } or null when the player isn't ranked
 */
export function standingFor(entries, uid, { valueOf, better = 'low', eligible } = {}) {
  if (!Array.isArray(entries) || !uid) return null;
  const ranked = entries.filter(e =>
    e && e.uid && (!eligible || eligible(e)) && typeof valueOf(e) === 'number');
  const me = ranked.find(e => e.uid === uid);
  if (!me) return null;

  const mine = valueOf(me);
  const isBetter = (v) => (better === 'low' ? v < mine : v > mine);
  const ahead = ranked.filter(e => isBetter(valueOf(e))).length;
  const sameScore = ranked.filter(e => valueOf(e) === mine).length;

  return { rank: ahead + 1, tied: sameScore > 1, total: ranked.length };
}

/**
 * The share line: "🥇 1st of 14", "4th of 14", or "T2nd of 14" when tied.
 *
 * Returns null when there's nothing worth saying — an unranked player, or a
 * board of one, where "1st of 1" is just noise.
 */
export function standingLine(entries, uid, opts = {}) {
  const s = standingFor(entries, uid, opts);
  if (!s || s.total < 2) return null;
  const place = `${s.tied ? 'T' : ''}${ordinal(s.rank)}`;
  const medal = !s.tied && MEDALS[s.rank] ? `${MEDALS[s.rank]} ` : '';
  return `${medal}${place} of ${s.total}`;
}
