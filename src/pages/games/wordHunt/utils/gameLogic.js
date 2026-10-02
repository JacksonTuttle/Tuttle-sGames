/**
 * gameLogic.js — Word Hunt pure engine: the 4×4 letter board,
 * path adjacency rules, and scoring. No Firestore, no React — everything
 * here is deterministic and unit-tested.
 *
 * The board is derived from the date alone (same seeded-RNG convention as
 * getDailyHoles/getDailyTrack), so every player worldwide gets the same
 * grid without any server coordination.
 */

export const WORD_HUNT_SECONDS = 90;
export const MIN_WORD_LEN = 3;
export const GRID = 4;

// Every finished round pays 1 coin per 25 points — 3,900 points is 156
// coins — whichever board it was. Rounded DOWN, so the payout is always a
// number you could have worked out yourself from the score on screen.
//
// The daily board pays this ON TOP of its top-3 placement coins, which
// settle the next day. The two are unrelated: this is for turning up and
// playing, that is for beating everyone.
export const POINTS_PER_COIN = 25;

// The most a single round can ever pay. Not a balance dial — it's the bound
// the security rule enforces, and the client has to agree with it or a huge
// round would be silently refused. 37,500 points in 90 seconds is far past
// anything a real round produces.
export const ROUND_COIN_CAP = 1500;

// Play for Fun is the only faucet in the app with no natural limit: you can
// play it again the moment it ends, forever. The per-round cap and the rule's
// cooldown bound the RATE, but a rate is not a limit — left alone, an evening
// of tapping out-earns everything else in the game put together, which makes
// every other game pointless to play.
//
// So for-fun earnings stop at this much per Central day. The daily board's
// own round is exempt: it can only be played once, so it can't be farmed, and
// the whole point of the daily is that it's worth showing up for.
//
// ── WHY THIS IS 50,000 AND NOT REMOVED ──────────────────────────────────────
//
// "Can we remove the limit of the 5k coins on word hunt?" It was 5,000, and
// 5,000 was being hit by ordinary play.
//
// REMOVING IT OUTRIGHT WAS THE WRONG SHAPE, and the reason is in the rule
// rather than in the balance: the award cooldown is TEN SECONDS, and it is
// only ten because this total existed to catch what a rate cannot. Delete the
// total and the whole bound on the faucet becomes 1,500 per 10s — 540,000 an
// hour, which is half the casino's entire daily cap every hour, with nothing
// above it. A bound you can out-wait is not a bound.
//
// 50,000 is roughly thirty-four near-perfect rounds, which is an hour of
// uninterrupted play and far past anybody's evening, so in practice the limit
// is gone. What is kept is the thing that matters: a ceiling that exists, so a
// client that starts claiming rounds it never played still runs into something.
export const FUN_DAILY_COIN_CAP = 50000;

/** Coins earned by a finished round scoring `points`. */
export function coinsForRound(points) {
  if (!(points > 0)) return 0;
  return Math.min(Math.floor(points / POINTS_PER_COIN), ROUND_COIN_CAP);
}

/** What a for-fun round actually pays once today's cap is taken into account:
 *  the round's worth, trimmed by whatever is left of the day's allowance. */
export function funCoinsForRound(points, earnedToday = 0) {
  const left = Math.max(0, FUN_DAILY_COIN_CAP - Math.max(0, earnedToday));
  return Math.min(coinsForRound(points), left);
}

/** 100 · 2^(len−3): 3=100, 4=200, 5=400, 6=800, 7=1600, … uncapped. */
export function scoreForWord(word) {
  return word.length < MIN_WORD_LEN ? 0 : 100 * 2 ** (word.length - MIN_WORD_LEN);
}

