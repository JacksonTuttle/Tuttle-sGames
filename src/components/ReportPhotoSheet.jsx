import { useCallback, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { auth } from '../firebase';
import { reportPhoto, MAX_REASON } from '../utils/social/photoReports';
import { reportTarget, closeReport, watchReportPrompt } from '../utils/social/reportPrompt';
import './ReportPhotoSheet.css';

/**
 * ReportPhotoSheet — mounted once, beside GlobalDMToast, for the whole app.
 *
 * ── WHY ONE HOST AND NOT A CONTROL ON EACH AVATAR ───────────────────────────
 *
 * The gesture lives on PlayerAvatar because that is the one component every
 * photo in the app goes through. The SHEET cannot live there: a leaderboard is
 * twenty avatars, and twenty components each holding a full-screen portal is
 * twenty ways for the wrong one to open. So the avatar asks (reportPrompt.js)
 * and this answers.
 *
 * ── IT DOES NOT SAY WHETHER YOU ALREADY REPORTED THEM ───────────────────────
 *
 * The rules make reports admin-read-only, so this genuinely cannot tell — and
 * that is the right way round. A reporter being able to check on their report
 * is a step from there to the reported person finding out who complained, and
 * a report button that identifies you is one that stops being used by exactly
 * the people it is for.
 */
export default function ReportPhotoSheet() {
  const subscribe = useCallback((cb) => watchReportPrompt(cb), []);
  const target = useSyncExternalStore(subscribe, reportTarget, reportTarget);

  const [reason, setReason] = useState('');
  const [state, setState] = useState('idle');   // idle | sending | sent | error

  if (!target) return null;

  const dismiss = () => {
    closeReport();
    setReason('');
    setState('idle');
  };

  const send = async () => {
    setState('sending');
    try {
      await reportPhoto({
        reporterUid: auth.currentUser?.uid,
        targetUid: target.uid,
        targetName: target.name,
        reason: reason.trim(),
      });
      setState('sent');
    } catch {
      setState('error');
    }
  };

  return createPortal((
    <div className="report-sheet-overlay" onClick={dismiss}>
      <div className="report-sheet" onClick={e => e.stopPropagation()}>
        {state === 'sent' ? (
          <>
            <h3 className="report-sheet-title">Thanks for telling us</h3>
            <p className="report-sheet-body">
              An admin will look at {target.name}&apos;s photo. You do not need to do
              anything else, and they are not told who reported them.
            </p>
            <button className="golf-btn primary" style={{ width: '100%' }} onClick={dismiss}>
              Done
            </button>
          </>
        ) : (
          <>
            <h3 className="report-sheet-title">Report this photo?</h3>
            <p className="report-sheet-body">
              Tell an admin that {target.name}&apos;s profile picture shouldn&apos;t be
              here. Nobody is told who reported it.
            </p>
            {/* Optional on purpose. A required box is a reason not to report,
                and the uid is the fact that matters — an admin is going to look
                at the picture themselves either way. */}
            <textarea
              className="report-sheet-reason"
              placeholder="What's wrong with it? (optional)"
              rows={3}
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
                disabled={state === 'sending'}
                onClick={send}
              >
                {state === 'sending' ? 'Sending…' : 'Report'}
              </button>
              <button className="golf-btn" style={{ flex: 1 }} onClick={dismiss}>
                Cancel
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  ), document.body);
}
