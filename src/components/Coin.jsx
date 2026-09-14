/**
 * Coin — the app's currency mark, drawn rather than typed.
 *
 * ── WHY THIS IS NOT THE 🪙 EMOJI ─────────────────────────────────────────────
 *
 * It was, in 106 places. The coin emoji is U+1FA99, added to Unicode in 2020,
 * and a desktop whose emoji font predates that — Windows 10 with the Segoe UI
 * Emoji it shipped with, most Linux desktops — has no glyph for it and draws
 * the fallback box instead. So every price, balance and payout in the game
 * read "▯ 1,000" on a monitor, and never on a phone, which is why nobody here
 * saw it until the owner opened the site on one: "the coins on desktop do not
 * look like coins. They just look like boxes."
 *
 * A fallback emoji font was the obvious fix and is the wrong one: the font
 * list is consulted before the system's own emoji font, so every phone would
 * download the whole thing (Noto Color Emoji is about ten megabytes) for a
 * glyph it already has. An inline SVG weighs nothing, renders the same on
 * every device, and is the app's own gold rather than whichever vendor's
 * coin the platform happens to draw.
 *
 * ── AND WHY IT IS THIS PLAIN ────────────────────────────────────────────────
 *
 * The first draft had a radial gradient, a stroked inner ring and an inline
 * style object. It is on the home page, so it is in the FIRST LOAD, and that
 * draft put the entry chunk 0.3kB over its budget — the ship refused it.
 * Three circles and a dollar sign read as a coin at text size just as well;
 * the styling lives in index.css as `.coin-mark`, which gzips to nothing.
 *
 * Sized in em so it follows the text it sits in. `coinText()` in
 * utils/coinText.jsx swaps the emoji for this inside display strings.
 */
export default function Coin({ size = '1em', className = '', title = 'coins' }) {
  return (
    <svg className={`coin-mark ${className}`.trim()} width={size} height={size}
      viewBox="0 0 24 24" role="img" aria-label={title}>
      <circle cx="12" cy="12" r="11" fill="#9a6d12" />
      <circle cx="12" cy="11.3" r="10" fill="#f2c14e" />
      <circle cx="9.5" cy="8.5" r="4" fill="#ffe9a3" opacity="0.7" />
      <text x="12" y="15.6" textAnchor="middle" fontFamily="serif" fontWeight="700"
        fontSize="11" fill="#8a5f0e">$</text>
    </svg>
  );
}
