/**
 * payoutRefused.test.jsx — a refused casino payout reaches the screen.
 *
 * ── THE OTHER HALF OF A FIX ─────────────────────────────────────────────────
 *
 * "The coins payout on Tuttle Slot Time isn't working."
 *
 * Every slots, craps and roulette settlement used to fail silently. The first
 * fix put the refusal in the error log with its cause and made the settle
 * functions return whether the coins moved; this is the player's half. It is
 * deliberately not the win flash — gold and three rem tall is the costume of a
 * payout, which is exactly what this is not.
 *
 * The scans at the end are the part that matters most: every settle call on
 * every casino screen has to look at the answer, because a refusal that one
 * call site ignores is the original bug, on that one path, again.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import fs from 'node:fs';
import PayoutRefused, { PAYOUT_REFUSED_MS } from '../../components/PayoutRefused';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('the pill', () => {
  it('shows nothing until there is something to say', () => {
    render(<PayoutRefused at={null} />);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('SAYS THE COINS DID NOT CHANGE, as an alert', () => {
    render(<PayoutRefused at={1000} />);
    const el = screen.getByRole('alert');
    expect(el.textContent).toMatch(/didn.t save/i);
    expect(el.textContent, 'the message does not say what happened to the coins')
      .toMatch(/coins were not changed/i);
  });

  it('stays longer than a win flash, then goes', () => {
    // A person who has just been told their coins did not arrive reads it
    // twice. The flashes run 2.6s; this must outlast them.
    expect(PAYOUT_REFUSED_MS).toBeGreaterThan(2600);
    render(<PayoutRefused at={1000} />);
    act(() => { vi.advanceTimersByTime(PAYOUT_REFUSED_MS - 100); });
    expect(screen.queryByRole('alert')).not.toBeNull();
    act(() => { vi.advanceTimersByTime(200); });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('comes back for a second refusal', () => {
    const { rerender } = render(<PayoutRefused at={1000} />);
    act(() => { vi.advanceTimersByTime(PAYOUT_REFUSED_MS + 100); });
    expect(screen.queryByRole('alert')).toBeNull();
    rerender(<PayoutRefused at={2000} />);
    expect(screen.queryByRole('alert')).not.toBeNull();
  });
});

describe('every casino screen shows it, on every settlement', () => {
  const screens = [
    ['src/pages/games/slots/SlotsGame.jsx', 'settleSlotsSpin'],
    ['src/pages/games/craps/CrapsGame.jsx', 'settleCrapsRoll'],
    ['src/pages/games/roulette/RouletteGame.jsx', 'settleRouletteRoll'],
  ];

  it.each(screens)('%s mounts the pill', (file) => {
    const src = fs.readFileSync(file, 'utf8');
    expect(src).toMatch(/<PayoutRefused at=\{refusedAt\} \/>/);
  });

  it.each(screens)('%s looks at the answer of EVERY settle call', (file, fn) => {
    const src = fs.readFileSync(file, 'utf8');
    // Every call to the settle function, excluding its import and — in slots
    // — the one place it is wrapped, must be followed by `.then(ok`.
    const calls = [...src.matchAll(new RegExp(`${fn}\\(`, 'g'))]
      .filter(m => !/import/.test(src.slice(Math.max(0, m.index - 40), m.index)));
    expect(calls.length, `no ${fn} call found — the scan is blind`).toBeGreaterThan(0);
    for (const m of calls) {
      const after = src.slice(m.index, m.index + 160);
      expect(after, `${file}: a ${fn} call ignores whether the coins moved — a refusal on that path is silent again`)
        .toMatch(/\.then\(ok => \{ if \(ok === false\) setRefusedAt\(Date\.now\(\)\); \}\)/);
    }
  });

  it('slots settles through ONE helper, so a fifth call site cannot forget', () => {
    // Exactly one direct call — the helper's own — and everything else goes
    // through it. A second direct call is a settlement nobody watches.
    const src = fs.readFileSync('src/pages/games/slots/SlotsGame.jsx', 'utf8');
    expect((src.match(/settleSlotsSpin\(myUid/g) || []).length).toBe(1);
    expect(src).toMatch(/const settleOrWarn = useCallback\(/);
    // A plain spin, a jackpot spin, the free-spins session, the pick-em.
    expect((src.match(/settleOrWarn\(/g) || []).length).toBeGreaterThanOrEqual(4);
  });
});
