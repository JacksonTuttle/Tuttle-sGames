/**
 * tiger.js — the idle-combat game, and the one problem that shaped all of it.
 *
 * Your tiger fights, endlessly. He swings on his own whether the app is open
 * or not, and when you are watching you can tap to hit alongside him. Every
 * creature he puts down pays coins, and the creatures get tougher as he does.
 *
 * THE CLOCK PROBLEM, WHICH IS WHY THIS IS NOT BUILT LIKE THE TURTLE.
 *
 * The turtle is safe because time is the server's. A quest takes real hours,
 * `serverTimestamp()` stamps the start, and the rules refuse a claim before it
 * is due — every payout is bounded by what elapsed time could have produced.
 *
 * A tap game has no such clock. "I tapped five thousand times and killed three
 * hundred creatures" is, from the server's side, indistinguishable from typing
 * a number into a console. There is no minimum duration to lean on either: a
 * fast tapper and a script look identical, because the only difference between
 * them is a rate nobody can measure from one write.
 *
 * So the combat is NOT verified. It cannot be. What is bounded instead is the
 * money, twice over:
 *
 *   · A RATE CEILING — coins per millisecond of elapsed time, measured off a
 *     server stamp. This is the satchel rule, and it is what stops a burst: a
 *     second claim a minute after the first is allowed roughly a minute's
 *     worth, whatever the client says it earned.
 *
 *   · A DAILY CEILING — the same shape golf and Word Hunt already use for
 *     their for-fun modes. The rate ceiling alone would not be enough, because
 *     a forger does not need bursts; they can simply claim the maximum rate
 *     continuously, all day. The daily cap is what makes that worth a known,
 *     small number instead of an unbounded one.
 *
 * Neither ceiling knows anything about combat, and that is the point. The
 * simulation can be as elaborate as it likes on the client — crits, waves,
 * whatever — because none of it is load-bearing. Only the two numbers are.
 *
 * WHERE THIS SITS IN THE ECONOMY: a fully-upgraded tiger is worth about
 * 100,000 coins a day, deliberately the same slot as a fully-upgraded turtle.
 * Idle alone gets you about 40% of that; playing actively gets you the rest.
 * So tapping is worth roughly two and a half times leaving it alone, which is
 * enough to make active play matter without making it compulsory.
 */
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, onSnapshot, serverTimestamp, increment,
} from 'firebase/firestore';
import { db } from '../firebase';
import { isGuest } from './guest';
import { logCoins } from './coinLog';

export const TIGER_GAME_KEY = 'tigerClaws';

// ── UPGRADES ────────────────────────────────────────────────────────────────

export const MAX_RANK = 10;

/**
 * Three tracks, exactly the three that were asked for.
 *
 * Power is the tap, Speed is the automatic swing, Fury is the critical hit.
 * They are deliberately not interchangeable: Power only pays while you are
 * watching, Speed only pays while you are not, and Fury multiplies both. A
 * player who never taps still wants Speed; a player who taps constantly wants
 * Power; everybody wants Fury eventually.
 */
export const TRACKS = [
  { id: 'power', name: 'Power', icon: '🗡️', desc: 'Every tap of yours hits harder.' },
  { id: 'speed', name: 'Speed', icon: '⚡', desc: 'He swings faster on his own, awake or not.' },
  { id: 'fury',  name: 'Fury',  icon: '🔥', desc: 'Bigger and more frequent critical hits, on his swings and yours.' },
];

/**
 * What each rank multiplies its track by.
 *
 * The turtle's Fortune curve, deliberately unchanged: flat early so the first
 * upgrades are affordable, steep late so a maxed tiger is an achievement. Its
 * top of 50x is what puts a maxed tiger in the same economy slot as a maxed
 * turtle — 2,000 coins a day becomes 100,000 — and two games that are meant to
 * be alternatives should not be a choice between one that pays and one that
 * does not.
 */
export const TRACK_MULT = [1, 1.6, 2.5, 4, 6.5, 10, 16, 25, 38, 50];

export const UPGRADE_COST = [1500, 3800, 8500, 19000, 42000, 95000, 210000, 460000, 1000000];
export const upgradeCost = (rank) => (rank >= MAX_RANK ? null : UPGRADE_COST[rank - 1]);

