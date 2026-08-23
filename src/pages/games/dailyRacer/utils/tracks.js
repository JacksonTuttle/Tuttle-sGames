/**
 * tracks.js — the Daily Racer track pool.
 *
 * Tracks are authored as Trackmania-style segment recipes and compiled into a
 * centerline polyline the physics and renderer share:
 *   { type: 'straight', len, width?, wallGap? }
 *   { type: 'turn', dir: 1|-1, r, deg, width?, wallGap? }
 *     dir 1 = right, -1 = left. `width` (road width) and `wallGap` (grass gap
 *     between the road edge and the wall) are optional per-segment overrides
 *     — omitted segments keep whatever the previous segment set, defaulting
 *     to TRACK_WIDTH/WALL_GAP for the very first segment. Values ramp smoothly
 *     from one segment to the next rather than snapping.
 *
 * buildTrack() compiles a recipe into:
 *   points      [{ x, z }]  centerline, ~6-unit spacing
 *   headings    [rad]       tangent at each point
 *   widths      [units]     road width at each point (parallel to points)
 *   wallGaps    [units]     grass gap at each point (parallel to points)
 *   length      total centerline length (units)
 *   checkpoints [idx]       ordered indices the car must pass (anti-cutting)
 *   finishIdx   last index — crossing it (after all CPs) stops the clock
 *
 * A recipe only has to describe the lap — buildTrack() always appends a
 * smooth closing connector (a cubic Hermite curve, exactly matching both
 * position AND heading at each end) from wherever the last segment lands
 * back to the start line, so every track is a real closed circuit: the
 * finish is the start, like an actual racetrack. No hand-balancing turns to
 * land back on (0,0) when authoring a recipe.
 *
 * Car speed tops out ~92 u/s, so 1700-3400-unit closed-loop tracks run
 * ~19-37 seconds.
 */

export const TRACK_WIDTH = 15;          // default drivable asphalt width
export const SHOULDER    = 2;           // painted edge — still on-road
export const WALL_GAP    = 1;           // default grass gap between road edge and wall
const STEP = 6;                          // centerline sampling distance
const RAMP = 0.15;                       // per-step blend rate toward a new width/wallGap

// ── DUBINS PATHS — used to close the loop (see buildTrack) ───────────────────
// A Dubins path is the classic shortest route between two poses (position +
// heading) with a bounded turn radius: turn-straight-turn. Unlike a spline,
// it can NEVER kink or curl tighter than its radius — which is what used to
// fold the auto-generated closing connector's road/walls over the start
// area on several tracks ("ghost walls" at the seam).
//
// Heading convention matches the rest of this module: direction(θ) =
// (sin θ, -cos θ), θ increasing = a right turn. A right-turn circle's
// center sits at p + R·(cos θ, sin θ); a left-turn's at p − R·(cos θ, sin θ).
const mod2pi = (a) => { let r = a % (Math.PI * 2); if (r < 0) r += Math.PI * 2; return r; };

/** All CSC Dubins candidates (RSR, LSL, RSL, LSR) from pose (p1,h1) to pose
 *  (p2,h2) at turn radius R. Each: { length, segs } where segs sample into
 *  {x,z,hdg} points via dubinsSample. */
function dubinsCandidates(p1, h1, p2, h2, R) {
  const out = [];
  const cR1 = { x: p1.x + R * Math.cos(h1), z: p1.z + R * Math.sin(h1) };
  const cL1 = { x: p1.x - R * Math.cos(h1), z: p1.z - R * Math.sin(h1) };
  const cR2 = { x: p2.x + R * Math.cos(h2), z: p2.z + R * Math.sin(h2) };
  const cL2 = { x: p2.x - R * Math.cos(h2), z: p2.z - R * Math.sin(h2) };
  const headingOf = (vx, vz) => Math.atan2(vx, -vz);

  // RSR / LSL — external tangent, always exists
  for (const [c1, c2, turn] of [[cR1, cR2, 1], [cL1, cL2, -1]]) {
    const dx = c2.x - c1.x, dz = c2.z - c1.z;
    const d = Math.hypot(dx, dz);
    if (d < 1e-9) continue;
    const hT = headingOf(dx / d, dz / d);
    const a1 = turn === 1 ? mod2pi(hT - h1) : mod2pi(h1 - hT);
    const a2 = turn === 1 ? mod2pi(h2 - hT) : mod2pi(hT - h2);
    out.push({ length: R * (a1 + a2) + d, segs: [
      { type: 'arc', c: c1, turn, h0: h1, sweep: a1, R },
      { type: 'line', from: null, hdg: hT, len: d },
      { type: 'arc', c: c2, turn, h0: hT, sweep: a2, R },
    ] });
  }

  // RSL / LSR — internal tangent, exists when the circles are far enough apart
  for (const [c1, c2, turn1] of [[cR1, cL2, 1], [cL1, cR2, -1]]) {
    const dx = c2.x - c1.x, dz = c2.z - c1.z;
    const d = Math.hypot(dx, dz);
    if (d < 2 * R + 1e-9) continue;
    const phi = headingOf(dx / d, dz / d);
    const hT = turn1 === 1 ? phi + Math.asin(2 * R / d) : phi - Math.asin(2 * R / d);
    const L = Math.sqrt(d * d - 4 * R * R);
    const a1 = turn1 === 1 ? mod2pi(hT - h1) : mod2pi(h1 - hT);
    const a2 = turn1 === 1 ? mod2pi(hT - h2) : mod2pi(h2 - hT);
    out.push({ length: R * (a1 + a2) + L, segs: [
      { type: 'arc', c: c1, turn: turn1, h0: h1, sweep: a1, R },
      { type: 'line', from: null, hdg: hT, len: L },
      { type: 'arc', c: c2, turn: -turn1, h0: hT, sweep: a2, R },
    ] });
  }
  return out;
}

/** Samples a Dubins candidate into ~step-spaced {x,z,hdg} points, starting
 *  just after (p1,h1) and ending exactly on the target pose. */
function dubinsSample(p1, cand, step) {
  const pts = [];
  let cur = { x: p1.x, z: p1.z };
  for (const seg of cand.segs) {
    if (seg.type === 'arc') {
      const n = Math.max(1, Math.round((seg.R * seg.sweep) / step));
      for (let i = 1; i <= n; i++) {
        const hh = seg.h0 + seg.turn * seg.sweep * (i / n);
        // point on the circle whose travel heading is hh
        const x = seg.c.x - seg.turn * seg.R * Math.cos(hh);
        const z = seg.c.z - seg.turn * seg.R * Math.sin(hh);
        pts.push({ x, z, hdg: hh });
        cur = { x, z };
      }
    } else {
      const dirx = Math.sin(seg.hdg), dirz = -Math.cos(seg.hdg);
      const n = Math.max(1, Math.round(seg.len / step));
      const sx = cur.x, sz = cur.z;
      for (let i = 1; i <= n; i++) {
        const x = sx + dirx * (seg.len * i / n);
        const z = sz + dirz * (seg.len * i / n);
        pts.push({ x, z, hdg: seg.hdg });
        cur = { x, z };
      }
    }
  }
  return pts;
}

