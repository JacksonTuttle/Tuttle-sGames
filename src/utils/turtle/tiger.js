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
 * WHERE THIS SITS IN THE ECONOMY — and it moved when the hunt stopped being
 * its own game.
 *
 * It used to be worth 100,000 a day on its own, the same slot as a maxed
 * turtle, because it WAS a separate game and a separate game that pays nothing
 * is not one. Folded into the tycoon that would have been a straight doubling:
 * one game paying 200,000 a day, twice what everything else was balanced
 * against.
 *
 * So the two halves share one allowance now. The turtle converts TIME into
 * coins and the hunt converts ATTENTION, and between them the tycoon is worth
 * near 144,000 a day — about a quarter more than a perfectly-played maxed
 * turtle made alone.
 *
 * BEING PRECISE ABOUT WHAT "SHARED" MEANS HERE, because it is not a live
 * shared counter. Making it one would mean every turtle payout — idle, quest,
 * escape, battle — also stamping a common daily total, which is four more
 * rules clauses on a document whose ruleset is already the second largest in
 * the app. Instead the hunt's own ceiling is set to the GAP: what a turtle
 * realistically leaves on the table by not being checked on every two hours.
 *
 * The effect is the one that was wanted. A player who chains quests perfectly
 * gains little from hunting; a player who checks in twice a day closes most of
 * the difference by playing. The hunt is the catch-up limb, which is exactly
 * what an active half should be.
 */
import {
  doc, getDoc, updateDoc, writeBatch, serverTimestamp, increment,
} from 'firebase/firestore';
import { db } from '../../firebase';
import { isGuest } from '../social/guest';
import { todayDateStr } from '../dayKey';
import { logCoins } from '../economy/coinLog';
import {
  biteMult, focusBonus, ferocityBonus, prowlMult,
  GEARED_CRIT_CAP, GEARED_SWING_FLOOR_MS,
} from '../economy/gearStats';

/**
 * THE HUNT LIVES ON THE TURTLE'S DOCUMENT.
 *
 * It had its own collection when it was its own game. One game means one
 * document: a player has a turtle, and the turtle's owner also has a tiger.
 * Fields are prefixed `hunt` because `speed` already means something else on
 * this document and two tracks called Speed on one object is a bug waiting for
 * somebody to write the wrong one.
 */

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
  power: clampRank(t.huntPower),
  speed: clampRank(t.huntSpeed),
  fury: clampRank(t.huntFury),
});

/** The document field a track is stored in. Prefixed, because the turtle's own
 *  Speed sits on the same document and must never be moved by mistake. */
export const trackField = (id) => `hunt${id.charAt(0).toUpperCase()}${id.slice(1)}`;

/** Has the hunt been woken yet? It unlocks on the first quest brought home, so
 *  a new player learns the turtle before a second system lands on them. */
export const huntAwake = (t) => !!t?.huntName;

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

/**
 * GEAR IS APPLIED TO DAMAGE DEALT AND NOWHERE ELSE.
 *
 * Every function below takes an optional `equipped` — the user document's map
 * of what is worn. Left off, it is the bare tiger, which is what keeps every
 * existing caller and every existing test describing exactly what it did
 * before.
 *
 * Read the note above dps() before adding a fifth. The one place gear must
 * never reach is the baseline the creatures are sized against.
 */

/** Damage from a tap. */
export const tapDamage = (t, equipped) =>
  Math.round(BASE_TAP * mult(ranks(t).power) * biteMult(equipped));

/** Damage from one of his own swings. Gear speeds his swings up rather than
 *  hardening them — see swingInterval — so this one is rank alone. */
export const swingDamage = (t) => Math.round(BASE_SWING * mult(ranks(t).speed));

/** Millis between his swings. Floored — a swing every few milliseconds is not
 *  a faster tiger, it is a lag spike — and floored again, lower, once gear is
 *  in play, because a maxed tiger is already sitting on the bare floor and a
 *  Prowl bonus that could not go under it would be a stat that does nothing
 *  for exactly the players most likely to own it. */
