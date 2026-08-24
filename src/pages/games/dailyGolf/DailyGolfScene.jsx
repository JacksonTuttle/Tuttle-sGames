import { useRef, useEffect, useCallback, useMemo } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, Stars } from '@react-three/drei';
import * as THREE from 'three';
import {
  S, PH, FAIRWAY_Y, WALL_ABOVE, ROUGH_W, BALL_R, CUP_R, NUM_ARC,
  MAX_DRAG_3D, BALL_W, wx, wz, wh, xw, zw, segElevAt,
} from './scene/constants';
import { meterProfile, meterNeedlePos, meterResult } from './utils/physics';
import { Platform } from './scene/Platform';
import { WaterAnimator, WaterHazard, getOceanTex } from './scene/water';
import { IslandDecor, GrassField } from './scene/decor';
import { SpecialPads } from './scene/pads';
import { Bunker, Cup, Flag, Tree } from './scene/objects';
import { ballMaterialProps } from './scene/ballTexture';
import { TRAIL_COLORS, TRAIL_GRADIENTS } from './scene/trailColors';
import { themeForHole } from './utils/themes';

// ── TEE MARKERS ───────────────────────────────────────────────────────────────
function TeeMarkers({ gsRef }) {
  const groupRef = useRef();
  useFrame(() => {
    const gs = gsRef.current;
    if (!groupRef.current || !gs) return;
    const vis = gs.strokes === 0 && gs.phase !== 'scored';
    groupRef.current.visible = !!vis;
    if (!vis) return;
    const teeElevY = segElevAt(gs.hole.tee.x, gs.hole.tee.y, gs.hole.segments);
    groupRef.current.position.set(wx(gs.hole.tee.x), teeElevY + FAIRWAY_Y, wz(gs.hole.tee.y));
  });
  return (
    <group ref={groupRef}>
      {[-9, 9].map((dx, i) => (
        <group key={i} position={[dx * S, 0, 0]}>
          <mesh position={[0, 0.30, 0]}>
            <cylinderGeometry args={[0.02, 0.02, 0.60, 5]} />
            <meshLambertMaterial color="#ffffff" />
          </mesh>
          <mesh position={[0, 0.62, 0]}>
            <sphereGeometry args={[0.065, 8, 8]} />
            <meshLambertMaterial color="#fef08a" />
          </mesh>
        </group>
      ))}
    </group>
  );
}

// ── BALL ──────────────────────────────────────────────────────────────────────
function Ball({ gsRef, fallingRef, skin }) {
  const ballRef = useRef();
  const prevPosRef = useRef(null);
  const rollAxis = useMemo(() => new THREE.Vector3(), []);

  useFrame(() => {
    const gs = gsRef.current;
    if (!gs || !ballRef.current) return;
    if (fallingRef.current) {
      const elapsed = (Date.now() - fallingRef.current.startTime) / 1000;
      const fallY   = fallingRef.current.startY - elapsed * elapsed * 22;
      ballRef.current.position.set(
        fallingRef.current.startX, Math.max(fallY, -6), fallingRef.current.startZ,
      );
      ballRef.current.visible = true;
      prevPosRef.current = null;
    } else {
      const segElevY = gs._segElevY || 0;
      // Visual-only clamp: keep ball center at least BALL_WR (= ball radius in world
      // units) inside each hard segment edge, so the ball sphere never overlaps the
      // orange wall geometry. Physics bounces at this same inset boundary, so the
      // ball appears to touch the wall and rebound — no visual penetration.
      // Skip when airborne — flying balls can legitimately pass over walls.
      const BALL_WR = 5; // must match BALL_RADIUS in DailyGolfGame.jsx
      let vx = gs.ball.x, vy = gs.ball.y;
      if (gs.ball.z <= 0) {
        const segs = gs.hole?.segments;
        if (segs) {
          let bestSeg = null, bestD = Infinity;
          for (const s of segs) {
            const ex = Math.max(0, Math.abs(vx - s.x) - s.w / 2);
            const ey = Math.max(0, Math.abs(vy - s.y) - s.h / 2);
            if (ex + ey < bestD) { bestD = ex + ey; bestSeg = s; }
          }
          if (bestSeg) {
            const hw = Math.max(bestSeg.w / 2 - BALL_WR, 0);
            const hh = Math.max(bestSeg.h / 2 - BALL_WR, 0);
            vx = Math.max(bestSeg.x - hw, Math.min(bestSeg.x + hw, vx));
            vy = Math.max(bestSeg.y - hh, Math.min(bestSeg.y + hh, vy));
          }
        }
      }
      const bx = wx(vx);
      const by = segElevY + FAIRWAY_Y + wh(gs.ball.z) + BALL_R;
      const bz = wz(vy);
      ballRef.current.position.set(bx, by, bz);
      ballRef.current.visible = gs.phase !== 'scored';

      // Roll the ball as it travels — rotate about the horizontal axis
      // perpendicular to its motion, by (distance traveled / radius), so it
      // reads as genuinely tumbling forward rather than sliding.
      if (ballRef.current.visible && gs.phase !== 'idle') {
        const prev = prevPosRef.current;
        if (prev) {
          const dx = bx - prev.x, dz = bz - prev.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 1e-4) {
            rollAxis.set(dz, 0, -dx).normalize();
            ballRef.current.rotateOnWorldAxis(rollAxis, dist / BALL_R);
          }
        }
        prevPosRef.current = { x: bx, z: bz };
      } else {
        prevPosRef.current = null;
      }
    }
  });

  return (
    <mesh ref={ballRef} castShadow>
      <sphereGeometry args={[BALL_R, 20, 20]} />
      <meshLambertMaterial {...ballMaterialProps(skin)} />
    </mesh>
  );
}

