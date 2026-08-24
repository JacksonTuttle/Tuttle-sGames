/**
 * GearCloset — where you put the kit on.
 *
 * ONE COMPONENT FOR BOTH ANIMALS, because the only difference between dressing
 * a turtle and dressing a tiger is which four slots it reads and which drawing
 * it previews. Two closets would be two places to fix the next thing.
 *
 * IT SHOWS WHAT YOU DO NOT OWN, greyed, rather than hiding it. Every wardrobe
 * in this game works that way and for the same reason: a collection you cannot
 * see the gaps in is not a collection, it is an inventory. The locked entries
 * are what make the shop worth opening.
 *
 * The preview is the REAL animal component, not a picture of one. A closet that
 * drew its own approximation would drift from the thing it is previewing the
 * moment either changed, and the player would find out after buying.
 */
import { useState } from 'react';
import {
  GEAR_SLOTS_BY_ANIMAL, GEAR_SLOT_LABELS, gearForAnimal,
} from '../utils/economy/animalGear';
import { itemRarity } from '../utils/economy/shop';
import { GEAR_STATS, itemEffect, loadout } from '../utils/economy/gearStats';
import './GearCloset.css';

export default function GearCloset({
  animal, inventory = [], equipped = {}, onEquip, busy, preview,
}) {
  const slots = GEAR_SLOTS_BY_ANIMAL[animal] || GEAR_SLOTS_BY_ANIMAL.turtle;
  const [slot, setSlot] = useState(slots[0]);
  const catalogue = gearForAnimal(animal).filter(i => i.type === slot);
  const owns = (id) => inventory.includes(id);
  const wearing = equipped?.[slot] || null;
  const ownedCount = gearForAnimal(animal).filter(i => owns(i.id)).length;
  const stat = GEAR_STATS[slot];
  const worn = loadout(animal, equipped);

  return (
    <div className="gc">
      {preview && <div className="gc-preview">{preview}</div>}

      <div className="gc-slots">
        {slots.map(s => (
          <button key={s} className={`tt-tab ${slot === s ? 'on' : ''}`} onClick={() => setSlot(s)}>
            {GEAR_SLOT_LABELS[s]}
            {equipped?.[s] && <span className="gc-dot" aria-hidden="true">•</span>}
          </button>
        ))}
      </div>

      {/* WHAT THIS SLOT IS FOR. The single most common thing to wonder while
          looking at a shelf of hats is which of them does anything, and the
          answer — all of them, this much — belongs above the shelf rather than
          in a rules page nobody opens mid-decision. */}
      {stat && (
        <div className="gc-stat">
          <b>{stat.label}</b> · {stat.blurb}
          {worn[stat.key] > 0 && (
            <span className="gc-stat-on"> Equipped: {itemEffect(
              gearForAnimal(animal).find(i => i.id === wearing))?.text}</span>
          )}
        </div>
      )}

      {/* Taking a thing off has to be as easy as putting it on, and "equip
          nothing" is not a state you can reach by tapping items. */}
      <button className="tt-btn gc-bare" disabled={busy || !wearing}
        onClick={() => onEquip(slot, null)}>
        {wearing ? 'Take it off' : 'Nothing equipped'}
      </button>

      <div className="gc-grid">
        {catalogue.map(item => {
          const owned = owns(item.id);
          const on = wearing === item.id;
          const rarity = itemRarity(item);
          return (
            <button key={item.id}
              className={`gc-item ${owned ? '' : 'locked'} ${on ? 'on' : ''}`}
              disabled={busy || !owned}
              onClick={() => onEquip(slot, on ? null : item.id)}>
              <span className="gc-icon">{item.icon}</span>
              <span className="gc-name">{item.name}</span>
              {rarity && <span className={`gc-rar gc-rar-${rarity.tone}`}>{rarity.label}</span>}
              {/* The number, on every tile including the locked ones. A locked
                  item that will not say what it is worth is a shop asking you
                  to buy blind. */}
              {itemEffect(item) && <span className="gc-eff">{itemEffect(item).text}</span>}
              {!owned && <span className="gc-lock">🔒</span>}
            </button>
          );
        })}
      </div>

      <div className="tt-note">
        {ownedCount} of {gearForAnimal(animal).length} pieces owned. The rest are in the
        shop and in loot boxes — none of them turn up on the road, so a chest will
        never hand you one.
        {' '}Kit changes how fast and how often you win; it never changes the most
        you can be paid, so no amount of it will raise a daily limit.
        {animal === 'turtle' && ' A weapon counts on the roads YOUR turtle walks —'
          + ' it cannot defend him while somebody else is out on theirs.'}
      </div>
    </div>
  );
}
