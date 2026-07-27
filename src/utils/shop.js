/**
 * shop.js — the coin shop: cosmetic catalog, purchases, inventory, equipping,
 * and one-of-a-kind tags.
 *
 * users/{uid} gains:
 *   inventory: string[]                      — owned item ids (protected; only
 *                                              moves via the exact-price rule)
 *   equipped:  { carSkin, golfBall, golfTrail, holeExplosion, tag }
 *
 * Unique tags also write shopTags/{tagId} = { ownerUid, claimedAt } — the doc
 * can only ever be created once, and the purchase batch is atomic, so two
 * buyers can't both win: the loser's whole purchase (coins included) fails.
 */
import { doc, getDoc, writeBatch, increment, arrayUnion, arrayRemove, onSnapshot, collection } from 'firebase/firestore';
import { db } from '../firebase';

export const TAG_RESELL_PRICE = 10000;

export const SHOP_ITEMS = [
  // Car skins (Daily Racer + Grand Prix)
  { id: 'car_usa',  type: 'carSkin', name: 'USA Car',  desc: 'Stars, stripes, and top speed.', price: 2000, icon: '🇺🇸🏎️' },
  { id: 'car_gold', type: 'carSkin', name: 'Gold Car', desc: 'Solid gold, zero subtlety.',      price: 2000, icon: '🥇🏎️' },
  { id: 'car_turtle', type: 'carSkin', name: 'Turtle Car', desc: 'Slow and steady wins the race.', price: 250, icon: '🐢🏎️' },
  // Golf balls
  { id: 'ball_usa',  type: 'golfBall', name: 'USA Ball',  desc: 'Red, white, and rolls true.', price: 2000, icon: '🇺🇸⛳' },
  { id: 'ball_gold', type: 'golfBall', name: 'Gold Ball', desc: 'A ball fit for a champion.',  price: 2000, icon: '🥇⛳' },
  { id: 'ball_turtle', type: 'golfBall', name: 'Turtle Ball', desc: 'A shell-patterned roller.', price: 250, icon: '🐢⛳' },
  // Golf trails
  { id: 'trail_red',     type: 'golfTrail', name: 'Red Trail',     desc: 'A blazing red streak.',        price: 1000, icon: '🔴' },
  { id: 'trail_blue',    type: 'golfTrail', name: 'Blue Trail',    desc: 'A cool blue streak.',          price: 1000, icon: '🔵' },
  { id: 'trail_rainbow', type: 'golfTrail', name: 'Rainbow Trail', desc: 'Every color, every shot.',     price: 1000, icon: '🌈' },
  // Card backs (Golf + Five Crowns)
  { id: 'cards_shark', type: 'cardBack', name: 'Shark Cards', desc: 'Face-down cards get a shark-themed back.', price: 5000, icon: '🦈' },
  { id: 'cards_turtle', type: 'cardBack', name: 'Turtle Cards', desc: 'Face-down cards get a turtle-shell back.', price: 250, icon: '🐢' },
  // Hole explosions (when the ball drops)
  { id: 'explode_fireworks', type: 'holeExplosion', name: 'Fireworks',     desc: 'A skyburst over the cup.',          price: 2000, icon: '🎆' },
  { id: 'explode_confetti',  type: 'holeExplosion', name: 'Confetti Pop',  desc: 'A shower of confetti.',             price: 2000, icon: '🎉' },
  { id: 'explode_geyser',    type: 'holeExplosion', name: 'Gold Geyser',   desc: 'The cup erupts in gold coins.',     price: 2000, icon: '🪙' },
  // Tags — one owner EVER, like Founder
  { id: 'tag_goober', type: 'tag', name: 'Goober', desc: 'One-of-a-kind tag. Only one player can ever own it.', price: 15000, icon: '🏷️', unique: true },
  { id: 'tag_girlfriend', type: 'tag', name: 'Girlfriend', desc: 'One-of-a-kind tag. Only one player can ever own it.', price: 15000, icon: '🏷️', unique: true },
  { id: 'tag_champ', type: 'tag', name: 'Champ', desc: 'One-of-a-kind tag. Only one player can ever own it.', price: 15000, icon: '🏷️', unique: true },
  { id: 'tag_2nd', type: 'tag', name: '2nd', desc: 'One-of-a-kind tag. Only one player can ever own it.', price: 15000, icon: '🏷️', unique: true },
  { id: 'tag_loser', type: 'tag', name: 'Loser', desc: 'One-of-a-kind tag. Only one player can ever own it.', price: 15000, icon: '🏷️', unique: true },
  { id: 'tag_gambler', type: 'tag', name: 'Gambler', desc: 'One-of-a-kind tag. Only one player can ever own it.', price: 15000, icon: '🏷️', unique: true },
  // Retries — hold at most one (can't buy a 2nd while you own one, same as
  // everything else here), spent from that game's already-played screen to
  // replay today's round/run. One use per calendar day even if re-bought.
  { id: 'retry_daily_golf',  type: 'consumable', name: 'Golf Do-Over',   desc: "Replay today's Daily Golf round. One per day.",   price: 10000, icon: '🔁⛳' },
  { id: 'retry_daily_racer', type: 'consumable', name: 'Racer Do-Over',  desc: "Replay today's Daily Racer run. One per day.",   price: 10000, icon: '🔁🏁' },
];

