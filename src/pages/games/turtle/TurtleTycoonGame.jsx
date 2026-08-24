/**
 * TurtleTycoonGame — the whole of Turtle Traveler Tycoon, v1.
 *
 * Three states, and the screen is really just deciding which one you are in:
 *   no turtle   the hatchery — name him, paint him, and the guided first run
 *   at home     satchel filling, three quests on the board, upgrades
 *   away        a timer, and nothing to do but wait
 *
 * All the numbers live in utils/turtle.js. This file renders them and calls
 * the writes; it decides nothing about what anything is worth, which is what
 * lets the balance be re-tuned without touching a line of layout.
 */
import { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../../../firebase';
import { isGuest } from '../../../utils/guest';
import { isAdmin } from '../../../utils/admin';
import { listenUserCoins, STARTING_COINS } from '../../../utils/coins';
import { equipItem } from '../../../utils/shop';
import { setActiveGame, clearActiveGame } from '../../../utils/friends';
import RulesButton from '../../../components/RulesButton';
import ConfirmModal from '../../../components/ConfirmModal';
import LoadingDots from '../../../components/LoadingDots';
import Turtle from '../../../components/Turtle';
import TurtleRules from './TurtleRules';
import EscapeGame from './EscapeGame';
import SpinWheel, { SPIN_MS } from './SpinWheel';
import TurtleTutorial from './TurtleTutorial';
import HuntTab from './HuntTab';
import GearCloset from '../../../components/GearCloset';
import {
  TRACKS, SHELL_COLORS, PATTERNS, MAX_RANK, MAX_NAME_LEN,
  listenTurtle, createTurtle, customizeTurtle, collectSatchel, startQuest,
  claimQuest, upgradeTrack, questBoard, questRemaining, questDone, tierById,
  pendingCoins, satchelCap, ratePerHour, msUntilFull, questDuration, questHaul, mishapChance,
  upgradeCost, ranks, tsMillis, validateTurtleName, gearTier,
  isCaptured, escapeSpent, markAttempt, resolveEscape, escapeReward, ESCAPE_MULT,
  pendingBattles, settleBattle,
  canPrestige, prestigeBlockedReason, prestigeLevel, prestigeMult, nextPrestige,
  prestigeTurtle, MAX_PRESTIGE,
  spinRush, rankAllowed, upgradeBlockedReason, spendArtifact,
} from '../../../utils/turtle';
import {
  spinWheel, spinBlockedReason, msUntilSpin, spinPanelVisible, stampMs, SPIN_PRIZES,
} from '../../../utils/turtleSpin';
import {
  TUT, TUT_TOTAL, tutorialStep, recordMilestone, skipTutorial,
} from '../../../utils/turtleTutorial';
import { tourShown, markTourShown } from '../../../utils/tourSeen';
import {
  MILESTONES, RARE_COSMETICS, nextMilestone, milestonesPassed, tokensAvailable,
  foundCosmetics, lifetimeOf,
} from '../../../utils/turtleRewards';
import { ADMIN_ACTIONS, ADMIN_GROUPS, QUEST_SEED_ACTIONS } from '../../../utils/turtleAdmin';
import { GEAR_ADMIN_ACTIONS } from '../../../utils/gearAdmin';
import {
  ARTIFACTS, foundArtifacts, hasArtifact, artifactBlockedReason, msUntilReady,
} from '../../../utils/turtleArtifacts';
import '../golf/css/Golf.css';
import './TurtleTycoon.css';
import { num as n } from '../../../utils/format';


/**
 * THE TABS, AND WHY THEY LIVE IN A CONSTANT.
 *
 * "Look" rather than "Turtle", which is what this tab used to be called. The
 * switch above it now has a Turtle button of its own, and two controls on one
 * screen reading Turtle and meaning different things is a coin toss every time
 * somebody wants to repaint him.
 *
 * The rename is also what broke the chest. The reward card told a player who
 * had just found a rare shell to "put it on him in the Turtle tab" — a tab
 * that had not existed for months. They went looking, found the only tab that
 * counts found things (Finds) reading 0 / 5, and reported the chest as empty.
 * The shell was in the wardrobe the whole time; the directions were not.
 *
 * So the names are written ONCE and every piece of copy that sends a player
 * somewhere reads them from here. A tab that gets renamed again now renames
 * itself everywhere, and `tabLabel` throws on an id that is not a real tab
 * rather than quietly printing "undefined tab".
 */
const TABS = [
  ['quests', 'Quests'], ['upgrades', 'Upgrades'], ['finds', 'Finds'], ['look', 'Look'],
];

function tabLabel(id) {
  const found = TABS.find(([k]) => k === id);
  if (!found) throw new Error(`No such tab: ${id}`);
  return found[1];
}

/** A duration as something you can read at a glance. Deliberately coarse above
 *  an hour — "6h 12m" is what you want to know, "6h 12m 04s" is a stopwatch. */
function human(ms) {
  if (ms <= 0) return 'ready';
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(s % 60).padStart(2, '0')}s`;
  return `${s}s`;
}

export default function TurtleTycoonGame() {
  const navigate = useNavigate();
  const user = auth.currentUser;
  const uid = user?.uid;
  const guest = isGuest(user);
  // isAdmin, NOT isRealAdmin. The difference is "view as player": isRealAdmin
  // ignores that toggle on purpose and exists for the toggle itself, so asking
  // it here left the test panel — a row of buttons that write states no player
  // can reach — sitting on the screen throughout a preview that is supposed to
  // show exactly what everybody else sees.
  const admin = isAdmin(user);

  const [turtle, setTurtle] = useState(undefined);   // undefined = still loading
  const [coins, setCoins] = useState(STARTING_COINS);
  const [userDoc, setUserDoc] = useState({});
  // Lazy initialiser: `useState(Date.now())` reads the clock during render,
  // which React counts as impure — the value would change on a re-render that
  // was meant to be free. The function form runs once, at mount.
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const [reward, setReward] = useState(null);        // the come-home modal
  const [tab, setTab] = useState('quests');          // quests | upgrades | finds | look
  /**
   * WHICH HALF OF THE GAME YOU ARE LOOKING AT.
   *
   * The hunt used to be the second of five tabs, which put it BELOW the whole
   * turtle screen — his portrait, his quest, his satchel, the daily wheel — so
   * reaching a different game meant scrolling past all of one to get to the
   * other, and the tiger arrived looking like a sub-feature of the turtle
   * rather than the other half of a two-limbed game.
   *
   * They are separated at the top now. Picking the tiger replaces the turtle's
   * furniture rather than appending to it, which is the only arrangement where
   * the hunt starts at the top of the screen.
   */
  const [half, setHalf] = useState('turtle');       // turtle | tiger
  const [confirmTier, setConfirmTier] = useState(null);
  const [confirmPrestige, setConfirmPrestige] = useState(false);
  // The wheel has three states: idle, turning, and showing what it landed on.
  // `spin` holds the prize from the moment it is CHOSEN, which is before the
  // animation starts — see the header of SpinWheel.
  const [spin, setSpin] = useState(null);
  const [spinning, setSpinning] = useState(false);
  // The escape has three states of its own: not started, playing, and over.
  // `playing` only ever becomes true after the one attempt has been recorded
  // server-side — see markAttempt.
  const [playingEscape, setPlayingEscape] = useState(false);
  // Fights that happened to this player while the app was shut. See the
  // settlement effect below.
  const [news, setNews] = useState(null);
  // Bumped whenever a milestone is recorded, purely to make the walkthrough's
  // position be read again. The value is never read — the position itself lives
  // in turtleTutorial, because a step held in React state would start over
  // every time this screen remounted.
  const [, bumpTut] = useState(0);
  // The full interactive tutorial. Separate from the coach bar: that teaches
  // the first loop by pointing at real controls, this teaches the parts of the
  // game that are DAYS away — captures, fights, prestige — in a sandbox that
  // writes nothing.
  const [tour, setTour] = useState(false);

  /**
   * A PLAYER STARTING FRESH IS TAKEN THROUGH THE WALKTHROUGH.
   *
   * It used to be a button on the hatchery, which a new player could walk
   * straight past — and the whole game is quests, upgrades, captures, fights
   * and prestige, none of which explains itself from a naming screen.
   *
   * `turtle === undefined` means "not known yet", and treating that as "no
   * turtle" would throw a tutorial at somebody who has played for weeks every
   * time Firestore is slow. `null` is the real answer.
   *
   * WHETHER IT HAS BEEN SHOWN BEFORE IS READ ONCE, at mount, and held. It has
   * to be: recording that it has been shown changes what `tourShown` returns,
   * so a value re-read every render would open the walkthrough and close it
   * again on the very next one.
   *
   * Guests are left alone. The screen cannot show the difference — their own
   * message renders first either way — but the RECORD can: without this a
   * guest is marked as having seen a tutorial they never saw, and an account
   * made later on the same device never gets it.
   */
  const [tourWasShown] = useState(() => tourShown('tt', uid));
  const [autoTourDone, setAutoTourDone] = useState(false);
  const autoTour = !guest && turtle === null && !tourWasShown && !autoTourDone;

  /** Marked on the way IN, not on the way out: being interrupted thirty
   *  seconds in must not mean being shown all five minutes again tomorrow.
   *  Sets no state, so it cannot cascade a render. */
  useEffect(() => {
    if (autoTour) markTourShown('tt', uid);
  }, [autoTour, uid]);

  useEffect(() => listenTurtle(uid, setTurtle), [uid]);
  useEffect(() => listenUserCoins(uid, d => { setCoins(d.coins); setUserDoc(d); }), [uid]);

  /**
   * WHAT HAPPENED WHILE YOU WERE AWAY.
   *
   * A raider cannot touch your balance — rules judge one document at a time,
   * so nothing he writes can move your coins. What he leaves behind is a
   * battle document, and this is where it is read, paid, and closed.
   *
   * It runs once per visit rather than on a listener on purpose: settling is
   * a write, and a live subscription that pays out the moment a document
   * appears would fire while the player is mid-quest and re-enter this effect
   * on its own result.
   */
  useEffect(() => {
    if (!uid) return undefined;
    let alive = true;
    (async () => {
      const open = await pendingBattles(uid);
      if (!alive || !open.length) return;
      const settled = [];
      for (const b of open) {
        try { settled.push({ ...b, delta: await settleBattle(uid, b) }); }
        catch { /* it stays open, and the next visit tries again */ }
      }
      if (alive && settled.length) setNews(settled);
    })();
    return () => { alive = false; };
  }, [uid]);

  // One ticker for the whole screen. The satchel, the quest timer and the
  // "full in" line are all pure functions of the clock, so a single interval
  // drives every one of them and nothing needs its own.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!uid) return undefined;
    setActiveGame(uid, { game: 'turtleTycoon', status: 'playing' });
    return () => { clearActiveGame(uid); };
  }, [uid]);

  const say = (msg) => { setToast(msg); setTimeout(() => setToast(null), 2400); };

  const away = !!turtle?.quest;
  const ready = questDone(turtle, now);
  const collectedAt = tsMillis(turtle?.collectedAt);
  const satchel = turtle && !away ? pendingCoins(turtle, collectedAt, now) : 0;
  const cap = turtle ? satchelCap(turtle) : 0;
  const board = useMemo(() => (turtle ? questBoard(turtle) : []), [turtle]);
  // A prize is only worth showing on the trip it was won on. Derived rather
  // than cleared by an effect, so there is no window where the wrong quest's
  // result is on screen.
  const wonThisQuest = !!spin && !!turtle?.quest
    && stampMs(turtle.quest.startedAt) === spin.questAt;

  /**
   * THE WALKTHROUGH.
   *
   * Recorded on the way OUT of each handler, never on the way in: a milestone
   * written before the write it describes would mark a step finished that the
   * server then refused. `tutTick` exists only to make React look again — the
   * position itself lives in turtleTutorial, because a step held in state
   * would start over every time this screen remounted.
   */
  const mark = (m) => { recordMilestone(uid, m); bumpTut(t => t + 1); };
  // Computed on every render rather than memoised. It is a localStorage read
  // and a handful of comparisons, and memoising it would mean listing the
  // forced-update counter as a dependency it never actually uses — a lie about
  // what the value depends on, to save nothing.
  const step = tutorialStep(uid, turtle, { questDone: ready });
  /** Is the walkthrough pointing at this control right now? */
  const lit = (target) => (step && step.target === target ? ' tt-lit' : '');

  const doCollect = async () => {
    setBusy(true);
    try {
      const got = await collectSatchel(uid, turtle);
      if (got > 0) mark(TUT.COLLECTED);
      say(got > 0 ? `+${n(got)} coins from the satchel` : 'Nothing in the satchel yet');
    } catch (e) { say(e?.message || 'Could not collect'); }
    setBusy(false);
  };

  const doStart = async (tier) => {
    setConfirmTier(null);
    setBusy(true);
    try {
      await startQuest(uid, turtle, tier);
      mark(TUT.SENT);
      say(`${turtle.name} sets off on the ${tier.name}`);
    } catch (e) { say(e?.message || 'Could not send him'); }
    setBusy(false);
  };

  const doClaim = async () => {
    setBusy(true);
    try {
      const r = await claimQuest(uid, turtle, Math.random, undefined, userDoc?.equipped);
      // A capture pays nothing yet and shows no reward card — the haul is
      // still out there, and the screen switches to the rescue instead. It is
      // also not the end of the quest, so the walkthrough does not advance.
      if (!r.captured) { mark(TUT.CLAIMED); setReward(r); }
    } catch (e) { say(e?.message || 'Could not bring him home'); }
    setBusy(false);
  };

  /** Spend the one attempt, then play. The write comes FIRST so that closing
   *  the app mid-game counts as the loss it is. */
  const beginEscape = async () => {
    setBusy(true);
    try { await markAttempt(uid, turtle); setPlayingEscape(true); }
    catch (e) { say(e?.message || 'Could not reach him'); }
    setBusy(false);
  };

  const finishEscape = async (misses) => {
    try { setReward({ ...(await resolveEscape(uid, turtle, misses)), escape: true }); }
    catch (e) { say(e?.message || 'Could not settle that'); }
    setPlayingEscape(false);
  };

  /**
   * SPIN, and the order the three things happen in.
   *
   * The prize is chosen first, the WRITE goes second, and the animation is
   * only started once the server has accepted it. Spinning the wheel first
   * and writing afterwards would show a player twelve hours and then take it
   * away if the write failed, which is the worst possible way to lose a daily
   * reward.
   */
  const doSpin = async () => {
    if (busy || spinning) return;
    const prize = spinWheel();
    setBusy(true);
    try {
      // WHAT CAME OFF, not what was won — and they are not always the same
      // number. A six-hour prize on a trip with two hours left takes the two
      // hours and finishes it, which is correct and was never said out loud:
      // the panel announced "6 hours off his trip" and the trip went to zero,
      // so a player checking the clock saw a number that did not match. It was
      // reported as the wheel doing nothing at all.
      const was = turtle.quest?.ms || 0;
      const left = await spinRush(uid, turtle, prize.hours);
      // Tagged with the trip it was won on. The panel hides itself once the
      // spin is spent, so the result has to outlive that — but only for THIS
      // quest: without the tag, a turtle sent straight back out would show the
      // last quest's prize again over a wheel that cannot be spun.
      setSpin({ ...prize, took: Math.max(0, was - left), questAt: stampMs(turtle.quest?.startedAt) });
      setSpinning(true);
    } catch (e) { say(e?.message || 'Could not spin'); }
    setBusy(false);
  };

  const doArtifact = async (a) => {
    setBusy(true);
    try {
      await spendArtifact(uid, turtle, a.id);
      say(`${a.icon} ${a.name} — ${a.blurb}`);
    } catch (e) { say(e?.message || 'Could not use that'); }
    setBusy(false);
  };

  const doPrestige = async () => {
    setConfirmPrestige(false);
    setBusy(true);
    try {
      const lvl = await prestigeTurtle(uid, turtle);
      say(`${turtle.name} sets out again — Prestige ${lvl}`);
    } catch (e) { say(e?.message || 'Could not do that'); }
    setBusy(false);
  };

  const doUpgrade = async (track, useToken = false) => {
    setBusy(true);
    try {
      const rank = await upgradeTrack(uid, turtle, track.id, useToken);
      mark(TUT.UPGRADED);
      say(useToken
        ? `${track.name} is now rank ${rank} — free`
        : `${track.name} is now rank ${rank}`);
    } catch (e) { say(e?.message || 'Could not upgrade'); }
    setBusy(false);
  };

  if (turtle === undefined) {
    return (
      <Screen onBack={() => navigate('/home')}>
        <div className="tt-empty"><LoadingDots label="Waking him up" /></div>
      </Screen>
    );
  }

  if (guest) {
    return (
      <Screen onBack={() => navigate('/home')}>
        <div className="tt-empty">Turtles belong to accounts — create one and hatch your own.</div>
      </Screen>
    );
  }

  if (tour || autoTour) {
    return <TurtleTutorial onClose={() => { setTour(false); setAutoTourDone(true); }} />;
  }

  if (!turtle) {
    return (
      <Hatchery uid={uid} onDone={() => setTab('quests')} onBack={() => navigate('/home')}
        onTour={() => setTour(true)} />
    );
  }

  // CAPTURED. This takes over the whole screen — there is nothing else to do
  // and no other tab worth offering while he is in a net.
  if (isCaptured(turtle)) {
    return (
      <Screen onBack={() => navigate('/home')} coins={coins}>
        {playingEscape ? (
          <EscapeGame turtle={turtle} onFinish={finishEscape}
            equipped={userDoc?.equipped}
            onGiveUp={() => { setPlayingEscape(false); finishEscape(null); }} />
        ) : escapeSpent(turtle) ? (
          // The attempt was spent and the app was closed mid-rescue. That is
          // the loss they walked away from, and it is honoured rather than
          // handed back — otherwise quitting is a free re-roll.
          <div className="tt-escape">
            <Turtle color={turtle.color} pattern={turtle.pattern} mood="sad" size={150} />
            <div className="tt-modal-title bad">The rescue was already spent</div>
            <div className="tt-modal-sub">
              You get one attempt at freeing him, and it has been used. He comes home
              empty-handed.
            </div>
            <button className="tt-btn tt-primary" disabled={busy}
              onClick={() => finishEscape(null)}>Bring him home</button>
          </div>
        ) : (
          <div className="tt-escape">
            <Turtle color={turtle.color} pattern={turtle.pattern} mood="sad" size={160}
              gear={gearTier(turtle).id} />
            <div className="tt-modal-title bad">{turtle.name} has been taken!</div>
            <div className="tt-modal-sub">
              Trappers caught him on the {tierById(turtle.quest.tier)?.name}. Everything he
              was carrying is theirs unless you get him out.
            </div>
            <div className="tt-warn">
              <b>One attempt.</b> Three locks, three lives — and leaving before it is
              finished counts as failing. Free him and his whole haul pays{' '}
              <b>{ESCAPE_MULT[turtle.quest.tier]}×</b>, up to{' '}
              <b>{n(escapeReward(tierById(turtle.quest.tier), turtle, 0))} coins</b>.
            </div>
            <button className="tt-btn tt-primary" disabled={busy} onClick={beginEscape}>
              Go and get him
            </button>
            <button className="tt-btn tt-give-up" disabled={busy}
              onClick={() => finishEscape(null)}>
              Leave him — he comes home with nothing
            </button>
          </div>
        )}
        {admin && <AdminPanel uid={uid} turtle={turtle} say={say} />}
        {reward && <RewardModal reward={reward} turtle={turtle} onClose={() => setReward(null)} />}
        {news && <BattleNews news={news} turtle={turtle} onClose={() => setNews(null)} />}
        {toast && <div className="tt-toast">{toast}</div>}
      </Screen>
    );
  }

  const mood = away ? 'walking' : 'idle';

  return (
    <Screen onBack={() => navigate('/home')} coins={coins}>
      <HalfSwitch half={half} onPick={setHalf} />

      {/*
        The coach is shown on BOTH halves and always walks back. Every step it
        knows about is a turtle step, so hiding it over here would strand
        anybody who wandered off mid-walkthrough with no way back to the thing
        they were being taught.
      */}
      {step && (
        <Coach step={step} onSkip={() => { skipTutorial(uid); bumpTut(t => t + 1); }}
          onGo={() => { setHalf('turtle'); setTab(step.tab); }}
          activeTab={half === 'turtle' ? tab : null} />
      )}

      {half === 'tiger' ? (
        <HuntTab uid={uid} turtle={turtle} coins={coins} userDoc={userDoc} say={say} />
      ) : (
      <>
      {/* ── The turtle, and what he is doing ────────────────────────────── */}
      <div className="tt-stage">
        <Turtle color={turtle.color} pattern={turtle.pattern} mood={mood} size={190}
          gear={gearTier(turtle).id} equipped={userDoc.equipped} />
        <div className="tt-name">{turtle.name}</div>
        <div className="tt-tier">{gearTier(turtle).name} · {gearTier(turtle).total}/40</div>
        <div className="tt-sub">
          {away
            ? (ready ? 'Home, and waiting for you' : `Away · ${tierById(turtle.quest.tier)?.name}`)
            : `${n(ratePerHour(turtle))} coins an hour`}
        </div>
      </div>

      {/* ── The quest, if he is on one ──────────────────────────────────── */}
      {away && (
        <div className={`tt-panel tt-quest-live ${ready ? 'tt-ready' : ''}`}>
          <div className="tt-quest-top">
            <span className="tt-quest-icon">{tierById(turtle.quest.tier)?.icon}</span>
            <div>
              <div className="tt-quest-name">{tierById(turtle.quest.tier)?.name}</div>
              <div className="tt-quest-when">
                {ready ? 'He is back at the door' : `Back in ${human(questRemaining(turtle, now))}`}
              </div>
            </div>
          </div>
          <ProgressBar
            value={1 - (questRemaining(turtle, now) / (turtle.quest.ms || 1))}
            tone={ready ? 'ready' : 'away'}
          />
          {ready && (
            <button className={`tt-btn tt-primary${lit('claim')}`} disabled={busy} onClick={doClaim}>
              Welcome him home
            </button>
          )}
        </div>
      )}

      {/* ── The satchel ─────────────────────────────────────────────────── */}
      {!away && (
        <div className="tt-panel">
          <div className="tt-row">
            <span className="tt-label">🎒 Satchel</span>
            <span className="tt-value">{n(satchel)} <em>/ {n(cap)}</em></span>
          </div>
          <ProgressBar value={cap ? satchel / cap : 0} tone={satchel >= cap ? 'full' : 'idle'} />
          <div className="tt-note">
            {satchel >= cap
              ? 'Full — he has stopped collecting until you empty it.'
              : `Full in ${human(msUntilFull(turtle, collectedAt, now))}`}
          </div>
          <button className={`tt-btn tt-primary${lit('collect')}`}
            disabled={busy || satchel <= 0} onClick={doCollect}>
            {satchel > 0 ? `Collect ${n(satchel)} coins` : 'Nothing to collect yet'}
          </button>
        </div>
      )}

      {/*
        ── The daily wheel ───────────────────────────────────────────────
        On screen only when it can be spun. See spinPanelVisible.

        THE TWO EXTRA TERMS ARE NOT OPTIONAL. The spin WRITES before it
        animates, so the moment it is taken the panel's own test says hide —
        which would snatch the wheel away mid-turn and never show the player
        what they won. It stays while the wheel is turning, and stays while the
        prize for the current trip is on show.
      */}
      {(spinPanelVisible(turtle, now) || spinning || wonThisQuest) && (
        <DailyWheel
          turtle={turtle} now={now} busy={busy} spin={spin} spinning={spinning}
          onSpin={doSpin} onSettled={() => setSpinning(false)}
        />
      )}

      <div className="tt-tabs">
        {TABS.map(([k, label]) => (
          <button key={k} className={`tt-tab ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'quests' && (
        away ? (
          <div className="tt-empty">He is out. The board fills up again when he gets back.</div>
        ) : (
          <div className={`tt-board${lit('board')}`}>
            {board.map(tier => (
              <button key={tier.id}
                className={`tt-quest-card${tier.grand ? ' tt-grand' : ''}`} disabled={busy}
                onClick={() => setConfirmTier(tier)}>
                <span className="tt-quest-icon">{tier.icon}</span>
                <div className="tt-quest-body">
                  <div className="tt-quest-name">
                    {tier.name}
                    {/* A three-day road with a coin flip attached has to LOOK
                        different from a morning on the reef. The numbers below
                        say so too, but a row of near-identical cards is read as
                        a row of near-identical cards. */}
                    {tier.grand && <span className="tt-grand-tag">GRAND</span>}
                  </div>
                  <div className="tt-quest-desc">{tier.desc}</div>
                  <div className="tt-quest-stats">
                    <span>⏱ {human(questDuration(tier, turtle))}</span>
                    <span>🪙 {n(questHaul(tier, turtle))}</span>
                    <span className="tt-risk">⚠ {Math.round(mishapChance(tier, turtle, userDoc?.equipped) * 100)}%</span>
                  </div>
                </div>
              </button>
            ))}
            <div className="tt-note tt-board-note">
              The board deals a new hand every time he comes home. Risk is the chance
              of a mishap on the road — he still comes back, just lighter.
              {board.some(tier => tier.grand) && (
                <> <b>The GRAND roads are days long and genuinely dangerous:</b> no
                  Shell and no armour drops their risk, the locks are tighter if he is
                  taken, the daily wheel will not shorten them and nobody is out there
                  to rob him. Get him out and it is the biggest haul in the game;
                  do not, and it is three days for nothing.</>
              )}
            </div>
          </div>
        )
      )}

      {tab === 'upgrades' && (
        <div className={`tt-upgrades${lit('upgrades')}`}>
          <Milestones turtle={turtle} />
          {TRACKS.map(track => {
            const rank = ranks(turtle)[track.id];
            const cost = upgradeCost(rank);
            const maxed = cost === null;
            // The work gate, and whether it is what is holding this rank up.
            // A locked button with no explanation is the fastest way to make
            // somebody think the game is broken.
            const locked = !maxed && rank + 1 > rankAllowed(turtle);
            const why = upgradeBlockedReason(turtle, track.id, coins);
            const free = tokensAvailable(turtle) > 0 && !locked;
            return (
              <div key={track.id} className="tt-panel tt-upgrade">
                <div className="tt-row">
                  <span className="tt-label">{track.icon} {track.name}</span>
                  <span className="tt-rank">Rank {rank}<em> / {MAX_RANK}</em></span>
                </div>
                <ProgressBar value={rank / MAX_RANK} tone="rank" />
                <div className="tt-note">{track.desc}</div>
                <button className="tt-btn" disabled={busy || maxed || !!why}
                  onClick={() => doUpgrade(track)}>
                  {maxed ? 'Fully upgraded'
                    : locked ? `🔒 ${why}`
                    : why ? `Needs 🪙 ${n(cost)}`
                    : `Upgrade — 🪙 ${n(cost)}`}
                </button>
                {locked && (
                  <div className="tt-note">
                    Ranks are earned as well as bought — send him out and bring him home.
                  </div>
                )}
                {!maxed && free && (
                  <button className="tt-btn tt-free" disabled={busy}
                    onClick={() => doUpgrade(track, true)}>
                    ⭐ Use a free rank
                  </button>
                )}
              </div>
            );
          })}
          <Prestige turtle={turtle} busy={busy} onAsk={() => setConfirmPrestige(true)} />
        </div>
      )}

      {tab === 'finds' && (
        <Artifacts turtle={turtle} now={now} busy={busy} onUse={doArtifact} />
      )}

      {tab === 'look' && (
        <Looks turtle={turtle} uid={uid} userDoc={userDoc} say={say}
          onSaved={() => say('Looking good')} />
      )}

      <button className="tt-btn tt-tour-btn" onClick={() => setTour(true)}>
        📖 Play the walkthrough again
      </button>
      </>
      )}

      {confirmPrestige && (
        <ConfirmModal
          title={`Send ${turtle.name} round again?`}
          message={`Every track goes back to rank 1 — all ten million coins of upgrades, gone. `
            + `He keeps everything he has ever brought home, every milestone, and every look `
            + `he has found, and from now on he earns ${nextPrestige(turtle)?.mult}× instead of `
            + `${prestigeMult(turtle)}× on the trickle and on every haul, forever. `
            + `This cannot be undone.`}
          actions={[
            { label: `Prestige ${prestigeLevel(turtle) + 1}`, className: 'golf-btn', onClick: doPrestige },
            { label: 'Not yet', className: 'golf-modal-btn', onClick: () => setConfirmPrestige(false) },
          ]}
        />
      )}

      {confirmTier && (
        <ConfirmModal
          title={`Send him on the ${confirmTier.name}?`}
          message={`${human(questDuration(confirmTier, turtle))} away. He should bring back about `
            + `${n(questHaul(confirmTier, turtle))} coins, with a `
            + `${Math.round(mishapChance(confirmTier, turtle, userDoc?.equipped) * 100)}% chance of a mishap on the road. `
            + `He earns nothing at home while he is out, so the satchel stops until he returns.`}
          actions={[
            { label: 'Send him', className: 'golf-btn', onClick: () => doStart(confirmTier) },
            { label: 'Not yet', className: 'golf-modal-btn', onClick: () => setConfirmTier(null) },
          ]}
        />
      )}

      {admin && <AdminPanel uid={uid} turtle={turtle} say={say} />}
      {reward && <RewardModal reward={reward} turtle={turtle} onClose={() => setReward(null)} />}
      {news && <BattleNews news={news} turtle={turtle} onClose={() => setNews(null)} />}
      {toast && <div className="tt-toast">{toast}</div>}
    </Screen>
  );
}

