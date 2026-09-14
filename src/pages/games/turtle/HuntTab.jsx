/**
 * HuntTab — the tycoon's active limb.
 *
 * The turtle converts TIME into coins: it earns while you are away and asks
 * you to be patient. This converts ATTENTION: it earns while you are watching
 * and asks you to be present. They are two halves of one game rather than two
 * games, which is why this is a tab and not a screen you navigate to — the
 * best moment to hunt is while a twelve-hour quest is running, and that is
 * precisely the dead time the turtle used to have nothing to fill.
 *
 * IT UNLOCKS RATHER THAN BEING THERE FROM THE START. A new player already has
 * a satchel, a quest board, upgrades, milestones, chests, prestige and a wheel
 * to learn; dropping a second full system on the hatchery would bury all of
 * it. So the tiger wakes when the first quest comes home, and arrives as a
 * reward for having learned the first loop.
 *
 * HOW COINS GET FROM A KILL TO A BALANCE, which is the only complicated part.
 * They accumulate LOCALLY and are banked on a timer. A write per kill would be
 * one every second and a half, and would fall foul of the server's rate
 * ceiling anyway — that ceiling is coins per elapsed second, so lots of small
 * frequent claims are fine and one big instant one is not. The pile is also
 * banked when the tab goes away, so switching to Quests mid-fight does not
 * throw the session out.
 */
import { useState, useEffect, useRef, useCallback } from 'react';
import Tiger from '../../../components/Tiger';
import GearCloset from '../../../components/GearCloset';
import { equipItem } from '../../../utils/economy/shop';
import {
  TRACKS, MAX_RANK, MAX_NAME_LEN,
  createTiger, claimCoins, upgradeTrack, huntAwake,
  tapDamage, swingDamage, swingInterval, critChance, critMult,
  creatureHp, coinsPerKill, foeAt, idleCoins, idleCap, dailyBudget,
  remainingToday, earnedToday, upgradeCost, ranks, tsMillis, validateTigerName,
  IDLE_CAP_HOURS, MAX_HUNT_PRESTIGE,
  huntPrestigeLevel, huntPrestigeMult, nextHuntPrestige, canHuntPrestige, prestigeHunt,
} from '../../../utils/turtle/tiger';
import './Hunt.css';
import { num as n } from '../../../utils/format';


import Coin from '../../../components/Coin';
import { coinText } from '../../../utils/coinText';
/** How often the pending pile is banked. Small and frequent is what the
 *  server's rate ceiling is shaped for. */
const BANK_EVERY_MS = 15000;

