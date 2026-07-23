import { describe, it, expect } from 'vitest';
import {
  applyPads, updateFlying, updateRolling, checkCup, autoSelectClub,
  CLUBS, CUP_RADIUS, MAX_CUP_SPEED,
  meterProfile, meterNeedlePos, meterResult,
} from '../../../pages/games/dailyGolf/utils/physics';

// Minimal hole: one big platform with a cup at the top
function makeHole(extra = {}) {
  return {
    tee: { x: 160, y: 500 }, cup: { x: 160, y: 100 },
    segments: [{ x: 160, y: 300, w: 300, h: 560 }],
    bunkers: [], water: [], trees: [], wind: null,
    ...extra,
  };
}

function makeGs(hole, over = {}) {
  return {
    ball: { x: 160, y: 400, z: 0 }, vx: 0, vy: 0, vz: 0,
    trail: [], phase: 'rolling', prevBall: { x: 160, y: 500 },
    strokes: 1, hole, club: 'putter', lipout: 0,
    ...over,
  };
}

describe('applyPads — teleporters', () => {
  it('warps the ball to the exit and re-bases prevBall there', () => {
    const hole = makeHole({ teleporters: [{ from: { x: 160, y: 400, r: 14 }, to: { x: 100, y: 200 } }] });
    const gs = makeGs(hole, { vx: 1, vy: -2 });
    applyPads(gs);
    expect(gs.ball.x).toBe(100);
    expect(gs.ball.y).toBe(200);
    expect(gs.prevBall).toEqual({ x: 100, y: 200 });
    // velocity carries through the warp
    expect(gs.vx).toBe(1);
    expect(gs.vy).toBe(-2);
  });

  it('does nothing when the ball is outside the pad radius', () => {
    const hole = makeHole({ teleporters: [{ from: { x: 160, y: 300, r: 14 }, to: { x: 100, y: 200 } }] });
    const gs = makeGs(hole);
    applyPads(gs);
    expect(gs.ball.x).toBe(160);
    expect(gs.ball.y).toBe(400);
  });
});

describe('applyPads — speed boosts', () => {
  it('pushes the ball while on the pad', () => {
    const hole = makeHole({ boosts: [{ x: 160, y: 400, r: 15, dx: 0, dy: -0.12 }] });
    const gs = makeGs(hole, { vy: -2 });
    applyPads(gs);
    expect(gs.vy).toBeCloseTo(-2.12);
  });

  it('caps total speed at 7', () => {
    const hole = makeHole({ boosts: [{ x: 160, y: 400, r: 15, dx: 5, dy: 5 }] });
    const gs = makeGs(hole, { vx: 5, vy: 5 });
    applyPads(gs);
    expect(Math.hypot(gs.vx, gs.vy)).toBeCloseTo(7);
  });
});

describe('applyPads — bounce pads', () => {
  it('launches a moving ball into flight', () => {
    const hole = makeHole({ bouncers: [{ x: 160, y: 400, r: 14, power: 2.5 }] });
    const gs = makeGs(hole, { vy: -2 });
    applyPads(gs);
    expect(gs.phase).toBe('flying');
    expect(gs.vz).toBe(2.5);
  });

  it('lets a near-stopped ball rest on the pad', () => {
    const hole = makeHole({ bouncers: [{ x: 160, y: 400, r: 14, power: 2.5 }] });
    const gs = makeGs(hole, { vx: 0.1, vy: 0.1 });
    applyPads(gs);
    expect(gs.phase).toBe('rolling');
    expect(gs.vz).toBe(0);
  });
});

