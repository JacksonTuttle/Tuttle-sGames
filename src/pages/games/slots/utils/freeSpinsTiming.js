/**
 * freeSpinsTiming.js — how long each free-spins card holds.
 *
 * Its own module because a component file must not export constants
 * (react-refresh/only-export-components): the card component and SlotsGame
 * both need these, and the game times the round around them.
 */
export const SPLASH_MS = { start: 2600, retrigger: 1500, jackpot: 3200, end: 2800 };
