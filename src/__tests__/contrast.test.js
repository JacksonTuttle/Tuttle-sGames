/**
 * contrast.test.js — text on this app's felt is actually readable.
 *
 * ── WHY IT WAS WORTH MEASURING ──────────────────────────────────────────────
 *
 * Accessibility work here had covered names — every symbol-only button says
 * what it does — and never once covered colour. Measuring it turned up a real
 * failure: --ink-faint was rgba(ink, 0.32), which is 2.43:1 against the felt.
 * WCAG AA asks 4.5:1 for normal text, so the colour used for message
 * timestamps, empty states and the hint lines under settings rows had barely
 * half the contrast it needed. It read fine on a good screen indoors and
 * disappeared on a phone in daylight.
 *
 * --gold-dim was worse where it was used as text: 1.94:1, in the Blackjack
 * seat labels. It is a border colour and now only borders use it.
 *
 * ── WHAT THIS CHECKS, AND WHAT IT DOES NOT ──────────────────────────────────
 *
 * It reads the core palette out of index.css, finds which of those variables
 * are used as `color:` anywhere in the app's CSS, and requires each one to
 * clear AA against the two colours anything is ever written on: --felt and
 * --felt-deep. It derives the list from usage rather than pinning a fixed set,
 * so using a decorative colour as text in future is caught rather than missed.
 *
 * --felt-light is NOT in that list, deliberately: it appears in borders and
 * fills and is never a background for text. Checked before relying on it.
 *
 * The per-game palettes (--tt-*, --tg-*, --fc-*) are not covered yet. They are
 * defined in their own stylesheets against their own backgrounds, and guessing
 * at which pairs actually meet is how a check starts reporting things that are
 * not true. Worth doing properly; not worth faking here.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const AA_NORMAL = 4.5;

/** #rrggbb → [r, g, b]. */
const hexRgb = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

/** What a translucent colour actually looks like once it is on a background. */
const flatten = (fg, alpha, bg) => fg.map((c, i) => c * alpha + bg[i] * (1 - alpha));

/** WCAG relative luminance. */
function luminance(rgb) {
  const s = rgb.map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * s[0] + 0.7152 * s[1] + 0.0722 * s[2];
}

export function contrastRatio(a, b) {
  const [l1, l2] = [luminance(a), luminance(b)];
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/** Every `--name: value` declared on :root in index.css. */
function palette() {
  const css = fs.readFileSync('src/index.css', 'utf8');
  const root = css.slice(css.indexOf(':root'), css.indexOf('}', css.indexOf(':root')));
  const out = {};
  for (const m of root.matchAll(/--([a-z-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

/** A palette value → the [r,g,b] it renders as on `bg`. */
function resolve(value, bg) {
  const hex = /^#[0-9a-f]{6}$/i.exec(value.trim());
  if (hex) return hexRgb(value.trim());
  const rgba = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?\s*\)/i.exec(value);
  if (!rgba) return null;
  const [r, g, b] = [+rgba[1], +rgba[2], +rgba[3]];
  const a = rgba[4] === undefined ? 1 : +rgba[4];
  return flatten([r, g, b], a, bg);
}

function everyStylesheet(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) everyStylesheet(p, out);
    else if (e.name.endsWith('.css')) out.push(p);
  }
  return out;
}

/** Core-palette variables that anything uses as a text colour. */
function usedAsText(core) {
  const used = new Set();
  for (const file of everyStylesheet('src')) {
    const css = fs.readFileSync(file, 'utf8');
    for (const m of css.matchAll(/(?<!-)color:\s*var\(--([a-z-]+)\)/g)) {
      if (core.includes(m[1])) used.add(m[1]);
    }
  }
  return [...used];
}

// The colours anything is ever written ON. --felt-light is not one: it is used
// for borders and fills only, which was checked rather than assumed.
const BACKGROUNDS = ['felt', 'felt-deep'];

// The core light-on-dark inks and golds. Anything here that gets used as text
// has to clear AA against both backgrounds.
const CORE = ['ink', 'ink-dim', 'ink-faint', 'gold', 'gold-bright', 'gold-dim'];

describe('text on the felt clears WCAG AA', () => {
  const vars = palette();
  const text = usedAsText(CORE);

  it('found the palette and the text colours — an empty scan proves nothing', () => {
    expect(vars.felt, 'index.css has no --felt').toBeTruthy();
    expect(text.length, 'no core colour is used as text, which cannot be right')
      .toBeGreaterThan(2);
  });

  it('MEASURES A KNOWN PAIR CORRECTLY, so the arithmetic is not the thing under test', () => {
    // Black on white is 21:1 exactly, by definition. If this drifts, every
    // other number in this file is wrong and the failures would be fiction.
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 2);
    expect(contrastRatio([255, 255, 255], [255, 255, 255])).toBeCloseTo(1, 5);
  });

  it('EVERY COLOUR USED AS TEXT IS READABLE ON EVERY BACKGROUND', () => {
    const failures = [];
    for (const name of text) {
      for (const bgName of BACKGROUNDS) {
        const bg = hexRgb(vars[bgName]);
        const fg = resolve(vars[name], bg);
        expect(fg, `could not read --${name}: ${vars[name]}`).toBeTruthy();
        const ratio = contrastRatio(fg, bg);
        if (ratio < AA_NORMAL) {
          failures.push(
            `--${name} on --${bgName} is ${ratio.toFixed(2)}:1, `
            + `and AA needs ${AA_NORMAL}:1`,
          );
        }
      }
    }
    expect(failures,
      'these text colours are below WCAG AA:\n  ' + failures.join('\n  ')
      + '\n\nRaise the alpha (or pick a brighter base) until each clears 4.5:1. '
      + 'If a colour is not really text, stop using it as one.')
      .toEqual([]);
  });

  it('KEEPS THE TWO QUIET INKS APART, so meeting AA did not flatten them into one', () => {
    // The obvious way to fix --ink-faint was to raise it to just under
    // --ink-dim. That passes the test above and silently destroys the
    // distinction between secondary and tertiary text everywhere in the app.
    const bg = hexRgb(vars.felt);
    const dim = contrastRatio(resolve(vars['ink-dim'], bg), bg);
    const faint = contrastRatio(resolve(vars['ink-faint'], bg), bg);
    expect(dim, 'the dim ink is no brighter than the faint one').toBeGreaterThan(faint);
    expect(dim - faint,
      'the two quiet inks are now so close that there is only one tier')
      .toBeGreaterThan(1);
  });
});
