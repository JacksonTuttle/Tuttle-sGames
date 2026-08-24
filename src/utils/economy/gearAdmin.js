/**
 * gearAdmin.js — hand an admin every piece of kit, or take it all away again.
 *
 * WHY THIS IS NOT IN turtleAdmin.js, which is where it obviously belongs.
 *
 * That file holds an invariant worth more than the convenience of one import:
 * every action on the turtle test panel writes EXACTLY ONE turtle document and
 * never touches the user document. It is stated in its header, it is the reason
 * setting up a state is not the same as being paid for it, and a test walks
 * every button to enforce it.
 *
 * Bought kit lives in `inventory` on the USER document, because that is where
 * the shop, the loot boxes and the marketplace all put it and where the equip
 * rule reads ownership from. So these two actions cannot satisfy that invariant
 * — and the honest fix is a second list with its own contract rather than a
 * quiet weakening of a guarantee that has been true since the panel shipped.
 *
 * WHAT IT COSTS. `allow write: if isAdminEmail()` on users/{uid} is what makes
 * these land, and that grant already exists for coin grants and renames. An
 * admin who can hand themselves a million coins can buy the hundred pieces
 * anyway; this is the same power by a shorter route, and it grants nothing at
 * all to anybody else.
 */
import { doc, updateDoc, getDoc, arrayUnion } from 'firebase/firestore';
import { db } from '../../firebase';
import { ANIMAL_GEAR, GEAR_SLOTS } from './animalGear';

const userRef = (uid) => doc(db, 'users', uid);

/**
 * Every piece, at once.
 *
 * `arrayUnion` rather than a plain set, for two reasons that both matter: it
 * leaves the car skins and golf balls already in the inventory alone, and
 * pressing the button twice does not leave a hundred duplicates behind — which
 * the duplicate-refund path would otherwise treat as a hundred refunds owed.
 */
export async function grantAllAnimalGear(uid) {
  await updateDoc(userRef(uid), {
    inventory: arrayUnion(...ANIMAL_GEAR.map(i => i.id)),
  });
  return ANIMAL_GEAR.length;
}

/**
 * Take it all back, and unequip it in the same write.
 *
 * The unequip half is not tidiness. `equipped` pointing at something the
 * inventory no longer holds is exactly the state the equip rule refuses, so an
 * account left in it would have every later equip — of anything, in any slot —
 * denied until somebody noticed. Removing the items without removing the
 * pointers would break the panel it is meant to be testing.
 */
export async function clearAnimalGear(uid) {
  const gearIds = new Set(ANIMAL_GEAR.map(i => i.id));
  const snap = await getDoc(userRef(uid));
  const inv = (snap.exists() && snap.data().inventory) || [];
  await updateDoc(userRef(uid), {
    inventory: inv.filter(id => !gearIds.has(id)),
    ...Object.fromEntries(GEAR_SLOTS.map(s => [`equipped.${s}`, null])),
  });
}

/**
 * The panel's second list. Same shape as ADMIN_ACTIONS so one renderer draws
 * both, and a separate export so the turtle list's contract stays exactly what
 * it says it is.
 */
export const GEAR_ADMIN_ACTIONS = [
  { id: 'gearAll', group: 'Kit', label: `Own all ${ANIMAL_GEAR.length} pieces of kit`,
    run: (uid) => grantAllAnimalGear(uid) },
  { id: 'gearNone', group: 'Kit', label: 'Own none of it (see it locked)',
    run: (uid) => clearAnimalGear(uid) },
];
