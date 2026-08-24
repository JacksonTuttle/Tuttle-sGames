/**
 * marathons.js — The marathon par 5s, grouped by how many forced hops each one demands —
 * four, then five, and on up to ten. The banner above each set is its design
 * brief, and the sets get shorter as the demand goes up.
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
export const marathons = [
  // ═══════════ MARATHON PAR 5s — designed with 4 forced hops ═════════════════

  // ── THE STAIRCASE ── four-island diagonal staircase into a NW wind.
  {
    name: 'The Staircase',
    par: 5,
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

  // ── MINEFIELD ── a 645-unit boustrophedon with sand at every landing zone.
  // Four placement shots thread the mines; bombers plug and pay.
  {
    name: 'Minefield',
    par: 5,
    tee: { x: 60,  y: 535 },
    cup: { x: 260, y: 60 },
    segments: [
      { x: 60,  y: 430, w: 78,  h: 260 },  // y:300-560
      { x: 160, y: 300, w: 240, h: 60  },  // x:40-280
      { x: 260, y: 165, w: 78,  h: 260 },  // y:35-295
    ],
    green:   { cx: 260, cy: 60, r: 24 },
    bunkers: [
      { cx: 45,  cy: 480, r: 14 }, { cx: 78,  cy: 432, r: 14 },
      { cx: 48,  cy: 378, r: 14 }, { cx: 76,  cy: 326, r: 14 },
      { cx: 118, cy: 286, r: 14 }, { cx: 160, cy: 314, r: 14 }, { cx: 204, cy: 288, r: 14 },
      { cx: 243, cy: 238, r: 14 }, { cx: 277, cy: 192, r: 14 },
      { cx: 246, cy: 146, r: 14 }, { cx: 276, cy: 102, r: 13 },
      { cx: 240, cy: 78,  r: 11 }, { cx: 281, cy: 84,  r: 11 },
    ],
    water: [],
    trees: [
      { cx: 160, cy: 170, r: 46 }, { cx:  60, cy: 120, r: 44 },
      { cx: 160, cy: 450, r: 44 }, { cx: 280, cy: 480, r: 40 },
    ],
    wind: { dx: -0.024, dy: -0.014, label: 'SE 4' },
  },

  // ── FOUR CORNERS ── two collinear hops up, then two hops across the top.
  // Tee→island-2 is 337 — the opening run cannot be skipped.
  {
    name: 'Four Corners',
    par: 5,
    tee: { x: 60,  y: 540 },
    cup: { x: 275, y: 30 },
    segments: [
      { x: 60,  y: 540, w: 90, h: 76 },   // tee island
      { x: 95,  y: 375, w: 66, h: 60 },   // corner 1 (169)
      { x: 130, y: 210, w: 66, h: 60 },   // corner 2 (169)
      { x: 265, y: 140, w: 62, h: 56 },   // corner 3 (152)
      { x: 275, y: 34,  w: 62, h: 54 },   // cup island (106)
    ],
    green:   { cx: 275, cy: 30, r: 20 },
    bunkers: [],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: -0.03, dy: 0, label: 'W 5' },
  },

  // ── THE CRUCIBLE ── four 56-wide stones straight north into an E8 gale.
  // Every shot needs ~30 units of wind compensation. Skips drift to death.
  {
    name: 'The Crucible',
    par: 5,
    tee: { x: 160, y: 545 },
    cup: { x: 160, y: 34 },
    segments: [
      { x: 160, y: 545, w: 90, h: 66 },   // tee island
      { x: 160, y: 412, w: 56, h: 52 },   // stone 1 (133)
      { x: 160, y: 286, w: 56, h: 52 },   // stone 2 (126)
      { x: 160, y: 160, w: 56, h: 52 },   // stone 3 (126)
      { x: 160, y: 38,  w: 60, h: 56 },   // cup island (122)
    ],
    green:   { cx: 160, cy: 34, r: 19 },
    bunkers: [],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.048, dy: 0, label: 'E 8' },
  },

  // ── BROKEN ROAD ── two island hops, then land on the far shore and cross
  // it to a guarded cup. Four distinct shots to reach putting range.
  {
    name: 'Broken Road',
    par: 5,
    tee: { x: 160, y: 512 },
    cup: { x: 222, y: 104 },
    segments: [
      { x: 160, y: 512, w: 120, h: 88 },  // tee land
      { x: 230, y: 392, w: 64,  h: 58 },  // island 1 (139 from tee)
      { x: 75,  y: 292, w: 62,  h: 56 },  // island 2 (184 from island 1)
      { x: 160, y: 120, w: 200, h: 90 },  // far shore x:60-260, y:75-165
    ],
    green:   { cx: 222, cy: 104, r: 23 },
    bunkers: [
      { cx: 176, cy: 122, r: 13 }, { cx: 220, cy: 138, r: 12 },  // shore guards
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0, dy: -0.018, label: 'S 3' },
  },

  // ═══════════ MARATHON PAR 5s — designed with 5 forced hops ═════════════════

  // ── PILGRIMAGE ── five stations: three collinear 153-unit climbs (skips are
  // 313+, blocked), then two hops east along the summit.
  {
    name: 'Pilgrimage',
    par: 5,
    tee: { x: 60,  y: 542 },
    cup: { x: 290, y: 115 },
    segments: [
      { x: 60,  y: 542, w: 88, h: 72 },   // tee island
      { x: 80,  y: 390, w: 64, h: 58 },   // station 1 (153)
      { x: 100, y: 238, w: 64, h: 58 },   // station 2 (153)
      { x: 120, y: 86,  w: 64, h: 58 },   // station 3 (153)
      { x: 212, y: 42,  w: 60, h: 54 },   // station 4 (102)
      { x: 290, y: 118, w: 56, h: 50 },   // cup island (107)
    ],
    green:   { cx: 290, cy: 115, r: 18 },
    bunkers: [],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: -0.03, dy: 0, label: 'W 5' },
  },

  // ── SEVEN SEAS ── five zigzag crossings on 60-wide islands. Hero lines
  // exist at 190-225 units — into an E6 wind, they usually drown.
  {
    name: 'Seven Seas',
    par: 5,
    tee: { x: 160, y: 542 },
    cup: { x: 130, y: 44 },
    segments: [
      { x: 160, y: 542, w: 88, h: 72 },   // tee island
      { x: 60,  y: 410, w: 60, h: 54 },   // sea 1 (166)
      { x: 240, y: 330, w: 60, h: 54 },   // sea 2 (197)
      { x: 80,  y: 225, w: 60, h: 54 },   // sea 3 (191)
      { x: 250, y: 135, w: 60, h: 54 },   // sea 4 (192)
      { x: 130, y: 48,  w: 64, h: 58 },   // cup island (148)
    ],
    green:   { cx: 130, cy: 44, r: 20 },
    bunkers: [],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.036, dy: 0, label: 'E 6' },
  },

  // ── LABYRINTH ── a 900-unit quadruple-S of 54-wide corridor. Five legs,
  // five landings; diagonals land in the void. The most honest par 7.
  {
    name: 'Labyrinth',
    par: 5,
    tee: { x: 60, y: 540 },
    cup: { x: 60, y: 60 },
    segments: [
      { x: 60,  y: 455, w: 54,  h: 230 },  // leg 1 y:340-570
      { x: 160, y: 365, w: 254, h: 54  },  // leg 2 x:33-287
      { x: 260, y: 258, w: 54,  h: 216 },  // leg 3 y:150-366
      { x: 160, y: 150, w: 254, h: 54  },  // leg 4 x:33-287
      { x: 60,  y: 72,  w: 54,  h: 106 },  // leg 5 y:19-125
    ],
    green:   { cx: 60, cy: 60, r: 20 },
    bunkers: [
      { cx: 60,  cy: 360, r: 14 },
      { cx: 238, cy: 358, r: 14 },
      { cx: 258, cy: 180, r: 13 },
      { cx: 88,  cy: 152, r: 13 },
    ],
    water: [
      { x: 120, y: 420, w: 200, h: 160 },
      { x: 0,   y: 195, w: 200, h: 120 },
      { x: 120, y: 0,   w: 200, h: 100 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0.03, label: 'N 5' },
  },

  // ── WIDOW'S WALK ── five 52-wide stones dead ahead — in an E9 gale.
  // ~26 units of drift per hop. The whole hole is one wind-reading exam.
  {
    name: "Widow's Walk",
    par: 5,
    tee: { x: 160, y: 548 },
    cup: { x: 160, y: 44 },
    segments: [
      { x: 160, y: 548, w: 86, h: 64 },   // tee island
      { x: 160, y: 448, w: 52, h: 48 },   // stone 1 (100)
      { x: 160, y: 348, w: 52, h: 48 },   // stone 2 (100)
      { x: 160, y: 248, w: 52, h: 48 },   // stone 3 (100)
      { x: 160, y: 148, w: 52, h: 48 },   // stone 4 (100)
      { x: 160, y: 48,  w: 56, h: 52 },   // cup island (100)
    ],
    green:   { cx: 160, cy: 44, r: 18 },
    bunkers: [],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.054, dy: 0, label: 'E 9' },
  },

  // ═══════════ MARATHON PAR 5s — designed with 6 forced hops ═════════════════

  // ── THE SERPENTINE ── six mandatory hops in a tight zigzag.
  {
    name: 'The Serpentine',
    par: 5,
    tee: { x: 160, y: 510 },
    cup: { x: 130, y: 30 },
    segments: [
      { x: 160, y: 510, w: 90,  h: 80  },  // tee
      { x: 260, y: 385, w: 70,  h: 70  },  // hop 1  (160 units from tee)
      { x: 60,  y: 280, w: 70,  h: 70  },  // hop 2  (226 units from hop 1)
      { x: 250, y: 185, w: 70,  h: 70  },  // hop 3  (212 units from hop 2)
      { x: 70,  y: 125, w: 70,  h: 70  },  // hop 4  (190 units from hop 3)
      { x: 255, y: 50,  w: 70,  h: 70  },  // hop 5  (187 units from hop 4)
      { x: 130, y: 30,  w: 70,  h: 65  },  // cup island (127 units from hop 5)
    ],
    green:   { cx: 130, cy: 30, r: 26 },
    bunkers: [
      { cx: 260, cy: 382, r: 14 },
      { cx: 60,  cy: 277, r: 14 },
      { cx: 250, cy: 182, r: 14 },
      { cx: 70,  cy: 122, r: 14 },
      { cx: 255, cy: 47,  r: 14 },
      { cx: 130, cy: 28,  r: 16 },
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.028, dy: 0, label: 'E 5' },
  },

  // ── ARCHIPELAGO RUN ── six slalom hops along the full diagonal. The cup is
  // 543 units from the tee — no shot in the game gets anywhere near it.
  {
    name: 'Archipelago Run',
    par: 5,
    tee: { x: 60,  y: 542 },
    cup: { x: 280, y: 45 },
    segments: [
      { x: 60,  y: 542, w: 88, h: 72 },   // tee island
      { x: 155, y: 455, w: 54, h: 48 },   // isle 1 (129)
      { x: 80,  y: 370, w: 54, h: 48 },   // isle 2 (117)
      { x: 170, y: 290, w: 54, h: 48 },   // isle 3 (120)
      { x: 110, y: 185, w: 54, h: 48 },   // isle 4 (121)
      { x: 200, y: 110, w: 54, h: 48 },   // isle 5 (117)
      { x: 280, y: 48,  w: 58, h: 52 },   // cup island (103)
    ],
    green:   { cx: 280, cy: 45, r: 19 },
    bunkers: [],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.03, dy: 0, label: 'E 5' },
  },

  // ── DANTE'S DESCENT ── start at the top, six short hops down through a W7
  // gale. Short hops sound easy — the wind disagrees on every single one.
  {
    name: "Dante's Descent",
    par: 5,
    tee: { x: 160, y: 42 },
    cup: { x: 182, y: 549 },
    segments: [
      { x: 160, y: 42,  w: 88, h: 64 },   // tee island (top of the map!)
      { x: 130, y: 128, w: 54, h: 48 },   // circle 1 (91)
      { x: 190, y: 215, w: 54, h: 48 },   // circle 2 (106)
      { x: 130, y: 300, w: 54, h: 48 },   // circle 3 (105)
      { x: 190, y: 388, w: 54, h: 48 },   // circle 4 (106)
      { x: 130, y: 475, w: 54, h: 48 },   // circle 5 (106)
      { x: 182, y: 552, w: 58, h: 50 },   // cup island (93)
    ],
    green:   { cx: 182, cy: 549, r: 18 },
    bunkers: [],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: -0.042, dy: 0, label: 'W 7' },
  },

  // ═══════════ MARATHON PAR 5s — designed with 7 forced hops ═════════════════

  // ── NINE LIVES ── seven zigzag hops from bottom-right to top-left. The cup
  // sits 538 units from the tee, far beyond any single shot.
  {
    name: 'Nine Lives',
    par: 5,
    tee: { x: 260, y: 545 },
    cup: { x: 60,  y: 45 },
    segments: [
      { x: 260, y: 545, w: 86, h: 64 },   // tee island
      { x: 160, y: 462, w: 54, h: 48 },   // life 1 (130)
      { x: 245, y: 385, w: 54, h: 48 },   // life 2 (114)
      { x: 155, y: 315, w: 54, h: 48 },   // life 3 (114)
      { x: 220, y: 220, w: 54, h: 48 },   // life 4 (115)
      { x: 135, y: 150, w: 54, h: 48 },   // life 5 (110)
      { x: 200, y: 62,  w: 54, h: 48 },   // life 6 (109)
      { x: 60,  y: 48,  w: 58, h: 52 },   // cup island (141)
    ],
    green:   { cx: 60, cy: 45, r: 18 },
    bunkers: [],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: -0.024, dy: 0, label: 'W 4' },
  },

  // ── THE LONG GOODBYE ── seven short hops... in an E9 gale that drifts
  // every shot ~25 units. Miss one compensation and say goodbye to a stroke.
  // Cup is 509 units out, tucked by the right edge where overdrift drowns.
  {
    name: 'The Long Goodbye',
    par: 5,
    tee: { x: 160, y: 548 },
    cup: { x: 285, y: 55 },
    segments: [
      { x: 160, y: 548, w: 86, h: 64 },   // tee island
      { x: 60,  y: 458, w: 52, h: 46 },   // hop 1 (135)
      { x: 66,  y: 348, w: 52, h: 46 },   // hop 2 (110)
      { x: 58,  y: 238, w: 52, h: 46 },   // hop 3 (110)
      { x: 66,  y: 128, w: 52, h: 46 },   // hop 4 (110)
      { x: 140, y: 52,  w: 52, h: 46 },   // hop 5 (106)
      { x: 218, y: 135, w: 52, h: 46 },   // hop 6 (114)
      { x: 285, y: 58,  w: 54, h: 48 },   // cup island (102)
    ],
    green:   { cx: 285, cy: 55, r: 17 },
    bunkers: [],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.054, dy: 0, label: 'E 9' },
  },

  // ═══════════ MARATHON PAR 5 — designed with 8 forced hops ══════════════════

  // ── THE ODYSSEY ── eight slalom legs weaving up the full diagonal in an E8
  // wind. The cup waits 551 units from the tee — over half the map away.
  {
    name: 'The Odyssey',
    par: 5,
    tee: { x: 50,  y: 548 },
    cup: { x: 285, y: 50 },
    segments: [
      { x: 50,  y: 548, w: 84, h: 64 },   // tee island
      { x: 160, y: 490, w: 52, h: 46 },   // leg 1 (124)
      { x: 65,  y: 404, w: 52, h: 46 },   // leg 2 (117)
      { x: 180, y: 382, w: 52, h: 46 },   // leg 3 (117)
      { x: 124, y: 280, w: 52, h: 46 },   // leg 4 (116)
      { x: 239, y: 258, w: 52, h: 46 },   // leg 5 (117)
      { x: 182, y: 156, w: 52, h: 46 },   // leg 6 (117)
      { x: 288, y: 134, w: 52, h: 46 },   // leg 7 (110)
      { x: 285, y: 52,  w: 56, h: 50 },   // cup island (82)
    ],
    green:   { cx: 285, cy: 50, r: 17 },
    bunkers: [],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.048, dy: 0, label: 'E 8' },
  },

  // ═══════════ MARATHON PAR 5 — designed with 9 forced hops ══════════════════

  // ── POSEIDON'S TRIAL ── nine crossings zigzagging bottom-right to top-left
  // against an E9 tempest. The cup is 553 units out — no wager exists.
  {
    name: "Poseidon's Trial",
    par: 5,
    tee: { x: 270, y: 548 },
    cup: { x: 40,  y: 45 },
    segments: [
      { x: 270, y: 548, w: 84, h: 64 },   // tee island (bottom right)
      { x: 172, y: 500, w: 50, h: 44 },   // trial 1 (109)
      { x: 255, y: 420, w: 50, h: 44 },   // trial 2 (101)
      { x: 150, y: 390, w: 50, h: 44 },   // trial 3 (109)
      { x: 210, y: 300, w: 50, h: 44 },   // trial 4 (108)
      { x: 105, y: 270, w: 50, h: 44 },   // trial 5 (109)
      { x: 165, y: 180, w: 50, h: 44 },   // trial 6 (108)
      { x: 60,  y: 150, w: 50, h: 44 },   // trial 7 (109)
      { x: 120, y: 62,  w: 50, h: 44 },   // trial 8 (106)
      { x: 42,  y: 48,  w: 56, h: 50 },   // cup island (79)
    ],
    green:   { cx: 40, cy: 45, r: 17 },
    bunkers: [],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.054, dy: 0, label: 'E 9' },
  },

  // ═══════════ MARATHON PAR 5 — designed with 10 forced hops ═════════════════

  // ── MOUNT OLYMPUS ── the summit climb: ten stations on 46-wide ledges in an
  // E10 hurricane, zigzagging 564 units corner to corner. Par is a badge of
  // honor. Under par is legend.
  {
    name: 'Mount Olympus',
    par: 5,
    tee: { x: 45,  y: 552 },
    cup: { x: 285, y: 42 },
    segments: [
      { x: 45,  y: 552, w: 84, h: 56 },   // base camp (bottom left)
      { x: 140, y: 505, w: 46, h: 42 },   // station 1 (106)
      { x: 65,  y: 435, w: 46, h: 42 },   // station 2 (103)
      { x: 160, y: 380, w: 46, h: 42 },   // station 3 (110)
      { x: 80,  y: 310, w: 46, h: 42 },   // station 4 (106)
      { x: 175, y: 255, w: 46, h: 42 },   // station 5 (110)
      { x: 95,  y: 185, w: 46, h: 42 },   // station 6 (106)
      { x: 190, y: 130, w: 46, h: 42 },   // station 7 (110)
      { x: 115, y: 60,  w: 46, h: 42 },   // station 8 (103)
      { x: 205, y: 58,  w: 46, h: 42 },   // station 9 (90)
      { x: 283, y: 45,  w: 54, h: 48 },   // cup island — the far summit (68)
    ],
    green:   { cx: 285, cy: 42, r: 16 },
    bunkers: [],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.06, dy: 0, label: 'E 10' },
  },
];
