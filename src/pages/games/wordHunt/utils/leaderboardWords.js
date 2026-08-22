/**
 * leaderboardWords.js — how a player's found words are shown when their row
 * is opened on the board.
 *
 * Two rules, both about reading a list of forty words at a glance:
 *
 *   LONGEST FIRST. Word Hunt's scoring doubles per letter, so a seven-letter
 *   word is worth more than every three-letter word on the board put
 *   together. Stored order is the order they were FOUND, which buries the one
 *   worth looking at somewhere in the middle.
 *
 *   WORDS NOBODY ELSE FOUND ARE MARKED. That is the interesting thing about
 *   somebody else's list — not that they found CAT, but that they were the
 *   only person all day who saw QUARTZ.
 *
 * Both live here rather than in the component because "unique" is a fact
 * about the WHOLE FIELD, not about the row being drawn, and that is exactly
 * the kind of thing that goes wrong quietly: computed per row it would mean
 * "unique among the people I am looking at", which changes when you switch to
 * the Friends tab and would mark half a list purple.
 */

/** Words are stored uppercase; normalise anyway so an older row cannot
 *  count as a second finder of its own word. */
const norm = (w) => String(w || '').trim().toUpperCase();

/**
 * How many DISTINCT PLAYERS found each word, across every entry given.
 *
 * Counted per player rather than per occurrence: a list that somehow held the
 * same word twice would otherwise make it look shared when only one person
 * ever found it.
 */
export function finderCounts(entries) {
  const counts = new Map();
  const seenBy = new Map();          // word -> Set of uids
  for (const e of Array.isArray(entries) ? entries : []) {
    const uid = e?.uid;
    if (!uid || !Array.isArray(e.foundWords)) continue;
    for (const raw of e.foundWords) {
      const w = norm(raw);
      if (!w) continue;
      if (!seenBy.has(w)) seenBy.set(w, new Set());
      seenBy.get(w).add(uid);
    }
  }
  for (const [w, uids] of seenBy) counts.set(w, uids.size);
  return counts;
}

/**
 * One player's list, ready to render: longest first, and each word flagged
 * with whether it is theirs alone.
 *
 * Ties are broken alphabetically so the order is stable — two seven-letter
 * words should not swap places between renders, and "the order they were
 * found" is not visible to anybody reading it anyway.
 */
export function displayWords(words, counts = new Map()) {
  const seen = new Set();
  const rows = [];
  for (const raw of Array.isArray(words) ? words : []) {
    const w = norm(raw);
    if (!w || seen.has(w)) continue;
    seen.add(w);
    // A word nobody else found has exactly one finder. A word missing from
    // the counts is not marked: that means the field it was counted against
    // did not include this player, and guessing "unique" there would put
    // purple on a whole list.
    rows.push({ word: w, unique: counts.get(w) === 1 });
  }
  rows.sort((a, b) => b.word.length - a.word.length || a.word.localeCompare(b.word));
  return rows;
}
