/**
 * TurtleTutorial — the whole game, played through in five minutes.
 *
 * The coach bar on the main screen teaches the first loop by pointing at real
 * controls, and it does that job well. What it cannot do is teach the parts of
 * the game that take DAYS to reach: a capture needs a finished quest and an
 * unlucky roll, a battle needs somebody else's turtle on the road at the same
 * moment, prestige needs ten million coins of upgrades. Most players would
 * meet those for the first time with real coins on the line and no idea what
 * they were looking at.
 *
 * So this is a sandbox. It runs on a turtle held in local state and it NEVER
 * WRITES ANYTHING — no Firestore, no coins, no rules, no risk. Which is what
 * makes it safe to be generous with: the quest finishes instantly, the capture
 * is guaranteed, the battle always happens, and none of it costs or pays a
 * thing.
 *
 * THE MINIGAMES ARE THE REAL ONES. EscapeGame and SpinWheel are the same
 * components the live screen uses, handed a pretend turtle. A tutorial that
 * teaches a mockup of the lockpick is a tutorial that has taught nothing — the
 * first real capture would still be the first time anybody had played it.
 *
 * Scenes are data rather than a chain of conditionals, so a test can walk every
 * one of them. A scene nobody can reach is the same bug this file exists to
 * prevent, one level up.
 */
import { useState, useEffect, useRef } from 'react';
import Turtle from '../../../components/Turtle';
import Tiger from '../../../components/Tiger';
import EscapeGame from './EscapeGame';
import SpinWheel from './SpinWheel';
import { spinWheel } from '../../../utils/turtle/turtleSpin';
import {
  knownTiers, ESCAPE_MULT, TRACKS, SHELL_COLORS,
} from '../../../utils/turtle/turtle';
import {
  TRACKS as HUNT_TRACKS, MAX_DAILY, IDLE_CAP_HOURS,
  creatureHp, tapDamage, swingDamage, swingInterval, foeAt,
} from '../../../utils/turtle/tiger';
import { SCENES, ready } from '../../../utils/turtle/turtleTour';
import './TurtleTycoon.css';
// The hunt scenes borrow the real arena's styling, so the tutorial has to
// carry its stylesheet too — the demo is the live layout, not a mock of it.
import './Hunt.css';
import { num as n } from '../../../utils/format';


import Coin from '../../../components/Coin';
/** The pretend turtle. Ranks high enough that the numbers on screen look like
 *  a real turtle's rather than a beginner's rounding errors. */
const DEMO = {
  name: 'Shelly', color: 'moss', pattern: 'plates',
  fortune: 4, speed: 3, shell: 4, satchel: 3,
  // The tiger lives on the same document as the turtle — one game, one doc.
  // Ranked mid-way so his numbers read like a real hunt rather than a cub's.
  huntName: 'Rajah', huntPower: 4, huntSpeed: 4, huntFury: 3, huntKills: 0,
  quest: { tier: 'day', ms: 6 * 3600000, startedAt: { toMillis: () => Date.now() - 7 * 3600000 } },
};

export default function TurtleTutorial({ onClose }) {
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState(null);      // the quest tier they chose
  const [escaped, setEscaped] = useState(null);
  const [spin, setSpin] = useState(null);
  const [spinning, setSpinning] = useState(false);
  const [fought, setFought] = useState(false);
  const [felled, setFelled] = useState(false);

  const scene = SCENES[i];
  const next = () => setI(x => Math.min(SCENES.length - 1, x + 1));
  const last = i === SCENES.length - 1;

  return (
    <div className="tt-tut-wrap">
      <div className="tt-tut">
        <div className="tt-tut-head">
          <span className="tt-tut-n">{i + 1} of {SCENES.length}</span>
          <button className="tt-tut-skip" onClick={onClose}>Skip</button>
        </div>

        <div className="tt-tut-art">
          <Art
            scene={scene} picked={picked} escaped={escaped} fought={fought}
            spin={spin} spinning={spinning} felled={felled}
            onFelled={() => setFelled(true)}
            onPick={(tier) => { setPicked(tier); next(); }}
            // Wrapped in an object because EscapeGame reports a LOSS as
            // onFinish(null) — and a bare null read as "not finished yet",
            // which left a player who lost the lockpick with no way forward.
            onEscape={(misses) => setEscaped({ misses })}
            onSpin={() => {
              const prize = spinWheel();
              setSpin(prize);
              setSpinning(true);
            }}
            onSpun={() => { setSpinning(false); }}
          />
        </div>

        <div className="tt-tut-title">{scene.title}</div>
        <p className="tt-tut-body">{scene.body}</p>

        {scene.id === 'escape' && escaped && (
          <div className="tt-tut-result">
            {escaped.misses !== null && escaped.misses < 3
              ? <>Out, with {3 - escaped.misses} {3 - escaped.misses === 1 ? 'life' : 'lives'} to
                  spare — that pays <b>{ESCAPE_MULT[picked?.id || 'day']}× the haul</b>.</>
              : <>They kept him this time. He comes home safe and empty-handed — nothing else is touched.</>}
          </div>
        )}
        {scene.id === 'wheel' && spin && !spinning && (
          <div className="tt-tut-result"><b>{spin.hours} hours</b> off his trip.</div>
        )}

        {scene.action && ready(scene, { escaped, spin, spinning, felled }) && (
          <button
            className="tt-btn tt-primary tt-tut-go"
            onClick={() => {
              if (scene.id === 'battle') { setFought(true); }
              if (last) { onClose(); return; }
              next();
            }}
          >
            {scene.action}
          </button>
        )}
      </div>
    </div>
  );
}

