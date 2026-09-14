import { useState } from 'react';
import PlayerAvatar from './PlayerAvatar';
import { adminListPhotos, adminClearPhoto } from '../utils/social/photoModeration';
import { primePhoto } from '../utils/social/photoDirectory';
import { adminSummarisePhotoReports, adminClearReportsFor } from '../utils/social/photoReports';

/**
 * PhotoModeration — every profile photo in the app, on one screen, with a
 * button to take any of them down.
 *
 * ── WHY THIS EXISTS WHEN THERE IS ALREADY AN AUTOMATIC CHECK ────────────────
 *
 * setProfilePhoto runs Cloud Vision SafeSearch before a photo is written, and
 * that is what stops the obvious cases. But the thresholds are a judgement:
 * "racy" is deliberately held at LIKELY, because at POSSIBLE Vision refuses
 * ordinary beach and swimming photographs and this is a family app whose
 * pictures are largely exactly that. A photo that is unpleasant without being
 * explicit therefore gets through by design, and something has to be able to
 * take it down afterwards.
 *
 * See photoModeration.js for why this is a gallery of everything rather than a
 * queue of reports.
 *
 * ── THE PICTURES ARE SHOWN AT A SIZE YOU CAN ACTUALLY JUDGE ─────────────────
 *
 * 72px, not the 30px an avatar is drawn at elsewhere. The whole job of this
 * panel is deciding whether a photo is all right, and a thumbnail small enough
 * to be ambiguous means either squinting or tapping through to something else
 * — and a check that is awkward is a check that stops being done.
 */
