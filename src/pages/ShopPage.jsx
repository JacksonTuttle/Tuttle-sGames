/**
 * ShopPage — spend coins on cosmetics, preview everything before buying, and
 * equip owned items from the Inventory tab. Purchases are validated
 * server-side (exact price, one new item); unique tags are first-come-only
 * via an atomic claim doc.
 */
import { useState, useEffect, useRef } from 'react';
import { logClientError } from '../utils/errorLog';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db, auth } from '../firebase';
import { isGuest } from '../utils/social/guest';
import { setActiveGame, clearActiveGame } from '../utils/social/friends';
import GuestUpsell from '../components/GuestUpsell';
import ConfirmModal from '../components/ConfirmModal';
import LoadingDots from '../components/LoadingDots';
import LootBoxOpener from '../components/LootBoxOpener';
import { LOOT_TIERS, openLootBox, lootTierProgress } from '../utils/economy/lootBox';
import { LOOT_ITEMS, LOOT_RARITY_COUNTS } from '../utils/economy/lootItems';
import { arrayUnion, updateDoc } from 'firebase/firestore';
import { isAdmin } from '../utils/social/admin';
import { freeBoxCount } from '../utils/daily/challengeProgress';
import ChallengeAdmin from '../components/ChallengeAdmin';
import Marketplace from '../components/Marketplace';
import { fetchMyListedItemIds } from '../utils/economy/escrow';
import ItemPreview, { LootBoxPreview3D } from '../components/ItemPreview';
import { dailyShopFor, isOnSale, isRotatingType, SHOP_SLOTS_PER_TYPE } from '../utils/economy/dailyShop';
import { todayDateStr } from '../utils/golf/dailyGolf';
import { SHOP_ITEMS, TYPE_LABELS, EQUIP_SLOTS, TAG_RESELL_PRICE, itemById, itemRarity, tagsHeld, purchaseItem, equipItem, resellTag, sellItemBack, sellBackPrice, canSellBack, listenTagClaims } from '../utils/economy/shop';
import {
  CUSTOM_TAG_PRICE, CUSTOM_TAG_MAX_LEN, CUSTOM_TAG_RESELL_PRICE, slugify,
  validateTagText, customTagItem, isTagTextAvailable, requestCustomTag,
  listenMyCustomTags, resellCustomTag,
} from '../utils/economy/customTag';
import './css/GamesPage.css';
import '../components/Cards.css';
import './ShopPage.css';

import EasterEggPrize from '../components/EasterEggPrize';
import { noteEggStep } from '../utils/easterEgg';
import Coin from '../components/Coin';
import { coinText } from '../utils/coinText';
/**
 * The admin-only catalogue view: every cosmetic, grouped by which box it
 * leans towards. Items that predate the loot boxes carry no rarity, so they
 * fall into `base` — they're on the shelves too, just not on any given day.
 * Retries and tags are left out: neither rotates, so both are always visible
 * in their own section.
 */
const ADMIN_COSMETICS = SHOP_ITEMS.filter(i => i.type !== 'tag' && i.type !== 'consumable');

/**
 * Rarest first, DERIVED from the catalogue rather than typed out. A hardcoded
 * list is how the Eternal pair went missing from this view on the day it
 * shipped: the header still counted them, but no section claimed them, so the
 * two rarest items in the game were the only two an admin couldn't look at.
 * Anything carrying a rarity this order doesn't know still gets its own
 * section, at the end, instead of vanishing.
 */
const RARITY_ORDER = [...Object.keys(LOOT_RARITY_COUNTS)].reverse();
const rarityRank = (r) => {
  const i = RARITY_ORDER.indexOf(r);
  return i < 0 ? RARITY_ORDER.length : i;
};
const ADMIN_RARITIES = [...new Set(ADMIN_COSMETICS.map(i => i.rarity || 'base'))]
  .sort((a, b) => rarityRank(a) - rarityRank(b));
const RARITY_LABEL = { base: 'ORIGINAL' };

