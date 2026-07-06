/**
 * courses.test.js — validates every hole in the course pool against the
 * physics the designs depend on. If a hole regresses (cup reachable in one
 * shot on a par 4+, islands too close so walls break, pads floating off
 * platforms, …) this suite fails and names the hole.
 *
 * Physics facts these rules encode:
 *  - max driver carry ≈ 305 game units (P6.5, 30° loft, g = 0.12)
 *  - wind adds up to ~0.5·|wind|·54² units of drift over a full flight
 *  - SEG_TOL (3) bridges segments closer than ~6 units; the rough ring +
 *    walls extend 10 units past each fairway edge
 */
import { describe, it, expect } from 'vitest';
import { HOLES } from '../../../pages/games/dailyGolf/utils/courses';

const MAX_CARRY = 305;
const MIN_DIST  = { 3: 260, 4: 340, 5: 400 };

const inSeg = (x, y, s, pad = 0) =>
  x >= s.x - s.w / 2 + pad && x <= s.x + s.w / 2 - pad &&
  y >= s.y - s.h / 2 + pad && y <= s.y + s.h / 2 - pad;

const boxGap = (a, b) => {
  const gx = Math.max(0, Math.abs(a.x - b.x) - (a.w + b.w) / 2);
  const gy = Math.max(0, Math.abs(a.y - b.y) - (a.h + b.h) / 2);
  return gx > 0 && gy > 0 ? Math.hypot(gx, gy) : Math.max(gx, gy);
};

const isIslandHole = h =>
  h.water.length >= 1 && h.water.some(w => w.x <= 0 && w.y <= 0 && w.w >= 320 && w.h >= 580);

describe('course pool', () => {
  it('has unique hole names', () => {
    const names = HOLES.map(h => h.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('has a healthy pool size', () => {
    expect(HOLES.length).toBeGreaterThanOrEqual(100);
  });
});

describe.each(HOLES.map(h => [h.name, h]))('%s', (_name, h) => {
  it('uses par 3-5 only', () => {
    expect(h.par).toBeGreaterThanOrEqual(3);
    expect(h.par).toBeLessThanOrEqual(5);
  });

  it('keeps tee and cup safely on a platform', () => {
    expect(h.segments.some(s => inSeg(h.tee.x, h.tee.y, s, 10))).toBe(true);
    expect(h.segments.some(s => inSeg(h.cup.x, h.cup.y, s, 12))).toBe(true);
  });

  it('keeps every segment near the canvas', () => {
    for (const s of h.segments) {
      expect(s.x - s.w / 2).toBeGreaterThanOrEqual(-12);
      expect(s.x + s.w / 2).toBeLessThanOrEqual(332);
      expect(s.y - s.h / 2).toBeGreaterThanOrEqual(-12);
      expect(s.y + s.h / 2).toBeLessThanOrEqual(592);
    }
  });

  it('scales hole length with par', () => {
    const teeCup = Math.hypot(h.cup.x - h.tee.x, h.cup.y - h.tee.y);
    expect(teeCup).toBeGreaterThanOrEqual(MIN_DIST[h.par]);
  });

  it('puts the cup beyond a single wind-assisted flight on par 4+', () => {
    if (h.par < 4) return;
    const teeCup = Math.hypot(h.cup.x - h.tee.x, h.cup.y - h.tee.y);
    const ux = (h.cup.x - h.tee.x) / teeCup, uy = (h.cup.y - h.tee.y) / teeCup;
    const assist = Math.max(0, 0.5 * 54 * 54 * ((h.wind?.dx ?? 0) * ux + (h.wind?.dy ?? 0) * uy));
    expect(teeCup).toBeGreaterThan(MAX_CARRY + assist + 14);
  });

  it('separates islands cleanly (connected or ≥ 24 apart)', () => {
    for (let i = 0; i < h.segments.length; i++) {
      for (let j = i + 1; j < h.segments.length; j++) {
        const gap = boxGap(h.segments[i], h.segments[j]);
        const ok = gap <= 0.01 || gap >= 24;
        if (!ok) throw new Error(`segments ${i} & ${j} gap ${gap.toFixed(1)}`);
      }
    }
  });

  it('keeps every island hop flyable', () => {
    if (!isIslandHole(h)) return;
    for (let i = 1; i < h.segments.length; i++) {
      const a = h.segments[i - 1], b = h.segments[i];
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThanOrEqual(MAX_CARRY);
    }
  });

  it('anchors the green to the cup', () => {
    if (!h.green) return;
    expect(Math.hypot(h.green.cx - h.cup.x, h.green.cy - h.cup.y)).toBeLessThanOrEqual(12);
  });

  it('keeps special pads on platforms', () => {
    const onSeg = (x, y, pad = 6) => h.segments.some(s => inSeg(x, y, s, pad));
    for (const t of (h.teleporters ?? [])) {
      expect(onSeg(t.from.x, t.from.y)).toBe(true);
      expect(onSeg(t.to.x, t.to.y, 10)).toBe(true);
    }
    for (const b of (h.boosts ?? []))   expect(onSeg(b.x, b.y)).toBe(true);
    for (const p of (h.bouncers ?? [])) expect(onSeg(p.x, p.y)).toBe(true);
  });
});