export default function HuntTab({ uid, turtle, coins, userDoc, say }) {
  const awake = huntAwake(turtle);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState('fight');
  const [hp, setHp] = useState(null);
  const [hits, setHits] = useState([]);
  const [pending, setPending] = useState(0);
  // Derived rather than stored. It is a pure function of the turtle and the
  // clock, and holding it in state meant setting state synchronously inside an
  // effect — the cascading-render pattern the lint rules refuse. A flag is
  // enough to hide it once it has been taken.
  const [idleTaken, setIdleTaken] = useState(false);
  const [striking, setStriking] = useState(false);
  // What a kill paid, floated over the creature. Separate from `hits`
  // because damage and money are different things and looked the same.
  const [killPops, setKillPops] = useState([]);
  // Prestige throws away every claw. It confirms in place rather than through
  // the tycoon's modal, which this tab has no access to.
  const [askPrestige, setAskPrestige] = useState(false);

  // The fight reads these from refs: the swing timer is set up once and must
  // see current values without being torn down every time a number changes.
  const tigerRef = useRef(null);
  const hpRef = useRef(0);
  const pendingRef = useRef(0);
  const killsRef = useRef(0);
  const userRef = useRef({});
  // Kept in sync by an effect rather than assigned during render. Writing a
  // ref while rendering is the cascading-render pattern the lint rules refuse,
  // and the swing timer only ever reads these after a commit anyway.
  useEffect(() => { tigerRef.current = awake ? turtle : null; }, [awake, turtle]);
  useEffect(() => { userRef.current = userDoc || {}; }, [userDoc]);
  // What he is wearing, read the same way the tiger is: through a ref, because
  // the swing timer is built once and must see the current loadout without
  // being torn down every time anything on the user document changes.
  const gearRef = useRef(null);
  useEffect(() => { gearRef.current = userDoc?.equipped || null; }, [userDoc]);

  useEffect(() => {
    if (!awake) return;
    if (hpRef.current <= 0) {
      hpRef.current = creatureHp(turtle);
      setHp(hpRef.current);
    }
  }, [awake, turtle]);

  /** Bank whatever has piled up. Safe to call with nothing pending.
   *
   *  A REFUSED BANK PUTS THE PILE BACK, which is the difference between a bad
   *  minute and a lost session. It used to drop the coins the moment it took
   *  them out of hand, so anything the server refused was gone for good and
   *  silently — the shape of the bug a player reported as "it just disappears
   *  and definitely is not going into my account". The pile simply stays on
   *  screen now and the next timer tries again, which is also the only signal
   *  worth giving: a growing "still in hand" figure says more than a toast
   *  every fifteen seconds would, and unlike a toast it cannot be wrong.
   *
   *  The KILLS are not put back. They only drive which creature you are
   *  looking at, and re-counting them on a retry would inflate a lifetime
   *  total; coins are the half worth protecting. */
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
      pendingRef.current += amount;
      setPending(pendingRef.current);
    }
  }, [uid]);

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

    // Down. Pay for it — unless the day is spent, in which case he keeps
    // fighting for nothing rather than the screen seizing up.
    killsRef.current += 1;
    const paid = room > 0 ? Math.min(coinsPerKill(t), room) : 0;
    if (paid > 0) {
      pendingRef.current += paid;
      setPending(pendingRef.current);
    }
    // THE COIN, MADE VISIBLE. Players could not tell they were earning at all:
    // a kill looked exactly like a miss — the creature simply reappeared at
    // full health — and the only number that moved was the day's total, which
    // moves on the fifteen-second banking timer rather than on the kill. So
    // there was nothing on screen tying "it fell over" to "I got paid".
    //
    // A zero pays its own message rather than "+0", because reaching the daily
    // ceiling and the game being broken look identical otherwise.
    setKillPops(k => [...k.slice(-3), { id: Math.random(), amount: paid }]);
    hpRef.current = creatureHp(t);
    setHp(hpRef.current);
  }, []);

  // HIS OWN SWINGS. Rebuilt only when the interval itself changes.
  const interval = awake ? swingInterval(turtle, userDoc?.equipped) : 0;
  useEffect(() => {
    if (!interval) return undefined;
    const id = setInterval(() => {
      const t = tigerRef.current;
      if (!t) return;
      const g = gearRef.current;
      const crit = Math.random() < critChance(t, g);
      strike(Math.round(swingDamage(t) * (crit ? critMult(t, g) : 1)), crit, false);
    }, interval);
    return () => clearInterval(id);
  }, [interval, strike]);

  const onTap = () => {
    const t = tigerRef.current;
    if (!t) return;
    const g = gearRef.current;
    setStriking(true);
    setTimeout(() => setStriking(false), 220);
    const crit = Math.random() < critChance(t, g);
    strike(Math.round(tapDamage(t, g) * (crit ? critMult(t, g) : 1)), crit, true);
  };

  const doCollectIdle = async () => {
    setBusy(true);
    try {
      const got = await claimCoins(uid, turtle, idle, userDoc, 0);
      setIdleTaken(true);
      say(got > 0 ? `+${n(got)} coins while you were away` : 'Nothing waiting');
    } catch (e) { say(e?.message || 'Could not collect'); }
    setBusy(false);
  };

  const doUpgrade = async (track) => {
    setBusy(true);
    try {
      await bank();
      const rank = await upgradeTrack(uid, turtle, track.id);
      say(`${track.name} is now rank ${rank}`);
    } catch (e) { say(e?.message || 'Could not upgrade'); }
    setBusy(false);
  };

  /** Bank first, for the same reason an upgrade does: the claws reset here, so
   *  a pile still in hand was earned by a tiger that is about to stop existing
   *  at that strength — and after the write the day's budget shrinks, which
   *  would leave it unbankable. */
  const equip = async (slot, itemId) => {
    setBusy(true);
    try { await equipItem(uid, slot, itemId); }
    catch (e) { say(e?.message || 'Could not equip that'); }
    setBusy(false);
  };

  const doHuntPrestige = async () => {
    setAskPrestige(false);
    setBusy(true);
    try {
      await bank();
      const lvl = await prestigeHunt(uid, turtle);
      say(`${turtle.huntName} goes back to the trees — Prestige ${lvl}`);
    } catch (e) { say(e?.message || 'Could not do that'); }
    setBusy(false);
  };

  if (!awake) return <Waking uid={uid} turtle={turtle} say={say} />;

  const foe = foeAt(turtle.huntKills || 0);
  const max = creatureHp(turtle);
  const spentToday = earnedToday(userDoc);
  const budget = dailyBudget(turtle);
  const capped = remainingToday(turtle, userDoc) <= 0;
  // BANKED PLUS WHAT IS STILL IN HAND. The banked figure alone only moves when
  // the fifteen-second timer fires, so a player tapping steadily watched a
  // frozen number and reasonably concluded they were earning nothing. Counting
  // the pending pile makes it step up on every kill, which is when it is
  // actually earned.
  const earnedSoFar = spentToday + pending;
  const idle = idleTaken ? 0 : idleCoins(turtle, tsMillis(turtle.huntAt));

  return (
    <div className="hunt">
      <div className="tg-arena">
        <Tiger coat="amber" mood={striking ? 'strike' : 'hunt'} size={150}
          equipped={userDoc?.equipped} />
        <div className="tg-foe-name">{foe.name}</div>
        <button className="tg-foe" onClick={onTap} aria-label={`Strike the ${foe.name}`}>
          <span className="tg-foe-icon">{foe.icon}</span>
          {hits.map(h => (
            <span key={h.id} className={`tg-hit ${h.crit ? 'crit' : ''} ${h.fromTap ? 'tap' : ''}`}>
              {n(h.damage)}{h.crit ? '!' : ''}
            </span>
          ))}
          {killPops.map(k => (
            <span key={k.id} className={`tg-coinpop ${k.amount > 0 ? '' : 'capped'}`}>
              {coinText(k.amount > 0 ? `+${n(k.amount)} 🪙` : 'no coins — done for today')}
            </span>
          ))}
        </button>
        <div className="tg-hpbar">
          <div className="tg-hpfill" style={{ width: `${Math.max(0, ((hp ?? max) / max) * 100)}%` }} />
        </div>
        <div className="tg-hp-text">{n(Math.max(0, hp ?? max))} / {n(max)}</div>
        <div className="tg-tapnote">
          Your taps deal {n(tapDamage(turtle, userDoc?.equipped))} damage — they do not pay coins on
          their own. <b>Every kill pays {n(coinsPerKill(turtle))} <Coin />.</b>
        </div>
      </div>

      <div className="tt-panel">
        <div className="tt-row">
          <span className="tt-label">🐯 {turtle.huntName}</span>
          <span className="tt-value">{n(turtle.huntKills || 0)} felled</span>
        </div>
        <div className="tt-row">
          <span className="tt-note">Earned today</span>
          <span className="tt-value">{n(earnedSoFar)} <em>/ {n(budget)}</em></span>
        </div>
        <div className="tg-bar">
          <div className="tg-barfill"
            style={{ width: `${Math.min(100, (earnedSoFar / budget) * 100)}%` }} />
        </div>
        <div className="tt-note">
          {coinText(capped
            ? 'Today’s hunting is done. He keeps fighting, but the coins start again tomorrow.'
            : pending > 0
              ? `${n(pending)} 🪙 earned and still in hand — they go to your balance on their own.`
              : 'Coins land in your balance as you fight. Your turtle earns separately, on his own clock.')}
        </div>
        {(turtle.huntKills || 0) < 25 && view !== 'guide' && (
          <button className="tt-btn" onClick={() => setView('guide')}>
            New to the hunt? Read the guide
          </button>
        )}
      </div>

      {idle > 0 && (
        <div className="tt-panel">
          <div className="tt-row">
            <span className="tt-label">🌙 While you were away</span>
            <span className="tt-value">{n(idle)} <em>/ {n(idleCap(turtle))}</em></span>
          </div>
          <button className="tt-btn tt-primary" disabled={busy} onClick={doCollectIdle}>
            Collect {n(idle)} coins
          </button>
        </div>
      )}

      <div className="hunt-views">
        {[['fight', 'Fight'], ['upgrades', 'Claws'], ['kit', 'Kit'], ['guide', 'Guide']].map(([k, label]) => (
          <button key={k} className={`tt-tab ${view === k ? 'on' : ''}`} onClick={() => setView(k)}>
            {label}
          </button>
        ))}
      </div>

      {/*
        THE GUIDE IS A TAB, not a panel that shows once.
        Everything here used to live on the screen you see before you name him
        — so it was read once, by somebody who had not played yet, and was then
        gone for good. The two things players actually get wrong are both
        further in than that: that he fights on his own, and that the creatures
        grow with him. The second one looks like the game breaking. You rank up
        Power, the very next creature has more health, and the obvious reading
        is that you have just been robbed.
      */}
      {view === 'guide' && (
        <>
          <div className="tt-panel tt-teach">
            <div className="tt-teach-title">How you actually get paid</div>
            <div className="tt-teach-row"><span>💀</span><p>
              <b>Coins come from kills, not from taps.</b> Every creature you put
              down pays {n(coinsPerKill(turtle))} <Coin />. Tapping does damage, which gets
              you there faster — but a tap on its own pays nothing.
            </p></div>
            <div className="tt-teach-row"><span><Coin /></span><p>
              The gold number over a fallen creature is what it paid. It goes to your
              balance a few seconds later, in one lump, which is why the total can lag
              a moment behind the bodies.
            </p></div>
            <div className="tt-teach-row"><span>🛑</span><p>
              Once the day&rsquo;s limit is reached the kills say so instead of paying.
              He keeps hunting; the coins start again tomorrow.
            </p></div>
          </div>

          <div className="tt-panel tt-teach">
            <div className="tt-teach-title">Two clocks, one purse</div>
            <div className="tt-teach-row"><span>🐢</span><p>
              Your turtle earns by being <b>patient</b> — he works while the app is shut.
            </p></div>
            <div className="tt-teach-row"><span>🐯</span><p>
              {turtle.huntName} earns by you being <b>here</b>. The coins land in the same
              balance; this is one game with two halves, not two games.
            </p></div>
            <div className="tt-teach-row"><span>⏳</span><p>
              They do not compete. The best time to hunt is while a long quest is running.
            </p></div>
          </div>

          <div className="tt-panel tt-teach">
            <div className="tt-teach-title">Why the creatures keep growing</div>
            <div className="tt-teach-row"><span>📈</span><p>
              <b>This is deliberate, and it is not you losing ground.</b> Prey scales with
              your claws, so a kill always takes about the same few seconds. What rises is
              what a kill <b>pays</b> — from {n(coinsPerKill({ ...turtle, huntPower: 1, huntSpeed: 1, huntFury: 1 }))} at
              rank 1 to {n(coinsPerKill(turtle))} now.
            </p></div>
            <div className="tt-teach-row"><span>🎯</span><p>
              If kills got faster instead, you would hit the day&rsquo;s ceiling by lunchtime
              and then have nothing to do. Steady is the point.
            </p></div>
          </div>

          <div className="tt-panel tt-teach">
            <div className="tt-teach-title">What each claw actually does</div>
            <div className="tt-teach-row"><span>👆</span><p>
              <b>Power</b> is <em>your</em> tap — {n(tapDamage(turtle, userDoc?.equipped))} a hit. It only pays
              off while you are on this screen.
            </p></div>
            <div className="tt-teach-row"><span>⚔️</span><p>
              <b>Speed</b> is his own swing: {n(swingDamage(turtle))} every{' '}
              {(swingInterval(turtle, userDoc?.equipped) / 1000).toFixed(1)}s, with or without you.
            </p></div>
            <div className="tt-teach-row"><span>💥</span><p>
              <b>Fury</b> opens something up — {Math.round(critChance(turtle, userDoc?.equipped) * 100)}% of hits
              land for {critMult(turtle, userDoc?.equipped).toFixed(1)}×.
            </p></div>
          </div>

          <div className="tt-panel tt-teach">
            <div className="tt-teach-title">The two limits</div>
            <div className="tt-teach-row"><span>🌙</span><p>
              Away from the app he keeps hunting, banking up to <b>{IDLE_CAP_HOURS} hours</b> —
              currently {n(idleCap(turtle))} coins. A week away is not a week of pay, and a
              normal night loses nothing.
            </p></div>
            <div className="tt-teach-row"><span>🩸</span><p>
              He can bring home <b>{n(dailyBudget(turtle))} a day</b>. Past it he fights on
              for nothing and the coins start again tomorrow — the hunt is a good reason to
              open the app, not a second job.
            </p></div>
            <div className="tt-teach-row"><span>🏦</span><p>
              Coins bank every few seconds rather than per kill, so the counter lags a
              moment behind the bodies. Nothing is lost by leaving the tab.
            </p></div>
          </div>
        </>
      )}

      {view === 'kit' && (
        <div className="tt-panel">
          <GearCloset
            animal="tiger"
            inventory={userDoc?.inventory || []}
            equipped={userDoc?.equipped || {}}
            onEquip={equip}
            busy={busy}
            preview={<Tiger coat="amber" mood="idle" size={150} equipped={userDoc?.equipped} />}
          />
        </div>
      )}

      {view === 'upgrades' && (
        <HuntPrestige turtle={turtle} busy={busy} asking={askPrestige}
          onAsk={() => setAskPrestige(true)} onCancel={() => setAskPrestige(false)}
          onConfirm={doHuntPrestige} />
      )}

      {view === 'upgrades' && TRACKS.map(track => {
        const rank = ranks(turtle)[track.id];
        const cost = upgradeCost(rank);
        const maxed = cost === null;
        return (
          <div key={track.id} className="tt-panel">
            <div className="tt-row">
              <span className="tt-label">{track.icon} {track.name}</span>
              <span className="tt-rank">Rank {rank}<em> / {MAX_RANK}</em></span>
            </div>
            <div className="tg-bar">
              <div className="tg-barfill" style={{ width: `${(rank / MAX_RANK) * 100}%` }} />
            </div>
            <div className="tt-note">{track.desc}</div>
            <button className="tt-btn" disabled={busy || maxed || coins < cost}
              onClick={() => doUpgrade(track)}>
              {maxed ? 'Fully upgraded'
                : coinText(coins < cost ? `Needs 🪙 ${n(cost)}`
                : `Upgrade — 🪙 ${n(cost)}`)}
            </button>
          </div>
        );
      })}
    </div>
  );
}

