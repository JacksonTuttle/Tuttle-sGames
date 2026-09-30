/**
 * TurtleTycoonGame — the whole of Turtle Traveler Tycoon, v1.
 *
 * Three states, and the screen is really just deciding which one you are in:
 *   no turtle   the hatchery — name him, paint him, and the guided first run
 *   at home     satchel filling, a hand of quests on the board, upgrades
 *   away        a timer, and nothing to do but wait
 *
 * All the numbers live in utils/turtle.js. This file renders them and calls
 * the writes; it decides nothing about what anything is worth, which is what
 * lets the balance be re-tuned without touching a line of layout.
 */
import { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../../../firebase';
import { isGuest } from '../../../utils/social/guest';
import { isAdmin } from '../../../utils/social/admin';
import { listenUserCoins, STARTING_COINS } from '../../../utils/economy/coins';
import { setActiveGame, clearActiveGame } from '../../../utils/social/friends';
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
  listenTurtle, collectSatchel, startQuest,
  claimQuest, upgradeTrack, questBoard, questRemaining, questDone, tierById,
  pendingCoins, satchelCap, ratePerHour, msUntilFull, questDuration, questHaul, mishapChance,
  upgradeCost, ranks, tsMillis, gearTier,
  isCaptured, escapeSpent, markAttempt, resolveEscape, escapeReward, ESCAPE_MULT,
  pendingBattles, settleBattle,
  prestigeLevel, prestigeMult, nextPrestige,
  prestigeTurtle, MAX_PRESTIGE, nextPrestigeBonus, claimPrestigeBonus,
  spinRush, rankAllowed, upgradeBlockedReason, spendArtifact,
} from '../../../utils/turtle/turtle';
import {
  spinWheel, spinPanelVisible, stampMs, SPIN_PRIZES,
} from '../../../utils/turtle/turtleSpin';
import {
  TUT, TUT_TOTAL, tutorialStep, recordMilestone, skipTutorial,
} from '../../../utils/turtle/turtleTutorial';
import { tourShown, markTourShown } from '../../../utils/tourSeen';
import {
  MILESTONES, RARE_COSMETICS, tokensAvailable,
  } from '../../../utils/turtle/turtleRewards';
import { ADMIN_ACTIONS, ADMIN_GROUPS, QUEST_SEED_ACTIONS } from '../../../utils/turtle/turtleAdmin';
import { GEAR_ADMIN_ACTIONS } from '../../../utils/economy/gearAdmin';
import {
  ARTIFACTS, } from '../../../utils/turtle/turtleArtifacts';
import '../golf/css/Golf.css';
import './TurtleTycoon.css';
import { num as n } from '../../../utils/format';
import { Screen, ProgressBar, HalfSwitch, Coach } from './tycoon/TycoonChrome';
import { Hatchery, Looks } from './tycoon/TycoonLooks';
import { Artifacts, DailyWheel, Prestige, Milestones } from './tycoon/TycoonPanels';
import { AdminPanel } from './tycoon/TycoonAdmin';
import { RewardModal, BattleNews } from './tycoon/TycoonModals';
import { TABS, human } from './tycoon/labels';
import Arcade from './tycoon/Arcade';
import { logClientError } from '../../../utils/errorLog';

import Coin from '../../../components/Coin';
import { coinText } from '../../../utils/coinText';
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

  /**
   * ── A MILESTONE PAYS ITSELF, WHENEVER THE PHONE NEXT SEES IT ──────────────
   *
   * Not inside doPrestige, and that is the whole design. The rules bound this
   * with a WATERMARK rather than a rate, so a milestone that could not be
   * claimed at the moment it was earned - a phone that lost signal on the
   * hundredth prestige - is still owed and still payable later. Claiming it
   * from here means the payment is conditional on opening the game rather than
   * on being online at one particular second, and "I hit 100 and got nothing"
   * is the report this avoids.
   *
   * The ref stops a second attempt while the first is in flight: the turtle
   * document arrives on every snapshot, so without it a slow write would be
   * started again on each one. A refused claim clears the ref rather than
   * keeping it, so the next visit tries afresh.
   */
  const bonusRef = useRef(null);
  useEffect(() => {
    if (!uid || guest || !turtle) return;
    const paidThrough = userDoc?.ttBonusThrough || 0;
    const owed = nextPrestigeBonus(prestigeLevel(turtle), paidThrough);
    if (!owed || bonusRef.current === owed.level) return;
    bonusRef.current = owed.level;
    claimPrestigeBonus(uid, turtle, paidThrough).then((paid) => {
      if (paid > 0) say(`Prestige ${owed.level} — +${n(paid)} coins`);
      else bonusRef.current = null;
    });
  }, [uid, guest, turtle, userDoc?.ttBonusThrough]);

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
    catch (e) {
      // SAID OUT LOUD AND WRITTEN DOWN. The attempt was spent before the locks
      // were picked, so a refused settlement here is a player who won the
      // rescue and gets "the rescue was already spent" instead of the coins -
      // and this catch used to show a two-second toast and keep no record.
      // The grand-road lifetime ceiling did exactly that to a Fortune-10
      // Leviathan rescue and the error panel had nothing to show for it.
      // Reported under its own label so the next one names the write.
      logClientError({ error: e, where: 'turtle-rescue' });
      say(e?.message || 'Could not settle that');
    }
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
        {toast && <div className="tt-toast">{coinText(toast)}</div>}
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
                    <span><Coin /> {n(questHaul(tier, turtle))}</span>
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
                    : coinText(why ? `Needs 🪙 ${n(cost)}`
                    : `Upgrade — 🪙 ${n(cost)}`)}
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

      {/* THE ARCADE PAYS NOTHING. It is the trials on demand, for a streak and
          a leaderboard, and it is the one tab on this screen with no coin path
          at all — see funArcade.js for why that is the design rather than a
          first version. */}
      {tab === 'arcade' && <Arcade />}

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
      {toast && <div className="tt-toast">{coinText(toast)}</div>}
    </Screen>
  );
}

