/**
 * physics.js — the complete Daily Golf ball-physics engine, as pure functions
 * over a mutable game-state object (gs). Extracted from DailyGolfGame.jsx so
 * the simulation is unit-testable without React.
 *
 * gs shape: { ball: {x,y,z}, vx, vy, vz, trail[], phase, prevBall, strokes,
 *             hole, club, lipout }
 * Phases: idle | aiming | flying | rolling | water | trees | scored
 */

// ── CONSTANTS ─────────────────────────────────────────────────────────────────

export const GRAVITY       = 0.12;
export const BOUNCE_REST   = 0.38;
export const LAND_FRIC     = 0.85;
export const BALL_RADIUS   = 5;
export const SEG_TOL       = 3;   // segment boundary tolerance; bridges junction gaps
export const CUP_RADIUS    = 11;
export const MAX_CUP_SPEED = 3.5;
export const MAX_TRAIL     = 40;   // keep in sync with TRAIL_MAX_PTS (DailyGolfScene)
export const GREEN_FRIC    = 0.984; // smooth rolling on green
export const FRINGE_PAD    = 18;    // units outside green radius = fringe

export const CLUBS = {
  driver: { label: 'D', maxPower: 6.5, loft: 30, gFriction: 0.989, color: '#4ade80', name: 'Driver', range: 'Long' },
  iron:   { label: 'I', maxPower: 6.0, loft: 22, gFriction: 0.984, color: '#facc15', name: 'Iron',   range: 'Mid'  },
  putter: { label: 'P', maxPower: 2.5, loft:  0, gFriction: 0.975, color: '#60a5fa', name: 'Putter', range: 'Short'},
};

// ── GEOMETRY HELPERS ──────────────────────────────────────────────────────────

export function inSegment(x, y, seg) {
  return (
    x >= seg.x - seg.w / 2 - SEG_TOL &&
    x <= seg.x + seg.w / 2 + SEG_TOL &&
    y >= seg.y - seg.h / 2 - SEG_TOL &&
    y <= seg.y + seg.h / 2 + SEG_TOL
  );
}
export function inAnySegment(x, y, segs) { return segs.some(s => inSegment(x, y, s)); }

// UNION-aware wall clearance for the rolling ball: the ball fits when every
// sample point on its rim sits on SOME segment. Requiring the whole ball to
// fit inside a single segment's inset (the old check) threw an invisible
// wall across every internal seam between two touching platforms — a ball
// rolling 3-5 units past the seam wasn't inset in either segment, so it
// bounced on open fairway. Real walls still bounce: at a true union edge a
// rim sample pokes past every platform.
function ballFits(x, y, segs) {
  for (let k = 0; k < 8; k++) {
    const a  = k * Math.PI * 0.25;
    const px = x + Math.cos(a) * BALL_RADIUS;
    const py = y + Math.sin(a) * BALL_RADIUS;
    let on = false;
    for (const s of segs) {
      if (px >= s.x - s.w / 2 && px <= s.x + s.w / 2 &&
          py >= s.y - s.h / 2 && py <= s.y + s.h / 2) { on = true; break; }
    }
    if (!on) return false;
  }
  return true;
}

// Manhattan distance outside the inset zone — 0 if inside, positive if outside.
// Used to detect when a ball trapped in the wall zone is moving back toward the fairway.
function insetExcess(x, y, segs) {
  let best = Infinity;
  for (const s of segs) {
    const r  = BALL_RADIUS;
    const ex = Math.max(0, Math.abs(x - s.x) - (s.w / 2 - r));
    const ey = Math.max(0, Math.abs(y - s.y) - (s.h / 2 - r));
    if (ex + ey < best) best = ex + ey;
  }
  return best;
}

export function inBunker(x, y, bunkers) { return bunkers.some(b => Math.hypot(x - b.cx, y - b.cy) < b.r - BALL_RADIUS * 0.5); }
export function inWater(x, y, water)    { return water.some(w => x >= w.x && x <= w.x + w.w && y >= w.y && y <= w.y + w.h); }
export function inTrees(x, y, trees)    { return Array.isArray(trees) && trees.some(t => Math.hypot(x - t.cx, y - t.cy) < t.r); }

