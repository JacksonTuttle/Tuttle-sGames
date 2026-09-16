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
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { auth, db } from '../firebase';
import { doc, onSnapshot } from 'firebase/firestore';
import { isGuest } from '../utils/social/guest';
import GuestUpsell from './GuestUpsell';
import { isAdmin } from '../utils/social/admin';
import { todayDateStr } from '../utils/golf/dailyGolf';
import {
  CHALLENGE_TIERS, tierMeta,
  challengeProgress, isChallengeComplete, progressLabel,
} from '../utils/daily/challenges';
import { challengeStateFrom, claimChallengeReward, freeBoxCount } from '../utils/daily/challengeProgress';
import { loginBoxProgress } from '../utils/economy/loginBoxes';
import { fetchChallengeEdits, resolveDayChallenges } from '../utils/daily/challengeDay';
import { logClientError } from '../utils/errorLog';
import { prefetchModule } from '../utils/prefetchModule';
import { CURRENT_VERSION } from '../utils/appVersion';
import LoadingDots from './LoadingDots';
import { challengeSummary } from '../utils/daily/challengeSummary';
import Collapsible from './Collapsible';
import './DailyChallenges.css';

/**
 * ── THE REWARD ART IS LOADED WHEN A BOX IS OPENED, NOT BEFORE ───────────────
 *
 * ItemPreview draws whatever came out of a loot box, so it reaches every piece
 * of art in the game: ItemPreview → Turtle → turtle.js (85kB of simulation) and
 * ItemPreview → Tiger → gearArt.jsx. None of it renders until somebody actually
 * opens a box.
 *
 * It was a static import, and this component is on the home screen —
 * HomePage → GamesPage → DailyChallenges — so every phone opening the app
 * downloaded the entire reward catalogue before it could show the menu. Nothing
 * failed and nothing looked wrong; the app was just slower to start than it
 * needed to be, for everybody, all the time.
 *
 * lootBox.js goes the same way for the same reason, except it is not a
 * component: LOOT_TIERS and openLootBox are only ever touched inside the tap
 * handler, so it can simply be imported there.
 *
 * bundleBudget.mjs fails the build if either becomes reachable from the entry
 * chunk again. Without that this comes back the first time somebody adds an
 * import that looks harmless, which is exactly how it got here.
 */
const ItemPreview = lazy(() => import('./ItemPreview'));
/**
 * LootBoxOpener HAS TO BE LAZY TOO, and finding that out is why this was
 * measured rather than reasoned about.
 *
 * Deferring ItemPreview alone changed nothing: LootBoxOpener imports it as
 * well, LootBoxOpener was static, and one remaining static path is all it takes
 * — the bundler needs EVERY route to a module to be dynamic before the module
 * can leave the chunk. The rebuild said turtle.js was still there, in exactly
 * the same place, which no amount of reading either file would have suggested.
 *
 * They share a chunk, which is right: nothing ever opens a box without showing
 * what came out of it.
 */
const LootBoxOpener = lazy(() => import('./LootBoxOpener'));

/**
 * Lazy for the same reason, and with a stronger one behind it: this card is on
 * the home screen, so anything it imports statically is downloaded by every
 * phone before anybody has tapped anything — and this renders for one account.
 */
const LoginDayRepair = lazy(() => import('./LoginDayRepair'));

