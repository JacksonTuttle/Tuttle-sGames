/**
 * photoCheck.test.js — the gate on profile pictures.
 *
 * ── WHAT THIS IS PROTECTING ─────────────────────────────────────────────────
 *
 * A profile photo renders next to its owner's name in DMs, room chat, lobbies,
 * standings and every leaderboard in the app — including in front of the
 * children who play it. Until this existed the browser wrote the field
 * straight to Firestore with no check of any kind.
 *
 * The verdict logic is tested here rather than against the live Cloud Vision
 * API for the usual reason plus a specific one: the interesting cases are the
 * ones where Vision answers badly — an error, an empty body, a value this code
 * has never seen — and those are exactly the answers a real API will not
 * produce on demand.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import {
  verdictFor, parseDataUrl, rank, THRESHOLDS, MAX_DATA_URL,
} from '../../../functions/lib/photoCheck.js';

/** A SafeSearch annotation with everything clear unless stated. */
const clear = (over = {}) => ({
  adult: 'VERY_UNLIKELY', racy: 'VERY_UNLIKELY', violence: 'VERY_UNLIKELY',
  medical: 'VERY_UNLIKELY', spoof: 'VERY_UNLIKELY', ...over,
});

describe('what gets refused', () => {
  it('REFUSES EXPLICIT PHOTOS at one notch stricter than the usual bar', () => {
    // ADULT is held at POSSIBLE rather than LIKELY because the two mistakes
    // cost different amounts: a false reject is ten seconds of annoyance, a
    // false accept is pornography beside a name in a family's chat.
    expect(verdictFor(clear({ adult: 'POSSIBLE' })).ok).toBe(false);
    expect(verdictFor(clear({ adult: 'LIKELY' })).ok).toBe(false);
    expect(verdictFor(clear({ adult: 'VERY_LIKELY' })).ok).toBe(false);
  });

  it('refuses violent ones', () => {
    expect(verdictFor(clear({ violence: 'LIKELY' })).ok).toBe(false);
    expect(verdictFor(clear({ violence: 'VERY_LIKELY' })).ok).toBe(false);
  });

  it('ALLOWS A MERELY POSSIBLY-RACY PHOTO, which is the holiday snap', () => {
    /**
     * The threshold most likely to be argued with, so the reasoning is pinned
     * rather than left in a comment. Vision calls ordinary swimming and beach
     * photographs POSSIBLY racy, and this is a family app whose pictures are
     * largely exactly that. Rejecting them would teach everybody the feature
     * is broken, and the pressure would be to switch moderation off entirely —
     * a worse outcome than the images it would have caught.
     */
    expect(verdictFor(clear({ racy: 'POSSIBLE' })).ok,
      'an ordinary beach photo would be rejected').toBe(true);
    expect(verdictFor(clear({ racy: 'LIKELY' })).ok).toBe(false);
  });

  it('ignores medical and spoof, which are not safety questions', () => {
    // "Spoof" means it looks like a meme. "Medical" flags a hospital bed.
    expect(verdictFor(clear({ spoof: 'VERY_LIKELY', medical: 'VERY_LIKELY' })).ok).toBe(true);
  });

  it('lets an ordinary photo through', () => {
    expect(verdictFor(clear()).ok, 'a clean photo was rejected').toBe(true);
  });

  it('says something a person can act on, never the raw API value', () => {
    const v = verdictFor(clear({ adult: 'VERY_LIKELY' }));
    expect(v.message).toMatch(/profile picture/i);
    expect(v.message, 'the API vocabulary leaked to the player')
      .not.toMatch(/VERY_LIKELY|SafeSearch|annotation/);
  });
});

