/**
 * firestoreBackup.mjs — the one thing in this project that is not in git.
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────
 *
 * Everything else here is recoverable. The code is in git, the rules are in
 * git, the site rebuilds from source in fifteen seconds, and gh-pages is a
 * history of every build that shipped. The DATA is the exception: coin
 * balances, turtles, base layouts, months of a family's play, living in one
 * Firestore database with no copy anywhere.
 *
 * Firestore does not back itself up. A bad admin script, a rules mistake, or a
 * deleted project is unrecoverable without this.
 *
 * ── WHY THE REST API RATHER THAN gcloud ─────────────────────────────────────
 *
 * The export endpoint wants an OAuth token, and firebase-admin can mint one
 * from the service account this repository already holds for the rules deploy.
 * That is the whole dependency. Adding the Cloud SDK and a second auth action
 * to a runner would be more moving parts for the same two HTTP calls, and more
 * places for a backup to quietly stop working.
 *
 * ── WHAT IT REFUSES TO CALL SUCCESS ─────────────────────────────────────────
 *
 * An export is a long-running operation. Firing it and exiting would report
 * success on a job that had not started copying yet — the classic empty-bucket
 * green tick. So this polls to completion, then LISTS THE BUCKET and checks
 * that files with bytes in them actually arrived. See backupLogic.mjs.
 *
 * Usage:
 *   node scripts/firestoreBackup.mjs            # export, verify, prune
 *   node scripts/firestoreBackup.mjs --list     # show what backups exist
 */
import {
  backupPrefix, defaultBucket, operationState, prunable, exportIsReal, human,
  bucketLocationFor,
} from './lib/backupLogic.mjs';

const PROJECT = process.env.FIREBASE_PROJECT || 'tuttlesgames-3233e';
const BUCKET = process.env.BACKUP_BUCKET || defaultBucket(PROJECT);
const listOnly = process.argv.includes('--list');

function die(msg, hint = '') {
  console.error(`::error::${msg}`);
  if (hint) console.error(hint);
  process.exit(1);
}

/** An access token for the service account, via the credential we already have. */
async function token() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) die('FIREBASE_SERVICE_ACCOUNT is not set.');
  let parsed;
  try { parsed = JSON.parse(raw); } catch { die('FIREBASE_SERVICE_ACCOUNT is not valid JSON.'); }
  const { cert } = await import('firebase-admin/app');
  const credential = cert(parsed);
  const { access_token: t } = await credential.getAccessToken();
  return { t, email: parsed.client_email };
}

const api = async (t, url, init = {}) => {
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json', ...init.headers },
  });
  const body = await res.text();
  let json = null;
  try { json = JSON.parse(body); } catch { /* a 404 page, or an empty 204 */ }
  return { ok: res.ok, status: res.status, json, body };
};

/** Every backup prefix in the bucket, newest last. */
async function listBackups(t) {
  const seen = new Set();
  let pageToken = '';
  do {
    const url = `https://storage.googleapis.com/storage/v1/b/${BUCKET}/o`
      + `?prefix=firestore/&delimiter=/&pageToken=${pageToken}`;
    const r = await api(t, url);
    if (!r.ok) return { error: r.status, prefixes: [] };
    for (const p of r.json?.prefixes || []) seen.add(p.replace(/\/$/, ''));
    pageToken = r.json?.nextPageToken || '';
  } while (pageToken);
  return { error: null, prefixes: [...seen].sort() };
}

/** Every object under one prefix, with sizes, so the export can be proved real. */
async function listObjects(t, prefix) {
  const out = [];
  let pageToken = '';
  do {
    const url = `https://storage.googleapis.com/storage/v1/b/${BUCKET}/o`
      + `?prefix=${encodeURIComponent(prefix)}&pageToken=${pageToken}`;
    const r = await api(t, url);
    if (!r.ok) return out;
    out.push(...(r.json?.items || []));
    pageToken = r.json?.nextPageToken || '';
  } while (pageToken);
  return out;
}

const { t, email } = await token();

if (listOnly) {
  const { error, prefixes } = await listBackups(t);
  if (error) die(`Cannot list gs://${BUCKET} (HTTP ${error}).`);
  console.log(`gs://${BUCKET} holds ${prefixes.length} backup(s):`);
  for (const p of prefixes) console.log(`  ${p}`);
  process.exit(0);
}

