import { useState } from 'react';
import PlayerAvatar from './PlayerAvatar';
import { adminListPhotos, adminClearPhoto } from '../utils/social/photoModeration';
import { primePhoto } from '../utils/social/photoDirectory';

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
      setPhotos(list);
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
          taken down here. Removing one is permanent — the player has to upload again.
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
              <button className="admin-status-btn" onClick={() => setConfirming(p.uid)}>
                Remove
              </button>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
