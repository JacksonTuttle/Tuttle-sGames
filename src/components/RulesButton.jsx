/**
 * RulesButton — a small "?" button that opens the game's rules in a scrollable
 * overlay, so players can re-read how to play without leaving the game.
 *
 * Self-contained styling (inline) so it drops into any game's header
 * regardless of which game CSS is loaded.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

const btnStyle = {
  width: 30, height: 30, borderRadius: '50%', flexShrink: 0,
  background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.25)',
  color: 'rgba(255,255,255,0.85)', fontSize: '0.95rem', fontWeight: 700,
  cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
  lineHeight: 1, padding: 0,
};

const overlayStyle = {
  position: 'fixed', inset: 0, zIndex: 2000,
  background: 'rgba(0,0,0,0.78)', display: 'flex',
  alignItems: 'center', justifyContent: 'center', padding: 16,
};

const modalStyle = {
  background: '#131c2b', border: '1px solid rgba(255,255,255,0.12)',
  borderRadius: 16, width: '100%', maxWidth: 440, maxHeight: '82vh',
  display: 'flex', flexDirection: 'column', overflow: 'hidden',
};

const headerStyle = {
  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
  padding: '14px 18px', borderBottom: '1px solid rgba(255,255,255,0.08)',
};

const walkBtnStyle = {
  width: '100%', margin: '14px 0 4px', padding: '11px 14px',
  borderRadius: 10, border: '1px solid rgba(74,222,128,0.35)',
  background: 'rgba(74,222,128,0.15)', color: '#bbf7d0',
  fontSize: '0.9rem', fontWeight: 800, cursor: 'pointer',
};

/**
 * @param {{
 *   title?: string,
 *   children?: import('react').ReactNode,
 *   tutorial?: import('react').ComponentType<{ onClose: () => void }>,
 * }} props
 *
 * ── WHY THE TUTORIAL HANGS OFF THIS BUTTON ──────────────────────────────────
 *
 * Every game in the app already mounts a RulesButton, so passing a `tutorial`
 * here puts "Walk me through it" into all of them at once, in the place people
 * already go when they do not know what they are doing. The alternative was a
 * second button in fifteen game headers, and a game header at 390px has no room
 * for a second button.
 *
 * THE RULES OVERLAY CLOSES BEFORE THE TUTORIAL OPENS. Two stacked full-screen
 * modals with two different Close buttons is a trap — people close the top one,
 * find themselves still in a modal, and conclude the app is stuck.
 */
/**
 * ── THE FIRST-VISIT OFFER ───────────────────────────────────────────────────
 *
 * A tutorial nobody knows about is a tutorial nobody does, and "Walk me through
 * it" is behind a "?" that people only tap once they are already lost. So the
 * first time somebody opens a game they have never opened, it offers.
 *
 * ONCE, AND NEVER AGAIN. The flag is written the moment the offer is SHOWN, not
 * when it is answered — somebody who backs out of the screen has still seen it,
 * and an offer that reappears because you did not tap the right button is an
 * advert.
 *
 * localStorage, not Firestore, and that is a deliberate trade rather than
 * laziness. Firestore would cost a read on every game open, a write, a rules
 * clause and a field on users/{uid} — which sits at the 1000-expression cap —
 * to remember something whose only consequence is one prompt. The cost of being
 * wrong is that a new phone offers a tutorial once to somebody who has already
 * seen it, which is close to no cost at all.
 */
const seenKey = (game) => `tg.tutorialSeen.${game}`;

function markSeen(game) {
  try { localStorage.setItem(seenKey(game), '1'); } catch { /* private mode */ }
}

function alreadySeen(game) {
  // A THROW HERE MUST NOT BREAK THE GAME. Safari in private mode throws on
  // localStorage access rather than returning null, and a game screen that
  // white-screens because it could not remember a tutorial prompt would be a
  // spectacularly bad trade. Unreadable means "assume seen", so the failure
  // mode is a missing prompt rather than a broken game or a prompt every time.
  try { return localStorage.getItem(seenKey(game)) === '1'; } catch { return true; }
}

/**
 * ANCHORED UNDER THE "?" BUTTON, NOT PINNED TO THE BOTTOM OF THE SCREEN.
 *
 * It used to be a fixed bar across the bottom. On every card game that put
 * it over the player's OWN HAND: at 390x844 the bar sat at y=774-832 and
 * Five Crowns' hand at 758-836, so 58 of the hand's 78 pixels were covered
 * on a first visit - while the screen said "Tap 2 of your cards to peek at
 * them". Those boards are fixed-height, so the body padding that had solved
 * Grand Prix's "Start Race" case could not scroll the cards clear. And every
 * stranger is a first-timer, so every stranger got it.
 *
 * The "?" this button draws is in every game's header, top right, so a
 * bubble hanging off it lands over the top of the board - a score strip, an
 * opponent's face-down cards - and never over the thing the player is about
 * to touch. Absolute, inside a relative wrapper around the button, so it
 * follows the header wherever a game puts it. Right-aligned to the button
 * and no wider than the viewport minus the gutters, so a narrow phone never
 * pushes it off the left edge.
 */
