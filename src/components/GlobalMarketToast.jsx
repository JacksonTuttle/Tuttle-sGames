/**
 * GlobalMarketToast - "someone bought your item", on every screen.
 *
 * "When someone completes a trade/buy in the market, give the player like a
 * pop up saying 'someone bought your item' or 'someone traded with you!' and
 * display what they got in the trade."
 *
 * A sale lands on the LISTING (status: 'sold', buyerUid, buyerName), because
 * nobody can write to somebody else's user document. The proceeds reach the
 * seller when they next open the market, which auto-collects (Marketplace.jsx)
 * - and until now that was also the first they heard of it. This watches the
 * seller's own listings from the app shell, beside GlobalGameToast, and pops
 * the moment one turns sold, wherever they are: who, what changed hands, and
 * what they will have. Collect takes delivery on the spot; Later leaves it for
 * the market, which collects it anyway.
 *
 * ── WHAT IS REMEMBERED, AND WHY ON THE PHONE ────────────────────────────────
 *
 * A sold listing sits sold until collected, so unlike an invite it must not be
 * seeded away on the first delivery: a sale made while the seller was asleep
 * is exactly the one worth announcing when they wake the app. So a listing
 * pops until it is answered, and the ids answered are kept in localStorage,
 * which is a convenience, not state: lose it and the worst case is one sale
 * announced twice. A listing that vanishes from the snapshot has been
 * collected (the market page does that by itself) and is dropped unasked, so
 * a seller standing on the market is not asked to collect what just was.
 */
import { useState, useEffect, useRef, useCallback } from 'react';
import { auth } from '../firebase';
import { listenMyListings, collectSale, saleNotice } from '../utils/economy/marketplace';
import { playLobbyPing } from '../utils/sound';
import '../pages/css/HomePage.css';

const SEEN_KEY = 'tg:marketSeen';
const readSeen = () => { try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]')); } catch { return new Set(); } };
const writeSeen = (set) => { try { localStorage.setItem(SEEN_KEY, JSON.stringify([...set].slice(-60))); } catch { /* private mode */ } };

export default function GlobalMarketToast() {
  const uid = auth.currentUser?.uid;
  const [queue, setQueue] = useState([]);   // sold listings not yet answered, oldest first
  const [done, setDone] = useState(null);   // { id, text } for a beat after Collect
  const seen = useRef(null);

  const onListings = useCallback((list) => {
    if (!seen.current) seen.current = readSeen();
    const live = new Set(list.map(l => l.id));
    const fresh = list.filter(l => l.status === 'sold' && !seen.current.has(l.id));
    setQueue(q => {
      const kept = q.filter(x => live.has(x.id));          // collected elsewhere: gone
      const add = fresh.filter(f => !kept.some(x => x.id === f.id));
      if (add.length) playLobbyPing();
      return add.length ? [...kept, ...add] : kept;
    });
  }, []);

  useEffect(() => {
    if (!uid) { seen.current = null; return undefined; }
    return listenMyListings(uid, onListings);
  }, [uid, onListings]);

  useEffect(() => {
    if (!done) return undefined;
    const t = setTimeout(() => setDone(null), 4000);
    return () => clearTimeout(t);
  }, [done]);

  const current = queue[0];
  const answer = (listing) => {
    seen.current?.add(listing.id);
    writeSeen(seen.current || new Set([listing.id]));
    setQueue(q => q.filter(x => x.id !== listing.id));
  };
  const later = () => answer(current);
  const collect = async () => {
    const listing = current;
    answer(listing);
    try {
      await collectSale(uid, listing);
      setDone({ id: listing.id, text: saleNotice(listing).got });
    } catch {
      // The market page collected it first, or the write was refused for a
      // beat (the server-side cooldown); either way it is waiting there.
      setDone({ id: listing.id, text: 'That one is waiting for you on the market.' });
    }
  };

  if (current) {
    const n = saleNotice(current);
    return (
      <div className="home-toast market" role="status">
        <span className="home-toast-msg">
          <strong>{n.title}</strong>
          <span className="home-toast-sub">{n.detail}</span>
        </span>
        <div className="home-toast-actions">
          <button className="home-toast-btn primary" onClick={collect}>Collect</button>
          <button className="home-toast-btn" onClick={later}>Later</button>
        </div>
      </div>
    );
  }
  if (done) {
    return <div className="home-toast" role="status"><span className="home-toast-msg">{done.text}</span></div>;
  }
  return null;
}
