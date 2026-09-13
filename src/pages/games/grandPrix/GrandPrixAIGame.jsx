/**
 * GrandPrixAIGame — solo Grand Prix against AI opponents. No room, no
 * Firestore networking at all — everything (your car + every AI car +
 * collisions) is simulated locally in one rAF loop, same relationship to
 * GrandPrixRace.jsx that GolfAIGame.jsx has to GolfMultiplayerGame.jsx.
 */
import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../../../firebase';
import { setActiveGame, clearActiveGame } from '../../../utils/social/friends';
import { fetchEquipped } from '../../../utils/economy/shop';
import { recordGrandPrixResult } from '../../../utils/grandPrix';
import {
  playRaceBeep, playRaceGo, playGolfWallSound, playGoingOutSound,
} from '../../../utils/sound';
import { setEngineSpeed, playCarBumpSound, playFinishLineSound } from '../../../utils/engineSound';
import { TRACKS } from '../dailyRacer/utils/tracks';
import { useRacerJoystick } from '../../../hooks/useRacerJoystick';
import { useEngineSound } from '../../../hooks/useEngineSound';
import RulesButton from '../../../components/RulesButton';
import GrandPrixTutorial from './GrandPrixTutorial';
import { GrandPrixRules } from './GrandPrixHowToPlay';
import { formatRaceTime } from '../dailyRacer/utils/physics';
import {
  MAX_SPEED, createGpCarState, stepGpCar, resolveCarCollisions, computeGpAIInput, raceProgress, updateRaceBoosts,
  fastForwardToFinish,
} from './utils/physics';
import { startingGridPosition, computeResults, formatGap } from './utils/roomLogic';
import GrandPrixScene from './GrandPrixScene';
import ConfirmModal from '../../../components/ConfirmModal';
import '../dailyGolf/css/DailyGolf.css';
import '../dailyRacer/css/DailyRacer.css';
import { AI_LEVELS, AI_LEVEL_LABEL, AI_LEVEL_DESC, CATCHUP_LABEL, CATCHUP_DESC, CATCHUP_DEFAULT_FOR, DEFAULT_TRACK_NAME } from './utils/raceSetup';
import './css/GrandPrix.css';

const LIGHT_INTERVAL_MS = 700;
const FINISH_GRACE_MS = 20000;  // once the leader finishes, everyone else has this long or DNFs
const CAR_COLORS = ['#d4af6a', '#60a5fa', '#f87171', '#4ade80'];
const MY_UID = 'you';

const DIFFICULTY_ORDER = { Easy: 0, Medium: 1, Hard: 2 };
const SORTERS = {
  name: (a, b) => a.name.localeCompare(b.name),
  length: (a, b) => a.length - b.length,
  difficulty: (a, b) => DIFFICULTY_ORDER[a.difficulty] - DIFFICULTY_ORDER[b.difficulty] || a.name.localeCompare(b.name),
};

