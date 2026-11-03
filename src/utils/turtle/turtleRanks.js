/**
 * turtleRanks.js — what a rank is worth, what it costs, and the ladder past it.
 *
 * ── WHY IT IS NOT IN turtle.js ──────────────────────────────────────────────
 *
 * turtle.js was 1,849 lines against an 1,875 ceiling, more than twice the size
 * this repo splits a file at, and the ceiling had been raised once already to
 * fit a payout fix. Four unrelated reasons to change shared one file: a
 * balance tweak to these tables, a new road on the quest board, a lockpick
 * retune and a Firestore write-ordering fix all landed in the same place, and
 * the next bug fix was going to have to choose between the fix and the comment
 * that records the bug.
 *
 * This is the block that came out first because it is the block that can be
 * proved safe: IT IMPORTS NOTHING. The tracks, the rank multipliers, the cost
 * curve and the prestige ladder depend only on each other — rankAllowed needs
 * prestigeLevel, prestigeBlockedReason needs ranks and TRACKS — so they move
 * together and a finer cut would put a cycle back. A module with no imports
 * cannot be part of one.
 *
 * ── THE ONE THING TO KNOW BEFORE TOUCHING THE IMPORT ────────────────────────
 *
 * turtle.js computes the rules-mirror ceilings — MAX_STEAL, MAX_QUEST_HAUL,
 * MAX_ESCAPE, MAX_GRAND_HAUL, MAX_GRAND_ESCAPE, MAX_COLLECT, GRAND_COOLDOWN_S
 * — at module-evaluation time from FORTUNE_MULT[MAX_RANK - 1] and
 * PRESTIGE_MULT[MAX_PRESTIGE]. Those are the numbers turtleRules.test.js holds
 * equal to firestore.rules. ESM evaluates a dependency with no imports fully
 * before the importer's body runs, so a static import is safe; a lazy or
 * dynamic one would leave every ceiling NaN, and the rules mirror check would
 * be the only thing between that and a maxed player's claim being refused.
 *
 * Every name is re-exported from turtle.js, so no call site changed.
 */
// ── UPGRADES ────────────────────────────────────────────────────────────────

/** Every track runs 1..10. Rank 1 is where a new turtle starts, so a "level 1"
 *  turtle is unupgraded rather than broken. */
export const MAX_RANK = 10;

/**
 * The four tracks, and what each one actually does.
 *
 * Shell is the one worth explaining. Its real job — surviving capture, winning
 * fights — belongs to features that do not exist yet, and a track that does
 * nothing at all in v1 is a track nobody would buy and a promise we would be
 * asking players to take on faith. So it already has a job: every quest carries
 * a chance of a MISHAP, which cuts the haul, and Shell is what lowers it. When
 * capture arrives, the mishap becomes the capture roll and Shell keeps doing
 * exactly what it says.
 */
export const TRACKS = [
  { id: 'fortune', name: 'Fortune', icon: '💰', desc: 'Finds more coins — raises both the hourly trickle and every quest haul.' },
  { id: 'speed',   name: 'Speed',   icon: '⚡', desc: 'Travels faster, so every quest finishes sooner than the sign says.' },
  { id: 'shell',   name: 'Shell',   icon: '🛡️', desc: 'Tougher on the road — fewer mishaps, and fewer coins lost when one happens.' },
  { id: 'satchel', name: 'Satchel', icon: '🎒', desc: 'Carries more, so the trickle keeps running for longer before it fills up.' },
];

/**
 * What Fortune is worth, by rank. Hand-written rather than a formula because
 * the shape matters more than the elegance: it is nearly flat early, so the
 * first upgrades feel affordable, and steep late, so a maxed turtle is a
 * genuine achievement rather than an inevitability.
 *
 * ×50 at rank 10 is what carries a turtle from about 2,000 coins a day to
 * about 100,000 — the range chosen deliberately against the rest of the
 * economy: a starting turtle is worth roughly a good golf round, and a maxed
 * one is still a tenth of the daily gambling cap.
 */
