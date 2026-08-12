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
} from 'firebase/firestore';
import { db } from '../firebase';
import { isGuest } from './guest';
import { logCoins } from './coinLog';

export const TURTLE_GAME_KEY = 'turtleTycoon';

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
export const ESCAPE_MULT = { short: 2, day: 3, long: 4, epic: 6 };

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
 */
export function escapeZone(lockIndex, shellRank) {
  const base = [0.30, 0.22, 0.16][Math.min(lockIndex, 2)];
  return Math.min(0.45, base * (1 + (clampRank(shellRank) - 1) * 0.075));
}

/** How fast the needle sweeps, in full passes per second. */
export function escapeSpeed(lockIndex) {
  return [0.62, 0.78, 0.95][Math.min(lockIndex, 2)];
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
export const UPGRADE_COST = [2500, 5500, 12000, 26000, 58000, 130000, 285000, 625000, 1370000];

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
  { id: 'short',  name: 'Short Trip',   hours: 2,  haul: 100,  risk: 0.7, icon: '🌿',
    desc: 'A morning on the reef. Home before lunch.' },
  { id: 'day',    name: 'Day Journey',  hours: 6,  haul: 380,  risk: 1.0, icon: '🏝️',
    desc: 'Out past the sandbar and back by evening.' },
  { id: 'long',   name: 'Long Haul',    hours: 12, haul: 780,  risk: 1.3, icon: '🌋',
    desc: 'Over the ridge. He will be gone a while.' },
  { id: 'epic',   name: 'Great Voyage', hours: 24, haul: 1500, risk: 1.7, icon: '🌊',
    desc: 'A full day at sea. The richest road, and the roughest.' },
];

export const tierById = (id) => QUEST_TIERS.find(t => t.id === id) || null;

/** How many offers are on the board at once. Three is enough to be a choice
 *  and few enough to read on a phone without scrolling. */
export const BOARD_SIZE = 3;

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
  const seed = (tsMillis(turtle?.collectedAt) || 0) + (turtle?.name?.length || 0);
  const rand = mulberry(seed >>> 0);
  const rest = QUEST_TIERS.filter(t => t.id !== 'short');
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  const picked = [QUEST_TIERS[0], ...rest.slice(0, BOARD_SIZE - 1)];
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

/** Coins per hour at these ranks. */
export function ratePerHour(t) {
  return Math.round(BASE_RATE_PER_HOUR * fortuneMult(ranks(t).fortune));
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
  return Math.round(tier.haul * fortuneMult(ranks(t).fortune));
}

/** The chance this quest goes wrong: the turtle's own risk, scaled by how
 *  rough the road is. Capped below certainty — a quest that always goes wrong
 *  is not a risk, it is a tax. */
export function mishapChance(tier, t) {
  return Math.min(0.6, MISHAP_CHANCE[ranks(t).shell - 1] * tier.risk);
}

/**
 * Roll a finished quest. Returns what the turtle brings home and why.
 *
 * `rand` is injectable so tests can pin an outcome, the same shape every other
 * payout in this app uses.
 */
export function resolveQuest(tier, t, rand = Math.random) {
  const full = questHaul(tier, t);
  if (rand() >= mishapChance(tier, t)) return { coins: full, captured: false };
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
export const MAX_QUEST_HAUL = Math.max(
  ...QUEST_TIERS.map(t => Math.round(t.haul * FORTUNE_MULT[MAX_RANK - 1])));

/**
 * The most a single ESCAPE could pay: the dearest tier at full Fortune, times
 * its multiple, cleanly done. Mirrored by the rules, so the two must agree or
 * a maxed turtle's best rescue would be silently refused — which would look
 * like the game breaking for exactly the player who had invested most.
 */
export const MAX_ESCAPE = Math.round(
  Math.max(...QUEST_TIERS.map(t => t.haul * FORTUNE_MULT[MAX_RANK - 1] * (ESCAPE_MULT[t.id] || 2))));

/** The most a single collection could ever legitimately pay: a full satchel at
 *  full ranks. Also mirrored by the rules. */
export const MAX_COLLECT = Math.round(
  BASE_RATE_PER_HOUR * FORTUNE_MULT[MAX_RANK - 1] * SATCHEL_HOURS[MAX_RANK - 1]);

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

export const colorById = (id) => SHELL_COLORS.find(c => c.id === id) || SHELL_COLORS[0];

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

export async function fetchTurtle(uid) {
  if (!uid) return null;
  try {
    const snap = await getDoc(turtleRef(uid));
    return snap.exists() ? { uid, ...snap.data() } : null;
  } catch { return null; }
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
export async function customizeTurtle(uid, { name, color, pattern }) {
  const err = validateTurtleName(name);
  if (err) throw new Error(err);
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
  await updateDoc(turtleRef(uid), { collectedAt: serverTimestamp() });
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
  await updateDoc(turtleRef(uid), { quest: null, collectedAt: serverTimestamp() });
  if (coins > 0) {
    await updateDoc(doc(db, 'users', uid), {
      coins: increment(coins),
      ttEscapeAt: serverTimestamp(),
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
export async function claimQuest(uid, turtle, rand = Math.random) {
  const tier = tierById(turtle?.quest?.tier);
  if (!tier) throw new Error('He is not on a quest');
  if (!questDone(turtle)) throw new Error('He is still out');
  const result = resolveQuest(tier, turtle, rand);

  // TAKEN. Nothing is cleared and nothing is paid — the quest stays on the
  // document as captured, and the haul is what is at stake in the minigame.
  if (result.captured) {
    await markCaptured(uid, turtle);
    return { ...result, tier };
  }

  await updateDoc(turtleRef(uid), { quest: null, collectedAt: serverTimestamp() });
  if (result.coins > 0) {
    await updateDoc(doc(db, 'users', uid), {
      coins: increment(result.coins),
      ttQuestAt: serverTimestamp(),
    });
    logCoins({ uid, source: 'turtleQuest', amount: result.coins, detail: tier.name });
  }
  return { ...result, tier };
}

/** Buy the next rank on a track. */
export async function upgradeTrack(uid, turtle, trackId) {
  const rank = clampRank(turtle?.[trackId]);
  const cost = upgradeCost(rank);
  if (cost === null) throw new Error('Already at the top');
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
