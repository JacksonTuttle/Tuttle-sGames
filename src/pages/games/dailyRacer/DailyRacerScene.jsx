/**
 * DailyRacerScene — the Three.js view for Daily Racer.
 *
 * - Trackmania-style ribbon road built from the track centerline
 * - Rocket League chase camera: sits behind the car, lerps smoothly, looks
 *   through the car down the road
 * - F1 start gantry with five red lights over the start line
 * - Input: hold anywhere = throttle, pointer x-position = steering
 *   (arrow keys / WASD on desktop). Input only moves the car once the game
 *   phase is 'racing' — jump starts are physically impossible.
 */
import { useRef, useMemo, useLayoutEffect } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { TRACK_WIDTH, WALL_GAP } from './utils/tracks';
import { themeForTrack } from './utils/themes';
import { stepCar, MAX_SPEED } from './utils/physics';

const ROAD_Y = 0.02;

// ── ROAD RIBBON ───────────────────────────────────────────────────────────────
// A handful of these building-block components (marked `export`) are reused
// as-is by GrandPrixScene.jsx for multiplayer racing on the same tracks —
// track/scenery rendering doesn't need to change for that, only the car(s)
// and camera rig do. Left otherwise untouched so Daily Racer itself can't
// regress from that reuse.
export function RoadMesh({ track }) {
  const geom = useMemo(() => {
    const pts = track.points;
    const verts = [];
    const uvs = [];
    for (let i = 0; i < pts.length; i++) {
      const h = track.headings[i];
      const half = (track.widths?.[i] ?? TRACK_WIDTH) / 2;
      const px = Math.cos(h), pz = Math.sin(h);   // perpendicular (right side)
      verts.push(pts[i].x - px * half, ROAD_Y, pts[i].z - pz * half);
      verts.push(pts[i].x + px * half, ROAD_Y, pts[i].z + pz * half);
      uvs.push(0, i * 0.25, 1, i * 0.25);
    }
    const idx = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = i * 2, b = i * 2 + 1, c = i * 2 + 2, d = i * 2 + 3;
      idx.push(a, b, c, b, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }, [track]);

  return (
    <mesh geometry={geom} receiveShadow>
      <meshLambertMaterial color="#3d4149" side={THREE.DoubleSide} />
    </mesh>
  );
}

// Barrier walls lining both edges — Trackmania-style light rails
export function WallMeshes({ track }) {
  const geoms = useMemo(() => {
    const pts = track.points;
    const H = 1.5;
    const makeSide = (sign) => {
      const verts = [];
      for (let i = 0; i < pts.length; i++) {
        const h = track.headings[i];
        const off = (track.widths?.[i] ?? TRACK_WIDTH) / 2 + (track.wallGaps?.[i] ?? WALL_GAP);
        const px = Math.cos(h), pz = Math.sin(h);
        const x = pts[i].x + sign * px * off;
        const z = pts[i].z + sign * pz * off;
        verts.push(x, 0, z, x, H, z);
      }
      const idx = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const a = i * 2, b = i * 2 + 1, c = i * 2 + 2, d = i * 2 + 3;
        idx.push(a, b, c, b, d, c);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    };
    return [makeSide(-1), makeSide(1)];
  }, [track]);

  return (
    <>
      <mesh geometry={geoms[0]} castShadow><meshLambertMaterial color="#dde1e8" side={THREE.DoubleSide} /></mesh>
      <mesh geometry={geoms[1]} castShadow><meshLambertMaterial color="#dde1e8" side={THREE.DoubleSide} /></mesh>
    </>
  );
}

// White edge lines along both sides of the road
export function EdgeLines({ track }) {
  const geom = useMemo(() => {
    const pts = track.points;
    const makeSide = (sign) => {
      const v = [];
      for (let i = 0; i < pts.length; i++) {
        const h = track.headings[i];
        const half = (track.widths?.[i] ?? TRACK_WIDTH) / 2;
        const px = Math.cos(h), pz = Math.sin(h);
        v.push(new THREE.Vector3(pts[i].x + sign * px * (half - 0.5), ROAD_Y + 0.02, pts[i].z + sign * pz * (half - 0.5)));
      }
      return new THREE.BufferGeometry().setFromPoints(v);
    };
    return [makeSide(-1), makeSide(1)];
  }, [track]);

  return (
    <>
      <line geometry={geom[0]}><lineBasicMaterial color="#e8e8ee" /></line>
      <line geometry={geom[1]}><lineBasicMaterial color="#e8e8ee" /></line>
    </>
  );
}

// Checkpoint arches + checkered finish strip
export function TrackMarkers({ track }) {
  const markers = useMemo(() => {
    const make = (idx) => {
      const p = track.points[idx];
      const h = track.headings[idx];
      return { x: p.x, z: p.z, rotY: -h, width: track.widths?.[idx] ?? TRACK_WIDTH };
    };
    return {
      cps: track.checkpoints.map(make),
      finish: make(track.finishIdx),
      start: make(0),
    };
  }, [track]);

  const arch = (m, color, key) => (
    <group key={key} position={[m.x, 0, m.z]} rotation={[0, m.rotY, 0]}>
      {[-1, 1].map(s => (
        <mesh key={s} position={[s * (m.width / 2 + 1), 3, 0]} castShadow>
          <boxGeometry args={[0.7, 6, 0.7]} />
          <meshLambertMaterial color="#d8dce4" />
        </mesh>
      ))}
      <mesh position={[0, 6.2, 0]}>
        <boxGeometry args={[m.width + 3.4, 0.9, 0.9]} />
        <meshLambertMaterial color={color} />
      </mesh>
    </group>
  );

  return (
    <>
      {markers.cps.map((m, i) => arch(m, '#3b82f6', `cp${i}`))}
      {arch(markers.finish, '#d4af6a', 'fin')}
      {/* Checkered strip on the road at the finish */}
      <group position={[markers.finish.x, ROAD_Y + 0.03, markers.finish.z]} rotation={[0, markers.finish.rotY, 0]}>
        {Array.from({ length: 8 }, (_, i) => (
          <mesh key={i} position={[-markers.finish.width / 2 + (i + 0.5) * (markers.finish.width / 8), 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[markers.finish.width / 8, 3]} />
            <meshBasicMaterial color={i % 2 ? '#111' : '#f4f4f4'} />
          </mesh>
        ))}
      </group>
    </>
  );
}

// A roadside "FINISH" warning board (yellow/black caution stripes, like a
// real corner-warning board) planted a bit before the finish line, so
// there's a visible heads-up before you're actually on top of it.
function useFinishSignTexture() {
  return useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#15181e';
    const stripeBand = (top) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, top, 256, 26);
      ctx.clip();
      for (let sx = -40; sx < 296; sx += 26) {
        ctx.save();
        ctx.translate(sx, top + 13);
        ctx.rotate(Math.PI / 5);
        ctx.fillRect(-7, -40, 14, 80);
        ctx.restore();
      }
      ctx.restore();
    };
    stripeBand(0);
    stripeBand(102);
    ctx.fillStyle = '#15181e';
    ctx.font = 'bold 44px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('FINISH', 128, 65);
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }, []);
}
export function FinishAheadSign({ track }) {
  const tex = useFinishSignTexture();
  const m = useMemo(() => {
    const idx = Math.max(0, track.finishIdx - 15);
    const p = track.points[idx];
    const h = track.headings[idx];
    return { x: p.x, z: p.z, rotY: -h, width: track.widths?.[idx] ?? TRACK_WIDTH };
  }, [track]);

  return (
    <group position={[m.x, 0, m.z]} rotation={[0, m.rotY, 0]}>
      <mesh position={[m.width / 2 + 2.4, 2, 0]} castShadow>
        <cylinderGeometry args={[0.14, 0.14, 4, 8]} />
        <meshLambertMaterial color="#2c2f36" />
      </mesh>
      <mesh position={[m.width / 2 + 2.4, 3.6, 0]} rotation={[0, -0.55, 0]} castShadow>
        <planeGeometry args={[2.6, 1.3]} />
        <meshBasicMaterial map={tex} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

// ── SCENERY — mountains, grandstands and trees instead of flat grass ─────────
function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Deterministic per-track seed so every track gets its own scenery layout
// instead of all sharing the exact same arrangement.
function trackSeed(name, salt) {
  let h = salt >>> 0;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 2654435761);
  return (h ^ (h >>> 16)) >>> 0;
}

// How far (x, z) is from the nearest wall ANYWHERE along the track — not
// just at the point it was offset from. Now that tracks loop back to the
// start, a spot that's clear of its own local segment can still be close to
// (or inside) a completely different part of the lap, which is why trees and
// grandstands could end up sitting on the road. Positive = clear everywhere.
function trackClearance(track, x, z) {
  let best = Infinity;
  const pts = track.points, widths = track.widths, gaps = track.wallGaps;
  for (let i = 0; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - x, pts[i].z - z);
    const footprint = (widths?.[i] ?? TRACK_WIDTH) / 2 + (gaps?.[i] ?? WALL_GAP);
    const c = d - footprint;
    if (c < best) best = c;
  }
  return best;
}

