/**
 * challenges.js — Tuttle's Challenges: three a day, one per difficulty, each
 * paying a loot box.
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
  whRounds:      { mode: 'sum',  game: 'wordHunt', label: 'Word Hunt rounds' },
  whWords:       { mode: 'sum',  game: 'wordHunt', label: 'words found' },
  whPoints:      { mode: 'best', game: 'wordHunt', label: 'points in one round' },
  whLongWords:   { mode: 'sum',  game: 'wordHunt', label: 'words of 6+ letters' },
  whBestWord:    { mode: 'best', game: 'wordHunt', label: 'points for one word' },
  golfHoles:     { mode: 'sum',  game: 'golf',     label: 'golf holes' },
  golfPars:      { mode: 'sum',  game: 'golf',     label: 'pars or better' },
  golfBirdies:   { mode: 'sum',  game: 'golf',     label: 'birdies' },
  golfEagles:    { mode: 'sum',  game: 'golf',     label: 'eagles' },
  golfAlbatross: { mode: 'sum',  game: 'golf',     label: 'albatrosses' },
  golfRounds:    { mode: 'sum',  game: 'golf',     label: 'golf rounds' },
  cardGames:     { mode: 'sum',  game: 'cards',    label: 'card games played' },
  cardWins:      { mode: 'sum',  game: 'cards',    label: 'card game wins' },
  humanWins:     { mode: 'sum',  game: 'versus',   label: 'wins against a person' },
  // ALL FOUR CASINO METRICS SHARE ONE GAME, deliberately. Slots and Roulette
  // are different games, but `casinoPlays` is satisfied by either of them — so
  // treating them separately would let a day pair "spin the slots" with "play
  // twenty casino rounds" and call it variety when one is a subset of the
  // other. Grouped, the day can hold at most one trip to the casino.
  casinoPlays:   { mode: 'sum',  game: 'casino',   label: 'casino rounds' },
  slotsSpins:    { mode: 'sum',  game: 'casino',   label: 'slots spins' },
  crapsRolls:    { mode: 'sum',  game: 'casino',   label: 'craps rolls' },
  rouletteSpins: { mode: 'sum',  game: 'casino',   label: 'roulette spins' },
  // Daily Racer. Practice runs count for all four — see reportRacerRun.
  racerRuns:     { mode: 'sum',  game: 'racer',    label: 'Daily Racer runs' },
  racerPurples:  { mode: 'sum',  game: 'racer',    label: 'purple sectors' },
  // 'best', because "three purples in one run" is a different thing from
  // three purples across three runs, and adding them up would say otherwise.
  racerPurpleRun:{ mode: 'best', game: 'racer',    label: 'purple sectors in one run' },
  // Purple counts toward this one as well — see reportRacerRun. They are the
  // same achievement at two strengths, and counting them apart made a perfect
  // run worth nothing here.
  racerGreens:   { mode: 'sum',  game: 'racer',    label: 'green or purple sectors' },
};

/**
 * Which game a challenge sends you to.
 *
 * `versus` is its own group rather than being folded into cards: "beat a real
 * person" can be satisfied in Golf, Five Crowns or Grand Prix, so it is not
 * the same errand as "play three card games" and pairing the two is not the
 * repetition this exists to prevent.
 */
export const gameOf = (challenge) => METRICS[challenge?.metric]?.game || null;

export const METRIC_IDS = Object.keys(METRICS);
export const isMetric = (id) => Object.hasOwn(METRICS, id);

