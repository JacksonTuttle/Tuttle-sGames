import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ChevronDown, ChevronUp } from "lucide-react";
import { auth } from "../firebase";
import { isAdmin, isBetaEmail, listenGameStatus, listenBetaEmails, statusFor, HIDDEN_FOR_NON_ADMIN, HIDDEN_FOR_BETA } from "../utils/admin";
import { listenUserCoins, claimDailyBonus, canClaimDailyBonus, bonusDateStr, nextBonusStreak, bonusForStreak, currentDailyStreak, DAILY_BONUS_AMOUNT, DAILY_BONUS_CAP } from "../utils/coins";
import DailyChallenges from "../components/DailyChallenges";
import { can, isGuest } from "../utils/guest";
import GuestUpsell from "../components/GuestUpsell";
import { settleDailyPlacements, settleWeeklyPlacements } from "../utils/dailyGolf";
import { settleTournamentPrizes } from "../utils/golfTournamentStore";
import { settleDailyRacerPlacements } from "../utils/dailyRacer";
import { settleDailyWordHuntPlacements } from "../utils/dailyWordHunt";
import "./css/GamesPage.css";

// Fixed display order for the placement-claim modal queue — shown one at a
// time, after the Daily Bonus modal (if any), each as its own popup.
const PLACEMENT_GAMES = [
  { key: 'dailyGolf', label: 'Daily Golf', settle: settleDailyPlacements },
  { key: 'weeklyGolf', label: 'Weekly Golf', settle: settleWeeklyPlacements },
  { key: 'dailyRacer', label: 'Daily Racer', settle: settleDailyRacerPlacements },
  { key: 'dailyWordHunt', label: 'Word Hunt', settle: settleDailyWordHuntPlacements },
  // The tournament pays here rather than on its own hub, so a player who has
  // not opened the golf menu in three days still gets told. It is the only
  // one of these that also pays for MAKING THE CUT, which is why the summary
  // below knows about a fourth kind of placement.
  { key: 'golfTournament', label: 'Golf Tournament', settle: settleTournamentPrizes },
];

/** The game a stored recap row belongs to, looked up rather than stored, so a
 *  renamed game does not leave an old name sitting in somebody's localStorage. */
const PLACEMENT_LABELS = Object.fromEntries(PLACEMENT_GAMES.map(g => [g.key, g.label]));

/**
 * ── AN UNCLAIMED RECAP IS WRITTEN DOWN ──────────────────────────────────────
 *
 * Settling is a WRITE. By the time the popup could appear the coins are in the
 * account and the watermark has moved, so asking again correctly answers
 * "nothing owed" — the announcement gets exactly one chance.
 *
 * It used to live in component state alone, which made that chance a race.
 * Anything that took this screen away before the settle resolved threw the only
 * copy away: switching to the Friends tab, the app being backgrounded, a slow
 * read landing after a tap. The player was paid in full and never told, and
 * could not be told later, because the money really is already theirs.
 *
 * Worst for the tournament, whose prize is the biggest in the game and lands
 * three days after the round that earned it, with nothing on screen to connect
 * it to. From the outside that is "I made the cut and never got anything",
 * while the coins sit in the balance.
 */
const RECAP_KEY = (uid) => `placementRecap_${uid}`;

function readRecap(uid) {
  if (!uid) return [];
  try {
    const rows = JSON.parse(localStorage.getItem(RECAP_KEY(uid)) || '[]');
    return Array.isArray(rows) ? rows.filter(r => r && r.key && r.coins > 0) : [];
  } catch { return []; }
}

function writeRecap(uid, rows) {
  if (!uid) return;
  try {
    if (rows.length) localStorage.setItem(RECAP_KEY(uid), JSON.stringify(rows));
    else localStorage.removeItem(RECAP_KEY(uid));
  } catch { /* best-effort; the popup still shows this time round */ }
}

/** Fold today's winnings into whatever is still waiting to be shown, so two
 *  visits that each settle something do not lose the earlier one. */
function mergeRecap(waiting, fresh) {
  const by = new Map(waiting.map(r => [r.key, { ...r }]));
  for (const row of fresh) {
    const cur = by.get(row.key);
    if (!cur) { by.set(row.key, { ...row }); continue; }
    for (const f of ['wins', 'seconds', 'thirds', 'cuts', 'coins']) {
      cur[f] = (cur[f] || 0) + (row[f] || 0);
    }
    cur.ids = [...new Set([...(cur.ids || []), ...(row.ids || [])])];
  }
  return [...by.values()];
}

/**
 * ── WHAT HAS ALREADY BEEN ANNOUNCED ─────────────────────────────────────────
 *
 * THE REPORT: "I have clicked Nice! multiple times now, it keeps popping back
 * up." For the tournament's ten thousand, over and over.
 *
 * The record above is a record of what is WAITING to be shown, and it is
 * cleared the moment the popup renders — which is correct and was not enough.
 * It carries no idea of WHICH prize it was, so the whole thing rests on the
 * settlers never reporting the same win twice. They are built not to: each one
 * advances a watermark on the player's own document in the same write that
 * pays, and reads it back before deciding what is owed. Every scenario I could
 * build against that code settles once and answers null for ever after — a
 * plain repeat, a catch-up across four tournaments, a run of visits, and a run
 * where every write is refused.
 *
 * So I could not reproduce it, and that is exactly why this exists. A
 * "have I shown this yet" flag with no name on it can only ever be as reliable
 * as the thing feeding it, and there are ways for that feed to stutter that no
 * test on this machine can stage: a getDoc served from a stale local cache on
 * a phone that has been asleep, the same account open on a second device, a
 * clock that disagrees about what day it is. Any one of those turns a prize
 * that was announced into a prize that is announced again, and again, with
 * nothing anywhere able to say it has been seen before.
 *
 * So the prizes get names. Each settler now hands back the ids it paid for —
 * the tournament, the week, the day — and an id that has been announced is
 * never announced again. That does not depend on the settler being perfectly
 * quiet, only on it being honest about what it just paid, which is a much
 * easier thing to be right about.
 *
 * IT DOES NOT HIDE A DOUBLE PAYMENT, which was the thing to check before
 * writing it. A second payment for one tournament would need the watermark to
 * move backwards, and the security rule refuses a write that does not strictly
 * advance it. A repeated REPORT therefore means one payment reported twice —
 * so the second report is the thing that is wrong, and dropping it is right.
 */
