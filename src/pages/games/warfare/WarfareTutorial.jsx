/**
 * WarfareTutorial — the whole of Turtle Warfare, in about five minutes.
 *
 * Warfare is the hardest game here to arrive at cold. Everything that matters
 * happens while you are not looking: the treasury fills in the background, the
 * defences fight on their own, and the first raid most people see is one that
 * already happened to them. Reading the rules card does not fix that, because
 * the frightening part is not a rule — it is not knowing what a raid can cost
 * you.
 *
 * So this is a sandbox. It runs entirely on local state and NEVER WRITES
 * ANYTHING — no base, no coins, no Firestore, no rules. Which is what makes it
 * safe to be generous with: the army is free, the target is real, and losing
 * costs nothing at all.
 *
 * THE RAID IS THE REAL RAID. RaidScreen is the same component the live game
 * uses, running the same sim from raid.js, against a base from the same
 * generator that makes the daily opponents. A tutorial that teaches a mockup of
 * the raid would leave the first real one still being the first one.
 *
 * Scenes are data — see warfareTour.js — so a test can walk every one of them.
 */
import { useState } from 'react';
import BaseGrid from './BaseGrid';
import RaidScreen from './RaidScreen';
import { SCENES, ready } from '../../../utils/warfare/warfareTour';
import { makeAiBase } from '../../../utils/warfare/aiBases';
import {
  BUILDINGS, vaultCap, ratePerHour, LOOT_SHARE, SHIELD_MS, layoutOf, campSpace,
} from '../../../utils/warfare/base';
import { TROOPS } from '../../../utils/warfare/raid';
import '../turtle/TurtleTycoon.css';
import './css/Warfare.css';
import { num as n } from '../../../utils/format';


/**
 * The base being taught on, and the base being raided.
 *
 * Both come from the real generator rather than being drawn by hand, so what a
 * player is shown is a base the game could actually deal them. The demo one is
 * a middling base so the numbers read like somebody's, and the target is an
 * EASY one — a first raid that ends 0% is a first raid that teaches despair.
 */
const DEMO = makeAiBase(20260821, 'medium', 6);
const TARGET = makeAiBase(19260514, 'easy', 5);

/**
 * Troop levels are 1, because a new player's are. A tutorial fought with
 * upgraded troops teaches numbers nobody will see again for a week.
 *
 * There is no fixed army here on purpose: THE RAID USES WHAT THE PLAYER
 * PICKED. It used to send a hand-written twelve-and-six whatever they chose,
 * which makes the choosing scene a lie — it asks somebody to make a decision
 * and then quietly overrules it, which is worse than not asking.
 */
const LEVELS = { grunt: 1, scout: 1 };

export default function WarfareTutorial({ onClose }) {
  const [i, setI] = useState(0);
  const [army, setArmy] = useState({});
  const [raided, setRaided] = useState(false);
  const [result, setResult] = useState(null);

  const scene = SCENES[i];
  const last = i === SCENES.length - 1;
  const next = () => setI(x => Math.min(SCENES.length - 1, x + 1));

  /**
   * The raid takes the whole screen, exactly as it does in the live game.
   * Squeezing it into the tutorial's art box would teach a raid nobody will
   * ever see — the real one is full-bleed, two minutes, and the whole point.
   */
  if (scene.id === 'raid' && !raided) {
    return (
      <RaidScreen
        target={TARGET}
        army={army}
        levels={LEVELS}
        onDone={(r) => { setResult(r); setRaided(true); }}
        onQuit={() => { setRaided(true); }}
      />
    );
  }

  return (
    <div className="tt-tut-wrap">
      <div className="tt-tut">
        <div className="tt-tut-head">
          <span className="tt-tut-n">{i + 1} of {SCENES.length}</span>
          <button className="tt-tut-skip" onClick={onClose}>Skip</button>
        </div>

        <div className="tt-tut-art">
          <Art scene={scene} army={army} result={result} onPick={setArmy} />
        </div>

        <div className="tt-tut-title">{scene.title}</div>
        <p className="tt-tut-body">{scene.body}</p>

        {scene.id === 'raid' && raided && (
          <div className="tt-tut-result">
            {result
              ? <>You broke <b>{Math.round((result.destruction || 0) * 100)}%</b> of it
                  {result.stars ? <> — {result.stars} star{result.stars === 1 ? '' : 's'}</> : null}.
                  Against a real base that would have paid you a share of their treasury.</>
              : <>Walked away — which is allowed, and costs the troops you spent either way.</>}
          </div>
        )}

        {scene.action && ready(scene, { army, raided }) && (
          <button
            className="tt-btn tt-primary tt-tut-go"
            onClick={() => { if (last) { onClose(); return; } next(); }}
          >
            {scene.action}
          </button>
        )}

        {/* The two scenes that ask for something get their own button, because
            what moves them on is not "Next" — it is having done the thing. */}
        {scene.id === 'army' && ready(scene, { army, raided }) && (
          <button className="tt-btn tt-primary tt-tut-go" onClick={next}>
            Send them in
          </button>
        )}
        {scene.id === 'raid' && raided && (
          <button className="tt-btn tt-primary tt-tut-go" onClick={next}>
            What happens to my base?
          </button>
        )}
      </div>
    </div>
  );
}

