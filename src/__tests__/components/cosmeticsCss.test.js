/**
 * cosmeticsCss.test.js — every screen that paints a frame or a banner loads
 * the stylesheet that draws them.
 *
 * ── THE FAILURE THIS EXISTS FOR ─────────────────────────────────────────────
 *
 * The 60 cosmetic rules used to live in index.css, which every phone downloads
 * to look at the home screen — 12.9kB of it, for rules that only matter once
 * somebody on screen is actually wearing one, and the home screen wears none.
 * Moving them out took the first load from 238.3kB to 236.1kB.
 *
 * What that bought in bundle it risks in correctness: a sixth place rendering
 * `pa-frame_gold` without importing cosmetics.css gets a plain grey ring and
 * NOTHING FAILS. No error, no warning, no test — just somebody's four-million
 * coin frame quietly not being there. jsdom computes no styles, browser-check
 * only asks whether anything overflows, and phone-diff only looks at the
 * screens it is given.
 *
 * So this is a rule about imports rather than about pixels, which is the only
 * kind of check that can see it.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

/** Every source file under src/, excluding the tests themselves. */
function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) {
      if (name !== '__tests__') walk(p, out);
    } else if (/\.(jsx?|tsx?)$/.test(name)) {
      out.push(p);
    }
  }
  return out;
}

