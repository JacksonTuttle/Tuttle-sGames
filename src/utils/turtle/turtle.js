/**
 * turtle.js — Turtle Traveler Tycoon: the numbers and the rules of the game.
 *
 * Your turtle earns while you are away, and goes on quests that pay more and
 * risk more. This file is the whole model: rates, upgrade curves, quest tiers,
 * costs, and the Firestore reads and writes. The screen renders it and decides
 * nothing.
 *
 * WHERE THE STATE LIVES: turtles/{uid}, not on the user doc.
 *
 * The user doc is already the most rule-guarded object in the app — every
 * write to it walks a dispatcher of thirty-odd clauses, and that dispatcher has
 * twice run into Firestore's hard 1000-expression evaluation budget this month.
 * Hanging a whole game off it would have meant every golf hole and every slots
 * spin paying the cost of turtle validation. A separate document is judged by
 * its own small ruleset and cannot slow anything else down.
 *
 * The one thing that must stay on the user doc is `coins`, because that is
 * where coins live. So a collection or a quest claim is TWO writes: the turtle
 * doc changes, and the balance moves. Rules cannot bind those together — the
 * same limit the marketplace is built around — so each is bounded on its own,
 * and the bound that matters is on the coins.
 *
 * TIME IS THE SERVER'S, NOT THE PHONE'S
 *
 * A quest that takes between two and twenty-four hours is only a quest if the
 * clock is honest. Every timestamp here is `serverTimestamp()`, and a quest's
 * `endsAt` is required by the rules to be exactly `request.time + the tier's
 * length` — so a client cannot start a 24-hour quest that ends a second later,
 * and cannot claim one early by moving the phone's clock forward. That check is
 * the single most important line in the whole feature.
 */
import {
  doc, deleteDoc, getDoc, setDoc, updateDoc, onSnapshot, serverTimestamp, increment,
  collection, query, where, limit, getDocs, addDoc, arrayUnion, writeBatch,
} from 'firebase/firestore';
import { db } from '../../firebase';
import { isGuest } from '../social/guest';
import { logCoins } from '../economy/coinLog';
import { rollChest, tokensAvailable, hasCosmetic, RARE_COSMETICS } from './turtleRewards';
import { spinBlockedReason, rushedQuestMs } from './turtleSpin';
import { artifactBlockedReason, stampField, artifactById } from './turtleArtifacts';
import {
  guardMult, hardinessMult, wayfindingMult, nerveMult, MISHAP_FLOOR,
} from '../economy/gearStats';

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
 * THE ESCAPE — what freeing him is worth, as a multiple of the haul he was
 * carrying, per tier.
 *
 * This is the "double, triple, or even millions" the game was pitched on, and
 * it is deliberately multiplied against the HAUL rather than against your bank
 * balance. Tripling a balance would mean a player sitting on fifty million
 * winning a hundred million from one lucky tap, and the Coin Tracker would
 * show the economy inflating that same evening. Against the haul it scales
 * with how well the turtle is doing, which is the thing you actually invested
 * in: a maxed turtle on a Great Voyage is carrying 75,000, and six times that
 * is 450,000 from a single rescue.
 *
 * The long roads pay the big multiples because they are also the ones most
 * likely to end in capture. Risk and reward move together or the choice on the
 * quest board is not a choice.
 */
export const ESCAPE_MULT = {
  short: 2, reef: 2.5, day: 3, trade: 3.5, long: 4, deep: 5, epic: 6,
  // THE GRAND ROADS GET THE SMALLEST MULTIPLE IN THE GAME, and that inversion
  // is the entire risk design rather than an oversight.
  //
  // The multiple rises with length everywhere else because capture is rare and
  // a rescue should be worth chasing. On a road where a maxed turtle is taken
  // more than half the time, a six-times multiple would make being captured
  // BETTER than a clean run — the player would be hoping for the thing that is
  // supposed to frighten them, and "super high risk" would mean a jackpot with
  // extra steps.
  //
  // At two, with a lock this narrow, a capture is roughly break-even when you
  // pick your way out and a total loss when you do not. That is what makes the
  // haul itself the prize and the road itself the gamble.
  odyssey: 2, sunless: 2, leviathan: 2,
};

/**
 * How much of that multiple you actually keep, by how many locks you fumbled.
 *
 * Escaping cleanly is worth the full multiple; scraping out on your last life
 * still beats the ordinary haul. That floor is the point — a rescue you barely
 * survived should never be worse than not being captured at all, or the whole
 * event reads as a punishment with extra steps.
 *
 * The worst grade is 0.55 rather than something harsher because of the SHORT
 * trip: its multiple is only 2, and at 0.35 a scraped rescue paid 0.7x the
 * haul — LESS than simply not being caught. Every grade has to clear 1.0 when
 * multiplied by the smallest multiple, and that is what sets this floor.
 */
export const ESCAPE_GRADE = [1, 0.7, 0.55];

/** Locks to pick, and lives to do it with. Three of each: enough to build
 *  tension, short enough to play one-handed in under half a minute. */
export const ESCAPE_LOCKS = 3;
export const ESCAPE_LIVES = 3;

/**
 * How wide the target zone is, as a fraction of the bar.
 *
 * Shrinks with each lock and widens with Shell — so the track that stops him
 * being caught also helps him get out, which is what makes it feel like one
 * upgrade rather than two unrelated ones. The floor is generous enough that a
 * rank-1 turtle's third lock is still winnable; a minigame you cannot beat
 * without upgrades is a paywall, not a game.
 *
 * RETUNED, because it was free. The widths below used to be [0.30, 0.22, 0.16]
 * against slower sweeps, which gave a mid-Shell turtle well over half a second
 * of green on the first lock — but the width was never really the problem (see
 * escapeZoneAt). These are tighter to match the target no longer sitting still,
 * and Shell buys proportionally more than it used to, because being good at the
 * minigame and being invested in the turtle should both be ways through it.
 */
export function escapeZone(lockIndex, shellRank, equipped, lockScale = 1) {
  const base = [0.22, 0.16, 0.115][Math.min(lockIndex, 2)];
  // Nerve widens the target. Under the SAME ceiling Shell is under, which is
  // the whole reason gear can touch this at all: a lock that fills the bar is
  // not a minigame, and the escape pays a MULTIPLE of the haul.
  //
  // `lockScale` narrows it, and only the grand roads pass one. Their capture
  // chance alone would not make them risky — a maxed turtle picks an ordinary
  // lock most times, so being taken would just be a detour. Narrowing the
  // target is what turns a high capture chance into a real chance of coming
  // home with nothing.
  return Math.min(0.45,
    base * (1 + (clampRank(shellRank) - 1) * 0.075) * nerveMult(equipped))
    * Math.max(0.1, Number(lockScale) || 1);
}

/** How fast the needle sweeps, in full passes per second. */
export function escapeSpeed(lockIndex) {
  return [0.72, 0.88, 1.05][Math.min(lockIndex, 2)];
}

/**
 * MOVE THE NEEDLE, and the reason this is a function rather than four lines
 * inside the animation loop.
 *
 * Two places need the needle's position and they must agree exactly: the frame
 * loop that draws it, and the tap that judges whether you were in the green.
 * While the loop owned the arithmetic, the tap could only read whatever the
 * last frame happened to leave behind — up to a frame stale, which is a sixth
 * of the window on the hardest lock. One function, two callers, no drift; the
 * same argument this file already makes about the target zone.
 *
 * IT REFLECTS OFF THE WALLS rather than clamping to them. Clamping parked the
 * needle exactly on 0 or 1 for the leftover slice of a frame, which is a
 * fraction of a beat where the needle is not where a constant sweep says it
 * should be — small, but this is a game about exactly where the needle is.
 */
export function advanceNeedle(pos, dir, speed, dt) {
  let p = pos + dir * speed * dt;
  let d = dir;
  // A loop rather than a single test: a backgrounded tab can hand back a large
  // dt, and one bounce would leave the needle off the bar.
  while (p > 1 || p < 0) {
    if (p > 1) { p = 2 - p; d = -1; }
    if (p < 0) { p = -p; d = 1; }
  }
  return { pos: p, dir: d };
}

/** How close to a wall the target may be placed. */
export const ESCAPE_MARGIN = 0.06;

/**
 * WHERE the target sits, from a roll in [0, 1].
 *
 * THIS IS THE FIX FOR "THE LOCKPICK IS TOO EASY", and the width was never the
 * real culprit. The zone used to be dead centre — every lock, every attempt,
 * forever. A needle sweeping at a constant speed between two walls is at the
 * midpoint at a perfectly predictable moment, so the entire minigame could be
 * played on rhythm, with your eyes shut, on the beat. No amount of narrowing a
 * target fixes a target you do not have to look at.
 *
 * So it moves. The skill becomes timing something you have to actually watch,
 * which is the game the bar always looked like it was offering.
 *
 * The margin keeps it off both walls, and that is not cosmetic: a zone flush
 * against an end is EASIER than one in open bar, because the needle turns
 * around inside it and sweeps back through it immediately. The one placement
 * that must never be free is the one at the edge.
 */
