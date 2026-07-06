/**
 * water.jsx — shimmer textures, the downwind drift animator, and water
 * hazard surfaces.
 */
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { S, PH, wx, wz } from './constants';

// ── WATER ─────────────────────────────────────────────────────────────────────
// Shared shimmer texture — soft light streaks on blue, animated by drifting the
// texture offset each frame (one texture for hazards, one for the open ocean).
function makeWaterTexture(repeat) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#1455b0';
  g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 70; i++) {
    g.fillStyle = `rgba(255,255,255,${0.025 + Math.random() * 0.05})`;
    g.beginPath();
    g.ellipse(Math.random() * 128, Math.random() * 128, 5 + Math.random() * 15, 1.5 + Math.random() * 3.5, Math.random() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  return tex;
}
let hazardTex = null, oceanTex = null;
const getHazardTex = () => (hazardTex ??= makeWaterTexture(2));
const getOceanTex  = () => (oceanTex  ??= makeWaterTexture(26));

// Drifts both water textures — mounted once at scene root so every water
// surface gently shimmers. The drift runs DOWNWIND: direction follows the
// hole's wind vector and speed scales with wind strength (calm = slow drift).
function WaterAnimator({ wind }) {
  useFrame((_, dt) => {
    const d  = Math.min(dt, 0.05);
    const dx = wind?.dx ?? 0, dy = wind?.dy ?? 0;
    const windy = Math.hypot(dx, dy) > 0.001;
    // Texture offsets move opposite to apparent motion; the ocean plane's V
    // axis maps to world -Z — signs below make waves visually travel downwind.
    const vx = windy ? -dx * 2.4 : -0.010;
    const vy = windy ?  dy * 2.4 + 0.002 : 0.006;
    getHazardTex().offset.x += vx * d;
    getHazardTex().offset.y += vy * d;
    getOceanTex().offset.x  += vx * d * 1.25;
    getOceanTex().offset.y  += vy * d * 1.25;
  });
  return null;
}

function WaterHazard({ water }) {
  const cx = wx(water.x + water.w / 2);
  const cz = wz(water.y + water.h / 2);
  return (
    <mesh position={[cx, -PH / 2 + 0.05, cz]}>
      <boxGeometry args={[water.w * S, 0.24, water.h * S]} />
      <meshLambertMaterial map={getHazardTex()} color="#3a7bd6" transparent opacity={0.94} />
    </mesh>
  );
}

export { WaterAnimator, WaterHazard, getHazardTex, getOceanTex };
