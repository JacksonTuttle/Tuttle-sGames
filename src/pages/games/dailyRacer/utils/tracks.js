/**
 * tracks.js — the Daily Racer track pool.
 *
 * Tracks are authored as Trackmania-style segment recipes and compiled into a
 * centerline polyline the physics and renderer share:
 *   { type: 'straight', len }                 — drive straight for len units
 *   { type: 'turn', dir: 1|-1, r, deg }       — arc: dir 1 = right, -1 = left
 *
 * buildTrack() compiles a recipe into:
 *   points      [{ x, z }]  centerline, ~6-unit spacing
 *   headings    [rad]       tangent at each point
 *   length      total centerline length (units)
 *   checkpoints [idx]       ordered indices the car must pass (anti-cutting)
 *   finishIdx   last index — crossing it (after all CPs) stops the clock
 *
 * Car speed tops out ~92 u/s, so 1300-2400-unit tracks run ~20-45 seconds.
 */

export const TRACK_WIDTH = 15;          // drivable asphalt width
export const SHOULDER    = 2;           // painted edge — still on-road
const STEP = 6;                          // centerline sampling distance

export function buildTrack(def) {
  const points = [{ x: 0, z: 0 }];
  const headings = [0];                  // 0 = facing -Z? we use +Z-forward = heading 0 → dx=sin, dz=-cos... keep math simple:
  let x = 0, z = 0, h = 0;               // heading 0 faces -Z (into the screen)

  const emit = () => { points.push({ x, z }); headings.push(h); };

  for (const seg of def.segments) {
    if (seg.type === 'straight') {
      const steps = Math.max(1, Math.round(seg.len / STEP));
      const d = seg.len / steps;
      for (let i = 0; i < steps; i++) {
        x += Math.sin(h) * d;
        z += -Math.cos(h) * d;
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
        emit();
      }
    }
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
      { type: 'turn', dir: -1, r: 48, deg: 150 },
      { type: 'straight', len: 460 },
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
];

export const TRACKS = DEFS.map(buildTrack);
