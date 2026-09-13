/**
 * GrandPrixRace — the live multiplayer race screen.
 *
 * Peer-authoritative netcode: EVERY racer simulates their OWN car locally at
 * 60fps (perfectly responsive, never rubber-bands) and publishes its state
 * ~10x/second to their OWN doc under grandPrixRooms/{code}/live/{uid}. Other
 * cars are DEAD-RECKONED to the present — projected forward from their
 * latest sample along their own reported motion — and the rendered car
 * glides toward that estimate, so every screen shows everyone at near-real-
 * time positions that agree (cross-machine clocks are never compared; each
 * sample's age is calibrated from the least-delayed delivery observed).
 * Car-to-car bumps are resolved locally against those ghosts, so a hit
 * knocks YOUR car on your screen and THEIR car on theirs.
 *
 * Why one doc per writer: the earlier host-authoritative version funneled
 * every client's 10Hz writes into the single room doc — Firestore's
 * per-document write throughput made latency balloon to seconds under that
 * contention ("super laggy, jumping around everywhere"). One single-writer
 * doc per racer sidesteps the contention entirely.
 *
 * The host's remaining jobs: simulating + publishing the AI cars, and
 * declaring the race finished (grace window after the leader finishes, then
 * results written to the room doc). Host disconnect is handled by the same
 * presence-heartbeat + migration trick Golf uses.
 */
import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { doc, collection, onSnapshot, updateDoc, setDoc } from 'firebase/firestore';
import { db, auth } from '../../../firebase';
import { TRACKS } from '../dailyRacer/utils/tracks';
import { formatRaceTime } from '../dailyRacer/utils/physics';
import { useRacerJoystick } from '../../../hooks/useRacerJoystick';
import { useEngineSound } from '../../../hooks/useEngineSound';
import {
  MAX_SPEED, createGpCarState, stepGpCar, resolveCarCollisions, computeGpAIInput, raceProgress, updateRaceBoosts,
  fastForwardToFinish, adoptLapState,
} from './utils/physics';
import { startingGridPosition, formatGap } from './utils/roomLogic';
import { acceptLiveSample, clampToTrack } from './utils/liveFeed';
import GrandPrixScene from './GrandPrixScene';
import ConfirmModal from '../../../components/ConfirmModal';
import { setActiveGame, clearActiveGame } from '../../../utils/social/friends';
import { fetchEquipped } from '../../../utils/economy/shop';
import { recordGrandPrixResult } from '../../../utils/grandPrix';
import {
  playRaceBeep, playRaceGo, playGolfWallSound, playGoingOutSound,
} from '../../../utils/sound';
import { setEngineSpeed, playCarBumpSound, playFinishLineSound } from '../../../utils/engineSound';
import { shortName } from '../../../utils/format';
import LoadingDots from '../../../components/LoadingDots';
import '../dailyGolf/css/DailyGolf.css';
import '../dailyRacer/css/DailyRacer.css';
import './css/GrandPrix.css';

const LIGHT_INTERVAL_MS = 700;
const COUNTDOWN_LIGHTS_MS = 5 * LIGHT_INTERVAL_MS;
const PRE_LIGHTS_DELAY_MS = 1500;                       // beat of silence before the first light
const TOTAL_COUNTDOWN_MS = PRE_LIGHTS_DELAY_MS + COUNTDOWN_LIGHTS_MS; // 5000ms signal-to-green, matches GrandPrixHostGame's START_COUNTDOWN_MS
const PUB_INTERVAL_MS = 100;    // ~10Hz per racer, each to their own doc
const MAX_EXTRAP_SEC = 0.5;     // stalled publisher: coast this long, then hold (don't drive into a wall)
// Min-lag calibration (see the dead-reckoning block) removes delivery JITTER
// but by construction can't see the constant base one-way latency — the
// fastest delivery observed still took that long. Firestore write→listener
// realistically floors around 100-300ms, so extrapolate a bit further to
// land near the true present. Deliberately below the typical floor: slightly
// behind is invisible, while over-extrapolating past the real position makes
// corner exits wobble.
const BASE_LATENCY_COMP_SEC = 0.15;
const PRESENCE_STALE_MS = 20000;
const FINISH_GRACE_MS = 20000;  // once the leader finishes, everyone else has this long or DNFs
const GO_FALLBACK_MS = 8000;    // host fires the go signal anyway if a racer never reports loaded
// No server contact (no confirmed snapshot delivery, no write ack) for this
// long means MY connection is the problem — a frozen remote racer proves
// nothing about them, so don't DNF anyone or claim host duties on it.
const NET_DEGRADED_MS = 5000;
const CAR_COLORS = ['#d4af6a', '#60a5fa', '#f87171', '#4ade80'];

