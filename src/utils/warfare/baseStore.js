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
  onSnapshot, setDoc, updateDoc, deleteDoc, writeBatch, increment, serverTimestamp,
} from 'firebase/firestore';
import { db } from '../../firebase';
import { isGuest } from '../social/guest';
import { logCoins } from '../economy/coinLog';
import {
  newBase, layoutOf, storedOf, fitsBlockedReason, HQ_TYPE,
  vaultNow, vaultCap, placeCost, upgradeCost, clampLevel,
  placeBlockedReason, MAX_VAULT, SHIELD_MS, isShielded, baseStrength, tsMillis,
  campLevel, campUpgradeCost, campBlockedReason, upgradeBlockedReason,
  hqLevel, LOOT_SHARE, bulkUpgradePlan, applyBulkUpgrade, bulkUpgradeBatches,
} from './base';
import { troopLevel, troopUpgradeCost, troopUpgradeBlockedReason } from './raid';
import {
  aiBasesFor, aiAttack, aiRaidTier, AI_RAIDS_PER_DAY, MAX_AI_LOOT,
  AI_DAILY_CAP,
} from './aiBases';

const ref = (uid) => doc(db, 'bases', uid);

/** Stream a base document. Absent means "not started yet", which the screen
 *  shows as an invitation rather than as an error. */