export const swingInterval = (t, equipped) =>
  Math.max(
    GEARED_SWING_FLOOR_MS,
    Math.round(Math.max(220, Math.round(BASE_SWING_MS / Math.sqrt(mult(ranks(t).speed))))
      / prowlMult(equipped)),
  );

/**
 * CRITS. Fury raises both how often and how much, which is what makes it the
 * track that improves whatever you were already doing.
 *
 * Gear pushes crit chance past the bare cap of 0.5 but not past
 * GEARED_CRIT_CAP — a hit that is critical four times in five is not a
 * critical hit, it is the ordinary one with a bigger number on it.
 */
export const critChance = (t, equipped) => Math.min(
  GEARED_CRIT_CAP,
  Math.min(0.5, 0.05 + (ranks(t).fury - 1) * 0.045) + focusBonus(equipped),
);
export const critMult = (t, equipped) =>
  2 + (ranks(t).fury - 1) * 0.35 + ferocityBonus(equipped);

/**
 * Damage his own attacks do per second, ignoring taps — the idle half.
 *
 * DELIBERATELY GEAR-FREE, and this is the load-bearing line of the whole gear
 * system. creatureHp is dps × KILL_SECONDS, so anything that raises dps raises
 * the health of everything he is fighting by exactly the same factor. The first
 * cut of this passed `equipped` straight through and the result was a shotgun
 * that made the boars bigger and changed nothing else — every stat cancelled
 * itself out perfectly, which is the kind of bug that looks like it works.
 *
 * So this is the BARE tiger's output, it is what the creatures are sized
 * against, and gear is a genuine advantage on top of it rather than a treadmill
 * that speeds up to match. Pass `equipped` here and the feature silently
 * switches itself off.
 */
export function dps(t) {
  const perSwing = swingDamage(t) * (1 + critChance(t) * (critMult(t) - 1));
  return perSwing * (1000 / swingInterval(t));
}

/** What his own swings ACTUALLY do per second, gear and all. The number the
 *  screen should show, and the one that decides how fast a kill really is —
 *  as against dps(), which is the yardstick the creatures are cut to. */
