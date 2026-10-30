/**
 * coinAudit.js — READING the coin log. Everything the admin tracker does with
 * it, and nothing that writes to it.
 *
 * ── WHY THIS IS A SEPARATE MODULE FROM coinLog.js ───────────────────────────
 *
 * The perf budget is what forced the question, and the answer turned out to be
 * worth more than the bytes. Adding the paginator below to coinLog.js took the
 * first load from 239.2kB to 240.0kB — 48 bytes under the gate — because
 * `startAfter` was a Firestore helper nothing else in the app imported.
 *
 * coinLog.js is on the ENTRY PATH and has to be: `logCoins` is called by the
 * daily bonus and the challenge hooks, which the home screen renders. So every
 * phone downloads it to look at the home screen.
 *
 * And four fifths of what was in it is read by exactly ONE LAZY SCREEN. The
 * source table, the labels, the live feed, the totals, the money view, the
 * ledger check and the balance audit are all CoinTracker's and nobody else's —
 * only `logCoins` and `AUDIT_SOURCE` are wanted anywhere else. Rollup drops
 * unused exports but it keeps a module that something on the path imports, and
 * it cannot drop an import that module itself uses. So the split is the only
 * thing that actually moves the weight, and it moves it into the chunk that
 * uses it.
 *
 * Same lesson as `golfTournament.js`'s default argument and `DailyChallenges`'
 * loot-box import — see the perf section of CLAUDE.md. The difference here is
 * that it paid: the entry chunk came out SMALLER than before the fix that
 * started it.
 */
import {
  deleteDoc, doc, getDocs, limit as fbLimit, onSnapshot, orderBy, query,
  startAfter, where,
} from 'firebase/firestore';
import { db } from '../../firebase';
import { AUDIT_SOURCE, coinLogRef } from './coinLog';
import { gambDayNumber } from './gambDay';

/**
 * Every way a coin can move, and what kind of movement it is.
 *
 * `flow` drives the whole reading of the screen — see the header. A source
 * missing from here is still logged and still shown; it just lands in an
 * "unknown" row, which is the right failure: an unrecognised source should
 * look conspicuous rather than vanish.
 */
