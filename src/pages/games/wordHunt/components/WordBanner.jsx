/**
 * WordBanner — the strip above the grid: the word under your finger, or the
 * verdict on the last one.
 *
 * ── THE WORD YOU ARE SPELLING COMES FIRST ────────────────────────────────────
 *
 * "When someone finds a word that isn't a word and they are trying to find
 * another word, the user should be able to see what they are spelling before
 * they let go."
 *
 * Both boards showed the live trace only while NO verdict was up - and in the
 * room the verdict never came down (no timer), so from the first word on the
 * player traced blind. Here the trace wins: while there is a path there is a
 * word being spelled, and that is the thing the eye needs. The verdict is for
 * the moment after you let go, and it gets its own timer in each screen.
 *
 * Shared by the solo board and the room, which used to carry two copies of
 * this markup and drifted on exactly this rule.
 */
export default function WordBanner({ banner, currentWord }) {
  return (
    <div className="wh-banner-area">
      {currentWord
        ? <div className="wh-banner current">{currentWord}</div>
        : banner && <div className={`wh-banner ${banner.kind}`} key={banner.id}>{banner.text}</div>}
    </div>
  );
}
