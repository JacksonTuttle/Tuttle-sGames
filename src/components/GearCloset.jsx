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
} from '../utils/animalGear';
import { itemRarity } from '../utils/shop';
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
              {!owned && <span className="gc-lock">🔒</span>}
            </button>
          );
        })}
      </div>

      <div className="tt-note">
        {ownedCount} of {gearForAnimal(animal).length} pieces owned. The rest are in the
        shop and in loot boxes — none of them turn up on the road, so a chest will
        never hand you one.
      </div>
    </div>
  );
}
