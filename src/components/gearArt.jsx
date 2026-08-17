/**
 * gearArt.jsx — every piece of kit the turtle and the tiger can wear, drawn once.
 *
 * ONE LIBRARY, TWO ANIMALS, and that is the decision the whole file rests on.
 *
 * A hundred cosmetics drawn against a turtle's anatomy and then drawn again
 * against a tiger's is two hundred drawings, and the second hundred would be
 * the same hats at slightly different coordinates. So every shape here is drawn
 * in ITS OWN coordinate space with the origin at the point where it attaches to
 * an animal, and each animal supplies a transform that says where that point is
 * and how big things are on it. A top hat is a top hat; only the head moves.
 *
 * THE LOCAL CONTRACT, which every shape below obeys:
 *
 *   hat    origin at the CROWN of the skull, hat rises into negative y.
 *          Roughly x ∈ [-36, 36], y ∈ [-40, 6].
 *   face   origin at the centre of the eye line, on the front of the face.
 *          Roughly x ∈ [-30, 30], y ∈ [-16, 16].
 *   held   origin at the GRIP — where a paw or a flipper closes round it.
 *          The weapon extends up and to the right of that point.
 *   body   origin at the middle of the back, between the shoulders.
 *
 * Get the origin wrong and a hat floats; get the extent wrong and a rifle
 * leaves the frame. Both are checked, because "it renders" and "it renders in
 * the right place" are different claims and only the first is free.
 *
 * WHY SHAPES AND ITEMS ARE SEPARATE. An item is a shape plus a palette plus a
 * name. Fifty items per animal from a few dozen silhouettes is what makes a
 * collection worth collecting — a crimson tricorn and a black one are the same
 * drawing and genuinely different things to own — and it is also the only
 * version of this that could be drawn at all. The catalogue lives in
 * utils/animalGear.js; nothing here knows what anything costs.
 */

/**
 * A palette is four colours and every shape uses the same four, so any shape
 * can wear any palette without a special case.
 *
 *   main    the body of the thing
 *   dark    its outline and shadow side
 *   light   highlight, brim lining, blade shine
 *   accent  the one part that is a different colour — a band, a jewel, a flame
 */
const P = (p) => ({
  main: p.main, dark: p.dark, light: p.light || p.main, accent: p.accent || p.light || p.main,
});

/* ── HATS ──────────────────────────────────────────────────────────────────
   Origin at the crown. Everything sits above y = 0 apart from a brim, which
   is allowed a few units below it so the hat looks worn rather than balanced. */

