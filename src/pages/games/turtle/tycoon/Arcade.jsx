/**
 * Arcade — the trials, on demand, for nothing but a number.
 *
 * "Can we make it so that a user can play the mini games for fun? Like over
 * and over? And have like a leaderboard of most mini games won in a row, like
 * a forever record?"
 *
 * ── IT PAYS NOTHING, AND THAT IS THE DESIGN ────────────────────────────────
 *
 * There is no coin path in this file and no import that could make one. The
 * trials are the half of a rescue that decides the biggest ordinary payout in
 * the game, and the only thing standing between a player and that payout is
 * that a rescue needs a capture first — hours of waiting and an unlucky roll.
 * A for-fun mode that paid would be that payout with the wait deleted, and no
 * ceiling in firestore.rules could tell the two apart. See funArcade.js.
 *
 * ── THE RUN ENDS BECAUSE IT GOT HARD, NOT BECAUSE YOU STOPPED ──────────────
 *
 * Every third win moves the difficulty band up to a cap of five, so by fifteen
 * wins every trial is at grand-road difficulty. A run that stayed at band one
 * would end when somebody got bored and "most in a row" would measure patience.
 *
 * ── AND THE RECORD IS WRITTEN AT THE END OF A RUN, NOT DURING IT ───────────
 *
 * One write per win would be a write every few seconds for as long as somebody
 * is playing, on a game whose whole billing story is that it is small. A run
 * that beat nothing writes nothing at all.
 */
import { useState, useEffect, useCallback } from 'react';
import { auth } from '../../../../firebase';
import {
  funBand, pickFunTrial, recordFunStreak, myFunBest, fetchFunBoard,
  fetchBoardNames, FUN_MAX_BAND,
} from '../../../../utils/turtle/funArcade';
import Trial from '../trials';

/** Shell 5 rather than the player's own, for the same reason the admin
 *  sandbox pins it: the lockpick reads it, and a rank-10 Shell would make this
 *  a different game for somebody who has already won the tycoon. */
const CTX = { shell: 5, equipped: undefined, lockScale: 1, lockIndex: 0 };

export default function Arcade() {
  const uid = auth.currentUser?.uid || null;
  const [trial, setTrial] = useState(null);   // the one being played
  const [streak, setStreak] = useState(0);
  const [best, setBest] = useState(0);
  const [board, setBoard] = useState([]);
  const [names, setNames] = useState({});
  const [last, setLast] = useState(null);     // 'won' | 'lost' | null
  const [run, setRun] = useState(0);          // remounts the trial

  // Bumped to reload the board. A counter rather than calling a loader
  // directly, so the fetching lives inside the effect where its cancellation
  // can live too: three awaited reads in a row is three chances to come back
  // after the player has left the tab, and setting state on an unmounted
  // screen is a warning today and a leak tomorrow.
  const [reload, setReload] = useState(0);
  const refresh = useCallback(() => setReload(n => n + 1), []);

  useEffect(() => {
    let alive = true;
    (async () => {
      const rows = await fetchFunBoard();
      if (!alive) return;
      setBoard(rows);
      const who = await fetchBoardNames(rows.map(r => r.uid));
      if (!alive) return;
      setNames(who);
      const mine = await myFunBest(uid);
      if (alive) setBest(mine);
    })();
    return () => { alive = false; };
  }, [uid, reload]);

  const start = () => {
    setStreak(0);
    setLast(null);
    setTrial(pickFunTrial(0, Math.random, null));
    setRun(r => r + 1);
  };

  const onDone = async (hit) => {
    if (hit) {
      const next = streak + 1;
      setStreak(next);
      setLast('won');
      setTrial(pickFunTrial(next, Math.random, trial?.id));
      setRun(r => r + 1);
      return;
    }
    // The run is over. This is the only moment anything is written, and only
    // when the run beat what was already stored.
    setLast('lost');
    setTrial(null);
    if (streak > 0 && uid) {
      const rec = await recordFunStreak(uid, streak);
      if (rec) { setBest(rec); refresh(); }
    }
  };

  const band = funBand(streak);
  return (
    <div className="tt-arcade">
      <div className="tt-note">
        Play the minigames as many times as you like. <b>Nothing is paid here</b>
        {' '}— the only thing at stake is how many you can win in a row. Every
        third win makes them harder, up to the grand-road difficulty.
      </div>

      <div className="tt-arcade-scores">
        <div><span className="tt-arcade-n">{streak}</span><span>in a row</span></div>
        <div><span className="tt-arcade-n">{best}</span><span>your record</span></div>
        <div><span className="tt-arcade-n">{band}/{FUN_MAX_BAND}</span><span>difficulty</span></div>
      </div>

      {trial ? (
        <div className="tt-arcade-stage">
          <div className="tt-escape-meta"><span>{trial.name}</span></div>
          <div className="tt-trial-blurb">{trial.blurb}</div>
          <Trial key={`${trial.id}-${run}`} id={trial.id} hardness={band}
            ctx={CTX} onDone={onDone} />
        </div>
      ) : (
        <div className="tt-arcade-stage tt-arcade-idle">
          {last === 'lost' && (
            <div className="tt-arcade-verdict">
              That is the run — {streak} in a row.
            </div>
          )}
          <button className="tt-btn tt-primary" onClick={start}>
            {last === 'lost' ? 'Go again' : 'Start a run'}
          </button>
        </div>
      )}

      <div className="tt-admin-label">Longest runs, ever</div>
      {board.length === 0 ? (
        <div className="tt-empty">Nobody has finished a run yet. Be first.</div>
      ) : (
        <ol className="tt-arcade-board">
          {board.map((r, i) => (
            <li key={r.uid} className={r.uid === uid ? 'me' : ''}>
              <span className="tt-arcade-rank">{i + 1}</span>
              {/* The NAME comes from users/{uid}, never from the row. A player
                  writes their own row, so a name kept in it would be a name
                  they chose for a public list — the exact shape room chat had
                  to be rebuilt to avoid. */}
              <span className="tt-arcade-who">{names[r.uid] || 'A keeper'}</span>
              <span className="tt-arcade-n">{r.best}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