function clampRank(r) {
  const n = Math.floor(Number(r) || 1);
  return Math.min(MAX_RANK, Math.max(1, n));
}

export const ranks = (t = {}) => ({
  power: clampRank(t.power),
  speed: clampRank(t.speed),
  fury: clampRank(t.fury),
});

const mult = (rank) => TRACK_MULT[clampRank(rank) - 1];

// ── COMBAT ──────────────────────────────────────────────────────────────────

/**
 * HOW HARD HE HITS, AND HOW OFTEN.
 *
 * Deliberately plain numbers rather than a simulation with real units. What
 * the screen needs is "how long does a creature take" and "what does it pay",
 * and everything here exists to answer those two.
 */
export const BASE_TAP = 8;          // damage from one tap of yours
export const BASE_SWING = 5;        // damage from one automatic swing
export const BASE_SWING_MS = 1100;  // how often he swings, unupgraded

/** Damage from a tap. */
export const tapDamage = (t) => Math.round(BASE_TAP * mult(ranks(t).power));

/** Damage from one of his own swings. */
export const swingDamage = (t) => Math.round(BASE_SWING * mult(ranks(t).speed));

/** Millis between his swings. Floored — a swing every few milliseconds is not
 *  a faster tiger, it is a lag spike. */
export const swingInterval = (t) =>
  Math.max(220, Math.round(BASE_SWING_MS / Math.sqrt(mult(ranks(t).speed))));

/**
 * CRITS. Fury raises both how often and how much, which is what makes it the
 * track that improves whatever you were already doing.
 */
export const critChance = (t) => Math.min(0.5, 0.05 + (ranks(t).fury - 1) * 0.045);
export const critMult = (t) => 2 + (ranks(t).fury - 1) * 0.35;

/** Damage his own attacks do per second, ignoring taps — the idle half. */
export function dps(t) {
  const perSwing = swingDamage(t) * (1 + critChance(t) * (critMult(t) - 1));
  return perSwing * (1000 / swingInterval(t));
}

/**
 * HOW TOUGH THE CREATURES ARE.
 *
 * Scaled to the tiger rather than to a wave counter, and that is the design
 * decision worth explaining. "Every creature has more health than the last"
 * left to run forever means either the tiger stalls out completely or the
 * numbers reach the millions by the evening — and with a hard daily cap on
 * earnings, a runaway curve does nothing except reach the cap sooner and then
 * stop, which is the worst possible pacing.
 *
 * So the creatures grow with him and a kill always takes about the same time.
 * What actually grows is what a kill PAYS. From the player's side it reads the
 * same as Brayden described it — they get tougher every time — and it stays
 * balanceable against a fixed daily budget.
 */
export const KILL_SECONDS = 6;

/** A creature's health, given who is hitting it. */
export const creatureHp = (t) => Math.max(1, Math.round(dps(t) * KILL_SECONDS));

/**
 * The creatures themselves. Cosmetic — they cycle as you go — but the cycling
 * is most of what makes an idle game readable: without it there is no way to
 * tell that anything is happening.
 */
export const FOES = [
  { id: 'boar',    name: 'Tusked Boar',    icon: '🐗' },
  { id: 'serpent', name: 'River Serpent',  icon: '🐍' },
  { id: 'ape',     name: 'Grey Ape',       icon: '🦍' },
  { id: 'croc',    name: 'Old Crocodile',  icon: '🐊' },
  { id: 'raptor',  name: 'Crested Raptor', icon: '🦖' },
  { id: 'buffalo', name: 'Black Buffalo',  icon: '🐃' },
];

export const foeAt = (kills) => FOES[Math.abs(Math.floor(kills)) % FOES.length];

// ── WHAT IT PAYS ────────────────────────────────────────────────────────────

/**
 * THE DAILY BUDGET, and the two numbers the whole economy hangs off.
 *
 * A fully-upgraded tiger is worth about 100,000 coins a day — the same slot as
 * a fully-upgraded turtle, on purpose, because two games that are supposed to
 * be alternatives should not be a choice between one that pays and one that
 * does not.
 *
 * A fresh tiger is worth about 2,000, which is roughly a good round of golf.
 * Same two ends the turtle was balanced against.
 */