// A ring of low-poly peaks well outside the walls — a mountain backdrop.
export function Mountains({ track, rock = '#5a6b57' }) {
  const rockBase = useMemo(() => new THREE.Color(rock), [rock]);
  const peaks = useMemo(() => {
    const rand = seededRand(trackSeed(track.name, 0x9e3779b9));
    const xs = track.points.map(p => p.x), zs = track.points.map(p => p.z);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    const spread = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
    const radius = spread * 0.7 + 220;
    const count = 30;
    return Array.from({ length: count }, (_, i) => {
      const a = (i / count) * Math.PI * 2 + rand() * 0.35;
      const r = radius + rand() * 260;
      const h = 55 + rand() * 130;
      const tint = 0.85 + rand() * 0.3;
      return {
        x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r,
        h, r: h * (0.55 + rand() * 0.25),
        snow: h > 120, tint,
      };
    });
  }, [track]);

  return (
    <group>
      {peaks.map((p, i) => (
        <group key={i} position={[p.x, 0, p.z]}>
          <mesh position={[0, p.h / 2, 0]}>
            <coneGeometry args={[p.r, p.h, 6]} />
            <meshLambertMaterial color={rockBase.clone().multiplyScalar(p.tint)} />
          </mesh>
          {p.snow && (
            <mesh position={[0, p.h * 0.86, 0]}>
              <coneGeometry args={[p.r * 0.32, p.h * 0.3, 6]} />
              <meshLambertMaterial color="#eef3f8" />
            </mesh>
          )}
        </group>
      ))}
    </group>
  );
}

// Instanced crowd blocks scattered across a grandstand's tiers.
function GrandstandCrowd({ tierCount, standLength, dir, width, seed }) {
  const ref = useRef();
  const count = 26;
  const data = useMemo(() => {
    const rand = seededRand(seed);
    const colors = ['#1e3a8a', '#dc2626', '#f8fafc', '#fbbf24'];
    return Array.from({ length: count }, () => ({
      t: Math.floor(rand() * tierCount),
      s: (rand() - 0.5) * (standLength - 2),
      c: colors[Math.floor(rand() * colors.length)],
    }));
  }, [tierCount, standLength, seed]);

  // Layout effect (not a plain effect) — runs before the first paint, so the
  // very first frame never shows instances sitting at their default identity
  // transform (bunched at the world origin, i.e. the start line) before
  // snapping to their real seats a frame later.
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    data.forEach((d, i) => {
      const off = dir * (width / 2 + 5 + d.t * 1.7);
      const y = 1.7 + d.t * 1.5;
      m.makeTranslation(off, y, d.s);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, new THREE.Color(d.c));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [data, dir, width]);

  return (
    <instancedMesh ref={ref} args={[null, null, count]}>
      <boxGeometry args={[0.42, 0.5, 0.42]} />
      <meshBasicMaterial />
    </instancedMesh>
  );
}

