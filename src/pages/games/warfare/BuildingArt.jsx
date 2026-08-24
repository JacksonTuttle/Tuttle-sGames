/**
 * BuildingArt — the base, drawn, instead of a grid of emoji.
 *
 * Same technique as TroopArt and for the same reasons: shapes in code, nothing
 * to download, one table to recolour from, and a test that can prove every
 * building in the catalogue has art.
 *
 * ── THE BUDGET IS THE DESIGN, AND IT IS MUCH TIGHTER THAN THE TROOPS' ───────
 *
 * A base at the top Headquarters level is ONE HUNDRED AND FIFTY buildings,
 * NINETY OF THEM WALLS, and during a raid there are up to fifty troops on top
 * of that. So:
 *
 *   A WALL IS THREE SHAPES AND NEVER MOVES. It is sixty per cent of everything
 *   on the board; anything clever about it is paid for ninety times.
 *
 *   NOTHING ANIMATES UNLESS THE SIM SAYS IT IS FIRING. That is not only about
 *   frames — a fort where a hundred and fifty things jiggle is noise, and the
 *   one thing worth noticing during a raid is which tower is shooting. It is
 *   already tracked: `firing` comes from the live shot list in BaseGrid.
 *
 * The two exceptions are the two there is at most one or two of — the
 * Headquarters flag and the Treasury's glint — which come to three moving
 * things on a full base rather than a hundred and fifty.
 */
import { LOOK, AIM } from '../../../utils/warfare/buildingLooks';
import { metalOf, shadeOf, at } from '../../../utils/economy/tierLook';

/**
 * The stone plinth every defence stands on, so a fort reads as one fort — and
 * the one part of a defence that says how far up its ladder it is.
 *
 * THE BAND IS THE TIER, and it is the band rather than the body on purpose.
 * The body's fill already means something — what kind of building this is,
 * which is the first thing a raider reads — and two meanings on one channel
 * costs more than it buys. The band is a separate strip, full width, and big
 * enough to read as a colour at the twenty-two pixels a cell gets on the
 * narrowest phone here.
 *
 * The FOOTING is the other half, and it is there because colour alone is not
 * enough: a wider course under a bronze tower changes the outline, and a
 * silhouette survives being small in a way a hue does not.
 */
const Plinth = ({ stone, accent, tier }) => {
  const metal = at(tier, 'metal') ? metalOf(tier) : accent;
  const shade = at(tier, 'metal') ? shadeOf(tier) : accent;
  return (
    <>
      {at(tier, 'footing') && (
        <path d="M2.2 21.4 L 3.4 18.2 h 17.2 l 1.2 3.2 Z" fill={shade} />
      )}
      <path d="M3.6 21.4 L 5.4 13.6 h 13.2 l 1.8 7.8 Z" fill={stone} />
      <path d="M3.6 21.4 L 5.4 13.6 h 3 L 7 21.4 Z" fill="rgba(255,255,255,0.1)" />
      <rect x="4.6" y="12.4" width="14.8" height="2.4" rx="0.8" fill={metal} />
      {at(tier, 'crest') && (
        <>
          <rect x="3.4" y="11.6" width="17.2" height="1.1" rx="0.55" fill={metal} />
          {/* Merlons at the far corners rather than a crest in the middle:
              the heads live in the middle of the tile and one of them would
              simply be drawn over it. Out here the head sits AMONG them,
              which is what a gold tower ought to look like anyway. */}
          <rect x="3.8" y="9.4" width="2.4" height="2.6" rx="0.6" fill={metal} />
          <rect x="17.8" y="9.4" width="2.4" height="2.6" rx="0.6" fill={metal} />
        </>
      )}
    </>
  );
};

