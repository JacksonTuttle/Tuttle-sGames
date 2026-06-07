import PlayerAvatar from './PlayerAvatar';

const AVATAR_STYLE = { width: 30, height: 30, fontSize: '0.8rem' };

export default function ScoreRow({ name, photoURL, value, valueClassName, rank, bold }) {
  return (
    <div className={`golf-score-row${bold ? ' bold' : ''}`}>
      <span className="golf-score-row-player">
        {rank != null && <span className="golf-score-row-rank">{rank}</span>}
        <PlayerAvatar name={name} photoURL={photoURL} style={AVATAR_STYLE} />
        <span>{name}</span>
      </span>
      <span className={valueClassName}>{value}</span>
    </div>
  );
}
