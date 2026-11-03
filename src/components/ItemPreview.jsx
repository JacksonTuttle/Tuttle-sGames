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
import { Suspense } from 'react';
import { lazyRoute } from '../utils/lazyRoute';
import { TRAIL_PREVIEW } from '../pages/games/dailyGolf/scene/trailColors';
import { CARD_BACK_CLASSES } from './cardBacks';
import { boardFor } from '../pages/games/wordHunt/utils/boards';
import Turtle from './Turtle';
import Tiger from './Tiger';
import { isGearSlot } from '../utils/economy/animalGear';
import '../pages/ShopPage.css';
import './cosmetics.css';

/*
 * The WebGL previews, fetched only when one is actually on screen — see
 * ItemPreview3D.jsx for why they are not in this file.
 */
const Preview3D = lazyRoute(() => import('./ItemPreview3D'));

/**
 * A 3D preview with the item's own emoji standing in until it arrives.
 *
 * THE FALLBACK IS THE EMOJI THE TILE WOULD SHOW ANYWAY, not a spinner. These
 * render in grids — a shop shelf is a dozen at once — and a dozen spinners
 * appearing and vanishing is worse than a dozen icons that quietly become
 * models. It is also what InView already shows before a preview wins a WebGL
 * context slot, so the loading state and the queued state look the same
 * instead of introducing a third thing.
 */
function Lazy3D({ kind, fallback, className, ...props }) {
  return (
    <Suspense fallback={
      <div className={className || 'shop-prev shop-prev-3d'}>{fallback}</div>
    }>
      <Preview3D kind={kind} fallback={fallback} className={className} {...props} />
    </Suspense>
  );
}

/** Kept as a named export because LootBoxOpener imports it from here. */
export function LootBoxPreview3D(props) {
  return <Lazy3D kind="lootbox" {...props} />;
}

// Live visual previews — car skins and golf balls render the actual in-game
// mesh/texture spinning in a tiny canvas; everything else is approximated
// in CSS.
export default function ItemPreview({ item, priority = false }) {
  if (item.type === 'carSkin') {
    return <Lazy3D kind="car" skin={item.id} fallback={item.icon} priority={priority} />;
  }
  if (item.type === 'golfBall') {
    return <Lazy3D kind="ball" skin={item.id} fallback={item.icon} priority={priority} />;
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
