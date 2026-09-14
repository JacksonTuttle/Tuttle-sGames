/**
 * LifeRing — the slots reel's life-ring symbol, drawn rather than typed.
 *
 * Same problem as Coin.jsx, one year younger: 🛟 is U+1F6DF, added to Unicode
 * in 2021, so it is a box on every desktop whose emoji font stopped before
 * then. On the reels it sat two cells from the coin, so a Windows player saw
 * a machine with two kinds of empty square spinning past. The other reel
 * symbols (turtle, chest, anchor, diamond) are ten years older and are fine.
 */
export default function LifeRing({ size = '1em', title = 'Life Ring' }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" role="img" aria-label={title}
      style={{ display: 'inline-block', verticalAlign: '-0.15em', flexShrink: 0 }}
    >
      <circle cx="12" cy="12" r="10" fill="#f4f1e8" stroke="#b9b2a3" strokeWidth="1" />
      {/* Four red quarters, the way a ring is painted. */}
      <path d="M12 2a10 10 0 0 1 7.07 2.93L14.83 9.17A4 4 0 0 0 12 8V2z" fill="#e0452e" />
      <path d="M22 12a10 10 0 0 1-2.93 7.07l-4.24-4.24A4 4 0 0 0 16 12h6z" fill="#e0452e" />
      <path d="M12 22a10 10 0 0 1-7.07-2.93l4.24-4.24A4 4 0 0 0 12 16v6z" fill="#e0452e" />
      <path d="M2 12a10 10 0 0 1 2.93-7.07l4.24 4.24A4 4 0 0 0 8 12H2z" fill="#e0452e" />
      <circle cx="12" cy="12" r="4" fill="#0b1f2a" />
      <circle cx="12" cy="12" r="10" fill="none" stroke="#8c8577" strokeWidth="0.8" />
    </svg>
  );
}
