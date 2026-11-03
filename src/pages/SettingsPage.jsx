import { useEffect, useState } from "react";
import { signOut } from "firebase/auth";
import { auth } from "../firebase";
import { useNavigate } from "react-router-dom";
import { getSoundEnabled, setSoundEnabled } from "../utils/preferences";
import { adminListUsers, adminGrantCoins, adminResetBonus, adminResetCoins, adminResetEasterEgg, adminSetStreak, canClaimDailyBonus, currentDailyStreak, IMPLAUSIBLE_BALANCE, MAX_ADMIN_STREAK } from "../utils/economy/coins";
import { EGG_PRIZE, EGG_LATE_PRIZE } from "../utils/easterEgg";
import { isAdmin, isRealAdmin, isViewingAsPlayer, setViewingAsPlayer, listenGameStatus, setGameStatus, statusFor, GAME_STATUSES, ADMIN_GAMES, listenBetaEmails, setBetaEmails } from "../utils/social/admin";
import ConfirmModal from "../components/ConfirmModal";
import Coin from "../components/Coin";
import PhotoModeration from "../components/PhotoModeration";
import PerfPanel from "../components/PerfPanel";
import GamePlaysPanel from "../components/GamePlaysPanel";
import { deleteAccount } from "../utils/account/deleteAccount";
import { isGuest } from "../utils/social/guest";
import GuestUpsell from "../components/GuestUpsell";
import BlockedPlayers from "../components/BlockedPlayers";
import { resetDailyGolfScore } from "../utils/golf/dailyGolf";
import { resetDailyWordHuntScore } from "../utils/daily/dailyWordHunt";
import { resetDailyRacerTime, clearLocalRacerPractice } from "../utils/daily/dailyRacer";
import { runPlacementAudit, repairPlayerPlacements } from "../utils/economy/statsAudit";
import {
  listenPendingCustomTags, approveCustomTag, denyCustomTag, CUSTOM_TAG_PRICE,
} from "../utils/economy/customTag";
import CoinTracker from "../components/CoinTracker";
import EggAttemptLog from "../components/EggAttemptLog";
import EggRunReadout from "../components/EggRunReadout";
import ErrorLog from "../components/ErrorLog";
import OnlineNow from "../components/OnlineNow";
import { adminResetTurtle } from "../utils/turtle/turtle";
import { adminResetBase } from "../utils/warfare/baseStore";
import "./css/SettingsPage.css";

const STATUS_LABELS = {
  enabled: "Enabled",
  "test-all": "Test Mode for All Users",
  "test-admin": "Test Mode for Only Admin",
  disabled: "Disable",
};

// THE PROJECT MAILBOX, NOT THE PERSONAL ONE. It is the address the app already
// sends verification codes from, so a reply lands in the same place as the rest
// of the site's mail rather than in the middle of somebody's personal inbox —
// and it can be handed to somebody else without handing over a private account.
const FEEDBACK_EMAIL = "tuttlesgames@gmail.com";
const FEEDBACK_SUBJECT = "TuttlesGames Feedback";
const FEEDBACK_BODY = "Hey Jackson,\n\n";

