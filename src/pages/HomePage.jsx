import { Suspense, useState, useMemo, useEffect, useRef } from "react";
import { lazyRoute } from "../utils/lazyRoute";
import { useNavigate } from "react-router-dom";
import { doc, getDoc } from "firebase/firestore";
import { db, auth } from "../firebase";
import { usePresence } from "../hooks/usePresence";
import { listenIncomingRequests, respondToFriendRequest, dismissGameInvite, clearActiveGame, fetchUserProfiles, listenFriendUids, listenUserProfiles } from "../utils/social/friends";
import { listenDMThreads } from "../utils/social/dms";
import { useGameInvites } from "../hooks/useGameInvites";
import { joinRoomByCode } from "../utils/social/joinRoom";
import { GAME_INFO, gameLabel } from "../utils/gameInfo";
import { shortName, isOnline } from "../utils/format";
import { playLobbyPing, playDMSound } from "../utils/sound";
import { isGuest } from "../utils/social/guest";
import GuestUpsell from "../components/GuestUpsell";
import GamesPage from "./GamesPage";
import LoadingDots from "../components/LoadingDots";
import "./css/HomePage.css";

/*
 * ── THE FOUR TABS ARE FOUR DOWNLOADS ────────────────────────────────────────
 *
 * Home is a tab container and only ever shows one of these at a time, but it
 * used to import all four statically — so signing in downloaded the whole shop,
 * the whole friends list and every settings panel before drawing the games
 * menu, which is the tab it opens on.
 *
 * ShopPage is the expensive one and not obviously so: it renders item previews,
 * the previews are 3D, and that pulls THREE.JS into the first thing anybody
 * loads. Splitting the routes in App.jsx alone left it there, because Home is
 * eager and Home reached it.
 *
 * GamesPage stays eager: it is the tab Home opens on, so deferring it would
 * trade a render for a round trip and show a spinner where the menu goes.
 */
const FriendsPage = lazyRoute(() => import("./FriendsPage"));
const ShopPage = lazyRoute(() => import("./ShopPage"));
const SettingsPage = lazyRoute(() => import("./SettingsPage"));

// How often to refresh the global "last seen" timestamp while the app is open.
// Friends only need a rough sense of "online now" vs "last seen X ago", so this
// can be much less frequent than the in-game presence heartbeats.
const PRESENCE_INTERVAL_MS = 45_000;