const HATS = {
  cap: (c) => (
    <>
      <path d="M-24 0 q0 -26 24 -26 q24 0 24 26 Z" fill={c.main} stroke={c.dark} strokeWidth="3" />
      <path d="M-2 -26 q26 2 26 26 Z" fill={c.accent} opacity="0.55" />
      <path d="M22 -2 q22 0 24 8 q-14 6 -26 2 Z" fill={c.light} stroke={c.dark} strokeWidth="3" />
      <circle cx="0" cy="-25" r="4" fill={c.accent} stroke={c.dark} strokeWidth="2" />
    </>
  ),
  tophat: (c) => (
    <>
      <rect x="-19" y="-42" width="38" height="38" rx="3" fill={c.main} stroke={c.dark} strokeWidth="3" />
      <rect x="-19" y="-16" width="38" height="9" fill={c.accent} />
      <ellipse cx="0" cy="-3" rx="34" ry="8" fill={c.main} stroke={c.dark} strokeWidth="3" />
    </>
  ),
  crown: (c) => (
    <>
      <path d="M-26 -2 L-26 -22 L-13 -12 L0 -30 L13 -12 L26 -22 L26 -2 Z"
        fill={c.main} stroke={c.dark} strokeWidth="3" strokeLinejoin="round" />
      <rect x="-26" y="-6" width="52" height="7" rx="2" fill={c.light} stroke={c.dark} strokeWidth="2.5" />
      <circle cx="0" cy="-24" r="4" fill={c.accent} />
      <circle cx="-17" cy="-14" r="3" fill={c.accent} />
      <circle cx="17" cy="-14" r="3" fill={c.accent} />
    </>
  ),
  cowboy: (c) => (
    <>
      <path d="M-17 -2 q1 -28 17 -28 q16 0 17 28 Z" fill={c.main} stroke={c.dark} strokeWidth="3" />
      <path d="M-38 -1 q38 -12 76 0 q-38 14 -76 0 Z" fill={c.main} stroke={c.dark} strokeWidth="3" />
      <path d="M-17 -8 q17 6 34 0" stroke={c.accent} strokeWidth="5" fill="none" />
    </>
  ),
  viking: (c) => (
    <>
      <path d="M-22 0 q0 -24 22 -24 q22 0 22 24 Z" fill={c.main} stroke={c.dark} strokeWidth="3" />
      <rect x="-24" y="-4" width="48" height="7" rx="3" fill={c.light} stroke={c.dark} strokeWidth="2.5" />
      <path d="M-3 -24 v-8 h6 v8 Z" fill={c.dark} />
      <path d="M-22 -10 q-16 -6 -20 -22 q14 2 22 14 Z" fill={c.accent} stroke={c.dark} strokeWidth="2.5" />
      <path d="M22 -10 q16 -6 20 -22 q-14 2 -22 14 Z" fill={c.accent} stroke={c.dark} strokeWidth="2.5" />
    </>
  ),
  beanie: (c) => (
    <>
      <path d="M-23 1 q0 -25 23 -25 q23 0 23 25 Z" fill={c.main} stroke={c.dark} strokeWidth="3" />
      <rect x="-25" y="-4" width="50" height="10" rx="5" fill={c.light} stroke={c.dark} strokeWidth="2.5" />
      <circle cx="0" cy="-27" r="7" fill={c.accent} stroke={c.dark} strokeWidth="2.5" />
    </>
  ),
  tricorn: (c) => (
    <>
      <path d="M-34 -4 q34 -30 68 0 q-34 12 -68 0 Z" fill={c.main} stroke={c.dark} strokeWidth="3" />
      <path d="M-15 -12 q15 -20 30 0 q-15 8 -30 0 Z" fill={c.light} opacity="0.5" />
      <circle cx="0" cy="-16" r="5" fill={c.accent} stroke={c.dark} strokeWidth="2" />
      <path d="M-6 -12 h12 M0 -18 v12" stroke={c.dark} strokeWidth="2" opacity="0.7" />
    </>
  ),
  chef: (c) => (
    <>
      <path d="M-20 -4 q-14 -4 -12 -16 q-8 -14 6 -18 q4 -12 16 -8 q10 -10 20 0 q14 -4 12 10
               q10 8 -2 18 q2 10 -12 14 Z" fill={c.main} stroke={c.dark} strokeWidth="3" />
      <rect x="-21" y="-6" width="42" height="9" rx="3" fill={c.light} stroke={c.dark} strokeWidth="2.5" />
    </>
  ),
  wizard: (c) => (
    <>
      <path d="M-20 -2 L2 -44 L22 -2 Z" fill={c.main} stroke={c.dark} strokeWidth="3" strokeLinejoin="round" />
      <path d="M-26 -1 q26 -10 52 0 q-26 9 -52 0 Z" fill={c.main} stroke={c.dark} strokeWidth="3" />
      <g fill={c.accent}>
        <path d="M4 -34 l2 5 l5 1 l-4 4 l1 5 l-4 -3 l-4 3 l1 -5 l-4 -4 l5 -1 Z" />
        <circle cx="-6" cy="-18" r="2.5" />
        <circle cx="12" cy="-14" r="2" />
      </g>
    </>
  ),
  party: (c) => (
    <>
      <path d="M-14 0 L0 -38 L14 0 Z" fill={c.main} stroke={c.dark} strokeWidth="3" strokeLinejoin="round" />
      <path d="M-11 -8 q11 4 22 0 M-7 -18 q7 3 14 0" stroke={c.accent} strokeWidth="3.5" fill="none" />
      <circle cx="0" cy="-40" r="5" fill={c.accent} stroke={c.dark} strokeWidth="2" />
    </>
  ),
  halo: (c) => (
    <>
      <ellipse cx="0" cy="-26" rx="24" ry="8" fill="none" stroke={c.accent} strokeWidth="6" />
      <ellipse cx="0" cy="-26" rx="24" ry="8" fill="none" stroke={c.light} strokeWidth="2.5" opacity="0.9" />
    </>
  ),
  bandana: (c) => (
    <>
      <path d="M-25 -2 q25 -16 50 0 q-25 8 -50 0 Z" fill={c.main} stroke={c.dark} strokeWidth="3" />
      <path d="M20 -4 q16 4 20 16 q-14 -2 -22 -8 Z" fill={c.main} stroke={c.dark} strokeWidth="2.5" />
      <g fill={c.accent}>
        <circle cx="-12" cy="-5" r="2.5" /><circle cx="2" cy="-8" r="2.5" /><circle cx="15" cy="-5" r="2.5" />
      </g>
    </>
  ),
  headphones: (c) => (
    <>
      <path d="M-28 -2 q0 -30 28 -30 q28 0 28 30" fill="none" stroke={c.main} strokeWidth="8" strokeLinecap="round" />
      <path d="M-28 -2 q0 -30 28 -30 q28 0 28 30" fill="none" stroke={c.dark} strokeWidth="3" opacity="0.5" />
      <rect x="-37" y="-6" width="16" height="24" rx="7" fill={c.accent} stroke={c.dark} strokeWidth="2.5" />
      <rect x="21" y="-6" width="16" height="24" rx="7" fill={c.accent} stroke={c.dark} strokeWidth="2.5" />
    </>
  ),
  antlers: (c) => (
    <>
      <g fill="none" stroke={c.main} strokeWidth="6" strokeLinecap="round">
        <path d="M-8 0 q-6 -18 -18 -26 M-14 -12 l-14 -2 M-20 -20 l-12 -10" />
        <path d="M8 0 q6 -18 18 -26 M14 -12 l14 -2 M20 -20 l12 -10" />
      </g>
      <g fill="none" stroke={c.dark} strokeWidth="2" strokeLinecap="round" opacity="0.55">
        <path d="M-8 0 q-6 -18 -18 -26 M8 0 q6 -18 18 -26" />
      </g>
    </>
  ),
  propeller: (c) => (
    <>
      <path d="M-20 0 q0 -20 20 -20 q20 0 20 20 Z" fill={c.main} stroke={c.dark} strokeWidth="3" />
      <path d="M-20 -8 q20 6 40 0" stroke={c.accent} strokeWidth="4" fill="none" />
      <rect x="-2" y="-30" width="4" height="12" fill={c.dark} />
      <g className="tt-gear-spin">
        <ellipse cx="-14" cy="-31" rx="15" ry="4" fill={c.accent} stroke={c.dark} strokeWidth="2" />
        <ellipse cx="14" cy="-31" rx="15" ry="4" fill={c.accent} stroke={c.dark} strokeWidth="2" />
      </g>
    </>
  ),
  knight: (c) => (
    <>
      <path d="M-21 2 q0 -30 21 -30 q21 0 21 30 Z" fill={c.main} stroke={c.dark} strokeWidth="3" />
      <rect x="-22" y="-12" width="44" height="9" rx="2" fill={c.dark} opacity="0.85" />
      <path d="M-2 -30 q2 -14 2 -14 q0 0 2 14 Z" fill={c.accent} />
      <path d="M0 -34 q14 -6 18 6 q-10 4 -18 -2 Z" fill={c.accent} stroke={c.dark} strokeWidth="2" />
    </>
  ),
  crab: (c) => (
    <>
      <ellipse cx="0" cy="-10" rx="22" ry="14" fill={c.main} stroke={c.dark} strokeWidth="3" />
      <path d="M-22 -14 q-14 -6 -18 -18 q12 0 18 10 Z" fill={c.main} stroke={c.dark} strokeWidth="2.5" />
      <path d="M22 -14 q14 -6 18 -18 q-12 0 -18 10 Z" fill={c.main} stroke={c.dark} strokeWidth="2.5" />
      <circle cx="-8" cy="-14" r="3" fill={c.dark} />
      <circle cx="8" cy="-14" r="3" fill={c.dark} />
      <path d="M-12 -4 q12 6 24 0" stroke={c.accent} strokeWidth="3" fill="none" />
    </>
  ),
};

