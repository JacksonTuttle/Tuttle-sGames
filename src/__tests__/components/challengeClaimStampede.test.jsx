/**
 * challengeClaimStampede.test.jsx — tapping all three Claim buttons at once
 * still gets you all three boxes.
 *
 * THE REPORT: `ch-claim`, `Missing or insufficient permissions.`, filed by the
 * app about itself on build after build — including 2.69.0.0 and 2.69.2.0, the
 * two builds whose whole point was fixing exactly that. The first added the
 * free-box cap check; the second split one label into `ch-claim` and
 * `ch-openbox`, which is what finally proved the refused write was the CLAIM
 * and not the box-open it chains into.
 *
 * What was left is arithmetic. The rules allow one claim every five seconds
 * (isValidChallengeClaim), and the card's retry is four attempts spanning 7.7s
 * — enough patience for ONE cooldown. All three challenges finish claimable at
 * the same moment and the buttons sit in a row, so all three get tapped inside
 * a second, and run CONCURRENTLY they do not each wait out one cooldown: they
 * queue behind each other's successes. The second tap wins at ~7.8s and pushes
 * chLastClaimAt forward with it, so the third tap needs to survive to ~12.8s
 * and gives up at 7.9s. Two boxes, one permanent refusal, one PERMISSION_DENIED
 * in the error log — and a card telling somebody who finished all three
 * challenges to try again in a moment.
 *
 * WHY THIS IS NOT challengeClaimRetry.test.jsx AGAIN. That file proves the
 * retry outlasts ONE cooldown, and it does. The number of cooldowns a tap has
 * to outlast is the number of taps ahead of it, which nothing was counting.
 * The fix is serialising the writes rather than lengthening the wait, so what
 * has to be tested is the third tap specifically — the first two passed
 * throughout.
 *
 * The cooldown is read out of firestore.rules rather than written down here,
 * because a test that hard-codes five seconds goes quiet the day the rule says
 * six.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act } from '@testing-library/react';
import { render } from '@testing-library/react';
import fs from 'fs';

/** The cooldown the SERVER actually enforces, out of the rules themselves. */
const cooldownOf = (fn) => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  const body = new RegExp(`function ${fn}\\([\\s\\S]*?\\n {4}\\}`).exec(rules)[0];
  return Number(/duration\.value\((\d+), 's'\)/.exec(body)[1]) * 1000;
};
const CLAIM_COOLDOWN_MS = cooldownOf('isValidChallengeClaim');

const h = vi.hoisted(() => ({
  state: null,
  /** A stand-in for the user document as the RULES see it. */
  server: { lastClaimAt: null, claimed: [], opened: [] },
  /** How long a write takes to come back. 0 unless a test needs the overlap. */
  latencyMs: 0,
  inFlight: 0,
  maxInFlight: 0,
  faults: [],
}));

/** A refusal shaped like Firestore's — it carries a `code`, which is what the
 *  card uses to tell a rules denial from one of our own thrown messages. */
const denied = () => Object.assign(new Error('Missing or insufficient permissions.'),
  { code: 'permission-denied' });
const BOX_FOR = { uncommon: 'loot_uncommon', rare: 'loot_rare', legendary: 'loot_legendary' };

vi.mock('../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me', email: 'me@example.com' } },
}));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('../../utils/social/admin', async (io) => ({ ...(await io()), isAdmin: () => false }));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}),
  onSnapshot: (_r, next) => { next({ exists: () => true, data: () => ({}) }); return () => {}; },
}));
vi.mock('../../components/ItemPreview', () => ({ default: () => <div /> }));
vi.mock('../../components/LootBoxOpener', () => ({
  default: ({ tier }) => <div data-testid="opener">{tier.id}</div>,
}));

// The error log is the thing that filed the issue, so it is the thing to
// assert on. A `ch-claim` line here IS the fault, whatever the card says.
vi.mock('../../utils/errorLog', async (io) => ({
  ...(await io()),
  logClientError: ({ where }) => { h.faults.push(where); },
}));

/** One write, timed and counted, so a test can see both what the server
 *  decided and whether two of them were ever in the air together. */
const write = async (run) => {
  h.inFlight += 1;
  h.maxInFlight = Math.max(h.maxInFlight, h.inFlight);
  try {
    if (h.latencyMs) await new Promise(r => setTimeout(r, h.latencyMs));
    return run(Date.now());
  } finally {
    h.inFlight -= 1;
  }
};

vi.mock('../../utils/daily/challengeProgress', async (io) => {
  const real = await io();
  return {
    ...real,
    challengeStateFrom: () => h.state,
    // The cooldown, judged the way the rule judges it: strictly more than
    // CLAIM_COOLDOWN_MS since the last claim that LANDED. Waiting does not
    // help if somebody else's tap keeps moving the mark.
    claimChallengeReward: (_uid, tier) => write((now) => {
      const prev = h.server.lastClaimAt;
      if (prev !== null && now <= prev + CLAIM_COOLDOWN_MS) throw denied();
      h.server.lastClaimAt = now;
      h.server.claimed.push(tier);
      return { claimed: true, boxId: BOX_FOR[tier] };
    }),
  };
});
vi.mock('../../utils/economy/lootBox', async (io) => {
  const real = await io();
  return {
    ...real,
    openLootBox: (_uid, box) => write(() => {
      h.server.opened.push(box.id);
      return { kind: 'coins', coins: 100, item: null };
    }),
  };
});
vi.mock('../../utils/daily/challengeAdmin', async (io) => {
  const real = await io();
  return {
    ...real,
    fetchChallengeEdits: async () => ({}),
    resolveDayChallenges: async () => ({
      uncommon: { id: 'u1', text: 'Easy one', target: 1, metric: 'anyGame' },
      rare: { id: 'r1', text: 'Medium one', target: 1, metric: 'anyGame' },
      legendary: { id: 'l1', text: 'Hard one', target: 1, metric: 'anyGame' },
    }),
  };
});

