/**
 * WarfareHowToPlay — the "?" panel.
 *
 * Every number here is imported. A rules page that quietly disagrees with the
 * game is worse than none, because it is the one place a player goes when they
 * are already confused — and this app has already shipped a rules card
 * advertising a paytable that had been cut months earlier.
 */
import { useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  eggWantsStepTwo, eggStepTwoTaps, subscribeEggStep,
} from '../../../utils/easterEgg';
import {
  BUILDINGS, BUILD_MENU, GRID, MAX_LEVEL, LOOT_SHARE, SHIELD_MS, CAMP_MAX,
  HQ_LIMITS, HQ_TYPE, unlocksAt, DEFENCE_IDS, maxLevelOf, TIER_NAMES,
} from '../../../utils/warfare/base';
import {
  TROOPS, TROOP_IDS, ARMY_SPACE, RAID_MS, TROOP_MAX_LEVEL, TROOP_MULT,
  TROOP_UNLOCK,
} from '../../../utils/warfare/raid';
import { AI_DAILY_CAP } from '../../../utils/warfare/aiBases';
import '../golf/css/Golf.css';

/**
 * EggStepTwo — the second step of the easter egg, hidden in the Turtle Warfare
 * rules.
 *
 * ── WHAT WAS ASKED FOR ──────────────────────────────────────────────────────
 *
 * "Can we put the step 2 combo in here... Only show this after someone has
 * completed step one. Tell them the combo after the word fight."
 *
 * So it sits in the middle of a page about defences, where nobody who has not
 * started the egg will ever see it, and it says in plain words how to finish
 * step two.
 *
 * ── WHY THIS IS A GOOD HIDING PLACE AND NOT A RANDOM ONE ────────────────────
 *
 * The toast after step one says "tell your friends about it", which points at
 * the Friends screen and nothing more. That is the whole puzzle, and it is a
 * hard one — four tabs in an order nobody can guess. This is the way through
 * it: a page somebody curious enough to be reading rules pages will find, and
 * which costs them nothing to reach.
 *
 * IT COSTS NOTHING TO READ IT, and that is only true because the one-minute
 * window is gone. With the clock, a hint that took a detour through another
 * game's rules panel would kill the run it was helping — the hint and the
 * deadline could not both exist, which is part of why the deadline went.
 *
 * ── THE COMBO IS DERIVED, NOT TYPED ─────────────────────────────────────────
 *
 * eggStepTwoTaps() reads the words off EGG_SEQUENCE. A hint that said "Add,
 * Stats, Requests, Friends, Add" while the sequence wanted something else
 * would be worse than no hint at all: the player follows it, the run dies on
 * the first wrong tap, and the thing that lied to them is the thing that was
 * meant to help.
 */
function EggStepTwo() {
  /**
   * useSyncExternalStore, which is the React API for exactly this shape: a
   * value that lives in module state outside React and changes without a
   * render.
   *
   * The two obvious alternatives are both worse. Reading eggWantsStepTwo()
   * during render is an impure read React is allowed to tear on. Setting it
   * from a useEffect trips react-hooks/set-state-in-effect, which is the lint
   * gate's biggest remaining backlog in this repo and not a thing to add to.
   *
   * subscribeEggStep is the right subscription even though it can barely fire
   * here — step one ends on Roulette and step two on Friends, so neither lands
   * while this panel is open on the Turtle Warfare screen. Opening it fresh is
   * how anybody sees this. The subscription costs nothing and means the panel
   * cannot go stale if that ever stops being true.
   */
  const show = useSyncExternalStore(subscribeEggStep, eggWantsStepTwo, () => false);
  if (!show) return null;

  return (
    <p className="golf-howto-egg">
      <strong>🥚 You started something on the roulette table.</strong>{' '}
      It carries on over in <strong>Friends</strong>, and the order is{' '}
      <strong>{eggStepTwoTaps().join(', ')}</strong>. Take as long as you like
      — nothing here is on a clock. Then go and think about what you would buy.
    </p>
  );
}