/** What is drawn above the words. */
function Art({ scene, army, result, onPick }) {
  const layout = layoutOf(DEMO);

  if (scene.art === 'base' || scene.art === 'hq') {
    return (
      <BaseGrid
        layout={layout}
        showRanges={scene.art === 'hq'}
        label={scene.art === 'hq' ? 'Headquarters level 6' : 'A base like yours'}
      />
    );
  }

  if (scene.art === 'vault') {
    const cap = vaultCap(DEMO);
    return (
      <div className="tt-panel wf-tut-panel">
        <div className="tt-row"><span>🏦 Treasury</span><b>{n(cap)}</b></div>
        <div className="tt-bar"><div className="tt-bar-fill" style={{ width: '100%' }} /></div>
        <div className="tt-note">Full — and a full treasury has stopped earning.</div>
        <div className="tt-row" style={{ marginTop: 8 }}>
          <span>⛏️ Mines</span><b>{n(ratePerHour(DEMO))} an hour</b>
        </div>
      </div>
    );
  }

  if (scene.art === 'stake') {
    const cap = vaultCap(DEMO);
    return (
      <div className="tt-panel wf-tut-panel">
        <div className="tt-row"><span>In the treasury</span><b>{n(cap)}</b></div>
        <div className="tt-row">
          <span>The most a raid can take</span>
          <b style={{ color: '#f87171' }}>{n(cap * LOOT_SHARE)}</b>
        </div>
        <div className="tt-row">
          <span>Your coins everywhere else</span>
          <b style={{ color: '#4ade80' }}>Untouchable</b>
        </div>
      </div>
    );
  }

  if (scene.art === 'shield') {
    return (
      <div className="tt-panel wf-tut-panel" style={{ textAlign: 'center' }}>
        <div style={{ fontSize: '2.6rem' }}>🛡️</div>
        <div className="tt-row" style={{ justifyContent: 'center' }}>
          <b>{Math.round(SHIELD_MS / 3600000)} hours</b>
        </div>
        <div className="tt-note">Nobody can raid you at all while it is up.</div>
      </div>
    );
  }

  if (scene.art === 'army') {
    const space = campSpace(DEMO);
    const used = Object.entries(army).reduce(
      (sum, [id, count]) => sum + count * (TROOPS[id]?.housing || 1), 0);
    // A camp is a hard limit in the real game, so it is one here. Adding is
    // capped rather than warned about, because the live screen caps it too.
    const room = Math.max(0, Math.min(4, space - used));
    return (
      <div className="tt-panel wf-tut-panel">
        <div className="tt-row">
          {/* campSpace, NOT ARMY_SPACE — the latter is the whole per-level
              ladder, and printing it put a forty-digit number on screen where
              the camp size should be. The tests read the buttons and never
              looked at this line; a screenshot did. */}
          <span>Camp</span><b>{used} / {space}</b>
        </div>
        <div className="wf-tut-troops">
          {['grunt', 'scout'].map((id) => (
            <button
              key={id}
              className={`tt-btn ${army[id] ? 'tt-primary' : ''}`}
              disabled={room === 0}
              onClick={() => onPick({ ...army, [id]: (army[id] || 0) + room })}
            >
              {TROOPS[id].icon} {TROOPS[id].name} +{room}
            </button>
          ))}
        </div>
        <div className="tt-note">{TROOPS.grunt.desc}</div>
      </div>
    );
  }

  if (scene.art === 'result') {
    return (
      <div className="tt-panel wf-tut-panel" style={{ textAlign: 'center' }}>
        <div style={{ fontSize: '2.6rem' }}>
          {result && result.destruction >= 0.5 ? '🏆' : '⚔️'}
        </div>
        <div className="tt-note">
          {BUILDINGS.outpost.name} first, then mines, then whatever keeps people off them.
        </div>
      </div>
    );
  }

  return <BaseGrid layout={layout} label="A base like yours" />;
}
