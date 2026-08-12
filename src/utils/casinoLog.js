/**
 * casinoLog.js — a line per bet, for the admin casino tracker.
 *
 * The casino games have always settled as one net coin delta per round. That
 * is all the security rules need — see gamblingLedger.js — but it is nothing
 * to READ. `gambNet` says a player is up 40,000 today and cannot say across
 * how many rounds, at what stakes, or on which game. This collection is the
 * missing detail: one immutable doc per resolved round.
 *
 * WHAT A LINE IS
 *   uid, name  — who
 *   game       — craps | roulette | slots | blackjack
 *   stake      — what was actually at risk on that round
 *   net        — coins won minus coins staked. Negative is a loss, and a
 *                push is a real line with net 0 rather than a missing one.
 *   detail     — a short human string, e.g. the pocket, the dice, the reels
 *   at         — SERVER time. Not the client's clock, which can say anything.
 *
 * `net` is stored rather than "amount won" because net is the number the
 * settlement actually wrote; storing both invites them to disagree, and the
 * won column is stake + net, which is arithmetic rather than a second claim.
 *
 * WHAT THIS IS AND IS NOT EVIDENCE OF
 *
 * Every payout in this app is client-rolled — that is the architecture, and
 * it is why the daily ledger exists. A bet line is therefore what a client
 * SAID happened. The rules bound its shape (server time, sane numbers, your
 * own uid, write-once) and nothing else; a doctored client could log a
 * fiction, and a doctored client could log nothing at all.
 *
 * So the tracker is not a proof of honest play. It is worth having anyway,
 * for the one thing it does prove: coins move through `gambNet`, which is
 * capped and stamped by the rules, and bets are logged on the same code path.
 * A player whose ledger moved further than their logged bets account for did
 * something other than play — and THAT is a comparison the tracker can make
 * and nobody can forge from one side. See reconcile() below, and the
 * Discrepancy column in the tracker.
 *
 * A LOG MUST NEVER COST SOMEBODY THEIR PAYOUT
 *
 * Every write here is fire-and-forget with its errors swallowed. If the log
 * is unwritable — offline, rules refusing, quota — the round still settles.
 * A bookkeeping collection that can break the game it is watching is worse
 * than no bookkeeping at all.
 */