/**
 * THE TIGER'S OWN PRESTIGE LADDER.
 *
 * Shown from the start and greyed until he is ready, exactly as the turtle's
 * is: a reward nobody knows exists is not a reward, and the whole reason this
 * was built is that a maxed tiger had nowhere left to go while the turtle
 * beside him had twenty-five rungs to climb.
 *
 * It confirms IN PLACE. The tycoon's modal belongs to the screen above this
 * one and is not reachable from a tab; more to the point, a button that throws
 * away three maxed claws should say so where you are looking, not in a layer
 * over the top.
 */
function HuntPrestige({ turtle, busy, asking, onAsk, onCancel, onConfirm }) {
  const level = huntPrestigeLevel(turtle);
  const next = nextHuntPrestige(turtle);
  const ready = canHuntPrestige(turtle);
  return (
    <div className="tt-panel tt-prestige">
      <div className="tt-row">
        <span className="tt-label">♾️ Prestige</span>
        <span className="tt-rank">{level}<em> / {MAX_HUNT_PRESTIGE}</em></span>
      </div>
      <div className="tt-note">
        {level > 0
          ? <>He earns <b>{huntPrestigeMult(turtle)}×</b> on every kill and every idle
              hour, forever.</>
          : <>Max all three claws, then send him back to the trees for a permanent
              bonus he keeps.</>}
      </div>
      {next ? (
        <>
          <div className="tt-note">
            Next: all three claws back to rank 1, and <b>{next.mult}×</b> from then on —
            a day worth {n(dailyBudget({ ...turtle, huntPower: MAX_RANK, huntSpeed: MAX_RANK,
              huntFury: MAX_RANK, huntPrestige: next.level }))} <Coin /> once he is maxed again.
          </div>
          {asking ? (
            <>
              <div className="tt-note tt-warn">
                All three claws go back to rank 1. What he has felled and the coins
                you have banked both stay.
              </div>
              <button className="tt-btn tt-prestige-btn" disabled={busy} onClick={onConfirm}>
                Yes — Prestige {next.level}
              </button>
              <button className="tt-btn" disabled={busy} onClick={onCancel}>Not yet</button>
            </>
          ) : (
            <button className="tt-btn tt-prestige-btn" disabled={busy || !ready} onClick={onAsk}>
              {ready ? `Prestige ${next.level}` : 'Needs every claw at rank 10'}
            </button>
          )}
        </>
      ) : (
        <div className="tt-note">The whole ladder climbed. There is nothing above this.</div>
      )}
    </div>
  );
}

