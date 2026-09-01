/**
 * chipLooks.test.js — every chip a player can bet has a colour.
 *
 * ── THE GAP THIS FILLS ──────────────────────────────────────────────────────
 *
 * Blackjack, Craps and Roulette each carried a byte-identical copy of the chip
 * palette. That on its own is untidy. What made it a bug waiting to happen is
 * the ASYMMETRY: the DENOMINATIONS were already shared — one exported array,
 * imported by all three tables — while the colours that render them were not.
 *
 * So adding a 2500 chip to BET_DENOMINATIONS, a one-line change in the file
 * that looks like the single source of truth, would have rendered it as
 * `--chip-color: undefined` on all three tables at once: a colourless,
 * unreadable chip with a money value on it. Nothing would have failed, because
 * no test in the repo referenced CHIP_COLORS at all.
 *
 * The palette now lives in one module beside a function that asserts the two
 * halves agree, and this file is what asks.
 */
import { describe, it, expect } from 'vitest';
import { BET_DENOMINATIONS } from '../../../pages/games/blackjack/utils/gameLogic';
import {
  CHIP_COLORS, CHIP_TEXT_COLORS, chipColorForAmount, chipTextColorForAmount,
  largestChipDenomination, chipDenominationsAreColoured,
} from '../../../utils/casino/chipLooks';

describe('every bettable chip has a colour', () => {
  it('covers EVERY denomination, not just the ones drawn today', () => {
    // The one that matters. Sabotage: delete `1000: '#d4af6a'` from
    // CHIP_COLORS and this fails; before the palette was shared, nothing did.
    for (const d of BET_DENOMINATIONS) {
      expect(CHIP_COLORS[d], `the ${d} chip has no colour and renders blank`)
        .toBeTruthy();
    }
    expect(chipDenominationsAreColoured()).toBe(true);
  });

  it('has no colour for a denomination nobody can bet', () => {
    // The other direction: a palette entry with no chip is a dead value that
    // makes the map look more complete than it is.
    for (const key of Object.keys(CHIP_COLORS)) {
      expect(BET_DENOMINATIONS, `${key} is coloured but cannot be bet`)
        .toContain(Number(key));
    }
  });

  it('gives every colour a real hex value', () => {
    for (const [d, c] of Object.entries(CHIP_COLORS)) {
      expect(c, `the ${d} chip's colour is not a hex value`).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
});

describe('picking the chip for a stack', () => {
  it('takes the biggest chip that fits', () => {
    expect(largestChipDenomination(1)).toBe(1);
    expect(largestChipDenomination(7)).toBe(5);
    expect(largestChipDenomination(999)).toBe(500);
    expect(largestChipDenomination(1000)).toBe(1000);
    expect(largestChipDenomination(50000)).toBe(1000);
  });

  it('falls back to the smallest chip below the lowest bet', () => {
    // A stack of zero should still draw as something rather than as undefined.
    expect(largestChipDenomination(0)).toBe(BET_DENOMINATIONS[0]);
    expect(chipColorForAmount(0)).toBeTruthy();
  });

  it('colours a stack by the chip it draws as', () => {
    expect(chipColorForAmount(7)).toBe(CHIP_COLORS[5]);
    expect(chipColorForAmount(1200)).toBe(CHIP_COLORS[1000]);
  });
});

describe('text on the chip', () => {
  it('puts dark text on the pale chip and white on the rest', () => {
    // The 1 chip is near-white; white text on it is invisible, which is a
    // contrast bug on the smallest and most-used chip in the game.
    expect(chipTextColorForAmount(1)).toBe(CHIP_TEXT_COLORS[1]);
    expect(chipTextColorForAmount(1)).not.toBe('#fff');
    for (const d of BET_DENOMINATIONS.filter(x => x !== 1)) {
      expect(chipTextColorForAmount(d)).toBe('#fff');
    }
  });

  it('never returns undefined, whatever it is handed', () => {
    for (const amount of [0, -5, 3.5, 1e9, NaN]) {
      expect(chipTextColorForAmount(amount)).toBeTruthy();
    }
  });
});
