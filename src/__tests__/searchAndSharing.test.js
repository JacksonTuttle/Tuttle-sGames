/**
 * searchAndSharing.test.js — what the site says about itself before the app runs.
 *
 * ── THE STATE THIS COMES FROM ───────────────────────────────────────────────
 *
 * Searching "TuttlesGames" found the site at number one with a bare title and
 * NO description under it, while unrelated results below it all had snippets.
 * Google was not confused about which site to rank — it had nothing to say
 * about it. There was no meta description, and the body was an empty
 * `<div id="root">`, so anything that does not execute JavaScript saw a blank
 * page.
 *
 * ── WHY A TEST RATHER THAN A ONE-TIME EDIT ──────────────────────────────────
 *
 * Every one of these tags is invisible to the app. Nothing renders differently
 * if they are deleted, no screen breaks, no other test fails, and the symptom
 * shows up weeks later in a search result nobody is watching — or in a link
 * posted to a group chat that comes out as a naked URL. That is exactly the
 * kind of thing that gets tidied away by somebody cleaning up `index.html`.
 *
 * Checked against the SOURCE index.html, which is what Vite copies through with
 * the tags intact.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

const html = fs.readFileSync('index.html', 'utf8');
const manifest = JSON.parse(fs.readFileSync('public/manifest.json', 'utf8'));

/** The content of a <meta> by name or property. */
const meta = (attr, key) => {
  const re = new RegExp(`<meta[^>]*${attr}=["']${key}["'][^>]*content=["']([^"']*)["']`, 'i');
  const alt = new RegExp(`<meta[^>]*content=["']([^"']*)["'][^>]*${attr}=["']${key}["']`, 'i');
  return (re.exec(html) || alt.exec(html) || [])[1] || null;
};

