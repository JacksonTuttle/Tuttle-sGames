import { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../../../firebase';
import { isAdmin } from '../../../utils/social/admin';
import ConfirmModal from '../../../components/ConfirmModal';
import { HOLES } from './utils/courses';
import {
  todayDateStr, getDailyHoles,
  fetchTodayScore, submitDailyGolfScore, resetAllDailyGolfScores, listenDailyLeaderboard,
  updateGolfStats,
  fetchCourseOverride, setCourseOverride, settleDailyPlacements, settleGolfHoleCoins,
  awardFunGolfHole, fetchGolfFunEarnedToday, getFunHoles,
} from '../../../utils/golf/dailyGolf';
import { setActiveGame, clearActiveGame } from '../../../utils/social/friends';
import { isGuest } from '../../../utils/social/guest';
import {
  reportGolfHole, reportGolfRound, reportFunGolfHole, funHolesToNextRound,
} from '../../../utils/daily/challengeHooks';
import { standingLine } from '../../../utils/standings';
import { fetchEquipped, fetchRetryState, spendRetryToken } from '../../../utils/economy/shop';
import DailyGolfScene from './DailyGolfScene';
import DailyGolfRules from './DailyGolfRules';
import RulesButton from '../../../components/RulesButton';
import DailyGolfTutorial from './DailyGolfTutorial';
import { playGolfHitSound, playGolfSplashSound, playGolfCupSound, playGolfWallSound } from '../../../utils/sound';
import './css/DailyGolf.css';
import { CLUBS, updateFlying, updateRolling, checkCup, autoSelectClub } from './utils/physics';
import { windArrow, holeYards, shiftDate, roundWord, coinsForDiff, GOLF_FUN_DAILY_COIN_CAP,
} from './utils/scoring';
import { scoreLabel, scoreToneClass, toParText } from '../../../utils/golf/scoreText';
import { saveProgress, loadProgress, clearProgress } from './utils/persistence';
import { makeBallPhaseHandler } from './utils/ballPhase';
import LoadingDots from '../../../components/LoadingDots';
import Leaderboard, { CommentBox } from './components/Leaderboard';
import AlreadyPlayedScreen from './components/AlreadyPlayedScreen';
import FunRoundNotes from './components/FunRoundNotes';
import HoleChips from './components/HoleChips';

import Coin from '../../../components/Coin';
import { coinText } from '../../../utils/coinText';
// ── MAIN GAME ─────────────────────────────────────────────────────────────────

/**
 * `startInFun` drops the screen straight into a Play for Fun round — the
 * /golf-for-fun route on the Games page. Same component and the same gates as
 * the daily; it just skips the menu, because arriving from a button that says
 * "Play for Fun" and landing on the daily's menu is a dead end.
 */
export default function DailyGolfGame({ startInFun = false }) {
  const navigate = useNavigate();
  const user     = auth.currentUser;
  const admin    = isAdmin(user);

  const [bootState, setBootState]   = useState('loading');
  const [placementEarned, setPlacementEarned] = useState(null); // { wins, seconds, thirds, coins } just credited at boot
  const [todayScore, setTodayScore] = useState(null);
  const [todayHoles, setTodayHoles] = useState([]);

  const [uiStrokes, setUiStrokes] = useState(0);
  const [uiHoleIdx, setUiHoleIdx] = useState(0);
  const [uiPhase,   setUiPhase]   = useState('idle');
  const [club,      setClub]      = useState('iron');

  const [holeStrokes,    setHoleStrokes]    = useState([]);
  const [showHoleResult, setShowHoleResult] = useState(false);
  const [holeCoins,      setHoleCoins]      = useState(0); // coins won this hole, shown on the result popup
  const [showGameOver,   setShowGameOver]   = useState(false);
  // Where the leaderboard was opened FROM, so backing out of it returns
  // there. Without this, finishing a round and tapping through to the
  // leaderboard threw the results away on the way back.
  const [lbFrom, setLbFrom] = useState('menu');
  const [leaderboard,    setLeaderboard]    = useState([]);
  const [lbLoaded,       setLbLoaded]       = useState(false);
  const [showHolePicker, setShowHolePicker] = useState(false);
  const [uiDist,         setUiDist]         = useState(0);
  const [lbDate,         setLbDate]         = useState(todayDateStr());
  const [lbDayHoles,     setLbDayHoles]     = useState(null);
  const [submitted,      setSubmitted]      = useState(false);
  const [submitError,    setSubmitError]    = useState(false);
  const [showQuit,       setShowQuit]       = useState(false);
  const [shareToast,     setShareToast]     = useState(false);

  const gsRef            = useRef(null);
  const uiHoleIdxRef     = useRef(0);
  const holeStrokesRef   = useRef([]);
  const clubDefRef       = useRef(CLUBS[club]);
  const powerFillRef     = useRef(null);
  const cancelAimRef     = useRef(null);
  const recenterCamRef   = useRef(null);
  // Swing meter overlay — the scene drives these DOM nodes at 60fps (needle
  // position + zone gradient), same imperative pattern as the power bar.
  const meterTrackRef    = useRef(null);
  const meterNeedleRef   = useRef(null);
  const meterZoneTimerRef = useRef(null);
  const [meterZone, setMeterZone] = useState(null);
  const [cosmetics, setCosmetics] = useState({});
  const [retryState, setRetryState] = useState({ inventory: [], lastGolfRetryDate: null });
  const [retryBusy, setRetryBusy] = useState(false);
  const [showRetryConfirm, setShowRetryConfirm] = useState(false);
  const handleMeterResult = useCallback((zone) => {
    setMeterZone(zone);
    clearTimeout(meterZoneTimerRef.current);
    meterZoneTimerRef.current = setTimeout(() => setMeterZone(null), 1500);
  }, []);
  const windArrowSpanRef  = useRef(null);
  const windOverlayRef    = useRef(null);
  const handlePowerChange = useCallback((power) => {
    if (!powerFillRef.current) return;
    const pct = Math.round(power * 100);
    powerFillRef.current.style.height = `${pct}%`;
    powerFillRef.current.style.background =
      power < 0.4 ? '#4ade80' : power < 0.75 ? '#facc15' : '#f87171';
  }, []);
  const dateStr          = useRef(todayDateStr());

  /** Opens today's board, remembering the screen to come back to. */
  const openLeaderboard = (from) => {
    setLbDate(todayDateStr());
    setLbLoaded(false);
    setLbFrom(from);
    setBootState('leaderboard');
  };

  const handleShare = useCallback((holeStrokesArr, holesArr) => {
    const totalPar = holesArr.reduce((a, h) => a + h.par, 0);
    const total    = holeStrokesArr.reduce((a, b) => a + b, 0);
    const rel      = total - totalPar;
    const relStr   = toParText(rel);
    const emojis   = holeStrokesArr.map((s, i) => {
      const d = s - (holesArr[i]?.par ?? 3);
      return d <= -2 ? '🦅' : d === -1 ? '🐦' : d === 0 ? '⛳' : d === 1 ? '🟠' : '🔴';
    }).join('');
    // Where that round actually placed — a stroke count means little on its own.
    const place = standingLine(leaderboard, user?.uid, { valueOf: e => e.totalStrokes, better: 'low' });
    const text = `Golf — Daily ${dateStr.current}\n${relStr} (${total} strokes · par ${totalPar})`
      + (place ? `\n${place}` : '')
      + `\n${emojis}\ntuttlesgames.com`;
    if (navigator.share) {
      navigator.share({ title: 'Golf', text }).catch(() => {});
    } else {
      navigator.clipboard?.writeText(text).then(() => {
        setShareToast(true);
        setTimeout(() => setShareToast(false), 2200);
      });
    }
  }, [leaderboard, user]);
  const courseVersionRef = useRef(0);

  /**
   * The one part of the shared play screen that changes what the game DOES —
   * the save and the auto-club. Built here rather than written inline in both
   * screens, because the two copies differed only in which key to save under
   * and were otherwise identical. See utils/ballPhase.js.
   *
   * DECLARED AFTER EVERYTHING IT READS. The first attempt put it up with the
   * other handlers and hit a temporal dead zone on `dateStr` — a
   * ReferenceError at mount, which is the blank screen this file's test suite
   * exists to catch.
   */
  const onBallPhase = makeBallPhaseHandler({
    saveKey: dateStr.current,
    gsRef, uiHoleIdxRef, holeStrokesRef, courseVersionRef,
    setUiDist, setClub,
    sounds: { hit: playGolfHitSound, splash: playGolfSplashSound, cup: playGolfCupSound },
  });

  const savedProgressRef = useRef(null);
  // `isPracticeRef` means "this round is not officially scored" — true of a
  // practice round AND of a for-fun one, since neither is submitted.
  const isPracticeRef    = useRef(false);
  // `isFunRef` narrows that: a for-fun round on a fresh random course, which
  // pays the ordinary per-hole rate until today's allowance runs out. The two
  // flags are separate because "don't submit this" and "do pay for this" are
  // genuinely different questions and a practice round answers them
  // differently — see getFunHoles.
  const isFunRef         = useRef(false);
  // A for-fun round swaps `todayHoles` for its own five, so the day's real
  // course is parked here and put back on the way out. Without it the menu
  // would go on listing whichever random course you last played as "Today's
  // Course", and the leaderboard would render its pars against the wrong
  // holes.
  const dailyHolesRef    = useRef([]);
  // Holes left before the next round credit — see FunRoundNotes.
  const [funToNextRound, setFunToNextRound] = useState(null);
  // Today's for-fun allowance, so the screen can say when it is spent rather
  // than silently paying zero and looking broken.
  const [funEarnedToday, setFunEarnedToday] = useState(0);

  /**
   * A GUEST ON THE FOR-FUN ROUND. The /golf-for-fun route is open to guests
   * (App.jsx says why); every other way into this screen is behind the daily
   * gate. The rules let a guest write nothing on their own document but the
   * `guest` flag, so every write below - placements, fun-allowance reads that
   * feed a coin write, per-hole coins, challenge progress, presence - is
   * skipped for one rather than sent and refused into the error log. The
   * round itself is the same round.
   */
  const guest = isGuest(user);

  // Friends see "Playing Daily Golf" while a round is actually in progress
  useEffect(() => {
    const uid = user?.uid;
    if (!uid || guest) return;
    if (bootState === 'done') setActiveGame(uid, { game: 'dailyGolf', status: 'playing' });
    else clearActiveGame(uid);
    return () => { clearActiveGame(uid); };
  }, [bootState, guest]);

  useEffect(() => { fetchEquipped(user?.uid).then(setCosmetics); }, [user?.uid]);
  useEffect(() => {
    if (!user?.uid || guest) return;
    fetchGolfFunEarnedToday(user.uid).then(setFunEarnedToday);
  }, [user?.uid, guest]);
  useEffect(() => { fetchRetryState(user?.uid).then(setRetryState); }, [user?.uid]);

  const retryAvailable = retryState.inventory.includes('retry_daily_golf')
    && retryState.lastGolfRetryDate !== dateStr.current;

  const handleUseRetry = async () => {
    if (!user?.uid || retryBusy) return;
    setRetryBusy(true);
    try {
      await spendRetryToken(user.uid, 'retry_daily_golf', dateStr.current);
      setRetryState(s => ({
        ...s,
        inventory: s.inventory.filter(id => id !== 'retry_daily_golf'),
        lastGolfRetryDate: dateStr.current,
      }));
      setShowRetryConfirm(false);
      isPracticeRef.current = false;
      setHoleStrokes([]);
      setShowGameOver(false);
      setSubmitted(false);
      setSubmitError(false);
      initHole(todayHoles, 0);
      setBootState('done');
    } catch (e) {
      console.error('Retry token use failed:', e);
      setShowRetryConfirm(false);
    }
    setRetryBusy(false);
  };

  // ── BOOT ───────────────────────────────────────────────────────────────────
  useEffect(() => {
    // Count finished days toward Win/2nd/3rd, credit placement coins — and
    // TELL the player when something was just credited.
    if (user?.uid && !guest) {
      settleDailyPlacements(user.uid).then((earned) => {
        if (earned?.coins > 0) setPlacementEarned(earned);
      });
    }
    (async () => {
      // Firestore override first — set when an admin changes the course, so
      // every player sees the same holes. Falls back to the daily seed.
      let holes = null;
      const override = await fetchCourseOverride(dateStr.current);
      if (override?.holeNames?.length) {
        const byName = new Map(HOLES.map(h => [h.name, h]));
        const mapped = override.holeNames.map(n => byName.get(n)).filter(Boolean);
        if (mapped.length === override.holeNames.length) {
          holes = mapped;
          courseVersionRef.current = override.version ?? 1;
        }
      }
      if (!holes) holes = getDailyHoles(dateStr.current, HOLES).slice(0, 5);
      setTodayHoles(holes);

      const score = await fetchTodayScore(user?.uid);
      if (score) {
        setTodayScore(score);
      } else {
        const saved = loadProgress(dateStr.current);
        // Discard in-round progress from before an admin course swap
        savedProgressRef.current =
          saved && (saved.courseVersion ?? 0) === courseVersionRef.current ? saved : null;
      }
      setBootState('menu');
    })();
  }, []);

  useEffect(() => {
    if (bootState !== 'already_played' && bootState !== 'leaderboard' && !showGameOver) return;
    // The leaderboard screen can browse past days; other views always show today
    const viewDate = bootState === 'leaderboard' ? lbDate : dateStr.current;
    setLbLoaded(false);
    return listenDailyLeaderboard(viewDate, (entries) => {
      setLeaderboard(entries);
      setLbLoaded(true);
    });
  }, [bootState, showGameOver, lbDate]);

  // Load the viewed day's course (for per-hole pars in the breakdown) — checks
  // the admin override first, then falls back to that day's seeded course.
  useEffect(() => {
    if (bootState !== 'leaderboard' || lbDate === dateStr.current) { setLbDayHoles(null); return; }
    let alive = true;
    (async () => {
      const ov = await fetchCourseOverride(lbDate);
      let holes = null;
      if (ov?.holeNames?.length) {
        const byName = new Map(HOLES.map(h => [h.name, h]));
        const mapped = ov.holeNames.map(n => byName.get(n)).filter(Boolean);
        if (mapped.length === ov.holeNames.length) holes = mapped;
      }
      if (!holes) holes = getDailyHoles(lbDate, HOLES).slice(0, 5);
      if (alive) setLbDayHoles(holes);
    })();
    return () => { alive = false; };
  }, [bootState, lbDate]);

  // ── INIT HOLE ──────────────────────────────────────────────────────────────
  const initHole = useCallback((holes, idx, ballState = null) => {
    const hole = holes[idx];
    const initBall    = ballState ? { x: ballState.x, y: ballState.y, z: 0 } : { ...hole.tee, z: 0 };
    const initStrokes = ballState?.strokes ?? 0;
    const fakeGs = { ball: initBall, strokes: initStrokes, hole };
    const defaultClub = autoSelectClub(fakeGs) || 'driver';
    gsRef.current = {
      ball:     { ...initBall },
      vx: 0, vy: 0, vz: 0,
      trail:    [],
      phase:    'idle',
      drag:     null,
      prevBall: { ...initBall },
      strokes:  initStrokes,
      hole,
      club:     defaultClub,
      lipout:   0,
    };
    setUiStrokes(initStrokes);
    setUiHoleIdx(idx);
    setUiPhase('idle');
    setClub(defaultClub);
    setUiDist(Math.round(Math.hypot(initBall.x - hole.cup.x, initBall.y - hole.cup.y)));
  }, []);

  /**
   * Start a Play for Fun round: five holes drawn fresh, every time.
   *
   * Deals a NEW course on every call, so "Play Again" at the end is a new
   * course too — the mode pays, so it must never become a memorised loop.
   */
  const startFunRound = useCallback(() => {
    if (!dailyHolesRef.current.length) dailyHolesRef.current = todayHoles;
    const holes = getFunHoles(HOLES);
    isPracticeRef.current = true;   // never submitted
    isFunRef.current = true;        // ...but it does pay
    setTodayHoles(holes);
    setHoleStrokes([]);
    setShowGameOver(false);
    setShowHoleResult(false);
    setSubmitted(true);             // nothing to save, so nothing to wait for
    initHole(holes, 0);
    setBootState('done');
  }, [initHole, todayHoles]);

  /** Back to the menu, with the day's own course restored. */
  const leaveFunRound = useCallback((next = 'menu') => {
    // The menu is the daily's, which a guest cannot play: home instead.
    if (guest && next === 'menu') { navigate('/home'); return; }
    if (dailyHolesRef.current.length) setTodayHoles(dailyHolesRef.current);
    isFunRef.current = false;
    isPracticeRef.current = false;
    setShowGameOver(false);
    setBootState(next);
  }, [guest, navigate]);

  // Arriving from the Games page's Play for Fun button. Waits for boot to
  // settle rather than firing on mount: the round needs the day's course
  // parked first (see dailyHolesRef), so that leaving it puts the menu back
  // the way the daily expects to find it. Once only, so "Back to Daily Golf"
  // is not immediately undone.
  const funBootedRef = useRef(false);
  useEffect(() => {
    if (!startInFun || funBootedRef.current) return;
    if (bootState !== 'menu' && bootState !== 'already_played') return;
    funBootedRef.current = true;
    startFunRound();
  }, [startInFun, bootState, startFunRound]);

  // ── ADMIN: reset scores only — stays on menu, no game navigation ──────────
  const doAdminResetScores = useCallback(async () => {
    if (!user) return;
    const ok = await resetAllDailyGolfScores();
    if (!ok) { alert('Reset failed — check Firestore rules (admin must be able to delete all dailyGolfScores docs).'); return; }
    setTodayScore(null);
    setShowGameOver(false);
    setHoleStrokes([]);
    setSubmitted(false);
    setSubmitError(false);
    setLeaderboard([]);
    setLbLoaded(false);
    setBootState('menu');
  }, [user]);

  // ── ADMIN: play one specific hole by index into HOLES ─────────────────────
  const handleAdminPlayHole = useCallback((hole) => {
    setShowHolePicker(false);
    isPracticeRef.current = true;
    const singleHole = [hole];
    setTodayHoles(singleHole);
    setHoleStrokes([]);
    setShowGameOver(false);
    setShowHoleResult(false);
    initHole(singleHole, 0);
    setBootState('done');
  }, [initHole]);

  // ── ADMIN: change course + reset scores ────────────────────────────────────
  const doAdminChangeCourse = useCallback(async () => {
    if (!user) return;
    const ok = await resetAllDailyGolfScores();
    if (!ok) { alert('Reset failed — check Firestore rules.'); return; }
    courseVersionRef.current += 1;
    const newSeed  = `${dateStr.current}_v${courseVersionRef.current}`;
    const excludeNames = todayHoles.map(h => h.name);
    const newHoles = getDailyHoles(newSeed, HOLES, excludeNames).slice(0, 5);
    try {
      // Publish to Firestore so ALL players get the new course, not just this device
      await setCourseOverride(dateStr.current, newHoles.map(h => h.name), courseVersionRef.current);
    } catch {
      alert('Course change failed — add a Firestore rule allowing writes to dailyGolfCourses.');
      return;
    }
    setTodayHoles(newHoles);
    setTodayScore(null);
    clearProgress(dateStr.current);
    savedProgressRef.current = null;
    setHoleStrokes([]);
    setShowGameOver(false);
    setShowHoleResult(false);
    setSubmitted(false);
    setSubmitError(false);
    setLeaderboard([]);
    setLbLoaded(false);
    setBootState('menu');
  }, [user, todayHoles]);

  // Destructive admin actions confirm first — they hit EVERY player's day
  const [adminConfirm, setAdminConfirm] = useState(null); // 'reset' | 'course'
  const handleAdminResetScores  = useCallback(() => setAdminConfirm('reset'), []);
  const handleAdminChangeCourse = useCallback(() => setAdminConfirm('course'), []);

  /**
   * ONE DEFINITION, RENDERED BY BOTH SCREENS THAT OFFER THE DO-OVER.
   *
   * The button is on the menu and on the score screen, and each screen
   * returns its own tree — so a modal written inside one of them simply does
   * not exist for the other. Copying it would work today and drift tomorrow,
   * which is how the wording of a confirmation ends up different depending on
   * which button you pressed to get there.
   */
  const retryConfirmModal = showRetryConfirm ? (
    <ConfirmModal
      title="Use Golf Do-Over?"
      message="This replaces today's score with whatever you shoot this round. Your current score stays until you finish the new one."
      actions={[
        { label: retryBusy ? 'Starting…' : 'Retry Today', className: 'golf-btn', onClick: handleUseRetry },
        { label: 'Cancel', className: 'golf-modal-btn', onClick: () => setShowRetryConfirm(false) },
      ]}
    />
  ) : null;

  const adminConfirmModal = adminConfirm ? (
    <ConfirmModal
      title={adminConfirm === 'reset' ? 'Reset All Scores?' : "Change Today's Course?"}
      message={adminConfirm === 'reset'
        ? "This deletes EVERY player's score for today. It can't be undone."
        : "This resets today's scores and gives ALL players a brand-new 5-hole course."}
      actions={[
        {
          label: adminConfirm === 'reset' ? 'Yes, Reset Scores' : 'Yes, Change Course',
          className: 'golf-btn danger',
          onClick: () => {
            const kind = adminConfirm;
            setAdminConfirm(null);
            (kind === 'reset' ? doAdminResetScores : doAdminChangeCourse)();
          },
        },
        { label: 'Cancel', className: 'golf-btn', onClick: () => setAdminConfirm(null) },
      ]}
    />
  ) : null;

  // ── PLAY: start or resume course ───────────────────────────────────────────
  const handlePlay = useCallback(() => {
    if (todayScore) { setBootState('already_played'); return; }
    isPracticeRef.current = false;
    const saved = savedProgressRef.current;
    if (saved && saved.holeIdx < todayHoles.length) {
      setHoleStrokes(saved.holeStrokes);
      initHole(todayHoles, saved.holeIdx, saved.ballState || null);
    } else {
      initHole(todayHoles, 0);
    }
    setBootState('done');
  }, [todayScore, todayHoles, initHole]);

  // keep club def ref in sync for shot calculations
  useEffect(() => {
    clubDefRef.current = CLUBS[club];
    if (gsRef.current) gsRef.current.club = club;
  }, [club]);

  useEffect(() => { uiHoleIdxRef.current  = uiHoleIdx;   }, [uiHoleIdx]);
  useEffect(() => { holeStrokesRef.current = holeStrokes; }, [holeStrokes]);

  // ── HOLE-END COIN AWARD ────────────────────────────────────────────────────
  // Par or better on an officially-scored round (not practice) earns coins,
  // shown on the hole-result popup below. Fires once per hole via the
  // showHoleResult false→true toggle (handleHoleNext resets it to false
  // before the next hole can complete).
  useEffect(() => {
    if (!showHoleResult) return;
    const h = todayHoles[uiHoleIdx];
    if (!h) return;
    const diff = uiStrokes - h.par;

    // FOR FUN pays the same per-hole rate, trimmed by what is left of today's
    // allowance — so the number shown has to be what actually landed, not
    // what the hole was worth. Awaited rather than fired and forgotten for
    // that reason: a popup reading +90 over a balance that moved by 10 is
    // worse than a popup that takes a moment.
    if (isFunRef.current) {
      setHoleCoins(0);
      if (user?.uid) {
        awardFunGolfHole(user.uid, diff).then(({ paid, earnedToday }) => {
          setHoleCoins(paid);
          setFunEarnedToday(earnedToday);
        });
        // Eighteen of these make a round. The mode deals five at a time, so
        // the tally has to outlive the round it was played in — see
        // reportFunGolfHole, which keeps it for the day.
        reportFunGolfHole(user.uid);
        // Read back AFTER reporting, so the number on the result screen counts
        // the hole that was just played rather than the one before it.
        setFunToNextRound(funHolesToNextRound());
      }
      return;
    }

    const coins = isPracticeRef.current || guest ? 0 : coinsForDiff(diff);
    setHoleCoins(coins);
    if (coins > 0 && user?.uid) settleGolfHoleCoins(user.uid, coins);
    // Challenge progress. Reported off the same diff the coins came from,
    // so a hole can never pay one and not the other. For-fun holes are left
    // out: a challenge is a thing to go and do, and one you can grind on an
    // unlimited mode is not.
    if (user?.uid && !isPracticeRef.current && !guest) reportGolfHole(user.uid, diff);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showHoleResult]);

  // ── HOLE RESULT → ADVANCE ─────────────────────────────────────────────────
  const handleHoleNext = () => {
    const gs        = gsRef.current;
    const completed = [...holeStrokes, gs.strokes];
    setHoleStrokes(completed);
    setShowHoleResult(false);

    const nextIdx = uiHoleIdx + 1;
    if (nextIdx >= todayHoles.length) {
      // Only a scored round owns the day's saved progress. A for-fun round is
      // a DIFFERENT course, so writing its position here would resume the
      // daily on the wrong holes with the wrong strokes; a practice round is
      // the right course but still a throwaway, and clearing on its behalf
      // would throw away a real round somebody was midway through.
      if (!isPracticeRef.current) clearProgress(dateStr.current);
      setShowGameOver(true);
      if (!isPracticeRef.current) {
        const totalStrokes = completed.reduce((a, b) => a + b, 0);
        const totalPar     = todayHoles.reduce((a, h) => a + h.par, 0);
        const scoreToPar = totalStrokes - totalPar;
        const scoreRecord = {
          date: dateStr.current, uid: user.uid,
          name: user.displayName || 'Player',
          totalStrokes, holeStrokes: completed, totalPar, scoreToPar,
        };
        reportGolfRound(user.uid);
        submitDailyGolfScore(scoreRecord).then(() => {
          setSubmitted(true);
          setTodayScore(scoreRecord); // keeps "already played" in sync after a retry
          updateGolfStats(user.uid, { totalStrokes, scoreToPar, dateStr: dateStr.current });
        }).catch((e) => { console.error('Daily golf score submit failed:', e); setSubmitError(true); });
      } else {
        setSubmitted(true); // practice mode — no submission needed
      }
    } else {
      if (!isPracticeRef.current) {
        saveProgress(dateStr.current, nextIdx, completed, null, courseVersionRef.current);
      }
      initHole(todayHoles, nextIdx);
    }
  };

  // ── SCREENS ────────────────────────────────────────────────────────────────
  // ── ADMIN HOLE PICKER — checked first so it overrides every other screen ──
  if (showHolePicker) {
    const parColors = { 3:'#4ade80', 4:'#facc15', 5:'#60a5fa', 6:'#f97316', 7:'#f87171', 8:'#c084fc', 9:'#f472b6', 10:'#fb923c', 11:'#a78bfa', 12:'#34d399' };
    return (
      <div className="dg-screen">
        <div className="dg-header">
          <button aria-label="Back" className="dg-back-btn" onClick={() => setShowHolePicker(false)}>&#8592;</button>
          <h2>Pick a Hole</h2>
          <span className="dg-date" style={{ color: '#f87171' }}>Admin</span>
        </div>
        <div className="dg-scroll">
          <p style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.4)', textAlign: 'center', margin: '0 0 12px' }}>
            Plays as a practice round — score is not submitted. Sorted by par, then length.
          </p>
          {[...HOLES].sort((a, b) => a.par - b.par || holeYards(a) - holeYards(b) || a.name.localeCompare(b.name)).map((h, i) => (
            <button
              key={h.name}
              onClick={() => handleAdminPlayHole(h)}
              style={{
                display: 'flex', alignItems: 'center', gap: 12,
                width: '100%', background: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.08)', borderRadius: 10,
                padding: '10px 14px', marginBottom: 6, cursor: 'pointer',
                textAlign: 'left', color: '#fff',
              }}
            >
              <span style={{ fontSize: '0.68rem', color: 'rgba(255,255,255,0.3)', width: 28, flexShrink: 0 }}>#{i + 1}</span>
              <span style={{ flex: 1, fontSize: '0.92rem', fontWeight: 600 }}>{h.name}</span>
              <span style={{ fontSize: '0.72rem', color: 'rgba(255,255,255,0.4)', flexShrink: 0 }}>{holeYards(h)} yd</span>
              <span style={{
                fontSize: '0.78rem', fontWeight: 700, padding: '2px 8px',
                borderRadius: 6, background: 'rgba(255,255,255,0.08)',
                color: parColors[h.par] ?? '#fff',
              }}>Par {h.par}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (bootState === 'loading') return (
    <div className="dg-screen">
      <div className="dg-header">
        <button aria-label="Back" className="dg-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
        <h2>Golf — Daily</h2>
      </div>
      <div className="dg-loading"><LoadingDots label="Loading today's course" /></div>
    </div>
  );

  if (bootState === 'menu') {
    const totalPar = todayHoles.reduce((a, h) => a + h.par, 0);

    const adminBtnStyle = { background: 'rgba(239,68,68,0.18)', color: '#f87171', border: '1px solid rgba(239,68,68,0.3)' };
    return (
      <div className="dg-screen">
        <div className="dg-header">
          <button aria-label="Back" className="dg-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
          <h2>{isFunRef.current ? 'Golf — Play for Fun' : 'Golf — Daily'}</h2>
          <span className="dg-date">{dateStr.current}</span>
          {/* ON THE MENU, NOT ONLY MID-ROUND.
              The other RulesButton in this file lives in the in-round header,
              so the walkthrough was offering itself to somebody who had
              already started their one official round of the day — which is
              precisely the round it exists to stop being the first one. */}
          <span style={{ marginLeft: 8 }}>
            <RulesButton
              title="How to Play Golf"
              tutorial={DailyGolfTutorial}
              gameKey="dailygolf"
            ><DailyGolfRules /></RulesButton>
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
                your Daily Golf placement{placementEarned.wins + placementEarned.seconds + placementEarned.thirds > 1 ? 's' : ''}:
                {placementEarned.wins > 0 && ` ${placementEarned.wins}× 🥇 Win`}
                {placementEarned.seconds > 0 && ` ${placementEarned.seconds}× 🥈 2nd`}
                {placementEarned.thirds > 0 && ` ${placementEarned.thirds}× 🥉 3rd`}
              </div>
              <div style={{ fontSize: '0.68rem', color: 'rgba(255,255,255,0.4)', marginTop: 6 }}>tap to dismiss</div>
            </div>
          )}
          <div className="dg-result-card" style={{ marginBottom: 16 }}>
            <div className="dg-result-title">Today's Course</div>
            <div style={{ fontSize: '1.1rem', fontWeight: 700, margin: '4px 0 14px', color: '#4ade80' }}>
              {todayHoles.length} Holes · Par {totalPar}
            </div>
            {todayHoles.map((h, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 0', borderBottom: i < todayHoles.length - 1 ? '1px solid rgba(255,255,255,0.06)' : 'none' }}>
                <span style={{ fontSize: '0.72rem', color: 'rgba(255,255,255,0.38)', width: 24 }}>H{i+1}</span>
                <span style={{ flex: 1, fontSize: '0.92rem', fontWeight: 600, textAlign: 'left' }}>{h.name}</span>
                <span style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.45)' }}>Par {h.par} · {holeYards(h)} yd</span>
              </div>
            ))}
          </div>
          <button className="dg-btn primary" style={{ marginBottom: 10 }} onClick={handlePlay}>
            {todayScore ? 'View Your Score' : savedProgressRef.current ? 'Resume Round' : "Play Today's Course"}
          </button>
          {/**
            * THE DO-OVER BELONGS WHERE PLAYING BELONGS.
            *
            * Reported twice, the second time with the words that name the bug:
            * "I'm not able to retry — when I go to the game I don't see an
            * option to play again", and then "I found it under view my score,
            * you would think it would be right here where the play [button
            * is]". Somebody who has BOUGHT a Do-Over opens the daily to use
            * it, and this screen — the one with every button about today's
            * round — did not mention it existed.
            *
            * Practice Round and Play for Fun were deliberately taken off this
            * screen and stay off: they are unlimited alternatives, and
            * stacking them under the one attempt that counts buried it.
            *
            * A Do-Over is not one of those. It IS today's round — the same
            * course, the same leaderboard, the one score that counts, bought
            * and paid for. It only appears when there is one to spend, so on
            * every other day this screen is exactly as it was.
            */}
          {todayScore && retryAvailable && (
            <button
              className="dg-btn"
              style={{
                marginBottom: 10,
                background: 'rgba(192,132,252,0.14)',
                color: '#c084fc',
                border: '1px solid rgba(192,132,252,0.4)',
              }}
              onClick={() => setShowRetryConfirm(true)}
            >
              🔁 Use Golf Do-Over
            </button>
          )}
          <button className="dg-btn" onClick={() => openLeaderboard('menu')}>
            View Leaderboard
          </button>
          {admin && <>
            <button className="dg-btn" style={{ marginTop: 10, ...adminBtnStyle }} onClick={handleAdminChangeCourse}>
              Admin: Change Course
            </button>
            <button className="dg-btn" style={{ marginTop: 6, ...adminBtnStyle }} onClick={handleAdminResetScores}>
              Admin: Reset Scores
            </button>
            <button className="dg-btn" style={{ marginTop: 6, ...adminBtnStyle }} onClick={() => setShowHolePicker(true)}>
              Admin: Play Any Hole
            </button>
          </>}
        </div>
        {adminConfirmModal}
        {retryConfirmModal}
      </div>
    );
  }

  if (bootState === 'leaderboard') {
    const isToday   = lbDate === dateStr.current;
    const navBtn = (dir, disabled) => (
      <button
        onClick={() => setLbDate(shiftDate(lbDate, dir))}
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
      <div className="dg-screen">
        <div className="dg-header">
          <button aria-label="Back" className="dg-back-btn" onClick={() => setBootState(lbFrom)}>&#8592;</button>
          <h2>{isFunRef.current ? 'Golf — Play for Fun' : 'Golf — Daily'}</h2>
          <span className="dg-date">{dateStr.current}</span>
        </div>
        <div className="dg-scroll">
          <div className="golf-section-label" style={{ marginBottom: 8 }}>Leaderboard</div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, marginBottom: 10 }}>
            {navBtn(-1, false)}
            <span style={{ fontSize: '0.9rem', fontWeight: 700, minWidth: 110, textAlign: 'center' }}>
              {isToday ? 'Today' : lbDate}
            </span>
            {navBtn(1, isToday)}
          </div>
          <Leaderboard entries={leaderboard} myUid={user?.uid} loaded={lbLoaded} todayHoles={lbDayHoles ?? todayHoles} />
          {admin && (
            <button className="dg-btn" style={{ marginTop: 16, background: 'rgba(239,68,68,0.18)', color: '#f87171', border: '1px solid rgba(239,68,68,0.3)' }} onClick={handleAdminResetScores}>
              Admin: Reset Scores
            </button>
          )}
        </div>
        {adminConfirmModal}
      </div>
    );
  }

  if (bootState === 'already_played') return (
    <>
    <AlreadyPlayedScreen
      score={todayScore}
      leaderboard={leaderboard}
      lbLoaded={lbLoaded}
      myUid={user?.uid}
      todayHoles={todayHoles}
      shareToast={shareToast}
      onShare={handleShare}
      onBack={() => setBootState('menu')}
      onPractice={() => { isPracticeRef.current = true; initHole(todayHoles, 0); setHoleStrokes([]); setBootState('done'); }}
      onPlayForFun={startFunRound}
      funCoinsLeft={Math.max(0, GOLF_FUN_DAILY_COIN_CAP - funEarnedToday)}
      retryAvailable={retryAvailable}
      onRetry={() => setShowRetryConfirm(true)}
      onAdminResetScores={admin ? handleAdminResetScores : null}
      onAdminChangeCourse={admin ? handleAdminChangeCourse : null}
    />
    {adminConfirmModal}
    {retryConfirmModal}
    </>
  );

  if (showGameOver) {
    const total  = holeStrokes.reduce((a, b) => a + b, 0);
    const par    = todayHoles.reduce((a, h) => a + h.par, 0);
    const rel    = total - par;
    const relStr = toParText(rel, 'Even');
    return (
      <div className="dg-screen">
        <div className="dg-header">
          <button aria-label="Back" className="dg-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
          <h2>{isFunRef.current ? 'Golf — Play for Fun' : 'Golf — Daily'}</h2>
          <span className="dg-date">{dateStr.current}</span>
        </div>
        <div className="dg-scroll">
          <div className="dg-result-card">
            <div className="dg-result-title">
              {isFunRef.current ? 'For Fun Complete'
                : isPracticeRef.current ? 'Practice Complete' : 'Course Complete'}
            </div>
            <div className={`dg-big-score ${scoreToneClass(rel)}`}>{relStr}</div>
            <div className="dg-big-rel">{total} strokes · par {par}</div>
            <div className="dg-celebration-word">{roundWord(rel)}</div>
            <HoleChips strokes={holeStrokes} holes={todayHoles} />
            {!isFunRef.current && !submitted && !submitError && <p className="dg-saving">Saving score…</p>}
            {!isFunRef.current && submitError && <p className="dg-save-error">Failed to save. Check connection.</p>}
            {!isFunRef.current && submitted   && <p className="dg-saved">Score saved!</p>}
            {isFunRef.current && (guest ? (
              <p className="dg-saved">
                Playing as a guest — nothing is saved. A free account keeps your coins,
                scores and streaks, and opens today's course and the leaderboard.
              </p>
            ) : (
              <FunRoundNotes
                earnedToday={funEarnedToday}
                coinCap={GOLF_FUN_DAILY_COIN_CAP}
                holesToNextRound={funToNextRound}
              />
            ))}
            {submitted && !isPracticeRef.current && (
              <CommentBox uid={user?.uid} dateStr={dateStr.current} initialComment={null} />
            )}
            {!isFunRef.current && <p className="dg-comeback">New course tomorrow at midnight CT</p>}
            {isFunRef.current && (
              <button className="dg-btn primary" style={{ marginTop: 10 }} onClick={startFunRound}>
                Play Again — New Course
              </button>
            )}
            <button className="dg-btn dg-share-btn" style={{ marginTop: 10 }} onClick={() => handleShare(isPracticeRef.current ? (todayScore?.holeStrokes ?? holeStrokes) : holeStrokes, todayHoles)}>
              Share Score
            </button>
            {/* The leaderboard is the thing people want next, so it's the
                primary action here — going Home to come back in was never
                meant to be the way to reach it. */}
            {isFunRef.current && guest ? (
              <button className="dg-btn primary" style={{ marginTop: 8 }} onClick={() => navigate('/create-account')}>
                Create a free account
              </button>
            ) : isFunRef.current ? (
              <button className="dg-btn" style={{ marginTop: 8 }} onClick={() => leaveFunRound('menu')}>
                Back to Daily Golf
              </button>
            ) : (
              <button className="dg-btn primary" style={{ marginTop: 8 }} onClick={() => openLeaderboard('done')}>
                View Leaderboard
              </button>
            )}
            <button className="dg-btn" style={{ marginTop: 8 }} onClick={() => navigate('/home')}>Home</button>
            {admin && (<>
              <button className="dg-btn" style={{ marginTop: 8, background: 'rgba(239,68,68,0.18)', color: '#f87171', border: '1px solid rgba(239,68,68,0.3)' }} onClick={handleAdminResetScores}>
                Admin: Reset Scores
              </button>
              <button className="dg-btn" style={{ marginTop: 6, background: 'rgba(239,68,68,0.18)', color: '#f87171', border: '1px solid rgba(239,68,68,0.3)' }} onClick={handleAdminChangeCourse}>
                Admin: Change Course
              </button>
            </>)}
            {adminConfirmModal}
          </div>
          {shareToast && <div className="dg-share-toast">Copied to clipboard!</div>}
          <div className="golf-section-label" style={{ marginBottom: 8 }}>Global Leaderboard</div>
          <Leaderboard entries={leaderboard} myUid={user?.uid} loaded={lbLoaded} todayHoles={todayHoles} />
        </div>
      </div>
    );
  }

  // ── PLAYING ────────────────────────────────────────────────────────────────
  const hole            = todayHoles[uiHoleIdx];
  const inMotion        = uiPhase === 'flying' || uiPhase === 'rolling' || uiPhase === 'aiming';

  return (
    <div className="dg-screen">
      <div className="dg-header">
        <button aria-label="Back" className="dg-back-btn" onClick={() => setShowQuit(true)}>&#8592;</button>
        <div className="dg-header-title">
          <span className="dg-header-game">{isFunRef.current ? 'Golf — Fun' : 'Golf — Daily'}</span>
          <span className="dg-header-holename">{hole?.name || ''}</span>
        </div>
        <div className="dg-header-right">
          <span className="dg-hole-label">Hole {uiHoleIdx + 1}/{todayHoles.length}</span>
          <span className="dg-par-label">Par {hole?.par} · {hole ? holeYards(hole) : 0} yd</span>
        </div>
        <span style={{ marginLeft: 8 }}>
          {/* No gameKey: the first-visit prompt belongs on the menu, above.
              Popping it up mid-hole would be an interruption, and it would
              also burn the one-time offer on somebody already playing. */}
          <RulesButton title="How to Play Golf" tutorial={DailyGolfTutorial}><DailyGolfRules /></RulesButton>
        </span>
      </div>

      {(() => {
        const completedPar     = todayHoles.slice(0, uiHoleIdx).reduce((a, h) => a + h.par, 0);
        const completedStrokes = holeStrokes.reduce((a, b) => a + b, 0);
        const diff = completedStrokes - completedPar;
        const relStr = toParText(diff);
        const relCls = scoreToneClass(diff);
        return (
          <div className="dg-score-strip">
            <div className="dg-hud-shots">
              <span className="dg-shots-num">{uiStrokes}</span>
              <span className="dg-shots-lbl">shots</span>
            </div>
            <div className="dg-hud-div" />
            <div className="dg-hud-round">
              <span className={`dg-round-val ${relCls}`}>{relStr}</span>
              <span className="dg-round-lbl">round</span>
            </div>
            <div className="dg-hud-div" />
            <div className="dg-hud-round">
              <span className="dg-round-val even">{uiDist}</span>
              <span className="dg-round-lbl">yd to pin</span>
            </div>
            <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
              {hole?.wind && <span className="dg-wind-lbl"><span ref={windArrowSpanRef}>{windArrow(hole.wind)}</span> {hole.wind.label}</span>}
              {uiPhase === 'water' && <span className="dg-penalty-tag">+1 OB</span>}
              {uiPhase === 'trees' && <span className="dg-penalty-tag">+1 Trees</span>}
            </div>
          </div>
        );
      })()}

      <div className="dg-canvas-wrap">
        {hole?.wind && (hole.wind.dx !== 0 || hole.wind.dy !== 0) && (
          <div className="dg-wind-overlay" ref={windOverlayRef} aria-hidden="true">
            {[0, 1, 2, 3, 4, 5].map(i => (
              <div
                key={i}
                className="dg-wind-particle dg-wind-right"
                style={{ '--delay': `${i * 0.45}s`, '--row': `${12 + i * 14}%` }}
              />
            ))}
          </div>
        )}
        <DailyGolfScene
          gsRef={gsRef}
          hole={todayHoles[uiHoleIdx]}
          clubDef={clubDefRef}
          updateFlying={updateFlying}
          updateRolling={updateRolling}
          checkCup={checkCup}
          onPhaseChange={(phase) => { setUiPhase(phase); onBallPhase(phase); }}
          onStrokesChange={setUiStrokes}
          onShowHoleResult={() => setShowHoleResult(true)}
          onWallBounce={playGolfWallSound}
          onPowerChange={handlePowerChange}
          cancelRef={cancelAimRef}
          windArrowRef={windArrowSpanRef}
          windOverlayRef={windOverlayRef}
          meterTrackRef={meterTrackRef}
          meterNeedleRef={meterNeedleRef}
          onMeterResult={handleMeterResult}
          recenterRef={recenterCamRef}
          cosmetics={cosmetics}
        />
        {uiPhase === 'aiming' && (
          <div className="dg-power-wrap">
            <div className="dg-power-track">
              <div className="dg-power-fill" ref={powerFillRef} />
            </div>
            <span className="dg-power-label">PWR</span>
          </div>
        )}
        {uiPhase === 'aiming' && club !== 'putter' && (
          <div className="dg-meter-wrap">
            <div className="dg-meter-track" ref={meterTrackRef}>
              <div className="dg-meter-needle" ref={meterNeedleRef} />
            </div>
            <span className="dg-meter-hint">RELEASE TO SWING!</span>
          </div>
        )}
        {meterZone && (
          <div className={`dg-meter-zone-tag ${meterZone}`}>
            {meterZone === 'green' ? 'PERFECT!' : meterZone === 'yellow' ? 'GOOD' : meterZone === 'orange' ? 'OFF-LINE!' : 'SHANK!'}
          </div>
        )}
        <button className="dg-recenter-btn" onClick={() => recenterCamRef.current?.()} aria-label="Recenter camera">⌖</button>
        <div className="dg-hint">Tap &amp; drag ball to aim · Drag back to cancel · Drag elsewhere to orbit</div>
      </div>

      <div className="dg-club-bar">
        {Object.entries(CLUBS).map(([key, c]) => (
          <button
            key={key}
            className={`dg-club-btn${club === key ? ' active' : ''}`}
            style={club === key ? { borderColor: c.color, color: c.color, background: `${c.color}18` } : {}}
            onClick={() => setClub(key)}
            disabled={inMotion}
          >
            <span className="dg-club-icon">{c.label}</span>
            <span className="dg-club-name">{c.name}</span>
            <span className="dg-club-range">{c.range}</span>
          </button>
        ))}
      </div>

      {showHoleResult && hole && (() => {
        const diff  = uiStrokes - hole.par;
        const label = scoreLabel(diff);
        const cls   = scoreToneClass(diff);
        return (
          <div className="dg-modal-overlay">
            <div className="dg-modal">
              <div className="dg-modal-hole-tag">Hole {uiHoleIdx + 1} · Par {hole.par}</div>
              <h3 className="dg-modal-hole-name">{hole.name}</h3>
              <div className={`dg-strokes-big ${cls}`}>{uiStrokes}</div>
              <div className={`dg-score-label ${cls}${holeCoins > 0 ? ' coin-win' : ''}`}>
                {coinText(holeCoins > 0 ? `${label}! You won ${holeCoins} Coins 🪙` : label)}
              </div>
              <button className="dg-btn primary" style={{ marginTop: 20 }} onClick={handleHoleNext}>
                {uiHoleIdx + 1 >= todayHoles.length ? 'See Results' : `Next: Hole ${uiHoleIdx + 2} →`}
              </button>
            </div>
          </div>
        );
      })()}

      {showQuit && (
        <ConfirmModal
          title="Leave Game?"
          message={isFunRef.current ? 'Exit, or deal a fresh course and start again. Coins you have already earned are yours.'
            : isPracticeRef.current ? 'Exit or restart your practice round.'
            : 'Your progress is saved. Resume from the menu when you\'re ready.'}
          actions={[
            { label: 'Leave', className: 'golf-modal-btn', onClick: () => { setShowQuit(false); if (isFunRef.current) leaveFunRound('menu'); else setBootState('menu'); } },
            ...(isFunRef.current ? [{
              label: 'New Course',
              className: 'golf-btn',
              onClick: () => { setShowQuit(false); startFunRound(); },
            }] : isPracticeRef.current ? [{
              label: 'Restart',
              className: 'golf-btn',
              onClick: () => { initHole(todayHoles, 0); setHoleStrokes([]); setShowQuit(false); },
            }] : []),
            { label: 'Keep Playing', className: 'golf-btn',       onClick: () => setShowQuit(false) },
          ]}
        />
      )}
    </div>
  );
}
