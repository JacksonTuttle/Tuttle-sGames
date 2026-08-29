import ScoreRow from './ScoreRow';

/**
 * Renders players ranked by `value`, lowest first (Golf and Five Crowns both
 * score "lowest wins"), so 1st place always appears at the top.
 *
 * players: [{ key, uid, name, value }] — `uid` so the avatar can look the
 * photo up from the moderated profile; see PlayerAvatar.
 * showRank: prefix each row with its standing (1, 2, 3...)
 * highlightBest: color the best value green and the rest red
 */
export default function PlayerStandingsList({ players, showRank = false, highlightBest = false }) {
  const sorted = [...players].sort((a, b) => a.value - b.value);
  const best = highlightBest ? Math.min(...sorted.map(p => p.value)) : null;

  return (
    <>
      {sorted.map((p, i) => (
        <ScoreRow
          key={p.key}
          name={p.name}
          uid={p.uid}
          value={p.value}
          rank={showRank ? i + 1 : null}
          valueClassName={highlightBest ? (p.value === best ? 'win-color' : 'lose-color') : undefined}
        />
      ))}
    </>
  );
}