/* ── FACE ──────────────────────────────────────────────────────────────────
   Origin on the eye line. These sit over a face that already has eyes drawn,
   so anything opaque has to actually cover them or it reads as a mistake. */

const FACES = {
  shades: (c) => (
    <>
      <path d="M-30 -6 h60 v4 h-60 Z" fill={c.dark} />
      <rect x="-28" y="-6" width="24" height="18" rx="6" fill={c.main} stroke={c.dark} strokeWidth="3" />
      <rect x="4" y="-6" width="24" height="18" rx="6" fill={c.main} stroke={c.dark} strokeWidth="3" />
      <path d="M-4 -3 h8" stroke={c.dark} strokeWidth="3" />
      <path d="M-24 -2 l8 8 M8 -2 l8 8" stroke={c.light} strokeWidth="2.5" opacity="0.7" />
    </>
  ),
  nerd: (c) => (
    <>
      <circle cx="-15" cy="2" r="13" fill={c.light} opacity="0.35" stroke={c.main} strokeWidth="3.5" />
      <circle cx="15" cy="2" r="13" fill={c.light} opacity="0.35" stroke={c.main} strokeWidth="3.5" />
      <path d="M-2 2 h4" stroke={c.main} strokeWidth="3.5" />
      <path d="M-28 -1 l-6 -3 M28 -1 l6 -3" stroke={c.main} strokeWidth="3" />
    </>
  ),
  monocle: (c) => (
    <>
      <circle cx="14" cy="2" r="13" fill={c.light} opacity="0.3" stroke={c.main} strokeWidth="3.5" />
      <path d="M14 15 q-2 12 -12 16" stroke={c.main} strokeWidth="2.5" fill="none" />
      <path d="M6 -6 l6 6" stroke={c.light} strokeWidth="2.5" opacity="0.8" />
    </>
  ),
  eyepatch: (c) => (
    <>
      <path d="M-30 -8 q30 -6 60 -2" stroke={c.dark} strokeWidth="4" fill="none" />
      <ellipse cx="-13" cy="2" rx="13" ry="12" fill={c.main} stroke={c.dark} strokeWidth="3" />
      <path d="M-20 -4 q7 -3 14 1" stroke={c.accent} strokeWidth="2" fill="none" opacity="0.7" />
    </>
  ),
  visor: (c) => (
    <>
      <path d="M-30 -8 q30 -8 60 0 l0 12 q-30 12 -60 0 Z" fill={c.main} opacity="0.72"
        stroke={c.dark} strokeWidth="3" />
      <path d="M-24 -3 q24 -5 48 0" stroke={c.accent} strokeWidth="3" fill="none" opacity="0.9" />
    </>
  ),
  warpaint: (c) => (
    <>
      <g fill={c.main} opacity="0.85">
        <path d="M-26 -10 l10 0 l-4 26 l-9 0 Z" />
        <path d="M-10 -12 l8 0 l-3 28 l-7 0 Z" />
        <path d="M26 -10 l-10 0 l4 26 l9 0 Z" />
        <path d="M10 -12 l-8 0 l3 28 l7 0 Z" />
      </g>
    </>
  ),
  domino: (c) => (
    <>
      <path d="M-30 -8 q30 -8 60 0 q0 16 -8 18 q-22 4 -44 0 q-8 -2 -8 -18 Z"
        fill={c.main} stroke={c.dark} strokeWidth="3" />
      <ellipse cx="-14" cy="2" rx="8" ry="6" fill={c.dark} />
      <ellipse cx="14" cy="2" rx="8" ry="6" fill={c.dark} />
    </>
  ),
  scar: (c) => (
    <>
      <path d="M16 -14 l6 30" stroke={c.main} strokeWidth="3.5" strokeLinecap="round" />
      <g stroke={c.main} strokeWidth="2.5" strokeLinecap="round">
        <path d="M14 -8 l10 -2 M16 0 l10 -2 M18 8 l10 -2" />
      </g>
    </>
  ),
  snorkel: (c) => (
    <>
      <path d="M-28 -8 q28 -8 56 0 l0 14 q-28 10 -56 0 Z" fill={c.light} opacity="0.4"
        stroke={c.main} strokeWidth="3.5" />
      <path d="M28 -6 q12 -2 12 -18 q0 -8 -6 -8" stroke={c.main} strokeWidth="5" fill="none" strokeLinecap="round" />
      <path d="M34 -32 q6 0 6 6" stroke={c.accent} strokeWidth="5" fill="none" strokeLinecap="round" />
    </>
  ),
  moustache: (c) => (
    <>
      <path d="M0 14 q-8 -10 -22 -8 q-10 2 -8 10 q4 8 14 4 q10 -4 16 -6
               q6 2 16 6 q10 4 14 -4 q2 -8 -8 -10 q-14 -2 -22 8 Z"
        fill={c.main} stroke={c.dark} strokeWidth="2.5" strokeLinejoin="round" />
    </>
  ),
  bandit: (c) => (
    <>
      <path d="M-28 6 q28 -10 56 0 q-4 20 -28 22 q-24 -2 -28 -22 Z"
        fill={c.main} stroke={c.dark} strokeWidth="3" />
      <path d="M-26 8 q26 -8 52 0" stroke={c.accent} strokeWidth="3" fill="none" opacity="0.75" />
    </>
  ),
  glow: (c) => (
    <>
      <ellipse cx="-15" cy="1" rx="11" ry="8" fill={c.main} opacity="0.35" />
      <ellipse cx="15" cy="1" rx="11" ry="8" fill={c.main} opacity="0.35" />
      <ellipse cx="-15" cy="1" rx="6" ry="4.5" fill={c.accent} />
      <ellipse cx="15" cy="1" rx="6" ry="4.5" fill={c.accent} />
    </>
  ),
};

