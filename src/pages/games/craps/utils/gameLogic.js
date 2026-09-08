/**
 * gameLogic.js — Crapless Craps ("Bubble Craps") pure-function engine.
 *
 * Unlike Blackjack's shared table, this is a solo game: one player, one
 * shooter, no `runTransaction`-driven multi-client state machine. All bets
 * and the come-out/point cycle live in a single state object the caller
 * (CrapsGame.jsx) keeps in React state; only the net coin delta per roll
 * touches Firestore.
 *
 * "Crapless" rule: only a 7 ends the come-out roll. Every other total —
 * 2, 3, 4, 5, 6, 8, 9, 10, 11, 12 — becomes the point (11 included; in
 * standard craps 11 is an instant Pass Line winner, but not here). Once a
 * point is up, rolling it again wins for Pass Line; a 7 first ("seven-out")
 * loses for Pass Line and clears every other bet on the table (Come/Don't
 * Come points, Place bets, Hardways).
 *
 * Coin accounting mirrors Blackjack's settlement pattern: placing a bet only
 * updates local state (the stake is never removed from the real balance);
 * resolving a roll returns one net delta — winning bets contribute their
 * PAYOUT only (not stake + payout, since the stake was never deducted),
 * losing bets contribute -stake, standing bets contribute nothing.
 *
 * Working vs. off: Place bets are "off" (can't win or lose) on the come-out
 * roll, same as a real table's default — they only start working once a
 * point is up. Hardways, Field, and the one-roll props (Any Seven, Any
 * Craps, Horn) are always working, come-out or not — that's correct, not a
 * simplification.
 *
 * Simplifications (documented, not bugs):
 *  - Odds are fixed at 1x the flat bet — no 3x-4x-5x style variable odds.
 *  - No Buy/Lay bets or single-combination Hop bets yet — a deliberate
 *    phase-1 scope cut.
 */

// Every non-7 total is a valid point in crapless craps — including 2, 3, 11,
// 12, which can never be points in standard craps — so Place bets cover the
// same full range here, matching a real crapless table.
export const PLACE_NUMBERS = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12];
export const HARDWAY_NUMBERS = [4, 6, 8, 10];
export const CRAPLESS_POINTS = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12];

// True odds behind Pass Line / Come (and their crapless-only 2/3/11/12
// entries); Don't Pass / Don't Come lay the inverse of these.
export const POINT_ODDS = {
  2: [6, 1], 3: [3, 1], 4: [2, 1], 5: [3, 2], 6: [6, 5],
  8: [6, 5], 9: [3, 2], 10: [2, 1], 11: [3, 1], 12: [6, 1],
};
// Place-bet payouts (standard crapless-table odds — below true odds, same
// house-edge shape as every other payout on this table).
//
// 2 AND 12 PAY 11:2, AND THEY USED TO SAY 11:5. Reported as "I believe the
// craps payouts are wrong", and they were: 11:5 is 2.2 against true odds of
// 6:1, which is a 54.3% house edge on that one bet. Every other number on this
// table sits between 1.52% and 7.14%. At the correct 11:2 the 2 and the 12 come
// out at 7.14%, which is the published crapless figure and the dearest bet on
// the layout — as it should be, since they are the hardest numbers to roll.
//
// The engine test could not catch it: it reads the ratio out of THIS TABLE and
// checks the payout matches, so it proves the arithmetic and says nothing about
// whether the odds are right. crapsHouseEdge.test.js derives the edge from the
// 36 dice combinations instead, which is a statement this constant cannot move.
export const PLACE_ODDS = {
  2: [11, 2], 3: [11, 4], 4: [9, 5], 5: [7, 5], 6: [7, 6],
  8: [7, 6], 9: [7, 5], 10: [9, 5], 11: [11, 4], 12: [11, 2],
};
export const HARDWAY_ODDS = { 4: [7, 1], 6: [9, 1], 8: [9, 1], 10: [7, 1] };
// Field: 5/6/7/8 lose (absent from this table); 2 and 12 pay extra.
export const FIELD_PAYOUT = { 2: [2, 1], 3: [1, 1], 4: [1, 1], 9: [1, 1], 10: [1, 1], 11: [1, 1], 12: [3, 1] };

// Casino dealer-call nicknames — shared by the result badge and the
// announcer so both always agree on what a total is called. 4/6/8/10 get an
// extra Easy/Hard qualifier computed from d1 === d2, not baked in here.
export const NUMBER_NICKNAMES = {
  2: 'Snake Eyes', 3: 'Ace-Deuce', 4: 'Little Joe', 5: 'Fever Five',
  6: 'Six', 7: 'Seven', 8: 'Eight', 9: 'Center Field Nine', 10: 'Ten',
  11: 'Yo-Eleven', 12: 'Boxcars',
};

