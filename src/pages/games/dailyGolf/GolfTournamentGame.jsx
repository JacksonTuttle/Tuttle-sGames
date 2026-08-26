/**
 * GolfTournamentGame — the tournament hub.
 *
 * Two jobs, and the second one is why this screen exists at all:
 *
 *   1. GET THE PEOPLE WHO ARE STILL IN into their round. That is one button,
 *      and it hands off to WeeklyGolfGame with a `tour` prop — the golf is the
 *      same golf, so it is the same screen rather than a second copy.
 *
 *   2. SHOW EVERYBODY ELSE WHAT IS HAPPENING. Half the field is cut after day
 *      one — when there were enough of them to cut — and they are not done:
 *      they can read every board, see who went through, and watch the
 *      championship. A knockout where losing means the game disappears is a
 *      knockout most people play once.
 *
 *   3. AND WHAT ALREADY HAPPENED. The arrows page the whole screen back
 *      through every tournament that has been played — the boards, the cut
 *      line, the champion and what everybody was paid. A tournament that
 *      vanishes the moment the next one opens is one nobody can argue about
 *      afterwards, and arguing about it afterwards is most of the point.
 *
 * THE BRACKET IS COMPUTED, NEVER STORED. Who survived Round 1 is a fact about
 * the Round 1 scores, worked out on each device by golfTournament.js. There is
 * no server here to make a cut at midnight, and this is what replaces it — a
 * cut that cannot be half-applied and cannot disagree between two phones.
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../../../firebase';
import { isGuest } from '../../../utils/social/guest';
import LoadingDots from '../../../components/LoadingDots';
import RulesButton from '../../../components/RulesButton';
import WeeklyGolfGame from './WeeklyGolfGame';
import GolfTournamentRules from './GolfTournamentRules';
import {
  ROUNDS, roundByNumber, attemptsFor, roundOn, isOver, scheduleFor,
  playStatus, qualifiersFrom, resultFor, standingsFor, PRIZES, CUT_PRIZE, survivorCount, postedCount,
  previousTournamentId, nextTournamentId, tournamentLabel, MIN_FIELD_TO_CUT,
} from '../../../utils/golf/golfTournament';
import {
  fetchRound, fetchMyCard, todayStr, tournamentIdFor, prizeOwed,
} from '../../../utils/golf/golfTournamentStore';
import { toParText } from '../../../utils/golf/scoreText';
import './css/DailyGolf.css';

const rel = toParText;

/**
 * One line of the payout list.
 *
 * `why` rather than the medal alone, because a player can now be owed for two
 * separate things at once — the champion both won it and made the cut — and a
 * single 🥇 beside 260,000 coins is a number nobody can check.
 */
function PrizeRow({ p, me }) {
  const badge = p.place === 1 ? '🥇' : p.place === 2 ? '🥈' : '⛳';
  return (
    <div style={{ fontSize: '0.85rem', marginTop: 6 }}>
      {badge} <strong>{p.name}</strong> —{' '}
      <span style={{ color: '#fde047' }}>{p.coins.toLocaleString()} coins</span>
      <span style={{ opacity: 0.55 }}> ({p.why.join(' + ')})</span>
      {me ? ' — that is you' : ''}
    </div>
  );
}

