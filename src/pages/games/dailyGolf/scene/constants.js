/**
 * constants.js — shared world-scale constants and game→Three.js coordinate
 * helpers for the Daily Golf scene modules.
 */
// ── World → Three.js coordinate helpers ──────────────────────────────────────
export const S        = 0.055;
export const PH       = 1.8;                // platform height
export const ROUGH    = 0.55;               // orange border width beyond fairway
export const BALL_R   = 5 * S;
export const CUP_R    = 11 * S;
export const NUM_ARC = 60; // vertices in trajectory line
// Fairway sits on top of the body; FAIRWAY_Y is where the fairway surface is
// relative to the platform group center (elevY).
export const FAIRWAY_Y = PH / 2 + 0.03;    // = 0.93  (just above body top)

export const wx = (worldX) => (worldX - 160) * S;
export const wz = (worldY) => (worldY - 290) * S;
export const wh = (worldZ) => worldZ * S * 1.8;
export const xw = (tx)    => tx / S + 160;
export const zw = (tz)    => tz / S + 290;

export const MAX_DRAG_3D = 5.0;
export const BALL_W      = 9;               // world-unit tolerance when finding a segment
export const WALL_ABOVE  = 0.55;            // wall height above fairway surface
export const WALL_T      = 0.30;            // visual wall thickness (lip at outer edge of rough)

// Returns the Three.js Y elevation of whichever segment contains world point (x,y)
export function segElevAt(x, y, segments) {
  const seg = segments?.find(s =>
    x >= s.x - s.w / 2 - BALL_W && x <= s.x + s.w / 2 + BALL_W &&
    y >= s.y - s.h / 2 - BALL_W && y <= s.y + s.h / 2 + BALL_W,
  );
  return (seg?.elev || 0) * S;
}

export const ROUGH_W = ROUGH / S; // rough width in game units = 10
