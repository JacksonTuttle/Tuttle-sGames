/**
 * turtleLooks.test.jsx — every look a turtle can wear draws as itself.
 *
 * WHY THIS FILE EXISTS. A player reported that some of the colours in Turtle
 * Tycoon did not work. All six of the RARE colours — the ones that only come
 * out of a chest — rendered as Moss, and all three rare patterns rendered as
 * Plates, because `colorById` looked in SHELL_COLORS only and `patternBody`
 * fell through to plates for any id it did not recognise. Nine of the nine
 * things a chest can give you as a look did nothing at all.
 *
 * NOTHING ABOUT IT READ AS BROKEN, which is why it survived. The chest opened,
 * the wardrobe unlocked the swatch, the swatch painted itself the right colour
 * — it reads RARE_COSMETICS directly, so it was never wrong — the rules
 * allowed the write and the write landed. Only the turtle was unchanged. It is
 * very likely the other half of an earlier report, "it says I got the chest but
 * I got nothing": the chest was real and the reward was invisible.
 *
 * So the test is over the CATALOGUE rather than over a list written here. A
 * tenth cosmetic added to RARE_COSMETICS and never drawn fails this file
 * without anybody remembering to come back to it — which is the only version
 * of this test that would have caught the bug it is named after, since the bug
 * was a list getting longer somewhere else.
 */
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import Turtle from '../../components/Turtle';
import { colorById, SHELL_COLORS, PATTERNS, ALL_COLORS, ALL_PATTERNS } from '../../utils/turtle/turtle';
import { RARE_COSMETICS } from '../../utils/turtle/turtleRewards';

/** Every colour actually painted in the drawing, lowercased. */
const inkOf = (node) => {
  const { container } = render(node);
  const out = new Set();
  for (const el of container.querySelectorAll('*')) {
    for (const attr of ['fill', 'stop-color', 'stroke']) {
      const v = el.getAttribute(attr);
      if (v && v.startsWith('#')) out.add(v.toLowerCase());
    }
  }
  return out;
};

/** The shape of the pattern layer, with the colours stripped out — two
 *  patterns that differ only in tint are still the same pattern. */
const shapeOf = (pattern) => {
  const { container } = render(<Turtle color="moss" pattern={pattern} />);
  const g = container.querySelector('[clip-path]');
  expect(g, `no pattern layer was drawn for ${pattern}`).toBeTruthy();
  return g.innerHTML.replace(/#[0-9a-f]{3,8}/gi, '');
};

describe('the colour catalogue', () => {
  it('KNOWS EVERY COLOUR THAT CAN BE WORN, free or found', () => {
    // The bug in one line: a rare id resolved to the fallback, which is Moss.
    for (const c of ALL_COLORS()) {
      expect(colorById(c.id).id, `${c.id} does not resolve to itself`).toBe(c.id);
    }
  });

  it('COVERS EVERY RARE COLOUR A CHEST CAN GIVE, by the catalogue', () => {
    const rare = RARE_COSMETICS.filter(c => c.kind === 'color');
    expect(rare.length, 'there are no rare colours to check').toBeGreaterThan(0);
    for (const c of rare) {
      expect(colorById(c.id).id, `${c.name} came back as something else`).toBe(c.id);
      expect(colorById(c.id).shell).toBe(c.shell);
    }
  });

  it('still falls back for an id in neither list', () => {
    // The fallback is not the bug and has to stay: an unknown id must draw
    // something rather than crash the screen.
    expect(colorById('not-a-colour').id).toBe(SHELL_COLORS[0].id);
    expect(colorById(undefined).id).toBe(SHELL_COLORS[0].id);
  });
});

describe('what actually reaches the drawing', () => {
  it('PAINTS A RARE SHELL IN ITS OWN COLOUR, not in the default', () => {
    // The end-to-end version, and the one that matters: the model being right
    // is worth nothing if the SVG still comes out green. Checked against the
    // shell colour appearing in the ink at all — the drawing derives lighter
    // and darker shades from it, and pinning those would be pinning the
    // shading rather than the colour.
    for (const c of RARE_COSMETICS.filter(x => x.kind === 'color')) {
      const ink = inkOf(<Turtle color={c.id} pattern="plates" />);
      expect(ink.has(c.shell.toLowerCase()), `${c.name} is not on the turtle`).toBe(true);
      expect(ink.has(SHELL_COLORS[0].shell.toLowerCase()),
        `${c.name} drew the default shell instead`).toBe(false);
    }
  });

  it('draws each free colour as itself too', () => {
    for (const c of SHELL_COLORS) {
      const ink = inkOf(<Turtle color={c.id} pattern="plates" />);
      expect(ink.has(c.shell.toLowerCase()), `${c.name} is not on the turtle`).toBe(true);
    }
  });
});

describe('the pattern catalogue', () => {
  it('DRAWS EVERY PATTERN DIFFERENTLY, free or found', () => {
    // Rare patterns used to fall through to plates, so `shards`, `waves` and
    // `scales` were three names for the same drawing. Comparing every pattern
    // against every other is what makes that impossible to reintroduce for a
    // pattern added later, in either list.
    const all = ALL_PATTERNS();
    expect(all.length).toBe(PATTERNS.length + RARE_COSMETICS.filter(c => c.kind === 'pattern').length);
    const seen = new Map();
    for (const p of all) {
      const shape = shapeOf(p.id);
      expect(shape.length, `${p.id} drew nothing at all`).toBeGreaterThan(20);
      for (const [other, s] of seen) {
        expect(shape, `${p.id} draws exactly the same as ${other}`).not.toBe(s);
      }
      seen.set(p.id, shape);
    }
  });

  it('NEVER SILENTLY FALLS BACK for a pattern in the catalogue', () => {
    // The specific failure: an unrecognised id lands on plates. If any real
    // pattern draws what an invented one draws, it is not being handled.
    const plates = shapeOf('plates');
    const bogus = shapeOf('not-a-pattern');
    expect(bogus, 'the fallback is no longer plates — the check below is moot')
      .toBe(plates);
    for (const p of ALL_PATTERNS()) {
      if (p.id === 'plates') continue;
      expect(shapeOf(p.id), `${p.id} is falling through to plates`).not.toBe(plates);
    }
  });

  it('keeps every pattern inside the shell', () => {
    // The rim clip is what stopped the old plates pattern drawing through the
    // edge and making him look like a beach ball. A new pattern that forgot it
    // would look wrong in a way only a screenshot would show.
    for (const p of ALL_PATTERNS()) {
      const { container } = render(<Turtle color="moss" pattern={p.id} />);
      expect(container.querySelector('[clip-path]'),
        `${p.id} is drawn outside the rim clip`).toBeTruthy();
    }
  });
});
