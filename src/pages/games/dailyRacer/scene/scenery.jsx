/**
 * scenery.jsx — what stands beside the road.
 *
 * Mountains, grandstands with a crowd in them, and trees. All of it is placed
 * by seeded randomness against the track's clearance, so it is stable for a
 * given track and never lands on the racing line.
 */
import * as THREE from 'three';
import { ROAD_Y } from './constants';
import { TRACK_WIDTH, WALL_GAP } from '../utils/tracks';
import { useRef, useMemo, useLayoutEffect } from 'react';
import { seededRand, trackSeed, trackClearance, standPlacements } from './placement';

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
export function GrandstandCrowd({ tierCount, standLength, dir, width, seed }) {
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
export function Grandstand({ point, heading, width, standLength = 26, dir = 1, seed = 1 }) {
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

// Worst-case clearance across the stand's whole footprint (both ends of its
// length, at the nearest AND farthest tier) — not just its anchor point.
export function Grandstands({ track }) {
  const stands = useMemo(() => standPlacements(track).map(s => ({
    point: track.points[s.idx],
    heading: track.headings[s.idx],
    width: track.widths?.[s.idx] ?? TRACK_WIDTH,
    dir: s.dir,
    seed: s.seed,
  })), [track]);

  return (
    <>
      {stands.map((s, i) => (
        <Grandstand key={i} point={s.point} heading={s.heading} width={s.width} dir={s.dir} seed={s.seed} />
      ))}
    </>
  );
}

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
