/**
 * lootBoxPreview.test.jsx — the loot boxes are BOXES.
 *
 * They shipped as the tier's emoji on a coloured square, sitting on a shelf
 * next to car skins that spin in real 3D — so the boxes read as the cheaper
 * thing in the shop, which is the opposite of what they are. They are meshes
 * now, spinning like the cars.
 *
 * Rendered rather than grepped: "the file mentions LootBoxPreview3D" would
 * pass just as well with the component returning null.
 */
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import fs from 'fs';

// jsdom has no WebGL, so the canvas is stubbed — but everything under it
// still renders, which is what tells us a box was built rather than an emoji.
vi.mock('@react-three/fiber', () => ({
  Canvas: ({ children }) => <div data-testid="canvas">{children}</div>,
  useFrame: () => {},
  useThree: () => ({ camera: { lookAt: () => {} } }),
}));
vi.mock('../../pages/games/dailyGolf/scene/ballTexture', () => ({
  ballMaterialProps: () => ({ color: '#fff' }), BALL_SKIN_COLORS: {},
}));

// The REAL component, not the lazy shell ItemPreview re-exports. This test is
// about the mesh — that a box is built rather than an emoji drawn — and going
// through Suspense would only add a boundary that never resolves in a
// synchronous jsdom render. That the shell forwards its props is checked by
// source scan in lootBox.test.js.
const { LootBoxPreview3D } = await import('../../components/ItemPreview3D');
const { LOOT_TIERS } = await import('../../utils/economy/lootBox');

describe('the box mesh', () => {
  it('builds a real box for every tier, not an icon', () => {
    for (const tier of LOOT_TIERS) {
      const { container, unmount } = render(
        <LootBoxPreview3D tone={tier.tone} fallback={tier.icon} priority />);
      const boxes = container.querySelectorAll('boxGeometry');
      expect(boxes.length, `${tier.id} drew no box`).toBeGreaterThanOrEqual(4);
      // A crate, a lid and ribbon bands — the thing that makes it read as a
      // present rather than a packing case.
      expect(container.querySelectorAll('meshStandardMaterial').length)
        .toBeGreaterThanOrEqual(4);
      unmount();
    }
  });

  it('gives each tier its own colours, so they are not one box repainted grey', () => {
    const colorsFor = (tone) => {
      const { container, unmount } = render(
        <LootBoxPreview3D tone={tone} fallback="x" priority />);
      const out = [...container.querySelectorAll('meshStandardMaterial')]
        .map(m => m.getAttribute('color'));
      unmount();
      return out.join('|');
    };
    const seen = LOOT_TIERS.map(t => colorsFor(t.tone));
    expect(new Set(seen).size, 'every tier drew the same colours').toBe(LOOT_TIERS.length);
  });

  it('falls back to the tier icon when it cannot draw', () => {
    // Past the WebGL budget or scrolled out of view, the icon is still what
    // shows — a blank tile would look broken.
    const { container, unmount } = render(
      <LootBoxPreview3D tone="common" fallback="📦" />);
    expect(container.textContent).toContain('📦');
    unmount();
  });
});

describe('it is used where the boxes are shown', () => {
  const css = fs.readFileSync('src/pages/ShopPage.css', 'utf8');

  it('is on the shop shelf and in the opener', () => {
    for (const f of ['src/pages/ShopPage.jsx', 'src/components/LootBoxOpener.jsx']) {
      const src = fs.readFileSync(f, 'utf8');
      expect(src, `${f} still renders the bare icon`).toContain('<LootBoxPreview3D');
      expect(src, `${f} never imports it`).toMatch(/import[^;]*LootBoxPreview3D/);
    }
  });

  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const cssRules = [...bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map(m => ({ sels: m[1].split(',').map(x => x.trim()), body: m[2] }));
  const bodyOf = (sel) => cssRules.filter(r => r.sels.includes(sel)).map(r => r.body).join(';');

  it('puts the caller\'s class on the box it actually draws in', () => {
    // THE BUG THIS IS HERE FOR: the preview renders its own tile, so wrapping
    // it in a sized div sized the WRAPPER and left the canvas small in the
    // corner of a big coloured square — "the box doesn't take up the whole
    // box". The class has to land on the element the canvas fills, which is
    // the one this component owns.
    const { container, unmount } = render(
      <LootBoxPreview3D tone="rare" fallback="🎁" priority className="lb-box-3d" />);
    expect(container.firstChild.className, 'the class went somewhere else')
      .toBe('lb-box-3d');
    unmount();
  });

  it('fills whatever it is given, rather than a size of its own', () => {
    // jsdom computes no layout, so the sizing has to be read out of the
    // stylesheet: the preview stretches to 100% and the tappable box is what
    // carries real pixels. Either half missing and the canvas collapses.
    const box3d = bodyOf('.lb-box-3d');
    expect(box3d, 'the opener box has no rule').toBeTruthy();
    expect(box3d, 'the preview does not fill its container').toMatch(/width:\s*100%/);
    expect(box3d, 'the preview does not fill its container').toMatch(/height:\s*100%/);

    const holder = bodyOf('.lb-box');
    expect(Number((holder.match(/height:\s*(\d+)px/) || [])[1]),
      'nothing gives the preview a height to fill').toBeGreaterThan(80);
  });
});
