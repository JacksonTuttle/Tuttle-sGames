/**
 * GolfTournamentGame — the tournament hub.
 *
 * Two jobs, and the second one is why this screen exists at all:
 *
 *   1. GET THE PEOPLE WHO ARE STILL IN into their round. That is one button,
 *      and it hands off to WeeklyGolfGame with a `tour` prop — the golf is the
 *      same golf, so it is the same screen rather than a second copy.
 *
 *   2. SHOW EVERYBODY ELSE WHAT IS HAPPENING. Half the field is cut after
 *      day one and they are not done: they can read every board, see who went
 *      through, and watch the championship. A knockout where losing means the
 *      game disappears is a knockout most people play once.
 *
 * THE BRACKET IS COMPUTED, NEVER STORED. Who survived Round 1 is a fact about
 * the Round 1 scores, worked out on each device by golfTournament.js. There is
 * no server here to make a cut at midnight, and this is what replaces it — a
 * cut that cannot be half-applied and cannot disagree between two phones.
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { auth } from '../../../firebase';
import { isGuest } from '../../../utils/guest';
import LoadingDots from '../../../components/LoadingDots';
import RulesButton from '../../../components/RulesButton';
import WeeklyGolfGame from './WeeklyGolfGame';
import GolfTournamentRules from './GolfTournamentRules';
import {
  ROUNDS, roundByNumber, attemptsFor, roundOn, isOver, scheduleFor,
  playStatus, qualifiersFrom, resultFor, standingsFor, PRIZES, CUT_PRIZE, survivorCount, postedCount,
  previousTournamentId,
} from '../../../utils/golfTournament';
import {
  fetchRound, fetchMyCard, todayStr, tournamentIdFor, prizeOwed,
} from '../../../utils/golfTournamentStore';
import './css/DailyGolf.css';

const rel = (n) => (n === 0 ? 'E' : n > 0 ? `+${n}` : `${n}`);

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

  const round = roundOn(today, id);
  const over = isOver(today, id);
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
        [r1, r2, r3] = await Promise.all([1, 2, 3].map(r => fetchRound(id, r)));
      } catch {
        if (live) { setReadError(true); setRounds({ 1: [], 2: [], 3: [] }); }
        return;
      }
      if (!live) return;
      setReadError(false);
      setRounds({ 1: r1, 2: r2, 3: r3 });
      if (user?.uid) {
        const cards = await Promise.all([1, 2, 3].map(r => fetchMyCard(id, r, user.uid)));
        if (!live) return;
        setMyCards({ 1: cards[0], 2: cards[1], 3: cards[2] });
      }
      const prevId = previousTournamentId(id);
      if (prevId) {
        try {
          const [p1, p2, p3] = await Promise.all([1, 2, 3].map(r => fetchRound(prevId, r)));
          if (!live) return;
          const res = resultFor({ r1: p1, r2: p2, final: p3 });
          // ANYTHING OWED, not just a champion. A tournament whose final went
          // unplayed has no winner and still owes every player who made the
          // cut ten thousand coins — and this card was the only place the hub
          // mentioned it, so those people opened the app to a screen with
          // nothing on it about the week they had just played.
          if (res.winner || prizeOwed(res).length) setLastResult({ id: prevId, ...res });
        } catch {
          // Last week is a nicety; this week is the screen. Losing it must not
          // take the live board down with it.
        }
      }
    })();
    return () => { live = false; };
  }, [id, user?.uid, reload]);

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

  const status = rounds ? playStatus({
    uid: user?.uid,
    now: today,
    tournamentId: id,
    qualifiers: {
      1: qualifiersFrom(1, rounds[1]),
      2: qualifiersFrom(2, rounds[2]),
    },
    attemptsUsed: Math.max(0, Number(myCards[round]?.attempts) || 0),
  }) : null;

  const result = rounds ? resultFor({ r1: rounds[1], r2: rounds[2], final: rounds[3] }) : null;
  const owed = result ? prizeOwed(result) : [];
  const sched = scheduleFor(id);

  return (
    <div className="dg-screen">
      <div className="dg-header">
        <button className="dg-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
        <h2>Golf Tournament</h2>
        <RulesButton title="Golf Tournament"><GolfTournamentRules /></RulesButton>
      </div>
      <div className="dg-scroll">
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

          {/* THE RESULT, once there is one — including who is owed what. */}
          {over && result && (
            <div className="dg-result-card" style={{ marginBottom: 12, border: '1px solid rgba(250,204,21,0.45)' }}>
              {/* THREE ENDINGS, NOT TWO. A week with a champion, a week
                  nobody entered, and a week people played that nobody
                  finished — that last one owes cut prizes and calling it
                  "Nobody entered" told the people owed them that their
                  tournament never happened. `reason` carries the detail; this
                  line only has to name which of the three it was.

                  NOT COVERED BY A TEST, and it is fair to say why: `over` is
                  `today >= endsOn(id)` where `id` was resolved from today at
                  mount, so it is false for the whole life of a normal visit.
                  The only way here is a session left open across a tournament
                  boundary. The card players actually read is the one above,
                  which shows the previous tournament and is tested. */}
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
                  Prizes are paid into your balance the next time you open the app.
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
                        {r.n === 1
                          ? `Half the field goes through — ${cutAfter} of ${played}${cutAfter > survivorCount(played) ? ', ties included' : ''}.`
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
