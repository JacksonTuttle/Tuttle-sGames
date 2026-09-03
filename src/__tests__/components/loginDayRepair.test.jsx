/**
 * loginDayRepair.test.jsx — the admin control that puts a runaway count back.
 *
 * ── WHAT IT IS REPAIRING ────────────────────────────────────────────────────
 *
 * `users/{uid}` CARRIED `allow write: if isAdminEmail()`, an unconditional
 * bypass taken before any validator ran, so the login ladder's 20-hour cooldown
 * was the one rule the owner never had. Seven app opens in an afternoon were
 * seven days on that one account and paid a Mythic box. The rules bind the
 * owner now — the bypass carves out `lifeDayAt` — but closing the hole does not
 * un-count what was already banked, which is what this control is for.
 *
 * ── THE ONLY WAY THIS FEATURE CAN GO WRONG ──────────────────────────────────
 *
 * A box is coins, and `lifeDays` minus a ladder's watermark is what decides how
 * many boxes are owed. So a repair field that can be typed UPWARDS is a coin
 * faucet with a text box in front of it — one stray zero on 22 banks 200 days
 * and hands over twenty-eight Mythic boxes. Everything below is really one
 * assertion said four ways: it goes down, or it does nothing.
 *
 * The second way it could go wrong is quieter. Dragging the ladder watermarks
 * down alongside the count would "tidy up" the numbers and re-open every box
 * that has already been opened — the same faucet, taking the scenic route. So
 * the write is asserted EXACTLY, not by picking out the field we meant to send.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act } from '@testing-library/react';

const h = vi.hoisted(() => ({ writes: [], guest: false, admin: true, fail: null }));

vi.mock('../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', email: 'me@example.com' } },
}));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => h.guest }));
vi.mock('../../utils/social/admin', async (io) => ({
  ...(await io()), isAdmin: () => h.admin,
}));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}),
  updateDoc: async (_r, data) => {
    if (h.fail) throw Object.assign(new Error('refused'), { code: h.fail });
    h.writes.push(data);
  },
  increment: (n) => ({ __inc: n }),
  serverTimestamp: () => ({ __server: true }),
  getDoc: async () => ({ exists: () => false, data: () => ({}) }),
}));

const { correctLoginDays } = await import('../../utils/economy/loginBoxStore');
const { default: LoginDayRepair } = await import('../../components/LoginDayRepair');

beforeEach(() => { h.writes = []; h.guest = false; h.admin = true; h.fail = null; });

describe('correctLoginDays', () => {
  it('lowers the count, and writes NOTHING ELSE', async () => {
    // Asserted as the whole object. Reaching in for `lifeDays` would pass just
    // as happily with `mythicDaysThrough: 0` sitting beside it, which is the
    // change that would silently re-open every box already opened.
    expect(await correctLoginDays('me', 15, 22)).toBe(true);
    expect(h.writes).toEqual([{ lifeDays: 15 }]);
  });

  it('REFUSES A NUMBER THAT IS NOT LOWER', async () => {
    // The faucet. `lifeDays` minus the watermark is what decides how many boxes
    // are owed, so an upward write pays out — 220 against a watermark of 14
    // banks 206 days, which is twenty-nine Mythic boxes.
    expect(await correctLoginDays('me', 220, 22)).toBe(false);
    expect(await correctLoginDays('me', 23, 22)).toBe(false);
    // Equal is refused too: it writes nothing useful and there is no reason to
    // spend a write, but more to the point the boundary is where an off-by-one
    // would let 23 through.
    expect(await correctLoginDays('me', 22, 22)).toBe(false);
    expect(h.writes).toEqual([]);
  });

  it('refuses junk rather than writing NaN over a real count', async () => {
    // `lifeDays` is arithmetic in loginBoxProgress. One NaN there makes `banked`
    // NaN, `owed` NaN, and the ladder renders as "NaN days" for ever — with no
    // way back, because this control is the only thing that can write the field
    // and it would refuse to lower a NaN.
    expect(await correctLoginDays('me', 'abc', 22)).toBe(false);
    expect(await correctLoginDays('me', undefined, 22)).toBe(false);
    expect(await correctLoginDays('me', -1, 22)).toBe(false);
    expect(h.writes).toEqual([]);
  });

  it('allows zero — a count that was entirely wrong is a real answer', async () => {
    expect(await correctLoginDays('me', 0, 22)).toBe(true);
    expect(h.writes).toEqual([{ lifeDays: 0 }]);
  });

  it('does nothing for a guest, or with no uid', async () => {
    h.guest = true;
    expect(await correctLoginDays('me', 1, 22)).toBe(false);
    h.guest = false;
    expect(await correctLoginDays(null, 1, 22)).toBe(false);
    expect(h.writes).toEqual([]);
  });
});

describe('the control on screen', () => {
  const typeAndSubmit = async (value, current = 22) => {
    const { container } = render(<LoginDayRepair uid="me" current={current} />);
    const input = container.querySelector('#dc-repair-days');
    const button = container.querySelector('.dc-repair button');
    if (input) {
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(
          window.HTMLInputElement.prototype, 'value').set;
        setter.call(input, String(value));
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }
    return { container, input, button };
  };

  it('renders nothing at all for a non-admin', async () => {
    h.admin = false;
    const { container } = render(<LoginDayRepair uid="me" current={22} />);
    expect(container.innerHTML).toBe('');
  });

  it('KEEPS THE BUTTON DEAD for anything that is not lower', async () => {
    // The store refuses these anyway. This is the half a person actually sees:
    // a live button that then silently does nothing is the shape of the bug
    // this whole feature exists to end.
    for (const bad of ['22', '23', '220', '-1', '']) {
      const { button } = await typeAndSubmit(bad);
      expect(button.disabled, `${bad} should not be submittable`).toBe(true);
    }
  });

  it('sends a lower number and says what it did', async () => {
    const { button, container } = await typeAndSubmit('15');
    expect(button.disabled).toBe(false);
    await act(async () => { button.click(); });
    expect(h.writes).toEqual([{ lifeDays: 15 }]);
    expect(container.textContent).toContain('lifeDays is now 15');
  });

  it('says so when the write is refused instead of looking like it worked', async () => {
    // A permission error is the likeliest real failure here — the rules are the
    // control and this is a bypass-shaped write. Swallowing it would leave a
    // screen that read exactly like success and a number that never moved,
    // which is the confusion the whole feature exists to end.
    h.fail = 'permission-denied';
    const { button, container } = await typeAndSubmit('15');
    await act(async () => { button.click(); });
    expect(h.writes).toEqual([]);
    expect(container.textContent).toContain('failed: permission-denied');
  });
});