export function buildTrack(def) {
  const points = [{ x: 0, z: 0 }];
  const headings = [0];                  // 0 = facing -Z? we use +Z-forward = heading 0 → dx=sin, dz=-cos... keep math simple:
  let x = 0, z = 0, h = 0;               // heading 0 faces -Z (into the screen)
  let width = def.width ?? TRACK_WIDTH;
  let wallGap = def.wallGap ?? WALL_GAP;
  const widths = [width];
  const wallGaps = [wallGap];

  const emit = () => {
    points.push({ x, z }); headings.push(h);
    widths.push(width); wallGaps.push(wallGap);
  };

  for (const seg of def.segments) {
    const targetWidth = seg.width ?? width;
    const targetGap = seg.wallGap ?? wallGap;
    if (seg.type === 'straight') {
      const steps = Math.max(1, Math.round(seg.len / STEP));
      const d = seg.len / steps;
      for (let i = 0; i < steps; i++) {
        x += Math.sin(h) * d;
        z += -Math.cos(h) * d;
        width += (targetWidth - width) * RAMP;
        wallGap += (targetGap - wallGap) * RAMP;
        emit();
      }
    } else if (seg.type === 'turn') {
      const arcLen = Math.abs((seg.deg * Math.PI / 180) * seg.r);
      const steps = Math.max(2, Math.round(arcLen / STEP));
      const dAng = (seg.deg * Math.PI / 180) / steps * seg.dir;
      const d = arcLen / steps;
      for (let i = 0; i < steps; i++) {
        h += dAng;
        x += Math.sin(h) * d;
        z += -Math.cos(h) * d;
        width += (targetWidth - width) * RAMP;
        wallGap += (targetGap - wallGap) * RAMP;
        emit();
      }
    }
    width = targetWidth;
    wallGap = targetGap;
  }

  // Close the loop: connect wherever the recipe ended (x, z, h) back to the
  // start (0, 0, heading 0), ramping width/wallGap back to the track's
  // starting values along the way. Tries the shortest option first (a direct
  // curve straight back to the start) and only detours via an outward
  // waypoint — with the smallest margin that actually clears — when the
  // direct route would clip the track's own earlier road. This keeps most
  // connectors short and proportionate instead of always taking a huge
  // detour "just in case."
  {
    // Exclude a window at each end of the body from the clearance check —
    // the connector legitimately starts/ends right at those points (that's
    // the whole point), so comparing against them would always "fail"
    // trivially at zero distance. STEP-spaced points, ~8 = ~48 units of
    // slack either side, comfortably past the connector's own ramp-in/out.
    const SEAM_BUF = 8;
    const bodyPts = points.slice(SEAM_BUF, Math.max(SEAM_BUF, points.length - SEAM_BUF));
    let bodyMaxFootprint = 0;
    for (let i = 0; i < points.length; i++) {
      bodyMaxFootprint = Math.max(bodyMaxFootprint, (widths[i] ?? TRACK_WIDTH) / 2 + (wallGaps[i] ?? WALL_GAP));
    }
    const minClear = bodyMaxFootprint + 8;

    const P1 = { x, z }, T1 = { x: Math.sin(h), z: -Math.cos(h) };
    const P2 = { x: 0, z: 0 }, T2 = { x: 0, z: -1 };   // heading 0 → (sin 0, -cos 0)

    // Both ends of the connector get a mandatory dead-straight "runway" so
    // the seam itself can never kink: the spline's curvature is pushed out
    // into the guarded middle instead of curling right where it attaches —
    // which is exactly where the fold checks below must NOT look (the
    // connector legitimately hugs the seam road there), and where the
    // remaining ghost walls lived after the first pass of this fix.
    const RUNWAY = 36;
    const P1r = { x: P1.x + T1.x * RUNWAY, z: P1.z + T1.z * RUNWAY };
    const P2r = { x: P2.x - T2.x * RUNWAY, z: P2.z - T2.z * RUNWAY };

    const clearsBody = (legPts) => {
      for (const c of legPts) {
        for (const b of bodyPts) {
          if (Math.hypot(c.x - b.x, c.z - b.z) < minClear) return false;
        }
      }
      return true;
    };

    // Dubins connectors can't fold, but they can still legitimately pass
    // close to the seam-adjacent road that clearsBody deliberately excludes
    // — keep a proximity check for that specific zone.
    const FOLD_CLEAR = 16;   // centerline separation that keeps walls off the road
    const APPROACH_ARC = 26; // arc-length at each end that legitimately hugs the seam
    const seamZone = points.slice(0, SEAM_BUF + 1)
      .concat(points.slice(Math.max(0, points.length - SEAM_BUF - 1)));
    const noSeamFold = (legPts) => {
      const arc = [0];
      for (let i = 1; i < legPts.length; i++) {
        arc.push(arc[i - 1] + Math.hypot(legPts[i].x - legPts[i - 1].x, legPts[i].z - legPts[i - 1].z));
      }
      const total = arc[arc.length - 1];
      for (let i = 0; i < legPts.length; i++) {
        // interior only — the ends necessarily touch the seam road
        if (arc[i] < APPROACH_ARC || total - arc[i] < APPROACH_ARC) continue;
        const c = legPts[i];
        for (const b of seamZone) {
          if (Math.hypot(c.x - b.x, c.z - b.z) < FOLD_CLEAR) return false;
        }
      }
      return true;
    };

    // Turn-radius candidates: bigger radii make sweeping, natural-looking
    // connectors; smaller ones squeeze through tighter gaps. Everything ≥ 28
    // keeps walls comfortably off the road however sharp the direction
    // change is.
    const h1 = h, h2 = 0;
    const RADII = [80, 60, 45, 34, 28];
    const all = [];
    for (const R of RADII) {
      for (const cand of dubinsCandidates(P1r, h1, P2r, h2, R)) {
        all.push({ ...cand, pts: dubinsSample(P1r, cand, STEP) });
      }
    }
    all.sort((a, b) => a.length - b.length);

    let legs = null;
    const directPick = all.find((c) => clearsBody(c.pts) && noSeamFold(c.pts));
    if (directPick) legs = [directPick.pts];

    // No direct route clears the existing road — detour via an outward
    // waypoint (two chained Dubins legs sharing a through-heading at the
    // waypoint, so there's no kink there), escalating the margin only as
    // far as actually needed.
    if (!legs) {
      let cx = 0, cz = 0;
      for (const p of bodyPts) { cx += p.x; cz += p.z; }
      cx /= bodyPts.length; cz /= bodyPts.length;
      let rMax = 0;
      for (const p of bodyPts) rMax = Math.max(rMax, Math.hypot(p.x - cx, p.z - cz));

      const midX = (P1r.x + P2r.x) / 2, midZ = (P1r.z + P2r.z) / 2;
      let dirX = midX - cx, dirZ = midZ - cz;
      const dirLen = Math.hypot(dirX, dirZ);
      if (dirLen < 1) { dirX = 1; dirZ = 0; } else { dirX /= dirLen; dirZ /= dirLen; }

      const twx = P2r.x - P1r.x, twz = P2r.z - P1r.z;
      const hW = Math.atan2(twx, -twz);   // through-heading at the waypoint

      outer:
      for (const mf of [0.25, 0.5, 0.85, 1.3, 2.0]) {
        const orbitR = rMax * mf + 60;
        const W = { x: cx + dirX * orbitR, z: cz + dirZ * orbitR };
        for (const R of RADII) {
          const c1s = dubinsCandidates(P1r, h1, W, hW, R).sort((a, b) => a.length - b.length);
          const c2s = dubinsCandidates(W, hW, P2r, h2, R).sort((a, b) => a.length - b.length);
          for (const c1 of c1s) {
            const pts1 = dubinsSample(P1r, c1, STEP);
            for (const c2 of c2s) {
              const pts2 = dubinsSample(W, c2, STEP);
              const both = pts1.concat(pts2);
              if (clearsBody(both) && noSeamFold(both)) { legs = [pts1, pts2]; break outer; }
            }
          }
        }
      }
    }

    // Last resort: shortest direct candidate that at least keeps the seam
    // clean, or the shortest overall — curvature is bounded either way, so
    // the road can never fold, only graze the body road somewhere.
    //
    // "ONLY GRAZE" IS STILL WALLS ON THE ROAD, and this branch is silent
    // about taking it. Two things are worth knowing before trusting the
    // guards above:
    //
    //   · NOTHING HERE CHECKS THE RUNWAYS. They are bolted on below, after
    //     the search, so they are the same for every candidate — a lap whose
    //     body loops through either corridor puts road there whichever
    //     connector wins. Measured while reshaping three tracks: that, and
    //     not the connector, was what failed almost every otherwise-clean
    //     shape.
    //   · NOTHING HERE CHECKS THE LAP AGAINST ITSELF. A recipe that crosses
    //     its own road compiles happily, and three shipped that way.
    //
    // Both are caught by the self-intersection scan in
    // __tests__/games/dailyRacer/tracks.test.js, which measures the FINISHED
    // track — runways, connector and body alike — so a recipe that needs this
    // fallback fails the suite instead of shipping a wall across a straight.
    if (!legs) {
      const fallback = all.find((c) => noSeamFold(c.pts)) || all[0];
      legs = [fallback.pts];
    }

    // Assemble the full route: departure runway → Dubins curve → arrival
    // runway landing exactly on the start line at exactly heading 0.
    const route = [];
    const rSteps = Math.max(1, Math.round(RUNWAY / STEP));
    for (let i = 1; i <= rSteps; i++) {
      const d = (RUNWAY * i) / rSteps;
      route.push({ x: P1.x + T1.x * d, z: P1.z + T1.z * d, hdg: h });
    }
    for (const leg of legs) for (const p of leg) route.push(p);
    for (let i = 1; i <= rSteps; i++) {
      const d = RUNWAY - (RUNWAY * i) / rSteps;
      route.push({ x: P2.x - T2.x * d, z: P2.z - T2.z * d, hdg: 0 });
    }

    const targetWidth = def.width ?? TRACK_WIDTH;
    const targetGap = def.wallGap ?? WALL_GAP;
    for (let i = 0; i < route.length; i++) {
      x = route[i].x; z = route[i].z;
      h = route[i].hdg;
      width += (targetWidth - width) * RAMP;
      wallGap += (targetGap - wallGap) * RAMP;
      emit();
    }

    // Snap the very last sample exactly onto the start line — the spline
    // lands there mathematically already, this just kills any floating-point
    // hairline gap so the loop is exact.
    points[points.length - 1] = { x: 0, z: 0 };
    headings[points.length - 1] = 0;
    widths[points.length - 1] = targetWidth;
    wallGaps[points.length - 1] = targetGap;
  }

  let length = 0;
  for (let i = 1; i < points.length; i++) {
    length += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
  }

  // Checkpoints at 1/3 and 2/3 of the route (by index — spacing is uniform)
  const cp1 = Math.floor(points.length * 0.34);
  const cp2 = Math.floor(points.length * 0.67);

  return {
    name: def.name,
    difficulty: def.difficulty,
    theme: def.theme,
    points,
    headings,
    widths,
    wallGaps,
    length: Math.round(length),
    checkpoints: [cp1, cp2],
    finishIdx: points.length - 1,
  };
}