// Full dealer-call phrases for the announcer (the short NUMBER_NICKNAMES
// above are for the on-screen badge). 7 isn't handled here — its call
// depends on come-out vs. point context, not the number alone.
export function numberCallLine(total, isHard) {
  switch (total) {
    case 2: return 'Snake eyes! Two!';
    case 3: return 'Ace-deuce! Three!';
    case 4: return 'Little Joe from Kokomo! Four!';
    case 5: return 'Fever five!';
    case 6: return isHard ? 'Hard six!' : 'Six, easy six!';
    case 8: return isHard ? 'Hard eight!' : 'Easy eight!';
    case 9: return 'Center field nine!';
    case 10: return isHard ? 'Hard ten!' : 'Easy ten!';
    case 11: return 'Yo! Eleven!';
    case 12: return 'Boxcars! Twelve!';
    default: return `${total}!`;
  }
}

export function rollDice() {
  const d1 = 1 + Math.floor(Math.random() * 6);
  const d2 = 1 + Math.floor(Math.random() * 6);
  return { d1, d2, total: d1 + d2 };
}

function emptyLineBet() {
  return { amount: 0, odds: 0 };
}

export function createInitialState() {
  return {
    phase: 'comeOut',   // 'comeOut' | 'point'
    point: null,
    bets: {
      passLine: emptyLineBet(),
      dontPass: emptyLineBet(),
      come: [],       // { point: null|number, amount, odds }
      dontCome: [],
      field: 0,
      place: { 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 8: 0, 9: 0, 10: 0, 11: 0, 12: 0 },
      hardways: { 4: 0, 6: 0, 8: 0, 10: 0 },
      anySeven: 0,
      anyCraps: 0,
      horn: 0,
    },
    history: [],       // recent { d1, d2, total }, most recent last
  };
}

/** Total coins currently at risk across every live bet — for affordability checks. */
export function totalAtRisk(state) {
  const b = state.bets;
  let total = b.passLine.amount + b.passLine.odds + b.dontPass.amount + b.dontPass.odds
    + b.field + b.anySeven + b.anyCraps + b.horn;
  for (const e of b.come) total += e.amount + (e.odds || 0);
  for (const e of b.dontCome) total += e.amount + (e.odds || 0);
  for (const n of PLACE_NUMBERS) total += b.place[n];
  for (const n of HARDWAY_NUMBERS) total += b.hardways[n];
  return total;
}

/** Places a new flat bet. `key` is only used for place/hardways (the number).
 *  Pass Line / Don't Pass can only be bet during the come-out roll — once a
 *  point is up you can only add odds behind what's already there (addOdds
 *  below), same as a real table; everything else can be bet any time. */
export function placeBet(state, betType, amount, key) {
  if (!(amount > 0)) return state;
  const bets = { ...state.bets };
  if (betType === 'passLine' || betType === 'dontPass') {
    if (state.phase !== 'comeOut') return state;
    bets[betType] = { ...bets[betType], amount: bets[betType].amount + amount };
  } else if (betType === 'come' || betType === 'dontCome') {
    bets[betType] = [...bets[betType], { point: null, amount, odds: 0 }];
  } else if (betType === 'field' || betType === 'anySeven' || betType === 'anyCraps' || betType === 'horn') {
    bets[betType] = bets[betType] + amount;
  } else if (betType === 'place') {
    bets.place = { ...bets.place, [key]: bets.place[key] + amount };
  } else if (betType === 'hardways') {
    bets.hardways = { ...bets.hardways, [key]: bets.hardways[key] + amount };
  } else {
    return state;
  }
  return { ...state, bets };
}

/**
 * Adds odds behind Pass Line / Don't Pass (only once a point is up) or a
 * specific live Come/Don't Come point (`key` = that bet's point number).
 */
export function addOdds(state, betType, amount, key) {
  if (!(amount > 0)) return state;
  const bets = { ...state.bets };
  if (betType === 'passLine' || betType === 'dontPass') {
    if (state.phase !== 'point' || bets[betType].amount <= 0) return state;
    bets[betType] = { ...bets[betType], odds: bets[betType].odds + amount };
  } else if (betType === 'come' || betType === 'dontCome') {
    const idx = bets[betType].findIndex(e => e.point === key);
    if (idx === -1) return state;
    const arr = [...bets[betType]];
    arr[idx] = { ...arr[idx], odds: arr[idx].odds + amount };
    bets[betType] = arr;
  } else {
    return state;
  }
  return { ...state, bets };
}

