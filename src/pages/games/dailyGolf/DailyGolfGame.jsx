import { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../../../firebase';
import { isAdmin } from '../../../utils/admin';
import { useMyPhotoURL } from '../../../hooks/useMyPhotoURL';
import PlayerAvatar from '../../../components/PlayerAvatar';
import ConfirmModal from '../../../components/ConfirmModal';
import { HOLES } from './utils/courses';
import {
  todayDateStr, getDailyHoles,
  fetchTodayScore, submitDailyGolfScore, resetAllDailyGolfScores, listenDailyLeaderboard,
} from '../../../utils/dailyGolf';
import './css/DailyGolf.css';

// ── CONSTANTS ─────────────────────────────────────────────────────────────────

const LOGICAL_W   = 320;
const LOGICAL_H   = 580;
const Y_COMPRESS  = 0.30;   // low side-on camera angle (putt.day style)
const Z_SCALE     = 5.5;   // ball lifts visibly into the air
const PERSP       = 0.36;  // moderate perspective
const GRAVITY     = 0.12;
const BOUNCE_REST = 0.38;
const LAND_FRIC   = 0.85;
const WALL_H      = 14;
const BALL_RADIUS = 7;
const CUP_RADIUS  = 11;
const MAX_CUP_SPEED = 3.5;
const MAX_DRAG_PX   = 65;
const MAX_TRAIL     = 24;
const GREEN_FRIC    = 0.9880;   // smooth rolling on green
const FRINGE_PAD    = 18;       // px outside green radius = fringe

const CLUBS = {
  driver: { label: 'D', maxPower: 6.5, loft: 30, gFriction: 0.989, color: '#4ade80', name: 'Driver', range: 'Long' },
  iron:   { label: 'I', maxPower: 6.0, loft: 22, gFriction: 0.984, color: '#facc15', name: 'Iron',   range: 'Mid'  },
  putter: { label: 'P', maxPower: 4.0, loft:  0, gFriction: 0.975, color: '#60a5fa', name: 'Putter', range: 'Short'},
};

// ── COORDINATE TRANSFORM (world → screen, with perspective) ──────────────────

// Perspective scale factor at a given world-Y (0=far/top → narrower, LOGICAL_H=near/bottom → full)
function pscale(worldY) {
  return 1 - PERSP * (1 - Math.max(0, Math.min(LOGICAL_H, worldY)) / LOGICAL_H);
}

// World X → screen X (perspective narrows toward top)
function wsx(worldX, worldY) {
  return LOGICAL_W / 2 + (worldX - LOGICAL_W / 2) * pscale(worldY);
}

// World Y → screen Y (uniform vertical compression + z-lift)
function wsy(worldY, wz = 0) {
  return worldY * Y_COMPRESS - wz * Z_SCALE;
}

// Build a perspective trapezoid path from a world-space rect
function trapPath(ctx, wx1, wy1, wx2, wy2) {
  ctx.beginPath();
  ctx.moveTo(wsx(wx1, wy1), wsy(wy1));
  ctx.lineTo(wsx(wx2, wy1), wsy(wy1));
  ctx.lineTo(wsx(wx2, wy2), wsy(wy2));
  ctx.lineTo(wsx(wx1, wy2), wsy(wy2));
  ctx.closePath();
}

function windArrow({ dx, dy }) {
  const deg = ((Math.atan2(dy, dx) * 180 / Math.PI) + 360) % 360;
  return ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'][Math.round(deg / 45) % 8];
}

function chipClass(strokes, par) {
  const d = strokes - par;
  if (d <= -2) return 'eagle';
  if (d === -1) return 'birdie';
  if (d ===  0) return 'par';
  if (d ===  1) return 'bogey';
  return 'double';
}

function roundWord(rel) {
  if (rel <= -4) return 'Incredible!';
  if (rel === -3) return 'Amazing round!';
  if (rel === -2) return 'Great round!';
  if (rel === -1) return 'Solid round!';
  if (rel ===  0) return 'Even par!';
  if (rel ===  1) return 'Just over par';
  if (rel <=  3)  return 'Good effort!';
  return 'Keep at it!';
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
function inTrees(x, y, trees)     { return Array.isArray(trees) && trees.some(t => Math.hypot(x - t.cx, y - t.cy) < t.r); }

function getTerrainFriction(ball, hole, clubFr) {
  if (hole.green) {
    const d = Math.hypot(ball.x - hole.green.cx, ball.y - hole.green.cy);
    if (d < hole.green.r)            return Math.max(clubFr, GREEN_FRIC);
    if (d < hole.green.r + FRINGE_PAD) return Math.max(clubFr, 0.9800);
  }
  return clubFr;
}

function updateFlying(gs) {
  if (gs.hole.wind) {
    gs.vx += gs.hole.wind.dx;
    gs.vy += gs.hole.wind.dy;
  }
  gs.vz -= GRAVITY;
  gs.ball.x += gs.vx;
  gs.ball.y += gs.vy;
  gs.ball.z += gs.vz;

  gs.trail.push({ x: gs.ball.x, y: gs.ball.y, z: gs.ball.z });
  if (gs.trail.length > MAX_TRAIL) gs.trail.shift();

  if (gs.ball.z <= 0) {
    gs.ball.z = 0;
    const { x, y } = gs.ball;

    if (!inAnySegment(x, y, gs.hole.segments)) {
      if (inWater(x, y, gs.hole.water)) { gs.phase = 'water'; return; }
      if (inTrees(x, y, gs.hole.trees)) { gs.phase = 'trees'; return; }
      // Ball landed on rough — just roll from here, no penalty
    }

    // Determine landing surface modifiers
    const onGreen  = gs.hole.green && Math.hypot(x - gs.hole.green.cx, y - gs.hole.green.cy) < gs.hole.green.r;
    const onBunker = inBunker(x, y, gs.hole.bunkers);

    if (onBunker) {
      // Ball buries in sand — no bounce
      gs.vz = 0;
      gs.vx *= 0.55;
      gs.vy *= 0.55;
      gs.trail = [];
      gs.phase = 'rolling';
    } else {
      const localBounce = onGreen ? BOUNCE_REST * 0.55 : BOUNCE_REST;
      const localFric   = onGreen ? LAND_FRIC   * 0.92 : LAND_FRIC;
      if (Math.abs(gs.vz) * localBounce > 0.4) {
        gs.vz  = -gs.vz * localBounce;
        gs.vx *= localFric;
        gs.vy *= localFric;
      } else {
        gs.vz = 0;
        gs.vx *= localFric;
        gs.vy *= localFric;
        gs.trail = [];
        gs.phase = 'rolling';
      }
    }
  }
}

function updateRolling(gs) {
  const clubFr = CLUBS[gs.club].gFriction;
  const fr = getTerrainFriction(gs.ball, gs.hole, clubFr);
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
    gs.phase = 'water'; return;
  }
  if (inAnySegment(nx, ny, gs.hole.segments)) { gs.ball.x = nx; gs.ball.y = ny; return; }
  if (inAnySegment(nx, gs.ball.y, gs.hole.segments)) { gs.ball.x = nx; gs.vy = 0; return; }
  if (inAnySegment(gs.ball.x, ny, gs.hole.segments)) { gs.ball.y = ny; gs.vx = 0; return; }
  // Rolled off fairway onto rough — allow movement, no OOB penalty
  gs.ball.x = nx; gs.ball.y = ny;
}

function checkCup(gs) {
  if (gs.ball.z > 0.5) return;
  const d     = Math.hypot(gs.ball.x - gs.hole.cup.x, gs.ball.y - gs.hole.cup.y);
  const speed = Math.hypot(gs.vx, gs.vy);

  if (d < CUP_RADIUS) {
    if (speed < MAX_CUP_SPEED) {
      // Sinks in
      gs.ball = { x: gs.hole.cup.x, y: gs.hole.cup.y, z: 0 };
      gs.vx = 0; gs.vy = 0; gs.vz = 0;
      gs.phase = 'scored';
    } else if (speed < MAX_CUP_SPEED * 2.8) {
      // Lip-out: redirect tangentially around the rim
      const ang = Math.atan2(gs.ball.y - gs.hole.cup.y, gs.ball.x - gs.hole.cup.x);
      gs.ball.x = gs.hole.cup.x + Math.cos(ang) * (CUP_RADIUS + BALL_RADIUS);
      gs.ball.y = gs.hole.cup.y + Math.sin(ang) * (CUP_RADIUS + BALL_RADIUS);
      // Pick the tangent that matches the ball's current direction of travel
      const tang1 = ang + Math.PI * 0.5;
      const tang2 = ang - Math.PI * 0.5;
      const dot1  = gs.vx * Math.cos(tang1) + gs.vy * Math.sin(tang1);
      const tangent = dot1 >= 0 ? tang1 : tang2;
      const lipSpeed = speed * 0.52;
      gs.vx = Math.cos(tangent) * lipSpeed;
      gs.vy = Math.sin(tangent) * lipSpeed;
      gs.lipout = (gs.lipout || 0) + 1;  // count lip-outs for optional UI feedback
    }
    // above 2.8× MAX_CUP_SPEED: ball burns through, no interaction
  }
}

// ── CAMERA HELPER ────────────────────────────────────────────────────────────

// Compute zoom so the cup appears near the top and the ball at the bottom.
// No rotation — camera is always axis-aligned so the pseudo-3D perspective stays intact.
function computeCamera(ball, cup, ch, scale) {
  const dy = wsy(ball.y, 0) - wsy(cup.y, 0);  // vertical logical-screen distance (positive)
  const zoom = dy > 0 ? Math.min(3.0, Math.max(0.85, (ch * 0.50) / (dy * scale))) : 1;
  return { zoom };
}

// ── CANVAS DRAWING ────────────────────────────────────────────────────────────

// Draw a 3D conical tree — accepts rotation-aware screen-coord helpers
function draw3DTree(ctx, wx2, wy2, radius, rvsx, rvsy, rpscale) {
  const cx  = rvsx(wx2, wy2);
  const cy  = rvsy(wx2, wy2);
  const ps  = rpscale(wx2, wy2);
  const tw  = radius * ps * 0.95;   // base half-width
  const th  = radius * 2.0;         // tree height in screen px

  // Ground shadow
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath();
  ctx.ellipse(cx + 5, cy + 4, tw * 0.88, tw * 0.26, 0, 0, Math.PI * 2);
  ctx.fill();

  // Trunk
  ctx.fillStyle = '#6b3e18';
  ctx.beginPath();
  ctx.moveTo(cx - 5*ps, cy + 3);
  ctx.lineTo(cx + 5*ps, cy + 3);
  ctx.lineTo(cx + 4*ps, cy - th * 0.20);
  ctx.lineTo(cx - 4*ps, cy - th * 0.20);
  ctx.closePath();
  ctx.fill();

  // Bottom layer — largest, darkest
  ctx.fillStyle = '#145214';
  ctx.beginPath();
  ctx.moveTo(cx,        cy - th * 0.15);
  ctx.lineTo(cx + tw,   cy + 3);
  ctx.lineTo(cx - tw,   cy + 3);
  ctx.closePath();
  ctx.fill();

  // Middle layer
  ctx.fillStyle = '#1c721c';
  ctx.beginPath();
  ctx.moveTo(cx,           cy - th * 0.54);
  ctx.lineTo(cx + tw*0.70, cy - th * 0.12);
  ctx.lineTo(cx - tw*0.70, cy - th * 0.12);
  ctx.closePath();
  ctx.fill();

  // Top layer — lightest
  ctx.fillStyle = '#278a27';
  ctx.beginPath();
  ctx.moveTo(cx,           cy - th * 1.00);
  ctx.lineTo(cx + tw*0.40, cy - th * 0.50);
  ctx.lineTo(cx - tw*0.40, cy - th * 0.50);
  ctx.closePath();
  ctx.fill();

  // Sun highlight on top-left
  ctx.fillStyle = 'rgba(100,220,100,0.28)';
  ctx.beginPath();
  ctx.moveTo(cx,           cy - th * 0.98);
  ctx.lineTo(cx + tw*0.16, cy - th * 0.72);
  ctx.lineTo(cx - tw*0.30, cy - th * 0.70);
  ctx.closePath();
  ctx.fill();
}

function drawCanvas(canvas, gs, viewRef) {
  if (!canvas || !gs) return;
  const ctx = canvas.getContext('2d');
  const { w: cw, h: ch, scale } = viewRef.current;
  const zoom     = viewRef.current.zoom ?? 1;
  const effScale = scale * zoom;

  // ── Camera rotation helpers ───────────────────────────────────────────────
  const angle = viewRef.current.cameraAngle || 0;
  const cosA  = Math.cos(angle), sinA = Math.sin(angle);
  const pivX  = (gs.ball.x + gs.hole.cup.x) / 2;
  const pivY  = (gs.ball.y + gs.hole.cup.y) / 2;
  const rw = (wx, wy) => {
    const dx = wx - pivX, dy = wy - pivY;
    return { x: cosA * dx - sinA * dy + pivX, y: sinA * dx + cosA * dy + pivY };
  };
  const rvsx    = (wx, wy)       => { const p = rw(wx, wy); return wsx(p.x, p.y); };
  const rvsy    = (wx, wy, wz=0) => { const p = rw(wx, wy); return wsy(p.y, wz); };
  const rpscale = (wx, wy)       => { const p = rw(wx, wy); return pscale(p.y); };
  const rtrap   = (wx1, wy1, wx2, wy2) => {
    ctx.beginPath();
    ctx.moveTo(rvsx(wx1, wy1), rvsy(wx1, wy1));
    ctx.lineTo(rvsx(wx2, wy1), rvsy(wx2, wy1));
    ctx.lineTo(rvsx(wx2, wy2), rvsy(wx2, wy2));
    ctx.lineTo(rvsx(wx1, wy2), rvsy(wx1, wy2));
    ctx.closePath();
  };

  ctx.clearRect(0, 0, cw, ch);
  ctx.fillStyle = '#16103a';
  ctx.fillRect(0, 0, cw, ch);

  ctx.save();

  // Camera: centre on rotated ball+cup midpoint, ball near bottom
  const ballRot  = rw(gs.ball.x, gs.ball.y);
  const cupRot   = rw(gs.hole.cup.x, gs.hole.cup.y);
  const ballLogX = wsx(ballRot.x, ballRot.y);
  const ballLogY = wsy(ballRot.y, 0);
  const cupLogX  = wsx(cupRot.x,  cupRot.y);
  const ox = cw * 0.50 - ((ballLogX + cupLogX) / 2) * effScale;
  const oy = ch * 0.80 - ballLogY * effScale;
  ctx.translate(ox, oy);
  ctx.scale(effScale, effScale);

  // Sky above cup, dark below
  const cupLY = wsy(cupRot.y, 0);
  ctx.fillStyle = '#231654';
  ctx.fillRect(-1000, -1000, 2000, 1000 + cupLY);
  ctx.fillStyle = '#0d0a1e';
  ctx.fillRect(-1000, cupLY, 2000, 1000);

  // Painter order: sort by rotated depth (far → near)
  const depthOf = (wx, wy) => rw(wx, wy).y;
  const segsOrdered = [...gs.hole.segments].sort((a, b) => depthOf(a.x, a.y) - depthOf(b.x, b.y));
  const drawList = [];
  segsOrdered.forEach(seg => drawList.push({ type: 'seg',  depth: depthOf(seg.x, seg.y),    data: seg }));
  gs.hole.trees?.forEach(t  => drawList.push({ type: 'tree', depth: depthOf(t.cx, t.cy),     data: t   }));
  drawList.sort((a, b) => a.depth - b.depth);

  // Wall drop height in logical pixels
  const WALL_DROP = 12;

  // Water
  gs.hole.water.forEach(w => {
    const wl = w.x, wr = w.x + w.w, wt = w.y, wb = w.y + w.h;
    rtrap(wl, wt, wr, wb);
    const wg = ctx.createLinearGradient(0, rvsy(wl, wt), 0, rvsy(wl, wb));
    wg.addColorStop(0, '#2563eb'); wg.addColorStop(1, '#1e40af');
    ctx.fillStyle = wg; ctx.fill();
    ctx.strokeStyle = 'rgba(147,197,253,0.28)'; ctx.lineWidth = 1.1;
    const steps = Math.floor(w.h / 20);
    for (let i = 1; i < steps; i++) {
      const wy2 = wt + (w.h * i) / steps;
      const lx2 = rvsx(wl + 6, wy2), rx2 = rvsx(wr - 6, wy2), sy2 = rvsy(wl, wy2);
      ctx.beginPath();
      ctx.moveTo(lx2, sy2);
      ctx.bezierCurveTo(lx2+(rx2-lx2)*0.3, sy2-2, lx2+(rx2-lx2)*0.7, sy2+2, rx2, sy2);
      ctx.stroke();
    }
  });

  // Fairways + trees in painter order
  drawList.forEach(item => {
    if (item.type === 'tree') {
      draw3DTree(ctx, item.data.cx, item.data.cy, item.data.r, rvsx, rvsy, rpscale);
      return;
    }
    const seg = item.data;
    const x1 = seg.x - seg.w/2, y1 = seg.y - seg.h/2;
    const x2 = seg.x + seg.w/2, y2 = seg.y + seg.h/2;

    // Platform front wall (y2 = nearest edge)
    ctx.fillStyle = '#7B3811';
    ctx.beginPath();
    ctx.moveTo(rvsx(x1, y2), rvsy(x1, y2));
    ctx.lineTo(rvsx(x2, y2), rvsy(x2, y2));
    ctx.lineTo(rvsx(x2, y2), rvsy(x2, y2) + WALL_DROP);
    ctx.lineTo(rvsx(x1, y2), rvsy(x1, y2) + WALL_DROP);
    ctx.closePath(); ctx.fill();

    // Platform right wall (x2 edge)
    ctx.fillStyle = '#5a2508';
    ctx.beginPath();
    ctx.moveTo(rvsx(x2, y1), rvsy(x2, y1));
    ctx.lineTo(rvsx(x2, y2), rvsy(x2, y2));
    ctx.lineTo(rvsx(x2, y2), rvsy(x2, y2) + WALL_DROP);
    ctx.lineTo(rvsx(x2, y1), rvsy(x2, y1) + WALL_DROP);
    ctx.closePath(); ctx.fill();

    // Platform left wall (x1 edge)
    ctx.beginPath();
    ctx.moveTo(rvsx(x1, y1), rvsy(x1, y1));
    ctx.lineTo(rvsx(x1, y2), rvsy(x1, y2));
    ctx.lineTo(rvsx(x1, y2), rvsy(x1, y2) + WALL_DROP);
    ctx.lineTo(rvsx(x1, y1), rvsy(x1, y1) + WALL_DROP);
    ctx.closePath(); ctx.fill();

    // Rough border
    ctx.fillStyle = '#3a7022';
    rtrap(x1 - 10, y1 - 10, x2 + 10, y2 + 10); ctx.fill();

    // Fairway surface
    rtrap(x1, y1, x2, y2);
    const fy1 = rvsy(x1, y1), fy2 = rvsy(x1, y2);
    const fg = ctx.createLinearGradient(0, fy1, 0, fy2);
    fg.addColorStop(0, '#4ec44e'); fg.addColorStop(0.5, '#46b846'); fg.addColorStop(1, '#38a038');
    ctx.fillStyle = fg; ctx.fill();

    // Mow stripes (clipped)
    ctx.save();
    rtrap(x1, y1, x2, y2); ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,0.045)'; ctx.lineWidth = 12;
    const scrH  = fy2 - fy1;
    const startX = rvsx(x1, y2) - Math.abs(scrH);
    const endX   = rvsx(x2, y2) + Math.abs(scrH);
    for (let sx = startX; sx < endX; sx += 34) {
      ctx.beginPath(); ctx.moveTo(sx, fy1); ctx.lineTo(sx - scrH * 0.22, fy2); ctx.stroke();
    }
    ctx.restore();
  });

  // Bunkers
  gs.hole.bunkers.forEach(b => {
    const bcx = rvsx(b.cx, b.cy), bcy2 = rvsy(b.cx, b.cy);
    const brx = b.r * rpscale(b.cx, b.cy) * 0.96;
    const bry = b.r * Y_COMPRESS * 0.68;
    const bg = ctx.createRadialGradient(bcx-brx*0.28, bcy2-bry*0.28, 1, bcx, bcy2, Math.max(brx,bry));
    bg.addColorStop(0, '#f8e08a'); bg.addColorStop(0.6, '#d4960a'); bg.addColorStop(1, '#a06400');
    ctx.fillStyle = bg;
    ctx.beginPath(); ctx.ellipse(bcx, bcy2, brx, bry, 0, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle = 'rgba(180,130,0,0.16)';
    for (let i = 0; i < 12; i++) {
      ctx.beginPath();
      ctx.arc(bcx + Math.sin(i*1.9)*brx*0.58, bcy2 + Math.cos(i*2.3)*bry*0.58, 2, 0, Math.PI*2);
      ctx.fill();
    }
  });

  // Green + fringe
  if (gs.hole.green) {
    const { cx, cy, r } = gs.hole.green;
    const gcx = rvsx(cx, cy), gcy2 = rvsy(cx, cy);
    const grx = r * rpscale(cx, cy),              gry = r * Y_COMPRESS * 0.70;
    const frx = (r + FRINGE_PAD) * rpscale(cx, cy), fry = (r + FRINGE_PAD) * Y_COMPRESS * 0.70;
    ctx.fillStyle = '#7ee87e';
    ctx.beginPath(); ctx.ellipse(gcx, gcy2, frx, fry, 0, 0, Math.PI*2); ctx.fill();
    const gg = ctx.createRadialGradient(gcx-grx*0.22, gcy2-gry*0.22, 1, gcx, gcy2, Math.max(grx,gry)*1.1);
    gg.addColorStop(0, '#5ce880'); gg.addColorStop(0.6, '#2ac862'); gg.addColorStop(1, '#1aaa48');
    ctx.fillStyle = gg;
    ctx.beginPath(); ctx.ellipse(gcx, gcy2, grx, gry, 0, 0, Math.PI*2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.09)'; ctx.lineWidth = 2.5;
    for (let rr = 0.38; rr < 0.95; rr += 0.30) {
      ctx.beginPath(); ctx.ellipse(gcx, gcy2, grx*rr, gry*rr, 0, 0, Math.PI*2); ctx.stroke();
    }
  }

  // Cup
  const cupSX = rvsx(gs.hole.cup.x, gs.hole.cup.y);
  const cupSY = rvsy(gs.hole.cup.x, gs.hole.cup.y);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 9; ctx.fillStyle = '#020202';
  ctx.beginPath();
  ctx.ellipse(cupSX, cupSY, CUP_RADIUS*rpscale(gs.hole.cup.x,gs.hole.cup.y), CUP_RADIUS*Y_COMPRESS*0.70, 0, 0, Math.PI*2);
  ctx.fill(); ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(cupSX, cupSY-2); ctx.lineTo(cupSX, cupSY-44); ctx.stroke();
  ctx.fillStyle = '#dc2626';
  ctx.beginPath();
  ctx.moveTo(cupSX, cupSY-44); ctx.lineTo(cupSX+24, cupSY-36); ctx.lineTo(cupSX, cupSY-28);
  ctx.closePath(); ctx.fill();

  // Tee markers
  if (gs.strokes === 0 && gs.phase !== 'scored') {
    const { x: tx, y: ty } = gs.hole.tee;
    ctx.fillStyle = '#16a34a'; ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1.5;
    rtrap(tx-18, ty-9, tx+18, ty+9); ctx.fill(); ctx.stroke();
    [-9, 9].forEach(offX => {
      const px2 = rvsx(tx+offX, ty), py2 = rvsy(tx+offX, ty);
      ctx.strokeStyle = 'rgba(255,255,255,0.80)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(px2, py2+5); ctx.lineTo(px2, py2-14); ctx.stroke();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath(); ctx.arc(px2, py2-14, 3.5, 0, Math.PI*2); ctx.fill();
    });
  }

  // Distance to cup
  if ((gs.phase === 'idle' || gs.phase === 'aiming') && gs.phase !== 'scored') {
    const ballGX = rvsx(gs.ball.x, gs.ball.y);
    const ballGY = rvsy(gs.ball.x, gs.ball.y, 0);
    const wDist  = Math.hypot(gs.ball.x - gs.hole.cup.x, gs.ball.y - gs.hole.cup.y);
    const yds    = Math.round(wDist * 0.85);
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.10)'; ctx.lineWidth = 1; ctx.setLineDash([5,10]);
    ctx.beginPath(); ctx.moveTo(ballGX, ballGY); ctx.lineTo(cupSX, cupSY); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,255,255,0.50)'; ctx.font = 'bold 11px system-ui,sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(`${yds}`, (ballGX+cupSX)/2, (ballGY+cupSY)/2-7);
    ctx.restore();
  }

  // Aim arc + direction line
  if (gs.phase === 'aiming' && gs.drag) {
    const bsx  = rvsx(gs.ball.x, gs.ball.y);
    const bsy2 = rvsy(gs.ball.x, gs.ball.y, gs.ball.z);
    const dsx  = rvsx(gs.drag.current.x, gs.drag.current.y);
    const dsy2 = rvsy(gs.drag.current.x, gs.drag.current.y);
    const sDist = Math.hypot(bsx-dsx, bsy2-dsy2);
    const pow   = Math.min(sDist, MAX_DRAG_PX) / MAX_DRAG_PX;
    if (sDist > 3) {
      const shotAng = Math.atan2(bsy2-dsy2, bsx-dsx);
      const arcR = 26;
      ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(bsx, bsy2, arcR, 0, Math.PI*2); ctx.stroke();
      const r = Math.round(Math.min(1,pow*2)*255);
      const g2 = Math.round(Math.max(0,1-(pow-0.5)*2)*220);
      ctx.strokeStyle = `rgba(${r},${g2},30,0.92)`; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(bsx, bsy2, arcR, -Math.PI/2, -Math.PI/2+pow*Math.PI*2); ctx.stroke();
      ctx.lineCap = 'butt';
      ctx.strokeStyle = `rgba(255,255,255,${0.35+pow*0.45})`; ctx.lineWidth = 2; ctx.setLineDash([5,7]);
      const ls = arcR+6;
      ctx.beginPath();
      ctx.moveTo(bsx+Math.cos(shotAng)*ls, bsy2+Math.sin(shotAng)*ls);
      ctx.lineTo(bsx+Math.cos(shotAng)*(ls+pow*65), bsy2+Math.sin(shotAng)*(ls+pow*65));
      ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.beginPath(); ctx.arc(dsx, dsy2, 13, 0, Math.PI*2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.38)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(dsx, dsy2, 13, 0, Math.PI*2); ctx.stroke();
    }
  }

  // Flight trail
  gs.trail.forEach((pt, i) => {
    ctx.fillStyle = `rgba(255,255,255,${(i/gs.trail.length)*0.50})`;
    ctx.beginPath(); ctx.arc(rvsx(pt.x,pt.y), rvsy(pt.x,pt.y,pt.z), BALL_RADIUS*0.30, 0, Math.PI*2); ctx.fill();
  });

  // Ball
  if (gs.phase !== 'scored') {
    const bsx  = rvsx(gs.ball.x, gs.ball.y);
    const bsy2 = rvsy(gs.ball.x, gs.ball.y, gs.ball.z);
    const gndY = rvsy(gs.ball.x, gs.ball.y, 0);
    if (gs.ball.z > 0.5) {
      ctx.strokeStyle = 'rgba(0,0,0,0.30)'; ctx.lineWidth = 1.5; ctx.setLineDash([3,3]);
      ctx.beginPath(); ctx.moveTo(bsx, gndY); ctx.lineTo(bsx, bsy2); ctx.stroke(); ctx.setLineDash([]);
    }
    const shA = Math.max(0.05, 0.30*(1-Math.min(gs.ball.z,40)/40));
    ctx.fillStyle = `rgba(0,0,0,${shA})`;
    ctx.beginPath(); ctx.ellipse(bsx+2, gndY+3, BALL_RADIUS*0.9, BALL_RADIUS*0.35*Y_COMPRESS, 0, 0, Math.PI*2); ctx.fill();
    const br  = BALL_RADIUS + gs.ball.z*0.05;
    const bgl = ctx.createRadialGradient(bsx-br*0.30, bsy2-br*0.35, 0.5, bsx, bsy2, br);
    bgl.addColorStop(0,'#ffffff'); bgl.addColorStop(0.55,'#ececec'); bgl.addColorStop(1,'#aaaaaa');
    ctx.fillStyle = bgl; ctx.beginPath(); ctx.arc(bsx, bsy2, br, 0, Math.PI*2); ctx.fill();
  } else {
    ctx.globalAlpha = 0.40; ctx.fillStyle = '#ccc';
    ctx.beginPath(); ctx.arc(cupSX, cupSY, BALL_RADIUS*0.5, 0, Math.PI*2); ctx.fill();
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

function AlreadyPlayedScreen({ score, leaderboard, myUid, onBack, onAdminReset }) {
  const rel    = score.scoreToPar;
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
          {onAdminReset && (
            <button className="dg-btn" style={{ marginTop: 12, background: 'rgba(239,68,68,0.18)', color: '#f87171', border: '1px solid rgba(239,68,68,0.3)' }} onClick={onAdminReset}>
              Admin: Reset &amp; Replay
            </button>
          )}
        </div>
        <div className="golf-section-label" style={{ marginBottom: 8 }}>Today's Leaderboard</div>
        <Leaderboard entries={leaderboard} myUid={myUid} />
      </div>
    </div>
  );
}

