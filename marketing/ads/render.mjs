#!/usr/bin/env node
/**
 * render.mjs — the display banners for the Google Ads campaign, drawn from
 * one HTML template per size and screenshotted in headless Chromium.
 *
 *   node marketing/ads/render.mjs            # writes marketing/ads/banners/*.png
 *
 * ── WHY THE BANNERS ARE BUILT HERE AND NOT IN A DESIGN TOOL ─────────────────
 *
 * The project is run from a phone. A banner set is nine sizes, and every
 * change to the line, the game list or the palette is nine edits in a tool
 * nobody here opens. As HTML they share one stylesheet with the site's own
 * colours and typefaces (Fraunces and Manrope, embedded so Chromium needs no
 * network), and the whole set is one command.
 *
 * ── THE SIZES ───────────────────────────────────────────────────────────────
 *
 * Google's uploaded image ads, the ones that still get most display
 * inventory, plus the two marketing images and two logos a Responsive
 * Display Ad asks for. Google's limit for an uploaded image is 150 KB; the
 * script fails loudly if a banner comes out over it.
 *
 * ── THE CROP ────────────────────────────────────────────────────────────────
 *
 * Headless Chromium refuses a window narrower than about 500px, so the
 * banner is drawn at the top-left of a 1400x1400 window and cut out with
 * lib/png.mjs. It is rendered at device scale 1: Google shows uploaded image
 * ads at their pixel size, and a 2x banner would only cost bytes.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decode, encode, cropTopLeft } from './lib/png.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'banners');
const FONTS = process.env.AD_FONTS_DIR || path.join(HERE, 'fonts');
const CHROME = process.env.CHROME_BIN || '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
const MAX_BYTES = 150 * 1024;

const font = (file) => {
  const p = path.join(FONTS, file);
  if (!fs.existsSync(p)) return null;
  return `data:font/woff2;base64,${fs.readFileSync(p).toString('base64')}`;
};
const face = (family, weight, file) => {
  const src = font(file);
  return src ? `@font-face{font-family:'${family}';font-weight:${weight};src:url(${src}) format('woff2');}` : '';
};

const mascot = `data:image/png;base64,${fs.readFileSync(path.join(HERE, '..', '..', 'public', 'icon.png')).toString('base64')}`;

/** Every banner: name, size, and which layout it uses. */
export const BANNERS = [
  { name: '300x250', w: 300, h: 250, layout: 'card' },
  { name: '336x280', w: 336, h: 280, layout: 'card' },
  { name: '250x250', w: 250, h: 250, layout: 'card' },
  { name: '200x200', w: 200, h: 200, layout: 'tiny' },
  { name: '728x90', w: 728, h: 90, layout: 'strip' },
  { name: '320x50', w: 320, h: 50, layout: 'mini' },
  { name: '320x100', w: 320, h: 100, layout: 'strip' },
  { name: '160x600', w: 160, h: 600, layout: 'tower' },
  { name: '300x600', w: 300, h: 600, layout: 'tower' },
  // Responsive Display Ad assets.
  { name: 'marketing-1200x628', w: 1200, h: 628, layout: 'hero' },
  { name: 'marketing-1200x1200', w: 1200, h: 1200, layout: 'hero' },
  { name: 'logo-1200x1200', w: 1200, h: 1200, layout: 'logo' },
  { name: 'logo-1200x300', w: 1200, h: 300, layout: 'logo' },
];

/** The games named on a banner, in the order the site lists them. The
 *  casino is deliberately absent - see campaign.md, "Policy". */
const GAMES = ['3D Mini Golf', 'Word Hunt', 'Racing', 'Turtle Warfare', 'Idle Tycoon', 'Card Games'];