/** What sits above the words. Each scene shows the thing it is talking about,
 *  because a tutorial that describes a quest board without showing one is a
 *  page of text. */
function Art({ scene, picked, escaped, fought, spin, spinning, felled,
  onPick, onEscape, onSpin, onSpun, onFelled }) {
  if (scene.art === 'hunt') return <HuntDemo felled={felled} onFelled={onFelled} />;

  if (scene.art === 'claws') {
    return (
      <div className="tt-tut-tracks">
        {HUNT_TRACKS.map(t => (
          <div key={t.id} className="tt-tut-track">
            <span>{t.icon}</span>
            <div>
              <b>{t.name}</b>
              <div className="tt-note">{t.desc}</div>
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (scene.art === 'hunt-limits') {
    return (
      <div className="tt-tut-satchel">
        <Tiger coat="amber" mood="idle" size={120} />
        <div className="tt-row">
          <span className="tt-label">🌙 While you were away</span>
          <span className="tt-value">up to {IDLE_CAP_HOURS}h</span>
        </div>
        <div className="tt-row">
          <span className="tt-label">🩸 Hunted today</span>
          <span className="tt-value">{n(MAX_DAILY * 0.4)} <em>/ {n(MAX_DAILY)}</em></span>
        </div>
        <div className="tt-bar-demo"><div style={{ width: '40%' }} /></div>
      </div>
    );
  }

  if (scene.art === 'escape') {
    if (escaped) {
      const freed = escaped.misses !== null && escaped.misses < 3;
      return <Turtle color={DEMO.color} pattern={DEMO.pattern}
        mood={freed ? 'happy' : 'sad'} size={130} />;
    }
    return (
      <EscapeGame
        turtle={{ ...DEMO, quest: { ...DEMO.quest, tier: picked?.id || 'day', captured: true } }}
        onFinish={onEscape}
        onGiveUp={() => onEscape(3)}
      />
    );
  }

  if (scene.art === 'board') {
    return (
      <div className="tt-tut-board">
        {/* THE ROADS A NEW PLAYER CAN ACTUALLY TAKE, not the first three in the
            catalogue. Most of the board has to be FOUND, and half of the roads
            near the top of the list are findable ones - so slicing QUEST_TIERS
            put a quest in the walkthrough that the player would then not see
            on their own board, in the one place whose whole job is to teach
            them what the board is. knownTiers({}) is the starting set by
            definition, which is the same source the real board reads. */}
        {knownTiers({}).slice(0, 3).map(tier => (
          <button key={tier.id} className="tt-tut-tier" onClick={() => onPick(tier)}>
            <span className="tt-quest-icon">{tier.icon}</span>
            <div>
              <div className="tt-quest-name">{tier.name}</div>
              <div className="tt-quest-stats">
                <span>⏱ {tier.hours}h</span>
                <span><Coin /> {n(tier.haul * 4)}</span>
                <span className="tt-risk">⚠ {Math.round(tier.risk * 18)}%</span>
              </div>
            </div>
          </button>
        ))}
      </div>
    );
  }

  if (scene.art === 'wheel') {
    return (
      <div className="tt-tut-wheel">
        <SpinWheel result={spin} spinning={spinning} onSettled={onSpun} />
        <button className="tt-btn tt-primary" disabled={spinning || !!spin} onClick={onSpin}>
          {spinning ? 'Spinning…' : spin ? 'Nice' : 'Spin'}
        </button>
      </div>
    );
  }

  if (scene.art === 'satchel') {
    return (
      <div className="tt-tut-satchel">
        <Turtle color={DEMO.color} pattern={DEMO.pattern} mood="idle" size={120} />
        <div className="tt-row">
          <span className="tt-label">🎒 Satchel</span>
          <span className="tt-value">1,240 <em>/ 1,400</em></span>
        </div>
        <div className="tt-bar-demo"><div style={{ width: '88%' }} /></div>
      </div>
    );
  }

  if (scene.art === 'battle') {
    return (
      <div className="tt-tut-battle">
        <Turtle color={DEMO.color} pattern={DEMO.pattern} mood={fought ? 'happy' : 'walking'} size={100} />
        <span className="tt-vs">vs</span>
        <Turtle color="midnight" pattern="rings" mood={fought ? 'sad' : 'walking'} size={100} />
        {fought && <div className="tt-tut-result">Shelly won — and took 3,100 coins off him.</div>}
      </div>
    );
  }

  if (scene.art === 'tracks') {
    return (
      <div className="tt-tut-tracks">
        {TRACKS.map(t => (
          <div key={t.id} className="tt-tut-track">
            <span>{t.icon}</span>
            <div>
              <b>{t.name}</b>
              <div className="tt-note">{t.desc}</div>
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (scene.art === 'rewards') {
    return (
      <div className="tt-tut-rewards">
        <div className="tt-miles-row">🏅 🏅 🏅 · ·</div>
        <div className="tt-tut-swatches">
          {[...SHELL_COLORS.slice(0, 3), { id: 'gilded', shell: '#8a6b1f' },
            { id: 'ember', shell: '#8c2f24' }, { id: 'frost', shell: '#7d97ad' }].map(c => (
            <span key={c.id} className="tt-swatch" style={{ background: c.shell }} />
          ))}
        </div>
        <div className="tt-note">Five landmarks, nine rare looks.</div>
      </div>
    );
  }

  return (
    <Turtle color={DEMO.color} pattern={DEMO.pattern}
      mood={scene.mood || 'idle'} size={150} gear="goggles" />
  );
}

/**
 * A real kill, on a pretend tiger.
 *
 * The hunt was folded into the tycoon after this tutorial was written, so for
 * a while the game's entire active half was taught by one panel that vanished
 * the moment you named him. Describing it does not work: the thing people miss
 * is that HE SWINGS ON HIS OWN, and a paragraph saying so reads like flavour
 * text. Watching his hits land in between yours does not.
 *
 * So the numbers here are the real ones — the same damage, the same swing
 * interval, the same creature — on a tiger held in local state that is never
 * written anywhere. Roughly two seconds of tapping, which is about what a real
 * kill takes.
 */
function HuntDemo({ felled, onFelled }) {
  const max = creatureHp(DEMO);
  const foe = foeAt(0);
  const [hp, setHp] = useState(max);
  const [hits, setHits] = useState([]);
  const idRef = useRef(0);
  const toldRef = useRef(false);

  const land = (damage, fromTap) => {
    idRef.current += 1;
    const id = idRef.current;
    setHits(h => [...h.slice(-4), { id, damage, fromTap }]);
    setHp(v => Math.max(0, v - damage));
  };

  // His own swings. The entire point of the scene.
  useEffect(() => {
    if (felled) return undefined;
    const t = setInterval(() => land(swingDamage(DEMO), false), swingInterval(DEMO));
    return () => clearInterval(t);
  }, [felled]);

  // Reported once. The parent unlocks the Next button on it, and telling it
  // twice would be harmless today and a bug the first time it is not.
  useEffect(() => {
    if (hp <= 0 && !toldRef.current) { toldRef.current = true; onFelled(); }
  }, [hp, onFelled]);

  if (felled) {
    return (
      <div className="tg-arena">
        <Tiger coat="amber" mood="strike" size={130} />
        <div className="tt-tut-result">
          Down. Coins bank themselves as you fight — into the same purse your
          turtle fills.
        </div>
      </div>
    );
  }

  return (
    <div className="tg-arena">
      <Tiger coat="amber" mood="hunt" size={110} />
      <div className="tg-foe-name">{foe.name}</div>
      <button className="tg-foe" onClick={() => land(tapDamage(DEMO), true)}
        aria-label={`Strike the ${foe.name}`}>
        <span className="tg-foe-icon">{foe.icon}</span>
        {hits.map(h => (
          <span key={h.id} className={`tg-hit ${h.fromTap ? 'tap' : ''}`}>{n(h.damage)}</span>
        ))}
      </button>
      <div className="tg-hpbar">
        <div className="tg-hpfill" style={{ width: `${(hp / max) * 100}%` }} />
      </div>
      <div className="tg-tapnote">Tap it — your own hits land for {n(tapDamage(DEMO))}.</div>
    </div>
  );
}