/** Takes down ONE specific bet before it clears the standard way. Pass Line
 *  / Don't Pass — and a Come/Don't Come entry that's already found its own
 *  point — are contract bets and can't be removed once live, same rule as
 *  clearAllBets below; everything else can be taken down any time before a
 *  roll. `key` is the place/hardway number, or the come-point number for a
 *  live come/dontCome entry (omit/null to drop only the not-yet-pointed
 *  ones, which is all a fresh Come/Don't Come tap can ever produce). */
export function removeBet(state, betType, key) {
  const bets = { ...state.bets };
  if (betType === 'passLine' || betType === 'dontPass') {
    return state;
  } else if (betType === 'come' || betType === 'dontCome') {
    if (key != null) return state; // an established point is a contract bet
    bets[betType] = bets[betType].filter(e => e.point != null);
  } else if (betType === 'field' || betType === 'anySeven' || betType === 'anyCraps' || betType === 'horn') {
    bets[betType] = 0;
  } else if (betType === 'place') {
    bets.place = { ...bets.place, [key]: 0 };
  } else if (betType === 'hardways') {
    bets.hardways = { ...bets.hardways, [key]: 0 };
  } else {
    return state;
  }
  return { ...state, bets };
}

/** Clears every live bet EXCEPT Pass Line / Don't Pass — those are "contract"
 *  bets on a real table, live the moment they're placed and can't be picked
 *  back up until they resolve. Does not touch phase/point/history. */
export function clearAllBets(state) {
  return {
    ...state,
    bets: {
      ...createInitialState().bets,
      passLine: state.bets.passLine,
      dontPass: state.bets.dontPass,
    },
  };
}

function payoutFor(amount, ratio) {
  return Math.floor((amount * ratio[0]) / ratio[1]);
}

/**
 * Resolves one dice roll against the current state: settles every affected
 * bet, advances the come-out/point cycle, and returns the new state plus a
 * log of what happened and the net coin change for this roll.
 */
