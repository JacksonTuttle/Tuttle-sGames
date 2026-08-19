/**
 * baseStore.js — Turtle Warfare's writes, and the three places money crosses a
 * line the rules have to hold.
 *
 * The model lives in base.js and the battle in raid.js, both pure. This is the
 * only file that talks to Firestore, which keeps the two testable and keeps the
 * security argument in one place.
 *
 * ── WHERE COINS COME FROM, AND WHAT BOUNDS EACH ONE ─────────────────────────
 *
 * Three writes in this whole game can increase a balance, and each has its own
 * stamp so each gets its own clock. That separation is the same lesson the
 * grand roads taught: one ceiling wide enough for two very different payouts is
 * a ceiling that hands the fast one the slow one's size.
 *
 *   1. COLLECTING YOUR OWN TREASURY — `twAt`. Bounded by ELAPSED TIME at the
 *      best possible production rate, exactly like the turtle's satchel. This
 *      is the only true faucet in the game and it is the one that needs a rate
 *      rather than a lump ceiling: a flat cap would let somebody claim it over
 *      and over, while a rate makes the second claim in a minute worth about a
 *      minute's mining however large a number the client sends.
 *
 *   2. RAID LOOT — `twRaidAt`. A lump, bounded by MAX_LOOT and a cooldown,
 *      because a raid is not earned over time and there is nothing to measure
 *      it against. This is the one genuinely forgeable number in the game, and
 *      it is small on purpose: half of the fullest possible treasury.
 *
 *   3. Nothing else. A base upgrade only ever takes coins, which needs no
 *      cooldown at all — the worst a forged one does is cost the forger.
 *
 * ── AND THE ONE WRITE THAT TOUCHES SOMEBODY ELSE'S DOCUMENT ─────────────────
 *
 * A raid has to empty the treasury it just looted, and the raider is the only
 * one there. So the rules let a stranger write EXACTLY three fields on your
 * base — the treasury (downward only), the shield, and when it happened — and
 * nothing else.
 *
 * That is safe in a way the turtle battle could not be, and the difference is
 * worth stating: no coins live on the base document. The worst a malicious
 * stranger achieves by writing it is emptying a treasury without gaining
 * anything, because the gain is a separate write to their OWN balance under a
 * separate ceiling. And the same write must raise the shield, which then keeps
 * them out for hours.
 */
import {
  doc, collection, query, where, orderBy, limit, getDoc, getDocs,
  onSnapshot, setDoc, updateDoc, increment, serverTimestamp,
} from 'firebase/firestore';
import { db } from '../firebase';
import { isGuest } from './guest';
import { logCoins } from './coinLog';
import {
  newBase, layoutOf, vaultNow, vaultCap, placeCost, upgradeCost, clampLevel,
  placeBlockedReason, MAX_VAULT, SHIELD_MS, isShielded, baseStrength, tsMillis,
  campLevel, campUpgradeCost, campBlockedReason, upgradeBlockedReason,
} from './base';
import { troopLevel, troopUpgradeCost, troopUpgradeBlockedReason } from './raid';

const ref = (uid) => doc(db, 'bases', uid);

/** Stream a base document. Absent means "not started yet", which the screen
 *  shows as an invitation rather than as an error. */
export function listenBase(uid, cb) {
  if (!uid) { cb(null); return () => {}; }
  return onSnapshot(ref(uid), (snap) => cb(snap.exists() ? { uid, ...snap.data() } : null),
    () => cb(null));
}

export async function fetchBase(uid) {
  const snap = await getDoc(ref(uid));
  return snap.exists() ? { uid, ...snap.data() } : null;
}

/** Start one. The seeded layout is in base.js so a new base already has
 *  something to defend and something to lose. */
export async function createBase(uid, name) {
  if (isGuest()) throw new Error('Create an account to build a base');
  const snap = await getDoc(ref(uid));
  if (snap.exists()) return { uid, ...snap.data() };
  const base = {
    ...newBase(),
    ownerUid: uid,
    name: String(name || '').slice(0, 20),
    vaultAt: serverTimestamp(),
    createdAt: serverTimestamp(),
  };
  await setDoc(ref(uid), base);
  return { uid, ...base };
}

/** Move things about. Layout only — nothing here can change a level, a
 *  treasury or a shield, so a rearrangement is never a way to gain anything. */
export async function saveLayout(uid, layout) {
  await updateDoc(ref(uid), { layout: layoutOf({ layout }) });
}

