/**
 * coinLogCoverage.test.js — the test that makes "ALL of the coins" a claim
 * rather than a hope.
 *
 * The Coin Tracker's whole value is completeness. A tracker missing one faucet
 * is worse than no tracker at all: it reads as "these are all the coins" while
 * quietly leaving a hole exactly where somebody would look for one, and an
 * admin comparing totals would chase a discrepancy that isn't there — or miss
 * one that is.
 *
 * Completeness is not something a normal test can assert, because the failure
 * is an ABSENCE: a coin write added next month with no log beside it breaks
 * nothing, fails nothing, and shows up as no row on a screen nobody knew was
 * short. So this file inverts it. It scans the codebase for every place that
 * moves a `coins` field and requires each one to be accounted for — either it
 * logs, or it is on the exempt list WITH A REASON.
 *
 * Adding a coin write anywhere in the app fails this test until somebody makes
 * that decision on purpose. That is the entire point.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

/** Every source file that could move coins. */
function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) { if (entry.name !== '__tests__') walk(p, out); }
    else if (/\.(js|jsx)$/.test(entry.name)) out.push(p);
  }
  return out;
}

/**
 * A write that moves a balance. Matched on the field assignment rather than on
 * function names, because the point is to catch a path nobody thought to
 * mention — including one written in a file that does not exist yet.
 */
