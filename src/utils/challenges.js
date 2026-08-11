/**
 * challenges.js — three challenges a day, one per difficulty, each paying a
 * loot box.
 *
 * Easy pays an Uncommon box, Medium a Rare, Hard a Legendary. They reset at
 * midnight Central like everything else here, and the day's three are derived
 * from the date, so every player gets the same set with no server involved.
 *
 * WHAT A CHALLENGE IS
 *
 * A metric, a target, and a difficulty: "finish 10 Word Hunt rounds",
 * "hole an Albatross". The games report progress against the metric
 * vocabulary below and nothing else — a challenge can only ever ask for
 * something a game already counts, which is what stops the catalogue growing
 * challenges that silently never complete.
 *
 * Metrics are either `sum` (how many times today) or `best` (the highest one
 * today). "Score 5,000 in a round" is a `best`: three rounds of 2,000 don't
 * add up to it, and a player would rightly be annoyed if they did.
 *
 * THE ROTATION
 *
 * Same shape as the shop's: built forward from a fixed epoch, one day at a
 * time, each day taking the longest-unseen challenge of that difficulty. The
 * rule asked for is a seven-day gap, which the queue gives for free as long
 * as each difficulty holds more than seven — every pool here holds sixteen,
 * so a challenge is typically two weeks away from its last outing.
 *
 * Admins can retier a challenge or add their own, which changes the pool. The
 * pool is therefore an argument rather than a constant, and the cache is keyed
 * on its shape — see `dailyChallenges`.
 */

/** Difficulty → the box it pays and how it reads on screen. */
export const CHALLENGE_TIERS = [
  { id: 'uncommon',  label: 'EASY',   box: 'loot_uncommon',  tone: 'uncommon' },
  { id: 'rare',      label: 'MEDIUM', box: 'loot_rare',      tone: 'rare' },
  { id: 'legendary', label: 'HARD',   box: 'loot_legendary', tone: 'legendary' },
];

export const CHALLENGE_TIER_IDS = CHALLENGE_TIERS.map(t => t.id);
export const isChallengeTier = (id) => CHALLENGE_TIER_IDS.includes(id);
export const tierMeta = (id) => CHALLENGE_TIERS.find(t => t.id === id) || null;

/**
 * Every countable thing the games report.
 *
 * `mode: 'sum'` counts occurrences across the day; `mode: 'best'` keeps the
 * highest single result. A metric with no game reporting it is a challenge
 * that can never be completed, so the wiring is checked by test rather than
 * trusted — see challenges.test.js.
 */
export const METRICS = {
  whRounds:    { mode: 'sum',  label: 'Word Hunt rounds' },
  whWords:     { mode: 'sum',  label: 'words found' },
  whPoints:    { mode: 'best', label: 'points in one round' },
  golfHoles:   { mode: 'sum',  label: 'golf holes' },
  golfPars:    { mode: 'sum',  label: 'pars or better' },
  golfBirdies: { mode: 'sum',  label: 'birdies' },
  golfEagles:  { mode: 'sum',  label: 'eagles' },
  golfAlbatross: { mode: 'sum', label: 'albatrosses' },
  golfRounds:  { mode: 'sum',  label: 'golf rounds' },
  racerRaces:  { mode: 'sum',  label: 'races' },
  cardWins:    { mode: 'sum',  label: 'card game wins' },
  humanWins:   { mode: 'sum',  label: 'wins against a person' },
  lootOpens:   { mode: 'sum',  label: 'loot boxes opened' },
  casinoPlays: { mode: 'sum',  label: 'casino rounds' },
};

export const METRIC_IDS = Object.keys(METRICS);
export const isMetric = (id) => Object.hasOwn(METRICS, id);

const ch = (tier) => (id, metric, target, text) => ({ id, tier, metric, target, text });
const easy = ch('uncommon');
const medium = ch('rare');
const hard = ch('legendary');

/**
 * The catalogue. Sixteen per difficulty, so nothing comes round twice inside
 * a fortnight, let alone the seven days asked for.
 *
 * Targets are set against what a real session produces: a Word Hunt round is
 * 90 seconds, a golf round is six holes, an Albatross is a genuine rarity.
 * Easy should fall out of playing at all; Hard should need the day.
 */
