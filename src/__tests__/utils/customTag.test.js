/**
 * customTag.test.js — player-written 1-of-1 tags.
 *
 * Three promises are being kept here, and each has a way of quietly breaking:
 *
 *   1-of-1  — the badge renders the same for a catalogue tag and a custom
 *             one, so "goat" alongside tag_goat would put two players in an
 *             identical GOAT badge. The reserved list is what stops that, and
 *             it drifts the moment a tag is added to the catalogue.
 *   paid    — coins leave at request time. Nothing may put the tag in the
 *             inventory before an admin has read it, or approval is decorative.
 *   refund  — a denial must return the full price and free the player to try
 *             again, without freeing the text itself.
 */
import { describe, it, expect, vi } from 'vitest';
import fs from 'fs';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(), getDoc: vi.fn(), collection: vi.fn(), query: vi.fn(), where: vi.fn(),
  onSnapshot: vi.fn(), writeBatch: vi.fn(), increment: vi.fn(), arrayUnion: vi.fn(),
  arrayRemove: vi.fn(),
}));

const {
  CUSTOM_TAG_PRICE, CUSTOM_TAG_MAX_LEN, CUSTOM_TAG_RESELL_PRICE, RESERVED_TAG_TEXTS,
  slugify, validateTagText, tagBadgeLabel, customTagItem,
  customTagItemId, isCustomTagId, slugFromItemId,
} = await import('../../utils/economy/customTag');
const { SHOP_ITEMS } = await import('../../utils/economy/shop');

describe('validateTagText', () => {
  it('accepts a plain short tag', () => {
    expect(validateTagText('goober2')).toBeNull();
  });

  it(`refuses more than ${CUSTOM_TAG_MAX_LEN} characters`, () => {
    expect(validateTagText('a'.repeat(CUSTOM_TAG_MAX_LEN))).toBeNull();
    expect(validateTagText('a'.repeat(CUSTOM_TAG_MAX_LEN + 1))).toBeTruthy();
  });

  it('refuses an empty or whitespace-only tag', () => {
    expect(validateTagText('')).toBeTruthy();
    expect(validateTagText('   ')).toBeTruthy();
  });

  it('refuses anything but letters and numbers', () => {
    // The slug IS the Firestore document id, so a slash would be a new path
    // segment and a dot would be a reserved id.
    for (const bad of ['a/b', 'a.b', 'a b', 'a-b', 'a_b', '../x', '🏷️']) {
      expect(validateTagText(bad), `${bad} should be refused`).toBeTruthy();
    }
  });

  it('refuses every catalogue tag name, in any casing', () => {
    // This is the 1-of-1 guarantee. tag_goat renders GOAT; so would a custom
    // "goat", and then two players wear the same badge.
    for (const item of SHOP_ITEMS.filter(i => i.type === 'tag')) {
      expect(validateTagText(item.name), `${item.name} should be reserved`).toBeTruthy();
      expect(validateTagText(item.name.toUpperCase())).toBeTruthy();
    }
  });

  it('refuses titles that would read as official', () => {
    for (const word of ['founder', 'FOUNDER', 'admin', 'staff']) {
      expect(validateTagText(word)).toBeTruthy();
    }
  });

  it('keeps the reserved list covering the whole catalogue', () => {
    const names = SHOP_ITEMS.filter(i => i.type === 'tag').map(i => i.name.toLowerCase());
    for (const n of names) expect(RESERVED_TAG_TEXTS).toContain(n);
  });
});

describe('slugify', () => {
  it('lowercases and trims, so casing cannot make two claims of one text', () => {
    expect(slugify('  GoAt ')).toBe('goat');
  });

  it('survives null and undefined rather than throwing', () => {
    expect(slugify(null)).toBe('');
    expect(slugify(undefined)).toBe('');
  });
});

describe('tag ids', () => {
  it('round-trip a slug', () => {
    expect(slugFromItemId(customTagItemId('kingpin'))).toBe('kingpin');
  });

  it('do not mistake a catalogue tag for a custom one', () => {
    expect(isCustomTagId('tag_goat')).toBe(false);
    expect(slugFromItemId('tag_goat')).toBeNull();
  });

  it('shrug off a missing id', () => {
    expect(isCustomTagId(null)).toBe(false);
    expect(isCustomTagId(undefined)).toBe(false);
  });
});

describe('tagBadgeLabel', () => {
  it('renders a catalogue tag by its name', () => {
    expect(tagBadgeLabel('tag_goat')).toBe('GOAT');
  });

  it('renders a custom tag from its own id, with no lookup', () => {
    // Leaderboards draw hundreds of these — none may need a customTags read.
    expect(tagBadgeLabel(customTagItemId('kingpin'))).toBe('KINGPIN');
  });

  it('is null for nothing equipped', () => {
    expect(tagBadgeLabel(null)).toBeNull();
    expect(tagBadgeLabel(undefined)).toBeNull();
  });

  it('is null for a non-tag item, so a car skin cannot become a badge', () => {
    expect(tagBadgeLabel('car_gold')).toBeNull();
    expect(tagBadgeLabel('frame_millionaire')).toBeNull();
  });
});