export default function HomePage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState("games");
  const [toast, setToast] = useState(null); // { msg, id, type?: 'request'|'invite', data? }
  const [incomingRequestCount, setIncomingRequestCount] = useState(0);
  const [dmUnreadCount, setDmUnreadCount] = useState(0);

  const user = auth.currentUser;
  const uid = user?.uid;
  const displayName = user?.displayName || user?.email?.split('@')[0] || 'Player';
  const userDocRef = useMemo(() => (uid ? doc(db, "users", uid) : null), [uid]);
  usePresence(userDocRef, PRESENCE_INTERVAL_MS);

  const invites = useGameInvites(uid);
  const mailCount = incomingRequestCount + invites.length + dmUnreadCount;

  const [rejoinGame, setRejoinGame] = useState(null); // { label, route } | null

  // Pick up a one-shot message left by a game screen before it redirected
  // here — e.g. "The host ended the game."
  useEffect(() => {
    const msg = sessionStorage.getItem('homeToast');
    if (msg) {
      sessionStorage.removeItem('homeToast');
      setToast({ msg, id: Date.now() });
    }
  }, []);

  // If the user closed the app mid-game, check whether that game is still
  // in progress and, if so, offer a one-tap way back in without making them
  // dig up the room code.
  useEffect(() => {
    if (!uid) return;
    (async () => {
      try {
        const userSnap = await getDoc(doc(db, "users", uid));
        const activeGame = userSnap.exists() ? userSnap.data().activeGame : null;
        if (!activeGame || activeGame.status !== "playing") return;

        const info = GAME_INFO[activeGame.game];
        if (!info) { clearActiveGame(uid); return; }

        const roomSnap = await getDoc(doc(db, info.collection, activeGame.roomCode));
        const roomData = roomSnap.exists() ? roomSnap.data() : null;
        const stillInProgress = roomData?.status === "playing"
          && roomData.gameState?.phase !== "gameOver"
          && roomData.players?.some(p => p.uid === uid);

        if (stillInProgress) {
          setRejoinGame({ label: info.label, route: `${info.route}/game/${activeGame.roomCode}` });
        } else {
          clearActiveGame(uid);
        }
      } catch {
        // the rejoin card is a convenience; if the room cannot be read the
        // player still has every game on the menu below it
      }
    })();
  }, [uid]);

  useEffect(() => {
    if (!toast) return;
    // Give actionable toasts (friend requests / game invites) more time to respond to.
    const duration = toast.type ? 8000 : 3500;
    const t = setTimeout(() => setToast(null), duration);
    return () => clearTimeout(t);
  }, [toast?.id]);

  // Pop a toast for any newly-arrived friend request or game invite, no
  // matter which tab the user is currently on (mirrors the "player left"
  // toast shown mid-game).
  const seenRequestIds = useRef(null);
  const seenInviteIds = useRef(null);

  useEffect(() => {
    if (!uid) return;
    const unsubRequests = listenIncomingRequests(uid, (requests) => {
      setIncomingRequestCount(requests.length);
      const ids = new Set(requests.map(r => r.id));
      if (seenRequestIds.current) {
        for (const r of requests) {
          if (!seenRequestIds.current.has(r.id)) {
            setToast({ msg: `${shortName(r.fromName)} sent you a friend request`, id: Date.now(), type: 'request', data: r });
            playLobbyPing();
          }
        }
      }
      seenRequestIds.current = ids;
    });

    return () => { unsubRequests(); };
  }, [uid]);

  // Pop a toast for any newly-arrived (and still valid) game invite.
  useEffect(() => {
    const ids = new Set(invites.map(i => i.id));
    if (seenInviteIds.current) {
      for (const inv of invites) {
        if (!seenInviteIds.current.has(inv.id)) {
          const label = gameLabel(inv.game);
          setToast({ msg: `${shortName(inv.fromName)} invited you to ${label}`, id: Date.now(), type: 'invite', data: inv });
          playLobbyPing();
        }
      }
    }
    seenInviteIds.current = ids;
  }, [invites]);

  // Track DM unread totals for the Friends-tab badge, and pop a toast for any
  // newly-arrived DM (per-thread unread count going up for an incoming message).
  const seenDmUnreadRef = useRef(null);

  useEffect(() => {
    if (!uid) return;
    return listenDMThreads(uid, (threads) => {
      let total = 0;
      const counts = new Map();
      for (const t of threads) {
        const count = t.unread?.[uid] || 0;
        total += count;
        counts.set(t.id, count);
      }
      setDmUnreadCount(total);

      if (seenDmUnreadRef.current) {
        for (const t of threads) {
          const prevCount = seenDmUnreadRef.current.get(t.id) || 0;
          const curCount = counts.get(t.id) || 0;
          if (curCount > prevCount && t.lastSenderUid && t.lastSenderUid !== uid) {
            const otherUid = (t.uids || []).find(u => u !== uid);
            if (otherUid) {
              fetchUserProfiles([otherUid]).then(([profile]) => {
                const preview = (t.lastMessage || '').slice(0, 60);
                setToast({
                  msg: `${shortName(profile?.displayName || 'Someone')}: ${preview}`,
                  id: Date.now(),
                  type: 'dm',
                  data: { uid: otherUid },
                });
                playDMSound();
              }).catch(() => {});
            }
          }
        }
      }
      seenDmUnreadRef.current = counts;
    });
  }, [uid]);

  // Pop a toast when a friend's presence heartbeat (lastSeen) transitions
  // into the "online" window — i.e. they just opened the app. The baseline
  // snapshot (whoever's already online when we start listening) is recorded
  // without a toast so we only notify on offline→online transitions.
  const [friendUids, setFriendUids] = useState([]);
  const seenOnlineRef = useRef(null);

  useEffect(() => {
    if (!uid) return;
    return listenFriendUids(uid, (uids) => {
      setFriendUids(prev => {
        const a = [...prev].sort().join(',');
        const b = [...uids].sort().join(',');
        return a === b ? prev : uids;
      });
    });
  }, [uid]);

  useEffect(() => {
    if (!uid || friendUids.length === 0) return;
    seenOnlineRef.current = null;
    return listenUserProfiles(friendUids, (profiles) => {
      const prev = seenOnlineRef.current;
      const next = new Map();
      let notified = null; // lazy-loaded from sessionStorage
      for (const p of profiles) {
        const online = isOnline(p.lastSeen);
        next.set(p.uid, online);
        // Only fire the toast when the friend transitions offline→online AND we
        // haven't already notified for them this session (prevents re-firing every
        // time the component remounts due to Firestore's cached→server two-shot).
        if (prev !== null && online && !prev.get(p.uid)) {
          if (!notified) {
            try { notified = new Set(JSON.parse(sessionStorage.getItem('onlineToasted') || '[]')); }
            catch { notified = new Set(); }
          }
          if (!notified.has(p.uid)) {
            setToast({ msg: `${shortName(p.displayName || 'A friend')} is now online`, id: Date.now() });
            playLobbyPing();
            notified.add(p.uid);
            try { sessionStorage.setItem('onlineToasted', JSON.stringify([...notified])); } catch {
              // remembering which friends were announced is per-session polish —
              // worst case is one repeated toast
            }
          }
        }
      }
      seenOnlineRef.current = next;
    });
  }, [uid, friendUids]);

  const handleAcceptRequest = (request) => {
    respondToFriendRequest(request, true).catch(() => {});
    setToast(null);
  };

  const handleDeclineRequest = (request) => {
    respondToFriendRequest(request, false).catch(() => {});
    setToast(null);
  };

  const handleAcceptInvite = async (invite) => {
    const info = GAME_INFO[invite.game];
    if (!info) { setToast(null); return; }
    try {
      const route = await joinRoomByCode({
        roomCollection: info.collection, gameRoute: info.route,
        code: invite.roomCode, user, displayName,
      });
      dismissGameInvite(invite.id).catch(() => {});
      setToast(null);
      navigate(route);
    } catch {
      setToast(null);
    }
  };

  const handleDismissInvite = (invite) => {
    dismissGameInvite(invite.id).catch(() => {});
    setToast(null);
  };

  const handleViewDM = (data) => {
    sessionStorage.setItem('openDMUid', data.uid);
    setTab('friends');
    setToast(null);
  };

  return (
    <div className="home-container">
      {rejoinGame && (
        <button className="home-rejoin-btn" onClick={() => navigate(rejoinGame.route)}>
          🔄 Rejoin {rejoinGame.label} Game
        </button>
      )}
      {toast && (
        <div className="home-toast">
          <span className="home-toast-msg">{toast.msg}</span>
          {toast.type === 'request' && (
            <div className="home-toast-actions">
              <button className="home-toast-btn primary" onClick={() => handleAcceptRequest(toast.data)}>Accept</button>
              <button className="home-toast-btn" onClick={() => handleDeclineRequest(toast.data)}>Decline</button>
            </div>
          )}
          {toast.type === 'invite' && (
            <div className="home-toast-actions">
              <button className="home-toast-btn primary" onClick={() => handleAcceptInvite(toast.data)}>Join</button>
              <button className="home-toast-btn" onClick={() => handleDismissInvite(toast.data)}>Dismiss</button>
            </div>
          )}
          {toast.type === 'dm' && (
            <div className="home-toast-actions">
              <button className="home-toast-btn primary" onClick={() => handleViewDM(toast.data)}>View</button>
              <button className="home-toast-btn" onClick={() => setToast(null)}>Dismiss</button>
            </div>
          )}
        </div>
      )}
      <div className="page-content">
        {/* One boundary around the tab body. The nav bar below stays put while
            a tab arrives, so the screen never loses its shape. */}
        <Suspense fallback={<div className="hp-tab-loading"><LoadingDots /></div>}>
        {tab === "friends" && (isGuest(auth.currentUser)
          // Already on /home, so "keep looking around" has to move the tab —
          // navigating home from home would do nothing.
          ? <GuestUpsell capability="friends" page onDismiss={() => setTab("games")} />
          : <FriendsPage />)}
        {tab === "games" && <GamesPage onOpenSettings={() => setTab("settings")} />}
        {tab === "shop" && <ShopPage />}
        {tab === "settings" && <SettingsPage />}
        </Suspense>
      </div>

      {/* Bottom Banner — bar spans the window, buttons stay centred (see CSS) */}
      <div className="bottom-nav">
        <div className="bottom-nav-inner">
          <button
            className={tab === "friends" ? "nav-btn active" : "nav-btn"}
            onClick={() => setTab("friends")}
          >
            👥 Friends
            {mailCount > 0 && <span className="nav-mail-badge">{mailCount > 9 ? '9+' : mailCount}</span>}
          </button>

          <button
            className={tab === "games" ? "nav-btn active" : "nav-btn"}
            onClick={() => setTab("games")}
          >
            🎮 Games
          </button>

          <button
            className={tab === "shop" ? "nav-btn active" : "nav-btn"}
            onClick={() => setTab("shop")}
          >
            🛍️ Shop
          </button>
        </div>
      </div>
    </div>
  );
}