/**
 * ── THE LOOT TABLE IS FETCHED IN PARALLEL AT BOOT, NOT ON THE TAP ───────────
 *
 * lootBox.js pulls in the shop catalogue, the dark-matter items and the escrow
 * rules — 16kB gzipped — and none of it is needed to draw a challenge row. But
 * it is needed the instant somebody taps Claim, and that tap is the moment a
 * player collects something they earned.
 *
 * So the import is STARTED here, at module scope, and awaited in the handler.
 * It leaves the entry chunk (an `import()` is always a split point) but the
 * fetch begins as soon as the app boots, in parallel with everything else,
 * rather than when the button is pressed. By the time anyone has finished a
 * challenge it has long since arrived.
 *
 * ── AND IT IS AT MODULE SCOPE FOR A SECOND REASON ──────────────────────────
 *
 * `await import()` INSIDE the handler broke two tests, and they were right to
 * break. Once vitest installs fake timers a dynamic import never resolves at
 * all — not on advanceTimersByTimeAsync, not after switching back to real
 * timers — so the claim-retry tests, which are fake-timer tests covering a real
 * reported failure ("she completed the daily tasks but can't open the boxes"),
 * saw the box never open.
 *
 * Weakening those to keep a 16kB saving would have been the wrong trade. Here
 * the import starts when the module is evaluated, which is before any test
 * installs fake timers, so it resolves normally — and the production behaviour
 * is better than the version that broke them.
 *
 * ── AND IT GOES THROUGH prefetchModule, WHICH IS NOT DECORATION ─────────────
 *
 * It used to be a bare `import()` held in this const. A promise sitting in a
 * const has no handler on it until the Claim tap attaches one, so a chunk that
 * would not load rejected into `window.onunhandledrejection` and the app filed
 * a crash report about a deploy — "Importing a module script failed.",
 * `where: promise`, `/home`. See utils/prefetchModule.js for the whole story,
 * including why a failed prefetch used to break Claim for the rest of the
 * session.
 */
const lootBoxModule = prefetchModule(() => import('../utils/economy/lootBox'));

/**
 * The thank-you ladders' WRITES, started at boot and awaited where they are
 * used — the same trick as lootBoxModule above, for the same two reasons.
 *
 * loginBoxes.js (the arithmetic) stays a static import, because the card cannot
 * draw a progress bar without it. loginBoxStore.js is only ever touched inside
 * an effect or a tap handler, so nothing needs it to render the first frame.
 *
 * Worth 0.3kB gzipped on every launch, which sounds like nothing until you
 * notice this feature came in at 1.1kB over a budget that was already at its
 * ceiling. Module scope rather than `await import()` in the handler, because a
 * dynamic import never resolves once a test installs fake timers.
 *
 * Through prefetchModule for the same reason as lootBoxModule above. This one
 * looked safer because the effect below does end in a `.catch` — it is not. The
 * effect is gated on `me`, which arrives from a Firestore snapshot, so the catch
 * goes on a round-trip after the import was started and the browser has long
 * since decided the rejection was nobody's.
 */
const loginBoxModule = prefetchModule(() => import('../utils/economy/loginBoxStore'));

