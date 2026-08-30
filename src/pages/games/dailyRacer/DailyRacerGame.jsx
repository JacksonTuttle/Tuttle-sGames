/**
 * DailyRacerGame — the daily time-trial shell.
 *
 * Flow: menu → (Play) → countdown (five red lights, random hold, lights out)
 * → racing (joystick throttle/steer) → finish → submit official time →
 * leaderboard. One official run per day; practice unlocked after. Admins can
 * swap the day's track for everyone (Firestore override), reset times, and
 * practice any track.
 */
import { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../../../firebase';
import { isAdmin } from '../../../utils/social/admin';
import { useMyPhotoURL } from '../../../hooks/useMyPhotoURL';
import ConfirmModal from '../../../components/ConfirmModal';
import RulesButton from '../../../components/RulesButton';
import DailyRacerTutorial from './DailyRacerTutorial';
import { setActiveGame, clearActiveGame } from '../../../utils/social/friends';
import { standingLine } from '../../../utils/standings';
import { fetchEquipped, fetchRetryState, spendRetryToken } from '../../../utils/economy/shop';
import { playRaceBeep, playRaceGo, playBJWinSound, playGolfWallSound, playRaceCrashSound } from '../../../utils/sound';
import {
  todayDateStr, getDailyTrack,
  fetchTodayTime, submitDailyRacerTime, submitDailyRacerDNF, resetAllDailyRacerTimes,
  listenRacerLeaderboard, listenRacerBestTimes, updateRacerBestIfImproved,
  settleDailyRacerPlacements, fetchTrackOverride, setTrackOverride,
  fetchRacerGhost, updateRacerGhostIfFaster, resetRacerGhost,
} from '../../../utils/daily/dailyRacer';
import { shiftDate } from '../dailyGolf/utils/scoring';
import { TRACKS } from './utils/tracks';
import { createRaceState, formatRaceTime, MAX_SPEED, sectorDurations } from './utils/physics';
import { reportRacerRun } from '../../../utils/daily/challengeHooks';
import DailyRacerScene from './DailyRacerScene';
import LoadingDots from '../../../components/LoadingDots';
import RacerLeaderboard, { CommentBox } from './components/RacerLeaderboard';
import DailyRacerRules from './DailyRacerRules';
import '../dailyGolf/css/DailyGolf.css';
import './css/DailyRacer.css';

const LIGHT_INTERVAL_MS = 700;

// Practice-attempt count and personal-best sectors are per-calendar-day and
// must survive leaving/re-entering the game (navigating back to the games
// home screen and back in) — component state alone resets on remount, which
// let players dodge the 3-practice cap just by backing out and back in.
function loadDailyRacerLocal(dateStr) {
  try {
    const raw = localStorage.getItem(`dailyRacer_${dateStr}`);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
function saveDailyRacerLocal(dateStr, data) {
  try { localStorage.setItem(`dailyRacer_${dateStr}`, JSON.stringify(data)); } catch { /* best-effort — private browsing, quota, etc. */ }
}

export default function DailyRacerGame() {
  const navigate = useNavigate();
  const [carSkin, setCarSkin] = useState(undefined);
  useEffect(() => { fetchEquipped(auth.currentUser?.uid).then(eq => setCarSkin(eq.carSkin || undefined)); }, []);
  const [retryState, setRetryState] = useState({ inventory: [], lastRacerRetryDate: null });
  const [retryBusy, setRetryBusy] = useState(false);
  const [showRetryConfirm, setShowRetryConfirm] = useState(false);
  useEffect(() => { fetchRetryState(auth.currentUser?.uid).then(setRetryState); }, []);
  const user = auth.currentUser;
  const [myPhotoURL] = useMyPhotoURL(user?.uid);
  const admin = isAdmin(user);

  const [bootState, setBootState] = useState('loading'); // loading | menu | leaderboard | racing
  const [track, setTrack] = useState(null);
  const [todayTime, setTodayTime] = useState(null);
  const [leaderboard, setLeaderboard] = useState([]);
  const [lbLoaded, setLbLoaded] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const [pickerMode, setPickerMode] = useState('practice'); // 'practice' | 'setDaily' — what selecting a track does
  const [trackSort, setTrackSort] = useState('name'); // 'name' | 'length' | 'difficulty' — admin track picker
  const [adminConfirm, setAdminConfirm] = useState(null); // { type: 'reset' } | { type: 'track', track }
  const [leaveConfirm, setLeaveConfirm] = useState(false);
  const [lbDate, setLbDate] = useState(todayDateStr());
  const [lbBoard, setLbBoard] = useState('official'); // 'official' | 'best'
  const [bestEntries, setBestEntries] = useState([]);
  const [bestLoaded, setBestLoaded] = useState(false);
  const [bestError, setBestError] = useState(false);
  const [practiceCount, setPracticeCount] = useState(() => loadDailyRacerLocal(todayDateStr())?.practiceCount ?? 0);
  const [lastSectors, setLastSectors] = useState(null);
  const [lastSectorColors, setLastSectorColors] = useState(null);
  // Personal-best sectors: the fastest split you've ever posted for each
  // sector today, whether it came from your official run or any practice
  // attempt — just "your best," no official/practice split. Always starts
  // null and is derived fresh from Firestore (todayTime/bestEntries, both
  // queried by today's date — see the merge effects below) rather than
  // localStorage, so it can never show a stale day's numbers.
  const [personalBestSectors, setPersonalBestSectors] = useState([null, null, null]);
  const personalBestSectorsRef = useRef(personalBestSectors);
  const deltaRefRef = useRef(null); // { cum: [s1, s1+s2, s1+s2+s3] } from your own best-today, practice runs only
  const [deltaMs, setDeltaMs] = useState(null);
  const [ghost, setGhost] = useState(null); // today's fastest real lap — { uid, name, timeMs, samples } | null
  const [ghostTrajectory, setGhostTrajectory] = useState(null); // samples shown during practice only

  // Race-run state
  const rsRef = useRef(null);
  const lightsRef = useRef({ lit: 0, out: false });
  const [runPhase, setRunPhase] = useState('prestart'); // prestart|countdown|racing|finished
  const [hudTime, setHudTime] = useState(0);
  const [hudSpeed, setHudSpeed] = useState(0);
  const [hudCp, setHudCp] = useState(0);
  const [hudHits, setHudHits] = useState(0); // wall hits this run — 5 free, the 6th breaks the car
  const [placementEarned, setPlacementEarned] = useState(null); // { wins, seconds, thirds, coins } just credited at boot
  const [finalMs, setFinalMs] = useState(null);
  const [jumpMsg, setJumpMsg] = useState(false);
  const [finishAheadMsg, setFinishAheadMsg] = useState(false);
  const [lbError, setLbError] = useState(false);
  const [shareToast, setShareToast] = useState(false);
  const joyValidRef = useRef(false);
  const [submitState, setSubmitState] = useState('idle'); // idle|saving|saved|error
  const isPracticeRef = useRef(false);
  const raceTrackRef = useRef(null);
  const countdownTimersRef = useRef([]);
  const wrapRef = useRef(null);

  const dateStr = useRef(todayDateStr());
  const trackVersionRef = useRef(0);

  // Friends see "Playing Daily Racer" while actually racing
  useEffect(() => {
    const uid = user?.uid;
    if (!uid) return;
    if (bootState === 'racing') setActiveGame(uid, { game: 'dailyRacer', status: 'playing' });
    else clearActiveGame(uid);
    return () => { clearActiveGame(uid); };
  }, [bootState]);

  // Folds a set of sector splits into the running personal best (lowest per
  // sector wins). Used for live run results AND to backfill from Firestore
  // (today's official time / best-times entry) in case localStorage is empty
  // — e.g. a different device, or a browser profile switch mid-day.
  const mergeBestSectors = useCallback((sectorMs) => {
    if (!Array.isArray(sectorMs) || sectorMs.length !== 3) return;
    const merged = personalBestSectorsRef.current.map((b, i) => (
      b == null || (typeof sectorMs[i] === 'number' && sectorMs[i] < b) ? sectorMs[i] : b
    ));
    personalBestSectorsRef.current = merged;
    setPersonalBestSectors(merged);
  }, []);

  // ── BOOT ───────────────────────────────────────────────────────────────────
  useEffect(() => {
    // Count finished days toward Win/2nd/3rd and credit placement coins —
    // and TELL the player when something was just credited.
    if (user?.uid) {
      settleDailyRacerPlacements(user.uid).then((earned) => {
        if (earned?.coins > 0) setPlacementEarned(earned);
      });
    }
    (async () => {
      let t = null;
      const override = await fetchTrackOverride(dateStr.current);
      if (override?.trackName) {
        t = TRACKS.find(x => x.name === override.trackName) || null;
        if (t) trackVersionRef.current = override.version ?? 1;
      }
      if (!t) t = getDailyTrack(dateStr.current, TRACKS);
      setTrack(t);
      const time = await fetchTodayTime(user?.uid);
      if (time) {
        setTodayTime(time);
        if (time.sectorMs) mergeBestSectors(time.sectorMs);
      }
      const g = await fetchRacerGhost(dateStr.current);
      if (g) setGhost(g);
      setBootState('menu');
    })();
  }, []);

  // Persist the practice-attempt count so navigating away and back (or a
  // refresh) doesn't reset today's progress. Sectors are NOT persisted here —
  // they're derived fresh from Firestore every mount (see the merge effects
  // above/below), so a stale localStorage entry can never show the wrong day.
  useEffect(() => {
    saveDailyRacerLocal(dateStr.current, { practiceCount });
  }, [practiceCount]);

  // If the tab is left open across midnight, dateStr.current (fixed at mount)
  // silently goes stale — the track, times, and leaderboard would all keep
  // showing YESTERDAY's data since nothing re-fetches on its own. Reload once
  // the real calendar date moves past it, so everything picks up the new
  // day's track from a clean mount. Deferred while actually racing so it
  // can't interrupt a run.
  useEffect(() => {
    const checkRollover = () => {
      if (todayDateStr() !== dateStr.current && bootState !== 'racing') {
        window.location.reload();
      }
    };
    const id = setInterval(checkRollover, 60_000);
    document.addEventListener('visibilitychange', checkRollover);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', checkRollover);
    };
  }, [bootState]);

  // Backfill from the "best incl. practice" board once it loads, in case this
  // session started without localStorage data for today.
  useEffect(() => {
    const mine = bestEntries.find(e => e.uid === user?.uid);
    const sectors = mine?.bestSectorMs ?? mine?.sectorMs;
    if (sectors) mergeBestSectors(sectors);
  }, [bestEntries, user, mergeBestSectors]);

  // Kept live from mount (not just on the leaderboard screen) so sector-best
  // comparisons are available the moment any run — practice or official —
  // finishes. The leaderboard screen can browse past days; other views
  // always show today's.
  useEffect(() => {
    const viewDate = bootState === 'leaderboard' ? lbDate : dateStr.current;
    setLbLoaded(false);
    return listenRacerLeaderboard(viewDate, (entries, err) => {
      setLeaderboard(entries);
      setLbLoaded(true);
      setLbError(!!err);
    });
  }, [bootState, lbDate]);

  useEffect(() => {
    const viewDate = bootState === 'leaderboard' ? lbDate : dateStr.current;
    setBestLoaded(false);
    return listenRacerBestTimes(viewDate, (entries, err) => {
      setBestEntries(entries);
      setBestLoaded(true);
      setBestError(!!err);
    });
  }, [bootState, lbDate]);

  // ── START A RUN ─────────────────────────────────────────────────────────────
  const clearCountdownTimers = () => {
    countdownTimersRef.current.forEach(clearTimeout);
    countdownTimersRef.current = [];
  };

  const startRun = useCallback((runTrack, practice) => {
    clearCountdownTimers();
    isPracticeRef.current = practice;
    raceTrackRef.current = runTrack;
    rsRef.current = createRaceState(runTrack);
    lightsRef.current = { lit: 0, out: false };
    setRunPhase('prestart');
    setHudTime(0); setHudSpeed(0); setHudCp(0); setHudHits(0);
    setFinalMs(null);
    setLastSectors(null);
    setLastSectorColors(null);
    setSubmitState('idle');
    setDeltaMs(null);
    // Delta (practice only): compare against the SAME reference the ghost car
    // races — today's fastest real lap — reconstructed from stored sector
    // durations into cumulative checkpoints. Negative = ahead of the ghost
    // (faster), positive = behind it — matches what you see on screen instead
    // of a separate, invisible "your own best" number that could disagree
    // with whether you're actually catching the ghost car or not.
    const ghostForThisTrack = ghost?.trackName === runTrack?.name ? ghost : null;
    if (practice && ghostForThisTrack?.sectorMs) {
      const s = ghostForThisTrack.sectorMs;
      deltaRefRef.current = (Array.isArray(s) && s.length === 3)
        ? { cum: [s[0], s[0] + s[1], s[0] + s[1] + s[2]] }
        : null;
    } else {
      deltaRefRef.current = null;
    }
    // Ghost car (practice only): today's fastest real recorded lap, if any
    // and it's for the track being raced right now.
    setGhostTrajectory(practice ? ghostForThisTrack?.samples ?? null : null);
    setBootState('racing');

    // F1 sequence: five lights at a steady beat…
    rsRef.current.phase = 'countdown';
    setRunPhase('countdown');
    for (let i = 1; i <= 5; i++) {
      countdownTimersRef.current.push(setTimeout(() => {
        lightsRef.current = { lit: i, out: false };
        playRaceBeep();
      }, 600 + i * LIGHT_INTERVAL_MS));
    }
    // …then a RANDOM hold before they all go out — anywhere from half a
    // second to five, so the jump can't be timed/predicted.
    const holdMs = 500 + Math.random() * 4500;
    countdownTimersRef.current.push(setTimeout(() => {
      lightsRef.current = { lit: 5, out: true };
      // Anyone holding early gets NOTHING — inputs are wiped and a fresh
      // press is required (joyValidRef only arms on a post-lights pointerdown)
      rsRef.current.throttle = 0;
      rsRef.current.steer = 0;
      if (joyOriginRef.current) {
        setJumpMsg(true);
        setTimeout(() => setJumpMsg(false), 2400);
      }
      rsRef.current.startedAt = performance.now();
      rsRef.current.phase = 'racing';
      setRunPhase('racing');
      playRaceGo();
    }, 600 + 5 * LIGHT_INTERVAL_MS + holdMs));
  }, [ghost]);

  const retryAvailable = retryState.inventory.includes('retry_daily_racer')
    && retryState.lastRacerRetryDate !== dateStr.current;

  const handleUseRetry = async () => {
    if (!user?.uid || retryBusy) return;
    setRetryBusy(true);
    try {
      await spendRetryToken(user.uid, 'retry_daily_racer', dateStr.current);
      setRetryState(s => ({
        ...s,
        inventory: s.inventory.filter(id => id !== 'retry_daily_racer'),
        lastRacerRetryDate: dateStr.current,
      }));
      setShowRetryConfirm(false);
      startRun(track, false);
    } catch (e) {
      console.error('Retry token use failed:', e);
      setShowRetryConfirm(false);
    }
    setRetryBusy(false);
  };

  useEffect(() => () => clearCountdownTimers(), []);

  const handleShare = useCallback((timeMs, trackName, isPractice) => {
    // Only an official run has a place to claim — a practice lap never
    // reaches the leaderboard, so it must not advertise a position.
    // DNFs are on the board but unranked, so they're excluded here too.
    const place = isPractice ? null : standingLine(leaderboard, user?.uid, {
      valueOf: e => e.timeMs, better: 'low', eligible: e => !e.dnf,
    });
    const text = isPractice
      ? `🛠️ Daily Racer — PRACTICE (not official)\n⏱️ ${formatRaceTime(timeMs)} on ${trackName}\ntuttlesgames.com`
      : `🏎️💨 Daily Racer ${dateStr.current}\n🏁 ${formatRaceTime(timeMs)} on ${trackName}`
        + (place ? `\n${place}` : '')
        + `\ntuttlesgames.com`;
    const title = isPractice ? '🛠️ Daily Racer (Practice)' : '🏎️ Daily Racer';
    if (navigator.share) {
      navigator.share({ title, text }).catch(() => {});
    } else {
      navigator.clipboard?.writeText(text).then(() => {
        setShareToast(true);
        setTimeout(() => setShareToast(false), 2200);
      });
    }
  }, [leaderboard, user]);

  // Backing out mid-run: official runs need a confirm (it forfeits the day),
  // practice runs and already-finished runs can just leave.
  const handleBackFromRace = useCallback(() => {
    if (!isPracticeRef.current && runPhase !== 'finished') {
      setLeaveConfirm(true);
      return;
    }
    clearCountdownTimers();
    setBootState('menu');
  }, [runPhase]);

  const confirmLeaveDNF = useCallback(() => {
    setLeaveConfirm(false);
    clearCountdownTimers();
    const trackName = raceTrackRef.current?.name;
    setTodayTime({ date: dateStr.current, dnf: true, trackName });
    setBootState('menu');
    if (user) {
      submitDailyRacerDNF({
        uid: user.uid,
        name: user.displayName || 'Player',
        photoURL: myPhotoURL || user.photoURL || null,
        trackName,
      }).catch(() => {});
    }
  }, [user, myPhotoURL]);

  // HUD ticker while racing
  useEffect(() => {
    if (runPhase !== 'racing') return;
    const id = setInterval(() => {
      const rs = rsRef.current;
      if (!rs || rs.phase !== 'racing') return;
      const elapsed = performance.now() - rs.startedAt;
      setHudTime(elapsed);
      setHudSpeed(Math.round(Math.abs(rs.car.speed) * 2.4)); // display "km/h"

      // Delta (practice only): interpolate the reference lap's cumulative
      // sector time at the car's current position along the track.
      const ref = deltaRefRef.current;
      if (isPracticeRef.current && ref) {
        const track = rs.track;
        const cps = track.checkpoints;
        let legStartIdx, legEndIdx, legStartTime, legEndTime;
        if (rs.cpNext === 0) {
          legStartIdx = 0; legEndIdx = cps[0]; legStartTime = 0; legEndTime = ref.cum[0];
        } else if (rs.cpNext === 1) {
          legStartIdx = cps[0]; legEndIdx = cps[1]; legStartTime = ref.cum[0]; legEndTime = ref.cum[1];
        } else {
          legStartIdx = cps[1]; legEndIdx = track.finishIdx; legStartTime = ref.cum[1]; legEndTime = ref.cum[2];
        }
        const span = legEndIdx - legStartIdx;
        const frac = span > 0 ? Math.max(0, Math.min(1, (rs.nearestIdx - legStartIdx) / span)) : 0;
        const refTime = legStartTime + frac * (legEndTime - legStartTime);
        setDeltaMs(Math.round(elapsed - refTime));
      } else {
        setDeltaMs(null);
      }
    }, 50);
    return () => clearInterval(id);
  }, [runPhase]);

  // ── SCENE EVENTS ────────────────────────────────────────────────────────────
  const handlePhaseEvent = useCallback((ev) => {
    if (ev.type === 'wall') {
      playGolfWallSound();
      setHudHits((h) => h + 1);
      return;
    }
    if (ev.type === 'checkpoint') {
      setHudCp(ev.n);
      playRaceBeep();
      if (ev.n >= 2) {
        setFinishAheadMsg(true);
        setTimeout(() => setFinishAheadMsg(false), 2200);
      }
      return;
    }
    if (ev.type === 'phase' && ev.phase === 'finished') {
      setRunPhase('finished');
      setFinalMs(ev.timeMs);
      playBJWinSound();

      // Sector splits, F1-style: purple beats the whole field's best for that
      // sector, green beats your own earlier best today, otherwise yellow.
      const cumulative = rsRef.current?.sectorTimes || [];
      const sectorMs = cumulative.length === 3 ? sectorDurations(cumulative) : null;
      let sectorColors = null;
      if (sectorMs) {
        const fieldBest = [0, 1, 2].map(i => {
          const vals = [...leaderboard, ...bestEntries].map(e => (e.bestSectorMs ?? e.sectorMs)?.[i]).filter(v => typeof v === 'number');
          return vals.length ? Math.min(...vals) : null;
        });
        sectorColors = sectorMs.map((ms, i) => {
          const isPurple = fieldBest[i] != null && ms <= fieldBest[i];
          const priorBest = personalBestSectorsRef.current[i];
          const isGreen = !isPurple && (priorBest == null || ms <= priorBest);
          return isPurple ? 'purple' : isGreen ? 'green' : 'yellow';
        });
        mergeBestSectors(sectorMs);
      }
      setLastSectors(sectorMs);
      setLastSectorColors(sectorColors);

      if (isPracticeRef.current) setPracticeCount(c => c + 1);

      if (user) {
        // Challenges, from the same sector colours the results screen shows —
        // so a purple credited is always a purple the player was shown. This
        // sits outside the official-run branch below on purpose: practice
        // counts, or a challenge would be unattemptable once the day's one
        // official run is gone.
        reportRacerRun(user.uid, sectorColors || []);

        updateRacerBestIfImproved({
          uid: user.uid,
          name: user.displayName || 'Player',
          photoURL: myPhotoURL || user.photoURL || null,
          timeMs: ev.timeMs,
          trackName: raceTrackRef.current?.name,
          sectorMs,
        });
        updateRacerGhostIfFaster({
          uid: user.uid,
          name: user.displayName || 'Player',
          timeMs: ev.timeMs,
          trackName: raceTrackRef.current?.name,
          sectorMs,
          trajectory: rsRef.current?.trajectory,
        }).then(() => fetchRacerGhost(dateStr.current).then(g => { if (g) setGhost(g); }));
      }

      if (!isPracticeRef.current && user) {
        setSubmitState('saving');
        submitDailyRacerTime({
          uid: user.uid,
          name: user.displayName || 'Player',
          photoURL: myPhotoURL || user.photoURL || null,
          timeMs: ev.timeMs,
          trackName: raceTrackRef.current?.name,
          sectorMs,
        }).then(() => {
          setSubmitState('saved');
          setTodayTime({ timeMs: ev.timeMs, date: dateStr.current, sectorMs });
        }).catch(() => setSubmitState('error'));
      }
    }

    if (ev.type === 'phase' && ev.phase === 'crashed') {
      setRunPhase('crashed');
      playRaceCrashSound();
      if (isPracticeRef.current) {
        setPracticeCount(c => c + 1);
      } else if (user) {
        setSubmitState('saving');
        submitDailyRacerDNF({
          uid: user.uid,
          name: user.displayName || 'Player',
          photoURL: myPhotoURL || user.photoURL || null,
          trackName: raceTrackRef.current?.name,
        }).then(() => {
          setSubmitState('saved');
          setTodayTime({ date: dateStr.current, dnf: true, trackName: raceTrackRef.current?.name });
        }).catch(() => setSubmitState('error'));
      }
    }
  }, [user, myPhotoURL, leaderboard, bestEntries, mergeBestSectors]);

  // ── JOYSTICK (drag anywhere: up = gas, down = brake/reverse, x = steer) ────
  const joyBaseRef = useRef(null);
  const joyKnobRef = useRef(null);
  const joyOriginRef = useRef(null);
  const JOY_R = 58;

  useEffect(() => {
    if (bootState !== 'racing') return;
    const el = wrapRef.current;
    if (!el) return;

    const apply = (dx, dy) => {
      const len = Math.hypot(dx, dy);
      const k = len > JOY_R ? JOY_R / len : 1;
      const cx = dx * k, cy = dy * k;
      if (joyKnobRef.current) joyKnobRef.current.style.transform = `translate(${cx}px, ${cy}px)`;
      if (rsRef.current && joyValidRef.current) {
        rsRef.current.steer = Math.max(-1, Math.min(1, cx / JOY_R));
        rsRef.current.throttle = Math.max(-1, Math.min(1, -cy / JOY_R));
      }
    };
    const down = (e) => {
      const x = e.clientX, y = e.clientY;
      joyOriginRef.current = { x, y };
      // Presses made before lights-out never count — release and press again
      joyValidRef.current = rsRef.current?.phase === 'racing' || rsRef.current?.phase === 'finished';
      if (joyBaseRef.current) {
        joyBaseRef.current.style.display = 'flex';
        joyBaseRef.current.style.left = `${x}px`;
        joyBaseRef.current.style.top = `${y}px`;
      }
      apply(0, 0);
    };
    const move = (e) => {
      const o = joyOriginRef.current;
      if (!o) return;
      apply(e.clientX - o.x, e.clientY - o.y);
    };
    const up = () => {
      joyOriginRef.current = null;
      joyValidRef.current = false;
      if (joyBaseRef.current) joyBaseRef.current.style.display = 'none';
      if (rsRef.current) { rsRef.current.steer = 0; rsRef.current.throttle = 0; }
    };

    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);

    // Desktop keys as a bonus
    const keys = { l: false, r: false, u: false, d: false };
    const earlyKeys = new Set();
    const key = (e, on) => {
      if (on && rsRef.current?.phase !== 'racing') { earlyKeys.add(e.code); return; }
      if (on && earlyKeys.has(e.code)) return;     // held through the lights
      if (!on) earlyKeys.delete(e.code);
      if (e.code === 'ArrowUp' || e.code === 'KeyW') keys.u = on;
      if (e.code === 'ArrowDown' || e.code === 'KeyS') keys.d = on;
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.l = on;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.r = on;
      if (rsRef.current) {
        rsRef.current.throttle = (keys.u ? 1 : 0) - (keys.d ? 1 : 0);
        rsRef.current.steer = (keys.r ? 1 : 0) - (keys.l ? 1 : 0);
      }
    };
    const kd = (e) => key(e, true);
    const ku = (e) => key(e, false);
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);

    return () => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
    };
  }, [bootState]);

  // ── ADMIN ──────────────────────────────────────────────────────────────────
  const doAdminResetTimes = useCallback(async () => {
    const ok = await resetAllDailyRacerTimes();
    if (!ok) { alert('Reset failed — check Firestore rules for dailyRacerTimes.'); return; }
    resetRacerGhost(dateStr.current);
    setGhost(null);
    setTodayTime(null);
    setLeaderboard([]);
    setPracticeCount(0);
    personalBestSectorsRef.current = [null, null, null];
    setPersonalBestSectors([null, null, null]);
    setBootState('menu');
  }, []);

  // Admin picks the replacement track explicitly (from the same picker used
  // for practice-any-track) — resets everyone's times and ghost for today.
  const doAdminChangeTrack = useCallback(async (next) => {
    const ok = await resetAllDailyRacerTimes();
    if (!ok) { alert('Reset failed — check Firestore rules for dailyRacerTimes.'); return; }
    trackVersionRef.current += 1;
    try {
      await setTrackOverride(dateStr.current, next.name, trackVersionRef.current);
    } catch {
      alert('Track change failed — add a Firestore rule allowing admin writes to dailyRacerTracks.');
      return;
    }
    resetRacerGhost(dateStr.current); // a ghost recorded on the old layout would be meaningless now
    setGhost(null);
    setTrack(next);
    setTodayTime(null);
    setPracticeCount(0);
    personalBestSectorsRef.current = [null, null, null];
    setPersonalBestSectors([null, null, null]);
    setBootState('menu');
  }, []);

  const adminConfirmModal = adminConfirm ? (
    <ConfirmModal
      title={adminConfirm.type === 'reset' ? 'Reset All Times?' : `Set Today's Track to ${adminConfirm.track?.name}?`}
      message={adminConfirm.type === 'reset'
        ? "This deletes EVERY player's time for today. It can't be undone."
        : `This resets today's times and gives ALL players ${adminConfirm.track?.name} as today's track.`}
      actions={[
        {
          label: adminConfirm.type === 'reset' ? 'Yes, Reset Times' : `Yes, Set ${adminConfirm.track?.name}`,
          className: 'golf-btn danger',
          onClick: () => {
            const pending = adminConfirm;
            setAdminConfirm(null);
            if (pending.type === 'reset') doAdminResetTimes();
            else doAdminChangeTrack(pending.track);
          },
        },
        { label: 'Cancel', className: 'golf-btn', onClick: () => setAdminConfirm(null) },
      ]}
    />
  ) : null;

  // ── SCREENS ─────────────────────────────────────────────────────────────────
  if (bootState === 'loading') return (
    <div className="dg-screen">
      <div className="dg-header">
        <button aria-label="Back" className="dg-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
        <h2>Daily Racer</h2>
      </div>
      <div className="dg-loading"><LoadingDots label="Loading today's track" /></div>
    </div>
  );

  if (showPicker) {
    const DIFFICULTY_ORDER = { Easy: 0, Medium: 1, Hard: 2 };
    const SORTERS = {
      name: (a, b) => a.name.localeCompare(b.name),
      length: (a, b) => a.length - b.length,
      difficulty: (a, b) => DIFFICULTY_ORDER[a.difficulty] - DIFFICULTY_ORDER[b.difficulty] || a.name.localeCompare(b.name),
    };
    const sortBtn = (key, label) => (
      <button
        onClick={() => setTrackSort(key)}
        style={{
          flex: 1, padding: '7px 0', borderRadius: 8, cursor: 'pointer', fontSize: '0.76rem', fontWeight: 700,
          background: trackSort === key ? 'rgba(74,222,128,0.16)' : 'rgba(255,255,255,0.05)',
          border: `1px solid ${trackSort === key ? 'rgba(74,222,128,0.4)' : 'rgba(255,255,255,0.1)'}`,
          color: trackSort === key ? '#4ade80' : 'rgba(255,255,255,0.55)',
        }}
      >
        {label}
      </button>
    );
    return (
      <div className="dg-screen">
        <div className="dg-header">
          <button aria-label="Back" className="dg-back-btn" onClick={() => setShowPicker(false)}>&#8592;</button>
          <h2>{pickerMode === 'setDaily' ? "Set Today's Track" : 'Pick a Track'}</h2>
          <span className="dg-date" style={{ color: '#f87171' }}>Admin</span>
        </div>
        <div className="dg-scroll">
          <p style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.4)', textAlign: 'center', margin: '0 0 12px' }}>
            {pickerMode === 'setDaily'
              ? "The selected track replaces today's track for ALL players and resets today's times."
              : 'Runs as practice — time is not submitted.'}
          </p>
          <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
            {sortBtn('name', 'Name')}
            {sortBtn('length', 'Length')}
            {sortBtn('difficulty', 'Difficulty')}
          </div>
          {[...TRACKS].sort(SORTERS[trackSort]).map(t => (
            <button
              key={t.name}
              onClick={() => {
                setShowPicker(false);
                if (pickerMode === 'setDaily') setAdminConfirm({ type: 'track', track: t });
                else startRun(t, true);
              }}
              style={{
                display: 'flex', alignItems: 'center', gap: 12, width: '100%',
                background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)',
                borderRadius: 10, padding: '10px 14px', marginBottom: 6, cursor: 'pointer',
                textAlign: 'left', color: '#fff',
              }}
            >
              <span style={{ flex: 1, fontSize: '0.92rem', fontWeight: 600 }}>{t.name}</span>
              <span style={{ fontSize: '0.72rem', color: 'rgba(255,255,255,0.4)' }}>{t.length}m</span>
              <span style={{
                fontSize: '0.72rem', fontWeight: 700, padding: '2px 8px', borderRadius: 6,
                background: 'rgba(255,255,255,0.08)',
                color: t.difficulty === 'Easy' ? '#4ade80' : t.difficulty === 'Medium' ? '#facc15' : '#f87171',
              }}>{t.difficulty}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (bootState === 'menu') {
    const adminBtnStyle = { background: 'rgba(239,68,68,0.18)', color: '#f87171', border: '1px solid rgba(239,68,68,0.3)' };
    return (
      <div className="dg-screen">
        <div className="dg-header">
          <button aria-label="Back" className="dg-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
          <h2>Daily Racer</h2>
          <span className="dg-date">{dateStr.current}</span>
          <span style={{ marginLeft: 8 }}>
            <RulesButton title="How to Play Daily Racer" tutorial={DailyRacerTutorial} gameKey="dailyracer"><DailyRacerRules /></RulesButton>
          </span>
        </div>
        <div className="dg-scroll">
          {placementEarned && (
            <div
              className="dg-result-card"
              style={{ marginBottom: 16, border: '1px solid rgba(250,204,21,0.45)', cursor: 'pointer' }}
              onClick={() => setPlacementEarned(null)}
            >
              <div className="dg-result-title" style={{ color: '#fde047' }}>🪙 Coins Earned!</div>
              <div style={{ fontSize: '0.9rem', marginTop: 6 }}>
                You earned <strong style={{ color: '#fde047' }}>+{placementEarned.coins} coins</strong> from
                your Daily Racer placement{placementEarned.wins + placementEarned.seconds + placementEarned.thirds > 1 ? 's' : ''}:
                {placementEarned.wins > 0 && ` ${placementEarned.wins}× 🥇 Win`}
                {placementEarned.seconds > 0 && ` ${placementEarned.seconds}× 🥈 2nd`}
                {placementEarned.thirds > 0 && ` ${placementEarned.thirds}× 🥉 3rd`}
              </div>
              <div style={{ fontSize: '0.68rem', color: 'rgba(255,255,255,0.4)', marginTop: 6 }}>tap to dismiss</div>
            </div>
          )}
          <div className="dg-result-card" style={{ marginBottom: 16 }}>
            <div className="dg-result-title">Today's Track</div>
            <div style={{ fontSize: '1.25rem', fontWeight: 800, margin: '6px 0 2px', color: '#4ade80' }}>
              {track?.name}
            </div>
            <div style={{ fontSize: '0.82rem', color: 'rgba(255,255,255,0.5)', marginBottom: 10 }}>
              {track?.length}m · {track?.difficulty} · 2 checkpoints
            </div>
            {todayTime && (
              <div style={{ fontSize: '0.95rem', color: todayTime.dnf ? '#f87171' : '#fde047', fontWeight: 700 }}>
                {todayTime.dnf ? "Today's result: DNF" : `Your time: ${formatRaceTime(todayTime.timeMs)}`}
              </div>
            )}
            {todayTime && !todayTime.dnf && (
              <button
                className="dg-btn dg-share-btn"
                style={{ marginTop: 10 }}
                onClick={() => handleShare(todayTime.timeMs, track?.name)}
              >
                🏁 Share Time
              </button>
            )}
          </div>
          {personalBestSectors.some(v => v != null) && (
            <div className="dg-result-card" style={{ marginBottom: 16 }}>
              <div className="dg-result-title">Your Best Sectors</div>
              <div style={{ display: 'flex', gap: 20, marginTop: 8 }}>
                {personalBestSectors.map((ms, i) => (
                  <div key={i} style={{ flex: 1, textAlign: 'center' }}>
                    <div style={{ fontSize: '0.65rem', color: 'rgba(255,255,255,0.4)', fontWeight: 700, marginBottom: 4, letterSpacing: '0.04em' }}>
                      SECTOR {i + 1}
                    </div>
                    <div style={{ fontSize: '0.85rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: '#fff' }}>
                      {ms != null ? formatRaceTime(ms) : '—'}
                    </div>
                  </div>
                ))}
              </div>
              {personalBestSectors.every(v => v != null) && (
                <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid rgba(255,255,255,0.08)', fontSize: '0.8rem', color: 'rgba(255,255,255,0.55)' }}>
                  Your Best Possible Lap:{' '}
                  <span style={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: '#4ade80' }}>
                    {formatRaceTime(personalBestSectors[0] + personalBestSectors[1] + personalBestSectors[2])}
                  </span>
                </div>
              )}
            </div>
          )}
          {todayTime ? (
            <>
              <button className="dg-btn primary" style={{ marginBottom: 10 }} onClick={() => startRun(track, true)}>
                Practice Run
              </button>
              {retryAvailable && (
                <button
                  className="dg-btn"
                  style={{ marginBottom: 10, background: 'rgba(192,132,252,0.14)', color: '#c084fc', border: '1px solid rgba(192,132,252,0.4)' }}
                  onClick={() => setShowRetryConfirm(true)}
                >
                  🔁 Use Racer Do-Over
                </button>
              )}
            </>
          ) : (
            <>
              <button className="dg-btn primary" style={{ marginBottom: 10 }} onClick={() => startRun(track, false)}>
                Race Today's Track
              </button>
              <button
                className="dg-btn"
                style={{ marginBottom: 10 }}
                disabled={practiceCount >= 3}
                onClick={() => startRun(track, true)}
              >
                {practiceCount >= 3 ? 'Practice Attempts Used' : `Practice Run (${3 - practiceCount} left)`}
              </button>
              <p style={{ fontSize: '0.72rem', color: 'rgba(255,255,255,0.35)', textAlign: 'center', margin: '0 0 10px' }}>
                Practice is optional — race for real whenever you're ready. One official run per day; unlimited practice after.
              </p>
            </>
          )}
          <button className="dg-btn" onClick={() => { setLbDate(todayDateStr()); setBootState('leaderboard'); }}>
            View Leaderboard
          </button>
          {admin && <>
            <button className="dg-btn" style={{ marginTop: 10, ...adminBtnStyle }} onClick={() => { setPickerMode('setDaily'); setShowPicker(true); }}>
              Admin: Set Today's Track
            </button>
            <button className="dg-btn" style={{ marginTop: 6, ...adminBtnStyle }} onClick={() => setAdminConfirm({ type: 'reset' })}>
              Admin: Reset Times
            </button>
            <button className="dg-btn" style={{ marginTop: 6, ...adminBtnStyle }} onClick={() => { setPickerMode('practice'); setShowPicker(true); }}>
              Admin: Race Any Track
            </button>
          </>}
        </div>
        {shareToast && <div className="dg-share-toast">Copied to clipboard!</div>}
        {adminConfirmModal}
        {showRetryConfirm && (
          <ConfirmModal
            title="Use Racer Do-Over?"
            message="This replaces today's time with whatever you post this run. Your current time stays until you finish the new one."
            actions={[
              { label: retryBusy ? 'Starting…' : 'Retry Today', className: 'golf-btn', onClick: handleUseRetry },
              { label: 'Cancel', className: 'golf-modal-btn', onClick: () => setShowRetryConfirm(false) },
            ]}
          />
        )}
      </div>
    );
  }

  if (bootState === 'leaderboard') {
    const isToday = lbDate === dateStr.current;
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
    // Best Possible Lap shouldn't depend on which tab you're looking at —
    // combine sector data from BOTH the official and best-incl-practice
    // boards so the number (and purple highlighting) is the same either way.
    // Also track WHO set each fastest sector, for the click-to-expand detail.
    const combinedFieldBestHolders = [0, 1, 2].map(i => {
      let best = null;
      for (const e of [...leaderboard, ...bestEntries]) {
        const ms = (e.bestSectorMs ?? e.sectorMs)?.[i];
        if (typeof ms === 'number' && (best == null || ms < best.ms)) best = { ms, name: e.name, uid: e.uid };
      }
      return best;
    });
    const combinedFieldBestSectors = combinedFieldBestHolders.map(h => h?.ms ?? null);
    const combinedBestPossibleMs = combinedFieldBestSectors.every(v => v != null)
      ? combinedFieldBestSectors.reduce((a, b) => a + b, 0)
      : null;
    return (
      <div className="dg-screen">
        <div className="dg-header">
          <button aria-label="Back" className="dg-back-btn" onClick={() => setBootState('menu')}>&#8592;</button>
          <h2>Daily Racer</h2>
          <span className="dg-date">{dateStr.current}</span>
        </div>
        <div className="dg-scroll">
          <div className="golf-section-label" style={{ marginBottom: 8 }}>Fastest Times</div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, marginBottom: 10 }}>
            {navBtn(-1, false)}
            <span style={{ fontSize: '0.9rem', fontWeight: 700, minWidth: 110, textAlign: 'center' }}>
              {isToday ? 'Today' : lbDate}
            </span>
            {navBtn(1, isToday)}
          </div>
          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            <button
              onClick={() => setLbBoard('official')}
              style={{
                flex: 1, padding: '8px 0', borderRadius: 8, cursor: 'pointer', fontSize: '0.82rem', fontWeight: 700,
                background: lbBoard === 'official' ? 'rgba(74,222,128,0.16)' : 'rgba(255,255,255,0.05)',
                border: `1px solid ${lbBoard === 'official' ? 'rgba(74,222,128,0.4)' : 'rgba(255,255,255,0.1)'}`,
                color: lbBoard === 'official' ? '#4ade80' : 'rgba(255,255,255,0.55)',
              }}
            >
              Official
            </button>
            <button
              onClick={() => setLbBoard('best')}
              style={{
                flex: 1, padding: '8px 0', borderRadius: 8, cursor: 'pointer', fontSize: '0.82rem', fontWeight: 700,
                background: lbBoard === 'best' ? 'rgba(74,222,128,0.16)' : 'rgba(255,255,255,0.05)',
                border: `1px solid ${lbBoard === 'best' ? 'rgba(74,222,128,0.4)' : 'rgba(255,255,255,0.1)'}`,
                color: lbBoard === 'best' ? '#4ade80' : 'rgba(255,255,255,0.55)',
              }}
            >
              Best (incl. Practice)
            </button>
          </div>
          {lbBoard === 'official' && lbError && (
            <p className="dg-lb-empty" style={{ color: '#f87171' }}>
              Leaderboard unavailable — the Firestore index or rules for dailyRacerTimes
              are missing (admin: check the browser console for the create-index link).
            </p>
          )}
          {lbBoard === 'best' && bestError && (
            <p className="dg-lb-empty" style={{ color: '#f87171' }}>
              Best-times board unavailable — the Firestore index or rules for dailyRacerBests
              are missing (admin: check the browser console for the create-index link).
            </p>
          )}
          {lbBoard === 'official' ? (
            <RacerLeaderboard
              entries={leaderboard} myUid={user?.uid} loaded={lbLoaded} timeField="timeMs"
              fieldBestSectors={combinedFieldBestSectors} bestPossibleMs={combinedBestPossibleMs}
              fieldBestHolders={combinedFieldBestHolders}
            />
          ) : (
            <RacerLeaderboard
              entries={bestEntries} myUid={user?.uid} loaded={bestLoaded} timeField="bestMs"
              fieldBestSectors={combinedFieldBestSectors} bestPossibleMs={combinedBestPossibleMs}
              fieldBestHolders={combinedFieldBestHolders}
            />
          )}
          {isToday && lbBoard === 'official' && todayTime && !todayTime.dnf && (
            <CommentBox uid={user.uid} dateStr={dateStr.current} initialComment={todayTime.comment ?? null} />
          )}
        </div>
        {adminConfirmModal}
      </div>
    );
  }

  // ── RACING SCREEN ───────────────────────────────────────────────────────────
  const runTrack = raceTrackRef.current || track;
  return (
    <div className="dg-screen dr-screen">
      <div className="dg-header dr-header">
        <button aria-label="Back" className="dg-back-btn" onClick={handleBackFromRace}>
          &#8592;
        </button>
        <div className="dg-header-title">
          <span className="dg-header-game">Daily Racer{isPracticeRef.current ? ' · Practice' : ''}</span>
          <span className="dg-header-holename">{runTrack?.name}</span>
          {ghostTrajectory && (
            <span style={{ fontSize: '0.62rem', color: '#60a5fa', fontWeight: 700 }}>
              👻 vs {ghost?.name || 'ghost'} ({formatRaceTime(ghost?.timeMs)})
            </span>
          )}
        </div>
        <span className="dr-cp-chip">CP {Math.min(hudCp, 2)}/2</span>
      </div>

      <div className="dr-canvas-wrap" ref={wrapRef}>
        <DailyRacerScene
          carSkin={carSkin}
          rsRef={rsRef}
          track={runTrack}
          lightsRef={lightsRef}
          onPhaseEvent={handlePhaseEvent}
          ghostTrajectory={ghostTrajectory}
        />

        {/* HUD */}
        <div className="dr-timer">{formatRaceTime(runPhase === 'finished' ? finalMs : hudTime)}</div>
        <div className="dr-speed">{hudSpeed} <span>km/h</span></div>
        {hudHits > 0 && runPhase === 'racing' && (
          <div className="dr-damage" style={{ color: hudHits >= 5 ? '#f87171' : '#facc15' }}>
            🔧 Damage {Math.min(hudHits, 5)}/5{hudHits >= 5 ? ' — one more breaks the car!' : ''}
          </div>
        )}
        {runPhase === 'racing' && isPracticeRef.current && deltaMs != null && (
          <div className={`dr-delta ${deltaMs <= 0 ? 'ahead' : 'behind'}`}>
            {deltaMs <= 0 ? '−' : '+'}{(Math.abs(deltaMs) / 1000).toFixed(2)}
          </div>
        )}

        {runPhase === 'countdown' && (
          <div className="dr-countdown-hint">Wait for lights out — then press &amp; drag up to launch. Holding early doesn't count!</div>
        )}
        {runPhase === 'racing' && finishAheadMsg && (
          <div className="dr-countdown-hint" style={{ color: '#fbbf24', fontWeight: 700 }}>
            🏁 Final Stretch — Finish Line Ahead!
          </div>
        )}
        {jumpMsg && (
          <div className="dr-countdown-hint" style={{ color: '#f87171', fontWeight: 700 }}>
            ❌ Held too early — release and press again!
          </div>
        )}

        {runPhase === 'finished' && (
          <div className="dr-finish-overlay">
            <div className="dr-finish-card">
              <div className="dr-finish-title">FINISH!</div>
              <div className="dr-finish-time">{formatRaceTime(finalMs)}</div>
              {lastSectors && (
                <div style={{ display: 'flex', justifyContent: 'center', gap: 16, margin: '8px 0' }}>
                  {lastSectors.map((ms, i) => (
                    <div key={i} style={{ textAlign: 'center' }}>
                      <div style={{ fontSize: '0.62rem', color: 'rgba(255,255,255,0.45)', fontWeight: 700 }}>SECTOR {i + 1}</div>
                      <div style={{
                        fontSize: '0.92rem', fontWeight: 800, fontVariantNumeric: 'tabular-nums',
                        color: lastSectorColors?.[i] === 'purple' ? '#c084fc'
                          : lastSectorColors?.[i] === 'green' ? '#4ade80' : '#facc15',
                      }}>
                        {formatRaceTime(ms)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {!isPracticeRef.current && (
                <div className="dr-finish-sub">
                  {submitState === 'saving' && 'Saving your official time…'}
                  {submitState === 'saved' && 'Official time saved!'}
                  {submitState === 'error' && 'Failed to save — check your connection.'}
                </div>
              )}
              {isPracticeRef.current && <div className="dr-finish-sub">Practice run — not submitted</div>}
              <button
                className="dg-btn dg-share-btn"
                style={isPracticeRef.current
                  ? { marginTop: 10, background: 'rgba(148,163,184,0.18)', borderColor: 'rgba(148,163,184,0.35)', color: '#cbd5e1' }
                  : { marginTop: 10 }}
                onClick={() => handleShare(finalMs, runTrack?.name, isPracticeRef.current)}
              >
                {isPracticeRef.current ? '🛠️ Share Practice Time' : '🏁 Share Time'}
              </button>
              {isPracticeRef.current && !todayTime && practiceCount >= 3 && (
                <div className="dr-finish-sub" style={{ color: '#facc15' }}>
                  Practice attempts used — ready to race for real?
                </div>
              )}
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                {(isPracticeRef.current || todayTime) && !(isPracticeRef.current && !todayTime && practiceCount >= 3) && (
                  <button className="dg-btn" onClick={() => startRun(runTrack, true)}>Run Again</button>
                )}
                <button className="dg-btn primary" onClick={() => {
                  if (!isPracticeRef.current) setLbDate(todayDateStr());
                  setBootState(isPracticeRef.current ? 'menu' : 'leaderboard');
                }}>
                  {isPracticeRef.current ? 'Menu' : 'Leaderboard'}
                </button>
              </div>
              {shareToast && <div className="dg-share-toast">Copied to clipboard!</div>}
            </div>
          </div>
        )}

        {runPhase === 'crashed' && (
          <div className="dr-finish-overlay">
            <div className="dr-finish-card" style={{ borderColor: '#f87171', boxShadow: '0 0 40px rgba(248,113,113,0.3), 0 18px 50px rgba(0,0,0,0.6)' }}>
              <div className="dr-finish-title" style={{ color: '#f87171' }}>💥 CRASHED!</div>
              <div className="dr-finish-time" style={{ color: '#f87171', fontSize: '1.5rem' }}>DNF</div>
              <div className="dr-finish-sub">
                You have damaged and broke the car!{' '}
                {isPracticeRef.current
                  ? 'Practice run not submitted.'
                  : (submitState === 'saving' ? 'Recording your DNF…'
                    : "Official run forfeited — you're done for today.")}
              </div>
              {isPracticeRef.current && !todayTime && practiceCount >= 3 && (
                <div className="dr-finish-sub" style={{ color: '#facc15' }}>
                  Practice attempts used — ready to race for real?
                </div>
              )}
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                {isPracticeRef.current && !(!todayTime && practiceCount >= 3) && (
                  <button className="dg-btn" onClick={() => startRun(runTrack, true)}>Run Again</button>
                )}
                <button className="dg-btn primary" onClick={() => {
                  if (!isPracticeRef.current) setLbDate(todayDateStr());
                  setBootState(isPracticeRef.current ? 'menu' : 'leaderboard');
                }}>
                  {isPracticeRef.current ? 'Menu' : 'Leaderboard'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Virtual joystick (appears where you touch) */}
        <div className="dr-joystick" ref={joyBaseRef}>
          <div className="dr-joy-knob" ref={joyKnobRef} />
        </div>

        {runPhase === 'racing' && hudTime < 4000 && (
          <div className="dr-hint">Drag up to accelerate · sideways to steer · down to brake</div>
        )}
      </div>
      {leaveConfirm && (
        <ConfirmModal
          title="Leave the race?"
          message="Backing out now forfeits today's official run — it counts as a DNF and you won't be able to retry until tomorrow."
          actions={[
            { label: 'Yes, Leave (DNF)', className: 'golf-btn danger', onClick: confirmLeaveDNF },
            { label: 'Keep Racing', className: 'golf-btn', onClick: () => setLeaveConfirm(false) },
          ]}
        />
      )}
    </div>
  );
}
