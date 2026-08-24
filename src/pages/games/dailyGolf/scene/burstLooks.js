/**
 * burstLooks.js — what each hole explosion looks like when a ball drops.
 *
 * ── DATA, IN ITS OWN FILE, ON PURPOSE ───────────────────────────────────────
 *
 * Its two siblings for the same feature already work this way —
 * ballTexture.js and trailColors.js — and the rule behind it is the repo's:
 * a COMPONENT file must not export constants, because react-refresh cannot
 * hot-reload a module that exports both. Keeping the table here means
 * cupBurst.jsx exports exactly one thing, which is a component.
 *
 * ── AND THIS IS THE TABLE THAT WAS SHORT ────────────────────────────────────
 *
 * Eight Mythic and Eternal explosions — priced from 155,000 to 1,450,000
 * coins — shipped with no entry in it and drew NOTHING. Bought, equipped,
 * invisible. shopPrices.test.js reads THIS FILE to check every paid explosion
 * has a style and that no two are the same shape; if the table ever moves
 * again, repoint that test in the same commit or it will go on passing while
 * asserting about a file that no longer holds it.
 */
export const BURST_STYLES = {
  explode_fireworks: { colors: ['#ef4444', '#facc15', '#4ade80', '#60a5fa', '#c084fc'], up: 2.6, spread: 2.2, g: 3.6 },
  explode_confetti:  { colors: ['#f472b6', '#facc15', '#4ade80', '#60a5fa', '#fb923c'], up: 2.2, spread: 1.6, g: 1.6 },
  explode_geyser:    { colors: ['#fde047', '#facc15', '#eab308'],                        up: 3.4, spread: 0.7, g: 4.2 },
  // Tall + narrow reads as an eruption; wide + slow reads as a drift.
  explode_volcano:   { colors: ['#dc2626', '#ea580c', '#f97316', '#1c1917'],             up: 3.8, spread: 1.1, g: 4.6 },
  explode_blizzard:  { colors: ['#ffffff', '#e0f2fe', '#bae6fd', '#7dd3fc'],             up: 2.4, spread: 2.4, g: 1.2 },
  explode_emerald:   { colors: ['#34d399', '#10b981', '#a7f3d0', '#059669'],             up: 2.8, spread: 1.5, g: 3.4 },
  explode_bubbles:   { colors: ['#bae6fd', '#e0f2fe', '#ffffff', '#93c5fd'],             up: 1.8, spread: 1.3, g: 0.5 },
  explode_starfall:  { colors: ['#fde047', '#fef9c3', '#facc15', '#ffffff'],             up: 4.2, spread: 0.9, g: 3.0 },
  explode_toxic:     { colors: ['#a3e635', '#65a30d', '#ecfccb', '#4d7c0f'],             up: 2.2, spread: 1.8, g: 2.2 },
  explode_petals:    { colors: ['#f9a8d4', '#fbcfe8', '#f472b6', '#fdf2f8'],             up: 2.4, spread: 2.0, g: 0.9 },
  explode_void:      { colors: ['#7c3aed', '#a855f7', '#4c1d95', '#e9d5ff'],             up: 3.0, spread: 1.7, g: 2.8 },
  explode_shockwave: { colors: ['#ffffff', '#f1f5f9', '#cbd5e1'],                        up: 0.6, spread: 3.4, g: 1.0 },
  explode_jackpot:   { colors: ['#fde047', '#eab308', '#ffffff', '#a5f3fc', '#f0abfc'],  up: 3.6, spread: 2.4, g: 3.8 },

  /* ── MYTHIC AND ETERNAL ───────────────────────────────────────────────────
     These eight were in the catalogue for months with no entry here. CupBurst
     reads BURST_STYLES[style] and returns early when it is undefined, so they
     bought, equipped, showed in the wardrobe — and then the ball dropped and
     nothing happened. 155,000 coins at the cheapest, 1,450,000 at the dearest.
     `shopPrices.test.js` guards the whole type now.

     THE NUMBERS ARE THE POINT, NOT THE COLOURS. Eight recoloured puffs would
     be the same failure wearing a different hat — the maxed-army-of-gold-blobs
     bug that this repo has already shipped once. So each of these is a
     different SHAPE and the palette follows it:

       up      how hard it leaves the cup
       spread  how wide it goes
       g       gravity — LOW means it hangs, HIGH means it slams back down

     A column is up-high/spread-low. A shower is up-low/spread-high/g-high. A
     thing that ascends and does not return is g-near-zero. */
  explode_quasar:    { colors: ['#a5f3fc', '#ffffff', '#38bdf8', '#0ea5e9'],             up: 5.4, spread: 0.35, g: 2.4 },
  explode_meteor:    { colors: ['#f97316', '#fbbf24', '#7c2d12', '#fed7aa'],             up: 1.1, spread: 3.2, g: 6.2 },
  explode_starstorm: { colors: ['#fef9c3', '#fde047', '#ffffff', '#c7d2fe', '#a5b4fc'],  up: 4.6, spread: 2.8, g: 1.9 },
  explode_cataclysm: { colors: ['#7f1d1d', '#dc2626', '#f97316', '#1c1917', '#facc15'],  up: 4.4, spread: 3.6, g: 5.4 },
  explode_ascension: { colors: ['#ffffff', '#fef3c7', '#fde68a', '#e0f2fe'],             up: 3.2, spread: 0.5, g: 0.12 },
  explode_judgement: { colors: ['#ffffff', '#fef9c3', '#fbbf24', '#f8fafc'],             up: 6.2, spread: 0.22, g: 1.4 },
  explode_rapture:   { colors: ['#ffffff', '#e9d5ff', '#f5d0fe', '#fae8ff'],             up: 2.0, spread: 4.2, g: 0.35 },
  explode_genesis:   { colors: ['#312e81', '#7c3aed', '#f0abfc', '#ffffff', '#22d3ee'],  up: 3.0, spread: 2.6, g: 0.55 },
};
// Sinking a putt is the payoff of the whole hole, and the old burst was 18
// small specks that faded inside 1.3s — easy to miss entirely if the camera
// wasn't tight on the cup. It's now a three-part effect: a dense particle
// burst, a shockwave ring racing out across the green, and a flat glow disc
// at the cup.
//
// NO POINT LIGHT HERE, deliberately. A light flash looked best of all, but
// adding or removing a light changes the scene's lighting setup, and three.js
// responds by recompiling the shader for EVERY material in the scene. Because
// this group toggles visible on and off, that recompile landed exactly on the
// frame the ball dropped — a visible freeze on a phone at the worst possible
// moment. The glow disc is an unlit additive mesh: same bright pop at the
// cup, zero effect on scene lighting, no recompile.
export const BURST_N = 26;              // 18 originally, briefly 44 — see the note below
export const BURST_SEC = 1.9;
export const PART_SCALE = 0.5;          // fewer, but bigger, so it reads just as loud
export const LAUNCH_BOOST = 1.4;
export const RING_SEC = 0.55;           // shockwave is quick and sharp
export const RING_MAX = 4.2;
export const FLASH_SEC = 0.4;