// ── 1. DOES THE BUCKET EXIST ────────────────────────────────────────────────
//
// Checked first and reported with the exact fix, because this is the one step
// that needs a human once and then never again. A backup job whose first
// failure is an opaque 404 from the export API is a backup job somebody
// switches off.
const probe = await api(t, `https://storage.googleapis.com/storage/v1/b/${BUCKET}`);
if (!probe.ok) {
  // ── ASK THE DATABASE WHERE IT LIVES, RATHER THAN GUESSING ─────────────────
  //
  // An export will not write to a bucket in a different location from the
  // database, so the `--location` in the instruction below is not cosmetic:
  // getting it wrong means creating a bucket, running the job, and failing
  // again on a different error. The first version of this message hard-coded
  // `nam5` because that is the common default, which is a coin flip dressed up
  // as advice. One extra GET makes it a fact.
  const db = await api(t,
    `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)`);
  // TRANSLATED, not passed through. Firestore says `nam5`; Cloud Storage has
  // never heard of it and answers "The specified location constraint is not
  // valid" — which is what happened to the first person who followed this
  // message. See bucketLocationFor.
  const dbLocation = db.json?.locationId || 'nam5';
  const where = bucketLocationFor(dbLocation);
  const guessed = !db.json?.locationId;

  die(`The backup bucket gs://${BUCKET} is not reachable (HTTP ${probe.status}).`,
    [
      '',
      probe.status === 404
        ? `It does not exist yet. Create it once, in ${where}${guessed
          ? ' — I could not read the database location, so CHECK THIS' : ''}, `
          + `which is where the database is (Firestore calls it ${dbLocation}):`
        : `It exists but ${email} cannot read it. Grant access:`,
      '',
      probe.status === 404
        ? `  gcloud storage buckets create gs://${BUCKET} --project=${PROJECT} --location=${where}`
        : '',
      `  gcloud projects add-iam-policy-binding ${PROJECT} \\`,
      `    --member=serviceAccount:${email} \\`,
      '    --role=roles/datastore.importExportAdmin',
      '',
      `  gcloud storage buckets add-iam-policy-binding gs://${BUCKET} \\`,
      `    --member=serviceAccount:${email} --role=roles/storage.admin`,
      '',
      'Both are one-time. Everything after this is automatic.',
    ].filter(Boolean).join('\n'));
}

// ── 2. START THE EXPORT ─────────────────────────────────────────────────────
const prefix = backupPrefix();
const target = `gs://${BUCKET}/${prefix}`;
console.log(`exporting ${PROJECT} → ${target}`);

const start = await api(t,
  `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default):exportDocuments`,
  { method: 'POST', body: JSON.stringify({ outputUriPrefix: target }) });

if (!start.ok) {
  die(`The export was refused (HTTP ${start.status}): ${start.json?.error?.message || start.body}`,
    start.status === 403
      ? `\n${email} needs roles/datastore.importExportAdmin on ${PROJECT}:\n\n`
        + `  gcloud projects add-iam-policy-binding ${PROJECT} \\\n`
        + `    --member=serviceAccount:${email} \\\n`
        + '    --role=roles/datastore.importExportAdmin\n'
      : '');
}

// ── 3. POLL IT TO COMPLETION ────────────────────────────────────────────────
//
// Not optional. The operation comes back `done: false` and stays that way for
// minutes; exiting here is what produces a green tick over a half-written
// export. `done` carrying an `error` is a FAILURE reported as done, which is
// the shape most likely to be misread — see operationState.
const opName = start.json?.name;
if (!opName) die('The export started but returned no operation to follow.');

const DEADLINE = Date.now() + 20 * 60_000;
let state = { done: false, ok: false, error: null };
while (Date.now() < DEADLINE) {
  await new Promise(r => setTimeout(r, 10_000));
  const poll = await api(t, `https://firestore.googleapis.com/v1/${opName}`);
  state = operationState(poll.json);
  if (state.done) break;
  process.stdout.write('.');
}
process.stdout.write('\n');

if (!state.done) die('The export did not finish within 20 minutes. It may still be running — check the bucket before assuming it failed.');
if (!state.ok) die(`The export failed: ${state.error}`);

// ── 4. PROVE SOMETHING ACTUALLY LANDED ──────────────────────────────────────
//
// "The API said it worked" is the claim; the bytes in the bucket are the
// evidence. An export always writes a metadata file, so counting objects alone
// would be satisfied by an export of nothing — see exportIsReal.
const objects = await listObjects(t, prefix);
const real = exportIsReal(objects);
if (!real.ok) {
  die(`The export reported success but wrote nothing usable: `
    + `${real.files} file(s), ${real.dataFiles} with data, ${human(real.bytes)}.`);
}
console.log(`✓ ${target} — ${real.files} files, ${human(real.bytes)}`);

// ── 5. PRUNE, WITH A FLOOR ──────────────────────────────────────────────────
//
// The floor is the point. An export that has been failing silently for two
// months leaves every backup older than the retention window, and an age-only
// pruner would delete all of them — turning a broken backup job into no
// backups. The newest seven are never candidates.
const { error: listErr, prefixes } = await listBackups(t);
if (listErr) {
  console.log(`::warning::Could not list old backups (HTTP ${listErr}); nothing pruned.`);
} else {
  const doomed = prunable(prefixes, { now: Date.now(), keepDays: 30, keepAtLeast: 7 });
  console.log(`${prefixes.length} backup(s) held; ${doomed.length} past retention`);
  for (const p of doomed) {
    for (const o of await listObjects(t, p)) {
      await api(t, `https://storage.googleapis.com/storage/v1/b/${BUCKET}/o/`
        + `${encodeURIComponent(o.name)}`, { method: 'DELETE' });
    }
    console.log(`  pruned ${p}`);
  }
}

console.log(`\nTo restore, from a machine with gcloud:\n`
  + `  gcloud firestore import ${target} --project=${PROJECT}`);
