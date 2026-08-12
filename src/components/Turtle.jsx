/**
 * Turtle — the turtle himself, drawn in SVG.
 *
 * SVG rather than a 3D model, and rather than an emoji. The car skins and golf
 * balls are real Three.js meshes and look wonderful, but every one of them cost
 * a day and shares a hard budget of eight WebGL contexts; a turtle that has to
 * appear beside a quest board, in a shop preview and eventually on a battle
 * screen cannot be holding one of those. An emoji would have shipped in a
 * minute and looked like a placeholder next to the golf card forever.
 *
 * So: two colours, four patterns, and a shape with enough character to be
 * worth naming. Everything is driven by props, which is what makes shop
 * cosmetics a data change later rather than a rewrite.
 *
 * `mood` is what he is doing, and it is the whole animation system:
 *   idle      at home, bobbing
 *   walking   out on a quest, legs going
 *   happy     just came home with something
 *   sad       came home light
 * Reduced motion turns all of it off — the turtle still reads perfectly still.
 */
import { colorById } from '../utils/turtle';
import './Turtle.css';

export default function Turtle({
  color = 'moss', pattern = 'plates', mood = 'idle', size = 160, gear = 'plain',
}) {
  const c = colorById(color);
  return (
    <div className={`tt-turtle tt-mood-${mood}`} style={{ width: size, height: size * 0.8 }}>
      <svg viewBox="0 0 200 160" className="tt-svg" aria-hidden="true">
        <defs>
          <radialGradient id={`sh-${color}`} cx="38%" cy="30%">
            <stop offset="0%" stopColor={lighten(c.shell, 34)} />
            <stop offset="70%" stopColor={c.shell} />
            <stop offset="100%" stopColor={darken(c.shell, 22)} />
          </radialGradient>
        </defs>

        {/* Back flippers — behind the shell, so they read as the far side. */}
        <g className="tt-legs-back">
          <ellipse cx="52" cy="118" rx="17" ry="11" fill={darken(c.skin, 14)} />
          <ellipse cx="150" cy="118" rx="17" ry="11" fill={darken(c.skin, 14)} />
        </g>

        {/* Head — on its own group so it can crane forward when he walks. */}
        <g className="tt-head">
          <ellipse cx="168" cy="78" rx="24" ry="20" fill={c.skin} />
          <ellipse cx="176" cy="70" rx="4.4" ry="5" fill="#1b2430" className="tt-eye" />
          <ellipse cx="177.4" cy="68.4" rx="1.5" ry="1.7" fill="#fff" />
          {/* A mouth that only shows when there is something to show. */}
          <path className="tt-mouth" d="M170 88 q7 5 14 0" stroke="#1b2430"
            strokeWidth="2" fill="none" strokeLinecap="round" />
        </g>

        {/* Front flippers. */}
        <g className="tt-legs-front">
          <ellipse cx="70" cy="126" rx="19" ry="12" fill={c.skin} />
          <ellipse cx="134" cy="126" rx="19" ry="12" fill={c.skin} />
        </g>

        {/* Tail. */}
        <path d="M30 96 q-16 6 -18 16 q14 -2 22 -8 Z" fill={darken(c.skin, 10)} />

        {/* The shell. */}
        <g className="tt-shell">
          <ellipse cx="100" cy="88" rx="76" ry="52" fill={`url(#sh-${color})`} />
          <ellipse cx="100" cy="88" rx="76" ry="52" fill="none"
            stroke={darken(c.shell, 34)} strokeWidth="3" />
          {shellPattern(pattern, c)}
          {/* The rim, which is what makes it read as a shell rather than a dome. */}
          <path d="M24 92 q76 44 152 0" fill="none" stroke={darken(c.shell, 34)} strokeWidth="3" />
          <path d="M24 92 q76 44 152 0" fill={darken(c.shell, 12)} opacity="0.55" />
        </g>

        {gearFor(gear)}
      </svg>
    </div>
  );
}

/**
 * The kit he picks up as you upgrade him — straight off the banner, which
 * shows exactly this progression: a hat, then goggles, then a pack, then a
 * jetpack. Each tier keeps everything below it, so he accumulates rather than
 * swapping outfits.
 */
const GEAR_ORDER = ['plain', 'hat', 'goggles', 'pack', 'jet'];