/** The frame every state shares. */
function Screen({ children, onBack, coins }) {
  return (
    <div className="dg-screen tt-screen">
      <div className="dg-header">
        <button className="dg-back-btn" onClick={onBack}>&#8592;</button>
        <h2>Turtle Traveler Tycoon</h2>
        <RulesButton title="Turtle Traveler Tycoon"><TurtleRules /></RulesButton>
      </div>
      {typeof coins === 'number' && <div className="tt-coins">🪙 {n(coins)}</div>}
      <div className="dg-scroll tt-scroll">{children}</div>
    </div>
  );
}

function ProgressBar({ value, tone = 'idle' }) {
  const pct = Math.max(0, Math.min(1, value || 0)) * 100;
  return (
    <div className={`tt-bar tt-bar-${tone}`}>
      <div className="tt-bar-fill" style={{ width: `${pct}%` }} />
    </div>
  );
}

/**
 * The hatchery, which is also the tutorial.
 *
 * Deliberately the same screen rather than a walkthrough layered over an empty
 * game: the first thing anybody wants to do is make the turtle theirs, and
 * explaining the rules of a game you have not got a piece in yet is the worst
 * possible moment to explain them. The three lines under the button are the
 * whole game, and they are all anyone needs before their first quest.
 */
function Hatchery({ uid, onDone, onBack, onTour }) {
  const [name, setName] = useState('');
  const [color, setColor] = useState(SHELL_COLORS[0].id);
  const [pattern, setPattern] = useState(PATTERNS[0].id);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  const hatch = async () => {
    const bad = validateTurtleName(name);
    if (bad) { setErr(bad); return; }
    setBusy(true);
    try { await createTurtle(uid, { name, color, pattern }); onDone(); }
    catch (e) { setErr(e?.message || 'Could not hatch him'); setBusy(false); }
  };

  return (
    <Screen onBack={onBack}>
      <div className="tt-stage">
        <Turtle color={color} pattern={pattern} mood="idle" size={200} />
      </div>
      <div className="tt-panel">
        <div className="tt-hatch-title">Your turtle is hatching</div>
        <input
          className="tt-input" value={name} maxLength={MAX_NAME_LEN}
          placeholder="Name him" onChange={e => { setName(e.target.value); setErr(null); }}
        />
        <Swatches color={color} pattern={pattern} setColor={setColor} setPattern={setPattern} />
        {err && <div className="tt-err">{err}</div>}
        <button className="tt-btn tt-primary" disabled={busy} onClick={hatch}>
          {busy ? 'Hatching…' : 'Hatch him'}
        </button>
      </div>
      <div className="tt-panel tt-teach">
        <div className="tt-teach-title">How this works</div>
        <button className="tt-btn tt-primary" onClick={onTour}>
          📖 Play the walkthrough — five minutes, nothing at stake
        </button>
        <div className="tt-teach-row"><span>🎒</span><p>
          He finds coins on his own, every hour, whether the app is open or not. Come
          back and empty his satchel — but it only holds so much, so a full one is
          coins he has stopped earning.
        </p></div>
        <div className="tt-teach-row"><span>🗺️</span><p>
          Send him on a quest and he is gone for real hours — two, six, twelve or a
          whole day. Longer trips pay far more and go wrong more often.
        </p></div>
        <div className="tt-teach-row"><span>⭐</span><p>
          Spend coins upgrading him. A new turtle is worth a couple of thousand a day;
          a fully upgraded one is worth about a hundred thousand.
        </p></div>
      </div>
    </Screen>
  );
}