/**
 * What sits on the mount. Drawn pointing right, like the troops.
 *
 * A SECOND BARREL AT SILVER, on the heads that have a barrel to double. This
 * is the change people mean when they say a building should look upgraded —
 * the outline itself is different, so it reads across a whole board at once
 * rather than needing to be looked at. The heads with nothing to double are
 * left alone rather than given something arbitrary: a Bog Vent with two of
 * anything is not a better Bog Vent, it is a confusing one.
 */
function Head({ head, trim, accent, tier }) {
  const twin = at(tier, 'twin');
  switch (head) {
    case 'bolt':
      return (
        <g className="bs-turret">
          <rect x="8.4" y="7.4" width="7.6" height="3.4" rx="1.6" fill={accent} />
          <rect x="14.6" y="8.2" width="7" height="1.8" rx="0.9" fill={trim} />
          {twin && <rect x="14.6" y="10.4" width="5.8" height="1.5" rx="0.75" fill={trim} />}
        </g>
      );
    case 'arm':
      return (
        <g className="bs-turret">
          <rect x="7" y="9.4" width="10" height="1.8" rx="0.9" fill={accent} transform="rotate(-28 12 10.3)" />
          <circle cx="17.6" cy="6.4" r="2.6" fill={trim} />
        </g>
      );
    case 'spikes':
      return (
        <g className="bs-turret">
          {[6.4, 10, 13.6, 17.2].map((x, i) => (
            <path key={i} d={`M${x} 12.6 L ${x + 1.5} 5.6 L ${x + 3} 12.6 Z`} fill={trim} />
          ))}
        </g>
      );
    case 'quill':
      return (
        <g className="bs-turret">
          <circle cx="12" cy="9" r="3.8" fill={accent} />
          {[0, 45, 90, 135, 180, 225, 270, 315].map(a => (
            <rect key={a} x="11.4" y="3.4" width="1.2" height="3.6" rx="0.6" fill={trim}
              transform={`rotate(${a} 12 9)`} />
          ))}
        </g>
      );
    case 'long':
      return (
        <g className="bs-turret">
          <circle cx="9.6" cy="9.4" r="3.2" fill={accent} />
          <rect x="11.4" y="8.5" width="11.4" height="1.8" rx="0.9" fill={trim} />
          {twin && <rect x="11.4" y="10.7" width="9.4" height="1.5" rx="0.75" fill={trim} />}
        </g>
      );
    case 'tube':
      return (
        <g className="bs-turret">
          <rect x="8.4" y="4.4" width="6" height="8.6" rx="2.4" fill={accent} transform="rotate(24 11.4 8.7)" />
          <ellipse cx="14.6" cy="4.6" rx="3" ry="1.5" fill={trim} transform="rotate(24 14.6 4.6)" />
        </g>
      );
    case 'flare':
      return (
        <g className="bs-turret">
          <path d="M7.6 12.4 L 9.6 6.6 h 4.8 l 2 5.8 Z" fill={accent} />
          <path d="M9 6.6 L 7 2.8 h 10 l -2 3.8 Z" fill={trim} />
        </g>
      );
    case 'bow':
      return (
        <g className="bs-turret">
          <path d="M8 3.8 A 7 7 0 0 1 8 15.4" stroke={trim} strokeWidth="1.8" fill="none" strokeLinecap="round" />
          <line x1="8" y1="3.8" x2="8" y2="15.4" stroke={accent} strokeWidth="0.9" />
          <rect x="4.4" y="8.6" width="12" height="1.6" rx="0.8" fill={accent} />
        </g>
      );
    case 'dome':
      return (
        <g className="bs-turret">
          <path d="M4.8 12.6 a 7.2 6.4 0 0 1 14.4 0 Z" fill={accent} />
          <path d="M7.4 12.6 a 4.6 4.2 0 0 1 9.2 0" fill="none" stroke={trim} strokeWidth="1.1" />
          <path d="M4.8 12.6 h 14.4" stroke={trim} strokeWidth="1.1" />
        </g>
      );
    case 'skyward':
      return (
        <g className="bs-turret">
          <rect x="9" y="8" width="6" height="4" rx="1.4" fill={accent} />
          <rect x="13.4" y="1.8" width="2" height="8.6" rx="1" fill={trim} transform="rotate(34 14.4 6.1)" />
          <rect x="10" y="1.8" width="2" height="8.6" rx="1" fill={trim} transform="rotate(20 11 6.1)" />
          {twin && <rect x="7" y="3" width="1.8" height="7.4" rx="0.9" fill={trim} transform="rotate(6 7.9 6.7)" />}
        </g>
      );
    case 'cross':
      return (
        <g className="bs-turret">
          <rect x="7.6" y="8.4" width="9" height="2.2" rx="1" fill={accent} />
          <rect x="10.6" y="5.2" width="1.6" height="8.4" rx="0.8" fill={trim} />
          <rect x="14.6" y="8.8" width="6.4" height="1.4" rx="0.7" fill={trim} />
          {twin && <rect x="14.6" y="10.6" width="5.2" height="1.2" rx="0.6" fill={trim} />}
        </g>
      );
    case 'beak':
      return (
        <g className="bs-turret">
          <ellipse cx="11.6" cy="9" rx="5.4" ry="4.2" fill={accent} />
          <path d="M16 8.2 L 21.6 9.6 L 16 11 Z" fill={trim} />
          <circle cx="13.4" cy="7.6" r="1.1" fill="#fff" />
          <circle cx="13.7" cy="7.6" r="0.55" fill="#1c2430" />
        </g>
      );
    case 'coil':
      return (
        <g className="bs-turret">
          <rect x="10.6" y="4" width="2.8" height="9" rx="1.2" fill={accent} />
          {[5.4, 7.8, 10.2].map((y, i) => (
            <ellipse key={i} cx="12" cy={y} rx="4.6" ry="1.3" fill="none" stroke={trim} strokeWidth="1.1" />
          ))}
        </g>
      );
    case 'mine':
      return (
        <g className="bs-turret">
          <circle cx="12" cy="8.4" r="4.2" fill={accent} />
          {[0, 60, 120, 180, 240, 300].map(a => (
            <rect key={a} x="11.4" y="2.6" width="1.3" height="2.6" rx="0.6" fill={trim}
              transform={`rotate(${a} 12 8.4)`} />
          ))}
        </g>
      );
    case 'shard':
      return (
        <g className="bs-turret">
          <path d="M12 2.4 L 15.8 9 L 12 13.2 L 8.2 9 Z" fill={trim} opacity="0.9" />
          <path d="M12 2.4 L 12 13.2" stroke="#fff" strokeWidth="0.8" opacity="0.6" />
        </g>
      );
    case 'spout':
      return (
        <g className="bs-turret">
          <path d="M8 12.6 q 0 -7 4 -9.4 q 4 2.4 4 9.4 Z" fill={trim} opacity="0.85" />
          <circle cx="12" cy="6" r="1.4" fill="#fff" opacity="0.5" />
        </g>
      );
    case 'bubble':
      return (
        <g className="bs-turret">
          <circle cx="10.4" cy="9.6" r="2.4" fill={trim} opacity="0.8" />
          <circle cx="14.2" cy="6.8" r="1.7" fill={trim} opacity="0.6" />
          <circle cx="12.4" cy="4.2" r="1.1" fill={trim} opacity="0.45" />
        </g>
      );
    case 'stub':
      return (
        <g className="bs-turret">
          <rect x="8.6" y="8" width="5.4" height="3.6" rx="1.4" fill={accent} />
          <rect x="13.4" y="8.9" width="6" height="1.8" rx="0.9" fill={trim} />
          {twin && <rect x="13.4" y="11" width="5" height="1.4" rx="0.7" fill={trim} />}
        </g>
      );
    case 'flame':
      return (
        <g className="bs-turret">
          <rect x="9.6" y="6.6" width="4.8" height="6.4" rx="1.8" fill={accent} />
          <path className="bs-flicker" d="M12 1.6 q 3.2 3 1.6 5.2 q -1.6 2 -3.2 0 q -1.6 -2.2 1.6 -5.2 Z" fill={trim} />
        </g>
      );
    default:
      return null;
  }
}

