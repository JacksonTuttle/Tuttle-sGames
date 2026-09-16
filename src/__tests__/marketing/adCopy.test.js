/**
 * adCopy.test.js — the Google Ads copy fits Google's boxes and names no
 * casino game.
 *
 * The limits are Google's, not ours: a search headline over 30 characters
 * or a description over 90 is refused at paste time in the Ads editor, and
 * the owner pastes from a phone. The casino rule is policy: simulated
 * gambling is restricted content needing a certification this account does
 * not hold, so the copy sells the other eleven games. See marketing/ads.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import {
  SEARCH_AD_GROUPS, NEGATIVE_KEYWORDS, DISPLAY, FORBIDDEN, LIMITS, FINAL_URL, BUSINESS_NAME,
} from '../../../marketing/ads/copy.mjs';
import { BANNERS } from '../../../marketing/ads/render.mjs';

const allText = [
  ...SEARCH_AD_GROUPS.flatMap(g => [...g.headlines, ...g.descriptions].map(x => x.text)),
  ...DISPLAY.headlines, DISPLAY.longHeadline, ...DISPLAY.descriptions, DISPLAY.businessName,
];

describe('search ads', () => {
  it.each(SEARCH_AD_GROUPS.map(g => [g.name, g]))('%s: every headline fits 30 and every description 90', (name, g) => {
    for (const h of g.headlines) expect(h.text.length, `"${h.text}" is ${h.text.length}`).toBeLessThanOrEqual(LIMITS.headline);
    for (const d of g.descriptions) expect(d.text.length, `"${d.text}" is ${d.text.length}`).toBeLessThanOrEqual(LIMITS.description);
    // Google wants at least 3 headlines and 2 descriptions; more gives it
    // room to combine. Fifteen and four are the ceilings.
    expect(g.headlines.length).toBeGreaterThanOrEqual(8);
    expect(g.headlines.length).toBeLessThanOrEqual(15);
    expect(g.descriptions.length).toBe(4);
    expect(g.headlines.filter(h => h.pin === 1), 'exactly one headline pinned to position 1 - the brand').toHaveLength(1);
    expect(g.keywords.length).toBeGreaterThanOrEqual(5);
  });

  it('never repeats a headline inside an ad group', () => {
    for (const g of SEARCH_AD_GROUPS) {
      const texts = g.headlines.map(h => h.text.toLowerCase());
      expect(new Set(texts).size, `${g.name} repeats a headline`).toBe(texts.length);
    }
  });
});

describe('display ad assets', () => {
  it('fit their boxes', () => {
    expect(DISPLAY.businessName.length).toBeLessThanOrEqual(LIMITS.businessName);
    expect(DISPLAY.longHeadline.length).toBeLessThanOrEqual(LIMITS.longHeadline);
    for (const h of DISPLAY.headlines) expect(h.length).toBeLessThanOrEqual(LIMITS.headline);
    for (const d of DISPLAY.descriptions) expect(d.length).toBeLessThanOrEqual(LIMITS.description);
    expect(DISPLAY.headlines.length).toBeLessThanOrEqual(5);
    expect(DISPLAY.descriptions.length).toBeLessThanOrEqual(5);
  });

  it('every banner size in the set is one Google accepts, and the RDA images and logos are there', () => {
    const names = BANNERS.map(b => b.name);
    for (const n of ['300x250', '336x280', '728x90', '320x50', '320x100', '160x600', '300x600', '250x250', '200x200']) {
      expect(names, `missing ${n}`).toContain(n);
    }
    expect(names).toContain('marketing-1200x628');
    expect(names).toContain('marketing-1200x1200');
    expect(names).toContain('logo-1200x1200');
    expect(names).toContain('logo-1200x300');
    for (const b of BANNERS) {
      const [w, h] = b.name.replace(/^\w+-/, '').split('x').map(Number);
      expect([b.w, b.h], `${b.name} is drawn at ${b.w}x${b.h}`).toEqual([w, h]);
    }
  });

  it('the rendered banners are committed and each uploaded size is under 150 KB', () => {
    for (const b of BANNERS) {
      const p = `marketing/ads/banners/${b.name}.png`;
      expect(fs.existsSync(p), `${p} has not been rendered - run node marketing/ads/render.mjs`).toBe(true);
      if (!/^(marketing|logo)-/.test(b.name)) expect(fs.statSync(p).size, `${p} is over Google's limit`).toBeLessThanOrEqual(150 * 1024);
    }
  });
});

describe('policy', () => {
  it('NAMES NO CASINO GAME anywhere in the copy', () => {
    for (const t of allText) {
      for (const w of FORBIDDEN) expect(t.toLowerCase(), `"${t}" names a casino game`).not.toContain(w);
    }
  });
  it('blocks casino searches as negatives, so a slots search never shows the ad', () => {
    for (const w of ['casino', 'slots', 'blackjack', 'gambling', 'real money']) expect(NEGATIVE_KEYWORDS).toContain(w);
  });
  it('lands on the site with campaign tracking, and the business name is the site', () => {
    expect(FINAL_URL).toMatch(/^https:\/\/tuttlesgames\.com\/\?utm_source=google&utm_medium=cpc&utm_campaign=/);
    expect(BUSINESS_NAME).toBe("Tuttle's Games");
  });
});
