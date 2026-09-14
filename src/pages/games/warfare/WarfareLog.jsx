/**
 * WarfareLog — every raid that happened to you while you were not looking.
 *
 * ── WHY THIS TAB EXISTS AT ALL ──────────────────────────────────────────────
 *
 * A defence game where you never find out whether your defences worked is a
 * game where upgrading them is an act of faith. Your walls and towers fight on
 * their own overnight; this is the only place that reports what they did.
 *
 * ── WHY IT IS ITS OWN FILE ──────────────────────────────────────────────────
 *
 * Split out of TurtleWarfareGame, which had grown to about twelve hundred
 * lines holding four tabs, an editor screen, a battle, a replay and all their
 * state. This tab was the cleanest seam in it: it reads a list and calls one
 * callback, and it touches none of the editor or raid state that everything
 * else in that file is tangled in. Two props is the proof of the seam — if it
 * had needed ten, it would not have been worth moving.
 */
import { num as n } from '../../../utils/format';

import { coinText } from '../../../utils/coinText';
export default function WarfareLog({ raids, onWatch }) {
  return (
    <>
      <div className="tt-note">
        Every raid against you, and what it cost. Your defences fight on their
        own while you are away — this is the only way to find out whether they
        are working.
      </div>
      {raids.length === 0 ? (
        <div className="tt-empty">Nobody has come for you yet.</div>
      ) : raids.map(r => (
        <div key={r.id} className={`wf-log-row${r.loot > 0 ? ' lost' : ''}`}>
          <span>{'⭐'.repeat(r.stars) || '—'}</span>
          <span>{r.attackerName || 'Someone'}</span>
          <span style={{ opacity: 0.6 }}>{Math.round((r.destruction || 0) * 100)}%</span>
          <span className="wf-log-loot">
            {coinText(r.loot > 0 ? `−${n(r.loot)} 🪙` : 'held')}
          </span>
          {/* Only what carries a replay, which is now both kinds: a generated
              raid carries the seed it was derived from, and a person's carries
              the script their device recorded as they tapped. Older rows from
              before people's raids recorded anything have neither, and showing
              a dead button on those would be worse than showing none. */}
          {r.replay?.layout && (
            <button className="tt-btn" onClick={() => onWatch(r)}>Watch</button>
          )}
        </div>
      ))}
    </>
  );
}