// ── TRAIL ─────────────────────────────────────────────────────────────────────
// Equipped golf-trail cosmetic. Drawn as TWO point layers — a fat, faint,
// additively-blended halo behind a bright core — which reads as a glowing
// streak rather than the thin dotted line a single layer gives. Both layers
// use per-point vertex colors so the tail can fade out along its length
// (PointsMaterial has no per-point size/alpha, but scaling a point's color
// toward black under additive blending fades it just as convincingly).
const TRAIL_MAX_PTS = 40;   // longer streak than the old 24
function Trail({ gsRef, skin }) {
  const coreRef = useRef();
  const glowRef = useRef();
  const rainbow = skin === 'trail_rainbow';
  const gradient = TRAIL_GRADIENTS[skin];
  const baseColor = useRef(new THREE.Color());
  const gradStops = useRef([new THREE.Color(), new THREE.Color(), new THREE.Color()]);

  useFrame(({ clock }) => {
    const gs = gsRef.current;
    if (!gs || !coreRef.current) return;   // glow layer only exists when a skin is equipped
    const trail = gs.trail || [];
    const segElevY = gs._segElevY || 0;
    const arr  = new Float32Array(TRAIL_MAX_PTS * 3);
    const cols = new Float32Array(TRAIL_MAX_PTS * 3);
    const c = new THREE.Color();
    if (gradient) gradient.forEach((hex, i) => gradStops.current[i].set(hex));
    else if (!rainbow) baseColor.current.set(TRAIL_COLORS[skin] || '#ffffff');

    // Last real point — unused slots collapse onto it and are coloured
    // black so they vanish instead of piling up at the world origin.
    let lastX = 0, lastY = 0, lastZ = 0;
    for (let i = 0; i < TRAIL_MAX_PTS; i++) {
      const pt = trail[i];
      if (pt) {
        lastX = wx(pt.x);
        lastY = segElevY + FAIRWAY_Y + wh(pt.z) + BALL_R * 0.3;
        lastZ = wz(pt.y);
      }
      arr[i*3] = lastX; arr[i*3+1] = lastY; arr[i*3+2] = lastZ;

      // Fade along the tail; empty slots are fully black (invisible).
      const fade = pt ? 1 - (i / TRAIL_MAX_PTS) * 0.85 : 0;
      if (rainbow) {
        c.setHSL(((i / TRAIL_MAX_PTS) + clock.elapsedTime * 0.25) % 1, 1, 0.6);
      } else if (gradient) {
        // Two-segment lerp across the three stops, head → tail.
        const t = (i / (TRAIL_MAX_PTS - 1)) * 2;
        const seg = t < 1 ? 0 : 1;
        c.copy(gradStops.current[seg]).lerp(gradStops.current[seg + 1], t - seg);
      } else {
        c.copy(baseColor.current);
      }
      cols[i*3] = c.r * fade; cols[i*3+1] = c.g * fade; cols[i*3+2] = c.b * fade;
    }

    for (const ref of [coreRef, glowRef]) {
      if (!ref.current) continue;
      const g = ref.current.geometry;
      g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      g.attributes.position.needsUpdate = true;
      g.attributes.color.needsUpdate = true;
    }
  });

  // No cosmetic equipped: the original subtle white speckle, untouched.
  const size = skin ? 0.2 : 0.06;
  return (
    <>
      {skin && (
        <points ref={glowRef} renderOrder={2}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[new Float32Array(TRAIL_MAX_PTS * 3), 3]} />
            <bufferAttribute attach="attributes-color" args={[new Float32Array(TRAIL_MAX_PTS * 3), 3]} />
          </bufferGeometry>
          <pointsMaterial
            vertexColors
            size={size * 2.6}
            transparent
            opacity={0.4}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            sizeAttenuation
          />
        </points>
      )}
      <points ref={coreRef} renderOrder={3}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[new Float32Array(TRAIL_MAX_PTS * 3), 3]} />
          <bufferAttribute attach="attributes-color" args={[new Float32Array(TRAIL_MAX_PTS * 3), 3]} />
        </bufferGeometry>
        <pointsMaterial
          vertexColors
          size={size}
          transparent
          opacity={skin ? 1 : 0.4}
          depthWrite={false}
          sizeAttenuation
        />
      </points>
    </>
  );
}

// ── CUP BURST ── equipped hole-explosion cosmetic, fired when the ball drops
const BURST_STYLES = {
  explode_fireworks: { colors: ['#ef4444', '#facc15', '#4ade80', '#60a5fa', '#c084fc'], up: 2.6, spread: 2.2, g: 3.6 },
  explode_confetti:  { colors: ['#f472b6', '#facc15', '#4ade80', '#60a5fa', '#fb923c'], up: 2.2, spread: 1.6, g: 1.6 },
  explode_geyser:    { colors: ['#fde047', '#facc15', '#eab308'],                        up: 3.4, spread: 0.7, g: 4.2 },
  // Tall + narrow reads as an eruption; wide + slow reads as a drift.
  explode_volcano:   { colors: ['#dc2626', '#ea580c', '#f97316', '#1c1917'],             up: 3.8, spread: 1.1, g: 4.6 },
  explode_blizzard:  { colors: ['#ffffff', '#e0f2fe', '#bae6fd', '#7dd3fc'],             up: 2.4, spread: 2.4, g: 1.2 },
  explode_emerald:   { colors: ['#34d399', '#10b981', '#a7f3d0', '#059669'],             up: 2.8, spread: 1.5, g: 3.4 },
  explode_bubbles:   { colors: ['#bae6fd', '#e0f2fe', '#ffffff', '#93c5fd'],             up: 1.8, spread: 1.3, g: 0.5 },
  explode_starfall:  { colors: ['#fde047', '#fef9c3', '#facc15', '#ffffff'],             up: 4.2, spread: 0.9, g: 3.0 },
  explode_toxic:     { colors: ['#a3e635', '#65a30d', '#ecfccb', '#4d7c0f'],             up: 2.2, spread: 1.8, g: 2.2 },
  explode_petals:    { colors: ['#f9a8d4', '#fbcfe8', '#f472b6', '#fdf2f8'],             up: 2.4, spread: 2.0, g: 0.9 },
  explode_void:      { colors: ['#7c3aed', '#a855f7', '#4c1d95', '#e9d5ff'],             up: 3.0, spread: 1.7, g: 2.8 },
  explode_shockwave: { colors: ['#ffffff', '#f1f5f9', '#cbd5e1'],                        up: 0.6, spread: 3.4, g: 1.0 },
  explode_jackpot:   { colors: ['#fde047', '#eab308', '#ffffff', '#a5f3fc', '#f0abfc'],  up: 3.6, spread: 2.4, g: 3.8 },

  /* ── MYTHIC AND ETERNAL ───────────────────────────────────────────────────
     These eight were in the catalogue for months with no entry here. CupBurst
     reads BURST_STYLES[style] and returns early when it is undefined, so they
     bought, equipped, showed in the wardrobe — and then the ball dropped and
     nothing happened. 155,000 coins at the cheapest, 1,450,000 at the dearest.
     `shopPrices.test.js` guards the whole type now.

     THE NUMBERS ARE THE POINT, NOT THE COLOURS. Eight recoloured puffs would
     be the same failure wearing a different hat — the maxed-army-of-gold-blobs
     bug that this repo has already shipped once. So each of these is a
     different SHAPE and the palette follows it:

       up      how hard it leaves the cup
       spread  how wide it goes
       g       gravity — LOW means it hangs, HIGH means it slams back down

     A column is up-high/spread-low. A shower is up-low/spread-high/g-high. A
     thing that ascends and does not return is g-near-zero. */
  explode_quasar:    { colors: ['#a5f3fc', '#ffffff', '#38bdf8', '#0ea5e9'],             up: 5.4, spread: 0.35, g: 2.4 },
  explode_meteor:    { colors: ['#f97316', '#fbbf24', '#7c2d12', '#fed7aa'],             up: 1.1, spread: 3.2, g: 6.2 },
  explode_starstorm: { colors: ['#fef9c3', '#fde047', '#ffffff', '#c7d2fe', '#a5b4fc'],  up: 4.6, spread: 2.8, g: 1.9 },
  explode_cataclysm: { colors: ['#7f1d1d', '#dc2626', '#f97316', '#1c1917', '#facc15'],  up: 4.4, spread: 3.6, g: 5.4 },
  explode_ascension: { colors: ['#ffffff', '#fef3c7', '#fde68a', '#e0f2fe'],             up: 3.2, spread: 0.5, g: 0.12 },
  explode_judgement: { colors: ['#ffffff', '#fef9c3', '#fbbf24', '#f8fafc'],             up: 6.2, spread: 0.22, g: 1.4 },
  explode_rapture:   { colors: ['#ffffff', '#e9d5ff', '#f5d0fe', '#fae8ff'],             up: 2.0, spread: 4.2, g: 0.35 },
  explode_genesis:   { colors: ['#312e81', '#7c3aed', '#f0abfc', '#ffffff', '#22d3ee'],  up: 3.0, spread: 2.6, g: 0.55 },
};
// Sinking a putt is the payoff of the whole hole, and the old burst was 18
// small specks that faded inside 1.3s — easy to miss entirely if the camera
// wasn't tight on the cup. It's now a three-part effect: a dense particle
// burst, a shockwave ring racing out across the green, and a flat glow disc
// at the cup.
//
// NO POINT LIGHT HERE, deliberately. A light flash looked best of all, but
// adding or removing a light changes the scene's lighting setup, and three.js
// responds by recompiling the shader for EVERY material in the scene. Because
// this group toggles visible on and off, that recompile landed exactly on the
// frame the ball dropped — a visible freeze on a phone at the worst possible
// moment. The glow disc is an unlit additive mesh: same bright pop at the
// cup, zero effect on scene lighting, no recompile.
const BURST_N = 26;              // 18 originally, briefly 44 — see the note below
const BURST_SEC = 1.9;
const PART_SCALE = 0.5;          // fewer, but bigger, so it reads just as loud
const LAUNCH_BOOST = 1.4;
const RING_SEC = 0.55;           // shockwave is quick and sharp
const RING_MAX = 4.2;
const FLASH_SEC = 0.4;

