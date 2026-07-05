/**
 * Course definitions for Daily Golf — FULL REDESIGN (par 3-12 only).
 * Logical coordinate space: 320 × 580 (width × height), origin top-left.
 *
 * Segment format: { x: centerX, y: centerY, w: width, h: height }
 * Bunker  format: { cx, cy, r }
 * Water   format: { x: left, y: top, w, h }
 * Green   format: { cx, cy, r }  — circle (smooth rolling, distinct visual)
 * Trees   format: [{ cx, cy, r }] — circular penalty / OB zones (landing only)
 * Wind    format: { dx, dy, label }
 *
 * ── PHYSICS THE DESIGNS ARE BUILT ON ─────────────────────────────────────────
 * Max driver carry ≈ 305 units (P6.5, 30° loft, g=0.12). Iron ≈ 208. The putter
 * has no loft, so it can NEVER cross water — every island hop needs a lofted club.
 * A shot landing off every segment = OB: +1 stroke, replay from previous spot.
 * Walls contain a rolling ball, so an island's size IS the landing window.
 *
 * ── PAR CALIBRATION ──────────────────────────────────────────────────────────
 * Par N: an expert reaches putting range (<80 from cup) on shot N-2, then holes
 * out in two putts. Island chains: par = mandatory hops + 2. Hop gaps are
 * 100-200 units; two-hop skips are ≥ 300 (blocked) or land on tiny wind-blown
 * islands (heroic gamble — that's how under-par rounds are earned).
 */

export const HOLES = [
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
      { x: 245, y: 250, w: 64,  h: 180 },  // y:160-340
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

  // ═══════════════════════════ PAR 6 (5 holes) ═══════════════════════════════

  // ── THE STAIRCASE ── four-island diagonal staircase into a NW wind.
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

  // ── MINEFIELD ── a 645-unit boustrophedon with sand at every landing zone.
  // Four placement shots thread the mines; bombers plug and pay.
  {
    name: 'Minefield',
    par: 6,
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
    par: 6,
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
    par: 6,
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
    par: 6,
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

  // ═══════════════════════════ PAR 7 (4 holes) ═══════════════════════════════

  // ── PILGRIMAGE ── five stations: three collinear 153-unit climbs (skips are
  // 313+, blocked), then two hops east along the summit.
  {
    name: 'Pilgrimage',
    par: 7,
    tee: { x: 60,  y: 542 },
    cup: { x: 290, y: 115 },
    segments: [
      { x: 60,  y: 542, w: 88, h: 72 },   // tee island
      { x: 80,  y: 390, w: 64, h: 58 },   // station 1 (153)
      { x: 100, y: 238, w: 64, h: 58 },   // station 2 (153)
      { x: 120, y: 86,  w: 64, h: 58 },   // station 3 (153)
      { x: 200, y: 55,  w: 60, h: 54 },   // station 4 (86)
      { x: 290, y: 118, w: 56, h: 50 },   // cup island (110)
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
    par: 7,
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
    par: 7,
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
    par: 7,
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

  // ═══════════════════════════ PAR 8 (3 holes) ═══════════════════════════════

  // ── THE SERPENTINE ── six mandatory hops in a tight zigzag.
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

  // ── ARCHIPELAGO RUN ── six slalom hops along the full diagonal. The cup is
  // 543 units from the tee — no shot in the game gets anywhere near it.
  {
    name: 'Archipelago Run',
    par: 8,
    tee: { x: 60,  y: 542 },
    cup: { x: 280, y: 45 },
    segments: [
      { x: 60,  y: 542, w: 88, h: 72 },   // tee island
      { x: 140, y: 470, w: 54, h: 48 },   // isle 1 (108)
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
    par: 8,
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

  // ═══════════════════════════ PAR 9 (2 holes) ═══════════════════════════════

  // ── NINE LIVES ── seven zigzag hops from bottom-right to top-left. The cup
  // sits 538 units from the tee, far beyond any single shot.
  {
    name: 'Nine Lives',
    par: 9,
    tee: { x: 260, y: 545 },
    cup: { x: 60,  y: 45 },
    segments: [
      { x: 260, y: 545, w: 86, h: 64 },   // tee island
      { x: 175, y: 475, w: 54, h: 48 },   // life 1 (110)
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
    par: 9,
    tee: { x: 160, y: 548 },
    cup: { x: 285, y: 55 },
    segments: [
      { x: 160, y: 548, w: 86, h: 64 },   // tee island
      { x: 60,  y: 458, w: 52, h: 46 },   // hop 1 (135)
      { x: 66,  y: 348, w: 52, h: 46 },   // hop 2 (110)
      { x: 58,  y: 238, w: 52, h: 46 },   // hop 3 (110)
      { x: 66,  y: 128, w: 52, h: 46 },   // hop 4 (110)
      { x: 140, y: 58,  w: 52, h: 46 },   // hop 5 (102)
      { x: 215, y: 90,  w: 52, h: 46 },   // hop 6 (82)
      { x: 285, y: 58,  w: 54, h: 48 },   // cup island (77)
    ],
    green:   { cx: 285, cy: 55, r: 17 },
    bunkers: [],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.054, dy: 0, label: 'E 9' },
  },

  // ═══════════════════════════ PAR 10 ═════════════════════════════════════════

  // ── THE ODYSSEY ── eight slalom legs weaving up the full diagonal in an E8
  // wind. The cup waits 551 units from the tee — over half the map away.
  {
    name: 'The Odyssey',
    par: 10,
    tee: { x: 50,  y: 548 },
    cup: { x: 285, y: 50 },
    segments: [
      { x: 50,  y: 548, w: 84, h: 64 },   // tee island
      { x: 122, y: 506, w: 52, h: 46 },   // leg 1 (83)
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

  // ═══════════════════════════ PAR 11 ═════════════════════════════════════════

  // ── POSEIDON'S TRIAL ── nine crossings zigzagging bottom-right to top-left
  // against an E9 tempest. The cup is 553 units out — no wager exists.
  {
    name: "Poseidon's Trial",
    par: 11,
    tee: { x: 270, y: 548 },
    cup: { x: 40,  y: 45 },
    segments: [
      { x: 270, y: 548, w: 84, h: 64 },   // tee island (bottom right)
      { x: 200, y: 505, w: 50, h: 44 },   // trial 1 (82)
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

  // ═══════════════════════════ PAR 12 ═════════════════════════════════════════

  // ── MOUNT OLYMPUS ── the summit climb: ten stations on 46-wide ledges in an
  // E10 hurricane, zigzagging 564 units corner to corner. Par is a badge of
  // honor. Under par is legend.
  {
    name: 'Mount Olympus',
    par: 12,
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
      { x: 215, y: 45,  w: 46, h: 42 },   // station 9 (101)
      { x: 283, y: 45,  w: 54, h: 48 },   // cup island — the far summit (68)
    ],
    green:   { cx: 285, cy: 42, r: 16 },
    bunkers: [],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.06, dy: 0, label: 'E 10' },
  },
];