describe('when the checker itself does not answer', () => {
  /**
   * ── THE FAILURE THAT WOULD NEVER BE NOTICED ──────────────────────────────
   *
   * If Vision errors, returns an empty body, or is switched off at the project
   * level, the tempting default is to let the photo through so the feature
   * "keeps working". That would mean an outage silently turns moderation off
   * and nobody finds out — the same shape as every green tick this repo has
   * had to replace with a measurement.
   *
   * An unchecked photo is refused. The player is told to try again.
   */
  it('REFUSES rather than allows when there is no annotation', () => {
    for (const bad of [null, undefined, '', 0, 'VERY_UNLIKELY', []]) {
      expect(verdictFor(bad).ok, `${JSON.stringify(bad)} was treated as a pass`)
        .toBe(false);
    }
  });

  it('and says so as "try again" rather than blaming the photo', () => {
    // The picture may be perfectly fine; what failed was the check.
    expect(verdictFor(null).message).toMatch(/try again/i);
    expect(verdictFor(null).reason).toBe('unchecked');
  });

  it('TREATS A VALUE IT HAS NEVER SEEN AS UNCHECKED, not as a pass', () => {
    // The same fail-closed rule one level down. If Vision starts answering
    // with a likelihood this code does not know, the honest reading is that
    // this category was not evaluated — so it refuses rather than assuming the
    // unknown value is a mild one.
    expect(rank('BANANA')).toBe(-1);
    const v = verdictFor(clear({ adult: 'BANANA' }));
    expect(v.ok, 'an unrecognised likelihood was read as clean').toBe(false);
    expect(v.reason).toBe('unchecked');
  });

  it('and a category that is simply missing is unchecked too', () => {
    // An empty object, or a response destructured one field too shallow, gives
    // `undefined` for every category — which used to rank as UNKNOWN, fall
    // below every threshold, and approve the photo.
    const { adult, ...withoutAdult } = clear();
    expect(adult).toBeTruthy();
    expect(verdictFor(withoutAdult).ok, 'a missing category was read as clean').toBe(false);
    expect(verdictFor({}).ok).toBe(false);
  });

  it('and UNKNOWN is not a pass — it means Vision could not tell', () => {
    // The subtlest of the three. UNKNOWN is a real value Vision returns, it
    // sits at the BOTTOM of the scale, and it therefore clears every threshold
    // while meaning the opposite of clean.
    expect(verdictFor(clear({ adult: 'UNKNOWN' })).ok,
      'an undetermined category was read as clean').toBe(false);
  });
});

describe('what is even allowed to be submitted', () => {
  const jpeg = (bytes = 'AAAA') => `data:image/jpeg;base64,${bytes}`;

  it('ACCEPTS ONLY IMAGE BYTES, never a URL', () => {
    /**
     * photoURL is rendered into an <img> all over the app. Approving a link is
     * approving whatever it serves TODAY — the destination can change the
     * moment it has been accepted — so only inline bytes are allowed. It also
     * shuts out `data:text/html`, which would otherwise be a stored script in
     * a field every screen renders.
     */
    expect(parseDataUrl('https://example.com/cat.jpg').ok,
      'a remote URL was accepted, and its contents can change after approval')
      .toBe(false);
    expect(parseDataUrl('data:text/html;base64,PHNjcmlwdD4=').ok,
      'a non-image data URL was accepted').toBe(false);
    expect(parseDataUrl('javascript:alert(1)').ok).toBe(false);
    expect(parseDataUrl(jpeg()).ok).toBe(true);
  });

  it('takes the formats a browser canvas actually produces', () => {
    expect(parseDataUrl('data:image/png;base64,AAAA').ok).toBe(true);
    expect(parseDataUrl('data:image/webp;base64,AAAA').ok).toBe(true);
    expect(parseDataUrl('data:image/gif;base64,AAAA').ok,
      'an animated format slipped through').toBe(false);
  });

  it('BOUNDS THE SIZE ON THE SERVER, not only in the browser', () => {
    // The browser downscales to a 256px square before sending, which lands
    // around 10-30KB — but the browser is not the only thing that can call
    // this, and the string has to fit inside a Firestore document.
    expect(parseDataUrl(jpeg('A'.repeat(MAX_DATA_URL))).ok,
      'an oversized payload was accepted').toBe(false);
    expect(parseDataUrl(jpeg('A'.repeat(1000))).ok).toBe(true);
  });

  it('refuses nothing at all, without throwing', () => {
    for (const bad of [null, undefined, '', 42, {}, []]) {
      expect(parseDataUrl(bad).ok).toBe(false);
      expect(parseDataUrl(bad).message).toBeTruthy();
    }
  });

  it('rejects a data URL with rubbish where the base64 should be', () => {
    expect(parseDataUrl('data:image/jpeg;base64,not base64!!').ok).toBe(false);
  });
});

describe('the file is loadable on a Cloud Functions runtime', () => {
  it('imports nothing, so it can be tested here and run there', () => {
    // Same constraint as codes.js: this is loaded by the function AND by this
    // suite, so an import of firebase-admin or the Vision client would make it
    // untestable in one place and unloadable in the other.
    const src = fs.readFileSync('functions/lib/photoCheck.js', 'utf8');
    expect(src, 'photoCheck.js grew an import and can no longer be unit tested')
      .not.toMatch(/^\s*import\s/m);
  });

  it('holds the thresholds where a person can find them', () => {
    expect(THRESHOLDS.adult).toBe('POSSIBLE');
    expect(THRESHOLDS.racy).toBe('LIKELY');
    expect(THRESHOLDS.violence).toBe('LIKELY');
  });
});