function gearFor(gear) {
  // Each tier keeps everything below it, so this asks "have we reached at
  // least this piece" rather than matching one exactly.
  const has = (id) => GEAR_ORDER.indexOf(gear) >= GEAR_ORDER.indexOf(id);
  return (
    <>
      {/* A pack rides on the shell, so it is drawn before the head. */}
      {has('pack') && (
        <g className="tt-gear-pack">
          <rect x="46" y="42" width="42" height="34" rx="9" fill="#8a6234" stroke="#5d4021" strokeWidth="3" />
          <rect x="46" y="54" width="42" height="7" fill="#5d4021" opacity="0.7" />
          <circle cx="67" cy="50" r="4" fill="#d8b06a" />
        </g>
      )}
      {has('jet') && (
        <g className="tt-gear-jet">
          <rect x="16" y="72" width="26" height="15" rx="7" fill="#7d8896" stroke="#4d5561" strokeWidth="2.5" />
          <ellipse cx="14" cy="79" rx="8" ry="6" className="tt-flame" fill="#ffb347" />
          <ellipse cx="10" cy="79" rx="5" ry="3.5" className="tt-flame" fill="#ffe08a" />
        </g>
      )}
      {has('hat') && (
        <g className="tt-head tt-gear-hat">
          {/* The pith helmet from the banner. */}
          <ellipse cx="168" cy="58" rx="32" ry="7" fill="#c9a86a" />
          <path d="M144 58 a24 20 0 0 1 48 0 Z" fill="#d8bb7e" stroke="#a4854c" strokeWidth="2.5" />
          <path d="M144 58 h48" stroke="#a4854c" strokeWidth="2.5" />
        </g>
      )}
      {has('goggles') && (
        <g className="tt-head tt-gear-goggles">
          <rect x="156" y="62" width="38" height="4" rx="2" fill="#5d4021" />
          <circle cx="176" cy="70" r="8.5" fill="#7fd8e8" opacity="0.85"
            stroke="#5d4021" strokeWidth="3" />
          <circle cx="173" cy="67" r="2.6" fill="#fff" opacity="0.8" />
        </g>
      )}
    </>
  );
}

/** The four shell patterns. Kept as plain geometry rather than images so a new
 *  one is a few lines and never a download. */
function shellPattern(pattern, c) {
  const line = darken(c.shell, 40);
  const fill = lighten(c.shell, 16);
  if (pattern === 'rings') {
    return (
      <g fill="none" stroke={line} strokeWidth="2.6" opacity="0.75">
        <ellipse cx="100" cy="86" rx="50" ry="34" />
        <ellipse cx="100" cy="86" rx="28" ry="19" />
        <ellipse cx="100" cy="86" rx="10" ry="7" />
      </g>
    );
  }
  if (pattern === 'spots') {
    return (
      <g fill={fill} opacity="0.85">
        {[[70, 70], [100, 60], [130, 72], [58, 96], [100, 92], [142, 96], [82, 114], [120, 114]]
          .map(([x, y], i) => <ellipse key={i} cx={x} cy={y} rx="11" ry="8" />)}
      </g>
    );
  }
  if (pattern === 'stripe') {
    return (
      <g fill={fill} opacity="0.9">
        <path d="M100 36 q16 52 0 104 q-16 -52 0 -104 Z" />
        <path d="M62 44 q10 44 -4 84 q-12 -42 4 -84 Z" opacity="0.6" />
        <path d="M138 44 q-10 44 4 84 q12 -42 -4 -84 Z" opacity="0.6" />
      </g>
    );
  }
  // plates — the default, and the most turtle-ish of them
  return (
    <g fill="none" stroke={line} strokeWidth="2.6" opacity="0.7">
      <path d="M100 36 L100 140 M56 48 L74 132 M144 48 L126 132" />
      <path d="M28 76 q72 20 144 0 M32 104 q68 22 136 0" />
    </g>
  );
}

/** Tiny hex helpers, so a palette entry is two colours rather than six. */
function shift(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
    .map(v => Math.max(0, Math.min(255, v + amount)));
  return `#${ch.map(v => v.toString(16).padStart(2, '0')).join('')}`;
}
const lighten = (hex, n) => shift(hex, n);
const darken = (hex, n) => shift(hex, -n);
