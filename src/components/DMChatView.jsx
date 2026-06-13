import { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { auth } from '../firebase';
import PlayerAvatar from './PlayerAvatar';
import { isOnline } from '../utils/format';
import { dmThreadId, sendDM, listenDMMessages, markDMRead } from '../utils/dms';
import './DMChatView.css';

const MESSAGE_MAX_LENGTH = 500;

/** Full-screen DM conversation overlay with one friend. */
export default function DMChatView({ friend, onClose }) {
  const user = auth.currentUser;
  const myUid = user?.uid;

  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const listRef = useRef(null);

  const threadId = useMemo(() => dmThreadId(myUid, friend.uid), [myUid, friend.uid]);

  useEffect(() => {
    if (!threadId) return;
    return listenDMMessages(threadId, setMessages);
  }, [threadId]);

  // Mark as read on open, and again whenever new messages arrive while open.
  useEffect(() => {
    markDMRead(threadId, myUid);
  }, [threadId, myUid, messages.length]);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages]);

  const handleSend = async (e) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || !myUid) return;
    setText('');
    try {
      await sendDM({ fromUid: myUid, toUid: friend.uid, text: trimmed });
    } catch {
      setText(trimmed);
    }
  };

  const online = isOnline(friend.lastSeen);

  return createPortal((
    <div className="dm-chat-overlay" onClick={onClose}>
      <div className="dm-chat-view" onClick={e => e.stopPropagation()}>
        <div className="dm-chat-header">
          <button className="dm-chat-back" onClick={onClose} aria-label="Close chat">&times;</button>
          <PlayerAvatar name={friend.displayName || 'Player'} photoURL={friend.photoURL} />
          <div className="dm-chat-header-info">
            <span className="dm-chat-header-name">{friend.displayName || 'Player'}</span>
            <span className={`dm-chat-header-status${online ? ' online' : ''}`}>{online ? 'Online' : 'Offline'}</span>
          </div>
        </div>

        <div className="dm-chat-messages" ref={listRef}>
          {messages.length === 0 && <div className="dm-chat-empty">No messages yet. Say hi!</div>}
          {messages.map(m => (
            <div key={m.id} className={`dm-chat-msg${m.uid === myUid ? ' mine' : ''}`}>
              <div className="dm-chat-bubble">
                <div className="dm-chat-text">{m.text}</div>
              </div>
            </div>
          ))}
        </div>

        <form className="dm-chat-input-row" onSubmit={handleSend}>
          <input
            className="dm-chat-input"
            value={text}
            onChange={e => setText(e.target.value)}
            placeholder="Message…"
            maxLength={MESSAGE_MAX_LENGTH}
            autoComplete="off"
          />
          <button className="dm-chat-send" type="submit" disabled={!text.trim()}>Send</button>
        </form>
      </div>
    </div>
  ), document.body);
}
