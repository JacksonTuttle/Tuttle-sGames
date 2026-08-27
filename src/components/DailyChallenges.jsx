/**
 * DailyChallenges — Tuttle's Challenges: the day's three, on the Games page.
 *
 * One row per difficulty: what to do, how far along you are, and a Claim
 * button once it's done. Claiming pays the matching loot box, which lands in
 * the shop as a free open rather than as coins — the point of a Legendary
 * challenge is the Legendary box, not what it happens to be worth.
 *
 * This sits where the stats card used to. Stats moved to their own tab under
 * Friends: a record is something you look up, and a challenge is something
 * you're part-way through, so the challenge is what earns the space above the
 * games.
 */
import { useEffect, useState } from 'react';
import { auth, db } from '../firebase';
import { doc, onSnapshot } from 'firebase/firestore';
import { isGuest } from '../utils/social/guest';
import { isAdmin } from '../utils/social/admin';
import { todayDateStr } from '../utils/golf/dailyGolf';
import {
  CHALLENGE_TIERS, tierMeta,
  challengeProgress, isChallengeComplete, progressLabel,
} from '../utils/daily/challenges';
import { challengeStateFrom, claimChallengeReward, freeBoxCount } from '../utils/daily/challengeProgress';
import { fetchChallengeEdits, resolveDayChallenges } from '../utils/daily/challengeAdmin';
import { LOOT_TIERS, openLootBox } from '../utils/economy/lootBox';
import { logClientError } from '../utils/errorLog';
import LootBoxOpener from './LootBoxOpener';
import ItemPreview from './ItemPreview';
import LoadingDots from './LoadingDots';
import './DailyChallenges.css';