/* ── HELD ──────────────────────────────────────────────────────────────────
   Origin at the grip. Everything is drawn as though the hand closes at (0,0),
   with the business end up and to the right — which is where there is room on
   both animals. */

const HELD = {
  shotgun: (c) => (
    <>
      <path d="M-6 8 q-4 10 4 12 q8 0 8 -10 Z" fill={c.dark} />
      <rect x="-4" y="-4" width="52" height="9" rx="2" fill={c.main} stroke={c.dark} strokeWidth="2.5"
        transform="rotate(-22 -4 0)" />
      <rect x="-12" y="0" width="26" height="11" rx="3" fill={c.accent} stroke={c.dark} strokeWidth="2.5"
        transform="rotate(-22 -4 0)" />
      <rect x="34" y="-7" width="18" height="5" rx="2" fill={c.light}
        transform="rotate(-22 -4 0)" />
    </>
  ),
  pistol: (c) => (
    <>
      <rect x="-5" y="-6" width="30" height="10" rx="2" fill={c.main} stroke={c.dark} strokeWidth="2.5"
        transform="rotate(-18 0 0)" />
      <path d="M-5 2 q-3 12 4 14 q7 -1 6 -10 Z" fill={c.accent} stroke={c.dark} strokeWidth="2.5" />
      <rect x="18" y="-4" width="9" height="4" rx="1" fill={c.light} transform="rotate(-18 0 0)" />
    </>
  ),
  sword: (c) => (
    <>
      <rect x="-4" y="-2" width="8" height="16" rx="3" fill={c.dark} />
      <rect x="-13" y="-6" width="26" height="6" rx="2" fill={c.accent} stroke={c.dark} strokeWidth="2" />
      <path d="M-6 -6 L-6 -42 L0 -50 L6 -42 L6 -6 Z" fill={c.main} stroke={c.dark} strokeWidth="2.5"
        strokeLinejoin="round" />
      <path d="M0 -44 L0 -8" stroke={c.light} strokeWidth="2" opacity="0.8" />
    </>
  ),
  katana: (c) => (
    <>
      <rect x="-3.5" y="-2" width="7" height="18" rx="3" fill={c.dark} />
      <rect x="-10" y="-6" width="20" height="5" rx="2" fill={c.accent} stroke={c.dark} strokeWidth="2" />
      <path d="M-4 -6 q10 -22 22 -38 q4 4 2 10 q-10 16 -16 28 Z"
        fill={c.main} stroke={c.dark} strokeWidth="2.5" strokeLinejoin="round" />
    </>
  ),
  axe: (c) => (
    <>
      <rect x="-3.5" y="-34" width="7" height="50" rx="3" fill={c.dark} />
      <path d="M2 -34 q22 -6 26 12 q-14 8 -26 4 Z" fill={c.main} stroke={c.dark} strokeWidth="2.5" />
      <path d="M-2 -34 q-18 -4 -22 12 q12 7 22 4 Z" fill={c.main} stroke={c.dark} strokeWidth="2.5" />
      <path d="M0 -34 v22" stroke={c.accent} strokeWidth="3" />
    </>
  ),
  hammer: (c) => (
    <>
      <rect x="-3.5" y="-30" width="7" height="46" rx="3" fill={c.dark} />
      <rect x="-20" y="-40" width="40" height="18" rx="4" fill={c.main} stroke={c.dark} strokeWidth="2.5" />
      <rect x="-20" y="-34" width="40" height="5" fill={c.accent} opacity="0.8" />
    </>
  ),
  bat: (c) => (
    <>
      <path d="M-2 16 q-6 -30 4 -48 q10 4 8 20 q-2 18 -6 28 Z"
        fill={c.main} stroke={c.dark} strokeWidth="2.5" />
      <rect x="-6" y="6" width="10" height="14" rx="4" fill={c.accent} stroke={c.dark} strokeWidth="2" />
    </>
  ),
  spear: (c) => (
    <>
      <rect x="-3" y="-30" width="6" height="48" rx="3" fill={c.dark}
        transform="rotate(-14 0 0)" />
      <path d="M0 -52 l9 20 l-9 6 l-9 -6 Z" fill={c.main} stroke={c.dark} strokeWidth="2.5"
        transform="rotate(-14 0 0)" strokeLinejoin="round" />
      <rect x="-6" y="-26" width="12" height="4" fill={c.accent} transform="rotate(-14 0 0)" />
    </>
  ),
  trident: (c) => (
    <>
      <rect x="-3" y="-28" width="6" height="46" rx="3" fill={c.dark} />
      <path d="M-16 -30 v-16 M0 -32 v-20 M16 -30 v-16" stroke={c.main} strokeWidth="5" strokeLinecap="round" />
      <path d="M-16 -30 q16 -8 32 0" stroke={c.main} strokeWidth="5" fill="none" />
      <circle cx="0" cy="-24" r="4" fill={c.accent} />
    </>
  ),
  torch: (c) => (
    <>
      <rect x="-4" y="-14" width="8" height="30" rx="3" fill={c.dark} />
      <path d="M0 -44 q14 12 8 22 q-4 8 -8 8 q-4 0 -8 -8 q-6 -10 8 -22 Z"
        fill={c.main} className="tt-flame" />
      <path d="M0 -32 q7 8 4 14 q-2 4 -4 4 q-2 0 -4 -4 q-3 -6 4 -14 Z" fill={c.accent} className="tt-flame" />
    </>
  ),
  wand: (c) => (
    <>
      <rect x="-2.5" y="-26" width="5" height="42" rx="2.5" fill={c.dark}
        transform="rotate(-16 0 0)" />
      <g transform="rotate(-16 0 0)">
        <path d="M0 -42 l4 11 l11 4 l-11 4 l-4 11 l-4 -11 l-11 -4 l11 -4 Z"
          fill={c.main} stroke={c.dark} strokeWidth="2" strokeLinejoin="round" />
        <circle cx="12" cy="-24" r="2.5" fill={c.accent} />
        <circle cx="-11" cy="-18" r="2" fill={c.accent} />
      </g>
    </>
  ),
  bow: (c) => (
    <>
      <path d="M6 -34 q-22 26 0 52" fill="none" stroke={c.main} strokeWidth="6" strokeLinecap="round" />
      <path d="M6 -34 L6 18" stroke={c.light} strokeWidth="2" />
      <path d="M-6 -8 h34" stroke={c.accent} strokeWidth="3.5" strokeLinecap="round" />
      <path d="M28 -8 l-7 -4 l0 8 Z" fill={c.dark} />
    </>
  ),
  rod: (c) => (
    <>
      <rect x="-4" y="0" width="8" height="16" rx="3" fill={c.accent} stroke={c.dark} strokeWidth="2" />
      <path d="M0 0 q10 -28 34 -42" stroke={c.main} strokeWidth="4" fill="none" strokeLinecap="round" />
      <path d="M34 -42 q4 14 -6 22" stroke={c.dark} strokeWidth="1.6" fill="none" />
      <circle cx="28" cy="-20" r="3.5" fill={c.light} stroke={c.dark} strokeWidth="1.6" />
    </>
  ),
  flag: (c) => (
    <>
      <rect x="-3" y="-40" width="6" height="56" rx="3" fill={c.dark} />
      <path d="M3 -38 q20 6 34 -2 l0 22 q-16 8 -34 2 Z" fill={c.main} stroke={c.dark} strokeWidth="2.5" />
      <path d="M3 -28 q18 6 34 0" stroke={c.accent} strokeWidth="4" fill="none" />
      <circle cx="0" cy="-42" r="4" fill={c.accent} stroke={c.dark} strokeWidth="2" />
    </>
  ),
};