export default function PhotoModeration() {
  const [photos, setPhotos] = useState(null);
  // uid -> how many DISTINCT people reported them. Not who: a reporter being
  // identifiable to the person they reported is how a report button stops
  // being used, so the panel never learns it either.
  const [reports, setReports] = useState({});
  const [kinds, setKinds] = useState({});   // uid -> ['name', 'chat'] — what was reported
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  // Which uid is one tap from being cleared. Taking a photo down is not
  // reversible — the player has to upload it again — so it asks, in the row,
  // rather than opening a modal over a list you are in the middle of reading.
  const [confirming, setConfirming] = useState(null);

  const load = async () => {
    setError('');
    try {
      const list = await adminListPhotos();
      /**
       * Hand the pictures we just read to the directory rather than letting
       * every row look its own up again.
       *
       * Two reasons, and the second is the important one. It saves a second
       * round of queries for values this panel is already holding — but more
       * than that, it keeps the rule that a photo on screen came from
       * users/{uid}.photoURL with no exceptions. Drawing these with a plain
       * <img src={p.photoURL}> would have been the shorter code and would have
       * been the first crack in "there is exactly one renderer", which is the
       * property avatarSource.test.jsx exists to keep true. These values ARE
       * the moderated field — adminListPhotos read them straight off the user
       * documents — so seeding them is not a way round anything.
       */
      for (const p of list) primePhoto(p.uid, p.photoURL);

      /**
       * ── THE REPORTS ARE A SORT KEY, NOT A SECOND SCREEN ──────────────────
       *
       * A separate "reported photos" queue would be a page that is empty every
       * day until the one day it matters, and a page like that is one nobody
       * has the habit of opening. So reported faces float to the top of the
       * gallery an admin already looks at, with a count beside them.
       *
       * Reports are loaded SECOND and never block the photos. If the reports
       * query fails the panel is still a working takedown screen — losing the
       * ordering is an inconvenience, losing the gallery is losing the tool.
       */
      let counts = {};
      let kindsByUid = {};
      try { ({ counts, kinds: kindsByUid } = await adminSummarisePhotoReports()); } catch { counts = {}; kindsByUid = {}; }
      setReports(counts);
      setKinds(kindsByUid);
      setPhotos([...list].sort((a, b) => (counts[b.uid] || 0) - (counts[a.uid] || 0)));
    } catch (e) {
      setError(`Could not load photos${e?.code ? ` (${e.code})` : ''}.`);
      setPhotos([]);
    }
  };

  const clear = async (uid) => {
    setBusy(uid);
    setError('');
    try {
      await adminClearPhoto(uid);
      // The photo is gone, so the reports about it are answered. Leaving them
      // would keep a face that has already been dealt with floating to the top
      // of this panel, and a queue that shows finished work stops being read.
      await adminClearReportsFor(uid);
      // Drop the row rather than re-reading the list. A re-read costs a
      // hundred-document query for one change, and leaving the row in place
      // with the picture still in it is exactly the ambiguity a takedown
      // screen must not have.
      setPhotos(list => list.filter(p => p.uid !== uid));
    } catch (e) {
      setError(`Could not remove that photo${e?.code ? ` (${e.code})` : ''}.`);
    }
    setConfirming(null);
    setBusy(null);
  };

  /** Clear the flags without touching the photo. */
  const dismiss = async (uid) => {
    setBusy(uid);
    setError('');
    try {
      await adminClearReportsFor(uid);
      setReports(r => ({ ...r, [uid]: 0 }));
    } catch (e) {
      setError(`Could not clear those reports${e?.code ? ` (${e.code})` : ''}.`);
    }
    setBusy(null);
  };

  return (
    <>
      <h2 className="settings-section-label">
        Admin — Profile Photos{photos ? ` (${photos.length})` : ''}
      </h2>
      <div className="settings-toggle-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
        <span className="settings-toggle-hint">
          Every profile photo in the app. Each one was checked by Google Vision before it
          was saved, but that check is deliberately lenient about ordinary beach and
          swimming photos, so anything it waved through that shouldn&apos;t have been is
          taken down here, and so is anything a player has flagged with ⚑. Removing one is
          permanent — the player has to upload again.
        </span>

        {error && <span className="golf-error">{error}</span>}

        {photos === null ? (
          <button className="admin-status-btn" onClick={load}>Load Photos</button>
        ) : photos.length === 0 ? (
          <span className="settings-toggle-hint">Nobody has a profile photo right now.</span>
        ) : photos.map(p => (
          <div
            key={p.uid}
            style={{
              display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
              padding: '8px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.04)',
              opacity: busy === p.uid ? 0.5 : 1,
            }}
          >
            {/* 72px, not the 30px an avatar is drawn at elsewhere: the whole
                job of this panel is deciding whether a photo is all right, and
                a thumbnail small enough to be ambiguous means a check that is
                awkward, which is a check that stops being done. */}
            <PlayerAvatar
              uid={p.uid}
              name={p.displayName || 'Player'}
              style={{ width: 72, height: 72, fontSize: '1.6rem', flexShrink: 0 }}
            />
            <span style={{
              flex: 1, minWidth: 90, fontSize: '0.85rem', fontWeight: 600,
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}>
              {p.displayName || p.uid.slice(0, 8)}
            </span>
            {reports[p.uid] > 0 && (
              <span
                className="settings-toggle-hint"
                style={{
                  fontSize: '0.72rem', fontWeight: 800, color: '#f87171',
                  border: '1px solid rgba(239,68,68,0.35)', borderRadius: 999,
                  padding: '2px 8px', whiteSpace: 'nowrap',
                }}
              >
                ⚑ {reports[p.uid]}
                {kinds[p.uid]?.length > 0 && ` · ${kinds[p.uid].join(', ')}`}
              </span>
            )}
            {confirming === p.uid ? (
              /**
               * THE TWO CHOICES TAKE THEIR OWN LINE, TOGETHER.
               *
               * Left to wrap on their own at 390px they did not fit beside a
               * 72px avatar and a name, so "Yes, remove" stayed on the row and
               * "Cancel" dropped underneath the picture on a line of its own —
               * which reads as an unrelated control rather than as the other
               * half of a question. Screenshotted, not reasoned about; the unit
               * tests were green through the whole thing because jsdom has no
               * layout engine and both buttons were present either way.
               *
               * flexBasis 100% makes the pair claim a full line deliberately
               * instead of wrapping by accident.
               */
              <div style={{ display: 'flex', gap: 8, flexBasis: '100%' }}>
                <button
                  className="admin-status-btn"
                  style={{
                    flex: 1,
                    background: 'rgba(239,68,68,0.18)', color: '#f87171',
                    border: '1px solid rgba(239,68,68,0.3)',
                  }}
                  disabled={busy === p.uid}
                  onClick={() => clear(p.uid)}
                >
                  Yes, remove
                </button>
                <button
                  className="admin-status-btn"
                  style={{ flex: 1 }}
                  onClick={() => setConfirming(null)}
                >
                  Cancel
                </button>
              </div>
            ) : (
              /**
               * THE ACTIONS STAY ON ONE LINE AS A GROUP.
               *
               * A flagged row has two buttons, and at 390px they do not fit
               * beside a 72px avatar, a name and the flag badge — so "It's
               * fine" stayed on the row and "Remove" dropped onto a line of its
               * own under the picture. Exactly the same orphaning as the
               * confirm pair above, found the same way: screenshotted, because
               * jsdom has no layout engine and every test was green with the
               * buttons in two different places.
               *
               * flexBasis only when there are two of them: a single Remove
               * button fits beside the name perfectly well, and giving it a
               * whole line would make every unflagged row taller for nothing.
               */
              <div style={{
                display: 'flex', gap: 8,
                ...(reports[p.uid] > 0 ? { flexBasis: '100%' } : null),
              }}>
                {/* The other verdict, and it has to exist. Most reports on a
                    family app will be about a photo that is perfectly fine, and
                    without a way to say so the only way to clear the flag is to
                    take down a picture that did nothing wrong. */}
                {reports[p.uid] > 0 && (
                  <button
                    className="admin-status-btn"
                    style={{ flex: 1 }}
                    disabled={busy === p.uid}
                    onClick={() => dismiss(p.uid)}
                  >
                    It&apos;s fine
                  </button>
                )}
                <button
                  className="admin-status-btn"
                  style={reports[p.uid] > 0 ? { flex: 1 } : undefined}
                  onClick={() => setConfirming(p.uid)}
                >
                  Remove
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