describe('what a search engine has to work with', () => {
  it('HAS A DESCRIPTION — the missing snippet, in one tag', () => {
    const d = meta('name', 'description');
    expect(d, 'there is no meta description, so there is nothing to quote').toBeTruthy();
    // Google truncates around 155-160 characters. Longer is not an error, but a
    // description whose first sentence does not fit is one nobody reads.
    expect(d.length, 'the description is too short to say anything').toBeGreaterThan(60);
    expect(d, 'the description does not name a single game').toMatch(/golf|word|racing/i);
  });

  it('SAYS WHAT IT IS IN THE TITLE, not just who owns it', () => {
    const title = (/<title>([^<]*)<\/title>/i.exec(html) || [])[1] || '';
    expect(title).toMatch(/Tuttle/i);
    expect(title.length, 'the title is a name with no content in it').toBeGreaterThan(20);
    // Beyond ~60 characters Google cuts it off mid-phrase.
    expect(title.length, 'the title will be truncated in results').toBeLessThan(70);
  });

  it('names itself canonically, so the www and bare domains do not compete', () => {
    expect(html).toMatch(/<link[^>]*rel=["']canonical["'][^>]*https:\/\/tuttlesgames\.com/i);
  });
});

describe('what a link posted in a group chat turns into', () => {
  /**
   * This app is shared by text message far more often than it is searched for,
   * which makes these tags worth more than the search ones. Without them a link
   * to the game arrives as a naked URL.
   */
  it('HAS THE TAGS A PREVIEW IS BUILT FROM', () => {
    for (const key of ['og:title', 'og:description', 'og:image', 'og:url', 'og:type']) {
      expect(meta('property', key), `${key} is missing`).toBeTruthy();
    }
    expect(meta('name', 'twitter:card')).toBe('summary_large_image');
  });

  it('POINTS AT AN ABSOLUTE URL — a preview is fetched by somebody else', () => {
    // The one mistake that makes these silently useless: "/og.png" means
    // nothing to the server rendering the preview, which is not this one.
    for (const key of ['og:image', 'og:url']) {
      expect(meta('property', key), `${key} is relative`).toMatch(/^https:\/\//);
    }
    expect(meta('name', 'twitter:image')).toMatch(/^https:\/\//);
  });

  it('and THE IMAGE ACTUALLY EXISTS, at the size the tags claim', () => {
    // A preview card pointing at a 404 renders as no card at all, and nothing
    // in this repository would notice.
    expect(fs.existsSync('public/og.png'), 'og.png is not in public/').toBe(true);
    const buf = fs.readFileSync('public/og.png');
    // The PNG magic number, written out rather than via Buffer.from — this file
    // lints under the browser globals, where `Buffer` is not defined.
    expect([...buf.subarray(0, 8)], 'og.png is not a PNG')
      .toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    expect(width, 'og:image:width disagrees with the file').toBe(Number(meta('property', 'og:image:width')));
    expect(height, 'og:image:height disagrees with the file').toBe(Number(meta('property', 'og:image:height')));
    // Below about 600x315 most platforms fall back to a small square thumbnail.
    expect(width).toBeGreaterThanOrEqual(600);
    expect(height).toBeGreaterThanOrEqual(315);
  });
});

describe('what is on the page before the bundle arrives', () => {
  it('IS NOT AN EMPTY DIV', () => {
    /**
     * The other half of the missing snippet. React replaces every child of
     * #root on mount, so this content is on screen for a moment and never
     * again — but it is the only text a crawler, a link-preview bot, or a
     * browser with JavaScript off ever sees.
     */
    const root = /<div id="root">([\s\S]*?)<\/body>/i.exec(html);
    expect(root, 'no #root in index.html').toBeTruthy();
    const inner = root[1];
    expect(inner.replace(/<[^>]*>/g, '').trim().length,
      'the page is blank until JavaScript runs').toBeGreaterThan(120);
    expect(inner, 'the fallback does not name the site').toMatch(/Tuttle/i);
    expect(inner, 'nothing tells a visitor with JS off why the page is empty')
      .toMatch(/JavaScript/i);
  });

  it('CARRIES data-prerender, which the browser check reads', () => {
    /**
     * A coupling worth pinning, because breaking it looks like four unrelated
     * screens failing. e2e/probe.html decides the app has mounted by looking
     * for text on the page — and this placeholder IS text, about three hundred
     * characters of it. Adding it made the probe pass on the first tick, while
     * the bundle was still loading, and then report .bottom-nav and .legal-page
     * as missing on home, my-stats, terms and privacy.
     *
     * React clears #root on mount, so the marker's ABSENCE is what honestly
     * means "the app is up". Remove the attribute and the browser check starts
     * lying again.
     */
    // COMMENTS STRIPPED FIRST. Both files explain data-prerender in a comment
    // that contains the word, so a plain search matched with the attribute
    // deleted — this test passed its own sabotage until the strip was added.
    const code = (src) => src.replace(/<!--[\s\S]*?-->/g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '');
    expect(code(html), 'the pre-bundle placeholder is not marked for the probe')
      .toMatch(/data-prerender=/);
    const probe = fs.readFileSync('e2e/probe.html', 'utf8');
    expect(code(probe), 'the probe no longer waits for the placeholder to go')
      .toMatch(/data-prerender/);
  });

  it('is styled INLINE, because the stylesheet is in the bundle it is waiting for', () => {
    // A class here would be unstyled for exactly as long as this is on screen.
    const root = /<div id="root">([\s\S]*?)<\/body>/i.exec(html)[1];
    expect(root, 'the pre-bundle content depends on CSS that has not loaded')
      .toMatch(/style="/);
    expect(root, 'it would flash white before the app paints').toMatch(/background:#0f1c14/);
  });
});

describe('the crawler files', () => {
  it('has a robots.txt pointing at the sitemap', () => {
    const robots = fs.readFileSync('public/robots.txt', 'utf8');
    expect(robots).toMatch(/User-agent:\s*\*/i);
    expect(robots).toMatch(/Sitemap:\s*https:\/\/tuttlesgames\.com\/sitemap\.xml/i);
  });

  it('has a sitemap listing the ONE page that exists', () => {
    // Hash routes are fragments the server never sees, so listing /#/golf would
    // be listing a URL no crawler can fetch.
    const map = fs.readFileSync('public/sitemap.xml', 'utf8');
    expect(map).toMatch(/<loc>https:\/\/tuttlesgames\.com\/<\/loc>/);
    expect((map.match(/<loc>/g) || []).length, 'the sitemap lists hash routes').toBe(1);
  });
});

describe('the installed app', () => {
  it('SPLASHES IN THE APP COLOURS, not black', () => {
    // background_color was #000000 on an app that is dark green, so Android
    // flashed black before the first paint.
    expect(manifest.background_color).toBe('#0f1c14');
    expect(manifest.theme_color).toBe(meta('name', 'theme-color'));
  });

  it('describes itself, for the install prompt and the store listing', () => {
    expect(manifest.description, 'the manifest has no description').toBeTruthy();
  });
});
