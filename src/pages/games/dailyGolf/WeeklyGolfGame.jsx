/**
 * WeeklyGolfGame — the weekly 18-hole course. Same engine/scene as the daily
 * round (this file mirrors DailyGolfGame's playing screen deliberately), but
 * a different competition shape: everyone gets the SAME 18 holes all week,
 * unlimited attempts, and only your best (lowest) total sits on the weekly
 * leaderboard. New course every Monday at midnight Central.
 */
import LoadingDots from '../../../components/LoadingDots';
import { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../../../firebase';
import { isAdmin } from '../../../utils/social/admin';
import { useMyPhotoURL } from '../../../hooks/useMyPhotoURL';
import ConfirmModal from '../../../components/ConfirmModal';
import { HOLES } from './utils/courses';
import {
  thisWeekStr, getWeeklyHoles, fetchWeeklyBest, submitWeeklyGolfScore, listenWeeklyLeaderboard,
  fetchWeeklyCourseOverride, setWeeklyCourseOverride, resetAllWeeklyGolfScores, settleWeeklyPlacements,
  settleGolfHoleCoins, WEEKLY_PLACEMENT_COINS,
} from '../../../utils/golf/dailyGolf';
import { setActiveGame, clearActiveGame } from '../../../utils/social/friends';
import { reportGolfHole, reportGolfRound } from '../../../utils/daily/challengeHooks';
import { standingLine } from '../../../utils/standings';
import { fetchEquipped } from '../../../utils/economy/shop';
import DailyGolfScene from './DailyGolfScene';
import DailyGolfRules from './DailyGolfRules';
import RulesButton from '../../../components/RulesButton';
import { playGolfHitSound, playGolfSplashSound, playGolfCupSound, playGolfWallSound } from '../../../utils/sound';
import './css/DailyGolf.css';
import { CLUBS, updateFlying, updateRolling, checkCup, autoSelectClub } from './utils/physics';
import { windArrow, chipClass, holeYards, roundWord, coinsForDiff, shiftWeek } from './utils/scoring';
import { saveProgress, loadProgress, clearProgress, roundSaveKey } from './utils/persistence';
import { makeBallPhaseHandler } from './utils/ballPhase';
import { roundFinishPlan } from './utils/roundFinish';
import Leaderboard from './components/Leaderboard';
import {
  roundByNumber, attemptsFor, holesForRound, playStatus, hasCard, canStartFresh,
} from '../../../utils/golf/golfTournament';
import {
  postRound, fetchMyCard, listenRound, todayStr, forfeitAttempt,
} from '../../../utils/golf/golfTournamentStore';

/**
 * `tour` turns this screen into a TOURNAMENT ROUND instead of the weekly
 * course, and it is a prop rather than a second copy of this file on purpose:
 * the 700 lines below are the golf — physics, holes, the swing meter, the
 * scorecard — and none of that differs between the two competitions. What
 * differs is which eighteen holes, where the score goes, who is allowed to
 * post one, and how many times. That is what the prop carries.
 *
 * Every weekly binding keeps its original behaviour when `tour` is absent, so
 * the free weekly course is untouched by this.
 *
 * ── A TOURNAMENT ROUND HAS NO LOBBY ─────────────────────────────────────────
 *
 * The weekly course opens on a menu — play, view the board, read the eighteen
 * holes — because that menu is the only place those things live.
 *
 * A tournament round has all three ALREADY, one screen back: the hub names the
 * round, holds every board with the cut line drawn on it, and its Play button
 * carries the attempts left. Booting into the menu here put a second copy of
 * that hub in front of the course — the same Play button, a board wearing
 * Weekly Golf's chrome (week arrows, "resets Monday midnight CT") over
 * tournament scores, and eighteen holes to scroll past. Pressing Play landed
 * you on Play.
 *
 * So in tour mode the menu is skipped: Play on the hub goes to the first tee.
 * The menu is still rendered for the ONE case that is not a duplicate — a
 * round you cannot play — where it exists to say why.
 *
 * `onLeave` is how every exit gets back. The hub renders this component inside
 * itself at /golf-tournament, so navigating to that path is navigating to the
 * page you are already on: React keeps the hub mounted, `playing` stays true,
 * and the back arrow does nothing at all.
 */
export default function WeeklyGolfGame({ tour = null, onLeave = null }) {
  const navigate = useNavigate();
  // Pulled out as scalars: the effects below key on WHICH tournament and WHICH
  // round, and depending on the object instead would re-subscribe on every
  // render of the parent for no reason.
  const tourId = tour?.tournamentId ?? null;
  const tourRound = tour?.round ?? 0;
  const roundName = tour ? (roundByNumber(tour.round)?.name || `Round ${tour.round}`) : '';
  // Back to the hub. The fallback navigate is for a tour round reached by some
  // other route later; from inside the hub it would be a no-op, which is why
  // onLeave exists.
  const leaveTour = useCallback(() => {
    if (onLeave) onLeave();
    else navigate('/golf-tournament');
  }, [onLeave, navigate]);
  // Boot reads the qualifiers ONCE, to decide whether this round can be played
  // at all. Depending on the object would re-run boot — and so re-decide a
  // round already in progress — every time the hub re-rendered.
  const tourRef = useRef(tour);
  tourRef.current = tour;
  const user     = auth.currentUser;
  const [myPhotoURL] = useMyPhotoURL(user?.uid);
  const admin    = isAdmin(user);

  // loading|starting|resume|menu|leaderboard|done
  const [bootState, setBootState] = useState('loading');
  // Giving up a round in flight: the confirm, the write, and its failure.
  const [confirmFresh, setConfirmFresh] = useState(false);
  const [busyFresh, setBusyFresh] = useState(false);
  const [freshError, setFreshError] = useState(false);
  // Seeded course computed once per mount so it can't swap mid-round on
  // rollover; an admin course override (fetched at boot) replaces it.
  const [weekHoles, setWeekHoles] = useState(() => (
    tour ? holesForRound(tour.tournamentId, tour.round, HOLES) : getWeeklyHoles(thisWeekStr(), HOLES)
  ));
  const [myBest,    setMyBest]    = useState(null);      // my stored best round this week (or null)
  const [placementEarned, setPlacementEarned] = useState(null); // weekly coins just credited at boot
  const courseVersionRef = useRef(0);

  const [uiStrokes, setUiStrokes] = useState(0);
  const [uiHoleIdx, setUiHoleIdx] = useState(0);
  const [uiPhase,   setUiPhase]   = useState('idle');
  const [club,      setClub]      = useState('iron');

  const [holeStrokes,    setHoleStrokes]    = useState([]);
  const [showHoleResult, setShowHoleResult] = useState(false);
  const [holeCoins,      setHoleCoins]      = useState(0); // coins won this hole, shown on the result popup
  const [showGameOver,   setShowGameOver]   = useState(false);
  // Which screen backing out of the leaderboard returns to — see the same
  // note in DailyGolfGame: without it, finishing a round and looking at the
  // board threw the results away.
  const [lbFrom, setLbFrom] = useState('menu');
  const openLeaderboard = (from) => { setLbLoaded(false); setLbFrom(from); setBootState('leaderboard'); };
  const [leaderboard,    setLeaderboard]    = useState([]);
  const [lbLoaded,       setLbLoaded]       = useState(false);
  const [uiDist,         setUiDist]         = useState(0);
  const [submitted,      setSubmitted]      = useState(false); // best-score write confirmed
  const [submitError,    setSubmitError]    = useState(false);
  const [beatBest,       setBeatBest]       = useState(false); // this round improved (or set) my best
  const [showQuit,       setShowQuit]       = useState(false);
  const [shareToast,     setShareToast]     = useState(false);

  const gsRef            = useRef(null);
  const uiHoleIdxRef     = useRef(0);
  const holeStrokesRef   = useRef([]);
  const clubDefRef       = useRef(CLUBS[club]);
  const powerFillRef     = useRef(null);
  const cancelAimRef     = useRef(null);
  const recenterCamRef   = useRef(null);
  const windArrowSpanRef = useRef(null);
  const windOverlayRef   = useRef(null);
  // Swing meter overlay — the scene drives these DOM nodes at 60fps (needle
  // position + zone gradient), same imperative pattern as the power bar.
  const meterTrackRef     = useRef(null);
  const meterNeedleRef    = useRef(null);
  const meterZoneTimerRef = useRef(null);
  const [meterZone, setMeterZone] = useState(null);
  const [cosmetics, setCosmetics] = useState({});
  const handleMeterResult = useCallback((zone) => {
    setMeterZone(zone);
    clearTimeout(meterZoneTimerRef.current);
    meterZoneTimerRef.current = setTimeout(() => setMeterZone(null), 1500);
  }, []);
  // Captured once per mount so the course can't silently swap mid-round if
  // the week rolls over while playing.
  const [weekStr] = useState(() => (tour ? tour.tournamentId : thisWeekStr()));
  /**
   * WHICH WEEK'S BOARD IS BEING LOOKED AT, which is not the same as which week
   * is being PLAYED.
   *
   * There was no way to look back at all: `weekStr` was the only week this
   * screen knew, so the leaderboard was pinned to the current one and every
   * finished week — the results everybody actually wants to argue about —
   * became unreachable the moment Monday rolled over. The daily board has had
   * this since it shipped; the weekly one simply never got it.
   */
  const [lbWeek, setLbWeek] = useState(() => (tour ? tour.tournamentId : thisWeekStr()));
  // The course a PAST week was played on, so the per-hole columns line up with
  // the round the scores came from. Null means "this week", which weekHoles
  // already holds.
  const [lbWeekHoles, setLbWeekHoles] = useState(null);
  // A distinct save key per competition AND per round, so a half-finished
  // tournament round is never resumed as the weekly course or as a different
  // round — which would post eighteen holes from the wrong board.
  const [saveKey] = useState(() => roundSaveKey(tour, thisWeekStr()));

  /**
   * The one part of the shared play screen that changes what the game DOES —
   * the save and the auto-club. Built here rather than written inline in both
   * screens, because the two copies differed only in which key to save under
   * and were otherwise identical. See utils/ballPhase.js.
   *
   * DECLARED AFTER EVERYTHING IT READS. The first attempt put it up with the
   * other handlers and hit a temporal dead zone on `saveKey` — a
   * ReferenceError at mount, which is the blank screen this file's test suite
   * exists to catch.
   */
  const onBallPhase = makeBallPhaseHandler({
    saveKey,
    gsRef, uiHoleIdxRef, holeStrokesRef, courseVersionRef,
    setUiDist, setClub,
    sounds: { hit: playGolfHitSound, splash: playGolfSplashSound, cup: playGolfCupSound },
  });
  // The SAME key, through the same function — it was written out again here,
  // and two copies of a key that drift apart save into a slot nothing loads.
  const [savedProgress, setSavedProgress] = useState(() => loadProgress(saveKey));
  // How many of this round's attempts are already spent, and therefore whether
  // there is anything to play. Null until the card has been read.
  const [attemptsUsed, setAttemptsUsed] = useState(null);

  const handlePowerChange = useCallback((power) => {
    if (!powerFillRef.current) return;
    const pct = Math.round(power * 100);
    powerFillRef.current.style.height = `${pct}%`;
    powerFillRef.current.style.background =
      power < 0.4 ? '#4ade80' : power < 0.75 ? '#facc15' : '#f87171';
  }, []);

  const handleShare = useCallback((holeStrokesArr, holesArr) => {
    const totalPar = holesArr.reduce((a, h) => a + h.par, 0);
    const total    = holeStrokesArr.reduce((a, b) => a + b, 0);
    const rel      = total - totalPar;
    const relStr   = rel === 0 ? 'E' : rel > 0 ? `+${rel}` : `${rel}`;
    const emojis   = holeStrokesArr.map((s, i) => {
      const d = s - (holesArr[i]?.par ?? 3);
      return d <= -2 ? '🦅' : d === -1 ? '🐦' : d === 0 ? '⛳' : d === 1 ? '🟠' : '🔴';
    }).join('');
    const place = standingLine(leaderboard, user?.uid, { valueOf: e => e.totalStrokes, better: 'low' });
    const title = tour ? `Golf Tournament — ${roundName}` : 'Weekly Golf';
    const heading = tour ? title : `Weekly Golf (week of ${weekStr})`;
    const text = `${heading}\n${relStr} (${total} strokes · par ${totalPar})`
      + (place ? `\n${place}` : '')
      + `\n${emojis}\ntuttlesgames.com`;
    if (navigator.share) {
      navigator.share({ title, text }).catch(() => {});
    } else {
      navigator.clipboard?.writeText(text).then(() => {
        setShareToast(true);
        setTimeout(() => setShareToast(false), 2200);
      });
    }
  }, [weekStr, leaderboard, user, tour, roundName]);

  // Friends see "Playing Golf" while a round is in progress
  useEffect(() => {
    const uid = user?.uid;
    if (!uid) return;
    if (bootState === 'done') setActiveGame(uid, { game: 'dailyGolf', status: 'playing' });
    else clearActiveGame(uid);
    return () => { clearActiveGame(uid); };
  }, [bootState]);

  useEffect(() => { fetchEquipped(user?.uid).then(setCosmetics); }, [user?.uid]);

  // ── BOOT ───────────────────────────────────────────────────────────────────
  useEffect(() => {
    // Credit any finished weeks' placement coins, and tell the player.
    // Weekly only — a tournament pays its prizes from the board, not here.
    if (user?.uid && !tourId) {
      settleWeeklyPlacements(user.uid).then((earned) => {
        if (earned?.coins > 0) setPlacementEarned(earned);
      });
    }
    if (tourId) {
      (async () => {
        const card = await fetchMyCard(tourId, tourRound, user?.uid);
        const used = Math.max(0, Number(card?.attempts) || 0);
        setAttemptsUsed(used);
        // ONLY A DOCUMENT WITH A SCORE IS A BEST. A forfeit leaves one behind
        // with an attempt spent and no card at all, and taking that as "your
        // best" would put an undefined into every sentence that quotes it.
        setMyBest(hasCard(card) ? card : null);
        const saved = loadProgress(saveKey);
        setSavedProgress(saved || null);
        /**
         * WHERE A TOURNAMENT ROUND OPENS. Three answers:
         *
         *   · can't play it   → the notice saying which reason applies;
         *   · half a card saved → ASK, rather than silently dropping them back
         *     on hole seven with no idea what happened to hole one;
         *   · otherwise       → straight to the first tee.
         */
        const status = playStatus({
          uid: user?.uid,
          now: todayStr(),
          tournamentId: tourId,
          qualifiers: tourRef.current?.qualifiers || {},
          attemptsUsed: used,
        });
        if (!status.playable) setBootState('menu');
        else if (saved && saved.holeIdx > 0) setBootState('resume');
        else setBootState('starting');
      })();
      return;
    }
    (async () => {
      // Admin override first (same pattern as the daily course), so every
      // player sees the same course after an admin swap.
      const ov = await fetchWeeklyCourseOverride(weekStr);
      if (ov?.holeNames?.length) {
        const byName = new Map(HOLES.map(h => [h.name, h]));
        const mapped = ov.holeNames.map(n => byName.get(n)).filter(Boolean);
        if (mapped.length === ov.holeNames.length) {
          setWeekHoles(mapped);
          courseVersionRef.current = ov.version ?? 1;
        }
      }
      // Progress from before a course swap is unplayable — discard it.
      const saved = loadProgress(saveKey);
      setSavedProgress(saved && (saved.courseVersion ?? 0) === courseVersionRef.current ? saved : null);
      const best = await fetchWeeklyBest(user?.uid);
      setMyBest(best);
      setBootState('menu');
    })();
  }, [user?.uid, weekStr, saveKey, tourId, tourRound]);

  // Loading resets (setLbLoaded(false)) happen at the click/finish sites that
  // open a leaderboard view — this effect only subscribes.
  useEffect(() => {
    if (bootState !== 'leaderboard' && !showGameOver) return undefined;
    // Only the leaderboard SCREEN browses. The game-over card is about the
    // round just played, so it always shows the week that round belongs to.
    const viewWeek = bootState === 'leaderboard' ? lbWeek : weekStr;
    setLbLoaded(false);
    if (tourId) {
      return listenRound(tourId, tourRound, (entries) => {
        setLeaderboard(entries);
        setLbLoaded(true);
      });
    }
    return listenWeeklyLeaderboard(viewWeek, (entries) => {
      setLeaderboard(entries);
      setLbLoaded(true);
    });
  }, [bootState, showGameOver, weekStr, lbWeek, tourId, tourRound]);

  /**
   * The viewed week's course, for the per-hole breakdown.
   *
   * Without this a past week's scores would be laid out against THIS week's
   * eighteen holes — every par wrong, every hole named wrong, and nothing on
   * screen saying so. The admin override is checked first for the same reason
   * the boot path checks it: a week whose course was swapped is stored under
   * that override, and the seeded course is no longer what was played.
   */
  useEffect(() => {
    if (bootState !== 'leaderboard' || lbWeek === weekStr) { setLbWeekHoles(null); return undefined; }
    let alive = true;
    (async () => {
      const ov = await fetchWeeklyCourseOverride(lbWeek);
      let holes = null;
      if (ov?.holeNames?.length) {
        const byName = new Map(HOLES.map(h => [h.name, h]));
        const mapped = ov.holeNames.map(n => byName.get(n)).filter(Boolean);
        if (mapped.length === ov.holeNames.length) holes = mapped;
      }
      if (!holes) holes = getWeeklyHoles(lbWeek, HOLES);
      if (alive) setLbWeekHoles(holes);
    })();
    return () => { alive = false; };
  }, [bootState, lbWeek, weekStr]);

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

  const startRound = useCallback((resume) => {
    setSubmitted(false);
    setSubmitError(false);
    setBeatBest(false);
    setShowGameOver(false);
    setShowHoleResult(false);
    const saved = resume ? savedProgress : null;
    if (saved && saved.holeIdx < weekHoles.length) {
      setHoleStrokes(saved.holeStrokes);
      initHole(weekHoles, saved.holeIdx, saved.ballState || null);
    } else {
      clearProgress(saveKey);
      setSavedProgress(null);
      setHoleStrokes([]);
      initHole(weekHoles, 0);
    }
    setBootState('done');
  }, [weekHoles, initHole, savedProgress, saveKey]);

  /**
   * 'starting' is boot's way of saying "play it" without having to reach into
   * startRound's closure from inside the boot effect — by the time this runs,
   * the saved progress it just read is committed state, so a half-played round
   * resumes exactly as the old Resume button resumed it.
   *
   * It lasts one render, because startRound moves to 'done'.
   */
  useEffect(() => {
    if (bootState === 'starting') startRound(true);
  }, [bootState, startRound]);

  /**
   * Give up the round in flight and deal a fresh one.
   *
   * THE ATTEMPT IS SPENT FIRST, AND THE FRESH ROUND ONLY STARTS IF THAT WRITE
   * LANDED. Dealing the new eighteen first would mean a failed write leaves a
   * player who has thrown away one card and paid nothing — which is the free
   * re-roll this whole thing exists to prevent, reachable by turning the wifi
   * off at the right moment.
   */
  const doStartFresh = useCallback(async () => {
    if (!tour || busyFresh) return;
    setBusyFresh(true);
    setFreshError(false);
    try {
      const used = await forfeitAttempt({
        uid: user?.uid,
        name: user?.displayName || 'Player',
        photoURL: myPhotoURL || user?.photoURL || null,
        round: tour.round,
        tournamentId: tour.tournamentId,
      });
      setAttemptsUsed(used);
      setConfirmFresh(false);
      clearProgress(saveKey);
      setSavedProgress(null);
      startRound(false);
    } catch (e) {
      console.error('giving up a tournament round failed:', e);
      setConfirmFresh(false);
      setFreshError(true);
    } finally {
      setBusyFresh(false);
    }
  }, [tour, busyFresh, user, myPhotoURL, saveKey, startRound]);

  useEffect(() => {
    clubDefRef.current = CLUBS[club];
    if (gsRef.current) gsRef.current.club = club;
  }, [club]);

  useEffect(() => { uiHoleIdxRef.current   = uiHoleIdx;   }, [uiHoleIdx]);
  useEffect(() => { holeStrokesRef.current = holeStrokes; }, [holeStrokes]);

  // ── HOLE-END COIN AWARD ────────────────────────────────────────────────────
  // Par or better earns coins, shown on the hole-result popup below — every
  // Weekly Golf round is officially scored (no practice mode here). Fires
  // once per hole via the showHoleResult false→true toggle (handleHoleNext
  // resets it to false before the next hole can complete).
  useEffect(() => {
    if (!showHoleResult) return;
    const h = weekHoles[uiHoleIdx];
    if (!h) return;
    const coins = coinsForDiff(uiStrokes - h.par);
    setHoleCoins(coins);
    if (coins > 0 && user?.uid) settleGolfHoleCoins(user.uid, coins);
    // Challenge progress. Reported off the same diff the coins came from,
    // so a hole can never pay one and not the other. No practice mode here —
    // every weekly hole is scored.
    if (user?.uid) reportGolfHole(user.uid, uiStrokes - h.par);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showHoleResult]);

  // ── ADMIN: reset this week's scores / swap this week's course ─────────────
  const [adminConfirm, setAdminConfirm] = useState(null); // 'reset' | 'course'

  const doAdminResetScores = useCallback(async () => {
    const ok = await resetAllWeeklyGolfScores();
    if (!ok) { alert('Reset failed — check Firestore rules (admin must be able to delete weeklyGolfScores docs).'); return; }
    setMyBest(null);
    setLeaderboard([]);
    setLbLoaded(false);
    setSubmitted(false);
    setBeatBest(false);
    setShowGameOver(false);
    setBootState('menu');
  }, []);

  const doAdminChangeCourse = useCallback(async () => {
    const ok = await resetAllWeeklyGolfScores();
    if (!ok) { alert('Reset failed — check Firestore rules.'); return; }
    courseVersionRef.current += 1;
    const newHoles = getWeeklyHoles(`${weekStr}_v${courseVersionRef.current}`, HOLES);
    try {
      await setWeeklyCourseOverride(weekStr, newHoles.map(h => h.name), courseVersionRef.current);
    } catch {
      alert('Course change failed — add a Firestore rule allowing admin writes to weeklyGolfCourses.');
      return;
    }
    setWeekHoles(newHoles);
    clearProgress(saveKey);
    setSavedProgress(null);
    setMyBest(null);
    setLeaderboard([]);
    setLbLoaded(false);
    setSubmitted(false);
    setBeatBest(false);
    setShowGameOver(false);
    setBootState('menu');
  }, [weekStr, saveKey]);

  const adminConfirmModal = adminConfirm ? (
    <ConfirmModal
      title={adminConfirm === 'reset' ? "Reset This Week's Scores?" : "Change This Week's Course?"}
      message={adminConfirm === 'reset'
        ? "This deletes EVERY player's best round for this week. It can't be undone."
        : "This resets this week's scores and gives ALL players a brand-new 18-hole course."}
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

  // ── HOLE RESULT → ADVANCE ─────────────────────────────────────────────────
  const handleHoleNext = () => {
    const gs        = gsRef.current;
    const completed = [...holeStrokes, gs.strokes];
    setHoleStrokes(completed);
    setShowHoleResult(false);

    const nextIdx = uiHoleIdx + 1;
    if (nextIdx >= weekHoles.length) {
      clearProgress(saveKey);
      setSavedProgress(null);
      setLbLoaded(false);
      setShowGameOver(true);
      const totalStrokes = completed.reduce((a, b) => a + b, 0);
      const totalPar     = weekHoles.reduce((a, h) => a + h.par, 0);
      /**
       * WHAT A FINISHED ROUND MEANS is worked out in one place — see
       * roundFinish.js — because the two questions it answers were being
       * answered by one `if`, and the wrong one won.
       *
       * A TOURNAMENT ROUND IS ALWAYS POSTED, even when it is worse: the
       * attempt is spent either way and the card keeps the better score. The
       * weekly board stores only an improvement. And EVERY finished round
       * counts towards a challenge, which is the part that was broken — it sat
       * inside the weekly improvement branch, so "finish a round of golf"
       * silently meant "finish your best round yet".
       */
      const plan = roundFinishPlan({ tour: !!tour, myBest, totalStrokes });
      if (plan.countsAsRound) reportGolfRound(user.uid);
      setBeatBest(plan.beatBest);
      if (plan.postsTournamentCard) {
        postRound({
          uid: user.uid,
          name: user.displayName || 'Player',
          photoURL: myPhotoURL || user.photoURL || null,
          round: tour.round,
          tournamentId: tour.tournamentId,
          totalStrokes, holeStrokes: completed, totalPar,
        }).then((res) => {
          setSubmitted(true);
          setAttemptsUsed(res.attempts);
          if (res.improved) {
            setMyBest({ totalStrokes, holeStrokes: completed, totalPar, scoreToPar: totalStrokes - totalPar });
          }
        }).catch((e) => { console.error('Tournament round submit failed:', e); setSubmitError(true); });
      } else if (plan.submitsWeeklyBest) {
        submitWeeklyGolfScore({
          uid: user.uid,
          name: user.displayName || 'Player',
          photoURL: myPhotoURL || user.photoURL || null,
          totalStrokes, holeStrokes: completed, totalPar,
        }).then(() => {
          setSubmitted(true);
          setMyBest({ totalStrokes, holeStrokes: completed, totalPar, scoreToPar: totalStrokes - totalPar });
        }).catch((e) => { console.error('Weekly golf score submit failed:', e); setSubmitError(true); });
      } else {
        setSubmitted(true); // nothing to save — best stands
      }
    } else {
      saveProgress(saveKey, nextIdx, completed, null, courseVersionRef.current);
      initHole(weekHoles, nextIdx);
    }
  };

  // ── SCREENS ────────────────────────────────────────────────────────────────
  if (bootState === 'loading' || bootState === 'starting') return (
    <div className="dg-screen">
      <div className="dg-header">
        <button className="dg-back-btn" onClick={() => (tour ? leaveTour() : navigate('/home'))}>&#8592;</button>
        <h2>{tour ? roundName : 'Weekly Golf'}</h2>
      </div>
      <div className="dg-loading">
        <LoadingDots label={tour ? 'Loading the course' : "Loading this week's course"} />
      </div>
    </div>
  );

  /**
   * A TOURNAMENT ROUND STOPS HERE ONLY WHEN IT CANNOT BE PLAYED.
   *
   * Not your round, you were cut, your attempts are gone, it is over —
   * `playStatus` in golfTournament.js decides which, and every one of them is a
   * dead button unless it is named. There is deliberately nothing else on this
   * screen: the board, the holes and the prizes are all one tap back on the
   * hub, and putting them here again is what made the round feel like a second
   * copy of Weekly Golf.
   */
  /**
   * ── COMING BACK TO HALF A ROUND ─────────────────────────────────────────
   *
   * The card resumes, which used to happen silently — you pressed Play and
   * appeared on hole seven with no explanation of where holes one to six had
   * gone. So it asks.
   *
   * STARTING FRESH SPENDS THE ATTEMPT, which is why it is not always offered.
   * The cost is what stops it being a free re-roll, and it means the option is
   * only honest when binning this round still leaves a round to play: with two
   * attempts, that is exactly once, from a player who has posted nothing.
   * `canStartFresh` is the whole rule and it lives in the model.
   */
  if (bootState === 'resume' && tour) {
    const onHole = Math.min(weekHoles.length, (savedProgress?.holeIdx ?? 0) + 1);
    const fresh = canStartFresh(tour.round, attemptsUsed ?? 0);
    const left = Math.max(0, attemptsFor(tour.round) - (attemptsUsed ?? 0));
    return (
      <div className="dg-screen">
        <div className="dg-header">
          <button className="dg-back-btn" onClick={leaveTour}>&#8592;</button>
          <h2>{roundName}</h2>
          <span className="dg-date">{weekHoles.length} holes</span>
        </div>
        <div className="dg-scroll">
          <div className="dg-result-card" style={{ marginBottom: 12 }}>
            <div className="dg-result-title">Round in progress</div>
            <div style={{ fontSize: '0.9rem', marginTop: 6 }}>
              You left off on <strong style={{ color: '#4ade80' }}>hole {onHole}</strong> of{' '}
              {weekHoles.length}. Your card is exactly as you left it.
            </div>
          </div>
          <button className="dg-btn primary" style={{ marginBottom: 10 }}
            onClick={() => startRound(true)}>
            Resume Round
          </button>
          {fresh && (
            <>
              <button className="dg-btn" style={{ marginBottom: 6 }} disabled={busyFresh}
                onClick={() => setConfirmFresh(true)}>
                {busyFresh ? 'Giving it up…' : 'Start Fresh · uses an attempt'}
              </button>
              <div style={{ fontSize: '0.72rem', color: 'rgba(255,255,255,0.45)', marginBottom: 12 }}>
                Giving this round up costs one of your {left} attempts and posts
                no score. You would have {left - 1} left to play.
              </div>
            </>
          )}
          {!fresh && (
            <div style={{ fontSize: '0.72rem', color: 'rgba(255,255,255,0.45)', marginBottom: 12 }}>
              This is your last attempt in this round, so it has to be finished
              rather than restarted. Only your best card counts, so a poor round
              can never cost you a score.
            </div>
          )}
          {freshError && (
            <div style={{ fontSize: '0.8rem', color: '#f87171', marginBottom: 10 }}>
              Couldn&apos;t give the round up — check your connection and try again.
              Your card is untouched.
            </div>
          )}
          <button className="dg-btn" onClick={leaveTour}>Back to Tournament</button>
        </div>
        {confirmFresh && (
          <ConfirmModal
            title="Give this round up?"
            message={`Your card on hole ${onHole} is thrown away and a fresh ${weekHoles.length} holes are dealt. It costs one attempt, and you cannot get it back.`}
            actions={[
              { label: 'Give it up', className: 'golf-modal-btn', onClick: doStartFresh },
              { label: 'Keep my card', className: 'golf-btn', onClick: () => setConfirmFresh(false) },
            ]}
          />
        )}
      </div>
    );
  }

  if (bootState === 'menu' && tour) {
    const status = playStatus({
      uid: user?.uid,
      now: todayStr(),
      tournamentId: tour.tournamentId,
      qualifiers: tour.qualifiers || {},
      attemptsUsed: attemptsUsed ?? 0,
    });
    return (
      <div className="dg-screen">
        <div className="dg-header">
          <button className="dg-back-btn" onClick={leaveTour}>&#8592;</button>
          <h2>{roundName}</h2>
          <span className="dg-date">{weekHoles.length} holes</span>
        </div>
        <div className="dg-scroll">
          <div className="dg-result-card" style={{ marginBottom: 10, border: '1px solid rgba(250,204,21,0.35)' }}>
            <div className="dg-result-title" style={{ color: '#fde047' }}>
              {status.state === 'cut' ? 'Not in this round'
                : status.state === 'spent' ? 'Rounds posted' : 'Closed'}
            </div>
            <div style={{ fontSize: '0.85rem', marginTop: 6 }}>{status.reason}</div>
          </div>
          <button className="dg-btn primary" onClick={leaveTour}>Back to Tournament</button>
        </div>
      </div>
    );
  }

  if (bootState === 'menu') {
    const totalPar = weekHoles.reduce((a, h) => a + h.par, 0);
    const hasSave  = !!savedProgress;
    return (
      <div className="dg-screen">
        <div className="dg-header">
          <button className="dg-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
          <h2>Weekly Golf</h2>
          <span className="dg-date">wk {weekStr}</span>
        </div>
        <div className="dg-scroll">
          {placementEarned && (
            <div
              className="dg-result-card"
              style={{ marginBottom: 12, border: '1px solid rgba(250,204,21,0.45)', cursor: 'pointer' }}
              onClick={() => setPlacementEarned(null)}
            >
              <div className="dg-result-title" style={{ color: '#fde047' }}>🪙 Coins Earned!</div>
              <div style={{ fontSize: '0.9rem', marginTop: 6 }}>
                You earned <strong style={{ color: '#fde047' }}>+{placementEarned.coins} coins</strong> from
                your Weekly Golf placement{placementEarned.wins + placementEarned.seconds + placementEarned.thirds > 1 ? 's' : ''}:
                {placementEarned.wins > 0 && ` ${placementEarned.wins}× 🥇 Win`}
                {placementEarned.seconds > 0 && ` ${placementEarned.seconds}× 🥈 2nd`}
                {placementEarned.thirds > 0 && ` ${placementEarned.thirds}× 🥉 3rd`}
              </div>
              <div style={{ fontSize: '0.68rem', color: 'rgba(255,255,255,0.4)', marginTop: 6 }}>tap to dismiss</div>
            </div>
          )}
          {/* Actions first — no scrolling past 18 holes just to hit Play */}
          <button className="dg-btn primary" style={{ marginBottom: 10 }} onClick={() => startRound(true)}>
            {hasSave ? 'Resume Round' : myBest ? 'Play Again' : 'Play This Week\'s Course'}
          </button>
          {hasSave && (
            <button className="dg-btn" style={{ marginBottom: 10 }} onClick={() => startRound(false)}>
              Start Fresh Round
            </button>
          )}
          <button className="dg-btn" style={{ marginBottom: 16 }} onClick={() => openLeaderboard('menu')}>
            View Weekly Leaderboard
          </button>
          <div className="dg-result-card" style={{ marginBottom: 16 }}>
            <div className="dg-result-title">This Week&apos;s Course</div>
            <div style={{ fontSize: '1.1rem', fontWeight: 700, margin: '4px 0 6px', color: '#4ade80' }}>
              {weekHoles.length} Holes · Par {totalPar}
            </div>
            <div style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.5)', marginBottom: 12 }}>
              Unlimited attempts all week — only your best round counts.
              Weekly podium pays 🥇 {WEEKLY_PLACEMENT_COINS[1].toLocaleString()} ·{' '}🥈 {WEEKLY_PLACEMENT_COINS[2].toLocaleString()} ·{' '}🥉 {WEEKLY_PLACEMENT_COINS[3].toLocaleString()} coins.
              {myBest && <> Your best: <strong style={{ color: '#4ade80' }}>{myBest.totalStrokes}</strong> ({myBest.scoreToPar === 0 ? 'E' : myBest.scoreToPar > 0 ? `+${myBest.scoreToPar}` : myBest.scoreToPar})</>}
            </div>
            {weekHoles.map((h, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 0', borderBottom: i < weekHoles.length - 1 ? '1px solid rgba(255,255,255,0.06)' : 'none' }}>
                <span style={{ fontSize: '0.72rem', color: 'rgba(255,255,255,0.38)', width: 24 }}>H{i+1}</span>
                <span style={{ flex: 1, fontSize: '0.92rem', fontWeight: 600, textAlign: 'left' }}>{h.name}</span>
                <span style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.45)' }}>Par {h.par} · {holeYards(h)} yd</span>
              </div>
            ))}
          </div>
          {admin && <>
            <button className="dg-btn" style={{ marginBottom: 6, background: 'rgba(239,68,68,0.18)', color: '#f87171', border: '1px solid rgba(239,68,68,0.3)' }} onClick={() => setAdminConfirm('course')}>
              Admin: Change Course
            </button>
            <button className="dg-btn" style={{ background: 'rgba(239,68,68,0.18)', color: '#f87171', border: '1px solid rgba(239,68,68,0.3)' }} onClick={() => setAdminConfirm('reset')}>
              Admin: Reset Scores
            </button>
          </>}
        </div>
        {adminConfirmModal}
      </div>
    );
  }

  if (bootState === 'leaderboard') {
    const isThisWeek = lbWeek === weekStr;
    // Forward is disabled AT the current week rather than clamped after the
    // fact, so nobody can page into a week that has not happened and read an
    // empty board as "nobody played".
    const navBtn = (dir, disabled) => (
      <button
        onClick={() => setLbWeek(shiftWeek(lbWeek, dir))}
        disabled={disabled}
        aria-label={dir < 0 ? 'Previous week' : 'Next week'}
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
          <button className="dg-back-btn" onClick={() => setBootState(lbFrom)}>&#8592;</button>
          <h2>Weekly Golf</h2>
          <span className="dg-date">wk {weekStr}</span>
        </div>
        <div className="dg-scroll">
          <div className="golf-section-label" style={{ marginBottom: 8 }}>Weekly Leaderboard</div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, marginBottom: 10 }}>
            {navBtn(-1, false)}
            <span style={{ fontSize: '0.9rem', fontWeight: 700, minWidth: 130, textAlign: 'center' }}>
              {isThisWeek ? 'This week' : `wk ${lbWeek}`}
            </span>
            {navBtn(1, isThisWeek)}
          </div>
          <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.45)', textAlign: 'center', marginBottom: 10 }}>
            Best round per player · resets Monday midnight CT
          </div>
          <Leaderboard entries={leaderboard} myUid={user?.uid} loaded={lbLoaded}
            todayHoles={lbWeekHoles ?? weekHoles} />
        </div>
      </div>
    );
  }

  if (showGameOver) {
    const total  = holeStrokes.reduce((a, b) => a + b, 0);
    const par    = weekHoles.reduce((a, h) => a + h.par, 0);
    const rel    = total - par;
    const relStr = rel === 0 ? 'Even' : rel > 0 ? `+${rel}` : `${rel}`;
    /**
     * ATTEMPTS LEFT IS ONLY KNOWN ONCE THE CARD IS POSTED — the count comes
     * back from the write. Offering "Play Again · 2 attempts left" while that
     * write is still in the air would be quoting the number from before this
     * round. If the write FAILED the round never counted, so playing again is
     * still allowed; it just cannot be given a count.
     */
    const tourLeft = tour ? Math.max(0, attemptsFor(tour.round) - (attemptsUsed ?? 0)) : 0;
    const canReplay = tour ? (submitted ? tourLeft > 0 : submitError) : true;
    return (
      <div className="dg-screen">
        <div className="dg-header">
          <button className="dg-back-btn" onClick={() => (tour ? leaveTour() : navigate('/home'))}>&#8592;</button>
          <h2>{tour ? roundName : 'Weekly Golf'}</h2>
          <span className="dg-date">{tour ? `${weekHoles.length} holes` : `wk ${weekStr}`}</span>
        </div>
        <div className="dg-scroll">
          <div className="dg-result-card">
            <div className="dg-result-title">Round Complete</div>
            <div className={`dg-big-score ${rel < 0 ? 'under' : rel === 0 ? 'even' : 'over'}`}>{relStr}</div>
            <div className="dg-big-rel">{total} strokes · par {par}</div>
            <div className="dg-celebration-word">{roundWord(rel)}</div>
            <div className="dg-hole-scores">
              {holeStrokes.map((s, i) => {
                const holePar = weekHoles[i]?.par ?? 3;
                const cc = chipClass(s, holePar);
                return (
                  <div key={i} className={`dg-hole-chip ${cc}`}>
                    <span className="dg-hole-num">H{i + 1}</span>
                    <span className={`dg-hole-val ${cc}`}>{s}</span>
                    <span className="dg-hole-par">p{holePar}</span>
                  </div>
                );
              })}
            </div>
            {!submitted && !submitError && beatBest && <p className="dg-saving">Saving your new best…</p>}
            {submitError && <p className="dg-save-error">Failed to save. Check connection.</p>}
            {submitted && beatBest  && (
              <p className="dg-saved">🏆 {tour ? 'Your best card in this round!' : 'New personal best this week!'}</p>
            )}
            {submitted && !beatBest && (
              <p className="dg-comeback">
                {tour
                  ? `Didn't beat your ${myBest?.totalStrokes} — that one still stands.`
                  : `Didn't beat your best of ${myBest?.totalStrokes} — try again!`}
              </p>
            )}
            <p className="dg-comeback">
              {tour
                ? (tourLeft > 0 ? 'Only your best card in this round counts.'
                  : 'That is both attempts — this card is the one that counts.')
                : 'New 18-hole course Monday at midnight CT'}
            </p>
            {canReplay && (
              <button className="dg-btn primary" style={{ marginTop: 10 }} onClick={() => startRound(false)}>
                {tour && submitted
                  ? `Play Again · ${tourLeft} ${tourLeft === 1 ? 'attempt' : 'attempts'} left`
                  : 'Play Again'}
              </button>
            )}
            <button className="dg-btn dg-share-btn" style={{ marginTop: 8 }} onClick={() => handleShare(holeStrokes, weekHoles)}>
              Share Score
            </button>
            {/* Reachable from here rather than only by going Home and back in.
                The tournament's boards are all on the hub, and the round's own
                board is already directly below this card. */}
            {!tour && (
              <button className="dg-btn" style={{ marginTop: 8 }} onClick={() => openLeaderboard('done')}>
                View Leaderboard
              </button>
            )}
            <button className="dg-btn" style={{ marginTop: 8 }}
              onClick={() => (tour ? leaveTour() : navigate('/home'))}>
              {tour ? 'Back to Tournament' : 'Home'}
            </button>
          </div>
          {shareToast && <div className="dg-share-toast">Copied to clipboard!</div>}
          <div className="golf-section-label" style={{ marginBottom: 8 }}>
            {tour ? `${roundName} Board` : 'Weekly Leaderboard'}
          </div>
          <Leaderboard entries={leaderboard} myUid={user?.uid} loaded={lbLoaded} todayHoles={weekHoles} />
        </div>
      </div>
    );
  }

  // ── PLAYING ────────────────────────────────────────────────────────────────
  const hole     = weekHoles[uiHoleIdx];
  const inMotion = uiPhase === 'flying' || uiPhase === 'rolling' || uiPhase === 'aiming';

  return (
    <div className="dg-screen">
      <div className="dg-header">
        <button className="dg-back-btn" onClick={() => setShowQuit(true)}>&#8592;</button>
        <div className="dg-header-title">
          <span className="dg-header-game">{tour ? roundName : 'Weekly Golf'}</span>
          <span className="dg-header-holename">{hole?.name || ''}</span>
        </div>
        <div className="dg-header-right">
          <span className="dg-hole-label">Hole {uiHoleIdx + 1}/{weekHoles.length}</span>
          <span className="dg-par-label">Par {hole?.par} · {hole ? holeYards(hole) : 0} yd</span>
        </div>
        <span style={{ marginLeft: 8 }}>
          <RulesButton title="How to Play Golf"><DailyGolfRules /></RulesButton>
        </span>
      </div>

      {(() => {
        const completedPar     = weekHoles.slice(0, uiHoleIdx).reduce((a, h) => a + h.par, 0);
        const completedStrokes = holeStrokes.reduce((a, b) => a + b, 0);
        const diff = completedStrokes - completedPar;
        const relStr = diff === 0 ? 'E' : diff > 0 ? `+${diff}` : `${diff}`;
        const relCls = diff < 0 ? 'under' : diff === 0 ? 'even' : 'over';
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
          hole={weekHoles[uiHoleIdx]}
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
        const label = diff <= -4 ? 'Condor' : diff === -3 ? 'Albatross' : diff === -2 ? 'Eagle'
                    : diff === -1 ? 'Birdie' : diff === 0 ? 'Par'
                    : diff === 1 ? 'Bogey' : diff === 2 ? 'Double Bogey' : `+${diff}`;
        const cls   = diff < 0 ? 'under' : diff === 0 ? 'even' : 'over';
        return (
          <div className="dg-modal-overlay">
            <div className="dg-modal">
              <div className="dg-modal-hole-tag">Hole {uiHoleIdx + 1} · Par {hole.par}</div>
              <h3 className="dg-modal-hole-name">{hole.name}</h3>
              <div className={`dg-strokes-big ${cls}`}>{uiStrokes}</div>
              <div className={`dg-score-label ${cls}${holeCoins > 0 ? ' coin-win' : ''}`}>
                {holeCoins > 0 ? `${label}! You won ${holeCoins} Coins 🪙` : label}
              </div>
              <button className="dg-btn primary" style={{ marginTop: 20 }} onClick={handleHoleNext}>
                {uiHoleIdx + 1 >= weekHoles.length ? 'See Results' : `Next: Hole ${uiHoleIdx + 2} →`}
              </button>
            </div>
          </div>
        );
      })()}

      {showQuit && (
        <ConfirmModal
          title="Leave Game?"
          message={tour
            ? 'Your card is saved — coming back into this round picks it up on the hole you left it. A tournament round has to be finished, not restarted, so there is nothing to lose by stepping away.'
            : "Your progress is saved. Resume from the menu when you're ready."}
          /**
           * NO RESTART IN A TOURNAMENT. There was one here for an afternoon,
           * and it handed out unlimited golf: the attempt is only spent when a
           * card is POSTED, so a player could reach hole 17, see a bad score,
           * start over, and go again until a card was worth keeping. Two
           * attempts became two posted cards off as many goes as you liked,
           * and the rules page's "there is no free re-roll" was a lie.
           *
           * Leaving saves the card, and coming back resumes it — so the only
           * ways out of a round you dislike are to finish it (which spends the
           * attempt, and cannot hurt you, since only your best card counts) or
           * to walk away and keep the card you already had.
           */
          actions={tour ? [
            { label: 'Leave',        className: 'golf-modal-btn', onClick: () => { setShowQuit(false); leaveTour(); } },
            { label: 'Keep Playing', className: 'golf-btn',       onClick: () => setShowQuit(false) },
          ] : [
            { label: 'Leave',        className: 'golf-modal-btn', onClick: () => { setShowQuit(false); setBootState('menu'); } },
            { label: 'Keep Playing', className: 'golf-btn',       onClick: () => setShowQuit(false) },
          ]}
        />
      )}
    </div>
  );
}