import {
  addDoc, collection, deleteDoc, doc, getDocs, limit as fbLimit,
  onSnapshot, orderBy, query, serverTimestamp, where,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { isGuest } from './guest';
import { gambDayNumber } from './gamblingLedger';

/** The games that settle through the casino path, in the order the tracker
 *  lists them. Anything logging a game not on this list is still recorded —
 *  the tracker would rather show an unknown game than hide a bet. */
export const CASINO_GAMES = {
  slots: 'Slots',
  craps: 'Craps',
  roulette: 'Roulette',
  blackjack: 'Blackjack',
};

/**
 * The games whose coins actually pass through the daily gambling ledger —
 * `gambNet` on the user doc, written by settleGamblingRound and bounded by
 * firestore.rules. ONLY these three.
 *
 * This list is why reconcile() can accuse anybody of anything. A gap between
 * a player's ledger and their logged bets is only meaningful if every coin on
 * one side is a coin on the other, and most of the ways coins move in this
 * app are not casino rounds at all:
 *
 *   · the daily login bonus, Word Hunt, Daily Golf, the weekly games — all
 *     write `coins` and never `gambNet`
 *   · marketplace sales, shop resells, loot boxes — the same
 *   · BLACKJACK, which looks like it belongs here and does not: a round is
 *     settled by whichever client's tick() reaches the payout phase, in a
 *     transaction that writes `coins` and `bjLastSettledRound` and nothing
 *     else. Its lines shipped counted, which would have flagged every single
 *     Blackjack player as a discrepancy.
 *   · the Slots progressive jackpot, which is Slots but is credited by
 *     slotsJackpot.js's own batch.
 *
 * So a line is counted only if its game is on this list, and a caller can
 * still opt out explicitly (the jackpot does). Defaulting OFF for anything
 * unrecognised is the safe direction: a game added later and forgotten shows
 * nothing, rather than showing its players as cheats.
 */
export const LEDGER_GAMES = ['slots', 'craps', 'roulette'];

/**
 * The widest a single line may be. Well above any real round — Slots caps at
 * 500 × 500, and the day's whole net is capped at 1,000,000 — so this is not
 * a game rule, it is what stops a forged line being written with a number so
 * large it wrecks every total on the page it is meant to inform.
 */
export const MAX_BET_RECORD = 10000000;

/** Trimmed hard: this is a caption, not a transcript, and it is written by
 *  the client. Mirrored by the rules. */
export const MAX_DETAIL_LEN = 60;

export const casinoBetsRef = () => collection(db, 'casinoBets');

/**
 * Record one resolved round. Never throws, never blocks — see the header.
 *
 * Guests are skipped rather than refused: they hold no balance, so they have
 * no bets to track and every line they wrote would be noise.
 */
export function logCasinoBet({ uid, name, game, stake, net, detail, ledger } = {}) {
  if (!uid || !game || isGuest()) return Promise.resolve(false);
  const s = Math.round(Number(stake) || 0);
  const n = Math.round(Number(net) || 0);
  if (s < 0 || s > MAX_BET_RECORD || Math.abs(n) > MAX_BET_RECORD) return Promise.resolve(false);
  // Nothing at stake and nothing won is not a round — it is a tap.
  if (s === 0 && n === 0) return Promise.resolve(false);
  // The name is denormalized onto the line so the tracker reads as a list of
  // people rather than a list of uids, and so a later rename doesn't rewrite
  // history. Defaulted from the signed-in account, which is always the player
  // logging their own round.
  return addDoc(casinoBetsRef(), {
    uid,
    name: String(name || auth.currentUser?.displayName || 'Someone').slice(0, 40),
    game: String(game).slice(0, 20),
    stake: s,
    net: n,
    detail: String(detail || '').slice(0, MAX_DETAIL_LEN),
    // Whether this line's coins went through the daily gambling ledger — see
    // LEDGER_GAMES for what does and does not, and why the default is derived
    // from the game rather than passed in. A line held out of the comparison
    // is still recorded and still shown in every total; it is only kept out of
    // the one sum it would falsify.
    ledger: ledger !== false && LEDGER_GAMES.includes(String(game)),
    at: serverTimestamp(),
  }).then(() => true).catch(() => false);
}

/**
 * The most recent lines, live. Newest first, and capped — this collection
 * only grows, and an admin screen that tries to hold every bet ever placed
 * stops opening at some point without warning.
 *
 * Lines still in flight have no `at` yet (the server stamps it), so they are
 * given the local clock for ordering only, flagged `pending`. Without that a
 * bet you just watched happen jumps to the bottom of the table for a second.
 */
export function listenCasinoBets(callback, { max = 300 } = {}) {
  const q = query(casinoBetsRef(), orderBy('at', 'desc'), fbLimit(max));
  return onSnapshot(q,
    snap => callback(snap.docs.map(d => normalizeBet(d.id, d.data()))),
    (e) => { console.error('listenCasinoBets failed — the tracker will look empty:', e); callback([]); });
}

/** One doc as the tracker wants it: millis rather than a Timestamp, and the
 *  won column worked out once here instead of in three places. */
export function normalizeBet(id, data = {}) {
  const stake = Number(data.stake) || 0;
  const net = Number(data.net) || 0;
  return {
    id,
    uid: data.uid || '',
    name: data.name || 'Someone',
    game: data.game || 'unknown',
    stake,
    net,
    won: stake + net,
    detail: data.detail || '',
    ledger: data.ledger !== false,
    atMs: data.at?.toMillis ? data.at.toMillis() : null,
    pending: !data.at,
  };
}

/** Totals for a set of lines. Used for the header strip, the per-player rows
 *  and the per-game rows — one function so the three can never disagree. */
export function summarize(bets = []) {
  const out = {
    rounds: bets.length, wagered: 0, net: 0, wins: 0, losses: 0, pushes: 0,
    biggestWin: 0, biggestLoss: 0,
  };
  for (const b of bets) {
    out.wagered += b.stake;
    out.net += b.net;
    if (b.net > 0) { out.wins += 1; if (b.net > out.biggestWin) out.biggestWin = b.net; }
    else if (b.net < 0) { out.losses += 1; if (b.net < out.biggestLoss) out.biggestLoss = b.net; }
    else out.pushes += 1;
  }
  // The house's take as a fraction of everything wagered, which is the number
  // that says whether a game is paying out as designed. Sign is from the
  // HOUSE's side: positive means the house is up.
  out.edge = out.wagered > 0 ? -out.net / out.wagered : 0;
  return out;
}

/** Groups lines by a field and summarizes each group, biggest wagered first. */
export function groupBy(bets, key) {
  const map = new Map();
  for (const b of bets) {
    const k = b[key] || 'unknown';
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(b);
  }
  return [...map.entries()]
    .map(([k, list]) => ({ key: k, name: list[0].name, game: list[0].game, ...summarize(list) }))
    .sort((a, b) => b.wagered - a.wagered);
}

/**
 * The one check nobody can forge from a single side: a player's rule-stamped
 * daily ledger against the bets they logged for the same day.
 *
 * `gambNet` is written on the same code path as the log and is bounded by
 * firestore.rules; the bet lines are written beside it. If the two disagree,
 * coins moved through the casino path without a round behind them — which is
 * exactly the shape of the thing that prompted this screen.
 *
 * IT IS A NARROW CHECK, AND THAT IS WHAT MAKES IT USABLE. It compares the
 * gambling ledger only — not balances. Coins earned from the daily bonus,
 * Word Hunt, Daily Golf, the weekly games, a marketplace sale or a shop
 * resell never touch `gambNet`, so none of them can produce a gap here; nor
 * can Blackjack or the Slots jackpot, which move coins by other paths. See
 * LEDGER_GAMES. A clean result therefore means "the casino ledger adds up",
 * which is a smaller claim than "nobody is cheating" and must not be read as
 * the larger one.
 *
 * A small gap is expected and is NOT a finding either: the log is best-effort
 * and drops a line whenever a write fails, and only today's lines are compared
 * against today's ledger. `tolerance` is what keeps that noise off the page.
 */
export function reconcile(users = [], bets = [], { day = gambDayNumber(), tolerance = 0 } = {}) {
  const logged = new Map();
  for (const b of bets) {
    // Counted only if the line says so AND its game really writes the ledger.
    // The second half is not redundant: lines are IMMUTABLE, so any written
    // before a game's flag was corrected keep the wrong value forever, and
    // this is what stops those rows accusing somebody a week later. It also
    // means the read side stays right if a write site is ever wired up wrong
    // again.
    if (!b.uid || !b.ledger || !LEDGER_GAMES.includes(b.game)) continue;
    logged.set(b.uid, (logged.get(b.uid) || 0) + b.net);
  }
  return users
    .filter(u => u.gambDay === day)
    .map(u => {
      const ledger = Number(u.gambNet) || 0;
      const seen = logged.get(u.uid) || 0;
      return {
        uid: u.uid,
        name: u.displayName || 'Someone',
        ledger,
        logged: seen,
        gap: ledger - seen,
      };
    })
    .filter(r => Math.abs(r.gap) > tolerance)
    .sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap));
}

/**
 * Admin: delete every line older than `days`. The collection only grows, and
 * the tracker is a live view rather than an archive — a month of history is
 * more than anyone reads and the rest is only cost.
 *
 * Batched by the query rather than by a cursor: a prune that half-finishes is
 * fine here, since running it again finishes the job.
 */
export async function pruneCasinoBets(days = 30) {
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const snap = await getDocs(query(casinoBetsRef(), where('at', '<', cutoff), fbLimit(400)));
  let removed = 0;
  for (const d of snap.docs) {
    try { await deleteDoc(doc(db, 'casinoBets', d.id)); removed += 1; } catch { /* keep going */ }
  }
  return removed;
}