/**
 * Buy a building, or a level on one you have.
 *
 * The coin debit and the layout are two writes and rules cannot bind them —
 * the same wall everything else in this app is built around. Which way round
 * they go is therefore a decision, and it goes COINS FIRST on purpose: a
 * failure between the two should leave a player out of pocket with no
 * building rather than holding a building they never paid for. The first is a
 * complaint an admin can fix; the second is a duplication bug that spreads.
 */
export async function buildOrUpgrade(uid, base, coins, type, at) {
  if (isGuest()) throw new Error('Create an account to build a base');
  const layout = layoutOf(base);
  const isUpgrade = typeof at === 'number';
  const cost = isUpgrade
    ? upgradeCost(layout[at]?.type, layout[at]?.level)
    : placeCost(type);
  if (cost === null || cost === undefined) throw new Error('Already at the top');
  if (coins < cost) throw new Error(`Needs ${cost.toLocaleString()} coins`);

  let next;
  if (isUpgrade) {
    // The Headquarters gate, checked HERE and not only on the screen. Every
    // path that spends coins has to refuse what the screen refuses, or a stale
    // tab is a way to buy a level the gate does not allow.
    const blocked = upgradeBlockedReason(layout, at);
    if (blocked) throw new Error(blocked);
    next = layout.map((b, i) => (i === at ? { ...b, level: clampLevel(b.level) + 1 } : b));
  } else {
    const reason = placeBlockedReason(layout, type, at?.x ?? 0, at?.y ?? 0);
    if (reason) throw new Error(reason);
    next = [...layout, { type, x: at.x, y: at.y, level: 1 }];
  }

  await updateDoc(doc(db, 'users', uid), {
    coins: increment(-cost),
    twUpgradeAt: serverTimestamp(),
  });
  logCoins({ uid, source: 'turtleWarfare', amount: -cost, detail: `Built ${type}` });
  await updateDoc(ref(uid), { layout: next });
  return next;
}

/**
 * Buy a troop level, or a camp level.
 *
 * Same two-write shape and the same ordering argument as buildOrUpgrade: coins
 * first, so a failure between them leaves somebody out of pocket with no
 * upgrade rather than holding one they never paid for. The first is a complaint
 * an admin can fix; the second is a duplication bug that spreads.
 *
 * NEITHER OF THESE CAN RAISE A PAYOUT, which is why they need nothing from the
 * rules beyond the debit clause that already exists. Loot is the defender's
 * available treasury times how much of their base you flattened, and flattening
 * caps at all of it — so the best army in the game takes exactly what a lucky
 * cheap one takes. What upgrades buy is consistency.
 */
export async function upgradeTroop(uid, base, coins, troopId) {
  if (isGuest()) throw new Error('Create an account to build a base');
  const blocked = troopUpgradeBlockedReason(base, base?.troops, troopId);
  if (blocked) throw new Error(blocked);
  const cost = troopUpgradeCost(base?.troops, troopId);
  if (cost === null) throw new Error('Already at the top');
  if (coins < cost) throw new Error(`Needs ${cost.toLocaleString()} coins`);
  const next = troopLevel(base?.troops, troopId) + 1;
  await updateDoc(doc(db, 'users', uid), {
    coins: increment(-cost),
    twUpgradeAt: serverTimestamp(),
  });
  logCoins({ uid, source: 'turtleWarfare', amount: -cost, detail: `${troopId} to level ${next}` });
  await updateDoc(ref(uid), { troops: { ...(base?.troops || {}), [troopId]: next } });
  return next;
}

export async function upgradeCamp(uid, base, coins) {
  if (isGuest()) throw new Error('Create an account to build a base');
  const blocked = campBlockedReason(base);
  if (blocked) throw new Error(blocked);
  const cost = campUpgradeCost(base);
  if (cost === null) throw new Error('Already at the top');
  if (coins < cost) throw new Error(`Needs ${cost.toLocaleString()} coins`);
  const next = campLevel(base) + 1;
  await updateDoc(doc(db, 'users', uid), {
    coins: increment(-cost),
    twUpgradeAt: serverTimestamp(),
  });
  logCoins({ uid, source: 'turtleWarfare', amount: -cost, detail: `Camp to level ${next}` });
  await updateDoc(ref(uid), { camp: next });
  return next;
}

/**
 * Empty your own treasury into your balance.
 *
 * `vaultAt` is restamped by the same write that pays, so the rate bound the
 * rules apply is measured against a clock the client never sets.
 */