describe('updateFlying — landings', () => {
  it('marks water OB when landing off every platform', () => {
    const gs = makeGs(makeHole(), { ball: { x: 10, y: 10, z: 0.4 }, vz: -1, phase: 'flying' });
    updateFlying(gs);
    expect(gs.phase).toBe('water');
  });

  it('marks trees OB when landing in a tree circle off-platform', () => {
    const hole = makeHole({ trees: [{ cx: 10, cy: 10, r: 30 }] });
    const gs = makeGs(hole, { ball: { x: 10, y: 10, z: 0.4 }, vz: -1, phase: 'flying' });
    updateFlying(gs);
    expect(gs.phase).toBe('trees');
  });

  it('kills the bounce when landing in a bunker', () => {
    const hole = makeHole({ bunkers: [{ cx: 160, cy: 400, r: 20 }] });
    const gs = makeGs(hole, { ball: { x: 160, y: 400, z: 0.4 }, vx: 2, vy: -2, vz: -1, phase: 'flying' });
    updateFlying(gs);
    expect(gs.phase).toBe('rolling');
    expect(gs.vx).toBeCloseTo(2 * 0.55);
    expect(gs.vz).toBe(0);
  });
});

describe('checkCup', () => {
  it('sinks a slow ball inside the cup radius', () => {
    const hole = makeHole();
    const gs = makeGs(hole, { ball: { x: 160, y: 100 + CUP_RADIUS - 1, z: 0 }, vy: -1 });
    checkCup(gs);
    expect(gs.phase).toBe('scored');
    expect(gs.ball).toEqual({ x: 160, y: 100, z: 0 });
  });

  it('lips out a ball that arrives too hot', () => {
    const hole = makeHole();
    const gs = makeGs(hole, { ball: { x: 160, y: 100 + 2, z: 0 }, vy: -(MAX_CUP_SPEED + 1) });
    checkCup(gs);
    expect(gs.phase).toBe('rolling');   // unchanged — deflected, not sunk
    expect(gs.lipout).toBe(1);
    // pushed back outside the rim
    expect(Math.hypot(gs.ball.x - 160, gs.ball.y - 100)).toBeGreaterThan(CUP_RADIUS);
  });
});

describe('autoSelectClub', () => {
  const hole = makeHole();
  it('always drives off the tee', () => {
    expect(autoSelectClub(makeGs(hole, { strokes: 0, ball: { x: 160, y: 180, z: 0 } }))).toBe('driver');
  });
  it('putts inside 80, irons inside 230, drives beyond', () => {
    expect(autoSelectClub(makeGs(hole, { ball: { x: 160, y: 170, z: 0 } }))).toBe('putter');
    expect(autoSelectClub(makeGs(hole, { ball: { x: 160, y: 300, z: 0 } }))).toBe('iron');
    expect(autoSelectClub(makeGs(hole, { ball: { x: 160, y: 500, z: 0 } }))).toBe('driver');
  });
});

describe('CLUBS', () => {
  it('driver out-ranges iron out-ranges putter', () => {
    expect(CLUBS.driver.maxPower).toBeGreaterThan(CLUBS.iron.maxPower);
    expect(CLUBS.iron.maxPower).toBeGreaterThan(CLUBS.putter.maxPower);
    expect(CLUBS.putter.loft).toBe(0);   // putter can never cross water
  });
});

describe('rolling across internal seams (invisible-wall regression)', () => {
  // Two touching platforms forming one continuous fairway with a seam at y=300
  const seamHole = () => ({
    segments: [
      { x: 160, y: 400, w: 100, h: 200 },  // y:300-500
      { x: 160, y: 200, w: 100, h: 200 },  // y:100-300
    ],
    bunkers: [], water: [], trees: [], wind: null, green: null, cup: { x: 160, y: 100 },
  });
  const roll = (ball, vx, vy, steps = 5) => {
    const gs = { ball: { ...ball, z: 0 }, vx, vy, vz: 0, trail: [], phase: 'rolling', prevBall: { ...ball }, strokes: 1, hole: seamHole(), club: 'putter', lipout: 0 };
    for (let i = 0; i < steps; i++) updateRolling(gs);
    return gs;
  };

  it('a ball rolling parallel to a seam, just past it, does NOT bounce', () => {
    // The old single-segment inset check bounced here — solid grass all around.
    const gs = roll({ x: 130, y: 303.5 }, 2.5, 0);
    expect(gs.vx).toBeGreaterThan(0);
  });

  it('a ball crossing the seam head-on rolls straight through', () => {
    const gs = roll({ x: 160, y: 320 }, 0, -3, 20);
    expect(gs.ball.y).toBeLessThan(290);
  });

  it('a real outer wall still bounces the ball', () => {
    const gs = roll({ x: 116, y: 400 }, -2.5, 0);
    expect(gs.vx).toBeGreaterThan(0);
  });
});

