import { useRef, useEffect, useCallback } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';

// ── World → Three.js coordinate helpers ──────────────────────────────────────
const S      = 0.055;
const PH     = 1.8;           // platform height — tall enough to see walls clearly
const BALL_R = 5 * S;         // smaller ball
const CUP_R  = 11 * S;
const ROUGH  = 0.22;          // terracotta border beyond fairway

const wx = (worldX) => (worldX - 160) * S;
const wz = (worldY) => (worldY - 290) * S;
const wh = (worldZ) => worldZ * S * 1.8;
const xw = (tx) => tx / S + 160;
const zw = (tz) => tz / S + 290;

const MAX_DRAG_3D  = 2.8;
const NUM_DOTS     = 8;
const GROUND_PLANE = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(PH / 2));

// ── PLATFORM ─────────────────────────────────────────────────────────────────
function Platform({ seg }) {
  const fw = seg.w * S;
  const fd = seg.h * S;
  return (
    <group position={[wx(seg.x), 0, wz(seg.y)]}>
      {/* Terracotta body — sides are the visible "walls" */}
      <mesh receiveShadow castShadow>
        <boxGeometry args={[fw + ROUGH * 2, PH, fd + ROUGH * 2]} />
        <meshLambertMaterial color="#7a3b10" />
      </mesh>
      {/* Dark rough strip on top */}
      <mesh position={[0, PH / 2 + 0.012, 0]} receiveShadow>
        <boxGeometry args={[fw + ROUGH * 1.1, 0.06, fd + ROUGH * 1.1]} />
        <meshLambertMaterial color="#246020" />
      </mesh>
      {/* Bright fairway surface */}
      <mesh position={[0, PH / 2 + 0.045, 0]} receiveShadow>
        <boxGeometry args={[fw, 0.05, fd]} />
        <meshLambertMaterial color="#56d456" />
      </mesh>
    </group>
  );
}

// ── WATER (at platform-base level — looks like a pond below the fairways) ────
function WaterHazard({ water }) {
  const cx = wx(water.x + water.w / 2);
  const cz = wz(water.y + water.h / 2);
  return (
    <mesh position={[cx, -PH / 2 + 0.05, cz]}>
      <boxGeometry args={[water.w * S, 0.22, water.h * S]} />
      <meshLambertMaterial color="#1455b0" transparent opacity={0.92} />
    </mesh>
  );
}

// ── BUNKER (raised above fairway to avoid z-fighting) ─────────────────────────
function Bunker({ bunker }) {
  return (
    <mesh
      position={[wx(bunker.cx), PH / 2 + 0.07, wz(bunker.cy)]}
      rotation={[-Math.PI / 2, 0, 0]}
    >
      <circleGeometry args={[bunker.r * S, 24]} />
      <meshLambertMaterial color="#c8960a" />
    </mesh>
  );
}