const offerWrapStyle = { position: 'relative', display: 'inline-block' };
/**
 * FIXED, FULL WIDTH, AND THE TOP IS MEASURED, not absolute-right-of-the-button:
 * the first anchored version right-aligned a 300px bubble to the "?", and
 * Grand Prix puts its "?" straight after the title rather than at the right
 * edge, so the bubble hung 12px off the LEFT of the screen with its border
 * cut. A gutter on both sides cannot be expressed relative to a button
 * whose position varies per game, so the bubble spans the viewport minus
 * the gutters and only its `top` comes from the button - set in a layout
 * effect from the wrapper's rect, straight onto the element, which is the
 * one measurement this needs and costs no render.
 */
const offerStyle = {
  position: 'fixed', left: 12, right: 12, top: 72,
  zIndex: 1400,
  display: 'flex', alignItems: 'center', gap: 10,
  padding: '10px 12px', borderRadius: 12,
  background: 'rgba(12,32,42,0.96)', border: '1px solid rgba(74,222,128,0.35)',
  boxShadow: '0 10px 30px rgba(0,0,0,0.45)',
  textAlign: 'left',
};

export default function RulesButton({
  title = 'How to Play', children, tutorial: Tutorial, gameKey,
}) {
  const [open, setOpen] = useState(false);
  const [walking, setWalking] = useState(false);
  /**
   * Decided in the initialiser rather than in an effect, and the effect only
   * WRITES. The obvious version — an effect that reads localStorage and then
   * calls setOffering(true) — is `react-hooks/set-state-in-effect`, which is
   * almost the whole of this repo's remaining lint baseline and not a category
   * worth growing for a prompt. Reading storage to decide initial state is what
   * a lazy initialiser is for; marking it seen is the side effect, and side
   * effects go in effects.
   */
  const [offering, setOffering] = useState(
    () => !!gameKey && !!Tutorial && !alreadySeen(gameKey),
  );
  useEffect(() => { if (offering) markSeen(gameKey); }, [offering, gameKey]);

  // (The body padding that used to reserve room under a bottom bar is gone
  // with the bottom bar - see offerStyle. Grand Prix's "Start Race" is no
  // longer under anything.)
  const wrapRef = useRef(null);
  const offerRef = useRef(null);
  useLayoutEffect(() => {
    if (!offering || !wrapRef.current || !offerRef.current) return;
    const r = wrapRef.current.getBoundingClientRect();
    offerRef.current.style.top = `${Math.round(r.bottom + 8)}px`;
  }, [offering]);

  if (walking && Tutorial) return <Tutorial onClose={() => setWalking(false)} />;

  return (
    <span style={offerWrapStyle} ref={wrapRef}>
      <button style={btnStyle} onClick={() => setOpen(true)} title="How to play" aria-label="How to play">?</button>

      {/* A BUBBLE, NOT A MODAL. The player has just arrived at a game they
          chose to open; blocking the screen to ask whether they would like a
          lesson is the behaviour of a thing people learn to dismiss without
          reading. This hangs off the "?" it belongs to, over nothing the
          player is about to touch, and both buttons make it go away for good. */}
      {offering && (
        <div style={offerStyle} data-testid="tutorial-offer" ref={offerRef}>
          <span style={{ flex: 1, fontSize: '0.82rem', color: '#dbeafe' }}>
            First time here? Have a quick walk-through.
          </span>
          <button
            style={{ ...walkBtnStyle, width: 'auto', margin: 0, padding: '8px 12px' }}
            onClick={() => { setOffering(false); setWalking(true); }}
          >
            Show me
          </button>
          <button
            style={{
              border: 0, background: 'none', color: 'rgba(255,255,255,0.6)',
              fontSize: '0.8rem', cursor: 'pointer', padding: '8px 4px',
            }}
            onClick={() => setOffering(false)}
          >
            No thanks
          </button>
        </div>
      )}
      {open && (
        <div style={overlayStyle} onClick={() => setOpen(false)}>
          <div style={modalStyle} onClick={e => e.stopPropagation()}>
            <div style={headerStyle}>
              <span style={{ fontWeight: 700, fontSize: '1.05rem', color: '#fff' }}>{title}</span>
              <button
                style={{ ...btnStyle, fontSize: '1.05rem' }}
                onClick={() => setOpen(false)}
                aria-label="Close rules"
              >
                ×
              </button>
            </div>
            <div style={{ overflowY: 'auto', padding: '4px 18px 18px', textAlign: 'left' }}>
              {/* ABOVE the rules text, not below it. Somebody who has opened
                  this because they do not understand the game is not going to
                  scroll to the bottom of the thing they did not understand to
                  find the offer of help. */}
              {Tutorial && (
                <button
                  style={walkBtnStyle}
                  onClick={() => { setOpen(false); setWalking(true); }}
                >
                  ▶ Walk me through it
                </button>
              )}
              {children}
            </div>
          </div>
        </div>
      )}
    </span>
  );
}
