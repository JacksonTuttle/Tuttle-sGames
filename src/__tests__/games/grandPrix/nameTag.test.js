/**
 * nameTag.test.js — the label over a rival's car says who they are.
 *
 * ── THE ASK, AND THE BUG UNDERNEATH IT ──────────────────────────────────────
 *
 * "For the racing, when it is displaying a humans name above the car, can it
 * just be the first name and last name initial?"
 *
 * It turned out to be half broken already. The tag drew the raw display name
 * hard-cut at twelve characters, so the owner's own name reached the track as
 * "Jackson Tutt" — a truncation that reads as a typo rather than as an
 * abbreviation, on the one label whose entire job is telling you who that is.
 *
 * Nothing could see it. The tag is a canvas texture on a three.js sprite inside
 * an @react-three/fiber <Canvas>, which does not render in jsdom, so the only
 * witness was a real browser driven into a real multiplayer race. That is why
 * the label logic is a plain module now.
 */
import { describe, it, expect } from 'vitest';
import {
  tagText, fitFontSize, MAX_TEXT_PX, MAX_FONT_PX, MIN_FONT_PX,
} from '../../../pages/games/grandPrix/utils/nameTag';

describe('what the tag says', () => {
  it('is the first name and the last initial', () => {
    expect(tagText('Jackson Tuttle')).toBe('Jackson T.');
    expect(tagText('Lilly Tuttle')).toBe('Lilly T.');
  });

  it('does not truncate mid-word the way the old label did', () => {
    // The exact reported shape. "Jackson Tutt" is twelve characters of
    // "Jackson Tuttle" and was what the track actually showed.
    expect(tagText('Jackson Tuttle')).not.toBe('Jackson Tutt');
  });

  it('leaves a one-word name alone', () => {
    expect(tagText('Lilly')).toBe('Lilly');
  });

  it('takes the initial from the LAST name, not the second word', () => {
    // Otherwise "Mary Jo Wilson" is tagged "Mary J." and sits next to a
    // "Mary Jones" tagged the same.
    expect(tagText('Mary Jo Wilson')).toBe('Mary W.');
  });

  it('never renders as blank or undefined', () => {
    // A player document with no display name is not a reason to float an empty
    // pill over a car — it still has to say something.
    for (const bad of [undefined, null, '', '   ']) {
      expect(tagText(bad), `"${bad}" produced an empty tag`).toBeTruthy();
    }
  });
});

describe('how big the tag draws it', () => {
  /** A stand-in for canvas metrics: every glyph is 0.55 of the font size. */
  const measure = (px, text) => text.length * px * 0.55;

  it('uses the full size when the name fits', () => {
    expect(fitFontSize(measure, 'Al B.')).toBe(MAX_FONT_PX);
  });

  it('shrinks a long name instead of cutting it', () => {
    /**
     * The whole point. A fixed size plus a character cut is what produced
     * "Jackson Tutt", and a shorter cut only moves the same failure onto a
     * different name — "Bartholomew W." is as legitimate as "Al B.".
     */
    const long = tagText('Bartholomew Wainwright-Featherstone');
    const size = fitFontSize(measure, long);
    expect(size).toBeLessThan(MAX_FONT_PX);
    expect(measure(size, long), 'the name still overflows the pill')
      .toBeLessThanOrEqual(MAX_TEXT_PX);
  });

  it('stops shrinking before the name becomes unreadable', () => {
    // Past a point a smaller tag is worse than a clipped one — it is a grey
    // smudge over a car at racing distance either way, and the loop has to
    // terminate.
    const absurd = 'W'.repeat(200);
    expect(fitFontSize(measure, absurd)).toBe(MIN_FONT_PX);
  });

  it('fits every name the family actually races under', () => {
    for (const n of ['Jackson Tuttle', 'Lilly Tuttle', 'Alice', 'Mary Jo Wilson']) {
      const t = tagText(n);
      expect(measure(fitFontSize(measure, t), t), `${n} overflows its tag`)
        .toBeLessThanOrEqual(MAX_TEXT_PX);
    }
  });
});