const FILES = walk('src');
/** `pa-frame_x` / `pb-banner_x`, and the template form the leaderboards use. */
const PAINTS = /\bpb-banner\b|\bpa-frame\b|pb-\$\{|pa-\$\{/;

describe('the cosmetics stylesheet', () => {
  it('IS IMPORTED BY EVERY FILE THAT PAINTS A FRAME OR A BANNER', () => {
    /**
     * Sabotage: drop the import from PlayerAvatar.jsx and this names it. That
     * is the whole point — the sabotage is invisible to every other test in
     * the repo, because an unstyled ring renders perfectly happily.
     */
    const offenders = [];
    for (const f of FILES) {
      const src = fs.readFileSync(f, 'utf8');
      if (!PAINTS.test(src)) continue;
      if (!src.includes('cosmetics.css')) offenders.push(f);
    }
    expect(offenders, 'these render a cosmetic class without importing '
      + 'components/cosmetics.css, so the frame or banner will not be drawn')
      .toEqual([]);
  });

  it('AND IS NOT BACK IN index.css, which is what the move was for', () => {
    /**
     * index.css is the stylesheet every phone downloads for the home screen.
     * One rule creeping back is 200 bytes; sixty is where this started.
     *
     * NOT LINE-ANCHORED any more. `/^\.pa-frame_/m` passed an indented rule
     * and passed `.profile-row .pa-frame_gold { … }`, which are two of the
     * three shapes a rule actually creeps back in. Comments are stripped
     * instead, because the only mentions left in index.css are prose.
     */
    const index = fs.readFileSync('src/index.css', 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '');
    expect(index, 'a cosmetic rule is back in the entry stylesheet')
      .not.toMatch(/\.(?:pa-frame_|pb-banner_)/);
  });

  it('AND THE REDUCED-MOTION OVERRIDES CAME WITH IT, or they lost', () => {
    /**
     * ── A REGRESSION THE MOVE CAUSED AND NOTHING REPORTED ─────────────────
     *
     * Three `@media (prefers-reduced-motion: reduce)` blocks turning off the
     * eclipse, ouroboros, voidfire, Dark Matter and Eternal animations were
     * left behind in index.css when their rules moved out.
     *
     * A media query adds NO SPECIFICITY, so `.pa-frame_eternal { animation:
     * none }` and `.pa-frame_eternal { animation: et-spin … }` are a tie, and
     * a tie is broken by which stylesheet the browser read last. index.css is
     * the entry; cosmetics.css arrives with a lazy component, so it is always
     * later. The animation won. Every frame and banner carried on spinning for
     * somebody who had asked their operating system to stop moving things.
     *
     * The existing check in godSet.test.js — "the file matches
     * prefers-reduced-motion somewhere before pa-frame_eternal" — passed
     * throughout, because the orphaned block in index.css satisfied it while
     * having no effect. This asks the question that decides the outcome: is
     * the override in the SAME file, AFTER the rule it is overriding.
     *
     * Sabotage: move any one of these blocks back to index.css and this fails.
     */
    const css = fs.readFileSync('src/components/cosmetics.css', 'utf8');
    const reduced = css.indexOf('prefers-reduced-motion');
    expect(reduced, 'cosmetics.css has no reduced-motion block at all, so '
      + 'every animated cosmetic ignores the setting').toBeGreaterThan(-1);
    // Everything the reduced-motion blocks in this file name must have its
    // animation declared in this same file, earlier.
    const block = css.slice(reduced);
    const quieted = [...block.matchAll(/\.(pa-frame_|pb-banner_)([a-z0-9]+)/g)]
      .map(m => `.${m[1]}${m[2]}`);
    expect(quieted.length, 'the reduced-motion block names nothing')
      .toBeGreaterThan(3);
    for (const sel of new Set(quieted)) {
      // The rule may be written on the element or on a pseudo-element, and
      // either is the thing the override has to beat: `.pb-banner_voidfire`
      // is only ever drawn as `.pb-banner_voidfire::before`.
      const m = css.match(new RegExp(`\\${sel}(?![\\w-])(::[a-z]+)?\\s*[,{]`));
      const declared = m ? m.index : -1;
      expect(declared, `${sel} is switched off here but drawn somewhere else, `
        + 'so the override is in a different file from the rule and loses')
        .toBeGreaterThan(-1);
      expect(declared, `${sel}'s reduced-motion override comes BEFORE the rule `
        + 'it is overriding, so the animation wins the tie')
        .toBeLessThan(reduced);
    }
  });

  it('carries the keyframes its own rules use', () => {
    /**
     * They moved with the rules rather than being left behind, because a rule
     * that names an animation nobody declared is a frame that renders static
     * — which looks like a cheap frame rather than a broken one, and is the
     * sort of thing nobody reports.
     */
    const css = fs.readFileSync('src/components/cosmetics.css', 'utf8');
    // `none` is not an animation. The reduced-motion block at the foot of the
    // file is nothing but `animation: none`, and without this exclusion this
    // case went looking for `@keyframes none`.
    const used = [...css.matchAll(/animation:\s*([a-zA-Z0-9-]+)/g)]
      .map(m => m[1]).filter(n => n !== 'none');
    expect(used.length, 'no animated cosmetics at all any more').toBeGreaterThan(0);
    for (const name of [...new Set(used)]) {
      expect(css, `@keyframes ${name} is not in cosmetics.css`)
        .toMatch(new RegExp(`@keyframes\\s+${name}\\b`));
    }
  });

  it('and every shop frame and banner has a rule to draw it', () => {
    /**
     * The other direction: an item somebody can BUY with nothing to paint it.
     * At these prices — the dearest frame is 3,000,000 coins — a cosmetic that
     * renders as nothing is the worst possible purchase in the game.
     */
    const css = fs.readFileSync('src/components/cosmetics.css', 'utf8');
    const shop = fs.readFileSync('src/utils/economy/shop.js', 'utf8');
    const ids = [...shop.matchAll(/id: '((?:frame|banner)_[a-z0-9]+)'/g)].map(m => m[1]);
    // The count is a floor, not the number: it only has to be high enough
    // that an `ids` regex which quietly stopped matching would be caught
    // rather than making the real check below vacuous on an empty list.
    expect(ids.length, 'no frames or banners found in the shop at all')
      .toBeGreaterThan(10);
    /**
     * THE FULL SELECTOR, NOT THE SUFFIX. This read `_${id.split('_')[1]}`,
     * which matches on the bare word after the underscore — so deleting
     * `.pa-frame_obsidian` outright left this green, because
     * `.pb-banner_obsidian` still contained "_obsidian". Every deep-end pair
     * shares a suffix by design (obsidian, solaris, abyss, quasar, zenith,
     * infinity), as do frame_eclipse and banner_eclipse, so the half that was
     * deleted was always covered by its twin. "Satisfied by the row below it",
     * again.
     */
    const undrawn = ids.filter((id) => {
      const sel = id.startsWith('frame_') ? `.pa-${id}` : `.pb-${id}`;
      return !new RegExp(sel.replace('.', '\\.') + '(?![\\w-])').test(css);
    });
    expect(undrawn, 'these are on sale with no rule to draw them').toEqual([]);
  });
});
