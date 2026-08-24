/**
 * scoreText.test.js — the golf vocabulary, and a scan that keeps it singular.
 *
 * ── WHY THE SCAN IS THE POINT ───────────────────────────────────────────────
 *
 * scoreLabel used to live in dailyGolf/utils/scoring.js with eight assertions
 * against it and NO IMPORTERS. Both games rendered the end-of-hole popup from
 * their own hand-written copy of the same ternary. So the test was green, the
 * function was correct, and it was decoration: changing it would have changed
 * nothing on any screen, and breaking a game's copy would have failed nothing.
 *
 * The same had happened to the to-par string in TEN places and to the
 * under/even/over class in SEVEN. None of that is catchable by testing the
 * function harder — the function was never the problem. What catches it is
 * asking whether anything still writes the rule out by hand.
 *
 * And a grep by eye does not catch it either. Consolidating these, the first
 * pass found thirteen sites by searching for the literal text; the scan below
 * then found six MORE, written with different variable names and different
 * spacing so they read differently while doing the same thing. That is the
 * argument for this being a test rather than a one-off tidy-up.
 *
 * So the last tests here grep the source. They are what fails when a twentieth
 * copy appears, which is the only way this comes back.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { toParText, scoreToneClass, scoreLabel } from '../../utils/golf/scoreText';

describe('toParText', () => {
  it('writes level par as E, never as 0', () => {
    // The one output no scoreboard should ever show.
    expect(toParText(0)).toBe('E');
  });

  it('signs both directions', () => {
    expect(toParText(3)).toBe('+3');
    expect(toParText(-2)).toBe('-2');
  });

  it('spells level par out when a card asks it to, and abbreviates by default', () => {
    // The two end-of-round cards say "Even"; every board says "E". One rule,
    // one deliberate exception — see the note on toParText.
    expect(toParText(0, 'Even')).toBe('Even');
    expect(toParText(0)).toBe('E');
    // And the exception applies to level par ONLY. A card that showed "+3" as
    // "Even" would be a very confusing scorecard.
    expect(toParText(3, 'Even')).toBe('+3');
  });

  it('returns a string for a value straight out of Firestore', () => {
    // Several call sites pass e.scoreToPar unchecked. A missing field must not
    // render as "NaN" next to somebody's name.
    expect(toParText(undefined)).toBe('E');
    expect(toParText(null)).toBe('E');
    expect(typeof toParText(-4)).toBe('string');
  });
});

describe('scoreToneClass', () => {
  it('names the three tones by the sign', () => {
    expect(scoreToneClass(-1)).toBe('under');
    expect(scoreToneClass(0)).toBe('even');
    expect(scoreToneClass(1)).toBe('over');
  });

  it('does not call a missing score "over"', () => {
    // It reads as a bad round rather than as no round — and undefined < 0 is
    // false, which is exactly how it would have gone wrong.
    expect(scoreToneClass(undefined)).toBe('even');
  });
});

describe('scoreLabel', () => {
  it('matches the tour vocabulary', () => {
    expect(scoreLabel(-4)).toBe('Condor');
    expect(scoreLabel(-3)).toBe('Albatross');
    expect(scoreLabel(-2)).toBe('Eagle');
    expect(scoreLabel(-1)).toBe('Birdie');
    expect(scoreLabel(0)).toBe('Par');
    expect(scoreLabel(1)).toBe('Bogey');
    expect(scoreLabel(2)).toBe('Double Bogey');
    expect(scoreLabel(5)).toBe('+5');
  });

  it('keeps calling anything past a Condor a Condor', () => {
    expect(scoreLabel(-9)).toBe('Condor');
  });
});

// ── THE ONE THAT WOULD HAVE CAUGHT IT ────────────────────────────────────────

function sourceFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) { if (entry.name !== '__tests__') sourceFiles(p, out); }
    else if (/\.(js|jsx)$/.test(entry.name)) out.push(p);
  }
  return out;
}

/**
 * The hand-written shapes each rule had been copied as. Matched loosely on
 * whitespace, because the copies were formatted to line up inside JSX and no
 * two of them were spaced the same.
 */
const COPIES = [
  {
    rule: 'toParText',
    // `=== 0 ? 'E'` — the level-par branch, which nothing else in the app says.
    re: /===\s*0\s*\?\s*'E'/,
  },
  {
    rule: 'scoreToneClass',
    re: /\?\s*'under'\s*:[^;]*'even'\s*:\s*'over'/,
  },
  {
    rule: 'scoreLabel',
    re: /\?\s*'Condor'\s*:/,
  },
];

describe('nothing writes the vocabulary out by hand', () => {
  const files = sourceFiles('src').filter(f => !f.endsWith('utils/golf/scoreText.js'));

  it('read the source at all — a scan of nothing passes everything', () => {
    expect(files.length).toBeGreaterThan(100);
  });

  for (const { rule, re } of COPIES) {
    it(`${rule} has exactly one definition, and it is the one that is imported`, () => {
      const copies = files.filter(f => re.test(fs.readFileSync(f, 'utf8')));
      expect(copies,
        `these files write the ${rule} rule out by hand instead of importing it:\n  `
        + `${copies.join('\n  ')}\n`
        + 'A copied display rule does not fail, it drifts — and a test of the '
        + 'shared version proves nothing about the copy. Import it from '
        + 'src/utils/golf/scoreText.js.')
        .toEqual([]);
    });
  }

  it('and the shared version is genuinely imported somewhere', () => {
    // The other way this goes quiet: the copies are gone because the FEATURE is
    // gone, and scoreText.js becomes three tested functions nothing renders —
    // which is exactly the state this whole file was written to end.
    const importers = files.filter(f =>
      /from '[^']*golf\/scoreText'/.test(fs.readFileSync(f, 'utf8')));
    expect(importers.length,
      'nothing imports scoreText — it is back to being tested and unused')
      .toBeGreaterThanOrEqual(4);
  });
});
