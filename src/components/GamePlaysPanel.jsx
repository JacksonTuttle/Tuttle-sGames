import { useState } from 'react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { rankGames } from '../utils/stats/gamePlays';
import { todayDateStr } from '../utils/golf/dailyGolf';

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
            <div style={{
              display: 'flex', alignItems: 'baseline', gap: 8, fontSize: '0.82rem',
            }}>
              <span style={{ opacity: 0.5, fontWeight: 700, minWidth: 18 }}>{i + 1}</span>
              <span style={{ flex: 1, fontWeight: 800 }}>{r.label}</span>
              <span style={{ fontWeight: 800 }}>{r.plays}</span>
              <span style={{ opacity: 0.45 }}>opens</span>
              <span style={{ fontWeight: 800 }}>{r.players}</span>
              <span style={{ opacity: 0.45 }}>
                {r.players === 1 ? 'person' : 'people'}
              </span>
            </div>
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