export const BASE_DAILY = 2000;

/** What this tiger may earn in a day, before any ceiling the rules impose. */
export function dailyBudget(t) {
  const r = ranks(t);
  const power = (mult(r.power) + mult(r.speed) + mult(r.fury)) / 3;
  return Math.round(BASE_DAILY * power);
}

/**
 * The most a fully-upgraded tiger can earn in a day. Mirrored by the rules —
 * they cannot know a tiger's ranks while judging a write to the user document,
 * so they enforce this maximum and the client enforces the real one.
 */
export const MAX_DAILY = Math.round(BASE_DAILY * TRACK_MULT[MAX_RANK - 1]);

/**
 * IDLE'S SHARE. Left completely alone for a full day, he earns this much of
 * his budget; the rest is what tapping is for.
 *
 * Forty percent is the number that makes active play worth about two and a
 * half times idle play. Much higher and tapping is pointless; much lower and
 * the game punishes anybody who cannot sit and tap, which is most people most
 * of the time.
 */
export const IDLE_SHARE = 0.4;

export const idlePerHour = (t) => (dailyBudget(t) * IDLE_SHARE) / 24;

/**
 * HOW MANY KILLS A FULL DAY'S BUDGET IS WORTH.
 *
 * This is the game's pacing dial, and it is set against a stopwatch rather
 * than against the maths. Tapping alongside his swings roughly quarters the
 * time a creature takes, so 1,800 kills is about forty-five minutes of active
 * play to earn a whole day's budget. Ten minutes would finish the game before
 * lunch; three hours would make it a job.
 *
 * It also has to leave room under the RATE ceiling: 100,000 coins across
 * forty-five minutes is about 37 a second against a ceiling of 50, so the
 * hardest-playing honest player still has headroom. Cutting this number
 * without checking that is how you build a game whose best players are the
 * ones the server refuses.
 */
export const KILLS_FOR_BUDGET = 1800;

/** What one kill pays. Derived from the budget, so the two can never drift. */
export function coinsPerKill(t) {
  return Math.max(1, dailyBudget(t) / KILLS_FOR_BUDGET);
}

/**
 * THE RATE CEILING, in coins per second.
 *
 * The whole daily budget compressed into the shortest time an honest player
 * could physically claim it, with headroom. A maxed tiger tapping flat out
 * roughly doubles his kill rate, so his best sustained earning is about
 * 2 x MAX_DAILY / 24h — call it fifty a second and be done with it. Generous
 * on purpose: this ceiling exists to stop a burst, and the DAILY cap is what
 * actually bounds the total.
 */
export const MAX_COINS_PER_SEC = 50;

/** The pending pile: what he has killed while you were away, in coins. */
export function idleCoins(t, since, now = Date.now()) {
  if (!since) return 0;
  const hours = Math.max(0, now - since) / 3600000;
  const earned = idlePerHour(t) * hours;
  return Math.max(0, Math.floor(Math.min(earned, idleCap(t))));
}

/** Idle stops once it has banked this much, so leaving the app shut for a week
 *  is not a week of income. Twelve hours' worth — enough that a normal night
 *  loses nothing, short enough that checking in matters. */
export const IDLE_CAP_HOURS = 12;
export const idleCap = (t) => Math.floor(idlePerHour(t) * IDLE_CAP_HOURS);

// ── THE DAY ─────────────────────────────────────────────────────────────────

/** The app's day boundary, matching every other daily reset in the game. */
export const todayKey = () =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });

/** How much of today's budget is left. */
export function remainingToday(t, user) {
  const spent = user?.tgDate === todayKey() ? Math.max(0, user.tgEarnedToday || 0) : 0;
  return Math.max(0, dailyBudget(t) - spent);
}

export const earnedToday = (user) =>
  (user?.tgDate === todayKey() ? Math.max(0, user.tgEarnedToday || 0) : 0);

// ── FIRESTORE ───────────────────────────────────────────────────────────────

