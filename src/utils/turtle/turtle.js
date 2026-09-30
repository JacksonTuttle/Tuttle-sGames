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
  doc, deleteDoc, getDoc, getDocFromServer, setDoc, updateDoc, onSnapshot,
  serverTimestamp, increment,
  collection, query, where, limit, getDocs, addDoc, arrayUnion, writeBatch,
} from 'firebase/firestore';
import { db } from '../../firebase';
import { GEAR_TIERS, MAX_NAME_LEN, validateTurtleName } from './turtleLooks';
import { isGuest } from '../social/guest';
import { logCoins } from '../economy/coinLog';
import { rollChest, tokensAvailable, hasCosmetic } from './turtleRewards';
import { spinBlockedReason, rushedQuestMs } from './turtleSpin';
import { artifactBlockedReason, stampField, artifactById } from './turtleArtifacts';
import {
  guardMult, hardinessMult, MISHAP_FLOOR,
} from '../economy/gearStats';
import {
  MAX_RANK, TRACKS, FORTUNE_MULT, SPEED_CUT, SATCHEL_HOURS, MISHAP_CHANCE, rankAllowed, upgradeBlockedReason, upgradeCost, MAX_PRESTIGE, PRESTIGE_MULT, prestigeLevel, prestigeMult, canPrestige, ranks, fortuneMult, clampRank,
} from './turtleRanks';
import { QUEST_TIERS, tierById, findRoad } from './turtleQuests';
import { ESCAPE_MULT, ESCAPE_GRADE, ESCAPE_LIVES } from './turtleEscape';
// The rank tables, the cost curve and the prestige ladder live in
// turtleRanks.js — see its header for why. Re-exported so no call site moved.
export {
  MAX_RANK, TRACKS, FORTUNE_MULT, SPEED_CUT, SATCHEL_HOURS, MISHAP_CHANCE, MISHAP_LOSS, UPGRADE_COST, RANK_GATE, rankGate, rankAllowed, upgradeBlockedReason, upgradeCost, MAX_PRESTIGE, PRESTIGE_MULT, prestigeLevel, prestigeMult, canPrestige, prestigeBlockedReason, huntRanks, huntPrestigeOf, nextPrestige, ranks, fortuneMult,
  PRESTIGE_BONUS, BONUS_LEVELS, nextPrestigeBonus, upcomingPrestigeBonus,
} from './turtleRanks';
// The milestone claim is a Firestore write and lives in its own file, for the
// same reason the lockpick and the rank tables do: turtle.js sits on a line
// ceiling and every block that can stand alone should. Re-exported so no call
// site moved.
export { claimPrestigeBonus } from './turtlePrestige';


// ── THE ESCAPE ──────────────────────────────────────────────────────────────
//
// The escape multiples and the lockpick itself live in turtleEscape.js — see
// its header for why. Re-exported so no call site moved; escapeReward is
// below because it needs questHaul.
export {
  ESCAPE_MULT, ESCAPE_GRADE, ESCAPE_LOCKS, ESCAPE_LIVES, escapeZone, escapeSpeed, advanceNeedle, ESCAPE_MARGIN, escapeZoneAt,
} from './turtleEscape';


/** What a finished escape pays: the haul, times the tier's multiple, times
 *  how cleanly it was done. */
export function escapeReward(tier, turtle, misses) {
  const grade = ESCAPE_GRADE[Math.min(misses, ESCAPE_GRADE.length - 1)];
  return Math.round(questHaul(tier, turtle) * (ESCAPE_MULT[tier.id] || 2) * grade);
}


// ── QUESTS ──────────────────────────────────────────────────────────────────
//
// The roads, the board and who knows which live in turtleQuests.js — see its
// header for why. Re-exported so no call site moved.
export {
  QUEST_TIERS, GRAND_TIERS, isGrandTier, STARTING_TIERS, FINDABLE_TIERS, knownTiers, ROAD_FIND_CHANCE, FIND_TAPER, findRoad, tierById, BOARD_SIZE, MAX_BOARD_SIZE, boardSize, questBoard,
} from './turtleQuests';

// ── THE MATHS ───────────────────────────────────────────────────────────────

/** Coins the turtle finds per hour while sitting at home, before the satchel
 *  fills. 25 an hour at rank 1 is 600 a day; ×50 at rank 10 is 30,000. */
export const BASE_RATE_PER_HOUR = 25;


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

/**
 * The same question against the live user document, FROM THE SERVER rather
 * than the cache. `getDoc` may answer out of the local copy, which on a phone
 * shut in a pocket since the last claim can be hours stale — so it would
 * report a cooldown clear that the server knows is not, wave the claim
 * through, and leave the rule to refuse the payout instead. This function
 * exists to STOP that; a cached read makes it advice.
 */
