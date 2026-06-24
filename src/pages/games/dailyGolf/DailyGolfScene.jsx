import { useRef, useEffect, useCallback } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';

// ── World → Three.js coordinate helpers ──────────────────────────────────────
const S       = 0.05;            // world units → Three.js units
const PH      = 0.9;             // platform height (Three.js units)
const BALL_R  = 7  * S;          // ball radius in Three.js units
const CUP_R   = 11 * S;
const BORDER  = 0.14;            // rough border around fairway (Three.js units)

// World X/Y → Three.js X/Z (Y increases "near", Z positive = near camera)
const wx = (worldX) => (worldX - 160) * S;
const wz = (worldY) => (worldY - 290) * S;
const wh = (worldZ) => worldZ * S * 1.8;  // height

// Three.js → world (for aiming inverse)
const xw = (tx) => tx / S + 160;
const zw = (tz) => tz / S + 290;

const MAX_DRAG_3D = 2.8;  // max drag distance for full power (Three.js units)
const GROUND_PLANE = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(PH / 2));

// ── PLATFORM ─────────────────────────────────────────────────────────────────
function Platform({ seg }) {
  const w = seg.w * S + BORDER * 2;
  const d = seg.h * S + BORDER * 2;
  return (
    <group position={[wx(seg.x), 0, wz(seg.y)]}>
      {/* Terracotta body */}
      <mesh receiveShadow castShadow>
        <boxGeometry args={[w, PH, d]} />
        <meshLambertMaterial color="#7B3811" />
      </mesh>
      {/* Green fairway surface */}
      <mesh position={[0, PH / 2 + 0.012, 0]} receiveShadow>
        <boxGeometry args={[seg.w * S, 0.04, seg.h * S]} />
        <meshLambertMaterial color="#4ab84a" />
      </mesh>
    </group>
  );
}

// ── WATER ────────────────────────────────────────────────────────────────────
function WaterHazard({ water }) {
  const cx = wx(water.x + water.w / 2);
  const cz = wz(water.y + water.h / 2);
  return (
    <mesh position={[cx, PH / 2 - 0.08, cz]} receiveShadow>
      <boxGeometry args={[water.w * S, 0.22, water.h * S]} />
      <meshLambertMaterial color="#1d4ed8" transparent opacity={0.88} />
    </mesh>
  );
}

// ── BUNKER ───────────────────────────────────────────────────────────────────
function Bunker({ bunker }) {
  return (
    <mesh
      position={[wx(bunker.cx), PH / 2 + 0.012, wz(bunker.cy)]}
      rotation={[-Math.PI / 2, 0, 0]}
      receiveShadow
    >
      <circleGeometry args={[bunker.r * S, 24]} />
      <meshLambertMaterial color="#c9900a" />
    </mesh>
  );
}

// ── GREEN ────────────────────────────────────────────────────────────────────
function Green({ green }) {
  const cx = wx(green.cx), cz = wz(green.cy);
  const r  = green.r * S;
  const fr = (green.r + 18) * S;
  return (
    <group position={[cx, PH / 2 + 0.015, cz]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[fr, 32]} />
        <meshLambertMaterial color="#6be06b" />
      </mesh>
      <mesh position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[r, 32]} />
        <meshLambertMaterial color="#22c55e" />
      </mesh>
    </group>
  );
}

// ── CUP ──────────────────────────────────────────────────────────────────────
function Cup({ cup }) {
  return (
    <mesh
      position={[wx(cup.x), PH / 2 + 0.025, wz(cup.y)]}
      rotation={[-Math.PI / 2, 0, 0]}
    >
      <circleGeometry args={[CUP_R, 16]} />
      <meshBasicMaterial color="#050505" />
    </mesh>
  );
}

