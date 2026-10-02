import { useState, useEffect, useRef, useMemo } from 'react';
import { collection, query, orderBy, limit, onSnapshot, addDoc, serverTimestamp } from 'firebase/firestore';
import { db, auth } from '../firebase';
import PlayerAvatar from './PlayerAvatar';
import { useTrustedName } from '../hooks/useTrustedPhoto';
import { shortName, formatClockTime, formatDayLabel, sameLocalDay } from '../utils/format';
import { useBlockedUids } from '../utils/social/blocks';
import { newestStampMs, countUnread, loadRoomRead, saveRoomRead, roomReadKey } from '../utils/social/chatRead';
import './RoomChat.css';

const MESSAGE_LIMIT = 50;
const FAB_SIZE = 46;
const DRAG_THRESHOLD_PX = 6;
const POS_STORAGE_KEY = 'roomChatFabPos';

function loadFabPos() {
  try {
    const raw = localStorage.getItem(POS_STORAGE_KEY);
    if (!raw) return null;
    const pos = JSON.parse(raw);
    if (typeof pos?.x === 'number' && typeof pos?.y === 'number') return pos;
  } catch {
    // no saved position — private mode and disabled storage both throw here, and
    // a chat bubble opening in its default corner is not worth a broken screen
  }
  return null;
}

// Cached safe-area-inset readings (notch/camera cutout, home indicator, etc.)
// so the FAB can never be dragged underneath them. Invalidated on resize /
// orientation change since the insets can move from one edge to another.
let cachedSafeAreaInsets = null;

function getSafeAreaInsets() {
  if (cachedSafeAreaInsets) return cachedSafeAreaInsets;
  const probe = document.createElement('div');
  probe.style.position = 'fixed';
  probe.style.top = '0';
  probe.style.left = '0';
  probe.style.visibility = 'hidden';
  probe.style.pointerEvents = 'none';
  probe.style.paddingTop = 'env(safe-area-inset-top, 0px)';
  probe.style.paddingRight = 'env(safe-area-inset-right, 0px)';
  probe.style.paddingBottom = 'env(safe-area-inset-bottom, 0px)';
  probe.style.paddingLeft = 'env(safe-area-inset-left, 0px)';
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  cachedSafeAreaInsets = {
    top: parseFloat(cs.paddingTop) || 0,
    right: parseFloat(cs.paddingRight) || 0,
    bottom: parseFloat(cs.paddingBottom) || 0,
    left: parseFloat(cs.paddingLeft) || 0,
  };
  probe.remove();
  return cachedSafeAreaInsets;
}

function clampFabPos(pos) {
  const insets = getSafeAreaInsets();
  const minX = insets.left;
  const minY = insets.top;
  const maxX = window.innerWidth - FAB_SIZE - insets.right;
  const maxY = window.innerHeight - FAB_SIZE - insets.bottom;
  return {
    x: Math.min(Math.max(pos.x, minX), Math.max(minX, maxX)),
    y: Math.min(Math.max(pos.y, minY), Math.max(minY, maxY)),
  };
}

/**
 * Floating chat button + slide-up panel for a game room (lobby or in-game).
 * Messages live in `{roomCollection}/{roomId}/chat`, ordered by `createdAt`.
 */
/**
 * A sender's name and face, both looked up from their uid.
 *
 * Neither is read from the message. See the note by the write below: the two
 * fields a message used to carry were the two a forger would want, and neither
 * was doing work the uid could not do.
 *
 * While the lookup is in flight the name is a neutral placeholder rather than
 * anything from the message, because falling back to untrusted data is the same
 * hole with an extra step in front of it.
 */
function ChatName({ uid }) {
  const name = useTrustedName(uid);
  return <div className="room-chat-name">{name ? shortName(name) : 'Player'}</div>;
}

function ChatAvatar({ uid }) {
  const name = useTrustedName(uid);
  return <PlayerAvatar uid={uid} name={name || 'Player'} className="room-chat-avatar" />;
}

