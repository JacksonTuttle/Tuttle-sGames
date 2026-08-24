/**
 * turtleBanking.test.js — the moment a haul can actually be paid, and the
 * three writes that used to destroy one when it could not.
 *
 * REPORTED: "I just completed a great voyage using the golden staff. I was
 * supposed to get 75,000 for completing it but I was given nothing. The timer
 * on the staff works I was just never given coins."
 *
 * WHAT HAPPENED. Three coin clauses in firestore.rules carry a cooldown — an
 * ordinary quest haul at 80 minutes, a rescue at six hours, a grand road at
 * 24h29m — and the client did not know any of them existed. claimQuest clears
 * the quest FIRST and pays second, which is the right order for a write that
 * FAILS (somebody unpaid beats somebody holding a quest they can claim twice)
 * and the wrong one for a write that is REFUSED: the quest is gone, the haul
 * with it, and the player gets a toast about permissions.
 *
 * The 80-minute figure IS the shortest a quest can legitimately be, so two
 * honest claims are never closer together — which is why nobody hit this for
 * months. The Golden Staff ends a journey on the spot, so it can put a claim
 * minutes after the last one. It is the third way to shorten a road, and the
 * grand clause's own comment had already worried about the other two.
 *
 * So what is pinned here is not "the cooldown exists" but the property that
 * matters to a player: A REFUSED PAYOUT COSTS A WAIT, NEVER A HAUL.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('../../utils/economy/coinLog', () => ({ logCoins: () => Promise.resolve(true) }));

const h = vi.hoisted(() => ({ writes: [], user: {} }));
vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ col, id }),
  deleteDoc: vi.fn(),
  getDoc: async (ref) => ({
    exists: () => ref.col === 'users',
    data: () => (ref.col === 'users' ? h.user : {}),
  }),
  setDoc: vi.fn(),
  updateDoc: async (ref, patch) => { h.writes.push({ ref: `${ref.col}/${ref.id}`, patch }); },
  onSnapshot: vi.fn(),
  increment: (n) => ({ __inc: n }),
  serverTimestamp: () => ({ __server: true }),
  collection: (_db, c) => ({ c }),
  query: (...a) => a, where: (...a) => a, limit: (...a) => a,
  getDocs: async () => ({ docs: [] }),
  addDoc: vi.fn(), arrayUnion: (...v) => ({ __union: v }),
}));

const t = await import('../../utils/turtle/turtle');

const HOUR = 3600000;
const MIN = 60000;
const at = (agoMs) => ({ toMillis: () => Date.now() - agoMs });

/** A turtle standing at the end of a Great Voyage — the tier in the report. */
const homeFromVoyage = () => ({
  name: 'Shelly', color: 'moss', pattern: 'plates',
  fortune: 10, speed: 1, shell: 1, satchel: 1,
  quest: { tier: 'epic', startedAt: at(25 * HOUR), ms: 24 * HOUR },
});

beforeEach(() => { h.writes = []; h.user = {}; });

