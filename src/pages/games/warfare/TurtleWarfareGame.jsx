/**
 * TurtleWarfareGame — build it, then go and knock somebody else's down.
 *
 * Three tabs, and the split is the game: BASE is what you own and what defends
 * you while you are asleep, RAID is what you do with it, and LOG is what
 * happened to you while you were not looking. The third one is not decoration —
 * a defence game where you never find out whether your defences worked is a
 * game where upgrading them is an act of faith.
 */
import { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../../../firebase';
import RulesButton from '../../../components/RulesButton';
import LoadingDots from '../../../components/LoadingDots';
import { WarfareRules } from './WarfareHowToPlay';
import BaseGrid from './BaseGrid';
import RaidScreen from './RaidScreen';
import WarfareTutorial from './WarfareTutorial';
import TroopArt from './TroopArt';
import BuildingArt from './BuildingArt';
import StoredShelf from './StoredShelf';
import WarfareTroops from './WarfareTroops';
import WarfareLog from './WarfareLog';
import { tourShown, markTourShown } from '../../../utils/tourSeen';
import ReplayScreen from './ReplayScreen';
import { listenUserCoins, STARTING_COINS } from '../../../utils/economy/coins';
import { isGuest } from '../../../utils/social/guest';
import { setActiveGame, clearActiveGame } from '../../../utils/social/friends';
import {
  BUILDINGS, BUILD_MENU, layoutOf, storedOf, ownedCount, fitsBlockedReason,
  vaultNow, vaultCap, ratePerHour, placeCost,
  upgradeCost, placeBlockedReason, clampLevel, shieldMsLeft,
  CAMP_MAX, hqLevel, allowedCount, unlocksAt, upgradeBlockedReason, hqUnlockLines, HQ_TYPE,
  tierName, nextTierAt, tierOf, bulkUpgradePlan,
} from '../../../utils/warfare/base';
import {
  TROOPS, TROOP_IDS, armySpace, armyCost, armyBlockedReason,
  TROOP_MAX_LEVEL, troopLevel, TROOP_UNLOCK, unlockedTroops, } from '../../../utils/warfare/raid';
import {
  listenBase, createBase, saveLayout, buildOrUpgrade, collectVault,
  storeBuilding, placeStored,
  findTarget, settleRaid, listenRaidsOnMe, aiTargets, settleAiRaid, settleAiRaids, upgradeAll,
} from '../../../utils/warfare/baseStore';
import { aiTier, AI_DAILY_CAP } from '../../../utils/warfare/aiBases';
import { num as n } from '../../../utils/format';
import {
  startRaid, step as simStep, deploy as simDeploy,
  destruction as destructionOf, stars as starsOf,
} from '../../../utils/warfare/raid';
import '../dailyGolf/css/DailyGolf.css';
import '../../../components/DailyChallenges.css';
import '../golf/css/Golf.css';
import '../turtle/TurtleTycoon.css';
import './css/Warfare.css';


const human = (ms) => {
  if (ms <= 0) return 'now';
  const h = ms / 3600000;
  if (h >= 1) return `${h.toFixed(h < 10 ? 1 : 0)}h`;
  return `${Math.max(1, Math.round(ms / 60000))}m`;
};

/**
 * The shell. DEFINED OUT HERE rather than inside the game, which is not a style
 * preference: a component declared during render is a NEW component type on
 * every render, so React unmounts and remounts the entire subtree each time —
 * every input loses focus, every animation restarts, and a battle in progress
 * would be thrown away and started again.
 */
function Screen({ children, coins, toast, onBack }) {
  return (
    <div className="dg-screen tt-screen wf-screen">
      <div className="dg-header">
        <button aria-label="Back" className="dg-back-btn" onClick={onBack}>&#8592;</button>
        <h2>Turtle Warfare</h2>
        <RulesButton title="Turtle Warfare"><WarfareRules /></RulesButton>
      </div>
      <div className="tt-coins">🪙 {n(coins)}</div>
      <div className="dg-scroll tt-scroll">
        {children}
        {toast && <div className="tt-toast">{toast}</div>}
      </div>
    </div>
  );
}

/**
 * WHAT IS SELECTED, and what it would cost to improve it.
 *
 * ONE COPY, USED TWICE. The edit bar has offered this since editing became its
 * own screen; the Base tab now offers it too, because tapping a tower to see
 * what it covers and then being told to go somewhere else to upgrade it is a
 * trip nobody was asking to make. Two copies of a button that spends coins is
 * two places for a price to drift from the one the store will actually charge,
 * which is the failure this app has already shipped once.
 *
 * DECLARED AT MODULE SCOPE, like Screen above and for the same reason: a
 * component defined inside a render is a new component TYPE every render, so
 * React throws the subtree away and builds it again — every animation restarts
 * and anything with focus loses it.
 */
function SelectedBuilding({ sel }) {
  const d = BUILDINGS[sel.type];
  const lvl = clampLevel(sel.level);
  return (
    <span className="wf-edit-what">
      <span className="wf-what-art">
        <BuildingArt type={sel.type} targets={d.targets} tier={tierOf(lvl, sel.type)} />
      </span>
      <b>{d.name}</b>
      {' '}lvl {lvl}
      {' · '}<span style={{ opacity: 0.75 }}>{tierName(sel.level, sel.type)}</span>
      {nextTierAt(sel.level, sel.type) && (
        <span style={{ opacity: 0.6, fontSize: '0.68rem' }}>
          {' '}· new look at {nextTierAt(sel.level, sel.type)}
        </span>
      )}
    </span>
  );
}

/** The upgrade itself, or the reason there is not one. */
function UpgradeAction({ name, cost, blocked, busy, coins, onUpgrade }) {
  if (blocked || cost === null) {
    return (
      <span style={{ opacity: 0.7, fontSize: '0.72rem' }}>
        {blocked || 'Fully upgraded'}
      </span>
    );
  }
  return (
    <button className="tt-btn" disabled={busy || coins < cost}
      onClick={onUpgrade} title={`Upgrade ${name}`}>
      Upgrade · {n(cost)} 🪙
    </button>
  );
}

export default function TurtleWarfareGame() {
  const navigate = useNavigate();
  const user = auth.currentUser;
  const uid = user?.uid;
  const guest = isGuest(user);

  const [base, setBase] = useState(undefined);      // undefined = loading
  /**
   * A PLAYER STARTING FRESH IS TAKEN THROUGH THE WALKTHROUGH.
   *
   * Warfare is the hardest game here to arrive at cold: the treasury fills
   * while you are away, the defences fight without you, and the first raid
   * most people see is one that already happened to them. The founding screen
   * explains none of that, and the ? panel is a wall of text nobody opens
   * before they have a problem.
   *
   * `base === undefined` is still loading and `null` is "there isn't one" —
   * treating the first as the second would throw a five-minute tutorial at
   * somebody with a base every time Firestore was slow.
   *
   * Whether it has been shown is read ONCE at mount and held: recording it
   * changes what tourShown returns, so a value re-read every render would open
   * the walkthrough and close it again on the following one. Same shape as the
   * Tycoon's, and the same reasons.
   */
  const [tourWasShown] = useState(() => tourShown('wf', uid));
  const [tourDone, setTourDone] = useState(false);
  const [tourManual, setTourManual] = useState(false);
  const [coins, setCoins] = useState(STARTING_COINS);
  const [tab, setTab] = useState('base');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const [raidsOnMe, setRaidsOnMe] = useState([]);
  const [, setNow] = useState(() => Date.now());

  // Editor state
  const [placing, setPlacing] = useState(null);     // a building type, or null
  const [selected, setSelected] = useState(-1);
  // The building being relocated, or -1. Kept apart from `placing`, which is a
  // building TYPE about to be bought — these look similar on screen and are
  // different transactions: one costs coins and adds, the other is free and
  // moves. Sharing one piece of state is how a move ends up charging for a
  // building somebody already owns.
  const [moving, setMoving] = useState(-1);
  // Which shelved building is looking for a square, or -1. A THIRD piece of
  // state next to `placing` and `moving` for the same reason those two are
  // apart: this is free like a move but comes from nowhere on the board like a
  // build, so folding it into either one gives it the wrong half of the rules —
  // charged for, or given an index into a layout it is not in.
  const [placingStored, setPlacingStored] = useState(-1);
  // WHERE THE GHOST IS STANDING, and nothing is bought until it is confirmed.
  //
  // Placing used to commit on the first tap on the grid, which on a 14x14 board
  // at about 22px a cell meant buying a two-million-coin tower by feel: you
  // could not see the footprint of a 2x2 before it landed, and you could not
  // see how far it would shoot until you had been raided. Now the first tap
  // aims — footprint, reach and blind spot all drawn — and the second one, or
  // the button, buys it.
  const [pending, setPending] = useState(null);
  // Every defence's reach at once. The planning view, and the only way to see
  // that the whole left half of your base is uncovered.
  const [showRanges, setShowRanges] = useState(false);
  /** The Headquarters unlock list, which is reference rather than news: read
   *  once when you reach a level, and in the way every time after that. Shut
   *  by default so the Base tab opens on the base. */
  const [hqOpen, setHqOpen] = useState(false);
  /**
   * EDIT MODE — the board and the tools, and nothing else.
   *
   * Building used to happen on the Base tab underneath the treasury row, the
   * shield row and the Headquarters panel, with the tray BELOW the grid. On a
   * phone that meant the board and the thing you were placing were never on
   * screen together: scroll down to the tray, tap a wall, scroll up to the
   * board, tap, tap, scroll back down for the next one. Reported as building
   * being hard work, and it was — not because any step was wrong, but because
   * the two halves of every step were a swipe apart.
   *
   * So editing is its own screen, the way a raid and a replay already are. The
   * board is pinned to the top and the tray sits under it, both in view at
   * once, and everything that is not editing is gone until you tap Done.
   */
  const [editing, setEditing] = useState(false);

  // Raid state
  const [target, setTarget] = useState(null);
  const [army, setArmy] = useState({});
  const [raiding, setRaiding] = useState(false);
  /** Set when banking a raid's loot was refused — see raidDone. */
  const [bankFailed, setBankFailed] = useState(null);
  // Generated opponents, offered only when there is nobody real to hit.
  const [offers, setOffers] = useState(null);
  // A raid on your own base, being watched back.
  const [replay, setReplay] = useState(null);
  /**
   * A SEARCH IS IN FLIGHT — its own flag, not `busy`.
   *
   * `busy` is every action in the game: building, upgrading, collecting, a
   * whole-type sweep. Keying the label off it would have the Find button say
   * "Searching" while a Treasury was being emptied, which is a lie the player
   * has no way to see through — and would leave the button reading "Searching"
   * on the tab they are not even looking at.
   *
   * WORTH SHOWING AT ALL because the wait is real: findTarget fetches up to
   * forty base documents from Firestore before it can score any of them, and
   * on a phone that is a second or two of a button that has gone grey and
   * flat. Grey and flat is what a button that ignored you looks like, which is
   * exactly the reading this is here to stop.
   */
  const [searching, setSearching] = useState(false);

  const say = useCallback((m) => {
    setToast(m);
    setTimeout(() => setToast(t => (t === m ? null : t)), 2600);
  }, []);

  useEffect(() => {
    if (!uid) return undefined;
    return listenUserCoins(uid, d => setCoins(d.coins));
  }, [uid]);

  useEffect(() => {
    if (!uid) return undefined;
    return listenBase(uid, setBase);
  }, [uid]);

  /**
   * Marked on the way IN, not on the way out: being interrupted thirty seconds
   * into a five-minute walkthrough must not mean being shown all of it again
   * tomorrow. Sets no state, so it cannot cascade a render.
   */
  useEffect(() => {
    if (!guest && base === null && !tourWasShown && !tourDone) markTourShown('wf', uid);
  }, [guest, base, tourWasShown, tourDone, uid]);

  useEffect(() => {
    if (!uid) return undefined;
    return listenRaidsOnMe(uid, setRaidsOnMe);
  }, [uid]);

  // The treasury fills in real time, so the screen ticks. Once a second is
  // plenty for a number that moves by a few coins a minute.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // This read `setActiveGame('turtleWarfare')` — the game key passed as the
  // UID — so it wrote nothing, silently, and Warfare never showed as "Playing"
  // to a friend. setActiveGame swallows its own failures by design; see the
  // note on it in friends.js.
  useEffect(() => {
    if (!uid) return undefined;
    setActiveGame(uid, { game: 'turtleWarfare', status: 'playing' });
    return () => clearActiveGame(uid);
  }, [uid]);

  /**
   * WHAT HAPPENED WHILE YOU WERE AWAY.
   *
   * There is no server here, so nothing can attack you at three in the
   * morning. What it can do is have already attacked you by the time you next
   * open the game, which from the outside is the same thing — the battle is
   * run right here, on the base as it stood, and the result is written down.
   *
   * Fired once per base load and guarded by a date on the document, so opening
   * the game five times in an evening is still two raids.
   */
  const settledRef = useRef(false);
  useEffect(() => {
    if (!uid || !base || settledRef.current) return;
    settledRef.current = true;
    settleAiRaids(uid, base, (attack, onBase) => {
      const s = startRaid(onBase, attack.army, attack.seed, attack.levels);
      const q = [...attack.script].sort((a, b) => a[0] - b[0]);
      let i = 0;
      let ticks = 0;
      while (!s.over && ticks < 5000) {
        while (i < q.length && q[i][0] * 1000 <= s.t) {
          simDeploy(s, q[i][1], q[i][2], q[i][3]);
          i += 1;
        }
        simStep(s);
        ticks += 1;
      }
      return { destruction: destructionOf(s), stars: starsOf(s) };
    }).then(rs => {
      if (rs.length) say(`${rs.length} raids hit you while you were away`);
    }).catch(() => {});
  }, [uid, base, say]);

  /**
   * ── THE LAYOUT ON SCREEN, WHICH IS NOT ALWAYS THE ONE IN FIRESTORE ────────
   *
   * `base` comes from a live listener, so a saved move only appears once the
   * write has gone to Firestore and come back. That is fine at three taps a
   * move. It is not fine when the move is a DRAG: let go, and the building
   * springs back to where it was for as long as the round trip takes, then
   * jumps to where you put it. Doing that eighty times in a row is worse than
   * the tapping it replaced.
   *
   * So a dropped building is moved here first and saved after, and `optimistic`
   * holds that until the listener catches up or the write fails. It is cleared
   * on the reply either way — on failure the listener's layout is the truth and
   * the building visibly goes back, which is the right thing to show, with the
   * reason said out loud beside it.
   *
   * It holds a LAYOUT rather than a flag because that is what makes it safe to
   * be wrong: whatever the server says next simply replaces it, so a dropped
   * write or a second device editing the same base cannot leave the screen
   * permanently disagreeing with the database.
   *
   * Cleared on `base` itself rather than on layoutOf(base): layoutOf validates
   * and rebuilds the array on every call, so a fresh reference comes back each
   * render and an effect keyed on it would clear the optimistic layout
   * immediately — leaving the rubber-band exactly as it was, with code that
   * looks like it fixed it.
   */
  const [optimistic, setOptimistic] = useState(null);
  useEffect(() => { setOptimistic(null); }, [base]);
  const layout = optimistic || layoutOf(base);
  /** What is on the shelf, and which one of it is being placed. The shelf gets
   *  no optimistic copy: storing and placing are one write each and the
   *  listener answers in the same beat, so there is no rubber-band to hide. */
  const stored = storedOf(base);
  const shelved = placingStored >= 0 ? stored[placingStored] : null;
  const vault = vaultNow(base);
  const cap = vaultCap(base);
  const shield = shieldMsLeft(base);

  const run = async (fn) => {
    if (busy) return;
    setBusy(true);
    try { await fn(); } catch (e) { say(e?.message || 'That did not work'); }
    setBusy(false);
  };

  // ── Editor ────────────────────────────────────────────────────────────────

  const onCell = (x, y) => {
    const gx = Math.floor(x);
    const gy = Math.floor(y);

    // MOVING COMES FIRST, because a base fills up and rearranging it is most
    // of what building actually is. Free, and it writes the layout alone — no
    // coins, no levels, nothing that could turn a rearrangement into a way to
    // gain something.
    //
    // `moving` is passed as the index to IGNORE, which is what lets a building
    // shuffle one cell sideways: without it a 2x2 overlaps the square it is
    // standing on and every short move is refused as "something is already
    // there", which reads as the grid being broken.
    if (moving >= 0) {
      const b = layout[moving];
      if (!b) { setMoving(-1); return; }
      if (b.x === gx && b.y === gy) { setMoving(-1); setPending(null); return; }
      // A MOVE LANDS ON THE FIRST TAP, and a build still takes two. The
      // difference is what the confirm step is FOR: a build spends coins, so
      // the ghost is a chance to see a 2x2's real footprint and its real reach
      // before paying for it. A move spends nothing and is undone by moving it
      // back, so a confirm there was a tap charging for nothing.
      //
      // A REFUSED square still only aims. Landing on the first tap is safe
      // because it cannot land somewhere illegal — the reason is said out loud
      // and the ghost stays red where you pointed.
      const why = placeBlockedReason(layout, b.type, gx, gy, moving, stored);
      if (why) { setPending({ x: gx, y: gy }); say(why); return; }
      commitMoveTo(gx, gy);
      return;
    }

    // COMING BACK OFF THE SHELF LANDS ON THE FIRST TAP, like a move and unlike
    // a build, and the rule behind that is "does this tap spend anything". It
    // does not — the building was paid for once, when it was new — so a confirm
    // step would be a tap charging for nothing, and storing it again undoes it.
    if (shelved) {
      const why = fitsBlockedReason(layout, shelved.type, gx, gy);
      if (why) { setPending({ x: gx, y: gy }); say(why); return; }
      commitPlaceStored(gx, gy);
      return;
    }

    if (!placing) { setSelected(-1); setPending(null); return; }
    if (pending && pending.x === gx && pending.y === gy) { commitPlace(); return; }
    setPending({ x: gx, y: gy });
  };

  /** What the ghost is, and why it cannot go where it is standing. */
  const ghost = pending
    ? {
      type: shelved ? shelved.type : moving >= 0 ? layout[moving]?.type : placing,
      x: pending.x,
      y: pending.y,
      level: shelved ? clampLevel(shelved.level)
        : moving >= 0 ? clampLevel(layout[moving]?.level) : 1,
    }
    : null;
  // THE SHELF ASKS ONLY ABOUT THE SQUARE. Running the full check on something
  // coming home would count the very building being placed — it has been on the
  // shelf against the cap the whole time — and refuse the last one back with
  // "Headquarters 4 allows 4". See fitsBlockedReason.
  const ghostReason = ghost
    ? (shelved
      ? fitsBlockedReason(layout, ghost.type, ghost.x, ghost.y)
      : placeBlockedReason(layout, ghost.type, ghost.x, ghost.y, moving, stored))
    : null;

  /** Off the shelf and onto the board. One write, so it cannot land in both
   *  places or neither — see storeBuilding. */
  const commitPlaceStored = (x, y) => {
    const i = placingStored;
    if (i < 0) return;
    setPlacingStored(-1);
    setPending(null);
    run(async () => {
      await placeStored(uid, base, i, x, y);
      say(`${BUILDINGS[stored[i].type].name} placed`);
    });
  };

  const commitPlace = () => {
    if (!pending || !placing) return;
    if (ghostReason) { say(ghostReason); return; }
    const cost = placeCost(placing);
    if (coins < cost) { say(`Needs ${n(cost)} coins`); return; }
    run(async () => {
      await buildOrUpgrade(uid, base, coins, placing, { x: pending.x, y: pending.y });
      say(`${BUILDINGS[placing].name} built`);
      // The tray stays armed so a run of walls is tap-tap, tap-tap rather than
      // a trip back to the tray for each one.
      setPending(null);
    });
  };

  /**
   * Put a building down at these coordinates.
   *
   * `at` defaults to `moving` for the tap route. A drag passes its own index
   * instead, because a drop happens in the same tick as the setMoving that
   * picked the building up, and `moving` is still the OLD value at that point —
   * reading it here moved the previously selected building, or nothing at all.
   */
  const commitMoveTo = (x, y, at = moving) => {
    if (at < 0) return;
    const b = layout[at];
    if (!b) return;
    const why = placeBlockedReason(layout, b.type, x, y, at, stored);
    if (why) { say(why); return; }
    // On screen first — see the note on `optimistic`. The listener replaces
    // this with the server's answer, so a refused or dropped write puts the
    // building back where it was rather than leaving a lie on the board.
    const next = layout.map((o, i) => (i === at ? { ...o, x, y } : o));
    setOptimistic(next);
    setMoving(-1);
    setPending(null);
    run(async () => {
      await saveLayout(uid, next);
      say(`${BUILDINGS[b.type].name} moved`);
    });
  };

  /** The same thing from the confirm button, for a thumb that would rather
   *  press a button than the board. */
  const commitMove = () => {
    if (!pending) return;
    commitMoveTo(pending.x, pending.y);
  };

  /**
   * ── DRAGGING, WHICH IS THE SAME MOVE WITH A DIFFERENT GESTURE ─────────────
   *
   * Deliberately routed through `moving` and `pending` rather than given its
   * own state. Everything a move already has — the ghost, its footprint, its
   * range ring, the refusal reason under the board, the Move here / Cancel bar
   * — is driven off those two, and a drag that carried its own position would
   * be a second layout preview that has to be kept in step with the first.
   *
   * The tap route is untouched and still there. Dragging is not discoverable on
   * its own, a thumb that would rather press buttons should not have to learn a
   * gesture, and the walkthrough teaches the buttons.
   */
  const onDragTo = (i, x, y) => {
    if (busy) return;
    // Picking a building up IS selecting it, so letting go leaves the bar
    // showing what you just moved rather than nothing.
    if (moving !== i) { setMoving(i); setSelected(i); setPlacing(null); }
    setPending(prev => (prev && prev.x === x && prev.y === y ? prev : { x, y }));
  };

  /**
   * Dropped. A legal square lands it; an illegal one leaves the ghost where you
   * pointed and says why, which is exactly what a tap-move does — the building
   * stays in the air rather than snapping home, so the answer to "why not" is
   * still on screen next to the square you tried.
   */
  const onDragEnd = (i, x, y) => {
    const b = layout[i];
    if (!b) { setMoving(-1); setPending(null); return; }
    if (b.x === x && b.y === y) { setMoving(-1); setPending(null); return; }
    const why = placeBlockedReason(layout, b.type, x, y, i, stored);
    if (why) { setPending({ x, y }); say(why); return; }
    commitMoveTo(x, y, i);
  };

  const sel = selected >= 0 ? layout[selected] : null;
  const selCost = sel ? upgradeCost(sel.type, sel.level) : null;
  const selBlocked = sel ? upgradeBlockedReason(layout, selected) : null;
  /** Buy the selected building's next level. Shared by the Base tab and the
   *  edit bar, so the two cannot end up charging different things. */
  const upgradeSelected = () => run(async () => {
    if (!sel) return;
    await buildOrUpgrade(uid, base, coins, sel.type, selected);
    say(`${BUILDINGS[sel.type].name} upgraded`);
  });
  // LEVELLING THE WHOLE TYPE. Two plans, because the button has two jobs: what
  // it would do with the coins on hand, and how much is there to do at all —
  // "Upgrade all 12" and "12 of 56" are different sentences and a player needs
  // whichever is true.
  const sweep = sel ? bulkUpgradePlan(layout, sel.type, coins) : null;
  const sweepAll = sel ? bulkUpgradePlan(layout, sel.type) : null;

  // ── Raiding ───────────────────────────────────────────────────────────────

  const skipped = useRef([]);
  const lookForTarget = () => run(async () => {
    /**
     * TAPPING "FIND ANOTHER" IS WHAT MAKES IT ANOTHER ONE.
     *
     * The skip list was only ever appended to in endRaid — after you had
     * actually fought somebody. So this ran with an unchanged list, and
     * findTarget sorts the whole collection by a deterministic score and
     * returns the top one: the same base, every tap, for ever. The button did
     * exactly what it said and nothing happened.
     *
     * Skipping the base ON OFFER is the whole meaning of the button. Generated
     * ones are not skipped because they are not fetched — they come from
     * aiTargets, which is seeded from the date on purpose so that "find
     * another" cannot be rerolled until an easy one turns up.
     */
    if (target && !target.ai && target.uid) {
      skipped.current = [...skipped.current, target.uid].slice(-10);
    }
    // IN A FINALLY, because the flag has to come down on the path where the
    // fetch THREW as well. run() catches and toasts, so a search that failed
    // on a dropped connection would otherwise leave the button reading
    // "Searching" for the rest of the session with nothing still running.
    setSearching(true);
    try {
      const found = await findTarget(uid, base, { skip: skipped.current });
      if (found) {
        setOffers(null);
        setTarget(found);
        setTab('raid');
        return;
      }
      // NOBODY REAL IS AVAILABLE. Rather than "try again shortly" — which on a
      // quiet evening means the attacking half of the game is simply shut —
      // the player picks a difficulty and fights a generated one.
      setOffers(aiTargets(base));
      setTab('raid');
    } finally {
      setSearching(false);
    }
  });

  const raidDone = (result) => {
    if (!target) return;
    const summary = {
      attackerName: user?.displayName || 'Someone',
      stars: result.stars,
      destruction: result.destruction,
      // Where this player put their troops, and when. It is what turns the
      // defender's log row into something they can watch — see replayOf. A
      // generated base has nobody to show it to, so settleAiRaid ignores it.
      replay: result.replay,
    };
    // A generated base has no owner to debit and mints what it pays, so it is
    // banked through its own capped path — see settleAiRaid.
    setBankFailed(null);
    const done = target.ai
      ? settleAiRaid(uid, target, result.loot, summary)
        .then(({ capped }) => {
          if (capped) say(`That is today's ${n(AI_DAILY_CAP)} from empty bases`);
        })
      : settleRaid(uid, target, result.loot, summary);
    // A toast AND the results screen. The toast is for the moment it happens;
    // the screen is for the player still looking at the number thirty seconds
    // later, wondering where their coins went — which is how this was
    // reported.
    done.catch((e) => {
      const why = e?.message || 'The loot did not bank — try again shortly';
      say(why);
      setBankFailed(
        'This did not bank. Their shield most likely went up while you were '
        + 'fighting — somebody else got there first. Nothing was taken and '
        + 'nothing was paid.',
      );
    });
  };

  const endRaid = () => {
    setBankFailed(null);
    if (target && !target.ai) skipped.current = [...skipped.current, target.uid].slice(-10);
    setRaiding(false);
    setTarget(null);
    setArmy({});
    setTab('base');
  };

  const space = armySpace(base);
  const used = armyCost(army);
  const armyReason = target ? armyBlockedReason(base, army) : null;
  const levels = base?.troops || {};

  const autoTour = !guest && base === null && !tourWasShown && !tourDone;
  const hq = hqLevel(layout);
  const hqIndex = layout.findIndex(b => b.type === HQ_TYPE);
  const hqCost = upgradeCost(HQ_TYPE, hq);
  // What the NEXT Headquarters opens. Troop lines are built here because
  // troops live in raid.js, which base.js cannot import back.
  const nextTroops = TROOP_IDS
    .filter(id => TROOP_UNLOCK[id] === hq + 1)
    .map(id => `${TROOPS[id].icon} ${TROOPS[id].name} unlocked`);
  const unlockLines = hqUnlockLines(hq, nextTroops);

  // ── Render ────────────────────────────────────────────────────────────────

  if (guest) {
    return (
      <Screen coins={coins} toast={toast} onBack={() => navigate('/home')}>
        <div className="tt-empty">
          Turtle Warfare needs an account — a base has to exist somewhere other
          people can find it.
        </div>
      </Screen>
    );
  }

  if (base === undefined) return <Screen coins={coins} toast={toast} onBack={() => navigate('/home')}><div className="tt-empty"><LoadingDots label="Reading your base" /></div></Screen>;

  if (autoTour || tourManual) {
    return (
      <WarfareTutorial onClose={() => { setTourManual(false); setTourDone(true); }} />
    );
  }

  if (base === null) {
    return (
      <Screen coins={coins} toast={toast} onBack={() => navigate('/home')}>
        <img src="/turtlewarfare.jpg" alt="Turtle Warfare" className="wf-banner" />
        <div className="tt-panel">
          <p style={{ fontSize: '0.82rem', lineHeight: 1.45 }}>
            Build a base, fill a treasury, and defend it while you sleep — then go
            and take somebody else&rsquo;s.
          </p>
          <p style={{ fontSize: '0.75rem', opacity: 0.8, lineHeight: 1.45 }}>
            <b>Only the treasury is ever at stake.</b> Raiders can take from there
            and nowhere else, so the coins you won at golf or the tables are never
            in danger, however badly a raid goes.
          </p>
          <button className="tt-btn tt-btn-go" disabled={busy}
            onClick={() => run(async () => {
              await createBase(uid, user?.displayName || 'Base');
              say('Base founded');
            })}>
            Found your base
          </button>
          {/* The walkthrough opens by itself the first time and never again,
              so this is the way back to it. */}
          <button className="tt-btn" style={{ marginTop: 8 }}
            onClick={() => setTourManual(true)}>
            📖 Play the walkthrough
          </button>
        </div>
      </Screen>
    );
  }

  if (replay) {
    return (
      <Screen coins={coins} toast={toast} onBack={() => navigate('/home')}>
        <ReplayScreen raid={replay} onDone={() => setReplay(null)} />
      </Screen>
    );
  }

  if (raiding && target) {
    return (
      <Screen coins={coins} toast={toast} onBack={() => navigate('/home')}>
        <RaidScreen target={target} army={army} levels={levels} onDone={raidDone}
          onQuit={endRaid} bankFailed={bankFailed} />
      </Screen>
    );
  }

  /**
   * EDIT MODE.
   *
   * A takeover, like a raid and a replay, and for the same reason all three
   * are: while you are doing this you are not doing anything else, and a
   * screen that keeps the other four things around is a screen where the two
   * halves of every action are a swipe apart.
   *
   * THE ORDER IS THE POINT. Board first, then the one bar that says what
   * happens next, then the tray. The board is sticky, so choosing a wall never
   * scrolls the place you are about to put it off the screen — which is the
   * thing that made building feel like work.
   */
  if (editing) {
    const done = () => {
      setEditing(false);
      setPlacing(null);
      setMoving(-1);
      setPending(null);
      setSelected(-1);
    };
    return (
      <Screen coins={coins} toast={toast} onBack={() => navigate('/home')}>
        <div className="wf-edit">
          <div className="wf-edit-top">
            <div className="wf-edit-bar">
              <b>✏️ Edit base</b>
              <span className="wf-edit-hq">HQ {hq}</span>
              <span className="wf-spacer" />
              <button className={`tt-btn${showRanges ? ' tt-btn-go' : ''}`}
                onClick={() => setShowRanges(v => !v)}>
                {showRanges ? 'Ranges on' : 'Ranges'}
              </button>
              <button className="tt-btn tt-btn-go" onClick={done}>Done</button>
            </div>

            <BaseGrid
              layout={layout}
              onCell={onCell}
              onBuilding={(i) => {
                // While a placement or a move is in flight the grid is a
                // destination picker, so a tap on a building has to fall
                // through to the cell underneath — otherwise the only squares
                // you could aim at would be the empty ones, and shuffling a
                // wall along a row would be impossible.
                if (moving >= 0 || placing) { onCell(layout[i].x + 0.5, layout[i].y + 0.5); return; }
                setPending(null);
                setSelected(i === selected ? -1 : i);
              }}
              selected={moving >= 0 ? moving : selected}
              ghost={ghost}
              ghostBad={!!ghostReason}
              showRanges={showRanges}
              onDragTo={onDragTo}
              onDragEnd={onDragEnd}
              dragging={moving}
              label={
                // The ghost's own line stays about the ghost: a drag is aiming
                // the same preview, so "tap the same square again" would be
                // wrong advice for the finger already holding it.
                ghost ? (ghostReason
                  || (moving >= 0 ? 'Let go to drop it here' : 'Tap the same square again to build it here'))
                  : moving >= 0 ? `Tap where the ${BUILDINGS[layout[moving]?.type]?.name} goes`
                  : shelved ? `Tap where the ${BUILDINGS[shelved.type].name} goes`
                  : placing ? `Tap where the ${BUILDINGS[placing].name} goes`
                  : 'Drag a building to move it · tap it to upgrade or store'
              }
            />

            {/* ONE BAR, AND IT ALWAYS SAYS WHAT HAPPENS NEXT. It used to be
                three stacked rows that appeared and disappeared under the
                board, which moved everything below them every time you tapped
                anything. */}
            <div className="wf-edit-act">
              {ghost ? (
                <>
                  <span className="wf-edit-what">
                    <span className="wf-what-art">
                      <BuildingArt type={ghost.type} targets={BUILDINGS[ghost.type].targets}
                        tier={tierOf(clampLevel(ghost.level), ghost.type)} />
                    </span>
                    <b>{BUILDINGS[ghost.type].name}</b>
                    {BUILDINGS[ghost.type].size > 1 && ` · ${BUILDINGS[ghost.type].size}×${BUILDINGS[ghost.type].size}`}
                  </span>
                  <span className="wf-spacer" />
                  {ghostReason
                    ? <span className="wf-confirm-bad">{ghostReason}</span>
                    : (
                      <button className="tt-btn tt-btn-go"
                        disabled={busy || (!shelved && moving < 0 && coins < placeCost(ghost.type))}
                        onClick={() => (moving >= 0 ? commitMove()
                          : shelved ? commitPlaceStored(pending.x, pending.y)
                          : commitPlace())}>
                        {moving >= 0 ? 'Move here' : shelved ? 'Place here'
                          : `Build · ${n(placeCost(ghost.type))} 🪙`}
                      </button>
                    )}
                  <button className="tt-btn" disabled={busy}
                    onClick={() => {
                      setPending(null); setMoving(-1); setPlacing(null); setPlacingStored(-1);
                    }}>
                    Cancel
                  </button>
                </>
              ) : sel ? (
                <>
                  <SelectedBuilding sel={sel} />
                  <span className="wf-spacer" />
                  <UpgradeAction name={BUILDINGS[sel.type].name} cost={selCost}
                    blocked={selBlocked} busy={busy} coins={coins}
                    onUpgrade={upgradeSelected} />
                  {/* LEVEL THE WHOLE TYPE. Only when there is more than one of
                      them, because "Upgrade all 1 wall" is a second button
                      saying what the first one says.

                      The label carries the count and the price, so a sweep is
                      never a tap into the dark: it is the one control here that
                      can spend most of a treasury in one go. */}
                  {sweepAll && sweepAll.able > 1 && (
                    <button className="tt-btn" disabled={busy || sweep.indices.length === 0}
                      title={`Upgrade every ${BUILDINGS[sel.type].name} you can afford`}
                      onClick={() => run(async () => {
                        const r = await upgradeAll(uid, base, coins, sel.type);
                        say(`${r.done} × ${BUILDINGS[sel.type].name} · ${n(r.spent)} 🪙`);
                      })}>
                      {sweep.indices.length === 0
                        ? `All ${sweepAll.able} · ${n(sweepAll.cost)} 🪙`
                        : sweep.indices.length < sweepAll.able
                          ? `Upgrade ${sweep.indices.length} of ${sweepAll.able} · ${n(sweep.cost)} 🪙`
                          : `Upgrade all ${sweepAll.able} · ${n(sweep.cost)} 🪙`}
                    </button>
                  )}
                  {/* Moving is free and always allowed, the Headquarters
                      included — where the thing everybody is aiming at sits is
                      the single biggest decision in a layout, so it would be
                      an odd one to freeze. */}
                  <button className="tt-btn wf-btn-steady" disabled={busy}
                    onClick={() => {
                      setMoving(moving === selected ? -1 : selected);
                      setPlacing(null);
                      setPending(null);
                    }}>
                    {moving === selected ? 'Cancel move' : 'Move'}
                  </button>
                  {/* STORE, WHERE REMOVE USED TO BE.
                      "I accidentally deleted two upgraded towers." Remove sat
                      NEXT TO MOVE, fired on one tap, and gave nothing back, so
                      a slipped thumb while rearranging destroyed every coin
                      sunk into a building. The first answer was a confirmation;
                      his was better — "instead of remove it could be storage
                      and you can place it later." An undo beats an are-you-sure,
                      and it needs no dialog in the way of the ninety-ninth wall.
                      The economy rule is untouched: nothing is refunded,
                      because nothing is sold. It is still your building. */}
                  {sel.type !== HQ_TYPE && (
                    <button className="tt-btn" disabled={busy}
                      onClick={() => run(async () => {
                        await storeBuilding(uid, base, selected);
                        setSelected(-1);
                        say(`${BUILDINGS[sel.type].name} → shelf`);
                      })}>
                      Store
                    </button>
                  )}
                </>
              ) : shelved ? (
                <>
                  <span className="wf-edit-what">
                    <span className="wf-what-art">
                      <BuildingArt type={shelved.type} targets={BUILDINGS[shelved.type].targets}
                        tier={tierOf(shelved.level, shelved.type)} />
                    </span>
                    <b>{BUILDINGS[shelved.type].name}</b>
                    {' '}lvl {shelved.level}
                    {' · '}<span style={{ opacity: 0.75 }}>free — already paid for</span>
                  </span>
                  <span className="wf-spacer" />
                  <button className="tt-btn" onClick={() => setPlacingStored(-1)}>Cancel</button>
                </>
              ) : placing ? (
                <>
                  <span className="wf-edit-what">
                    <span className="wf-what-art">
                      <BuildingArt type={placing} targets={BUILDINGS[placing].targets} />
                    </span>
                    <b>{BUILDINGS[placing].name}</b>
                    {' · '}{n(placeCost(placing))} 🪙
                  </span>
                  <span className="wf-spacer" />
                  <button className="tt-btn" onClick={() => setPlacing(null)}>Cancel</button>
                </>
              ) : (
                <span className="wf-edit-hint">
                  Pick something below to build, or tap a building to change it.
                </span>
              )}
            </div>
          </div>

          {/* THE TRAY SHOWS WHAT YOU CAN BUY AND WHAT IS NEXT, and not the
              other eighteen padlocks. Twenty-four buildings is a scroll a
              player at Headquarters 2 would have to swipe through to find the
              wall — so anything more than two Headquarters levels away is left
              out, and the Headquarters panel on the Base tab lists it. */}
          <div className="wf-tray wf-edit-tray">
            {BUILD_MENU.filter(type => (unlocksAt(type) || 1) <= hq + 2).map(type => {
              const d = BUILDINGS[type];
              // ON THE BOARD *OR* ON THE SHELF. Counting only the board would
              // show "3/4" with the fourth sitting in storage, offer the tap,
              // and have the store refuse it — the tray promising a purchase
              // the gate will not allow is the exact thing the `allowed`
              // comment below says it exists to prevent.
              const have = ownedCount(layout, stored, type);
              const cost = placeCost(type);
              // ALLOWED, not the catalogue maximum. A tray that offers what the
              // Headquarters refuses is a tray of taps that do nothing, which
              // reads as the editor being broken rather than as a locked thing.
              const allowed = allowedCount(layout, type);
              const locked = allowed <= 0;
              const full = have >= allowed;
              return (
                <button key={type} type="button"
                  className={`wf-tray-btn${placing === type ? ' on' : ''}${locked ? ' locked' : ''}`}
                  disabled={busy || locked || full}
                  onClick={() => {
                    setSelected(-1);
                    setMoving(-1);
                    setPending(null);
                    setPlacingStored(-1);
                    setPlacing(placing === type ? null : type);
                  }}>
                  <span className="wf-tray-icon">
                    {locked ? '🔒' : <BuildingArt type={type} targets={d.targets} />}
                  </span>
                  <span>{d.name}</span>
                  <span className="wf-tray-cost">
                    {locked ? `HQ ${unlocksAt(type)}` : full ? 'max' : n(cost)}
                  </span>
                  <span style={{ opacity: 0.6 }}>{locked ? '—' : `${have}/${allowed}`}</span>
                </button>
              );
            })}
          </div>

          <StoredShelf stored={stored} placing={placingStored} busy={busy}
            onPick={(i) => {
              setSelected(-1);
              setMoving(-1);
              setPending(null);
              setPlacing(null);
              setPlacingStored(i);
            }} />

          <div className="tt-note">
            Building is <b>two taps</b>: the first shows a ghost where it would
            go, with its real size and how far it would shoot; the second buys
            it. The tray stays armed, so a row of walls is tap-tap, tap-tap.
            <b> Moving lands on one tap</b> and costs nothing, so rearrange as
            often as you like.
          </div>
        </div>

      </Screen>
    );
  }

  return (
    <Screen coins={coins} toast={toast} onBack={() => navigate('/home')}>
      <div className="tt-tabs">
        {[['base', 'Base'], ['troops', 'Troops'], ['raid', 'Raid'], ['log', 'Log']].map(([id, label]) => (
          <button key={id} className={`tt-tab ${tab === id ? 'on' : ''}`}
            onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>

      {tab === 'base' && (
        <>
          {/* ── THE BASE TAB SHOWS THE BASE ────────────────────────────────
              It used to open on a treasury row and a ten-line Headquarters
              panel, and the board — the thing the tab is named after, the
              thing somebody came to look at — started below the fold on a
              phone. You tapped "Base" and had to scroll to find your base.

              So the board is first and everything else is one row. The
              Headquarters panel still leads with what it is for, which is
              answering "what do I do next", but its list of unlocks is
              behind a tap now: that is reference, read once per level, and
              it was costing the board its place on every visit.

              Everything that CHANGES the base lives in edit mode. Tapping a
              defence here still shows its reach, because "what does this
              cover" is a question you ask while planning, not only while
              building. */}
          <BaseGrid
            layout={layout}
            onBuilding={(i) => setSelected(i === selected ? -1 : i)}
            selected={selected}
            showRanges={showRanges}
            label={sel
              ? `${BUILDINGS[sel.type].name} — level ${clampLevel(sel.level)}`
              : 'Tap a building to see its reach and upgrade it'}
          />

          {/* ── UPGRADING WITHOUT GOING INTO EDIT MODE ──────────────────────
              Tapping a tower here has always shown what it covers, and then
              said nothing about the one thing a player wants to do next.
              Upgrading lived in edit mode only, on the reasoning that
              everything which CHANGES the base belongs together — which is
              right for building, moving and selling, and wrong for this: an
              upgrade does not move anything, cannot fail on space, and is
              the whole loop of the game. Sending somebody through a mode
              switch to press a button that was already under their thumb is
              a trip nobody asked to make.

              THE SWEEP STAYS IN EDIT MODE. "Upgrade all 56 walls" can spend
              most of a treasury in one tap, and a control like that is worth
              the deliberate step of opening the editor for. One building at
              a time, at a price on the button, is not. */}
          {sel && (
            <div className="wf-row wf-sel-row">
              <SelectedBuilding sel={sel} />
              <UpgradeAction name={BUILDINGS[sel.type].name} cost={selCost}
                blocked={selBlocked} busy={busy} coins={coins}
                onUpgrade={upgradeSelected} />
            </div>
          )}

          <div className="wf-row wf-acts">
            <button className="tt-btn tt-btn-go" onClick={() => {
              setSelected(-1);
              setEditing(true);
            }}>
              ✏️ Edit base
            </button>
            <button className={`tt-btn${showRanges ? ' tt-btn-go' : ''}`}
              onClick={() => setShowRanges(v => !v)}>
              {showRanges ? 'Hide ranges' : 'Show all ranges'}
            </button>
          </div>
          {(showRanges || (sel && BUILDINGS[sel.type].kind === 'defence')) && (
            <div className="wf-legend">
              <span className="g">Hits ground</span>
              <span className="a">Hits air</span>
              <span className="b">Hits both</span>
              <span style={{ color: '#ff9c9c' }}>Blind spot</span>
            </div>
          )}

          <div className="wf-row wf-acts">
            <span className="wf-stat">💰 <b>{n(vault)}</b><span> / {n(cap)}</span></span>
            <span className="wf-stat"><span>{n(ratePerHour(base))}/hr</span></span>
            <span className="wf-spacer" />
            <button className="tt-btn" disabled={busy || vault <= 0}
              onClick={() => run(async () => {
                const got = await collectVault(uid, base);
                say(`+${n(got)} coins`);
              })}>
              Collect
            </button>
          </div>

          {shield > 0 && (
            <div className="wf-row">
              <span className="wf-shield">🛡 Shielded for {human(shield)}</span>
              <span style={{ fontSize: '0.72rem', opacity: 0.7 }}>
                Nobody can raid you until it lifts.
              </span>
            </div>
          )}

          <div className="wf-hq">
            {/* The header is the toggle. The UPGRADE BUTTON STAYS OUT here
                whether or not the list is open — collapsing the one action
                on the panel would have traded a scroll for a hunt. */}
            <button
              type="button"
              className="wf-hq-head wf-hq-toggle"
              aria-expanded={hqOpen}
              onClick={() => setHqOpen(v => !v)}
            >
              <span className="wf-hq-icon">
                <BuildingArt type={HQ_TYPE} tier={tierOf(hq, HQ_TYPE)} />
              </span>
              <b>Headquarters {hq}</b>
              <span className="wf-hq-cap">caps everything at level {hq}</span>
              {unlockLines.length > 0 && (
                <span className="wf-hq-chev">{hqOpen ? '▴' : '▾'}</span>
              )}
            </button>
            {unlockLines.length === 0 ? (
              <div className="wf-hq-max">Fully upgraded — everything in the game is open.</div>
            ) : (
              <>
                {hqOpen && (
                  <>
                    <div className="wf-hq-next">Headquarters {hq + 1} unlocks</div>
                    <ul className="wf-hq-list">
                      {unlockLines.map(line => <li key={line}>{line}</li>)}
                    </ul>
                  </>
                )}
                <button className="tt-btn tt-btn-go"
                  disabled={busy || hqCost === null || coins < hqCost || hqIndex < 0}
                  onClick={() => run(async () => {
                    await buildOrUpgrade(uid, base, coins, HQ_TYPE, hqIndex);
                    say(`Headquarters ${hq + 1}`);
                  })}>
                  Upgrade Headquarters · {n(hqCost)} 🪙
                </button>
                {!hqOpen && (
                  <button type="button" className="wf-hq-peek" onClick={() => setHqOpen(true)}>
                    See what Headquarters {hq + 1} unlocks
                  </button>
                )}
              </>
            )}
          </div>
        </>
      )}

      {tab === 'troops' && (
        <WarfareTroops base={base} coins={coins} busy={busy} uid={uid} run={run} say={say} />
      )}

      {tab === 'raid' && !target && offers && (
        <>
          <div className="tt-note">
            Nobody is raidable right now — everyone is shielded or has nothing
            worth taking. These are <b>practice bases</b>: they pay a quarter of
            what a real one does, and only up to <b>{n(AI_DAILY_CAP)} a day</b>.
          </div>
          {offers.map(b => {
            const t = aiTier(b.aiTier);
            return (
              <div key={b.uid} className="wf-row">
                <span className={`dc-chip dc-chip-${t.tone}`}>{t.name}</span>
                <span><b>{b.name}</b></span>
                <span className="wf-spacer" />
                <span style={{ fontSize: '0.7rem', opacity: 0.75 }}>{t.desc}</span>
                {/* "Scout" rather than "Attack": this picks the target, and
                    the Attack button further down is what starts the battle.
                    Two buttons a tap apart both saying Attack is how somebody
                    ends up in a raid they thought they were previewing. */}
                <button className="tt-btn tt-btn-go" disabled={busy}
                  onClick={() => { setOffers(null); setTarget(b); }}>
                  Scout
                </button>
              </div>
            );
          })}
          <button className="tt-btn" disabled={busy} onClick={lookForTarget}>
            {searching ? <LoadingDots label="Looking" /> : 'Look for a real base again'}
          </button>
        </>
      )}

      {tab === 'raid' && !target && !offers && (
        <div className="tt-panel">
          <p style={{ fontSize: '0.8rem', lineHeight: 1.45 }}>
            Find a base about as strong as yours and take what is in its treasury.
            Your camp holds <b>{space}</b> space — upgrade it on the Troops tab
            to bring more.
          </p>
          <button className="tt-btn tt-btn-go wf-btn-steady" disabled={busy}
            onClick={lookForTarget}>
            {searching ? <LoadingDots label="Searching" /> : 'Find a base'}
          </button>
        </div>
      )}

      {tab === 'raid' && target && (
        <>
          {/* CONCEALED, like the battle itself. Scouting a base and seeing
              every trap on it would make the raid screen's concealment
              pointless — you would simply memorise them here first. */}
          <BaseGrid layout={layoutOf(target)} conceal
            label={`${target.name || 'Enemy base'} — what you are up against`} />
          <div className="wf-row">
            <span className="wf-stat">💰 up to <b>{n(Math.floor(vaultNow(target) * 0.5))}</b> 🪙</span>
            <span className="wf-spacer" />
            {/* STEADY WIDTH, because this one lives in a row with the loot
                figure beside it. A button that shrinks from "Find another" to
                "Searching" drags that figure sideways every time you tap it —
                and a row that jumps as it loads reads as a glitch rather than
                as progress. */}
            <button className="tt-btn wf-btn-steady" disabled={busy} onClick={lookForTarget}>
              {searching ? <LoadingDots label="Searching" /> : 'Find another'}
            </button>
          </div>

          <div className="wf-army">
            {unlockedTroops(base).map(id => {
              const t = TROOPS[id];
              const count = army[id] || 0;
              const room = used + t.housing <= space;
              return (
                <button key={id} type="button" className="wf-army-btn"
                  disabled={!room}
                  onClick={() => setArmy(a => ({ ...a, [id]: (a[id] || 0) + 1 }))}>
                  <span className="wf-army-icon">
                    <TroopArt id={id} state="idle" tier={tierOf(troopLevel(levels, id))} />
                  </span>
                  <span>{t.name} <span style={{ opacity: 0.6 }}>lvl {troopLevel(levels, id)}</span></span>
                  <span className="wf-army-left">{count} · {t.housing} sp</span>
                </button>
              );
            })}
          </div>

          <div className="wf-row">
            <span className="wf-stat">Camp <b>{used}</b><span> / {space}</span></span>
            <span className="wf-spacer" />
            <button className="tt-btn" disabled={used === 0} onClick={() => setArmy({})}>Clear</button>
            <button className="tt-btn tt-btn-go" disabled={!!armyReason}
              onClick={() => setRaiding(true)}>
              {armyReason || 'Attack'}
            </button>
          </div>

          <div className="tt-note">
            {unlockedTroops(base).map(id => `${TROOPS[id].icon} ${TROOPS[id].name}: ${TROOPS[id].desc}`).join(' ')}
          </div>
        </>
      )}

      {tab === 'log' && (
        <WarfareLog raids={raidsOnMe} onWatch={setReplay} />
      )}

    </Screen>
  );
}