// A single tiered grandstand facing the track, offset outside the wall.
function Grandstand({ point, heading, width, standLength = 26, dir = 1, seed = 1 }) {
  const rotY = -heading;
  const tierCount = 5;
  const tiers = Array.from({ length: tierCount }, (_, t) => t);
  const roofY = 0.8 + tierCount * 1.5 + 1.6;
  const roofOff = dir * (width / 2 + 5 + tierCount * 1.7 - 0.5);

  return (
    <group position={[point.x, 0, point.z]} rotation={[0, rotY, 0]}>
      {tiers.map(t => (
        <mesh key={t} position={[dir * (width / 2 + 5 + t * 1.7), 0.8 + t * 1.5, 0]} castShadow receiveShadow>
          <boxGeometry args={[2.0, 1.6, standLength]} />
          <meshLambertMaterial color={t % 2 ? '#7d848f' : '#9aa1ac'} />
        </mesh>
      ))}
      <GrandstandCrowd tierCount={tierCount} standLength={standLength} dir={dir} width={width} seed={seed} />
      {/* roof canopy */}
      <mesh position={[roofOff, roofY, 0]} rotation={[dir * 0.22, 0, 0]} castShadow>
        <boxGeometry args={[3.4, 0.3, standLength + 2]} />
        <meshLambertMaterial color="#0f1e4d" />
      </mesh>
      {/* support poles */}
      {[-1, 1].map(s => (
        <mesh key={s} position={[roofOff - dir * 1.0, roofY / 2, s * (standLength / 2 - 1.5)]} castShadow>
          <cylinderGeometry args={[0.18, 0.18, roofY, 6]} />
          <meshLambertMaterial color="#20242c" />
        </mesh>
      ))}
    </group>
  );
}

const STAND_LENGTH = 26;

// Worst-case clearance across the stand's whole footprint (both ends of its
// length, at the nearest AND farthest tier) — not just its anchor point.
function standClearance(track, idx, dir, width) {
  const p = track.points[idx], heading = track.headings[idx];
  // Matches the Grandstand group's own transform: position at p, rotated by
  // rotY = -heading — i.e. local (lx, lz) maps to world via +heading here.
  const cosH = Math.cos(heading), sinH = Math.sin(heading);
  const toWorld = (lx, lz) => ({
    x: p.x + lx * cosH - lz * sinH,
    z: p.z + lx * sinH + lz * cosH,
  });
  const nearOff = dir * (width / 2 + 5);
  const farOff = dir * (width / 2 + 5 + 5 * 1.7);
  let worst = Infinity;
  for (const off of [nearOff, farOff]) {
    for (const lz of [-STAND_LENGTH / 2, 0, STAND_LENGTH / 2]) {
      const w = toWorld(off, lz);
      worst = Math.min(worst, trackClearance(track, w.x, w.z));
    }
  }
  return worst;
}

export function Grandstands({ track }) {
  const stands = useMemo(() => {
    const n = track.points.length;
    const rand = seededRand(trackSeed(track.name, 0x1234abcd));
    const out = [];
    [0.04, 0.18, 0.32, 0.46, 0.60, 0.74, 0.88].forEach((f, i) => {
      const center = Math.min(n - 1, Math.round(f * n));
      // Search a window around the target spot, trying both sides, for the
      // first placement whose whole footprint stays clear of every part of
      // the (now looped) track — not just the point it's anchored to.
      let best = null;
      for (let d = 0; d <= 28 && !best; d += 4) {
        for (const off of d === 0 ? [0] : [-d, d]) {
          const idx = Math.min(n - 1, Math.max(0, center + off));
          // Alternate which side each stand prefers so they don't all pile
          // up on the same side of the track when both sides are clear.
          for (const dir of i % 2 === 0 ? [1, -1] : [-1, 1]) {
            if (standClearance(track, idx, dir, track.widths?.[idx] ?? TRACK_WIDTH) > 3) {
              best = { idx, dir };
              break;
            }
          }
          if (best) break;
        }
      }
      if (!best) return;   // no clear spot found near this target — just skip it
      out.push({
        point: track.points[best.idx], heading: track.headings[best.idx],
        width: track.widths?.[best.idx] ?? TRACK_WIDTH,
        dir: best.dir,
        seed: Math.floor(rand() * 1e6) + i * 777,
      });
    });
    return out;
  }, [track]);

  return (
    <>
      {stands.map((s, i) => (
        <Grandstand key={i} point={s.point} heading={s.heading} width={s.width} dir={s.dir} seed={s.seed} />
      ))}
    </>
  );
}

// Sparse pine trees along both edges of the track, outside the wall — two
// instanced draw calls (trunks + foliage) no matter how many trees there are.
export function Trees({ track, foliage: foliageColor = '#2f6b34', trunk: trunkColor = '#5b4630' }) {
  const trees = useMemo(() => {
    const rand = seededRand(trackSeed(track.name, 0x51ed270b));
    const pts = track.points;
    const step = 3;
    const out = [];
    for (let i = 6; i < pts.length - 6; i += step) {
      const h = track.headings[i];
      const px = Math.cos(h), pz = Math.sin(h);
      const half = (track.widths?.[i] ?? TRACK_WIDTH) / 2;
      const gap = track.wallGaps?.[i] ?? WALL_GAP;
      for (const side of [-1, 1]) {
        if (rand() < 0.6) continue; // sparse — not a solid wall of trees
        const dist = half + gap + 6 + rand() * 24;
        const tx = pts[i].x + side * px * dist, tz = pts[i].z + side * pz * dist;
        if (trackClearance(track, tx, tz) < 1) continue;   // clips another part of the loop — skip it
        out.push({
          x: tx, z: tz,
          s: 0.7 + rand() * 0.9,
          tint: 0.8 + rand() * 0.4,
        });
      }
    }
    return out;
  }, [track]);

  const trunkRef = useRef();
  const foliageRef = useRef();
  const base = useMemo(() => new THREE.Color(foliageColor), [foliageColor]);

  // Layout effect — see the same note in GrandstandCrowd: this must land
  // before the first paint so trees don't flash at the world origin first.
  useLayoutEffect(() => {
    const trunk = trunkRef.current, foliage = foliageRef.current;
    if (!trunk || !foliage) return;
    const m = new THREE.Matrix4();
    trees.forEach((t, i) => {
      m.compose(
        new THREE.Vector3(t.x, 1.1 * t.s, t.z),
        new THREE.Quaternion(),
        new THREE.Vector3(t.s, t.s, t.s),
      );
      trunk.setMatrixAt(i, m);
      m.compose(
        new THREE.Vector3(t.x, 3.2 * t.s, t.z),
        new THREE.Quaternion(),
        new THREE.Vector3(t.s, t.s, t.s),
      );
      foliage.setMatrixAt(i, m);
      // Per-tree tint around the theme's base foliage color, so a stand
      // reads as many individual trees rather than one flat green mass.
      foliage.setColorAt(i, base.clone().multiplyScalar(t.tint));
    });
    trunk.instanceMatrix.needsUpdate = true;
    foliage.instanceMatrix.needsUpdate = true;
    if (foliage.instanceColor) foliage.instanceColor.needsUpdate = true;
  }, [trees, base]);

  return (
    <>
      <instancedMesh ref={trunkRef} args={[null, null, trees.length]} castShadow>
        <cylinderGeometry args={[0.22, 0.28, 2.2, 6]} />
        <meshLambertMaterial color={trunkColor} />
      </instancedMesh>
      <instancedMesh ref={foliageRef} args={[null, null, trees.length]} castShadow>
        <coneGeometry args={[1.5, 3.6, 7]} />
        <meshLambertMaterial />
      </instancedMesh>
    </>
  );
}

