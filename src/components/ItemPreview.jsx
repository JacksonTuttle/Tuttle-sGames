/**
 * ItemPreview — what a cosmetic actually looks like, in a tile.
 *
 * Car skins and golf balls render the real in-game mesh spinning in a tiny
 * canvas; everything else is approximated in CSS. Lifted out of ShopPage so
 * the loot-box reveal can use it from anywhere — the challenges card on the
 * Games page opens boxes now too, and a reveal that shows an emoji where the
 * shop shows a spinning car reads as a different, worse prize.
 *
 * The WebGL context budget below is shared across every caller, which is the
 * whole reason this is one module rather than a copy per page.
 */
import { useState, useEffect, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Car } from '../pages/games/dailyRacer/DailyRacerScene';
import { ballMaterialProps } from '../pages/games/dailyGolf/scene/ballTexture';
import { TRAIL_PREVIEW } from '../pages/games/dailyGolf/scene/trailColors';
import { CARD_BACK_CLASSES } from './cardBacks';
import { boardFor } from '../pages/games/wordHunt/utils/boards';
import Turtle from './Turtle';
import Tiger from './Tiger';
import { isGearSlot } from '../utils/economy/animalGear';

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
      <Canvas camera={{ position: [3.1, 2.3, 3.1], fov: 40 }} gl={{ alpha: true }}>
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
      <Canvas camera={{ position: [6, 4, 6], fov: 38 }} gl={{ alpha: true }}>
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
      <Canvas camera={{ position: [0, 0.6, 4], fov: 34 }} gl={{ alpha: true }}>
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

// Live visual previews — car skins and golf balls render the actual in-game
// mesh/texture spinning in a tiny canvas; everything else is approximated
// in CSS.
export default function ItemPreview({ item, priority = false }) {
  if (item.type === 'carSkin') {
    return <CarPreview3D skin={item.id} fallback={item.icon} priority={priority} />;
  }
  if (item.type === 'golfBall') {
    return <BallPreview3D skin={item.id} fallback={item.icon} priority={priority} />;
  }
  if (item.type === 'golfTrail') {
    // Rainbow keeps its bespoke animated class; every other trail draws its
    // real in-game color(s) straight from TRAIL_PREVIEW so the shop can't
    // drift out of sync with the scene as skins are added.
    if (item.id === 'trail_rainbow') {
      return (
        <div className="shop-prev">
          <div className="trail-line trail-rainbow" />
          <div className="trail-ball" />
        </div>
      );
    }
    const stops = TRAIL_PREVIEW[item.id] || ['#ffffff'];
    const gradient = stops.length > 1
      ? `linear-gradient(90deg, ${stops.join(', ')})`
      : `linear-gradient(90deg, transparent, ${stops[0]})`;
    return (
      <div className="shop-prev">
        <div className="trail-line" style={{ background: gradient, boxShadow: `0 0 10px ${stops[stops.length - 1]}` }} />
        <div className="trail-ball" />
      </div>
    );
  }
  if (item.type === 'holeExplosion') {
    // The catalog icon doubles as the burst particle — every explosion
    // skin gets a preview for free as new ones are added.
    return (
      <div className="shop-prev">
        <div className="explode-cup" />
        {[0, 1, 2, 3, 4].map(i => (
          <span key={i} className={`explode-bit bit-${i} ${item.id === 'explode_confetti' ? 'confetti' : ''}`}>{item.icon}</span>
        ))}
      </div>
    );
  }
  if (item.type === 'cardBack') {
    const cls = (CARD_BACK_CLASSES[item.id] || '').trim();
    return (
      <div className="shop-prev">
        <div className={`golf-card face-down ${cls}`} style={{ '--cw': '58px', '--ch': '84px' }} />
      </div>
    );
  }
  if (item.type === 'wordBoard') {
    // A real 2x2 slice of the grid with one tile picked, rather than a colour
    // swatch. The thing a buyer needs to judge is whether the SELECTED tile
    // reads clearly against the resting ones — that is the whole feedback the
    // game gives while you drag — and a swatch cannot show it.
    const b = boardFor(item.id);
    return (
      <div className="shop-prev">
        <div className="shop-board-demo" style={{ background: b.frame, borderColor: b.edge }}>
          {['W', 'O', 'R', 'D'].map((ch, i) => (
            <span key={ch} className="shop-board-tile" style={i === 1
              ? { background: `linear-gradient(180deg, ${b.pickHi}, ${b.pickLo})`, color: b.pickInk }
              : { background: `linear-gradient(180deg, ${b.tileHi}, ${b.tileLo})`, color: b.ink }}>
              {ch}
            </span>
          ))}
        </div>
      </div>
    );
  }
  if (item.type === 'profileBanner') {
    // Previewed as a miniature leaderboard row, which is exactly where it
    // shows up — a swatch would not tell you whether a name stays readable.
    return (
      <div className="shop-prev">
        <div className={`shop-banner-demo pb-banner pb-${item.id}`}>
          <span className="shop-banner-demo-name">You</span>
          <span className="shop-banner-demo-score">12</span>
        </div>
      </div>
    );
  }
  if (item.type === 'profileFrame') {
    // Previewed on a stand-in avatar rather than the buyer's own photo, so
    // the ring reads the same for everyone browsing.
    return (
      <div className="shop-prev">
        <span className={`pa-frame pa-${item.id}`}>
          <div className="golf-player-avatar">🙂</div>
        </span>
      </div>
    );
  }
  if (item.type === 'tag') {
    return (
      <div className="shop-prev">
        <span className="shop-name-demo">You <span className="shop-tag-badge">{item.name.toUpperCase()}</span></span>
      </div>
    );
  }
  // The turtle's and the tiger's kit. Shown ON the animal rather than as an
  // emoji, because that is the entire thing being bought — a hat you cannot see
  // on a head is a name and a price. The real components, not an approximation
  // of them, so the card cannot drift from what you get.
  if (isGearSlot(item.type)) {
    const animal = item.type.startsWith('tiger') ? 'tiger' : 'turtle';
    const equipped = { [item.type]: item.id };
    return (
      <div className="shop-prev shop-prev-gear">
        {animal === 'tiger'
          ? <Tiger coat="amber" mood="idle" size={110} equipped={equipped} />
          : <Turtle color="moss" pattern="plates" mood="idle" size={110} equipped={equipped} />}
      </div>
    );
  }
  return <div className="shop-prev">{item.icon}</div>;
}
