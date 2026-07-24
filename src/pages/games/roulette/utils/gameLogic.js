/**
 * gameLogic.js — American Roulette (38 pockets: 1-36, 0, 00) pure-function
 * engine, mirroring Craps' engine shape (state/events/netPayout) but with
 * no phase/point machine — every spin is independent, every bet resolves
 * (win or lose) and clears on the very next spin. No bet cap; total at
 * risk is bounded only by the player's real balance (same as Craps).
 *
 * Bets are an array, not named fields like Craps — the catalog here is
 * ~145 distinct zones (57 splits, 12 streets, 22 corners, 11 six lines,
 * 38 straight-ups, 5 zero-area specials, 12 outside groups), far too many
 * to reasonably model as named object fields. Each entry has a
 * deterministic `id` (from its type + numbers, or its outside-bet key) so
 * betting the same zone twice accumulates onto the same entry instead of
 * duplicating — same "accumulate, don't duplicate" behavior as Craps'
 * `bets.place[n] += amount`.
 */

// ── BOARD LAYOUT ─────────────────────────────────────────────────────────────

// Street s (0-indexed, 0-11) is one column of the felt: [bottom, middle, top].
// (Not called "columns" — that name is reserved for the outside Column bet,
// the 3 groups of 12 that run the other way across the whole board.)
const STREETS = Array.from({ length: 12 }, (_, s) => [3 * s + 1, 3 * s + 2, 3 * s + 3]);

const RED_NUMBERS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

/** 'red' | 'black' | 'green' — 0 and 00 are green. */
export function numberColor(pocket) {
  if (pocket === '0' || pocket === '00') return 'green';
  return RED_NUMBERS.has(Number(pocket)) ? 'red' : 'black';
}

function zoneId(type, numbers) {
  const sorted = [...numbers].map(Number).sort((a, b) => a - b);
  return `${type}-${sorted.join('-')}`;
}

/**
 * Every valid Split/Street/Corner/Six-Line zone, generated once from the
 * felt layout instead of hand-enumerated — the only way ~145 zones stay
 * correct and maintainable. Plus the fixed American zero-area specials
 * (two Trios touching 0, one touching 00, the Top Line, and the 0-00
 * split), which aren't derivable from the 1-36 grid.
 */
export function generateInsideZones() {
  const zones = [];

  for (const st of STREETS) {
    zones.push({ id: zoneId('street', st), type: 'street', numbers: st.map(String) });
  }

  // Splits — vertical (within a street) + horizontal (same row, neighbor streets).
  for (const st of STREETS) {
    zones.push({ id: zoneId('split', [st[0], st[1]]), type: 'split', numbers: [st[0], st[1]].map(String) });
    zones.push({ id: zoneId('split', [st[1], st[2]]), type: 'split', numbers: [st[1], st[2]].map(String) });
  }
  for (let s = 0; s < STREETS.length - 1; s++) {
    for (let r = 0; r < 3; r++) {
      const pair = [STREETS[s][r], STREETS[s + 1][r]];
      zones.push({ id: zoneId('split', pair), type: 'split', numbers: pair.map(String) });
    }
  }

  // Corners — every interior row+street intersection.
  for (let s = 0; s < STREETS.length - 1; s++) {
    for (let r = 0; r < 2; r++) {
      const nums = [STREETS[s][r], STREETS[s][r + 1], STREETS[s + 1][r], STREETS[s + 1][r + 1]];
      zones.push({ id: zoneId('corner', nums), type: 'corner', numbers: nums.map(String) });
    }
  }

  // Six lines — every street-pair boundary.
  for (let s = 0; s < STREETS.length - 1; s++) {
    const nums = [...STREETS[s], ...STREETS[s + 1]];
    zones.push({ id: zoneId('sixline', nums), type: 'sixline', numbers: nums.map(String) });
  }

  // Zero-area specials (American-only; fixed, not grid-derived).
  zones.push({ id: 'trio-0-1-2', type: 'trio', numbers: ['0', '1', '2'] });
  zones.push({ id: 'trio-0-00-2', type: 'trio', numbers: ['0', '00', '2'] });
  zones.push({ id: 'trio-00-2-3', type: 'trio', numbers: ['00', '2', '3'] });
  zones.push({ id: 'topline-0-00-1-2-3', type: 'topline', numbers: ['0', '00', '1', '2', '3'] });
  zones.push({ id: 'split-0-00', type: 'split', numbers: ['0', '00'] });

  return zones;
}

/** Straight-up zone for any single pocket, incl. '0'/'00'. */
export function straightZone(pocket) {
  return { id: `straight-${pocket}`, type: 'straight', numbers: [String(pocket)] };
}

/** Outside-bet zone descriptor for one of OUTSIDE_KEYS. */
export function outsideZone(key) {
  return { id: `outside-${key}`, type: 'outside', key };
}