export const FORTUNE_MULT = [1, 1.6, 2.5, 4, 6.5, 10, 16, 25, 38, 50];

/** How much of a quest's posted length Speed removes: nothing at rank 1, a
 *  third at rank 10. Applied to the ADVERTISED length, so the card can always
 *  show what it will really take. */
export const SPEED_CUT = [0, 0.04, 0.08, 0.12, 0.16, 0.2, 0.23, 0.26, 0.29, 0.32];

/** Hours of trickle the satchel holds before it is full and the turtle stops
 *  earning. Six hours at rank 1 means a starting player genuinely has to check
 *  in twice a day; a full day at rank 10 means a maxed one does not. */
export const SATCHEL_HOURS = [6, 8, 10, 12, 14, 16, 18, 20, 22, 24];

/**
 * Chance a quest ends in CAPTURE, by Shell rank, scaled by how rough the tier
 * is. These were the mishap odds in v1 and they are unchanged — capture is
 * simply what a mishap turned out to BE, which is why Shell still means
 * exactly what its description says and none of the balance had to move.
 */
export const MISHAP_CHANCE = [0.30, 0.27, 0.24, 0.21, 0.18, 0.15, 0.12, 0.09, 0.06, 0.04];

/** Kept for the v1 lines already written to the coin log, and for the one case
 *  capture cannot cover — see resolveQuest. */
export const MISHAP_LOSS = [0.5, 0.47, 0.44, 0.41, 0.38, 0.35, 0.32, 0.28, 0.24, 0.2];

/**
 * The cost of the NEXT rank, indexed by current rank (1-based).
 *
 * About 2.5 million to max one track and ten million for all four. That is the
 * point of upgrades costing coins rather than a quest-only currency: this game
 * would otherwise be a pure faucet, and the Coin Tracker would show it
 * inflating the economy from the day it shipped. Ten million of sink is what
 * makes a turtle roughly self-financing over its life instead of a printer.
 */
/**
 * WHAT A RANK COSTS, and why these numbers came down by twenty-five times.
 *
 * The first curve totalled ten million coins across all four tracks, which
 * measured out at a HUNDRED AND SEVENTY-SEVEN DAYS of turtle income to reach
 * prestige. Nobody was ever going to do that. Meanwhile a player sitting on
 * ten million from the casino bought the entire tree in one sitting — so the
 * same game was either a six-month grind or a five-minute purchase, decided
 * entirely by how rich you already were before you started.
 *
 * These are set against a stopwatch: simulated against the real income curves,
 * a player who keeps his turtle working reaches his first prestige in about
 * seven days. That is the target, and RANK_GATE below is what stops coins from
 * elsewhere buying past it.
 */
export const UPGRADE_COST = [100, 220, 480, 1040, 2320, 5200, 11400, 25000, 54800];

/**
 * WHAT A RANK ALSO COSTS: proof the turtle did the work.
 *
 * Coins alone cannot gate this game, because coins are fungible. Golf pays,
 * Word Hunt pays, the casino pays up to a million a day — so any price that a
 * dedicated turtle-keeper can meet in a week is a price a casino player can
 * meet before breakfast, and any price high enough to stop them is one that
 * takes half a year to earn honestly. There is no coin number that solves it.
 *
 * So a rank needs BOTH: the coins, and enough brought home BY THIS TURTLE.
 * `lifetime` already counts exactly that, it is already bounded on every write
 * that moves it, and it cannot be bought — the only way to raise it is to send
 * him out and bring him back.
 *
 * These thresholds are drawn from a real player's own curve, so an honest
 * keeper is never held up by them for long: simulated, he spends about five
 * days waiting on coins and two on the gate. What it does do is flatten the
 * advantage of being rich — with a billion in the bank the same climb takes
 * 5.6 days instead of 7.1, rather than none at all.
 *
 * They scale with prestige, so each time round asks for more than the last.
 * That is what keeps the ladder a commitment instead of a formality once your
 * turtle is earning properly.
 */
