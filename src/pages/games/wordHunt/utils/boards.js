/**
 * boards.js — the Word Hunt board skins.
 *
 * A board is nothing but eight colours. It is deliberately NOT a stylesheet
 * per skin: the grid reads its colours from CSS custom properties, and this
 * file is the only thing that knows what any of them are. Adding a board is
 * therefore one entry here plus one entry in the shop catalogue, and it is
 * impossible to add one that half-styles the board — every skin has to fill
 * in the same eight slots, and a test walks all of them.
 *
 * WHY CUSTOM PROPERTIES AND NOT CLASSES. A `.board-ocean .wh-tile { … }` rule
 * per skin is fifteen near-identical copies of the same six selectors, which
 * is where the bug lives: somebody adds a hover state, updates fourteen of
 * them, and one board is subtly wrong forever. The grid gets a style object
 * instead, the CSS names its defaults inline (`var(--wh-tile-hi, #e8c88f)`),
 * and an unskinned board is exactly the board that shipped before any of this
 * existed.
 *
 * THE SELECTED COLOURS ARE LOAD-BEARING, not decoration. Dragging is the
 * entire game, and the only feedback you get is that a tile changed colour
 * under your thumb. A skin whose picked state is close to its resting state
 * is not a pretty board, it is an unplayable one — which is why `pickHi` is
 * required to be a genuine departure from `tileHi` rather than a shade of it,
 * and why that is checked rather than eyeballed.
 */

/**
 * The colours the grid actually paints with. Kept in one list so the style
 * object, the CSS defaults and the tests cannot drift apart.
 *
 *   frame   the board's backing panel        edge    its border
 *   tileHi  top of an unselected tile        tileLo  bottom of it
 *   ink     the letter on an unselected tile
 *   pickHi  top of a SELECTED tile           pickLo  bottom of it
 *   pickInk the letter on a selected tile
 *   path    the line dragged through the tiles
 */
export const BOARD_KEYS = [
  'frame', 'edge', 'tileHi', 'tileLo', 'ink', 'pickHi', 'pickLo', 'pickInk', 'path',
];

/**
 * The board every player starts with, and the one an unskinned grid draws.
 *
 * Its values are the literals that were hard-coded in WordHunt.css, so the
 * default board is not a "Classic skin" that approximates the old look — it
 * IS the old look, to the byte.
 */
export const DEFAULT_BOARD = {
  id: 'classic',
  name: 'Classic',
  frame: 'rgba(134, 239, 172, 0.35)',
  edge: '#86efac',
  tileHi: '#e8c88f',
  tileLo: '#d3a95e',
  ink: '#262014',
  pickHi: '#86efac',
  pickLo: '#4ade80',
  pickInk: '#14532d',
  path: 'rgba(255, 255, 255, 0.85)',
};

/**
 * THE SKINS.
 *
 * Every one of them keeps a dark letter on a light tile or the reverse — the
 * board is played at arm's length on a phone, in a hurry, and a skin that
 * looks striking in a shop preview and turns the letters to mush at speed has
 * cost somebody a daily score.
 */
