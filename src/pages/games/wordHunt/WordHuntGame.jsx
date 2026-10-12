/**
 * WordHuntGame — Word Hunt. Drag through adjacent tiles (diagonals count)
 * to spell 3+ letter dictionary words; scoring doubles per letter (3=100,
 * 4=200, 5=400, …). Two ways to play the same 90-second round:
 *
 *   Daily   — one official attempt per day on the same seeded board as
 *             everyone else, ranked on the daily leaderboard, with the same
 *             top-3 placement coins as Daily Golf/Racer — settled the next
 *             day, on top of the per-round coins below.
 *   For Fun — a fresh random board, as many times as you like. Nothing is
 *             submitted and nothing is ranked. It exists so the game is
 *             playable after you've used your daily attempt — and, because it
 *             records nothing, it's the one leaderboard-game mode a guest can
 *             play without an account (they just don't earn the coins; guests
 *             hold no balance).
 *
 * BOTH pay 1 coin per POINTS_PER_COIN points the moment the round ends. That
 * payout is about playing, not placing, so it doesn't care which board you
 * were on — but For Fun is capped per day (FUN_DAILY_COIN_CAP), because it's
 * the one mode you can replay forever and an uncapped one would out-earn
 * every other game in the app combined.
 *
 * Boot/screen flow mirrors DailyRacerGame: bootState
 * 'loading' | 'menu' | 'countdown' | 'playing' | 'results' | 'leaderboard'.
 * The countdown screen deliberately covers everything — you don't get to
 * study the board while the clock isn't running.
 *
 * Anti-replay (daily only): the board is public knowledge once seen, so a
 * 0-score record is submitted the moment the round STARTS (claiming the
 * day), then overwritten with the real score at the finish — bailing
 * mid-round can't earn a fresh look at the same board. A for-fun round
 * writes nothing at all, so it can't touch the day either way.
 *
 * Quitting mid-round ends the round and keeps the words found so far —
 * exactly as if the clock had run out. The clock does NOT pause while the
 * confirm is open, which is why the modal shows it counting down.
 */
import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { auth } from '../../../firebase';
import RulesButton from '../../../components/RulesButton';
import WordHuntTutorial from './WordHuntTutorial';
import ConfirmModal from '../../../components/ConfirmModal';
import { isAdmin } from '../../../utils/social/admin';
import { can, isGuest } from '../../../utils/social/guest';
import GuestUpsell from '../../../components/GuestUpsell';
import { setActiveGame, clearActiveGame } from '../../../utils/social/friends';
import LoadingDots from '../../../components/LoadingDots';
import { standingLine } from '../../../utils/standings';
import { playCardPlaceSound, playBJWinSound, playRoundEndSound, playCountdownTick } from '../../../utils/sound';
import {
  todayDateStr, fetchTodayWordHuntScore, submitDailyWordHuntScore,
  listenWordHuntLeaderboard, settleDailyWordHuntPlacements, loadDictionary,
  resetAllDailyWordHuntScores, fetchBoardNonce, setBoardNonce,
  awardRoundCoins, awardFunRoundCoins,
} from '../../../utils/daily/dailyWordHunt';
import { PLACEMENT_COINS } from '../../../utils/golf/dailyGolf';
import { reportWordHuntRound } from '../../../utils/daily/challengeHooks';
import { shiftDate } from '../dailyGolf/utils/scoring';
import {
  GRID, WORD_HUNT_SECONDS, MIN_WORD_LEN, POINTS_PER_COIN,
  getDailyBoard, getRandomBoard, isAdjacent, isValidPath, wordFromPath, scoreForWord,
  coinsForRound, FUN_DAILY_COIN_CAP,
} from './utils/gameLogic';
import WordHuntLeaderboard from './components/WordHuntLeaderboard';
import { fetchEquipped } from '../../../utils/economy/shop';
import { boardStyle } from './utils/boards';
import '../../css/GamesPage.css';
import '../dailyGolf/css/DailyGolf.css';
import './css/WordHunt.css';
import BestWordBoard from './components/BestWordBoard';
import WordBanner from './components/WordBanner';
import { longestWord } from './utils/bestWord';
import { useDayAnswers } from './utils/useDayAnswers';
import DayAnswers from './components/DayAnswers';

import Coin from '../../../components/Coin';
// Seconds remaining at which the once-per-second countdown tick starts.
const COUNTDOWN_TICK_FROM = 10;

// "Get ready" seconds between tapping Play and the clock starting.
const START_COUNTDOWN_SECONDS = 3;

// How much of the clock a round has to burn before a CHALLENGE counts it.
// Coins don't use this — a short round that found words has earned them — but
// "finish 2 rounds" has to mean two rounds, not two taps of Play and Quit.
const MIN_ROUND_FRACTION = 0.5;