export function resolveRoll(prevState, d1, d2) {
  const total = d1 + d2;
  const isHard = d1 === d2;
  const events = [];
  let net = 0;
  // What this roll actually put at risk, as distinct from what is sitting on
  // the felt. A Craps roll resolves SOME bets and leaves others standing, so
  // the table total would badly overstate a roll where only the Field came
  // down. Accumulated in the same two places the money moves, so a bet type
  // added later cannot be counted in one and forgotten in the other.
  let staked = 0;

  const win = (type, key, amount, ratio) => {
    const payout = payoutFor(amount, ratio);
    events.push({ type, key, result: 'win', amount: payout });
    staked += amount;
    net += payout;
  };
  const lose = (type, key, amount) => {
    if (amount <= 0) return;
    events.push({ type, key, result: 'lose', amount });
    staked += amount;
    net -= amount;
  };

  const bets = {
    ...prevState.bets,
    come: [...prevState.bets.come],
    dontCome: [...prevState.bets.dontCome],
    place: { ...prevState.bets.place },
    hardways: { ...prevState.bets.hardways },
  };
  let { phase, point } = prevState;

  // 1) Field — one-roll bet, always resolves and clears.
  if (bets.field > 0) {
    if (FIELD_PAYOUT[total]) win('field', null, bets.field, FIELD_PAYOUT[total]);
    else lose('field', null, bets.field);
    bets.field = 0;
  }

  // 1b) Any Seven — one-roll bet, 7 pays 4:1.
  if (bets.anySeven > 0) {
    if (total === 7) win('anySeven', null, bets.anySeven, [4, 1]);
    else lose('anySeven', null, bets.anySeven);
    bets.anySeven = 0;
  }

  // 1c) Any Craps — one-roll bet, 2/3/12 pays 7:1.
  if (bets.anyCraps > 0) {
    if (total === 2 || total === 3 || total === 12) win('anyCraps', null, bets.anyCraps, [7, 1]);
    else lose('anyCraps', null, bets.anyCraps);
    bets.anyCraps = 0;
  }

  // 1d) Horn — one-roll bet split 4 ways across 2/3/11/12 (remainder from
  // rounding is simply forfeited, same as every other payout here). Only
  // the winning quarter's stake pays out; the other three quarters lose.
  if (bets.horn > 0) {
    const quarter = Math.floor(bets.horn / 4);
    if (total === 2 || total === 12) {
      win('horn', total, quarter, [30, 1]);
      lose('horn', null, bets.horn - quarter);
    } else if (total === 3 || total === 11) {
      win('horn', total, quarter, [15, 1]);
      lose('horn', null, bets.horn - quarter);
    } else {
      lose('horn', null, bets.horn);
    }
    bets.horn = 0;
  }

  // 2) Hardways — a 7 always kills every live hardway; the number itself
  // wins if rolled hard, loses if rolled easy; anything else leaves it standing.
  for (const n of HARDWAY_NUMBERS) {
    const amt = bets.hardways[n];
    if (amt <= 0) continue;
    if (total === 7) {
      lose('hardway', n, amt);
      bets.hardways[n] = 0;
    } else if (total === n) {
      if (isHard) win('hardway', n, amt, HARDWAY_ODDS[n]);
      else lose('hardway', n, amt);
      bets.hardways[n] = 0;
    }
  }

  // 3) Come / Don't Come — a fresh entry (point: null) treats THIS roll as
  // its own come-out; an established entry resolves against its own point
  // or a 7, independently of the main Pass Line's phase/point.
  const resolveComeArray = (arr, isDont) => {
    const kept = [];
    for (const entry of arr) {
      if (entry.point == null) {
        if (total === 7) {
          // Mirrors Pass Line/Don't Pass: 7 on come-out wins Come, loses Don't Come.
          if (isDont) lose('dontCome', null, entry.amount);
          else win('come', null, entry.amount, [1, 1]);
        } else {
          kept.push({ ...entry, point: total });
        }
      } else if (total === entry.point) {
        if (isDont) {
          lose('dontCome', entry.point, entry.amount + (entry.odds || 0));
        } else {
          win('come', entry.point, entry.amount, [1, 1]);
          if (entry.odds > 0) win('come-odds', entry.point, entry.odds, POINT_ODDS[entry.point]);
        }
      } else if (total === 7) {
        if (isDont) {
          win('dontCome', entry.point, entry.amount, [1, 1]);
          if (entry.odds > 0) {
            const [n, d] = POINT_ODDS[entry.point];
            win('dontCome-odds', entry.point, entry.odds, [d, n]); // lay odds = inverse of true odds
          }
        } else {
          lose('come', entry.point, entry.amount + (entry.odds || 0));
        }
      } else {
        kept.push(entry);
      }
    }
    return kept;
  };
  bets.come = resolveComeArray(bets.come, false);
  bets.dontCome = resolveComeArray(bets.dontCome, true);

  // 4) Place bets — "off" on the come-out roll by default on a real table
  // (they don't win OR lose until a point is up), so this only resolves
  // them at all when phase is already 'point'. Once working: a 7 always
  // kills them; the number itself wins and stays "up" for the next roll;
  // anything else leaves it standing.
  if (phase === 'point') {
    for (const n of PLACE_NUMBERS) {
      const amt = bets.place[n];
      if (amt <= 0) continue;
      if (total === 7) {
        lose('place', n, amt);
        bets.place[n] = 0;
      } else if (total === n) {
        win('place', n, amt, PLACE_ODDS[n]);
      }
    }
  }

  // 5) Pass Line / Don't Pass — the come-out/point cycle itself.
  if (phase === 'comeOut') {
    if (total === 7) {
      if (bets.passLine.amount > 0) {
        win('passLine', null, bets.passLine.amount, [1, 1]);
        bets.passLine = emptyLineBet();
      }
      if (bets.dontPass.amount > 0) {
        lose('dontPass', null, bets.dontPass.amount);
        bets.dontPass = emptyLineBet();
      }
      // phase/point unchanged — still comeOut, still no point
    } else {
      point = total;
      phase = 'point';
      events.push({ type: 'pointEstablished', key: total, result: null, amount: 0 });
    }
  } else {
    if (total === point) {
      if (bets.passLine.amount > 0) {
        win('passLine', point, bets.passLine.amount, [1, 1]);
        if (bets.passLine.odds > 0) win('passLine-odds', point, bets.passLine.odds, POINT_ODDS[point]);
        bets.passLine = emptyLineBet();
      }
      if (bets.dontPass.amount > 0) {
        lose('dontPass', point, bets.dontPass.amount + bets.dontPass.odds);
        bets.dontPass = emptyLineBet();
      }
      phase = 'comeOut';
      point = null;
    } else if (total === 7) {
      if (bets.passLine.amount > 0) {
        lose('passLine', point, bets.passLine.amount + bets.passLine.odds);
        bets.passLine = emptyLineBet();
      }
      if (bets.dontPass.amount > 0) {
        win('dontPass', point, bets.dontPass.amount, [1, 1]);
        if (bets.dontPass.odds > 0) {
          const [n, d] = POINT_ODDS[point];
          win('dontPass-odds', point, bets.dontPass.odds, [d, n]);
        }
        bets.dontPass = emptyLineBet();
      }
      events.push({ type: 'sevenOut', key: null, result: null, amount: 0 });
      phase = 'comeOut';
      point = null;
    }
    // else: total matched neither the point nor 7 — everything stands
  }

  return {
    state: {
      phase,
      point,
      bets,
      history: [...prevState.history, { d1, d2, total }].slice(-20),
    },
    events,
    netPayout: net,
    staked,
  };
}