export default function SettingsPage() {
  const navigate = useNavigate();
  const [soundOn, setSoundOn] = useState(getSoundEnabled());
  // `admin` drives every admin section, so it follows the preview toggle.
  // `realAdmin` gates the toggle itself — it must stay reachable while
  // previewing, or there'd be no way back to admin.
  const admin = isAdmin(auth.currentUser);
  const realAdmin = isRealAdmin(auth.currentUser);
  const [viewingAsPlayer, setViewingAsPlayerState] = useState(isViewingAsPlayer());

  // A full reload rather than a re-render: several screens read isAdmin once
  // at mount (GameGate, the leaderboards, the game pages), so flipping this
  // in place would leave half the app still showing admin controls.
  const handleToggleViewAsPlayer = () => {
    const next = !viewingAsPlayer;
    setViewingAsPlayer(next);
    setViewingAsPlayerState(next);
    window.location.reload();
  };
  const [gameStatus, setGameStatusState] = useState({});
  const [betaEmails, setBetaEmailsState] = useState([]);
  const [betaInput, setBetaInput] = useState('');

  useEffect(() => {
    if (!admin) return;
    return listenGameStatus(setGameStatusState);
  }, [admin]);

  useEffect(() => {
    if (!admin) return;
    return listenBetaEmails(list => { setBetaEmailsState(list); setBetaInput(list.join('\n')); });
  }, [admin]);

  const handleSetGameStatus = (game, status) => {
    setGameStatus(game, status).catch(() => {});
  };

  const handleToggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setSoundEnabled(next);
  };

  // ── Admin: coin management ─────────────────────────────────────────────────
  const [coinUsers, setCoinUsers] = useState(null);   // null until loaded
  const [streakInputs, setStreakInputs] = useState({});
  const [coinBusy, setCoinBusy] = useState(null);     // uid being updated

  // ── Admin: custom tag approvals ────────────────────────────────────────────
  // Someone has already paid for each of these and can't wear it until it's
  // decided, so the queue lives at the top of the admin block rather than
  // buried under the audit.
  const [tagQueue, setTagQueue] = useState([]);
  const [tagBusy, setTagBusy] = useState(null);

  useEffect(() => {
    if (!admin) return undefined;
    return listenPendingCustomTags(setTagQueue);
  }, [admin]);

  const handleTagDecision = async (req, approve) => {
    const price = (req.price || CUSTOM_TAG_PRICE).toLocaleString();
    if (!window.confirm(approve
      ? `Approve "${req.slug.toUpperCase()}" for ${req.ownerName}?\n\n`
        + `It goes into their inventory to equip, and the ${price} coins they `
        + `already paid stay spent. Nobody else can ever claim this text.`
      : `Deny "${req.slug.toUpperCase()}" from ${req.ownerName}?\n\n`
        + `They get all ${price} coins back. The text stays claimed so it can't `
        + `be requested again — nobody gets it, including them.`)) return;
    setTagBusy(req.slug);
    try {
      if (approve) await approveCustomTag(req);
      else await denyCustomTag(req);
    } catch (e) {
      alert(`${approve ? 'Approve' : 'Deny'} failed${e?.code ? ` (${e.code})` : ''} — check Firestore admin rules.`);
    }
    setTagBusy(null);
  };

  // ── Admin: placement audit (read-only) ─────────────────────────────────────
  const [audit, setAudit] = useState(null);           // null until run
  const [auditBusy, setAuditBusy] = useState(false);

  // Alphabetical by default; by balance when hunting for the balances that
  // don't add up — a runaway one is invisible in an alphabetical list.
  const [coinSort, setCoinSort] = useState('name');
  const loadCoinUsers = async (sort = coinSort) => {
    setCoinSort(sort);
    try { setCoinUsers(await adminListUsers(100, sort)); } catch { setCoinUsers([]); }
  };

  // Per-player draft amounts, keyed by uid so two rows can't share one box.
  const [coinAmounts, setCoinAmounts] = useState({});

  const handleGrantTyped = async (uid) => {
    const amount = Math.trunc(Number(coinAmounts[uid]));
    if (!Number.isFinite(amount) || amount === 0) return;
    await handleGrant(uid, amount);
    setCoinAmounts(a => ({ ...a, [uid]: '' }));
  };

  const handleGrant = async (uid, amount) => {
    setCoinBusy(uid);
    try {
      const coins = await adminGrantCoins(uid, amount);
      setCoinUsers(users => users.map(u => (u.uid === uid ? { ...u, coins } : u)));
    } catch (e) {
      console.error('Admin coin grant failed:', e);
      alert(`Grant failed${e?.code ? ` (${e.code})` : ''} — check Firestore admin rules.`);
    }
    setCoinBusy(null);
  };

  /**
   * Put a streak back. The number typed is the day they SHOULD be on.
   *
   * The confirm is not ceremony. This writes a number nobody earned, and the
   * one keystroke between 14 and 144 is invisible on a phone until it is on
   * somebody's Games page.
   */
  const handleSetStreak = async (uid, name) => {
    const raw = streakInputs[uid];
    const day = Math.floor(Number(raw));
    if (!raw || !Number.isFinite(day) || day < 0 || day > MAX_ADMIN_STREAK) {
      alert(`Enter a day between 0 and ${MAX_ADMIN_STREAK}.`);
      return;
    }
    const who = name || 'this player';
    if (!window.confirm(day === 0
      ? `Clear ${who}'s streak entirely?`
      : `Set ${who}'s daily streak to day ${day}?`)) return;
    setCoinBusy(uid);
    try {
      const res = await adminSetStreak(uid, day);
      setCoinUsers(users => users.map(u => (u.uid === uid
        ? { ...u, bonusStreak: res.day, lastBonusDate: res.lastBonusDate } : u)));
      setStreakInputs(v => ({ ...v, [uid]: '' }));
      // The shortfall is the whole reason this returns anything. Their claim
      // today already paid at the broken streak, so restoring the number alone
      // leaves them short the coins the day was actually worth — and an admin
      // who is not told will not think to make it good.
      if (res.shortfall > 0) {
        alert(`Streak set to day ${res.day}.\n\nThey already claimed today at the broken `
          + `streak, so they were paid ${res.shortfall.toLocaleString()} coins less than `
          + `day ${res.day} is worth. Type ${res.shortfall} in the amount box and tap Give `
          + `if you want to make that up.`);
      }
    } catch (e) {
      console.error('Admin streak set failed:', e);
      alert(`Could not set the streak${e?.code ? ` (${e.code})` : ''} — ${e?.message || 'check Firestore admin rules.'}`);
    }
    setCoinBusy(null);
  };

  const handleResetBonus = async (uid) => {
    setCoinBusy(uid);
    try {
      await adminResetBonus(uid);
      setCoinUsers(users => users.map(u => (u.uid === uid ? { ...u, lastBonusDate: null } : u)));
    } catch (e) {
      console.error('Admin bonus reset failed:', e);
      alert(`Reset failed${e?.code ? ` (${e.code})` : ''} — check Firestore admin rules.`);
    }
    setCoinBusy(null);
  };

  const handleResetCoins = async (uid, name) => {
    if (!window.confirm(`Reset ${name || 'this player'}'s coins back to 100?`)) return;
    setCoinBusy(uid);
    try {
      const coins = await adminResetCoins(uid);
      setCoinUsers(users => users.map(u => (u.uid === uid ? { ...u, coins } : u)));
    } catch (e) {
      console.error('Admin coin reset failed:', e);
      alert(`Reset failed${e?.code ? ` (${e.code})` : ''} — check Firestore admin rules.`);
    }
    setCoinBusy(null);
  };

  /**
   * Let somebody find the ten-billion-coin easter egg again.
   *
   * `eggFoundAt` is the ENTIRE bound on that payout — the claimEasterEgg
   * function reads it in a transaction and refuses a second claim — so this
   * button is worth another go at whatever tier is live to whoever does the
   * taps next. WHICH TIER IS NOT KNOWABLE FROM HERE: it depends on whether
   * anybody holds the crown, which only the server reads. So the confirmation
   * names both figures rather than guessing one and being wrong by a factor
   * of a million. The
   * confirmation says so in those words rather than asking "are you sure":
   * every other Reset on this row costs somebody something, and this one is
   * the only one that hands out more than every other faucet in the game put
   * together.
   */
  const handleResetEasterEgg = async (uid, name) => {
    if (!window.confirm(
      `Let ${name || 'this player'} find the easter egg again?\n\n`
      + `That is another ${EGG_PRIZE.toLocaleString()} coins if nobody has found `
      + `it yet, or ${EGG_LATE_PRIZE.toLocaleString()} if somebody already has, `
      + 'paid the next time they do the sequence. It shows up in the Coin '
      + 'Tracker under Easter Egg.')) return;
    setCoinBusy(uid);
    try {
      await adminResetEasterEgg(uid);
      setCoinUsers(users => users.map(u => (u.uid === uid ? { ...u, eggFoundAt: null } : u)));
    } catch (e) {
      console.error('Admin easter egg reset failed:', e);
      alert(`Reset failed${e?.code ? ` (${e.code})` : ''} — check Firestore admin rules.`);
    }
    setCoinBusy(null);
  };

  const handleResetTurtle = async (uid, name) => {
    if (!window.confirm(
      `Start ${name || 'this player'}'s turtle over?\n\n`
      + 'Their turtle is deleted — every upgrade, whatever is in his satchel, and any '
      + 'quest he is out on. Next time they open the game they hatch a new one from '
      + 'scratch. Their coin balance is not touched.')) return;
    setCoinBusy(uid);
    try {
      await adminResetTurtle(uid);
    } catch (e) {
      console.error('Admin turtle reset failed:', e);
      alert(`Reset failed${e?.code ? ` (${e.code})` : ''} — check Firestore admin rules.`);
    }
    setCoinBusy(null);
  };

  /**
   * Start somebody's Turtle Warfare base over.
   *
   * Worded to say what a reset actually costs, because this is the most
   * expensive button on the panel: a maxed base is millions of coins of
   * buildings, troop levels and camp space, and none of it comes back. The
   * confirm names the treasury too — it is coins, sitting there, and an admin
   * about to delete somebody's savings should have been told so.
   */
  const handleResetWarfare = async (uid, name) => {
    if (!window.confirm(
      `Start ${name || 'this player'}'s Turtle Warfare base over?\n\n`
      + 'Their base is deleted — every building and its level, troop levels, camp '
      + 'space, whatever is in the treasury, and their shield. Next time they open '
      + 'the game they build a new base from scratch. The raids against them go '
      + 'with it; the record of raids THEY made is kept, because that is the audit '
      + 'trail for coins they were paid. Their coin balance is not touched.')) return;
    setCoinBusy(uid);
    try {
      await adminResetBase(uid);
    } catch (e) {
      console.error('Admin warfare reset failed:', e);
      alert(`Reset failed${e?.code ? ` (${e.code})` : ''} — check Firestore admin rules.`);
    }
    setCoinBusy(null);
  };

  const handleResetGolfScore = async (uid, name) => {
    if (!window.confirm(`Delete ${name || 'this player'}'s Daily Golf score for today? They'll be able to play again.`)) return;
    setCoinBusy(uid);
    const ok = await resetDailyGolfScore(uid);
    if (!ok) alert('Reset failed — check Firestore admin rules.');
    setCoinBusy(null);
  };

  const handleResetWordHuntScore = async (uid, name) => {
    if (!window.confirm(`Delete ${name || 'this player'}'s Word Hunt score for today? They'll be able to play again.`)) return;
    setCoinBusy(uid);
    const ok = await resetDailyWordHuntScore(uid);
    if (!ok) alert('Reset failed — check Firestore admin rules.');
    setCoinBusy(null);
  };

  const handleResetRacerTime = async (uid, name) => {
    const isMe = uid === auth.currentUser?.uid;
    if (!window.confirm(
      `Delete ${name || 'this player'}'s Daily Racer times for today — official run and practice best?`
      + (isMe ? '\n\nYour 3 practice attempts are restored too.'
              : "\n\nTheir practice attempts can't be restored from here — that counter lives on their own device.")
    )) return;
    setCoinBusy(uid);
    const ok = await resetDailyRacerTime(uid);
    // The attempt counter is local-only, so this can only ever give back the
    // admin's own attempts — see clearLocalRacerPractice.
    if (ok && isMe) clearLocalRacerPractice();
    if (!ok) alert('Reset failed — check Firestore admin rules.');
    setCoinBusy(null);
  };

  // Placement audit — reads only. It recomputes what the leaderboards say
  // each player's placements should be and diffs that against the counters
  // stored on their profile; repairing anything is a separate decision.
  const handleRunAudit = async () => {
    setAuditBusy(true);
    setAudit(null);
    try {
      setAudit(await runPlacementAudit());
    } catch (e) {
      alert(`Audit failed${e?.code ? ` (${e.code})` : ''} — check Firestore admin rules.`);
    }
    setAuditBusy(false);
  };

  // Repair one player's counters. Offered in both directions now: inflated
  // counters from the old duplicate-payout bug, and under-counted ones from
  // placements the settler's lookback window passed by and will never revisit.
  // What is NOT written either way is the backlog still queued for the
  // settler — that gets added and paid when it settles, and writing it here
  // would leave the stats right and the coins missing.
  const handleRepair = async (row) => {
    const fix = row.games.filter(g => g.fixable);
    const summary = fix
      .map(g => `${g.label}: ${g.stored.wins}/${g.stored.seconds}/${g.stored.thirds}`
        + ` → ${g.settled.wins + g.stranded.wins}/${g.settled.seconds + g.stranded.seconds}`
        + `/${g.settled.thirds + g.stranded.thirds}`)
      .join('\n');
    const pending = row.games.reduce((n, g) => n + (g.pending || 0), 0);
    const stranded = row.games.reduce((n, g) => n + (g.strandedCount || 0), 0);
    if (!window.confirm(
      `Rewrite ${row.displayName}'s placement counters to match the leaderboards?\n\n`
      + `${summary}\n\n`
      + (stranded > 0
        ? `${stranded} placement${stranded === 1 ? '' : 's'} the settler skipped `
          + `(older than its catch-up window) ${stranded === 1 ? 'is' : 'are'} being added — `
          + `the coins for ${stranded === 1 ? 'it' : 'them'} were never paid and this `
          + `doesn't pay them.\n\n`
        : '')
      + (pending > 0
        ? `${pending} placement${pending === 1 ? '' : 's'} still queued to settle `
          + `${pending === 1 ? 'is' : 'are'} left out — ${pending === 1 ? 'it' : 'they'}'ll be `
          + `added, and paid, when they settle normally.\n\n`
        : '')
      + `Coin balances are not changed.`
    )) return;
    setAuditBusy(true);
    try {
      await repairPlayerPlacements(row.uid, row.games);
      setAudit(await runPlacementAudit());
    } catch (e) {
      alert(`Repair failed${e?.code ? ` (${e.code})` : ''} — check Firestore admin rules.`);
    }
    setAuditBusy(false);
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
      navigate("/");
    } catch (error) {
      console.error("Logout error:", error);
    }
  };

  // ── ACCOUNT DELETION ──────────────────────────────────────────────────────
  const [confirmDelete, setConfirmDelete] = useState(false);
  const guest = isGuest(auth.currentUser);
  const [upsell, setUpsell] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteStep, setDeleteStep] = useState('');
  const [deleteError, setDeleteError] = useState('');

  const handleDeleteAccount = async () => {
    if (deleting) return;                 // the button stays put while it works
    setDeleting(true);
    setDeleteError('');
    const { ok, failed } = await deleteAccount({ onProgress: setDeleteStep });
    setDeleting(false);
    setConfirmDelete(false);
    if (ok) {
      // The auth user is gone, so every listener in the app is about to start
      // failing. A hard reload lands on the sign-in screen with nothing stale
      // still mounted behind it.
      window.location.replace('/');
      return;
    }
    // NOT SILENT. A deletion that half-worked and said nothing leaves somebody
    // believing they are gone when they are not.
    setDeleteError(failed.join(' · '));
  };

  const handleFeedback = () => {
    const subject = encodeURIComponent(FEEDBACK_SUBJECT);
    const body = encodeURIComponent(FEEDBACK_BODY);
    window.location.href = `mailto:${FEEDBACK_EMAIL}?subject=${subject}&body=${body}`;
  };

  return (
    <div className="settings-container">
      <div className="settings-content">
        <h1 className="settings-title">Settings</h1>

        <div className="settings-section">
          <h2 className="settings-section-label">Account</h2>
          {/* A GUEST SEES THE PITCH, NOT THE BUTTONS. There is no profile to
              edit and no account to delete: the session is anonymous and ends
              on sign-out. Tapping through opens the same account pitch the
              locked game buttons open (GUEST_LIMITS.account). */}
          {guest ? (
            <>
              <button className="settings-item" onClick={() => setUpsell('account')}>
                Playing as a guest — create a free account
              </button>
              <p className="settings-note">
                Your guest name is temporary and nothing is saved. A free account keeps your
                coins, scores and friends, and lets you choose a name and photo.
              </p>
            </>
          ) : (
            <button
              className="settings-item"
              onClick={() => navigate("/edit-profile")}
            >
              Edit Profile
            </button>
          )}
          {/* My Stats lived here until v1.70.1.41 — it's now surfaced on the
              Games page instead, where people actually find it. The
              /my-stats route stays (the card and the friends-list ⚖️ button
              both navigate to it). */}
        </div>

        {/* Renders nothing until somebody is blocked — see the component. */}
        <BlockedPlayers />

        <div className="settings-section">
          <h2 className="settings-section-label">Gameplay</h2>
          <label className="settings-toggle-row" htmlFor="sound-toggle">
            <span>
              <span className="settings-toggle-label">Sound</span>
              <span className="settings-toggle-hint">Play sounds across the whole app — clicks, cards, golf shots &amp; turn alerts</span>
            </span>
            <input
              id="sound-toggle"
              type="checkbox"
              className="settings-toggle-switch"
              checked={soundOn}
              onChange={handleToggleSound}
            />
          </label>

          {/* Deliberately outside every `admin &&` block below: this is the
              one control that stays visible while previewing, and the only
              way back to admin. */}
          {realAdmin && (
            <label className="settings-toggle-row" htmlFor="view-as-player-toggle">
              <span>
                <span className="settings-toggle-label">View as a player</span>
                <span className="settings-toggle-hint">
                  Hides every admin control and test-mode game so you see the app the way
                  everyone else does. Only you can see this switch. Reloads when changed.
                </span>
              </span>
              <input
                id="view-as-player-toggle"
                type="checkbox"
                className="settings-toggle-switch"
                checked={viewingAsPlayer}
                onChange={handleToggleViewAsPlayer}
              />
            </label>
          )}
        </div>

        {admin && (
          <div className="settings-section">
            <h2 className="settings-section-label">Admin — Beta Users</h2>
            <div className="settings-toggle-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
              <span className="settings-toggle-hint">
                Beta users can see games set to "Test Mode for Only Admin". One email per line.
              </span>
              <textarea
                value={betaInput}
                onChange={e => setBetaInput(e.target.value)}
                rows={4}
                placeholder="user@example.com"
                style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.15)', borderRadius: 8, color: '#fff', padding: '8px 10px', fontSize: '0.85rem', resize: 'vertical' }}
              />
              <button
                className="admin-status-btn selected"
                onClick={() => {
                  const emails = betaInput.split('\n').map(e => e.trim()).filter(Boolean);
                  setBetaEmails(emails).catch(() => {});
                }}
              >
                Save Beta Users
              </button>
              {betaEmails.length > 0 && (
                <span className="settings-toggle-hint">{betaEmails.length} beta user{betaEmails.length !== 1 ? 's' : ''} currently active</span>
              )}
            </div>
          </div>
        )}

        {/* Sits directly above the coin panel on purpose: "who has too many
            coins?" and "where did those coins come from?" are the same
            question asked twice, and the answer to the second is here. */}
        {/* Above the coin tracker on purpose: "is anything broken" comes
            before "where did the money go". And above both: "is anybody
            here" - every account, not only friends, which is the one view
            of presence the friends page cannot give the owner. */}
        {admin && <OnlineNow />}
        {admin && <ErrorLog />}
        {admin && <EggRunReadout />}
        {admin && <EggAttemptLog />}
        {admin && <CoinTracker />}

        {admin && (
          <div className="settings-section">
            <h2 className="settings-section-label">Admin — Coins &amp; Daily Scores</h2>
            <div className="settings-toggle-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
              <span className="settings-toggle-hint">
                Grant coins, reset a daily bonus, reset a balance back to 100, or clear an
                individual player's today's Daily Golf score, Word Hunt score, or their Daily
                Racer times (official run and practice best), so they can replay. Reset Turtle
                and Reset Warfare are different in kind — they delete the whole thing and the
                player starts that game over, so both ask first.
              </span>
              {coinUsers === null ? (
                <button className="admin-status-btn" onClick={() => loadCoinUsers('name')}>Load Players</button>
              ) : coinUsers.length === 0 ? (
                <span className="settings-toggle-hint">No players found.</span>
              ) : <>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    className="admin-status-btn"
                    style={{ flex: 1, opacity: coinSort === 'name' ? 1 : 0.55 }}
                    onClick={() => loadCoinUsers('name')}
                  >By name</button>
                  <button
                    className="admin-status-btn"
                    style={{ flex: 1, opacity: coinSort === 'coins' ? 1 : 0.55 }}
                    onClick={() => loadCoinUsers('coins')}
                  >Richest first</button>
                </div>
                {coinSort === 'coins' && (
                  <span className="settings-toggle-hint">
                    Anything flagged ⚠ is above {IMPLAUSIBLE_BALANCE.toLocaleString()} — more than
                    honest play explains. Not proof on its own, but worth asking about.
                  </span>
                )}
              </> }
              {coinUsers !== null && coinUsers.map(u => (
                <div key={u.uid} style={{
                  display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
                  padding: '6px 8px', borderRadius: 8, background: 'rgba(255,255,255,0.04)',
                  opacity: coinBusy === u.uid ? 0.5 : 1,
                }}>
                  <span style={{ flex: 1, minWidth: 90, fontSize: '0.85rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {u.displayName || u.uid.slice(0, 8)}
                  </span>
                  <span style={{
                    fontSize: '0.8rem', fontWeight: 700,
                    color: (u.coins || 0) >= IMPLAUSIBLE_BALANCE ? '#f87171' : 'var(--gold-bright, #f0cf8c)',
                  }}>
                    {(u.coins || 0) >= IMPLAUSIBLE_BALANCE ? '⚠ ' : ''}
                    <Coin /> {typeof u.coins === 'number' ? u.coins.toLocaleString() : '—'}
                  </span>
                  <button className="admin-status-btn" disabled={coinBusy === u.uid} onClick={() => handleGrant(u.uid, 100)}>+100</button>
                  <button className="admin-status-btn" disabled={coinBusy === u.uid} onClick={() => handleGrant(u.uid, 1000)}>+1000</button>
                  {/* Type an amount instead of tapping +1000 eleven times.
                      Negative is allowed on purpose — taking coins back off an
                      inflated balance is the other half of this panel's job,
                      and adminGrantCoins already clamps the result at zero. */}
                  <input
                    className="admin-coin-input"
                    type="number"
                    inputMode="numeric"
                    placeholder="Amount"
                    value={coinAmounts[u.uid] ?? ''}
                    onChange={e => setCoinAmounts(a => ({ ...a, [u.uid]: e.target.value }))}
                    onKeyDown={e => { if (e.key === 'Enter') handleGrantTyped(u.uid); }}
                  />
                  <button
                    className="admin-status-btn"
                    disabled={coinBusy === u.uid || !Number.isFinite(Number(coinAmounts[u.uid])) || !coinAmounts[u.uid]}
                    onClick={() => handleGrantTyped(u.uid)}
                  >
                    Give
                  </button>
                  {/* WHERE THEIR STREAK ACTUALLY IS, not what is stored.
                      currentDailyStreak resolves the number against the date,
                      so a stored 14 whose last claim was a week ago reads 0 —
                      which is the difference between a streak that needs
                      restoring and one that is fine. */}
                  <span
                    style={{ fontSize: '0.78rem', fontWeight: 700, color: '#ffb45c' }}
                    title={`Last claim: ${u.lastBonusDate || 'never'}`}
                  >
                    🔥 {currentDailyStreak(u.lastBonusDate, u.bonusStreak)}
                  </span>
                  <input
                    className="admin-coin-input"
                    type="number"
                    inputMode="numeric"
                    placeholder="Day"
                    value={streakInputs[u.uid] ?? ''}
                    onChange={e => setStreakInputs(v => ({ ...v, [u.uid]: e.target.value }))}
                    onKeyDown={e => { if (e.key === 'Enter') handleSetStreak(u.uid, u.displayName); }}
                  />
                  <button
                    className="admin-status-btn"
                    disabled={coinBusy === u.uid || streakInputs[u.uid] === undefined || streakInputs[u.uid] === ''}
                    title="Put their daily streak back to this day"
                    onClick={() => handleSetStreak(u.uid, u.displayName)}
                  >
                    Set Streak
                  </button>
                  <button
                    className="admin-status-btn"
                    disabled={coinBusy === u.uid || canClaimDailyBonus(u.lastBonusDate)}
                    title={canClaimDailyBonus(u.lastBonusDate) ? 'Bonus already available' : 'Let them claim +100 again today'}
                    onClick={() => handleResetBonus(u.uid)}
                  >
                    Reset Bonus
                  </button>
                  <button
                    className="admin-status-btn"
                    disabled={coinBusy === u.uid}
                    title="Reset their coin balance back to 100"
                    onClick={() => handleResetCoins(u.uid, u.displayName)}
                  >
                    Reset Coins
                  </button>
                  {/* ALWAYS RENDERED, AND THAT IS THE FIX. It used to be
                      hidden behind `u.eggFoundAt`, on the reasoning that a
                      button which does nothing has no business on a row where
                      every other button does something. The effect was that
                      NOBODY HAD FOUND THE EGG YET, so the control did not
                      exist anywhere — "I can't find where as an admin to reset
                      an Easter egg for a user" — and it was missing precisely
                      when somebody was trying to test the feature.
                      Disabled-with-a-reason says the same thing and can be
                      found. */}
                  <button
                    className="admin-status-btn"
                    disabled={coinBusy === u.uid || !u.eggFoundAt}
                    title={u.eggFoundAt
                      ? 'Let them find the easter egg again — the first-finder '
                        + 'prize if nobody holds it, otherwise the small one'
                      : "They haven't found the easter egg yet — nothing to reset"}
                    onClick={() => handleResetEasterEgg(u.uid, u.displayName)}
                  >
                    {u.eggFoundAt ? 'Reset Easter Egg' : 'Egg Not Found'}
                  </button>
                  <button
                    className="admin-status-btn"
                    disabled={coinBusy === u.uid}
                    title="Delete their Daily Golf score for today"
                    onClick={() => handleResetGolfScore(u.uid, u.displayName)}
                  >
                    Reset Golf Score
                  </button>
                  <button
                    className="admin-status-btn"
                    disabled={coinBusy === u.uid}
                    title="Delete their Word Hunt score for today"
                    onClick={() => handleResetWordHuntScore(u.uid, u.displayName)}
                  >
                    Reset Word Hunt
                  </button>
                  <button
                    className="admin-status-btn"
                    disabled={coinBusy === u.uid}
                    title="Delete their Daily Racer official time and practice best for today"
                    onClick={() => handleResetRacerTime(u.uid, u.displayName)}
                  >
                    Reset Racer Times
                  </button>
                  <button
                    className="admin-status-btn"
                    disabled={coinBusy === u.uid}
                    title="Delete their turtle entirely — they hatch a new one from scratch"
                    onClick={() => handleResetTurtle(u.uid, u.displayName)}
                  >
                    Reset Turtle
                  </button>
                  <button
                    className="admin-status-btn"
                    disabled={coinBusy === u.uid}
                    title="Delete their Turtle Warfare base entirely — they build a new one from scratch"
                    onClick={() => handleResetWarfare(u.uid, u.displayName)}
                  >
                    Reset Warfare
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {admin && (
          <div className="settings-section">
            <h2 className="settings-section-label">
              Admin — Custom Tags{tagQueue.length > 0 && ` (${tagQueue.length})`}
            </h2>
            <div className="settings-toggle-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
              <span className="settings-toggle-hint">
                Player-written 1-of-1 tags, already paid for and waiting to be read.
                Approving puts the tag in their inventory to equip. Denying refunds every
                coin but keeps the text claimed, so the same one can't be requested again.
              </span>
              {tagQueue.length === 0 ? (
                <span className="settings-toggle-hint">Nothing waiting.</span>
              ) : tagQueue.map(req => (
                <div key={req.slug} style={{
                  padding: '8px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.04)',
                }}>
                  <div style={{ fontSize: '0.95rem', fontWeight: 800, letterSpacing: '0.08em' }}>
                    {req.slug.toUpperCase()}
                  </div>
                  <div style={{ fontSize: '0.75rem', opacity: 0.7, margin: '2px 0 8px' }}>
                    {req.ownerName} · <Coin /> {(req.price || CUSTOM_TAG_PRICE).toLocaleString()} held
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      className="admin-status-btn"
                      style={{ flex: 1 }}
                      disabled={tagBusy === req.slug}
                      onClick={() => handleTagDecision(req, true)}
                    >
                      Approve
                    </button>
                    <button
                      className="admin-status-btn"
                      style={{
                        flex: 1, background: 'rgba(239,68,68,0.18)', color: '#f87171',
                        border: '1px solid rgba(239,68,68,0.3)',
                      }}
                      disabled={tagBusy === req.slug}
                      onClick={() => handleTagDecision(req, false)}
                    >
                      Deny &amp; Refund
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <PhotoModeration />

            <PerfPanel />

            <GamePlaysPanel />

            <h2 className="settings-section-label">Admin — Placement Audit</h2>
            <div className="settings-toggle-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
              <span className="settings-toggle-hint">
                Recomputes every player's daily/weekly placements from the leaderboards and
                compares them with the counters stored on their profile. Reads only — nothing
                is written. <strong>Over</strong> means more placements are stored than the
                leaderboards can justify (the pre-v1.70.1.49 duplicate-payout bug, which only
                ever hit admin accounts). <strong>Under</strong> means fewer — either a backlog
                still queued to settle, which needs no help, or placements the settler's 14-day
                catch-up window moved past and will never revisit. Fix is offered whenever
                there's something in the second group.
              </span>

              <button className="admin-status-btn" disabled={auditBusy} onClick={handleRunAudit}>
                {auditBusy ? 'Auditing…' : audit ? 'Re-run Audit' : 'Run Audit'}
              </button>

              {audit && (
                <>
                  <span className="settings-toggle-hint">
                    {audit.checkedUsers} player{audit.checkedUsers !== 1 ? 's' : ''} checked —{' '}
                    {audit.overCount === 0
                      ? 'no inflated counters found'
                      : `${audit.overCount} with inflated counters`}
                    {audit.underCount > 0 && `, ${audit.underCount} under`}
                    {audit.fixableCount === 0 ? '. Nothing to fix.' : `. ${audit.fixableCount} fixable.`}
                    {audit.truncated.length > 0 && ` Incomplete: hit the read cap on ${audit.truncated.join(', ')}.`}
                  </span>

                  {audit.rows.filter(r => r.over || r.under).length === 0 ? (
                    <span className="settings-toggle-hint">Every player matches their leaderboards.</span>
                  ) : audit.rows.filter(r => r.over || r.under).map(row => (
                    <div key={row.uid} style={{
                      padding: '6px 8px', borderRadius: 8, background: 'rgba(255,255,255,0.04)',
                    }}>
                      <div style={{ fontSize: '0.85rem', fontWeight: 600, marginBottom: 4 }}>
                        {row.displayName}
                        {row.over && <span style={{ color: '#f2a3a3' }}> · inflated</span>}
                        {row.under && <span style={{ color: '#f5d59a' }}> · under</span>}
                      </div>
                      {row.games.filter(g => g.over || g.under).map(g => (
                        <div key={g.key} style={{ fontSize: '0.78rem', opacity: 0.85, paddingLeft: 6 }}>
                          {g.label}: stored {g.stored.wins}/{g.stored.seconds}/{g.stored.thirds}
                          {' · actual '}{g.actual.wins}/{g.actual.seconds}/{g.actual.thirds}
                          {' · '}{g.played} round{g.played !== 1 ? 's' : ''} played
                          {g.strandedCount > 0 && (
                            <span style={{ color: '#f5d59a' }}>
                              {' · '}{g.strandedCount} skipped by settling
                            </span>
                          )}
                          {g.pending > 0 && (
                            <span style={{ opacity: 0.7 }}>{' · '}{g.pending} queued to settle</span>
                          )}
                        </div>
                      ))}
                      {row.fixable ? (
                        <button
                          className="admin-status-btn"
                          style={{ marginTop: 6 }}
                          disabled={auditBusy}
                          title="Rewrite these counters to match the leaderboards (coins unchanged)"
                          onClick={() => handleRepair(row)}
                        >
                          Fix {row.displayName}
                        </button>
                      ) : (
                        <div style={{ fontSize: '0.72rem', opacity: 0.6, paddingLeft: 6, marginTop: 4 }}>
                          Nothing to fix — the difference is all queued to settle, and settling
                          pays it.
                        </div>
                      )}
                    </div>
                  ))}
                  <span className="settings-toggle-hint">
                    Counts read wins/runner-ups/thirds. Fix rewrites the counters to what has
                    settled plus what settling skipped, and leaves the settle watermark alone
                    so the queued backlog still settles and still pays. Running it twice writes
                    the same numbers. Coin balances are never changed — including for
                    placements settling skipped, whose coins were never paid.
                  </span>
                </>
              )}
            </div>
          </div>
        )}

        {admin && (
          <div className="settings-section">
            <h2 className="settings-section-label">Admin — Game Status</h2>
            {ADMIN_GAMES.map(({ key, label }) => (
              <div key={key} className="settings-toggle-row admin-game-row">
                <span>
                  <span className="settings-toggle-label">{label}</span>
                  <span className="settings-toggle-hint">
                    Test Mode for All Users shows everyone the game with a test note. Test Mode for Only
                    Admin and Disable hide the game from everyone but you.
                  </span>
                </span>
                <div className="admin-status-row">
                  {GAME_STATUSES.map(status => (
                    <button
                      key={status}
                      className={`admin-status-btn${statusFor(gameStatus, key) === status ? ' selected' : ''} ${status}`}
                      onClick={() => handleSetGameStatus(key, status)}
                    >
                      {STATUS_LABELS[status]}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="settings-section">
          <h2 className="settings-section-label">About</h2>
          <button className="settings-item" onClick={handleFeedback}>
            Send Feedback
          </button>
          <button className="settings-item" onClick={() => navigate('/terms')}>
            Terms of Use
          </button>
          <button className="settings-item" onClick={() => navigate('/privacy')}>
            Privacy Policy
          </button>
        </div>

        {/* ── DELETING YOUR ACCOUNT ──────────────────────────────────────────
            Last, and visually apart from everything above it. An app that
            makes accounts has to let people unmake them — app stores require
            it and so does GDPR — but it is also the only irreversible button
            in the app, so it does not sit among the toggles. */}
        {!guest && <div className="settings-section settings-danger">
          <h2 className="settings-section-label">Account</h2>
          <button className="settings-item settings-item-danger"
            onClick={() => { setDeleteError(''); setConfirmDelete(true); }}>
            Delete Account
          </button>
          <p className="settings-note">
            Removes your profile, scores, friends, messages, turtle and base,
            and signs you out for good. This cannot be undone.
          </p>
          {deleteError && <div className="golf-error">{deleteError}</div>}
        </div>}
      </div>

      {upsell && <GuestUpsell capability={upsell} onDismiss={() => setUpsell(null)} />}

      {confirmDelete && (
        <ConfirmModal
          title="Delete your account?"
          /* THE CONSEQUENCES, NOT A SHRUG. "Are you sure?" tells somebody
             nothing they did not already know; what they need is the list of
             what goes and the fact that none of it comes back. While it runs,
             the message becomes the stage it is on — this can take a few
             seconds and a frozen modal reads as a crash. */
          message={deleting
            ? (deleteStep ? `${deleteStep}…` : 'Deleting…')
            : 'Your profile, coins, scores, friends, messages, turtle and base '
              + 'will be permanently deleted, and you will be signed out. '
              + 'There is no backup and this cannot be undone.'}
          actions={deleting ? [] : [
            {
              label: 'Delete everything',
              className: 'golf-btn danger',
              onClick: handleDeleteAccount,
            },
            {
              label: 'Keep my account',
              className: 'golf-btn',
              onClick: () => setConfirmDelete(false),
            },
          ]}
        />
      )}

      <button className="logout-btn" onClick={handleLogout}>
        Logout
      </button>

      <p className="settings-version">v{__APP_VERSION__}</p>
    </div>
  );
}
