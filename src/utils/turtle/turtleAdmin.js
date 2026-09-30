/**
 * turtleAdmin.js — jump the turtle to any state, for admins only.
 *
 * WHY THIS HAD TO EXIST.
 *
 * Turtle Traveler Tycoon is built out of real hours, and that is the whole
 * appeal — a quest genuinely takes between two and twenty-four of them, and
 * the security rules enforce it against a server clock precisely so it cannot
 * be hurried. Which means every interesting state in the game is hours or days
 * away from a fresh turtle:
 *
 *   a capture         needs a finished quest, then an unlucky roll
 *   an escape         needs a capture first
 *   a battle          needs two turtles out on the road at the same time
 *   a milestone       needs a million coins brought home
 *   a chest           needs a one-in-ten roll on a quest that already took
 *                     twelve hours
 *   prestige          needs ten million coins of upgrades
 *
 * So the parts of this game most likely to be broken are exactly the parts
 * nobody can reach to look at. That is not a testing inconvenience, it is how
 * a bug ships: the capture screen was drawn once, checked once, and could sit
 * broken for a fortnight before a real player hit it.
 *
 * WHAT IT COSTS, plainly. Every function here writes a turtle document shape
 * that ordinary players are refused, and it works because firestore.rules
 * grants admins an unrestricted write on `turtles/{ownerUid}`. That is a real
 * hole and it is deliberate: an admin can already grant themselves coins
 * outright, so this hands a trusted account nothing it did not have, by a
 * shorter route. It grants nothing at all to anybody else.
 *
 * NOTHING HERE TOUCHES COINS. Every one of these writes lands on the turtle
 * document only. Setting up a state is not the same as being paid for it — the
 * payout still goes through the ordinary path, still hits the ordinary
 * ceilings, and still writes an ordinary line to the coin tracker. So an admin
 * testing a capture is testing the real capture, not a simulation of one.
 */