const CSS = `
${face('Fraunces', 700, 'fraunces-700.woff2')}
${face('Manrope', 700, 'manrope-700.woff2')}
${face('Manrope', 800, 'manrope-800.woff2')}
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:#0b1a13}
.ad{position:relative;overflow:hidden;color:#f4ecd8;font-family:Manrope,system-ui,sans-serif;
  background:
    radial-gradient(120% 90% at 0% 0%, #18553f 0%, rgba(24,85,63,0) 60%),
    radial-gradient(90% 80% at 100% 100%, #123a2c 0%, rgba(18,58,44,0) 55%),
    linear-gradient(160deg,#0e3b2e 0%,#07211a 100%);}
.ad::before{content:'';position:absolute;inset:0;pointer-events:none;
  background-image:linear-gradient(45deg,rgba(255,255,255,.025) 25%,transparent 25%,transparent 75%,rgba(255,255,255,.025) 75%),
    linear-gradient(-45deg,rgba(255,255,255,.025) 25%,transparent 25%,transparent 75%,rgba(255,255,255,.025) 75%);
  background-size:28px 28px}
.title{font-family:Fraunces,Georgia,serif;font-weight:700;color:#e8d5a9;letter-spacing:-.01em;line-height:1}
.line{font-weight:700;color:#f4ecd8;line-height:1.2}
.chips{display:flex;flex-wrap:wrap;gap:6px}
.chip{border:1px solid rgba(212,175,106,.55);background:rgba(7,33,26,.6);border-radius:999px;
  padding:4px 10px;font-weight:700;color:#f4ecd8;white-space:nowrap}
.cta{display:inline-block;background:linear-gradient(180deg,#e2c284,#c9a35c);color:#0b1a13;font-weight:800;
  border-radius:8px;padding:8px 14px;letter-spacing:.06em;text-transform:uppercase;white-space:nowrap}
.url{color:#d4af6a;font-weight:700;letter-spacing:.02em}
.mascot{image-rendering:pixelated;display:block}
.free{color:#a7e3c0;font-weight:800;letter-spacing:.14em;text-transform:uppercase}
`;