const SEEN_KEY = (uid) => `placementSeen_${uid}`;

/** Enough for a couple of months of every game at once, and small enough that
 *  it can never be the thing that fills a phone's storage quota. */
const SEEN_MAX = 60;

function readSeen(uid) {
  if (!uid) return [];
  try {
    const ids = JSON.parse(localStorage.getItem(SEEN_KEY(uid)) || '[]');
    return Array.isArray(ids) ? ids.filter(v => typeof v === 'string') : [];
  } catch { return []; }
}

/** Newest last, oldest dropped. Trimming the FRONT matters: ids are ordered by
 *  when they were announced, so the ones at risk of coming back are the recent
 *  ones, and those are the ones kept. */
function addSeen(uid, ids) {
  if (!uid || !ids.length) return;
  try {
    const next = [...new Set([...readSeen(uid), ...ids])].slice(-SEEN_MAX);
    localStorage.setItem(SEEN_KEY(uid), JSON.stringify(next));
  } catch { /* best-effort, same as the record above */ }
}

/** Every prize in a row, named. The game key is in there so two games that
 *  both count in dates cannot silence each other. */
const idsOf = (row) => (row.ids || []).map(id => `${row.key}:${id}`);

/**
 * Rows worth announcing: anything whose prizes have not all been announced
 * before.
 *
 * A row with NO ids at all is let through. That is the honest fallback for a
 * settler that does not name what it paid — better a popup that might repeat
 * than a prize silently dropped, which is the failure this whole area exists
 * to prevent.
 */
function unannounced(rows, seen) {
  const known = new Set(seen);
  return rows.filter(r => {
    const ids = idsOf(r);
    return ids.length === 0 || ids.some(id => !known.has(id));
  });
}

/** "winning twice, 2nd place once" — plain-language placement recap, with
 *  zero-count placements skipped. Pairs with the game's own label to read
 *  as e.g. "You won 1,250 coins for winning Daily Golf twice, 2nd place
 *  in Daily Golf once". */
