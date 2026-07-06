/**
 * AlreadyPlayedScreen — shown when today's official round is already in the
 * books: final score, per-hole chips, comment box, share, and the leaderboard.
 */
import Leaderboard, { CommentBox } from './Leaderboard';
import { chipClass } from '../utils/scoring';

export default function AlreadyPlayedScreen({
  score, leaderboard, lbLoaded, myUid, todayHoles, shareToast,
  onShare, onBack, onPractice, onAdminResetScores, onAdminChangeCourse,
}) {
  const rel    = score.scoreToPar;
  const relStr = rel === 0 ? 'Even' : rel > 0 ? `+${rel}` : `${rel}`;
  const adminBtn = 'dg-btn mt-2 bg-red-500/20 text-red-400 border border-red-500/30';
  return (
    <div className="dg-screen">
      <div className="dg-header">
        <button className="dg-back-btn" onClick={onBack}>&#8592;</button>
        <h2>Daily Golf</h2>
        <span className="dg-date">{score.date}</span>
      </div>
      <div className="dg-scroll">
        <div className="dg-result-card">
          <div className="dg-result-title">You played today!</div>
          <div className="dg-big-score">{score.totalStrokes}</div>
          <div className="dg-big-rel">{relStr} (par {score.totalPar})</div>
          <div className="dg-hole-scores">
            {score.holeStrokes.map((s, i) => {
              const par = todayHoles?.[i]?.par ?? 3;
              const cc = chipClass(s, par);
              return (
                <div key={i} className={`dg-hole-chip ${cc}`}>
                  <span className="dg-hole-num">{i + 1}</span>
                  <span className={`dg-hole-val ${cc}`}>{s}</span>
                </div>
              );
            })}
          </div>
          <CommentBox uid={score.uid} dateStr={score.date} initialComment={score.comment ?? null} />
          <p className="dg-comeback">Come back tomorrow for a new course!</p>
          <button className="dg-btn dg-share-btn mt-3" onClick={() => onShare(score.holeStrokes, todayHoles)}>
            Share Score
          </button>
          <button className="dg-btn mt-2" onClick={onPractice}>
            Practice Round
          </button>
          {onAdminResetScores && (
            <button className={adminBtn} onClick={onAdminResetScores}>
              Admin: Reset Scores
            </button>
          )}
          {onAdminChangeCourse && (
            <button className={adminBtn} onClick={onAdminChangeCourse}>
              Admin: Change Course
            </button>
          )}
        </div>
        <div className="golf-section-label mb-2">Global Leaderboard</div>
        <Leaderboard entries={leaderboard} myUid={myUid} loaded={lbLoaded} todayHoles={todayHoles} />
      </div>
      {shareToast && <div className="dg-share-toast">Copied to clipboard!</div>}
    </div>
  );
}
