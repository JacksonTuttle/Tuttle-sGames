/**
 * freeBoxNoSets.test.js — a free box must never roll a two-piece set.
 *
 * ── THE FAULT THIS COMES FROM ───────────────────────────────────────────────
 *
 * Both cosmetic sets grant TWO items in one write and move no coins, and every
 * security rule that would accept such a write demands a purchase:
 *
 *   · isValidFreeBoxOpen goes through isValidLootBoxShape, which allows the
 *     inventory to grow by AT MOST ONE.
 *   · isValidDarkMatterDrop and isValidGodDrop each pin the coin move to a
 *     box's exact price — 50,000 and 1,500,000 — so both only ever describe a
 *     PAID open.
 *
 * A Hard challenge pays `loot_legendary`, and `loot_legendary` is the tier Dark
 * Matter drops from. So one free box in five hundred rolled the best thing in
 * the game and produced a write that no rule would accept: the player finished
 * a challenge, won the jackpot, and got "could not open it just now". Nothing
 * was granted, and the box was spent.
 *
 * ── WHY THESE TESTS PIN `rand` ──────────────────────────────────────────────
 *
 * At 1 in 500 a test that opened free boxes and checked none of them paid a set
 * would pass with the guard REMOVED, essentially every time — the exact shape
 * of vacuous test this repo keeps catching. So `rand` is forced to 0, which
 * makes every chance in rollLootBox succeed. Under that clamp a paid Legendary
 * box pays Dark Matter every single time, which is what makes the free box
 * paying something else meaningful rather than lucky.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({ stored: {}, updates: [] }));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'u1' } } }));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('../../utils/economy/escrow', () => ({ ownedIncludingListed: async (_u, inv) => inv }));
vi.mock('../../utils/economy/coinLog', () => ({ logCoins: async () => true }));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}),
  getDoc: async () => ({ exists: () => true, data: () => h.stored }),
  updateDoc: async (_r, payload) => { h.updates.push(payload); },
  increment: (n) => ({ __inc: n }),
  arrayUnion: (...ids) => ({ __union: ids }),
  serverTimestamp: () => ({ __ts: true }),
}));

const { LOOT_TIERS, rollLootBox, openLootBox, DARK_MATTER_IDS, GOD_IDS } =
  await import('../../utils/economy/lootBox');

const tier = (id) => LOOT_TIERS.find(t => t.id === id);

/** Forces every probability check in rollLootBox to succeed. */
const ALWAYS = () => 0;

const LEGENDARY = tier('loot_legendary');
const ETERNAL = tier('loot_eternal');

describe('the tiers this is about actually exist', () => {
  // If a rename ever makes these undefined, every test below would "pass" by
  // rolling nothing at all. Cheap guard against the whole file going hollow.
  it('finds the Legendary and Eternal boxes', () => {
    expect(LEGENDARY, 'loot_legendary is gone or renamed').toBeTruthy();
    expect(ETERNAL, 'loot_eternal is gone or renamed').toBeTruthy();
  });
});

describe('a PAID box can still pay a two-piece set', () => {
  // The control. Without this, deleting the sets entirely would pass the file.
  it('pays Dark Matter on a Legendary box', () => {
    const res = rollLootBox(LEGENDARY, [], ALWAYS);
    expect(res.kind).toBe('darkMatter');
    expect(res.items.map(i => i.id).sort()).toEqual([...DARK_MATTER_IDS].sort());
  });

  it('pays the God set on an Eternal box', () => {
    const res = rollLootBox(ETERNAL, [], ALWAYS);
    expect(res.kind).toBe('god');
    expect(res.items.map(i => i.id).sort()).toEqual([...GOD_IDS].sort());
  });
});

describe('a FREE box never does', () => {
  it('NEVER pays Dark Matter, even with every roll forced', () => {
    const res = rollLootBox(LEGENDARY, [], ALWAYS, { free: true });
    expect(res.kind, 'a free box rolled a write the rules refuse').not.toBe('darkMatter');
  });

  it('NEVER pays the God set, even with every roll forced', () => {
    const res = rollLootBox(ETERNAL, [], ALWAYS, { free: true });
    expect(res.kind).not.toBe('god');
  });

  it('still pays SOMETHING — the guard must not empty the box', () => {
    // The failure mode of a careless fix: skip the set and fall through to
    // nothing, so a Hard challenge pays an undefined item and the open throws.
    const res = rollLootBox(LEGENDARY, [], ALWAYS, { free: true });
    expect(res).toBeTruthy();
    expect(res.item || res.items, 'a free Legendary box paid nothing at all').toBeTruthy();
  });

  it('grants AT MOST ONE item, which is the rule it has to satisfy', () => {
    // isValidLootBoxShape: the inventory may grow by 0 or 1 and no more. This
    // is the property the whole change exists for, checked as the rule states
    // it rather than as "not darkMatter".
    for (const id of ['loot_uncommon', 'loot_rare', 'loot_legendary']) {
      const res = rollLootBox(tier(id), [], ALWAYS, { free: true });
      const granted = res.items ? res.items.length : (res.item ? 1 : 0);
      expect(granted, `${id} granted ${granted} items from a free box`).toBeLessThanOrEqual(1);
    }
  });

  it('never grants a god id through the ordinary path either', () => {
    // isValidLootBoxShape bans god ids by name on the single-item path, so a
    // free box reaching one another way would be refused just the same.
    for (const id of ['loot_uncommon', 'loot_rare', 'loot_legendary']) {
      const res = rollLootBox(tier(id), [], ALWAYS, { free: true });
      const ids = res.items ? res.items.map(i => i.id) : (res.item ? [res.item.id] : []);
      for (const got of ids) expect(GOD_IDS).not.toContain(got);
    }
  });
});

describe('and openLootBox actually passes `free` through', () => {
  /**
   * ── THE GUARD WAS RIGHT AND THE WIRING WAS UNTESTED ────────────────────────
   *
   * Every test above calls rollLootBox directly, so all of them pass while
   * openLootBox quietly drops the flag — which is what a sabotage found: cutting
   * `{ free }` out of the call site failed NOTHING across 88 loot-box tests. The
   * guard would have been correct, unreachable, and green.
   *
   * This is the seam that matters, because openLootBox is what the challenge
   * card actually calls.
   */
  beforeEach(() => {
    h.updates = [];
    h.stored = { coins: 200000, inventory: [], freeBoxes: { loot_legendary: 1 } };
    // Same clamp as above: every chance in rollLootBox succeeds, so a paid
    // Legendary box pays Dark Matter every time and a free one must not.
    vi.spyOn(Math, 'random').mockReturnValue(0);
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('a FREE Legendary open never comes back as Dark Matter', async () => {
    const res = await openLootBox('u1', LEGENDARY, { free: true });
    expect(res.kind, 'openLootBox dropped the free flag').not.toBe('darkMatter');
  });

  it('and never writes two inventory ids, which is what the rule refuses', async () => {
    // Read off the WRITE rather than the return value. isValidLootBoxShape
    // judges the payload, so this is the property as the server sees it.
    await openLootBox('u1', LEGENDARY, { free: true });
    const update = h.updates[0] || {};
    const granted = update.inventory?.__union || [];
    expect(granted.length, `the free open wrote ${granted.length} ids`).toBeLessThanOrEqual(1);
  });

  it('a PAID Legendary open still does', async () => {
    const res = await openLootBox('u1', LEGENDARY);
    expect(res.kind).toBe('darkMatter');
  });
});