/** The daily pool — every recipe is compiled once at module load. */
const DEFS = [
  {
    name: 'Sunrise Speedway', difficulty: 'Easy',
    segments: [
      { type: 'straight', len: 300 },
      { type: 'turn', dir: 1, r: 90, deg: 90 },
      { type: 'straight', len: 260 },
      { type: 'turn', dir: 1, r: 90, deg: 90 },
      { type: 'straight', len: 340 },
      { type: 'turn', dir: -1, r: 110, deg: 60 },
      { type: 'straight', len: 300 },
    ],
  },
  {
    name: 'Hairpin Heights', difficulty: 'Medium',
    segments: [
      { type: 'straight', len: 260 },
      { type: 'turn', dir: 1, r: 40, deg: 170 },   // hairpin
      { type: 'straight', len: 220 },
      { type: 'turn', dir: -1, r: 42, deg: 165 },  // hairpin back
      { type: 'straight', len: 240 },
      { type: 'turn', dir: 1, r: 80, deg: 80 },
      { type: 'straight', len: 260 },
    ],
  },
  {
    name: 'Chicane Canyon', difficulty: 'Medium',
    segments: [
      { type: 'straight', len: 220 },
      { type: 'turn', dir: 1, r: 55, deg: 45 },
      { type: 'turn', dir: -1, r: 55, deg: 90 },
      { type: 'turn', dir: 1, r: 55, deg: 45 },
      { type: 'straight', len: 200 },
      { type: 'turn', dir: -1, r: 50, deg: 45 },
      { type: 'turn', dir: 1, r: 50, deg: 90 },
      { type: 'turn', dir: -1, r: 50, deg: 45 },
      { type: 'straight', len: 280 },
    ],
  },
  {
    name: 'The Snail', difficulty: 'Hard',
    segments: [
      { type: 'straight', len: 240 },
      { type: 'turn', dir: 1, r: 130, deg: 90 },
      { type: 'turn', dir: 1, r: 95, deg: 90 },
      { type: 'turn', dir: 1, r: 62, deg: 90 },   // spiral tightens
      { type: 'straight', len: 90 },
      { type: 'turn', dir: -1, r: 45, deg: 180 }, // escape hairpin
      { type: 'straight', len: 320 },
      { type: 'turn', dir: -1, r: 85, deg: 45 },
      { type: 'straight', len: 220 },
    ],
  },
  {
    name: 'Boulevard Blast', difficulty: 'Easy',
    segments: [
      { type: 'straight', len: 420 },
      { type: 'turn', dir: -1, r: 120, deg: 75 },
      { type: 'straight', len: 380 },
      { type: 'turn', dir: 1, r: 120, deg: 75 },
      { type: 'straight', len: 420 },
    ],
  },
  {
    name: 'Serpent Pass', difficulty: 'Medium',
    segments: [
      { type: 'straight', len: 200 },
      { type: 'turn', dir: 1, r: 70, deg: 70 },
      { type: 'turn', dir: -1, r: 70, deg: 110 },
      { type: 'turn', dir: 1, r: 70, deg: 110 },
      { type: 'turn', dir: -1, r: 70, deg: 70 },
      { type: 'straight', len: 240 },
      { type: 'turn', dir: 1, r: 60, deg: 90 },
      { type: 'straight', len: 260 },
    ],
  },
  {
    name: 'Grand Loop', difficulty: 'Easy',
    segments: [
      { type: 'straight', len: 300 },
      { type: 'turn', dir: 1, r: 150, deg: 120 },
      { type: 'straight', len: 220 },
      { type: 'turn', dir: 1, r: 150, deg: 120 },
      { type: 'straight', len: 300 },
      { type: 'turn', dir: -1, r: 100, deg: 60 },
      { type: 'straight', len: 180 },
    ],
  },
  {
    name: 'Switchback Summit', difficulty: 'Hard',
    segments: [
      { type: 'straight', len: 180 },
      { type: 'turn', dir: 1, r: 38, deg: 160 },
      { type: 'straight', len: 140 },
      { type: 'turn', dir: -1, r: 38, deg: 160 },
      { type: 'straight', len: 140 },
      { type: 'turn', dir: 1, r: 38, deg: 160 },
      { type: 'straight', len: 160 },
      { type: 'turn', dir: -1, r: 60, deg: 80 },
      { type: 'straight', len: 300 },
    ],
  },
  {
    name: 'Velocity Vale', difficulty: 'Easy',
    segments: [
      { type: 'straight', len: 360 },
      { type: 'turn', dir: 1, r: 200, deg: 45 },
      { type: 'straight', len: 300 },
      { type: 'turn', dir: -1, r: 200, deg: 45 },
      { type: 'straight', len: 360 },
      { type: 'turn', dir: 1, r: 90, deg: 90 },
      { type: 'straight', len: 220 },
    ],
  },
  {
    name: 'The Corkscrew', difficulty: 'Hard',
    segments: [
      { type: 'straight', len: 220 },
      { type: 'turn', dir: -1, r: 52, deg: 120 },
      { type: 'turn', dir: 1, r: 52, deg: 240 },
      { type: 'turn', dir: -1, r: 52, deg: 120 },
      { type: 'straight', len: 260 },
      { type: 'turn', dir: 1, r: 44, deg: 170 },
      { type: 'straight', len: 300 },
    ],
  },
  {
    name: 'Twin Rivers', difficulty: 'Medium',
    segments: [
      { type: 'straight', len: 260 },
      { type: 'turn', dir: 1, r: 85, deg: 100 },
      { type: 'straight', len: 180 },
      { type: 'turn', dir: -1, r: 85, deg: 200 },
      { type: 'straight', len: 180 },
      { type: 'turn', dir: 1, r: 85, deg: 100 },
      { type: 'straight', len: 280 },
    ],
  },
  {
    name: 'Apex Alley', difficulty: 'Hard',
    segments: [
      { type: 'straight', len: 300 },
      { type: 'turn', dir: 1, r: 34, deg: 90 },
      { type: 'straight', len: 90 },
      { type: 'turn', dir: -1, r: 34, deg: 90 },
      { type: 'straight', len: 90 },
      { type: 'turn', dir: 1, r: 34, deg: 90 },
      { type: 'straight', len: 90 },
      { type: 'turn', dir: -1, r: 34, deg: 90 },
      { type: 'straight', len: 340 },
    ],
  },
  {
    name: 'Coastal Cruise', difficulty: 'Easy',
    segments: [
      { type: 'straight', len: 280 },
      { type: 'turn', dir: -1, r: 140, deg: 55 },
      { type: 'straight', len: 240 },
      { type: 'turn', dir: 1, r: 140, deg: 110 },
      { type: 'straight', len: 240 },
      { type: 'turn', dir: -1, r: 140, deg: 55 },
      { type: 'straight', len: 280 },
    ],
  },
  {
    name: 'Thunder Road', difficulty: 'Medium',
    segments: [
      { type: 'straight', len: 460 },
      { type: 'turn', dir: 1, r: 48, deg: 150 },
      { type: 'straight', len: 380 },
      { type: 'turn', dir: -1, r: 48, deg: 128 },
      { type: 'straight', len: 220 },
    ],
  },
  {
    name: 'The Gauntlet Run', difficulty: 'Hard',
    segments: [
      { type: 'straight', len: 200 },
      { type: 'turn', dir: 1, r: 45, deg: 80 },
      { type: 'turn', dir: -1, r: 45, deg: 80 },
      { type: 'straight', len: 120 },
      { type: 'turn', dir: -1, r: 40, deg: 170 },
      { type: 'straight', len: 140 },
      { type: 'turn', dir: 1, r: 40, deg: 170 },
      { type: 'straight', len: 120 },
      { type: 'turn', dir: -1, r: 45, deg: 80 },
      { type: 'turn', dir: 1, r: 45, deg: 80 },
      { type: 'straight', len: 280 },
    ],
  },
  {
    // ~2000m, inspired by the Red Bull Ring's flow (tight Turn 1 braking
    // zone, a climbing esses section, a long back straight, a technical
    // infield, fast final corners) — not a literal 1:1 recreation, since the
    // segment builder here has no elevation. Width/wallGap vary a lot on
    // purpose: tight and wall-hugging through the braking zones and infield,
    // wide with a big grass margin on the two long straights.
    name: 'F1 Redbull Ring', difficulty: 'Hard',
    segments: [
      { type: 'straight', len: 180 },                                     // pit straight
      { type: 'turn', dir: 1, r: 45, deg: 100, width: 12, wallGap: 0.3 },  // T1 — tight braking zone, wall right there
      { type: 'straight', len: 80, width: 13, wallGap: 0.5 },
      { type: 'turn', dir: -1, r: 35, deg: 70 },                          // T2 — esses
      { type: 'turn', dir: 1, r: 35, deg: 70 },                           // T3 — esses
      { type: 'straight', len: 350, width: 20, wallGap: 7 },              // climbing straight — wide, lots of grass
      { type: 'turn', dir: 1, r: 40, deg: 130, width: 13, wallGap: 1 },   // T4 — hairpin summit
      { type: 'straight', len: 100 },
      { type: 'turn', dir: -1, r: 50, deg: 60, width: 11, wallGap: 0.2 }, // T5 — technical infield begins, narrow
      { type: 'turn', dir: 1, r: 45, deg: 80 },                           // T6
      { type: 'turn', dir: -1, r: 45, deg: 80 },                          // T7
      { type: 'turn', dir: 1, r: 50, deg: 60 },                           // T8
      { type: 'straight', len: 400, width: 19, wallGap: 6 },              // back straight — wide again
      { type: 'turn', dir: 1, r: 70, deg: 50, width: 16, wallGap: 2 },    // T9 — fast kink
      { type: 'straight', len: 60 },
      { type: 'turn', dir: 1, r: 55, deg: 70 },                           // T10 — final corner
      { type: 'straight', len: 180, width: 15, wallGap: 1 },              // back to the pit straight
    ],
  },
  {
    // Circuit Gilles Villeneuve, Montréal — the F1 Canadian GP layout,
    // scaled to this game's engine: the Senna S right after the start, three
    // rhythm chicanes, L'Épingle (the far hairpin), the long Casino straight,
    // and the final chicane past the Wall of Champions. Not a literal 1:1
    // survey — a homage that keeps the lap's shape and character.
    name: 'F1 Canada', difficulty: 'Medium',
    segments: [
      { type: 'straight', len: 150 },                                     // start/finish straight
      { type: 'turn', dir: -1, r: 55, deg: 35 },                          // T1 — left flick into the Senna S
      { type: 'turn', dir: 1, r: 38, deg: 160, width: 13, wallGap: 0.5 }, // T2 — tight right wrap
      { type: 'straight', len: 90 },
      { type: 'turn', dir: 1, r: 45, deg: 55 },                           // T3 — onto the back side
      { type: 'straight', len: 120 },
      { type: 'turn', dir: -1, r: 45, deg: 40 },                          // T4 — chicane
      { type: 'turn', dir: 1, r: 45, deg: 40 },                           // T5
      { type: 'straight', len: 130 },
      { type: 'turn', dir: -1, r: 42, deg: 45 },                          // T6 — chicane
      { type: 'turn', dir: 1, r: 42, deg: 45 },                           // T7
      { type: 'straight', len: 200 },
      { type: 'turn', dir: -1, r: 42, deg: 40 },                          // T8 — chicane
      { type: 'turn', dir: 1, r: 42, deg: 40 },                           // T9
      { type: 'straight', len: 300 },
      { type: 'turn', dir: 1, r: 32, deg: 170, width: 14, wallGap: 1 },   // T10 — L'Épingle hairpin
      { type: 'straight', len: 450, width: 19, wallGap: 6 },              // Casino straight — wide, flat out
      { type: 'turn', dir: 1, r: 90, deg: 10 },                           // T12 — flat kink
      { type: 'straight', len: 100, width: 15, wallGap: 1 },
      { type: 'turn', dir: 1, r: 40, deg: 50, width: 12, wallGap: 0.3 },  // T13 — final chicane…
      { type: 'turn', dir: -1, r: 40, deg: 50, width: 12, wallGap: 0.3 }, // T14 — …Wall of Champions on exit
      { type: 'straight', len: 40 },
    ],
  },
  {
    // The F1 Las Vegas Grand Prix street circuit — a four-sided loop
    // matching the real track's shape: a tight braking hairpin + esses off
    // the start/finish straight (T1-4), the long Sector 1 straight up to a
    // genuinely technical wrap-around near the Sphere (T5-9, including a
    // tight reversal), the short Sector 2 straight down to a bend onto
    // Sector 3 (T10-11), THE STRIP — the longest, widest, flat-out straight
    // and the track's whole identity — then a hairpin + corrections back to
    // the paddock (T14-17). Narrow, small-radius corners in the technical
    // sections (11-13 wide, some down to a 20-24 unit radius) demand real
    // braking, unlike a single sweeping loop. `theme: 'vegas'` switches the
    // scene to a night skyline instead of the default mountains/trees (see
    // DailyRacerScene.jsx).
    name: 'F1 Las Vegas', difficulty: 'Hard', theme: 'vegas',
    segments: [
      { type: 'straight', len: 150 },                                     // start/finish straight
      { type: 'turn', dir: 1, r: 26, deg: 80, width: 12, wallGap: 0.3 },   // T1 — hard right braking zone
      { type: 'turn', dir: -1, r: 32, deg: 30 },                          // T2 — left flick…
      { type: 'turn', dir: 1, r: 32, deg: 30 },                           // T3 — …right flick
      { type: 'turn', dir: 1, r: 55, deg: 10 },                           // T4 — correction onto Sector 1
      { type: 'straight', len: 750, width: 19, wallGap: 6 },              // SECTOR 1 — DRS zone 1
      { type: 'turn', dir: 1, r: 45, deg: 30 },                           // T5 — right onto the Sphere corner
      { type: 'turn', dir: 1, r: 30, deg: 25 },                           // T6 — tightening
      { type: 'turn', dir: -1, r: 20, deg: 50, width: 11, wallGap: 0.2 }, // T7 — tight reversal around the Sphere
      { type: 'turn', dir: 1, r: 30, deg: 45 },                           // T8
      { type: 'turn', dir: 1, r: 50, deg: 40 },                           // T9 — onto Sector 2
      { type: 'straight', len: 380 },                                     // SECTOR 2 — shortest leg
      { type: 'turn', dir: 1, r: 40, deg: 55 },                           // T10
      { type: 'turn', dir: 1, r: 35, deg: 35 },                           // T11 — onto Sector 3
      { type: 'straight', len: 1190, width: 20, wallGap: 8 },             // SECTOR 3 — THE STRIP
      { type: 'turn', dir: 1, r: 24, deg: 75, width: 12, wallGap: 0.3 },  // T14 — hairpin turnaround
      { type: 'turn', dir: -1, r: 35, deg: 25 },                          // T15
      { type: 'turn', dir: 1, r: 35, deg: 35 },                           // T16
      { type: 'turn', dir: 1, r: 60, deg: 5 },                            // T17 — onto the pit straight
    ],
  },

  // ═════════════════ TRACK EXPANSION — 50 more circuits ═════════════════════

  { name: 'Neon Nights', difficulty: 'Easy', segments: [
    { type: 'straight', len: 380 }, { type: 'turn', dir: 1, r: 110, deg: 90 },
    { type: 'straight', len: 300 }, { type: 'turn', dir: 1, r: 100, deg: 80 },
    { type: 'straight', len: 340 }, { type: 'turn', dir: -1, r: 120, deg: 50 },
    { type: 'straight', len: 240 },
  ] },
  { name: 'Desert Dash', difficulty: 'Easy', segments: [
    { type: 'straight', len: 440 }, { type: 'turn', dir: -1, r: 130, deg: 70 },
    { type: 'straight', len: 360 }, { type: 'turn', dir: 1, r: 90, deg: 100 },
    { type: 'straight', len: 300 },
  ] },
  { name: 'Alpine Sprint', difficulty: 'Medium', segments: [
    { type: 'straight', len: 260 }, { type: 'turn', dir: 1, r: 60, deg: 110 },
    { type: 'straight', len: 140 }, { type: 'turn', dir: -1, r: 48, deg: 130 },
    { type: 'straight', len: 200 }, { type: 'turn', dir: 1, r: 70, deg: 70 },
    { type: 'straight', len: 280 },
  ] },
  { name: 'Harbor Run', difficulty: 'Easy', segments: [
    { type: 'straight', len: 340 }, { type: 'turn', dir: 1, r: 140, deg: 60 },
    { type: 'straight', len: 260 }, { type: 'turn', dir: 1, r: 110, deg: 100 },
    { type: 'straight', len: 320 }, { type: 'turn', dir: -1, r: 90, deg: 45 },
    { type: 'straight', len: 200 },
  ] },
  { name: 'Canyon Carve', difficulty: 'Medium', segments: [
    { type: 'straight', len: 220 }, { type: 'turn', dir: -1, r: 55, deg: 90, width: 13, wallGap: 0.5 },
    { type: 'straight', len: 120 }, { type: 'turn', dir: 1, r: 55, deg: 120 },
    { type: 'straight', len: 160 }, { type: 'turn', dir: -1, r: 60, deg: 80 },
    { type: 'straight', len: 300, width: 18, wallGap: 4 },
  ] },
  { name: 'Midnight Mile', difficulty: 'Easy', segments: [
    { type: 'straight', len: 500 }, { type: 'turn', dir: 1, r: 100, deg: 120 },
    { type: 'straight', len: 420 }, { type: 'turn', dir: 1, r: 90, deg: 60 },
    { type: 'straight', len: 180 },
  ] },
  { name: 'Outback Oval', difficulty: 'Easy', segments: [
    { type: 'straight', len: 420 }, { type: 'turn', dir: 1, r: 130, deg: 110 },
    { type: 'straight', len: 380 }, { type: 'turn', dir: 1, r: 120, deg: 90 },
    { type: 'straight', len: 160 },
  ] },
  { name: 'Glacier Gate', difficulty: 'Medium', segments: [
    { type: 'straight', len: 280 }, { type: 'turn', dir: 1, r: 44, deg: 100, width: 12, wallGap: 0.4 },
    { type: 'straight', len: 200 }, { type: 'turn', dir: -1, r: 44, deg: 100, width: 12, wallGap: 0.4 },
    { type: 'straight', len: 260, width: 17, wallGap: 3 }, { type: 'turn', dir: 1, r: 80, deg: 60 },
    { type: 'straight', len: 220 },
  ] },
  { name: 'Monsoon Circuit', difficulty: 'Medium', segments: [
    { type: 'straight', len: 240 }, { type: 'turn', dir: 1, r: 65, deg: 80 },
    { type: 'turn', dir: -1, r: 65, deg: 100 }, { type: 'straight', len: 180 },
    { type: 'turn', dir: 1, r: 60, deg: 120 }, { type: 'straight', len: 260 },
    { type: 'turn', dir: -1, r: 90, deg: 40 }, { type: 'straight', len: 200 },
  ] },
  { name: 'Cobra Coil', difficulty: 'Hard', segments: [
    { type: 'straight', len: 220 }, { type: 'turn', dir: 1, r: 90, deg: 90 },
    { type: 'turn', dir: 1, r: 60, deg: 90 }, { type: 'straight', len: 80 },
    { type: 'turn', dir: -1, r: 40, deg: 170 }, { type: 'straight', len: 240 },
    { type: 'turn', dir: 1, r: 50, deg: 70 }, { type: 'straight', len: 260 },
  ] },
  { name: 'Firefly Flats', difficulty: 'Easy', segments: [
    { type: 'straight', len: 360 }, { type: 'turn', dir: -1, r: 150, deg: 50 },
    { type: 'straight', len: 300 }, { type: 'turn', dir: 1, r: 150, deg: 100 },
    { type: 'straight', len: 340 }, { type: 'turn', dir: 1, r: 110, deg: 40 },
    { type: 'straight', len: 180 },
  ] },
  { name: 'Redwood Rush', difficulty: 'Medium', segments: [
    { type: 'straight', len: 300 }, { type: 'turn', dir: 1, r: 70, deg: 100 },
    { type: 'straight', len: 150 }, { type: 'turn', dir: -1, r: 55, deg: 90 },
    { type: 'straight', len: 150 }, { type: 'turn', dir: 1, r: 55, deg: 90 },
    { type: 'straight', len: 280 },
  ] },
  { name: 'Tundra Trail', difficulty: 'Easy', segments: [
    { type: 'straight', len: 320 }, { type: 'turn', dir: 1, r: 120, deg: 70 },
    { type: 'straight', len: 280 }, { type: 'turn', dir: -1, r: 110, deg: 60 },
    { type: 'straight', len: 260 }, { type: 'turn', dir: 1, r: 100, deg: 80 },
    { type: 'straight', len: 240 },
  ] },
  { name: 'Vortex Valley', difficulty: 'Hard', segments: [
    { type: 'straight', len: 280 }, { type: 'turn', dir: 1, r: 50, deg: 130 },
    { type: 'straight', len: 130 }, { type: 'turn', dir: -1, r: 44, deg: 160 },
    { type: 'straight', len: 150 }, { type: 'turn', dir: 1, r: 52, deg: 95 },
    { type: 'straight', len: 320 },
  ] },
  { name: 'Sidewinder Sprint', difficulty: 'Medium', segments: [
    { type: 'straight', len: 260 }, { type: 'turn', dir: 1, r: 60, deg: 60 },
    { type: 'turn', dir: -1, r: 60, deg: 60 }, { type: 'turn', dir: 1, r: 60, deg: 60 },
    { type: 'turn', dir: -1, r: 60, deg: 60 }, { type: 'straight', len: 300 },
    { type: 'turn', dir: 1, r: 80, deg: 80 }, { type: 'straight', len: 220 },
  ] },
  { name: 'Lightning Loop', difficulty: 'Easy', segments: [
    { type: 'straight', len: 400 }, { type: 'turn', dir: 1, r: 120, deg: 100 },
    { type: 'straight', len: 300 }, { type: 'turn', dir: 1, r: 100, deg: 70 },
    { type: 'straight', len: 300 }, { type: 'turn', dir: -1, r: 130, deg: 30 },
    { type: 'straight', len: 160 },
  ] },
  { name: 'Copper Canyon', difficulty: 'Medium', segments: [
    { type: 'straight', len: 260, width: 18, wallGap: 4 }, { type: 'turn', dir: -1, r: 60, deg: 100, width: 12, wallGap: 0.5 },
    { type: 'straight', len: 140 }, { type: 'turn', dir: 1, r: 50, deg: 120 },
    { type: 'straight', len: 120 }, { type: 'turn', dir: -1, r: 60, deg: 70 },
    { type: 'straight', len: 320, width: 19, wallGap: 5 },
  ] },
  { name: 'Silver Switchback', difficulty: 'Hard', segments: [
    { type: 'straight', len: 200 }, { type: 'turn', dir: 1, r: 40, deg: 150 },
    { type: 'straight', len: 130 }, { type: 'turn', dir: -1, r: 40, deg: 150 },
    { type: 'straight', len: 130 }, { type: 'turn', dir: 1, r: 40, deg: 150 },
    { type: 'straight', len: 200 }, { type: 'turn', dir: -1, r: 70, deg: 60 },
    { type: 'straight', len: 240 },
  ] },
  { name: 'Prairie Powerslide', difficulty: 'Easy', segments: [
    { type: 'straight', len: 380 }, { type: 'turn', dir: 1, r: 90, deg: 110 },
    { type: 'straight', len: 260 }, { type: 'turn', dir: -1, r: 100, deg: 70 },
    { type: 'straight', len: 300 }, { type: 'turn', dir: 1, r: 90, deg: 60 },
    { type: 'straight', len: 200 },
  ] },
  { name: 'Rattlesnake Run', difficulty: 'Hard', segments: [
    { type: 'straight', len: 220 }, { type: 'turn', dir: 1, r: 38, deg: 90 },
    { type: 'straight', len: 70 }, { type: 'turn', dir: -1, r: 38, deg: 110 },
    { type: 'straight', len: 70 }, { type: 'turn', dir: 1, r: 38, deg: 110 },
    { type: 'straight', len: 70 }, { type: 'turn', dir: -1, r: 38, deg: 90 },
    { type: 'straight', len: 320 },
  ] },
  { name: 'Avalanche Alley', difficulty: 'Medium', segments: [
    { type: 'straight', len: 300 }, { type: 'turn', dir: -1, r: 70, deg: 90 },
    { type: 'straight', len: 180 }, { type: 'turn', dir: 1, r: 48, deg: 140 },
    { type: 'straight', len: 220 }, { type: 'turn', dir: -1, r: 60, deg: 60 },
    { type: 'straight', len: 260 },
  ] },
  { name: 'Bayou Bend', difficulty: 'Medium', segments: [
    { type: 'straight', len: 280 }, { type: 'turn', dir: 1, r: 80, deg: 130 },
    { type: 'straight', len: 200 }, { type: 'turn', dir: -1, r: 60, deg: 110 },
    { type: 'straight', len: 180 }, { type: 'turn', dir: 1, r: 70, deg: 60 },
    { type: 'straight', len: 240 },
  ] },
  { name: 'Cactus Crossing', difficulty: 'Medium', segments: [
    { type: 'straight', len: 240 }, { type: 'turn', dir: 1, r: 55, deg: 45 },
    { type: 'turn', dir: -1, r: 55, deg: 90 }, { type: 'turn', dir: 1, r: 55, deg: 45 },
    { type: 'straight', len: 260 }, { type: 'turn', dir: 1, r: 65, deg: 100 },
    { type: 'straight', len: 300 },
  ] },
  { name: 'Delta Drift', difficulty: 'Easy', segments: [
    { type: 'straight', len: 340 }, { type: 'turn', dir: -1, r: 120, deg: 60 },
    { type: 'straight', len: 240 }, { type: 'turn', dir: 1, r: 110, deg: 110 },
    { type: 'straight', len: 300 }, { type: 'turn', dir: 1, r: 130, deg: 40 },
    { type: 'straight', len: 220 },
  ] },
  { name: 'Ember Esses', difficulty: 'Medium', segments: [
    { type: 'straight', len: 240 }, { type: 'turn', dir: 1, r: 70, deg: 70 },
    { type: 'turn', dir: -1, r: 70, deg: 70 }, { type: 'turn', dir: 1, r: 70, deg: 70 },
    { type: 'turn', dir: -1, r: 70, deg: 70 }, { type: 'straight', len: 220 },
    { type: 'turn', dir: 1, r: 90, deg: 90 }, { type: 'straight', len: 260 },
  ] },
  { name: 'Falcon Flight', difficulty: 'Easy', segments: [
    { type: 'straight', len: 460 }, { type: 'turn', dir: 1, r: 140, deg: 80 },
    { type: 'straight', len: 320 }, { type: 'turn', dir: 1, r: 110, deg: 70 },
    { type: 'straight', len: 260 }, { type: 'turn', dir: -1, r: 100, deg: 30 },
    { type: 'straight', len: 180 },
  ] },
  { name: 'Gravel Grinder', difficulty: 'Hard', segments: [
    { type: 'straight', len: 200, width: 13, wallGap: 0.5 }, { type: 'turn', dir: 1, r: 42, deg: 120 },
    { type: 'straight', len: 100 }, { type: 'turn', dir: -1, r: 36, deg: 100 },
    { type: 'straight', len: 90 }, { type: 'turn', dir: 1, r: 36, deg: 100 },
    { type: 'straight', len: 200, width: 16, wallGap: 2 }, { type: 'turn', dir: -1, r: 60, deg: 80 },
    { type: 'straight', len: 240 },
  ] },
  { name: 'Hurricane Hollow', difficulty: 'Hard', segments: [
    { type: 'straight', len: 260 }, { type: 'turn', dir: -1, r: 50, deg: 130 },
    { type: 'straight', len: 120 }, { type: 'turn', dir: 1, r: 44, deg: 160 },
    { type: 'straight', len: 160 }, { type: 'turn', dir: -1, r: 52, deg: 90 },
    { type: 'straight', len: 300 },
  ] },
  { name: 'Iceberg Isle', difficulty: 'Medium', segments: [
    { type: 'straight', len: 300 }, { type: 'turn', dir: 1, r: 75, deg: 120 },
    { type: 'straight', len: 220 }, { type: 'turn', dir: -1, r: 70, deg: 90 },
    { type: 'straight', len: 180 }, { type: 'turn', dir: 1, r: 80, deg: 70 },
    { type: 'straight', len: 260 },
  ] },
  { name: 'Jackrabbit Jam', difficulty: 'Medium', segments: [
    { type: 'straight', len: 260 }, { type: 'turn', dir: 1, r: 52, deg: 100 },
    { type: 'straight', len: 130 }, { type: 'turn', dir: -1, r: 52, deg: 100 },
    { type: 'straight', len: 130 }, { type: 'turn', dir: 1, r: 60, deg: 80 },
    { type: 'straight', len: 300 },
  ] },
  { name: 'Krakatoa Curve', difficulty: 'Hard', segments: [
    { type: 'straight', len: 240 }, { type: 'turn', dir: 1, r: 46, deg: 170, width: 13, wallGap: 0.5 },
    { type: 'straight', len: 220 }, { type: 'turn', dir: -1, r: 46, deg: 170, width: 13, wallGap: 0.5 },
    { type: 'straight', len: 260, width: 18, wallGap: 4 },
  ] },
  { name: 'Lagoon Lap', difficulty: 'Easy', segments: [
    { type: 'straight', len: 300 }, { type: 'turn', dir: -1, r: 130, deg: 45 },
    { type: 'straight', len: 220 }, { type: 'turn', dir: 1, r: 120, deg: 100 },
    { type: 'straight', len: 280 }, { type: 'turn', dir: 1, r: 100, deg: 60 },
    { type: 'straight', len: 240 },
  ] },
  { name: 'Meteor Mile', difficulty: 'Easy', segments: [
    { type: 'straight', len: 480 }, { type: 'turn', dir: 1, r: 110, deg: 90 },
    { type: 'straight', len: 260 }, { type: 'turn', dir: 1, r: 100, deg: 90 },
    { type: 'straight', len: 400 },
  ] },
  { name: 'Nitro Narrows', difficulty: 'Hard', segments: [
    { type: 'straight', len: 300, width: 11, wallGap: 0.2 }, { type: 'turn', dir: 1, r: 44, deg: 90, width: 11, wallGap: 0.2 },
    { type: 'straight', len: 140, width: 11, wallGap: 0.2 }, { type: 'turn', dir: -1, r: 44, deg: 120, width: 11, wallGap: 0.2 },
    { type: 'straight', len: 200, width: 16, wallGap: 3 }, { type: 'turn', dir: 1, r: 70, deg: 70 },
    { type: 'straight', len: 260 },
  ] },
  { name: 'Oasis Orbit', difficulty: 'Easy', segments: [
    { type: 'straight', len: 320 }, { type: 'turn', dir: 1, r: 150, deg: 90 },
    { type: 'straight', len: 260 }, { type: 'turn', dir: 1, r: 140, deg: 90 },
    { type: 'straight', len: 280 }, { type: 'turn', dir: -1, r: 120, deg: 35 },
    { type: 'straight', len: 180 },
  ] },
  { name: 'Piston Peak', difficulty: 'Hard', segments: [
    { type: 'straight', len: 220 }, { type: 'turn', dir: 1, r: 38, deg: 100 },
    { type: 'straight', len: 90 }, { type: 'turn', dir: -1, r: 38, deg: 100 },
    { type: 'straight', len: 90 }, { type: 'turn', dir: 1, r: 38, deg: 100 },
    { type: 'straight', len: 90 }, { type: 'turn', dir: -1, r: 38, deg: 100 },
    { type: 'straight', len: 300 },
  ] },
  { name: 'Quicksand Quarter', difficulty: 'Medium', segments: [
    { type: 'straight', len: 280 }, { type: 'turn', dir: -1, r: 65, deg: 110 },
    { type: 'straight', len: 160 }, { type: 'turn', dir: 1, r: 58, deg: 130 },
    { type: 'straight', len: 200 }, { type: 'turn', dir: -1, r: 70, deg: 50 },
    { type: 'straight', len: 280 },
  ] },
  { name: 'Riptide Ring', difficulty: 'Medium', segments: [
    { type: 'straight', len: 260 }, { type: 'turn', dir: 1, r: 85, deg: 110 },
    { type: 'straight', len: 170 }, { type: 'turn', dir: -1, r: 85, deg: 180 },
    { type: 'straight', len: 170 }, { type: 'turn', dir: 1, r: 85, deg: 110 },
    { type: 'straight', len: 260 },
  ] },
  { name: 'Sequoia Sweep', difficulty: 'Easy', segments: [
    { type: 'straight', len: 340 }, { type: 'turn', dir: 1, r: 160, deg: 70 },
    { type: 'straight', len: 280 }, { type: 'turn', dir: -1, r: 140, deg: 55 },
    { type: 'straight', len: 300 }, { type: 'turn', dir: 1, r: 120, deg: 70 },
    { type: 'straight', len: 220 },
  ] },
  { name: 'Twilight Turnpike', difficulty: 'Easy', segments: [
    { type: 'straight', len: 420 }, { type: 'turn', dir: -1, r: 110, deg: 60 },
    { type: 'straight', len: 300 }, { type: 'turn', dir: 1, r: 100, deg: 110 },
    { type: 'straight', len: 340 },
  ] },
  { name: 'Uptown U-Turn', difficulty: 'Medium', segments: [
    { type: 'straight', len: 320 }, { type: 'turn', dir: 1, r: 45, deg: 175, width: 13, wallGap: 0.6 },
    { type: 'straight', len: 280 }, { type: 'turn', dir: -1, r: 60, deg: 90 },
    { type: 'straight', len: 160 }, { type: 'turn', dir: 1, r: 60, deg: 90 },
    { type: 'straight', len: 200 },
  ] },
  { name: 'Wildcat Weave', difficulty: 'Hard', segments: [
    { type: 'straight', len: 240 }, { type: 'turn', dir: 1, r: 42, deg: 70 },
    { type: 'turn', dir: -1, r: 42, deg: 70 }, { type: 'turn', dir: 1, r: 42, deg: 70 },
    { type: 'turn', dir: -1, r: 42, deg: 70 }, { type: 'turn', dir: 1, r: 42, deg: 70 },
    { type: 'straight', len: 240 }, { type: 'turn', dir: -1, r: 60, deg: 100 },
    { type: 'straight', len: 260 },
  ] },
  { name: 'Zephyr Zigzag', difficulty: 'Medium', segments: [
    { type: 'straight', len: 280 }, { type: 'turn', dir: 1, r: 60, deg: 55 },
    { type: 'straight', len: 120 }, { type: 'turn', dir: -1, r: 60, deg: 110 },
    { type: 'straight', len: 120 }, { type: 'turn', dir: 1, r: 60, deg: 110 },
    { type: 'straight', len: 120 }, { type: 'turn', dir: -1, r: 60, deg: 55 },
    { type: 'straight', len: 260 },
  ] },
  { name: 'Quarry Quake', difficulty: 'Hard', segments: [
    { type: 'straight', len: 220, width: 12, wallGap: 0.3 }, { type: 'turn', dir: -1, r: 40, deg: 140, width: 12, wallGap: 0.3 },
    { type: 'straight', len: 140 }, { type: 'turn', dir: 1, r: 40, deg: 140, width: 12, wallGap: 0.3 },
    { type: 'straight', len: 180, width: 17, wallGap: 3 }, { type: 'turn', dir: -1, r: 80, deg: 60 },
    { type: 'straight', len: 260 },
  ] },
  { name: 'Bandit Bluff', difficulty: 'Medium', segments: [
    { type: 'straight', len: 300 }, { type: 'turn', dir: 1, r: 70, deg: 90 },
    { type: 'straight', len: 160 }, { type: 'turn', dir: 1, r: 55, deg: 120 },
    { type: 'straight', len: 140 }, { type: 'turn', dir: -1, r: 55, deg: 120 },
    { type: 'straight', len: 280 },
  ] },
  { name: 'Sunset Slalom', difficulty: 'Medium', segments: [
    { type: 'straight', len: 260 }, { type: 'turn', dir: -1, r: 65, deg: 75 },
    { type: 'turn', dir: 1, r: 65, deg: 75 }, { type: 'turn', dir: -1, r: 65, deg: 75 },
    { type: 'turn', dir: 1, r: 65, deg: 75 }, { type: 'straight', len: 280 },
    { type: 'turn', dir: -1, r: 90, deg: 80 }, { type: 'straight', len: 240 },
  ] },
  { name: 'Fjord Freeway', difficulty: 'Easy', segments: [
    { type: 'straight', len: 400 }, { type: 'turn', dir: 1, r: 120, deg: 80 },
    { type: 'straight', len: 300 }, { type: 'turn', dir: -1, r: 110, deg: 50 },
    { type: 'straight', len: 260 }, { type: 'turn', dir: 1, r: 100, deg: 90 },
    { type: 'straight', len: 240 },
  ] },
  { name: "Dragon's Tail", difficulty: 'Hard', segments: [
    { type: 'straight', len: 220 }, { type: 'turn', dir: 1, r: 36, deg: 80 },
    { type: 'straight', len: 60 }, { type: 'turn', dir: -1, r: 36, deg: 90 },
    { type: 'straight', len: 60 }, { type: 'turn', dir: 1, r: 36, deg: 100 },
    { type: 'straight', len: 60 }, { type: 'turn', dir: -1, r: 36, deg: 110 },
    { type: 'straight', len: 200 }, { type: 'turn', dir: 1, r: 70, deg: 70 },
    { type: 'straight', len: 260 },
  ] },
  { name: 'Pendulum Pass', difficulty: 'Medium', segments: [
    { type: 'straight', len: 300 }, { type: 'turn', dir: 1, r: 58, deg: 130 },
    { type: 'straight', len: 170 }, { type: 'turn', dir: -1, r: 58, deg: 130 },
    { type: 'straight', len: 170 }, { type: 'turn', dir: 1, r: 58, deg: 70 },
    { type: 'straight', len: 280 },
  ] },
  { name: 'Grand Finale', difficulty: 'Hard', segments: [
    { type: 'straight', len: 300, width: 19, wallGap: 6 }, { type: 'turn', dir: 1, r: 46, deg: 110, width: 12, wallGap: 0.4 },
    { type: 'straight', len: 120 }, { type: 'turn', dir: -1, r: 40, deg: 90 },
    { type: 'turn', dir: 1, r: 40, deg: 90 }, { type: 'straight', len: 220, width: 18, wallGap: 5 },
    { type: 'turn', dir: 1, r: 44, deg: 160, width: 13, wallGap: 0.5 },
    { type: 'straight', len: 280, width: 16, wallGap: 2 },
  ] },

  // ── EXPANSION POOL ────────────────────────────────────────────────────────
  // Recipes proposed procedurally, then filtered against the same rules the
  // test suite enforces (closed-loop length 1600-3600, >50 centerline points,
  // <12-unit point spacing), so every one is known-raceable before it ships.
  // Difficulty drives corner radius and how much straight-line rest there is.
  { name: 'Aurora Arc', difficulty: 'Easy', segments: [
    { type: 'straight', len: 405 }, { type: 'turn', dir: 1, r: 95, deg: 38 },
    { type: 'straight', len: 340 }, { type: 'turn', dir: -1, r: 135, deg: 35 },
    { type: 'straight', len: 280 }, { type: 'turn', dir: 1, r: 135, deg: 98 },
    { type: 'turn', dir: -1, r: 100, deg: 65 },
  ] },
  { name: 'Basalt Bend', difficulty: 'Medium', segments: [
    { type: 'straight', len: 335 }, { type: 'turn', dir: 1, r: 55, deg: 101 },
    { type: 'straight', len: 165 }, { type: 'turn', dir: -1, r: 70, deg: 104 },
    { type: 'straight', len: 210 }, { type: 'turn', dir: 1, r: 85, deg: 126 },
    { type: 'straight', len: 245 },
  ] },
  { name: 'Cinder Circuit', difficulty: 'Hard', segments: [
    { type: 'straight', len: 240 }, { type: 'turn', dir: -1, r: 50, deg: 165 },
    { type: 'turn', dir: 1, r: 45, deg: 139 }, { type: 'turn', dir: -1, r: 60, deg: 115 },
    { type: 'turn', dir: 1, r: 55, deg: 93 }, { type: 'turn', dir: -1, r: 45, deg: 166 },
    { type: 'straight', len: 235 }, { type: 'turn', dir: 1, r: 40, deg: 89 },
    { type: 'straight', len: 130 }, { type: 'turn', dir: -1, r: 60, deg: 113 },
    { type: 'straight', len: 130 },
  ] },
  { name: 'Dune Dash', difficulty: 'Easy', segments: [
    { type: 'straight', len: 400, width: 19, wallGap: 5 }, { type: 'turn', dir: 1, r: 145, deg: 39, width: 14, wallGap: 0.5 },
    { type: 'straight', len: 340 }, { type: 'turn', dir: 1, r: 95, deg: 66 },
    { type: 'turn', dir: -1, r: 145, deg: 76 }, { type: 'turn', dir: 1, r: 90, deg: 72 },
  ] },
  { name: 'Echo Escarpment', difficulty: 'Medium', segments: [
    { type: 'straight', len: 295 }, { type: 'turn', dir: -1, r: 75, deg: 120 },
    { type: 'straight', len: 225 }, { type: 'turn', dir: 1, r: 65, deg: 84 },
    { type: 'turn', dir: -1, r: 75, deg: 86 }, { type: 'turn', dir: 1, r: 55, deg: 114 },
    { type: 'turn', dir: -1, r: 75, deg: 98 },
  ] },
  { name: 'Frost Furrow', difficulty: 'Easy', segments: [
    { type: 'straight', len: 330, width: 19, wallGap: 5 }, { type: 'turn', dir: -1, r: 120, deg: 45, width: 14, wallGap: 0.5 },
    { type: 'straight', len: 280 }, { type: 'turn', dir: 1, r: 115, deg: 41 },
    { type: 'straight', len: 350 }, { type: 'turn', dir: -1, r: 145, deg: 40 },
    { type: 'turn', dir: 1, r: 135, deg: 55 },
  ] },
  { name: 'Glacier Groove', difficulty: 'Medium', segments: [
    { type: 'straight', len: 355, width: 19, wallGap: 5 }, { type: 'turn', dir: -1, r: 55, deg: 92, width: 14, wallGap: 0.5 },
    { type: 'straight', len: 235 }, { type: 'turn', dir: 1, r: 85, deg: 61 },
    { type: 'straight', len: 320 }, { type: 'turn', dir: -1, r: 65, deg: 132 },
    { type: 'turn', dir: 1, r: 70, deg: 91 }, { type: 'turn', dir: -1, r: 80, deg: 126 },
    { type: 'straight', len: 180 }, { type: 'turn', dir: 1, r: 90, deg: 83 },
  ] },
  { name: 'Harbor Hairpin', difficulty: 'Hard', segments: [
    { type: 'straight', len: 255 }, { type: 'turn', dir: -1, r: 50, deg: 95 },
    { type: 'straight', len: 215 }, { type: 'turn', dir: 1, r: 55, deg: 129 },
    { type: 'straight', len: 145 }, { type: 'turn', dir: -1, r: 60, deg: 111 },
    { type: 'straight', len: 215 }, { type: 'turn', dir: 1, r: 55, deg: 132 },
    { type: 'turn', dir: -1, r: 45, deg: 121 }, { type: 'turn', dir: 1, r: 45, deg: 111 },
    { type: 'straight', len: 255 },
  ] },
  { name: 'Ionic Incline', difficulty: 'Medium', segments: [
    { type: 'straight', len: 285, width: 19, wallGap: 5 }, { type: 'turn', dir: 1, r: 65, deg: 61, width: 14, wallGap: 0.5 },
    { type: 'straight', len: 180 }, { type: 'turn', dir: -1, r: 90, deg: 80 },
    { type: 'straight', len: 165 }, { type: 'turn', dir: 1, r: 65, deg: 96 },
    { type: 'turn', dir: -1, r: 55, deg: 96 }, { type: 'turn', dir: 1, r: 55, deg: 75 },
    { type: 'straight', len: 175, width: 19, wallGap: 3 },
  ] },
  { name: 'Juniper Jump', difficulty: 'Easy', segments: [
    { type: 'straight', len: 365, width: 19, wallGap: 5 }, { type: 'turn', dir: -1, r: 110, deg: 64, width: 13, wallGap: 0.5 },
    { type: 'turn', dir: 1, r: 145, deg: 60 }, { type: 'turn', dir: -1, r: 90, deg: 96 },
    { type: 'turn', dir: 1, r: 150, deg: 36 }, { type: 'turn', dir: -1, r: 85, deg: 66 },
    { type: 'straight', len: 350, width: 17, wallGap: 4 },
  ] },
  { name: 'Kestrel Kick', difficulty: 'Medium', segments: [
    { type: 'straight', len: 345 }, { type: 'turn', dir: 1, r: 65, deg: 108 },
    { type: 'straight', len: 185 }, { type: 'turn', dir: -1, r: 95, deg: 82 },
    { type: 'turn', dir: -1, r: 55, deg: 134 }, { type: 'turn', dir: 1, r: 85, deg: 109 },
    { type: 'straight', len: 225 }, { type: 'turn', dir: 1, r: 90, deg: 64 },
  ] },
  { name: 'Lantern Ledge', difficulty: 'Easy', segments: [
    { type: 'straight', len: 440 }, { type: 'turn', dir: -1, r: 140, deg: 40 },
    { type: 'turn', dir: 1, r: 115, deg: 61 }, { type: 'turn', dir: -1, r: 110, deg: 38 },
    { type: 'straight', len: 345 }, { type: 'turn', dir: 1, r: 100, deg: 44 },
    { type: 'straight', len: 240 },
  ] },
  { name: 'Magma Mile', difficulty: 'Hard', segments: [
    { type: 'straight', len: 270 }, { type: 'turn', dir: -1, r: 55, deg: 149 },
    { type: 'turn', dir: 1, r: 45, deg: 147 }, { type: 'turn', dir: -1, r: 60, deg: 136 },
    { type: 'straight', len: 195 }, { type: 'turn', dir: 1, r: 55, deg: 150 },
    { type: 'turn', dir: -1, r: 40, deg: 88 }, { type: 'turn', dir: 1, r: 55, deg: 143 },
    { type: 'straight', len: 170 }, { type: 'turn', dir: -1, r: 55, deg: 87 },
    { type: 'straight', len: 210 }, { type: 'turn', dir: 1, r: 45, deg: 123 },
  ] },
  { name: 'Nomad Nine', difficulty: 'Medium', segments: [
    { type: 'straight', len: 355 }, { type: 'turn', dir: 1, r: 55, deg: 108 },
    { type: 'straight', len: 240 }, { type: 'turn', dir: -1, r: 60, deg: 118 },
    { type: 'turn', dir: 1, r: 90, deg: 80 }, { type: 'turn', dir: -1, r: 85, deg: 87 },
    { type: 'straight', len: 170 }, { type: 'turn', dir: 1, r: 70, deg: 122 },
    { type: 'turn', dir: -1, r: 80, deg: 73 },
  ] },
  { name: 'Obsidian Oval', difficulty: 'Easy', segments: [
    { type: 'straight', len: 330 }, { type: 'turn', dir: 1, r: 120, deg: 74 },
    { type: 'turn', dir: 1, r: 150, deg: 40 }, { type: 'turn', dir: -1, r: 105, deg: 42 },
    { type: 'straight', len: 290 }, { type: 'turn', dir: -1, r: 130, deg: 76 },
    { type: 'straight', len: 250 }, { type: 'turn', dir: 1, r: 90, deg: 55 },
  ] },
  { name: 'Petrel Pass', difficulty: 'Medium', segments: [
    { type: 'straight', len: 260, width: 19, wallGap: 5 }, { type: 'turn', dir: -1, r: 90, deg: 100, width: 13, wallGap: 0.5 },
    { type: 'straight', len: 195 }, { type: 'turn', dir: 1, r: 75, deg: 55 },
    { type: 'straight', len: 165 }, { type: 'turn', dir: -1, r: 65, deg: 133 },
    { type: 'turn', dir: 1, r: 70, deg: 56 }, { type: 'turn', dir: -1, r: 85, deg: 90 },
    { type: 'straight', len: 170 }, { type: 'turn', dir: 1, r: 60, deg: 128 },
  ] },
  { name: 'Quartz Quickstep', difficulty: 'Hard', segments: [
    { type: 'straight', len: 275 }, { type: 'turn', dir: 1, r: 60, deg: 158 },
    { type: 'straight', len: 150 }, { type: 'turn', dir: -1, r: 55, deg: 136 },
    { type: 'turn', dir: 1, r: 55, deg: 115 }, { type: 'turn', dir: -1, r: 50, deg: 160 },
    { type: 'turn', dir: 1, r: 45, deg: 133 }, { type: 'turn', dir: -1, r: 45, deg: 112 },
    { type: 'turn', dir: 1, r: 45, deg: 109 }, { type: 'turn', dir: -1, r: 40, deg: 147 },
    { type: 'straight', len: 110 }, { type: 'turn', dir: 1, r: 40, deg: 150 },
  ] },
  { name: 'Ridgeback Run', difficulty: 'Medium', segments: [
    { type: 'straight', len: 340 }, { type: 'turn', dir: -1, r: 60, deg: 93 },
    { type: 'straight', len: 150 }, { type: 'turn', dir: -1, r: 85, deg: 86 },
    { type: 'turn', dir: -1, r: 95, deg: 67 }, { type: 'turn', dir: 1, r: 55, deg: 94 },
    { type: 'straight', len: 315 }, { type: 'turn', dir: -1, r: 50, deg: 68 },
    { type: 'turn', dir: 1, r: 80, deg: 88 }, { type: 'turn', dir: -1, r: 85, deg: 105 },
  ] },
  { name: 'Solstice Sweep', difficulty: 'Easy', segments: [
    { type: 'straight', len: 345, width: 19, wallGap: 6 }, { type: 'turn', dir: 1, r: 115, deg: 63, width: 13, wallGap: 0.5 },
    { type: 'straight', len: 375 }, { type: 'turn', dir: -1, r: 125, deg: 92 },
    { type: 'straight', len: 270 }, { type: 'turn', dir: 1, r: 145, deg: 58 },
  ] },
  { name: 'Thunder Throat', difficulty: 'Hard', segments: [
    { type: 'straight', len: 230 }, { type: 'turn', dir: -1, r: 65, deg: 86 },
    { type: 'straight', len: 140 }, { type: 'turn', dir: 1, r: 55, deg: 166 },
    { type: 'straight', len: 125 }, { type: 'turn', dir: -1, r: 50, deg: 112 },
    { type: 'turn', dir: 1, r: 50, deg: 85 }, { type: 'turn', dir: -1, r: 50, deg: 82 },
    { type: 'turn', dir: 1, r: 60, deg: 136 }, { type: 'turn', dir: -1, r: 55, deg: 103 },
  ] },
  { name: 'Umber Undulation', difficulty: 'Medium', segments: [
    { type: 'straight', len: 275 }, { type: 'turn', dir: 1, r: 55, deg: 122 },
    { type: 'straight', len: 155 }, { type: 'turn', dir: -1, r: 75, deg: 65 },
    { type: 'turn', dir: 1, r: 60, deg: 63 }, { type: 'turn', dir: -1, r: 60, deg: 95 },
    { type: 'straight', len: 175 }, { type: 'turn', dir: 1, r: 55, deg: 81 },
    { type: 'turn', dir: -1, r: 65, deg: 94 },
  ] },
  { name: 'Vulcan Vault', difficulty: 'Hard', segments: [
    { type: 'straight', len: 280 }, { type: 'turn', dir: 1, r: 45, deg: 161 },
    { type: 'straight', len: 240 }, { type: 'turn', dir: -1, r: 40, deg: 139 },
    { type: 'straight', len: 135 }, { type: 'turn', dir: 1, r: 60, deg: 89 },
    { type: 'turn', dir: -1, r: 45, deg: 120 }, { type: 'turn', dir: 1, r: 55, deg: 141 },
    { type: 'straight', len: 140 }, { type: 'turn', dir: -1, r: 50, deg: 93 },
    { type: 'turn', dir: 1, r: 55, deg: 120 },
  ] },
  // Reshaped: the old lap crossed itself at 37% and 66%. It was one left
  // sweeper followed by three rights, and that shape FOLDS BACK — a search
  // over 182,000 variations of it found not one set of numbers that both
  // clears itself and leaves room for the closing connector. So the sweepers
  // all turn the same way now: a flowing three-corner circuit, which is what
  // an Easy track is for anyway, at exactly the length it was before.
  { name: 'Windrow Way', difficulty: 'Easy', segments: [
    { type: 'straight', len: 345, width: 20, wallGap: 6 }, { type: 'turn', dir: -1, r: 140, deg: 100, width: 13, wallGap: 0.5 },
    { type: 'straight', len: 440 }, { type: 'turn', dir: -1, r: 130, deg: 100 },
    { type: 'straight', len: 305 }, { type: 'turn', dir: -1, r: 140, deg: 100 },
  ] },
  { name: 'Xenon Xing', difficulty: 'Medium', segments: [
    { type: 'straight', len: 330, width: 19, wallGap: 4 }, { type: 'turn', dir: -1, r: 60, deg: 81, width: 13, wallGap: 0.5 },
    { type: 'straight', len: 250 }, { type: 'turn', dir: 1, r: 80, deg: 55 },
    { type: 'straight', len: 185 }, { type: 'turn', dir: -1, r: 55, deg: 103 },
    { type: 'straight', len: 305 }, { type: 'turn', dir: 1, r: 95, deg: 126 },
  ] },
  { name: 'Yarrow Yaw', difficulty: 'Easy', segments: [
    { type: 'straight', len: 455, width: 19, wallGap: 5 }, { type: 'turn', dir: -1, r: 95, deg: 87, width: 13, wallGap: 0.5 },
    { type: 'straight', len: 295 }, { type: 'turn', dir: 1, r: 115, deg: 103 },
    { type: 'turn', dir: -1, r: 115, deg: 88 }, { type: 'turn', dir: 1, r: 110, deg: 84 },
  ] },
  { name: 'Zenith Zip', difficulty: 'Medium', segments: [
    { type: 'straight', len: 330 }, { type: 'turn', dir: 1, r: 65, deg: 93 },
    { type: 'turn', dir: -1, r: 70, deg: 112 }, { type: 'turn', dir: 1, r: 55, deg: 126 },
    { type: 'straight', len: 210 }, { type: 'turn', dir: -1, r: 60, deg: 59 },
    { type: 'straight', len: 180 }, { type: 'turn', dir: 1, r: 55, deg: 65 },
  ] },
  { name: 'Anvil Apex', difficulty: 'Hard', segments: [
    { type: 'straight', len: 250 }, { type: 'turn', dir: 1, r: 55, deg: 145 },
    { type: 'turn', dir: -1, r: 50, deg: 135 }, { type: 'turn', dir: 1, r: 55, deg: 93 },
    { type: 'turn', dir: -1, r: 65, deg: 85 }, { type: 'turn', dir: 1, r: 65, deg: 155 },
    { type: 'straight', len: 180 }, { type: 'turn', dir: -1, r: 50, deg: 99 },
    { type: 'straight', len: 125 }, { type: 'turn', dir: 1, r: 65, deg: 170 },
  ] },
  { name: 'Bramble Bight', difficulty: 'Medium', segments: [
    { type: 'straight', len: 260 }, { type: 'turn', dir: -1, r: 70, deg: 96 },
    { type: 'straight', len: 170 }, { type: 'turn', dir: 1, r: 60, deg: 116 },
    { type: 'straight', len: 205 }, { type: 'turn', dir: -1, r: 90, deg: 131 },
    { type: 'straight', len: 165 }, { type: 'turn', dir: 1, r: 70, deg: 106 },
  ] },
  { name: 'Cinnabar Chute', difficulty: 'Hard', segments: [
    { type: 'straight', len: 230 }, { type: 'turn', dir: 1, r: 45, deg: 120 },
    { type: 'straight', len: 210 }, { type: 'turn', dir: -1, r: 50, deg: 155 },
    { type: 'straight', len: 190 }, { type: 'turn', dir: 1, r: 55, deg: 84 },
    { type: 'straight', len: 205 }, { type: 'turn', dir: -1, r: 45, deg: 92 },
    { type: 'straight', len: 150 },
  ] },
  { name: 'Driftwood Drop', difficulty: 'Easy', segments: [
    { type: 'straight', len: 365 }, { type: 'turn', dir: 1, r: 145, deg: 39 },
    { type: 'turn', dir: -1, r: 145, deg: 99 }, { type: 'turn', dir: 1, r: 90, deg: 88 },
    { type: 'straight', len: 335 }, { type: 'turn', dir: -1, r: 105, deg: 61 },
  ] },
  { name: 'Elkhorn Elbow', difficulty: 'Medium', segments: [
    { type: 'straight', len: 260 }, { type: 'turn', dir: -1, r: 65, deg: 84 },
    { type: 'straight', len: 215 }, { type: 'turn', dir: 1, r: 55, deg: 65 },
    { type: 'turn', dir: -1, r: 85, deg: 98 }, { type: 'turn', dir: 1, r: 65, deg: 115 },
    { type: 'straight', len: 305 }, { type: 'turn', dir: -1, r: 65, deg: 108 },
    { type: 'straight', len: 210 }, { type: 'turn', dir: 1, r: 55, deg: 113 },
  ] },
  { name: 'Flint Fork', difficulty: 'Medium', segments: [
    { type: 'straight', len: 275 }, { type: 'turn', dir: 1, r: 75, deg: 60 },
    { type: 'turn', dir: -1, r: 60, deg: 133 }, { type: 'turn', dir: 1, r: 70, deg: 81 },
    { type: 'turn', dir: -1, r: 80, deg: 110 }, { type: 'turn', dir: 1, r: 55, deg: 94 },
    { type: 'turn', dir: -1, r: 75, deg: 111 }, { type: 'turn', dir: 1, r: 70, deg: 57 },
    { type: 'straight', len: 300 },
  ] },
  // Reshaped: the old lap crossed ITSELF at 38% and 69%, so the walls of the
  // later section stood inside the earlier one's road. Same nine segments,
  // same character, but the two right-handers now open the loop out instead
  // of folding it back over itself. See the self-intersection test in
  // __tests__/games/dailyRacer/tracks.test.js.
  { name: 'Gulch Gauntlet', difficulty: 'Hard', segments: [
    { type: 'straight', len: 240, width: 19, wallGap: 5 }, { type: 'turn', dir: 1, r: 45, deg: 150, width: 13, wallGap: 0.5 },
    { type: 'straight', len: 175 }, { type: 'turn', dir: -1, r: 40, deg: 85 },
    { type: 'straight', len: 135 }, { type: 'turn', dir: 1, r: 55, deg: 135 },
    { type: 'straight', len: 190 }, { type: 'turn', dir: -1, r: 40, deg: 115 },
    { type: 'straight', len: 150, width: 19, wallGap: 3 },
  ] },
  { name: 'Hollow Hook', difficulty: 'Easy', segments: [
    { type: 'straight', len: 370, width: 19, wallGap: 5 }, { type: 'turn', dir: -1, r: 125, deg: 101, width: 14, wallGap: 0.5 },
    { type: 'turn', dir: 1, r: 100, deg: 71 }, { type: 'turn', dir: -1, r: 85, deg: 92 },
    { type: 'straight', len: 350 }, { type: 'turn', dir: 1, r: 150, deg: 97 },
  ] },
  { name: 'Inlet Inversion', difficulty: 'Medium', segments: [
    { type: 'straight', len: 320 }, { type: 'turn', dir: -1, r: 95, deg: 125 },
    { type: 'turn', dir: 1, r: 65, deg: 62 }, { type: 'turn', dir: -1, r: 60, deg: 130 },
    { type: 'turn', dir: 1, r: 75, deg: 134 }, { type: 'turn', dir: -1, r: 80, deg: 88 },
    { type: 'straight', len: 160 },
  ] },
  { name: 'Jetty Jolt', difficulty: 'Medium', segments: [
    { type: 'straight', len: 295 }, { type: 'turn', dir: 1, r: 55, deg: 106 },
    { type: 'turn', dir: -1, r: 80, deg: 87 }, { type: 'turn', dir: 1, r: 75, deg: 125 },
    { type: 'straight', len: 285 }, { type: 'turn', dir: -1, r: 95, deg: 106 },
    { type: 'turn', dir: 1, r: 70, deg: 71 },
  ] },
  { name: 'Kiln Kink', difficulty: 'Hard', segments: [
    { type: 'straight', len: 270 }, { type: 'turn', dir: 1, r: 40, deg: 112 },
    { type: 'straight', len: 115 }, { type: 'turn', dir: -1, r: 60, deg: 89 },
    { type: 'turn', dir: 1, r: 40, deg: 143 }, { type: 'turn', dir: -1, r: 55, deg: 103 },
    { type: 'turn', dir: 1, r: 65, deg: 148 }, { type: 'turn', dir: -1, r: 40, deg: 83 },
    { type: 'turn', dir: 1, r: 40, deg: 87 }, { type: 'turn', dir: -1, r: 60, deg: 155 },
  ] },
  { name: 'Limestone Loop', difficulty: 'Easy', segments: [
    { type: 'straight', len: 380 }, { type: 'turn', dir: -1, r: 110, deg: 40 },
    { type: 'straight', len: 280 }, { type: 'turn', dir: 1, r: 145, deg: 61 },
    { type: 'turn', dir: -1, r: 100, deg: 71 }, { type: 'turn', dir: 1, r: 115, deg: 55 },
    { type: 'straight', len: 385 },
  ] },
  { name: 'Mirage Meander', difficulty: 'Easy', segments: [
    { type: 'straight', len: 375, width: 18, wallGap: 4 }, { type: 'turn', dir: -1, r: 90, deg: 35, width: 13, wallGap: 0.5 },
    { type: 'turn', dir: 1, r: 95, deg: 46 }, { type: 'turn', dir: -1, r: 145, deg: 38 },
    { type: 'straight', len: 315 }, { type: 'turn', dir: 1, r: 125, deg: 67 },
    { type: 'straight', len: 270 }, { type: 'turn', dir: -1, r: 110, deg: 61 },
  ] },
  { name: 'Northwind Notch', difficulty: 'Medium', segments: [
    { type: 'straight', len: 335 }, { type: 'turn', dir: -1, r: 70, deg: 131 },
    { type: 'straight', len: 150 }, { type: 'turn', dir: 1, r: 85, deg: 106 },
    { type: 'straight', len: 220 }, { type: 'turn', dir: -1, r: 70, deg: 95 },
    { type: 'straight', len: 280 },
  ] },
  { name: 'Onyx Overpass', difficulty: 'Hard', segments: [
    { type: 'straight', len: 225 }, { type: 'turn', dir: -1, r: 65, deg: 146 },
    { type: 'turn', dir: 1, r: 60, deg: 119 }, { type: 'turn', dir: -1, r: 60, deg: 83 },
    { type: 'straight', len: 215 }, { type: 'turn', dir: 1, r: 40, deg: 88 },
    { type: 'straight', len: 250 }, { type: 'turn', dir: -1, r: 45, deg: 122 },
    { type: 'turn', dir: 1, r: 50, deg: 97 }, { type: 'turn', dir: -1, r: 60, deg: 144 },
    { type: 'turn', dir: 1, r: 45, deg: 106 },
  ] },
  { name: 'Pinnacle Plunge', difficulty: 'Hard', segments: [
    { type: 'straight', len: 270, width: 19, wallGap: 6 }, { type: 'turn', dir: 1, r: 40, deg: 125, width: 14, wallGap: 0.5 },
    { type: 'straight', len: 215 }, { type: 'turn', dir: -1, r: 50, deg: 100 },
    { type: 'turn', dir: 1, r: 60, deg: 162 }, { type: 'turn', dir: -1, r: 40, deg: 111 },
    { type: 'turn', dir: 1, r: 65, deg: 96 }, { type: 'turn', dir: -1, r: 55, deg: 91 },
    { type: 'turn', dir: 1, r: 55, deg: 119 }, { type: 'turn', dir: -1, r: 50, deg: 121 },
    { type: 'straight', len: 250 }, { type: 'turn', dir: 1, r: 55, deg: 152 },
  ] },
  { name: 'Quiver Quay', difficulty: 'Medium', segments: [
    { type: 'straight', len: 370 }, { type: 'turn', dir: -1, r: 80, deg: 106 },
    { type: 'straight', len: 280 }, { type: 'turn', dir: 1, r: 70, deg: 116 },
    { type: 'straight', len: 155 }, { type: 'turn', dir: -1, r: 55, deg: 104 },
    { type: 'turn', dir: 1, r: 90, deg: 70 },
  ] },
  { name: 'Rimrock Ribbon', difficulty: 'Easy', segments: [
    { type: 'straight', len: 375, width: 20, wallGap: 5 }, { type: 'turn', dir: 1, r: 105, deg: 61, width: 12, wallGap: 0.5 },
    { type: 'turn', dir: -1, r: 150, deg: 102 }, { type: 'turn', dir: 1, r: 95, deg: 53 },
    { type: 'turn', dir: -1, r: 120, deg: 42 }, { type: 'turn', dir: -1, r: 135, deg: 90 },
    { type: 'turn', dir: 1, r: 95, deg: 90 }, { type: 'turn', dir: -1, r: 100, deg: 84 },
  ] },
  { name: 'Saltflat Straight', difficulty: 'Easy', segments: [
    { type: 'straight', len: 460 }, { type: 'turn', dir: 1, r: 105, deg: 63 },
    { type: 'turn', dir: -1, r: 110, deg: 42 }, { type: 'turn', dir: 1, r: 135, deg: 73 },
    { type: 'turn', dir: -1, r: 145, deg: 92 }, { type: 'turn', dir: 1, r: 105, deg: 64 },
    { type: 'turn', dir: -1, r: 120, deg: 99 }, { type: 'turn', dir: 1, r: 130, deg: 40 },
  ] },
  { name: 'Talon Twist', difficulty: 'Hard', segments: [
    { type: 'straight', len: 210 }, { type: 'turn', dir: 1, r: 40, deg: 119 },
    { type: 'straight', len: 170 }, { type: 'turn', dir: -1, r: 60, deg: 87 },
    { type: 'straight', len: 200 }, { type: 'turn', dir: 1, r: 45, deg: 164 },
    { type: 'turn', dir: -1, r: 45, deg: 162 }, { type: 'turn', dir: 1, r: 60, deg: 147 },
    { type: 'straight', len: 140 },
  ] },
  { name: 'Updraft Uphill', difficulty: 'Medium', segments: [
    { type: 'straight', len: 265 }, { type: 'turn', dir: 1, r: 85, deg: 68 },
    { type: 'straight', len: 180 }, { type: 'turn', dir: -1, r: 90, deg: 83 },
    { type: 'straight', len: 275 }, { type: 'turn', dir: 1, r: 85, deg: 113 },
    { type: 'straight', len: 205 }, { type: 'turn', dir: -1, r: 85, deg: 66 },
    { type: 'straight', len: 185 },
  ] },
  // Reshaped: THIS IS THE ONE PEOPLE REPORTED — "random walls in the middle
  // of the track". The lap crossed itself square at 6% and 39%, so the wall
  // of the fifth segment stood right across the opening straight, with the
  // road carrying on behind it. The 166° hairpin was what folded it back;
  // opening it to 100° over a wider radius sends the return leg past the
  // start instead of through it.
  { name: 'Verglas Veer', difficulty: 'Hard', segments: [
    { type: 'straight', len: 230 }, { type: 'turn', dir: 1, r: 40, deg: 70 },
    { type: 'straight', len: 180 }, { type: 'turn', dir: 1, r: 60, deg: 100 },
    { type: 'straight', len: 255 }, { type: 'turn', dir: 1, r: 60, deg: 105 },
    { type: 'straight', len: 145 }, { type: 'turn', dir: -1, r: 60, deg: 150 },
    { type: 'straight', len: 195 },
  ] },
  { name: 'Willow Wend', difficulty: 'Easy', segments: [
    { type: 'straight', len: 420 }, { type: 'turn', dir: 1, r: 100, deg: 98 },
    { type: 'turn', dir: -1, r: 135, deg: 48 }, { type: 'turn', dir: 1, r: 85, deg: 86 },
    { type: 'turn', dir: -1, r: 130, deg: 76 }, { type: 'turn', dir: 1, r: 115, deg: 58 },
    { type: 'straight', len: 395 },
  ] },
  { name: 'Zircon Zag', difficulty: 'Medium', segments: [
    { type: 'straight', len: 295, width: 20, wallGap: 3 }, { type: 'turn', dir: -1, r: 55, deg: 116, width: 13, wallGap: 0.5 },
    { type: 'straight', len: 250 }, { type: 'turn', dir: 1, r: 60, deg: 56 },
    { type: 'turn', dir: -1, r: 80, deg: 67 }, { type: 'turn', dir: -1, r: 65, deg: 80 },
    { type: 'straight', len: 175 }, { type: 'turn', dir: 1, r: 65, deg: 77 },
    { type: 'straight', len: 245 }, { type: 'turn', dir: -1, r: 70, deg: 129 },
  ] },
];

export const TRACKS = DEFS.map(buildTrack);
