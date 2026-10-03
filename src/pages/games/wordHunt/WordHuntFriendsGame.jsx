/**
 * WordHuntFriendsGame — a room code, up to ten people, one board, ninety
 * seconds, and a reveal at the end.
 *
 * ── WHY THIS IS ITS OWN SCREEN AND NOT A THIRD MODE IN WordHuntGame ─────────
 *
 * WordHuntGame already has two modes and nine hundred lines, and almost none of
 * what a room needs — a lobby, a start barrier, everybody's submissions, a
 * reveal that plays in phases — has anything to say to the daily board. Bolting
 * a third mode on would have meant every `if (mode === …)` in that file growing
 * a third arm, on the screen that owns the app's one ranked leaderboard.
 *
 * What the two DO share is the fiddly part — dragging a path across the grid —
 * and that is shared properly, as useWordTrace. See the note in that file.
 *
 * ── THE START BARRIER ───────────────────────────────────────────────────────
 *
 * Reused from Grand Prix, where it was arrived at the hard way. The host must
 * not write "go" when it taps Start: its own write echoes locally with zero
 * delay while joiners see it a network round-trip later, so the host gets a
 * real head start on a round where every second is a word. Instead everyone
 * reports `loaded`, the host fires a go signal whose value is never compared to
 * a clock, and each phone runs its own fixed countdown from the moment the
 * signal ARRIVES. See wordHuntRoomStore.js.
 */
import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { auth } from '../../../firebase';
import PlayerAvatar from '../../../components/PlayerAvatar';
import ReadyRoster from './components/ReadyRoster';
import ReadyUpButton from '../../../components/ReadyUpButton';
import { useRoomReady } from '../../../hooks/useRoomReady';
import RoomChat from '../../../components/RoomChat';
import GuestUpsell from '../../../components/GuestUpsell';
import { can } from '../../../utils/social/guest';
import { boardStyle } from './utils/boards';
import { fetchEquipped } from '../../../utils/economy/shop';
import InviteFriendButton from '../../../components/InviteFriendButton';
import ShareCodeButton from '../../../components/ShareCodeButton';
import ConfirmModal from '../../../components/ConfirmModal';
import LoadingDots from '../../../components/LoadingDots';
import { useWordTrace } from '../../../hooks/useWordTrace';
import { useRevealCatchUp } from '../../../hooks/useRevealCatchUp';
import { useSessionWins } from '../../../hooks/useSessionWins';
import { useVersusWinReport } from '../../../hooks/useVersusWinReport';
import { setActiveGame, clearActiveGame } from '../../../utils/social/friends';
import {
  playCardPlaceSound, playBJWinSound, playCountdownTick, playRoundEndSound,
} from '../../../utils/sound';
import {
  GRID, MIN_WORD_LEN, WORD_HUNT_SECONDS, getRandomBoard, wordFromPath, scoreForWord,
  coinsForRound,
} from './utils/gameLogic';
import { loadDictionary, awardFunRoundCoins } from '../../../utils/daily/dailyWordHunt';
import {
  MAX_ROOM_PLAYERS, buildReveal, standings, readyToReveal, allReady, SUBMIT_GRACE_MS,
  entriesForRound,
  stepWait, revealEntries, revealReady, revealIndex, TALLY_GRACE_MS,
  revealHold, revealMissing, friendsRoundWin, roundWinners, lateRevealUids,
} from './utils/wordHuntRoom';
import { reportWordHuntRound, reportVersusWin } from '../../../utils/daily/challengeHooks';
import {
  createRoom, listenRoom, listenEntries, markLoaded, fireGo, beginRound,
  submitEntry, revealRoom, nextRound, closeRoom, leaveRoom, markRoundEnded,
  GO_FALLBACK_MS, setRevealStep, markRevealSeen, adoptRevealEntries,
} from './utils/wordHuntRoomStore';
import '../dailyGolf/css/DailyGolf.css';
import './css/WordHunt.css';
import './css/WordHuntFriends.css';
import BestWordBoard from './components/BestWordBoard';
import RoundPayLine from './components/RoundPayLine';
import FinalTable from './components/FinalTable';
import RevealStage from './components/RevealStage';
import WordBanner from './components/WordBanner';
import { longestWord } from './utils/bestWord';

/** Countdown before a round, in seconds. Long enough to put a thumb down. */
const COUNT_FROM = 3;
/** How long each reveal step holds on screen. */
const STEP_MS = { shared: 1400, player: 2200, winner: 1e9 };
/** How long a phone that fell behind the room holds each step it missed. Long
 *  enough to read a word and the faces beside it; shorter than a shared step,
 *  so it catches the room up rather than trailing it for ever. */
const CATCH_UP_MS = 1000;
/** Seconds left at which the clock starts ticking audibly, as the solo board. */
const COUNTDOWN_TICK_FROM = 10;