export function escapeZoneAt(lockIndex, shellRank, roll = 0.5, equipped, lockScale = 1) {
  const width = escapeZone(lockIndex, shellRank, equipped, lockScale);
  const room = 1 - width - 2 * ESCAPE_MARGIN;
  // A zone too wide to place with margins is centred rather than shoved off
  // the end. Not reachable with today's numbers; it stays because the numbers
  // above are meant to be tuned.
  if (room <= 0) {
    const lo = Math.max(0, (1 - width) / 2);
    return { lo, hi: Math.min(1, lo + width), width };
  }
  const r = Math.min(1, Math.max(0, Number(roll) || 0));
  const lo = ESCAPE_MARGIN + r * room;
  return { lo, hi: lo + width, width };
}

/** What a finished escape pays: the haul, times the tier's multiple, times
 *  how cleanly it was done. */
export function escapeReward(tier, turtle, misses) {
  const grade = ESCAPE_GRADE[Math.min(misses, ESCAPE_GRADE.length - 1)];
  return Math.round(questHaul(tier, turtle) * (ESCAPE_MULT[tier.id] || 2) * grade);
}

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

// ── QUESTS ──────────────────────────────────────────────────────────────────

/**
 * The four lengths, and what each is worth at Fortune 1.
 *
 * The hauls are set so every tier pays about the same per hour — a 24-hour trip
 * is worth roughly twelve 2-hour trips — with a small bonus for the long ones.
 * That is on purpose: the long quests should be for people who cannot check in
 * often, not a strictly better choice that makes the short ones pointless. What
 * really separates them is risk, which rises with length.
 */
export const QUEST_TIERS = [
  { id: 'short',  name: 'Short Trip',   hours: 2,  haul: 100,  risk: 0.7,  icon: '🌿',
    desc: 'A morning on the reef. Home before lunch.' },
  // ROADS MARKED `found` ARE NOT ON THE BOARD until he turns them up on a trip
  // — see knownTiers and findRoad. They slot BETWEEN the four he starts with
  // rather than beyond them, and that is the point of where their numbers sit:
  // every haul here is under the Great Voyage's and every length is inside the
  // two-to-twenty-four-hour window the security rules already allow. So the
  // board gets wider and the choices get finer WITHOUT moving a single ceiling
  // — and a ceiling that moves has to move in firestore.rules too, for
  // everybody, forever.
  //
  // In ascending order, like the four originals, because the order here is the
  // order they are read in and a catalogue that jumps about is one somebody
  // will eventually mis-tune.
  { id: 'reef',   name: 'Reef Run',     hours: 4,  haul: 240,  risk: 0.85, icon: '🐠',
    desc: 'Shallow water and easy pickings. Back before the tide turns.', found: true },
  { id: 'day',    name: 'Day Journey',  hours: 6,  haul: 380,  risk: 1.0,  icon: '🏝️',
    desc: 'Out past the sandbar and back by evening.' },
  { id: 'trade',  name: 'Trade Winds',  hours: 8,  haul: 520,  risk: 1.15, icon: '⛵',
    desc: 'Out with the merchants. Good company, watchful eyes.', found: true },
  { id: 'long',   name: 'Long Haul',    hours: 12, haul: 780,  risk: 1.3,  icon: '🌋',
    desc: 'Over the ridge. He will be gone a while.' },
  { id: 'deep',   name: 'The Deep',     hours: 18, haul: 1150, risk: 1.5,  icon: '🐙',
    desc: 'Down where the light stops. He does not talk about it.', found: true },
  { id: 'epic',   name: 'Great Voyage', hours: 24, haul: 1500, risk: 1.7,  icon: '🌊',
    desc: 'A full day at sea. The richest road, and the roughest.' },

  // ── THE GRAND ROADS ──────────────────────────────────────────────────────
  //
  // Days rather than hours, hauls in the millions for a maxed turtle, and a
  // real chance of coming home with nothing at all.
  //
  // `grand` is not decoration. It routes FOUR separate behaviours, and each one
  // is load-bearing:
  //
  //   1. THEIR OWN CLAIM PATH IN THE RULES. A grand haul is worth eight times
  //      the Great Voyage's, and rules cannot tell which road a claim came
  //      from — so folding these into the ordinary quest ceiling would hand
  //      every forger in the game eight times more, every eighty minutes,
  //      forever. They stamp `ttGrandAt` instead and are bounded by a clock
  //      measured in DAYS. See MAX_GRAND_ESCAPE and firestore.rules.
  //
  //   2. NO WHEEL. The daily spin takes up to twelve hours off a trip, which
  //      on a 36-hour road would halve the cooldown the rules lean on — and
  //      would undercut the whole point of a road built for people who cannot
  //      check in often.
  //
  //   3. NOBODY OUT THERE. No road battles: these go past where other turtles
  //      travel. That is also what keeps MAX_STEAL exactly where it is, and it
  //      avoids a robbery where the loser drops a million and the thief is
  //      capped at a fifth of it.
  //
  //   4. A FLOOR UNDER THE CAPTURE CHANCE, and a HARDER LOCK. Without those a
  //      maxed turtle would be taken on one grand run in six and pick his way
  //      out of nearly all of them, and the roughest roads in the game would
  //      be the safest thing on the board.
  //
  // The escape multiple is deliberately the LOWEST in the game rather than the
  // highest — see ESCAPE_MULT. On these roads capture is the thing to fear,
  // not the thing to hope for.
  { id: 'odyssey', name: 'The Long Odyssey', hours: 36, haul: 3200, risk: 2.4,
    icon: '🧭', found: true, grand: true, mishapFloor: 0.32, lockScale: 0.8,
    desc: 'A day and a half past the last chart. He knows the way back. Probably.' },
  { id: 'sunless', name: 'The Sunless Sea', hours: 48, haul: 5000, risk: 3.0,
    icon: '🌑', found: true, grand: true, mishapFloor: 0.44, lockScale: 0.7,
    desc: 'Two days without a horizon. Whatever lives there saw him first.' },
  { id: 'leviathan', name: 'Leviathan’s Wake', hours: 72, haul: 9000, risk: 4.0,
    icon: '🐋', found: true, grand: true, mishapFloor: 0.58, lockScale: 0.6,
    desc: 'Three days following something enormous. Most turtles do not come back.' },
];

/** The roads measured in days. Everything about them is routed off this. */
export const GRAND_TIERS = QUEST_TIERS.filter(t => t.grand).map(t => t.id);
export const isGrandTier = (tier) =>
  !!(typeof tier === 'string' ? QUEST_TIERS.find(q => q.id === tier)?.grand : tier?.grand);

/** The roads every turtle starts knowing. */
export const STARTING_TIERS = QUEST_TIERS.filter(t => !t.found).map(t => t.id);

/** The roads that have to be found on the road. */
export const FINDABLE_TIERS = QUEST_TIERS.filter(t => t.found).map(t => t.id);

/** Which roads this turtle knows: the four he starts with, plus what he has
 *  turned up. Unknown ids are dropped rather than trusted — a document naming
 *  a road this build has never heard of must not put a blank on the board. */
export function knownTiers(t) {
  const found = Array.isArray(t?.roads) ? t.roads : [];
  return QUEST_TIERS.filter(q => !q.found || found.includes(q.id));
}

/**
 * Does this trip turn up a new road?
 *
 * Deliberately generous at first and then impossible: there are only three to
 * find, and each one is rarer than the last, so the first arrives quickly
 * enough to teach that roads EXIST and the last is something to chase. Longer
 * trips look harder, which is the same bargain the whole quest board runs on.
 */
export const ROAD_FIND_CHANCE = 0.22;

export function findRoad(tier, t, rand = Math.random, equipped) {
  const known = new Set(Array.isArray(t?.roads) ? t.roads : []);
  // THE GRAND ROADS ARE LAST, and they are gated on the ordinary ones rather
  // than on rarity alone. Turning up a three-day road before the Reef Run
  // would hand a new player a quest they cannot survive and cannot cancel, and
  // it would read as the game breaking rather than as an unlucky roll.
  const ordinary = FINDABLE_TIERS.filter(id => !isGrandTier(id));
  const foundAllOrdinary = ordinary.every(id => known.has(id));
  const pool = foundAllOrdinary ? FINDABLE_TIERS : ordinary;
  const left = pool.filter(id => !known.has(id));
  if (!left.length) return null;
  // Rarer with each one already found, and better on the longer roads — and
  // better again under a Wayfinding hat, which is the one turtle stat that
  // cannot touch a coin at all: what it speeds up is unlocking the board.
  const chance = ROAD_FIND_CHANCE * (tier?.risk || 1) / (known.size + 1)
    * wayfindingMult(equipped);
  if (rand() >= chance) return null;
  return left[Math.floor(rand() * left.length)] || left[0];
}

export const tierById = (id) => QUEST_TIERS.find(t => t.id === id) || null;

/** How many offers are on the board at once, before any roads have been found.
 *  Three is enough to be a choice and few enough to read on a phone without
 *  scrolling; it grows by one per road found, to a maximum of six. */
export const BOARD_SIZE = 3;
export const MAX_BOARD_SIZE = 6;

/** The board this turtle gets: wider the more roads he knows. */
export const boardSize = (t) =>
  Math.min(MAX_BOARD_SIZE, BOARD_SIZE + (Array.isArray(t?.roads) ? t.roads.length : 0));

