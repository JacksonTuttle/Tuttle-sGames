/**
 * TigerGame — the idle-combat screen.
 *
 * Two states, and the screen is only deciding which one you are in:
 *   no tiger   the naming screen
 *   a tiger    a creature, a health bar, and something to tap
 *
 * All the numbers live in utils/tiger.js. This file runs the fight and calls
 * the writes; it decides nothing about what anything is worth.
 *
 * HOW COINS GET FROM A KILL TO A BALANCE, which is the only complicated part.
 *
 * They accumulate LOCALLY and are banked on a timer. Writing on every kill
 * would be a Firestore write every second and a half, and it would fall foul
 * of the server's rate ceiling anyway — that ceiling is coins per elapsed
 * second, so lots of small frequent claims are fine and one big instant one is
 * not. Banking every fifteen seconds sits comfortably inside it.
 *
 * The pending pile is also banked when the screen unmounts, so walking away
 * mid-fight does not throw the session away. If that last write fails the
 * player loses the pile, which is the safe direction — the other way round
 * would pay out and leave the pile intact, and anyone who noticed could tap
 * the same coins forever.
 */
import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../../../firebase';
import { isGuest } from '../../../utils/guest';
import { listenUserCoins, STARTING_COINS } from '../../../utils/coins';
import { setActiveGame, clearActiveGame } from '../../../utils/friends';
import RulesButton from '../../../components/RulesButton';
import LoadingDots from '../../../components/LoadingDots';
import TigerRules from './TigerRules';
import Tiger from '../../../components/Tiger';
import {
  TRACKS, MAX_RANK, MAX_NAME_LEN,
  listenTiger, createTiger, claimCoins, upgradeTrack,
  tapDamage, swingDamage, swingInterval, critChance, critMult,
  creatureHp, coinsPerKill, foeAt, idleCoins, idleCap, dailyBudget,
  remainingToday, earnedToday, upgradeCost, ranks, tsMillis, validateTigerName,
} from '../../../utils/tiger';
import '../golf/css/Golf.css';
import './Tiger.css';

const n = (x) => Math.round(x).toLocaleString();

/** How often the pending pile is banked. See the header — small and frequent
 *  is what the server's rate ceiling is shaped for. */
const BANK_EVERY_MS = 15000;

