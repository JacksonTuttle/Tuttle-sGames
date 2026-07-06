import { useRef, useEffect, useCallback, useMemo } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, Stars } from '@react-three/drei';
import * as THREE from 'three';

// ── World → Three.js coordinate helpers ──────────────────────────────────────
const S        = 0.055;
const PH       = 1.8;                // platform height
const ROUGH    = 0.55;               // orange border width beyond fairway
const BALL_R   = 5 * S;
const CUP_R    = 11 * S;
const NUM_ARC = 60; // vertices in trajectory line
// Fairway sits on top of the body; FAIRWAY_Y is where the fairway surface is
// relative to the platform group center (elevY).
const FAIRWAY_Y = PH / 2 + 0.03;    // = 0.93  (just above body top)

const wx = (worldX) => (worldX - 160) * S;
const wz = (worldY) => (worldY - 290) * S;
const wh = (worldZ) => worldZ * S * 1.8;
const xw = (tx)    => tx / S + 160;
const zw = (tz)    => tz / S + 290;

const MAX_DRAG_3D = 5.0;
const BALL_W      = 9;               // world-unit tolerance when finding a segment
const WALL_ABOVE  = 0.55;            // wall height above fairway surface
const WALL_T      = 0.30;            // visual wall thickness (lip at outer edge of rough)

// Returns the Three.js Y elevation of whichever segment contains world point (x,y)
function segElevAt(x, y, segments) {
  const seg = segments?.find(s =>
    x >= s.x - s.w / 2 - BALL_W && x <= s.x + s.w / 2 + BALL_W &&
    y >= s.y - s.h / 2 - BALL_W && y <= s.y + s.h / 2 + BALL_W,
  );
  return (seg?.elev || 0) * S;
}

// ── PLATFORM ─────────────────────────────────────────────────────────────────
// Renders walls only on the EXPOSED portions of each side — portions covered by
// an adjacent segment's fairway are suppressed to eliminate phantom wall strips.
const ROUGH_W = ROUGH / S; // rough width in world units = 10