export function listenBase(uid, cb) {
  if (!uid) { cb(null); return () => {}; }
  return onSnapshot(ref(uid), (snap) => cb(snap.exists() ? { uid, ...snap.data() } : null),
    () => cb(null));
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
 * TAKE A BUILDING OFF THE BOARD AND PUT IT ON THE SHELF.
 *
 * ── ONE WRITE, AND IT HAS TO BE ONE WRITE ───────────────────────────────────
 *
 * Both fields go in a single updateDoc. Two writes would put a gap between "off
 * the board" and "on the shelf", and a failure in that gap either DUPLICATES
 * the building — it is in both places, so putting it back gives you two — or
 * DESTROYS it, which is the exact thing this feature exists to stop. Firestore
 * applies the fields of one update together, so there is no gap to fail in.
 *
 * That is a different decision from the coins-first ordering everywhere else in
 * this file, and it is different because it can be: nothing here spends
 * anything, so there are not two documents to keep in step, only two fields of
 * one. Where the choice is available, take it.
 *
 * NO COINS MOVE, so there is no logCoins call and nothing for the coin-faucet
 * test to cover. Storing refunds nothing; placing charges nothing.
 */
export async function storeBuilding(uid, base, at) {
  if (isGuest()) throw new Error('Create an account to build a base');
  const layout = layoutOf(base);
  const b = layout[at];
  if (!b) throw new Error('Nothing to store');
  // The Headquarters is the base's own level — shelving it would take every
  // limit in the game down with it, and the ceiling on what you may put back.
  if (b.type === HQ_TYPE) throw new Error('The Headquarters stays put');
  const stored = storedOf(base);
  const next = {
    layout: layout.filter((_, i) => i !== at),
    stored: [...stored, { type: b.type, level: clampLevel(b.level) }],
  };
  await updateDoc(ref(uid), next);
  return next;
}

/**
 * PUT ONE BACK.
 *
 * Only the square is checked, not the cap — see fitsBlockedReason. The building
 * has counted against the limit the whole time it sat on the shelf, so the
 * board and the shelf together hold the same number of them after this as
 * before, and running the full check here would refuse the last one home.
 */
export async function placeStored(uid, base, storeIndex, x, y) {
  if (isGuest()) throw new Error('Create an account to build a base');
  const layout = layoutOf(base);
  const stored = storedOf(base);
  const s = stored[storeIndex];
  if (!s) throw new Error('That is not on the shelf');
  const why = fitsBlockedReason(layout, s.type, x, y);
  if (why) throw new Error(why);
  const next = {
    layout: [...layout, { type: s.type, x, y, level: clampLevel(s.level) }],
    stored: stored.filter((_, i) => i !== storeIndex),
  };
  await updateDoc(ref(uid), next);
  return next;
}

/**
 * Buy a building, or a level on one you have.
 *
 * ── ONE BATCH, AND THE OLD COMMENT HERE WAS WRONG ───────────────────────────
 *
 * This used to be two separate writes under a note saying "rules cannot bind
 * them ... which way round they go is therefore a decision, and it goes COINS
 * FIRST on purpose: a failure between the two should leave a player out of
 * pocket with no building rather than holding a building they never paid for."
 *
 * Both halves of that were wrong.
 *
 * THE PREMISE IS WRONG. Rules do not have to bind two writes for the two to be
 * atomic — a Firestore batch either lands entirely or not at all, and each
 * document in it is still validated on its own terms. `users/{uid}` and
 * `bases/{uid}` are two documents, which is exactly what a batch is for. The
 * turtle's own upgrade path figured this out and says so (turtle.js,
 * `upgradeTrack`); Warfare and the Tiger were simply never carried across.
 *
 * AND THE TRADE-OFF IS BACKWARDS. "Out of pocket with no building" is not the
 * safe side of a purchase, it is the whole complaint: "at times people say
 * that they pay for things and they don't get it — some of their coins go
 * missing." Paying and then failing is losing what you had and buying nothing
 * with it, and on a phone on a bad connection the second write is the one that
 * fails. It was called "a complaint an admin can fix", which assumed the admin
 * could see it; the coin log showed the debit and nothing else, so what it
 * looked like from the tracker was coins vanishing.
 *
 * So: one batch. There is no "between them" left to lose anything in.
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
    // THE SHELF IS PASSED IN, and leaving it out is the exploit this feature
    // could have shipped with: buy four Coin Mines, shelve them, buy four more,
    // put the first four back and stand on eight. Full price each time, which
    // the gate does not care about — the gate is a cap on how many can exist,
    // and eight mines is double the production of the only building that makes
    // coins. Checked HERE and not only on the screen, for the same reason the
    // upgrade gate is: a stale tab must not be able to buy what the gate
    // refuses.
    const reason = placeBlockedReason(layout, type, at?.x ?? 0, at?.y ?? 0, -1, storedOf(base));
    if (reason) throw new Error(reason);
    next = [...layout, { type, x: at.x, y: at.y, level: 1 }];
  }

  const write = writeBatch(db);
  write.update(doc(db, 'users', uid), {
    coins: increment(-cost),
    twUpgradeAt: serverTimestamp(),
  });
  write.update(ref(uid), { layout: next });
  await write.commit();
  // AFTER the commit, like every other line in this app: the log records coins
  // that MOVED, and a line for a purchase that was refused makes the tracker's
  // balance audit report a gap with nobody at fault.
  logCoins({ uid, source: 'turtleWarfare', amount: -cost, detail: `Built ${type}` });
  return next;
}

/**
 * LEVEL A WHOLE TYPE AT ONCE — every wall, every Bolt Tower.
 *
 * Ninety walls is ninety selections and a hundred and eighty writes the old
 * way. This is the same purchase, batched.
 *
 * ── PAID AND APPLIED ONE BATCH AT A TIME, and that is the whole design ──────
 *
 * The rules refuse a single write that moves more than MAX_WARFARE_DEBIT, and
 * the dearest one-level sweep of ninety walls is over twenty-three million —
 * seven times that. So a sweep cannot be one debit however much simpler that
 * would read.
 *
 * It could be all the debits and then one layout write. It deliberately is
 * not: a failure partway through that version leaves a player charged for
 * levels they never received, and the more expensive the sweep the worse it
 * gets. Paying and applying each batch in turn means a failure stops the
 * sweep somewhere consistent — everything charged for is on the board, and
 * everything not charged for simply did not happen.
 *
 * Each chunk is now ONE ATOMIC WRITE rather than a debit followed by a layout
 * write, which is the fix described on buildOrUpgrade. The old note here said
 * "within a batch the order is still coins first ... out of pocket with no
 * building is a complaint an admin can fix" — and this is the path where that
 * was worst, because a sweep is a LOOP of those pairs, so every chunk was
 * another chance to charge for levels that never landed. A sweep still stops
 * somewhere consistent if a chunk fails; the difference is that the chunk that
 * failed now costs nothing instead of costing everything.
 *
 * Returns how many levels actually landed, which is what the screen says out
 * loud — a sweep that stopped early must not report the number it set out to
 * do.
 */
export async function upgradeAll(uid, base, coins, type) {
  if (isGuest()) throw new Error('Create an account to build a base');
  let layout = layoutOf(base);
  const plan = bulkUpgradePlan(layout, type, coins);
  if (!plan.indices.length) {
    // Which of the two reasons it is, because they need different answers: one
    // is "wait for your treasury", the other is "there is nothing left to do".
    const any = bulkUpgradePlan(layout, type);
    throw new Error(any.indices.length
      ? `Needs ${any.cost.toLocaleString()} coins for the cheapest one`
      : 'Nothing there can take another level');
  }

  let done = 0;
  let spent = 0;
  for (const batch of bulkUpgradeBatches(layout, plan.indices)) {
    const nextLayout = applyBulkUpgrade(layout, batch.indices);
    const write = writeBatch(db);
    write.update(doc(db, 'users', uid), {
      coins: increment(-batch.cost),
      twUpgradeAt: serverTimestamp(),
    });
    write.update(ref(uid), { layout: nextLayout });
    await write.commit();
    layout = nextLayout;
    logCoins({
      uid, source: 'turtleWarfare', amount: -batch.cost,
      detail: `${batch.indices.length} × ${type} upgraded`,
    });
    done += batch.indices.length;
    spent += batch.cost;
  }
  return { done, spent, layout };
}

/**
 * Buy a troop level, or a camp level.
 *
 * One atomic batch each, for the reason spelled out on buildOrUpgrade: these
 * were two writes with the coins leaving first, which meant a failure between
 * them charged for an upgrade that never arrived.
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
  const write = writeBatch(db);
  write.update(doc(db, 'users', uid), {
    coins: increment(-cost),
    twUpgradeAt: serverTimestamp(),
  });
  write.update(ref(uid), { troops: { ...(base?.troops || {}), [troopId]: next } });
  await write.commit();
  logCoins({ uid, source: 'turtleWarfare', amount: -cost, detail: `${troopId} to level ${next}` });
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
  const write = writeBatch(db);
  write.update(doc(db, 'users', uid), {
    coins: increment(-cost),
    twUpgradeAt: serverTimestamp(),
  });
  write.update(ref(uid), { camp: next });
  await write.commit();
  logCoins({ uid, source: 'turtleWarfare', amount: -cost, detail: `Camp to level ${next}` });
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
  // NOBODY HOME. This is a game a family plays, so most evenings the whole
  // collection is three people who are all shielded or all asleep — and the
  // attacking half of the game would simply be unavailable to whoever had sat
  // down to play it. Generated opponents are what that returns instead; see
  // aiBases.js for what they cost the economy and how that is held down.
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
 * The generated opponents on offer today, one per difficulty.
 *
 * Offered only when there is nobody real to hit, and rebuilt from the DATE
 * rather than freshly rolled per tap: a new base on every tap would make
 * "find another" an infinite reroll until an easy one turned up, which is not
 * a choice between three difficulties.
 */
export function aiTargets(myBase, dateStr = todayStr()) {
  const hq = hqLevel(myBase);
  return aiBasesFor(dateStr, hq);
}

/** Today, in the local day the rest of this app counts by. */
export function todayStr(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Bank a raid on a GENERATED base.
 *
 * Its own function rather than a branch inside settleRaid, because almost
 * nothing is shared: there is no defender document to debit, no shield to
 * grant, and — the part that matters — this is the one path in Turtle Warfare
 * that MINTS a coin rather than moving one. It is bounded twice, here and in
 * the rules: a per-raid ceiling and a running daily total.
 */
export async function settleAiRaid(uid, target, loot, summary, today = todayStr()) {
  const want = Math.max(0, Math.min(MAX_AI_LOOT, Math.floor(loot)));
  let paid = 0;

  if (want > 0) {
    // The day's total so far, read before the write so the cap is applied to
    // what is actually banked rather than to what was asked for.
    const snap = await getDoc(doc(db, 'users', uid));
    const u = snap.exists() ? snap.data() : {};
    const already = u.twAiDate === today ? Math.max(0, Number(u.twAiToday) || 0) : 0;
    paid = Math.max(0, Math.min(want, AI_DAILY_CAP - already));
    if (paid > 0) {
      await updateDoc(doc(db, 'users', uid), {
        coins: increment(paid),
        twAiAt: serverTimestamp(),
        twAiDate: today,
        twAiToday: already + paid,
      });
      logCoins({
        uid, source: 'turtleWarfareRaid', amount: paid,
        detail: `Raided ${target.name || 'an empty base'}`,
      });
    }
  }

  try {
    await setDoc(doc(collection(db, 'raids')), {
      attackerUid: uid,
      attackerName: String(summary?.attackerName || '').slice(0, 20),
      defenderUid: target.uid,
      defenderName: String(target.name || '').slice(0, 20),
      loot: paid,
      stars: Math.max(0, Math.min(3, Math.floor(summary?.stars ?? 0))),
      destruction: Math.max(0, Math.min(1, Number(summary?.destruction) || 0)),
      createdAt: serverTimestamp(),
    });
  } catch (e) {
    console.error('ai raid receipt failed:', e);
  }
  return { paid, capped: paid < want };
}

/**
 * SETTLE THE RAIDS THAT CAME FOR YOU WHILE YOU WERE AWAY.
 *
 * There is no server here. Nothing runs while the app is shut, so a generated
 * raider cannot attack you at three in the morning — what it can do is have
 * ALREADY attacked you by the time you next open the game, which is
 * indistinguishable from the outside and needs no infrastructure at all.
 *
 * Everything about each raid is derived from (your id, the date, which number
 * it is), so it is the same raid whenever it is worked out and the same raid
 * every time it is replayed. `runOne` is passed in rather than imported so the
 * sim does not have to be dragged into this file — the caller runs the battle
 * and hands back what happened.
 *
 * IT ONLY EVER TAKES. There is no coin write anywhere in here: the loot comes
 * out of the defender's own treasury and nobody receives it. That is a sink,
 * and it is why this needs none of the bounding the other direction does.
 */
export async function settleAiRaids(uid, base, runOne, today = todayStr()) {
  if (isGuest() || !base) return [];
  if (base.aiDate === today) return [];          // already done today
  const now = Date.now();
  if (isShielded(base, now)) return [];

  const seed = `${uid}:${today}`.split('')
    .reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 11);

  const out = [];
  let vault = vaultNow(base, now);
  for (let i = 0; i < AI_RAIDS_PER_DAY; i++) {
    const tier = aiRaidTier(seed, i);
    const attack = aiAttack(seed + i * 7919, tier, base);
    const result = runOne(attack, base);
    const took = Math.max(0, Math.min(vault, Math.floor(vault * LOOT_SHARE * (result?.destruction || 0))));
    vault -= took;
    out.push({ ...attack, ...result, loot: took });
  }

  await updateDoc(ref(uid), {
    vault: Math.max(0, vault),
    vaultAt: serverTimestamp(),
    aiDate: today,
  });

  for (const r of out) {
    try {
      await setDoc(doc(collection(db, 'raids')), {
        attackerUid: `ai:${r.tier}:${r.seed}`,
        attackerName: String(r.name || 'A raiding party').slice(0, 20),
        defenderUid: uid,
        defenderName: String(base.name || '').slice(0, 20),
        loot: r.loot,
        stars: Math.max(0, Math.min(3, Math.floor(r.stars ?? 0))),
        destruction: Math.max(0, Math.min(1, Number(r.destruction) || 0)),
        ai: true,
        // Everything needed to watch it again. The layout is stored as it was
        // AT THE TIME, because a base you have rebuilt since would replay as a
        // battle that never happened on a board that no longer exists.
        replay: { seed: r.seed, tier: r.tier, layout: layoutOf(base) },
        createdAt: serverTimestamp(),
      });
    } catch (e) {
      console.error('ai raid receipt failed:', e);
    }
  }
  return out;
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
/**
 * The most deploys one raid can hold, and why it is bounded at all.
 *
 * An army is capped by camp space, which tops out at 150 — and the cheapest
 * troop houses at 1, so 150 taps is the honest maximum. This is the sanity
 * bound above it, matched by the rules, and it is on the ATTACKER'S write into
 * somebody else's log: without it a stranger could park a document of any size
 * in your defence report, which the log then fetches twenty at a time.
 */
export const MAX_SCRIPT = 160;

/**
 * The replay block for a receipt, or null if there is nothing to watch.
 *
 * The LAYOUT IS TAKEN HERE, from the base as it was raided, rather than left to
 * be read off the defender's document at watch time — a base rebuilt since
 * would replay as a battle that never happened, on a board that no longer
 * exists.
 *
 * Everything is clamped rather than trusted. The rules bound this too, and both
 * ends checking is deliberate: the rules stop a forged one, and this stops an
 * honest client tripping over the rules and losing the whole receipt — which
 * would take the loot line with it.
 */
function replayOf(replay, target) {
  const script = Array.isArray(replay?.script) ? replay.script : null;
  if (!script?.length) return null;
  return {
    seed: Math.max(0, Math.floor(Number(replay.seed) || 0)),
    script: script.slice(0, MAX_SCRIPT).map(scriptToWire),
    army: replay.army || {},
    levels: replay.levels || {},
    layout: layoutOf(target),
  };
}

/**
 * A script entry, on the wire.
 *
 * FIRESTORE CANNOT STORE AN ARRAY INSIDE AN ARRAY. It is a hard limit of the
 * data model, not a rule this project chose, and it is the reason the stored
 * form is a list of maps while the sim's form stays a tuple — `[t, id, x, y]`
 * is the right shape for something destructured on every tick of a replay, and
 * `{ t, id, x, y }` is the only shape that survives the trip.
 *
 * The generated raids never met this because their receipts store a seed and
 * derive the script at watch time; a person's raid has no seed to derive from,
 * so it is the first script that has ever been written down. The rules test
 * suite is what found it — every one of these fields round-trips through a real
 * emulator, and the write was simply refused.
 *
 * Converted back by replayFrom, which is the only reader.
 */
export const scriptToWire = ([t, id, x, y]) => ({
  t: Number(t) || 0, id: String(id), x: Number(x) || 0, y: Number(y) || 0,
});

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
  //
  // AND, NOW, ENOUGH TO WATCH IT AGAIN. A raid by a person used to reach the
  // defender's log carrying nothing but a score, so the Watch button appeared
  // on generated raids and never on the ones a defender actually cares about —
  // reported as exactly that. What it takes is small, because a replay is not a
  // recording: the sim is a pure function of a state and a tick, so the seed,
  // the army, the levels, the layout as it was, and the times the raider tapped
  // are the whole battle. See replayFrom.
  const replay = replayOf(summary?.replay, target);
  try {
    await setDoc(doc(collection(db, 'raids')), {
      attackerUid: uid,
      attackerName: String(summary?.attackerName || '').slice(0, 20),
      defenderUid: target.uid,
      defenderName: String(target.name || '').slice(0, 20),
      loot: amount,
      stars: Math.max(0, Math.min(3, Math.floor(summary?.stars ?? 0))),
      destruction: Math.max(0, Math.min(1, Number(summary?.destruction) || 0)),
      ...(replay ? { replay } : {}),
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

/**
 * Admin: start somebody's base over.
 *
 * Same shape and the same reasoning as adminResetTurtle: the document is
 * DELETED rather than blanked, so the next time they open the game they get
 * the invitation to build a base exactly as a new player does. A blanked base
 * would take away their progress and their fresh start in one stroke.
 *
 * Everything Warfare counts as progress lives on that one document — the
 * layout, every building level, troop levels, the camp, the treasury and the
 * shield — so deleting it is the whole reset. Their coin balance is not
 * touched, and neither are the rate-limit stamps on their user document
 * (`twAt`, `twRaidAt`, `twAiAt`, `twAiDate`, `twAiToday`). Those are not
 * progress either: they are the clocks the security rules measure a payout
 * against, and clearing them would hand a fresh base an instant treasury
 * collection and a fresh day's worth of generated-raid loot. A reset is not
 * supposed to be worth asking for.
 *
 * ── THE RECEIPTS, AND WHY ONLY HALF OF THEM GO ──────────────────────────────
 *
 * A raid receipt is one document naming two players, so "their raids" means
 * two different things and they deserve different answers.
 *
 *   · Raids AGAINST them are the defence report, and after a reset they
 *     describe a base that no longer exists — including a replay of a layout
 *     they never had. Those go.
 *
 *   · Raids BY them are the audit trail for coins that were actually paid
 *     into their balance. That is what lets the coin tracker line a raider's
 *     gains up against raids anybody can see, and a reset is not a reason to
 *     destroy it — the same way Reset Coins does not wipe the coin log.
 *     Those stay.
 */
export async function adminResetBase(uid) {
  await deleteDoc(ref(uid));
  const snap = await getDocs(query(
    collection(db, 'raids'), where('defenderUid', '==', uid), limit(300)));
  if (snap.empty) return 0;
  const batch = writeBatch(db);
  snap.docs.forEach(d => batch.delete(d.ref));
  await batch.commit();
  return snap.size;
}

export { MAX_VAULT, vaultCap, orderBy };
