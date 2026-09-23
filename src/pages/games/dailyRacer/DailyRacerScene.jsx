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
import { useRef, useMemo } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
// Backing out of a race or a hole while the scene is still booting used to
// crash r3f's boot on a null event target. See r3fEvents.js.
import { safePointerEvents } from '../../../utils/r3fEvents';
import * as THREE from 'three';
import { TRACK_WIDTH, WALL_GAP } from './utils/tracks';
import { themeForTrack } from './utils/themes';
import { stepCar, MAX_SPEED } from './utils/physics';
import { setEngineSpeed } from '../../../utils/engineSound';
import { ghostPoseAt } from './utils/ghostPath';
import { ROAD_Y, STAND_LENGTH } from './scene/constants';
import { RoadMesh, WallMeshes, EdgeLines, CentreDashes, TrackMarkers, FinishAheadSign } from './scene/trackGeometry';
import { Mountains, Grandstands, Trees } from './scene/scenery';
import { VegasSkyline, VegasSphere, BellagioFountain, NeonTrim } from './scene/vegas';

// ── VEGAS NIGHT SCENERY — skyline, the Sphere, Bellagio fountains, neon ──────
// Only used when track.theme === 'vegas' (see TrackEnvironment below). Kept
// in this file alongside the default scenery since GrandPrixScene.jsx reuses
// TrackEnvironment wholesale rather than picking pieces itself.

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
  // ── The floor of each tier (see the notes in lootItems.js) ──
  car_cider:      { body: '#9d4b32', cabin: '#40190f', spoiler: '#d99b72' },
  car_fern:       { body: '#4d7c4a', cabin: '#1f3320', spoiler: '#86b876' },
  car_dune:       { body: '#c8b48a', cabin: '#6b5a38', spoiler: '#e8dcc0' },
  car_nightshade: { body: '#2e1065', cabin: '#0f0620', spoiler: '#a855f7' },
  car_stormfront: { body: '#546274', cabin: '#1f2733', spoiler: '#e2e8f0' },
  car_bloodmoon:  { body: '#5c1418', cabin: '#1a0507', spoiler: '#c2410c' },
  car_corona:     { body: '#ffd97a', cabin: '#7c2d12', spoiler: '#fff7d6' },
  car_umbra:      { body: '#2b2438', cabin: '#0d0a14', spoiler: '#8b7fa8' },
  car_penumbra:   { body: '#3f4557', cabin: '#14171f', spoiler: '#c8cfe0' },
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

    // idxRef survives across runs and across GHOST SWAPS — a faster lap has
    // fewer samples, so the index can point past the end of the array it is
    // handed. That crashed the frame loop on a phone until ghostPoseAt started
    // treating the index as a hint it is allowed to throw away; see ghostPath.js.
    const pose = ghostPoseAt(trajectory, performance.now() - rs.startedAt, idxRef.current);
    if (!pose) { g.visible = false; return; }
    idxRef.current = pose.idx;

    g.position.set(pose.x, 0, pose.z);
    g.rotation.y = -pose.h;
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
    // The engine note follows the car. Started by the game shell when the
    // lights go out and stopped when the screen unmounts — this only has to
    // keep it in step, and it is a no-op until then.
    // And the wheel for the tyres, and the grass for the rumble — see
    // tyreSqueal.js and offRoad.js.
    setEngineSpeed(Math.abs(rs.car.speed) / MAX_SPEED, rs.steer, rs.offRoad);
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
      events={safePointerEvents}
      gl={{ antialias: true }}
      camera={{ fov: 62, near: 0.5, far: 900 }}
      style={{ width: '100%', height: '100%', display: 'block' }}
    >
      <TrackEnvironment track={track} />

      <RoadMesh track={track} />
      <EdgeLines track={track} />
      {/* The speed cue. See CentreDashes. */}
      <CentreDashes track={track} />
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
