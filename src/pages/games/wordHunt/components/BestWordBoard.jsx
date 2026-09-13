import { GRID } from '../utils/gameLogic';
import { boardStyle } from '../utils/boards';
import '../css/WordHunt.css';

/**
 * BestWordBoard — the board again, smaller, with the longest possible word
 * traced across it.
 *
 * ── THE SAME GRID, NOT A DRAWING OF ONE ─────────────────────────────────────
 *
 * Same classes as the live board — wh-grid, wh-tile, wh-path-svg — with a
 * modifier that only sizes it down, so it wears the player's equipped board
 * skin and draws the identical stroke the round drew: 100 units a tile,
 * centred at 50, on the same viewBox. A separate miniature would drift from
 * the real one the first time a skin or a stroke changed.
 *
 * Fun and Friends only. The daily board is the same for everybody all day,
 * and its best word shown to the first finisher is handed to everybody after
 * them — so the daily results screen does not render this, and a test pins
 * that gate.
 *
 * `found`: for a solo round, whether the player got it. `foundBy`: for a
 * room, the names who did. Either says the one thing people ask next.
 */
export default function BestWordBoard({ board, best, skin, found, foundBy }) {
  if (!best || !Array.isArray(board)) return null;
  const on = new Set(best.path);
  const points = best.path.map(i => `${(i % GRID) * 100 + 50},${Math.floor(i / GRID) * 100 + 50}`).join(' ');
  let note;
  if (Array.isArray(foundBy)) {
    note = foundBy.length ? `Found by ${foundBy.join(' & ')}` : 'Nobody found it';
  } else {
    note = found ? 'You found it!' : 'You missed this one';
  }
  return (
    <div className="dg-result-card wh-best-card" style={{ marginBottom: 16 }}>
      <div className="dg-result-title">Longest word on the board</div>
      <div className="wh-best-word">
        {best.word} <small>+{best.points}</small>
      </div>
      <div
        className="wh-grid wh-grid-best"
        style={boardStyle(skin)}
        role="img"
        aria-label={`${best.word}, traced on the board`}
      >
        {board.map((tile, i) => (
          <div key={i} className={`wh-tile${on.has(i) ? ' selected' : ''}`}>{tile}</div>
        ))}
        <svg className="wh-path-svg" viewBox="0 0 400 400" aria-hidden="true">
          {best.path.length >= 2 && (
            <polyline
              points={points}
              fill="none" stroke="var(--wh-path, rgba(255,255,255,0.85))" strokeWidth="16"
              strokeLinecap="round" strokeLinejoin="round"
            />
          )}
        </svg>
      </div>
      <p className="wh-best-note">{note}</p>
    </div>
  );
}