/**
 * ── HOW EACH HEAD FACES THE THING IT IS SHOOTING ────────────────────────────
 *
 * Three answers, and which one a head gets was decided by drawing all twenty
 * of them at four bearings and looking, not by reasoning about it.
 *
 * TURNS: a barrel on a mount, and nothing about it that has to stay upright.
 * These read perfectly at any angle — the Bolt Tower pointing straight down at
 * something beneath it is exactly right.
 *
 * FLIPS: it has a direction AND an up. A catapult arm, a bow, the Sky
 * Piercer's raised barrels, the Sky Eagle's head with an eye in it. Rotated a
 * hundred and eighty degrees these come out upside down and read as a sprite
 * that has come off its mount — the eagle in particular just looks dead. So
 * they turn to face left or right and stay the right way up, which is what
 * every 2D sprite in this game already does; the troops have had it all along.
 *
 * NEITHER: a Spike Ring is spikes standing up, a Quill Post throws in every
 * direction at once, a Bog Vent is a hole in the ground. There is no direction
 * to show. These are also the ones where rotation would be INVISIBLE — a ring
 * of eight quills turned 45° is the same ring — so there is nothing to win
 * against the cost of looking broken.
 *
 * Facts about the DRAWING, not about the catalogue, which is why they live
 * here beside the shapes rather than in buildingLooks with the colours.
 */
