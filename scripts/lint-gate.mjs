#!/usr/bin/env node
/**
 * lint-gate.mjs — the lint baseline, in ONE place.
 *
 * ── WHY A BASELINE AND NOT ZERO ─────────────────────────────────────────────
 *
 * There is a backlog of pre-existing lint problems being worked down. A gate at
 * zero would have to be switched off on the first day it existed, and a gate
 * that is switched off is worse than no gate at all, because it still looks
 * like one on the repository page.
 *
 * So the rule is: the count may go DOWN freely and may never go UP. That
 * catches the thing that actually matters — a change that introduced something
 * — while leaving the backlog to be paid off deliberately rather than as a
 * condition of shipping an unrelated fix.
 *
 * ── AND WHY IT IS A FILE RATHER THAN A NUMBER IN TWO PLACES ─────────────────
 *
 * scripts/ship.mjs enforces this locally before a deploy and .github/workflows
 * enforces it on every push. Those are the same rule and they were about to be
 * the same number typed twice, which is the shape every drifted constant in
 * this repo started as. Both import BASELINE from here.
 *
 *   node scripts/lint-gate.mjs          # fail if the count went up
 *   node scripts/lint-gate.mjs --print  # just say what the count is
 */
import { execSync } from 'child_process';

/**
 * The number of problems eslint reports on a clean checkout.
 *
 * LOWER THIS whenever a batch is fixed — the gate is one-directional, so
 * leaving it high after a cleanup quietly re-opens room for new problems to be
 * introduced without anything noticing.
 *
 * ── WHAT 80 IS MADE OF, AND ONE DELIBERATE TRADE ────────────────────────────
 *
 * 93 -> 88 was seven react-hooks/set-state-in-effect errors fixed (the stale
 * frames — see src/__tests__/hooks/staleFrames.test.jsx) MINUS three new
 * react-hooks/preserve-manual-memoization warnings, which were accepted on
 * purpose and should not be "fixed" by undoing what caused them.
 *
 * Those three are all on BlackjackTable's handlePlaceBet, and they appeared because
 * the round-stamped bet logic moved into utils/roundBets.js: the React
 * Compiler cannot see through an import, so it stops optimising that callback.
 * Inlining the helper back into the component clears all three — and leaves the
 * helper with no callers, which is the orphaned-export shape this repo has been
 * bitten by before: tested code that nothing runs. A compiler declining to
 * optimise one callback is not a bug; a tested function the app does not call
 * is a trap.
 *
 * 88 -> 80 was the render-phase batch: an AFK takeover that wrote to Firestore
 * from inside a render, two refs assigned during render, sign-up validation
 * that was a keystroke stale, seeded grass, and some dead code.
 *
 * ── WHAT IS LEFT, AND WHY IT IS STILL THERE ─────────────────────────────────
 *
 * The eight set-state-in-effect errors are one-shot toasts, banners and sounds
 * fired on a Firestore change — effects on purpose.
 *
 * The five react-hooks/refs errors are all in useManualHandOrder, which is
 * React's documented "adjust state while rendering" pattern. It drives card
 * order in four games and its logic for telling a draw from a new round from a
 * discard is subtle and hard-won. Rewriting it to satisfy the rule would risk
 * real breakage for no change a player could see, so it stays.
 */
// 80 → 79: moving the casino chip palette out of BlackjackTable.jsx into
// utils/casino/chipLooks.js removed an `export const` from a component file,
// which is the react-refresh/only-export-components problem this baseline is
// mostly made of. The gate is one-directional, so the room it cleared is
// closed behind it.
export const BASELINE = 78;

/** eslint's own totals line, parsed. Returns null if it did not print one. */
export function lintCount() {
  let out = '';
  // eslint exits non-zero when it finds anything at all, so the throw is the
  // normal path here and its stdout is the result.
  try { out = execSync('npx eslint .', { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); }
  catch (e) { out = `${e.stdout || ''}${e.stderr || ''}`; }
  const m = out.match(/✖\s+(\d+)\s+problems?\s+\((\d+)\s+errors?,\s+(\d+)\s+warnings?\)/);
  if (!m) return out.includes('✖') ? null : { total: 0, errors: 0, warnings: 0, out };
  return { total: +m[1], errors: +m[2], warnings: +m[3], out };
}

// Only act when run directly, so ship.mjs can import BASELINE without this
// process.exit()ing out from under it.
if (import.meta.url === `file://${process.argv[1]}`) {
  const found = lintCount();
  if (!found) {
    console.error('could not read a problem count from eslint');
    process.exit(1);
  }
  const { total, errors, warnings } = found;
  if (total > BASELINE) {
    console.error(
      `\n✗ lint ${total} (${errors} errors, ${warnings} warnings) — `
      + `baseline is ${BASELINE}.\n\n`
      + 'This change ADDED lint problems. The most common cause in this repo is\n'
      + 'react-refresh/only-export-components: a component file must not export\n'
      + 'constants — put the data in a utils/*Looks.js sibling.\n',
    );
    process.exit(1);
  }
  if (total < BASELINE) {
    console.log(
      `\n✓ lint ${total} — BELOW the baseline of ${BASELINE}.\n`
      + `  Lower BASELINE in scripts/lint-gate.mjs to ${total} to lock the win in;\n`
      + '  the gate is one-directional, so leaving it high re-opens the room.\n',
    );
    process.exit(0);
  }
  console.log(`✓ lint ${total} (${errors} errors, ${warnings} warnings) — at baseline`);
}
