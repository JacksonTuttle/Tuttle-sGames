import { useState, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { auth } from '../firebase';
import { listenDMThreads, sendDM, markDMRead, dmThreadId } from '../utils/social/dms';
import { logClientError } from '../utils/errorLog';
import { fetchUserProfiles } from '../utils/social/friends';
import { shortName } from '../utils/format';
import { playDMSound } from '../utils/sound';
import '../pages/css/HomePage.css';

/**
 * Shows DM notification toasts on any route except /home (which has its own
 * DM listener), with an inline quick-reply box so you can answer a friend
 * mid-game without leaving the table.
 */
export default function GlobalDMToast() {
  const location = useLocation();
  const [toast, setToast] = useState(null);   // { id, fromUid, name, preview }
  const [reply, setReply] = useState('');
  const [sendState, setSendState] = useState('idle'); // idle | sending | sent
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
                setToast({
                  id: Date.now(),
                  fromUid: otherUid,
                  name: shortName(profile?.displayName || 'Someone'),
                  preview: (t.lastMessage || '').slice(0, 80),
                });
                setReply('');
                setSendState('idle');
                playDMSound();
              }).catch(() => {});
            }
          }
        }
      }
      seenRef.current = counts;
    });
  }, [uid, isHome]);

  // Auto-hide — but never while the player is mid-reply
  useEffect(() => {
    if (!toast || reply || sendState !== 'idle') return;
    const t = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(t);
  }, [toast?.id, reply, sendState]);

  const handleSend = async () => {
    if (!reply.trim() || !toast || sendState === 'sending') return;
    setSendState('sending');
    try {
      await sendDM({ fromUid: uid, toUid: toast.fromUid, text: reply.trim() });
      markDMRead(dmThreadId(uid, toast.fromUid), uid).catch(() => {});
      setSendState('sent');
      setReply('');
      setTimeout(() => setToast(null), 1200);
    } catch (err) {
      setSendState('idle');
      logClientError({ error: err, where: 'dm-reply' });
    }
  };

  if (!toast) return null;

  return (
    <div className="home-toast" style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'stretch' }}>
      <span className="home-toast-msg">💬 <strong>{toast.name}</strong>: {toast.preview}</span>
      <div style={{ display: 'flex', gap: 6 }}>
        <input
          value={reply}
          onChange={e => setReply(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && handleSend()}
          placeholder="Reply…"
          maxLength={300}
          style={{
            flex: 1, minWidth: 0, background: 'rgba(255,255,255,0.08)',
            border: '1px solid rgba(255,255,255,0.18)', borderRadius: 8,
            color: '#fff', padding: '8px 10px', fontSize: '0.85rem', fontFamily: 'inherit',
          }}
        />
        <button
          onClick={handleSend}
          disabled={!reply.trim() || sendState === 'sending'}
          style={{
            background: 'rgba(74,222,128,0.16)', border: '1px solid rgba(74,222,128,0.4)',
            color: '#4ade80', borderRadius: 8, padding: '8px 14px', fontWeight: 700,
            fontSize: '0.85rem', cursor: 'pointer', fontFamily: 'inherit',
            opacity: !reply.trim() && sendState !== 'sent' ? 0.5 : 1,
          }}
        >
          {sendState === 'sent' ? '✓' : sendState === 'sending' ? '…' : 'Send'}
        </button>
        <button
          onClick={() => setToast(null)}
          aria-label="Dismiss"
          style={{
            background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.15)',
            color: 'rgba(255,255,255,0.6)', borderRadius: 8, padding: '8px 10px',
            cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.85rem',
          }}
        >
          ✕
        </button>
      </div>
    </div>
  );
}