// ── PROGRESS SAVE / RESTORE ───────────────────────────────────────────────────

function saveProgress(date, holeIdx, holeStrokes) {
  try { localStorage.setItem(`dg_save_${date}`, JSON.stringify({ holeIdx, holeStrokes })); } catch {}
}
function loadProgress(date) {
  try { const v = localStorage.getItem(`dg_save_${date}`); return v ? JSON.parse(v) : null; } catch { return null; }
}
function clearProgress(date) {
  try { localStorage.removeItem(`dg_save_${date}`); } catch {}
}

// ── MAIN GAME ─────────────────────────────────────────────────────────────────

export default function DailyGolfGame() {
  const navigate = useNavigate();
  const user     = auth.currentUser;
  const [myPhotoURL] = useMyPhotoURL(user?.uid);
  const admin    = isAdmin(user);

  const [bootState, setBootState]   = useState('loading');
  const [todayScore, setTodayScore] = useState(null);
  const [todayHoles, setTodayHoles] = useState([]);

  const [uiStrokes, setUiStrokes] = useState(0);
  const [uiHoleIdx, setUiHoleIdx] = useState(0);
  const [uiPhase,   setUiPhase]   = useState('idle');
  const [club,      setClub]      = useState('iron');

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
  const dateStr          = useRef(todayDateStr());
  const courseVersionRef = useRef(0);

  // ── BOOT ───────────────────────────────────────────────────────────────────
  useEffect(() => {
    const holes = getDailyHoles(dateStr.current, HOLES).slice(0, 3);
    setTodayHoles(holes);
    fetchTodayScore(user?.uid).then(score => {
      if (score) {
        setTodayScore(score);
        setBootState('already_played');
      } else {
        const saved = loadProgress(dateStr.current);
        if (saved && saved.holeIdx < holes.length) {
          setHoleStrokes(saved.holeStrokes);
          initHole(holes, saved.holeIdx);
        } else {
          initHole(holes, 0);
        }
        setBootState('done');
      }
    });
  }, []);

  useEffect(() => {
    if (bootState !== 'already_played' && !showGameOver) return;
    return listenDailyLeaderboard(dateStr.current, setLeaderboard);
  }, [bootState, showGameOver]);

  // ── INIT HOLE ──────────────────────────────────────────────────────────────
  const initHole = useCallback((holes, idx) => {
    const hole = holes[idx];
    const defaultClub = hole.par >= 4 ? 'driver' : 'iron';
    gsRef.current = {
      ball:     { ...hole.tee, z: 0 },
      vx: 0, vy: 0, vz: 0,
      trail:    [],
      phase:    'idle',
      drag:     null,
      prevBall: { ...hole.tee, z: 0 },
      strokes:  0,
      hole,
      club:     defaultClub,
      lipout:   0,
      needsCameraReset: true,
    };
    setUiStrokes(0);
    setUiHoleIdx(idx);
    setUiPhase('idle');
    setClub(defaultClub);
  }, []);

  // ── ADMIN RESET ────────────────────────────────────────────────────────────
  const handleAdminReset = useCallback(async () => {
    if (!user) return;
    await resetAllDailyGolfScores();
    courseVersionRef.current += 1;
    const newSeed  = `${dateStr.current}_v${courseVersionRef.current}`;
    const newHoles = getDailyHoles(newSeed, HOLES).slice(0, 3);
    setTodayHoles(newHoles);
    setHoleStrokes([]);
    setShowGameOver(false);
    setShowHoleResult(false);
    setSubmitted(false);
    setSubmitError(false);
    initHole(newHoles, 0);
    setBootState('done');
  }, [user, initHole]);

  // ── CANVAS RESIZE ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (bootState !== 'done') return;
    const resize = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr   = window.devicePixelRatio || 1;
      const cw    = canvas.offsetWidth  * dpr;
      const ch    = canvas.offsetHeight * dpr;
      canvas.width  = cw;
      canvas.height = ch;
      const scale = Math.min(cw / LOGICAL_W, ch / (LOGICAL_H * Y_COMPRESS));
      const gs = gsRef.current;
      let zoom = viewRef.current?.zoom ?? 1;
      if (gs && !gs.needsCameraReset) {
        zoom = computeCamera(gs.ball, gs.hole.cup, ch, scale).zoom;
      }
      viewRef.current = { w: cw, h: ch, scale, zoom };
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

          if (gs.phase === 'water' || gs.phase === 'trees') {
            gs.strokes += 1;
            setUiStrokes(gs.strokes);
            gs.ball  = { ...gs.prevBall, z: 0 };
            gs.vx = 0; gs.vy = 0; gs.vz = 0;
            gs.trail = [];
            const stuck = gs.phase;
            setTimeout(() => {
              if (gsRef.current?.phase === stuck) {
                gsRef.current.phase = 'idle';
                setUiPhase('idle');
                const { h: ch, scale } = viewRef.current;
                if (ch && scale) {
                  const b = gsRef.current.ball, cup = gsRef.current.hole.cup;
                  viewRef.current.targetZoom = computeCamera(b, cup, ch, scale).zoom;
                }
                viewRef.current.targetCameraAngle = 0;
              }
            }, 900);
          }

        }

        // Instant camera reset at hole start (no animation)
        if (gs.needsCameraReset) {
          gs.needsCameraReset = false;
          viewRef.current.cameraAngle = 0;
          delete viewRef.current.targetCameraAngle;
          const { h: ch, scale } = viewRef.current;
          if (ch && scale) {
            viewRef.current.zoom = computeCamera(gs.ball, gs.hole.cup, ch, scale).zoom;
            delete viewRef.current.targetZoom;
          }
        }

        // Auto-zoom during flight to keep ball + cup in frame (idle zoom left to user)
        if (gs.phase === 'flying' || gs.phase === 'rolling') {
          const { h: ch, scale } = viewRef.current;
          if (ch && scale) {
            viewRef.current.targetZoom = computeCamera(gs.ball, gs.hole.cup, ch, scale).zoom;
          }
        }

        // Smooth zoom lerp
        if (viewRef.current.targetZoom !== undefined) {
          const diff = viewRef.current.targetZoom - viewRef.current.zoom;
          if (Math.abs(diff) < 0.002) {
            viewRef.current.zoom = viewRef.current.targetZoom;
            delete viewRef.current.targetZoom;
          } else {
            viewRef.current.zoom += diff * 0.09;
          }
        }

        // Smooth camera angle lerp (animates back to 0 after each shot)
        const tca = viewRef.current.targetCameraAngle;
        if (tca !== undefined) {
          const diff = tca - (viewRef.current.cameraAngle || 0);
          if (Math.abs(diff) < 0.002) {
            viewRef.current.cameraAngle = tca;
            delete viewRef.current.targetCameraAngle;
          } else {
            viewRef.current.cameraAngle = (viewRef.current.cameraAngle || 0) + diff * 0.10;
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

    // Convert client touch/mouse → world coordinates (inverse of perspective + rotation transform)
    const toWorld = (clientX, clientY) => {
      const rect = canvas.getBoundingClientRect();
      const px   = (clientX - rect.left) * (canvas.width  / rect.width);
      const py   = (clientY - rect.top)  * (canvas.height / rect.height);
      const { w: cw, h: ch, scale } = viewRef.current;
      const effScale = scale * (viewRef.current.zoom ?? 1);
      const gs0  = gsRef.current;
      const angle = viewRef.current.cameraAngle || 0;
      const cosA = Math.cos(angle), sinA = Math.sin(angle);
      const pivX  = (gs0.ball.x + gs0.hole.cup.x) / 2;
      const pivY  = (gs0.ball.y + gs0.hole.cup.y) / 2;
      const bRot  = { x: cosA*(gs0.ball.x-pivX) - sinA*(gs0.ball.y-pivY) + pivX,
                      y: sinA*(gs0.ball.x-pivX) + cosA*(gs0.ball.y-pivY) + pivY };
      const cRot  = { x: cosA*(gs0.hole.cup.x-pivX) - sinA*(gs0.hole.cup.y-pivY) + pivX,
                      y: sinA*(gs0.hole.cup.x-pivX) + cosA*(gs0.hole.cup.y-pivY) + pivY };
      const ballLogX = wsx(bRot.x, bRot.y);
      const ballLogY = wsy(bRot.y, 0);
      const cupLogX  = wsx(cRot.x, cRot.y);
      const ox = cw * 0.50 - ((ballLogX + cupLogX) / 2) * effScale;
      const oy = ch * 0.80 - ballLogY * effScale;
      const lx = (px - ox) / effScale;
      const ly = (py - oy) / effScale;
      const worldY  = ly / Y_COMPRESS;
      const t       = Math.max(0, Math.min(1, worldY / LOGICAL_H));
      const xFactor = 1 - PERSP * (1 - t);
      const worldXR = LOGICAL_W / 2 + (lx - LOGICAL_W / 2) / xFactor;
      // Un-rotate from camera space back to world space
      const dx = worldXR - pivX, dy = worldY - pivY;
      return { x: cosA*dx + sinA*dy + pivX, y: -sinA*dx + cosA*dy + pivY };
    };

    const canvasPx = (clientX, clientY) => {
      const rect = canvas.getBoundingClientRect();
      return {
        px: (clientX - rect.left) * (canvas.width  / rect.width),
        py: (clientY - rect.top)  * (canvas.height / rect.height),
      };
    };

    const touchDist = (touches) =>
      Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);

    // ── Aim ──────────────────────────────────────────────────────────────────
    const tryAimStart = (cx, cy) => {
      const gs = gsRef.current;
      if (!gs || gs.phase !== 'idle') return false;
      const wp = toWorld(cx, cy);
      if (Math.hypot(wp.x - gs.ball.x, wp.y - gs.ball.y) < 55) {
        gs.drag = { current: wp };
        gs.phase = 'aiming';
        setUiPhase('aiming');
        return true;
      }
      return false;
    };

    const aimMove = (cx, cy) => {
      const gs = gsRef.current;
      if (!gs || gs.phase !== 'aiming') return;
      gs.drag.current = toWorld(cx, cy);
    };

    const aimEnd = () => {
      const gs = gsRef.current;
      if (!gs || gs.phase !== 'aiming') return;

      const dx_w = gs.ball.x - gs.drag.current.x;
      const dy_w = gs.ball.y - gs.drag.current.y;
      const bScrX = wsx(gs.ball.x,         gs.ball.y);
      const bScrY = wsy(gs.ball.y,         0);
      const dScrX = wsx(gs.drag.current.x, gs.drag.current.y);
      const dScrY = wsy(gs.drag.current.y, 0);
      const rawDist = Math.hypot(bScrX - dScrX, bScrY - dScrY);

      if (rawDist < 5) { gs.phase = 'idle'; gs.drag = null; setUiPhase('idle'); return; }

      const angle   = Math.atan2(dy_w, dx_w);
      const clamped = Math.min(rawDist, MAX_DRAG_PX);
      const power   = (clamped / MAX_DRAG_PX) * CLUBS[gs.club].maxPower;
      const loftRad = CLUBS[gs.club].loft * Math.PI / 180;
      const hSpeed  = power * Math.cos(loftRad);
      const initVz  = power * Math.sin(loftRad);

      gs.vx = Math.cos(angle) * hSpeed;
      gs.vy = Math.sin(angle) * hSpeed;
      gs.vz = initVz;
      gs.prevBall = { ...gs.ball };
      gs.strokes += 1;
      setUiStrokes(gs.strokes);
      gs.trail  = [];
      gs.lipout = 0;
      gs.phase  = initVz > 0.01 ? 'flying' : 'rolling';
      gs.drag   = null;
      setUiPhase(gs.phase);

      // Animate rotation back to 0 so ball + cup re-centre after the shot
      viewRef.current.targetCameraAngle = 0;
    };

    // ── Rotate (drag anywhere that isn't the ball) ────────────────────────────
    const rotateStart = (cx, cy) => {
      const gs = gsRef.current;
      if (!gs || gs.phase !== 'idle') return;
      const { px } = canvasPx(cx, cy);
      viewRef.current.isRotating       = true;
      viewRef.current.rotateStartPx    = px;
      viewRef.current.rotateStartAngle = viewRef.current.cameraAngle || 0;
    };

    const rotateMove = (cx, cy) => {
      if (!viewRef.current.isRotating) return;
      const { px } = canvasPx(cx, cy);
      const { w: cw } = viewRef.current;
      const delta = (px - viewRef.current.rotateStartPx) / cw * 2;
      viewRef.current.cameraAngle = Math.max(-1.1, Math.min(1.1, viewRef.current.rotateStartAngle + delta));
      delete viewRef.current.targetCameraAngle;
    };

    const rotateEnd = () => { viewRef.current.isRotating = false; };

    // ── Touch events ──────────────────────────────────────────────────────────
    const ts = e => {
      e.preventDefault();
      if (e.touches.length === 2) {
        viewRef.current.isPinching     = true;
        viewRef.current.isRotating     = false;
        viewRef.current.pinchStartDist = touchDist(e.touches);
        viewRef.current.pinchStartZoom = viewRef.current.zoom ?? 1;
        const gs = gsRef.current;
        if (gs?.phase === 'aiming') { gs.phase = 'idle'; gs.drag = null; setUiPhase('idle'); }
      } else if (e.touches.length === 1) {
        viewRef.current.isPinching = false;
        if (!tryAimStart(e.touches[0].clientX, e.touches[0].clientY))
          rotateStart(e.touches[0].clientX, e.touches[0].clientY);
      }
    };

    const tm = e => {
      e.preventDefault();
      if (e.touches.length === 2 && viewRef.current.isPinching) {
        const ratio = touchDist(e.touches) / viewRef.current.pinchStartDist;
        viewRef.current.zoom = Math.max(0.7, Math.min(3.5, viewRef.current.pinchStartZoom * ratio));
        delete viewRef.current.targetZoom;
      } else if (e.touches.length === 1) {
        aimMove(e.touches[0].clientX, e.touches[0].clientY);
        rotateMove(e.touches[0].clientX, e.touches[0].clientY);
      }
    };

    const te = e => {
      e.preventDefault();
      if (e.touches.length === 0) {
        viewRef.current.isPinching = false;
        rotateEnd();
        aimEnd();
      }
    };

    // ── Mouse events ──────────────────────────────────────────────────────────
    const md = e => {
      if (!tryAimStart(e.clientX, e.clientY))
        rotateStart(e.clientX, e.clientY);
    };
    const mm = e => { aimMove(e.clientX, e.clientY); rotateMove(e.clientX, e.clientY); };
    const mu = () => { rotateEnd(); aimEnd(); };

    // ── Scroll-wheel zoom (desktop) ────────────────────────────────────────────
    const onWheel = e => {
      e.preventDefault();
      const factor = e.deltaY > 0 ? 0.92 : 1.08;
      viewRef.current.zoom = Math.max(0.7, Math.min(3.5, (viewRef.current.zoom ?? 1) * factor));
      delete viewRef.current.targetZoom;
    };

    canvas.addEventListener('touchstart', ts, { passive: false });
    canvas.addEventListener('touchmove',  tm, { passive: false });
    canvas.addEventListener('touchend',   te, { passive: false });
    canvas.addEventListener('mousedown',  md);
    canvas.addEventListener('mousemove',  mm);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('mouseup', mu);
    return () => {
      canvas.removeEventListener('touchstart', ts);
      canvas.removeEventListener('touchmove',  tm);
      canvas.removeEventListener('touchend',   te);
      canvas.removeEventListener('mousedown',  md);
      canvas.removeEventListener('mousemove',  mm);
      canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('mouseup', mu);
    };
  }, [bootState]);

  useEffect(() => { if (gsRef.current) gsRef.current.club = club; }, [club]);

  // ── HOLE RESULT → ADVANCE ─────────────────────────────────────────────────
  const handleHoleNext = () => {
    const gs        = gsRef.current;
    const completed = [...holeStrokes, gs.strokes];
    setHoleStrokes(completed);
    setShowHoleResult(false);

    const nextIdx = uiHoleIdx + 1;
    if (nextIdx >= todayHoles.length) {
      clearProgress(dateStr.current);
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
      saveProgress(dateStr.current, nextIdx, completed);
      initHole(todayHoles, nextIdx);
    }
  };

  // ── SCREENS ────────────────────────────────────────────────────────────────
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
    <AlreadyPlayedScreen
      score={todayScore}
      leaderboard={leaderboard}
      myUid={user?.uid}
      onBack={() => navigate('/home')}
      onAdminReset={admin ? handleAdminReset : null}
    />
  );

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
            <div className="dg-result-title">Course Complete</div>
            <div className={`dg-big-score ${rel < 0 ? 'under' : rel === 0 ? 'even' : 'over'}`}>{relStr}</div>
            <div className="dg-big-rel">{total} strokes · par {par}</div>
            <div className="dg-celebration-word">{roundWord(rel)}</div>
            <div className="dg-hole-scores">
              {holeStrokes.map((s, i) => {
                const holePar = todayHoles[i]?.par ?? 3;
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
            {!submitted && !submitError && <p className="dg-saving">Saving score…</p>}
            {submitError && <p className="dg-save-error">Failed to save. Check connection.</p>}
            {submitted   && <p className="dg-saved">Score saved!</p>}
            <p className="dg-comeback">New course tomorrow at midnight CT</p>
            <button className="dg-btn primary" style={{ marginTop: 12 }} onClick={() => navigate('/home')}>Home</button>
            {admin && (
              <button className="dg-btn" style={{ marginTop: 8, background: 'rgba(239,68,68,0.18)', color: '#f87171', border: '1px solid rgba(239,68,68,0.3)' }} onClick={handleAdminReset}>
                Admin: Reset &amp; Replay
              </button>
            )}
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
        <div className="dg-header-title">
          <span className="dg-header-game">Daily Golf</span>
          <span className="dg-header-holename">{hole?.name || ''}</span>
        </div>
        <div className="dg-header-right">
          <span className="dg-hole-label">Hole {uiHoleIdx + 1}/{todayHoles.length}</span>
          <span className="dg-par-label">Par {hole?.par}</span>
        </div>
      </div>

      {(() => {
        const completedPar     = todayHoles.slice(0, uiHoleIdx).reduce((a, h) => a + h.par, 0);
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
            <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
              {hole?.wind && <span className="dg-wind-lbl">{windArrow(hole.wind)} {hole.wind.label}</span>}
              {uiPhase === 'water' && <span className="dg-penalty-tag">+1 Water</span>}
              {uiPhase === 'trees' && <span className="dg-penalty-tag">+1 Trees</span>}
            </div>
          </div>
        );
      })()}

      <div className="dg-canvas-wrap">
        <canvas
          ref={canvasRef}
          style={{ width: '100%', height: '100%', touchAction: 'none', display: 'block' }}
        />
        {uiPhase === 'idle' && (
          <button
            className="dg-cam-reset-btn"
            onMouseDown={e => e.stopPropagation()}
            onClick={() => {
              viewRef.current.targetCameraAngle = 0;
              const gs = gsRef.current;
              if (gs) {
                const { h: ch, scale } = viewRef.current;
                if (ch && scale)
                  viewRef.current.targetZoom = computeCamera(gs.ball, gs.hole.cup, ch, scale).zoom;
              }
            }}
            title="Reset camera"
          >
            &#8982;
          </button>
        )}
        {uiPhase === 'idle' && uiStrokes === 0 && (
          <div className="dg-hint">Drag ball to aim · Drag elsewhere to rotate</div>
        )}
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
        const label = diff <= -2 ? 'Eagle' : diff === -1 ? 'Birdie' : diff === 0 ? 'Par'
                    : diff === 1 ? 'Bogey' : diff === 2 ? 'Double Bogey' : `+${diff}`;
        const cls   = diff < 0 ? 'under' : diff === 0 ? 'even' : 'over';
        return (
          <div className="dg-modal-overlay">
            <div className="dg-modal">
              <div className="dg-modal-hole-tag">Hole {uiHoleIdx + 1} · Par {hole.par}</div>
              <h3 className="dg-modal-hole-name">{hole.name}</h3>
              <div className={`dg-strokes-big ${cls}`}>{uiStrokes}</div>
              <div className={`dg-score-label ${cls}`}>{label}</div>
              <button className="dg-btn primary" style={{ marginTop: 20 }} onClick={handleHoleNext}>
                {uiHoleIdx + 1 >= todayHoles.length ? 'See Results' : `Next: Hole ${uiHoleIdx + 2} →`}
              </button>
            </div>
          </div>
        );
      })()}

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
