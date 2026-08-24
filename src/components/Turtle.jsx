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
 * PAINT ORDER IS THE WHOLE DRAWING, and the first version got it wrong.
 *
 * SVG paints in document order, so the shell — drawn last, because it was the
 * "main" part — covered the head completely. What shipped was a green blob
 * with a hat and one goggle lens floating beside it, and the reason it did not
 * look like a turtle is that the turtle's head was underneath the shell. It is
 * built back-to-front now, the way you would paint it:
 *
 *   1. far flippers        behind everything
 *   2. tail
 *   3. neck                so the shell's edge covers where it joins
 *   4. shell               the body
 *   5. near flippers       in front of the shell
 *   6. head, then gear     always on top, never hidden
 *
 * The shell is also narrower than it was and sits left of centre, so the head
 * has somewhere to BE rather than being tucked behind it.
 *
 * `mood` is what he is doing, and it is the whole animation system:
 *   idle      at home, bobbing
 *   walking   out on a quest, flippers going
 *   happy     just came home with something
 *   sad       came home light
 * Reduced motion turns all of it off — he still reads perfectly still.
 */
import { colorById } from '../utils/turtle/turtle';
import { GearPiece } from './gearArt';
import { wornBy } from '../utils/economy/animalGear';
import './Turtle.css';

/** Each gear tier keeps everything below it, so he accumulates kit rather than
 *  swapping outfits. Order matters — see `has` below. */
const GEAR_ORDER = ['plain', 'hat', 'goggles', 'pack', 'jet'];

/**
 * WHERE BOUGHT KIT ATTACHES, which is the only thing this drawing knows about
 * the hundred cosmetics in utils/animalGear.js.
 *
 * Every shape is drawn in its own space with the origin at its attach point
 * (see components/gearArt.jsx), so all that is needed here is the point and the
 * scale. Get the point wrong and a hat floats beside his head; get the scale
 * wrong and a rifle leaves the frame. Both are checked by a test, because "it
 * renders" and "it renders in the right place" are different claims.
 *
 * The head is an ellipse at (182, 70) with rx 30 / ry 26, so its crown is at
 * y = 44 and the eye line at y = 62. The shell's top is around y = 44 at
 * x = 86, and the near front flipper is at (146, 128).
 */
const ANCHOR = {
  hat:  'translate(181 47) scale(0.80)',
  // Smaller and a shade left of the eye. At full size a pair of shades spans
  // wider than his head does and hangs off the side of his face.
  face: 'translate(187 63) scale(0.70)',
  // ON the near front flipper (146, 128), not above it. Floating an inch clear
  // of the hand reads as a weapon nobody is holding.
  held: 'translate(149 131) scale(0.70)',
  // ON the shell rather than over its top edge. The shell's top is y = 38, so
  // a pack centred any higher hovers above his back.
  body: 'translate(88 60) scale(0.80)',
};

