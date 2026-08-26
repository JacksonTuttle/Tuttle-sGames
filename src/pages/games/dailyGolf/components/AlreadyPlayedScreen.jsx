/**
 * AlreadyPlayedScreen — shown when today's official round is already in the
 * books: final score, per-hole chips, comment box, share, and the leaderboard.
 */
import Leaderboard, { CommentBox } from './Leaderboard';
import { chipClass } from '../utils/scoring';

export default function AlreadyPlayedScreen({
  score, leaderboard, lbLoaded, myUid, todayHoles, shareToast,
  onShare, onBack, onPractice, onPlayForFun, funCoinsLeft = 0,
  retryAvailable, onRetry, onAdminResetScores, onAdminChangeCourse,
}) {
  const rel    = score.scoreToPar;
  const relStr = rel === 0 ? 'Even' : rel > 0 ? `+${rel}` : `${rel}`;
  const adminBtnStyle = { marginTop: 8, background: 'rgba(239,68,68,0.18)', color: '#f87171', border: '1px solid rgba(239,68,68,0.3)' };
  return (
    <div className="dg-screen">
      <div className="dg-header">
        <button aria-label="Back" className="dg-back-btn" onClick={onBack}>&#8592;</button>
        <h2>Golf — Daily</h2>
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
          <button className="dg-btn dg-share-btn" style={{ marginTop: 12 }} onClick={() => onShare(score.holeStrokes, todayHoles)}>
            Share Score
          </button>
          <button className="dg-btn" style={{ marginTop: 8 }} onClick={onPractice}>
            Practice Round
          </button>
          {/* The answer to "I've played today, now what?" — which used to be
              an unpaid rehearsal of the course you had just finished. */}
          {onPlayForFun && (<>
            <button className="dg-btn" style={{ marginTop: 8, marginBottom: 4 }} onClick={onPlayForFun}>
              Play for Fun
            </button>
            <p style={{ fontSize: '0.72rem', color: 'rgba(255,255,255,0.35)', textAlign: 'center', margin: 0 }}>
              {funCoinsLeft > 0
                ? `A fresh 5-hole course, as often as you like — earns up to ${funCoinsLeft.toLocaleString()} more coins today`
                : "A fresh 5-hole course, as often as you like — today's for-fun coins are all earned"}
            </p>
          </>)}
          {retryAvailable && (
            <button className="dg-btn" style={{ marginTop: 8, background: 'rgba(192,132,252,0.14)', color: '#c084fc', border: '1px solid rgba(192,132,252,0.4)' }} onClick={onRetry}>
              🔁 Use Golf Do-Over
            </button>
          )}
          {onAdminResetScores && (
            <button className="dg-btn" style={adminBtnStyle} onClick={onAdminResetScores}>
              Admin: Reset Scores
            </button>
          )}
          {onAdminChangeCourse && (
            <button className="dg-btn" style={adminBtnStyle} onClick={onAdminChangeCourse}>
              Admin: Change Course
            </button>
          )}
        </div>
        <div className="golf-section-label" style={{ marginBottom: 8 }}>Global Leaderboard</div>
        <Leaderboard entries={leaderboard} myUid={myUid} loaded={lbLoaded} todayHoles={todayHoles} />
      </div>
      {shareToast && <div className="dg-share-toast">Copied to clipboard!</div>}
    </div>
  );
}
