/**
 * GrandPrixScene — the Three.js view for Grand Prix racing.
 *
 * Reuses Daily Racer's track/scenery rendering pieces as-is (road, walls,
 * edge lines, checkpoint markers, start gantry, mountains/grandstands/trees)
 * since the track itself doesn't change for multiplayer — only the car(s)
 * and camera do. Renders one `<Car>` per racer (each a different body
 * color) instead of one hardcoded car + a ghost, and chases whichever car
 * belongs to the local player.
 *
 * Unlike Daily Racer's scene, this one does NOT step physics itself — race
 * simulation (host loop, prediction, collisions) lives in GrandPrixRace.jsx
 * / GrandPrixAIGame.jsx above the Canvas, mutating each car's rs object in
 * place every frame. This component just reads and renders that state.
 */
import { useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  RoadMesh, WallMeshes, EdgeLines, TrackMarkers, FinishAheadSign,
  Mountains, Grandstands, Trees, StartGantry, Car, Explosion,
} from '../dailyRacer/DailyRacerScene';
import { MAX_SPEED } from './utils/physics';

// Rocket League-style chase camera following the local player's car —
// adapted from Daily Racer's ChaseRig, minus the physics stepping (that
// happens outside the Canvas here) and minus solo-only event plumbing.
function GpChaseRig({ carsRef, myUid }) {
  const { camera } = useThree();
  const camPos = useRef(new THREE.Vector3());
  const lookAt = useRef(new THREE.Vector3());
  const initRef = useRef(false);

  useFrame((_, dt) => {
    const rs = carsRef.current[myUid];
    if (!rs) return;

    const sinH = Math.sin(rs.car.heading), cosH = Math.cos(rs.car.heading);
    const speedT = Math.min(1, Math.abs(rs.car.speed) / MAX_SPEED);
    const preRace = rs.phase === 'prestart';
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
      const k = 1 - Math.pow(0.0015, dt);
      camPos.current.lerp(targetPos, k);
      lookAt.current.lerp(targetLook, k);
    }
    camera.position.copy(camPos.current);
    camera.lookAt(lookAt.current);
    camera.fov = 62 + speedT * 10;
    camera.updateProjectionMatrix();
  });

  return null;
}

// Runs the caller's per-frame simulation callback inside R3F's render loop,
// same convention as Daily Racer's ChaseRig stepping stepCar — keeps race
// logic (prediction, host stepping, broadcasting) owned by the game
// component while this scene stays a dumb render+camera layer.
function FrameDriver({ onFrame }) {
  useFrame((_, dt) => onFrame?.(Math.min(dt, 0.05)));
  return null;
}

/**
 * @param {object} props
 * @param {object} props.carsRef - ref whose .current is { [uid]: rsObject }, mutated in place every tick by the caller
 * @param {{uid: string, bodyColor: string}[]} props.players - who to render
 * @param {string} props.myUid - which car the camera follows
 * @param {object} props.track
 * @param {object} props.lightsRef - ref with { lit, out } for the start gantry, driven by the caller
 * @param {object} props.crashInfoRef - ref with { id, x, z } for the local player's explosion effect
 * @param {(dt: number) => void} [props.onFrame] - called every rendered frame with clamped dt (seconds)
 */
export default function GrandPrixScene({ carsRef, players, myUid, track, lightsRef, crashInfoRef, onFrame }) {
  return (
    <Canvas
      shadows
      gl={{ antialias: true }}
      camera={{ fov: 62, near: 0.5, far: 900 }}
      style={{ width: '100%', height: '100%', display: 'block' }}
    >
      <color attach="background" args={['#a9c6dd']} />
      <fog attach="fog" args={['#a9c6dd', 260, 900]} />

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

      <mesh position={[0, -0.02, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[2600, 2600]} />
        <meshLambertMaterial color="#4a6b3f" />
      </mesh>

      <Mountains track={track} />
      <Grandstands track={track} />
      <Trees track={track} />

      <RoadMesh track={track} />
      <EdgeLines track={track} />
      <WallMeshes track={track} />
      <TrackMarkers track={track} />
      <FinishAheadSign track={track} />
      <StartGantry track={track} lightsRef={lightsRef} />

      {players.map((p) => (
        <Car key={p.uid} rsRef={{ get current() { return carsRef.current[p.uid]; } }} bodyColor={p.bodyColor} />
      ))}
      <Explosion crashInfoRef={crashInfoRef} />
      <GpChaseRig carsRef={carsRef} myUid={myUid} />
      <FrameDriver onFrame={onFrame} />
    </Canvas>
  );
}