function Platform({ seg, allSegs }) {
  const fw    = seg.w * S;
  const fd    = seg.h * S;
  const elevY = (seg.elev || 0) * S;
  const wallH = WALL_ABOVE;
  const wy    = FAIRWAY_Y + wallH / 2;

  const xMin = seg.x - seg.w / 2;
  const xMax = seg.x + seg.w / 2;
  const yMin = seg.y - seg.h / 2;
  const yMax = seg.y + seg.h / 2;

  const others = allSegs ? allSegs.filter(s => s !== seg) : [];

  // Returns y-ranges covered by other segs whose fairway overlaps the wall strip
  function coveredY(wallXMin, wallXMax) {
    const covered = [];
    for (const s of others) {
      const sxMin = s.x - s.w / 2, sxMax = s.x + s.w / 2;
      if (sxMax <= wallXMin || sxMin >= wallXMax) continue;
      const lo = Math.max(s.y - s.h / 2, yMin);
      const hi = Math.min(s.y + s.h / 2, yMax);
      if (lo < hi) covered.push([lo, hi]);
    }
    return covered;
  }

  // Returns x-ranges covered by other segs whose fairway overlaps the wall strip
  function coveredX(wallYMin, wallYMax) {
    const covered = [];
    for (const s of others) {
      const syMin = s.y - s.h / 2, syMax = s.y + s.h / 2;
      if (syMax <= wallYMin || syMin >= wallYMax) continue;
      const lo = Math.max(s.x - s.w / 2, xMin);
      const hi = Math.min(s.x + s.w / 2, xMax);
      if (lo < hi) covered.push([lo, hi]);
    }
    return covered;
  }

  function subtract(fullMin, fullMax, covers) {
    let exposed = [[fullMin, fullMax]];
    for (const [cLo, cHi] of covers) {
      exposed = exposed.flatMap(([a, b]) => {
        if (cHi <= a || cLo >= b) return [[a, b]];
        const res = [];
        if (cLo > a) res.push([a, cLo]);
        if (cHi < b) res.push([cHi, b]);
        return res;
      });
    }
    return exposed.filter(([a, b]) => b - a > 1);
  }

  const leftExp  = subtract(yMin, yMax, coveredY(xMin - ROUGH_W, xMin));
  const rightExp = subtract(yMin, yMax, coveredY(xMax, xMax + ROUGH_W));
  const topExp   = subtract(xMin, xMax, coveredX(yMin - ROUGH_W, yMin));
  const botExp   = subtract(xMin, xMax, coveredX(yMax, yMax + ROUGH_W));

  // Seamless corners: wherever a wall run reaches a platform corner, the side
  // (left/right) walls extend through the full rough margin to own the corner,
  // and the top/bottom walls extend up to the side walls' inner face so the
  // frame meets in clean butt joints — no gaps, no overlapping geometry.
  const EXT_SIDE = ROUGH_W;               // through the corner (game units)
  const EXT_CAP  = (ROUGH - WALL_T) / S;  // up to the side wall's inner face

  const extendY = ([a, b]) => [a === yMin ? a - EXT_SIDE : a, b === yMax ? b + EXT_SIDE : b];
  const extendX = ([a, b]) => [a === xMin ? a - EXT_CAP  : a, b === xMax ? b + EXT_CAP  : b];

  const wallMat = <meshLambertMaterial color="#b5713d" />;
  const lx = -(fw / 2 + ROUGH - WALL_T / 2);
  const rx =   fw / 2 + ROUGH - WALL_T / 2;
  const tz = -(fd / 2 + ROUGH - WALL_T / 2);
  const bz =   fd / 2 + ROUGH - WALL_T / 2;

  return (
    <group position={[wx(seg.x), elevY, wz(seg.y)]}>
      <mesh receiveShadow castShadow>
        <boxGeometry args={[fw + ROUGH * 2, PH, fd + ROUGH * 2]} />
        <meshLambertMaterial color="#0d3d1c" />
      </mesh>
      {/* Rough — fills the strip between fairway edge and wall inner edge, same height as fairway */}
      <mesh position={[0, FAIRWAY_Y, 0]}>
        <boxGeometry args={[fw + (ROUGH - WALL_T) * 2, 0.03, fd + (ROUGH - WALL_T) * 2]} />
        <meshBasicMaterial color="#2d6b3a" />
      </mesh>
      {/* Fairway — 0.001 above rough to prevent Z-fighting, no visible step */}
      <mesh position={[0, FAIRWAY_Y + 0.001, 0]}>
        <boxGeometry args={[fw, 0.03, fd]} />
        <meshBasicMaterial color="#52d46e" />
      </mesh>
      {leftExp.map(extendY).map(([a, b], i) => (
        <mesh key={`l${i}`} position={[lx, wy, ((a + b) / 2 - seg.y) * S]} castShadow>
          <boxGeometry args={[WALL_T, wallH, (b - a) * S]} />
          {wallMat}
        </mesh>
      ))}
      {rightExp.map(extendY).map(([a, b], i) => (
        <mesh key={`r${i}`} position={[rx, wy, ((a + b) / 2 - seg.y) * S]} castShadow>
          <boxGeometry args={[WALL_T, wallH, (b - a) * S]} />
          {wallMat}
        </mesh>
      ))}
      {topExp.map(extendX).map(([a, b], i) => (
        <mesh key={`t${i}`} position={[((a + b) / 2 - seg.x) * S, wy, tz]} castShadow>
          <boxGeometry args={[(b - a) * S, wallH, WALL_T]} />
          {wallMat}
        </mesh>
      ))}
      {botExp.map(extendX).map(([a, b], i) => (
        <mesh key={`b${i}`} position={[((a + b) / 2 - seg.x) * S, wy, bz]} castShadow>
          <boxGeometry args={[(b - a) * S, wallH, WALL_T]} />
          {wallMat}
        </mesh>
      ))}
    </group>
  );
}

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

