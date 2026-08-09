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
}));

const {
  CUSTOM_TAG_PRICE, CUSTOM_TAG_MAX_LEN, RESERVED_TAG_TEXTS,
  slugify, validateTagText, tagBadgeLabel, customTagItem,
  customTagItemId, isCustomTagId, slugFromItemId,
} = await import('../../utils/customTag');
const { SHOP_ITEMS } = await import('../../utils/shop');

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
  const src = fs.readFileSync('src/utils/customTag.js', 'utf8');
  const between = (a, b) => src.slice(src.indexOf(a), src.indexOf(b));

  it('never touches the inventory when the tag is requested', () => {
    // The whole point of approval: an unread tag must not be equippable, and
    // equipSlotOk refuses anything not in the inventory.
    const request = between('export async function requestCustomTag', 'export function listenPendingCustomTags');
    expect(request).not.toContain('inventory');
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
    const deny = between('export async function denyCustomTag', 'export async function releaseCustomTag');
    expect(deny).toContain('increment(request.price || CUSTOM_TAG_PRICE)');
    expect(deny).toContain("pendingCustomTag: ''");
  });

  it('keeps the claim doc on denial, so a refused text stays refused', () => {
    const deny = between('export async function denyCustomTag', 'export async function releaseCustomTag');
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

  it('reserves deciding and freeing a text for an admin', () => {
    const block = rules.slice(rules.indexOf('match /customTags/{slug}'));
    expect(block.slice(0, 1200)).toContain('allow update, delete: if isAdminEmail();');
  });

  it('binds the id charset the same way the client does', () => {
    const block = rules.slice(rules.indexOf('match /customTags/{slug}'), rules.indexOf('ADMIN CONFIG'));
    expect(block).toContain("slug.matches('^[a-z0-9]+$')");
  });
});
