import { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { auth } from '../firebase';
import PlayerAvatar from './PlayerAvatar';
import { isOnline, formatClockTime, formatDayLabel, sameLocalDay, formatUserStatus } from '../utils/format';
import { dmThreadId, sendDM, listenDMMessages, markDMRead } from '../utils/social/dms';
import { stampMs } from '../utils/social/chatRead';
import { logClientError } from '../utils/errorLog';
import './DMChatView.css';

const MESSAGE_MAX_LENGTH = 500;

/**
 * Full-screen DM conversation overlay with one friend.
 *
 * `initialText` seeds the box and nothing else — the thread, the history and
 * the send path are identical however it was opened. It exists for the lobby
 * invite panel, where the whole point of the button is "tell them the room
 * code", and an empty box would make the player type what the screen already
 * knows. Seeded ONCE, as the initial state rather than an effect, so it does
 * not fight the typing: a prop that kept writing into the box would undo a
 * player who edited the line, which is the first thing anybody does with it.
 */
export default function DMChatView({ friend, onClose, initialText = '' }) {
  const user = auth.currentUser;
  const myUid = user?.uid;

  const [messages, setMessages] = useState([]);
  // Outgoing messages we've sent but that haven't shown up in the listener
  // snapshot yet — Firestore's onSnapshot can lag a moment behind a fresh
  // serverTimestamp() write, so show these immediately and drop them once
  // the real message arrives.
  const [pending, setPending] = useState([]);
  const [text, setText] = useState(initialText);
  // A send the database refused. This used to be swallowed: the text jumped
  // back into the box and nothing else happened, so "DMs aren't working" was
  // reported with no way to tell WHY from either the screen or the error log.
  const [sendError, setSendError] = useState('');
  /**
   * Where you had read up to WHEN YOU OPENED THIS VIEW, in ms, frozen for
   * its whole life. `undefined` until the first markDMRead answers; null when
   * the thread had no stamp for you (before this shipped, or a thread you
   * have never opened). The "new messages" line sits above the first message
   * from your friend that is newer than it, and it must not move while you
   * read - marking read again as messages arrive returns a stamp too, and
   * that one is ignored.
   */
  const [openedAtRead, setOpenedAtRead] = useState(undefined);
  const listRef = useRef(null);

  const threadId = useMemo(() => dmThreadId(myUid, friend.uid), [myUid, friend.uid]);

  useEffect(() => {
    if (!threadId) return;
    return listenDMMessages(threadId, (msgs) => {
      setMessages(msgs);
      // DROP THE OPTIMISTIC COPY IN THE SAME EVENT THAT DELIVERS THE REAL ONE.
      //
      // This used to be its own effect keyed on `messages`, and that made the
      // message you had just sent appear TWICE. An effect runs after the render
      // it reacts to, so the order was: the snapshot arrives with the real
      // message -> React paints `messages + pending`, which now holds both
      // copies -> the effect then prunes the pending one -> React paints again.
      // One frame with a duplicate, every single time you sent anything.
      //
      // Both setState calls here are in the same listener callback, so React
      // batches them into one render and the duplicate frame never exists.
      setPending(p => (p.length
        ? p.filter(pm => !msgs.some(m => m.uid === pm.uid && m.text === pm.text))
        : p));
    });
  }, [threadId]);

  const allMessages = useMemo(() => [...messages, ...pending], [messages, pending]);

  // Mark as read on open, and again whenever new messages arrive while open.
  // Only the first answer is where you left off.
  useEffect(() => {
    let live = true;
    markDMRead(threadId, myUid).then(previous => {
      if (live) setOpenedAtRead(prev => (prev === undefined ? stampMs(previous) : prev));
    });
    return () => { live = false; };
  }, [threadId, myUid, messages.length]);

  // The first message from the friend that you had not read when you opened
  // the thread. None when the thread carried no stamp: a line above the whole
  // history would say every old message is new, which is the opposite of
  // useful.
  const firstNewId = useMemo(() => {
    if (typeof openedAtRead !== 'number') return null;
    return messages.find(m => m.uid !== myUid && (stampMs(m.createdAt) ?? 0) > openedAtRead)?.id ?? null;
  }, [messages, myUid, openedAtRead]);

  // KEYED ON THE MESSAGES THEMSELVES, NOT ON HOW MANY THERE ARE.
  //
  // A count is not a proxy for the height of this list, and the case where the
  // two disagree is the most common one in the whole screen: sending a message.
  // The optimistic copy renders with no timestamp under it, because it has no
  // createdAt until the server gives it one — so when the real message arrives
  // and replaces it, the count is unchanged and the bubble is a LINE TALLER.
  // Keyed on length, nothing ran, and the message you had just sent slid below
  // the fold with the view still pinned to where the bottom used to be.
  //
  // (It survived before this only by accident: pruning the optimistic copy in a
  // separate effect meant the list briefly held both copies, so the count went
  // up and then back down and something fired on each. Batching those two
  // writes correctly is what exposed this.)
  //
  // allMessages is a useMemo over [messages, pending], so its identity changes
  // exactly when the content does.
  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [allMessages]);

  const handleSend = async (e) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || !myUid) return;
    setText('');
    setSendError('');
    setPending(p => [...p, { id: `pending-${Date.now()}`, uid: myUid, text: trimmed }]);
    try {
      await sendDM({ fromUid: myUid, toUid: friend.uid, text: trimmed });
    } catch (err) {
      setText(trimmed);
      setPending(p => p.filter(pm => pm.text !== trimmed));
      setSendError(/permission/i.test(String(err?.code || err?.message))
        ? "Couldn't send — you two may no longer be friends. Try adding them again."
        : "Couldn't send — check your connection and try again.");
      logClientError({ error: err, where: 'dm-send' });
    }
  };

  const online = isOnline(friend.lastSeen);

  return createPortal((
    <div className="dm-chat-overlay" onClick={onClose}>
      <div className="dm-chat-view" onClick={e => e.stopPropagation()}>
        <div className="dm-chat-header">
          <button className="dm-chat-back" onClick={onClose} aria-label="Close chat">&times;</button>
          <PlayerAvatar uid={friend.uid} name={friend.displayName || 'Player'} />
          <div className="dm-chat-header-info">
            <span className="dm-chat-header-name">{friend.displayName || 'Player'}</span>
            <span className={`dm-chat-header-status${online ? ' online' : ''}`}>{formatUserStatus(friend.lastSeen, friend.activeGame)}</span>
          </div>
        </div>

        <div className="dm-chat-messages" ref={listRef}>
          {allMessages.length === 0 && <div className="dm-chat-empty">No messages yet. Say hi!</div>}
          {allMessages.map((m, i) => {
            // A day above the first message of each day; an optimistic copy
            // has no stamp yet and sits under the previous day.
            const prev = i > 0 ? allMessages[i - 1].createdAt : null;
            const newDay = m.createdAt && (i === 0 || !sameLocalDay(prev, m.createdAt));
            return [
              newDay && <div key={`${m.id}-day`} className="dm-chat-day">{formatDayLabel(m.createdAt)}</div>,
              m.id === firstNewId && <div key={`${m.id}-new`} className="dm-chat-new">NEW MESSAGES</div>,
              <div key={m.id} className={`dm-chat-msg${m.uid === myUid ? ' mine' : ''}`}>
                <div className="dm-chat-bubble">
                  <div className="dm-chat-text">{m.text}</div>
                  {m.createdAt && <div className="dm-chat-time">{formatClockTime(m.createdAt)}</div>}
                </div>
              </div>,
            ];
          })}
        </div>

        {sendError && <div className="golf-error" role="alert">{sendError}</div>}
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