// ── ISLAND DECOR ──────────────────────────────────────────────────────────────
// Small palms and rocks on the rough ring of larger islands — purely cosmetic
// (kept tiny so they read as scenery, unlike the big OB tree hazards).
function PalmTree({ pos }) {
  return (
    <group position={pos}>
      <mesh position={[0.03, 0.26, 0]} rotation={[0, 0, -0.14]} castShadow>
        <cylinderGeometry args={[0.03, 0.045, 0.52, 5]} />
        <meshLambertMaterial color="#7c4a24" />
      </mesh>
      <mesh position={[0.08, 0.56, 0]} castShadow>
        <coneGeometry args={[0.24, 0.16, 6]} />
        <meshLambertMaterial color="#2c8f3f" />
      </mesh>
      <mesh position={[0.08, 0.65, 0]}>
        <coneGeometry args={[0.15, 0.13, 6]} />
        <meshLambertMaterial color="#39a84e" />
      </mesh>
    </group>
  );
}
function Rock({ pos }) {
  return (
    <mesh position={pos} scale={[1, 0.65, 1]} castShadow>
      <icosahedronGeometry args={[0.11, 0]} />
      <meshLambertMaterial color="#6b7280" flatShading />
    </mesh>
  );
}
function IslandDecor({ hole }) {
  const decs = useMemo(() => {
    const out = [];
    hole.segments.forEach((s, i) => {
      if (s.w * s.h < 3800) return;                       // only roomy islands
      const cupOn = hole.cup.x >= s.x - s.w / 2 && hole.cup.x <= s.x + s.w / 2 &&
                    hole.cup.y >= s.y - s.h / 2 && hole.cup.y <= s.y + s.h / 2;
      if (cupOn) return;                                  // keep the green clean
      const h4 = Math.abs(Math.round(s.x * 31 + s.y * 17 + i * 7)) % 4;
      const [sx, sy] = [[1, 1], [1, -1], [-1, 1], [-1, -1]][h4];
      const gx = s.x + sx * (s.w / 2 + 4);                // on the rough ring
      const gy = s.y + sy * (s.h / 2 + 4);
      const type = Math.abs(Math.round(s.x + s.y + i)) % 3;
      out.push({
        pos: [wx(gx), (s.elev || 0) * S + FAIRWAY_Y, wz(gy)],
        palm: type !== 2,
        key: `${i}-${gx}-${gy}`,
      });
    });
    return out;
  }, [hole]);

  return decs.map(d => d.palm
    ? <PalmTree key={d.key} pos={d.pos} />
    : <Rock key={d.key} pos={d.pos} />);
}

// ── SPECIAL PADS (teleporters / boosts / bounce pads) ─────────────────────────
function SpinRing({ px, py, elevY, color, r = 0.7, speed = 1.6 }) {
  const ref = useRef();
  useFrame(({ clock }) => { if (ref.current) ref.current.rotation.z = clock.elapsedTime * speed; });
  return (
    <group position={[wx(px), elevY + FAIRWAY_Y + 0.035, wz(py)]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[r * 0.72, r, 26]} />
        <meshBasicMaterial color={color} transparent opacity={0.9} side={THREE.DoubleSide} />
      </mesh>
      <mesh ref={ref} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 0]}>
        <ringGeometry args={[r * 0.3, r * 0.52, 4]} />
        <meshBasicMaterial color={color} transparent opacity={0.5} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

