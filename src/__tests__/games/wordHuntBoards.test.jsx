/**
 * wordHuntBoards.test.jsx — the board skins are complete, legible, and wired.
 *
 * A board skin is the only cosmetic in this app that can make a game HARDER to
 * play. Everything else sits beside the action — a car you drive, a ring round
 * your face — but the Word Hunt board IS the play surface, and the only
 * feedback you get while dragging is that a tile changed colour under your
 * thumb. A skin whose selected tiles look like its resting tiles is not an
 * ugly board, it is one that costs somebody their daily score, and it would
 * look completely fine in a static shop preview.
 *
 * So the contrast between resting and selected is checked as a real number,
 * not eyeballed, along with the boring completeness that a half-filled palette
 * would otherwise only reveal on the one board nobody happened to try.
 */
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import fs from 'fs';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('../../utils/economy/coinLog', () => ({ logCoins: () => Promise.resolve(true) }));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}), collection: () => ({}), getDoc: vi.fn(), writeBatch: vi.fn(),
  increment: vi.fn(), arrayUnion: vi.fn(), arrayRemove: vi.fn(), onSnapshot: vi.fn(),
}));

const {
  WORD_BOARDS, BOARD_LIST, BOARD_KEYS, DEFAULT_BOARD, boardFor, boardStyle, boardItemId,
} = await import('../../pages/games/wordHunt/utils/boards');
const { SHOP_ITEMS } = await import('../../utils/economy/shop');
const { default: ItemPreview } = await import('../../components/ItemPreview');

const css = fs.readFileSync('src/pages/games/wordHunt/css/WordHunt.css', 'utf8');
const boardItems = SHOP_ITEMS.filter(i => i.type === 'wordBoard');

/** #rgb / #rrggbb / rgba() → [r, g, b], for contrast maths. */
function rgb(colour) {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(colour.trim());
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].replace(/./g, c => c + c) : hex[1];
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
  }
  const m = /rgba?\(([^)]+)\)/.exec(colour);
  if (!m) throw new Error(`unparseable colour: ${colour}`);
  return m[1].split(',').slice(0, 3).map(n => Number(n.trim()));
}