export const COIN_SOURCES = {
  // ── Faucets — coins created ──────────────────────────────────────────
  dailyBonus:  { label: 'Daily Bonus',          flow: 'faucet' },
  golf:        { label: 'Golf',                 flow: 'faucet' },
  golfFun:     { label: 'Golf · For Fun',       flow: 'faucet' },
  wordHunt:    { label: 'Word Hunt',            flow: 'faucet' },
  wordHuntFun: { label: 'Word Hunt · For Fun',  flow: 'faucet' },
  // Paid through the for-fun helper and under the for-fun daily cap, but its
  // own row: a room can be six phones paying out at once, and if that ever
  // looks like inflation the admin needs to see WHICH mode it came from.
  wordHuntFriends: { label: 'Word Hunt · Friends', flow: 'faucet' },
  placement:   { label: 'Placements',           flow: 'faucet' },
  // TWO SOURCES, AND THE SPLIT IS NOT COSMETIC. The Mini/Minor/Major tiers go
  // through the daily gambling ledger; the GRAND tier does not, because the
  // pot reaches 25,000,000 and that ledger caps a day at 1,000,000 — it would
  // have refused every honest grand win above the base, silently. The grand is
  // bounded by a rate instead (one a day). reconcile() compares the ledger
  // against the lines, so a single source covering both halves would report
  // every grand winner as a discrepancy — which is precisely the kind of false
  // alarm that makes a clean result stop meaning anything.
  jackpot:     { label: 'Slots Jackpot',        flow: 'faucet' },
  jackpotTier: { label: 'Slots Mini/Minor/Major', flow: 'faucet' },
  sellBack:    { label: 'Sell-Backs',           flow: 'faucet' },
  // Not a faucet like the others: it is the one that is supposed to be rare,
  // and the whole reason an admin is reading this page. Kept separate so it
  // never hides inside a total.
  adminGrant:  { label: 'Admin Grant',          flow: 'faucet' },
  // THE BIGGEST SINGLE LINE THIS PAGE WILL EVER SHOW: a billion coins, paid
  // once per account for finding the eighteen taps in src/utils/easterEgg.js.
  // Its own row because it dwarfs every other faucet put together, and one
  // evening somebody finds it would otherwise read as the economy having run
  // away. Written by the claimEasterEgg Cloud Function with the Admin SDK —
  // the client logger and the coinLog rule both cap a line at ten million.
  easterEgg:   { label: 'Easter Egg',           flow: 'faucet' },

  // ── Sinks — coins destroyed ──────────────────────────────────────────
  shop:        { label: 'Shop',                 flow: 'sink' },
  customTag:   { label: 'Custom Tag',           flow: 'sink' },
  // The tycoon game's own sink, and the reason its upgrades cost coins rather
  // than a quest-only currency: without this the turtle would be a pure
  // faucet, and this page would show it inflating the economy from day one.
  turtleUpgrade: { label: 'Turtle Upgrades',    flow: 'sink' },

  // ── The turtle's two faucets ─────────────────────────────────────────
  turtleIdle:  { label: 'Turtle · Idle',        flow: 'faucet' },
  turtleQuest: { label: 'Turtle · Quests',      flow: 'faucet' },
  // Kept apart from ordinary quest hauls because it is the game's one big
  // multiple, and the whole point of the tracker is that a faucet capable of
  // paying 450,000 in a tap should never be hiding inside another one's total.
  turtleEscape: { label: 'Turtle · Escapes',    flow: 'faucet' },
  // Battles, and a classification worth explaining because the obvious one is
  // wrong. A battle LOOKS like a transfer, and half of it is: when the raider
  // wins he is paid and the victim is docked, two lines that cancel. But when
  // the raider LOSES, his haul was never banked in the first place — there is
  // no line for coins that never moved — and only the victim's winnings are
  // written. That half genuinely mints, exactly as the quest haul would have
  // had nobody been robbed; it simply lands in another player's account.
  //
  // So it is a faucet, and the arithmetic works out right: the transfer half
  // nets to zero on its own, and what is left over in `minted` is the real
  // creation. Marking it 'transfer' would have halved the absolute total and
  // hidden that. Every line here still matches a coin that actually moved,
  // which is what the balance audit depends on.
  turtleBattle: { label: 'Turtle · Battles',    flow: 'faucet' },

  // ITS OWN LINE, AND THE ONLY LINE IN HERE WORTH WATCHING BY ITSELF. A
  // prestige milestone pays 25 million at level 100 and 250 million at 500 -
  // 575 million across a full climb, which is more than every other faucet
  // in this table put together on any ordinary day. Folded into
  // `turtleQuest` it would swamp the number the tracker exists to watch, and
  // the one evening somebody reaches a milestone would read as the turtle
  // economy having run away. Separate, it reads as what it is: a once-per-
  // level prize, five of them in the game's whole lifetime per player.
  turtlePrestigeBonus: { label: 'Turtle · Prestige milestones', flow: 'faucet' },

  // ── Turtle Warfare ───────────────────────────────────────────────────
  //
  // TWO LINES, AND THE SPLIT IS THE POINT. Building is a sink and pays for
  // itself against the treasury, so folding them together would net most of
  // the game to nothing and hide both halves.
  //
  // `turtleWarfare` carries treasury collections AND the cost of building,
  // which is the ordinary loop: mines fill a treasury, the treasury buys
  // walls. It is marked a faucet because the collections are what mint.
  //
  // `turtleWarfareRaid` is kept apart deliberately, and for the same reason
  // the turtle's escapes are. It is the ONE number in that game a forger can
  // mint — the battle runs on the raider's phone with nothing witnessing it —
  // so it is exactly the line somebody auditing this page needs to be able to
  // see on its own rather than averaged into a building total.
  //
  // Classified a faucet rather than a transfer on the same argument as the
  // turtle battle above: the raider's gain is written, and the defender's loss
  // is a treasury they had not collected yet, so no second line cancels it.
  // The coins are real and they are created here.
  turtleWarfare: { label: 'Turtle Warfare',      flow: 'faucet' },
  turtleWarfareRaid: { label: 'Turtle Warfare · Raids', flow: 'faucet' },

  // ── The tiger ────────────────────────────────────────────────────────
  // One faucet and one sink, kept apart from the turtle's for the same reason
  // the turtle's are kept apart from each other: two games sharing a line on
  // this page is two games nobody can tell apart when one of them misbehaves.
  tiger:       { label: 'Tiger',                flow: 'faucet' },
  tigerUpgrade: { label: 'Tiger Upgrades',      flow: 'sink' },

  // ── Wagers — staked, partly returned ─────────────────────────────────
  slots:       { label: 'Slots',                flow: 'wager' },
  craps:       { label: 'Craps',                flow: 'wager' },
  roulette:    { label: 'Roulette',             flow: 'wager' },
  blackjack:   { label: 'Blackjack',            flow: 'wager' },
  // A box is a wager in coin terms: you stake its price and get back only
  // whatever a duplicate refunds. The ITEM is not coins, which is exactly why
  // this reads as a heavy sink and should.
  lootBox:     { label: 'Loot Boxes',           flow: 'wager' },

  // ── Transfers — between players, net zero on the economy ─────────────
  marketBuy:   { label: 'Marketplace · Bought', flow: 'transfer' },
  marketSale:  { label: 'Marketplace · Sold',   flow: 'transfer' },

  // ── The audit correcting itself ──────────────────────────────────────
  // A balance put back to what the ledger says it should be. Shown in the
  // feed like everything else — an admin moving somebody's coins is exactly
  // the kind of thing this page exists to make visible, including when the
  // admin is doing it for a good reason. Held OUT of the expected balance,
  // for the reason spelled out on AUDIT_SOURCE.
  audit:       { label: 'Ledger Correction',    flow: 'faucet' },
};

