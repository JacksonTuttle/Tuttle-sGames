import { useRef, useEffect, useCallback } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';

// ── World → Three.js coordinate helpers ──────────────────────────────────────
const S      = 0.055;         // world units → Three.js units
const PH     = 1.4;           // platform height (thick walls)
const BALL_R = 7 * S;
const CUP_R  = 11 * S;
const ROUGH  = 0.22;          // rough border around fairway on each side

const wx = (worldX) => (worldX - 160) * S;
const wz = (worldY) => (worldY - 290) * S;
const wh = (worldZ) => worldZ * S * 1.8;

const xw = (tx) => tx / S + 160;
const zw = (tz) => tz / S + 290;

const MAX_DRAG_3D  = 2.8;
const GROUND_PLANE = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(PH / 2));

// ── PLATFORM ─────────────────────────────────────────────────────────────────
function Platform({ seg }) {
  const fw = seg.w * S;
  const fd = seg.h * S;
  return (
    <group position={[wx(seg.x), 0, wz(seg.y)]}>
      {/* Terracotta body — wider so sides are visible */}
      <mesh receiveShadow castShadow>
        <boxGeometry args={[fw + ROUGH * 2, PH, fd + ROUGH * 2]} />
        <meshLambertMaterial color="#8B4513" />
      </mesh>
      {/* Dark rough border on top */}
      <mesh position={[0, PH / 2 + 0.01, 0]} receiveShadow>
        <boxGeometry args={[fw + ROUGH * 1.2, 0.06, fd + ROUGH * 1.2]} />
        <meshLambertMaterial color="#2d6e2d" />
      </mesh>
      {/* Bright fairway */}
      <mesh position={[0, PH / 2 + 0.04, 0]} receiveShadow>
        <boxGeometry args={[fw, 0.05, fd]} />
        <meshLambertMaterial color="#50c850" />
      </mesh>
    </group>
  );
}

// ── WATER ────────────────────────────────────────────────────────────────────
function WaterHazard({ water }) {
  const cx = wx(water.x + water.w / 2);
  const cz = wz(water.y + water.h / 2);
  return (
    <mesh position={[cx, PH / 2 - 0.10, cz]}>
      <boxGeometry args={[water.w * S, 0.28, water.h * S]} />
      <meshLambertMaterial color="#1a5fb4" transparent opacity={0.90} />
    </mesh>
  );
}

// ── BUNKER ───────────────────────────────────────────────────────────────────
function Bunker({ bunker }) {
  return (
    <mesh
      position={[wx(bunker.cx), PH / 2 + 0.045, wz(bunker.cy)]}
      rotation={[-Math.PI / 2, 0, 0]}
    >
      <circleGeometry args={[bunker.r * S, 24]} />
      <meshLambertMaterial color="#c8960a" />
    </mesh>
  );
}

// ── GREEN ────────────────────────────────────────────────────────────────────
function Green({ green }) {
  const cx = wx(green.cx), cz = wz(green.cy);
  const r  = green.r * S;
  const fr = (green.r + 20) * S;
  return (
    <group position={[cx, PH / 2 + 0.045, cz]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[fr, 32]} />
        <meshLambertMaterial color="#5ee05e" />
      </mesh>
      <mesh position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[r, 32]} />
        <meshLambertMaterial color="#22c55e" />
      </mesh>
    </group>
  );
}

// ── CUP ──────────────────────────────────────────────────────────────────────
function Cup({ cup }) {
  const cx = wx(cup.x), cz = wz(cup.y);
  const y  = PH / 2 + 0.055;
  return (
    <group position={[cx, y, cz]}>
      {/* Gold ring — visible target indicator */}
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[CUP_R, CUP_R * 1.55, 24]} />
        <meshBasicMaterial color="#f59e0b" side={THREE.DoubleSide} />
      </mesh>
      {/* Black hole */}
      <mesh position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[CUP_R, 20]} />
        <meshBasicMaterial color="#050505" />
      </mesh>
    </group>
  );
}

