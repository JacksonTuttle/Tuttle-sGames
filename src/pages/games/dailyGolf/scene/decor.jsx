/**
 * decor.jsx — cosmetic scenery: palms and rocks on big islands, and the
 * wind-swaying long-grass field around land holes (GPU shader instancing).
 */
import { useRef, useMemo, useEffect } from 'react';
import { mulberry32 } from '../../../../utils/seededRng';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { S, PH, FAIRWAY_Y, wx, wz } from './constants';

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
// Arbitrary but fixed — they only have to be the same every time, not special.
// Two separate streams so the blade a phase belongs to is not correlated with
// where that blade stands, which would make the sway travel in visible bands.
const GRASS_SEED     = 0x6c61776e; // "lawn"
const PLACEMENT_SEED = 0x74757266; // "turf"
const GRASS_GROUND_Y = -PH / 2 - 0.35;

function GrassField({ gsRef }) {
  const meshRef = useRef();
  const matRef  = useRef();

  const [bladeGeom, bladeMat] = useMemo(() => {
    const g = new THREE.PlaneGeometry(0.07, 0.28, 1, 3);
    g.translate(0, 0.14, 0); // pivot at root so bottom edge sits on ground

    // SEEDED, not Math.random(), because a useMemo is a hint and not a promise:
    // React is free to drop this and rebuild it, and with Math.random() every
    // blade in the field would pick a new sway phase at that moment — which
    // reads as the whole lawn twitching at once, for no reason a player could
    // connect to anything they did.
    //
    // It does NOT make the golf screenshot reproducible, which was the first
    // thing claimed here and was wrong: the sway is animated off the frame
    // clock, so two runs still catch it at different points and the PNGs differ.
    // What the seed buys is that the FIELD is the same field every time — same
    // blades, same places — so a difference between two shots is no longer
    // explainable as "the grass came out different".
    const rand = mulberry32(GRASS_SEED);
    const phases = new Float32Array(GRASS_COUNT);
    for (let i = 0; i < GRASS_COUNT; i++) phases[i] = rand() * Math.PI * 2;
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
    // Seeded for the same reason as the sway phases above — where the blades
    // stand is scenery, not information, and it should not be a different lawn
    // on every visit. This runs once per mount either way; the seed is about
    // the field being the SAME field, not about how often it is built.
    const rand = mulberry32(PLACEMENT_SEED);
    let placed = 0, tries = 0;
    while (placed < GRASS_COUNT && tries < GRASS_COUNT * 12) {
      tries++;
      const x = (rand() - 0.5) * 44;
      const z = (rand() - 0.5) * 44;
      if (Math.abs(x) < 7 && Math.abs(z) < 7) continue;
      dummy.position.set(x, GRASS_GROUND_Y, z);
      dummy.rotation.y = rand() * Math.PI;
      dummy.scale.setScalar(0.8 + rand() * 1.5);   // long grass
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

export { IslandDecor, GrassField };
