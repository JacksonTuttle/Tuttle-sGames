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
import { listenUserCoins, STARTING_COINS } from '../../../utils/coins';
import { setActiveGame, clearActiveGame } from '../../../utils/friends';
import RulesButton from '../../../components/RulesButton';
import ConfirmModal from '../../../components/ConfirmModal';
import LoadingDots from '../../../components/LoadingDots';
import Turtle from '../../../components/Turtle';
import TurtleRules from './TurtleRules';
import {
  TRACKS, SHELL_COLORS, PATTERNS, MAX_RANK, MAX_NAME_LEN,
  listenTurtle, createTurtle, customizeTurtle, collectSatchel, startQuest,
  claimQuest, upgradeTrack, questBoard, questRemaining, questDone, tierById,
  pendingCoins, satchelCap, ratePerHour, msUntilFull, questDuration, questHaul, mishapChance,
  upgradeCost, ranks, tsMillis, validateTurtleName, gearTier,
} from '../../../utils/turtle';
import '../golf/css/Golf.css';
import './TurtleTycoon.css';

const n = (x) => Math.round(x).toLocaleString();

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

  const [turtle, setTurtle] = useState(undefined);   // undefined = still loading
  const [coins, setCoins] = useState(STARTING_COINS);
  // Lazy initialiser: `useState(Date.now())` reads the clock during render,
  // which React counts as impure — the value would change on a re-render that
  // was meant to be free. The function form runs once, at mount.
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const [reward, setReward] = useState(null);        // the come-home modal
  const [tab, setTab] = useState('quests');          // quests | upgrades | look
  const [confirmTier, setConfirmTier] = useState(null);

  useEffect(() => listenTurtle(uid, setTurtle), [uid]);
  useEffect(() => listenUserCoins(uid, d => setCoins(d.coins)), [uid]);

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

  const doCollect = async () => {
    setBusy(true);
    try {
      const got = await collectSatchel(uid, turtle);
      say(got > 0 ? `+${n(got)} coins from the satchel` : 'Nothing in the satchel yet');
    } catch (e) { say(e?.message || 'Could not collect'); }
    setBusy(false);
  };

  const doStart = async (tier) => {
    setConfirmTier(null);
    setBusy(true);
    try {
      await startQuest(uid, turtle, tier);
      say(`${turtle.name} sets off on the ${tier.name}`);
    } catch (e) { say(e?.message || 'Could not send him'); }
    setBusy(false);
  };

  const doClaim = async () => {
    setBusy(true);
    try { setReward(await claimQuest(uid, turtle)); }
    catch (e) { say(e?.message || 'Could not bring him home'); }
    setBusy(false);
  };

  const doUpgrade = async (track) => {
    setBusy(true);
    try {
      const rank = await upgradeTrack(uid, turtle, track.id);
      say(`${track.name} is now rank ${rank}`);
    } catch (e) { say(e?.message || 'Could not upgrade'); }
    setBusy(false);
  };

  if (turtle === undefined) {
    return (
      <Screen onBack={() => navigate('/home')}>
        <div className="tt-empty">Waking him up<LoadingDots /></div>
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

  if (!turtle) return <Hatchery uid={uid} onDone={() => setTab('quests')} onBack={() => navigate('/home')} />;

  const mood = away ? 'walking' : 'idle';

  return (
    <Screen onBack={() => navigate('/home')} coins={coins}>
      {/* ── The turtle, and what he is doing ────────────────────────────── */}
      <div className="tt-stage">
        <Turtle color={turtle.color} pattern={turtle.pattern} mood={mood} size={190}
          gear={gearTier(turtle).id} />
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
            <button className="tt-btn tt-primary" disabled={busy} onClick={doClaim}>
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
          <button className="tt-btn tt-primary" disabled={busy || satchel <= 0} onClick={doCollect}>
            {satchel > 0 ? `Collect ${n(satchel)} coins` : 'Nothing to collect yet'}
          </button>
        </div>
      )}

      <div className="tt-tabs">
        {[['quests', 'Quests'], ['upgrades', 'Upgrades'], ['look', 'Turtle']].map(([k, label]) => (
          <button key={k} className={`tt-tab ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'quests' && (
        away ? (
          <div className="tt-empty">He is out. The board fills up again when he gets back.</div>
        ) : (
          <div className="tt-board">
            {board.map(tier => (
              <button key={tier.id} className="tt-quest-card" disabled={busy}
                onClick={() => setConfirmTier(tier)}>
                <span className="tt-quest-icon">{tier.icon}</span>
                <div className="tt-quest-body">
                  <div className="tt-quest-name">{tier.name}</div>
                  <div className="tt-quest-desc">{tier.desc}</div>
                  <div className="tt-quest-stats">
                    <span>⏱ {human(questDuration(tier, turtle))}</span>
                    <span>🪙 {n(questHaul(tier, turtle))}</span>
                    <span className="tt-risk">⚠ {Math.round(mishapChance(tier, turtle) * 100)}%</span>
                  </div>
                </div>
              </button>
            ))}
            <div className="tt-note tt-board-note">
              The board deals a new hand every time he comes home. Risk is the chance
              of a mishap on the road — he still comes back, just lighter.
            </div>
          </div>
        )
      )}

      {tab === 'upgrades' && (
        <div className="tt-upgrades">
          {TRACKS.map(track => {
            const rank = ranks(turtle)[track.id];
            const cost = upgradeCost(rank);
            const maxed = cost === null;
            return (
              <div key={track.id} className="tt-panel tt-upgrade">
                <div className="tt-row">
                  <span className="tt-label">{track.icon} {track.name}</span>
                  <span className="tt-rank">Rank {rank}<em> / {MAX_RANK}</em></span>
                </div>
                <ProgressBar value={rank / MAX_RANK} tone="rank" />
                <div className="tt-note">{track.desc}</div>
                <button className="tt-btn" disabled={busy || maxed || coins < cost}
                  onClick={() => doUpgrade(track)}>
                  {maxed ? 'Fully upgraded'
                    : coins < cost ? `Needs 🪙 ${n(cost)}`
                    : `Upgrade — 🪙 ${n(cost)}`}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'look' && <Looks turtle={turtle} uid={uid} onSaved={() => say('Looking good')} />}

      {confirmTier && (
        <ConfirmModal
          title={`Send him on the ${confirmTier.name}?`}
          message={`${human(questDuration(confirmTier, turtle))} away. He should bring back about `
            + `${n(questHaul(confirmTier, turtle))} coins, with a `
            + `${Math.round(mishapChance(confirmTier, turtle) * 100)}% chance of a mishap on the road. `
            + `He earns nothing at home while he is out, so the satchel stops until he returns.`}
          actions={[
            { label: 'Send him', className: 'golf-btn', onClick: () => doStart(confirmTier) },
            { label: 'Not yet', className: 'golf-modal-btn', onClick: () => setConfirmTier(null) },
          ]}
        />
      )}

      {reward && <RewardModal reward={reward} turtle={turtle} onClose={() => setReward(null)} />}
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
function Hatchery({ uid, onDone, onBack }) {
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

function Swatches({ color, pattern, setColor, setPattern }) {
  return (
    <>
      <div className="tt-swatches">
        {SHELL_COLORS.map(c => (
          <button key={c.id} className={`tt-swatch ${color === c.id ? 'on' : ''}`}
            style={{ background: c.shell }} onClick={() => setColor(c.id)}
            aria-label={c.name} title={c.name} />
        ))}
      </div>
      <div className="tt-patterns">
        {PATTERNS.map(p => (
          <button key={p.id} className={`tt-pattern ${pattern === p.id ? 'on' : ''}`}
            onClick={() => setPattern(p.id)}>{p.name}</button>
        ))}
      </div>
    </>
  );
}

/** Renaming and repainting an existing turtle. */
function Looks({ turtle, uid, onSaved }) {
  const [name, setName] = useState(turtle.name);
  const [color, setColor] = useState(turtle.color);
  const [pattern, setPattern] = useState(turtle.pattern);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const dirty = name !== turtle.name || color !== turtle.color || pattern !== turtle.pattern;

  const save = async () => {
    setBusy(true);
    try { await customizeTurtle(uid, { name, color, pattern }); onSaved(); setErr(null); }
    catch (e) { setErr(e?.message || 'Could not save'); }
    setBusy(false);
  };

  return (
    <div className="tt-panel">
      <input className="tt-input" value={name} maxLength={MAX_NAME_LEN}
        onChange={e => { setName(e.target.value); setErr(null); }} />
      <Swatches color={color} pattern={pattern} setColor={setColor} setPattern={setPattern} />
      {err && <div className="tt-err">{err}</div>}
      <button className="tt-btn" disabled={busy || !dirty} onClick={save}>
        {dirty ? 'Save' : 'Saved'}
      </button>
      <div className="tt-note">More shells, patterns and accessories will turn up in the Shop.</div>
    </div>
  );
}

/** What he brought home. */
function RewardModal({ reward, turtle, onClose }) {
  const good = !reward.mishap;
  const closeRef = useRef(null);
  useEffect(() => { closeRef.current?.focus(); }, []);
  return (
    <div className="tt-modal-wrap" onClick={onClose}>
      <div className="tt-modal" onClick={e => e.stopPropagation()}>
        <Turtle color={turtle.color} pattern={turtle.pattern}
          mood={good ? 'happy' : 'sad'} size={150} gear={gearTier(turtle).id} />
        <div className={`tt-modal-title ${good ? 'good' : 'bad'}`}>
          {good ? `${reward.tier.name} complete!` : 'Trouble on the road'}
        </div>
        <div className="tt-modal-coins">+{n(reward.coins)} 🪙</div>
        {reward.mishap && (
          <div className="tt-modal-sub">
            He ran into trouble and dropped {n(reward.lost)} coins getting away.
            A better Shell means it happens less, and costs less when it does.
          </div>
        )}
        <button ref={closeRef} className="tt-btn tt-primary" onClick={onClose}>Nice work</button>
      </div>
    </div>
  );
}
