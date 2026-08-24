/**
 * TroopArt — the troops, drawn and moving, instead of an emoji.
 *
 * ── WHY SVG AND NOT SPRITE SHEETS ───────────────────────────────────────────
 *
 * The obvious way to animate twenty characters is a sheet of PNGs. It is also
 * the way that does not fit this app: every asset would be a file to author, a
 * file to ship, and a file to keep in step with a roster that changes — and
 * this game already draws its whole board in DOM elements on purpose, so that
 * a test can read what is on screen (see the header of BaseGrid).
 *
 * These are shapes in code. Nothing to download, they stay crisp at any size,
 * they recolour from one table, and a test can assert that every troop in the
 * roster has one — which a folder of images cannot do.
 *
 * ── ONE BODY PLAN, TWENTY CHARACTERS ────────────────────────────────────────
 *
 * It is Turtle Warfare, so most of the roster is a turtle carrying different
 * kit. That is not laziness, it is the thing that makes them read as an army
 * rather than as twenty unrelated doodles: same silhouette, same eye, and the
 * differences — shell colour, what it is holding, how it stands — are exactly
 * the differences that matter in a fight. The five that are not turtles are
 * the five that do not fight like turtles: the swarm, the two fliers, the
 * drifting bomb, and the two lumps of rock.
 *
 * ── WHAT MOVES, AND WHAT THAT COSTS ─────────────────────────────────────────
 *
 * A raid can have fifty of these on a phone. So every animation here is
 * TRANSFORM AND OPACITY ONLY, which the compositor can run without touching
 * layout or paint, and no sprite animates more than three of its own parts.
 * Anything that animated a colour, a radius or a position would be asking the
 * whole board to repaint sixty times a second with fifty of them on it.
 *
 * `state` is what the troop is doing, and it comes from the sim rather than
 * from a timer here: walking, hitting something, or floating if it flies.
 */
import { LOOK } from '../../../utils/warfare/troopLooks';
import { metalOf, shadeOf, at } from '../../../utils/economy/tierLook';

/** An eye, in the one place it is defined, because a face drawn twice is a
 *  face that ends up in two places. */
const Eye = ({ cx, cy, r = 0.9 }) => (
  <>
    <circle className="ts-eye-w" cx={cx} cy={cy} r={r} fill="#fff" />
    <circle className="ts-eye" cx={cx + r * 0.3} cy={cy} r={r * 0.5} fill="#1c2430" />
  </>
);

/**
 * What the turtle is carrying.
 *
 * EVERYTHING IS DRAWN FROM THE HAND, which sits at about (19, 15) — forward of
 * the shell and below the head. The first pass drew each kit wherever it
 * looked balanced on its own, which put the bow, the pick and the staff up at
 * y=5: above the head, touching nothing, floating alongside the troop like a
 * second object rather than something it was holding. At board size that reads
 * as a bug, not as a weapon.
 */
