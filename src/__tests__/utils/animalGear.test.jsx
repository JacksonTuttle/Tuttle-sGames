/**
 * animalGear.test.jsx — a hundred cosmetics, and the ways a catalogue this size
 * goes wrong quietly.
 *
 * None of these are interesting individually. All of them are the kind of thing
 * that ships looking fine and is found by a player: a hat that draws nothing
 * because its shape name has a typo, an item whose price says COMMON while its
 * rarity chip says RARE, two entries sharing an id so one can never be bought,
 * a slot that cannot fill a shelf. A hundred hand-written entries is exactly
 * the size where reading them all stops working and a test has to.
 *
 * THE ONE THAT MATTERS MOST IS THE RENDER. Everything else here is data
 * checking data; that one mounts the real animal wearing the real item and
 * asserts something was actually drawn. An entry can be perfectly formed and
 * still be invisible, and invisible is the one failure a player pays for.
 */
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));

const {
  TURTLE_GEAR, TIGER_GEAR, ANIMAL_GEAR, GEAR_SLOTS, GEAR_SLOTS_BY_ANIMAL,
  GEAR_SLOT_LABELS, wornBy, gearForAnimal, isGearSlot,
} = await import('../../utils/economy/animalGear');
const { SHOP_ITEMS, EQUIP_SLOTS, itemRarity, TYPE_LABELS } = await import('../../utils/economy/shop');
const { ROTATING_TYPES, rotationPool, SHOP_SLOTS_PER_TYPE } = await import('../../utils/economy/dailyShop');
const { default: Turtle } = await import('../../components/Turtle');
const { default: Tiger } = await import('../../components/Tiger');

const RARITY_BANDS = {
  common: [0, 3500], uncommon: [3500, 10000], rare: [10000, 25000],
  legendary: [25000, 125000], mythic: [125000, 1500001],
};

describe('the size of the thing that was asked for', () => {
  it('IS FIFTY EACH', () => {
    expect(TURTLE_GEAR).toHaveLength(50);
    expect(TIGER_GEAR).toHaveLength(50);
    expect(ANIMAL_GEAR).toHaveLength(100);
  });

  it('spreads them across rarities rather than bunching at one end', () => {
    for (const list of [TURTLE_GEAR, TIGER_GEAR]) {
      const byRarity = {};
      list.forEach(i => { byRarity[i.rarity] = (byRarity[i.rarity] || 0) + 1; });
      // Every tier represented, and the cheap ones outnumbering the dear ones —
      // a collection that is nearly all legendary has no ladder in it.
      for (const tier of ['common', 'uncommon', 'rare', 'legendary', 'mythic']) {
        expect(byRarity[tier], `no ${tier} items`).toBeGreaterThan(0);
      }
      expect(byRarity.common).toBeGreaterThan(byRarity.mythic);
      expect(byRarity.rare).toBeGreaterThan(byRarity.mythic);
    }
  });

  it('gives every slot enough to stock a shelf twice over', () => {
    // The daily shop shows five of a type a day and refuses to repeat
    // yesterday's, so a pool at or under twice the shelf cannot rotate. This is
    // the constraint that decides how the fifty are divided up, and it is worth
    // stating here rather than being discovered as a failure in dailyShop.
    for (const slot of GEAR_SLOTS) {
      const pool = ANIMAL_GEAR.filter(i => i.type === slot);
      expect(pool.length, `${slot} is too small to rotate`)
        .toBeGreaterThan(2 * SHOP_SLOTS_PER_TYPE + 1);
    }
  });
});

