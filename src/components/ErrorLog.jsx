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
import {
  listenClientErrors, groupErrors, pruneClientErrors,
  listenErrorTriage, setErrorResolved,
} from '../utils/errorLog';
import { triageKey, triageStatus, triageLabel } from '../utils/errorTriage';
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
  const [triage, setTriage] = useState({});
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(false);
  const [marking, setMarking] = useState(null);
  // Which shelf is showing. Unresolved by default, because the question this
  // panel is open to answer is "is anything broken right now" — and a list that
  // opens on everything ever reported answers a different one.
  const [tab, setTab] = useState('open');

  useEffect(() => listenClientErrors(setRows), []);
  useEffect(() => listenErrorTriage(setTriage), []);

  // Status is COMPUTED against the last time each fault was seen, never read
  // out of the record as a stored boolean — so a fault marked fixed that comes
  // back three builds later says so by itself. See utils/errorTriage.js.
  const groups = useMemo(() => groupErrors(rows || []).map((g) => {
    const key = triageKey(g.key);
    const status = triageStatus(triage[key], g.last);
    return { ...g, triageId: key, status };
  }), [rows, triage]);

  const openCount = groups.filter(g => !g.status.resolved).length;
  const doneCount = groups.length - openCount;

  // Filtered, then sorted by recency alone. Sorting unresolved-first as well
  // would be sorting by a thing the tab has already decided, and inside a tab
  // it does nothing but leave "All" in an order that matches neither shelf.
  const shown = useMemo(() => groups
    .filter(g => (tab === 'all') || (tab === 'done' ? g.status.resolved : !g.status.resolved))
    .sort((a, b) => b.last - a.last), [groups, tab]);

  if (rows === null) {
    return <div className="ct-wrap"><h3 className="ct-title">⚠️ Errors</h3><LoadingDots /></div>;
  }

  return (
    <div className="ct-wrap">
      <h3 className="ct-title">
        ⚠️ Errors
        {/* The count is the UNRESOLVED count. A badge that includes things
            already fixed is a badge nobody believes after the first week. */}
        {openCount > 0 && <span className="el-count">{openCount}</span>}
      </h3>

      {groups.length === 0 ? (
        /* Said plainly rather than left blank. An empty panel and a broken
           listener look the same, and the difference matters a lot here — see
           the console.error in listenClientErrors. */
        <p className="el-none">Nothing reported. The app has not thrown anything it noticed.</p>
      ) : (
        <>
          {/* The counts are ON the tabs, so the one you are not looking at
              still tells you whether it is worth looking at. */}
          <div className="el-tabs" role="tablist" aria-label="Filter errors">
            {[
              ['open', 'Unresolved', openCount],
              ['done', 'Resolved', doneCount],
              ['all', 'All', groups.length],
            ].map(([id, label, n]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                className={`el-tab${tab === id ? ' on' : ''}`}
                onClick={() => { setTab(id); setOpen(null); }}
              >
                {label} <span className="el-tab-n">{n}</span>
              </button>
            ))}
          </div>

          {shown.length === 0 && (
            <p className="el-none">
              {tab === 'done'
                ? 'Nothing has been marked resolved yet.'
                : 'Nothing unresolved. Everything reported has been dealt with.'}
            </p>
          )}

          <div className="el-list">
            {shown.map(g => (
              <button
                key={g.key}
                type="button"
                className={`el-row${open === g.key ? ' on' : ''}${g.status.resolved ? ' el-done' : ''}`}
                onClick={() => setOpen(open === g.key ? null : g.key)}
              >
                <span className="el-row-top">
                  <span className="el-msg">{g.message}</span>
                  <span className="el-when">{ago(g.last)}</span>
                </span>
                <span className="el-row-meta">
                  <span className={`el-pill el-status-${g.status.resolved ? 'done' : 'open'}`}>
                    {triageLabel(g.status)}
                  </span>
                  {/* Fixed, then came back. Different from never looked at, and
                      the one a person should read first. */}
                  {g.status.recurred && <span className="el-pill el-status-again">came back</span>}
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
                    {/* A span, not a button: this sits inside the row button,
                        and a button inside a button is invalid markup that
                        Safari resolves by dropping the inner one. */}
                    <span
                      role="button"
                      tabIndex={0}
                      className="golf-btn el-mark"
                      aria-label={g.status.resolved
                        ? 'Mark this fault unresolved'
                        : 'Mark this fault resolved'}
                      onClick={(e) => {
                        e.stopPropagation();   // or the row collapses under the tap
                        if (marking) return;
                        setMarking(g.triageId);
                        setErrorResolved(g.triageId, !g.status.resolved)
                          .finally(() => setMarking(null));
                      }}
                      onKeyDown={(e) => {
                        if (e.key !== 'Enter' && e.key !== ' ') return;
                        e.preventDefault();
                        e.stopPropagation();
                        e.currentTarget.click();
                      }}
                    >
                      {marking === g.triageId
                        ? 'Saving…'
                        : g.status.resolved ? 'Mark unresolved' : 'Mark resolved'}
                    </span>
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
