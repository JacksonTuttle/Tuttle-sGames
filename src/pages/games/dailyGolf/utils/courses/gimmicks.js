/**
 * gimmicks.js — The contraption holes: teleporters, boost pads, bouncers and elevation. Two
 * batches of them, and they are the ones that change what a shot DOES rather
 * than only where it has to go.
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
export const gimmicks = [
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
];
