/**
 * objects.jsx — course furniture: bunkers, the cup + putting green, the
 * wind-waving flag with its beacon, and OB trees.
 */
import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { S, CUP_R, FAIRWAY_Y, wx, wz } from './constants';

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

export { Bunker, Cup, Flag, Tree };
