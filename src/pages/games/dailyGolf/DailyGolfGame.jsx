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

const LOGICAL_W   = 320;
const LOGICAL_H   = 580;
const Y_COMPRESS  = 0.70;   // world y → screen y
const Z_SCALE     = 3.5;    // screen px per z unit
const GRAVITY     = 0.12;
const BOUNCE_REST = 0.38;
const LAND_FRIC   = 0.85;
const WALL_H      = 14;
const BALL_RADIUS = 7;
const CUP_RADIUS  = 11;
const MAX_CUP_SPEED = 3.5;
const MAX_DRAG_PX   = 65;
const MAX_TRAIL     = 22;

const CLUBS = {
  driver: { label: 'D', maxPower: 5.0, loft: 30, gFriction: 0.989, color: '#4ade80' },
  wood:   { label: 'W', maxPower: 3.5, loft: 22, gFriction: 0.984, color: '#facc15' },
  putter: { label: 'P', maxPower: 2.0, loft: 0,  gFriction: 0.972, color: '#60a5fa' },
};

// world → screen y (compresses y axis, lifts by z height)
function wy(worldY, z = 0) {
  return worldY * Y_COMPRESS - z * Z_SCALE;
}

// ── PHYSICS HELPERS ───────────────────────────────────────────────────────────

function inSegment(x, y, seg) {
  return (
    x >= seg.x - seg.w / 2 - BALL_RADIUS &&
    x <= seg.x + seg.w / 2 + BALL_RADIUS &&
    y >= seg.y - seg.h / 2 - BALL_RADIUS &&
    y <= seg.y + seg.h / 2 + BALL_RADIUS
  );
}
function inAnySegment(x, y, segs) { return segs.some(s => inSegment(x, y, s)); }
function inBunker(x, y, bunkers)  { return bunkers.some(b => Math.hypot(x - b.cx, y - b.cy) < b.r - BALL_RADIUS * 0.5); }
function inWater(x, y, water)     { return water.some(w => x >= w.x && x <= w.x + w.w && y >= w.y && y <= w.y + w.h); }

function updateFlying(gs) {
  gs.vz -= GRAVITY;
  gs.ball.x += gs.vx;
  gs.ball.y += gs.vy;
  gs.ball.z += gs.vz;

  gs.trail.push({ x: gs.ball.x, y: gs.ball.y, z: gs.ball.z });
  if (gs.trail.length > MAX_TRAIL) gs.trail.shift();

  if (gs.ball.z <= 0) {
    gs.ball.z = 0;
    const { x, y } = gs.ball;
    if (inWater(x, y, gs.hole.water)) {
      gs.phase = 'water';
    } else if (!inAnySegment(x, y, gs.hole.segments)) {
      gs.phase = 'oob';
    } else if (Math.abs(gs.vz) * BOUNCE_REST > 0.4) {
      gs.vz = -gs.vz * BOUNCE_REST;
      gs.vx *= LAND_FRIC;
      gs.vy *= LAND_FRIC;
    } else {
      gs.vz = 0;
      gs.vx *= LAND_FRIC;
      gs.vy *= LAND_FRIC;
      gs.trail = [];
      gs.phase = 'rolling';
    }
  }
}

function updateRolling(gs) {
  const fr = CLUBS[gs.club].gFriction;
  gs.vx *= fr;
  gs.vy *= fr;

  if (inBunker(gs.ball.x, gs.ball.y, gs.hole.bunkers)) {
    gs.vx *= 0.90;
    gs.vy *= 0.90;
  }

  if (Math.hypot(gs.vx, gs.vy) < 0.12) {
    gs.vx = 0; gs.vy = 0;
    gs.phase = 'idle';
    return;
  }

  const nx = gs.ball.x + gs.vx;
  const ny = gs.ball.y + gs.vy;

  if (!inAnySegment(nx, ny, gs.hole.segments) && inWater(nx, ny, gs.hole.water)) {
    gs.phase = 'water';
    return;
  }
  if (inAnySegment(nx, ny, gs.hole.segments)) { gs.ball.x = nx; gs.ball.y = ny; return; }
  if (inAnySegment(nx, gs.ball.y, gs.hole.segments)) { gs.ball.x = nx; gs.vy = -gs.vy * 0.55; return; }
  if (inAnySegment(gs.ball.x, ny, gs.hole.segments)) { gs.ball.y = ny; gs.vx = -gs.vx * 0.55; return; }
  gs.vx = -gs.vx * 0.35;
  gs.vy = -gs.vy * 0.35;
}

