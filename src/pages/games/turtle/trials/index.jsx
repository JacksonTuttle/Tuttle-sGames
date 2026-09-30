/**
 * Trial — renders whichever of the twelve escape minigames it is asked for.
 *
 * ── WHY THIS IS A SWITCH AND NOT A MAP LOOKUP ───────────────────────────────
 *
 * A `{ lockpick: Lockpick, mash: Mash, ... }` map read during render is
 * shorter, and it is the obvious way to write this. It is also indistinguish-
 * able, to React and to the lint rule that enforces it, from a component
 * DEFINED inline — which really would throw its state away on every render.
 * The rule cannot tell a static map lookup from that, and it is right not to
 * guess.
 *
 * So every tag below is a module-level import, resolved at build time. Adding
 * a thirteenth means one import and one case, which is the same amount of
 * typing the map cost.
 *
 * The default is the lockpick rather than null: a rescue must never dead-end
 * on an unknown id, because by the time this renders the attempt is already
 * spent and the player would be left with a screen they cannot act on.
 */
import Lockpick from './Lockpick';
import Mash from './Mash';
import OddOne from './OddOne';
import Dodge from './Dodge';
import Steady from './Steady';
import Bubbles from './Bubbles';
import Ring from './Ring';
import Crabs from './Crabs';
import Tumblers from './Tumblers';
import Chain from './Chain';
import Knot from './Knot';
import Current from './Current';

export default function Trial({ id, ...rest }) {
  switch (id) {
    case 'mash': return <Mash {...rest} />;
    case 'oddOne': return <OddOne {...rest} />;
    case 'dodge': return <Dodge {...rest} />;
    case 'steady': return <Steady {...rest} />;
    case 'bubbles': return <Bubbles {...rest} />;
    case 'ring': return <Ring {...rest} />;
    case 'crabs': return <Crabs {...rest} />;
    case 'tumblers': return <Tumblers {...rest} />;
    case 'chain': return <Chain {...rest} />;
    case 'knot': return <Knot {...rest} />;
    case 'current': return <Current {...rest} />;
    case 'lockpick':
    default: return <Lockpick {...rest} />;
  }
}