/* ── BODY ──────────────────────────────────────────────────────────────────
   Origin between the shoulders. These are drawn UNDER the head on both
   animals, so anything that would cover a face is drawn small on purpose. */

const BODY = {
  cape: (c) => (
    <>
      <path d="M-30 -12 q30 10 60 -12 q10 42 -6 62 q-30 12 -58 -2 q-12 -22 4 -48 Z"
        fill={c.main} stroke={c.dark} strokeWidth="3" />
      <path d="M-22 6 q22 10 44 -4" stroke={c.accent} strokeWidth="3.5" fill="none" opacity="0.75" />
      <rect x="-14" y="-20" width="28" height="8" rx="4" fill={c.light} stroke={c.dark} strokeWidth="2.5" />
    </>
  ),
  pack: (c) => (
    <>
      <rect x="-24" y="-18" width="48" height="40" rx="10" fill={c.main} stroke={c.dark} strokeWidth="3" />
      <rect x="-24" y="-2" width="48" height="9" fill={c.dark} opacity="0.7" />
      <circle cx="0" cy="-8" r="5" fill={c.accent} />
      <path d="M-18 22 q4 12 10 16 M18 22 q-4 12 -10 16" stroke={c.dark} strokeWidth="3.5" fill="none" />
    </>
  ),
  jetpack: (c) => (
    <>
      <rect x="-26" y="-16" width="22" height="38" rx="10" fill={c.main} stroke={c.dark} strokeWidth="3" />
      <rect x="6" y="-16" width="22" height="38" rx="10" fill={c.main} stroke={c.dark} strokeWidth="3" />
      <rect x="-20" y="-8" width="10" height="5" rx="2" fill={c.light} />
      <ellipse cx="-15" cy="30" rx="8" ry="11" fill={c.accent} className="tt-flame" />
      <ellipse cx="17" cy="30" rx="8" ry="11" fill={c.accent} className="tt-flame" />
    </>
  ),
  wings: (c) => (
    <>
      <path d="M-8 -6 q-30 -22 -46 -6 q10 6 6 16 q14 10 34 6 Z"
        fill={c.main} stroke={c.dark} strokeWidth="2.5" />
      <path d="M8 -6 q30 -22 46 -6 q-10 6 -6 16 q-14 10 -34 6 Z"
        fill={c.main} stroke={c.dark} strokeWidth="2.5" />
      <path d="M-14 0 q-18 -8 -30 -4 M14 0 q18 -8 30 -4" stroke={c.accent} strokeWidth="2.5" fill="none" />
    </>
  ),
  scarf: (c) => (
    <>
      <path d="M-26 -6 q26 14 52 -6 q4 12 -2 16 q-26 16 -52 0 Z"
        fill={c.main} stroke={c.dark} strokeWidth="2.5" />
      <path d="M18 4 q14 12 10 30 q-12 2 -18 -8 Z" fill={c.main} stroke={c.dark} strokeWidth="2.5" />
      <path d="M20 12 q8 10 6 20" stroke={c.accent} strokeWidth="3" fill="none" />
    </>
  ),
  armour: (c) => (
    <>
      <path d="M-28 -14 q28 -10 56 0 q2 30 -6 40 q-22 10 -44 0 q-8 -10 -6 -40 Z"
        fill={c.main} stroke={c.dark} strokeWidth="3" />
      <path d="M-20 0 q20 8 40 0 M-18 14 q18 8 36 0" stroke={c.dark} strokeWidth="2.5" fill="none" opacity="0.7" />
      <circle cx="0" cy="-6" r="6" fill={c.accent} stroke={c.dark} strokeWidth="2" />
    </>
  ),
  quiver: (c) => (
    <>
      <rect x="-12" y="-10" width="26" height="42" rx="8" fill={c.main} stroke={c.dark} strokeWidth="3"
        transform="rotate(16 0 0)" />
      <g transform="rotate(16 0 0)" stroke={c.dark} strokeWidth="3" strokeLinecap="round">
        <path d="M-4 -10 v-18 M2 -10 v-22 M8 -10 v-16" />
      </g>
      <g transform="rotate(16 0 0)" fill={c.accent}>
        <circle cx="-4" cy="-30" r="3" /><circle cx="2" cy="-34" r="3" /><circle cx="8" cy="-28" r="3" />
      </g>
    </>
  ),
  shellspikes: (c) => (
    <>
      <g fill={c.main} stroke={c.dark} strokeWidth="2.5" strokeLinejoin="round">
        <path d="M-30 10 l8 -26 l8 26 Z" />
        <path d="M-10 4 l10 -32 l10 32 Z" />
        <path d="M14 10 l8 -26 l8 26 Z" />
      </g>
      <path d="M-22 -6 v10 M0 -14 v14 M22 -6 v10" stroke={c.accent} strokeWidth="2.5" />
    </>
  ),
};

/**
 * Every shape, by slot. NOT exported — a file that exports both a component and
 * data breaks fast refresh, and the thing a test actually wants to know is not
 * "is there a key called tricorn" but "does an item draw anything", which is
 * answered by rendering it. That is what the catalogue test does.
 */
const GEAR_SHAPES = { hat: HATS, face: FACES, held: HELD, body: BODY };

/**
 * Draw one piece of kit.
 *
 * Returns null for a shape nobody drew rather than throwing. A cosmetic that
 * fails to render must not take the screen it is worn on down with it — the
 * player would lose the whole game rather than one hat, and the catalogue test
 * is what stops the hat going missing in the first place.
 */
export function GearPiece({ slot, shape, palette }) {
  const draw = GEAR_SHAPES[slot]?.[shape];
  if (!draw) return null;
  return <g className={`tt-gear-piece tt-gear-${slot}`}>{draw(P(palette))}</g>;
}