function checkCup(gs) {
  if (gs.ball.z > 0.5) return;
  const d = Math.hypot(gs.ball.x - gs.hole.cup.x, gs.ball.y - gs.hole.cup.y);
  if (d < CUP_RADIUS && Math.hypot(gs.vx, gs.vy) < MAX_CUP_SPEED) {
    gs.ball = { x: gs.hole.cup.x, y: gs.hole.cup.y, z: 0 };
    gs.vx = 0; gs.vy = 0; gs.vz = 0;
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

  // Background rough
  ctx.fillStyle = '#1a3a1a';
  ctx.fillRect(-ox / scale, -oy / scale, cw / scale, ch / scale);

  // Sort segments back-to-front
  const segsOrdered = [...gs.hole.segments].sort((a, b) => a.y - b.y);

  // Water hazards
  gs.hole.water.forEach(w => {
    const sy = wy(w.y);
    const sh = w.h * Y_COMPRESS;
    const wg = ctx.createLinearGradient(w.x, sy, w.x, sy + sh);
    wg.addColorStop(0, '#1565c0');
    wg.addColorStop(1, '#0d47a1');
    ctx.fillStyle = wg;
    ctx.fillRect(w.x, sy, w.w, sh);
    ctx.strokeStyle = 'rgba(100,200,255,0.22)';
    ctx.lineWidth = 1.2;
    for (let ry = sy + 10; ry < sy + sh - 4; ry += 18) {
      ctx.beginPath();
      ctx.moveTo(w.x + 6, ry);
      ctx.bezierCurveTo(w.x + w.w * 0.33, ry - 4, w.x + w.w * 0.66, ry + 4, w.x + w.w - 6, ry);
      ctx.stroke();
    }
  });

  // Fairway segments + front walls (back-to-front)
  segsOrdered.forEach(seg => {
    const sx  = seg.x - seg.w / 2;
    const syW = wy(seg.y - seg.h / 2);
    const shW = seg.h * Y_COMPRESS;

    const fg = ctx.createLinearGradient(sx, syW, sx, syW + shW);
    fg.addColorStop(0, '#3aaa3a');
    fg.addColorStop(1, '#278a27');
    ctx.fillStyle = fg;
    rrect(ctx, sx, syW, seg.w, shW, 8);
    ctx.fill();

    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.save();
    ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 8;
    for (let s = -shW; s < seg.w + shW; s += 28) {
      ctx.beginPath();
      ctx.moveTo(sx + s, syW);
      ctx.lineTo(sx + s - shW, syW + shW);
      ctx.stroke();
    }
    ctx.restore();

    // Front wall — pseudo-3D depth face
    const frontY = wy(seg.y + seg.h / 2);
    ctx.fillStyle = '#1a5c1a';
    ctx.beginPath();
    ctx.rect(sx + 2, frontY, seg.w - 4, WALL_H);
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(sx + 2, frontY + WALL_H - 3, seg.w - 4, 3);
  });

  // Bunkers
  gs.hole.bunkers.forEach(b => {
    const bsy = wy(b.cy);
    const bsr = b.r * Y_COMPRESS;
    const bg = ctx.createRadialGradient(b.cx - b.r * 0.25, bsy - bsr * 0.25, 1, b.cx, bsy, Math.max(b.r, bsr));
    bg.addColorStop(0, '#e8d078');
    bg.addColorStop(1, '#c0980c');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.ellipse(b.cx, bsy, b.r, bsr, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(160,120,0,0.18)';
    for (let i = 0; i < 12; i++) {
      const ddx = (Math.sin(i * 1.9) * b.r * 0.6) | 0;
      const ddy = (Math.cos(i * 2.3) * bsr * 0.6) | 0;
      ctx.beginPath();
      ctx.arc(b.cx + ddx, bsy + ddy, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  // Cup
  const cupSY = wy(gs.hole.cup.y);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.7)';
  ctx.shadowBlur = 6;
  ctx.fillStyle = '#060606';
  ctx.beginPath();
  ctx.ellipse(gs.hole.cup.x, cupSY, CUP_RADIUS, CUP_RADIUS * Y_COMPRESS, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 1.8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(gs.hole.cup.x, cupSY - 2);
  ctx.lineTo(gs.hole.cup.x, cupSY - 38);
  ctx.stroke();
  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.moveTo(gs.hole.cup.x, cupSY - 38);
  ctx.lineTo(gs.hole.cup.x + 20, cupSY - 30);
  ctx.lineTo(gs.hole.cup.x, cupSY - 22);
  ctx.closePath();
  ctx.fill();

  // Tee marker (before first stroke)
  if (gs.strokes === 0 && gs.phase !== 'scored') {
    const teeSY = wy(gs.hole.tee.y);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.ellipse(gs.hole.tee.x, teeSY, 16, 16 * Y_COMPRESS, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Landing predictor (lofted clubs during aiming)
  if (gs.phase === 'aiming' && gs.drag && CLUBS[gs.club].loft > 0) {
    const ballSX = gs.ball.x;
    const ballSY = wy(gs.ball.y);
    const dsx = gs.drag.current.x;
    const dsy = gs.drag.current.y;
    const dx_s = ballSX - dsx;
    const dy_s = ballSY - dsy;
    const rawDist = Math.hypot(dx_s, dy_s);
    if (rawDist > 3) {
      const dy_w = dy_s / Y_COMPRESS;
      const clamped = Math.min(rawDist, MAX_DRAG_PX);
      const power   = (clamped / MAX_DRAG_PX) * CLUBS[gs.club].maxPower;
      const angle   = Math.atan2(dy_w, dx_s);
      const loftRad = CLUBS[gs.club].loft * Math.PI / 180;
      const hSpeed  = power * Math.cos(loftRad);
      const initVz  = power * Math.sin(loftRad);
      const T       = (2 * initVz) / GRAVITY;
      const landX   = gs.ball.x + Math.cos(angle) * hSpeed * T;
      const landY   = gs.ball.y + Math.sin(angle) * hSpeed * T;
      const landSY  = wy(landY);
      const safe = inAnySegment(landX, landY, gs.hole.segments) && !inWater(landX, landY, gs.hole.water);

      const arcColor = safe ? 'rgba(74,222,128,' : 'rgba(239,68,68,';
      const peakX  = gs.ball.x + Math.cos(angle) * hSpeed * T * 0.5;
      const peakSY = wy((gs.ball.y + landY) / 2) - initVz * (T * 0.5) * Z_SCALE * 0.6;
      ctx.strokeStyle = arcColor + '0.35)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.moveTo(gs.ball.x, wy(gs.ball.y));
      ctx.quadraticCurveTo(peakX, peakSY, landX, landSY);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = arcColor + '0.85)';
      ctx.beginPath();
      ctx.arc(landX, landSY, 5.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Aim slingshot line
  if (gs.phase === 'aiming' && gs.drag) {
    const bsx  = gs.ball.x;
    const bsy  = wy(gs.ball.y, gs.ball.z);
    const dsx  = gs.drag.current.x;
    const dsy  = gs.drag.current.y;
    const dx   = bsx - dsx;
    const dy   = bsy - dsy;
    const dist = Math.hypot(dx, dy);
    const pow  = Math.min(dist, MAX_DRAG_PX) / MAX_DRAG_PX;

    if (dist > 3) {
      const ang = Math.atan2(dy, dx);
      ctx.strokeStyle = `rgba(255,255,255,${0.28 + pow * 0.5})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 7]);
      ctx.beginPath();
      ctx.moveTo(bsx, bsy);
      ctx.lineTo(bsx + Math.cos(ang) * pow * 110, bsy + Math.sin(ang) * pow * 110);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = 'rgba(255,255,255,0.10)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(bsx, bsy, MAX_DRAG_PX * 0.8, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.arc(dsx, dsy, 10, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Flight trail
  if (gs.trail.length > 1) {
    gs.trail.forEach((pt, i) => {
      ctx.fillStyle = `rgba(255,255,255,${(i / gs.trail.length) * 0.55})`;
      ctx.beginPath();
      ctx.arc(pt.x, wy(pt.y, pt.z), BALL_RADIUS * 0.35, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // Ball
  if (gs.phase !== 'scored') {
    const bsx     = gs.ball.x;
    const bsy     = wy(gs.ball.y, gs.ball.z);
    const groundY = wy(gs.ball.y, 0);

    // Height indicator line
    if (gs.ball.z > 0.5) {
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(bsx, groundY);
      ctx.lineTo(bsx, bsy);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Ground shadow (fades at altitude)
    const shadowA = Math.max(0.05, 0.30 * (1 - Math.min(gs.ball.z, 40) / 40));
    ctx.fillStyle = `rgba(0,0,0,${shadowA})`;
    ctx.beginPath();
    ctx.ellipse(bsx + 2, groundY + 3, BALL_RADIUS * 0.85, BALL_RADIUS * 0.45 * Y_COMPRESS, 0, 0, Math.PI * 2);
    ctx.fill();

    // Ball sphere
    const br = BALL_RADIUS + gs.ball.z * 0.05;
    const bg2 = ctx.createRadialGradient(bsx - br * 0.3, bsy - br * 0.3, 0.5, bsx, bsy, br);
    bg2.addColorStop(0, '#ffffff');
    bg2.addColorStop(0.6, '#e8e8e8');
    bg2.addColorStop(1, '#b0b0b0');
    ctx.fillStyle = bg2;
    ctx.beginPath();
    ctx.arc(bsx, bsy, br, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = '#ccc';
    ctx.beginPath();
    ctx.arc(gs.hole.cup.x, cupSY, BALL_RADIUS * 0.5, 0, Math.PI * 2);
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

// ── MAIN GAME ─────────────────────────────────────────────────────────────────

export default function DailyGolfGame() {
  const navigate   = useNavigate();
  const user       = auth.currentUser;
  const [myPhotoURL] = useMyPhotoURL(user?.uid);

  const [bootState, setBootState]   = useState('loading');
  const [todayScore, setTodayScore] = useState(null);
  const [todayHoles, setTodayHoles] = useState([]);

  const [uiStrokes, setUiStrokes] = useState(0);
  const [uiHoleIdx, setUiHoleIdx] = useState(0);
  const [uiPhase,   setUiPhase]   = useState('idle');
  const [club,      setClub]      = useState('wood');

  const [holeStrokes,    setHoleStrokes]    = useState([]);
  const [showHoleResult, setShowHoleResult] = useState(false);
  const [showGameOver,   setShowGameOver]   = useState(false);
  const [leaderboard,    setLeaderboard]    = useState([]);
  const [submitted,      setSubmitted]      = useState(false);
  const [submitError,    setSubmitError]    = useState(false);
  const [showQuit,       setShowQuit]       = useState(false);

  const canvasRef = useRef(null);
  const gsRef     = useRef(null);
  const viewRef   = useRef({ w: 1, h: 1, scale: 1, ox: 0, oy: 0 });
  const rafRef    = useRef(null);
  const dateStr   = useRef(todayDateStr());

  // ── BOOT ───────────────────────────────────────────────────────────────────
  useEffect(() => {
    const holes = getDailyHoles(dateStr.current, HOLES);
    setTodayHoles(holes);
    fetchTodayScore(user?.uid).then(score => {
      if (score) { setTodayScore(score); setBootState('already_played'); }
      else        { initHole(holes, 0);   setBootState('done'); }
    });
  }, []);

  useEffect(() => {
    if (bootState !== 'already_played' && !showGameOver) return;
    return listenDailyLeaderboard(dateStr.current, setLeaderboard);
  }, [bootState, showGameOver]);

  // ── INIT HOLE ──────────────────────────────────────────────────────────────
  const initHole = useCallback((holes, idx) => {
    const hole = holes[idx];
    gsRef.current = {
      ball: { ...hole.tee, z: 0 },
      vx: 0, vy: 0, vz: 0,
      trail: [],
      phase: 'idle',
      drag: null,
      prevBall: { ...hole.tee, z: 0 },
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
      const cw  = canvas.offsetWidth  * dpr;
      const ch  = canvas.offsetHeight * dpr;
      canvas.width  = cw;
      canvas.height = ch;
      const scale = Math.min(cw / LOGICAL_W, ch / (LOGICAL_H * Y_COMPRESS));
      const ox = (cw - LOGICAL_W * scale) / 2;
      const oy = (ch - LOGICAL_H * Y_COMPRESS * scale) / 2;
      viewRef.current = { w: cw, h: ch, scale, ox, oy };
    };
    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [bootState]);

  // ── GAME LOOP ──────────────────────────────────────────────────────────────
  useEffect(() => {
    if (bootState !== 'done') return;

    const loop = () => {
      const gs = gsRef.current;
      if (gs) {
        const wasPhase = gs.phase;

        if (gs.phase === 'flying')  { updateFlying(gs);  checkCup(gs); }
        if (gs.phase === 'rolling') { updateRolling(gs); checkCup(gs); }

        if (gs.phase !== wasPhase) {
          setUiPhase(gs.phase);

          if (gs.phase === 'scored') {
            setTimeout(() => setShowHoleResult(true), 700);
          }

          if (gs.phase === 'water' || gs.phase === 'oob') {
            gs.strokes += 1;
            setUiStrokes(gs.strokes);
            gs.ball     = { ...gs.prevBall, z: 0 };
            gs.vx = 0; gs.vy = 0; gs.vz = 0;
            gs.trail    = [];
            const stuck = gs.phase;
            setTimeout(() => {
              if (gsRef.current && gsRef.current.phase === stuck) {
                gsRef.current.phase = 'idle';
                setUiPhase('idle');
              }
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

  // ── INPUT HANDLERS ─────────────────────────────────────────────────────────
  useEffect(() => {
    if (bootState !== 'done') return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    // Returns logical canvas coords (y is already Y_COMPRESS-compressed by the scale transform)
    const toScreen = (cx, cy) => {
      const rect = canvas.getBoundingClientRect();
      const px   = (cx - rect.left) * (canvas.width  / rect.width);
      const py   = (cy - rect.top)  * (canvas.height / rect.height);
      const { scale, ox, oy } = viewRef.current;
      return { x: (px - ox) / scale, y: (py - oy) / scale };
    };

    const onStart = (cx, cy) => {
      const gs = gsRef.current;
      if (!gs || gs.phase !== 'idle') return;
      const sp = toScreen(cx, cy);
      // Ball screen pos (z=0 during idle)
      const bsx = gs.ball.x;
      const bsy = wy(gs.ball.y, 0);
      if (Math.hypot(sp.x - bsx, sp.y - bsy) < 40) {
        gs.drag  = { current: sp };
        gs.phase = 'aiming';
        setUiPhase('aiming');
      }
    };

    const onMove = (cx, cy) => {
      const gs = gsRef.current;
      if (!gs || gs.phase !== 'aiming') return;
      gs.drag.current = toScreen(cx, cy);
    };

    const onEnd = () => {
      const gs = gsRef.current;
      if (!gs || gs.phase !== 'aiming') return;

      // Ball screen pos
      const bsx  = gs.ball.x;
      const bsy  = gs.ball.y * Y_COMPRESS;
      const dsx  = gs.drag.current.x;
      const dsy  = gs.drag.current.y;

      // Screen-space distance for power (feels uniform in all directions)
      const dx_s   = bsx - dsx;
      const dy_s   = bsy - dsy;
      const rawDist = Math.hypot(dx_s, dy_s);

      if (rawDist < 5) { gs.phase = 'idle'; gs.drag = null; setUiPhase('idle'); return; }

      // World-space angle (un-compress Y)
      const dy_w   = dy_s / Y_COMPRESS;
      const angle  = Math.atan2(dy_w, dx_s);

      const clamped  = Math.min(rawDist, MAX_DRAG_PX);
      const power    = (clamped / MAX_DRAG_PX) * CLUBS[gs.club].maxPower;
      const loftRad  = CLUBS[gs.club].loft * Math.PI / 180;
      const hSpeed   = power * Math.cos(loftRad);
      const initVz   = power * Math.sin(loftRad);

      gs.vx       = Math.cos(angle) * hSpeed;
      gs.vy       = Math.sin(angle) * hSpeed;
      gs.vz       = initVz;
      gs.prevBall = { ...gs.ball };
      gs.strokes += 1;
      setUiStrokes(gs.strokes);
      gs.trail    = [];
      gs.phase    = initVz > 0.01 ? 'flying' : 'rolling';
      gs.drag     = null;
      setUiPhase(gs.phase);
    };

    const ts = e => { e.preventDefault(); onStart(e.touches[0].clientX, e.touches[0].clientY); };
    const tm = e => { e.preventDefault(); onMove(e.touches[0].clientX,  e.touches[0].clientY); };
    const te = e => { e.preventDefault(); onEnd(); };
    const md = e => onStart(e.clientX, e.clientY);
    const mm = e => onMove(e.clientX,  e.clientY);

    canvas.addEventListener('touchstart', ts, { passive: false });
    canvas.addEventListener('touchmove',  tm, { passive: false });
    canvas.addEventListener('touchend',   te, { passive: false });
    canvas.addEventListener('mousedown',  md);
    canvas.addEventListener('mousemove',  mm);
    window.addEventListener('mouseup',    onEnd);
    return () => {
      canvas.removeEventListener('touchstart', ts);
      canvas.removeEventListener('touchmove',  tm);
      canvas.removeEventListener('touchend',   te);
      canvas.removeEventListener('mousedown',  md);
      canvas.removeEventListener('mousemove',  mm);
      window.removeEventListener('mouseup',    onEnd);
    };
  }, [bootState]);

  // Sync club to gsRef
  useEffect(() => { if (gsRef.current) gsRef.current.club = club; }, [club]);

  // ── HOLE RESULT → ADVANCE ─────────────────────────────────────────────────
  const handleHoleNext = () => {
    const gs        = gsRef.current;
    const completed = [...holeStrokes, gs.strokes];
    setHoleStrokes(completed);
    setShowHoleResult(false);

    const nextIdx = uiHoleIdx + 1;
    if (nextIdx >= todayHoles.length) {
      setShowGameOver(true);
      const totalStrokes = completed.reduce((a, b) => a + b, 0);
      const totalPar     = todayHoles.reduce((a, h) => a + h.par, 0);
      submitDailyGolfScore({
        uid: user.uid,
        name: user.displayName || 'Player',
        photoURL: myPhotoURL || user.photoURL || null,
        totalStrokes, holeStrokes: completed, totalPar,
      }).then(() => setSubmitted(true)).catch(() => setSubmitError(true));
    } else {
      initHole(todayHoles, nextIdx);
    }
  };

  // ── LOADING ────────────────────────────────────────────────────────────────
  if (bootState === 'loading') return (
    <div className="dg-screen">
      <div className="dg-header">
        <button className="dg-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
        <h2>Daily Golf</h2>
      </div>
      <div className="dg-loading">Loading today's course…</div>
    </div>
  );

  if (bootState === 'already_played') return (
    <AlreadyPlayedScreen score={todayScore} leaderboard={leaderboard} myUid={user?.uid} onBack={() => navigate('/home')} />
  );

  // ── GAME OVER ──────────────────────────────────────────────────────────────
  if (showGameOver) {
    const total  = holeStrokes.reduce((a, b) => a + b, 0);
    const par    = todayHoles.reduce((a, h) => a + h.par, 0);
    const rel    = total - par;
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
            {submitError  && <p className="dg-save-error">Failed to save. Check connection.</p>}
            {submitted    && <p className="dg-saved">Score saved!</p>}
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
  const hole            = todayHoles[uiHoleIdx];
  const totalStrokesNow = [...holeStrokes, uiStrokes].reduce((a, b) => a + b, 0);
  const inMotion        = uiPhase === 'flying' || uiPhase === 'rolling' || uiPhase === 'aiming';

  return (
    <div className="dg-screen">
      <div className="dg-header">
        <button className="dg-back-btn" onClick={() => setShowQuit(true)}>&#8592;</button>
        <h2>Daily Golf</h2>
        <div className="dg-header-right">
          <span className="dg-hole-label">Hole {uiHoleIdx + 1}/6</span>
          <span className="dg-par-label">Par {hole?.par}</span>
        </div>
      </div>

      <div className="dg-score-strip">
        <span>Strokes: <strong>{uiStrokes}</strong></span>
        <span style={{ opacity: 0.55, fontSize: '0.8rem' }}>Total: {totalStrokesNow}</span>
        {uiPhase === 'water' && <span className="dg-penalty-tag">+1 Water</span>}
        {uiPhase === 'oob'   && <span className="dg-penalty-tag">+1 Out of Bounds</span>}
      </div>

      <div className="dg-canvas-wrap">
        <canvas
          ref={canvasRef}
          style={{ width: '100%', height: '100%', touchAction: 'none', display: 'block' }}
        />
        {uiPhase === 'idle' && uiStrokes === 0 && (
          <div className="dg-hint">Drag from the ball to aim &amp; shoot</div>
        )}
      </div>

      <div className="dg-club-bar">
        {Object.entries(CLUBS).map(([key, c]) => (
          <button
            key={key}
            className={`dg-club-btn${club === key ? ' active' : ''}`}
            style={club === key ? { borderColor: c.color, color: c.color } : {}}
            onClick={() => setClub(key)}
            disabled={inMotion}
          >
            <span className="dg-club-icon">{c.label}</span>
            <span className="dg-club-name">{key.charAt(0).toUpperCase() + key.slice(1)}</span>
          </button>
        ))}
      </div>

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
              const label = diff < -1 ? 'Eagle' : diff === -1 ? 'Birdie' : diff === 0 ? 'Par' : diff === 1 ? 'Bogey' : diff === 2 ? 'Double Bogey' : `+${diff}`;
              return <div className={`dg-score-label ${diff < 0 ? 'under' : diff === 0 ? 'even' : 'over'}`}>{label}</div>;
            })()}
            <button className="dg-btn primary" style={{ marginTop: 16 }} onClick={handleHoleNext}>
              {uiHoleIdx + 1 >= todayHoles.length ? 'See Results' : `Hole ${uiHoleIdx + 2} →`}
            </button>
          </div>
        </div>
      )}

      {showQuit && (
        <ConfirmModal
          title="Quit Game?"
          message="If you quit, you won't be able to play today's Daily Golf again."
          actions={[
            { label: 'Yes, Quit',    className: 'golf-modal-btn', onClick: () => navigate('/home') },
            { label: 'Keep Playing', className: 'golf-btn',       onClick: () => setShowQuit(false) },
          ]}
        />
      )}
    </div>
  );
}
