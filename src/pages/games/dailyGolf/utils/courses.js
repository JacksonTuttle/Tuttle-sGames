/**
 * Course definitions for Daily Golf — FULL REDESIGN (par 3-5 only).
 * Logical coordinate space: 320 × 580 (width × height), origin top-left.
 *
 * Segment format: { x: centerX, y: centerY, w: width, h: height, elev? }
 *                  elev raises the platform visually (game units, ~8-30)
 * Bunker  format: { cx, cy, r }
 * Water   format: { x: left, y: top, w, h }
 * Green   format: { cx, cy, r }  — circle (smooth rolling, distinct visual)
 * Trees   format: [{ cx, cy, r }] — circular penalty / OB zones (landing only)
 * Wind    format: { dx, dy, label }
 *
 * SPECIAL PADS (act on the rolling ball only — flying shots pass over):
 * Teleporters: [{ from: {x, y, r}, to: {x, y} }] — one-way warp, keeps velocity
 * Boosts:      [{ x, y, r, dx, dy }] — conveyor push per frame while on pad
 * Bouncers:    [{ x, y, r, power }] — launches a moving ball into the air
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
 *
 * MARATHON PAR 5s: holes with 4+ mandatory hops are capped at par 5 by design.
 * Finishing them at par takes flawless play — that's the point.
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


  // ═══════════════ GENERATED BATCH 2 — 60 more holes ═════════════════════════

  // ── SHORT FUSE ── 295-unit carry to a 68-wide island green
  {
    name: "Short Fuse",
    par: 3,
    tee: { x: 124, y: 510 },
    cup: { x: 119, y: 212 },
    segments: [
      { x: 124, y: 510, w: 90, h: 76 },
      { x: 119, y: 215, w: 68, h: 64 },
    ],
    green: { cx: 119, cy: 212, r: 24 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.036, dy: 0, label: "W 6" },
  },

  // ── KNIFE EDGE ── 266-unit carry to a 68-wide island green
  {
    name: "Knife Edge",
    par: 3,
    tee: { x: 112, y: 510 },
    cup: { x: 100, y: 241 },
    segments: [
      { x: 112, y: 510, w: 90, h: 76 },
      { x: 100, y: 244, w: 68, h: 64 },
    ],
    green: { cx: 100, cy: 241, r: 24 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0.026, dy: 0, label: "E 4" },
  },

  // ── WIND TUNNEL ── 282-unit carry to a 60-wide island green
  {
    name: "Wind Tunnel",
    par: 3,
    tee: { x: 108, y: 510 },
    cup: { x: 65, y: 228 },
    segments: [
      { x: 108, y: 510, w: 90, h: 76 },
      { x: 65, y: 231, w: 60, h: 56 },
    ],
    green: { cx: 65, cy: 228, r: 22 },
    bunkers: [
      { cx: 65, cy: 255, r: 11 },
    ],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0.03, dy: 0, label: "E 5" },
  },

  // ── POSTAGE STAMP ── 263-unit carry to a 63-wide island green
  {
    name: "Postage Stamp",
    par: 3,
    tee: { x: 171, y: 510 },
    cup: { x: 213, y: 247 },
    segments: [
      { x: 171, y: 510, w: 90, h: 76 },
      { x: 213, y: 250, w: 63, h: 59 },
    ],
    green: { cx: 213, cy: 247, r: 23 },
    bunkers: [
      { cx: 213, cy: 276, r: 11 },
    ],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0.023, dy: 0, label: "E 4" },
  },

  // ── DEVILS THUMB ── 292-unit carry to a 59-wide island green
  {
    name: "Devils Thumb",
    par: 3,
    tee: { x: 134, y: 510 },
    cup: { x: 75, y: 221 },
    segments: [
      { x: 134, y: 510, w: 90, h: 76 },
      { x: 75, y: 224, w: 59, h: 55 },
    ],
    green: { cx: 75, cy: 221, r: 21 },
    bunkers: [
      { cx: 75, cy: 248, r: 11 },
    ],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0.031, dy: 0, label: "E 5" },
  },

  // ── SAND ALLEY ── 296-unit carry to a 62-wide island green
  {
    name: "Sand Alley",
    par: 3,
    tee: { x: 146, y: 510 },
    cup: { x: 109, y: 213 },
    segments: [
      { x: 146, y: 510, w: 90, h: 76 },
      { x: 109, y: 216, w: 62, h: 58 },
    ],
    green: { cx: 109, cy: 213, r: 22 },
    bunkers: [
      { cx: 109, cy: 241, r: 11 },
    ],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0.029, dy: 0, label: "E 5" },
  },

  // ── CLIFFHANGER ── 268-unit carry to a 60-wide island green
  {
    name: "Cliffhanger",
    par: 3,
    tee: { x: 164, y: 510 },
    cup: { x: 161, y: 239 },
    segments: [
      { x: 164, y: 510, w: 90, h: 76 },
      { x: 161, y: 242, w: 60, h: 56 },
    ],
    green: { cx: 161, cy: 239, r: 22 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0.032, dy: 0, label: "E 5" },
  },

  // ── WHISPER ── 282-unit carry to a 61-wide island green
  {
    name: "Whisper",
    par: 3,
    tee: { x: 109, y: 510 },
    cup: { x: 168, y: 231 },
    segments: [
      { x: 109, y: 510, w: 90, h: 76 },
      { x: 168, y: 234, w: 61, h: 57 },
    ],
    green: { cx: 168, cy: 231, r: 22 },
    bunkers: [
      { cx: 168, cy: 259, r: 11 },
    ],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.029, dy: 0, label: "W 5" },
  },

  // ── DEADEYE ── 269-unit carry to a 60-wide island green
  {
    name: "Deadeye",
    par: 3,
    tee: { x: 157, y: 510 },
    cup: { x: 150, y: 238 },
    segments: [
      { x: 157, y: 510, w: 90, h: 76 },
      { x: 150, y: 241, w: 60, h: 56 },
    ],
    green: { cx: 150, cy: 238, r: 22 },
    bunkers: [
      { cx: 150, cy: 265, r: 11 },
    ],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.018, dy: 0, label: "W 3" },
  },

  // ── THE ANVIL ── 280-unit carry to a 69-wide island green
  {
    name: "The Anvil",
    par: 3,
    tee: { x: 144, y: 510 },
    cup: { x: 116, y: 228 },
    segments: [
      { x: 144, y: 510, w: 90, h: 76 },
      { x: 116, y: 231, w: 69, h: 65 },
    ],
    green: { cx: 116, cy: 228, r: 24 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.038, dy: 0, label: "W 6" },
  },

  // ── CYCLONE ── 49-wide lane, 341 units long
  {
    name: "Cyclone",
    par: 3,
    tee: { x: 160, y: 505 },
    cup: { x: 160, y: 164 },
    segments: [
      { x: 160, y: 335, w: 49, h: 405 },
    ],
    green: { cx: 160, cy: 164, r: 29 },
    bunkers: [
      { cx: 141, cy: 386, r: 13 },
      { cx: 179, cy: 317, r: 13 },
      { cx: 141, cy: 249, r: 13 },
    ],
    water: [
      { x: 0, y: 124, w: 123, h: 441 },
      { x: 197, y: 124, w: 123, h: 441 },
    ],
    trees: [],
    wind: { dx: -0.036, dy: 0, label: "W 6" },
  },

  // ── HALF MOON ── 50-wide lane, 366 units long
  {
    name: "Half Moon",
    par: 3,
    tee: { x: 160, y: 505 },
    cup: { x: 160, y: 139 },
    segments: [
      { x: 160, y: 322, w: 50, h: 430 },
    ],
    green: { cx: 160, cy: 139, r: 29 },
    bunkers: [
      { cx: 141, cy: 377, r: 13 },
      { cx: 179, cy: 304, r: 13 },
      { cx: 141, cy: 231, r: 13 },
    ],
    water: [
      { x: 0, y: 99, w: 123, h: 466 },
      { x: 197, y: 99, w: 123, h: 466 },
    ],
    trees: [],
    wind: { dx: 0.017, dy: 0, label: "E 3" },
  },

  // ── THE DART ── 64-wide lane, 346 units long
  {
    name: "The Dart",
    par: 3,
    tee: { x: 160, y: 505 },
    cup: { x: 160, y: 159 },
    segments: [
      { x: 160, y: 332, w: 64, h: 410 },
    ],
    green: { cx: 160, cy: 159, r: 30 },
    bunkers: [
      { cx: 134, cy: 384, r: 13 },
      { cx: 186, cy: 315, r: 12 },
      { cx: 134, cy: 246, r: 12 },
    ],
    water: [
      { x: 0, y: 119, w: 116, h: 446 },
      { x: 204, y: 119, w: 116, h: 446 },
    ],
    trees: [],
    wind: { dx: -0.033, dy: 0, label: "W 6" },
  },

  // ── STRAIGHTAWAY ── 56-wide lane, 348 units long
  {
    name: "Straightaway",
    par: 3,
    tee: { x: 160, y: 505 },
    cup: { x: 160, y: 157 },
    segments: [
      { x: 160, y: 331, w: 56, h: 412 },
    ],
    green: { cx: 160, cy: 157, r: 30 },
    bunkers: [
      { cx: 138, cy: 383, r: 13 },
      { cx: 182, cy: 314, r: 14 },
      { cx: 138, cy: 244, r: 13 },
    ],
    water: [
      { x: 0, y: 117, w: 120, h: 448 },
      { x: 200, y: 117, w: 120, h: 448 },
    ],
    trees: [],
    wind: { dx: 0.029, dy: 0, label: "E 5" },
  },

  // ── GUSTBREAKER ── 49-wide lane, 350 units long
  {
    name: "Gustbreaker",
    par: 3,
    tee: { x: 160, y: 505 },
    cup: { x: 160, y: 155 },
    segments: [
      { x: 160, y: 330, w: 49, h: 414 },
    ],
    green: { cx: 160, cy: 155, r: 29 },
    bunkers: [
      { cx: 141, cy: 383, r: 12 },
      { cx: 179, cy: 313, r: 13 },
      { cx: 141, cy: 243, r: 13 },
    ],
    water: [
      { x: 0, y: 115, w: 123, h: 450 },
      { x: 197, y: 115, w: 123, h: 450 },
    ],
    trees: [],
    wind: { dx: 0.02, dy: 0, label: "E 3" },
  },

  // ── THE KEYHOLE ── 53-wide lane, 367 units long
  {
    name: "The Keyhole",
    par: 3,
    tee: { x: 160, y: 505 },
    cup: { x: 160, y: 138 },
    segments: [
      { x: 160, y: 322, w: 53, h: 431 },
    ],
    green: { cx: 160, cy: 138, r: 30 },
    bunkers: [
      { cx: 139, cy: 377, r: 14 },
      { cx: 181, cy: 303, r: 12 },
      { cx: 139, cy: 230, r: 13 },
    ],
    water: [
      { x: 0, y: 98, w: 121, h: 467 },
      { x: 199, y: 98, w: 121, h: 467 },
    ],
    trees: [],
    wind: { dx: 0.02, dy: 0, label: "E 3" },
  },

  // ── LAST BREATH ── 62-wide lane, 359 units long
  {
    name: "Last Breath",
    par: 3,
    tee: { x: 160, y: 505 },
    cup: { x: 160, y: 146 },
    segments: [
      { x: 160, y: 326, w: 62, h: 423 },
    ],
    green: { cx: 160, cy: 146, r: 30 },
    bunkers: [
      { cx: 135, cy: 379, r: 12 },
      { cx: 185, cy: 308, r: 12 },
      { cx: 135, cy: 236, r: 13 },
    ],
    water: [
      { x: 0, y: 106, w: 117, h: 459 },
      { x: 203, y: 106, w: 117, h: 459 },
    ],
    trees: [],
    wind: { dx: -0.018, dy: 0, label: "W 3" },
  },

  // ── PUDDLE JUMPER ── 58-wide lane, 349 units long
  {
    name: "Puddle Jumper",
    par: 3,
    tee: { x: 160, y: 505 },
    cup: { x: 160, y: 156 },
    segments: [
      { x: 160, y: 331, w: 58, h: 413 },
    ],
    green: { cx: 160, cy: 156, r: 30 },
    bunkers: [
      { cx: 137, cy: 383, r: 12 },
      { cx: 183, cy: 313, r: 14 },
      { cx: 137, cy: 243, r: 12 },
    ],
    water: [
      { x: 0, y: 116, w: 119, h: 449 },
      { x: 201, y: 116, w: 119, h: 449 },
    ],
    trees: [],
    wind: { dx: 0.017, dy: 0, label: "E 3" },
  },

  // ── THE CHASM ── 60-wide lane, 365 units long
  {
    name: "The Chasm",
    par: 3,
    tee: { x: 160, y: 505 },
    cup: { x: 160, y: 140 },
    segments: [
      { x: 160, y: 323, w: 60, h: 429 },
    ],
    green: { cx: 160, cy: 140, r: 30 },
    bunkers: [
      { cx: 136, cy: 377, r: 13 },
      { cx: 184, cy: 304, r: 13 },
      { cx: 136, cy: 231, r: 13 },
    ],
    water: [
      { x: 0, y: 100, w: 118, h: 465 },
      { x: 202, y: 100, w: 118, h: 465 },
    ],
    trees: [],
    wind: { dx: -0.026, dy: 0, label: "W 4" },
  },

  // ── KNUCKLEBALL ── 55-wide lane, 337 units long
  {
    name: "Knuckleball",
    par: 3,
    tee: { x: 160, y: 505 },
    cup: { x: 160, y: 168 },
    segments: [
      { x: 160, y: 337, w: 55, h: 401 },
    ],
    green: { cx: 160, cy: 168, r: 30 },
    bunkers: [
      { cx: 138, cy: 387, r: 12 },
      { cx: 182, cy: 320, r: 12 },
      { cx: 138, cy: 252, r: 14 },
    ],
    water: [
      { x: 0, y: 128, w: 120, h: 437 },
      { x: 200, y: 128, w: 120, h: 437 },
    ],
    trees: [],
    wind: { dx: -0.029, dy: 0, label: "W 5" },
  },

  // ── DOUBLE TROUBLE ── hops 198 + 179, tee→cup 371
  {
    name: "Double Trouble",
    par: 4,
    tee: { x: 172, y: 510 },
    cup: { x: 231, y: 141 },
    segments: [
      { x: 172, y: 510, w: 90, h: 76 },
      { x: 237, y: 323, w: 69, h: 63 },
      { x: 231, y: 144, w: 61, h: 55 },
    ],
    green: { cx: 231, cy: 141, r: 22 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.028, dy: 0, label: "W 5" },
  },

  // ── THE WISHBONE ── hops 171 + 190, tee→cup 355
  {
    name: "The Wishbone",
    par: 4,
    tee: { x: 126, y: 512 },
    cup: { x: 68, y: 159 },
    segments: [
      { x: 126, y: 512, w: 90, h: 76 },
      { x: 131, y: 341, w: 70, h: 64 },
      { x: 68, y: 162, w: 68, h: 62 },
    ],
    green: { cx: 68, cy: 159, r: 24 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0.035, dy: 0, label: "E 6" },
  },

  // ── CROSS FIRE ── hops 173 + 190, tee→cup 363
  {
    name: "Cross Fire",
    par: 4,
    tee: { x: 152, y: 508 },
    cup: { x: 214, y: 147 },
    segments: [
      { x: 152, y: 508, w: 90, h: 76 },
      { x: 174, y: 336, w: 68, h: 62 },
      { x: 214, y: 150, w: 64, h: 58 },
    ],
    green: { cx: 214, cy: 147, r: 23 },
    bunkers: [
      { cx: 174, cy: 336, r: 13 },
    ],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.035, dy: 0, label: "W 6" },
  },

  // ── TWIN PEAKS ── hops 179 + 197, tee→cup 376
  {
    name: "Twin Peaks",
    par: 4,
    tee: { x: 105, y: 513 },
    cup: { x: 207, y: 148 },
    segments: [
      { x: 105, y: 513, w: 90, h: 76 },
      { x: 150, y: 340, w: 64, h: 58 },
      { x: 207, y: 151, w: 63, h: 57 },
    ],
    green: { cx: 207, cy: 148, r: 23 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.03, dy: 0, label: "W 5" },
  },

  // ── THE CORKSCREW ── hops 189 + 162, tee→cup 351
  {
    name: "The Corkscrew",
    par: 4,
    tee: { x: 176, y: 509 },
    cup: { x: 156, y: 156 },
    segments: [
      { x: 176, y: 509, w: 90, h: 76 },
      { x: 171, y: 320, w: 71, h: 65 },
      { x: 156, y: 159, w: 61, h: 55 },
    ],
    green: { cx: 156, cy: 156, r: 22 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0.035, dy: 0, label: "E 6" },
  },

  // ── HIGH TIDE ── hops 186 + 175, tee→cup 360
  {
    name: "High Tide",
    par: 4,
    tee: { x: 120, y: 513 },
    cup: { x: 162, y: 152 },
    segments: [
      { x: 120, y: 513, w: 90, h: 76 },
      { x: 138, y: 328, w: 65, h: 59 },
      { x: 162, y: 155, w: 60, h: 54 },
    ],
    green: { cx: 162, cy: 152, r: 22 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.024, dy: 0, label: "W 4" },
  },

  // ── THE BOTTLENECK ── hops 182 + 187, tee→cup 362
  {
    name: "The Bottleneck",
    par: 4,
    tee: { x: 226, y: 509 },
    cup: { x: 252, y: 145 },
    segments: [
      { x: 226, y: 509, w: 90, h: 76 },
      { x: 203, y: 328, w: 70, h: 64 },
      { x: 252, y: 148, w: 67, h: 61 },
    ],
    green: { cx: 252, cy: 145, r: 24 },
    bunkers: [
      { cx: 203, cy: 328, r: 13 },
    ],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.021, dy: 0, label: "W 4" },
  },

  // ── SPLIT ROCK ── hops 182 + 182, tee→cup 361
  {
    name: "Split Rock",
    par: 4,
    tee: { x: 178, y: 506 },
    cup: { x: 202, y: 143 },
    segments: [
      { x: 178, y: 506, w: 90, h: 76 },
      { x: 214, y: 328, w: 71, h: 65 },
      { x: 202, y: 146, w: 66, h: 60 },
    ],
    green: { cx: 202, cy: 143, r: 24 },
    bunkers: [
      { cx: 214, cy: 328, r: 13 },
    ],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.035, dy: 0, label: "W 6" },
  },

  // ── WINDSHEAR ── hops 189 + 173, tee→cup 362
  {
    name: "Windshear",
    par: 4,
    tee: { x: 227, y: 506 },
    cup: { x: 124, y: 156 },
    segments: [
      { x: 227, y: 506, w: 90, h: 76 },
      { x: 168, y: 326, w: 69, h: 63 },
      { x: 124, y: 159, w: 63, h: 57 },
    ],
    green: { cx: 124, cy: 156, r: 23 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0.028, dy: 0, label: "E 5" },
  },

  // ── THE DETOUR ── hops 173 + 192, tee→cup 365
  {
    name: "The Detour",
    par: 4,
    tee: { x: 185, y: 513 },
    cup: { x: 98, y: 156 },
    segments: [
      { x: 185, y: 513, w: 90, h: 76 },
      { x: 132, y: 348, w: 68, h: 62 },
      { x: 98, y: 159, w: 65, h: 59 },
    ],
    green: { cx: 98, cy: 156, r: 23 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0.02, dy: 0, label: "E 3" },
  },

  // ── TWO BRIDGES ── hops 181 + 173, tee→cup 352
  {
    name: "Two Bridges",
    par: 4,
    tee: { x: 135, y: 513 },
    cup: { x: 133, y: 158 },
    segments: [
      { x: 135, y: 513, w: 90, h: 76 },
      { x: 117, y: 333, w: 64, h: 58 },
      { x: 133, y: 161, w: 67, h: 61 },
    ],
    green: { cx: 133, cy: 158, r: 24 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0.031, dy: 0, label: "E 5" },
  },

  // ── FOOLS GOLD ── hops 186 + 188, tee→cup 372
  {
    name: "Fools Gold",
    par: 4,
    tee: { x: 188, y: 507 },
    cup: { x: 127, y: 137 },
    segments: [
      { x: 188, y: 507, w: 90, h: 76 },
      { x: 142, y: 327, w: 65, h: 59 },
      { x: 127, y: 140, w: 63, h: 57 },
    ],
    green: { cx: 127, cy: 137, r: 23 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0.036, dy: 0, label: "E 6" },
  },

  // ── THE PENDULUM ── hops 179 + 188, tee→cup 359
  {
    name: "The Pendulum",
    par: 4,
    tee: { x: 142, y: 510 },
    cup: { x: 147, y: 148 },
    segments: [
      { x: 142, y: 510, w: 90, h: 76 },
      { x: 182, y: 336, w: 67, h: 61 },
      { x: 147, y: 151, w: 64, h: 58 },
    ],
    green: { cx: 147, cy: 148, r: 23 },
    bunkers: [
      { cx: 182, cy: 336, r: 13 },
    ],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.025, dy: 0, label: "W 4" },
  },

  // ── RIPTIDE ── hops 186 + 167, tee→cup 353
  {
    name: "Riptide",
    par: 4,
    tee: { x: 117, y: 514 },
    cup: { x: 150, y: 160 },
    segments: [
      { x: 117, y: 514, w: 90, h: 76 },
      { x: 143, y: 330, w: 66, h: 60 },
      { x: 150, y: 163, w: 63, h: 57 },
    ],
    green: { cx: 150, cy: 160, r: 23 },
    bunkers: [
      { cx: 143, cy: 330, r: 13 },
    ],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.022, dy: 0, label: "W 4" },
  },

  // ── BOOMERANG ── hops 178 + 197, tee→cup 375
  {
    name: "Boomerang",
    par: 4,
    tee: { x: 118, y: 505 },
    cup: { x: 227, y: 143 },
    segments: [
      { x: 118, y: 505, w: 90, h: 76 },
      { x: 171, y: 335, w: 69, h: 63 },
      { x: 227, y: 146, w: 62, h: 56 },
    ],
    green: { cx: 227, cy: 143, r: 22 },
    bunkers: [
      { cx: 171, cy: 335, r: 13 },
    ],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.027, dy: 0, label: "W 5" },
  },

  // ── THE LADDER ── hops 171 + 192, tee→cup 360
  {
    name: "The Ladder",
    par: 4,
    tee: { x: 127, y: 507 },
    cup: { x: 78, y: 147 },
    segments: [
      { x: 127, y: 507, w: 90, h: 76 },
      { x: 126, y: 336, w: 69, h: 63 },
      { x: 78, y: 150, w: 66, h: 60 },
    ],
    green: { cx: 78, cy: 147, r: 24 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0.029, dy: 0, label: "E 5" },
  },

  // ── SIDESTEP ── hops 171 + 186, tee→cup 357
  {
    name: "Sidestep",
    par: 4,
    tee: { x: 171, y: 509 },
    cup: { x: 85, y: 160 },
    segments: [
      { x: 171, y: 509, w: 90, h: 76 },
      { x: 134, y: 342, w: 69, h: 63 },
      { x: 85, y: 163, w: 60, h: 54 },
    ],
    green: { cx: 85, cy: 160, r: 22 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0.029, dy: 0, label: "E 5" },
  },

  // ── THE VICE ── hops 182 + 182, tee→cup 362
  {
    name: "The Vice",
    par: 4,
    tee: { x: 198, y: 512 },
    cup: { x: 125, y: 154 },
    segments: [
      { x: 198, y: 512, w: 90, h: 76 },
      { x: 143, y: 338, w: 64, h: 58 },
      { x: 125, y: 157, w: 64, h: 58 },
    ],
    green: { cx: 125, cy: 154, r: 23 },
    bunkers: [
      { cx: 143, cy: 338, r: 13 },
    ],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0.024, dy: 0, label: "E 4" },
  },

  // ── SECOND THOUGHTS ── hops 168 + 190, tee→cup 357
  {
    name: "Second Thoughts",
    par: 4,
    tee: { x: 128, y: 514 },
    cup: { x: 151, y: 155 },
    segments: [
      { x: 128, y: 514, w: 90, h: 76 },
      { x: 125, y: 346, w: 70, h: 64 },
      { x: 151, y: 158, w: 63, h: 57 },
    ],
    green: { cx: 151, cy: 155, r: 23 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.034, dy: 0, label: "W 6" },
  },

  // ── MOON SHOT ── hops 190 + 186, tee→cup 372
  {
    name: "Moon Shot",
    par: 4,
    tee: { x: 152, y: 515 },
    cup: { x: 170, y: 140 },
    segments: [
      { x: 152, y: 515, w: 90, h: 76 },
      { x: 137, y: 326, w: 66, h: 60 },
      { x: 170, y: 143, w: 62, h: 56 },
    ],
    green: { cx: 170, cy: 140, r: 22 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.032, dy: 0, label: "W 5" },
  },

  // ── THE VOYAGE ── three hops, tee→cup 467
  {
    name: "The Voyage",
    par: 5,
    tee: { x: 196, y: 530 },
    cup: { x: 224, y: 61 },
    segments: [
      { x: 196, y: 530, w: 90, h: 72 },
      { x: 237, y: 376, w: 65, h: 59 },
      { x: 179, y: 224, w: 60, h: 54 },
      { x: 224, y: 64, w: 63, h: 59 },
    ],
    green: { cx: 224, cy: 61, r: 23 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0.029, dy: 0, label: "E 5" },
  },

  // ── ISLAND FEVER ── three hops, tee→cup 486
  {
    name: "Island Fever",
    par: 5,
    tee: { x: 114, y: 530 },
    cup: { x: 109, y: 41 },
    segments: [
      { x: 114, y: 530, w: 90, h: 72 },
      { x: 65, y: 364, w: 65, h: 59 },
      { x: 85, y: 212, w: 61, h: 55 },
      { x: 109, y: 44, w: 62, h: 58 },
    ],
    green: { cx: 109, cy: 41, r: 22 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.035, dy: 0, label: "W 6" },
  },

  // ── CHAIN REACTION ── three hops, tee→cup 458
  {
    name: "Chain Reaction",
    par: 5,
    tee: { x: 114, y: 530 },
    cup: { x: 87, y: 70 },
    segments: [
      { x: 114, y: 530, w: 90, h: 72 },
      { x: 88, y: 376, w: 64, h: 58 },
      { x: 141, y: 225, w: 60, h: 54 },
      { x: 87, y: 73, w: 61, h: 57 },
    ],
    green: { cx: 87, cy: 70, r: 22 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.03, dy: 0, label: "W 5" },
  },

  // ── THE GAMBIT ── three hops, tee→cup 481
  {
    name: "The Gambit",
    par: 5,
    tee: { x: 117, y: 530 },
    cup: { x: 236, y: 61 },
    segments: [
      { x: 117, y: 530, w: 90, h: 72 },
      { x: 164, y: 378, w: 64, h: 58 },
      { x: 217, y: 219, w: 60, h: 54 },
      { x: 236, y: 64, w: 61, h: 57 },
    ],
    green: { cx: 236, cy: 61, r: 22 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.037, dy: 0, label: "W 6" },
  },

  // ── NEPTUNES WALK ── three hops, tee→cup 476
  {
    name: "Neptunes Walk",
    par: 5,
    tee: { x: 134, y: 530 },
    cup: { x: 148, y: 51 },
    segments: [
      { x: 134, y: 530, w: 90, h: 72 },
      { x: 93, y: 362, w: 66, h: 60 },
      { x: 150, y: 204, w: 61, h: 55 },
      { x: 148, y: 54, w: 64, h: 60 },
    ],
    green: { cx: 148, cy: 51, r: 23 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.033, dy: 0, label: "W 6" },
  },

  // ── THE CARAVAN ── three hops, tee→cup 468
  {
    name: "The Caravan",
    par: 5,
    tee: { x: 193, y: 530 },
    cup: { x: 241, y: 61 },
    segments: [
      { x: 193, y: 530, w: 90, h: 72 },
      { x: 235, y: 376, w: 62, h: 56 },
      { x: 250, y: 221, w: 60, h: 54 },
      { x: 241, y: 64, w: 66, h: 62 },
    ],
    green: { cx: 241, cy: 61, r: 23 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.04, dy: 0, label: "W 7" },
  },

  // ── STORM CHASER ── three hops, tee→cup 486
  {
    name: "Storm Chaser",
    par: 5,
    tee: { x: 209, y: 530 },
    cup: { x: 232, y: 42 },
    segments: [
      { x: 209, y: 530, w: 90, h: 72 },
      { x: 179, y: 363, w: 64, h: 58 },
      { x: 173, y: 200, w: 58, h: 52 },
      { x: 232, y: 45, w: 60, h: 56 },
    ],
    green: { cx: 232, cy: 42, r: 22 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0.037, dy: 0, label: "E 6" },
  },

  // ── THE EXPEDITION ── three hops, tee→cup 482
  {
    name: "The Expedition",
    par: 5,
    tee: { x: 191, y: 530 },
    cup: { x: 207, y: 45 },
    segments: [
      { x: 191, y: 530, w: 90, h: 72 },
      { x: 185, y: 360, w: 65, h: 59 },
      { x: 214, y: 206, w: 58, h: 52 },
      { x: 207, y: 48, w: 61, h: 57 },
    ],
    green: { cx: 207, cy: 45, r: 22 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.026, dy: 0, label: "W 4" },
  },

  // ── LEAPFROG ── marathon: 4 forced hops, tee→cup 539
  {
    name: "Leapfrog",
    par: 5,
    tee: { x: 60, y: 545 },
    cup: { x: 272, y: 47 },
    segments: [
      { x: 60, y: 545, w: 86, h: 64 },
      { x: 164, y: 442, w: 58, h: 52 },
      { x: 122, y: 275, w: 58, h: 52 },
      { x: 272, y: 189, w: 58, h: 52 },
      { x: 272, y: 49, w: 64, h: 58 },
    ],
    green: { cx: 272, cy: 47, r: 20 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.048, dy: 0, label: "W 8" },
  },

  // ── THE PIPELINE ── marathon: 5 forced hops, tee→cup 545
  {
    name: "The Pipeline",
    par: 5,
    tee: { x: 260, y: 545 },
    cup: { x: 44, y: 43 },
    segments: [
      { x: 260, y: 545, w: 86, h: 64 },
      { x: 255, y: 395, w: 56, h: 50 },
      { x: 120, y: 350, w: 56, h: 50 },
      { x: 175, y: 223, w: 56, h: 50 },
      { x: 45, y: 176, w: 56, h: 50 },
      { x: 44, y: 45, w: 62, h: 56 },
    ],
    green: { cx: 44, cy: 43, r: 19 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.046, dy: 0, label: "W 8" },
  },

  // ── MONSOON ── marathon: 6 forced hops, tee→cup 537
  {
    name: "Monsoon",
    par: 5,
    tee: { x: 60, y: 545 },
    cup: { x: 267, y: 47 },
    segments: [
      { x: 60, y: 545, w: 86, h: 64 },
      { x: 158, y: 437, w: 52, h: 46 },
      { x: 93, y: 336, w: 52, h: 46 },
      { x: 210, y: 311, w: 52, h: 46 },
      { x: 152, y: 213, w: 52, h: 46 },
      { x: 257, y: 184, w: 52, h: 46 },
      { x: 267, y: 49, w: 58, h: 52 },
    ],
    green: { cx: 267, cy: 47, r: 18 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.045, dy: 0, label: "W 8" },
  },

  // ── THE TREK ── marathon: 7 forced hops, tee→cup 537
  {
    name: "The Trek",
    par: 5,
    tee: { x: 260, y: 545 },
    cup: { x: 52, y: 48 },
    segments: [
      { x: 260, y: 545, w: 86, h: 64 },
      { x: 243, y: 394, w: 50, h: 44 },
      { x: 143, y: 377, w: 50, h: 44 },
      { x: 201, y: 293, w: 50, h: 44 },
      { x: 92, y: 279, w: 50, h: 44 },
      { x: 169, y: 187, w: 50, h: 44 },
      { x: 51, y: 177, w: 50, h: 44 },
      { x: 52, y: 50, w: 56, h: 50 },
    ],
    green: { cx: 52, cy: 48, r: 17 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.044, dy: 0, label: "W 7" },
  },

  // ── CASTAWAY ── marathon: 8 forced hops, tee→cup 540
  {
    name: "Castaway",
    par: 5,
    tee: { x: 60, y: 545 },
    cup: { x: 272, y: 46 },
    segments: [
      { x: 60, y: 545, w: 86, h: 64 },
      { x: 166, y: 426, w: 48, h: 42 },
      { x: 92, y: 345, w: 48, h: 42 },
      { x: 202, y: 343, w: 48, h: 42 },
      { x: 132, y: 265, w: 48, h: 42 },
      { x: 232, y: 258, w: 48, h: 42 },
      { x: 158, y: 178, w: 48, h: 42 },
      { x: 275, y: 179, w: 48, h: 42 },
      { x: 272, y: 48, w: 54, h: 48 },
    ],
    green: { cx: 272, cy: 46, r: 16 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.044, dy: 0, label: "W 7" },
  },

  // ── THE CROSSING ── marathon: 4 forced hops, tee→cup 543
  {
    name: "The Crossing",
    par: 5,
    tee: { x: 260, y: 545 },
    cup: { x: 47, y: 44 },
    segments: [
      { x: 260, y: 545, w: 86, h: 64 },
      { x: 249, y: 397, w: 58, h: 52 },
      { x: 105, y: 310, w: 58, h: 52 },
      { x: 137, y: 148, w: 58, h: 52 },
      { x: 47, y: 46, w: 64, h: 58 },
    ],
    green: { cx: 47, cy: 44, r: 20 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.051, dy: 0, label: "W 8" },
  },

  // ── TYPHOON ALLEY ── marathon: 5 forced hops, tee→cup 534
  {
    name: "Typhoon Alley",
    par: 5,
    tee: { x: 60, y: 545 },
    cup: { x: 264, y: 50 },
    segments: [
      { x: 60, y: 545, w: 86, h: 64 },
      { x: 160, y: 429, w: 56, h: 50 },
      { x: 99, y: 306, w: 56, h: 50 },
      { x: 234, y: 263, w: 56, h: 50 },
      { x: 179, y: 141, w: 56, h: 50 },
      { x: 264, y: 52, w: 62, h: 56 },
    ],
    green: { cx: 264, cy: 50, r: 19 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.046, dy: 0, label: "W 8" },
  },

  // ── THE PROCESSION ── marathon: 6 forced hops, tee→cup 536
  {
    name: "The Procession",
    par: 5,
    tee: { x: 260, y: 545 },
    cup: { x: 58, y: 47 },
    segments: [
      { x: 260, y: 545, w: 86, h: 64 },
      { x: 247, y: 384, w: 52, h: 46 },
      { x: 136, y: 358, w: 52, h: 46 },
      { x: 195, y: 263, w: 52, h: 46 },
      { x: 78, y: 240, w: 52, h: 46 },
      { x: 144, y: 143, w: 52, h: 46 },
      { x: 58, y: 49, w: 58, h: 52 },
    ],
    green: { cx: 58, cy: 47, r: 18 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0.043, dy: 0, label: "E 7" },
  },

  // ── DRIFTWOOD ── marathon: 7 forced hops, tee→cup 539
  {
    name: "Driftwood",
    par: 5,
    tee: { x: 60, y: 545 },
    cup: { x: 268, y: 46 },
    segments: [
      { x: 60, y: 545, w: 86, h: 64 },
      { x: 162, y: 429, w: 50, h: 44 },
      { x: 90, y: 341, w: 50, h: 44 },
      { x: 200, y: 328, w: 50, h: 44 },
      { x: 131, y: 241, w: 50, h: 44 },
      { x: 250, y: 232, w: 50, h: 44 },
      { x: 173, y: 142, w: 50, h: 44 },
      { x: 268, y: 48, w: 56, h: 50 },
    ],
    green: { cx: 268, cy: 46, r: 17 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.059, dy: 0, label: "W 10" },
  },

  // ── ENDLESS SUMMER ── marathon: 8 forced hops, tee→cup 545
  {
    name: "Endless Summer",
    par: 5,
    tee: { x: 260, y: 545 },
    cup: { x: 43, y: 43 },
    segments: [
      { x: 260, y: 545, w: 86, h: 64 },
      { x: 246, y: 387, w: 48, h: 42 },
      { x: 141, y: 384, w: 48, h: 42 },
      { x: 212, y: 306, w: 48, h: 42 },
      { x: 97, y: 308, w: 48, h: 42 },
      { x: 169, y: 229, w: 48, h: 42 },
      { x: 68, y: 225, w: 48, h: 42 },
      { x: 143, y: 144, w: 48, h: 42 },
      { x: 43, y: 45, w: 54, h: 48 },
    ],
    green: { cx: 43, cy: 43, r: 16 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.055, dy: 0, label: "W 9" },
  },

  // ── THE ARMADA ── marathon: 5 forced hops, tee→cup 539
  {
    name: "The Armada",
    par: 5,
    tee: { x: 60, y: 545 },
    cup: { x: 273, y: 48 },
    segments: [
      { x: 60, y: 545, w: 86, h: 64 },
      { x: 169, y: 434, w: 56, h: 50 },
      { x: 104, y: 308, w: 56, h: 50 },
      { x: 237, y: 267, w: 56, h: 50 },
      { x: 182, y: 145, w: 56, h: 50 },
      { x: 273, y: 50, w: 62, h: 56 },
    ],
    green: { cx: 273, cy: 48, r: 19 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0.057, dy: 0, label: "E 10" },
  },

  // ── MARATHON MAN ── marathon: 6 forced hops, tee→cup 540
  {
    name: "Marathon Man",
    par: 5,
    tee: { x: 260, y: 545 },
    cup: { x: 43, y: 49 },
    segments: [
      { x: 260, y: 545, w: 86, h: 64 },
      { x: 242, y: 388, w: 52, h: 46 },
      { x: 133, y: 361, w: 52, h: 46 },
      { x: 190, y: 261, w: 52, h: 46 },
      { x: 74, y: 238, w: 52, h: 46 },
      { x: 139, y: 135, w: 52, h: 46 },
      { x: 43, y: 51, w: 58, h: 52 },
    ],
    green: { cx: 43, cy: 49, r: 18 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.045, dy: 0, label: "W 8" },
  },

  // ═══════════════ GIMMICK BATCH — teleporters, boosts, bouncers, elevation ═══

  // ── PORTAL PASSAGE ── the cup island is 458 units out — unreachable. Land on
  // the portal island and the wormhole does the rest. Then just putt.
  {
    name: 'Portal Passage',
    par: 3,
    tee: { x: 160, y: 540 },
    cup: { x: 160, y: 82 },
    segments: [
      { x: 160, y: 540, w: 90, h: 72 },   // tee island
      { x: 160, y: 340, w: 70, h: 64 },   // portal island (200 carry)
      { x: 160, y: 90,  w: 86, h: 74 },   // cup island — portal exit lands here
    ],
    green:   { cx: 160, cy: 82, r: 25 },
    bunkers: [],
    teleporters: [{ from: { x: 160, y: 340, r: 15 }, to: { x: 160, y: 112 } }],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.018, dy: 0, label: 'E 3' },
  },

  // ── BOOST ALLEY ── two conveyor pads fling your roll up the fairway; the
  // sand belt before the green stops greedy bombers cold.
  {
    name: 'Boost Alley',
    par: 4,
    tee: { x: 160, y: 520 },
    cup: { x: 160, y: 120 },
    segments: [
      { x: 160, y: 320, w: 80, h: 450 },  // y:95-545
    ],
    green:   { cx: 160, cy: 120, r: 26 },
    bunkers: [
      { cx: 135, cy: 186, r: 15 }, { cx: 161, cy: 184, r: 15 }, { cx: 186, cy: 186, r: 14 },
    ],
    boosts: [
      { x: 160, y: 430, r: 15, dx: 0, dy: -0.12 },
      { x: 160, y: 300, r: 15, dx: 0, dy: -0.12 },
    ],
    water: [
      { x: 0,   y: 90, w: 105, h: 470 },
      { x: 215, y: 90, w: 105, h: 470 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0.012, label: 'N 2' },
  },

  // ── TRAMPOLINE BAY ── roll through the bounce pad and it launches your ball
  // over the strait — your rolling speed picks how far you fly.
  {
    name: 'Trampoline Bay',
    par: 3,
    tee: { x: 160, y: 545 },
    cup: { x: 160, y: 195 },
    segments: [
      { x: 160, y: 545, w: 90, h: 70 },   // tee island
      { x: 160, y: 355, w: 74, h: 66 },   // springboard island
      { x: 160, y: 205, w: 90, h: 80 },   // cup island
    ],
    green:   { cx: 160, cy: 195, r: 26 },
    bunkers: [],
    bouncers: [{ x: 160, y: 350, r: 15, power: 2.5 }],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: -0.012, dy: 0, label: 'W 2' },
  },

  // ── THE LIFT ── three rising terraces to an elevated green plateau, with a
  // sealed sand belt guarding the top step.
  {
    name: 'The Lift',
    par: 4,
    tee: { x: 160, y: 520 },
    cup: { x: 160, y: 80 },
    segments: [
      { x: 160, y: 450, w: 84, h: 190 },            // ground floor y:355-545
      { x: 160, y: 270, w: 84, h: 180, elev: 12 },  // mid terrace  y:180-360
      { x: 160, y: 105, w: 90, h: 150, elev: 24 },  // top plateau  y:30-180
    ],
    green:   { cx: 160, cy: 80, r: 24 },
    bunkers: [
      { cx: 136, cy: 150, r: 14 }, { cx: 161, cy: 148, r: 14 }, { cx: 185, cy: 150, r: 13 },
    ],
    water: [
      { x: 0,   y: 60, w: 100, h: 470 },
      { x: 220, y: 60, w: 100, h: 470 },
    ],
    trees: [],
    wind: { dx: -0.024, dy: 0, label: 'W 4' },
  },

  // ── WORMHOLE ONE-TWO ── hop to the purple portal, warp across the map, then
  // fire the long diagonal to the cup island.
  {
    name: 'Wormhole One-Two',
    par: 4,
    tee: { x: 60,  y: 540 },
    cup: { x: 265, y: 72 },
    segments: [
      { x: 60,  y: 540, w: 88, h: 70 },   // tee island
      { x: 200, y: 430, w: 70, h: 62 },   // portal entry (178 hop)
      { x: 85,  y: 215, w: 70, h: 62 },   // portal exit island
      { x: 265, y: 80,  w: 72, h: 64 },   // cup island (225 from exit)
    ],
    green:   { cx: 265, cy: 72, r: 22 },
    bunkers: [],
    teleporters: [{ from: { x: 200, y: 430, r: 14 }, to: { x: 85, y: 230 } }],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.024, dy: 0, label: 'E 4' },
  },

  // ── CONVEYOR CANYON ── an S-canyon with an eastbound conveyor on the cross
  // corridor — ride it toward the far leg or fight across it.
  {
    name: 'Conveyor Canyon',
    par: 5,
    tee: { x: 75,  y: 520 },
    cup: { x: 245, y: 150 },
    segments: [
      { x: 75,  y: 460, w: 66,  h: 180 },  // y:370-550
      { x: 160, y: 365, w: 240, h: 62  },  // x:40-280
      { x: 245, y: 235, w: 66,  h: 204 },  // y:133-337
    ],
    green:   { cx: 245, cy: 150, r: 23 },
    bunkers: [
      { cx: 243, cy: 300, r: 14 },
      { cx: 246, cy: 205, r: 13 },
    ],
    boosts: [{ x: 150, y: 365, r: 16, dx: 0.12, dy: 0 }],
    water: [
      { x: 141, y: 420, w: 179, h: 160 },
      { x: 0,   y: 60,  w: 170, h: 240 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0.024, label: 'N 4' },
  },

  // ── SPRINGBOARD STRAITS ── two shores, two straits, two springboards. Bounce
  // your roll across the water — or lay up and carry it the old way.
  {
    name: 'Springboard Straits',
    par: 4,
    tee: { x: 160, y: 515 },
    cup: { x: 160, y: 95 },
    segments: [
      { x: 160, y: 470, w: 180, h: 150 },  // south shore y:395-545
      { x: 160, y: 300, w: 120, h: 70  },  // mid isle    y:265-335
      { x: 160, y: 130, w: 160, h: 140 },  // north shore y:60-200
    ],
    green:   { cx: 160, cy: 95, r: 24 },
    bunkers: [
      { cx: 140, cy: 120, r: 12 }, { cx: 182, cy: 118, r: 12 },
    ],
    bouncers: [
      { x: 160, y: 410, r: 15, power: 2.6 },
      { x: 160, y: 300, r: 14, power: 2.4 },
    ],
    water: [
      { x: 30, y: 338, w: 260, h: 55 },
      { x: 30, y: 203, w: 260, h: 60 },
      { x: 0,  y: 60,  w: 60,  h: 480 },
      { x: 260, y: 60, w: 60,  h: 480 },
    ],
    trees: [],
    wind: { dx: -0.018, dy: 0, label: 'W 3' },
  },

  // ── SKYLINE STEPS ── a floating staircase — each stone hovers higher than
  // the last, ending on a summit green 30 units up in the sky.
  {
    name: 'Skyline Steps',
    par: 5,
    tee: { x: 160, y: 538 },
    cup: { x: 160, y: 56 },
    segments: [
      { x: 160, y: 538, w: 90, h: 70 },            // tee island
      { x: 160, y: 378, w: 64, h: 58, elev: 10 },  // step 1 (160)
      { x: 160, y: 218, w: 64, h: 58, elev: 20 },  // step 2 (160)
      { x: 160, y: 62,  w: 68, h: 62, elev: 30 },  // summit green (156)
    ],
    green:   { cx: 160, cy: 56, r: 21 },
    bunkers: [],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.03, dy: 0, label: 'E 5' },
  },

  // ── THE ACCELERATOR ── one big carry to a wide island whose conveyor feeds
  // straight toward the pin. Land short and let the pad do the putting.
  {
    name: 'The Accelerator',
    par: 3,
    tee: { x: 160, y: 510 },
    cup: { x: 160, y: 205 },
    segments: [
      { x: 160, y: 510, w: 90,  h: 74 },  // tee island
      { x: 160, y: 235, w: 110, h: 96 },  // landing island (275 carry)
    ],
    green:   { cx: 160, cy: 205, r: 24 },
    bunkers: [],
    boosts: [{ x: 160, y: 258, r: 16, dx: 0, dy: -0.10 }],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0, dy: -0.008, label: 'S 1' },
  },

  // ── VORTEX SUMMIT ── the grand tour: hop to the portal, warp to the high
  // plateau, then climb stone to floating stone up to the summit green.
  {
    name: 'Vortex Summit',
    par: 5,
    tee: { x: 60,  y: 540 },
    cup: { x: 280, y: 68 },
    segments: [
      { x: 60,  y: 540, w: 88, h: 68 },            // tee island
      { x: 230, y: 435, w: 72, h: 64, elev: 8 },   // portal entry (200 hop)
      { x: 60,  y: 255, w: 80, h: 70, elev: 26 },  // portal exit plateau
      { x: 185, y: 175, w: 64, h: 56, elev: 18 },  // way stone (148)
      { x: 280, y: 75,  w: 74, h: 64, elev: 30 },  // summit green (138)
    ],
    green:   { cx: 280, cy: 68, r: 22 },
    bunkers: [],
    teleporters: [{ from: { x: 230, y: 435, r: 14 }, to: { x: 60, y: 262 } }],
    bouncers: [{ x: 185, y: 170, r: 13, power: 2.3 }],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: -0.03, dy: 0, label: 'W 5' },
  },

  // ═══════════════ GIMMICK EXPANSION — 50 holes of portals, boosts & bounces ══

  // ── RABBIT HOLE ── straight lane, but a bunker belt blocks the middle. Roll
  // into the burrow and pop out past all of it.
  {
    name: 'Rabbit Hole',
    par: 3,
    tee: { x: 160, y: 530 },
    cup: { x: 160, y: 150 },
    segments: [
      { x: 160, y: 340, w: 70, h: 440 },   // y:120-560
    ],
    green:   { cx: 160, cy: 150, r: 24 },
    bunkers: [
      { cx: 138, cy: 322, r: 14 }, { cx: 162, cy: 300, r: 14 }, { cx: 184, cy: 324, r: 14 },
      { cx: 150, cy: 268, r: 13 }, { cx: 176, cy: 350, r: 13 },
    ],
    teleporters: [{ from: { x: 160, y: 430, r: 14 }, to: { x: 160, y: 190 } }],
    water: [
      { x: 0,   y: 110, w: 118, h: 460 },
      { x: 202, y: 110, w: 118, h: 460 },
    ],
    trees: [],
    wind: { dx: 0.012, dy: 0, label: 'E 2' },
  },

  // ── STARGATE RUN ── the safe route island-hops the long way around; the
  // gate on the second island beams you straight to the cup island.
  {
    name: 'Stargate Run',
    par: 4,
    tee: { x: 160, y: 545 },
    cup: { x: 252, y: 86 },
    segments: [
      { x: 160, y: 545, w: 92, h: 66 },   // tee island
      { x: 160, y: 368, w: 72, h: 60 },   // gate island (177 hop)
      { x: 68,  y: 180, w: 74, h: 62 },   // scenic-route island
      { x: 252, y: 86,  w: 84, h: 68 },   // cup island
    ],
    green:   { cx: 252, cy: 86, r: 23 },
    bunkers: [],
    teleporters: [{ from: { x: 160, y: 368, r: 14 }, to: { x: 252, y: 110 } }],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: -0.018, dy: 0, label: 'W 3' },
  },

  // ── THE WORMWAY ── a diagonal marathon where the wormhole swallows the two
  // middle hops — ride it, then fire the approach.
  {
    name: 'The Wormway',
    par: 5,
    tee: { x: 62, y: 540 },
    cup: { x: 262, y: 70 },
    segments: [
      { x: 62,  y: 540, w: 90, h: 68 },   // tee island
      { x: 200, y: 432, w: 72, h: 62 },   // wormhole entry (175 hop)
      { x: 60,  y: 300, w: 76, h: 64 },   // scenic stone
      { x: 230, y: 196, w: 70, h: 60 },   // wormhole exit
      { x: 262, y: 78,  w: 80, h: 64 },   // cup island (122 approach)
    ],
    green:   { cx: 262, cy: 70, r: 22 },
    bunkers: [],
    teleporters: [{ from: { x: 200, y: 432, r: 14 }, to: { x: 230, y: 208 } }],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.024, dy: 0, label: 'E 4' },
  },

  // ── QUANTUM LEAP ── the middle stone is barely bigger than the portal ring
  // on it. Stick the landing and you're teleported to tap-in range.
  {
    name: 'Quantum Leap',
    par: 3,
    tee: { x: 160, y: 540 },
    cup: { x: 160, y: 108 },
    segments: [
      { x: 160, y: 540, w: 88, h: 68 },   // tee island
      { x: 160, y: 352, w: 58, h: 54 },   // tiny portal stone (188 carry)
      { x: 160, y: 112, w: 90, h: 72 },   // cup island
    ],
    green:   { cx: 160, cy: 108, r: 24 },
    bunkers: [],
    teleporters: [{ from: { x: 160, y: 352, r: 14 }, to: { x: 160, y: 134 } }],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── BLINK TWICE ── two mid-bay stones, two portals, one green — pick a side
  // and blink across. Both exits leave a real putt.
  {
    name: 'Blink Twice',
    par: 4,
    tee: { x: 160, y: 520 },
    cup: { x: 160, y: 110 },
    segments: [
      { x: 160, y: 505, w: 200, h: 90 },  // south shore
      { x: 75,  y: 330, w: 70,  h: 60 },  // west stone
      { x: 245, y: 330, w: 70,  h: 60 },  // east stone
      { x: 160, y: 120, w: 180, h: 110 }, // green shore
    ],
    green:   { cx: 160, cy: 110, r: 25 },
    bunkers: [],
    teleporters: [
      { from: { x: 75,  y: 330, r: 14 }, to: { x: 110, y: 150 } },
      { from: { x: 245, y: 330, r: 14 }, to: { x: 210, y: 150 } },
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.018, dy: 0, label: 'E 3' },
  },

  // ── EVENT HORIZON ── an S of land bends around two black bays; the portal
  // on the first leg dumps you straight onto the final approach.
  {
    name: 'Event Horizon',
    par: 5,
    tee: { x: 60, y: 538 },
    cup: { x: 258, y: 88 },
    segments: [
      { x: 75,  y: 420, w: 80,  h: 260 },  // first leg   y:290-550
      { x: 160, y: 270, w: 250, h: 64  },  // cross leg   y:238-302
      { x: 245, y: 150, w: 76,  h: 240 },  // final leg   y:30-270
    ],
    green:   { cx: 258, cy: 88, r: 23 },
    bunkers: [
      { cx: 243, cy: 190, r: 14 }, { cx: 250, cy: 240, r: 13 },
    ],
    teleporters: [{ from: { x: 75, y: 320, r: 14 }, to: { x: 245, y: 235 } }],
    water: [
      { x: 145, y: 330, w: 175, h: 220 },
      { x: 0,   y: 40,  w: 160, h: 190 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0.018, label: 'N 3' },
  },

  // ── PORTAL PEAKS ── the summit green floats 24 units up with no stairs at
  // all — the only way up is through the mountain gate.
  {
    name: 'Portal Peaks',
    par: 4,
    tee: { x: 160, y: 540 },
    cup: { x: 160, y: 132 },
    segments: [
      { x: 160, y: 540, w: 90, h: 68 },            // tee island
      { x: 160, y: 360, w: 72, h: 62 },            // gate island (180 hop)
      { x: 160, y: 150, w: 86, h: 76, elev: 24 },  // summit green
    ],
    green:   { cx: 160, cy: 132, r: 24 },
    bunkers: [],
    teleporters: [{ from: { x: 160, y: 360, r: 14 }, to: { x: 160, y: 172 } }],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: -0.024, dy: 0, label: 'W 4' },
  },

  // ── THE OTHER SIDE ── a river too wide to putt across. Carry it with a
  // lofted club, or walk the door and putt the whole hole.
  {
    name: 'The Other Side',
    par: 3,
    tee: { x: 160, y: 470 },
    cup: { x: 160, y: 120 },
    segments: [
      { x: 160, y: 480, w: 220, h: 140 },  // south bank y:410-550
      { x: 160, y: 140, w: 220, h: 160 },  // north bank y:60-220
    ],
    green:   { cx: 160, cy: 120, r: 26 },
    bunkers: [
      { cx: 128, cy: 168, r: 13 }, { cx: 194, cy: 166, r: 13 },
    ],
    teleporters: [{ from: { x: 160, y: 440, r: 15 }, to: { x: 160, y: 190 } }],
    water: [{ x: 0, y: 225, w: 320, h: 180 }],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── DOORWAY TO DAWN ── a C-shaped shoreline wraps a sunrise bay; the door
  // on the east point skips the entire western detour.
  {
    name: 'Doorway to Dawn',
    par: 4,
    tee: { x: 60, y: 515 },
    cup: { x: 252, y: 135 },
    segments: [
      { x: 160, y: 515, w: 260, h: 70  },  // south run  x:30-290
      { x: 65,  y: 325, w: 70,  h: 330 },  // west lane  y:160-490
      { x: 160, y: 135, w: 260, h: 74  },  // north run  y:98-172
    ],
    green:   { cx: 252, cy: 135, r: 23 },
    bunkers: [
      { cx: 205, cy: 138, r: 13 },
    ],
    teleporters: [{ from: { x: 250, y: 515, r: 15 }, to: { x: 250, y: 140 } }],
    water: [
      { x: 135, y: 210, w: 185, h: 230 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0.012, label: 'N 2' },
  },

  // ── HYPERSPACE HOP ── five stones arc across the void. The gate on stone
  // two jumps the two middle hops — the approach is still on you.
  {
    name: 'Hyperspace Hop',
    par: 5,
    tee: { x: 60, y: 545 },
    cup: { x: 255, y: 72 },
    segments: [
      { x: 60,  y: 545, w: 86, h: 62 },   // tee island
      { x: 60,  y: 390, w: 64, h: 56 },   // gate stone (155 hop)
      { x: 160, y: 300, w: 60, h: 54 },   // scenic stone
      { x: 255, y: 210, w: 60, h: 54 },   // gate exit stone
      { x: 255, y: 72,  w: 84, h: 66 },   // cup island (138 approach)
    ],
    green:   { cx: 255, cy: 72, r: 23 },
    bunkers: [],
    teleporters: [{ from: { x: 60, y: 390, r: 14 }, to: { x: 255, y: 220 } }],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.03, dy: 0, label: 'E 5' },
  },

  // ── SPLIT DIMENSION ── mirrored twin portals flank the bay — either lane
  // warps onto the green island, from opposite sides of the pin.
  {
    name: 'Split Dimension',
    par: 4,
    tee: { x: 160, y: 528 },
    cup: { x: 160, y: 105 },
    segments: [
      { x: 160, y: 510, w: 240, h: 84  },  // south shore
      { x: 70,  y: 330, w: 64,  h: 220 },  // west lane
      { x: 250, y: 330, w: 64,  h: 220 },  // east lane
      { x: 160, y: 110, w: 110, h: 90  },  // green island
    ],
    green:   { cx: 160, cy: 105, r: 24 },
    bunkers: [],
    teleporters: [
      { from: { x: 70,  y: 250, r: 14 }, to: { x: 120, y: 130 } },
      { from: { x: 250, y: 250, r: 14 }, to: { x: 200, y: 130 } },
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── GHOST DOOR ── the green is walled in by sand on every approach. The
  // ghost door opens right beside the pin — if you dare putt backwards to it.
  {
    name: 'Ghost Door',
    par: 3,
    tee: { x: 160, y: 525 },
    cup: { x: 160, y: 140 },
    segments: [
      { x: 160, y: 330, w: 86, h: 430 },   // y:115-545
    ],
    green:   { cx: 160, cy: 140, r: 24 },
    bunkers: [
      { cx: 128, cy: 150, r: 13 }, { cx: 192, cy: 150, r: 13 },
      { cx: 136, cy: 196, r: 13 }, { cx: 184, cy: 196, r: 13 },
      { cx: 160, cy: 220, r: 13 },
    ],
    teleporters: [{ from: { x: 160, y: 470, r: 14 }, to: { x: 160, y: 150 } }],
    water: [
      { x: 0,   y: 105, w: 108, h: 460 },
      { x: 212, y: 105, w: 108, h: 460 },
    ],
    trees: [],
    wind: { dx: -0.012, dy: 0, label: 'W 2' },
  },

  // ── WARP STANDARD ── an honest L-shaped par 4 — except the corner has a
  // service door straight to the final leg for those who find it.
  {
    name: 'Warp Standard',
    par: 4,
    tee: { x: 105, y: 538 },
    cup: { x: 272, y: 230 },
    segments: [
      { x: 110, y: 430, w: 120, h: 240 },  // long leg   y:310-550
      { x: 190, y: 250, w: 240, h: 120 },  // cross leg  y:190-310
    ],
    green:   { cx: 272, cy: 230, r: 22 },
    bunkers: [
      { cx: 232, cy: 232, r: 14 }, { cx: 246, cy: 278, r: 13 },
    ],
    teleporters: [{ from: { x: 110, y: 350, r: 14 }, to: { x: 250, y: 270 } }],
    water: [
      { x: 0,   y: 60,  w: 100, h: 220 },
      { x: 200, y: 380, w: 120, h: 190 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0.012, label: 'N 2' },
  },

  // ── SLIPSTREAM LANE ── three conveyors in a row — a clean putt entering the
  // chain rides the whole fairway. Sand waits for anything drifting off-line.
  {
    name: 'Slipstream Lane',
    par: 4,
    tee: { x: 160, y: 522 },
    cup: { x: 160, y: 120 },
    segments: [
      { x: 160, y: 320, w: 78, h: 450 },   // y:95-545
    ],
    green:   { cx: 160, cy: 120, r: 25 },
    bunkers: [
      { cx: 134, cy: 178, r: 13 }, { cx: 188, cy: 176, r: 13 },
    ],
    boosts: [
      { x: 160, y: 440, r: 15, dx: 0, dy: -0.11 },
      { x: 160, y: 330, r: 15, dx: 0, dy: -0.11 },
      { x: 160, y: 225, r: 15, dx: 0, dy: -0.11 },
    ],
    water: [
      { x: 0,   y: 85, w: 112, h: 470 },
      { x: 208, y: 85, w: 112, h: 470 },
    ],
    trees: [],
    wind: { dx: 0, dy: -0.006, label: 'S 1' },
  },

  // ── THE TRAVELATOR ── airport rules: the walk lane is safe and slow, the
  // travelator hurls your ball up the east side. Mind the pond between them.
  {
    name: 'The Travelator',
    par: 3,
    tee: { x: 160, y: 520 },
    cup: { x: 160, y: 140 },
    segments: [
      { x: 160, y: 505, w: 240, h: 80  },  // south concourse
      { x: 75,  y: 330, w: 70,  h: 270 },  // walk lane
      { x: 245, y: 330, w: 70,  h: 270 },  // travelator lane
      { x: 160, y: 155, w: 240, h: 80  },  // north concourse
    ],
    green:   { cx: 160, cy: 140, r: 24 },
    bunkers: [],
    boosts: [
      { x: 245, y: 420, r: 14, dx: 0, dy: -0.11 },
      { x: 245, y: 330, r: 14, dx: 0, dy: -0.11 },
      { x: 245, y: 240, r: 14, dx: 0, dy: -0.11 },
    ],
    water: [
      { x: 118, y: 200, w: 90, h: 260 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── TAILWIND EXPRESS ── the cross-corridor conveyors run WITH you for once
  // — hop on and get flung toward the final climb.
  {
    name: 'Tailwind Express',
    par: 5,
    tee: { x: 245, y: 530 },
    cup: { x: 68, y: 92 },
    segments: [
      { x: 245, y: 455, w: 70,  h: 190 },  // opening leg  y:360-550
      { x: 160, y: 330, w: 250, h: 64  },  // conveyor run y:298-362
      { x: 75,  y: 195, w: 70,  h: 270 },  // final climb  y:60-330
    ],
    green:   { cx: 68, cy: 92, r: 21 },
    bunkers: [
      { cx: 76, cy: 148, r: 13 }, { cx: 72, cy: 190, r: 13 },
    ],
    boosts: [
      { x: 200, y: 330, r: 15, dx: -0.12, dy: 0 },
      { x: 120, y: 330, r: 15, dx: -0.12, dy: 0 },
    ],
    water: [
      { x: 0,   y: 380, w: 190, h: 180 },
      { x: 130, y: 60,  w: 190, h: 210 },
    ],
    trees: [],
    wind: { dx: 0.018, dy: 0, label: 'E 3' },
  },

  // ── OVERDRIVE ── one pad, way too much pace. Enter it slow or watch your
  // ball rocket through the green into the back wall.
  {
    name: 'Overdrive',
    par: 3,
    tee: { x: 160, y: 528 },
    cup: { x: 160, y: 118 },
    segments: [
      { x: 160, y: 340, w: 90,  h: 420 },  // y:130-550
      { x: 160, y: 120, w: 120, h: 80  },  // green bulge y:80-160
    ],
    green:   { cx: 160, cy: 118, r: 26 },
    bunkers: [],
    boosts: [{ x: 160, y: 250, r: 16, dx: 0, dy: -0.13 }],
    water: [
      { x: 0,   y: 70, w: 95,  h: 490 },
      { x: 225, y: 70, w: 95,  h: 490 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── GREEN MACHINE ── a conveyor BEHIND the cup runs back toward the pin —
  // the house sweeps overhit approaches home.
  {
    name: 'Green Machine',
    par: 4,
    tee: { x: 160, y: 525 },
    cup: { x: 160, y: 128 },
    segments: [
      { x: 160, y: 320, w: 80, h: 460 },   // y:90-550
    ],
    green:   { cx: 160, cy: 128, r: 25 },
    bunkers: [
      { cx: 134, cy: 300, r: 14 }, { cx: 187, cy: 298, r: 14 },
    ],
    boosts: [{ x: 160, y: 96, r: 14, dx: 0, dy: 0.10 }],
    water: [
      { x: 0,   y: 80, w: 112, h: 480 },
      { x: 208, y: 80, w: 112, h: 480 },
    ],
    trees: [],
    wind: { dx: -0.012, dy: 0, label: 'W 2' },
  },

  // ── ROCKET ROAD ── an S of asphalt with a conveyor on every leg. Chain all
  // three boosts and this marathon plays two clubs shorter.
  {
    name: 'Rocket Road',
    par: 5,
    tee: { x: 80, y: 530 },
    cup: { x: 265, y: 72 },
    segments: [
      { x: 80,  y: 400, w: 90,  h: 300 },  // opening leg  y:250-550
      { x: 195, y: 215, w: 230, h: 70  },  // cross leg    y:180-250
      { x: 265, y: 120, w: 90,  h: 190 },  // final leg    y:25-215
    ],
    green:   { cx: 265, cy: 72, r: 23 },
    bunkers: [
      { cx: 238, cy: 120, r: 13 },
    ],
    boosts: [
      { x: 80,  y: 420, r: 15, dx: 0,    dy: -0.12 },
      { x: 190, y: 215, r: 15, dx: 0.12, dy: 0 },
      { x: 265, y: 170, r: 14, dx: 0,    dy: -0.12 },
    ],
    water: [
      { x: 150, y: 300, w: 170, h: 220 },
      { x: 0,   y: 60,  w: 150, h: 120 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0.012, label: 'N 2' },
  },

  // ── SLINGSHOT ALLEY ── the pad before the green fires everything long —
  // twin traps sit exactly where the overcooked ones land.
  {
    name: 'Slingshot Alley',
    par: 3,
    tee: { x: 160, y: 530 },
    cup: { x: 160, y: 158 },
    segments: [
      { x: 160, y: 330, w: 66, h: 440 },   // y:110-550
    ],
    green:   { cx: 160, cy: 158, r: 22 },
    bunkers: [
      { cx: 140, cy: 192, r: 13 }, { cx: 180, cy: 190, r: 13 },
    ],
    boosts: [{ x: 160, y: 240, r: 15, dx: 0, dy: -0.13 }],
    water: [
      { x: 0,   y: 100, w: 118, h: 470 },
      { x: 202, y: 100, w: 118, h: 470 },
    ],
    trees: [],
    wind: { dx: 0.012, dy: 0, label: 'E 2' },
  },

  // ── TURBO TERRACE ── three rising floors, each with its own uphill
  // conveyor — a smooth putt at the base can climb the entire mountain.
  {
    name: 'Turbo Terrace',
    par: 4,
    tee: { x: 160, y: 522 },
    cup: { x: 160, y: 108 },
    segments: [
      { x: 160, y: 470, w: 86, h: 160 },            // base       y:390-550
      { x: 160, y: 300, w: 86, h: 180, elev: 12 },  // mid floor  y:210-390
      { x: 160, y: 130, w: 92, h: 160, elev: 24 },  // top floor  y:50-210
    ],
    green:   { cx: 160, cy: 108, r: 24 },
    bunkers: [],
    boosts: [
      { x: 160, y: 440, r: 14, dx: 0, dy: -0.11 },
      { x: 160, y: 300, r: 14, dx: 0, dy: -0.11 },
      { x: 160, y: 180, r: 14, dx: 0, dy: -0.10 },
    ],
    water: [
      { x: 0,   y: 40, w: 105, h: 510 },
      { x: 215, y: 40, w: 105, h: 510 },
    ],
    trees: [],
    wind: { dx: -0.018, dy: 0, label: 'W 3' },
  },

  // ── FAST LANE ── wide-and-safe west, narrow-and-boosted east. The fast
  // lane's exit spits you at the pin; the slow lane leaves a full wedge in.
  {
    name: 'Fast Lane',
    par: 4,
    tee: { x: 160, y: 530 },
    cup: { x: 160, y: 110 },
    segments: [
      { x: 160, y: 515, w: 250, h: 70  },  // south shore
      { x: 70,  y: 320, w: 80,  h: 320 },  // slow lane
      { x: 255, y: 320, w: 50,  h: 320 },  // fast lane
      { x: 160, y: 120, w: 250, h: 80  },  // green shore
    ],
    green:   { cx: 160, cy: 110, r: 25 },
    bunkers: [
      { cx: 70, cy: 195, r: 14 }, { cx: 72, cy: 242, r: 13 },
    ],
    boosts: [
      { x: 255, y: 420, r: 13, dx: 0, dy: -0.12 },
      { x: 255, y: 320, r: 13, dx: 0, dy: -0.12 },
      { x: 255, y: 220, r: 13, dx: 0, dy: -0.12 },
    ],
    water: [
      { x: 118, y: 165, w: 92, h: 310 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0.012, label: 'N 2' },
  },

  // ── THE ZIPLINE ── round the bend, the corridor conveyors yank your roll
  // east then north — like riding a wire to the high green.
  {
    name: 'The Zipline',
    par: 3,
    tee: { x: 75, y: 510 },
    cup: { x: 250, y: 150 },
    segments: [
      { x: 75,  y: 480, w: 110, h: 140 },  // tee shore    y:410-550
      { x: 160, y: 380, w: 240, h: 60  },  // wire run     y:350-410
      { x: 250, y: 240, w: 70,  h: 220 },  // final climb  y:130-350
    ],
    green:   { cx: 250, cy: 150, r: 23 },
    bunkers: [],
    boosts: [
      { x: 220, y: 380, r: 14, dx: 0.12, dy: 0 },
      { x: 250, y: 320, r: 14, dx: 0,    dy: -0.12 },
    ],
    water: [
      { x: 0,   y: 60,  w: 180, h: 260 },
      { x: 140, y: 440, w: 180, h: 140 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── MOMENTUM ── a double-S where both cross-corridors run on conveyors —
  // keep the ball moving and it never has to stop until the green.
  {
    name: 'Momentum',
    par: 5,
    tee: { x: 245, y: 525 },
    cup: { x: 272, y: 90 },
    segments: [
      { x: 245, y: 470, w: 80,  h: 160 },  // opening leg   y:390-550
      { x: 160, y: 345, w: 250, h: 90  },  // west conveyor y:300-390
      { x: 80,  y: 210, w: 80,  h: 180 },  // north climb   y:120-300
      { x: 170, y: 90,  w: 260, h: 60  },  // east conveyor y:60-120
    ],
    green:   { cx: 272, cy: 90, r: 21 },
    bunkers: [],
    boosts: [
      { x: 220, y: 345, r: 15, dx: -0.12, dy: 0 },
      { x: 140, y: 345, r: 15, dx: -0.12, dy: 0 },
      { x: 100, y: 90,  r: 14, dx: 0.12,  dy: 0 },
      { x: 180, y: 90,  r: 14, dx: 0.12,  dy: 0 },
    ],
    water: [
      { x: 0,   y: 400, w: 160, h: 180 },
      { x: 155, y: 135, w: 165, h: 155 },
    ],
    trees: [],
    wind: { dx: 0, dy: -0.012, label: 'S 2' },
  },

  // ── GRAVITY ASSIST ── a causeway too narrow to stop on links the two
  // shores — its conveyors only help balls already committed to the crossing.
  {
    name: 'Gravity Assist',
    par: 4,
    tee: { x: 160, y: 540 },
    cup: { x: 160, y: 112 },
    segments: [
      { x: 160, y: 530, w: 100, h: 80  },  // tee island   y:490-570
      { x: 160, y: 330, w: 34,  h: 330 },  // causeway     y:165-495
      { x: 160, y: 120, w: 110, h: 90  },  // green island y:75-165
    ],
    green:   { cx: 160, cy: 112, r: 24 },
    bunkers: [],
    boosts: [
      { x: 160, y: 420, r: 13, dx: 0, dy: -0.12 },
      { x: 160, y: 270, r: 13, dx: 0, dy: -0.12 },
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.012, dy: 0, label: 'E 2' },
  },

  // ── FULL THROTTLE ── four pads the whole way home, each guarded by sand
  // offset just enough that a crooked entry gets punished.
  {
    name: 'Full Throttle',
    par: 5,
    tee: { x: 160, y: 525 },
    cup: { x: 160, y: 115 },
    segments: [
      { x: 160, y: 320, w: 96, h: 460 },   // y:90-550
    ],
    green:   { cx: 160, cy: 115, r: 25 },
    bunkers: [
      { cx: 132, cy: 452, r: 13 }, { cx: 190, cy: 372, r: 13 },
      { cx: 130, cy: 292, r: 13 }, { cx: 190, cy: 212, r: 13 },
    ],
    boosts: [
      { x: 160, y: 450, r: 14, dx: 0, dy: -0.12 },
      { x: 160, y: 370, r: 14, dx: 0, dy: -0.12 },
      { x: 160, y: 290, r: 14, dx: 0, dy: -0.12 },
      { x: 160, y: 210, r: 14, dx: 0, dy: -0.12 },
    ],
    water: [
      { x: 0,   y: 80, w: 104, h: 480 },
      { x: 216, y: 80, w: 104, h: 480 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0.024, label: 'N 4' },
  },

  // ── LAUNCH PAD ── the strait is a full driver carry — or feed the pad a
  // rolling ball and let the springboard do the flying.
  {
    name: 'Launch Pad',
    par: 3,
    tee: { x: 160, y: 520 },
    cup: { x: 160, y: 130 },
    segments: [
      { x: 160, y: 490, w: 200, h: 120 },  // south shore y:430-550
      { x: 160, y: 150, w: 200, h: 140 },  // north shore y:80-220
    ],
    green:   { cx: 160, cy: 130, r: 25 },
    bunkers: [],
    bouncers: [{ x: 160, y: 460, r: 15, power: 2.6 }],
    water: [{ x: 0, y: 225, w: 320, h: 200 }],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── POGO PASSAGE ── two straits, two springs — hop, skip, and stick the
  // green. Each pad throws exactly as far as the pace you bring it.
  {
    name: 'Pogo Passage',
    par: 4,
    tee: { x: 160, y: 525 },
    cup: { x: 160, y: 105 },
    segments: [
      { x: 160, y: 505, w: 190, h: 90  },  // south shore
      { x: 160, y: 340, w: 130, h: 80  },  // mid isle
      { x: 160, y: 130, w: 170, h: 140 },  // green shore
    ],
    green:   { cx: 160, cy: 105, r: 25 },
    bunkers: [],
    bouncers: [
      { x: 160, y: 480, r: 14, power: 2.4 },
      { x: 160, y: 340, r: 14, power: 2.4 },
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.012, dy: 0, label: 'E 2' },
  },

  // ── THE CATAPULT ── the big pad on the second stone hurls anything moving
  // clean over the bay — bring pace or fall short into the drink.
  {
    name: 'The Catapult',
    par: 5,
    tee: { x: 70, y: 505 },
    cup: { x: 255, y: 58 },
    segments: [
      { x: 70,  y: 480, w: 120, h: 140 },  // tee shore
      { x: 90,  y: 300, w: 80,  h: 70  },  // catapult stone
      { x: 230, y: 170, w: 100, h: 90  },  // landing terrace
      { x: 255, y: 60,  w: 90,  h: 64 },   // cup shelf
    ],
    green:   { cx: 255, cy: 58, r: 21 },
    bunkers: [],
    bouncers: [{ x: 90, y: 295, r: 15, power: 2.7 }],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: -0.018, dy: 0, label: 'W 3' },
  },

  // ── SPRINGLOADED ── the spring sits a putt away from the tee. How hard you
  // roll into it decides everything about the flight.
  {
    name: 'Springloaded',
    par: 3,
    tee: { x: 160, y: 545 },
    cup: { x: 160, y: 205 },
    segments: [
      { x: 160, y: 535, w: 110, h: 80  },  // tee island
      { x: 160, y: 240, w: 150, h: 130 },  // green island
    ],
    green:   { cx: 160, cy: 205, r: 25 },
    bunkers: [],
    bouncers: [{ x: 160, y: 505, r: 14, power: 2.6 }],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── KANGAROO COURT ── every island has a spring in the middle. Objection
  // overruled: you're bouncing the whole way home.
  {
    name: 'Kangaroo Court',
    par: 4,
    tee: { x: 160, y: 552 },
    cup: { x: 160, y: 100 },
    segments: [
      { x: 160, y: 535, w: 100, h: 74 },   // tee island
      { x: 160, y: 395, w: 90,  h: 64 },   // hop 1
      { x: 160, y: 255, w: 90,  h: 64 },   // hop 2
      { x: 160, y: 110, w: 110, h: 84 },   // cup island
    ],
    green:   { cx: 160, cy: 100, r: 24 },
    bunkers: [],
    bouncers: [
      { x: 160, y: 510, r: 13, power: 2.3 },
      { x: 160, y: 395, r: 13, power: 2.3 },
      { x: 160, y: 255, r: 13, power: 2.3 },
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0, dy: 0.012, label: 'N 2' },
  },

  // ── BOUNCE HOUSE ── a sand belt seals the fairway wall to wall. The house
  // spring clears it — anything rolling gets buried.
  {
    name: 'Bounce House',
    par: 3,
    tee: { x: 160, y: 528 },
    cup: { x: 160, y: 150 },
    segments: [
      { x: 160, y: 330, w: 100, h: 440 },  // y:110-550
    ],
    green:   { cx: 160, cy: 150, r: 24 },
    bunkers: [
      { cx: 122, cy: 300, r: 15 }, { cx: 148, cy: 296, r: 15 },
      { cx: 174, cy: 298, r: 15 }, { cx: 200, cy: 302, r: 15 },
    ],
    bouncers: [{ x: 160, y: 380, r: 14, power: 2.5 }],
    water: [
      { x: 0,   y: 100, w: 102, h: 470 },
      { x: 218, y: 100, w: 102, h: 470 },
    ],
    trees: [],
    wind: { dx: -0.012, dy: 0, label: 'W 2' },
  },

  // ── RICOCHET RIDGE ── a wall-hugging ridge just 56 wide. The mid-ridge
  // spring clears the sand pinch — if your line survives the walls.
  {
    name: 'Ricochet Ridge',
    par: 4,
    tee: { x: 160, y: 522 },
    cup: { x: 160, y: 105 },
    segments: [
      { x: 160, y: 320, w: 56,  h: 460 },  // ridge y:90-550
      { x: 160, y: 110, w: 120, h: 100 },  // summit green y:60-160
    ],
    green:   { cx: 160, cy: 105, r: 24 },
    bunkers: [
      { cx: 135, cy: 240, r: 12 }, { cx: 185, cy: 200, r: 12 },
    ],
    bouncers: [{ x: 160, y: 330, r: 13, power: 2.4 }],
    water: [
      { x: 0,   y: 50, w: 90,  h: 520 },
      { x: 230, y: 50, w: 90,  h: 520 },
    ],
    trees: [],
    wind: { dx: 0.018, dy: 0, label: 'E 3' },
  },

  // ── THE TREBUCHET ── two bays, two war machines. Load each spring with
  // pace and launch the payload downrange.
  {
    name: 'The Trebuchet',
    par: 5,
    tee: { x: 95, y: 520 },
    cup: { x: 225, y: 95 },
    segments: [
      { x: 160, y: 505, w: 180, h: 90  },  // south rampart
      { x: 160, y: 330, w: 110, h: 80  },  // middle bailey
      { x: 160, y: 140, w: 180, h: 160 },  // keep + green
    ],
    green:   { cx: 225, cy: 95, r: 23 },
    bunkers: [],
    bouncers: [
      { x: 160, y: 480, r: 14, power: 2.5 },
      { x: 160, y: 330, r: 14, power: 2.5 },
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0, dy: -0.006, label: 'S 1' },
  },

  // ── SKIP STONE ── five stones skipping across the void, springs on the
  // second and fourth — throw flat and let it skip.
  {
    name: 'Skip Stone',
    par: 5,
    tee: { x: 60, y: 545 },
    cup: { x: 255, y: 58 },
    segments: [
      { x: 60,  y: 545, w: 84, h: 62 },   // tee stone
      { x: 135, y: 410, w: 60, h: 54 },   // skip 1 (spring)
      { x: 210, y: 290, w: 60, h: 54 },   // skip 2
      { x: 280, y: 170, w: 60, h: 54 },   // skip 3 (spring)
      { x: 255, y: 60,  w: 84, h: 62 },   // cup stone
    ],
    green:   { cx: 255, cy: 58, r: 21 },
    bunkers: [],
    bouncers: [
      { x: 135, y: 405, r: 13, power: 2.3 },
      { x: 280, y: 165, r: 13, power: 2.3 },
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.012, dy: 0, label: 'E 2' },
  },

  // ── HALFPIPE HARBOR ── two long piers around a dead-center harbor. The
  // west spring launches clean across the mouth to the pin-side pier.
  {
    name: 'Halfpipe Harbor',
    par: 4,
    tee: { x: 160, y: 520 },
    cup: { x: 245, y: 110 },
    segments: [
      { x: 75,  y: 320, w: 90,  h: 460 },  // west pier  y:90-550
      { x: 245, y: 320, w: 90,  h: 460 },  // east pier  y:90-550
      { x: 160, y: 520, w: 260, h: 60  },  // south quay y:490-550
    ],
    green:   { cx: 245, cy: 110, r: 24 },
    bunkers: [
      { cx: 245, cy: 168, r: 13 },
    ],
    bouncers: [{ x: 75, y: 140, r: 14, power: 2.5 }],
    water: [
      { x: 125, y: 60, w: 70, h: 400 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0.018, label: 'N 3' },
  },

  // ── EJECTOR SEAT ── strapped in at the tee, spring right in front of you.
  // Punch it and eject across the void in one go.
  {
    name: 'Ejector Seat',
    par: 3,
    tee: { x: 160, y: 540 },
    cup: { x: 160, y: 180 },
    segments: [
      { x: 160, y: 520, w: 140, h: 100 },  // cockpit island
      { x: 160, y: 230, w: 190, h: 170 },  // landing zone y:145-315
    ],
    green:   { cx: 160, cy: 180, r: 25 },
    bunkers: [],
    bouncers: [{ x: 160, y: 495, r: 14, power: 2.6 }],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.012, dy: 0, label: 'E 2' },
  },

  // ── GEYSER FIELD ── four geysers dot the fairway — any rolling line hits
  // one eventually and erupts skyward. Plan the landings, not the roll.
  {
    name: 'Geyser Field',
    par: 4,
    tee: { x: 160, y: 522 },
    cup: { x: 160, y: 112 },
    segments: [
      { x: 160, y: 320, w: 110, h: 460 },  // y:90-550
    ],
    green:   { cx: 160, cy: 112, r: 24 },
    bunkers: [],
    bouncers: [
      { x: 130, y: 430, r: 12, power: 2.2 },
      { x: 195, y: 390, r: 12, power: 2.2 },
      { x: 140, y: 300, r: 12, power: 2.2 },
      { x: 190, y: 230, r: 12, power: 2.2 },
    ],
    water: [
      { x: 0,   y: 80, w: 98,  h: 480 },
      { x: 222, y: 80, w: 98,  h: 480 },
    ],
    trees: [],
    wind: { dx: -0.012, dy: 0, label: 'W 2' },
  },

  // ── PINBALL WIZARD ── angled flippers knock your roll side to side up the
  // table, and the bumper near the top pops it airborne. Multiball not included.
  {
    name: 'Pinball Wizard',
    par: 4,
    tee: { x: 160, y: 525 },
    cup: { x: 160, y: 112 },
    segments: [
      { x: 160, y: 320, w: 120, h: 460 },  // y:90-550
    ],
    green:   { cx: 160, cy: 112, r: 25 },
    bunkers: [
      { cx: 118, cy: 480, r: 12 }, { cx: 205, cy: 330, r: 12 },
    ],
    boosts: [
      { x: 120, y: 420, r: 12, dx: 0.08,  dy: -0.08 },
      { x: 200, y: 360, r: 12, dx: -0.08, dy: -0.08 },
      { x: 120, y: 280, r: 12, dx: 0.08,  dy: -0.08 },
    ],
    bouncers: [{ x: 200, y: 220, r: 12, power: 2.2 }],
    water: [
      { x: 0,   y: 80, w: 92,  h: 480 },
      { x: 228, y: 80, w: 92,  h: 480 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── THE CONTRAPTION ── conveyor feeds the portal, portal feeds the cross
  // corridor, and the spring at its end flings you to the finish. All aboard.
  {
    name: 'The Contraption',
    par: 5,
    tee: { x: 80, y: 520 },
    cup: { x: 255, y: 95 },
    segments: [
      { x: 80,  y: 430, w: 80,  h: 240 },  // intake lane   y:310-550
      { x: 195, y: 250, w: 230, h: 64 },   // cross belt    y:218-282
      { x: 255, y: 105, w: 100, h: 110 },  // delivery pad  y:50-160
    ],
    green:   { cx: 255, cy: 95, r: 23 },
    bunkers: [],
    boosts: [
      { x: 80,  y: 360, r: 14, dx: 0,    dy: -0.12 },
      { x: 150, y: 250, r: 14, dx: 0.12, dy: 0 },
    ],
    teleporters: [{ from: { x: 80, y: 330, r: 13 }, to: { x: 120, y: 250 } }],
    bouncers: [{ x: 250, y: 250, r: 13, power: 2.4 }],
    water: [
      { x: 0,   y: 60,  w: 130, h: 200 },
      { x: 100, y: 165, w: 100, h: 50  },
      { x: 190, y: 300, w: 130, h: 250 },
    ],
    trees: [],
    wind: { dx: -0.012, dy: 0, label: 'W 2' },
  },

  // ── CHAOS THEORY ── portal west, spring east, and a crosswind conveyor
  // parked on the green that drags lazy putts past the pin.
  {
    name: 'Chaos Theory',
    par: 4,
    tee: { x: 160, y: 552 },
    cup: { x: 185, y: 125 },
    segments: [
      { x: 160, y: 535, w: 96,  h: 70  },  // tee island
      { x: 78,  y: 350, w: 74,  h: 64  },  // portal stone
      { x: 240, y: 330, w: 74,  h: 64  },  // spring stone
      { x: 160, y: 120, w: 130, h: 100 },  // green island
    ],
    green:   { cx: 185, cy: 125, r: 23 },
    bunkers: [],
    teleporters: [{ from: { x: 78, y: 350, r: 14 }, to: { x: 110, y: 140 } }],
    bouncers: [{ x: 240, y: 325, r: 13, power: 2.4 }],
    boosts: [{ x: 160, y: 95, r: 12, dx: 0.09, dy: 0 }],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── THE FUNHOUSE ── boost in, bounce over the middle — but the shimmering
  // door BEHIND the cup warps overshoots all the way back to the start.
  {
    name: 'The Funhouse',
    par: 3,
    tee: { x: 160, y: 525 },
    cup: { x: 160, y: 180 },
    segments: [
      { x: 160, y: 330, w: 90, h: 440 },   // y:110-550
    ],
    green:   { cx: 160, cy: 180, r: 24 },
    bunkers: [],
    boosts: [{ x: 160, y: 300, r: 14, dx: 0, dy: -0.11 }],
    bouncers: [{ x: 160, y: 220, r: 12, power: 2.2 }],
    teleporters: [{ from: { x: 160, y: 130, r: 13 }, to: { x: 160, y: 470 } }],
    water: [
      { x: 0,   y: 100, w: 108, h: 470 },
      { x: 212, y: 100, w: 108, h: 470 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── MOUSETRAP ── follow the maze to the cheese: conveyors run the cross
  // corridors and a spring vaults the north climb. Snap goes the par.
  {
    name: 'Mousetrap',
    par: 5,
    tee: { x: 75, y: 520 },
    cup: { x: 60, y: 100 },
    segments: [
      { x: 75,  y: 460, w: 70,  h: 180 },  // entry lane   y:370-550
      { x: 160, y: 340, w: 240, h: 60  },  // first belt   y:310-370
      { x: 245, y: 220, w: 70,  h: 180 },  // north climb  y:130-310
      { x: 160, y: 100, w: 240, h: 60  },  // cheese run   y:70-130
    ],
    green:   { cx: 60, cy: 100, r: 21 },
    bunkers: [],
    boosts: [
      { x: 120, y: 340, r: 14, dx: 0.12,  dy: 0 },
      { x: 200, y: 100, r: 14, dx: -0.12, dy: 0 },
    ],
    bouncers: [{ x: 245, y: 270, r: 13, power: 2.3 }],
    water: [
      { x: 0,   y: 150, w: 160, h: 150 },
      { x: 130, y: 400, w: 190, h: 150 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0.012, label: 'N 2' },
  },

  // ── PERPETUAL MOTION ── a ring of fairway with a moated core. Roll the
  // bottom door, chain the core's second door, and pop out on the top belt
  // that carries you to the pin.
  {
    name: 'Perpetual Motion',
    par: 4,
    tee: { x: 60, y: 480 },
    cup: { x: 270, y: 120 },
    segments: [
      { x: 160, y: 480, w: 250, h: 60 },   // bottom run  y:450-510
      { x: 65,  y: 300, w: 80,  h: 420 },  // west lane   y:90-510
      { x: 255, y: 300, w: 80,  h: 420 },  // east lane   y:90-510
      { x: 160, y: 120, w: 250, h: 60 },   // top run     y:90-150
      { x: 160, y: 300, w: 60,  h: 60 },   // moated core
    ],
    green:   { cx: 270, cy: 120, r: 20 },
    bunkers: [],
    teleporters: [
      { from: { x: 200, y: 480, r: 14 }, to: { x: 160, y: 312 } },
      { from: { x: 160, y: 285, r: 12 }, to: { x: 160, y: 120 } },
    ],
    boosts: [
      { x: 120, y: 120, r: 13, dx: 0.11, dy: 0 },
      { x: 200, y: 120, r: 13, dx: 0.11, dy: 0 },
    ],
    water: [
      { x: 112, y: 158, w: 96, h: 105 },
      { x: 112, y: 338, w: 96, h: 105 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },

  // ── WARP SPEED ── gate to the high plateau, then a diagonal conveyor
  // slings you at the summit shelf. Engage.
  {
    name: 'Warp Speed',
    par: 5,
    tee: { x: 160, y: 545 },
    cup: { x: 252, y: 110 },
    segments: [
      { x: 160, y: 530, w: 110, h: 80 },            // tee island
      { x: 160, y: 360, w: 80,  h: 64 },            // gate stone
      { x: 80,  y: 210, w: 90,  h: 80, elev: 14 },  // high plateau
      { x: 240, y: 120, w: 110, h: 90, elev: 26 },  // summit shelf
    ],
    green:   { cx: 252, cy: 110, r: 22 },
    bunkers: [],
    teleporters: [{ from: { x: 160, y: 360, r: 14 }, to: { x: 80, y: 222 } }],
    boosts: [{ x: 80, y: 195, r: 13, dx: 0.11, dy: -0.05 }],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.018, dy: 0, label: 'E 3' },
  },

  // ── RUBE'S RUNWAY ── two conveyors wind the spring up to full speed, the
  // spring supplies the flight — a machine that plays the hole for you,
  // if you just start it right.
  {
    name: "Rube's Runway",
    par: 4,
    tee: { x: 160, y: 530 },
    cup: { x: 160, y: 110 },
    segments: [
      { x: 160, y: 430, w: 90,  h: 240 },  // runway y:310-550
      { x: 160, y: 120, w: 150, h: 130 },  // green terrace y:55-185
    ],
    green:   { cx: 160, cy: 110, r: 25 },
    bunkers: [],
    boosts: [
      { x: 160, y: 470, r: 14, dx: 0, dy: -0.12 },
      { x: 160, y: 400, r: 14, dx: 0, dy: -0.12 },
    ],
    bouncers: [{ x: 160, y: 330, r: 14, power: 2.6 }],
    water: [
      { x: 0, y: 190, w: 320, h: 115 },
      { x: 0, y: 320, w: 100, h: 250 },
      { x: 220, y: 320, w: 100, h: 250 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0.012, label: 'N 2' },
  },

  // ── CIRCUS MAXIMUS ── the full three-ring show: a door to the spring
  // island, a spring to the top tier, and conveyors everywhere between.
  {
    name: 'Circus Maximus',
    par: 5,
    tee: { x: 60, y: 500 },
    cup: { x: 270, y: 155 },
    segments: [
      { x: 160, y: 500, w: 270, h: 80  },  // south ring  y:460-540
      { x: 65,  y: 330, w: 80,  h: 260 },  // west ring   y:200-460
      { x: 160, y: 160, w: 270, h: 80  },  // north ring  y:120-200
      { x: 255, y: 330, w: 70,  h: 120 },  // spring isle y:270-390
    ],
    green:   { cx: 270, cy: 158, r: 20 },
    bunkers: [],
    teleporters: [{ from: { x: 255, y: 500, r: 14 }, to: { x: 255, y: 360 } }],
    bouncers: [{ x: 255, y: 300, r: 13, power: 2.4 }],
    boosts: [
      { x: 65,  y: 400, r: 14, dx: 0,    dy: -0.12 },
      { x: 65,  y: 280, r: 14, dx: 0,    dy: -0.12 },
      { x: 120, y: 160, r: 14, dx: 0.11, dy: 0 },
    ],
    water: [
      { x: 120, y: 225, w: 90, h: 210 },
    ],
    trees: [],
    wind: { dx: -0.012, dy: 0, label: 'W 2' },
  },

  // ── DOUBLE JUMP ── land the first spring, and it feeds the second — a
  // true platformer combo, two mid-airs to the green.
  {
    name: 'Double Jump',
    par: 4,
    tee: { x: 160, y: 555 },
    cup: { x: 160, y: 85 },
    segments: [
      { x: 160, y: 540, w: 110, h: 70 },   // tee island
      { x: 160, y: 380, w: 80,  h: 60 },   // jump 1
      { x: 160, y: 230, w: 80,  h: 60 },   // jump 2
      { x: 160, y: 90,  w: 120, h: 90 },   // green island
    ],
    green:   { cx: 160, cy: 85, r: 24 },
    bunkers: [],
    bouncers: [
      { x: 160, y: 378, r: 13, power: 2.5 },
      { x: 160, y: 228, r: 13, power: 2.5 },
    ],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0.012, dy: 0, label: 'E 2' },
  },

  // ── THE GRAND MACHINE ── the expansion's finale: hop in, warp to the belt,
  // ride it into the spring, and fly out the other end onto the green.
  {
    name: 'The Grand Machine',
    par: 5,
    tee: { x: 75, y: 552 },
    cup: { x: 255, y: 100 },
    segments: [
      { x: 75,  y: 535, w: 100, h: 74 },   // intake island
      { x: 75,  y: 375, w: 74,  h: 60 },   // warp stone
      { x: 160, y: 260, w: 220, h: 64 },   // conveyor belt x:50-270
      { x: 255, y: 110, w: 110, h: 100 },  // output green
    ],
    green:   { cx: 255, cy: 100, r: 23 },
    bunkers: [],
    teleporters: [{ from: { x: 75, y: 375, r: 14 }, to: { x: 90, y: 260 } }],
    boosts: [
      { x: 140, y: 260, r: 13, dx: 0.12, dy: 0 },
      { x: 210, y: 260, r: 13, dx: 0.12, dy: 0 },
    ],
    bouncers: [{ x: 255, y: 260, r: 13, power: 2.5 }],
    water: [{ x: 0, y: 0, w: 320, h: 580 }],
    trees: [],
    wind: { dx: 0, dy: -0.006, label: 'S 1' },
  },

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

  // ═════════════════════════ EXPANSION POOL ════════════════════════════════
  // Laid out procedurally from five archetypes (straight lane, dogleg,
  // island chain, water carry, gadget lane) and then filtered against the
  // exact rules courses.test.js enforces — par-scaled length, cup out of
  // one-shot range on par 4+, islands either joined or >= 24 apart with every
  // hop inside driver carry, pads on solid ground. Anything that failed was
  // discarded rather than hand-patched, so every hole here is known-playable.
  {
    name: 'Amber Ridge',
    par: 3,
    tee:  { x: 191, y: 508 },
    cup:  { x: 168, y: 173 },
    segments: [
      { x: 179, y: 336, w: 118, h: 404 },
    ],
    green:   { cx: 168, cy: 173, r: 28 },
    bunkers: [
      { cx: 137, cy: 227, r: 13 },
      { cx: 193, cy: 226, r: 12 },
    ],
    water: [],
    trees: [
      { cx: 74, cy: 233, r: 44 },
      { cx: 285, cy: 233, r: 44 },
      { cx: 74, cy: 448, r: 42 },
      { cx: 285, cy: 448, r: 42 },
    ],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },
  {
    name: 'Broken Spoke',
    par: 4,
    tee:  { x: 191, y: 508 },
    cup:  { x: 225, y: 73 },
    segments: [
      { x: 191, y: 508, w: 76, h: 70 },
      { x: 154, y: 363, w: 78, h: 75 },
      { x: 202, y: 218, w: 83, h: 67 },
      { x: 225, y: 73, w: 84, h: 76 },
    ],
    green:   { cx: 225, cy: 73, r: 26 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0.014, label: 'S 2' },
  },
  {
    name: 'Cobalt Cove',
    par: 5,
    tee:  { x: 149, y: 508 },
    cup:  { x: 179, y: 58 },
    segments: [
      { x: 149, y: 508, w: 76, h: 70 },
      { x: 122, y: 396, w: 80, h: 72 },
      { x: 176, y: 283, w: 66, h: 59 },
      { x: 147, y: 171, w: 65, h: 72 },
      { x: 179, y: 58, w: 84, h: 76 },
    ],
    green:   { cx: 179, cy: 58, r: 26 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0.01, dy: 0.01, label: 'SE 2' },
  },
  {
    name: 'Dust Devil',
    par: 3,
    tee:  { x: 122, y: 505 },
    cup:  { x: 141, y: 205 },
    segments: [
      { x: 131, y: 456, w: 137, h: 162 },
      { x: 131, y: 249, w: 137, h: 172 },
    ],
    green:   { cx: 141, cy: 205, r: 25 },
    bunkers: [
      { cx: 171, cy: 249, r: 13 },
    ],
    water: [
      { x: 49, y: 336, w: 165, h: 39 },
    ],
    trees: [
      { cx: 15, cy: 355, r: 44 },
      { cx: 248, cy: 355, r: 44 },
    ],
    wind: { dx: 0.01, dy: 0.01, label: 'SE 2' },
  },
  {
    name: 'Ember Isle',
    par: 4,
    tee:  { x: 152, y: 517 },
    cup:  { x: 176, y: 140 },
    segments: [
      { x: 164, y: 323, w: 115, h: 446 },
    ],
    green:   { cx: 176, cy: 140, r: 32 },
    bunkers: [
      { cx: 146, cy: 208, r: 17 },
      { cx: 207, cy: 184, r: 14 },
    ],
    water: [],
    trees: [
      { cx: 60, cy: 200, r: 44 },
      { cx: 267, cy: 200, r: 44 },
      { cx: 60, cy: 457, r: 42 },
      { cx: 267, cy: 457, r: 42 },
    ],
    bouncers: [{ x: 198, y: 420, r: 16, power: 0.95 }],
    wind: { dx: 0.01, dy: 0.01, label: 'SE 2' },
  },
  {
    name: 'Frostbite',
    par: 5,
    tee:  { x: 133, y: 508 },
    cup:  { x: 141, y: 58 },
    segments: [
      { x: 133, y: 508, w: 76, h: 70 },
      { x: 173, y: 396, w: 75, h: 71 },
      { x: 139, y: 283, w: 72, h: 71 },
      { x: 122, y: 171, w: 66, h: 59 },
      { x: 141, y: 58, w: 84, h: 76 },
    ],
    green:   { cx: 141, cy: 58, r: 26 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0.014, label: 'S 2' },
  },
  {
    name: 'Gale Gully',
    par: 3,
    tee:  { x: 207, y: 514 },
    cup:  { x: 79, y: 236 },
    segments: [
      { x: 207, y: 390, w: 94, h: 349 },
      { x: 143, y: 236, w: 223, h: 94 },
    ],
    green:   { cx: 79, cy: 236, r: 24 },
    bunkers: [
      { cx: 113, cy: 258, r: 12 },
    ],
    water: [],
    trees: [
      { cx: 267, cy: 326, r: 46 },
      { cx: 24, cy: 181, r: 42 },
    ],
    wind: { dx: 0, dy: 0.014, label: 'S 2' },
  },
  {
    name: 'Hushed Hollow',
    par: 4,
    tee:  { x: 170, y: 508 },
    cup:  { x: 168, y: 104 },
    segments: [
      { x: 170, y: 508, w: 76, h: 70 },
      { x: 145, y: 373, w: 85, h: 63 },
      { x: 129, y: 238, w: 70, h: 73 },
      { x: 168, y: 104, w: 84, h: 76 },
    ],
    green:   { cx: 168, cy: 104, r: 26 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.012, dy: 0, label: 'W 2' },
  },
  {
    name: 'Iron Inlet',
    par: 5,
    tee:  { x: 135, y: 505 },
    cup:  { x: 135, y: 65 },
    segments: [
      { x: 135, y: 422, w: 113, h: 231 },
      { x: 135, y: 144, w: 113, h: 241 },
    ],
    green:   { cx: 135, cy: 65, r: 28 },
    bunkers: [
      { cx: 165, cy: 109, r: 13 },
    ],
    water: [
      { x: 64, y: 264, w: 141, h: 42 },
    ],
    trees: [
      { cx: 30, cy: 285, r: 44 },
      { cx: 240, cy: 285, r: 44 },
    ],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },
  {
    name: 'Jade Jetty',
    par: 3,
    tee:  { x: 161, y: 501 },
    cup:  { x: 156, y: 189 },
    segments: [
      { x: 159, y: 340, w: 124, h: 382 },
    ],
    green:   { cx: 156, cy: 189, r: 31 },
    bunkers: [
      { cx: 125, cy: 245, r: 17 },
      { cx: 182, cy: 248, r: 16 },
    ],
    water: [],
    trees: [
      { cx: 51, cy: 249, r: 44 },
      { cx: 266, cy: 249, r: 44 },
      { cx: 51, cy: 441, r: 42 },
      { cx: 266, cy: 441, r: 42 },
    ],
    bouncers: [{ x: 175, y: 323, r: 16, power: 1.12 }],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },
  {
    name: 'Kettle Keep',
    par: 4,
    tee:  { x: 139, y: 502 },
    cup:  { x: 164, y: 112 },
    segments: [
      { x: 151, y: 302, w: 91, h: 460 },
    ],
    green:   { cx: 164, cy: 112, r: 29 },
    bunkers: [
      { cx: 141, cy: 186, r: 13 },
      { cx: 187, cy: 168, r: 14 },
    ],
    water: [],
    trees: [
      { cx: 60, cy: 172, r: 44 },
      { cx: 243, cy: 172, r: 44 },
      { cx: 60, cy: 442, r: 42 },
      { cx: 243, cy: 442, r: 42 },
    ],
    wind: { dx: 0.02, dy: 0, label: 'E 3' },
  },
  {
    name: 'Lonesome Ledge',
    par: 5,
    tee:  { x: 156, y: 508 },
    cup:  { x: 148, y: 58 },
    segments: [
      { x: 156, y: 508, w: 76, h: 70 },
      { x: 138, y: 396, w: 83, h: 76 },
      { x: 185, y: 283, w: 69, h: 59 },
      { x: 142, y: 171, w: 77, h: 80 },
      { x: 148, y: 58, w: 84, h: 76 },
    ],
    green:   { cx: 148, cy: 58, r: 26 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.014, dy: -0.008, label: 'NW 2' },
  },
  {
    name: 'Moonlit Mire',
    par: 3,
    tee:  { x: 174, y: 508 },
    cup:  { x: 218, y: 196 },
    segments: [
      { x: 174, y: 508, w: 76, h: 70 },
      { x: 199, y: 352, w: 79, h: 63 },
      { x: 218, y: 196, w: 84, h: 76 },
    ],
    green:   { cx: 218, cy: 196, r: 26 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },
  {
    name: 'Nettle Narrows',
    par: 4,
    tee:  { x: 200, y: 505 },
    cup:  { x: 215, y: 127 },
    segments: [
      { x: 208, y: 439, w: 114, h: 196 },
      { x: 208, y: 188, w: 114, h: 206 },
    ],
    green:   { cx: 215, cy: 127, r: 27 },
    bunkers: [
      { cx: 245, cy: 171, r: 13 },
    ],
    water: [
      { x: 137, y: 291, w: 142, h: 51 },
    ],
    trees: [
      { cx: 103, cy: 316, r: 44 },
      { cx: 313, cy: 316, r: 44 },
    ],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },
  {
    name: 'Otter Overlook',
    par: 5,
    tee:  { x: 199, y: 508 },
    cup:  { x: 157, y: 58 },
    segments: [
      { x: 199, y: 508, w: 76, h: 70 },
      { x: 183, y: 396, w: 71, h: 69 },
      { x: 211, y: 283, w: 72, h: 68 },
      { x: 182, y: 171, w: 87, h: 78 },
      { x: 157, y: 58, w: 84, h: 76 },
    ],
    green:   { cx: 157, cy: 58, r: 26 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0.01, dy: 0.01, label: 'SE 2' },
  },
  {
    name: 'Pebble Point',
    par: 3,
    tee:  { x: 171, y: 504 },
    cup:  { x: 197, y: 215 },
    segments: [
      { x: 184, y: 354, w: 128, h: 359 },
    ],
    green:   { cx: 197, cy: 215, r: 32 },
    bunkers: [
      { cx: 174, cy: 285, r: 13 },
      { cx: 224, cy: 259, r: 18 },
    ],
    water: [],
    trees: [
      { cx: 74, cy: 275, r: 44 },
      { cx: 294, cy: 275, r: 44 },
      { cx: 74, cy: 444, r: 42 },
      { cx: 294, cy: 444, r: 42 },
    ],
    wind: { dx: 0.012, dy: 0, label: 'E 2' },
  },
  {
    name: 'Quarry Quill',
    par: 4,
    tee:  { x: 88, y: 515 },
    cup:  { x: 248, y: 212 },
    segments: [
      { x: 88, y: 379, w: 81, h: 374 },
      { x: 168, y: 212, w: 241, h: 81 },
    ],
    green:   { cx: 248, cy: 212, r: 23 },
    bunkers: [
      { cx: 214, cy: 234, r: 15 },
    ],
    water: [],
    trees: [
      { cx: 28, cy: 302, r: 46 },
      { cx: 303, cy: 157, r: 42 },
    ],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },
  {
    name: 'Rusted Reef',
    par: 5,
    tee:  { x: 181, y: 508 },
    cup:  { x: 139, y: 58 },
    segments: [
      { x: 181, y: 508, w: 76, h: 70 },
      { x: 171, y: 396, w: 72, h: 75 },
      { x: 200, y: 283, w: 71, h: 70 },
      { x: 169, y: 171, w: 64, h: 66 },
      { x: 139, y: 58, w: 84, h: 76 },
    ],
    green:   { cx: 139, cy: 58, r: 26 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },
  {
    name: 'Saltwind',
    par: 3,
    tee:  { x: 198, y: 505 },
    cup:  { x: 226, y: 189 },
    segments: [
      { x: 212, y: 451, w: 110, h: 171 },
      { x: 212, y: 237, w: 110, h: 181 },
    ],
    green:   { cx: 226, cy: 189, r: 34 },
    bunkers: [
      { cx: 256, cy: 233, r: 13 },
    ],
    water: [
      { x: 143, y: 328, w: 138, h: 38 },
    ],
    trees: [
      { cx: 109, cy: 347, r: 44 },
      { cx: 315, cy: 347, r: 44 },
    ],
    wind: { dx: 0, dy: 0.014, label: 'S 2' },
  },
  {
    name: 'Thistle Throw',
    par: 4,
    tee:  { x: 180, y: 501 },
    cup:  { x: 183, y: 124 },
    segments: [
      { x: 181, y: 308, w: 134, h: 447 },
    ],
    green:   { cx: 183, cy: 124, r: 35 },
    bunkers: [
      { cx: 157, cy: 179, r: 13 },
      { cx: 207, cy: 185, r: 16 },
    ],
    water: [],
    trees: [
      { cx: 68, cy: 184, r: 44 },
      { cx: 294, cy: 184, r: 44 },
      { cx: 68, cy: 441, r: 42 },
      { cx: 294, cy: 441, r: 42 },
    ],
    teleporters: [{ from: { x: 200, y: 407, r: 16 }, to: { x: 181, y: 184 } }],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },
  {
    name: 'Umbra Uplands',
    par: 5,
    tee:  { x: 139, y: 508 },
    cup:  { x: 143, y: 58 },
    segments: [
      { x: 139, y: 508, w: 76, h: 70 },
      { x: 125, y: 396, w: 83, h: 68 },
      { x: 170, y: 283, w: 63, h: 69 },
      { x: 156, y: 171, w: 76, h: 59 },
      { x: 143, y: 58, w: 84, h: 76 },
    ],
    green:   { cx: 143, cy: 58, r: 26 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },
  {
    name: 'Verdant Vault',
    par: 3,
    tee:  { x: 108, y: 511 },
    cup:  { x: 255, y: 181 },
    segments: [
      { x: 108, y: 361, w: 82, h: 400 },
      { x: 182, y: 181, w: 229, h: 82 },
    ],
    green:   { cx: 255, cy: 181, r: 31 },
    bunkers: [
      { cx: 221, cy: 203, r: 11 },
    ],
    water: [],
    trees: [
      { cx: 48, cy: 271, r: 46 },
      { cx: 310, cy: 126, r: 42 },
    ],
    wind: { dx: -0.01, dy: 0.01, label: 'SW 2' },
  },
  {
    name: 'Whispering Well',
    par: 4,
    tee:  { x: 174, y: 508 },
    cup:  { x: 194, y: 86 },
    segments: [
      { x: 174, y: 508, w: 76, h: 70 },
      { x: 140, y: 367, w: 82, h: 64 },
      { x: 173, y: 227, w: 85, h: 66 },
      { x: 194, y: 86, w: 84, h: 76 },
    ],
    green:   { cx: 194, cy: 86, r: 26 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.01, dy: 0.01, label: 'SW 2' },
  },
  {
    name: 'Yonder Yard',
    par: 5,
    tee:  { x: 186, y: 510 },
    cup:  { x: 192, y: 83 },
    segments: [
      { x: 189, y: 292, w: 118, h: 497 },
    ],
    green:   { cx: 192, cy: 83, r: 30 },
    bunkers: [
      { cx: 163, cy: 144, r: 16 },
      { cx: 221, cy: 136, r: 14 },
    ],
    water: [],
    trees: [
      { cx: 84, cy: 143, r: 44 },
      { cx: 294, cy: 143, r: 44 },
      { cx: 84, cy: 450, r: 42 },
      { cx: 294, cy: 450, r: 42 },
    ],
    bouncers: [{ x: 195, y: 391, r: 16, power: 1 }],
    wind: { dx: -0.01, dy: 0.01, label: 'SW 2' },
  },
  {
    name: 'Zephyr Zone',
    par: 3,
    tee:  { x: 164, y: 514 },
    cup:  { x: 128, y: 227 },
    segments: [
      { x: 146, y: 365, w: 76, h: 358 },
    ],
    green:   { cx: 128, cy: 227, r: 33 },
    bunkers: [
      { cx: 97, cy: 290, r: 15 },
      { cx: 154, cy: 268, r: 12 },
    ],
    water: [],
    trees: [
      { cx: 62, cy: 287, r: 44 },
      { cx: 230, cy: 287, r: 44 },
      { cx: 62, cy: 454, r: 42 },
      { cx: 230, cy: 454, r: 42 },
    ],
    bouncers: [{ x: 152, y: 393, r: 16, power: 1.36 }],
    wind: { dx: 0.012, dy: 0, label: 'E 2' },
  },
  {
    name: 'Anchor Arm',
    par: 4,
    tee:  { x: 126, y: 508 },
    cup:  { x: 133, y: 104 },
    segments: [
      { x: 129, y: 301, w: 87, h: 474 },
    ],
    green:   { cx: 133, cy: 104, r: 32 },
    bunkers: [
      { cx: 107, cy: 157, r: 15 },
      { cx: 165, cy: 161, r: 16 },
    ],
    water: [],
    trees: [
      { cx: 40, cy: 164, r: 44 },
      { cx: 219, cy: 164, r: 44 },
      { cx: 40, cy: 448, r: 42 },
      { cx: 219, cy: 448, r: 42 },
    ],
    wind: { dx: -0.014, dy: -0.008, label: 'NW 2' },
  },
  {
    name: 'Bitter Bend',
    par: 5,
    tee:  { x: 120, y: 508 },
    cup:  { x: 131, y: 58 },
    segments: [
      { x: 120, y: 508, w: 76, h: 70 },
      { x: 78, y: 396, w: 66, h: 65 },
      { x: 104, y: 283, w: 71, h: 78 },
      { x: 152, y: 171, w: 66, h: 69 },
      { x: 131, y: 58, w: 84, h: 76 },
    ],
    green:   { cx: 131, cy: 58, r: 26 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.014, dy: -0.008, label: 'NW 2' },
  },
  {
    name: 'Crescent Crag',
    par: 3,
    tee:  { x: 184, y: 508 },
    cup:  { x: 141, y: 178 },
    segments: [
      { x: 184, y: 508, w: 76, h: 70 },
      { x: 217, y: 343, w: 88, h: 70 },
      { x: 141, y: 178, w: 84, h: 76 },
    ],
    green:   { cx: 141, cy: 178, r: 26 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0.02, dy: 0, label: 'E 3' },
  },
  {
    name: 'Driftpost',
    par: 4,
    tee:  { x: 190, y: 505 },
    cup:  { x: 195, y: 97 },
    segments: [
      { x: 192, y: 429, w: 109, h: 216 },
      { x: 192, y: 168, w: 109, h: 226 },
    ],
    green:   { cx: 195, cy: 97, r: 34 },
    bunkers: [
      { cx: 225, cy: 141, r: 13 },
    ],
    water: [
      { x: 124, y: 281, w: 137, h: 40 },
    ],
    trees: [
      { cx: 90, cy: 301, r: 44 },
      { cx: 295, cy: 301, r: 44 },
    ],
    wind: { dx: -0.012, dy: 0, label: 'W 2' },
  },
  {
    name: 'Eagle Eyot',
    par: 5,
    tee:  { x: 179, y: 508 },
    cup:  { x: 208, y: 59 },
    segments: [
      { x: 179, y: 508, w: 76, h: 70 },
      { x: 218, y: 396, w: 70, h: 73 },
      { x: 141, y: 283, w: 69, h: 62 },
      { x: 198, y: 171, w: 64, h: 69 },
      { x: 208, y: 59, w: 84, h: 76 },
    ],
    green:   { cx: 208, cy: 59, r: 26 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.012, dy: 0, label: 'W 2' },
  },
  {
    name: 'Fallow Flats',
    par: 3,
    tee:  { x: 200, y: 513 },
    cup:  { x: 240, y: 211 },
    segments: [
      { x: 220, y: 357, w: 87, h: 372 },
    ],
    green:   { cx: 240, cy: 211, r: 35 },
    bunkers: [
      { cx: 215, cy: 266, r: 15 },
      { cx: 261, cy: 267, r: 16 },
    ],
    water: [],
    trees: [
      { cx: 130, cy: 271, r: 44 },
      { cx: 309, cy: 271, r: 44 },
      { cx: 130, cy: 453, r: 42 },
      { cx: 309, cy: 453, r: 42 },
    ],
    wind: { dx: -0.012, dy: 0, label: 'W 2' },
  },
  {
    name: 'Gilded Gorge',
    par: 4,
    tee:  { x: 143, y: 508 },
    cup:  { x: 162, y: 86 },
    segments: [
      { x: 143, y: 508, w: 76, h: 70 },
      { x: 160, y: 367, w: 64, h: 66 },
      { x: 121, y: 227, w: 70, h: 77 },
      { x: 162, y: 86, w: 84, h: 76 },
    ],
    green:   { cx: 162, cy: 86, r: 26 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },
  {
    name: 'Hollowreach',
    par: 5,
    tee:  { x: 129, y: 508 },
    cup:  { x: 120, y: 68 },
    segments: [
      { x: 129, y: 508, w: 76, h: 70 },
      { x: 123, y: 398, w: 82, h: 60 },
      { x: 167, y: 288, w: 76, h: 65 },
      { x: 115, y: 178, w: 88, h: 70 },
      { x: 120, y: 68, w: 84, h: 76 },
    ],
    green:   { cx: 120, cy: 68, r: 26 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },
  {
    name: 'Inkwell',
    par: 3,
    tee:  { x: 157, y: 505 },
    cup:  { x: 173, y: 194 },
    segments: [
      { x: 165, y: 456, w: 124, h: 162 },
      { x: 165, y: 238, w: 124, h: 172 },
    ],
    green:   { cx: 173, cy: 194, r: 26 },
    bunkers: [
      { cx: 203, cy: 238, r: 13 },
    ],
    water: [
      { x: 89, y: 324, w: 152, h: 52 },
    ],
    trees: [
      { cx: 55, cy: 350, r: 44 },
      { cx: 275, cy: 350, r: 44 },
    ],
    wind: { dx: 0.02, dy: 0, label: 'E 3' },
  },
  {
    name: 'Jackdaw Jetty',
    par: 4,
    tee:  { x: 170, y: 505 },
    cup:  { x: 171, y: 87 },
    segments: [
      { x: 171, y: 291, w: 119, h: 488 },
    ],
    green:   { cx: 171, cy: 87, r: 26 },
    bunkers: [
      { cx: 143, cy: 162, r: 17 },
      { cx: 198, cy: 151, r: 18 },
    ],
    water: [],
    trees: [
      { cx: 65, cy: 147, r: 44 },
      { cx: 276, cy: 147, r: 44 },
      { cx: 65, cy: 445, r: 42 },
      { cx: 276, cy: 445, r: 42 },
    ],
    teleporters: [{ from: { x: 185, y: 364, r: 16 }, to: { x: 171, y: 147 } }],
    wind: { dx: 0.012, dy: 0, label: 'E 2' },
  },
  {
    name: 'Kingfisher Key',
    par: 5,
    tee:  { x: 155, y: 508 },
    cup:  { x: 170, y: 59 },
    segments: [
      { x: 155, y: 508, w: 76, h: 70 },
      { x: 162, y: 396, w: 80, h: 69 },
      { x: 145, y: 284, w: 82, h: 77 },
      { x: 182, y: 171, w: 75, h: 73 },
      { x: 170, y: 59, w: 84, h: 76 },
    ],
    green:   { cx: 170, cy: 59, r: 26 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },
  {
    name: 'Lichen Loop',
    par: 3,
    tee:  { x: 110, y: 517 },
    cup:  { x: 269, y: 184 },
    segments: [
      { x: 110, y: 365, w: 85, h: 403 },
      { x: 190, y: 184, w: 245, h: 85 },
    ],
    green:   { cx: 269, cy: 184, r: 31 },
    bunkers: [
      { cx: 235, cy: 206, r: 16 },
    ],
    water: [],
    trees: [
      { cx: 50, cy: 274, r: 46 },
      { cx: 324, cy: 129, r: 42 },
    ],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },
  {
    name: 'Marrow Marsh',
    par: 4,
    tee:  { x: 123, y: 508 },
    cup:  { x: 103, y: 71 },
    segments: [
      { x: 123, y: 508, w: 76, h: 70 },
      { x: 124, y: 362, w: 66, h: 79 },
      { x: 92, y: 216, w: 87, h: 74 },
      { x: 103, y: 71, w: 84, h: 76 },
    ],
    green:   { cx: 103, cy: 71, r: 26 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.02, dy: 0, label: 'W 3' },
  },
  {
    name: 'Nightjar Neck',
    par: 5,
    tee:  { x: 127, y: 505 },
    cup:  { x: 84, y: 83 },
    segments: [
      { x: 106, y: 289, w: 122, h: 493 },
    ],
    green:   { cx: 84, cy: 83, r: 29 },
    bunkers: [
      { cx: 57, cy: 140, r: 13 },
      { cx: 114, cy: 143, r: 12 },
    ],
    water: [],
    trees: [
      { cx: -1, cy: 143, r: 44 },
      { cx: 213, cy: 143, r: 44 },
      { cx: -1, cy: 445, r: 42 },
      { cx: 213, cy: 445, r: 42 },
    ],
    bouncers: [{ x: 121, y: 328, r: 16, power: 1.3 }],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },
  {
    name: 'Opal Outcrop',
    par: 3,
    tee:  { x: 146, y: 510 },
    cup:  { x: 167, y: 224 },
    segments: [
      { x: 157, y: 362, w: 128, h: 356 },
    ],
    green:   { cx: 167, cy: 224, r: 32 },
    bunkers: [
      { cx: 135, cy: 299, r: 13 },
      { cx: 194, cy: 276, r: 12 },
    ],
    water: [],
    trees: [
      { cx: 46, cy: 284, r: 44 },
      { cx: 267, cy: 284, r: 44 },
      { cx: 46, cy: 450, r: 42 },
      { cx: 267, cy: 450, r: 42 },
    ],
    teleporters: [{ from: { x: 192, y: 380, r: 16 }, to: { x: 157, y: 284 } }],
    wind: { dx: 0.014, dy: -0.008, label: 'NE 2' },
  },
  {
    name: 'Palisade',
    par: 4,
    tee:  { x: 199, y: 515 },
    cup:  { x: 211, y: 147 },
    segments: [
      { x: 205, y: 326, w: 127, h: 438 },
    ],
    green:   { cx: 211, cy: 147, r: 35 },
    bunkers: [
      { cx: 189, cy: 203, r: 14 },
      { cx: 236, cy: 194, r: 16 },
    ],
    water: [],
    trees: [
      { cx: 96, cy: 207, r: 44 },
      { cx: 314, cy: 207, r: 44 },
      { cx: 96, cy: 455, r: 42 },
      { cx: 314, cy: 455, r: 42 },
    ],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },
  {
    name: 'Quiet Quarter',
    par: 5,
    tee:  { x: 187, y: 508 },
    cup:  { x: 196, y: 58 },
    segments: [
      { x: 187, y: 508, w: 76, h: 70 },
      { x: 209, y: 396, w: 74, h: 75 },
      { x: 146, y: 283, w: 65, h: 65 },
      { x: 147, y: 171, w: 87, h: 69 },
      { x: 196, y: 58, w: 84, h: 76 },
    ],
    green:   { cx: 196, cy: 58, r: 26 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0.014, label: 'S 2' },
  },
  {
    name: 'Ravens Rest',
    par: 3,
    tee:  { x: 142, y: 508 },
    cup:  { x: 143, y: 155 },
    segments: [
      { x: 142, y: 508, w: 76, h: 70 },
      { x: 175, y: 331, w: 67, h: 68 },
      { x: 143, y: 155, w: 84, h: 76 },
    ],
    green:   { cx: 143, cy: 155, r: 26 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0.012, dy: 0, label: 'E 2' },
  },
  {
    name: 'Shalebank',
    par: 4,
    tee:  { x: 145, y: 505 },
    cup:  { x: 114, y: 129 },
    segments: [
      { x: 129, y: 439, w: 100, h: 195 },
      { x: 129, y: 190, w: 100, h: 205 },
    ],
    green:   { cx: 114, cy: 129, r: 31 },
    bunkers: [
      { cx: 144, cy: 173, r: 13 },
    ],
    water: [
      { x: 65, y: 293, w: 128, h: 49 },
    ],
    trees: [
      { cx: 31, cy: 317, r: 44 },
      { cx: 227, cy: 317, r: 44 },
    ],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },
  {
    name: 'Tidewrack',
    par: 5,
    tee:  { x: 125, y: 518 },
    cup:  { x: 122, y: 75 },
    segments: [
      { x: 124, y: 291, w: 124, h: 512 },
    ],
    green:   { cx: 122, cy: 75, r: 34 },
    bunkers: [
      { cx: 99, cy: 142, r: 17 },
      { cx: 150, cy: 137, r: 15 },
    ],
    water: [],
    trees: [
      { cx: 16, cy: 135, r: 44 },
      { cx: 232, cy: 135, r: 44 },
      { cx: 16, cy: 458, r: 42 },
      { cx: 232, cy: 458, r: 42 },
    ],
    bouncers: [{ x: 133, y: 413, r: 16, power: 1.17 }],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },
  {
    name: 'Undertow',
    par: 3,
    tee:  { x: 124, y: 511 },
    cup:  { x: 152, y: 193 },
    segments: [
      { x: 138, y: 347, w: 80, h: 388 },
    ],
    green:   { cx: 152, cy: 193, r: 29 },
    bunkers: [
      { cx: 122, cy: 247, r: 13 },
      { cx: 181, cy: 236, r: 14 },
    ],
    water: [],
    trees: [
      { cx: 52, cy: 253, r: 44 },
      { cx: 224, cy: 253, r: 44 },
      { cx: 52, cy: 451, r: 42 },
      { cx: 224, cy: 451, r: 42 },
    ],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },
  {
    name: 'Vesper Vale',
    par: 4,
    tee:  { x: 157, y: 508 },
    cup:  { x: 195, y: 124 },
    segments: [
      { x: 157, y: 508, w: 76, h: 70 },
      { x: 169, y: 380, w: 84, h: 79 },
      { x: 122, y: 252, w: 71, h: 79 },
      { x: 195, y: 124, w: 84, h: 76 },
    ],
    green:   { cx: 195, cy: 124, r: 26 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: -0.014, dy: -0.008, label: 'NW 2' },
  },
  {
    name: 'Windlass',
    par: 5,
    tee:  { x: 153, y: 508 },
    cup:  { x: 167, y: 58 },
    segments: [
      { x: 153, y: 508, w: 76, h: 70 },
      { x: 113, y: 396, w: 62, h: 70 },
      { x: 141, y: 283, w: 70, h: 73 },
      { x: 112, y: 171, w: 87, h: 79 },
      { x: 167, y: 58, w: 84, h: 76 },
    ],
    green:   { cx: 167, cy: 58, r: 26 },
    bunkers: [],
    water: [
      { x: 0, y: 0, w: 320, h: 580 },
    ],
    trees: [],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },
  {
    name: 'Yewshade',
    par: 3,
    tee:  { x: 197, y: 505 },
    cup:  { x: 186, y: 186 },
    segments: [
      { x: 191, y: 452, w: 127, h: 169 },
      { x: 191, y: 234, w: 127, h: 179 },
    ],
    green:   { cx: 186, cy: 186, r: 27 },
    bunkers: [
      { cx: 216, cy: 230, r: 13 },
    ],
    water: [
      { x: 114, y: 324, w: 155, h: 44 },
    ],
    trees: [
      { cx: 80, cy: 346, r: 44 },
      { cx: 303, cy: 346, r: 44 },
    ],
    wind: { dx: 0.012, dy: 0, label: 'E 2' },
  },
  {
    name: 'Zenith Zephyr',
    par: 4,
    tee:  { x: 189, y: 516 },
    cup:  { x: 163, y: 113 },
    segments: [
      { x: 176, y: 309, w: 84, h: 474 },
    ],
    green:   { cx: 163, cy: 113, r: 24 },
    bunkers: [
      { cx: 138, cy: 173, r: 14 },
      { cx: 185, cy: 160, r: 13 },
    ],
    water: [],
    trees: [
      { cx: 88, cy: 173, r: 44 },
      { cx: 264, cy: 173, r: 44 },
      { cx: 88, cy: 456, r: 42 },
      { cx: 264, cy: 456, r: 42 },
    ],
    boosts: [{ x: 163, y: 412, r: 18, dx: 0, dy: -0.64 }],
    wind: { dx: 0, dy: 0, label: 'Calm' },
  },
];
