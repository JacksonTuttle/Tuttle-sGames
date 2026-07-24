/**
 * ShopPage — spend coins on cosmetics, preview everything before buying, and
 * equip owned items from the Inventory tab. Purchases are validated
 * server-side (exact price, one new item); unique tags are first-come-only
 * via an atomic claim doc.
 */
import { useState, useEffect } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db, auth } from '../firebase';
import ConfirmModal from '../components/ConfirmModal';
import { SHOP_ITEMS, TYPE_LABELS, TAG_RESELL_PRICE, itemById, purchaseItem, equipItem, resellTag, listenTagClaims } from '../utils/shop';
import { fetchUserProfiles } from '../utils/friends';
import './ShopPage.css';

// Live visual previews — what the cosmetic actually looks like, approximated
// in CSS so you can see it before spending a coin.
function ItemPreview({ item }) {
  if (item.type === 'carSkin' && item.id === 'car_usa') {
    return (
      <div className="shop-prev shop-prev-car">
        <div className="usa-car">
          <div className="usa-car-roof">★</div>
          <div className="usa-car-stripe red" />
          <div className="usa-car-stripe white" />
          <div className="usa-car-stripe red" />
        </div>
      </div>
    );
  }
  if (item.type === 'golfBall' && item.id === 'ball_usa') {
    return <div className="shop-prev"><div className="usa-ball"><span>★</span></div></div>;
  }
  if (item.type === 'golfTrail') {
    const cls = item.id === 'trail_red' ? 'trail-red' : item.id === 'trail_blue' ? 'trail-blue' : 'trail-rainbow';
    return (
      <div className="shop-prev">
        <div className={`trail-line ${cls}`} />
        <div className="trail-ball" />
      </div>
    );
  }
  if (item.type === 'holeExplosion') {
    const emoji = item.id === 'explode_fireworks' ? '🎆' : item.id === 'explode_confetti' ? '🎉' : '🪙';
    return (
      <div className="shop-prev">
        <div className="explode-cup" />
        {[0, 1, 2, 3, 4].map(i => (
          <span key={i} className={`explode-bit bit-${i} ${item.id === 'explode_confetti' ? 'confetti' : ''}`}>{emoji}</span>
        ))}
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
  const [tagOwners, setTagOwners] = useState({}); // ownerUid -> displayName
  const [confirmItem, setConfirmItem] = useState(null);
  const [resellItem, setResellItem] = useState(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);

  useEffect(() => {
    if (!uid) return;
    return onSnapshot(doc(db, 'users', uid), s => setMe(s.exists() ? s.data() : {}), () => {});
  }, [uid]);

  useEffect(() => listenTagClaims(setTagClaims), []);

  // Resolve claimed-tag owners to display names ("Owned by Alice")
  useEffect(() => {
    const uids = [...new Set(Object.values(tagClaims))].filter(Boolean);
    if (!uids.length) return;
    fetchUserProfiles(uids).then(profiles => {
      const m = {};
      for (const p of profiles) m[p.uid] = p.displayName || 'Player';
      setTagOwners(m);
    }).catch(() => {});
  }, [tagClaims]);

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
      showToast(e?.message === 'Not enough coins' ? 'Not enough coins!' : 'Purchase failed — it may already be taken.');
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
        const items = SHOP_ITEMS.filter(i => i.type === type);
        if (!items.length) return null;
        return (
          <div key={type}>
            <div className="shop-section-label">{TYPE_LABELS[type]}</div>
            {items.map(item => {
              const owned = inventory.includes(item.id);
              const claimedBy = item.unique ? tagClaims[item.id] : null;
              const soldOut = claimedBy && claimedBy !== uid;
              return (
                <div key={item.id} className="shop-card">
                  <ItemPreview item={item} />
                  <div className="shop-card-info">
                    <div className="shop-card-name">{item.name}
                      {item.unique && <span className="shop-unique-chip">1 OF 1</span>}
                    </div>
                    <div className="shop-card-desc">{item.desc}</div>
                    {soldOut && <div className="shop-card-owner">Owned by {tagOwners[claimedBy] || '…'}</div>}
                  </div>
                  <button
                    className={`shop-buy-btn${owned ? ' owned' : ''}`}
                    disabled={busy || owned || soldOut || coins < item.price}
                    onClick={() => setConfirmItem(item)}
                  >
                    {owned ? 'Owned' : soldOut ? 'SOLD' : <>🪙 {item.price.toLocaleString()}</>}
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
            <div key={type}>
              <div className="shop-section-label">{TYPE_LABELS[type]}</div>
              {items.map(item => {
                const isEquipped = equipped[item.type] === item.id;
                return (
                  <div key={item.id} className="shop-card">
                    <ItemPreview item={item} />
                    <div className="shop-card-info">
                      <div className="shop-card-name">{item.name}</div>
                      <div className="shop-card-desc">{item.desc}</div>
                    </div>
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
