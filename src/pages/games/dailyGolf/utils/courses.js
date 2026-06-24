/**
 * Course definitions for Daily Golf.
 * Logical coordinate space: 320 × 580 (width × height), origin top-left.
 *
 * Segment format: { x: centerX, y: centerY, w: width, h: height }
 * Bunker  format: { cx, cy, r }
 * Water   format: { x: left, y: top, w, h }
 * Green   format: { cx, cy, r }  — circle (smooth rolling, distinct visual)
 * Trees   format: [{ cx, cy, r }] — circular penalty / OB zones
 * Wind    format: { dx, dy, label }
 */

export const HOLES = [
  // ── 1: THE CHUTE ─────────────────────────────────────────────────────────
  // Short par-2 (~260px): driver gets you most of the way, then putt
  {
    name: 'The Chute',
    par: 2,
    tee:  { x: 160, y: 438 },
    cup:  { x: 160, y: 178 },
    segments: [
      { x: 160, y: 308, w: 70, h: 340 },
    ],
    green:   { cx: 160, cy: 178, r: 50 },
    bunkers: [
      { cx: 148, cy: 330, r: 22 },
      { cx: 174, cy: 248, r: 20 },
    ],
    water: [],
    trees: [
      { cx:  70, cy: 200, r: 52 }, { cx:  68, cy: 330, r: 54 }, { cx:  72, cy: 452, r: 46 },
      { cx:  18, cy: 268, r: 36 },
      { cx: 250, cy: 200, r: 52 }, { cx: 252, cy: 330, r: 54 }, { cx: 248, cy: 452, r: 46 },
      { cx: 302, cy: 268, r: 36 },
    ],
    wind: { dx: 0.015, dy: 0, label: 'E 2' },
  },

  // ── 2: POND RIGHT ─────────────────────────────────────────────────────────
  {
    name: 'Pond Right',
    par: 3,
    tee:  { x: 94,  y: 518 },
    cup:  { x: 256, y: 190 },
    segments: [
      { x: 94,  y: 358, w: 78,  h: 360 },   // shaft x:55-133, y:178-538
      { x: 220, y: 216, w: 172, h: 78  },   // arm   x:134-306, y:177-255
    ],
    green:   { cx: 256, cy: 190, r: 46 },
    bunkers: [
      { cx: 240, cy: 216, r: 24 },
    ],
    water: [
      { x: 0,   y: 0,   w: 50,  h: 580 },   // left border
      { x: 138, y: 258, w: 182, h: 110 },   // inside corner
    ],
    trees: [
      { cx:  12, cy: 200, r: 36 }, { cx:  14, cy: 385, r: 40 },
      { cx:  14, cy: 515, r: 36 },
      { cx: 308, cy:  80, r: 38 }, { cx: 305, cy: 280, r: 36 },
    ],
    wind: { dx: -0.018, dy: 0.010, label: 'SW 2' },
  },

  // ── 3: POND LEFT ──────────────────────────────────────────────────────────
  {
    name: 'Pond Left',
    par: 3,
    tee:  { x: 226, y: 518 },
    cup:  { x: 64,  y: 190 },
    segments: [
      { x: 226, y: 358, w: 78,  h: 360 },   // shaft x:187-265
      { x: 100, y: 216, w: 172, h: 78  },   // arm   x:14-186
    ],
    green:   { cx: 64, cy: 190, r: 46 },
    bunkers: [
      { cx: 80, cy: 216, r: 24 },
    ],
    water: [
      { x: 270, y: 0,   w: 50,  h: 580 },   // right border
      { x: 0,   y: 258, w: 182, h: 110 },   // inside corner
    ],
    trees: [
      { cx: 308, cy: 200, r: 36 }, { cx: 306, cy: 385, r: 40 },
      { cx: 306, cy: 515, r: 36 },
      { cx:  12, cy:  80, r: 38 }, { cx:  15, cy: 280, r: 36 },
    ],
    wind: { dx: 0.018, dy: 0, label: 'E 2' },
  },

  // ── 4: BUNKER ALLEY ───────────────────────────────────────────────────────
  {
    name: 'Bunker Alley',
    par: 3,
    tee:  { x: 160, y: 520 },
    cup:  { x: 160, y: 66 },
    segments: [
      { x: 160, y: 293, w: 90, h: 524 },
    ],
    green:   { cx: 160, cy: 66, r: 50 },
    bunkers: [
      { cx: 144, cy: 432, r: 24 },
      { cx: 179, cy: 345, r: 23 },
      { cx: 143, cy: 262, r: 22 },
      { cx: 177, cy: 178, r: 21 },
    ],
    water: [],
    trees: [
      { cx:  50, cy: 130, r: 50 }, { cx:  46, cy: 305, r: 54 }, { cx:  52, cy: 475, r: 50 },
      { cx: 270, cy: 130, r: 50 }, { cx: 274, cy: 305, r: 54 }, { cx: 268, cy: 475, r: 50 },
    ],
    wind: { dx: 0.025, dy: 0.010, label: 'SE 3' },
  },

  // ── 5: FOREST ────────────────────────────────────────────────────────────
  // Short par-2 (~262px): tight tree tunnel, driver just reaches green
  {
    name: 'Forest',
    par: 2,
    tee:  { x: 160, y: 432 },
    cup:  { x: 160, y: 170 },
    segments: [
      { x: 160, y: 301, w: 56, h: 324 },
    ],
    green:   { cx: 160, cy: 170, r: 36 },
    bunkers: [],
    water:   [],
    trees: [
      { cx:  58, cy: 188, r: 60 }, { cx:  62, cy: 312, r: 62 }, { cx:  60, cy: 432, r: 56 },
      { cx: 262, cy: 188, r: 60 }, { cx: 258, cy: 312, r: 62 }, { cx: 260, cy: 432, r: 56 },
      { cx:   8, cy: 248, r: 32 }, { cx: 312, cy: 248, r: 32 },
    ],
    wind: { dx: 0.038, dy: 0, label: 'E 4' },
  },

  // ── 6: THE RIVER ─────────────────────────────────────────────────────────
  {
    name: 'The River',
    par: 4,
    tee:  { x: 95,  y: 525 },
    cup:  { x: 228, y: 105 },
    segments: [
      { x: 95,  y: 440, w: 78,  h: 200 },              // bottom x:56-134, y:340-540
      { x: 166, y: 328, w: 184, h: 80  },              // bridge x:74-258, y:288-368
      { x: 228, y: 195, w: 78,  h: 200, elev: 14 },   // elevated top x:189-267, y:95-295
    ],
    green:   { cx: 228, cy: 105, r: 46 },
    bunkers: [
      { cx: 150, cy: 328, r: 22 },
      { cx: 218, cy: 195, r: 20 },
    ],
    water: [
      { x: 138, y: 340, w: 182, h: 168 },   // outside bottom turn
      { x: 0,   y: 95,  w: 185, h: 190 },   // outside top turn
    ],
    trees: [
      { cx:  28, cy: 425, r: 42 }, { cx:  26, cy: 545, r: 38 },
      { cx: 290, cy: 185, r: 42 }, { cx: 292, cy:  75, r: 38 },
    ],
    wind: { dx: -0.020, dy: 0.015, label: 'SW 2' },
  },

  // ── 7: THUNDER ALLEY ─────────────────────────────────────────────────────
  {
    name: 'Thunder Alley',
    par: 4,
    tee:  { x: 242, y: 520 },
    cup:  { x: 80,  y: 108 },
    segments: [
      { x: 242, y: 440, w: 78,  h: 200 },   // bottom right x:203-281
      { x: 158, y: 318, w: 222, h: 80  },   // bridge       x:47-269
      { x: 80,  y: 185, w: 78,  h: 210 },   // top left     x:41-119
    ],
    green:   { cx: 80, cy: 108, r: 46 },
    bunkers: [
      { cx: 250, cy: 335, r: 22 },
      { cx:  92, cy: 230, r: 20 },
    ],
    water: [
      { x: 0,   y: 0,   w: 38,  h: 345 },   // left of bridge / top
      { x: 284, y: 200, w: 36,  h: 380 },   // right of bottom / bridge
    ],
    trees: [
      { cx:  10, cy: 405, r: 34 }, { cx:  12, cy: 520, r: 30 },
      { cx: 310, cy:  80, r: 34 }, { cx: 308, cy:  55, r: 28 },
      { cx: 162, cy: 548, r: 36 },
    ],
    wind: { dx: 0.022, dy: 0, label: 'E 3' },
  },

  // ── 8: OVER WATER ────────────────────────────────────────────────────────
  {
    name: 'Over Water',
    par: 3,
    tee:  { x: 160, y: 520 },
    cup:  { x: 160, y: 112 },
    segments: [
      { x: 160, y: 470, w: 160, h: 140 },              // tee platform   x:80-240, y:400-540
      { x: 160, y: 130, w: 160, h: 140, elev: 16 },    // elevated green x:80-240, y:60-200
    ],
    green:   { cx: 160, cy: 112, r: 50 },
    bunkers: [
      { cx: 136, cy: 458, r: 20 },
      { cx: 184, cy: 458, r: 20 },
    ],
    water: [
      { x: 0, y: 200, w: 320, h: 200 },     // wide water gap in the middle
    ],
    trees: [
      { cx:  24, cy: 470, r: 46 }, { cx: 296, cy: 470, r: 46 },
      { cx:  24, cy: 120, r: 44 }, { cx: 296, cy: 120, r: 44 },
    ],
    wind: { dx: 0, dy: -0.025, label: 'N 3' },
  },

  // ── 9: FUNNEL ─────────────────────────────────────────────────────────────
  {
    name: 'Funnel',
    par: 3,
    tee:  { x: 160, y: 520 },
    cup:  { x: 160, y: 73 },
    segments: [
      { x: 160, y: 410, w: 200, h: 260 },   // wide bottom y:280-540
      { x: 160, y: 193, w: 70,  h: 260 },   // narrow top  y:63-323
    ],
    green:   { cx: 160, cy: 73, r: 46 },
    bunkers: [
      { cx: 108, cy: 400, r: 24 },
      { cx: 212, cy: 400, r: 24 },
      { cx: 130, cy: 305, r: 20 },
      { cx: 190, cy: 305, r: 20 },
    ],
    water:   [],
    trees: [
      { cx:  40, cy: 490, r: 46 }, { cx:  34, cy: 345, r: 48 },
      { cx: 280, cy: 490, r: 46 }, { cx: 286, cy: 345, r: 48 },
      { cx:  58, cy: 198, r: 38 }, { cx: 262, cy: 198, r: 38 },
    ],
    wind: { dx: 0.030, dy: -0.010, label: 'NE 3' },
  },

  // ── 10: ISLAND GREEN ─────────────────────────────────────────────────────
  {
    name: 'Island',
    par: 3,
    tee:  { x: 160, y: 525 },
    cup:  { x: 160, y: 120 },
    segments: [
      { x: 160, y: 445, w: 200, h: 210 },   // tee area   x:60-260, y:340-550
      { x: 160, y: 290, w: 50,  h: 130 },   // bridge     x:135-185
      { x: 160, y: 145, w: 170, h: 110 },   // island     x:75-245, y:90-200
    ],
    green:   { cx: 160, cy: 120, r: 56 },
    bunkers: [],
    water: [
      { x:  60, y: 215, w:  72, h: 132 },   // left of bridge
      { x: 188, y: 215, w:  72, h: 132 },   // right of bridge
    ],
    trees: [
      { cx:  22, cy: 455, r: 44 }, { cx: 298, cy: 455, r: 44 },
      { cx:  26, cy: 128, r: 38 }, { cx: 294, cy: 128, r: 38 },
    ],
    wind: { dx: -0.028, dy: 0.018, label: 'SW 3' },
  },

  // ── 11: THE BEND ──────────────────────────────────────────────────────────
  {
    name: 'The Bend',
    par: 4,
    tee:  { x: 260, y: 525 },
    cup:  { x: 60,  y: 98 },
    segments: [
      { x: 260, y: 400, w: 80,  h: 300 },   // right column x:220-300, y:250-550
      { x: 152, y: 256, w: 216, h: 80  },   // horizontal   x:44-260,  y:216-296
      { x: 60,  y: 148, w: 80,  h: 200 },   // left column  x:20-100,  y:48-248
    ],
    green:   { cx: 60, cy: 98, r: 46 },
    bunkers: [
      { cx: 152, cy: 256, r: 28 },
      { cx: 260, cy: 340, r: 22 },
    ],
    water: [
      { x: 0, y: 305, w: 215, h: 245 },     // bottom-left open (outside bend)
    ],
    trees: [
      { cx: 308, cy: 178, r: 38 }, { cx: 310, cy: 380, r: 36 },
      { cx:  12, cy: 380, r: 36 }, { cx:  14, cy: 175, r: 34 },
      { cx: 162, cy: 548, r: 36 },
    ],
    wind: { dx: 0.020, dy: -0.015, label: 'NE 2' },
  },

  // ── 12: THE GAUNTLET ─────────────────────────────────────────────────────
  {
    name: 'Gauntlet',
    par: 3,
    tee:  { x: 160, y: 520 },
    cup:  { x: 160, y: 65 },
    segments: [
      { x: 160, y: 293, w: 200, h: 524 },
    ],
    green:   { cx: 160, cy: 65, r: 52 },
    bunkers: [
      { cx: 160, cy: 310, r: 68 },           // enormous central bunker
    ],
    water:   [],
    trees: [
      { cx:  42, cy: 148, r: 50 }, { cx:  38, cy: 332, r: 52 }, { cx:  44, cy: 502, r: 48 },
      { cx: 278, cy: 148, r: 50 }, { cx: 282, cy: 332, r: 52 }, { cx: 276, cy: 502, r: 48 },
    ],
    wind: { dx: -0.030, dy: 0, label: 'W 4' },
  },

  // ── 13: SHORT CUT ─────────────────────────────────────────────────────────
  // Short dogleg left, par 3 — can you cut the corner?
  {
    name: 'Short Cut',
    par: 3,
    tee:  { x: 228, y: 510 },
    cup:  { x: 68,  y: 150 },
    segments: [
      { x: 228, y: 390, w: 74, h: 280 },   // bottom shaft x:191-265
      { x: 136, y: 162, w: 210, h: 78  },   // top arm      x:31-241
    ],
    green:   { cx: 68, cy: 150, r: 44 },
    bunkers: [
      { cx: 220, cy: 165, r: 22 },
      { cx: 78,  cy: 200, r: 20 },
    ],
    water: [
      { x: 0,   y: 0,   w: 28,  h: 580 },   // far-left wall
      { x: 0,   y: 245, w: 185, h: 280 },   // inside corner
    ],
    trees: [
      { cx: 308, cy: 160, r: 36 }, { cx: 310, cy: 350, r: 40 },
      { cx: 306, cy: 510, r: 38 },
      { cx:  80, cy: 430, r: 44 },
    ],
    wind: { dx: 0.022, dy: -0.012, label: 'NE 3' },
  },

  // ── 14: THE CANYON ────────────────────────────────────────────────────────
  // Very narrow fairway, water on both sides all the way up
  {
    name: 'The Canyon',
    par: 3,
    tee:  { x: 160, y: 518 },
    cup:  { x: 160, y: 72 },
    segments: [
      { x: 160, y: 295, w: 62, h: 524 },
    ],
    green:   { cx: 160, cy: 72, r: 44 },
    bunkers: [
      { cx: 155, cy: 380, r: 18 },
      { cx: 165, cy: 220, r: 18 },
    ],
    water: [
      { x: 0,   y: 0, w: 100, h: 580 },   // left canyon wall
      { x: 220, y: 0, w: 100, h: 580 },   // right canyon wall
    ],
    trees: [],
    wind: { dx: 0, dy: -0.035, label: 'N 4' },
  },

  // ── 15: DOGLEG DOWN-RIGHT ─────────────────────────────────────────────────
  {
    name: 'Dog Leg',
    par: 3,
    tee:  { x: 80,  y: 505 },
    cup:  { x: 252, y: 145 },
    segments: [
      { x: 80,  y: 370, w: 76,  h: 300 },   // bottom shaft
      { x: 182, y: 152, w: 218, h: 76  },   // top arm
    ],
    green:   { cx: 252, cy: 145, r: 46 },
    bunkers: [
      { cx: 178, cy: 152, r: 22 },
      { cx: 252, cy: 200, r: 20 },
    ],
    water: [
      { x: 292, y: 0,   w: 28,  h: 580 },
      { x: 90,  y: 235, w: 195, h: 255 },
    ],
    trees: [
      { cx:  10, cy: 300, r: 38 }, { cx:  12, cy: 488, r: 38 },
      { cx: 310, cy: 300, r: 34 },
    ],
    wind: { dx: -0.025, dy: 0, label: 'W 3' },
  },

  // ── 16: THE VOLCANO ───────────────────────────────────────────────────────
  // Wide open hole — giant bunker dead center. Aim around it.
  {
    name: 'The Volcano',
    par: 3,
    tee:  { x: 160, y: 518 },
    cup:  { x: 160, y: 68 },
    segments: [
      { x: 160, y: 293, w: 220, h: 524 },
    ],
    green:   { cx: 160, cy: 68, r: 48 },
    bunkers: [
      { cx: 160, cy: 290, r: 56 },   // central volcano bunker
      { cx: 116, cy: 410, r: 22 },
      { cx: 204, cy: 410, r: 22 },
      { cx: 118, cy: 172, r: 20 },
      { cx: 202, cy: 172, r: 20 },
    ],
    water: [],
    trees: [
      { cx:  30, cy: 200, r: 44 }, { cx:  28, cy: 380, r: 46 }, { cx:  32, cy: 510, r: 42 },
      { cx: 290, cy: 200, r: 44 }, { cx: 292, cy: 380, r: 46 }, { cx: 288, cy: 510, r: 42 },
    ],
    wind: { dx: 0.015, dy: -0.020, label: 'NW 2' },
  },

  // ── 17: THE SQUEEZE ───────────────────────────────────────────────────────
  // Wide near the tee, squeeze to a narrow neck, wide again at the green
  {
    name: 'The Squeeze',
    par: 4,
    tee:  { x: 160, y: 520 },
    cup:  { x: 160, y: 80 },
    segments: [
      { x: 160, y: 450, w: 180, h: 180 },   // wide tee area  y:360-540
      { x: 160, y: 300, w: 54,  h: 180 },   // narrow neck    y:210-390
      { x: 160, y: 135, w: 170, h: 150 },   // wide green area y:60-210
    ],
    green:   { cx: 160, cy: 80, r: 50 },
    bunkers: [
      { cx: 115, cy: 450, r: 26 },
      { cx: 205, cy: 450, r: 26 },
      { cx: 108, cy: 148, r: 22 },
      { cx: 212, cy: 148, r: 22 },
    ],
    water: [],
    trees: [
      { cx:  50, cy: 490, r: 44 }, { cx:  46, cy: 370, r: 42 },
      { cx: 270, cy: 490, r: 44 }, { cx: 274, cy: 370, r: 42 },
      { cx:  50, cy: 140, r: 40 }, { cx: 270, cy: 140, r: 40 },
    ],
    wind: { dx: -0.018, dy: -0.012, label: 'NW 2' },
  },

  // ── 18: THE CAPE ──────────────────────────────────────────────────────────
  // Classic cape hole — tee on a peninsula, green on another. Carry the water.
  {
    name: 'The Cape',
    par: 3,
    tee:  { x: 76,  y: 510 },
    cup:  { x: 244, y: 100 },
    segments: [
      { x: 76,  y: 465, w: 130, h: 130 },   // tee peninsula
      { x: 244, y: 125, w: 130, h: 130 },   // green peninsula
    ],
    green:   { cx: 244, cy: 100, r: 52 },
    bunkers: [
      { cx: 206, cy: 140, r: 24 },
      { cx: 280, cy: 140, r: 22 },
    ],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },   // entire background is water — islands only
    ],
    trees: [
      { cx:  20, cy: 460, r: 38 }, { cx:  22, cy: 520, r: 32 },
      { cx: 130, cy: 460, r: 38 }, { cx: 132, cy: 520, r: 32 },
      { cx: 178, cy: 120, r: 36 }, { cx: 180, cy:  72, r: 28 },
      { cx: 310, cy: 120, r: 36 }, { cx: 308, cy:  72, r: 28 },
    ],
    wind: { dx: 0.030, dy: -0.020, label: 'NE 4' },
  },
];
