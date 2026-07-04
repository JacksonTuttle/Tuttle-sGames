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

  // ── 19: DART ─────────────────────────────────────────────────────────────────
  { name: 'Dart', par: 2,
    tee: { x: 160, y: 495 }, cup: { x: 160, y: 85 },
    segments: [{ x: 160, y: 290, w: 46, h: 510 }],
    green: { cx: 160, cy: 85, r: 36 }, bunkers: [], water: [],
    trees: [
      { cx: 50, cy: 200, r: 50 }, { cx: 50, cy: 350, r: 52 }, { cx: 50, cy: 490, r: 48 },
      { cx: 270, cy: 200, r: 50 }, { cx: 270, cy: 350, r: 52 }, { cx: 270, cy: 490, r: 48 },
    ],
    wind: { dx: 0.02, dy: 0, label: 'E 2' },
  },

  // ── 20: CROSSWIND ─────────────────────────────────────────────────────────────
  { name: 'Crosswind', par: 2,
    tee: { x: 160, y: 495 }, cup: { x: 160, y: 80 },
    segments: [{ x: 160, y: 288, w: 90, h: 510 }],
    green: { cx: 160, cy: 80, r: 44 }, bunkers: [], water: [],
    trees: [
      { cx: 40, cy: 160, r: 46 }, { cx: 40, cy: 350, r: 48 }, { cx: 40, cy: 500, r: 44 },
      { cx: 280, cy: 160, r: 46 }, { cx: 280, cy: 350, r: 48 }, { cx: 280, cy: 500, r: 44 },
    ],
    wind: { dx: 0.055, dy: 0, label: 'E 6' },
  },

  // ── 21: LAUNCHPAD ─────────────────────────────────────────────────────────────
  { name: 'Launchpad', par: 2,
    tee: { x: 160, y: 500 }, cup: { x: 160, y: 110 },
    segments: [
      { x: 160, y: 455, w: 150, h: 210 },
      { x: 160, y: 145, w: 130, h: 190, elev: 16 },
    ],
    green: { cx: 160, cy: 110, r: 46 },
    bunkers: [{ cx: 140, cy: 455, r: 22 }, { cx: 180, cy: 455, r: 22 }], water: [],
    trees: [
      { cx: 20, cy: 455, r: 44 }, { cx: 300, cy: 455, r: 44 },
      { cx: 20, cy: 145, r: 40 }, { cx: 300, cy: 145, r: 40 },
    ],
    wind: { dx: 0, dy: -0.025, label: 'N 3' },
  },

  // ── 22: QUICKSHOT ─────────────────────────────────────────────────────────────
  { name: 'Quickshot', par: 2,
    tee: { x: 160, y: 445 }, cup: { x: 160, y: 150 },
    segments: [{ x: 160, y: 298, w: 90, h: 330 }],
    green: { cx: 160, cy: 150, r: 44 },
    bunkers: [{ cx: 150, cy: 298, r: 20 }], water: [],
    trees: [{ cx: 50, cy: 320, r: 48 }, { cx: 270, cy: 320, r: 48 }],
    wind: { dx: -0.02, dy: 0, label: 'W 2' },
  },

  // ── 23: BUMPS ─────────────────────────────────────────────────────────────────
  { name: 'Bumps', par: 2,
    tee: { x: 160, y: 500 }, cup: { x: 160, y: 82 },
    segments: [{ x: 160, y: 291, w: 100, h: 510 }],
    green: { cx: 160, cy: 82, r: 44 },
    bunkers: [{ cx: 145, cy: 420, r: 24 }, { cx: 175, cy: 290, r: 24 }, { cx: 145, cy: 165, r: 24 }],
    water: [],
    trees: [{ cx: 40, cy: 250, r: 44 }, { cx: 40, cy: 450, r: 42 }, { cx: 280, cy: 250, r: 44 }, { cx: 280, cy: 450, r: 42 }],
    wind: { dx: 0, dy: -0.02, label: 'N 2' },
  },

  // ── 24: LEFT BEND ─────────────────────────────────────────────────────────────
  { name: 'Left Bend', par: 3,
    tee: { x: 245, y: 505 }, cup: { x: 48, y: 207 },
    segments: [
      { x: 245, y: 360, w: 76, h: 310 },   // shaft x:207-283, y:205-515
      { x: 115, y: 207, w: 182, h: 76 },   // arm  x:24-206, y:169-245
    ],
    green: { cx: 48, cy: 207, r: 44 },
    bunkers: [{ cx: 245, cy: 250, r: 22 }, { cx: 115, cy: 207, r: 20 }], water: [],
    trees: [{ cx: 306, cy: 140, r: 38 }, { cx: 308, cy: 385, r: 40 }, { cx: 308, cy: 515, r: 36 }, { cx: 20, cy: 80, r: 34 }],
    wind: { dx: 0.02, dy: -0.01, label: 'NE 2' },
  },

  // ── 25: RIGHT BEND ────────────────────────────────────────────────────────────
  { name: 'Right Bend', par: 3,
    tee: { x: 75, y: 505 }, cup: { x: 272, y: 207 },
    segments: [
      { x: 75, y: 360, w: 76, h: 310 },    // shaft x:37-113
      { x: 205, y: 207, w: 182, h: 76 },   // arm  x:114-296
    ],
    green: { cx: 272, cy: 207, r: 44 },
    bunkers: [{ cx: 75, cy: 250, r: 22 }, { cx: 205, cy: 207, r: 20 }], water: [],
    trees: [{ cx: 14, cy: 140, r: 38 }, { cx: 12, cy: 385, r: 40 }, { cx: 12, cy: 515, r: 36 }, { cx: 300, cy: 80, r: 34 }],
    wind: { dx: -0.02, dy: -0.01, label: 'NW 2' },
  },

  // ── 26: SPEED BUMPS ───────────────────────────────────────────────────────────
  { name: 'Speed Bumps', par: 3,
    tee: { x: 160, y: 505 }, cup: { x: 160, y: 80 },
    segments: [{ x: 160, y: 293, w: 100, h: 510 }],
    green: { cx: 160, cy: 80, r: 46 },
    bunkers: [{ cx: 148, cy: 415, r: 26 }, { cx: 172, cy: 295, r: 26 }, { cx: 148, cy: 175, r: 26 }],
    water: [],
    trees: [
      { cx: 40, cy: 200, r: 44 }, { cx: 38, cy: 400, r: 46 }, { cx: 42, cy: 530, r: 42 },
      { cx: 280, cy: 200, r: 44 }, { cx: 282, cy: 400, r: 46 }, { cx: 278, cy: 530, r: 42 },
    ],
    wind: { dx: 0.025, dy: 0, label: 'E 3' },
  },

  // ── 27: SKINNY ────────────────────────────────────────────────────────────────
  { name: 'Skinny', par: 3,
    tee: { x: 160, y: 505 }, cup: { x: 160, y: 75 },
    segments: [{ x: 160, y: 290, w: 50, h: 510 }],
    green: { cx: 160, cy: 75, r: 38 },
    bunkers: [{ cx: 155, cy: 390, r: 12 }, { cx: 165, cy: 220, r: 12 }], water: [],
    trees: [
      { cx: 50, cy: 200, r: 54 }, { cx: 46, cy: 380, r: 56 }, { cx: 52, cy: 520, r: 52 },
      { cx: 270, cy: 200, r: 54 }, { cx: 274, cy: 380, r: 56 }, { cx: 268, cy: 520, r: 52 },
    ],
    wind: { dx: 0, dy: -0.035, label: 'N 4' },
  },

  // ── 28: WIDE DOGLEG RIGHT ─────────────────────────────────────────────────────
  { name: 'Wide Right', par: 3,
    tee: { x: 75, y: 505 }, cup: { x: 278, y: 217 },
    segments: [
      { x: 75, y: 370, w: 100, h: 300 },   // shaft x:25-125
      { x: 213, y: 219, w: 174, h: 100 },  // arm  x:126-300
    ],
    green: { cx: 278, cy: 217, r: 46 },
    bunkers: [{ cx: 75, cy: 255, r: 24 }, { cx: 160, cy: 219, r: 22 }], water: [],
    trees: [{ cx: 12, cy: 200, r: 40 }, { cx: 10, cy: 440, r: 42 }, { cx: 308, cy: 120, r: 36 }, { cx: 310, cy: 340, r: 34 }],
    wind: { dx: -0.02, dy: 0.01, label: 'SW 2' },
  },

  // ── 29: TWIN BUNKERS ──────────────────────────────────────────────────────────
  { name: 'Twin Bunkers', par: 3,
    tee: { x: 160, y: 505 }, cup: { x: 160, y: 80 },
    segments: [{ x: 160, y: 293, w: 180, h: 510 }],
    green: { cx: 160, cy: 80, r: 48 },
    bunkers: [{ cx: 140, cy: 400, r: 38 }, { cx: 180, cy: 200, r: 38 }], water: [],
    trees: [{ cx: 24, cy: 200, r: 42 }, { cx: 22, cy: 400, r: 44 }, { cx: 296, cy: 200, r: 42 }, { cx: 298, cy: 400, r: 44 }],
    wind: { dx: -0.03, dy: 0, label: 'W 4' },
  },

  // ── 30: TREE ALLEY ────────────────────────────────────────────────────────────
  { name: 'Tree Alley', par: 3,
    tee: { x: 160, y: 505 }, cup: { x: 160, y: 78 },
    segments: [{ x: 160, y: 292, w: 62, h: 510 }],
    green: { cx: 160, cy: 78, r: 40 }, bunkers: [], water: [],
    trees: [
      { cx: 55, cy: 150, r: 50 }, { cx: 50, cy: 290, r: 52 }, { cx: 53, cy: 430, r: 48 }, { cx: 54, cy: 530, r: 44 },
      { cx: 265, cy: 150, r: 50 }, { cx: 270, cy: 290, r: 52 }, { cx: 267, cy: 430, r: 48 }, { cx: 266, cy: 530, r: 44 },
    ],
    wind: { dx: 0.03, dy: -0.01, label: 'NE 3' },
  },

  // ── 31: S-CURVE RIGHT ─────────────────────────────────────────────────────────
  { name: 'S-Curve Right', par: 3,
    tee: { x: 75, y: 515 }, cup: { x: 245, y: 105 },
    segments: [
      { x: 75, y: 440, w: 78, h: 210 },    // x:36-114, y:335-545
      { x: 160, y: 330, w: 210, h: 82 },   // x:55-265, y:289-371
      { x: 245, y: 205, w: 78, h: 250 },   // x:206-284, y:80-330
    ],
    green: { cx: 245, cy: 105, r: 44 },
    bunkers: [{ cx: 75, cy: 370, r: 20 }, { cx: 245, cy: 260, r: 20 }], water: [],
    trees: [{ cx: 14, cy: 450, r: 40 }, { cx: 14, cy: 540, r: 36 }, { cx: 304, cy: 80, r: 38 }, { cx: 302, cy: 155, r: 32 }],
    wind: { dx: -0.02, dy: -0.01, label: 'NW 2' },
  },

  // ── 32: Z-RIGHT ───────────────────────────────────────────────────────────────
  { name: 'Z-Right', par: 3,
    tee: { x: 245, y: 515 }, cup: { x: 75, y: 105 },
    segments: [
      { x: 245, y: 440, w: 78, h: 210 },   // x:206-284, y:335-545
      { x: 160, y: 330, w: 210, h: 82 },   // x:55-265, y:289-371
      { x: 75, y: 205, w: 78, h: 250 },    // x:36-114, y:80-330
    ],
    green: { cx: 75, cy: 105, r: 44 },
    bunkers: [{ cx: 245, cy: 370, r: 20 }, { cx: 75, cy: 260, r: 20 }], water: [],
    trees: [{ cx: 306, cy: 450, r: 40 }, { cx: 304, cy: 540, r: 36 }, { cx: 16, cy: 80, r: 38 }, { cx: 18, cy: 155, r: 32 }],
    wind: { dx: 0.025, dy: 0, label: 'E 3' },
  },

  // ── 33: THE NOTCH ─────────────────────────────────────────────────────────────
  { name: 'The Notch', par: 3,
    tee: { x: 160, y: 510 }, cup: { x: 160, y: 85 },
    segments: [
      { x: 160, y: 445, w: 180, h: 210 },  // wide bottom, y:340-550
      { x: 160, y: 290, w: 58, h: 210 },   // narrow neck, y:185-395
      { x: 160, y: 135, w: 180, h: 150 },  // wide top, y:60-210
    ],
    green: { cx: 160, cy: 85, r: 46 },
    bunkers: [{ cx: 110, cy: 455, r: 24 }, { cx: 210, cy: 455, r: 24 }, { cx: 110, cy: 145, r: 22 }, { cx: 210, cy: 145, r: 22 }],
    water: [],
    trees: [{ cx: 24, cy: 460, r: 44 }, { cx: 296, cy: 460, r: 44 }, { cx: 26, cy: 145, r: 40 }, { cx: 294, cy: 145, r: 40 }],
    wind: { dx: 0.02, dy: -0.015, label: 'NE 2' },
  },

  // ── 34: THE FORK ──────────────────────────────────────────────────────────────
  { name: 'The Fork', par: 3,
    tee: { x: 160, y: 510 }, cup: { x: 40, y: 212 },
    segments: [
      { x: 160, y: 375, w: 76, h: 330 },   // shaft, top y:210
      { x: 160, y: 212, w: 260, h: 78 },   // wide arm, x:30-290
    ],
    green: { cx: 40, cy: 212, r: 44 },
    bunkers: [{ cx: 160, cy: 300, r: 22 }, { cx: 250, cy: 212, r: 24 }], water: [],
    trees: [{ cx: 10, cy: 480, r: 36 }, { cx: 310, cy: 480, r: 36 }, { cx: 308, cy: 212, r: 44 }],
    wind: { dx: 0.02, dy: 0, label: 'E 2' },
  },

  // ── 35: CROSSFIRE ─────────────────────────────────────────────────────────────
  { name: 'Crossfire', par: 3,
    tee: { x: 160, y: 505 }, cup: { x: 160, y: 80 },
    segments: [{ x: 160, y: 293, w: 130, h: 510 }],
    green: { cx: 160, cy: 80, r: 46 },
    bunkers: [{ cx: 148, cy: 380, r: 22 }, { cx: 172, cy: 200, r: 22 }], water: [],
    trees: [
      { cx: 34, cy: 180, r: 48 }, { cx: 30, cy: 380, r: 50 }, { cx: 32, cy: 520, r: 46 },
      { cx: 286, cy: 180, r: 48 }, { cx: 290, cy: 380, r: 50 }, { cx: 288, cy: 520, r: 46 },
    ],
    wind: { dx: 0.04, dy: -0.03, label: 'NE 5' },
  },

  // ── 36: LONG S ────────────────────────────────────────────────────────────────
  { name: 'Long S', par: 4,
    tee: { x: 240, y: 520 }, cup: { x: 78, y: 100 },
    segments: [
      { x: 240, y: 440, w: 80, h: 220 },   // bottom right, x:200-280, y:330-550
      { x: 155, y: 328, w: 220, h: 82 },   // mid, x:45-265, y:287-369
      { x: 78, y: 195, w: 80, h: 258 },    // top left, x:38-118, y:66-324
    ],
    green: { cx: 78, cy: 100, r: 44 },
    bunkers: [{ cx: 240, cy: 370, r: 22 }, { cx: 155, cy: 328, r: 20 }, { cx: 78, cy: 230, r: 22 }], water: [],
    trees: [{ cx: 308, cy: 330, r: 38 }, { cx: 310, cy: 515, r: 36 }, { cx: 18, cy: 80, r: 40 }, { cx: 16, cy: 210, r: 36 }],
    wind: { dx: -0.02, dy: -0.015, label: 'NW 2' },
  },

  // ── 37: LONG Z ────────────────────────────────────────────────────────────────
  { name: 'Long Z', par: 4,
    tee: { x: 80, y: 520 }, cup: { x: 242, y: 100 },
    segments: [
      { x: 80, y: 440, w: 80, h: 220 },    // bottom left, x:40-120
      { x: 165, y: 328, w: 218, h: 82 },   // mid, x:56-274
      { x: 242, y: 195, w: 80, h: 258 },   // top right, x:202-282
    ],
    green: { cx: 242, cy: 100, r: 44 },
    bunkers: [{ cx: 80, cy: 370, r: 22 }, { cx: 165, cy: 328, r: 20 }, { cx: 242, cy: 230, r: 22 }], water: [],
    trees: [{ cx: 12, cy: 330, r: 38 }, { cx: 10, cy: 515, r: 36 }, { cx: 302, cy: 80, r: 40 }, { cx: 304, cy: 210, r: 36 }],
    wind: { dx: 0.02, dy: -0.015, label: 'NE 2' },
  },

  // ── 38: DOUBLE RIGHT ──────────────────────────────────────────────────────────
  { name: 'Double Right', par: 4,
    tee: { x: 80, y: 520 }, cup: { x: 50, y: 82 },
    segments: [
      { x: 80, y: 430, w: 76, h: 240 },    // x:42-118, y:310-550
      { x: 193, y: 312, w: 228, h: 76 },   // x:79-307, y:274-350
      { x: 260, y: 200, w: 76, h: 240 },   // x:222-298, y:80-320
      { x: 135, y: 82, w: 250, h: 76 },    // x:10-260, y:44-120
    ],
    green: { cx: 50, cy: 82, r: 44 },
    bunkers: [{ cx: 80, cy: 360, r: 20 }, { cx: 260, cy: 250, r: 20 }], water: [],
    trees: [{ cx: 14, cy: 320, r: 36 }, { cx: 12, cy: 540, r: 38 }, { cx: 308, cy: 80, r: 40 }],
    wind: { dx: -0.02, dy: -0.01, label: 'NW 2' },
  },

  // ── 39: DOUBLE LEFT ───────────────────────────────────────────────────────────
  { name: 'Double Left', par: 4,
    tee: { x: 240, y: 520 }, cup: { x: 285, y: 82 },
    segments: [
      { x: 240, y: 430, w: 76, h: 240 },   // x:202-278, y:310-550
      { x: 127, y: 312, w: 228, h: 76 },   // x:13-241, y:274-350
      { x: 60, y: 200, w: 76, h: 240 },    // x:22-98, y:80-320
      { x: 185, y: 82, w: 250, h: 76 },    // x:60-310, y:44-120
    ],
    green: { cx: 285, cy: 82, r: 44 },
    bunkers: [{ cx: 240, cy: 360, r: 20 }, { cx: 60, cy: 250, r: 20 }], water: [],
    trees: [{ cx: 306, cy: 320, r: 36 }, { cx: 308, cy: 540, r: 38 }, { cx: 12, cy: 80, r: 40 }],
    wind: { dx: 0.02, dy: -0.01, label: 'NE 2' },
  },

  // ── 40: U-TURN ────────────────────────────────────────────────────────────────
  { name: 'U-Turn', par: 4,
    tee: { x: 250, y: 515 }, cup: { x: 70, y: 415 },
    segments: [
      { x: 250, y: 305, w: 76, h: 470 },   // right shaft, x:212-288, y:70-540
      { x: 160, y: 72, w: 220, h: 76 },    // top connector, x:50-270, y:34-110
      { x: 70, y: 305, w: 76, h: 470 },    // left shaft, x:32-108, y:70-540
    ],
    green: { cx: 70, cy: 415, r: 44 },
    bunkers: [{ cx: 250, cy: 200, r: 22 }, { cx: 70, cy: 200, r: 22 }], water: [],
    trees: [{ cx: 308, cy: 515, r: 36 }, { cx: 12, cy: 515, r: 36 }],
    wind: { dx: 0.025, dy: -0.015, label: 'NE 3' },
  },

  // ── 41: BUNKER CITY ───────────────────────────────────────────────────────────
  { name: 'Bunker City', par: 4,
    tee: { x: 160, y: 510 }, cup: { x: 160, y: 78 },
    segments: [{ x: 160, y: 294, w: 210, h: 510 }],
    green: { cx: 160, cy: 78, r: 48 },
    bunkers: [
      { cx: 120, cy: 440, r: 26 }, { cx: 200, cy: 380, r: 24 }, { cx: 115, cy: 305, r: 26 },
      { cx: 205, cy: 240, r: 24 }, { cx: 120, cy: 170, r: 24 }, { cx: 200, cy: 115, r: 22 }, { cx: 160, cy: 295, r: 20 },
    ], water: [],
    trees: [{ cx: 18, cy: 200, r: 42 }, { cx: 16, cy: 420, r: 44 }, { cx: 302, cy: 200, r: 42 }, { cx: 304, cy: 420, r: 44 }],
    wind: { dx: -0.03, dy: 0, label: 'W 4' },
  },

  // ── 42: THE KINK ──────────────────────────────────────────────────────────────
  { name: 'The Kink', par: 4,
    tee: { x: 172, y: 510 }, cup: { x: 148, y: 80 },
    segments: [
      { x: 172, y: 420, w: 100, h: 280 },  // lower, x:122-222, y:280-560
      { x: 148, y: 150, w: 100, h: 280 },  // upper, x:98-198, y:10-290
    ],
    green: { cx: 148, cy: 80, r: 44 },
    bunkers: [{ cx: 160, cy: 420, r: 22 }, { cx: 155, cy: 180, r: 22 }], water: [],
    trees: [{ cx: 48, cy: 300, r: 48 }, { cx: 272, cy: 300, r: 48 }],
    wind: { dx: 0.02, dy: -0.01, label: 'NE 2' },
  },

  // ── 43: TRIPLE THREAT ─────────────────────────────────────────────────────────
  { name: 'Triple Threat', par: 4,
    tee: { x: 160, y: 510 }, cup: { x: 160, y: 80 },
    segments: [{ x: 160, y: 294, w: 190, h: 510 }],
    green: { cx: 160, cy: 80, r: 46 },
    bunkers: [{ cx: 130, cy: 430, r: 32 }, { cx: 190, cy: 295, r: 32 }, { cx: 130, cy: 165, r: 32 }], water: [],
    trees: [
      { cx: 30, cy: 200, r: 46 }, { cx: 28, cy: 420, r: 48 }, { cx: 30, cy: 530, r: 44 },
      { cx: 290, cy: 200, r: 46 }, { cx: 292, cy: 420, r: 48 }, { cx: 290, cy: 530, r: 44 },
    ],
    wind: { dx: 0.03, dy: -0.02, label: 'NE 4' },
  },

  // ── 44: FOREST RUN ────────────────────────────────────────────────────────────
  { name: 'Forest Run', par: 4,
    tee: { x: 160, y: 505 }, cup: { x: 160, y: 78 },
    segments: [{ x: 160, y: 292, w: 74, h: 510 }],
    green: { cx: 160, cy: 78, r: 42 },
    bunkers: [{ cx: 155, cy: 430, r: 16 }, { cx: 165, cy: 310, r: 16 }, { cx: 155, cy: 190, r: 16 }], water: [],
    trees: [
      { cx: 48, cy: 100, r: 54 }, { cx: 44, cy: 230, r: 56 }, { cx: 46, cy: 360, r: 56 }, { cx: 48, cy: 480, r: 52 },
      { cx: 272, cy: 100, r: 54 }, { cx: 276, cy: 230, r: 56 }, { cx: 274, cy: 360, r: 56 }, { cx: 272, cy: 480, r: 52 },
      { cx: 14, cy: 165, r: 40 }, { cx: 306, cy: 165, r: 40 },
    ],
    wind: { dx: 0.04, dy: 0, label: 'E 5' },
  },

  // ── 45: TIGHT HOOK ────────────────────────────────────────────────────────────
  { name: 'Tight Hook', par: 4,
    tee: { x: 75, y: 510 }, cup: { x: 290, y: 172 },
    segments: [
      { x: 75, y: 355, w: 74, h: 370 },    // shaft x:38-112, y:170-540
      { x: 210, y: 172, w: 196, h: 74 },   // arm x:112-308, y:135-209
    ],
    green: { cx: 290, cy: 172, r: 42 },
    bunkers: [{ cx: 75, cy: 235, r: 22 }, { cx: 210, cy: 172, r: 20 }], water: [],
    trees: [{ cx: 14, cy: 185, r: 40 }, { cx: 12, cy: 380, r: 42 }, { cx: 12, cy: 530, r: 38 }, { cx: 310, cy: 88, r: 36 }],
    wind: { dx: -0.025, dy: 0, label: 'W 3' },
  },

  // ── 46: MOUNTAIN PATH ─────────────────────────────────────────────────────────
  { name: 'Mountain Path', par: 4,
    tee: { x: 240, y: 515 }, cup: { x: 75, y: 100 },
    segments: [
      { x: 240, y: 445, w: 76, h: 210 },   // bottom right
      { x: 155, y: 330, w: 218, h: 82 },   // mid
      { x: 75, y: 195, w: 76, h: 248 },    // top left
    ],
    green: { cx: 75, cy: 100, r: 44 },
    bunkers: [{ cx: 240, cy: 370, r: 22 }, { cx: 155, cy: 330, r: 24 }, { cx: 75, cy: 225, r: 22 }], water: [],
    trees: [{ cx: 308, cy: 340, r: 38 }, { cx: 310, cy: 520, r: 36 }, { cx: 16, cy: 78, r: 38 }, { cx: 18, cy: 220, r: 34 }],
    wind: { dx: -0.03, dy: -0.02, label: 'NW 4' },
  },

  // ── 47: GRAND TOUR ────────────────────────────────────────────────────────────
  { name: 'Grand Tour', par: 4,
    tee: { x: 160, y: 510 }, cup: { x: 160, y: 78 },
    segments: [{ x: 160, y: 294, w: 100, h: 510 }],
    green: { cx: 160, cy: 78, r: 44 },
    bunkers: [
      { cx: 148, cy: 460, r: 20 }, { cx: 172, cy: 380, r: 20 }, { cx: 148, cy: 300, r: 20 },
      { cx: 172, cy: 220, r: 20 }, { cx: 148, cy: 145, r: 20 },
    ], water: [],
    trees: [
      { cx: 38, cy: 150, r: 44 }, { cx: 36, cy: 350, r: 46 }, { cx: 40, cy: 510, r: 42 },
      { cx: 282, cy: 150, r: 44 }, { cx: 284, cy: 350, r: 46 }, { cx: 280, cy: 510, r: 42 },
    ],
    wind: { dx: 0.035, dy: -0.025, label: 'NE 4' },
  },

  // ── 48: WINDING ROAD ──────────────────────────────────────────────────────────
  { name: 'Winding Road', par: 4,
    tee: { x: 78, y: 520 }, cup: { x: 242, y: 98 },
    segments: [
      { x: 78, y: 445, w: 80, h: 220 },    // x:38-118, y:335-555
      { x: 162, y: 330, w: 214, h: 82 },   // x:55-269, y:289-371
      { x: 242, y: 195, w: 80, h: 258 },   // x:202-282, y:66-324
    ],
    green: { cx: 242, cy: 98, r: 44 },
    bunkers: [{ cx: 78, cy: 350, r: 22 }, { cx: 162, cy: 330, r: 26 }, { cx: 242, cy: 235, r: 22 }], water: [],
    trees: [{ cx: 12, cy: 350, r: 40 }, { cx: 14, cy: 535, r: 36 }, { cx: 304, cy: 80, r: 40 }, { cx: 302, cy: 200, r: 36 }],
    wind: { dx: 0.025, dy: -0.015, label: 'NE 3' },
  },

  // ── 49: THE EPIC ──────────────────────────────────────────────────────────────
  { name: 'The Epic', par: 5,
    tee: { x: 80, y: 520 }, cup: { x: 40, y: 82 },
    segments: [
      { x: 80, y: 430, w: 76, h: 240 },    // x:42-118, y:310-550
      { x: 194, y: 312, w: 228, h: 76 },   // x:80-308, y:274-350
      { x: 252, y: 200, w: 76, h: 240 },   // x:214-290, y:80-320
      { x: 128, y: 82, w: 248, h: 76 },    // x:4-252, y:44-120
    ],
    green: { cx: 40, cy: 82, r: 44 },
    bunkers: [{ cx: 80, cy: 365, r: 20 }, { cx: 252, cy: 240, r: 20 }], water: [],
    trees: [{ cx: 12, cy: 320, r: 36 }, { cx: 12, cy: 545, r: 38 }, { cx: 308, cy: 80, r: 40 }, { cx: 310, cy: 200, r: 36 }],
    wind: { dx: -0.02, dy: -0.015, label: 'NW 2' },
  },

  // ── 50: DOUBLE S ──────────────────────────────────────────────────────────────
  { name: 'Double S', par: 5,
    tee: { x: 240, y: 520 }, cup: { x: 295, y: 82 },
    segments: [
      { x: 240, y: 430, w: 76, h: 240 },   // x:202-278, y:310-550
      { x: 126, y: 312, w: 228, h: 76 },   // x:12-240, y:274-350
      { x: 68, y: 200, w: 76, h: 240 },    // x:30-106, y:80-320
      { x: 192, y: 82, w: 248, h: 76 },    // x:68-316, y:44-120
    ],
    green: { cx: 295, cy: 82, r: 44 },
    bunkers: [{ cx: 240, cy: 365, r: 20 }, { cx: 68, cy: 240, r: 20 }], water: [],
    trees: [{ cx: 308, cy: 320, r: 36 }, { cx: 310, cy: 545, r: 38 }, { cx: 12, cy: 80, r: 40 }, { cx: 10, cy: 200, r: 36 }],
    wind: { dx: 0.02, dy: -0.015, label: 'NE 2' },
  },

  // ── 51: LONG MARCH ────────────────────────────────────────────────────────────
  { name: 'Long March', par: 5,
    tee: { x: 160, y: 510 }, cup: { x: 160, y: 78 },
    segments: [{ x: 160, y: 294, w: 70, h: 510 }],
    green: { cx: 160, cy: 78, r: 40 },
    bunkers: [
      { cx: 152, cy: 450, r: 18 }, { cx: 168, cy: 370, r: 18 }, { cx: 152, cy: 295, r: 18 },
      { cx: 168, cy: 220, r: 18 }, { cx: 152, cy: 150, r: 18 }, { cx: 168, cy: 108, r: 14 },
    ], water: [],
    trees: [
      { cx: 44, cy: 130, r: 50 }, { cx: 42, cy: 280, r: 52 }, { cx: 46, cy: 430, r: 50 }, { cx: 44, cy: 530, r: 44 },
      { cx: 276, cy: 130, r: 50 }, { cx: 278, cy: 280, r: 52 }, { cx: 274, cy: 430, r: 50 }, { cx: 276, cy: 530, r: 44 },
    ],
    wind: { dx: 0.04, dy: -0.03, label: 'NE 5' },
  },

  // ── 52: THE LOOP ──────────────────────────────────────────────────────────────
  { name: 'The Loop', par: 5,
    tee: { x: 250, y: 510 }, cup: { x: 70, y: 400 },
    segments: [
      { x: 250, y: 300, w: 76, h: 480 },   // right shaft, x:212-288, y:60-540
      { x: 160, y: 62, w: 220, h: 76 },    // top connector, x:50-270, y:24-100
      { x: 70, y: 300, w: 76, h: 480 },    // left shaft, x:32-108, y:60-540
    ],
    green: { cx: 70, cy: 400, r: 44 },
    bunkers: [{ cx: 250, cy: 190, r: 22 }, { cx: 70, cy: 190, r: 22 }, { cx: 160, cy: 62, r: 18 }], water: [],
    trees: [{ cx: 310, cy: 510, r: 36 }, { cx: 14, cy: 510, r: 36 }],
    wind: { dx: 0.03, dy: -0.02, label: 'NE 4' },
  },

  // ── 53: ZIGZAG ────────────────────────────────────────────────────────────────
  { name: 'Zigzag', par: 5,
    tee: { x: 80, y: 520 }, cup: { x: 45, y: 87 },
    segments: [
      { x: 80, y: 445, w: 76, h: 220 },    // x:42-118, y:335-555
      { x: 194, y: 337, w: 228, h: 76 },   // x:80-308, y:299-375
      { x: 250, y: 215, w: 76, h: 260 },   // x:212-288, y:85-345
      { x: 125, y: 87, w: 250, h: 76 },    // x:0-250, y:49-125
    ],
    green: { cx: 45, cy: 87, r: 42 },
    bunkers: [{ cx: 80, cy: 375, r: 20 }, { cx: 250, cy: 265, r: 20 }], water: [],
    trees: [{ cx: 12, cy: 348, r: 38 }, { cx: 14, cy: 540, r: 36 }, { cx: 308, cy: 82, r: 40 }],
    wind: { dx: -0.025, dy: -0.015, label: 'NW 3' },
  },

  // ── 54: THE JOURNEY ───────────────────────────────────────────────────────────
  { name: 'The Journey', par: 5,
    tee: { x: 78, y: 515 }, cup: { x: 285, y: 102 },
    segments: [
      { x: 78, y: 335, w: 78, h: 470 },    // long shaft, x:39-117, y:100-570
      { x: 210, y: 102, w: 186, h: 78 },   // arm, x:117-303, y:63-141
    ],
    green: { cx: 285, cy: 102, r: 44 },
    bunkers: [{ cx: 78, cy: 430, r: 22 }, { cx: 78, cy: 250, r: 22 }, { cx: 78, cy: 165, r: 20 }, { cx: 210, cy: 102, r: 20 }],
    water: [],
    trees: [{ cx: 14, cy: 200, r: 40 }, { cx: 12, cy: 400, r: 42 }, { cx: 12, cy: 540, r: 38 }, { cx: 308, cy: 50, r: 36 }],
    wind: { dx: -0.03, dy: -0.02, label: 'NW 4' },
  },

  // ── 55: GRAND CANYON ──────────────────────────────────────────────────────────
  { name: 'Grand Canyon', par: 5,
    tee: { x: 160, y: 510 }, cup: { x: 160, y: 78 },
    segments: [{ x: 160, y: 294, w: 48, h: 510 }],
    green: { cx: 160, cy: 78, r: 36 },
    bunkers: [{ cx: 157, cy: 400, r: 12 }, { cx: 163, cy: 290, r: 12 }, { cx: 157, cy: 180, r: 12 }], water: [],
    trees: [
      { cx: 42, cy: 120, r: 56 }, { cx: 38, cy: 280, r: 58 }, { cx: 40, cy: 440, r: 56 }, { cx: 42, cy: 535, r: 50 },
      { cx: 278, cy: 120, r: 56 }, { cx: 282, cy: 280, r: 58 }, { cx: 280, cy: 440, r: 56 }, { cx: 278, cy: 535, r: 50 },
    ],
    wind: { dx: 0.035, dy: 0, label: 'E 4' },
  },

  // ── 56: MARATHON ──────────────────────────────────────────────────────────────
  { name: 'Marathon', par: 5,
    tee: { x: 242, y: 520 }, cup: { x: 75, y: 98 },
    segments: [
      { x: 242, y: 440, w: 90, h: 230 },   // x:197-287, y:325-555
      { x: 155, y: 322, w: 226, h: 92 },   // x:42-268, y:276-368
      { x: 75, y: 190, w: 90, h: 270 },    // x:30-120, y:55-325
    ],
    green: { cx: 75, cy: 98, r: 46 },
    bunkers: [{ cx: 242, cy: 360, r: 24 }, { cx: 155, cy: 322, r: 26 }, { cx: 75, cy: 220, r: 24 }], water: [],
    trees: [{ cx: 310, cy: 325, r: 36 }, { cx: 312, cy: 540, r: 34 }, { cx: 14, cy: 60, r: 38 }, { cx: 12, cy: 205, r: 36 }],
    wind: { dx: -0.025, dy: -0.015, label: 'NW 3' },
  },

  // ── 57: SWITCHBACK ────────────────────────────────────────────────────────────
  { name: 'Switchback', par: 5,
    tee: { x: 245, y: 525 }, cup: { x: 72, y: 80 },
    segments: [
      { x: 245, y: 435, w: 76, h: 260 },   // x:207-283, y:305-565
      { x: 155, y: 308, w: 224, h: 80 },   // x:43-267, y:268-348
      { x: 72, y: 175, w: 76, h: 280 },    // x:34-110, y:35-315
    ],
    green: { cx: 72, cy: 80, r: 44 },
    bunkers: [{ cx: 245, cy: 365, r: 22 }, { cx: 155, cy: 308, r: 24 }, { cx: 72, cy: 220, r: 22 }], water: [],
    trees: [{ cx: 310, cy: 305, r: 36 }, { cx: 312, cy: 540, r: 34 }, { cx: 14, cy: 42, r: 38 }, { cx: 12, cy: 230, r: 36 }],
    wind: { dx: -0.03, dy: -0.02, label: 'NW 4' },
  },

  // ── 58: SERPENTINE ────────────────────────────────────────────────────────────
  { name: 'Serpentine', par: 5,
    tee: { x: 240, y: 515 }, cup: { x: 76, y: 105 },
    segments: [
      { x: 240, y: 445, w: 74, h: 220 },   // x:203-277, y:335-555
      { x: 157, y: 332, w: 208, h: 76 },   // x:53-261, y:294-370
      { x: 76, y: 200, w: 74, h: 268 },    // x:39-113, y:66-334
    ],
    green: { cx: 76, cy: 105, r: 42 },
    bunkers: [{ cx: 240, cy: 365, r: 20 }, { cx: 157, cy: 332, r: 22 }, { cx: 76, cy: 240, r: 20 }], water: [],
    trees: [{ cx: 308, cy: 338, r: 36 }, { cx: 310, cy: 530, r: 34 }, { cx: 14, cy: 74, r: 38 }, { cx: 12, cy: 220, r: 34 }],
    wind: { dx: -0.03, dy: -0.02, label: 'NW 4' },
  },

  // ── 59: THE ODYSSEY ───────────────────────────────────────────────────────────
  { name: 'The Odyssey', par: 6,
    tee: { x: 80, y: 530 }, cup: { x: 45, y: 73 },
    segments: [
      { x: 80, y: 450, w: 80, h: 230 },    // x:40-120, y:335-565
      { x: 196, y: 338, w: 234, h: 80 },   // x:79-313, y:298-378
      { x: 254, y: 205, w: 80, h: 268 },   // x:214-294, y:71-339
      { x: 130, y: 73, w: 248, h: 80 },    // x:6-254, y:33-113
    ],
    green: { cx: 45, cy: 73, r: 44 },
    bunkers: [{ cx: 80, cy: 380, r: 22 }, { cx: 254, cy: 265, r: 24 }, { cx: 130, cy: 73, r: 18 }], water: [],
    trees: [{ cx: 12, cy: 340, r: 36 }, { cx: 10, cy: 550, r: 38 }, { cx: 312, cy: 75, r: 38 }, { cx: 312, cy: 215, r: 34 }],
    wind: { dx: -0.02, dy: -0.015, label: 'NW 2' },
  },

  // ── 60: VOLCANO RUN ───────────────────────────────────────────────────────────
  { name: 'Volcano Run', par: 6,
    tee: { x: 160, y: 510 }, cup: { x: 160, y: 78 },
    segments: [{ x: 160, y: 294, w: 220, h: 510 }],
    green: { cx: 160, cy: 78, r: 50 },
    bunkers: [
      { cx: 110, cy: 450, r: 28 }, { cx: 210, cy: 380, r: 28 }, { cx: 115, cy: 305, r: 26 },
      { cx: 205, cy: 235, r: 26 }, { cx: 110, cy: 165, r: 26 }, { cx: 205, cy: 108, r: 24 },
      { cx: 160, cy: 290, r: 30 }, { cx: 160, cy: 420, r: 22 },
    ], water: [],
    trees: [{ cx: 12, cy: 200, r: 44 }, { cx: 10, cy: 420, r: 46 }, { cx: 308, cy: 200, r: 44 }, { cx: 310, cy: 420, r: 46 }],
    wind: { dx: -0.04, dy: 0, label: 'W 5' },
  },

  // ── 61: MONSTER S ─────────────────────────────────────────────────────────────
  { name: 'Monster S', par: 6,
    tee: { x: 245, y: 530 }, cup: { x: 72, y: 90 },
    segments: [
      { x: 245, y: 445, w: 80, h: 240 },   // x:205-285, y:325-565
      { x: 155, y: 325, w: 230, h: 84 },   // x:40-270, y:283-367
      { x: 72, y: 185, w: 80, h: 290 },    // x:32-112, y:40-330
    ],
    green: { cx: 72, cy: 90, r: 46 },
    bunkers: [{ cx: 245, cy: 365, r: 24 }, { cx: 155, cy: 325, r: 26 }, { cx: 72, cy: 230, r: 24 }, { cx: 105, cy: 130, r: 22 }],
    water: [],
    trees: [{ cx: 310, cy: 325, r: 38 }, { cx: 312, cy: 545, r: 36 }, { cx: 14, cy: 48, r: 40 }, { cx: 12, cy: 240, r: 36 }],
    wind: { dx: -0.03, dy: -0.02, label: 'NW 4' },
  },

  // ── 62: TRUE TEST ─────────────────────────────────────────────────────────────
  { name: 'True Test', par: 6,
    tee: { x: 80, y: 530 }, cup: { x: 48, y: 82 },
    segments: [
      { x: 80, y: 435, w: 80, h: 260 },    // x:40-120, y:305-565
      { x: 194, y: 310, w: 236, h: 80 },   // x:76-312, y:270-350
      { x: 256, y: 200, w: 80, h: 240 },   // x:216-296, y:80-320
      { x: 133, y: 82, w: 254, h: 80 },    // x:6-260, y:42-122
    ],
    green: { cx: 48, cy: 82, r: 44 },
    bunkers: [{ cx: 80, cy: 360, r: 22 }, { cx: 194, cy: 310, r: 24 }, { cx: 256, cy: 250, r: 22 }, { cx: 133, cy: 82, r: 20 }],
    water: [],
    trees: [{ cx: 12, cy: 310, r: 36 }, { cx: 10, cy: 550, r: 38 }, { cx: 312, cy: 82, r: 40 }, { cx: 312, cy: 210, r: 36 }],
    wind: { dx: -0.025, dy: -0.02, label: 'NW 3' },
  },

  // ── 63: THE CIRCUIT ───────────────────────────────────────────────────────────
  { name: 'The Circuit', par: 6,
    tee: { x: 252, y: 515 }, cup: { x: 68, y: 420 },
    segments: [
      { x: 252, y: 300, w: 78, h: 490 },   // right shaft, x:213-291, y:55-545
      { x: 160, y: 57, w: 226, h: 78 },    // top connector, x:47-273, y:18-96
      { x: 68, y: 300, w: 78, h: 490 },    // left shaft, x:29-107, y:55-545
    ],
    green: { cx: 68, cy: 420, r: 44 },
    bunkers: [{ cx: 252, cy: 180, r: 24 }, { cx: 252, cy: 360, r: 22 }, { cx: 68, cy: 180, r: 24 }, { cx: 68, cy: 360, r: 22 }],
    water: [],
    trees: [{ cx: 312, cy: 510, r: 36 }, { cx: 10, cy: 510, r: 36 }],
    wind: { dx: 0.03, dy: -0.02, label: 'NE 4' },
  },

  // ── 64: INFINITE ──────────────────────────────────────────────────────────────
  { name: 'Infinite', par: 7,
    tee: { x: 78, y: 540 }, cup: { x: 48, y: 62 },
    segments: [
      { x: 78, y: 445, w: 80, h: 250 },    // x:38-118, y:320-570
      { x: 196, y: 322, w: 240, h: 82 },   // x:76-316, y:281-363
      { x: 256, y: 200, w: 80, h: 280 },   // x:216-296, y:60-340
      { x: 134, y: 62, w: 248, h: 80 },    // x:10-258, y:22-102
    ],
    green: { cx: 48, cy: 62, r: 44 },
    bunkers: [{ cx: 78, cy: 370, r: 22 }, { cx: 256, cy: 260, r: 24 }, { cx: 134, cy: 62, r: 18 }], water: [],
    trees: [{ cx: 12, cy: 325, r: 36 }, { cx: 10, cy: 555, r: 38 }, { cx: 314, cy: 65, r: 38 }, { cx: 314, cy: 210, r: 34 }],
    wind: { dx: -0.03, dy: -0.025, label: 'NW 4' },
  },

  // ── 65: HERITAGE ──────────────────────────────────────────────────────────────
  { name: 'Heritage', par: 7,
    tee: { x: 80, y: 545 }, cup: { x: 50, y: 62 },
    segments: [
      { x: 80, y: 440, w: 100, h: 270 },   // x:30-130, y:305-575
      { x: 192, y: 310, w: 234, h: 100 },  // x:75-309, y:260-360
      { x: 248, y: 195, w: 100, h: 270 },  // x:198-298, y:60-330
      { x: 134, y: 62, w: 260, h: 100 },   // x:4-264, y:12-112
    ],
    green: { cx: 50, cy: 62, r: 48 },
    bunkers: [{ cx: 80, cy: 370, r: 26 }, { cx: 192, cy: 310, r: 28 }, { cx: 248, cy: 255, r: 26 }, { cx: 134, cy: 62, r: 22 }],
    water: [],
    trees: [{ cx: 10, cy: 310, r: 38 }, { cx: 8, cy: 558, r: 40 }, { cx: 312, cy: 70, r: 40 }, { cx: 314, cy: 210, r: 36 }],
    wind: { dx: -0.03, dy: -0.025, label: 'NW 4' },
  },

  // ── 66: THE MONSTER ───────────────────────────────────────────────────────────
  { name: 'The Monster', par: 8,
    tee: { x: 80, y: 540 }, cup: { x: 68, y: 250 },
    segments: [
      { x: 80, y: 475, w: 78, h: 180 },    // x:41-119, y:385-565
      { x: 194, y: 387, w: 236, h: 78 },   // x:76-312, y:348-426
      { x: 255, y: 270, w: 78, h: 270 },   // x:216-294, y:135-405
      { x: 145, y: 137, w: 270, h: 78 },   // x:10-280, y:98-176
      { x: 68, y: 230, w: 78, h: 210 },    // x:29-107, y:125-335
    ],
    green: { cx: 68, cy: 250, r: 44 },
    bunkers: [{ cx: 80, cy: 420, r: 20 }, { cx: 255, cy: 310, r: 22 }, { cx: 145, cy: 137, r: 18 }], water: [],
    trees: [{ cx: 12, cy: 395, r: 36 }, { cx: 12, cy: 555, r: 38 }, { cx: 310, cy: 140, r: 36 }, { cx: 312, cy: 420, r: 34 }],
    wind: { dx: -0.03, dy: -0.02, label: 'NW 4' },
  },

  // ── 67: IRONMAN ───────────────────────────────────────────────────────────────
  { name: 'Ironman', par: 8,
    tee: { x: 245, y: 535 }, cup: { x: 250, y: 300 },
    segments: [
      { x: 245, y: 470, w: 78, h: 190 },   // x:206-284, y:375-565
      { x: 125, y: 377, w: 248, h: 78 },   // x:1-249, y:338-416
      { x: 68, y: 260, w: 78, h: 280 },    // x:29-107, y:120-400
      { x: 192, y: 122, w: 248, h: 78 },   // x:68-316, y:83-161
      { x: 250, y: 220, w: 78, h: 220 },   // x:211-289, y:110-330
    ],
    green: { cx: 250, cy: 300, r: 44 },
    bunkers: [{ cx: 245, cy: 410, r: 20 }, { cx: 68, cy: 200, r: 22 }, { cx: 192, cy: 122, r: 18 }], water: [],
    trees: [{ cx: 308, cy: 385, r: 36 }, { cx: 308, cy: 550, r: 38 }, { cx: 10, cy: 125, r: 36 }, { cx: 10, cy: 415, r: 34 }],
    wind: { dx: 0.03, dy: -0.02, label: 'NE 4' },
  },

  // ── 68: FINAL BOSS ────────────────────────────────────────────────────────────
  { name: 'Final Boss', par: 9,
    tee: { x: 80, y: 555 }, cup: { x: 68, y: 265 },
    segments: [
      { x: 80, y: 460, w: 82, h: 240 },    // x:39-121, y:340-580
      { x: 198, y: 344, w: 236, h: 82 },   // x:80-316, y:303-385
      { x: 258, y: 220, w: 82, h: 280 },   // x:217-299, y:80-360
      { x: 140, y: 82, w: 280, h: 82 },    // x:0-280, y:41-123
      { x: 68, y: 185, w: 82, h: 210 },    // x:27-109, y:80-290
    ],
    green: { cx: 68, cy: 265, r: 44 },
    bunkers: [
      { cx: 80, cy: 395, r: 22 }, { cx: 198, cy: 344, r: 24 }, { cx: 258, cy: 290, r: 22 },
      { cx: 140, cy: 82, r: 20 }, { cx: 68, cy: 215, r: 22 },
    ], water: [],
    trees: [{ cx: 12, cy: 345, r: 36 }, { cx: 10, cy: 560, r: 38 }, { cx: 314, cy: 85, r: 38 }, { cx: 314, cy: 230, r: 34 }],
    wind: { dx: -0.04, dy: -0.03, label: 'NW 5' },
  },

  // ── 69: BULLET ────────────────────────────────────────────────────────────────
  { name: 'Bullet', par: 2,
    tee: { x: 160, y: 530 }, cup: { x: 160, y: 100 },
    segments: [
      { x: 160, y: 315, w: 64, h: 470 },
    ],
    green: { cx: 160, cy: 100, r: 40 },
    bunkers: [{ cx: 160, cy: 220, r: 20 }],
    water: [],
    trees: [
      { cx: 60, cy: 200, r: 50 }, { cx: 60, cy: 380, r: 50 }, { cx: 60, cy: 530, r: 44 },
      { cx: 260, cy: 200, r: 50 }, { cx: 260, cy: 380, r: 50 }, { cx: 260, cy: 530, r: 44 },
    ],
    wind: { dx: 0.015, dy: -0.01, label: 'NE 2' },
  },

  // ── 70: QUICK DRAW ────────────────────────────────────────────────────────────
  { name: 'Quick Draw', par: 2,
    tee: { x: 80, y: 520 }, cup: { x: 240, y: 100 },
    segments: [
      { x: 160, y: 310, w: 260, h: 480 },
    ],
    green: { cx: 240, cy: 100, r: 42 },
    bunkers: [],
    water: [],
    trees: [
      { cx: 15, cy: 200, r: 44 }, { cx: 15, cy: 400, r: 44 },
      { cx: 305, cy: 200, r: 44 }, { cx: 305, cy: 400, r: 44 },
    ],
    wind: { dx: -0.02, dy: -0.015, label: 'NW 2' },
  },

  // ── 71: NEEDLE ────────────────────────────────────────────────────────────────
  { name: 'Needle', par: 2,
    tee: { x: 160, y: 540 }, cup: { x: 160, y: 90 },
    segments: [
      { x: 160, y: 315, w: 50, h: 490 },
    ],
    green: { cx: 160, cy: 90, r: 38 },
    bunkers: [{ cx: 130, cy: 180, r: 16 }, { cx: 190, cy: 420, r: 16 }],
    water: [],
    trees: [
      { cx: 55, cy: 150, r: 48 }, { cx: 55, cy: 315, r: 48 }, { cx: 55, cy: 490, r: 48 },
      { cx: 265, cy: 150, r: 48 }, { cx: 265, cy: 315, r: 48 }, { cx: 265, cy: 490, r: 48 },
    ],
    wind: { dx: 0.025, dy: 0, label: 'E 3' },
  },

  // ── 72: SPRINT ────────────────────────────────────────────────────────────────
  { name: 'Sprint', par: 2,
    tee: { x: 160, y: 510 }, cup: { x: 160, y: 120 },
    segments: [
      { x: 160, y: 315, w: 80, h: 430 },
    ],
    green: { cx: 160, cy: 120, r: 44 },
    bunkers: [{ cx: 160, cy: 315, r: 22 }],
    water: [],
    trees: [
      { cx: 65, cy: 220, r: 46 }, { cx: 65, cy: 410, r: 46 },
      { cx: 255, cy: 220, r: 46 }, { cx: 255, cy: 410, r: 46 },
    ],
    wind: { dx: -0.015, dy: -0.02, label: 'NW 2' },
  },

  // ── 73: SNIPER ────────────────────────────────────────────────────────────────
  { name: 'Sniper', par: 2,
    tee: { x: 200, y: 525 }, cup: { x: 120, y: 95 },
    segments: [
      { x: 160, y: 310, w: 120, h: 470 },
    ],
    green: { cx: 120, cy: 95, r: 40 },
    bunkers: [{ cx: 200, cy: 400, r: 18 }],
    water: [],
    trees: [
      { cx: 50, cy: 180, r: 46 }, { cx: 50, cy: 400, r: 46 },
      { cx: 270, cy: 180, r: 46 }, { cx: 270, cy: 400, r: 46 },
    ],
    wind: { dx: 0.03, dy: -0.02, label: 'NE 3' },
  },

  // ── 74: THE BEND ──────────────────────────────────────────────────────────────
  { name: 'The Bend', par: 3,
    tee: { x: 80, y: 530 }, cup: { x: 240, y: 110 },
    segments: [
      { x: 80, y: 390, w: 76, h: 310 },    // x:42-118, y:235-545
      { x: 185, y: 237, w: 218, h: 76 },   // x:76-294, y:199-275
      { x: 240, y: 155, w: 76, h: 162 },   // x:202-278, y:74-236
    ],
    green: { cx: 240, cy: 110, r: 44 },
    bunkers: [{ cx: 160, cy: 237, r: 20 }],
    water: [],
    trees: [
      { cx: 20, cy: 390, r: 38 }, { cx: 140, cy: 390, r: 38 },
      { cx: 185, cy: 160, r: 38 }, { cx: 185, cy: 320, r: 38 },
      { cx: 310, cy: 110, r: 40 },
    ],
    wind: { dx: 0.02, dy: -0.015, label: 'NE 2' },
  },

  // ── 75: CLIFF WALK ────────────────────────────────────────────────────────────
  { name: 'Cliff Walk', par: 3,
    tee: { x: 260, y: 520 }, cup: { x: 80, y: 100 },
    segments: [
      { x: 260, y: 390, w: 76, h: 300 },   // x:222-298, y:240-540
      { x: 155, y: 243, w: 218, h: 76 },   // x:46-264, y:205-281
      { x: 80, y: 155, w: 76, h: 178 },    // x:42-118, y:66-244
    ],
    green: { cx: 80, cy: 100, r: 44 },
    bunkers: [{ cx: 260, cy: 300, r: 20 }, { cx: 100, cy: 243, r: 18 }],
    water: [],
    trees: [
      { cx: 10, cy: 100, r: 38 }, { cx: 10, cy: 390, r: 38 },
      { cx: 310, cy: 100, r: 38 }, { cx: 310, cy: 390, r: 38 },
    ],
    wind: { dx: -0.025, dy: -0.01, label: 'NW 3' },
  },

  // ── 76: RIVER CROSS ───────────────────────────────────────────────────────────
  { name: 'River Cross', par: 3,
    tee: { x: 160, y: 530 }, cup: { x: 160, y: 100 },
    segments: [
      { x: 160, y: 430, w: 70, h: 220 },   // x:125-195, y:320-540
      { x: 160, y: 290, w: 160, h: 80 },   // x:80-240, y:250-330
      { x: 160, y: 180, w: 70, h: 180 },   // x:125-195, y:90-270
    ],
    green: { cx: 160, cy: 100, r: 42 },
    bunkers: [{ cx: 200, cy: 290, r: 18 }, { cx: 120, cy: 290, r: 18 }],
    water: [],
    trees: [
      { cx: 50, cy: 430, r: 44 }, { cx: 270, cy: 430, r: 44 },
      { cx: 50, cy: 180, r: 44 }, { cx: 270, cy: 180, r: 44 },
    ],
    wind: { dx: 0.03, dy: 0, label: 'E 3' },
  },

  // ── 77: ZIGZAG ────────────────────────────────────────────────────────────────
  { name: 'Zigzag', par: 3,
    tee: { x: 80, y: 530 }, cup: { x: 240, y: 100 },
    segments: [
      { x: 80, y: 440, w: 76, h: 220 },    // x:42-118, y:330-550
      { x: 190, y: 333, w: 220, h: 76 },   // x:80-300, y:295-371
      { x: 240, y: 210, w: 76, h: 248 },   // x:202-278, y:86-334
    ],
    green: { cx: 240, cy: 100, r: 44 },
    bunkers: [{ cx: 240, cy: 333, r: 20 }],
    water: [],
    trees: [
      { cx: 15, cy: 440, r: 38 }, { cx: 15, cy: 200, r: 38 },
      { cx: 305, cy: 440, r: 38 }, { cx: 305, cy: 200, r: 38 },
    ],
    wind: { dx: -0.02, dy: -0.02, label: 'NW 3' },
  },

  // ── 78: LIGHTHOUSE ────────────────────────────────────────────────────────────
  { name: 'Lighthouse', par: 3,
    tee: { x: 160, y: 540 }, cup: { x: 80, y: 80 },
    segments: [
      { x: 160, y: 420, w: 72, h: 260 },   // x:124-196, y:290-550
      { x: 105, y: 293, w: 182, h: 72 },   // x:14-196, y:257-329
      { x: 80, y: 180, w: 72, h: 202 },    // x:44-116, y:79-281
    ],
    green: { cx: 80, cy: 80, r: 44 },
    bunkers: [{ cx: 80, cy: 270, r: 20 }],
    water: [],
    trees: [
      { cx: 15, cy: 420, r: 40 }, { cx: 305, cy: 420, r: 40 },
      { cx: 305, cy: 160, r: 40 }, { cx: 15, cy: 80, r: 36 },
    ],
    wind: { dx: 0.025, dy: -0.02, label: 'NE 3' },
  },

  // ── 79: DRAGON SPINE ──────────────────────────────────────────────────────────
  { name: 'Dragon Spine', par: 3,
    tee: { x: 240, y: 530 }, cup: { x: 80, y: 120 },
    segments: [
      { x: 240, y: 420, w: 72, h: 240 },   // x:204-276, y:300-540
      { x: 155, y: 303, w: 186, h: 72 },   // x:62-248, y:267-339
      { x: 80, y: 192, w: 72, h: 226 },    // x:44-116, y:79-305
    ],
    green: { cx: 80, cy: 120, r: 44 },
    bunkers: [{ cx: 155, cy: 303, r: 22 }, { cx: 80, cy: 303, r: 18 }],
    water: [],
    trees: [
      { cx: 310, cy: 530, r: 38 }, { cx: 310, cy: 300, r: 38 },
      { cx: 14, cy: 530, r: 38 }, { cx: 14, cy: 192, r: 38 },
    ],
    wind: { dx: -0.03, dy: -0.01, label: 'NW 4' },
  },

  // ── 80: BOOMERANG ─────────────────────────────────────────────────────────────
  { name: 'Boomerang', par: 3,
    tee: { x: 80, y: 500 }, cup: { x: 80, y: 130 },
    segments: [
      { x: 80, y: 390, w: 72, h: 260 },    // x:44-116, y:260-520
      { x: 185, y: 263, w: 210, h: 72 },   // x:80-290, y:227-299
      { x: 80, y: 195, w: 72, h: 142 },    // x:44-116, y:124-266
    ],
    green: { cx: 80, cy: 130, r: 44 },
    bunkers: [{ cx: 240, cy: 263, r: 20 }],
    water: [],
    trees: [
      { cx: 14, cy: 390, r: 38 }, { cx: 14, cy: 195, r: 38 },
      { cx: 305, cy: 390, r: 38 }, { cx: 305, cy: 130, r: 38 },
    ],
    wind: { dx: 0.015, dy: -0.025, label: 'NE 2' },
  },

  // ── 81: S-CURVE ───────────────────────────────────────────────────────────────
  { name: 'S-Curve', par: 3,
    tee: { x: 100, y: 520 }, cup: { x: 220, y: 100 },
    segments: [
      { x: 100, y: 420, w: 72, h: 240 },   // x:64-136, y:300-540
      { x: 160, y: 303, w: 192, h: 72 },   // x:64-256, y:267-339
      { x: 220, y: 192, w: 72, h: 228 },   // x:184-256, y:78-306
    ],
    green: { cx: 220, cy: 100, r: 44 },
    bunkers: [{ cx: 100, cy: 303, r: 20 }, { cx: 220, cy: 303, r: 20 }],
    water: [],
    trees: [
      { cx: 20, cy: 200, r: 40 }, { cx: 310, cy: 400, r: 40 },
      { cx: 310, cy: 150, r: 40 }, { cx: 20, cy: 520, r: 40 },
    ],
    wind: { dx: 0.02, dy: -0.015, label: 'NE 3' },
  },

  // ── 82: CANYON RUN ────────────────────────────────────────────────────────────
  { name: 'Canyon Run', par: 3,
    tee: { x: 160, y: 545 }, cup: { x: 160, y: 80 },
    segments: [
      { x: 160, y: 315, w: 56, h: 490 },
    ],
    green: { cx: 160, cy: 80, r: 40 },
    bunkers: [{ cx: 145, cy: 200, r: 16 }, { cx: 175, cy: 430, r: 16 }],
    water: [],
    trees: [
      { cx: 58, cy: 160, r: 46 }, { cx: 58, cy: 315, r: 46 }, { cx: 58, cy: 470, r: 46 },
      { cx: 262, cy: 160, r: 46 }, { cx: 262, cy: 315, r: 46 }, { cx: 262, cy: 470, r: 46 },
    ],
    wind: { dx: -0.02, dy: -0.03, label: 'NW 3' },
  },

  // ── 83: SWITCHBACK ────────────────────────────────────────────────────────────
  { name: 'Switchback', par: 3,
    tee: { x: 240, y: 520 }, cup: { x: 80, y: 100 },
    segments: [
      { x: 240, y: 430, w: 72, h: 220 },   // x:204-276, y:320-540
      { x: 155, y: 323, w: 186, h: 72 },   // x:62-248, y:287-359
      { x: 80, y: 200, w: 72, h: 264 },    // x:44-116, y:68-332
    ],
    green: { cx: 80, cy: 100, r: 44 },
    bunkers: [{ cx: 240, cy: 323, r: 20 }, { cx: 80, cy: 323, r: 18 }],
    water: [],
    trees: [
      { cx: 310, cy: 430, r: 38 }, { cx: 310, cy: 200, r: 38 },
      { cx: 15, cy: 100, r: 36 }, { cx: 15, cy: 430, r: 38 },
    ],
    wind: { dx: -0.025, dy: -0.02, label: 'NW 3' },
  },

  // ── 84: DOG LEG LEFT ──────────────────────────────────────────────────────────
  { name: 'Dog Leg Left', par: 4,
    tee: { x: 240, y: 530 }, cup: { x: 80, y: 130 },
    segments: [
      { x: 240, y: 430, w: 80, h: 240 },   // x:200-280, y:310-550
      { x: 155, y: 313, w: 250, h: 80 },   // x:30-280, y:273-353
      { x: 80, y: 200, w: 80, h: 240 },    // x:40-120, y:80-320
    ],
    green: { cx: 80, cy: 130, r: 44 },
    bunkers: [{ cx: 100, cy: 313, r: 22 }, { cx: 240, cy: 420, r: 20 }],
    water: [],
    trees: [
      { cx: 310, cy: 430, r: 40 }, { cx: 310, cy: 200, r: 40 },
      { cx: 14, cy: 430, r: 40 }, { cx: 14, cy: 130, r: 40 },
    ],
    wind: { dx: -0.02, dy: -0.02, label: 'NW 3' },
  },

  // ── 85: DOG LEG RIGHT ─────────────────────────────────────────────────────────
  { name: 'Dog Leg Right', par: 4,
    tee: { x: 80, y: 530 }, cup: { x: 240, y: 130 },
    segments: [
      { x: 80, y: 430, w: 80, h: 240 },    // x:40-120, y:310-550
      { x: 165, y: 313, w: 250, h: 80 },   // x:40-290, y:273-353
      { x: 240, y: 200, w: 80, h: 240 },   // x:200-280, y:80-320
    ],
    green: { cx: 240, cy: 130, r: 44 },
    bunkers: [{ cx: 220, cy: 313, r: 22 }, { cx: 80, cy: 420, r: 20 }],
    water: [],
    trees: [
      { cx: 14, cy: 430, r: 40 }, { cx: 14, cy: 200, r: 40 },
      { cx: 306, cy: 430, r: 40 }, { cx: 306, cy: 130, r: 40 },
    ],
    wind: { dx: 0.02, dy: -0.02, label: 'NE 3' },
  },

  // ── 86: THE CAPE ──────────────────────────────────────────────────────────────
  { name: 'The Cape', par: 4,
    tee: { x: 160, y: 540 }, cup: { x: 80, y: 100 },
    segments: [
      { x: 160, y: 430, w: 80, h: 240 },   // x:120-200, y:310-550
      { x: 110, y: 313, w: 180, h: 80 },   // x:20-200, y:273-353
      { x: 80, y: 190, w: 80, h: 248 },    // x:40-120, y:66-314
    ],
    green: { cx: 80, cy: 100, r: 44 },
    bunkers: [{ cx: 160, cy: 380, r: 22 }, { cx: 80, cy: 250, r: 20 }],
    water: [],
    trees: [
      { cx: 14, cy: 540, r: 38 }, { cx: 305, cy: 430, r: 40 },
      { cx: 305, cy: 190, r: 40 }, { cx: 14, cy: 100, r: 36 },
    ],
    wind: { dx: 0.025, dy: -0.015, label: 'NE 3' },
  },

  // ── 87: ELBOW ─────────────────────────────────────────────────────────────────
  { name: 'Elbow', par: 4,
    tee: { x: 80, y: 540 }, cup: { x: 240, y: 80 },
    segments: [
      { x: 80, y: 380, w: 78, h: 360 },    // x:41-119, y:200-560
      { x: 185, y: 203, w: 210, h: 78 },   // x:80-290, y:164-242
      { x: 240, y: 130, w: 78, h: 156 },   // x:201-279, y:52-208
    ],
    green: { cx: 240, cy: 80, r: 44 },
    bunkers: [{ cx: 80, cy: 300, r: 22 }, { cx: 240, cy: 203, r: 20 }],
    water: [],
    trees: [
      { cx: 14, cy: 380, r: 40 }, { cx: 14, cy: 80, r: 36 },
      { cx: 306, cy: 380, r: 40 }, { cx: 306, cy: 80, r: 36 },
    ],
    wind: { dx: 0.03, dy: -0.01, label: 'NE 4' },
  },

  // ── 88: HIGHLAND ──────────────────────────────────────────────────────────────
  { name: 'Highland', par: 4,
    tee: { x: 240, y: 540 }, cup: { x: 80, y: 90 },
    segments: [
      { x: 240, y: 390, w: 78, h: 340 },   // x:201-279, y:220-560
      { x: 145, y: 223, w: 210, h: 78 },   // x:40-250, y:184-262
      { x: 80, y: 140, w: 78, h: 168 },    // x:41-119, y:56-224
    ],
    green: { cx: 80, cy: 90, r: 44 },
    bunkers: [{ cx: 160, cy: 223, r: 24 }, { cx: 80, cy: 223, r: 20 }],
    water: [],
    trees: [
      { cx: 14, cy: 390, r: 40 }, { cx: 305, cy: 390, r: 40 },
      { cx: 305, cy: 90, r: 38 }, { cx: 14, cy: 90, r: 36 },
    ],
    wind: { dx: -0.03, dy: -0.015, label: 'NW 4' },
  },

  // ── 89: THE HOOK ──────────────────────────────────────────────────────────────
  { name: 'The Hook', par: 4,
    tee: { x: 160, y: 545 }, cup: { x: 260, y: 110 },
    segments: [
      { x: 160, y: 420, w: 78, h: 280 },   // x:121-199, y:280-560
      { x: 220, y: 283, w: 196, h: 78 },   // x:122-318, y:244-322
      { x: 260, y: 190, w: 78, h: 188 },   // x:221-299, y:96-284
    ],
    green: { cx: 260, cy: 110, r: 44 },
    bunkers: [{ cx: 260, cy: 283, r: 22 }],
    water: [],
    trees: [
      { cx: 50, cy: 420, r: 40 }, { cx: 50, cy: 200, r: 40 },
      { cx: 14, cy: 283, r: 36 }, { cx: 306, cy: 110, r: 36 },
    ],
    wind: { dx: 0.02, dy: -0.025, label: 'NE 3' },
  },

  // ── 90: HORSESHOE ─────────────────────────────────────────────────────────────
  { name: 'Horseshoe', par: 4,
    tee: { x: 80, y: 530 }, cup: { x: 80, y: 120 },
    segments: [
      { x: 80, y: 390, w: 78, h: 300 },    // x:41-119, y:240-540
      { x: 195, y: 243, w: 230, h: 78 },   // x:80-310, y:204-282
      { x: 80, y: 160, w: 78, h: 172 },    // x:41-119, y:74-246
    ],
    green: { cx: 80, cy: 120, r: 44 },
    bunkers: [{ cx: 195, cy: 243, r: 24 }, { cx: 80, cy: 300, r: 20 }],
    water: [],
    trees: [
      { cx: 14, cy: 390, r: 38 }, { cx: 14, cy: 120, r: 36 },
      { cx: 306, cy: 390, r: 40 }, { cx: 306, cy: 130, r: 40 },
    ],
    wind: { dx: -0.015, dy: -0.02, label: 'NW 2' },
  },

  // ── 91: SPIRAL ────────────────────────────────────────────────────────────────
  { name: 'Spiral', par: 4,
    tee: { x: 80, y: 540 }, cup: { x: 200, y: 120 },
    segments: [
      { x: 80, y: 420, w: 78, h: 280 },    // x:41-119, y:280-560
      { x: 200, y: 283, w: 318, h: 78 },   // x:41-359, y:244-322
      { x: 200, y: 160, w: 78, h: 206 },   // x:161-239, y:57-263
    ],
    green: { cx: 200, cy: 120, r: 44 },
    bunkers: [{ cx: 140, cy: 283, r: 22 }, { cx: 260, cy: 283, r: 20 }],
    water: [],
    trees: [
      { cx: 14, cy: 200, r: 38 }, { cx: 306, cy: 420, r: 40 },
      { cx: 306, cy: 120, r: 38 }, { cx: 14, cy: 540, r: 38 },
    ],
    wind: { dx: 0.02, dy: -0.03, label: 'NE 3' },
  },

  // ── 92: CROSSWIND ─────────────────────────────────────────────────────────────
  { name: 'Crosswind', par: 4,
    tee: { x: 160, y: 540 }, cup: { x: 80, y: 100 },
    segments: [
      { x: 160, y: 440, w: 78, h: 240 },   // x:121-199, y:320-560
      { x: 110, y: 323, w: 178, h: 78 },   // x:21-199, y:284-362
      { x: 80, y: 195, w: 78, h: 262 },    // x:41-119, y:64-326
    ],
    green: { cx: 80, cy: 100, r: 44 },
    bunkers: [{ cx: 80, cy: 323, r: 22 }],
    water: [],
    trees: [
      { cx: 305, cy: 540, r: 40 }, { cx: 305, cy: 323, r: 40 },
      { cx: 14, cy: 540, r: 38 }, { cx: 305, cy: 100, r: 36 },
    ],
    wind: { dx: 0.04, dy: -0.02, label: 'NE 5' },
  },

  // ── 93: RAVINE ────────────────────────────────────────────────────────────────
  { name: 'Ravine', par: 4,
    tee: { x: 260, y: 530 }, cup: { x: 100, y: 100 },
    segments: [
      { x: 260, y: 420, w: 78, h: 260 },   // x:221-299, y:290-550
      { x: 165, y: 293, w: 210, h: 78 },   // x:60-270, y:254-332
      { x: 100, y: 185, w: 78, h: 224 },   // x:61-139, y:73-297
    ],
    green: { cx: 100, cy: 100, r: 44 },
    bunkers: [{ cx: 190, cy: 293, r: 22 }, { cx: 260, cy: 340, r: 20 }],
    water: [],
    trees: [
      { cx: 14, cy: 420, r: 40 }, { cx: 306, cy: 420, r: 40 },
      { cx: 14, cy: 100, r: 36 }, { cx: 306, cy: 100, r: 36 },
    ],
    wind: { dx: -0.035, dy: -0.02, label: 'NW 4' },
  },

  // ── 94: ISLAND HOP ────────────────────────────────────────────────────────────
  { name: 'Island Hop', par: 4,
    tee: { x: 160, y: 550 }, cup: { x: 160, y: 90 },
    segments: [
      { x: 160, y: 460, w: 78, h: 200 },   // x:121-199, y:360-560
      { x: 160, y: 310, w: 140, h: 78 },   // x:90-230, y:271-349
      { x: 160, y: 180, w: 78, h: 204 },   // x:121-199, y:78-282
    ],
    green: { cx: 160, cy: 90, r: 44 },
    bunkers: [{ cx: 100, cy: 310, r: 20 }, { cx: 220, cy: 310, r: 20 }],
    water: [],
    trees: [
      { cx: 50, cy: 460, r: 42 }, { cx: 270, cy: 460, r: 42 },
      { cx: 50, cy: 180, r: 42 }, { cx: 270, cy: 180, r: 42 },
    ],
    wind: { dx: 0.015, dy: -0.02, label: 'NE 2' },
  },

  // ── 95: RICOCHET ──────────────────────────────────────────────────────────────
  { name: 'Ricochet', par: 4,
    tee: { x: 240, y: 540 }, cup: { x: 80, y: 80 },
    segments: [
      { x: 240, y: 440, w: 78, h: 240 },   // x:201-279, y:320-560
      { x: 155, y: 323, w: 250, h: 78 },   // x:30-280, y:284-362
      { x: 80, y: 195, w: 78, h: 262 },    // x:41-119, y:64-326
    ],
    green: { cx: 80, cy: 80, r: 44 },
    bunkers: [{ cx: 100, cy: 323, r: 22 }, { cx: 240, cy: 360, r: 20 }],
    water: [],
    trees: [
      { cx: 14, cy: 440, r: 40 }, { cx: 305, cy: 440, r: 40 },
      { cx: 305, cy: 80, r: 36 }, { cx: 14, cy: 80, r: 36 },
    ],
    wind: { dx: -0.04, dy: -0.015, label: 'NW 5' },
  },

  // ── 96: SERPENTINE ────────────────────────────────────────────────────────────
  { name: 'Serpentine', par: 4,
    tee: { x: 80, y: 540 }, cup: { x: 240, y: 90 },
    segments: [
      { x: 80, y: 430, w: 78, h: 260 },    // x:41-119, y:300-560
      { x: 185, y: 303, w: 210, h: 78 },   // x:80-290, y:264-342
      { x: 240, y: 190, w: 78, h: 228 },   // x:201-279, y:76-304
    ],
    green: { cx: 240, cy: 90, r: 44 },
    bunkers: [{ cx: 160, cy: 303, r: 24 }, { cx: 240, cy: 250, r: 20 }],
    water: [],
    trees: [
      { cx: 14, cy: 430, r: 40 }, { cx: 14, cy: 100, r: 36 },
      { cx: 306, cy: 430, r: 40 }, { cx: 306, cy: 90, r: 36 },
    ],
    wind: { dx: 0.02, dy: -0.025, label: 'NE 3' },
  },

  // ── 97: MESA TOP ──────────────────────────────────────────────────────────────
  { name: 'Mesa Top', par: 4,
    tee: { x: 160, y: 545 }, cup: { x: 160, y: 100 },
    segments: [
      { x: 160, y: 450, w: 78, h: 220 },   // x:121-199, y:340-560
      { x: 255, y: 343, w: 190, h: 78 },   // x:160-350, y:304-382
      { x: 160, y: 215, w: 78, h: 274 },   // x:121-199, y:78-352
    ],
    green: { cx: 160, cy: 100, r: 44 },
    bunkers: [{ cx: 255, cy: 343, r: 22 }, { cx: 160, cy: 343, r: 20 }],
    water: [],
    trees: [
      { cx: 50, cy: 450, r: 40 }, { cx: 50, cy: 200, r: 40 },
      { cx: 306, cy: 450, r: 38 }, { cx: 306, cy: 200, r: 38 },
    ],
    wind: { dx: 0.03, dy: -0.02, label: 'NE 4' },
  },

  // ── 98: ROUNDABOUT ────────────────────────────────────────────────────────────
  { name: 'Roundabout', par: 4,
    tee: { x: 160, y: 545 }, cup: { x: 240, y: 110 },
    segments: [
      { x: 160, y: 440, w: 78, h: 230 },   // x:121-199, y:325-555
      { x: 80, y: 327, w: 160, h: 78 },    // x:0-160, y:288-366
      { x: 80, y: 220, w: 78, h: 186 },    // x:41-119, y:127-313
      { x: 185, y: 130, w: 210, h: 78 },   // x:80-290, y:91-169
      { x: 240, y: 100, w: 78, h: 118 },   // x:201-279, y:41-159
    ],
    green: { cx: 240, cy: 110, r: 44 },
    bunkers: [{ cx: 80, cy: 327, r: 22 }, { cx: 240, cy: 200, r: 20 }],
    water: [],
    trees: [
      { cx: 14, cy: 440, r: 38 }, { cx: 305, cy: 440, r: 38 },
      { cx: 305, cy: 110, r: 36 }, { cx: 14, cy: 100, r: 36 },
    ],
    wind: { dx: -0.02, dy: -0.03, label: 'NW 3' },
  },

  // ── 99: GRAND TOUR ────────────────────────────────────────────────────────────
  { name: 'Grand Tour', par: 5,
    tee: { x: 80, y: 545 }, cup: { x: 240, y: 80 },
    segments: [
      { x: 80, y: 430, w: 80, h: 270 },    // x:40-120, y:295-565
      { x: 195, y: 298, w: 230, h: 80 },   // x:80-310, y:258-338
      { x: 240, y: 160, w: 80, h: 300 },   // x:200-280, y:10-310
    ],
    green: { cx: 240, cy: 80, r: 44 },
    bunkers: [{ cx: 195, cy: 298, r: 26 }, { cx: 80, cy: 340, r: 22 }],
    water: [],
    trees: [
      { cx: 14, cy: 430, r: 40 }, { cx: 14, cy: 100, r: 38 },
      { cx: 306, cy: 430, r: 40 }, { cx: 306, cy: 80, r: 38 },
    ],
    wind: { dx: 0.02, dy: -0.02, label: 'NE 3' },
  },

  // ── 100: CENTENNIAL ───────────────────────────────────────────────────────────
  { name: 'Centennial', par: 5,
    tee: { x: 240, y: 545 }, cup: { x: 80, y: 80 },
    segments: [
      { x: 240, y: 430, w: 80, h: 270 },   // x:200-280, y:295-565
      { x: 145, y: 298, w: 230, h: 80 },   // x:30-260, y:258-338
      { x: 80, y: 160, w: 80, h: 300 },    // x:40-120, y:10-310
    ],
    green: { cx: 80, cy: 80, r: 44 },
    bunkers: [{ cx: 145, cy: 298, r: 26 }, { cx: 240, cy: 340, r: 22 }],
    water: [],
    trees: [
      { cx: 14, cy: 430, r: 40 }, { cx: 306, cy: 430, r: 40 },
      { cx: 14, cy: 80, r: 38 }, { cx: 306, cy: 80, r: 38 },
    ],
    wind: { dx: -0.025, dy: -0.015, label: 'NW 3' },
  },

  // ── 101: MARATHON ─────────────────────────────────────────────────────────────
  { name: 'Marathon', par: 5,
    tee: { x: 160, y: 555 }, cup: { x: 80, y: 80 },
    segments: [
      { x: 160, y: 450, w: 80, h: 230 },   // x:120-200, y:335-565
      { x: 105, y: 338, w: 170, h: 80 },   // x:20-190, y:298-378
      { x: 80, y: 195, w: 80, h: 300 },    // x:40-120, y:45-345
    ],
    green: { cx: 80, cy: 80, r: 44 },
    bunkers: [{ cx: 80, cy: 338, r: 24 }, { cx: 160, cy: 400, r: 22 }],
    water: [],
    trees: [
      { cx: 14, cy: 450, r: 40 }, { cx: 305, cy: 450, r: 40 },
      { cx: 305, cy: 195, r: 40 }, { cx: 14, cy: 80, r: 36 },
    ],
    wind: { dx: -0.02, dy: -0.03, label: 'NW 3' },
  },

  // ── 102: WINDING ROAD ─────────────────────────────────────────────────────────
  { name: 'Winding Road', par: 5,
    tee: { x: 80, y: 555 }, cup: { x: 240, y: 90 },
    segments: [
      { x: 80, y: 450, w: 80, h: 230 },    // x:40-120, y:335-565
      { x: 215, y: 338, w: 270, h: 80 },   // x:80-350, y:298-378
      { x: 240, y: 195, w: 80, h: 300 },   // x:200-280, y:45-345
    ],
    green: { cx: 240, cy: 90, r: 44 },
    bunkers: [{ cx: 240, cy: 338, r: 24 }, { cx: 80, cy: 400, r: 22 }],
    water: [],
    trees: [
      { cx: 14, cy: 450, r: 40 }, { cx: 305, cy: 450, r: 40 },
      { cx: 14, cy: 195, r: 40 }, { cx: 305, cy: 90, r: 36 },
    ],
    wind: { dx: 0.025, dy: -0.02, label: 'NE 3' },
  },

  // ── 103: VALLEY FLOOR ─────────────────────────────────────────────────────────
  { name: 'Valley Floor', par: 5,
    tee: { x: 160, y: 555 }, cup: { x: 160, y: 80 },
    segments: [
      { x: 160, y: 450, w: 80, h: 230 },   // x:120-200, y:335-565
      { x: 260, y: 338, w: 280, h: 80 },   // x:120-400, y:298-378
      { x: 160, y: 195, w: 80, h: 300 },   // x:120-200, y:45-345
    ],
    green: { cx: 160, cy: 80, r: 44 },
    bunkers: [{ cx: 260, cy: 338, r: 26 }, { cx: 160, cy: 338, r: 22 }],
    water: [],
    trees: [
      { cx: 50, cy: 450, r: 40 }, { cx: 270, cy: 450, r: 40 },
      { cx: 50, cy: 195, r: 40 }, { cx: 270, cy: 195, r: 40 },
    ],
    wind: { dx: 0.015, dy: -0.025, label: 'NE 2' },
  },

  // ── 104: THUNDER ROAD ─────────────────────────────────────────────────────────
  { name: 'Thunder Road', par: 5,
    tee: { x: 240, y: 555 }, cup: { x: 100, y: 90 },
    segments: [
      { x: 240, y: 450, w: 80, h: 230 },   // x:200-280, y:335-565
      { x: 160, y: 338, w: 320, h: 80 },   // x:0-320, y:298-378
      { x: 100, y: 195, w: 80, h: 300 },   // x:60-140, y:45-345
    ],
    green: { cx: 100, cy: 90, r: 44 },
    bunkers: [{ cx: 240, cy: 420, r: 24 }, { cx: 100, cy: 270, r: 22 }],
    water: [],
    trees: [
      { cx: 14, cy: 450, r: 40 }, { cx: 305, cy: 450, r: 40 },
      { cx: 305, cy: 195, r: 40 }, { cx: 14, cy: 90, r: 36 },
    ],
    wind: { dx: -0.03, dy: -0.025, label: 'NW 4' },
  },

  // ── 105: FIGURE EIGHT ─────────────────────────────────────────────────────────
  { name: 'Figure Eight', par: 5,
    tee: { x: 80, y: 545 }, cup: { x: 240, y: 100 },
    segments: [
      { x: 80, y: 430, w: 80, h: 270 },    // x:40-120, y:295-565
      { x: 185, y: 298, w: 210, h: 80 },   // x:80-290, y:258-338
      { x: 240, y: 175, w: 80, h: 260 },   // x:200-280, y:45-305
    ],
    green: { cx: 240, cy: 100, r: 44 },
    bunkers: [{ cx: 80, cy: 298, r: 24 }, { cx: 240, cy: 298, r: 22 }, { cx: 160, cy: 175, r: 20 }],
    water: [],
    trees: [
      { cx: 14, cy: 430, r: 40 }, { cx: 14, cy: 175, r: 40 },
      { cx: 306, cy: 430, r: 40 }, { cx: 306, cy: 100, r: 36 },
    ],
    wind: { dx: 0.02, dy: -0.03, label: 'NE 3' },
  },

  // ── 106: ROLLING HILLS ────────────────────────────────────────────────────────
  { name: 'Rolling Hills', par: 5,
    tee: { x: 100, y: 550 }, cup: { x: 220, y: 90 },
    segments: [
      { x: 100, y: 435, w: 80, h: 270 },   // x:60-140, y:300-570
      { x: 185, y: 303, w: 250, h: 80 },   // x:60-310, y:263-343
      { x: 220, y: 175, w: 80, h: 268 },   // x:180-260, y:41-309
    ],
    green: { cx: 220, cy: 90, r: 44 },
    bunkers: [{ cx: 140, cy: 303, r: 24 }, { cx: 220, cy: 270, r: 22 }],
    water: [],
    trees: [
      { cx: 20, cy: 435, r: 38 }, { cx: 305, cy: 435, r: 38 },
      { cx: 20, cy: 175, r: 38 }, { cx: 305, cy: 90, r: 36 },
    ],
    wind: { dx: 0.03, dy: -0.015, label: 'NE 4' },
  },

  // ── 107: DEEP CUT ─────────────────────────────────────────────────────────────
  { name: 'Deep Cut', par: 5,
    tee: { x: 80, y: 550 }, cup: { x: 80, y: 80 },
    segments: [
      { x: 80, y: 430, w: 80, h: 280 },    // x:40-120, y:290-570
      { x: 210, y: 293, w: 260, h: 80 },   // x:80-340, y:253-333
      { x: 80, y: 165, w: 80, h: 266 },    // x:40-120, y:32-298
    ],
    green: { cx: 80, cy: 80, r: 44 },
    bunkers: [{ cx: 80, cy: 293, r: 24 }, { cx: 300, cy: 293, r: 22 }],
    water: [],
    trees: [
      { cx: 14, cy: 430, r: 40 }, { cx: 14, cy: 165, r: 40 },
      { cx: 306, cy: 430, r: 40 }, { cx: 306, cy: 165, r: 40 },
    ],
    wind: { dx: -0.025, dy: -0.02, label: 'NW 3' },
  },

  // ── 108: LONG HAUL ────────────────────────────────────────────────────────────
  { name: 'Long Haul', par: 5,
    tee: { x: 240, y: 550 }, cup: { x: 240, y: 80 },
    segments: [
      { x: 240, y: 430, w: 80, h: 280 },   // x:200-280, y:290-570
      { x: 110, y: 293, w: 260, h: 80 },   // x:-20-240, y:253-333
      { x: 240, y: 165, w: 80, h: 266 },   // x:200-280, y:32-298
    ],
    green: { cx: 240, cy: 80, r: 44 },
    bunkers: [{ cx: 240, cy: 293, r: 24 }, { cx: 80, cy: 293, r: 22 }],
    water: [],
    trees: [
      { cx: 14, cy: 430, r: 40 }, { cx: 306, cy: 430, r: 40 },
      { cx: 14, cy: 165, r: 40 }, { cx: 306, cy: 165, r: 40 },
    ],
    wind: { dx: 0.025, dy: -0.03, label: 'NE 3' },
  },

  // ── 109: GRAND SLAM ───────────────────────────────────────────────────────────
  { name: 'Grand Slam', par: 6,
    tee: { x: 80, y: 555 }, cup: { x: 240, y: 80 },
    segments: [
      { x: 80, y: 440, w: 82, h: 250 },    // x:39-121, y:315-565
      { x: 185, y: 318, w: 210, h: 82 },   // x:80-290, y:277-359
      { x: 240, y: 215, w: 82, h: 200 },   // x:199-281, y:115-315
      { x: 155, y: 118, w: 250, h: 82 },   // x:30-280, y:77-159
    ],
    green: { cx: 240, cy: 80, r: 44 },
    bunkers: [{ cx: 185, cy: 318, r: 26 }, { cx: 240, cy: 250, r: 24 }],
    water: [],
    trees: [
      { cx: 14, cy: 440, r: 40 }, { cx: 14, cy: 215, r: 40 },
      { cx: 306, cy: 440, r: 40 }, { cx: 306, cy: 80, r: 38 },
    ],
    wind: { dx: 0.025, dy: -0.02, label: 'NE 3' },
  },

  // ── 110: TITAN ────────────────────────────────────────────────────────────────
  { name: 'Titan', par: 6,
    tee: { x: 240, y: 555 }, cup: { x: 80, y: 80 },
    segments: [
      { x: 240, y: 440, w: 82, h: 250 },   // x:199-281, y:315-565
      { x: 145, y: 318, w: 210, h: 82 },   // x:40-250, y:277-359
      { x: 80, y: 215, w: 82, h: 200 },    // x:39-121, y:115-315
      { x: 165, y: 118, w: 250, h: 82 },   // x:40-290, y:77-159
      { x: 80, y: 80, w: 82, h: 82 },      // x:39-121, y:39-121
    ],
    green: { cx: 80, cy: 80, r: 44 },
    bunkers: [{ cx: 145, cy: 318, r: 26 }, { cx: 80, cy: 200, r: 24 }],
    water: [],
    trees: [
      { cx: 14, cy: 440, r: 40 }, { cx: 306, cy: 440, r: 40 },
      { cx: 306, cy: 80, r: 38 }, { cx: 14, cy: 80, r: 36 },
    ],
    wind: { dx: -0.03, dy: -0.025, label: 'NW 4' },
  },

  // ── 111: LABYRINTH ────────────────────────────────────────────────────────────
  { name: 'Labyrinth', par: 6,
    tee: { x: 160, y: 555 }, cup: { x: 80, y: 80 },
    segments: [
      { x: 160, y: 455, w: 82, h: 220 },   // x:119-201, y:345-565
      { x: 80, y: 348, w: 242, h: 82 },    // x:-41-201, y:307-389
      { x: 80, y: 235, w: 82, h: 230 },    // x:39-121, y:120-350
      { x: 200, y: 123, w: 242, h: 82 },   // x:79-321, y:82-164
    ],
    green: { cx: 80, cy: 80, r: 44 },
    bunkers: [{ cx: 80, cy: 235, r: 26 }, { cx: 200, cy: 123, r: 24 }],
    water: [],
    trees: [
      { cx: 305, cy: 455, r: 40 }, { cx: 305, cy: 235, r: 40 },
      { cx: 14, cy: 455, r: 38 }, { cx: 14, cy: 80, r: 36 },
    ],
    wind: { dx: -0.02, dy: -0.03, label: 'NW 3' },
  },

  // ── 112: ODYSSEY ──────────────────────────────────────────────────────────────
  { name: 'Odyssey', par: 6,
    tee: { x: 80, y: 555 }, cup: { x: 240, y: 90 },
    segments: [
      { x: 80, y: 455, w: 82, h: 220 },    // x:39-121, y:345-565
      { x: 200, y: 348, w: 242, h: 82 },   // x:79-321, y:307-389
      { x: 240, y: 235, w: 82, h: 230 },   // x:199-281, y:120-350
      { x: 120, y: 123, w: 242, h: 82 },   // x:-1-241, y:82-164
      { x: 240, y: 90, w: 82, h: 82 },     // x:199-281, y:49-131
    ],
    green: { cx: 240, cy: 90, r: 44 },
    bunkers: [{ cx: 240, cy: 235, r: 26 }, { cx: 120, cy: 123, r: 24 }],
    water: [],
    trees: [
      { cx: 14, cy: 455, r: 40 }, { cx: 306, cy: 455, r: 40 },
      { cx: 14, cy: 235, r: 40 }, { cx: 306, cy: 90, r: 38 },
    ],
    wind: { dx: 0.03, dy: -0.02, label: 'NE 4' },
  },

  // ── 113: COLOSSUS ─────────────────────────────────────────────────────────────
  { name: 'Colossus', par: 6,
    tee: { x: 240, y: 555 }, cup: { x: 80, y: 100 },
    segments: [
      { x: 240, y: 455, w: 82, h: 220 },   // x:199-281, y:345-565
      { x: 155, y: 348, w: 250, h: 82 },   // x:30-280, y:307-389
      { x: 80, y: 235, w: 82, h: 230 },    // x:39-121, y:120-350
      { x: 200, y: 123, w: 242, h: 82 },   // x:79-321, y:82-164
    ],
    green: { cx: 80, cy: 100, r: 44 },
    bunkers: [{ cx: 155, cy: 348, r: 26 }, { cx: 200, cy: 200, r: 24 }],
    water: [],
    trees: [
      { cx: 14, cy: 455, r: 40 }, { cx: 306, cy: 455, r: 40 },
      { cx: 306, cy: 235, r: 40 }, { cx: 14, cy: 100, r: 36 },
    ],
    wind: { dx: -0.035, dy: -0.02, label: 'NW 4' },
  },

  // ── 114: PANORAMA ─────────────────────────────────────────────────────────────
  { name: 'Panorama', par: 6,
    tee: { x: 80, y: 555 }, cup: { x: 80, y: 80 },
    segments: [
      { x: 80, y: 455, w: 82, h: 220 },    // x:39-121, y:345-565
      { x: 210, y: 348, w: 262, h: 82 },   // x:79-341, y:307-389
      { x: 240, y: 235, w: 82, h: 230 },   // x:199-281, y:120-350
      { x: 110, y: 123, w: 262, h: 82 },   // x:-21-241, y:82-164
      { x: 80, y: 80, w: 82, h: 84 },      // x:39-121, y:38-122
    ],
    green: { cx: 80, cy: 80, r: 44 },
    bunkers: [{ cx: 240, cy: 235, r: 26 }, { cx: 110, cy: 200, r: 24 }],
    water: [],
    trees: [
      { cx: 14, cy: 455, r: 40 }, { cx: 306, cy: 455, r: 40 },
      { cx: 306, cy: 80, r: 38 }, { cx: 14, cy: 80, r: 36 },
    ],
    wind: { dx: 0.02, dy: -0.035, label: 'NE 3' },
  },

  // ── 115: BEHEMOTH ─────────────────────────────────────────────────────────────
  { name: 'Behemoth', par: 7,
    tee: { x: 80, y: 560 }, cup: { x: 240, y: 70 },
    segments: [
      { x: 80, y: 450, w: 84, h: 240 },    // x:38-122, y:330-570
      { x: 195, y: 333, w: 230, h: 84 },   // x:80-310, y:291-375
      { x: 240, y: 215, w: 84, h: 260 },   // x:198-282, y:85-345
      { x: 145, y: 88, w: 230, h: 84 },    // x:30-260, y:46-130
      { x: 240, y: 70, w: 84, h: 84 },     // x:198-282, y:28-112
    ],
    green: { cx: 240, cy: 70, r: 44 },
    bunkers: [{ cx: 195, cy: 333, r: 28 }, { cx: 80, cy: 390, r: 24 }, { cx: 240, cy: 280, r: 22 }],
    water: [],
    trees: [
      { cx: 14, cy: 450, r: 40 }, { cx: 14, cy: 215, r: 40 },
      { cx: 306, cy: 450, r: 40 }, { cx: 306, cy: 70, r: 38 },
    ],
    wind: { dx: 0.03, dy: -0.03, label: 'NE 4' },
  },

  // ── 116: THE WANDERER ─────────────────────────────────────────────────────────
  { name: 'The Wanderer', par: 7,
    tee: { x: 240, y: 560 }, cup: { x: 80, y: 70 },
    segments: [
      { x: 240, y: 450, w: 84, h: 240 },   // x:198-282, y:330-570
      { x: 145, y: 333, w: 230, h: 84 },   // x:30-260, y:291-375
      { x: 80, y: 215, w: 84, h: 260 },    // x:38-122, y:85-345
      { x: 195, y: 88, w: 230, h: 84 },    // x:80-310, y:46-130
      { x: 80, y: 70, w: 84, h: 84 },      // x:38-122, y:28-112
    ],
    green: { cx: 80, cy: 70, r: 44 },
    bunkers: [{ cx: 145, cy: 333, r: 28 }, { cx: 240, cy: 390, r: 24 }, { cx: 80, cy: 280, r: 22 }],
    water: [],
    trees: [
      { cx: 14, cy: 450, r: 40 }, { cx: 306, cy: 450, r: 40 },
      { cx: 14, cy: 70, r: 38 }, { cx: 306, cy: 215, r: 40 },
    ],
    wind: { dx: -0.03, dy: -0.03, label: 'NW 4' },
  },

  // ── 117: EPIC QUEST ───────────────────────────────────────────────────────────
  { name: 'Epic Quest', par: 8,
    tee: { x: 160, y: 560 }, cup: { x: 160, y: 70 },
    segments: [
      { x: 160, y: 460, w: 84, h: 240 },   // x:118-202, y:340-580
      { x: 60, y: 343, w: 284, h: 84 },    // x:-82-202, y:301-385
      { x: 60, y: 230, w: 84, h: 230 },    // x:18-102, y:115-345
      { x: 185, y: 118, w: 250, h: 84 },   // x:60-310, y:76-160
      { x: 160, y: 70, w: 84, h: 100 },    // x:118-202, y:20-120
    ],
    green: { cx: 160, cy: 70, r: 44 },
    bunkers: [{ cx: 60, cy: 280, r: 26 }, { cx: 185, cy: 118, r: 26 }, { cx: 160, cy: 400, r: 24 }],
    water: [],
    trees: [
      { cx: 305, cy: 460, r: 40 }, { cx: 305, cy: 230, r: 40 },
      { cx: 14, cy: 460, r: 40 }, { cx: 14, cy: 70, r: 38 },
    ],
    wind: { dx: 0.04, dy: -0.025, label: 'NE 5' },
  },

  // ── 118: THE LEGEND ───────────────────────────────────────────────────────────
  { name: 'The Legend', par: 9,
    tee: { x: 80, y: 560 }, cup: { x: 240, y: 70 },
    segments: [
      { x: 80, y: 455, w: 84, h: 250 },    // x:38-122, y:330-580
      { x: 210, y: 333, w: 264, h: 84 },   // x:78-342, y:291-375
      { x: 240, y: 210, w: 84, h: 270 },   // x:198-282, y:75-345
      { x: 120, y: 88, w: 264, h: 84 },    // x:-12-252, y:46-130
      { x: 240, y: 70, w: 84, h: 84 },     // x:198-282, y:28-112
    ],
    green: { cx: 240, cy: 70, r: 44 },
    bunkers: [
      { cx: 210, cy: 333, r: 28 }, { cx: 80, cy: 370, r: 24 },
      { cx: 240, cy: 250, r: 24 }, { cx: 120, cy: 88, r: 22 },
    ],
    water: [],
    trees: [
      { cx: 14, cy: 455, r: 40 }, { cx: 14, cy: 210, r: 40 },
      { cx: 306, cy: 455, r: 40 }, { cx: 306, cy: 70, r: 38 },
    ],
    wind: { dx: -0.04, dy: -0.04, label: 'NW 6' },
  },

  // ── 119: THE GAUNTLET ────────────────────────────────────────────────────────
  { name: 'The Gauntlet', par: 6,
    tee: { x: 72, y: 560 }, cup: { x: 284, y: 82 },
    segments: [
      { x: 72,  y: 490, w: 56,  h: 220 },   // x:44-100,  y:380-600
      { x: 190, y: 382, w: 268, h: 56  },   // x:56-324,  y:354-410 — connects S1 top
      { x: 284, y: 216, w: 56,  h: 300 },   // x:256-312, y:66-366  — connects S2 right
    ],
    green: { cx: 284, cy: 82, r: 38 },
    bunkers: [
      { cx: 72,  cy: 455, r: 22 }, { cx: 190, cy: 382, r: 24 },
      { cx: 284, cy: 300, r: 20 }, { cx: 284, cy: 178, r: 20 },
    ],
    water: [],
    trees: [
      { cx: 15,  cy: 488, r: 38 }, { cx: 130, cy: 488, r: 38 },
      { cx: 50,  cy: 290, r: 36 }, { cx: 320, cy: 290, r: 38 },
    ],
    wind: { dx: -0.03, dy: -0.02, label: 'NW 4' },
  },

  // ── 120: CANYON RUN ──────────────────────────────────────────────────────────
  { name: 'Canyon Run', par: 5,
    tee: { x: 160, y: 555 }, cup: { x: 160, y: 48 },
    segments: [
      { x: 160, y: 295, w: 52, h: 570 },   // x:134-186, full height
    ],
    green: { cx: 160, cy: 48, r: 36 },
    bunkers: [
      { cx: 160, cy: 490, r: 18 }, { cx: 160, cy: 400, r: 18 },
      { cx: 160, cy: 295, r: 18 }, { cx: 160, cy: 185, r: 18 },
      { cx: 160, cy: 110, r: 16 },
    ],
    water: [],
    trees: [
      { cx: 108, cy: 555, r: 44 }, { cx: 108, cy: 420, r: 44 },
      { cx: 108, cy: 280, r: 44 }, { cx: 108, cy: 145, r: 44 },
      { cx: 212, cy: 555, r: 44 }, { cx: 212, cy: 420, r: 44 },
      { cx: 212, cy: 280, r: 44 }, { cx: 212, cy: 145, r: 44 },
    ],
    wind: { dx: 0.04, dy: 0, label: 'E 5' },
  },

  // ── 121: THE SERPENT ─────────────────────────────────────────────────────────
  { name: 'The Serpent', par: 7,
    tee: { x: 105, y: 568 }, cup: { x: 165, y: 100 },
    segments: [
      { x: 105, y: 505, w: 90, h: 190 },   // x:60-150,  y:410-600
      { x: 205, y: 412, w: 200, h: 90 },   // x:105-305, y:367-457 — connects S1 top
      { x: 285, y: 272, w: 90,  h: 290 },  // x:240-330, y:127-417 — connects S2 right top
      { x: 165, y: 136, w: 280, h: 90 },   // x:25-305,  y:91-181  — connects S3 top left
    ],
    green: { cx: 165, cy: 100, r: 40 },
    bunkers: [
      { cx: 105, cy: 480, r: 22 }, { cx: 205, cy: 412, r: 22 },
      { cx: 285, cy: 350, r: 20 }, { cx: 285, cy: 200, r: 20 },
      { cx: 165, cy: 136, r: 22 },
    ],
    water: [{ x: 155, y: 460, w: 90, h: 55 }],
    trees: [
      { cx: 15,  cy: 505, r: 42 }, { cx: 155, cy: 505, r: 42 },
      { cx: 330, cy: 180, r: 40 }, { cx: 18,  cy: 136, r: 40 },
    ],
    wind: { dx: 0.03, dy: -0.03, label: 'NE 4' },
  },

  // ── 122: FORTRESS GREEN ──────────────────────────────────────────────────────
  { name: 'Fortress Green', par: 6,
    tee: { x: 160, y: 558 }, cup: { x: 160, y: 65 },
    segments: [
      { x: 160, y: 460, w: 60,  h: 200 },  // x:130-190, y:360-560
      { x: 160, y: 270, w: 260, h: 220 },  // x:30-290,  y:160-380 — connects S1 top
      { x: 160, y: 98,  w: 80,  h: 114 },  // x:120-200, y:41-155  — connects S2 top
    ],
    green: { cx: 160, cy: 65, r: 40 },
    bunkers: [
      { cx: 70,  cy: 270, r: 26 }, { cx: 250, cy: 270, r: 26 },
      { cx: 70,  cy: 200, r: 22 }, { cx: 250, cy: 200, r: 22 },
      { cx: 160, cy: 330, r: 20 },
    ],
    water: [
      { x: 30,  y: 160, w: 90, h: 80 },
      { x: 200, y: 160, w: 90, h: 80 },
    ],
    trees: [
      { cx: 14,  cy: 460, r: 40 }, { cx: 306, cy: 460, r: 40 },
      { cx: 14,  cy: 300, r: 38 }, { cx: 306, cy: 300, r: 38 },
    ],
    wind: { dx: 0.02, dy: -0.04, label: 'N 5' },
  },

  // ── 123: NEEDLE'S EYE ────────────────────────────────────────────────────────
  { name: "Needle's Eye", par: 5,
    tee: { x: 160, y: 540 }, cup: { x: 160, y: 50 },
    segments: [
      { x: 160, y: 390, w: 180, h: 360 },  // x:70-250,  y:210-570 (wide bottom)
      { x: 160, y: 112, w: 44,  h: 200 },  // x:138-182, y:12-212  — connects S1 top (narrow!)
    ],
    green: { cx: 160, cy: 50, r: 36 },
    bunkers: [
      { cx: 105, cy: 390, r: 26 }, { cx: 215, cy: 390, r: 26 },
      { cx: 105, cy: 280, r: 22 }, { cx: 215, cy: 280, r: 22 },
    ],
    water: [
      { x: 70,  y: 130, w: 60, h: 80 },
      { x: 190, y: 130, w: 60, h: 80 },
    ],
    trees: [
      { cx: 18,  cy: 390, r: 44 }, { cx: 302, cy: 390, r: 44 },
      { cx: 108, cy: 112, r: 38 }, { cx: 212, cy: 112, r: 38 },
    ],
    wind: { dx: -0.04, dy: 0, label: 'W 5' },
  },

  // ── 124: DOUBLE CROSS ────────────────────────────────────────────────────────
  { name: 'Double Cross', par: 7,
    tee: { x: 240, y: 560 }, cup: { x: 170, y: 102 },
    segments: [
      { x: 240, y: 490, w: 60, h: 220 },   // x:210-270, y:380-600
      { x: 155, y: 382, w: 200, h: 60 },   // x:55-255,  y:352-412 — connects S1 left
      { x: 70,  y: 255, w: 60,  h: 260 },  // x:40-100,  y:125-385 — connects S2 left top
      { x: 170, y: 128, w: 260, h: 60 },   // x:40-300,  y:98-158  — connects S3 top right
    ],
    green: { cx: 170, cy: 102, r: 40 },
    bunkers: [
      { cx: 240, cy: 460, r: 22 }, { cx: 155, cy: 382, r: 22 },
      { cx: 70,  cy: 310, r: 20 }, { cx: 70,  cy: 195, r: 20 },
      { cx: 170, cy: 128, r: 22 },
    ],
    water: [{ x: 110, y: 352, w: 90, h: 60 }],
    trees: [
      { cx: 306, cy: 490, r: 40 }, { cx: 14,  cy: 490, r: 40 },
      { cx: 14,  cy: 128, r: 40 }, { cx: 306, cy: 128, r: 40 },
    ],
    wind: { dx: 0.04, dy: -0.03, label: 'NE 5' },
  },

  // ── 125: RIVER DELTA ─────────────────────────────────────────────────────────
  { name: 'River Delta', par: 6,
    tee: { x: 160, y: 558 }, cup: { x: 160, y: 62 },
    segments: [
      { x: 160, y: 295, w: 68, h: 570 },   // x:126-194, full height corridor
    ],
    green: { cx: 160, cy: 62, r: 38 },
    bunkers: [
      { cx: 160, cy: 460, r: 20 }, { cx: 160, cy: 340, r: 20 },
      { cx: 160, cy: 220, r: 20 }, { cx: 160, cy: 140, r: 18 },
    ],
    water: [
      { x: 126, y: 400, w: 68, h: 36 },
      { x: 126, y: 265, w: 68, h: 36 },
    ],
    trees: [
      { cx: 90,  cy: 558, r: 44 }, { cx: 230, cy: 558, r: 44 },
      { cx: 90,  cy: 380, r: 44 }, { cx: 230, cy: 380, r: 44 },
      { cx: 90,  cy: 200, r: 44 }, { cx: 230, cy: 200, r: 44 },
    ],
    wind: { dx: 0, dy: -0.05, label: 'N 6' },
  },

  // ── 126: THE SPINE ───────────────────────────────────────────────────────────
  { name: 'The Spine', par: 6,
    tee: { x: 100, y: 558 }, cup: { x: 240, y: 62 },
    segments: [
      { x: 100, y: 478, w: 64, h: 244 },   // x:68-132,  y:356-600
      { x: 200, y: 360, w: 264, h: 64 },   // x:68-332,  y:328-392 — connects S1 top
      { x: 240, y: 192, w: 64,  h: 296 },  // x:208-272, y:44-340  — connects S2 right top
    ],
    green: { cx: 240, cy: 62, r: 38 },
    bunkers: [
      { cx: 100, cy: 450, r: 22 }, { cx: 100, cy: 390, r: 20 },
      { cx: 200, cy: 360, r: 24 }, { cx: 240, cy: 280, r: 20 },
      { cx: 240, cy: 165, r: 20 },
    ],
    water: [{ x: 148, y: 328, w: 60, h: 64 }],
    trees: [
      { cx: 14,  cy: 478, r: 40 }, { cx: 186, cy: 478, r: 40 },
      { cx: 332, cy: 192, r: 40 }, { cx: 14,  cy: 192, r: 40 },
    ],
    wind: { dx: -0.04, dy: -0.02, label: 'NW 5' },
  },

  // ── 127: DEAD MAN'S CURVE ────────────────────────────────────────────────────
  { name: "Dead Man's Curve", par: 7,
    tee: { x: 80, y: 560 }, cup: { x: 308, y: 62 },
    segments: [
      { x: 80,  y: 470, w: 64,  h: 300 },  // x:48-112,  y:320-620 (capped at 600)
      { x: 210, y: 322, w: 280, h: 64 },   // x:70-350,  y:290-354 — connects S1 top
      { x: 308, y: 178, w: 64,  h: 300 },  // x:276-340, y:28-328  — connects S2 right top
    ],
    green: { cx: 308, cy: 62, r: 40 },
    bunkers: [
      { cx: 80,  cy: 440, r: 24 }, { cx: 80,  cy: 355, r: 22 },
      { cx: 210, cy: 322, r: 26 }, { cx: 308, cy: 250, r: 22 },
      { cx: 308, cy: 145, r: 20 },
    ],
    water: [{ x: 150, y: 290, w: 100, h: 64 }],
    trees: [
      { cx: 14,  cy: 470, r: 40 }, { cx: 148, cy: 470, r: 40 },
      { cx: 14,  cy: 200, r: 40 }, { cx: 342, cy: 200, r: 40 },
    ],
    wind: { dx: 0.03, dy: -0.04, label: 'NE 5' },
  },

  // ── 128: THE BRIDGE ──────────────────────────────────────────────────────────
  { name: 'The Bridge', par: 5,
    tee: { x: 160, y: 555 }, cup: { x: 160, y: 90 },
    segments: [
      { x: 160, y: 510, w: 160, h: 160 },  // x:80-240,  y:430-590 (wide platform)
      { x: 160, y: 335, w: 36,  h: 200 },  // x:142-178, y:235-435 (narrow bridge)
      { x: 160, y: 148, w: 160, h: 160 },  // x:80-240,  y:68-228  — connects S2 top
    ],
    green: { cx: 160, cy: 90, r: 40 },
    bunkers: [
      { cx: 110, cy: 510, r: 24 }, { cx: 210, cy: 510, r: 24 },
      { cx: 110, cy: 148, r: 24 }, { cx: 210, cy: 148, r: 24 },
    ],
    water: [
      { x: 80,  y: 235, w: 60,  h: 200 },
      { x: 178, y: 235, w: 60,  h: 200 },
    ],
    trees: [
      { cx: 14,  cy: 510, r: 44 }, { cx: 306, cy: 510, r: 44 },
      { cx: 14,  cy: 148, r: 44 }, { cx: 306, cy: 148, r: 44 },
    ],
    wind: { dx: 0.05, dy: 0, label: 'E 6' },
  },

  // ── 129: WIDOW MAKER ─────────────────────────────────────────────────────────
  { name: 'Widow Maker', par: 6,
    tee: { x: 160, y: 540 }, cup: { x: 160, y: 60 },
    segments: [
      { x: 160, y: 370, w: 240, h: 380 },  // x:40-280, y:180-560
      { x: 160, y: 105, w: 120, h: 150 },  // x:100-220, y:30-180 — connects S1 top
    ],
    green: { cx: 160, cy: 60, r: 40 },
    bunkers: [
      { cx: 65,  cy: 370, r: 26 }, { cx: 255, cy: 370, r: 26 },
      { cx: 65,  cy: 260, r: 24 }, { cx: 255, cy: 260, r: 24 },
      { cx: 65,  cy: 200, r: 22 }, { cx: 255, cy: 200, r: 22 },
      { cx: 160, cy: 430, r: 22 },
    ],
    water: [
      { x: 40,  y: 450, w: 80, h: 70 },
      { x: 200, y: 450, w: 80, h: 70 },
    ],
    trees: [
      { cx: 14,  cy: 370, r: 40 }, { cx: 306, cy: 370, r: 40 },
      { cx: 84,  cy: 105, r: 36 }, { cx: 236, cy: 105, r: 36 },
    ],
    wind: { dx: -0.02, dy: -0.05, label: 'NW 6' },
  },

  // ── 130: THE LABYRINTH ───────────────────────────────────────────────────────
  { name: 'The Labyrinth', par: 8,
    tee: { x: 60, y: 570 }, cup: { x: 60, y: 32 },
    segments: [
      { x: 60,  y: 510, w: 60, h: 180 },   // x:30-90,   y:420-600
      { x: 185, y: 422, w: 290, h: 60 },   // x:40-330,  y:392-452 — connects S1 top
      { x: 300, y: 272, w: 60,  h: 300 },  // x:270-330, y:122-422 — connects S2 right
      { x: 160, y: 124, w: 300, h: 60 },   // x:10-310,  y:94-154  — connects S3 left top
      { x: 60,  y: 64,  w: 60,  h: 120 },  // x:30-90,   y:4-124   — connects S4 left
    ],
    green: { cx: 60, cy: 32, r: 38 },
    bunkers: [
      { cx: 60,  cy: 480, r: 20 }, { cx: 185, cy: 422, r: 22 },
      { cx: 300, cy: 350, r: 20 }, { cx: 300, cy: 200, r: 20 },
      { cx: 160, cy: 124, r: 22 }, { cx: 60,  cy: 64,  r: 18 },
    ],
    water: [
      { x: 40,  y: 392, w: 100, h: 60 },
      { x: 270, y: 200, w: 60,  h: 80  },
    ],
    trees: [
      { cx: 14,  cy: 510, r: 38 }, { cx: 330, cy: 510, r: 38 },
      { cx: 330, cy: 64,  r: 38 }, { cx: 310, cy: 64,  r: 38 },
    ],
    wind: { dx: 0.03, dy: -0.03, label: 'NE 4' },
  },

  // ── 131: STORM SURGE ─────────────────────────────────────────────────────────
  { name: 'Storm Surge', par: 6,
    tee: { x: 160, y: 558 }, cup: { x: 160, y: 98 },
    segments: [
      { x: 160, y: 430, w: 80,  h: 300 },  // x:120-200, y:280-580
      { x: 160, y: 190, w: 200, h: 220 },  // x:60-260,  y:80-300  — connects S1 top
    ],
    green: { cx: 160, cy: 98, r: 40 },
    bunkers: [
      { cx: 160, cy: 430, r: 22 }, { cx: 160, cy: 340, r: 22 },
      { cx: 80,  cy: 190, r: 24 }, { cx: 240, cy: 190, r: 24 },
    ],
    water: [
      { x: 60,  y: 200, w: 60,  h: 100 },
      { x: 200, y: 200, w: 60,  h: 100 },
    ],
    trees: [
      { cx: 85,  cy: 430, r: 44 }, { cx: 235, cy: 430, r: 44 },
      { cx: 14,  cy: 190, r: 42 }, { cx: 306, cy: 190, r: 42 },
    ],
    wind: { dx: -0.06, dy: -0.04, label: 'NW 7' },
  },

  // ── 132: RAZOR'S EDGE ────────────────────────────────────────────────────────
  { name: "Razor's Edge", par: 5,
    tee: { x: 160, y: 555 }, cup: { x: 160, y: 42 },
    segments: [
      { x: 160, y: 295, w: 40, h: 570 },   // x:140-180, only 40 wide!
    ],
    green: { cx: 160, cy: 42, r: 34 },
    bunkers: [
      { cx: 160, cy: 460, r: 16 }, { cx: 160, cy: 295, r: 16 },
      { cx: 160, cy: 140, r: 16 },
    ],
    water: [
      { x: 0,   y: 0,   w: 140, h: 580 },
      { x: 180, y: 0,   w: 140, h: 580 },
    ],
    trees: [
      { cx: 108, cy: 555, r: 42 }, { cx: 212, cy: 555, r: 42 },
      { cx: 108, cy: 295, r: 42 }, { cx: 212, cy: 295, r: 42 },
    ],
    wind: { dx: 0.05, dy: -0.03, label: 'NE 6' },
  },

  // ── 133: TWIN TOWERS ─────────────────────────────────────────────────────────
  { name: 'Twin Towers', par: 7,
    tee: { x: 80, y: 568 }, cup: { x: 240, y: 80 },
    segments: [
      { x: 80,  y: 490, w: 64, h: 260 },   // x:48-112,  y:360-620
      { x: 200, y: 385, w: 264, h: 56 },   // x:68-332,  y:357-413 — connects S1 top
      { x: 240, y: 228, w: 64,  h: 330 },  // x:208-272, y:63-393  — connects S2 right
    ],
    green: { cx: 240, cy: 80, r: 40 },
    bunkers: [
      { cx: 80,  cy: 460, r: 22 }, { cx: 200, cy: 385, r: 24 },
      { cx: 240, cy: 310, r: 20 }, { cx: 240, cy: 180, r: 20 },
    ],
    water: [
      { x: 112, y: 357, w: 96, h: 56 },
    ],
    trees: [
      { cx: 14,  cy: 490, r: 40 }, { cx: 148, cy: 490, r: 40 },
      { cx: 272, cy: 490, r: 40 }, { cx: 14,  cy: 228, r: 40 },
      { cx: 306, cy: 228, r: 40 },
    ],
    wind: { dx: 0.02, dy: -0.05, label: 'N 6' },
  },

  // ── 134: THE BOOMERANG ───────────────────────────────────────────────────────
  { name: 'The Boomerang', par: 6,
    tee: { x: 240, y: 560 }, cup: { x: 170, y: 90 },
    segments: [
      { x: 240, y: 492, w: 60,  h: 216 },  // x:210-270, y:384-600
      { x: 155, y: 386, w: 200, h: 60 },   // x:55-255,  y:356-416 — connects S1 left
      { x: 70,  y: 258, w: 60,  h: 300 },  // x:40-100,  y:108-408 — connects S2 left top
      { x: 170, y: 110, w: 260, h: 60 },   // x:40-300,  y:80-140  — connects S3 top right
    ],
    green: { cx: 170, cy: 90, r: 40 },
    bunkers: [
      { cx: 240, cy: 460, r: 22 }, { cx: 155, cy: 386, r: 22 },
      { cx: 70,  cy: 320, r: 20 }, { cx: 70,  cy: 195, r: 20 },
      { cx: 170, cy: 110, r: 22 },
    ],
    water: [{ x: 100, y: 356, w: 110, h: 60 }],
    trees: [
      { cx: 306, cy: 492, r: 40 }, { cx: 14,  cy: 492, r: 40 },
      { cx: 14,  cy: 110, r: 40 }, { cx: 306, cy: 110, r: 40 },
    ],
    wind: { dx: -0.04, dy: -0.03, label: 'NW 5' },
  },

  // ── 135: WATER TRAP ──────────────────────────────────────────────────────────
  { name: 'Water Trap', par: 6,
    tee: { x: 160, y: 555 }, cup: { x: 160, y: 82 },
    segments: [
      { x: 160, y: 462, w: 70,  h: 256 },  // x:125-195, y:334-590
      { x: 160, y: 248, w: 280, h: 200 },  // x:20-300,  y:148-348 — connects S1 top
      { x: 160, y: 100, w: 70,  h: 110 },  // x:125-195, y:45-155  — connects S2 top
    ],
    green: { cx: 160, cy: 82, r: 38 },
    bunkers: [
      { cx: 65,  cy: 248, r: 26 }, { cx: 255, cy: 248, r: 26 },
      { cx: 160, cy: 420, r: 22 }, { cx: 160, cy: 335, r: 20 },
    ],
    water: [
      { x: 20,  y: 148, w: 100, h: 100 },
      { x: 200, y: 148, w: 100, h: 100 },
      { x: 20,  y: 268, w: 100, h: 80  },
      { x: 200, y: 268, w: 100, h: 80  },
    ],
    trees: [
      { cx: 14,  cy: 462, r: 40 }, { cx: 306, cy: 462, r: 40 },
      { cx: 14,  cy: 248, r: 40 }, { cx: 306, cy: 248, r: 40 },
    ],
    wind: { dx: 0.04, dy: -0.02, label: 'NE 5' },
  },

  // ── 136: THE SWITCHBACK ──────────────────────────────────────────────────────
  { name: 'The Switchback', par: 7,
    tee: { x: 250, y: 560 }, cup: { x: 270, y: 42 },
    segments: [
      { x: 250, y: 498, w: 60,  h: 204 },  // x:220-280, y:396-600
      { x: 155, y: 400, w: 210, h: 60 },   // x:50-260,  y:370-430 — connects S1 left
      { x: 68,  y: 268, w: 60,  h: 260 },  // x:38-98,   y:138-398 — connects S2 left top
      { x: 170, y: 140, w: 260, h: 60 },   // x:40-300,  y:110-170 — connects S3 right top
      { x: 270, y: 62,  w: 60,  h: 120 },  // x:240-300, y:2-122   — connects S4 right
    ],
    green: { cx: 270, cy: 42, r: 38 },
    bunkers: [
      { cx: 250, cy: 465, r: 20 }, { cx: 155, cy: 400, r: 22 },
      { cx: 68,  cy: 330, r: 20 }, { cx: 68,  cy: 210, r: 20 },
      { cx: 170, cy: 140, r: 22 }, { cx: 270, cy: 62,  r: 18 },
    ],
    water: [
      { x: 98,  y: 370, w: 122, h: 60 },
      { x: 40,  y: 110, w: 190, h: 60 },
    ],
    trees: [
      { cx: 306, cy: 498, r: 40 }, { cx: 14,  cy: 498, r: 40 },
      { cx: 14,  cy: 268, r: 40 }, { cx: 306, cy: 268, r: 40 },
    ],
    wind: { dx: -0.05, dy: -0.03, label: 'NW 6' },
  },

  // ── 137: CLIFF HANGER ────────────────────────────────────────────────────────
  { name: 'Cliff Hanger', par: 5,
    tee: { x: 160, y: 555 }, cup: { x: 160, y: 148 },
    segments: [
      { x: 160, y: 362, w: 46, h: 476 },   // x:137-183, narrow ledge
    ],
    green: { cx: 160, cy: 148, r: 34 },
    bunkers: [
      { cx: 160, cy: 470, r: 16 }, { cx: 160, cy: 360, r: 16 },
      { cx: 160, cy: 250, r: 16 }, { cx: 160, cy: 200, r: 14 },
    ],
    water: [
      { x: 0,   y: 0,   w: 137, h: 580 },
      { x: 183, y: 0,   w: 137, h: 580 },
    ],
    trees: [
      { cx: 100, cy: 555, r: 44 }, { cx: 220, cy: 555, r: 44 },
      { cx: 100, cy: 362, r: 44 }, { cx: 220, cy: 362, r: 44 },
    ],
    wind: { dx: 0.06, dy: 0, label: 'E 7' },
  },

  // ── 138: THE MAZE RUNNER ─────────────────────────────────────────────────────
  { name: 'The Maze Runner', par: 8,
    tee: { x: 55, y: 575 }, cup: { x: 55, y: 30 },
    segments: [
      { x: 55,  y: 528, w: 60,  h: 164 },  // x:25-85,   y:446-610
      { x: 200, y: 450, w: 320, h: 60 },   // x:40-360,  y:420-480 — connects S1 top
      { x: 330, y: 308, w: 60,  h: 300 },  // x:300-360, y:158-458 — connects S2 right
      { x: 180, y: 160, w: 320, h: 60 },   // x:20-340,  y:130-190 — connects S3 left top
      { x: 55,  y: 98,  w: 60,  h: 184 },  // x:25-85,   y:6-190   — connects S4 left
    ],
    green: { cx: 55, cy: 30, r: 38 },
    bunkers: [
      { cx: 55,  cy: 500, r: 20 }, { cx: 200, cy: 450, r: 22 },
      { cx: 330, cy: 380, r: 20 }, { cx: 330, cy: 235, r: 20 },
      { cx: 180, cy: 160, r: 22 }, { cx: 55,  cy: 98,  r: 18 },
    ],
    water: [
      { x: 85,  y: 420, w: 175, h: 60 },
      { x: 300, y: 200, w: 60,  h: 80  },
    ],
    trees: [
      { cx: 14,  cy: 528, r: 38 }, { cx: 360, cy: 528, r: 38 },
      { cx: 360, cy: 98,  r: 38 }, { cx: 14,  cy: 98,  r: 38 },
    ],
    wind: { dx: 0.04, dy: -0.04, label: 'NE 6' },
  },

  // ── 139: CROSSFIRE ───────────────────────────────────────────────────────────
  { name: 'Crossfire', par: 6,
    tee: { x: 160, y: 558 }, cup: { x: 160, y: 38 },
    segments: [
      { x: 160, y: 290, w: 58,  h: 580 },  // vertical shaft
      { x: 160, y: 290, w: 320, h: 58 },   // horizontal arm
    ],
    green: { cx: 160, cy: 38, r: 38 },
    bunkers: [
      { cx: 55,  cy: 290, r: 24 }, { cx: 265, cy: 290, r: 24 },
      { cx: 160, cy: 430, r: 20 }, { cx: 160, cy: 185, r: 20 },
    ],
    water: [
      { x: 0,   y: 261, w: 131, h: 58 },
      { x: 189, y: 261, w: 131, h: 58 },
    ],
    trees: [
      { cx: 75,  cy: 180, r: 44 }, { cx: 245, cy: 180, r: 44 },
      { cx: 75,  cy: 400, r: 44 }, { cx: 245, cy: 400, r: 44 },
    ],
    wind: { dx: -0.05, dy: 0, label: 'W 6' },
  },

  // ── 140: THE RATTLER ─────────────────────────────────────────────────────────
  { name: 'The Rattler', par: 7,
    tee: { x: 280, y: 560 }, cup: { x: 280, y: 42 },
    segments: [
      { x: 280, y: 508, w: 60,  h: 204 },  // x:250-310, y:406-610
      { x: 170, y: 410, w: 260, h: 60 },   // x:40-300,  y:380-440 — connects S1 left
      { x: 60,  y: 280, w: 60,  h: 270 },  // x:30-90,   y:145-415 — connects S2 left top
      { x: 175, y: 148, w: 280, h: 60 },   // x:35-315,  y:118-178 — connects S3 right top
      { x: 280, y: 68,  w: 60,  h: 120 },  // x:250-310, y:8-128   — connects S4 right
    ],
    green: { cx: 280, cy: 42, r: 38 },
    bunkers: [
      { cx: 280, cy: 475, r: 22 }, { cx: 170, cy: 410, r: 22 },
      { cx: 60,  cy: 340, r: 20 }, { cx: 60,  cy: 205, r: 20 },
      { cx: 175, cy: 148, r: 22 }, { cx: 280, cy: 68,  r: 18 },
    ],
    water: [
      { x: 90,  y: 380, w: 120, h: 60 },
      { x: 35,  y: 118, w: 180, h: 60 },
    ],
    trees: [
      { cx: 14,  cy: 508, r: 40 }, { cx: 314, cy: 508, r: 40 },
      { cx: 14,  cy: 68,  r: 40 }, { cx: 316, cy: 68,  r: 40 },
    ],
    wind: { dx: 0.04, dy: -0.04, label: 'NE 6' },
  },

  // ── 141: DEATH MARCH ─────────────────────────────────────────────────────────
  { name: 'Death March', par: 7,
    tee: { x: 160, y: 558 }, cup: { x: 160, y: 52 },
    segments: [
      { x: 160, y: 348, w: 70, h: 504 },   // x:125-195, y:96-600 (very long)
      { x: 160, y: 82,  w: 150, h: 116 },  // x:85-235,  y:24-140 — connects S1 top
    ],
    green: { cx: 160, cy: 52, r: 40 },
    bunkers: [
      { cx: 160, cy: 495, r: 22 }, { cx: 160, cy: 420, r: 20 },
      { cx: 160, cy: 340, r: 22 }, { cx: 160, cy: 260, r: 20 },
      { cx: 160, cy: 185, r: 22 }, { cx: 160, cy: 130, r: 20 },
    ],
    water: [
      { x: 125, y: 450, w: 70, h: 40 },
      { x: 125, y: 295, w: 70, h: 40 },
    ],
    trees: [
      { cx: 85,  cy: 558, r: 46 }, { cx: 235, cy: 558, r: 46 },
      { cx: 85,  cy: 380, r: 46 }, { cx: 235, cy: 380, r: 46 },
      { cx: 85,  cy: 200, r: 46 }, { cx: 235, cy: 200, r: 46 },
    ],
    wind: { dx: -0.03, dy: -0.05, label: 'NW 6' },
  },

  // ── 142: ISLAND CHAIN ────────────────────────────────────────────────────────
  { name: 'Island Chain', par: 6,
    tee: { x: 160, y: 548 }, cup: { x: 160, y: 92 },
    segments: [
      { x: 160, y: 532, w: 120, h: 80  },  // bottom island
      { x: 160, y: 420, w: 80,  h: 80  },  // 2nd island (gap ~32: must fly)
      { x: 160, y: 300, w: 100, h: 80  },  // 3rd island
      { x: 160, y: 182, w: 80,  h: 76  },  // 4th island
      { x: 160, y: 92,  w: 120, h: 96  },  // top island (green)
    ],
    green: { cx: 160, cy: 92, r: 42 },
    bunkers: [
      { cx: 130, cy: 532, r: 20 }, { cx: 190, cy: 532, r: 20 },
      { cx: 130, cy: 92,  r: 20 }, { cx: 190, cy: 92,  r: 20 },
    ],
    water: [
      { x: 60,  y: 470, w: 60,  h: 50  },
      { x: 220, y: 470, w: 60,  h: 50  },
      { x: 60,  y: 340, w: 60,  h: 60  },
      { x: 220, y: 340, w: 60,  h: 60  },
    ],
    trees: [
      { cx: 14,  cy: 532, r: 44 }, { cx: 306, cy: 532, r: 44 },
      { cx: 14,  cy: 92,  r: 44 }, { cx: 306, cy: 92,  r: 44 },
    ],
    wind: { dx: 0.03, dy: -0.02, label: 'NE 4' },
  },

  // ── 143: THE CRUCIBLE ────────────────────────────────────────────────────────
  { name: 'The Crucible', par: 7,
    tee: { x: 160, y: 558 }, cup: { x: 160, y: 65 },
    segments: [
      { x: 160, y: 460, w: 68,  h: 240 },  // x:126-194, y:340-580
      { x: 160, y: 240, w: 260, h: 240 },  // x:30-290,  y:120-360 — connects S1 top
      { x: 160, y: 98,  w: 80,  h: 100 },  // x:120-200, y:48-148  — connects S2 top
    ],
    green: { cx: 160, cy: 65, r: 38 },
    bunkers: [
      { cx: 60,  cy: 240, r: 26 }, { cx: 260, cy: 240, r: 26 },
      { cx: 60,  cy: 165, r: 24 }, { cx: 260, cy: 165, r: 24 },
      { cx: 112, cy: 132, r: 22 }, { cx: 208, cy: 132, r: 22 },
      { cx: 160, cy: 430, r: 20 },
    ],
    water: [
      { x: 30,  y: 280, w: 80, h: 80 },
      { x: 210, y: 280, w: 80, h: 80 },
      { x: 30,  y: 120, w: 80, h: 60 },
      { x: 210, y: 120, w: 80, h: 60 },
    ],
    trees: [
      { cx: 14,  cy: 460, r: 40 }, { cx: 306, cy: 460, r: 40 },
      { cx: 14,  cy: 240, r: 40 }, { cx: 306, cy: 240, r: 40 },
    ],
    wind: { dx: 0.03, dy: -0.05, label: 'N 6' },
  },

  // ── 144: PERFECT STORM ───────────────────────────────────────────────────────
  { name: 'Perfect Storm', par: 9,
    tee: { x: 60, y: 565 }, cup: { x: 60, y: 32 },
    segments: [
      { x: 60,  y: 505, w: 64, h: 210 },   // x:28-92,   y:400-610
      { x: 185, y: 404, w: 290, h: 64 },   // x:40-330,  y:372-436 — connects S1 top
      { x: 290, y: 258, w: 64,  h: 300 },  // x:258-322, y:108-408 — connects S2 right
      { x: 160, y: 110, w: 302, h: 64 },   // x:9-311,   y:78-142  — connects S3 left top
      { x: 60,  y: 62,  w: 64,  h: 112 },  // x:28-92,   y:6-118   — connects S4 left
    ],
    green: { cx: 60, cy: 32, r: 38 },
    bunkers: [
      { cx: 60,  cy: 470, r: 22 }, { cx: 185, cy: 404, r: 24 },
      { cx: 290, cy: 340, r: 22 }, { cx: 290, cy: 200, r: 22 },
      { cx: 160, cy: 110, r: 24 }, { cx: 60,  cy: 62,  r: 20 },
    ],
    water: [
      { x: 92,  y: 372, w: 148, h: 64 },
      { x: 258, y: 180, w: 64,  h: 90  },
      { x: 9,   y: 78,  w: 210, h: 64  },
    ],
    trees: [
      { cx: 14,  cy: 505, r: 40 }, { cx: 332, cy: 505, r: 40 },
      { cx: 332, cy: 62,  r: 40 }, { cx: 14,  cy: 62,  r: 40 },
      { cx: 330, cy: 258, r: 38 },
    ],
    wind: { dx: -0.06, dy: -0.05, label: 'NW 8' },
  },

  // ── 145: DEATHTRAP ───────────────────────────────────────────────────────────
  { name: 'Deathtrap', par: 6,
    tee: { x: 160, y: 548 }, cup: { x: 160, y: 50 },
    segments: [
      { x: 160, y: 476, w: 120, h: 208 },  // x:100-220, y:372-580 (wide entry)
      { x: 160, y: 368, w: 44,  h: 44  },  // x:138-182, y:346-390 (bottleneck 1)
      { x: 160, y: 295, w: 120, h: 110 },  // x:100-220, y:240-350 (chamber)
      { x: 160, y: 205, w: 44,  h: 70  },  // x:138-182, y:170-240 (bottleneck 2)
      { x: 160, y: 128, w: 120, h: 100 },  // x:100-220, y:78-178  (chamber)
      { x: 160, y: 62,  w: 44,  h: 52  },  // x:138-182, y:36-88   (bottleneck 3)
    ],
    green: { cx: 160, cy: 50, r: 34 },
    bunkers: [
      { cx: 115, cy: 476, r: 24 }, { cx: 205, cy: 476, r: 24 },
      { cx: 115, cy: 295, r: 22 }, { cx: 205, cy: 295, r: 22 },
      { cx: 115, cy: 128, r: 22 }, { cx: 205, cy: 128, r: 22 },
    ],
    water: [],
    trees: [
      { cx: 55,  cy: 476, r: 44 }, { cx: 265, cy: 476, r: 44 },
      { cx: 55,  cy: 295, r: 44 }, { cx: 265, cy: 295, r: 44 },
      { cx: 55,  cy: 128, r: 44 }, { cx: 265, cy: 128, r: 44 },
    ],
    wind: { dx: 0.04, dy: -0.02, label: 'NE 5' },
  },

  // ── 146: THE VORTEX ──────────────────────────────────────────────────────────
  { name: 'The Vortex', par: 7,
    tee: { x: 55, y: 558 }, cup: { x: 160, y: 100 },
    segments: [
      { x: 55,  y: 508, w: 64,  h: 220 },  // x:23-87,   y:398-618
      { x: 180, y: 402, w: 290, h: 64 },   // x:35-325,  y:370-434 — connects S1 top
      { x: 282, y: 258, w: 64,  h: 300 },  // x:250-314, y:108-408 — connects S2 right
      { x: 155, y: 110, w: 310, h: 64 },   // x:0-310,   y:78-142  — connects S3 left top
    ],
    green: { cx: 160, cy: 100, r: 40 },
    bunkers: [
      { cx: 55,  cy: 475, r: 22 }, { cx: 180, cy: 402, r: 24 },
      { cx: 282, cy: 335, r: 22 }, { cx: 282, cy: 200, r: 22 },
      { cx: 155, cy: 110, r: 24 },
    ],
    water: [
      { x: 87,  y: 370, w: 148, h: 64 },
      { x: 250, y: 160, w: 64,  h: 100 },
    ],
    trees: [
      { cx: 14,  cy: 508, r: 40 }, { cx: 325, cy: 508, r: 40 },
      { cx: 325, cy: 110, r: 40 }, { cx: 14,  cy: 260, r: 40 },
    ],
    wind: { dx: 0.05, dy: -0.04, label: 'NE 6' },
  },

  // ── 147: BLIND ALLEY ─────────────────────────────────────────────────────────
  { name: 'Blind Alley', par: 6,
    tee: { x: 160, y: 558 }, cup: { x: 90, y: 42 },
    segments: [
      { x: 160, y: 510, w: 80,  h: 160 },  // x:120-200, y:430-590
      { x: 260, y: 432, w: 200, h: 80 },   // x:160-360, y:392-472 — connects S1 right
      { x: 310, y: 308, w: 80,  h: 270 },  // x:270-350, y:173-443 — connects S2 right top
      { x: 185, y: 178, w: 290, h: 80 },   // x:40-330,  y:138-218 — connects S3 left top
      { x: 90,  y: 100, w: 80,  h: 156 },  // x:50-130,  y:22-178  — connects S4 left
    ],
    green: { cx: 90, cy: 42, r: 38 },
    bunkers: [
      { cx: 260, cy: 432, r: 22 }, { cx: 310, cy: 370, r: 20 },
      { cx: 310, cy: 238, r: 20 }, { cx: 185, cy: 178, r: 22 },
      { cx: 90,  cy: 100, r: 20 },
    ],
    water: [
      { x: 200, y: 392, w: 70,  h: 80 },
      { x: 130, y: 138, w: 110, h: 80 },
    ],
    trees: [
      { cx: 75,  cy: 510, r: 44 }, { cx: 245, cy: 510, r: 44 },
      { cx: 350, cy: 100, r: 40 }, { cx: 14,  cy: 100, r: 40 },
    ],
    wind: { dx: -0.04, dy: -0.03, label: 'NW 5' },
  },

  // ── 148: THE FINAL FRONTIER ──────────────────────────────────────────────────
  { name: 'The Final Frontier', par: 9,
    tee: { x: 60, y: 568 }, cup: { x: 45, y: 32 },
    segments: [
      { x: 60,  y: 528, w: 60,  h: 184 },  // x:30-90,   y:436-620
      { x: 200, y: 440, w: 316, h: 60 },   // x:42-358,  y:410-470 — connects S1 top
      { x: 320, y: 290, w: 60,  h: 300 },  // x:290-350, y:140-440 — connects S2 right
      { x: 160, y: 132, w: 340, h: 60 },   // x:-10-330, y:102-162 — connects S3 left top
      { x: 45,  y: 56,  w: 60,  h: 130 },  // x:15-75,   y:-9-121  — connects S4 left
    ],
    green: { cx: 45, cy: 32, r: 38 },
    bunkers: [
      { cx: 60,  cy: 500, r: 22 }, { cx: 200, cy: 440, r: 24 },
      { cx: 320, cy: 370, r: 22 }, { cx: 320, cy: 215, r: 22 },
      { cx: 160, cy: 132, r: 24 }, { cx: 45,  cy: 56,  r: 20 },
    ],
    water: [
      { x: 90,  y: 410, w: 160, h: 60 },
      { x: 290, y: 195, w: 60,  h: 100 },
      { x: 75,  y: 102, w: 175, h: 60  },
    ],
    trees: [
      { cx: 14,  cy: 528, r: 40 }, { cx: 358, cy: 528, r: 40 },
      { cx: 358, cy: 56,  r: 40 }, { cx: 14,  cy: 290, r: 40 },
      { cx: 358, cy: 290, r: 40 },
    ],
    wind: { dx: -0.06, dy: -0.06, label: 'NW 9' },
  },

  // ── 149: TRIPLE ISLAND ───────────────────────────────────────────────────────
  // Par 5 island chain. Three platforms — player must hop each one in order.
  // Cannot skip: Tee→Island2 = 349 units (over 300 max flight); Island1→Cup = 336.
  // Wind pushes ball right off the small targets.
  {
    name: 'Triple Island',
    par: 5,
    tee: { x: 160, y: 510 },
    cup: { x: 280, y: 50 },
    segments: [
      { x: 160, y: 510, w: 90,  h: 80  },  // tee island
      { x: 80,  y: 320, w: 75,  h: 75  },  // island 1  (206 units from tee)
      { x: 240, y: 170, w: 75,  h: 75  },  // island 2  (219 units from island 1)
      { x: 280, y: 50,  w: 70,  h: 65  },  // cup island (131 units from island 2)
    ],
    green:   { cx: 280, cy: 50, r: 28 },
    bunkers: [
      { cx: 74,  cy: 313, r: 14 },  // edge bunker island 1
      { cx: 248, cy: 163, r: 14 },  // edge bunker island 2
      { cx: 280, cy: 46,  r: 16 },  // bunker on cup island — must land clean
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.025, dy: 0, label: 'E 5' },
  },

  // ── 150: SKY WALK ────────────────────────────────────────────────────────────
  // Par 4, two small islands with fierce crosswind. Tee→Cup skip is 403 units —
  // impossible. Both intermediate platforms are tiny (62×62) with central bunkers.
  {
    name: 'Sky Walk',
    par: 4,
    tee: { x: 160, y: 510 },
    cup: { x: 240, y: 115 },
    segments: [
      { x: 160, y: 510, w: 90,  h: 80  },  // tee island
      { x: 80,  y: 300, w: 62,  h: 62  },  // island 1  (225 units from tee)
      { x: 240, y: 115, w: 65,  h: 60  },  // cup island (245 units from island 1)
    ],
    green:   { cx: 240, cy: 115, r: 24 },
    bunkers: [
      { cx: 80,  cy: 300, r: 18 },  // nearly fills island 1 — must land on edge
      { cx: 240, cy: 115, r: 16 },  // bunker guards the cup
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.040, dy: 0, label: 'E 7' },
  },

  // ── 151: PINHOLE ─────────────────────────────────────────────────────────────
  // Par 3 — the cup island is only 52×52. One shot to reach it, then putt.
  // Strong crosswind punishes anything but a perfectly compensated aim line.
  {
    name: 'Pinhole',
    par: 3,
    tee: { x: 160, y: 490 },
    cup: { x: 70,  y: 355 },
    segments: [
      { x: 160, y: 490, w: 90,  h: 80  },  // tee island
      { x: 70,  y: 355, w: 52,  h: 52  },  // cup island — tiny target (162 units away)
    ],
    green:   { cx: 70, cy: 355, r: 20 },
    bunkers: [
      { cx: 70,  cy: 355, r: 15 },  // bunker covers most of the landing area
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.038, dy: 0, label: 'E 6' },
  },

  // ── 152: THE STAIRCASE ───────────────────────────────────────────────────────
  // Par 6 — four-island diagonal staircase. Each hop is 160-230 units.
  // NW wind fights the diagonal shots, requiring heavy compensation each step.
  {
    name: 'The Staircase',
    par: 6,
    tee: { x: 160, y: 510 },
    cup: { x: 120, y: 45 },
    segments: [
      { x: 160, y: 510, w: 90,  h: 80  },  // tee
      { x: 265, y: 385, w: 72,  h: 72  },  // island 1  (163 units from tee)
      { x: 70,  y: 265, w: 72,  h: 72  },  // island 2  (229 units from island 1)
      { x: 250, y: 185, w: 72,  h: 72  },  // island 3  (197 units from island 2)
      { x: 120, y: 45,  w: 70,  h: 65  },  // cup island (191 units from island 3)
    ],
    green:   { cx: 120, cy: 45, r: 26 },
    bunkers: [
      { cx: 265, cy: 380, r: 16 },
      { cx: 70,  cy: 260, r: 16 },
      { cx: 250, cy: 180, r: 16 },
      { cx: 120, cy: 42,  r: 18 },
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: -0.028, dy: -0.014, label: 'NW 5' },
  },

  // ── 153: THE SERPENTINE ──────────────────────────────────────────────────────
  // Par 8 — the hardest island hole. Six mandatory hops in a tight zigzag.
  // Each platform is only 70×70. Even one mis-hit means OB and losing a stroke.
  {
    name: 'The Serpentine',
    par: 8,
    tee: { x: 160, y: 510 },
    cup: { x: 130, y: 30 },
    segments: [
      { x: 160, y: 510, w: 90,  h: 80  },  // tee
      { x: 260, y: 385, w: 70,  h: 70  },  // hop 1  (160 units from tee)
      { x: 60,  y: 280, w: 70,  h: 70  },  // hop 2  (226 units from hop 1)
      { x: 250, y: 185, w: 70,  h: 70  },  // hop 3  (212 units from hop 2)
      { x: 75,  y: 100, w: 70,  h: 70  },  // hop 4  (195 units from hop 3)
      { x: 255, y: 50,  w: 70,  h: 70  },  // hop 5  (187 units from hop 4)
      { x: 130, y: 30,  w: 70,  h: 65  },  // cup island (127 units from hop 5)
    ],
    green:   { cx: 130, cy: 30, r: 26 },
    bunkers: [
      { cx: 260, cy: 382, r: 14 },
      { cx: 60,  cy: 277, r: 14 },
      { cx: 250, cy: 182, r: 14 },
      { cx: 75,  cy: 97,  r: 14 },
      { cx: 255, cy: 47,  r: 14 },
      { cx: 130, cy: 28,  r: 16 },
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.028, dy: 0, label: 'E 5' },
  },
];