export async function collectVault(uid, base) {
  if (isGuest()) throw new Error('Create an account to build a base');
  const amount = vaultNow(base);
  if (amount <= 0) throw new Error('Nothing in the treasury yet');
  await updateDoc(ref(uid), { vault: 0, vaultAt: serverTimestamp() });
  await updateDoc(doc(db, 'users', uid), {
    coins: increment(amount),
    twAt: serverTimestamp(),
  });
  logCoins({ uid, source: 'turtleWarfare', amount, detail: 'Treasury collected' });
  return amount;
}

/**
 * Find somebody to raid.
 *
 * MATCHED ON STRENGTH rather than on whoever is next in the collection, and
 * shielded bases are skipped. Both exist for the same player: the one with the
 * weakest base, who otherwise gets raided by everybody all day and never climbs
 * out. A game whose first lesson is "you cannot win" is a game people stop
 * opening.
 *
 * Reads a page and picks locally rather than querying by strength, because
 * strength is derived from the layout and this project ships rules but no
 * indexes — a composite index is not a thing it can deploy.
 */
export async function findTarget(uid, myBase, { skip = [] } = {}) {
  const snap = await getDocs(query(collection(db, 'bases'), limit(40)));
  const mine = baseStrength(myBase);
  const now = Date.now();
  const options = snap.docs
    .map(d => ({ uid: d.id, ...d.data() }))
    .filter(b => b.uid !== uid && !skip.includes(b.uid) && !isShielded(b, now))
    .filter(b => layoutOf(b).length > 0);
  if (!options.length) return null;
  // Closest in strength, with a nudge toward bases carrying something worth
  // taking — an empty treasury is a raid nobody wants to be offered.
  options.sort((a, b) => {
    const score = (x) => Math.abs(baseStrength(x) - mine)
      - Math.min(vaultNow(x, now), MAX_VAULT) * 0.05;
    return score(a) - score(b);
  });
  return options[0];
}

/**
 * Settle a finished raid: three writes, in the order that fails safest.
 *
 * THE DEFENDER'S TREASURY GOES FIRST. If anything after it fails, the raider
 * has taken nothing and the defender has lost nothing they were not about to
 * lose anyway — and the shield is up, so nobody can hit them again while it is
 * sorted out. Paying the raider first and failing on the treasury would mint
 * coins out of a raid that never happened, which is the one ordering that
 * cannot be allowed to fail.
 */
export async function settleRaid(uid, target, loot, summary) {
  const amount = Math.max(0, Math.floor(loot));
  const now = Date.now();

  if (amount > 0) {
    await updateDoc(ref(target.uid), {
      vault: Math.max(0, vaultNow(target, now) - amount),
      vaultAt: serverTimestamp(),
      shieldUntil: new Date(now + SHIELD_MS),
      lastRaidedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'users', uid), {
      coins: increment(amount),
      twRaidAt: serverTimestamp(),
    });
    logCoins({
      uid, source: 'turtleWarfareRaid', amount,
      detail: `Raided ${target.name || 'a base'}`,
    });
  }

  // The receipt. Not proof — nothing here can be proved, the battle ran on one
  // phone — but a signed, capped, readable record, which is what lets the coin
  // tracker line a raider's gains up against raids anybody can see.
  try {
    await setDoc(doc(collection(db, 'raids')), {
      attackerUid: uid,
      attackerName: String(summary?.attackerName || '').slice(0, 20),
      defenderUid: target.uid,
      defenderName: String(target.name || '').slice(0, 20),
      loot: amount,
      stars: Math.max(0, Math.min(3, Math.floor(summary?.stars ?? 0))),
      destruction: Math.max(0, Math.min(1, Number(summary?.destruction) || 0)),
      createdAt: serverTimestamp(),
    });
  } catch (e) {
    // A missing receipt must never cost somebody their loot — the coins are
    // already banked and this is a log line.
    console.error('raid receipt failed:', e);
  }
  return amount;
}

/** Raids against me, newest first — the defence report. */
export function listenRaidsOnMe(uid, cb) {
  if (!uid) { cb([]); return () => {}; }
  const q = query(collection(db, 'raids'), where('defenderUid', '==', uid), limit(20));
  return onSnapshot(q, (snap) => {
    const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    rows.sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt));
    cb(rows);
  }, () => cb([]));
}

/** And mine against everybody else. */
export function listenMyRaids(uid, cb) {
  if (!uid) { cb([]); return () => {}; }
  const q = query(collection(db, 'raids'), where('attackerUid', '==', uid), limit(20));
  return onSnapshot(q, (snap) => {
    const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    rows.sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt));
    cb(rows);
  }, () => cb([]));
}

export { MAX_VAULT, vaultCap, orderBy };
