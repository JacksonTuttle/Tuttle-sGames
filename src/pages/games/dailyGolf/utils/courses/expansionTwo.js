/**
 * expansionTwo.js — Expansion two — fifty-one more, half classic and half contraption.
 *
 * ── ORDER IS LOAD-BEARING ───────────────────────────────────────────────
 *
 * The daily course is a SEEDED SHUFFLE of the whole catalogue, so a hole's
 * position in the concatenated list decides which day it lands on.
 * Reordering these files, or the holes inside one, silently rewrites every
 * past and future daily — including rounds people have already played and
 * the pars their leaderboard scores were measured against. courses.test.js
 * pins the catalogue's fingerprint for exactly that reason.
 */
export const expansionTwo = [
  // ═══════════════ EXPANSION II — 50 more holes, classic and contraption ═════

  // ── BERMUDA BLAST ── three-stone island line straight up the map.
  {
    name: 'Bermuda Blast',
    par: 3,
    tee: { x: 160, y: 548 },
    cup: { x: 160, y: 132 },
    segments: [
      { x: 160, y: 535, w: 100, h: 74 },
      { x: 160, y: 330, w: 84,  h: 64 },
      { x: 160, y: 140, w: 110, h: 90 },
    ],
    green:   { cx: 160, cy: 132, r: 25 },
    bunkers: [],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.018, dy: 0, label: 'E 3' },
  },

  // ── THE SLOT ── a 56-wide chute the whole way; the head widens for the green.
  {
    name: 'The Slot',
    par: 3,
    tee: { x: 160, y: 528 },
    cup: { x: 160, y: 112 },
    segments: [
      { x: 160, y: 330, w: 56,  h: 440 },
      { x: 160, y: 120, w: 110, h: 80  },
    ],
    green:   { cx: 160, cy: 112, r: 24 },
    bunkers: [],
    water: [
      { x: 0,   y: 70, w: 100, h: 500 },
      { x: 220, y: 70, w: 100, h: 500 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── DUNE RUNNER ── wide open, but the dunes never stop coming.
  {
    name: 'Dune Runner',
    par: 4,
    tee: { x: 160, y: 522 },
    cup: { x: 160, y: 118 },
    segments: [
      { x: 160, y: 320, w: 96, h: 460 },
    ],
    green:   { cx: 160, cy: 118, r: 25 },
    bunkers: [
      { cx: 132, cy: 452, r: 14 }, { cx: 190, cy: 420, r: 13 },
      { cx: 138, cy: 356, r: 14 }, { cx: 188, cy: 312, r: 13 },
      { cx: 130, cy: 262, r: 14 }, { cx: 186, cy: 220, r: 13 },
      { cx: 138, cy: 172, r: 13 },
    ],
    water: [
      { x: 0,   y: 80, w: 104, h: 480 },
      { x: 216, y: 80, w: 104, h: 480 },
    ],
    trees: [],
    wind: { dx: -0.018, dy: 0, label: 'W 3' },
  },

  // ── MIRROR LAKE ── two mirrored carries over the lake, bridge stone between.
  {
    name: 'Mirror Lake',
    par: 4,
    tee: { x: 160, y: 520 },
    cup: { x: 160, y: 140 },
    segments: [
      { x: 160, y: 500, w: 240, h: 100 },
      { x: 160, y: 325, w: 70,  h: 150 },
      { x: 160, y: 150, w: 240, h: 120 },
    ],
    green:   { cx: 160, cy: 140, r: 25 },
    bunkers: [
      { cx: 122, cy: 152, r: 13 }, { cx: 198, cy: 150, r: 13 },
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0, dy: 0.012, label: 'N 2' },
  },

  // ── THE HORSESHOE ── a double-back S with the pin at the far west end.
  {
    name: 'The Horseshoe',
    par: 5,
    tee: { x: 80, y: 520 },
    cup: { x: 75, y: 90 },
    segments: [
      { x: 80,  y: 470, w: 80,  h: 160 },
      { x: 160, y: 345, w: 240, h: 90  },
      { x: 240, y: 215, w: 80,  h: 180 },
      { x: 160, y: 90,  w: 240, h: 70  },
    ],
    green:   { cx: 75, cy: 90, r: 21 },
    bunkers: [
      { cx: 118, cy: 92, r: 13 },
    ],
    water: [
      { x: 0,   y: 150, w: 110, h: 180 },
      { x: 150, y: 410, w: 170, h: 140 },
    ],
    trees: [],
    wind: { dx: 0, dy: -0.006, label: 'S 1' },
  },

  // ── SANDTRAP CITY ── downtown grid of bunkers; pick a clean street.
  {
    name: 'Sandtrap City',
    par: 4,
    tee: { x: 160, y: 522 },
    cup: { x: 160, y: 115 },
    segments: [
      { x: 160, y: 320, w: 110, h: 460 },
    ],
    green:   { cx: 160, cy: 115, r: 24 },
    bunkers: [
      { cx: 130, cy: 440, r: 13 }, { cx: 190, cy: 440, r: 13 },
      { cx: 130, cy: 370, r: 13 }, { cx: 190, cy: 370, r: 13 },
      { cx: 130, cy: 300, r: 13 }, { cx: 190, cy: 300, r: 13 },
      { cx: 130, cy: 230, r: 13 }, { cx: 190, cy: 230, r: 13 },
      { cx: 160, cy: 180, r: 13 },
    ],
    water: [
      { x: 0,   y: 80, w: 98,  h: 480 },
      { x: 222, y: 80, w: 98,  h: 480 },
    ],
    trees: [],
    wind: { dx: 0.012, dy: 0, label: 'E 2' },
  },

  // ── THE FANG ── forest teeth close in on both sides of the lane.
  {
    name: 'The Fang',
    par: 3,
    tee: { x: 160, y: 525 },
    cup: { x: 160, y: 150 },
    segments: [
      { x: 160, y: 340, w: 70, h: 420 },
    ],
    green:   { cx: 160, cy: 150, r: 24 },
    bunkers: [],
    water: [
      { x: 35,  y: 180, w: 80, h: 160 },
      { x: 205, y: 180, w: 80, h: 160 },
      { x: 0,   y: 360, w: 110, h: 200 },
      { x: 210, y: 360, w: 110, h: 200 },
    ],
    trees: [
      { cx: 70, cy: 130, r: 40 }, { cx: 250, cy: 130, r: 40 },
    ],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── WINDMILL WAY ── alternating cross-conveyors shove your roll off-line
  // like turning windmill blades.
  {
    name: 'Windmill Way',
    par: 4,
    tee: { x: 160, y: 522 },
    cup: { x: 160, y: 115 },
    segments: [
      { x: 160, y: 320, w: 100, h: 460 },
    ],
    green:   { cx: 160, cy: 115, r: 24 },
    bunkers: [],
    boosts: [
      { x: 130, y: 380, r: 13, dx: 0.10,  dy: 0 },
      { x: 190, y: 300, r: 13, dx: -0.10, dy: 0 },
      { x: 130, y: 220, r: 13, dx: 0.10,  dy: 0 },
    ],
    water: [
      { x: 0,   y: 80, w: 102, h: 480 },
      { x: 218, y: 80, w: 102, h: 480 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0.012, label: 'N 2' },
  },

  // ── HIGH NOON ── two floating mesas up to a sky-high green.
  {
    name: 'High Noon',
    par: 3,
    tee: { x: 160, y: 535 },
    cup: { x: 160, y: 112 },
    segments: [
      { x: 160, y: 520, w: 120, h: 90 },
      { x: 160, y: 300, w: 90,  h: 70, elev: 12 },
      { x: 160, y: 120, w: 100, h: 84, elev: 26 },
    ],
    green:   { cx: 160, cy: 112, r: 24 },
    bunkers: [],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: -0.012, dy: 0, label: 'W 2' },
  },

  // ── LONGSHOT LAGOON ── five stones zig-zagging the lagoon diagonally.
  {
    name: 'Longshot Lagoon',
    par: 5,
    tee: { x: 65, y: 545 },
    cup: { x: 235, y: 68 },
    segments: [
      { x: 65,  y: 540, w: 88, h: 64 },
      { x: 150, y: 420, w: 64, h: 56 },
      { x: 235, y: 300, w: 64, h: 56 },
      { x: 150, y: 180, w: 64, h: 56 },
      { x: 235, y: 75,  w: 92, h: 70 },
    ],
    green:   { cx: 235, cy: 68, r: 22 },
    bunkers: [],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: -0.012, dy: 0, label: 'W 2' },
  },

  // ── THE BENDS ── two hard corners; hug the inside line or pay the lakes.
  {
    name: 'The Bends',
    par: 4,
    tee: { x: 75, y: 520 },
    cup: { x: 245, y: 155 },
    segments: [
      { x: 75,  y: 470, w: 70,  h: 160 },
      { x: 160, y: 350, w: 240, h: 80  },
      { x: 245, y: 225, w: 70,  h: 170 },
    ],
    green:   { cx: 245, cy: 155, r: 23 },
    bunkers: [
      { cx: 245, cy: 205, r: 13 },
    ],
    water: [
      { x: 0,   y: 140, w: 160, h: 180 },
      { x: 150, y: 410, w: 170, h: 130 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0.012, label: 'N 2' },
  },

  // ── CANNONBALL COVE ── one big carry to a green ringed with sand.
  {
    name: 'Cannonball Cove',
    par: 3,
    tee: { x: 160, y: 515 },
    cup: { x: 160, y: 175 },
    segments: [
      { x: 160, y: 490, w: 200, h: 120 },
      { x: 160, y: 190, w: 140, h: 120 },
    ],
    green:   { cx: 160, cy: 175, r: 24 },
    bunkers: [
      { cx: 125, cy: 180, r: 13 }, { cx: 195, cy: 180, r: 13 },
      { cx: 160, cy: 215, r: 13 },
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.012, dy: 0, label: 'E 2' },
  },

  // ── THE GRINDER ── the fairway narrows every step of the climb.
  {
    name: 'The Grinder',
    par: 5,
    tee: { x: 160, y: 525 },
    cup: { x: 160, y: 105 },
    segments: [
      { x: 160, y: 470, w: 110, h: 160 },
      { x: 160, y: 310, w: 84,  h: 160 },
      { x: 160, y: 150, w: 64,  h: 160 },
    ],
    green:   { cx: 160, cy: 105, r: 21 },
    bunkers: [
      { cx: 136, cy: 388, r: 13 }, { cx: 184, cy: 306, r: 12 },
      { cx: 140, cy: 226, r: 12 },
    ],
    water: [
      { x: 0,   y: 60, w: 104, h: 500 },
      { x: 216, y: 60, w: 104, h: 500 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0.024, label: 'N 4' },
  },

  // ── WORMHOLE WARREN ── two rabbit holes, one green — either flank stone
  // warps you to a different side of the pin.
  {
    name: 'Wormhole Warren',
    par: 4,
    tee: { x: 160, y: 548 },
    cup: { x: 160, y: 100 },
    segments: [
      { x: 160, y: 545, w: 92,  h: 64 },
      { x: 78,  y: 390, w: 66,  h: 58 },
      { x: 242, y: 390, w: 66,  h: 58 },
      { x: 160, y: 110, w: 120, h: 92 },
    ],
    green:   { cx: 160, cy: 100, r: 24 },
    bunkers: [],
    teleporters: [
      { from: { x: 78,  y: 390, r: 14 }, to: { x: 130, y: 132 } },
      { from: { x: 242, y: 390, r: 14 }, to: { x: 190, y: 132 } },
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── THE ESCALATOR ── three rising floors, conveyor on every one.
  {
    name: 'The Escalator',
    par: 4,
    tee: { x: 160, y: 522 },
    cup: { x: 160, y: 108 },
    segments: [
      { x: 160, y: 470, w: 90, h: 160 },
      { x: 160, y: 300, w: 90, h: 180, elev: 12 },
      { x: 160, y: 130, w: 96, h: 160, elev: 24 },
    ],
    green:   { cx: 160, cy: 108, r: 23 },
    bunkers: [],
    boosts: [
      { x: 160, y: 440, r: 14, dx: 0, dy: -0.11 },
      { x: 160, y: 300, r: 14, dx: 0, dy: -0.11 },
      { x: 160, y: 175, r: 14, dx: 0, dy: -0.10 },
    ],
    water: [
      { x: 0,   y: 40, w: 100, h: 510 },
      { x: 220, y: 40, w: 100, h: 510 },
    ],
    trees: [],
    wind: { dx: -0.012, dy: 0, label: 'W 2' },
  },

  // ── PORTAL PINCH ── the sand pinch blocks the roll; the burrow goes under it.
  {
    name: 'Portal Pinch',
    par: 3,
    tee: { x: 160, y: 528 },
    cup: { x: 160, y: 145 },
    segments: [
      { x: 160, y: 330, w: 64, h: 440 },
    ],
    green:   { cx: 160, cy: 145, r: 22 },
    bunkers: [
      { cx: 140, cy: 250, r: 12 }, { cx: 180, cy: 250, r: 12 },
      { cx: 160, cy: 224, r: 12 },
    ],
    teleporters: [{ from: { x: 160, y: 430, r: 13 }, to: { x: 160, y: 180 } }],
    water: [
      { x: 0,   y: 100, w: 116, h: 470 },
      { x: 204, y: 100, w: 116, h: 470 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── SLIPGATE SOUND ── hop to the gate, ride it across the sound, then a
  // short iron home.
  {
    name: 'Slipgate Sound',
    par: 5,
    tee: { x: 70, y: 545 },
    cup: { x: 240, y: 64 },
    segments: [
      { x: 70,  y: 530, w: 96, h: 72 },
      { x: 195, y: 415, w: 70, h: 60 },
      { x: 70,  y: 270, w: 70, h: 60 },
      { x: 240, y: 190, w: 70, h: 60 },
      { x: 240, y: 70,  w: 96, h: 68 },
    ],
    green:   { cx: 240, cy: 64, r: 22 },
    bunkers: [],
    teleporters: [{ from: { x: 195, y: 415, r: 14 }, to: { x: 240, y: 200 } }],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.018, dy: 0, label: 'E 3' },
  },

  // ── CONVEYOR CROSS ── crossing traffic: the intersection's belts shove
  // through-rollers sideways.
  {
    name: 'Conveyor Cross',
    par: 4,
    tee: { x: 160, y: 522 },
    cup: { x: 160, y: 115 },
    segments: [
      { x: 160, y: 320, w: 70,  h: 460 },
      { x: 160, y: 320, w: 260, h: 70  },
    ],
    green:   { cx: 160, cy: 115, r: 23 },
    bunkers: [],
    boosts: [
      { x: 80,  y: 320, r: 14, dx: 0.11,  dy: 0 },
      { x: 240, y: 320, r: 14, dx: -0.11, dy: 0 },
    ],
    water: [
      { x: 0,   y: 60,  w: 110, h: 200 },
      { x: 210, y: 60,  w: 110, h: 200 },
      { x: 0,   y: 400, w: 110, h: 160 },
      { x: 210, y: 400, w: 110, h: 160 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0.012, label: 'N 2' },
  },

  // ── THE TIME SAVER ── the honest route loops the whole harbor; the gate
  // by the quay skips half of it, straight into a bunker ambush.
  {
    name: 'The Time Saver',
    par: 4,
    tee: { x: 160, y: 520 },
    cup: { x: 245, y: 120 },
    segments: [
      { x: 75,  y: 320, w: 80,  h: 460 },
      { x: 160, y: 510, w: 250, h: 80  },
      { x: 245, y: 320, w: 80,  h: 460 },
    ],
    green:   { cx: 245, cy: 120, r: 24 },
    bunkers: [
      { cx: 245, cy: 300, r: 14 }, { cx: 245, cy: 190, r: 13 },
    ],
    teleporters: [{ from: { x: 85, y: 510, r: 14 }, to: { x: 245, y: 250 } }],
    water: [
      { x: 118, y: 90, w: 84, h: 370 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0.012, label: 'N 2' },
  },

  // ── STAR CHAMBER ── two decoy stones, two star-gates, one chamber green.
  {
    name: 'Star Chamber',
    par: 3,
    tee: { x: 160, y: 545 },
    cup: { x: 160, y: 130 },
    segments: [
      { x: 160, y: 530, w: 110, h: 80 },
      { x: 70,  y: 330, w: 60,  h: 54 },
      { x: 250, y: 330, w: 60,  h: 54 },
      { x: 160, y: 140, w: 120, h: 100 },
    ],
    green:   { cx: 160, cy: 130, r: 24 },
    bunkers: [],
    teleporters: [
      { from: { x: 70,  y: 330, r: 13 }, to: { x: 130, y: 160 } },
      { from: { x: 250, y: 330, r: 13 }, to: { x: 190, y: 160 } },
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── BOOST BAY ── the mid-island pad fires anything moving straight across
  // the second strait — enter slow or overshoot the green entirely.
  {
    name: 'Boost Bay',
    par: 3,
    tee: { x: 160, y: 520 },
    cup: { x: 160, y: 135 },
    segments: [
      { x: 160, y: 505, w: 190, h: 90  },
      { x: 160, y: 330, w: 110, h: 70  },
      { x: 160, y: 150, w: 170, h: 130 },
    ],
    green:   { cx: 160, cy: 135, r: 25 },
    bunkers: [],
    boosts: [{ x: 160, y: 330, r: 15, dx: 0, dy: -0.13 }],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: -0.012, dy: 0, label: 'W 2' },
  },

  // ── THE UNDERTOW ── the current runs AGAINST you on the approach — putt
  // through it with conviction or drift right back out.
  {
    name: 'The Undertow',
    par: 4,
    tee: { x: 160, y: 522 },
    cup: { x: 160, y: 112 },
    segments: [
      { x: 160, y: 320, w: 90, h: 460 },
    ],
    green:   { cx: 160, cy: 112, r: 24 },
    bunkers: [],
    boosts: [
      { x: 160, y: 240, r: 13, dx: 0, dy: 0.10 },
      { x: 160, y: 180, r: 12, dx: 0, dy: 0.08 },
    ],
    water: [
      { x: 0,   y: 80, w: 106, h: 480 },
      { x: 214, y: 80, w: 106, h: 480 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── SIDEWAYS SLIDE ── the whole midfield conveys east toward the drink;
  // aim up the west rail and let the slide carry you to center.
  {
    name: 'Sideways Slide',
    par: 3,
    tee: { x: 160, y: 528 },
    cup: { x: 160, y: 150 },
    segments: [
      { x: 160, y: 330, w: 110, h: 440 },
    ],
    green:   { cx: 160, cy: 150, r: 24 },
    bunkers: [],
    boosts: [
      { x: 130, y: 330, r: 12, dx: 0.09, dy: 0 },
      { x: 160, y: 330, r: 12, dx: 0.09, dy: 0 },
      { x: 190, y: 330, r: 12, dx: 0.09, dy: 0 },
    ],
    water: [
      { x: 0,   y: 110, w: 90, h: 440 },
      { x: 225, y: 110, w: 95, h: 440 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── WARP & WEFT ── warp up the west thread, then ride the weft belts
  // across to a pin at the far end of the loom.
  {
    name: 'Warp & Weft',
    par: 5,
    tee: { x: 75, y: 520 },
    cup: { x: 60, y: 85 },
    segments: [
      { x: 75,  y: 450, w: 70,  h: 200 },
      { x: 160, y: 320, w: 240, h: 64  },
      { x: 245, y: 200, w: 70,  h: 180 },
      { x: 160, y: 85,  w: 240, h: 60  },
    ],
    green:   { cx: 60, cy: 85, r: 21 },
    bunkers: [],
    teleporters: [{ from: { x: 75, y: 380, r: 13 }, to: { x: 245, y: 140 } }],
    boosts: [
      { x: 200, y: 85, r: 13, dx: -0.12, dy: 0 },
      { x: 120, y: 85, r: 13, dx: -0.12, dy: 0 },
    ],
    water: [
      { x: 0,   y: 140, w: 160, h: 160 },
      { x: 150, y: 400, w: 170, h: 120 },
    ],
    trees: [],
    wind: { dx: 0, dy: -0.006, label: 'S 1' },
  },

  // ── TURBO TURNPIKE ── three boosts, three tolls — the sand collects from
  // anyone who takes the fast lane crooked.
  {
    name: 'Turbo Turnpike',
    par: 5,
    tee: { x: 160, y: 525 },
    cup: { x: 160, y: 112 },
    segments: [
      { x: 160, y: 320, w: 100, h: 460 },
    ],
    green:   { cx: 160, cy: 112, r: 24 },
    bunkers: [
      { cx: 132, cy: 430, r: 13 }, { cx: 190, cy: 360, r: 13 },
      { cx: 130, cy: 250, r: 13 }, { cx: 188, cy: 170, r: 12 },
    ],
    boosts: [
      { x: 160, y: 460, r: 14, dx: 0, dy: -0.12 },
      { x: 160, y: 330, r: 14, dx: 0, dy: -0.12 },
      { x: 160, y: 200, r: 14, dx: 0, dy: -0.12 },
    ],
    water: [
      { x: 0,   y: 80, w: 102, h: 480 },
      { x: 218, y: 80, w: 102, h: 480 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0.018, label: 'N 3' },
  },

  // ── THE LOOPHOLE ── a ring with a moated core: the bottom door drops you
  // in the core, the core's own door pops you out beside the pin.
  {
    name: 'The Loophole',
    par: 4,
    tee: { x: 60, y: 470 },
    cup: { x: 270, y: 130 },
    segments: [
      { x: 70,  y: 300, w: 70,  h: 380 },
      { x: 250, y: 300, w: 70,  h: 380 },
      { x: 160, y: 130, w: 250, h: 70  },
      { x: 160, y: 470, w: 250, h: 70  },
      { x: 160, y: 300, w: 60,  h: 60  },
    ],
    green:   { cx: 270, cy: 130, r: 20 },
    bunkers: [],
    teleporters: [
      { from: { x: 200, y: 470, r: 13 }, to: { x: 160, y: 312 } },
      { from: { x: 160, y: 285, r: 12 }, to: { x: 230, y: 130 } },
    ],
    water: [
      { x: 115, y: 175, w: 90, h: 85 },
      { x: 115, y: 345, w: 90, h: 85 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── SPRINGFIELD ── a field full of springs; every rolling line pops.
  {
    name: 'Springfield',
    par: 4,
    tee: { x: 160, y: 522 },
    cup: { x: 160, y: 115 },
    segments: [
      { x: 160, y: 320, w: 104, h: 460 },
    ],
    green:   { cx: 160, cy: 115, r: 24 },
    bunkers: [],
    bouncers: [
      { x: 140, y: 430, r: 13, power: 2.3 },
      { x: 185, y: 340, r: 13, power: 2.3 },
      { x: 140, y: 250, r: 13, power: 2.3 },
    ],
    water: [
      { x: 0,   y: 80, w: 100, h: 480 },
      { x: 220, y: 80, w: 100, h: 480 },
    ],
    trees: [],
    wind: { dx: 0.012, dy: 0, label: 'E 2' },
  },

  // ── POLE VAULT ── one spring, one strait, stick the landing.
  {
    name: 'Pole Vault',
    par: 3,
    tee: { x: 160, y: 545 },
    cup: { x: 160, y: 205 },
    segments: [
      { x: 160, y: 530, w: 120, h: 84  },
      { x: 160, y: 240, w: 150, h: 130 },
    ],
    green:   { cx: 160, cy: 205, r: 25 },
    bunkers: [],
    bouncers: [{ x: 160, y: 500, r: 14, power: 2.6 }],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── BUNNY HOP ── little hops on little springs the whole way home.
  {
    name: 'Bunny Hop',
    par: 4,
    tee: { x: 160, y: 552 },
    cup: { x: 160, y: 108 },
    segments: [
      { x: 160, y: 540, w: 100, h: 70 },
      { x: 160, y: 405, w: 84,  h: 58 },
      { x: 160, y: 275, w: 84,  h: 58 },
      { x: 160, y: 120, w: 110, h: 90 },
    ],
    green:   { cx: 160, cy: 108, r: 24 },
    bunkers: [],
    bouncers: [
      { x: 160, y: 405, r: 13, power: 2.3 },
      { x: 160, y: 275, r: 13, power: 2.3 },
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: -0.012, dy: 0, label: 'W 2' },
  },

  // ── CRATERMAKER ── two center craters seal the fairway; the spring vaults
  // the first, your nerve handles the second.
  {
    name: 'Cratermaker',
    par: 4,
    tee: { x: 160, y: 522 },
    cup: { x: 160, y: 112 },
    segments: [
      { x: 160, y: 320, w: 110, h: 460 },
    ],
    green:   { cx: 160, cy: 112, r: 24 },
    bunkers: [
      { cx: 160, cy: 400, r: 20 }, { cx: 128, cy: 404, r: 12 }, { cx: 194, cy: 404, r: 12 },
      { cx: 160, cy: 260, r: 20 }, { cx: 128, cy: 256, r: 12 }, { cx: 194, cy: 256, r: 12 },
    ],
    bouncers: [{ x: 160, y: 470, r: 14, power: 2.5 }],
    water: [
      { x: 0,   y: 80, w: 98,  h: 480 },
      { x: 222, y: 80, w: 98,  h: 480 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0.012, label: 'N 2' },
  },

  // ── THE SKI JUMP ── climb the ramp, hit the lip at speed, fly the valley.
  {
    name: 'The Ski Jump',
    par: 5,
    tee: { x: 160, y: 525 },
    cup: { x: 160, y: 100 },
    segments: [
      { x: 160, y: 500, w: 110, h: 100 },
      { x: 160, y: 350, w: 90,  h: 120, elev: 14 },
      { x: 160, y: 120, w: 140, h: 120, elev: 4 },
    ],
    green:   { cx: 160, cy: 100, r: 24 },
    bunkers: [],
    bouncers: [{ x: 160, y: 310, r: 14, power: 2.6 }],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0, dy: -0.006, label: 'S 1' },
  },

  // ── MOON BOUNCE ── low gravity, big spring, one giant leap to the green.
  {
    name: 'Moon Bounce',
    par: 3,
    tee: { x: 160, y: 545 },
    cup: { x: 160, y: 205 },
    segments: [
      { x: 160, y: 520, w: 130, h: 100 },
      { x: 160, y: 240, w: 160, h: 140 },
    ],
    green:   { cx: 160, cy: 205, r: 26 },
    bunkers: [],
    bouncers: [{ x: 160, y: 490, r: 15, power: 2.7 }],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── STILT WALKER ── tiny stilts across the deep end, springs on two.
  {
    name: 'Stilt Walker',
    par: 5,
    tee: { x: 70, y: 545 },
    cup: { x: 250, y: 74 },
    segments: [
      { x: 70,  y: 540, w: 80, h: 64 },
      { x: 70,  y: 400, w: 54, h: 50 },
      { x: 160, y: 300, w: 54, h: 50 },
      { x: 250, y: 200, w: 54, h: 50 },
      { x: 250, y: 80,  w: 90, h: 66 },
    ],
    green:   { cx: 250, cy: 74, r: 22 },
    bunkers: [],
    bouncers: [
      { x: 70,  y: 400, r: 12, power: 2.3 },
      { x: 250, y: 200, r: 12, power: 2.3 },
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.012, dy: 0, label: 'E 2' },
  },

  // ── THE HIGHBOARD ── dive from the high platform; the spring supplies the
  // send-off, your pace picks the entry point.
  {
    name: 'The Highboard',
    par: 3,
    tee: { x: 160, y: 540 },
    cup: { x: 160, y: 190 },
    segments: [
      { x: 160, y: 520, w: 110, h: 84, elev: 20 },
      { x: 160, y: 230, w: 170, h: 150 },
    ],
    green:   { cx: 160, cy: 190, r: 25 },
    bunkers: [],
    bouncers: [{ x: 160, y: 495, r: 14, power: 2.7 }],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── CANNON ROW ── three cannons on the quay — pick one, load it with
  // pace, and fire yourself over the channel.
  {
    name: 'Cannon Row',
    par: 4,
    tee: { x: 160, y: 520 },
    cup: { x: 160, y: 120 },
    segments: [
      { x: 160, y: 505, w: 220, h: 90  },
      { x: 160, y: 140, w: 220, h: 140 },
    ],
    green:   { cx: 160, cy: 120, r: 25 },
    bunkers: [
      { cx: 122, cy: 148, r: 13 }, { cx: 198, cy: 146, r: 13 },
    ],
    bouncers: [
      { x: 100, y: 480, r: 13, power: 2.6 },
      { x: 160, y: 480, r: 13, power: 2.6 },
      { x: 220, y: 480, r: 13, power: 2.6 },
    ],
    water: [
      { x: 0, y: 225, w: 320, h: 220 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0.012, label: 'N 2' },
  },

  // ── GUSHER GULCH ── geysers erupt along the canyon switchbacks.
  {
    name: 'Gusher Gulch',
    par: 5,
    tee: { x: 75, y: 520 },
    cup: { x: 60, y: 100 },
    segments: [
      { x: 75,  y: 460, w: 70,  h: 180 },
      { x: 160, y: 340, w: 240, h: 60  },
      { x: 245, y: 220, w: 70,  h: 180 },
      { x: 160, y: 100, w: 240, h: 60  },
    ],
    green:   { cx: 60, cy: 100, r: 21 },
    bunkers: [],
    bouncers: [
      { x: 75,  y: 420, r: 12, power: 2.2 },
      { x: 120, y: 340, r: 12, power: 2.2 },
      { x: 245, y: 260, r: 12, power: 2.2 },
    ],
    water: [
      { x: 0,   y: 150, w: 160, h: 150 },
      { x: 130, y: 400, w: 190, h: 150 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0.012, label: 'N 2' },
  },

  // ── TWO-STEP TOWER ── two terraces, two springs, one summit pin.
  {
    name: 'Two-Step Tower',
    par: 4,
    tee: { x: 160, y: 522 },
    cup: { x: 160, y: 108 },
    segments: [
      { x: 160, y: 480, w: 100, h: 140 },
      { x: 160, y: 310, w: 90,  h: 200, elev: 14 },
      { x: 160, y: 130, w: 100, h: 160, elev: 28 },
    ],
    green:   { cx: 160, cy: 108, r: 24 },
    bunkers: [],
    bouncers: [
      { x: 160, y: 440, r: 13, power: 2.4 },
      { x: 160, y: 270, r: 13, power: 2.4 },
    ],
    water: [
      { x: 0,   y: 50, w: 102, h: 500 },
      { x: 218, y: 50, w: 102, h: 500 },
    ],
    trees: [],
    wind: { dx: 0.018, dy: 0, label: 'E 3' },
  },

  // ── THE GRASSHOPPER ── one clean hop over the sand belt; land soft.
  {
    name: 'The Grasshopper',
    par: 3,
    tee: { x: 160, y: 528 },
    cup: { x: 160, y: 148 },
    segments: [
      { x: 160, y: 335, w: 96, h: 430 },
    ],
    green:   { cx: 160, cy: 148, r: 24 },
    bunkers: [
      { cx: 135, cy: 290, r: 13 }, { cx: 185, cy: 290, r: 13 },
      { cx: 160, cy: 316, r: 13 },
    ],
    bouncers: [{ x: 160, y: 400, r: 14, power: 2.5 }],
    water: [
      { x: 0,   y: 110, w: 102, h: 460 },
      { x: 218, y: 110, w: 102, h: 460 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── THE WHIRLIGIG ── angled fans spin your roll up the table into one
  // last pop from the center spring.
  {
    name: 'The Whirligig',
    par: 4,
    tee: { x: 160, y: 522 },
    cup: { x: 160, y: 115 },
    segments: [
      { x: 160, y: 320, w: 120, h: 460 },
    ],
    green:   { cx: 160, cy: 115, r: 24 },
    bunkers: [],
    boosts: [
      { x: 120, y: 400, r: 12, dx: 0.08,  dy: -0.06 },
      { x: 200, y: 330, r: 12, dx: -0.08, dy: -0.06 },
      { x: 120, y: 260, r: 12, dx: 0.08,  dy: -0.06 },
    ],
    bouncers: [{ x: 160, y: 190, r: 12, power: 2.2 }],
    water: [
      { x: 0,   y: 80, w: 92,  h: 480 },
      { x: 228, y: 80, w: 92,  h: 480 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── DOODLEBUG ── a burrow, a spring, and 74 units of fairway to use them in.
  {
    name: 'Doodlebug',
    par: 3,
    tee: { x: 160, y: 528 },
    cup: { x: 160, y: 155 },
    segments: [
      { x: 160, y: 335, w: 74, h: 430 },
    ],
    green:   { cx: 160, cy: 155, r: 23 },
    bunkers: [],
    teleporters: [{ from: { x: 160, y: 470, r: 13 }, to: { x: 160, y: 300 } }],
    bouncers: [{ x: 160, y: 240, r: 13, power: 2.3 }],
    water: [
      { x: 0,   y: 110, w: 108, h: 460 },
      { x: 212, y: 110, w: 108, h: 460 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── THE MARBLE RUN ── drop in and let the machine take it: belts push the
  // cross corridors, a geyser pops the climb, a chute skips the last corner.
  {
    name: 'The Marble Run',
    par: 5,
    tee: { x: 75, y: 520 },
    cup: { x: 60, y: 100 },
    segments: [
      { x: 75,  y: 460, w: 70,  h: 180 },
      { x: 160, y: 340, w: 240, h: 60  },
      { x: 245, y: 220, w: 70,  h: 180 },
      { x: 160, y: 100, w: 240, h: 60  },
    ],
    green:   { cx: 60, cy: 100, r: 21 },
    bunkers: [],
    boosts: [
      { x: 120, y: 340, r: 13, dx: 0.12,  dy: 0 },
      { x: 200, y: 340, r: 13, dx: 0.12,  dy: 0 },
      { x: 140, y: 100, r: 13, dx: -0.12, dy: 0 },
    ],
    bouncers: [{ x: 245, y: 260, r: 12, power: 2.2 }],
    teleporters: [{ from: { x: 245, y: 160, r: 13 }, to: { x: 200, y: 100 } }],
    water: [
      { x: 0,   y: 150, w: 160, h: 150 },
      { x: 130, y: 400, w: 190, h: 150 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0.012, label: 'N 2' },
  },

  // ── CHAIN LIGHTNING ── the first gate drops you ON the second gate —
  // one clean hop arcs the whole map in two flashes.
  {
    name: 'Chain Lightning',
    par: 4,
    tee: { x: 160, y: 552 },
    cup: { x: 160, y: 95 },
    segments: [
      { x: 160, y: 540, w: 100, h: 72 },
      { x: 78,  y: 380, w: 64,  h: 56 },
      { x: 242, y: 240, w: 64,  h: 56 },
      { x: 160, y: 105, w: 120, h: 90 },
    ],
    green:   { cx: 160, cy: 95, r: 24 },
    bunkers: [],
    teleporters: [
      { from: { x: 78,  y: 380, r: 13 }, to: { x: 242, y: 248 } },
      { from: { x: 242, y: 240, r: 13 }, to: { x: 185, y: 125 } },
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── PORTAL PINBALL ── four bumper springs and an express chute under the
  // whole table for the brave.
  {
    name: 'Portal Pinball',
    par: 4,
    tee: { x: 160, y: 522 },
    cup: { x: 160, y: 112 },
    segments: [
      { x: 160, y: 320, w: 120, h: 460 },
    ],
    green:   { cx: 160, cy: 112, r: 24 },
    bunkers: [],
    bouncers: [
      { x: 130, y: 420, r: 12, power: 2.2 },
      { x: 190, y: 360, r: 12, power: 2.2 },
      { x: 130, y: 300, r: 12, power: 2.2 },
      { x: 190, y: 240, r: 12, power: 2.2 },
    ],
    teleporters: [{ from: { x: 160, y: 470, r: 12 }, to: { x: 160, y: 200 } }],
    water: [
      { x: 0,   y: 80, w: 92,  h: 480 },
      { x: 228, y: 80, w: 92,  h: 480 },
    ],
    trees: [],
    wind: { dx: 0.012, dy: 0, label: 'E 2' },
  },

  // ── THE CONVEYORIUM ── a museum of moving walkways; every corridor's belt
  // feeds the center line.
  {
    name: 'The Conveyorium',
    par: 5,
    tee: { x: 160, y: 525 },
    cup: { x: 160, y: 115 },
    segments: [
      { x: 160, y: 320, w: 80,  h: 460 },
      { x: 160, y: 430, w: 260, h: 60  },
      { x: 160, y: 210, w: 260, h: 60  },
    ],
    green:   { cx: 160, cy: 115, r: 24 },
    bunkers: [],
    boosts: [
      { x: 90,  y: 430, r: 13, dx: 0.11,  dy: 0 },
      { x: 230, y: 430, r: 13, dx: -0.11, dy: 0 },
      { x: 90,  y: 210, r: 13, dx: 0.11,  dy: 0 },
      { x: 230, y: 210, r: 13, dx: -0.11, dy: 0 },
      { x: 160, y: 320, r: 13, dx: 0,     dy: -0.11 },
    ],
    water: [
      { x: 0,   y: 60,  w: 105, h: 110 },
      { x: 215, y: 60,  w: 105, h: 110 },
      { x: 0,   y: 255, w: 105, h: 135 },
      { x: 215, y: 255, w: 105, h: 135 },
      { x: 0,   y: 475, w: 105, h: 85  },
      { x: 215, y: 475, w: 105, h: 85  },
    ],
    trees: [],
    wind: { dx: 0, dy: 0.018, label: 'N 3' },
  },

  // ── SKYHOOK ── gate to the low plateau, spring-hook up to the summit shelf.
  {
    name: 'Skyhook',
    par: 4,
    tee: { x: 160, y: 552 },
    cup: { x: 235, y: 100 },
    segments: [
      { x: 160, y: 540, w: 100, h: 72 },
      { x: 160, y: 390, w: 80,  h: 60 },
      { x: 90,  y: 220, w: 90,  h: 80, elev: 18 },
      { x: 235, y: 110, w: 100, h: 84, elev: 30 },
    ],
    green:   { cx: 235, cy: 100, r: 23 },
    bunkers: [],
    teleporters: [{ from: { x: 160, y: 390, r: 13 }, to: { x: 90, y: 235 } }],
    bouncers: [{ x: 90, y: 195, r: 13, power: 2.4 }],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: -0.012, dy: 0, label: 'W 2' },
  },

  // ── THE GIZMO ── belt, spring, and a short chute — one of everything in
  // one tidy lane.
  {
    name: 'The Gizmo',
    par: 3,
    tee: { x: 160, y: 528 },
    cup: { x: 160, y: 148 },
    segments: [
      { x: 160, y: 330, w: 86, h: 440 },
    ],
    green:   { cx: 160, cy: 148, r: 23 },
    bunkers: [],
    boosts: [{ x: 160, y: 450, r: 13, dx: 0, dy: -0.11 }],
    bouncers: [{ x: 160, y: 360, r: 13, power: 2.3 }],
    teleporters: [{ from: { x: 160, y: 250, r: 12 }, to: { x: 160, y: 175 } }],
    water: [
      { x: 0,   y: 100, w: 108, h: 470 },
      { x: 212, y: 100, w: 108, h: 470 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── LOOP-THE-LOOP ── a full ring with a moated island mid-loop; the
  // bottom door drops you there, its belt slings you out east.
  {
    name: 'Loop-the-Loop',
    par: 4,
    tee: { x: 75, y: 490 },
    cup: { x: 262, y: 150 },
    segments: [
      { x: 70,  y: 320, w: 70,  h: 300 },
      { x: 250, y: 320, w: 70,  h: 300 },
      { x: 160, y: 150, w: 250, h: 70  },
      { x: 160, y: 490, w: 250, h: 70  },
      { x: 160, y: 320, w: 60,  h: 64  },
    ],
    green:   { cx: 262, cy: 150, r: 20 },
    bunkers: [],
    teleporters: [{ from: { x: 100, y: 490, r: 13 }, to: { x: 160, y: 335 } }],
    boosts: [{ x: 160, y: 320, r: 12, dx: 0.11, dy: 0 }],
    water: [
      { x: 115, y: 200, w: 90, h: 85 },
      { x: 115, y: 368, w: 90, h: 85 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── MACHINE SHOP ── every tool on the bench: a nudging belt, a gate, and
  // a spring, chained across the diagonal.
  {
    name: 'Machine Shop',
    par: 5,
    tee: { x: 70, y: 548 },
    cup: { x: 240, y: 64 },
    segments: [
      { x: 70,  y: 535, w: 96, h: 70 },
      { x: 185, y: 420, w: 70, h: 60 },
      { x: 70,  y: 290, w: 66, h: 58 },
      { x: 240, y: 190, w: 64, h: 56 },
      { x: 240, y: 72,  w: 96, h: 68 },
    ],
    green:   { cx: 240, cy: 64, r: 22 },
    bunkers: [],
    boosts: [{ x: 185, y: 415, r: 13, dx: -0.05, dy: -0.10 }],
    teleporters: [{ from: { x: 70, y: 290, r: 13 }, to: { x: 240, y: 200 } }],
    bouncers: [{ x: 240, y: 185, r: 12, power: 2.3 }],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.012, dy: 0, label: 'E 2' },
  },

  // ── THE WHATCHAMACALLIT ── two identical doors mid-lane. One is an
  // express to the green. The other sends you back to the start. Choose.
  {
    name: 'The Whatchamacallit',
    par: 3,
    tee: { x: 160, y: 525 },
    cup: { x: 160, y: 140 },
    segments: [
      { x: 160, y: 330, w: 90, h: 440 },
    ],
    green:   { cx: 160, cy: 140, r: 24 },
    bunkers: [],
    teleporters: [
      { from: { x: 130, y: 300, r: 12 }, to: { x: 130, y: 480 } },
      { from: { x: 190, y: 300, r: 12 }, to: { x: 160, y: 170 } },
    ],
    water: [
      { x: 0,   y: 100, w: 106, h: 470 },
      { x: 214, y: 100, w: 106, h: 470 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── BIG FINISH ── the expansion's closer: a door for the putt, a spring
  // for the hop, a belt for the climb, and a pin waiting at the top.
  {
    name: 'Big Finish',
    par: 5,
    tee: { x: 160, y: 552 },
    cup: { x: 160, y: 95 },
    segments: [
      { x: 160, y: 540, w: 110, h: 70 },
      { x: 160, y: 400, w: 90,  h: 64 },
      { x: 160, y: 255, w: 90,  h: 64 },
      { x: 160, y: 105, w: 130, h: 100 },
    ],
    green:   { cx: 160, cy: 95, r: 24 },
    bunkers: [
      { cx: 126, cy: 128, r: 12 }, { cx: 196, cy: 126, r: 12 },
    ],
    teleporters: [{ from: { x: 200, y: 540, r: 12 }, to: { x: 160, y: 420 } }],
    bouncers: [{ x: 160, y: 395, r: 13, power: 2.4 }],
    boosts: [{ x: 160, y: 255, r: 13, dx: 0, dy: -0.10 }],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0, dy: 0.012, label: 'N 2' },
  },

  // ── TILT-A-WHIRL ── deflector pads flank the final approach, shoving
  // putts off-line at the last second. Come in with conviction.
  {
    name: 'Tilt-A-Whirl',
    par: 3,
    tee: { x: 160, y: 528 },
    cup: { x: 160, y: 112 },
    segments: [
      { x: 160, y: 340, w: 86,  h: 420 },  // y:130-550
      { x: 160, y: 120, w: 130, h: 90  },  // green head y:75-165
    ],
    green:   { cx: 160, cy: 112, r: 25 },
    bunkers: [],
    boosts: [
      { x: 128, y: 150, r: 11, dx: -0.07, dy: 0 },
      { x: 192, y: 150, r: 11, dx: 0.07,  dy: 0 },
    ],
    water: [
      { x: 0,   y: 65, w: 90,  h: 500 },
      { x: 230, y: 65, w: 90,  h: 500 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },
];
