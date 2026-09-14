import { useState } from 'react';
import { playCardPlaceSound, playBJWinSound } from '../utils/sound';
import { LootBoxPreview3D } from './ItemPreview';
import '../pages/ShopPage.css';

import Coin from './Coin';
/**
 * LootBoxOpener — the five taps between paying and finding out.
 *
 * The reward is already decided and already paid when this mounts (see
 * openLootBox). Nothing here can change it, which is the point: closing the
 * screen mid-way costs the player nothing, and no outcome depends on
 * finishing an animation.
 *
 * Each tap adds a crack and shakes the box, so the progress is visible
 * without a counter — though there's a counter too, because a box that looks
 * broken but isn't open yet is the kind of thing people tap once and give up
 * on.
 *
 * `preview` is the shop's own <ItemPreview> for whatever was inside, passed
 * in already rendered. It comes from the caller rather than being imported
 * here because ItemPreview lives in ShopPage, which imports this file —
 * reaching back for it would be a cycle. Seeing the actual car spin, or the
 * actual ring around an avatar, is the point of opening a box; an emoji
 * tells you nothing about what you just won.
 */
export const TAPS_TO_OPEN = 5;

// Where the cracks run. Each tap reveals one more, so the box visibly comes
// apart rather than just wobbling.
const CRACKS = [
  'M50 6 L46 30 L54 44 L48 62',
  'M50 6 L58 26 L52 40 L62 58 L56 78',
  'M14 40 L34 46 L46 40 L52 52',
  'M86 44 L66 48 L56 42 L50 54',
  'M50 94 L46 74 L54 62 L48 50',
];

export default function LootBoxOpener({ tier, result, preview = null, previews = null, onClose }) {
  const darkMatter = result.kind === 'darkMatter';
  const god = result.kind === 'god';
  // Both are one gift in two pieces, so they share the paired layout.
  const pair = darkMatter || god;
  const lucky = result.kind === 'lucky';
  const [taps, setTaps] = useState(0);
  const opened = taps >= TAPS_TO_OPEN;

  const tap = () => {
    if (opened) return;
    const next = taps + 1;
    setTaps(next);
    if (next >= TAPS_TO_OPEN) {
      // Every box pays an item now, so every open is a win sound.
      playBJWinSound();
    } else {
      playCardPlaceSound();
    }
  };

  const left = TAPS_TO_OPEN - taps;

  return (
    <div className="golf-modal-overlay" onClick={opened ? onClose : undefined}>
      <div
        className={`golf-modal lb-modal lb-${tier.tone}`
          + `${opened && darkMatter ? ' lb-darkmatter' : ''}`
          + `${opened && god ? ' lb-eternal' : ''}`}
        onClick={e => e.stopPropagation()}
      >
        {!opened ? (
          <>
            <h3>{tier.name}</h3>
            <button
              className={`lb-box lb-${tier.tone}`}
              onClick={tap}
              /* Re-keyed each tap so the shake animation replays. */
              key={taps}
              aria-label={`Tap to open — ${left} to go`}
            >
              {/* The real box, spinning — the same object the shelf shows,
                  so buying one and opening it are plainly the same thing.
                  Sized by the class handed to the preview itself; wrapping it
                  in a bigger div does nothing, because the box the canvas
                  draws into is the one this component makes. */}
              <LootBoxPreview3D
                tone={tier.tone}
                fallback={tier.icon}
                priority
                spin={1.4}
                className="lb-box-3d"
              />
              <svg className="lb-cracks" viewBox="0 0 100 100" aria-hidden="true">
                {CRACKS.slice(0, taps).map((d, i) => (
                  <path key={i} d={d} />
                ))}
              </svg>
            </button>
            <p className="lb-hint">
              {taps === 0 ? 'Tap the box to open it' : `${left} more tap${left === 1 ? '' : 's'}`}
            </p>
            <div className="lb-progress">
              {Array.from({ length: TAPS_TO_OPEN }, (_, i) => (
                <span key={i} className={`lb-pip${i < taps ? ' hit' : ''}`} />
              ))}
            </div>
          </>
        ) : (
          <>
            <h3>{rewardTitle(result)}</h3>
            {pair ? (
              /* Two pieces, one gift — shown side by side so it reads as a
                 set rather than two separate wins. */
              <div className={`lb-reward lb-reward-dm${god ? ' lb-reward-eternal' : ''}`}>
                <div className="lb-dm-pair">
                  {result.items.map((item, i) => (
                    <span key={item.id} className="lb-dm-piece">
                      <span className="lb-reward-preview">
                        {previews?.[i] || <span className="lb-reward-icon">{item.icon}</span>}
                      </span>
                      <span className="lb-dm-piece-name">{item.name}</span>
                    </span>
                  ))}
                </div>
                <span className="lb-reward-main">{god ? 'GOD' : 'DARK MATTER'}</span>
                <span className="lb-reward-worth">
                  The set · worth <Coin /> {result.value.toLocaleString()}
                </span>
                <span className="lb-reward-sub">
                  {god
                    ? 'Both pieces are yours. One box in ten thousand — nothing in the '
                      + 'game is rarer, and it can never drop for you again.'
                    : 'Both pieces are yours. It can never drop for you again — equip '
                      + 'them from your Inventory.'}
                </span>
              </div>
            ) : (
            <div className={`lb-reward lb-${tier.tone}${lucky ? ' lb-reward-lucky' : ''}`}>
              {result.item && preview ? (
                <span className="lb-reward-preview">{preview}</span>
              ) : (
                <span className="lb-reward-icon">{rewardIcon(result)}</span>
              )}
              <span className="lb-reward-main">{rewardMain(result)}</span>
              {result.item && (
                <span className="lb-reward-worth">
                  {TYPE_LABEL_ONE[result.item.type] || 'Item'} · worth <Coin /> {result.item.price.toLocaleString()}
                </span>
              )}
              {lucky && (
                <span className="lb-lucky-flag">
                  ✦ Way above what this box normally pays ✦
                </span>
              )}
              <span className="lb-reward-sub">{rewardSub(result)}</span>
            </div>
            )}
            <button className="golf-btn primary lb-done" onClick={onClose}>Nice</button>
          </>
        )}
      </div>
    </div>
  );
}