// ── VEGAS NIGHT SCENERY — skyline, the Sphere, Bellagio fountains, neon ──────
// Only used when track.theme === 'vegas' (see TrackEnvironment below). Kept
// in this file alongside the default scenery since GrandPrixScene.jsx reuses
// TrackEnvironment wholesale rather than picking pieces itself.

// Procedural "lit windows at night" texture — a lively glass facade with a
// dense scatter of warm/cool/neon lit squares (real Vegas hotel towers are
// almost ALL lit up, not a dim scatter). Shared by every building instance;
// each building's own scale stretches it slightly differently, which reads
// fine at this game's low-poly scale. The per-instance body color (see
// VegasSkyline) tints this on top for the varied gold/blue/pink hotel-tower
// look instead of every building reading the same flat dark grey.
function useWindowTexture() {
  return useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 64; canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#2a2d3a';
    ctx.fillRect(0, 0, 64, 128);
    const rand = seededRand(0xF00D5eed);
    const cols = 6, rows = 16;
    const cw = 64 / cols, ch = 128 / rows;
    const litColors = ['#fff2c4', '#ffe8a3', '#bfeaff', '#ffd0e8'];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (rand() < 0.72) {
          ctx.fillStyle = litColors[Math.floor(rand() * litColors.length)];
          ctx.fillRect(c * cw + 0.6, r * ch + 0.6, cw - 1.2, ch - 1.2);
        }
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.needsUpdate = true;
    return tex;
  }, []);
}

// Hotel-tower body tints — gold (Wynn-ish), blue (Aria-ish), pink
// (Flamingo-ish), cream (Bellagio-ish) — instead of every building sharing
// one flat dark grey. Bright, near-white-balanced tones so they still read
// clearly at night rather than just tinting a shadow.
const HOTEL_COLORS = ['#f6d98c', '#9fd0ff', '#ffb3cf', '#f0ead8', '#c9aaff'];

// A scattered casino/hotel skyline outside the walls — the Strip's actual
// backdrop, standing in for Mountains/Trees on this track only.
export function VegasSkyline({ track }) {
  const tex = useWindowTexture();
  const buildings = useMemo(() => {
    const rand = seededRand(trackSeed(track.name, 0x7a5eed));
    const pts = track.points;
    const step = 5;
    const out = [];
    for (let i = 6; i < pts.length - 6; i += step) {
      const h = track.headings[i];
      const px = Math.cos(h), pz = Math.sin(h);
      const half = (track.widths?.[i] ?? TRACK_WIDTH) / 2;
      const gap = track.wallGaps?.[i] ?? WALL_GAP;
      for (const side of [-1, 1]) {
        if (rand() < 0.45) continue; // gaps between buildings, not a solid wall
        const dist = half + gap + 14 + rand() * 55;
        const bx = pts[i].x + side * px * dist, bz = pts[i].z + side * pz * dist;
        if (trackClearance(track, bx, bz) < 10) continue; // clips another part of the loop
        out.push({
          x: bx, z: bz,
          w: 14 + rand() * 16, d: 14 + rand() * 16, h: 24 + rand() * 90,
          rotY: rand() * Math.PI * 2,
          color: HOTEL_COLORS[Math.floor(rand() * HOTEL_COLORS.length)],
        });
      }
    }
    return out;
  }, [track]);

  const ref = useRef();
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh || buildings.length === 0) return;
    const m = new THREE.Matrix4();
    buildings.forEach((b, i) => {
      m.compose(
        new THREE.Vector3(b.x, b.h / 2, b.z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, b.rotY, 0)),
        new THREE.Vector3(b.w, b.h, b.d),
      );
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, new THREE.Color(b.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [buildings]);

  if (buildings.length === 0) return null;
  return (
    <instancedMesh ref={ref} args={[null, null, buildings.length]} castShadow>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial map={tex} emissiveMap={tex} emissive="#ffffff" emissiveIntensity={1.5} color="#ffffff" />
    </instancedMesh>
  );
}