export const BASE_CHALLENGES = [
  // ── EASY → Uncommon box. One short session, whatever you feel like playing.
  easy('e_wh_2',        'whRounds',    2,     'Finish 2 Word Hunt rounds'),
  easy('e_wh_words25',  'whWords',     25,    'Find 25 words in Word Hunt'),
  easy('e_wh_pts2k',    'whPoints',    2000,  'Score 2,000 in a single Word Hunt round'),
  easy('e_golf_round',  'golfRounds',  1,     'Finish a round of Daily Golf'),
  easy('e_golf_holes6', 'golfHoles',   6,     'Play 6 holes of golf'),
  easy('e_golf_par3',   'golfPars',    3,     'Make par or better on 3 holes'),
  easy('e_golf_birdie', 'golfBirdies', 1,     'Make a birdie'),
  easy('e_race_1',      'racerRaces',  1,     'Finish a race in Daily Racer'),
  easy('e_race_2',      'racerRaces',  2,     'Finish 2 races'),
  easy('e_card_win',    'cardWins',    1,     'Win a card game'),
  easy('e_loot_1',      'lootOpens',   1,     'Open a loot box'),
  easy('e_casino_5',    'casinoPlays', 5,     'Play 5 rounds in the casino'),
  easy('e_wh_3',        'whRounds',    3,     'Finish 3 Word Hunt rounds'),
  easy('e_golf_par5',   'golfPars',    5,     'Make par or better on 5 holes'),
  easy('e_wh_words40',  'whWords',     40,    'Find 40 words in Word Hunt'),
  easy('e_casino_10',   'casinoPlays', 10,    'Play 10 rounds in the casino'),

  // ── MEDIUM → Rare box. A proper sitting, or something you have to try for.
  medium('m_wh_10',       'whRounds',    10,    'Finish 10 Word Hunt rounds'),
  medium('m_wh_pts6k',    'whPoints',    6000,  'Score 6,000 in a single Word Hunt round'),
  medium('m_wh_words120', 'whWords',     120,   'Find 120 words in Word Hunt'),
  medium('m_golf_birdie3','golfBirdies', 3,     'Make 3 birdies'),
  medium('m_golf_eagle',  'golfEagles',  1,     'Make an eagle'),
  medium('m_golf_holes18','golfHoles',   18,    'Play 18 holes of golf'),
  medium('m_golf_par10',  'golfPars',    10,    'Make par or better on 10 holes'),
  medium('m_race_5',      'racerRaces',  5,     'Finish 5 races'),
  medium('m_card_3',      'cardWins',    3,     'Win 3 card games'),
  medium('m_human_1',     'humanWins',   1,     'Beat a real person'),
  medium('m_loot_3',      'lootOpens',   3,     'Open 3 loot boxes'),
  medium('m_casino_25',   'casinoPlays', 25,    'Play 25 rounds in the casino'),
  medium('m_golf_rounds3','golfRounds',  3,     'Finish 3 rounds of golf'),
  medium('m_wh_7',        'whRounds',    7,     'Finish 7 Word Hunt rounds'),
  medium('m_wh_pts8k',    'whPoints',    8000,  'Score 8,000 in a single Word Hunt round'),
  medium('m_golf_birdie5','golfBirdies', 5,     'Make 5 birdies'),

  // ── HARD → Legendary box. The day's real goal. Several of these are luck
  //    as much as skill, which is the point of a Legendary being the prize.
  hard('h_golf_albatross','golfAlbatross', 1,   'Hole an albatross in golf'),
  hard('h_wh_25',         'whRounds',      25,  'Finish 25 Word Hunt rounds'),
  hard('h_wh_pts15k',     'whPoints',      15000, 'Score 15,000 in a single Word Hunt round'),
  hard('h_wh_words300',   'whWords',       300, 'Find 300 words in Word Hunt'),
  hard('h_golf_eagle3',   'golfEagles',    3,   'Make 3 eagles'),
  hard('h_golf_birdie10', 'golfBirdies',   10,  'Make 10 birdies'),
  hard('h_golf_holes42',  'golfHoles',     42,  'Play 42 holes of golf'),
  hard('h_human_3',       'humanWins',     3,   'Beat a real person 3 times'),
  hard('h_card_8',        'cardWins',      8,   'Win 8 card games'),
  hard('h_race_12',       'racerRaces',    12,  'Finish 12 races'),
  hard('h_loot_10',       'lootOpens',     10,  'Open 10 loot boxes'),
  hard('h_casino_100',    'casinoPlays',   100, 'Play 100 rounds in the casino'),
  hard('h_golf_par24',    'golfPars',      24,  'Make par or better on 24 holes'),
  hard('h_wh_18',         'whRounds',      18,  'Finish 18 Word Hunt rounds'),
  hard('h_golf_eagle2',   'golfEagles',    2,   'Make 2 eagles'),
  hard('h_human_5',       'humanWins',     5,   'Beat a real person 5 times'),
];

/**
 * Day 0 of the challenge rotation. Fixed for good, like the shop's — days are
 * built forward from here, so moving it reshuffles every day since.
 */
const EPOCH = '2025-01-01';

/** The gap the rotation guarantees, in days. */
export const NO_REPEAT_DAYS = 7;

