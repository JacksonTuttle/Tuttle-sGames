/**
 * pruneOldRecords.mjs — the daily boards stop growing for ever.
 *
 * ── WHY ─────────────────────────────────────────────────────────────────────
 *
 * "For all standings and like record keeping, only keep up to the last 30
 * days, so we do not have to back up everything all the time."
 *
 * Four collections grow by one document per player per day and are never read
 * again after a day or two: the leaderboard screen walks backwards one day at
 * a time, and the placement settler bounds itself to a player's last fourteen
 * unsettled days. The nightly backup copies every one of them, every night,
 * for the life of the project.
 *
 * ── WHAT IT DELETES, AND WHAT IT WILL NOT ───────────────────────────────────
 *
 * The list is an ALLOW-LIST in retention.mjs, with the reason each excluded
 * collection is excluded written next to it. Nothing here works out for
 * itself what looks old. Accounts, turtles, the coin ledger and the all-time
 * bests are not in it and must not be added without reading that note.
 *
 * ── DRY RUN FIRST, ALWAYS ───────────────────────────────────────────────────
 *
 *   node scripts/pruneOldRecords.mjs            # says what it WOULD delete
 *   node scripts/pruneOldRecords.mjs --apply    # deletes it
 *
 * The default is the dry run on purpose. This is the only thing in the
 * project that destroys data with no undo short of restoring a backup, so
 * "ran it by accident" must not be the same keystroke as "meant it".
 *
 * ── AND IT REFUSES RATHER THAN GUESSING ─────────────────────────────────────
 *
 * The cutoff is checked before a single document is read (refuseCutoff): a
 * runner with a wrong clock, a keepDays that arrived empty and became NaN, or
 * a future date from a timezone mistake each delete EVERYTHING, quietly, and
 * the first anybody hears is a leaderboard with nothing in it.
 *
 * It also refuses a run that would delete more than MAX_PER_RUN documents.
 * The first run after this ships will legitimately be large, so the ceiling
 * is high enough for a backlog and low enough that a cutoff which somehow got
 * past the check above still cannot empty the database in one go — it stops,
 * says so, and the next run continues. Deleting a month's backlog over a few
 * nights is not a cost; deleting everything once is.
 */
import {
  KEEP_DAYS, PRUNED, cutoffDay, refuseCutoff, prunable,
} from './lib/retention.mjs';

const PROJECT = process.env.FIREBASE_PROJECT || 'tuttlesgames-3233e';
const apply = process.argv.includes('--apply');
/** Firestore's own cap on one batched write. */
const BATCH = 400;
/** The brake. See the header. */
const MAX_PER_RUN = 20000;

function die(msg) {
  console.error(`::error::${msg}`);
  process.exit(1);
}

// Imported when it is needed, not at the top: firebase-admin is installed on
// the runner with --no-save and is not a dependency of this project, so a
// top-level import would make this file impossible to load in the tests —
// which is where the decisions above are actually checked. Same reason as
// errorTriage.mjs.
async function firestore() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) die('FIREBASE_SERVICE_ACCOUNT is not set.');
  let parsed;
  try { parsed = JSON.parse(raw); } catch { die('FIREBASE_SERVICE_ACCOUNT is not valid JSON.'); }
  const { cert, initializeApp } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  initializeApp({ credential: cert(parsed), projectId: PROJECT });
  return getFirestore();
}

async function main() {
  const now = new Date();
  const cutoff = cutoffDay(now, KEEP_DAYS);
  const refusal = refuseCutoff(cutoff, now, KEEP_DAYS);
  if (refusal) die(`refusing to prune: ${refusal}`);

  console.log(`keeping the last ${KEEP_DAYS} days — anything before ${cutoff} goes`);
  console.log(apply ? 'APPLYING' : 'dry run (pass --apply to delete)');

  const db = await firestore();
  let total = 0;

  for (const { collection, field } of PRUNED) {
    // A single-field inequality, so it rides Firestore's automatic index —
    // this repo cannot deploy a composite one. The result is re-checked
    // against the same cutoff (prunable) because the query is the part most
    // likely to be edited later, and a `<=` typed for a `<` would take a day
    // nobody meant.
    const snap = await db.collection(collection)
      .where(field, '<', cutoff)
      .limit(MAX_PER_RUN - total)
      .get();
    const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    const doomed = prunable(rows, cutoff, field);
    const kept = rows.length - doomed.length;

    const oldest = doomed.map(r => r[field]).sort()[0] || '—';
    const newest = doomed.map(r => r[field]).sort().at(-1) || '—';
    console.log(`  ${collection}: ${doomed.length} to delete (${oldest} … ${newest})`
      + (kept ? `, ${kept} the query returned but the re-check kept` : ''));

    if (apply && doomed.length) {
      const byId = new Map(snap.docs.map(d => [d.id, d.ref]));
      for (let i = 0; i < doomed.length; i += BATCH) {
        const batch = db.batch();
        for (const r of doomed.slice(i, i + BATCH)) batch.delete(byId.get(r.id));
        await batch.commit();
      }
    }
    total += doomed.length;
    if (total >= MAX_PER_RUN) {
      console.log(`stopping at ${MAX_PER_RUN} for this run; the next one continues`);
      break;
    }
  }

  console.log(`${apply ? 'deleted' : 'would delete'} ${total} document${total === 1 ? '' : 's'}`);
}

main().catch(e => die(e?.message || String(e)));