// A big glowing globe landmark near the track's technical north end —
// stands in for the MSG Sphere. The real Sphere's whole draw is its exterior
// LED "puck" constantly playing changing video content, so instead of a
// flat-colored ball this one carries a live canvas texture that's redrawn
// every frame: a slowly hue-cycling color field with a pair of soft "eyes"
// that drift and blink — a stylized nod to the Sphere's famous emoji/eyeball
// displays, not a literal recreation.
export function VegasSphere({ track }) {
  const pos = useMemo(() => {
    const pts = track.points;
    const idx = Math.min(pts.length - 1, Math.round(pts.length * 0.06));
    const p = pts[idx], h = track.headings[idx];
    const px = Math.cos(h), pz = Math.sin(h);
    const half = (track.widths?.[idx] ?? TRACK_WIDTH) / 2;
    const gap = track.wallGaps?.[idx] ?? WALL_GAP;
    const dist = half + gap + 70;
    return { x: p.x - px * dist, z: p.z - pz * dist };
  }, [track]);

  // Like the camera.fov kick in ChaseRig below, this is a deliberate
  // imperative mutation of a Three.js object every frame (redrawing the
  // canvas, flipping needsUpdate) — R3F's standard pattern for animated
  // textures, not something a memoized value is meant to stay clear of.
  const canvas = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    return c;
  }, []);
  const tex = useMemo(() => new THREE.CanvasTexture(canvas), [canvas]);
  const matRef = useRef();

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const ctx = canvas.getContext('2d');

    const hue = (t * 16) % 360;
    const grad = ctx.createLinearGradient(0, 0, 256, 256);
    grad.addColorStop(0, `hsl(${hue}, 90%, 60%)`);
    grad.addColorStop(0.5, `hsl(${(hue + 55) % 360}, 90%, 55%)`);
    grad.addColorStop(1, `hsl(${(hue + 110) % 360}, 90%, 60%)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    // A pair of drifting, softly blinking "eyes" — playful nod to the
    // Sphere's real emoji/eyeball video content.
    const drift = Math.sin(t * 0.35) * 14;
    const blink = Math.max(0.12, Math.abs(Math.sin(t * 0.5)));
    ctx.fillStyle = 'rgba(12,14,22,0.92)';
    [-1, 1].forEach((s) => {
      ctx.beginPath();
      ctx.ellipse(128 + s * 42 + drift, 118, 20, 20 * blink, 0, 0, Math.PI * 2);
      ctx.fill();
    });

    tex.needsUpdate = true;
    if (matRef.current) matRef.current.emissiveIntensity = 1.5 + Math.sin(t * 0.6) * 0.2;
  });

  return (
    <group position={[pos.x, 42, pos.z]}>
      <mesh castShadow>
        <sphereGeometry args={[38, 32, 24]} />
        <meshStandardMaterial ref={matRef} map={tex} emissiveMap={tex} emissive="#ffffff" emissiveIntensity={1.5} roughness={0.5} />
      </mesh>
      {/* soft outer glow shell */}
      <mesh scale={1.06}>
        <sphereGeometry args={[38, 16, 14]} />
        <meshBasicMaterial color="#bfe4ff" transparent opacity={0.14} depthWrite={false} />
      </mesh>
    </group>
  );
}

// A pulsing fountain jet — height cycles on a sine wave, offset per-jet so
// the row ripples instead of firing in lockstep.
function FountainJet({ x, delay }) {
  const ref = useRef();
  useFrame(({ clock }) => {
    if (!ref.current) return;
    const t = clock.elapsedTime + delay;
    const h = Math.max(0.3, (Math.sin(t * 1.6) * 0.5 + 0.5) * 8);
    ref.current.scale.y = h;
    ref.current.position.set(x, h / 2, 0);
  });
  return (
    <mesh ref={ref}>
      <cylinderGeometry args={[0.22, 0.4, 1, 8]} />
      <meshBasicMaterial color="#bfe9ff" transparent opacity={0.75} />
    </mesh>
  );
}

// A reflective pool with a row of rippling jets — stands in for the Bellagio
// fountains along the return leg.
export function BellagioFountain({ track }) {
  const pos = useMemo(() => {
    const pts = track.points;
    const idx = Math.min(pts.length - 1, Math.round(pts.length * 0.82));
    const p = pts[idx], h = track.headings[idx];
    const px = Math.cos(h), pz = Math.sin(h);
    const half = (track.widths?.[idx] ?? TRACK_WIDTH) / 2;
    const gap = track.wallGaps?.[idx] ?? WALL_GAP;
    const dist = half + gap + 50;
    return { x: p.x + px * dist, z: p.z + pz * dist, rotY: -h };
  }, [track]);

  const jets = useMemo(() => Array.from({ length: 9 }, (_, i) => ({ x: (i - 4) * 6, delay: i * 0.35 })), []);

  return (
    <group position={[pos.x, 0, pos.z]} rotation={[0, pos.rotY, 0]}>
      <mesh position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[64, 22]} />
        <meshStandardMaterial color="#0c3a52" metalness={0.2} roughness={0.15} />
      </mesh>
      {jets.map((j, i) => <FountainJet key={i} x={j.x} delay={j.delay} />)}
    </group>
  );
}

// Small colored neon strips lining both edges of the road, cycling through a
// casino-light palette — the "Strip at night" glow along the barriers.
export function NeonTrim({ track }) {
  const strips = useMemo(() => {
    const pts = track.points;
    const colors = ['#ff2f92', '#38e0ff', '#ffd23a', '#b06bff'];
    const out = [];
    let n = 0;
    for (let i = 4; i < pts.length - 4; i += 5) {
      const h = track.headings[i];
      const px = Math.cos(h), pz = Math.sin(h);
      const half = (track.widths?.[i] ?? TRACK_WIDTH) / 2;
      const gap = track.wallGaps?.[i] ?? WALL_GAP;
      n++;
      for (const side of [-1, 1]) {
        const off = half + gap * 0.5;
        out.push({
          x: pts[i].x + side * px * off, z: pts[i].z + side * pz * off,
          rotY: -h, color: colors[(n + (side > 0 ? 2 : 0)) % colors.length],
        });
      }
    }
    return out;
  }, [track]);

  const ref = useRef();
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh || strips.length === 0) return;
    const m = new THREE.Matrix4();
    strips.forEach((s, i) => {
      m.compose(
        new THREE.Vector3(s.x, 0.35, s.z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, s.rotY, 0)),
        new THREE.Vector3(1, 1, 1),
      );
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, new THREE.Color(s.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [strips]);

  if (strips.length === 0) return null;
  return (
    <instancedMesh ref={ref} args={[null, null, strips.length]}>
      <boxGeometry args={[0.25, 0.12, 3.4]} />
      <meshBasicMaterial />
    </instancedMesh>
  );
}

// ── TRACK ENVIRONMENT — sky/fog/lighting/ground + theme-appropriate scenery ──
// Shared by both Daily Racer and Grand Prix so a track's look (and any future
// theme) only has to be defined once.
export function TrackEnvironment({ track }) {
  const th = themeForTrack(track);
  const sc = th.scenery ?? {};
  return (
    <>
      <color attach="background" args={[th.sky]} />
      <fog attach="fog" args={[th.sky, th.fogNear, th.fogFar]} />
      <hemisphereLight
        skyColor={th.hemi.sky}
        groundColor={th.hemi.ground}
        intensity={th.hemi.intensity}
      />
      <directionalLight
        position={th.sun.pos}
        intensity={th.sun.intensity}
        color={th.sun.color}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-near={10}
        shadow-camera-far={400}
        shadow-camera-left={-160}
        shadow-camera-right={160}
        shadow-camera-top={160}
        shadow-camera-bottom={-160}
      />
      {th.ambient && <ambientLight intensity={th.ambient.intensity} color={th.ambient.color} />}

      <mesh position={[0, -0.02, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[2600, 2600]} />
        <meshLambertMaterial color={th.ground} />
      </mesh>

      {sc.mountains && <Mountains track={track} rock={th.rock} />}
      {sc.grandstands && <Grandstands track={track} />}
      {sc.trees && <Trees track={track} foliage={th.foliage} trunk={th.trunk} />}

      {/* Hand-placed Strip props — only the Vegas circuit uses these. */}
      {sc.vegas && (
        <>
          <VegasSkyline track={track} />
          <VegasSphere track={track} />
          <BellagioFountain track={track} />
          <NeonTrim track={track} />
        </>
      )}
    </>
  );
}

// ── F1 START GANTRY — five red lights over the start line ────────────────────
export function StartGantry({ track, lightsRef }) {
  const bulbRefs = useRef([]);
  const gantryIdx = track.points[2] ? 2 : 0;
  const p = track.points[gantryIdx];
  const h = track.headings[gantryIdx];
  const width = track.widths?.[gantryIdx] ?? TRACK_WIDTH;

  useFrame(() => {
    const lit = lightsRef.current?.lit ?? 0;
    const out = lightsRef.current?.out ?? false;
    bulbRefs.current.forEach((b, i) => {
      if (!b) return;
      const on = !out && i < lit;
      b.material.color.set(on ? '#ff2222' : '#3a0d0d');
      b.material.emissive?.set?.(on ? '#cc0000' : '#000000');
    });
  });

  return (
    <group position={[p.x, 0, p.z]} rotation={[0, -h, 0]}>
      {[-1, 1].map(s => (
        <mesh key={s} position={[s * (width / 2 + 1.4), 4, 0]} castShadow>
          <boxGeometry args={[0.8, 8, 0.8]} />
          <meshLambertMaterial color="#c8ccd4" />
        </mesh>
      ))}
      <mesh position={[0, 8.2, 0]} castShadow>
        <boxGeometry args={[width + 4.6, 1.6, 1.2]} />
        <meshLambertMaterial color="#15181e" />
      </mesh>
      {[0, 1, 2, 3, 4].map(i => (
        <mesh
          key={i}
          ref={el => { bulbRefs.current[i] = el; }}
          position={[(i - 2) * 2.4, 8.2, 0.75]}
        >
          <sphereGeometry args={[0.62, 14, 12]} />
          <meshStandardMaterial color="#3a0d0d" emissive="#000000" emissiveIntensity={1.6} />
        </mesh>
      ))}
    </group>
  );
}

// ── CAR ───────────────────────────────────────────────────────────────────────
// `bodyColor` lets GrandPrixScene.jsx render multiple visually-distinct cars
// from this same component; Daily Racer's single car keeps its default gold.
const CAR_SKINS = {
  car_usa:  { body: '#f8fafc', cabin: '#1e3a8a', spoiler: '#dc2626' },
  // ── Mythic box ──
  car_quasar:      { body: '#f5d0fe', cabin: '#4c1d95', spoiler: '#e879f9' },
  car_eclipse:     { body: '#0b0b12', cabin: '#1f2937', spoiler: '#fbbf24' },
  car_titan:       { body: '#e08e45', cabin: '#1e3a8a', spoiler: '#fcd34d' },
  car_helios:      { body: '#fde047', cabin: '#7c2d12', spoiler: '#f97316' },
  car_singularity: { body: '#050508', cabin: '#0b0b12', spoiler: '#7c3aed' },
  // ── Eternal box ──
  car_aeon:        { body: '#d4af37', cabin: '#3f2d0b', spoiler: '#fcd34d' },
  car_empyrean:    { body: '#e0f2fe', cabin: '#0369a1', spoiler: '#ffffff' },
  car_olympus:     { body: '#f1f5f9', cabin: '#475569', spoiler: '#d4af37' },
  car_seraph:      { body: '#fffbeb', cabin: '#b45309', spoiler: '#fde68a' },
  car_eternity:    { body: '#c7d2fe', cabin: '#312e81', spoiler: '#a5b4fc' },
  car_gold: { body: '#ffd700', cabin: '#171717', spoiler: '#b8860b' },
  car_turtle: { body: '#2e8b57', cabin: '#14532d', spoiler: '#86efac' },
  car_neon:      { body: '#39ff14', cabin: '#0a0a0a', spoiler: '#0a0a0a' },
  car_midnight:  { body: '#111827', cabin: '#4c1d95', spoiler: '#7c3aed' },
  car_inferno:   { body: '#f97316', cabin: '#292524', spoiler: '#dc2626' },
  car_glacier:   { body: '#bae6fd', cabin: '#0369a1', spoiler: '#f8fafc' },
  car_bubblegum: { body: '#f9a8d4', cabin: '#be185d', spoiler: '#fbcfe8' },
  car_camo:      { body: '#4d5d3a', cabin: '#2f3a24', spoiler: '#6b7d52' },
  car_royal:     { body: '#6d28d9', cabin: '#2e1065', spoiler: '#fbbf24' },
  car_sunset:    { body: '#fb923c', cabin: '#9d174d', spoiler: '#f472b6' },
  car_shark:     { body: '#64748b', cabin: '#1e293b', spoiler: '#0ea5e9' },
  car_toxic:     { body: '#a3e635', cabin: '#1a2e05', spoiler: '#65a30d' },
  car_tank:      { body: '#4a5240', cabin: '#20241c', spoiler: '#b8a369' },
  // ── Loot-box only (see utils/lootItems.js) ──
  car_rust:      { body: '#8b5a2b', cabin: '#4a2f18', spoiler: '#b87333' },
  car_slate:     { body: '#94a3b8', cabin: '#334155', spoiler: '#cbd5e1' },
  car_mint:      { body: '#a7f3d0', cabin: '#065f46', spoiler: '#34d399' },
  car_sand:      { body: '#e7d3a1', cabin: '#8a6d3b', spoiler: '#c2a464' },
  car_lime:      { body: '#bef264', cabin: '#3f6212', spoiler: '#ecfccb' },
  car_cherry:    { body: '#dc2626', cabin: '#450a0a', spoiler: '#fca5a5' },
  car_ink:       { body: '#1e1b4b', cabin: '#0f0d2b', spoiler: '#6366f1' },
  car_frost:     { body: '#e0f2fe', cabin: '#0c4a6e', spoiler: '#38bdf8' },
  car_copper:    { body: '#b87333', cabin: '#3f2a14', spoiler: '#fcd34d' },
  car_ember:     { body: '#7f1d1d', cabin: '#1c0a0a', spoiler: '#f97316' },
  car_chrome:    { body: '#e2e8f0', cabin: '#64748b', spoiler: '#f8fafc' },
  car_venom:     { body: '#4ade80', cabin: '#1f2937', spoiler: '#052e16' },
  car_magma:     { body: '#1c1917', cabin: '#0c0a09', spoiler: '#f97316' },
  car_phantom:   { body: '#0b0b12', cabin: '#1e1b4b', spoiler: '#a855f7' },
};
export function Car({ rsRef, bodyColor = '#d4af6a', skin }) {
  const sk = CAR_SKINS[skin];
  const groupRef = useRef();

  useFrame(() => {
    const rs = rsRef.current;
    if (!rs || !groupRef.current) return;
    groupRef.current.position.set(rs.car.x, 0, rs.car.z);
    groupRef.current.rotation.y = -rs.car.heading;
  });

  return (
    <group ref={groupRef}>
      {/* body */}
      <mesh position={[0, 0.75, 0]} castShadow>
        <boxGeometry args={[2.0, 0.65, 4.0]} />
        <meshLambertMaterial color={sk ? sk.body : bodyColor} />
      </mesh>
      {sk && (
        // racing stripe down the hood — reads as the skin at speed
        <mesh position={[0, 1.09, -1.1]}>
          <boxGeometry args={[0.6, 0.03, 1.7]} />
          <meshLambertMaterial color={sk.spoiler} />
        </mesh>
      )}
      <mesh position={[0, 1.22, 0.25]} castShadow>
        <boxGeometry args={[1.35, 0.5, 1.7]} />
        <meshLambertMaterial color={sk ? sk.cabin : '#15181e'} />
      </mesh>
      {/* spoiler */}
      <mesh position={[0, 1.35, 1.85]} castShadow>
        <boxGeometry args={[2.15, 0.14, 0.55]} />
        <meshLambertMaterial color={sk ? sk.spoiler : '#b3473f'} />
      </mesh>
      {/* wheels */}
      {[[-1.05, -1.3], [1.05, -1.3], [-1.05, 1.35], [1.05, 1.35]].map(([wx, wz], i) => (
        <mesh key={i} position={[wx, 0.42, wz]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.42, 0.42, 0.4, 12]} />
          <meshLambertMaterial color="#0c0e12" />
        </mesh>
      ))}
      {/* tail lights */}
      {[-0.7, 0.7].map((wx, i) => (
        <mesh key={i} position={[wx, 0.8, 2.02]}>
          <boxGeometry args={[0.34, 0.2, 0.06]} />
          <meshBasicMaterial color="#ff3b30" />
        </mesh>
      ))}
    </group>
  );
}

// ── GHOST CAR — replays today's fastest real lap during practice ─────────────
function GhostCar({ rsRef, trajectory }) {
  const groupRef = useRef();
  const idxRef = useRef(0);
  const cabinEdges = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(1.35, 0.5, 1.7)), []);

  useFrame(() => {
    const rs = rsRef.current;
    const g = groupRef.current;
    if (!rs || !g) return;
    if (!trajectory || trajectory.length < 2 || (rs.phase !== 'racing' && rs.phase !== 'finished')) {
      g.visible = false;
      return;
    }
    g.visible = true;

    const elapsed = performance.now() - rs.startedAt;
    if (elapsed < trajectory[idxRef.current]?.t) idxRef.current = 0; // fresh run
    let i = idxRef.current;
    while (i < trajectory.length - 2 && trajectory[i + 1].t <= elapsed) i++;
    idxRef.current = i;

    const last = trajectory[trajectory.length - 1];
    if (elapsed >= last.t) {
      g.position.set(last.x, 0, last.z);
      g.rotation.y = -last.h;
      return;
    }

    const a = trajectory[i], b = trajectory[i + 1];
    const span = b.t - a.t;
    const frac = span > 0 ? Math.max(0, Math.min(1, (elapsed - a.t) / span)) : 0;
    let dh = b.h - a.h;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;

    g.position.set(a.x + (b.x - a.x) * frac, 0, a.z + (b.z - a.z) * frac);
    g.rotation.y = -(a.h + dh * frac);
  });

  return (
    <group ref={groupRef} visible={false}>
      {/* body */}
      <mesh position={[0, 0.75, 0]}>
        <boxGeometry args={[2.0, 0.65, 4.0]} />
        <meshBasicMaterial color="#60a5fa" transparent opacity={0.38} depthWrite={false} />
      </mesh>
      {/* cabin */}
      <mesh position={[0, 1.22, 0.25]}>
        <boxGeometry args={[1.35, 0.5, 1.7]} />
        <meshBasicMaterial color="#93c5fd" transparent opacity={0.34} depthWrite={false} />
      </mesh>
      {/* spoiler */}
      <mesh position={[0, 1.35, 1.85]}>
        <boxGeometry args={[2.15, 0.14, 0.55]} />
        <meshBasicMaterial color="#60a5fa" transparent opacity={0.34} depthWrite={false} />
      </mesh>
      {/* wheels */}
      {[[-1.05, -1.3], [1.05, -1.3], [-1.05, 1.35], [1.05, 1.35]].map(([wx, wz], i) => (
        <mesh key={i} position={[wx, 0.42, wz]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.42, 0.42, 0.4, 12]} />
          <meshBasicMaterial color="#1e3a5f" transparent opacity={0.4} depthWrite={false} />
        </mesh>
      ))}
      {/* tail lights */}
      {[-0.7, 0.7].map((wx, i) => (
        <mesh key={i} position={[wx, 0.8, 2.02]}>
          <boxGeometry args={[0.34, 0.2, 0.06]} />
          <meshBasicMaterial color="#bfe0ff" transparent opacity={0.6} depthWrite={false} />
        </mesh>
      ))}
      {/* thin bright outline along the roofline so the silhouette reads at a glance */}
      <lineSegments position={[0, 1.22, 0.25]} geometry={cabinEdges}>
        <lineBasicMaterial color="#bfe0ff" transparent opacity={0.55} />
      </lineSegments>
    </group>
  );
}

// ── EXPLOSION — high-speed wall crash (see CRASH_SPEED in physics.js) ────────
const EXPLOSION_PARTICLES = 14;
const EXPLOSION_DURATION = 0.9; // seconds
export function Explosion({ crashInfoRef }) {
  const groupRef = useRef();
  const shownIdRef = useRef(0);
  const startRef = useRef(0);
  const particlesRef = useRef([]);

  useFrame(() => {
    const info = crashInfoRef.current;
    const g = groupRef.current;
    if (!g || !info) return;

    if (info.id !== shownIdRef.current) {
      // A new crash just happened — (re)roll the debris burst
      shownIdRef.current = info.id;
      startRef.current = performance.now();
      particlesRef.current = Array.from({ length: EXPLOSION_PARTICLES }, () => {
        const a = Math.random() * Math.PI * 2;
        const el = Math.random() * Math.PI * 0.5;
        const speed = 4 + Math.random() * 5;
        return {
          vx: Math.cos(a) * Math.cos(el) * speed,
          vy: Math.sin(el) * speed * 1.4 + 2,
          vz: Math.sin(a) * Math.cos(el) * speed,
          baseScale: 0.5 + Math.random() * 0.5,
        };
      });
    }

    const t = (performance.now() - startRef.current) / 1000;
    if (t > EXPLOSION_DURATION) { g.visible = false; return; }
    g.visible = true;
    g.position.set(info.x, 0.8, info.z);
    const fade = Math.max(0, 1 - t / EXPLOSION_DURATION);
    g.children.forEach((mesh, i) => {
      const p = particlesRef.current[i];
      if (!p) return;
      mesh.position.set(p.vx * t, p.vy * t - 4 * t * t, p.vz * t);
      mesh.scale.setScalar(fade * p.baseScale);
      if (mesh.material) mesh.material.opacity = fade;
    });
  });

  return (
    <group ref={groupRef} visible={false}>
      {Array.from({ length: EXPLOSION_PARTICLES }, (_, i) => (
        <mesh key={i}>
          <boxGeometry args={[0.35, 0.35, 0.35]} />
          <meshBasicMaterial
            color={i % 3 === 0 ? '#ff8c1a' : i % 3 === 1 ? '#ffcf4d' : '#8a8f99'}
            transparent
            opacity={1}
          />
        </mesh>
      ))}
    </group>
  );
}

// ── CHASE CAMERA + SIM LOOP ───────────────────────────────────────────────────
function ChaseRig({ rsRef, onPhaseEvent, crashInfoRef }) {
  const { camera } = useThree();
  const lastPhaseRef = useRef('prestart');
  const lastCpRef = useRef(0);
  const lastCrashCountRef = useRef(0);
  const camPos = useRef(new THREE.Vector3());
  const lookAt = useRef(new THREE.Vector3());
  const initRef = useRef(false);

  useFrame((_, dt) => {
    const rs = rsRef.current;
    if (!rs) return;

    const wallsBefore = rs.wallHits || 0;
    stepCar(rs, Math.min(dt, 0.05));
    if ((rs.wallHits || 0) > wallsBefore) onPhaseEvent?.({ type: 'wall' });

    if ((rs.crashCount || 0) > lastCrashCountRef.current) {
      lastCrashCountRef.current = rs.crashCount;
      crashInfoRef.current = { id: rs.crashCount, ...rs.lastCrash };
    }

    // Surface phase changes / checkpoint passes to the game shell
    if (rs.phase !== lastPhaseRef.current) {
      lastPhaseRef.current = rs.phase;
      onPhaseEvent?.({ type: 'phase', phase: rs.phase, timeMs: rs.timeMs });
    }
    if (rs.cpNext !== lastCpRef.current) {
      lastCpRef.current = rs.cpNext;
      onPhaseEvent?.({ type: 'checkpoint', n: rs.cpNext });
    }

    // Rocket League-style chase: behind + above, looking through the car.
    // Before the lights go out, the close/low racing framing clips the top
    // of the start gantry (the lights sit up around y=8-9) — pull back and
    // aim higher so the whole gantry is comfortably in frame instead.
    const sinH = Math.sin(rs.car.heading), cosH = Math.cos(rs.car.heading);
    const speedT = Math.min(1, rs.car.speed / MAX_SPEED);
    const preRace = rs.phase === 'prestart' || rs.phase === 'countdown';
    const back = preRace ? 16 : 9 + speedT * 2.5;
    const up = preRace ? 6 : 3.4 + speedT * 0.6;
    const lookAhead = preRace ? 10 : 7;
    const lookHeight = preRace ? 4.5 : 1.1;

    const targetPos = new THREE.Vector3(
      rs.car.x - sinH * back,
      up,
      rs.car.z + cosH * back,
    );
    const targetLook = new THREE.Vector3(
      rs.car.x + sinH * lookAhead,
      lookHeight,
      rs.car.z - cosH * lookAhead,
    );

    if (!initRef.current) {
      camPos.current.copy(targetPos);
      lookAt.current.copy(targetLook);
      initRef.current = true;
    } else {
      const k = 1 - Math.pow(0.0015, dt);   // frame-rate independent lerp
      camPos.current.lerp(targetPos, k);
      lookAt.current.lerp(targetLook, k);
    }
    camera.position.copy(camPos.current);
    camera.lookAt(lookAt.current);
    camera.fov = 62 + speedT * 10;          // subtle speed FOV kick
    camera.updateProjectionMatrix();
  });

  return null;
}

// ── EXPORTED SCENE ────────────────────────────────────────────────────────────
// Input lives in the game shell (virtual joystick + keyboard) — the scene just
// renders and advances the simulation.
export default function DailyRacerScene({ rsRef, track, lightsRef, onPhaseEvent, ghostTrajectory, carSkin }) {
  const crashInfoRef = useRef(null);

  return (
    <Canvas
      shadows
      gl={{ antialias: true }}
      camera={{ fov: 62, near: 0.5, far: 900 }}
      style={{ width: '100%', height: '100%', display: 'block' }}
    >
      <TrackEnvironment track={track} />

      <RoadMesh track={track} />
      <EdgeLines track={track} />
      <WallMeshes track={track} />
      <TrackMarkers track={track} />
      <FinishAheadSign track={track} />
      <StartGantry track={track} lightsRef={lightsRef} />
      <GhostCar rsRef={rsRef} trajectory={ghostTrajectory} />
      <Car rsRef={rsRef} skin={carSkin} />
      <Explosion crashInfoRef={crashInfoRef} />
      <ChaseRig rsRef={rsRef} onPhaseEvent={onPhaseEvent} crashInfoRef={crashInfoRef} />
    </Canvas>
  );
}
