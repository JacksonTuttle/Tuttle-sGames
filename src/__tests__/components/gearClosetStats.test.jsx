/**
 * gearClosetStats.test.jsx — the closet says what the kit does.
 *
 * Gear that changes the game invisibly is barely better than gear that does
 * nothing: the player still cannot tell a Blunderbuss from a fishing rod
 * without a spreadsheet, and the whole reason for making it matter was that
 * somebody wanted their weapons to matter to THEM.
 *
 * So the number has to be on the tile, and it has to be on the LOCKED tiles
 * too — the ones you are deciding whether to save up for are exactly the ones
 * you cannot see the stats of by equipping them.
 *
 * And it has to be the real number. A closet printing a figure typed by hand
 * would drift from gearStats.js the first time the balance moved, which is the
 * failure the slots rules card had shipped for months.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import GearCloset from '../../components/GearCloset';
import { TURTLE_GEAR, TIGER_GEAR } from '../../utils/economy/animalGear';
import { GEAR_STATS, itemEffect, GEAR_POINTS, TIGER_PER_POINT } from '../../utils/economy/gearStats';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));

const heldTurtle = TURTLE_GEAR.filter(i => i.type === 'turtleHeld');
const heldTiger = TIGER_GEAR.filter(i => i.type === 'tigerHeld');

/** The closet opens on the Hat slot. Weapons are what this is about, so every
 *  case here opens Held first — and asserts it landed there, because a silent
 *  no-op would leave the whole file measuring hats. */
const openHeld = async () => {
  const tab = [...document.querySelectorAll('.gc-slots button')]
    .find(b => b.textContent.startsWith('Held'));
  expect(tab, 'no Held tab in the closet').toBeTruthy();
  await act(async () => { tab.click(); });
};

describe('the closet shows what a piece is worth', () => {
  it('NAMES THE STAT THE OPEN SLOT FEEDS', async () => {
    render(<GearCloset animal="turtle" inventory={[]} equipped={{}} onEquip={() => {}} />);
    // The slot it opens on names its own stat...
    expect(screen.getByText(GEAR_STATS.turtleHat.label)).toBeTruthy();
    // ...and switching slots switches the explanation with it.
    await openHeld();
    expect(screen.getByText(GEAR_STATS.turtleHeld.label)).toBeTruthy();
    expect(document.body.textContent).toContain(GEAR_STATS.turtleHeld.blurb);
  });

  it('PRINTS AN EFFECT ON EVERY ITEM IN THE SLOT, OWNED OR NOT', async () => {
    // Nothing owned at all — the hardest case and the common one.
    render(<GearCloset animal="turtle" inventory={[]} equipped={{}} onEquip={() => {}} />);
    await openHeld();
    const tiles = [...document.querySelectorAll('.gc-item')];
    expect(tiles.length, 'no items rendered').toBe(heldTurtle.length);
    for (const tile of tiles) {
      expect(tile.querySelector('.gc-eff'), `${tile.textContent} shows no effect`).toBeTruthy();
    }
  });

  it('PRINTS THE NUMBER THE MODEL ACTUALLY USES', async () => {
    render(<GearCloset animal="tiger" inventory={[]} equipped={{}} onEquip={() => {}} />);
    await openHeld();
    const body = document.body.textContent;
    for (const item of heldTiger) {
      expect(body, `${item.name} does not show its real effect`)
        .toContain(itemEffect(item).text);
    }
    // And the number is derived, not a coincidence: a legendary weapon has to
    // read as exactly what TIGER_PER_POINT says it is.
    const legendary = heldTiger.find(i => i.rarity === 'legendary');
    expect(itemEffect(legendary).text)
      .toBe(`+${Math.round(TIGER_PER_POINT * GEAR_POINTS.legendary * 100)}%`);
  });

  it('SAYS A RARER PIECE IS WORTH MORE, IN THE TEXT ON SCREEN', async () => {
    // The inverted half of "every tile has a number": every tile having the
    // SAME number would pass the check above and tell the player nothing.
    render(<GearCloset animal="turtle" inventory={[]} equipped={{}} onEquip={() => {}} />);
    await openHeld();
    const shown = [...document.querySelectorAll('.gc-item')].map(t => ({
      name: t.querySelector('.gc-name').textContent,
      eff: t.querySelector('.gc-eff').textContent,
    }));
    expect(new Set(shown.map(s => s.eff)).size,
      'every item in the slot claims the same effect').toBeGreaterThan(2);

    const common = heldTurtle.find(i => i.rarity === 'common');
    const legendary = heldTurtle.find(i => i.rarity === 'legendary');
    const num = (name) => Number(
      shown.find(s => s.name === name).eff.replace(/[^\d.]/g, ''));
    expect(num(legendary.name)).toBeGreaterThan(num(common.name));
  });

  it('SHOWS WHAT IS CURRENTLY EQUIPPED, NOT JUST WHAT IS AVAILABLE', async () => {
    const worn = heldTurtle.find(i => i.rarity === 'legendary');
    render(<GearCloset animal="turtle" inventory={[worn.id]}
      equipped={{ turtleHeld: worn.id }} onEquip={() => {}} />);
    await openHeld();
    expect(document.querySelector('.gc-stat-on')?.textContent)
      .toContain(itemEffect(worn).text);
  });

  it('TELLS THE PLAYER KIT CANNOT RAISE A LIMIT', () => {
    // The one thing about this system somebody will otherwise assume wrongly,
    // and assume in the direction that costs them money.
    render(<GearCloset animal="turtle" inventory={[]} equipped={{}} onEquip={() => {}} />);
    expect(document.body.textContent).toMatch(/never changes the most you can be paid/i);
  });

  it('EXPLAINS THE ONE-SIDED WEAPON ON THE TURTLE ONLY', () => {
    // A turtle owner needs to know their cutlass does not guard them in their
    // sleep. A tiger owner has no battles at all, so the same line there would
    // be noise about a system that does not exist for them.
    const { unmount } = render(
      <GearCloset animal="turtle" inventory={[]} equipped={{}} onEquip={() => {}} />);
    expect(document.body.textContent).toMatch(/roads YOUR turtle walks/i);
    unmount();
    render(<GearCloset animal="tiger" inventory={[]} equipped={{}} onEquip={() => {}} />);
    expect(document.body.textContent).not.toMatch(/roads YOUR turtle walks/i);
  });
});