function html(b) {
  const chips = (n, size = 11) => `<div class="chips" style="font-size:${size}px">${GAMES.slice(0, n).map(g => `<span class="chip">${g}</span>`).join('')}</div>`;
  const m = (px, r = 10) => `<img class="mascot" src="${mascot}" width="${px}" height="${px}" style="border-radius:${r}px" alt="">`;
  let body = '';
  if (b.layout === 'card') {
    const s = b.w / 300;
    body = `<div class="ad" style="width:${b.w}px;height:${b.h}px;padding:${16 * s}px;display:flex;flex-direction:column;justify-content:space-between">
      <div style="display:flex;align-items:center;gap:${10 * s}px">${m(44 * s)}<div class="title" style="font-size:${26 * s}px">Tuttle's Games</div></div>
      <div class="line" style="font-size:${15 * s}px">A dozen free games to play against your friends. One coin balance, daily leaderboards.</div>
      ${chips(b.h >= 250 ? 5 : 4, 11 * s)}
      <div style="display:flex;align-items:center;justify-content:space-between"><span class="cta" style="font-size:${12 * s}px">Play free</span><span class="url" style="font-size:${11 * s}px">tuttlesgames.com</span></div>
    </div>`;
  } else if (b.layout === 'tiny') {
    body = `<div class="ad" style="width:${b.w}px;height:${b.h}px;padding:14px;display:flex;flex-direction:column;justify-content:space-between;align-items:center;text-align:center">
      ${m(48)}<div class="title" style="font-size:22px">Tuttle's Games</div>
      <div class="line" style="font-size:12px">Mini golf, Word Hunt, racing and more. Free.</div>
      <span class="cta" style="font-size:11px">Play free</span>
    </div>`;
  } else if (b.layout === 'strip') {
    const tall = b.h >= 100;
    body = `<div class="ad" style="width:${b.w}px;height:${b.h}px;padding:0 ${tall ? 14 : 16}px;display:flex;align-items:center;gap:${tall ? 12 : 16}px">
      ${m(tall ? 56 : 54)}
      <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:${tall ? 6 : 4}px">
        <div style="display:flex;align-items:baseline;gap:10px"><span class="title" style="font-size:${tall ? 22 : 24}px">Tuttle's Games</span>${tall ? '' : '<span class="line" style="font-size:13px">A dozen free games to play against your friends</span>'}</div>
        ${tall ? '<div class="line" style="font-size:12px">A dozen free games to play against your friends</div>' : chips(4, 10)}
        ${tall ? chips(3, 10) : ''}
      </div>
      <span class="cta" style="font-size:${tall ? 11 : 12}px">Play free</span>
    </div>`;
  } else if (b.layout === 'mini') {
    body = `<div class="ad" style="width:${b.w}px;height:${b.h}px;padding:0 10px;display:flex;align-items:center;gap:10px">
      ${m(34, 6)}
      <div style="flex:1;min-width:0;line-height:1.15"><div class="title" style="font-size:16px">Tuttle's Games</div><div class="line" style="font-size:10px;color:#d4af6a">Free games for you and your friends</div></div>
      <span class="cta" style="font-size:10px;padding:6px 10px">Play</span>
    </div>`;
  } else if (b.layout === 'tower') {
    const wide = b.w >= 300;
    body = `<div class="ad" style="width:${b.w}px;height:${b.h}px;padding:${wide ? 24 : 14}px;display:flex;flex-direction:column;align-items:center;text-align:center;gap:${wide ? 18 : 12}px">
      ${m(wide ? 96 : 72, 16)}
      <div class="title" style="font-size:${wide ? 34 : 24}px">Tuttle's Games</div>
      <div class="line" style="font-size:${wide ? 16 : 12}px">A dozen free games to play against your friends.</div>
      <div class="chips" style="font-size:${wide ? 12 : 10}px;justify-content:center">${GAMES.map(g => `<span class="chip">${g}</span>`).join('')}</div>
      <div class="free" style="font-size:${wide ? 12 : 9}px">One coin balance · daily leaderboards</div>
      <div style="margin-top:auto;display:flex;flex-direction:column;align-items:center;gap:10px"><span class="cta" style="font-size:${wide ? 14 : 11}px">Play free</span><span class="url" style="font-size:${wide ? 13 : 10}px">tuttlesgames.com</span></div>
    </div>`;
  } else if (b.layout === 'hero') {
    const square = b.w === b.h;
    body = `<div class="ad" style="width:${b.w}px;height:${b.h}px;padding:${square ? 96 : 72}px;display:flex;flex-direction:column;justify-content:center;gap:${square ? 40 : 28}px">
      <div style="display:flex;align-items:center;gap:28px">${m(120, 24)}<div class="title" style="font-size:${square ? 96 : 84}px">Tuttle's Games</div></div>
      <div class="line" style="font-size:${square ? 44 : 36}px;max-width:${square ? 1000 : 1000}px">A dozen free games to play against your friends. One coin balance, daily leaderboards.</div>
      <div class="chips" style="font-size:${square ? 30 : 26}px;gap:14px">${GAMES.map(g => `<span class="chip" style="padding:10px 22px">${g}</span>`).join('')}</div>
      <div class="url" style="font-size:${square ? 32 : 28}px">tuttlesgames.com</div>
    </div>`;
  } else if (b.layout === 'logo') {
    const square = b.w === b.h;
    body = square
      ? `<div class="ad" style="width:${b.w}px;height:${b.h}px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:48px">${m(520, 64)}<div class="title" style="font-size:120px">Tuttle's Games</div></div>`
      : `<div class="ad" style="width:${b.w}px;height:${b.h}px;display:flex;align-items:center;justify-content:center;gap:48px">${m(200, 32)}<div class="title" style="font-size:140px">Tuttle's Games</div></div>`;
  }
  return `<!doctype html><meta charset="utf-8"><style>${CSS}</style>${body}`;
}

function shoot(b, tmp) {
  const page = path.join(tmp, `${b.name}.html`);
  const raw = path.join(tmp, `${b.name}.raw.png`);
  fs.writeFileSync(page, html(b));
  const win = Math.max(1400, b.w + 100);
  execFileSync(CHROME, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
    `--window-size=${win},${Math.max(1400, b.h + 100)}`, '--force-device-scale-factor=1',
    `--screenshot=${raw}`, '--virtual-time-budget=2500', `file://${page}`,
  ], { stdio: ['ignore', 'ignore', 'ignore'] });
  const img = decode(fs.readFileSync(raw));
  const png = encode(cropTopLeft(img, b.w, b.h));
  const out = path.join(OUT, `${b.name}.png`);
  fs.writeFileSync(out, png);
  return png.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  fs.mkdirSync(OUT, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ad-banners-'));
  let bad = 0;
  for (const b of BANNERS) {
    const bytes = shoot(b, tmp);
    const over = bytes > MAX_BYTES && !b.name.startsWith('marketing') && !b.name.startsWith('logo');
    if (over) bad += 1;
    console.log(`${over ? '✗' : '✓'} ${b.name}.png  ${(bytes / 1024).toFixed(1)} KB${over ? '  OVER 150 KB' : ''}`);
  }
  if (bad) { console.error(`${bad} banner(s) over Google's 150 KB limit`); process.exit(1); }
}
