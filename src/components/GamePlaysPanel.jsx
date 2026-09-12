import { useState } from 'react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { rankGames } from '../utils/stats/gamePlays';
import { todayDateStr } from '../utils/golf/dailyGolf';
import { adminListUsers } from '../utils/economy/coins';

/**
 * GamePlaysPanel — which games actually get played.
 *
 * ── WHY IT SHOWS TWO NUMBERS AND NOT ONE ────────────────────────────────────
 *
 * "Can you also make an admin stat where it tells me what is the most
 * frequently played games?"
 *
 * Plays alone answers that question wrongly in a family this size. Turtle
 * Tycoon opened forty times by one person and Blackjack opened forty times by
 * five people are completely different facts — the first is somebody's habit,
 * the second is what the family plays — and a table showing only the total
 * presents them as the same. So each row carries how many DIFFERENT people
 * opened it as well.
 *
 * ── AND WHY IT SAYS "OPENS" RATHER THAN "GAMES PLAYED" ──────────────────────
 *
 * The unit is one visit to a game screen, not one round: Daily Racer gives
 * unlimited practice runs without ever leaving the screen, and there is no
 * honest way to count rounds from a shared choke point without teaching it
 * fifteen games' internals. Visits are the right unit for the question anyway —
 * how often people REACH FOR a game — but a number labelled as something it is
 * not is how a stat quietly misleads the person acting on it.
 *
 * ── AND WHY EVERY ROW OPENS ─────────────────────────────────────────────────
 *
 * "It keeps just saying one person. I want to know who all plays it, and how
 * many times."
 *
 * It said one person because it only ever HAD one person — see the note on the
 * increment in gamePlayLog.js, where a read nobody but an admin was allowed to
 * make was throwing away every other player's count before it was written. With
 * that fixed the People column becomes real, and the number it lands on is
 * immediately the wrong amount of detail: five people is a fact you cannot act
 * on until you know whether it is five regulars or four people who looked once.
 * So the names are one tap away, with each person's own count beside them.
 */
const DAYS = 30;

/** The last N day strings, in the same Central day the rest of the app uses. */
function recentDays(n) {
  const out = [];
  const anchor = Date.parse(`${todayDateStr()}T12:00:00Z`);
  for (let i = 0; i < n; i++) {
    out.push(new Date(anchor - i * 86400000).toISOString().slice(0, 10));
  }
  return out;
}