export const RANK_GATE = [130, 650, 1900, 4500, 10000, 22000, 49000, 110000, 240000];

/** The most brought-home coins any rank asks for, at this prestige. Mirrored
 *  by the rules, so the two must agree or an honest upgrade is refused. */
export const rankGate = (rank, prestige = 0) =>
  (RANK_GATE[Math.max(0, Math.min(RANK_GATE.length - 1, rank - 2))] || 0)
    * (Math.max(0, Math.floor(prestige)) + 1);

/**
 * The highest rank this turtle has earned the right to buy.
 *
 * Applied to every track at once rather than per-track: the gate is about how
 * much work the TURTLE has done, not which upgrade you happen to be looking
 * at, and a per-track version would let somebody funnel everything into
 * Fortune and reach rank 10 in a day.
 */
export function rankAllowed(t) {
  const lifetime = Math.max(0, Math.round(t?.lifetime || 0));
  const p = prestigeLevel(t);
  let rank = 1;
  for (const gate of RANK_GATE) { if (lifetime >= gate * (p + 1)) rank++; }
  return Math.min(MAX_RANK, rank);
}

/** Why an upgrade is unavailable, or null if it is fine. A REASON rather than
 *  a boolean, because "locked" with no explanation is the fastest way to make
 *  a player think the game is broken. */
export function upgradeBlockedReason(t, trackId, coins) {
  const rank = clampRank(t?.[trackId]);
  const cost = upgradeCost(rank);
  if (cost === null) return 'Already at the top';
  if (rank + 1 > rankAllowed(t)) {
    const need = rankGate(rank + 1, prestigeLevel(t));
    return `${Math.round(need - (t?.lifetime || 0)).toLocaleString()} more brought home`;
  }
  if (coins !== undefined && coins < cost) return `Needs ${cost.toLocaleString()}`;
  return null;
}

export const upgradeCost = (rank) => (rank >= MAX_RANK ? null : UPGRADE_COST[rank - 1]);

/**
 * PRESTIGE — max him out, start him over, keep something forever.
 *
 * A maxed turtle had nowhere left to go, and that is the thing every piece of
 * feedback about this game kept circling. This is the answer: once all four
 * tracks are at ten, he can be sent back to rank one in exchange for a
 * permanent multiplier on everything he earns.
 *
 * THE LENGTH OF THE LADDER IS A SECURITY DECISION AS MUCH AS A DESIGN ONE.
 *
 * Every ceiling the security rules enforce is derived from what a legitimate
 * maxed turtle can earn — a collection, a haul, a rescue, a stolen satchel.
 * So anything that raises a legitimate maximum raises what a FORGED claim can
 * mint, for everybody. An unlimited compounding multiplier would mean those
 * ceilings had to rise without limit, which is the same as having no ceilings.
 *
 * That is why the number that matters is not the level count but the TOP
 * MULTIPLIER. The ladder going 5 -> 25 -> 50 -> 500 cost almost nothing on its
 * own, because the rungs got more numerous rather than richer; the top going
 * 3.5x -> 15x is the expensive change, and it was made deliberately and
 * separately. Every turtle ceiling in firestore.rules is 4.29x what it was,
 * and that is 4.29x more that a forged claim can mint. See PRESTIGE_MULT for
 * the arithmetic and what it buys.
 */
export const MAX_PRESTIGE = 10000;