export function WarfareRules() {
  const hours = Math.round(SHIELD_MS / 3600000);
  return (
    <div className="golf-howto">
      <h3>The idea</h3>
      <p>
        You have a base on a <strong>{GRID}×{GRID}</strong> grid. Mines fill its
        treasury while you are away. Other people come and try to take what is in
        it, and your defences fight them off on their own — you do not have to be
        there, and usually you are not.
      </p>
      <p>
        Then you go and do the same to them.
      </p>

      <h3>What is actually at stake</h3>
      <p>
        <strong>Only the treasury.</strong> A raider can take from there and
        nowhere else — never from your balance. Coins you won at golf, at the
        tables or on the road are not in danger however badly a raid goes.
      </p>
      <p>
        And even a perfect raid leaves you <strong>half of it</strong>. Losing
        everything to one raid you were asleep for is not a game, it is a reason
        to stop opening the app.
      </p>
      <p>
        Get beaten and you get a <strong>{hours}-hour shield</strong> — nobody
        can touch you until it lifts. That is there for whoever has the weakest
        base, who would otherwise be raided by everybody, all day, for ever.
      </p>

      <h3>The Headquarters decides everything</h3>
      <p>
        One rule, and it is the whole progression: <strong>your Headquarters
        level is the ceiling on everything else you own.</strong> How many of
        each building you may have, what level anything can be upgraded to,
        which troops you have at all, and how big your camp gets — all of it is
        capped at your Headquarters level.
      </p>
      <p>
        So when you are wondering what to spend on next, the answer is on the
        Base tab: the Headquarters panel lists exactly what the next level
        opens before you buy it. Upgrade the Headquarters, and a batch of new
        things becomes available at once.
      </p>

      <h3>Edit mode</h3>
      <p>
        Everything you do to your own base — build, upgrade, move, remove — happens
        in <strong>Edit base</strong>, the button under the board on the Base tab.
        It is its own screen, with the board pinned at the top and the build tray
        under it, so what you are placing and where it is going are never on
        different screens.
      </p>
      <p>
        <strong>Building takes two taps.</strong> The first shows a ghost where it
        would go, at its real size, with the ring showing how far it would shoot
        and any blind spot underneath it; the second buys it. The tray stays
        armed afterwards, so a row of walls is tap-tap, tap-tap.
      </p>
      <p>
        Selecting one of something you have several of — walls, most of all — also
        offers <strong>Upgrade all</strong>, which lifts every one of them a level in
        a single tap. It works through the <strong>lowest first</strong>, since the
        weakest wall is the one a raider walks through, and the button says how many
        it will do and what it will cost before you tap it. If you cannot afford the
        whole sweep it does as many as you can and tells you so.
      </p>
      <p>
        <strong>Moving lands on one tap</strong>, because it costs nothing and you
        can always move it back — select a building, tap <strong>Move</strong>, then
        tap where it goes. Removing is free as well and gives nothing back: it is
        a layout tool, not a way to turn buildings into coins. The Headquarters can
        be moved like anything else.
      </p>

      <h3>Building</h3>
      <table className="golf-card-table">
        <thead>
          <tr><th>Building</th><th>What it does</th><th>Unlocks</th><th>Max</th></tr>
        </thead>
        <tbody>
          {BUILD_MENU.map(id => (
            <tr key={id}>
              <td>{BUILDINGS[id].icon} {BUILDINGS[id].name}</td>
              <td>{BUILDINGS[id].desc}</td>
              <td>{id === HQ_TYPE ? '—'
                : unlocksAt(id) ? `HQ ${unlocksAt(id)}` : 'Start'}</td>
              <td>{HQ_LIMITS[id] ? HQ_LIMITS[id][MAX_LEVEL - 1] : BUILDINGS[id].max}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        There are <strong>{DEFENCE_IDS.length} defences</strong>, and the two
        things worth knowing before you spend on any of them are{' '}
        <strong>what they can shoot at</strong> and <strong>how far</strong>. A
        Bolt Tower cannot touch anything flying and a Sky Piercer cannot touch
        anything walking, so a base built entirely out of one of them loses to
        half the roster without a fight.
      </p>
      <EggStepTwo />
      <table className="golf-card-table">
        <thead>
          <tr><th>Defence</th><th>Hits</th><th>Range</th><th>Unlocks</th></tr>
        </thead>
        <tbody>
          {DEFENCE_IDS.map(id => (
            <tr key={id}>
              <td>{BUILDINGS[id].icon} {BUILDINGS[id].name}</td>
              <td>{{ ground: 'Ground', air: 'Air', both: 'Both' }[BUILDINGS[id].targets || 'ground']}
                {BUILDINGS[id].once ? ' · once' : ''}
                {BUILDINGS[id].splash ? ' · splash' : ''}
                {BUILDINGS[id].slow ? ' · slows' : ''}
                {BUILDINGS[id].chain ? ' · chains' : ''}
                {BUILDINGS[id].aura ? ' · all in range' : ''}</td>
              <td>{BUILDINGS[id].range[MAX_LEVEL - 1]}
                {BUILDINGS[id].minRange ? ` (blind under ${BUILDINGS[id].minRange})` : ''}</td>
              <td>HQ {unlocksAt(id) || 1}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Everything upgrades to <strong>level {MAX_LEVEL}</strong> — except the
        Coin Mine and the Treasury, which stop at{' '}
        <strong>level {maxLevelOf('mine')}</strong> on purpose. Mining is the
        only thing in this game that makes a coin out of nothing; everything
        else a raid moves comes out of somebody&rsquo;s treasury. Carrying that
        up fifteen levels would turn Turtle Warfare into a second turtle and
        devalue every hour anybody has spent on the first one. The back half of
        the ladder is fighting, not earning.
      </p>
      <p>
        The treasury
        is sized against your mines on purpose: a cap far bigger than your mines
        can fill is a treasury that is never full, so raiders find scraps — and a
        cap far smaller fills overnight and wastes everything the mines make
        after that. Grow both.
      </p>

      <p>
        And it <strong>shows</strong>. Everything you own changes how it looks
        as you upgrade it, through {TIER_NAMES.length} tiers —{' '}
        {TIER_NAMES.join(', ')} — so a base somebody has poured months into
        does not look like the one the game hands out on day one. The tier is
        measured against how far <em>that</em> building can go, so a fully
        upgraded Coin Mine looks finished even though its ladder is shorter
        than a tower&rsquo;s. Anything at the very top of its ladder shimmers.
      </p>

      <h3>Raiding</h3>
      <p>
        Pick an army, then <strong>tap the ground</strong> to send troops in —
        anywhere that is not shaded, which means anywhere a block clear of
        whatever is still standing, plus the rim of the board however tight the
        base is. That clearance is what still makes where somebody put their
        walls matter: a base packed tight leaves no room inside it that is a
        block off its own bricks, so there is nowhere to drop but beside it.
        Leave a courtyard, though, and a raider can stand in it — and as
        buildings come down their ground opens up behind them. A raid lasts{' '}
        <strong>{Math.round(RAID_MS / 1000)} seconds</strong>, or until every
        troop you brought is down.
      </p>
      <table className="golf-card-table">
        <thead>
          <tr><th>Troop</th><th>Space</th><th>Unlocks</th><th>What it is for</th></tr>
        </thead>
        <tbody>
          {TROOP_IDS.map(id => (
            <tr key={id}>
              <td>{TROOPS[id].icon} {TROOPS[id].name}</td>
              <td>{TROOPS[id].housing}</td>
              <td>{TROOP_UNLOCK[id] > 1 ? `HQ ${TROOP_UNLOCK[id]}` : 'Start'}</td>
              <td>{TROOPS[id].desc}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        How much you take is <strong>how much you flattened</strong>, out of the{' '}
        {Math.round(LOOT_SHARE * 100)}% at stake. Raid an empty treasury and you
        get nothing however cleanly you did it, so pick targets that have
        something in them.
      </p>
      <p>
        <strong>Walls do not count toward that percentage</strong>, and your
        troops will not waste time on them either. A wall is something in your
        way, not something worth points — so one only comes down when it is
        genuinely blocking the route through, and the raid <em>ends</em> the
        moment nothing worth hitting is left standing, however many bricks
        are still up.
      </p>
      <p>
        <strong>Traps are invisible until they go off.</strong> You cannot see
        a Pit Trap or a Sky Mine on somebody else&rsquo;s base — not in the
        battle and not while you are picking a target. A trap you can see is a
        trap you walk around, which makes it an expensive decoration. You can
        always see your own.
      </p>

      <h3>When nobody is raidable</h3>
      <p>
        Most evenings everyone is shielded or has nothing worth taking, so you
        are offered <strong>practice bases</strong> instead — three of them,
        one Easy, one Medium and one Hard, and a fresh three every day.
      </p>
      <p>
        They pay <strong>a quarter</strong> of what a real base does and stop
        at <strong>{AI_DAILY_CAP.toLocaleString()} coins a day</strong>. That
        is not stinginess: a raid on a person moves coins that already existed
        out of their treasury, while a practice base has nobody on the other
        end, so every coin it pays is new. Raiding people is meant to stay the
        better game.
      </p>

      <h3>Somebody comes for you, twice a day</h3>
      <p>
        Whether or not a person ever picks you, <strong>two raiding parties a
        day</strong> will try your base — a scouting party, a raiding party or
        a war band, and never the worst one first. They take from your
        treasury and nowhere else, exactly like a person would.
      </p>
      <p>
        They are settled when you next open the game rather than while your
        phone is in a drawer, and you can <strong>watch every one of them
        back</strong> from the Log. That is the point of them: your walls and
        your towers fight on their own and this is the only way to find out
        whether they are any good — which one never fired, which side they
        came in on, and what finally got through.
      </p>

      <h3>The order you send them in</h3>
      <p>
        This is the whole game, and it is why a raid is played rather than
        picked. Troops keep the numbers they had when they landed, and they
        cannot be recalled.
      </p>
      <p>
        The opening that works: <strong>Rams first</strong>, to open a lane
        through the wall — they are the only troop that goes through bricks
        quickly. Then <strong>Shellbreakers</strong> into the hole, because they
        soak the fire and go straight for the defences that are doing the
        shooting. <strong>Archers last</strong>, once there is a gap to shoot
        into rather than a wall to stand in front of.
      </p>
      <p>
        Send that same army in all at once and it does markedly worse — the
        Archers are stood in the open in front of a wall the Rams have not
        opened yet. Send one troop type on its own and you lose: the
        Shellbreakers never get in, the Rams never touch a building, and the
        Archers and Footsoldiers die to whatever is behind the bricks.
      </p>
      <p>
        A <strong>fully upgraded army can take a fully upgraded base</strong>,
        all of it, three stars. It cannot do it carelessly.
      </p>
      <h3>Troops and the camp</h3>
      <p>
        Every troop upgrades to <strong>level {TROOP_MAX_LEVEL}</strong> — as
        far as your Headquarters allows — and a level raises its{' '}
        <strong>health and its damage together</strong>, up to{' '}
        {TROOP_MULT[TROOP_MAX_LEVEL - 1]}× what it started with. Damage on its
        own just gives you an army that still evaporates to a Catapult.
      </p>
      <p>
        Your <strong>camp</strong> decides how big an army you can bring — from{' '}
        {ARMY_SPACE[0]} space at level 1 up to {ARMY_SPACE[CAMP_MAX - 1]} at
        level {CAMP_MAX}, capped at your Headquarters level like everything
        else. Both live on the Troops tab.
      </p>
      <p>
        <strong>Neither one can make a raid pay more.</strong> Loot is the
        defender&rsquo;s treasury times how much of their base you flattened, and
        flattening stops at all of it — so the best army in the game takes what a
        lucky cheap one takes. What levels buy is doing it to bases you currently
        cannot dent, and doing it reliably.
      </p>

      <h3>Walls</h3>
      <p>
        Troops go <em>around</em> walls if there is any way round, and{' '}
        <em>through</em> them if there is not. So a ring with a gap in it is not
        a wall, it is a funnel — and a funnel pointing at your Catapults is worth
        more than bricks everywhere.
      </p>
      <p>
        Two exceptions worth knowing. A <strong>Battering Ram</strong> goes
        straight for walls and through them far faster than anything else, and an{' '}
        <strong>Archer</strong> shoots over them, so a compartment that stops a
        Footsoldier does not stop her.
      </p>

      <h3>The one honest warning</h3>
      <p>
        The battle runs on the attacker&rsquo;s phone, and nothing watches it.
        That is why raid loot is small next to everything else in this app, and
        why it can only ever come out of a treasury. It is the same bargain the
        tiger hunt makes: the fight is not policed, the money is.
      </p>
    </div>
  );
}

export default function WarfareHowToPlay() {
  const navigate = useNavigate();
  return (
    <div className="golf-container">
      <div className="golf-header">
        <button aria-label="Back" className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
        <h2>How to Play Turtle Warfare</h2>
      </div>
      <WarfareRules />
    </div>
  );
}
