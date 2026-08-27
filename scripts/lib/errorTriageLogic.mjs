/**
 * errorTriageLogic.mjs — every decision the triage job makes, with no network.
 *
 * ── WHY THIS IS A SEPARATE FILE ─────────────────────────────────────────────
 *
 * The same split as functions/lib/codes.js, for the same reason. Nothing that
 * decides anything here needs Firestore or GitHub: it is grouping, a clock
 * comparison and a string. Those are exactly the things that are miserable to
 * test through two live APIs and trivial to test directly.
 *
 * There is also a mechanical reason. The runner half imports firebase-admin,
 * which is installed on the GitHub runner with --no-save and is not a
 * dependency of this project — and Vite statically analyses even a dynamic
 * import, so a test that reached through this file to that one failed to
 * transform at all. Keeping the decisions on this side of the line means the
 * suite can reach them and never sees firebase-admin.
 *
 * ── WHAT IS ACTUALLY RISKY IN HERE ──────────────────────────────────────────
 *
 * All of it is stale data. Opening a second issue for a fault that already has
 * one files twenty-four issues a day on an hourly schedule; marking something
 * resolved that has happened again since hides a live bug behind a green label;
 * and reopening AND resolving the same fault in one run leaves an open issue on
 * a resolved fault that nothing will ever close again. The last one was real —
 * see shouldReopenIssue.
 */
import { triageKey, triageStatus } from '../../src/utils/errorTriage.js';

/** The label every issue this job files carries. */
export const LABEL = 'error-triage';

/** Hidden in the issue body; the only reliable link back to the fault. */
export const MARK = (key) => `<!-- fault:${key} -->`;

export const millis = (v) => {
  if (!v) return 0;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v === 'number') return v;
  return 0;
};

/**
 * The same grouping and the same status arithmetic the panel uses.
 *
 * Pure, and exported, because everything that can go wrong here is a decision
 * about stale data rather than anything to do with Firestore.
 */
export function groupFaults(rows, triage = {}) {
  const by = new Map();
  for (const r of rows) {
    const groupKey = r.fingerprint || r.message || r.id;
    const at = millis(r.at);
    const g = by.get(groupKey) || {
      groupKey,
      key: triageKey(groupKey),
      message: r.message || '(no message)',
      stack: r.stack || '',
      where: r.where || '',
      routes: new Set(), versions: new Set(), uids: new Set(),
      count: 0, first: Infinity, last: 0,
    };
    g.count += 1;
    if (r.route) g.routes.add(r.route);
    if (r.version) g.versions.add(r.version);
    if (r.uid) g.uids.add(r.uid);
    if (at) { g.first = Math.min(g.first, at); g.last = Math.max(g.last, at); }
    by.set(groupKey, g);
  }

  return [...by.values()].map(g => ({
    ...g,
    routes: [...g.routes], versions: [...g.versions], people: g.uids.size,
    first: g.first === Infinity ? 0 : g.first,
    status: triageStatus(triage[g.key], g.last),
  })).sort((a, b) => b.last - a.last);
}

/** Recover the fault a triage issue belongs to. Returns '' if it is not one. */
export function faultKeyFromBody(body) {
  const m = /<!-- fault:([a-z0-9]+) -->/.exec(String(body || ''));
  return m ? m[1] : '';
}

/**
 * Should a CLOSED issue mark its fault resolved?
 *
 * The subtle case is a fault that came back AFTER the issue was closed. The
 * close is still a true statement about the moment it was made, so the
 * watermark would be legitimate — but writing it now, dated at the close, and
 * then immediately reading it back against a newer report would flip the fault
 * straight to "came back", which is a lot of writing to say nothing. Leaving it
 * alone keeps it plainly unresolved, and the sync reopens the issue instead.
 */
export function shouldResolveFromIssue(fault, issue) {
  if (!issue || issue.state !== 'closed') return false;
  if (fault.status.resolved) return false;
  const closedAt = Date.parse(issue.closed_at || '') || 0;
  if (!closedAt) return false;
  return closedAt >= fault.last;
}

/**
 * Should a closed issue be reopened?
 *
 * EXACTLY COMPLEMENTARY TO shouldResolveFromIssue, and it has to be. The first
 * version was "closed and not resolved", which overlapped: a fault whose close
 * was still valid got reopened by the first loop and then marked resolved by
 * the second, leaving an open issue on a resolved fault that nothing would ever
 * close again. The two now split on the same comparison, so every closed issue
 * lands in one branch or the other and never both.
 *
 * Reopen when the fault has been seen SINCE the close — it came back — or when
 * the close carries no date worth trusting, in which case the live fault wins.
 */
export function shouldReopenIssue(fault, issue) {
  if (!issue || issue.state !== 'closed' || fault.status.resolved) return false;
  const closedAt = Date.parse(issue.closed_at || '') || 0;
  return !closedAt || fault.last > closedAt;
}

export const whenText = (ms) => (ms ? new Date(ms).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : 'unknown');

export function issueBody(f) {
  return [
    MARK(f.key),
    '',
    '**Reported by the app itself.** This issue is opened and updated by',
    '`scripts/errorTriage.mjs`; closing it is what marks the fault resolved in',
    'the in-app error log.',
    '',
    `- **Seen** ${f.count}× by ${f.people} ${f.people === 1 ? 'person' : 'people'}`,
    `- **First** ${whenText(f.first)}`,
    `- **Last** ${whenText(f.last)}`,
    `- **Where** \`${f.where || 'unknown'}\``,
    `- **Routes** ${f.routes.map(r => `\`${r}\``).join(', ') || '(none recorded)'}`,
    `- **Builds** ${f.versions.map(v => `\`${v}\``).join(', ') || '(none recorded)'}`,
    f.status.recurred
      ? '\n> ⚠️ This was marked resolved and has happened again since.'
      : '',
    '',
    '<details><summary>Stack (minified — no source maps are published)</summary>',
    '',
    '```',
    (f.stack || '(no stack)').slice(0, 3000),
    '```',
    '',
    '</details>',
    '',
    '---',
    '_Generated by [Claude Code](https://claude.ai/code)_',
  ].join('\n');
}

export const issueTitle = (f) => `[error] ${f.message}`.slice(0, 240);