// Singular forms of the shop's category names — "Car Skins" reads wrong
// under a single car.
const TYPE_LABEL_ONE = {
  carSkin: 'Car Skin', golfBall: 'Golf Ball', golfTrail: 'Golf Trail',
  holeExplosion: 'Hole Explosion', cardBack: 'Card Back',
  profileFrame: 'Profile Frame', profileBanner: 'Profile Banner',
  consumable: 'Retry',
};

function rewardTitle(r) {
  if (r.kind === 'god') return '⚡ GOD ⚡';
  if (r.kind === 'darkMatter') return '✦ DARK MATTER ✦';
  if (r.kind === 'lucky') return '🍀 LUCKY DROP!';
  if (r.kind === 'item') return 'You got an item!';
  return 'Duplicate — sold back';
}

function rewardIcon(r) {
  if (r.kind === 'lucky') return r.item.icon || '🍀';
  return r.item.icon || '🎁';
}

// A duplicate is the only outcome that still moves coins, and it is a
// refund rather than a prize — so it says the item's name and the panel
// underneath explains the sell-back.
function rewardMain(r) {
  return r.item.name;
}

function rewardSub(r) {
  if (r.kind === 'lucky') return 'Any box can drop anything — this one did. Equip it from your Inventory.';
  if (r.kind === 'item') return 'Equip it from your Inventory';
  // A duplicate now means one specific thing, so it says that thing. The box
  // prefers anything you don't own, so reaching this line at all means the
  // whole reachable range is already yours — which reads as an achievement
  // rather than bad luck, and tells you the honest next step: a dearer box.
  return `You already own everything this box can reach — ${r.item.name} refunded at its shop price, up to what the box cost. Try a dearer box.`;
}
