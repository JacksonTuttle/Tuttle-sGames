import { useState } from 'react';
import './Collapsible.css';

/**
 * Collapsible — a panel the player can fold away, and that stays folded.
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────
 *
 * The Games page opens with Join a Game and Tuttle's Challenges stacked above
 * the games themselves — together close to 300px of a phone screen before the
 * first game card. Somebody who has already read today's challenges is
 * scrolling past the same 240px every time they open the app to play
 * something. Reported plainly as "it takes up a lot of space".
 *
 * ── THE STATE HAS TO PERSIST, OR IT IS NOT A FIX ────────────────────────────
 *
 * A fold that springs back open on the next visit means folding it again every
 * single time, which is more work than scrolling past it. So the choice is
 * remembered per panel in localStorage.
 *
 * Storage is wrapped because Safari in private mode THROWS on localStorage
 * rather than returning null, and a games page that white-screens because it
 * could not remember a chevron would be a spectacularly bad trade. Unreadable
 * storage means "open", which is the state that hides nothing.
 *
 * ── A COLLAPSED PANEL MUST NOT HIDE ANYTHING THAT MATTERS ───────────────────
 *
 * `summary` is rendered in the header while closed, and it is the whole reason
 * this is safe to use on the challenges card: folded, it still says how many
 * are ready to claim. Without it, collapsing the card would quietly hide a
 * loot box somebody had earned — the panel would be tidier and the player
 * would be worse off, which is not a trade this app should make for them.
 */
const key = (id) => `tg.panel.${id}`;

function readOpen(id, fallback) {
  try {
    const v = localStorage.getItem(key(id));
    return v === null ? fallback : v === '1';
  } catch {
    return fallback;
  }
}

function writeOpen(id, open) {
  try { localStorage.setItem(key(id), open ? '1' : '0'); } catch { /* private mode */ }
}

export default function Collapsible({
  id, title, summary = null, defaultOpen = true, className = '', children,
}) {
  // Read in the initialiser rather than in an effect. The effect version
  // renders open for one frame and then snaps shut, which reads as a glitch
  // on every single load — and it is `react-hooks/set-state-in-effect`.
  const [open, setOpen] = useState(() => readOpen(id, defaultOpen));

  const toggle = () => {
    const next = !open;
    setOpen(next);
    writeOpen(id, next);
  };

  return (
    <div className={`clps ${open ? 'is-open' : 'is-shut'} ${className}`.trim()}>
      <button
        type="button"
        className="clps-head"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={`clps-body-${id}`}
      >
        <span className="clps-title">{title}</span>
        {!open && summary != null && <span className="clps-summary">{summary}</span>}
        <span className="clps-chev" aria-hidden="true">{open ? '⌃' : '⌄'}</span>
      </button>

      {/* Unmounted rather than hidden with CSS, so a folded panel costs no
          layout, no images and no work. Note this unmounts the BODY only —
          the challenges card wraps its rows and stays mounted itself, because
          its Firestore subscription is what feeds the summary above. */}
      {open && <div className="clps-body" id={`clps-body-${id}`}>{children}</div>}
    </div>
  );
}