function BoostPad({ boost, elevY }) {
  const r = (boost.r ?? 15) * S;
  const ang = -Math.atan2(boost.dy || 0, boost.dx || 1);
  return (
    <group position={[wx(boost.x), elevY + FAIRWAY_Y + 0.035, wz(boost.y)]} rotation={[0, ang, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[r, 24]} />
        <meshBasicMaterial color="#365314" transparent opacity={0.85} />
      </mesh>
      {[-0.16, 0.02, 0.2].map((off, i) => (
        <mesh key={i} position={[off, 0.02, 0]} rotation={[0, 0, -Math.PI / 2]}>
          <coneGeometry args={[0.16, 0.22, 3]} />
          <meshBasicMaterial color="#a3e635" />
        </mesh>
      ))}
    </group>
  );
}

function BouncePad({ pad, elevY }) {
  const ref = useRef();
  const r = (pad.r ?? 14) * S;
  useFrame(({ clock }) => {
    if (ref.current) ref.current.scale.setScalar(1 + Math.sin(clock.elapsedTime * 3.2) * 0.12);
  });
  return (
    <group position={[wx(pad.x), elevY + FAIRWAY_Y + 0.02, wz(pad.y)]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[r, 24]} />
        <meshBasicMaterial color="#7c2d12" transparent opacity={0.9} />
      </mesh>
      <mesh ref={ref} position={[0, 0.05, 0]} scale={[1, 0.5, 1]}>
        <sphereGeometry args={[r * 0.62, 18, 12]} />
        <meshLambertMaterial color="#fb923c" />
      </mesh>
    </group>
  );
}

function SpecialPads({ hole, getElevY }) {
  return (
    <>
      {(hole.teleporters || []).map((t, i) => (
        <group key={`tp${i}`}>
          <SpinRing px={t.from.x} py={t.from.y} elevY={getElevY(t.from.x, t.from.y)} color="#c084fc" r={(t.from.r ?? 14) * S * 1.15} speed={2.2} />
          <SpinRing px={t.to.x} py={t.to.y} elevY={getElevY(t.to.x, t.to.y)} color="#22d3ee" r={0.55} speed={-1.6} />
        </group>
      ))}
      {(hole.boosts || []).map((b, i) => (
        <BoostPad key={`bp${i}`} boost={b} elevY={getElevY(b.x, b.y)} />
      ))}
      {(hole.bouncers || []).map((p, i) => (
        <BouncePad key={`bn${i}`} pad={p} elevY={getElevY(p.x, p.y)} />
      ))}
    </>
  );
}

// ── BUNKER ────────────────────────────────────────────────────────────────────
function Bunker({ bunker, elevY = 0 }) {
  return (
    <mesh
      position={[wx(bunker.cx), elevY + FAIRWAY_Y + 0.02, wz(bunker.cy)]}
      rotation={[-Math.PI / 2, 0, 0]}
    >
      <circleGeometry args={[bunker.r * S, 24]} />
      <meshLambertMaterial color="#c8960a" />
    </mesh>
  );
}

// ── CUP ───────────────────────────────────────────────────────────────────────
function Cup({ cup, elevY = 0, greenR = CUP_R * 5 }) {
  const cx = wx(cup.x), cz = wz(cup.y);
  const y  = elevY + FAIRWAY_Y + 0.06;
  return (
    <group position={[cx, y, cz]}>
      {/* Putting green — unlit so the light color isn't blown out */}
      <mesh position={[0, -0.04, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[greenR, 40]} />
        <meshBasicMaterial color="#a8f0c0" />
      </mesh>

      <mesh position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[CUP_R, 20]} />
        <meshBasicMaterial color="#050505" />
      </mesh>
    </group>
  );
}

// ── FLAG ──────────────────────────────────────────────────────────────────────
// Waves harder in stronger wind, points downwind, and a soft beacon rises from
// the cup so distant pins are easy to spot.
function Flag({ cup, elevY = 0, wind }) {
  const poleH  = 2.4;
  const cx = wx(cup.x), cz = wz(cup.y);
  const baseY  = elevY + FAIRWAY_Y;
  const flagRef = useRef();
  const beamRef = useRef();
  const windMag = Math.hypot(wind?.dx ?? 0, wind?.dy ?? 0);
  const windAng = (wind?.dx || wind?.dy) ? Math.atan2(-(wind.dy ?? 0), wind.dx) : 0;

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (flagRef.current) {
      const amp  = Math.min(0.55, 0.05 + windMag * 8);   // wave amplitude ∝ wind
      const freq = 1.6 + windMag * 55;                   // flutter speed ∝ wind
      flagRef.current.rotation.y = windAng + Math.sin(t * freq) * amp;
      flagRef.current.scale.x    = 1 + Math.sin(t * freq * 1.7) * amp * 0.18;
    }
    if (beamRef.current) {
      beamRef.current.material.opacity = 0.10 + (Math.sin(t * 2.2) + 1) * 0.05;
    }
  });

  const flagShape = new THREE.Shape();
  flagShape.moveTo(0,    0);
  flagShape.lineTo(0.66, -0.28);
  flagShape.lineTo(0,    -0.56);
  flagShape.closePath();
  return (
    <group>
      <mesh position={[cx, baseY + poleH / 2, cz]} castShadow>
        <cylinderGeometry args={[0.025, 0.025, poleH, 6]} />
        <meshLambertMaterial color="#f8fafc" />
      </mesh>
      <group ref={flagRef} position={[cx, baseY + poleH - 0.28, cz]}>
        <mesh>
          <shapeGeometry args={[flagShape]} />
          <meshBasicMaterial color="#dc2626" side={THREE.DoubleSide} />
        </mesh>
      </group>
      {/* Cup beacon — gentle pulsing light column visible from across the map */}
      <mesh ref={beamRef} position={[cx, baseY + 1.5, cz]}>
        <cylinderGeometry args={[0.07, 0.15, 3.0, 10, 1, true]} />
        <meshBasicMaterial
          color="#7dffb0" transparent opacity={0.14} depthWrite={false}
          side={THREE.DoubleSide} blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
}

