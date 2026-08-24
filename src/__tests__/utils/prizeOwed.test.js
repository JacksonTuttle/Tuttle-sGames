/**
 * prizeOwed.test.js — the number on the screen is the number in the till.
 *
 * ── WHY THIS FILE EXISTS ────────────────────────────────────────────────────
 *
 * A finished tournament's payout was computed TWICE, by two functions in two
 * files, and they had already drifted:
 *
 *   prizeForPlayer  (golfTournament.js)      — what settleTournamentPrizes
 *                                              actually credits. `if (winner)
 *                                              … else if (runnerUp) …`
 *   prizeOwed       (golfTournamentStore.js) — what the hub PRINTS under
 *                                              "Prizes are paid into your
 *                                              balance". Added both.
 *
 * `prizeForPlayer` was covered by about twenty assertions. `prizeOwed` had
 * NONE — grep it in this directory before this file and there was nothing. The
 * displayed number was the untested one, which is the wrong way round: a
 * player who reads 300,000 and receives 250,000 cannot tell which is the bug,
 * and a placement pays exactly once behind a watermark, so it can never be
 * topped up afterwards.
 *
 * prizeOwed now builds the rows and the labels and asks prizeForPlayer for
 * every amount. These are the tests that keep it that way, and they come in two
 * kinds because ONE KIND IS NOT ENOUGH HERE — a sabotage run proved it:
 *
 *   - Six behavioural tests, ending in a row-for-row walk of every shape a
 *     tournament can finish in, asserting the screen quotes the till.
 *   - One STRUCTURAL test, because all six of those pass with the arithmetic
 *     put back. The two implementations differ only in `else if` versus adding
 *     both, which is observable only if one uid is at once winner AND
 *     runner-up, and resultFor cannot produce that. The last test is the one
 *     that actually fails when the second implementation returns.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { prizeOwed } from '../../utils/golf/golfTournamentStore';
import {
  prizeForPlayer, resultFor, PRIZES, CUT_PRIZE,
} from '../../utils/golf/golfTournament';

const card = (uid, strokes, at = 0) => ({
  uid, name: uid, totalStrokes: strokes, totalPar: 54,
  scoreToPar: strokes - 54, attempts: 1, postedAt: at,
});

/** A whole tournament, five deep so Round 1 actually cuts. */
const played = () => resultFor({
  r1: [card('a', 50), card('b', 52), card('c', 54), card('d', 70), card('e', 72)],
  r2: [card('a', 51), card('b', 53), card('c', 55)],
  final: [card('a', 49), card('b', 50)],
});