function Kit({ kit, metal, shell }) {
  switch (kit) {
    case 'sword':
      return (
        <g className="ts-kit">
          <rect x="19.9" y="7.4" width="1.3" height="7.6" rx="0.6" fill={metal} />
          <rect x="18.6" y="14.4" width="3.9" height="1.2" rx="0.6" fill="#8a6238" />
        </g>
      );
    case 'bow':
      return (
        <g className="ts-kit">
          <path d="M20.4 9.6 A 5.2 5.2 0 0 1 20.4 19.4" stroke={metal} strokeWidth="1.2" fill="none" strokeLinecap="round" />
          <line x1="20.4" y1="9.6" x2="20.4" y2="19.4" stroke="#e9eef4" strokeWidth="0.5" />
          <line x1="16.4" y1="14.5" x2="21.8" y2="14.5" stroke="#e9eef4" strokeWidth="0.7" />
        </g>
      );
    case 'keg':
      return (
        <g className="ts-kit">
          <rect x="18.4" y="11.6" width="5.2" height="6" rx="1.6" fill={metal} />
          <rect x="18.4" y="13.9" width="5.2" height="1" fill="#6b2b1f" />
          <path d="M21 11.6 q 1.5 -1.9 0.2 -3" stroke="#f0cf8c" strokeWidth="0.7" fill="none" />
          <circle className="ts-spark" cx="21.2" cy="8.2" r="1" fill="#ffd166" />
        </g>
      );
    case 'coin':
      return (
        <g className="ts-kit">
          <circle cx="20.6" cy="13.6" r="3" fill={metal} stroke="#a3812f" strokeWidth="0.7" />
          <circle cx="20.6" cy="13.6" r="1.2" fill="#a3812f" opacity="0.5" />
        </g>
      );
    case 'lance':
      return (
        <g className="ts-kit">
          <rect x="12.6" y="14" width="10.4" height="1.1" rx="0.5" fill="#8a6238" />
          <path d="M22.6 12.6 L 25.4 14.6 L 22.6 16.6 Z" fill={metal} />
        </g>
      );
    case 'shell':
      return (
        <g className="ts-kit">
          <circle cx="20.8" cy="12.6" r="2.7" fill={metal} />
          <path d="M22.3 10.5 q 1.5 -1.5 0.4 -2.7" stroke="#f0cf8c" strokeWidth="0.7" fill="none" />
          <circle className="ts-spark" cx="22.9" cy="7.6" r="0.9" fill="#ffd166" />
        </g>
      );
    case 'pick':
      return (
        <g className="ts-kit">
          <rect x="19.2" y="8.4" width="1.1" height="7.2" rx="0.5" fill="#8a6238" />
          <path d="M16.2 9.4 q 3.6 -2.3 7.2 0" stroke={metal} strokeWidth="1.5" fill="none" strokeLinecap="round" />
        </g>
      );
    case 'staff':
      return (
        <g className="ts-kit">
          <rect x="19.4" y="7.8" width="1.1" height="8" rx="0.5" fill="#6d6152" />
          <circle className="ts-glow" cx="19.9" cy="7.2" r="2" fill={metal} />
        </g>
      );
    case 'ring':
      return (
        <g className="ts-kit">
          <circle className="ts-spin" cx="20.4" cy="13.6" r="3.3" fill="none"
            stroke={metal} strokeWidth="1.3" strokeDasharray="3.4 2.2" />
        </g>
      );
    case 'heart':
      return (
        <g className="ts-kit">
          <path className="ts-glow"
            d="M20.6 16.2 l -2.5 -2.6 a 1.65 1.65 0 0 1 2.5 -2 a 1.65 1.65 0 0 1 2.5 2 Z"
            fill={metal} />
        </g>
      );
    case 'wand':
      return (
        <g className="ts-kit">
          <rect x="19" y="9.4" width="1" height="6.4" rx="0.5" fill="#3a3050" transform="rotate(20 19.5 12.6)" />
          <path className="ts-glow" d="M21.8 8 l 0.8 1.9 1.9 0.8 -1.9 0.8 -0.8 1.9 -0.8 -1.9 -1.9 -0.8 1.9 -0.8 Z" fill={metal} />
        </g>
      );
    case 'shield':
      return (
        <g className="ts-kit">
          <path d="M18.4 9.4 h 5.2 v 4.8 q 0 3.3 -2.6 4.7 q -2.6 -1.4 -2.6 -4.7 Z"
            fill={metal} stroke={shell} strokeWidth="0.8" />
        </g>
      );
    default:
      return null;
  }
}