function getTerrainFriction(ball, hole, clubFr) {
  if (hole.green) {
    const d = Math.hypot(ball.x - hole.green.cx, ball.y - hole.green.cy);
    if (d < hole.green.r)              return Math.max(clubFr, GREEN_FRIC);
    if (d < hole.green.r + FRINGE_PAD) return Math.max(clubFr, 0.9800);
  }
  return clubFr;
}

// ── FLIGHT ────────────────────────────────────────────────────────────────────

export function updateFlying(gs) {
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
      if (inTrees(x, y, gs.hole.trees)) { gs.phase = 'trees'; return; }
      gs.phase = 'water'; return; // off platform = OB penalty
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
      const localFric = onGreen ? LAND_FRIC * 0.92 : LAND_FRIC;
      gs.vz = 0;
      gs.vx *= localFric;
      gs.vy *= localFric;
      gs.trail = [];
      gs.phase = 'rolling';
    }
  }
}

// ── SPECIAL PADS ──────────────────────────────────────────────────────────────
// Teleporters, speed boosts and bounce pads act on the ROLLING ball only
// (classic mini-golf rules — flying shots pass straight over them).
export function applyPads(gs) {
  const h = gs.hole;

  // Teleporter: entering the pad warps the ball to the exit, velocity intact.
  for (const t of (h.teleporters || [])) {
    if (Math.hypot(gs.ball.x - t.from.x, gs.ball.y - t.from.y) < (t.from.r ?? 14)) {
      gs.ball.x = t.to.x;
      gs.ball.y = t.to.y;
      gs.prevBall = { x: t.to.x, y: t.to.y };  // OB after a warp replays from the exit
      break;
    }
  }

  // Speed boost: conveyor-style push while the ball is on the pad.
  for (const b of (h.boosts || [])) {
    if (Math.hypot(gs.ball.x - b.x, gs.ball.y - b.y) < (b.r ?? 15)) {
      gs.vx += b.dx || 0;
      gs.vy += b.dy || 0;
      const sp = Math.hypot(gs.vx, gs.vy);
      if (sp > 7) { gs.vx *= 7 / sp; gs.vy *= 7 / sp; }
    }
  }

  // Bounce pad: launches a moving ball into the air along its current line.
  for (const p of (h.bouncers || [])) {
    if (Math.hypot(gs.ball.x - p.x, gs.ball.y - p.y) < (p.r ?? 14)) {
      if (Math.hypot(gs.vx, gs.vy) >= 0.5) {   // a near-stopped ball just rests on it
        gs.vz = p.power ?? 2.4;
        gs.trail = [];
        gs.phase = 'flying';
        return;
      }
    }
  }
}

// ── ROLLING ───────────────────────────────────────────────────────────────────

export function updateRolling(gs) {
  applyPads(gs);
  if (gs.phase === 'flying') return;  // a bounce pad just launched the ball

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

  // Sub-step to prevent tunneling through walls at high speed.
  // Each sub-step moves the ball at most BALL_RADIUS * 0.8 units so the
  // collision check can never skip past a wall in a single frame.
  const speed = Math.hypot(gs.vx, gs.vy);
  const steps = Math.max(1, Math.ceil(speed / (BALL_RADIUS * 0.8)));
  const svx = gs.vx / steps;
  const svy = gs.vy / steps;

  for (let s = 0; s < steps; s++) {
    const nx = gs.ball.x + svx;
    const ny = gs.ball.y + svy;
    const segs = gs.hole.segments;

    if (ballFits(nx, ny, segs)) {
      // Ball fits cleanly — its whole rim stays on the platform union
      gs.ball.x = nx; gs.ball.y = ny;
    } else {
      // If ball is already in the wall zone (past inset boundary) and this move
      // reduces the excess distance, allow it so the ball can escape back to the
      // fairway instead of bouncing repeatedly and getting stuck.
      const currExcess = insetExcess(gs.ball.x, gs.ball.y, segs);
      const nextExcess = insetExcess(nx, ny, segs);
      if (currExcess > 0 && nextExcess < currExcess && inAnySegment(nx, ny, segs)) {
        gs.ball.x = nx; gs.ball.y = ny;
      } else {
        // Ball sphere would touch or cross a real wall — reflect velocity.
        // Determine which axis is blocked by checking union clearance per axis.
        const xClear = ballFits(nx, gs.ball.y, segs);
        const yClear = ballFits(gs.ball.x, ny, segs);

        if (xClear && !yClear) {
          gs.ball.x = nx; gs.vy *= -0.65; // slide x, bounce y
        } else if (!xClear && yClear) {
          gs.ball.y = ny; gs.vx *= -0.65; // slide y, bounce x
        } else if (inAnySegment(gs.ball.x, gs.ball.y, segs)) {
          gs.vx *= -0.65; gs.vy *= -0.65; // corner — bounce both
        } else {
          gs.phase = 'water'; return;
        }
        break;
      }
    }
  }
}