/**
 * The three offers on the board right now.
 *
 * Derived from the turtle's own state rather than stored, which is what keeps
 * it free: there is no extra document, no refresh timer to get wrong, and no
 * write when the board changes. It re-rolls whenever `collectedAt` moves —
 * which is every time he comes home — so taking a quest genuinely deals a new
 * hand rather than leaving the same three sitting there.
 *
 * Always includes at least one short trip. A board that offered nothing under
 * twelve hours would be telling somebody with ten minutes to come back
 * tomorrow, which is the wrong answer for the tier that exists to be
 * convenient.
 */
export function questBoard(turtle) {
  // THE COMPASS STAMP IS IN HERE BECAUSE OTHERWISE IT DOES NOTHING. It is sold
  // as "deals a fresh hand", spendArtifact writes only its cooldown stamp, and
  // this seed did not read that stamp — so it burned twelve hours, re-rendered,
  // and dealt the identical three roads. Every time, for everybody, since it
  // shipped. ADDED to collectedAt rather than replacing it: coming home and
  // using the compass both mean "deal again". stampField, not the literal
  // 'compassAt', so it cannot drift from what spendArtifact writes.
  const seed = (tsMillis(turtle?.collectedAt) || 0)
    + (tsMillis(turtle?.[stampField('compass')]) || 0) + (turtle?.name?.length || 0);
  const rand = mulberry(seed >>> 0);
  // Only roads he knows, and only as many as his board has room for.
  const known = knownTiers(turtle);
  const rest = known.filter(t => t.id !== 'short');
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  const picked = [QUEST_TIERS[0], ...rest.slice(0, boardSize(turtle) - 1)];
  return picked.sort((a, b) => a.hours - b.hours);
}

/** The same tiny seeded RNG the daily courses use, so a board is stable for
 *  as long as the state behind it is. */