/**
 * LEVELS 0-50, EXACTLY AS THEY HAVE ALWAYS BEEN. Index 0 is a turtle who has
 * never prestiged. Everything past 50 is generated from these — see ladderTo
 * below — and these are literals because they are what players have already
 * climbed, and a number somebody earned is not a thing to recompute.
 *
 * THE FIRST TWENTY-SIX ENTRIES ARE UNTOUCHED, deliberately, and the rule that
 * makes them so is the same one that protected the first six when this went
 * from five levels to twenty-five: a ladder that got longer must not quietly
 * restate what somebody already climbed.
 *
 * ── WHICH IS WHY FIFTY LEVELS COULD NOT KEEP THE OLD TOP ────────────────────
 *
 * The obvious way to double the ladder is to re-space it — fifty smaller steps
 * between 1 and 2.63 — and that is wrong here, because it is a pay cut. A
 * turtle sitting at prestige 20 earns 2.46x today; re-spaced, level 20 pays
 * about 1.9x and they would have to climb twenty more levels to get back to
 * what they already had. Nobody would read that as more to chase.
 *
 * So 0-25 stay exactly where they were and 26-50 continue past them, which
 * necessarily moves the top: 2.63x becomes 2.902x. That is 10.3% more, and it
 * is not free — every turtle ceiling in firestore.rules is this number times a
 * maxed turtle, so it is also 10.3% more that a FORGED claim could mint. The
 * ceilings below are DERIVED from this array rather than typed, so they moved
 * with it, and a test checks the rules carry the same derived figures.
 *
 * From there it keeps rising and keeps SLOWING, and never speeds up again: the
 * new steps start at 0.029 — just under the old curve's last step, so the join
 * is not a jump — and decay to 0.002 by level fifty. Getting that wrong is easy
 * and invisible; a ladder whose rungs get further apart is a ladder that pays
 * most for being near the top, which is the opposite of the intent, so a test
 * walks every step and checks each one is both absolutely no larger and
 * proportionally smaller than the last.
 */
const CLIMBED = [
  1, 1.25, 1.45, 1.6, 1.7, 1.75,
  1.80, 1.85, 1.90, 1.95, 2.00, 2.05,
  2.10, 2.15, 2.20, 2.25, 2.30,
  2.34, 2.38, 2.42, 2.46, 2.50, 2.54,
  2.57, 2.60, 2.63,
  // 26-50. Three decimals because two cannot express a step this small
  // without either stalling (a rung worth nothing) or jumping.
  2.659, 2.685, 2.709, 2.731, 2.751,
  2.769, 2.785, 2.799, 2.812, 2.824,
  2.834, 2.843, 2.851, 2.858, 2.865,
  2.871, 2.876, 2.881, 2.885, 2.889,
  2.892, 2.895, 2.898, 2.900, 2.902,
];