function CupBurst({ gsRef, style }) {
  const groupRef = useRef();
  const partsRef = useRef();
  const ringRef = useRef();
  const flashRef = useRef();
  const lastPhaseRef = useRef('idle');
  const stateRef = useRef(null);
  const conf = BURST_STYLES[style];

  useFrame(() => {
    const gs = gsRef.current;
    const g = groupRef.current;
    if (!conf || !gs || !g) return;
    if (gs.phase !== lastPhaseRef.current) {
      if (gs.phase === 'scored') {
        stateRef.current = {
          t0: performance.now(),
          parts: Array.from({ length: BURST_N }, () => {
            const a = Math.random() * Math.PI * 2;
            return {
              vx: Math.cos(a) * conf.spread * LAUNCH_BOOST * (0.4 + Math.random() * 0.6),
              vz: Math.sin(a) * conf.spread * LAUNCH_BOOST * (0.4 + Math.random() * 0.6),
              vy: conf.up * LAUNCH_BOOST * (0.7 + Math.random() * 0.5),
              s: 0.5 + Math.random() * 0.6,
              spin: (Math.random() - 0.5) * 8,
            };
          }),
        };
      }
      lastPhaseRef.current = gs.phase;
    }
    const st = stateRef.current;
    if (!st) { g.visible = false; return; }
    const t = (performance.now() - st.t0) / 1000;
    if (t > BURST_SEC) { stateRef.current = null; g.visible = false; return; }
    g.visible = true;
    const segElevY = gs._segElevY || 0;
    g.position.set(wx(gs.hole.cup.x), segElevY + FAIRWAY_Y + 0.1, wz(gs.hole.cup.y));

    // Hold full brightness through the first third, then fade. Fading from
    // frame one is what made the old burst read as a puff rather than a bang.
    const life = t / BURST_SEC;
    const fade = life < 0.35 ? 1 : Math.max(0, 1 - (life - 0.35) / 0.65);
    const popIn = Math.min(1, t / 0.06);

    partsRef.current?.children.forEach((m, i) => {
      const p = st.parts[i];
      if (!p) return;
      m.position.set(p.vx * t, Math.max(0.02, p.vy * t - conf.g * t * t * 0.5), p.vz * t);
      m.scale.setScalar(popIn * PART_SCALE * p.s * (0.55 + 0.45 * fade));
      m.rotation.y = p.spin * t;
      m.rotation.x = p.spin * t * 0.6;
      if (m.material) m.material.opacity = fade;
    });

    // Shockwave: a ring skimming the green, so the effect reads even when the
    // camera is low and the airborne particles are off the top of the frame.
    const ring = ringRef.current;
    if (ring) {
      const rt = Math.min(1, t / RING_SEC);
      ring.visible = rt < 1;
      const r = 0.2 + RING_MAX * rt;
      ring.scale.set(r, r, r);
      if (ring.material) ring.material.opacity = (1 - rt) * 0.85;
    }

    // Glow disc: a bright additive flare on the green, sized to the cup and
    // gone in under half a second. Reads like a flash without being one.
    const flash = flashRef.current;
    if (flash) {
      const ft = t / FLASH_SEC;
      flash.visible = ft < 1;
      const fs = 1.1 + 2.2 * ft;
      flash.scale.set(fs, fs, fs);
      if (flash.material) flash.material.opacity = Math.max(0, 0.8 * (1 - ft));
    }
  });

  if (!conf) return null;
  return (
    <group ref={groupRef} visible={false}>
      <group ref={partsRef}>
        {Array.from({ length: BURST_N }, (_, i) => (
          <mesh key={i}>
            {style === 'explode_confetti'
              ? <boxGeometry args={[1, 0.15, 0.6]} />
              : style === 'explode_geyser'
                ? <cylinderGeometry args={[0.5, 0.5, 0.12, 10]} />
                : <sphereGeometry args={[0.5, 8, 8]} />}
            <meshBasicMaterial color={conf.colors[i % conf.colors.length]} transparent opacity={1} />
          </mesh>
        ))}
      </group>

      <mesh ref={ringRef} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <ringGeometry args={[0.82, 1, 40]} />
        <meshBasicMaterial
          color={conf.colors[0]}
          transparent
          opacity={0}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>

      <mesh ref={flashRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} visible={false}>
        <circleGeometry args={[1, 28]} />
        <meshBasicMaterial
          color={conf.colors[0]}
          transparent
          opacity={0}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}

// ── AIM INDICATORS ────────────────────────────────────────────────────────────
function AimIndicators({ gsRef, dragRef, powerRef, clubDef }) {
  const arcRef  = useRef(); // dashed line — lofted shots
  const puttRef = useRef(); // dashed line — putter
  const landRef = useRef(); // ring mesh  — first landing spot

  useFrame(() => {
    const gs     = gsRef.current;
    const active = gs?.phase === 'aiming' && dragRef.current;
    if (arcRef.current)  arcRef.current.visible  = false;
    if (puttRef.current) puttRef.current.visible  = false;
    if (landRef.current) landRef.current.visible  = false;
    if (!active) return;

    const segElevY = gs._segElevY || 0;
    const bx = wx(gs.ball.x);
    const by = segElevY + FAIRWAY_Y + BALL_R * 0.4;
    const bz = wz(gs.ball.y);
    const dx = bx - dragRef.current.x;
    const dz = bz - dragRef.current.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) return;

    const pow     = powerRef.current;
    const nx      = dx / len;
    const nz      = dz / len;
    const club    = clubDef?.current;
    const loftRad = (club?.loft ?? 0) * Math.PI / 180;
    const speed   = pow * (club?.maxPower ?? 5);

    if (loftRad > 0) {
      // ── Lofted arc (driver / iron) ──────────────────────────────────────
      arcRef.current.visible = true;

      const speedH = speed * Math.cos(loftRad);
      const speedZ = speed * Math.sin(loftRad);
      const G = 0.12, BOUNCE = 0.38, FRIC = 0.85;

      const pts = new Float32Array(NUM_ARC * 3);
      let ax = gs.ball.x, ay = gs.ball.y, az = 0;
      let avx = nx * speedH, avy = nz * speedH, avz = speedZ;
      let dotIdx = 0;
      let landX = null, landY = null;

      for (let step = 0; step < NUM_ARC * 6 + 400 && dotIdx < NUM_ARC; step++) {
        ax += avx; ay += avy; az += avz;
        avz -= G;
        if (az <= 0 && avz < 0) {
          if (landX === null) { landX = ax; landY = ay; }
          az = 0; avz = -avz * BOUNCE;
          avx *= FRIC; avy *= FRIC;
          if (avz < 0.3) avz = 0;
        }
        if (step % 6 === 0) {
          pts[dotIdx * 3]     = wx(ax);
          pts[dotIdx * 3 + 1] = segElevY + FAIRWAY_Y + Math.max(0, az) * S * 1.8 + BALL_R * 0.2;
          pts[dotIdx * 3 + 2] = wz(ay);
          dotIdx++;
        }
        if (az === 0 && avz === 0 && Math.hypot(avx, avy) < 0.05) break;
      }
      const lx = dotIdx > 0 ? pts[(dotIdx-1)*3]   : bx;
      const ly = dotIdx > 0 ? pts[(dotIdx-1)*3+1] : by;
      const lz = dotIdx > 0 ? pts[(dotIdx-1)*3+2] : bz;
      for (let i = dotIdx; i < NUM_ARC; i++) { pts[i*3]=lx; pts[i*3+1]=ly; pts[i*3+2]=lz; }

      const geo = arcRef.current.geometry;
      geo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
      geo.computeBoundingSphere();
      arcRef.current.material.opacity = 0.5 + pow * 0.45;

      if (landX !== null && landRef.current) {
        landRef.current.visible = true;
        landRef.current.position.set(wx(landX), segElevY + FAIRWAY_Y + 0.015, wz(landY));
        landRef.current.material.opacity = 0.4 + pow * 0.5;
      }
    } else {
      // ── Putter guide line ────────────────────────────────────────────────
      puttRef.current.visible = true;

      const dist = pow * 8.5;
      const pts  = new Float32Array(NUM_ARC * 3);
      for (let i = 0; i < NUM_ARC; i++) {
        const t = i / (NUM_ARC - 1);
        pts[i*3]     = bx + nx * dist * t;
        pts[i*3 + 1] = by - BALL_R * 0.2;
        pts[i*3 + 2] = bz + nz * dist * t;
      }

      const geo = puttRef.current.geometry;
      geo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
      geo.computeBoundingSphere();
      puttRef.current.material.opacity = 0.5 + pow * 0.45;
    }
  });

  return (
    <>
      {/* Ballistic arc for driver / iron */}
      <points ref={arcRef} visible={false} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[new Float32Array(NUM_ARC * 3), 3]} />
        </bufferGeometry>
        <pointsMaterial color="#ffffff" size={0.22} sizeAttenuation transparent opacity={0.9} />
      </points>

      {/* Guide line for putter */}
      <points ref={puttRef} visible={false} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[new Float32Array(NUM_ARC * 3), 3]} />
        </bufferGeometry>
        <pointsMaterial color="#7df5a5" size={0.22} sizeAttenuation transparent opacity={0.9} />
      </points>

      {/* Landing spot ring — shows where ball first touches down */}
      <mesh ref={landRef} visible={false} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.14, 0.22, 24]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.75} />
      </mesh>
    </>
  );
}

