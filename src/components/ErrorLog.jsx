/**
 * ErrorLog — the admin view of what the app is throwing.
 *
 * ── WHAT IT IS FOR ──────────────────────────────────────────────────────────
 *
 * Answering "is anything broken right now, and for how many people" without
 * waiting for somebody to send a text about it. Every bug this project has ever
 * fixed arrived that way, and it works right up until it does not.
 *
 * ── GROUPED, AND SORTED BY RECENCY RATHER THAN BY COUNT ─────────────────────
 *
 * One row per distinct fault, carrying the two numbers that decide what to fix
 * first: how many times, and HOW MANY PEOPLE. One player hitting a bug fifty
 * times is a bad screen; fifty players hitting it once is an outage, and a raw
 * feed shows those identically.
 *
 * Newest first rather than commonest, because a fault that stopped happening
 * two builds ago is history and the top of this list should be whatever is
 * happening now. The build each one was seen on is on the row, so a fixed bug
 * still being reported by an old tab is visibly that rather than a regression.
 */
import { useEffect, useMemo, useState } from 'react';
import { listenClientErrors, groupErrors, pruneClientErrors } from '../utils/errorLog';
import { shortName } from '../utils/format';
import LoadingDots from './LoadingDots';
import './CoinTracker.css';
import './ErrorLog.css';

const ago = (ms) => {
  if (!ms) return '';
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
};

export default function ErrorLog() {
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => listenClientErrors(setRows), []);

  const groups = useMemo(() => groupErrors(rows || []), [rows]);

  if (rows === null) {
    return <div className="ct-wrap"><h3 className="ct-title">⚠️ Errors</h3><LoadingDots /></div>;
  }

  return (
    <div className="ct-wrap">
      <h3 className="ct-title">
        ⚠️ Errors
        {groups.length > 0 && <span className="el-count">{groups.length}</span>}
      </h3>

      {groups.length === 0 ? (
        /* Said plainly rather than left blank. An empty panel and a broken
           listener look the same, and the difference matters a lot here — see
           the console.error in listenClientErrors. */
        <p className="el-none">Nothing reported. The app has not thrown anything it noticed.</p>
      ) : (
        <>
          <div className="el-list">
            {groups.map(g => (
              <button
                key={g.key}
                type="button"
                className={`el-row${open === g.key ? ' on' : ''}`}
                onClick={() => setOpen(open === g.key ? null : g.key)}
              >
                <span className="el-row-top">
                  <span className="el-msg">{g.message}</span>
                  <span className="el-when">{ago(g.last)}</span>
                </span>
                <span className="el-row-meta">
                  <span className={`el-pill el-pill-${g.where}`}>{g.where}</span>
                  <span className="el-pill">{g.routes.slice(0, 2).join(' · ') || '/'}</span>
                  {/* The two numbers the whole screen exists for. */}
                  <span className="el-pill el-pill-n">{g.count}×</span>
                  <span className="el-pill el-pill-n">
                    {g.people} {g.people === 1 ? 'person' : 'people'}
                  </span>
                  <span className="el-pill">{g.versions.slice(0, 2).join(', ')}</span>
                </span>
                {open === g.key && (
                  <span className="el-detail">
                    <span className="el-detail-line">
                      first {ago(g.first)} · last {ago(g.last)}
                    </span>
                    <span className="el-detail-line">
                      {g.uids.size ? `uids: ${[...g.uids].map(u => shortName(u)).join(', ')}` : ''}
                    </span>
                    {/* Minified, and said so on screen so nobody wastes time
                        trying to read it as source. The component stack the
                        boundary appends is the readable half. */}
                    <pre className="el-stack">{g.stack || '(no stack)'}</pre>
                  </span>
                )}
              </button>
            ))}
          </div>

          <button
            className="golf-btn ct-prune"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try { await pruneClientErrors(); } finally { setBusy(false); }
            }}
          >
            {busy ? 'Clearing…' : 'Clear the log'}
          </button>
        </>
      )}
    </div>
  );
}