export default function GrandPrixAIGame() {
  const navigate = useNavigate();
  const [carSkin, setCarSkin] = useState(undefined);
  useEffect(() => { fetchEquipped(auth.currentUser?.uid).then(eq => setCarSkin(eq.carSkin || undefined)); }, []);

  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    setActiveGame(uid, { game: 'grandPrix', status: 'playing', vsAI: true });
    return () => { clearActiveGame(uid); };
  }, []);

  const [phase, setPhase] = useState('setup'); // setup | racing
  /* Boulevard Blast by name, not by index. TRACKS is a hand-ordered list that
     has grown to 118 entries and gets appended to; TRACKS[0] means "whatever is
     first today", which is how a default silently moves. The fallbacks below
     already resolve an unknown name to TRACKS[0], so a rename cannot break the
     screen — it just puts the default back to the top of the list. */
  const [trackName, setTrackName] = useState(DEFAULT_TRACK_NAME);
  const [trackSort, setTrackSort] = useState('name');
  const [showTrackPicker, setShowTrackPicker] = useState(false);
  const [laps, setLaps] = useState(3);
  const [numAI, setNumAI] = useState(3);
  const [difficulty, setDifficulty] = useState('medium');
  const [catchup, setCatchup] = useState(true);
  /* Once the player taps the catch-up buttons themselves, picking a difficulty
     stops moving it. A default is a starting point; a tap is a decision. */
  const [catchupTouched, setCatchupTouched] = useState(false);
  const pickDifficulty = (d) => {
    setDifficulty(d);
    if (!catchupTouched) setCatchup(CATCHUP_DEFAULT_FOR(d));
  };
  const pickCatchup = (on) => { setCatchup(on); setCatchupTouched(true); };
  /* THROUGH A REF, not the state value. handleFrame is a useCallback driven by
     the render loop, and listing `catchup` in its deps would rebuild the frame
     handler — the setting cannot change mid-race anyway, so the ref is both
     correct and the one that does not touch the loop. */
  const catchupRef = useRef(catchup);
  useEffect(() => { catchupRef.current = catchup; }, [catchup]);

  const [racePhase, setRacePhase] = useState('countdown');
  // The engine runs while the car does, and stops for every way this
  // screen can end. See useEngineSound.
  useEngineSound(racePhase === 'racing');
  const [hudTime, setHudTime] = useState(0);
  const [hudSpeed, setHudSpeed] = useState(0);
  const [hudLap, setHudLap] = useState(0);
  const [banner, setBanner] = useState(null); // { msg, id } — lap/final-lap alerts
  const [wrongWay, setWrongWay] = useState(false);
  const [finishCountdown, setFinishCountdown] = useState(null); // seconds left to finish once the leader has
  const [inSlipstream, setInSlipstream] = useState(false);
  const [standings, setStandings] = useState([]);
  const [results, setResults] = useState(null);
  const [showQuitModal, setShowQuitModal] = useState(false);

  const track = TRACKS.find((t) => t.name === trackName) || TRACKS[0];
  const carsRef = useRef({});
  const playersRef = useRef([]);
  const lightsRef = useRef({ lit: 0, out: false });
  const crashInfoRef = useRef(null); // unused — GP has no crashes, but the shared Explosion component expects it
  const countdownTimersRef = useRef([]);
  const wrapRef = useRef(null);
  const lastLapRef = useRef(0);
  const finishGraceRef = useRef(null);
  const raceEndedRef = useRef(false);

  useEffect(() => () => countdownTimersRef.current.forEach(clearTimeout), []);

  const handleStart = () => {
    const t = track;
    const players = [
      { uid: MY_UID, name: 'You' },
      ...Array.from({ length: numAI }, (_, i) => ({ uid: `ai-${i + 1}`, name: `AI ${i + 1}`, isAI: true, difficulty })),
    ];
    playersRef.current = players;
    carsRef.current = {};
    players.forEach((p, i) => {
      const rs = createGpCarState(t, laps);
      const grid = startingGridPosition(t, i);
      rs.car.x = grid.x; rs.car.z = grid.z; rs.car.heading = grid.heading;
      carsRef.current[p.uid] = rs;
    });
    finishGraceRef.current = null;
    raceEndedRef.current = false;
    lastLapRef.current = 0;
    setResults(null);
    setBanner(null);
    setWrongWay(false);
    setFinishCountdown(null);
    setStandings([]);
    setHudTime(0); setHudSpeed(0); setHudLap(0);
    lightsRef.current = { lit: 0, out: false };
    setRacePhase('countdown');
    setPhase('racing');

    for (let i = 1; i <= 5; i++) {
      countdownTimersRef.current.push(setTimeout(() => {
        lightsRef.current = { lit: i, out: false };
        playRaceBeep();
      }, 600 + i * LIGHT_INTERVAL_MS));
    }
    const holdMs = 500 + Math.random() * 2500;
    countdownTimersRef.current.push(setTimeout(() => {
      lightsRef.current = { lit: 5, out: true };
      playRaceGo();
      const now = performance.now();
      Object.values(carsRef.current).forEach((rs) => { rs.phase = 'racing'; rs.startedAt = now; rs.lapStartedAt = now; });
      setRacePhase('racing');
    }, 600 + 5 * LIGHT_INTERVAL_MS + holdMs));
  };

  // ── HUD TICKER (time/speed/lap + lap alerts + wrong-way + standings) ──
  useEffect(() => {
    if (phase !== 'racing' || racePhase !== 'racing') return;
    const id = setInterval(() => {
      const rs = carsRef.current[MY_UID];
      if (!rs) return;
      // Timer freezes at YOUR final time the moment you cross the line
      setHudTime(rs.phase === 'finished' && rs.timeMs != null
        ? rs.timeMs
        : (rs.startedAt ? performance.now() - rs.startedAt : 0));
      setHudSpeed(Math.round(Math.abs(rs.car.speed) * 2.4));
      setHudLap(rs.lapsCompleted);
      setInSlipstream(rs.phase === 'racing' && (rs.draftBoost || 0) > 0);

      // Finish window countdown once anyone (player or AI) has finished
      if (finishGraceRef.current != null && rs.phase === 'racing' && !raceEndedRef.current) {
        const leftMs = finishGraceRef.current - performance.now();
        setFinishCountdown(Math.max(0, Math.ceil(leftMs / 1000)));
      } else {
        setFinishCountdown(null);
      }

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

      const nh = rs.track.headings[rs.nearestIdx] ?? rs.car.heading;
      let rel = rs.car.heading - nh;
      while (rel > Math.PI) rel -= Math.PI * 2;
      while (rel < -Math.PI) rel += Math.PI * 2;
      setWrongWay(rs.phase === 'racing' && Math.cos(rel) * rs.car.speed < -6);

      // Live standings straight off the local sim (no broadcasts solo)
      const rows = playersRef.current.map((p) => {
        const prs = carsRef.current[p.uid];
        return {
          uid: p.uid,
          name: p.name,
          lap: prs.lapsCompleted,
          progress: raceProgress(prs) - prs.lapsCompleted,
          speed: prs.car.speed,
          phase: prs.phase,
          finishedAt: prs.finishedAt,
        };
      }).sort((a, b) => {
        if (a.phase === 'finished' && b.phase === 'finished') return (a.finishedAt ?? 0) - (b.finishedAt ?? 0);
        if (a.phase === 'finished') return -1;
        if (b.phase === 'finished') return 1;
        return (b.lap + b.progress) - (a.lap + a.progress);
      });
      setStandings(rows);
    }, 100);
    return () => clearInterval(id);
  }, [phase, racePhase]);

  // Banner auto-dismiss
  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(() => setBanner(null), 2800);
    return () => clearTimeout(t);
  }, [banner?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── JOYSTICK ──────────────────────────────────────────────────────────
  // The shared hook — this was the third hand-written copy of the same effect
  // (Daily Racer, Grand Prix and here), all clamping to the same JOY_R and
  // drifting independently.
  const joyBaseRef = useRef(null);
  const joyKnobRef = useRef(null);
  const myCarRef = useMemo(
    () => ({ get current() { return carsRef.current[MY_UID]; } }),
    [],
  );
  useRacerJoystick({
    active: phase === 'racing',
    wrapRef,
    rsRef: myCarRef,
    joyBaseRef,
    joyKnobRef,
  });

  // ── PER-FRAME SIM (fully local — I'm always "host" of my own race) ─────
  const handleFrame = useCallback((dt) => {
    if (raceEndedRef.current) return;
    const cars = carsRef.current;
    const myRs = cars[MY_UID];
    if (!myRs) return;

    updateRaceBoosts(Object.values(cars), { catchup: catchupRef.current });
    const wallsBefore = myRs.wallHits || 0;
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

    const allCars = Object.values(cars);
    for (const p of playersRef.current) {
      if (p.uid === MY_UID) continue;
      const rs = cars[p.uid];
      if (!rs) continue;
      const { throttle, steer } = computeGpAIInput(rs, p.difficulty || 'medium', allCars);
      rs.throttle = throttle; rs.steer = steer;
      stepGpCar(rs, dt);
    }
    // Keyed off the count, like the wall thump: the resolver records a bump
    // once per contact on each car it moves — see utils/carBump.js.
    const bumpsBefore = myRs.bumps || 0;
    resolveCarCollisions(Object.values(cars));
    if ((myRs.bumps || 0) > bumpsBefore) playCarBumpSound(myRs.lastBumpSpeed);

    const anyoneFinished = Object.values(cars).some((rs) => rs.phase === 'finished');
    if (anyoneFinished && finishGraceRef.current == null) {
      finishGraceRef.current = performance.now() + FINISH_GRACE_MS;
    }
    const allDone = Object.values(cars).every((rs) => rs.phase === 'finished');
    // The race ends the moment YOU finish — no waiting around while the AI
    // drive out their remaining laps (they just rank by progress).
    if ((finishGraceRef.current != null && performance.now() >= finishGraceRef.current) || allDone || myRs.phase === 'finished') {
      raceEndedRef.current = true;
      // AI never DNFs — instead of leaving one cut off mid-lap with no time,
      // fast-forward it to an estimated finish so it still gets an official
      // time in the results instead of just "N laps".
      for (const p of playersRef.current) {
        if (p.uid === MY_UID) continue;
        const rs = cars[p.uid];
        if (rs && rs.phase !== 'finished') fastForwardToFinish(rs);
      }
      const entries = playersRef.current.map((p) => ({ uid: p.uid, rs: cars[p.uid] }));
      // Only the human can DNF (by missing the finish window) — AI is always
      // finished (fast-forwarded above if it didn't get there on its own).
      const res = computeResults(entries).map((r) => ({ ...r, dnf: r.uid === MY_UID && r.timeMs == null }));
      setResults(res);
      // Career stats: solo races count too
      const mine = res.find((r) => r.uid === MY_UID);
      if (mine) recordGrandPrixResult(auth.currentUser?.uid, mine.place);
    }
  }, []);

  // ── SETUP SCREEN ──────────────────────────────────────────────────────
  if (phase === 'setup') {
    if (showTrackPicker) {
      return (
        <div className="golf-container">
          <div className="golf-header">
            <button aria-label="Back" className="golf-back-btn" onClick={() => setShowTrackPicker(false)}>&#8592;</button>
            <h2>Pick a Track</h2>
          </div>
          <div className="golf-lobby">
            <div style={{ display: 'flex', gap: 6, marginBottom: 4 }}>
              {[['name', 'Name'], ['length', 'Length'], ['difficulty', 'Difficulty']].map(([key, label]) => (
                <button
                  key={key}
                  className={`golf-option-btn${trackSort === key ? ' selected' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => setTrackSort(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            {[...TRACKS].sort(SORTERS[trackSort]).map((t) => (
              <button
                key={t.name}
                className="gp-track-row"
                onClick={() => { setTrackName(t.name); setShowTrackPicker(false); }}
              >
                <span style={{ flex: 1, fontWeight: 600 }}>{t.name}</span>
                <span style={{ fontSize: '0.72rem', opacity: 0.6 }}>{t.length}m</span>
                <span className={`gp-difficulty-chip gp-diff-${t.difficulty.toLowerCase()}`}>{t.difficulty}</span>
              </button>
            ))}
          </div>
        </div>
      );
    }

    return (
      <div className="golf-container">
        <div className="golf-header">
          <button aria-label="Back" className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
          <h2>Grand Prix vs AI</h2>
          {/* ON THE SETUP SCREEN, not inside a race. This is where somebody
              lands before their first Grand Prix, and the walkthrough's whole
              job is to be seen BEFORE it rather than during. */}
          <span style={{ marginLeft: 8 }}>
            <RulesButton
              title="How to Play Grand Prix"
              tutorial={GrandPrixTutorial}
              gameKey="grandprix"
            ><GrandPrixRules /></RulesButton>
          </span>
        </div>

        <div className="golf-setup">
          <div className="golf-setup-group">
            <label>Track</label>
            <button className="gp-track-row gp-track-selected" onClick={() => setShowTrackPicker(true)}>
              <span style={{ flex: 1, fontWeight: 700 }}>{track.name}</span>
              <span style={{ fontSize: '0.72rem', opacity: 0.6 }}>{track.length}m</span>
              <span className={`gp-difficulty-chip gp-diff-${track.difficulty.toLowerCase()}`}>{track.difficulty}</span>
            </button>
          </div>

          <div className="golf-setup-group">
            <label>Laps</label>
            <div className="golf-option-row">
              {[3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                <button key={n} className={`golf-option-btn${laps === n ? ' selected' : ''}`} onClick={() => setLaps(n)}>
                  {n}
                </button>
              ))}
            </div>
          </div>

          <div className="golf-setup-group">
            <label>AI Opponents</label>
            <div className="golf-option-row">
              {[1, 2, 3].map((n) => (
                <button key={n} className={`golf-option-btn${numAI === n ? ' selected' : ''}`} onClick={() => setNumAI(n)}>
                  {n} AI
                </button>
              ))}
            </div>
          </div>

          <div className="golf-setup-group">
            <label>AI Difficulty</label>
            <div className="golf-option-row">
              {AI_LEVELS.map((d) => (
                <button
                  key={d}
                  className={`golf-option-btn golf-difficulty-${d}${difficulty === d ? ' selected' : ''}`}
                  onClick={() => pickDifficulty(d)}
                >
                  {AI_LEVEL_LABEL[d]}
                </button>
              ))}
            </div>
            {/* This screen never showed a description, which was survivable
                while the levels were Easy/Medium/Hard and self-explanatory. It
                is not survivable for a level named after a person: without the
                line under it, "Verstappen" reads as "the AI cheats". It says
                the car is the same and names the two things the AI does that a
                player can also do. */}
            <span className="golf-difficulty-desc">{AI_LEVEL_DESC[difficulty]}</span>
          </div>

          <div className="golf-setup-group">
            <label>Catch-up boost</label>
            <div className="golf-option-row">
              {[true, false].map((on) => (
                <button
                  key={String(on)}
                  className={`golf-option-btn${catchup === on ? ' selected' : ''}`}
                  onClick={() => pickCatchup(on)}
                >
                  {on ? CATCHUP_LABEL.on : CATCHUP_LABEL.off}
                </button>
              ))}
            </div>
            <span className="golf-difficulty-desc">
              {catchup ? CATCHUP_DESC.on : CATCHUP_DESC.off}
            </span>
          </div>

          <button className="golf-start-btn" onClick={handleStart}>
            Start Race
          </button>
        </div>
      </div>
    );
  }

  // ── RACE SCREEN ────────────────────────────────────────────────────────
  // isAI is carried through so the scene suppresses name tags: this is a solo
  // race and every other car is a computer, which needs no introduction.
  const carPlayers = playersRef.current.map((p, i) => ({
    uid: p.uid, name: p.name, isAI: !!p.isAI, bodyColor: CAR_COLORS[i % CAR_COLORS.length],
  }));
  const totalLaps = laps;

  return (
    <div className="dg-screen dr-screen">
      <div className="dg-header dr-header">
        <button aria-label="Back" className="dg-back-btn" onClick={() => setShowQuitModal(true)}>&#8592;</button>
        <div className="dg-header-title">
          <span className="dg-header-game">Grand Prix · vs AI</span>
          <span className="dg-header-holename">{track.name}</span>
        </div>
        <span className="dr-cp-chip">Lap {Math.min(hudLap + 1, totalLaps)}/{totalLaps}</span>
      </div>

      <div className="dr-canvas-wrap" ref={wrapRef}>
        <GrandPrixScene
          mySkin={carSkin}
          carsRef={carsRef}
          players={carPlayers}
          myUid={MY_UID}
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
            <div key={s.uid} className={`gp-standing-row${s.uid === MY_UID ? ' me' : ''}`}>
              <span className="gp-standing-pos">{i + 1}</span>
              <span className="gp-standing-dot" style={{ background: CAR_COLORS[playersRef.current.findIndex((p) => p.uid === s.uid) % CAR_COLORS.length] }} />
              <span className="gp-standing-name">{s.uid === MY_UID ? 'You' : s.name}</span>
              <span className="gp-standing-delta">{i === 0 ? '' : formatGap(standings[0], s, track.length)}</span>
              <span className="gp-standing-lap">
                {s.phase === 'finished' ? 'FIN' : `L${s.lap + 1}`}
              </span>
            </div>
          ))}
        </div>

        {banner && <div className="gp-alert-banner">{banner.msg}</div>}
        {wrongWay && <div className="gp-wrongway">⚠ WRONG WAY</div>}
        {finishCountdown != null && !results && (
          <div className="gp-finish-countdown">🏁 Finish in {finishCountdown}s or DNF!</div>
        )}

        {racePhase === 'countdown' && (
          <div className="dr-countdown-hint">Wait for lights out — then press &amp; drag up to launch. Holding early doesn't count!</div>
        )}

        <div className="dr-joystick" ref={joyBaseRef}>
          <div className="dr-joy-knob" ref={joyKnobRef} />
        </div>

        {results && (
          <div className="dr-finish-overlay">
            <div className="dr-finish-card">
              <div className="dr-finish-title">RACE COMPLETE!</div>
              <div className="gp-results-list">
                {results.map((r) => {
                  const p = playersRef.current.find((x) => x.uid === r.uid);
                  return (
                    <div key={r.uid} className={`gp-results-row${r.uid === MY_UID ? ' me' : ''}`}>
                      <span className="gp-results-place">{r.place}</span>
                      <span className="gp-results-name">{r.uid === MY_UID ? 'You' : p?.name}</span>
                      <span className="gp-results-time">
                        {r.dnf ? 'DNF' : r.timeMs != null ? formatRaceTime(r.timeMs) : `${r.lapsCompleted} laps`}
                      </span>
                    </div>
                  );
                })}
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <button className="dg-btn" onClick={() => setPhase('setup')}>Race Again</button>
                <button className="dg-btn primary" onClick={() => navigate('/home')}>Home</button>
              </div>
            </div>
          </div>
        )}
      </div>

      {showQuitModal && (
        <ConfirmModal
          title="Quit Race?"
          message="Your progress will be lost."
          actions={[
            { label: 'Yes, Quit', className: 'golf-modal-btn', onClick: () => navigate('/home') },
            { label: 'Keep Racing', className: 'golf-btn', onClick: () => setShowQuitModal(false) },
          ]}
        />
      )}
    </div>
  );
}