/** The turtle everything else is a variation of. */
function Turtle({ look, tier }) {
  const { shell, skin, kit, metal } = look;
  return (
    <>
      <g className="ts-legs">
        <rect className="ts-leg-a" x="7.6" y="16.4" width="3.2" height="4.6" rx="1.5" fill={skin} />
        <rect className="ts-leg-b" x="13" y="16.4" width="3.2" height="4.6" rx="1.5" fill={skin} />
      </g>
      <g className="ts-body">
        <ellipse cx="11.6" cy="13.2" rx="7" ry="5.4" fill={shell} />
        {/* A PLATE ON THE SHOULDER, not a rim round the whole shell.
            The shell colour is WHICH TROOP THIS IS — a green Footsoldier, a
            purple Archer — and the first version of this outlined the lot in
            the tier's metal. At gold it worked exactly as badly as you would
            expect: every troop in the army came out a gold blob and the
            roster stopped being told apart at all. A plate is armour on one
            corner, so the identity colour keeps the area it had. */}
        {at(tier, 'metal') && (
          <path d="M13.4 8.6 q 4 0.6 4.6 3.6 q -2.8 -1.6 -5.2 0.2 Z" fill={metalOf(tier)} />
        )}
        <path d="M5.4 12.4 q 6.2 -3.4 12.4 0" stroke="rgba(0,0,0,0.22)" strokeWidth="0.9" fill="none" />
        <ellipse cx="11.6" cy="13.2" rx="2.6" ry="2" fill="rgba(255,255,255,0.14)" />
        {at(tier, 'twin') && (
          <path d="M6.2 10.6 q 5.4 -2.6 10.8 0" stroke={shadeOf(tier)} strokeWidth="1.2" fill="none" />
        )}
        <g className="ts-head">
          <circle cx="18.4" cy="11.4" r="3.1" fill={skin} />
          {/* A HELMET, which is the bit people actually notice. It is on the
              head group so it turns and bobs with the head rather than
              hovering where the head used to be. */}
          {at(tier, 'footing') && (
            <path d="M15.4 10.4 a 3.1 3.1 0 0 1 6 0 Z" fill={metalOf(tier)} />
          )}
          {at(tier, 'crest') && (
            <path d="M18 7.6 q 2.6 0.6 2.2 2.6 q -1.4 -1.2 -2.2 -0.4 Z" fill={metalOf(tier)} />
          )}
          <Eye cx={19.4} cy={10.8} />
        </g>
        {/* The arm. Without it every kit is an object floating beside a
            turtle rather than one it is holding. */}
        {kit && kit !== 'none' && (
          <rect x="15.6" y="14.2" width="4.4" height="1.8" rx="0.9" fill={skin} />
        )}
        <Kit kit={kit} metal={metal} shell={shell} />
      </g>
    </>
  );
}

/** The swarm. One gnat drawn three times at different offsets, because a
 *  swarm that is one insect is not a swarm. */
function Bug({ look, tier }) {
  const { shell, skin } = look;
  /**
   * PLACEMENT AND ANIMATION ON SEPARATE GROUPS, and this is not tidiness.
   *
   * A CSS `transform` beats the SVG `transform` ATTRIBUTE — the attribute is a
   * presentation attribute and loses to any real declaration. So a hover
   * keyframe of `translateY(...)` on the same element does not add to
   * `translate(x y) scale(s)`, it REPLACES it: all three gnats snapped to the
   * top-left corner at full size and the swarm rendered as one smudge. The
   * outer group places, the inner one moves, and neither touches the other.
   */
  const one = (x, y, s, cls) => (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <g className={cls}>
        <ellipse className="ts-wing-a" cx="-1" cy="-2.4" rx="3" ry="1.3" fill="rgba(230,244,255,0.7)" />
        <ellipse className="ts-wing-b" cx="1.4" cy="-2.4" rx="3" ry="1.3" fill="rgba(230,244,255,0.55)" />
        <ellipse cx="0" cy="0" rx="3.2" ry="2.2" fill={shell} />
        {/* THE ONE PLACE A RIM IS RIGHT. A gnat is three pixels across on a
            real board; a plate on it would be a dot nobody sees, and there is
            no identity colour to protect because the swarm is grey already. */}
        {at(tier, 'metal') && (
          <ellipse cx="0" cy="0" rx="3.2" ry="2.2" fill="none"
            stroke={metalOf(tier)} strokeWidth="0.8" />
        )}
        <ellipse cx="-0.6" cy="-0.5" rx="1.3" ry="0.8" fill="rgba(255,255,255,0.2)" />
        <circle cx="3" cy="-0.3" r="1.4" fill={skin} />
        <circle cx="3.5" cy="-0.5" r="0.55" fill="#1c2430" />
      </g>
    </g>
  );
  return (
    <g className="ts-body">
      {one(7.5, 16.5, 0.72, 'ts-bug-c')}
      {one(16, 15, 0.66, 'ts-bug-b')}
      {one(11.5, 9.5, 1, 'ts-bug-a')}
    </g>
  );
}