export const WORD_BOARDS = {
  dusk: {
    name: 'Dusk',
    frame: 'rgba(129, 140, 248, 0.30)', edge: '#818cf8',
    tileHi: '#e0e7ff', tileLo: '#a5b4fc', ink: '#1e1b4b',
    pickHi: '#c4b5fd', pickLo: '#7c3aed', pickInk: '#faf5ff',
    path: 'rgba(237, 233, 254, 0.9)',
  },
  ocean: {
    name: 'Deep Water',
    frame: 'rgba(56, 189, 248, 0.28)', edge: '#38bdf8',
    tileHi: '#e0f2fe', tileLo: '#7dd3fc', ink: '#082f49',
    pickHi: '#22d3ee', pickLo: '#155e75', pickInk: '#ecfeff',
    path: 'rgba(224, 242, 254, 0.9)',
  },
  ember: {
    name: 'Ember',
    frame: 'rgba(251, 146, 60, 0.24)', edge: '#fb923c',
    tileHi: '#3f3f46', tileLo: '#27272a', ink: '#fed7aa',
    pickHi: '#fdba74', pickLo: '#f97316', pickInk: '#431407',
    path: 'rgba(254, 215, 170, 0.9)',
  },
  rose: {
    name: 'Rose Quartz',
    frame: 'rgba(244, 114, 182, 0.28)', edge: '#f472b6',
    tileHi: '#fce7f3', tileLo: '#f9a8d4', ink: '#500724',
    pickHi: '#f472b6', pickLo: '#9d174d', pickInk: '#fdf2f8',
    path: 'rgba(253, 242, 248, 0.9)',
  },
  mint: {
    name: 'Mint Condition',
    frame: 'rgba(45, 212, 191, 0.26)', edge: '#2dd4bf',
    tileHi: '#f0fdfa', tileLo: '#99f6e4', ink: '#042f2e',
    pickHi: '#2dd4bf', pickLo: '#115e59', pickInk: '#f0fdfa',
    path: 'rgba(240, 253, 250, 0.9)',
  },
  midnight: {
    name: 'Midnight',
    frame: 'rgba(139, 92, 246, 0.22)', edge: '#8b5cf6',
    tileHi: '#27272a', tileLo: '#18181b', ink: '#ddd6fe',
    pickHi: '#a78bfa', pickLo: '#7c3aed', pickInk: '#faf5ff',
    path: 'rgba(196, 181, 253, 0.9)',
  },
  dune: {
    name: 'Dune',
    frame: 'rgba(217, 119, 6, 0.26)', edge: '#d97706',
    tileHi: '#fef3c7', tileLo: '#fcd34d', ink: '#451a03',
    pickHi: '#f97316', pickLo: '#c2410c', pickInk: '#fff7ed',
    path: 'rgba(254, 243, 199, 0.9)',
  },
  forest: {
    name: 'Deep Forest',
    frame: 'rgba(22, 101, 52, 0.35)', edge: '#166534',
    tileHi: '#d9f99d', tileLo: '#a3e635', ink: '#1a2e05',
    pickHi: '#4ade80', pickLo: '#15803d', pickInk: '#f0fdf4',
    path: 'rgba(217, 249, 157, 0.9)',
  },
  cherry: {
    name: 'Cherry',
    frame: 'rgba(239, 68, 68, 0.26)', edge: '#ef4444',
    tileHi: '#fef2f2', tileLo: '#fecaca', ink: '#450a0a',
    pickHi: '#f87171', pickLo: '#b91c1c', pickInk: '#fef2f2',
    path: 'rgba(254, 242, 242, 0.9)',
  },
  slate: {
    name: 'Slate',
    frame: 'rgba(148, 163, 184, 0.26)', edge: '#94a3b8',
    tileHi: '#f1f5f9', tileLo: '#cbd5e1', ink: '#0f172a',
    pickHi: '#64748b', pickLo: '#334155', pickInk: '#f8fafc',
    path: 'rgba(241, 245, 249, 0.9)',
  },
  candy: {
    name: 'Candy Shop',
    frame: 'rgba(232, 121, 249, 0.26)', edge: '#e879f9',
    tileHi: '#fdf4ff', tileLo: '#f5d0fe', ink: '#4a044e',
    pickHi: '#a5f3fc', pickLo: '#22d3ee', pickInk: '#083344',
    path: 'rgba(253, 244, 255, 0.9)',
  },
  toxic: {
    name: 'Toxic',
    frame: 'rgba(163, 230, 53, 0.22)', edge: '#a3e635',
    tileHi: '#1c1917', tileLo: '#0c0a09', ink: '#bef264',
    pickHi: '#a3e635', pickLo: '#65a30d', pickInk: '#1a2e05',
    path: 'rgba(190, 242, 100, 0.9)',
  },
  sunset: {
    name: 'Sunset Strip',
    frame: 'rgba(249, 115, 22, 0.26)', edge: '#f97316',
    tileHi: '#ffedd5', tileLo: '#fdba74', ink: '#431407',
    pickHi: '#c026d3', pickLo: '#86198f', pickInk: '#fdf4ff',
    path: 'rgba(255, 237, 213, 0.9)',
  },
  gold: {
    name: 'Gold Leaf',
    frame: 'rgba(202, 138, 4, 0.30)', edge: '#eab308',
    tileHi: '#fef9c3', tileLo: '#eab308', ink: '#422006',
    pickHi: '#ffffff', pickLo: '#e7e5e4', pickInk: '#1c1917',
    // Dark, unlike every other board's line: this is the one skin whose
    // picked tiles are near-white, so a pale line would draw itself
    // invisible across exactly the tiles you just chose.
    path: 'rgba(120, 53, 15, 0.92)',
  },
  galaxy: {
    name: 'Galaxy',
    frame: 'rgba(76, 29, 149, 0.42)', edge: '#a78bfa',
    tileHi: '#312e81', tileLo: '#1e1b4b', ink: '#e0e7ff',
    pickHi: '#f0abfc', pickLo: '#a21caf', pickInk: '#fdf4ff',
    path: 'rgba(240, 171, 252, 0.9)',
  },
};

/** Shop item id ⇄ board key. One place, so neither side can guess. */
export const boardItemId = (key) => `board_${key}`;
export const boardKeyOf = (itemId) => String(itemId || '').replace(/^board_/, '');

/**
 * The board to draw for an equipped item id.
 *
 * Falls back to the default for null, for an id that is not a board, and for
 * a board id this build has never heard of — that last one matters, because a
 * player who bought a skin on a newer build and then loads an older one must
 * get a playable grid rather than a blank one.
 */
export function boardFor(itemId) {
  const skin = WORD_BOARDS[boardKeyOf(itemId)];
  return skin ? { id: boardKeyOf(itemId), ...skin } : DEFAULT_BOARD;
}

/**
 * The board as inline custom properties, ready to spread onto the grid.
 *
 * Returns an empty object for the default board rather than nine properties
 * holding the same values the stylesheet already has — so an unskinned grid
 * carries no inline style at all, exactly as before boards existed.
 */
export function boardStyle(itemId) {
  const board = boardFor(itemId);
  if (board.id === DEFAULT_BOARD.id) return {};
  return Object.fromEntries(BOARD_KEYS.map((k) => [`--wh-${cssName(k)}`, board[k]]));
}

/** `tileHi` → `tile-hi`. The CSS side spells them out longhand. */
const cssName = (k) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** Every board, for the shop and for tests. */
export const BOARD_LIST = Object.entries(WORD_BOARDS)
  .map(([id, b]) => ({ id, ...b }));
