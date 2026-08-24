/**
 * cupBurst.jsx — the firework a ball sets off when it drops.
 *
 * The look table lives next door in burstLooks.js: a component file that also
 * exports constants cannot be hot-reloaded, which is why this one exports a
 * single component and nothing else.
 */
import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { FAIRWAY_Y, wx, wz } from './constants';
import {
  BURST_STYLES, BURST_N, BURST_SEC, PART_SCALE, LAUNCH_BOOST,
  RING_SEC, RING_MAX, FLASH_SEC,
} from './burstLooks';

export function CupBurst({ gsRef, style }) {
  const groupRef = useRef();
  const partsRef = useRef();
  const ringRef = useRef();
  const flashRef = useRef();
  const lastPhaseRef = useRef('idle');
  const stateRef = useRef(null);
  const conf = BURST_STYLES[style];

  useFrame(() => {
    const gs = gsRef.current;
    const g = groupRef.current;
    if (!conf || !gs || !g) return;
    if (gs.phase !== lastPhaseRef.current) {
      if (gs.phase === 'scored') {
        stateRef.current = {
          t0: performance.now(),
          parts: Array.from({ length: BURST_N }, () => {
            const a = Math.random() * Math.PI * 2;
            return {
              vx: Math.cos(a) * conf.spread * LAUNCH_BOOST * (0.4 + Math.random() * 0.6),
              vz: Math.sin(a) * conf.spread * LAUNCH_BOOST * (0.4 + Math.random() * 0.6),
              vy: conf.up * LAUNCH_BOOST * (0.7 + Math.random() * 0.5),
              s: 0.5 + Math.random() * 0.6,
              spin: (Math.random() - 0.5) * 8,
            };
          }),
        };
      }
      lastPhaseRef.current = gs.phase;
    }
    const st = stateRef.current;
    if (!st) { g.visible = false; return; }
    const t = (performance.now() - st.t0) / 1000;
    if (t > BURST_SEC) { stateRef.current = null; g.visible = false; return; }
    g.visible = true;
    const segElevY = gs._segElevY || 0;
    g.position.set(wx(gs.hole.cup.x), segElevY + FAIRWAY_Y + 0.1, wz(gs.hole.cup.y));

    // Hold full brightness through the first third, then fade. Fading from
    // frame one is what made the old burst read as a puff rather than a bang.
    const life = t / BURST_SEC;
    const fade = life < 0.35 ? 1 : Math.max(0, 1 - (life - 0.35) / 0.65);
    const popIn = Math.min(1, t / 0.06);

    partsRef.current?.children.forEach((m, i) => {
      const p = st.parts[i];
      if (!p) return;
      m.position.set(p.vx * t, Math.max(0.02, p.vy * t - conf.g * t * t * 0.5), p.vz * t);
      m.scale.setScalar(popIn * PART_SCALE * p.s * (0.55 + 0.45 * fade));
      m.rotation.y = p.spin * t;
      m.rotation.x = p.spin * t * 0.6;
      if (m.material) m.material.opacity = fade;
    });

    // Shockwave: a ring skimming the green, so the effect reads even when the
    // camera is low and the airborne particles are off the top of the frame.
    const ring = ringRef.current;
    if (ring) {
      const rt = Math.min(1, t / RING_SEC);
      ring.visible = rt < 1;
      const r = 0.2 + RING_MAX * rt;
      ring.scale.set(r, r, r);
      if (ring.material) ring.material.opacity = (1 - rt) * 0.85;
    }

    // Glow disc: a bright additive flare on the green, sized to the cup and
    // gone in under half a second. Reads like a flash without being one.
    const flash = flashRef.current;
    if (flash) {
      const ft = t / FLASH_SEC;
      flash.visible = ft < 1;
      const fs = 1.1 + 2.2 * ft;
      flash.scale.set(fs, fs, fs);
      if (flash.material) flash.material.opacity = Math.max(0, 0.8 * (1 - ft));
    }
  });

  if (!conf) return null;
  return (
    <group ref={groupRef} visible={false}>
      <group ref={partsRef}>
        {Array.from({ length: BURST_N }, (_, i) => (
          <mesh key={i}>
            {style === 'explode_confetti'
              ? <boxGeometry args={[1, 0.15, 0.6]} />
              : style === 'explode_geyser'
                ? <cylinderGeometry args={[0.5, 0.5, 0.12, 10]} />
                : <sphereGeometry args={[0.5, 8, 8]} />}
            <meshBasicMaterial color={conf.colors[i % conf.colors.length]} transparent opacity={1} />
          </mesh>
        ))}
      </group>

      <mesh ref={ringRef} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <ringGeometry args={[0.82, 1, 40]} />
        <meshBasicMaterial
          color={conf.colors[0]}
          transparent
          opacity={0}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>

      <mesh ref={flashRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} visible={false}>
        <circleGeometry args={[1, 28]} />
        <meshBasicMaterial
          color={conf.colors[0]}
          transparent
          opacity={0}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}
