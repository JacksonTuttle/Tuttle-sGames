/**
 * ShopPage — spend coins on cosmetics, preview everything before buying, and
 * equip owned items from the Inventory tab. Purchases are validated
 * server-side (exact price, one new item); unique tags are first-come-only
 * via an atomic claim doc.
 */
import { useState, useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { doc, onSnapshot } from 'firebase/firestore';
import { db, auth } from '../firebase';
import { isGuest } from '../utils/guest';
import { setActiveGame, clearActiveGame } from '../utils/friends';
import GuestUpsell from '../components/GuestUpsell';
import ConfirmModal from '../components/ConfirmModal';
import LoadingDots from '../components/LoadingDots';
import LootBoxOpener from '../components/LootBoxOpener';
import { LOOT_TIERS, openLootBox } from '../utils/lootBox';
import { LOOT_ITEMS } from '../utils/lootItems';
import { arrayUnion, updateDoc } from 'firebase/firestore';
import { isAdmin } from '../utils/admin';
import { freeBoxCount } from '../utils/challengeProgress';
import ChallengeAdmin from '../components/ChallengeAdmin';
import { dailyShopFor, isOnSale, isRotatingType, SHOP_SLOTS_PER_TYPE } from '../utils/dailyShop';
import { todayDateStr } from '../utils/dailyGolf';
import { SHOP_ITEMS, TYPE_LABELS, EQUIP_SLOTS, TAG_RESELL_PRICE, itemById, itemRarity, purchaseItem, equipItem, resellTag, listenTagClaims } from '../utils/shop';
import {
  CUSTOM_TAG_PRICE, CUSTOM_TAG_MAX_LEN, CUSTOM_TAG_RESELL_PRICE, slugify,
  validateTagText, customTagItem, isTagTextAvailable, requestCustomTag,
  listenMyCustomTags, resellCustomTag,
} from '../utils/customTag';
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
function InView({ fallback, priority = false, children }) {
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
    <div ref={boxRef} className="shop-prev shop-prev-3d">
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
function ItemPreview({ item, priority = false }) {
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
  return <div className="shop-prev">{item.icon}</div>;
}

/**
 * The admin-only catalogue view: every cosmetic, grouped by which box it
 * leans towards. Items that predate the loot boxes carry no rarity, so they
 * fall into `base` — they're on the shelves too, just not on any given day.
 * Retries and tags are left out: neither rotates, so both are always visible
 * in their own section.
 */
const ADMIN_COSMETICS = SHOP_ITEMS.filter(i => i.type !== 'tag' && i.type !== 'consumable');
const ADMIN_RARITIES = ['darkmatter', 'legendary', 'rare', 'common', 'base'];
const RARITY_LABEL = { base: 'ORIGINAL' };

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
  const [guestPitch, setGuestPitch] = useState(false);
  // Frozen for the visit, so a midnight rollover mid-browse can't swap the
  // shelf out from under a tap.
  const [shopDate] = useState(todayDateStr);

  // Custom tag: the text box, what we last learned about its availability,
  // and this player's own requests.
  const [tagDraft, setTagDraft] = useState('');
  // The last availability answer, stamped with the text it was about — a
  // result that arrives after you've kept typing must not describe the new
  // text. Storing the slug alongside is also what makes "checking" derivable
  // without setting state inside the effect.
  const [tagCheck, setTagCheck] = useState(null);   // null | { slug, free }
  const [myTagReqs, setMyTagReqs] = useState([]);
  const [customConfirm, setCustomConfirm] = useState(null);

  // Loot boxes: the tier awaiting confirmation, and the already-paid result
  // being opened. `opening` holds both because the opener needs the tier's
  // colours as well as what was inside.
  const [lootConfirm, setLootConfirm] = useState(null);
  const [opening, setOpening] = useState(null);

  // Which category sections are open. Sections start CLOSED so the shop opens
  // as a short list of headings you can scan in one screen instead of ~80
  // cards to scroll past; each header carries its item count so a closed
  // section still tells you what's inside. Remembered per device, so the
  // sections you actually shop in stay open next visit.
  const [openGroups, setOpenGroups] = useState(() => {
    try { return JSON.parse(localStorage.getItem('shopOpenGroups') || '{}'); } catch { return {}; }
  });
  const persistGroups = (next) => {
    setOpenGroups(next);
    try { localStorage.setItem('shopOpenGroups', JSON.stringify(next)); } catch { /* best-effort */ }
  };
  const toggleGroup = (type) => persistGroups({ ...openGroups, [type]: !openGroups[type] });
  // Every collapsible section on the page, not just the catalogue types —
  // "Expand all" that left Loot Boxes shut was reported as broken, and it was.
  const allSections = ['lootBox', ...Object.keys(TYPE_LABELS), 'lootOnly'];
  const setAllGroups = (open) =>
    persistGroups(open ? Object.fromEntries(allSections.map(t => [t, true])) : {});
  const anyOpen = Object.values(openGroups).some(Boolean);

  useEffect(() => {
    if (!uid) return;
    return onSnapshot(doc(db, 'users', uid), s => setMe(s.exists() ? s.data() : {}), () => {});
  }, [uid]);

  useEffect(() => listenTagClaims(setTagClaims), []);

  // Friends see "Shopping" while you're in here. No game key — the shop
  // isn't one, and formatUserStatus reads the status on its own.
  useEffect(() => {
    if (!uid) return undefined;
    setActiveGame(uid, { status: 'shopping' });
    return () => { clearActiveGame(uid); };
  }, [uid]);
  useEffect(() => listenMyCustomTags(uid, setMyTagReqs), [uid]);

  // Admins hold every loot-box exclusive outright, so the whole set can be
  // looked at, equipped and checked without opening boxes until it turns up.
  // Idempotent: once they're all there this writes nothing, and the write
  // lands through the isAdminEmail() clause rather than the loot-box one.
  const grantedRef = useRef(false);
  useEffect(() => {
    if (!uid || !me || grantedRef.current || !isAdmin(auth.currentUser)) return;
    const owned = me.inventory || [];
    const missing = LOOT_ITEMS.map(i => i.id).filter(id => !owned.includes(id));
    if (!missing.length) { grantedRef.current = true; return; }
    grantedRef.current = true;
    updateDoc(doc(db, 'users', uid), { inventory: arrayUnion(...missing) })
      .catch(e => console.error('Admin loot grant failed:', e));
  }, [uid, me]);

  // Guests browse the full catalogue with a zero balance — seeing what's
  // here with no way to buy it is the point, not an oversight.
  const guest = isGuest(auth.currentUser);
  const admin = isAdmin(auth.currentUser);
  const coins = guest ? 0 : (typeof me?.coins === 'number' ? me.coins : 0);
  const inventory = guest ? [] : (me?.inventory || []);
  const equipped = guest ? {} : (me?.equipped || {});

  const showToast = (msg) => { setToast(msg); setTimeout(() => setToast(null), 2200); };

  const doBuy = async (item) => {
    setConfirmItem(null);
    // The shelves only ever render today's five, so this can't be reached by
    // tapping. It's here because the rules can't check the rotation — a
    // shuffle is nothing you can express in a security rule — so the last
    // word on what's buyable today has to be said somewhere, and this is it.
    if (!isOnSale(item, shopDate, claimedTags)) { showToast(`${item.name} isn't in today's shop.`); return; }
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
    const price = item.custom ? CUSTOM_TAG_RESELL_PRICE : TAG_RESELL_PRICE;
    try {
      if (item.custom) await resellCustomTag(uid, item.id);
      else await resellTag(uid, item);
      showToast(`Sold ${item.name} for 🪙 ${price.toLocaleString()} — it's back up for grabs.`);
    } catch (e) {
      console.error('Tag resell failed:', e);
      showToast('Sell failed — check connection.');
    }
    setBusy(false);
  };

  // Availability is advisory — the create is what actually decides, and it
  // decides atomically. This just saves someone spending 50,000 coins to be
  // told the text was gone.
  const tagSlug = slugify(tagDraft);
  const tagError = tagDraft ? validateTagText(tagDraft) : null;
  const pendingReq = myTagReqs.find(r => r.status === 'pending');
  const deniedReqs = myTagReqs.filter(r => r.status === 'denied');

  useEffect(() => {
    if (!tagSlug || validateTagText(tagSlug)) return undefined;
    let live = true;
    const id = setTimeout(async () => {
      const free = await isTagTextAvailable(tagSlug);
      if (live) setTagCheck({ slug: tagSlug, free });
    }, 350);
    return () => { live = false; clearTimeout(id); };
  }, [tagSlug]);

  const checked = tagCheck?.slug === tagSlug ? tagCheck : null;

  const doRequestCustomTag = async () => {
    setCustomConfirm(null);
    setBusy(true);
    try {
      await requestCustomTag(uid, tagSlug, auth.currentUser?.displayName);
      setTagDraft('');
      setTagCheck(null);
      showToast('Sent for approval — your coins are held until it\u2019s reviewed.');
    } catch (e) {
      console.error('Custom tag request failed:', e);
      showToast(e?.message === 'Not enough coins' ? 'Not enough coins!'
        : e?.message?.startsWith('You already have') ? e.message
        : 'That tag was just taken — try another.');
    }
    setBusy(false);
  };

  const doOpenLootBox = async (tier) => {
    setLootConfirm(null);
    setBusy(true);
    try {
      // Pays first, animates second — see openLootBox. Closing the opener
      // early can't cost anyone their reward.
      const result = await openLootBox(uid, tier, { free: !!tier.free });
      setOpening({ tier, result });
    } catch (e) {
      console.error('Loot box open failed:', e);
      showToast(e?.message === 'Not enough coins' ? 'Not enough coins!'
        : `Couldn't open that${e?.code ? ` (${e.code})` : ''} — check connection.`);
    }
    setBusy(false);
  };

  const groups = Object.keys(TYPE_LABELS);

  /**
   * The 1-of-1 tags somebody already holds — out of circulation, so out of
   * the rotation pool. Yours included: a tag you own is in your inventory,
   * and leaving it on the shelf as a permanent "Owned" card would spend one
   * of the five slots on something nobody can buy.
   *
   * Rebuilt every render, and that's fine: the rotation caches its years of
   * shelves against the CONTENTS of this set, not its identity, so a fresh
   * Set with the same ids hits the same entry. Sixteen strings into a Set is
   * nothing; memoising it would only move the same work behind a hook.
   */
  const claimedTags = new Set(Object.keys(tagClaims));

  return (
    <div className="shop-page">
      <div className="shop-header">
        <h1>Shop</h1>
        <div className="shop-coins">🪙 <strong>{coins.toLocaleString()}</strong></div>
      </div>

      {guest && (
        <div className="guest-banner">
          <span>Browsing as a guest — you have no coins to spend.</span>
          <button className="guest-banner-cta" onClick={() => setGuestPitch(true)}>
            Create Free Account
          </button>
        </div>
      )}

      {guestPitch && (
        <div className="games-bonus-overlay" onClick={() => setGuestPitch(false)}>
          <div onClick={(e) => e.stopPropagation()}>
            <GuestUpsell capability="shopBuy" onDismiss={() => setGuestPitch(false)} />
          </div>
        </div>
      )}

      <div className="shop-tabs">
        <button className={tab === 'shop' ? 'active' : ''} onClick={() => setTab('shop')}>Shop</button>
        <button className={tab === 'inventory' ? 'active' : ''} onClick={() => setTab('inventory')}>
          Inventory{inventory.length > 0 && ` (${inventory.length})`}
        </button>
        <button
          className="shop-expand-all"
          onClick={() => setAllGroups(!anyOpen)}
          title={anyOpen ? 'Collapse every section' : 'Open every section'}
        >
          {anyOpen ? 'Collapse all' : 'Expand all'}
        </button>
      </div>

      {tab === 'shop' && (
        <div className="shop-rotation-note">
          <strong>{SHOP_SLOTS_PER_TYPE} of each kind, new every day.</strong>
          {' '}The cosmetic shelves change at midnight Central, and nothing
          repeats two days running. Loot boxes never rotate out — they're here
          every day, and they can drop anything in the game.
        </div>
      )}

      {/* The boxes are stock, not stock-in-trade: they sit outside the daily
          rotation entirely and are on sale every day, for good. They're the
          only route to anything that isn't on today's shelves, so a day
          without them would be a day with most of the catalogue unreachable. */}
      {tab === 'shop' && (
        <div className="shop-group">
          <button
            className="shop-section-toggle"
            onClick={() => toggleGroup('lootBox')}
            aria-expanded={!!openGroups.lootBox}
          >
            <span className="shop-section-label">Loot Boxes</span>
            <span className="shop-always-chip">ALWAYS HERE</span>
            <span className="shop-section-count">{LOOT_TIERS.length}</span>
            {openGroups.lootBox ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </button>
          {openGroups.lootBox && LOOT_TIERS.map(tier => (
            <div key={tier.id} className={`shop-card lb-card-${tier.tone}`}>
              <div className={`shop-prev lb-prev lb-${tier.tone}`}>{tier.icon}</div>
              <div className="shop-card-info">
                <div className="shop-card-name">
                  {tier.name}
                  <span className={`lb-tier-chip lb-${tier.tone}`}>
                    {tier.tone.toUpperCase()}
                  </span>
                </div>
                <div className="shop-card-desc">
                  {tier.desc} Coins or an item — one you already own is sold
                  back at its shop price.
                </div>
              </div>
              {freeBoxCount(me?.freeBoxes, tier.id) > 0 ? (
                // A box won from a challenge opens for nothing. Shown instead
                // of the price, not beside it, so there's no way to spend
                // coins on a box you've already been given.
                <button
                  className="shop-buy-btn shop-free-btn"
                  disabled={guest || busy}
                  onClick={() => setLootConfirm({ ...tier, free: true })}
                >
                  FREE ×{freeBoxCount(me?.freeBoxes, tier.id)}
                </button>
              ) : (
                <button
                  className="shop-buy-btn"
                  disabled={guest || busy || coins < tier.price}
                  onClick={() => setLootConfirm(tier)}
                >
                  🪙 {tier.price.toLocaleString()}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {tab === 'shop' && groups.map(type => {
        // Rotating types show today's five; retries show everything.
        // `lootOnly` is the never-in-the-shop flag and only Dark Matter has it.
        //
        // Claimed tags are handed to the rotation rather than filtered out of
        // its answer. A claimed 1-of-1 isn't off today's shelf, it's gone, so
        // it has to leave the pool — filtering afterwards would show three
        // tags on a day whose five happened to include two claimed ones, and
        // the shelf would thin out while unclaimed tags waited their turn.
        const items = isRotatingType(type)
          ? dailyShopFor(type, shopDate, claimedTags)
          : SHOP_ITEMS.filter(i => i.type === type && !i.lootOnly);
        // Tags always show a section even when every catalogue one is taken —
        // the make-your-own card lives there and is never sold out.
        const isTagGroup = type === 'tag';
        if (!items.length && !isTagGroup) return null;
        return (
          <div key={type} className="shop-group">
            <button
              className="shop-section-toggle"
              onClick={() => toggleGroup(type)}
              aria-expanded={!!openGroups[type]}
            >
              <span className="shop-section-label">{TYPE_LABELS[type]}</span>
              {isRotatingType(type) && <span className="shop-rotating-chip">TODAY</span>}
              <span className="shop-section-count">{items.length + (isTagGroup ? 1 : 0)}</span>
              {openGroups[type] ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </button>
            {openGroups[type] && isTagGroup && (
              <div className="shop-card shop-custom-tag">
                <div className="shop-prev">
                  <span className="shop-name-demo">
                    You <span className="shop-tag-badge">{tagSlug ? tagSlug.toUpperCase() : 'YOURS'}</span>
                  </span>
                </div>
                <div className="shop-card-info">
                  <div className="shop-card-name">
                    Make Your Own<span className="shop-unique-chip">1 OF 1</span>
                  </div>
                  <div className="shop-card-desc">
                    Up to {CUSTOM_TAG_MAX_LEN} letters or numbers, yours alone once it's approved.
                    An admin reads it first — if it's turned down you get every coin back.
                  </div>

                  {pendingReq ? (
                    <div className="shop-tag-status pending">
                      <strong>{pendingReq.slug.toUpperCase()}</strong> is waiting for approval.
                      Your 🪙 {(pendingReq.price || CUSTOM_TAG_PRICE).toLocaleString()} is held
                      until it's reviewed, and refunded in full if it's turned down.
                    </div>
                  ) : (
                    <>
                      <div className="shop-tag-entry">
                        <input
                          className="shop-tag-input"
                          value={tagDraft}
                          maxLength={CUSTOM_TAG_MAX_LEN}
                          placeholder="yourtag"
                          disabled={guest || busy}
                          onChange={(e) => setTagDraft(e.target.value)}
                          aria-label="Your custom tag"
                        />
                        <button
                          className="shop-buy-btn"
                          disabled={guest || busy || !tagSlug || !!tagError
                            || !checked?.free || coins < CUSTOM_TAG_PRICE}
                          onClick={() => setCustomConfirm(tagSlug)}
                        >
                          🪙 {CUSTOM_TAG_PRICE.toLocaleString()}
                        </button>
                      </div>
                      <div className="shop-tag-status">
                        {tagError ? tagError
                          : !tagSlug ? `${CUSTOM_TAG_MAX_LEN} characters max.`
                          : !checked ? <LoadingDots label="Checking" />
                          : !checked.free ? 'Already taken — try another.'
                          : `${tagSlug.toUpperCase()} is free.`}
                      </div>
                    </>
                  )}

                  {deniedReqs.map(r => (
                    <div key={r.slug} className="shop-tag-status denied">
                      <strong>{r.slug.toUpperCase()}</strong> wasn't approved — you were
                      refunded 🪙 {(r.price || CUSTOM_TAG_PRICE).toLocaleString()}.
                      {r.reason ? ` (${r.reason})` : ''}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {openGroups[type] && items.map(item => {
              const owned = inventory.includes(item.id);
              const rarity = itemRarity(item);
              return (
                <div key={item.id} className={`shop-card${rarity ? ` lb-card-${rarity.tone}` : ''}`}>
                  <ItemPreview item={item} />
                  <div className="shop-card-info">
                    <div className="shop-card-name">{item.name}
                      {rarity && (
                        <span className={`lb-tier-chip lb-${rarity.tone}`}>{rarity.label}</span>
                      )}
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

      {/* ── ADMIN: the whole cosmetic set, all in one place ──
          Nobody else can see this. With the shop on a daily rotation there's
          no other screen that shows everything at once — the shelves are five
          of each kind and the rest is waiting its turn — so this is where the
          set can be looked at, every one with its real preview, without
          waiting for its day or opening boxes until it turns up. Nothing here
          is buyable. */}
      {tab === 'shop' && admin && <ChallengeAdmin />}

      {tab === 'shop' && admin && (
        <div className="shop-group">
          <button
            className="shop-section-toggle"
            onClick={() => toggleGroup('lootOnly')}
            aria-expanded={!!openGroups.lootOnly}
          >
            <span className="shop-section-label">Admin — Every Cosmetic</span>
            <span className="shop-section-count">{ADMIN_COSMETICS.length}</span>
            {openGroups.lootOnly ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </button>
          {openGroups.lootOnly && ADMIN_RARITIES.map(rarity => {
            const items = ADMIN_COSMETICS.filter(i => (i.rarity || 'base') === rarity);
            return (
              <div key={rarity}>
                <div className="shop-loot-rarity-head">
                  <span className={`lb-tier-chip lb-${rarity}`}>
                    {RARITY_LABEL[rarity] || rarity.toUpperCase()}
                  </span>
                  <span>{items.length} item{items.length === 1 ? '' : 's'}</span>
                </div>
                {items.map(item => {
                  const owned = inventory.includes(item.id);
                  return (
                    <div key={item.id} className={`shop-card lb-card-${rarity}`}>
                      <ItemPreview item={item} />
                      <div className="shop-card-info">
                        <div className="shop-card-name">
                          {item.name}
                          <span className={`lb-tier-chip lb-${rarity}`}>{TYPE_LABELS[item.type]}</span>
                        </div>
                        <div className="shop-card-desc">{item.desc}</div>
                      </div>
                      <span className="shop-consumable-hint">
                        {owned ? 'Owned' : `🪙 ${item.price.toLocaleString()}`}
                      </span>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}

      {tab === 'inventory' && (
        inventory.length === 0 ? (
          <p className="shop-empty">Nothing here yet — grab something from the shop!</p>
        ) : groups.map(type => {
          // itemById only knows the catalogue — a custom tag's card is built
          // from its own id, which carries the text.
          const items = inventory
            .map(id => itemById(id) || customTagItem(id))
            .filter(i => i && i.type === type);
          if (!items.length) return null;
          return (
            <div key={type} className="shop-group">
              <button
                className="shop-section-toggle"
                onClick={() => toggleGroup(type)}
                aria-expanded={!!openGroups[type]}
              >
                <span className="shop-section-label">{TYPE_LABELS[type]}</span>
                <span className="shop-section-count">{items.length}</span>
                {openGroups[type] ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
              </button>
              {openGroups[type] && items.map(item => {
                const isEquipped = equipped[item.type] === item.id;
                const equippable = EQUIP_SLOTS.includes(item.type);
                // Owning a Mythic should look like owning a Mythic — the
                // inventory is where you go to admire the thing you chased.
                const rarity = itemRarity(item);
                return (
                  <div key={item.id} className={`shop-card${rarity ? ` lb-card-${rarity.tone}` : ''}`}>
                    <ItemPreview item={item} />
                    <div className="shop-card-info">
                      <div className="shop-card-name">{item.name}
                        {rarity && (
                          <span className={`lb-tier-chip lb-${rarity.tone}`}>{rarity.label}</span>
                        )}
                      </div>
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
                            Sell 🪙 {(item.custom ? CUSTOM_TAG_RESELL_PRICE : TAG_RESELL_PRICE).toLocaleString()}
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

      {lootConfirm && (
        <ConfirmModal
          title={`Open a ${lootConfirm.name}?`}
          message={`${lootConfirm.free ? 'Won from a challenge — free to open.' : `${lootConfirm.price.toLocaleString()} coins for one box.`} The reward is `
            + `anywhere from ${lootConfirm.min.toLocaleString()} to `
            + `${lootConfirm.max.toLocaleString()} — usually an item worth about that much. `
            + `Rarely, any box can drop anything, however dear. `
            + `On average a box pays back less than it costs.`}
          actions={[
            { label: lootConfirm.free ? 'Open it' : `Open for 🪙 ${lootConfirm.price.toLocaleString()}`, className: 'golf-btn', onClick: () => doOpenLootBox(lootConfirm) },
            { label: 'Cancel', className: 'golf-modal-btn', onClick: () => setLootConfirm(null) },
          ]}
        />
      )}

      {opening && (
        <LootBoxOpener
          tier={opening.tier}
          result={opening.result}
          /* The shop's own preview, so you see the car spin rather than an
             emoji. Passed in rather than imported by the opener — it lives
             in this file, which imports the opener. */
          preview={opening.result.item
            ? <ItemPreview item={opening.result.item} priority />
            : null}
          previews={opening.result.items
            ? opening.result.items.map(i => <ItemPreview key={i.id} item={i} priority />)
            : null}
          onClose={() => setOpening(null)}
        />
      )}

      {customConfirm && (
        <ConfirmModal
          title={`Request "${customConfirm.toUpperCase()}"?`}
          message={`${CUSTOM_TAG_PRICE.toLocaleString()} coins leave your balance now and the text is `
            + `claimed so nobody else can request it. An admin reads it before you can wear it — `
            + `if it's turned down you get all ${CUSTOM_TAG_PRICE.toLocaleString()} back. `
            + `Approved, it's yours alone for good.`}
          actions={[
            { label: `Request for 🪙 ${CUSTOM_TAG_PRICE.toLocaleString()}`, className: 'golf-btn', onClick: doRequestCustomTag },
            { label: 'Cancel', className: 'golf-modal-btn', onClick: () => setCustomConfirm(null) },
          ]}
        />
      )}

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

      {resellItem && (() => {
        const back = resellItem.custom ? CUSTOM_TAG_RESELL_PRICE : TAG_RESELL_PRICE;
        return (
          <ConfirmModal
            title={`Sell ${resellItem.name}?`}
            message={resellItem.custom
              ? `You'll get 🪙 ${back.toLocaleString()} of the ${CUSTOM_TAG_PRICE.toLocaleString()} back, `
                + `and the text goes back on the shelf — anyone can claim it, including you. `
                + `Whoever does pays full price and waits for approval again.`
              : `You'll get 🪙 ${back.toLocaleString()} back, but the tag is gone for good — anyone (including you) can buy it again.`}
            actions={[
              { label: `Sell for 🪙 ${back.toLocaleString()}`, className: 'golf-btn', onClick: () => doResell(resellItem) },
              { label: 'Cancel', className: 'golf-modal-btn', onClick: () => setResellItem(null) },
            ]}
          />
        );
      })()}
    </div>
  );
}