/**
 * Colours and patterns, free ones and found ones.
 *
 * `found` is the list of rare ids this turtle has turned up in a chest; the
 * hatchery passes none, because a turtle that does not exist yet cannot have
 * found anything. Locked ones are SHOWN rather than hidden — a wardrobe with
 * gaps in it is a reason to send him out again, and a wardrobe you cannot see
 * is not a wardrobe.
 */
function Swatches({ color, pattern, setColor, setPattern, found = [] }) {
  const colors = [...SHELL_COLORS, ...RARE_COSMETICS.filter(c => c.kind === 'color')];
  const patterns = [...PATTERNS, ...RARE_COSMETICS.filter(c => c.kind === 'pattern')];
  const locked = (id) => RARE_COSMETICS.some(c => c.id === id) && !found.includes(id);
  return (
    <>
      <div className="tt-swatches">
        {colors.map(c => (
          <button key={c.id} disabled={locked(c.id)}
            className={`tt-swatch ${color === c.id ? 'on' : ''} ${locked(c.id) ? 'locked' : ''}`}
            style={{ background: c.shell }} onClick={() => setColor(c.id)}
            aria-label={locked(c.id) ? `${c.name} — not found yet` : c.name}
            title={locked(c.id) ? `${c.name} — found in a chest` : c.name} />
        ))}
      </div>
      <div className="tt-patterns">
        {patterns.map(p => (
          <button key={p.id} disabled={locked(p.id)}
            className={`tt-pattern ${pattern === p.id ? 'on' : ''} ${locked(p.id) ? 'locked' : ''}`}
            onClick={() => setPattern(p.id)}>
            {locked(p.id) ? `🔒 ${p.name}` : p.name}
          </button>
        ))}
      </div>
    </>
  );
}

