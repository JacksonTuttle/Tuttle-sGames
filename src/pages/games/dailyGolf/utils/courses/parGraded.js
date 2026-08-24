/**
 * parGraded.js — The three par-graded sets — eight par 3s, eight par 4s, seven par 5s. The
 * hand-designed named holes the game opened with are the first of these:
 * Warm-Up, Tightrope, Crosswind Alley, the Pinhole island.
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
export const parGraded = [
  // ═══════════════════════════ PAR 3 (8 holes) ═══════════════════════════════

  // ── WARM-UP ── simple: wide straight lane, brake bunkers before the green.
  {
    name: 'Warm-Up',
    par: 3,
    tee:  { x: 160, y: 498 },
    cup:  { x: 160, y: 152 },
    segments: [
      { x: 160, y: 320, w: 72, h: 400 },   // y:120-520
    ],
    green:   { cx: 160, cy: 152, r: 36 },
    bunkers: [
      { cx: 144, cy: 232, r: 15 },
      { cx: 178, cy: 206, r: 14 },
    ],
    water: [],
    trees: [
      { cx:  72, cy: 190, r: 46 }, { cx:  70, cy: 340, r: 48 }, { cx:  74, cy: 470, r: 42 },
      { cx: 248, cy: 190, r: 46 }, { cx: 250, cy: 340, r: 48 }, { cx: 246, cy: 470, r: 42 },
    ],
    wind: { dx: 0.012, dy: 0, label: 'E 2' },
  },

  // ── TIGHTROPE ── a 46-wide lane. No wind, no bunkers — pure accuracy.
  {
    name: 'Tightrope',
    par: 3,
    tee:  { x: 160, y: 505 },
    cup:  { x: 160, y: 175 },
    segments: [
      { x: 160, y: 330, w: 46, h: 380 },   // y:140-520
    ],
    green:   { cx: 160, cy: 175, r: 22 },
    bunkers: [],
    water: [
      { x: 0,   y: 100, w: 115, h: 440 },
      { x: 205, y: 100, w: 115, h: 440 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── CROSSWIND ALLEY ── 56-wide lane, E7 wind drifts a full drive ~60 units.
  {
    name: 'Crosswind Alley',
    par: 3,
    tee:  { x: 160, y: 505 },
    cup:  { x: 160, y: 140 },
    segments: [
      { x: 160, y: 320, w: 56, h: 420 },   // y:110-530
    ],
    green:   { cx: 160, cy: 140, r: 24 },
    bunkers: [
      { cx: 150, cy: 240, r: 13 },
      { cx: 171, cy: 300, r: 13 },
    ],
    water: [
      { x: 0,   y: 90, w: 100, h: 460 },
      { x: 220, y: 90, w: 100, h: 460 },
    ],
    trees: [],
    wind: { dx: 0.042, dy: 0, label: 'E 7' },
  },

  // ── PINHOLE ── tiny 52×52 island green, one precise 269-unit carry in a
  // heavy crosswind, then putt out of the sand-ringed pin.
  {
    name: 'Pinhole',
    par: 3,
    tee: { x: 160, y: 505 },
    cup: { x: 60,  y: 255 },
    segments: [
      { x: 160, y: 505, w: 90,  h: 80  },  // tee island
      { x: 60,  y: 255, w: 52,  h: 52  },  // cup island — tiny target (269 units away)
    ],
    green:   { cx: 60, cy: 255, r: 20 },
    bunkers: [
      { cx: 60,  cy: 255, r: 15 },  // bunker covers most of the landing area
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.038, dy: 0, label: 'E 6' },
  },

  // ── LEAP OF FAITH ── one 275-unit carry (94% of max driver) over open water.
  {
    name: 'Leap of Faith',
    par: 3,
    tee: { x: 160, y: 505 },
    cup: { x: 160, y: 225 },
    segments: [
      { x: 160, y: 505, w: 90, h: 76 },   // tee island
      { x: 160, y: 230, w: 74, h: 66 },   // cup island — 275-unit carry
    ],
    green:   { cx: 160, cy: 225, r: 23 },
    bunkers: [
      { cx: 160, cy: 257, r: 11 },  // front lip — sandy putts if you land short
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: -0.018, dy: 0, label: 'W 3' },
  },

  // ── SIDEWINDER ── dogleg right; direct diagonal to the cup is a 275-unit
  // carry that must land on a 62-tall arm. Laying up costs a stroke.
  {
    name: 'Sidewinder',
    par: 3,
    tee: { x: 90,  y: 455 },
    cup: { x: 225, y: 215 },
    segments: [
      { x: 90,  y: 355, w: 64,  h: 240 },  // shaft  y:235-475
      { x: 165, y: 215, w: 190, h: 62  },  // arm    x:70-260
    ],
    green:   { cx: 225, cy: 215, r: 23 },
    bunkers: [
      { cx: 192, cy: 218, r: 12 },  // guards the direct line into the green
    ],
    water: [
      { x: 155, y: 290, w: 165, h: 250 },  // inside corner — blocks lazy cuts
    ],
    trees: [
      { cx: 160, cy: 330, r: 42 },
      { cx:  20, cy: 180, r: 36 }, { cx: 295, cy: 420, r: 40 },
    ],
    wind: { dx: 0, dy: -0.012, label: 'S 2' },
  },

  // ── BUNKER HILL ── sand everywhere; weave the one clean line or pay.
  {
    name: 'Bunker Hill',
    par: 3,
    tee: { x: 160, y: 495 },
    cup: { x: 160, y: 165 },
    segments: [
      { x: 160, y: 330, w: 92, h: 370 },   // y:145-515
    ],
    green:   { cx: 160, cy: 165, r: 26 },
    bunkers: [
      { cx: 135, cy: 420, r: 20 }, { cx: 190, cy: 395, r: 18 },
      { cx: 128, cy: 330, r: 19 }, { cx: 185, cy: 300, r: 20 },
      { cx: 140, cy: 250, r: 18 }, { cx: 185, cy: 215, r: 17 },
      { cx: 137, cy: 187, r: 14 }, { cx: 184, cy: 180, r: 13 },
    ],
    water: [],
    trees: [
      { cx:  70, cy: 250, r: 44 }, { cx:  72, cy: 420, r: 44 },
      { cx: 250, cy: 250, r: 44 }, { cx: 248, cy: 420, r: 44 },
    ],
    wind: { dx: 0, dy: 0.012, label: 'N 2' },
  },

  // ── THE NEEDLE ── 300-unit carry (98.5% of max power) to a 66×62 island.
  // A gentle tailwind is the only mercy on this hole.
  {
    name: 'The Needle',
    par: 3,
    tee: { x: 160, y: 515 },
    cup: { x: 160, y: 210 },
    segments: [
      { x: 160, y: 515, w: 90, h: 74 },   // tee island
      { x: 160, y: 215, w: 66, h: 62 },   // cup island — 300-unit carry
    ],
    green:   { cx: 160, cy: 210, r: 21 },
    bunkers: [],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0, dy: -0.008, label: 'S 1' },
  },

  // ═══════════════════════════ PAR 4 (8 holes) ═══════════════════════════════

  // ── SKY WALK ── two tiny islands with fierce crosswind; tee→cup is 403.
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

  // ── TWIN LEAP ── two 184-unit hops in a straight line; tee→cup is 369,
  // so skipping the middle island is impossible.
  {
    name: 'Twin Leap',
    par: 4,
    tee: { x: 160, y: 510 },
    cup: { x: 80,  y: 145 },
    segments: [
      { x: 160, y: 510, w: 90, h: 78 },   // tee island
      { x: 120, y: 330, w: 72, h: 66 },   // island 1  (184 from tee)
      { x: 80,  y: 150, w: 70, h: 64 },   // cup island (184 from island 1)
    ],
    green:   { cx: 80, cy: 145, r: 24 },
    bunkers: [
      { cx: 120, cy: 330, r: 13 },
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.024, dy: 0, label: 'E 4' },
  },

  // ── THE GAUNTLET ── three sealed bunker walls with one gap each, sides
  // alternating. Thread two placement shots or plug in the sand.
  {
    name: 'The Gauntlet',
    par: 4,
    tee: { x: 160, y: 515 },
    cup: { x: 160, y: 130 },
    segments: [
      { x: 160, y: 320, w: 84, h: 440 },   // y:100-540
    ],
    green:   { cx: 160, cy: 130, r: 28 },
    bunkers: [
      { cx: 131, cy: 425, r: 15 }, { cx: 172, cy: 427, r: 15 },  // gap right
      { cx: 150, cy: 335, r: 15 }, { cx: 190, cy: 333, r: 15 },  // gap left
      { cx: 131, cy: 245, r: 15 }, { cx: 170, cy: 247, r: 15 },  // gap right
      // Sealed belt across the full corridor width — a max drive lands at
      // y≥210 and any roll north dies here. No hole-in-one by rolling up.
      { cx: 133, cy: 186, r: 15 }, { cx: 160, cy: 184, r: 15 }, { cx: 187, cy: 186, r: 15 },
    ],
    water: [],
    trees: [
      { cx:  75, cy: 200, r: 42 }, { cx:  74, cy: 380, r: 44 },
      { cx: 245, cy: 200, r: 42 }, { cx: 246, cy: 380, r: 44 },
    ],
    wind: { dx: -0.018, dy: 0, label: 'W 3' },
  },

  // ── SNAKE TURN ── Z-corridor; two precise shots to reach the green.
  // Direct tee→cup is 378 — unreachable.
  {
    name: 'Snake Turn',
    par: 4,
    tee: { x: 85,  y: 520 },
    cup: { x: 240, y: 175 },
    segments: [
      { x: 85,  y: 455, w: 70,  h: 170 },  // y:370-540
      { x: 160, y: 370, w: 220, h: 64  },  // x:50-270
      { x: 240, y: 240, w: 66,  h: 196 },  // y:142-338
    ],
    green:   { cx: 240, cy: 175, r: 24 },
    bunkers: [
      { cx: 230, cy: 372, r: 14 },  // corner brake
      { cx: 242, cy: 212, r: 12 },  // green guard
    ],
    water: [
      { x: 150, y: 420, w: 170, h: 160 },  // inside elbow
    ],
    trees: [
      { cx: 150, cy: 290, r: 36 },
      { cx:  30, cy: 250, r: 38 },
    ],
    wind: { dx: 0, dy: 0.012, label: 'N 2' },
  },

  // ── BROKEN BRIDGE ── hop 175 up, then 181 diagonally right. Tee→cup 353.
  {
    name: 'Broken Bridge',
    par: 4,
    tee: { x: 160, y: 515 },
    cup: { x: 235, y: 170 },
    segments: [
      { x: 160, y: 515, w: 90, h: 78 },   // tee island
      { x: 160, y: 340, w: 76, h: 70 },   // mid island (175 from tee)
      { x: 235, y: 175, w: 64, h: 60 },   // cup island (181 from mid)
    ],
    green:   { cx: 235, cy: 170, r: 22 },
    bunkers: [],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.02, dy: -0.012, label: 'SW 4' },
  },

  // ── WIDOWMAKER ── easy first hop, then a brutal 264-unit second carry to a
  // 56×52 island. Par 4 for experts; 5s and 6s for everyone else.
  {
    name: 'Widowmaker',
    par: 4,
    tee: { x: 160, y: 510 },
    cup: { x: 90,  y: 115 },
    segments: [
      { x: 160, y: 510, w: 90, h: 78 },   // tee island
      { x: 200, y: 360, w: 80, h: 72 },   // island 1  (155 from tee)
      { x: 90,  y: 120, w: 56, h: 52 },   // cup island (264 from island 1!)
    ],
    green:   { cx: 90, cy: 115, r: 19 },
    bunkers: [],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: -0.006, dy: 0, label: 'W 1' },
  },

  // ── CAUSEWAY ── a 44-wide bridge in an E5 crosswind. Land the drive on the
  // bridge, get braked by the exit bunker, chip on.
  {
    name: 'Causeway',
    par: 4,
    tee: { x: 160, y: 505 },
    cup: { x: 160, y: 118 },
    segments: [
      { x: 160, y: 505, w: 140, h: 90  },  // tee land   y:460-550
      { x: 160, y: 328, w: 44,  h: 274 },  // the bridge y:191-465
      { x: 160, y: 140, w: 120, h: 110 },  // green land y:85-195
    ],
    green:   { cx: 160, cy: 118, r: 24 },
    bunkers: [
      // Sealed brake across the full bridge width — a max drive lands at
      // y≥200 (in or before the sand) so the ball can never roll to the cup.
      { cx: 149, cy: 205, r: 13 }, { cx: 171, cy: 205, r: 13 },
      { cx: 138, cy: 152, r: 11 }, { cx: 183, cy: 150, r: 11 },
    ],
    water: [
      { x: 0,   y: 150, w: 88, h: 330 },
      { x: 232, y: 150, w: 88, h: 330 },
    ],
    trees: [],
    wind: { dx: 0.03, dy: 0, label: 'E 5' },
  },

  // ── PLATEAU ── the green island is wide but only 50 deep, into a headwind.
  // Depth control decides everything. Reaching it from the tee needs a 317+
  // carry into a headwind — beyond max power. Two shots, no exceptions.
  {
    name: 'Plateau',
    par: 4,
    tee: { x: 160, y: 520 },
    cup: { x: 160, y: 172 },
    segments: [
      { x: 160, y: 520, w: 90,  h: 72 },  // tee island
      { x: 160, y: 380, w: 70,  h: 62 },  // mid island (140 from tee)
      { x: 160, y: 178, w: 110, h: 50 },  // the plateau — 50 deep! (202 from mid)
    ],
    green:   { cx: 160, cy: 172, r: 20 },
    bunkers: [],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0, dy: 0.018, label: 'N 3' },
  },

  // ═══════════════════════════ PAR 5 (7 holes) ═══════════════════════════════

  // ── TRIPLE ISLAND ── three platforms, hop each one in order.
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
      { cx: 74,  cy: 313, r: 14 },
      { cx: 248, cy: 163, r: 14 },
      { cx: 280, cy: 46,  r: 16 },
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.025, dy: 0, label: 'E 5' },
  },

  // ── THREE SISTERS ── three ~175-unit hops in a near-straight diagonal.
  // Every two-hop skip is 335+ — truly unskippable.
  {
    name: 'Three Sisters',
    par: 5,
    tee: { x: 60,  y: 532 },
    cup: { x: 235, y: 42 },
    segments: [
      { x: 60,  y: 532, w: 90, h: 72 },   // tee island
      { x: 115, y: 362, w: 72, h: 64 },   // sister 1 (179 from tee)
      { x: 175, y: 196, w: 72, h: 64 },   // sister 2 (176 from sister 1)
      { x: 235, y: 46,  w: 74, h: 66 },   // cup island (162 from sister 2)
    ],
    green:   { cx: 235, cy: 42, r: 22 },
    bunkers: [],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: -0.024, dy: 0, label: 'W 4' },
  },

  // ── LONG MARCH ── a 710-unit S-corridor. Three big accurate shots to get
  // home; the center tree cluster punishes failed diagonal shortcuts.
  {
    name: 'Long March',
    par: 5,
    tee: { x: 75, y: 540 },
    cup: { x: 75, y: 130 },
    segments: [
      { x: 75,  y: 470, w: 64,  h: 200 },  // y:370-570
      { x: 160, y: 370, w: 234, h: 58  },  // x:43-277
      { x: 245, y: 250, w: 64,  h: 186 },  // y:157-343 — overlaps both cross-corridors
      { x: 160, y: 130, w: 234, h: 58  },  // x:43-277
    ],
    green:   { cx: 75, cy: 130, r: 22 },
    bunkers: [
      { cx: 75,  cy: 395, r: 15 },
      { cx: 238, cy: 362, r: 15 },
      { cx: 242, cy: 172, r: 14 },
      { cx: 120, cy: 132, r: 13 },
    ],
    water: [],
    trees: [
      { cx: 160, cy: 250, r: 46 },   // center cluster — blocks diagonal landings
      { cx:  20, cy: 260, r: 34 }, { cx: 300, cy: 480, r: 38 },
    ],
    wind: { dx: 0, dy: 0.024, label: 'N 4' },
  },

  // ── SERPENT'S TONGUE ── drive up the body, thread the 60-wide neck in a
  // crosswind, then a 157-unit hop to the island green.
  {
    name: "Serpent's Tongue",
    par: 5,
    tee: { x: 105, y: 510 },
    cup: { x: 230, y: 85 },
    segments: [
      { x: 105, y: 430, w: 170, h: 220 },  // body  x:20-190, y:320-540
      { x: 105, y: 255, w: 60,  h: 140 },  // neck  y:185-325
      { x: 230, y: 90,  w: 70,  h: 64  },  // cup island (157 hop from neck top)
    ],
    green:   { cx: 230, cy: 85, r: 23 },
    bunkers: [
      { cx: 105, cy: 320, r: 15 },  // neck entry
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.024, dy: 0, label: 'E 4' },
  },

  // ── TRIDENT ── pick your prong: left or right island, then re-converge.
  // Tee→mid is 310 and prong→cup is 307 — both skips are blocked.
  {
    name: 'Trident',
    par: 5,
    tee: { x: 160, y: 525 },
    cup: { x: 160, y: 64 },
    segments: [
      { x: 160, y: 525, w: 90, h: 74 },   // tee island
      { x: 75,  y: 365, w: 64, h: 58 },   // left prong  (181 from tee)
      { x: 245, y: 365, w: 64, h: 58 },   // right prong (181 from tee)
      { x: 160, y: 215, w: 70, h: 62 },   // mid island  (172 from either prong)
      { x: 160, y: 68,  w: 66, h: 60 },   // cup island  (147 from mid)
    ],
    green:   { cx: 160, cy: 64, r: 21 },
    bunkers: [],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.03, dy: 0, label: 'E 5' },
  },

  // ── STEPPING STONES ── three 60-wide stones straight upwind of a heavy
  // crosswind. Two-hop skips are 316+ — blocked. Simple to read, hard to do.
  {
    name: 'Stepping Stones',
    par: 5,
    tee: { x: 160, y: 538 },
    cup: { x: 160, y: 58 },
    segments: [
      { x: 160, y: 538, w: 90, h: 72 },   // tee island
      { x: 160, y: 378, w: 60, h: 54 },   // stone 1 (160)
      { x: 160, y: 218, w: 60, h: 54 },   // stone 2 (160)
      { x: 160, y: 62,  w: 64, h: 58 },   // cup island (156)
    ],
    green:   { cx: 160, cy: 58, r: 20 },
    bunkers: [],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.036, dy: 0, label: 'E 6' },
  },

  // ── THE HOOK ── long shaft up the right, hook left along the top, then a
  // 136-unit hop to a hidden island green in the corner.
  {
    name: 'The Hook',
    par: 5,
    tee: { x: 220, y: 510 },
    cup: { x: 60,  y: 55 },
    segments: [
      { x: 220, y: 380, w: 70,  h: 320 },  // shaft y:220-540
      { x: 160, y: 190, w: 190, h: 60  },  // arm   x:65-255
      { x: 60,  y: 60,  w: 64,  h: 58  },  // cup island (136 hop from arm end)
    ],
    green:   { cx: 60, cy: 55, r: 21 },
    bunkers: [
      { cx: 218, cy: 250, r: 14 },
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0, dy: 0.018, label: 'N 3' },
  },
];