export default function DailyChallenges() {
  const uid = auth.currentUser?.uid;
  const guest = isGuest(auth.currentUser);
  const admin = isAdmin(auth.currentUser);
  // Frozen for the visit, like the shop's, so a midnight rollover mid-session
  // can't swap the challenge out from under a Claim tap.
  const [date] = useState(todayDateStr);
  const [state, setState] = useState({ prog: {}, claimed: [], claimedIds: [], freeBoxes: {} });
  // The raw user document, kept alongside the shaped challenge state because
  // the thank-you ladders read four fields that challengeStateFrom has no
  // business knowing about. Same snapshot either way — a second onSnapshot on
  // the same document would be a second listener for nothing.
  const [me, setMe] = useState(null);
  // A SET, not one id. It used to be a single value, so tapping the second
  // Claim wiped the "…" off the first row and the first one to finish cleared
  // it off every row — three taps, one spinner, and rows that looked untouched
  // while their write was still queued behind the cooldown. An untouched-looking
  // row invites another tap, which is one more write against the same
  // once-every-five-seconds budget the taps are already fighting over.
  const [busy, setBusy] = useState(() => new Set());
  const mark = (tier, on) => setBusy((b) => {
    const next = new Set(b);
    if (on) next.add(tier); else next.delete(tier);
    return next;
  });
  const [toast, setToast] = useState(null);
  const [opening, setOpening] = useState(null);   // { tier, result }
  // The account pitch a guest gets in place of the card (see the guest
  // branch before the return).
  const [upsell, setUpsell] = useState(null);

  // The day's three are PINNED the first time anyone opens the app on a given
  // date — see resolveDayChallenges. Recomputing them on every load is what
  // let a deploy (or an admin retier) swap out a challenge somebody was
  // part-way through, mid-afternoon.
  const [today, setToday] = useState(null);
  useEffect(() => {
    // A guest never sees the day's three (members only), so the two reads
    // that pin them are not made on a guest's behalf.
    if (guest) return undefined;
    let live = true;
    fetchChallengeEdits()
      .then(async (e) => {
        if (!live) return;
        const day = await resolveDayChallenges(date, e);
        if (live) setToday(day);
      })
      .catch(() => { if (live) setToday(null); });
    return () => { live = false; };
  }, [date, guest]);

  // Live, so progress ticks over as you play in another tab and so a claim
  // reflects immediately without a refetch.
  useEffect(() => {
    if (!uid || guest) return undefined;
    return onSnapshot(
      doc(db, 'users', uid),
      (s) => {
        const data = s.exists() ? s.data() : {};
        setState(challengeStateFrom(data, date));
        /**
         * ── THE LADDERS READ ONLY WHAT THE SERVER HAS CONFIRMED ─────────────
         *
         * Reported twice: "when I log in each time the Thanks for playing
         * increases, and it does each time I rejoin in the same day."
         *
         * The day was never actually credited — the 20-hour rule refuses every
         * repeat, and four attempts in a row against the emulator leave
         * lifeDays at 1. What the player was seeing was their OWN unconfirmed
         * write. The Firestore SDK applies a mutation to the local cache
         * immediately and fires a snapshot from it, so the bar moved, the box
         * came closer, and it all quietly went back when the rejection landed.
         *
         * `hasPendingWrites` is true for exactly those snapshots. Skipping them
         * here means the ladders can only ever draw a number the server has
         * agreed to — which is the honest thing for a progress bar toward a
         * reward to do, and it closes the whole class rather than the one route
         * that caused it this time.
         *
         * The CHALLENGE state above deliberately keeps the optimistic value: a
         * claim there is a write the rules do allow, and the row going grey the
         * instant you tap it is the responsiveness that card was built for.
         */
        // THE FIRST SNAPSHOT ALWAYS LANDS. Skipping pending ones outright means
        // a write still queued when the app opens — offline, or a slow
        // connection — leaves `me` null and the card stuck on "Loading your
        // days" for as long as it takes to reconnect. Something stale beats
        // something frozen; after that, only confirmed snapshots move it.
        setMe(prev => (prev === null || !s.metadata?.hasPendingWrites ? data : prev));
      },
      () => {},
    );
  }, [uid, guest, date]);

  /**
   * Credit today's login, once.
   *
   * ── WHY A REF AND NOT A DEPENDENCY ──────────────────────────────────────────
   *
   * The write this makes changes `lifeDays` and `lifeDayAt` on the very document
   * the snapshot above is watching, so it comes straight back as a new `me` and
   * re-runs this effect. Without the latch that is an infinite loop of writes:
   * the second one is refused by the 20-hour cooldown, so nothing would be
   * corrupted, but the app would sit there firing a denied write at Firestore
   * for as long as the page was open, and every one of them lands in the error
   * log as PERMISSION_DENIED.
   *
   * Once per mounted session is also exactly right on the merits. A day is
   * credited for opening the app, and this component mounts when the app opens.
   */
  const creditedRef = useRef(false);
  const [creditWhy, setCreditWhy] = useState('pending');
  useEffect(() => {
    if (!uid || guest || !me || creditedRef.current) return;
    creditedRef.current = true;
    // Nothing is shown if this fails. A day not credited is corrected by the
    // next time the app is opened, and a toast about it would be a message
    // about bookkeeping the player never asked to see.
    // The REASON is kept so the admin state panel can show it. Five rounds of
    // this were spent guessing at a decision nobody could see.
    loginBoxModule()
      .then(async (m) => { await m.creditLoginDay(uid, me); setCreditWhy(m.lastCreditReason); })
      .catch(e => setCreditWhy(`threw: ${e?.code || e?.message || 'unknown'}`));
  }, [uid, guest, me]);

  const ladders = loginBoxProgress(me);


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
    const { LOOT_TIERS, openLootBox } = await lootBoxModule();
    const box = LOOT_TIERS.find(t => t.id === boxId);
    if (!box) return;
    const result = await openLootBox(uid, box, { free: true });
    setOpening({ tier: box, result });
  };

  /**
   * ONE OF THESE WRITES AT A TIME, BECAUSE THE COOLDOWN IS PER PLAYER.
   *
   * THE REPORT: `ch-claim`, `Missing or insufficient permissions.`, over and
   * over, on build after build — including the two builds whose whole point was
   * fixing it. It survived the free-box cap check and it survived the label
   * being split into ch-claim and ch-openbox, which is what finally proved it
   * was the CLAIM being refused rather than the open it chains into.
   *
   * All three challenges finish claimable at the same moment and the three
   * buttons sit in a row, so all three get tapped inside a second. The rules
   * allow one claim every five seconds (isValidChallengeClaim), and the retry
   * below is four attempts spanning 7.7s — enough patience for ONE cooldown.
   * Run concurrently, the taps do not each wait out one cooldown; they queue
   * behind each other's successes. The second tap wins at ~8s and pushes the
   * player's chLastClaimAt forward, so the third tap now needs to survive to
   * ~13s and runs out of attempts at 8.3s. Every time: two boxes, one refusal,
   * one PERMISSION_DENIED in the error log, and a card saying "could not claim
   * just now" about a challenge that was genuinely finished.
   *
   * Lengthening the retry was the wrong lever — it would have to outlast one
   * cooldown per row, so the wait grows with the card, and a genuinely broken
   * claim would sit spinning for twenty seconds before saying so. Serialising
   * is what makes the existing budget correct: each write starts only after the
   * one before it has finished, so each has one cooldown to outlast, which is
   * exactly what the retry is sized for.
   *
   * The banked-box opens go through the same queue. That write has its own
   * cooldown (three seconds, lootLastOpenAt) and three "Open it" buttons can be
   * tapped just as fast, so it is the same fault with a different label on it.
   */
  const queue = useRef(Promise.resolve());
  const enqueue = (run) => {
    // .then(run, run) — a rejection upstream must not poison the queue. Nothing
    // here rejects (both bodies catch), but a queue that stops on one failure
    // fails in the least visible way possible: silently, for the rest of the
    // session, on the taps that come after.
    queue.current = queue.current.then(run, run);
    return queue.current;
  };

  const claim = (tier, challengeId, held) => {
    mark(tier, true);
    return enqueue(() => runClaim(tier, challengeId, held));
  };

  const runClaim = async (tier, challengeId, held) => {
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
    mark(tier, false);
  };

  /** A box that was claimed but whose open didn't land. */
  const openBanked = (tier) => {
    mark(tier, true);
    return enqueue(() => runOpenBanked(tier));
  };

  const runOpenBanked = async (tier) => {
    try { await withRetry(() => openBox(tierMeta(tier).box)); }
    catch (e) { report(e, 'Could not open it just now — try again in a moment.', 'ch-openbox'); }
    mark(tier, false);
  };

  /**
   * Claim a thank-you box, and open it here.
   *
   * Rides the same queue as the challenge claims for the reason spelled out on
   * `enqueue`: these writes share the free-box cooldown with those ones, and
   * two buttons that can both be tapped inside a second will queue behind each
   * other's cooldowns rather than each waiting out its own.
   *
   * `boxId` is used as the busy key, which keeps it out of the way of the
   * challenge rows — those are keyed by tier id ('easy', 'medium', 'hard'), so
   * the two namespaces cannot collide.
   */
  /** A thank-you box that was claimed but whose open didn't land. */
  const runOpenLadder = async (ladder) => {
    try { await withRetry(() => openBox(ladder.boxId)); }
    catch (e) { report(e, 'Could not open it just now — try again in a moment.', 'lb-openbox'); }
    mark(ladder.boxId, false);
  };

  const claimLadder = (ladder) => {
    mark(ladder.boxId, true);
    return enqueue(() => runLadderClaim(ladder));
  };

  const runLadderClaim = async (ladder) => {
    try {
      // Same separation as runClaim: the claim banks the box, the open spends
      // it, and a failed open must not read as a failed claim. If the open does
      // not land the box is still there and the row says "Open it".
      const { claimLoginBox } = await loginBoxModule();
      const paid = await withRetry(() => claimLoginBox(uid, me));
      if (paid) {
        try { await withRetry(() => openBox(paid.boxId)); }
        catch (e) { report(e, 'Claimed. Could not open it just now — it is saved for you.', 'lb-openbox'); }
      }
    } catch (e) {
      report(e, 'Could not claim just now — try again in a moment.', 'lb-claim');
    }
    mark(ladder.boxId, false);
  };

  /**
   * What the header says while the card is folded. The counting lives in
   * utils/daily/challengeSummary so the "a fold must never hide a loot box"
   * property can be tested without standing up a Firestore-backed card.
   */
  const counts = challengeSummary({ today, state, guest });
  /**
   * A READY THANK-YOU BOX COUNTS TOWARD THE FOLDED HEADER TOO.
   *
   * challengeSummary exists to enforce "a fold must never hide a loot box", and
   * it counts today's three. A thank-you box that is sitting there claimable is
   * the same thing wearing a different hat — and it is the one MORE likely to
   * be missed, because unlike a challenge nothing the player did today put it
   * there. Added here rather than inside challengeSummary because that function
   * is about the day's challenges, and its own tests say so.
   */
  const laddersReady = guest ? 0 : ladders.filter(l => l.ready).length;
  const ready = (counts?.ready || 0) + laddersReady;
  const summary = !counts && !laddersReady ? null
    : ready > 0
      ? <span className="clps-summary is-live">{ready} to claim</span>
      : `${counts.done}/${counts.total} done`;

  // ── MEMBERS ONLY ──────────────────────────────────────────────────────────
  // "Tuttle's Challenges should only be available to members, no guests." A
  // guest used to get the whole card: today's three, each at 0% with a Locked
  // button, a note saying to create an account, and the day's two reads made
  // for nothing. Now a guest gets one row in the card's place - present, so
  // they know what an account unlocks, like every other locked entry point
  // (see .guest-locked) - and tapping it opens the pitch. After every hook,
  // because it is a branch of the render, not of the component.
  if (guest) {
    return (
      <>
        <button className="games-join-card guest-locked dc-locked" onClick={() => setUpsell('challenges')}>
          <span className="games-join-text">
            <span>🔒 <strong>Tuttle&apos;s Challenges</strong></span>
            <span>Members only — create a free account to take them on</span>
          </span>
          <span className="games-stats-chevron">›</span>
        </button>
        {upsell && <GuestUpsell capability={upsell} onDismiss={() => setUpsell(null)} />}
      </>
    );
  }

  return (
    <Collapsible
      id="challenges"
      className="bare"
      title={<>🎯 <strong>Tuttle&apos;s Challenges</strong></>}
      summary={summary}
    >
    <div className="dc-card">
      {/* NO SECOND HEADER. The fold header above already says "Tuttle's
          Challenges", so keeping the card's own title row made the OPEN state
          taller than what it replaced — a minimise that charges you space for
          not using it. Only the reset note survives, which the title never
          carried. */}
      <div className="dc-head">
        <span className="dc-sub">Resets at midnight</span>
      </div>

      {/* Nothing is drawn until the day has been resolved. Rendering the
          computed set first and swapping to the pinned one a moment later
          would be the very flicker this whole mechanism exists to remove. */}
      {!today && (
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
                {/* "an Uncommon box", not "a Uncommon box" — the article was
                    hard-coded and the easy row has said the wrong one since
                    this line was written. Spotted in a 390px screenshot; it is
                    invisible to every test in the suite, because jsdom is happy
                    to render either. */}
                <span className="dc-prize">wins {tier.id === 'uncommon' ? 'an Uncommon' : tier.id === 'rare' ? 'a Rare' : 'a Legendary'} box</span>
              </div>
            </div>
            {claimed && banked > 0 ? (
              <button className="dc-claim done" disabled={busy.has(tier.id)} onClick={() => openBanked(tier.id)}>
                {busy.has(tier.id) ? '…' : 'Open it'}
              </button>
            ) : claimed ? (
              // Claimed and opened. No button at all — the one that used to
              // sit here pointed at a page that doesn't exist as a route,
              // which is how it managed to be a dead end AND a blank screen.
              <span className="dc-done-mark">✓</span>
            ) : (
              <button
                className="dc-claim"
                disabled={!done || guest || busy.has(tier.id)}
                onClick={() => claim(tier.id, c.id, banked)}
              >
                {busy.has(tier.id) ? '…' : done ? 'Claim' : 'Locked'}
              </button>
            )}
          </div>
        );
      })}

      {/* ── THANKS FOR PLAYING ────────────────────────────────────────────
          "It needs to be SHOWN like log on 7 days for a mythic box." So the
          days are on screen with the target next to them, not buried in a
          reward that appears out of nowhere on the seventh day. A player has
          to be able to see it coming for it to be worth coming back for.

          Days, not a streak — nothing here ever goes backwards, which is why
          the bar has no "you lost it" state to draw. */}
      {/* ── NOTHING IS DRAWN UNTIL THE DOCUMENT HAS ARRIVED ─────────────────
          `me` is null until the first snapshot lands, and loginBoxProgress(null)
          answers "0 days" — so the card confidently rendered "0 days logged"
          and "0 / 7 days" on every single load, then snapped to the real
          numbers a moment later.

          That is what was reported, twice, as the counter going up each time
          the app was opened. It was: from zero. Two screenshots a minute apart
          showed 0/7 and 0/21 in one and 5/7 and 12/21 in the other, which is
          the whole bug in one picture — and neither of the earlier fixes
          touched it, because both were aimed at a write that turned out never
          to have landed.

          A progress bar toward a reward has no business guessing. Zero is a
          real, meaningful value here — it is what a new player sees — so it
          must never be used to mean "not known yet". */}
      {!guest && (
        <div className="dc-thanks">
          <div className="dc-thanks-head">
            <span className="dc-thanks-title">Thanks for playing</span>
            {me && (
              <span className="dc-sub">
                {ladders[0].days === 1 ? '1 day logged' : `${ladders[0].days} days logged`}
              </span>
            )}
          </div>
          {!me && <div className="dc-guest"><LoadingDots label="Loading days" /></div>}
          {me && ladders.map((l) => {
            const banked = freeBoxCount(state.freeBoxes, l.boxId);
            const pct = Math.round(100 * l.into / l.every);
            return (
              /* NOT `dc-row`, and that is load-bearing rather than tidiness.
                 challengeClaimStampede.test.jsx finds the day's three by
                 `document.querySelectorAll('.dc-row')` and taps each one's
                 button; sharing the class put two buttonless rows in that list
                 and the test tapped a null. The layout is still shared — the
                 CSS groups the two selectors — so this costs nothing visually
                 and keeps `.dc-row` meaning "a challenge row". */
              <div className="dc-thanks-row" key={l.boxId}>
                <div className="dc-row-main">
                  <div className="dc-row-top">
                    <span className="dc-chip dc-chip-thanks">{l.icon}</span>
                    {/* "Log on N days", which is how the ask was put — and it
                        says DAYS rather than "in a row" on purpose, because
                        not being a streak is the whole design. The article is
                        computed: "a Eternal Loot Box" shipped once. */}
                    <span className="dc-text">
                      Log on {l.every} days for {/^[aeiou]/i.test(l.label) ? 'an' : 'a'} {l.label}
                    </span>
                  </div>
                  <div className="dc-bar" aria-hidden="true">
                    <div className="dc-bar-fill dc-fill-thanks" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="dc-meta">
                    <span className="dc-count">{l.into} / {l.every} days</span>
                    <span className="dc-prize">
                      {/* The owed count is shown when it is more than one,
                          because "ready" alone would look like the second box
                          had been swallowed — which is exactly the bug the
                          advance-by-seven watermark exists to avoid. */}
                      {/* The prize is NOT repeated here the way it is on a
                          challenge row. A challenge row's top line is the task
                          and says nothing about the reward, so the meta has to;
                          this row's top line already names the box, and the
                          390px shot had "Mythic Loot Box" twice within an inch
                          of itself. */}
                      {l.ready
                        ? (l.owed > 1 ? `${l.owed} boxes ready` : 'ready to claim')
                        : ''}
                    </span>
                  </div>
                </div>
                {/* ── THE RIGHT-HAND SLOT ────────────────────────────────────
                    Always a button, never a bare glyph, and that came out of
                    looking at it at 390px rather than reading it. The first
                    version put the ladder's emoji here while it was still
                    counting up — which repeated the chip on the left of the
                    same row, and left the row's right column a different width
                    from the three challenge rows above, so the bars no longer
                    lined up down the card.

                    Waiting shows the days left rather than "Locked": a
                    challenge either is or is not available, but a ladder is
                    always making progress, and the number is the thing worth
                    saying twice. */}
                {l.ready ? (
                  <button
                    className="dc-claim"
                    disabled={busy.has(l.boxId)}
                    onClick={() => claimLadder(l)}
                  >
                    {busy.has(l.boxId) ? '…' : 'Claim'}
                  </button>
                ) : banked > 0 ? (
                  <button
                    className="dc-claim done"
                    disabled={busy.has(l.boxId)}
                    onClick={() => { mark(l.boxId, true); enqueue(() => runOpenLadder(l)); }}
                  >
                    {busy.has(l.boxId) ? '…' : 'Open it'}
                  </button>
                ) : (
                  <button className="dc-claim" disabled>
                    {l.toGo === 1 ? '1 day' : `${l.toGo} days`}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {admin && (
        // Read-only, admins only. Two reports of an uncollectable box came
        // down to state nobody could see, and guessing at it cost a release
        // each time. This is what the card is actually deciding from.
        <details className="dc-debug">
          <summary>state</summary>
          {/* ── THE LOGIN LADDER'S OWN STATE, AND THE BUILD IT IS RUNNING ────
              Four rounds of "the counter went up again" were spent arguing
              about a document nobody could see and a build nobody could name.
              The two facts that would have ended it on the first message are
              `lifeDayKey` — the day a credit last counted for, so "already
              today?" is readable rather than inferred — and the version, since
              a phone holding a stale bundle behaves exactly like a bug.

              Admin-only, like the rest of this panel. */}
          <code>{JSON.stringify({
            v: CURRENT_VERSION,
            today: date,
            credit: creditWhy,
            lifeDays: me?.lifeDays ?? null,
            lifeDayKey: me?.lifeDayKey ?? null,
            lifeDayAt: me?.lifeDayAt?.toMillis?.() ?? null,
            mythicDaysThrough: me?.mythicDaysThrough ?? null,
            eternalDaysThrough: me?.eternalDaysThrough ?? null,
            claimedIds: state.claimedIds || [],
            claimedTiers: state.claimed,
            freeBoxes: state.freeBoxes,
            prog: state.prog,
          })}</code>
          {/* The one thing the panel could show but not fix. See
              LoginDayRepair — it only ever lowers the count. */}
          <Suspense fallback={null}>
            <LoginDayRepair uid={uid} current={me?.lifeDays} />
          </Suspense>
        </details>
      )}

      {toast && <div className="dc-toast">{toast}</div>}

      {opening && (
        <Suspense fallback={null}>
        <LootBoxOpener
          tier={opening.tier}
          result={opening.result}
          preview={opening.result.item
            ? <Suspense fallback={null}><ItemPreview item={opening.result.item} priority /></Suspense>
            : null}
          previews={opening.result.items
            ? opening.result.items.map(i => (
              <Suspense key={i.id} fallback={null}><ItemPreview item={i} priority /></Suspense>
            ))
            : null}
          onClose={() => setOpening(null)}
        />
        </Suspense>
      )}
    </div>
    </Collapsible>
  );
}