export default function Turtle({
  color = 'moss', pattern = 'plates', mood = 'idle', size = 160, gear = 'plain',
  equipped = null,
}) {
  const c = colorById(color);
  // Already in paint order — back, then held, then hat, then face — so this
  // renders in the order it comes. A cape drawn after a face covers the face.
  const worn = wornBy('turtle', equipped);
  const has = (id) => GEAR_ORDER.indexOf(gear) >= GEAR_ORDER.indexOf(id);
  const shellDark = darken(c.shell, 32);
  const skinDark = darken(c.skin, 26);

  return (
    <div className={`tt-turtle tt-mood-${mood}`} style={{ width: size, height: size * 0.72 }}>
      <svg viewBox="0 0 230 165" className="tt-svg" aria-hidden="true">
        <defs>
          <radialGradient id={`sh-${color}`} cx="36%" cy="26%">
            <stop offset="0%" stopColor={lighten(c.shell, 40)} />
            <stop offset="65%" stopColor={c.shell} />
            <stop offset="100%" stopColor={darken(c.shell, 26)} />
          </radialGradient>
          <radialGradient id={`sk-${color}`} cx="40%" cy="30%">
            <stop offset="0%" stopColor={lighten(c.skin, 26)} />
            <stop offset="100%" stopColor={c.skin} />
          </radialGradient>
        </defs>

        {/* 1 — the far flippers, tucked behind the shell */}
        <g className="tt-legs-back">
          <ellipse cx="58" cy="116" rx="19" ry="11" fill={skinDark} transform="rotate(-14 58 116)" />
          <ellipse cx="132" cy="118" rx="20" ry="11" fill={skinDark} transform="rotate(12 132 118)" />
        </g>

        {/* 2 — tail */}
        <path d="M30 104 q-22 2 -28 16 q20 0 32 -9 Z" fill={skinDark} />

        {/* 3 — neck. Drawn before the shell so the shell's rim covers the join,
             which is what stops him looking like a head glued to a dome. */}
        <path d="M140 74 q22 -6 34 2 l0 26 q-18 8 -34 -4 Z" fill={c.skin} />

        {/* 4 — the shell, left of centre so the head has room to exist */}
        <g className="tt-shell">
          <ellipse cx="86" cy="86" rx="70" ry="48" fill={`url(#sh-${color})`} />
          {shellPattern(pattern, c)}
          {/* The plastron — the pale rim along the bottom. Without it the shell
              reads as a ball rather than something with an underside. */}
          <path d="M16 90 q70 46 140 0 q-70 30 -140 0 Z" fill={lighten(c.shell, 30)} opacity="0.5" />
          <ellipse cx="86" cy="86" rx="70" ry="48" fill="none" stroke={shellDark} strokeWidth="4" />
        </g>

        {/* 5 — the near flippers, in front */}
        <g className="tt-legs-front">
          <ellipse cx="74" cy="126" rx="22" ry="13" fill={c.skin}
            stroke={skinDark} strokeWidth="2.5" transform="rotate(-10 74 126)" />
          <ellipse cx="146" cy="128" rx="21" ry="12" fill={c.skin}
            stroke={skinDark} strokeWidth="2.5" transform="rotate(14 146 128)" />
        </g>

        {/* Bought kit that lives on the BODY, drawn before the head so a pack
            or a cape can never sit over his face. */}
        {worn.filter(i => i.slot === 'body' || i.slot === 'held').map(item => (
          <g key={item.id} transform={ANCHOR[item.slot]}>
            <GearPiece slot={item.slot} shape={item.shape} palette={item.palette} />
          </g>
        ))}

        {/* 6 — the head, ON TOP, where a head belongs */}
        <g className="tt-head">
          <ellipse cx="182" cy="70" rx="30" ry="26" fill={`url(#sk-${color})`}
            stroke={skinDark} strokeWidth="3" />
          {/* Cheek, so the face has some shape to it */}
          <ellipse cx="176" cy="80" rx="15" ry="9" fill={lighten(c.skin, 14)} opacity="0.5" />
          <g className="tt-eye-g">
            <ellipse cx="192" cy="62" rx="6" ry="6.8" fill="#1b2430" className="tt-eye" />
            <circle cx="194" cy="59.6" r="2.2" fill="#fff" />
          </g>
          {/* Nostril and a mouth that only appears when there is something to
              smile or grimace about. */}
          <circle cx="207" cy="66" r="1.8" fill={skinDark} />
          <path className="tt-mouth" d="M196 84 q9 6 15 -1" stroke="#1b2430"
            strokeWidth="2.4" fill="none" strokeLinecap="round" />

          {/* The kit rides with the head, so it cranes and breathes with him
              instead of hovering politely where it was. */}
          {has('goggles') && (
            <g className="tt-gear-goggles">
              <path d="M162 56 q22 -8 46 2" stroke="#5d4021" strokeWidth="5" fill="none" />
              <circle cx="192" cy="62" r="10" fill="#8fe3f0" opacity="0.55"
                stroke="#5d4021" strokeWidth="3.5" />
              <circle cx="188.5" cy="58.5" r="3" fill="#fff" opacity="0.9" />
            </g>
          )}
          {has('hat') && (
            <g className="tt-gear-hat">
              <path d="M159 49 q23 -27 46 0 Z" fill="#d8bb7e" stroke="#a4854c" strokeWidth="3" />
              <ellipse cx="182" cy="49" rx="33" ry="7" fill="#c9a86a"
                stroke="#a4854c" strokeWidth="3" />
              <path d="M161 44 h42" stroke="#a4854c" strokeWidth="2.5" opacity="0.8" />
            </g>
          )}

          {/* Bought hats and faces ride INSIDE the head group, so they crane
              and breathe with him instead of hovering where they were — the
              same reason the earned goggles and hat do. */}
          {worn.filter(i => i.slot === 'hat' || i.slot === 'face').map(item => (
            <g key={item.id} transform={ANCHOR[item.slot]}>
              <GearPiece slot={item.slot} shape={item.shape} palette={item.palette} />
            </g>
          ))}
        </g>

        {/* The pack sits on the shell and the jet hangs off the back, so both
            are drawn last — they are worn OVER everything. */}
        {has('pack') && (
          <g className="tt-gear-pack">
            <rect x="52" y="34" width="46" height="36" rx="10"
              fill="#8a6234" stroke="#5d4021" strokeWidth="3.5" />
            <rect x="52" y="48" width="46" height="8" fill="#5d4021" opacity="0.75" />
            <circle cx="75" cy="42" r="4.5" fill="#e0bb75" />
            <path d="M60 70 q4 12 10 16 M90 70 q-4 12 -10 16"
              stroke="#5d4021" strokeWidth="3.5" fill="none" />
          </g>
        )}
        {has('jet') && (
          <g className="tt-gear-jet">
            <rect x="18" y="62" width="32" height="20" rx="9"
              fill="#8d98a6" stroke="#4d5561" strokeWidth="3" />
            <rect x="24" y="68" width="18" height="4.5" rx="2" fill="#c3ccd6" />
            <ellipse cx="14" cy="72" rx="11" ry="8" className="tt-flame" fill="#ffb347" />
            <ellipse cx="8" cy="72" rx="6.5" ry="4.5" className="tt-flame" fill="#ffe08a" />
          </g>
        )}
      </svg>
    </div>
  );
}