// ── HOLE OBJECTS ──────────────────────────────────────────────────────────────
function HoleObjects({ hole }) {
  if (!hole) return null;

  // Compute the elevation Y (Three.js) for a world point based on its segment.
  // Falls back to nearest segment so bunkers/trees at junction edges get correct elevation.
  const getElevY = (cx, cy) => {
    let seg = hole.segments.find(s =>
      cx >= s.x - s.w / 2 && cx <= s.x + s.w / 2 &&
      cy >= s.y - s.h / 2 && cy <= s.y + s.h / 2,
    );
    if (!seg) {
      let minDist = Infinity;
      for (const s of hole.segments) {
        const ex = Math.max(0, Math.abs(cx - s.x) - s.w / 2);
        const ey = Math.max(0, Math.abs(cy - s.y) - s.h / 2);
        const d  = Math.hypot(ex, ey);
        if (d < minDist) { minDist = d; seg = s; }
      }
    }
    return (seg?.elev || 0) * S;
  };

  const cupElevY = getElevY(hole.cup.x, hole.cup.y);

  // Clamp the putting green radius so it never overflows the containing fairway.
  const cupSeg = hole.segments.find(s =>
    hole.cup.x >= s.x - s.w / 2 && hole.cup.x <= s.x + s.w / 2 &&
    hole.cup.y >= s.y - s.h / 2 && hole.cup.y <= s.y + s.h / 2,
  ) || hole.segments[0];
  // Clamp green radius to 80% of the cup's distance to the nearest fairway edge
  // so the circle never visually overflows the segment walls.
  const cupDistToEdge = Math.min(
    hole.cup.x - (cupSeg.x - cupSeg.w / 2),
    (cupSeg.x + cupSeg.w / 2) - hole.cup.x,
    hole.cup.y - (cupSeg.y - cupSeg.h / 2),
    (cupSeg.y + cupSeg.h / 2) - hole.cup.y,
  ) * S;
  const cupGreenR = Math.min(CUP_R * 5, cupDistToEdge * 0.80);

  return (
    <>
      {hole.segments.map((seg, i) => <Platform key={i} seg={seg} allSegs={hole.segments} />)}
      {hole.bunkers.filter(b => {
        const distToCup = Math.hypot(b.cx - hole.cup.x, b.cy - hole.cup.y);
        if (distToCup < cupGreenR / S + (b.r ?? 8)) return false;
        return hole.segments.some(s => {
          const ex = Math.max(0, Math.abs(b.cx - s.x) - s.w / 2);
          const ey = Math.max(0, Math.abs(b.cy - s.y) - s.h / 2);
          return Math.hypot(ex, ey) <= ROUGH_W * 1.5;
        });
      }).map((b, i) => <Bunker key={i} bunker={b} elevY={getElevY(b.cx, b.cy)} />)}
      <SpecialPads hole={hole} getElevY={getElevY} />
      <Cup  cup={hole.cup} elevY={cupElevY} greenR={cupGreenR} />
      <Flag cup={hole.cup} elevY={cupElevY} wind={hole.wind} />
      {hole.trees?.map((t, i)      => <Tree key={i} tree={t} elevY={getElevY(t.cx, t.cy)} />)}
    </>
  );
}