const TURNS = new Set(['bolt', 'long', 'stub', 'cross']);
const FLIPS = new Set(['arm', 'tube', 'bow', 'beak', 'skyward']);

/** Which way a bearing points, as a sprite that only has two sides. Due north
 *  and due south round to facing right, which is the way they are drawn. */
const facesLeft = (aim) => Math.abs(aim) > 90;

/**
 * TWO NESTED GROUPS, AND IT HAS TO BE TWO.
 *
 * The recoil is a CSS animation on `.bs-turret` — `transform: translateX()` —
 * and in SVG a CSS transform REPLACES the element's own transform rather than
 * combining with it. Put the aim on the same group and every shot would snap
 * the barrel back to due east for the 0.22s the recoil runs, which is the
 * exact bug the Gnat Swarm had. One group aims, the one inside it recoils, and
 * the two never touch each other.
 */
const Turret = ({ look, trim, aim, tier }) => {
  const head = <Head head={look.head} trim={trim} accent={look.accent} tier={tier} />;
  const turn = TURNS.has(look.head);
  const flip = FLIPS.has(look.head);
  return (
    <>
      <Plinth stone={look.stone} accent={look.accent} tier={tier} />
      {turn || flip ? (
        <g className="bs-aim" style={{
          transform: turn ? `rotate(${aim}deg)` : `scaleX(${facesLeft(aim) ? -1 : 1})`,
        }}>
          {head}
        </g>
      ) : head}
    </>
  );
};

/** The Headquarters. The one building on the board with a flag on it, because
 *  it is the one everybody is aiming at. */