/**
 * The four shell patterns.
 *
 * Clipped to the shell so no line can wander off the edge — the old plates
 * pattern drew straight through the rim and made him look like a beach ball.
 */
function shellPattern(pattern, c) {
  const line = darken(c.shell, 44);
  const fill = lighten(c.shell, 22);
  const clip = `clip-${pattern}-${c.id}`;
  return (
    <>
      <defs>
        <clipPath id={clip}><ellipse cx="86" cy="86" rx="70" ry="48" /></clipPath>
      </defs>
      <g clipPath={`url(#${clip})`}>{patternBody(pattern, line, fill)}</g>
    </>
  );
}

/**
 * THE PATTERNS, FREE ONES AND FOUND ONES.
 *
 * The three at the top — shards, waves and scales — come out of chests, and
 * until this existed they were not drawn at all: every id this function did not
 * recognise fell through to plates at the bottom, so finding a rare pattern
 * unlocked a swatch that painted the turtle exactly as he already was.
 *
 * They are drawn inside the same clip as the other four (see shellPattern), so
 * none of them can wander off the rim, and they use the same two derived
 * colours — a dark line and a light fill off the shell's own colour — which is
 * what keeps a found pattern looking like it belongs on any shell rather than
 * like a sticker.
 */
function patternBody(pattern, line, fill) {
  if (pattern === 'shards') {
    // Angular splinters off the spine. Deliberately the only pattern with
    // straight edges, so it reads as different from rings and scales at the
    // size this actually renders at — about 40px on the quest board.
    return (
      <g opacity="0.75">
        <g fill={fill}>
          <path d="M86 36 L112 74 L86 88 Z" />
          <path d="M86 36 L60 74 L86 88 Z" opacity="0.72" />
          <path d="M40 58 L66 96 L34 92 Z" opacity="0.6" />
          <path d="M132 58 L106 96 L138 92 Z" opacity="0.6" />
          <path d="M86 88 L114 118 L58 118 Z" opacity="0.66" />
        </g>
        <g fill="none" stroke={line} strokeWidth="2.5" opacity="0.85">
          <path d="M86 36 L112 74 L86 88 L60 74 Z" />
          <path d="M86 88 L114 118 L58 118 Z" />
        </g>
      </g>
    );
  }
  if (pattern === 'waves') {
    // Bands following the curve of the shell rather than straight lines, so
    // they look like they are ON something round.
    return (
      <g fill="none" stroke={line} strokeWidth="3.5" opacity="0.62" strokeLinecap="round">
        <path d="M20 60 q22 -12 44 0 q22 12 44 0 q22 -12 44 0" />
        <path d="M16 84 q22 -12 44 0 q22 12 44 0 q22 -12 44 0" stroke={fill} opacity="0.9" />
        <path d="M20 108 q22 -12 44 0 q22 12 44 0 q22 -12 44 0" />
      </g>
    );
  }
  if (pattern === 'scales') {
    // Overlapping arcs in offset rows, which is the one shape here that reads
    // as texture rather than as a drawing.
    return (
      <g fill="none" stroke={line} strokeWidth="2.5" opacity="0.6">
        {[52, 74, 96, 118].map((y, row) => (
          <g key={y} transform={row % 2 ? 'translate(11 0)' : undefined}>
            {[20, 42, 64, 86, 108, 130, 152].map(x => (
              <path key={x} d={`M${x - 11} ${y} a11 9 0 0 1 22 0`} />
            ))}
          </g>
        ))}
      </g>
    );
  }
  if (pattern === 'rings') {
    return (
      <g fill="none" stroke={line} strokeWidth="3" opacity="0.7">
        <ellipse cx="86" cy="84" rx="48" ry="32" />
        <ellipse cx="86" cy="84" rx="27" ry="18" />
        <ellipse cx="86" cy="84" rx="9" ry="6" />
      </g>
    );
  }
  if (pattern === 'spots') {
    return (
      <g fill={fill} opacity="0.8">
        {[[54, 68], [86, 58], [118, 70], [42, 94], [86, 88], [130, 96], [64, 112], [108, 114]]
          .map(([x, y], i) => <ellipse key={i} cx={x} cy={y} rx="12" ry="9" />)}
      </g>
    );
  }
  if (pattern === 'stripe') {
    return (
      <g fill={fill} opacity="0.85">
        <path d="M86 34 q14 52 0 100 q-14 -48 0 -100 Z" />
        <path d="M48 44 q10 42 -4 78 q-11 -40 4 -78 Z" opacity="0.6" />
        <path d="M124 44 q-10 42 4 78 q11 -40 -4 -78 Z" opacity="0.6" />
      </g>
    );
  }
  // plates — proper scutes: a middle row down the spine with a row either side,
  // which is what a real shell actually looks like from the side.
  return (
    <g fill="none" stroke={line} strokeWidth="3" opacity="0.6">
      <path d="M86 38 v96 M52 44 q6 42 0 84 M120 44 q-6 42 0 84" />
      <path d="M14 70 q72 18 144 0 M14 100 q72 18 144 0" />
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
