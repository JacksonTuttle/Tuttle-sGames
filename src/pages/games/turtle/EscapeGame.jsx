/**
 * EscapeGame — three trials, three lives, one attempt.
 *
 * This file is the SHELL: it owns the lives, which trial you are on, the
 * verdict and the two screens either side. The trials themselves live in
 * ./trials, one file each, and all eleven talk to this through one prop —
 * `onDone(hit)`.
 *
 * ── WHY ELEVEN ──────────────────────────────────────────────────────────────
 *
 * "People are getting way too used to the same pick the lock game." The
 * lockpick was the only thing between a capture and the biggest payout in the
 * turtle game, and a minigame you have solved is a loading screen with a
 * button on it. Three are drawn per capture now, never the same one twice, and
 * WHICH three depends on the road — see escapeTrials.js for the bands and why
 * they are read off `risk` rather than a list of road ids.
 *
 * NONE OF THIS MOVES A COIN. Every trial still ends in the same "did you
 * fumble it" the grade has always been computed from, so escapeReward,
 * ESCAPE_GRADE and every rules ceiling are untouched.
 *
 * WHAT THE TRIALS HAVE IN COMMON, and it is worth stating because it is the
 * thing a twelfth would have to honour: each one is playable one-handed, each
 * ends in under about five seconds, each judges on PRESS rather than release
 * where timing is involved, and each lays its puzzle out ONCE up front — a
 * target regenerated between being drawn and being judged scores the player
 * against something they were never shown.
 */
import { useState, useEffect, useRef, useCallback } from 'react';
import Turtle from '../../../components/Turtle';
import {
  ESCAPE_LOCKS, ESCAPE_LIVES, ESCAPE_MULT, escapeReward, ranks, tierById,
} from '../../../utils/turtle/turtle';
import { pickTrials, trialById } from '../../../utils/turtle/escapeTrials';
import Trial from './trials';
import './TurtleTycoon.css';
import { num as n } from '../../../utils/format';


import Coin from '../../../components/Coin';
export default function EscapeGame({ turtle, onFinish, onGiveUp, equipped }) {
  const tier = tierById(turtle?.quest?.tier);
  const shell = ranks(turtle).shell;

  const [lock, setLock] = useState(0);        // which trial we are on
  const [misses, setMisses] = useState(0);
  const [flash, setFlash] = useState(null);   // 'hit' | 'miss', for the shake
  const [done, setDone] = useState(null);     // 'free' | 'lost'

  /**
   * THE THREE TRIALS, DRAWN ONCE, IN A LAZY INITIALISER.
   *
   * The same rule every trial follows internally, for the same reason: a draw
   * made during render is free to be re-run whenever React likes, and a
   * rescue that swapped its second trial half way through would be a game
   * changing the question after the player had started answering it.
   *
   * Read off the road's `risk`, so a harder road deals harder trials.
   */
  const [trials] = useState(() =>
    pickTrials(tier?.risk, [Math.random(), Math.random(), Math.random()]));
  const trial = trialById(trials[Math.min(lock, trials.length - 1)]);

  /**
   * ONE VERDICT PER TRIAL, AND THE LATCH THAT MAKES IT ONE.
   *
   * Eleven trials means eleven chances to report twice - a timer that fires as
   * a tap lands, a pointer event followed by its click. Each trial guards its
   * own, and this guards them all: a second verdict for a lock that has
   * already been judged is dropped here, where there is one place to look for
   * it rather than eleven.
   */
  const judged = useRef(-1);
  useEffect(() => { judged.current = -1; }, [lock, misses]);

  const onDone = useCallback((hit) => {
    if (done || judged.current === lock) return;
    judged.current = lock;
    setFlash(hit ? 'hit' : 'miss');
    setTimeout(() => setFlash(null), 260);
    if (hit) {
      const next = lock + 1;
      if (next >= ESCAPE_LOCKS) { setDone('free'); onFinish(misses); }
      else setLock(next);
      return;
    }
    const m = misses + 1;
    setMisses(m);
    // A miss costs a life and the SAME trial comes round again, freshly dealt
    // - which is what it has always done, and what the `key` below makes true
    // for a trial that holds its own puzzle in state.
    if (m >= ESCAPE_LIVES) { setDone('lost'); onFinish(null); }
  }, [done, lock, misses, onFinish]);

  if (done) {
    const freed = done === 'free';
    return (
      <div className="tt-escape">
        <Turtle color={turtle.color} pattern={turtle.pattern}
          mood={freed ? 'happy' : 'sad'} size={150} gear="plain" />
        <div className={`tt-modal-title ${freed ? 'good' : 'bad'}`}>
          {freed ? 'He is free!' : 'They kept him'}
        </div>
        {freed ? (
          <>
            <div className="tt-modal-coins">+{n(escapeReward(tier, turtle, misses))} <Coin /></div>
            <div className="tt-modal-sub">
              {misses === 0
                ? `A clean escape — the full ${ESCAPE_MULT[tier.id]}× on everything he was carrying.`
                : `${misses === 1 ? 'One slip' : 'Two slips'}, but he made it out with far more than the haul.`}
            </div>
          </>
        ) : (
          <div className="tt-modal-sub">
            The whole haul is gone, but he is home and unharmed. A better Shell means
            fewer captures and a wider gap to aim at when one happens.
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={`tt-escape ${flash ? `tt-flash-${flash}` : ''}`}>
      <div className="tt-escape-head">
        <div className="tt-modal-title bad">{turtle.name} has been taken!</div>
        <div className="tt-modal-sub">
          Trappers on the {tier.name}. Spring all {ESCAPE_LOCKS} locks and everything he
          is carrying pays <b>{ESCAPE_MULT[tier.id]}×</b> — up to{' '}
          <b>{n(escapeReward(tier, turtle, 0))} coins</b>.
        </div>
      </div>

      <div className="tt-escape-meta">
        <span>{trial.name} — {lock + 1} / {ESCAPE_LOCKS}</span>
        <span className="tt-lives">
          {Array.from({ length: ESCAPE_LIVES }, (_, i) => (
            <b key={i} className={i < ESCAPE_LIVES - misses ? 'on' : ''}>♥</b>
          ))}
        </span>
      </div>

      <div className="tt-trial-blurb">{trial.blurb}</div>

      {/* KEYED ON THE TRIAL AND THE MISS COUNT. Each trial holds its own
          puzzle in state so it cannot be moved under the player mid-attempt -
          which also means a retry after a miss has to REMOUNT it, or the
          second go would be the first one's board with the clock already run
          down. The key is what deals a fresh one. */}
      <Trial
        id={trial.id}
        key={`${trial.id}-${lock}-${misses}`}
        hardness={trial.hardness}
        ctx={{ shell, equipped, lockScale: tier?.lockScale, lockIndex: lock }}
        onDone={onDone}
      />

      <button className="tt-btn tt-give-up" onClick={onGiveUp}>
        Give up — he comes home with nothing
      </button>
    </div>
  );
}
