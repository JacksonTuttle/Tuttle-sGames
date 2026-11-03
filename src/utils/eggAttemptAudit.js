/**
 * eggAttemptAudit.js — reading the easter egg attempt log, for the admin panel.
 *
 * Separate from eggAttemptLog.js, which WRITES it, and that is a bundle
 * decision rather than a tidiness one. The writer is reached from Roulette,
 * Friends and the Shop — three screens an ordinary player opens all the time —
 * and it needs `setDoc` and nothing else. This needs `getDocs` over a whole
 * collection and is reached from one admin panel on Settings. coinLog.js and
 * coinAudit.js were split for exactly this reason after the reading half
 * turned up in the chunk the home screen downloads; see coinAudit's header.
 *
 * NOTHING HERE IS TRUSTED, AND IT DOES NOT NEED TO BE. `best` is whatever a
 * browser wrote (see eggAttemptLog.js), and no payout reads it. This is a
 * curiosity list.
 */
import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
import { db } from '../firebase';

/**
 * How many rows the panel will read.
 *
 * The whole collection is fetched and then cut, because `eggAttempts` has one
 * document per player who has ever reached a step and that is a family-sized
 * number — a `limit()` would need an `orderBy`, which on a filtered query is
 * the composite-index trap written up in CLAUDE.md. The cap is here so a
 * surprise (a bot, a bored child with a script) costs a bounded number of
 * reads rather than whatever is in there.
 */
export const EGG_ATTEMPT_CAP = 60;

/** What a step number means to somebody reading the panel. */
export const EGG_STEP_LABEL = {
  1: 'Step 1 — Roulette',
  2: 'Step 2 — Friends',
  3: 'Found it',
};

/**
 * Who holds the crown, or null if nobody does.
 *
 * `eggFirstFinder/state` is written only by claimEasterEgg through the Admin
 * SDK and read only by an admin, so this is the one place in the app that
 * reads it directly — the player's half of the same fact arrives in the claim
 * response rather than from a read, because a phone has no business knowing
 * whether the twenty-five billion is still on the table.
 *
 * Swallows its own failure: this is a line of garnish on a panel whose job is
 * the list below it, and a crown that cannot be read must not cost the list.
 */
export async function readEggCrown() {
  try {
    const snap = await getDoc(doc(db, 'eggFirstFinder', 'state'));
    if (!snap.exists()) return null;
    const v = snap.data() || {};
    let name = v.name || '';
    try {
      const u = await getDoc(doc(db, 'users', v.uid));
      if (u.exists() && u.data().displayName) name = u.data().displayName;
    } catch { /* the stored name is the fallback, which is why it is stored */ }
    return { uid: v.uid || '', name: name || 'Someone', at: v.at?.toMillis?.() || 0 };
  } catch {
    return null;
  }
}

/**
 * Every player who has reached at least one step, farthest first.
 *
 * Sorted in the client on purpose: `where`/`orderBy` together would need a
 * composite index, which is not deployed from this repo and would have to be
 * made by hand in the console — and the failure when it is missing is a
 * swallowed error and an empty panel, with nothing in CI to say so.
 *
 * Names are looked up from `users/{uid}` rather than stored on the row. A name
 * denormalised into a document its subject can write is how a room-chat
 * message once got posted under somebody else's name and face; there is no
 * reason to repeat the shape here just to save a read on an admin screen.
 */
export async function listEggAttempts() {
  const snap = await getDocs(collection(db, 'eggAttempts'));
  const rows = snap.docs.map((d) => {
    const v = d.data() || {};
    return {
      uid: d.id,
      best: Number(v.best) || 0,
      tries: Number(v.tries) || 0,
      at: v.at?.toMillis?.() || 0,
    };
  });

  // Farthest first, and the most recent of equals first — "who got closest"
  // is the question the panel exists for, and "who was at it last night" is
  // the one asked next.
  rows.sort((a, b) => (b.best - a.best) || (b.at - a.at));
  const capped = rows.slice(0, EGG_ATTEMPT_CAP);

  const named = await Promise.all(capped.map(async (r) => {
    try {
      const u = await getDoc(doc(db, 'users', r.uid));
      return { ...r, name: (u.exists() && u.data().displayName) || '' };
    } catch {
      // A deleted account still has a row here. It is still a true statement
      // about somebody who tried, so it is shown with the uid rather than
      // dropped — and one unreadable profile must not lose the whole panel.
      return { ...r, name: '' };
    }
  }));

  return { rows: named, total: rows.length, capped: rows.length > EGG_ATTEMPT_CAP };
}