export default function RoomChat({ roomCollection, roomId }) {
  const [open, setOpen] = useState(false);
  const [allMessages, setMessages] = useState([]);
  // Somebody you have blocked is not in your chat. Their lines still exist —
  // everyone else in the room sees them — but not on your screen, and not in
  // your unread count. Live, so blocking from the sheet empties them at once.
  const blocked = useBlockedUids();
  const messages = useMemo(() => allMessages.filter(m => !blocked.has(m.uid)), [allMessages, blocked]);
  const [text, setText] = useState('');
  const listRef = useRef(null);
  const openRef = useRef(false);
  /**
   * WHERE YOU HAVE READ UP TO: the stamp of the newest message that has been
   * on your screen, per account and room, kept on this device (chatRead.js
   * says why a stamp and not a count, and why the device). `undefined` means
   * this device has never had the room open, and the first snapshot seeds it
   * so history you never saw is not shouted about. The ref is the working
   * copy the listener and the handlers move; the state is its render mirror,
   * because the badge must repaint when it moves.
   */
  const readRef = useRef({ key: null, ms: undefined, seeded: false });
  const [readMs, setReadMs] = useState(undefined);

  // Draggable FAB position — lets the player move the chat button out of the
  // way of their cards. Persisted across games via localStorage.
  const [fabPos, setFabPos] = useState(loadFabPos);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef(null); // { startX, startY, baseX, baseY, moved }
  const suppressClickRef = useRef(false);

  // Keep a custom position within bounds if the viewport size changes
  // (e.g. rotation) after it was set.
  useEffect(() => {
    const onResize = () => {
      cachedSafeAreaInsets = null;
      setFabPos(p => (p ? clampFabPos(p) : p));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const onMove = (e) => {
      const ds = dragRef.current;
      if (!ds) return;
      const dx = e.clientX - ds.startX;
      const dy = e.clientY - ds.startY;
      if (!ds.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      ds.moved = true;
      setDragging(true);
      setFabPos(clampFabPos({ x: ds.baseX + dx, y: ds.baseY + dy }));
    };

    const onUp = () => {
      const ds = dragRef.current;
      dragRef.current = null;
      if (!ds) return;
      setDragging(false);
      if (ds.moved) {
        suppressClickRef.current = true;
        setTimeout(() => { suppressClickRef.current = false; }, 50);
        setFabPos(p => {
          if (p) { try { localStorage.setItem(POS_STORAGE_KEY, JSON.stringify(p)); } catch {
            // the bubble stays where it was dragged for this session and forgets
            // by the next
          } }
          return p;
        });
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, []);

  const handleFabPointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    dragRef.current = { startX: e.clientX, startY: e.clientY, baseX: rect.left, baseY: rect.top, moved: false };
  };

  const user = auth.currentUser;
  const myUid = user?.uid;
  // Same story as friend requests: the Auth field is always empty here.

  /** Move the marker to the newest message on screen, and remember it. */
  const markRead = (msgs) => {
    const r = readRef.current;
    const newest = newestStampMs(msgs);
    if (newest === null || newest === r.ms) return;
    r.ms = newest;
    saveRoomRead(r.key, newest);
    setReadMs(newest);
  };

  const setOpenState = (next) => {
    openRef.current = next;
    setOpen(next);
    // Opening is reading. Done here, in the handler, rather than in an effect
    // on `open`: the marker is a stamp the listener also moves, and two
    // writers through two mechanisms is how the count version lost track.
    if (next) markRead(allMessages);
  };

  const handleFabClick = () => {
    if (suppressClickRef.current) return;
    setOpenState(!openRef.current);
  };

  useEffect(() => {
    if (!roomId) return;
    const key = roomReadKey(myUid, roomCollection, roomId);
    readRef.current = { key, ms: loadRoomRead(key), seeded: false };
    /**
     * ── DESCENDING, AND REVERSED BACK ───────────────────────────────────────
     *
     * This asked for `asc` under a limit, which is not "the last fifty
     * messages" — it is the FIRST fifty. A room that got past fifty stopped
     * delivering: the window was pinned to the oldest half of the thread, so
     * nothing new ever arrived, no badge could appear, and opening the chat
     * showed a conversation frozen some time ago. Short-lived game rooms hid
     * it; the blackjack table, whose thread never ends, is where it bites.
     *
     * So the query takes the NEWEST fifty and the list is turned back round
     * for display, since everything below it — the day dividers, the scroll to
     * the bottom — reads oldest-first. One ordered field and no `where`, so it
     * rides the automatic index and needs nothing built by hand.
     */
    const q = query(
      collection(db, roomCollection, roomId, 'chat'),
      orderBy('createdAt', 'desc'),
      limit(MESSAGE_LIMIT)
    );
    const unsub = onSnapshot(q, snap => {
      const msgs = snap.docs.map(d => ({ id: d.id, ...d.data() })).reverse();
      setMessages(msgs);
      const r = readRef.current;
      /**
       * A device that has never had this room: the history that is already
       * here is not unread (you were not here to miss it). What arrives AFTER
       * this is. And while the panel is open you are reading as it arrives, so
       * the marker keeps up.
       *
       * `seeded` RATHER THAN `r.ms === undefined`, and that distinction is the
       * whole bug the owner reported — "no notification bubble will pop up
       * when someone sends a message". An EMPTY room has no newest stamp, so
       * the seeding pass left `r.ms` undefined, and the test for "have I
       * seeded yet" stayed true forever. The first thing anybody said then ran
       * the seeding pass again and was marked read on arrival. In a lobby
       * nobody has spoken in yet — which is every lobby, for the first message
       * — that is the one message that mattered, and it was silently the only
       * one that could never raise the badge. The second message onwards did,
       * which is why it looked intermittent rather than broken.
       *
       * Seeding is a thing that happens ONCE per room, so it is tracked as
       * one, and "no marker" now means what it says: nothing here is read.
       */
      if ((r.ms === undefined && !r.seeded) || openRef.current) markRead(msgs);
      r.seeded = true;
      // The render mirror follows the working copy, including the value
      // loaded for this room a moment ago, which no handler has moved yet.
      setReadMs(r.ms);
    });
    return unsub;
    // markRead reads only refs; listing it would restart the listener on
    // every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomCollection, roomId, myUid]);

  // Somebody else's message, newer than the marker, while the panel is shut.
  const unread = useMemo(
    () => (open ? 0 : countUnread(messages, myUid, readMs === undefined ? null : readMs)),
    [messages, myUid, readMs, open],
  );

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
      /**
       * ── A MESSAGE CARRIES A uid AND A SENTENCE, AND NOTHING ELSE ──────────
       *
       * It used to carry the sender's name and photo as well, and the rules
       * validated none of the three. A crafted write could post a message that
       * looked like it came from another player — their name, their picture —
       * into a chat that children use. Neither field was doing any work the
       * uid could not do: the avatar has been resolved by uid since the photo
       * moderation went in, and the name is now resolved the same way.
       *
       * The rules refuse any other field, so this shape is not a convention
       * that can drift — see the chat block in firestore.rules.
       */
      await addDoc(collection(db, roomCollection, roomId, 'chat'), {
        uid: myUid,
        text: trimmed.slice(0, 300),
        createdAt: serverTimestamp(),
      });
    } catch {
      setText(trimmed);
    }
  };

  return (
    <>
      <button
        className={`room-chat-fab${dragging ? ' dragging' : ''}`}
        style={fabPos ? { left: fabPos.x, top: fabPos.y, right: 'auto', bottom: 'auto' } : undefined}
        onPointerDown={handleFabPointerDown}
        onClick={handleFabClick}
        aria-label="Toggle chat"
      >
        💬
        {unread > 0 && <span className="room-chat-badge">{unread > 9 ? '9+' : unread}</span>}
      </button>

      {open && (
        <div className="room-chat-panel">
          <div className="room-chat-header">
            <span>Chat</span>
            <button className="room-chat-close" onClick={() => setOpenState(false)} aria-label="Close chat">&times;</button>
          </div>

          <div className="room-chat-messages" ref={listRef}>
            {messages.length === 0 && <div className="room-chat-empty">No messages yet. Say hi!</div>}
            {messages.map((m, i) => {
              // A day divider above the first message of each day. A message
              // still waiting for its server stamp has no day yet and sits
              // under the previous one.
              const prev = i > 0 ? messages[i - 1].createdAt : null;
              const newDay = m.createdAt && (i === 0 || !sameLocalDay(prev, m.createdAt));
              return [
                newDay && <div key={`${m.id}-day`} className="room-chat-day">{formatDayLabel(m.createdAt)}</div>,
                <div key={m.id} className={`room-chat-msg${m.uid === myUid ? ' mine' : ''}`}>
                  {m.uid !== myUid && (
                    <ChatAvatar uid={m.uid} />
                  )}
                  <div className="room-chat-bubble">
                    {m.uid !== myUid && <ChatName uid={m.uid} />}
                    <div className="room-chat-text">{m.text}</div>
                    {m.createdAt && <div className="room-chat-time">{formatClockTime(m.createdAt)}</div>}
                  </div>
                </div>,
              ];
            })}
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
