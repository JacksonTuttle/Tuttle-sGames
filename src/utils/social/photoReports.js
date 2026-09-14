/**
 * photoReports.js — a player saying "that picture is wrong".
 *
 * ── THE THIRD LEG, AND WHY IT IS NOT A QUEUE ────────────────────────────────
 *
 * Cloud Vision checks every photo before it is written; the admin panel is a
 * gallery of all of them. This is the part that does not need an adult to be
 * standing there: a child who sees something wrong can say so at the moment
 * they see it, which is the difference between the check happening today and
 * happening never.
 *
 * It deliberately does NOT become its own screen. The reports are a SORT KEY on
 * the gallery an admin already looks at — reported faces float to the top with
 * a count beside them. A separate queue would be a second screen that is empty
 * every day until the one day it matters, and a screen like that is one nobody
 * has the habit of opening.
 *
 * ── WHAT IS NOT STORED ──────────────────────────────────────────────────────
 *
 * The picture. Copying it into the report would recreate the exact hole the
 * previous release closed: an image outside users/{uid}, written by an ordinary
 * client, in a place something might later render. A report names a uid, and
 * the panel shows whatever that person's photo is NOW. If they have changed it
 * since, the report is moot — which is the right answer, not a gap.
 *
 * ── ONE DOCUMENT PER PAIR ───────────────────────────────────────────────────
 *
 * The id is `{reporter}_{target}`, so reporting the same person twice
 * overwrites rather than accumulating. The rules enforce that the id matches
 * the sender, which is what stops one annoyed player turning the button into a
 * thousand writes — and what makes the panel's count mean "how many people",
 * not "how many taps".
 */
import {
  collection, deleteDoc, doc, getDocs, query, serverTimestamp, setDoc, where, writeBatch,
} from 'firebase/firestore';
import { db } from '../../firebase';

/** Matches the bound in firestore.rules. Kept here so the screen can stop the
 *  player before a write the database would refuse without explanation. */
export const MAX_REASON = 300;

export const reportIdFor = (reporterUid, targetUid) => `${reporterUid}_${targetUid}`;

/** What a player can say is wrong. Bounded to 12 characters in the rules. */
export const REPORT_KINDS = [
  ['photo', 'Their photo'],
  ['name', 'Their name'],
  ['chat', 'Something they said'],
  ['other', 'Something else'],
];
const KIND_IDS = REPORT_KINDS.map(([id]) => id);

/**
 * Report somebody's photo.
 *
 * Resolves quietly whether or not this is the first time — the player is told
 * "thanks", and telling them "you already reported this" would only be useful
 * to somebody checking whether their report landed on the person they meant.
 */
export async function reportPlayer({ reporterUid, targetUid, targetName, kind = 'photo', reason = '' }) {
  if (!reporterUid || !targetUid) throw new Error('Could not send that report.');
  if (reporterUid === targetUid) throw new Error('You cannot report yourself.');
  await setDoc(doc(db, 'photoReports', reportIdFor(reporterUid, targetUid)), {
    reporterUid,
    targetUid,
    targetName: String(targetName || '').slice(0, 60),
    kind: KIND_IDS.includes(kind) ? kind : 'other',
    reason: String(reason || '').slice(0, MAX_REASON),
    at: serverTimestamp(),
  });
}

/** The original name. The sheet reports players now, not only photos. */
export const reportPhoto = (args) => reportPlayer({ ...args, kind: 'photo' });

/**
 * Admin: how many DISTINCT PEOPLE have reported each player, keyed by uid.
 *
 * A count rather than the reports themselves. The panel's question is "which of
 * these faces should I look at first", and who complained is not part of
 * answering it — a reporter being identifiable to the person they reported is
 * how a report button stops being used.
 */
export async function adminCountPhotoReports() {
  return (await adminSummarisePhotoReports()).counts;
}

/**
 * Admin: the count per player AND what was reported — `kinds[uid]` is the
 * distinct set of kinds ('photo', 'name', 'chat', 'other') people gave, so the
 * gallery can say "⚑ 2 · name, chat" instead of implying every flag is about
 * the picture. Reports written before kinds existed read as 'photo'.
 */
export async function adminSummarisePhotoReports() {
  const snap = await getDocs(collection(db, 'photoReports'));
  const counts = {};
  const kinds = {};
  for (const d of snap.docs) {
    const data = d.data() || {};
    const uid = data.targetUid;
    if (!uid) continue;
    counts[uid] = (counts[uid] || 0) + 1;
    (kinds[uid] ||= new Set()).add(KIND_IDS.includes(data.kind) ? data.kind : 'photo');
  }
  return { counts, kinds: Object.fromEntries(Object.entries(kinds).map(([u, k]) => [u, [...k]])) };
}

/**
 * Admin: clear every report about one player.
 *
 * Called both when a photo is taken down and when an admin decides the reports
 * were unfounded, because in both cases the answer to "does this still need
 * looking at" is no. Leaving them would mean a face that has already been dealt
 * with keeps floating to the top of the panel, and a queue that shows resolved
 * work is one that stops being trusted.
 */
export async function adminClearReportsFor(targetUid) {
  if (!targetUid) return;
  const snap = await getDocs(
    query(collection(db, 'photoReports'), where('targetUid', '==', targetUid)),
  );
  if (snap.empty) return;
  /**
   * A single equality filter, and no orderBy. This repo has been bitten once by
   * a `where + orderBy` query that needs a composite index nobody made: the
   * failure is swallowed by a catch and renders as an empty list, and nothing
   * in CI says a word. There is no order worth an index here.
   */
  if (snap.docs.length === 1) {
    await deleteDoc(snap.docs[0].ref);
    return;
  }
  const batch = writeBatch(db);
  for (const d of snap.docs) batch.delete(d.ref);
  await batch.commit();
}