export function gearedDps(t, equipped) {
  const perSwing = swingDamage(t)
    * (1 + critChance(t, equipped) * (critMult(t, equipped) - 1));
  return perSwing * (1000 / swingInterval(t, equipped));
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
/**
 * The hunt's own daily allowance, and why it is far smaller than it was.
 *
 * 600 a day at rank 1 rising to 30,000 fully upgraded — the GAP a turtle
 * leaves rather than a second full income.
 *
 * The honest arithmetic, since the first attempt at this quietly overshot: a
 * perfectly-played maxed turtle already makes about 114,000 a day, so somebody
 * playing BOTH halves flat out tops out near 144,000. That is roughly a
 * quarter more than the turtle alone, not the doubling a straight merge would
 * have been — and the players who gain most from it are the ones who cannot
 * check in every two hours, which is the point of an active limb.
 *
 * AND THEN THE PRESTIGE LADDER, which is what keeps that true over a long
 * game rather than only on the day it was balanced. The turtle's income
 * multiplies as it goes round; the hunt's did not, so the further a player got
 * the smaller the active half became beside the patient one — a gap that grew
 * on its own without anybody choosing it. Ten hunt prestiges at 2.5x take the
 * top from 30,000 to 75,000, which holds the ratio roughly where it was set
 * instead of letting it drift to a rounding error. See MAX_HUNT_PRESTIGE.
 */
export const BASE_DAILY = 600;

// ── PRESTIGE ────────────────────────────────────────────────────────────────

/**
 * SENDING A MAXED TIGER ROUND AGAIN — ten times, and no more.
 *
 * The turtle got this first and the tiger did not, which left a real hole. A
 * turtle's whole income scales with its twenty-five prestiges; the hunt's did
 * not scale with anything, so a player deep into the ladder found the active
 * half of their game had quietly shrunk to a rounding error beside the patient
 * half. Ten levels is what closes that gap without opening a different one.
 *
 * TEN RATHER THAN TWENTY-FIVE, and it is the same security argument that caps
 * the turtle. The daily ceiling in firestore.rules is what a LEGITIMATE maxed
 * tiger can earn, so it is also what a FORGED claim can mint — for everybody,
 * not just for whoever climbed the ladder. Every level here costs that ceiling
 * directly. Ten levels topping at two and a half times means the rules go from
 * 30,000 a day to 75,000 and never further: bounded, known, and paid once.
 *
 * It is a SHORTER ladder than the turtle's and a STEEPER one per rung, which
 * is deliberate. Twenty-five rungs worth 2.63x makes each one nearly
 * imperceptible; that is tolerable for the half of the game measured in weeks
 * of patience and wrong for the half measured in a session's attention. Ten
 * rungs to 2.5x gives each one something to show for itself.
 */
export const MAX_HUNT_PRESTIGE = 10;

/**
 * Indexed by level, so HUNT_PRESTIGE_MULT[0] is a tiger who has never done it.
 *
 * DIMINISHING, and never anything else. The steps shrink monotonically — a
 * quarter, then a fifth, on down to under a tenth — because a ladder whose
 * rungs get further apart pays most for being near the top, which is the
 * opposite of the intent and is the kind of mistake that is invisible in a
 * table of numbers. A test walks every step of it, as one does for the
 * turtle's.
 */
export const HUNT_PRESTIGE_MULT = [
  1, 1.25, 1.47, 1.66, 1.83, 1.98, 2.11, 2.23, 2.34, 2.43, 2.50,
];

export const huntPrestigeLevel = (t) =>
  Math.min(MAX_HUNT_PRESTIGE, Math.max(0, Math.floor(Number(t?.huntPrestige) || 0)));

/** What everything the hunt earns is multiplied by, forever. */
export const huntPrestigeMult = (t) => HUNT_PRESTIGE_MULT[huntPrestigeLevel(t)];

/** Only a tiger with all three claws at the top can go round again. */
export function canHuntPrestige(t) {
  if (!huntAwake(t)) return false;
  const r = ranks(t);
  return r.power === MAX_RANK && r.speed === MAX_RANK && r.fury === MAX_RANK
    && huntPrestigeLevel(t) < MAX_HUNT_PRESTIGE;
}

/** What the NEXT prestige would be worth, or null at the top of the ladder. */
export function nextHuntPrestige(t) {
  const lvl = huntPrestigeLevel(t);
  if (lvl >= MAX_HUNT_PRESTIGE) return null;
  return { level: lvl + 1, mult: HUNT_PRESTIGE_MULT[lvl + 1], from: HUNT_PRESTIGE_MULT[lvl] };
}

/** What this tiger may earn in a day, before any ceiling the rules impose. */
export function dailyBudget(t) {
  const r = ranks(t);
  const power = (mult(r.power) + mult(r.speed) + mult(r.fury)) / 3;
  return Math.round(BASE_DAILY * power * huntPrestigeMult(t));
}

/**
 * The most a fully-upgraded tiger can earn in a day. Mirrored by the rules —
 * they cannot know a tiger's ranks while judging a write to the user document,
 * so they enforce this maximum and the client enforces the real one.
 *
 * It includes the top of the prestige ladder, because it must: the rules see
 * only the user document, where there is no tiger to read a level off.
 */
export const MAX_DAILY = Math.round(
  BASE_DAILY * TRACK_MULT[MAX_RANK - 1] * HUNT_PRESTIGE_MULT[MAX_HUNT_PRESTIGE]
);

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

/**
 * The app's day boundary, matching every other daily reset in the game.
 *
 * That sentence was already the comment here, and it was a promise nothing
 * kept: this carried its own copy of the expression, so "matching" held only
 * for as long as nobody edited one of the four. It is now the same function.
 */
export const todayKey = todayDateStr;

/** How much of today's budget is left. */
export function remainingToday(t, user) {
  const spent = user?.tgDate === todayKey() ? Math.max(0, user.tgEarnedToday || 0) : 0;
  return Math.max(0, dailyBudget(t) - spent);
}

export const earnedToday = (user) =>
  (user?.tgDate === todayKey() ? Math.max(0, user.tgEarnedToday || 0) : 0);

// ── FIRESTORE ───────────────────────────────────────────────────────────────

const tigerRef = (uid) => doc(db, 'turtles', uid);

export const MAX_NAME_LEN = 16;

/** Waking him. An UPDATE on the turtle document rather than a create, because
 *  the document already exists — the turtle is in it. */
export function newTiger(name) {
  return {
    huntName: String(name).trim().slice(0, MAX_NAME_LEN),
    huntPower: 1, huntSpeed: 1, huntFury: 1,
    huntKills: 0,
    huntAt: serverTimestamp(),
  };
}

export function validateTigerName(raw) {
  const name = String(raw || '').trim();
  if (!name) return 'Give him a name';
  if (name.length > MAX_NAME_LEN) return `${MAX_NAME_LEN} characters at most`;
  if (!/^[a-zA-Z0-9 '-]+$/.test(name)) return 'Letters, numbers, spaces and hyphens only';
  return null;
}

export async function createTiger(uid, name) {
  if (isGuest()) throw new Error('Create an account to raise a tiger');
  const err = validateTigerName(name);
  if (err) throw new Error(err);
  await updateDoc(tigerRef(uid), newTiger(name));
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
    huntAt: serverTimestamp(),
    huntKills: increment(Math.max(0, Math.floor(kills))),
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

/**
 * Buy the next rank on a track.
 *
 * ONE BATCH. This was two writes with the coins leaving first, under a note
 * saying it was "the same reason the turtle does it that way" — which had
 * stopped being true: the turtle's own upgrade was moved into a batch with the
 * argument written out next to it, and this copy of the old shape was left
 * behind. See `upgradeTrack` in turtle.js and `buildOrUpgrade` in
 * warfare/baseStore.js, which had the same bug on four more paths.
 *
 * What it cost: "at times people say that they pay for things and they don't
 * get it — some of their coins go missing." A phone that loses the second
 * write has paid for a rank it does not hold, and the coin log shows the
 * debit and nothing else.
 */
export async function upgradeTrack(uid, tiger, trackId) {
  const rank = clampRank(tiger?.[trackField(trackId)]);
  const cost = upgradeCost(rank);
  if (cost === null) throw new Error('Already at the top');
  const snap = await getDoc(doc(db, 'users', uid));
  const coins = snap.exists() && typeof snap.data().coins === 'number' ? snap.data().coins : 0;
  if (coins < cost) throw new Error('Not enough coins');

  const write = writeBatch(db);
  write.update(doc(db, 'users', uid), {
    coins: increment(-cost),
    tgUpgradeAt: serverTimestamp(),
  });
  write.update(tigerRef(uid), { [trackField(trackId)]: rank + 1 });
  await write.commit();
  logCoins({
    uid, source: 'tigerUpgrade', amount: -cost, stake: cost,
    detail: `${TRACKS.find(t => t.id === trackId)?.name} to rank ${rank + 1}`,
  });
  return rank + 1;
}

/**
 * PRESTIGE: send a maxed tiger round again.
 *
 * ONE WRITE, and everything it touches is on the turtle document — the three
 * claws go back to rank one and `huntPrestige` goes up by one. No coins move,
 * so there is nothing on the user document to bound and nothing to log.
 *
 * `huntKills` SURVIVES, for the same reason the turtle's `lifetime` does: it is
 * the record of everything he has ever put down, and it drives which creature
 * you are looking at. A milestone genuinely reached should not un-happen. The
 * day's earnings survive too — they live on the user document and belong to the
 * day, not to the tiger.
 */
export async function prestigeHunt(uid, tiger) {
  if (isGuest()) throw new Error('Create an account to raise a tiger');
  if (!canHuntPrestige(tiger)) throw new Error('He is not ready for that yet');
  const next = huntPrestigeLevel(tiger) + 1;
  await updateDoc(tigerRef(uid), {
    huntPower: 1, huntSpeed: 1, huntFury: 1,
    huntPrestige: next,
  });
  return next;
}

/** Firestore Timestamp | number | null → millis. */
export function tsMillis(v) {
  if (!v) return 0;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v === 'number') return v;
  return 0;
}
