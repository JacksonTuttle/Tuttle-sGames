/**
 * pads.jsx — animated visuals for the special pads: teleporter portal rings,
 * conveyor boost chevrons, and pulsing bounce domes.
 */
import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { S, FAIRWAY_Y, wx, wz } from './constants';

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

export { SpecialPads };