const Core = ({ look, tier }) => (
  <>
    <path d="M3.4 21.6 V 9.6 h 17.2 v 12 Z" fill={look.stone} />
    <path d="M3.4 9.6 h 3.4 v -2.6 h 2.6 v 2.6 h 2.8 v -2.6 h 2.6 v 2.6 h 2.8 v -2.6 h 2.6 v 2.6 Z"
      fill={at(tier, 'metal') ? metalOf(tier) : look.accent} />
    <rect x="9.6" y="14.4" width="4.8" height="7.2" rx="0.6" fill="#4a3f2c" />
    <path d="M9.6 16.4 a 2.4 2.4 0 0 1 4.8 0 Z" fill="#4a3f2c" />
    {/* A course of the tier's material across the keep. The Headquarters is
        the one building everybody is aiming at, so it is worth reading how
        far up its ladder it is from across the board. */}
    {at(tier, 'footing') && <rect x="3.4" y="12.4" width="17.2" height="1.6" fill={shadeOf(tier)} />}
    <rect x="11.4" y="1" width="1" height="6.6" fill="#6d6152" />
    <path className="bs-flag" d="M12.4 1.4 h 6.2 l -1.8 2 1.8 2 h -6.2 Z" fill="#d2543f" />
    {at(tier, 'twin') && (
      <>
        <rect x="5.6" y="4.4" width="0.8" height="4" fill="#6d6152" />
        <path className="bs-flag" d="M6.4 4.6 h 3.6 l -1 1.2 1 1.2 h -3.6 Z" fill="#d2543f" />
      </>
    )}
  </>
);

/** The Treasury. */
const Vault = ({ look, tier }) => (
  <>
    <path d="M3.8 21.4 V 11 q 8.2 -4.4 16.4 0 v 10.4 Z" fill={look.stone} />
    <rect x="3.8" y="12.6" width="16.4" height="2.2"
      fill={at(tier, 'metal') ? shadeOf(tier) : 'rgba(0,0,0,0.28)'} />
    <rect x="10.4" y="14.4" width="3.2" height="4" rx="1" fill={look.accent} />
    <circle className="bs-glint" cx="7.4" cy="18.2" r="2" fill={look.accent} />
    <circle className="bs-glint2" cx="16.4" cy="18.6" r="1.6" fill={look.accent} />
    {/* A fuller treasury as it grows. The building whose whole purpose is
        holding coins should look like it holds more of them. */}
    {at(tier, 'twin') && <circle cx="12" cy="19.6" r="1.5" fill={look.accent} />}
    {at(tier, 'crest') && <circle cx="10" cy="16.8" r="1.2" fill={metalOf(tier)} />}
  </>
);

/** The Coin Mine. */
const Mine = ({ look, tier }) => (
  <>
    <path d="M3.8 21.4 L 12 9.4 L 20.2 21.4 Z" fill={look.stone} />
    <path d="M12 9.4 L 20.2 21.4 L 12 21.4 Z" fill="rgba(0,0,0,0.2)" />
    <circle cx="12" cy="17.4" r="2.6" fill={at(tier, 'metal') ? metalOf(tier) : look.accent} />
    <circle cx="12" cy="17.4" r="1" fill="rgba(0,0,0,0.3)" />
    {at(tier, 'twin') && (
      <>
        <circle cx="7.6" cy="19.6" r="1.3" fill={metalOf(tier)} />
        <circle cx="16.4" cy="19.6" r="1.3" fill={metalOf(tier)} />
      </>
    )}
  </>
);

/**
 * A wall.
 *
 * NINETY OF THESE ON A FULL BASE. Three shapes, flat colours, no animation and
 * no gradient — this is the one sprite in the file whose cost is multiplied by
 * a hundred, and it is also the one nobody looks at directly.
 */
const Wall = ({ look, tier }) => (
  <>
    <rect x="2.4" y="6.4" width="19.2" height="14" rx="1.6" fill={look.stone} />
    <rect x="2.4" y="12.4" width="19.2" height="1.4"
      fill={at(tier, 'metal') ? metalOf(tier) : look.accent} />
    <rect x="11.2" y="6.4" width="1.4" height="6" fill={look.accent} />
    {/* THE ONLY THING A WALL GAINS, and it is a fourth rectangle rather than
        a fifth. Ninety of these on a full base means every shape here is paid
        for ninety times — but walls are also most of what a board LOOKS like,
        so a ring that visibly turns to bronze is the single biggest change an
        upgrade can make to a base, for one rect. */}
    {at(tier, 'footing') && (
      <rect x="2.4" y="6.4" width="19.2" height="1.6" rx="0.8" fill={shadeOf(tier)} />
    )}
  </>
);