// The 16 classic Boggle dice (modern set) — one die per grid cell, so
// letter distribution always resembles a real Boggle shake.
//
// DELIBERATE DEVIATION: real Boggle prints 'Qu' on one face, because a
// lone Q is almost always unplayable (English has essentially no Q-word
// without a following U). We print a plain 'Q' instead, so a Q tile only
// helps when a U happens to sit next to it — every tile is exactly one
// letter, with no special cases anywhere in scoring or path-tracing.
export const BOGGLE_DICE = [
  ['A', 'A', 'E', 'E', 'G', 'N'],
  ['A', 'B', 'B', 'J', 'O', 'O'],
  ['A', 'C', 'H', 'O', 'P', 'S'],
  ['A', 'F', 'F', 'K', 'P', 'S'],
  ['A', 'O', 'O', 'T', 'T', 'W'],
  ['C', 'I', 'M', 'O', 'T', 'U'],
  ['D', 'E', 'I', 'L', 'R', 'X'],
  ['D', 'E', 'L', 'R', 'V', 'Y'],
  ['D', 'I', 'S', 'T', 'T', 'Y'],
  ['E', 'E', 'G', 'H', 'N', 'W'],
  ['E', 'E', 'I', 'N', 'S', 'U'],
  ['E', 'H', 'R', 'T', 'V', 'W'],
  ['E', 'I', 'O', 'S', 'S', 'T'],
  ['E', 'L', 'R', 'T', 'T', 'Y'],
  ['H', 'I', 'M', 'N', 'Q', 'U'],
  ['H', 'L', 'N', 'N', 'R', 'Z'],
];

// Same seeded-RNG pair as dailyGolf.js/dailyRacer.js (duplicated there
// too, by convention — no shared module).
function seedFromStr(str) {
  let h = 0xdeadbeef;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 2654435761);
  return (h ^ (h >>> 16)) >>> 0;
}

function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const VOWELS = new Set(['A', 'E', 'I', 'O', 'U']);

/**
 * The day's board: 16 tile strings (row-major, index = row*4 + col).
 * Seeded shuffle of the dice + seeded face pick, re-seeded (bounded)
 * until the board holds at least 4 vowels so no day is a dud.
 *
 * `nonce` is the admin board-reset override (dailyWordHuntBoards/{date}):
 * '' produces the default date-derived board; any other value salts the
 * seed so everyone gets a brand-new grid for the same date.
 */
export function getDailyBoard(dateStr, nonce = '') {
  return buildBoard(`wordhunt_${dateStr}${nonce ? `#${nonce}` : ''}`);
}

/**
 * A one-off board for a Play for Fun round — no date, no leaderboard, no
 * limit on how many you play. (It still pays per round; see POINTS_PER_COIN.) Every call gives a different grid, which is
 * the entire point: the daily board is deliberately the same for everyone,
 * and this deliberately isn't.
 *
 * `randomSeed` is injectable so tests can pin a board.
 */
export function getRandomBoard(randomSeed = () => `${Date.now()}_${Math.random().toString(36).slice(2)}`) {
  return buildBoard(`wordhunt_fun_${randomSeed()}`);
}

/** Shared board construction — see getDailyBoard for the seeding rules. */
function buildBoard(seedBase) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const rng = mulberry32(seedFromStr(`${seedBase}_${attempt}`));
    const dice = [...BOGGLE_DICE];
    for (let i = dice.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [dice[i], dice[j]] = [dice[j], dice[i]];
    }
    const board = dice.map(die => die[Math.floor(rng() * die.length)]);
    if (board.filter(t => VOWELS.has(t)).length >= 4) return board;
  }
  // Statistically unreachable (each attempt has >95% odds of 4+ vowels),
  // but never return undefined.
  return BOGGLE_DICE.map(die => die[0]);
}

// ── PATHS ────────────────────────────────────────────────────────────────────

/** True if grid indexes a and b touch (8-directional) and differ. */
export function isAdjacent(a, b) {
  if (a === b) return false;
  const dr = Math.abs(Math.floor(a / GRID) - Math.floor(b / GRID));
  const dc = Math.abs((a % GRID) - (b % GRID));
  return dr <= 1 && dc <= 1;
}

/** True if `path` (array of grid indexes) is a legal trace: no reuse,
 *  every step adjacent, every index on the board. */
export function isValidPath(path) {
  if (!path.length) return false;
  const seen = new Set();
  for (let i = 0; i < path.length; i++) {
    const idx = path[i];
    if (!Number.isInteger(idx) || idx < 0 || idx >= GRID * GRID) return false;
    if (seen.has(idx)) return false;
    seen.add(idx);
    if (i > 0 && !isAdjacent(path[i - 1], idx)) return false;
  }
  return true;
}

/** The word a path spells (uppercase; one letter per tile). */
export function wordFromPath(board, path) {
  return path.map(i => board[i]).join('');
}