describe('every entry is well formed', () => {
  it('has an id nothing else in the whole shop uses', () => {
    const seen = new Set();
    for (const item of SHOP_ITEMS) {
      expect(seen.has(item.id), `${item.id} appears twice`).toBe(false);
      seen.add(item.id);
    }
    expect(new Set(ANIMAL_GEAR.map(i => i.id)).size).toBe(100);
  });

  it('has a name, a description, an icon and a palette', () => {
    for (const i of ANIMAL_GEAR) {
      expect(i.name, `${i.id} has no name`).toBeTruthy();
      expect(i.desc, `${i.id} has no description`).toBeTruthy();
      expect(i.icon, `${i.id} has no icon`).toBeTruthy();
      expect(i.palette?.main, `${i.id} has no palette`).toMatch(/^#[0-9a-f]{6}$/i);
      expect(i.palette?.dark, `${i.id} has no dark`).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('names each item once — a duplicate name is two things you cannot tell apart', () => {
    const names = ANIMAL_GEAR.map(i => i.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('PRICES AGREE WITH THE RARITY THEY CLAIM', () => {
    // itemRarity prefers the stored rarity and falls back to price bands, so
    // the two disagreeing means an item reads as one thing in the shop and
    // another in the inventory — and its duplicate refund is the wrong size.
    for (const i of ANIMAL_GEAR) {
      const [lo, hi] = RARITY_BANDS[i.rarity];
      expect(i.price, `${i.id} says ${i.rarity} but costs ${i.price}`)
        .toBeGreaterThanOrEqual(lo);
      expect(i.price, `${i.id} says ${i.rarity} but costs ${i.price}`).toBeLessThan(hi);
      expect(itemRarity(i).id).toBe(i.rarity);
    }
  });

  it('belongs to one of the eight slots, and to the animal its id says', () => {
    for (const i of TURTLE_GEAR) {
      expect(GEAR_SLOTS_BY_ANIMAL.turtle, `${i.id}`).toContain(i.type);
    }
    for (const i of TIGER_GEAR) {
      expect(GEAR_SLOTS_BY_ANIMAL.tiger, `${i.id}`).toContain(i.type);
    }
    for (const i of ANIMAL_GEAR) expect(isGearSlot(i.type)).toBe(true);
  });
});

describe('the rest of the shop knows about them', () => {
  it('IS IN THE CATALOGUE, so buying and refunding need no special case', () => {
    for (const i of ANIMAL_GEAR) {
      expect(SHOP_ITEMS.find(x => x.id === i.id), `${i.id} is not in SHOP_ITEMS`).toBeTruthy();
    }
  });

  it('IS EQUIPPABLE — a slot the equip rule does not know is a slot nothing sticks in', () => {
    for (const slot of GEAR_SLOTS) expect(EQUIP_SLOTS).toContain(slot);
  });

  it('has a heading, and rotates through the daily shop', () => {
    for (const slot of GEAR_SLOTS) {
      expect(TYPE_LABELS[slot], `${slot} has no heading`).toBeTruthy();
      expect(ROTATING_TYPES, `${slot} never reaches a shelf`).toContain(slot);
      expect(rotationPool(slot).length, `${slot}'s pool is empty`).toBeGreaterThan(0);
    }
  });

  it('IS NEVER FOUND ON THE ROAD — that is what the quest cosmetics are for', async () => {
    // Two economies, and the found ones are only worth finding while they stay
    // unbuyable. A gear id leaking into the chest table would quietly make the
    // whole hundred droppable from a quest.
    const { RARE_COSMETICS } = await import('../../utils/turtle/turtleRewards');
    const gearIds = new Set(ANIMAL_GEAR.map(i => i.id));
    for (const c of RARE_COSMETICS) {
      expect(gearIds.has(c.id), `${c.id} is both found and bought`).toBe(false);
    }
  });

  it('is not marked lootOnly — these are meant to be buyable', () => {
    for (const i of ANIMAL_GEAR) expect(i.lootOnly).toBeFalsy();
  });

  it('IS NAMED SO THE RULES CAN FIND ITS PRICE TABLE', async () => {
    // A hundred prices added to the rules' one price map put every purchase in
    // the game over Firestore's expression budget — and a budget failure reads
    // as a denial, so the shop stopped selling anything at all. The fix was a
    // second map, chosen by a regex on the id: `^tgr?_`.
    //
    // Which makes the id pattern load-bearing in a way ids normally are not.
    // A gear item named outside it routes to the OTHER table, is not found
    // there, and is silently unbuyable; anything else named inside it routes to
    // the gear table and is unbuyable for the same reason. Both directions are
    // checked, because only checking one leaves the other free to break.
    const rules = await import('fs').then(fs => fs.readFileSync('firestore.rules', 'utf8'));
    // SCOPED TO priceTableFor. This used to take the first `id.matches(...)`
    // in the whole file, which was this one — until the catalogue was split by
    // prefix and carPrices()'s own `^car_.*` became the first match instead.
    // The test then checked gear ids against the CAR pattern and failed for a
    // reason that had nothing to do with what it is about.
    const table = /function priceTableFor\(id\)[\s\S]*?\n {4}\}/.exec(rules);
    expect(table, 'priceTableFor() is gone — this guard is now blind').toBeTruthy();
    const routing = /id\.matches\('([^']+)'\)/.exec(table[0]);
    expect(routing, 'the rules no longer route by id pattern').toBeTruthy();
    const re = new RegExp(routing[1]);

    for (const i of ANIMAL_GEAR) {
      expect(re.test(i.id), `${i.id} would route to the wrong price table`).toBe(true);
    }
    const gearIds = new Set(ANIMAL_GEAR.map(i => i.id));
    for (const i of SHOP_ITEMS) {
      if (gearIds.has(i.id)) continue;
      expect(re.test(i.id), `${i.id} is not gear but routes to the gear table`).toBe(false);
    }
  });

  it('has all hundred prices in the rules, and they match the catalogue', async () => {
    // The other half. A missing or wrong price does not stop the drop being
    // rolled or the button being drawn — it stops the write that grants the
    // item, so the player pays and gets nothing.
    const rules = await import('fs').then(fs => fs.readFileSync('firestore.rules', 'utf8'));
    const body = /function animalGearPrices\(\)[\s\S]*?\n {4}\}/.exec(rules);
    expect(body, 'no animalGearPrices in the rules').toBeTruthy();
    for (const i of ANIMAL_GEAR) {
      expect(body[0], `${i.id} is priced wrong or missing in the rules`)
        .toContain(`'${i.id}': ${i.price}`);
    }
  });
});

/**
 * THE ONE THAT EARNS ITS KEEP.
 *
 * Everything above checks data against data. This mounts the animal, dresses it
 * in one item, and asserts that something was drawn that was not there before —
 * which is the only way to catch a shape name that does not exist. `GearPiece`
 * returns null for an unknown shape rather than throwing, deliberately, so that
 * a bad cosmetic cannot take down the screen it is worn on; the cost of that
 * choice is that nothing fails loudly, and this is what replaces the noise.
 */
describe('every single one of them actually draws', () => {
  const bare = (Cmp, props) => {
    const { container, unmount } = render(<Cmp {...props} size={160} />);
    const n = container.querySelectorAll('svg *').length;
    unmount();
    return n;
  };

  it('DRAWS SOMETHING FOR ALL FIFTY TURTLE PIECES', () => {
    const plain = bare(Turtle, { color: 'moss', pattern: 'plates' });
    for (const item of TURTLE_GEAR) {
      const { container, unmount } = render(
        <Turtle color="moss" pattern="plates" size={160} equipped={{ [item.type]: item.id }} />
      );
      const n = container.querySelectorAll('svg *').length;
      const piece = container.querySelector('.tt-gear-piece');
      unmount();
      expect(piece, `${item.id} (${item.shape}) drew nothing at all`).toBeTruthy();
      expect(n, `${item.id} added no shapes`).toBeGreaterThan(plain);
    }
  });

  it('DRAWS SOMETHING FOR ALL FIFTY TIGER PIECES', () => {
    const plain = bare(Tiger, { coat: 'amber' });
    for (const item of TIGER_GEAR) {
      const { container, unmount } = render(
        <Tiger coat="amber" size={160} equipped={{ [item.type]: item.id }} />
      );
      const n = container.querySelectorAll('svg *').length;
      const piece = container.querySelector('.tt-gear-piece');
      unmount();
      expect(piece, `${item.id} (${item.shape}) drew nothing at all`).toBeTruthy();
      expect(n, `${item.id} added no shapes`).toBeGreaterThan(plain);
    }
  });

  it('wears all four at once without any of them going missing', () => {
    const equipped = {};
    for (const slot of GEAR_SLOTS_BY_ANIMAL.turtle) {
      equipped[slot] = TURTLE_GEAR.find(i => i.type === slot).id;
    }
    const { container } = render(
      <Turtle color="moss" pattern="plates" size={160} equipped={equipped} />
    );
    expect(container.querySelectorAll('.tt-gear-piece')).toHaveLength(4);
  });

  it('DRAWS NOTHING AT ALL WHEN NOTHING IS EQUIPPED', () => {
    // The other side of it. A turtle who owns none of this must look exactly
    // like the turtle who shipped before any of it existed.
    for (const eq of [null, undefined, {}, { turtleHat: null }]) {
      const { container, unmount } = render(
        <Turtle color="moss" pattern="plates" size={160} equipped={eq} />
      );
      expect(container.querySelector('.tt-gear-piece')).toBeNull();
      unmount();
    }
  });

  it('IGNORES AN ID THAT IS NOT REAL rather than taking the screen down', () => {
    // The state a stale equip leaves behind — an item removed from the
    // catalogue, or a hand-edited document. Losing a hat is acceptable; losing
    // the game screen is not.
    const { container } = render(
      <Turtle color="moss" pattern="plates" size={160}
        equipped={{ turtleHat: 'no_such_item', turtleHeld: 'tg_held_axe' }} />
    );
    expect(container.querySelector('.tt-svg')).toBeTruthy();
    expect(container.querySelectorAll('.tt-gear-piece')).toHaveLength(1);
  });

  it('REFUSES TO PUT THE TIGER’S KIT ON THE TURTLE', () => {
    // Both animals read the same `equipped` map, so the only thing keeping a
    // tiger's helm off a turtle's head is that wornBy filters by prefix.
    const { container } = render(
      <Turtle color="moss" pattern="plates" size={160}
        equipped={{ tigerHat: 'tgr_hat_crown', tigerHeld: 'tgr_held_shotgun' }} />
    );
    expect(container.querySelector('.tt-gear-piece')).toBeNull();
  });
});

describe('what gets drawn on top of what', () => {
  it('PUTS THE FACE LAST AND THE BACK FIRST', () => {
    // Paint order is the whole drawing — the turtle shipped once with its shell
    // over its head and looked like a green blob. A cape drawn after a face
    // covers the face, so the order is decided here rather than by whoever
    // calls it.
    const equipped = {};
    for (const slot of GEAR_SLOTS_BY_ANIMAL.turtle) {
      equipped[slot] = TURTLE_GEAR.find(i => i.type === slot).id;
    }
    const order = wornBy('turtle', equipped).map(i => i.type);
    expect(order).toEqual(['turtleBody', 'turtleHeld', 'turtleHat', 'turtleFace']);
  });

  it('skips the slots that are empty without disturbing the rest', () => {
    const order = wornBy('turtle', {
      turtleFace: 'tg_face_tide', turtleBody: 'tg_body_pack',
    }).map(i => i.type);
    expect(order).toEqual(['turtleBody', 'turtleFace']);
  });

  it('gives each animal its own fifty', () => {
    expect(gearForAnimal('turtle')).toHaveLength(50);
    expect(gearForAnimal('tiger')).toHaveLength(50);
    expect(gearForAnimal('turtle')[0].type.startsWith('turtle')).toBe(true);
    expect(gearForAnimal('tiger')[0].type.startsWith('tiger')).toBe(true);
  });

  it('labels every slot for the closet', () => {
    for (const slot of GEAR_SLOTS) expect(GEAR_SLOT_LABELS[slot]).toBeTruthy();
  });
});
