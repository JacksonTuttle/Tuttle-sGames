/**
 * gameLogic.js — American Roulette (38 pockets: 1-36, 0, 00) pure-function
 * engine, mirroring Craps' engine shape (state/events/netPayout) but with
 * no phase/point machine — every spin is independent, every bet resolves
 * (win or lose) and clears on the very next spin. No bet cap; total at
 * risk is bounded only by the player's real balance (same as Craps).
 *
 * Bet catalog is intentionally simple: Straight-Up (any single pocket,
 * incl. 0/00) plus the standard Outside bets (Red/Black, Odd/Even,
 * 1-18/19-36, Dozens, Columns) — no Split/Street/Corner/Six Line inside
 * bets (removed after launch; they cluttered the board and made it hard
 * to read). Bets are an array, not named fields like Craps, since even
 * this smaller catalog (38 + 12 = 50 zones) doesn't fit named object
 * fields cleanly. Each entry has a deterministic `id` (from its type +
 * number, or its outside-bet key) so betting the same zone twice
 * accumulates onto the same entry instead of duplicating — same
 * "accumulate, don't duplicate" behavior as Craps' `bets.place[n] += amount`.
 */

// ── BOARD LAYOUT ─────────────────────────────────────────────────────────────

const RED_NUMBERS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

/** 'red' | 'black' | 'green' — 0 and 00 are green. */
export function numberColor(pocket) {
  if (pocket === '0' || pocket === '00') return 'green';
  return RED_NUMBERS.has(Number(pocket)) ? 'red' : 'black';
}

/** Straight-up zone for any single pocket, incl. '0'/'00'. */
export function straightZone(pocket) {
  return { id: `straight-${pocket}`, type: 'straight', numbers: [String(pocket)] };
}

/** Outside-bet zone descriptor for one of OUTSIDE_KEYS. */
export function outsideZone(key) {
  return { id: `outside-${key}`, type: 'outside', key };
}

/**
 * Every 4-number corner on the 1-36 grid (22 total) — the one inside-bet
 * type brought back after the full inside-bet board was removed for
 * clutter. A corner sits at the intersection of two neighboring streets
 * (felt columns) and two rows: numbers a, a+1, a+3, a+4 where
 * a = 3·street + 1 + row.
 */
export function generateCornerZones() {
  const zones = [];
  for (let s = 0; s < 11; s++) {
    for (let r = 0; r < 2; r++) {
      const a = 3 * s + 1 + r;
      const nums = [a, a + 1, a + 3, a + 4];
      zones.push({ id: `corner-${nums.join('-')}`, type: 'corner', numbers: nums.map(String) });
    }
  }
  return zones;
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
  straight: 35,
  corner: 8,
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

/** What a bare list of bets adds up to. */
export function betsTotal(bets) {
  return (bets || []).reduce((sum, b) => sum + (b.amount || 0), 0);
}

/** Total coins currently at risk across every live bet. */
export function totalAtRisk(state) {
  return betsTotal(state.bets);
}

/**
 * Puts a remembered set of bets back on the board — "same bet as last spin".
 *
 * The board is swept on every spin (resolveSpin returns `bets: []`), which is
 * correct — nothing here is a contract bet — but it means re-placing eight
 * chips across the layout by hand every time you want the same numbers again.
 *
 * Copies each entry rather than reusing it, because the remembered list is held
 * across a spin: handing the same objects back would leave the live board and
 * the memory of it pointing at one thing, so the next bet placed would appear
 * to change what "last spin" was.
 */
export function rebet(state, bets) {
  if (!bets?.length) return state;
  return { ...state, bets: bets.map(b => ({ ...b })) };
}

/** Places (or adds to) a bet on `zone` — a zone descriptor from
 *  straightZone()/outsideZone(). */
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
  // Every bet on the layout resolves on every spin, so this is simply the
  // table total — recorded anyway so the casino tracker reads one field name
  // across all the games rather than special-casing this one.
  let staked = 0;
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
    staked += bet.amount;
  }
  return {
    state: {
      bets: [],
      history: [...prevState.history, { pocket, color: numberColor(pocket) }].slice(-20),
    },
    events,
    netPayout: net,
    staked,
  };
}

/** Full dealer-call phrase for the announcer, e.g. "Seventeen, black!". */
export function pocketCallLine(pocket) {
  if (pocket === '0') return 'Zero!';
  if (pocket === '00') return 'Double zero!';
  const color = numberColor(pocket);
  return `${pocket}, ${color}!`;
}