// ── FLAG ─────────────────────────────────────────────────────────────────────
function Flag({ cup }) {
  const poleH = 2.4;
  const cx = wx(cup.x), cz = wz(cup.y);
  const flagShape = new THREE.Shape();
  flagShape.moveTo(0,    0);
  flagShape.lineTo(0.66, -0.28);
  flagShape.lineTo(0,    -0.56);
  flagShape.closePath();
  return (
    <group>
      <mesh position={[cx, PH / 2 + poleH / 2, cz]} castShadow>
        <cylinderGeometry args={[0.025, 0.025, poleH, 6]} />
        <meshLambertMaterial color="#f8fafc" />
      </mesh>
      <mesh position={[cx, PH / 2 + poleH - 0.28, cz]}>
        <shapeGeometry args={[flagShape]} />
        <meshBasicMaterial color="#dc2626" side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

// ── TREE (scaled to not dominate the scene) ──────────────────────────────────
function Tree({ tree }) {
  const r  = tree.r * S;
  const cx = wx(tree.cx), cz = wz(tree.cy);
  // Keep trees visually proportional — not taller than platforms look tall
  const tH = r * 0.55;   // trunk height
  const cH = r * 1.6;    // total cone stack height
  return (
    <group position={[cx, PH / 2, cz]}>
      {/* Trunk */}
      <mesh position={[0, tH / 2, 0]} castShadow>
        <cylinderGeometry args={[r * 0.14, r * 0.18, tH, 6]} />
        <meshLambertMaterial color="#6b3e18" />
      </mesh>
      {/* Bottom cone */}
      <mesh position={[0, tH + cH * 0.26, 0]} castShadow>
        <coneGeometry args={[r * 0.80, cH * 0.48, 7]} />
        <meshLambertMaterial color="#145214" />
      </mesh>
      {/* Middle cone */}
      <mesh position={[0, tH + cH * 0.56, 0]} castShadow>
        <coneGeometry args={[r * 0.56, cH * 0.40, 7]} />
        <meshLambertMaterial color="#1c721c" />
      </mesh>
      {/* Top cone */}
      <mesh position={[0, tH + cH * 0.82, 0]} castShadow>
        <coneGeometry args={[r * 0.32, cH * 0.28, 7]} />
        <meshLambertMaterial color="#278a27" />
      </mesh>
    </group>
  );
}

// ── TEE MARKERS ──────────────────────────────────────────────────────────────
function TeeMarkers({ gsRef }) {
  const groupRef = useRef();
  useFrame(() => {
    const gs = gsRef.current;
    if (!groupRef.current) return;
    const vis = gs && gs.strokes === 0 && gs.phase !== 'scored';
    groupRef.current.visible = !!vis;
    if (vis) groupRef.current.position.set(wx(gs.hole.tee.x), PH / 2, wz(gs.hole.tee.y));
  });
  return (
    <group ref={groupRef}>
      {[-9, 9].map((dx, i) => (
        <group key={i} position={[dx * S, 0, 0]}>
          <mesh position={[0, 0.32, 0]}>
            <cylinderGeometry args={[0.02, 0.02, 0.64, 5]} />
            <meshLambertMaterial color="#ffffff" />
          </mesh>
          <mesh position={[0, 0.66, 0]}>
            <sphereGeometry args={[0.07, 8, 8]} />
            <meshLambertMaterial color="#fef08a" />
          </mesh>
        </group>
      ))}
    </group>
  );
}

// ── BALL ─────────────────────────────────────────────────────────────────────
function Ball({ gsRef, onDown }) {
  const ballRef    = useRef();
  const hitZoneRef = useRef();
  useFrame(() => {
    const gs = gsRef.current;
    if (!gs) return;
    const bx = wx(gs.ball.x), by = PH / 2 + wh(gs.ball.z) + BALL_R, bz = wz(gs.ball.y);
    if (ballRef.current)    ballRef.current.position.set(bx, by, bz);
    if (hitZoneRef.current) hitZoneRef.current.position.set(bx, by, bz);
    if (ballRef.current)    ballRef.current.visible = gs.phase !== 'scored';
  });
  return (
    <>
      <mesh ref={ballRef} castShadow>
        <sphereGeometry args={[BALL_R, 20, 20]} />
        <meshLambertMaterial color="#f8fafc" />
      </mesh>
      <mesh ref={hitZoneRef} onPointerDown={onDown}>
        <sphereGeometry args={[BALL_R * 5, 8, 8]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
    </>
  );
}

// ── FLIGHT TRAIL ─────────────────────────────────────────────────────────────
function Trail({ gsRef }) {
  const ptsRef = useRef();
  const maxPts = 24;
  useFrame(() => {
    const gs = gsRef.current;
    if (!gs || !ptsRef.current) return;
    const arr   = new Float32Array(maxPts * 3);
    const trail = gs.trail || [];
    for (let i = 0; i < maxPts; i++) {
      const pt = trail[i];
      if (pt) {
        arr[i*3]   = wx(pt.x);
        arr[i*3+1] = PH / 2 + wh(pt.z) + BALL_R * 0.3;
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
      <pointsMaterial color="white" size={0.06} transparent opacity={0.45} sizeAttenuation />
    </points>
  );
}

// ── AIM LINE ─────────────────────────────────────────────────────────────────
function AimLine({ gsRef, dragRef, powerRef }) {
  const lineRef = useRef();
  useFrame(() => {
    if (!lineRef.current) return;
    const gs = gsRef.current;
    const active = gs?.phase === 'aiming' && dragRef.current;
    lineRef.current.visible = !!active;
    if (!active) return;
    const bx = wx(gs.ball.x), by = PH / 2 + BALL_R + 0.05, bz = wz(gs.ball.y);
    const dx = bx - dragRef.current.x, dz = bz - dragRef.current.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) return;
    const pow = powerRef.current;
    const nx = dx / len, nz = dz / len;
    const arr = new Float32Array([bx, by, bz, bx + nx * pow * 3.5, by, bz + nz * pow * 3.5]);
    lineRef.current.geometry.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    lineRef.current.geometry.attributes.position.needsUpdate = true;
    const r = Math.round(Math.min(1, pow * 2) * 255);
    const g = Math.round(Math.max(0, 1 - (pow - 0.5) * 2) * 210);
    lineRef.current.material.color.setRGB(r / 255, g / 255, 0.05);
  });
  return (
    <line ref={lineRef} visible={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[new Float32Array(6), 3]} />
      </bufferGeometry>
      <lineBasicMaterial color="white" linewidth={2} />
    </line>
  );
}

// ── HOLE OBJECTS ─────────────────────────────────────────────────────────────
function HoleObjects({ hole }) {
  if (!hole) return null;
  return (
    <>
      {hole.segments.map((seg, i) => <Platform key={i} seg={seg} />)}
      {hole.water.map((w, i)       => <WaterHazard key={i} water={w} />)}
      {hole.bunkers.map((b, i)     => <Bunker key={i} bunker={b} />)}
      {hole.green && <Green green={hole.green} />}
      <Cup cup={hole.cup} />
      <Flag cup={hole.cup} />
      {hole.trees?.map((t, i)      => <Tree key={i} tree={t} />)}
    </>
  );
}

// ── SCENE CONTENT ────────────────────────────────────────────────────────────
function SceneContent({
  gsRef, hole, controlsRef, clubDef,
  updateFlying, updateRolling, checkCup,
  onPhaseChange, onStrokesChange, onShowHoleResult,
}) {
  const { camera, gl } = useThree();
  const isAimingRef = useRef(false);
  const dragRef     = useRef(null);
  const powerRef    = useRef(0);
  const raycaster   = useRef(new THREE.Raycaster());
  const vecBall     = useRef(new THREE.Vector3());

  // ── camera reset on hole change ──────────────────────────────────────────
  useEffect(() => {
    if (!hole || !controlsRef.current) return;
    const teeX = wx(hole.tee.x), teeZ = wz(hole.tee.y);
    const cupX = wx(hole.cup.x), cupZ = wz(hole.cup.y);
    controlsRef.current.target.set(cupX, 0, cupZ);
    const back = new THREE.Vector3(teeX - cupX, 0, teeZ - cupZ).normalize();
    // Low angle, moderately close — like putt.day
    camera.position.set(cupX + back.x * 10, 6.5, cupZ + back.z * 10);
    controlsRef.current.update();
  }, [hole]);

  // ── raycast to platform surface ──────────────────────────────────────────
  const getGroundPoint = useCallback((clientX, clientY) => {
    const rect = gl.domElement.getBoundingClientRect();
    const nx   =  ((clientX - rect.left) / rect.width)  * 2 - 1;
    const ny   = -((clientY - rect.top)  / rect.height) * 2 + 1;
    raycaster.current.setFromCamera({ x: nx, y: ny }, camera);
    const pt  = new THREE.Vector3();
    const hit = raycaster.current.ray.intersectPlane(GROUND_PLANE, pt);
    return hit ? pt : null;
  }, [camera, gl]);

  // ── ball pointer down → begin aiming ────────────────────────────────────
  const handleBallDown = useCallback((e) => {
    const gs = gsRef.current;
    if (!gs || gs.phase !== 'idle') return;
    e.stopPropagation();
    if (controlsRef.current) controlsRef.current.enabled = false;
    isAimingRef.current = true;
    gs.phase = 'aiming';
    onPhaseChange('aiming');
    const cx = e.clientX ?? e.nativeEvent?.clientX;
    const cy = e.clientY ?? e.nativeEvent?.clientY;
    const pt = getGroundPoint(cx, cy);
    if (pt) { dragRef.current = pt.clone(); gs.drag = { current: { x: xw(pt.x), y: zw(pt.z) } }; }
  }, [gsRef, controlsRef, onPhaseChange, getGroundPoint]);

  // ── native pointer events for drag tracking ──────────────────────────────
  useEffect(() => {
    const canvas = gl.domElement;

    const onMove = (e) => {
      if (!isAimingRef.current) return;
      const gs = gsRef.current;
      if (!gs || gs.phase !== 'aiming') return;
      const cx = e.touches ? e.touches[0].clientX : e.clientX;
      const cy = e.touches ? e.touches[0].clientY : e.clientY;
      const pt = getGroundPoint(cx, cy);
      if (!pt) return;
      dragRef.current = pt.clone();
      gs.drag = { current: { x: xw(pt.x), y: zw(pt.z) } };
      const dist = Math.hypot(wx(gs.ball.x) - pt.x, wz(gs.ball.y) - pt.z);
      powerRef.current = Math.min(dist, MAX_DRAG_3D) / MAX_DRAG_3D;
    };

    const onUp = () => {
      if (!isAimingRef.current) return;
      isAimingRef.current = false;
      if (controlsRef.current) controlsRef.current.enabled = true;
      const gs = gsRef.current;
      if (!gs || gs.phase !== 'aiming' || !dragRef.current) {
        if (gs?.phase === 'aiming') { gs.phase = 'idle'; onPhaseChange('idle'); }
        dragRef.current = null; powerRef.current = 0;
        return;
      }
      const dist = Math.hypot(wx(gs.ball.x) - dragRef.current.x, wz(gs.ball.y) - dragRef.current.z);
      if (dist < 0.12) {
        gs.phase = 'idle'; gs.drag = null;
        onPhaseChange('idle');
        dragRef.current = null; powerRef.current = 0;
        return;
      }
      // Slingshot: direction = ball pos − drag pos (in world coords)
      const dx_w = (wx(gs.ball.x) - dragRef.current.x) / S;
      const dy_w = (wz(gs.ball.y) - dragRef.current.z) / S;
      const clamped = Math.min(dist, MAX_DRAG_3D);
      const power   = (clamped / MAX_DRAG_3D) * clubDef.current.maxPower;
      const angle   = Math.atan2(dy_w, dx_w);
      const loftRad = clubDef.current.loft * Math.PI / 180;
      gs.vx      = Math.cos(angle) * power * Math.cos(loftRad);
      gs.vy      = Math.sin(angle) * power * Math.cos(loftRad);
      gs.vz      = power * Math.sin(loftRad);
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

    canvas.addEventListener('pointermove', onMove, { passive: true });
    canvas.addEventListener('pointerup',   onUp);
    canvas.addEventListener('touchmove',   onMove, { passive: true });
    canvas.addEventListener('touchend',    onUp);
    return () => {
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup',   onUp);
      canvas.removeEventListener('touchmove',   onMove);
      canvas.removeEventListener('touchend',    onUp);
    };
  }, [gl, gsRef, controlsRef, getGroundPoint, onPhaseChange, onStrokesChange, clubDef]);

  // ── game loop ────────────────────────────────────────────────────────────
  useFrame(() => {
    const gs = gsRef.current;
    if (!gs) return;

    const wasPhase = gs.phase;
    if (gs.phase === 'flying')  { updateFlying(gs);  checkCup(gs); }
    if (gs.phase === 'rolling') { updateRolling(gs); checkCup(gs); }

    if (gs.phase !== wasPhase) {
      onPhaseChange(gs.phase);
      if (gs.phase === 'scored') setTimeout(() => onShowHoleResult(), 700);
      if (gs.phase === 'water' || gs.phase === 'trees') {
        gs.strokes += 1;
        onStrokesChange(gs.strokes);
        gs.ball = { ...gs.prevBall, z: 0 };
        gs.vx = 0; gs.vy = 0; gs.vz = 0;
        gs.trail = [];
        const stuck = gs.phase;
        setTimeout(() => {
          if (gsRef.current?.phase === stuck) {
            gsRef.current.phase = 'idle';
            onPhaseChange('idle');
          }
        }, 900);
      }
    }

    // Camera: during flight, translate BOTH target AND camera together so
    // the ball stays in frame without the view flipping.
    if ((gs.phase === 'flying' || gs.phase === 'rolling') && controlsRef.current) {
      const ballX = wx(gs.ball.x), ballZ = wz(gs.ball.y);
      vecBall.current.set(ballX, 0, ballZ);
      const oldTarget = controlsRef.current.target.clone();
      controlsRef.current.target.lerp(vecBall.current, 0.07);
      const delta = controlsRef.current.target.clone().sub(oldTarget);
      camera.position.add(delta);
      controlsRef.current.update();
    }
  });

  return (
    <>
      <HoleObjects hole={hole} />
      <Ball gsRef={gsRef} onDown={handleBallDown} />
      <Trail gsRef={gsRef} />
      <TeeMarkers gsRef={gsRef} />
      <AimLine gsRef={gsRef} dragRef={dragRef} powerRef={powerRef} />
    </>
  );
}

// ── EXPORTED SCENE ───────────────────────────────────────────────────────────
export default function DailyGolfScene({
  gsRef, hole, clubDef,
  updateFlying, updateRolling, checkCup,
  onPhaseChange, onStrokesChange, onShowHoleResult,
}) {
  const controlsRef = useRef();

  return (
    <Canvas
      shadows
      gl={{ antialias: true }}
      style={{ width: '100%', height: '100%', display: 'block' }}
    >
      <color attach="background" args={['#07061a']} />

      {/* Lighting */}
      <ambientLight intensity={0.65} />
      <directionalLight
        position={[10, 18, 6]}
        intensity={1.4}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-near={0.5}
        shadow-camera-far={80}
        shadow-camera-left={-30}
        shadow-camera-right={30}
        shadow-camera-top={30}
        shadow-camera-bottom={-30}
      />
      <hemisphereLight skyColor="#2a1060" groundColor="#060412" intensity={0.4} />

      {/* Dark ocean/ground below all platforms */}
      <mesh position={[0, -PH / 2 - 0.4, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[300, 300]} />
        <meshLambertMaterial color="#0a0820" />
      </mesh>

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
      />

      <OrbitControls
        ref={controlsRef}
        enablePan={false}
        minDistance={3}
        maxDistance={22}
        minPolarAngle={0.1}
        maxPolarAngle={Math.PI * 0.48}
      />
    </Canvas>
  );
}
