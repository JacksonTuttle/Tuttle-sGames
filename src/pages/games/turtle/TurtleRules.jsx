/**
 * TurtleRules — the "?" panel, shown through the same RulesButton every other
 * game uses.
 *
 * Every number here is imported rather than typed. A rules page that quietly
 * disagrees with the game is worse than none: it is the one place a player
 * goes when they are already confused.
 */
import {
  BASE_RATE_PER_HOUR, MAX_RANK, QUEST_TIERS, SATCHEL_HOURS, FORTUNE_MULT, TRACKS,
  ESCAPE_MULT, PRESTIGE_MULT, MAX_PRESTIGE,
} from '../../../utils/turtle/turtle';

import { ARTIFACTS } from '../../../utils/turtle/turtleArtifacts';
import { GEAR_STATS } from '../../../utils/economy/gearStats';
import { GEAR_SLOTS_BY_ANIMAL, GEAR_SLOT_LABELS } from '../../../utils/economy/animalGear';
import '../golf/css/Golf.css';

/**
 * WHICH RUNGS THE TABLE SHOWS. Every one of them was fine at five levels and
 * at fifty; at five hundred it is a wall of five hundred near-identical rows
 * on a phone, and a table nobody scrolls says less than one that skips. The
 * early rungs are listed one by one because that is where the multiplier
 * actually moves, then it samples — which the heading above the table says
 * out loud, because a table that silently omits rows is the kind of thing a
 * player notices and stops trusting.
 */
const LADDER_SHOWN = [1, 2, 3, 4, 5, 10, 25, 50, 100, 200, 300, 400, 500];

