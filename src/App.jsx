import { Suspense, useEffect } from "react";
import { lazyRoute } from "./utils/lazyRoute";
import { HashRouter as Router, Routes, Route } from "react-router-dom";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "./firebase";
import ProtectedRoute from "./pages/auth/ProtectedRoute";
import GameGate from "./pages/games/GameGate";
import JoinAnyGame from "./pages/games/JoinAnyGame";
import GuestGate from "./pages/auth/GuestGate";
import { playClickSound } from "./utils/sound";
import { syncDisplayName, healFriendUids } from "./utils/social/friends";
import { syncGuestFlag } from "./utils/social/guest";
import { usePlaytimeTracker } from "./hooks/usePlaytimeTracker";
import Login from "./pages/auth/Login";
import HomePage from "./pages/HomePage";
import GlobalDMToast from "./components/GlobalDMToast";
import GlobalGameToast from "./components/GlobalGameToast";
// LAZY, unlike its two siblings: it needs the market module, which brings the
// whole shop catalogue and the custom-tag machinery with it - 18kB gzipped
// that put the first load over budget when it was a static import. A sale
// can wait the half-second the chunk takes; every launch on mobile data
// cannot. Through lazyRoute so a deploy mid-session heals itself here too.
const GlobalMarketToast = lazyRoute(() => import("./components/GlobalMarketToast"));
import ReportPhotoSheet from "./components/ReportPhotoSheet";
import UpdateBanner from "./components/UpdateBanner";
import LoadingDots from "./components/LoadingDots";
import ErrorBoundary from "./components/ErrorBoundary";
import { installGlobalErrorLogging } from "./utils/errorLog";
import { startPerfMonitoring } from "./utils/perf/perfMonitor";

/**
 * What fills the screen while a route's chunk is on the wire.
 *
 * DELIBERATELY QUIET, and centred on the same dark ground every screen in this
 * app sits on. A chunk from cache arrives in tens of milliseconds, so the
 * common case is that this is never seen at all — which means the thing to
 * optimise for is what it looks like when it flashes for one frame. A spinner
 * or a card would strobe; a line of text on the background colour does not.
 */
function RouteLoading() {
  return (
    <div style={{
      minHeight: '100dvh', display: 'grid', placeItems: 'center',
      background: '#0f1c14', color: 'rgba(232, 213, 169, 0.75)',
      fontSize: '0.85rem', letterSpacing: '0.03em',
    }}>
      <LoadingDots />
    </div>
  );
}


/*
 * ── EVERY SCREEN IS ITS OWN DOWNLOAD ────────────────────────────────────────
 *
 * This file used to import all fifty-seven screens statically, which put the
 * whole arcade into one 2.7 MB bundle. Opening the app to sign in downloaded
 * Three.js, three 3D scenes, a 260-hole course catalogue and every card game
 * before it could draw a login box — on a phone, on mobile data, which is the
 * only way anybody plays this.
 *
 * WHAT STAYS EAGER is the shell: the router guards, the login screen and the
 * home page. Those are needed to render anything at all, so deferring them
 * would buy a chunk request and no time.
 *
 * Everything else is a route, and a route nobody navigated to is bytes nobody
 * needed. Rollup follows these into separate chunks by itself, and — the part
 * that matters most here — hoists what several of them share. Three.js is
 * imported by the golf, racer and Grand Prix scenes and lands in ONE shared
 * chunk fetched the first time any of the three is opened, not three times and
 * not on the login screen.
 */
