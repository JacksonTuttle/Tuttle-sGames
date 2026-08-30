import { useState } from 'react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { METRICS, METRIC_KEYS, readMetric, bandFor } from '../utils/perf/perfSample';
import { todayDateStr } from '../utils/golf/dailyGolf';

/**
 * PerfPanel — how fast the app actually is, on the phones it runs on.
 *
 * ── WHY THIS EXISTS ALONGSIDE THE BUILD-TIME BUDGET ─────────────────────────
 *
 * perf-budget.mjs gates what a launch COSTS in bytes, which is the thing a
 * change controls and the right thing to fail a build on. It cannot say whether
 * the app is fast for the people playing it: a build well under budget still
 * takes eight seconds on a five-year-old phone on one bar, and nothing here
 * would ever know. Same blind spot the error log was built to close, for a
 * different kind of fault.
 *
 * ── WHAT IT SHOWS, AND WHY BOTH NUMBERS ─────────────────────────────────────
 *
 * The WORST reading and the TYPICAL one, side by side, for each day.
 *
 * An average alone hides the case worth finding — four fast launches and one
 * eight-second one average to something unremarkable, and the eight seconds is
 * the whole report, because that is the launch where somebody put the phone
 * down. The worst alone is just as misleading in the other direction: one bad
 * moment on a train reads as a broken app.
 *
 * Together they answer the actual question, which is not "how fast is it" but
 * "is the slow case rare or is it what everybody gets".
 */
const DAYS = 7;

/** A day string N days before today, in the same Central day the app uses. */
function recentDays(n) {
  const out = [];
  const today = todayDateStr();
  const anchor = Date.parse(`${today}T12:00:00Z`);
  for (let i = 0; i < n; i++) {
    out.push(new Date(anchor - i * 86400000).toISOString().slice(0, 10));
  }
  return out;
}

export default function PerfPanel() {
  const [days, setDays] = useState(null);
  const [error, setError] = useState('');

  const load = async () => {
    setError('');
    try {
      const wanted = recentDays(DAYS);
      /**
       * ── A SINGLE EQUALITY FILTER, IN CHUNKS OF TEN ───────────────────────
       *
       * `where('day', 'in', [...])` and nothing else. No orderBy, because a
       * `where + orderBy` needs a composite index that only exists if somebody
       * made it by hand in the Firebase console — there is no
       * firestore.indexes.json in this repo and the workflow ships rules only.
       * The failure is swallowed by a catch and renders as an empty panel, and
       * nothing in CI says a word. golfTournamentStore.js was rewritten to sort
       * client-side after that bit once; this does the same.
       */
      const chunks = [];
      for (let i = 0; i < wanted.length; i += 10) chunks.push(wanted.slice(i, i + 10));
      const rows = (await Promise.all(chunks.map(async (ids) => {
        const snap = await getDocs(query(collection(db, 'perfSamples'), where('day', 'in', ids)));
        return snap.docs.map(d => d.data());
      }))).flat();

      // One row per DAY, merging every player's document for that day. Who was
      // slow is not the question — whether the app is slow is.
      const byDay = new Map();
      for (const r of rows) {
        const day = byDay.get(r.day) || { day: r.day, players: 0, sessions: 0, docs: [] };
        day.players += 1;
        day.sessions += Number(r.n) || 0;
        day.docs.push(r);
        byDay.set(r.day, day);
      }
      setDays(wanted.map(d => byDay.get(d)).filter(Boolean));
    } catch (e) {
      setError(`Could not load performance data${e?.code ? ` (${e.code})` : ''}.`);
      setDays([]);
    }
  };

  /** Worst-of-the-worst and average-of-typical across a day's players. */
  const summarise = (day, key) => {
    const parts = day.docs.map(d => readMetric(d, key)).filter(Boolean);
    if (!parts.length) return null;
    return {
      worst: Math.max(...parts.map(p => p.worst)),
      typical: Math.round(parts.reduce((a, p) => a + p.typical * p.n, 0)
        / parts.reduce((a, p) => a + p.n, 0)),
    };
  };

  const colour = (band) => ({
    good: '#4ade80', fair: '#fbbf24', poor: '#f87171', unknown: 'inherit',
  }[band]);

  return (
    <>
      <h2 className="settings-section-label">Admin — Speed</h2>
      <div className="settings-toggle-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
        <span className="settings-toggle-hint">
          Measured on the phones people actually play on, not in a build script. Each row
          is a day: <strong>typical</strong> is what a launch usually costs,{' '}
          <strong>worst</strong> is the slowest one anybody had. The worst says whether
          there is a problem; the typical says whether it is normal or a one-off.
        </span>

        {error && <span className="golf-error">{error}</span>}

        {days === null ? (
          <button className="admin-status-btn" onClick={load}>Load Speed</button>
        ) : days.length === 0 ? (
          <span className="settings-toggle-hint">
            No measurements yet. They are written when somebody closes or backgrounds the
            app, so the first ones appear after a few people have played.
          </span>
        ) : days.map(day => (
          <div key={day.day} style={{
            padding: '8px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.04)',
          }}>
            <div style={{ fontSize: '0.8rem', fontWeight: 800, marginBottom: 6 }}>
              {day.day}
              <span style={{ opacity: 0.6, fontWeight: 600 }}>
                {' '}· {day.players} player{day.players === 1 ? '' : 's'}, {day.sessions} session
                {day.sessions === 1 ? '' : 's'}
              </span>
            </div>
            {METRIC_KEYS.map(key => {
              const v = summarise(day, key);
              if (!v) return null;
              const unit = METRICS[key].unit;
              return (
                <div key={key} style={{
                  display: 'flex', alignItems: 'baseline', gap: 8,
                  fontSize: '0.78rem', padding: '2px 0',
                }}>
                  <span style={{ flex: 1, opacity: 0.75 }}>{METRICS[key].label}</span>
                  <span style={{ color: colour(bandFor(key, v.typical)), fontWeight: 700 }}>
                    {v.typical}{unit}
                  </span>
                  <span style={{ opacity: 0.45 }}>typical</span>
                  <span style={{ color: colour(bandFor(key, v.worst)), fontWeight: 700 }}>
                    {v.worst}{unit}
                  </span>
                  <span style={{ opacity: 0.45 }}>worst</span>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </>
  );
}