export default function TurtleRules() {
  const maxRate = BASE_RATE_PER_HOUR * FORTUNE_MULT[MAX_RANK - 1];
  return (
    <div className="golf-howto">
      <h3>The idea</h3>
      <p>
        You have one turtle. He finds coins while you are away, goes on quests that
        pay more and risk more, and gets better at both when you spend coins on him.
      </p>

      <h3>The satchel</h3>
      <p>
        He earns <strong>{BASE_RATE_PER_HOUR} coins an hour</strong> to start, all on
        his own, whether or not the app is open. It goes into his satchel, and the
        satchel holds <strong>{SATCHEL_HOURS[0]} hours</strong> of it at first — once
        it is full <strong>he stops earning</strong> until you empty it. That is what
        the Satchel upgrade is for: at rank {MAX_RANK} it holds a{' '}
        {SATCHEL_HOURS[MAX_RANK - 1]}-hour day.
      </p>

      <h3>Quests</h3>
      <p>
        The board deals a hand of offers rather than the whole list, and a new
        hand every time he comes home. It starts at three and widens by one for
        every road he finds. A quest takes <strong>real hours</strong> — you can
        close the app, and he keeps going.
      </p>
      <table className="golf-card-table">
        <thead><tr><th>Quest</th><th>Away</th><th>Risk</th></tr></thead>
        <tbody>
          {QUEST_TIERS.map(t => (
            <tr key={t.id}>
              <td>{t.icon} {t.name}</td>
              <td>{t.hours}h</td>
              <td>{t.risk < 1 ? 'Low' : t.risk < 1.3 ? 'Fair' : t.risk < 1.6 ? 'High' : 'Severe'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Longer trips pay far more, and go wrong more often. A <strong>mishap</strong>{' '}
        does not lose the quest — he still comes home, just lighter. And while he is
        away the satchel stops, so sending him out is a real choice rather than a
        free extra.
      </p>

      <h3>Upgrades</h3>
      <ul>
        {TRACKS.map(t => (
          <li key={t.id}><strong>{t.icon} {t.name}</strong> — {t.desc}</li>
        ))}
      </ul>
      <p>
        Every track runs to rank {MAX_RANK}, each rank dearer than the last. A new
        turtle is worth roughly two thousand coins a day; a fully upgraded one earns{' '}
        {maxRate.toLocaleString()} an hour just sitting at home, and far more on the
        road.
      </p>

      <h3>Captured</h3>
      <p>
        A quest that goes wrong means <strong>trappers have him</strong>. Nothing is
        paid — everything he was carrying is at stake — and you play for his freedom:
        three locks, three lives, a needle sweeping a bar. Tap while it is in the green.
      </p>
      <p>
        <strong>You get one attempt, and leaving counts as failing.</strong> Free him
        and his whole haul pays a multiple:
      </p>
      <table className="golf-card-table">
        <thead><tr><th>Quest</th><th>Freed</th></tr></thead>
        <tbody>
          {QUEST_TIERS.map(t => (
            <tr key={t.id}><td>{t.icon} {t.name}</td><td>{ESCAPE_MULT[t.id]}× the haul</td></tr>
          ))}
        </tbody>
      </table>
      <p>
        Fumble a lock and you keep less of that multiple — but even a scraped rescue
        beats an ordinary trip. Fail all three and the haul is gone, though he comes
        home safe and nothing else is touched. <strong>Shell</strong> both makes capture
        rarer and widens the gap you are aiming at.
      </p>

      <h3>Turtle vs turtle</h3>
      <p>
        Turtles <strong>meet each other out on the road</strong>. When yours does, they
        fight over what they are carrying — and the winner walks off with it.
      </p>
      <p>
        <strong>Only the satchel is ever at stake, never your balance.</strong> What a
        turtle is carrying is that quest's haul, counted up as he travels: he sets off
        with nothing on him and arrives with the lot. So a turtle twenty hours into a
        Great Voyage is worth robbing, and one you brought home an hour ago is not —
        which is a real reason to come back early.
      </p>
      <p>
        <strong>Shell</strong> decides a fight, with <strong>Speed</strong> helping;
        Fortune counts for nothing, so a rich turtle is a target rather than a warrior.
        Nobody is ever hopeless and nobody is ever certain — a beginner still wins about
        one fight in ten against a fully-upgraded turtle.
      </p>
      <p>
        Fights that happened to <em>you</em> are settled the next time you open the game,
        and you will be shown exactly who and how much. A robbery can never take more
        than you had.
      </p>

      <h3>The hunt</h3>
      <p>
        Your turtle earns by being <strong>patient</strong>. The tiger earns by you being
        <strong> here</strong>. He fights on his own whether the app is open or not, and
        tapping the creature makes him hit far faster — so the best time to hunt is while
        a long quest is running and there is nothing else to do.
      </p>
      <p>
        He wakes once your <strong>first quest comes home</strong>. One thing at a time.
      </p>
      <p>
        The hunt has its own daily limit, and it is deliberately smaller than the
        turtle's earnings — it is the <em>gap</em> a turtle leaves rather than a second
        income. Somebody who chains quests perfectly gains little from it; somebody who
        checks in twice a day closes most of the difference by playing.
      </p>

      <h3>Ranks are earned, not just bought</h3>
      <p>
        Every rank costs coins <em>and</em> asks that your turtle has actually brought
        home enough. That second half cannot be bought — the only way to raise it is to
        send him out and bring him back.
      </p>
      <p>
        It is there because coins are coins: golf pays, Word Hunt pays, and the casino
        pays a great deal. Without it, anyone arriving with a big balance would own a
        maxed turtle in an afternoon while everybody else spent a week. Now the week is
        the week, whatever is in your pocket.
      </p>
      <p>
        Keeping him working, a first <strong>prestige takes about seven days</strong>.
        Each lap after that asks for more brought home than the last.
      </p>

      <h3>Milestones</h3>
      <p>
        Everything your turtle brings home — the trickle, hauls, rescues and anything
        he takes off another turtle — counts towards five <strong>landmarks</strong>.
        Each one pays a <strong>free rank</strong> on any track you like.
      </p>
      <p>
        There are five, ever, and they are spread right across the game: 100,000 is a
        first week, 10,000,000 is a maxed turtle running for months. They are deliberately
        rare — upgrades are what coins are <em>for</em>, and a game that gives them away
        stops being one.
      </p>

      <h3>Chests</h3>
      <p>
        Now and then he finds a <strong>chest</strong> on the road, and inside is a rare
        shell colour or pattern. There are nine, and <strong>coins cannot buy any of
        them</strong> — the shop sells looks already, and these are not those.
      </p>
      <p>
        Rougher roads turn them up more often, and he can find one even on a trip that
        went badly. A chest never holds something he has already got.
      </p>
      <p>
        Everything a chest has ever given him is listed in the <strong>Finds</strong> tab —
        both the artifacts and the rare looks. Wearing a look is the <strong>Look</strong>{' '}
        tab&rsquo;s job; knowing you have it is the Finds tab&rsquo;s.
      </p>

      <h3>🧭 The grand roads</h3>
      <p>
        Three roads are measured in <strong>days</strong> rather than hours, and
        he has to find them — and only once he already knows every other road
        there is.
      </p>
      <table className="golf-card-table">
        <thead><tr><th>Road</th><th>Out for</th><th>Risk at Shell 10</th></tr></thead>
        <tbody>
          {QUEST_TIERS.filter(q => q.grand).map(q => (
            <tr key={q.id}>
              <td>{q.icon} {q.name}</td>
              <td>{q.hours} hours</td>
              <td>{Math.round(q.mishapFloor * 100)}%+</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        They pay the <strong>biggest hauls in the game</strong> — a fully
        upgraded turtle brings home over a million from the longest one. And
        they are the only roads where <strong>nothing you buy makes them
        safe</strong>: that risk column is a floor, not a starting point. No
        amount of Shell and no piece of armour goes under it.
      </p>
      <p>
        If he is taken, the locks are <strong>tighter than on any other road</strong>,
        and freeing him pays the <em>smallest</em> multiple in the game rather
        than the largest. That is on purpose. Everywhere else, being captured is
        a chance at a big multiple; out here it is the thing to be afraid of —
        the haul itself is the prize, and failing the escape means three days
        for nothing.
      </p>
      <p>
        Two other things are different out there: the <strong>daily wheel will
        not shorten them</strong>, and <strong>nobody will rob him</strong> — no
        other turtle travels that far.
      </p>

      <h3>Kit</h3>
      <p>
        Both animals have <strong>four slots</strong> — hat, face, held and back —
        and everything you can put in them <em>does</em> something. What it does
        comes from the slot; how much comes from how rare the piece is.
      </p>
      <table className="golf-card-table">
        <thead><tr><th>Slot</th><th>Turtle</th><th>Tiger</th></tr></thead>
        <tbody>
          {GEAR_SLOTS_BY_ANIMAL.turtle.map((slot, i) => (
            <tr key={slot}>
              <td>{GEAR_SLOT_LABELS[slot]}</td>
              <td>{GEAR_STATS[slot].label}</td>
              <td>{GEAR_STATS[GEAR_SLOTS_BY_ANIMAL.tiger[i]].label}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        A full set of legendaries is worth <strong>about a third</strong> — real,
        and deliberately not enough to stand in for the ranks you bought with
        coins. A rank-1 animal in the rarest kit in the game still loses to a
        maxed one wearing nothing.
      </p>
      <p>
        <strong>Kit never raises what you can be paid.</strong> It changes how
        fast the tiger kills, how often the turtle wins and how much he keeps —
        the daily limits and the most any single haul can pay are exactly the
        same whether you are wearing everything or nothing.
      </p>
      <p>
        One thing worth knowing about weapons: your turtle&rsquo;s counts on the
        roads <em>he</em> walks. It cannot defend him while somebody else is out
        on theirs — but the same is true of theirs, so it comes out even.
      </p>

      <h3>The daily spin</h3>
      <p>
        Once a day, while he is <strong>out on a trip</strong>, spin the wheel for hours off
        that trip — anywhere from 1 to 12. The wheel's slices are sized by their real odds,
        so the big ones look exactly as rare as they are.
      </p>
      <p>
        It changes <strong>when</strong> a quest pays, never how much. The haul is whatever
        it was always going to be; you just get it sooner. And it only works on a trip
        already underway, so send him out first.
      </p>
      <p>
        The wheel is <strong>only on the screen when you can actually turn it</strong>. If
        it is not there, it is one of: he is home, you have already spun today, he is in
        a net, his trip is already up, or he is on a grand road. It is a big thing to
        leave sitting on a phone screen doing nothing.
      </p>

      <h3>Prestige</h3>
      <p>
        Once <strong>all four of his tracks are at rank 10</strong> and he is
        <strong> home</strong>, you can send him round again. All four go back to rank 1 —
        and from then on he earns a permanent multiplier on the trickle and on every haul.
      </p>
      <p>
        That is the whole requirement. <strong>The tiger has nothing to do with it</strong> —
        the hunt has its own ladder, and neither one is waiting on the other.
      </p>
      <p>
        The first rungs, and then a few more — enough to see the shape of it:
      </p>
      <table className="golf-card-table">
        <thead><tr><th>Prestige</th><th>He earns</th></tr></thead>
        <tbody>
          {LADDER_SHOWN.filter(lvl => lvl <= MAX_PRESTIGE).map(lvl => (
            <tr key={lvl}><td>{lvl}</td><td>{PRESTIGE_MULT[lvl]}× on everything</td></tr>
          ))}
        </tbody>
      </table>
      <p>
        He keeps <strong>everything he has ever brought home</strong>, every milestone, and
        every look he has found. Only the ranks reset.
      </p>
      <p>
        The ladder <strong>keeps going past this table</strong>, and how far is not
        written down anywhere — you find out by climbing. The early rungs are the best
        value: the first is worth a quarter again on its own, and every rung after the
        fiftieth is worth the same as the one before it, so the climb never stops
        paying.
      </p>
      <p>
        It does <em>end</em>, and that is not us being stingy — every limit the game
        enforces on the server is worked out from the most a real turtle could possibly
        earn, so a bonus that grew forever would mean no limits at all. And somewhere up
        there are <strong>milestones</strong>: levels that pay a lump sum big enough to
        change what you can afford. He will tell you when the next one is close.
      </p>

      <h3>Finds</h3>
      <p>
        Chests hold rare looks, and sometimes something better: five
        <strong>artifacts</strong> that actually do things. They are never used up — each
        just needs a rest afterwards.
      </p>
      <table className="golf-card-table">
        <thead><tr><th>Find</th><th>What it does</th></tr></thead>
        <tbody>
          {ARTIFACTS.map(a => (
            <tr key={a.id}><td>{a.icon} {a.name}</td><td>{a.blurb}</td></tr>
          ))}
        </tbody>
      </table>
      <p>
        They buy <strong>luck and safety, never speed or coins</strong> — which is why
        they can be generous without the rest of the game having to pay for it. The one
        exception is the Golden Staff, and it gets a week between uses.
      </p>
      <p>
        <strong>A haul is never lost.</strong> If you have just banked one, he holds the
        next for a few minutes before handing it over rather than dropping it — so a
        Staff used straight after a claim ends the trip a moment from now instead of
        this second.
      </p>

      <h3>Lost?</h3>
      <p>
        A new turtle gets a <strong>walkthrough</strong> — one step at a time, through
        the first collect, the first quest and the first upgrade. It disappears for good
        once you have been round the loop once, and you can skip it whenever you like.
        This page is always here.
      </p>

      <h3>Coming soon</h3>
      <p>
        Cosmetics worth showing off, and a leaderboard for the turtles winning the most
        out on the road.
      </p>
    </div>
  );
}
