/**
 * FinalTable — the standings at the end of a friends reveal.
 *
 * EVERY ROW OPENS. Asked for as "make it so that we are able to expand the
 * list of the person to see the words they got just like in daily word hunt",
 * and it is also the only way anybody sees their OWN round in full: the reveal
 * shows shared words attributed to the group and then each player's UNIQUE
 * words, so a word two people found is never listed under either of them, and
 * the table had nothing but a score.
 *
 * Who is ready for another round is on the face here too - "in this mode it
 * is hard to tell who is ready" was the results screen, reported the day the
 * lobby was fixed. Lifted out of WordHuntFriendsGame when it crossed the
 * file-size ceiling; the markup and class names are unchanged.
 */
import { ReadyFace, ReadyPill } from './ReadyRoster';
import { tieRanks, winsFor } from '../utils/wordHuntRoom';

export default function FinalTable({ table, ready, openUid, setOpenUid, nameOf, wins }) {
  // Tour-style ranks (T1, T1, 3), the daily leaderboard's rule. The rows
  // used to be numbered by position, so a tie read as 1 and 2.
  const ranks = tieRanks(table);
  return (
    <div className="dg-result-card">
      <div className="dg-result-title">Final</div>
      {table.map((r, i) => (
        <div key={r.uid} className={`wh-final-row ${ready[r.uid] ? 'ready' : 'waiting'}`}>
          <button
            className="wh-friends-row wh-final-toggle"
            onClick={() => setOpenUid(openUid === r.uid ? null : r.uid)}
            aria-expanded={openUid === r.uid}
          >
            <span className="wh-friends-rank">{ranks[i]}</span>
            <ReadyFace uid={r.uid} name={nameOf(r.uid)} />
            {/* Pill UNDER the name, not beside it: beside, it left the name
                two letters and an ellipsis at 390. */}
            <span className="wh-final-who">
              <span className="wh-friends-name">{nameOf(r.uid)}</span>
              <ReadyPill isReady={ready[r.uid] === true} />
            </span>
            {/* THE SESSION TALLY GOES HERE, not beside the name.
                `wh-final-who` is already a column holding the name and the
                ready pill in about 78px, and a third thing on the pill's line
                wrapped "NOT READY" and the trophy onto two ragged lines at
                390px — measured, not guessed. The count column is secondary
                text with room under it.

                Hidden at zero rather than shown as "0": on round one
                everybody is on nothing, and a column of zeroes is noise on
                the busiest row in the app. */}
            <span className="wh-final-count">
              <span>{r.words} {r.words === 1 ? 'word' : 'words'}</span>
              {winsFor(wins, r.uid) > 0 && (
                <span className="wh-final-wins" title="Rounds won this session">
                  {'\u{1F3C6}'} {winsFor(wins, r.uid)}
                </span>
              )}
            </span>
            <span className="wh-friends-score">{r.score}</span>
            <span className="wh-final-chev">{openUid === r.uid ? '▾' : '▸'}</span>
          </button>
          {/* Rendered only when open, not hidden with CSS - six players with
              thirty words each is 180 chips built on every snapshot of a live
              room otherwise. */}
          {openUid === r.uid && (
            <>
              <div className="wh-final-words">
                {r.list.length ? r.list.map(w => (
                  <span
                    key={w.word}
                    className={`wh-found-chip${w.unique ? ' wh-found-only' : ''}`}
                    title={w.unique ? 'Nobody else found this one' : undefined}
                  >
                    {w.word} +{w.points}
                  </span>
                )) : <span className="wh-friends-note">No words this round.</span>}
              </div>
              {/* Purple means nothing unless it is said once - the same
                  sentence the daily leaderboard puts under its list. */}
              {r.list.some(w => w.unique) && (
                <div className="wh-final-key">
                  <span className="wh-found-chip wh-found-only wh-found-key">A word</span>
                  {' '}nobody else found — {r.list.filter(w => w.unique).length} of {r.list.length}.
                </div>
              )}
            </>
          )}
        </div>
      ))}
    </div>
  );
}
