/**
 * errorTriage.mjs — the bridge between the crash log and something that can be
 * worked on.
 *
 * ── THE PROBLEM THIS SOLVES ─────────────────────────────────────────────────
 *
 * The errors live in Firestore, behind admin-only rules. The thing that fixes
 * them is a Claude Code session, which has the repository and GitHub and no
 * Firebase credentials at all — the service account is a repository SECRET, and
 * a session cannot read one. So the session cannot see the error log, and the
 * log cannot see the session.
 *
 * A GitHub runner can see both. It already holds FIREBASE_SERVICE_ACCOUNT for
 * the rules deploy, and it gets a GITHUB_TOKEN for free. So this runs there and
 * carries the queue across in both directions:
 *
 *   Firestore -> GitHub   an unresolved fault becomes an open issue
 *   GitHub -> Firestore   a closed issue marks the fault resolved
 *
 * Issues rather than a file in the repository, for three reasons that all
 * turned out to matter: they are a queue with an open/closed state already
 * modelled, they survive being read by a session that starts cold with no
 * memory of the last one, and they are visible on a phone without a terminal.
 *
 * ── WHY IT DEDUPES ON A MARKER RATHER THAN A TITLE ──────────────────────────
 *
 * Titles get edited — by people, and by the fixer summarising what it found.
 * An invisible marker line carrying the fault key is what makes "is there
 * already an issue for this?" answerable after somebody has renamed it, and it
 * is what stops an hourly job opening twenty-four issues a day for one bug.
 *
 * ── IT NEVER CLOSES AN ISSUE ITSELF ─────────────────────────────────────────
 *
 * Closing is the fixer's signal that the work is done, and the only way a fault
 * becomes resolved. If this closed issues when a fault stopped appearing it
 * would close them constantly — the log is pruned, old builds stop reporting —
 * and every close would mark something resolved that nobody had looked at.
 *
 * Usage:
 *   node scripts/errorTriage.mjs sync     # both directions
 *   node scripts/errorTriage.mjs list     # print open faults, change nothing
 *   node scripts/errorTriage.mjs resolve "<key or message>" "<note>"
 */
import { readFileSync } from 'node:fs';
import {
  LABEL, groupFaults, faultKeyFromBody, issueBody, issueTitle,
  shouldResolveFromIssue, shouldReopenIssue, whenText,
} from './lib/errorTriageLogic.mjs';

const PROJECT = 'tuttlesgames-3233e';

const mode = process.argv[2] || 'sync';
const repo = process.env.GITHUB_REPOSITORY || 'JacksonTuttle/Tuttle-sGames';
const token = process.env.GITHUB_TOKEN || '';

function die(msg) { console.error(`::error::${msg}`); process.exit(1); }

// ── FIRESTORE ───────────────────────────────────────────────────────────────

// IMPORTED WHEN IT IS NEEDED, NOT AT THE TOP. firebase-admin is installed on
// the runner with --no-save and is not a dependency of this project, so a
// top-level import makes this file impossible to load anywhere else — including
// in the tests, which is where the grouping and the resolve/reopen decisions
// below are actually checked.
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

/**
 * Every distinct fault, with the same grouping and the same status arithmetic
 * the panel uses — imported rather than reimplemented, so the two can never
 * drift into disagreeing about what is resolved.
 */
async function faults(db) {
  const [errSnap, triSnap] = await Promise.all([
    db.collection('clientErrors').orderBy('at', 'desc').limit(400).get(),
    db.collection('errorTriage').get(),
  ]);

  const triage = {};
  for (const d of triSnap.docs) triage[d.id] = d.data();

  return groupFaults(errSnap.docs.map(d => ({ id: d.id, ...d.data() })), triage);
}

// ── GITHUB ──────────────────────────────────────────────────────────────────

