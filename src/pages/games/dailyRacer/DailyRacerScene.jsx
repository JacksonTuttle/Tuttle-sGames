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
import { useRef, useMemo, useEffect } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { TRACK_WIDTH } from './utils/tracks';
import { stepCar, MAX_SPEED } from './utils/physics';

const ROAD_Y = 0.02;

// ── ROAD RIBBON ───────────────────────────────────────────────────────────────
function RoadMesh({ track }) {
  const geom = useMemo(() => {
    const pts = track.points;
    const half = TRACK_WIDTH / 2;
    const verts = [];
    const uvs = [];
    for (let i = 0; i < pts.length; i++) {
      const h = track.headings[i];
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
function WallMeshes({ track }) {
  const geoms = useMemo(() => {
    const pts = track.points;
    const off = TRACK_WIDTH / 2 + 1.0;
    const H = 1.5;
    const makeSide = (sign) => {
      const verts = [];
      for (let i = 0; i < pts.length; i++) {
        const h = track.headings[i];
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
function EdgeLines({ track }) {
  const geom = useMemo(() => {
    const pts = track.points;
    const half = TRACK_WIDTH / 2;
    const makeSide = (sign) => {
      const v = [];
      for (let i = 0; i < pts.length; i++) {
        const h = track.headings[i];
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
function TrackMarkers({ track }) {
  const markers = useMemo(() => {
    const make = (idx) => {
      const p = track.points[idx];
      const h = track.headings[idx];
      return { x: p.x, z: p.z, rotY: -h };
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
        <mesh key={s} position={[s * (TRACK_WIDTH / 2 + 1), 3, 0]} castShadow>
          <boxGeometry args={[0.7, 6, 0.7]} />
          <meshLambertMaterial color="#d8dce4" />
        </mesh>
      ))}
      <mesh position={[0, 6.2, 0]}>
        <boxGeometry args={[TRACK_WIDTH + 3.4, 0.9, 0.9]} />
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
          <mesh key={i} position={[-TRACK_WIDTH / 2 + (i + 0.5) * (TRACK_WIDTH / 8), 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[TRACK_WIDTH / 8, 3]} />
            <meshBasicMaterial color={i % 2 ? '#111' : '#f4f4f4'} />
          </mesh>
        ))}
      </group>
    </>
  );
}

// ── F1 START GANTRY — five red lights over the start line ────────────────────
function StartGantry({ track, lightsRef }) {
  const bulbRefs = useRef([]);
  const p = track.points[2] ?? track.points[0];
  const h = track.headings[2] ?? track.headings[0];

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
        <mesh key={s} position={[s * (TRACK_WIDTH / 2 + 1.4), 4, 0]} castShadow>
          <boxGeometry args={[0.8, 8, 0.8]} />
          <meshLambertMaterial color="#c8ccd4" />
        </mesh>
      ))}
      <mesh position={[0, 8.2, 0]} castShadow>
        <boxGeometry args={[TRACK_WIDTH + 4.6, 1.6, 1.2]} />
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
function Car({ rsRef }) {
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
        <meshLambertMaterial color="#d4af6a" />
      </mesh>
      <mesh position={[0, 1.22, 0.25]} castShadow>
        <boxGeometry args={[1.35, 0.5, 1.7]} />
        <meshLambertMaterial color="#15181e" />
      </mesh>
      {/* spoiler */}
      <mesh position={[0, 1.35, 1.85]} castShadow>
        <boxGeometry args={[2.15, 0.14, 0.55]} />
        <meshLambertMaterial color="#b3473f" />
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

// ── CHASE CAMERA + SIM LOOP ───────────────────────────────────────────────────
function ChaseRig({ rsRef, onPhaseEvent }) {
  const { camera } = useThree();
  const lastPhaseRef = useRef('prestart');
  const lastCpRef = useRef(0);
  const camPos = useRef(new THREE.Vector3());
  const lookAt = useRef(new THREE.Vector3());
  const initRef = useRef(false);

  useFrame((_, dt) => {
    const rs = rsRef.current;
    if (!rs) return;

    const wallsBefore = rs.wallHits || 0;
    stepCar(rs, Math.min(dt, 0.05));
    if ((rs.wallHits || 0) > wallsBefore) onPhaseEvent?.({ type: 'wall' });

    // Surface phase changes / checkpoint passes to the game shell
    if (rs.phase !== lastPhaseRef.current) {
      lastPhaseRef.current = rs.phase;
      onPhaseEvent?.({ type: 'phase', phase: rs.phase, timeMs: rs.timeMs });
    }
    if (rs.cpNext !== lastCpRef.current) {
      lastCpRef.current = rs.cpNext;
      onPhaseEvent?.({ type: 'checkpoint', n: rs.cpNext });
    }

    // Rocket League-style chase: behind + above, looking through the car
    const sinH = Math.sin(rs.car.heading), cosH = Math.cos(rs.car.heading);
    const speedT = Math.min(1, rs.car.speed / MAX_SPEED);
    const back = 9 + speedT * 2.5;
    const up = 3.4 + speedT * 0.6;

    const targetPos = new THREE.Vector3(
      rs.car.x - sinH * back,
      up,
      rs.car.z + cosH * back,
    );
    const targetLook = new THREE.Vector3(
      rs.car.x + sinH * 7,
      1.1,
      rs.car.z - cosH * 7,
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
export default function DailyRacerScene({ rsRef, track, lightsRef, onPhaseEvent }) {
  return (
    <Canvas
      shadows
      gl={{ antialias: true }}
      camera={{ fov: 62, near: 0.5, far: 900 }}
      style={{ width: '100%', height: '100%', display: 'block' }}
    >
      <color attach="background" args={['#87b5e0']} />
      <fog attach="fog" args={['#87b5e0', 180, 620]} />

      <hemisphereLight skyColor="#bcd8f5" groundColor="#3f5e35" intensity={0.85} />
      <directionalLight
        position={[80, 120, 40]}
        intensity={1.3}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-near={10}
        shadow-camera-far={400}
        shadow-camera-left={-160}
        shadow-camera-right={160}
        shadow-camera-top={160}
        shadow-camera-bottom={-160}
      />

      {/* Grass world */}
      <mesh position={[0, -0.02, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[2600, 2600]} />
        <meshLambertMaterial color="#4c7a3d" />
      </mesh>

      <RoadMesh track={track} />
      <EdgeLines track={track} />
      <WallMeshes track={track} />
      <TrackMarkers track={track} />
      <StartGantry track={track} lightsRef={lightsRef} />
      <Car rsRef={rsRef} />
      <ChaseRig rsRef={rsRef} onPhaseEvent={onPhaseEvent} />
    </Canvas>
  );
}