export default function TigerGame() {
  const navigate = useNavigate();
  const user = auth.currentUser;
  const uid = user?.uid;
  const guest = isGuest(user);

  const [tiger, setTiger] = useState(undefined);
  const [coins, setCoins] = useState(STARTING_COINS);
  const [userDoc, setUserDoc] = useState({});
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const [tab, setTab] = useState('fight');
  const [hp, setHp] = useState(null);
  const [hits, setHits] = useState([]);      // floating damage numbers
  const [pending, setPending] = useState(0); // banked on a timer
  const [idle, setIdle] = useState(0);
  // One-shot lunge, cleared on a timer so the animation can retrigger. Held in
  // state rather than a class toggle because React owns this subtree.
  const [striking, setStriking] = useState(false);

  // The fight reads these from refs rather than from state: the swing timer is
  // set up once and must see current values without being torn down and
  // rebuilt every time a number changes.
  const tigerRef = useRef(null);
  const hpRef = useRef(0);
  const pendingRef = useRef(0);
  const killsRef = useRef(0);
  const userRef = useRef({});
  tigerRef.current = tiger;
  userRef.current = userDoc;

  useEffect(() => listenTiger(uid, setTiger), [uid]);
  useEffect(() => listenUserCoins(uid, d => { setCoins(d.coins); setUserDoc(d); }), [uid]);

  useEffect(() => {
    if (!uid) return undefined;
    setActiveGame(uid, { game: 'tigerClaws', status: 'playing' });
    return () => { clearActiveGame(uid); };
  }, [uid]);

  const say = (msg) => { setToast(msg); setTimeout(() => setToast(null), 2200); };

  // A fresh creature whenever the tiger changes, and at the start.
  useEffect(() => {
    if (!tiger) return;
    if (hpRef.current <= 0) {
      hpRef.current = creatureHp(tiger);
      setHp(hpRef.current);
    }
  }, [tiger]);

  // What was earned while the app was shut, offered as a pile to collect.
  useEffect(() => {
    if (!tiger) return;
    setIdle(idleCoins(tiger, tsMillis(tiger.claimedAt)));
  }, [tiger]);

  /** Bank whatever has piled up. Safe to call with nothing pending. */
  const bank = useCallback(async () => {
    const amount = pendingRef.current;
    const kills = killsRef.current;
    if (amount <= 0 || !tigerRef.current) return;
    pendingRef.current = 0;
    killsRef.current = 0;
    setPending(0);
    try {
      await claimCoins(uid, tigerRef.current, amount, userRef.current, kills);
    } catch {
      // The pile is gone either way. Silent on purpose: a failed bank is not
      // something the player can act on mid-fight, and a toast every fifteen
      // seconds on a bad connection is worse than the lost coins.
    }
  }, [uid]);

  // The banking timer, and the last bank on the way out.
  useEffect(() => {
    const id = setInterval(bank, BANK_EVERY_MS);
    return () => { clearInterval(id); bank(); };
  }, [bank]);

  /** Land a hit. Shared by his swings and your taps. */
  const strike = useCallback((damage, crit, fromTap) => {
    const t = tigerRef.current;
    if (!t) return;
    const room = remainingToday(t, userRef.current) - pendingRef.current;
    hpRef.current -= damage;

    setHits(h => [...h.slice(-6), { id: Math.random(), damage, crit, fromTap }]);
    if (hpRef.current > 0) { setHp(hpRef.current); return; }

    // Down. Pay for it — unless the day's budget is spent, in which case he
    // keeps fighting for nothing rather than the screen seizing up.
    killsRef.current += 1;
    if (room > 0) {
      const paid = Math.min(coinsPerKill(t), room);
      pendingRef.current += paid;
      setPending(pendingRef.current);
    }
    hpRef.current = creatureHp(t);
    setHp(hpRef.current);
  }, []);

  // HIS OWN SWINGS. Rebuilt only when the interval itself changes, so an
  // upgrade re-times him and nothing else does.
  const interval = tiger ? swingInterval(tiger) : 0;
  useEffect(() => {
    if (!tiger || !interval) return undefined;
    const id = setInterval(() => {
      const t = tigerRef.current;
      if (!t) return;
      const crit = Math.random() < critChance(t);
      strike(Math.round(swingDamage(t) * (crit ? critMult(t) : 1)), crit, false);
    }, interval);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interval, strike, !!tiger]);

  const onTap = () => {
    const t = tigerRef.current;
    if (!t) return;
    setStriking(true);
    setTimeout(() => setStriking(false), 220);
    const crit = Math.random() < critChance(t);
    strike(Math.round(tapDamage(t) * (crit ? critMult(t) : 1)), crit, true);
  };

  const doCollectIdle = async () => {
    setBusy(true);
    try {
      const got = await claimCoins(uid, tiger, idle, userDoc, 0);
      setIdle(0);
      say(got > 0 ? `+${n(got)} coins while you were away` : 'Nothing waiting');
    } catch (e) { say(e?.message || 'Could not collect'); }
    setBusy(false);
  };

  const doUpgrade = async (track) => {
    setBusy(true);
    try {
      await bank();
      const rank = await upgradeTrack(uid, tiger, track.id);
      say(`${track.name} is now rank ${rank}`);
    } catch (e) { say(e?.message || 'Could not upgrade'); }
    setBusy(false);
  };

  if (tiger === undefined) {
    return (
      <Screen onBack={() => navigate('/home')}>
        <div className="tg-empty">Waking him up<LoadingDots /></div>
      </Screen>
    );
  }

  if (guest) {
    return (
      <Screen onBack={() => navigate('/home')}>
        <div className="tg-empty">Tigers belong to accounts — create one and raise your own.</div>
      </Screen>
    );
  }

  if (!tiger) return <Naming uid={uid} onBack={() => navigate('/home')} />;

  const foe = foeAt(tiger.kills || 0);
  const max = creatureHp(tiger);
  const spentToday = earnedToday(userDoc);
  const budget = dailyBudget(tiger);
  const capped = remainingToday(tiger, userDoc) <= 0;

  return (
    <Screen onBack={() => navigate('/home')} coins={coins}>
      <div className="tg-arena">
        {/* Him, opposite what he is fighting. He was an emoji in a panel until
            now, which meant the screen never actually showed the animal the
            game is about. */}
        <Tiger coat="amber" mood={striking ? 'strike' : 'hunt'} size={168} />
        <div className="tg-foe-name">{foe.name}</div>
        <button className="tg-foe" onClick={onTap} aria-label={`Strike the ${foe.name}`}>
          <span className="tg-foe-icon">{foe.icon}</span>
          {hits.map(h => (
            <span key={h.id} className={`tg-hit ${h.crit ? 'crit' : ''} ${h.fromTap ? 'tap' : ''}`}>
              {n(h.damage)}{h.crit ? '!' : ''}
            </span>
          ))}
        </button>
        <div className="tg-hpbar">
          <div className="tg-hpfill" style={{ width: `${Math.max(0, ((hp ?? max) / max) * 100)}%` }} />
        </div>
        <div className="tg-hp-text">{n(Math.max(0, hp ?? max))} / {n(max)}</div>
        <div className="tg-tapnote">
          Tap the creature — each of your hits lands for {n(tapDamage(tiger))}.
        </div>
      </div>

      <div className="tg-panel">
        <div className="tg-row">
          <span className="tg-label">🐯 {tiger.name}</span>
          <span className="tg-value">{n(tiger.kills || 0)} felled</span>
        </div>
        <div className="tg-row">
          <span className="tg-note">Today</span>
          <span className="tg-value">{n(spentToday)} <em>/ {n(budget)}</em></span>
        </div>
        <div className="tg-bar"><div className="tg-barfill" style={{ width: `${Math.min(100, (spentToday / budget) * 100)}%` }} /></div>
        <div className="tg-note">
          {capped
            ? 'Today’s hunting is done. He keeps fighting, but the coins start again tomorrow.'
            : pending > 0
              ? `${n(pending)} coins not banked yet — they go in on their own.`
              : 'Coins bank themselves as you fight.'}
        </div>
      </div>

      {idle > 0 && (
        <div className="tg-panel">
          <div className="tg-row">
            <span className="tg-label">🌙 While you were away</span>
            <span className="tg-value">{n(idle)} <em>/ {n(idleCap(tiger))}</em></span>
          </div>
          <button className="tg-btn tg-primary" disabled={busy} onClick={doCollectIdle}>
            Collect {n(idle)} coins
          </button>
        </div>
      )}

      <div className="tg-tabs">
        {[['fight', 'Fight'], ['upgrades', 'Upgrades']].map(([k, label]) => (
          <button key={k} className={`tg-tab ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'upgrades' && (
        <div className="tg-upgrades">
          {TRACKS.map(track => {
            const rank = ranks(tiger)[track.id];
            const cost = upgradeCost(rank);
            const maxed = cost === null;
            return (
              <div key={track.id} className="tg-panel">
                <div className="tg-row">
                  <span className="tg-label">{track.icon} {track.name}</span>
                  <span className="tg-rank">Rank {rank}<em> / {MAX_RANK}</em></span>
                </div>
                <div className="tg-bar"><div className="tg-barfill" style={{ width: `${(rank / MAX_RANK) * 100}%` }} /></div>
                <div className="tg-note">{track.desc}</div>
                <button className="tg-btn" disabled={busy || maxed || coins < cost}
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

      {toast && <div className="tg-toast">{toast}</div>}
    </Screen>
  );
}

function Screen({ children, onBack, coins }) {
  return (
    <div className="tg-screen">
      <button className="golf-back" onClick={onBack} aria-label="Back">←</button>
      <h1 className="tg-title">Tiger Claws</h1>
      <RulesButton title="Tiger Claws"><TigerRules /></RulesButton>
      {coins !== undefined && <div className="tg-coins">🪙 {n(coins)}</div>}
      {children}
    </div>
  );
}

/** Naming him, which is the whole of setup. */
function Naming({ uid, onBack }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  const start = async () => {
    const bad = validateTigerName(name);
    if (bad) { setErr(bad); return; }
    setBusy(true);
    try { await createTiger(uid, name); }
    catch (e) { setErr(e?.message || 'Could not do that'); setBusy(false); }
  };

  return (
    <Screen onBack={onBack}>
      <div className="tg-arena">
        <Tiger coat="amber" mood="idle" size={190} />
      </div>
      <div className="tg-panel">
        <div className="tg-hatch-title">A tiger has come out of the trees</div>
        <input className="tg-input" value={name} maxLength={MAX_NAME_LEN}
          placeholder="Name him" onChange={e => { setName(e.target.value); setErr(null); }} />
        {err && <div className="tg-err">{err}</div>}
        <button className="tg-btn tg-primary" disabled={busy} onClick={start}>
          {busy ? 'Taming…' : 'Take him in'}
        </button>
      </div>
      <div className="tg-panel tg-teach">
        <div className="tg-teach-title">How this works</div>
        <div className="tg-teach-row"><span>⚔️</span><p>
          He fights on his own, forever — whether the app is open or not. Every creature
          he puts down pays coins.
        </p></div>
        <div className="tg-teach-row"><span>👆</span><p>
          <b>Tap the creature to hit it yourself.</b> Your taps land alongside his swings
          and they are what turns a slow day into a fast one.
        </p></div>
        <div className="tg-teach-row"><span>📅</span><p>
          There is a limit to what he can earn in a day. Idle alone gets you part of the
          way; playing gets you the rest, sooner.
        </p></div>
      </div>
    </Screen>
  );
}