/**
 * The catalogue, as target ladders rather than three hundred hand-written
 * lines.
 *
 * A challenge is a metric and a number, so writing them out longhand would be
 * three hundred near-identical rows where the only thing that varies is the
 * number — and the one property that actually matters, that a Hard is harder
 * than a Medium, would be spread across all of them for a person to check by
 * eye. As ladders it's structural: the tiers are in order because they're
 * written in order, and a test walks every one to prove it.
 *
 * EVERYTHING HERE FITS IN A DAY
 *
 * That is the constraint the top of each ladder is set against, not a round
 * number that looked hard. 40 Word Hunt rounds is about an hour; 60 golf
 * holes is ten rounds; 250 casino spins is a long sitting but a possible one.
 * Nothing asks for something you'd have to sleep on, because the reward
 * resets at midnight and an impossible challenge is just a dead row.
 *
 * WHY SOME METRICS SKIP TIERS
 *
 * An albatross is a once-in-a-hundred-rounds shot, so it exists at Hard and
 * nowhere else — "hole an albatross" as an Easy would be a challenge most
 * people fail every time it came round. Beating a real person needs a real
 * person, so it starts at Medium. A ladder left empty for a tier means the
 * metric has nothing honest to ask at that difficulty.
 */
const LADDERS = {
  whRounds: {
    text: n => `Finish ${n} Word Hunt round${n === 1 ? '' : 's'}`,
    uncommon: [1, 2, 3, 4, 5, 6, 7, 8], rare: [9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
    legendary: [20, 22, 24, 26, 28, 32, 36, 40],
  },
  whWords: {
    text: n => `Find ${n} words in Word Hunt`,
    uncommon: [8, 10, 12, 15, 18, 20, 25, 30, 35, 40], rare: [45, 55, 65, 75, 90, 105, 120, 140, 160],
    legendary: [200, 220, 240, 260, 300, 340, 390, 440],
  },
  whPoints: {
    text: n => `Score ${n.toLocaleString()} in a single Word Hunt round`,
    uncommon: [250, 500, 750, 1000, 1250, 1500, 2000, 2500, 3000, 3500], rare: [4000, 4500, 5500, 6500, 7500, 8500, 9500, 10500],
    legendary: [11000, 12000, 14000, 16000, 18000, 20000, 22000],
  },
  whLongWords: {
    text: n => `Find ${n} word${n === 1 ? '' : 's'} of 6 letters or more`,
    uncommon: [1, 2, 3, 4, 5, 6, 7, 8], rare: [9, 10, 11, 13, 15, 17, 20],
    legendary: [22, 24, 28, 32, 38, 45, 52],
  },
  whBestWord: {
    // Word scores double per letter, so the only reachable targets are the
    // powers themselves: 800 is a 6-letter word, 3,200 an 8-letter one.
    text: n => `Score ${n.toLocaleString()} on a single word`,
    uncommon: [200, 400], rare: [800, 1600],
    legendary: [3200],
  },
  golfHoles: {
    text: n => `Play ${n} holes of golf`,
    uncommon: [1, 2, 3, 4, 5, 6, 8, 10, 12, 15], rare: [18, 20, 22, 26, 30, 34, 40],
    legendary: [42, 48, 54, 60, 66, 72, 84],
  },
  golfPars: {
    text: n => `Make par or better on ${n} hole${n === 1 ? '' : 's'}`,
    uncommon: [1, 2, 3, 4, 5, 6, 7, 8], rare: [9, 10, 11, 13, 15, 17, 19],
    legendary: [20, 22, 26, 30, 34, 38, 42],
  },
  golfBirdies: {
    text: n => `Make ${n} birdie${n === 1 ? '' : 's'}`,
    uncommon: [1, 2, 3], rare: [4, 5, 6, 7, 8],
    legendary: [9, 10, 12, 14, 16, 20],
  },
  golfEagles: {
    text: n => `Make ${n} eagle${n === 1 ? '' : 's'}`,
    uncommon: [], rare: [1, 2],
    legendary: [3, 4, 5],
  },
  golfAlbatross: {
    text: n => (n === 1 ? 'Hole an albatross in golf' : `Hole ${n} albatrosses in golf`),
    uncommon: [], rare: [],
    legendary: [1, 2],
  },
  golfRounds: {
    text: n => `Finish ${n} round${n === 1 ? '' : 's'} of golf`,
    uncommon: [1, 2, 3], rare: [4, 5, 6, 7],
    legendary: [8, 10, 12, 14],
  },
  cardGames: {
    text: n => `Play ${n} card game${n === 1 ? '' : 's'}`,
    uncommon: [1, 2, 3, 4, 5, 6], rare: [7, 8, 9, 11, 13, 15],
    legendary: [16, 18, 21, 24, 28, 32],
  },
  cardWins: {
    text: n => `Win ${n} card game${n === 1 ? '' : 's'}`,
    uncommon: [1, 2, 3], rare: [4, 5, 6, 7, 8],
    legendary: [9, 10, 12, 14, 16, 18],
  },
  humanWins: {
    // Needs someone else online, so never an Easy.
    text: n => `Beat a real person ${n === 1 ? 'once' : `${n} times`}`,
    uncommon: [], rare: [1, 2, 3],
    legendary: [4, 5, 6, 8],
  },
  casinoPlays: {
    text: n => `Play ${n} rounds in the casino`,
    uncommon: [5, 8, 10, 12, 15, 20, 25, 30], rare: [40, 45, 55, 65, 75, 90, 110],
    legendary: [120, 140, 170, 200, 240, 300],
  },
  slotsSpins: {
    text: n => `Spin the slots ${n} times`,
    uncommon: [5, 8, 10, 12, 15, 20, 25], rare: [35, 40, 50, 60, 75, 90],
    legendary: [100, 120, 150, 180, 220, 260],
  },
  crapsRolls: {
    text: n => `Roll the dice ${n} times in Craps`,
    uncommon: [5, 8, 10, 12, 15, 20, 25], rare: [30, 35, 45, 55, 65, 80],
    legendary: [90, 100, 125, 150, 180, 220],
  },
  rouletteSpins: {
    text: n => `Spin the roulette wheel ${n} times`,
    uncommon: [5, 8, 10, 12, 15, 20, 25], rare: [30, 35, 45, 55, 65, 80],
    legendary: [90, 100, 125, 150, 180, 220],
  },
  // ── DAILY RACER ────────────────────────────────────────────────────────
  // EVERY TARGET HERE IS SET AGAINST FOUR RUNS. That is the real ceiling of a
  // Daily Racer day: one official run plus the three practice attempts the
  // game allows. A lap has three sectors, so twelve sectors is all anyone can
  // colour between two midnights, and nothing below asks for more.
  //
  // Practice counts for all of them — see reportRacerRun. It has to: the
  // official run is once a day, so a challenge keyed to it alone would be
  // unattemptable the moment it's used.
  racerRuns: {
    text: n => `Finish ${n} Daily Racer run${n === 1 ? '' : 's'} (practice counts)`,
    uncommon: [1, 2], rare: [3],
    legendary: [4],
  },
  // Purple is the whole field's best for that sector — everyone's time today,
  // your own included. Hardest thing in the game to ask for, so the ladder
  // stops well short of the twelve that are theoretically on offer: the first
  // run of an empty board can't produce one at all (there is no field to beat
  // yet), and a target only reachable by racing after other people is a
  // lottery on when you opened the app, not a challenge.
  racerPurples: {
    text: n => (n === 1 ? 'Set a purple sector in Daily Racer' : `Set ${n} purple sectors in Daily Racer`),
    uncommon: [1, 2], rare: [3, 4],
    legendary: [5, 6, 8],
  },
  // Three sectors to a lap, so three is both the ceiling and a perfect run.
  racerPurpleRun: {
    text: n => (n === 3
      ? 'Take all three sectors purple in a single run'
      : `Set ${n} purple sector${n === 1 ? '' : 's'} in a single run`),
    uncommon: [1], rare: [2],
    legendary: [3],
  },
  // Green is beating your OWN best today — the everyday version, and the one
  // that rewards sticking with a track. Twelve is every sector of every run
  // improved on the last, which is a real day's work but an honest one.
  //
  // A PURPLE COUNTS TOO, and the text says so. They are one achievement at two
  // strengths, and counting them apart meant a player who took all three
  // sectors purple made no progress here at all — a challenge that got harder
  // the better you drove. The ceiling is unchanged: three sectors across four
  // runs is still twelve however they are coloured.
  racerGreens: {
    text: n => `Set ${n} green sectors in Daily Racer (purple counts)`,
    uncommon: [3, 4, 5], rare: [6, 7, 8, 9],
    legendary: [10, 11, 12],
  },
};

/** How many of each difficulty the catalogue holds. */
export const CHALLENGES_PER_TIER = 108;

/**
 * The catalogue, expanded. Ids are `tier_metric_target`, which is unique by
 * construction and readable in the admin list.
 */
export const BASE_CHALLENGES = CHALLENGE_TIER_IDS.flatMap(tier =>
  Object.entries(LADDERS).flatMap(([metric, spec]) =>
    (spec[tier] || []).map(target => ({
      id: `${tier}_${metric}_${target}`,
      tier,
      metric,
      target,
      text: spec.text(target),
    }))));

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
 * Pick one challenge for `tier` on day `d`.
 *
 * A challenge shown inside the last NO_REPEAT_DAYS is not a candidate; of what
 * remains, the one that has gone longest without a turn wins, with a shuffle
 * seeded from the day settling ties. With a hundred-odd per difficulty the
 * QUEUE is what actually delivers that gap — the filter never binds today, and
 * stays because it says the promise out loud rather than leaving it to depend
 * on the pool staying far larger than the gap.
 *
 * `taken` is the set of games the day has already claimed. Excluding them is
 * what makes the three a day's worth of variety rather than three goes at Word
 * Hunt — with five games in every difficulty's pool it costs the queue almost
 * nothing, because the longest-unseen challenge in some other game is never
 * far down the list.
 *
 * The game filter STEPS ASIDE rather than failing if it would leave nothing.
 * An admin can retier the catalogue down to one game, and a day showing two
 * challenges and a gap is a worse outcome than a day that repeats a game.
 * Same reasoning as the seven-day filter directly below it.
 */
function pickOne(tier, pool, d, lastShown, taken) {
  const gapped = pool.length > NO_REPEAT_DAYS
    ? pool.filter(c => d - (lastShown.get(c.id) ?? -Infinity) > NO_REPEAT_DAYS)
    : pool;
  const fresh = gapped.filter(c => !taken.has(gameOf(c)));
  const candidates = fresh.length ? fresh : gapped;
  return shuffled(candidates, `${tier}#${d}`)
    .sort((a, b) => (lastShown.get(a.id) ?? -1) - (lastShown.get(b.id) ?? -1))[0];
}

/**
 * Every day's three, up to and including `day`.
 *
 * BUILT FOR ALL THREE DIFFICULTIES AT ONCE, which is the whole point: "no two
 * challenges from the same game" is a statement about the DAY, and three
 * queues drawing independently cannot make it — each one is picking correctly
 * and the day still comes out as Word Hunt three times. So the tiers are
 * walked in order within each day, and each sees what the ones before it took.
 *
 * Per difficulty the old rules are untouched: nothing shown in the last
 * NO_REPEAT_DAYS is a candidate, the longest-unseen of what remains wins, and
 * a day-seeded shuffle settles ties.
 */
function daysUpTo(pools, day) {
  const key = CHALLENGE_TIER_IDS.map(t => pools[t].map(c => c.id).join(',')).join('|');
  let state = rotations.get(key);
  if (!state) {
    if (rotations.size >= MAX_ROTATIONS) rotations.delete(rotations.keys().next().value);
    state = { days: [], lastShown: new Map() };
    rotations.set(key, state);
  }
  const { days, lastShown } = state;
  for (let d = days.length; d <= day; d++) {
    const taken = new Set();
    const picked = {};
    for (const tier of CHALLENGE_TIER_IDS) {
      const pool = pools[tier];
      if (!pool.length) { picked[tier] = null; continue; }
      const pick = pickOne(tier, pool, d, lastShown, taken);
      lastShown.set(pick.id, d);
      taken.add(gameOf(pick));
      picked[tier] = pick;
    }
    days.push(picked);
  }
  return days[day];
}

/**
 * Today's pick again, drawn differently — an admin resetting the day.
 *
 * Re-picked from the challenges NOT shown in the previous seven days, which
 * is the same candidate set the scheduled pick drew from, so a reset can't
 * hand back something people saw on Tuesday. What it drops is the
 * longest-unseen ordering: a deliberate reroll doesn't owe anyone the queue,
 * it owes them a different challenge.
 *
 * Derived from the picks array rather than the queue's own bookkeeping, so
 * the built history is left exactly as it was. Tomorrow carries on from the
 * schedule as though today had never been touched — a reset moves one day,
 * not the calendar.
 */
function rerollPick(tier, pool, days, day, nonce, taken) {
  const recent = new Set(days.slice(Math.max(0, day - NO_REPEAT_DAYS), day)
    .map(d => d[tier]).filter(Boolean).map(c => c.id));
  const unseen = pool.filter(c => !recent.has(c.id));
  // The day still has to hold three different games afterwards, so a reroll
  // is bound by the same rule the schedule is. Without this an admin could
  // reset a day into exactly the pile-up this is all here to avoid.
  const fresh = unseen.filter(c => !taken.has(gameOf(c)));
  const candidates = fresh.length ? fresh : (unseen.length ? unseen : pool);
  return shuffled(candidates, `${tier}#${day}#${nonce}`)[0];
}

/**
 * Today's three, keyed by difficulty: `{ uncommon, rare, legendary }`.
 *
 * A difficulty with an empty pool yields null rather than throwing — an admin
 * can retier every Hard challenge away, and a shop page that crashes is a
 * worse outcome than a day with two challenges.
 */
/**
 * Find one challenge by id, across every difficulty and including whatever an
 * admin has added or retiered. Used to turn a PINNED day (three ids stored the
 * first time anyone opened the app that day) back into challenges — see
 * resolveDayChallenges in challengeAdmin.js for why the day is stored at all.
 *
 * Returns null for an id the catalogue no longer has, which is the signal to
 * fall back to computing the day rather than rendering an empty row.
 */
export function challengeById(id, edits = {}) {
  if (!id) return null;
  for (const tier of CHALLENGE_TIER_IDS) {
    const found = challengePool(tier, edits).find(c => c.id === id);
    if (found) return found;
  }
  return null;
}

export function dailyChallenges(dateStr, edits = {}) {
  const day = Math.max(0, challengeDayIndex(dateStr));
  // A reset only applies to the day it was issued for; it expires on its own
  // at midnight rather than needing to be cleared, which is what stops a
  // forgotten reset quietly overriding the schedule for ever.
  const nonce = edits.rerollDate === dateStr ? String(edits.reroll || '') : '';
  const pools = Object.fromEntries(
    CHALLENGE_TIER_IDS.map(tier => [tier, challengePool(tier, edits)]));
  const scheduled = daysUpTo(pools, day);
  if (!nonce) return { ...scheduled };

  // A reroll redraws all three in order, so the replacements are held to the
  // same one-game-each rule as the schedule they are standing in for.
  const state = rotations.get(
    CHALLENGE_TIER_IDS.map(t => pools[t].map(c => c.id).join(',')).join('|'));
  const taken = new Set();
  const out = {};
  for (const tier of CHALLENGE_TIER_IDS) {
    if (!pools[tier].length) { out[tier] = null; continue; }
    const pick = rerollPick(tier, pools[tier], state.days, day, nonce, taken);
    taken.add(gameOf(pick));
    out[tier] = pick;
  }
  return out;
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