async function gh(path, init = {}) {
  if (!token) die('GITHUB_TOKEN is not set.');
  const res = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  if (!res.ok) die(`GitHub ${init.method || 'GET'} ${path} -> ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

/** Every triage issue, open and closed, indexed by the fault it marks. */
async function triageIssues() {
  const found = new Map();
  for (let page = 1; page <= 5; page++) {
    const batch = await gh(
      `/repos/${repo}/issues?state=all&labels=${LABEL}&per_page=100&page=${page}`,
    );
    if (!batch.length) break;
    for (const issue of batch) {
      const k = faultKeyFromBody(issue.body);
      if (k) found.set(k, issue);
    }
    if (batch.length < 100) break;
  }
  return found;
}


async function ensureLabel() {
  const res = await fetch(`https://api.github.com/repos/${repo}/labels/${LABEL}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
  });
  if (res.ok) return;
  await gh(`/repos/${repo}/labels`, {
    method: 'POST',
    body: JSON.stringify({
      name: LABEL, color: 'B60205',
      description: 'Raised from the in-app error log by scripts/errorTriage.mjs',
    }),
  });
}

// ── THE TWO DIRECTIONS ──────────────────────────────────────────────────────

async function sync() {
  const db = await firestore();
  const all = await faults(db);
  const unresolved = all.filter(f => !f.status.resolved);
  const issues = await triageIssues();

  console.log(`${all.length} distinct faults, ${unresolved.length} unresolved`);

  if (unresolved.length) await ensureLabel();

  let opened = 0;
  let updated = 0;
  for (const f of unresolved) {
    const existing = issues.get(f.key);
    if (!existing) {
      await gh(`/repos/${repo}/issues`, {
        method: 'POST',
        body: JSON.stringify({ title: issueTitle(f), body: issueBody(f), labels: [LABEL] }),
      });
      opened += 1;
      console.log(`  opened  ${f.key}  ${f.message.slice(0, 70)}`);
      continue;
    }
    // A CLOSED issue for a fault that is unresolved means one of two things:
    // the fixer closed it and the fault has happened again since, or somebody
    // closed it by hand without marking it. Reopening is right in both — the
    // fault is live and there is nothing else carrying that fact.
    if (shouldReopenIssue(f, existing)) {
      await gh(`/repos/${repo}/issues/${existing.number}`, {
        method: 'PATCH',
        body: JSON.stringify({ state: 'open', body: issueBody(f) }),
      });
      await gh(`/repos/${repo}/issues/${existing.number}/comments`, {
        method: 'POST',
        body: JSON.stringify({
          body: `Reopened: this fault has been reported again since it was closed (last seen ${whenText(f.last)}).\n\n---\n_Generated by [Claude Code](https://claude.ai/code)_`,
        }),
      });
      updated += 1;
      console.log(`  REOPENED ${f.key}`);
      continue;
    }
    // Closed, and the close still stands. The resolve pass below writes the
    // watermark; touching the issue here would only churn it.
    if (existing.state === 'closed') continue;
    // Open already — refresh the counts so the issue does not go stale.
    await gh(`/repos/${repo}/issues/${existing.number}`, {
      method: 'PATCH', body: JSON.stringify({ body: issueBody(f) }),
    });
    updated += 1;
  }

  // GitHub -> Firestore. A closed issue is the fixer saying it is done.
  let resolved = 0;
  for (const f of all) {
    const issue = issues.get(f.key);
    if (!shouldResolveFromIssue(f, issue)) continue;
    // Watermarked at the moment of closing, not at "now plus a bit": a fault
    // that recurs after this is supposed to reopen, and dating the mark into
    // the future would swallow exactly the report that should reopen it.
    const closedAt = Date.parse(issue.closed_at);
    await db.collection('errorTriage').doc(f.key).set({
      resolvedThrough: closedAt,
      resolvedBy: `gh-issue-${issue.number}`,
      version: '',
      note: `Closed by ${issue.closed_by?.login || 'unknown'} on issue #${issue.number}`,
      at: new Date(),
    }, { merge: true });
    resolved += 1;
    console.log(`  resolved ${f.key} from closed issue #${issue.number}`);
  }

  console.log(`opened ${opened}, updated ${updated}, resolved ${resolved}`);
}