export const TYPE_LABELS = {
  carSkin: 'Car Skins', golfBall: 'Golf Balls', golfTrail: 'Golf Trails',
  holeExplosion: 'Hole Explosions', cardBack: 'Card Backs', tag: 'Tags', consumable: 'Retries',
};

// Which user-doc date field a retry item's usage stamps — see spendRetryToken.
const RETRY_DATE_FIELD = { retry_daily_golf: 'lastGolfRetryDate', retry_daily_racer: 'lastRacerRetryDate' };

export const EQUIP_SLOTS = ['carSkin', 'golfBall', 'golfTrail', 'holeExplosion', 'cardBack', 'tag'];

export const itemById = (id) => SHOP_ITEMS.find(i => i.id === id) || null;

/** Buy an item: coins down by exactly the price, item appended to inventory —
 *  and for a unique tag, the global claim doc created in the same atomic
 *  batch. Throws on insufficient coins / already owned / tag taken. */
export async function purchaseItem(uid, item) {
  const userRef = doc(db, 'users', uid);
  const snap = await getDoc(userRef);
  const data = snap.exists() ? snap.data() : {};
  const coins = typeof data.coins === 'number' ? data.coins : 100;
  const inventory = data.inventory || [];
  if (inventory.includes(item.id)) throw new Error('Already owned');
  if (coins < item.price) throw new Error('Not enough coins');

  const batch = writeBatch(db);
  batch.update(userRef, { coins: increment(-item.price), inventory: arrayUnion(item.id) });
  if (item.unique) {
    // Create-only rule + atomic batch: if someone claimed it first, this
    // whole purchase (coins included) fails.
    batch.set(doc(db, 'shopTags', item.id), { ownerUid: uid, claimedAt: Date.now() });
  }
  await batch.commit();
}

/** Sell an owned unique tag back to the shop for a flat fee, releasing the
 *  claim doc so it's back up for grabs. Auto-unequips it first if worn. */
export async function resellTag(uid, item) {
  const userRef = doc(db, 'users', uid);
  const snap = await getDoc(userRef);
  const data = snap.exists() ? snap.data() : {};
  const inventory = data.inventory || [];
  if (!inventory.includes(item.id)) throw new Error('Not owned');
  const equipped = data.equipped || {};
  const nextEquipped = equipped.tag === item.id ? { ...equipped, tag: null } : equipped;

  const batch = writeBatch(db);
  batch.update(userRef, {
    coins: increment(TAG_RESELL_PRICE),
    inventory: arrayRemove(item.id),
    equipped: nextEquipped,
  });
  batch.delete(doc(db, 'shopTags', item.id));
  await batch.commit();
}

/** Equip (or unequip with null) an owned item into its slot. */
export async function equipItem(uid, slot, itemId) {
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', uid), { [`equipped.${slot}`]: itemId ?? null });
  await batch.commit();
}

/** Live map of unique-tag claims: { [tagId]: ownerUid }. */
export function listenTagClaims(callback) {
  return onSnapshot(collection(db, 'shopTags'),
    snap => {
      const m = {};
      snap.docs.forEach(d => { m[d.id] = d.data().ownerUid; });
      callback(m);
    },
    (e) => { console.error('listenTagClaims failed — tags will show as unclaimed:', e); callback({}); });
}

/** One-shot fetch of a user's equipped cosmetics (games call this at boot). */
export async function fetchEquipped(uid) {
  try {
    if (!uid) return {};
    const snap = await getDoc(doc(db, 'users', uid));
    return (snap.exists() && snap.data().equipped) || {};
  } catch { return {}; }
}

/** One-shot fetch of a user's retry-token inventory + last-used dates (Daily
 *  Golf/Racer call this at boot to decide whether to offer a retry today). */
export async function fetchRetryState(uid) {
  try {
    if (!uid) return { inventory: [], lastGolfRetryDate: null, lastRacerRetryDate: null };
    const snap = await getDoc(doc(db, 'users', uid));
    const d = snap.exists() ? snap.data() : {};
    return {
      inventory: d.inventory || [],
      lastGolfRetryDate: d.lastGolfRetryDate || null,
      lastRacerRetryDate: d.lastRacerRetryDate || null,
    };
  } catch { return { inventory: [], lastGolfRetryDate: null, lastRacerRetryDate: null }; }
}

/** Spends a held retry token: removes it from inventory and stamps today's
 *  date on the matching per-game field, so a re-bought token can't be used
 *  twice in the same day. Throws if not owned or already used today. */
export async function spendRetryToken(uid, itemId, dateStr) {
  const dateField = RETRY_DATE_FIELD[itemId];
  const userRef = doc(db, 'users', uid);
  const snap = await getDoc(userRef);
  const data = snap.exists() ? snap.data() : {};
  const inventory = data.inventory || [];
  if (!inventory.includes(itemId)) throw new Error('Not owned');
  if (data[dateField] === dateStr) throw new Error('Already used today');

  const batch = writeBatch(db);
  batch.update(userRef, { inventory: arrayRemove(itemId), [dateField]: dateStr });
  await batch.commit();
}
