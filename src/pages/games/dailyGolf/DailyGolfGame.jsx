import { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../../../firebase';
import { useMyPhotoURL } from '../../../hooks/useMyPhotoURL';
import PlayerAvatar from '../../../components/PlayerAvatar';
import ConfirmModal from '../../../components/ConfirmModal';
import { HOLES } from './utils/courses';
import {
  todayDateStr, getDailyHoles,
  fetchTodayScore, submitDailyGolfScore, listenDailyLeaderboard,
} from '../../../utils/dailyGolf';
import './css/DailyGolf.css';

// ── CONSTANTS ─────────────────────────────────────────────────────────────────

const LOGICAL_W = 320;
const LOGICAL_H = 580;
const BALL_RADIUS = 7;
const CUP_RADIUS = 11;
const MAX_CUP_SPEED = 3.5;   // ball must be slow to drop in
const MAX_DRAG_PX = 65;       // logical-space max drag distance

const CLUBS = {
  driver: { label: 'D', maxPower: 4.8, friction: 0.989, color: '#4ade80' },
  wood:   { label: 'W', maxPower: 3.2, friction: 0.983, color: '#facc15' },
  putter: { label: 'P', maxPower: 1.8, friction: 0.972, color: '#60a5fa' },
};

// ── PHYSICS HELPERS ───────────────────────────────────────────────────────────

function inSegment(x, y, seg) {
  return (
    x >= seg.x - seg.w / 2 - BALL_RADIUS &&
    x <= seg.x + seg.w / 2 + BALL_RADIUS &&
    y >= seg.y - seg.h / 2 - BALL_RADIUS &&
    y <= seg.y + seg.h / 2 + BALL_RADIUS
  );
}

function inAnySegment(x, y, segments) {
  return segments.some(s => inSegment(x, y, s));
}

function inBunker(x, y, bunkers) {
  return bunkers.some(b => Math.hypot(x - b.cx, y - b.cy) < b.r - BALL_RADIUS * 0.5);
}

function inWater(x, y, water) {
  return water.some(w => x >= w.x && x <= w.x + w.w && y >= w.y && y <= w.y + w.h);
}

function updatePhysics(gs) {
  const club = CLUBS[gs.club];
  gs.vx *= club.friction;
  gs.vy *= club.friction;

  // Bunker: extra friction
  if (inBunker(gs.ball.x, gs.ball.y, gs.hole.bunkers)) {
    gs.vx *= 0.90;
    gs.vy *= 0.90;
  }

  const speed = Math.hypot(gs.vx, gs.vy);
  if (speed < 0.12) {
    gs.vx = 0; gs.vy = 0;
    gs.phase = 'idle';
    return;
  }

  const nx = gs.ball.x + gs.vx;
  const ny = gs.ball.y + gs.vy;

  // Water check (before segment check)
  if (!inAnySegment(nx, ny, gs.hole.segments) && inWater(nx, ny, gs.hole.water)) {
    gs.phase = 'water';
    return;
  }

  if (inAnySegment(nx, ny, gs.hole.segments)) {
    gs.ball.x = nx;
    gs.ball.y = ny;
    return;
  }

  // Try X only (bounce on Y wall)
  if (inAnySegment(nx, gs.ball.y, gs.hole.segments)) {
    gs.ball.x = nx;
    gs.vy = -gs.vy * 0.55;
    return;
  }

  // Try Y only (bounce on X wall)
  if (inAnySegment(gs.ball.x, ny, gs.hole.segments)) {
    gs.ball.y = ny;
    gs.vx = -gs.vx * 0.55;
    return;
  }

  // Dead stop + bounce back
  gs.vx = -gs.vx * 0.35;
  gs.vy = -gs.vy * 0.35;
}

function checkCup(gs) {
  const d = Math.hypot(gs.ball.x - gs.hole.cup.x, gs.ball.y - gs.hole.cup.y);
  const speed = Math.hypot(gs.vx, gs.vy);
  if (d < CUP_RADIUS && speed < MAX_CUP_SPEED) {
    gs.ball = { ...gs.hole.cup };
    gs.vx = 0; gs.vy = 0;
    gs.phase = 'scored';
  }
}

// ── CANVAS DRAWING ────────────────────────────────────────────────────────────

function rrect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawCanvas(canvas, gs, viewRef) {
  if (!canvas || !gs) return;
  const ctx = canvas.getContext('2d');
  const { w: cw, h: ch, scale, ox, oy } = viewRef.current;
  ctx.clearRect(0, 0, cw, ch);

  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);

  // Background (rough)
  ctx.fillStyle = '#1a3a1a';
  ctx.fillRect(-ox / scale, -oy / scale, cw / scale, ch / scale);

  // Water hazards
  gs.hole.water.forEach(w => {
    const wg = ctx.createLinearGradient(w.x, w.y, w.x, w.y + w.h);
    wg.addColorStop(0, '#1565c0');
    wg.addColorStop(1, '#0d47a1');
    ctx.fillStyle = wg;
    ctx.fillRect(w.x, w.y, w.w, w.h);
    // Ripple lines
    ctx.strokeStyle = 'rgba(100,200,255,0.25)';
    ctx.lineWidth = 1.2;
    for (let ry = w.y + 18; ry < w.y + w.h - 4; ry += 22) {
      ctx.beginPath();
      ctx.moveTo(w.x + 6, ry);
      ctx.bezierCurveTo(w.x + w.w * 0.33, ry - 5, w.x + w.w * 0.66, ry + 5, w.x + w.w - 6, ry);
      ctx.stroke();
    }
  });

  // Fairway segments
  gs.hole.segments.forEach(seg => {
    const sx = seg.x - seg.w / 2, sy = seg.y - seg.h / 2;
    // Subtle gradient
    const fg = ctx.createLinearGradient(sx, sy, sx + seg.w, sy + seg.h);
    fg.addColorStop(0, '#3aaa3a');
    fg.addColorStop(1, '#278a27');
    ctx.fillStyle = fg;
    rrect(ctx, sx, sy, seg.w, seg.h, 10);
    ctx.fill();
    // Edge shadow
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // Subtle stripe texture
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 8;
    for (let s = -seg.h; s < seg.w + seg.h; s += 28) {
      ctx.beginPath();
      ctx.moveTo(sx + s, sy);
      ctx.lineTo(sx + s - seg.h, sy + seg.h);
      ctx.stroke();
    }
    ctx.restore();
  });

  // Bunkers
  gs.hole.bunkers.forEach(b => {
    const bg = ctx.createRadialGradient(b.cx - b.r * 0.25, b.cy - b.r * 0.25, 1, b.cx, b.cy, b.r);
    bg.addColorStop(0, '#e8d078');
    bg.addColorStop(1, '#c0980c');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(b.cx, b.cy, b.r, 0, Math.PI * 2);
    ctx.fill();
    // Sand texture dots
    ctx.fillStyle = 'rgba(160,120,0,0.18)';
    for (let i = 0; i < 12; i++) {
      const dx = (Math.sin(i * 1.9) * b.r * 0.6) | 0;
      const dy = (Math.cos(i * 2.3) * b.r * 0.6) | 0;
      ctx.beginPath();
      ctx.arc(b.cx + dx, b.cy + dy, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  // Cup (hole)
  // Outer ring shadow
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.7)';
  ctx.shadowBlur = 6;
  ctx.fillStyle = '#060606';
  ctx.beginPath();
  ctx.arc(gs.hole.cup.x, gs.hole.cup.y, CUP_RADIUS, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Flag pole
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 1.8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(gs.hole.cup.x, gs.hole.cup.y - 2);
  ctx.lineTo(gs.hole.cup.x, gs.hole.cup.y - 38);
  ctx.stroke();

  // Flag
  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.moveTo(gs.hole.cup.x, gs.hole.cup.y - 38);
  ctx.lineTo(gs.hole.cup.x + 20, gs.hole.cup.y - 30);
  ctx.lineTo(gs.hole.cup.x, gs.hole.cup.y - 22);
  ctx.closePath();
  ctx.fill();

  // Tee circle (shown before first stroke)
  if (gs.strokes === 0 && gs.phase !== 'scored') {
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.arc(gs.hole.tee.x, gs.hole.tee.y, 16, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Aim line
  if (gs.phase === 'aiming' && gs.drag) {
    const dx = gs.ball.x - gs.drag.current.x; // shot direction (opposite of drag)
    const dy = gs.ball.y - gs.drag.current.y;
    const rawDist = Math.hypot(dx, dy);
    const clamped = Math.min(rawDist, MAX_DRAG_PX);
    const power = clamped / MAX_DRAG_PX; // 0–1

    if (rawDist > 3) {
      const angle = Math.atan2(dy, dx);
      const lineLen = power * 120;
      const ex = gs.ball.x + Math.cos(angle) * lineLen;
      const ey = gs.ball.y + Math.sin(angle) * lineLen;

      // Dotted aim line
      ctx.strokeStyle = `rgba(255,255,255,${0.3 + power * 0.5})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 7]);
      ctx.beginPath();
      ctx.moveTo(gs.ball.x, gs.ball.y);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.setLineDash([]);

      // Power arc behind ball
      ctx.strokeStyle = `rgba(255,255,255,0.12)`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(gs.ball.x, gs.ball.y, MAX_DRAG_PX * 0.8, 0, Math.PI * 2);
      ctx.stroke();

      // Drag handle
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.beginPath();
      ctx.arc(gs.drag.current.x, gs.drag.current.y, 10, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Ball
  if (gs.phase !== 'scored') {
    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.ellipse(gs.ball.x + 2.5, gs.ball.y + 4, BALL_RADIUS * 0.85, BALL_RADIUS * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();

    // Ball gradient (3D look)
    const bg2 = ctx.createRadialGradient(
      gs.ball.x - BALL_RADIUS * 0.3, gs.ball.y - BALL_RADIUS * 0.3, 0.5,
      gs.ball.x, gs.ball.y, BALL_RADIUS
    );
    bg2.addColorStop(0, '#ffffff');
    bg2.addColorStop(0.6, '#e8e8e8');
    bg2.addColorStop(1, '#b0b0b0');
    ctx.fillStyle = bg2;
    ctx.beginPath();
    ctx.arc(gs.ball.x, gs.ball.y, BALL_RADIUS, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // "In hole" — draw shrunken ball
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = '#ccc';
    ctx.beginPath();
    ctx.arc(gs.hole.cup.x, gs.hole.cup.y, BALL_RADIUS * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  ctx.restore();
}

// ── LEADERBOARD ───────────────────────────────────────────────────────────────

function Leaderboard({ entries, myUid }) {
  if (!entries.length) return <p className="dg-lb-empty">Leaderboard loading…</p>;
  return (
    <div className="dg-leaderboard">
      {entries.map((e, i) => {
        const rel = e.scoreToPar >= 0 ? `+${e.scoreToPar}` : `${e.scoreToPar}`;
        return (
          <div key={e.uid} className={`dg-lb-row${e.uid === myUid ? ' dg-lb-me' : ''}`}>
            <span className="dg-lb-rank">#{i + 1}</span>
            <PlayerAvatar name={e.name} photoURL={e.photoURL} className="dg-lb-avatar" />
            <span className="dg-lb-name">{e.name}</span>
            <span className="dg-lb-strokes">{e.totalStrokes}</span>
            <span className={`dg-lb-rel ${e.scoreToPar < 0 ? 'under' : e.scoreToPar === 0 ? 'even' : 'over'}`}>
              {e.scoreToPar === 0 ? 'E' : rel}
            </span>
          </div>
        );
      })}
    </div>
  );
}

// ── ALREADY PLAYED SCREEN ─────────────────────────────────────────────────────

function AlreadyPlayedScreen({ score, leaderboard, myUid, onBack }) {
  const rel = score.scoreToPar;
  const relStr = rel === 0 ? 'Even' : rel > 0 ? `+${rel}` : `${rel}`;
  return (
    <div className="dg-screen">
      <div className="dg-header">
        <button className="dg-back-btn" onClick={onBack}>&#8592;</button>
        <h2>Daily Golf</h2>
        <span className="dg-date">{score.date}</span>
      </div>
      <div className="dg-scroll">
        <div className="dg-result-card">
          <div className="dg-result-title">You played today!</div>
          <div className="dg-big-score">{score.totalStrokes}</div>
          <div className="dg-big-rel">{relStr} (par {score.totalPar})</div>
          <div className="dg-hole-scores">
            {score.holeStrokes.map((s, i) => (
              <div key={i} className="dg-hole-chip">
                <span className="dg-hole-num">{i + 1}</span>
                <span className="dg-hole-val">{s}</span>
              </div>
            ))}
          </div>
          <p className="dg-comeback">Come back tomorrow for a new course!</p>
        </div>
        <div className="golf-section-label" style={{ marginBottom: 8 }}>Today's Leaderboard</div>
        <Leaderboard entries={leaderboard} myUid={myUid} />
      </div>
    </div>
  );
}

// ── MAIN GAME ──────────────────────────────────────────────────────────────────

export default function DailyGolfGame() {
  const navigate = useNavigate();
  const user = auth.currentUser;
  const [myPhotoURL] = useMyPhotoURL(user?.uid);

  // boot
  const [bootState, setBootState] = useState('loading'); // loading | done | already_played
  const [todayScore, setTodayScore] = useState(null);
  const [todayHoles, setTodayHoles] = useState([]);

  // in-game UI state (synced from gsRef)
  const [uiStrokes, setUiStrokes]   = useState(0);
  const [uiHoleIdx, setUiHoleIdx]   = useState(0);
  const [uiPhase, setUiPhase]       = useState('idle');
  const [club, setClub]             = useState('wood');

  // results
  const [holeStrokes, setHoleStrokes] = useState([]); // completed holes
  const [showHoleResult, setShowHoleResult] = useState(false);
  const [showGameOver, setShowGameOver]     = useState(false);
  const [leaderboard, setLeaderboard]       = useState([]);
  const [submitted, setSubmitted]           = useState(false);
  const [submitError, setSubmitError]       = useState(false);
  const [showQuit, setShowQuit]             = useState(false);

  // refs
  const canvasRef  = useRef(null);
  const gsRef      = useRef(null);
  const viewRef    = useRef({ w: 1, h: 1, scale: 1, ox: 0, oy: 0 });
  const rafRef     = useRef(null);
  const dateStr    = useRef(todayDateStr());

  // ── BOOT ───────────────────────────────────────────────────────────────────
  useEffect(() => {
    const holes = getDailyHoles(dateStr.current, HOLES);
    setTodayHoles(holes);
    fetchTodayScore(user?.uid).then(score => {
      if (score) { setTodayScore(score); setBootState('already_played'); }
      else { initHole(holes, 0); setBootState('done'); }
    });
  }, []);

  // ── LEADERBOARD for already-played or game-over ────────────────────────────
  useEffect(() => {
    if (bootState !== 'already_played' && !showGameOver) return;
    return listenDailyLeaderboard(dateStr.current, setLeaderboard);
  }, [bootState, showGameOver]);

  // ── INIT A HOLE ────────────────────────────────────────────────────────────
  const initHole = useCallback((holes, idx) => {
    const hole = holes[idx];
    gsRef.current = {
      ball: { ...hole.tee },
      vx: 0, vy: 0,
      phase: 'idle',
      drag: null,
      prevBall: { ...hole.tee },
      strokes: 0,
      hole,
      club: 'wood',
    };
    setUiStrokes(0);
    setUiHoleIdx(idx);
    setUiPhase('idle');
    setClub('wood');
  }, []);

  // ── CANVAS RESIZE ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (bootState !== 'done') return;
    const resize = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = window.devicePixelRatio || 1;
      const cw = canvas.offsetWidth * dpr;
      const ch = canvas.offsetHeight * dpr;
      canvas.width = cw;
      canvas.height = ch;
      const scale = Math.min(cw / LOGICAL_W, ch / LOGICAL_H);
      const ox = (cw - LOGICAL_W * scale) / 2;
      const oy = (ch - LOGICAL_H * scale) / 2;
      viewRef.current = { w: cw, h: ch, scale, ox, oy };
    };
    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [bootState]);

  // ── GAME LOOP ──────────────────────────────────────────────────────────────
  useEffect(() => {
    if (bootState !== 'done') return;
    let prevPhase = 'idle';

    const loop = () => {
      const gs = gsRef.current;
      if (gs) {
        const wasPhase = gs.phase;

        if (gs.phase === 'flying') {
          updatePhysics(gs);
          checkCup(gs);
        }

        // Phase transition side-effects
        if (gs.phase !== wasPhase) {
          setUiPhase(gs.phase);

          if (gs.phase === 'idle' && wasPhase === 'flying') {
            // ball stopped naturally — nothing extra
          }

          if (gs.phase === 'scored') {
            setTimeout(() => setShowHoleResult(true), 700);
          }

          if (gs.phase === 'water') {
            // penalty stroke + reset
            gs.strokes += 1;
            setUiStrokes(gs.strokes);
            gs.ball = { ...gs.prevBall };
            gs.vx = 0; gs.vy = 0;
            setTimeout(() => {
              if (gsRef.current) { gsRef.current.phase = 'idle'; setUiPhase('idle'); }
            }, 900);
          }
        }

        drawCanvas(canvasRef.current, gs, viewRef);
      }
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafRef.current);
  }, [bootState]);

  // ── TOUCH / MOUSE HANDLERS ─────────────────────────────────────────────────
  useEffect(() => {
    if (bootState !== 'done') return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const toLogical = (clientX, clientY) => {
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const px = (clientX - rect.left) * (canvas.width / rect.width);
      const py = (clientY - rect.top) * (canvas.height / rect.height);
      const { scale, ox, oy } = viewRef.current;
      return { x: (px - ox) / scale, y: (py - oy) / scale };
    };

    const onStart = (cx, cy) => {
      const gs = gsRef.current;
      if (!gs || gs.phase !== 'idle') return;
      const lp = toLogical(cx, cy);
      if (Math.hypot(lp.x - gs.ball.x, lp.y - gs.ball.y) < 40) {
        gs.drag = { current: lp };
        gs.phase = 'aiming';
        setUiPhase('aiming');
      }
    };

    const onMove = (cx, cy) => {
      const gs = gsRef.current;
      if (!gs || gs.phase !== 'aiming') return;
      gs.drag.current = toLogical(cx, cy);
    };

    const onEnd = () => {
      const gs = gsRef.current;
      if (!gs || gs.phase !== 'aiming') return;

      const dx = gs.ball.x - gs.drag.current.x;
      const dy = gs.ball.y - gs.drag.current.y;
      const rawDist = Math.hypot(dx, dy);

      if (rawDist < 5) {
        gs.phase = 'idle'; gs.drag = null; setUiPhase('idle'); return;
      }

      const clamped = Math.min(rawDist, MAX_DRAG_PX);
      const power = (clamped / MAX_DRAG_PX) * CLUBS[gs.club].maxPower;
      const angle = Math.atan2(dy, dx);
      gs.vx = Math.cos(angle) * power;
      gs.vy = Math.sin(angle) * power;
      gs.prevBall = { ...gs.ball };
      gs.strokes += 1;
      setUiStrokes(gs.strokes);
      gs.phase = 'flying';
      gs.drag = null;
      setUiPhase('flying');
    };

    const ts = e => { e.preventDefault(); onStart(e.touches[0].clientX, e.touches[0].clientY); };
    const tm = e => { e.preventDefault(); onMove(e.touches[0].clientX, e.touches[0].clientY); };
    const te = e => { e.preventDefault(); onEnd(); };
    const md = e => onStart(e.clientX, e.clientY);
    const mm = e => onMove(e.clientX, e.clientY);
    const mu = () => onEnd();

    canvas.addEventListener('touchstart', ts, { passive: false });
    canvas.addEventListener('touchmove',  tm, { passive: false });
    canvas.addEventListener('touchend',   te, { passive: false });
    canvas.addEventListener('mousedown', md);
    canvas.addEventListener('mousemove', mm);
    canvas.addEventListener('mouseup',   mu);
    return () => {
      canvas.removeEventListener('touchstart', ts);
      canvas.removeEventListener('touchmove',  tm);
      canvas.removeEventListener('touchend',   te);
      canvas.removeEventListener('mousedown', md);
      canvas.removeEventListener('mousemove', mm);
      canvas.removeEventListener('mouseup',   mu);
    };
  }, [bootState]);

  // Sync club selection to gsRef
  useEffect(() => { if (gsRef.current) gsRef.current.club = club; }, [club]);

  // ── HOLE RESULT → ADVANCE ─────────────────────────────────────────────────
  const handleHoleNext = () => {
    const gs = gsRef.current;
    const thisStrokes = gs.strokes;
    const completed = [...holeStrokes, thisStrokes];
    setHoleStrokes(completed);
    setShowHoleResult(false);

    const nextIdx = uiHoleIdx + 1;
    if (nextIdx >= todayHoles.length) {
      setShowGameOver(true);
      const totalStrokes = completed.reduce((a, b) => a + b, 0);
      const totalPar = todayHoles.reduce((a, h) => a + h.par, 0);
      submitDailyGolfScore({
        uid: user.uid,
        name: user.displayName || 'Player',
        photoURL: myPhotoURL || user.photoURL || null,
        totalStrokes,
        holeStrokes: completed,
        totalPar,
      }).then(() => setSubmitted(true)).catch(() => setSubmitError(true));
    } else {
      initHole(todayHoles, nextIdx);
    }
  };

  // ── LOADING ────────────────────────────────────────────────────────────────
  if (bootState === 'loading') {
    return (
      <div className="dg-screen">
        <div className="dg-header">
          <button className="dg-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
          <h2>Daily Golf</h2>
        </div>
        <div className="dg-loading">Loading today's course…</div>
      </div>
    );
  }

  if (bootState === 'already_played') {
    return <AlreadyPlayedScreen score={todayScore} leaderboard={leaderboard} myUid={user?.uid} onBack={() => navigate('/home')} />;
  }

  // ── GAME OVER ──────────────────────────────────────────────────────────────
  if (showGameOver) {
    const total = holeStrokes.reduce((a, b) => a + b, 0);
    const par = todayHoles.reduce((a, h) => a + h.par, 0);
    const rel = total - par;
    const relStr = rel === 0 ? 'Even' : rel > 0 ? `+${rel}` : `${rel}`;
    return (
      <div className="dg-screen">
        <div className="dg-header">
          <button className="dg-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
          <h2>Daily Golf</h2>
          <span className="dg-date">{dateStr.current}</span>
        </div>
        <div className="dg-scroll">
          <div className="dg-result-card">
            <div className="dg-result-title">Course Complete!</div>
            <div className="dg-big-score">{total}</div>
            <div className="dg-big-rel">{relStr} (par {par})</div>
            <div className="dg-hole-scores">
              {holeStrokes.map((s, i) => (
                <div key={i} className="dg-hole-chip">
                  <span className="dg-hole-num">{i + 1}</span>
                  <span className="dg-hole-val">{s}</span>
                </div>
              ))}
            </div>
            {!submitted && !submitError && <p className="dg-saving">Saving score…</p>}
            {submitError && <p className="dg-save-error">Failed to save. Check connection.</p>}
            {submitted && <p className="dg-saved">Score saved!</p>}
            <p className="dg-comeback">Come back tomorrow for a new course!</p>
            <button className="dg-btn primary" style={{ marginTop: 12 }} onClick={() => navigate('/home')}>Home</button>
          </div>
          <div className="golf-section-label" style={{ marginBottom: 8 }}>Today's Leaderboard</div>
          <Leaderboard entries={leaderboard} myUid={user?.uid} />
        </div>
      </div>
    );
  }

  // ── PLAYING ────────────────────────────────────────────────────────────────
  const hole = todayHoles[uiHoleIdx];
  const totalStrokesNow = [...holeStrokes, uiStrokes].reduce((a, b) => a + b, 0);

  return (
    <div className="dg-screen">
      {/* ── HEADER ── */}
      <div className="dg-header">
        <button className="dg-back-btn" onClick={() => setShowQuit(true)}>&#8592;</button>
        <h2>Daily Golf</h2>
        <div className="dg-header-right">
          <span className="dg-hole-label">Hole {uiHoleIdx + 1}/6</span>
          <span className="dg-par-label">Par {hole?.par}</span>
        </div>
      </div>

      {/* ── SCORE STRIP ── */}
      <div className="dg-score-strip">
        <span>Strokes: <strong>{uiStrokes}</strong></span>
        <span style={{ opacity: 0.55, fontSize: '0.8rem' }}>Total: {totalStrokesNow}</span>
        {uiPhase === 'water' && <span className="dg-penalty-tag">+1 Penalty</span>}
      </div>

      {/* ── CANVAS ── */}
      <div className="dg-canvas-wrap">
        <canvas ref={canvasRef} style={{ width: '100%', height: '100%', touchAction: 'none', display: 'block' }} />
        {uiPhase === 'idle' && uiStrokes === 0 && (
          <div className="dg-hint">Drag from the ball to aim &amp; shoot</div>
        )}
      </div>

      {/* ── CLUB BAR ── */}
      <div className="dg-club-bar">
        {Object.entries(CLUBS).map(([key, c]) => (
          <button
            key={key}
            className={`dg-club-btn${club === key ? ' active' : ''}`}
            style={club === key ? { borderColor: c.color, color: c.color } : {}}
            onClick={() => setClub(key)}
            disabled={uiPhase === 'flying' || uiPhase === 'aiming'}
          >
            <span className="dg-club-icon">{c.label}</span>
            <span className="dg-club-name">{key.charAt(0).toUpperCase() + key.slice(1)}</span>
          </button>
        ))}
      </div>

      {/* ── HOLE RESULT MODAL ── */}
      {showHoleResult && hole && (
        <div className="dg-modal-overlay">
          <div className="dg-modal">
            <h3>{hole.name}</h3>
            <div className="dg-result-row">
              <span>Hole {uiHoleIdx + 1}</span>
              <span>Par {hole.par}</span>
            </div>
            <div className="dg-strokes-big">{uiStrokes}</div>
            {(() => {
              const diff = uiStrokes - hole.par;
              const label = diff < -1 ? 'Eagle 🦅' : diff === -1 ? 'Birdie 🐦' : diff === 0 ? 'Par' : diff === 1 ? 'Bogey' : diff === 2 ? 'Double Bogey' : `+${diff}`;
              return <div className={`dg-score-label ${diff < 0 ? 'under' : diff === 0 ? 'even' : 'over'}`}>{label}</div>;
            })()}
            <button className="dg-btn primary" style={{ marginTop: 16 }} onClick={handleHoleNext}>
              {uiHoleIdx + 1 >= todayHoles.length ? 'See Results' : `Hole ${uiHoleIdx + 2} →`}
            </button>
          </div>
        </div>
      )}

      {/* ── QUIT MODAL ── */}
      {showQuit && (
        <ConfirmModal
          title="Quit Game?"
          message="If you quit, you won't be able to play today's Daily Golf again."
          actions={[
            { label: 'Yes, Quit', className: 'golf-modal-btn', onClick: () => navigate('/home') },
            { label: 'Keep Playing', className: 'golf-btn', onClick: () => setShowQuit(false) },
          ]}
        />
      )}
    </div>
  );
}
