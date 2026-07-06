/**
 * Platform — one course segment: body, rough ring, fairway surface, and the
 * timber walls (with seamless corner joints and junction-aware suppression).
 */
import { S, PH, ROUGH, ROUGH_W, WALL_T, WALL_ABOVE, FAIRWAY_Y, wx, wz } from './constants';

// ── PLATFORM ─────────────────────────────────────────────────────────────────
// Renders walls only on the EXPOSED portions of each side — portions covered by
// an adjacent segment's fairway are suppressed to eliminate phantom wall strips.
function Platform({ seg, allSegs }) {
  const fw    = seg.w * S;
  const fd    = seg.h * S;
  const elevY = (seg.elev || 0) * S;
  const wallH = WALL_ABOVE;
  const wy    = FAIRWAY_Y + wallH / 2;

  const xMin = seg.x - seg.w / 2;
  const xMax = seg.x + seg.w / 2;
  const yMin = seg.y - seg.h / 2;
  const yMax = seg.y + seg.h / 2;

  const others = allSegs ? allSegs.filter(s => s !== seg) : [];

  // Returns y-ranges covered by other segs whose fairway overlaps the wall strip
  function coveredY(wallXMin, wallXMax) {
    const covered = [];
    for (const s of others) {
      const sxMin = s.x - s.w / 2, sxMax = s.x + s.w / 2;
      if (sxMax <= wallXMin || sxMin >= wallXMax) continue;
      const lo = Math.max(s.y - s.h / 2, yMin);
      const hi = Math.min(s.y + s.h / 2, yMax);
      if (lo < hi) covered.push([lo, hi]);
    }
    return covered;
  }

  // Returns x-ranges covered by other segs whose fairway overlaps the wall strip
  function coveredX(wallYMin, wallYMax) {
    const covered = [];
    for (const s of others) {
      const syMin = s.y - s.h / 2, syMax = s.y + s.h / 2;
      if (syMax <= wallYMin || syMin >= wallYMax) continue;
      const lo = Math.max(s.x - s.w / 2, xMin);
      const hi = Math.min(s.x + s.w / 2, xMax);
      if (lo < hi) covered.push([lo, hi]);
    }
    return covered;
  }

  function subtract(fullMin, fullMax, covers) {
    let exposed = [[fullMin, fullMax]];
    for (const [cLo, cHi] of covers) {
      exposed = exposed.flatMap(([a, b]) => {
        if (cHi <= a || cLo >= b) return [[a, b]];
        const res = [];
        if (cLo > a) res.push([a, cLo]);
        if (cHi < b) res.push([cHi, b]);
        return res;
      });
    }
    return exposed.filter(([a, b]) => b - a > 1);
  }

  const leftExp  = subtract(yMin, yMax, coveredY(xMin - ROUGH_W, xMin));
  const rightExp = subtract(yMin, yMax, coveredY(xMax, xMax + ROUGH_W));
  const topExp   = subtract(xMin, xMax, coveredX(yMin - ROUGH_W, yMin));
  const botExp   = subtract(xMin, xMax, coveredX(yMax, yMax + ROUGH_W));

  // Seamless corners: wherever a wall run reaches a platform corner, the side
  // (left/right) walls extend through the full rough margin to own the corner,
  // and the top/bottom walls extend up to the side walls' inner face so the
  // frame meets in clean butt joints — no gaps, no overlapping geometry.
  const EXT_SIDE = ROUGH_W;               // through the corner (game units)
  const EXT_CAP  = (ROUGH - WALL_T) / S;  // up to the side wall's inner face

  const extendY = ([a, b]) => [a === yMin ? a - EXT_SIDE : a, b === yMax ? b + EXT_SIDE : b];
  const extendX = ([a, b]) => [a === xMin ? a - EXT_CAP  : a, b === xMax ? b + EXT_CAP  : b];

  const wallMat = <meshLambertMaterial color="#b5713d" />;
  const lx = -(fw / 2 + ROUGH - WALL_T / 2);
  const rx =   fw / 2 + ROUGH - WALL_T / 2;
  const tz = -(fd / 2 + ROUGH - WALL_T / 2);
  const bz =   fd / 2 + ROUGH - WALL_T / 2;

  return (
    <group position={[wx(seg.x), elevY, wz(seg.y)]}>
      <mesh receiveShadow castShadow>
        <boxGeometry args={[fw + ROUGH * 2, PH, fd + ROUGH * 2]} />
        <meshLambertMaterial color="#0d3d1c" />
      </mesh>
      {/* Rough — fills the strip between fairway edge and wall inner edge, same height as fairway */}
      <mesh position={[0, FAIRWAY_Y, 0]}>
        <boxGeometry args={[fw + (ROUGH - WALL_T) * 2, 0.03, fd + (ROUGH - WALL_T) * 2]} />
        <meshBasicMaterial color="#2d6b3a" />
      </mesh>
      {/* Fairway — 0.001 above rough to prevent Z-fighting, no visible step */}
      <mesh position={[0, FAIRWAY_Y + 0.001, 0]}>
        <boxGeometry args={[fw, 0.03, fd]} />
        <meshBasicMaterial color="#52d46e" />
      </mesh>
      {leftExp.map(extendY).map(([a, b], i) => (
        <mesh key={`l${i}`} position={[lx, wy, ((a + b) / 2 - seg.y) * S]} castShadow>
          <boxGeometry args={[WALL_T, wallH, (b - a) * S]} />
          {wallMat}
        </mesh>
      ))}
      {rightExp.map(extendY).map(([a, b], i) => (
        <mesh key={`r${i}`} position={[rx, wy, ((a + b) / 2 - seg.y) * S]} castShadow>
          <boxGeometry args={[WALL_T, wallH, (b - a) * S]} />
          {wallMat}
        </mesh>
      ))}
      {topExp.map(extendX).map(([a, b], i) => (
        <mesh key={`t${i}`} position={[((a + b) / 2 - seg.x) * S, wy, tz]} castShadow>
          <boxGeometry args={[(b - a) * S, wallH, WALL_T]} />
          {wallMat}
        </mesh>
      ))}
      {botExp.map(extendX).map(([a, b], i) => (
        <mesh key={`b${i}`} position={[((a + b) / 2 - seg.x) * S, wy, bz]} castShadow>
          <boxGeometry args={[(b - a) * S, wallH, WALL_T]} />
          {wallMat}
        </mesh>
      ))}
    </group>
  );
}

export { Platform };
