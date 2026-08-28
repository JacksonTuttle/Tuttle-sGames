/**
 * dailyUsers.mjs — sample the presence heartbeat, and keep the number.
 *
 * ── WHY THIS RUNS ON A RUNNER ───────────────────────────────────────────────
 *
 * The same arrangement as errorTriage.mjs, for the same reason: the data is in
 * Firestore behind rules, the credential is a repository SECRET, and a Claude
 * session has the repository but not the secret. A runner has both. It already
 * holds FIREBASE_SERVICE_ACCOUNT for the rules deploy, so this needs no new
 * credential at all.
 *
 * ── WHAT IT READS, AND WHAT IT DELIBERATELY DOES NOT ────────────────────────
 *
 * It reads `lastSeen` off every user document and nothing else — not the name,
 * not the email, not the uid. What leaves this script is a COUNT. That is not
 * squeamishness: the output is committed to a repository's history for ever,
 * and a history is the wrong place to learn that a list of who played on the
 * fourteenth would have been handy.
 *
 * Usage:
 *   node scripts/dailyUsers.mjs          # sample now, write the files
 *   node scripts/dailyUsers.mjs --dry    # print what it would write
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  dayKey, activeWithin, recordDay, renderBlock, writeBlock, sparklineSvg,
  badgeSvg, headlineAverage,
} from '../src/utils/stats/dailyUsers.js';

const PROJECT = 'tuttlesgames-3233e';
const SERIES = 'docs/stats/dailyUsers.json';
const SVG = 'docs/stats/dau.svg';
const BADGE = 'docs/stats/dau-badge.svg';
const README = 'README.md';

const dry = process.argv.includes('--dry');

function die(msg) { console.error(`::error::${msg}`); process.exit(1); }

// Imported where it is used rather than at the top, so this file stays loadable
// without firebase-admin — which is installed on the runner with --no-save and
// is not a dependency of this project.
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
 * Every heartbeat, as epoch milliseconds.
 *
 * `.select('lastSeen')` so Firestore sends back one field per user instead of
 * whole player documents — which on this app carry inventories, layouts and
 * turtle state, and would make a daily count the heaviest read in the project.
 * It is also the technical form of the promise above: the other fields are
 * never fetched, so they cannot be leaked by a later edit to this function.
 *
 * A GUEST IS NOT A PLAYER for this purpose. Guest accounts are anonymous,
 * created freely and abandoned in the same session, so counting them measures
 * how many times the front page was opened rather than how many people played.
 */
async function heartbeats(db) {
  const snap = await db.collection('users').select('lastSeen', 'guest').get();
  const out = [];
  for (const d of snap.docs) {
    const v = d.get('lastSeen');
    if (d.get('guest') === true) continue;
    if (!v) continue;
    // A Firestore Timestamp, or something a hand-edit left behind.
    const ms = typeof v?.toMillis === 'function' ? v.toMillis()
      : v instanceof Date ? v.getTime()
      : Number(v);
    if (Number.isFinite(ms) && ms > 0) out.push(ms);
  }
  return out;
}

const readJson = (path, fallback) => {
  if (!existsSync(path)) return fallback;
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return fallback; }
};

const write = (path, body) => {
  if (dry) { console.log(`--- ${path}\n${body.slice(0, 400)}`); return; }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body);
};

const now = Date.now();
const db = await firestore();
const beats = await heartbeats(db);
const count = activeWithin(beats, now);
const today = dayKey(now);

const series = recordDay(readJson(SERIES, []), today, count);

write(SERIES, `${JSON.stringify(series, null, 2)}\n`);
write(SVG, sparklineSvg(series));
// The headline stat, at the top of the README next to the CI badges. Drawn
// rather than fetched from shields.io — this repository is private, so there
// is no URL for shields to read and the badge would say "invalid" for ever.
write(BADGE, badgeSvg('avg daily players', headlineAverage(series).average));
if (existsSync(README)) {
  write(README, writeBlock(readFileSync(README, 'utf8'), renderBlock(series, { today })));
}

console.log(`${today}: ${count} of ${beats.length} accounts seen in the last 24h`);
