import { useState } from 'react';
import './TutorialShell.css';

/**
 * TutorialShell — the frame every interactive tutorial in this app is drawn in.
 *
 * ── WHY THERE IS A SHELL AT ALL ─────────────────────────────────────────────
 *
 * Turtle Warfare and Turtle Traveler each hand-rolled their own scene-stepper,
 * and both are fine. Ten more of them would not be: ten near-identical
 * "N of M / Skip / art / title / body / Next" components is the shape a repo
 * ends up with three subtly different Back buttons and one tutorial that
 * cannot be skipped.
 *
 * The two existing ones are deliberately NOT migrated onto this. They work,
 * they are tested, and rewriting shipped teaching to remove a duplication that
 * no player can see is a trade that only spends risk.
 *
 * ── WHAT IT DOES AND WHAT IT REFUSES TO DO ──────────────────────────────────
 *
 * It owns the step index and nothing else. The scenes are data (a `*Tour.js`
 * file per game), the art is the game's own real components, and any state the
 * tutorial tracks — a hand dealt, a bet placed, a lap driven — belongs to the
 * game's tutorial component, because only it knows what those words mean.
 *
 * ── THE TAKEOVER, WHICH IS THE POINT OF THE WHOLE THING ─────────────────────
 *
 * `takeover` lets a scene replace the entire frame rather than draw inside the
 * art box. That is how a tutorial ends by PLAYING the thing: the real table,
 * full-bleed, exactly as the live game shows it. Warfare established this and
 * its comment says why better than a summary would — a tutorial that teaches a
 * mockup of the raid is a tutorial that has taught nothing. A hand of cards
 * squeezed into a 160px art box is a mockup.
 */
export default function TutorialShell({
  scenes,
  onClose,
  renderArt,
  /** (scene) => boolean — may this scene be left yet? Default: always. */
  ready = () => true,
  /** (scene, { next }) => node | null — replaces the whole frame when returned. */
  takeover = () => null,
  /** (scene) => node | null — drawn between the body and the button. */
  afterBody = () => null,
}) {
  const [i, setI] = useState(0);
  const scene = scenes[i];
  const last = i === scenes.length - 1;
  const next = () => setI(x => Math.min(scenes.length - 1, x + 1));
  const back = () => setI(x => Math.max(0, x - 1));

  const full = takeover(scene, { next });
  if (full) return full;

  const canGo = ready(scene);

  return (
    <div className="tut-wrap">
      <div className="tut">
        <div className="tut-head">
          {/* Back is not in the two older tutorials, and its absence is a real
              annoyance: somebody who taps past the one screen they needed has
              to skip out and start again. It is hidden on the first scene
              rather than disabled, because a permanently dead button is
              furniture that teaches people to ignore buttons. */}
          {i > 0
            ? <button className="tut-back" onClick={back}>‹ Back</button>
            : <span className="tut-back tut-back-empty" aria-hidden="true" />}
          <span className="tut-n">{i + 1} of {scenes.length}</span>
          <button className="tut-skip" onClick={onClose}>Skip</button>
        </div>

        {renderArt && (
          <div className="tut-art">{renderArt(scene)}</div>
        )}

        <div className="tut-title">{scene.title}</div>
        <p className="tut-body">{scene.body}</p>

        {afterBody(scene)}

        {/**
         * A scene with no `action` is one whose own thing has to happen first —
         * place a bet, pick a card, drive the lap. Showing a Next button there
         * would let somebody tap straight past the only part that teaches, and
         * turn the whole tutorial into eight taps of Next.
         */}
        {scene.action && canGo && (
          <button
            className="golf-btn primary tut-go"
            onClick={() => { if (last) { onClose(); return; } next(); }}
          >
            {scene.action}
          </button>
        )}
      </div>
    </div>
  );
}
