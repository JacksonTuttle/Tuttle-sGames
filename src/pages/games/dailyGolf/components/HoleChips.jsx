/**
 * HoleChips — the row of per-hole scores on a golf result card.
 *
 * Lifted out of DailyGolfGame and WeeklyGolfGame, which held byte-identical
 * copies of it. Extracted rather than left alone because DailyGolfGame sits
 * against the ceiling fileSize.test.js keeps over it, and the honest way past
 * that ratchet is to take something out, not to raise the number.
 *
 * AlreadyPlayedScreen has a THIRD copy and deliberately keeps it: that one is a
 * compact variant — a bare hole number and no par chip — because it renders
 * inside a summary rather than a result card. Folding it in here behind a flag
 * would make this component two components wearing one name, and the whole
 * point of pulling it out was to have less to read, not more.
 */
import { chipClass } from '../utils/scoring';

/**
 * @param {number[]} strokes  strokes taken, in hole order
 * @param {object[]} holes    the holes themselves, for par. A missing hole
 *   falls back to par 3 rather than throwing — a result card must render even
 *   if the course it belonged to has been swapped underneath it, which is what
 *   happens on a for-fun round played across midnight.
 */
export default function HoleChips({ strokes = [], holes = [] }) {
  return (
    <div className="dg-hole-scores">
      {strokes.map((s, i) => {
        const holePar = holes[i]?.par ?? 3;
        const cc = chipClass(s, holePar);
        return (
          <div key={i} className={`dg-hole-chip ${cc}`}>
            <span className="dg-hole-num">H{i + 1}</span>
            <span className={`dg-hole-val ${cc}`}>{s}</span>
            <span className="dg-hole-par">p{holePar}</span>
          </div>
        );
      })}
    </div>
  );
}
