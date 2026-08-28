/**
 * backupLogic.mjs — the decisions a Firestore backup makes, away from the network.
 *
 * ── WHY THIS IS SPLIT OUT ───────────────────────────────────────────────────
 *
 * The same reason errorTriageLogic.mjs is: the interesting parts of a backup
 * are not the HTTP calls, they are the choices around them — where it goes,
 * whether it finished, whether it actually contains anything, and which old
 * ones may be deleted. Every one of those is a pure function of data, and the
 * last one DELETES THINGS, which is not something to test by running it against
 * a real bucket and seeing what survives.
 *
 * ── THE THING A BACKUP SYSTEM GETS WRONG ────────────────────────────────────
 *
 * It reports success and contains nothing. An export that wrote zero objects,
 * a pruner that deleted the newest instead of the oldest, an operation polled
 * once and assumed finished — all of them are green ticks over an empty bucket,
 * and none of them are noticed until the day somebody needs to restore.
 *
 * So: the export is polled to actual completion, the bucket is listed to prove
 * bytes landed, and the pruner is written to be provably incapable of deleting
 * the most recent backup.
 */

/**
 * Where one night's export goes.
 *
 * A timestamped prefix per run, so exports never overwrite each other and the
 * listing sorts chronologically as plain text. Firestore writes a directory
 * tree under this, not a single file.
 */
export function backupPrefix(now = Date.now()) {
  // 2026-08-28T204910Z — colons are legal in a GCS object name but make every
  // gsutil path need quoting, which is exactly the friction somebody does not
  // need at the moment they are restoring.
  const iso = new Date(now).toISOString().replace(/[:.]/g, '').replace(/(\d{3})Z$/, 'Z');
  return `firestore/${iso}`;
}

/** The bucket a project's backups live in, unless one is named explicitly. */
export const defaultBucket = (projectId) => `${projectId}-backups`;

/**
 * The Cloud Storage location that matches a Firestore one.
 *
 * ── TWO SERVICES, TWO VOCABULARIES FOR THE SAME PLACE ───────────────────────
 *
 * Firestore calls its US multi-region `nam5` and its European one `eur3`. Cloud
 * Storage has never heard of either: it calls them `US` and `EU`. Reading the
 * database's location and handing it straight to a bucket create looks obviously
 * correct and fails with
 *
 *     HTTPError 400: The specified location constraint is not valid.
 *
 * which it did, on the first real attempt, to somebody following instructions
 * this script printed. The instruction was confidently wrong, which is worse
 * than vague.
 *
 * REGIONAL locations DO share a name — us-central1 is us-central1 to both — so
 * this is a small table of exceptions and a pass-through, not a translation
 * layer. An unknown value passes through unchanged, because being wrong about a
 * name we have never seen is better than mangling one that was already right.
 *
 * The bucket has to match, not merely be nearby: Firestore refuses to export
 * across locations.
 */
const GCS_FOR_FIRESTORE = { nam5: 'US', eur3: 'EU' };
export const bucketLocationFor = (firestoreLocation) =>
  GCS_FOR_FIRESTORE[String(firestoreLocation || '').toLowerCase()]
  || String(firestoreLocation || '');

/**
 * Is this long-running operation finished, and did it work?
 *
 * The Firestore export API returns an Operation that is `done: false` for
 * minutes. Treating the first response as the answer is the classic version of
 * this bug: the job goes green, the export is still running, and if anything
 * goes wrong after that nobody hears about it.
 *
 * `done` with an `error` is a FAILURE, not a completion — and it is reported as
 * done, which is what makes it easy to read as success.
 */
export function operationState(op) {
  if (!op || typeof op !== 'object') return { done: false, ok: false, error: 'no operation' };
  if (!op.done) return { done: false, ok: false, error: null };
  if (op.error) {
    const msg = op.error.message || JSON.stringify(op.error);
    return { done: true, ok: false, error: msg };
  }
  return { done: true, ok: true, error: null };
}

/**
 * Which backups may be deleted, given everything in the bucket.
 *
 * ── TWO GUARDS, AND THE SECOND ONE IS THE IMPORTANT ONE ─────────────────────
 *
 * Age is the rule anybody would write. The floor on how many to KEEP is the one
 * that matters: an export that has been failing silently for two months leaves
 * every remaining backup older than the retention window, and an age-only
 * pruner would cheerfully delete all of them — turning a broken backup job into
 * no backups at all, on the schedule, unattended.
 *
 * So the newest `keepAtLeast` are never candidates whatever their age. A
 * pruner that cannot empty the bucket is worth more than one that enforces a
 * retention policy perfectly.
 */
export function prunable(prefixes, { now = Date.now(), keepDays = 30, keepAtLeast = 7 } = {}) {
  const parsed = (prefixes || [])
    .map(p => ({ prefix: p, at: prefixTime(p) }))
    .filter(e => Number.isFinite(e.at))
    .sort((a, z) => z.at - a.at);            // newest first
  const cutoff = now - keepDays * 86_400_000;
  return parsed.slice(keepAtLeast).filter(e => e.at < cutoff).map(e => e.prefix);
}

/** The instant a prefix was written, from its own name, or NaN. */
export function prefixTime(prefix) {
  const m = /(\d{4})-(\d{2})-(\d{2})T(\d{2})(\d{2})(\d{2})Z/.exec(String(prefix || ''));
  if (!m) return NaN;
  const [, y, mo, d, h, mi, s] = m;
  return Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
}

/**
 * Did this export actually contain anything?
 *
 * A Firestore export always writes a `.overall_export_metadata` file, so
 * "objects exist" alone is satisfied by an export of nothing at all. What
 * proves data landed is output files with bytes in them, which is what this
 * counts.
 */
export function exportIsReal(objects) {
  const list = objects || [];
  const bytes = list.reduce((sum, o) => sum + (Number(o.size) || 0), 0);
  const dataFiles = list.filter(o => !String(o.name || '').endsWith('.overall_export_metadata'));
  return {
    ok: dataFiles.length > 0 && bytes > 0,
    files: list.length,
    dataFiles: dataFiles.length,
    bytes,
  };
}

/** Bytes as something a person reads in a log at 5am. */
export function human(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}