const CreateAccount = lazyRoute(() => import("./pages/auth/CreateAccount"));
const ForgotPassword = lazyRoute(() => import("./pages/auth/ForgotPassword"));
const ResetPassword = lazyRoute(() => import("./pages/auth/Resetpassword"));
const EditProfile = lazyRoute(() => import("./pages/auth/EditProfile"));
const MyStatsPage = lazyRoute(() => import("./pages/MyStatsPage"));
// The legal pages. Reachable WITHOUT an account on purpose: somebody deciding
// whether to sign up is exactly the person who needs to read them, and an app
// store reviewer needs to reach them without one too.
const VerifyEmail = lazyRoute(() => import("./pages/auth/VerifyEmail"));
const Terms = lazyRoute(() => import("./pages/legal/Terms"));
const PrivacyPolicy = lazyRoute(() => import("./pages/legal/PrivacyPolicy"));
const AddFriendPage = lazyRoute(() => import("./pages/AddFriendPage"));
const JoinByLinkPage = lazyRoute(() => import("./pages/JoinByLinkPage"));
const GolfHowToPlay = lazyRoute(() => import("./pages/games/golf/GolfHowToPlay"));
const GolfAIGame = lazyRoute(() => import("./pages/games/golf/GolfAIGame"));
const GolfHostGame = lazyRoute(() => import("./pages/games/golf/GolfHostGame"));
const GolfJoinGame = lazyRoute(() => import("./pages/games/golf/GolfJoinGame"));
const GolfLobby = lazyRoute(() => import("./pages/games/golf/GolfLobby"));
const GolfMultiplayerGame = lazyRoute(() => import("./pages/games/golf/GolfMultiplayerGame"));
const FiveCrownsHowToPlay = lazyRoute(() => import("./pages/games/fivecrowns/FiveCrownsHowToPlay"));
const FiveCrownsAIGame = lazyRoute(() => import("./pages/games/fivecrowns/FiveCrownsAIGame"));
const FiveCrownsHostGame = lazyRoute(() => import("./pages/games/fivecrowns/FiveCrownsHostGame"));
const FiveCrownsJoinGame = lazyRoute(() => import("./pages/games/fivecrowns/FiveCrownsJoinGame"));
const FiveCrownsLobby = lazyRoute(() => import("./pages/games/fivecrowns/FiveCrownsLobby"));
const FiveCrownsMultiplayerGame = lazyRoute(() => import("./pages/games/fivecrowns/FiveCrownsMultiplayerGame"));
const BlackjackTable = lazyRoute(() => import("./pages/games/blackjack/BlackjackTable"));
const BlackjackHowToPlay = lazyRoute(() => import("./pages/games/blackjack/BlackjackHowToPlay"));
const CrapsGame = lazyRoute(() => import("./pages/games/craps/CrapsGame"));
const CrapsHowToPlay = lazyRoute(() => import("./pages/games/craps/CrapsHowToPlay"));
const RouletteGame = lazyRoute(() => import("./pages/games/roulette/RouletteGame"));
const RouletteHowToPlay = lazyRoute(() => import("./pages/games/roulette/RouletteHowToPlay"));
const SlotsGame = lazyRoute(() => import("./pages/games/slots/SlotsGame"));
const SlotsHowToPlay = lazyRoute(() => import("./pages/games/slots/SlotsHowToPlay"));
const DailyGolfGame = lazyRoute(() => import("./pages/games/dailyGolf/DailyGolfGame"));
const TurtleTycoonGame = lazyRoute(() => import("./pages/games/turtle/TurtleTycoonGame"));
const TurtleWarfareGame = lazyRoute(() => import("./pages/games/warfare/TurtleWarfareGame"));
const WarfareHowToPlay = lazyRoute(() => import("./pages/games/warfare/WarfareHowToPlay"));
const WeeklyGolfGame = lazyRoute(() => import("./pages/games/dailyGolf/WeeklyGolfGame"));
const GolfTournamentGame = lazyRoute(() => import("./pages/games/dailyGolf/GolfTournamentGame"));
const DailyRacerGame = lazyRoute(() => import("./pages/games/dailyRacer/DailyRacerGame"));
const WordHuntGame = lazyRoute(() => import("./pages/games/wordHunt/WordHuntGame"));
const WordHuntFriendsGame = lazyRoute(() => import("./pages/games/wordHunt/WordHuntFriendsGame"));
const GrandPrixHostGame = lazyRoute(() => import("./pages/games/grandPrix/GrandPrixHostGame"));
const GrandPrixJoinGame = lazyRoute(() => import("./pages/games/grandPrix/GrandPrixJoinGame"));
const GrandPrixLobby = lazyRoute(() => import("./pages/games/grandPrix/GrandPrixLobby"));
const GrandPrixRace = lazyRoute(() => import("./pages/games/grandPrix/GrandPrixRace"));
const GrandPrixAIGame = lazyRoute(() => import("./pages/games/grandPrix/GrandPrixAIGame"));
const GrandPrixHowToPlay = lazyRoute(() => import("./pages/games/grandPrix/GrandPrixHowToPlay"));

