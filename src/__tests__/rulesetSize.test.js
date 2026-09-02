/**
 * rulesetSize.test.js - firestore.rules has to fit inside Firestore's ruleset limit.
 *
 * -- THE FAILURE THIS EXISTS FOR --------------------------------------------
 *
 * A ruleset must be under 256 KiB of UTF-8 ENCODED text. Cross it and the
 * deploy fails with:
 *
 *   Request to https://firebaserules.googleapis.com/v1/projects/...:test
 *   had HTTP Error: 400, Request contains an invalid argument.
 *
 * Which names nothing. Not the limit, not the size, not the file. It happened:
 * the sell-back clause and the split price tables took the file to 262,914
 * bytes, 770 over, and the workflow went red on a step called "Deploy rules"
 * after the whole suite and every emulator rules test had passed. The emulator
 * does not enforce this, so nothing local said a word.
 *
 * -- BYTES, NOT CHARACTERS, AND THAT IS THE WHOLE TRAP -----------------------
 *
 * The file was 257,094 characters at the time - comfortably under. It was the
 * ENCODING that blew it: 2,563 box-drawing '-' characters in the comment
 * dividers, three bytes each where an ASCII '-' is one. Nearly 5 KiB of a hard
 * limit spent on the shape of a comment rule, and `wc -c` was the only tool in
 * the repo that would have shown it.
 *
 * So this measures the encoded size, and it keeps a real margin rather than
 * checking the limit itself: a test that only fails at 262,144 tells you after
 * the deploy has already been refused, and by then whatever is being written is
 * finished and has to be unpicked.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import { Buffer } from 'buffer';

/** Firestore's documented hard limit for one ruleset. */
const LIMIT = 256 * 1024;

/**
 * How much room is deliberately left spare.
 *
 * Not arbitrary: the file crossed the limit by 770 bytes in a single change,
 * and a single new validator with its comment runs to about a kilobyte. Four
 * kilobytes is a few such changes of warning, which is enough to notice and
 * act, and not so much that it fails on work that would have fit.
 */
const MARGIN = 4 * 1024;

const bytes = () => Buffer.byteLength(fs.readFileSync('firestore.rules', 'utf8'), 'utf8');

describe('the ruleset fits', () => {
  it('IS UNDER FIRESTORE\'S 256 KiB LIMIT, MEASURED IN BYTES', () => {
    const n = bytes();
    expect(n, `firestore.rules is ${n} bytes, over Firestore's ${LIMIT}-byte ruleset `
      + 'limit. The deploy will fail with a bare HTTP 400 that names nothing. '
      + 'Cheapest room: non-ASCII characters in comments cost 2-3 bytes each.')
      .toBeLessThan(LIMIT);
  });

  it('KEEPS ROOM FOR THE NEXT CHANGE', () => {
    const n = bytes();
    expect(n, `firestore.rules is ${n} bytes, within ${MARGIN} of the ${LIMIT}-byte `
      + 'limit. It still deploys, but the next validator probably will not. Buy '
      + 'room now, while the thing being written is not also on fire.')
      .toBeLessThan(LIMIT - MARGIN);
  });

  it('SPENDS NO MORE BYTES ON DECORATION THAN IT HAS TO', () => {
    /**
     * The specific mistake, guarded directly. Em dashes and the odd bullet are
     * prose and stay; box-drawing characters are a comment's haircut and cost
     * three bytes each. 2,563 of them was 5 KiB - twice the margin above.
     *
     * Written as a cap rather than zero, because a handful of genuine non-ASCII
     * (an em dash in a sentence) is not worth a fight.
     */
    const src = fs.readFileSync('firestore.rules', 'utf8');
    const drawing = (src.match(/[─-╿]/g) || []).length;
    expect(drawing, `${drawing} box-drawing characters in firestore.rules, at 3 `
      + 'bytes each. Use ASCII "-" in the comment dividers — this file is close '
      + 'enough to a hard byte limit that the difference has already cost a deploy.')
      .toBe(0);
  });
});