describe('customTagItem', () => {
  it('builds a catalogue-shaped card so the inventory needs no special case', () => {
    const item = customTagItem(customTagItemId('kingpin'));
    expect(item).toMatchObject({ type: 'tag', name: 'KINGPIN', unique: true, custom: true });
  });

  it('is marked custom, which is what hides the resell button', () => {
    // Reselling routes through isValidTagResell, whose tagIds() list a custom
    // tag is deliberately not in — the write would just be denied.
    expect(customTagItem(customTagItemId('x')).custom).toBe(true);
  });

  it('is null for a catalogue id', () => {
    expect(customTagItem('tag_goat')).toBeNull();
  });
});

describe('the request/approve/deny flow, as written', () => {
  const src = fs.readFileSync('src/utils/economy/customTag.js', 'utf8');
  const between = (a, b) => src.slice(src.indexOf(a), src.indexOf(b));

  it('never touches the inventory when the tag is requested', () => {
    // The whole point of approval: an unread tag must not be equippable, and
    // equipSlotOk refuses anything not in the inventory.
    const request = between('export async function requestCustomTag', 'export function listenPendingCustomTags');
    // WRITES, not mentions. It reads the inventory now — that is how the
    // one-tag-at-a-time rule refuses a request from somebody already wearing
    // one — and a blunt "never says the word" check called that a violation.
    // What must never happen is the tag ARRIVING before an admin has read it.
    expect(request).not.toMatch(/inventory:\s*array/);
    expect(request).not.toMatch(/inventory:\s*\[/);
    expect(request).toContain('status: \'pending\'');
  });

  it('takes the coins at request time, not at approval', () => {
    const request = between('export async function requestCustomTag', 'export function listenPendingCustomTags');
    expect(request).toContain(`increment(-CUSTOM_TAG_PRICE)`);
  });

  it('grants the inventory item only on approval', () => {
    const approve = between('export async function approveCustomTag', 'export async function denyCustomTag');
    expect(approve).toContain('arrayUnion(customTagItemId(request.slug))');
    expect(approve).toContain("status: 'approved'");
  });

  it('refunds on denial and clears the hold so they can try again', () => {
    const deny = between('export async function denyCustomTag', 'export async function resellCustomTag');
    expect(deny).toContain('increment(request.price || CUSTOM_TAG_PRICE)');
    expect(deny).toContain("pendingCustomTag: ''");
  });

  it('keeps the claim doc on denial, so a refused text stays refused', () => {
    const deny = between('export async function denyCustomTag', 'export async function resellCustomTag');
    expect(deny).not.toContain('batch.delete');
  });

  it('writes the claim and the payment in one batch, so neither lands alone', () => {
    const request = between('export async function requestCustomTag', 'export function listenPendingCustomTags');
    expect((request.match(/batch\.commit\(\)/g) || [])).toHaveLength(1);
  });
});

describe('firestore.rules agreement', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');

  it('prices the custom tag identically to the client', () => {
    const m = rules.match(/function customTagPrice\(\)\s*\{\s*return (\d+);/);
    expect(m, 'customTagPrice() missing from firestore.rules').toBeTruthy();
    expect(Number(m[1])).toBe(CUSTOM_TAG_PRICE);
  });

  it('caps the length identically to the client', () => {
    const m = rules.match(/function customTagMaxLen\(\)\s*\{\s*return (\d+);/);
    expect(m, 'customTagMaxLen() missing from firestore.rules').toBeTruthy();
    expect(Number(m[1])).toBe(CUSTOM_TAG_MAX_LEN);
  });

  it('protects pendingCustomTag from free-form self-writes', () => {
    // Unprotected, a player could clear their own hold and request a second
    // tag while the first is still held — or set it without paying.
    const block = rules.match(/function protectedUserFields\(\)\s*\{(.*?)\n {4}\}/s)[1];
    expect(block).toContain("'pendingCustomTag'");
  });

  it('ties the coin decrement to the claim it paid for', () => {
    // Without the claim read, the clause would allow a bare -50000 write
    // whose claim doc never had to exist.
    const check = rules.slice(rules.indexOf('function customTagClaimOk'),
      rules.indexOf('// Equipping is free'));
    expect(check).toContain('getAfter(');
    expect(check).toContain('claim.ownerUid == request.auth.uid');
    expect(check).toContain("claim.status == 'pending'");
    expect(check).toContain('customTagClaimOk(slug)');
    // The coin move and the claim check must be in the SAME clause.
    expect(check).toContain("after.get('coins', 0) == before.get('coins', 100) - customTagPrice()");
  });

  it('lets a player create only their own pending claim', () => {
    const block = rules.slice(rules.indexOf('match /customTags/{slug}'));
    expect(block.slice(0, 1200)).toContain('request.resource.data.ownerUid == request.auth.uid');
    expect(block.slice(0, 1200)).toContain("request.resource.data.status == 'pending'");
    expect(block.slice(0, 1200)).toContain('request.resource.data.slug == slug');
  });

  it('reserves approving and denying for an admin', () => {
    const block = rules.slice(rules.indexOf('match /customTags/{slug}'), rules.indexOf('ADMIN CONFIG'));
    expect(block).toContain('allow update: if isAdminEmail();');
  });

  it('binds the id charset the same way the client does', () => {
    const block = rules.slice(rules.indexOf('match /customTags/{slug}'), rules.indexOf('ADMIN CONFIG'));
    expect(block).toContain("slug.matches('^[a-z0-9]+$')");
  });
});

/**
 * Selling one back.
 *
 * The dangerous half is releasing the text: done wrong, the seller keeps
 * wearing the badge while the text goes back on the shelf, and the next
 * claimant ends up in an identical one. So the claim delete and the
 * inventory removal have to be bound to each other, in the rules, from the
 * side that can actually enforce it.
 */
describe('reselling a custom tag', () => {
  const src = fs.readFileSync('src/utils/economy/customTag.js', 'utf8');
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  const resell = src.slice(src.indexOf('export async function resellCustomTag'),
    src.indexOf('/** Frees a denied text'));

  it('pays back less than it cost, so a tag cannot be churned for free', () => {
    expect(CUSTOM_TAG_RESELL_PRICE).toBeLessThan(CUSTOM_TAG_PRICE);
  });

  it('agrees with the rules on the price', () => {
    const m = rules.match(/function customTagResellPrice\(\)\s*\{\s*return (\d+);/);
    expect(m, 'customTagResellPrice() missing from firestore.rules').toBeTruthy();
    expect(Number(m[1])).toBe(CUSTOM_TAG_RESELL_PRICE);
  });

  it('releases the text, removes the item and pays out in one batch', () => {
    expect(resell).toContain('increment(CUSTOM_TAG_RESELL_PRICE)');
    expect(resell).toContain('arrayRemove(itemId)');
    expect(resell).toContain("batch.delete(doc(db, 'customTags', slug))");
    expect(resell.match(/batch\.commit\(\)/g)).toHaveLength(1);
  });

  it('takes the tag off first if it is being worn', () => {
    // Equipping is validated against the inventory; leaving a sold tag
    // equipped would be an item worn that its owner no longer has.
    expect(resell).toContain("equipped.tag === itemId ? { ...equipped, tag: null } : equipped");
  });

  it('refuses anything that is not a custom tag id', () => {
    expect(resell).toContain("throw new Error('Not a custom tag')");
  });

  it('is only allowed by the rules once the item has left the inventory', () => {
    // This is the clause that makes "free the text" and "give up the badge"
    // the same act.
    const block = rules.slice(rules.indexOf('match /customTags/{slug}'), rules.indexOf('ADMIN CONFIG'));
    expect(block).toContain("resource.data.status == 'approved'");
    expect(block).toContain("!(('customtag_' + slug) in");
    expect(block).toContain('getAfter(/databases/$(database)/documents/users/$(request.auth.uid))');
  });

  it('does not let the owner delete a pending or denied claim', () => {
    // Pending would strand their own 50,000; denied must stay claimed so the
    // same refusal cannot be bought twice.
    const block = rules.slice(rules.indexOf('match /customTags/{slug}'), rules.indexOf('ADMIN CONFIG'));
    const del = block.slice(block.indexOf('allow delete'));
    expect(del).toContain("resource.data.status == 'approved'");
    expect(del).not.toContain("'pending'");
  });

  it('validates the payout server-side, by id pattern rather than a list', () => {
    // A custom tag's id is text somebody typed — there is no tagIds() list
    // for it to be in, which is why isValidTagResell alone would deny this.
    const fn = rules.slice(rules.indexOf('function isValidCustomTagResell'),
      rules.indexOf('// Spending a retry token'));
    expect(fn).toContain("removed[0].matches('^customtag_[a-z0-9]+$')");
    expect(fn).toContain("after.get('coins', 0) == before.get('coins', 100) + customTagResellPrice()");
    expect(fn).toContain('removed.size() == 1');
  });

  it('shares the resell clause with catalogue tags, not a new field shape', () => {
    /**
     * All three resells write coins+inventory+equipped, and they share ONE
     * hasOnly clause. A separate clause each would be one more diff() charged
     * to every write in the app against the rules' expression budget.
     *
     * Asserted as "one clause, and all three validators are inside it" rather
     * than as a literal block of text: the ordinary sell-back joined this group
     * and the group moved to the top of the dispatcher (on cost — it blew the
     * budget lower down), so a pasted snippet went stale twice over while the
     * property it was protecting never changed.
     */
    const clause = /affected\.hasOnly\(\['coins', 'inventory', 'equipped'\]\)([\s\S]{0,400}?)\)\)/
      .exec(rules);
    expect(clause, 'the shared resell clause is gone').toBeTruthy();
    for (const fn of ['isValidTagResell', 'isValidCustomTagResell', 'isValidShopResell']) {
      expect(clause[1], `${fn} is no longer in the shared resell clause`).toContain(fn);
    }
    // And there is only ONE such clause — two would be the duplicated diff()
    // this test exists to prevent.
    expect((rules.match(/affected\.hasOnly\(\['coins', 'inventory', 'equipped'\]\)/g) || []).length)
      .toBe(1);
  });
});