describe('what the hub prints', () => {
  it('QUOTES THE CHAMPION THE STACKED PRIZE, once', () => {
    // The champion both won it and made the cut, and the prizes stack — so
    // this is the number with the most room to disagree.
    const rows = prizeOwed(played());
    const champ = rows.find(r => r.uid === 'a');
    expect(champ.coins).toBe(PRIZES[1] + CUT_PRIZE);
    expect(champ.why).toEqual(['won it', 'made the cut']);
    expect(rows.filter(r => r.uid === 'a'), 'the champion is on the list twice')
      .toHaveLength(1);
  });

  it('quotes the runner-up theirs, and the rest of the cut theirs', () => {
    const rows = prizeOwed(played());
    expect(rows.find(r => r.uid === 'b').coins).toBe(PRIZES[2] + CUT_PRIZE);
    expect(rows.find(r => r.uid === 'c').coins).toBe(CUT_PRIZE);
  });

  it('LEAVES OFF EVERYBODY WHO IS OWED NOTHING', () => {
    // 'd' and 'e' were cut. A zero row on a payout list reads as a prize.
    const rows = prizeOwed(played()).map(r => r.uid);
    expect(rows).not.toContain('d');
    expect(rows).not.toContain('e');
  });

  it('puts the champion at the top', () => {
    expect(prizeOwed(played())[0].uid).toBe('a');
  });

  it('pays the cut when the championship went unplayed', () => {
    // No final, no champion — and the cut prizes still stand, which is the
    // case the hub's "Nobody played the last championship" card is about.
    const r = resultFor({
      r1: [card('a', 50), card('b', 52), card('c', 54), card('d', 70), card('e', 72)],
      r2: [], final: [],
    });
    const rows = prizeOwed(r);
    expect(rows.map(x => x.uid).sort()).toEqual(['a', 'b', 'c']);
    for (const row of rows) expect(row.coins).toBe(CUT_PRIZE);
  });

  it('has nothing to say about a tournament nobody entered', () => {
    expect(prizeOwed(resultFor({ r1: [], r2: [], final: [] }))).toEqual([]);
    expect(prizeOwed(null)).toEqual([]);
    expect(prizeOwed(undefined)).toEqual([]);
  });

  // ── THE ONE THAT MATTERS ──────────────────────────────────────────────────
  it('QUOTES EXACTLY WHAT THE TILL PAYS, on every row of every shape', () => {
    // Not a re-derivation of the prize table — a comparison of the two
    // functions that used to disagree. Over every ending a tournament has:
    // one with a champion, one nobody finished, one nobody entered, and one
    // with a solo qualifier who wins it alone.
    const shapes = [
      played(),
      resultFor({
        r1: [card('a', 50), card('b', 52), card('c', 54), card('d', 70), card('e', 72)],
        r2: [], final: [],
      }),
      resultFor({ r1: [], r2: [], final: [] }),
      resultFor({ r1: [card('a', 50)], r2: [card('a', 51)], final: [card('a', 49)] }),
      resultFor({
        r1: [card('a', 50), card('b', 50, 1), card('c', 50, 2), card('d', 60), card('e', 61)],
        r2: [card('a', 51), card('b', 52)],
        final: [card('b', 48), card('a', 49)],
      }),
    ];
    for (const [i, result] of shapes.entries()) {
      for (const row of prizeOwed(result)) {
        expect(row.coins, `shape ${i}: the hub quotes ${row.name} ${row.coins}, `
          + `the till pays ${prizeForPlayer(row.uid, result)}`)
          .toBe(prizeForPlayer(row.uid, result));
      }
      // And nobody the till WOULD pay is missing from the list.
      const listed = new Set(prizeOwed(result).map(r => r.uid));
      const everyone = new Set([
        result.winner?.uid, result.runnerUp?.uid,
        ...(result.cutMade || []).map(p => p.uid),
      ].filter(Boolean));
      for (const uid of everyone) {
        if (prizeForPlayer(uid, result) > 0) {
          expect(listed.has(uid), `shape ${i}: ${uid} is owed and is not on the list`)
            .toBe(true);
        }
      }
    }
  });

  // ── AND WHY THE COMPARISON ABOVE IS NOT ENOUGH ──────────────────────────
  //
  // Worth saying plainly, because a sabotage run found it: put the arithmetic
  // BACK into prizeOwed and every test above still passes. The two
  // implementations differed only in `else if` versus adding both, and that is
  // observable only if one uid is simultaneously the winner AND the runner-up
  // — a state resultFor cannot produce, since it reads them off two positions
  // of one standings table.
  //
  // So the drift was never a live miscount. It was two implementations of one
  // payout rule, one of them untested, with the screen quoting one and the
  // till paying the other — a bug waiting for the day somebody adds a third
  // place or changes how the prizes stack. Behaviour cannot catch that today.
  // Structure can, and this is the honest way to check it.
  it('DOES NOT DO THE ARITHMETIC ITSELF', () => {
    const src = fs.readFileSync('src/utils/golf/golfTournamentStore.js', 'utf8');

    // Asked of the IMPORT LIST rather than of any prose, and both halves of
    // that matter. Grepping prizeOwed's body for `CUT_PRIZE` failed on the
    // comment explaining why CUT_PRIZE is gone; widening to the file header
    // then failed on the comment above the import saying the same thing. Prose
    // about a name contains the name. So this reads the braces of the one
    // import statement and nothing else — the only place the name can appear
    // and actually DO anything. If the arithmetic ever comes back, the table
    // has to come back through here with it.
    const specifiers = src
      .slice(src.indexOf('import {', src.indexOf("from './dailyGolf'")))
      .match(/import \{([^}]*)\} from '\.\/golfTournament'/);
    expect(specifiers, "the import from './golfTournament' has moved — this "
      + 'test is no longer reading what it thinks it is').toBeTruthy();
    expect(specifiers[1], 'golfTournamentStore imports the prize table again — '
      + 'the only reason to want it here is to add prizes up a second time, '
      + 'which is exactly the drift this file was written to end')
      .not.toMatch(/\bPRIZES\b|\bCUT_PRIZE\b/);
    expect(specifiers[1], 'and it stopped importing the till').toMatch(/\bprizeForPlayer\b/);

    const from = src.indexOf('export function prizeOwed');
    const body = src.slice(from, src.indexOf('\n}', from));
    expect(body, 'prizeOwed stopped asking the till what a player is owed')
      .toContain('prizeForPlayer(row.uid, result)');
  });
});
