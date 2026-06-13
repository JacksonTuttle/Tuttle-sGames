import { useState, useEffect, useRef } from 'react';
import { collection, query, orderBy, limit, onSnapshot, addDoc, serverTimestamp } from 'firebase/firestore';
import { db, auth } from '../firebase';
import PlayerAvatar from './PlayerAvatar';
import { shortName } from '../utils/format';
import './RoomChat.css';

const MESSAGE_LIMIT = 50;

/**
 * Floating chat button + slide-up panel for a game room (lobby or in-game).
 * Messages live in `{roomCollection}/{roomId}/chat`, ordered by `createdAt`.
 */
export default function RoomChat({ roomCollection, roomId }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [unread, setUnread] = useState(0);
  const listRef = useRef(null);
  const lastSeenCountRef = useRef(0);
  const initializedRef = useRef(false);

  const user = auth.currentUser;
  const myUid = user?.uid;
  const myName = user?.displayName || user?.email?.split('@')[0] || 'Player';

  useEffect(() => {
    if (!roomId) return;
    const q = query(
      collection(db, roomCollection, roomId, 'chat'),
      orderBy('createdAt', 'asc'),
      limit(MESSAGE_LIMIT)
    );
    const unsub = onSnapshot(q, snap => {
      setMessages(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });
    return unsub;
  }, [roomCollection, roomId]);

  // Track unread count while the panel is closed
  useEffect(() => {
    if (!initializedRef.current) {
      initializedRef.current = true;
      lastSeenCountRef.current = messages.length;
      return;
    }
    if (!open) {
      const newMessages = messages.slice(lastSeenCountRef.current);
      setUnread(newMessages.filter(m => m.uid !== myUid).length);
    }
  }, [messages, open, myUid]);

  // Reset unread count and scroll to bottom when the panel opens
  useEffect(() => {
    if (open) {
      lastSeenCountRef.current = messages.length;
      setUnread(0);
    }
  }, [open]);

  useEffect(() => {
    if (open && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, open]);

  const handleSend = async (e) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || !myUid || !roomId) return;
    setText('');
    try {
      await addDoc(collection(db, roomCollection, roomId, 'chat'), {
        uid: myUid,
        name: myName,
        photoURL: user?.photoURL || null,
        text: trimmed.slice(0, 300),
        createdAt: serverTimestamp(),
      });
    } catch {
      setText(trimmed);
    }
  };

  return (
    <>
      <button className="room-chat-fab" onClick={() => setOpen(o => !o)} aria-label="Toggle chat">
        💬
        {unread > 0 && <span className="room-chat-badge">{unread > 9 ? '9+' : unread}</span>}
      </button>

      {open && (
        <div className="room-chat-panel">
          <div className="room-chat-header">
            <span>Chat</span>
            <button className="room-chat-close" onClick={() => setOpen(false)} aria-label="Close chat">&times;</button>
          </div>

          <div className="room-chat-messages" ref={listRef}>
            {messages.length === 0 && <div className="room-chat-empty">No messages yet. Say hi!</div>}
            {messages.map(m => (
              <div key={m.id} className={`room-chat-msg${m.uid === myUid ? ' mine' : ''}`}>
                {m.uid !== myUid && (
                  <PlayerAvatar name={m.name} photoURL={m.photoURL} className="room-chat-avatar" />
                )}
                <div className="room-chat-bubble">
                  {m.uid !== myUid && <div className="room-chat-name">{shortName(m.name)}</div>}
                  <div className="room-chat-text">{m.text}</div>
                </div>
              </div>
            ))}
          </div>

          <form className="room-chat-input-row" onSubmit={handleSend}>
            <input
              className="room-chat-input"
              value={text}
              onChange={e => setText(e.target.value)}
              placeholder="Message…"
              maxLength={300}
              autoComplete="off"
            />
            <button className="room-chat-send" type="submit" disabled={!text.trim()}>Send</button>
          </form>
        </div>
      )}
    </>
  );
}