function WordHuntRules() {
  return (
    <div className="golf-howto">
      <h3>The Daily Board</h3>
      <p>
        Every day there's one 4×4 letter board — the same for every player —
        and you get <strong>one 90-second attempt</strong> to find as many
        words as you can. That's the one that counts for the leaderboard, so
        make it count!
      </p>
      <h3>Play for Fun</h3>
      <p>
        Want more? <strong>Play for Fun</strong> deals a brand-new random
        board every time and you can play it as often as you like. Same rules,
        same 90 seconds, same coins — it just isn't submitted or ranked, so
        there's no daily prize on it.
      </p>
      <h3>Making Words</h3>
      <p>
        Drag through <strong>touching tiles</strong> (sideways, up/down, or
        diagonal) to spell a word, then release. Words must be at least{' '}
        <strong>3 letters</strong>, real dictionary words, and each tile can
        only be used once per word. Every tile is a single letter — if you
        want to play a Q word, you'll need a U sitting next to it.
      </p>
      <h3>Scoring</h3>
      <table className="golf-card-table">
        <thead><tr><th>Length</th><th>Points</th></tr></thead>
        <tbody>
          <tr><td>3 letters</td><td>100</td></tr>
          <tr><td>4 letters</td><td>200</td></tr>
          <tr><td>5 letters</td><td>400</td></tr>
          <tr><td>6 letters</td><td>800</td></tr>
          <tr><td>7 letters</td><td>1,600</td></tr>
          <tr><td>Each extra letter</td><td>doubles again</td></tr>
        </tbody>
      </table>
      <h3>Coins</h3>
      <p>
        Every finished round pays <strong>1 coin per {POINTS_PER_COIN} points</strong> —
        a 3,900-point round is {coinsForRound(3900)} coins — on the daily board
        and in Play for Fun alike. That's for playing, and it lands the moment
        you finish.
      </p>
      <p>
        Play for Fun is unlimited, so its coins stop at{' '}
        <strong>{FUN_DAILY_COIN_CAP.toLocaleString()} a day</strong>. Today's
        board isn't affected — it always pays in full.
      </p>
      <h3>Daily Prizes</h3>
      <p>
        On top of that, the daily leaderboard ranks by points (word count
        shown too) and the top 3 each day win{' '}
        <strong>
          🥇 {PLACEMENT_COINS[1].toLocaleString()} · 🥈 {PLACEMENT_COINS[2].toLocaleString()} ·
          🥉 {PLACEMENT_COINS[3].toLocaleString()}
        </strong>, credited automatically the next time you open the app.
      </p>
    </div>
  );
}

