/**
 * photoCheck.js — is this picture allowed to be somebody's face in this app?
 *
 * ── WHY THE DECISION LIVES HERE AND NOT IN THE FUNCTION ─────────────────────
 *
 * Same arrangement as codes.js: the interesting parts are the bounds and the
 * verdict, both of which are pure functions of data, and neither of which
 * should need a Cloud Vision bill to test. index.js keeps the network call and
 * the write; everything that can be got wrong is here, next to its tests.
 *
 * ── WHY A SERVER DECIDES AT ALL ─────────────────────────────────────────────
 *
 * The browser used to write `users/{uid}.photoURL` straight to Firestore, so
 * any check in the app was advice: a person with developer tools open skips it
 * in seconds. The rules now refuse that field to the client entirely and the
 * Admin SDK — which bypasses rules — is the only thing that can set it. This
 * file is what stands between the upload and that write.
 */

/**
 * Cloud Vision reports each category on a six-point scale rather than as a
 * score, so the thresholds are named rather than numeric.
 */
export const LIKELIHOOD = [
  'UNKNOWN', 'VERY_UNLIKELY', 'UNLIKELY', 'POSSIBLE', 'LIKELY', 'VERY_LIKELY',
];

/** Where a category sits on that scale; -1 for anything unrecognised. */
export const rank = (value) => LIKELIHOOD.indexOf(String(value || 'UNKNOWN'));

/**
 * ── THE THRESHOLDS, AND WHY THEY ARE NOT ALL THE SAME ───────────────────────
 *
 * The two mistakes cost very different amounts here, and the difference should
 * decide the numbers rather than a shrug at the default.
 *
 * A FALSE REJECT is an annoyance: somebody is told their photo was not
 * accepted, and picks another. Recoverable in ten seconds.
 *
 * A FALSE ACCEPT puts a pornographic image next to a name in a family's chat,
 * where children are playing. Not recoverable, and the whole reason this
 * exists.
 *
 * So ADULT is held at POSSIBLE — one notch stricter than the usual LIKELY —
 * because that asymmetry justifies erring toward the annoyance.
 *
 * RACY is held at LIKELY rather than POSSIBLE on purpose, and it is the one
 * threshold most likely to be argued with. Vision flags ordinary holiday and
 * swimming photographs as POSSIBLY racy, and this is a family app whose photos
 * are largely exactly that. At POSSIBLE it would reject half the honest
 * uploads, everybody would learn the feature is broken, and the pressure would
 * be to switch the whole thing off — which is a worse outcome than the images
 * it would have caught.
 *
 * MEDICAL and SPOOF are not consulted. Spoof means "this looks like a meme",
 * which is not a safety question, and medical flags things like a photo taken
 * in a hospital bed.
 */
export const THRESHOLDS = { adult: 'POSSIBLE', racy: 'LIKELY', violence: 'LIKELY' };

/** The values that count as Vision having actually answered. UNKNOWN is
 *  excluded deliberately — it means "could not determine", not "fine". */
const ANSWERED = LIKELIHOOD.slice(1);

/** A sentence for the person, per category — never the raw API value. */
const WHY = {
  adult: 'That photo looks explicit, so it cannot be used as a profile picture.',
  racy: 'That photo is a bit racy for a profile picture here.',
  violence: 'That photo looks violent, so it cannot be used as a profile picture.',
};

/**
 * The verdict on one SafeSearch annotation.
 *
 * AN ANNOTATION THAT DID NOT ARRIVE IS A REFUSAL, not a pass. If Vision
 * answers with an error, an empty body, or a shape this does not recognise,
 * the safe reading is "nobody checked this" — and the entire point of the
 * feature is that nothing reaches a profile unchecked. Defaulting to allow
 * would mean a Vision outage silently turns moderation off, which is exactly
 * the failure that never gets noticed.
 */
export function verdictFor(annotation) {
  const unchecked = {
    ok: false, reason: 'unchecked',
    message: 'Could not check that photo just now. Please try again.',
  };
  if (!annotation || typeof annotation !== 'object' || Array.isArray(annotation)) {
    return unchecked;
  }
  /**
   * ── EVERY CATEGORY MUST HAVE ACTUALLY ANSWERED ───────────────────────────
   *
   * The first version only guarded against a missing annotation and then read
   * the categories off it. An empty object — or an empty ARRAY, which is what
   * a Vision response destructured one field too shallow gives you — sailed
   * through: every category came back `undefined`, `undefined` ranks as
   * UNKNOWN, UNKNOWN is below every threshold, so all three "passed" and the
   * photo was approved unchecked.
   *
   * That is the exact failure this file exists to prevent, and it was caught
   * by its own test rather than by reading it. So a category that did not come
   * back with a likelihood this code recognises means nobody checked, and
   * nobody checked means no.
   */
  for (const category of Object.keys(THRESHOLDS)) {
    // THE RAW VALUE, NOT rank(). `rank` coerces a missing value to UNKNOWN,
    // which scores 0 and therefore reads as "recognised" — so checking the
    // rank here still let a category that never came back count as answered.
    // Second attempt at the same bug, caught by the same test.
    //
    // UNKNOWN is not a pass either: Vision returns it when it could not make a
    // determination, which is the definition of unchecked.
    if (!ANSWERED.includes(annotation[category])) return unchecked;
  }
  for (const [category, threshold] of Object.entries(THRESHOLDS)) {
    if (rank(annotation[category]) >= rank(threshold)) {
      return { ok: false, reason: category, message: WHY[category] };
    }
  }
  return { ok: true };
}

/**
 * The largest data URL that may be submitted.
 *
 * The client downscales to a 256px square JPEG at quality 0.82 before it ever
 * sends anything, which lands around 10-30KB. 400KB is generous headroom for
 * that and still far under Firestore's 1MB document limit, which this string
 * has to live inside — see profilePhoto.js for why the image is in the
 * document rather than in Storage.
 *
 * The bound is here rather than only in the browser because the browser is not
 * the only thing that can call this.
 */
export const MAX_DATA_URL = 400 * 1024;

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Pull the bytes out of a data URL, or say why not.
 *
 * Strict about the prefix on purpose. `photoURL` is rendered into an <img> all
 * over the app, so a value that is not an image data URL at all — an
 * `http://` address pointing at something that can change after it was
 * approved, or worse a `data:text/html` — must not reach the field. Approving
 * a URL is approving whatever it serves TODAY; approving bytes is approving
 * the bytes.
 */
export function parseDataUrl(value) {
  if (typeof value !== 'string' || !value) {
    return { ok: false, message: 'No photo was sent.' };
  }
  if (value.length > MAX_DATA_URL) {
    return { ok: false, message: 'That photo is too large.' };
  }
  const m = /^data:([a-z]+\/[a-z0-9+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(value);
  if (!m) {
    return { ok: false, message: 'That is not an image file.' };
  }
  const [, mime, b64] = m;
  if (!ALLOWED_TYPES.includes(mime)) {
    return { ok: false, message: 'That image type is not supported.' };
  }
  return { ok: true, mime, base64: b64 };
}
