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
const Y_COMPRESS  = 0.58;   // vertical compression creates tilt angle
const Z_SCALE     = 4.2;   // ball lift per z-unit
const PERSP       = 0.26;  // perspective X narrowing toward horizon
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
  driver: { label: 'D', maxPower: 6.5, loft: 30, gFriction: 0.989, color: '#4ade80', name: 'Driver' },
  iron:   { label: 'I', maxPower: 6.0, loft: 22, gFriction: 0.984, color: '#facc15', name: 'Iron'   },
  putter: { label: 'P', maxPower: 4.0, loft:  0, gFriction: 0.975, color: '#60a5fa', name: 'Putter' },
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
      if (inWater(x, y, gs.hole.water))      { gs.phase = 'water'; return; }
      if (inTrees(x, y, gs.hole.trees))      { gs.phase = 'trees'; return; }
      gs.phase = 'oob';
      return;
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
  gs.phase = 'oob';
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

// ── CANVAS DRAWING ────────────────────────────────────────────────────────────

function drawCanvas(canvas, gs, viewRef) {
  if (!canvas || !gs) return;
  const ctx = canvas.getContext('2d');
  const { w: cw, h: ch, scale, ox, oy } = viewRef.current;
  ctx.clearRect(0, 0, cw, ch);

  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);

  // ── Background rough / ground ─────────────────────────────────────────────
  const bgGrad = ctx.createLinearGradient(0, 0, 0, LOGICAL_H * Y_COMPRESS);
  bgGrad.addColorStop(0.0,  '#0c1f0c');
  bgGrad.addColorStop(0.12, '#152b15');
  bgGrad.addColorStop(1.0,  '#1e3a1e');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(-ox / scale, -oy / scale, cw / scale, ch / scale);

  const segsOrdered = [...gs.hole.segments].sort((a, b) => a.y - b.y);

  // ── Trees (far → near order, included in segsOrdered implicitly at this layer) ──
  gs.hole.trees?.forEach(t => {
    const tcx = wsx(t.cx, t.cy);
    const tcy2 = wsy(t.cy);
    const trx = t.r * pscale(t.cy);
    const try2 = t.r * Y_COMPRESS * 0.78;

    // Drop shadow
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.ellipse(tcx + 5, tcy2 + 6, trx * 0.88, try2 * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    // Forest floor
    ctx.fillStyle = '#14532d';
    ctx.beginPath();
    ctx.ellipse(tcx, tcy2, trx, try2, 0, 0, Math.PI * 2);
    ctx.fill();
    // Mid canopy
    ctx.fillStyle = '#166534';
    ctx.beginPath();
    ctx.ellipse(tcx - trx * 0.14, tcy2 - try2 * 0.24, trx * 0.70, try2 * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();
    // Highlight
    ctx.fillStyle = 'rgba(74,222,128,0.17)';
    ctx.beginPath();
    ctx.ellipse(tcx - trx * 0.30, tcy2 - try2 * 0.40, trx * 0.30, try2 * 0.26, 0, 0, Math.PI * 2);
    ctx.fill();
  });

  // ── Water hazards ─────────────────────────────────────────────────────────
  gs.hole.water.forEach(w => {
    const wl = w.x, wr = w.x + w.w, wt = w.y, wb = w.y + w.h;
    trapPath(ctx, wl, wt, wr, wb);
    const wg = ctx.createLinearGradient(wsx(wl, wt), wsy(wt), wsx(wl, wb), wsy(wb));
    wg.addColorStop(0, '#1d4ed8');
    wg.addColorStop(1, '#1e40af');
    ctx.fillStyle = wg;
    ctx.fill();
    // Wave lines
    ctx.strokeStyle = 'rgba(147,197,253,0.22)';
    ctx.lineWidth = 1.2;
    const steps = Math.floor(w.h / 22);
    for (let i = 1; i < steps; i++) {
      const wy2 = wt + (w.h * i) / steps;
      const lx  = wsx(wl + 6, wy2);
      const rx  = wsx(wr - 6, wy2);
      const sy2 = wsy(wy2);
      ctx.beginPath();
      ctx.moveTo(lx, sy2);
      ctx.bezierCurveTo(lx + (rx - lx) * 0.33, sy2 - 3, lx + (rx - lx) * 0.66, sy2 + 3, rx, sy2);
      ctx.stroke();
    }
  });

  // ── Rough fringe pad (slightly wider than fairway, drawn first) ───────────
  const ROUGH_PAD = 12;
  segsOrdered.forEach(seg => {
    const x1 = seg.x - seg.w / 2 - ROUGH_PAD;
    const y1 = seg.y - seg.h / 2 - ROUGH_PAD;
    const x2 = seg.x + seg.w / 2 + ROUGH_PAD;
    const y2 = seg.y + seg.h / 2 + ROUGH_PAD;
    ctx.fillStyle = '#1e4d1e';
    trapPath(ctx, x1, y1, x2, y2);
    ctx.fill();
  });

  // ── Fairway segments ──────────────────────────────────────────────────────
  segsOrdered.forEach(seg => {
    const x1 = seg.x - seg.w / 2, y1 = seg.y - seg.h / 2;
    const x2 = seg.x + seg.w / 2, y2 = seg.y + seg.h / 2;

    trapPath(ctx, x1, y1, x2, y2);
    const fg = ctx.createLinearGradient(wsx(x1, y1), wsy(y1), wsx(x1, y2), wsy(y2));
    fg.addColorStop(0.0, '#3db83d');
    fg.addColorStop(0.5, '#38a838');
    fg.addColorStop(1.0, '#2d962d');
    ctx.fillStyle = fg;
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.12)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Diagonal mow stripes (clipped to trapezoid)
    ctx.save();
    trapPath(ctx, x1, y1, x2, y2);
    ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,0.038)';
    ctx.lineWidth = 10;
    const scrH = wsy(y2) - wsy(y1);
    const minSX = wsx(x1, y2) - Math.abs(scrH);
    const maxSX = wsx(x2, y2) + Math.abs(scrH);
    for (let s = minSX; s < maxSX; s += 30) {
      ctx.beginPath();
      ctx.moveTo(s, wsy(y1));
      ctx.lineTo(s - scrH * 0.35, wsy(y2));
      ctx.stroke();
    }
    ctx.restore();

    // Organic grass edge tufts along the sides (purely decorative)
    ctx.fillStyle = 'rgba(52,160,52,0.55)';
    const tufts = Math.floor(seg.h / 28);
    for (let i = 0; i <= tufts; i++) {
      const wy2 = y1 + (seg.h * i) / tufts;
      const edgeL = wsx(x1, wy2);
      const edgeR = wsx(x2, wy2);
      const ey    = wsy(wy2);
      const size  = 3.5 + Math.sin(i * 2.3 + seg.x) * 1.5;
      ctx.beginPath();
      ctx.arc(edgeL - size * 0.4, ey, size * 0.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(edgeR + size * 0.4, ey, size * 0.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Front (near) wall — 3-D depth face
    const wbL = wsx(x1 + 3, y2), wbR = wsx(x2 - 3, y2), wby = wsy(y2);
    ctx.fillStyle = '#1a6a1a';
    ctx.beginPath();
    ctx.moveTo(wbL, wby);
    ctx.lineTo(wbR, wby);
    ctx.lineTo(wbR, wby + WALL_H);
    ctx.lineTo(wbL, wby + WALL_H);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(wbL, wby + WALL_H - 3, wbR - wbL, 3);
  });

  // ── Bunkers ───────────────────────────────────────────────────────────────
  gs.hole.bunkers.forEach(b => {
    const bcx = wsx(b.cx, b.cy);
    const bcy2 = wsy(b.cy);
    const brx = b.r * pscale(b.cy);
    const bry = b.r * Y_COMPRESS * 0.76;

    const bg = ctx.createRadialGradient(bcx - brx * 0.25, bcy2 - bry * 0.3, 2, bcx, bcy2, Math.max(brx, bry));
    bg.addColorStop(0, '#fde68a');
    bg.addColorStop(0.7, '#d97706');
    bg.addColorStop(1, '#b45309');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.ellipse(bcx, bcy2, brx, bry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(161,120,0,0.16)';
    for (let i = 0; i < 14; i++) {
      const ddx = (Math.sin(i * 1.9) * brx * 0.62) | 0;
      const ddy = (Math.cos(i * 2.3) * bry * 0.62) | 0;
      ctx.beginPath();
      ctx.arc(bcx + ddx, bcy2 + ddy, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  // ── Green + fringe ────────────────────────────────────────────────────────
  if (gs.hole.green) {
    const { cx, cy, r } = gs.hole.green;
    const gcx = wsx(cx, cy);
    const gcy2 = wsy(cy);
    const grx = r * pscale(cy);
    const gry = r * Y_COMPRESS * 0.80;
    const frx = (r + FRINGE_PAD) * pscale(cy);
    const fry = (r + FRINGE_PAD) * Y_COMPRESS * 0.80;

    ctx.fillStyle = '#86efac';
    ctx.beginPath();
    ctx.ellipse(gcx, gcy2, frx, fry, 0, 0, Math.PI * 2);
    ctx.fill();

    const gg = ctx.createRadialGradient(gcx - grx * 0.2, gcy2 - gry * 0.2, 2, gcx, gcy2, Math.max(grx, gry) * 1.1);
    gg.addColorStop(0, '#4ade80');
    gg.addColorStop(0.6, '#22c55e');
    gg.addColorStop(1, '#16a34a');
    ctx.fillStyle = gg;
    ctx.beginPath();
    ctx.ellipse(gcx, gcy2, grx, gry, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 3;
    for (let rr = 0.35; rr < 1; rr += 0.32) {
      ctx.beginPath();
      ctx.ellipse(gcx, gcy2, grx * rr, gry * rr, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // ── Cup ───────────────────────────────────────────────────────────────────
  const cupSX = wsx(gs.hole.cup.x, gs.hole.cup.y);
  const cupSY = wsy(gs.hole.cup.y);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.9)';
  ctx.shadowBlur  = 8;
  ctx.fillStyle   = '#030303';
  ctx.beginPath();
  ctx.ellipse(cupSX, cupSY, CUP_RADIUS * pscale(gs.hole.cup.y), CUP_RADIUS * Y_COMPRESS * 0.80, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.lineWidth   = 1.8;
  ctx.lineCap     = 'round';
  ctx.beginPath();
  ctx.moveTo(cupSX, cupSY - 2);
  ctx.lineTo(cupSX, cupSY - 40);
  ctx.stroke();
  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.moveTo(cupSX,      cupSY - 40);
  ctx.lineTo(cupSX + 22, cupSY - 32);
  ctx.lineTo(cupSX,      cupSY - 24);
  ctx.closePath();
  ctx.fill();

  // ── Tee box ───────────────────────────────────────────────────────────────
  if (gs.strokes === 0 && gs.phase !== 'scored') {
    const { x: tx, y: ty } = gs.hole.tee;
    ctx.fillStyle   = '#15803d';
    ctx.strokeStyle = 'rgba(255,255,255,0.50)';
    ctx.lineWidth   = 1.5;
    trapPath(ctx, tx - 18, ty - 9, tx + 18, ty + 9);
    ctx.fill();
    ctx.stroke();

    [-9, 9].forEach(offX => {
      const px = wsx(tx + offX, ty);
      const py = wsy(ty);
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(px, py + 5);
      ctx.lineTo(px, py - 12);
      ctx.stroke();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(px, py - 12, 3, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // ── Aim slingshot line ────────────────────────────────────────────────────
  if (gs.phase === 'aiming' && gs.drag) {
    const bsx  = wsx(gs.ball.x, gs.ball.y);
    const bsy2 = wsy(gs.ball.y, gs.ball.z);
    const dsx  = wsx(gs.drag.current.x, gs.drag.current.y);
    const dsy2 = wsy(gs.drag.current.y);
    const screenDist = Math.hypot(bsx - dsx, bsy2 - dsy2);
    const pow  = Math.min(screenDist, MAX_DRAG_PX) / MAX_DRAG_PX;

    if (screenDist > 3) {
      const ang = Math.atan2(bsy2 - dsy2, bsx - dsx);
      ctx.strokeStyle = `rgba(255,255,255,${0.28 + pow * 0.5})`;
      ctx.lineWidth   = 2;
      ctx.setLineDash([6, 7]);
      ctx.beginPath();
      ctx.moveTo(bsx, bsy2);
      ctx.lineTo(bsx + Math.cos(ang) * pow * 115, bsy2 + Math.sin(ang) * pow * 115);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth   = 1;
      ctx.beginPath();
      ctx.arc(bsx, bsy2, MAX_DRAG_PX * 0.8, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.arc(dsx, dsy2, 11, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ── Flight trail ──────────────────────────────────────────────────────────
  if (gs.trail.length > 1) {
    gs.trail.forEach((pt, i) => {
      ctx.fillStyle = `rgba(255,255,255,${(i / gs.trail.length) * 0.55})`;
      ctx.beginPath();
      ctx.arc(wsx(pt.x, pt.y), wsy(pt.y, pt.z), BALL_RADIUS * 0.34, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // ── Ball ─────────────────────────────────────────────────────────────────
  if (gs.phase !== 'scored') {
    const bsx     = wsx(gs.ball.x, gs.ball.y);
    const bsy2    = wsy(gs.ball.y, gs.ball.z);
    const groundY = wsy(gs.ball.y, 0);

    if (gs.ball.z > 0.5) {
      ctx.strokeStyle = 'rgba(0,0,0,0.32)';
      ctx.lineWidth   = 1.5;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(bsx, groundY);
      ctx.lineTo(bsx, bsy2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const shadowA = Math.max(0.04, 0.30 * (1 - Math.min(gs.ball.z, 40) / 40));
    ctx.fillStyle = `rgba(0,0,0,${shadowA})`;
    ctx.beginPath();
    ctx.ellipse(bsx + 2, groundY + 3, BALL_RADIUS * 0.88, BALL_RADIUS * 0.42 * Y_COMPRESS, 0, 0, Math.PI * 2);
    ctx.fill();

    const br  = BALL_RADIUS + gs.ball.z * 0.05;
    const bg2 = ctx.createRadialGradient(bsx - br * 0.3, bsy2 - br * 0.35, 0.5, bsx, bsy2, br);
    bg2.addColorStop(0, '#ffffff');
    bg2.addColorStop(0.55, '#ebebeb');
    bg2.addColorStop(1, '#aaaaaa');
    ctx.fillStyle = bg2;
    ctx.beginPath();
    ctx.arc(bsx, bsy2, br, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.globalAlpha = 0.40;
    ctx.fillStyle   = '#ccc';
    ctx.beginPath();
    ctx.arc(cupSX, cupSY, BALL_RADIUS * 0.5, 0, Math.PI * 2);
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
    const holes = getDailyHoles(dateStr.current, HOLES);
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
    const newHoles = getDailyHoles(newSeed, HOLES);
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
      const ox    = (cw - LOGICAL_W * scale)           / 2;
      const oy    = (ch - LOGICAL_H * Y_COMPRESS * scale) / 2;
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

          if (gs.phase === 'water' || gs.phase === 'oob' || gs.phase === 'trees') {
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

    // Convert client touch/mouse → world coordinates (inverse of perspective transform)
    const toWorld = (clientX, clientY) => {
      const rect = canvas.getBoundingClientRect();
      const px   = (clientX - rect.left) * (canvas.width  / rect.width);
      const py   = (clientY - rect.top)  * (canvas.height / rect.height);
      const { scale, ox, oy } = viewRef.current;
      const lx = (px - ox) / scale;  // logical screen X
      const ly = (py - oy) / scale;  // logical screen Y

      // Inverse Y compress: screen Y → world Y
      const worldY = ly / Y_COMPRESS;
      // Inverse perspective: screen X → world X
      const t      = Math.max(0, Math.min(1, worldY / LOGICAL_H));
      const xFactor = 1 - PERSP * (1 - t);
      const worldX  = LOGICAL_W / 2 + (lx - LOGICAL_W / 2) / xFactor;
      return { x: worldX, y: worldY };
    };

    const onStart = (cx, cy) => {
      const gs = gsRef.current;
      if (!gs || gs.phase !== 'idle') return;
      const wp = toWorld(cx, cy);
      // proximity check in world space (generous 55px radius)
      if (Math.hypot(wp.x - gs.ball.x, wp.y - gs.ball.y) < 55) {
        gs.drag  = { current: wp };
        gs.phase = 'aiming';
        setUiPhase('aiming');
      }
    };

    const onMove = (cx, cy) => {
      const gs = gsRef.current;
      if (!gs || gs.phase !== 'aiming') return;
      gs.drag.current = toWorld(cx, cy);
    };

    const onEnd = () => {
      const gs = gsRef.current;
      if (!gs || gs.phase !== 'aiming') return;

      // Direction in world space (no compression correction needed — both in world coords)
      const dx_w = gs.ball.x - gs.drag.current.x;
      const dy_w = gs.ball.y - gs.drag.current.y;

      // Power from screen-space drag distance for consistent feel
      const bScrX = wsx(gs.ball.x,          gs.ball.y);
      const bScrY = wsy(gs.ball.y,           0);
      const dScrX = wsx(gs.drag.current.x,   gs.drag.current.y);
      const dScrY = wsy(gs.drag.current.y,   0);
      const rawDist = Math.hypot(bScrX - dScrX, bScrY - dScrY);

      if (rawDist < 5) { gs.phase = 'idle'; gs.drag = null; setUiPhase('idle'); return; }

      const angle   = Math.atan2(dy_w, dx_w);
      const clamped = Math.min(rawDist, MAX_DRAG_PX);
      const power   = (clamped / MAX_DRAG_PX) * CLUBS[gs.club].maxPower;
      const loftRad = CLUBS[gs.club].loft * Math.PI / 180;
      const hSpeed  = power * Math.cos(loftRad);
      const initVz  = power * Math.sin(loftRad);

      gs.vx       = Math.cos(angle) * hSpeed;
      gs.vy       = Math.sin(angle) * hSpeed;
      gs.vz       = initVz;
      gs.prevBall = { ...gs.ball };
      gs.strokes += 1;
      setUiStrokes(gs.strokes);
      gs.trail    = [];
      gs.lipout   = 0;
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
            {submitted   && <p className="dg-saved">Score saved!</p>}
            <p className="dg-comeback">Come back tomorrow for a new course!</p>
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
        <h2>Daily Golf</h2>
        <div className="dg-header-right">
          <span className="dg-hole-label">Hole {uiHoleIdx + 1}/6</span>
          <span className="dg-par-label">Par {hole?.par}</span>
        </div>
      </div>

      <div className="dg-score-strip">
        <span>Strokes: <strong>{uiStrokes}</strong></span>
        <span style={{ opacity: 0.55, fontSize: '0.8rem' }}>Total: {totalStrokesNow}</span>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
          {hole?.wind && (
            <span style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.60)' }}>
              {windArrow(hole.wind)} {hole.wind.label}
            </span>
          )}
          {uiPhase === 'water' && <span className="dg-penalty-tag">+1 Water</span>}
          {uiPhase === 'oob'   && <span className="dg-penalty-tag">+1 OOB</span>}
          {uiPhase === 'trees' && <span className="dg-penalty-tag">+1 Trees</span>}
        </div>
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
            <span className="dg-club-name">{c.name}</span>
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
              const diff  = uiStrokes - hole.par;
              const label = diff < -1 ? 'Eagle' : diff === -1 ? 'Birdie' : diff === 0 ? 'Par'
                          : diff === 1 ? 'Bogey' : diff === 2 ? 'Double Bogey' : `+${diff}`;
              return (
                <div className={`dg-score-label ${diff < 0 ? 'under' : diff === 0 ? 'even' : 'over'}`}>
                  {label}
                </div>
              );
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