// ── SCENE CONTENT ─────────────────────────────────────────────────────────────
const AIM_COMMIT_PX = 14;  // px of drag before we commit to aiming (vs camera orbit)
const AIM_CANCEL_PX = 32;  // px of fast swipe that cancels pending aim entirely

function SceneContent({
  gsRef, hole, controlsRef, clubDef,
  updateFlying, updateRolling, checkCup,
  onPhaseChange, onStrokesChange, onShowHoleResult, onWallBounce, onPowerChange, cancelRef,
  windArrowRef, windOverlayRef,
  meterTrackRef, meterNeedleRef, onMeterResult, recenterRef, cosmetics,
}) {
  const { camera, gl } = useThree();
  const isAimingRef    = useRef(false);
  const dragRef        = useRef(null);
  const powerRef       = useRef(0);
  const pendingAimRef  = useRef(null);
  const fallingRef     = useRef(null);
  const raycaster      = useRef(new THREE.Raycaster());
  const activePointers = useRef(new Set());
  // Swing meter, live during the pull-back on lofted clubs: the needle's
  // phase (in cycles — integrated per-frame so speed can change with the
  // pull distance mid-drag without the needle jumping), plus the last zone
  // gradient applied so the DOM is only restyled when the zones change.
  const meterPhaseRef  = useRef(0);
  const meterBgRef     = useRef('');

  // Expose imperative camera recenter: swing the camera back behind the ball,
  // looking down the line to the cup — the rescue for anyone who orbits or
  // pans themselves lost.
  useEffect(() => {
    if (!recenterRef) return;
    recenterRef.current = () => {
      const gs = gsRef.current;
      if (!gs || !controlsRef.current) return;
      const bx = wx(gs.ball.x), bz = wz(gs.ball.y);
      const cx = wx(gs.hole.cup.x), cz = wz(gs.hole.cup.y);
      const back = new THREE.Vector3(bx - cx, 0, bz - cz);
      if (back.lengthSq() < 1e-6) back.set(0, 0, 1); else back.normalize();
      const elevY = gs._segElevY || 0;
      controlsRef.current.target.set(bx, elevY + 0.4, bz);
      camera.position.set(bx + back.x * 4.5, elevY + FAIRWAY_Y + 4.4, bz + back.z * 4.5);
      controlsRef.current.update();
    };
  }, [recenterRef, gsRef, controlsRef, camera]);

  // Expose imperative cancel function so the overlay button can cancel aiming
  useEffect(() => {
    if (!cancelRef) return;
    cancelRef.current = () => {
      const gs = gsRef.current;
      if (gs?.phase === 'aiming') { gs.phase = 'idle'; gs.drag = null; }
      isAimingRef.current  = false;
      dragRef.current      = null;
      powerRef.current     = 0;
      pendingAimRef.current = null;
      if (controlsRef.current) controlsRef.current.enabled = true;
      onPhaseChange('idle');
      onPowerChange?.(0);
    };
  }, [cancelRef, gsRef, controlsRef, onPhaseChange, onPowerChange]);
  const vecBall        = useRef(new THREE.Vector3());
  // Dynamic ground plane; constant updated each frame based on current elevation
  const groundPlane    = useRef(new THREE.Plane(new THREE.Vector3(0, 1, 0), -FAIRWAY_Y));

  // ── camera reset on hole change ──────────────────────────────────────────
  useEffect(() => {
    if (!hole || !controlsRef.current) return;
    // Find tee-segment elevation
    const teeSeg   = hole.segments.find(s =>
      hole.tee.x >= s.x - s.w / 2 && hole.tee.x <= s.x + s.w / 2 &&
      hole.tee.y >= s.y - s.h / 2 && hole.tee.y <= s.y + s.h / 2,
    );
    const teeElevY = (teeSeg?.elev || 0) * S;
    if (gsRef.current) gsRef.current._segElevY = teeElevY;

    const teeX = wx(hole.tee.x), teeZ = wz(hole.tee.y);
    const cupX = wx(hole.cup.x), cupZ = wz(hole.cup.y);

    // Pull camera back behind the tee, tilted for a clear overhead-ish view
    const back = new THREE.Vector3(teeX - cupX, 0, teeZ - cupZ).normalize();
    const camDist = 5.0;
    const midX = (teeX + cupX) / 2, midZ = (teeZ + cupZ) / 2;
    controlsRef.current.target.set(midX, teeElevY + 0.8, midZ);
    camera.position.set(teeX + back.x * camDist, teeElevY + FAIRWAY_Y + 5.5, teeZ + back.z * camDist);
    camera.fov = 65;
    camera.updateProjectionMatrix();
    controlsRef.current.update();
  }, [hole]);

  // ── raycast to fairway surface ───────────────────────────────────────────
  const getGroundPoint = useCallback((clientX, clientY) => {
    const rect = gl.domElement.getBoundingClientRect();
    const nx   =  ((clientX - rect.left) / rect.width)  * 2 - 1;
    const ny   = -((clientY - rect.top)  / rect.height) * 2 + 1;
    raycaster.current.setFromCamera({ x: nx, y: ny }, camera);
    const pt  = new THREE.Vector3();
    // Primary: intersect the dynamic ground plane at current fairway height
    if (raycaster.current.ray.intersectPlane(groundPlane.current, pt)) return pt;
    // Fallback for upward-pointing rays (dragging toward far end on long/diagonal holes):
    // march the ray to a point far in front and project it down to the fairway surface.
    const fairwayY = -groundPlane.current.constant;
    const marchDist = Math.max(8, (camera.position.y - fairwayY) * 2.5);
    raycaster.current.ray.at(marchDist, pt);
    pt.y = fairwayY;
    return pt;
  }, [camera, gl]);

  // ── canvas-level ball tap detection ─────────────────────────────────────
  // Projects the ball to screen space and starts aiming when user taps within
  // TAP_PX pixels, regardless of which shot number it is.
  const TAP_PX = 55; // screen-space hit radius (px)
  const tmpVec  = useRef(new THREE.Vector3());
  const startAiming = useCallback((clientX, clientY) => {
    const gs = gsRef.current;
    if (!gs || gs.phase !== 'idle' || fallingRef.current) return false;
    // Project ball world position to screen
    const segElevY = gs._segElevY || 0;
    tmpVec.current.set(wx(gs.ball.x), segElevY + FAIRWAY_Y + BALL_R, wz(gs.ball.y));
    tmpVec.current.project(camera);
    const rect = gl.domElement.getBoundingClientRect();
    const bsx  = (tmpVec.current.x  + 1) / 2 * rect.width;
    const bsy  = (-tmpVec.current.y + 1) / 2 * rect.height;
    if (Math.hypot(clientX - rect.left - bsx, clientY - rect.top - bsy) > TAP_PX) return false;
    // Within tap radius — begin aiming
    if (controlsRef.current) controlsRef.current.enabled = false;
    isAimingRef.current = true;
    meterPhaseRef.current = 0;   // swing meter needle restarts at the left edge
    meterBgRef.current = '';
    gs.phase = 'aiming';
    onPhaseChange('aiming');
    const pt    = getGroundPoint(clientX, clientY);
    const usePt = pt ?? new THREE.Vector3(wx(gs.ball.x), segElevY + FAIRWAY_Y, wz(gs.ball.y));
    dragRef.current = usePt.clone();
    gs.drag = { current: { x: xw(usePt.x), y: zw(usePt.z) } };
    return true;
  }, [gsRef, controlsRef, onPhaseChange, getGroundPoint, camera, gl]);

  // ── native pointer events ────────────────────────────────────────────────
  useEffect(() => {
    const canvas = gl.domElement;

    const cancelAim = () => {
      pendingAimRef.current = null;
      if (!isAimingRef.current) return;
      isAimingRef.current = false;
      if (controlsRef.current) controlsRef.current.enabled = true;
      const gs = gsRef.current;
      if (gs?.phase === 'aiming') { gs.phase = 'idle'; onPhaseChange('idle'); }
      dragRef.current = null; powerRef.current = 0;
      onPowerChange?.(0);
    };

    // Fires the shot the aim (and, for lofted clubs, the swing meter) built.
    const fireShot = (angle, power) => {
      const gs = gsRef.current;
      if (!gs) return;
      const loftRad = clubDef.current.loft * Math.PI / 180;
      gs.vx = Math.cos(angle) * power * Math.cos(loftRad);
      gs.vy = Math.sin(angle) * power * Math.cos(loftRad);
      gs.vz = power * Math.sin(loftRad);
      gs.prevBall = { ...gs.ball };
      gs.strokes += 1;
      onStrokesChange(gs.strokes);
      gs.trail  = [];
      gs.lipout = 0;
      gs.drag   = null;
      gs.phase  = gs.vz > 0.01 ? 'flying' : 'rolling';
      onPhaseChange(gs.phase);
    };

    // On touch/click near the ball: set a pending aim rather than immediately
    // entering aiming mode. Only commit to aiming after a deliberate small drag
    // (AIM_COMMIT_PX). Fast swipes (AIM_CANCEL_PX) are camera orbits.
    const onDown = (e) => {
      if (e.pointerId != null) activePointers.current.add(e.pointerId);
      // Multi-touch (pinch zoom) — cancel any pending/active aim immediately
      if ((e.touches?.length > 1) || activePointers.current.size > 1) { cancelAim(); return; }
      const cx = e.touches ? e.touches[0].clientX : e.clientX;
      const cy = e.touches ? e.touches[0].clientY : e.clientY;
      const gs = gsRef.current;
      if (!gs || gs.phase !== 'idle' || fallingRef.current) return;
      tmpVec.current.set(wx(gs.ball.x), (gs._segElevY || 0) + FAIRWAY_Y + BALL_R, wz(gs.ball.y));
      tmpVec.current.project(camera);
      const rect = gl.domElement.getBoundingClientRect();
      const bsx  = (tmpVec.current.x  + 1) / 2 * rect.width;
      const bsy  = (-tmpVec.current.y + 1) / 2 * rect.height;
      if (Math.hypot(cx - rect.left - bsx, cy - rect.top - bsy) > TAP_PX) return;
      pendingAimRef.current = { cx, cy };
    };

    const onMove = (e) => {
      // Multi-touch (pinch zoom) — cancel pending aim so it doesn't commit
      if ((e.touches?.length > 1) || activePointers.current.size > 1) { cancelAim(); return; }
      const cx = e.touches ? e.touches[0].clientX : e.clientX;
      const cy = e.touches ? e.touches[0].clientY : e.clientY;

      // Resolve pending aim: commit after small drag, cancel after fast swipe
      if (pendingAimRef.current && !isAimingRef.current) {
        const moved = Math.hypot(cx - pendingAimRef.current.cx, cy - pendingAimRef.current.cy);
        if (moved > AIM_CANCEL_PX) {
          pendingAimRef.current = null; // fast swipe = camera orbit
          return;
        }
        if (moved > AIM_COMMIT_PX) {
          startAiming(pendingAimRef.current.cx, pendingAimRef.current.cy);
          pendingAimRef.current = null;
          // fall through to update drag to current finger position
        } else {
          return; // still pending — let OrbitControls handle tiny movement
        }
      }

      if (!isAimingRef.current) return;
      const gs = gsRef.current;
      if (!gs || gs.phase !== 'aiming') return;
      const pt = getGroundPoint(cx, cy);
      if (!pt) return;
      const dist = Math.hypot(wx(gs.ball.x) - pt.x, wz(gs.ball.y) - pt.z);

      // Dragged back within 2× ball radius of origin → auto-cancel (slingshot released)
      if (dist < BALL_R * 2) {
        gs.phase = 'idle'; gs.drag = null;
        isAimingRef.current = false;
        dragRef.current = null; powerRef.current = 0;
        pendingAimRef.current = null;
        if (controlsRef.current) controlsRef.current.enabled = true;
        onPhaseChange('idle');
        onPowerChange?.(0);
        return;
      }

      dragRef.current = pt.clone();
      gs.drag = { current: { x: xw(pt.x), y: zw(pt.z) } };
      powerRef.current = Math.min(dist, MAX_DRAG_3D) / MAX_DRAG_3D;
      onPowerChange?.(powerRef.current);
    };

    const onUp = (e) => {
      if (e?.pointerId != null) activePointers.current.delete(e.pointerId);
      pendingAimRef.current = null;
      if (!isAimingRef.current) return;
      isAimingRef.current = false;
      if (controlsRef.current) controlsRef.current.enabled = true;
      const gs = gsRef.current;
      onPowerChange?.(0);
      if (!gs || gs.phase !== 'aiming' || !dragRef.current) {
        if (gs?.phase === 'aiming') { gs.phase = 'idle'; onPhaseChange('idle'); }
        dragRef.current = null; powerRef.current = 0;
        return;
      }
      const dist = Math.hypot(wx(gs.ball.x) - dragRef.current.x, wz(gs.ball.y) - dragRef.current.z);
      if (dist < MAX_DRAG_3D * 0.15) {
        gs.phase = 'idle'; gs.drag = null;
        onPhaseChange('idle');
        dragRef.current = null; powerRef.current = 0;
        return;
      }
      const dx_w      = (wx(gs.ball.x) - dragRef.current.x) / S;
      const dy_w      = (wz(gs.ball.y) - dragRef.current.z) / S;
      const clamped   = Math.min(dist, MAX_DRAG_3D);
      const powerFrac = clamped / MAX_DRAG_3D;
      const power     = powerFrac * clubDef.current.maxPower;
      const angle     = Math.atan2(dy_w, dx_w);
      dragRef.current  = null;
      powerRef.current = 0;
      if (clubDef.current.loft === 0) {
        // Putts stay pure touch — no meter between you and the read.
        fireShot(angle, power);
      } else {
        // Lofted swing: the release IS the swing — lock the needle wherever
        // the sweep is right now and fire with that accuracy in one motion.
        const profile = meterProfile(gs.club, powerFrac, gs.strokes);
        const pos = meterNeedlePos(meterPhaseRef.current, 1);
        const res = meterResult(pos, profile);
        onMeterResult?.(res.zone);
        fireShot(angle + res.angleDeg * Math.PI / 180, power * res.powerMult);
      }
    };

    const onCancel = (e) => { if (e?.pointerId != null) activePointers.current.delete(e.pointerId); cancelAim(); };

    canvas.addEventListener('pointerdown',   onDown,   { passive: true });
    canvas.addEventListener('touchstart',    onDown,   { passive: true });
    canvas.addEventListener('pointermove',   onMove,   { passive: true });
    canvas.addEventListener('pointerup',     onUp);
    canvas.addEventListener('pointercancel', onCancel, { passive: true });
    canvas.addEventListener('touchmove',     onMove,   { passive: true });
    canvas.addEventListener('touchend',      onUp);
    return () => {
      canvas.removeEventListener('pointerdown',   onDown);
      canvas.removeEventListener('touchstart',    onDown);
      canvas.removeEventListener('pointermove',   onMove);
      canvas.removeEventListener('pointerup',     onUp);
      canvas.removeEventListener('pointercancel', onCancel);
      canvas.removeEventListener('touchmove',     onMove);
      canvas.removeEventListener('touchend',      onUp);
    };
  }, [gl, gsRef, controlsRef, getGroundPoint, onPhaseChange, onStrokesChange, clubDef, startAiming, onPowerChange, camera, onMeterResult]);

  // ── game loop ────────────────────────────────────────────────────────────
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const gs = gsRef.current;
    if (!gs || !controlsRef.current) return;

    // Track current segment elevation (used by Ball, AimIndicators, etc. via gs._segElevY)
    if (!fallingRef.current) {
      const elev = segElevAt(gs.ball.x, gs.ball.y, gs.hole.segments);
      if (elev !== undefined) gs._segElevY = elev;
    }

    // Keep ground plane at the current fairway surface for accurate aiming raycast
    const curFairwayY = (gs._segElevY || 0) + FAIRWAY_Y;
    groundPlane.current.constant = -curFairwayY;

    if (fallingRef.current) return; // physics paused during fall animation

    // Swing meter, live during the pull-back on lofted clubs: the needle
    // sweeps while the player holds their aim, and the zones/speed track the
    // CURRENT pull distance every frame — dragging farther visibly speeds
    // the needle up and shrinks the green in real time. Phase is integrated
    // (not derived from a start time) so those speed changes never make the
    // needle jump. The zone gradient only touches the DOM when it changes.
    if (gs.phase === 'aiming' && clubDef.current.loft > 0) {
      const profile = meterProfile(gs.club, powerRef.current, gs.strokes);
      meterPhaseRef.current = (meterPhaseRef.current + profile.speed * dt) % 1;
      if (meterTrackRef?.current) {
        const g = 50 * profile.green, y = 50 * profile.yellow, o = 50 * profile.orange;
        const bg =
          `linear-gradient(90deg,`
          + ` #ef4444 0%, #ef4444 ${(50 - o).toFixed(1)}%, #f97316 ${(50 - o).toFixed(1)}%, #f97316 ${(50 - y).toFixed(1)}%,`
          + ` #facc15 ${(50 - y).toFixed(1)}%, #facc15 ${(50 - g).toFixed(1)}%, #4ade80 ${(50 - g).toFixed(1)}%, #4ade80 ${(50 + g).toFixed(1)}%,`
          + ` #facc15 ${(50 + g).toFixed(1)}%, #facc15 ${(50 + y).toFixed(1)}%, #f97316 ${(50 + y).toFixed(1)}%, #f97316 ${(50 + o).toFixed(1)}%,`
          + ` #ef4444 ${(50 + o).toFixed(1)}%, #ef4444 100%)`;
        if (bg !== meterBgRef.current) {
          meterTrackRef.current.style.background = bg;
          meterBgRef.current = bg;
        }
      }
      if (meterNeedleRef?.current) {
        const pos = meterNeedlePos(meterPhaseRef.current, 1);
        meterNeedleRef.current.style.left = `${((pos + 1) / 2) * 100}%`;
      }
    }

    const wasPhase = gs.phase;
    const prevVx = gs.vx, prevVy = gs.vy;
    if (gs.phase === 'flying')  { updateFlying(gs);  checkCup(gs); }
    if (gs.phase === 'rolling') {
      updateRolling(gs); checkCup(gs);
      // Detect wall bounce: velocity sign flipped on one axis while still rolling
      if (gs.phase === 'rolling' && onWallBounce &&
          (Math.sign(gs.vx) !== Math.sign(prevVx) || Math.sign(gs.vy) !== Math.sign(prevVy))) {
        onWallBounce();
      }
    }

    if (gs.phase !== wasPhase) {
      onPhaseChange(gs.phase);

      if (gs.phase === 'scored') {
        setTimeout(() => onShowHoleResult(), 700);
      }

      if (gs.phase === 'water' || gs.phase === 'trees') {
        fallingRef.current = {
          startTime: Date.now(),
          startX:    wx(gs.ball.x),
          startY:    (gs._segElevY || 0) + FAIRWAY_Y + wh(gs.ball.z || 0) + BALL_R,
          startZ:    wz(gs.ball.y),
        };
        setTimeout(() => {
          fallingRef.current = null;
          const g = gsRef.current;
          if (!g) return;
          g.strokes += 1;
          onStrokesChange(g.strokes);
          g.ball  = { ...g.prevBall, z: 0 };
          g.vx = 0; g.vy = 0; g.vz = 0;
          g.trail = [];
          g.phase = 'idle';
          onPhaseChange('idle');
        }, 750);
      }
    }

    // Camera: during flight/roll, translate both camera + target so ball stays in frame
    if (gs.phase === 'flying' || gs.phase === 'rolling') {
      const segElevY = gs._segElevY || 0;
      vecBall.current.set(wx(gs.ball.x), segElevY + 0.2, wz(gs.ball.y));
      const oldTarget = controlsRef.current.target.clone();
      controlsRef.current.target.lerp(vecBall.current, 0.07);
      const delta = controlsRef.current.target.clone().sub(oldTarget);
      camera.position.add(delta);
      controlsRef.current.update();
    }

    // Camera: during idle, gently re-centre if ball has drifted far
    if (gs.phase === 'idle' || gs.phase === 'aiming') {
      const segElevY = gs._segElevY || 0;
      vecBall.current.set(wx(gs.ball.x), segElevY + 0.2, wz(gs.ball.y));
      const dist = controlsRef.current.target.distanceTo(vecBall.current);
      if (dist > 3.0) {
        const oldTarget = controlsRef.current.target.clone();
        controlsRef.current.target.lerp(vecBall.current, 0.025);
        const delta = controlsRef.current.target.clone().sub(oldTarget);
        camera.position.add(delta);
        controlsRef.current.update();
      }
    }

    // Wind arrow: update to reflect current camera orientation so the arrow
    // always points in the visual direction the wind blows on screen.
    if (windArrowRef?.current && gs.hole?.wind) {
      const wind = gs.hole.wind;
      // Camera's right and forward directions projected onto the horizontal plane
      const camRight = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      camRight.y = 0; camRight.normalize();
      // Column 2 of matrixWorld = camera local +Z in world = direction AWAY from scene.
      // Negate to get the direction the camera looks toward.
      const camFwd = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 2).negate();
      camFwd.y = 0;
      if (camFwd.length() > 0.001) camFwd.normalize();
      // Wind in Three.js world space: game dx → Three.js x, game dy → Three.js z
      const screenR =  wind.dx * camRight.x + wind.dy * camRight.z;
      const screenD = -(wind.dx * camFwd.x   + wind.dy * camFwd.z); // positive = screen down
      const deg     = ((Math.atan2(screenD, screenR) * 180 / Math.PI) + 360) % 360;
      const arrows  = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'];
      windArrowRef.current.textContent = arrows[Math.round(deg / 45) % 8];
      if (windOverlayRef?.current) {
        windOverlayRef.current.style.transform = `rotate(${deg}deg)`;
        // Scale particle intensity with wind speed: W2 (speed≈0.02) → clearly
        // visible, W6+ (speed≈0.06+) → unmissable. Sized/opaqued up on
        // purpose so the wind reads at a glance for everyone.
        const speed = Math.sqrt(wind.dx ** 2 + wind.dy ** 2);
        const t = Math.max(0, Math.min((speed - 0.01) / 0.06, 1));
        const peakOp = 0.4 + t * 0.5;
        windOverlayRef.current.style.setProperty('--wind-peak-op', peakOp.toFixed(2));
        windOverlayRef.current.style.setProperty('--wind-fade-op', (peakOp * 0.6).toFixed(2));
        windOverlayRef.current.style.setProperty('--wind-dur',   `${(3.2 - t * 1.6).toFixed(2)}s`);
        windOverlayRef.current.style.setProperty('--wind-width', `${Math.round(60 + t * 80)}px`);
      }
    }
  });

  // Long grass belongs on land holes only — on island holes the ocean covers
  // the ground plane and grass tips would poke out of the open water.
  const grassy = !hole?.water?.some(w => w.x <= 0 && w.y <= 0 && w.w >= 320 && w.h >= 580);

  return (
    <>
      {grassy && <GrassField gsRef={gsRef} />}
      <HoleObjects hole={hole} />
      <Ball gsRef={gsRef} fallingRef={fallingRef} skin={cosmetics?.golfBall} />
      <Trail gsRef={gsRef} skin={cosmetics?.golfTrail} />
      <CupBurst gsRef={gsRef} style={cosmetics?.holeExplosion} />
      <TeeMarkers gsRef={gsRef} />
      <AimIndicators gsRef={gsRef} dragRef={dragRef} powerRef={powerRef} clubDef={clubDef} />
    </>
  );
}

