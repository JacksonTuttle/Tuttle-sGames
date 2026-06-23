import { useState, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { auth } from '../firebase';
import { listenDMThreads } from '../utils/dms';
import { fetchUserProfiles } from '../utils/friends';
import { shortName } from '../utils/format';
import { playDMSound } from '../utils/sound';
import '../pages/css/HomePage.css';

// Shows DM notification toasts on any route except /home, which has its own
// DM listener with a full "View / Dismiss" action toast.
export default function GlobalDMToast() {
  const location = useLocation();
  const [toast, setToast] = useState(null);
  const seenRef = useRef(null);
  const uid = auth.currentUser?.uid;
  const isHome = location.pathname === '/home';

  useEffect(() => {
    if (!uid || isHome) { seenRef.current = null; return; }
    return listenDMThreads(uid, (threads) => {
      const counts = new Map();
      for (const t of threads) counts.set(t.id, t.unread?.[uid] || 0);

      if (seenRef.current) {
        for (const t of threads) {
          const prev = seenRef.current.get(t.id) || 0;
          const cur = counts.get(t.id) || 0;
          if (cur > prev && t.lastSenderUid && t.lastSenderUid !== uid) {
            const otherUid = (t.uids || []).find(u => u !== uid);
            if (otherUid) {
              fetchUserProfiles([otherUid]).then(([profile]) => {
                const preview = (t.lastMessage || '').slice(0, 60);
                setToast({ msg: `${shortName(profile?.displayName || 'Someone')}: ${preview}`, id: Date.now() });
                playDMSound();
              }).catch(() => {});
            }
          }
        }
      }
      seenRef.current = counts;
    });
  }, [uid, isHome]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast?.id]);

  if (!toast) return null;

  return (
    <div className="home-toast">
      <span className="home-toast-msg">{toast.msg}</span>
    </div>
  );
}
