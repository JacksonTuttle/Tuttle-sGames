import { useState } from 'react';
import { auth } from '../firebase';
import { reportPlayer, MAX_REASON, REPORT_KINDS } from '../utils/social/photoReports';
import { closeReport } from '../utils/social/reportPrompt';
import { isGuest } from '../utils/social/guest';
// Imported by the host too, which is what puts it in the CSS every screen
// loads; here as well so sharedCssLoaded.test.js can see that every class
// this renders has its stylesheet on the route. Vite emits it once.
import './ReportPhotoSheet.css';

/**
 * ReportSheetBody — the sheet itself: report a player, or block them.
 *
 * Split from ReportPhotoSheet (the host) so that none of this is in the
 * FIRST LOAD. The host is mounted on every screen and has to be in the entry
 * chunk; the sheet is opened perhaps once a month, and its JSX, the kinds
 * table and the block store were 0.7kB of every launch on mobile data — over
 * the budget, and paid by people who will never press the button. The host
 * lazy-loads this the moment a target is set, which is a tap before the
 * player can read the question anyway.
 *
 * ── IT DOES NOT SAY WHETHER YOU ALREADY REPORTED THEM ───────────────────────
 *
 * The rules make reports admin-read-only, so this genuinely cannot tell — and
 * that is the right way round. A reporter being able to check on their report
 * is a step from there to the reported person finding out who complained, and
 * a report button that identifies you is one that stops being used by exactly
 * the people it is for.
 */
export default function ReportSheetBody({ target }) {
  const [kind, setKind] = useState('photo');
  const [reason, setReason] = useState('');
  const [state, setState] = useState('idle');   // idle | sending | sent | blocking | blocked | error

  const dismiss = () => {
    closeReport();
    setKind('photo');
    setReason('');
    setState('idle');
  };

  const send = async () => {
    setState('sending');
    try {
      await reportPlayer({
        reporterUid: auth.currentUser?.uid,
        targetUid: target.uid,
        targetName: target.name,
        kind,
        reason: reason.trim(),
      });
      setState('sent');
    } catch {
      setState('error');
    }
  };

  const block = async () => {
    setState('blocking');
    try {
      // Loaded on the tap: blocks.js and what it pulls in are not part of
      // the first load, which sits exactly on its budget.
      const { blockPlayer } = await import('../utils/social/blocks');
      await blockPlayer(auth.currentUser?.uid, target.uid);
      setState('blocked');
    } catch {
      setState('error');
    }
  };

  const busy = state === 'sending' || state === 'blocking';

  return (
    <div className="report-sheet-overlay" onClick={dismiss}>
      <div className="report-sheet" onClick={e => e.stopPropagation()}>
        {state === 'sent' ? (
          <>
            <h3 className="report-sheet-title">Thanks for telling us</h3>
            <p className="report-sheet-body">
              An admin will take a look at {target.name}. You do not need to do
              anything else, and they are not told who reported them.
            </p>
            <button className="golf-btn primary" style={{ width: '100%' }} onClick={dismiss}>
              Done
            </button>
          </>
        ) : state === 'blocked' ? (
          <>
            <h3 className="report-sheet-title">{target.name} is blocked</h3>
            <p className="report-sheet-body">
              They can&apos;t message you, send you friend requests or invite you
              to games, and you won&apos;t see what they say in a room. You can
              undo this in Settings.
            </p>
            <button className="golf-btn primary" style={{ width: '100%' }} onClick={dismiss}>
              Done
            </button>
          </>
        ) : (
          <>
            <h3 className="report-sheet-title">Report {target.name}?</h3>
            <p className="report-sheet-body">
              Tell an admin what&apos;s wrong. Nobody is told who reported it.
            </p>
            <div className="report-sheet-kinds" role="radiogroup" aria-label="What's wrong">
              {REPORT_KINDS.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={kind === id}
                  className={`report-sheet-kind${kind === id ? ' on' : ''}`}
                  onClick={() => setKind(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            {/* Optional on purpose. A required box is a reason not to report,
                and the uid is the fact that matters — an admin is going to look
                at the player themselves either way. */}
            <textarea
              className="report-sheet-reason"
              placeholder="What's wrong? (optional)"
              rows={2}
              maxLength={MAX_REASON}
              value={reason}
              onChange={e => setReason(e.target.value)}
            />
            {state === 'error' && (
              <p className="golf-error" style={{ margin: '0 0 8px' }}>
                That didn&apos;t send. Please try again.
              </p>
            )}
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className="golf-btn danger"
                style={{ flex: 1 }}
                disabled={busy}
                onClick={send}
              >
                {state === 'sending' ? 'Sending…' : 'Report'}
              </button>
              <button className="golf-btn" style={{ flex: 1 }} disabled={busy} onClick={dismiss}>
                Cancel
              </button>
            </div>
            {/* Members only: the rules refuse a guest's block, and a guest
                session is a throwaway that a block would outlive by minutes. */}
            {!isGuest() && (
              <button
                className="golf-btn report-sheet-block"
                disabled={busy}
                onClick={block}
              >
                {state === 'blocking' ? 'Blocking…' : `Block ${target.name}`}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