/** Renaming and repainting an existing turtle. */
function Looks({ turtle, uid, userDoc, say, onSaved }) {
  const [name, setName] = useState(turtle.name);
  const [color, setColor] = useState(turtle.color);
  const [pattern, setPattern] = useState(turtle.pattern);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const dirty = name !== turtle.name || color !== turtle.color || pattern !== turtle.pattern;

  /** Bought kit is on the USER document, not the turtle's, because that is
   *  where the inventory it must be owned from lives. */
  const equip = async (slot, itemId) => {
    setBusy(true);
    try { await equipItem(uid, slot, itemId); }
    catch (e) { say(e?.message || 'Could not equip that'); }
    setBusy(false);
  };

  const save = async () => {
    setBusy(true);
    try { await customizeTurtle(uid, turtle, { name, color, pattern }); onSaved(); setErr(null); }
    catch (e) { setErr(e?.message || 'Could not save'); }
    setBusy(false);
  };

  return (
    <div className="tt-panel">
      <input className="tt-input" value={name} maxLength={MAX_NAME_LEN}
        onChange={e => { setName(e.target.value); setErr(null); }} />
      <Swatches color={color} pattern={pattern} setColor={setColor} setPattern={setPattern}
        found={foundCosmetics(turtle)} />
      {err && <div className="tt-err">{err}</div>}
      <button className="tt-btn" disabled={busy || !dirty} onClick={save}>
        {dirty ? 'Save' : 'Saved'}
      </button>
      <div className="tt-note">
        {foundCosmetics(turtle).length} of {RARE_COSMETICS.length} rare looks found.
        Locked ones turn up in chests out on the road — coins cannot buy them.
      </div>

      {/* The other half of looking like something: kit that is BOUGHT rather
          than found. Deliberately below the found looks and clearly separated,
          because the two are different economies and telling them apart is
          most of what makes the found ones worth finding. */}
      <div className="tt-teach-title gc-heading">Kit</div>
      <GearCloset
        animal="turtle"
        inventory={userDoc?.inventory || []}
        equipped={userDoc?.equipped || {}}
        onEquip={equip}
        busy={busy}
        preview={(
          <Turtle color={color} pattern={pattern} mood="idle" size={150}
            gear={gearTier(turtle).id} equipped={userDoc?.equipped} />
        )}
      />
    </div>
  );
}

