/**
 * Course definitions for Daily Golf.
 * Logical coordinate space: 320 × 580 (width × height), origin top-left.
 *
 * Segment format: { x: centerX, y: centerY, w: width, h: height }
 * Bunker format:  { cx, cy, r }  — circular sand trap
 * Water format:   { x: left, y: top, w, h } — rectangular water hazard
 *
 * Tee is start position; cup is hole position. Both must lie inside a segment.
 */

export const HOLES = [
  // ── 1: STRAIGHT SHOT ─────────────────────────────────────────────────────
  {
    name: 'Fairway',
    par: 2,
    tee: { x: 160, y: 520 },
    cup: { x: 160, y: 65 },
    segments: [
      { x: 160, y: 292, w: 100, h: 524 },
    ],
    bunkers: [],
    water: [],
  },

  // ── 2: DOGLEG RIGHT ───────────────────────────────────────────────────────
  {
    name: 'Dogleg Right',
    par: 3,
    tee: { x: 100, y: 520 },
    cup: { x: 250, y: 175 },
    segments: [
      { x: 100, y: 360, w: 110, h: 360 },   // vertical shaft  x:45-155, y:180-540
      { x: 215, y: 225, w: 200, h: 110 },   // horizontal arm  x:115-315, y:170-280
    ],
    bunkers: [],
    water: [],
  },

  // ── 3: DOGLEG LEFT ────────────────────────────────────────────────────────
  {
    name: 'Dogleg Left',
    par: 3,
    tee: { x: 220, y: 520 },
    cup: { x: 70, y: 175 },
    segments: [
      { x: 220, y: 360, w: 110, h: 360 },   // vertical shaft  x:165-275
      { x: 105, y: 225, w: 200, h: 110 },   // horizontal arm  x:5-205
    ],
    bunkers: [],
    water: [],
  },

  // ── 4: WIDE OPEN WITH BUNKERS ─────────────────────────────────────────────
  {
    name: 'Sand Trap',
    par: 3,
    tee: { x: 160, y: 520 },
    cup: { x: 160, y: 70 },
    segments: [
      { x: 160, y: 295, w: 230, h: 550 },
    ],
    bunkers: [
      { cx: 115, cy: 340, r: 34 },
      { cx: 215, cy: 240, r: 30 },
    ],
    water: [],
  },

  // ── 5: NARROW CORRIDOR ───────────────────────────────────────────────────
  {
    name: 'Narrow',
    par: 2,
    tee: { x: 160, y: 530 },
    cup: { x: 160, y: 55 },
    segments: [
      { x: 160, y: 292, w: 58, h: 524 },
    ],
    bunkers: [],
    water: [],
  },

  // ── 6: S-CURVE ────────────────────────────────────────────────────────────
  {
    name: 'S-Curve',
    par: 4,
    tee: { x: 100, y: 525 },
    cup: { x: 228, y: 110 },
    segments: [
      { x: 100, y: 440, w: 110, h: 200 },   // bottom section  x:45-155, y:340-540
      { x: 170, y: 330, w: 210, h: 100 },   // middle bridge   x:65-275, y:280-380
      { x: 230, y: 200, w: 110, h: 200 },   // top section     x:175-285, y:100-300
    ],
    bunkers: [],
    water: [],
  },

  // ── 7: Z-SHAPE ────────────────────────────────────────────────────────────
  {
    name: 'Zigzag',
    par: 4,
    tee: { x: 240, y: 520 },
    cup: { x: 82, y: 110 },
    segments: [
      { x: 240, y: 440, w: 110, h: 200 },   // bottom right    x:185-295, y:340-540
      { x: 160, y: 320, w: 220, h: 100 },   // middle bridge   x:50-270, y:270-370
      { x: 82,  y: 185, w: 110, h: 210 },   // top left        x:27-137, y:80-290
    ],
    bunkers: [],
    water: [],
  },

  // ── 8: WATER HAZARD ──────────────────────────────────────────────────────
  {
    name: 'Water',
    par: 3,
    tee: { x: 160, y: 525 },
    cup: { x: 160, y: 100 },
    segments: [
      { x: 160, y: 460, w: 100, h: 180 },   // bottom          y:370-550
      { x: 160, y: 170, w: 100, h: 180 },   // top             y:80-260
    ],
    bunkers: [],
    water: [
      { x: 110, y: 260, w: 100, h: 110 },   // gap             y:260-370
    ],
  },

  // ── 9: FUNNEL ─────────────────────────────────────────────────────────────
  {
    name: 'Funnel',
    par: 3,
    tee: { x: 160, y: 520 },
    cup: { x: 160, y: 75 },
    segments: [
      { x: 160, y: 410, w: 220, h: 260 },   // wide bottom     y:280-540
      { x: 160, y: 195, w: 80,  h: 270 },   // narrow top      y:60-330
    ],
    bunkers: [],
    water: [],
  },

  // ── 10: ISLAND GREEN ─────────────────────────────────────────────────────
  {
    name: 'Island',
    par: 3,
    tee: { x: 160, y: 525 },
    cup: { x: 160, y: 120 },
    segments: [
      { x: 160, y: 445, w: 200, h: 210 },   // tee area        x:60-260, y:340-550
      { x: 160, y: 290, w: 50,  h: 130 },   // bridge          x:135-185, y:225-355
      { x: 160, y: 145, w: 160, h: 120 },   // island green    x:80-240,  y:85-205
    ],
    bunkers: [],
    water: [
      { x: 60,  y: 215, w: 75, h: 145 },    // left of bridge
      { x: 185, y: 215, w: 75, h: 145 },    // right of bridge
    ],
  },

  // ── 11: TRIPLE CORNER ────────────────────────────────────────────────────
  {
    name: 'Corner',
    par: 4,
    tee: { x: 258, y: 525 },
    cup: { x: 62, y: 100 },
    segments: [
      { x: 258, y: 400, w: 100, h: 300 },   // right column    x:208-308, y:250-550
      { x: 155, y: 258, w: 210, h: 100 },   // horizontal      x:50-260,  y:208-308
      { x: 62,  y: 148, w: 100, h: 200 },   // left column     x:12-112,  y:48-248
    ],
    bunkers: [
      { cx: 160, cy: 258, r: 26 },           // bunker at the bend
    ],
    water: [],
  },

  // ── 12: WIDE WITH CENTRAL BUNKER ─────────────────────────────────────────
  {
    name: 'Obstacle',
    par: 3,
    tee: { x: 160, y: 520 },
    cup: { x: 160, y: 65 },
    segments: [
      { x: 160, y: 295, w: 240, h: 550 },
    ],
    bunkers: [
      { cx: 160, cy: 295, r: 58 },           // large central bunker — must go around it
    ],
    water: [],
  },
];
