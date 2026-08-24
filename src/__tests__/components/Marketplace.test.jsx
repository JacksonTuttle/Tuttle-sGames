/**
 * Marketplace.test.jsx — the pickers show the ITEM, not its emoji.
 *
 * The list you choose from used to render `item.icon`, so every golf trail was
 * a coloured circle and every car was the same little car. Picking between two
 * trails meant reading their names and hoping. This renders the real thing —
 * the same ItemPreview the shelves and the inventory use.
 *
 * Checked by RENDERING rather than by grepping the file for "ItemPreview",
 * because the interesting failure is not "the component isn't referenced", it
 * is "the component is referenced and draws nothing" — which is exactly the
 * mistake this project has shipped before, on five profile frames at once.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import fs from 'fs';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me' } } }));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('../../utils/social/admin', () => ({ isAdmin: () => false }));
vi.mock('../../utils/economy/marketplace', async (orig) => ({
  ...(await orig()),
  listenListings: () => () => {},
  collectAllSales: async () => [],
}));
// The 3D previews need WebGL, which jsdom does not have. Everything else in
// ItemPreview — trails, explosions, frames, banners, plain icons — is DOM, and
// those are the ones this file is about.
vi.mock('@react-three/fiber', () => ({
  Canvas: ({ children }) => <div data-testid="canvas">{children}</div>,
  useFrame: () => {},
  useThree: () => ({ camera: {}, gl: {} }),
}));
vi.mock('@react-three/drei', () => ({
  OrbitControls: () => null, Environment: () => null, useGLTF: () => ({ scene: {} }),
}));
// Golf-ball skins paint their texture onto a 2D canvas, and jsdom has no 2D
// context to paint onto — getContext('2d') returns null and the paint throws.
// That is a limitation of the test environment, not of the app: every real
// browser has one. Stubbed so the ball rows render as ordinary previews.
vi.mock('../../pages/games/dailyGolf/scene/ballTexture', () => ({
  ballMaterialProps: () => ({ color: '#ffffff' }),
  BALL_SKIN_COLORS: {},
}));

const Marketplace = (await import('../../components/Marketplace')).default;

const ME = {
  displayName: 'Me',
  coins: 100000,
  // One of each kind that draws itself rather than falling back to an emoji.
  inventory: ['trail_red', 'trail_blue', 'explode_confetti', 'frame_copper'],
  equipped: {},
};

const openPicker = () => {
  render(<Marketplace uid="me" me={ME} onToast={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: /sell or trade an item/i }));
};

beforeEach(() => { document.body.innerHTML = ''; });

describe('the "pick something to put up" list', () => {
  it('draws every row with a real preview, not a bare emoji', () => {
    openPicker();
    const rows = document.querySelectorAll('.mk-picker-row');
    expect(rows.length).toBe(ME.inventory.length);
    for (const row of rows) {
      expect(row.querySelector('.mk-picker-prev .shop-prev'),
        `${row.textContent} has no preview`).toBeTruthy();
    }
  });

  it('draws the two trails DIFFERENTLY, which is the whole point', () => {
    // Red Trail and Blue Trail have the same shape and different colour. If
    // the picker fell back to icons they would be two identical circles, and
    // choosing between them would be guesswork.
    openPicker();
    const trailLines = [...document.querySelectorAll('.mk-picker-row .trail-line')];
    expect(trailLines.length).toBeGreaterThanOrEqual(2);
    const backgrounds = trailLines.map(el => el.style.background);
    expect(new Set(backgrounds).size, 'every trail drew the same').toBeGreaterThan(1);
  });

  it('draws a profile frame as a ring around a face', () => {
    openPicker();
    const frameRow = [...document.querySelectorAll('.mk-picker-row')]
      .find(r => r.textContent.includes('Copper'));
    expect(frameRow, 'the frame is missing from the list').toBeTruthy();
    expect(frameRow.querySelector('.pa-frame')).toBeTruthy();
    expect(frameRow.querySelector('.golf-player-avatar')).toBeTruthy();
  });

  it('leaves no raw-emoji row behind', () => {
    openPicker();
    expect(document.querySelector('.mk-picker-icon')).toBeNull();
  });

  it('gives the preview a size, which the render above cannot check', () => {
    // jsdom computes no layout, so every assertion above passes just as well
    // with a preview shrunk to nothing: the element tree is identical either
    // way. Setting the size to 0 was tried and none of them noticed. The
    // stylesheet is where that lives, so the stylesheet is where it is
    // checked.
    const css = fs.readFileSync('src/components/Marketplace.css', 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .map(m => ({ sels: m[1].split(',').map(x => x.trim()), body: m[2] }));
    for (const sel of ['.mk-picker-prev .shop-prev', '.mk-form-prev .shop-prev']) {
      const body = rules.filter(r => r.sels.includes(sel)).map(r => r.body).join(';');
      expect(body, `${sel} has no rule`).toBeTruthy();
      const px = (prop) => Number((body.match(new RegExp(`${prop}:\\s*(\\d+)px`)) || [])[1]);
      expect(px('width'), `${sel} has no usable width`).toBeGreaterThan(20);
      expect(px('height'), `${sel} has no usable height`).toBeGreaterThan(20);
    }
  });
});

describe('the listing form', () => {
  it('shows the chosen item, so the last look before it leaves is the item', () => {
    openPicker();
    fireEvent.click(screen.getByText('Red Trail'));
    expect(document.querySelector('.mk-form-prev .shop-prev')).toBeTruthy();
  });

  it('asks what you want with a picker that previews too, not a dropdown', () => {
    // A <select> can only ever list names, and the whole reason to ask for a
    // particular skin is what it looks like.
    openPicker();
    fireEvent.click(screen.getByText('Red Trail'));
    fireEvent.click(screen.getByRole('button', { name: /for an item/i }));
    expect(document.querySelector('select'), 'still a dropdown').toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /choose an item/i }));
    const rows = document.querySelectorAll('.mk-picker-row');
    expect(rows.length).toBeGreaterThan(5);
    for (const row of [...rows].slice(0, 10)) {
      expect(row.querySelector('.mk-picker-prev .shop-prev')).toBeTruthy();
    }
  });

  it('does not offer to trade an item for itself', () => {
    openPicker();
    fireEvent.click(screen.getByText('Red Trail'));
    fireEvent.click(screen.getByRole('button', { name: /for an item/i }));
    fireEvent.click(screen.getByRole('button', { name: /choose an item/i }));
    const names = [...document.querySelectorAll('.mk-picker-row .mk-picker-name')]
      .map(el => el.textContent);
    expect(names).not.toContain('Red Trail');
  });

  it('shows what was chosen once it is chosen', () => {
    openPicker();
    fireEvent.click(screen.getByText('Red Trail'));
    fireEvent.click(screen.getByRole('button', { name: /for an item/i }));
    fireEvent.click(screen.getByRole('button', { name: /choose an item/i }));
    fireEvent.click(screen.getByText('Blue Trail'));
    const btn = document.querySelector('.mk-want-btn');
    expect(btn.textContent).toContain('Blue Trail');
    expect(btn.querySelector('.shop-prev'), 'the chosen item is named but not shown').toBeTruthy();
  });
});