// ── FLAG ─────────────────────────────────────────────────────────────────────
function Flag({ cup }) {
  const poleH = 2.0;
  const cx = wx(cup.x), cz = wz(cup.y);
  const flagShape = new THREE.Shape();
  flagShape.moveTo(0,    0);
  flagShape.lineTo(0.58, -0.24);
  flagShape.lineTo(0,    -0.48);
  flagShape.closePath();
  return (
    <group>
      <mesh position={[cx, PH / 2 + poleH / 2, cz]} castShadow>
        <cylinderGeometry args={[0.022, 0.022, poleH, 6]} />
        <meshLambertMaterial color="#f1f5f9" />
      </mesh>
      <mesh position={[cx, PH / 2 + poleH - 0.24, cz]}>
        <shapeGeometry args={[flagShape]} />
        <meshBasicMaterial color="#dc2626" side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

// ── TREE ─────────────────────────────────────────────────────────────────────
function Tree({ tree }) {
  const r  = tree.r * S;
  const cx = wx(tree.cx), cz = wz(tree.cy);
  const tH = r * 1.5;
  const cH = r * 4.0;
  return (
    <group position={[cx, PH / 2, cz]}>
      <mesh position={[0, tH / 2, 0]} castShadow>
        <cylinderGeometry args={[r * 0.16, r * 0.22, tH, 6]} />
        <meshLambertMaterial color="#6b3e18" />
      </mesh>
      <mesh position={[0, tH + cH * 0.28, 0]} castShadow>
        <coneGeometry args={[r * 0.88, cH * 0.52, 7]} />
        <meshLambertMaterial color="#145214" />
      </mesh>
      <mesh position={[0, tH + cH * 0.58, 0]} castShadow>
        <coneGeometry args={[r * 0.62, cH * 0.44, 7]} />
        <meshLambertMaterial color="#1c721c" />
      </mesh>
      <mesh position={[0, tH + cH * 0.84, 0]} castShadow>
        <coneGeometry args={[r * 0.36, cH * 0.30, 7]} />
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
    if (vis) {
      groupRef.current.position.set(wx(gs.hole.tee.x), PH / 2 + 0.05, wz(gs.hole.tee.y));
    }
  });
  return (
    <group ref={groupRef}>
      {[-9, 9].map((dx, i) => (
        <group key={i} position={[dx * S, 0, 0]}>
          <mesh position={[0, 0.3, 0]}>
            <cylinderGeometry args={[0.018, 0.018, 0.6, 5]} />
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

// ── BALL ─────────────────────────────────────────────────────────────────────
function Ball({ gsRef, onDown }) {
  const ballRef    = useRef();
  const hitZoneRef = useRef();

  useFrame(() => {
    const gs = gsRef.current;
    if (!gs) return;
    const bx = wx(gs.ball.x);
    const by = PH / 2 + wh(gs.ball.z) + BALL_R;
    const bz = wz(gs.ball.y);
    if (ballRef.current)    ballRef.current.position.set(bx, by, bz);
    if (hitZoneRef.current) hitZoneRef.current.position.set(bx, by, bz);
    if (ballRef.current) ballRef.current.visible = gs.phase !== 'scored';
  });

  return (
    <>
      {/* Visible ball */}
      <mesh ref={ballRef} castShadow>
        <sphereGeometry args={[BALL_R, 20, 20]} />
        <meshLambertMaterial color="#f8fafc" />
      </mesh>
      {/* Larger invisible hit zone for easier touch */}
      <mesh ref={hitZoneRef} onPointerDown={onDown}>
        <sphereGeometry args={[BALL_R * 4.5, 8, 8]} />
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
    const arr = new Float32Array(maxPts * 3);
    const trail = gs.trail || [];
    for (let i = 0; i < maxPts; i++) {
      const pt = trail[i];
      if (pt) {
        arr[i * 3]     = wx(pt.x);
        arr[i * 3 + 1] = PH / 2 + wh(pt.z) + BALL_R * 0.3;
        arr[i * 3 + 2] = wz(pt.y);
      } else {
        arr[i * 3] = arr[i * 3 + 1] = arr[i * 3 + 2] = 0;
      }
    }
    ptsRef.current.geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(arr, 3)
    );
    ptsRef.current.geometry.attributes.position.needsUpdate = true;
  });

  return (
    <points ref={ptsRef}>
      <bufferGeometry>
        <bufferAttribute
          attach="attributes-position"
          args={[new Float32Array(maxPts * 3), 3]}
        />
      </bufferGeometry>
      <pointsMaterial color="white" size={0.055} transparent opacity={0.45} sizeAttenuation />
    </points>
  );
}

// ── AIM LINE ─────────────────────────────────────────────────────────────────
function AimLine({ gsRef, dragRef, powerRef }) {
  const lineRef = useRef();

  useFrame(() => {
    const gs = gsRef.current;
    if (!lineRef.current) return;
    const active = gs?.phase === 'aiming' && dragRef.current;
    lineRef.current.visible = !!active;
    if (!active) return;

    const bx = wx(gs.ball.x), by = PH / 2 + BALL_R + 0.05, bz = wz(gs.ball.y);
    const dx = bx - dragRef.current.x;
    const dz = bz - dragRef.current.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) return;

    const pow = powerRef.current;
    const nx = dx / len, nz = dz / len;
    const endX = bx + nx * pow * 3.5;
    const endZ = bz + nz * pow * 3.5;

    const arr = new Float32Array([bx, by, bz, endX, by, endZ]);
    lineRef.current.geometry.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    lineRef.current.geometry.attributes.position.needsUpdate = true;

    const r = Math.round(Math.min(1, pow * 2) * 255);
    const g = Math.round(Math.max(0, 1 - (pow - 0.5) * 2) * 220);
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

// ── SCENE CONTENT (game loop + input) ────────────────────────────────────────
function SceneContent({
  gsRef, hole, controlsRef, clubDef,
  updateFlying, updateRolling, checkCup,
  onPhaseChange, onStrokesChange, onShowHoleResult,
}) {
  const { camera, gl } = useThree();
  const isAimingRef = useRef(false);
  const dragRef     = useRef(null);   // THREE.Vector3 on ground plane
  const powerRef    = useRef(0);
  const raycaster   = useRef(new THREE.Raycaster());
  const vecTarget   = useRef(new THREE.Vector3());

  // ── camera reset on hole change ──
  useEffect(() => {
    if (!hole || !controlsRef.current) return;
    const teeX = wx(hole.tee.x), teeZ = wz(hole.tee.y);
    const cupX = wx(hole.cup.x), cupZ = wz(hole.cup.y);
    controlsRef.current.target.set(cupX, 0, cupZ);
    const back = new THREE.Vector3(teeX - cupX, 0, teeZ - cupZ).normalize();
    camera.position.set(cupX + back.x * 13, 9, cupZ + back.z * 13);
    controlsRef.current.update();
  }, [hole]);

  // ── raycast to ground plane ──
  const getGroundPoint = useCallback((clientX, clientY) => {
    const rect = gl.domElement.getBoundingClientRect();
    const nx   = ((clientX - rect.left) / rect.width)  *  2 - 1;
    const ny   = ((clientY - rect.top)  / rect.height) * -2 + 1;
    raycaster.current.setFromCamera({ x: nx, y: ny }, camera);
    const pt = new THREE.Vector3();
    const hit = raycaster.current.ray.intersectPlane(GROUND_PLANE, pt);
    return hit ? pt : null;
  }, [camera, gl]);

  // ── ball pointer down → begin aiming ──
  const handleBallDown = useCallback((e) => {
    const gs = gsRef.current;
    if (!gs || gs.phase !== 'idle') return;
    e.stopPropagation();
    if (controlsRef.current) controlsRef.current.enabled = false;
    isAimingRef.current = true;
    gs.phase = 'aiming';
    onPhaseChange('aiming');
    const pt = getGroundPoint(e.clientX ?? e.nativeEvent?.clientX, e.clientY ?? e.nativeEvent?.clientY);
    if (pt) { dragRef.current = pt.clone(); gs.drag = { current: { x: xw(pt.x), y: zw(pt.z) } }; }
  }, [gsRef, controlsRef, onPhaseChange, getGroundPoint]);

  // ── native pointer move / up on canvas ──
  useEffect(() => {
    const canvas = gl.domElement;

    const onMove = (e) => {
      if (!isAimingRef.current) return;
      const gs = gsRef.current;
      if (!gs || gs.phase !== 'aiming') return;
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const clientY = e.touches ? e.touches[0].clientY : e.clientY;
      const pt = getGroundPoint(clientX, clientY);
      if (!pt) return;
      dragRef.current = pt.clone();
      gs.drag = { current: { x: xw(pt.x), y: zw(pt.z) } };
      const ballX3 = wx(gs.ball.x), ballZ3 = wz(gs.ball.y);
      const dist = Math.hypot(ballX3 - pt.x, ballZ3 - pt.z);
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
      const ballX3 = wx(gs.ball.x), ballZ3 = wz(gs.ball.y);
      const dist = Math.hypot(ballX3 - dragRef.current.x, ballZ3 - dragRef.current.z);
      if (dist < 0.12) {
        gs.phase = 'idle'; gs.drag = null;
        onPhaseChange('idle');
        dragRef.current = null; powerRef.current = 0;
        return;
      }
      // Convert 3D drag → world-space shot direction (slingshot: ball − drag)
      const dx_w = (wx(gs.ball.x) - dragRef.current.x) / S;
      const dy_w = (wz(gs.ball.y) - dragRef.current.z) / S;
      const clamped = Math.min(dist, MAX_DRAG_3D);
      const power   = (clamped / MAX_DRAG_3D) * clubDef.current.maxPower;
      const angle   = Math.atan2(dy_w, dx_w);
      const loftRad = clubDef.current.loft * Math.PI / 180;
      const hSpeed  = power * Math.cos(loftRad);
      const initVz  = power * Math.sin(loftRad);

      gs.vx = Math.cos(angle) * hSpeed;
      gs.vy = Math.sin(angle) * hSpeed;
      gs.vz = initVz;
      gs.prevBall = { ...gs.ball };
      gs.strokes += 1;
      onStrokesChange(gs.strokes);
      gs.trail  = [];
      gs.lipout = 0;
      gs.drag   = null;
      gs.phase  = initVz > 0.01 ? 'flying' : 'rolling';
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

  // ── game loop ─────────────────────────────────────────────────────────────
  useFrame(() => {
    const gs = gsRef.current;
    if (!gs) return;

    const wasPhase = gs.phase;
    if (gs.phase === 'flying')  { updateFlying(gs);  checkCup(gs); }
    if (gs.phase === 'rolling') { updateRolling(gs); checkCup(gs); }

    if (gs.phase !== wasPhase) {
      onPhaseChange(gs.phase);
      if (gs.phase === 'scored') {
        setTimeout(() => onShowHoleResult(), 700);
      }
      if (gs.phase === 'water' || gs.phase === 'trees') {
        gs.strokes += 1;
        onStrokesChange(gs.strokes);
        gs.ball  = { ...gs.prevBall, z: 0 };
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

    // Orbit target: during flight, smoothly follow ball
    if ((gs.phase === 'flying' || gs.phase === 'rolling') && controlsRef.current) {
      vecTarget.current.set(wx(gs.ball.x), 0, wz(gs.ball.y));
      controlsRef.current.target.lerp(vecTarget.current, 0.04);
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
      <color attach="background" args={['#0d0a2e']} />

      {/* Lighting */}
      <ambientLight intensity={0.55} />
      <directionalLight
        position={[12, 20, 8]}
        intensity={1.3}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-near={0.5}
        shadow-camera-far={80}
        shadow-camera-left={-25}
        shadow-camera-right={25}
        shadow-camera-top={25}
        shadow-camera-bottom={-25}
      />
      <hemisphereLight skyColor="#3a2080" groundColor="#0d0a1e" intensity={0.35} />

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
        minDistance={4}
        maxDistance={24}
        minPolarAngle={0.12}
        maxPolarAngle={Math.PI * 0.46}
      />
    </Canvas>
  );
}