/**
 * The correction's own source, and why the audit must not count it.
 *
 * A correction sets a balance to what the lines say it should be. If that
 * correction were itself a line, it would raise the expected balance by
 * exactly as much as it raised the real one — the gap would survive the fix,
 * every time, and the Fix button would do nothing but move both numbers. The
 * correction is the thing that reconciles the two, so counting it on both
 * sides is circular by construction.
 *
 * It is still WRITTEN, and still shown in the feed. Invisible is the one thing
 * an admin balance change must never be.
 */

/** The tables whose coins pass through the daily gambling ledger — `gambNet`,
 *  written by settleGamblingRound and bounded by firestore.rules. ONLY these.
 *  Everything else on the list above moves coins by another path, so counting
 *  it in reconcile() would report honest players as discrepancies. */
export const LEDGER_SOURCES = ['slots', 'craps', 'roulette', 'blackjack', 'jackpotTier'];

/** The widest a single line may be. Well above any real movement, so this is
 *  not a game rule — it is what stops a forged line carrying a number so large
 *  it wrecks every total on the page it exists to inform. */

export const sourceLabel = (s) => COIN_SOURCES[s]?.label || s;
export const sourceFlow = (s) => COIN_SOURCES[s]?.flow || 'unknown';


/**
 * The most recent lines, live. Newest first, and capped — this collection only
 * grows, and a screen that tries to hold every coin ever moved stops opening
 * at some point without warning.
 */
export function listenCoinLog(callback, { max = 400 } = {}) {
  const q = query(coinLogRef(), orderBy('at', 'desc'), fbLimit(max));
  return onSnapshot(q,
    snap => callback(snap.docs.map(d => normalizeLine(d.id, d.data()))),
    (e) => { console.error('listenCoinLog failed — the tracker will look empty:', e); callback([]); });
}

/** One doc as the tracker wants it: millis rather than a Timestamp, and the
 *  derived bits worked out once here instead of in five places. */
export function normalizeLine(id, data = {}) {
  const amount = Number(data.amount) || 0;
  const stake = Number(data.stake) || 0;
  const source = data.source || 'unknown';
  return {
    id,
    uid: data.uid || '',
    name: data.name || 'Someone',
    source,
    flow: sourceFlow(source),
    amount,
    stake,
    /** What came back, for a wager: the stake plus the net. */
    returned: stake + amount,
    detail: data.detail || '',
    ledger: LEDGER_SOURCES.includes(source),
    atMs: data.at?.toMillis ? data.at.toMillis() : null,
    pending: !data.at,
  };
}