/**
 * ── 51 TO 500, AND WHY THEY ARE GENERATED RATHER THAN TYPED ─────────────────
 *
 * Four hundred and fifty more literals would be four hundred and fifty more
 * chances to fat-finger a digit into a rung that pays more than the one above
 * it — which is the one shape of mistake this ladder must not have, and the
 * one a reader cannot spot in a wall of numbers. The steps are a rule, so the
 * rule is what is written down.
 *
 * ── IN THOUSANDTHS, ON PURPOSE ──────────────────────────────────────────────
 *
 * The steps are integers and the values are divided down at the end, because
 * adding 0.027 to a float four hundred and fifty times does not give 15 — it
 * gives 14.999999999999872 and a table full of numbers like 6.952000000000004.
 * Worse, the rounding drift can make one step measure larger than the one
 * before it, which the invariant test reads as a ladder that speeds up when
 * the intent was no such thing.
 *
 * ── THE TOP IS 262x NOW, AND THE LADDER IS 10,000 RUNGS ────────────────────
 *
 * "Increase the turtle to the max level of 10000."
 *
 * There were two ways to do that and they are not the same feature. The
 * ladder could keep its 15x top and spread it over twenty times as many
 * rungs — ten thousand levels to climb, every ceiling below untouched — or
 * every new rung could be worth what a rung is worth now, which lands the top
 * at 262x and multiplies every turtle ceiling in firestore.rules by 17.5.
 *
 * THE SECOND WAS CHOSEN, WITH THE PRICE NAMED FIRST. What it buys is a turtle
 * that earns seventeen times what a maxed one earned yesterday. What it costs
 * is in the section below, and it is the largest number in the game by a very
 * long way.
 *
 * Levels already climbed are untouched: 100 still pays 4.252 and 500 still
 * pays exactly 15. Extending the top must never re-price somebody's current
 * level, which is also why the generator appends rather than rebuilds.
 *
 * ── THE 15x SEAM, AND THE INVARIANT IT COST ────────────────────────────────
 *
 * Asked for directly: "can we make it so that the multi max will be 15x when
 * someone hits level 500?" It could not be done the way the ladder was built,
 * and the reason is worth keeping because it is the whole design in one line.
 *
 * The old contract was that a step may never be BIGGER than the one before it.
 * Level 50's step is 0.002, so under that rule nothing past it could exceed
 * 0.002, and four hundred and fifty of those land the top at 3.802 AT THE
 * VERY MOST. 15x needs 12.098 spread over 450 rungs — 0.027 each, THIRTEEN
 * TIMES level 50's step. There is no arrangement of shrinking rungs that gets
 * there; the rule and the request cannot both hold.
 *
 * So the rule gives, in exactly one place. Level 51 is a JUMP — 0.002 to
 * 0.027 — and every step after it shrinks again, 0.027 down to 0.026. That
 * jump is the seam where the old ladder ends and the new one starts, and the
 * invariant test does not simply excuse it: it pins the violating level to
 * BE 51 and nothing else, so a second jump anywhere is still a failure.
 *
 * ── WHAT DID NOT GIVE, WHICH MATTERS MORE ───────────────────────────────────
 *
 * "Diminishing returns" was never really about the absolute step. It is about
 * a rung being worth proportionally LESS than the one below it — and that
 * still holds at every level including the seam: the first new rung is worth
 * 0.93% of what the turtle already earns, the last is worth 0.17%. The ladder
 * still pays best at the bottom, which is what that rule was protecting.
 *
 * ── AND WHAT IT COSTS, WHICH IS NOT PAID HERE ───────────────────────────────
 *
 * Every turtle ceiling in firestore.rules is derived from
 * PRESTIGE_MULT[MAX_PRESTIGE], so all of them are 262/15 = 17.5x what they
 * were at 500 rungs, which were themselves 4.29x what they were before that:
 * a collection 450,000 -> 7,860,000, a quest haul and a battle 1,125,000 ->
 * 19,650,000, an escape 6,750,000 -> 117,900,000, a grand rescue 13,500,000
 * -> 235,800,000. Those are not what a turtle earns, they are what a FORGED claim
 * could mint before the server refuses it, and they are now the largest
 * numbers in the game by a distance — for comparison, the whole casino is
 * capped at 1,000,000 a day. That is the price of 15x, it was named before it
 * was paid, and the rate limits in front of each clause are what stop it being
 * paid repeatedly. The literals in the rules are not typed from this comment;
 * the drift test in turtle.test.js reads them back out and fails if they and
 * this array disagree.
 *
 * ── AND WHAT A RUNG IS ACTUALLY WORTH NOW ───────────────────────────────────
 *
 * 0.027 on a turtle earning 2,000 an hour is 54 coins an hour, and the ladder
 * climbs through 4.25x at level 100, 6.95x at 200 and 12.35x at 400. Every
 * rung past 50 is worth twenty-seven times what it was worth when this went to
 * 500 rungs at 3.5x, which is the point: the levels were already there, and
 * now they pay for themselves.
 */