const WRITE_RE = /coins:\s*(increment\(|Math\.max\(|current\b|[A-Za-z_$][\w$]*\.coins\b|[A-Za-z_$][\w$]*Coins\b)/g;

/**
 * WHY THE LAST TWO ALTERNATIVES ARE THERE.
 *
 * The pattern used to be `increment(`, `Math.max(` and `current` alone — the
 * three shapes every coin write in the app happened to use at the time. Then
 * the Blackjack payout was lifted out of its transaction into settle.js, where
 * it writes a figure it has already worked out: `coins: s.coins`. That moves a
 * balance, it is not on the exempt list, and this scanner could not see it —
 * so the one test whose entire job is to catch an unaccounted-for faucet
 * quietly stopped covering one.
 *
 * That is the failure mode this file exists for, aimed at itself: the hole is
 * an ABSENCE, and nothing about it looks wrong. Matching a `.coins` or a
 * `…Coins` on the right-hand side as well catches the shape it missed. Checked
 * against the whole of src/ when it was widened: it adds exactly one site and
 * no false positives, so it is not paid for in noise.
 */

/**
 * Writes that deliberately do NOT log, each with the reason. A file on this
 * list is not "ignored" — it is a decision somebody wrote down, and the count
 * is pinned so a SECOND write in the same file cannot hide behind the first.
 */
const EXEMPT = {
  'src/pages/games/blackjack/BlackjackTable.jsx': {
    count: 1,
    why: 'settleBustedHand, which pays part of a Blackjack round early. The '
       + "round is logged once, whole, from the player's own client when the "
       + 'payout phase arrives — logging the bust half here as well would '
       + 'record the same coins twice.',
  },
  'src/pages/games/blackjack/utils/settle.js': {
    count: 1,
    why: 'The other half of the same round, and the half that CANNOT log: it '
       + 'settles EVERY seat and is run by whichever client reaches the payout '
       + "phase first, so a log here would carry another player's uid and the "
       + 'rules would refuse it. It moved out of BlackjackTable.jsx when the '
       + 'payout stopped being part of the phase-change transaction — one '
       + 'refused write there stopped the whole table, forever.',
  },
  'src/utils/economy/gamblingLedger.js': {
    count: 1,
    why: 'The shared settlement for Craps, Roulette and Slots. Each game logs at '
       + 'its own call site instead, because only the game knows what was staked '
       + 'and what the dice or the reels actually did — logging here would record '
       + 'every table round as a bare net with no stake and no detail.',
  },
};

const files = walk('src');
const sites = [];
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  const n = [...src.matchAll(WRITE_RE)].length;
  if (n) sites.push({ file: f.replace(/\\/g, '/'), count: n, src });
}

describe('every coin write is accounted for', () => {
  it('found the coin writes at all — a scan matching nothing would pass everything', () => {
    // The way this test would silently stop working: a refactor renames the
    // field or changes the shape, WRITE_RE matches zero sites, and every
    // assertion below becomes vacuously true.
    expect(sites.length, 'the scan found no coin writes — the pattern has drifted')
      .toBeGreaterThan(8);
  });

  it('LOGS OR EXEMPTS every single one', () => {
    const unaccounted = [];
    for (const s of sites) {
      if (EXEMPT[s.file]) continue;
      if (!/from '\.{1,2}\/[^']*coinLog'/.test(s.src)) unaccounted.push(s.file);
    }
    expect(unaccounted,
      `these files move coins and never log it:\n  ${unaccounted.join('\n  ')}\n`
      + 'Add a logCoins() call, or add the file to EXEMPT in this test with the reason.')
      .toEqual([]);
  });

  it('pins the exempt COUNT, so a second write cannot hide behind the first', () => {
    for (const [file, { count, why }] of Object.entries(EXEMPT)) {
      const found = sites.find(s => s.file === file);
      expect(found, `${file} is exempt but no longer writes coins — remove it`).toBeTruthy();
      expect(found.count,
        `${file} now has ${found?.count} coin writes, not ${count}. The exemption said:\n  ${why}\n`
        + 'Does the new one still fall under that reason? If not, it needs a log.')
        .toBe(count);
    }
  });

  it('makes every exemption give a reason worth reading', () => {
    for (const [file, { why }] of Object.entries(EXEMPT)) {
      expect(why.length, `${file}'s exemption is a shrug, not a reason`).toBeGreaterThan(80);
    }
  });
});

const CONSTS = await import('../../utils/economy/coinLog');
const { COIN_SOURCES } = CONSTS;

describe('every logged source is one the tracker knows', () => {
  // The source names actually passed to logCoins. Scanned from inside the
  // CALL rather than by looking for `source:` anywhere — plenty of unrelated
  // objects in this app have a `source` field, and picking those up would make
  // the check fail for reasons that have nothing to do with coins.
  const used = new Set();
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/logCoins\(\{/g)) {
      const call = src.slice(m.index, m.index + 400);
      // Either a literal, or a constant re-exported from coinLog — the audit's
      // own source is passed as AUDIT_SOURCE, and a scanner that only read
      // literals declared it unused and failed for the wrong reason.
      // A TERNARY OF TWO LITERALS COUNTS AS BOTH. The slots jackpot logs
      // `source: tier === 'jackpot' ? 'jackpot' : 'jackpotTier'`, because the
      // grand tier is off the daily gambling ledger and the other three are on
      // it — one source covering both would flag every grand winner as a
      // discrepancy. A scanner that only read a leading literal saw neither
      // and declared a live source unused, which is a failure for the wrong
      // reason: the same shape as the AUDIT_SOURCE case just below.
      const tern = call.match(/source:\s*[^,\n]*\?\s*'([a-zA-Z]+)'\s*:\s*'([a-zA-Z]+)'/);
      if (tern) { used.add(tern[1]); used.add(tern[2]); continue; }
      const lit = call.match(/source:\s*'([a-zA-Z]+)'/);
      if (lit) { used.add(lit[1]); continue; }
      const ident = call.match(/source:\s*([A-Z][A-Z_0-9]*)/);
      if (ident && typeof CONSTS[ident[1]] === 'string') used.add(CONSTS[ident[1]]);
    }
  }

  it('found the call sites', () => {
    expect(used.size).toBeGreaterThan(8);
  });

  it('has a label and a flow for each, so nothing lands in "unknown"', () => {
    // An unrecognised source still renders — deliberately, so it looks
    // conspicuous rather than vanishing — but it should never happen because
    // we forgot to describe one.
    const undescribed = [...used].filter(s => !COIN_SOURCES[s]);
    expect(undescribed, `logged but not described in COIN_SOURCES: ${undescribed.join(', ')}`)
      .toEqual([]);
  });

  it('classifies each as a faucet, a sink, a wager or a transfer', () => {
    // The classification is what keeps the money view honest: a transfer
    // counted as a faucet would show trading as inflation.
    for (const [id, meta] of Object.entries(COIN_SOURCES)) {
      expect(['faucet', 'sink', 'wager', 'transfer'], `${id} has flow "${meta.flow}"`)
        .toContain(meta.flow);
      expect(meta.label.length, `${id} has no label`).toBeGreaterThan(2);
    }
  });

  it('describes nothing it never uses, so the list stays honest', () => {
    // A source described but never logged is a row that can never appear —
    // which reads on screen as "we track that" when nothing does.
    const unused = Object.keys(COIN_SOURCES).filter(s => !used.has(s));
    expect(unused, `described but never logged: ${unused.join(', ')}`).toEqual([]);
  });
});