/**
 * Totals for a set of lines. Used by the header strip, the per-player rows and
 * the per-source rows — one function, so the three cannot disagree.
 *
 * `earned` and `spent` are the two halves of the net, kept apart because "this
 * source moved 400 coins" hides whether that was 400 in or 8,400 in and 8,000
 * out. The second is a busy economy and the first is a trickle.
 */
export function summarize(lines = []) {
  const out = {
    count: lines.length, earned: 0, spent: 0, net: 0, staked: 0,
    biggestGain: 0, biggestLoss: 0,
  };
  for (const l of lines) {
    out.net += l.amount;
    out.staked += l.stake;
    if (l.amount > 0) { out.earned += l.amount; if (l.amount > out.biggestGain) out.biggestGain = l.amount; }
    else if (l.amount < 0) { out.spent += -l.amount; if (l.amount < out.biggestLoss) out.biggestLoss = l.amount; }
  }
  // The house's take as a fraction of everything staked — the number the
  // casino tracker was built for, kept exactly as it was. Only meaningful
  // where something was actually staked, which is why it is null otherwise
  // rather than a misleading zero.
  out.edge = out.staked > 0 ? -out.net / out.staked : null;
  return out;
}

/** Groups lines by a field and summarizes each group, busiest first. */
export function groupBy(lines, key) {
  const map = new Map();
  for (const l of lines) {
    const k = l[key] || 'unknown';
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(l);
  }
  return [...map.entries()]
    .map(([k, list]) => ({
      key: k, name: list[0].name, source: list[0].source, flow: list[0].flow,
      ...summarize(list),
    }))
    .sort((a, b) => (b.earned + b.spent) - (a.earned + a.spent));
}

/**
 * Where the money actually comes from and goes, which is the question the
 * whole screen exists to answer.
 *
 * Faucets and sinks are summed SEPARATELY from transfers, and that separation
 * is the only thing keeping the answer honest: a marketplace sale is one
 * player's gain and another's identical loss, so folding it in would show a
 * busy trading day as runaway inflation while not a single coin was created.
 *
 * `minted` is the number that matters — coins created minus coins destroyed.
 * Positive and growing means the economy is inflating.
 */
export function moneyFlow(lines = []) {
  const out = { created: 0, destroyed: 0, transferred: 0, minted: 0, byFlow: {} };
  for (const l of lines) {
    const flow = l.flow;
    out.byFlow[flow] = (out.byFlow[flow] || 0) + l.amount;
    if (flow === 'transfer') { out.transferred += Math.abs(l.amount) / 2; continue; }
    if (l.amount > 0) out.created += l.amount;
    else out.destroyed += -l.amount;
  }
  out.minted = out.created - out.destroyed;
  return out;
}

/**
 * The one check nobody can forge from a single side: a player's rule-stamped
 * daily gambling ledger against the casino lines they logged for the same day.
 *
 * IT IS A NARROW CHECK, AND THAT IS WHAT MAKES IT USABLE. It compares
 * `gambNet` only — not balances. Coins from the daily bonus, golf, Word Hunt,
 * placements, a marketplace sale or a shop resell never touch `gambNet`, so
 * none of them can produce a gap here; nor can Blackjack, the Slots jackpot or
 * loot boxes, which move coins by other paths. See LEDGER_SOURCES. A clean
 * result means "the casino ledger adds up", which is a smaller claim than
 * "nobody is cheating" and must not be read as the larger one.
 *
 * A small gap is expected and is NOT a finding either: the log is best-effort
 * and drops a line whenever a write fails, and only today's lines are compared
 * against today's ledger. `tolerance` is what keeps that noise off the page.
 */
export function reconcile(users = [], lines = [], { day = gambDayNumber(), tolerance = 0 } = {}) {
  const logged = new Map();
  for (const l of lines) {
    // Counted only if the source really writes the ledger. Lines are
    // immutable, so this also neutralises any written before a source's
    // classification was corrected.
    if (!l.uid || !LEDGER_SOURCES.includes(l.source)) continue;
    logged.set(l.uid, (logged.get(l.uid) || 0) + l.amount);
  }
  return users
    .filter(u => u.gambDay === day)
    .map(u => {
      const ledger = Number(u.gambNet) || 0;
      const seen = logged.get(u.uid) || 0;
      return { uid: u.uid, name: u.displayName || 'Someone', ledger, logged: seen, gap: ledger - seen };
    })
    .filter(r => Math.abs(r.gap) > tolerance)
    .sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap));
}