function ladderTo(climbed, top) {
  const thousandths = climbed.map(m => Math.round(m * 1000));
  for (let level = climbed.length; level <= top; level++) {
    // 398 rungs of 0.027 then the rest at 0.026. The first 450 of those land
    // level 500 on exactly 15.000, which is what it has always paid and must
    // keep paying; the 9,500 after it continue at 0.026 and land 10,000 on
    // exactly 262.000. The bigger steps come first so that everything after
    // the seam still shrinks.
    thousandths.push(thousandths[thousandths.length - 1] + (level <= 448 ? 27 : 26));
  }
  return thousandths.map(v => v / 1000);
}

/**
 * Indexed by prestige level, so PRESTIGE_MULT[0] is a turtle who has never
 * done it.
 */
export const PRESTIGE_MULT = ladderTo(CLIMBED, MAX_PRESTIGE);

/**
 * THE MILESTONE BONUSES — the biggest single payouts in the game.
 *
 * Asked for as a ladder of its own: 25 million at level 100, 50 at 200, 100 at
 * 300, 150 at 400 and 250 at 500. Claimed in order that is 575,000,000 coins
 * across a full climb, which is worth writing down because it dwarfs
 * everything else here — the whole casino is capped at a million a day and the
 * grand slots jackpot tops out at twenty-five.
 *
 * ── WHY THIS ONE CAN LIVE ON THE CLIENT WHEN THE JACKPOT COULD NOT ──────────
 *
 * The jackpot moved to a Cloud Function because a rate limit "cannot tell a
 * forged five diamonds from a real one" — the thing that decides the prize is
 * invisible to the rules, so all a rule could do was let one through per day
 * and hope.
 *
 * Nothing here is invisible. The prize is decided by the turtle's PRESTIGE
 * LEVEL, which lives on a document the rules can read and which they already
 * govern: isTurtlePrestige only lets it rise by one, only from four tracks at
 * rank ten, and each of those ranks is gated on coins this turtle actually
 * brought home (rankGate, which itself scales with the level). Level 100 is
 * not a number a client can assert — it is a hundred full climbs the rules
 * watched happen.
 *
 * So the bound is the one placement prizes already use: a WATERMARK on the
 * player's own document that must strictly advance, which makes each milestone
 * payable exactly once, plus the amount pinned to the milestone and the level
 * checked against the turtle. Not "add a check" — add a bound.
 *
 * THE KEYS ARE THE LEVELS, and the rule repeats these numbers as literals
 * because a rule cannot import. prestigeBonusRules.test.js reads them back out
 * of firestore.rules and fails if the two drift.
 */
export const PRESTIGE_BONUS = {
  100: 25000000,
  200: 50000000,
  300: 100000000,
  400: 150000000,
  500: 250000000,
};

/** The milestone levels, low to high. */
export const BONUS_LEVELS = Object.keys(PRESTIGE_BONUS).map(Number).sort((a, b) => a - b);

/**
 * The next milestone this turtle has earned and not been paid for, or null.
 *
 * `paidThrough` is the watermark on the user document. Deliberately returns
 * the LOWEST unpaid one rather than the highest reached: they are claimed in
 * order, one write each, so a player who was offline for two of them collects
 * both rather than losing the first. The rules do not require that order —
 * they only require the watermark to advance — but skipping one forfeits it,
 * so the client must never be the reason somebody skips.
 */
export function nextPrestigeBonus(level, paidThrough = 0) {
  const reached = Math.max(0, Math.floor(Number(level) || 0));
  const paid = Math.max(0, Math.floor(Number(paidThrough) || 0));
  const at = BONUS_LEVELS.find(l => l > paid && l <= reached);
  return at ? { level: at, coins: PRESTIGE_BONUS[at] } : null;
}

/**
 * The next milestone AHEAD of this level — the one to climb towards, rather
 * than the one owing. Used for the single line on the panel that gives a
 * player something to aim at without listing the ladder to its end.
 */
export function upcomingPrestigeBonus(level) {
  const reached = Math.max(0, Math.floor(Number(level) || 0));
  const at = BONUS_LEVELS.find(l => l > reached);
  return at ? { level: at, coins: PRESTIGE_BONUS[at] } : null;
}