describe('swing meter', () => {
  it('center of the meter is a perfect green: no angle error, full power', () => {
    const prof = meterProfile('iron', 0.5, 2);
    const res = meterResult(0, prof);
    expect(res.zone).toBe('green');
    expect(res.angleDeg).toBe(0);
    expect(res.powerMult).toBe(1);
  });

  it('zones are nested and ordered green < yellow < orange < 1', () => {
    for (const p of [0, 0.4, 0.8, 1]) {
      const prof = meterProfile('driver', p, 0);
      expect(prof.green).toBeGreaterThan(0);
      expect(prof.yellow).toBeGreaterThan(prof.green);
      expect(prof.orange).toBeGreaterThan(prof.yellow);
      expect(prof.orange).toBeLessThan(1);
    }
  });

  it('more power = faster needle and smaller green', () => {
    const soft = meterProfile('iron', 0.2, 1);
    const hard = meterProfile('iron', 1, 1);
    expect(hard.speed).toBeGreaterThan(soft.speed);
    expect(hard.green).toBeLessThan(soft.green);
  });

  it('driver off the deck has a far smaller green than the same drive off the tee', () => {
    const offTee  = meterProfile('driver', 0.8, 0);
    const offDeck = meterProfile('driver', 0.8, 3);
    expect(offDeck.green).toBeLessThan(offTee.green * 0.6);
    expect(offDeck.speed).toBeGreaterThan(offTee.speed);
  });

  it('the iron is unaffected by stroke count', () => {
    expect(meterProfile('iron', 0.7, 0)).toEqual(meterProfile('iron', 0.7, 5));
  });

  it('error pushes toward the side the needle stopped on', () => {
    const prof = meterProfile('iron', 0.6, 1);
    const left  = meterResult(-(prof.green + 0.05), prof);
    const right = meterResult(prof.green + 0.05, prof);
    expect(left.zone).toBe('yellow');
    expect(left.angleDeg).toBeLessThan(0);
    expect(right.angleDeg).toBeGreaterThan(0);
    expect(Math.abs(left.angleDeg)).toBeCloseTo(Math.abs(right.angleDeg), 6);
  });

  it('a full shank is a big angle with real power loss', () => {
    const prof = meterProfile('driver', 1, 2);
    const res = meterResult(1, prof);
    expect(res.zone).toBe('red');
    expect(Math.abs(res.angleDeg)).toBeGreaterThanOrEqual(11);
    expect(res.powerMult).toBeLessThan(0.95);
  });

  it('the needle starts at the left edge and sweeps a bounded triangle wave', () => {
    expect(meterNeedlePos(0, 1.5)).toBe(-1);
    expect(meterNeedlePos(0.5 / 1.5, 1.5)).toBeCloseTo(1, 6);   // half a cycle later: right edge
    expect(meterNeedlePos(0.25 / 1.5, 1.5)).toBeCloseTo(0, 6);  // quarter cycle: dead center
    for (let t = 0; t < 5; t += 0.037) {
      const pos = meterNeedlePos(t, 2.2);
      expect(pos).toBeGreaterThanOrEqual(-1);
      expect(pos).toBeLessThanOrEqual(1);
    }
  });
});