export default function WordHuntGame() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const user = auth.currentUser;
  const admin = isAdmin(user);
  // A guest gets Play for Fun and nothing else in Word Hunt: the daily board
  // writes a score, ranks it and pays coins, all of which need an account. That
  // mode is reached from the games menu, which deliberately does not gate it.
  const guest = isGuest(user);
  const canDaily = can('daily', user);
  const [dailyPitch, setDailyPitch] = useState(false);
  // "Guests shouldn't be able to see the shop or leaderboards." The board used
  // to stay readable for guests as the pitch; now the pitch is the pitch.
  const [lbPitch, setLbPitch] = useState(false);
  const [todayStr] = useState(todayDateStr); // frozen for the session — a midnight rollover mid-visit keeps the board consistent
  const [boardNonce, setBoardNonceState] = useState('');
  const [adminConfirm, setAdminConfirm] = useState(null); // 'scores' | 'board'
  const [adminBusy, setAdminBusy] = useState(false);

  const [bootState, setBootState] = useState('loading');
  const [placementEarned, setPlacementEarned] = useState(null);
  const [todayScore, setTodayScore] = useState(null);
  const [dictStatus, setDictStatus] = useState('loading'); // loading | ready | error
  const dictRef = useRef(null);
  // The same Set, as state, for the one thing that has to be derived from it
  // during render: the longest word on a finished for-fun board.
  const [dict, setDict] = useState(null);

  // 'daily' — the ranked once-a-day board. 'fun' — a random throwaway board.
  // The ref is what finishGame reads, so the running timer never closes over
  // a stale mode.
  const [mode, setMode] = useState('daily');
  const modeRef = useRef('daily');
  const [funBest, setFunBest] = useState(null); // best for-fun round this visit
  const [roundCoins, setRoundCoins] = useState(0);  // coins this round paid
  const [funCapped, setFunCapped] = useState(false); // today's for-fun allowance is spent
  // How the payout actually went: 'paid' | 'capped' | 'refused' | 'none'.
  // A round that paid nothing needs to say WHY, or it reads as the game being
  // broken — which is exactly how it was reported.
  const [payStatus, setPayStatus] = useState('none');

  const [board, setBoard] = useState(null);
  // The equipped board SKIN — purely cosmetic, and deliberately separate from
  // `board` above, which is the letters. Null until it loads and null for a
  // guest, both of which draw the classic board; a cosmetic must never be a
  // reason the grid fails to appear.
  const [boardSkin, setBoardSkin] = useState(null);
  const [countdown, setCountdown] = useState(START_COUNTDOWN_SECONDS);
  const countdownEndRef = useRef(0);
  const [secondsLeft, setSecondsLeft] = useState(WORD_HUNT_SECONDS);
  const [path, setPath] = useState([]);
  const [found, setFound] = useState([]); // [{ word, points }]
  const [score, setScore] = useState(0);
  const [banner, setBanner] = useState(null); // { text, kind: 'good'|'dup'|'bad', id }
  const [submitState, setSubmitState] = useState('idle');
  const [showQuitConfirm, setShowQuitConfirm] = useState(false);

  const [lbDate, setLbDate] = useState(todayDateStr());
  const [lbEntries, setLbEntries] = useState([]);
  const [lbLoaded, setLbLoaded] = useState(false);

  const gridRef = useRef(null);
  const pathRef = useRef([]);
  const draggingRef = useRef(false);
  const foundRef = useRef([]);
  const scoreRef = useRef(0);
  const endAtRef = useRef(0);
  const finishedRef = useRef(false);

  // ── BOOT ──────────────────────────────────────────────────────────────────
  useEffect(() => {
    const uid = auth.currentUser?.uid;
    const isGuestSession = isGuest(auth.currentUser);
    // Cosmetic, so it is fetched on its own and its failure is swallowed. A
    // board skin that could not be read must never stop the game loading.
    if (uid && !isGuestSession) {
      fetchEquipped(uid).then(eq => setBoardSkin(eq?.wordBoard || null)).catch(() => {});
    }
    if (uid) {
      setActiveGame(uid, { game: 'wordHunt', status: 'playing' });
      // Settling pays placement coins — nothing a guest can have, and the
      // write would be refused anyway.
      if (!isGuestSession) {
        settleDailyWordHuntPlacements(uid).then(earned => {
          if (earned?.coins > 0) setPlacementEarned(earned);
        });
      }
    }
    loadDictionary()
      .then(set => { dictRef.current = set; setDict(set); setDictStatus('ready'); })
      .catch(() => setDictStatus('error'));
    (async () => {
      const [s, nonce] = await Promise.all([
        isGuestSession ? Promise.resolve(null) : fetchTodayWordHuntScore(uid),
        fetchBoardNonce(todayDateStr()),
      ]);
      if (s) setTodayScore(s);
      setBoardNonceState(nonce);
      setBootState('menu');
    })();
    return () => { if (uid) clearActiveGame(uid); };
  }, []);

  // ── START COUNTDOWN ───────────────────────────────────────────────────────
  // Runs off an absolute deadline rather than a chain of setTimeouts, so a
  // backgrounded tab (which throttles timers) resumes at the right number
  // instead of drifting the round's start. State only ever changes inside
  // the interval callback, never in the effect body.
  useEffect(() => {
    if (bootState !== 'countdown') return undefined;
    let spoken = START_COUNTDOWN_SECONDS;
    const id = setInterval(() => {
      const left = Math.ceil((countdownEndRef.current - Date.now()) / 1000);
      if (left > 0) {
        if (left !== spoken) {
          spoken = left;
          setCountdown(left);
          playCountdownTick(left <= 1);
        }
        return;
      }
      clearInterval(id);
      setCountdown(0);
      setSecondsLeft(WORD_HUNT_SECONDS);
      endAtRef.current = Date.now() + WORD_HUNT_SECONDS * 1000;
      setBootState('playing');
    }, 80);
    return () => clearInterval(id);
  }, [bootState]);

  // ── ROUND TIMER ───────────────────────────────────────────────────────────
  /**
   * Pays the per-round coins for a finished round, on either board.
   *
   * Fire-and-forget on purpose: a payout that fails must never hold up the
   * results screen or, on the daily board, get in the way of the score
   * submission. awardRoundCoins swallows its own errors and refuses guests.
   */
  const payRound = useCallback(async (points) => {
    const earned = coinsForRound(points);
    if (earned <= 0) { setRoundCoins(0); return; }
    // Awaited rather than fired and forgotten, because the figure on screen
    // has to be the figure the balance got. This used to be set optimistically
    // and never corrected, so a refused payout showed a coin line for coins
    // that never arrived.
    const { paid, status } = await awardRoundCoins(auth.currentUser?.uid, earned);
    setRoundCoins(paid);
    setPayStatus(status);
  }, []);

  /**
   * The for-fun equivalent. Unlike the daily board this one can be replayed
   * forever, so the payout is trimmed by what's left of today's allowance —
   * and the trimmed figure is what goes on screen, because showing the full
   * round value next to a smaller balance change reads as a bug.
   */
  const payFunRound = useCallback(async (points) => {
    // No optimistic number here, unlike payRound. What the round is worth and
    // what it actually pays can differ once the allowance runs low, and
    // showing the full figure for a moment before it drops looks like coins
    // being taken away. The line simply appears when the payout is known.
    const { paid, earnedToday, status } = await awardFunRoundCoins(auth.currentUser?.uid, points);
    setRoundCoins(paid);
    setFunCapped(earnedToday >= FUN_DAILY_COIN_CAP);
    setPayStatus(status);
  }, []);

  const finishGame = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    // The clock keeps running behind the quit confirm, so it can expire with
    // the modal still up — close it rather than carry it onto the results.
    setShowQuitConfirm(false);
    draggingRef.current = false;
    pathRef.current = [];
    setPath([]);
    playRoundEndSound();
    setBootState('results');
    const points = scoreRef.current;
    const words = foundRef.current.length;
    // Challenges only count a round that was actually PLAYED. Quitting keeps
    // the words you found — that's deliberate, and it still pays coins — but
    // "finish 2 Word Hunt rounds" was completable by starting two rounds and
    // closing them instantly, which is not finishing anything. A round counts
    // once most of its clock has run, or once it has a score on it.
    const secondsPlayed = (WORD_HUNT_SECONDS * 1000 - Math.max(0, endAtRef.current - Date.now())) / 1000;
    const reallyPlayed = secondsPlayed >= WORD_HUNT_SECONDS * MIN_ROUND_FRACTION || points > 0;
    if (reallyPlayed) reportWordHuntRound(auth.currentUser?.uid, points, foundRef.current);
    if (modeRef.current === 'fun') {
      // Nothing to submit — a for-fun round is deliberately unrecorded. It
      // still pays, up to what's left of today's for-fun allowance.
      setSubmitState('idle');
      setFunBest(b => (b && b.points >= points ? b : { points, words }));
      payFunRound(points);
      return;
    }
    const u = auth.currentUser;
    if (u) {
      // The daily board pays the same per-round coins as a for-fun round.
      // Its top-3 placement coins are separate and settle the next day.
      payRound(points);
      setSubmitState('saving');
      submitDailyWordHuntScore({
        uid: u.uid,
        name: u.displayName || 'Player',
        points, words,
        foundWords: foundRef.current.map(f => f.word),
      })
        .then(() => {
          setSubmitState('saved');
          setTodayScore({ date: todayStr, points, words });
        })
        .catch(() => setSubmitState('error'));
    }
  }, [todayStr, payRound, payFunRound]);

  // The ticker polls at 250ms for a smooth bar, so the last-10-seconds
  // countdown sound is gated on the whole second actually changing.
  const lastTickRef = useRef(null);
  useEffect(() => {
    if (bootState !== 'playing') return undefined;
    lastTickRef.current = null;
    const id = setInterval(() => {
      const left = Math.max(0, Math.ceil((endAtRef.current - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left > 0 && left <= COUNTDOWN_TICK_FROM && left !== lastTickRef.current) {
        lastTickRef.current = left;
        playCountdownTick(left <= 3);
      }
      if (left <= 0) finishGame();
    }, 250);
    return () => clearInterval(id);
  }, [bootState, finishGame]);

  useEffect(() => {
    if (!banner) return undefined;
    const t = setTimeout(() => setBanner(null), 1400);
    return () => clearTimeout(t);
  }, [banner?.id]);

  const startGame = (nextMode = 'daily') => {
    if (dictStatus !== 'ready') return;
    if (nextMode === 'daily' && (todayScore || !canDaily)) return;
    modeRef.current = nextMode;
    setMode(nextMode);
    setBoard(nextMode === 'fun' ? getRandomBoard() : getDailyBoard(todayStr, boardNonce));
    setFound([]); foundRef.current = [];
    setScore(0); scoreRef.current = 0;
    setPath([]); pathRef.current = [];
    finishedRef.current = false;
    setSubmitState('idle');
    setRoundCoins(0);
    setSecondsLeft(WORD_HUNT_SECONDS);
    // The 90 seconds start when the countdown ends, not when it begins —
    // see the countdown effect below.
    setCountdown(START_COUNTDOWN_SECONDS);
    countdownEndRef.current = Date.now() + START_COUNTDOWN_SECONDS * 1000;
    playCountdownTick(false);
    setBootState('countdown');
    if (nextMode === 'fun') return; // records nothing, claims nothing
    // Claim the day immediately (see anti-replay note in the doc-comment).
    const u = auth.currentUser;
    if (u) {
      submitDailyWordHuntScore({
        uid: u.uid, name: u.displayName || 'Player',
        points: 0, words: 0,
      }).catch(() => {});
    }
  };

  /**
   * ?mode=fun starts a for-fun round straight away.
   *
   * The games menu now links to the three Word Hunt modes separately, and a
   * button that says "Play for Fun" landing you on the daily board's start
   * screen — a different mode, which no longer offers this one at all — is a
   * button that lied.
   * Waits for the dictionary, because startGame refuses without one and a
   * silent no-op would look like the button doing nothing at all.
   *
   * DECLARED BELOW startGame ON PURPOSE. It was above, and eslint caught it:
   * "Cannot access variable before it is declared". That is the same fault
   * that took the whole racing screen down once — a useCallback listing a
   * const declared further down, valid syntax, green build, blank page — and
   * the only reason it did not ship twice is that the rule now runs.
   */
  const autoFunRef = useRef(false);
  useEffect(() => {
    if (autoFunRef.current || dictStatus !== 'ready') return;
    if (searchParams.get('mode') !== 'fun') return;
    if (bootState !== 'menu') return;
    autoFunRef.current = true;
    // Deferred a tick rather than called straight out of the effect. startGame
    // sets six pieces of state, and doing that synchronously inside an effect
    // cascades renders — which the lint rule says and which on a slow phone is
    // a visible stutter between tapping the button and the board appearing.
    const t = setTimeout(() => startGame('fun'), 0);
    return () => clearTimeout(t);
  });

  // ── PATH INPUT (pointer events + rect math) ───────────────────────────────
  const cellAt = (clientX, clientY) => {
    const rect = gridRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const cw = rect.width / GRID, ch = rect.height / GRID;
    const col = Math.floor((clientX - rect.left) / cw);
    const row = Math.floor((clientY - rect.top) / ch);
    if (col < 0 || col >= GRID || row < 0 || row >= GRID) return null;
    // Inner hit radius so diagonal drags don't clip through unintended tiles.
    const dx = (clientX - rect.left) / cw - (col + 0.5);
    const dy = (clientY - rect.top) / ch - (row + 0.5);
    if (Math.hypot(dx, dy) > 0.42) return null;
    return row * GRID + col;
  };

  const setPathBoth = (next) => { pathRef.current = next; setPath(next); };

  const handlePointerDown = (e) => {
    if (bootState !== 'playing' || finishedRef.current) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    draggingRef.current = true;
    const idx = cellAt(e.clientX, e.clientY);
    if (idx != null) { setPathBoth([idx]); playCardPlaceSound(); }
  };

  const handlePointerMove = (e) => {
    if (!draggingRef.current || finishedRef.current) return;
    const idx = cellAt(e.clientX, e.clientY);
    if (idx == null) return;
    const p = pathRef.current;
    const last = p[p.length - 1];
    if (idx === last) return;
    if (p.length >= 2 && idx === p[p.length - 2]) {
      setPathBoth(p.slice(0, -1)); // backtrack
      return;
    }
    if (!p.includes(idx) && (p.length === 0 || isAdjacent(last, idx))) {
      setPathBoth([...p, idx]);
      playCardPlaceSound();
    }
  };

  const handlePointerUp = () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    const p = pathRef.current;
    setPathBoth([]);
    if (!p.length || !board) return;
    // Validate the WHOLE trace before scoring it, rather than trusting that
    // three separate handlers kept it legal as it was built.
    //
    // The drag handler enforces adjacency and no-reuse one tile at a time, and
    // backtracking pops the last tile, so a path built through the UI is legal
    // by construction today. That is an invariant spread across handlers, and
    // this round is worth coins — isValidPath is the one function that states
    // the rule whole. It had twenty assertions against it and NO CALLERS: the
    // tested version was not the one deciding anything.
    if (!isValidPath(p)) return;
    const word = wordFromPath(board, p);
    if (word.length < MIN_WORD_LEN) return; // too short — silently clear
    const lower = word.toLowerCase();
    if (foundRef.current.some(f => f.word === word)) {
      setBanner({ text: 'Already found!', kind: 'dup', id: Date.now() });
      return;
    }
    if (!dictRef.current?.has(lower)) {
      setBanner({ text: `${word} — not a word`, kind: 'bad', id: Date.now() });
      return;
    }
    const points = scoreForWord(word);
    const nextFound = [...foundRef.current, { word, points }];
    foundRef.current = nextFound;
    setFound(nextFound);
    scoreRef.current += points;
    setScore(scoreRef.current);
    playBJWinSound();
    setBanner({ text: `${word} (+${points})`, kind: 'good', id: Date.now() });
  };

  // ── LEADERBOARD FEED ──────────────────────────────────────────────────────
  // The loading flag is reset in the handlers that change the viewed date
  // (openLeaderboard/handleLbNav), not here — an effect should only
  // subscribe, per the React Compiler's set-state-in-effect rule.
  useEffect(() => {
    if (bootState !== 'leaderboard') return undefined;
    return listenWordHuntLeaderboard(lbDate, entries => { setLbEntries(entries); setLbLoaded(true); });
  }, [bootState, lbDate]);

  const openLeaderboard = () => {
    // Gated HERE, not only on the button: the leaderboard screen is reached
    // only through this function, so a guest can no more get there by a
    // second door than by the first.
    if (!can('leaderboards', user)) { setLbPitch(true); return; }
    setLbDate(todayStr);
    setLbLoaded(false);
    setBootState('leaderboard');
  };

  // ── SHARE ─────────────────────────────────────────────────────────────────
  //
  // TODAY'S BOARD, KEPT LIVE WHILE THERE IS A SCORE TO SHARE. The share line
  // used to read its standing from `lbEntries`, which is only filled while
  // the leaderboard screen is open - so a share from the results screen or
  // the menu, without ever opening the board, had no entries to stand in and
  // quietly dropped the "3rd of 12" line. Reported as "sharing the word hunt
  // at times doesn't display the place the person is on the leaderboard".
  // Fetching at tap time is not an option: navigator.share must be called
  // inside the tap on iOS, and a round trip first loses it. So today's
  // entries are streamed from the moment a score exists.
  const [todayEntries, setTodayEntries] = useState([]);
  useEffect(() => {
    if (!todayScore || !user?.uid) return undefined;
    return listenWordHuntLeaderboard(todayStr, entries => setTodayEntries(entries));
  }, [todayScore, todayStr, user?.uid]);

  const [shareToast, setShareToast] = useState(false);
  const handleShare = (points, words, forFun = false) => {
    // Word Hunt ranks the other way round — more points is better. A for-fun
    // round has no standing to quote, because it was never on the board.
    const place = forFun ? null
      : standingLine(todayEntries, user?.uid, { valueOf: e => e.points, better: 'high' });
    const title = forFun ? '🔤 Word Hunt (just for fun)' : '🔤 Word Hunt';
    const text = `${title}${forFun ? '' : ` ${todayStr}`}\n⭐ ${points.toLocaleString()} points · ${words} word${words === 1 ? '' : 's'}`
      + (place ? `\n${place}` : '')
      + `\ntuttlesgames.com`;
    if (navigator.share) {
      navigator.share({ title, text }).catch(() => {});
    } else {
      navigator.clipboard?.writeText(text).then(() => {
        setShareToast(true);
        setTimeout(() => setShareToast(false), 2200);
      });
    }
  };

  // ── ADMIN: reset today's scores / regenerate today's board ────────────────
  const handleAdminResetScores = async () => {
    setAdminBusy(true);
    const ok = await resetAllDailyWordHuntScores();
    if (!ok) alert('Reset failed — check Firestore admin rules.');
    else setTodayScore(null);
    setAdminBusy(false);
    setAdminConfirm(null);
  };

  const handleAdminNewBoard = async () => {
    setAdminBusy(true);
    try {
      const nonce = Math.random().toString(36).slice(2, 10);
      await setBoardNonce(todayStr, nonce);
      // Old scores were earned on the old board — not comparable, wipe them.
      await resetAllDailyWordHuntScores();
      setBoardNonceState(nonce);
      setTodayScore(null);
    } catch {
      alert('Board reset failed — check Firestore admin rules.');
    }
    setAdminBusy(false);
    setAdminConfirm(null);
  };

  const handleLbNav = (dir) => {
    setLbLoaded(false);
    setLbDate(d => shiftDate(d, dir));
  };

  // ── SCREENS ───────────────────────────────────────────────────────────────
  // THE LONGEST WORD ON THE BOARD — for-fun rounds only. The daily board is
  // the same for everybody all day, so its best word shown to the first
  // finisher is handed to everyone after them; a test pins the gate.
  const best = useMemo(
    () => (bootState === 'results' && mode === 'fun' && board && dict ? longestWord(board, dict) : null),
    [bootState, mode, board, dict],
  );

  /**
   * WHAT A PAST DAY'S BOARD WAS WORTH. "Can you add something so after you
   * finish the day's Word Hunt you can see the max possible score? And the
   * longest word? Only once the day has passed you are able to see this."
   * The hook will not answer for today, which is the gate; the leaderboard's
   * `›` being disabled on today is the second one.
   */
  const dayAnswers = useDayAnswers({
    active: bootState === 'leaderboard', date: lbDate, today: todayStr, dict,
  });
  // Who actually found the longest word that day, off the leaderboard's own
  // entries — the same list the rows expand to show. It is the thing people
  // ask next, and BestWordBoard already knows how to say it.
  const bestFoundBy = useMemo(() => {
    const word = dayAnswers?.stats?.longest?.word;
    if (!word) return undefined;
    return lbEntries
      .filter(e => (e.foundWords || []).some(w => String(w).toUpperCase() === word))
      .map(e => e.name);
  }, [dayAnswers, lbEntries]);

  if (bootState === 'loading') {
    return (
      <div className="dg-screen wh-scope">
        <div className="dg-header">
          <button aria-label="Back" className="dg-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
          <h2>Word Hunt</h2>
        </div>
        <div className="dg-scroll"><p className="dg-lb-empty"><LoadingDots /></p></div>
      </div>
    );
  }

  if (bootState === 'countdown') {
    return (
      <div className="dg-screen wh-scope wh-countdown-screen">
        <div className="wh-countdown-label">
          {mode === 'fun' ? 'Just for fun' : "Today's Board"}
        </div>
        <div className="wh-countdown-num" key={countdown}>{countdown}</div>
        <div className="wh-countdown-hint">Get ready — drag through touching tiles to spell words</div>
      </div>
    );
  }

  if (bootState === 'playing' && board) {
    const timerFrac = secondsLeft / WORD_HUNT_SECONDS;
    const currentWord = path.length ? wordFromPath(board, path) : '';
    return (
      <div className="dg-screen wh-scope wh-play">
        <div className="wh-play-top">
          <button className="wh-quit-btn" onClick={() => setShowQuitConfirm(true)} aria-label="Quit round">
            &#8592;
          </button>
          <span className="wh-mode-tag">{mode === 'fun' ? 'Just for fun' : "Today's Board"}</span>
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
            <span className="wh-hud-label">Score</span>
            <span className="wh-hud-value">{score.toLocaleString()}</span>
          </div>
        </div>

        <WordBanner banner={banner} currentWord={currentWord} />

        <div
          className="wh-grid"
          style={boardStyle(boardSkin)}
          ref={gridRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          {board.map((tile, i) => (
            <div key={i} className={`wh-tile${path.includes(i) ? ' selected' : ''}`}>
              {tile}
            </div>
          ))}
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

        {showQuitConfirm && (
          <ConfirmModal
            title="Quit this round?"
            message={`The clock doesn't stop while you decide — ${secondsLeft}s left. `
              + `Quitting ends the round now and keeps the ${found.length} word${found.length === 1 ? '' : 's'} `
              + `you've found${mode === 'fun' ? '.' : ', which is what goes on the leaderboard.'}`}
            actions={[
              { label: 'Keep Playing', className: 'golf-btn primary', onClick: () => setShowQuitConfirm(false) },
              { label: 'Quit Round', className: 'golf-modal-btn', onClick: finishGame },
            ]}
          />
        )}
      </div>
    );
  }

  if (bootState === 'results') {
    return (
      <div className="dg-screen wh-scope">
        <div className="dg-header">
          <button aria-label="Back" className="dg-back-btn" onClick={() => setBootState('menu')}>&#8592;</button>
          <h2>Time's Up!</h2>
          <span className="dg-date">{mode === 'fun' ? 'Just for fun' : todayStr}</span>
        </div>
        <div className="dg-scroll">
          <div className="dg-result-card" style={{ marginBottom: 16 }}>
            <div className="dg-result-title">Your Result</div>
            <div style={{ fontSize: '2.2rem', fontWeight: 800, color: '#4ade80', margin: '8px 0 2px' }}>
              {score.toLocaleString()}
            </div>
            <div style={{ fontSize: '0.9rem', color: 'rgba(255,255,255,0.6)' }}>
              {found.length} word{found.length === 1 ? '' : 's'} found
            </div>
            {/* Coins are paid the same way on both boards, so the line is
                shared. What differs is what else the round did. */}
            {roundCoins > 0 && !guest && (
              <p className="dg-saved" style={{ color: '#fde047', fontWeight: 700 }}>
                <Coin /> +{roundCoins.toLocaleString()} coins
              </p>
            )}
            {payStatus === 'refused' && !guest && (
              <p className="dg-save-error">
                Couldn’t bank those coins — you’ll need a few seconds between
                rounds. Your score still counts.
              </p>
            )}
            {mode === 'fun' ? (
              <p className="dg-saved" style={{ opacity: 0.6 }}>
                {guest
                  ? `Just for fun — not submitted, and guests don\u2019t earn coins. An account would have paid ${coinsForRound(score).toLocaleString()} for this round.`
                  : funCapped
                    // Said plainly, because a round that pays less than the
                    // score suggests looks broken otherwise. The daily board
                    // is unaffected, so the sentence points at it.
                    ? `Just for fun — that’s today’s ${FUN_DAILY_COIN_CAP.toLocaleString()}-coin fun limit. Keep playing for the score; today’s board still pays in full.`
                    : `Just for fun — not on the leaderboard. ${POINTS_PER_COIN} points earns 1 coin, up to ${FUN_DAILY_COIN_CAP.toLocaleString()} a day.`}
              </p>
            ) : (
              <>
                {submitState === 'saving' && <p className="dg-saved" style={{ opacity: 0.6 }}>Saving…</p>}
                {submitState === 'saved' && <p className="dg-saved">Score submitted!</p>}
                {submitState === 'error' && <p className="dg-save-error">Save failed — check your connection.</p>}
                <p className="dg-saved" style={{ opacity: 0.6 }}>
                  {POINTS_PER_COIN} points earns 1 coin. Top 3 today wins more tomorrow.
                </p>
              </>
            )}
            <button className="dg-btn dg-share-btn" style={{ marginTop: 10 }} onClick={() => handleShare(score, found.length, mode === 'fun')}>
              🔤 Share Score
            </button>
          </div>
          {mode === 'fun' && best && (
            <BestWordBoard
              board={board} best={best} skin={boardSkin}
              found={found.some(f => f.word === best.word)}
            />
          )}
          {found.length > 0 && (
            <div className="dg-result-card" style={{ marginBottom: 16 }}>
              <div className="dg-result-title">Your Words</div>
              <div className="wh-results-words">
                {[...found].sort((a, b) => b.points - a.points).map(f => (
                  <span key={f.word} className="wh-found-chip big">
                    {f.word} <small>+{f.points}</small>
                  </span>
                ))}
              </div>
            </div>
          )}
          {/* BEST THIS VISIT MOVED HERE from the menu's Play for Fun card when
              that card was removed. It reads better here anyway: a for-fun
              session is now launched straight from the games menu with
              ?mode=fun and loops round to round on Play Again, so the menu
              screen it used to sit on is one the player never passes through.
              Only shown once there is a previous round to be better than. */}
          {mode === 'fun' && funBest && funBest.points > score && (
            <p style={{
              fontSize: '0.85rem', color: '#fde047', fontWeight: 700,
              textAlign: 'center', margin: '0 0 10px',
            }}>
              Best this visit: {funBest.points.toLocaleString()} · {funBest.words} word{funBest.words === 1 ? '' : 's'}
            </p>
          )}
          {mode === 'fun' ? (
            <button className="dg-btn primary" style={{ marginBottom: 10 }} onClick={() => startGame('fun')}>
              Play Again — New Board
            </button>
          ) : (
            <button className="dg-btn primary" style={{ marginBottom: 10 }} onClick={openLeaderboard}>
              View Leaderboard
            </button>
          )}
          <button className="dg-btn" onClick={() => setBootState('menu')}>Back to Menu</button>
        </div>
        {shareToast && <div className="dg-share-toast">Copied to clipboard!</div>}
      </div>
    );
  }

  if (bootState === 'leaderboard') {
    const isToday = lbDate === todayStr;
    const navBtn = (dir, disabled) => (
      <button
        onClick={() => handleLbNav(dir)}
        disabled={disabled}
        style={{
          width: 34, height: 34, borderRadius: 8, cursor: disabled ? 'default' : 'pointer',
          background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.12)',
          color: disabled ? 'rgba(255,255,255,0.2)' : '#fff', fontSize: '1rem',
        }}
      >
        {dir < 0 ? '‹' : '›'}
      </button>
    );
    return (
      <div className="dg-screen wh-scope">
        <div className="dg-header">
          <button aria-label="Back" className="dg-back-btn" onClick={() => setBootState('menu')}>&#8592;</button>
          <h2>Leaderboard</h2>
        </div>
        <div className="dg-scroll">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, marginBottom: 12 }}>
            {navBtn(-1, false)}
            <span style={{ fontSize: '0.9rem', fontWeight: 700 }}>{isToday ? `Today · ${lbDate}` : lbDate}</span>
            {navBtn(1, isToday)}
          </div>
          {/* How the answers get found at all: they appear here a day later
              and nothing else on the screen says so. */}
          {isToday && (
            <p style={{ fontSize: '0.74rem', color: 'rgba(255,255,255,0.45)', textAlign: 'center', margin: '0 0 10px' }}>
              {!todayScore && <>Finish today&apos;s hunt to see everyone&apos;s words! </>}
              Come back tomorrow for this board&apos;s longest word and what it was worth.
            </p>
          )}
          <WordHuntLeaderboard
            entries={lbEntries}
            myUid={user?.uid}
            loaded={lbLoaded}
            canReveal={!isToday || !!todayScore}
          />
          {/* Only ever on a day that is over — see useDayAnswers for why the
              gate is in the data rather than only here. */}
          {dayAnswers && (
            <DayAnswers
              board={dayAnswers.board} stats={dayAnswers.stats} skin={boardSkin}
              foundBy={bestFoundBy} topScore={lbEntries[0]?.points ?? 0}
            />
          )}
        </div>
      </div>
    );
  }

  // ── MENU ──────────────────────────────────────────────────────────────────
  return (
    <div className="dg-screen wh-scope">
      <div className="dg-header">
        <button aria-label="Back" className="dg-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
        <h2>Word Hunt</h2>
        <span className="dg-date">{todayStr}</span>
        <span style={{ marginLeft: 8 }}>
          <RulesButton title="How to Play Word Hunt" tutorial={WordHuntTutorial} gameKey="wordhunt"><WordHuntRules /></RulesButton>
        </span>
      </div>
      <div className="dg-scroll">
        {placementEarned && (
          <div
            className="dg-result-card"
            style={{ marginBottom: 16, border: '1px solid rgba(250,204,21,0.45)', cursor: 'pointer' }}
            onClick={() => setPlacementEarned(null)}
          >
            <div className="dg-result-title" style={{ color: '#fde047' }}><Coin /> Coins Earned!</div>
            <div style={{ fontSize: '0.9rem', marginTop: 6 }}>
              You earned <strong style={{ color: '#fde047' }}>+{placementEarned.coins} coins</strong> from
              your Word Hunt placement{placementEarned.wins + placementEarned.seconds + placementEarned.thirds > 1 ? 's' : ''}:
              {placementEarned.wins > 0 && ` ${placementEarned.wins}× 🥇 Win`}
              {placementEarned.seconds > 0 && ` ${placementEarned.seconds}× 🥈 2nd`}
              {placementEarned.thirds > 0 && ` ${placementEarned.thirds}× 🥉 3rd`}
            </div>
            <div style={{ fontSize: '0.68rem', color: 'rgba(255,255,255,0.4)', marginTop: 6 }}>tap to dismiss</div>
          </div>
        )}
        <div className="dg-result-card" style={{ marginBottom: 16 }}>
          <div className="dg-result-title">Today's Puzzle</div>
          <div style={{ fontSize: '0.88rem', color: 'rgba(255,255,255,0.6)', margin: '8px 0' }}>
            {canDaily
              ? `One 90-second attempt. Same board for everyone. Every ${POINTS_PER_COIN} points pays 1 coin, and the day's top 3 win more.`
              : 'One 90-second attempt on the same board as everyone else, ranked on the daily leaderboard. Needs an account — Play for Fun, on the games menu, doesn\u2019t.'}
          </div>
          {todayScore && (
            <div style={{ fontSize: '0.95rem', color: '#fde047', fontWeight: 700 }}>
              Your score: {(todayScore.points ?? 0).toLocaleString()} · {todayScore.words ?? 0} word{todayScore.words === 1 ? '' : 's'}
            </div>
          )}
          {todayScore && (
            <button
              className="dg-btn dg-share-btn"
              style={{ marginTop: 10 }}
              onClick={() => handleShare(todayScore.points ?? 0, todayScore.words ?? 0)}
            >
              🔤 Share Score
            </button>
          )}
        </div>
        {!canDaily ? (
          <button
            className="dg-btn"
            style={{ marginBottom: 10 }}
            onClick={() => setDailyPitch(true)}
          >
            🔒 Today's Board — Members Only
          </button>
        ) : todayScore ? (
          <p style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.45)', textAlign: 'center', margin: '0 0 10px' }}>
            You've played today — a new board drops at midnight Central Time.
            Play for Fun from the games menu as much as you like in the meantime.
          </p>
        ) : (
          <button
            className="dg-btn primary"
            style={{ marginBottom: 10 }}
            disabled={dictStatus !== 'ready'}
            onClick={() => startGame('daily')}
          >
            {dictStatus === 'loading' ? <LoadingDots label="Loading dictionary" />
              : dictStatus === 'error' ? 'Dictionary failed — reopen the game'
              : "Play Today's Board"}
          </button>
        )}
        {/* The board used to stay readable for guests, as the pitch. The owner
            asked for guests not to see leaderboards at all, so the button is
            locked for a guest and opens the account pitch (openLeaderboard). */}
        <button className={`dg-btn${guest ? ' guest-locked' : ''}`} style={{ marginBottom: 16 }} onClick={openLeaderboard}>
          {guest ? '🔒 Leaderboard — Members Only' : 'View Leaderboard'}
        </button>

        {/* ── PLAY FOR FUN USED TO HAVE A CARD HERE ──────────────────────────
            It was the only way in when this screen was the whole of Word Hunt.
            The games menu now offers Play Daily / Play for Fun / Play with
            Friends side by side, and ?mode=fun deals a board straight away — so
            a player choosing Play for Fun never passes this screen, while one
            who came for the daily board was being offered a second game
            underneath the one they asked for.

            Removed rather than left as a second door. Two doors to one mode is
            how the copy above came to tell people to look "below" for something
            that had already moved to the menu. */}
        {admin && (
          <>
            <button
              className="dg-btn"
              style={{ marginTop: 10, background: 'rgba(239,68,68,0.18)', color: '#f87171', border: '1px solid rgba(239,68,68,0.3)' }}
              onClick={() => setAdminConfirm('scores')}
            >
              Admin: Reset Today's Scores
            </button>
            <button
              className="dg-btn"
              style={{ marginTop: 6, background: 'rgba(239,68,68,0.18)', color: '#f87171', border: '1px solid rgba(239,68,68,0.3)' }}
              onClick={() => setAdminConfirm('board')}
            >
              Admin: New Board (resets scores)
            </button>
          </>
        )}
      </div>
      {shareToast && <div className="dg-share-toast">Copied to clipboard!</div>}
      {lbPitch && (
        <div className="games-bonus-overlay" onClick={() => setLbPitch(false)}>
          <div onClick={(e) => e.stopPropagation()}>
            <GuestUpsell capability="leaderboards" onDismiss={() => setLbPitch(false)} />
          </div>
        </div>
      )}
      {dailyPitch && (
        <div className="games-bonus-overlay" onClick={() => setDailyPitch(false)}>
          <div onClick={(e) => e.stopPropagation()}>
            <GuestUpsell capability="daily" onDismiss={() => setDailyPitch(false)} />
          </div>
        </div>
      )}
      {adminConfirm && (
        <ConfirmModal
          title={adminConfirm === 'board' ? 'Generate a new board?' : "Reset today's scores?"}
          message={adminConfirm === 'board'
            ? "Everyone gets a brand-new board for today, and ALL of today's scores are wiped so the day restarts fairly."
            : "Deletes every score submitted today so the whole day can be replayed on the same board."}
          actions={[
            {
              label: adminBusy ? 'Working…' : (adminConfirm === 'board' ? 'New Board' : 'Reset Scores'),
              className: 'golf-btn',
              onClick: adminConfirm === 'board' ? handleAdminNewBoard : handleAdminResetScores,
            },
            { label: 'Cancel', className: 'golf-modal-btn', onClick: () => setAdminConfirm(null) },
          ]}
        />
      )}
    </div>
  );
}
