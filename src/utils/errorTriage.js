/**
 * errorTriage.js — whether a fault is dealt with, and how that can be trusted.
 *
 * ── WHY THIS IS NOT A FLAG ON THE ERROR ─────────────────────────────────────
 *
 * The crash reports in `clientErrors` are write-once, and the rules say so
 * (`allow update: if false`) for a reason worth keeping: a report that can be
 * edited afterwards is a note, not evidence. So nothing here touches them.
 *
 * Resolution lives in its own collection, `errorTriage`, keyed by the FAULT
 * rather than by the occurrence. That is the right grain anyway — fifty crashes
 * with one cause are one thing to fix, and marking fifty documents to say so
 * would be fifty chances to disagree with each other.
 *
 * ── AND WHY "RESOLVED" IS COMPUTED RATHER THAN STORED ───────────────────────
 *
 * A stored boolean rots. Something is marked fixed, ships, comes back three
 * builds later, and the panel goes on cheerfully saying "resolved" — which is
 * worse than no label at all, because now the log actively lies about the one
 * thing it exists to report.
 *
 * So what is stored is a WATERMARK: `resolvedThrough`, the moment somebody (or
 * the automatic fixer) declared it dealt with. A fault reads as resolved only
 * while nothing newer than that watermark has been reported. One more crash and
 * the same stored record makes it unresolved again, by arithmetic, with nobody
 * having to notice.
 *
 * That is the same shape as the placement-prize watermark in the payouts: a
 * number that only moves forward, compared against reality, rather than a state
 * somebody has to remember to update.
 *
 * ── NO IMPORTS, ON PURPOSE ──────────────────────────────────────────────────
 *
 * This file is loaded by the app AND by scripts/errorTriage.mjs, which runs on
 * a GitHub runner with firebase-admin and no bundler. Anything imported here
 * would have to work in both, so nothing is.
 */

/**
 * A Firestore document id for a fault.
 *
 * The natural key is the fingerprint, and it cannot be used as one: it is
 * message + stack frame, so it carries `/` — which is a path separator in a
 * document id — and runs to 200 characters. Hashing gives a short, stable,
 * path-safe id, and the SAME id has to come out in the app and on the runner,
 * which is why this is plain arithmetic on char codes rather than anything from
 * a library.
 *
 * cyrb53. Prefixed so a key is never empty and never reads as a bare number.
 */
export function triageKey(faultKey) {
  const s = String(faultKey ?? '');
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `e${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}`;
}

/**
 * Is this fault dealt with, as of its most recent report?
 *
 * @param {object|null} triage        the stored errorTriage record, if any
 * @param {number} lastSeenMs         when this fault was last reported
 * @returns {{ resolved: boolean, recurred: boolean }}
 *   `recurred` is the interesting one: it was marked fixed and then happened
 *   again, which is a different situation from never having been looked at and
 *   deserves to look different on the screen.
 */
export function triageStatus(triage, lastSeenMs) {
  const through = Number(triage?.resolvedThrough);
  const last = Number(lastSeenMs);
  if (!Number.isFinite(through) || through <= 0) {
    return { resolved: false, recurred: false };
  }
  // A report with no usable timestamp cannot be shown to be newer than the
  // watermark, so it does not get to reopen anything. Firestore serverTimestamp
  // reads as null for the moment between the write and the server answering,
  // and treating that as "happened after the fix" would flip a row to
  // unresolved and back again for every admin watching the panel.
  if (!Number.isFinite(last) || last <= 0) return { resolved: true, recurred: false };
  const stillFixed = last <= through;
  return { resolved: stillFixed, recurred: !stillFixed };
}

/** What to print on the row. Two words, because the question is binary. */
export function triageLabel(status) {
  return status.resolved ? 'Resolved' : 'Unresolved';
}
