/**
 * coinLog.js — a line for every coin that moves, wherever it moves.
 *
 * ── WRITING ONLY. READING IS IN coinAudit.js, AND THAT SPLIT IS LOAD-BEARING ─
 *
 * `logCoins` is called from the daily bonus and the challenge hooks, which the
 * HOME SCREEN renders — so this module is in the entry chunk and every phone
 * downloads it to look at the home screen. Everything that READS the log is
 * admin-only: the source table, the labels, the live feed, the totals, the
 * money view, the ledger check and the balance audit are between them about
 * four fifths of what used to be in here, used by exactly one lazy screen.
 *
 * The perf budget is what noticed. See the header of coinAudit.js; the short
 * version is that only `logCoins` and `AUDIT_SOURCE` are wanted outside the
 * tracker, so only those live here.
 *
 * This started as a casino bet log. It answered "how is Slots doing?" and
 * nothing else, which turned out to be the smaller half of the question: the
 * casino is one faucet among a dozen, and a balance that looks wrong is
 * usually wrong somewhere else entirely. So it now covers the lot — the daily
 * bonus, golf, Word Hunt, placements, the shop, loot boxes, the marketplace,
 * sell-backs, admin grants and the casino — and the tracker can say where the
 * money actually comes from and where it goes.
 *
 * WHAT A LINE IS
 *   uid, name  — who
 *   source     — which faucet, sink or table (see COIN_SOURCES)
 *   amount     — the SIGNED coin delta. Negative is money leaving.
 *   stake      — what was risked or spent to get it. Only meaningful where
 *                something was staked (a bet, a box); zero for a bonus.
 *   detail     — a short human string: the dice, the pocket, the item bought
 *   at         — SERVER time. Not the client's clock, which can say anything.
 *
 * WHY BOTH `amount` AND `stake`
 *
 * A 20,000 loot box that refunds 18,000 as a duplicate is a 2,000 loss on a
 * 20,000 stake. Net alone loses the size of what was happening, and stake
 * alone loses the outcome. Keeping both is what lets one screen show the coin
 * flow AND the house edge that the casino tracker was built for.
 *
 * WHERE MONEY COMES FROM AND GOES — the `flow` on each source:
 *   faucet    coins created from nothing (a bonus, a payout, a placement)
 *   sink      coins destroyed (a shop purchase, a custom tag)
 *   wager     staked and partly returned; the difference is a sink
 *   transfer  moved between two players, so the economy nets to zero
 *
 * That distinction is the whole point of the screen. Adding faucets and
 * transfers together produces a number that means nothing: a busy marketplace
 * would look like runaway inflation while creating no coins at all.
 *
 * WHAT THIS IS AND IS NOT EVIDENCE OF
 *
 * Payouts in this app are client-rolled — that is the architecture, and it is
 * why the daily gambling ledger exists. A line is therefore what a client SAID
 * happened. The rules bound its shape (server time, sane numbers, your own
 * uid, write-once) and nothing else; a doctored client could log a fiction, or
 * log nothing at all.
 *
 * The one thing it can prove is a MISMATCH: `gambNet` is stamped and capped by
 * the rules, and the casino lines are written beside it, so a ledger that moved
 * further than the lines account for is a discrepancy neither side can forge
 * alone. See reconcile(), and read its comment before trusting a clean result
 * — it covers three of the sources below and none of the others.
 *
 * A LOG MUST NEVER COST SOMEBODY THEIR COINS
 *
 * Every write here is fire-and-forget with its errors swallowed. If the log is
 * unwritable — offline, rules refusing, quota — the payout still lands. A
 * bookkeeping collection that can break the thing it is watching is worse than
 * no bookkeeping at all.
 */
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '../../firebase';
import { isGuest } from '../social/guest';

export const AUDIT_SOURCE = 'audit';

export const MAX_COIN_RECORD = 10000000;

/** A caption, not a transcript, and written by the client. Mirrored by the
 *  rules. */
export const MAX_DETAIL_LEN = 60;

export const coinLogRef = () => collection(db, 'coinLog');

/**
 * Record one coin movement. Never throws, never blocks — see the header.
 *
 * Guests are skipped rather than refused: they hold no balance, so nothing
 * they do moves a coin and every line they wrote would be noise.
 */
export function logCoins({ uid, name, source, amount, stake = 0, detail } = {}) {
  if (!uid || !source || isGuest()) return Promise.resolve(false);
  const a = Math.round(Number(amount) || 0);
  const s = Math.round(Number(stake) || 0);
  if (Math.abs(a) > MAX_COIN_RECORD || s < 0 || s > MAX_COIN_RECORD) return Promise.resolve(false);
  // Nothing moved and nothing was staked is not an event.
  if (a === 0 && s === 0) return Promise.resolve(false);
  // The name is denormalized onto the line so the tracker reads as a list of
  // people rather than uids, and so a later rename doesn't rewrite history.
  //
  // The try/catch is around the CALL, not just the promise, and that is not
  // belt-and-braces. `.catch()` only covers a promise that rejects; anything
  // that throws before one exists — a missing SDK, a module that failed to
  // load — comes straight back out at the caller, and the caller is a payout.
  // "Never costs somebody their coins" has to hold for both, or it is not a
  // guarantee, it is a hope about which kind of failure happens.
  try {
    return addDoc(coinLogRef(), {
      uid,
      // THE FALLBACK ONLY APPLIES TO YOUR OWN LINE. An admin may now write a
      // line about another player (see the coinLog create rule), and the
      // signed-in name is the ADMIN's — so falling back to it would label a
      // grant with the name of the person who made it while the uid said
      // somebody else. The tracker shows the name, so the row would read as
      // the admin granting themselves coins. 'Someone' is honest; the uid is
      // what the audit actually joins on.
      name: String(name
        || (uid === auth.currentUser?.uid ? auth.currentUser?.displayName : '')
        || 'Someone').slice(0, 40),
      source: String(source).slice(0, 24),
      amount: a,
      stake: s,
      detail: String(detail || '').slice(0, MAX_DETAIL_LEN),
      at: serverTimestamp(),
    }).then(() => true).catch(() => false);
  } catch {
    return Promise.resolve(false);
  }
}