export const prestigeLevel = (t) =>
  Math.min(MAX_PRESTIGE, Math.max(0, Math.floor(Number(t?.prestige) || 0)));

/** What everything he earns is multiplied by. */
export const prestigeMult = (t) => PRESTIGE_MULT[prestigeLevel(t)];

/**
 * THE TURTLE'S FOUR TRACKS, AND NOTHING ELSE.
 *
 * This used to require the tiger's claws at ten as well, on the reasoning that
 * the hunt is half of a two-limbed game and a prestige ignoring it is a
 * milestone for one limb. That reasoning is fine and it still cost players a
 * day of confusion, because NOTHING ELSE IN THE GAME AGREED WITH IT.
 *
 * The rules page said "once every track is at rank 10, you can send him round
 * again". The button said "Needs every track at rank 10". Only the gate knew
 * about the claws — so a player maxed all four tracks, read a button telling
 * them to do the thing they had just done, and had no way to discover what was
 * actually missing. Three descriptions of one rule, and the one nobody could
 * read was the one enforcing it.
 *
 * The fix could have gone either way: name the claws everywhere, or drop them.
 * Dropped, because that is what every piece of copy already promised and what
 * players had already been told to expect. The hunt keeps its own prestige.
 *
 * `prestigeBlockedReason` below is the other half — every remaining way this
 * can be false now says so out loud, so a gate can never quietly disagree with
 * its button again.
 */
export function canPrestige(t) {
  return prestigeBlockedReason(t) === null;
}

/** Why he cannot go round again, or null if he can. */
export function prestigeBlockedReason(t) {
  if (!t) return 'No turtle yet';
  if (t.quest) return 'Bring him home first';
  if (prestigeLevel(t) >= MAX_PRESTIGE) return 'The whole ladder is climbed';
  const r = ranks(t);
  const short = TRACKS.filter(track => r[track.id] < MAX_RANK);
  if (short.length) {
    return short.length === 1
      ? `${short[0].name} is not at rank ${MAX_RANK} yet`
      : `${short.length} tracks are not at rank ${MAX_RANK} yet`;
  }
  return null;
}

/**
 * The tiger's three claws and its prestige, read off the same document.
 *
 * Deliberately NOT imported from utils/tiger: that module pulls in Firestore
 * and this one is the model every rules test and Monte Carlo loads. The field
 * names are the contract between them, and a test holds the two to it.
 */
export const huntRanks = (t = {}) => ({
  power: clampRank(t.huntPower),
  speed: clampRank(t.huntSpeed),
  fury: clampRank(t.huntFury),
});

export const huntPrestigeOf = (t) => Math.max(0, Math.floor(Number(t?.huntPrestige) || 0));

/** What the NEXT prestige would be worth, or null at the top of the ladder. */
export function nextPrestige(t) {
  const lvl = prestigeLevel(t);
  if (lvl >= MAX_PRESTIGE) return null;
  return { level: lvl + 1, mult: PRESTIGE_MULT[lvl + 1], from: PRESTIGE_MULT[lvl] };
}

export const ranks = (t = {}) => ({
  fortune: clampRank(t.fortune),
  speed: clampRank(t.speed),
  shell: clampRank(t.shell),
  satchel: clampRank(t.satchel),
});

/** Exported for the sibling that clamps a shell rank in the lockpick maths and
 *  for turtle.js itself; deliberately NOT re-exported from turtle.js, where it
 *  was never public. */
export function clampRank(r) {
  const n = Math.floor(Number(r) || 1);
  return Math.min(MAX_RANK, Math.max(1, n));
}

/** Fortune's multiplier for a rank. Shared by the trickle and the hauls, so
 *  the one upgrade everybody buys first improves everything at once. */
export const fortuneMult = (rank) => FORTUNE_MULT[clampRank(rank) - 1];