/**
 * WHAT HE HAS FOUND, and what it does.
 *
 * Every artifact is SHOWN whether it has been found or not, greyed until it
 * turns up. A list that only fills in is a list nobody knows the length of —
 * and half the pull of a chest is knowing what is still out there.
 *
 * RARE LOOKS ARE LISTED HERE TOO, and that is a fix rather than a flourish.
 * A chest holds one of two things, and only one of them used to leave a trace
 * anywhere a player would go looking: an artifact landed on this tab under the
 * word FINDS, while a shell colour landed as one more tappable swatch in a grid
 * of swatches, unnamed. A player who opened a chest, was told they had found
 * "Ember", and came to the only screen in the game that counts found things saw
 * 0 / 5 — and reported, reasonably, that the chest had been empty.
 *
 * So both halves of a chest are counted on the tab called Finds. Wearing one is
 * still the Look tab's job; knowing you HAVE one is this tab's.
 */
function Artifacts({ turtle, now, busy, onUse }) {
  const found = foundArtifacts(turtle);
  const looks = foundCosmetics(turtle);
  return (
    <div className="tt-arti">
      <div className="tt-panel">
        <div className="tt-row">
          <span className="tt-label">🧰 Finds</span>
          <span className="tt-value">{found.length} <em>/ {ARTIFACTS.length}</em></span>
        </div>
        <div className="tt-note">
          Chests on the road hold these. Coins cannot buy them, and they are never
          used up — each just needs a rest afterwards.
        </div>
      </div>

      {/* The other half of a chest. Named, not just coloured — a swatch that
          quietly became tappable is not a receipt for anything. */}
      <div className="tt-panel">
        <div className="tt-row">
          <span className="tt-label">🎨 Rare looks</span>
          <span className="tt-value">{looks.length} <em>/ {RARE_COSMETICS.length}</em></span>
        </div>
        <div className="tt-note">
          Chests hold these too — shells and patterns coins cannot buy. Put a found
          one on him in the {tabLabel('look')} tab.
        </div>
        <div className="tt-finds-looks">
          {RARE_COSMETICS.map(c => {
            const have = looks.includes(c.id);
            return (
              <span key={c.id} className={`tt-find-look${have ? '' : ' locked'}`}>
                {c.shell && <i className="tt-find-dot" style={{ background: c.shell }} />}
                {have ? c.name : `🔒 ${c.name}`}
              </span>
            );
          })}
        </div>
      </div>

      {ARTIFACTS.map(a => {
        const have = hasArtifact(turtle, a.id);
        const why = artifactBlockedReason(turtle, a.id, now);
        const resting = msUntilReady(turtle, a.id, now);
        const armed = !!turtle?.charms?.[a.id];
        return (
          <div key={a.id} className={`tt-panel tt-arti-card ${have ? '' : 'locked'}`}>
            <div className="tt-row">
              <span className="tt-label">{have ? a.icon : '🔒'} {a.name}</span>
              {armed && <span className="tt-arti-armed">Hung on his next quest</span>}
            </div>
            <div className="tt-note">{have ? a.blurb : 'Not found yet — keep opening chests.'}</div>
            {have && <div className="tt-note tt-arti-note">{a.note}</div>}
            {have && (
              <button className={`tt-btn ${why ? '' : 'tt-primary'}`}
                disabled={busy || !!why || armed}
                onClick={() => onUse(a)}>
                {armed ? 'Ready to go'
                  : resting > 0 ? `Resting — ${human(resting)}`
                  : why || 'Use it'}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * THE ADMIN TEST PANEL — every state in the game, one tap away.
 *
 * This game is built out of real hours, which is its whole appeal and also the
 * reason its most interesting screens are the least looked at: a capture needs
 * a finished quest and an unlucky roll, a milestone needs a million coins
 * brought home, a battle needs two turtles on the road at once. The parts most
 * likely to be broken are exactly the parts nobody can reach.
 *
 * Collapsed by default and last on the screen, because it is scaffolding and
 * should never be the thing an admin's eye lands on first. See
 * utils/turtleAdmin.js for what each button writes and what the access costs.
 */
function AdminPanel({ uid, turtle, say }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(null);

  const run = async (action) => {
    setBusy(action.id);
    try { await action.run(uid, turtle); say(action.label); }
    catch (e) { say(e?.message || 'Refused'); }
    setBusy(null);
  };

  return (
    <div className="tt-panel tt-admin">
      <button className="tt-admin-head" onClick={() => setOpen(o => !o)}>
        🔧 Test panel <span>{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <>
          <div className="tt-note">
            Writes turtle states directly. No coins move — payouts still go the
            ordinary way, through the ordinary limits. The Kit row is the one
            exception: bought cosmetics live in the inventory on your user
            document, so those two write there instead.
            {' '}<b>Finish a road</b> drops a completed quest of that tier, ready
            to claim — including the grand roads, which are otherwise days of
            waiting. Claiming a SECOND grand haul on the same day is refused by
            the server, and that is correct rather than broken: the cooldown is
            the only thing bounding the biggest payout in the game.
          </div>
          {[...ADMIN_GROUPS, ...new Set(GEAR_ADMIN_ACTIONS.map(a => a.group))].map(group => (
            <div key={group} className="tt-admin-group">
              <div className="tt-admin-label">{group}</div>
              <div className="tt-admin-row">
                {[...ADMIN_ACTIONS, ...QUEST_SEED_ACTIONS, ...GEAR_ADMIN_ACTIONS]
                  .filter(a => a.group === group).map(a => (
                  <button key={a.id} className="tt-admin-btn" disabled={busy === a.id}
                    onClick={() => run(a)}>
                    {a.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

/**
 * THE DAILY WHEEL.
 *
 * On screen when the wheel can actually be turned, and silent otherwise — the
 * caller decides, see spinPanelVisible. It used to be there on every day
 * including the ones it could not be used, on the argument that a greyed button
 * with no explanation is the most annoying thing a daily reward can do. The
 * trouble is that the wheel is a large piece of art on a phone screen, and in
 * every blocked state it was kept for, the spin could not be spent on that
 * quest whatever the player did next. It was reported as exactly that: it takes
 * up a lot of room and cannot be used. turtleSpin.js has the case-by-case.
 *
 * The result stays up after the wheel stops rather than flashing past, because
 * the thing it changed is a timer three panels away that the player was not
 * looking at.
 */
function DailyWheel({ turtle, now, busy, spin, spinning, onSpin, onSettled }) {
  const blocked = spinBlockedReason(turtle, now);
  const waiting = msUntilSpin(turtle, now);
  return (
    <div className="tt-panel tt-spin">
      <div className="tt-row">
        <span className="tt-label">🎡 Daily spin</span>
        {waiting > 0 && !spinning && (
          <span className="tt-value tt-spin-when">{human(waiting)}</span>
        )}
      </div>
      <SpinWheel result={spin} spinning={spinning} onSettled={onSettled} />
      {spin && !spinning ? (
        <div className="tt-spin-won">
          {/* THE PRIZE, AND THEN WHAT IT WAS WORTH HERE. A wheel that announces
              six hours and takes two is not wrong — two is all there was — but
              a player who reads the first number and then looks at the clock
              has been told something that did not happen.

              A MINUTE OF SLACK, because the two numbers are measured a moment
              apart: the prize is chosen, then the write computes what is left
              from the clock as it is by then. Without it, a two-hour prize on a
              trip with two hours to run reports itself as clamped over three
              seconds of drift — a caveat about nothing, on the common case. */}
          <b>{spin.hours} hour{spin.hours === 1 ? '' : 's'}</b>
          {typeof spin.took === 'number' && spin.took < spin.hours * 3600000 - 60000
            ? <> — more than the trip had left. The last <b>{human(spin.took)}</b> came
              off and he is home.</>
            : <> off his trip.</>}
        </div>
      ) : (
        <div className="tt-note">
          {spinning
            ? 'Spinning…'
            : blocked || `Up to ${Math.max(...SPIN_PRIZES.map(p => p.hours))} hours off his trip.`}
        </div>
      )}
      <button className={`tt-btn tt-spin-btn ${blocked || spinning ? '' : 'tt-primary'}`}
        disabled={busy || spinning || !!blocked} onClick={onSpin}>
        {spinning ? 'Spinning…' : waiting > 0 ? 'Spun today' : 'Spin'}
      </button>
    </div>
  );
}

/**
 * PRESTIGE — the only thing left once there is nothing left.
 *
 * Shown from the start rather than appearing at the end, and greyed until he
 * is ready. A reward nobody knows exists is not a reward: the whole reason
 * this was built is that a maxed turtle had nowhere to go, and a player who
 * cannot see where the road ends has the same problem one rank earlier.
 */
function Prestige({ turtle, busy, onAsk }) {
  const level = prestigeLevel(turtle);
  const next = nextPrestige(turtle);
  const ready = canPrestige(turtle);
  return (
    <div className="tt-panel tt-prestige">
      <div className="tt-row">
        <span className="tt-label">♾️ Prestige</span>
        <span className="tt-rank">{level}<em> / {MAX_PRESTIGE}</em></span>
      </div>
      <div className="tt-note">
        {level > 0
          ? <>He earns <b>{prestigeMult(turtle)}×</b> on everything, forever.</>
          : <>Max every track, then send him round again for a permanent bonus he keeps.</>}
      </div>
      {next ? (
        <>
          <div className="tt-note">
            Next: all four tracks back to rank 1, and <b>{next.mult}×</b> from then on.
          </div>
          {/* THE REAL REASON, not a guess at it. This button used to say
              "Needs every track at rank 10" whatever was actually wrong —
              including to players whose every track WAS at rank 10, which is
              what made the hidden requirement impossible to discover. */}
          <button className="tt-btn tt-prestige-btn" disabled={busy || !ready} onClick={onAsk}>
            {ready ? `Prestige ${next.level}` : prestigeBlockedReason(turtle)}
          </button>
        </>
      ) : (
        <div className="tt-note">The whole ladder climbed. There is nothing above this.</div>
      )}
    </div>
  );
}

/**
 * WHAT HE HAS BROUGHT HOME, and what it has earned.
 *
 * The game's missing middle. Between hatching a turtle and maxing one there
 * was nothing to aim at but a number going up, so this is the ladder: five
 * landmarks across the whole arc, each paying one free rank.
 *
 * Sparse on purpose. Upgrades are the only real coin SINK in the game, and a
 * free rank every hundred thousand would have handed back most of the tree —
 * a reward that quietly removes the sink is an inflation setting wearing a
 * rosette. Five, widening as earning widens, keeps both.
 */
function Milestones({ turtle }) {
  const lifetime = lifetimeOf(turtle);
  const passed = milestonesPassed(lifetime);
  const next = nextMilestone(turtle);
  const free = tokensAvailable(turtle);
  // A maxed turtle holding a free rank has nowhere to put it until he
  // prestiges — which is exactly the state a player ready to prestige is in,
  // so "spend one on any track below" would be wrong at the precise moment
  // most people read it. It is not lost; the ranks reset and it becomes
  // spendable again.
  const nowhere = TRACKS.every(tr => ranks(turtle)[tr.id] >= MAX_RANK);
  return (
    <div className="tt-panel tt-miles">
      <div className="tt-row">
        <span className="tt-label">🏅 Brought home</span>
        <span className="tt-value">{n(lifetime)}</span>
      </div>
      {next ? (
        <>
          <ProgressBar value={next.progress} tone="rank" />
          <div className="tt-note">
            {n(next.remaining)} more to <b>{next.name}</b> — a free rank on any track.
          </div>
        </>
      ) : (
        <div className="tt-note">Every milestone earned. He has seen the whole road.</div>
      )}
      <div className="tt-miles-row">
        {MILESTONES.map((m, i) => (
          <span key={m.at} className={`tt-mile ${i < passed ? 'got' : ''}`} title={m.name}>
            {i < passed ? '🏅' : '·'}
          </span>
        ))}
      </div>
      {free > 0 && (
        <div className="tt-free-note">
          <b>{free} free {free === 1 ? 'rank' : 'ranks'}</b> waiting.{' '}
          {nowhere
            ? 'Nowhere to spend it while he is maxed — it keeps until he goes round again.'
            : 'Spend one on any track below.'}
        </div>
      )}
    </div>
  );
}

/**
 * THE COACH — one instruction at a time, pinned to the top of the screen.
 *
 * A bar rather than a modal, and that is the whole design. Everything in this
 * game is on a real clock: a player who taps the wrong thing first waits two
 * hours to find out, which is exactly when a tutorial earns its place. But a
 * modal that has to be dismissed before you can touch anything teaches the
 * dismissing, not the game. A bar leaves every control live, so the step is
 * read and then DONE rather than read and then remembered.
 *
 * It offers to switch tabs rather than telling you which tab to press, and
 * only when you are not already on the right one — "go to Upgrades" while
 * Upgrades is open is noise, and noise is what makes people close a tutorial.
 */
/**
 * THE TWO HALVES, SIDE BY SIDE AT THE TOP.
 *
 * This is navigation, not a tab strip, and it is deliberately not styled like
 * the row below it. The tabs inside the turtle half switch between panels of
 * one game; this switches between two games that happen to share a document,
 * and the tycoon's whole premise is that they are equals — one converts time
 * into coins and the other converts attention.
 *
 * IT IS SHOWN BEFORE THE TIGER IS AWAKE, which is worth being explicit about
 * because the hunt is otherwise carefully kept out of a new player's way. What
 * sits behind it until the first quest comes home is one line saying something
 * is watching the camp — no upgrades, no numbers, nothing to learn. That is
 * foreshadowing rather than a second system landing on somebody who is still
 * working out the satchel, and losing it would make the tiger arrive from
 * nowhere.
 *
 * LABELLED BY ANIMAL RATHER THAN BY NAME, which is the opposite of what is
 * tempting. "Shelly" and "Rajah" read beautifully to the person who chose them
 * and tell nobody which half of the game a button leads to — least of all the
 * player who named a tiger "Shelby" two months ago. Both names are already the
 * first thing inside their own half; this is a signpost, and a signpost says
 * where the road goes.
 */
function HalfSwitch({ half, onPick }) {
  const halves = [
    ['turtle', '🐢', 'Turtle'],
    ['tiger', '🐯', 'Tiger'],
  ];
  return (
    <div className="tt-halves" role="tablist" aria-label="Turtle or tiger">
      {halves.map(([id, icon, label]) => (
        <button key={id} role="tab" aria-selected={half === id}
          className={`tt-half ${half === id ? 'on' : ''}`} onClick={() => onPick(id)}>
          <span className="tt-half-icon">{icon}</span>
          <span className="tt-half-name">{label}</span>
        </button>
      ))}
    </div>
  );
}

function Coach({ step, onGo, onSkip, activeTab }) {
  const elsewhere = step.tab !== activeTab;
  return (
    <div className="tt-coach">
      <div className="tt-coach-head">
        <span className="tt-coach-n">Step {step.n} of {TUT_TOTAL}</span>
        <button className="tt-coach-skip" onClick={onSkip}
          aria-label="Skip the walkthrough">Skip</button>
      </div>
      <div className="tt-coach-title">{step.title}</div>
      <p className="tt-coach-body">{step.body}</p>
      {elsewhere && (
        <button className="tt-coach-go" onClick={onGo}>
          Take me there
        </button>
      )}
    </div>
  );
}

/** What he brought home. */
function RewardModal({ reward, turtle, onClose }) {
  const battle = reward.battle;
  const lostFight = !!battle && !battle.attackerWon;
  const good = reward.escape ? reward.freed : !lostFight;
  const total = reward.coins + (battle?.attackerWon ? battle.amount : 0);
  const closeRef = useRef(null);
  useEffect(() => { closeRef.current?.focus(); }, []);
  return (
    <div className="tt-modal-wrap" onClick={onClose}>
      <div className="tt-modal" onClick={e => e.stopPropagation()}>
        <Turtle color={turtle.color} pattern={turtle.pattern}
          mood={good ? 'happy' : 'sad'} size={150} gear={gearTier(turtle).id} />
        <div className={`tt-modal-title ${good ? 'good' : 'bad'}`}>
          {reward.escape
            ? (reward.freed ? 'Rescued!' : 'They kept him')
            : lostFight ? 'Robbed on the road!'
            : `${reward.tier.name} complete!`}
        </div>
        <div className="tt-modal-coins">+{n(total)} 🪙</div>
        {battle && (
          <div className={`tt-battle ${battle.attackerWon ? 'won' : 'lost'}`}>
            <div className="tt-battle-line">
              <b>{turtle.name}</b>
              <span className="tt-vs">vs</span>
              <b>{battle.defenderTurtle}</b>
            </div>
            <div className="tt-modal-sub">
              {battle.attackerWon
                ? <>He saw them off and took <b>{n(battle.amount)} coins</b> from their satchel.</>
                : <>They were stronger. The whole {reward.tier.name} haul —{' '}
                    <b>{n(battle.amount)} coins</b> — went with them.</>}
            </div>
            <div className="tt-battle-odds">
              {Math.round(battle.chance * 100)}% in your favour · Shell and Speed decide a fight
            </div>
          </div>
        )}
        {reward.chest && (
          <div className="tt-chest">
            <div className="tt-chest-top">🧰 A chest on the road</div>
            <div className="tt-chest-name">{reward.chest.name}</div>
            <div className="tt-modal-sub">
              {reward.chest.slot === 'artifact'
                ? <>{reward.chest.blurb} Coins cannot buy this one — it is yours for good,
                    in the <b>{tabLabel('finds')}</b> tab.</>
                : <>A rare {reward.chest.kind === 'color' ? 'shell' : 'pattern'} — coins
                    cannot buy this one. It is in the <b>{tabLabel('finds')}</b> tab, and
                    you put it on him in the <b>{tabLabel('look')}</b> tab.</>}
            </div>
          </div>
        )}
        {reward.road && (
          <div className="tt-chest">
            <div className="tt-chest-top">🗺️ A road he did not know</div>
            <div className="tt-chest-name">
              {tierById(reward.road)?.icon} {tierById(reward.road)?.name}
            </div>
            <div className="tt-modal-sub">
              {tierById(reward.road)?.desc} It is on the quest board from now on —
              one more offer to choose from, every time he comes home.
            </div>
          </div>
        )}
        {reward.escape && !reward.freed && (
          <div className="tt-modal-sub">
            The whole haul is gone, but he is home and unharmed. A better Shell means
            fewer captures, and a wider gap to aim at when one happens.
          </div>
        )}
        <button ref={closeRef} className="tt-btn tt-primary" onClick={onClose}>
          {lostFight ? 'Next time' : 'Nice work'}
        </button>
      </div>
    </div>
  );
}

/**
 * FIGHTS SOMEBODY ELSE STARTED, already settled by the time this shows.
 *
 * The coins have moved before this appears — the effect above pays or docks
 * and closes each battle, and this reports what it did. That order matters:
 * a modal the player could dismiss before the write landed would be a modal
 * they could dismiss to avoid paying.
 */
function BattleNews({ news, turtle, onClose }) {
  const closeRef = useRef(null);
  useEffect(() => { closeRef.current?.focus(); }, []);
  const net = news.reduce((s, b) => s + b.delta, 0);
  return (
    <div className="tt-modal-wrap" onClick={onClose}>
      <div className="tt-modal" onClick={e => e.stopPropagation()}>
        <Turtle color={turtle.color} pattern={turtle.pattern}
          mood={net >= 0 ? 'happy' : 'sad'} size={130} gear={gearTier(turtle).id} />
        <div className={`tt-modal-title ${net >= 0 ? 'good' : 'bad'}`}>
          {news.length === 1 ? 'While you were away' : `${news.length} fights while you were away`}
        </div>
        <div className="tt-news">
          {news.map(b => (
            <div key={b.id} className={`tt-news-row ${b.delta >= 0 ? 'won' : 'lost'}`}>
              <span>
                {b.delta >= 0
                  ? <><b>{b.defenderTurtle}</b> saw off <b>{b.attackerTurtle}</b></>
                  : <><b>{b.attackerTurtle}</b> robbed <b>{b.defenderTurtle}</b></>}
              </span>
              <b className="tt-news-coins">{b.delta >= 0 ? '+' : ''}{n(b.delta)}</b>
            </div>
          ))}
        </div>
        <div className="tt-modal-sub">
          Only what a turtle is <i>carrying</i> is ever at stake — never your balance. Bring
          him home sooner and there is less on him to take.
        </div>
        <button ref={closeRef} className="tt-btn tt-primary" onClick={onClose}>Right</button>
      </div>
    </div>
  );
}