export const OUTSIDE_KEYS = [
  'red', 'black', 'odd', 'even', 'low', 'high',
  'dozen1', 'dozen2', 'dozen3', 'col1', 'col2', 'col3',
];

export const OUTSIDE_LABELS = {
  red: 'Red', black: 'Black', odd: 'Odd', even: 'Even', low: '1 to 18', high: '19 to 36',
  dozen1: '1st 12', dozen2: '2nd 12', dozen3: '3rd 12', col1: 'Column 1', col2: 'Column 2', col3: 'Column 3',
};

// Payout ratios, all N:1 — winnings only (the stake is never pre-deducted,
// same accounting convention as Craps' payoutFor).
export const PAYOUTS = {
  straight: 35, split: 17, street: 11, corner: 8, sixline: 5, trio: 11, topline: 6,
  outside: {
    red: 1, black: 1, odd: 1, even: 1, low: 1, high: 1,
    dozen1: 2, dozen2: 2, dozen3: 2, col1: 2, col2: 2, col3: 2,
  },
};

/** True if `pocket` wins the named outside bet. 0/00 always lose every one. */
function outsideWins(key, pocket) {
  if (pocket === '0' || pocket === '00') return false;
  const n = Number(pocket);
  switch (key) {
    case 'red': return numberColor(pocket) === 'red';
    case 'black': return numberColor(pocket) === 'black';
    case 'odd': return n % 2 === 1;
    case 'even': return n % 2 === 0;
    case 'low': return n >= 1 && n <= 18;
    case 'high': return n >= 19 && n <= 36;
    case 'dozen1': return n >= 1 && n <= 12;
    case 'dozen2': return n >= 13 && n <= 24;
    case 'dozen3': return n >= 25 && n <= 36;
    case 'col1': return n % 3 === 1;
    case 'col2': return n % 3 === 2;
    case 'col3': return n % 3 === 0;
    default: return false;
  }
}

// ── STATE ────────────────────────────────────────────────────────────────────

export function createInitialState() {
  return { bets: [], history: [] };
}

/** Total coins currently at risk across every live bet. */
export function totalAtRisk(state) {
  return state.bets.reduce((sum, b) => sum + b.amount, 0);
}

/** Places (or adds to) a bet on `zone` — a zone descriptor from
 *  generateInsideZones()/straightZone()/outsideZone(). */
export function placeBet(state, zone, amount) {
  if (!(amount > 0)) return state;
  const idx = state.bets.findIndex(b => b.id === zone.id);
  if (idx === -1) return { ...state, bets: [...state.bets, { ...zone, amount }] };
  const bets = [...state.bets];
  bets[idx] = { ...bets[idx], amount: bets[idx].amount + amount };
  return { ...state, bets };
}

/** Takes down one bet entirely — nothing here is a contract bet (unlike
 *  Craps' Pass Line), since nothing carries over between spins. */
export function removeBet(state, id) {
  return { ...state, bets: state.bets.filter(b => b.id !== id) };
}

/** Clears every live bet. */
export function clearAllBets(state) {
  return { ...state, bets: [] };
}

const ALL_POCKETS = ['0', '00', ...Array.from({ length: 36 }, (_, i) => String(i + 1))];

export function spinWheel() {
  return ALL_POCKETS[Math.floor(Math.random() * ALL_POCKETS.length)];
}

/**
 * Resolves one spin against the current bets: every bet wins or loses (no
 * "stays up" case — unlike Craps' Place bets, nothing here survives a
 * spin), and the table is empty afterward regardless of outcome.
 */
export function resolveSpin(prevState, pocket) {
  const events = [];
  let net = 0;
  for (const bet of prevState.bets) {
    const win = bet.type === 'outside' ? outsideWins(bet.key, pocket) : bet.numbers.includes(pocket);
    const ratio = bet.type === 'outside' ? PAYOUTS.outside[bet.key] : PAYOUTS[bet.type];
    if (win) {
      const amount = bet.amount * ratio;
      events.push({ id: bet.id, type: bet.type, result: 'win', amount });
      net += amount;
    } else {
      events.push({ id: bet.id, type: bet.type, result: 'lose', amount: bet.amount });
      net -= bet.amount;
    }
  }
  return {
    state: {
      bets: [],
      history: [...prevState.history, { pocket, color: numberColor(pocket) }].slice(-20),
    },
    events,
    netPayout: net,
  };
}

/** Full dealer-call phrase for the announcer, e.g. "Seventeen, black!". */
export function pocketCallLine(pocket) {
  if (pocket === '0') return 'Zero!';
  if (pocket === '00') return 'Double zero!';
  const color = numberColor(pocket);
  return `${pocket}, ${color}!`;
}
