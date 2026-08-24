/**
 * Tiger — drawn in SVG, for the same reasons the turtle is.
 *
 * He shipped as an emoji next to a turtle with a proper drawing, which made
 * the newer game look like the less-finished one on a screen where they sit
 * side by side. Three.js was not an option: the car skins and golf balls share
 * a hard budget of eight WebGL contexts, and a tiger that has to appear on a
 * game screen, a games list and eventually a shop preview cannot hold one.
 *
 * PAINT ORDER IS THE WHOLE DRAWING, which the turtle learned the hard way — it
 * shipped once with the shell painted over the head, and what everybody saw
 * was a green blob. SVG paints in document order, so this is built strictly
 * back to front, the way you would paint it:
 *
 *   1. tail            behind everything, curling out to the left
 *   2. far legs        the two on the other side of him
 *   3. body            the mass
 *   4. near legs       in front of the body
 *   5. head            always on top
 *   6. face and ears   on top of that, never underneath
 *
 * `mood` is the whole animation system, and it maps to what the screen is
 * doing rather than to a feeling: `idle` breathes, `hunt` leans forward and
 * lashes his tail, `strike` is the one-frame lunge a tap triggers.
 */
import { GearPiece } from './gearArt';
import { wornBy } from '../utils/economy/animalGear';
import './Tiger.css';

/** Coat colours. Two of them, because the whole animal is drawn from a base
 *  and a lighter belly — a third would need a third set of shapes. */
const COATS = {
  amber:  { coat: '#d98a2b', dark: '#8f4f14', pale: '#f6d9a8' },
  ash:    { coat: '#8d8d93', dark: '#54545c', pale: '#e2e2e6' },
  snow:   { coat: '#e8eef4', dark: '#8fa6b8', pale: '#ffffff' },
  ember:  { coat: '#c8502e', dark: '#7d2a16', pale: '#f5c9a4' },
};

/** Coat ids, kept unexported: a file that exports both a component and data
 *  breaks fast refresh, and nothing outside this file needs the list. */
const COAT_IDS = Object.keys(COATS);
void COAT_IDS;

/**
 * WHERE BOUGHT KIT ATTACHES. Same contract as the turtle's — every shape is
 * drawn with the origin at its attach point, so all this supplies is the point
 * and the scale.
 *
 * His head is an ellipse at (199, 70) with rx 40 / ry 35, so the crown is at
 * y = 35 and the eye line at y = 65. He has EARS above that, which is why hats
 * sit a shade lower and wider than the turtle's — a cap perched above the ears
 * reads as floating. The body is centred at (112, 104) and the near front leg
 * at (151, 116).
 */
const ANCHOR = {
  hat:  'translate(199 40) scale(1.02)',
  face: 'translate(199 64) scale(1.00)',
  // Down at the paw. The near front leg runs from y = 116 to y = 162, so a
  // grip at its top reads as carried rather than as hovering over his back.
  held: 'translate(156 128) scale(0.85)',
  body: 'translate(108 82) scale(0.92)',
};