import { doc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../../firebase';
import {
  MAX_RANK, MAX_PRESTIGE, QUEST_TIERS, FINDABLE_TIERS, tierById, questDuration,
} from './turtle';

/** The longest road there is. Derived, so adding a longer one moves it here
 *  rather than leaving a button pointed at the old record holder. */
const LONGEST_GRAND = QUEST_TIERS
  .filter(t => t.grand)
  .reduce((a, b) => (b.hours > a.hours ? b : a)).id;
import { MAX_HUNT_PRESTIGE } from './tiger';
import { RARE_IDS, MILESTONES } from './turtleRewards';
import { ARTIFACT_IDS, ARTIFACTS } from './turtleArtifacts';

const ref = (uid) => doc(db, 'turtles', uid);

/**
 * A quest that finished a moment ago.
 *
 * `startedAt` is backdated with a plain Date rather than a server stamp, which
 * is exactly the write the rules refuse for a player — that refusal is the
 * single most important line in the feature, and this is the one account
 * allowed around it.
 */
export async function seedFinishedQuest(uid, turtle, tierId = 'short') {
  const tier = tierById(tierId) || QUEST_TIERS[0];
  const ms = questDuration(tier, turtle);
  await updateDoc(ref(uid), {
    quest: { tier: tier.id, startedAt: new Date(Date.now() - ms - 60000), ms },
  });
}

/** A quest with time left on it, for looking at the waiting screen. */
export async function seedRunningQuest(uid, turtle, tierId = 'epic', minutesIn = 30) {
  const tier = tierById(tierId) || QUEST_TIERS[0];
  const ms = questDuration(tier, turtle);
  await updateDoc(ref(uid), {
    quest: { tier: tier.id, startedAt: new Date(Date.now() - minutesIn * 60000), ms },
  });
}

/** Him, in a net. The capture screen, without the wait or the roll. */
export async function seedCaptured(uid, turtle, tierId = 'epic') {
  const tier = tierById(tierId) || QUEST_TIERS[0];
  const ms = questDuration(tier, turtle);
  await updateDoc(ref(uid), {
    quest: {
      tier: tier.id, startedAt: new Date(Date.now() - ms - 60000), ms, captured: true,
    },
  });
}

/** Captured and the one attempt already spent — the state a player reaches by
 *  closing the app mid-rescue, which is the hardest of the three to reach on
 *  purpose and the easiest to get wrong. */
export async function seedEscapeSpent(uid, turtle, tierId = 'epic') {
  const tier = tierById(tierId) || QUEST_TIERS[0];
  const ms = questDuration(tier, turtle);
  await updateDoc(ref(uid), {
    quest: {
      tier: tier.id, startedAt: new Date(Date.now() - ms - 60000), ms,
      captured: true, tried: true,
    },
  });
}

/** Bring him home with nothing in flight. */
export async function clearQuest(uid) {
  await updateDoc(ref(uid), { quest: null, collectedAt: serverTimestamp() });
}

/** A satchel that has been filling for a while. Capped at a week back, which
 *  is well past any satchel's ceiling — the point is "full", not "ancient". */
export async function fillSatchel(uid, hours = 24) {
  await updateDoc(ref(uid), {
    collectedAt: new Date(Date.now() - Math.min(hours, 168) * 3600000),
  });
}

/** Every track at a rank. Rank 10 makes prestige reachable; rank 1 puts him
 *  back to a beginner without deleting anything he has found. */
export async function setRanks(uid, rank) {
  const r = Math.min(MAX_RANK, Math.max(1, Math.floor(rank)));
  await updateDoc(ref(uid), { fortune: r, speed: r, shell: r, satchel: r });
}

/**
 * The tiger's three claws, set together.
 *
 * They live on the turtle document (one game, one doc) under `hunt`-prefixed
 * names, because `speed` already means something else here. Written straight
 * rather than through the game's own upgradeTrack: this panel exists to reach
 * states that take days, and paying a million coins one rank at a time is
 * exactly the waiting it is here to skip.
 */
export async function setClaws(uid, rank) {
  const r = Math.min(MAX_RANK, Math.max(1, Math.floor(rank)));
  await updateDoc(ref(uid), { huntPower: r, huntSpeed: r, huntFury: r });
}

/** Wake a tiger who was never tamed, so the hunt can be tested at all. */
export async function wakeTiger(uid, name = 'Rajah') {
  await updateDoc(ref(uid), {
    huntName: name, huntPower: 1, huntSpeed: 1, huntFury: 1, huntKills: 0,
    huntAt: serverTimestamp(),
  });
}

/** Send him back into the trees — the pre-tiger screen, which is otherwise
 *  unreachable once you have one. */
export async function sleepTiger(uid) {
  await updateDoc(ref(uid), {
    huntName: null, huntPower: null, huntSpeed: null, huntFury: null,
    huntKills: null, huntAt: null, huntPrestige: null,
  });
}

/**
 * Jump the tiger up his own ladder.
 *
 * Separate from setPrestige, which is the turtle's: they are two ladders of
 * different lengths on one document, and a single button for both would make
 * it impossible to test either against the other — the interesting states are
 * precisely the mismatched ones, like a tiger prestiged past a turtle that has
 * never been.
 */
export async function setHuntPrestige(uid, level) {
  await updateDoc(ref(uid), {
    huntPrestige: Math.min(MAX_HUNT_PRESTIGE, Math.max(0, Math.floor(level))),
  });
}

/** Bank a pile of kills, for the creature ladder and the milestone art. */
export async function setKills(uid, kills) {
  await updateDoc(ref(uid), { huntKills: Math.max(0, Math.floor(kills)) });
}

/**
 * Everything at ten — both halves — which is what prestige now asks for.
 *
 * Its own action rather than folding the claws into setRanks: "Max every
 * track" means the four the turtle has, and quietly maxing a tiger as a side
 * effect would make the ranks buttons untestable against the hunt. This one
 * says what it does.
 */
export async function maxEverything(uid) {
  await updateDoc(ref(uid), {
    fortune: MAX_RANK, speed: MAX_RANK, shell: MAX_RANK, satchel: MAX_RANK,
    huntName: 'Rajah', huntPower: MAX_RANK, huntSpeed: MAX_RANK, huntFury: MAX_RANK,
  });
}

/**
 * Every road at once — the whole quest board, without travelling for it.
 *
 * Most of the board is not on the board until a trip turns it up, and the odds
 * are deliberately long enough that seeing all of it by playing is days of
 * quests. The grand roads are longer odds still: they cannot be found at all
 * until every ordinary one already has been. That is right for a player and
 * useless for testing a board, a tier's haul, or an escape multiple on a road
 * nobody has found yet.
 *
 * Written as the full list rather than appended to, so it is idempotent: press
 * it twice and the turtle knows the same roads, not twice as many.
 *
 * DELIBERATELY NOT COUNTED IN PROSE. This comment used to say "three of the
 * seven" and "seven roads, not ten"; three roads were added and both numbers
 * became wrong on the spot, in a file whose entire job is to be trusted about
 * what it writes.
 */
export async function findAllRoads(uid) {
  await updateDoc(ref(uid), { roads: [...FINDABLE_TIERS] });
}

/** Back to the roads he starts with — the only way to see a new player's
 *  board again once anything has been found. */
export async function forgetRoads(uid) {
  await updateDoc(ref(uid), { roads: [] });
}

export async function setPrestige(uid, level) {
  await updateDoc(ref(uid), {
    prestige: Math.min(MAX_PRESTIGE, Math.max(0, Math.floor(level))),
  });
}

/**
 * Jump to a milestone.
 *
 * Sets `lifetime` and clears `tokensUsed` together, which is the pairing the
 * rules refuse for a player and for a good reason — apart, it is a coin
 * printer. Here it is the only way to see the free-rank flow without earning
 * a million coins first.
 */
export async function setMilestone(uid, index) {
  const i = Math.min(MILESTONES.length - 1, Math.max(0, Math.floor(index)));
  await updateDoc(ref(uid), { lifetime: MILESTONES[i].at, tokensUsed: 0 });
}

/** Every rare look at once, so the wardrobe can be looked at properly. */
export async function unlockAllCosmetics(uid) {
  await updateDoc(ref(uid), { cosmetics: [...RARE_IDS] });
}

/** No rare looks, so a chest has somewhere to land. */
export async function clearCosmetics(uid) {
  await updateDoc(ref(uid), { cosmetics: [] });
}

/** Make the daily wheel available again without waiting a day. */
export async function resetSpin(uid) {
  await updateDoc(ref(uid), { rushedAt: new Date(0) });
}

/**
 * A DUMMY OPPONENT, out on the road and carrying something.
 *
 * The hardest state in the game to reach honestly: a battle needs somebody
 * else's turtle mid-quest at the same moment as yours comes home, which on a
 * game this size means it may never happen at all during testing.
 *
 * Written to a real uid the admin passes in — usually a second account of
 * their own. It is a genuine turtle document, so the encounter that follows is
 * the real encounter and not a mock of one.
 */
export async function seedOpponent(uid, { name = 'Testudo', rank = 5, hoursIn = 12 } = {}) {
  const tier = tierById('epic');
  const ms = tier.hours * 3600000;
  const r = Math.min(MAX_RANK, Math.max(1, Math.floor(rank)));
  await updateDoc(ref(uid), {
    name, fortune: r, speed: r, shell: r, satchel: r,
    quest: { tier: 'epic', startedAt: new Date(Date.now() - hoursIn * 3600000), ms },
  });
}

/** Every artifact at once, so the Finds tab can be looked at properly. */
export async function unlockAllArtifacts(uid) {
  await updateDoc(ref(uid), { artifacts: [...ARTIFACT_IDS] });
}

export async function clearArtifacts(uid) {
  await updateDoc(ref(uid), { artifacts: [], charms: null });
}

/** Clear every cooldown, so all five can be used one after another. */
export async function readyArtifacts(uid) {
  const stamps = {};
  for (const a of ARTIFACTS) stamps[`${a.id}At`] = new Date(0);
  await updateDoc(ref(uid), stamps);
}

/**
 * The whole menu, as data.
 *
 * Exported as a list rather than wired into the screen one button at a time so
 * that a test can walk every one of them. A panel where half the buttons were
 * never pressed is the same problem this file exists to solve, one level up.
 */
export const ADMIN_ACTIONS = [
  { id: 'questRunning', group: 'Quests', label: 'Quest, still running',
    run: (uid, t) => seedRunningQuest(uid, t, 'epic', 30) },
  { id: 'roadsAll', group: 'Quests', label: 'Unlock every road',
    run: (uid) => findAllRoads(uid) },
  { id: 'roadsNone', group: 'Quests', label: 'Forget the found roads',
    run: (uid) => forgetRoads(uid) },
  { id: 'clearQuest', group: 'Quests', label: 'Bring him home',
    run: (uid) => clearQuest(uid) },

  { id: 'captured', group: 'Capture', label: 'Captured',
    run: (uid, t) => seedCaptured(uid, t, 'epic') },
  // The grand roads have their own, narrower locks, and they are the whole
  // reason a capture out there is frightening rather than a bonus. Reaching
  // one by playing is a 72-hour wait followed by a coin flip.
  { id: 'capturedGrand', group: 'Capture', label: 'Captured on the longest road',
    run: (uid, t) => seedCaptured(uid, t, LONGEST_GRAND) },
  { id: 'escapeSpent', group: 'Capture', label: 'Captured, attempt spent',
    run: (uid, t) => seedEscapeSpent(uid, t, 'epic') },

  { id: 'fillSatchel', group: 'Satchel', label: 'Fill the satchel',
    run: (uid) => fillSatchel(uid, 48) },

  { id: 'rank1', group: 'Ranks', label: 'Back to rank 1', run: (uid) => setRanks(uid, 1) },
  { id: 'rank5', group: 'Ranks', label: 'All tracks rank 5', run: (uid) => setRanks(uid, 5) },
  { id: 'rank10', group: 'Ranks', label: 'Max every track', run: (uid) => setRanks(uid, 10) },
  { id: 'maxAll', group: 'Ranks', label: 'Max EVERYTHING (ready to prestige)',
    run: (uid) => maxEverything(uid) },
  { id: 'prestige0', group: 'Ranks', label: 'Prestige 0', run: (uid) => setPrestige(uid, 0) },
  { id: 'prestigeReady', group: 'Ranks', label: 'One short of prestige',
    run: (uid) => setPrestige(uid, MAX_PRESTIGE - 1) },
  { id: 'prestigeMax', group: 'Ranks', label: `Prestige ${MAX_PRESTIGE} (the top)`,
    run: (uid) => setPrestige(uid, MAX_PRESTIGE) },

  // THE CLAWS. The hunt is half the tycoon and had nothing here at all, so the
  // only way to see a ranked-up tiger was to earn one — and prestige now wants
  // all three at ten, which is days of tapping to reach by hand.
  { id: 'tigerWake', group: 'Tiger', label: 'Wake a tiger', run: (uid) => wakeTiger(uid) },
  { id: 'tigerSleep', group: 'Tiger', label: 'Back into the trees', run: (uid) => sleepTiger(uid) },
  { id: 'claws1', group: 'Tiger', label: 'Claws back to rank 1', run: (uid) => setClaws(uid, 1) },
  { id: 'claws5', group: 'Tiger', label: 'All claws rank 5', run: (uid) => setClaws(uid, 5) },
  { id: 'claws10', group: 'Tiger', label: 'Max every claw', run: (uid) => setClaws(uid, MAX_RANK) },
  { id: 'killsNone', group: 'Tiger', label: 'No kills yet', run: (uid) => setKills(uid, 0) },
  { id: 'killsMany', group: 'Tiger', label: '2,000 felled (late creatures)',
    run: (uid) => setKills(uid, 2000) },
  { id: 'huntPrestige0', group: 'Tiger', label: 'Tiger prestige 0',
    run: (uid) => setHuntPrestige(uid, 0) },
  { id: 'huntPrestigeReady', group: 'Tiger', label: 'One tiger prestige short of the top',
    run: (uid) => setHuntPrestige(uid, MAX_HUNT_PRESTIGE - 1) },
  { id: 'huntPrestigeMax', group: 'Tiger', label: `Tiger prestige ${MAX_HUNT_PRESTIGE} (the top)`,
    run: (uid) => setHuntPrestige(uid, MAX_HUNT_PRESTIGE) },

  { id: 'milestone0', group: 'Rewards', label: 'First milestone reached',
    run: (uid) => setMilestone(uid, 0) },
  { id: 'milestoneAll', group: 'Rewards', label: 'Every milestone reached',
    run: (uid) => setMilestone(uid, MILESTONES.length - 1) },
  { id: 'cosmeticsAll', group: 'Rewards', label: 'Unlock every rare look',
    run: (uid) => unlockAllCosmetics(uid) },
  { id: 'cosmeticsNone', group: 'Rewards', label: 'Lock the rare looks',
    run: (uid) => clearCosmetics(uid) },
  { id: 'resetSpin', group: 'Rewards', label: 'Reset the daily spin',
    run: (uid) => resetSpin(uid) },

  { id: 'artifactsAll', group: 'Finds', label: 'Find every artifact',
    run: (uid) => unlockAllArtifacts(uid) },
  { id: 'artifactsNone', group: 'Finds', label: 'Lose every artifact',
    run: (uid) => clearArtifacts(uid) },
  { id: 'artifactsReady', group: 'Finds', label: 'Clear every cooldown',
    run: (uid) => readyArtifacts(uid) },
];

/**
 * ONE FINISHED QUEST PER ROAD — the whole board, claimable on the spot.
 *
 * Generated from QUEST_TIERS rather than listed, which is the point: this used
 * to be two hand-written buttons, a Short Trip and a Great Voyage, and every
 * road added since was untestable without waiting out its real duration. The
 * grand roads made that untenable — nobody is sitting through 72 hours to see
 * whether Leviathan's Wake pays what it says.
 *
 * Because it is generated, a road added tomorrow arrives here with it.
 *
 * ONE THING TO EXPECT WHEN USING THESE, and it is not a bug: the grand roads
 * are claimed through their own clause in the rules, on a cooldown measured in
 * days. Claiming a second grand haul the same day is REFUSED by the server, and
 * refused is what it should be — that cooldown is the only thing bounding the
 * biggest ceiling in the game. Test one grand road a day, or expect the second
 * claim to bounce.
 */
export const QUEST_SEED_ACTIONS = QUEST_TIERS.map(tier => ({
  id: `finish_${tier.id}`,
  group: 'Finish a road',
  label: `${tier.icon} ${tier.name}`,
  run: (uid, t) => seedFinishedQuest(uid, t, tier.id),
}));

export const ADMIN_GROUPS = [...new Set(
  [...ADMIN_ACTIONS, ...QUEST_SEED_ACTIONS].map(a => a.group),
)];