/** The Pit Trap: a hole, so it should read as one. */
const Pit = ({ look, trim, tier }) => (
  <>
    <ellipse cx="12" cy="15.4" rx="9" ry="6" fill="#2a2620" />
    <ellipse cx="12" cy="14.4" rx="9" ry="6" fill={look.stone} />
    {at(tier, 'metal') && (
      <ellipse cx="12" cy="14.4" rx="9" ry="6" fill="none"
        stroke={metalOf(tier)} strokeWidth="1" />
    )}
    <ellipse cx="12" cy="15" rx="6.4" ry="4.2" fill="#211d18" />
    {[7.4, 12, 16.6].map((x, i) => (
      <path key={i} d={`M${x - 1.4} 17 L ${x} 11.4 L ${x + 1.4} 17 Z`} fill={trim} opacity="0.85" />
    ))}
    {/* Only its owner ever sees a trap standing — a raider gets nothing until
        it goes off — so this is for the person laying the base out. */}
    {at(tier, 'twin') && (
      <>
        <path d="M4.4 17.6 L 5.6 13.4 L 6.8 17.6 Z" fill={trim} opacity="0.85" />
        <path d="M17.2 17.6 L 18.4 13.4 L 19.6 17.6 Z" fill={trim} opacity="0.85" />
      </>
    )}
  </>
);

/** The Bog Vent. */
const Vent = ({ look, trim, tier }) => (
  <>
    <ellipse cx="12" cy="18" rx="8.4" ry="4" fill={look.stone} />
    <ellipse cx="12" cy="17" rx="5.4" ry="2.6"
      fill={at(tier, 'metal') ? metalOf(tier) : look.accent} />
    <Head head="bubble" trim={trim} accent={look.accent} tier={tier} />
    {at(tier, 'twin') && <circle cx="16.6" cy="12.4" r="1.4" fill={trim} opacity="0.55" />}
  </>
);

const PLANS = { turret: Turret, core: Core, vault: Vault, mine: Mine, wall: Wall, pit: Pit, vent: Vent };

/**
 * One building, drawn.
 *
 * @param type    building type from the catalogue
 * @param targets what it can shoot at, which colours its trim — passed in
 *                rather than looked up, because it belongs to base.js and
 *                this file has no business owning a second copy of it.
 * @param dead    destroyed: drawn as rubble rather than hidden, because a
 *                wrecked building still occupies its ground.
 * @param tier    1..5, from tierOf in base.js — Rough, Stone, Bronze, Silver,
 *                Gold. PASSED IN rather than derived from a level here: the
 *                board already works it out for the frame round the button,
 *                and two places computing which tier a level is in is two
 *                places to disagree about it. Defaults to 1 so every caller
 *                that has no level — the build tray, the rules page — draws
 *                the building as it comes out of the box.
 * @param aim     bearing in degrees from east, straight off the sim — see
 *                `b.aim` in raid.js. Absent everywhere except a live battle,
 *                which is why it defaults to facing the way the sprite is
 *                drawn: a base in the editor looks like a base, not like a
 *                fort mid-fight.
 */
export default function BuildingArt({ type, targets, dead = false, tier = 1, aim = 0, className = '' }) {
  const look = LOOK[type];
  // No silent fallback — see the note on TroopArt. A building drawn as the
  // wrong building is a board that lies about what is there.
  if (!look) return null;
  const Plan = PLANS[look.plan];
  const trim = AIM[targets] || look.accent;
  return (
    <svg
      className={`bs bs-p-${look.plan}${dead ? ' bs-dead' : ''}${className ? ` ${className}` : ''}`}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <Plan look={look} trim={trim} aim={aim} tier={tier} />
    </svg>
  );
}