function placementSummary({ wins, seconds, thirds, cuts }) {
  const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n}×`);
  const parts = [];
  if (wins)    parts.push(`🥇 winning ${times(wins)}`);
  if (seconds) parts.push(`🥈 2nd place ${times(seconds)}`);
  if (thirds)  parts.push(`🥉 3rd place ${times(thirds)}`);
  // Only the tournament pays for this, and it is not a placing — a player can
  // make the cut and win, so it reads alongside the others rather than
  // instead of them.
  if (cuts)    parts.push(`⛳ making the cut ${times(cuts)}`);
  return parts.join(', ');
}

const ADMIN_BADGE_LABELS = {
  "test-all": "Test Mode (All)",
  "test-admin": "Test Mode (Admin)",
  disabled: "Disabled",
};

export default function GamesPage({ onOpenSettings }) {
  const location = useLocation();
  const navigate = useNavigate();
  const admin = isAdmin(auth.currentUser);

  const [gameStatus, setGameStatus] = useState({});
  const [betaEmails, setBetaEmailsState] = useState([]);

  // ── Guest mode ─────────────────────────────────────────────────────────────
  // Entry points a guest can't use stay visible but locked, so they can see
  // what an account unlocks instead of wondering where the game went. Tapping
  // one opens the pitch rather than navigating.
  const guest = isGuest(auth.currentUser);
  const [upsell, setUpsell] = useState(null);   // capability key, or null

  /** Tap handler for a route that may need an account. */
  const go = (route, need) => () => {
    if (need && !can(need)) { setUpsell(need); return; }
    navigate(route);
  };

  /** Adds the locked treatment to a button a guest can see but not use. */
  const btnCls = (need) => (need && !can(need) ? "game-btn guest-locked" : "game-btn");

  const beta = isBetaEmail(auth.currentUser?.email, betaEmails);

  useEffect(() => listenGameStatus(setGameStatus), []);
  useEffect(() => listenBetaEmails(setBetaEmailsState), []);

  // ── Daily coin bonus — resets at midnight CT, claimable right from here ───
  const [coinsData, setCoinsData] = useState({ coins: 0, lastBonusDate: undefined, bonusStreak: 0 });
  const [justClaimed, setJustClaimed] = useState(false);
  const [justClaimedAmount, setJustClaimedAmount] = useState(DAILY_BONUS_AMOUNT);
  const [claimBusy, setClaimBusy] = useState(false);
  const [claimError, setClaimError] = useState('');
  // Local record of "handled today" — the modal must close on ANY click
  // outcome (claimed now, or already claimed elsewhere) without waiting on
  // the Firestore listener, which is what left users staring at a modal
  // whose button "did nothing". Persisted in localStorage because this
  // component remounts every time the user switches tabs (Friends ⇄ Games),
  // and plain state reset let the popup reappear after a claim.
  const [claimHandledFor, setClaimHandledFor] = useState(() => {
    try { return localStorage.getItem(`dailyBonusHandled_${auth.currentUser?.uid}`) || null; } catch { return null; }
  });
  const markBonusHandled = () => {
    const today = bonusDateStr();
    setClaimHandledFor(today);
    try { localStorage.setItem(`dailyBonusHandled_${auth.currentUser?.uid}`, today); } catch { /* best-effort */ }
  };
  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    return listenUserCoins(uid, setCoinsData);
  }, []);

  // Whenever Firestore confirms today's bonus is claimed (this device or
  // any other), remember it locally too — belt and suspenders against the
  // popup ever re-showing on a remount.
  useEffect(() => {
    if (coinsData.lastBonusDate === bonusDateStr() && claimHandledFor !== bonusDateStr()) {
      markBonusHandled();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coinsData.lastBonusDate]);

  // Guests have no balance, so there is nothing to pay a bonus into — the
  // modal would be a dead end demanding a claim that can never succeed.
  const bonusReady = !guest
    && claimHandledFor !== bonusDateStr()
    && coinsData.lastBonusDate !== undefined
    && canClaimDailyBonus(coinsData.lastBonusDate);

  // Days-in-a-row shown at the top of the page. Derived from the same
  // bonus-claim record the streak payout uses, so the number here always
  // matches the "Day N streak" in the claim modal.
  const dailyStreak = currentDailyStreak(coinsData.lastBonusDate, coinsData.bonusStreak);

  // ── Placement winnings ────────────────────────────────────────────────────
  // Every settle*(uid) call is a no-op unless that game has an uncredited
  // finish sitting behind its watermark field, so calling all five here is
  // cheap and safe to repeat every time this page mounts. Results show behind
  // the Daily Bonus modal (see the !bonusReady guard below), combined into a
  // single recap listing every game you placed in.
  // Seeded from anything a previous visit paid for and never got to announce.
  const [placementQueue, setPlacementQueue] = useState(() => readRecap(auth.currentUser?.uid));
  const [placementsDismissed, setPlacementsDismissed] = useState(false);

  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    let cancelled = false;
    /**
     * ONE GAME FAILING MUST NOT SWALLOW THE OTHER FOUR.
     *
     * This was a bare Promise.all with no catch on it. Every settler happens
     * to trap its own errors today, so it worked — but the failure it sets up
     * is the worst kind this screen has: a settler that throws takes the whole
     * recap down, and the coins have ALREADY BEEN WRITTEN by the ones that
     * succeeded. The player is silently paid and never told, and the watermark
     * has moved so they are never told again either.
     *
     * allSettled keeps each game's answer to itself.
     */
    Promise.allSettled(PLACEMENT_GAMES.map(g => g.settle(uid)))
      .then((results) => {
        const fresh = results.flatMap((res, i) => {
          if (res.status !== 'fulfilled' || !res.value) return [];
          return [{ key: PLACEMENT_GAMES[i].key, ...res.value }];
        });
        // A PRIZE ALREADY ANNOUNCED IS NOT NEWS. Dropped here rather than at
        // render, so it never reaches the stored record either — otherwise a
        // repeat would be filed, survive the visit, and come back on the next
        // one with nothing left to recognise it by.
        const news = unannounced(fresh, readSeen(uid));
        if (!news.length) return;
        // FILED BEFORE THE CANCELLED CHECK, DELIBERATELY. If this screen has
        // gone the coins have still been written, so the one thing that must
        // not depend on anybody still watching is the record that they were.
        const merged = mergeRecap(readRecap(uid), news);
        writeRecap(uid, merged);
        if (!cancelled) setPlacementQueue(merged);
      });
    return () => { cancelled = true; };
  }, []);

  /**
   * ── SHOWN IS SHOWN ────────────────────────────────────────────────────────
   *
   * The record is cleared the moment the popup is ACTUALLY ON SCREEN, not when
   * the button is tapped.
   *
   * It used to need the tap, on the reasoning that a prize is not announced
   * until somebody has closed the thing announcing it. That is wrong here, and
   * badly so: this screen REMOUNTS EVERY TIME YOU SWITCH TABS — see the note
   * on the daily bonus, which keeps a localStorage mark for the same reason —
   * so anybody who read the popup and went back to Friends got it again. And
   * again. What was meant to stop a prize being paid in silence turned into
   * the same congratulation on every visit.
   *
   * Being on screen is the right bar. It still survives the case the record
   * exists for — a settle that resolves after this screen has gone, which
   * writes the coins and has nobody to tell — because that never renders, so
   * it is never cleared, and the next visit shows it once.
   *
   * `bonusReady` is in the condition because the daily bonus modal renders IN
   * FRONT of this one: marking it shown while it is underneath would be the
   * silent payment again, by a different route.
   */
  const recapOnScreen = !bonusReady && !placementsDismissed && placementQueue.length > 0;
  useEffect(() => {
    // Writes localStorage only — no state, so this cannot cascade a render.
    if (!recapOnScreen) return;
    writeRecap(auth.currentUser?.uid, []);
    // Named, so no settler can offer this prize again — see the note on
    // SEEN_KEY. Written at the same instant as the clear above, because they
    // are two halves of one fact: this has now been seen.
    addSeen(auth.currentUser?.uid, placementQueue.flatMap(idsOf));
  // PLACEMENTQUEUE IS A DEPENDENCY, and it has to be. A settle that lands
  // while the popup is ALREADY up swaps the queue without changing
  // recapOnScreen — so with only that in the list the effect never re-ran,
  // and the row the settle had just filed sat in storage waiting to be shown
  // a second time.
  }, [recapOnScreen, placementQueue]);

  /** The button just closes it. The record is already gone by now, and
   *  clearing again costs nothing and covers the case where it was not. */
  const handleClaimPlacement = () => {
    writeRecap(auth.currentUser?.uid, []);
    addSeen(auth.currentUser?.uid, placementQueue.flatMap(idsOf));
    setPlacementsDismissed(true);
  };

  const handleClaimBonus = async () => {
    const uid = auth.currentUser?.uid;
    if (!uid || claimBusy) return;
    setClaimBusy(true);
    setClaimError('');
    try {
      const res = await claimDailyBonus(uid);
      // THE DAY IS ONLY MARKED DONE WHEN IT REALLY IS DONE.
      //
      // This used to run unconditionally, one line above the check for whether
      // anything had actually happened — and that is the second half of "my
      // streak went back to 1". A claim that failed for any reason still shut
      // the modal for the day, so `lastBonusDate` was never written; the next
      // day's claim then saw a two-day gap and started the streak again at 1.
      // One bad tap, one lost streak, and nothing on screen said so.
      //
      // 'already' still counts as done — it is decided against the committed
      // document now, so it means the coins really are in the account.
      if (res.claimed || res.reason === 'already' || res.reason === 'guest') {
        markBonusHandled();
      }
      if (res.claimed) {
        setJustClaimedAmount(res.amount ?? DAILY_BONUS_AMOUNT);
        setJustClaimed(true);
        setTimeout(() => setJustClaimed(false), 5000);
      } else if (res.reason === 'guest') {
        setClaimError('Guests don\u2019t have a coin balance — make an account and the daily bonus is yours.');
      } else if (res.reason === 'already') {
        setClaimError('Today\u2019s bonus is already claimed — it comes back at midnight.');
      } else {
        setClaimError("Couldn't claim the bonus just now — tap again.");
      }
    } catch {
      // Left claimable on purpose. Losing today's coins is a nuisance; losing
      // today's coins AND the streak behind them is what people noticed.
      setClaimError("Couldn't claim the bonus — check your connection and tap again. Your streak is safe until midnight.");
    } finally {
      setClaimBusy(false);
    }
  };

  const [golfOpen, setGolfOpen] = useState(
    location.state?.openGolf || location.state?.expandGolf || false
  );
  const [fcOpen, setFcOpen] = useState(false);
  const [bjOpen, setBjOpen] = useState(false);
  const [crapsOpen, setCrapsOpen] = useState(false);
  const [rouletteOpen, setRouletteOpen] = useState(false);
  const [slotsOpen, setSlotsOpen] = useState(false);
  const [whOpen, setWhOpen] = useState(false);
  const [dgOpen, setDgOpen] = useState(false);
  const [drOpen, setDrOpen] = useState(false);
  const [ttOpen, setTtOpen] = useState(false);
  const [twOpen, setTwOpen] = useState(false);

  const golfStatus = statusFor(gameStatus, "golf");
  const fcStatus = statusFor(gameStatus, "fivecrowns");
  const bjStatus = statusFor(gameStatus, "blackjack");
  const crapsStatus = statusFor(gameStatus, "craps");
  const rouletteStatus = statusFor(gameStatus, "roulette");
  const slotsStatus = statusFor(gameStatus, "slots");
  const whStatus = statusFor(gameStatus, "dailyWordHunt");
  const dgStatus = statusFor(gameStatus, "dailyGolf");
  const drStatus = statusFor(gameStatus, "dailyRacer");
  const gpStatus = statusFor(gameStatus, "grandPrix");

  const canSee = (status) =>
    admin || (beta && !HIDDEN_FOR_BETA.includes(status)) || !HIDDEN_FOR_NON_ADMIN.includes(status);
  const showGolf = canSee(golfStatus);
  const ttStatus = statusFor(gameStatus, "turtleTycoon");
  const showTt = canSee(ttStatus);
  const twStatus = statusFor(gameStatus, "turtleWarfare");
  const showTw = canSee(twStatus);
  const showFC   = canSee(fcStatus);
  const showBj   = canSee(bjStatus);
  const showCraps = canSee(crapsStatus);
  const showRoulette = canSee(rouletteStatus);
  const showSlots = canSee(slotsStatus);
  const showWh = canSee(whStatus);
  const showDg   = canSee(dgStatus);
  const showDr   = canSee(drStatus);
  const showGrandPrix = canSee(gpStatus);

  return (
    <div className="games-page">

      {/* ── GUEST: the pitch, shown when a locked entry point is tapped ── */}
      {upsell && (
        <div className="games-bonus-overlay" onClick={() => setUpsell(null)}>
          <div onClick={(e) => e.stopPropagation()}>
            <GuestUpsell capability={upsell} onDismiss={() => setUpsell(null)} />
          </div>
        </div>
      )}

      {guest && (
        <div className="guest-banner">
          <span>Playing as a guest — nothing is being saved.</span>
          <button className="guest-banner-cta" onClick={() => setUpsell('earnCoins')}>
            Create Free Account
          </button>
        </div>
      )}

      {/* ── DAILY BONUS: must be claimed before anything else ── */}
      {bonusReady && (() => {
        const streakDay = nextBonusStreak(coinsData.lastBonusDate, coinsData.bonusStreak);
        const upcoming = bonusForStreak(streakDay);
        // The reason to come back tomorrow, said in coins. It's always worth
        // more than today until the cap, which is the entire point of a
        // doubling streak — so the modal shows it rather than burying it.
        const tomorrow = bonusForStreak(streakDay + 1);
        const maxed = upcoming >= DAILY_BONUS_CAP;
        return (
        <div className="games-bonus-overlay">
          <div className="games-bonus-modal">
            <div className="games-bonus-icon">🪙</div>
            <h2 className="games-bonus-title">Daily Bonus</h2>
            <p className="games-bonus-text">
              Your daily <strong>+{upcoming.toLocaleString()} coins</strong> are ready.
              {streakDay > 1 && <><br />Day {streakDay} streak — keep it going!</>}
              <br />
              {maxed
                ? <>You're at the daily maximum. Keep the streak alive to hold it.</>
                : <>Come back tomorrow for <strong>+{tomorrow.toLocaleString()}</strong> — it doubles every day.</>}
              <br />Miss a day and it resets to {DAILY_BONUS_AMOUNT}.
            </p>
            <button className="games-bonus-claim" onClick={handleClaimBonus} disabled={claimBusy}>
              {claimBusy ? 'Claiming…' : `Claim ${upcoming.toLocaleString()} Coins`}
            </button>
            {claimError && (
              <p style={{ color: '#f87171', fontSize: '0.82rem', marginTop: 10, marginBottom: 0 }}>
                {claimError}
              </p>
            )}
          </div>
        </div>
        );
      })()}

      {/* ── PLACEMENT WINNINGS: one recap for every game at once ──
          This used to be a queue of near-identical popups, one per game.
          Placing in all four on the same day meant dismissing four almost
          identical modals in a row, which read as the same message
          repeating rather than four separate prizes. */}
      {recapOnScreen && (() => {
        const total = placementQueue.reduce((sum, p) => sum + p.coins, 0);
        return (
          <div className="games-bonus-overlay">
            <div className="games-bonus-modal">
              <div className="games-bonus-icon">🏆</div>
              <h2 className="games-bonus-title">
                {placementQueue.length > 1
                  ? 'Your Winnings'
                  : (PLACEMENT_LABELS[placementQueue[0].key] || 'Your Winnings')}
              </h2>
              <div className="games-win-list">
                {placementQueue.map(p => (
                  <div className="games-win-row" key={p.key}>
                    <span className="games-win-game">{PLACEMENT_LABELS[p.key] || p.key}</span>
                    <span className="games-win-how">{placementSummary(p)}</span>
                    <span className="games-win-coins">+{p.coins.toLocaleString()}</span>
                  </div>
                ))}
              </div>
              <p className="games-bonus-text">
                Already added to your balance — they're yours for good.
              </p>
              <button className="games-bonus-claim" onClick={handleClaimPlacement}>
                Nice! 🪙 {total.toLocaleString()}
              </button>
            </div>
          </div>
        );
      })()}

      {onOpenSettings && (
        <button
          onClick={onOpenSettings}
          aria-label="Settings"
          style={{
            position: 'absolute', top: 'calc(20px + env(safe-area-inset-top))', right: 16, width: 40, height: 40,
            borderRadius: '50%', background: 'rgba(255,255,255,0.07)',
            border: '1px solid rgba(255,255,255,0.16)', color: '#fff',
            fontSize: '1.15rem', cursor: 'pointer', zIndex: 5,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}
        >
          ⚙️
        </button>
      )}
      {justClaimed && (
        <div className="games-coins-chip">
          <span className="games-coins-just">🪙 +{justClaimedAmount.toLocaleString()} claimed!</span>
        </div>
      )}

      {dailyStreak > 0 && (
        <div className="games-streak-banner">
          🔥 Daily Streak: <strong>{dailyStreak}</strong> day{dailyStreak === 1 ? '' : 's'} in a row
        </div>
      )}

      {/* One Join a Game for every game. A room code identifies the room on
          its own, so making people first guess whether their friend's code
          was Golf or Five Crowns only ever produced "Room not found". */}
      <button className="games-join-card" onClick={() => navigate('/join-game')}>
        <span className="games-join-icon">🎟️</span>
        <span className="games-join-text">
          <strong>Join a Game</strong>
          <span>Got a room code from a friend? Enter it here.</span>
        </span>
        <span className="games-stats-chevron">›</span>
      </button>

      {/* Daily challenges sit where the stats card used to. A record is
          something you look up; a challenge is something you're part-way
          through — so the challenge is what earns the space above the games.
          Stats moved to their own tab under Friends. */}
      <DailyChallenges />

      {/* Each group of cards is its own row so it fills the width evenly on
          desktop — a flat grid left 2-card sections trailing dead space. */}
      <div className="games-row">
      {/* GOLF (MINI GOLF) CARD — daily 5-hole round + weekly 18-hole course */}
      {showDg && (
        <div className="game-card" style={{ backgroundImage: "url('/golf.png')" }}>
          <div className="game-header" onClick={() => setDgOpen(!dgOpen)}>
            <h2>
              Golf
              {admin && dgStatus !== "enabled" && (
                <span className={`game-status-badge ${dgStatus}`}>{ADMIN_BADGE_LABELS[dgStatus]}</span>
              )}
            </h2>
            {dgOpen ? <ChevronUp size={24} /> : <ChevronDown size={24} />}
          </div>

          {dgStatus === "test-all" && (
            <div className="game-test-note">This game is in test mode — you may run into bugs.</div>
          )}

          <div
            className="game-expand"
            style={{
              // 400 rather than 300 to fit a third button — max-height is the
              // clip as well as the animation, so a button added without
              // raising it is simply invisible.
              maxHeight: dgOpen ? "400px" : "0px",
              opacity: dgOpen ? 1 : 0,
              padding: dgOpen ? "15px 0" : "0",
              pointerEvents: dgOpen ? "auto" : "none",
            }}
          >
            <div style={{ padding: "0 0 10px", fontSize: "0.85rem", color: "rgba(255,255,255,0.6)", lineHeight: 1.5 }}>
              A 5-hole course every day (one attempt), plus an 18-hole weekly course you can
              replay all week for your best score — or play a fresh course for fun, as often
              as you like. The weekly <strong>Tournament</strong> is a knockout: everyone
              starts, half are cut, two reach the championship.
            </div>
            <button className={btnCls("daily")} onClick={go("/daily-golf", "daily")}>
              Daily Course
            </button>
            <button className={btnCls("daily")} onClick={go("/weekly-golf", "daily")}>
              Weekly Course (18 Holes)
            </button>
            {/* The knockout, and it goes ABOVE Play for Fun on purpose: it is
                the one mode with a deadline, and a competition you can only
                enter on Monday and Tuesday is one you have to be able to see. */}
            <button className={btnCls("daily")} onClick={go("/golf-tournament", "daily")}>
              🏆 Tournament
            </button>
            {/* Its own way in, rather than something you find two screens deep
                inside the daily. It is the mode with nothing gating it, so
                burying it behind the one-attempt-a-day round had it backwards. */}
            <button className={btnCls("daily")} onClick={go("/golf-for-fun", "daily")}>
              Play for Fun
            </button>
          </div>
        </div>
      )}

      {/* WORD HUNT CARD — sits with Golf and Racing because it's the same
          shape of thing: a daily board you play on your own. It had a
          "Family Games" heading to itself, which made a one-card section. */}
      {showWh && (
        <div className="game-card" style={{ backgroundImage: "url('/wordhunt.png')" }}>
          <div className="game-header" onClick={() => setWhOpen(!whOpen)}>
            <h2>
              Word Hunt
              {admin && whStatus !== "enabled" && (
                <span className={`game-status-badge ${whStatus}`}>{ADMIN_BADGE_LABELS[whStatus]}</span>
              )}
            </h2>
            {whOpen ? <ChevronUp size={24} /> : <ChevronDown size={24} />}
          </div>

          {whStatus === "test-all" && (
            <div className="game-test-note">This game is in test mode — you may run into bugs.</div>
          )}

          <div
            className="game-expand"
            style={{
              maxHeight: whOpen ? "300px" : "0px",
              opacity: whOpen ? 1 : 0,
              padding: whOpen ? "15px 0" : "0",
              pointerEvents: whOpen ? "auto" : "none",
            }}
          >
            {/* Not gated on "daily": Word Hunt's Play for Fun mode is open to
                guests, and the screen locks the daily board itself. */}
            <button className="game-btn" onClick={() => navigate("/word-hunt")}>
              Play
            </button>
          </div>
        </div>
      )}

      {/* RACING CARD — Daily Time Trial + Grand Prix, one card, independent gating */}
      {(showDr || showGrandPrix) && (
        <div className="game-card" style={{ backgroundImage: "url('/dailyracing.jpg')" }}>
          <div className="game-header" onClick={() => setDrOpen(!drOpen)}>
            <h2>
              Racing
              {admin && showDr && drStatus !== "enabled" && (
                <span className={`game-status-badge ${drStatus}`}>Time Trial: {ADMIN_BADGE_LABELS[drStatus]}</span>
              )}
              {admin && showGrandPrix && gpStatus !== "enabled" && (
                <span className={`game-status-badge ${gpStatus}`}>Grand Prix: {ADMIN_BADGE_LABELS[gpStatus]}</span>
              )}
            </h2>
            {drOpen ? <ChevronUp size={24} /> : <ChevronDown size={24} />}
          </div>

          {(drStatus === "test-all" || gpStatus === "test-all") && (
            <div className="game-test-note">This game is in test mode — you may run into bugs.</div>
          )}

          <div
            className="game-expand"
            style={{
              maxHeight: drOpen ? "400px" : "0px",
              opacity: drOpen ? 1 : 0,
              padding: drOpen ? "15px 0" : "0",
              pointerEvents: drOpen ? "auto" : "none",
            }}
          >
            <div style={{ padding: "0 0 10px", fontSize: "0.85rem", color: "rgba(255,255,255,0.6)", lineHeight: 1.5 }}>
              A new track every day, or race your friends head-to-head in a Grand Prix — bump and all.
            </div>
            {showDr && (
              <button className={btnCls("daily")} onClick={go("/daily-racer", "daily")}>
                Daily Time Trial
              </button>
            )}
            {showGrandPrix && (
              <>
                <button className={btnCls("hostRoom")} onClick={go("/grand-prix/host", "hostRoom")}>
                  Host a Grand Prix
                </button>
                <button className="game-btn" onClick={() => navigate("/grand-prix/ai")}>
                  Play Against AI
                </button>
              </>
            )}
            {(showDr || showGrandPrix) && (
              <button
                className="game-btn"
                onClick={() => navigate(showGrandPrix ? "/grand-prix/how-to-play" : "/daily-racer")}
              >
                How to Play
              </button>
            )}
          </div>
        </div>
      )}

      {/* TURTLE TRAVELER TYCOON — sits under Racing because that is where it
          was asked for, and because it belongs with the solo earners rather
          than the card table. Admin-only until its status is flipped in
          Settings; no deploy needed to open it up. */}
      {showTt && (
        <div className="game-card tt-game-card">
          <div className="game-header" onClick={() => setTtOpen(!ttOpen)}>
            <h2>
              Turtle Traveler Tycoon
              {admin && ttStatus !== "enabled" && (
                <span className={`game-status-badge ${ttStatus}`}>{ADMIN_BADGE_LABELS[ttStatus]}</span>
              )}
            </h2>
            {ttOpen ? <ChevronUp size={24} /> : <ChevronDown size={24} />}
          </div>

          {ttStatus === "test-all" && (
            <div className="game-test-note">This game is in test mode — you may run into bugs.</div>
          )}

          <div
            className="game-expand"
            style={{
              maxHeight: ttOpen ? "300px" : "0px",
              opacity: ttOpen ? 1 : 0,
              padding: ttOpen ? "15px 0" : "0",
              pointerEvents: ttOpen ? "auto" : "none",
            }}
          >
            <div style={{ padding: "0 0 10px", fontSize: "0.85rem", color: "rgba(255,255,255,0.6)", lineHeight: 1.5 }}>
              Your turtle finds coins while you're away and goes on quests that take real
              hours — and once he is back, a tiger to hunt with while you wait.
            </div>
            <button className={btnCls("daily")} onClick={go("/turtle", "daily")}>
              Open the Hatchery
            </button>
          </div>
        </div>
      )}

      {/* TURTLE WARFARE — beside the tycoon, because they are the same turtle
          and the same kind of game: something that runs while you are not
          looking. The banner is the 900px JPEG rather than the source PNG,
          which is 2.5MB and would be the heaviest thing on this page by a
          factor of twenty. */}
      {showTw && (
        <div className="game-card" style={{ backgroundImage: "url('/turtlewarfare.jpg')" }}>
          <div className="game-header" onClick={() => setTwOpen(!twOpen)}>
            <h2>
              Turtle Warfare
              {admin && twStatus !== "enabled" && (
                <span className={`game-status-badge ${twStatus}`}>{ADMIN_BADGE_LABELS[twStatus]}</span>
              )}
            </h2>
            {twOpen ? <ChevronUp size={24} /> : <ChevronDown size={24} />}
          </div>

          {twStatus === "test-all" && (
            <div className="game-test-note">This game is in test mode — you may run into bugs.</div>
          )}

          <div
            className="game-expand"
            style={{
              maxHeight: twOpen ? "300px" : "0px",
              opacity: twOpen ? 1 : 0,
              padding: twOpen ? "15px 0" : "0",
              pointerEvents: twOpen ? "auto" : "none",
            }}
          >
            <div style={{ padding: "0 0 10px", fontSize: "0.85rem", color: "rgba(255,255,255,0.6)", lineHeight: 1.5 }}>
              Build a base, fill its treasury while you sleep, and let your walls and
              towers fight off whoever comes for it. Then go and take somebody
              else's — only treasuries are ever at stake, never your coins.
            </div>
            <button className={btnCls("daily")} onClick={go("/warfare", "daily")}>
              Build. Train. Conquer.
            </button>
          </div>
        </div>
      )}


      </div>

      <div className="games-section-label">Card Games</div>

      <div className="games-row">
      {/* GOLF (CARD GAME) CARD */}
      {showGolf && (
        <div className="game-card" style={{ backgroundImage: "url('/golfthecardgame.png')" }}>
          <div className="game-header" onClick={() => setGolfOpen(!golfOpen)}>
            <h2>
              Golf (Card Game)
              {admin && golfStatus !== "enabled" && (
                <span className={`game-status-badge ${golfStatus}`}>{ADMIN_BADGE_LABELS[golfStatus]}</span>
              )}
            </h2>
            {golfOpen ? <ChevronUp size={24} /> : <ChevronDown size={24} />}
          </div>

          {golfStatus === "test-all" && (
            <div className="game-test-note">This game is in test mode — you may run into bugs.</div>
          )}

          <div
            className="game-expand"
            style={{
              maxHeight: golfOpen ? "300px" : "0px",
              opacity: golfOpen ? 1 : 0,
              padding: golfOpen ? "15px 0" : "0",
              pointerEvents: golfOpen ? "auto" : "none",
            }}
          >
            <button className={btnCls("hostRoom")} onClick={go("/golf/host", "hostRoom")}>
              Host Game
            </button>

            <button className="game-btn" onClick={() => navigate("/golf/how-to-play")}>
              How to Play
            </button>

            <button className="game-btn" onClick={() => navigate("/golf/ai")}>
              Play Against AI
            </button>
          </div>
        </div>
      )}

      {/* FIVE CROWNS CARD */}
      {showFC && (
        <div className="game-card" style={{ backgroundImage: "url('/five-crowns.jpg')" }}>
          <div className="game-header" onClick={() => setFcOpen(!fcOpen)}>
            <h2>
              Five Crowns
              {admin && fcStatus !== "enabled" && (
                <span className={`game-status-badge ${fcStatus}`}>{ADMIN_BADGE_LABELS[fcStatus]}</span>
              )}
            </h2>
            {fcOpen ? <ChevronUp size={24} /> : <ChevronDown size={24} />}
          </div>

          {fcStatus === "test-all" && (
            <div className="game-test-note">This game is in test mode — you may run into bugs.</div>
          )}

          <div
            className="game-expand"
            style={{
              maxHeight: fcOpen ? "300px" : "0px",
              opacity: fcOpen ? 1 : 0,
              padding: fcOpen ? "15px 0" : "0",
              pointerEvents: fcOpen ? "auto" : "none",
            }}
          >
            <button className={btnCls("hostRoom")} onClick={go("/fivecrowns/host", "hostRoom")}>
              Host Game
            </button>

            <button className="game-btn" onClick={() => navigate("/fivecrowns/how-to-play")}>
              How to Play
            </button>

            <button className="game-btn" onClick={() => navigate("/fivecrowns/ai")}>
              Play Against AI
            </button>
          </div>
        </div>
      )}

      </div>

      <div className="games-section-label">Casino Games</div>

      <div className="games-row">
      {/* TUTTLE SLOT TIME CARD */}
      {showSlots && (
        <div className="game-card" style={{ backgroundImage: "url('/tuttleslottime.jpg')" }}>
          <div className="game-header" onClick={() => setSlotsOpen(!slotsOpen)}>
            <h2>
              Tuttle Slot Time
              {admin && slotsStatus !== "enabled" && (
                <span className={`game-status-badge ${slotsStatus}`}>{ADMIN_BADGE_LABELS[slotsStatus]}</span>
              )}
            </h2>
            {slotsOpen ? <ChevronUp size={24} /> : <ChevronDown size={24} />}
          </div>

          {slotsStatus === "test-all" && (
            <div className="game-test-note">This game is in test mode — you may run into bugs.</div>
          )}

          <div
            className="game-expand"
            style={{
              maxHeight: slotsOpen ? "300px" : "0px",
              opacity: slotsOpen ? 1 : 0,
              padding: slotsOpen ? "15px 0" : "0",
              pointerEvents: slotsOpen ? "auto" : "none",
            }}
          >
            <button className={btnCls("casino")} onClick={go("/slots/table", "casino")}>
              Play
            </button>

            <button className={btnCls("casino")} onClick={go("/slots/how-to-play", "casino")}>
              How to Play
            </button>
          </div>
        </div>
      )}

      {/* BLACKJACK CARD */}
      {showBj && (
        <div className="game-card" style={{ backgroundImage: "url('/blackjack.jpg')" }}>
          <div className="game-header" onClick={() => setBjOpen(!bjOpen)}>
            <h2>
              Blackjack
              {admin && bjStatus !== "enabled" && (
                <span className={`game-status-badge ${bjStatus}`}>{ADMIN_BADGE_LABELS[bjStatus]}</span>
              )}
            </h2>
            {bjOpen ? <ChevronUp size={24} /> : <ChevronDown size={24} />}
          </div>

          {bjStatus === "test-all" && (
            <div className="game-test-note">This game is in test mode — you may run into bugs.</div>
          )}

          <div
            className="game-expand"
            style={{
              maxHeight: bjOpen ? "300px" : "0px",
              opacity: bjOpen ? 1 : 0,
              padding: bjOpen ? "15px 0" : "0",
              pointerEvents: bjOpen ? "auto" : "none",
            }}
          >
            <button className={btnCls("casino")} onClick={go("/blackjack/table", "casino")}>
              Join Table
            </button>

            <button className={btnCls("casino")} onClick={go("/blackjack/how-to-play", "casino")}>
              How to Play
            </button>
          </div>
        </div>
      )}

      {/* ROULETTE CARD */}
      {showRoulette && (
        <div className="game-card" style={{ backgroundImage: "url('/roulette.jpg')" }}>
          <div className="game-header" onClick={() => setRouletteOpen(!rouletteOpen)}>
            <h2>
              Roulette
              {admin && rouletteStatus !== "enabled" && (
                <span className={`game-status-badge ${rouletteStatus}`}>{ADMIN_BADGE_LABELS[rouletteStatus]}</span>
              )}
            </h2>
            {rouletteOpen ? <ChevronUp size={24} /> : <ChevronDown size={24} />}
          </div>

          {rouletteStatus === "test-all" && (
            <div className="game-test-note">This game is in test mode — you may run into bugs.</div>
          )}

          <div
            className="game-expand"
            style={{
              maxHeight: rouletteOpen ? "300px" : "0px",
              opacity: rouletteOpen ? 1 : 0,
              padding: rouletteOpen ? "15px 0" : "0",
              pointerEvents: rouletteOpen ? "auto" : "none",
            }}
          >
            <button className={btnCls("casino")} onClick={go("/roulette/table", "casino")}>
              Play
            </button>

            <button className={btnCls("casino")} onClick={go("/roulette/how-to-play", "casino")}>
              How to Play
            </button>
          </div>
        </div>
      )}

      {/* CRAPS CARD */}
      {showCraps && (
        <div className="game-card" style={{ backgroundImage: "url('/craps.jpg')" }}>
          <div className="game-header" onClick={() => setCrapsOpen(!crapsOpen)}>
            <h2>
              Craps
              {admin && crapsStatus !== "enabled" && (
                <span className={`game-status-badge ${crapsStatus}`}>{ADMIN_BADGE_LABELS[crapsStatus]}</span>
              )}
            </h2>
            {crapsOpen ? <ChevronUp size={24} /> : <ChevronDown size={24} />}
          </div>

          {crapsStatus === "test-all" && (
            <div className="game-test-note">This game is in test mode — you may run into bugs.</div>
          )}

          <div
            className="game-expand"
            style={{
              maxHeight: crapsOpen ? "300px" : "0px",
              opacity: crapsOpen ? 1 : 0,
              padding: crapsOpen ? "15px 0" : "0",
              pointerEvents: crapsOpen ? "auto" : "none",
            }}
          >
            <button className={btnCls("casino")} onClick={go("/craps/table", "casino")}>
              Play
            </button>

            <button className={btnCls("casino")} onClick={go("/craps/how-to-play", "casino")}>
              How to Play
            </button>
          </div>
        </div>
      )}
      </div>

    </div>
  );
}