/**
 * THE BALANCE AUDIT — what a player's coins should be, against what they are.
 *
 * Now that every faucet and sink writes a line, a balance is no longer a
 * number nobody can check. Expected is:
 *
 *     baseline  +  every line logged since the baseline was taken
 *
 * and anything left over is coins that arrived or vanished without a movement
 * behind them. That is the shape of somebody granting themselves money, or
 * taking somebody else's.
 *
 * WHY THERE HAS TO BE A BASELINE, AND WHY IT IS NOT OPTIONAL
 *
 * The log started on the day it shipped. Every balance in the app was built up
 * over months before that, with no lines behind a single coin of it. Computing
 * expected from lines alone would flag EVERY player, with a gap the size of
 * their whole history — a screen of red that means nothing, which an admin
 * would learn to ignore within a day and then miss the one real finding in it.
 *
 * So a player is only audited once somebody has taken a baseline: their
 * balance at a moment in time, recorded on their user doc as `auditBase` and
 * `auditAt`. Before that they are reported as UNAUDITED — not as clean, and
 * not as suspicious. The distinction is the whole difference between a tool
 * that gets read and one that gets dismissed.
 *
 * WHAT A GAP IS AND IS NOT
 *
 * A gap is not proof. Lines are best-effort — a payout whose log write failed
 * leaves a real gap with nobody at fault — and every payout in this app is
 * client-rolled anyway. What a gap IS: a number that should be zero and isn't,
 * with a direction. Positive means coins appeared. That is worth a look, which
 * is all any of this claims to be.
 *
 * AND IT WILL NOT GUESS PAST THE LINES IT HAS. `coverFrom` is the earliest
 * moment `lines` is complete from (see fetchLinesSince). A baseline older than
 * that cannot be measured — the sum would be missing every line in between —
 * so that player is reported `stale`, with no gap and no Fix button. This is
 * not a nicety: the audit was previously fed the 400-line live feed, which made
 * almost every active player show a gap the size of the lines beyond the window,
 * and Fix sets a balance to what the ledger says. On a false gap it does not
 * report coins missing, it makes them missing.
 */
export function auditBalances(users = [], lines = [], { tolerance = 0, coverFrom = null } = {}) {
  const since = new Map();
  for (const l of lines) {
    if (!l.uid || l.source === AUDIT_SOURCE) continue;
    if (!since.has(l.uid)) since.set(l.uid, []);
    since.get(l.uid).push(l);
  }
  const out = [];
  for (const u of users) {
    const actual = typeof u.coins === 'number' ? u.coins : 0;
    const baseAt = u.auditAt?.toMillis ? u.auditAt.toMillis() : (Number(u.auditAt) || 0);
    if (typeof u.auditBase !== 'number' || !baseAt) {
      out.push({ uid: u.uid, name: u.displayName || 'Someone', actual, audited: false });
      continue;
    }
    // The lines do not reach back to this baseline, so there is no honest
    // expected balance to compute. Reported, so the row does not silently
    // disappear, and NOT audited, so nothing offers to act on it.
    if (coverFrom !== null && baseAt < coverFrom) {
      out.push({
        uid: u.uid, name: u.displayName || 'Someone', actual,
        audited: false, stale: true, baseAt,
      });
      continue;
    }
    // Only lines from after the baseline was taken — an older one is already
    // inside the baseline, and counting it twice would invent a gap.
    const mine = (since.get(u.uid) || []).filter(l => l.atMs && l.atMs > baseAt);
    const moved = mine.reduce((sum, l) => sum + l.amount, 0);
    const expected = u.auditBase + moved;
    out.push({
      uid: u.uid, name: u.displayName || 'Someone', audited: true,
      actual, expected, gap: actual - expected, lines: mine.length, baseAt,
    });
  }
  return out
    .filter(r => !r.audited || Math.abs(r.gap) > tolerance)
    .sort((a, b) => Math.abs(b.gap ?? 0) - Math.abs(a.gap ?? 0));
}