async function list() {
  const all = await faults(await firestore());
  const open = all.filter(f => !f.status.resolved);
  if (!open.length) { console.log('No unresolved faults.'); return; }
  for (const f of open) {
    console.log(`\n--- ${f.key} ${f.status.recurred ? '(CAME BACK)' : ''}`);
    console.log(`${f.message}`);
    // `where` names the code path that caught it — 'render', 'window',
    // 'promise', or one of our own labels like 'ch-rollover'. Left out of the
    // first version of this, and its absence turned "Missing or insufficient
    // permissions" into an unanswerable question: that message is the same for
    // every denied write in the app, and the label is the only thing in the
    // report that says WHICH one.
    console.log(`where ${f.where || '(none)'} · ${f.count}x, ${f.people} people`);
    console.log(`routes ${f.routes.join(', ')} · builds ${f.versions.join(', ')}`);
    console.log(`last ${whenText(f.last)}`);
    const frame = String(f.stack || '').split('\n').find(Boolean);
    if (frame) console.log(`  ${frame.slice(0, 160)}`);
  }
}

const version = () => {
  try { return JSON.parse(readFileSync('package.json', 'utf8')).version; } catch { return '?'; }
};

/**
 * Mark faults resolved by hand, naming the build that fixed them.
 *
 * ── WHY THIS IS A MODE AND NOT A BUTTON ─────────────────────────────────────
 *
 * The panel has a button and it is the right way for a person to do this. But
 * the person who fixes these is usually a Claude Code session, which has the
 * repository and no Firebase credentials at all — so without this, "I fixed it"
 * and "the log says it is fixed" could only ever be connected by somebody
 * opening the app on their phone and tapping. That is exactly the kind of
 * manual step that does not happen, and an error log full of things that were
 * fixed weeks ago is one nobody reads.
 *
 * MATCHES ON THE MESSAGE, not only the key, because a key is a hash nobody can
 * recognise and the thing being resolved is known by what it said. A match that
 * hits more than one fault resolves all of them and prints each, which is
 * correct — one fix routinely clears several fingerprints of the same fault.
 *
 * It refuses to match nothing silently: a resolve that quietly did nothing is
 * indistinguishable from one that worked, and this is the one command whose
 * whole purpose is to change what the panel says.
 */
async function resolve(needle, note) {
  if (!needle) die('resolve needs a fault key or part of the message');
  const db = await firestore();
  const all = await faults(db);
  const hay = needle.toLowerCase();
  const hits = all.filter(f =>
    f.key === needle || f.message.toLowerCase().includes(hay));

  if (!hits.length) {
    console.log('Nothing matched. Unresolved faults right now:');
    for (const f of all.filter(x => !x.status.resolved)) {
      console.log(`  ${f.key}  ${f.message.slice(0, 80)}`);
    }
    die(`no fault matched "${needle}"`);
  }

  for (const f of hits) {
    // Watermarked at NOW, not at the last report. Anything that arrives after
    // this reopens it by itself — which is the point, and the reason marking
    // something resolved prematurely is self-correcting rather than a lie that
    // sticks.
    await db.collection('errorTriage').doc(f.key).set({
      resolvedThrough: Date.now(),
      resolvedBy: 'errorTriage-cli',
      version: version(),
      note: String(note || `Fixed in ${version()}`).slice(0, 300),
      at: new Date(),
    }, { merge: true });
    console.log(`  resolved ${f.key}  ${f.message.slice(0, 70)}`);
  }
  console.log(`${hits.length} fault(s) marked resolved as of ${version()}`);
}

// Only when run as a command. Importing this file — which the tests do, for
// the pure decisions above — must not start talking to Firestore.
const invokedDirectly = process.argv[1]
  && import.meta.url === new URL(`file://${process.argv[1]}`).href;

if (invokedDirectly) {
  console.log(`errorTriage ${mode} — repo ${repo}, app ${version()}`);
  if (mode === 'sync') await sync();
  else if (mode === 'list') await list();
  else if (mode === 'resolve') await resolve(process.argv[3], process.argv[4]);
  else die(`unknown mode "${mode}" — expected sync, list or resolve`);
}