export default function WordHuntFriendsGame() {
  const navigate = useNavigate();
  /**
   * An accepted invite lands on /word-hunt/friends/lobby/:code — that is the
   * route joinRoomByCode returns for every game in the app, and it has already
   * added this player to the room by the time we get here. So a code in the URL
   * means "you are in, open it", not "try to join".
   */
  const { code: codeFromUrl } = useParams();
  const user = auth.currentUser;
  const myUid = user?.uid;
  const myName = user?.displayName || 'Player';

  /**
   * THE URL WINS, EVERY RENDER. This used to be `useState(codeFromUrl)` - the
   * URL read once, at mount. A host's own screen has no code in the URL at
   * all (createRoom puts it in state, at /word-hunt/friends), and both that
   * route and /word-hunt/friends/lobby/:code render this one component, so
   * when a host accepted an invite to somebody else's room the URL moved to
   * the other room and the screen did not: it kept showing the room they
   * were hosting. "When a player is in a room that they hosted and they get
   * an invite to join another game they couldn't join." The code is derived
   * now - the URL's when there is one, the hosted one otherwise - so a route
   * change is a room change.
   */
  const [hostedCode, setHostedCode] = useState(null);
  const code = codeFromUrl ? codeFromUrl.toUpperCase() : hostedCode;
  /**
   * The room, but only if it is THIS code's. The listener for the old room is
   * unsubscribed when the code changes, but the state it last set is still
   * here until the new room's first snapshot lands - and `isHost` read off
   * it would be true for a room you were only invited to. Every snapshot is
   * tagged with the code it was streamed for and a mismatch reads as "not
   * loaded yet", which is the truth.
   */
  const [roomState, setRoom] = useState(null);
  const room = roomState && roomState._for === code ? roomState : null;
  const navigateRef = useRef(navigate);
  useEffect(() => { navigateRef.current = navigate; }, [navigate]);
  const [entries, setEntries] = useState([]);
  const [readyPending, setReadyPending] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);

  // ── ROUND STATE ───────────────────────────────────────────────────────────
  const [count, setCount] = useState(null);      // 3, 2, 1 then null
  const [secondsLeft, setSecondsLeft] = useState(WORD_HUNT_SECONDS);
  const [found, setFound] = useState([]);
  const [banner, setBanner] = useState(null);
  const [boardSkin, setBoardSkin] = useState(null);
  // Which player's word list is open on the final table. One at a time —
  // a screen of open lists on a phone is a scroll, not a comparison.
  const [openUid, setOpenUid] = useState(null);
  /**
   * What this round paid, for the reveal: { paid, status, worth }. Null until
   * the buzzer, and null again when the next round opens, so a line from the
   * last round can never sit under this round's table. `worth` is what the
   * round was worth before the daily allowance trimmed it, which is the
   * figure a guest is told an account would have been paid.
   */
  const [roundPay, setRoundPay] = useState(null);
  const gridRef = useRef(null);
  const dictRef = useRef(null);
  const foundRef = useRef([]);
  const submittedRef = useRef(false);
  const goSeenRef = useRef(false);
  // When the reveal's current step should END. Held so a re-render resumes it
  // rather than starting it again — see stepWait.
  const stepDeadlineRef = useRef(0);
  const timersRef = useRef([]);
  // Optional-called: a test that stands in for the hook may hand back no reset.
  const resetTraceRef = useRef(null);

  const isHost = room?.hostUid === myUid;
  const players = useMemo(() => room?.players || [], [room]);
  // Up here with the other hooks: the screens below sit behind early returns,
  // and a hook after one of those runs in a different order on a render that
  // takes a different branch. Fire and forget was the bug this replaces — a
  // refused write left the button green on a value only this phone had.
  const ready = room?.ready || {};
  const { isReady: iAmReady, toggle: toggleReady, refused: readyRefused }
    = useRoomReady({ roomCollection: 'wordHuntRooms', roomId: code, uid: myUid, ready, pending: readyPending });
  // The seed is pulled out first so the memo depends on a plain string rather
  // than on an optional chain into a changing object — the React compiler
  // refuses to preserve the second shape ("existing memoization could not be
  // preserved"), and an un-memoised board here would re-shake the dice on
  // every snapshot, which is every keystroke of somebody else's round.
  const boardSeed = room?.boardSeed ?? null;
  const board = useMemo(
    () => (boardSeed ? getRandomBoard(() => boardSeed) : null),
    [boardSeed],
  );

  // As state too, for the longest-word card on the reveal, which is derived
  // during render and cannot read a ref.
  const [dict, setDict] = useState(null);
  useEffect(() => {
    loadDictionary().then(s => { dictRef.current = s; setDict(s); }).catch(() => {});
  }, []);
  // The board skin the player owns and has equipped — the same one the solo
  // game uses, so a room round looks like their Word Hunt, not a stock one.
  useEffect(() => {
    fetchEquipped(myUid).then(eq => setBoardSkin(eq?.wordBoard || null)).catch(() => {});
  }, [myUid]);
  useEffect(() => () => timersRef.current.forEach(clearTimeout), []);

  useEffect(() => {
    if (!code) return undefined;
    const a = listenRoom(code, (data, pending) => {
      if (!data) {
        setRoom(null); setHostedCode(null); setError('The host closed the room.');
        // A room that came from the URL has to leave the URL too, or the
        // derived code would put the closed room straight back. Through a
        // ref: `navigate` is not a stable identity under every router, and
        // as a dependency here it re-subscribed the room on every render.
        if (codeFromUrl) navigateRef.current('/word-hunt/friends', { replace: true });
        return;
      }
      setRoom({ ...data, _for: code });
      setReadyPending(pending);   // see useRoomReady: unacknowledged, not ready
    });
    const b = listenEntries(code, setEntries);
    return () => { a(); b(); };
  }, [code, codeFromUrl]);

  /**
   * A HOST WHO ACCEPTS AN INVITE CLOSES THE ROOM THEY WERE HOSTING. A Word
   * Hunt room does not migrate (see leaveRoom), so leaving one as host by any
   * door closes it - the back button says so in a confirm. Accepting an
   * invite is a door with no confirm, and without this it left the old room
   * open with a host who was never coming back and a lobby that could not
   * start. Keyed on the code CHANGING, not on unmount: StrictMode mounts,
   * cleans up and mounts again in development, and a cleanup that closed
   * rooms would close every room the moment it opened there.
   */
  const prevRoomRef = useRef({ code: null, host: false });
  // Only while the code is still the one the flag is about: on the render
  // that changes the code, `room` is already null (its snapshot is tagged
  // for the old code) and isHost reads false - and this effect runs before
  // the one below, so without the guard it would erase "was host" just
  // before it was needed.
  useEffect(() => {
    if (prevRoomRef.current.code === code) prevRoomRef.current.host = isHost;
  }, [isHost, code]);
  useEffect(() => {
    const prev = prevRoomRef.current;
    if (prev.code && prev.code !== code && prev.host && myUid) {
      leaveRoom(prev.code, myUid, true).catch(() => {});
    }
    prevRoomRef.current = { code, host: false };
  }, [code, myUid]);

  useEffect(() => {
    if (!myUid || !code) return undefined;
    setActiveGame(myUid, { game: 'wordHunt', roomCode: code, status: 'friends' });
    return () => clearActiveGame(myUid);
  }, [myUid, code]);

  // ── HOST / JOIN ───────────────────────────────────────────────────────────
  /**
   * Run a room action, and put a failure on the SCREEN rather than in the log.
   *
   * beginRound, nextRound and leaveRoom were all called straight from an
   * onClick with nothing catching them, so a refused or dropped write became an
   * unhandled promise rejection — which is how two "Missing or insufficient
   * permissions." faults reached the crash log with no sign of anything wrong
   * in the app. The permission itself is fixed in firestore.rules; this is the
   * other half, because a flat battery or a dead tunnel produces exactly the
   * same rejection and always will.
   */
  const run = useCallback(async (fn, msg) => {
    setError('');
    try { await fn(); } catch { setError(msg); }
  }, []);

  // A guest tapping Host gets the pitch, not a room. The rule (roomCreateOk)
  // is what refuses the write; this is the screen saying why before it is
  // tried. Joining a friend's room is open to guests, as everywhere else.
  const [upsell, setUpsell] = useState(null);
  const handleHost = async () => {
    if (!myUid) return;
    if (!can('hostRoom')) { setUpsell('hostRoom'); return; }
    setBusy(true); setError('');
    try { setHostedCode(await createRoom(myUid, myName)); }
    catch { setError('Could not open a room. Check your connection.'); }
    setBusy(false);
  };

  // ── THE BARRIER, THEN THE COUNTDOWN ───────────────────────────────────────
  //
  // Everyone reports loaded once their board exists; the host fires go when
  // they all have, or when the fallback window closes so one stuck phone
  // cannot hold the room forever.
  useEffect(() => {
    if (room?.phase !== 'loading' || !board || !myUid || !code) return;
    markLoaded(code, myUid);
  }, [room?.phase, board, myUid, code]);

  useEffect(() => {
    if (!isHost || room?.phase !== 'loading' || !code) return undefined;
    const everyone = players.every(p => room?.loaded?.[p.uid]);
    if (everyone) { fireGo(code); return undefined; }
    const t = setTimeout(() => fireGo(code), GO_FALLBACK_MS);
    return () => clearTimeout(t);
  }, [isHost, room?.phase, room?.loaded, players, code]);

  // The go signal ARRIVING is the start gun — never its value, which is only a
  // session tag. Comparing a host's wall clock to other phones' clocks is the
  // bug this replaces.
  useEffect(() => {
    if (room?.phase !== 'playing' || goSeenRef.current) return;
    goSeenRef.current = true;
    submittedRef.current = false;
    foundRef.current = [];
    // LAST ROUND'S CLOCK DIES HERE. The timers were cleared only on unmount,
    // so a phone that rejoined at 45 seconds ran its own 3+90 past the room's
    // buzzer, and if the host dealt again first, that stale chain reached
    // zero in the middle of round two: it submitted an entry under round
    // one's number, paid round two's half-built tally, and set the flag so
    // round two's real buzzer paid nothing. Found by the payout review, not
    // by a player, but "my round didn't pay" is what it would have been.
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
    let n = COUNT_FROM;
    // EVERY setState here is deferred by a tick. Doing them synchronously in
    // the effect body cascades renders — the lint rule says so, and this
    // particular effect fires on the exact frame the go signal lands, which is
    // the one moment in the round where a stutter is expensive.
    const open = () => {
      setFound([]); setSecondsLeft(WORD_HUNT_SECONDS); setCount(n);
      setOpenUid(null); setRoundPay(null);
      stepDeadlineRef.current = 0;
      // THE TRACE FROM THE LAST ROUND. A finger still on the grid when the
      // clock hit zero never sent its pointer-up - the grid had unmounted
      // for the reveal - so the hook kept that half-drawn path, and the
      // next round dealt with it already lit: "when I started a new game
      // this line was already there". Cleared as the round opens.
      resetTraceRef.current?.();
    };
    timersRef.current.push(setTimeout(open, 0));
    // THE 3-2-1, OUT LOUD. The solo board ticks its countdown and its last ten
    // seconds and the room did neither, so a round here started and ran out in
    // silence — reported as "the count down doesn't have any sound" and "the 10
    // second timer sound isn't there either".
    playCountdownTick(false);
    let lastTick = null;
    const tick = () => {
      n -= 1;
      if (n > 0) {
        setCount(n);
        playCountdownTick(n <= 1);      // the last one is the higher note
        timersRef.current.push(setTimeout(tick, 1000));
        return;
      }
      setCount(null);
      const endsAt = Date.now() + WORD_HUNT_SECONDS * 1000;
      const beat = () => {
        const left = Math.max(0, Math.round((endsAt - Date.now()) / 1000));
        setSecondsLeft(left);
        // Gated on the whole second CHANGING, because the bar is polled four
        // times a second and would otherwise tick four times a second.
        if (left > 0 && left <= COUNTDOWN_TICK_FROM && left !== lastTick) {
          lastTick = left;
          playCountdownTick(left <= 3);
        }
        if (left > 0) { timersRef.current.push(setTimeout(beat, 250)); return; }
        if (!submittedRef.current) {
          submittedRef.current = true;
          playRoundEndSound();
          submitEntry(code, myUid, myName, foundRef.current.map(f => f.word), room?.round)
            .catch(() => {});
          // ── THE ROUND PAYS, THE SAME WAY PLAY FOR FUN DOES ──────────────
          // Once per round, at the buzzer, guarded by the same flag as the
          // entry so a phone that ticks past zero twice cannot pay twice.
          // Through the for-fun helper - same write, same 5,000-a-day cap
          // shared with Play for Fun, guests refused - so no new rule was
          // needed; see the note on awardFunRoundCoins. Points are this
          // phone's own tally, self-reported like every score here, and the
          // rule bounds the amount rather than checking the words.
          const points = foundRef.current.reduce((s, f) => s + f.points, 0);
          awardFunRoundCoins(myUid, points, { friends: true })
            .then(r => setRoundPay({ ...r, worth: coinsForRound(points) }))
            .catch(() => {});
          // AND IT COUNTS FOR THE DAILY CHALLENGES. "When playing with
          // friends, it doesn't work with the daily challenges" - the solo
          // board has always reported its round here and a room reported
          // nothing, so an evening with the family moved "find 40 words"
          // not at all. Same call, same five metrics. No "really played"
          // guard like the solo board's: this runs at the BUZZER and nowhere
          // else, so the 90 seconds have run (leaving early navigates away).
          reportWordHuntRound(myUid, points, foundRef.current);
        }
      };
      beat();
    };
    timersRef.current.push(setTimeout(tick, 1000));
  }, [room?.phase, code, myUid, myName, room?.round]);

  // RE-ARMED ON 'loading' AS WELL AS 'lobby'. Play again now deals the next
  // round straight from the reveal, so a room can reach 'playing' without ever
  // passing through the lobby — and with only the lobby re-arming this, the
  // second round's go signal was ignored: no countdown, no clock, no round.
  useEffect(() => {
    if (room?.phase === 'lobby' || room?.phase === 'loading') goSeenRef.current = false;
  }, [room?.phase]);

  // ONLY THIS ROUND'S ENTRIES, everywhere below. Play again clears the old
  // ones after the phase moves, so for a moment the barrier is up and last
  // round's documents still exist — see entriesForRound for what an unfiltered
  // read of that moment does to the reveal gate.
  const roundEntries = useMemo(
    () => entriesForRound(entries, room?.round), [entries, room?.round],
  );

  /**
   * Host decides when the reveal starts: everybody in, or the grace expired.
   *
   * ── THE GRACE THAT COULD NEVER EXPIRE ──────────────────────────────────────
   *
   * readyToReveal takes the instant the round ended and gives up waiting
   * SUBMIT_GRACE_MS after it. This used to hand it `Date.now() - 1`, so the
   * elapsed time was a millisecond every single time it was asked, always less
   * than the grace, and the give-up branch was unreachable code. The only way a
   * reveal could ever start was for every player to submit — so one phone
   * that locked its screen held everybody else on a dead board with no way out
   * but closing the room.
   *
   * The round's end is now written to the room when the host's own clock
   * reaches zero, and read back from there.
   */
  useEffect(() => {
    if (!isHost || room?.phase !== 'playing' || secondsLeft > 0 || !code) return undefined;
    if (room?.roundEndedAt == null) { markRoundEnded(code); return undefined; }
    const done = new Set(roundEntries.filter(e => e.done).map(e => e.uid));
    if (players.every(p => done.has(p.uid))) { revealRoom(code, roundEntries.map(e => e.uid)); return undefined; }
    const fire = () => {
      if (readyToReveal({ players, entries: roundEntries, endedAt: room.roundEndedAt, now: Date.now() })) {
        revealRoom(code, roundEntries.map(e => e.uid));
      }
    };
    // Wake up exactly when the grace runs out rather than on a fixed poll, so a
    // room whose straggler never arrives moves on the moment it is entitled to.
    const wait = Math.max(0, room.roundEndedAt + SUBMIT_GRACE_MS - Date.now());
    const t = setTimeout(fire, wait);
    return () => clearTimeout(t);
  }, [isHost, room?.phase, room?.roundEndedAt, secondsLeft, roundEntries, players, code]);

  // The verdict on a word comes down by itself, as it does on the solo board.
  // The room had no timer, so "XYZ - not a word" sat there until the next
  // word replaced it, hid the live trace for the whole round, and was still
  // up when the next round dealt - "the last word you spelt on the previous
  // game will be there waiting". This timer is the whole fix for that too:
  // the 3-2-1 before a round is longer than the verdict lives, so a reset on
  // round start was tried, could not be made to fail a test, and was removed.
  useEffect(() => {
    if (!banner) return undefined;
    const t = setTimeout(() => setBanner(null), 1400);
    return () => clearTimeout(t);
  }, [banner]);

  // ── PLAYING ───────────────────────────────────────────────────────────────
  const playing = room?.phase === 'playing' && count === null && secondsLeft > 0;

  const onWord = useCallback((p) => {
    if (!board) return;
    const word = wordFromPath(board, p);
    if (word.length < MIN_WORD_LEN) return;
    if (foundRef.current.some(f => f.word === word)) {
      setBanner({ text: 'Already found!', kind: 'dup', id: Date.now() }); return;
    }
    if (!dictRef.current?.has(word.toLowerCase())) {
      setBanner({ text: `${word} — not a word`, kind: 'bad', id: Date.now() }); return;
    }
    const next = [...foundRef.current, { word, points: scoreForWord(word) }];
    foundRef.current = next;
    setFound(next);
    // THE DING. The solo board plays this on every accepted word and the room
    // did not, so finding one here was silent — reported as "when someone gets
    // a word it doesn't give us the ding sound". onTouch already ticks per
    // tile; this is the one that says the word counted.
    playBJWinSound();
    setBanner({ text: `${word} +${scoreForWord(word)}`, kind: 'good', id: Date.now() });
  }, [board]);

  const { path, handlers, reset: resetTrace } = useWordTrace({
    gridRef, active: playing, onWord, onTouch: playCardPlaceSound,
  });
  // Handed to the round-start effect above through a ref: the hook is called
  // after that effect is declared, and the effect must not depend on it.
  useEffect(() => { resetTraceRef.current = resetTrace; }, [resetTrace]);

  // ── THE REVEAL ────────────────────────────────────────────────────────────
  // The list every phone builds is the SAME list: only the entries the host
  // named, and only once all of them are here — see revealEntries.
  const tallyingRaw = room?.phase === 'reveal'
    && !revealReady({ revealUids: room?.revealUids, entries: roundEntries, players });
  // "Tallying" gives up after TALLY_GRACE_MS (see revealReady for the
  // report). The expiry is remembered against the reveal it belongs to -
  // endedAt is written when the reveal opens and changes every round - so it
  // needs no reset, and a new round starts patient again.
  const [tallyExpiredFor, setTallyExpiredFor] = useState(null);
  const tallyExpired = tallyingRaw && room?.endedAt != null && tallyExpiredFor === room.endedAt;
  const tallying = tallyingRaw && !tallyExpired;
  useEffect(() => {
    if (!tallyingRaw || tallyExpired || room?.endedAt == null) return undefined;
    const endedAt = room.endedAt;
    const t = setTimeout(() => setTallyExpiredFor(endedAt), Math.max(0, endedAt + TALLY_GRACE_MS - Date.now()));
    return () => clearTimeout(t);
  }, [tallyingRaw, tallyExpired, room?.endedAt]);
  const steps = useMemo(
    () => (room?.phase === 'reveal' && !tallying
      ? buildReveal(revealEntries(roundEntries, room?.revealUids)) : []),
    [room?.phase, tallying, roundEntries, room?.revealUids],
  );
  // The step is the ROOM's, not this phone's - the host advances it and
  // everybody renders it. Clamped, so a list still arriving cannot be
  // indexed past its end.
  const stepIdx = revealIndex({ revealStep: room?.revealStep, stepsLength: steps.length });
  // The step this phone SHOWS trails the room's and catches up one at a time,
  // so a step folded into a later snapshot is still drawn - "it will show for
  // some people at times ... other times show for no one". See the hook.
  const shownIdx = useRevealCatchUp({
    active: room?.phase === 'reveal' && steps.length > 0,
    revealKey: room?.endedAt, target: stepIdx, dwellMs: CATCH_UP_MS,
  });
  const table = useMemo(() => standings(roundEntries), [roundEntries]);
  // The longest word that was on this board, shown once the reveal has run.
  // Memoised on the board, so a burst of snapshots from a live room does not
  // walk the grid once per snapshot.
  const best = useMemo(
    () => (room?.phase === 'reveal' && board && dict ? longestWord(board, dict) : null),
    [room?.phase, board, dict],
  );
  const nameOf = useCallback(
    (uid) => players.find(p => p.uid === uid)?.name || 'Player', [players],
  );

  // ── "I AM ON THE REVEAL" ──────────────────────────────────────────────────
  // Every phone, the host included, once per reveal. The host holds the first
  // step until everybody who loaded the round has said this - see revealHold
  // for the report this answers. Guarded on the room's own copy, so the
  // snapshot that echoes the write does not write it again.
  useEffect(() => {
    if (room?.phase !== 'reveal' || !myUid || !code) return;
    if (room?.revealSeen?.[myUid] === true) return;
    markRevealSeen(code, myUid);
  }, [room?.phase, room?.revealSeen, room?.endedAt, myUid, code]);

  /**
   * ── A ROUND THAT ENDED AFTER THE HOST STOPPED WAITING ─────────────────────
   *
   * The host opens the reveal SUBMIT_GRACE_MS after its OWN buzzer, naming the
   * entries it has. Every phone's ninety seconds runs from its own go signal,
   * and a round dealt straight from the reveal starts phones further apart
   * than one dealt from a lobby - so from round two on, a phone a few seconds
   * behind wrote its entry into a reveal that had already been named without
   * it: its words never appeared, and with the host alone in the list the host
   * won a round it had lost. Reported as "it will think that the host is
   * playing solo when it is tallying it up ... I obviously lost but it shows I
   * won".
   *
   * The host adopts the late entry, and ONLY while the reveal is still on step
   * 0 - which the hold already keeps it on while anybody who loaded has yet to
   * arrive. Growing the list after that would move every phone's counter under
   * it. Past that window the words are missed and the VERDICT is still right,
   * because the winner card reads the table (roundWinners), not the steps.
   */
  useEffect(() => {
    if (!isHost || room?.phase !== 'reveal' || !code) return;
    if ((room?.revealStep ?? 0) !== 0) return;
    const late = lateRevealUids(roundEntries, room?.revealUids);
    if (late.length) adoptRevealEntries(code, [...room.revealUids, ...late]);
  }, [isHost, room?.phase, room?.revealStep, room?.revealUids, roundEntries, code]);

  // The host banks who won each round onto the room, once per round.
  useSessionWins({ isHost, room, table, code });

  // Who loaded this round and is not on the reveal yet - for the line under
  // the first step, on every phone, so a held reveal says why. Never yourself:
  // your own mark is in flight for a snapshot or two.
  const missingSeen = useMemo(
    () => (room?.phase === 'reveal'
      ? revealMissing({ players, loaded: room?.loaded, revealSeen: room?.revealSeen }).filter(u => u !== myUid)
      : []),
    [room?.phase, room?.loaded, room?.revealSeen, players, myUid],
  );
  // Bumped when the hold's clock runs out, so the host's timer re-evaluates
  // without waiting for a snapshot that may never come.
  const [holdTick, setHoldTick] = useState(0);

  useEffect(() => {
    // THE HOST'S TIMER, AND ONLY THE HOST'S. It writes the next step to the
    // room; every other phone just reads it. Before this each phone ran its
    // own, which is the "some people see the words, some skip to the end"
    // report - see the note above revealEntries.
    if (!isHost || room?.phase !== 'reveal' || !steps.length) return undefined;
    if (stepIdx >= steps.length - 1) return undefined;
    // THE BARRIER, ON THE FIRST STEP ONLY. The timer used to start the moment
    // the host's own screen reached the reveal, so a phone whose round ran a
    // few seconds behind arrived to find the room on its last step - "it
    // just won't show the words and will skip right to the end". Now the
    // first step is held until everybody who loaded the round has marked the
    // reveal seen, or REVEAL_HOLD_MS has passed since it opened; and step
    // one's own clock starts THEN, so the last to arrive still gets it whole.
    if (stepIdx === 0) {
      const { hold } = revealHold({
        players, loaded: room?.loaded, revealSeen: room?.revealSeen, endedAt: room?.endedAt, now: Date.now(),
      });
      if (hold > 0) {
        stepDeadlineRef.current = 0;
        const t = setTimeout(() => setHoldTick(n => n + 1), hold);
        return () => clearTimeout(t);
      }
    }
    // RESUMES, never restarts. `steps` is rebuilt from `entries`, which is a
    // fresh array on every snapshot, so this effect re-runs each time an entry
    // lands — and it used to clear the pending timeout and start the step over.
    // On a phone that joined, entries keep arriving after the reveal opens, so
    // its reveal crawled while the host's marched. See stepWait.
    const { deadline, wait } = stepWait({
      deadline: stepDeadlineRef.current,
      ms: STEP_MS[steps[stepIdx]?.kind] ?? 1500,
      now: Date.now(),
    });
    stepDeadlineRef.current = deadline;
    const t = setTimeout(() => {
      stepDeadlineRef.current = 0;
      setRevealStep(code, stepIdx + 1);
    }, wait);
    return () => clearTimeout(t);
  }, [isHost, room?.phase, steps, stepIdx, code, players, room?.loaded, room?.revealSeen, room?.endedAt, holdTick]);

  useEffect(() => {
    if (room?.phase === 'reveal' && steps.length && shownIdx === steps.length - 1) playBJWinSound();
  }, [room?.phase, steps.length, shownIdx]);

  // "Beat a real person" could only be finished at a card table; winning a
  // room reported nothing. Not at the buzzer - who won is not known until
  // every entry is in - so it waits for the standings. See the hook.
  const reportWin = useCallback(() => reportVersusWin(myUid), [myUid]);
  useVersusWinReport({
    ready: room?.phase === 'reveal' && !tallying,
    roundKey: room?.phase === 'reveal' ? room?.endedAt ?? null : null,
    won: friendsRoundWin(table, myUid),
    report: reportWin,
  });

  // ── SCREENS ───────────────────────────────────────────────────────────────
  if (!code) {
    return (
      <div className="dg-screen wh-scope wh-friends">
        <div className="dg-header">
          <button aria-label="Back" className="dg-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
          <h2>Play with Friends</h2>
        </div>
        <div className="dg-scroll">
          <div className="dg-result-card">
            <div className="dg-result-title">Start a room</div>
            <p className="wh-friends-note">
              Up to {MAX_ROOM_PLAYERS} of you, the same board, {WORD_HUNT_SECONDS} seconds.
              Everyone starts together.
            </p>
            <button className={`dg-btn primary${can('hostRoom') ? '' : ' guest-locked'}`} disabled={busy} onClick={handleHost}>
              {/* Said in words, not only by opacity: on this green the dimmed
                  button read as fully enabled in a 390px screenshot, and the
                  pitch it opened talks about joining on a screen that has no
                  join - so the note below says where joining lives. */}
              {can('hostRoom') ? 'Host a room' : '🔒 Host a room — Members Only'}
            </button>
            {!can('hostRoom') && (
              <p className="wh-friends-join-note">
                Got a code from a friend? Join from <strong>Join a Game</strong> on the games screen.
              </p>
            )}
          </div>
          {upsell && <GuestUpsell capability={upsell} onDismiss={() => setUpsell(null)} />}
          {/* ── NOTHING HERE JOINS A ROOM. NOT EVEN A SIGNPOST. ─────────────
              This screen hosts, and that is all it does.

              It had a ROOM CODE field, which was removed because the app has
              one join screen — Join a Game on the home screen searches every
              collection in GAME_INFO at once, so a friend saying "join my game,
              code ABC123" does not leave you picking the game yourself. What
              replaced it was a card explaining that and a button through to it,
              and that card is gone too: a door that only tells you about
              another door is still something to read past on the way to the
              one button this screen exists for.

              The cost, stated plainly because it is real: somebody who opens
              Play with Friends holding a code gets no hint here about where to
              use it. Join a Game is on the home screen they just came from, and
              an accepted invite bypasses the question entirely by landing
              straight in the lobby. */}
          {error && <div className="golf-error">{error}</div>}
        </div>
      </div>
    );
  }

  /**
   * ── READY ───────────────────────────────────────────────────────────────────
   *
   * Asked for as "there isn't a ready up button for word hunt, we need to add
   * that", and it turns out to be the fix for a second report as well.
   *
   * Before this, the host alone decided when a round began — including the round
   * AFTER a reveal. Tapping Play again wipes the entries and moves the room back
   * to the lobby, so everyone else's reveal disappeared mid-sentence while the
   * host, who had watched it all before deciding to tap, had seen the lot. That
   * is "only the host got to see all of the words that they got". The reveal was
   * never the host's to end.
   *
   * So the same button does both jobs: it says you have finished reading, and it
   * says you are ready to play. The round starts when everybody has pressed it.
   *
   * AND IT IS PRESSED ONCE PER ROUND. Play again used to send the room back to
   * the lobby with `ready` cleared, so the people who had just readied on the
   * reveal were asked again, and the host had a second Start to press —
   * reported as "you basically have to ready up twice". Play again now deals
   * the round from the reveal (see nextRound); the lobby is for the first one.
   */
  const readyCount = players.filter(p => ready[p.uid] === true).length;
  const everyoneReady = allReady(players, ready);

  // The faces and their ready state — see ReadyRoster for why the state is
  // on the face rather than in a caption under it.
  const roster = <ReadyRoster players={players} ready={ready} hostUid={room?.hostUid} />;

  const readyButton = (
    <ReadyUpButton base="dg-btn wh-ready-btn" isReady={iAmReady} onToggle={toggleReady}
      saving={readyPending} refused={readyRefused} />
  );

  if (room?.phase === 'lobby' || room?.phase === 'loading') {
    return (
      <div className="dg-screen wh-scope wh-friends">
        {/* The same chat the card games have had since they had lobbies -
            "can we also add a chat room for word hunt like how there is for
            the card games". In the lobby and on the results screen, and NOT
            during the round: the button sits over the top-right of the
            board and a ninety-second word race is not a conversation. */}
        <RoomChat roomCollection="wordHuntRooms" roomId={code} />
        <div className="dg-header">
          <button aria-label="Back" className="dg-back-btn" onClick={() => setConfirmLeave(true)}>&#8592;</button>
          <h2>Room {room.code}</h2>
        </div>
        <div className="dg-scroll">
          <div className="dg-result-card">
            <div className="dg-result-title">Room code</div>
            <div className="wh-friends-bigcode">{room.code}</div>
            <p className="wh-friends-note">
              Read that out. {players.length} of {MAX_ROOM_PLAYERS} in
              {room.round > 1 ? ` · round ${room.round}` : ''}
            </p>
          </div>
          <div className="dg-result-card">
            <div className="dg-result-title">Players</div>
            {roster}
            {/* Reading a code out loud works in one room. This is for the rest
                of the time — the same invite button every other multiplayer
                game in the app already had, which this mode shipped without. */}
            <InviteFriendButton
              game="wordHunt" gameLabel="Word Hunt" roomCode={room.code} players={players}
            />
            {/* Invite reaches people already on your friends list and already
                online. This is for everyone else — the share sheet, which on a
                phone means a text message. Grand Prix and the card games have
                had it since they had lobbies; this mode shipped without one,
                reported as "we can't like text/share the code in word hunt like
                how we can in other games". */}
            <ShareCodeButton
              roomId={room.code}
              gameName="Word Hunt"
              shareText={`Join my Word Hunt room — code ${room.code} — at tuttlesgames.com`}
            />
          </div>
          {room.phase === 'loading' ? null : readyButton}
          {isHost ? (
            <button
              className="dg-btn primary"
              disabled={players.length < 2 || room.phase === 'loading' || !everyoneReady}
              onClick={() => run(() => beginRound(code), "Couldn't start the round — check your connection.")}
            >
              {room.phase === 'loading' ? 'Starting'
                : players.length < 2 ? 'Waiting for one more…'
                  : everyoneReady ? 'Start the round'
                    : `Waiting on ${players.length - readyCount} of ${players.length}`}
            </button>
          ) : (
            <p className="wh-friends-note">
              {everyoneReady
                ? <LoadingDots label="Everyone's ready — waiting for the host" />
                : `${readyCount} of ${players.length} ready`}
            </p>
          )}
          {error && <div className="golf-error">{error}</div>}
          {/* ── THE GATE IS HARD, AND THAT WAS ASKED FOR ─────────────────────
              This shipped as "Start anyway", on the argument that a gate which
              cannot be overridden is a room held hostage by whoever put their
              phone down. The owner asked for the opposite — "make it so that
              the host can't start the game until everyone ready up" — and it is
              their call: this mode is a family in one room, where the person
              who is not ready is sitting next to you and can be asked.

              The way out of a stuck room is therefore leaving rather than
              starting. Anybody can leave, which drops them from `players` AND
              deletes their ready key (see leaveRoom), so the gate closes behind
              them; and the host can close the room outright. Neither needs the
              missing player to do anything. */}
        </div>
        {confirmLeave && (
          <ConfirmModal
            title={isHost ? 'Close the room?' : 'Leave the room?'}
            message={isHost
              ? 'This ends it for everybody in the room.'
              : 'You can rejoin with the code while they are still in the lobby.'}
            actions={[
              {
                label: isHost ? 'Close it' : 'Leave',
                className: 'golf-btn danger',
                onClick: () => run(
                  async () => { await leaveRoom(code, myUid, isHost); navigate('/home'); },
                  "Couldn't leave the room — check your connection."),
              },
              { label: 'Stay', onClick: () => setConfirmLeave(false) },
            ]}
          />
        )}
      </div>
    );
  }

  if (room?.phase === 'playing') {
    /**
     * ── SAME WRAPPERS AS THE SOLO GAME, AND THAT IS THE WHOLE FIX ───────────
     *
     * This shipped as `dg-screen wh-friends`, which meant none of Word Hunt's
     * own layout applied: no felt behind it, no centring, no board sizing, no
     * timer bar, no back button. Reported as "why does it look like this? It
     * doesn't look like the normal" — and it did not, because the round was
     * wearing the daily-golf shell instead of Word Hunt's.
     *
     * `wh-scope` is the felt and the type; `wh-play` is the round layout. A
     * round in a room should be indistinguishable from a round on your own —
     * the only thing that differs is what is written in the corner.
     */
    const timerFrac = secondsLeft / WORD_HUNT_SECONDS;
    const currentWord = path.length && board ? wordFromPath(board, path) : '';
    if (count !== null) {
      return (
        <div className="dg-screen wh-scope wh-countdown-screen">
          <div className="wh-countdown-label">Room {room.code}</div>
          <div className="wh-countdown-num" key={count}>{count}</div>
          <div className="wh-countdown-hint">
            Everyone starts together — drag through touching tiles to spell words
          </div>
        </div>
      );
    }
    return (
      <div className="dg-screen wh-scope wh-play">
        <div className="wh-play-top">
          <button className="wh-quit-btn" onClick={() => setConfirmLeave(true)} aria-label="Leave room">
            &#8592;
          </button>
          <span className="wh-mode-tag">Room {room.code}</span>
        </div>

        <div className="wh-hud">
          <div className="wh-hud-stat">
            <span className="wh-hud-label">Words</span>
            <span className="wh-hud-value">{found.length}</span>
          </div>
          <div className={`wh-timer${secondsLeft <= 10 ? ' urgent' : ''}`}>
            <div className="wh-timer-bar" style={{ width: `${timerFrac * 100}%` }} />
            <span className="wh-timer-text">{secondsLeft}s</span>
          </div>
          <div className="wh-hud-stat">
            <span className="wh-hud-label">Players</span>
            <span className="wh-hud-value">{players.length}</span>
          </div>
        </div>

        <WordBanner banner={banner} currentWord={currentWord} />

        <div className="wh-grid" style={boardStyle(boardSkin)} ref={gridRef} {...handlers}>
          {(board || []).map((letter, i) => (
            <div key={i} className={`wh-tile${path.includes(i) ? ' selected' : ''}`}>{letter}</div>
          ))}
          {/* THE LINE THROUGH THE TILES. Missing here while the solo board has
              always had it, reported as "the lines aren't there when dragging
              to find words". It is not decoration: on a 4x4 grid of identical
              tiles the line is the only thing that shows which way a trace
              went, and without it a long word is impossible to check as you
              drag. Same viewBox and geometry as WordHuntGame — 100 units a
              tile, centred at 50 — so the two boards draw the identical
              stroke. */}
          <svg className="wh-path-svg" viewBox="0 0 400 400" aria-hidden="true">
            {path.length >= 2 && (
              <polyline
                points={path.map(i => `${(i % GRID) * 100 + 50},${Math.floor(i / GRID) * 100 + 50}`).join(' ')}
                fill="none" stroke="var(--wh-path, rgba(255,255,255,0.85))" strokeWidth="16"
                strokeLinecap="round" strokeLinejoin="round"
              />
            )}
          </svg>
        </div>

        <div className="wh-found-strip">
          {found.slice(-6).reverse().map(f => (
            <span key={f.word} className="wh-found-chip">{f.word}</span>
          ))}
        </div>
        {secondsLeft === 0 && (
          <p className="wh-friends-note"><LoadingDots label="Time. Waiting for everyone else" /></p>
        )}
        {confirmLeave && (
          <ConfirmModal
            title="Leave the round?"
            message="Your words so far still count — the round carries on without you."
            actions={[
              {
                label: 'Leave',
                className: 'golf-btn danger',
                onClick: () => run(
                  async () => { await leaveRoom(code, myUid, isHost); navigate('/home'); },
                  "Couldn't leave the room — check your connection."),
              },
              { label: 'Keep playing', onClick: () => setConfirmLeave(false) },
            ]}
          />
        )}
      </div>
    );
  }

  if (room?.phase === 'reveal') {
    // The step this phone has reached, not the room's - see shownIdx.
    const step = steps[shownIdx];
    // NOT while the list is empty. With no steps the clamped index is 0 and
    // "0 >= -1" is true, so a phone still tallying showed the longest word
    // and the Final table under the tallying label - the "random state".
    const atEnd = steps.length > 0 && shownIdx >= steps.length - 1;
    return (
      <div className="dg-screen wh-scope wh-friends">
        <RoomChat roomCollection="wordHuntRooms" roomId={code} />
        {/* ── AN EXIT, WHICH THIS SCREEN DID NOT HAVE ─────────────────────────
            The lobby has a back button and the round has a quit button; the
            reveal had neither, and the only control on it that left the room
            was the HOST's "Close Room". So once a round ended, everyone who had
            joined was held here until the host did something — reported as "a
            player isn't able to leave the lobby I guess that joined the host".

            Every screen in this mode can be left from now, and the confirm
            modal is rendered on this branch too: it used to live only inside
            the lobby and round branches, so a button here would have opened
            nothing. */}
        <div className="dg-header">
          <button aria-label="Back" className="dg-back-btn" onClick={() => setConfirmLeave(true)}>&#8592;</button>
          <h2>Round {room.round}</h2>
        </div>
        <div className="dg-scroll">
          {/* The winner card takes its verdict from `table` — every entry for
              the round — and not from the step, which is built only from the
              entries the reveal was named with. See roundWinners. */}
          <RevealStage
            tallying={tallying} step={step} winners={roundWinners(table)} nameOf={nameOf}
          />
          {/* The first step is held for phones still finishing their round
              (see revealHold). Said, so a longer first step reads as waiting
              rather than as stuck; gone the moment the host moves on. */}
          {!tallying && stepIdx === 0 && !atEnd && missingSeen.length > 0 && (
            <p className="wh-friends-note wh-reveal-wait">
              <LoadingDots label={`Waiting for ${missingSeen.map(nameOf).join(', ')}`} />
            </p>
          )}

          {atEnd && (
            <>
              {best && (
                <BestWordBoard
                  board={board} best={best} skin={boardSkin}
                  foundBy={roundEntries
                    .filter(e => (e.words || []).some(w => String(w).toUpperCase() === best.word))
                    .map(e => nameOf(e.uid))}
                />
              )}
              {/* What this phone's round paid - only once the reveal is over,
                  so a coin line cannot give the round away above the words. */}
              <RoundPayLine roundPay={roundPay} />
              <FinalTable table={table} ready={ready} openUid={openUid} setOpenUid={setOpenUid}
                nameOf={nameOf} wins={room?.wins} />

              {/* The reveal is not the host's to end — see the note by the ready
                  button. Everybody says when they have finished reading. */}
              {readyButton}
              {isHost ? (
                <>
                  {/* Gated the same way as the lobby's Start. This is the
                      button that ends everybody's reveal, so it is the one the
                      gate was really for — and it DEALS the round rather than
                      opening a lobby, so nobody readies up twice. */}
                  <button
                    className="dg-btn primary"
                    disabled={!everyoneReady}
                    onClick={() => run(() => nextRound(code, room.round),
                      "Couldn't deal another round — check your connection.")}
                  >
                    {everyoneReady ? 'Play again'
                      : `Waiting on ${players.length - readyCount} of ${players.length}`}
                  </button>
                  {/* "Close Room", not "Finish up". It calls closeRoom and
                      sends everybody home, and the old label did not say so:
                      reported as hard to understand at the end of a game,
                      where the choice is between another round and ending the
                      session for the whole room. */}
                  <button
                    className="dg-btn"
                    onClick={async () => { await closeRoom(code); navigate('/home'); }}
                  >
                    Close Room
                  </button>
                </>
              ) : (
                <p className="wh-friends-note">
                  {everyoneReady
                    ? <LoadingDots label="Everyone's ready — waiting for the host" />
                    : `${readyCount} of ${players.length} ready for another`}
                </p>
              )}
              {error && <div className="golf-error">{error}</div>}
            </>
          )}
        </div>
        {confirmLeave && (
          <ConfirmModal
            title={isHost ? 'Close the room?' : 'Leave the room?'}
            message={isHost
              ? 'This ends it for everybody in the room.'
              : 'You can rejoin with the code while they are back in the lobby.'}
            actions={[
              {
                label: isHost ? 'Close it' : 'Leave',
                className: 'golf-btn danger',
                onClick: () => run(
                  async () => { await leaveRoom(code, myUid, isHost); navigate('/home'); },
                  "Couldn't leave the room — check your connection."),
              },
              { label: 'Stay', onClick: () => setConfirmLeave(false) },
            ]}
          />
        )}
      </div>
    );
  }

  return (
    <div className="dg-screen wh-scope wh-friends">
      <div className="dg-scroll"><p className="wh-friends-note"><LoadingDots label="Opening the room" /></p></div>
    </div>
  );
}