// ── TREE ──────────────────────────────────────────────────────────────────────
function Tree({ tree, elevY = 0 }) {
  const r  = tree.r * S;
  const cx = wx(tree.cx), cz = wz(tree.cy);
  const tH = r * 0.55;
  const cH = r * 1.6;
  return (
    <group position={[cx, elevY + FAIRWAY_Y, cz]}>
      <mesh position={[0, tH / 2, 0]} castShadow>
        <cylinderGeometry args={[r * 0.14, r * 0.18, tH, 6]} />
        <meshLambertMaterial color="#5c2f0a" />
      </mesh>
      <mesh position={[0, tH + cH * 0.26, 0]} castShadow>
        <coneGeometry args={[r * 0.80, cH * 0.48, 7]} />
        <meshLambertMaterial color="#145214" />
      </mesh>
      <mesh position={[0, tH + cH * 0.56, 0]} castShadow>
        <coneGeometry args={[r * 0.56, cH * 0.40, 7]} />
        <meshLambertMaterial color="#1c721c" />
      </mesh>
      <mesh position={[0, tH + cH * 0.82, 0]} castShadow>
        <coneGeometry args={[r * 0.32, cH * 0.28, 7]} />
        <meshLambertMaterial color="#278a27" />
      </mesh>
    </group>
  );
}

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
function Ball({ gsRef, fallingRef }) {
  const ballRef = useRef();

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
    }
  });

  return (
    <mesh ref={ballRef} castShadow>
      <sphereGeometry args={[BALL_R, 20, 20]} />
      <meshLambertMaterial color="#f8fafc" />
    </mesh>
  );
}