/** One round's board, with the cut line drawn where it actually falls. */
function RoundBoard({ round, scores, meUid, cutAfter }) {
  const table = standingsFor(scores);
  if (!table.length) {
    return <div style={{ fontSize: '0.8rem', opacity: 0.55, padding: '6px 0' }}>
      Nobody has posted a round yet.
    </div>;
  }
  return (
    <div>
      {table.map((row, i) => {
        const through = cutAfter != null && i < cutAfter;
        return (
          <div key={row.uid} style={{
            display: 'flex', alignItems: 'center', gap: 10, padding: '7px 2px',
            borderBottom: i < table.length - 1 ? '1px solid rgba(255,255,255,0.06)' : 'none',
            // The cut line, drawn rather than explained. Everything above it
            // is still in; everything below is out, and the morning the cut
            // lands that is the only thing anybody wants to know.
            borderTop: cutAfter != null && i === cutAfter
              ? '2px dashed rgba(248,113,113,0.6)' : undefined,
            opacity: cutAfter != null && !through ? 0.55 : 1,
          }}>
            <span style={{ width: 22, fontSize: '0.75rem', opacity: 0.5 }}>{row.place}</span>
            <span style={{
              flex: 1, textAlign: 'left', fontSize: '0.9rem',
              fontWeight: row.uid === meUid ? 800 : 600,
              color: row.uid === meUid ? '#4ade80' : undefined,
            }}>
              {row.name}{row.uid === meUid ? ' (you)' : ''}
            </span>
            <span style={{ fontSize: '0.78rem', opacity: 0.6 }}>
              {row.attempts ? `${row.attempts}/${attemptsFor(round)}` : ''}
            </span>
            <span style={{ fontSize: '0.9rem', fontWeight: 700 }}>{row.totalStrokes}</span>
            <span style={{ width: 34, fontSize: '0.8rem', opacity: 0.7 }}>
              {rel(row.scoreToPar ?? 0)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export default function GolfTournamentGame() {
  const navigate = useNavigate();
  const user = auth.currentUser;
  const guest = isGuest(user);

  const [today] = useState(() => todayStr());
  const [id] = useState(() => tournamentIdFor(todayStr()));
  /**
   * WHICH TOURNAMENT THE SCREEN IS SHOWING. The live one to begin with, and
   * the arrows walk it backwards through everything that has been played.
   *
   * It is a separate piece of state from `id` rather than a replacement for
   * it, because `id` is what "now" means: the play button, the news card and
   * the round a player is sent into all have to stay anchored to the live
   * tournament however far back somebody has paged.
   */
  const [viewId, setViewId] = useState(id);
  const [rounds, setRounds] = useState(null);        // null = loading
  // THE LAST TOURNAMENT'S RESULT. One ends at midnight and the next opens in
  // the same instant, so without this the champion opens the app to a fresh
  // Round 1 and no mention that they won anything.
  const [lastResult, setLastResult] = useState(null);
  // A READ THAT FAILED IS NOT AN EMPTY TOURNAMENT. The store used to swallow
  // the error and hand back [], so a query Firestore could not serve rendered
  // as "nobody has posted a round yet" — which is exactly what happened on the
  // first day this shipped, while everybody's scores sat in the database.
  const [readError, setReadError] = useState(false);
  const [myCards, setMyCards] = useState({});
  const [playing, setPlaying] = useState(false);
  // Which board is expanded. `null` means "not chosen yet", and the DEFAULT is
  // derived below rather than written in by the loader — setting it there is a
  // setState inside an effect, and it would also fight a player who collapsed
  // the round on purpose every time the board reloaded.
  const [open, setOpen] = useState(null);

  // Both of these ask about the tournament ON SCREEN, not about today, which
  // is what makes every card below read correctly for an archived one without
  // a single `if (archive)` in it: a finished tournament has no open round and
  // is over, which is exactly what these already answer for one that ended
  // last week.
  const round = roundOn(today, viewId);
  const over = isOver(today, viewId);
  /** Is the screen on the live tournament, rather than paged back into one
   *  that has finished? Only this one can be played. */
  const isLive = viewId === id;
  const prevId = previousTournamentId(viewId);
  const nextId = nextTournamentId(viewId, today);
  // Open the round that is live, or the championship once it is done.
  const openRound = open ?? (round || 3);

  // Bumped to re-read the board. Coming back from a round has to refetch —
  // otherwise the attempt count and the standings are whatever they were
  // before the round that was just posted.
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    (async () => {
      let r1; let r2; let r3;
      try {
        [r1, r2, r3] = await Promise.all([1, 2, 3].map(r => fetchRound(viewId, r)));
      } catch {
        if (live) { setReadError(true); setRounds({ 1: [], 2: [], 3: [] }); }
        return;
      }
      if (!live) return;
      setReadError(false);
      setRounds({ 1: r1, 2: r2, 3: r3 });
      if (user?.uid) {
        const cards = await Promise.all([1, 2, 3].map(r => fetchMyCard(viewId, r, user.uid)));
        if (!live) return;
        setMyCards({ 1: cards[0], 2: cards[1], 3: cards[2] });
      }
      // THE NEWS CARD IS ONLY NEWS ON THE LIVE SCREEN. Paged back, the result
      // of the tournament being looked at is already the main card below, and
      // a second card announcing a DIFFERENT tournament's champion beside it
      // is two winners on one screen with nothing saying which is which. Not
      // fetching it also spares three reads on every press of the arrow.
      const newsId = viewId === id ? previousTournamentId(id) : null;
      if (!newsId) setLastResult(null);
      if (newsId) {
        try {
          const [p1, p2, p3] = await Promise.all([1, 2, 3].map(r => fetchRound(newsId, r)));
          if (!live) return;
          const res = resultFor({ r1: p1, r2: p2, final: p3 });
          // ANYTHING OWED, not just a champion. A tournament whose final went
          // unplayed has no winner and still owes every player who made the
          // cut ten thousand coins — and this card was the only place the hub
          // mentioned it, so those people opened the app to a screen with
          // nothing on it about the week they had just played.
          if (res.winner || prizeOwed(res).length) setLastResult({ id: newsId, ...res });
        } catch {
          // Last week is a nicety; this week is the screen. Losing it must not
          // take the live board down with it.
        }
      }
    })();
    return () => { live = false; };
  }, [viewId, id, user?.uid, reload]);

  const done = () => { setPlaying(false); setReload(n => n + 1); };

  if (playing) {
    return (
      <WeeklyGolfGame
        tour={{
          tournamentId: id,
          round,
          qualifiers: {
            1: qualifiersFrom(1, rounds?.[1] || []),
            2: qualifiersFrom(2, rounds?.[2] || []),
          },
        }}
        key={`${id}-${round}`}
        onLeave={done}
      />
    );
  }

  /**
   * Can this player play the round on screen?
   *
   * `viewId` AND `over` BOTH GUARD THIS, AND EITHER ALONE WOULD DO. The card
   * is only rendered under `!over`, and the only tournament that is not over
   * is the live one — so on every screen that reads `status`, `viewId` and
   * `id` are the same string. Asking with `viewId` is the locally honest
   * question and it is what keeps this correct if `over` ever moves.
   *
   * SAID HERE BECAUSE IT COSTS A SABOTAGE RUN TO FIND OUT. Breaking either one
   * on its own leaves every test passing, which reads as untested wiring; it
   * is not, it is two guards over one door. Breaking BOTH puts a Play button
   * on a finished tournament, and tournamentHistory.test.jsx fails.
   */
  const status = rounds ? playStatus({
    uid: user?.uid,
    now: today,
    tournamentId: viewId,
    qualifiers: {
      1: qualifiersFrom(1, rounds[1]),
      2: qualifiersFrom(2, rounds[2]),
    },
    attemptsUsed: Math.max(0, Number(myCards[round]?.attempts) || 0),
  }) : null;

  const result = rounds ? resultFor({ r1: rounds[1], r2: rounds[2], final: rounds[3] }) : null;
  const owed = result ? prizeOwed(result) : [];
  const sched = scheduleFor(viewId);

  /**
   * One arrow. `to` is the tournament it goes to, or null when there is none
   * — before the very first one, or forward from the live one.
   *
   * Disabled rather than hidden, because an arrow that disappears takes the
   * label's centring with it and the whole row jumps sideways as you page.
   */
  const navBtn = (to, glyph, label) => (
    <button
      onClick={() => {
        if (!to) return;
        setViewId(to);
        // EVERYTHING ON SCREEN BELONGS TO THE TOURNAMENT BEING LEFT, so it all
        // goes with it. Without this the boards keep showing the last
        // tournament's scores, under the new one's label, for as long as the
        // read takes — which on a phone is long enough to read, and reads as
        // that tournament having had the same players and the same numbers.
        setRounds(null);
        setMyCards({});
        setReadError(false);
        // And the expanded round resets, so an archived tournament opens on
        // its championship rather than on whichever round was open before.
        setOpen(null);
      }}
      disabled={!to}
      aria-label={label}
      style={{
        width: 34, height: 34, borderRadius: 8, cursor: to ? 'pointer' : 'default',
        background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.12)',
        color: to ? '#fff' : 'rgba(255,255,255,0.2)', fontSize: '1rem',
      }}
    >
      {glyph}
    </button>
  );

  return (
    <div className="dg-screen">
      <div className="dg-header">
        <button aria-label="Back" className="dg-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
        <h2>Golf Tournament</h2>
        <RulesButton title="Golf Tournament"><GolfTournamentRules /></RulesButton>
      </div>
      <div className="dg-scroll">
        {/* ── PAGING BACK THROUGH THE ARCHIVE ────────────────────────────
            Above the loading state on purpose. The arrows are what triggers
            the read, so hiding them while it runs takes away the only control
            on the screen for as long as the network is slow — and a player who
            pressed ‹ and watched everything vanish presses it again. */}
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          gap: 12, marginBottom: 12,
        }}>
          {navBtn(prevId, '‹', 'Earlier tournament')}
          <span style={{ fontSize: '0.9rem', fontWeight: 700, minWidth: 150, textAlign: 'center' }}>
            {isLive ? 'This tournament' : tournamentLabel(viewId)}
          </span>
          {navBtn(nextId, '›', 'Later tournament')}
        </div>
        {!rounds ? <LoadingDots label="Reading the board" /> : <>
          {readError && (
            <div className="dg-result-card" style={{ marginBottom: 12, border: '1px solid rgba(248,113,113,0.5)' }}>
              <div className="dg-result-title" style={{ color: '#f87171' }}>
                Could not read the board
              </div>
              <div style={{ fontSize: '0.85rem', marginTop: 6 }}>
                Scores that were posted are safe — this is the reading of them
                that failed. Try again in a moment.
              </div>
              <button className="dg-btn" style={{ marginTop: 10 }}
                onClick={() => setReload(n => n + 1)}>Retry</button>
            </div>
          )}
          {/* THE LAST CHAMPION, first — it is the only place a winner ever
              finds out, and the morning after it is the news. */}
          {lastResult && (
            <div className="dg-result-card" style={{ marginBottom: 12, border: '1px solid rgba(250,204,21,0.45)' }}>
              <div className="dg-result-title" style={{ color: '#fde047' }}>
                {lastResult.winner
                  ? `🏆 ${lastResult.winner.name} took the last one`
                  : 'Nobody played the last championship'}
              </div>
              {!lastResult.winner && (
                <div style={{ fontSize: '0.78rem', opacity: 0.7, marginTop: 6 }}>
                  So there is no champion and no runner-up. Making the cut still pays.
                </div>
              )}
              {prizeOwed(lastResult).map(p => (
                <PrizeRow key={p.uid} p={p} me={p.uid === user?.uid} />
              ))}
              <div style={{ fontSize: '0.68rem', opacity: 0.45, marginTop: 8 }}>
                Prizes are paid into your balance the next time you open the app.
              </div>
            </div>
          )}

          {/* WHERE THE TOURNAMENT IS, before anything else. */}
          {/* WHERE THE TOURNAMENT IS — and nothing at all when it is finished
              and being read about.

              THE ARCHIVE DOES NOT GET THIS CARD, and the reason is what a
              screenshot showed rather than what the markup suggested: paged
              back, its title was the tournament's dates and the arrows two
              lines above it were already saying the same dates, so a phone
              spent a fifth of its screen printing "Aug 24–26" twice before
              anything about who won. Its body was no better — the schedule it
              explains is on the footer of this same screen. The result card
              below is the answer somebody paged back for; this was in front
              of it. */}
          {isLive && (
            <div className="dg-result-card" style={{ marginBottom: 12 }}>
              <div className="dg-result-title">
                {over ? 'Finished' : `${roundByNumber(round)?.name} is open`}
              </div>
              <div style={{ fontSize: '0.8rem', opacity: 0.65, marginTop: 6 }}>
                {over
                  ? 'The next tournament opens tomorrow.'
                  : `18 holes, ${attemptsFor(round)} attempts, best round counts. `
                    + `Closes ${sched.find(r => r.n === round)?.to}.`}
              </div>
            </div>
          )}

          {/* THE RESULT, once there is one — including who is owed what.
              THIS IS NOW THE ARCHIVE CARD. It used to be all but unreachable:
              `over` is `today >= endsOn(viewId)` and `viewId` was always the
              tournament today belongs to, so the only way in was a session
              left open across a midnight boundary — which is what the old
              comment here said, and why nothing tested it. Paging the screen
              backwards makes it the card somebody is actually looking at, and
              it is tested now. */}
          {over && result && (
            <div className="dg-result-card" style={{ marginBottom: 12, border: '1px solid rgba(250,204,21,0.45)' }}>
              {/* THREE ENDINGS, NOT TWO. A tournament with a champion, one
                  nobody entered, and one people played that nobody finished —
                  that last owes cut prizes, and calling it "Nobody entered"
                  told the people owed them that their tournament never
                  happened. `reason` carries the detail; this line only has to
                  name which of the three it was. */}
              <div className="dg-result-title" style={{ color: '#fde047' }}>
                {result.winner
                  ? `🏆 ${result.winner.name} wins`
                  : result.cutMade.length ? 'No champion' : 'Nobody entered'}
              </div>
              {result.reason && (
                <div style={{ fontSize: '0.78rem', opacity: 0.7, marginTop: 6 }}>{result.reason}</div>
              )}
              {owed.map(p => (
                <PrizeRow key={p.uid} p={p} me={p.uid === user?.uid} />
              ))}
              {owed.length > 0 && (
                <div style={{ fontSize: '0.68rem', opacity: 0.45, marginTop: 8 }}>
                  {/* Only the tournament that has JUST ended can still owe
                      anybody. Prizes settle when the app is opened, so by the
                      time one is far enough back to need the arrows it has
                      been paid — and telling somebody their 250,000 is on its
                      way, a fortnight late, sends them to check a balance that
                      changed at the time. */}
                  {isLive
                    ? 'Prizes are paid into your balance the next time you open the app.'
                    : 'Paid out when it finished.'}
                </div>
              )}
            </div>
          )}

          {/* THE WAY IN, or the reason there is not one. */}
          {!over && (guest ? (
            <div className="dg-result-card" style={{ marginBottom: 12 }}>
              <div style={{ fontSize: '0.85rem' }}>
                The tournament needs an account — it runs all week and the board
                has to know who you are.
              </div>
            </div>
          ) : status?.playable ? (
            <button className="dg-btn primary" style={{ marginBottom: 12 }}
              onClick={() => setPlaying(true)}>
              Play {roundByNumber(round)?.name} · {status.attemptsLeft}{' '}
              {status.attemptsLeft === 1 ? 'attempt' : 'attempts'} left
            </button>
          ) : (
            <div className="dg-result-card" style={{ marginBottom: 12, border: '1px solid rgba(250,204,21,0.35)' }}>
              <div className="dg-result-title" style={{ color: '#fde047' }}>
                {status?.state === 'cut' ? 'You are not in this round'
                  : status?.state === 'spent' ? 'Your rounds are in'
                  : 'Not playable'}
              </div>
              <div style={{ fontSize: '0.85rem', marginTop: 6 }}>{status?.reason}</div>
            </div>
          ))}

          {/* EVERY ROUND'S BOARD, open to everybody — the cut players most of
              all, since following it is the whole of what they can do. */}
          {ROUNDS.map(r => {
            const scores = rounds[r.n];
            const isOpenRound = r.n === round;
            /**
             * PLAYERS, NOT DOCUMENTS. `scores.length` was the count until a
             * forfeit could leave a document behind with an attempt spent and
             * no card — which would have read as a player who is in the round
             * and in the cut's denominator while ranking nowhere on the board.
             * "3 of 5" over four visible names is the shape that bug takes.
             */
            const played = postedCount(scores);
            /**
             * THE LINE IS DRAWN WHERE THE CUT ACTUALLY FALLS, which is why it
             * is asked of qualifiersFrom rather than worked out again here.
             * Ties on the line all go through, so the real number is not
             * always half — and a board drawing the line at half while the
             * bracket sent four through would be the screen and the model
             * telling a player two different things about their week.
             */
            const cutAfter = r.n === 3 ? null : qualifiersFrom(r.n, scores).length;
            return (
              <div key={r.n} className="dg-result-card" style={{ marginBottom: 10 }}>
                <button
                  className="dg-btn"
                  style={{ background: 'none', border: 'none', padding: 0, width: '100%' }}
                  onClick={() => setOpen(openRound === r.n ? -1 : r.n)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ flex: 1, textAlign: 'left', fontWeight: 700 }}>
                      {r.name}{isOpenRound && !over ? ' · open now' : ''}
                    </span>
                    <span style={{ fontSize: '0.75rem', opacity: 0.6 }}>
                      {played} {played === 1 ? 'player' : 'players'}
                    </span>
                    <span style={{ opacity: 0.5 }}>{openRound === r.n ? '▾' : '▸'}</span>
                  </div>
                </button>
                {openRound === r.n && (
                  <div style={{ marginTop: 8 }}>
                    <RoundBoard round={r.n} scores={scores} meUid={user?.uid}
                      cutAfter={r.n === 3 ? null : cutAfter} />
                    {r.n < 3 && played > 0 && (
                      <div style={{ fontSize: '0.7rem', opacity: 0.5, marginTop: 8 }}>
                        {/* A ROUND THAT CUTS NOBODY MUST NOT SAY "HALF".
                            Under MIN_FIELD_TO_CUT everybody goes through, and
                            the old sentence rendered that as "Half the field
                            goes through — 4 of 4" — a line that is arithmetic
                            nonsense and, worse, leaves the four players
                            waiting to find out which two of them are out. */}
                        {r.n === 1
                          ? (played < MIN_FIELD_TO_CUT
                            ? `Everybody goes through — it takes ${MIN_FIELD_TO_CUT} players to make a cut.`
                            : `Half the field goes through — ${cutAfter} of ${played}${cutAfter > survivorCount(played) ? ', ties included' : ''}.`)
                          : `The top two play the championship${cutAfter > 2 ? ', and everyone tied with them' : ''}.`}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          <div style={{ fontSize: '0.72rem', opacity: 0.5, padding: '4px 2px 20px' }}>
            Winner takes {PRIZES[1].toLocaleString()} coins, runner-up{' '}
            {PRIZES[2].toLocaleString()}, and {CUT_PRIZE.toLocaleString()} for
            everyone who makes the cut. Three days, a round a day, a different
            course every round.
          </div>
        </>}
      </div>
    </div>
  );
}
