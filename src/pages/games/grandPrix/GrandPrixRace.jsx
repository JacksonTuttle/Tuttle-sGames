/**
 * GrandPrixRace — the live multiplayer race screen.
 *
 * Host-authoritative simulation + client-side prediction (see the Grand Prix
 * plan): the host's browser steps EVERY car (human inputs + AI) 60fps
 * locally, resolves car-to-car collisions, and broadcasts a `positions` map
 * to the room doc ~10x/second. Every other client steps its OWN car locally
 * every frame for responsive controls (prediction), gently reconciling
 * toward the host's broadcast for that uid, and renders every other car by
 * interpolating between the last two broadcast snapshots. Host disconnect
 * is handled by the same presence-heartbeat + migration trick Golf uses.
 */
import { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { db, auth } from '../../../firebase';
import { TRACKS } from '../dailyRacer/utils/tracks';
import { formatRaceTime } from '../dailyRacer/utils/physics';
import {
  createGpCarState, stepGpCar, resolveCarCollisions, computeGpAIInput, raceProgress,
} from './utils/physics';
import { startingGridPosition, computeResults, formatGap } from './utils/roomLogic';
import GrandPrixScene from './GrandPrixScene';
import ConfirmModal from '../../../components/ConfirmModal';
import { setActiveGame, clearActiveGame } from '../../../utils/friends';
import { playRaceBeep, playRaceGo, playBJWinSound, playGolfWallSound, playGoingOutSound } from '../../../utils/sound';
import { shortName } from '../../../utils/format';
import LoadingDots from '../../../components/LoadingDots';
import '../dailyGolf/css/DailyGolf.css';
import '../dailyRacer/css/DailyRacer.css';
import './css/GrandPrix.css';

const LIGHT_INTERVAL_MS = 700;
const COUNTDOWN_LIGHTS_MS = 5 * LIGHT_INTERVAL_MS;
const BROADCAST_INTERVAL_MS = 100; // ~10Hz
const PRESENCE_STALE_MS = 20000;
const FINISH_GRACE_MS = 12000;
const CAR_COLORS = ['#d4af6a', '#60a5fa', '#f87171', '#4ade80'];

export default function GrandPrixRace() {
  const { roomId } = useParams();
  const navigate = useNavigate();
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
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);

  const carsRef = useRef({});
  const roomDataRef = useRef(null);
  const remoteHistoryRef = useRef({});
  const lightsRef = useRef({ lit: 0, out: false });
  const crashInfoRef = useRef(null); // unused — GP has no crashes, but the shared Explosion component expects it
  const lastBroadcastRef = useRef(0);
  const lastInputBroadcastRef = useRef(0);
  const wrapRef = useRef(null);
  const lastLapRef = useRef(0);
  const startedRef = useRef(false);
  const finishGraceRef = useRef(null);
  const raceEndedRef = useRef(false);
  const roomRef = doc(db, 'grandPrixRooms', roomId);

  const isHost = roomData?.hostUid === myUid;
  const players = roomData?.players || [];

  // ── FIRESTORE LISTENER ────────────────────────────────────────────────────
  useEffect(() => {
    if (!roomId) return;
    const unsub = onSnapshot(doc(db, 'grandPrixRooms', roomId), (snap) => {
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
      if (hostStale && rd.hostUid !== myUid) {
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

  // ── SYNCHRONIZED START-LIGHT COUNTDOWN ────────────────────────────────────
  useEffect(() => {
    if (!roomData?.raceStartAt || startedRef.current) return;
    startedRef.current = true;
    const lightsStartAt = roomData.raceStartAt - COUNTDOWN_LIGHTS_MS;
    const timers = [];
    for (let i = 1; i <= 5; i++) {
      const delay = lightsStartAt + i * LIGHT_INTERVAL_MS - Date.now();
      timers.push(setTimeout(() => { lightsRef.current = { lit: i, out: false }; playRaceBeep(); }, Math.max(0, delay)));
    }
    timers.push(setTimeout(() => {
      lightsRef.current = { lit: 5, out: true };
      playRaceGo();
      const now = performance.now();
      Object.values(carsRef.current).forEach((rs) => { rs.phase = 'racing'; rs.startedAt = now; rs.lapStartedAt = now; });
      setRacePhase('racing');
    }, Math.max(0, roomData.raceStartAt - Date.now())));
    return () => timers.forEach(clearTimeout);
  }, [roomData?.raceStartAt]);

  // ── REMOTE POSITION HISTORY (for interpolating cars we don't simulate) ───
  // Each broadcast is stamped with performance.now() ON ARRIVAL — the host's
  // own `t` is only a sequence id for dedup. Comparing the host's Date.now()
  // against this machine's clock is what originally made remote cars teleport
  // 10x/second: any clock skew between the two machines (routinely hundreds
  // of ms) pinned the interpolation fraction at 0 or 1 permanently.
  useEffect(() => {
    const positions = roomData?.positions;
    if (!positions) return;
    const now = performance.now();
    for (const [uid, snap] of Object.entries(positions)) {
      if (isHost && uid === myUid) continue; // host's own car is authoritative locally
      const buf = remoteHistoryRef.current[uid] || (remoteHistoryRef.current[uid] = []);
      const last = buf[buf.length - 1];
      if (!last || snap.t !== last.t) {
        buf.push({ ...snap, tArrive: now });
        if (buf.length > 12) buf.shift();
      }
    }
  }, [roomData?.positions, myUid, isHost]);

  // ── RECONCILE MY OWN CAR AGAINST THE HOST'S BROADCAST (non-host only) ────
  // The host's copy of this car lags local prediction by the input+broadcast
  // round trip, so the raw broadcast position is always "behind" a moving
  // car. Dead-reckon the snapshot forward by a FIXED latency estimate plus
  // time-since-arrival (both on this machine's own clock — never compare
  // clocks across machines), then only nudge gently; a hard snap is reserved
  // for genuine desyncs.
  useEffect(() => {
    if (isHost || !myUid) return;
    const buf = remoteHistoryRef.current[myUid];
    const target = buf?.[buf.length - 1];
    const rs = carsRef.current[myUid];
    if (!target || !rs || rs.phase !== 'racing') return;
    const age = 0.15 + Math.min(0.35, (performance.now() - target.tArrive) / 1000);
    const tx = target.x + Math.sin(target.heading) * target.speed * age;
    const tz = target.z - Math.cos(target.heading) * target.speed * age;
    const dx = tx - rs.car.x, dz = tz - rs.car.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 60) {
      rs.car.x = tx; rs.car.z = tz; rs.car.heading = target.heading; rs.car.speed = target.speed;
    } else if (dist > 5) {
      rs.car.x += dx * 0.08; rs.car.z += dz * 0.08;
    }
   
  }, [roomData?.positions, isHost, myUid]);

  // ── RACE RESULTS NAVIGATION HANDLING (all clients just watch status) ─────
  useEffect(() => {
    if (roomData?.status === 'finished') raceEndedRef.current = true;
  }, [roomData?.status]);

  // ── JOYSTICK INPUT (same feel as Daily Racer) ─────────────────────────────
  const joyBaseRef = useRef(null);
  const joyKnobRef = useRef(null);
  const joyOriginRef = useRef(null);
  const joyValidRef = useRef(false);
  const JOY_R = 58;

  // NOTE: `track` in the deps is load-bearing — the wrapper div doesn't
  // exist until loading finishes, so this must re-run once the race screen
  // actually renders or the controls never attach at all.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || !myUid) return;
    const apply = (dx, dy) => {
      const len = Math.hypot(dx, dy);
      const k = len > JOY_R ? JOY_R / len : 1;
      const cx = dx * k, cy = dy * k;
      if (joyKnobRef.current) joyKnobRef.current.style.transform = `translate(${cx}px, ${cy}px)`;
      const rs = carsRef.current[myUid];
      if (rs && joyValidRef.current) {
        rs.steer = Math.max(-1, Math.min(1, cx / JOY_R));
        rs.throttle = Math.max(-1, Math.min(1, -cy / JOY_R));
      }
    };
    const down = (e) => {
      joyOriginRef.current = { x: e.clientX, y: e.clientY };
      const rs = carsRef.current[myUid];
      joyValidRef.current = rs?.phase === 'racing' || rs?.phase === 'finished';
      if (joyBaseRef.current) {
        joyBaseRef.current.style.display = 'flex';
        joyBaseRef.current.style.left = `${e.clientX}px`;
        joyBaseRef.current.style.top = `${e.clientY}px`;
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
      const rs = carsRef.current[myUid];
      if (rs) { rs.steer = 0; rs.throttle = 0; }
    };
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);

    const keys = { l: false, r: false, u: false, d: false };
    const key = (e, on) => {
      if (e.code === 'ArrowUp' || e.code === 'KeyW') keys.u = on;
      if (e.code === 'ArrowDown' || e.code === 'KeyS') keys.d = on;
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.l = on;
      if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.r = on;
      const rs = carsRef.current[myUid];
      if (rs) {
        rs.throttle = (keys.u ? 1 : 0) - (keys.d ? 1 : 0);
        rs.steer = (keys.r ? 1 : 0) - (keys.l ? 1 : 0);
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
  }, [myUid, track]);

  // ── HUD TICKER (time/speed/lap + lap alerts + wrong-way detection) ──────
  useEffect(() => {
    if (racePhase !== 'racing') return;
    const id = setInterval(() => {
      const rs = carsRef.current[myUid];
      if (!rs) return;
      setHudTime(rs.startedAt ? performance.now() - rs.startedAt : 0);
      setHudSpeed(Math.round(Math.abs(rs.car.speed) * 2.4));
      setHudLap(rs.lapsCompleted);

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
  }, [racePhase, myUid]);

  // Banner auto-dismiss
  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(() => setBanner(null), 2800);
    return () => clearTimeout(t);
  }, [banner?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── PER-FRAME SIM/RENDER DRIVER ───────────────────────────────────────────
  const handleFrame = useCallback((dt) => {
    const cars = carsRef.current;
    const myRs = cars[myUid];
    if (!myRs) return;

    const wallsBefore = myRs.wallHits || 0;
    stepGpCar(myRs, dt);
    if ((myRs.wallHits || 0) > wallsBefore) playGolfWallSound();
    if (myRs.phase === 'finished' && !myRs._announcedFinish) {
      myRs._announcedFinish = true;
      playBJWinSound();
    }

    if (isHost) {
      for (const p of players) {
        if (p.uid === myUid) continue;
        const rs = cars[p.uid];
        if (!rs) continue;
        if (p.isAI) {
          const { throttle, steer } = computeGpAIInput(rs, p.difficulty || 'medium');
          rs.throttle = throttle; rs.steer = steer;
        } else {
          const inp = roomDataRef.current?.inputs?.[p.uid];
          rs.throttle = inp?.throttle ?? 0;
          rs.steer = inp?.steer ?? 0;
        }
        stepGpCar(rs, dt);
      }
      resolveCarCollisions(Object.values(cars));

      if (!raceEndedRef.current) {
        const anyoneFinished = Object.values(cars).some((rs) => rs.phase === 'finished');
        if (anyoneFinished && finishGraceRef.current == null) {
          finishGraceRef.current = performance.now() + FINISH_GRACE_MS;
        }
        const allDone = Object.values(cars).every((rs) => rs.phase === 'finished');
        if ((finishGraceRef.current != null && performance.now() >= finishGraceRef.current) || allDone) {
          raceEndedRef.current = true;
          const entries = players.map((p) => ({ uid: p.uid, rs: cars[p.uid] }));
          const results = computeResults(entries);
          updateDoc(roomRef, { status: 'finished', results }).catch(() => {});
        }
      }

      const now = Date.now();
      if (now - lastBroadcastRef.current >= BROADCAST_INTERVAL_MS) {
        lastBroadcastRef.current = now;
        const positions = {};
        for (const p of players) {
          const rs = cars[p.uid];
          if (!rs) continue;
          positions[p.uid] = {
            x: Math.round(rs.car.x * 100) / 100,
            z: Math.round(rs.car.z * 100) / 100,
            heading: Math.round(rs.car.heading * 1000) / 1000,
            speed: Math.round(rs.car.speed * 100) / 100,
            lap: rs.lapsCompleted,
            progress: raceProgress(rs) - rs.lapsCompleted,
            phase: rs.phase,
            finishedAt: rs.finishedAt,
            t: now,
          };
        }
        updateDoc(roomRef, { positions }).catch(() => {});
      }
    } else {
      // Other players' cars render ~150ms in the past on THIS machine's
      // clock (arrival timestamps) — a small jitter buffer that turns the
      // 10Hz broadcast into smooth motion regardless of network hiccups or
      // any clock difference between machines. If a broadcast is late, the
      // car dead-reckons forward briefly instead of freezing.
      const renderT = performance.now() - 150;
      for (const p of players) {
        if (p.uid === myUid) continue;
        const rs = cars[p.uid];
        const buf = remoteHistoryRef.current[p.uid];
        if (!rs || !buf || buf.length === 0) continue;

        let b = null;
        for (let k = 0; k < buf.length; k++) {
          if (buf[k].tArrive > renderT) { b = k; break; }
        }
        if (b === 0) {
          // haven't reached the first sample yet — hold it
          const s = buf[0];
          rs.car.x = s.x; rs.car.z = s.z; rs.car.heading = s.heading;
        } else if (b === null) {
          // past the newest sample — extrapolate briefly along its motion
          const s = buf[buf.length - 1];
          const dt = Math.min(0.25, (renderT - s.tArrive) / 1000);
          rs.car.x = s.x + Math.sin(s.heading) * s.speed * dt;
          rs.car.z = s.z - Math.cos(s.heading) * s.speed * dt;
          rs.car.heading = s.heading;
        } else {
          const s0 = buf[b - 1], s1 = buf[b];
          const span = s1.tArrive - s0.tArrive;
          const frac = span > 0 ? Math.max(0, Math.min(1, (renderT - s0.tArrive) / span)) : 1;
          let dh = s1.heading - s0.heading;
          while (dh > Math.PI) dh -= Math.PI * 2;
          while (dh < -Math.PI) dh += Math.PI * 2;
          rs.car.x = s0.x + (s1.x - s0.x) * frac;
          rs.car.z = s0.z + (s1.z - s0.z) * frac;
          rs.car.heading = s0.heading + dh * frac;
        }
      }

      const now = Date.now();
      if (now - lastInputBroadcastRef.current >= BROADCAST_INTERVAL_MS) {
        lastInputBroadcastRef.current = now;
        updateDoc(roomRef, {
          [`inputs.${myUid}`]: { throttle: myRs.throttle || 0, steer: myRs.steer || 0, t: now },
        }).catch(() => {});
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, myUid, players, roomId]);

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

  const carPlayers = players.map((p, i) => ({ uid: p.uid, bodyColor: CAR_COLORS[i % CAR_COLORS.length] }));

  const standings = players.map((p, i) => {
    const pos = roomData.positions?.[p.uid];
    return {
      uid: p.uid,
      name: p.name,
      color: CAR_COLORS[i % CAR_COLORS.length],
      lap: pos?.lap ?? 0,
      progress: pos?.progress ?? 0,
      speed: pos?.speed ?? 0,
      phase: pos?.phase ?? 'prestart',
      finishedAt: pos?.finishedAt ?? null,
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
        <button className="dg-back-btn" onClick={() => setShowLeaveConfirm(true)}>&#8592;</button>
        <div className="dg-header-title">
          <span className="dg-header-game">Grand Prix</span>
          <span className="dg-header-holename">{track.name}</span>
        </div>
        <span className="dr-cp-chip">Lap {Math.min(hudLap + 1, totalLaps)}/{totalLaps}</span>
      </div>

      <div className="dr-canvas-wrap" ref={wrapRef}>
        <GrandPrixScene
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
                        {r.timeMs != null ? formatRaceTime(r.timeMs) : `${r.lapsCompleted} laps`}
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
          message="Your car will coast to a stop, but the race continues for everyone else."
          actions={[
            { label: 'Leave', className: 'golf-btn danger', onClick: handleLeave },
            { label: 'Keep Racing', className: 'golf-btn', onClick: () => setShowLeaveConfirm(false) },
          ]}
        />
      )}

    </div>
  );
}
