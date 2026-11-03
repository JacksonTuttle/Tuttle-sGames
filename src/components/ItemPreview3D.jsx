/**
 * ItemPreview3D — every preview that needs a WebGL context, and nothing else.
 *
 * ── WHY THIS IS ITS OWN FILE ────────────────────────────────────────────────
 *
 * Three of the shop's ten-odd item types render a real in-game mesh spinning in
 * a tiny canvas; the rest are CSS. Keeping all of it in one module meant
 * importing ItemPreview imported THREE.JS, and ItemPreview is reached from the
 * daily-challenges card — which sits at the top of the Games tab, which is the
 * tab Home opens on.
 *
 * So Three.js was in the first bundle every player downloaded, to sign in. The
 * route splitting in App.jsx did not touch it, because the path was eager the
 * whole way: Home → GamesPage → DailyChallenges → ItemPreview → three.
 *
 * Split out and loaded lazily, the ~600 kB of Three.js arrives when somebody
 * looks at a car skin, and never for anybody who does not.
 *
 * The WebGL context budget below is still shared across every caller, which is
 * the reason this is one module rather than a copy per preview type.
 */
import { useState, useEffect, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
// Scroll-gated previews mount and unmount canvases constantly, which is what
// made r3f connect its pointer events to a div that had already gone. See
// r3fEvents.js — every <Canvas> in the app passes this.
import { safePointerEvents } from '../utils/r3fEvents';
import { Car } from '../pages/games/dailyRacer/DailyRacerScene';
import { ballMaterialProps } from '../pages/games/dailyGolf/scene/ballTexture';
import '../pages/ShopPage.css';

// The default R3F camera only points at the origin on resize, which these
// fixed-size preview boxes never trigger — aim it explicitly, once.
function LookAt({ x = 0, y = 0, z = 0 }) {
  const { camera } = useThree();
  useEffect(() => { camera.lookAt(x, y, z); }, [camera, x, y, z]);
  return null;
}

/**
 * Shared budget of live WebGL contexts.
 *
 * Every car/ball preview is its own context and browsers cap how many can
 * exist at once (~16 in Chrome); past the cap the oldest are silently
 * dropped and those tiles render blank. Scroll-gating alone isn't enough —
 * on a wide monitor the grid is 4-5 columns, so a dozen-plus previews are
 * on screen simultaneously. Slots are handed out first-come to whatever is
 * in view, and released (and passed to whoever is waiting) as previews
 * scroll away, so the count stays safely under the limit at any width.
 */
const PREVIEW_BUDGET = 8;
let livePreviews = 0;
const previewWaiters = new Set();

function claimPreviewSlot(onGrant) {
  let held = false;
  const tryClaim = () => {
    if (held || livePreviews >= PREVIEW_BUDGET) return;
    held = true;
    livePreviews++;
    previewWaiters.delete(tryClaim);
    // Deferred so a grant never lands synchronously inside an effect body.
    queueMicrotask(() => onGrant());
  };
  previewWaiters.add(tryClaim);
  tryClaim();
  return () => {
    previewWaiters.delete(tryClaim);
    if (!held) return;
    held = false;
    livePreviews--;
    const next = previewWaiters.values().next().value;
    if (next) next();
  };
}

/**
 * Mounts its 3D canvas only while scrolled into view AND holding one of the
 * shared context slots above; otherwise it shows the item's emoji. The
 * generous rootMargin means a preview is usually already spinning by the
 * time it reaches the screen.
 */
/**
 * `className` exists because this component owns the box the canvas draws
 * into. Callers used to wrap it in a sized div of their own, which did
 * nothing: the wrapper grew and the 84x64 tile in here stayed exactly where
 * it was, so the loot-box opener rendered a small box in the corner of a big
 * coloured square, and the shop shelf drew a tile inside a tile.
 */
function InView({ fallback, priority = false, className = 'shop-prev shop-prev-3d', children }) {
  const boxRef = useRef(null);
  // Without IntersectionObserver there's no way to know what's on screen,
  // so start visible and never gate — decided at init, not in an effect.
  const noObserver = priority || typeof IntersectionObserver === 'undefined';
  const [inView, setInView] = useState(noObserver);
  // `priority` skips the queue entirely. The loot-box reveal renders over a
  // shop page whose previews are already holding every slot, so a queued
  // preview there would sit on the emoji fallback forever — which is exactly
  // what it did. One extra context, bounded to one at a time, is affordable.
  const [hasSlot, setHasSlot] = useState(priority);

  useEffect(() => {
    const el = boxRef.current;
    if (!el || noObserver) return undefined;
    const io = new IntersectionObserver(
      ([entry]) => setInView(entry.isIntersecting),
      { rootMargin: '200px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [noObserver]);

  useEffect(() => {
    if (priority || !inView) return undefined;
    const release = claimPreviewSlot(() => setHasSlot(true));
    return () => { release(); setHasSlot(false); };
  }, [inView, priority]);

  return (
    <div ref={boxRef} className={className}>
      {hasSlot ? children : <span className="shop-prev-idle">{fallback}</span>}
    </div>
  );
}

// Continuously spins the previewed car by driving its heading — Car itself
// re-reads rsRef every frame, so nudging heading here is all it takes.
function CarSpinRig({ rsRef, speed = 1.1 }) {
  useFrame((_, dt) => { rsRef.current.car.heading += dt * speed; });
  return null;
}
/**
 * A LOOT BOX, as an actual box.
 *
 * The tiers used to render as an emoji on a coloured square, which is a
 * picture of a box rather than a box — and it sat next to car skins that spin
 * in real 3D, so the boxes read as the cheaper thing on the shelf.
 *
 * Built from primitives rather than a model: a crate, a lid, and two ribbon
 * bands crossing it. Every tier is the same shape in its own colours, so a
 * Common and an Eternal are recognisably the same object at different worth
 * — which is what a tier ladder should look like.
 */
const BOX_COLORS = {
  common:    { body: '#7c8794', lid: '#5b6670', ribbon: '#cbd5e1', glow: '#94a3b8' },
  uncommon:  { body: '#15803d', lid: '#166534', ribbon: '#86efac', glow: '#4ade80' },
  rare:      { body: '#1d4ed8', lid: '#1e3a8a', ribbon: '#93c5fd', glow: '#60a5fa' },
  legendary: { body: '#b8860b', lid: '#8a5a06', ribbon: '#fde047', glow: '#facc15' },
  mythic:    { body: '#6d28d9', lid: '#4c1d95', ribbon: '#ddd6fe', glow: '#a78bfa' },
  eternal:   { body: '#1e3a8a', lid: '#0b1f4d', ribbon: '#fde047', glow: '#93c5fd' },
  // Deep violet into platinum, matching the Sovereign chip. It has to differ
  // from mythic (also violet) in more than one channel or the two boxes read
  // as the same box — lootBoxPreview.test.jsx compares the whole colour set
  // per tier and fails if any two tiers draw alike.
  sovereign: { body: '#4c1d95', lid: '#2e1065', ribbon: '#e2e8f0', glow: '#c4b5fd' },
};

function LootBoxMesh({ tone, spin = 0.9 }) {
  const group = useRef();
  const c = BOX_COLORS[tone] || BOX_COLORS.common;
  // Turned on Y and tipped slightly, so the lid and one corner both read —
  // a box spun flat on one axis looks like a rotating square.
  useFrame((_, dt) => {
    if (group.current) group.current.rotation.y += dt * spin;
  });
  return (
    <group ref={group} rotation={[0.22, 0.6, 0]}>
      <mesh position={[0, -0.12, 0]}>
        <boxGeometry args={[1.5, 1.1, 1.5]} />
        <meshStandardMaterial color={c.body} roughness={0.45} metalness={0.25} />
      </mesh>
      <mesh position={[0, 0.52, 0]}>
        <boxGeometry args={[1.66, 0.32, 1.66]} />
        <meshStandardMaterial color={c.lid} roughness={0.4} metalness={0.35} />
      </mesh>
      {/* Two bands crossing the crate — the thing that makes it read as a
          present rather than a packing case. */}
      <mesh position={[0, -0.1, 0]}>
        <boxGeometry args={[1.56, 1.14, 0.22]} />
        <meshStandardMaterial color={c.ribbon} roughness={0.3} metalness={0.5}
          emissive={c.glow} emissiveIntensity={0.25} />
      </mesh>
      <mesh position={[0, -0.1, 0]}>
        <boxGeometry args={[0.22, 1.14, 1.56]} />
        <meshStandardMaterial color={c.ribbon} roughness={0.3} metalness={0.5}
          emissive={c.glow} emissiveIntensity={0.25} />
      </mesh>
      <mesh position={[0, 0.54, 0]}>
        <boxGeometry args={[1.72, 0.34, 0.24]} />
        <meshStandardMaterial color={c.ribbon} roughness={0.3} metalness={0.5}
          emissive={c.glow} emissiveIntensity={0.3} />
      </mesh>
    </group>
  );
}

/** The spinning box for a tier. `fallback` is what shows while it is out of
 *  view or past the WebGL budget — the tier's own icon, as before. */
export function LootBoxPreview3D({ tone, fallback, priority = false, spin, className }) {
  return (
    <InView fallback={fallback} priority={priority} className={className}>
      <Canvas camera={{ position: [3.1, 2.3, 3.1], fov: 40 }} gl={{ alpha: true }}
        events={safePointerEvents}>
        <ambientLight intensity={1.15} />
        <directionalLight position={[4, 6, 3]} intensity={0.7} />
        <LookAt y={0.1} />
        <LootBoxMesh tone={tone} spin={spin} />
      </Canvas>
    </InView>
  );
}

function CarPreview3D({ skin, fallback, priority }) {
  const rsRef = useRef({ car: { x: 0, z: 0, heading: 0 } });
  return (
    <InView fallback={fallback} priority={priority}>
      <Canvas camera={{ position: [6, 4, 6], fov: 38 }} gl={{ alpha: true }}
        events={safePointerEvents}>
        <ambientLight intensity={1.1} />
        <directionalLight position={[4, 6, 3]} intensity={0.65} />
        <LookAt y={0.7} />
        <CarSpinRig rsRef={rsRef} />
        <Car rsRef={rsRef} skin={skin} />
      </Canvas>
    </InView>
  );
}

// Tumbles the previewed ball around a horizontal axis — the same way it
// actually rolls in-game — so every band of the real texture sweeps past.
function BallSpinRig({ meshRef, speed = 1.4 }) {
  useFrame((_, dt) => { if (meshRef.current) meshRef.current.rotation.x += dt * speed; });
  return null;
}
function BallPreview3D({ skin, fallback, priority }) {
  const meshRef = useRef();
  return (
    <InView fallback={fallback} priority={priority}>
      <Canvas camera={{ position: [0, 0.6, 4], fov: 34 }} gl={{ alpha: true }}
        events={safePointerEvents}>
        <ambientLight intensity={1.1} />
        <directionalLight position={[2, 3, 2]} intensity={0.6} />
        <LookAt />
        <mesh ref={meshRef}>
          <sphereGeometry args={[1, 24, 24]} />
          <meshLambertMaterial {...ballMaterialProps(skin)} />
        </mesh>
        <BallSpinRig meshRef={meshRef} />
      </Canvas>
    </InView>
  );
}

/**
 * ONE lazy entry point for all three, dispatched by `kind`.
 *
 * A single dynamic import means a single chunk and a single Suspense boundary
 * at the call site, instead of three of each that would all resolve to the same
 * Three.js download anyway.
 */
export default function Preview3D({ kind, ...props }) {
  if (kind === 'car') return <CarPreview3D {...props} />;
  if (kind === 'ball') return <BallPreview3D {...props} />;
  return <LootBoxPreview3D {...props} />;
}