// ── CUP ───────────────────────────────────────────────────────────────────────

export function checkCup(gs) {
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

// ── SWING METER ───────────────────────────────────────────────────────────────
// While pulling back a driver/iron shot (putts stay pure touch), a needle
// sweeps a striped accuracy meter — RELEASING the drag is the swing, locking
// the needle wherever it is in the same motion. Dead-center green sends the
// shot exactly where aimed; each band out adds an angular push toward the
// side the needle stopped on, and the outer red is a full shank. Pulling
// back farther makes the needle faster and the green smaller — and a driver
// hit off the deck (any stroke after the tee shot) is the hardest swing in
// the game.

/** Meter tuning for this swing. All widths are HALF-widths as fractions of
 *  the half-meter (needle position spans -1..1, 0 = perfect center). */
export function meterProfile(club, powerFrac, strokes = 0) {
  const p = Math.max(0, Math.min(1, powerFrac));
  let green = 0.25 - 0.11 * p;          // 0.25 gentle tap → 0.14 full send
  let speed = 0.24 + 0.36 * p;          // full sweeps per second — slowed down, still readable
  if (club === 'driver' && strokes > 0) {
    green *= 0.45;                       // driver off the deck: tiny sweet spot
    speed += 0.1;
  }
  const yellow = Math.min(0.92, green * 2.2);
  const orange = Math.min(0.96, yellow + 0.2);
  return { speed, green, yellow, orange };
}

/** Needle position at elapsed seconds: triangle wave from -1 (left edge,
 *  where every swing starts) to +1 and back, `speed` full cycles/second. */
export function meterNeedlePos(elapsedSec, speed) {
  const c = ((elapsedSec * speed) % 1 + 1) % 1;
  return c < 0.5 ? -1 + 4 * c : 3 - 4 * c;
}

/** What the locked needle does to the shot: an angular error toward the side
 *  the needle stopped on (screen-left = negative), plus a power scrub on the
 *  bad bands — a shanked ball never comes off the club clean. */
export function meterResult(pos, profile) {
  const a = Math.abs(pos);
  const sign = pos < 0 ? -1 : 1;
  if (a <= profile.green) return { zone: 'green', angleDeg: 0, powerMult: 1 };
  if (a <= profile.yellow) {
    const t = (a - profile.green) / Math.max(1e-6, profile.yellow - profile.green);
    return { zone: 'yellow', angleDeg: sign * (2 + 3 * t), powerMult: 1 };
  }
  if (a <= profile.orange) {
    const t = (a - profile.yellow) / Math.max(1e-6, profile.orange - profile.yellow);
    return { zone: 'orange', angleDeg: sign * (6 + 4 * t), powerMult: 0.96 };
  }
  const t = (a - profile.orange) / Math.max(1e-6, 1 - profile.orange);
  return { zone: 'red', angleDeg: sign * (11 + 7 * Math.min(1, t)), powerMult: 0.87 };
}

// ── CLUB SELECTION ────────────────────────────────────────────────────────────

export function autoSelectClub(gs) {
  if (!gs) return null;
  if (gs.strokes === 0) return 'driver';
  const distToCup = Math.hypot(gs.ball.x - gs.hole.cup.x, gs.ball.y - gs.hole.cup.y);
  if (distToCup < 80)  return 'putter';
  if (distToCup < 230) return 'iron';
  return 'driver';
}