export default function Tiger({ coat = 'amber', mood = 'idle', size = 160, equipped = null }) {
  const c = COATS[coat] || COATS.amber;
  // Already in paint order — back, held, hat, face.
  const worn = wornBy('tiger', equipped);
  return (
    <svg
      className={`tiger tiger-${mood}`}
      width={size}
      height={size * 0.72}
      viewBox="0 0 250 180"
      role="img"
      aria-label="A tiger"
    >
      {/* 1. TAIL — behind everything. */}
      <g className="tiger-tail">
        {/* Long and banded. The first version curled it into a small hook,
            which is a cat's tail — length and banding are most of what says
            tiger from across a room. */}
        <path
          d="M50 112 C 10 116, -2 66, 30 46"
          fill="none" stroke={c.dark} strokeWidth="17" strokeLinecap="round"
        />
        <path
          d="M50 112 C 10 116, -2 66, 30 46"
          fill="none" stroke={c.coat} strokeWidth="11" strokeLinecap="round"
        />
        <g stroke={c.dark} strokeWidth="6" strokeLinecap="round">
          <path d="M33 108 l-6 4" />
          <path d="M17 92 l-7 1" />
          <path d="M13 71 l-7 -2" />
          <path d="M21 54 l-6 -4" />
        </g>
      </g>

      {/* 2. FAR LEGS. Darker, so they read as being on the other side of him. */}
      <g fill={c.dark} opacity="0.75">
        <rect x="70" y="112" width="19" height="46" rx="9" />
        <rect x="146" y="112" width="19" height="46" rx="9" />
      </g>

      {/* 3. BODY. */}
      <ellipse cx="112" cy="104" rx="66" ry="42" fill={c.coat} stroke={c.dark} strokeWidth="3.5" />
      <ellipse cx="108" cy="118" rx="46" ry="24" fill={c.pale} opacity="0.65" />
      {/* Stripes, drawn as strokes rather than shapes so they follow the curve
          without needing a clip path. */}
      <g stroke={c.dark} strokeWidth="9" strokeLinecap="round" fill="none">
        <path d="M80 74 q 7 16 2 30" />
        <path d="M102 66 q 7 19 2 35" />
        <path d="M124 66 q 7 18 3 33" />
        <path d="M146 72 q 6 15 2 27" />
        <path d="M166 84 q 4 10 1 18" />
      </g>

      {/* 4. NEAR LEGS, in front of the body. */}
      <g fill={c.coat} stroke={c.dark} strokeWidth="3">
        <rect x="82" y="116" width="22" height="46" rx="10" />
        <rect x="140" y="116" width="22" height="46" rx="10" />
      </g>

      {/* Bought kit on the BODY, drawn before the head so a pack or a cape can
          never end up over his face. */}
      {worn.filter(i => i.slot === 'body' || i.slot === 'held').map(item => (
        <g key={item.id} transform={ANCHOR[item.slot]}>
          <GearPiece slot={item.slot} shape={item.shape} palette={item.palette} />
        </g>
      ))}

      {/* 5. HEAD. */}
      <g className="tiger-head">
        {/* Ears first, so the head's own outline sits over their base. */}
        {/* Pointed, not round. Round ears plus round eyes reads as a kitten,
            which is exactly what the first draft looked like. */}
        <path d="M168 52 L 172 20 L 196 40 Z"
          fill={c.coat} stroke={c.dark} strokeWidth="3" strokeLinejoin="round" />
        <path d="M232 54 L 230 22 L 206 41 Z"
          fill={c.coat} stroke={c.dark} strokeWidth="3" strokeLinejoin="round" />
        <path d="M174 46 L 176 30 L 188 41 Z" fill={c.dark} opacity="0.55" />
        <path d="M226 47 L 224 31 L 213 42 Z" fill={c.dark} opacity="0.55" />

        <ellipse cx="199" cy="70" rx="40" ry="35" fill={c.coat} stroke={c.dark} strokeWidth="3.5" />
        {/* Muzzle. */}
        <ellipse cx="201" cy="84" rx="25" ry="17" fill={c.pale} />
        {/* Cheek stripes. */}
        <g stroke={c.dark} strokeWidth="5" strokeLinecap="round" fill="none">
          <path d="M168 56 q 8 4 12 2" />
          <path d="M166 68 q 9 3 13 1" />
          <path d="M231 58 q -8 4 -12 2" />
          <path d="M233 70 q -9 3 -13 1" />
          <path d="M192 38 q 4 8 3 12" />
          <path d="M208 38 q -4 8 -3 12" />
        </g>
        {/* Eyes, then nose and mouth. */}
        <g className="tiger-eyes">
          {/* Angled down towards the nose, with a brow over each. A level
              round eye is a pet; the tilt is the whole difference. */}
          <path d="M177 60 L 194 65 L 192 72 Q 182 73, 177 66 Z" fill="#20160c" />
          <path d="M223 60 L 206 65 L 208 72 Q 218 73, 223 66 Z" fill="#20160c" />
          <circle cx="184" cy="65" r="2.2" fill="#fff" opacity="0.95" />
          <circle cx="216" cy="65" r="2.2" fill="#fff" opacity="0.95" />
          <g stroke={c.dark} strokeWidth="4" strokeLinecap="round">
            <path d="M175 55 q 9 -3 18 2" />
            <path d="M225 55 q -9 -3 -18 2" />
          </g>
        </g>
        <path d="M195 78 l6 -4 l6 4 l-6 5 Z" fill={c.dark} />
        <path d="M201 83 v6 M201 89 q -7 5 -12 0 M201 89 q 7 5 12 0"
          stroke={c.dark} strokeWidth="2.6" fill="none" strokeLinecap="round" />
        {/* Whiskers. */}
        <g stroke={c.dark} strokeWidth="1.8" strokeLinecap="round" opacity="0.7">
          <path d="M180 84 l-20 -4 M180 89 l-20 3" />
          <path d="M222 84 l20 -4 M222 89 l20 3" />
        </g>

        {/* Hats and faces ride INSIDE the head group, so they lunge with him on
            a strike instead of hovering where they were. */}
        {worn.filter(i => i.slot === 'hat' || i.slot === 'face').map(item => (
          <g key={item.id} transform={ANCHOR[item.slot]}>
            <GearPiece slot={item.slot} shape={item.shape} palette={item.palette} />
          </g>
        ))}
      </g>
    </svg>
  );
}