export async function payoutWaitFor(uid, stamp, now = Date.now()) {
  try {
    const snap = await getDocFromServer(doc(db, 'users', uid));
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
// The colours, patterns, gear stages and name rules live in turtleLooks.js —
// see its header for why they were moved out rather than this file's ceiling
// being raised a second time. Re-exported here so no call site had to change.
export {
  SHELL_COLORS, PATTERNS, colorById, ALL_COLORS, ALL_PATTERNS,
  GEAR_TIERS, MAX_NAME_LEN, validateTurtleName,
} from './turtleLooks';

// gearTier stays: it needs `ranks`, and turtleLooks importing this file back
// would make the pair circular.
export function gearTier(t) {
  const r = ranks(t);
  const total = r.fortune + r.speed + r.shell + r.satchel;
  let out = GEAR_TIERS[0];
  for (const g of GEAR_TIERS) if (total >= g.at) out = g;
  return { ...out, total };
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
 * THE STAMP IS `ttAt`. It was `ttCollectAt`, and the satchel therefore never
 * paid: the rules dispatch a user-doc write by its exact changed-field set,
 * `hasOnly(['coins', 'ttAt'])` is the satchel's only clause, and a write
 * carrying `coins` + `ttCollectAt` matches nothing — nor the plain-profile-edit
 * fallback, which refuses anything touching protectedUserFields() and `coins`
 * is first on that list. The satchel emptied anyway, because the turtle-doc
 * half is its own clause and that one was fine. Tap, reset, no coins. The
 * rules test wrote `ttAt` — the rule's spelling — so it passed against a
 * client that has never sent that field. See turtleFieldNames.test.js.
 *
 * AND BOTH HALVES ARE ONE BATCH. Stamped first and paid second used to be
 * called the safe direction, and it is — it is also a payout that can vanish.
 * All-or-nothing means a refusal costs a retry with the satchel still full.
 */
export async function collectSatchel(uid, turtle) {
  if (isGuest()) throw new Error('Create an account to raise a turtle');
  const since = tsMillis(turtle?.collectedAt);
  const amount = pendingCoins(turtle, since);
  if (amount <= 0) return 0;
  const batch = writeBatch(db);
  // `lifetime` rides along on the turtle write rather than getting one of its
  // own. It is what the milestones are measured against, so it has to move
  // exactly when the coins do — a separate write could fail on its own and
  // leave a player's landmarks permanently behind their earnings.
  batch.update(turtleRef(uid), {
    collectedAt: serverTimestamp(), lifetime: increment(amount),
  });
  batch.update(doc(db, 'users', uid), {
    coins: increment(amount),
    ttAt: serverTimestamp(),
  });
  await batch.commit();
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
 *
 * ── A CHARM ON THE TURTLE BRICKED THE WHOLE RESCUE ──────────────────────────
 *
 * "I did the lock thing which was 6 times, which I would have got 990,000
 * coins. It said not enough permission. I go out and go back in and it says
 * the rescue was already spent. I never received the coins."
 *
 * This write goes through isTurtleQuestEnd, which ends with
 * `request.resource.data.get('charms', null) == null` — a quest may not end
 * with a charm still hung on it. claimQuest sends `charms: null` for that
 * reason; this did not, so a player who hung a Trailmarker or a Banner and was
 * then captured had the write that ends the rescue refused.
 *
 * And it STAYED refused. markAttempt had already written `tried: true`, so the
 * screen showed "the rescue was already spent" — whose one button calls this
 * with `misses: null`, sending the same shape and being refused the same way.
 * The turtle could never come home and never be sent out again: not a lost
 * payout, a bricked save. A Shellward Charm turns a capture into an ordinary
 * homecoming, so the charm most people carry never reaches this path, which is
 * why it took this long to surface.
 *
 * THE QUEST IS ALSO CLEARED IN THE SAME WRITE THAT PAYS. claimQuest was
 * batched after the same report about a quest haul; its sibling was left
 * behind, and that is the half the charm bug then landed on.
 */
export async function resolveEscape(uid, turtle, misses) {
  const tier = tierById(turtle?.quest?.tier);
  if (!tier) throw new Error('He is not out');
  const freed = misses !== null && misses < ESCAPE_LIVES;
  const coins = freed ? escapeReward(tier, turtle, misses) : 0;
  const batch = writeBatch(db);
  batch.update(turtleRef(uid), {
    quest: null, collectedAt: serverTimestamp(), lifetime: increment(coins),
    // A rescue is still a homecoming. Counting it here as well as in
    // claimQuest is what stops a captured turtle being a voyage that never
    // happened — these are the only two ways a quest ever ends.
    voyages: increment(1),
    // Win or lose. A capture IS that quest ending, so the charm hung on it is
    // spent by it — see the header.
    charms: null,
  });
  if (coins > 0) {
    // Same split as the haul, and for the same reason: a grand rescue is worth
    // twice the biggest haul in the game, and the ordinary escape ceiling is
    // one a forger reaches every six hours.
    batch.update(doc(db, 'users', uid), {
      coins: increment(coins),
      ...(tier.grand ? { ttGrandAt: serverTimestamp() } : { ttEscapeAt: serverTimestamp() }),
    });
  }
  await batch.commit();
  // AFTER the commit, so the log only ever records coins that moved — a line
  // for a payment that never landed fails the tracker's balance audit.
  if (coins > 0) {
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

  // ONE BATCH, so there is no "between them" to lose anything in. This was
  // coins first, under a comment saying that order costs the player nothing
  // they had — which for a PURCHASE is backwards: paying and then failing is
  // exactly losing what they had and buying nothing with it.
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', uid), {
    coins: increment(-cost),
    ttUpgradeAt: serverTimestamp(),
  });
  batch.update(turtleRef(uid), { [trackId]: rank + 1 });
  await batch.commit();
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