function mulberry(a) {
  return function next() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── THE MATHS ───────────────────────────────────────────────────────────────

/** Coins the turtle finds per hour while sitting at home, before the satchel
 *  fills. 25 an hour at rank 1 is 600 a day; ×50 at rank 10 is 30,000. */
export const BASE_RATE_PER_HOUR = 25;

/**
 * PRESTIGE — max him out, start him over, keep something forever.
 *
 * A maxed turtle had nowhere left to go, and that is the thing every piece of
 * feedback about this game kept circling. This is the answer: once all four
 * tracks are at ten, he can be sent back to rank one in exchange for a
 * permanent multiplier on everything he earns.
 *
 * CAPPED AT FIVE, AND THAT IS A SECURITY DECISION AS MUCH AS A DESIGN ONE.
 *
 * Every ceiling the security rules enforce is derived from what a legitimate
 * maxed turtle can earn — a collection, a haul, a rescue, a stolen satchel.
 * So anything that raises a legitimate maximum raises what a FORGED claim can
 * mint, for everybody. An unlimited compounding multiplier would mean those
 * ceilings had to rise without limit, which is the same as having no ceilings.
 *
 * Five levels means the increase is bounded, known, and paid once: every
 * turtle ceiling in firestore.rules is 1.75x what it was, and never more. The
 * returns diminish on purpose — the first prestige is worth a quarter again,
 * the fifth barely moves — so the ladder stays worth climbing without the top
 * of it running away from the rules that have to contain it.
 */
export const MAX_PRESTIGE = 50;

/**
 * Indexed by prestige level, so PRESTIGE_MULT[0] is a turtle who has never
 * done it. Diminishing, for the reason above.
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
export const PRESTIGE_MULT = [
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

function clampRank(r) {
  const n = Math.floor(Number(r) || 1);
  return Math.min(MAX_RANK, Math.max(1, n));
}

/** Fortune's multiplier for a rank. Shared by the trickle and the hauls, so
 *  the one upgrade everybody buys first improves everything at once. */
export const fortuneMult = (rank) => FORTUNE_MULT[clampRank(rank) - 1];

/** Coins per hour at these ranks. Prestige multiplies the base, exactly as
 *  described: a prestiged turtle gathers more per hour before any upgrade. */
export function ratePerHour(t) {
  return Math.round(BASE_RATE_PER_HOUR * prestigeMult(t) * fortuneMult(ranks(t).fortune));
}

/** The most the satchel can hold. Rises with BOTH tracks, which is what makes
 *  Satchel worth buying: a richer turtle fills a small bag faster. */
export function satchelCap(t) {
  return Math.round(ratePerHour(t) * SATCHEL_HOURS[ranks(t).satchel - 1]);
}

/**
 * What is sitting in the satchel right now: the trickle since it was last
 * emptied, capped.
 *
 * `now` and `since` are millis. Deliberately a pure function of the two, so
 * the screen can tick it every second without asking the server anything, and
 * the server can recompute the same number when it matters.
 */
export function pendingCoins(t, since, now = Date.now()) {
  if (!since || !(now > since)) return 0;
  const hours = (now - since) / 3600000;
  return Math.min(satchelCap(t), Math.floor(ratePerHour(t) * hours));
}

/** How long until the satchel is full, in millis — or 0 if it already is. */
export function msUntilFull(t, since, now = Date.now()) {
  const rate = ratePerHour(t);
  if (!rate || !since) return 0;
  const full = since + (satchelCap(t) / rate) * 3600000;
  return Math.max(0, full - now);
}

/** How long this tier actually takes for this turtle, in millis. */
export function questDuration(tier, t) {
  const cut = SPEED_CUT[ranks(t).speed - 1];
  return Math.round(tier.hours * 3600000 * (1 - cut));
}

/** What a tier pays this turtle before any mishap. */
export function questHaul(tier, t) {
  // Prestige lifts hauls as well as the trickle. Boosting only the trickle
  // would make it the weakest reward in the game — the trickle is the small
  // faucet, and a player who just reset a maxed turtle to rank one has earned
  // more than a slightly better drip.
  return Math.round(tier.haul * prestigeMult(t) * fortuneMult(ranks(t).fortune));
}

/** The chance this quest goes wrong: the turtle's own risk, scaled by how
 *  rough the road is. Capped below certainty — a quest that always goes wrong
 *  is not a risk, it is a tax. */
export function mishapChance(tier, t, equipped) {
  // Hardiness cuts it, and the FLOOR is what keeps that honest. A back piece
  // that could drive mishaps to nothing would delete the escape minigame for
  // whoever owned it — and the escape is where the biggest payout in the
  // turtle lives, so "never captured" is a downgrade dressed as a stat.
  const rolled = Math.max(MISHAP_FLOOR,
    Math.min(0.6, MISHAP_CHANCE[ranks(t).shell - 1] * tier.risk) * hardinessMult(equipped));
  // A GRAND ROAD IS DANGEROUS NO MATTER HOW GOOD YOUR TURTLE IS, and its floor
  // sits above anything Shell or armour can reach. Without it the ordinary
  // maths made these the SAFEST roads on the board for exactly the players
  // most likely to walk them: a maxed turtle at Shell 10 is on 4% base, so
  // even at four times the risk he would be taken once in six runs and the
  // three-day road would be a safer bet than the two-hour one.
  return tier?.mishapFloor ? Math.max(tier.mishapFloor, rolled) : rolled;
}

/**
 * TURTLE VS TURTLE — and the one thing that made it safe to build.
 *
 * Two players' turtles meet on the road and fight over what they are carrying.
 * The winner takes it. That is a transfer between accounts, and Firestore
 * rules CANNOT bind two documents' writes together — the same wall the
 * marketplace is built around. There is no rule that can say "you may add
 * 4,000 coins to yourself BECAUSE you took them from someone else"; a rule
 * sees one document at a time, so from the server's side that write is
 * indistinguishable from simply granting yourself coins.
 *
 * So the design is not "make it unforgeable" — that is not available. It is
 * "make what a forgery is worth as small as possible", and that is why only
 * the SATCHEL is at stake:
 *
 *   · what a turtle carries is a fraction of one quest's haul, and it is
 *     bounded above by the dearest tier at full Fortune — 75,000, once;
 *   · it is never a slice of anybody's bank, so a loss can never touch coins
 *     earned at golf or won at the tables;
 *   · and it makes strategic sense as well as safe sense — a turtle who has
 *     been out for twenty hours is carrying a fortune and is worth robbing,
 *     which is a real reason to bring him home early.
 *
 * A percentage of the loser's balance would have been the bigger drama and a
 * standing exploit worth the cap, repeatedly, forever.
 */

/**
 * What he is carrying RIGHT NOW: the quest's haul, pro-rata to how far along
 * he is.
 *
 * Derived rather than stored, which is what keeps a battle cheap — there is no
 * running total to write every few minutes and no way for one to drift out of
 * step with the clock it is supposed to follow.
 */
export function carrying(turtle, now = Date.now()) {
  const tier = tierById(turtle?.quest?.tier);
  if (!tier || turtle.quest.captured) return 0;
  const started = tsMillis(turtle.quest.startedAt);
  if (!started) return 0;
  const done = Math.min(1, Math.max(0, (now - started) / (turtle.quest.ms || 1)));
  return Math.round(questHaul(tier, turtle) * done);
}

/**
 * How likely an encounter is on a given quest. Longer roads, more chances to
 * meet somebody — and the same `risk` multiplier the capture roll uses, so the
 * dangerous tiers are dangerous in every way at once rather than each having
 * its own unrelated dial.
 */
export const ENCOUNTER_BASE = 0.18;
/** Nobody is out there. A grand road goes past where other turtles travel, and
 *  that is what keeps MAX_STEAL exactly where it is — a robbery on one would
 *  cost the loser a million and pay the thief a fifth of it, because what can
 *  be taken is capped and what is forfeited is not. */
export const encounterChance = (tier) =>
  (tier?.grand ? 0 : Math.min(0.45, ENCOUNTER_BASE * tier.risk));

/**
 * A turtle's fighting strength.
 *
 * Shell is what fighting is FOR, so it counts double; Speed helps you land
 * first and Fortune not at all — a rich turtle is a target, not a warrior.
 * Deliberately not a runaway: a rank-1 turtle at 12 against a maxed one at 66
 * still wins about one time in ten on the roll below, because a battle nobody
 * can ever win is just a tax with a cutscene.
 */
export function battlePower(t, equipped) {
  const r = ranks(t);
  return (10 + r.shell * 4 + r.speed * 2) * guardMult(equipped);
}

/**
 * How sharply strength decides it, and the floor and ceiling on any fight.
 *
 * The odds are power^SHARPNESS against power^SHARPNESS, which is the simplest
 * formula that is both explainable and tunable — at 1 it would be a straight
 * ratio and a beginner would beat a maxed turtle nearly one time in five,
 * which is a poor return on ten million coins of upgrades. At 1.5 it is about
 * one in ten, which is the number this was aimed at.
 *
 * The clamp is the part that matters most. Neither side is ever hopeless and
 * neither is ever certain: a battle you cannot win is a tax with a cutscene,
 * and a battle you cannot lose makes the whole system pointless for everybody
 * below you.
 *
 * The first version of this multiplied each side's power by a random factor,
 * and the ranges did not overlap at all — a rank-1 turtle beat a maxed one
 * exactly zero times in twenty thousand fights, while the comment above it
 * claimed one in ten. The odds are computed directly now, so the number in the
 * comment is the number the code produces.
 */
export const BATTLE_SHARPNESS = 1.5;
export const BATTLE_FLOOR = 0.08;

/**
 * The chance `mine` beats `theirs`, before any dice are thrown. Exported so
 * the screen can show it and a test can assert it.
 *
 * ONLY MY WEAPON COUNTS, AND THAT IS NOT AN OVERSIGHT. Gear lives on the USER
 * document and a battle reads the opponent out of the TURTLES collection, so
 * there is no way to know what the turtle across the road is carrying without
 * a second lookup on a document I have no business reading.
 *
 * It is fair anyway, because it is symmetrical over time rather than within one
 * fight: every player's quests resolve on their own device, so a cutlass helps
 * you on every road YOU walk and helps them on every road they walk. Nobody
 * gets a defensive stat and nobody needs one. The screen says as much rather
 * than leaving somebody to work out why their Kraken's Tooth did not save them
 * from being robbed in their sleep.
 */
export function winChance(mine, theirs, myEquipped) {
  const a = Math.pow(battlePower(mine, myEquipped), BATTLE_SHARPNESS);
  const b = Math.pow(battlePower(theirs), BATTLE_SHARPNESS);
  return Math.min(1 - BATTLE_FLOOR, Math.max(BATTLE_FLOOR, a / (a + b)));
}

/**
 * Fight two turtles. Returns which side won and how one-sided it looked.
 *
 * `rand` is injectable so a test can pin an outcome, the same shape every
 * other roll in this app uses.
 */
export function fight(mine, theirs, rand = Math.random, myEquipped) {
  const p = winChance(mine, theirs, myEquipped);
  return { won: rand() < p, margin: Math.abs(p - 0.5) * 2, chance: p };
}

/**
 * The most a single battle could ever legitimately move: one full haul from
 * the dearest tier at full Fortune. Mirrored by the rules, and it is the
 * number that bounds a forged win — see the note at the top of this section.
 */
export const MAX_STEAL = Math.round(
  Math.max(...QUEST_TIERS.filter(t => !t.grand).map(t => t.haul))
    * FORTUNE_MULT[MAX_RANK - 1] * PRESTIGE_MULT[MAX_PRESTIGE]);

/**
 * Roll a finished quest. Returns what the turtle brings home and why.
 *
 * `rand` is injectable so tests can pin an outcome, the same shape every other
 * payout in this app uses.
 */
export function resolveQuest(tier, t, rand = Math.random, equipped) {
  const full = questHaul(tier, t);
  if (rand() >= mishapChance(tier, t, equipped)) return { coins: full, captured: false };
  // He has been taken. Nothing is paid yet — the haul is what is at stake in
  // the escape, and it is won or lost there rather than here.
  return { coins: 0, captured: true, atStake: full };
}

/**
 * The most a single quest could ever legitimately pay — the dearest tier at
 * full Fortune, with nothing lost.
 *
 * The security rule bounds one claim by this number, so the two have to agree
 * or a maxed turtle's best quest would be silently refused. Derived rather
 * than typed for exactly that reason.
 */
export const MAX_QUEST_HAUL = Math.max(...QUEST_TIERS.filter(t => !t.grand).map(
  t => Math.round(t.haul * FORTUNE_MULT[MAX_RANK - 1] * PRESTIGE_MULT[MAX_PRESTIGE])));

/**
 * The most a single ESCAPE could pay: the dearest tier at full Fortune, times
 * its multiple, cleanly done. Mirrored by the rules, so the two must agree or
 * a maxed turtle's best rescue would be silently refused — which would look
 * like the game breaking for exactly the player who had invested most.
 */
export const MAX_ESCAPE = Math.round(Math.max(...QUEST_TIERS.filter(t => !t.grand).map(
  t => t.haul * FORTUNE_MULT[MAX_RANK - 1] * PRESTIGE_MULT[MAX_PRESTIGE] * (ESCAPE_MULT[t.id] || 2))));

/**
 * THE GRAND ROADS' OWN CEILING, AND WHY IT IS A SEPARATE NUMBER.
 *
 * A rule judging a coin write cannot see which road the claim came from. So if
 * these hauls went through the ordinary quest ceiling, that ceiling would rise
 * to hold the biggest of them — and the ordinary ceiling is the one a forger
 * can hit every EIGHTY MINUTES. Eight times more, eighteen times a day, for
 * every account in the game, in exchange for a road most people will walk once
 * a week.
 *
 * So they stamp `ttGrandAt` instead and get a clause of their own, bounded by a
 * clock measured in days rather than minutes. Both halves of the trade matter:
 * the ceiling is large, and the cooldown under it is enormous.
 *
 * One number covers the haul AND the rescue because a grand quest pays exactly
 * once — either the road paid or the escape did, never both — and a clause with
 * one ceiling is cheaper than two in a rules file that has already been over
 * its expression budget once.
 */
export const MAX_GRAND_HAUL = Math.max(...QUEST_TIERS.filter(t => t.grand).map(
  t => Math.round(t.haul * FORTUNE_MULT[MAX_RANK - 1] * PRESTIGE_MULT[MAX_PRESTIGE])));

export const MAX_GRAND_ESCAPE = Math.round(Math.max(...QUEST_TIERS.filter(t => t.grand).map(
  t => t.haul * FORTUNE_MULT[MAX_RANK - 1] * PRESTIGE_MULT[MAX_PRESTIGE] * (ESCAPE_MULT[t.id] || 2))));

/**
 * The shortest a grand road can possibly be, in seconds — the cooldown the
 * rules hold `ttGrandAt` to.
 *
 * DERIVED, because typing it would be typing the one number that decides how
 * often the biggest ceiling in the game can be claimed. The shortest grand
 * road, at full Speed, is the fastest any of this can legitimately arrive.
 *
 * The daily wheel is the reason grand quests refuse it (see spinBlockedReason):
 * twelve hours off a 36-hour road would halve this, and halving this doubles
 * what a forged claim is worth per day.
 */
export const GRAND_COOLDOWN_S = Math.floor(
  Math.min(...QUEST_TIERS.filter(t => t.grand).map(t => t.hours))
    * 3600 * (1 - SPEED_CUT[MAX_RANK - 1]));

/** The most a single collection could ever legitimately pay: a full satchel at
 *  full ranks and full prestige. Also mirrored by the rules.
 *
 *  DERIVED THE WAY THE GAME ACTUALLY COMPUTES IT, rounding the hourly rate
 *  first and only then multiplying by the hours — because that is what
 *  satchelCap does. Rounding at the end instead came out twelve coins lower,
 *  and twelve coins lower is a maxed player's collection being refused by the
 *  server for no reason they could ever see. */
export const MAX_COLLECT =
  Math.round(BASE_RATE_PER_HOUR * FORTUNE_MULT[MAX_RANK - 1] * PRESTIGE_MULT[MAX_PRESTIGE])
    * SATCHEL_HOURS[MAX_RANK - 1];

/**
 * ── WHEN A PAYOUT CAN ACTUALLY BE BANKED ────────────────────────────────────
 *
 * Three coin clauses in firestore.rules carry a cooldown, and until a player
 * reported losing a Great Voyage the client did not know any of them existed.
 *
 * WHAT THAT COST, because it is worse than a refused write. claimQuest clears
 * the quest FIRST and pays second — deliberately, so a failure between the two
 * leaves somebody unpaid rather than holding a quest they can claim twice. But
 * if the coin write is REFUSED rather than merely failing, that ordering turns
 * a "not yet" into a "never": the quest is gone, the haul with it, and all the
 * player sees is a toast about permissions. The report was exactly that — "the
 * timer on the staff works, I was just never given coins".
 *
 * THE GOLDEN STAFF IS WHAT MADE IT REACHABLE. The 80-minute quest cooldown is
 * the shortest a quest can legitimately be, so two honest claims are never
 * closer together than that — which is the whole reason the number is 80
 * minutes. The Staff ends a journey on the spot, so it can put a claim minutes
 * after the last one. That is the third way to shorten a road, and the grand
 * clause's comment had already worried about the other two.
 *
 * These are the client's copy of those cooldowns, and turtleRules.test.js holds
 * each one equal to the rules file — a copy nothing checks is the bug this
 * codebase has shipped before.
 */
export const QUEST_CLAIM_COOLDOWN_MS = 4800 * 1000;
export const ESCAPE_CLAIM_COOLDOWN_MS = 21600 * 1000;
export const GRAND_CLAIM_COOLDOWN_MS = GRAND_COOLDOWN_S * 1000;

/**
 * A margin on top, and it is not padding for its own sake.
 *
 * The rules compare against `request.time` — the SERVER's clock — and every
 * number here is worked out from `Date.now()`. A phone running a minute fast
 * would aim at the exact moment the cooldown lifts and land a minute before it,
 * which is the one failure this whole section exists to stop.
 */
export const CLAIM_MARGIN_MS = 60 * 1000;

/** Which stamp bounds this tier's haul, and which bounds its rescue. A grand
 *  road uses one clock for both — see MAX_GRAND_HAUL. */
export const questStampFor = (tier) => (tier?.grand ? 'ttGrandAt' : 'ttQuestAt');
export const escapeStampFor = (tier) => (tier?.grand ? 'ttGrandAt' : 'ttEscapeAt');

const cooldownFor = (stamp) => (
  stamp === 'ttGrandAt' ? GRAND_CLAIM_COOLDOWN_MS
    : stamp === 'ttEscapeAt' ? ESCAPE_CLAIM_COOLDOWN_MS
    : QUEST_CLAIM_COOLDOWN_MS
);

/**
 * How long until a payout on this stamp would be accepted, in millis.
 *
 * Zero means now. Pure, so the whole of it is testable without a database —
 * `stampAt` is whatever the user document holds.
 */
export function payoutWaitMs(stampAt, stamp, now = Date.now()) {
  const prev = tsMillis(stampAt);
  if (!prev) return 0;
  return Math.max(0, (prev + cooldownFor(stamp) + CLAIM_MARGIN_MS) - now);
}

/** The same question against the live user document. */
export async function payoutWaitFor(uid, stamp, now = Date.now()) {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    return payoutWaitMs(snap.exists() ? snap.data()[stamp] : null, stamp, now);
  } catch {
    // A read that failed is not a reason to refuse a claim. The worst case is
    // the old behaviour, and the common case is somebody offline for a moment.
    return 0;
  }
}