/** The fliers. A shelled body with real wings, so "this one ignores your
 *  walls" is visible from the board rather than only in the rules. */
function Bird({ look, tier }) {
  const { shell, skin } = look;
  return (
    <g className="ts-body">
      <ellipse className="ts-wing-a" cx="9.4" cy="9" rx="6.4" ry="2.6" fill={shell} opacity="0.85" />
      <ellipse cx="12" cy="13.4" rx="6" ry="4.2" fill={shell} />
      <ellipse cx="12" cy="13.4" rx="2.2" ry="1.5" fill="rgba(255,255,255,0.16)" />
      <path d="M6.4 14.6 q -3.4 1 -4.6 3.4" stroke={shell} strokeWidth="1.6" fill="none" strokeLinecap="round" />
      {at(tier, 'metal') && (
        <path d="M13.6 9.8 q 3.4 1.2 3.8 4 q -2.6 -1.6 -4.8 -0.4 Z" fill={metalOf(tier)} />
      )}
      <circle cx="18" cy="11.6" r="2.8" fill={skin} />
      {at(tier, 'footing') && <path d="M15.4 10.8 a 2.8 2.8 0 0 1 5.2 0 Z" fill={metalOf(tier)} />}
      {at(tier, 'crest') && <path d="M17.6 7.8 q 2.4 0.8 1.8 2.6 q -1.2 -1.2 -1.8 -0.6 Z" fill={metalOf(tier)} />}
      <path d="M20.4 11.4 L 23.6 12.4 L 20.4 13.4 Z" fill="#e8a84a" />
      <Eye cx={18.8} cy={11} r={0.85} />
      <ellipse className="ts-wing-b" cx="10.4" cy="10.2" rx="6.8" ry="2.4" fill={shell} />
    </g>
  );
}

/** The drifting bomb: a shell slung under a balloon. */
function Float({ look, tier }) {
  const { shell, skin } = look;
  return (
    <g className="ts-body">
      <path d="M12 3.4 a 6 6.6 0 0 1 6 6.6 q 0 4 -6 6.4 q -6 -2.4 -6 -6.4 a 6 6.6 0 0 1 6 -6.6 Z" fill={shell} />
      <path d="M9 5.4 a 4.4 5 0 0 1 2.6 -1.6" stroke="rgba(255,255,255,0.4)" strokeWidth="1" fill="none" strokeLinecap="round" />
      <line x1="10.4" y1="16" x2="10.4" y2="18.4" stroke="#4a3f34" strokeWidth="0.6" />
      <line x1="13.6" y1="16" x2="13.6" y2="18.4" stroke="#4a3f34" strokeWidth="0.6" />
      {at(tier, 'metal') && (
        <path d="M6.4 11.6 q 5.6 2.6 11.2 0" stroke={metalOf(tier)} strokeWidth="1.1" fill="none" />
      )}
      <rect x="9" y="18" width="6" height="4" rx="1.4" fill={skin} />
      {at(tier, 'footing') && <rect x="8.6" y="17.6" width="6.8" height="1.2" rx="0.6" fill={metalOf(tier)} />}
      <circle className="ts-spark" cx="12" cy="20" r="1.1" fill="#ffd166" />
    </g>
  );
}

/** The battering ram: a log on wheels, and nothing about it says turtle. */
function Log({ look, tier }) {
  const { shell, skin } = look;
  return (
    <>
      <g className="ts-legs">
        <circle className="ts-wheel-a" cx="8.4" cy="18.6" r="2.6" fill="#5b4a38" stroke="#a9906d" strokeWidth="0.8" />
        <circle className="ts-wheel-b" cx="16" cy="18.6" r="2.6" fill="#5b4a38" stroke="#a9906d" strokeWidth="0.8" />
      </g>
      <g className="ts-body">
        <rect x="3.4" y="9.4" width="17.4" height="6.6" rx="3.3" fill={shell} />
        <path d="M6 11 h 13" stroke={skin} strokeWidth="0.9" opacity="0.6" />
        <path d="M6 14.4 h 13" stroke="rgba(0,0,0,0.2)" strokeWidth="0.9" />
        {at(tier, 'metal') && (
          <>
            <rect x="7.4" y="9.4" width="1.6" height="6.6" fill={metalOf(tier)} />
            <rect x="15.4" y="9.4" width="1.6" height="6.6" fill={metalOf(tier)} />
          </>
        )}
        <rect x="19.6" y="8.6" width="3.6" height="8.2" rx="1.4"
          fill={at(tier, 'footing') ? metalOf(tier) : '#8f98a8'} />
      </g>
    </>
  );
}