// ── TRAIL ─────────────────────────────────────────────────────────────────────
function Trail({ gsRef }) {
  const ptsRef = useRef();
  const maxPts = 24;
  useFrame(() => {
    const gs = gsRef.current;
    if (!gs || !ptsRef.current) return;
    const arr   = new Float32Array(maxPts * 3);
    const trail = gs.trail || [];
    const segElevY = gs._segElevY || 0;
    for (let i = 0; i < maxPts; i++) {
      const pt = trail[i];
      if (pt) {
        arr[i*3]   = wx(pt.x);
        arr[i*3+1] = segElevY + FAIRWAY_Y + wh(pt.z) + BALL_R * 0.3;
        arr[i*3+2] = wz(pt.y);
      }
    }
    ptsRef.current.geometry.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    ptsRef.current.geometry.attributes.position.needsUpdate = true;
  });
  return (
    <points ref={ptsRef}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[new Float32Array(maxPts * 3), 3]} />
      </bufferGeometry>
      <pointsMaterial color="white" size={0.06} transparent opacity={0.40} sizeAttenuation />
    </points>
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

// ── GRASS FIELD ───────────────────────────────────────────────────────────────
const GRASS_VERT = /* glsl */`
#ifdef USE_INSTANCING
  attribute mat4 instanceMatrix;
#endif
uniform float uTime;
uniform vec2  uWind;
attribute float aPhase;
varying float vH;
void main() {
  vec3 pos = position;
  vH = clamp(pos.y * 3.58, 0.0, 1.0);
  float sway = sin(uTime * 2.8 + aPhase) * vH * vH;
  pos.x += uWind.x * sway;
  pos.z += uWind.y * sway;
  #ifdef USE_INSTANCING
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(pos, 1.0);
  #else
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  #endif
}
`;

const GRASS_FRAG = /* glsl */`
varying float vH;
void main() {
  vec3 col = mix(vec3(0.04, 0.17, 0.03), vec3(0.13, 0.38, 0.07), vH);
  gl_FragColor = vec4(col, 1.0);
}
`;

const GRASS_COUNT    = 680;
const GRASS_GROUND_Y = -PH / 2 - 0.35;

function GrassField({ gsRef }) {
  const meshRef = useRef();
  const matRef  = useRef();

  const [bladeGeom, bladeMat] = useMemo(() => {
    const g = new THREE.PlaneGeometry(0.07, 0.28, 1, 3);
    g.translate(0, 0.14, 0); // pivot at root so bottom edge sits on ground

    const phases = new Float32Array(GRASS_COUNT);
    for (let i = 0; i < GRASS_COUNT; i++) phases[i] = Math.random() * Math.PI * 2;
    g.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));

    const m = new THREE.ShaderMaterial({
      vertexShader:   GRASS_VERT,
      fragmentShader: GRASS_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uWind: { value: new THREE.Vector2(0.05, 0.02) },
      },
      side: THREE.DoubleSide,
    });
    return [g, m];
  }, []);

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    let placed = 0, tries = 0;
    while (placed < GRASS_COUNT && tries < GRASS_COUNT * 12) {
      tries++;
      const x = (Math.random() - 0.5) * 44;
      const z = (Math.random() - 0.5) * 44;
      if (Math.abs(x) < 7 && Math.abs(z) < 7) continue;
      dummy.position.set(x, GRASS_GROUND_Y, z);
      dummy.rotation.y = Math.random() * Math.PI;
      dummy.scale.setScalar(0.8 + Math.random() * 1.5);   // long grass
      dummy.updateMatrix();
      mesh.setMatrixAt(placed++, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }, []);

  useFrame(({ clock }) => {
    if (!matRef.current) return;
    matRef.current.uniforms.uTime.value = clock.elapsedTime;
    const wind = gsRef?.current?.hole?.wind;
    matRef.current.uniforms.uWind.value.set(
      (wind?.dx ?? 0.012) * 5.5,
      (wind?.dy ?? 0.006) * 5.5,
    );
  });

  return (
    <instancedMesh ref={meshRef} args={[bladeGeom, bladeMat, GRASS_COUNT]} frustumCulled={false}>
      <primitive object={bladeMat} ref={matRef} attach="material" />
    </instancedMesh>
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
}) {
  const { camera, gl } = useThree();
  const isAimingRef    = useRef(false);
  const dragRef        = useRef(null);
  const powerRef       = useRef(0);
  const pendingAimRef  = useRef(null);
  const fallingRef     = useRef(null);
  const raycaster      = useRef(new THREE.Raycaster());
  const activePointers = useRef(new Set());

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
      const dx_w    = (wx(gs.ball.x) - dragRef.current.x) / S;
      const dy_w    = (wz(gs.ball.y) - dragRef.current.z) / S;
      const clamped = Math.min(dist, MAX_DRAG_3D);
      const power   = (clamped / MAX_DRAG_3D) * clubDef.current.maxPower;
      const angle   = Math.atan2(dy_w, dx_w);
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
      dragRef.current  = null;
      powerRef.current = 0;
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
  }, [gl, gsRef, controlsRef, getGroundPoint, onPhaseChange, onStrokesChange, clubDef, startAiming, onPowerChange, camera]);

  // ── game loop ────────────────────────────────────────────────────────────
  useFrame(() => {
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
        // Scale particle intensity with wind speed: W2 (speed≈0.02) → subtle,
        // W6+ (speed≈0.06+) → prominent. t goes 0→1 across that range.
        const speed = Math.sqrt(wind.dx ** 2 + wind.dy ** 2);
        const t = Math.max(0, Math.min((speed - 0.01) / 0.06, 1));
        const peakOp = 0.15 + t * 0.52;
        windOverlayRef.current.style.setProperty('--wind-peak-op', peakOp.toFixed(2));
        windOverlayRef.current.style.setProperty('--wind-fade-op', (peakOp * 0.55).toFixed(2));
        windOverlayRef.current.style.setProperty('--wind-dur',   `${(3.5 - t * 1.7).toFixed(2)}s`);
        windOverlayRef.current.style.setProperty('--wind-width', `${Math.round(26 + t * 56)}px`);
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
      <Ball gsRef={gsRef} fallingRef={fallingRef} />
      <Trail gsRef={gsRef} />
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
}) {
  const controlsRef = useRef();

  // Island holes (water covers the whole logical canvas) float on an endless
  // ocean instead of a black void; land holes keep the dark night ground.
  const isIslandHole = !!hole?.water?.some(w => w.x <= 0 && w.y <= 0 && w.w >= 320 && w.h >= 580);
  const skyColor = isIslandHole ? '#0c2440' : '#0d1a2e';

  return (
    <Canvas
      shadows
      gl={{ antialias: true }}
      camera={{ fov: 65 }}
      style={{ width: '100%', height: '100%', display: 'block' }}
    >
      <color attach="background" args={[skyColor]} />
      <fog attach="fog" args={[skyColor, 18, 70]} />

      <Stars radius={90} depth={35} count={1800} factor={3.2} saturation={0} fade speed={0.6} />

      <ambientLight intensity={0.72} />
      <directionalLight
        position={[10, 18, 6]}
        intensity={1.45}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-near={0.5}
        shadow-camera-far={80}
        shadow-camera-left={-30}
        shadow-camera-right={30}
        shadow-camera-top={30}
        shadow-camera-bottom={-30}
      />
      <hemisphereLight skyColor="#1a3a6e" groundColor="#050e1a" intensity={0.55} />

      {/* Ground plane — endless shimmering ocean on island holes, dark grassy
          night ground on land holes */}
      <WaterAnimator wind={hole?.wind} />
      {isIslandHole ? (
        <mesh position={[0, -PH / 2 - 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[300, 300]} />
          <meshLambertMaterial map={getOceanTex()} color="#2f6fc4" />
        </mesh>
      ) : (
        <mesh position={[0, -PH / 2 - 0.35, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[300, 300]} />
          <meshLambertMaterial color="#0a1a10" />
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
