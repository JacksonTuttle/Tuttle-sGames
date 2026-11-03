/**
 * oneTag.test.js — a tag is a name, and you get one.
 *
 * Every other cosmetic is a look: nobody minds you owning nine golf trails
 * because you wear one at a time and the rest are just a collection. A tag is
 * a word next to your name, and a drawer of them you swap between mornings
 * makes it mean nothing. So it is the one thing you may only HOLD one of —
 * not merely equip one of. A second one means selling the first.
 *
 * WHAT THE RULE CAN AND CANNOT DO
 *
 * The catalogue's sixteen tags are a fixed list, so the rule can check them.
 * A custom tag's id is `customtag_<slug>` — text somebody chose — and rules
 * have no way to pattern-match across a list, so the complete rule lives in
 * the client and the rule enforces the half it can reach. That gap is real
 * and is written down rather than implied away.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs';

const h = vi.hoisted(() => ({ user: {}, tags: {} }));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ path: `${col}/${id}`, col, id }),
  getDoc: async (ref) => {
    const data = ref.col === 'users' ? h.user : h.tags[ref.id];
    return { exists: () => !!data, data: () => data };
  },
  getDocs: async () => ({ docs: [] }),
  collection: vi.fn(), query: vi.fn(), where: vi.fn(), onSnapshot: vi.fn(),
  setDoc: vi.fn(), deleteDoc: vi.fn(),
  writeBatch: () => ({ set() {}, update() {}, delete() {}, commit: async () => {} }),
  arrayUnion: (...v) => ({ __arrayUnion: v }),
  arrayRemove: (...v) => ({ __arrayRemove: v }),
  increment: (n) => ({ __increment: n }),
  serverTimestamp: () => ({ __ts: true }),
}));

const shop = await import('../../utils/economy/shop');
const { requestCustomTag } = await import('../../utils/economy/customTag');
const rules = fs.readFileSync('firestore.rules', 'utf8');

const CATALOGUE_TAG = shop.SHOP_ITEMS.find(i => i.type === 'tag');
const OTHER_TAG = shop.SHOP_ITEMS.filter(i => i.type === 'tag')[1];
const NOT_A_TAG = shop.SHOP_ITEMS.find(i => i.type === 'golfBall');

beforeEach(() => {
  h.tags = {};
  h.user = { coins: 5000000, inventory: [], equipped: {} };
});

describe('what counts as a tag', () => {
  it('counts the catalogue ones', () => {
    expect(shop.isTagId(CATALOGUE_TAG.id)).toBe(true);
    expect(shop.tagsHeld([CATALOGUE_TAG.id, NOT_A_TAG.id])).toEqual([CATALOGUE_TAG.id]);
  });

  it('counts a custom one, whose id nobody knew in advance', () => {
    expect(shop.isTagId('customtag_goober2')).toBe(true);
    expect(shop.tagsHeld(['customtag_goober2'])).toHaveLength(1);
  });

  it('counts nothing else, however tag-ish it looks', () => {
    for (const id of ['frame_copper', 'ball_aurora', 'customtag_', 'customtagx', 'tag', '', null]) {
      expect(shop.isTagId(id), `${id} read as a tag`).toBe(false);
    }
  });
});

describe('buying a second tag', () => {
  it('is refused when you already hold a catalogue one', async () => {
    h.user.inventory = [CATALOGUE_TAG.id];
    await expect(shop.purchaseItem('me', OTHER_TAG)).rejects.toThrow(/only own one tag/i);
  });

  it('is refused when the one you hold is a CUSTOM one', async () => {
    // The half the security rule cannot see, which is exactly why the client
    // has to be the one that knows the whole rule.
    h.user.inventory = ['customtag_mine'];
    await expect(shop.purchaseItem('me', CATALOGUE_TAG)).rejects.toThrow(/only own one tag/i);
  });

  it('is allowed once you hold none', async () => {
    h.user.inventory = ['ball_aurora'];
    await expect(shop.purchaseItem('me', CATALOGUE_TAG)).resolves.not.toThrow();
  });

  it('never blocks an ordinary cosmetic, however many you have', async () => {
    h.user.inventory = [CATALOGUE_TAG.id, 'frame_copper', 'trail_red'];
    await expect(shop.purchaseItem('me', NOT_A_TAG)).resolves.not.toThrow();
  });
});

describe('requesting a custom tag', () => {
  it('is refused when you already hold one', async () => {
    // Refused UP FRONT rather than at approval: paying and then waiting to be
    // told you cannot wear it would be a bad surprise at the end of a queue.
    h.user.inventory = [CATALOGUE_TAG.id];
    await expect(requestCustomTag('me', 'mytag', 'Me')).rejects.toThrow(/only own one tag/i);
  });

  it('is allowed when you hold none', async () => {
    h.user.inventory = [];
    await expect(requestCustomTag('me', 'mytag', 'Me')).resolves.not.toThrow();
  });
});

describe('the rule enforces the half it can reach', () => {
  it('refuses a catalogue tag purchase to anyone already holding one', () => {
    /**
     * Sliced to the function's own closing brace, not to a fixed 1,200
     * characters. The fixed window was how this was written and it broke the
     * day a comment was added to the clause above the one it looks for: the
     * tag check is the LAST line of the function, so every character added
     * anywhere earlier pushes it nearer the edge, and when it falls off, the
     * failure reads as "the tag rule is gone" rather than "the window is too
     * small". A window that shrinks as the thing it measures grows is the
     * wrong tool whatever number is in it.
     */
    const at = rules.indexOf('function isValidShopPurchase');
    const fn = rules.slice(at, rules.indexOf('\n    }', at));
    expect(fn, 'isValidShopPurchase is not in the ruleset').toBeTruthy();
    expect(fn).toContain('!(bought in tagIds()) || !oldInv.hasAny(tagIds())');
  });

  it('applies the same bar to a custom tag request', () => {
    const fn = rules.slice(rules.indexOf('function isValidCustomTagRequest'),
      rules.indexOf('function isValidCustomTagRequest') + 900);
    expect(fn).toContain("!before.get('inventory', []).hasAny(tagIds())");
  });

  it('is honest in writing about the half it cannot', () => {
    const src = fs.readFileSync('src/utils/economy/shop.js', 'utf8');
    expect(src).toMatch(/no way to pattern-match a list/);
  });
});

describe('the shop says so rather than letting the tap fail', () => {
  const page = fs.readFileSync('src/pages/ShopPage.jsx', 'utf8');

  it('disables the buy button and explains it', () => {
    expect(page).toContain('const tagBlocked =');
    expect(page).toContain('Sell yours first');
    expect(page).toContain('Sell your current tag first — one at a time');
  });

  it('does the same for the custom tag box', () => {
    expect(page).toContain('You can only own one tag at a time — sell the one you have first.');
  });
});