/** How that reads to a player. Deliberately a sentence about the turtle rather
 *  than about a cooldown, which is not a thing this game has ever mentioned. */
export function bankWaitReason(waitMs) {
  if (waitMs <= 0) return null;
  const mins = Math.ceil(waitMs / 60000);
  const when = mins >= 120 ? `${Math.ceil(mins / 60)} hours`
    : mins >= 60 ? `about an hour` : `${mins} minutes`;
  return `He is still counting the last haul — give him ${when}.`;
}

// ── LOOKS ───────────────────────────────────────────────────────────────────

/** Shell colours, free from the start. Cosmetics bought in the shop come
 *  later; these are so a new turtle already looks like YOUR turtle. */
export const SHELL_COLORS = [
  { id: 'moss',    name: 'Moss',    shell: '#4b7f52', skin: '#7fae6b' },
  { id: 'ocean',   name: 'Ocean',   shell: '#2f6f8f', skin: '#6fa8bf' },
  { id: 'sand',    name: 'Sand',    shell: '#b08d57', skin: '#d8c295' },
  { id: 'sunset',  name: 'Sunset',  shell: '#b5563f', skin: '#e08b64' },
  { id: 'violet',  name: 'Violet',  shell: '#6a4a8f', skin: '#a486c4' },
  { id: 'midnight',name: 'Midnight',shell: '#2f3646', skin: '#5d6b83' },
];

export const PATTERNS = [
  { id: 'plates', name: 'Plates' },
  { id: 'rings',  name: 'Rings' },
  { id: 'spots',  name: 'Spots' },
  { id: 'stripe', name: 'Stripe' },
];

/**
 * A shell colour by id, FREE ONES AND FOUND ONES.
 *
 * It used to look in SHELL_COLORS only — the six a turtle hatches with — and
 * fall through to `SHELL_COLORS[0]` for anything else. Every colour a chest can
 * hand out is in RARE_COSMETICS, not in that list, so all six of them came back
 * as Moss.
 *
 * WHAT THAT LOOKED LIKE FROM THE OUTSIDE is the part worth writing down,
 * because nothing about it read as broken. The chest opened, the wardrobe
 * unlocked the swatch, the swatch painted itself the right colour (it reads
 * RARE_COSMETICS directly), the rules allowed the write and the write landed.
 * Then the turtle was green. A player reported it as some of the colours not
 * working, and it is very likely the other half of "it says I got the chest but
 * I got nothing" — the chest was real and the reward was invisible.
 *
 * The fallback stays, because an unknown id has to draw SOMETHING, but it is
 * now only reachable by an id that is in neither list.
 */
export const colorById = (id) =>
  SHELL_COLORS.find(c => c.id === id)
  || RARE_COSMETICS.find(c => c.kind === 'color' && c.id === id)
  || SHELL_COLORS[0];

/** Every colour that can be worn, free and found — which is what a test that
 *  asks "does each of these actually draw as itself" has to iterate. */
export const ALL_COLORS = () => [
  ...SHELL_COLORS,
  ...RARE_COSMETICS.filter(c => c.kind === 'color'),
];

/** Every pattern that can be worn, same reasoning. */
export const ALL_PATTERNS = () => [
  ...PATTERNS,
  ...RARE_COSMETICS.filter(c => c.kind === 'pattern'),
];

/**
 * HOW GEARED-UP HE LOOKS, from the sum of all four ranks (4 at the start, 40
 * at the top).
 *
 * Straight off the banner, which shows the turtle in five stages picking up a
 * hat, then goggles, then armour and a pack, then a jetpack. That progression
 * is the best idea in the artwork and it was missing from the game: ten ranks
 * across four tracks is a lot of coins to spend on numbers that only ever move
 * on a progress bar. Now the thing you are upgrading looks upgraded.
 *
 * Driven by the TOTAL rather than by any one track on purpose — it should read
 * as "this turtle has been invested in", not as a badge for whichever track
 * somebody happened to buy first.
 */
export const GEAR_TIERS = [
  { at: 4,  id: 'plain',   name: 'Fresh out of the egg' },
  { at: 9,  id: 'hat',     name: 'Explorer' },
  { at: 17, id: 'goggles', name: 'Pathfinder' },
  { at: 25, id: 'pack',    name: 'Expedition' },
  { at: 33, id: 'jet',     name: 'Legendary' },
];

export function gearTier(t) {
  const r = ranks(t);
  const total = r.fortune + r.speed + r.shell + r.satchel;
  let out = GEAR_TIERS[0];
  for (const g of GEAR_TIERS) if (total >= g.at) out = g;
  return { ...out, total };
}

export const MAX_NAME_LEN = 16;

/** A turtle's name is shown to other players once battles arrive, so it is
 *  held to the same shape as everything else players can type. */
