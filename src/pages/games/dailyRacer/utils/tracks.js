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

// Cubic Hermite basis — used to close the loop (see buildTrack). P1/M1 are
// the starting point/tangent, P2/M2 the ending point/tangent; both position
// AND derivative match exactly at s=0 and s=1, so the connector attaches to
// the track with no kink and lands exactly on the start with the start's
// exact heading.
function hermitePoint(P1, M1, P2, M2, s) {
  const s2 = s * s, s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s;
  const h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
  return {
    x: h00 * P1.x + h10 * M1.x + h01 * P2.x + h11 * M2.x,
    z: h00 * P1.z + h10 * M1.z + h01 * P2.z + h11 * M2.z,
  };
}
function hermiteDeriv(P1, M1, P2, M2, s) {
  const s2 = s * s;
  const h00d = 6 * s2 - 6 * s, h10d = 3 * s2 - 4 * s + 1;
  const h01d = -6 * s2 + 6 * s, h11d = 3 * s2 - 2 * s;
  return {
    x: h00d * P1.x + h10d * M1.x + h01d * P2.x + h11d * M2.x,
    z: h00d * P1.z + h10d * M1.z + h01d * P2.z + h11d * M2.z,
  };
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

    const sampleLeg = (A, TA, B, TB) => {
      const dist = Math.hypot(B.x - A.x, B.z - A.z);
      const L = Math.max(dist * 0.5, 30);
      const M1 = { x: TA.x * L, z: TA.z * L }, M2 = { x: TB.x * L, z: TB.z * L };
      const COARSE = 24;
      let approxLen = 0, prev = A;
      for (let i = 1; i <= COARSE; i++) {
        const cur = hermitePoint(A, M1, B, M2, i / COARSE);
        approxLen += Math.hypot(cur.x - prev.x, cur.z - prev.z);
        prev = cur;
      }
      const steps = Math.min(300, Math.max(6, Math.round(approxLen / STEP)));
      const pts = [];
      for (let i = 1; i <= steps; i++) {
        const s = i / steps;
        const p = hermitePoint(A, M1, B, M2, s);
        const d = hermiteDeriv(A, M1, B, M2, s);
        pts.push({ x: p.x, z: p.z, hdg: Math.atan2(d.x, -d.z) });
      }
      return pts;
    };
    const clearsBody = (legPts) => {
      for (const c of legPts) {
        for (const b of bodyPts) {
          if (Math.hypot(c.x - b.x, c.z - b.z) < minClear) return false;
        }
      }
      return true;
    };

    let legs = null;

    // 1) Direct — shortest and most natural-feeling, works for most tracks.
    const direct = sampleLeg(P1, T1, P2, T2);
    if (clearsBody(direct)) legs = [direct];

    // 2) Otherwise detour around an outward waypoint, escalating the margin
    //    only as far as actually needed to clear the existing road.
    if (!legs) {
      let cx = 0, cz = 0;
      for (const p of bodyPts) { cx += p.x; cz += p.z; }
      cx /= bodyPts.length; cz /= bodyPts.length;
      let rMax = 0;
      for (const p of bodyPts) rMax = Math.max(rMax, Math.hypot(p.x - cx, p.z - cz));

      const midX = (P1.x + P2.x) / 2, midZ = (P1.z + P2.z) / 2;
      let dirX = midX - cx, dirZ = midZ - cz;
      let dirLen = Math.hypot(dirX, dirZ);
      if (dirLen < 1) { dirX = 1; dirZ = 0; dirLen = 1; }   // degenerate — pick an arbitrary outward side
      dirX /= dirLen; dirZ /= dirLen;

      let twx = P2.x - P1.x, twz = P2.z - P1.z;
      const twLen = Math.hypot(twx, twz) || 1;
      twx /= twLen; twz /= twLen;
      const TW = { x: twx, z: twz };   // shared "through" tangent at the waypoint — no kink there

      const margins = [0.25, 0.5, 0.85, 1.3, 2.0];
      for (const mf of margins) {
        const orbitR = rMax * mf + 60;
        const W = { x: cx + dirX * orbitR, z: cz + dirZ * orbitR };
        const leg1 = sampleLeg(P1, T1, W, TW);
        const leg2 = sampleLeg(W, TW, P2, T2);
        if (clearsBody(leg1.concat(leg2))) { legs = [leg1, leg2]; break; }
      }
      if (!legs) {
        // Every margin tried still grazed — use the widest anyway rather
        // than fail to compile the track (none of the current 16 tracks hit
        // this in practice; verified by scripted check).
        const orbitR = rMax * margins[margins.length - 1] + 60;
        const W = { x: cx + dirX * orbitR, z: cz + dirZ * orbitR };
        legs = [sampleLeg(P1, T1, W, TW), sampleLeg(W, TW, P2, T2)];
      }
    }

    const targetWidth = def.width ?? TRACK_WIDTH;
    const targetGap = def.wallGap ?? WALL_GAP;
    for (let li = 0; li < legs.length; li++) {
      const leg = legs[li];
      const isLastLeg = li === legs.length - 1;
      for (let i = 0; i < leg.length; i++) {
        const isVeryLast = isLastLeg && i === leg.length - 1;
        x = leg[i].x; z = leg[i].z;
        h = isVeryLast ? 0 : leg[i].hdg;
        width += (targetWidth - width) * RAMP;
        wallGap += (targetGap - wallGap) * RAMP;
        emit();
      }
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
    name: 'Red Bull Ring', difficulty: 'Hard',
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
];

export const TRACKS = DEFS.map(buildTrack);