// ── CUP ──────────────────────────────────────────────────────────────────────
function Cup({ cup }) {
  const cx = wx(cup.x), cz = wz(cup.y);
  const y  = PH / 2 + 0.09;
  return (
    <group position={[cx, y, cz]}>
      {/* Gold ring — clearly visible target indicator */}
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[CUP_R, CUP_R * 1.6, 24]} />
        <meshBasicMaterial color="#f59e0b" side={THREE.DoubleSide} />
      </mesh>
      {/* Black hole center */}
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

// ── TREE ─────────────────────────────────────────────────────────────────────
function Tree({ tree }) {
  const r  = tree.r * S;
  const cx = wx(tree.cx), cz = wz(tree.cy);
  const tH = r * 0.55;
  const cH = r * 1.6;
  return (
    <group position={[cx, PH / 2, cz]}>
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

// ── BALL ─────────────────────────────────────────────────────────────────────
// fallingRef = { startTime, startX, startY, startZ } while OOB fall animation plays
function Ball({ gsRef, onDown, fallingRef }) {
  const ballRef    = useRef();
  const hitZoneRef = useRef();

  useFrame(() => {
    const gs = gsRef.current;
    if (!gs || !ballRef.current) return;

    if (fallingRef.current) {
      // Ball falls off the edge with gravity
      const elapsed = (Date.now() - fallingRef.current.startTime) / 1000;
      const fallY   = fallingRef.current.startY - elapsed * elapsed * 22;
      ballRef.current.position.set(
        fallingRef.current.startX,
        Math.max(fallY, -6),
        fallingRef.current.startZ,
      );
      if (hitZoneRef.current) hitZoneRef.current.position.copy(ballRef.current.position);
      ballRef.current.visible = true;
    } else {
      const bx = wx(gs.ball.x);
      const by = PH / 2 + wh(gs.ball.z) + BALL_R;
      const bz = wz(gs.ball.y);
      ballRef.current.position.set(bx, by, bz);
      if (hitZoneRef.current) hitZoneRef.current.position.set(bx, by, bz);
      ballRef.current.visible = gs.phase !== 'scored';
    }
  });

  return (
    <>
      <mesh ref={ballRef} castShadow>
        <sphereGeometry args={[BALL_R, 20, 20]} />
        <meshLambertMaterial color="#f8fafc" />
      </mesh>
      {/* Large invisible hit zone for easy mobile tapping */}
      <mesh ref={hitZoneRef} onPointerDown={onDown}>
        <sphereGeometry args={[BALL_R * 5.5, 8, 8]} />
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
      <pointsMaterial color="white" size={0.06} transparent opacity={0.40} sizeAttenuation />
    </points>
  );
}

// ── AIM INDICATORS (slingshot line + power dots) ─────────────────────────────
function AimIndicators({ gsRef, dragRef, powerRef }) {
  const slingRef = useRef(); // line: drag point → ball
  const dotsRef  = useRef(); // dots: ball → shot direction

  useFrame(() => {
    const gs     = gsRef.current;
    const active = gs?.phase === 'aiming' && dragRef.current;
    if (slingRef.current) slingRef.current.visible = !!active;
    if (dotsRef.current)  dotsRef.current.visible  = !!active;
    if (!active) return;

    const bx = wx(gs.ball.x), by = PH / 2 + BALL_R + 0.07, bz = wz(gs.ball.y);
    const dx  = bx - dragRef.current.x;
    const dz  = bz - dragRef.current.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) return;

    const pow = powerRef.current; // 0..1
    const nx  = dx / len, nz = dz / len;

    // Slingshot rubber-band line: from finger position back to ball
    if (slingRef.current) {
      const arr = new Float32Array([
        dragRef.current.x, by, dragRef.current.z,
        bx, by, bz,
      ]);
      slingRef.current.geometry.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      slingRef.current.geometry.attributes.position.needsUpdate = true;
    }

    // Power dots projected forward in shot direction
    if (dotsRef.current) {
      const arr = new Float32Array(NUM_DOTS * 3);
      for (let i = 0; i < NUM_DOTS; i++) {
        const t   = (i + 1) / NUM_DOTS;
        // Quadratic spacing: dots spread apart with distance (shows arc)
        const gap = pow * 5.5 * (t * t);
        arr[i * 3]     = bx + nx * gap;
        arr[i * 3 + 1] = by;
        arr[i * 3 + 2] = bz + nz * gap;
      }
      dotsRef.current.geometry.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      dotsRef.current.geometry.attributes.position.needsUpdate = true;
      // Green → yellow → red as power increases
      const r = Math.min(1, pow * 2.2);
      const g = Math.max(0, 1 - (pow - 0.3) * 2.2);
      dotsRef.current.material.color.setRGB(r, g, 0.05);
      dotsRef.current.material.size = 0.07 + pow * 0.10;
    }
  });

  return (
    <>
      {/* Slingshot pull-back line */}
      <line ref={slingRef} visible={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[new Float32Array(6), 3]} />
        </bufferGeometry>
        <lineBasicMaterial color="#ffffff" transparent opacity={0.55} />
      </line>
      {/* Forward power dots */}
      <points ref={dotsRef} visible={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[new Float32Array(NUM_DOTS * 3), 3]} />
        </bufferGeometry>
        <pointsMaterial color="white" size={0.10} sizeAttenuation transparent opacity={0.95} />
      </points>
    </>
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
      {/* No separate Green component — avoids z-fighting with fairway surface */}
      <Cup cup={hole.cup} />
      <Flag cup={hole.cup} />
      {hole.trees?.map((t, i)      => <Tree key={i} tree={t} />)}
    </>
  );
}

// ── SCENE CONTENT ─────────────────────────────────────────────────────────────
function SceneContent({
  gsRef, hole, controlsRef, clubDef,
  updateFlying, updateRolling, checkCup,
  onPhaseChange, onStrokesChange, onShowHoleResult,
}) {
  const { camera, gl } = useThree();
  const isAimingRef  = useRef(false);
  const dragRef      = useRef(null);
  const powerRef     = useRef(0);
  const fallingRef   = useRef(null);
  const raycaster    = useRef(new THREE.Raycaster());
  const vecBall      = useRef(new THREE.Vector3());

  // ── camera reset on hole change: start BEHIND THE BALL so it's always visible
  useEffect(() => {
    if (!hole || !controlsRef.current) return;
    const teeX = wx(hole.tee.x), teeZ = wz(hole.tee.y);
    const cupX = wx(hole.cup.x), cupZ = wz(hole.cup.y);

    // Target = tee/ball position so ball is centred in frame
    controlsRef.current.target.set(teeX, 0, teeZ);

    // Camera behind the tee at golf-eye-level — walls are clearly visible
    const back = new THREE.Vector3(teeX - cupX, 0, teeZ - cupZ).normalize();
    camera.position.set(teeX + back.x * 7.0, 2.8, teeZ + back.z * 7.0);
    controlsRef.current.update();
  }, [hole]);

  // ── raycast helpers ───────────────────────────────────────────────────────
  const getGroundPoint = useCallback((clientX, clientY) => {
    const rect = gl.domElement.getBoundingClientRect();
    const nx   =  ((clientX - rect.left) / rect.width)  * 2 - 1;
    const ny   = -((clientY - rect.top)  / rect.height) * 2 + 1;
    raycaster.current.setFromCamera({ x: nx, y: ny }, camera);
    const pt  = new THREE.Vector3();
    const hit = raycaster.current.ray.intersectPlane(GROUND_PLANE, pt);
    return hit ? pt : null;
  }, [camera, gl]);

  // ── ball pointer down → begin aiming ─────────────────────────────────────
  const handleBallDown = useCallback((e) => {
    const gs = gsRef.current;
    if (!gs || gs.phase !== 'idle' || fallingRef.current) return;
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

  // ── native pointer events for drag + release ──────────────────────────────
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
      const dx_w  = (wx(gs.ball.x) - dragRef.current.x) / S;
      const dy_w  = (wz(gs.ball.y) - dragRef.current.z) / S;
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

  // ── game loop ─────────────────────────────────────────────────────────────
  useFrame(() => {
    const gs = gsRef.current;
    if (!gs || !controlsRef.current) return;

    // Pause physics while fall animation plays
    if (fallingRef.current) return;

    const wasPhase = gs.phase;
    if (gs.phase === 'flying')  { updateFlying(gs);  checkCup(gs); }
    if (gs.phase === 'rolling') { updateRolling(gs); checkCup(gs); }

    if (gs.phase !== wasPhase) {
      onPhaseChange(gs.phase);

      if (gs.phase === 'scored') {
        setTimeout(() => onShowHoleResult(), 700);
      }

      if (gs.phase === 'water' || gs.phase === 'trees') {
        // Capture ball position then start fall animation
        fallingRef.current = {
          startTime: Date.now(),
          startX:    wx(gs.ball.x),
          startY:    PH / 2 + wh(gs.ball.z || 0) + BALL_R,
          startZ:    wz(gs.ball.y),
        };
        // After ~750ms apply penalty + respawn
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

    // Camera: during flight translate both position + target so ball stays in frame
    if (gs.phase === 'flying' || gs.phase === 'rolling') {
      vecBall.current.set(wx(gs.ball.x), 0, wz(gs.ball.y));
      const oldTarget = controlsRef.current.target.clone();
      controlsRef.current.target.lerp(vecBall.current, 0.07);
      const delta = controlsRef.current.target.clone().sub(oldTarget);
      camera.position.add(delta);
      controlsRef.current.update();
    }

    // Camera: during idle, gently re-centre on ball if it drifted far (> 3 units)
    // Uses same translate-both approach so user's orbit angle is preserved
    if (gs.phase === 'idle' || gs.phase === 'aiming') {
      vecBall.current.set(wx(gs.ball.x), 0, wz(gs.ball.y));
      const dist = controlsRef.current.target.distanceTo(vecBall.current);
      if (dist > 3.0) {
        const oldTarget = controlsRef.current.target.clone();
        controlsRef.current.target.lerp(vecBall.current, 0.025);
        const delta = controlsRef.current.target.clone().sub(oldTarget);
        camera.position.add(delta);
        controlsRef.current.update();
      }
    }
  });

  return (
    <>
      <HoleObjects hole={hole} />
      <Ball gsRef={gsRef} onDown={handleBallDown} fallingRef={fallingRef} />
      <Trail gsRef={gsRef} />
      <TeeMarkers gsRef={gsRef} />
      <AimIndicators gsRef={gsRef} dragRef={dragRef} powerRef={powerRef} />
    </>
  );
}

// ── EXPORTED SCENE ────────────────────────────────────────────────────────────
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

      <ambientLight intensity={0.68} />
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

      {/* Dark ocean floor below all platforms */}
      <mesh position={[0, -PH / 2 - 0.35, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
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