const tigerRef = (uid) => doc(db, 'tigers', uid);

export const MAX_NAME_LEN = 16;

export function newTiger(name) {
  return {
    name: String(name).trim().slice(0, MAX_NAME_LEN),
    power: 1, speed: 1, fury: 1,
    kills: 0,
    claimedAt: serverTimestamp(),
    createdAt: serverTimestamp(),
  };
}

export function validateTigerName(raw) {
  const name = String(raw || '').trim();
  if (!name) return 'Give him a name';
  if (name.length > MAX_NAME_LEN) return `${MAX_NAME_LEN} characters at most`;
  if (!/^[a-zA-Z0-9 '-]+$/.test(name)) return 'Letters, numbers, spaces and hyphens only';
  return null;
}

export function listenTiger(uid, callback) {
  if (!uid) { callback(null); return () => {}; }
  return onSnapshot(tigerRef(uid),
    snap => callback(snap.exists() ? { uid, ...snap.data() } : null),
    (e) => { console.error('listenTiger failed:', e); callback(null); });
}

export async function createTiger(uid, name) {
  if (isGuest()) throw new Error('Create an account to raise a tiger');
  const err = validateTigerName(name);
  if (err) throw new Error(err);
  await setDoc(tigerRef(uid), newTiger(name));
}

/**
 * Bank what has been earned — idle, taps, or both.
 *
 * TWO WRITES, AND THE ORDER MATTERS, exactly as with the turtle. The tiger doc
 * is stamped first and the coins move second. If the second fails the player
 * has lost that pile, which is the safe direction; the other order would pay
 * out and leave the pile intact, and a player who noticed could tap it forever.
 *
 * `amount` is whatever the client's simulation says was earned. It is not
 * verified and cannot be — see the header. It is BOUNDED, here by the day's
 * remaining budget and on the server by the rate and the daily cap.
 */
export async function claimCoins(uid, tiger, amount, user, kills = 0) {
  if (isGuest()) throw new Error('Create an account to raise a tiger');
  const room = remainingToday(tiger, user);
  const pay = Math.max(0, Math.min(Math.floor(amount), room, MAX_DAILY));
  if (pay <= 0) return 0;

  await updateDoc(tigerRef(uid), {
    claimedAt: serverTimestamp(),
    kills: increment(Math.max(0, Math.floor(kills))),
  });
  await updateDoc(doc(db, 'users', uid), {
    coins: increment(pay),
    tgAt: serverTimestamp(),
    tgDate: todayKey(),
    tgEarnedToday: earnedToday(user) + pay,
  });
  logCoins({ uid, source: 'tiger', amount: pay, detail: `${tiger.name} — ${kills} felled` });
  return pay;
}

/** Buy the next rank on a track. Coins first, for the same reason the turtle
 *  does it that way: a failure between the two writes must never hand out
 *  something nobody paid for. */
export async function upgradeTrack(uid, tiger, trackId) {
  const rank = clampRank(tiger?.[trackId]);
  const cost = upgradeCost(rank);
  if (cost === null) throw new Error('Already at the top');
  const snap = await getDoc(doc(db, 'users', uid));
  const coins = snap.exists() && typeof snap.data().coins === 'number' ? snap.data().coins : 0;
  if (coins < cost) throw new Error('Not enough coins');

  await updateDoc(doc(db, 'users', uid), {
    coins: increment(-cost),
    tgUpgradeAt: serverTimestamp(),
  });
  await updateDoc(tigerRef(uid), { [trackId]: rank + 1 });
  logCoins({
    uid, source: 'tigerUpgrade', amount: -cost, stake: cost,
    detail: `${TRACKS.find(t => t.id === trackId)?.name} to rank ${rank + 1}`,
  });
  return rank + 1;
}

/** Admin: start somebody's tiger over. Deletes rather than blanking, so the
 *  next visit shows the naming screen — the same call the turtle's reset makes
 *  and for the same reason. */
export async function adminResetTiger(uid) {
  await deleteDoc(tigerRef(uid));
}

/** Firestore Timestamp | number | null → millis. */
export function tsMillis(v) {
  if (!v) return 0;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v === 'number') return v;
  return 0;
}
