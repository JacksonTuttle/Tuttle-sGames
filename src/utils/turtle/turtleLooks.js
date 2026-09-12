/**
 * turtleLooks.js — what a turtle LOOKS like: colours, patterns, gear stages
 * and the rules about his name.
 *
 * ── WHY IT IS NOT IN turtle.js ──────────────────────────────────────────────
 *
 * It was, and turtle.js is 1,900 lines — more than twice the size at which
 * anything else in this repo gets split. The ceiling in fileSize.test.js was
 * raised once already, deliberately, to fit the batch that stopped a quest haul
 * going missing. The next bug in the same family (a charm bricking a rescue,
 * and the satchel's stamp being spelled wrong) needed room again, and raising
 * it a second time for a second bug fix is the ratchet eroding rather than
 * holding — which is exactly the call TurtleWarfareGame.jsx faced and answered
 * the same way.
 *
 * This block is what came out because it is what has no reason to be in there:
 * it reads no Firestore, touches no coins, knows nothing about quests, and none
 * of the faults that kept hitting that ceiling had anything to do with it.
 *
 * turtle.js re-exports every name below, so nothing that imports them had to
 * change — and gearTier stays over there, because it needs `ranks` and this
 * file importing turtle.js would make the pair circular.
 */
import { RARE_COSMETICS } from './turtleRewards';

/** Shell colours, free from the start. Cosmetics bought in the shop come
 *  later; these are so a new turtle already looks like YOUR turtle. */
export const SHELL_COLORS = [
  { id: 'moss',    name: 'Moss',    shell: '#4b7f52', skin: '#7fae6b' },
  { id: 'ocean',   name: 'Ocean',   shell: '#2f6f8f', skin: '#6fa8bf' },
  { id: 'sand',    name: 'Sand',    shell: '#b08d57', skin: '#d8c295' },
  { id: 'sunset',  name: 'Sunset',  shell: '#b5563f', skin: '#e08b64' },
  { id: 'violet',  name: 'Violet',  shell: '#6a4a8f', skin: '#a486c4' },
  { id: 'midnight',name: 'Midnight',shell: '#2f3646', skin: '#5d6b83' },
];

export const PATTERNS = [
  { id: 'plates', name: 'Plates' },
  { id: 'rings',  name: 'Rings' },
  { id: 'spots',  name: 'Spots' },
  { id: 'stripe', name: 'Stripe' },
];

/**
 * A shell colour by id, FREE ONES AND FOUND ONES.
 *
 * It used to look in SHELL_COLORS only — the six a turtle hatches with — and
 * fall through to `SHELL_COLORS[0]` for anything else. Every colour a chest can
 * hand out is in RARE_COSMETICS, not in that list, so all six of them came back
 * as Moss.
 *
 * WHAT THAT LOOKED LIKE FROM THE OUTSIDE is the part worth writing down,
 * because nothing about it read as broken. The chest opened, the wardrobe
 * unlocked the swatch, the swatch painted itself the right colour (it reads
 * RARE_COSMETICS directly), the rules allowed the write and the write landed.
 * Then the turtle was green. A player reported it as some of the colours not
 * working, and it is very likely the other half of "it says I got the chest but
 * I got nothing" — the chest was real and the reward was invisible.
 *
 * The fallback stays, because an unknown id has to draw SOMETHING, but it is
 * now only reachable by an id that is in neither list.
 */
export const colorById = (id) =>
  SHELL_COLORS.find(c => c.id === id)
  || RARE_COSMETICS.find(c => c.kind === 'color' && c.id === id)
  || SHELL_COLORS[0];

/** Every colour that can be worn, free and found — which is what a test that
 *  asks "does each of these actually draw as itself" has to iterate. */
export const ALL_COLORS = () => [
  ...SHELL_COLORS,
  ...RARE_COSMETICS.filter(c => c.kind === 'color'),
];

/** Every pattern that can be worn, same reasoning. */
export const ALL_PATTERNS = () => [
  ...PATTERNS,
  ...RARE_COSMETICS.filter(c => c.kind === 'pattern'),
];

/**
 * HOW GEARED-UP HE LOOKS, from the sum of all four ranks (4 at the start, 40
 * at the top).
 *
 * Straight off the banner, which shows the turtle in five stages picking up a
 * hat, then goggles, then armour and a pack, then a jetpack. That progression
 * is the best idea in the artwork and it was missing from the game: ten ranks
 * across four tracks is a lot of coins to spend on numbers that only ever move
 * on a progress bar. Now the thing you are upgrading looks upgraded.
 *
 * Driven by the TOTAL rather than by any one track on purpose — it should read
 * as "this turtle has been invested in", not as a badge for whichever track
 * somebody happened to buy first.
 */
export const GEAR_TIERS = [
  { at: 4,  id: 'plain',   name: 'Fresh out of the egg' },
  { at: 9,  id: 'hat',     name: 'Explorer' },
  { at: 17, id: 'goggles', name: 'Pathfinder' },
  { at: 25, id: 'pack',    name: 'Expedition' },
  { at: 33, id: 'jet',     name: 'Legendary' },
];

export const MAX_NAME_LEN = 16;

/** A turtle's name is shown to other players once battles arrive, so it is
 *  held to the same shape as everything else players can type. */
export function validateTurtleName(raw) {
  const name = String(raw || '').trim();
  if (!name) return 'Give him a name';
  if (name.length > MAX_NAME_LEN) return `${MAX_NAME_LEN} characters at most`;
  if (!/^[a-zA-Z0-9 '-]+$/.test(name)) return 'Letters, numbers, spaces and hyphens only';
  return null;
}