/** Naming him, which is the whole of setup — and which only appears once the
 *  turtle has brought a quest home. */
function Waking({ uid, turtle, say }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  // The unlock: ONE FINISHED VOYAGE, which is the whole first loop rather than
  // the first step of it.
  //
  // This used to read `lifetime > 0`, and lifetime moves when the SATCHEL is
  // collected too — so the tiger actually appeared the first time a player
  // tapped Collect, before they had ever sent the turtle anywhere. The screen
  // said "bring your first quest home" and meant it; the code did not. That is
  // the whole reason the gate exists (see this file's header): a new player has
  // a satchel, a quest board, upgrades, milestones, chests, prestige and a
  // wheel to learn, and the tiger is meant to arrive as a reward for having
  // been round that loop once, not as a ninth thing on the pile.
  const ready = (turtle?.voyages || 0) > 0;

  const start = async () => {
    const bad = validateTigerName(name);
    if (bad) { setErr(bad); return; }
    setBusy(true);
    try { await createTiger(uid, name); say('He is awake'); }
    catch (e) { setErr(e?.message || 'Could not do that'); setBusy(false); }
  };

  if (!ready) {
    return (
      <div className="tt-panel tt-teach">
        <div className="tt-teach-title">Something is watching the camp</div>
        <div className="tt-note">
          Bring your first quest home and it will show itself. One thing at a time.
        </div>
      </div>
    );
  }

  return (
    <div className="hunt">
      <div className="tg-arena">
        <Tiger coat="amber" mood="idle" size={170} />
      </div>
      <div className="tt-panel">
        <div className="tt-teach-title">A tiger has come out of the trees</div>
        <input className="tt-input" value={name} maxLength={MAX_NAME_LEN}
          placeholder="Name him" onChange={e => { setName(e.target.value); setErr(null); }} />
        {err && <div className="tt-err">{err}</div>}
        <button className="tt-btn tt-primary" disabled={busy} onClick={start}>
          {busy ? 'Taming…' : 'Take him in'}
        </button>
      </div>
      <div className="tt-panel tt-teach">
        <div className="tt-teach-title">How this half works</div>
        <div className="tt-teach-row"><span>⚔️</span><p>
          He fights on his own, forever — whether the app is open or not. Your turtle
          earns by being <b>patient</b>; the tiger earns by you being <b>here</b>.
        </p></div>
        <div className="tt-teach-row"><span>👆</span><p>
          <b>Tap the creature to hit it yourself.</b> Best done while your turtle is out
          on a long road and there is nothing else to do.
        </p></div>
      </div>
    </div>
  );
}
