/**
 * vegas.jsx — the Strip.
 *
 * A skyline of lit towers, the Sphere, the Bellagio fountains and the neon
 * trim, for the tracks that are set there. Its own file because it is the one
 * piece of scenery that is about a PLACE rather than about a road — nothing
 * else in the scene is themed, and this is all of it.
 */
import * as THREE from 'three';
import { ROAD_Y, HOTEL_COLORS } from './constants';
import { TRACK_WIDTH, WALL_GAP } from '../utils/tracks';
import { useFrame } from '@react-three/fiber';
import { useRef, useMemo, useLayoutEffect } from 'react';
import { seededRand, trackSeed, trackClearance } from './placement';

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
export function FountainJet({ x, delay }) {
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