// ── EXPORTED SCENE ────────────────────────────────────────────────────────────
export default function DailyGolfScene({
  gsRef, hole, clubDef,
  updateFlying, updateRolling, checkCup,
  onPhaseChange, onStrokesChange, onShowHoleResult, onWallBounce, onPowerChange, cancelRef,
  windArrowRef,
  windOverlayRef,
  meterTrackRef, meterNeedleRef, onMeterResult, recenterRef, cosmetics,
}) {
  const controlsRef = useRef();

  // Island holes (water covers the whole logical canvas) float on an endless
  // ocean instead of a black void; land holes keep a solid ground plane.
  const isIslandHole = !!hole?.water?.some(w => w.x <= 0 && w.y <= 0 && w.w >= 320 && w.h >= 580);
  // Per-hole visual theme (sky/fog/stars/lighting/ground) — set-dressing only,
  // never gameplay. Islands get the theme's slightly different water-facing sky.
  const th = themeForHole(hole);
  const skyColor = isIslandHole ? th.islandSky : th.sky;

  return (
    <Canvas
      shadows
      gl={{ antialias: true }}
      camera={{ fov: 65 }}
      style={{ width: '100%', height: '100%', display: 'block' }}
    >
      <color attach="background" args={[skyColor]} />
      <fog attach="fog" args={[skyColor, th.fogNear, th.fogFar]} />

      {th.stars && (
        <Stars
          radius={90}
          depth={35}
          count={th.stars.count}
          factor={th.stars.factor}
          saturation={0}
          fade
          speed={th.stars.speed}
        />
      )}

      <ambientLight intensity={th.ambient} />
      <directionalLight
        position={th.sun.pos}
        intensity={th.sun.intensity}
        color={th.sun.color}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-near={0.5}
        shadow-camera-far={80}
        shadow-camera-left={-30}
        shadow-camera-right={30}
        shadow-camera-top={30}
        shadow-camera-bottom={-30}
      />
      <hemisphereLight skyColor={th.hemi.sky} groundColor={th.hemi.ground} intensity={th.hemi.intensity} />

      {/* Ground plane — endless shimmering ocean on island holes, dark grassy
          night ground on land holes */}
      <WaterAnimator wind={hole?.wind} />
      {isIslandHole ? (
        <mesh position={[0, -PH / 2 - 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[300, 300]} />
          <meshLambertMaterial map={getOceanTex()} color={th.ocean} />
        </mesh>
      ) : (
        <mesh position={[0, -PH / 2 - 0.35, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[300, 300]} />
          <meshLambertMaterial color={th.ground} />
        </mesh>
      )}
      {isIslandHole && hole && <IslandDecor hole={hole} />}

      <SceneContent
        gsRef={gsRef}
        hole={hole}
        controlsRef={controlsRef}
        clubDef={clubDef}
        updateFlying={updateFlying}
        updateRolling={updateRolling}
        checkCup={checkCup}
        onPhaseChange={onPhaseChange}
        onStrokesChange={onStrokesChange}
        onShowHoleResult={onShowHoleResult}
        onWallBounce={onWallBounce}
        onPowerChange={onPowerChange}
        cancelRef={cancelRef}
        windArrowRef={windArrowRef}
        windOverlayRef={windOverlayRef}
        meterTrackRef={meterTrackRef}
        meterNeedleRef={meterNeedleRef}
        onMeterResult={onMeterResult}
        recenterRef={recenterRef}
        cosmetics={cosmetics}
      />

      <OrbitControls
        ref={controlsRef}
        enablePan={false}
        minDistance={0.4}
        maxDistance={24}
        minPolarAngle={0.08}
        maxPolarAngle={Math.PI * 0.48}
      />
    </Canvas>
  );
}