/** The heavy ones. Rock rather than shell — they are the two that go through
 *  a base rather than around it. */
function Rock({ look, tier }) {
  const { shell, skin } = look;
  return (
    <>
      <g className="ts-legs">
        <rect className="ts-leg-a" x="7" y="16.8" width="4" height="4.4" rx="1.4" fill={shell} />
        <rect className="ts-leg-b" x="13.4" y="16.8" width="4" height="4.4" rx="1.4" fill={shell} />
      </g>
      <g className="ts-body">
        <path d="M4.6 13.6 L 7 7.4 L 15.8 6.4 L 19.6 11 L 17.8 17 L 7.4 17.6 Z" fill={shell} />
        {/* Same reasoning as the turtle's plate: a Stone Shell and a Leviathan
            are told apart by the colour of the rock, so the metal goes over a
            corner of it rather than round all of it. */}
        {at(tier, 'metal') && (
          <path d="M6.6 7.6 L 15.6 6.6 L 16.4 8.8 L 7.2 9.8 Z" fill={metalOf(tier)} />
        )}
        {at(tier, 'footing') && (
          <path d="M15.8 6.4 L 19.6 11 L 18.4 13.4 L 15 8.4 Z" fill={shadeOf(tier)} />
        )}
        <path d="M7 7.4 L 11 11.4 L 7.4 17.6" stroke="rgba(255,255,255,0.16)" strokeWidth="1" fill="none" />
        <path d="M15.8 6.4 L 12.6 11.6 L 17.8 17" stroke="rgba(0,0,0,0.2)" strokeWidth="1" fill="none" />
        <circle cx="9.6" cy="11.6" r="1.5" fill={skin} />
        <circle cx="14.6" cy="11.2" r="1.5" fill={skin} />
        <circle cx="10" cy="11.6" r="0.7" fill="#1c2430" />
        <circle cx="15" cy="11.2" r="0.7" fill="#1c2430" />
      </g>
    </>
  );
}

const PLANS = { turtle: Turtle, bug: Bug, bird: Bird, float: Float, log: Log, rock: Rock };

/**
 * One troop, drawn and moving.
 *
 * @param id     troop id from the roster
 * @param state  'walk' | 'attack' | 'idle'  — what it is doing
 * @param facing 1 for right, -1 for left. Mirrors the whole sprite, which is
 *               why every shape above is drawn facing right and only once.
 * @param tier   1..5, from tierOf in base.js — the same Rough/Stone/Bronze/
 *               Silver/Gold ladder the buildings climb, so a maxed
 *               Footsoldier and a maxed Bolt Tower are wearing the same gold.
 *               Defaults to 1, which is every caller that has no levels to
 *               hand: the Troops tab's own catalogue, the walkthrough, the
 *               rules page.
 */
export default function TroopArt({ id, state = 'walk', facing = 1, tier = 1, className = '' }) {
  const look = LOOK[id];
  // NO SILENT FALLBACK TO A DEFAULT SHAPE. A troop with no art would come out
  // looking like a Footsoldier, which is worse than coming out blank: the
  // board would be lying about what is attacking, and nothing would ever
  // report it. The test opposite this file is what catches a missing one.
  if (!look) return null;
  const Plan = PLANS[look.plan];
  return (
    <svg
      className={`ts ts-${state} ts-p-${look.plan}${look.lean ? ' ts-lean' : ''}${className ? ` ${className}` : ''}`}
      viewBox="0 0 24 24"
      style={facing < 0 ? { transform: 'scaleX(-1)' } : undefined}
      aria-hidden="true"
      focusable="false"
    >
      <Plan look={look} tier={tier} />
    </svg>
  );
}
