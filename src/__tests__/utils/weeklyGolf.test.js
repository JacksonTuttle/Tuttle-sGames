import { describe, it, expect, vi } from 'vitest';
import { thisWeekStr, getWeeklyHoles, getDailyHoles } from '../../utils/golf/dailyGolf';
import { HOLES } from '../../pages/games/dailyGolf/utils/courses';

vi.mock('../../firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(), getDoc: vi.fn(), setDoc: vi.fn(), deleteDoc: vi.fn(),
  getDocs: vi.fn(), writeBatch: vi.fn(), collection: vi.fn(), query: vi.fn(),
  where: vi.fn(), orderBy: vi.fn(), limit: vi.fn(), onSnapshot: vi.fn(),
}));

describe('thisWeekStr', () => {
  it('returns a YYYY-MM-DD string that is a Monday', () => {
    const ws = thisWeekStr();
    expect(ws).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const [y, m, d] = ws.split('-').map(Number);
    expect(new Date(Date.UTC(y, m - 1, d)).getUTCDay()).toBe(1); // Monday
  });

  it('is stable across repeated calls (same week key all day)', () => {
    expect(thisWeekStr()).toBe(thisWeekStr());
  });
});

describe('getWeeklyHoles', () => {
  it('returns 18 unique holes from the pool', () => {
    const holes = getWeeklyHoles('2026-07-13', HOLES);
    expect(holes).toHaveLength(18);
    expect(new Set(holes.map(h => h.name)).size).toBe(18);
    for (const h of holes) expect(HOLES).toContain(h);
  });

  it('is deterministic for the same week and different across weeks', () => {
    const a1 = getWeeklyHoles('2026-07-13', HOLES).map(h => h.name);
    const a2 = getWeeklyHoles('2026-07-13', HOLES).map(h => h.name);
    const b  = getWeeklyHoles('2026-07-20', HOLES).map(h => h.name);
    expect(a1).toEqual(a2);
    expect(a1).not.toEqual(b);
  });

  it("does not simply mirror that Monday's daily course (distinct seed)", () => {
    const weekly = getWeeklyHoles('2026-07-13', HOLES).map(h => h.name).slice(0, 5);
    const daily  = getDailyHoles('2026-07-13', HOLES).slice(0, 5).map(h => h.name);
    expect(weekly).not.toEqual(daily);
  });
});
