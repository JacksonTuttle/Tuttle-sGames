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
 *
 * ── THE TWO SHAPES THAT WERE ADDED AFTER THEY WERE MISSED ───────────────────
 *
 * The pattern began as `increment(`, `Math.max(` and `current` alone — the
 * three shapes every coin write happened to use at the time. Two got past it:
 *
 * `coins: s.coins` — the Blackjack payout, once it was lifted out of its
 * transaction into settle.js and started writing a figure it had already
 * worked out. Hence the `.coins` and `…Coins` alternatives.
 *
 * `{ coins }` — the OBJECT SHORTHAND, which is the same write with the field
 * name left implicit. adjustUserCoins in coins.js used it to move any player's
 * balance with no log at all, and this scanner could not see the write, so the
 * one test whose job is to catch an unaccounted-for faucet did not know the
 * function existed. It is deleted now; the shape is matched here so the next
 * one is not invisible.
 *
 * Two things narrow the shorthand, and both were needed to stop it crying
 * wolf. It is only counted INSIDE a Firestore write call — on its own
 * `{ coins }` is how every component destructures its props and how a dozen
 * `<Screen coins={coins}>` attributes read. And `coins` has to be in KEY
 * position, straight after the brace or a comma: setAuditBaseline writes
 * `{ auditBase: coins }`, which reads the balance to record a baseline and
 * moves nothing, and a looser pattern flagged it on the first run.
 */