describe('when a payout can be banked', () => {
  it('is now, for a player who has not been paid recently', () => {
    expect(t.payoutWaitMs(null, 'ttQuestAt')).toBe(0);
    expect(t.payoutWaitMs(at(10 * HOUR), 'ttQuestAt')).toBe(0);
  });

  it('WAITS OUT EACH CLAUSE’S OWN COOLDOWN', () => {
    // Three different clocks, and using the wrong one is the mistake this is
    // here to catch: a rescue held to the quest cooldown would be refused for
    // hours after the client said it was fine.
    expect(t.payoutWaitMs(at(MIN), 'ttQuestAt')).toBeGreaterThan(0);
    expect(t.payoutWaitMs(at(2 * HOUR), 'ttQuestAt')).toBe(0);

    expect(t.payoutWaitMs(at(2 * HOUR), 'ttEscapeAt')).toBeGreaterThan(0);
    expect(t.payoutWaitMs(at(7 * HOUR), 'ttEscapeAt')).toBe(0);

    expect(t.payoutWaitMs(at(20 * HOUR), 'ttGrandAt')).toBeGreaterThan(0);
    expect(t.payoutWaitMs(at(30 * HOUR), 'ttGrandAt')).toBe(0);
  });

  it('LEAVES A MARGIN, because the rules read the server’s clock', () => {
    // Aiming at the exact moment the cooldown lifts is aiming at a refusal on
    // any phone running a minute fast — and a refusal here is the whole bug.
    const exactly = at(t.QUEST_CLAIM_COOLDOWN_MS);
    expect(t.payoutWaitMs(exactly, 'ttQuestAt'), 'no margin over the server clock')
      .toBeGreaterThan(0);
    expect(t.payoutWaitMs(at(t.QUEST_CLAIM_COOLDOWN_MS + t.CLAIM_MARGIN_MS + 1000), 'ttQuestAt'))
      .toBe(0);
  });

  it('sends a grand road to the grand clock and everything else to the ordinary one', () => {
    expect(t.questStampFor(t.tierById('epic'))).toBe('ttQuestAt');
    expect(t.questStampFor(t.tierById('leviathan'))).toBe('ttGrandAt');
    expect(t.escapeStampFor(t.tierById('epic'))).toBe('ttEscapeAt');
    // A grand road pays once, on one clock, whether the road paid or the
    // rescue did — see MAX_GRAND_HAUL.
    expect(t.escapeStampFor(t.tierById('leviathan'))).toBe('ttGrandAt');
  });

  it('says so in a sentence about the turtle', () => {
    expect(t.bankWaitReason(0)).toBeNull();
    expect(t.bankWaitReason(20 * MIN)).toMatch(/minutes/);
    expect(t.bankWaitReason(5 * HOUR)).toMatch(/hours/);
    // Not a word this game has ever used at a player.
    expect(t.bankWaitReason(20 * MIN)).not.toMatch(/cooldown|permission/i);
  });
});

describe('claiming a quest that cannot be paid for yet', () => {
  it('REFUSES WITHOUT TOUCHING THE TURTLE — the haul survives', () => {
    // THE REPORTED BUG. Before this, the quest was cleared and then the coin
    // write was refused, so 75,000 coins stopped existing.
    h.user = { ttQuestAt: at(3 * MIN) };
    return expect(t.claimQuest('me', homeFromVoyage())).rejects.toThrow(/counting the last haul/i)
      .then(() => {
        expect(h.writes, 'it wrote something on the way to refusing').toHaveLength(0);
      });
  });

  it('PAYS NORMALLY once the wait is over', async () => {
    h.user = { ttQuestAt: at(3 * HOUR) };
    await t.claimQuest('me', homeFromVoyage(), () => 0.9);
    const turtleWrite = h.writes.find(w => w.ref === 'turtles/me');
    const coinWrite = h.writes.find(w => w.ref === 'users/me');
    expect(turtleWrite, 'the quest was never cleared').toBeTruthy();
    expect(turtleWrite.patch.quest).toBeNull();
    expect(coinWrite, 'nothing was ever paid').toBeTruthy();
    expect(coinWrite.patch.coins.__inc, 'the haul was not what the tier pays')
      .toBe(t.questHaul(t.tierById('epic'), homeFromVoyage()));
  });

  it('pays when the player has never claimed anything', async () => {
    h.user = {};
    await t.claimQuest('me', homeFromVoyage(), () => 0.9);
    expect(h.writes.find(w => w.ref === 'users/me'), 'a first-ever claim was refused')
      .toBeTruthy();
  });
});