// Same seeded-RNG pair as the daily games (duplicated there too, by
// convention — no shared module).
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

function shuffled(pool, seed) {
  const rng = mulberry32(seedFromStr(seed));
  const out = [...pool];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Whole days from the epoch to `dateStr`. Negative before it. */
export function challengeDayIndex(dateStr) {
  const ms = Date.parse(`${dateStr}T12:00:00Z`) - Date.parse(`${EPOCH}T12:00:00Z`);
  return Math.round(ms / 86400000);
}

/**
 * The challenges available to a given difficulty, after admin edits.
 *
 * `extra` are admin-authored challenges from the backlog; `retier` moves an
 * existing one to a different difficulty. Both are why this takes the pool as
 * an argument instead of reading a constant: an admin retiering the day's Hard
 * challenge to Easy has to actually change what tomorrow draws from.
 */
export function challengePool(tier, { extra = [], retier = {} } = {}) {
  return [...BASE_CHALLENGES, ...extra]
    .map(c => (retier[c.id] ? { ...c, tier: retier[c.id] } : c))
    .filter(c => c.tier === tier && isMetric(c.metric) && c.target > 0)
    .sort((a, b) => (a.id < b.id ? -1 : 1));   // stable input; the shuffle is the only randomness
}

// One entry per (tier, pool shape), grown forward on demand — same approach
// and the same reasoning as the shop's rotation cache in dailyShop.js.
const rotations = new Map();
const MAX_ROTATIONS = 24;

/**
 * Every day's pick for one difficulty, up to and including `day`.
 *
 * A challenge shown inside the last NO_REPEAT_DAYS is not a candidate; of what
 * remains, the one that has gone longest without a turn wins, with a shuffle
 * seeded from the day settling ties.
 *
 * Belt and braces, and worth being straight about which is which: with
 * sixteen per difficulty the QUEUE is what delivers the gap — taking the
 * longest-unseen from a pool of sixteen means sixteen days between outings,
 * so the filter never actually binds and deleting it changes nothing today.
 * It stays because it says the promise out loud rather than leaving it to
 * depend on the pool staying twice the size of the gap, and because the
 * moment an admin retiers enough challenges away it becomes the thing
 * holding the line.
 *
 * There is always a candidate as long as the pool holds more than
 * NO_REPEAT_DAYS. Below that the gap is arithmetically impossible, so the
 * filter steps aside and the queue alone decides — it still picks the
 * longest-unseen, which is the widest gap that can be had.
 */
function picksUpTo(tier, pool, day) {
  const key = `${tier}|${pool.map(c => c.id).join(',')}`;
  let state = rotations.get(key);
  if (!state) {
    if (rotations.size >= MAX_ROTATIONS) rotations.delete(rotations.keys().next().value);
    state = { picks: [], lastShown: new Map() };
    rotations.set(key, state);
  }
  const { picks, lastShown } = state;
  const canGap = pool.length > NO_REPEAT_DAYS;
  for (let d = picks.length; d <= day; d++) {
    const candidates = canGap
      ? pool.filter(c => d - (lastShown.get(c.id) ?? -Infinity) > NO_REPEAT_DAYS)
      : pool;
    const pick = shuffled(candidates, `${tier}#${d}`)
      .sort((a, b) => (lastShown.get(a.id) ?? -1) - (lastShown.get(b.id) ?? -1))[0];
    lastShown.set(pick.id, d);
    picks.push(pick);
  }
  return picks[day];
}

/**
 * Today's three, keyed by difficulty: `{ uncommon, rare, legendary }`.
 *
 * A difficulty with an empty pool yields null rather than throwing — an admin
 * can retier every Hard challenge away, and a shop page that crashes is a
 * worse outcome than a day with two challenges.
 */
export function dailyChallenges(dateStr, edits = {}) {
  const day = Math.max(0, challengeDayIndex(dateStr));
  return Object.fromEntries(CHALLENGE_TIER_IDS.map(tier => {
    const pool = challengePool(tier, edits);
    return [tier, pool.length ? picksUpTo(tier, pool, day) : null];
  }));
}

/** Progress toward `challenge` given today's raw metric totals. */
export function challengeProgress(challenge, progress = {}) {
  if (!challenge) return 0;
  const raw = progress[challenge.metric];
  return Math.max(0, Math.min(challenge.target, typeof raw === 'number' ? raw : 0));
}

export function isChallengeComplete(challenge, progress = {}) {
  return !!challenge && challengeProgress(challenge, progress) >= challenge.target;
}

/** How a challenge's progress reads under the counter: "3 / 10". */
export function progressLabel(challenge, progress = {}) {
  if (!challenge) return '';
  return `${challengeProgress(challenge, progress).toLocaleString()} / ${challenge.target.toLocaleString()}`;
}