export default function GamePlaysPanel() {
  const [rows, setRows] = useState(null);
  const [names, setNames] = useState({});
  const [open, setOpen] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setError('');
    setBusy(true);
    try {
      const wanted = recentDays(DAYS);
      /**
       * ── A SINGLE EQUALITY FILTER, IN CHUNKS OF TEN ───────────────────────
       *
       * `where('day', 'in', [...])` and nothing else — the same shape PerfPanel
       * uses, for the same reason. A `where + orderBy` needs a composite index,
       * and this repo has no firestore.indexes.json: the workflow ships rules
       * only, so an index exists solely if somebody built it by hand in the
       * console. The query would fail at runtime, the failure would be
       * swallowed by the catch below, the panel would render empty, and nothing
       * in CI would say a word. The ranking is done client-side in rankGames.
       *
       * `in` takes at most ten values, hence the chunking.
       */
      const chunks = [];
      for (let i = 0; i < wanted.length; i += 10) chunks.push(wanted.slice(i, i + 10));
      const raw = (await Promise.all(chunks.map(async (ids) => {
        const snap = await getDocs(query(collection(db, 'gamePlays'), where('day', 'in', ids)));
        return snap.docs.map(d => d.data());
      }))).flat();
      setRows(rankGames(raw));
      /**
       * NAMES ARE FETCHED SEPARATELY AND ARE ALLOWED TO FAIL.
       *
       * The ranking is the panel; the names are what makes a row readable. If
       * the roster read is refused or slow, a table of uids is still the answer
       * to "who plays it, and how many times" — a uid is ugly and it is not
       * wrong. Folding this into the try above would have thrown the counts
       * away to lose the labels, which is the wrong half to sacrifice.
       */
      try {
        const users = await adminListUsers(200);
        setNames(Object.fromEntries(users.map(u => [u.uid, u.displayName || ''])));
      } catch { /* uids it is */ }
    } catch (e) {
      setError(`Could not load play counts${e?.code ? ` (${e.code})` : ''}.`);
      setRows([]);
    } finally {
      setBusy(false);
    }
  };

  const top = rows?.[0]?.plays || 1;

  return (
    <>
      <h2 className="settings-section-label">Admin — Most played</h2>
      <div className="settings-toggle-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
        <span className="settings-toggle-hint">
          The last {DAYS} days. <strong>Opens</strong> is how many times somebody went
          into the game — not how many rounds they played, since several games let you
          play again without leaving the screen. <strong>People</strong> is how many
          different players, which is what separates the whole family&rsquo;s favourite
          from one person&rsquo;s habit. Guest sessions are not counted.
        </span>

        {error && <span className="golf-error">{error}</span>}

        {rows === null ? (
          <button className="admin-status-btn" onClick={load} disabled={busy}>
            {busy ? 'Loading…' : 'Load Most Played'}
          </button>
        ) : rows.length === 0 ? (
          <span className="settings-toggle-hint">
            Nothing recorded yet. Counting starts from this release, so the table fills
            in as people open games over the next few days.
          </span>
        ) : rows.map((r, i) => (
          <div key={r.game} style={{
            padding: '8px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.04)',
          }}>
            {/* THE WHOLE ROW IS THE BUTTON, not a chevron beside it. This is
                read on a phone, and a tap target the width of the row is the
                difference between a thing people open and a thing they do not
                find. Native <button> so it is reachable by keyboard and named
                to a screen reader; the styling is stripped back to the div it
                replaced so the table does not change shape. */}
            <button
              type="button"
              onClick={() => setOpen(open === r.game ? null : r.game)}
              aria-expanded={open === r.game}
              style={{
                display: 'flex', alignItems: 'baseline', gap: 8, fontSize: '0.82rem',
                width: '100%', background: 'none', border: 0, padding: 0,
                color: 'inherit', font: 'inherit', textAlign: 'left', cursor: 'pointer',
              }}
            >
              <span style={{ opacity: 0.5, fontWeight: 700, minWidth: 18 }}>{i + 1}</span>
              <span style={{ flex: 1, fontWeight: 800 }}>{r.label}</span>
              <span style={{ fontWeight: 800 }}>{r.plays}</span>
              <span style={{ opacity: 0.45 }}>opens</span>
              <span style={{ fontWeight: 800 }}>{r.players}</span>
              <span style={{ opacity: 0.45 }}>
                {r.players === 1 ? 'person' : 'people'}
              </span>
              <span style={{ opacity: 0.45, minWidth: 10 }}>
                {open === r.game ? '▾' : '▸'}
              </span>
            </button>
            {/* A bar rather than only a number: the gap between first and fifth
                is the actual finding, and a column of digits hides it. */}
            <div style={{
              marginTop: 5, height: 5, borderRadius: 3,
              background: 'rgba(255,255,255,0.08)', overflow: 'hidden',
            }}>
              <div style={{
                width: `${Math.max(3, Math.round((r.plays / top) * 100))}%`,
                height: '100%', borderRadius: 3, background: '#4ade80',
              }} />
            </div>
            {open === r.game && (
              <div style={{ marginTop: 7, display: 'flex', flexDirection: 'column', gap: 3 }}>
                {r.byPlayer.map(p => (
                  <div key={p.uid} style={{
                    display: 'flex', gap: 8, fontSize: '0.78rem', paddingLeft: 26,
                  }}>
                    {/* The uid when there is no name, rather than "Unknown".
                        A player whose profile could not be read is still a real
                        person with a real count, and a row that hides which one
                        makes the list add up to less than the total with no way
                        to see why. */}
                    <span style={{ flex: 1, opacity: 0.8 }}>{names[p.uid] || p.uid}</span>
                    <span style={{ fontWeight: 800 }}>{p.plays}</span>
                    <span style={{ opacity: 0.45 }}>opens</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}

        {rows !== null && (
          <button className="admin-status-btn" onClick={load} disabled={busy}>
            {busy ? 'Loading…' : 'Refresh'}
          </button>
        )}
      </div>
    </>
  );
}