/**
 * The loot table is fetched by a dynamic import — it is 16kB of shop catalogue
 * that nothing needs to draw a challenge row, so it is off the critical path
 * (see DailyChallenges.jsx). Vitest cannot resolve a dynamic import once fake
 * timers are installed: not on advanceTimersByTimeAsync, and not even after
 * switching back to real timers. So it is loaded HERE, before any fake clock
 * exists, which puts it in the module cache and lets the component's `await`
 * settle the way it does in a browser.
 *
 * This is not a workaround for the code under test. Nothing about the retry
 * behaviour these tests cover is changed by it — remove the retry and they
 * still fail.
 */
await import('../../utils/economy/lootBox');
const { default: DailyChallenges } = await import('../../components/DailyChallenges');

const buttonsSaying = (re) =>
  [...document.querySelectorAll('.dc-claim')].filter(b => re.test(b.textContent));

beforeEach(() => {
  vi.useFakeTimers();
  h.server = { lastClaimAt: null, claimed: [], opened: [] };
  h.latencyMs = 0;
  h.inFlight = 0;
  h.maxInFlight = 0;
  h.faults = [];
  h.state = { prog: { anyGame: 99 }, claimed: [], claimedIds: [], freeBoxes: {} };
});

const settle = async (ms) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

/**
 * Three taps a tenth of a second apart — one hand, three buttons in a row.
 *
 * BY POSITION, and that is not fussiness. challengeStateFrom is mocked to a
 * constant, so a row that has been claimed never turns into its ✓ the way it
 * would against a live snapshot; picking "the first button that still says
 * Claim" tapped row one three times and the test read as though the third
 * challenge had simply never been claimed.
 */
const rows = () => [...document.querySelectorAll('.dc-row')];
const tapAll = async (re) => {
  const buttons = rows().map(r => r.querySelector('.dc-claim'));
  expect(buttons.filter(b => b && re.test(b.textContent)).length,
    'the three buttons under test were not all on screen').toBe(3);
  for (const b of buttons) {
    await act(async () => { b.click(); });
    await settle(100);
  }
};

describe('all three challenges finished, all three Claim buttons tapped', () => {
  it('GETS ALL THREE BOXES, not two and a permissions error', async () => {
    render(<DailyChallenges />);
    await settle(0);
    expect(buttonsSaying(/Claim/).length, 'the card never finished loading').toBe(3);

    await tapAll(/Claim/);
    // Long enough for three claims to take their turn at one every five
    // seconds, with the retry budget on top of each.
    await settle(120000);

    expect(h.server.claimed.length, 'a finished challenge went unpaid').toBe(3);
    expect([...h.server.claimed].sort()).toEqual(['legendary', 'rare', 'uncommon']);
    expect(h.server.opened.length, 'a box was claimed and never opened').toBe(3);
    // The fault as the app files it. This is the line that became issue #12.
    expect(h.faults, 'a refused claim was reported to the error log').toEqual([]);
    expect(document.body.textContent).not.toMatch(/could not claim/i);
  });

  it('LEAVES EVERY TAPPED ROW LOOKING TAPPED until its own claim is done', async () => {
    // A row whose write is queued behind two cooldowns sat there saying
    // "Claim" as though nothing had happened, because `busy` held one id and
    // the first claim to finish cleared it for every row. Another tap on it is
    // another write against the very budget the taps are competing for.
    render(<DailyChallenges />);
    await settle(0);
    await tapAll(/Claim/);

    // Mid-flight: the first claim has long landed, the other two have not.
    await settle(2000);
    expect(h.server.claimed.length, 'nothing was still in flight to check').toBe(1);
    const marks = rows().map(r => r.querySelector('.dc-claim').textContent);
    expect(marks.slice(1), 'a queued row offered itself for a second tap')
      .toEqual(['…', '…']);

    await settle(120000);
  });

  it('NEVER RUNS TWO RATE-LIMITED WRITES AT ONCE — including the banked opens', async () => {
    // The same stampede reaches the "Open it" rows: that write has its own
    // cooldown in the rules and three of those buttons can be tapped just as
    // fast. Three tiers happen to fit inside the retry budget today, so this
    // measures the mechanism rather than an outcome — one write in the air at
    // a time is what keeps the arithmetic true if a fourth tier is ever added.
    h.latencyMs = 300;
    h.state = {
      prog: { anyGame: 99 },
      claimed: ['uncommon', 'rare', 'legendary'],
      claimedIds: ['u1', 'r1', 'l1'],
      freeBoxes: { loot_uncommon: 1, loot_rare: 1, loot_legendary: 1 },
    };
    render(<DailyChallenges />);
    await settle(0);
    expect(buttonsSaying(/Open it/).length, 'the banked rows never rendered').toBe(3);

    await tapAll(/Open it/);
    await settle(120000);

    expect(h.server.opened.length, 'a banked box was left unopened').toBe(3);
    expect(h.maxInFlight, 'two writes were in the air at once').toBe(1);
    expect(h.faults).toEqual([]);
  });
});
