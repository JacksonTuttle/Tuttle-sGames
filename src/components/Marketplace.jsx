/**
 * Marketplace — the Shop's third tab: players selling and trading to each
 * other. The trust model and why it is shaped this way live in the header of
 * src/utils/marketplace.js; this file is the surface.
 *
 * The one thing worth knowing here: a listed item has LEFT your inventory. So
 * "My listings" is not a view of items you own — it is where those items are.
 * Every screen below says so somewhere, because a player who thinks an item
 * vanished will not go looking for it in a sale they made.
 */
import { useState, useEffect, useMemo, useRef } from 'react';
import { auth } from '../firebase';
import { isAdmin } from '../utils/social/admin';
import { isGuest } from '../utils/social/guest';
import { SHOP_ITEMS, itemById, itemRarity, TYPE_LABELS } from '../utils/economy/shop';
import ItemPreview from './ItemPreview';
import ConfirmModal from './ConfirmModal';
import {
  MARKET_MIN_PRICE, MARKET_MAX_PRICE, listenListings, listForCoins, listForTrade,
  buyListing, takeTrade, cancelListing, collectAllSales, adminRemoveListing,
  sellableInventory, listingItem,
} from '../utils/economy/marketplace';
import './Marketplace.css';

import { coinText } from '../utils/coinText';
const coins = (n) => `🪙 ${Number(n || 0).toLocaleString()}`;

/** Everything a trade can ask for — the same exclusion as listing: no tags,
 *  because their ownership lives outside the inventory array. */
const ALL_TRADEABLE = SHOP_ITEMS.filter(i => i.type !== 'tag');
const TRADE_TYPES = [...new Set(ALL_TRADEABLE.map(i => i.type))];

/**
 * One row in a picker: the item as it actually looks, not its catalogue emoji.
 *
 * ItemPreview is the same component the shelves and the inventory use, so a
 * car is the car, a trail is the trail, and a ring is drawn on a face. It
 * lazy-loads the 3D ones and holds them to a budget of eight live at once, so
 * a long inventory scrolls without melting the phone — everything past the
 * budget falls back to the icon on its own.
 */
function PickerRow({ item, onPick }) {
  return (
    <button className="mk-picker-row" onClick={() => onPick(item)}>
      <span className="mk-picker-prev"><ItemPreview item={item} /></span>
      <span className="mk-picker-name">{item.name}</span>
      <span className="mk-dim">{TYPE_LABELS[item.type] || item.type}</span>
    </button>
  );
}

/** One listing, however it's being used — browsing, or looking at your own. */
function ListingCard({ listing, children, note }) {
  const item = listingItem(listing.itemId);
  const rarity = itemRarity(item);
  const want = listing.kind === 'trade' ? listingItem(listing.wantItemId) : null;
  return (
    <div className={`shop-card mk-card${rarity ? ` lb-card-${rarity.tone}` : ''}`}>
      <ItemPreview item={item} />
      <div className="shop-card-info">
        <div className="shop-card-name">
          {item.name}
          {rarity && <span className={`lb-tier-chip lb-${rarity.tone}`}>{rarity.label}</span>}
        </div>
        <div className="mk-ask">
          {want
            ? <>Wants <strong>{want.name}</strong> <span className="mk-dim">({TYPE_LABELS[want.type] || 'item'})</span></>
            : <strong>{coinText(coins(listing.price))}</strong>}
        </div>
        <div className="mk-seller">
          from {listing.sellerName || 'Someone'}
          {item.price > 0 && listing.kind === 'coins' && (
            <span className="mk-dim"> · shop price {coinText(coins(item.price))}</span>
          )}
        </div>
        {note && <div className="mk-note">{note}</div>}
      </div>
      <div className="mk-actions">{children}</div>
    </div>
  );
}