export default function DailyChallenges() {
  const uid = auth.currentUser?.uid;
  const guest = isGuest(auth.currentUser);
  const admin = isAdmin(auth.currentUser);
  // Frozen for the visit, like the shop's, so a midnight rollover mid-session
  // can't swap the challenge out from under a Claim tap.
  const [date] = useState(todayDateStr);
  const [state, setState] = useState({ prog: {}, claimed: [], claimedIds: [], freeBoxes: {} });
  const [busy, setBusy] = useState(null);
  const [toast, setToast] = useState(null);
  const [opening, setOpening] = useState(null);   // { tier, result }

  // The day's three are PINNED the first time anyone opens the app on a given
  // date — see resolveDayChallenges. Recomputing them on every load is what
  // let a deploy (or an admin retier) swap out a challenge somebody was
  // part-way through, mid-afternoon.
  const [today, setToday] = useState(null);
  useEffect(() => {
    let live = true;
    fetchChallengeEdits()
      .then(async (e) => {
        if (!live) return;
        const day = await resolveDayChallenges(date, e);
        if (live) setToday(day);
      })
      .catch(() => { if (live) setToday(null); });
    return () => { live = false; };
  }, [date]);

  // Live, so progress ticks over as you play in another tab and so a claim
  // reflects immediately without a refetch.
  useEffect(() => {
    if (!uid || guest) return undefined;
    return onSnapshot(
      doc(db, 'users', uid),
      s => setState(challengeStateFrom(s.exists() ? s.data() : {}, date)),
      () => {},
    );
  }, [uid, guest, date]);


  const say = (msg) => { setToast(msg); setTimeout(() => setToast(null), 2600); };

  /**
   * COOLDOWNS ARE NOT ERRORS, and treating them as one is what made this card
   * feel broken.
   *
   * All three challenges finish claimable at once and the obvious thing to do
   * is tap all three. Both writes behind those taps are rate-limited in the
   * rules — a claim, and the box open it chains into — and a rules denial is
   * indistinguishable from a dropped connection at the call site. So the second
   * and third taps failed and the card said to check your connection. It was
   * reported, accurately, as finishing the challenges and not being able to
   * open the boxes.
   *
   * Waiting a moment and going again is the whole fix. The delays add up to
   * comfortably more than either cooldown, and every attempt is a fresh write
   * that the server judges on its own merits — so a genuine refusal (a box
   * already claimed, a real permissions problem) still fails, it just fails
   * after a few seconds instead of instantly.
   *
   * Bounded, and never a loop: four attempts, then the error is reported.
   */
  const RETRY_WAITS_MS = [1200, 2500, 4000];
  const withRetry = async (run) => {
    for (let i = 0; ; i += 1) {
      try {
        return await run();
      } catch (e) {
        if (i >= RETRY_WAITS_MS.length) throw e;
        await new Promise(r => setTimeout(r, RETRY_WAITS_MS[i]));
      }
    }
  };

  /**
   * WHAT TO PUT ON SCREEN WHEN A WRITE FAILS.
   *
   * Not the error. A Firestore rejection reads `PERMISSION_DENIED` or `Missing
   * or insufficient permissions`, and showing that to somebody who has just
   * finished three challenges tells them nothing they can act on — it is how
   * this whole thing came to be reported as the boxes being unopenable.
   *
   * Our own throws ARE worth showing: "Create an account to claim" is the
   * answer to the problem it describes. They are plain Errors; a Firestore one
   * carries a `code`, which is the only reliable way to tell them apart.
   */
  const humanError = (e, fallback) => (e?.code || !e?.message ? fallback : e.message);

  /**
   * Say it on screen AND write it down, which are two different audiences.
   *
   * humanError exists to keep `PERMISSION_DENIED` off a player's screen, and it
   * worked so well that a rules bug ran for three days with nobody able to see
   * anything but "try again in a moment". errorLog only records what nobody
   * caught; everything here is caught on purpose.
   *
   * Only the ones carrying a `code` are worth a line. Those are Firestore's —
   * a refused write, a dropped connection, something genuinely wrong. Our own
   * throws ("Create an account to claim") are plain Errors and are not faults;
   * they are the app working, and logging them would bury the real ones.
   */
  /**
   * `where` IS A PARAMETER BECAUSE ONE LABEL COVERED TWO WRITES.
   *
   * Claiming and opening are separate writes under separate rules — a claim is
   * bounded by the three-a-day count and the free-box cap, an open by a
   * three-second cooldown and the loot-box shape. Both reported as 'ch-claim',
   * so a report saying "Missing or insufficient permissions" named neither, and
   * a fix aimed at the claim looked like it had failed when the fault was
   * actually in the open.
   */
  const report = (e, fallback, where) => {
    if (e?.code) logClientError({ error: e, where });
    say(humanError(e, fallback));
  };

  /**
   * Claim, then open it here and now.
   *
   * Winning a box and being told to go and find it somewhere else is a worse
   * moment than the one the tap-to-open animation exists for, so the reward
   * happens where the work did.
   *
   * The two writes are separate on purpose. The claim credits a free box; the
   * open spends it. If the open fails — connection, a rejected rule — the box
   * is banked and the row offers to open it again, rather than the win
   * evaporating because the second half didn't land.
   */
  const openBox = async (boxId) => {
    const box = LOOT_TIERS.find(t => t.id === boxId);
    if (!box) return;
    const result = await openLootBox(uid, box, { free: true });
    setOpening({ tier: box, result });
  };

  const claim = async (tier, challengeId, held) => {
    setBusy(tier);
    try {
      // The two halves retry SEPARATELY. Claiming banks the box; opening spends
      // it. Wrapping both in one retry would re-run a claim that had already
      // succeeded, and the second attempt is refused as a duplicate — turning a
      // won box into an error message.
      const { boxId } = await withRetry(() => claimChallengeReward(uid, tier, challengeId, held));
      if (boxId) {
        // ITS OWN CATCH, so a failed OPEN is not reported as a failed CLAIM —
        // and so the message tells the truth. The claim has already landed at
        // this point: the box is banked, the row will offer to open it, and
        // "could not claim" would be a lie about work that succeeded.
        try {
          await withRetry(() => openBox(boxId));
        } catch (e) {
          report(e, 'Claimed. Could not open it just now — it is saved for you.', 'ch-openbox');
        }
      }
    } catch (e) {
      report(e, 'Could not claim just now — try again in a moment.', 'ch-claim');
    }
    setBusy(null);
  };

  /** A box that was claimed but whose open didn't land. */
  const openBanked = async (tier) => {
    setBusy(tier);
    try { await withRetry(() => openBox(tierMeta(tier).box)); }
    catch (e) { report(e, 'Could not open it just now — try again in a moment.', 'ch-openbox'); }
    setBusy(null);
  };

  return (
    <div className="dc-card">
      <div className="dc-head">
        <span className="dc-title">🎯 <strong>Tuttle's Challenges</strong></span>
        <span className="dc-sub">Resets at midnight</span>
      </div>

      {guest && (
        <div className="dc-guest">Create an account to take on challenges and win loot boxes.</div>
      )}

      {/* Nothing is drawn until the day has been resolved. Rendering the
          computed set first and swapping to the pinned one a moment later
          would be the very flicker this whole mechanism exists to remove. */}
      {!guest && !today && (
        <div className="dc-guest"><LoadingDots label="Loading today's challenges" /></div>
      )}

      {today && CHALLENGE_TIERS.map(tier => {
        const c = today[tier.id];
        if (!c) return null;
        const done = isChallengeComplete(c, state.prog);
        // By CHALLENGE, not by difficulty. A difficulty is a slot that exists
        // every day, so a stale or unexpected entry in that list silently
        // disables today's Claim button and looks like a rule rather than a
        // bug — which is exactly what it did. An id names one challenge on one
        // day, so a leftover can't hide today's button whatever put it there.
        const claimed = (state.claimedIds || []).includes(c.id);
        const banked = freeBoxCount(state.freeBoxes, tier.box);
        const pct = Math.round(100 * challengeProgress(c, state.prog) / c.target);
        return (
          <div className={`dc-row dc-${tier.tone}`} key={tier.id}>
            <div className="dc-row-main">
              <div className="dc-row-top">
                <span className={`dc-chip dc-chip-${tier.tone}`}>{tier.label}</span>
                <span className="dc-text">{c.text}</span>
              </div>
              <div className="dc-bar" aria-hidden="true">
                <div className={`dc-bar-fill dc-fill-${tier.tone}`} style={{ width: `${pct}%` }} />
              </div>
              <div className="dc-meta">
                <span className="dc-count">{progressLabel(c, state.prog)}</span>
                <span className="dc-prize">wins a {tier.label.toLowerCase() === 'easy' ? 'Uncommon' : tier.label.toLowerCase() === 'medium' ? 'Rare' : 'Legendary'} box</span>
              </div>
            </div>
            {claimed && banked > 0 ? (
              <button className="dc-claim done" disabled={busy === tier.id} onClick={() => openBanked(tier.id)}>
                {busy === tier.id ? '…' : 'Open it'}
              </button>
            ) : claimed ? (
              // Claimed and opened. No button at all — the one that used to
              // sit here pointed at a page that doesn't exist as a route,
              // which is how it managed to be a dead end AND a blank screen.
              <span className="dc-done-mark">✓</span>
            ) : (
              <button
                className="dc-claim"
                disabled={!done || guest || busy === tier.id}
                onClick={() => claim(tier.id, c.id, banked)}
              >
                {busy === tier.id ? '…' : done ? 'Claim' : 'Locked'}
              </button>
            )}
          </div>
        );
      })}

      {admin && (
        // Read-only, admins only. Two reports of an uncollectable box came
        // down to state nobody could see, and guessing at it cost a release
        // each time. This is what the card is actually deciding from.
        <details className="dc-debug">
          <summary>state</summary>
          <code>{JSON.stringify({
            date,
            claimedIds: state.claimedIds || [],
            claimedTiers: state.claimed,
            freeBoxes: state.freeBoxes,
            prog: state.prog,
          })}</code>
        </details>
      )}

      {toast && <div className="dc-toast">{toast}</div>}

      {opening && (
        <LootBoxOpener
          tier={opening.tier}
          result={opening.result}
          preview={opening.result.item ? <ItemPreview item={opening.result.item} priority /> : null}
          previews={opening.result.items
            ? opening.result.items.map(i => <ItemPreview key={i.id} item={i} priority />)
            : null}
          onClose={() => setOpening(null)}
        />
      )}
    </div>
  );
}