/**
 * Admin: delete every line older than `days`.
 *
 * This collection grows with every coin that moves — a for-fun golf round is
 * five lines — so it needs pruning far more than the casino-only version did.
 * The tracker is a live view rather than an archive; a month is more than
 * anyone reads and the rest is only cost.
 *
 * Batched by the query rather than by a cursor: a prune that half-finishes is
 * fine here, since running it again finishes the job.
 */
export async function pruneCoinLog(days = 30) {
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const snap = await getDocs(query(coinLogRef(), where('at', '<', cutoff), fbLimit(400)));
  let removed = 0;
  for (const d of snap.docs) {
    try { await deleteDoc(doc(db, 'coinLog', d.id)); removed += 1; } catch { /* keep going */ }
  }
  return removed;
}

/** How many lines one page of the audit's own read asks for, and the most it
 *  will ever read. Twenty round trips, bounded — see fetchLinesSince. */
export const AUDIT_PAGE = 500;
export const AUDIT_MAX_LINES = 10000;

/**
 * Every line back to `sinceMs`, read on demand rather than watched.
 *
 * ── WHY THE AUDIT CANNOT USE THE FEED, AND WHAT IT COST ─────────────────────
 *
 * The balance audit was handed the SAME array the Feed tab renders: the most
 * recent 400 lines in the whole app, from listenCoinLog. Its arithmetic is
 * `expected = auditBase + every line since the baseline`, so the moment a
 * baseline was older than those 400 lines, every line before the window was
 * simply missing from the sum — and the audit reported a gap the size of
 * everything it could not see.
 *
 * In this app a single for-fun golf round is five lines. Four hundred lines is
 * a busy evening. So the audit reported almost every active player as holding
 * far more than they should, and the FIX BUTTON next to each of those rows
 * sets a balance to what the ledger says. Pressing it on a false gap does not
 * report anything — it destroys the coins. That is the other half of "some of
 * their coins go missing", and it is the worst thing on this page because it
 * is the one action that cannot be undone from it.
 *
 * So the audit reads its own lines, paginated, and says HOW FAR BACK it got:
 *
 *   `coverFrom` — the earliest moment the returned lines are complete from.
 *                 0 means the read reached the start of the log, so nothing is
 *                 missing at all.
 *
 * A player whose baseline predates `coverFrom` cannot be audited and must not
 * be given a gap or a Fix button — see auditBalances, which reports them as
 * `stale` instead. Failing toward "I cannot tell" is the only safe direction
 * for a tool whose action is irreversible.
 *
 * ── ONE ORDER AND NO FILTER, which is a constraint and not a preference ─────
 *
 * A `where('uid', ...)` beside this `orderBy('at')` needs a composite index,
 * and this project has no way to deploy one: there is no firestore.indexes.json
 * and the workflow ships rules only. So this reads every player's lines in one
 * pass and splits them up in memory, which is also fewer round trips than one
 * query per player would be.
 */
export async function fetchLinesSince(sinceMs, { page = AUDIT_PAGE, maxLines = AUDIT_MAX_LINES } = {}) {
  const lines = [];
  let cursor = null;
  while (lines.length < maxLines) {
    const q = cursor
      ? query(coinLogRef(), orderBy('at', 'desc'), startAfter(cursor), fbLimit(page))
      : query(coinLogRef(), orderBy('at', 'desc'), fbLimit(page));
    // Sequential on purpose: each page needs the last document of the one
    // before it as its cursor, so there is nothing here to parallelise.
    const snap = await getDocs(q);
    for (const d of snap.docs) lines.push(normalizeLine(d.id, d.data()));
    // SHORT PAGE MEANS THE END OF THE LOG, and that is the one case where
    // nothing is missing however old a baseline is.
    if (snap.docs.length < page) return { lines, coverFrom: 0, complete: true };
    cursor = snap.docs[snap.docs.length - 1];
    const oldest = lines[lines.length - 1]?.atMs;
    if (oldest !== null && oldest !== undefined && oldest <= sinceMs) {
      return { lines, coverFrom: oldest, complete: true };
    }
  }
  // Hit the ceiling with older lines still unread. Everything newer than the
  // oldest one here is complete; anything baselined before it is not auditable
  // and is reported as such rather than guessed at.
  return { lines, coverFrom: lines[lines.length - 1]?.atMs ?? 0, complete: false };
}