export default function ShopPage() {
  const user = auth.currentUser;
  const uid = user?.uid;

  const [tab, setTab] = useState('shop'); // shop | inventory | market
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
    grantedRef.current = true;
    (async () => {
      // ANYTHING LISTED IS NOT MISSING — IT IS ESCROWED.
      //
      // Listing an item removes it from the inventory; that is the whole
      // design, and it is what makes a listing safe. This grant used to see
      // the gap and fill it, handing the seller back something they had
      // already put up for sale. The seller then looked, to the rules, like
      // somebody trying to sell a copy of a thing they still owned — which
      // mktEscrowed() refuses — so every buy of that listing failed with
      // "Missing or insufficient permissions" and no way to tell why.
      const listed = await fetchMyListedItemIds(uid);
      if (listed === null) return;   // couldn't read them: grant nothing
      const owned = me.inventory || [];
      const missing = LOOT_ITEMS.map(i => i.id)
        .filter(id => !owned.includes(id) && !listed.includes(id));
      if (!missing.length) return;
      try {
        await updateDoc(doc(db, 'users', uid), { inventory: arrayUnion(...missing) });
      } catch (e) {
        console.error('Admin loot grant failed:', e);
      }
    })();
  }, [uid, me]);

  // Guests browse the full catalogue with a zero balance — seeing what's
  // here with no way to buy it is the point, not an oversight.
  const guest = isGuest(auth.currentUser);
  const admin = isAdmin(auth.currentUser);
  const coins = guest ? 0 : (typeof me?.coins === 'number' ? me.coins : 0);
  const inventory = guest ? [] : (me?.inventory || []);
  const equipped = guest ? {} : (me?.equipped || {});
  // A tag is a name rather than a look, so it is the one cosmetic you may
  // only hold one of — see tagsHeld and isValidShopPurchase.
  const heldTags = tagsHeld(inventory);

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
      // A message with no Firebase `code` on it was thrown by our own checks
      // and is already written for a player to read — the one-tag rule and the
      // escrow rule both explain what to do next, and both used to be
      // flattened into "Purchase failed".
      showToast(e?.message === 'Not enough coins' ? 'Not enough coins!'
        : e?.message === 'Already owned' ? 'You already own this one!'
        : (!e?.code && e?.message) ? e.message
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

  /**
   * What the shop pays for a given item, in ONE place.
   *
   * The button, the confirmation and the write all read this. Three copies of
   * "is it a tag, and if so which kind" is how a button comes to promise one
   * number while the write sends another — and the rule refuses the mismatch,
   * so the player sees a failure rather than a price.
   */
  const sellPriceOf = (item) => (
    item.custom ? CUSTOM_TAG_RESELL_PRICE
      : item.type === 'tag' ? TAG_RESELL_PRICE
        : sellBackPrice(item));

  const doResell = async (item) => {
    setResellItem(null);
    setBusy(true);
    const price = sellPriceOf(item);
    try {
      if (item.custom) await resellCustomTag(uid, item.id);
      else if (item.type === 'tag') await resellTag(uid, item);
      else await sellItemBack(uid, item);
      showToast(item.type === 'tag'
        ? `Sold ${item.name} for 🪙 ${price.toLocaleString()} — it's back up for grabs.`
        : `Sold ${item.name} for 🪙 ${price.toLocaleString()}.`);
    } catch (e) {
      console.error('Resell failed:', e);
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
      // Written down. A refused open used to leave nothing but a toast, so
      // "people can't buy uncommon boxes" arrived by word of mouth days after
      // the rule fell out of step with the price.
      if (e?.message !== 'Not enough coins') logClientError({ error: e, where: `loot-open:${tier.id}` });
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
        {/*
          * Step three of the easter egg starts here — five taps on the
          * balance.
          *
          * A REAL <button>, AND IT USED TO BE A <div>. "I am unable to
          * complete the last step." Every other tap in the eighteen is a
          * native button — the roulette dealer voice, the four Friends
          * sub-tabs, Inventory, Expand/Collapse all — and this was the single
          * exception, sitting at tap one of step three, which is exactly
          * where it stalled.
          *
          * iOS Safari does not turn a tap on a plain, non-interactive element
          * into a click event unless it looks clickable, and React delegates
          * its listeners to the root container, so a click that is never
          * dispatched never reaches the handler. The pill was dead to touch
          * on an iPhone while working perfectly in jsdom (which dispatches
          * straight at the node) and in headless Chromium (no such
          * heuristic). Nothing this repo can run was able to see it.
          *
          * The old comment here argued for the div on the grounds that "a
          * hidden tap target must not cost it a pixel". That is still true
          * and is now the stylesheet's job: .shop-coins resets the button
          * chrome, and phone-diff proves the shop is pixel-identical.
          * `cursor: pointer` is in there too, belt and braces — it satisfies
          * the same Safari heuristic on its own and costs nothing on a device
          * with no cursor.
          */}
        <button
          type="button"
          className="shop-coins"
          onClick={() => noteEggStep('shop:coins')}
        >
          <Coin /> <strong>{coins.toLocaleString()}</strong>
        </button>
      </div>
      <EasterEggPrize />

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
        <button
          className={tab === 'inventory' ? 'active' : ''}
          onClick={() => { setTab('inventory'); noteEggStep('shop:inventory'); }}
        >
          Inventory{inventory.length > 0 && ` (${inventory.length})`}
        </button>
        <button className={tab === 'market' ? 'active' : ''} onClick={() => setTab('market')}>
          Market
        </button>
        {tab !== 'market' && (
          <button
            className="shop-expand-all"
            /* The egg's last two shop taps are both this button, and the token
               is the same whichever way it is pointing — see EGG_SEQUENCE.
               Keying it off `anyOpen` made the egg unfindable for anybody who
               had left a section open, which after one attempt was everybody. */
            onClick={() => { setAllGroups(!anyOpen); noteEggStep('shop:sections'); }}
            title={anyOpen ? 'Collapse every section' : 'Open every section'}
          >
            {anyOpen ? 'Collapse all' : 'Expand all'}
          </button>
        )}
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
          {openGroups.lootBox && LOOT_TIERS.map(tier => {
            // How much of this box's collection you hold. Shown on the card
            // because "I keep getting duplicates" is usually invisible
            // progress: a box only ever holds so many items, and once you
            // have them all every open repeats by necessity. Better to see
            // 24/25 coming than to find out one box at a time.
            const prog = lootTierProgress(tier, inventory);
            return (
            <div key={tier.id} className={`shop-card lb-card-${tier.tone}`}>
              <LootBoxPreview3D
                tone={tier.tone}
                fallback={tier.icon}
                className={`shop-prev shop-prev-3d lb-prev lb-${tier.tone}`}
              />
              <div className="shop-card-info">
                <div className="shop-card-name">
                  {tier.name}
                  <span className={`lb-tier-chip lb-${tier.tone}`}>
                    {tier.tone.toUpperCase()}
                  </span>
                </div>
                <div className="shop-card-desc">
                  {tier.desc} Always an item, never coins — and it gives you something
                  you don&apos;t own wherever it possibly can.
                </div>
                {!guest && prog.total > 0 && (
                  <div className={`lb-progress${prog.complete ? ' lb-complete' : ''}`}>
                    {prog.complete
                      ? `You own all ${prog.total} — every open now repeats one`
                      : `Collected ${prog.held} of ${prog.total}`}
                  </div>
                )}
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
                  <Coin /> {tier.price.toLocaleString()}
                </button>
              )}
            </div>
            );
          })}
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
                      Your <Coin /> {(pendingReq.price || CUSTOM_TAG_PRICE).toLocaleString()} is held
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
                            || heldTags.length > 0
                            || !checked?.free || coins < CUSTOM_TAG_PRICE}
                          onClick={() => setCustomConfirm(tagSlug)}
                        >
                          {heldTags.length > 0
                            ? 'Sell yours first'
                            : <><Coin /> {CUSTOM_TAG_PRICE.toLocaleString()}</>}
                        </button>
                      </div>
                      <div className="shop-tag-status">
                        {heldTags.length > 0
                          ? 'You can only own one tag at a time — sell the one you have first.'
                          : tagError ? tagError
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
                      refunded <Coin /> {(r.price || CUSTOM_TAG_PRICE).toLocaleString()}.
                      {r.reason ? ` (${r.reason})` : ''}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {openGroups[type] && items.map(item => {
              const owned = inventory.includes(item.id);
              const rarity = itemRarity(item);
              // One tag at a time. Saying so on the button beats letting the
              // tap through to an error — the reason is a rule, not a fault.
              const tagBlocked = item.type === 'tag' && !owned && heldTags.length > 0;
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
                    disabled={busy || owned || tagBlocked || coins < item.price}
                    title={tagBlocked ? 'Sell your current tag first — one at a time' : undefined}
                    onClick={() => setConfirmItem(item)}
                  >
                    {owned ? 'Owned'
                      : tagBlocked ? 'Sell yours first'
                        : <><Coin /> {item.price.toLocaleString()}</>}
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
                        {coinText(owned ? 'Owned' : `🪙 ${item.price.toLocaleString()}`)}
                      </span>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}

      {tab === 'market' && <Marketplace uid={uid} me={me} onToast={showToast} />}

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
                        {/* SELL IS ON EVERY OWNED COSMETIC NOW, not only tags.
                            Tags keep their own flat price and their own path,
                            because a tag is 1-of-1 and selling it has to
                            release the claim document that says who holds it.
                            Everything else goes back for half of what it cost.

                            EXCEPT THE DEEP END, which is final sale and says
                            so rather than offering a button the rule refuses.
                            A PERMISSION_DENIED on the most expensive thing
                            somebody owns reads as the app being broken, and
                            the reason it is refused is not something a player
                            could ever guess — see SELL_BACK_MAX_PRICE. */}
                        {item.type === 'tag' || canSellBack(item) ? (
                          <button
                            className="shop-sell-btn"
                            disabled={busy}
                            onClick={() => setResellItem(item)}
                          >
                            Sell <Coin /> {sellPriceOf(item).toLocaleString()}
                          </button>
                        ) : (
                          <span className="shop-final-sale">Final sale</span>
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

      {toast && <div className="shop-toast">{coinText(toast)}</div>}

      {lootConfirm && (
        <ConfirmModal
          title={`Open a ${lootConfirm.name}?`}
          message={(lootTierProgress(lootConfirm, inventory).complete
            ? `You already own all ${lootTierProgress(lootConfirm, inventory).total} items this box can give, so `
              + `this one WILL be a duplicate — sold back at its shop price, never more than the `
              + `box costs. A dearer box has things you're missing. `
            : '')
            + `${lootConfirm.free ? 'Won from a challenge — free to open.' : `${lootConfirm.price.toLocaleString()} coins for one box.`} The reward is `
            + `anywhere from ${lootConfirm.min.toLocaleString()} to `
            + `${lootConfirm.max.toLocaleString()} — usually an item worth about that much, `
            + `and one you don't own wherever it possibly can. `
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
        const back = sellPriceOf(resellItem);
        return (
          <ConfirmModal
            title={`Sell ${resellItem.name}?`}
            message={resellItem.custom
              ? `You'll get 🪙 ${back.toLocaleString()} of the ${CUSTOM_TAG_PRICE.toLocaleString()} back, `
                + `and the text goes back on the shelf — anyone can claim it, including you. `
                + `Whoever does pays full price and waits for approval again.`
              : resellItem.type === 'tag'
                ? `You'll get 🪙 ${back.toLocaleString()} back, but the tag is gone for good — anyone (including you) can buy it again.`
                // The full price is stated next to the refund on purpose. Half
                // is only obviously half if you can see what it was.
                : `You'll get 🪙 ${back.toLocaleString()} back — half of the `
                  + `🪙 ${resellItem.price.toLocaleString()} it cost. Buying it again costs full price.`}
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