export function validateTurtleName(raw) {
  const name = String(raw || '').trim();
  if (!name) return 'Give him a name';
  if (name.length > MAX_NAME_LEN) return `${MAX_NAME_LEN} characters at most`;
  if (!/^[a-zA-Z0-9 '-]+$/.test(name)) return 'Letters, numbers, spaces and hyphens only';
  return null;
}

// ── FIRESTORE ───────────────────────────────────────────────────────────────

const turtleRef = (uid) => doc(db, 'turtles', uid);

/** A brand-new turtle, exactly as the rules require a created one to look. */
export function newTurtle(name, color, pattern) {
  return {
    name: String(name).trim().slice(0, MAX_NAME_LEN),
    color, pattern,
    fortune: 1, speed: 1, shell: 1, satchel: 1,
    quest: null,
    collectedAt: serverTimestamp(),
    createdAt: serverTimestamp(),
  };
}

export function listenTurtle(uid, callback) {
  if (!uid) { callback(null); return () => {}; }
  return onSnapshot(turtleRef(uid),
    snap => callback(snap.exists() ? { uid, ...snap.data() } : null),
    (e) => { console.error('listenTurtle failed:', e); callback(null); });
}

/** Hatch a turtle. Create-only in the rules, so a second call cannot reset a
 *  turtle somebody has spent a million coins upgrading. */
export async function createTurtle(uid, { name, color, pattern }) {
  if (isGuest()) throw new Error('Create an account to raise a turtle');
  const err = validateTurtleName(name);
  if (err) throw new Error(err);
  await setDoc(turtleRef(uid), newTurtle(name, color, pattern));
}

/** Rename or repaint. Never touches ranks, coins or the quest — the rules
 *  enforce that too, so a "customise" write cannot smuggle a rank in. */
export async function customizeTurtle(uid, turtle, { name, color, pattern }) {
  const err = validateTurtleName(name);
  if (err) throw new Error(err);
  // Found looks only. Checked here AND in the rules — a rare colour is worth
  // nothing in coins, but it is worth something to have found, and a look
  // anybody can simply select is not a find.
  if (!hasCosmetic(turtle, color) || !hasCosmetic(turtle, pattern)) {
    throw new Error('He has not found that one yet');
  }
  await updateDoc(turtleRef(uid), {
    name: String(name).trim().slice(0, MAX_NAME_LEN), color, pattern,
  });
}

/**
 * Empty the satchel into your balance.
 *
 * TWO WRITES, AND THE ORDER MATTERS. The turtle doc is stamped first; the
 * coins move second. If the second fails the player has lost that trickle,
 * which is the safe direction — the other order would pay out and then leave
 * the satchel full, and a player who noticed could tap it forever.
 */
export async function collectSatchel(uid, turtle) {
  if (isGuest()) throw new Error('Create an account to raise a turtle');
  const since = tsMillis(turtle?.collectedAt);
  const amount = pendingCoins(turtle, since);
  if (amount <= 0) return 0;
  // `lifetime` rides along on the turtle write rather than getting one of its
  // own. It is what the milestones are measured against, so it has to move
  // exactly when the coins do — a separate write could fail on its own and
  // leave a player's landmarks permanently behind their earnings.
  await updateDoc(turtleRef(uid), {
    collectedAt: serverTimestamp(), lifetime: increment(amount),
  });
  await updateDoc(doc(db, 'users', uid), {
    coins: increment(amount),
    ttCollectAt: serverTimestamp(),
  });
  logCoins({ uid, source: 'turtleIdle', amount, detail: `${turtle.name} brought back a satchel` });
  return amount;
}

/** Send him out. `endsAt` is computed here for display, but the RULE requires
 *  it to equal request.time plus the tier's length — see the header. */
export async function startQuest(uid, turtle, tier) {
  if (isGuest()) throw new Error('Create an account to raise a turtle');
  if (turtle?.quest) throw new Error('He is already out');
  await updateDoc(turtleRef(uid), {
    quest: {
      tier: tier.id,
      startedAt: serverTimestamp(),
      ms: questDuration(tier, turtle),
    },
  });
}

/** Millis remaining on a quest, or 0 if he is home. */
export function questRemaining(turtle, now = Date.now()) {
  const q = turtle?.quest;
  if (!q) return 0;
  const started = tsMillis(q.startedAt);
  if (!started) return q.ms || 0;      // the server stamp has not landed yet
  return Math.max(0, started + (q.ms || 0) - now);
}

export const questDone = (turtle, now = Date.now()) =>
  !!turtle?.quest && questRemaining(turtle, now) === 0 && !!tsMillis(turtle.quest.startedAt);

/** Is he being held? A captured quest stays on the doc until it is resolved,
 *  which is what stops closing the app being a way to dodge the minigame. */
export const isCaptured = (turtle) => !!turtle?.quest?.captured;

/** Has the one rescue attempt been spent? See markAttempt for why there is
 *  only one. */
export const escapeSpent = (turtle) => !!turtle?.quest?.tried;

/**
 * Record that he has been taken, BEFORE the minigame is played.
 *
 * This write is what makes the capture real rather than a coin flip the client
 * can re-roll: once it lands, the quest sits on the document as captured and
 * the only ways out are the minigame or giving up. Without it, a player who
 * disliked the roll could close the app and claim again for a different one.
 */
export async function markCaptured(uid, turtle) {
  await updateDoc(turtleRef(uid), { quest: { ...turtle.quest, captured: true } });
}

/**
 * Spend the one attempt, BEFORE the first lock is picked.
 *
 * ONE GO, AND WALKING AWAY IS LOSING. That is not a punishment for its own
 * sake — it is the only thing that gives the minigame stakes. If the attempt
 * were recorded on the way OUT, a player could close the app the instant a
 * lock went wrong and start again, and would simply retry until they won every
 * time. Every rescue would pay the top multiple and the risk printed on the
 * quest board would be theatre.
 *
 * So it is written first, and the screen says so plainly before you tap.
 */
export async function markAttempt(uid, turtle) {
  // AND THE SAME CHECK, BEFORE THE ATTEMPT IS SPENT rather than after it is
  // won. A rescue payout is refused inside six hours of the last one, and two
  // captured Short Trips can land well inside that — captures run from four to
  // thirty percent, so back-to-back is ordinary rather than exotic. Checked
  // here because the write below is what makes walking away count as losing:
  // refusing after the minigame has been played and won would take the one
  // attempt as well as the coins.
  const tier = tierById(turtle?.quest?.tier);
  const wait = await payoutWaitFor(uid, escapeStampFor(tier));
  if (wait > 0) throw new Error(bankWaitReason(wait));
  await updateDoc(turtleRef(uid), { quest: { ...turtle.quest, captured: true, tried: true } });
}

/**
 * Finish a capture: he is freed, or he is not.
 *
 * `misses` is how many locks were fumbled; null means the attempt was
 * abandoned or lost outright, which pays nothing.
 */
export async function resolveEscape(uid, turtle, misses) {
  const tier = tierById(turtle?.quest?.tier);
  if (!tier) throw new Error('He is not out');
  const freed = misses !== null && misses < ESCAPE_LIVES;
  const coins = freed ? escapeReward(tier, turtle, misses) : 0;
  await updateDoc(turtleRef(uid), {
    quest: null, collectedAt: serverTimestamp(), lifetime: increment(coins),
    // A rescue is still a homecoming. Counting it here as well as in
    // claimQuest is what stops a captured turtle being a voyage that never
    // happened — these are the only two ways a quest ever ends.
    voyages: increment(1),
  });
  if (coins > 0) {
    // Same split as the haul, and for the same reason: a grand rescue is worth
    // twice the biggest haul in the game, and the ordinary escape ceiling is
    // one a forger reaches every six hours.
    await updateDoc(doc(db, 'users', uid), {
      coins: increment(coins),
      ...(tier.grand ? { ttGrandAt: serverTimestamp() } : { ttEscapeAt: serverTimestamp() }),
    });
    logCoins({
      uid, source: 'turtleEscape', amount: coins,
      detail: `Freed from the ${tier.name}${misses === 0 ? ' — clean escape' : ''}`,
    });
  }
  return { freed, coins, tier, misses };
}

/**
 * Bring him home and bank the haul. Rolls the outcome, clears the quest, pays.
 *
 * Same two-write order as collectSatchel, for the same reason.
 */
export async function claimQuest(
  uid, turtle, rand = Math.random, seek = findOpponent, equipped = null,
) {
  const tier = tierById(turtle?.quest?.tier);
  if (!tier) throw new Error('He is not on a quest');
  if (!questDone(turtle)) throw new Error('He is still out');

  // THE HAUL IS NOT BANKABLE YET — so do not touch anything.
  //
  // Checked BEFORE the write that clears the quest, which is the entire point:
  // the coin write is a separate transaction the rules can refuse, and the
  // ordering below means a refusal after the quest is cleared loses the haul
  // outright. Refusing here instead costs the player a wait and nothing else —
  // the quest is still there, still due, still worth exactly what it was.
  //
  // The Staff is what made this reachable; see payoutWaitMs. It is left as a
  // guard on the ordinary path too, because a second device, a clock that
  // jumped, or any future way of shortening a road all arrive here the same
  // way, and none of them should be able to eat a Great Voyage.
  const wait = await payoutWaitFor(uid, questStampFor(tier));
  if (wait > 0) throw new Error(bankWaitReason(wait));

  const result = resolveQuest(tier, turtle, rand, equipped);

  // A Shellward Charm turns a capture into an ordinary homecoming. Note what
  // that costs the player: a clean escape pays a MULTIPLE of the haul, so the
  // charm is insurance and not profit — it trades the best outcome away along
  // with the worst.
  if (result.captured && turtle?.charms?.ward) {
    result.captured = false;
    result.coins = questHaul(tier, turtle);
    result.warded = true;
  }

  // TAKEN. Nothing is cleared and nothing is paid — the quest stays on the
  // document as captured, and the haul is what is at stake in the minigame.
  if (result.captured) {
    await markCaptured(uid, turtle);
    return { ...result, tier };
  }

  // THE ROAD HOME. He got past the poachers; now he may meet another turtle.
  //
  // Rolled after the capture rather than instead of it, so v2 is untouched:
  // a captured turtle has one problem at a time, and the encounter only
  // happens on a quest that was otherwise a clean success.
  const battle = await maybeBattle(uid, turtle, tier, result.coins, rand, seek, equipped);
  const banked = battle && !battle.attackerWon ? 0 : result.coins;

  // A CHEST, if the road turned one up. Rolled here rather than inside
  // resolveQuest because it has nothing to do with whether the quest went
  // well — a turtle can come home robbed and still be carrying something to
  // wear, and that is the point of it.
  const chest = rollChest(tier, turtle, rand, {
    // A Trailmarker makes the next chest certain. It is consumed by being
    // used, which is what the charm being cleared below amounts to.
    guaranteed: !!turtle?.charms?.lure,
  });

  // A ROAD HE DID NOT KNOW ABOUT. Rolled here beside the chest and for the
  // same reason: it has nothing to do with whether the trip went well, so a
  // turtle can come home robbed and still have found the way to somewhere new.
  const road = findRoad(tier, turtle, rand, equipped);

  // ── CLEARING THE QUEST AND PAYING FOR IT ARE ONE WRITE ────────────────────
  //
  // "I went to welcome my turtle back and was never given the money… he was
  // ready to set out but I never received the coins."
  //
  // These were two sequential writes to two documents: the quest cleared off
  // turtles/{uid}, then the haul paid on users/{uid}. Anything failing between
  // them — a dropped connection, a closed tab, a payout the cooldown refused —
  // left the quest gone and the coins unpaid. payoutWaitFor above cannot close
  // that: it READS the stamp to decide and its catch returns 0 when the read
  // fails, so a moment offline walks past the guard into a refused payout.
  // A batch is all-or-nothing, so a refusal now costs a retry and nothing else.
  const batch = writeBatch(db);
  batch.update(turtleRef(uid), {
    quest: null,
    collectedAt: serverTimestamp(),
    // Homecomings, which is a different thing from coins: it is what proves
    // a player has been round the whole loop once, and the tiger waits on it.
    voyages: increment(1),
    ...(road ? { roads: arrayUnion(road) } : {}),
    lifetime: increment(banked + (battle?.attackerWon ? battle.amount : 0)),
    // A chest holds a look or an artifact; they live in different arrays
    // because only one of them does anything.
    ...(chest?.slot === 'look' ? { cosmetics: arrayUnion(chest.id) } : {}),
    ...(chest?.slot === 'artifact' ? { artifacts: arrayUnion(chest.id) } : {}),
    // Charms are spent by the quest they were hung on, win or lose.
    charms: null,
  });
  if (banked > 0) {
    // A GRAND HAUL IS STAMPED SOMEWHERE ELSE. Its ceiling is eight times an
    // ordinary quest's, and the rules cannot tell which road paid — so the two
    // are kept on separate clocks rather than one ceiling wide enough for both.
    batch.update(doc(db, 'users', uid), {
      coins: increment(banked),
      ...(tier.grand ? { ttGrandAt: serverTimestamp() } : { ttQuestAt: serverTimestamp() }),
    });
  }
  await batch.commit();
  // AFTER the commit: the log records coins that MOVED, and a line for a
  // payment that never landed would fail the tracker's balance audit.
  if (banked > 0) logCoins({ uid, source: 'turtleQuest', amount: banked, detail: tier.name });

  // The spoils are a SEPARATE write from the haul, under a bound of their own.
  // Folding them together would have meant widening the quest ceiling to hold
  // both, which would have raised what a forged plain quest claim is worth for
  // every player — including the ones who never fight.
  if (battle?.attackerWon && battle.amount > 0) {
    await updateDoc(doc(db, 'users', uid), {
      coins: increment(battle.amount),
      ttBattleAt: serverTimestamp(),
    });
    logCoins({
      uid, source: 'turtleBattle', amount: battle.amount,
      detail: `${turtle.name} robbed ${battle.defenderTurtle} on the ${tier.name}`,
    });
  }
  // A LOST battle writes no coin line at all, on purpose. Nothing moved — the
  // haul was never banked — and the log is a record of coins that moved, which
  // is what lets the tracker rebuild a balance from it. A line for a
  // non-payment would make every robbed player's balance fail that audit. The
  // battle document is where the loss is written down.

  return { ...result, coins: banked, tier, battle, chest, road };
}

/**
 * Roll for an encounter and, if there is one, fight it.
 *
 * Returns null when nothing happened — no roll, nobody on the road, or a
 * lookup that failed. Every one of those is an ordinary claim, and none of
 * them is an error the player should ever see: meeting nobody is the common
 * case even when the game is working perfectly.
 *
 * `myHaul` is what is at stake on my side, and it is what I forfeit if I lose.
 * That is deliberately symmetrical with what I can take — both sides are
 * risking the road, not their savings.
 */
async function maybeBattle(uid, turtle, tier, myHaul, rand, seek, equipped) {
  if (rand() >= encounterChance(tier)) return null;
  const foe = await seek(uid);
  if (!foe) return null;

  // A Warden's Banner decides the fight before it starts. Only what the other
  // turtle is carrying is ever at stake, and that is capped by the rules
  // whether the win was honest or not.
  const outcome = turtle?.charms?.banner
    ? { won: true, margin: 1, chance: 1 }
    : fight(turtle, foe, rand, equipped);
  const amount = Math.min(MAX_STEAL,
    outcome.won ? carrying(foe) : Math.max(0, Math.round(myHaul)));
  const record = {
    attackerUid: uid,
    attackerTurtle: String(turtle.name || '').slice(0, MAX_NAME_LEN),
    defenderUid: foe.uid,
    defenderTurtle: String(foe.name || '').slice(0, MAX_NAME_LEN),
    attackerWon: outcome.won,
    amount,
    tier: tier.id,
    unsettledFor: foe.uid,
  };
  try { await recordBattle(record); } catch (e) { console.error('recordBattle failed:', e); }
  return { ...record, chance: outcome.chance, foe };
}

// ── BATTLES ─────────────────────────────────────────────────────────────────

const battlesCol = () => collection(db, 'battles');

/**
 * Turtles who are out on the road, as a query Firestore can actually serve.
 *
 * Filtered on `quest.tier` rather than on `quest` itself, and that is not a
 * stylistic choice: Firestore's automatic indexes cover map SUBFIELDS, not the
 * map as a whole, so `where('quest', '!=', null)` would need a hand-built index
 * this project has no way to deploy — there is no firestore.indexes.json and
 * the workflow ships rules only. A turtle at home has no `quest.tier` at all,
 * so the subfield filter excludes him for free.
 *
 * ONE EQUALITY FILTER, deliberately. Two would make it a composite index and
 * the same problem again. `pendingBattles` is written the same way, and for
 * the same reason.
 *
 * It takes the first thirty by document id rather than a true random sample,
 * which means the same players are candidates most often. That is a fairness
 * wrinkle worth fixing when the roster is big enough for it to matter; a
 * random sample needs either an indexed shuffle key or a cursor, and neither
 * is worth carrying while the whole game is admin-only.
 */
const battlesCandidates = () => query(collection(db, 'turtles'),
  where('quest.tier', 'in', QUEST_TIERS.map(t => t.id)));

/**
 * Find somebody to fight: a turtle who is out on the road right now.
 *
 * Only turtles mid-quest are candidates, and that is the design rather than a
 * shortcut. A turtle asleep at home is carrying nothing, so robbing him would
 * pay zero and the encounter would be a cutscene about an empty satchel. It
 * also means the risk lands on the players who are actually playing, which is
 * the only place risk belongs.
 *
 * Returns null on any failure — no opponents online, an offline phone, a
 * refused read. A claim with no opponent is simply a claim, and that is the
 * right way for this to degrade: never block bringing your own turtle home
 * because the roster could not be read.
 */
export async function findOpponent(uid, now = Date.now(), rand = Math.random) {
  try {
    const snap = await getDocs(query(battlesCandidates(), limit(30)));
    const pool = [];
    snap.forEach(d => {
      if (d.id === uid) return;
      const other = { uid: d.id, ...d.data() };
      if (other.quest?.captured) return;      // he has troubles of his own
      if (carrying(other, now) <= 0) return;  // nothing on him worth taking
      pool.push(other);
    });
    if (!pool.length) return null;
    return pool[Math.floor(rand() * pool.length)];
  } catch { return null; }
}

/**
 * Write the battle down.
 *
 * This document is the ONLY link between the two sides, and it is what the
 * defender's next visit reads to learn he was robbed. It is signed by the
 * attacker — `attackerUid` must be the caller — which does not make a forged
 * one impossible, but does make every one of them attributable: the coin
 * tracker can line the battles up against the coins that moved, and a player
 * inventing opponents shows up as battles nobody else's turtle ever fought.
 */
export async function recordBattle(fields) {
  return addDoc(battlesCol(), { ...fields, settled: false, createdAt: serverTimestamp() });
}

/** Battles this player has not yet settled — what he owes, or what is owed to
 *  him. Read on opening the game; see settleBattle. */
export async function pendingBattles(uid) {
  if (!uid) return [];
  try {
    // `unsettledFor` holds the defender's uid while the battle is open and is
    // blanked when it is settled, so ONE equality filter finds exactly the
    // open ones. Filtering on defenderUid AND settled would be a composite
    // index — see battlesCandidates. The document itself is never deleted;
    // it simply drops out of this query, which keeps the receipt for the coin
    // tracker while keeping the query free.
    const snap = await getDocs(query(battlesCol(),
      where('unsettledFor', '==', uid), limit(20)));
    const out = [];
    snap.forEach(d => out.push({ id: d.id, ...d.data() }));
    return out;
  } catch { return []; }
}

/**
 * Settle one battle on the defender's side: pay what was won, or hand over
 * what was lost.
 *
 * DEFERRED, BECAUSE IT HAS TO BE. The attacker cannot touch the defender's
 * balance — rules judge one document at a time, so there is no write the
 * attacker could make that would debit somebody else. The defender's own
 * client applies it on his next visit, and the battle document is flipped to
 * settled in the same breath so it can never be applied twice.
 *
 * A defender who never opens the game never pays, and that is accepted: the
 * alternative is a rule that lets one player write to another's balance, which
 * would be worth vastly more to an attacker than any satchel.
 *
 * The debit is clamped to what he actually has. A battle must not be able to
 * push somebody negative — a player who logs in to a balance of minus forty
 * thousand has been given a bill, not a game.
 */
export async function settleBattle(uid, battle) {
  const won = !battle.attackerWon;
  let delta = Math.min(Math.max(0, Math.round(battle.amount || 0)), MAX_STEAL);
  if (delta > 0) {
    if (!won) {
      const snap = await getDoc(doc(db, 'users', uid));
      const have = snap.exists() && typeof snap.data().coins === 'number' ? snap.data().coins : 0;
      delta = Math.min(delta, Math.max(0, have));
    }
    if (delta > 0) {
      await updateDoc(doc(db, 'users', uid), {
        coins: increment(won ? delta : -delta),
        ttBattleAt: serverTimestamp(),
      });
      logCoins({
        uid, source: 'turtleBattle', amount: won ? delta : -delta,
        detail: won
          ? `${battle.defenderTurtle} saw off ${battle.attackerTurtle}`
          : `${battle.defenderTurtle} was robbed by ${battle.attackerTurtle}`,
      });
    }
  }
  // Flipped even when nothing moved, so a battle worth zero coins — or one a
  // broke defender could not pay — does not come back every time he opens the
  // game.
  await updateDoc(doc(db, 'battles', battle.id), {
    settled: true, settledAt: serverTimestamp(), unsettledFor: '',
  });
  return won ? delta : -delta;
}

/**
 * Buy the next rank on a track — with coins, or with a free rank earned at a
 * milestone.
 *
 * A FREE RANK MOVES NO COINS AT ALL, which is what makes it cheap to secure:
 * there is no balance write, so there is nothing on the user document to
 * bound. The whole of what stops it being minted is on the turtle document —
 * `tokensUsed` may never run ahead of what `lifetime` has earned, and
 * `lifetime` is bounded on every write that moves it.
 */
export async function upgradeTrack(uid, turtle, trackId, useToken = false) {
  const rank = clampRank(turtle?.[trackId]);
  const cost = upgradeCost(rank);
  if (cost === null) throw new Error('Already at the top');
  if (rank + 1 > rankAllowed(turtle)) {
    throw new Error(upgradeBlockedReason(turtle, trackId));
  }

  if (useToken) {
    if (tokensAvailable(turtle) <= 0) throw new Error('No free upgrades earned');
    await updateDoc(turtleRef(uid), {
      [trackId]: rank + 1, tokensUsed: increment(1),
    });
    // No coin line, because no coins moved. The tracker rebuilds balances by
    // adding its lines up, and a line for a purchase nobody paid for would
    // make this player fail the balance audit.
    return rank + 1;
  }

  const snap = await getDoc(doc(db, 'users', uid));
  const coins = snap.exists() && typeof snap.data().coins === 'number' ? snap.data().coins : 0;
  if (coins < cost) throw new Error('Not enough coins');

  // Coins first here, and deliberately the opposite way round from the payouts
  // above: every one of these pairs is written so that a failure between them
  // costs the PLAYER's side nothing they had, rather than handing out something
  // they did not pay for.
  await updateDoc(doc(db, 'users', uid), {
    coins: increment(-cost),
    ttUpgradeAt: serverTimestamp(),
  });
  await updateDoc(turtleRef(uid), { [trackId]: rank + 1 });
  logCoins({
    uid, source: 'turtleUpgrade', amount: -cost, stake: cost,
    detail: `${TRACKS.find(t => t.id === trackId)?.name} to rank ${rank + 1}`,
  });
  return rank + 1;
}

/**
 * THE DAILY WHEEL: take hours off a trip he is already on.
 *
 * One write, and it only ever shortens a quest that already exists. The haul
 * is untouched — `questHaul` does not read `ms` — so the wheel changes WHEN a
 * quest pays and never how much. That distinction is the whole reason this is
 * safe where a permanent speed boost would not have been; see the header of
 * turtleSpin.js.
 *
 * `rushedAt` is server-stamped and the rules require twenty-four hours between
 * them, so the phone's clock cannot buy a second spin.
 */
export async function spinRush(uid, turtle, prizeHours) {
  if (isGuest()) throw new Error('Create an account to raise a turtle');
  const blocked = spinBlockedReason(turtle);
  if (blocked) throw new Error(blocked);
  const ms = rushedQuestMs(turtle, prizeHours);
  await updateDoc(turtleRef(uid), {
    quest: { ...turtle.quest, ms },
    rushedAt: serverTimestamp(),
  });
  return ms;
}

/**
 * USE AN ARTIFACT.
 *
 * Four of the five hang a CHARM on the turtle that his next quest spends —
 * that is why they must be used before he sets off, and why the quest clears
 * them whether it went well or not. The fifth, the Staff, acts on a quest
 * already running.
 *
 * Only the Staff is defended by a rule, and that is a finding rather than a
 * shortcut: it is the only one that moves a payout clock. The others buy luck
 * a player could have had anyway — see the ledger at the top of
 * turtleArtifacts.js for what each is worth to somebody who defeats its
 * cooldown, which in three cases is nothing at all.
 */
export async function spendArtifact(uid, turtle, id) {
  if (isGuest()) throw new Error('Create an account to raise a turtle');
  const blocked = artifactBlockedReason(turtle, id);
  if (blocked) throw new Error(blocked);
  const stamp = stampField(id);

  if (id === 'staff') {
    // Ends the journey where it stands. `ms` is cut to exactly how long he has
    // been gone, so the quest is due NOW rather than retroactively shorter —
    // the difference matters because everything else reads that number.
    const started = tsMillis(turtle.quest.startedAt);
    const elapsed = Math.max(0, Date.now() - started);
    // ...BUT NEVER BEFORE THE HAUL CAN BE BANKED.
    //
    // This is what the report was. The rules refuse a quest payout inside 80
    // minutes of the last one, because 80 minutes is the shortest a quest can
    // legitimately be — so two honest claims are never closer. The Staff is the
    // one thing that can put a claim minutes after the previous one, and
    // claimQuest clears the quest before it pays: the refusal did not delay the
    // haul, it destroyed it.
    //
    // So the Staff ends the journey now or at the first moment it can be paid
    // for, whichever is later. In practice that is always now — you have to
    // have claimed something in the last 80 minutes for it to be anything else
    // — and when it is not, the player waits minutes instead of losing 75,000
    // coins.
    const tier = tierById(turtle.quest.tier);
    const wait = await payoutWaitFor(uid, questStampFor(tier));
    const ms = Math.min(turtle.quest.ms || 0, elapsed + wait);
    await updateDoc(turtleRef(uid), {
      quest: { ...turtle.quest, ms },
      [stamp]: serverTimestamp(),
    });
    return artifactById(id);
  }

  if (id === 'compass') {
    // Nothing to store. The board is dealt from the turtle each time it is
    // read, so a fresh hand is a stamp and a re-render.
    await updateDoc(turtleRef(uid), { [stamp]: serverTimestamp() });
    return artifactById(id);
  }

  await updateDoc(turtleRef(uid), {
    charms: { ...(turtle.charms || {}), [id]: true },
    [stamp]: serverTimestamp(),
  });
  return artifactById(id);
}

/**
 * PRESTIGE: send a maxed turtle round again.
 *
 * ONE WRITE, and everything it touches is on the turtle document — the ranks
 * go back to one and `prestige` goes up by one. No coins move, so there is
 * nothing on the user document to bound and nothing to log.
 *
 * What SURVIVES is as deliberate as what resets. `lifetime` stays, because it
 * is the record of everything he has ever brought home and a milestone he
 * genuinely earned should not un-happen. `tokensUsed` stays with it, and that
 * pairing is the important one: resetting the counter without the total would
 * hand out five fresh free ranks on every prestige, which is the whole ladder
 * turned into an exploit. Cosmetics stay because they were found, not bought.
 */
export async function prestigeTurtle(uid, turtle) {
  if (isGuest()) throw new Error('Create an account to raise a turtle');
  if (!canPrestige(turtle)) throw new Error('He is not ready for that yet');
  await updateDoc(turtleRef(uid), {
    fortune: 1, speed: 1, shell: 1, satchel: 1,
    prestige: prestigeLevel(turtle) + 1,
  });
  return prestigeLevel(turtle) + 1;
}

/**
 * Admin: start somebody's turtle over.
 *
 * Deletes the document rather than writing a fresh one back, and the
 * difference matters: the next time they open the game they get the HATCHERY,
 * name and colours and all, exactly as a new player does. A reset that left a
 * blank turtle sitting there would have taken away their progress and their
 * fresh start in the same stroke.
 *
 * It takes their turtle's coins with it — anything sitting in the satchel, and
 * a quest in progress. That is what "restart" means, and it is why the button
 * asks first.
 *
 * The rate-limit stamps on the user doc (ttAt and friends) are deliberately
 * left alone. They are not progress, they are the clock the security rules
 * measure a payout against, and clearing them would hand a fresh turtle an
 * instant full satchel.
 */
export async function adminResetTurtle(uid) {
  await deleteDoc(turtleRef(uid));
}

/** Firestore Timestamp | number | null → millis. Quest and collection times
 *  arrive as Timestamps from the wire but as sentinels immediately after a
 *  write, so both shapes have to be tolerated everywhere they are read. */
export function tsMillis(v) {
  if (!v) return 0;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v === 'number') return v;
  return 0;
}
