/**
 * ShopPage — spend coins on cosmetics, preview everything before buying, and
 * equip owned items from the Inventory tab. Purchases are validated
 * server-side (exact price, one new item); unique tags are first-come-only
 * via an atomic claim doc.
 */
import { useState, useEffect, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { doc, onSnapshot } from 'firebase/firestore';
import { db, auth } from '../firebase';
import ConfirmModal from '../components/ConfirmModal';
import { SHOP_ITEMS, TYPE_LABELS, EQUIP_SLOTS, TAG_RESELL_PRICE, itemById, purchaseItem, equipItem, resellTag, listenTagClaims } from '../utils/shop';
import { Car } from './games/dailyRacer/DailyRacerScene';
import { ballMaterialProps } from './games/dailyGolf/scene/ballTexture';
import { TRAIL_PREVIEW } from './games/dailyGolf/scene/trailColors';
import { CARD_BACK_CLASSES } from '../components/cardBacks';
import '../components/Cards.css';
import './ShopPage.css';

// The default R3F camera only points at the origin on resize, which these
// fixed-size preview boxes never trigger — aim it explicitly, once.
function LookAt({ x = 0, y = 0, z = 0 }) {
  const { camera } = useThree();
  useEffect(() => { camera.lookAt(x, y, z); }, [camera, x, y, z]);
  return null;
}

/**
 * Mounts its 3D canvas only while scrolled into view, showing the item's
 * emoji as a stand-in otherwise.
 *
 * Every car/ball preview is a live WebGL context, and browsers cap how
 * many can exist at once (~16 in Chrome) — past the cap the oldest are
 * silently dropped and those tiles render blank. With a catalog this size
 * (20+ 3D previews) that limit is easily blown, so canvases are created
 * and torn down as they scroll past instead of all at once. The generous
 * rootMargin means a preview is already spinning by the time it's on
 * screen.
 */
function InView({ fallback, children }) {
  const boxRef = useRef(null);
  // Without IntersectionObserver there's no way to know what's on screen,
  // so start visible and never gate — decided at init, not in an effect.
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === 'undefined');

  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver(
      ([entry]) => setVisible(entry.isIntersecting),
      { rootMargin: '200px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={boxRef} className="shop-prev shop-prev-3d">
      {visible ? children : <span className="shop-prev-idle">{fallback}</span>}
    </div>
  );
}

// Continuously spins the previewed car by driving its heading — Car itself
// re-reads rsRef every frame, so nudging heading here is all it takes.
function CarSpinRig({ rsRef, speed = 1.1 }) {
  useFrame((_, dt) => { rsRef.current.car.heading += dt * speed; });
  return null;
}
function CarPreview3D({ skin, fallback }) {
  const rsRef = useRef({ car: { x: 0, z: 0, heading: 0 } });
  return (
    <InView fallback={fallback}>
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
function BallPreview3D({ skin, fallback }) {
  const meshRef = useRef();
  return (
    <InView fallback={fallback}>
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
function ItemPreview({ item }) {
  if (item.type === 'carSkin') {
    return <CarPreview3D skin={item.id} fallback={item.icon} />;
  }
  if (item.type === 'golfBall') {
    return <BallPreview3D skin={item.id} fallback={item.icon} />;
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
  if (item.type === 'tag') {
    return (
      <div className="shop-prev">
        <span className="shop-name-demo">You <span className="shop-tag-badge">{item.name.toUpperCase()}</span></span>
      </div>
    );
  }
  return <div className="shop-prev">{item.icon}</div>;
}

export default function ShopPage() {
  const user = auth.currentUser;
  const uid = user?.uid;

  const [tab, setTab] = useState('shop'); // shop | inventory
  const [me, setMe] = useState(null);     // my user doc (coins/inventory/equipped)
  const [tagClaims, setTagClaims] = useState({});
  const [confirmItem, setConfirmItem] = useState(null);
  const [resellItem, setResellItem] = useState(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);

  useEffect(() => {
    if (!uid) return;
    return onSnapshot(doc(db, 'users', uid), s => setMe(s.exists() ? s.data() : {}), () => {});
  }, [uid]);

  useEffect(() => listenTagClaims(setTagClaims), []);

  const coins = typeof me?.coins === 'number' ? me.coins : 0;
  const inventory = me?.inventory || [];
  const equipped = me?.equipped || {};

  const showToast = (msg) => { setToast(msg); setTimeout(() => setToast(null), 2200); };

  const doBuy = async (item) => {
    setConfirmItem(null);
    setBusy(true);
    try {
      await purchaseItem(uid, item);
      showToast(`Purchased ${item.name}! Equip it in your Inventory.`);
    } catch (e) {
      console.error('Shop purchase failed:', e);
      showToast(e?.message === 'Not enough coins' ? 'Not enough coins!'
        : e?.message === 'Already owned' ? 'You already own this one!'
        : `Purchase failed${e?.code ? ` (${e.code})` : ''} — it may already be taken.`);
    }
    setBusy(false);
  };

  const doEquip = async (item, unequip) => {
    setBusy(true);
    try { await equipItem(uid, item.type, unequip ? null : item.id); }
    catch (e) { console.error('Equip failed:', e); showToast('Failed to update — check connection.'); }
    setBusy(false);
  };

  const doResell = async (item) => {
    setResellItem(null);
    setBusy(true);
    try {
      await resellTag(uid, item);
      showToast(`Sold ${item.name} for 🪙 ${TAG_RESELL_PRICE.toLocaleString()} — it's back up for grabs.`);
    } catch (e) {
      console.error('Tag resell failed:', e);
      showToast('Sell failed — check connection.');
    }
    setBusy(false);
  };

  const groups = Object.keys(TYPE_LABELS);

  return (
    <div className="shop-page">
      <div className="shop-header">
        <h1>Shop</h1>
        <div className="shop-coins">🪙 <strong>{coins.toLocaleString()}</strong></div>
      </div>

      <div className="shop-tabs">
        <button className={tab === 'shop' ? 'active' : ''} onClick={() => setTab('shop')}>Shop</button>
        <button className={tab === 'inventory' ? 'active' : ''} onClick={() => setTab('inventory')}>
          Inventory{inventory.length > 0 && ` (${inventory.length})`}
        </button>
      </div>

      {tab === 'shop' && groups.map(type => {
        // A unique item claimed by someone else vanishes from the shop
        // entirely — no "SOLD" tease, no owner name for others to see.
        const items = SHOP_ITEMS.filter(i => {
          if (i.type !== type) return false;
          const claimedBy = i.unique ? tagClaims[i.id] : null;
          return !claimedBy || claimedBy === uid;
        });
        if (!items.length) return null;
        return (
          <div key={type} className="shop-group">
            <div className="shop-section-label">{TYPE_LABELS[type]}</div>
            {items.map(item => {
              const owned = inventory.includes(item.id);
              return (
                <div key={item.id} className="shop-card">
                  <ItemPreview item={item} />
                  <div className="shop-card-info">
                    <div className="shop-card-name">{item.name}
                      {item.unique && <span className="shop-unique-chip">1 OF 1</span>}
                    </div>
                    <div className="shop-card-desc">{item.desc}</div>
                  </div>
                  <button
                    className={`shop-buy-btn${owned ? ' owned' : ''}`}
                    disabled={busy || owned || coins < item.price}
                    onClick={() => setConfirmItem(item)}
                  >
                    {owned ? 'Owned' : <>🪙 {item.price.toLocaleString()}</>}
                  </button>
                </div>
              );
            })}
          </div>
        );
      })}

      {tab === 'inventory' && (
        inventory.length === 0 ? (
          <p className="shop-empty">Nothing here yet — grab something from the shop!</p>
        ) : groups.map(type => {
          const items = inventory.map(itemById).filter(i => i && i.type === type);
          if (!items.length) return null;
          return (
            <div key={type} className="shop-group">
              <div className="shop-section-label">{TYPE_LABELS[type]}</div>
              {items.map(item => {
                const isEquipped = equipped[item.type] === item.id;
                const equippable = EQUIP_SLOTS.includes(item.type);
                return (
                  <div key={item.id} className="shop-card">
                    <ItemPreview item={item} />
                    <div className="shop-card-info">
                      <div className="shop-card-name">{item.name}</div>
                      <div className="shop-card-desc">{item.desc}</div>
                    </div>
                    {equippable ? (
                      <div className="shop-card-actions">
                        <button
                          className={`shop-buy-btn${isEquipped ? ' equipped' : ''}`}
                          disabled={busy}
                          onClick={() => doEquip(item, isEquipped)}
                        >
                          {isEquipped ? 'Unequip' : 'Equip'}
                        </button>
                        {item.type === 'tag' && (
                          <button
                            className="shop-sell-btn"
                            disabled={busy}
                            onClick={() => setResellItem(item)}
                          >
                            Sell 🪙 {TAG_RESELL_PRICE.toLocaleString()}
                          </button>
                        )}
                      </div>
                    ) : (
                      <span className="shop-consumable-hint">Ready to use</span>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })
      )}

      {toast && <div className="shop-toast">{toast}</div>}

      {confirmItem && (
        <ConfirmModal
          title={`Buy ${confirmItem.name}?`}
          message={confirmItem.unique
            ? `This one-of-a-kind tag costs ${confirmItem.price.toLocaleString()} coins — once you own it, nobody else ever can.`
            : `This will cost ${confirmItem.price.toLocaleString()} coins.`}
          actions={[
            { label: `Buy for 🪙 ${confirmItem.price.toLocaleString()}`, className: 'golf-btn', onClick: () => doBuy(confirmItem) },
            { label: 'Cancel', className: 'golf-modal-btn', onClick: () => setConfirmItem(null) },
          ]}
        />
      )}

      {resellItem && (
        <ConfirmModal
          title={`Sell ${resellItem.name}?`}
          message={`You'll get 🪙 ${TAG_RESELL_PRICE.toLocaleString()} back, but the tag is gone for good — anyone (including you) can buy it again.`}
          actions={[
            { label: `Sell for 🪙 ${TAG_RESELL_PRICE.toLocaleString()}`, className: 'golf-btn', onClick: () => doResell(resellItem) },
            { label: 'Cancel', className: 'golf-modal-btn', onClick: () => setResellItem(null) },
          ]}
        />
      )}
    </div>
  );
}
