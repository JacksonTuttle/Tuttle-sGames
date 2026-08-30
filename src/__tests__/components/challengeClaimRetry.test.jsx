/**
 * challengeClaimRetry.test.jsx — finishing all three challenges gets you all
 * three boxes.
 *
 * THE REPORT: "she completed the daily tasks but can't open the boxes."
 *
 * Both writes behind a Claim tap are rate-limited in the rules — the claim
 * itself, and the box open it chains into — and all three challenges become
 * claimable at the same moment, so the obvious thing to do is tap all three.
 * The second and third were refused, and because a rules denial is
 * indistinguishable from a dropped connection at the call site, the card told
 * her to check her connection. She had done the work and could not collect.
 *
 * The rules half is fixed in firestoreRules.test.js (a minute became five
 * seconds). This is the client half: a refusal is not an error, it is "not
 * yet", so the card waits and goes again.
 *
 * WHAT MAKES THIS WORTH TESTING RATHER THAN OBVIOUS: retrying the WRONG thing
 * is worse than not retrying. Claiming banks the box and opening spends it, so
 * a retry wrapped round both halves would re-run a claim that already
 * succeeded — and the second attempt is refused as a duplicate, turning a won
 * box into an error message. The two halves have to retry separately.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';

const h = vi.hoisted(() => ({
  claimCalls: 0, openCalls: 0, claimFailsFor: 0, openFailsFor: 0, state: null,
}));

/** A refusal shaped like Firestore's: it carries a `code`, which is what tells
 *  a rules denial apart from one of our own thrown messages. */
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

vi.mock('../../utils/daily/challengeProgress', async (io) => {
  const real = await io();
  return {
    ...real,
    challengeStateFrom: () => h.state,
    claimChallengeReward: async (_uid, tier) => {
      h.claimCalls += 1;
      if (h.claimFailsFor > 0) { h.claimFailsFor -= 1; throw denied(); }
      return { claimed: true, boxId: BOX_FOR[tier] };
    },
  };
});
vi.mock('../../utils/economy/lootBox', async (io) => {
  const real = await io();
  return {
    ...real,
    openLootBox: async () => {
      h.openCalls += 1;
      if (h.openFailsFor > 0) { h.openFailsFor -= 1; throw denied(); }
      return { kind: 'coins', coins: 100, item: null };
    },
  };
});
// The day's three come from challengeAdmin, not challenges — mocking the
// wrong module leaves `today` null and the card renders no buttons at all.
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

/** All three finished, none claimed — the state she was in. */
const allDone = () => ({
  prog: { anyGame: 99 }, claimed: [], claimedIds: [], freeBoxes: {},
});

const claimButtons = () =>
  [...document.querySelectorAll('.dc-claim')].filter(b => /Claim/.test(b.textContent));

beforeEach(() => {
  vi.useFakeTimers();
  h.claimCalls = 0; h.openCalls = 0; h.claimFailsFor = 0; h.openFailsFor = 0;
  h.state = allDone();
});

const settle = async (ms = 20000) => {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
};

describe('claiming a finished challenge when the write is rate-limited', () => {
  it('SHOWS A CLAIM BUTTON FOR EACH FINISHED CHALLENGE', async () => {
    render(<DailyChallenges />);
    await settle(0);
    expect(claimButtons().length, 'the card never finished loading').toBe(3);
    for (const b of claimButtons()) expect(b.disabled).toBe(false);
  });

  it('RETRIES A REFUSED CLAIM instead of blaming the connection', async () => {
    // The exact failure: the write is refused because the cooldown has not
    // elapsed. It is not an error, it is "not yet".
    h.claimFailsFor = 2;
    render(<DailyChallenges />);
    await settle(0);
    expect(claimButtons().length, 'the card never finished loading').toBe(3);
    await act(async () => { claimButtons()[0].click(); });
    await settle();

    expect(h.claimCalls, 'it gave up on the first refusal').toBeGreaterThan(2);
    expect(h.openCalls, 'the box was never opened').toBe(1);
    expect(document.body.textContent).not.toMatch(/connection/i);
  });

  it('RETRIES A REFUSED OPEN too — the other rate-limited half', async () => {
    h.openFailsFor = 2;
    render(<DailyChallenges />);
    await settle(0);
    expect(claimButtons().length, 'the card never finished loading').toBe(3);
    await act(async () => { claimButtons()[0].click(); });
    await settle();

    expect(h.claimCalls, 'the claim was re-run and would be a duplicate').toBe(1);
    expect(h.openCalls).toBeGreaterThan(2);
    expect(screen.queryByTestId('opener'), 'the box never opened').toBeTruthy();
  });

  it('NEVER RE-RUNS A CLAIM THAT ALREADY SUCCEEDED', async () => {
    // The trap in retrying. A claim banks the box; running it again is refused
    // as a duplicate, which would turn a box she had won into an error.
    h.openFailsFor = 3;
    render(<DailyChallenges />);
    await settle(0);
    expect(claimButtons().length, 'the card never finished loading').toBe(3);
    await act(async () => { claimButtons()[0].click(); });
    await settle();
    expect(h.claimCalls).toBe(1);
  });

  it('GIVES UP EVENTUALLY, and says something true when it does', async () => {
    // Not a loop. A genuine refusal has to surface, and the wording must not
    // send somebody to check a connection that was never the problem.
    h.claimFailsFor = 99;
    render(<DailyChallenges />);
    await settle(0);
    expect(claimButtons().length, 'the card never finished loading').toBe(3);
    await act(async () => { claimButtons()[0].click(); });
    // Far enough for all four attempts (1.2s + 2.5s + 4s) to be spent, and not
    // so far that the toast has cleared itself again — it lasts 2.6s.
    await settle(8300);

    expect(h.claimCalls).toBeLessThan(10);
    expect(document.body.textContent).toMatch(/try again in a moment/i);
    expect(document.body.textContent).not.toMatch(/connection/i);
    // And never the raw rejection, which is what a player was being shown.
    expect(document.body.textContent).not.toMatch(/permission/i);
  });

  it('WAITS LONG ENOUGH TO OUTLAST THE COOLDOWNS IT IS THERE FOR', async () => {
    // A retry that gives up inside the cooldown window is no retry at all. The
    // claim cooldown is read out of the rules so the two cannot drift apart.
    const fs = await import('fs');
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    const body = /function isValidChallengeClaim\([\s\S]*?\n {4}\}/.exec(rules)[0];
    const claimCooldown = Number(/duration\.value\((\d+), 's'\)/.exec(body)[1]);

    const src = fs.readFileSync('src/components/DailyChallenges.jsx', 'utf8');
    const waits = /RETRY_WAITS_MS = \[([^\]]+)\]/.exec(src)[1]
      .split(',').map(n => Number(n.trim()));
    const total = waits.reduce((a, b) => a + b, 0);
    expect(total, 'it would give up before the cooldown lifts')
      .toBeGreaterThan(claimCooldown * 1000);
  });
});
