import { lazy, Suspense, useCallback, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { reportTarget, watchReportPrompt } from '../utils/social/reportPrompt';
import './ReportPhotoSheet.css';

// The sheet's JSX, the report kinds and the block store, none of which belong
// in the first load — see ReportSheetBody.
const ReportSheetBody = lazy(() => import('./ReportSheetBody'));

/**
 * ReportPhotoSheet — the host for "report or block this player", mounted once
 * beside GlobalDMToast for the whole app.
 *
 * The file keeps its name because every avatar in the app reaches it through
 * reportPrompt.js and the mount in App.jsx; what changed is the question. It
 * asked "report this photo?" because the photo was the one thing a stranger
 * could put in front of a child. With the site about to be advertised, a name
 * and a sentence in chat are the other two, and the answer a player most needs
 * is not a report at all — it is to never hear from that person again, which
 * is the Block button in ReportSheetBody, and it works without an admin being
 * awake.
 *
 * ── WHY ONE HOST AND NOT A CONTROL ON EACH AVATAR ───────────────────────────
 *
 * The gesture lives on PlayerAvatar because that is the one component every
 * photo in the app goes through. The SHEET cannot live there: a leaderboard is
 * twenty avatars, and twenty components each holding a full-screen portal is
 * twenty ways for the wrong one to open. So the avatar asks (reportPrompt.js)
 * and this answers.
 *
 * The stylesheet is imported HERE, not in the body: it has to be in the CSS
 * every screen loads (see the note at the top of it), and a lazy chunk's CSS
 * arrives with the chunk.
 */
export default function ReportPhotoSheet() {
  const subscribe = useCallback((cb) => watchReportPrompt(cb), []);
  const target = useSyncExternalStore(subscribe, reportTarget, reportTarget);
  if (!target) return null;
  // THE PORTAL STAYS HERE, in the entry. When it moved into the lazy body,
  // nothing in the entry chunk imported react-dom any more, so Rollup gave
  // its CommonJS wrapper a chunk of its own, shared by the two lazy screens
  // that use it - named "index-*.js", which is the pattern perf-budget.mjs
  // uses to find the ONE entry chunk. The budget check failed on "found 2".
  return createPortal((
    <Suspense fallback={null}>
      <ReportSheetBody target={target} />
    </Suspense>
  ), document.body);
}
