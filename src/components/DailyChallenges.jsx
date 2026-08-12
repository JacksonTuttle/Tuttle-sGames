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
import { isGuest } from '../utils/guest';
import { isAdmin } from '../utils/admin';
import { todayDateStr } from '../utils/dailyGolf';
import {
  CHALLENGE_TIERS, tierMeta,
  challengeProgress, isChallengeComplete, progressLabel,
} from '../utils/challenges';
import { challengeStateFrom, claimChallengeReward, freeBoxCount } from '../utils/challengeProgress';
import { fetchChallengeEdits, resolveDayChallenges } from '../utils/challengeAdmin';
import { LOOT_TIERS, openLootBox } from '../utils/lootBox';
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

  const claim = async (tier, challengeId) => {
    setBusy(tier);
    try {
      const { boxId } = await claimChallengeReward(uid, tier, challengeId);
      if (boxId) await openBox(boxId);
    } catch (e) {
      say(e?.message || 'Could not claim — check your connection.');
    }
    setBusy(null);
  };

  /** A box that was claimed but whose open didn't land. */
  const openBanked = async (tier) => {
    setBusy(tier);
    try { await openBox(tierMeta(tier).box); }
    catch (e) { say(e?.message || 'Could not open — check your connection.'); }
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
                onClick={() => claim(tier.id, c.id)}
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
