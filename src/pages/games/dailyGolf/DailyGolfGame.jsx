import { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../../../firebase';
import { isAdmin, adminSetUserName } from '../../../utils/admin';
import { useMyPhotoURL } from '../../../hooks/useMyPhotoURL';
import PlayerAvatar from '../../../components/PlayerAvatar';
import ConfirmModal from '../../../components/ConfirmModal';
import { HOLES } from './utils/courses';
import {
  todayDateStr, getDailyHoles,
  fetchTodayScore, submitDailyGolfScore, resetAllDailyGolfScores, listenDailyLeaderboard,
  setDailyGolfComment, updateGolfStats,
  fetchCourseOverride, setCourseOverride, settleDailyPlacements,
} from '../../../utils/dailyGolf';
import { sendFriendRequest, listenFriendUids, listenOutgoingRequests } from '../../../utils/friends';
import DailyGolfScene from './DailyGolfScene';
import DailyGolfRules from './DailyGolfRules';
import RulesButton from '../../../components/RulesButton';
import { playGolfHitSound, playGolfSplashSound, playGolfCupSound, playGolfWallSound } from '../../../utils/sound';
import './css/DailyGolf.css';

// ── CONSTANTS ─────────────────────────────────────────────────────────────────

const LOGICAL_W   = 320;
const LOGICAL_H   = 580;
const Y_COMPRESS  = 0.20;   // low side-on camera angle (putt.day style)
const Z_SCALE     = 4.5;   // ball lifts visibly into the air
const PERSP       = 0.42;  // moderate perspective
const GRAVITY     = 0.12;
const BOUNCE_REST = 0.38;
const LAND_FRIC   = 0.85;
const WALL_H      = 14;
const BALL_RADIUS = 5;
const SEG_TOL     = 3;  // segment boundary tolerance; bridges small gaps at junction corners
const CUP_RADIUS  = 11;
const MAX_CUP_SPEED = 3.5;
const MAX_DRAG_PX   = 65;
const MAX_TRAIL     = 24;
const GREEN_FRIC    = 0.984;    // smooth rolling on green (slightly more friction for putter control)
const FRINGE_PAD    = 18;       // px outside green radius = fringe

const CLUBS = {
  driver: { label: 'D', maxPower: 6.5, loft: 30, gFriction: 0.989, color: '#4ade80', name: 'Driver', range: 'Long' },
  iron:   { label: 'I', maxPower: 6.0, loft: 22, gFriction: 0.984, color: '#facc15', name: 'Iron',   range: 'Mid'  },
  putter: { label: 'P', maxPower: 2.5, loft:  0, gFriction: 0.975, color: '#60a5fa', name: 'Putter', range: 'Short'},
};

function windArrow({ dx, dy }) {
  const deg = ((Math.atan2(dy, dx) * 180 / Math.PI) + 360) % 360;
  return ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'][Math.round(deg / 45) % 8];
}

function chipClass(strokes, par) {
  const d = strokes - par;
  if (d <= -4) return 'condor';
  if (d === -3) return 'albatross';
  if (d === -2) return 'eagle';
  if (d === -1) return 'birdie';
  if (d ===  0) return 'par';
  if (d ===  1) return 'bogey';
  return 'double';
}

// 1 game unit ≈ 1 yard — straight-line tee→cup distance for the scorecard
function holeYards(h) {
  return Math.round(Math.hypot(h.cup.x - h.tee.x, h.cup.y - h.tee.y));
}

// Shift a YYYY-MM-DD date string by whole days (noon anchor avoids DST edges)
function shiftDate(ds, delta) {
  const d = new Date(`${ds}T12:00:00`);
  d.setDate(d.getDate() + delta);
  return d.toLocaleDateString('en-CA');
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
    x >= seg.x - seg.w / 2 - SEG_TOL &&
    x <= seg.x + seg.w / 2 + SEG_TOL &&
    y >= seg.y - seg.h / 2 - SEG_TOL &&
    y <= seg.y + seg.h / 2 + SEG_TOL
  );
}
function inAnySegment(x, y, segs) { return segs.some(s => inSegment(x, y, s)); }

