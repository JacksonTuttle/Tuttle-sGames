/**
 * Course definitions for Daily Golf.
 * Logical coordinate space: 320 × 580 (width × height), origin top-left.
 *
 * Segment format: { x: centerX, y: centerY, w: width, h: height }
 * Bunker  format: { cx, cy, r }  — circular sand trap
 * Water   format: { x: left, y: top, w, h } — rectangular water hazard
 * Green   format: { cx, cy, r }  — circular green (smooth rolling, distinct visual)
 * Trees   format: [{ cx, cy, r }] — circular penalty zones outside fairway
 * Wind    format: { dx, dy, label } — per-frame velocity added during flight
 */

export const HOLES = [
  // ── 1: STRAIGHT SHOT ─────────────────────────────────────────────────────
  {
    name: 'Fairway',
    par: 2,
    tee:  { x: 160, y: 520 },
    cup:  { x: 160, y: 65 },
    segments: [
      { x: 160, y: 292, w: 100, h: 524 },
    ],
    green:   { cx: 160, cy: 65,  r: 38 },
    bunkers: [],
    water:   [],
    trees: [
      { cx:  70, cy: 180, r: 28 },
      { cx: 250, cy: 180, r: 28 },
      { cx:  75, cy: 400, r: 24 },
      { cx: 248, cy: 400, r: 24 },
    ],
    wind: { dx: 0.018, dy: 0, label: 'E 2' },
  },

  // ── 2: DOGLEG RIGHT ───────────────────────────────────────────────────────
  {
    name: 'Dogleg Right',
    par: 3,
    tee:  { x: 100, y: 520 },
    cup:  { x: 250, y: 175 },
    segments: [
      { x: 100, y: 360, w: 110, h: 360 },   // vertical shaft
      { x: 215, y: 225, w: 200, h: 110 },   // horizontal arm
    ],
    green:   { cx: 250, cy: 175, r: 35 },
    bunkers: [],
    water:   [],
    trees: [
      { cx: 180, cy: 490, r: 22 },
      { cx:  28, cy: 350, r: 26 },
      { cx:  28, cy: 200, r: 22 },
    ],
    wind: { dx: -0.015, dy: 0.012, label: 'SW 2' },
  },

  // ── 3: DOGLEG LEFT ────────────────────────────────────────────────────────
  {
    name: 'Dogleg Left',
    par: 3,
    tee:  { x: 220, y: 520 },
    cup:  { x: 70,  y: 175 },
    segments: [
      { x: 220, y: 360, w: 110, h: 360 },   // vertical shaft
      { x: 105, y: 225, w: 200, h: 110 },   // horizontal arm
    ],
    green:   { cx: 70,  cy: 175, r: 35 },
    bunkers: [],
    water:   [],
    trees: [
      { cx: 140, cy: 490, r: 22 },
      { cx: 295, cy: 350, r: 26 },
      { cx: 295, cy: 200, r: 22 },
    ],
    wind: { dx: 0.020, dy: 0, label: 'E 2' },
  },

  // ── 4: WIDE OPEN WITH BUNKERS ─────────────────────────────────────────────
  {
    name: 'Sand Trap',
    par: 3,
    tee:  { x: 160, y: 520 },
    cup:  { x: 160, y: 70 },
    segments: [
      { x: 160, y: 295, w: 230, h: 550 },
    ],
    green:   { cx: 160, cy: 70, r: 40 },
    bunkers: [
      { cx: 115, cy: 340, r: 34 },
      { cx: 215, cy: 240, r: 30 },
    ],
    water: [],
    trees: [],
    wind: { dx: 0.025, dy: 0.010, label: 'SE 3' },
  },

  // ── 5: NARROW CORRIDOR ───────────────────────────────────────────────────
  {
    name: 'Narrow',
    par: 2,
    tee:  { x: 160, y: 530 },
    cup:  { x: 160, y: 55 },
    segments: [
      { x: 160, y: 292, w: 58, h: 524 },
    ],
    green:   { cx: 160, cy: 55, r: 24 },
    bunkers: [],
    water:   [],
    trees: [
      { cx:  75, cy: 160, r: 46 },
      { cx: 245, cy: 160, r: 46 },
      { cx:  72, cy: 350, r: 44 },
      { cx: 248, cy: 350, r: 44 },
      { cx:  70, cy: 500, r: 30 },
      { cx: 250, cy: 500, r: 30 },
    ],
    wind: { dx: 0.040, dy: 0, label: 'E 4' },
  },

  // ── 6: S-CURVE ────────────────────────────────────────────────────────────
  {
    name: 'S-Curve',
    par: 4,
    tee:  { x: 100, y: 525 },
    cup:  { x: 228, y: 110 },
    segments: [
      { x: 100, y: 440, w: 110, h: 200 },   // bottom
      { x: 170, y: 330, w: 210, h: 100 },   // middle bridge
      { x: 230, y: 200, w: 110, h: 200 },   // top
    ],
    green:   { cx: 228, cy: 110, r: 34 },
    bunkers: [],
    water:   [],
    trees: [
      { cx:  30, cy: 350, r: 26 },
      { cx:  30, cy: 480, r: 24 },
      { cx: 290, cy: 250, r: 26 },
      { cx: 290, cy: 140, r: 24 },
    ],
    wind: { dx: -0.020, dy: 0.015, label: 'SW 2' },
  },

  // ── 7: Z-SHAPE ────────────────────────────────────────────────────────────
  {
    name: 'Zigzag',
    par: 4,
    tee:  { x: 240, y: 520 },
    cup:  { x: 82,  y: 110 },
    segments: [
      { x: 240, y: 440, w: 110, h: 200 },   // bottom right
      { x: 160, y: 320, w: 220, h: 100 },   // middle bridge
      { x: 82,  y: 185, w: 110, h: 210 },   // top left
    ],
    green:   { cx: 82, cy: 110, r: 34 },
    bunkers: [],
    water:   [],
    trees: [
      { cx: 310, cy: 260, r: 26 },
      { cx: 310, cy: 490, r: 24 },
      { cx:  12, cy: 280, r: 26 },
      { cx:  12, cy: 160, r: 24 },
    ],
    wind: { dx: 0.025, dy: 0, label: 'E 3' },
  },

  // ── 8: WATER HAZARD ──────────────────────────────────────────────────────
  {
    name: 'Water',
    par: 3,
    tee:  { x: 160, y: 525 },
    cup:  { x: 160, y: 100 },
    segments: [
      { x: 160, y: 460, w: 100, h: 180 },   // bottom
      { x: 160, y: 170, w: 100, h: 180 },   // top
    ],
    green:   { cx: 160, cy: 100, r: 32 },
    bunkers: [],
    water: [
      { x: 110, y: 260, w: 100, h: 110 },   // gap
    ],
    trees: [
      { cx:  70, cy: 310, r: 22 },
      { cx: 250, cy: 310, r: 22 },
    ],
    wind: { dx: 0, dy: -0.020, label: 'N 2' },
  },

  // ── 9: FUNNEL ─────────────────────────────────────────────────────────────
  {
    name: 'Funnel',
    par: 3,
    tee:  { x: 160, y: 520 },
    cup:  { x: 160, y: 75 },
    segments: [
      { x: 160, y: 410, w: 220, h: 260 },   // wide bottom
      { x: 160, y: 195, w: 80,  h: 270 },   // narrow top
    ],
    green:   { cx: 160, cy: 75, r: 30 },
    bunkers: [],
    water:   [],
    trees: [
      { cx:  78, cy: 240, r: 28 },
      { cx: 242, cy: 240, r: 28 },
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
      { x: 160, y: 445, w: 200, h: 210 },   // tee area
      { x: 160, y: 290, w: 50,  h: 130 },   // bridge
      { x: 160, y: 145, w: 160, h: 120 },   // island green
    ],
    green:   { cx: 160, cy: 120, r: 42 },
    bunkers: [],
    water: [
      { x: 60,  y: 215, w: 75,  h: 145 },   // left of bridge
      { x: 185, y: 215, w: 75,  h: 145 },   // right of bridge
    ],
    trees: [],
    wind: { dx: -0.030, dy: 0.020, label: 'SW 3' },
  },

  // ── 11: TRIPLE CORNER ────────────────────────────────────────────────────
  {
    name: 'Corner',
    par: 4,
    tee:  { x: 258, y: 525 },
    cup:  { x: 62,  y: 100 },
    segments: [
      { x: 258, y: 400, w: 100, h: 300 },   // right column
      { x: 155, y: 258, w: 210, h: 100 },   // horizontal
      { x: 62,  y: 148, w: 100, h: 200 },   // left column
    ],
    green:   { cx: 62, cy: 100, r: 34 },
    bunkers: [
      { cx: 160, cy: 258, r: 26 },           // at the bend
    ],
    water: [],
    trees: [
      { cx: 310, cy: 400, r: 26 },
      { cx: 158, cy: 480, r: 22 },
      { cx:  10, cy: 320, r: 22 },
    ],
    wind: { dx: 0.020, dy: -0.015, label: 'NE 2' },
  },

  // ── 12: WIDE WITH CENTRAL BUNKER ─────────────────────────────────────────
  {
    name: 'Obstacle',
    par: 3,
    tee:  { x: 160, y: 520 },
    cup:  { x: 160, y: 65 },
    segments: [
      { x: 160, y: 295, w: 240, h: 550 },
    ],
    green:   { cx: 160, cy: 65, r: 40 },
    bunkers: [
      { cx: 160, cy: 295, r: 58 },           // large central bunker
    ],
    water: [],
    trees: [],
    wind: { dx: -0.025, dy: 0, label: 'W 3' },
  },
];