export default function Marketplace({ uid, me, onToast }) {
  const [listings, setListings] = useState([]);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [sellItem, setSellItem] = useState(null);   // item chosen to put up
  const [mode, setMode] = useState('coins');        // coins | trade
  const [price, setPrice] = useState('');
  const [wantId, setWantId] = useState('');
  const [picking, setPicking] = useState(false);
  const [wanting, setWanting] = useState(false);  // choosing what to ask for

  const admin = isAdmin(auth.currentUser);
  const guest = isGuest(auth.currentUser);
  const displayName = me?.displayName || auth.currentUser?.displayName || 'Someone';
  const inventory = useMemo(() => me?.inventory || [], [me]);

  useEffect(() => listenListings(setListings), []);

  const mine = listings.filter(l => l.sellerUid === uid);
  const sold = mine.filter(l => l.status === 'sold');
  const open = listings.filter(l => l.status === 'open' && l.sellerUid !== uid);
  const myOpen = mine.filter(l => l.status === 'open');

  // Proceeds land when the seller next looks at the market — nobody can write
  // to somebody else's doc, so there is no way for a sale to pay out while the
  // seller is away. Run once per set of waiting sales, not once per render.
  const collecting = useRef(false);
  useEffect(() => {
    if (!uid || guest || collecting.current || !sold.length) return;
    collecting.current = true;
    collectAllSales(uid, sold)
      .then(done => {
        if (!done.length) return;
        const total = done.reduce((n, l) => n + (l.kind === 'coins' ? l.price : 0), 0);
        onToast?.(done.length === 1 && done[0].kind === 'trade'
          ? `Trade complete — ${listingItem(done[0].wantItemId).name} is yours.`
          : `Sold! ${coins(total)} collected.`);
      })
      .finally(() => { collecting.current = false; });
  }, [uid, guest, sold, onToast]);

  const run = async (fn, ok) => {
    setBusy(true);
    try { await fn(); if (ok) onToast?.(ok); }
    catch (e) { onToast?.(e?.message || 'That did not work'); }
    finally { setBusy(false); setConfirm(null); }
  };

  const sellable = sellableInventory(inventory);

  const submitListing = () => {
    if (!sellItem) return;
    if (mode === 'coins') {
      const n = Number(price);
      run(() => listForCoins(uid, displayName, sellItem, Math.trunc(n)), `${sellItem.name} is up for sale.`)
        .then(() => { setSellItem(null); setPrice(''); });
    } else {
      run(() => listForTrade(uid, displayName, sellItem, wantId), `${sellItem.name} is up for trade.`)
        .then(() => { setSellItem(null); setWantId(''); });
    }
  };

  if (guest) {
    return <p className="shop-empty">Create an account to buy, sell and trade with other players.</p>;
  }

  return (
    <div className="mk">
      <p className="mk-intro">
        Sell anything you own at your own price, or ask to swap it for something
        else. <strong>Listing an item takes it out of your inventory</strong> until
        it sells or you take it back down.
      </p>

      {/* ── Put something up ─────────────────────────────────────────────── */}
      <button className="golf-btn mk-sell-btn" onClick={() => setPicking(true)} disabled={busy}>
        Sell or trade an item
      </button>

      {picking && (
        <div className="golf-modal-overlay" onClick={() => setPicking(false)}>
          <div className="golf-modal mk-picker" onClick={e => e.stopPropagation()}>
            <h3>Pick something to put up</h3>
            {sellable.length === 0 ? (
              <p className="shop-empty">
                Nothing to list yet. Tags can&apos;t be sold — they&apos;re tied to the
                name that claimed them.
              </p>
            ) : (
              <div className="mk-picker-list">
                {sellable.map(item => (
                  <PickerRow
                    key={item.id}
                    item={item}
                    onPick={(picked) => {
                      setSellItem(picked); setPicking(false);
                      setMode('coins'); setPrice(''); setWantId('');
                    }}
                  />
                ))}
              </div>
            )}
            <button className="golf-btn" style={{ width: '100%', marginTop: 12 }} onClick={() => setPicking(false)}>
              Close
            </button>
          </div>
        </div>
      )}

      {sellItem && (
        <div className="golf-modal-overlay" onClick={() => setSellItem(null)}>
          <div className="golf-modal mk-form" onClick={e => e.stopPropagation()}>
            <h3>{sellItem.name}</h3>
            {/* What they're about to part with, shown the way it looks in
                game — the name alone is not enough to tell two trails apart. */}
            <div className="mk-form-prev"><ItemPreview item={sellItem} priority /></div>
            <div className="shop-tabs mk-mode">
              <button className={mode === 'coins' ? 'active' : ''} onClick={() => setMode('coins')}>For coins</button>
              <button className={mode === 'trade' ? 'active' : ''} onClick={() => setMode('trade')}>For an item</button>
            </div>

            {mode === 'coins' ? (
              <>
                <label className="mk-label" htmlFor="mk-price">Your price</label>
                <input
                  id="mk-price"
                  className="mk-input"
                  type="number"
                  inputMode="numeric"
                  min={MARKET_MIN_PRICE}
                  max={MARKET_MAX_PRICE}
                  value={price}
                  placeholder={`${MARKET_MIN_PRICE} – ${MARKET_MAX_PRICE.toLocaleString()}`}
                  onChange={e => setPrice(e.target.value)}
                />
                <p className="mk-hint">
                  It cost {coinText(coins(sellItem.price))} in the shop. Ask whatever you like —
                  up to {coinText(coins(MARKET_MAX_PRICE))}.
                </p>
              </>
            ) : (
              <>
                <span className="mk-label">What do you want for it?</span>
                {/* A dropdown could only ever list names, and the whole point
                    of asking for a particular skin is what it looks like. */}
                <button className="mk-want-btn" onClick={() => setWanting(true)}>
                  {wantId
                    ? <>
                        <span className="mk-picker-prev"><ItemPreview item={itemById(wantId)} priority /></span>
                        <span className="mk-picker-name">{itemById(wantId).name}</span>
                        <span className="mk-dim">Change</span>
                      </>
                    : <span className="mk-picker-name">Choose an item…</span>}
                </button>
                <p className="mk-hint">
                  Anyone holding that item can take the trade. Both items move at once.
                </p>
              </>
            )}

            <button
              className="golf-btn"
              style={{ width: '100%', marginTop: 14 }}
              disabled={busy || (mode === 'coins' ? !price : !wantId)}
              onClick={submitListing}
            >
              Put it up
            </button>
            <button className="golf-btn secondary" style={{ width: '100%', marginTop: 8 }} onClick={() => setSellItem(null)}>
              Never mind
            </button>
          </div>
        </div>
      )}

      {/* ── Your listings ────────────────────────────────────────────────── */}
      {myOpen.length > 0 && (
        <>
          <div className="shop-section-label">Your listings · {myOpen.length}</div>
          {myOpen.map(l => (
            <ListingCard key={l.id} listing={l} note="Held here — not in your inventory.">
              <button
                className="shop-sell-btn"
                disabled={busy}
                onClick={() => setConfirm({
                  title: 'Take it back down?',
                  message: `${listingItem(l.itemId).name} returns to your inventory and the listing disappears.`,
                  onOk: () => run(() => cancelListing(uid, l), 'Back in your inventory.'),
                })}
              >
                Take down
              </button>
            </ListingCard>
          ))}
        </>
      )}

      {/* ── Everyone else's ──────────────────────────────────────────────── */}
      <div className="shop-section-label">For sale · {open.length}</div>
      {open.length === 0 ? (
        <p className="shop-empty">Nothing up for sale right now. Be the first.</p>
      ) : open.map(l => {
        const item = listingItem(l.itemId);
        const owned = inventory.includes(l.itemId);
        const canTrade = l.kind === 'trade' && inventory.includes(l.wantItemId);
        const afford = (me?.coins || 0) >= l.price;
        return (
          <ListingCard
            key={l.id}
            listing={l}
            note={owned ? 'You already own this one.' : null}
          >
            {l.kind === 'coins' ? (
              <button
                className="shop-buy-btn"
                disabled={busy || owned || !afford}
                onClick={() => setConfirm({
                  title: `Buy ${item.name}?`,
                  message: `${coins(l.price)} goes to ${l.sellerName}. The item is yours straight away.`,
                  onOk: () => run(() => buyListing(uid, displayName, l), `${item.name} is yours.`),
                })}
              >
                {coinText(owned ? 'Owned' : afford ? `Buy ${coins(l.price)}` : 'Too expensive')}
              </button>
            ) : (
              <button
                className="shop-buy-btn"
                disabled={busy || owned || !canTrade}
                onClick={() => setConfirm({
                  title: `Trade for ${item.name}?`,
                  message: `You hand over ${listingItem(l.wantItemId).name} and receive ${item.name}. Both move at once, and it can't be undone.`,
                  onOk: () => run(() => takeTrade(uid, displayName, l), `Traded for ${item.name}.`),
                })}
              >
                {owned ? 'Owned' : canTrade ? 'Trade' : `Need ${listingItem(l.wantItemId).name}`}
              </button>
            )}
            {admin && (
              <button
                className="shop-sell-btn"
                disabled={busy}
                onClick={() => setConfirm({
                  title: 'Destroy this listing?',
                  message: `${item.name} is escrowed in it. Removing the listing DESTROYS the item — ${l.sellerName} does not get it back.`,
                  onOk: () => run(() => adminRemoveListing(l.id), 'Listing removed.'),
                })}
              >
                Admin remove
              </button>
            )}
          </ListingCard>
        );
      })}

      {wanting && (
        <div className="golf-modal-overlay" onClick={() => setWanting(false)}>
          <div className="golf-modal mk-picker" onClick={e => e.stopPropagation()}>
            <h3>What do you want for it?</h3>
            <p className="mk-hint" style={{ margin: '0 0 8px' }}>
              Anyone holding this can take the trade.
            </p>
            <div className="mk-picker-list">
              {TRADE_TYPES.map(type => (
                <div key={type}>
                  <div className="mk-picker-head">{TYPE_LABELS[type] || type}</div>
                  {ALL_TRADEABLE.filter(i => i.type === type && i.id !== sellItem?.id).map(i => (
                    <PickerRow
                      key={i.id}
                      item={i}
                      onPick={(picked) => { setWantId(picked.id); setWanting(false); }}
                    />
                  ))}
                </div>
              ))}
            </div>
            <button className="golf-btn" style={{ width: '100%', marginTop: 12 }} onClick={() => setWanting(false)}>
              Close
            </button>
          </div>
        </div>
      )}

      {confirm && (
        <ConfirmModal
          title={confirm.title}
          message={confirm.message}
          actions={[
            { label: 'Yes, do it', onClick: confirm.onOk },
            { label: 'Cancel', className: 'golf-btn secondary', onClick: () => setConfirm(null) },
          ]}
        />
      )}
    </div>
  );
}