// Inset boundary: ball center must be at least BALL_RADIUS inside each edge so
// the ball sphere never visually overlaps the wall geometry.
function inSegmentInset(x, y, seg) {
  const r = BALL_RADIUS;
  return (
    x >= seg.x - seg.w / 2 + r && x <= seg.x + seg.w / 2 - r &&
    y >= seg.y - seg.h / 2 + r && y <= seg.y + seg.h / 2 - r
  );
}
function inAnySegmentInset(x, y, segs) { return segs.some(s => inSegmentInset(x, y, s)); }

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
function applyPads(gs) {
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

function updateRolling(gs) {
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

    if (inAnySegmentInset(nx, ny, segs)) {
      // Ball fits cleanly — sphere stays clear of all walls
      gs.ball.x = nx; gs.ball.y = ny;
    } else {
      // If ball is already in the wall zone (past inset boundary) and this move
      // reduces the excess distance, allow it so the ball can escape back to the
      // fairway instead of bouncing repeatedly and getting stuck.
      const currExcess = insetExcess(gs.ball.x, gs.ball.y, segs);
      const nextExcess = insetExcess(nx, ny, segs);
      if (currExcess > 0 && nextExcess < currExcess && inAnySegment(nx, ny, segs)) {
        gs.ball.x = nx; gs.ball.y = ny;
      } else if (inAnySegment(nx, ny, segs) &&
                 segs.filter(sg => inSegment(nx, ny, sg)).length >= 2) {
        // Ball is in a junction gap between 2+ segments — bridge it
        gs.ball.x = nx; gs.ball.y = ny;
      } else {
        // Ball sphere would touch or cross a wall — reflect velocity.
        // Determine which axis is blocked by checking inset clearance per axis.
        const xClear = inAnySegmentInset(nx, gs.ball.y, segs) ||
          (inAnySegment(nx, gs.ball.y, segs) &&
           segs.filter(sg => inSegment(nx, gs.ball.y, sg)).length >= 2);
        const yClear = inAnySegmentInset(gs.ball.x, ny, segs) ||
          (inAnySegment(gs.ball.x, ny, segs) &&
           segs.filter(sg => inSegment(gs.ball.x, ny, sg)).length >= 2);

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

function autoSelectClub(gs) {
  if (!gs) return null;
  if (gs.strokes === 0) return 'driver';
  const distToCup = Math.hypot(gs.ball.x - gs.hole.cup.x, gs.ball.y - gs.hole.cup.y);
  if (distToCup < 80)  return 'putter';
  if (distToCup < 230) return 'iron';
  return 'driver';
}

// (draw3DTree and drawCanvas removed — rendering is now handled by DailyGolfScene.jsx using Three.js)

// ── COMMENT BOX ───────────────────────────────────────────────────────────────

const MAX_COMMENT = 120;

function CommentBox({ uid, dateStr, initialComment }) {
  const [text,   setText]   = useState(initialComment ?? '');
  const [status, setStatus] = useState(initialComment ? 'saved' : 'idle');

  const handlePost = async () => {
    if (!text.trim()) return;
    setStatus('saving');
    try {
      await setDailyGolfComment(uid, dateStr, text.trim());
      setStatus('saved');
    } catch {
      setStatus('error');
    }
  };

  return (
    <div className="dg-comment-box">
      <div className="dg-comment-label">Leave a message on the leaderboard</div>
      <div className="dg-comment-input-row">
        <input
          className="dg-comment-input"
          maxLength={MAX_COMMENT}
          placeholder="Oh no way y'all are beating that! 🔥"
          value={text}
          onChange={e => { setText(e.target.value); setStatus('idle'); }}
          onKeyDown={e => e.key === 'Enter' && handlePost()}
        />
        <button
          className="dg-btn primary"
          style={{ width: 'auto', padding: '10px 16px', flexShrink: 0 }}
          onClick={handlePost}
          disabled={status === 'saving' || !text.trim()}
        >
          {status === 'saving' ? '…' : status === 'saved' ? 'Update' : 'Post'}
        </button>
      </div>
      {status === 'saved' && <p className="dg-saved"   style={{ margin: '2px 0 0' }}>Comment posted!</p>}
      {status === 'error' && <p className="dg-save-error" style={{ margin: '2px 0 0' }}>Failed to post — check your connection.</p>}
    </div>
  );
}

// ── LEADERBOARD ───────────────────────────────────────────────────────────────

function Leaderboard({ entries, myUid, loaded, todayHoles }) {
  const [expandedUid, setExpandedUid] = useState(null);
  const [friendUids,  setFriendUids]  = useState([]);
  const [pendingUids, setPendingUids] = useState([]);
  const [lbTab,       setLbTab]       = useState('global');
  const [profiles,    setProfiles]    = useState({});

  useEffect(() => {
    if (!myUid) return;
    const unsubF = listenFriendUids(myUid, setFriendUids);
    const unsubP = listenOutgoingRequests(myUid, reqs => setPendingUids(reqs.map(r => r.toUid)));
    return () => { unsubF(); unsubP(); };
  }, [myUid]);

  // Resolve fresh profiles from users/{uid} — score docs freeze name/photo at
  // submit time, so renames and new pictures wouldn't show otherwise. Also
  // carries the founder flag for the badge.
  useEffect(() => {
    let alive = true;
    Promise.all(entries.map(async e => {
      try {
        const s = await getDoc(doc(db, 'users', e.uid));
        return [e.uid, s.exists() ? s.data() : {}];
      } catch { return [e.uid, {}]; }
    })).then(pairs => { if (alive) setProfiles(Object.fromEntries(pairs)); });
    return () => { alive = false; };
  }, [entries]);

  if (!loaded) return <p className="dg-lb-empty">Loading…</p>;
  if (!entries.length) return <p className="dg-lb-empty">No scores yet — be the first!</p>;

  const shown = lbTab === 'friends'
    ? entries.filter(e => e.uid === myUid || friendUids.includes(e.uid))
    : entries;

  // Tour-style ranks: tied stroke totals share a rank, shown as T1, T2, ...
  const ranks = shown.map((e, i) =>
    i > 0 && e.totalStrokes === shown[i - 1].totalStrokes ? null : i + 1);
  for (let i = 1; i < ranks.length; i++) if (ranks[i] === null) ranks[i] = ranks[i - 1];
  const rankCounts = ranks.reduce((m, r) => { m[r] = (m[r] ?? 0) + 1; return m; }, {});

  const tabBtn = (key, label) => (
    <button
      onClick={() => setLbTab(key)}
      style={{
        flex: 1, padding: '8px 0', borderRadius: 8, cursor: 'pointer',
        fontSize: '0.82rem', fontWeight: 700,
        background: lbTab === key ? 'rgba(74,222,128,0.16)' : 'rgba(255,255,255,0.05)',
        border: `1px solid ${lbTab === key ? 'rgba(74,222,128,0.4)' : 'rgba(255,255,255,0.1)'}`,
        color: lbTab === key ? '#4ade80' : 'rgba(255,255,255,0.55)',
      }}
    >
      {label}
    </button>
  );

  const amAdmin = isAdmin(auth.currentUser);

  const handleAdminRename = async (ev, e) => {
    ev.stopPropagation();
    const current = profiles[e.uid]?.displayName || e.name;
    const next = window.prompt(`Admin: new name for ${current}`, current);
    if (!next || !next.trim() || next.trim() === current) return;
    try {
      await adminSetUserName(e.uid, next.trim());
      setProfiles(prev => ({ ...prev, [e.uid]: { ...prev[e.uid], displayName: next.trim() } }));
    } catch {
      alert('Rename failed — make sure Firestore rules allow admin updates to users docs.');
    }
  };

  const handleAddFriend = async (ev, e) => {
    ev.stopPropagation();
    const me = auth.currentUser;
    if (!me) return;
    try {
      await sendFriendRequest({
        fromUid: me.uid,
        fromName: me.displayName || 'Player',
        fromPhotoURL: me.photoURL || null,
        toUid: e.uid,
        toName: e.name,
        toPhotoURL: e.photoURL || null,
      });
    } catch {}
  };

  const medals = ['🥇', '🥈', '🥉'];

  return (
    <div className="dg-leaderboard">
      <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
        {tabBtn('global', 'Global')}
        {tabBtn('friends', 'Friends')}
      </div>
      {lbTab === 'friends' && !shown.length && (
        <p className="dg-lb-empty">No friends on the board yet — add some from the Global tab!</p>
      )}
      {shown.map((e, i) => {
        const rel = e.scoreToPar === 0 ? 'E' : e.scoreToPar > 0 ? `+${e.scoreToPar}` : `${e.scoreToPar}`;
        const isMe       = e.uid === myUid;
        const isFriend   = friendUids.includes(e.uid);
        const isPending  = pendingUids.includes(e.uid);
        const isExpanded = expandedUid === e.uid;
        return (
          <div key={e.uid} className="dg-lb-entry">
            <div
              className={`dg-lb-row${isMe ? ' dg-lb-me' : ''}`}
              onClick={() => setExpandedUid(isExpanded ? null : e.uid)}
            >
              <span className="dg-lb-rank">
                {(() => {
                  const r = ranks[i], tied = rankCounts[r] > 1;
                  if (r <= 3) return <>{medals[r - 1]}{tied && <small style={{ fontSize: '0.6em', marginLeft: 1 }}>T{r}</small>}</>;
                  return tied ? `T${r}` : `#${r}`;
                })()}
              </span>
              <PlayerAvatar
                name={profiles[e.uid]?.displayName || e.name}
                photoURL={profiles[e.uid]?.photoURL ?? e.photoURL}
                className="dg-lb-avatar"
              />
              <span className="dg-lb-name">
                {profiles[e.uid]?.displayName || e.name}
                {profiles[e.uid]?.founder && (
                  <span style={{
                    marginLeft: 6, padding: '1px 6px', borderRadius: 5,
                    fontSize: '0.55rem', fontWeight: 800, letterSpacing: '0.06em',
                    background: 'rgba(250,204,21,0.18)', border: '1px solid rgba(250,204,21,0.45)',
                    color: '#fde047', verticalAlign: 'middle',
                  }}>FOUNDER</span>
                )}
                {amAdmin && (
                  <button
                    onClick={(ev) => handleAdminRename(ev, e)}
                    title="Admin: rename player"
                    style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '0.72rem', padding: '0 4px', opacity: 0.55 }}
                  >
                    ✏️
                  </button>
                )}
              </span>
              {!isMe && !isFriend && (
                <button
                  className={`dg-lb-add${isPending ? ' sent' : ''}`}
                  onClick={(ev) => handleAddFriend(ev, e)}
                  disabled={isPending}
                  title={isPending ? 'Request sent' : 'Add friend'}
                >
                  {isPending ? 'Sent' : 'Add'}
                </button>
              )}
              <span className="dg-lb-strokes">{e.totalStrokes}</span>
              <span className={`dg-lb-rel ${e.scoreToPar < 0 ? 'under' : e.scoreToPar === 0 ? 'even' : 'over'}`}>
                {rel}
              </span>
              <span className="dg-lb-chevron">{isExpanded ? '▲' : '▼'}</span>
            </div>
            {isExpanded && (
              <div className="dg-lb-breakdown">
                {e.holeStrokes?.map((s, hi) => {
                  const par = todayHoles?.[hi]?.par ?? 3;
                  const cc = chipClass(s, par);
                  return (
                    <div key={hi} className={`dg-lb-hole-chip ${cc}`}>
                      <span className="dg-lb-hole-num">H{hi + 1}</span>
                      <span className="dg-lb-hole-val">{s}</span>
                    </div>
                  );
                })}
                {e.comment && (
                  <div className="dg-lb-comment">
                    <span className="dg-lb-comment-icon">💬</span>
                    <span className="dg-lb-comment-text">{e.comment}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ── ALREADY PLAYED SCREEN ─────────────────────────────────────────────────────

function AlreadyPlayedScreen({ score, leaderboard, lbLoaded, myUid, todayHoles, shareToast, onShare, onBack, onPractice, onAdminResetScores, onAdminChangeCourse }) {
  const rel    = score.scoreToPar;
  const relStr = rel === 0 ? 'Even' : rel > 0 ? `+${rel}` : `${rel}`;
  const adminBtnStyle = { marginTop: 8, background: 'rgba(239,68,68,0.18)', color: '#f87171', border: '1px solid rgba(239,68,68,0.3)' };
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
            {score.holeStrokes.map((s, i) => {
              const par = todayHoles?.[i]?.par ?? 3;
              const cc = chipClass(s, par);
              return (
                <div key={i} className={`dg-hole-chip ${cc}`}>
                  <span className="dg-hole-num">{i + 1}</span>
                  <span className={`dg-hole-val ${cc}`}>{s}</span>
                </div>
              );
            })}
          </div>
          <CommentBox uid={score.uid} dateStr={score.date} initialComment={score.comment ?? null} />
          <p className="dg-comeback">Come back tomorrow for a new course!</p>
          <button className="dg-btn dg-share-btn" style={{ marginTop: 12 }} onClick={() => onShare(score.holeStrokes, todayHoles)}>
            Share Score
          </button>
          <button className="dg-btn" style={{ marginTop: 8 }} onClick={onPractice}>
            Practice Round
          </button>
          {onAdminResetScores && (
            <button className="dg-btn" style={{ marginTop: 8, ...adminBtnStyle }} onClick={onAdminResetScores}>
              Admin: Reset Scores
            </button>
          )}
          {onAdminChangeCourse && (
            <button className="dg-btn" style={adminBtnStyle} onClick={onAdminChangeCourse}>
              Admin: Change Course
            </button>
          )}
        </div>
        <div className="golf-section-label" style={{ marginBottom: 8 }}>Global Leaderboard</div>
        <Leaderboard entries={leaderboard} myUid={myUid} loaded={lbLoaded} todayHoles={todayHoles} />
      </div>
      {shareToast && <div className="dg-share-toast">Copied to clipboard!</div>}
    </div>
  );
}

// ── PROGRESS SAVE / RESTORE ───────────────────────────────────────────────────
// (Course overrides live in Firestore now — see fetchCourseOverride.)

function saveProgress(date, holeIdx, holeStrokes, ballState = null, courseVersion = 0) {
  try { localStorage.setItem(`dg_save_${date}`, JSON.stringify({ holeIdx, holeStrokes, ballState, courseVersion })); } catch {}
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
  const [lbLoaded,       setLbLoaded]       = useState(false);
  const [showHolePicker, setShowHolePicker] = useState(false);
  const [uiDist,         setUiDist]         = useState(0);
  const [lbDate,         setLbDate]         = useState(todayDateStr());
  const [lbDayHoles,     setLbDayHoles]     = useState(null);
  const [submitted,      setSubmitted]      = useState(false);
  const [submitError,    setSubmitError]    = useState(false);
  const [showQuit,       setShowQuit]       = useState(false);
  const [shareToast,     setShareToast]     = useState(false);

  const gsRef            = useRef(null);
  const uiHoleIdxRef     = useRef(0);
  const holeStrokesRef   = useRef([]);
  const clubDefRef       = useRef(CLUBS[club]);
  const powerFillRef     = useRef(null);
  const cancelAimRef     = useRef(null);
  const windArrowSpanRef  = useRef(null);
  const windOverlayRef    = useRef(null);
  const handlePowerChange = useCallback((power) => {
    if (!powerFillRef.current) return;
    const pct = Math.round(power * 100);
    powerFillRef.current.style.height = `${pct}%`;
    powerFillRef.current.style.background =
      power < 0.4 ? '#4ade80' : power < 0.75 ? '#facc15' : '#f87171';
  }, []);
  const dateStr          = useRef(todayDateStr());

  const handleShare = useCallback((holeStrokesArr, holesArr) => {
    const totalPar = holesArr.reduce((a, h) => a + h.par, 0);
    const total    = holeStrokesArr.reduce((a, b) => a + b, 0);
    const rel      = total - totalPar;
    const relStr   = rel === 0 ? 'E' : rel > 0 ? `+${rel}` : `${rel}`;
    const emojis   = holeStrokesArr.map((s, i) => {
      const d = s - (holesArr[i]?.par ?? 3);
      return d <= -2 ? '🦅' : d === -1 ? '🐦' : d === 0 ? '⛳' : d === 1 ? '🟠' : '🔴';
    }).join('');
    const text = `Daily Golf ${dateStr.current}\n${relStr} (${total} strokes · par ${totalPar})\n${emojis}\ntuttlesgames.com`;
    if (navigator.share) {
      navigator.share({ title: 'Daily Golf', text }).catch(() => {});
    } else {
      navigator.clipboard?.writeText(text).then(() => {
        setShareToast(true);
        setTimeout(() => setShareToast(false), 2200);
      });
    }
  }, []);
  const courseVersionRef = useRef(0);
  const savedProgressRef = useRef(null);
  const isPracticeRef    = useRef(false);

  // ── BOOT ───────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (user?.uid) settleDailyPlacements(user.uid);  // count finished days toward Win/2nd/3rd stats
    (async () => {
      // Firestore override first — set when an admin changes the course, so
      // every player sees the same holes. Falls back to the daily seed.
      let holes = null;
      const override = await fetchCourseOverride(dateStr.current);
      if (override?.holeNames?.length) {
        const byName = new Map(HOLES.map(h => [h.name, h]));
        const mapped = override.holeNames.map(n => byName.get(n)).filter(Boolean);
        if (mapped.length === override.holeNames.length) {
          holes = mapped;
          courseVersionRef.current = override.version ?? 1;
        }
      }
      if (!holes) holes = getDailyHoles(dateStr.current, HOLES).slice(0, 3);
      setTodayHoles(holes);

      const score = await fetchTodayScore(user?.uid);
      if (score) {
        setTodayScore(score);
      } else {
        const saved = loadProgress(dateStr.current);
        // Discard in-round progress from before an admin course swap
        savedProgressRef.current =
          saved && (saved.courseVersion ?? 0) === courseVersionRef.current ? saved : null;
      }
      setBootState('menu');
    })();
  }, []);

  useEffect(() => {
    if (bootState !== 'already_played' && bootState !== 'leaderboard' && !showGameOver) return;
    // The leaderboard screen can browse past days; other views always show today
    const viewDate = bootState === 'leaderboard' ? lbDate : dateStr.current;
    setLbLoaded(false);
    return listenDailyLeaderboard(viewDate, (entries) => {
      setLeaderboard(entries);
      setLbLoaded(true);
    });
  }, [bootState, showGameOver, lbDate]);

  // Load the viewed day's course (for per-hole pars in the breakdown) — checks
  // the admin override first, then falls back to that day's seeded course.
  useEffect(() => {
    if (bootState !== 'leaderboard' || lbDate === dateStr.current) { setLbDayHoles(null); return; }
    let alive = true;
    (async () => {
      const ov = await fetchCourseOverride(lbDate);
      let holes = null;
      if (ov?.holeNames?.length) {
        const byName = new Map(HOLES.map(h => [h.name, h]));
        const mapped = ov.holeNames.map(n => byName.get(n)).filter(Boolean);
        if (mapped.length === ov.holeNames.length) holes = mapped;
      }
      if (!holes) holes = getDailyHoles(lbDate, HOLES).slice(0, 3);
      if (alive) setLbDayHoles(holes);
    })();
    return () => { alive = false; };
  }, [bootState, lbDate]);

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

  // ── ADMIN: reset scores only — stays on menu, no game navigation ──────────
  const handleAdminResetScores = useCallback(async () => {
    if (!user) return;
    const ok = await resetAllDailyGolfScores();
    if (!ok) { alert('Reset failed — check Firestore rules (admin must be able to delete all dailyGolfScores docs).'); return; }
    setTodayScore(null);
    setShowGameOver(false);
    setHoleStrokes([]);
    setSubmitted(false);
    setSubmitError(false);
    setLeaderboard([]);
    setLbLoaded(false);
    setBootState('menu');
  }, [user]);

  // ── ADMIN: play one specific hole by index into HOLES ─────────────────────
  const handleAdminPlayHole = useCallback((hole) => {
    setShowHolePicker(false);
    isPracticeRef.current = true;
    const singleHole = [hole];
    setTodayHoles(singleHole);
    setHoleStrokes([]);
    setShowGameOver(false);
    setShowHoleResult(false);
    initHole(singleHole, 0);
    setBootState('done');
  }, [initHole]);

  // ── ADMIN: change course + reset scores ────────────────────────────────────
  const handleAdminChangeCourse = useCallback(async () => {
    if (!user) return;
    const ok = await resetAllDailyGolfScores();
    if (!ok) { alert('Reset failed — check Firestore rules.'); return; }
    courseVersionRef.current += 1;
    const newSeed  = `${dateStr.current}_v${courseVersionRef.current}`;
    const excludeNames = todayHoles.map(h => h.name);
    const newHoles = getDailyHoles(newSeed, HOLES, excludeNames).slice(0, 3);
    try {
      // Publish to Firestore so ALL players get the new course, not just this device
      await setCourseOverride(dateStr.current, newHoles.map(h => h.name), courseVersionRef.current);
    } catch {
      alert('Course change failed — add a Firestore rule allowing writes to dailyGolfCourses.');
      return;
    }
    setTodayHoles(newHoles);
    setTodayScore(null);
    clearProgress(dateStr.current);
    savedProgressRef.current = null;
    setHoleStrokes([]);
    setShowGameOver(false);
    setShowHoleResult(false);
    setSubmitted(false);
    setSubmitError(false);
    setLeaderboard([]);
    setLbLoaded(false);
    setBootState('menu');
  }, [user, todayHoles]);

  // ── PLAY: start or resume course ───────────────────────────────────────────
  const handlePlay = useCallback(() => {
    if (todayScore) { setBootState('already_played'); return; }
    isPracticeRef.current = false;
    const saved = savedProgressRef.current;
    if (saved && saved.holeIdx < todayHoles.length) {
      setHoleStrokes(saved.holeStrokes);
      initHole(todayHoles, saved.holeIdx, saved.ballState || null);
    } else {
      initHole(todayHoles, 0);
    }
    setBootState('done');
  }, [todayScore, todayHoles, initHole]);

  // keep club def ref in sync for shot calculations
  useEffect(() => {
    clubDefRef.current = CLUBS[club];
    if (gsRef.current) gsRef.current.club = club;
  }, [club]);

  useEffect(() => { uiHoleIdxRef.current  = uiHoleIdx;   }, [uiHoleIdx]);
  useEffect(() => { holeStrokesRef.current = holeStrokes; }, [holeStrokes]);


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
      if (!isPracticeRef.current) {
        const totalStrokes = completed.reduce((a, b) => a + b, 0);
        const totalPar     = todayHoles.reduce((a, h) => a + h.par, 0);
        const scoreToPar = totalStrokes - totalPar;
        submitDailyGolfScore({
          uid: user.uid,
          name: user.displayName || 'Player',
          photoURL: myPhotoURL || user.photoURL || null,
          totalStrokes, holeStrokes: completed, totalPar,
        }).then(() => {
          setSubmitted(true);
          updateGolfStats(user.uid, { totalStrokes, scoreToPar, dateStr: dateStr.current });
        }).catch(() => setSubmitError(true));
      } else {
        setSubmitted(true); // practice mode — no submission needed
      }
    } else {
      saveProgress(dateStr.current, nextIdx, completed, null, courseVersionRef.current);
      initHole(todayHoles, nextIdx);
    }
  };

  // ── SCREENS ────────────────────────────────────────────────────────────────
  // ── ADMIN HOLE PICKER — checked first so it overrides every other screen ──
  if (showHolePicker) {
    const parColors = { 3:'#4ade80', 4:'#facc15', 5:'#60a5fa', 6:'#f97316', 7:'#f87171', 8:'#c084fc', 9:'#f472b6', 10:'#fb923c', 11:'#a78bfa', 12:'#34d399' };
    return (
      <div className="dg-screen">
        <div className="dg-header">
          <button className="dg-back-btn" onClick={() => setShowHolePicker(false)}>&#8592;</button>
          <h2>Pick a Hole</h2>
          <span className="dg-date" style={{ color: '#f87171' }}>Admin</span>
        </div>
        <div className="dg-scroll">
          <p style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.4)', textAlign: 'center', margin: '0 0 12px' }}>
            Plays as a practice round — score is not submitted. Sorted by par, then length.
          </p>
          {[...HOLES].sort((a, b) => a.par - b.par || holeYards(a) - holeYards(b) || a.name.localeCompare(b.name)).map((h, i) => (
            <button
              key={h.name}
              onClick={() => handleAdminPlayHole(h)}
              style={{
                display: 'flex', alignItems: 'center', gap: 12,
                width: '100%', background: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.08)', borderRadius: 10,
                padding: '10px 14px', marginBottom: 6, cursor: 'pointer',
                textAlign: 'left', color: '#fff',
              }}
            >
              <span style={{ fontSize: '0.68rem', color: 'rgba(255,255,255,0.3)', width: 28, flexShrink: 0 }}>#{i + 1}</span>
              <span style={{ flex: 1, fontSize: '0.92rem', fontWeight: 600 }}>{h.name}</span>
              <span style={{ fontSize: '0.72rem', color: 'rgba(255,255,255,0.4)', flexShrink: 0 }}>{holeYards(h)} yd</span>
              <span style={{
                fontSize: '0.78rem', fontWeight: 700, padding: '2px 8px',
                borderRadius: 6, background: 'rgba(255,255,255,0.08)',
                color: parColors[h.par] ?? '#fff',
              }}>Par {h.par}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (bootState === 'loading') return (
    <div className="dg-screen">
      <div className="dg-header">
        <button className="dg-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
        <h2>Daily Golf</h2>
      </div>
      <div className="dg-loading">Loading today's course…</div>
    </div>
  );

  if (bootState === 'menu') {
    const totalPar = todayHoles.reduce((a, h) => a + h.par, 0);
    const adminBtnStyle = { background: 'rgba(239,68,68,0.18)', color: '#f87171', border: '1px solid rgba(239,68,68,0.3)' };
    return (
      <div className="dg-screen">
        <div className="dg-header">
          <button className="dg-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
          <h2>Daily Golf</h2>
          <span className="dg-date">{dateStr.current}</span>
        </div>
        <div className="dg-scroll">
          <div className="dg-result-card" style={{ marginBottom: 16 }}>
            <div className="dg-result-title">Today's Course</div>
            <div style={{ fontSize: '1.1rem', fontWeight: 700, margin: '4px 0 14px', color: '#4ade80' }}>
              {todayHoles.length} Holes · Par {totalPar}
            </div>
            {todayHoles.map((h, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 0', borderBottom: i < todayHoles.length - 1 ? '1px solid rgba(255,255,255,0.06)' : 'none' }}>
                <span style={{ fontSize: '0.72rem', color: 'rgba(255,255,255,0.38)', width: 24 }}>H{i+1}</span>
                <span style={{ flex: 1, fontSize: '0.92rem', fontWeight: 600, textAlign: 'left' }}>{h.name}</span>
                <span style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.45)' }}>Par {h.par} · {holeYards(h)} yd</span>
              </div>
            ))}
          </div>
          <button className="dg-btn primary" style={{ marginBottom: 10 }} onClick={handlePlay}>
            {todayScore ? 'View Your Score' : savedProgressRef.current ? 'Resume Round' : "Play Today's Course"}
          </button>
          <button
            className="dg-btn"
            style={{ marginBottom: todayScore ? 10 : 2, ...(todayScore ? {} : { opacity: 0.4, cursor: 'not-allowed' }) }}
            disabled={!todayScore}
            onClick={() => { isPracticeRef.current = true; initHole(todayHoles, 0); setHoleStrokes([]); setBootState('done'); }}
          >
            Practice Round
          </button>
          {!todayScore && <p style={{ fontSize: '0.72rem', color: 'rgba(255,255,255,0.35)', textAlign: 'center', marginBottom: 10, marginTop: 0 }}>Complete today's course first</p>}
          <button className="dg-btn" onClick={() => { setLbDate(todayDateStr()); setBootState('leaderboard'); }}>
            View Leaderboard
          </button>
          {admin && <>
            <button className="dg-btn" style={{ marginTop: 10, ...adminBtnStyle }} onClick={handleAdminChangeCourse}>
              Admin: Change Course
            </button>
            <button className="dg-btn" style={{ marginTop: 6, ...adminBtnStyle }} onClick={handleAdminResetScores}>
              Admin: Reset Scores
            </button>
            <button className="dg-btn" style={{ marginTop: 6, ...adminBtnStyle }} onClick={() => setShowHolePicker(true)}>
              Admin: Play Any Hole
            </button>
          </>}
        </div>
      </div>
    );
  }

  if (bootState === 'leaderboard') {
    const isToday   = lbDate === dateStr.current;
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
    return (
      <div className="dg-screen">
        <div className="dg-header">
          <button className="dg-back-btn" onClick={() => setBootState('menu')}>&#8592;</button>
          <h2>Daily Golf</h2>
          <span className="dg-date">{dateStr.current}</span>
        </div>
        <div className="dg-scroll">
          <div className="golf-section-label" style={{ marginBottom: 8 }}>Leaderboard</div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, marginBottom: 10 }}>
            {navBtn(-1, false)}
            <span style={{ fontSize: '0.9rem', fontWeight: 700, minWidth: 110, textAlign: 'center' }}>
              {isToday ? 'Today' : lbDate}
            </span>
            {navBtn(1, isToday)}
          </div>
          <Leaderboard entries={leaderboard} myUid={user?.uid} loaded={lbLoaded} todayHoles={lbDayHoles ?? todayHoles} />
          {admin && (
            <button className="dg-btn" style={{ marginTop: 16, background: 'rgba(239,68,68,0.18)', color: '#f87171', border: '1px solid rgba(239,68,68,0.3)' }} onClick={handleAdminResetScores}>
              Admin: Reset Scores
            </button>
          )}
        </div>
      </div>
    );
  }

  if (bootState === 'already_played') return (
    <AlreadyPlayedScreen
      score={todayScore}
      leaderboard={leaderboard}
      lbLoaded={lbLoaded}
      myUid={user?.uid}
      todayHoles={todayHoles}
      shareToast={shareToast}
      onShare={handleShare}
      onBack={() => setBootState('menu')}
      onPractice={() => { isPracticeRef.current = true; initHole(todayHoles, 0); setHoleStrokes([]); setBootState('done'); }}
      onAdminResetScores={admin ? handleAdminResetScores : null}
      onAdminChangeCourse={admin ? handleAdminChangeCourse : null}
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
            <div className="dg-result-title">{isPracticeRef.current ? 'Practice Complete' : 'Course Complete'}</div>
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
            {submitted && !isPracticeRef.current && (
              <CommentBox uid={user?.uid} dateStr={dateStr.current} initialComment={null} />
            )}
            <p className="dg-comeback">New course tomorrow at midnight CT</p>
            <button className="dg-btn dg-share-btn" style={{ marginTop: 10 }} onClick={() => handleShare(isPracticeRef.current ? (todayScore?.holeStrokes ?? holeStrokes) : holeStrokes, todayHoles)}>
              Share Score
            </button>
            <button className="dg-btn primary" style={{ marginTop: 8 }} onClick={() => navigate('/home')}>Home</button>
            {admin && (<>
              <button className="dg-btn" style={{ marginTop: 8, background: 'rgba(239,68,68,0.18)', color: '#f87171', border: '1px solid rgba(239,68,68,0.3)' }} onClick={handleAdminResetScores}>
                Admin: Reset Scores
              </button>
              <button className="dg-btn" style={{ marginTop: 6, background: 'rgba(239,68,68,0.18)', color: '#f87171', border: '1px solid rgba(239,68,68,0.3)' }} onClick={handleAdminChangeCourse}>
                Admin: Change Course
              </button>
            </>)}
          </div>
          {shareToast && <div className="dg-share-toast">Copied to clipboard!</div>}
          <div className="golf-section-label" style={{ marginBottom: 8 }}>Global Leaderboard</div>
          <Leaderboard entries={leaderboard} myUid={user?.uid} loaded={lbLoaded} todayHoles={todayHoles} />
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
          <span className="dg-par-label">Par {hole?.par} · {hole ? holeYards(hole) : 0} yd</span>
        </div>
        <span style={{ marginLeft: 8 }}>
          <RulesButton title="How to Play Daily Golf"><DailyGolfRules /></RulesButton>
        </span>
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
        {hole?.wind && (
          <div className="dg-wind-overlay" ref={windOverlayRef} aria-hidden="true">
            {[0, 1, 2, 3].map(i => (
              <div
                key={i}
                className="dg-wind-particle dg-wind-right"
                style={{ '--delay': `${i * 0.6}s`, '--row': `${16 + i * 20}%` }}
              />
            ))}
          </div>
        )}
        <DailyGolfScene
          gsRef={gsRef}
          hole={todayHoles[uiHoleIdx]}
          clubDef={clubDefRef}
          updateFlying={updateFlying}
          updateRolling={updateRolling}
          checkCup={checkCup}
          onPhaseChange={(phase) => {
            setUiPhase(phase);
            if (phase === 'flying' || phase === 'rolling') playGolfHitSound();
            if (phase === 'water' || phase === 'trees')   playGolfSplashSound();
            if (phase === 'scored') { playGolfCupSound(); setUiDist(0); }
            // Auto-save and auto-club when ball comes to rest after a shot
            if (phase === 'idle') {
              const gs = gsRef.current;
              if (gs) setUiDist(Math.round(Math.hypot(gs.ball.x - gs.hole.cup.x, gs.ball.y - gs.hole.cup.y)));
              if (gs && gs.strokes > 0) {
                saveProgress(dateStr.current, uiHoleIdxRef.current, holeStrokesRef.current,
                  { x: gs.ball.x, y: gs.ball.y, strokes: gs.strokes }, courseVersionRef.current);
                const next = autoSelectClub(gs);
                if (next) setClub(next);
              }
            }
          }}
          onStrokesChange={setUiStrokes}
          onShowHoleResult={() => setShowHoleResult(true)}
          onWallBounce={playGolfWallSound}
          onPowerChange={handlePowerChange}
          cancelRef={cancelAimRef}
          windArrowRef={windArrowSpanRef}
          windOverlayRef={windOverlayRef}
        />
        {uiPhase === 'aiming' && (
          <div className="dg-power-wrap">
            <div className="dg-power-track">
              <div className="dg-power-fill" ref={powerFillRef} />
            </div>
            <span className="dg-power-label">PWR</span>
          </div>
        )}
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
          title="Leave Game?"
          message={isPracticeRef.current ? 'Exit or restart your practice round.' : 'Your progress is saved. Resume from the menu when you\'re ready.'}
          actions={[
            { label: 'Leave',        className: 'golf-modal-btn', onClick: () => { setShowQuit(false); setBootState('menu'); } },
            ...(isPracticeRef.current ? [{
              label: 'Restart',
              className: 'golf-btn',
              onClick: () => { initHole(todayHoles, 0); setHoleStrokes([]); setShowQuit(false); },
            }] : []),
            { label: 'Keep Playing', className: 'golf-btn',       onClick: () => setShowQuit(false) },
          ]}
        />
      )}
    </div>
  );
}