export default function App() {
  usePlaytimeTracker();

  // Keep every signed-in user's displayName mirrored onto their profile doc
  // — not just when they happen to open the Friends page (see syncDisplayName).
  useEffect(() => onAuthStateChanged(auth, (user) => {
    // The block list follows the signed-in user, and empties on sign-out —
    // RoomChat and the Friends page read it synchronously (blocks.js).
    // With a handler on the rejection: this runs on EVERY route the moment
    // auth resolves, so a tab booted from cache after a deploy - whose blocks
    // chunk no longer exists on the server - filed "Importing a module
    // script failed." under `promise` from /home and /word-hunt alike, on
    // builds that had been replaced hours before. Nothing is lost by
    // swallowing it: the block list only hides what the blocker sees, the
    // rules do the refusing, and lazyRoute reloads the tab the moment they
    // navigate. See prefetchModule.js for the same fault on the home screen.
    import("./utils/social/blocks")
      .then(m => m.startBlockWatch(user?.uid || null))
      .catch(() => {});
    if (!user) return;
    syncDisplayName(user);
    // Your own friendUids, rebuilt from the friendship documents, so a friend
    // can start a DM with you even if you never open the Friends page.
    healFriendUids(user.uid);
    // Marks guests as such on their own profile, so everyone else's screens
    // and the security rules can tell them apart — see syncGuestFlag.
    syncGuestFlag(user);
  }), []);

  /*
   * Installed once, for the lifetime of the app.
   *
   * The ErrorBoundary below catches what React throws during render; this
   * catches everything else, which in this codebase is most of it — a Firestore
   * write that rejects, a game loop tick, an event handler. Neither covers the
   * other, so both are needed to be able to say the app reports its errors.
   */
  useEffect(() => installGlobalErrorLogging(), []);
  /**
   * Watch what a launch actually costs on this phone, and write it down when
   * the app is closed or backgrounded.
   *
   * Started here rather than in main.jsx because it must not run before React
   * has mounted: the observers are `buffered: true`, so they still see the
   * entries that happened during startup, and starting them earlier would put
   * work in the middle of the thing being timed.
   */
  useEffect(() => startPerfMonitoring(), []);

  useEffect(() => {
    const handleClick = (e) => {
      const el = e.target.closest('button, a[href]');
      if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
      playClickSound();
    };
    document.addEventListener('click', handleClick);
    return () => document.removeEventListener('click', handleClick);
  }, []);

  return (
    <Router>
      {/* OUTSIDE the router, so a throw while rendering a route still leaves
          something on screen. Inside it, the boundary is part of the tree the
          fault is unmounting. */}
      <ErrorBoundary>
      <GlobalDMToast />
      {/* Friend requests and game invites, on every screen but home - see the file. */}
      <GlobalGameToast />
      {/* "Someone bought your item", wherever the seller is - see the file.
          Its own Suspense, with no fallback: the route Suspense below paints
          a loading screen, and a toast must never do that. */}
      <Suspense fallback={null}><GlobalMarketToast /></Suspense>
      {/* One host for the whole app. The gesture that raises it lives on
          PlayerAvatar, which every photo in the app goes through; the sheet
          cannot live there because a leaderboard is twenty avatars and would
          be twenty full-screen portals. */}
      <ReportPhotoSheet />
      <UpdateBanner />
      {/* ONE boundary around the whole tree rather than one per route. A chunk
          off a phone's cache arrives in a few tens of milliseconds, and a
          fallback per route means a different flash of a different shape
          depending on which link was tapped. */}
      <Suspense fallback={<RouteLoading />}>
      <Routes>

        {/* ── PUBLIC (no login required) ── */}
        <Route path="/" element={<Login />} />
        <Route path="/create-account" element={<CreateAccount />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />

        {/* ── THE LEGAL PAGES ARE PUBLIC, AND HAVE TO BE ────────────────────
            They were inside ProtectedRoute, which redirects anybody signed
            out to the login screen. So the Terms and the Privacy Policy were
            readable only by people who already had an account — and the sign-up
            screen now ASKS people to agree to both before they have one.
            Reported exactly that way: "when I click on terms of use or privacy
            policy, it doesn't show them and it just takes me back to the home
            page."

            Asking somebody to accept a document they are not allowed to read
            is the wrong way round however the routing got there, and it was
            wrong before the checkbox existed too: a person deciding whether to
            sign up at all could not see what they would be agreeing to.

            Neither page reads auth state — they are static text with a back
            button — so there is nothing here that needs a session. */}
        <Route path="/terms" element={<Terms />} />
        <Route path="/privacy" element={<PrivacyPolicy />} />

        {/* ── PROTECTED (redirects to / if not signed in) ── */}
        <Route element={<ProtectedRoute />}>
          <Route path="/home" element={<HomePage />} />
          {/* A guest has no profile to edit: the rules let one write nothing on
              its own document but the guest flag, so the screen would only
              refuse. The gate says so instead - see GUEST_LIMITS.account. */}
          <Route element={<GuestGate need="account" />}>
            <Route path="/edit-profile" element={<EditProfile />} />
          </Route>
          <Route path="/join/:game/:code" element={<JoinByLinkPage />} />
          {/* One join screen for every game — the code picks the game. */}
          <Route path="/join-game" element={<JoinAnyGame />} />

          <Route path="/verify-email" element={<VerifyEmail />} />

          {/* Account-only: progress and people */}
          <Route element={<GuestGate need="stats" />}>
            <Route path="/my-stats" element={<MyStatsPage />} />
          </Route>
          <Route element={<GuestGate need="friends" />}>
            <Route path="/addfriend/:code" element={<AddFriendPage />} />
          </Route>

          {/* Golf — guests may play AI and join, but not host */}
          <Route element={<GameGate game="golf" />}>
            <Route path="/golf/how-to-play" element={<GolfHowToPlay />} />
            <Route path="/golf/ai" element={<GolfAIGame />} />
            <Route path="/golf/join" element={<GolfJoinGame />} />
            <Route path="/golf/lobby/:roomId" element={<GolfLobby />} />
            <Route path="/golf/game/:roomId" element={<GolfMultiplayerGame />} />
            <Route element={<GuestGate need="hostRoom" />}>
              <Route path="/golf/host" element={<GolfHostGame />} />
            </Route>
          </Route>

          {/* Five Crowns — same split as Golf */}
          <Route element={<GameGate game="fivecrowns" />}>
            <Route path="/fivecrowns/how-to-play" element={<FiveCrownsHowToPlay />} />
            <Route path="/fivecrowns/ai" element={<FiveCrownsAIGame />} />
            <Route path="/fivecrowns/join" element={<FiveCrownsJoinGame />} />
            <Route path="/fivecrowns/lobby/:roomId" element={<FiveCrownsLobby />} />
            <Route path="/fivecrowns/game/:roomId" element={<FiveCrownsMultiplayerGame />} />
            <Route element={<GuestGate need="hostRoom" />}>
              <Route path="/fivecrowns/host" element={<FiveCrownsHostGame />} />
            </Route>
          </Route>

          {/* Casino — coin games, closed to guests entirely. The RULES pages
              sit outside that gate: they are static text, and a guest reading
              how blackjack pays before deciding on an account is the pitch
              working, not a hole in it. */}
          <Route element={<GuestGate need="casino" />}>
            <Route element={<GameGate game="blackjack" />}>
              <Route path="/blackjack/table" element={<BlackjackTable />} />
            </Route>
            <Route element={<GameGate game="craps" />}>
              <Route path="/craps/table" element={<CrapsGame />} />
            </Route>
            <Route element={<GameGate game="roulette" />}>
              <Route path="/roulette/table" element={<RouletteGame />} />
            </Route>
            <Route element={<GameGate game="slots" />}>
              <Route path="/slots/table" element={<SlotsGame />} />
            </Route>
          </Route>
          <Route element={<GameGate game="blackjack" />}>
            <Route path="/blackjack/how-to-play" element={<BlackjackHowToPlay />} />
          </Route>
          <Route element={<GameGate game="craps" />}>
            <Route path="/craps/how-to-play" element={<CrapsHowToPlay />} />
          </Route>
          <Route element={<GameGate game="roulette" />}>
            <Route path="/roulette/how-to-play" element={<RouletteHowToPlay />} />
          </Route>
          <Route element={<GameGate game="slots" />}>
            <Route path="/slots/how-to-play" element={<SlotsHowToPlay />} />
          </Route>

          {/* Dailies & weekly — leaderboard games, closed to guests */}
          {/* GOLF FOR FUN IS OPEN TO GUESTS. It sits outside the daily gate
              because it is the one golf mode that records nothing and pays a
              guest nothing (the rules let a guest write only the `guest` flag
              on their own document, and the screen knows not to try). The ads
              promise mini golf; a stranger from one gets to putt before being
              asked for anything. The daily, the weekly and the tournament stay
              behind the gate below. */}
          <Route element={<GameGate game="dailyGolf" />}>
            <Route path="/golf-for-fun" element={<DailyGolfGame startInFun />} />
          </Route>
          <Route element={<GuestGate need="daily" />}>
            <Route element={<GameGate game="dailyGolf" />}>
              <Route path="/daily-golf" element={<DailyGolfGame />} />
                            <Route path="/weekly-golf" element={<WeeklyGolfGame />} />
              {/* The weekly knockout. Same gate as the other golf: it pays real
                  prizes and the board has to know who you are. */}
              <Route path="/golf-tournament" element={<GolfTournamentGame />} />
            </Route>
            <Route element={<GameGate game="dailyRacer" />}>
              <Route path="/daily-racer" element={<DailyRacerGame />} />
            </Route>
          </Route>

          {/* The two idle games, behind their own gate. They used to share the
              dailies' gate, so a guest tapping "Open the Hatchery" was told
              about Daily Golf, the Weekly course and the Time Trial - none of
              which is a turtle. Same reason as the earners, said in the idle
              games' own words (GUEST_LIMITS.idle): a turtle is a coin balance
              with legs, a base is one with walls, and guests hold no balance. */}
          <Route element={<GuestGate need="idle" />}>
            {/* Turtle Traveler Tycoon. Admin-only for now via appConfig, not
                via the code. */}
            <Route element={<GameGate game="turtleTycoon" />}>
              <Route path="/turtle" element={<TurtleTycoonGame />} />
            </Route>

            {/* Turtle Warfare, gated the same way and for the same reason: a
                base is a coin balance with walls, and guests hold no balance.
                A guest reaching it would also be a base other people could
                raid that nobody owns. */}
            <Route element={<GameGate game="turtleWarfare" />}>
              <Route path="/warfare" element={<TurtleWarfareGame />} />
              <Route path="/warfare/how-to-play" element={<WarfareHowToPlay />} />
            </Route>
          </Route>

          {/* Word Hunt is open to guests for its Play for Fun mode, which
              records nothing and pays nothing. The daily board inside it is
              gated on can('daily') by the screen itself — the gate can't sit
              on the route, because the route serves both modes. */}
          <Route element={<GameGate game="dailyWordHunt" />}>
            <Route path="/word-hunt" element={<WordHuntGame />} />
            <Route path="/word-hunt/friends" element={<WordHuntFriendsGame />} />
            {/* joinRoomByCode returns `${gameRoute}/lobby/${code}` for every
                game, so accepting an invite lands here. One component serves
                all three — it works out which screen to show from the room's
                own phase, not from the URL. */}
            <Route path="/word-hunt/friends/lobby/:code" element={<WordHuntFriendsGame />} />
            <Route path="/word-hunt/friends/game/:code" element={<WordHuntFriendsGame />} />
          </Route>

          {/* Grand Prix — AI and joining are open to guests; hosting isn't */}
          <Route element={<GameGate game="grandPrix" />}>
            <Route path="/grand-prix/join" element={<GrandPrixJoinGame />} />
            <Route path="/grand-prix/lobby/:roomId" element={<GrandPrixLobby />} />
            <Route path="/grand-prix/race/:roomId" element={<GrandPrixRace />} />
            <Route path="/grand-prix/ai" element={<GrandPrixAIGame />} />
            <Route path="/grand-prix/how-to-play" element={<GrandPrixHowToPlay />} />
            <Route element={<GuestGate need="hostRoom" />}>
              <Route path="/grand-prix/host" element={<GrandPrixHostGame />} />
            </Route>
          </Route>

        </Route>

      </Routes>
      </Suspense>
      </ErrorBoundary>
    </Router>
  );
}