/** WCAG relative luminance. */
function luminance(colour) {
  const [r, g, b] = rgb(colour).map(v => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/**
 * How far apart two colours look — "redmean", a cheap approximation of
 * perceptual distance, on a scale that tops out around 765.
 *
 * Contrast ratio is the WRONG tool for "can you tell these apart", and the
 * classic board proves it: tan tiles and green picked tiles are 1.25:1 by
 * luminance and unmistakable to look at, because they differ in HUE and
 * barely at all in lightness. Testing the shipped board with a luminance
 * ratio would have condemned a board that has been fine for months, which is
 * a good sign the measurement is wrong rather than the board.
 */
function distance(a, b) {
  const [r1, g1, b1] = rgb(a);
  const [r2, g2, b2] = rgb(b);
  const rm = (r1 + r2) / 2;
  return Math.sqrt(
    (2 + rm / 256) * (r1 - r2) ** 2 + 4 * (g1 - g2) ** 2 + (2 + (255 - rm) / 256) * (b1 - b2) ** 2,
  );
}

describe('the boards themselves', () => {
  it('there are a good number of them', () => {
    expect(BOARD_LIST.length).toBeGreaterThanOrEqual(12);
  });

  it('EVERY BOARD FILLS EVERY SLOT — a half-painted grid is unplayable', () => {
    for (const board of [DEFAULT_BOARD, ...BOARD_LIST]) {
      for (const key of BOARD_KEYS) {
        expect(board[key], `${board.id ?? board.name} is missing ${key}`).toBeTruthy();
        expect(() => rgb(board[key]), `${board.name}.${key} is not a colour`).not.toThrow();
      }
      expect(board.name, `${board.id} has no name`).toBeTruthy();
    }
  });

  it('KEEPS THE LETTERS READABLE ON EVERY TILE, resting and selected', () => {
    // 4.5:1 is the WCAG threshold for body text. These are big bold display
    // glyphs so it is a generous bar, but a board that fails it is genuinely
    // hard to read at speed on a phone.
    for (const b of [DEFAULT_BOARD, ...BOARD_LIST]) {
      expect(contrast(b.ink, b.tileLo), `${b.name}: letters on resting tiles`)
        .toBeGreaterThan(4.5);
      expect(contrast(b.pickInk, b.pickLo), `${b.name}: letters on selected tiles`)
        .toBeGreaterThan(4.5);
    }
  });

  it('MAKES A SELECTED TILE OBVIOUSLY DIFFERENT — the only feedback dragging gives', () => {
    // The one that would ruin the game quietly. A skin can look striking in
    // the shop and still leave you unable to see which tiles you have picked.
    // The bar is set below the classic board, which is the reference for
    // "obviously different" because it is the one everybody has already played.
    for (const b of [DEFAULT_BOARD, ...BOARD_LIST]) {
      expect(distance(b.tileLo, b.pickLo), `${b.name}: picked tiles barely change`)
        .toBeGreaterThan(180);
    }
  });

  it('draws its drag line clearly against its own tiles', () => {
    for (const b of [DEFAULT_BOARD, ...BOARD_LIST]) {
      expect(distance(b.path, b.pickLo), `${b.name}: the drag line vanishes`)
        .toBeGreaterThan(120);
    }
  });
});

describe('an unskinned board is the board that always shipped', () => {
  it('ADDS NO INLINE STYLE AT ALL by default', () => {
    // Boards must be additive. If the default path started emitting custom
    // properties, every future change to the stylesheet would silently stop
    // applying to the players who own nothing.
    expect(boardStyle(null)).toEqual({});
    expect(boardStyle(undefined)).toEqual({});
    expect(boardStyle('')).toEqual({});
  });

  it('falls back for an id this build has never heard of', () => {
    // A player who buys a board on a newer build and opens an older one gets a
    // playable grid, not a blank one.
    expect(boardFor('board_from_the_future')).toEqual(DEFAULT_BOARD);
    expect(boardFor('cards_shark')).toEqual(DEFAULT_BOARD);
    expect(boardStyle('board_from_the_future')).toEqual({});
  });

  it('THE CSS DEFAULTS ARE THE CLASSIC COLOURS, not approximations of them', () => {
    // The fallbacks in the stylesheet are what an unskinned grid paints, so
    // they have to be the exact literals that were there before.
    expect(css).toContain(`var(--wh-frame, ${DEFAULT_BOARD.frame})`);
    expect(css).toContain(`var(--wh-edge, ${DEFAULT_BOARD.edge})`);
    expect(css).toContain(`var(--wh-tile-hi, ${DEFAULT_BOARD.tileHi})`);
    expect(css).toContain(`var(--wh-tile-lo, ${DEFAULT_BOARD.tileLo})`);
    expect(css).toContain(`var(--wh-ink, ${DEFAULT_BOARD.ink})`);
    expect(css).toContain(`var(--wh-pick-hi, ${DEFAULT_BOARD.pickHi})`);
    expect(css).toContain(`var(--wh-pick-lo, ${DEFAULT_BOARD.pickLo})`);
    expect(css).toContain(`var(--wh-pick-ink, ${DEFAULT_BOARD.pickInk})`);
  });

  it('names a property for every colour a skin can set', () => {
    const style = boardStyle('board_galaxy');
    expect(Object.keys(style)).toHaveLength(BOARD_KEYS.length);
    for (const key of Object.keys(style)) expect(key.startsWith('--wh-')).toBe(true);
    expect(style['--wh-tile-hi']).toBe(WORD_BOARDS.galaxy.tileHi);
    expect(style['--wh-pick-ink']).toBe(WORD_BOARDS.galaxy.pickInk);
  });
});

describe('the shop and the palettes agree', () => {
  it('EVERY BOARD ON SALE HAS COLOURS, AND EVERY PALETTE IS ON SALE', () => {
    // Either half missing is an item that cannot work: a sold board with no
    // palette equips to nothing, and a palette nobody can buy is dead code.
    const sold = boardItems.map(i => i.id).sort();
    const painted = BOARD_LIST.map(b => boardItemId(b.id)).sort();
    expect(sold).toEqual(painted);
  });

  it('is a proper category with a heading and a price ladder', () => {
    expect(boardItems.length).toBeGreaterThanOrEqual(12);
    const prices = boardItems.map(i => i.price);
    expect(Math.min(...prices)).toBeLessThanOrEqual(2000);
    expect(Math.max(...prices)).toBeGreaterThanOrEqual(10000);
  });

  it('gives every board a name, a description and an icon', () => {
    for (const item of boardItems) {
      expect(item.name, item.id).toBeTruthy();
      expect(item.desc, item.id).toBeTruthy();
      expect(item.icon, item.id).toBeTruthy();
    }
  });
});

describe('the shop preview', () => {
  it('SHOWS A REAL SLICE OF THE GRID, with a tile picked', () => {
    // A swatch cannot answer the only question worth asking of a board, which
    // is whether you can tell a picked tile from an unpicked one.
    const { container } = render(<ItemPreview item={boardItems[0]} />);
    const tiles = container.querySelectorAll('.shop-board-tile');
    expect(tiles).toHaveLength(4);
    const backgrounds = new Set([...tiles].map(t => t.style.background));
    expect(backgrounds.size, 'every tile looks the same').toBe(2);
  });

  it('renders every board without throwing', () => {
    for (const item of boardItems) {
      const { container, unmount } = render(<ItemPreview item={item} />);
      expect(container.querySelector('.shop-board-demo'), item.id).toBeTruthy();
      unmount();
    }
  });
});