export default function GrandPrixRace() {
  const { roomId } = useParams();
  const navigate = useNavigate();
  const [carSkin, setCarSkin] = useState(undefined);
  useEffect(() => { fetchEquipped(auth.currentUser?.uid).then(eq => setCarSkin(eq.carSkin || undefined)); }, []);
  // Everyone else's paint, keyed by uid. Looked up from users/{uid} — the same
  // moderated place PlayerAvatar reads a face from — rather than denormalised
  // into the room document by whoever joined, which is the shape that let a
  // room message be posted under somebody else's identity.
  const [skins, setSkins] = useState({});
  const user = auth.currentUser;
  const myUid = user?.uid;

  const [roomData, setRoomData] = useState(null);
  const [track, setTrack] = useState(null);
  const [racePhase, setRacePhase] = useState('countdown'); // countdown|racing
  const [hudTime, setHudTime] = useState(0);
  const [hudSpeed, setHudSpeed] = useState(0);
  const [hudLap, setHudLap] = useState(0);
  const [banner, setBanner] = useState(null); // { msg, id } — lap/final-lap alerts
  const [wrongWay, setWrongWay] = useState(false);
  const [finishCountdown, setFinishCountdown] = useState(null); // seconds left to finish once the leader has
  const [inSlipstream, setInSlipstream] = useState(false);
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);

  const carsRef = useRef({});
  const roomDataRef = useRef(null);
  const remoteHistoryRef = useRef({});
  // The last position we actually heard for each car, so a dropped or
  // not-yet-arrived sample shows the car where it was rather than on the grid.
  // Cleared with the rest of the race state — see the restart effect.
  const lastStandingRef = useRef({});
  // Which AI cars I have already taken over — see adoptLapState.
  const adoptedRef = useRef(new Set());
  const lightsRef = useRef({ lit: 0, out: false });
  const crashInfoRef = useRef(null); // unused — GP has no crashes, but the shared Explosion component expects it
  const lastPublishRef = useRef(0);
  const seqRef = useRef(0);
  const wrapRef = useRef(null);
  const lastLapRef = useRef(0);
  const startedRef = useRef(false);
  const finishGraceRef = useRef(null);
  const leaderFinishedAtRef = useRef(null); // performance.now() when this client first SAW a finisher
  const raceEndedRef = useRef(false);
  // Last time we PROVABLY heard from the server: a snapshot delivered
  // not-from-cache, or one of our own writes acknowledged. Local cache
  // echoes don't count — they fire fine while fully offline.
  const lastServerContactRef = useRef(performance.now());
  const roomRef = doc(db, 'grandPrixRooms', roomId);
  // The engine runs while the car does, and stops for every way this
  // screen can end. See useEngineSound.
  useEngineSound(racePhase === 'racing');

  const players = roomData?.players || [];

  // Which uids THIS client simulates (vs renders from the network): always
  // its own car, plus the AI cars if it's the host.
  const simulatedByMe = useCallback((uid) => {
    const host = roomDataRef.current?.hostUid === myUid;
    return uid === myUid || (host && uid.startsWith('ai-'));
  }, [myUid]);

  // ── ROOM LISTENER (lobby data, status, results — low write rate) ─────────
  useEffect(() => {
    if (!roomId) return;
    const unsub = onSnapshot(doc(db, 'grandPrixRooms', roomId), (snap) => {
      if (!snap.metadata.fromCache) lastServerContactRef.current = performance.now();
      if (!snap.exists()) { navigate('/home'); return; }
      const data = snap.data();
      if (data.status === 'cancelled') {
        sessionStorage.setItem('homeToast', 'The race was cancelled.');
        navigate('/home');
        return;
      }
      roomDataRef.current = data;
      setRoomData(data);
    });
    return unsub;
  }, [roomId, navigate]);

  useEffect(() => {
    if (!roomId || !myUid) return;
    setActiveGame(myUid, { game: 'grandPrix', roomCode: roomId, status: 'playing' });
    return () => clearActiveGame(myUid);
  }, [roomId, myUid]);

  /**
   * Every human racer's equipped car skin.
   *
   * Keyed on the JOINED UID LIST rather than on `players`, which is a fresh
   * array on every room snapshot — presence pings alone rewrite that document
   * every eight seconds per player, and depending on the array would re-fetch
   * four profiles each time for the whole race.
   *
   * A failure is silently no skin: a stock car is a fine fallback and is what
   * every opponent looked like before this existed anyway.
   */
  const humanUids = players.filter(p => !p.isAI).map(p => p.uid).sort().join(',');
  useEffect(() => {
    if (!humanUids) return undefined;
    let live = true;
    Promise.all(humanUids.split(',').map(uid =>
      fetchEquipped(uid).then(eq => [uid, eq?.carSkin || undefined]).catch(() => [uid, undefined])))
      .then((pairs) => { if (live) setSkins(Object.fromEntries(pairs)); });
    return () => { live = false; };
  }, [humanUids]);

  // ── PRESENCE HEARTBEAT ────────────────────────────────────────────────────
  useEffect(() => {
    if (!myUid || !roomId) return;
    const ping = () => updateDoc(doc(db, 'grandPrixRooms', roomId), { [`presence.${myUid}`]: Date.now() }).catch(() => {});
    ping();
    const id = setInterval(ping, 8000);
    return () => clearInterval(id);
  }, [myUid, roomId]);

  // ── HOST MIGRATION SWEEP ──────────────────────────────────────────────────
  useEffect(() => {
    if (!roomId || !myUid) return;
    const id = setInterval(() => {
      const rd = roomDataRef.current;
      if (!rd || rd.status !== 'playing') return;
      const presence = rd.presence || {};
      const now = Date.now();
      const hostStale = now - (presence[rd.hostUid] || 0) > PRESENCE_STALE_MS;
      // Only claim host duties if MY pipe to the server is healthy — if I'm
      // the one offline, everyone's presence looks stale from here, and the
      // claim would sit queued until reconnect and then hijack a race whose
      // real host was fine all along.
      const serverFresh = performance.now() - lastServerContactRef.current < NET_DEGRADED_MS;
      if (hostStale && serverFresh && rd.hostUid !== myUid) {
        const me = (rd.players || []).find((p) => p.uid === myUid);
        if (me && !me.isAI) updateDoc(roomRef, { hostUid: myUid }).catch(() => {});
      }
    }, 5000);
    return () => clearInterval(id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, myUid]);

  // ── BUILD LOCAL CAR STATE (once, when players/track are first known) ─────
  useEffect(() => {
    if (!roomData?.players?.length || !roomData?.settings?.trackName) return;
    if (Object.keys(carsRef.current).length > 0) return;
    const t = TRACKS.find((x) => x.name === roomData.settings.trackName);
    if (!t) return;
    setTrack(t);
    roomData.players.forEach((p, i) => {
      const rs = createGpCarState(t, roomData.settings.laps || 3);
      const grid = startingGridPosition(t, i);
      rs.car.x = grid.x; rs.car.z = grid.z; rs.car.heading = grid.heading;
      carsRef.current[p.uid] = rs;
    });
  }, [roomData?.players, roomData?.settings]);

  // ── SYNCHRONIZED START — barrier + go signal ─────────────────────────────
  // Getting every screen's lights to go out together is all about WHEN each
  // machine learns the race is starting. Naively, the host's own write
  // echoes back locally with ZERO delay (Firestore serves it from cache)
  // while joiners only see it a full network round-trip later — so the host
  // always got a real head start. And comparing the host's wall-clock
  // deadline against other machines' clocks is worse (arbitrary skew — the
  // original teleport bug). So:
  //   1. Every racer writes loaded.{uid} once its track/cars are built.
  //   2. The host, seeing every human loaded (or GO_FALLBACK_MS passing),
  //      writes the go signal (raceStartAt — its value is only a session
  //      tag now, never compared to any clock).
  //   3. Joiners start their fixed local countdown when the go signal
  //      ARRIVES (server push). The host starts its own from the write's
  //      server ACKNOWLEDGMENT — not the instant local echo. Ack and push
  //      both leave the server right after the commit, so everyone starts
  //      within normal network variance of each other.
  const countdownTimersRef = useRef([]);
  const goWroteRef = useRef(false);     // I wrote the go signal (suppresses my own echo)
  const goDeadlineRef = useRef(null);   // host: when to fire anyway if someone never loads
  const raceLiveRef = useRef(false);    // lights already went out (late car-build catch-up)

  const beginCountdown = useCallback(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    for (let i = 1; i <= 5; i++) {
      countdownTimersRef.current.push(setTimeout(() => {
        lightsRef.current = { lit: i, out: false };
        playRaceBeep();
      }, PRE_LIGHTS_DELAY_MS + i * LIGHT_INTERVAL_MS));
    }
    countdownTimersRef.current.push(setTimeout(() => {
      lightsRef.current = { lit: 5, out: true };
      playRaceGo();
      raceLiveRef.current = true;
      const now = performance.now();
      Object.values(carsRef.current).forEach((rs) => { rs.phase = 'racing'; rs.startedAt = now; rs.lapStartedAt = now; });
      setRacePhase('racing');
    }, TOTAL_COUNTDOWN_MS));
  }, []);
  useEffect(() => () => countdownTimersRef.current.forEach(clearTimeout), []);

  // Barrier step 1: report loaded once my local sim exists. Written after
  // the room listener is live (track derives from its data), so the go push
  // can't slip past before I'm listening.
  useEffect(() => {
    if (!track || !myUid || !roomId) return;
    updateDoc(doc(db, 'grandPrixRooms', roomId), { [`loaded.${myUid}`]: true }).catch(() => {});
  }, [track, myUid, roomId]);

  // Barrier step 2 (host only): fire the go signal once every human racer
  // is loaded — or once the fallback window closes, so one crashed tab
  // can't strand the whole grid.
  const writeGo = useCallback(async () => {
    if (goWroteRef.current) return;
    goWroteRef.current = true;
    try {
      await updateDoc(doc(db, 'grandPrixRooms', roomId), { raceStartAt: Date.now() });
      beginCountdown(); // ack-timed: fires when the server confirms, like everyone else's push
    } catch {
      goWroteRef.current = false; // write failed — let the next roomData change retry
    }
  }, [roomId, beginCountdown]);

  useEffect(() => {
    const rd = roomData;
    if (!rd || rd.status !== 'playing' || rd.raceStartAt || rd.hostUid !== myUid) return;
    if (!rd.loaded?.[myUid]) return;
    // Anchored deadline, not a per-render timer: unrelated room updates
    // (presence pings) re-run this effect and would otherwise keep pushing
    // a naive setTimeout out forever.
    if (goDeadlineRef.current == null) goDeadlineRef.current = Date.now() + GO_FALLBACK_MS;
    const humans = (rd.players || []).filter((p) => !p.isAI);
    if (humans.every((p) => rd.loaded?.[p.uid]) || Date.now() >= goDeadlineRef.current) {
      writeGo();
      return;
    }
    const t = setTimeout(writeGo, goDeadlineRef.current - Date.now());
    return () => clearTimeout(t);
  }, [roomData, myUid, writeGo]);

  // Barrier step 3: countdown on the go signal's arrival — skipped by the
  // writer, whose ack path above already handles it.
  useEffect(() => {
    if (!roomData?.raceStartAt || goWroteRef.current) return;
    beginCountdown();
  }, [roomData?.raceStartAt, beginCountdown]);

  // A racer that loaded so late the lights already went out (the host's
  // fallback fired without them) joins the race in motion instead of being
  // stuck on 'prestart' with dead controls.
  useEffect(() => {
    if (!track || !raceLiveRef.current) return;
    const now = performance.now();
    Object.values(carsRef.current).forEach((rs) => {
      if (rs.phase === 'prestart') { rs.phase = 'racing'; rs.startedAt = now; rs.lapStartedAt = now; }
    });
    setRacePhase('racing');
  }, [track]);

  // ── LIVE FEED LISTENER (one doc per racer — no shared-doc contention) ────
  // Samples are stamped with performance.now() ON ARRIVAL; the writer's seq
  // only dedupes. Cross-machine clocks are never compared (clock skew is
  // what originally made everything teleport).
  useEffect(() => {
    if (!roomId || !myUid) return;
    const unsub = onSnapshot(collection(db, 'grandPrixRooms', roomId, 'live'), (snap) => {
      const now = performance.now();
      if (!snap.metadata.fromCache) lastServerContactRef.current = now;
      snap.docChanges().forEach((ch) => {
        const uid = ch.doc.id;
        if (simulatedByMe(uid)) return;
        const data = ch.doc.data();
        const startAt = roomDataRef.current?.raceStartAt;
        if (startAt && data.startAt !== startAt) return; // stale doc from an older race
        const buf = remoteHistoryRef.current[uid] || (remoteHistoryRef.current[uid] = []);
        // ORDERING, not just deduplication — see liveFeed.js. The guard here
        // used to be `data.seq !== last.seq`, which let a stale sample land at
        // the END of the buffer, and the newest sample in the buffer is what
        // the ghost's lap number is read from.
        // 'restarted' means this sample belongs to a NEW race and everything
        // held for that car was thrown away. The last-known position has to go
        // with it, or the standings would carry a car's finishing spot from
        // the previous race into the first seconds of this one — which is the
        // same class of wrong reading as the lap-0 fallback, just staler.
        if (acceptLiveSample(buf, data, now) === 'restarted') {
          delete lastStandingRef.current[uid];
        }
      });
    });
    return unsub;
  }, [roomId, myUid, simulatedByMe]);

  // ── RACE END FLAG (all clients just watch status) ─────────────────────────
  const recordedStatsRef = useRef(false);
  useEffect(() => {
    if (roomData?.status !== 'finished') return;
    raceEndedRef.current = true;
    // Career stats: each player records their own final placement once
    if (!recordedStatsRef.current && myUid) {
      const mine = (roomData.results || []).find((r) => r.uid === myUid);
      if (mine) {
        recordedStatsRef.current = true;
        recordGrandPrixResult(myUid, mine.place);
      }
    }
  }, [roomData?.status, roomData?.results, myUid]);

  // ── JOYSTICK INPUT ────────────────────────────────────────────────────────
  //
  // The shared hook, not a copy. This screen used to carry its own inline
  // version of the whole effect, and so did GrandPrixAIGame — three copies of
  // the same clamping and the same JOY_R, drifting apart. They had: this one's
  // keyboard handler had no jump-start guard, so on a desktop you could hold
  // W through the lights and launch for free, which the rules say the
  // synchronized start exists to prevent. Moving to the hook closes that.
  //
  // The hook wants an rsRef; the cars live in a map keyed by uid. A getter
  // object bridges it and is memoised so the hook's deps do not churn — it
  // reads at call time from inside an event handler, never during render.
  const joyBaseRef = useRef(null);
  const joyKnobRef = useRef(null);
  const myCarRef = useMemo(
    () => ({ get current() { return carsRef.current[myUid]; } }),
    [myUid],
  );
  useRacerJoystick({
    // `track` gates it because the wrapper div does not exist until loading
    // finishes — without waiting the listeners attach to nothing.
    active: !!myUid && !!track,
    wrapRef,
    rsRef: myCarRef,
    joyBaseRef,
    joyKnobRef,
  });

  // ── HUD TICKER (time/speed/lap + lap alerts + wrong-way detection) ──────
  useEffect(() => {
    if (racePhase !== 'racing') return;
    const id = setInterval(() => {
      const rs = carsRef.current[myUid];
      if (!rs) return;
      // Timer freezes at YOUR final time the moment you cross the line
      setHudTime(rs.phase === 'finished' && rs.timeMs != null
        ? rs.timeMs
        : (rs.startedAt ? performance.now() - rs.startedAt : 0));
      setHudSpeed(Math.round(Math.abs(rs.car.speed) * 2.4));
      setHudLap(rs.lapsCompleted);
      setInSlipstream(rs.phase === 'racing' && (rs.draftBoost || 0) > 0);

      // Finish window: the first time ANY car (mine, an AI's, or a remote
      // racer's) is seen finished, everyone still racing gets a visible
      // countdown to cross before the host calls it a DNF.
      if (leaderFinishedAtRef.current == null) {
        let anyFinished = rs.phase === 'finished';
        if (!anyFinished) {
          for (const p of roomDataRef.current?.players || []) {
            if (simulatedByMe(p.uid)) {
              if (carsRef.current[p.uid]?.phase === 'finished') { anyFinished = true; break; }
            } else {
              const buf = remoteHistoryRef.current[p.uid];
              if (buf?.[buf.length - 1]?.phase === 'finished') { anyFinished = true; break; }
            }
          }
        }
        if (anyFinished) leaderFinishedAtRef.current = performance.now();
      }
      if (leaderFinishedAtRef.current != null && rs.phase === 'racing' && roomDataRef.current?.status === 'playing') {
        const left = Math.max(0, Math.ceil((FINISH_GRACE_MS - (performance.now() - leaderFinishedAtRef.current)) / 1000));
        setFinishCountdown(left);
      } else {
        setFinishCountdown(null);
      }

      // Lap crossings: a chime per lap, and a louder heads-up on the final one
      if (rs.lapsCompleted !== lastLapRef.current) {
        if (rs.lapsCompleted > lastLapRef.current && rs.phase === 'racing') {
          if (rs.lapsCompleted === rs.totalLaps - 1) {
            setBanner({ msg: 'FINAL LAP!', id: Date.now() });
            playGoingOutSound();
          } else {
            setBanner({ msg: `Lap ${rs.lapsCompleted + 1}/${rs.totalLaps}`, id: Date.now() });
            playRaceGo();
          }
        }
        lastLapRef.current = rs.lapsCompleted;
      }

      // Wrong way: actually driving against the track direction (not just a
      // slow reversing nudge after a wall)
      const nh = rs.track.headings[rs.nearestIdx] ?? rs.car.heading;
      let rel = rs.car.heading - nh;
      while (rel > Math.PI) rel -= Math.PI * 2;
      while (rel < -Math.PI) rel += Math.PI * 2;
      setWrongWay(rs.phase === 'racing' && Math.cos(rel) * rs.car.speed < -6);
    }, 100);
    return () => clearInterval(id);
  }, [racePhase, myUid, simulatedByMe]);

  // Banner auto-dismiss
  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(() => setBanner(null), 2800);
    return () => clearTimeout(t);
  }, [banner?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Live snapshot of a car I simulate — same shape as a published sample.
  const sampleOfRs = useCallback((rs) => ({
    x: Math.round(rs.car.x * 100) / 100,
    z: Math.round(rs.car.z * 100) / 100,
    heading: Math.round(rs.car.heading * 1000) / 1000,
    speed: Math.round(rs.car.speed * 100) / 100,
    lap: rs.lapsCompleted,
    progress: raceProgress(rs) - rs.lapsCompleted,
    phase: rs.phase,
    timeMs: rs.timeMs ?? null,
  }), []);

  // ── PER-FRAME SIM/RENDER DRIVER ───────────────────────────────────────────
  const handleFrame = useCallback((dt) => {
    const cars = carsRef.current;
    const myRs = cars[myUid];
    if (!myRs) return;
    const host = roomDataRef.current?.hostUid === myUid;

    // 1) Step every car THIS client simulates (own car; AI too if host).
    //    Slipstream first: mark who's in a tow using everyone's current
    //    on-screen positions (last frame's interpolation for remote cars).
    const allCars = players.map((p) => cars[p.uid]).filter(Boolean);
    // `!== false` rather than a truthy read: a room created before this
    // setting existed has no `catchup` key at all, and those rooms should race
    // the way they were created — with the boost on, which is the default.
    updateRaceBoosts(allCars, { catchup: roomDataRef.current?.settings?.catchup !== false });
    const wallsBefore = myRs.wallHits || 0;
    // Once I've finished, AI takes over MY car so it keeps lapping instead
    // of parking dead at the finish line for everyone still racing.
    if (myRs.phase === 'finished') {
      const { throttle, steer } = computeGpAIInput(myRs, 'medium', allCars);
      myRs.throttle = throttle; myRs.steer = steer;
    }
    stepGpCar(myRs, dt);
    // THE ENGINE FOLLOWS THE CAR YOU ARE DRIVING, not the leader and not an
    // average — it is the only one whose throttle the player is holding, and a
    // note that rose when somebody else accelerated would read as broken.
    // And the wheel for the tyres, the grass for the rumble, the tow for the
    // boost — see tyreSqueal.js, offRoad.js and slipstream.js.
    setEngineSpeed(Math.abs(myRs.car.speed) / MAX_SPEED, myRs.steer, myRs.offRoad, myRs.draftBoost);
    if ((myRs.wallHits || 0) > wallsBefore) playGolfWallSound();
    if (myRs.phase === 'finished' && !myRs._announcedFinish) {
      myRs._announcedFinish = true;
      // The checkered flag — not the blackjack chime this used to borrow.
      playFinishLineSound();
    }
    if (host) {
      for (const p of players) {
        if (!p.isAI) continue;
        const rs = cars[p.uid];
        if (!rs) continue;
        // The first frame I own this car, hand its lap bookkeeping the state a
        // ghost never accumulates — otherwise a mid-race host migration costs
        // every AI exactly one lap. See adoptLapState. A no-op on the original
        // host, where the car has been mine since the lights went out.
        if (!adoptedRef.current.has(p.uid)) {
          adoptedRef.current.add(p.uid);
          adoptLapState(rs);
        }
        const { throttle, steer } = computeGpAIInput(rs, p.difficulty || 'medium', allCars);
        rs.throttle = throttle; rs.steer = steer;
        stepGpCar(rs, dt);
      }
    } else if (adoptedRef.current.size) {
      // Handed the role back (my own pipe blipped and somebody else claimed
      // it). These cars are somebody else's again, so a future re-adoption has
      // to re-seed rather than trust bookkeeping that stopped being updated.
      adoptedRef.current.clear();
    }

    // 2) Remote cars: dead-reckon to NOW, then glide toward that estimate.
    //    Interpolating between delayed samples (the old approach) rendered
    //    every other car a full network-latency-plus-buffer behind real time
    //    — at racing speed that's several car lengths, so two players
    //    running side-by-side each saw THEMSELVES clearly ahead ("they're
    //    behind me on my screen, I'm behind them on theirs"). And because
    //    Firestore delivers snapshots in bursts, an arrival-stamped timeline
    //    was itself jumpy, which re-rendered as visible snapping. Instead:
    //    estimate the newest sample's true age by calibrating against the
    //    least-delayed delivery in the recent window (performance.now()
    //    origins differ per machine, but the offset is CONSTANT — the
    //    minimum observed lag isolates it, no cross-clock comparison),
    //    project the car forward along its own reported motion to right
    //    now, and exponentially smooth the rendered car toward that target
    //    so the constant small corrections read as steering, never
    //    teleports.
    const nowT = performance.now();
    for (const p of players) {
      if (simulatedByMe(p.uid)) continue;
      const rs = cars[p.uid];
      const buf = remoteHistoryRef.current[p.uid];
      if (!rs || !buf || buf.length === 0) continue;

      const latest = buf[buf.length - 1];
      let minLag = Infinity;
      for (const smp of buf) {
        // Older samples in flight during a deploy may lack tSend — seq ticks
        // once per publish, so seq*interval approximates the send clock.
        const lag = smp.tArrive - (smp.tSend ?? smp.seq * PUB_INTERVAL_MS);
        if (lag < minLag) minLag = lag;
      }
      const sentAtLocal = (latest.tSend ?? latest.seq * PUB_INTERVAL_MS) + minLag;
      const age = Math.min(MAX_EXTRAP_SEC, Math.max(0, (nowT - sentAtLocal) / 1000 + BASE_LATENCY_COMP_SEC));

      let tx = latest.x + Math.sin(latest.heading) * latest.speed * age;
      let tz = latest.z - Math.cos(latest.heading) * latest.speed * age;
      /**
       * The projection above is a STRAIGHT LINE and the track is not. On a
       * corner at racing speed it runs tens of units past where the road went,
       * which is how a ghost ends up inside the barrier — "it looked like at
       * times players went through walls". The car being driven never does
       * that because stepGpCar clamps it every frame; a ghost is never stepped,
       * so nothing clamped it. Same limit, same geometry. See clampToTrack.
       */
      if (rs.track) {
        const fixed = clampToTrack(rs.track, rs.nearestIdx, tx, tz);
        tx = fixed.x; tz = fixed.z;
      }

      let dh = latest.heading - rs.car.heading;
      while (dh > Math.PI) dh -= Math.PI * 2;
      while (dh < -Math.PI) dh += Math.PI * 2;
      const err = Math.hypot(tx - rs.car.x, tz - rs.car.z);
      const k = 1 - Math.pow(0.002, dt);   // frame-rate-independent glide, ~150ms to close most of the gap
      if (!rs._netInit || err > 25) {
        // First sample ever, or a genuine discontinuity (rejoin, huge stall):
        // snapping is correct here — gliding across half the map is not.
        rs.car.x = tx; rs.car.z = tz; rs.car.heading = latest.heading;
        rs.car.speed = latest.speed;
        rs._netInit = true;
      } else {
        rs.car.x += (tx - rs.car.x) * k;
        rs.car.z += (tz - rs.car.z) * k;
        rs.car.heading += dh * k;
      }
      /**
       * SMOOTHED, not assigned. This used to take the reported speed whole, so
       * a ghost's speed stepped in 10Hz jumps between samples — and speed is
       * not just for show: resolveCarCollisions decides who is the attacker and
       * who is the victim from the CLOSING speed between two cars, and the tow
       * uses it too. A value that jumps every tenth of a second flips that
       * decision back and forth during a single side-by-side moment, which is
       * how a bump ends up feeling like nobody knows who hit whom. The same
       * glide the body already uses, so speed and position stop disagreeing.
       */
      rs.car.speed += (latest.speed - rs.car.speed) * k;

      /**
       * ── AND THEIR PLACE IN THE RACE, WHICH IS NOT THE SAME AS THEIR
       *    POSITION ON SCREEN ─────────────────────────────────────────────
       *
       * Everything above moves the ghost's BODY. These two lines move its
       * standing, and leaving them out is what made the catch-up boost do
       * nothing in a hosted race — reported as "the boost isn't applied".
       *
       * A ghost is never stepped, so nothing ever advanced its lapsCompleted
       * or nearestIdx: they sat at 0 for the whole race. raceProgress reads
       * exactly those two fields, so updateRaceBoosts saw every opponent
       * parked on the start line and ranked the local player FIRST from lights
       * to flag — and first place is the one place that gets no boost. The
       * player could be half a lap down and still be told they were leading.
       *
       * It never showed up against AI because every car in a vs-AI race is
       * simulated locally and has a real nearestIdx. It is only wrong for the
       * cars belonging to other people, which is only the friends mode.
       *
       * The sample already carries both — the HUD's gap column has been using
       * them all along — so this is reading a number that was already on the
       * wire and never applied.
       */
      rs.lapsCompleted = latest.lap ?? rs.lapsCompleted;
      if (latest.progress != null && rs.track?.points?.length) {
        rs.nearestIdx = Math.round(latest.progress * (rs.track.points.length - 1));
      }
      // A ghost that has FINISHED must stop being ranked among the cars still
      // racing, for the same reason a locally-finished car does: otherwise the
      // leader of the real race collects a second-place boost with nobody
      // ahead of them.
      if (latest.phase) rs.phase = latest.phase;
    }

    // 3) Bumps, resolved locally: my simulated car(s) against everyone's
    //    current on-screen positions. Ghost cars get nudged too but are
    //    re-interpolated next frame — only the cars I simulate keep the
    //    knock, and the other player's own screen mirrors the same event
    //    from their side.
    if (myRs.phase === 'racing' || myRs.phase === 'finished') {
      // Keyed off the count, like the wall thump: the resolver records a bump
      // once per contact on each car it moves — see utils/carBump.js.
      const bumpsBefore = myRs.bumps || 0;
      resolveCarCollisions(allCars);
      if ((myRs.bumps || 0) > bumpsBefore) playCarBumpSound(myRs.lastBumpSpeed);
    }

    // 4) Publish the car(s) I simulate — each to its own doc (single writer,
    //    no contention).
    const nowMs = performance.now();
    const startAt = roomDataRef.current?.raceStartAt;
    const serverFresh = nowMs - lastServerContactRef.current < NET_DEGRADED_MS;
    // While the pipe is down, drop to a trickle — queueing 10 stale
    // position writes a second builds a replay flood for reconnect, and
    // only the newest one matters anyway.
    const pubInterval = serverFresh ? PUB_INTERVAL_MS : 1000;
    if (startAt && nowMs - lastPublishRef.current >= pubInterval) {
      lastPublishRef.current = nowMs;
      seqRef.current += 1;
      // tSend is the sender's own performance.now() — never compared to
      // another machine's clock directly, only differenced against arrival
      // times to isolate delivery jitter (see the dead-reckoning block).
      const tSend = Math.round(nowMs);
      setDoc(doc(db, 'grandPrixRooms', roomId, 'live', myUid), {
        ...sampleOfRs(myRs), seq: seqRef.current, startAt, tSend,
      }).then(() => { lastServerContactRef.current = performance.now(); }).catch(() => {});
      if (host) {
        for (const p of players) {
          if (!p.isAI) continue;
          const rs = cars[p.uid];
          if (!rs) continue;
          setDoc(doc(db, 'grandPrixRooms', roomId, 'live', p.uid), {
            ...sampleOfRs(rs), seq: seqRef.current, startAt, tSend,
          }).catch(() => {});
        }
      }
    }

    // 5) Host declares the finish: grace window after the leader crosses,
    //    then results ranked finishers-by-time, everyone else by progress.
    //    The race also ends the moment every HUMAN has finished — nobody
    //    sits around watching the AI drive out their laps.
    if (host && !raceEndedRef.current && roomDataRef.current?.status === 'playing') {
      // Frozen-picture guard: if I'm racing remote humans and can't hear the
      // server, their cars look stopped on MY screen — but that's my dead
      // pipe, not proof they quit. DNF-ing them here (and having a migrated
      // "host" on the other side do the same to me) is exactly the
      // both-sides-DNF-each-other bug. Slide the grace deadline forward and
      // re-assess with real data once the connection comes back.
      const anyRemoteHumans = players.some((p) => !p.isAI && !simulatedByMe(p.uid));
      if (anyRemoteHumans && !serverFresh) {
        if (finishGraceRef.current != null) {
          finishGraceRef.current = Math.max(finishGraceRef.current, performance.now() + NET_DEGRADED_MS);
        }
        return;
      }
      const entries = players.map((p) => {
        if (simulatedByMe(p.uid)) {
          const rs = cars[p.uid];
          return { uid: p.uid, isAI: !!p.isAI, phase: rs.phase, timeMs: rs.timeMs ?? null, score: raceProgress(rs), laps: rs.lapsCompleted };
        }
        const buf = remoteHistoryRef.current[p.uid];
        const s = buf?.[buf.length - 1];
        return { uid: p.uid, isAI: !!p.isAI, phase: s?.phase ?? 'prestart', timeMs: s?.timeMs ?? null, score: (s?.lap ?? 0) + (s?.progress ?? 0), laps: s?.lap ?? 0 };
      });
      const anyFinished = entries.some((e) => e.phase === 'finished');
      if (anyFinished && finishGraceRef.current == null) {
        finishGraceRef.current = performance.now() + FINISH_GRACE_MS;
      }
      const allDone = entries.every((e) => e.phase === 'finished');
      const humans = entries.filter((e) => !e.isAI);
      const allHumansDone = humans.length > 0 && humans.every((e) => e.phase === 'finished');
      if ((finishGraceRef.current != null && performance.now() >= finishGraceRef.current) || allDone || allHumansDone) {
        raceEndedRef.current = true;
        // AI cars never DNF — instead of leaving one cut off mid-lap with no
        // time, fast-forward it to an estimated finish so it still shows an
        // official time in the results instead of just "N laps".
        for (const e of entries) {
          if (!e.isAI || e.phase === 'finished') continue;
          const rs = cars[e.uid];
          if (!rs) continue;
          fastForwardToFinish(rs);
          e.phase = rs.phase; e.timeMs = rs.timeMs; e.laps = rs.lapsCompleted;
        }
        const fin = entries.filter((e) => e.phase === 'finished' && e.timeMs != null).sort((a, b) => a.timeMs - b.timeMs);
        const rest = entries.filter((e) => !(e.phase === 'finished' && e.timeMs != null)).sort((a, b) => b.score - a.score);
        const results = [...fin, ...rest].map((e, i) => ({
          uid: e.uid, place: i + 1, lapsCompleted: e.laps,
          timeMs: e.phase === 'finished' ? e.timeMs : null,
          // DNF is for humans who missed the finish window — an AI cut short
          // because all humans were already done just ranks by its progress.
          dnf: e.phase !== 'finished' && !e.isAI,
        }));
        updateDoc(roomRef, { status: 'finished', results }).catch(() => {});
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myUid, players, roomId, simulatedByMe, sampleOfRs]);

  // ── LEAVE ──────────────────────────────────────────────────────────────
  const handleLeave = () => {
    setShowLeaveConfirm(false);
    clearActiveGame(myUid);
    navigate('/home');
  };

  if (!roomData || !track || Object.keys(carsRef.current).length === 0) {
    return (
      <div className="dg-screen">
        <div className="dg-header"><h2><LoadingDots label="Loading race" /></h2></div>
      </div>
    );
  }

  const carPlayers = players.map((p, i) => ({
    uid: p.uid,
    name: p.name,
    isAI: !!p.isAI,
    bodyColor: CAR_COLORS[i % CAR_COLORS.length],
    skin: skins[p.uid],
  }));

  // Standings from the freshest data available: my own sim for cars I run,
  // the newest live sample for everyone else. (Re-rendered by the 10Hz HUD
  // ticker.)
  const standings = players.map((p, i) => {
    let s;
    if (simulatedByMe(p.uid) && carsRef.current[p.uid]) {
      s = sampleOfRs(carsRef.current[p.uid]);
    } else {
      const buf = remoteHistoryRef.current[p.uid];
      s = buf?.[buf.length - 1];
    }
    /**
     * ── A CAR WITH NO SAMPLE IS UNKNOWN, NOT AT THE START LINE ────────────
     *
     * These fell back to `lap: 0, progress: 0`, which does not mean "we have
     * not heard from this car" — it means "this car is sitting on the grid".
     * So a car whose sample had not arrived, or whose buffer had just been
     * emptied by a restart, was rendered several whole laps down until the
     * next one landed, and then snapped back.
     *
     * Reported as an AI that "said it was like behind by 4 laps. It then fixed
     * but it was weird". Nothing had happened to the car.
     *
     * The last KNOWN position is kept and reused, because a car half a second
     * stale is still very nearly right, and a car that has never been seen is
     * flagged `unknown` so formatGap can say '—' rather than invent a number.
     */
    const known = s || lastStandingRef.current[p.uid];
    if (s) lastStandingRef.current[p.uid] = s;
    return {
      uid: p.uid,
      name: p.name,
      color: CAR_COLORS[i % CAR_COLORS.length],
      unknown: !known,
      lap: known?.lap ?? 0,
      progress: known?.progress ?? 0,
      speed: known?.speed ?? 0,
      phase: known?.phase ?? 'prestart',
      finishedAt: known?.timeMs ?? null,   // race-relative — comparable across machines
    };
  }).sort((a, b) => {
    if (a.phase === 'finished' && b.phase === 'finished') return (a.finishedAt ?? 0) - (b.finishedAt ?? 0);
    if (a.phase === 'finished') return -1;
    if (b.phase === 'finished') return 1;
    return (b.lap + b.progress) - (a.lap + a.progress);
  });

  const totalLaps = roomData.settings?.laps || 3;
  const finished = roomData.status === 'finished';

  return (
    <div className="dg-screen dr-screen">
      <div className="dg-header dr-header">
        <button aria-label="Back" className="dg-back-btn" onClick={() => setShowLeaveConfirm(true)}>&#8592;</button>
        <div className="dg-header-title">
          <span className="dg-header-game">Grand Prix</span>
          <span className="dg-header-holename">{track.name}</span>
        </div>
        <span className="dr-cp-chip">Lap {Math.min(hudLap + 1, totalLaps)}/{totalLaps}</span>
      </div>

      <div className="dr-canvas-wrap" ref={wrapRef}>
        <GrandPrixScene
          mySkin={carSkin}
          carsRef={carsRef}
          players={carPlayers}
          myUid={myUid}
          track={track}
          lightsRef={lightsRef}
          crashInfoRef={crashInfoRef}
          onFrame={handleFrame}
        />

        <div className="dr-timer">{formatRaceTime(hudTime)}</div>
        <div className="dr-speed">{hudSpeed} <span>km/h</span></div>
        {inSlipstream && <div className="gp-slipstream">⚡ SLIPSTREAM</div>}

        <div className="gp-standings">
          {standings.map((s, i) => (
            <div key={s.uid} className={`gp-standing-row${s.uid === myUid ? ' me' : ''}`}>
              <span className="gp-standing-pos">{i + 1}</span>
              <span className="gp-standing-dot" style={{ background: s.color }} />
              <span className="gp-standing-name">{s.uid === myUid ? 'You' : shortName(s.name)}</span>
              <span className="gp-standing-delta">{i === 0 ? '' : formatGap(standings[0], s, track.length)}</span>
              <span className="gp-standing-lap">
                {s.phase === 'finished' ? 'FIN' : `L${s.lap + 1}`}
              </span>
            </div>
          ))}
        </div>

        {banner && <div className="gp-alert-banner">{banner.msg}</div>}
        {wrongWay && <div className="gp-wrongway">⚠ WRONG WAY</div>}
        {finishCountdown != null && !finished && (
          <div className="gp-finish-countdown">🏁 Finish in {finishCountdown}s or DNF!</div>
        )}

        {racePhase === 'countdown' && (
          <div className="dr-countdown-hint">Wait for lights out — then press &amp; drag up to launch!</div>
        )}

        {/* Virtual joystick */}
        <div className="dr-joystick" ref={joyBaseRef}>
          <div className="dr-joy-knob" ref={joyKnobRef} />
        </div>

        {finished && (
          <div className="dr-finish-overlay">
            <div className="dr-finish-card">
              <div className="dr-finish-title">RACE COMPLETE!</div>
              <div className="gp-results-list">
                {(roomData.results || []).map((r) => {
                  const p = players.find((x) => x.uid === r.uid);
                  return (
                    <div key={r.uid} className={`gp-results-row${r.uid === myUid ? ' me' : ''}`}>
                      <span className="gp-results-place">{r.place}</span>
                      <span className="gp-results-name">{r.uid === myUid ? 'You' : shortName(p?.name || 'Racer')}</span>
                      <span className="gp-results-time">
                        {r.dnf ? 'DNF' : r.timeMs != null ? formatRaceTime(r.timeMs) : `${r.lapsCompleted} laps`}
                      </span>
                    </div>
                  );
                })}
              </div>
              <button className="dg-btn primary" style={{ marginTop: 12 }} onClick={handleLeave}>
                Back to Home
              </button>
            </div>
          </div>
        )}
      </div>

      {showLeaveConfirm && !finished && (
        <ConfirmModal
          title="Leave the race?"
          message="Your car will stop where it is, but the race continues for everyone else."
          actions={[
            { label: 'Leave', className: 'golf-btn danger', onClick: handleLeave },
            { label: 'Keep Racing', className: 'golf-btn', onClick: () => setShowLeaveConfirm(false) },
          ]}
        />
      )}

    </div>
  );
}
