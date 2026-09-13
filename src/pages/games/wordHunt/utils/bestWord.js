/**
 * bestWord.js — the longest word that was on the board, and where.
 *
 * ── WHY ─────────────────────────────────────────────────────────────────────
 *
 * "At the end of a word hunt, can we show the biggest possible word? Like it
 * shows the board and the line of the biggest possible word there is on that
 * board." Play with Friends and Play for Fun only — the daily board is the
 * same for everybody all day, and showing its best word to the first person
 * who finishes would hand it to everybody who plays after them.
 *
 * ── HOW, AND WHY IT IS QUICK ENOUGH FOR A PHONE ─────────────────────────────
 *
 * A depth-first walk of every legal trace on the 4x4 grid, which is the
 * definition of "possible word" the game itself uses: no tile twice, every
 * step to a neighbour. Unpruned that is about twelve million paths. Pruned
 * on "is this a prefix of any word?" it is a few thousand, because almost
 * every three-letter start goes nowhere.
 *
 * The prefix question is answered by binary search on the dictionary sorted
 * once, not by a Set of every prefix of every word: the dictionary is 152,000
 * words averaging nine letters, so a prefix set is around a million strings
 * — tens of megabytes on a phone for a question a sorted array answers in
 * seventeen comparisons. The sorted copy is cached against the Set it came
 * from, so it is built once per session, the first time a round ends.
 *
 * Ties go to the alphabetically first of the longest, so the answer is
 * deterministic for a given board — two phones in the same room show the
 * same word.
 */
import { GRID, MIN_WORD_LEN, isAdjacent, scoreForWord } from './gameLogic';

const sortedCache = new WeakMap();

/** The dictionary as a sorted array, built once per Set. */
function sortedWords(dict) {
  let arr = sortedCache.get(dict);
  if (!arr) {
    arr = [...dict].sort();
    sortedCache.set(dict, arr);
  }
  return arr;
}

/** Is `prefix` the start of at least one word? Binary search for the first
 *  word at or after it, then one startsWith. */
export function hasPrefix(sorted, prefix) {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sorted[mid] < prefix) lo = mid + 1; else hi = mid;
  }
  return lo < sorted.length && sorted[lo].startsWith(prefix);
}

/** Longer wins; same length, alphabetical — so the answer never depends on
 *  which corner the walk started in. */
function better(word, current) {
  if (!current) return true;
  if (word.length !== current.length) return word.length > current.length;
  return word < current;
}

/**
 * The longest word on this board: `{ word, path, points }`, or null when the
 * board holds nothing of MIN_WORD_LEN letters (or there is no dictionary).
 *
 * `board` is the game's 16 uppercase tiles; `dict` is the Set loadDictionary
 * resolves to, lowercase. The word comes back uppercase like the tiles, and
 * the path is grid indexes in trace order — the same shape the live trace
 * uses, so it draws with the same polyline.
 */
export function longestWord(board, dict, { minLen = MIN_WORD_LEN } = {}) {
  if (!Array.isArray(board) || board.length !== GRID * GRID) return null;
  if (!dict || typeof dict.has !== 'function' || !dict.size) return null;
  const sorted = sortedWords(dict);
  const tiles = board.map(t => String(t ?? '').toLowerCase());
  const used = new Array(tiles.length).fill(false);
  const path = [];
  let best = null;

  const walk = (i, sofar) => {
    const word = sofar + tiles[i];
    if (!hasPrefix(sorted, word)) return;
    path.push(i);
    used[i] = true;
    if (word.length >= minLen && dict.has(word) && better(word, best?.word)) {
      best = { word, path: [...path] };
    }
    for (let j = 0; j < tiles.length; j++) {
      if (!used[j] && isAdjacent(i, j)) walk(j, word);
    }
    used[i] = false;
    path.pop();
  };

  for (let i = 0; i < tiles.length; i++) walk(i, '');
  if (!best) return null;
  const word = best.word.toUpperCase();
  return { word, path: best.path, points: scoreForWord(word) };
}
