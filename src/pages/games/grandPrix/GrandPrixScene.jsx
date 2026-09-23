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
import { useRef, useMemo, useEffect } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
// Backing out of a race or a hole while the scene is still booting used to
// crash r3f's boot on a null event target. See r3fEvents.js.
import { safePointerEvents } from '../../../utils/r3fEvents';
import * as THREE from 'three';
// The track's own geometry moved into the racer's scene/ folder when that
// file was split; the rest is still the scene component itself.
import {
  RoadMesh, WallMeshes, EdgeLines, CentreDashes, TrackMarkers, FinishAheadSign,
} from '../dailyRacer/scene/trackGeometry';
import {
  TrackEnvironment, StartGantry, Car, Explosion,
} from '../dailyRacer/DailyRacerScene';
import { MAX_SPEED } from './utils/physics';
import { tagText, fitFontSize } from './utils/nameTag';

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
 * ── WHO IS THAT? ────────────────────────────────────────────────────────────
 *
 * A floating name over every other human's car. Four cars in four colours is
 * fine on a track you know and useless in a pack: "when playing against friends
 * it's easier to tell" was the ask, and colour alone does not answer it when
 * two cars are side by side and half off the bottom of the screen.
 *
 * ── WHY A CANVAS SPRITE AND NOT drei's <Text> OR <Html> ─────────────────────
 *
 * <Text> pulls in troika-three-text and <Html> pulls in a DOM layer, and the
 * first-load budget has under 2kB of headroom (242.3 of 244). A sprite with a
 * canvas texture is plain three.js, already imported, and costs nothing to
 * download. It also always faces the camera for free, which is the entire
 * requirement — a billboarded label.
 *
 * depthTest is off so the tag reads THROUGH the car in front of it. That is
 * deliberate: a nameplate you lose the moment somebody is in the way is a
 * nameplate that vanishes exactly when the pack is tight and you need it.
 *
 * ── FIRST NAME AND A LAST INITIAL ───────────────────────────────────────────
 *
 * Asked for directly — "can it just be the first name and last name initial?"
 * — and it was already half broken without it. The tag drew the full display
 * name hard-cut at twelve characters, so "Jackson Tuttle" reached the track as
 * "Jackson Tutt": a truncation that looks like a typo rather than an
 * abbreviation, on the one label whose whole job is telling you who that is.
 *
 * shortName is the same function the standings table and the results screen
 * already use, so a driver reads the same in the pack as in the list beside it.
 */
function NameTag({ rsRef, label, color }) {
  const spriteRef = useRef();

  const texture = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const g = c.getContext('2d');
    const text = tagText(label);

    // Rounded pill, inked in the car's own colour so the tag and the car it
    // belongs to are still connected when two names overlap at distance.
    const r = 16;
    g.beginPath();
    g.moveTo(r, 4);
    g.arcTo(252, 4, 252, 60, r);
    g.arcTo(252, 60, 4, 60, r);
    g.arcTo(4, 60, 4, 4, r);
    g.arcTo(4, 4, 252, 4, r);
    g.closePath();
    g.fillStyle = 'rgba(8,10,14,0.78)';
    g.fill();
    g.lineWidth = 5;
    g.strokeStyle = color || '#ffffff';
    g.stroke();

    // Sized to the name rather than the name cut to the size — see fitFontSize.
    const size = fitFontSize((px, t) => {
      g.font = `bold ${px}px system-ui, -apple-system, sans-serif`;
      return g.measureText(t).width;
    }, text);
    g.font = `bold ${size}px system-ui, -apple-system, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#ffffff';
    g.fillText(text, 128, 34);

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    return tex;
  }, [label, color]);

  // The texture holds a GPU allocation, and a race can be left and re-entered.
  useEffect(() => () => texture.dispose(), [texture]);

  useFrame(() => {
    const rs = rsRef.current;
    const s = spriteRef.current;
    if (!rs || !s) return;
    s.position.set(rs.car.x, 3.6, rs.car.z);
    // Hidden once they finish: the results screen names everybody, and a tag
    // still hovering over a car driving out its cooldown laps reads as a car
    // still in the race.
    s.visible = rs.phase !== 'finished';
  });

  return (
    <sprite ref={spriteRef} scale={[6.4, 1.6, 1]}>
      <spriteMaterial map={texture} transparent depthTest={false} />
    </sprite>
  );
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
export default function GrandPrixScene({ carsRef, players, myUid, track, lightsRef, crashInfoRef, onFrame, mySkin }) {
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

      {players.map((p) => (
        <Car
          key={p.uid}
          rsRef={{ get current() { return carsRef.current[p.uid]; } }}
          bodyColor={p.bodyColor}
          /* EVERY car wears its owner's skin, not just mine. This read
             `p.uid === myUid ? mySkin : undefined`, so an opponent's paint
             never arrived and every other car in the race was a stock body —
             reported as "their car skins aren't showing". The caller looks each
             player's equipped skin up from users/{uid}, the same moderated
             place avatars come from, rather than trusting a skin copied into
             the room document by whoever joined. */
          skin={p.uid === myUid ? mySkin : p.skin}
        />
      ))}
      {players.map((p) => (p.isAI || p.uid === myUid ? null : (
        <NameTag
          key={`tag-${p.uid}`}
          rsRef={{ get current() { return carsRef.current[p.uid]; } }}
          label={p.name}
          color={p.bodyColor}
        />
      )))}
      <Explosion crashInfoRef={crashInfoRef} />
      <GpChaseRig carsRef={carsRef} myUid={myUid} />
      <FrameDriver onFrame={onFrame} />
    </Canvas>
  );
}
