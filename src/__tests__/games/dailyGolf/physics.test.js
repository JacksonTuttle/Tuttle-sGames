import { describe, it, expect } from 'vitest';
import {
  applyPads, updateFlying, checkCup, autoSelectClub,
  CLUBS, CUP_RADIUS, MAX_CUP_SPEED,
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