const WRITE_RE = /coins:\s*(increment\(|Math\.max\(|current\b|[A-Za-z_$][\w$]*\.coins\b|[A-Za-z_$][\w$]*Coins\b)/g;
const SHORTHAND_RE = /(?:setDoc|updateDoc|\.set)\(\s*[^;]{0,160}?\{(?:[^{}]*,)?\s*coins\s*[,}]/g;

/**
 * ── WHY THIS IS PER-FUNCTION AND NOT PER-FILE ───────────────────────────────
 *
 * It used to ask: does the FILE containing this write import coinLog anywhere?
 * That is far too easy to satisfy. src/utils/economy/coins.js holds six coin
 * writes and one logging admin grant, and that single import cleared all six.
 *
 * Two real bugs were living in exactly that gap when this was tightened:
 *
 *   adjustUserCoins   moved any balance with no log, invisible twice over —
 *                     wrong shape for the scanner AND in a file that passed.
 *   denyCustomTag     refunded CUSTOM_TAG_PRICE and logged nothing, while the
 *                     refund's logCoins call sat in approveCustomTag next door,
 *                     which moves no coins at all. Every approval invented a
 *                     50,000 refund and every denial hid a real one.
 *
 * Neither is catchable by a file-level question. Both are obvious the moment
 * you ask it of the FUNCTION doing the writing, which is what this now does:
 * find the write, walk back to the declaration containing it, and require a
 * logCoins call inside that same body.
 *
 * Attribution is by top-level declaration, so a write inside a nested handler
 * belongs to the component or function it sits in. That is the right grain: a
 * component that moves coins has to say so somewhere in itself.
 */
const DECL_RE = /^(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)|^(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?[({]/gm;

/**
 * Functions that move coins and deliberately do NOT log, each with the reason.
 * Keyed by `file::function` — a name here is a decision somebody wrote down,
 * and it covers that function only, so a second unlogged write elsewhere in
 * the same file cannot shelter behind it.
 */
const EXEMPT = {
  'src/pages/games/blackjack/utils/settle.js::settleBustedHand': {
    why: 'Pays part of a Blackjack round early. The round is logged once, '
       + "whole, from the player's own client when the payout phase arrives — "
       + 'logging the bust half here as well would record the same coins twice. '
       + 'It moved out of BlackjackTable.jsx to sit beside settleRoundPayouts, '
       + 'which adds this deduction back: the two halves being in different '
       + 'files is part of why they were easy to get wrong together.',
  },
  'src/pages/games/blackjack/utils/settle.js::settleRoundPayouts': {
    why: 'The other half of the same round, and the half that CANNOT log: it '
       + 'settles EVERY seat and is run by whichever client reaches the payout '
       + "phase first, so a log here would carry another player's uid and the "
       + 'rules would refuse it. It moved out of BlackjackTable.jsx when the '
       + 'payout stopped being part of the phase-change transaction — one '
       + 'refused write there stopped the whole table, forever.',
  },
  'src/utils/economy/gamblingLedger.js::settleGamblingRound': {
    why: 'The shared settlement for Craps, Roulette and Slots. Each game logs at '
       + 'its own call site instead, because only the game knows what was staked '
       + 'and what the dice or the reels actually did — logging here would record '
       + 'every table round as a bare net with no stake and no detail.',
  },
};

/** The top-level declaration a character offset falls inside. */
function ownerOf(src, offset) {
  DECL_RE.lastIndex = 0;
  let owner = null;
  let end = src.length;
  for (const m of src.matchAll(DECL_RE)) {
    if (m.index < offset) owner = { name: m[1] || m[2], start: m.index };
    else { end = m.index; break; }
  }
  return owner
    ? { name: owner.name, body: src.slice(owner.start, end) }
    : { name: '(top level)', body: src };
}

const files = walk('src');
const sites = [];
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  const file = f.replace(/\\/g, '/');
  const offsets = [
    ...[...src.matchAll(WRITE_RE)].map(m => m.index),
    ...[...src.matchAll(SHORTHAND_RE)].map(m => m.index),
  ].sort((a, b) => a - b);
  for (const offset of offsets) {
    const owner = ownerOf(src, offset);
    sites.push({ file, fn: owner.name, key: `${file}::${owner.name}`, body: owner.body });
  }
}

describe('every coin write is accounted for', () => {
  it('found the coin writes at all — a scan matching nothing would pass everything', () => {
    // The way this test would silently stop working: a refactor renames the
    // field or changes the shape, the patterns match zero sites, and every
    // assertion below becomes vacuously true.
    expect(sites.length, 'the scan found no coin writes — the pattern has drifted')
      .toBeGreaterThan(8);
  });

  it('attributed them to real functions, not to one big blob', () => {
    // And the way it would silently stop working NOW: the declaration pattern
    // drifts, every write attributes to '(top level)', and the per-function
    // question collapses back into the per-file one it replaced.
    const named = sites.filter(s => s.fn !== '(top level)');
    expect(named.length / sites.length,
      'most coin writes no longer resolve to a named function — DECL_RE has drifted, '
      + 'and this test has quietly gone back to being per-file')
      .toBeGreaterThan(0.9);
  });

  it('LOGS OR EXEMPTS every single one', () => {
    const unaccounted = [];
    for (const s of sites) {
      if (EXEMPT[s.key]) continue;
      if (!/logCoins\(/.test(s.body)) unaccounted.push(s.key);
    }
    expect([...new Set(unaccounted)],
      `these functions move coins and never log it:\n  ${unaccounted.join('\n  ')}\n`
      + 'Add a logCoins() call inside the function that does the writing — not '
      + 'merely somewhere in the file, and not in the function next to it — or '
      + 'add it to EXEMPT in this test with the reason.')
      .toEqual([]);
  });

  it('keeps every exemption pointing at a function that still writes coins', () => {
    // An exemption for a function that has been renamed or deleted is worse
    // than no exemption: it looks like a considered decision and covers
    // nothing, and the write it used to describe may have moved somewhere that
    // is now silently unlogged.
    for (const [key, { why }] of Object.entries(EXEMPT)) {
      expect(sites.some(s => s.key === key),
        `${key} is exempt but no longer writes coins — has it been renamed? `
        + `Remove the exemption or repoint it. It said:\n  ${why}`)
        .toBe(true);
    }
  });

  it('makes every exemption give a reason worth reading', () => {
    for (const [key, { why }] of Object.entries(EXEMPT)) {
      expect(why.length, `${key}'s exemption is a shrug, not a reason`).toBeGreaterThan(80);
    }
  });
});

/**
 * BOTH MODULES, because the vocabulary is split across them and the scan below
 * resolves a source passed as a CONSTANT by looking it up here.
 *
 * The table and everything that reads the log moved to coinAudit — coinLog is
 * the write path and the home screen downloads it, so it carries only what
 * writing a line needs (see coinAudit.js's header). `AUDIT_SOURCE` stayed
 * behind with the writers, because coins.js passes it when an admin corrects a
 * balance. Reading only one of the two files made `audit` look like a source
 * described and never logged.
 */
const CONSTS = {
  ...(await import('../../utils/economy/coinLog')),
  ...(await import('../../utils/economy/coinAudit')),
};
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

  // Sources written by a Cloud Function with the Admin SDK, not by a logCoins()
  // call anywhere in src/. The scan below only walks src/, so these would look
  // "described but never logged" — they are logged, from functions/, which the
  // browser has no access to. Each names the function that writes it.
  const SERVER_SOURCES = {
    // The grand slots jackpot is drawn and paid by rollSlotsJackpot (see
    // functions/index.js); it writes the coinLog line itself under 'jackpot'.
    // A client 'jackpot' write is exactly the hole the 2026-09-14 sweep closed.
    jackpot: 'functions/index.js::rollSlotsJackpot',
    // The billion-coin easter egg. Server-written for the same reason as the
    // jackpot above — a once-ever bound is only worth something if the browser
    // is not the one holding the count — and for one more: the client logger
    // and the coinLog create rule both cap a line at ten million, which is a
    // hundredth of this. See src/utils/easterEgg.js.
    easterEgg: 'functions/index.js::claimEasterEgg',
  };

  it('names each server-written source with the function that writes it', () => {
    // So a source cannot hide here forever: if functions/ stops writing one,
    // this points at where to look. Read from functions/index.js as text.
    const fns = fs.readFileSync('functions/index.js', 'utf8');
    for (const [source, where] of Object.entries(SERVER_SOURCES)) {
      expect(fns, `${source} is claimed server-written by ${where}, but functions/index.js never writes it`)
        .toContain(`source: '${source}'`);
    }
  });

  it('describes nothing it never uses, so the list stays honest', () => {
    // A source described but never logged is a row that can never appear —
    // which reads on screen as "we track that" when nothing does. Server
    // sources count as used: they are logged, just not from the browser.
    const unused = Object.keys(COIN_SOURCES)
      .filter(s => !used.has(s) && !SERVER_SOURCES[s]);
    expect(unused, `described but never logged: ${unused.join(', ')}`).toEqual([]);
  });
});