describe('the Golden Staff', () => {
  const out = (over = {}) => ({
    name: 'Shelly', fortune: 10, speed: 1, shell: 1, satchel: 1,
    artifacts: ['staff'],
    quest: { tier: 'epic', startedAt: at(2 * HOUR), ms: 24 * HOUR },
    ...over,
  });
  const questOf = () => h.writes.find(w => w.ref === 'turtles/me').patch.quest;

  it('ENDS THE JOURNEY ON THE SPOT when the haul can be banked', async () => {
    h.user = { ttQuestAt: at(5 * HOUR) };
    await t.spendArtifact('me', out(), 'staff');
    // Due now: `ms` is exactly how long he has been gone.
    expect(questOf().ms).toBeGreaterThan(2 * HOUR - MIN);
    expect(questOf().ms).toBeLessThan(2 * HOUR + MIN);
  });

  it('WILL NOT END IT BEFORE THE HAUL CAN BE PAID FOR', async () => {
    // The fix. Ending it on the spot here would have put the claim minutes
    // after the last one, which the rules refuse — and a refused claim used to
    // destroy the quest. Now the journey ends at the first moment it can
    // actually be banked, and the player waits minutes instead of losing the
    // whole voyage.
    h.user = { ttQuestAt: at(MIN) };
    await t.spendArtifact('me', out(), 'staff');
    const due = questOf().ms - 2 * HOUR;
    expect(due, 'the staff still ended it inside the cooldown').toBeGreaterThan(0);
    // And not by more than the cooldown itself — this is a nudge, not a delay.
    expect(due).toBeLessThanOrEqual(t.QUEST_CLAIM_COOLDOWN_MS + t.CLAIM_MARGIN_MS);
  });

  it('NEVER LENGTHENS A JOURNEY', async () => {
    // `ms` may only ever come down; the rules enforce it too, and a staff that
    // pushed a quest further away would be the worst possible bug to ship on
    // top of this one.
    h.user = { ttQuestAt: at(MIN) };
    await t.spendArtifact('me', out({ quest: { tier: 'short', startedAt: at(3 * MIN), ms: 2 * HOUR } }), 'staff');
    expect(questOf().ms).toBeLessThanOrEqual(2 * HOUR);
  });

  it('still stamps its own seven-day clock', async () => {
    h.user = {};
    await t.spendArtifact('me', out(), 'staff');
    expect(h.writes[0].patch.staffAt, 'the staff did not record being used').toBeTruthy();
  });
});

describe('the one rescue attempt', () => {
  const captured = () => ({
    name: 'Shelly', fortune: 10, speed: 1, shell: 1, satchel: 1,
    quest: { tier: 'short', startedAt: at(3 * HOUR), ms: 2 * HOUR, captured: true },
  });

  it('IS NOT SPENT WHEN THE RESCUE COULD NOT BE PAID FOR', () => {
    // The same family, on a path nobody reported because it needs two captures
    // in six hours — which at up to a thirty percent capture rate on short
    // trips is ordinary rather than exotic. Checked BEFORE the attempt is
    // recorded: refusing after the minigame is played and won would take the
    // one attempt as well as the coins.
    h.user = { ttEscapeAt: at(30 * 60000) };
    return expect(t.markAttempt('me', captured())).rejects.toThrow(/counting the last haul/i)
      .then(() => expect(h.writes, 'the attempt was spent anyway').toHaveLength(0));
  });

  it('is spent normally when it can be', async () => {
    h.user = { ttEscapeAt: at(9 * HOUR) };
    await t.markAttempt('me', captured());
    expect(h.writes).toHaveLength(1);
    expect(h.writes[0].patch.quest.tried).toBe(true);
  });
});

/**
 * THE COPY, HELD EQUAL TO THE RULES.
 *
 * Every number above is written twice — once here and once in firestore.rules,
 * which cannot import anything. A copy nothing checks is the bug this codebase
 * has shipped before, and the failure mode is the one being fixed: the client
 * thinks a payout is fine and the server refuses it.
 */
describe('the client and the rules agree on every cooldown', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  /** The `duration.value(N, 's')` a named clause is bounded by. */
  const secondsIn = (fn) => {
    const body = rules.slice(rules.indexOf(`function ${fn}(`));
    const m = body.slice(0, body.indexOf('\n    }')).match(/duration\.value\((\d+), 's'\)/);
    expect(m, `${fn} has no cooldown in the rules any more`).toBeTruthy();
    return Number(m[1]) * 1000;
  };

  it('holds the ordinary quest cooldown', () => {
    expect(t.QUEST_CLAIM_COOLDOWN_MS).toBe(secondsIn('isValidTurtleQuest'));
  });

  it('holds the rescue cooldown', () => {
    expect(t.ESCAPE_CLAIM_COOLDOWN_MS).toBe(secondsIn('isValidTurtleEscape'));
  });

  it('holds the grand-road cooldown', () => {
    expect(t.GRAND_CLAIM_COOLDOWN_MS).toBe(secondsIn('isValidTurtleGrandQuest'));
  });
});
